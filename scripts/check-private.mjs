// Makes sure no private data is about to be shared:  npm run check:private
// Run by .githooks/pre-push before every push, once you turn it on:
//   git config core.hooksPath .githooks
//
// 1. Only made-up data may be in git: no .env, databases, exports or CSV files elsewhere.
// 2. If this computer has your own data, none of your trades, payments, amounts or your API
//    key may appear in any file. Only file names are printed, never what was found.
// Checks the files in git now, and every version in commits that haven't been pushed.
import Database from 'better-sqlite3'
import { execFileSync } from 'child_process'
import fs from 'fs'
import process from 'process'
import { fileURLToPath } from 'url'
import { DEMO, ROOT, dbPath } from './env.mjs'

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 })

export function isPrivatePath(file) {
  if (/(^|\/)\.env($|\.)/.test(file)) return !file.endsWith('.env.example')
  if (/\.(db|sqlite3?)(-\w+)?$|\.(zip|xlsx?|pdf)$/i.test(file)) return true
  if (/^data\//.test(file)) return !file.startsWith('data/demo/')
  if (/^docs\/planned(\/|-work\.md$)/.test(file)) return true // notes that can describe real data
  if (/^(positions|snapshots)\//.test(file)) return !file.endsWith('/.gitkeep')
  return /\.csv$/i.test(file)
}

// Text that could only come from this data: exact times, long share counts, large exact amounts
export function fingerprints(db, key) {
  const found = new Set()
  const has = (t) => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t)
  const rows = (table, columns) => (has(table) ? db.prepare(`SELECT ${columns} FROM ${table}`).all() : [])
  const amount = (n) => { if (typeof n === 'number' && Math.abs(n) >= 1000 && !Number.isInteger(n)) found.add(Math.abs(n).toFixed(2)) }
  for (const t of ['transactions', 'deposits', 'dividends', 'cash_interest']) {
    for (const r of rows(t, 'date')) {
      const time = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/.exec(r.date ?? '')?.[0]
      if (time && !time.endsWith('00:00:00')) found.add(time.replace('T', ' '))
    }
  }
  for (const r of [...rows('transactions', 'shares, total_gbp'), ...rows('manual_holdings', 'shares, value_gbp AS total_gbp, cost_gbp')]) {
    if (/\.\d{5,}/.test(String(r.shares))) found.add(String(r.shares))
    amount(r.total_gbp)
    amount(r.cost_gbp)
  }
  for (const r of rows('deposits', 'amount_gbp')) amount(r.amount_gbp)
  for (const r of rows('portfolio_snapshots', 'total_value_gbp')) amount(r.total_value_gbp)
  if (key) for (const k of [key, key.replace(/^Basic /, '')]) found.add(k)
  return found
}

// Numbers, times and long words, to look up in the fingerprints
// (amounts: false leaves out plain amounts, for the demo's thousands of made-up ones: some
// are bound to be the same as one of yours by chance)
export function containsAny(text, prints, { amounts = true } = {}) {
  const pieces = text.match(/\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}|\d[\d,]*\.\d+|[A-Za-z0-9+/_=-]{20,}/g) ?? []
  return pieces.some((p) => (amounts || !/^[\d,]+\.\d{1,2}$/.test(p)) && (prints.has(p) || prints.has(p.replace('T', ' ')) || prints.has(p.replaceAll(',', ''))))
}

// Every version of every file that a push could send: [{ file, id }]
function outgoing() {
  const list = new Map()
  for (const line of git('ls-files', '-s').split('\n').filter(Boolean)) {
    const [, id, file] = /^\d+ (\w+) \d\t(.*)$/.exec(line)
    list.set(`${id} ${file}`, { id, file })
  }
  for (const line of git('rev-list', '--objects', 'HEAD', '--not', '--remotes').split('\n')) {
    const m = /^(\w+) (.+)$/.exec(line)
    if (m) list.set(line, { id: m[1], file: m[2] })
  }
  return [...list.values()].filter(({ id, file }) => fs.existsSync(`${ROOT}/${file}`) ? !fs.statSync(`${ROOT}/${file}`).isDirectory() : git('cat-file', '-t', id).trim() === 'blob')
}

export function check() {
  const problems = []
  const files = outgoing()
  for (const { file } of files) if (isPrivatePath(file)) problems.push(`${file}: private files must not be in git`)
  let compared = false
  if (!DEMO && fs.existsSync(dbPath())) {
    const db = new Database(dbPath(), { readonly: true })
    const prints = fingerprints(db, process.env.T212_API_KEY)
    db.close()
    for (const { file, id } of files) if (containsAny(git('cat-file', 'blob', id), prints, { amounts: !file.startsWith('data/demo/') })) problems.push(`${file}: contains something from your own data`)
    compared = true
  }
  return { problems: [...new Set(problems)], compared, count: files.length }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { problems, compared, count } = check()
  if (problems.length) {
    console.error(`Private data found. Don't push:\n  ${problems.join('\n  ')}`)
    process.exitCode = 1
  } else {
    console.log(`No private data in ${count} files${compared ? ', compared with your own database' : ' (no database of your own here to compare with)'}`)
  }
}
