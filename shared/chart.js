// Chart maths: ticks, date windows and stacking. Pure functions. Times are UTC midnights in ms.
import { DAY, isoToT, periodFrom } from './benchmark.js'

export const PERIODS = ['1M', '3M', '6M', '1Y', 'YTD', 'All']

// The days a chart covers. choice: one of PERIODS, or { from, to } as times. Both ends are
// included, and the value at the end of the first day is the starting point.
export function windowOf(choice, { first, last }) {
  if (typeof choice !== 'string') return { from: Math.max(choice.from, first), to: Math.min(choice.to, last) }
  return { from: Math.max(periodFrom(choice, last, first), first), to: last }
}

// What is wrong with two typed dates (YYYY-MM-DD), or null
export function dateProblem(from, to, { first, last }) {
  const [a, b] = [from, to].map((d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? isoToT(d) : NaN))
  if (Number.isNaN(a) || Number.isNaN(b)) return 'Enter both dates'
  if (a >= b) return 'The first date must be before the second'
  if (b <= first || a >= last) return 'There is no data between these dates'
  return null
}

// Round numbers covering min to max: [0, 10000, 20000, ...]
export function niceTicks(min, max, count = 5) {
  if (max === min) return niceTicks(min, min + 1, count)
  const span = max - min
  const raw = span / (count - 1), power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw * 0.999)
  const ticks = []
  for (let k = Math.floor(min / step + 1e-9); ; k++) {
    ticks.push(Number((k * step).toPrecision(12)))
    if (k * step >= max - step * 1e-9) return ticks
  }
}

// Dates for the axis: the first of a month for long periods, otherwise every few days
export function dateTicks(t0, t1, max = 7) {
  const days = Math.round((t1 - t0) / DAY)
  if (days < 75) {
    const step = [1, 2, 7, 14].find((s) => days / s <= max) ?? 14
    return Array.from({ length: Math.floor(days / step) + 1 }, (_, i) => t0 + i * step * DAY)
  }
  const step = [1, 2, 3, 6, 12, 24].find((m) => days / 30.4 / m <= max) ?? 60
  const out = [], d = new Date(t0)
  for (let m = Math.ceil((d.getUTCFullYear() * 12 + d.getUTCMonth()) / step) * step; ; m += step) {
    const t = Date.UTC(Math.floor(m / 12), m % 12, 1)
    if (t > t1) return out
    if (t >= t0) out.push(t)
  }
}

// Index of the item nearest to t in a sorted list of times
export function nearest(times, t) {
  let lo = 0, hi = times.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (times[mid] < t) lo = mid + 1
    else hi = mid
  }
  return lo > 0 && t - times[lo - 1] <= times[lo] - t ? lo - 1 : lo
}

// Every day that any series has a point on
export const allTimes = (series) => [...new Set(series.flatMap((s) => s.points.map((p) => p.t)))].sort((a, b) => a - b)

// Puts series on top of each other, the first at the bottom. A series is 0 before its first
// point; between points it is interpolated; after its last it keeps its value, or is 0 if it
// has `ended`. Returns { times, layers: [{ id, low, high }], totals }.
export function stackSeries(series) {
  const times = allTimes(series)
  let below = times.map(() => 0)
  const layers = series.map((s) => {
    let k = 0
    const high = times.map((t, i) => {
      while (k + 1 < s.points.length && s.points[k + 1].t <= t) k++
      const a = s.points[k], b = s.points[k + 1]
      let v = 0
      if (a && t >= a.t) v = b ? a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t) : t > a.t && s.ended ? 0 : a.v
      return below[i] + v
    })
    const layer = { id: s.id, low: below, high }
    below = high
    return layer
  })
  return { times, layers, totals: below }
}
