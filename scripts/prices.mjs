// Daily prices from Yahoo Finance, converted to GBP and cached in a separate
// database file (so the app's main database stays read-only for the web server).
// Only instrument symbols and ISINs are sent to Yahoo, never account data.
import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import { DAY, isoToT, tToIso } from '../shared/benchmark.js'
import { DEMO } from './env.mjs'

const UA = 'Mozilla/5.0 (compatible; portfolio-analysis)'
const API = 'https://query1.finance.yahoo.com'
const REFRESH_MS = 6 * 3600 * 1000
const RECHECK_SYMBOL_MS = 7 * 24 * 3600 * 1000
const TIMEOUT_MS = 20_000

// Trading 212's currency codes as Yahoo writes them
const YAHOO_CURRENCY = { GBX: 'GBp', GBP: 'GBP', USD: 'USD', EUR: 'EUR', CHF: 'CHF' }
// How to turn a price in this currency into GBP: divide by this, using the FX rate on the day
const FX = { USD: 'GBPUSD=X', EUR: 'GBPEUR=X', CHF: 'GBPCHF=X' }

// Trading 212 ticker -> Yahoo symbol: VWRPl_EQ -> VWRP.L, VXLd_EQ -> VXL.DE, GOOGL_US_EQ -> GOOGL
const EXCHANGE_SUFFIX = { l: '.L', d: '.DE', p: '.PA', a: '.AS', e: '.MC', s: '.SW', m: '.MI' }
export function guessSymbol(t212Ticker) {
  if (!t212Ticker) return null
  let m = /^(.+)_US_EQ$/.exec(t212Ticker)
  if (m) return m[1].replace('.', '-')
  m = /^(.+?)([a-z])_EQ$/.exec(t212Ticker)
  if (m && EXCHANGE_SUFFIX[m[2]]) return m[1] + EXCHANGE_SUFFIX[m[2]]
  return null
}

export function openPriceCache(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new Database(file, { timeout: 15_000 })
  db.exec(`
    CREATE TABLE IF NOT EXISTS prices (symbol TEXT NOT NULL, day TEXT NOT NULL, close REAL, adjclose REAL, PRIMARY KEY (symbol, day));
    CREATE TABLE IF NOT EXISTS price_meta (symbol TEXT PRIMARY KEY, currency TEXT, name TEXT, from_day TEXT, fetched_at TEXT);
    CREATE TABLE IF NOT EXISTS symbols (ticker TEXT PRIMARY KEY, symbol TEXT, currency TEXT, error TEXT, checked_at TEXT);
    CREATE TABLE IF NOT EXISTS splits (symbol TEXT NOT NULL, day TEXT NOT NULL, ratio REAL NOT NULL, PRIMARY KEY (symbol, day));
    -- Trading 212's list of every instrument, for picking any benchmark
    CREATE TABLE IF NOT EXISTS catalog (t212_ticker TEXT PRIMARY KEY, name TEXT, short_name TEXT, isin TEXT, currency TEXT, type TEXT);
    CREATE TABLE IF NOT EXISTS catalog_meta (id INTEGER PRIMARY KEY CHECK (id = 1), fetched_at TEXT NOT NULL);
  `)
  return db
}

async function getJson(url) {
  if (DEMO) throw new Error('The demo has prices only for its own instruments')
  let res
  try {
    res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (e) {
    throw new Error(`Yahoo Finance could not be reached (${e.name === 'TimeoutError' ? 'timed out' : e.message})`)
  }
  const body = await res.json().catch(() => null)
  return { status: res.status, body }
}

// One instrument's daily history. Throws with a readable message.
async function fetchChart(symbol, fromT, toT) {
  const url = `${API}/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${Math.floor(fromT / 1000)}&period2=${Math.floor(toT / 1000) + 86400}&interval=1d&includeAdjustedClose=true&events=split`
  const { status, body } = await getJson(url)
  const result = body?.chart?.result?.[0]
  if (!result) throw new Error(body?.chart?.error?.description ?? `Yahoo Finance returned ${status} for ${symbol}`)
  const { meta } = result
  const ts = result.timestamp ?? []
  const closes = result.indicators?.quote?.[0]?.close ?? []
  const adj = result.indicators?.adjclose?.[0]?.adjclose ?? []
  const rows = []
  ts.forEach((s, i) => {
    const c = closes[i]
    if (typeof c !== 'number' || !Number.isFinite(c) || c <= 0) return
    // The trading day in the exchange's own time zone
    const day = tToIso(Math.floor(((s + (meta.gmtoffset ?? 0)) * 1000) / DAY) * DAY)
    rows.push({ day, close: c, adjclose: typeof adj[i] === 'number' && adj[i] > 0 ? adj[i] : c })
  })
  const splits = Object.values(result.events?.splits ?? {})
    .filter((x) => x.numerator > 0 && x.denominator > 0)
    .map((x) => ({ day: tToIso(Math.floor(((x.date + (meta.gmtoffset ?? 0)) * 1000) / DAY) * DAY), ratio: x.numerator / x.denominator }))
  return { currency: meta.currency, name: meta.longName ?? meta.shortName ?? symbol, rows, splits }
}

// Finds the Yahoo symbol for one of your instruments, checking its currency matches
// Trading 212's (so a USD share class is never used for a GBP fund)
export async function resolveSymbol(cache, inst) {
  const now = Date.now()
  const known = cache.prepare('SELECT * FROM symbols WHERE ticker = ?').get(inst.ticker)
  if (known && (known.symbol || now - Date.parse(known.checked_at) < RECHECK_SYMBOL_MS)) {
    if (known.symbol) return { symbol: known.symbol, currency: known.currency }
    throw new Error(known.error)
  }
  const want = YAHOO_CURRENCY[inst.currency] ?? inst.currency
  const candidates = []
  const guess = guessSymbol(inst.t212_ticker)
  if (guess) candidates.push(guess)
  if (inst.isin) {
    const { body } = await getJson(`${API.replace('query1', 'query2')}/v1/finance/search?q=${encodeURIComponent(inst.isin)}&quotesCount=10&newsCount=0`)
    for (const q of body?.quotes ?? []) {
      if (['EQUITY', 'ETF'].includes(q.quoteType) && !candidates.includes(q.symbol)) candidates.push(q.symbol)
    }
  }
  const tried = []
  for (const symbol of candidates) {
    try {
      const chart = await fetchChart(symbol, now - 10 * DAY, now)
      if (want && chart.currency !== want) {
        tried.push(`${symbol} is in ${chart.currency}, not ${want}`)
        continue
      }
      cache.prepare('INSERT OR REPLACE INTO symbols VALUES (?, ?, ?, NULL, ?)').run(inst.ticker, symbol, chart.currency, new Date().toISOString())
      return { symbol, currency: chart.currency }
    } catch (e) {
      tried.push(`${symbol}: ${e.message}`)
    }
  }
  const error = `No price history found for ${inst.name ?? inst.ticker}${tried.length ? ` (${tried.join('; ')})` : ' (no Trading 212 ticker or ISIN to look it up)'}`
  cache.prepare('INSERT OR REPLACE INTO symbols VALUES (?, NULL, NULL, ?, ?)').run(inst.ticker, error, new Date().toISOString())
  throw new Error(error)
}

// Cached daily history, refreshed when older than 6 hours. The whole range is fetched
// again each time, because adjusted prices change when new dividends are paid.
async function history(cache, symbol, fromT) {
  const meta = cache.prepare('SELECT * FROM price_meta WHERE symbol = ?').get(symbol)
  const fromIso = tToIso(fromT)
  const fresh = meta && (DEMO || meta.from_day <= fromIso && Date.now() - Date.parse(meta.fetched_at) < REFRESH_MS)
  let warning = null
  if (!fresh) {
    try {
      const chart = await fetchChart(symbol, Math.min(fromT, meta ? isoToT(meta.from_day) : fromT), Date.now())
      const save = cache.prepare('INSERT OR REPLACE INTO prices VALUES (?, ?, ?, ?)')
      cache.transaction(() => {
        for (const r of chart.rows) save.run(symbol, r.day, r.close, r.adjclose)
        const saveSplit = cache.prepare('INSERT OR REPLACE INTO splits VALUES (?, ?, ?)')
        for (const x of chart.splits) saveSplit.run(symbol, x.day, x.ratio)
        cache.prepare('INSERT OR REPLACE INTO price_meta VALUES (?, ?, ?, ?, ?)')
          .run(symbol, chart.currency, chart.name, meta && meta.from_day < fromIso ? meta.from_day : fromIso, new Date().toISOString())
      })()
    } catch (e) {
      if (!meta) throw e
      warning = `Prices for ${symbol} could not be refreshed (${e.message}); using prices saved on ${meta.fetched_at.slice(0, 10)}`
    }
  }
  const m = cache.prepare('SELECT * FROM price_meta WHERE symbol = ?').get(symbol)
  const rows = cache.prepare('SELECT day, close, adjclose FROM prices WHERE symbol = ? AND day >= ? ORDER BY day').all(symbol, fromIso)
  return { currency: m.currency, name: m.name, rows, warning, fetchedAt: m.fetched_at }
}

// Daily prices in GBP, converted with that day's exchange rate. By default these are
// adjusted closes (total return: dividends reinvested), for a benchmark. With
// { adjusted: false } they are plain closes (split-adjusted only), for valuing shares
// held when dividends are counted separately. Returns { prices: [{ t, p }], splits, ... }.
export async function gbpPrices(cache, symbol, fromT, { adjusted = true } = {}) {
  const h = await history(cache, symbol, fromT)
  const warnings = h.warning ? [h.warning] : []
  let convert
  if (h.currency === 'GBP') convert = (p) => p
  else if (h.currency === 'GBp' || h.currency === 'GBX') convert = (p) => p / 100
  else if (FX[h.currency]) {
    const fx = await history(cache, FX[h.currency], fromT - 10 * DAY)
    if (fx.warning) warnings.push(fx.warning)
    const rates = fx.rows.map((r) => ({ t: isoToT(r.day), rate: r.close }))
    let i = -1
    convert = (p, t) => {
      while (i + 1 < rates.length && rates[i + 1].t <= t) i++
      return i < 0 ? null : p / rates[i].rate
    }
  } else {
    throw new Error(`Prices in ${h.currency} can't be converted to GBP yet`)
  }
  const prices = []
  for (const r of h.rows) {
    const t = isoToT(r.day)
    const p = convert(adjusted ? r.adjclose : r.close, t)
    if (p !== null) prices.push({ t, p })
  }
  const splits = cache.prepare('SELECT day, ratio FROM splits WHERE symbol = ? ORDER BY day').all(symbol).map((x) => ({ t: isoToT(x.day), ratio: x.ratio }))
  return { prices, splits, currency: h.currency, name: h.name, warnings, fetchedAt: h.fetchedAt }
}

// ── Trading 212's instrument list ─────────────────────────────────────────
const CATALOG_MAX_AGE_MS = 7 * 24 * 3600 * 1000

// Refreshes the list at most once a week. `fetchList` returns Trading 212's
// /equity/metadata/instruments response.
export async function ensureCatalog(cache, fetchList) {
  const meta = cache.prepare('SELECT fetched_at FROM catalog_meta WHERE id = 1').get()
  if (meta && (DEMO || Date.now() - Date.parse(meta.fetched_at) < CATALOG_MAX_AGE_MS)) return { fetchedAt: meta.fetched_at }
  try {
    const list = await fetchList()
    if (!Array.isArray(list) || !list.length) throw new Error('Trading 212 returned no instruments')
    const save = cache.prepare('INSERT OR REPLACE INTO catalog VALUES (?, ?, ?, ?, ?, ?)')
    const stamp = new Date().toISOString()
    cache.transaction(() => {
      cache.prepare('DELETE FROM catalog').run()
      for (const i of list) {
        if (typeof i?.ticker === 'string' && typeof i?.name === 'string' && ['STOCK', 'ETF'].includes(i.type)) {
          save.run(i.ticker, i.name, i.shortName ?? null, i.isin ?? null, i.currencyCode ?? null, i.type)
        }
      }
      cache.prepare('INSERT OR REPLACE INTO catalog_meta VALUES (1, ?)').run(stamp)
    })()
    return { fetchedAt: stamp }
  } catch (e) {
    if (meta) return { fetchedAt: meta.fetched_at, warning: `The instrument list could not be refreshed (${e.message})` }
    throw e
  }
}

export function catalogEntry(cache, t212Ticker) {
  return cache.prepare('SELECT * FROM catalog WHERE t212_ticker = ?').get(t212Ticker) ?? null
}

// Best matches for a name, ticker or ISIN: exact tickers and ISINs first, then names that
// start with the words typed, leveraged and short products last, London listings first
export function searchCatalog(cache, query, limit = 15) {
  const q = String(query ?? '').trim()
  if (q.length < 2) return []
  const like = `%${q.replace(/[%_]/g, '')}%`
  return cache.prepare(`
    SELECT t212_ticker, name, short_name, isin, currency, type FROM catalog
    WHERE name LIKE @like OR short_name LIKE @like OR isin = @exact OR t212_ticker LIKE @like
    ORDER BY (UPPER(short_name) = UPPER(@exact)) DESC, (isin = @exact) DESC,
      (name LIKE @starts) DESC,
      (name LIKE '%Leverage%' OR name LIKE '% 2x %' OR name LIKE '% 3x %' OR name LIKE '%Short%' OR name LIKE '%Daily%') ASC,
      (t212_ticker LIKE '%l_EQ') DESC, LENGTH(name)
    LIMIT @limit`).all({ like, starts: `${q.replace(/[%_]/g, '')}%`, exact: q, limit })
}
