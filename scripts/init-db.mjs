// Creates the local SQLite database from the CSV files in data/, on first start.
// Safe to run every time: an existing database is left alone. "npm run db:reset"
// deletes it and builds it again from the CSV files.
import fs from 'fs'
import path from 'path'
import process from 'process'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'url'
import { calcChange, calcInterest, formatDay } from '../shared/snapshots.js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
export const DATA_DIR = path.join(ROOT, 'data')
export const DB_PATH = process.env.DB_PATH ?? path.join(DATA_DIR, 'portfolio.db')

export const SCHEMA = `
  CREATE TABLE accounts (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE instruments (
    ticker TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    isin TEXT,
    currency TEXT NOT NULL,
    sector TEXT,
    industry TEXT,
    region TEXT,
    asset_class TEXT
  );
  CREATE TABLE prices (
    date TEXT NOT NULL,
    ticker TEXT NOT NULL REFERENCES instruments,
    close REAL NOT NULL,
    adjclose REAL NOT NULL,
    PRIMARY KEY (ticker, date)
  );
  CREATE TABLE deposits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account TEXT NOT NULL REFERENCES accounts,
    date TEXT NOT NULL,
    kind TEXT NOT NULL,
    amount_gbp REAL NOT NULL
  );
  CREATE TABLE transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account TEXT NOT NULL REFERENCES accounts,
    date TEXT NOT NULL,
    type TEXT NOT NULL,
    ticker TEXT NOT NULL REFERENCES instruments,
    shares REAL NOT NULL,
    price_native REAL NOT NULL,
    currency TEXT NOT NULL,
    exchange_rate REAL NOT NULL,
    total_gbp REAL NOT NULL,
    result_gbp REAL
  );
  CREATE TABLE dividends (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account TEXT NOT NULL REFERENCES accounts,
    date TEXT NOT NULL,
    ticker TEXT NOT NULL REFERENCES instruments,
    amount_gbp REAL NOT NULL
  );
  -- date is DD/MM/YYYY, as in the snapshot CSV files the app loads
  CREATE TABLE portfolio_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account TEXT NOT NULL REFERENCES accounts,
    date TEXT NOT NULL,
    invested_gbp REAL,
    total_value_gbp REAL,
    interest REAL,
    change REAL,
    UNIQUE (account, date)
  );
  CREATE TABLE positions (
    account TEXT NOT NULL REFERENCES accounts,
    ticker TEXT NOT NULL REFERENCES instruments,
    avg_cost_gbp REAL NOT NULL,
    shares_held REAL NOT NULL,
    total_spent_gbp REAL NOT NULL,
    total_received_gbp REAL,
    realised_gbp REAL,
    divs_gbp REAL,
    PRIMARY KEY (account, ticker)
  );
`

// Current positions, worked out from the transactions and dividends
const POSITIONS = `
  INSERT INTO positions
  WITH
  buys AS (
    SELECT account, ticker, SUM(shares) AS shares, SUM(total_gbp) AS total
    FROM transactions WHERE type = 'Market buy' GROUP BY account, ticker
  ),
  sells AS (
    SELECT account, ticker, SUM(shares) AS shares, SUM(total_gbp) AS total, SUM(result_gbp) AS result
    FROM transactions WHERE type = 'Market sell' GROUP BY account, ticker
  ),
  divs AS (SELECT account, ticker, SUM(amount_gbp) AS total FROM dividends GROUP BY account, ticker)
  SELECT b.account, b.ticker, b.total / b.shares, b.shares - COALESCE(s.shares, 0), b.total,
    COALESCE(s.total, 0), COALESCE(s.result, 0), COALESCE(d.total, 0)
  FROM buys b
  LEFT JOIN sells s USING (account, ticker)
  LEFT JOIN divs d USING (account, ticker)
  WHERE b.shares - COALESCE(s.shares, 0) > 0.0001
  ORDER BY b.total DESC
`

// The CSV files are plain: a header line, commas and no quotes. Empty cells become null.
function readCsv(file) {
  const [head, ...lines] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/)
  const columns = head.split(',')
  return lines.map((line, i) => {
    const cells = line.split(',')
    if (cells.length !== columns.length) throw new Error(`${file}:${i + 2}: expected ${columns.length} values, found ${cells.length}`)
    return Object.fromEntries(columns.map((c, k) => [c, cells[k] === '' ? null : cells[k]]))
  })
}

function insertAll(db, table, rows) {
  if (!rows.length) return
  const columns = Object.keys(rows[0])
  const insert = db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((c) => `@${c}`).join(', ')})`)
  for (const r of rows) insert.run(r)
}

export function ensureDatabase(dbPath = DB_PATH, dataDir = DATA_DIR) {
  if (fs.existsSync(dbPath)) return false
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  // Built under another name and then renamed, so a half-built database is never used
  const tmp = `${dbPath}.building`
  fs.rmSync(tmp, { force: true })
  const db = new DatabaseSync(tmp)
  try {
    db.exec(SCHEMA)
    // One transaction, so it's quick. A failure leaves only the unfinished file.
    db.exec('BEGIN')
    for (const t of ['accounts', 'instruments', 'prices']) insertAll(db, t, readCsv(path.join(dataDir, `${t}.csv`)))
    for (const { id: account } of db.prepare('SELECT id FROM accounts').all()) {
      const read = (name) => readCsv(path.join(dataDir, account, `${name}.csv`)).map((r) => ({ account, ...r }))
      for (const t of ['deposits', 'transactions', 'dividends']) insertAll(db, t, read(t))
      insertAll(db, 'portfolio_snapshots', read('snapshots').map((r) => {
        const interest = calcInterest(+r.total_value_gbp, +r.invested_gbp)
        return { ...r, date: formatDay(Date.parse(r.date)), interest, change: calcChange(interest, +r.invested_gbp) }
      }))
    }
    db.exec(POSITIONS)
    db.exec('COMMIT')
  } finally {
    db.close()
  }
  fs.renameSync(tmp, dbPath)
  console.log(`Created ${dbPath} from the CSV files in ${dataDir}`)
  return true
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--reset')) fs.rmSync(DB_PATH, { force: true })
  if (!ensureDatabase()) console.log(`${DB_PATH} already exists. To rebuild it: npm run db:reset`)
}
