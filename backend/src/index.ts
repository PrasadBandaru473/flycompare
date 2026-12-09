import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import { searchRouter } from './routes/search'
import { compareRouter } from './routes/compare'
import { enabledCompetitors } from './competitors/registry'
import { browser } from './browser/adapter'
import { langfuseEnabled } from './langfuse/instrumentation'

const app = express()
const PORT = Number(process.env.PORT ?? 3001)

// CORS — MUST include Capacitor origins, not just Vite.
const origins = (process.env.CORS_ORIGIN ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

app.use(
  cors({
    origin: origins.length ? origins : true,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Accept'],
  }),
)
app.use(express.json({ limit: '1mb' }))

app.get('/health', async (_req, res) => {
  res.json({
    status: 'ok',
    mock: false, // real data only — no mock path exists
    langfuse: langfuseEnabled,
    browserHealthy: await browser.health().catch(() => false),
    competitors: enabledCompetitors().map((c) => c.id),
  })
})

app.use('/api', searchRouter)
app.use('/api', compareRouter)

app.listen(PORT, () => {
  console.log(`FlyCompare backend listening on http://0.0.0.0:${PORT}`)
  console.log(`  CORS origins: ${origins.join(', ') || '(all)'}`)
  console.log(`  Competitors:  ${enabledCompetitors().map((c) => c.id).join(', ')}`)
  console.log(`  Data:         real only (no mock)`)
})
