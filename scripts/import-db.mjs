// One-time copy of an existing database into data/mydb.db (or DB_PATH).
// Replaces only an empty database (as created on first start), never one with data.
import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import process from 'process'
import { dbPath } from './env.mjs'
import { DATA_TABLES, ensureDatabase, isEmptyDatabase } from './init-db.mjs'

const source = process.argv[2]
const target = dbPath()
fs.mkdirSync(path.dirname(target), { recursive: true })

if (!source || !fs.existsSync(source)) {
  console.error('Usage: node scripts/import-db.mjs <path to mydb.db>')
  process.exit(1)
}
if (fs.existsSync(target)) {
  if (!isEmptyDatabase(target)) {
    console.error(`${target} already holds data, so nothing was imported`)
    process.exit(1)
  }
  for (const f of [target, `${target}-journal`, `${target}-wal`, `${target}-shm`]) fs.rmSync(f, { force: true })
}

const db = new Database(source, { readonly: true, fileMustExist: true })
await db.backup(target)
db.close()
ensureDatabase(target) // adds tables an older database doesn't have

const check = new Database(target, { readonly: true })
for (const t of DATA_TABLES) {
  console.log(`${t}: ${check.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c} rows`)
}
check.close()
console.log(`Imported into ${target}. If the app is running, restart it`)
