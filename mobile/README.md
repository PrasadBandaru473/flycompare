# FlyCompare — Mobile (React + Capacitor, iOS)

Two ways to compare, same backend:
- **Custom UI** (works on web + mobile): Search → Results → Itinerary → **Compare prices** → live SSE with a 🏆 best-price badge.
- **Browse Cleartrip & Compare** (mobile only): opens the real cleartrip.ae in an
  in-app WebView (`@capgo/capacitor-inappbrowser`); we inject a floating Compare
  button; on an itinerary page it reads the `itinId` from the URL, hands it back to
  the app, and we resolve + compare via the backend (`/api/itinerary/:id` → `/api/compare`).

Capacitor **8** (the WebView-inject plugin requires it). Run `npm install` (or
`scripts/prep-ios.sh`) to pull the right versions.

## Run in the browser (fastest dev loop)

```bash
cd flycompare/mobile
cp .env.example .env        # set VITE_API_BASE_URL (localhost ok for browser)
npm install
npm run dev                 # http://localhost:5173  (backend must be on :3001)
```

## Run on a real iPhone (the demo)

**Easy path:** `bash scripts/prep-ios.sh` does it all — detects your LAN IP and writes
`.env`, builds, runs `cap add ios` + `cap sync`, and patches Info.plist with the ATS
exception. Then `npx cap open ios`, pick a signing Team, and Run. (Requires Xcode +
CocoaPods; make sure the backend is running on the Mac first.)

Manual steps below if you prefer to do it by hand. The phone calls the MacBook over
plain HTTP on the LAN, so three things must line up.

1. **Point the app at the MacBook's LAN IP** (not localhost):
   ```bash
   ifconfig | grep "inet " | grep -v 127.0.0.1     # e.g. 192.168.1.50
   echo 'VITE_API_BASE_URL=http://192.168.1.50:3001' > .env
   ```
2. **Build + add iOS + sync:**
   ```bash
   npm install
   npm run build
   npx cap add ios          # first time only
   npm run cap:sync
   npm run cap:ios          # opens Xcode
   ```
3. **iOS App Transport Security (DEMO-KILLER).** iOS blocks cleartext HTTP and
   fails *silently*. `capacitor.config.ts` already sets `server.cleartext` +
   `allowNavigation`, but you must also allow it in **`ios/App/App/Info.plist`**.
   Add inside the top-level `<dict>`:

   ```xml
   <key>NSAppTransportSecurity</key>
   <dict>
     <key>NSAllowsArbitraryLoads</key><true/>
   </dict>
   ```

   (Tighter alternative: scope it to your LAN IP via `NSExceptionDomains`.)

Then run on the device from Xcode. Confirm the **MacBook and iPhone are on the
same Wi‑Fi**, the backend is running (`npm run dev` in `backend/`), and CORS
includes `capacitor://localhost` (it does by default).

## Backend contract

- `GET /api/search?origin&destination&date&adults&children&infants&cabin&platform` → `{ flights, searchId, searchedAt }`
- `POST /api/compare` (SSE) body `{ searchParams, selectedFlight, platform }`:
  - `competitor_result` events (one per competitor, AED) → rows upsert; 🏆 badge is a client-side running min
  - `complete` event → authoritative `rankedPrices` (incl. injected baseline) replaces rows

## Notes

- Uses `@microsoft/fetch-event-source` for POST SSE (native `EventSource` is GET-only).
- HashRouter (Capacitor-friendly). Competitor rows tap through to their site via `@capacitor/browser`.
- Set `VITE_API_BASE_URL` before `npm run build` — Vite inlines env at build time.
