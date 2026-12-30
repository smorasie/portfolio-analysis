// Benchmark maths: replaying your cash flows into one instrument, and measuring
// returns properly. Pure functions, shared by the server and the browser.
//
// Times are UTC midnights in ms ("days"). Prices are in GBP.
//   prices:   [{ t, p }] sorted by t (trading days only)
//   points:   [{ t, value }] sorted by t (portfolio values on the days they are known)
//   flows:    [{ t, amount }] sorted by t, money in > 0, money out < 0

export const DAY = 864e5
// Below this, the portfolio counts as empty: a late dividend of a few pounds is not growth
export const EMPTY_BELOW_GBP = 10
export const isoToT = (iso) => Date.parse(`${iso}T00:00:00Z`)
export const tToIso = (t) => new Date(t).toISOString().slice(0, 10)
export const dayOf = (t) => Math.floor(t / DAY) * DAY

// Index of the last item with t <= target, or -1
function lastAtOrBefore(list, target) {
  let lo = 0, hi = list.length - 1, found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (list[mid].t <= target) { found = mid; lo = mid + 1 } else hi = mid - 1
  }
  return found
}

// Closing price on day t, or the last one before it (weekends, holidays). null before the first.
export function priceAt(prices, t) {
  const i = lastAtOrBefore(prices, t)
  return i < 0 ? null : prices[i].p
}

// The last known portfolio value on or before t: { t, value } or null
export function valueAt(points, t) {
  const i = lastAtOrBefore(points, t)
  return i < 0 ? null : points[i]
}

// Replays your money into one instrument, day by day, from `from` to `to`.
//
// mode 'deposits': every deposit buys the instrument at that day's closing price;
//   withdrawals sell it.
// mode 'trades': deposits arrive as cash; each of your buys spends the same £ on the
//   instrument and each of your sells sells the same £ of it, so your timing stays the
//   same and only the choice of instrument changes. A buy is limited to the cash
//   available, and a sell to what is held.
//
// Before the instrument's first price, money waits as cash.
export function replay({ mode, deposits, trades = [], prices, from, to }) {
  const events = [
    ...deposits.map((d) => ({ t: d.t, kind: d.amount >= 0 ? 'deposit' : 'withdrawal', amount: Math.abs(d.amount) })),
    ...(mode === 'trades' ? trades.map((x) => ({ t: x.t, kind: x.side, amount: x.amount })) : []),
  ].sort((a, b) => a.t - b.t || (a.kind === 'deposit' ? -1 : 1))

  let units = 0, cash = 0, k = 0
  const points = []
  const notes = { heldAsCash: false, limitedBuys: 0, limitedSells: 0, missedTrades: 0 }
  const sell = (amount, p) => {
    const sold = Math.min(amount, units * p)
    units = Math.max(0, units - sold / p)
    return sold
  }

  for (let t = from; t <= to; t += DAY) {
    const p = priceAt(prices, t)
    while (k < events.length && events[k].t <= t) {
      const e = events[k++]
      if (e.kind === 'deposit') {
        cash += e.amount
      } else if (e.kind === 'withdrawal') {
        // Take from cash first, then sell
        const fromCash = Math.min(cash, e.amount)
        cash -= fromCash
        if (e.amount - fromCash > 0.005 && p !== null) sell(e.amount - fromCash, p)
      } else if (p === null) {
        notes.missedTrades++
      } else if (e.kind === 'buy') {
        const spend = Math.min(e.amount, Math.max(0, cash))
        if (spend < e.amount - 0.005) notes.limitedBuys++
        units += spend / p
        cash -= spend
      } else if (e.kind === 'sell') {
        const sold = sell(e.amount, p)
        if (sold < e.amount - 0.005) notes.limitedSells++
        cash += sold
      }
    }
    if (mode === 'deposits' && cash > 0.005) {
      if (p === null) notes.heldAsCash = true
      else { units += cash / p; cash = 0 }
    }
    points.push({ t, value: units * (p ?? 0) + cash, units, cash })
  }
  return { points, notes }
}

// Where a measurement period starts. A period from the very start (on or before the
// first flow) starts on the first flow's day, with that day's flows as the starting
// money. A later period starts from the last known value on or before `from`.
function periodStart(points, flows, from) {
  if (!flows.length || from <= flows[0].t) {
    const first = flows[0]
    if (!first) return null
    const value = flows.filter((f) => f.t === first.t).reduce((s, f) => s + f.amount, 0)
    return { t: first.t, value, startFlowsIncluded: true }
  }
  const start = valueAt(points, from)
  return start ? { t: start.t, value: start.value, startFlowsIncluded: false } : null
}

// Time-weighted return from `from` to each later point, chain-linking one Modified
// Dietz sub-period between each pair of known values. Flows count from the day after
// a known value up to and including the next one, weighted by how much of the
// sub-period they were invested for. Sub-periods when the portfolio was empty are skipped. Returns [{ t, cum }] (cumulative, 0.05 = +5%).
export function twrSeries(points, flows, from, to) {
  const start = periodStart(points, flows, from)
  if (!start) return []
  // From the very start, the first day's money is invested at the start of that day,
  // so that day's own gain or loss is counted too
  let a = start.startFlowsIncluded ? start.t - DAY : start.t
  const out = [{ t: a, cum: 0 }]
  let growth = 1, va = start.value, f = 0
  while (f < flows.length && flows[f].t <= start.t) f++
  for (const b of points) {
    if (b.t <= a || b.t > to) continue
    let F = 0, weighted = 0
    const len = b.t - a
    while (f < flows.length && flows[f].t <= b.t) {
      F += flows[f].amount
      weighted += flows[f].amount * ((b.t - flows[f].t) / len)
      f++
    }
    const base = va + weighted
    if (base >= EMPTY_BELOW_GBP) growth *= 1 + (b.value - va - F) / base
    out.push({ t: b.t, cum: growth - 1 })
    a = b.t
    va = b.value
  }
  return out
}

// Money-weighted return: the yearly rate r at which the money you put in, growing at r,
// would be worth exactly what you have now (XIRR). cashflows: [{ t, amount }] from your
// side, so money you put in is negative and the final value is positive.
export function xirr(cashflows) {
  const cfs = cashflows.filter((c) => Math.abs(c.amount) > 1e-9)
  if (cfs.length < 2 || !cfs.some((c) => c.amount < 0) || !cfs.some((c) => c.amount > 0)) return null
  const t0 = Math.min(...cfs.map((c) => c.t))
  const npv = (r) => cfs.reduce((s, c) => s + c.amount / Math.pow(1 + r, (c.t - t0) / (365 * DAY)), 0)
  let lo = -0.9999, hi = 10
  let fLo = npv(lo), fHi = npv(hi)
  if (fLo * fHi > 0) return null
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2
    const fMid = npv(mid)
    if (Math.abs(fMid) < 1e-7) return mid
    if (fLo * fMid < 0) { hi = mid; fHi = fMid } else { lo = mid; fLo = fMid }
  }
  return (lo + hi) / 2
}

export const annualise = (r, days) => (r === null || days <= 0 ? null : Math.pow(1 + r, 365 / days) - 1)
export const deannualise = (r, days) => (r === null ? null : Math.pow(1 + r, days / 365) - 1)

// Everything shown for one portfolio over one period. `flows` are the deposits and
// withdrawals with their exact dates (used for money in, gain and the money-weighted
// return). `twrFlows`, if given, are the same money as recorded alongside each value,
// so each deposit is counted on the value it is part of.
// `end`, if given ({ t, value }), is the real value to finish on (your latest snapshot),
// used for the value, gain and money-weighted return; the time-weighted return still
// comes from `points`.
export function periodStats(points, flows, from, to, { twrFlows = flows, end: realEnd = null } = {}) {
  const start = periodStart(points, flows, from)
  const end = realEnd && realEnd.t <= to && realEnd.t >= (valueAt(points, to)?.t ?? -Infinity) ? realEnd : valueAt(points, to)
  if (!start || !end || end.t <= start.t) return null
  const inside = flows.filter((f) => f.t > start.t && f.t <= end.t)
  const netFlows = inside.reduce((s, f) => s + f.amount, 0)
  const startMoney = start.value
  const totalIn = startMoney + netFlows
  const series = twrSeries(points, twrFlows, from, end.t)
  const twr = series.length ? series.at(-1).cum : null
  const days = (end.t - start.t) / DAY
  const mwr = xirr([
    { t: start.t, amount: -startMoney },
    ...inside.map((f) => ({ t: f.t, amount: -f.amount })),
    { t: end.t, amount: end.value },
  ])
  return {
    startT: start.t,
    endT: end.t,
    days,
    startValue: start.startFlowsIncluded ? 0 : start.value,
    endValue: end.value,
    moneyIn: start.startFlowsIncluded ? totalIn : netFlows,
    gain: end.value - totalIn,
    twr,
    twrYearly: days >= 365 ? annualise(twr, days) : null,
    mwrYearly: mwr,
    mwrPeriod: deannualise(mwr, days),
  }
}

// Money put in, net, up to and including day t
export function netFlowsTo(flows, t) {
  let s = 0
  for (const f of flows) if (f.t <= t) s += f.amount
  return s
}

// Rebuilds your portfolio's value for each day from what you did: cash (deposits,
// buys, sells, dividends) plus every holding at that day's price.
//   trades:    [{ t, ticker, side: 'buy'|'sell', shares, amount }] (shares already
//              adjusted for later splits; amount in GBP)
//   dividends: [{ t, amount }]
//   priceOf:   (ticker, t) => GBP price on day t, or null if unknown
// A holding without a price is valued at its last trade price. Returns
// { points: [{ t, value, cash }], unpriced: [tickers valued at trade prices] }.
export function rebuildValues({ flows, trades, dividends = [], priceOf, from, to }) {
  const events = [
    ...flows.map((f) => ({ t: f.t, cash: f.amount })),
    ...dividends.map((d) => ({ t: d.t, cash: d.amount })),
    ...trades.map((x) => ({ t: x.t, trade: x })),
  ].sort((a, b) => a.t - b.t)
  const held = new Map()       // ticker -> shares
  const lastTrade = new Map()  // ticker -> GBP per share at the last trade
  const unpriced = new Set()
  let cash = 0, k = 0
  const points = []
  for (let t = from; t <= to; t += DAY) {
    while (k < events.length && events[k].t <= t) {
      const e = events[k++]
      if (e.trade) {
        const x = e.trade
        const sign = x.side === 'buy' ? 1 : -1
        held.set(x.ticker, Math.max(0, (held.get(x.ticker) ?? 0) + sign * x.shares))
        cash -= sign * x.amount
        if (x.shares > 0) lastTrade.set(x.ticker, x.amount / x.shares)
      } else {
        cash += e.cash
      }
    }
    let value = cash
    for (const [ticker, shares] of held) {
      if (shares < 1e-9) continue
      let p = priceOf(ticker, t)
      if (p === null) { p = lastTrade.get(ticker) ?? 0; unpriced.add(ticker) }
      value += shares * p
    }
    points.push({ t, value, cash })
  }
  return { points, unpriced: [...unpriced] }
}

// The day a period starts: the same day of the month, so 1M from 27 December is 27 November.
// The value at the end of that day is the starting point.
export function periodFrom(period, to, first) {
  const d = new Date(to)
  if (period === "All") return first
  if (period === "YTD") return Date.UTC(d.getUTCFullYear(), 0, 1)
  const months = { "1M": 1, "3M": 3, "6M": 6, "1Y": 12 }[period]
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - months, Math.min(d.getUTCDate(), new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - months + 1, 0)).getUTCDate()))
}
