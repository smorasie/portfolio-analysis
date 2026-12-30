import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import Database from 'better-sqlite3'
import { DATA_TABLES, ensureDatabase, isEmptyDatabase } from './init-db.mjs'

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'init-db-')), 'sub', 'mydb.db')

test('a new database is created with every table, and is empty', () => {
  const file = tmp()
  assert.equal(ensureDatabase(file), true)
  const db = new Database(file, { readonly: true })
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)
  db.close()
  for (const t of DATA_TABLES) assert.ok(tables.includes(t), t)
  assert.equal(isEmptyDatabase(file), true)
})

test('running it again keeps existing data', () => {
  const file = tmp()
  ensureDatabase(file)
  const db = new Database(file)
  db.prepare("INSERT INTO deposits (date, amount_gbp, account) VALUES ('2026-01-01 00:00:00+00:00', 100, 'isa')").run()
  db.close()
  assert.equal(ensureDatabase(file), false)
  assert.equal(isEmptyDatabase(file), false)
})
