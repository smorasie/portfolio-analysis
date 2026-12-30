// Rebuilds your portfolio's daily value from your trades, cash and market prices,
// for the days before your first snapshot (a new install has no earlier snapshots).
import { DAY, priceAt, rebuildValues } from '../shared/benchmark.js'
import { accountPools } from '../shared/ledger.js'
import { gbpPrices, resolveSymbol } from './prices.mjs'

// rows: transactions as stored; storedDay turns their dates into days. With `account`, only
// that account's (flows must then be that account's too). Older dividends have no account.
export async function rebuildHistory({ db, cache, flows, storedDay, from, to, account = null }) {
  const raw = db.prepare('SELECT date, type, ticker, shares, total_gbp FROM transactions WHERE @account IS NULL OR account = @account').all({ account })
    .map((r) => ({ t: storedDay(r.date), ticker: r.ticker, side: /buy/i.test(r.type) ? 'buy' : /sell/i.test(r.type) ? 'sell' : null, shares: r.shares, amount: r.total_gbp }))
    .filter((x) => x.t !== null && x.side && x.shares > 0)
  // Dividends and interest on cash: both are cash earned inside the account
  const income = db.prepare(`SELECT date, amount_gbp FROM (SELECT date, amount_gbp, account FROM dividends
    UNION ALL SELECT date, amount_gbp, account FROM cash_interest) WHERE @account IS NULL OR account = @account`).all({ account })
    .map((r) => ({ t: storedDay(r.date), amount: r.amount_gbp })).filter((d) => d.t !== null)
  const instruments = new Map(db.prepare('SELECT ticker, name, isin, t212_ticker, currency FROM instruments').all().map((i) => [i.ticker, i]))

  // Prices (plain closes, in GBP) and splits for every instrument you traded
  const series = new Map()
  const failed = []
  // Only those held at some point since `from` are needed
  const heldAtStart = accountPools(raw.filter((x) => x.t < from).map((x, id) => ({ ...x, id, account }))).filter((p) => p.shares > 0).map((p) => p.ticker)
  for (const ticker of new Set([...heldAtStart, ...raw.filter((x) => x.t >= from).map((x) => x.ticker)])) {
    const inst = instruments.get(ticker) ?? { ticker, name: ticker }
    try {
      const { symbol } = await resolveSymbol(cache, inst)
      series.set(ticker, await gbpPrices(cache, symbol, from - 10 * DAY, { adjusted: false }))
    } catch {
      failed.push(inst.name ?? ticker)
    }
  }
  // Yahoo's prices are adjusted for splits, so shares bought before a split are scaled up
  const trades = raw.map((x) => {
    const splits = series.get(x.ticker)?.splits ?? []
    const factor = splits.filter((s) => s.t > x.t).reduce((f, s) => f * s.ratio, 1)
    return { ...x, shares: x.shares * factor }
  })
  const priceOf = (ticker, t) => {
    const s = series.get(ticker)
    return s ? priceAt(s.prices, t) : null
  }
  const { points, unpriced } = rebuildValues({ flows, trades, dividends: income, priceOf, from, to })
  const names = (tickers) => tickers.map((t) => instruments.get(t)?.name ?? t)
  // The last day each instrument still held has a price for
  const pricedTo = Math.min(...accountPools(trades.map((x, id) => ({ ...x, id, account }))).filter((p) => p.shares > 1e-4 && series.has(p.ticker)).map((p) => series.get(p.ticker).prices.at(-1)?.t ?? -Infinity))
  return { points, pricedTo, unpricedTickers: unpriced, trades, unpriced: [...new Set([...failed, ...names(unpriced)])], warnings: [...series.values()].flatMap((s) => s.warnings) }
}
