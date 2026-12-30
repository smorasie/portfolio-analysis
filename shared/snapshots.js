// Historical portfolio snapshots loaded from CSV files in the snapshots/ folder.
// Pure functions: the server passes in what the database holds.
//
// File format (same as the portfolio_snapshots table):
//   date,invested_gbp,total_value_gbp,interest,change
//   06/10/2026,10000,12500,2500,0.25
// interest and change may be left blank; they are then calculated.

export const HEADER = ['date', 'invested_gbp', 'total_value_gbp', 'interest', 'change']
export const DAY = 864e5
export const MAX_TEMPLATE_DAYS = 1100
// A day-to-day move above this (scaled by the square root of the days between
// points) is flagged for the user to confirm
export const DAILY_MOVE_WARNING = 0.04

const round2 = (n) => Math.round(n * 100) / 100
export const calcInterest = (total, invested) => round2(total - invested)
export const calcChange = (interest, invested) => Number((interest / invested).toPrecision(15))

// DD/MM/YYYY -> UTC midnight in ms, or null if it is not a real date
export function dayNumber(text) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(text).trim())
  if (!m) return null
  const [, d, mo, y] = m.map(Number)
  const t = Date.UTC(y, mo - 1, d)
  const back = new Date(t)
  return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d ? t : null
}

export function formatDay(t) {
  const d = new Date(t)
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`
}

// ISO day (YYYY-MM-DD, from an <input type=date>) -> UTC midnight in ms
export function isoDay(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text ?? ''))
  return m ? dayNumber(`${m[3]}/${m[2]}/${m[1]}`) : null
}

// Deposit dates look like "2026-01-02 09:00:00+00:00" or "2024-01-02 09:00:00" (UTC)
function depositDay(date) {
  const iso = String(date).replace(' ', 'T')
  const t = Date.parse(/(Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`)
  return Number.isNaN(t) ? null : Math.floor(t / DAY) * DAY
}

// The database as the checks need it: snapshots sorted by day, deposits by day
export function prepareContext({ snapshots, deposits, today }) {
  const snaps = snapshots
    .map((s) => ({ day: dayNumber(s.date), invested: s.invested_gbp, total: s.total_value_gbp }))
    .filter((s) => s.day !== null)
    .sort((a, b) => a.day - b.day)
  const deps = deposits.map((d) => ({ day: depositDay(d.date), amount: d.amount_gbp })).filter((d) => d.day !== null)
  return { snaps, deps, days: new Set(snaps.map((s) => s.day)), today }
}

// What invested_gbp should be on a day: the last snapshot before it plus deposits since
export function expectedInvested(ctx, day) {
  let base = null
  for (const s of ctx.snaps) if (s.day < day) base = s
  const since = base ? base.day : -Infinity
  const added = ctx.deps.filter((d) => d.day > since && d.day <= day).reduce((sum, d) => sum + d.amount, 0)
  return round2((base?.invested ?? 0) + added)
}

export function makeTemplate(ctx, from, to) {
  if (from === null || to === null) return { error: 'Choose a start and end date' }
  const last = Math.min(to, ctx.today - DAY)
  if (from > last) return { error: 'The range must end before today (today is recorded by the daily sync)' }
  if ((last - from) / DAY + 1 > MAX_TEMPLATE_DAYS) return { error: `Choose at most ${MAX_TEMPLATE_DAYS} days` }
  const lines = [HEADER.join(',')]
  for (let day = from; day <= last; day += DAY) {
    if (!ctx.days.has(day)) lines.push(`${formatDay(day)},${expectedInvested(ctx, day)},,,`)
  }
  return { csv: lines.join('\n') + '\n', count: lines.length - 1 }
}

// Splits CSV text into lines of cells, allowing "quoted" cells
export function parseCsv(text) {
  const out = []
  String(text).replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, i) => {
    const cells = []
    let cell = '', quoted = false
    for (let k = 0; k < raw.length; k++) {
      const ch = raw[k]
      if (quoted) {
        if (ch === '"' && raw[k + 1] === '"') { cell += '"'; k++ }
        else if (ch === '"') quoted = false
        else cell += ch
      } else if (ch === '"') quoted = true
      else if (ch === ',') { cells.push(cell); cell = '' }
      else cell += ch
    }
    cells.push(cell)
    out.push({ line: i + 1, raw, cells: cells.map((c) => c.trim()) })
  })
  return out
}

function parseNumber(text) {
  if (text === '') return { empty: true }
  if (/^-?\d+(\.\d+)?$/.test(text)) return { value: Number(text) }
  if (/[£$€,]/.test(text) && /^-?[£$€]?[\d,]+(\.\d+)?$/.test(text)) {
    return { error: `"${text}" should be a plain number like ${text.replace(/[£$€,]/g, '')} (no £ sign or commas)` }
  }
  return { error: `"${text}" is not a number` }
}

// Checks a CSV file against the database. Returns every issue, per row and cell.
export function validateSnapshotCsv(text, ctx) {
  const lines = parseCsv(text)
  const fileErrors = []
  const headerLine = lines.find((l) => l.raw.trim() !== '')
  if (!headerLine) return { fileErrors: ['The file is empty'], rows: [], summary: summarise([]) }

  const header = headerLine.cells.map((c) => c.toLowerCase())
  if (header.length === 1 && headerLine.raw.includes(';')) {
    fileErrors.push('The file uses ";" between values. Save it as a comma-separated CSV')
  } else if (header.join(',') !== HEADER.join(',')) {
    fileErrors.push(`Line ${headerLine.line}: the first line must be exactly: ${HEADER.join(',')}`)
  }
  if (fileErrors.length) return { fileErrors, rows: [], summary: summarise([]) }

  const seen = new Map()
  const rows = []
  for (const l of lines.filter((x) => x.line > headerLine.line)) {
    if (l.cells.every((c) => c === '')) continue // blank line
    const issues = []
    const err = (field, message) => issues.push({ field, level: 'error', message })
    const warn = (field, message) => issues.push({ field, level: 'warning', message })
    const cells = Object.fromEntries(HEADER.map((h, i) => [h, l.cells[i] ?? '']))
    const row = { line: l.line, cells, issues, values: null, day: null }
    rows.push(row)

    if (l.cells.length !== HEADER.length) {
      err(null, `Expected ${HEADER.length} values separated by commas, found ${l.cells.length}`)
      continue
    }

    // date
    const day = dayNumber(cells.date)
    if (cells.date === '') err('date', 'Missing date')
    else if (day === null) err('date', `"${cells.date}" is not a real date in DD/MM/YYYY format`)
    else if (day >= ctx.today) err('date', day === ctx.today ? "Today's snapshot is recorded by the daily sync" : 'Date is in the future')
    else if (ctx.days.has(day)) err('date', 'A snapshot for this date already exists. Existing snapshots are never changed')
    else if (seen.has(day)) err('date', `Same date as line ${seen.get(day)}`)
    if (day !== null && !seen.has(day)) seen.set(day, l.line)
    row.day = day

    // numbers
    const num = {}
    for (const f of ['invested_gbp', 'total_value_gbp', 'interest', 'change']) {
      const n = parseNumber(cells[f])
      if (n.error) err(f, n.error)
      num[f] = n
    }

    if (num.total_value_gbp.empty) {
      if (!num.interest.empty || !num.change.empty) err('total_value_gbp', 'Missing total_value_gbp, but interest or change is filled in')
      else if (!issues.some((i) => i.level === 'error')) {
        issues.push({ field: 'total_value_gbp', level: 'info', message: 'No total_value_gbp, so this row is skipped' })
        row.skipped = true
      }
      continue
    }
    if (num.invested_gbp.empty) err('invested_gbp', 'Missing invested_gbp')
    else if (num.invested_gbp.value <= 0) err('invested_gbp', 'invested_gbp must be above 0')
    if (num.total_value_gbp.value !== undefined && num.total_value_gbp.value <= 0) err('total_value_gbp', 'total_value_gbp must be above 0')
    if (issues.some((i) => i.level === 'error')) continue

    const invested = num.invested_gbp.value
    const total = num.total_value_gbp.value
    const interest = calcInterest(total, invested)
    const change = calcChange(interest, invested)
    if (!num.interest.empty && Math.abs(num.interest.value - interest) > 0.011) {
      err('interest', `interest should be total - invested = ${interest}`)
    }
    if (!num.change.empty && Math.abs(num.change.value - change) > 1e-6) {
      err('change', `change should be interest / invested = ${change}`)
    }
    if (issues.some((i) => i.level === 'error')) continue
    row.values = { date: formatDay(day), invested_gbp: invested, total_value_gbp: total, interest, change }

    const expected = expectedInvested(ctx, day)
    if (Math.abs(expected - invested) > 0.01) {
      warn('invested_gbp', `Your deposits suggest £${expected.toLocaleString('en-GB')} on this date`)
    }
  }

  // Day-to-day moves, against the database and the other rows in the file
  const series = [
    ...ctx.snaps.map((s) => ({ ...s, row: null })),
    ...rows.filter((r) => r.values).map((r) => ({ day: r.day, invested: r.values.invested_gbp, total: r.values.total_value_gbp, row: r })),
  ].sort((a, b) => a.day - b.day)
  const describe = (p) => `${formatDay(p.day)} (£${p.total.toLocaleString('en-GB')}${p.row ? `, line ${p.row.line}` : ''})`
  for (let i = 1; i < series.length; i++) {
    const a = series[i - 1], b = series[i]
    if (!a.row && !b.row) continue
    const days = Math.max(1, (b.day - a.day) / DAY)
    const growth = (b.total - (b.invested - a.invested)) / a.total - 1
    if (Math.abs(growth) > DAILY_MOVE_WARNING * Math.sqrt(days)) {
      const pct = `${growth > 0 ? '+' : ''}${(growth * 100).toFixed(1)}%`
      const level = Math.abs(growth) > 0.15 ? 'Very unusual' : 'Large'
      if (b.row) b.row.issues.push({ field: 'total_value_gbp', level: 'warning', message: `${level} move: ${pct} since ${describe(a)}, after deposits` })
      if (a.row) a.row.issues.push({ field: 'total_value_gbp', level: 'warning', message: `${level} move: ${pct} to ${describe(b)}, after deposits` })
    }
  }

  for (const r of rows) {
    r.status = r.issues.some((i) => i.level === 'error') ? 'error'
      : r.skipped ? 'skipped'
      : r.issues.some((i) => i.level === 'warning') ? 'warning' : 'ready'
  }
  return { fileErrors, rows, summary: summarise(rows) }
}

function summarise(rows) {
  const count = (s) => rows.filter((r) => r.status === s).length
  return { rows: rows.length, ready: count('ready'), warning: count('warning'), error: count('error'), skipped: count('skipped') }
}

// Rows that will be written: no errors, not skipped
export const rowsToLoad = (result) => result.rows.filter((r) => r.status === 'ready' || r.status === 'warning').map((r) => r.values)

// Files are picked by name from the snapshots folder only
export const SNAPSHOT_FILE = /^[A-Za-z0-9][A-Za-z0-9 ._-]*\.csv$/
