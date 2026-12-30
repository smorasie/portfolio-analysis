import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DAY, isoToT as d, tToIso } from './benchmark.js'
import { dateProblem, dateTicks, nearest, niceTicks, stackSeries, windowOf } from './chart.js'

const range = { first: d('2024-06-21'), last: d('2026-12-27') }

test('a window is a preset or two exact dates, kept within the data', () => {
  const iso = (c) => Object.values(windowOf(c, range)).map(tToIso)
  assert.deepEqual(iso('1M'), ['2026-11-27', '2026-12-27'])
  assert.deepEqual(iso('All'), ['2024-06-21', '2026-12-27'])
  assert.deepEqual(iso({ from: d('2025-01-01'), to: d('2025-12-31') }), ['2025-01-01', '2025-12-31'])
  assert.deepEqual(iso({ from: d('2020-01-01'), to: d('2030-01-01') }), ['2024-06-21', '2026-12-27'])
})

test('impossible dates are explained', () => {
  assert.equal(dateProblem('2025-01-01', '2025-12-31', range), null)
  assert.match(dateProblem('2025-12-31', '2025-01-01', range), /before/)
  assert.match(dateProblem('', '2025-01-01', range), /both/)
  assert.match(dateProblem('2020-01-01', '2021-01-01', range), /no data/)
})

test('axis ticks are round numbers that cover the data', () => {
  assert.deepEqual(niceTicks(0, 37164), [0, 10000, 20000, 30000, 40000])
  assert.deepEqual(niceTicks(-1800, 7400), [-2500, 0, 2500, 5000, 7500])
  assert.deepEqual(niceTicks(0, 0), [0, 0.25, 0.5, 0.75, 1])
})

test('date ticks fall on the first of a month, or every few days', () => {
  assert.deepEqual(dateTicks(d('2025-01-01'), d('2025-12-31')).map(tToIso), ['2025-01-01', '2025-03-01', '2025-05-01', '2025-07-01', '2025-09-01', '2025-11-01'])
  assert.deepEqual(dateTicks(d('2026-11-27'), d('2026-12-27')).map(tToIso), ['2026-11-27', '2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25'])
})

test('the nearest day is found', () => {
  assert.deepEqual([0, 14, 16, 99].map((t) => nearest([10, 20, 30], t)), [0, 0, 1, 2])
})

test('stacked series add up, start when they start and end when they end', () => {
  const p = (...list) => list.map(([t, v]) => ({ t: t * DAY, v }))
  const { times, layers, totals } = stackSeries([
    { id: 'isa', points: p([3, 50], [4, 60], [6, 80]) },
    { id: 'sipp', points: p([5, 10]) },
    { id: 'invest', ended: true, points: p([1, 100], [2, 110], [3, 40]) },
  ])
  assert.deepEqual(times.map((t) => t / DAY), [1, 2, 3, 4, 5, 6])
  assert.deepEqual(totals, [100, 110, 90, 60, 80, 90])
  assert.deepEqual(layers[1].low, layers[0].high)
  assert.deepEqual(layers[1].high.map((v, i) => v - layers[1].low[i]), [0, 0, 0, 0, 10, 10])
})
