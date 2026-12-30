import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { DAY, isoToT, periodFrom, periodStats, priceAt, rebuildValues, replay, twrSeries, xirr } from './benchmark.js'

const d = (iso) => isoToT(iso)
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} is not close to ${b}`)
// Weekday prices: Mon 1 Jan 2024 = 100, rising 1% a trading day
const prices = (() => {
  const out = []
  let p = 100
  for (let t = d('2024-01-01'); t <= d('2024-12-31'); t += DAY) {
    const wd = new Date(t).getUTCDay()
    if (wd === 0 || wd === 6) continue
    out.push({ t, p })
    p *= 1.001
  }
  return out
})()

test('prices on weekends are the last close before', () => {
  assert.equal(priceAt(prices, d('2024-01-06')), priceAt(prices, d('2024-01-05')))
  assert.equal(priceAt(prices, d('2023-12-31')), null)
})

describe('replaying deposits into the benchmark', () => {
  const deposits = [{ t: d('2024-01-02'), amount: 1000 }, { t: d('2024-03-16'), amount: 500 }, { t: d('2024-07-01'), amount: 2000 }]
  const run = () => replay({ mode: 'deposits', deposits, prices, from: d('2024-01-02'), to: d('2024-12-31') })

  test('every deposit buys at that day’s price, and the value follows the price', () => {
    const { points } = run()
    const units = 1000 / priceAt(prices, d('2024-01-02')) + 500 / priceAt(prices, d('2024-03-16')) + 2000 / priceAt(prices, d('2024-07-01'))
    close(points.at(-1).value, units * priceAt(prices, d('2024-12-31')), 1e-6)
    assert.equal(points.at(-1).cash, 0)
  })

  test('its time-weighted return equals the instrument’s own price return', () => {
    const { points } = run()
    const flows = deposits
    const series = twrSeries(points, flows, d('2024-01-02'), d('2024-12-31'))
    close(series.at(-1).cum, priceAt(prices, d('2024-12-31')) / priceAt(prices, d('2024-01-02')) - 1, 1e-9)
  })

  test('money waits as cash until the instrument has a price', () => {
    const late = prices.filter((p) => p.t >= d('2024-02-01'))
    const { points, notes } = replay({ mode: 'deposits', deposits: [{ t: d('2024-01-02'), amount: 1000 }], prices: late, from: d('2024-01-02'), to: d('2024-03-01') })
    assert.equal(points.find((x) => x.t === d('2024-01-15')).cash, 1000)
    close(points.find((x) => x.t === d('2024-02-01')).value, 1000)
    assert.equal(notes.heldAsCash, true)
  })

  test('a withdrawal sells the benchmark', () => {
    const { points } = replay({ mode: 'deposits', deposits: [{ t: d('2024-01-02'), amount: 1000 }, { t: d('2024-01-03'), amount: -400 }], prices, from: d('2024-01-02'), to: d('2024-01-03') })
    close(points.at(-1).value, 1000 * 1.001 - 400, 1e-9)
  })
})

describe('copying your trades into the benchmark', () => {
  const deposits = [{ t: d('2024-01-02'), amount: 1000 }]
  test('cash waits until you buy, then buys the same £', () => {
    const { points } = replay({ mode: 'trades', deposits, trades: [{ t: d('2024-01-10'), side: 'buy', amount: 600 }], prices, from: d('2024-01-02'), to: d('2024-01-10') })
    const last = points.at(-1)
    close(last.cash, 400)
    close(last.units, 600 / priceAt(prices, d('2024-01-10')))
    close(points[0].value, 1000)
  })
  test('a buy is limited to the cash available, a sell to what is held', () => {
    const { points, notes } = replay({
      mode: 'trades', deposits, prices, from: d('2024-01-02'), to: d('2024-01-12'),
      trades: [{ t: d('2024-01-03'), side: 'buy', amount: 1500 }, { t: d('2024-01-12'), side: 'sell', amount: 5000 }],
    })
    assert.equal(notes.limitedBuys, 1)
    assert.equal(notes.limitedSells, 1)
    assert.equal(points.at(-1).units, 0)
    close(points.at(-1).cash, 1000 / priceAt(prices, d('2024-01-03')) * priceAt(prices, d('2024-01-12')), 1e-6)
  })
})

describe('money-weighted return (XIRR)', () => {
  test('£1,000 that grows to £1,100 in a year is 10%', () => {
    close(xirr([{ t: d('2023-01-01'), amount: -1000 }, { t: d('2024-01-01'), amount: 1100 }]), 0.1, 1e-6)
  })
  test('the rate makes every flow balance', () => {
    const cfs = [{ t: d('2024-01-01'), amount: -1000 }, { t: d('2024-07-01'), amount: -1000 }, { t: d('2025-01-01'), amount: 2300 }]
    const r = xirr(cfs)
    const npv = cfs.reduce((s, c) => s + c.amount / Math.pow(1 + r, (c.t - cfs[0].t) / (365 * DAY)), 0)
    close(npv, 0, 1e-4)
    assert.ok(r > 0.15 && r < 0.25, String(r))
  })
  test('no answer without money in and out', () => assert.equal(xirr([{ t: 0, amount: -5 }]), null))
})

describe('time-weighted return across gaps between values', () => {
  test('a deposit halfway through a gap counts for half the period', () => {
    // 1000 at start, +1000 halfway, 2200 at the end: Modified Dietz = 200 / (1000 + 500)
    const points = [{ t: d('2024-01-01'), value: 1000 }, { t: d('2024-01-31'), value: 2200 }]
    const flows = [{ t: d('2024-01-01'), amount: 1000 }, { t: d('2024-01-16'), amount: 1000 }]
    close(twrSeries(points, flows, d('2024-01-01'), d('2024-01-31')).at(-1).cum, 200 / 1500, 1e-9)
  })
  test('deposits do not count as returns', () => {
    const points = [{ t: d('2024-01-01'), value: 1000 }, { t: d('2024-01-02'), value: 2000 }, { t: d('2024-01-03'), value: 2200 }]
    const flows = [{ t: d('2024-01-01'), amount: 1000 }, { t: d('2024-01-02'), amount: 1000 }]
    close(twrSeries(points, flows, d('2024-01-01'), d('2024-01-03')).at(-1).cum, 0.1, 1e-9)
  })
})

describe('period figures', () => {
  const points = [{ t: d('2024-01-02'), value: 1010 }, { t: d('2024-06-01'), value: 2300 }, { t: d('2025-01-02'), value: 2600 }]
  const flows = [{ t: d('2024-01-01'), amount: 1000 }, { t: d('2024-06-01'), amount: 1000 }]
  test('from the very start, money in includes the first deposit', () => {
    const s = periodStats(points, flows, d('2024-01-01'), d('2025-01-02'))
    assert.equal(s.moneyIn, 2000)
    close(s.gain, 600)
    assert.equal(s.startValue, 0)
    assert.ok(s.twrYearly !== null && s.mwrYearly > 0)
  })
  test('a later period starts from the value at its start', () => {
    const s = periodStats(points, flows, d('2024-06-01'), d('2025-01-02'))
    assert.equal(s.startValue, 2300)
    assert.equal(s.moneyIn, 0)
    close(s.gain, 300)
    close(s.twr, 300 / 2300, 1e-9)
    assert.equal(s.twrYearly, null, 'under a year is not annualised')
  })
})

describe('periods from the very start', () => {
  test('a period starting before the first deposit counts all money in, even with a value on day one', () => {
    const points = [{ t: d('2024-01-02'), value: 1000 }, { t: d('2024-01-03'), value: 2100 }]
    const flows = [{ t: d('2024-01-02'), amount: 1000 }, { t: d('2024-01-03'), amount: 1000 }]
    const s = periodStats(points, flows, d('2023-06-01'), d('2024-01-03'))
    assert.equal(s.moneyIn, 2000)
    close(s.gain, 100)
  })
  test("the first day's own gain counts", () => {
    const points = [{ t: d('2024-01-02'), value: 1010 }]
    const flows = [{ t: d('2024-01-02'), amount: 1000 }]
    close(twrSeries(points, flows, d('2024-01-02'), d('2024-01-02')).at(-1).cum, 0.01, 1e-9)
  })
  test('deposits recorded with the values keep a late-recorded deposit from looking like a loss', () => {
    // Deposit dated 2 Jan but only in the value from 3 Jan; the market did nothing
    const points = [{ t: d('2024-01-01'), value: 1000 }, { t: d('2024-01-02'), value: 1000 }, { t: d('2024-01-03'), value: 2000 }]
    const flows = [{ t: d('2024-01-01'), amount: 1000 }, { t: d('2024-01-02'), amount: 1000 }]
    const recorded = [{ t: d('2024-01-01'), amount: 1000 }, { t: d('2024-01-03'), amount: 1000 }]
    const byDate = periodStats(points, flows, d('2024-01-01'), d('2024-01-03'))
    const byRecord = periodStats(points, flows, d('2024-01-01'), d('2024-01-03'), { twrFlows: recorded })
    assert.ok(byDate.twr < -0.4, `dated flows show a false loss: ${byDate.twr}`)
    close(byRecord.twr, 0, 1e-9)
    close(byRecord.gain, 0, 1e-9)
  })
})

describe('rebuilding past values from trades', () => {
  const price = { AAA: 10 }
  const priceOf = (ticker, t) => (ticker in price ? price[ticker] * (t >= d('2024-01-03') ? 1.1 : 1) : null)
  test('value is cash plus holdings at each day’s price', () => {
    const { points } = rebuildValues({
      flows: [{ t: d('2024-01-01'), amount: 1000 }],
      trades: [{ t: d('2024-01-02'), ticker: 'AAA', side: 'buy', shares: 50, amount: 500 }],
      dividends: [{ t: d('2024-01-04'), amount: 5 }],
      priceOf, from: d('2024-01-01'), to: d('2024-01-04'),
    })
    assert.deepEqual(points.map((p) => Math.round(p.value * 100) / 100), [1000, 1000, 1050, 1055])
    assert.equal(points.at(-1).cash, 505)
  })
  test('a sell turns shares back into cash', () => {
    const { points } = rebuildValues({
      flows: [{ t: d('2024-01-01'), amount: 1000 }],
      trades: [{ t: d('2024-01-01'), ticker: 'AAA', side: 'buy', shares: 100, amount: 1000 }, { t: d('2024-01-03'), ticker: 'AAA', side: 'sell', shares: 100, amount: 1100 }],
      priceOf, from: d('2024-01-01'), to: d('2024-01-03'),
    })
    close(points.at(-1).value, 1100)
    close(points.at(-1).cash, 1100)
  })
  test('a holding without prices keeps its last trade price', () => {
    const { points, unpriced } = rebuildValues({
      flows: [{ t: d('2024-01-01'), amount: 300 }],
      trades: [{ t: d('2024-01-01'), ticker: 'GONE', side: 'buy', shares: 3, amount: 300 }],
      priceOf, from: d('2024-01-01'), to: d('2024-01-05'),
    })
    close(points.at(-1).value, 300)
    assert.deepEqual(unpriced, ['GONE'])
  })
})

test('the real latest value is used for value, gain and money-weighted return', () => {
  const points = [{ t: d('2024-01-01'), value: 1000 }, { t: d('2024-01-02'), value: 1100 }]
  const flows = [{ t: d('2024-01-01'), amount: 1000 }]
  const s = periodStats(points, flows, d('2024-01-01'), d('2024-01-02'), { end: { t: d('2024-01-02'), value: 1120 } })
  close(s.endValue, 1120)
  close(s.gain, 120)
  close(s.twr, 0.1, 1e-9)
})

test('a late dividend in an emptied account is not growth', () => {
  const flows = [{ t: d('2024-01-01'), amount: 1000 }, { t: d('2024-01-03'), amount: -1100 }, { t: d('2024-01-06'), amount: 1000 }]
  const points = [1000, 1100, 0.5, 1, 5, 1005, 1105.5].map((value, i) => ({ t: d('2024-01-01') + i * DAY, value }))
  close(twrSeries(points, flows, d('2024-01-01'), d('2024-01-07')).at(-1).cum, 1.1 * (1 + 0.5 / 1100) * 1.1 - 1, 1e-9)
})

test('periods start on the same day of the month', () => {
  const from = (p, to) => new Date(periodFrom(p, d(to), 0)).toISOString().slice(0, 10)
  assert.deepEqual(['1M', '3M', '6M', '1Y', 'YTD'].map((p) => from(p, '2026-12-27')), ['2026-11-27', '2026-09-27', '2026-06-27', '2025-12-27', '2026-01-01'])
  assert.equal(from('1M', '2026-03-31'), '2026-02-28')
})
