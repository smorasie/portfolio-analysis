import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { EXPORT_FILE, isComplete, parseInstrumentInput, templateFor, validateExport } from './instruments.js'

const full = { sector: 'Industrials', industry: 'Aerospace & Defense', region: 'US', asset_class: 'Equity' }
const held = ['GWET', 'CRVN', 'LUMT']
const parse = (value, required = ['CRVN']) =>
  parseInstrumentInput(typeof value === 'string' ? value : JSON.stringify(value), { required, held })
const assertError = (errors, pattern) =>
  assert.ok(errors.some((e) => pattern.test(e)), `expected an error matching ${pattern}, got:\n${errors.join('\n')}`)

describe('instrument information typed in the pop-up', () => {
  test('an object keyed by ticker is accepted', () => {
    const { instruments, errors } = parse({ CRVN: full })
    assert.deepEqual(errors, [])
    assert.deepEqual(instruments.CRVN, full)
  })

  test('a list like an earlier positions file is accepted, extra fields ignored', () => {
    const { instruments, errors } = parse([{ ticker: 'CRVN', ...full, shares: 3, market_value_gbp: 99 }])
    assert.deepEqual(errors, [])
    assert.deepEqual(instruments.CRVN, full)
  })

  test('values are trimmed', () => {
    assert.equal(parse({ CRVN: { ...full, region: '  US ' } }).instruments.CRVN.region, 'US')
  })

  test('the template includes the full name and ISIN, which are not saved', () => {
    const details = { CRVN: { name: 'Corvane Semiconductors', isin: 'ZZ0000043594' } }
    const template = JSON.parse(templateFor(['CRVN', 'LUMT'], details))
    assert.deepEqual(template.CRVN, { name: 'Corvane Semiconductors', isin: 'ZZ0000043594', sector: '', industry: '', region: '', asset_class: '' })
    assert.deepEqual(Object.keys(template.LUMT), ['sector', 'industry', 'region', 'asset_class'])
    template.CRVN = { ...template.CRVN, ...full }
    delete template.LUMT
    const { instruments, errors } = parse(template, ['CRVN'])
    assert.deepEqual(errors, [])
    assert.deepEqual(instruments.CRVN, full)
  })

  test('the template lists every missing ticker with empty fields, and is not yet valid', () => {
    const template = templateFor(['CRVN', 'LUMT'])
    assert.deepEqual(Object.keys(JSON.parse(template)), ['CRVN', 'LUMT'])
    const { errors } = parse(template, ['CRVN', 'LUMT'])
    assertError(errors, /CRVN: "sector" must be non-empty text/)
    assertError(errors, /LUMT: "asset_class" must be non-empty text/)
  })

  describe('required fields', () => {
    for (const field of ['sector', 'industry', 'region', 'asset_class']) {
      test(`missing "${field}" is caught`, () => {
        const info = { ...full }
        delete info[field]
        assertError(parse({ CRVN: info }).errors, new RegExp(`CRVN: missing "${field}"`))
      })
    }
    test('a required ticker left out is caught', () => {
      assertError(parse({ LUMT: full }, ['CRVN', 'LUMT']).errors, /still needed for: CRVN/)
    })
    test('empty input when information is needed is caught', () => {
      assertError(parse('', ['CRVN']).errors, /needed for: CRVN/)
    })
    test('empty input when nothing is needed is fine', () => {
      assert.deepEqual(parse('', []).errors, [])
    })
    test('a list item without a ticker is caught', () => {
      assertError(parse([full]).errors, /item 1: missing "ticker"/)
    })
  })

  describe('correct format', () => {
    test('invalid JSON is caught', () => assertError(parse('{ "CRVN": { sector: x } }').errors, /Not valid JSON/))
    test('a number instead of text is caught', () => {
      assertError(parse({ CRVN: { ...full, region: 1 } }).errors, /CRVN: "region" must be non-empty text/)
    })
    test('blank text is caught', () => {
      assertError(parse({ CRVN: { ...full, sector: '   ' } }).errors, /CRVN: "sector" must be non-empty text/)
    })
    test('a ticker that is not held is caught (typo)', () => {
      assertError(parse({ CRVN: full, RKBL: full }).errors, /RKBL: not one of your current positions/)
    })
    test('a value that is not an object is caught', () => {
      assertError(parse({ CRVN: 'Industrials' }).errors, /CRVN: expected an object/)
    })
    test('a bare string or number is caught', () => {
      assertError(parse('"hello"').errors, /Expected an object keyed by ticker/)
    })
  })
})

describe('the export file', () => {
  const position = (ticker = 'CRVN') => ({
    ticker, ...full, shares: 3, avg_cost_gbp: 10, total_spent_gbp: 30, market_value_gbp: 36, unrealised_gbp: 6,
    unrealised_pct: 20, earned_gbp: 6, earned_pct: 20, realised_gbp: 0, divs_gbp: 0,
  })

  test('a complete export passes', () => assert.deepEqual(validateExport([position(), position('LUMT')]), []))
  test('an empty export is caught', () => assertError(validateExport([]), /non-empty list/))
  test('missing instrument information is caught', () => {
    const p = position()
    delete p.industry
    assertError(validateExport([p]), /CRVN: missing "industry"/)
  })
  test('a non-number value is caught', () => {
    assertError(validateExport([{ ...position(), market_value_gbp: null }]), /CRVN: "market_value_gbp" must be a number/)
  })
  test('a ticker listed twice is caught', () => assertError(validateExport([position(), position()]), /CRVN: listed twice/))

  test('file names are YYMMDD-positions.json', () => {
    assert.ok(EXPORT_FILE.test('261207-positions.json'))
    for (const bad of ['positions.json', '2026-12-07-positions.json', 'positions_2026-12-07.json', '261207-positions.json.tmp']) {
      assert.ok(!EXPORT_FILE.test(bad), bad)
    }
  })

  test('isComplete needs every field', () => {
    assert.ok(isComplete(full))
    assert.ok(!isComplete({ ...full, region: '' }))
    assert.ok(!isComplete(null))
  })
})
