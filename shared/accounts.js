// The daily history of each account. Pure functions.
//
// Best first, a day's value is: Trading 212's own, recorded by the sync after the markets
// closed; the closing value worked out from trades, cash and prices (daily-values.mjs); or a
// snapshot from another time of day. Mixing times of day would distort a period that starts
// on such a day. A snapshot is one total for all Trading 212 accounts, so it is only used on
// days when a single one was open.
import { DAY, EMPTY_BELOW_GBP, dayOf } from './benchmark.js'
import { emptiedTimes } from './ledger.js'

export const ACCOUNT_LABELS = { isa: 'ISA', invest: 'Invest', sipp: 'SIPP' }
export const accountLabel = (id) => ACCOUNT_LABELS[id] ?? id

// When an account held anything: [{ from, to }], where to is null while it is open.
// It opens with the first money in, and closes when a withdrawal empties it.
export function openPeriods({ trades, cash }) {
  const deposits = cash.filter((c) => c.external && c.amount > 0).map((c) => c.t).sort((a, b) => a - b)
  const emptied = emptiedTimes({ trades, cash })
  const periods = []
  for (const t of deposits) {
    const last = periods.at(-1)
    if (last && (last.to === null || t <= last.to)) continue
    periods.push({ from: t, to: emptied.find((e) => e > t) ?? null })
  }
  return periods
}

// snapshots: [{ t, value, invested, evening }] (one per day, sorted; evening: recorded by the
// sync after the markets closed); accounts: { id: { trades, cash } }; closes: [{ id, t, value }];
// since: money before this time belongs to an earlier, closed period (see sync.mjs), or null.
// Returns { id: { closed, invested, points: [{ t, value, invested }] } }, from the first snapshot
// until the account closed. invested is the money put in, up to now.
export function splitHistory({ snapshots, accounts, since = null, closes = [] }) {
  const ids = Object.keys(accounts)
  const periods = Object.fromEntries(ids.map((id) => [id, openPeriods(accounts[id])]))
  const netTo = (id, t) => accounts[id].cash
    .filter((c) => c.external && c.t < t + DAY && (since === null || c.t > since))
    .reduce((s, c) => s + c.amount, 0)
  const openOn = (id, t) => periods[id].some((p) => dayOf(p.from) <= t && (p.to === null || t <= dayOf(p.to)))
  const first = snapshots[0]?.t ?? Infinity
  const recorded = new Map(snapshots.map((s) => [s.t, s]))
  const closing = Object.fromEntries(ids.map((id) => [id, new Map(closes.filter((c) => c.id === id).map((c) => [c.t, c.value]))]))
  const days = [...new Set([...recorded.keys(), ...closes.map((c) => c.t)])].filter((t) => t >= first)
  const points = Object.fromEntries(ids.map((id) => [id, new Map()]))

  for (const t of days) {
    const open = ids.filter((id) => openOn(id, t))
    const s = open.length === 1 ? recorded.get(t) : undefined
    for (const id of open) {
      const close = closing[id].get(t)
      if (s && (s.evening || close === undefined)) {
        const others = ids.filter((x) => x !== id).reduce((sum, x) => sum + netTo(x, t), 0)
        points[id].set(t, { t, value: s.value, invested: s.invested - others })
      } else if (close !== undefined) {
        points[id].set(t, { t, value: close, invested: netTo(id, t) })
      }
    }
  }
  // An account starts from the money put in, and ends at nothing
  for (const id of ids) {
    for (const p of periods[id]) {
      const from = dayOf(p.from), to = p.to === null ? null : dayOf(p.to)
      if (from > first) points[id].set(from, { t: from, value: netTo(id, from), invested: netTo(id, from) })
      if (to !== null && to > first) points[id].set(to, { t: to, value: 0, invested: netTo(id, to) })
    }
  }
  return Object.fromEntries(ids.map((id) => [id, {
    closed: periods[id].at(-1)?.to ?? null,
    invested: netTo(id, Infinity),
    points: [...points[id].values()].sort((a, b) => a.t - b.t),
  }]))
}

// Growth of 1 pound from points[0] to each point, whatever was paid in or out on the way
// (time-weighted return): each step's gain, without the money added, over the value before it.
// Dividing the gain by all money paid in would make every new deposit look like a loss.
function growth(points, start = 1) {
  let g = start
  return points.map((p, i) => {
    const a = points[i - 1]
    if (a && a.value >= EMPTY_BELOW_GBP) g *= (p.value - (p.invested - a.invested)) / a.value
    return g
  })
}

// One line of the main chart, from the value at the end of the day `cutoff` to `until`. mode: 'earned' (£), 'pct' (time-weighted return) or 'value'.
// Earnings start at 0 at the start of the period. A holdings file says what its holdings
// have gained, so an account known only from those starts from that gain, not from 0.
export function chartLine(points, { mode, cutoff, until = Infinity, fromGain = false }) {
  const before = points.filter((p) => p.t <= cutoff).at(-1)
  const base = before ?? points[0]
  if (!base || base.t > until) return []
  const shown = points.filter((p) => p.t >= base.t && p.t <= until)
  const keepGain = fromGain && !before
  let values
  if (mode === 'value') values = shown.map((p) => p.value)
  else if (mode === 'earned') values = shown.map((p) => p.value - p.invested - (keepGain ? 0 : base.value - base.invested))
  else values = growth(shown, keepGain && base.invested > 0 ? base.value / base.invested : 1).map((g) => (g - 1) * 100)
  return shown.map((p, i) => ({ t: p.t, v: values[i] }))
}
