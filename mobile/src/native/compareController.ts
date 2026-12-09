// Native experience: the app IS cleartrip.ae. We open it full-screen with no
// browser chrome, inject a gradient "Compare Prices" button that only appears on
// itinerary pages, and an in-page bottom sheet. When tapped, the page hands us the
// itinerary id; we run the comparison natively (no mixed-content issues) and relay
// render-ready rows back into the page via messageFromNative. Closing the sheet
// just hides it — the user stays on the Cleartrip itinerary page.
import { InAppBrowser, ToolBarType } from '@capgo/capacitor-inappbrowser'
import { Capacitor } from '@capacitor/core'
import { fetchEventSource } from '@microsoft/fetch-event-source'
import { API_BASE, COMPARE_URL, getCompetitors, getItinerary } from '../lib/api'
import { scrapeIxigoFlight } from '../lib/ixigoScraper'
import type { Platform, RankedPrice, ScrapeResult } from '../lib/types'

// ixigo is fetched on-device (hidden WKWebView DOM scrape) instead of via the
// backend, so it owns this competitor id for the whole compare run.
const IXIGO_ID = 'ixigo'

// Step logging — filter the JS console for "[FC]" to trace the compare flow.
const log = (...a: unknown[]) => console.log('[FC]', ...a)
const warn = (...a: unknown[]) => console.warn('[FC]', ...a)

const CLEARTRIP_URL = 'https://www.cleartrip.ae/'
const PLATFORM: Platform = 'cleartrip'

// --- the script injected into cleartrip.ae (button + bottom sheet + bridge) ---
const OVERLAY = String.raw`
(function(){
  var D=document, W=window, R=D.documentElement;
  function isItin(){ return /\/itinerary\//.test(location.href); }
  function itinId(){ var m=location.href.match(/itinerary\/([^/?#]+)/); return m?m[1]:null; }

  function ensureStyle(){
    if(D.getElementById('fc-style')) return;
    var st=D.createElement('style'); st.id='fc-style';
    st.textContent='#fc-btn{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(22px + env(safe-area-inset-bottom));z-index:2147483000;border:0;border-radius:9999px;padding:15px 34px;font-size:16px;font-weight:800;letter-spacing:.2px;color:#fff;background:linear-gradient(105deg,#FF6A00 0%,#FF6A00 42%,#1769FF 100%);box-shadow:0 10px 26px rgba(23,105,255,.38),0 6px 16px rgba(255,106,0,.38);display:none;white-space:nowrap;font-family:-apple-system,system-ui,sans-serif;}'
      +'#fc-btn:active{transform:translateX(-50%) scale(.97);}'
      +'#fc-bd{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2147483600;display:none;}'
      +'#fc-sh{position:fixed;left:0;right:0;bottom:0;z-index:2147483601;background:#fff;color:#1f2937;border-radius:20px 20px 0 0;transform:translateY(110%);transition:transform .3s ease;max-height:82vh;overflow:hidden;display:flex;flex-direction:column;padding-bottom:env(safe-area-inset-bottom);box-shadow:0 -8px 30px rgba(0,0,0,.18);font-family:-apple-system,system-ui,sans-serif;}'
      +'#fc-sh.open{transform:translateY(0);}'
      +'.fc-grab{width:40px;height:5px;border-radius:9999px;background:#d1d5db;margin:10px auto 4px;}'
      +'.fc-hd{position:relative;text-align:center;padding:8px 44px 10px;}'
      +'.fc-ti{font-size:19px;font-weight:800;color:#111827;} .fc-x{position:absolute;right:14px;top:6px;color:#6b7280;font-size:20px;line-height:1;background:0;border:0;padding:4px;}'
      +'.fc-list{padding:4px 16px 6px;overflow-y:auto;}'
      +'.fc-row{display:flex;align-items:center;justify-content:space-between;background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:14px 16px;margin-bottom:10px;}'
      +'.fc-row.best{border-color:#1a73e8;box-shadow:0 0 0 1px #1a73e8;}'
      +'.fc-nm{font-weight:700;font-size:15px;color:#111827;display:flex;align-items:center;} .fc-sub{font-size:12px;color:#6b7280;margin-top:3px;}'
      +'.fc-badge{margin-left:8px;font-size:11px;font-weight:700;color:#047857;background:#d1fae5;border-radius:9999px;padding:2px 8px;}'
      +'.fc-pr{font-size:18px;font-weight:800;white-space:nowrap;color:#111827;} .fc-sp{width:16px;height:16px;border:2px solid #cbd5e1;border-top-color:transparent;border-radius:50%;display:inline-block;animation:fcspin 1s linear infinite;}'
      +'@keyframes fcspin{to{transform:rotate(360deg)}} .fc-ft{padding:10px 18px 18px;font-size:11px;color:#9ca3af;text-align:center;}';
    (D.head||R).appendChild(st);
  }
  function openSheet(){ var bd=D.getElementById('fc-bd'), sh=D.getElementById('fc-sh'); if(bd) bd.style.display='block'; if(sh){ requestAnimationFrame(function(){ sh.classList.add('open'); }); } }
  function closeSheet(){ var bd=D.getElementById('fc-bd'), sh=D.getElementById('fc-sh'); if(sh) sh.classList.remove('open'); if(bd) bd.style.display='none'; }
  W.fcClose=closeSheet;

  function ensureSheet(){
    if(D.getElementById('fc-sh')) return;
    var bd=D.createElement('div'); bd.id='fc-bd'; bd.onclick=closeSheet; R.appendChild(bd);
    var sh=D.createElement('div'); sh.id='fc-sh';
    sh.innerHTML='<div class="fc-grab"></div><div class="fc-hd"><div class="fc-ti" id="fc-ti">Comparing prices…</div><button class="fc-x" id="fc-xb">✕</button></div><div class="fc-list" id="fc-list"></div><div class="fc-ft" id="fc-ft">Prices are indicative.</div>';
    R.appendChild(sh);
    var xb=D.getElementById('fc-xb'); if(xb) xb.onclick=closeSheet;
  }
  function ensureButton(){
    var b=D.getElementById('fc-btn');
    if(!b){
      b=D.createElement('button'); b.id='fc-btn'; b.textContent='Compare Prices';
      b.onclick=function(){ var id=itinId(); if(!id) return; var l=D.getElementById('fc-list'); if(l) l.innerHTML='<div class="fc-row"><div class="fc-nm">Loading…</div></div>'; openSheet(); if(W.mobileApp&&W.mobileApp.postMessage) W.mobileApp.postMessage({detail:{action:'compare', itin:id}}); };
      R.appendChild(b);
    }
    b.style.display = isItin() ? 'block' : 'none';
  }

  if(!W.__fcMsg){
    W.__fcMsg=true;
    W.addEventListener('messageFromNative', function(ev){
      var d=(ev&&ev.detail)?ev.detail:ev; if(!d||d.type!=='fc-state') return;
      ensureSheet(); var s=d.state||{};
      var ti=D.getElementById('fc-ti'); if(ti) ti.textContent=s.title||'Price comparison';
      var ft=D.getElementById('fc-ft'); if(ft) ft.textContent=s.footer||'Prices are indicative.';
      var h=''; (s.rows||[]).forEach(function(r){
        h+='<div class="fc-row'+(r.isBest?' best':'')+'"><div><div class="fc-nm">'+r.name+(r.isBest?'<span class="fc-badge">🏆 Best price</span>':'')+'</div><div class="fc-sub">'+(r.sub||'')+'</div></div><div class="fc-pr">'+(r.price!=null?r.price:(r.status==='fetching'?'<span class="fc-sp"></span>':'—'))+'</div></div>';
      });
      var list=D.getElementById('fc-list'); if(list) list.innerHTML=h; openSheet();
    });
  }

  function tick(){ try{ ensureStyle(); ensureSheet(); ensureButton(); }catch(e){} }
  if(!W.__fcTimer){ W.__fcTimer=setInterval(tick, 700); }
  tick();
  true;
})();
`

// --- internal row model ---
interface Row {
  id: string
  name: string
  isCleartrip: boolean
  status: ScrapeResult['status'] | 'fetching'
  priceAED: number | null
  airline?: string | null
  duration?: string | null
  stops?: number | null
}

function postState(title: string, rowsMap: Map<string, Row>, footer: string) {
  const rows = [...rowsMap.values()]
  let bestId: string | null = null
  let best = Infinity
  for (const r of rows) {
    if (r.status === 'success' && r.priceAED != null && r.priceAED < best) {
      best = r.priceAED
      bestId = r.id
    }
  }
  const rank = (r: Row) => (r.status === 'success' && r.priceAED != null ? 0 : r.status === 'fetching' ? 1 : 2)
  rows.sort((a, b) => rank(a) - rank(b) || (a.priceAED ?? 0) - (b.priceAED ?? 0))

  const display = rows.map((r) => ({
    name: r.name,
    icon: r.isCleartrip ? '🏠' : r.status === 'success' ? '✈️' : r.status === 'fetching' ? '⏳' : '⚠️',
    price: r.status === 'success' && r.priceAED != null ? `AED ${r.priceAED.toLocaleString()}` : null,
    sub:
      r.status === 'success'
        ? [r.airline, r.duration, r.stops != null ? (r.stops === 0 ? 'Nonstop' : `${r.stops} stop`) : null]
            .filter(Boolean)
            .join(' · ')
        : r.status === 'fetching'
          ? 'Fetching…'
          : 'Unavailable',
    status: r.status,
    isBest: r.id === bestId,
  }))
  InAppBrowser.postMessage({ detail: { type: 'fc-state', state: { title, footer, rows: display } } }).catch(() => {})
}

function rowFromScrape(r: ScrapeResult | RankedPrice): Row {
  return {
    id: r.competitorId,
    name: r.competitorName,
    isCleartrip: r.competitorId === 'cleartrip',
    status: r.status,
    priceAED: r.priceAED,
    airline: r.airline,
    duration: r.duration,
    stops: r.stops,
  }
}

async function runCompare(itin: string) {
  log(`runCompare START — itinerary=${itin}`)
  const rows = new Map<string, Row>()
  const [comps, sel] = await Promise.all([
    getCompetitors().catch((e) => {
      warn('getCompetitors failed', e)
      return []
    }),
    getItinerary(itin).catch((e) => {
      warn('getItinerary failed', e)
      return null
    }),
  ])
  log(`backend competitors enabled: [${comps.map((c) => c.id).join(', ') || 'none'}]`)
  log(
    sel
      ? `itinerary resolved — selected: ${sel.selectedFlight?.airline} ${sel.selectedFlight?.flightNumber} AED ${sel.selectedFlight?.priceAED}`
      : 'itinerary did NOT resolve — baseline price will be blank',
  )
  rows.set('cleartrip', {
    id: 'cleartrip',
    name: 'Cleartrip.ae',
    isCleartrip: true,
    status: 'success',
    priceAED: sel?.selectedFlight?.priceAED ?? null,
    airline: sel?.selectedFlight?.airline,
    duration: sel?.selectedFlight?.duration,
    stops: sel?.selectedFlight?.stops,
  })
  for (const c of comps) rows.set(c.id, { id: c.id, name: c.name, isCleartrip: false, status: 'fetching', priceAED: null })

  // Mutable header text so the on-device ixigo scrape (which can land before or
  // after the backend completes) always re-renders with the current state.
  let title = 'Comparing prices…'
  let footer = 'Fetching live…'
  const render = () => postState(title, rows, footer)

  // ixigo: scraped on-device via the hidden WKWebView, in parallel with the
  // backend SSE. Seed a fetching row immediately so the user sees it pending.
  // `ixigoDone` guards the row from being overwritten by the backend's final
  // ranked list (ixigo is owned by the on-device path).
  let ixigoDone = false
  const canScrapeIxigo =
    Capacitor.isNativePlatform() && !!sel?.searchParams && !!sel?.selectedFlight
  if (canScrapeIxigo) {
    log('seeding ixigo row + firing on-device scrape in parallel with backend SSE')
    rows.set(IXIGO_ID, { id: IXIGO_ID, name: 'ixigo', isCleartrip: false, status: 'fetching', priceAED: null })
    scrapeIxigoFlight(sel!.searchParams, sel!.selectedFlight)
      .then((res) => {
        ixigoDone = true
        log(`on-device ixigo resolved — status=${res.status}${res.priceAED != null ? ` AED ${res.priceAED}` : ''}`)
        rows.set(IXIGO_ID, rowFromScrape(res))
        render()
      })
      .catch((e) => {
        ixigoDone = true
        warn('on-device ixigo threw (unexpected — scrapeIxigoFlight should never reject)', e)
      })
  } else {
    log(`on-device ixigo skipped — native=${Capacitor.isNativePlatform()} hasItinerary=${!!sel}`)
  }

  log(`seeded ${rows.size} row(s): [${[...rows.keys()].join(', ')}] — opening SSE to ${COMPARE_URL}`)
  render()

  const ctrl = new AbortController()
  try {
    await fetchEventSource(COMPARE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ itineraryId: itin, platform: PLATFORM }),
      signal: ctrl.signal,
      openWhenHidden: true,
      onmessage(ev) {
        if (!ev.data) return
        if (ev.event === 'competitor_result') {
          const r = JSON.parse(ev.data) as ScrapeResult
          // The on-device scrape owns the ixigo row — don't let the backend stomp it.
          if (r.competitorId === IXIGO_ID && canScrapeIxigo) {
            log(`SSE competitor_result for ${r.competitorId} IGNORED (on-device owns ixigo)`)
            return
          }
          log(`SSE competitor_result — ${r.competitorName}: ${r.status}${r.priceAED != null ? ` AED ${r.priceAED}` : ''}`)
          rows.set(r.competitorId, rowFromScrape(r))
          render()
        } else if (ev.event === 'complete') {
          const data = JSON.parse(ev.data) as { rankedPrices: RankedPrice[] }
          log(`SSE complete — backend ranked ${data.rankedPrices?.length ?? 0} row(s): [${(data.rankedPrices ?? []).map((r) => `${r.competitorId}:${r.status}`).join(', ')}]`)
          // Merge the backend's final rows in place (rather than replacing the
          // map) so the cleartrip baseline and on-device ixigo row survive.
          for (const r of data.rankedPrices ?? []) {
            if (r.competitorId === IXIGO_ID && (canScrapeIxigo || ixigoDone)) continue
            rows.set(r.competitorId, rowFromScrape(r))
          }
          const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          title = 'Price comparison'
          footer = `Prices are indicative. Last updated ${t}`
          render()
          // Safe to close the stream: if the on-device ixigo scrape is still
          // running, its .then() updates `rows` and re-renders independently.
          log(`closing SSE${!ixigoDone && canScrapeIxigo ? ' (on-device ixigo still running — will render when it lands)' : ''}`)
          ctrl.abort()
        } else if (ev.event === 'error') {
          warn('SSE error event from backend:', ev.data)
          title = 'Price comparison'
          footer = 'Comparison unavailable — showing what we have.'
          render()
        }
      },
      onerror(err) {
        warn('SSE transport error', err)
        throw err
      },
    })
  } catch (e) {
    if (!ctrl.signal.aborted) {
      warn('compare stream failed before completion', e)
      title = 'Price comparison'
      footer = 'Comparison unavailable.'
      render()
    }
  }
  log('runCompare END')
}

let started = false
export async function startCleartripApp() {
  if (started) return
  started = true

  const inject = () => InAppBrowser.executeScript({ code: OVERLAY }).catch(() => {})
  await InAppBrowser.addListener('browserPageLoaded', () => inject())
  await InAppBrowser.addListener('urlChangeEvent', () => setTimeout(inject, 500))
  await InAppBrowser.addListener('messageFromWebview', (event: any) => {
    const d = event?.detail
    if (d?.action === 'compare' && d?.itin) {
      log(`"Compare Prices" tapped on Cleartrip — itinerary=${d.itin}`)
      runCompare(String(d.itin))
    }
  })

  await InAppBrowser.openWebView({
    url: CLEARTRIP_URL,
    toolbarType: ToolBarType.BLANK, // no browser chrome — Cleartrip's own header is the header
    showReloadButton: false,
    // inject the overlay as soon as the first page is ready
    isPresentAfterPageLoad: true,
    preShowScript: OVERLAY,
  })
}

export { API_BASE }
