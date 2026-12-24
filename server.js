import express from 'express'
import { DatabaseSync, backup as backupDatabase } from 'node:sqlite'
import fs from 'fs'
import path from 'path'
import process from 'process'
import { fileURLToPath } from 'url'
import { EXPORT_FILE, isComplete, pickInstrument, validateExport } from './shared/instruments.js'
import { DB_PATH, ensureDatabase } from './scripts/init-db.mjs'
import { dailyPrices, searchInstruments } from './scripts/prices.mjs'
import { DAY, dayOf, replay, tToIso } from './shared/benchmark.js'
import { rebuildHistory } from './scripts/history.mjs'
import { SNAPSHOT_FILE, isoDay, makeTemplate, prepareContext, rowsToLoad, validateSnapshotCsv } from './shared/snapshots.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const PORT = Number(process.env.PORT ?? 9001)
let db
try {
  // Creates the database from data/ on first start; an existing one is never touched
  ensureDatabase()
  // The app itself only reads
  db = new DatabaseSync(DB_PATH, { readOnly: true, timeout: 5000 })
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
function todayStamp(now = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: '2-digit' })
      .formatToParts(now).map((x) => [x.type, x.value]),
  )
  return `${p.year}${p.month}${p.day}`
}

const app = express()
app.use(express.json())

// ── Accounts ──────────────────────────────────────────────────────────────
// Each request is about one account: ?account=isa, or "account" in the body
const accounts = db.prepare('SELECT id, name FROM accounts ORDER BY rowid').all()
app.get('/db/accounts', (req, res) => res.json(accounts))

app.use((req, res, next) => {
  if (!req.path.startsWith('/db/') && !req.path.startsWith('/api/')) return next()
  const account = req.query.account ?? req.body?.account ?? accounts[0].id
  if (!accounts.some((a) => a.id === account)) return res.status(404).json({ error: 'There is no such account' })
  req.account = account
  next()
})

// ── DB endpoints ──────────────────────────────────────────────────────────
app.get('/db/positions', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT p.*, p.shares_held * (SELECT close FROM prices WHERE ticker = p.ticker ORDER BY date DESC LIMIT 1) AS market_value_gbp
      FROM positions p WHERE account = ?`).all(req.account)
    res.json(rows)
  } catch(e) {
    console.error('positions error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.get('/db/dividends', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM dividends WHERE account = ? ORDER BY date DESC').all(req.account)
    res.json(rows)
  } catch(e) {
    console.error('dividends error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.get('/db/transactions', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM transactions WHERE account = ? ORDER BY date DESC, id DESC').all(req.account)
    res.json(rows)
  } catch(e) {
    console.error('transactions error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.get('/db/deposits', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM deposits WHERE account = ? ORDER BY date DESC').all(req.account)
    res.json(rows)
  } catch(e) {
    console.error('deposits error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.get('/db/instruments', (req, res) => {
  try {
    res.json(db.prepare('SELECT * FROM instruments').all())
  } catch(e) {
    console.error('instruments error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.get('/db/snapshots', (req, res) => {
  try {
    const rows = db.prepare("SELECT * FROM portfolio_snapshots WHERE account = ? ORDER BY substr(date, 7) || substr(date, 4, 2) || substr(date, 1, 2)").all(req.account)
    res.json(rows)
  } catch(e) {
    console.error('snapshots error:', e)
    res.status(500).json({ error: e.message })
  }
})

// ── Positions export ──────────────────────────────────────────────────────
// Instrument information per ticker: from the newest file that has it complete, then the database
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
    for (const i of db.prepare('SELECT * FROM instruments').all()) {
      if (!instruments[i.ticker] && isComplete(i)) instruments[i.ticker] = { ...pickInstrument(i), source: 'database' }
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

function todayDay(now = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })
      .formatToParts(now).map((x) => [x.type, x.value]),
  )
  return Date.UTC(+p.year, p.month - 1, +p.day)
}

function snapshotContext(account, conn = db) {
  return prepareContext({
    snapshots: conn.prepare('SELECT date, invested_gbp, total_value_gbp FROM portfolio_snapshots WHERE account = ?').all(account),
    deposits: conn.prepare('SELECT date, amount_gbp FROM deposits WHERE account = ?').all(account),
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
    const t = makeTemplate(snapshotContext(req.account), isoDay(req.body?.from), isoDay(req.body?.to))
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
    res.json(validateSnapshotCsv(fs.readFileSync(file, 'utf8'), snapshotContext(req.account)))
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
    rw = new DatabaseSync(DB_PATH, { timeout: 15_000 })
    // Validate again against the database as it is now, so nothing changed in between
    const result = validateSnapshotCsv(fs.readFileSync(file, 'utf8'), snapshotContext(req.account, rw))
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
    const backup = path.join(backupDir, `portfolio_${new Date().toISOString().replace(/[:.]/g, '-')}_before-snapshot-load.db`)
    await backupDatabase(rw, backup)

    const insert = rw.prepare(`INSERT INTO portfolio_snapshots (account, date, invested_gbp, total_value_gbp, interest, change)
      VALUES (@account, @date, @invested_gbp, @total_value_gbp, @interest, @change)`)
    const exists = rw.prepare('SELECT 1 FROM portfolio_snapshots WHERE account = ? AND date = ?')
    rw.exec('BEGIN')
    try {
      for (const r of rows) {
        if (exists.get(req.account, r.date)) throw new Error(`A snapshot for ${r.date} was added meanwhile; nothing was loaded`)
        insert.run({ ...r, account: req.account })
      }
      rw.exec('COMMIT')
    } catch (e) {
      rw.exec('ROLLBACK')
      throw e
    }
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
// Stored dates: "2026-10-29", or "29/10/2026" for snapshots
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

// The benchmark picked when the tab opens
const DEFAULT_BENCHMARK = 'GWET'

app.get('/api/benchmark/options', (req, res) => {
  try {
    const all = db.prepare('SELECT ticker, name FROM instruments ORDER BY name').all()
    const held = new Set(db.prepare('SELECT DISTINCT ticker FROM transactions WHERE account = ?').all(req.account).map((r) => r.ticker))
    res.json({
      instruments: all.filter((i) => held.has(i.ticker)),
      others: all.filter((i) => !held.has(i.ticker)),
      default: all.find((i) => i.ticker === DEFAULT_BENCHMARK) ?? all[0] ?? null,
    })
  } catch (e) {
    console.error('benchmark options error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.get('/api/benchmark/search', (req, res) => {
  try {
    res.json({ results: searchInstruments(db, req.query.q) })
  } catch (e) {
    console.error('benchmark search error:', e)
    res.status(500).json({ error: e.message })
  }
})

app.get('/api/benchmark', (req, res) => {
  const mode = req.query.mode === 'trades' ? 'trades' : 'deposits'
  try {
    const inst = db.prepare('SELECT ticker, name, currency FROM instruments WHERE ticker = ?').get(String(req.query.ticker ?? ''))
    if (!inst) return res.status(404).json({ error: 'Pick an instrument from the list' })

    const flows = byDay(db.prepare('SELECT date, amount_gbp FROM deposits WHERE account = ?').all(req.account).map((r) => ({ t: storedDay(r.date), amount: r.amount_gbp })))
    if (!flows.length) return res.status(400).json({ error: 'There are no deposits to replay yet' })
    const trades = db.prepare('SELECT date, type, total_gbp FROM transactions WHERE account = ?').all(req.account)
      .map((r) => ({ t: storedDay(r.date), side: /buy/i.test(r.type) ? 'buy' : /sell/i.test(r.type) ? 'sell' : null, amount: r.total_gbp }))
      .filter((x) => x.t !== null && x.side && x.amount > 0)
    // One value per day; for a day stored twice, the later row wins
    const snaps = new Map()
    for (const r of db.prepare('SELECT date, invested_gbp, total_value_gbp FROM portfolio_snapshots WHERE account = ? ORDER BY id').all(req.account)) {
      const t = storedDay(r.date)
      if (t !== null && typeof r.total_value_gbp === 'number') snaps.set(t, { value: r.total_value_gbp, invested: r.invested_gbp })
    }
    const sorted = [...snaps].sort((a, b) => a[0] - b[0])
    let actual = sorted.map(([t, s]) => ({ t, value: s.value }))
    const from = flows[0].t
    // The data ends on a fixed day, so the last snapshot stands in for today
    const to = actual.at(-1)?.t ?? todayDay()
    const messages = []

    // Your daily values, rebuilt from your trades, cash and market prices: the same way
    // as the benchmark, so both have every deposit on its real day. Snapshots don't
    // always line up with deposits (taken before a deposit landed, cash counted
    // differently), which would distort the time-weighted return. Your latest snapshot
    // is still used for today's value.
    const latest = actual.at(-1) ?? null
    let actualFlows = flows
    try {
      const rebuilt = rebuildHistory({ db, account: req.account, flows, storedDay, from, to })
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

    const benchmarkPrices = dailyPrices(db, inst.ticker, from - 10 * DAY)
    if (!benchmarkPrices.length) return res.status(404).json({ error: `There are no prices for ${inst.name}` })

    const { points, notes } = replay({ mode, deposits: flows, trades, prices: benchmarkPrices, from, to })
    const firstPrice = tToIso(benchmarkPrices[0].t)
    if (notes.heldAsCash) messages.push(`${inst.name} has prices only from ${firstPrice}. Deposits before then were kept as cash until that day.`)
    if (notes.missedTrades) messages.push(`${notes.missedTrades} of your trades were before ${firstPrice}, when ${inst.name} had no prices, so they were skipped.`)
    if (notes.limitedBuys) messages.push(`${notes.limitedBuys} of your buys were bigger than the cash the benchmark had, so only the cash available was used. Your own cash came partly from sells that raised more than the benchmark's would have, and from dividends.`)
    if (notes.limitedSells) messages.push(`${notes.limitedSells} of your sells were bigger than the benchmark holding, so all of it was sold.`)

    res.json({
      benchmark: { ticker: inst.ticker, name: inst.name, currency: inst.currency, firstPrice },
      mode, from, to, flows, actual, actualFlows, latest,
      series: points.map((x) => ({ t: x.t, value: Math.round(x.value * 100) / 100 })),
      notes: messages,
    })
  } catch (e) {
    console.error('benchmark error:', e)
    res.status(500).json({ error: e.message })
  }
})

// Serves the built app
app.use(express.static(path.join(__dirname, 'dist')))

app.listen(PORT, process.env.HOST ?? '127.0.0.1', (e) => {
  if (e) {
    console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is in use. Try another: PORT=${PORT + 1} npm start` : e.message)
    process.exit(1)
  }
  console.log(`Server running on http://localhost:${PORT}`)
})
