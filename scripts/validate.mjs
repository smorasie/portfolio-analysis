// Checks Trading 212 data before anything is written to the database:
//   1. required fields: every field the sync reads must be present
//   2. format: each value must have the right type and shape
// A third check runs on the rows about to be inserted, as a last gate.

export class ValidationError extends Error {
  constructor(errors) {
    const shown = errors.slice(0, 20)
    const more = errors.length > shown.length ? `\n  ...and ${errors.length - shown.length} more` : ''
    super(`Trading 212 data failed validation, nothing was written:\n  ${shown.join('\n  ')}${more}`)
    this.name = 'ValidationError'
    this.errors = errors
  }
}

// ── Formats ───────────────────────────────────────────────────────────────
const isNumber = (v) => typeof v === 'number' && Number.isFinite(v)
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/

export const FORMATS = {
  number: { test: isNumber, describe: 'a number' },
  positive: { test: (v) => isNumber(v) && v > 0, describe: 'a number above 0' },
  nonZero: { test: (v) => isNumber(v) && v !== 0, describe: 'a non-zero number' },
  text: { test: (v) => typeof v === 'string' && v.trim() !== '', describe: 'non-empty text' },
  string: { test: (v) => typeof v === 'string', describe: 'text' },
  id: { test: (v) => (typeof v === 'string' && v.trim() !== '') || Number.isInteger(v), describe: 'an id' },
  datetime: {
    test: (v) => typeof v === 'string' && ISO_DATETIME.test(v) && !Number.isNaN(Date.parse(v)),
    describe: 'an ISO date-time with a time zone, like 2026-01-02T09:00:00.000Z',
  },
  ticker: { test: (v) => typeof v === 'string' && /^[A-Za-z0-9._-]+$/.test(v), describe: 'a ticker like VWRP_EQ' },
  currency: { test: (v) => typeof v === 'string' && /^[A-Z]{3}$/.test(v), describe: 'a 3-letter currency code' },
  gbp: { test: (v) => v === 'GBP', describe: 'GBP (values are stored as £)' },
  oneOf: (...values) => ({ test: (v) => values.includes(v), describe: `one of ${values.join(', ')}` }),
  // Rows as stored in the database
  dbDate: { test: (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\+00:00$/.test(v), describe: 'like 2026-01-02 09:00:00+00:00' },
  snapshotDate: { test: (v) => typeof v === 'string' && /^\d{2}\/\d{2}\/\d{4}$/.test(v), describe: 'like 07/12/2026' },
  numberOrNull: { test: (v) => v === null || isNumber(v), describe: 'a number or empty' },
}
const F = FORMATS

// ── Rules: field path → format. A "?" suffix marks an optional field ───────
const FILL_RULES = {
  'fill.id': F.id,
  'fill.filledAt': F.datetime,
  'fill.type': F.text,
  'fill.quantity': F.nonZero,
  'fill.price': F.positive,
  'fill.walletImpact.currency': F.gbp,
  'fill.walletImpact.netValue': F.number,
  'fill.walletImpact.fxRate': F.positive,
  'fill.walletImpact.realisedProfitLoss?': F.number,
}

export const RULES = {
  orders: {
    'order.ticker': F.ticker,
    'order.type': F.oneOf('MARKET', 'LIMIT', 'STOP', 'STOP_LIMIT'),
    'order.side': F.oneOf('BUY', 'SELL'),
    'order.status': F.text,
    'order.instrument.currency': F.currency,
    'order.instrument.name?': F.string,
  },
  dividends: {
    reference: F.id,
    ticker: F.ticker,
    paidOn: F.datetime,
    amount: F.number,
    currency: F.gbp,
    'instrument.name?': F.string,
  },
  transactions: {
    reference: F.id,
    type: F.text,
    dateTime: F.datetime,
    amount: F.number,
    currency: F.gbp,
  },
  cash: { total: F.number },
  positions: { 'instrument.ticker': F.ticker, quantity: F.number, 'instrument.name?': F.string },
  // Trading 212's list of all instruments; only the entries the sync uses are checked
  metadata: { ticker: F.ticker, name: F.text, 'isin?': F.string, 'currencyCode?': F.string },
}

export const ROW_RULES = {
  transactions: {
    date: F.dbDate,
    type: F.oneOf('Market buy', 'Limit buy', 'Market sell', 'Limit sell', 'Stop sell'),
    ticker: F.ticker,
    account: F.text,
    shares: F.positive,
    price_native: F.positive,
    currency: F.currency,
    exchange_rate: F.positive,
    total_gbp: F.positive,
    result_gbp: F.numberOrNull,
  },
  dividends: { date: F.dbDate, ticker: F.ticker, amount_gbp: F.number, withholding_tax_gbp: F.numberOrNull, account: F.text },
  deposits: { date: F.dbDate, amount_gbp: F.number, account: F.text },
  snapshot: { date: F.snapshotDate, invested_gbp: F.number, total_value_gbp: F.number, interest: F.number, change: F.number },
}

// ── Checking ──────────────────────────────────────────────────────────────
const lookup = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj)

// Returns error messages for one object; label says which item it was
export function checkObject(obj, rules, label) {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return [`${label}: expected an object`]
  const errors = []
  for (const [rawPath, format] of Object.entries(rules)) {
    const optional = rawPath.endsWith('?')
    const path = optional ? rawPath.slice(0, -1) : rawPath
    const value = lookup(obj, path)
    if (value === undefined || value === null) {
      if (!optional && format !== F.numberOrNull) errors.push(`${label}: missing required field "${path}"`)
    } else if (!format.test(value)) {
      errors.push(`${label}: "${path}" should be ${format.describe}, got ${JSON.stringify(value)}`)
    }
  }
  return errors
}

function checkList(name, list, rules, describeItem) {
  if (!Array.isArray(list)) return [`${name}: expected a list, got ${JSON.stringify(list)?.slice(0, 50)}`]
  return list.flatMap((item, i) => checkObject(item, rules, `${name}[${i}]${describeItem(item)}`))
}

const ref = (key) => (x) => (x?.[key] != null ? ` (${x[key]})` : '')

// Checks everything fetched from the API. Returns a list of error messages.
export function validateResponses({ orders, dividends, movements, account, live }) {
  const errors = [
    ...checkList('orders', orders, RULES.orders, (o) => ` (order ${o?.order?.id})`),
    ...checkList('dividends', dividends, RULES.dividends, ref('reference')),
    ...checkList('transactions', movements, RULES.transactions, ref('reference')),
    ...checkObject(account, RULES.cash, 'account cash'),
    ...checkList('positions', live, RULES.positions, (p) => ` (${p?.instrument?.ticker})`),
  ]
  // Cancelled orders have no fill; filled ones must have a complete one
  if (Array.isArray(orders)) {
    orders.forEach((o, i) => {
      if (o?.fill != null) errors.push(...checkObject(o, FILL_RULES, `orders[${i}] (order ${o?.order?.id})`))
    })
  }
  return errors
}

// Checks one page of a history endpoint
export function validatePage(name, page) {
  if (page === null || typeof page !== 'object') return [`${name}: response is not an object`]
  const errors = []
  if (!Array.isArray(page.items)) errors.push(`${name}: missing required field "items" (a list)`)
  if (page.nextPagePath != null && typeof page.nextPagePath !== 'string') errors.push(`${name}: "nextPagePath" should be text`)
  return errors
}

// Checks the entries used from Trading 212's instrument list
export function validateMetadata(items) {
  return checkList('instrument list', items, RULES.metadata, (i) => ` (${i?.ticker})`)
}

// Checks the rows the sync is about to insert
export function validateRows(plan, snapshot) {
  return [
    ...Object.entries(plan).flatMap(([kind, items]) =>
      items.flatMap((item) => checkObject(item.row, ROW_RULES[kind], `new ${kind} row (${item.id})`))),
    ...checkObject(snapshot, ROW_RULES.snapshot, 'snapshot row'),
  ]
}
