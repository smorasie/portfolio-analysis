import assert from 'node:assert/strict'
import { test } from 'node:test'
import { moneyByPeriod, sortMoney } from './money.js'

const d = (t, account, amount) => ({ t, account, amount })

test('a move between accounts is told apart from bank money', () => {
  const m = sortMoney([d(1, 'invest', 1000), d(9e6, 'isa', 700), d(9e6, 'invest', -700), d(9e6, 'isa', 50), d(2e7, 'isa', 700), d(3e7, 'isa', -200)])
  assert.deepEqual(m.map((x) => [x.account, x.amount, x.other]), [
    ['invest', 1000, null], ['isa', 700, 'invest'], ['invest', -700, 'isa'], ['isa', 50, null], ['isa', 700, null], ['isa', -200, null],
  ])
})

test('two equal moves at the same moment are two pairs, and an account never pairs with itself', () => {
  assert.equal(sortMoney([d(1, 'a', -5), d(1, 'a', -5), d(1, 'b', 5), d(1, 'b', 5)]).filter((x) => x.other).length, 4)
  assert.equal(sortMoney([d(1, 'a', -5), d(1, 'a', 5)]).some((x) => x.other), false)
})

test('each period stands on its own, and closed ones earned what came out above what went in', () => {
  const money = sortMoney([d(1, 'invest', 600), d(5, 'invest', -680), d(10, 'invest', 1700), d(9e6, 'invest', -1900), d(9e6, 'isa', 1900), d(2e7, 'isa', 100)])
  const of = (id, periods) => moneyByPeriod(money.filter((x) => x.account === id), periods)
  const [first, second] = of('invest', [{ from: 1, to: 5 }, { from: 10, to: 9e6 }])
  assert.deepEqual([first.paidIn, first.paidOut, first.movedOut, first.earned, first.since], [600, 680, 0, 80, null])
  assert.deepEqual([second.paidIn, second.paidOut, second.movedOut, second.earned, second.since], [1700, 0, 1900, 200, 5])
  const [isa] = of('isa', [{ from: 9e6, to: null }])
  assert.deepEqual([isa.paidIn, isa.movedIn, isa.net, isa.earned], [100, 1900, 2000, null])
})
