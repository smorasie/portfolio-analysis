// Daily prices in GBP from the local database
import { isoToT, tToIso } from '../shared/benchmark.js'

// By default these are adjusted closes (dividends reinvested), for a benchmark. With
// { adjusted: false } they are plain closes, for valuing shares held when dividends
// are counted separately. Returns [{ t, p }].
export function dailyPrices(db, ticker, fromT, { adjusted = true } = {}) {
  return db.prepare('SELECT date, close, adjclose FROM prices WHERE ticker = ? AND date >= ? ORDER BY date')
    .all(ticker, tToIso(fromT)).map((r) => ({ t: isoToT(r.date), p: adjusted ? r.adjclose : r.close }))
}

// Best matches for a name, ticker or ISIN: exact matches first, then names that start with it
export function searchInstruments(db, query, limit = 15) {
  const q = String(query ?? '').trim().replace(/[%_]/g, '')
  if (q.length < 2) return []
  return db.prepare(`
    SELECT ticker, name, isin, currency, asset_class FROM instruments
    WHERE name LIKE @like OR ticker LIKE @like OR isin = @q
    ORDER BY (UPPER(ticker) = UPPER(@q)) DESC, (name LIKE @starts) DESC, name
    LIMIT @limit`).all({ like: `%${q}%`, starts: `${q}%`, q, limit })
}
