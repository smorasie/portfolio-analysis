import express from 'express'
import { createProxyMiddleware } from 'http-proxy-middleware'
import cors from 'cors'
import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import process from 'process'
import { fileURLToPath } from 'url'
import { EXPORT_FILE, isComplete, pickInstrument, validateExport } from './shared/instruments.js'
import { DEMO, dbPath, pricesPath, today } from './scripts/env.mjs'
import { buildDemo } from './scripts/demo-db.mjs'
import { ensureDatabase } from './scripts/init-db.mjs'
import { catalogEntry, ensureCatalog, gbpPrices, openPriceCache, resolveSymbol, searchCatalog } from './scripts/prices.mjs'
import { DAY, dayOf, replay, tToIso } from './shared/benchmark.js'
import { rebuildHistory } from './scripts/history.mjs'
import { readAccounts } from './scripts/accounts.mjs'
import { SNAPSHOT_FILE, isoDay, makeTemplate, prepareContext, rowsToLoad, validateSnapshotCsv } from './shared/snapshots.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const T212_API_KEY = process.env.T212_API_KEY
if (!T212_API_KEY && !DEMO) console.warn('T212_API_KEY is not set: live Trading 212 data is unavailable')

const DB_PATH = dbPath()
let db
try {
  // The demo is built again at each start. Your own database is only created if it's
  // missing; existing data is never touched
  if (DEMO) await buildDemo()
  else ensureDatabase(DB_PATH)
  // The app itself only reads
  db = new Database(DB_PATH, { readonly: true, fileMustExist: true, timeout: 5000 })
} catch (e) {
  console.error(`Cannot open the database at ${DB_PATH}: ${e.message}`)
  process.exit(1)
}

// Exported positions files, one per day: YYMMDD-positions.json, in the app's
// positions/ folder
const POSITIONS_DIR = process.env.POSITIONS_DIR ?? path.join(__dirname, 'positions')

function exportFiles() {
  if (!fs.existsSync(POSITIONS_DIR)) return []
  return fs.readdirSync(POSITIONS_DIR).filter((f) => EXPORT_FILE.test(f)).sort().reverse() // newest first
}

// Today as YYMMDD in the server's time zone
function todayStamp(now = today()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: '2-digit' })
      .formatToParts(now).map((x) => [x.type, x.value]),
  )
  return `${p.year}${p.month}${p.day}`
}

const app = express()
app.use(cors({ origin: 'http://localhost:5173' }))
app.use(express.json())

// ── DB endpoints — MUST come before T212 proxy ────────────────────────────
app.get('/db/positions', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM positions').all()
    res.json(rows)
  } catch(e) {
    console.error('positions error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.get('/db/dividends', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM dividends ORDER BY date DESC').all()
    res.json(rows)
  } catch(e) {
    console.error('dividends error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.get('/db/transactions', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM transactions ORDER BY date DESC').all()
    res.json(rows)
  } catch(e) {
    console.error('transactions error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.get('/db/deposits', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM deposits ORDER BY date DESC').all()
    res.json(rows)
  } catch(e) {
    console.error('deposits error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.get('/db/cash-interest', (req, res) => {
  try {
    res.json(db.prepare('SELECT * FROM cash_interest ORDER BY date DESC').all())
  } catch(e) {
    console.error('cash interest error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.get('/db/instruments', (req, res) => {
  try {
    const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='instruments'").get()
    res.json(has ? db.prepare('SELECT ticker, name, isin, t212_ticker, currency FROM instruments').all() : [])
  } catch(e) {
    console.error('instruments error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.get('/db/snapshots', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM portfolio_snapshots ORDER BY date ASC').all()
    res.json(rows)
  } catch(e) {
    console.error('snapshots error:', e)
    res.status(500).json({ error: e.message })
  }
})

// Every account with its holdings and history
app.get('/api/accounts', (req, res) => {
  try {
    res.json({ ...readAccounts(db, prices()), demo: DEMO, today: today().toISOString() })
  } catch (e) {
    console.error('accounts error:', e)
    res.status(500).json({ error: e.message })
  }
})

// ── Sync status: is the daily refresh running? ───────────────────────────
// The most recent SYNC_AT that has passed, and the next one, in the server's time zone
function syncTimes(now = new Date()) {
  const [h, m] = (process.env.SYNC_AT ?? '22:00').split(':').map(Number)
  const last = new Date(now)
  last.setHours(h, m, 0, 0)
  if (last > now) last.setDate(last.getDate() - 1)
  const next = new Date(last)
  next.setDate(next.getDate() + 1)
  return { last, next }
}

app.get('/api/status', (req, res) => {
  try {
    const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_state'").get()
    const value = has && db.prepare("SELECT value FROM sync_state WHERE key='last_success'").get()?.value
    const lastSync = value ? new Date(value) : null
    const { last, next } = syncTimes()
    // The sync runs within minutes of its time, or of the computer waking up
    const overdue = (!lastSync || lastSync < last) && Date.now() - last > 30 * 60 * 1000
    res.json({
      lastSync: lastSync?.toISOString() ?? null,
      nextSync: (overdue ? new Date() : next).toISOString(),
      syncAt: process.env.SYNC_AT ?? '22:00',
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      status: !lastSync ? 'never synced' : overdue ? 'overdue: check the sync logs' : 'ok',
    })
  } catch (e) {
    console.error('status error:', e)
    res.status(500).json({ error: e.message })
  }
})

// ── Positions export ──────────────────────────────────────────────────────
// Instrument information per ticker, from the newest file that has it complete
app.get('/api/instruments', (req, res) => {
  try {
    const instruments = {}
    const problems = []
    const files = exportFiles()
    for (const file of files) {
      let positions
      try {
        positions = JSON.parse(fs.readFileSync(path.join(POSITIONS_DIR, file), 'utf8'))
      } catch (e) {
        problems.push(`${file}: ${e.message}`)
        continue
      }
      if (!Array.isArray(positions)) {
        problems.push(`${file}: not a list of positions`)
        continue
      }
      for (const p of positions) {
        if (typeof p?.ticker === 'string' && !instruments[p.ticker] && isComplete(p)) {
          instruments[p.ticker] = { ...pickInstrument(p), source: file }
        }
      }
    }
    res.json({ instruments, files, problems, nextFile: `${todayStamp()}-positions.json` })
  } catch (e) {
    console.error('instruments error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.post('/api/positions-export', (req, res) => {
  const errors = validateExport(req.body)
  if (errors.length) return res.status(400).json({ errors })
  try {
    fs.mkdirSync(POSITIONS_DIR, { recursive: true })
    const file = `${todayStamp()}-positions.json`
    const target = path.join(POSITIONS_DIR, file)
    const replaced = fs.existsSync(target)
    // Write then rename, so a half-written file is never left behind
    const tmp = `${target}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(req.body, null, 2) + '\n')
    fs.renameSync(tmp, target)
    res.json({ file, replaced })
  } catch (e) {
    console.error('export error:', e)
    res.status(500).json({ error: e.message })
  }
})

// ── Historical snapshots from CSV files ───────────────────────────────────
// Files live in the app's snapshots/ folder
const SNAPSHOTS_DIR = process.env.SNAPSHOTS_DIR ?? path.join(__dirname, 'snapshots')

function todayDay(now = today()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })
      .formatToParts(now).map((x) => [x.type, x.value]),
  )
  return Date.UTC(+p.year, p.month - 1, +p.day)
}

function snapshotContext(conn = db) {
  return prepareContext({
    snapshots: conn.prepare('SELECT date, invested_gbp, total_value_gbp FROM portfolio_snapshots').all(),
    deposits: conn.prepare('SELECT date, amount_gbp FROM deposits').all(),
    today: todayDay(),
  })
}

// Only plain .csv names inside the folder, never a path
function snapshotFile(name) {
  if (typeof name !== 'string' || !SNAPSHOT_FILE.test(name)) return null
  const file = path.join(SNAPSHOTS_DIR, name)
  return fs.existsSync(file) ? file : null
}

app.get('/api/snapshots/files', (req, res) => {
  try {
    fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true })
    const files = fs.readdirSync(SNAPSHOTS_DIR).filter((f) => SNAPSHOT_FILE.test(f))
      .map((f) => ({ name: f, modified: fs.statSync(path.join(SNAPSHOTS_DIR, f)).mtime.toISOString() }))
      .sort((a, b) => b.modified.localeCompare(a.modified))
    res.json({ files })
  } catch (e) {
    console.error('snapshot files error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.post('/api/snapshots/template', (req, res) => {
  try {
    const t = makeTemplate(snapshotContext(), isoDay(req.body?.from), isoDay(req.body?.to))
    if (t.error) return res.status(400).json({ error: t.error })
    if (t.count === 0) return res.status(400).json({ error: 'Every date in that range already has a snapshot' })
    fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true })
    // Never overwrite a file: add -2, -3... when today's name is taken
    const base = `${todayStamp()}-snapshots`
    let name = `${base}.csv`
    for (let n = 2; fs.existsSync(path.join(SNAPSHOTS_DIR, name)); n++) name = `${base}-${n}.csv`
    fs.writeFileSync(path.join(SNAPSHOTS_DIR, name), t.csv, { flag: 'wx' })
    res.json({ file: name, count: t.count })
  } catch (e) {
    console.error('snapshot template error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.post('/api/snapshots/validate', (req, res) => {
  const file = snapshotFile(req.body?.file)
  if (!file) return res.status(404).json({ error: 'File not found in the snapshots folder' })
  try {
    res.json(validateSnapshotCsv(fs.readFileSync(file, 'utf8'), snapshotContext()))
  } catch (e) {
    console.error('snapshot validate error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.post('/api/snapshots/load', async (req, res) => {
  const file = snapshotFile(req.body?.file)
  if (!file) return res.status(404).json({ error: 'File not found in the snapshots folder' })
  let rw
  try {
    rw = new Database(DB_PATH, { fileMustExist: true, timeout: 15_000 })
    // Validate again against the database as it is now, so nothing changed in between
    const result = validateSnapshotCsv(fs.readFileSync(file, 'utf8'), snapshotContext(rw))
    if (result.fileErrors.length || result.summary.error) {
      return res.status(400).json({ error: 'The file has errors, nothing was loaded', result })
    }
    if (result.summary.warning && req.body?.acceptWarnings !== true) {
      return res.status(400).json({ error: 'Confirm the warnings first', result })
    }
    const rows = rowsToLoad(result)
    if (!rows.length) return res.status(400).json({ error: 'No rows to load', result })

    const backupDir = path.join(path.dirname(DB_PATH), 'backups')
    fs.mkdirSync(backupDir, { recursive: true })
    const backup = path.join(backupDir, `mydb_${new Date().toISOString().replace(/[:.]/g, '-')}_before-snapshot-load.db`)
    await rw.backup(backup)

    const insert = rw.prepare(`INSERT INTO portfolio_snapshots (date, invested_gbp, total_value_gbp, interest, change)
      VALUES (@date, @invested_gbp, @total_value_gbp, @interest, @change)`)
    const exists = rw.prepare('SELECT 1 FROM portfolio_snapshots WHERE date = ?')
    rw.transaction(() => {
      for (const r of rows) {
        if (exists.get(r.date)) throw new Error(`A snapshot for ${r.date} was added meanwhile; nothing was loaded`)
        insert.run(r)
      }
    })()
    console.log(`Loaded ${rows.length} snapshots from ${path.basename(file)}; backup ${path.basename(backup)}`)
    res.json({ loaded: rows.length, skipped: result.summary.skipped, backup: path.basename(backup) })
  } catch (e) {
    console.error('snapshot load error:', e)
    res.status(500).json({ error: e.message })
  } finally {
    rw?.close()
  }
})

// ── Benchmark ─────────────────────────────────────────────────────────────
// Prices are cached next to the database, in their own file
const PRICES_DB = pricesPath()
let priceCache
const prices = () => (priceCache ??= openPriceCache(PRICES_DB))

// Stored dates: "2026-01-02 09:00:00+00:00", "2024-01-02 09:00:00" (UTC) or "07/12/2026"
function storedDay(date) {
  const s = String(date)
  const uk = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s)
  if (uk) return Date.UTC(+uk[3], uk[2] - 1, +uk[1])
  const iso = s.replace(' ', 'T')
  const t = Date.parse(/(Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`)
  return Number.isNaN(t) ? null : dayOf(t)
}

function byDay(rows) {
  const m = new Map()
  for (const r of rows) if (r.t !== null) m.set(r.t, (m.get(r.t) ?? 0) + r.amount)
  return [...m].map(([t, amount]) => ({ t, amount })).sort((a, b) => a.t - b.t)
}

// Well-known benchmarks offered to everyone, as Trading 212 tickers
// The first is the one picked when the tab opens
const SUGGESTED_BENCHMARKS = DEMO ? ['GWETl_EQ', 'USLCl_EQ', 'EMKTl_EQ', 'UKDVl_EQ'] : ['VWRPl_EQ', 'VUAGl_EQ', 'SWDAl_EQ', 'EQQQl_EQ', 'ISFl_EQ']

const t212List = async () => {
  if (!T212_API_KEY) throw new Error('T212_API_KEY is not set')
  const r = await fetch('https://live.trading212.com/api/v0/equity/metadata/instruments', {
    headers: { Authorization: T212_API_KEY }, signal: AbortSignal.timeout(30_000),
  })
  if (!r.ok) throw new Error(r.status === 429 ? 'Trading 212 is busy, try again in a minute' : `Trading 212 returned ${r.status}`)
  return r.json()
}

// A benchmark is either one of your instruments (by the ticker the database uses) or
// any Trading 212 instrument (by its Trading 212 ticker)
function benchmarkInstrument({ ticker, t212 }) {
  if (ticker) return db.prepare('SELECT ticker, name, isin, t212_ticker, currency FROM instruments WHERE ticker = ?').get(String(ticker)) ?? null
  const c = t212 ? catalogEntry(prices(), String(t212)) : null
  return c ? { ticker: c.t212_ticker, name: c.name, isin: c.isin, t212_ticker: c.t212_ticker, currency: c.currency } : null
}

app.get('/api/benchmark/options', async (req, res) => {
  try {
    const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='instruments'").get()
    const instruments = has ? db.prepare('SELECT ticker, name, isin, t212_ticker, currency FROM instruments ORDER BY name').all() : []
    let warning = null
    try {
      warning = (await ensureCatalog(prices(), t212List)).warning ?? null
    } catch (e) {
      warning = `Only your own instruments can be picked for now: ${e.message}`
    }
    const held = new Set(instruments.map((i) => i.t212_ticker))
    const suggested = SUGGESTED_BENCHMARKS.map((t) => catalogEntry(prices(), t)).filter(Boolean)
      .map((c) => ({ t212: c.t212_ticker, name: c.name, held: held.has(c.t212_ticker) }))
    // From your holdings if you have it, otherwise from the list
    const usual = instruments.find((i) => i.t212_ticker === SUGGESTED_BENCHMARKS[0])
    const fallback = suggested.find((s) => s.t212 === SUGGESTED_BENCHMARKS[0]) ?? suggested[0]
    const choice = usual ? { ticker: usual.ticker } : fallback ? { t212: fallback.t212 } : instruments[0] ? { ticker: instruments[0].ticker } : null
    res.json({ instruments, suggested, default: choice, warning })
  } catch (e) {
    console.error('benchmark options error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.get('/api/benchmark/search', (req, res) => {
  try {
    res.json({ results: searchCatalog(prices(), req.query.q) })
  } catch (e) {
    console.error('benchmark search error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.get('/api/benchmark', async (req, res) => {
  const mode = req.query.mode === 'trades' ? 'trades' : 'deposits'
  try {
    const inst = benchmarkInstrument(req.query)
    if (!inst) return res.status(404).json({ error: 'Pick an instrument from the list' })

    const flows = byDay(db.prepare('SELECT date, amount_gbp FROM deposits').all().map((r) => ({ t: storedDay(r.date), amount: r.amount_gbp })))
    if (!flows.length) return res.status(400).json({ error: 'There are no deposits to replay yet' })
    const trades = db.prepare('SELECT date, type, total_gbp FROM transactions').all()
      .map((r) => ({ t: storedDay(r.date), side: /buy/i.test(r.type) ? 'buy' : /sell/i.test(r.type) ? 'sell' : null, amount: r.total_gbp }))
      .filter((x) => x.t !== null && x.side && x.amount > 0)
    // One value per day; for a day stored twice, the later row wins
    const snaps = new Map()
    for (const r of db.prepare('SELECT date, invested_gbp, total_value_gbp FROM portfolio_snapshots ORDER BY id').all()) {
      const t = storedDay(r.date)
      if (t !== null && typeof r.total_value_gbp === 'number') snaps.set(t, { value: r.total_value_gbp, invested: r.invested_gbp })
    }
    const sorted = [...snaps].sort((a, b) => a[0] - b[0])
    let actual = sorted.map(([t, s]) => ({ t, value: s.value }))
    const from = flows[0].t
    const to = todayDay()
    const messages = []

    // Your daily values, rebuilt from your trades, cash and market prices: the same way
    // as the benchmark, so both have every deposit on its real day. Snapshots don't
    // always line up with deposits (taken before a deposit landed, cash counted
    // differently), which would distort the time-weighted return. Your latest snapshot
    // is still used for today's value.
    const latest = actual.at(-1) ?? null
    let actualFlows = flows
    try {
      const rebuilt = await rebuildHistory({ db, cache: prices(), flows, storedDay, from, to })
      messages.push(...rebuilt.warnings)
      if (rebuilt.unpriced.length) messages.push(`No market prices for ${rebuilt.unpriced.join(', ')}, so ${rebuilt.unpriced.length === 1 ? 'it is' : 'they are'} valued at the last trade price.`)
      const check = latest && rebuilt.points.find((p) => p.t === latest.t)
      if (check && Math.abs(check.value / latest.value - 1) > 0.03) {
        messages.push(`Your rebuilt value on ${tToIso(latest.t)} (£${Math.round(check.value).toLocaleString('en-GB')}) differs from your recorded value (£${Math.round(latest.value).toLocaleString('en-GB')}) by more than 3%, so some deposits, withdrawals or trades are probably missing. The time-weighted return may be off.`)
      }
      actual = rebuilt.points.map((p) => ({ t: p.t, value: p.value }))
    } catch (e) {
      // Without prices, fall back to the snapshots, with money in as recorded with each
      messages.push(`Your daily values couldn't be rebuilt (${e.message}), so your snapshots are used instead; the time-weighted return is less exact.`)
      actualFlows = []
      let invested = 0
      for (const [t, s] of sorted) {
        if (typeof s.invested !== 'number') continue
        if (Math.abs(s.invested - invested) > 0.005) actualFlows.push({ t, amount: s.invested - invested })
        invested = s.invested
      }
    }

    let symbol, history
    try {
      ;({ symbol } = await resolveSymbol(prices(), inst))
      history = await gbpPrices(prices(), symbol, from - 10 * DAY)
    } catch (e) {
      return res.status(502).json({ error: e.message })
    }
    if (!history.prices.length) return res.status(502).json({ error: `No prices for ${inst.name} in this period` })

    const { points, notes } = replay({ mode, deposits: flows, trades, prices: history.prices, from, to })
    const firstPrice = tToIso(history.prices[0].t)
    messages.unshift(...history.warnings)
    if (notes.heldAsCash) messages.push(`${inst.name} has prices only from ${firstPrice}. Deposits before then were kept as cash until that day.`)
    if (notes.missedTrades) messages.push(`${notes.missedTrades} of your trades were before ${firstPrice}, when ${inst.name} had no prices, so they were skipped.`)
    if (notes.limitedBuys) messages.push(`${notes.limitedBuys} of your buys were bigger than the cash the benchmark had, so only the cash available was used. Your own cash came partly from sells that raised more than the benchmark's would have, and from dividends.`)
    if (notes.limitedSells) messages.push(`${notes.limitedSells} of your sells were bigger than the benchmark holding, so all of it was sold.`)

    res.json({
      benchmark: { ticker: inst.ticker, name: inst.name, symbol, currency: history.currency, firstPrice, pricesUpdated: history.fetchedAt },
      mode, from, to, flows, actual, actualFlows, latest,
      series: points.map((x) => ({ t: x.t, value: Math.round(x.value * 100) / 100 })),
      notes: messages, demo: DEMO,
    })
  } catch (e) {
    console.error('benchmark error:', e)
    res.status(500).json({ error: e.message })
  }
})

// ── T212 proxy — MUST come after DB routes ────────────────────────────────
// The server adds the API key, so only expose the read-only calls the app uses
const T212_ALLOWED_PATHS = new Set(['/api/v0/equity/positions', '/api/v0/equity/account/cash'])

// The demo answers these itself, from its last closing prices
if (DEMO) {
  const live = () => { const { accounts, liveAccount } = readAccounts(db, prices()); return accounts.find((a) => a.id === liveAccount) }
  app.get('/t212/api/v0/equity/positions', (req, res) => {
    const instruments = new Map(db.prepare('SELECT ticker, name, isin, t212_ticker, currency FROM instruments').all().map((i) => [i.ticker, i]))
    res.json(live().holdings.map((h) => {
      const { t212_ticker: ticker, name, isin, currency } = instruments.get(h.ticker)
      return { instrument: { ticker, name, isin, currency }, quantity: h.shares, walletImpact: { currentValue: h.value } }
    }))
  })
  app.get('/t212/api/v0/equity/account/cash', (req, res) => res.json({ free: live().cash }))
}

app.use('/t212', (req, res, next) => {
  if (req.method !== 'GET' || !T212_ALLOWED_PATHS.has(req.path)) {
    return res.status(403).json({ error: 'Not allowed' })
  }
  if (!T212_API_KEY) return res.status(503).json({ error: 'T212_API_KEY is not set' })
  next()
})

app.use('/t212', createProxyMiddleware({
  target: 'https://live.trading212.com',
  changeOrigin: true,
  pathRewrite: { '^/t212': '' },
  on: {
    proxyReq: (proxyReq) => {
      proxyReq.setHeader('Authorization', T212_API_KEY)
    },
    error: (err) => console.error('Proxy error:', err)
  }
}))

// Serves the built app (npm run build) for npm start
app.use(express.static(path.join(__dirname, 'dist')))

const PORT = Number(process.env.PORT ?? (DEMO ? 9002 : 9001))
app.listen(PORT, process.env.HOST ?? '127.0.0.1', (e) => {
  if (e) {
    console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is in use. Stop the other program, or set another PORT` : e.message)
    process.exit(1)
  }
  console.log(`${DEMO ? 'Demo with made-up data' : 'Server'} running on http://localhost:${PORT}`)
})