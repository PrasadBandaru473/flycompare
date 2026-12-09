// OpenClaw browser adapter — drives OpenClaw's managed headless browser via the
// Gateway HTTP API (`POST /tools/invoke`, bearer auth). This is the real,
// documented surface (docs.openclaw.ai/gateway/tools-invoke-http-api and
// docs.openclaw.ai/tools/browser), replacing the spec's fabricated
// `:18800/browser/*` REST endpoints.
//
// Request shape:  POST {GATEWAY}/tools/invoke
//   { "tool": "browser", "action": "<verb>", "args": { ... } }
//   Authorization: Bearer <OPENCLAW_GATEWAY_TOKEN>
// Response:        { "ok": true, "result": <toolResult> }  |  { "ok": false, "error": {...} }
//
// The agent `browser` tool exposes: start/stop/status/navigate/open/snapshot/
// screenshot/close/act. We read pages with `snapshot` (an AI/ARIA text tree),
// not `evaluate`/raw HTML — `evaluate` is a control-API/CLI verb, not an
// agent-tool action over /tools/invoke.
//
// ⚠️ PENDING LIVE VERIFICATION: exact `result` shapes (snapshot payload field
// names) and `args` keys are from the docs, not yet confirmed against a running
// gateway. The smoke test in OPENCLAW_SETUP.md exercises these directly so the
// parsing here can be finalized once real output is seen.
import axios, { type AxiosInstance } from 'axios'
import type { BrowserAdapter } from './adapter'

const BASE = process.env.OPENCLAW_GATEWAY_URL ?? 'http://127.0.0.1:18789'
const TOKEN = process.env.OPENCLAW_GATEWAY_TOKEN ?? ''
const PROFILE = process.env.OPENCLAW_BROWSER_PROFILE ?? 'openclaw'
const HEADLESS = (process.env.OPENCLAW_BROWSER_HEADLESS ?? 'true') !== 'false'
const SETTLE_MS = Number(process.env.OPENCLAW_SETTLE_MS ?? 2500)

const http: AxiosInstance = axios.create({
  baseURL: BASE,
  headers: {
    'Content-Type': 'application/json',
    ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
  },
})

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// One shared managed browser → serialize scrapes so concurrent fan-out branches
// don't fight over the same tab. Reliability > raw speed for a live demo; the
// warm-cache + staggered-replay path is what carries the demo anyway.
let chain: Promise<unknown> = Promise.resolve()
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn)
  chain = run.catch(() => {})
  return run
}

async function invoke(action: string, args: Record<string, unknown>, timeoutMs = 15000): Promise<any> {
  const res = await http.post(
    '/tools/invoke',
    { tool: 'browser', action, args: { profile: PROFILE, ...args } },
    { timeout: timeoutMs },
  )
  const data = res.data
  if (data && data.ok === false) {
    throw new Error(data.error?.message ?? `browser ${action} failed`)
  }
  return data?.result
}

// Start the managed browser once per process (idempotent — a no-op if already
// running). Errors are swallowed so a transient start hiccup doesn't kill a scrape.
let started: Promise<void> | null = null
function ensureStarted(): Promise<void> {
  if (!started) {
    started = invoke('start', { headless: HEADLESS }, 20000)
      .then(() => undefined)
      .catch(() => undefined)
  }
  return started
}

// OpenClaw tool results follow the MCP content-block shape (confirmed against a
// live gateway):
//   result = { content: [{ type: "text", text: "<payload>" }], details: {...} }
// Browser snapshots additionally wrap the page text in a prompt-injection guard
// envelope:
//   SECURITY NOTICE: ...
//   <<<EXTERNAL_UNTRUSTED_CONTENT id="...">>>
//   Source: Browser
//   ---
//   <actual AI/ARIA snapshot>
//   <<<END_EXTERNAL_UNTRUSTED_CONTENT id="...">>>
// We unwrap to the inner snapshot before handing it to Gemini. (Safe here: the
// Gemini call uses a strict responseSchema, so the worst a malicious page can do
// is yield a wrong price — never tool execution.)
function unwrapUntrusted(text: string): string {
  const m = text.match(
    /<<<EXTERNAL_UNTRUSTED_CONTENT[^>]*>>>([\s\S]*?)<<<END_EXTERNAL_UNTRUSTED_CONTENT/,
  )
  let inner = m ? m[1] : text
  inner = inner.replace(/^\s*Source:.*\n---\n/, '') // drop "Source: Browser\n---\n" header
  return inner.trim()
}

function snapshotToText(result: unknown): string {
  if (typeof result === 'string') return unwrapUntrusted(result)
  if (result && typeof result === 'object') {
    const r = result as Record<string, any>

    if (Array.isArray(r.content)) {
      const text = r.content
        .filter((c: any) => c && c.type === 'text' && typeof c.text === 'string')
        .map((c: any) => c.text as string)
        .join('\n')
        .trim()
      if (text) return unwrapUntrusted(text)
    }
    if (typeof r.text === 'string') return unwrapUntrusted(r.text)
    if (r.details && typeof r.details === 'object') return JSON.stringify(r.details)
    for (const key of ['snapshot', 'ai', 'aria', 'tree', 'data']) {
      if (typeof r[key] === 'string') return unwrapUntrusted(r[key] as string)
    }
    return JSON.stringify(result)
  }
  return String(result ?? '')
}

export const openClawAdapter: BrowserAdapter = {
  async scrapeUrl(url, opts) {
    return serialize(async () => {
      await ensureStarted()
      // The first navigate after a cold browser launch can race readiness and
      // fail with a generic tool_error; retry once after a short pause.
      try {
        await invoke('navigate', { url }, opts?.timeoutMs ?? 12000)
      } catch {
        await sleep(800)
        await invoke('navigate', { url }, opts?.timeoutMs ?? 12000)
      }
      // Agent tool has no `wait` action; give lazy-loaded fares time to render.
      await sleep(SETTLE_MS)
      const result = await invoke('snapshot', { urls: true }, opts?.timeoutMs ?? 12000)
      return snapshotToText(result)
    })
  },

  async health() {
    try {
      await invoke('status', {}, 3000)
      return true
    } catch {
      return false
    }
  },
}
