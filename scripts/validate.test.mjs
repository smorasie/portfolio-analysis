import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { validatePage, validateResponses, validateRows } from './validate.mjs'
import { responses } from './fixtures.mjs'

// Applies a change to a fresh copy of the valid responses and validates it
const errorsAfter = (change) => {
  const r = responses()
  change(r)
  return validateResponses(r)
}
const assertError = (errors, pattern) =>
  assert.ok(errors.some((e) => pattern.test(e)), `expected an error matching ${pattern}, got:\n${errors.join('\n')}`)

test('valid data passes, including cancelled orders without a fill', () => {
  assert.deepEqual(validateResponses(responses()), [])
})

describe('1. required fields', () => {
  const cases = [
    ['order ticker', (r) => delete r.orders[0].order.ticker, /orders\[0\].*missing required field "order.ticker"/],
    ['order side', (r) => delete r.orders[0].order.side, /missing required field "order.side"/],
    ['order instrument', (r) => delete r.orders[0].order.instrument, /missing required field "order.instrument.currency"/],
    ['fill date', (r) => delete r.orders[0].fill.filledAt, /missing required field "fill.filledAt"/],
    ['fill price', (r) => delete r.orders[0].fill.price, /missing required field "fill.price"/],
    ['fill wallet impact', (r) => delete r.orders[0].fill.walletImpact, /missing required field "fill.walletImpact.netValue"/],
    ['dividend reference', (r) => delete r.dividends[0].reference, /dividends\[0\].*missing required field "reference"/],
    ['dividend amount', (r) => delete r.dividends[0].amount, /missing required field "amount"/],
    ['dividend date', (r) => delete r.dividends[0].paidOn, /missing required field "paidOn"/],
    ['deposit date', (r) => delete r.movements[0].dateTime, /transactions\[0\].*missing required field "dateTime"/],
    ['deposit amount', (r) => { r.movements[0].amount = null }, /missing required field "amount"/],
    ['cash total', (r) => delete r.account.total, /account cash: missing required field "total"/],
    ['position quantity', (r) => delete r.live[0].quantity, /positions\[0\].*missing required field "quantity"/],
  ]
  for (const [name, change, pattern] of cases) {
    test(`missing ${name} is caught`, () => assertError(errorsAfter(change), pattern))
  }

  test('realised profit is optional (buys do not have it)', () => {
    assert.equal(responses().orders[0].fill.walletImpact.realisedProfitLoss, undefined)
    assert.deepEqual(validateResponses(responses()), [])
  })

  test('a history page without "items" is caught', () => {
    assertError(validatePage('orders', { nextPagePath: null }), /missing required field "items"/)
    assert.deepEqual(validatePage('orders', { items: [], nextPagePath: null }), [])
  })

  test('a response that is not a list is caught', () => {
    assertError(errorsAfter((r) => { r.dividends = { error: 'oops' } }), /dividends: expected a list/)
  })
})

describe('2. correct format', () => {
  const cases = [
    ['amount sent as text', (r) => { r.dividends[0].amount = '1.25' }, /"amount" should be a number, got "1.25"/],
    ['price of zero', (r) => { r.orders[0].fill.price = 0 }, /"fill.price" should be a number above 0/],
    ['negative fx rate', (r) => { r.orders[0].fill.walletImpact.fxRate = -1 }, /"fill.walletImpact.fxRate" should be a number above 0/],
    ['zero quantity', (r) => { r.orders[0].fill.quantity = 0 }, /"fill.quantity" should be a non-zero number/],
    ['NaN cash total', (r) => { r.account.total = NaN }, /"total" should be a number/],
    ['unparseable date', (r) => { r.orders[0].fill.filledAt = 'yesterday' }, /"fill.filledAt" should be an ISO date-time/],
    ['date without time zone', (r) => { r.dividends[0].paidOn = '2026-12-03T14:00:00' }, /"paidOn" should be an ISO date-time/],
    ['impossible date', (r) => { r.movements[0].dateTime = '2026-13-45T25:00:00Z' }, /"dateTime" should be an ISO date-time/],
    ['unknown order side', (r) => { r.orders[0].order.side = 'HOLD' }, /"order.side" should be one of BUY, SELL/],
    ['unknown order type', (r) => { r.orders[0].order.type = 'TRAILING' }, /"order.type" should be one of/],
    ['bad currency code', (r) => { r.orders[0].order.instrument.currency = 'pounds' }, /should be a 3-letter currency code/],
    ['trade not settled in GBP', (r) => { r.orders[0].fill.walletImpact.currency = 'USD' }, /"fill.walletImpact.currency" should be GBP/],
    ['dividend not in GBP', (r) => { r.dividends[0].currency = 'EUR' }, /"currency" should be GBP/],
    ['ticker with spaces', (r) => { r.orders[0].order.ticker = 'VWRP EQ' }, /"order.ticker" should be a ticker/],
    ['empty reference', (r) => { r.movements[0].reference = '  ' }, /"reference" should be an id/],
    ['instrument name that is not text', (r) => { r.orders[0].order.instrument.name = 42 }, /"order.instrument.name" should be text/],
  ]
  for (const [name, change, pattern] of cases) {
    test(`${name} is caught`, () => assertError(errorsAfter(change), pattern))
  }

  test('errors name the item, so they can be found', () => {
    assertError(errorsAfter((r) => { r.orders[1].fill.price = -5 }), /^orders\[1\] \(order 1002\)/)
  })
})

describe('rows about to be inserted', () => {
  const plan = () => ({
    transactions: [{ id: '1', row: {
      date: '2026-12-01 09:00:05+00:00', type: 'Market buy', ticker: 'VWRP', account: 'isa', shares: 2,
      price_native: 140, currency: 'GBP', exchange_rate: 1, total_gbp: 280, result_gbp: null,
    } }],
    dividends: [{ id: 'd', row: { date: '2026-12-03 14:00:00+00:00', ticker: 'VWRP', amount_gbp: 1.25, withholding_tax_gbp: null, account: 'isa' } }],
    deposits: [{ id: 'p', row: { date: '2026-11-30 08:00:00+00:00', amount_gbp: 500, account: 'isa' } }],
  })
  const snapshot = () => ({ date: '07/12/2026', invested_gbp: 500, total_value_gbp: 600, interest: 100, change: 0.2 })

  test('valid rows pass', () => assert.deepEqual(validateRows(plan(), snapshot()), []))

  test('a row date in the wrong format is caught', () => {
    const p = plan()
    p.transactions[0].row.date = '2026-12-01T09:00:05Z'
    assertError(validateRows(p, snapshot()), /new transactions row \(1\): "date" should be like 2026-01-02/)
  })

  test('a snapshot date in the wrong format is caught', () => {
    assertError(validateRows(plan(), { ...snapshot(), date: '2026-12-07' }), /snapshot row: "date" should be like 07\/12\/2026/)
  })

  test('a missing column is caught', () => {
    const p = plan()
    delete p.deposits[0].row.amount_gbp
    assertError(validateRows(p, snapshot()), /new deposits row \(p\): missing required field "amount_gbp"/)
  })
})
