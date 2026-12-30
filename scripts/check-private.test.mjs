import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import Database from 'better-sqlite3'
import { check, containsAny, fingerprints, isPrivatePath } from './check-private.mjs'
import { ROOT } from './env.mjs'
import { SCHEMA } from './init-db.mjs'

test('only made-up data and examples may be in git', () => {
  for (const f of ['.env', '.env.local', 'data/mydb.db', 'data/mydb.db-wal', 'data/manual_load/isa.csv', 'data/x.txt', 'positions/261207-positions.json', 'snapshots/a.csv', 'export.csv', 'old/copy.db', 'data.zip', 'docs/planned/a.md', 'docs/planned-work.md']) assert.equal(isPrivatePath(f), true, f)
  for (const f of ['.env.example', 'data/demo/prices.csv', 'positions/.gitkeep', 'src/App.jsx', 'docs/setup.md', 'scripts/init-db.mjs']) assert.equal(isPrivatePath(f), false, f)
})

test('a trade, amount or key from the database is recognised', () => {
  const db = new Database(':memory:')
  db.exec(SCHEMA)
  db.exec(`INSERT INTO transactions (date, type, ticker, account, shares, price_native, currency, exchange_rate, total_gbp)
    VALUES ('2026-01-02 09:10:11+00:00', 'Market buy', 'CRVN', 'isa', 1.2345678, 1, 'GBP', 1, 4321.09)`)
  const prints = fingerprints(db, 'Basic abcdefghijklmnopqrstuvwxyz==')
  for (const t of ['x 2026-01-02T09:10:11Z', 'shares: 1.2345678,', '£4,321.09', 'key="abcdefghijklmnopqrstuvwxyz=="']) assert.equal(containsAny(t, prints), true, t)
  for (const t of ['2026-01-02', '4321', '1.23', '2026-01-02 09:10:12']) assert.equal(containsAny(t, prints), false, t)
})

test('this repository has no private files', { skip: !fs.existsSync(`${ROOT}/.git`) && 'not a git repository' }, () => {
  assert.deepEqual(check().problems, [])
})
