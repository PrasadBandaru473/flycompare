// Opens the REAL cleartrip.ae in an in-app WebView and injects a floating
// "Compare on FlyCompare" button. When the user is on an itinerary page and taps
// it, we extract the itinerary id from the URL and hand it back to the app via
// the plugin's message bridge. The injected button only posts a message (no
// network), so there's no HTTPS→HTTP mixed-content problem — the compare itself
// runs in our app against the backend.
import { InAppBrowser } from '@capgo/capacitor-inappbrowser'
import { Capacitor } from '@capacitor/core'

const CLEARTRIP_URL = 'https://www.cleartrip.ae/'

// Idempotent: adds the button once, re-points its handler on every injection.
const INJECT = `
(function(){
  function itinFromUrl(){ var m = location.href.match(/itinerary\\/([^/?#]+)/); return m ? m[1] : null; }
  var b = document.getElementById('fc-compare-btn');
  if (!b) {
    b = document.createElement('button');
    b.id = 'fc-compare-btn';
    b.setAttribute('style', [
      'position:fixed','left:50%','transform:translateX(-50%)','bottom:24px','z-index:2147483647',
      'background:#FF6B35','color:#fff','border:none','border-radius:9999px',
      'padding:14px 22px','font-size:15px','font-weight:700',
      'box-shadow:0 8px 24px rgba(0,0,0,.4)','-webkit-tap-highlight-color:transparent'
    ].join(';'));
    document.body.appendChild(b);
  }
  var itin = itinFromUrl();
  b.textContent = itin ? '🔍 Compare this flight' : '🔍 Open a flight to compare';
  b.onclick = function(){
    window.mobileApp.postMessage({ detail: { itin: itinFromUrl(), url: location.href } });
  };
})();
`

export function isWebviewSupported(): boolean {
  return Capacitor.isNativePlatform()
}

/**
 * Open cleartrip.ae; call `onCompare(itinId)` when the user taps Compare on an
 * itinerary page. Resolves once the webview has been opened.
 */
export async function openCleartripCompare(onCompare: (itinId: string) => void): Promise<void> {
  const inject = () => InAppBrowser.executeScript({ code: INJECT }).catch(() => {})

  const loaded = await InAppBrowser.addListener('browserPageLoaded', () => {
    inject()
  })
  // Cleartrip is an SPA — re-inject after client-side navigations too.
  const urlc = await InAppBrowser.addListener('urlChangeEvent', () => {
    setTimeout(inject, 600)
  })
  const msg = await InAppBrowser.addListener('messageFromWebview', async (event: any) => {
    const itin: string | null = event?.detail?.itin ?? null
    if (!itin) return // not on an itinerary page yet; ignore
    await cleanup()
    await InAppBrowser.close().catch(() => {})
    onCompare(itin)
  })
  const closed = await InAppBrowser.addListener('closeEvent', () => {
    cleanup()
  })

  async function cleanup() {
    await loaded.remove().catch(() => {})
    await urlc.remove().catch(() => {})
    await msg.remove().catch(() => {})
    await closed.remove().catch(() => {})
  }

  await InAppBrowser.openWebView({ url: CLEARTRIP_URL })
}
