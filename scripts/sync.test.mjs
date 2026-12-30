// Runs the real sync against a temporary database and a fake Trading 212
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import Database from 'better-sqlite3'
import { responses } from './fixtures.mjs'

process.env.T212_API_KEY = 'test-key'
const { runSync } = await import('./sync.mjs')
const { ensureDatabase } = await import('./init-db.mjs')

const SCHEMA = `
  CREATE TABLE positions (ticker TEXT NOT NULL, avg_cost_gbp FLOAT NOT NULL, shares_held INTEGER NOT NULL,
    total_spent_gbp FLOAT NOT NULL, total_received_gbp FLOAT NULL, realised_gbp FLOAT NULL, divs_gbp FLOAT NULL);
  CREATE TABLE deposits (id INTEGER PRIMARY KEY AUTOINCREMENT, date DATE, amount_gbp FLOAT NOT NULL, account TEXT NOT NULL);
  CREATE TABLE transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, date DATE, type TEXT NOT NULL, ticker TEXT NOT NULL,
    account TEXT NOT NULL, shares FLOAT NOT NULL, price_native FLOAT NOT NULL, currency FLOAT NOT NULL,
    exchange_rate FLOAT NOT NULL, total_gbp FLOAT NOT NULL, result_gbp FLOAT);
  CREATE TABLE dividends (date TEXT, ticker TEXT, amount_gbp REAL, withholding_tax_gbp REAL);
  CREATE TABLE portfolio_snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL,
    invested_gbp REAL, total_value_gbp REAL, interest REAL, change REAL);
  -- One older row each, so only the fixture rows count as new
  INSERT INTO transactions (date, type, ticker, account, shares, price_native, currency, exchange_rate, total_gbp)
    VALUES ('2026-01-01 09:00:00+00:00', 'Market buy', 'VWRP', 'isa', 0, 100, 'GBP', 1, 0);
  INSERT INTO dividends VALUES ('2026-01-01 09:00:00+00:00', 'VWRP', 1, NULL);
  INSERT INTO deposits (date, amount_gbp, account) VALUES ('2026-01-01 09:00:00+00:00', 100, 'isa');
  -- A sold instrument that no longer appears in the history
  INSERT INTO transactions (date, type, ticker, account, shares, price_native, currency, exchange_rate, total_gbp)
    VALUES ('2025-01-01 09:00:00+00:00', 'Market buy', 'IBM', 'invest', 1, 200, 'USD', 1.25, 160);
`

let dir, data, realFetch, metadataCalls
const counts = () => {
  const db = new Database(process.env.DB_PATH, { readonly: true })
  try {
    return Object.fromEntries(['transactions', 'dividends', 'deposits', 'portfolio_snapshots']
      .map((t) => [t, db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c]))
  } finally {
    db.close()
  }
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-test-'))
  process.env.DB_PATH = path.join(dir, 'test.db')
  const db = new Database(process.env.DB_PATH)
  db.exec(SCHEMA)
  db.close()

  data = responses()
  metadataCalls = 0
  data.metadata = [
    { ticker: 'IBM_US_EQ', type: 'STOCK', isin: 'US4592001014', currencyCode: 'USD', name: 'IBM' },
    { ticker: 'AAPL_US_EQ', type: 'STOCK', isin: 'US0378331005', currencyCode: 'USD', name: 'Apple' },
  ]
  realFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    const p = new URL(url).pathname
    const body = {
      '/api/v0/equity/history/orders': () => ({ items: data.orders, nextPagePath: null }),
      '/api/v0/equity/history/dividends': () => ({ items: data.dividends, nextPagePath: null }),
      '/api/v0/equity/history/transactions': () => ({ items: data.movements, nextPagePath: null }),
      '/api/v0/equity/account/cash': () => data.account,
      '/api/v0/equity/positions': () => data.live,
      '/api/v0/equity/metadata/instruments': () => { metadataCalls++; return data.metadata },
    }[p]
    if (!body) return new Response('not found', { status: 404 })
    return new Response(JSON.stringify(body()), { status: 200 })
  }
})

afterEach(() => {
  globalThis.fetch = realFetch
  fs.rmSync(dir, { recursive: true, force: true })
})

test('valid data is written', async () => {
  const before = counts()
  const s = await runSync({ apply: true, log: () => {} })
  assert.deepEqual(s.added, { transactions: 2, dividends: 1, deposits: 1 })
  assert.deepEqual(counts(), {
    transactions: before.transactions + 2,
    dividends: before.dividends + 1,
    deposits: before.deposits + 1,
    portfolio_snapshots: 1,
  })
})

test('data with a missing field writes nothing', async () => {
  delete data.orders[0].fill.filledAt
  const before = counts()
  await assert.rejects(runSync({ apply: true, log: () => {} }), { name: 'ValidationError', message: /fill.filledAt/ })
  assert.deepEqual(counts(), before)
})

test('data in the wrong format writes nothing', async () => {
  data.dividends[0].amount = '1.25'
  const before = counts()
  await assert.rejects(runSync({ apply: true, log: () => {} }), { name: 'ValidationError', message: /"amount" should be a number/ })
  assert.deepEqual(counts(), before)
})

test('a broken history page writes nothing', async () => {
  data.movements = undefined
  const realBody = globalThis.fetch
  globalThis.fetch = async (url) =>
    new URL(url).pathname.endsWith('/transactions')
      ? new Response(JSON.stringify({ error: 'maintenance' }), { status: 200 })
      : realBody(url)
  const before = counts()
  await assert.rejects(runSync({ apply: true, log: () => {} }), { name: 'ValidationError', message: /missing required field "items"/ })
  assert.deepEqual(counts(), before)
})

const names = () => {
  const db = new Database(process.env.DB_PATH, { readonly: true })
  try {
    return Object.fromEntries(db.prepare('SELECT ticker, name, source FROM instruments').all().map((r) => [r.ticker, `${r.name} (${r.source})`]))
  } finally {
    db.close()
  }
}

test('instrument names come from the history, and the instrument list for sold ones', async () => {
  await runSync({ apply: true, log: () => {} })
  assert.deepEqual(names(), { VWRP: 'Vanguard FTSE All-World (t212)', IBM: 'IBM (t212)' })
  // IBM is now known, so the next sync does not fetch the instrument list again
  await runSync({ apply: true, log: () => {} })
  assert.equal(metadataCalls, 1)
})

test('names set by hand are never overwritten', async () => {
  await runSync({ apply: true, log: () => {} })
  const db = new Database(process.env.DB_PATH)
  db.prepare("UPDATE instruments SET name = 'My All-World fund', source = 'manual' WHERE ticker = 'VWRP'").run()
  db.close()
  await runSync({ apply: true, log: () => {} })
  assert.equal(names().VWRP, 'My All-World fund (manual)')
})

test('a ticker matching different instruments gets no name, with a warning', async () => {
  data.metadata.push({ ticker: 'IBM_EQ', type: 'STOCK', isin: 'XX0000000000', currencyCode: 'GBP', name: 'Another IBM' })
  const s = await runSync({ apply: true, log: () => {} })
  assert.equal(names().IBM, undefined)
  assert.ok(s.problems.some((p) => /No name for IBM: 2 different instruments match/.test(p)), s.problems.join('\n'))
})

test('a broken instrument list writes nothing', async () => {
  data.metadata[0] = { ticker: 'IBM_US_EQ', name: '' }
  const before = counts()
  await assert.rejects(runSync({ apply: true, log: () => {} }), { name: 'ValidationError', message: /instrument list.*"name"/ })
  assert.deepEqual(counts(), before)
})

test('a new, empty database imports the whole history', async () => {
  process.env.DB_PATH = path.join(dir, 'fresh', 'mydb.db')
  ensureDatabase(process.env.DB_PATH)
  const s = await runSync({ apply: true, log: () => {} })
  assert.deepEqual(s.added, { transactions: 2, dividends: 1, deposits: 1 })
  assert.deepEqual(counts(), { transactions: 2, dividends: 1, deposits: 1, portfolio_snapshots: 1 })
})

test('withdrawals and transfers are imported as money out and in', async () => {
  data.movements.push(
    { type: 'WITHDRAW', amount: 200, currency: 'GBP', reference: 'wd-1', dateTime: '2026-12-01T08:00:00.000Z' },
    { type: 'TRANSFER', amount: 3000, currency: 'GBP', reference: 'tr-1', dateTime: '2026-12-02T08:00:00.000Z' },
    { type: 'FEE', amount: -1, currency: 'GBP', reference: 'fee-1', dateTime: '2026-12-02T09:00:00.000Z' },
  )
  const s = await runSync({ apply: true, log: () => {} })
  assert.deepEqual(s.plan.deposits.map((d) => d.row.amount_gbp).sort((a, b) => a - b), [-200, 500, 3000])
  assert.ok(s.problems.some((p) => /Cash movement not imported: FEE/.test(p)), s.problems.join('\n'))
})

// An earlier period: £1000 in, sold at a profit, £1200 out
const EARLIER_PERIOD = `
  DELETE FROM transactions; DELETE FROM deposits;
  INSERT INTO deposits (date, amount_gbp, account) VALUES ('2023-01-01 09:00:00', 1000, 'invest'),
    ('2023-06-01 09:00:00', -1200, 'invest'), ('2026-01-01 09:00:00+00:00', 100, 'isa');
  INSERT INTO transactions (date, type, ticker, account, shares, price_native, currency, exchange_rate, total_gbp)
    VALUES ('2023-01-02 09:00:00', 'Market buy', 'VWRP', 'invest', 10, 100, 'GBP', 1, 1000),
      ('2023-05-01 09:00:00', 'Market sell', 'VWRP', 'invest', 10, 120, 'GBP', 1, 1200);`
const withDb = (fn) => {
  const db = new Database(process.env.DB_PATH)
  try { return fn(db) } finally { db.close() }
}

test('a period closed before the first snapshot is not part of invested or average cost', async () => {
  withDb((db) => db.exec(`${EARLIER_PERIOD}
    INSERT INTO portfolio_snapshots (date, invested_gbp, total_value_gbp) VALUES ('02/01/2026', 100, 100);`))
  assert.equal((await runSync({ apply: true, log: () => {} })).snapshot.invested_gbp, 600)
  assert.equal(withDb((db) => db.prepare("SELECT avg_cost_gbp FROM positions WHERE ticker='VWRP'").get().avg_cost_gbp), 140)
  // Loading older snapshots later doesn't change it
  withDb((db) => db.exec("INSERT INTO portfolio_snapshots (date, invested_gbp, total_value_gbp) VALUES ('02/01/2023', 1000, 1000)"))
  assert.equal((await runSync({ apply: true, log: () => {} })).snapshot.invested_gbp, 600)
})

test('emptying the account after the first snapshot keeps the earnings made', async () => {
  withDb((db) => db.exec(`${EARLIER_PERIOD}
    INSERT INTO portfolio_snapshots (date, invested_gbp, total_value_gbp) VALUES ('02/01/2023', 1000, 1000);`))
  assert.equal((await runSync({ apply: true, log: () => {} })).snapshot.invested_gbp, 400)
})
