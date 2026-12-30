// Loads today's holdings of an account outside Trading 212, such as a SIPP, from a CSV file:
//   node scripts/import-holdings.mjs <file.csv>     (npm run import:sipp)
// Each day's file is kept, which builds the account's history. Loading the same day again
// replaces that day only. The database is backed up first.
import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import process from 'process'
import { fileURLToPath } from 'url'
import { parseHoldings } from '../shared/holdings.js'
import { dbPath as currentDb, pricesPath } from './env.mjs'
import { ensureDatabase } from './init-db.mjs'
import { cleanTicker } from './sync.mjs'

// How Trading 212 marks the exchange in its tickers: VWRPl_EQ, VXLd_EQ, CRVN_US_EQ
const SUFFIX = { LSE: 'l_EQ', XETRA: 'd_EQ', NASDAQ: '_US_EQ', NYSE: '_US_EQ' }

// The ticker the app uses, from Trading 212's saved instrument list. The short name is the
// usual ticker (VXL on Xetra is VXLd here); without a single match, the file's own is kept.
function tickerLookup(pricesDb) {
  if (!fs.existsSync(pricesDb)) return undefined
  const cache = new Database(pricesDb, { readonly: true })
  const has = cache.prepare("SELECT 1 FROM sqlite_master WHERE name = 'catalog'").get()
  const list = has ? cache.prepare('SELECT t212_ticker, short_name, currency FROM catalog').all() : []
  cache.close()
  return ({ ticker, exchange, currency }) => {
    const found = list.filter((i) => i.short_name === ticker && i.currency === currency && SUFFIX[exchange] && i.t212_ticker.endsWith(SUFFIX[exchange]))
    return found.length === 1 ? cleanTicker(found[0].t212_ticker) : ticker
  }
}

export async function importHoldings(file, { dbPath, pricesDb, now = new Date() }) {
  const today = now.toISOString().slice(0, 10)
  const { account, date, rows, errors } = parseHoldings(fs.readFileSync(file, 'utf8'), { today, toTicker: tickerLookup(pricesDb) })
  if (errors.length) throw new Error(`Nothing was loaded:\n  ${errors.join('\n  ')}`)

  const backups = path.join(path.dirname(dbPath), 'backups')
  const backup = path.join(backups, `mydb_${now.toISOString().replace(/[:.]/g, '-')}_before-${account}-load.db`)
  if (fs.existsSync(dbPath)) {
    fs.mkdirSync(backups, { recursive: true })
    const before = new Database(dbPath, { readonly: true, timeout: 15_000 })
    try { await before.backup(backup) } finally { before.close() }
  }
  ensureDatabase(dbPath)
  const db = new Database(dbPath, { timeout: 15_000 })
  try {
    const insert = db.prepare(`INSERT INTO manual_holdings (account, date, ticker, name, shares, price_native, currency, exchange_rate, value_gbp, cost_gbp)
      VALUES (@account, @date, @ticker, @name, @shares, @price_native, @currency, @exchange_rate, @value_gbp, @cost_gbp)`)
    db.transaction(() => {
      db.prepare('DELETE FROM manual_holdings WHERE account = ? AND date = ?').run(account, date)
      for (const r of rows) insert.run({ account, date, ...r })
    })()
  } finally {
    db.close()
  }
  return { account, date, rows, total: rows.reduce((s, r) => s + r.value_gbp, 0) }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2]
  if (!file || !fs.existsSync(file)) {
    console.error('Usage: node scripts/import-holdings.mjs <holdings.csv>')
    process.exit(1)
  }
  const dbPath = currentDb()
  const pricesDb = pricesPath()
  importHoldings(file, { dbPath, pricesDb }).then((r) => {
    for (const x of r.rows) console.log(`  ${x.ticker.padEnd(6)} ${String(x.shares).padStart(9)}  £${x.value_gbp.toFixed(2).padStart(10)}  ${x.name}`)
    console.log(`Loaded ${r.account.toUpperCase()} for ${r.date}: £${r.total.toFixed(2)}`)
  }).catch((e) => { console.error(e.message); process.exitCode = 1 })
}
