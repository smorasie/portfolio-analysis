// Syncs once a day at SYNC_AT (HH:MM, local time zone or TZ), backing up the
// database first. Timers pause during laptop sleep, so a short tick compares
// wall-clock time: a missed sync runs soon after waking or restarting, and a
// failed one retries on the next tick.
import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import process from 'process'
import { setTimeout as sleep } from 'timers/promises'
import { dbPath, pricesPath } from './env.mjs'
import { runSync } from './sync.mjs'
import { updateDailyValues } from './daily-values.mjs'
import { ensureDatabase } from './init-db.mjs'

const TICK_MS = 5 * 60 * 1000
// Bad data won't fix itself in 5 minutes, so wait longer before asking again
const INVALID_DATA_RETRY_MS = 60 * 60 * 1000
const DB_PATH = dbPath()
const BACKUP_DIR = path.join(path.dirname(DB_PATH), 'backups')
const BACKUPS_TO_KEEP = Number(process.env.BACKUPS_TO_KEEP ?? 30)
const [HOUR, MINUTE] = (process.env.SYNC_AT ?? '22:00').split(':').map(Number)
if (!(HOUR >= 0 && HOUR < 24 && MINUTE >= 0 && MINUTE < 60)) throw new Error(`Bad SYNC_AT: ${process.env.SYNC_AT}`)

// The most recent SYNC_AT that has already passed
function lastScheduled(now = new Date()) {
  const t = new Date(now)
  t.setHours(HOUR, MINUTE, 0, 0)
  if (t > now) t.setDate(t.getDate() - 1)
  return t
}

function lastSuccess() {
  if (!fs.existsSync(DB_PATH)) return null
  const db = new Database(DB_PATH, { readonly: true, timeout: 15_000 })
  try {
    const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_state'").get()
    const row = hasTable && db.prepare("SELECT value FROM sync_state WHERE key='last_success'").get()
    return row ? new Date(row.value) : new Date(0)
  } finally {
    db.close()
  }
}

async function backup() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true })
  const db = new Database(DB_PATH, { readonly: true, timeout: 15_000 })
  try {
    await db.backup(path.join(BACKUP_DIR, `mydb_${new Date().toISOString().slice(0, 10)}.db`))
  } finally {
    db.close()
  }
  const old = fs.readdirSync(BACKUP_DIR).filter((f) => /^mydb_\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -BACKUPS_TO_KEEP)
  for (const f of old) fs.unlinkSync(path.join(BACKUP_DIR, f))
}

ensureDatabase(DB_PATH)
console.log(`Daily sync at ${process.env.SYNC_AT ?? '22:00'} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`)
let warnedMissing = false
let retryAt = 0
for (;;) {
  try {
    const last = lastSuccess()
    if (last === null) {
      if (!warnedMissing) console.error(`No database at ${DB_PATH}. Import one with: node scripts/import-db.mjs <path to mydb.db>`)
      warnedMissing = true
    } else if (last < lastScheduled() && Date.now() >= retryAt) {
      warnedMissing = false
      await backup()
      await runSync({ apply: true })
      // Past closing values for the chart. The sync itself is done, so a failure here only waits for tomorrow
      await updateDailyValues({ dbPath: DB_PATH, pricesDb: pricesPath() })
        .catch((e) => console.error(`Daily values were not updated: ${e.message}`))
    }
  } catch (e) {
    if (e.name === 'ValidationError') retryAt = Date.now() + INVALID_DATA_RETRY_MS
    console.error(`Sync failed, will retry: ${e.message}`)
  }
  await sleep(TICK_MS)
}
