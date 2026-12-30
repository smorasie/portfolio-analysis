import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import Database from 'better-sqlite3'
import { parseHoldings } from '../shared/holdings.js'
import { importHoldings } from './import-holdings.mjs'
import { openPriceCache } from './prices.mjs'

const HEAD = '﻿"Investment","Quantity","Price","Value (£)","Cost (£)","Change (£)","Change (%)","Price +/- today (%)","Valuation currency","Market currency","Exchange rate","Date","Time","Portfolio","Ticker"'
const file = ({ date = '27-Dec-26', value = '2,000.00', portfolio = 'SIPP' } = {}) => `${HEAD}
"Made Up AG (XETRA:VXL)","20","125","${value}","1,900.00","100","5","0","EUR","GBP","1.25","${date}","12:18","${portfolio}","VXL"
"Cash GBP","500","1","500","500","0","0","0","GBP","GBP","1","${date}","12:18","${portfolio}"
`
const errors = (text) => parseHoldings(text, { today: '2026-12-27' }).errors.join('\n')

test('a holdings file is read, with cash', () => {
  const r = parseHoldings(file(), { today: '2026-12-27' })
  assert.deepEqual([r.errors, r.account, r.date], [[], 'sipp', '2026-12-27'])
  assert.deepEqual(r.rows.map((x) => [x.ticker, x.shares, x.value_gbp, x.cost_gbp]), [['VXL', 20, 2000, 1900], ['CASH', 500, 500, 500]])
})

test('a file whose figures disagree, or that is for the wrong day or account, is refused', () => {
  assert.match(errors(file({ value: '2,100.00' })), /quantity × price ÷ exchange rate is £2000.00/)
  assert.match(errors(file({ date: '28-Dec-26' })), /in the future/)
  assert.match(errors(file({ date: '2026-12-27' })), /Expected one date/)
  assert.match(errors(file({ portfolio: 'ISA' })), /Trading 212 account/)
  assert.match(errors('a,b\n1,2'), /Missing columns/)
})

test('each day is kept, a day loaded again is replaced, and tickers match Trading 212', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holdings-'))
  const dbPath = path.join(dir, 'mydb.db'), pricesDb = path.join(dir, 'prices.db'), csv = path.join(dir, 'sipp.csv')
  const cache = openPriceCache(pricesDb)
  for (const [t, name, cur] of [['VXLd_EQ', 'Vexelon Robotics', 'EUR'], ['ENR_US_EQ', 'Energizer', 'USD']]) {
    cache.prepare('INSERT INTO catalog VALUES (?, ?, ?, NULL, ?, ?)').run(t, name, 'VXL', cur, 'STOCK')
  }
  cache.close()
  const load = (o) => { fs.writeFileSync(csv, file(o)); return importHoldings(csv, { dbPath, pricesDb, now: new Date('2026-12-28T10:00:00Z') }) }
  await load()
  await load()
  await load({ date: '28-Dec-26' })
  await assert.rejects(load({ value: '1' }), /Nothing was loaded/)
  const db = new Database(dbPath, { readonly: true })
  assert.deepEqual(db.prepare('SELECT date, ticker FROM manual_holdings ORDER BY date, ticker').all().map((r) => `${r.date} ${r.ticker}`),
    ['2026-12-27 CASH', '2026-12-27 VXLd', '2026-12-28 CASH', '2026-12-28 VXLd'])
  db.close()
  fs.rmSync(dir, { recursive: true, force: true })
})
