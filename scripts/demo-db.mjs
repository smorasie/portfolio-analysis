// Builds the demo's databases from the CSV files in data/demo/, at each start of the demo.
// They're made under a new name and then moved into place, only in the demo's own folder
// (see env.mjs), so your database can't be touched.
import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import process from 'process'
import { isoToT } from '../shared/benchmark.js'
import { parseHoldings } from '../shared/holdings.js'
import { pickInstrument } from '../shared/instruments.js'
import { calcChange, calcInterest, formatDay } from '../shared/snapshots.js'
import { updateDailyValues } from './daily-values.mjs'
import { DEMO, DEMO_DATA, DEMO_TODAY, dbPath, pricesPath, today } from './env.mjs'
import { SYNC_SCHEMA, ensureDatabase } from './init-db.mjs'
import { openPriceCache } from './prices.mjs'
import { rebuildPositions } from './sync.mjs'

// These files are plain: a header line, commas and no quotes. Empty cells become null
function read(name) {
  const [head, ...lines] = fs.readFileSync(path.join(DEMO_DATA, name), 'utf8').trim().split(/\r?\n/)
  const columns = head.split(',')
  return lines.map((line, i) => {
    const cells = line.split(',')
    if (cells.length !== columns.length) throw new Error(`data/demo/${name}, line ${i + 2}: expected ${columns.length} values, found ${cells.length}`)
    return Object.fromEntries(columns.map((c, k) => [c, cells[k] === '' ? null : /^-?\d+(\.\d+)?$/.test(cells[k]) ? Number(cells[k]) : cells[k]]))
  })
}

function insertAll(db, table, rows) {
  const columns = Object.keys(rows[0])
  const insert = db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((c) => `@${c}`).join(', ')})`)
  return rows.map((r) => insert.run(r).lastInsertRowid)
}

// Prices as they'd be after a download from Yahoo Finance, so the app needs no special case
function buildPrices(file, instruments) {
  const cache = openPriceCache(file)
  const stamp = today().toISOString()
  const days = read('prices.csv'), rates = read('exchange-rates.csv'), distributions = read('distributions.csv')
  const symbol = cache.prepare('INSERT INTO symbols VALUES (?, ?, ?, NULL, ?)')
  const meta = cache.prepare('INSERT INTO price_meta VALUES (?, ?, ?, ?, ?)')
  const price = cache.prepare('INSERT INTO prices VALUES (?, ?, ?, ?)')
  cache.transaction(() => {
    for (const i of instruments) {
      const currency = i.currency === 'GBX' ? 'GBp' : i.currency
      // The ticker the database uses, and Trading 212's for one picked from the list
      for (const t of [i.ticker, i.t212_ticker]) symbol.run(t, i.ticker, currency, stamp)
      meta.run(i.ticker, currency, i.name, days[0].date, stamp)
      // Adjusted closes: going back, each dividend lowers the prices before it
      const paid = new Map(distributions.filter((d) => d.ticker === i.ticker).map((d) => [d.date, d.amount_native]))
      let factor = 1
      for (let k = days.length - 1; k >= 0; k--) {
        const { date, [i.ticker]: close } = days[k]
        price.run(i.ticker, date, close, close * factor)
        if (paid.has(date) && k) factor *= 1 - paid.get(date) / days[k - 1][i.ticker]
      }
    }
    for (const currency of ['USD', 'EUR']) {
      meta.run(`GBP${currency}=X`, currency, `GBP/${currency}`, days[0].date, stamp)
      for (const r of rates) price.run(`GBP${currency}=X`, r.date, r[currency], r[currency])
    }
    insertAll(cache, 'catalog', instruments.map((i) => ({ t212_ticker: i.t212_ticker, name: i.name, short_name: i.ticker, isin: i.isin, currency: i.currency, type: i.type })))
    cache.prepare('INSERT INTO catalog_meta VALUES (1, ?)').run(stamp)
  })()
  cache.close()
}

function fillDatabase(db, instruments) {
  const stamp = today().toISOString()
  db.exec(SYNC_SCHEMA)
  for (const t of ['deposits', 'transactions', 'dividends']) insertAll(db, t, read(`${t}.csv`))
  insertAll(db, 'cash_interest', read('interest.csv').map((r, i) => ({ ...r, reference: `demo-${i + 1}` })))
  const traded = new Set(db.prepare('SELECT ticker FROM transactions').all().map((r) => r.ticker))
  insertAll(db, 'instruments', instruments.filter((i) => traded.has(i.ticker))
    .map(({ ticker, name, isin, t212_ticker, currency }) => ({ ticker, name, isin, t212_ticker, currency, source: 't212', updated_at: stamp })))

  const snapshots = read('snapshots.csv')
  const ids = insertAll(db, 'portfolio_snapshots', snapshots.map((s) => {
    const interest = calcInterest(s.total_value_gbp, s.invested_gbp)
    return { date: formatDay(isoToT(s.date)), invested_gbp: s.invested_gbp, total_value_gbp: s.total_value_gbp, interest, change: calcChange(interest, s.invested_gbp) }
  }))
  insertAll(db, 'synced_rows', snapshots.map((s, i) => ({ ...s, id: ids[i] })).filter((s) => s.by_sync)
    .map((s) => ({ kind: 'snapshot', external_id: formatDay(isoToT(s.date)), row_id: s.id, synced_at: `${s.date}T22:00:20.000Z` })))
  insertAll(db, 'sync_state', [{ key: 'last_success', value: stamp }])

  for (const name of fs.readdirSync(path.join(DEMO_DATA, 'sipp')).sort()) {
    const { account, date, rows, errors } = parseHoldings(fs.readFileSync(path.join(DEMO_DATA, 'sipp', name), 'utf8'), { today: DEMO_TODAY })
    if (errors.length) throw new Error(`data/demo/sipp/${name}: ${errors.join('; ')}`)
    insertAll(db, 'manual_holdings', rows.map((r) => ({ account, date, ...r })))
  }
  rebuildPositions(db)
}

export async function buildDemo() {
  if (!DEMO) throw new Error('The demo data can only be built in demo mode')
  const instruments = read('instruments.csv')
  const building = (file) => `${file}.${Date.now()}.building`
  const file = building(dbPath()), pricesFile = building(pricesPath())
  buildPrices(pricesFile, instruments)
  ensureDatabase(file)
  const db = new Database(file)
  db.transaction(() => fillDatabase(db, instruments))()
  const held = new Set(db.prepare('SELECT ticker FROM positions').all().map((r) => r.ticker))
  db.close()
  await updateDailyValues({ dbPath: file, pricesDb: pricesFile, now: today() })
  fs.renameSync(pricesFile, pricesPath())
  fs.renameSync(file, dbPath())

  // An earlier export, so Export JSON already knows what each holding is
  const { POSITIONS_DIR, SNAPSHOTS_DIR } = process.env
  for (const dir of [POSITIONS_DIR, SNAPSHOTS_DIR]) fs.mkdirSync(dir, { recursive: true })
  const known = instruments.filter((i) => held.has(i.ticker)).map((i) => ({ ticker: i.ticker, ...pickInstrument(i) }))
  fs.writeFileSync(path.join(POSITIONS_DIR, '261130-positions.json'), JSON.stringify(known, null, 2) + '\n')
}
