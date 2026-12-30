import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chartLine, openPeriods, splitHistory } from './accounts.js'
import { DAY } from './benchmark.js'

const at = (day, hour = 12) => day * DAY + hour * 3600e3
const money = (day, amount, hour) => ({ t: at(day, hour), amount, external: true })
const trade = (day, side, amount) => ({ t: at(day), id: day, side, shares: 10, amount, account: 'x', ticker: 'CRVN' })
// Invest: 1000 in, sold at a profit and moved to the ISA in two steps, on days 10 and 12
const invest = { trades: [trade(2, 'buy', 1000), trade(9, 'sell', 1200)], cash: [money(1, 1000), money(10, -500), money(12, -700)] }
const isa = { trades: [], cash: [money(10, 500), money(12, 700), money(20, 300)] }
const snapshots = [[5, 1100, 1000], [11, 1200, 1000], [15, 1250, 1000], [21, 1600, 1300]].map(([d, value, invested]) => ({ t: d * DAY, value, invested }))
const split = () => splitHistory({ snapshots, accounts: { isa, invest } })

test('an account is open from its first deposit until a withdrawal empties it', () => {
  assert.deepEqual(openPeriods(invest), [{ from: at(1), to: at(12) }])
  assert.deepEqual(openPeriods(isa), [{ from: at(10), to: null }])
  assert.deepEqual(openPeriods({ trades: [], cash: [money(1, 100), money(3, -100), money(5, 50)] }), [{ from: at(1), to: at(3) }, { from: at(5), to: null }])
})

test('a snapshot belongs to the only account open that day; a shared day is left out', () => {
  const { isa: i, invest: v } = split()
  assert.deepEqual(v.points.find((p) => p.t === 5 * DAY), { t: 5 * DAY, value: 1100, invested: 1000 })
  // Invest took 200 of earnings along to the ISA, which counts there as money put in
  assert.deepEqual(i.points.find((p) => p.t === 15 * DAY), { t: 15 * DAY, value: 1250, invested: 1200 })
  for (const x of [i, v]) assert.equal(x.points.some((p) => p.t === 11 * DAY), false)
  assert.deepEqual([v.closed, i.closed, i.invested], [at(12), null, 1500])
})

test('an account starts from the money put in, and its line ends when it closes', () => {
  const { isa: i, invest: v } = split()
  assert.deepEqual(i.points[0], { t: 10 * DAY, value: 500, invested: 500 })
  assert.deepEqual(v.points.at(-1), { t: 12 * DAY, value: 0, invested: -200 })
})

test("a day's value: the evening sync's own, then the close, then any other snapshot", () => {
  const day = (list, d) => list.find((p) => p.t === d * DAY)
  const closes = [['invest', 5, 1111], ['invest', 11, 690], ['isa', 11, 505], ['isa', 15, 1260], ['isa', 16, 1270]].map(([id, d, value]) => ({ id, t: d * DAY, value }))
  const r = splitHistory({ snapshots: snapshots.map((s) => ({ ...s, evening: s.t === 15 * DAY })), accounts: { isa, invest }, closes })
  assert.equal(day(r.invest.points, 5).value, 1111)
  assert.deepEqual([day(r.invest.points, 11), day(r.isa.points, 11)].map((p) => [p.value, p.invested]), [[690, 500], [505, 500]])
  assert.deepEqual([15, 16, 21].map((d) => day(r.isa.points, d).value), [1250, 1270, 1600])
})

test('chart lines start at 0, except a gain that a holdings file already reports', () => {
  const points = [{ t: 1, value: 110, invested: 100 }, { t: 2, value: 130, invested: 100 }]
  const run = (o) => chartLine(points, { mode: 'earned', cutoff: -Infinity, ...o }).map((p) => p.v)
  assert.deepEqual(run({}), [0, 20])
  assert.deepEqual(run({ fromGain: true }), [10, 30])
  assert.deepEqual(run({ fromGain: true, cutoff: 1 }), [0, 20])
  assert.deepEqual(run({ mode: 'value' }), [110, 130])
  assert.deepEqual(chartLine([], { mode: 'value', cutoff: 0 }), [])
})

test('the % line is a return: deposits and withdrawals do not change it', () => {
  const pct = (list, o) => chartLine(list.map(([t, value, invested]) => ({ t, value, invested })), { mode: 'pct', cutoff: -Infinity, ...o }).map((p) => Math.round(p.v * 1e6) / 1e6)
  // +10%, then 1000 is added without any gain, then +10% again
  assert.deepEqual(pct([[1, 1000, 1000], [2, 1100, 1000], [3, 2100, 2000], [4, 2310, 2000]]), [0, 10, 10, 21])
  assert.deepEqual(pct([[1, 1000, 1000], [2, 1100, 1000], [3, 100, 0], [4, 110, 0]]), [0, 10, 10, 21])
  // From the start of a later period
  assert.deepEqual(pct([[1, 1000, 1000], [2, 1100, 1000], [3, 2100, 2000], [4, 2310, 2000]], { cutoff: 3 }), [0, 10])
  // An account emptied and left with pennies has no growth
  assert.deepEqual(pct([[1, 1000, 1000], [2, 1, 1], [3, 5, 1]]), [0, 0, 0])
  // A holdings file starts from the gain it reports
  assert.deepEqual(pct([[1, 900, 1000], [2, 990, 1000]], { fromGain: true }), [-10, -1])
})
