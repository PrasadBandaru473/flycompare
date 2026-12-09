// Browser layer isolated behind one interface so the implementation
// (OpenClaw, Playwright, …) can be swapped without touching the agent graph.
export interface BrowserAdapter {
  // Navigate, wait for load, return DOM as readable text, then clean up the tab.
  scrapeUrl(url: string, opts?: { timeoutMs?: number }): Promise<string>
  health(): Promise<boolean>
}

// Selected at startup; swap the import to change backends.
// (A Playwright adapter would implement the same interface — zero graph changes.)
import { openClawAdapter } from './openclawAdapter'

export const browser: BrowserAdapter = openClawAdapter
