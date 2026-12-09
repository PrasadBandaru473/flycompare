// Tiny structured console logger so you can follow every step in the terminal.
const t = () => new Date().toISOString().slice(11, 23) // HH:MM:SS.mmm

export function log(scope: string, msg: string, extra?: unknown): void {
  if (extra !== undefined) console.log(`[${t()}] [${scope}] ${msg}`, extra)
  else console.log(`[${t()}] [${scope}] ${msg}`)
}

export function warn(scope: string, msg: string, extra?: unknown): void {
  if (extra !== undefined) console.warn(`[${t()}] [${scope}] ⚠ ${msg}`, extra)
  else console.warn(`[${t()}] [${scope}] ⚠ ${msg}`)
}
