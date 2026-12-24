import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { isoToT, tToIso } from '../shared/benchmark.js'
import { dayNumber } from '../shared/snapshots.js'
import { ensureDatabase } from './init-db.mjs'
import { rebuildHistory } from './history.mjs'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'init-db-'))
const file = path.join(dir, 'sub', 'portfolio.db')
ensureDatabase(file)
const db = new DatabaseSync(file)
after(() => { db.close(); fs.rmSync(dir, { recursive: true }) })

test('the three accounts are loaded', () => {
  assert.deepEqual(db.prepare('SELECT id FROM accounts ORDER BY rowid').all().map((a) => a.id), ['isa', 'sipp', 'invest'])
})

test('running it again keeps existing data', () => {
  db.prepare("INSERT INTO accounts VALUES ('mine', 'Added later')").run()
  assert.equal(ensureDatabase(file), false)
  assert.ok(db.prepare("SELECT 1 FROM accounts WHERE id = 'mine'").get())
  db.prepare("DELETE FROM accounts WHERE id = 'mine'").run()
})

for (const account of ['isa', 'sipp', 'invest']) {
  describe(`the ${account} data adds up`, () => {
    const flows = db.prepare('SELECT date, SUM(amount_gbp) AS amount FROM deposits WHERE account = ? GROUP BY date ORDER BY date').all(account)
      .map((r) => ({ t: isoToT(r.date), amount: r.amount }))
    const snapshots = db.prepare('SELECT * FROM portfolio_snapshots WHERE account = ? ORDER BY id').all(account)
      .map((s) => ({ ...s, t: dayNumber(s.date) }))
    const { points, unpriced } = rebuildHistory({ db, account, flows, storedDay: isoToT, from: flows[0].t, to: snapshots.at(-1).t })
    const rebuilt = new Map(points.map((p) => [p.t, p]))

    test('every snapshot matches the trades, cash and prices to the penny', () => {
      assert.deepEqual(unpriced, [])
      for (const s of snapshots) {
        const { value } = rebuilt.get(s.t)
        assert.ok(Math.abs(value - s.total_value_gbp) < 0.011, `${tToIso(s.t)}: ${value} rebuilt, ${s.total_value_gbp} recorded`)
      }
    })
    test('cash never goes below zero', () => {
      for (const p of points) assert.ok(p.cash > -0.01, `${tToIso(p.t)}: ${p.cash}`)
    })
    test('money invested matches the deposits', () => {
      const total = flows.reduce((s, f) => s + f.amount, 0)
      assert.ok(Math.abs(snapshots.at(-1).invested_gbp - total) < 0.01)
    })
  })
}
