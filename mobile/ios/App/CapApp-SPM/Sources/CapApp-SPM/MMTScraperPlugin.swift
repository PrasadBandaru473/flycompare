import Foundation
import UIKit
import WebKit
import Capacitor

// Step logging — every line is prefixed so you can filter the Xcode / device
// console with "[MMT-Native]" and watch the whole hidden-WebView lifecycle.
fileprivate func mmtLog(_ msg: String) {
    NSLog("[MMT-Native] %@", msg)
}

// ---------------------------------------------------------------------------
// MMTScraperPlugin
//
// A Capacitor plugin that runs a HIDDEN WKWebView, loads a URL, polls the DOM
// with a caller-supplied JavaScript expression until it returns truthy, then
// evaluates a caller-supplied extraction expression and resolves with the
// resulting JSON string.
//
// Because it uses a real on-device WebKit instance (same engine as Safari),
// it passes Akamai / bot-detection checks that block server-side requests.
//
// JS plugin name: "MMTScraper"
// TypeScript call:
//   const { data } = await MMTScraper.scrape({ url, pollScript, extractScript, timeoutMs })
// ---------------------------------------------------------------------------
@objc(MMTScraperPlugin)
public class MMTScraperPlugin: CAPPlugin, CAPBridgedPlugin {

    // CAPBridgedPlugin conformance — required by Capacitor 6+/8 so the bridge
    // discovers this plugin and exposes its methods to JavaScript. Without this
    // the JS call `MMTScraper.scrape(...)` throws "not implemented on ios".
    public let identifier = "MMTScraperPlugin"
    public let jsName = "MMTScraper"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "scrape", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise)
    ]

    // Serialize concurrent calls so two hidden WebViews don't race.
    private let queue = DispatchQueue(label: "com.flycompare.mmtscraper", qos: .userInitiated)
    private var activeSessions: [String: MMTScrapeSession] = [:]

    @objc func scrape(_ call: CAPPluginCall) {
        call.keepAlive = true

        guard let urlString = call.getString("url"),
              let url = URL(string: urlString) else {
            mmtLog("scrape() rejected — invalid URL")
            call.reject("Invalid URL")
            return
        }

        let pollScript    = call.getString("pollScript")    ?? "false"
        let extractScript = call.getString("extractScript") ?? "JSON.stringify([])"
        let timeoutMs     = call.getDouble("timeoutMs")     ?? 20000.0
        let warmupURL     = call.getString("warmupUrl").flatMap { URL(string: $0) }
        let sessionId     = UUID().uuidString

        mmtLog("scrape() called — url=\(urlString) warmup=\(warmupURL?.absoluteString ?? "none") timeoutMs=\(Int(timeoutMs)) session=\(sessionId.prefix(8))")

        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            let session = MMTScrapeSession(
                sessionId: sessionId,
                url: url,
                warmupURL: warmupURL,
                pollScript: pollScript,
                extractScript: extractScript,
                timeoutMs: timeoutMs
            ) { [weak self] result in
                self?.activeSessions.removeValue(forKey: sessionId)
                switch result {
                case .success(let json):
                    mmtLog("scrape() resolving — \(json.count) chars of JSON [session=\(sessionId.prefix(8))]")
                    call.resolve(["data": json])
                case .failure(let err):
                    mmtLog("scrape() rejecting — \(err.localizedDescription) [session=\(sessionId.prefix(8))]")
                    call.reject(err.localizedDescription)
                }
            }
            self.activeSessions[sessionId] = session
            session.start()
        }
    }

    @objc func cancel(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            let n = self?.activeSessions.count ?? 0
            mmtLog("cancel() called — cancelling \(n) active session(s)")
            self?.activeSessions.values.forEach { $0.cancel() }
            self?.activeSessions.removeAll()
            call.resolve()
        }
    }
}

// ---------------------------------------------------------------------------
// MMTScrapeSession — manages a single hidden WKWebView lifecycle
// ---------------------------------------------------------------------------

final class MMTScrapeSession: NSObject, WKNavigationDelegate {

    private let sid:           String   // short session id for log correlation
    private let url:           URL
    private let warmupURL:     URL?     // homepage to load first (establishes Akamai session)
    private let pollScript:    String
    private let extractScript: String
    private let timeoutMs:     Double
    private let completion:    (Result<String, Error>) -> Void

    private var webView:      WKWebView?
    private var pollTimer:    Timer?
    private var timeoutTimer: Timer?
    private var pollCount     = 0
    private let maxPolls      = 28        // ~42 s at 1.5 s intervals
    private var finished      = false
    private var didWarmup     = false
    private let startedAt     = Date()

    init(sessionId: String, url: URL, warmupURL: URL?, pollScript: String, extractScript: String,
         timeoutMs: Double, completion: @escaping (Result<String, Error>) -> Void) {
        self.sid           = String(sessionId.prefix(8))
        self.url           = url
        self.warmupURL     = warmupURL
        self.pollScript    = pollScript
        self.extractScript = extractScript
        self.timeoutMs     = timeoutMs
        self.completion    = completion
    }

    private func elapsed() -> String { String(format: "%.1fs", Date().timeIntervalSince(startedAt)) }

    func start() {
        mmtLog("[\(sid)] start — loading hidden WKWebView")
        // Build a config that looks like a normal mobile browser
        let config = WKWebViewConfiguration()
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.allowsInlineMediaPlayback = true

        // Give it a plausible mobile viewport (375 × 812 = iPhone 14 logical)
        let wv = WKWebView(
            frame: CGRect(x: 0, y: 0, width: 375, height: 812),
            configuration: config
        )
        wv.navigationDelegate = self
        // IMPORTANT: do NOT use isHidden=true. A hidden WKWebView has its
        // rendering + JS timers throttled/suspended by WebKit, so a heavy SPA
        // like MMT may never finish painting its results offscreen. Instead keep
        // it "visible" to WebKit but effectively invisible to the user: near-zero
        // alpha, no touch interaction. The full-screen Cleartrip InAppBrowser sits
        // on top, so the user never sees this layer.
        wv.alpha = 0.02
        wv.isUserInteractionEnabled = false

        // Must be in the view hierarchy for JS execution to work properly
        if let root = UIApplication.shared.windows.first(where: { $0.isKeyWindow }) {
            root.addSubview(wv)
            root.sendSubviewToBack(wv)   // keep it behind everything
        } else {
            mmtLog("[\(sid)] WARNING — no key window found; JS execution may be unreliable")
        }

        webView = wv
        // If a warmup URL is set, load the homepage first so MMT/Akamai can set
        // its session cookies, then navigate to the search URL (see didFinish).
        if let warmupURL = warmupURL {
            mmtLog("[\(sid)] warmup — loading homepage \(warmupURL.absoluteString) first")
            wv.load(URLRequest(url: warmupURL))
        } else {
            wv.load(URLRequest(url: url))
        }

        timeoutTimer = Timer.scheduledTimer(
            withTimeInterval: timeoutMs / 1000.0,
            repeats: false
        ) { [weak self] _ in
            guard let self else { return }
            mmtLog("[\(self.sid)] TIMEOUT after \(self.elapsed()) — capturing page diagnostics before teardown")
            self.pollTimer?.invalidate()
            self.failWithDiagnostics(
                NSError(domain: "MMTScraper", code: 408,
                        userInfo: [NSLocalizedDescriptionKey: "timeout"])
            )
        }
    }

    func cancel() {
        mmtLog("[\(sid)] cancel requested")
        finish(with: .failure(
            NSError(domain: "MMTScraper", code: 0,
                    userInfo: [NSLocalizedDescriptionKey: "cancelled"])
        ))
    }

    // MARK: WKNavigationDelegate

    // Log the HTTP status of every top-level response (this is how we'll see a
    // "200 + 200-OK stub" vs a real results document).
    public func webView(_ webView: WKWebView,
                        decidePolicyFor navigationResponse: WKNavigationResponse,
                        decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if let http = navigationResponse.response as? HTTPURLResponse {
            mmtLog("[\(sid)] RESPONSE status=\(http.statusCode) mime=\(http.mimeType ?? "?") url=\(http.url?.absoluteString ?? "")")
        }
        decisionHandler(.allow)
    }

    public func webView(_ webView: WKWebView, didReceiveServerRedirectForProvisionalNavigation navigation: WKNavigation!) {
        mmtLog("[\(sid)] REDIRECT → \(webView.url?.absoluteString ?? "?")")
    }

    public func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // Two-phase load when warming up: homepage finishes first → wait a few
        // seconds for Akamai's sensor to post + cookies to settle → then load the
        // real search URL. The second didFinish (search) starts polling.
        if warmupURL != nil && !didWarmup {
            didWarmup = true
            mmtLog("[\(sid)] warmup homepage loaded (\(elapsed())) — dumping HTML, then waiting 4s and loading search URL")
            captureHTML(label: "warmup")
            DispatchQueue.main.asyncAfter(deadline: .now() + 4.0) { [weak self] in
                guard let self, !self.finished, let wv = self.webView else { return }
                mmtLog("[\(self.sid)] loading search URL after warmup (\(self.elapsed()))")
                wv.load(URLRequest(url: self.url))
            }
            return
        }
        mmtLog("[\(sid)] search page loaded (\(elapsed())) — dumping HTML now, then polling every 1.5s")
        // Dump the search HTML immediately at load (shows the 200-OK stub instantly
        // if the gate is still up), then again ~3s later in case it renders late.
        captureHTML(label: "search@load")
        DispatchQueue.main.asyncAfter(deadline: .now() + 3.0) { [weak self] in
            guard let self, !self.finished else { return }
            self.captureHTML(label: "search@+3s")
        }
        startPolling()
    }

    public func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        mmtLog("[\(sid)] navigation failed — \(error.localizedDescription)")
        finish(with: .failure(error))
    }

    public func webView(_ webView: WKWebView,
                        didFailProvisionalNavigation navigation: WKNavigation!,
                        withError error: Error) {
        mmtLog("[\(sid)] provisional navigation failed — \(error.localizedDescription)")
        finish(with: .failure(error))
    }

    // MARK: Private

    private func startPolling() {
        pollTimer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in
            self?.poll()
        }
    }

    private func poll() {
        pollCount += 1
        if pollCount > maxPolls {
            // Max polls reached — extract whatever the DOM has
            mmtLog("[\(sid)] max polls (\(maxPolls)) reached at \(elapsed()) — forcing extraction")
            pollTimer?.invalidate()
            extract()
            return
        }

        webView?.evaluateJavaScript(pollScript) { [weak self] result, error in
            guard let self, !self.finished else { return }
            let ready: Bool
            switch result {
            case let b as Bool:   ready = b
            case let n as Int:    ready = n > 0
            case let n as Double: ready = n > 0
            default:              ready = false
            }
            if let error = error {
                mmtLog("[\(self.sid)] poll #\(self.pollCount) JS error — \(error.localizedDescription)")
            } else {
                mmtLog("[\(self.sid)] poll #\(self.pollCount) (\(self.elapsed())) — cards=\(result.map { "\($0)" } ?? "nil") ready=\(ready)")
            }
            if ready {
                self.pollTimer?.invalidate()
                self.extract()
            }
        }
    }

    private func extract() {
        mmtLog("[\(sid)] extracting flight data from DOM (\(elapsed()))")
        webView?.evaluateJavaScript(extractScript) { [weak self] result, error in
            guard let self else { return }
            if let json = result as? String, !json.isEmpty {
                let preview = json.count > 500 ? String(json.prefix(500)) + "…" : json
                mmtLog("[\(self.sid)] extract OK — \(json.count) chars. Raw: \(preview)")
                self.finish(with: .success(json))
            } else {
                let msg = error?.localizedDescription ?? "extraction returned no data"
                mmtLog("[\(self.sid)] extract FAILED — \(msg). Running page diagnostics…")
                self.failWithDiagnostics(
                    NSError(domain: "MMTScraper", code: 0,
                            userInfo: [NSLocalizedDescriptionKey: msg])
                )
            }
        }
    }

    // Page snapshot so we can tell *why* nothing was found: blocked? wrong page
    // (homepage/redirect)? still loading? or just selectors that don't match?
    // Captures the final URL (after any redirects), readyState, a body-text
    // snippet, headings, and per-selector counts — then fails with `error`.
    // Runs the JS first and only tears down the WebView in the callback, so the
    // diagnostics always complete.
    private func failWithDiagnostics(_ error: Error) {
        guard !finished, let wv = webView else {
            finish(with: .failure(error))
            return
        }
        let diag = """
        JSON.stringify({
          title: document.title,
          finalUrl: location.href,
          readyState: document.readyState,
          bodyLen: (document.body && document.body.innerText || '').length,
          htmlLen: (document.documentElement.outerHTML || '').length,
          looksBlocked: /captcha|access denied|are you a human|unusual traffic|verify you are|robot/i.test(document.body && document.body.innerText || ''),
          h1: Array.from(document.querySelectorAll('h1,h2')).slice(0,4).map(function(e){return (e.innerText||'').trim().slice(0,60)}),
          bodyText: (document.body && document.body.innerText || '').replace(/\\s+/g,' ').trim().slice(0, 600),
          counts: {
            cardBody_mobile: document.querySelectorAll('[data-test=\\"component-cardBody\\"]').length,
            clusterItem_desktop: document.querySelectorAll('[data-test=\\"component-clusterItem\\"]').length,
            airlineHeading_mobile: document.querySelectorAll('[data-test=\\"component-airline-heading\\"]').length,
            finalFareV3_mobile: document.querySelectorAll('[data-test=\\"component-final-fare-v3\\"]').length,
            actualPrice: document.querySelectorAll('.actual-price').length,
            listingCardWrpr_mobile: document.querySelectorAll('[class*=\\"listing-card-wrpr\\"]').length,
            anyDataTest: document.querySelectorAll('[data-test]').length
          }
        })
        """
        wv.evaluateJavaScript(diag) { [weak self] result, err in
            guard let self else { return }
            if let json = result as? String {
                mmtLog("[\(self.sid)] DIAGNOSTICS: \(json)")
            } else {
                mmtLog("[\(self.sid)] DIAGNOSTICS unavailable — \(err?.localizedDescription ?? "no result")")
            }
            // Also dump the live HTML + URL so we can see EXACTLY what the hidden
            // WebView rendered (chunked — NSLog/os_log truncate long single lines).
            self.captureHTML(label: "final") { self.finish(with: .failure(error)) }
        }
    }

    // Dumps location.href + readyState + the FULL document HTML in ~800-char
    // chunks (NSLog/os_log truncate long single lines). `label` tags the dump
    // (warmup / search@load / search@+3s / final) so logs stay readable.
    // Capped at 60k chars to avoid runaway logs once real results render.
    private func captureHTML(label: String, then done: (() -> Void)? = nil) {
        guard let wv = webView else { done?(); return }
        let js = """
        (function(){
          // Dump the BODY (skip the huge inline-JSON <head>) so we actually see
          // the rendered page / results, not 200KB of config.
          var el = document.body || document.documentElement;
          var html = el ? el.outerHTML : '';
          return location.href + ' | readyState=' + document.readyState + ' | bodyLen=' + html.length
                 + '\\n=====BODY HTML=====\\n' + html;
        })()
        """
        wv.evaluateJavaScript(js) { [weak self] result, _ in
            guard let self else { done?(); return }
            if let s = result as? String {
                mmtLog("[\(self.sid)] PAGE DUMP [\(label)] — \(s.count) chars:")
                self.logChunked("HTML(\(label))", s)
            } else {
                mmtLog("[\(self.sid)] PAGE DUMP [\(label)] unavailable")
            }
            done?()
        }
    }

    private func logChunked(_ tag: String, _ s: String, chunk: Int = 800, maxChars: Int = 60000) {
        let chars = Array(s.prefix(maxChars))
        var idx = 0
        var part = 1
        while idx < chars.count {
            let end = min(idx + chunk, chars.count)
            mmtLog("[\(sid)] \(tag)#\(part): \(String(chars[idx..<end]))")
            idx = end
            part += 1
        }
        if s.count > maxChars { mmtLog("[\(sid)] \(tag) … TRUNCATED at \(maxChars)/\(s.count) chars") }
    }

    private func finish(with result: Result<String, Error>) {
        guard !finished else { return }
        finished = true
        switch result {
        case .success:        mmtLog("[\(sid)] finish: SUCCESS after \(elapsed()) — tearing down WebView")
        case .failure(let e): mmtLog("[\(sid)] finish: FAILURE (\(e.localizedDescription)) after \(elapsed()) — tearing down WebView")
        }
        timeoutTimer?.invalidate()
        pollTimer?.invalidate()
        DispatchQueue.main.async { [weak self] in
            self?.webView?.stopLoading()
            self?.webView?.removeFromSuperview()
            self?.webView = nil
        }
        completion(result)
    }
}
