// Works out what each Trading 212 account was worth at the close of every day, from your
// trades, cash and closing prices. Runs after each daily sync, or by hand:
//   npm run update:values
// Snapshots are only read, never changed.
import Database from 'better-sqlite3'
import fs from 'fs'
import process from 'process'
import { fileURLToPath } from 'url'
import { openPeriods } from '../shared/accounts.js'
import { DAY, dayOf, tToIso } from '../shared/benchmark.js'
import { dayNumber } from '../shared/snapshots.js'
import { rebuildHistory } from './history.mjs'
import { dbPath as currentDb, pricesPath } from './env.mjs'
import { ensureDatabase } from './init-db.mjs'
import { openPriceCache } from './prices.mjs'
import { parseDate, readTrades } from './sync.mjs'

// Weekends and holidays have no prices; anything longer means the prices are out of date
const PRICES_GOOD_FOR = 4 * DAY

// Days when something without a price was held: their value isn't known
export function unknownDays(trades, tickers, from, to) {
  const unknown = new Set()
  for (const ticker of tickers) {
    const own = trades.filter((x) => x.ticker === ticker).sort((a, b) => a.t - b.t)
    let held = 0, k = 0
    for (let t = own[0]?.t ?? Infinity; t <= to; t += DAY) {
      while (k < own.length && own[k].t <= t) { held += own[k].side === 'buy' ? own[k].shares : -own[k].shares; k++ }
      if (held > 1e-4 && t >= from) unknown.add(t)
    }
  }
  return unknown
}

export async function updateDailyValues({ dbPath, pricesDb, now = new Date() }) {
  ensureDatabase(dbPath)
  const db = new Database(dbPath, { timeout: 15_000 })
  const cache = openPriceCache(pricesDb)
  try {
    const storedDay = (date) => dayOf(parseDate(date).getTime())
    const trades = readTrades(db)
    const deposits = db.prepare('SELECT date, amount_gbp, account FROM deposits').all()
    // The charts start at the first snapshot
    const days = db.prepare('SELECT date FROM portfolio_snapshots').all().map((r) => dayNumber(r.date)).filter((t) => t !== null)
    const first = Math.min(...days), yesterday = dayOf(now.getTime()) - DAY
    const rows = []
    for (const account of days.length ? new Set(deposits.map((d) => d.account)) : []) {
      const flows = deposits.filter((d) => d.account === account).map((d) => ({ t: storedDay(d.date), amount: d.amount_gbp }))
      const periods = openPeriods({
        trades: trades.filter((x) => x.account === account),
        cash: deposits.filter((d) => d.account === account).map((d) => ({ t: parseDate(d.date).getTime(), amount: d.amount_gbp, external: true })),
      })
      for (const p of periods) {
        const from = Math.max(first, dayOf(p.from)), to = Math.min(yesterday, p.to === null ? Infinity : dayOf(p.to) - DAY)
        if (from > to) continue
        const r = await rebuildHistory({ db, cache, flows, storedDay, from, to, account })
        const unknown = unknownDays(r.trades, r.unpricedTickers, from, to)
        const last = p.to === null ? r.pricedTo + PRICES_GOOD_FOR : to
        for (const x of r.points) if (x.t <= last && !unknown.has(x.t)) rows.push({ account, date: tToIso(x.t), value_gbp: Math.round(x.value * 100) / 100 })
      }
    }
    // Days that can't be worked out now (no prices) keep what they had
    const save = db.prepare('INSERT OR REPLACE INTO rebuilt_values (account, date, value_gbp) VALUES (@account, @date, @value_gbp)')
    db.transaction(() => { for (const r of rows) save.run(r) })()
    return rows
  } finally {
    cache.close()
    db.close()
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dbPath = currentDb()
  if (!fs.existsSync(dbPath)) {
    console.error(`No database at ${dbPath}`)
    process.exit(1)
  }
  updateDailyValues({ dbPath, pricesDb: pricesPath() }).then((rows) => {
    for (const account of new Set(rows.map((r) => r.account))) {
      const own = rows.filter((r) => r.account === account)
      console.log(`${account}: ${own.length} daily values, ${own[0].date} to ${own.at(-1).date}`)
    }
    if (!rows.length) console.log('Nothing to work out yet')
  }).catch((e) => { console.error(e.message); process.exitCode = 1 })
}
