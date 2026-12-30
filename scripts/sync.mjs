// Adds new Trading 212 activity to the database and records today's snapshot.
// Dry run by default (writes nothing). Use --apply to write.
//
// Rows dated on or before the newest row found at the first --apply are never
// imported, and existing rows are never edited. The only exception is the
// positions table, which is rebuilt from transactions and dividends.
import Database from 'better-sqlite3'
import process from 'process'
import { fileURLToPath } from 'url'
import { dayNumber } from '../shared/snapshots.js'
import { averageCosts, lastEmptied } from '../shared/ledger.js'
import { DEMO, dbPath as currentDb } from './env.mjs'
import { SYNC_SCHEMA, addMissingColumns } from './init-db.mjs'
import { ValidationError, validateMetadata, validatePage, validateResponses, validateRows } from './validate.mjs'

const API = 'https://live.trading212.com'
const HISTORY_PREFIX = '/api/v0/equity/history/'
// Label stored with imported rows: 'isa' or 'invest' (set T212_ACCOUNT in .env)
export const ACCOUNT = process.env.T212_ACCOUNT === 'invest' ? 'invest' : 'isa'
// Cash movements that are money in or out of the account
const MONEY_IN_OUT = ['DEPOSIT', 'WITHDRAW', 'TRANSFER']
const REQUEST_TIMEOUT_MS = 30_000
const MAX_RATE_LIMIT_RETRIES = 5
const IMPORTED_KINDS = { transactions: 'transactions', dividends: 'dividends', deposits: 'deposits' }

// Must stay in step with the type lists in rebuildPositions
const ORDER_TYPES = new Set(['Market buy', 'Limit buy', 'Market sell', 'Limit sell', 'Stop sell'])

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const round2 = (n) => Math.round(n * 100) / 100

// Same rules as cleanTicker in src/App.jsx
export const cleanTicker = (t) =>
  t.replace(/_[A-Z]{2}_EQ$|_EQ$|_US$|_UK$|_DE$|_L$/, '').replace(/l$/, '')

// Dates without an offset are UTC: they match the API's UTC fill times.
// Whole seconds only, because stored dates have no milliseconds and the API's do
export function parseDate(value) {
  const iso = value.replace(' ', 'T')
  const ms = new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`).getTime()
  return new Date(Math.floor(ms / 1000) * 1000)
}

// The format of the newest existing rows: 2026-01-02 09:00:00+00:00
const formatDate = (date) => `${date.toISOString().slice(0, 19).replace('T', ' ')}+00:00`

function todayAsSnapshotDate(now = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })
      .formatToParts(now).map((x) => [x.type, x.value]),
  )
  return `${p.day}/${p.month}/${p.year}`
}

async function get(pathAndQuery) {
  const key = process.env.T212_API_KEY
  if (!key) throw new Error('T212_API_KEY is not set')
  for (let attempt = 0; attempt <= MAX_RATE_LIMIT_RETRIES; attempt++) {
    const res = await fetch(API + pathAndQuery, {
      headers: { Authorization: key },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (res.status === 429) {
      const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000
      await sleep(Math.max(reset - Date.now(), 1000) + 1000)
      continue
    }
    if (!res.ok) throw new Error(`Trading 212 returned ${res.status} for ${pathAndQuery.split('?')[0]}`)
    return res.json()
  }
  throw new Error(`Still rate limited on ${pathAndQuery.split('?')[0]}`)
}

async function getHistory(name) {
  const items = []
  let next = `${HISTORY_PREFIX}${name}?limit=50`
  while (next) {
    const page = await get(next)
    const errors = validatePage(name, page)
    if (errors.length) throw new ValidationError(errors)
    items.push(...page.items)
    // The API key is only ever sent to the same API paths
    next = typeof page.nextPagePath === 'string' && page.nextPagePath.startsWith(HISTORY_PREFIX)
      ? page.nextPagePath
      : null
  }
  return items
}

function mapOrder({ order, fill }) {
  const words = { MARKET: 'Market', LIMIT: 'Limit', STOP: 'Stop' }
  const type = `${words[order.type]} ${order.side?.toLowerCase()}`
  if (fill.type !== 'TRADE' || !ORDER_TYPES.has(type)) {
    throw new Error(`Unsupported order: ${order.type} ${order.side} ${fill.type} (fill ${fill.id})`)
  }
  const wallet = fill.walletImpact
  return {
    id: String(fill.id),
    when: parseDate(fill.filledAt),
    row: {
      date: formatDate(parseDate(fill.filledAt)),
      type,
      ticker: cleanTicker(order.ticker),
      account: ACCOUNT,
      shares: Math.abs(fill.quantity),
      price_native: fill.price,
      currency: order.instrument.currency,
      exchange_rate: wallet.fxRate,
      total_gbp: Math.abs(wallet.netValue),
      result_gbp: order.side === 'SELL' ? (wallet.realisedProfitLoss ?? null) : null,
    },
  }
}

const mapDividend = (d) => ({
  id: d.reference,
  when: parseDate(d.paidOn),
  row: {
    date: formatDate(parseDate(d.paidOn)),
    ticker: cleanTicker(d.ticker),
    amount_gbp: d.amount,
    withholding_tax_gbp: null, // Not provided by the API
    account: ACCOUNT,
  },
})

// Withdrawals are stored as negative amounts; transfers keep their sign (in or out)
const mapDeposit = (t) => ({
  id: t.reference,
  when: parseDate(t.dateTime),
  row: { date: formatDate(parseDate(t.dateTime)), amount_gbp: t.type === 'WITHDRAW' ? -Math.abs(t.amount) : t.amount, account: ACCOUNT },
})

// Names of instruments, by the cleaned ticker the database uses. Live positions
// come first, then the newest orders and dividends.
function collectInstruments(live, orders, dividends) {
  const found = new Map()
  const add = (inst) => {
    if (!inst?.ticker || typeof inst.name !== 'string' || !inst.name.trim()) return
    const ticker = cleanTicker(inst.ticker)
    if (!found.has(ticker)) {
      found.set(ticker, { ticker, name: inst.name.trim(), isin: inst.isin ?? null, t212_ticker: inst.ticker, currency: inst.currency ?? inst.currencyCode ?? null })
    }
  }
  for (const p of live) add(p.instrument)
  for (const o of orders) add(o.order?.instrument)
  for (const d of dividends) add(d.instrument)
  return found
}

function storedInstruments(db) {
  const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='instruments'").get()
  return new Map(has ? db.prepare('SELECT ticker, source FROM instruments').all().map((r) => [r.ticker, r.source]) : [])
}

function tickersInUse(db) {
  return db.prepare('SELECT ticker FROM transactions UNION SELECT ticker FROM dividends UNION SELECT ticker FROM positions')
    .all().map((r) => r.ticker).filter(Boolean)
}

// Looks up tickers that still have no name in Trading 212's full instrument
// list. Only a single, unambiguous match is used.
async function lookUpMissing(missing, problems) {
  if (!missing.length) return []
  const list = await get('/api/v0/equity/metadata/instruments')
  if (!Array.isArray(list)) throw new ValidationError(['instrument list: expected a list'])
  const matches = missing.map((ticker) => [ticker, list.filter((i) => typeof i?.ticker === 'string' && cleanTicker(i.ticker) === ticker)])
  const used = matches.flatMap(([, m]) => m)
  const invalid = validateMetadata(used)
  if (invalid.length) throw new ValidationError(invalid)
  const found = []
  for (const [ticker, m] of matches) {
    const names = new Set(m.map((i) => i.name.trim()))
    if (names.size === 1) {
      const i = m[0]
      found.push({ ticker, name: i.name.trim(), isin: i.isin ?? null, t212_ticker: i.ticker, currency: i.currencyCode ?? null })
    } else {
      problems.push(m.length ? `No name for ${ticker}: ${m.length} different instruments match` : `No name for ${ticker}: not in Trading 212's instrument list`)
    }
  }
  return found
}

function insert(db, table, row) {
  const cols = Object.keys(row)
  const sql = `INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map((c) => `@${c}`).join(',')})`
  return db.prepare(sql).run(row).lastInsertRowid
}

function hasSyncTables(db) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_state'").get()
}

// An empty table (a new install) imports the whole history
function newestExistingDate(db, table) {
  const dates = db.prepare(`SELECT date FROM ${table}`).all().map((r) => parseDate(r.date).getTime())
  return new Date(dates.length ? Math.max(...dates) : 0)
}

function readCutoffs(db) {
  const stored = hasSyncTables(db) ? db.prepare('SELECT key, value FROM sync_state').all() : []
  const byKey = Object.fromEntries(stored.map((r) => [r.key, r.value]))
  return Object.fromEntries(Object.keys(IMPORTED_KINDS).map((kind) => [
    kind,
    byKey[`cutoff_${kind}`] ? new Date(byKey[`cutoff_${kind}`]) : newestExistingDate(db, kind),
  ]))
}

export function readTrades(db) {
  return db.prepare('SELECT id, date, type, ticker, account, shares, total_gbp, result_gbp FROM transactions').all().map((r) => ({
    t: parseDate(r.date).getTime(), id: r.id, account: r.account, ticker: r.ticker,
    side: r.type.includes('buy') ? 'buy' : 'sell', shares: r.shares, amount: r.total_gbp, result: r.result_gbp,
  }))
}

// Money put in, as recorded with each snapshot. If the portfolio was emptied before the
// first snapshot, money in and out before then belongs to that earlier, closed period:
// counting it would put a false step in the earnings chart. The date is remembered, so
// loading older snapshots later doesn't move it.
export function investedSince(db) {
  const stored = hasSyncTables(db) && db.prepare("SELECT value FROM sync_state WHERE key='invested_since'").get()
  if (stored) return new Date(stored.value)
  const days = db.prepare('SELECT date FROM portfolio_snapshots').all().map((r) => dayNumber(r.date)).filter((t) => t !== null)
  const cash = [
    ...db.prepare('SELECT date, amount_gbp FROM deposits').all().map((r) => ({ t: parseDate(r.date).getTime(), amount: r.amount_gbp, external: true })),
    ...db.prepare('SELECT date, amount_gbp FROM dividends').all().map((r) => ({ t: parseDate(r.date).getTime(), amount: r.amount_gbp })),
  ]
  const emptied = lastEmptied({ trades: readTrades(db), cash, before: days.length ? Math.min(...days) : Infinity })
  return emptied === null ? null : new Date(emptied)
}

export function rebuildPositions(db) {
  db.exec('DELETE FROM positions')
  db.exec(`
    INSERT INTO positions (
      ticker, avg_cost_gbp, shares_held, total_spent_gbp,
      total_received_gbp, realised_gbp, divs_gbp
    )
    WITH
    buys AS (
      SELECT ticker,
        SUM(shares) AS total_shares_bought,
        SUM(total_gbp) AS total_spent_gbp,
        SUM(total_gbp) / NULLIF(SUM(shares), 0) AS avg_cost_gbp
      FROM transactions
      WHERE type IN ('Market buy', 'Limit buy')
      GROUP BY ticker
    ),
    sells AS (
      SELECT ticker,
        SUM(shares) AS total_shares_sold,
        SUM(total_gbp) AS total_received_gbp,
        SUM(result_gbp) AS total_realised_gbp
      FROM transactions
      WHERE type IN ('Market sell', 'Limit sell', 'Stop sell')
      GROUP BY ticker
    ),
    divs AS (
      SELECT ticker, SUM(amount_gbp) AS total_dividends_gbp
      FROM dividends
      GROUP BY ticker
    )
    SELECT
      b.ticker,
      b.avg_cost_gbp,
      b.total_shares_bought - COALESCE(s.total_shares_sold, 0),
      b.total_spent_gbp,
      COALESCE(s.total_received_gbp, 0),
      COALESCE(s.total_realised_gbp, 0),
      COALESCE(d.total_dividends_gbp, 0)
    FROM buys b
    LEFT JOIN sells s ON b.ticker = s.ticker
    LEFT JOIN divs d ON b.ticker = d.ticker
    WHERE (b.total_shares_bought - COALESCE(s.total_shares_sold, 0)) > 0.0001
    ORDER BY b.total_spent_gbp DESC
  `)
  // The average above includes shares sold since: replace it with the cost of those still held
  const setCost = db.prepare('UPDATE positions SET avg_cost_gbp = ? WHERE ticker = ?')
  for (const [ticker, cost] of averageCosts(readTrades(db))) setCost.run(cost, ticker)
}

// Share counts the database would hold, for comparison with the live account
function netShares(db, plannedOrders) {
  const net = new Map()
  const add = (ticker, type, shares) =>
    net.set(ticker, (net.get(ticker) ?? 0) + (type.includes('buy') ? shares : -shares))
  for (const r of db.prepare('SELECT ticker, type, shares FROM transactions').all()) add(r.ticker, r.type, r.shares)
  for (const { row } of plannedOrders) add(row.ticker, row.type, row.shares)
  return net
}

function compareWithLive(net, livePositions) {
  const live = new Map(livePositions.map((p) => [cleanTicker(p.instrument?.ticker ?? p.ticker), p.quantity]))
  const mismatches = []
  for (const ticker of new Set([...live.keys(), ...net.keys()])) {
    const ours = net.get(ticker) ?? 0
    const theirs = live.get(ticker) ?? 0
    if (Math.abs(ours - theirs) > 0.001) mismatches.push(`${ticker}: database ${ours.toFixed(4)}, live ${theirs.toFixed(4)}`)
  }
  return mismatches
}

export async function runSync({ apply = false, log = console.log } = {}) {
  if (DEMO) throw new Error('The demo has no account to sync')
  const dbPath = currentDb()

  // Fetch everything first, so an API failure can't leave a partial update
  const [orders, dividends, movements, account, live] = [
    await getHistory('orders'),
    await getHistory('dividends'),
    await getHistory('transactions'),
    await get('/api/v0/equity/account/cash'),
    await get('/api/v0/equity/positions'),
  ]

  // Check the data before the database is even opened
  const invalid = validateResponses({ orders, dividends, movements, account, live })
  if (invalid.length) throw new ValidationError(invalid)

  const db = new Database(dbPath, { readonly: !apply, fileMustExist: true, timeout: 15_000 })
  try {
    const cutoffs = readCutoffs(db)
    const synced = new Set(
      hasSyncTables(db)
        ? db.prepare('SELECT kind, external_id FROM synced_rows').all().map((r) => `${r.kind}:${r.external_id}`)
        : [],
    )
    const problems = []
    const isNew = (kind) => (x) => x.when > cutoffs[kind] && !synced.has(`${kind}:${x.id}`)

    const mapped = []
    for (const o of orders.filter((o) => o.fill)) {
      if (parseDate(o.fill.filledAt) <= cutoffs.transactions) continue
      try {
        mapped.push(mapOrder(o))
      } catch (e) {
        problems.push(e.message)
      }
    }
    const plan = {
      transactions: mapped.filter(isNew('transactions')),
      dividends: dividends.map(mapDividend).filter(isNew('dividends')),
      // Deposits, withdrawals and transfers (such as an ISA transfer from another
      // provider) are all money in or out
      deposits: movements.filter((t) => MONEY_IN_OUT.includes(t.type)).map(mapDeposit).filter(isNew('deposits')),
    }

    const unhandled = movements.filter((t) => !MONEY_IN_OUT.includes(t.type) && parseDate(t.dateTime) > cutoffs.deposits)
    for (const t of unhandled) problems.push(`Cash movement not imported: ${t.type} ${t.amount} on ${t.dateTime}`)

    const since = investedSince(db)
    const depositTotal = round2([...db.prepare('SELECT date, amount_gbp FROM deposits').all(), ...plan.deposits.map((d) => d.row)]
      .filter((d) => !since || parseDate(d.date) > since)
      .reduce((sum, d) => sum + d.amount_gbp, 0))
    const total = round2(account.total)
    const snapshot = {
      date: todayAsSnapshotDate(),
      invested_gbp: depositTotal,
      total_value_gbp: total,
      interest: round2(total - depositTotal),
      change: depositTotal ? (total - depositTotal) / depositTotal : 0,
    }

    // Instrument names: refresh known ones, look up any still missing
    const stored = storedInstruments(db)
    const fromHistory = collectInstruments(live, orders, dividends)
    const missing = tickersInUse(db).filter((t) => !fromHistory.has(t) && !stored.has(t))
    const instruments = [...fromHistory.values(), ...(await lookUpMissing(missing, problems))]
      .filter((i) => stored.get(i.ticker) !== 'manual')

    const badRows = validateRows(plan, snapshot)
    if (badRows.length) throw new ValidationError(badRows)

    problems.push(...compareWithLive(netShares(db, plan.transactions), live).map((m) => `Position mismatch: ${m}`))

    const summary = {
      apply,
      added: Object.fromEntries(Object.entries(plan).map(([k, v]) => [k, v.length])),
      plan,
      instruments,
      snapshot,
      problems,
    }
    if (!apply) return summary

    const write = db.transaction(() => {
      addMissingColumns(db)
      db.exec(SYNC_SCHEMA)
      const stamp = new Date().toISOString()
      const remember = db.prepare('INSERT INTO synced_rows VALUES (?, ?, ?, ?)')
      const saveState = db.prepare('INSERT OR REPLACE INTO sync_state VALUES (?, ?)')
      const keepCutoff = db.prepare('INSERT OR IGNORE INTO sync_state VALUES (?, ?)')
      for (const [kind, date] of Object.entries(cutoffs)) keepCutoff.run(`cutoff_${kind}`, date.toISOString())
      if (since) keepCutoff.run('invested_since', since.toISOString())

      for (const [kind, table] of Object.entries(IMPORTED_KINDS)) {
        for (const item of plan[kind]) remember.run(kind, item.id, insert(db, table, item.row), stamp)
      }

      // Today's row follows the latest value; earlier days are never touched
      const mine = db.prepare("SELECT row_id FROM synced_rows WHERE kind='snapshot' AND external_id=?").get(snapshot.date)
      const other = db.prepare('SELECT id FROM portfolio_snapshots WHERE date=?').get(snapshot.date)
      if (mine) {
        db.prepare(`UPDATE portfolio_snapshots SET invested_gbp=@invested_gbp, total_value_gbp=@total_value_gbp,
          interest=@interest, change=@change WHERE id=@id`).run({ invested_gbp: snapshot.invested_gbp, total_value_gbp: snapshot.total_value_gbp, interest: snapshot.interest, change: snapshot.change, id: mine.row_id })
      } else if (other) {
        problems.push(`A snapshot for ${snapshot.date} already exists, so it was left alone`)
      } else {
        remember.run('snapshot', snapshot.date, insert(db, 'portfolio_snapshots', snapshot), stamp)
      }

      const saveInstrument = db.prepare(`
        INSERT INTO instruments (ticker, name, isin, t212_ticker, currency, source, updated_at)
        VALUES (@ticker, @name, @isin, @t212_ticker, @currency, 't212', @updated_at)
        ON CONFLICT (ticker) DO UPDATE SET name=excluded.name, isin=excluded.isin, t212_ticker=excluded.t212_ticker,
          currency=excluded.currency, updated_at=excluded.updated_at
        WHERE instruments.source != 'manual'`)
      for (const i of instruments) saveInstrument.run({ ...i, updated_at: stamp })

      if (plan.transactions.length || plan.dividends.length) rebuildPositions(db)
      saveState.run('last_success', stamp)
    })
    write()
    log(`Sync: +${plan.transactions.length} transactions, +${plan.dividends.length} dividends, +${plan.deposits.length} deposits; snapshot ${snapshot.date} = ${snapshot.total_value_gbp}`)
    for (const p of problems) log(`Warning: ${p}`)
    return summary
  } finally {
    db.close()
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const apply = process.argv.includes('--apply')
  runSync({ apply }).then((s) => {
    if (!apply) {
      console.log('DRY RUN: nothing was written. Use --apply to write.\n')
      for (const [kind, items] of Object.entries(s.plan)) {
        console.log(`${kind}: ${items.length} new`)
        for (const { row } of items) console.log('  ', Object.values(row).join(' | '))
      }
      console.log('\nsnapshot:', Object.values(s.snapshot).join(' | '))
      console.log(`instrument names: ${s.instruments.length} from Trading 212`)
      console.log(s.problems.length ? `\nProblems:\n  ${s.problems.join('\n  ')}` : '\nNo problems found.')
    }
    process.exitCode = s.problems.length ? 1 : 0
  }).catch((e) => {
    console.error(`Sync failed: ${e.message}`)
    process.exitCode = 1
  })
}
