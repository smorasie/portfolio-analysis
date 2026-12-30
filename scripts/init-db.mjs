// Creates the database and its tables on first start. Safe to run every time:
// existing tables and rows are never touched.
import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'

export const SCHEMA = `
  CREATE TABLE IF NOT EXISTS positions (
    ticker TEXT NOT NULL,
    avg_cost_gbp FLOAT NOT NULL,
    shares_held INTEGER NOT NULL,
    total_spent_gbp FLOAT NOT NULL,
    total_received_gbp FLOAT NULL,
    realised_gbp FLOAT NULL,
    divs_gbp FLOAT NULL
  );
  CREATE TABLE IF NOT EXISTS deposits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date DATE DEFAULT CURRENT_TIMESTAMP,
    amount_gbp FLOAT NOT NULL,
    account TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date DATE DEFAULT CURRENT_TIMESTAMP,
    type TEXT NOT NULL,
    ticker TEXT NOT NULL,
    account TEXT NOT NULL,
    shares FLOAT NOT NULL,
    price_native FLOAT NOT NULL,
    currency FLOAT NOT NULL,
    exchange_rate FLOAT NOT NULL,
    total_gbp FLOAT NOT NULL,
    result_gbp FLOAT
  );
  CREATE TABLE IF NOT EXISTS dividends (
    date TEXT,
    ticker TEXT,
    amount_gbp REAL,
    withholding_tax_gbp REAL,
    account TEXT
  );
  -- Interest paid on uninvested cash. reference is Trading 212's ID, so a row can't be loaded twice
  CREATE TABLE IF NOT EXISTS cash_interest (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    amount_gbp REAL NOT NULL,
    account TEXT NOT NULL,
    reference TEXT UNIQUE
  );
  -- Accounts outside Trading 212 (such as a SIPP), as listed in a holdings file: one set of
  -- rows per day. Cash has the ticker CASH
  CREATE TABLE IF NOT EXISTS manual_holdings (
    account TEXT NOT NULL,
    date TEXT NOT NULL,
    ticker TEXT NOT NULL,
    name TEXT NOT NULL,
    shares REAL NOT NULL,
    price_native REAL NOT NULL,
    currency TEXT NOT NULL,
    exchange_rate REAL NOT NULL,
    value_gbp REAL NOT NULL,
    cost_gbp REAL NOT NULL,
    PRIMARY KEY (account, date, ticker)
  );
  -- Each account's value at the close of each day, worked out from trades, cash and prices by
  -- daily-values.mjs. Can be worked out again at any time
  CREATE TABLE IF NOT EXISTS rebuilt_values (
    account TEXT NOT NULL,
    date TEXT NOT NULL,
    value_gbp REAL NOT NULL,
    PRIMARY KEY (account, date)
  );
  CREATE TABLE IF NOT EXISTS portfolio_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    invested_gbp REAL,
    total_value_gbp REAL,
    interest REAL,
    change REAL
  );
`

// Added by the first sync, and by the demo
export const SYNC_SCHEMA = `
  CREATE TABLE IF NOT EXISTS sync_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS synced_rows (
    kind TEXT NOT NULL,
    external_id TEXT NOT NULL,
    row_id INTEGER NOT NULL,
    synced_at TEXT NOT NULL,
    PRIMARY KEY (kind, external_id)
  );
  -- Names shown in the app. Rows with source 'manual' are never changed by the sync
  CREATE TABLE IF NOT EXISTS instruments (
    ticker TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    isin TEXT,
    t212_ticker TEXT,
    currency TEXT,
    source TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`

export const DATA_TABLES = ['transactions', 'dividends', 'deposits', 'cash_interest', 'manual_holdings', 'portfolio_snapshots', 'positions']

// Dividends had no account before accounts were shown separately
export function addMissingColumns(db) {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('dividends') WHERE name = 'account'").get()) {
    db.exec('ALTER TABLE dividends ADD COLUMN account TEXT')
  }
}

export function ensureDatabase(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  const created = !fs.existsSync(dbPath)
  const db = new Database(dbPath, { timeout: 15_000 })
  try {
    db.exec(SCHEMA)
    addMissingColumns(db)
  } finally {
    db.close()
  }
  if (created && !dbPath.endsWith('.building')) console.log(`Created a new database at ${dbPath}`)
  return created
}

// True when none of the data tables hold any rows
export function isEmptyDatabase(dbPath) {
  const db = new Database(dbPath, { readonly: true, fileMustExist: true })
  try {
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name))
    return DATA_TABLES.every((t) => !tables.has(t) || db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c === 0)
  } finally {
    db.close()
  }
}
