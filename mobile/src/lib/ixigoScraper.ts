/**
 * ixigoScraper.ts
 *
 * Scrapes ixigo flight search using a HIDDEN on-device WKWebView (the generic
 * native scraper plugin, still registered under the legacy jsName "MMTScraper").
 * ixigo serves its real results to a normal WebKit instance — no bot wall, no
 * API needed — so we render the page on-device and read the DOM.
 *
 * Flow:
 *   1. Build ixigo search URL from SearchParams (DDMMYYYY date, class e/b/f)
 *   2. Warm up ixigo homepage (Cloudflare cookie), then load the search URL
 *   3. Poll DOM every 1.5 s until flight cards appear
 *   4. Extract structured flight data via injected JS
 *   5. Convert prices INR → AED, match against the selected flight, return ScrapeResult
 *
 * NOTE: ixigo is a metasearch aggregator and defaults to INR; we convert to AED
 * with the same static rate the backend uses (fx/rates.ts: INR = 0.044).
 */

import { registerPlugin, Capacitor } from '@capacitor/core'
import type { SearchParams, ScrapeResult, SelectedFlight } from './types'

// ─── Native plugin bridge ────────────────────────────────────────────────────
// Generic "load a URL in a hidden WKWebView, poll the DOM, extract" plugin.
// (Registered under jsName "MMTScraper" for legacy reasons — it is site-agnostic.)
interface HiddenScraperPlugin {
  scrape(options: {
    url: string
    warmupUrl?: string
    pollScript: string
    extractScript: string
    timeoutMs: number
  }): Promise<{ data: string }>
  cancel(): Promise<void>
}

const HiddenScraper = registerPlugin<HiddenScraperPlugin>('MMTScraper')

// ixigo uses Cloudflare; loading the homepage first warms the __cf_bm cookie
// before we hit the results URL.
const IXIGO_WARMUP_URL = 'https://www.ixigo.com/'

// Step logging — filter the JS console for "[IXIGO-JS]".
const log = (...a: unknown[]) => console.log('[IXIGO-JS]', ...a)
const warn = (...a: unknown[]) => console.warn('[IXIGO-JS]', ...a)

// ─── Currency → AED (mirror of backend fx/rates.ts; demo-grade static rates) ──
const FX_TO_AED: Record<string, number> = { AED: 1, INR: 0.044, SAR: 0.98, USD: 3.67 }
function toAED(price: number, currency: string): number {
  return Math.round(price * (FX_TO_AED[currency] ?? 1))
}

// ─── URL builder ──────────────────────────────────────────────────────────────

export function buildIxigoUrl(p: SearchParams): string {
  // Verified working format:
  //   https://www.ixigo.com/search/result/flight?from=DXB&to=BOM&date=18062026
  //     &adults=2&children=0&infants=0&class=e&source=Search+Form
  // date is DDMMYYYY (no separators); class is a single letter e/b/f.
  const [y, m, d] = p.departureDate.split('-') // "2026-06-18" → ["2026","06","18"]
  const date = `${d}${m}${y}` // → "18062026"
  const cls = ({ economy: 'e', business: 'b', first: 'f' } as const)[p.cabinClass] ?? 'e'
  return (
    `https://www.ixigo.com/search/result/flight` +
    `?from=${p.origin}&to=${p.destination}&date=${date}` +
    `&adults=${p.adults}&children=${p.children ?? 0}&infants=${p.infants ?? 0}` +
    `&class=${cls}&source=Search+Form`
  )
}

// ─── DOM scripts (passed as strings → updatable without an Xcode rebuild) ─────

// ixigo renders a VIRTUALIZED list — only ~6 cards are in the DOM at a time, the
// rest are placeholder spacers until scrolled into view. So instead of a one-shot
// read, the poll script (run every 1.5s by the native layer) parses the currently
// rendered cards into window.__ix.flights, scrolls the results container down, and
// only returns a truthy count once it reaches the bottom (or a step cap). The
// extract script then returns the whole accumulated set.

// Shared per-card parser, injected into the page once on window.__ixParse.
const PARSER_JS = /* js */ `
window.__ixParse = function (card) {
  function q(root, sel) { var el = root.querySelector(sel); return el ? (el.innerText || el.textContent || '').trim() : ''; }
  function hhmm(s) { var m = (s || '').match(/\\d{1,2}:\\d{2}/); return m ? m[0] : ''; }
  var an = q(card, '[data-testid="airline-number"]'); // "SpiceJet • SG 5114"
  var airline = an, fnumStr = '';
  var dot = an.indexOf('\\u2022'); // •
  if (dot >= 0) { airline = an.slice(0, dot).trim(); fnumStr = an.slice(dot + 1).trim(); }
  var flightNumbers = fnumStr ? fnumStr.split(',').map(function (s) { return s.replace(/\\s+/g, ''); }).filter(Boolean) : [];
  var dep = '', arr = '', origin = '', dest = '', dur = '', stops = 0;
  var timing = card.querySelector('[data-testid="timing-tile"]');
  if (timing) {
    var times = timing.querySelectorAll('.body-lg');
    dep = hhmm(times[0] ? times[0].innerText : '');
    arr = hhmm(times[1] ? times[1].innerText : '');
    var codes = timing.querySelectorAll('.body-xs');
    origin = codes[0] ? (codes[0].innerText || '').trim() : '';
    var tt = (timing.innerText || '').replace(/\\s+/g, ' ');
    var dm = tt.match(/\\d+\\s*h(?:\\s*\\d+\\s*m)?|\\d+\\s*m\\b/);
    dur = dm ? dm[0].replace(/\\s+/g, '') : '';
    if (/non[- ]?stop/i.test(tt)) stops = 0;
    else { var sm = tt.match(/(\\d+)\\s*stop/i); stops = sm ? parseInt(sm[1], 10) : 0; }
    for (var i = codes.length - 1; i >= 0; i--) {
      var c = (codes[i].innerText || '').trim();
      if (/^[A-Z]{3}$/.test(c)) { dest = c; break; }
    }
  }
  var priceTxt = q(card, '[data-testid="pricing"]'); // "₹12,950" or "AED 565"
  var currency = (/₹|INR/i.test(priceTxt)) ? 'INR' : (/AED/i.test(priceTxt) ? 'AED' : 'INR');
  var priceRaw = parseFloat(priceTxt.replace(/[^0-9.]/g, '')) || 0;
  return {
    airline: airline, flightNumbers: flightNumbers, departure: dep, arrival: arr,
    origin: origin, destination: dest, duration: dur, stops: stops,
    priceRaw: priceRaw, currency: currency,
    _key: (an + '|' + dep + '|' + origin).replace(/\\s+/g, '')
  };
};
`

/**
 * Poll step: collect rendered cards → accumulate → scroll down. Returns 0 while
 * still scrolling, and the total accumulated count once we've reached the bottom
 * (count stable) or hit the step cap. >0 makes the native layer run EXTRACT.
 */
const POLL_SCRIPT =
  PARSER_JS +
  /* js */ `
(function () {
  var S = window.__ix || (window.__ix = { flights: {}, prevCount: -1, stable: 0, steps: 0 });
  document.querySelectorAll('[data-testid="flight-listing"]').forEach(function (card) {
    try {
      var f = window.__ixParse(card);
      if (f.airline && f.priceRaw > 0) { var k = f._key || JSON.stringify(f); if (!S.flights[k]) S.flights[k] = f; }
    } catch (e) {}
  });
  var count = Object.keys(S.flights).length;

  // Scroll the results container (virtualized list) to render the next batch.
  var sc = document.querySelector('.overflow-y-auto.h-dvh') || document.scrollingElement || document.documentElement;
  var atBottom = false;
  if (sc) {
    var before = sc.scrollTop;
    sc.scrollTop = before + Math.max(500, sc.clientHeight * 0.9);
    atBottom = (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 8) || (sc.scrollTop === before && before > 0);
  }

  S.steps++;
  if (count === S.prevCount) S.stable++; else S.stable = 0;
  S.prevCount = count;

  // Done = scrolled to the bottom and count has settled, OR step cap (~stay well
  // under the native 40s timeout: 16 polls × 1.5s ≈ 24s).
  var done = (count > 0 && atBottom && S.stable >= 1) || S.steps >= 16;
  return done ? count : 0;
})()
`

/** Return the full accumulated set the poll script collected. */
const EXTRACT_SCRIPT = /* js */ `
(function () {
  var S = window.__ix || { flights: {} };
  return JSON.stringify(Object.keys(S.flights).map(function (k) { return S.flights[k]; }));
})()
`

// ─── Flight matching ───────────────────────────────────────────────────────────

interface IxigoFlight {
  airline: string
  flightNumbers: string[]
  departure: string
  arrival: string
  origin: string
  destination: string
  duration: string
  stops: number
  priceRaw: number
  currency: string
  priceAED: number
}

const normFnum = (s: string) => s.replace(/[\s-]/g, '').toUpperCase()

function matchFlight(flights: IxigoFlight[], selected: SelectedFlight): IxigoFlight | null {
  if (!flights.length) return null

  // 1 ─ Exact flight-number match
  const targetNums = (selected.flightNumbers ?? [selected.flightNumber]).filter(Boolean).map(normFnum)
  const exact = flights.find((f) => f.flightNumbers.some((fn) => targetNums.includes(normFnum(fn))))
  if (exact) return exact

  // 2 ─ Same airline + departure time
  const targetDep = selected.departureTime?.match(/\d{1,2}:\d{2}/)?.[0]
  const airlinePrefix = selected.airline?.toLowerCase().slice(0, 4) ?? ''
  if (targetDep && airlinePrefix) {
    const m = flights.find((f) => f.departure === targetDep && f.airline.toLowerCase().includes(airlinePrefix))
    if (m) return m
  }

  // 3 ─ Cheapest same-airline flight (loose fallback)
  if (airlinePrefix) {
    const same = flights
      .filter((f) => f.airline.toLowerCase().includes(airlinePrefix))
      .sort((a, b) => a.priceAED - b.priceAED)
    if (same.length) return same[0]
  }
  return null
}

// ─── Public API ──────────────────────────────────────────────────────────────

const COMPETITOR_ID = 'ixigo'
const COMPETITOR_NAME = 'ixigo'

/**
 * Scrape ixigo for the same flight as `selected` and return a ScrapeResult.
 * Only runs on native (iOS); on web it returns status='unavailable'.
 */
export async function scrapeIxigoFlight(
  params: SearchParams,
  selected: SelectedFlight,
  timeoutMs = 40000, // warmup (~4s) + search load + progressive render
): Promise<ScrapeResult> {
  const url = buildIxigoUrl(params)
  const scrapedAt = new Date().toISOString()
  const base = { competitorId: COMPETITOR_ID, competitorName: COMPETITOR_NAME, url, scrapedAt }
  const fail = (status: ScrapeResult['status']): ScrapeResult => ({
    ...base, priceRaw: null, currency: 'AED', priceAED: null, airline: null, stops: null, duration: null, status,
  })

  log('scrapeIxigoFlight() start', {
    route: `${params.origin}→${params.destination}`,
    date: params.departureDate,
    selected: `${selected.airline} ${selected.flightNumber}`,
    url,
  })

  if (!Capacitor.isNativePlatform()) {
    warn('not native — ixigo scrape only runs on iOS device/simulator. Returning unavailable.')
    return fail('unavailable')
  }

  const t0 = Date.now()
  try {
    log(`calling native hidden scraper (timeout ${timeoutMs}ms)…`)
    const { data } = await HiddenScraper.scrape({
      url,
      warmupUrl: IXIGO_WARMUP_URL,
      pollScript: POLL_SCRIPT,
      extractScript: EXTRACT_SCRIPT,
      timeoutMs,
    })
    log(`native returned in ${Date.now() - t0}ms — ${data?.length ?? 0} chars`)
    log('raw extracted JSON:', data)

    let raw: Omit<IxigoFlight, 'priceAED'>[] = []
    try {
      raw = JSON.parse(data)
    } catch (e) {
      warn('JSON.parse failed — parse_error', e)
      return fail('parse_error')
    }
    if (!raw.length) {
      warn('0 flights extracted — selectors may need updating (see [MMT-Native] DIAGNOSTICS)')
      return fail('parse_error')
    }

    // Convert every price to AED so it's comparable with the other rows.
    const flights: IxigoFlight[] = raw.map((f) => ({ ...f, priceAED: toAED(f.priceRaw, f.currency) }))
    log(`parsed ${flights.length} flight(s):`, flights.map((f) => `${f.airline} ${f.flightNumbers.join(',')} ${f.origin}→${f.destination} ${f.departure} ${f.priceRaw}${f.currency}→AED${f.priceAED}`))

    const match = matchFlight(flights, selected)
    if (!match) {
      warn(`no match among ${flights.length} candidates — parse_error`)
      return fail('parse_error')
    }

    // Verification log: matched ixigo flight in full, original currency + AED,
    // alongside the selected Cleartrip flight we matched it against.
    log('✓ MATCHED ixigo flight (verify):', {
      airline: match.airline,
      flightNumbers: match.flightNumbers,
      route: `${match.origin || '?'}→${match.destination || '?'}`,
      depart: match.departure,
      arrive: match.arrival,
      duration: match.duration,
      stops: match.stops,
      priceOriginal: `${match.priceRaw} ${match.currency}`,
      priceAED: match.priceAED,
      conversion: `${match.priceRaw} ${match.currency} × ${(FX_TO_AED[match.currency] ?? 1)} = AED ${match.priceAED}`,
      matchedAgainstSelected: `${selected.airline} ${selected.flightNumber} @ ${selected.departureTime ?? '?'}`,
    })
    return {
      ...base,
      priceRaw: match.priceRaw,
      currency: match.currency,
      priceAED: match.priceAED,
      airline: match.airline,
      stops: match.stops,
      duration: match.duration,
      status: 'success',
    }
  } catch (e: any) {
    const isTimeout = e?.message === 'timeout'
    warn(`scrape failed after ${Date.now() - t0}ms — ${isTimeout ? 'timeout' : 'unavailable'}: "${e?.message}"`)
    return fail(isTimeout ? 'timeout' : 'unavailable')
  }
}
