// In-memory TTL cache (~20 min). No Redis. Lost on restart, which is fine for a demo.
type Entry<T> = { value: T; expires: number }

const store = new Map<string, Entry<unknown>>()
const TTL = Number(process.env.CACHE_TTL_MS ?? 1_200_000)

export function cacheGet<T>(key: string): T | null {
  const e = store.get(key) as Entry<T> | undefined
  if (!e) return null
  if (Date.now() > e.expires) {
    store.delete(key)
    return null
  }
  return e.value
}

export function cacheSet<T>(key: string, value: T, ttl = TTL): void {
  store.set(key, { value, expires: Date.now() + ttl })
}

export function cacheKeys(): string[] {
  return [...store.keys()]
}
