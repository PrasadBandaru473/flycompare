# FlyCompare — Backend (Phase 1)

Standalone POC backend for live flight price comparison (Cleartrip / Flyin).
Node 20+ / Express / TypeScript / LangGraph.js. In-memory cache (no Redis).

**Phase 1 status:** backend skeleton complete and verified with **mock data**
(`USE_MOCK_SEARCH=true`, `USE_MOCK_SCRAPE=true`). Real Cleartrip/Flyin APIs, OpenClaw,
and Gemini parsing are wired but disabled behind flags until Phases 2–4.

## Run

```bash
cd flycompare/backend
cp .env.example .env        # already present; mocks on by default
npm install
npm run dev                 # tsx watch, http://localhost:3001
```

`npm run typecheck` runs `tsc --noEmit`.

## Endpoints

`GET /health` — status, flags, enabled competitors, browser health.

`GET /api/search?origin=DXB&destination=BOM&date=2025-08-15&adults=1&children=0&infants=0&cabin=economy&platform=cleartrip`
— normalised `FlightResult[]` for Cleartrip or Flyin.

`POST /api/compare` — **SSE stream**. Body:

```json
{
  "searchParams": { "origin":"DXB","destination":"BOM","departureDate":"2025-08-15","adults":1,"children":0,"infants":0,"cabinClass":"economy" },
  "selectedFlight": { "airline":"IndiGo","flightNumber":"6E-740","priceAED":850,"stops":0,"duration":"4h 50m" },
  "platform": "cleartrip"
}
```

Events: `competitor_result` (one per competitor as it resolves, already in AED) →
`complete` (authoritative `rankedPrices` incl. injected Cleartrip baseline, `totalMs`).
On a cache hit the cached results are **replayed staggered** (600–1200ms apart) so a
warmed route still appears live, with `"cached": true` on `complete`.

## Verify the stream

```bash
BODY='{"searchParams":{"origin":"DXB","destination":"BOM","departureDate":"2025-08-15","adults":1,"children":0,"infants":0,"cabinClass":"economy"},"selectedFlight":{"airline":"IndiGo","flightNumber":"6E-740","priceAED":850,"stops":0,"duration":"4h 50m"},"platform":"cleartrip"}'
# Call once (cache miss = live), again (cache hit = staggered replay):
curl -sN -X POST http://localhost:3001/api/compare -H "Content-Type: application/json" -d "$BODY"
curl -sN -X POST http://localhost:3001/api/compare -H "Content-Type: application/json" -d "$BODY"
```

## Architecture notes

- **Competitors** (`src/competitors/`) are decoupled: add one object in `sites/` and
  list it in `registry.ts`; the graph fans out over enabled competitors automatically.
- **Browser** is behind `BrowserAdapter` (`src/browser/adapter.ts`). The OpenClaw HTTP
  client is one implementation; a Playwright adapter would drop in with zero graph changes.
  ⚠️ The OpenClaw gateway API is **unverified** — see `../OPENCLAW_SETUP.md`.
- **Normalize-per-scrape:** each scrape node converts its own price to AED before
  returning, so every `competitor_result` is self-contained. The 🏆 best-price badge is
  a client-side running minimum; `complete` carries the authoritative ranking.
- **Cache** (`src/cache/memoryCache.ts`) is a process-local TTL `Map` (~20 min), keyed
  including `platform`. Lost on restart — warm it before a demo and do not restart after.
- **Langfuse** (`src/langfuse/`) no-ops cleanly when keys are absent. Never logs `priceAED`.

## Phase 1 dev flags (`.env`)

| flag | default | effect |
|---|---|---|
| `USE_MOCK_SEARCH` | `true` | `/api/search` returns deterministic mock flights instead of vendor APIs |
| `USE_MOCK_SCRAPE` | `true` | scrape nodes return deterministic mock AED prices (Goibibo intentionally "unavailable" to demo graceful failure) instead of OpenClaw + Gemini |
| `REPLAY_MIN_MS` / `REPLAY_MAX_MS` | `600` / `1200` | staggered cache-replay spacing |

Set both mock flags to `false` once real integrations land (Phase 3).
