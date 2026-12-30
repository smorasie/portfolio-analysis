// Figures worked out by going through your trades and cash in order. Pure functions.
//   trades: [{ t, id, account, ticker, side: 'buy'|'sell', shares, amount, result }] (amount and result in GBP)
import { EMPTY_BELOW_GBP } from './benchmark.js'

const NO_SHARES = 1e-6

// What each account bought, sold and still holds, per instrument:
// [{ account, ticker, shares, cost, spent, received, realised }]. cost is what the shares
// still held cost, as a running average, the way Trading 212 does it: a sell takes its
// shares out at the average cost so far, and selling everything starts afresh. Each account
// has its own average, so selling in Invest and buying back in the ISA is a new purchase.
export function accountPools(trades) {
  const pools = new Map()
  for (const x of [...trades].sort((a, b) => a.t - b.t || a.id - b.id)) {
    const key = JSON.stringify([x.ticker, x.account])
    const pool = pools.get(key) ?? { account: x.account, ticker: x.ticker, shares: 0, cost: 0, spent: 0, received: 0, realised: 0 }
    pools.set(key, pool)
    if (x.side === 'buy') {
      pool.shares += x.shares
      pool.cost += x.amount
      pool.spent += x.amount
    } else {
      const left = pool.shares - x.shares
      pool.cost = left > NO_SHARES ? pool.cost * (left / pool.shares) : 0
      pool.shares = left > NO_SHARES ? left : 0
      pool.received += x.amount
      pool.realised += x.result ?? 0
    }
  }
  return [...pools.values()]
}

// Average cost per share of what is still held, over all accounts: Map of ticker to GBP
export function averageCosts(trades) {
  const totals = new Map()
  for (const { ticker, shares, cost } of accountPools(trades)) {
    const sum = totals.get(ticker) ?? { shares: 0, cost: 0 }
    totals.set(ticker, { shares: sum.shares + shares, cost: sum.cost + cost })
  }
  return new Map([...totals].filter(([, x]) => x.shares > 0).map(([ticker, x]) => [ticker, x.cost / x.shares]))
}

// Every time a withdrawal left nothing behind (no shares and next to no cash).
//   cash: [{ t, amount, external }], where external is true for deposits and withdrawals
export function emptiedTimes({ trades, cash }) {
  const events = [
    ...trades.map((x) => ({ t: x.t, amount: x.side === 'buy' ? -x.amount : x.amount, trade: x })),
    ...cash,
  ].sort((a, b) => a.t - b.t)
  const held = new Map()
  const emptied = []
  let balance = 0
  events.forEach((e, i) => {
    balance += e.amount
    if (e.trade) {
      const key = JSON.stringify([e.trade.ticker, e.trade.account])
      const shares = (held.get(key) ?? 0) + (e.trade.side === 'buy' ? e.trade.shares : -e.trade.shares)
      if (shares > NO_SHARES) held.set(key, shares)
      else held.delete(key)
    }
    // Both sides of a transfer between accounts have the same time: judge them together
    if (e.external && e.amount < 0 && events[i + 1]?.t !== e.t && !held.size && balance < EMPTY_BELOW_GBP) emptied.push(e.t)
  })
  return emptied
}

// The last of those before `before`, or null
export const lastEmptied = ({ trades, cash, before }) => emptiedTimes({ trades, cash }).filter((t) => t < before).at(-1) ?? null
