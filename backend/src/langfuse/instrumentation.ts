// Langfuse tracing. No-ops cleanly when keys are absent (Phase 1 default), so the
// app runs without a Langfuse account. When keys are set, every node + Gemini call
// can be wrapped in spans.
//
// ⚠️ Never log priceAED values (commercial sensitivity). Log only status, latency, rank.
import { Langfuse } from 'langfuse'

const enabled = Boolean(process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY)

const client = enabled
  ? new Langfuse({
      publicKey: process.env.LANGFUSE_PUBLIC_KEY!,
      secretKey: process.env.LANGFUSE_SECRET_KEY!,
      baseUrl: process.env.LANGFUSE_HOST ?? 'https://cloud.langfuse.com',
    })
  : null

export interface TraceHandle {
  span(name: string, metadata?: Record<string, unknown>): SpanHandle
  score(name: string, value: number): void
  end(): Promise<void>
}

export interface SpanHandle {
  end(metadata?: Record<string, unknown>): void
}

const noopSpan: SpanHandle = { end() {} }

export function startTrace(name: string, input?: Record<string, unknown>): TraceHandle {
  if (!client) {
    return { span: () => noopSpan, score: () => {}, end: async () => {} }
  }
  const trace = client.trace({ name, input })
  return {
    span(spanName, metadata) {
      const span = trace.span({ name: spanName, metadata })
      return { end: (md) => span.end({ metadata: md }) }
    },
    score(scoreName, value) {
      trace.score({ name: scoreName, value })
    },
    async end() {
      await client.flushAsync()
    },
  }
}

export const langfuseEnabled = enabled
