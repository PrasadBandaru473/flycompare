# FlyCompare

A proof of concept that compares a flight's price across travel sites, live.
Pick a flight on Cleartrip and the app shows what the same flight costs on Almosafer, Almatar,
Wego and others, with all prices converted to AED.

- `backend/` — Node + Express + TypeScript. Fetches each site's price and streams results to the
  app over server-sent events.
- `mobile/` — React + Capacitor iOS app. Also runs in a desktop browser.
- `scripts/` — one-off probes used while working out each site's API.

<img src="docs/screenshots/price-comparison.png" alt="Price comparison sheet over a Cleartrip itinerary in the iOS app" width="280">

## Requirements

- Node.js 20 or newer
- For the iOS app: a Mac with Xcode and CocoaPods
- A Gemini API key
- Optional: an [OpenClaw](OPENCLAW_SETUP.md) gateway, for sites that need a real browser

## Run

Start the backend:

```bash
cd backend
cp .env.example .env     # then fill in the values, see below
npm install
npm run dev              # http://localhost:3001
```

Start the app in a browser:

```bash
cd mobile
cp .env.example .env     # set VITE_API_BASE_URL=http://localhost:3001
npm install
npm run dev              # http://localhost:5173
```

To run on an iPhone, see [mobile/README.md](mobile/README.md). The phone reaches the backend over
your local network, so `VITE_API_BASE_URL` must be the Mac's LAN IP, not `localhost`.

## Configuration

All secrets live in `backend/.env`, which is git-ignored. `backend/.env.example` lists every variable.
The ones you must set:

| Variable | What it is |
|---|---|
| `GEMINI_API_KEY` | Gemini key, used to parse scraped pages |
| `ALMOSAFER_API_TOKEN` | The client token Almosafer's own web app sends; copy it from the site's network requests |
| `OPENCLAW_GATEWAY_URL`, `OPENCLAW_GATEWAY_TOKEN` | Only if you use the OpenClaw browser adapter |

A competitor with no working credentials returns no price; the others still load.

## More detail

- [backend/README.md](backend/README.md) — endpoints, the compare stream, architecture
- [mobile/README.md](mobile/README.md) — iPhone build steps
- [OPENCLAW_SETUP.md](OPENCLAW_SETUP.md) — browser gateway setup

## Note

This is a personal learning project. It reads publicly available prices from third-party sites,
which can change or block access at any time. Check each site's terms before using it for anything
beyond experimenting.
