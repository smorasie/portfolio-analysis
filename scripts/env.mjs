// Where the app's data is. Everything that needs a path or a setting gets it from here.
//
//   Your data (default): data/mydb.db, .env, positions/ and snapshots/. All ignored by git
//   Demo (--demo or DEMO=1): made-up data from data/demo/, built into data/.demo/.
//     Your .env isn't read, and nothing is fetched from or sent to other services
import path from 'path'
import process from 'process'
import { fileURLToPath } from 'url'

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
export const DEMO = process.env.DEMO === '1' || process.argv.includes('--demo')
export const DEMO_DATA = path.join(ROOT, 'data/demo')
// The demo's data ends on this day, so the demo treats it as today
export const DEMO_TODAY = '2026-12-18'

if (DEMO) {
  // Settings from the shell must not lead the demo to your account or database
  const dir = process.env.DEMO_DIR ?? path.join(ROOT, 'data/.demo')
  delete process.env.T212_API_KEY
  Object.assign(process.env, {
    DEMO: '1', T212_ACCOUNT: 'isa', DB_PATH: path.join(dir, 'mydb.db'), PRICES_DB: path.join(dir, 'prices.db'),
    POSITIONS_DIR: path.join(dir, 'positions'), SNAPSHOTS_DIR: path.join(dir, 'snapshots'),
  })
} else {
  // A missing .env file is fine if the variables are set another way
  try {
    process.loadEnvFile(path.join(ROOT, '.env'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
}

export const dbPath = () => process.env.DB_PATH ?? path.join(ROOT, 'data/mydb.db')
export const pricesPath = () => process.env.PRICES_DB ?? path.join(path.dirname(dbPath()), 'prices.db')
export const today = () => (DEMO ? new Date(`${DEMO_TODAY}T21:30:00Z`) : new Date())
