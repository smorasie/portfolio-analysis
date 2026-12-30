import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { averageCosts, lastEmptied } from './ledger.js'

let id = 0
const trade = (side) => (t, shares, amount, account = 'isa', ticker = 'CRVN') => ({ t, id: ++id, side, shares, amount, account, ticker })
const buy = trade('buy'), sell = trade('sell')

describe('average cost of the shares still held', () => {
  test('a sell leaves the average as it was; a later buy moves it', () => {
    assert.equal(averageCosts([buy(1, 10, 100), buy(2, 10, 300), sell(3, 10, 500)]).get('CRVN'), 20)
    assert.equal(averageCosts([buy(1, 10, 100), buy(2, 10, 300), sell(3, 10, 500), buy(4, 10, 400)]).get('CRVN'), 30)
  })
  test('selling everything starts afresh', () => {
    const costs = averageCosts([buy(1, 10, 100), sell(2, 10, 150), buy(3, 1, 50)])
    assert.equal(costs.get('CRVN'), 50)
    assert.equal(averageCosts([buy(1, 10, 100), sell(2, 10, 150)]).has('CRVN'), false)
  })
  test('accounts are separate, and combined for shares held in both', () => {
    assert.equal(averageCosts([buy(1, 10, 100, 'invest'), buy(2, 10, 300), sell(3, 10, 300, 'invest')]).get('CRVN'), 30)
    assert.equal(averageCosts([buy(1, 10, 100, 'invest'), buy(2, 10, 300)]).get('CRVN'), 20)
  })
  test('trades are put in date order first', () => {
    assert.equal(averageCosts([buy(3, 1, 50), sell(2, 10, 150), buy(1, 10, 100)]).get('CRVN'), 50)
  })
})

describe('when the portfolio was last emptied', () => {
  const money = (t, amount) => ({ t, amount, external: true })
  const trades = [buy(2, 10, 100), sell(3, 10, 150)]
  test('a withdrawal of everything counts, a partial one does not', () => {
    assert.equal(lastEmptied({ trades, cash: [money(1, 100), money(4, -150)], before: 10 }), 4)
    assert.equal(lastEmptied({ trades, cash: [money(1, 100), money(4, -100)], before: 10 }), null)
  })
  test('not while shares are held, or after the cut-off', () => {
    assert.equal(lastEmptied({ trades: [buy(2, 10, 100)], cash: [money(1, 150), money(4, -50)], before: 10 }), null)
    assert.equal(lastEmptied({ trades, cash: [money(1, 100), money(4, -150)], before: 4 }), null)
  })
  test('moving all the cash to another account is not emptying it', () => {
    assert.equal(lastEmptied({ trades, cash: [money(1, 100), money(4, -150), money(4, 150)], before: 10 }), null)
    assert.equal(lastEmptied({ trades, cash: [money(1, 100), money(4, 150), money(4, -150)], before: 10 }), null)
  })
})
