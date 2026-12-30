// Instrument information that each exported position must carry.
// Shared by the browser (src/) and the server (proxy-server.js).

export const INSTRUMENT_FIELDS = ['sector', 'industry', 'region', 'asset_class']
export const FIELD_LABELS = { sector: 'Sector', industry: 'Industry', region: 'Region', asset_class: 'Asset class' }

// Exported files are named YYMMDD-positions.json
export const EXPORT_FILE = /^(\d{2})(\d{2})(\d{2})-positions\.json$/

const isText = (v) => typeof v === 'string' && v.trim() !== ''

export function isComplete(info) {
  return !!info && INSTRUMENT_FIELDS.every((f) => isText(info[f]))
}

// Only the instrument fields, trimmed
export function pickInstrument(info) {
  return Object.fromEntries(INSTRUMENT_FIELDS.map((f) => [f, typeof info?.[f] === 'string' ? info[f].trim() : info?.[f]]))
}

// Template for the tickers that still need information. "name" and "isin"
// are there to help look the instrument up; they are not saved.
export const REFERENCE_FIELDS = ['name', 'isin']
export function templateFor(tickers, details = {}) {
  return JSON.stringify(Object.fromEntries(tickers.map((t) => [t, {
    ...Object.fromEntries(REFERENCE_FIELDS.filter((f) => details[t]?.[f]).map((f) => [f, details[t][f]])),
    ...Object.fromEntries(INSTRUMENT_FIELDS.map((f) => [f, ''])),
  }])), null, 2)
}

// Reads what the user typed. Accepts either
//   { "CRVN": { "sector": "...", ... } }
// or a list like the export itself:
//   [ { "ticker": "CRVN", "sector": "...", ... } ]
// Every ticker in `required` must end up with all fields filled in, and
// tickers that are not held are rejected, to catch typos.
export function parseInstrumentInput(text, { required = [], held = required } = {}) {
  const errors = []
  const instruments = {}
  if (text.trim() === '') {
    if (required.length) errors.push(`Information is needed for: ${required.join(', ')}`)
    return { instruments, errors }
  }

  let data
  try {
    data = JSON.parse(text)
  } catch (e) {
    return { instruments, errors: [`Not valid JSON: ${e.message}`] }
  }

  let entries
  if (Array.isArray(data)) {
    entries = data.map((item, i) => [item?.ticker, item, `item ${i + 1}`])
  } else if (data !== null && typeof data === 'object') {
    entries = Object.entries(data).map(([ticker, info]) => [ticker, info, ticker])
  } else {
    return { instruments, errors: ['Expected an object keyed by ticker, or a list of positions'] }
  }

  const heldSet = new Set(held)
  for (const [ticker, info, label] of entries) {
    if (!isText(ticker)) {
      errors.push(`${label}: missing "ticker"`)
      continue
    }
    if (!heldSet.has(ticker)) {
      errors.push(`${ticker}: not one of your current positions`)
      continue
    }
    if (info === null || typeof info !== 'object' || Array.isArray(info)) {
      errors.push(`${ticker}: expected an object with ${INSTRUMENT_FIELDS.join(', ')}`)
      continue
    }
    for (const f of INSTRUMENT_FIELDS) {
      if (info[f] === undefined) errors.push(`${ticker}: missing "${f}"`)
      else if (!isText(info[f])) errors.push(`${ticker}: "${f}" must be non-empty text`)
    }
    instruments[ticker] = pickInstrument(info)
  }

  const stillMissing = required.filter((t) => !isComplete(instruments[t]) && !errors.some((e) => e.startsWith(`${t}:`)))
  if (stillMissing.length) errors.push(`Information is still needed for: ${stillMissing.join(', ')}`)
  return { instruments, errors }
}

// Checks a whole export before it is saved. Returns error messages.
export const NUMBER_FIELDS = [
  'shares', 'avg_cost_gbp', 'total_spent_gbp', 'market_value_gbp', 'unrealised_gbp',
  'unrealised_pct', 'earned_gbp', 'earned_pct', 'realised_gbp', 'divs_gbp',
]
export function validateExport(positions) {
  if (!Array.isArray(positions) || positions.length === 0) return ['Expected a non-empty list of positions']
  const errors = []
  const seen = new Set()
  positions.forEach((p, i) => {
    const label = isText(p?.ticker) ? p.ticker : `position ${i + 1}`
    if (!isText(p?.ticker)) errors.push(`${label}: missing "ticker"`)
    else if (seen.has(p.ticker)) errors.push(`${label}: listed twice`)
    else seen.add(p.ticker)
    for (const f of INSTRUMENT_FIELDS) if (!isText(p?.[f])) errors.push(`${label}: missing "${f}"`)
    for (const f of NUMBER_FIELDS) {
      if (typeof p?.[f] !== 'number' || !Number.isFinite(p[f])) errors.push(`${label}: "${f}" must be a number`)
    }
  })
  return errors
}
