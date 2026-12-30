// Runs the web server and the daily sync loop together (what `npm start` runs).
// If either one stops, the other is stopped too and this exits with an error,
// so a service manager such as systemd can restart both.
import { spawn } from 'child_process'
import fs from 'fs'
import process from 'process'
import { ROOT, dbPath } from './env.mjs'


if (!process.env.T212_API_KEY && !fs.existsSync(dbPath())) {
  console.error(`There is no data yet. Either:
  - use your own: copy .env.example to .env, add your Trading 212 key, and run npm start again
    (or load a file of holdings first: node scripts/import-holdings.mjs <file.csv>)
  - or look around with made-up data: npm run demo`)
  process.exit(1)
}

const children = [
  ['web', 'proxy-server.js'],
  ['sync', 'scripts/sync-loop.mjs'],
].map(([name, script]) => {
  const child = spawn(process.execPath, [script], { cwd: ROOT, stdio: 'inherit' })
  child.on('exit', (code, signal) => {
    if (stopping) return
    console.error(`${name} stopped (${signal ?? `exit code ${code}`}), stopping the rest`)
    stop(1)
  })
  return child
})

let stopping = false
function stop(code) {
  stopping = true
  for (const c of children) if (c.exitCode === null && c.signalCode === null) c.kill('SIGTERM')
  process.exitCode = code
}

process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))
