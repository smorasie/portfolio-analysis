// Reads a holdings file exported from an account outside Trading 212, such as a SIPP.
// Pure functions. Every figure is checked against the others, so a wrong file is refused.
import { parseCsv } from './snapshots.js'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const COLUMNS = ['Investment', 'Quantity', 'Price', 'Value (£)', 'Cost (£)', 'Change (£)', 'Valuation currency', 'Exchange rate', 'Date', 'Portfolio', 'Ticker']
const NUMBERS = ['Quantity', 'Price', 'Value (£)', 'Cost (£)', 'Change (£)', 'Exchange rate']

// 27-Dec-26 -> 2026-12-27, or null
export function fileDate(text) {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{2})$/.exec(text)
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1
  if (month < 0) return null
  const d = new Date(Date.UTC(2000 + +m[3], month, +m[1]))
  return d.getUTCDate() === +m[1] ? d.toISOString().slice(0, 10) : null
}

// "Vexelon Robotics AG Ordinary Shares (XETRA:VXL)" -> { name, exchange }
function splitName(text) {
  const m = /^(.*?)\s*\(([A-Za-z]+):[^)]+\)$/.exec(text)
  return m ? { name: m[1], exchange: m[2].toUpperCase() } : { name: text, exchange: null }
}

// Returns { account, date, rows, errors }. toTicker({ ticker, exchange, currency }) gives the
// ticker the app uses, so the same share in two accounts has the same one.
export function parseHoldings(text, { today, toTicker = (x) => x.ticker } = {}) {
  const [head, ...lines] = parseCsv(text).filter((l) => l.raw.trim() !== '')
  const missing = COLUMNS.filter((c) => !head?.cells.includes(c))
  if (missing.length) return { rows: [], errors: [`Missing columns: ${missing.join(', ')}`] }
  const errors = [], rows = [], seen = new Set()
  const dates = new Set(), portfolios = new Set()
  for (const l of lines) {
    const get = (c) => l.cells[head.cells.indexOf(c)] ?? ''
    const err = (m) => errors.push(`Line ${l.line}: ${m}`)
    const n = Object.fromEntries(NUMBERS.map((c) => [c, /^-?[\d,]+(\.\d+)?$/.test(get(c)) ? Number(get(c).replaceAll(',', '')) : NaN]))
    const bad = NUMBERS.filter((c) => Number.isNaN(n[c]))
    if (bad.length) { err(`not a number: ${bad.join(', ')}`); continue }
    dates.add(get('Date'))
    portfolios.add(get('Portfolio').toLowerCase())
    const currency = get('Valuation currency') // the currency of the price, despite its name
    const cash = get('Ticker') === '' && /^cash\b/i.test(get('Investment'))
    if (!cash && get('Ticker') === '') { err('missing ticker'); continue }
    if (n.Quantity < 0 || n.Price <= 0 || n['Exchange rate'] <= 0) { err('quantity, price and exchange rate must be positive'); continue }
    const value = (n.Quantity * n.Price) / n['Exchange rate']
    if (Math.abs(value - n['Value (£)']) > Math.max(0.02, value * 0.001)) err(`quantity × price ÷ exchange rate is £${value.toFixed(2)}, but the value is £${n['Value (£)']}`)
    if (Math.abs(n['Value (£)'] - n['Cost (£)'] - n['Change (£)']) > 0.02) err('value minus cost is not the change')
    const { name, exchange } = splitName(get('Investment'))
    const ticker = cash ? 'CASH' : toTicker({ ticker: get('Ticker'), exchange, currency })
    if (seen.has(ticker)) err(`${ticker} is listed twice`)
    seen.add(ticker)
    rows.push({ ticker, name, shares: n.Quantity, price_native: n.Price, currency, exchange_rate: n['Exchange rate'], value_gbp: n['Value (£)'], cost_gbp: n['Cost (£)'] })
  }
  const date = dates.size === 1 ? fileDate([...dates][0]) : null
  if (!rows.length && !errors.length) errors.push('The file has no holdings')
  else if (!date) errors.push(`Expected one date like 27-Dec-26 on every line, found: ${[...dates].join(', ')}`)
  else if (today && date > today) errors.push(`The date ${date} is in the future`)
  const account = portfolios.size === 1 ? [...portfolios][0] : null
  if (rows.length && !account) errors.push(`Expected one portfolio, found: ${[...portfolios].join(', ')}`)
  // These are imported from Trading 212
  if (account === 'isa' || account === 'invest') errors.push(`"${account}" is a Trading 212 account, so it can't be loaded from a holdings file`)
  return { account, date, rows, errors }
}
