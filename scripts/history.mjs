// Rebuilds an account's daily value from its trades, cash and market prices
import { DAY, priceAt, rebuildValues } from '../shared/benchmark.js'
import { dailyPrices } from './prices.mjs'

export function rebuildHistory({ db, account, flows, storedDay, from, to }) {
  const trades = db.prepare('SELECT date, type, ticker, shares, total_gbp FROM transactions WHERE account = ?').all(account)
    .map((r) => ({ t: storedDay(r.date), ticker: r.ticker, side: /buy/i.test(r.type) ? 'buy' : 'sell', shares: r.shares, amount: r.total_gbp }))
  const dividends = db.prepare('SELECT date, amount_gbp FROM dividends WHERE account = ?').all(account)
    .map((r) => ({ t: storedDay(r.date), amount: r.amount_gbp }))
  const names = new Map(db.prepare('SELECT ticker, name FROM instruments').all().map((i) => [i.ticker, i.name]))
  const series = new Map([...new Set(trades.map((x) => x.ticker))]
    .map((ticker) => [ticker, dailyPrices(db, ticker, from - 10 * DAY, { adjusted: false })]))
  const { points, unpriced } = rebuildValues({ flows, trades, dividends, priceOf: (ticker, t) => priceAt(series.get(ticker) ?? [], t), from, to })
  return { points, unpriced: unpriced.map((t) => names.get(t) ?? t) }
}
