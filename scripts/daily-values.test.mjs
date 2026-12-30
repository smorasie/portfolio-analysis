import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import Database from 'better-sqlite3'
import { DAY, isoToT, tToIso } from '../shared/benchmark.js'
import { unknownDays, updateDailyValues } from './daily-values.mjs'
import { ensureDatabase } from './init-db.mjs'
import { openPriceCache } from './prices.mjs'

test('days when something without a price was held are unknown', () => {
  const trades = [{ t: 2 * DAY, ticker: 'X', side: 'buy', shares: 1 }, { t: 5 * DAY, ticker: 'X', side: 'sell', shares: 1 }]
  assert.deepEqual([...unknownDays(trades, ['X'], 0, 9 * DAY)].map((t) => t / DAY), [2, 3, 4])
  assert.equal(unknownDays(trades, [], 0, 9 * DAY).size, 0)
})

test('every day gets its closing value, but not from out-of-date prices', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'values-')), dbPath = path.join(dir, 'mydb.db'), pricesDb = path.join(dir, 'prices.db')
  ensureDatabase(dbPath)
  const db = new Database(dbPath)
  db.exec(`INSERT INTO deposits (date, amount_gbp, account) VALUES ('2026-03-02 08:00:00', 1000, 'isa');
    INSERT INTO transactions (date, type, ticker, account, shares, price_native, currency, exchange_rate, total_gbp) VALUES ('2026-03-02 09:00:00', 'Market buy', 'VWRP', 'isa', 9, 100, 'GBP', 1, 900);
    INSERT INTO portfolio_snapshots (date, invested_gbp, total_value_gbp) VALUES ('02/03/2026', 1000, 1000);
    CREATE TABLE IF NOT EXISTS instruments (ticker TEXT PRIMARY KEY, name TEXT NOT NULL, isin TEXT, t212_ticker TEXT, currency TEXT, source TEXT NOT NULL, updated_at TEXT NOT NULL)`)
  const cache = openPriceCache(pricesDb)
  cache.prepare('INSERT INTO symbols VALUES (?, ?, ?, NULL, ?)').run('VWRP', 'VWRP.L', 'GBP', new Date().toISOString())
  cache.prepare('INSERT INTO price_meta VALUES (?, ?, ?, ?, ?)').run('VWRP.L', 'GBP', 'VWRP', '2026-01-01', new Date().toISOString())
  for (let i = 0; i < 3; i++) cache.prepare('INSERT INTO prices VALUES (?, ?, ?, ?)').run('VWRP.L', tToIso(isoToT('2026-03-02') + i * DAY), 100 + i, 100 + i)
  cache.close()
  await updateDailyValues({ dbPath, pricesDb, now: new Date('2026-03-20T22:00:00Z') })
  const rows = db.prepare('SELECT date, value_gbp FROM rebuilt_values ORDER BY date').all()
  db.close()
  assert.deepEqual(rows.slice(0, 3).map((r) => r.value_gbp), [1000, 1009, 1018])
  assert.equal(rows.at(-1).date, '2026-03-08') // last price 4 March, good for 4 days
  fs.rmSync(dir, { recursive: true, force: true })
})
