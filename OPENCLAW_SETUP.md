# OpenClaw — Setup for FlyCompare (corrected against real docs)

OpenClaw (v2026.6.x) is an AI-assistant **Gateway** with a bundled **browser**
plugin (an isolated, headless, agent-controlled Chromium). FlyCompare drives that
browser over the Gateway's HTTP API. The token stays **server-side** in the
backend; the mobile app never sees it.

> The spec's `openclaw start --profile managed --headless` + `:18800/browser/*`
> REST API **do not exist**. The real surfaces are below. Verified against:
> - https://docs.openclaw.ai/gateway/tools-invoke-http-api
> - https://docs.openclaw.ai/tools/browser
> - https://docs.openclaw.ai/cli/browser

## How FlyCompare talks to OpenClaw

`backend/src/browser/openclawAdapter.ts` calls:

```
POST http://127.0.0.1:18789/tools/invoke
Authorization: Bearer <OPENCLAW_GATEWAY_TOKEN>
Content-Type: application/json

{ "tool": "browser", "action": "navigate", "args": { "profile": "openclaw", "url": "<flight-url>" } }
```

Per scrape: `start` (once) → `navigate` → settle delay → `snapshot` (AI/ARIA text
tree, fed to Gemini). `/tools/invoke` returns `{ "ok": true, "result": ... }`.

> ⚠️ `127.0.0.1:18789` is the port reported by **your** gateway. If you change
> `gateway.port`, update `OPENCLAW_GATEWAY_URL`. The browser control service and
> per-profile CDP ports (18791, 18800-18899) are internal — don't point the
> adapter at them.

## One-time setup

```bash
# 1. Configure the gateway + a stable auth token (doctor showed gateway.mode unset)
openclaw setup                         # baseline config + workspace
openclaw config set gateway.mode local
openclaw config set gateway.auth.mode token
openclaw config set gateway.auth.token "<choose-a-strong-token>"

# 2. Enable the bundled browser plugin (needs BOTH of these), then restart gateway
openclaw config set plugins.entries.browser.enabled true
openclaw config set browser.enabled true

# 3. Allow navigation to the flight domains (SSRF policy is fail-closed by default!)
#    Without this, navigate/open to wego/almosafer/goibibo is blocked.
openclaw config set browser.ssrfPolicy.hostnameAllowlist \
  '["*.wego.com","*.almosafer.com","*.goibibo.com"]'

# 4. Start the gateway, then the managed browser
openclaw gateway run            # or: openclaw daemon start
openclaw browser --browser-profile openclaw start --headless
```

Put the token in `backend/.env`:

```
OPENCLAW_GATEWAY_URL=http://127.0.0.1:18789
OPENCLAW_GATEWAY_TOKEN=<the-token-you-set>
OPENCLAW_BROWSER_PROFILE=openclaw
OPENCLAW_BROWSER_HEADLESS=true
```

## Smoke test — run these and confirm before flipping `USE_MOCK_SCRAPE=false`

```bash
TOKEN=<your-token>

# (a) Browser control plane healthy?
curl -sS http://127.0.0.1:18789/tools/invoke \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"tool":"browser","action":"status","args":{"profile":"openclaw"}}'

# (b) Navigate to a known-good site (separates CDP health from SSRF/nav policy)
curl -sS http://127.0.0.1:18789/tools/invoke \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"tool":"browser","action":"navigate","args":{"profile":"openclaw","url":"https://example.com"}}'

# (c) Read the page back — THIS is the shape the adapter parses; paste the output
curl -sS http://127.0.0.1:18789/tools/invoke \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"tool":"browser","action":"snapshot","args":{"profile":"openclaw","urls":true}}'

# (d) The real target — expect this to need the hostnameAllowlist from step 3
curl -sS http://127.0.0.1:18789/tools/invoke \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"tool":"browser","action":"navigate","args":{"profile":"openclaw","url":"https://www.wego.com"}}'
```

**What to send back:** the JSON from (a) and (c), and whether (d) succeeds or
returns an SSRF/navigation policy error. The `snapshot` `result` shape from (c)
lets me finalize `snapshotToText()` field-mapping in the adapter; right now it
guesses common field names (`snapshot`/`text`/`ai`/...).

## Failure classes (from the docs)

- **CDP not reachable after start** → browser control plane unhealthy; `status`/`start` fail. Fix Chromium launch first.
- **Navigation SSRF block** → `start`/`status` succeed but `navigate` fails on a target. Add the domain to `hostnameAllowlist`.
- **Tool not available (404 from /tools/invoke)** → `browser` filtered by tool policy, or listed in `gateway.tools.deny`. Ensure it isn't denied.

## Reality check for the demo

Even wired correctly, live-scraping consumer flight sites is fragile: bot
detection, CAPTCHAs, lazy-loaded fares, and OpenClaw's SSRF guard. For a CTO demo
that must not break, keep `USE_MOCK_SCRAPE=true` for the rehearsed route (warm
cache + staggered replay = reliably "live-feeling"), and use OpenClaw to prove
real scraping on one or two cooperative sites. Free hosted CDP options that
reduce blocking (Browserbase has built-in CAPTCHA solving / stealth) can be
configured via `browser.profiles.<name>.cdpUrl` — see docs.openclaw.ai/tools/browser.

## Playwright fallback (still valid)

If you'd rather not depend on OpenClaw, implement a `playwrightAdapter` with the
same `BrowserAdapter` interface and change the single import in
`backend/src/browser/adapter.ts`. Zero changes to the agent graph.
