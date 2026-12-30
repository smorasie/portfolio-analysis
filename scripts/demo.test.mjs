import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import Database from 'better-sqlite3'

// A key and database set in the shell must not reach the demo
const mine = path.join(os.tmpdir(), 'must-not-be-used.db')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-'))
Object.assign(process.env, { DEMO: '1', DEMO_DIR: dir, T212_API_KEY: 'Basic secret', DB_PATH: mine })
globalThis.fetch = () => { throw new Error('The demo must not use the network') }

const { DEMO_DATA, dbPath, pricesPath, today } = await import('./env.mjs')
const { makeDemoFiles } = await import('./demo-data.mjs')
const { buildDemo } = await import('./demo-db.mjs')
const { readAccounts } = await import('./accounts.mjs')
const { ensureCatalog, gbpPrices, openPriceCache, resolveSymbol } = await import('./prices.mjs')
const { cleanTicker, runSync } = await import('./sync.mjs')
await buildDemo()
const db = new Database(dbPath(), { readonly: true })
const cache = openPriceCache(pricesPath())
const { accounts } = readAccounts(db, cache)
const [isa, sipp, invest] = ['isa', 'sipp', 'invest'].map((id) => accounts.find((a) => a.id === id))

test('the demo is kept apart from your own data', async () => {
  assert.equal(process.env.T212_API_KEY, undefined)
  assert.ok(dbPath().startsWith(dir))
  assert.equal(fs.existsSync(mine), false)
  await assert.rejects(runSync({ apply: true }), /no account to sync/)
})

test('the files are what the generator makes', () => {
  for (const [name, text] of Object.entries(makeDemoFiles())) assert.ok(fs.readFileSync(path.join(DEMO_DATA, name), 'utf8') === text, `${name}: run npm run demo:data`)
})

test('it has an open ISA, a SIPP from files, and an Invest account that was used twice', () => {
  assert.deepEqual([isa.closed, sipp.closed, sipp.source], [null, null, 'file'])
  assert.ok(invest.closed)
  assert.equal(invest.periods.length, 2)
  assert.equal(invest.holdings.length, 0)
  assert.ok(isa.holdings.length >= 8 && sipp.history.length > 1)
})

test('tickers follow the rules of the sync, so live prices find their holdings', () => {
  for (const i of db.prepare('SELECT ticker, t212_ticker FROM instruments').all()) assert.equal(cleanTicker(i.t212_ticker), i.ticker)
})

test('money moved to the ISA is recognised as a move', () => {
  const moved = isa.money.filter((m) => m.other === 'invest')
  assert.equal(moved.length, 5)
  const [, last] = invest.periods
  assert.ok(Math.abs(last.movedOut - moved.reduce((s, m) => s + m.amount, 0)) < 0.01)
})

test('recorded values match the trades, cash and prices', () => {
  assert.equal(isa.valueFrom.kind, 'prices')
  const total = new Map()
  for (const r of db.prepare('SELECT date, SUM(value_gbp) AS v FROM rebuilt_values GROUP BY date').all()) total.set(r.date.split('-').reverse().join('/'), r.v)
  const both = db.prepare('SELECT date, total_value_gbp AS v FROM portfolio_snapshots').all().filter((s) => total.has(s.date))
  assert.ok(both.length > 500)
  for (const s of both) assert.ok(Math.abs(s.v / total.get(s.date) - 1) < 0.015, `${s.date}: ${s.v} recorded, ${total.get(s.date)} calculated`)
  assert.ok(Math.abs(db.prepare('SELECT total_value_gbp AS v FROM portfolio_snapshots ORDER BY id DESC').get().v - isa.value) < 0.05)
})

test('every instrument has prices without going online', async () => {
  for (const i of db.prepare('SELECT ticker, name, isin, t212_ticker, currency FROM instruments').all()) {
    const { symbol } = await resolveSymbol(cache, i)
    const { prices, warnings } = await gbpPrices(cache, symbol, 0)
    assert.ok(prices.length > 900, i.ticker)
    assert.deepEqual(warnings, [])
    assert.ok(Date.parse('2026-12-18') === prices.at(-1).t && today() > prices.at(-1).t)
  }
  assert.equal((await ensureCatalog(cache, () => { throw new Error('offline') })).warning, undefined)
})
