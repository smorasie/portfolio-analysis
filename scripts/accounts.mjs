// Everything the dashboards show per account, read from the database
import { accountLabel, openPeriods, splitHistory } from '../shared/accounts.js'
import { DAY, isoToT } from '../shared/benchmark.js'
import { accountPools } from '../shared/ledger.js'
import { moneyByPeriod, sortMoney } from '../shared/money.js'
import { dayNumber } from '../shared/snapshots.js'
import { ACCOUNT, investedSince, parseDate, readTrades } from './sync.mjs'

const sum = (list, f) => list.reduce((s, x) => s + f(x), 0)
const FX = { USD: 'GBPUSD=X', EUR: 'GBPEUR=X', CHF: 'GBPCHF=X' }

// The last closing price already saved for an instrument, in GBP, without going online.
// Used when Trading 212 can't be reached.
function savedPrice(cache, ticker) {
  const s = cache.prepare('SELECT symbol, currency FROM symbols WHERE ticker = ? AND symbol IS NOT NULL').get(ticker)
  const last = (symbol) => cache.prepare('SELECT day, close FROM prices WHERE symbol = ? ORDER BY day DESC LIMIT 1').get(symbol)
  const close = s && last(s.symbol)
  if (!close) return null
  const rate = s.currency === 'GBP' ? 1 : s.currency === 'GBp' || s.currency === 'GBX' ? 100 : FX[s.currency] && last(FX[s.currency])?.close
  return rate ? { t: isoToT(close.day), price: close.close / rate } : null
}

export function readAccounts(db, cache) {
  const time = (r) => parseDate(r.date).getTime()
  const trades = readTrades(db)
  const deposits = db.prepare('SELECT date, amount_gbp, account FROM deposits').all()
  // Dividends saved before accounts were kept apart have none
  const income = db.prepare('SELECT date, ticker, amount_gbp, account FROM dividends').all().map((d) => ({ ...d, account: d.account ?? ACCOUNT }))
  const interest = db.prepare('SELECT date, amount_gbp, account FROM cash_interest').all()

  // Snapshots the sync recorded after the US market closed (21:00 UTC at the latest)
  const synced = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='synced_rows'").get()
    ? db.prepare("SELECT row_id, external_id, synced_at FROM synced_rows WHERE kind = 'snapshot'").all() : []
  const evening = new Set(synced.filter((r) => { const d = new Date(r.synced_at); return d.getUTCHours() >= 21 && dayNumber(r.external_id) === Math.floor(d / DAY) * DAY }).map((r) => r.row_id))

  const byDay = new Map() // for a day stored twice, the later row wins
  for (const r of db.prepare('SELECT id, date, invested_gbp, total_value_gbp FROM portfolio_snapshots ORDER BY id').all()) {
    const t = dayNumber(r.date)
    if (t !== null && typeof r.total_value_gbp === 'number') byDay.set(t, { t, value: r.total_value_gbp, invested: r.invested_gbp ?? 0, evening: evening.has(r.id) })
  }
  const snapshots = [...byDay.values()].sort((a, b) => a.t - b.t)

  const ids = [...new Set([...deposits, ...trades].map((x) => x.account))].sort((a, b) => (b === ACCOUNT) - (a === ACCOUNT) || a.localeCompare(b))
  const of = (id) => ({
    trades: trades.filter((x) => x.account === id),
    cash: [
      ...deposits.filter((d) => d.account === id).map((d) => ({ t: time(d), amount: d.amount_gbp, external: true })),
      ...[...income, ...interest].filter((d) => d.account === id).map((d) => ({ t: time(d), amount: d.amount_gbp })),
    ],
  })
  const parts = Object.fromEntries(ids.map((id) => [id, of(id)]))
  const closes = db.prepare('SELECT account, date, value_gbp FROM rebuilt_values').all().map((r) => ({ id: r.account, t: isoToT(r.date), value: r.value_gbp }))
  const split = splitHistory({ snapshots, accounts: parts, since: investedSince(db)?.getTime() ?? null, closes })
  const pools = accountPools(trades)
  const money = sortMoney(deposits.map((d) => ({ t: time(d), account: d.account, amount: d.amount_gbp })))

  const t212 = ids.map((id) => {
    const { trades: own, cash } = parts[id]
    const { closed, invested, points } = split[id]
    const ownMoney = money.filter((m) => m.account === id)
    const balance = sum(cash, (c) => c.amount) + sum(own, (x) => (x.side === 'buy' ? -x.amount : x.amount))
    const recorded = closed === null ? points.at(-1) : null
    const holdings = pools.filter((p) => p.account === id && p.shares > 0.0001).map((p) => ({
      ticker: p.ticker, shares: p.shares, cost: p.cost, spent: p.spent, realised: p.realised,
      dividends: sum(income.filter((d) => d.account === id && d.ticker === p.ticker), (d) => d.amount_gbp),
      value: null,
    }))
    // Saved prices are only good enough if they are about as recent as the last recorded value
    const saved = holdings.map((h) => savedPrice(cache, h.ticker))
    const usable = holdings.length > 0 && saved.every((s) => s && (!recorded || s.t > recorded.t - 6 * DAY))
    if (usable) holdings.forEach((h, i) => { h.value = h.shares * saved[i].price })
    return {
      id, label: accountLabel(id), source: 't212', closed, cash: closed === null ? balance : 0,
      // From your bank or your other accounts, for each time this account was in use
      money: ownMoney, periods: moneyByPeriod(ownMoney, openPeriods(parts[id])),
      // What it is worth when there are no live prices, and from when
      value: closed !== null ? 0 : usable ? sum(holdings, (h) => h.value) + balance : recorded?.value ?? sum(holdings, (h) => h.cost) + balance,
      valueFrom: closed !== null ? null : usable ? { kind: 'prices', t: Math.min(...saved.map((s) => s.t)) } : recorded ? { kind: 'recorded', t: recorded.t } : { kind: 'cost', t: null },
      holdings, history: points, investedNow: invested,
    }
  })

  const manual = db.prepare('SELECT DISTINCT account FROM manual_holdings ORDER BY account').all().map(({ account: id }) => {
    const rows = db.prepare('SELECT * FROM manual_holdings WHERE account = ? ORDER BY date, value_gbp DESC').all(id)
    const dates = [...new Set(rows.map((r) => r.date))]
    const now = rows.filter((r) => r.date === dates.at(-1))
    return {
      id, label: accountLabel(id), source: 'file', closed: null,
      cash: sum(now.filter((r) => r.ticker === 'CASH'), (r) => r.value_gbp),
      value: sum(now, (r) => r.value_gbp),
      valueFrom: { kind: 'file', t: isoToT(dates.at(-1)) },
      holdings: now.filter((r) => r.ticker !== 'CASH').map((r) => ({ ticker: r.ticker, name: r.name, shares: r.shares, cost: r.cost_gbp, spent: r.cost_gbp, value: r.value_gbp, realised: 0, dividends: 0 })),
      history: dates.map((d) => {
        const day = rows.filter((r) => r.date === d)
        return { t: isoToT(d), value: sum(day, (r) => r.value_gbp), invested: sum(day, (r) => r.cost_gbp) }
      }),
    }
  })
  // Closed accounts last
  return { liveAccount: ACCOUNT, accounts: [...t212, ...manual].sort((a, b) => (a.closed !== null) - (b.closed !== null)) }
}
