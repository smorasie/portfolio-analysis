import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { dayNumber, expectedInvested, makeTemplate, parseCsv, prepareContext, rowsToLoad, validateSnapshotCsv } from './snapshots.js'

// Database: snapshots on 1, 2 and 10 Oct; £2,000 deposited on 5 Oct; today is 20 Oct
const ctx = () => prepareContext({
  snapshots: [
    { date: '01/10/2026', invested_gbp: 12000, total_value_gbp: 17500 },
    { date: '02/10/2026', invested_gbp: 12000, total_value_gbp: 17550 },
    { date: '10/10/2026', invested_gbp: 13000, total_value_gbp: 18600 },
  ],
  deposits: [{ date: '2026-10-05 08:00:00+00:00', amount_gbp: 1000 }],
  today: dayNumber('20/10/2026'),
})
const HEAD = 'date,invested_gbp,total_value_gbp,interest,change'
const check = (...lines) => validateSnapshotCsv([HEAD, ...lines].join('\n'), ctx())
const issues = (result, line) => result.rows.find((r) => r.line === line)?.issues ?? []
const assertIssue = (result, line, level, field, pattern) => {
  const found = issues(result, line).some((i) => i.level === level && i.field === field && pattern.test(i.message))
  assert.ok(found, `expected ${level} on line ${line} ${field} matching ${pattern}, got ${JSON.stringify(issues(result, line))}`)
}

describe('creating a template', () => {
  test('lists only dates without a snapshot, before today, with invested filled in', () => {
    const t = makeTemplate(ctx(), dayNumber('01/10/2026'), dayNumber('25/10/2026'))
    const lines = t.csv.trim().split('\n')
    assert.equal(lines[0], HEAD)
    assert.equal(lines[1], '03/10/2026,12000,,,')
    assert.equal(lines.find((l) => l.startsWith('05/10')), '05/10/2026,13000,,,') // deposit day
    assert.ok(!lines.some((l) => /^(01|02|10)\/10/.test(l)), 'existing dates are left out')
    assert.equal(lines.at(-1), '19/10/2026,13000,,,') // stops before today
    assert.equal(t.count, 19 - 3)
  })
  test('a range that ends before it starts is refused', () => {
    assert.match(makeTemplate(ctx(), dayNumber('20/10/2026'), dayNumber('25/10/2026')).error, /before today/)
  })
  test('expected invested adds deposits since the last snapshot', () => {
    assert.equal(expectedInvested(ctx(), dayNumber('04/10/2026')), 12000)
    assert.equal(expectedInvested(ctx(), dayNumber('06/10/2026')), 13000)
  })
})

describe('a valid file', () => {
  test('loads, calculating interest and change, and skips empty rows', () => {
    const r = check('03/10/2026,12000,17600,,', '04/10/2026,12000,,,', '06/10/2026,13000,18550,5550,0.426923076923077')
    assert.deepEqual(r.fileErrors, [])
    assert.deepEqual(r.summary, { rows: 3, ready: 2, warning: 0, error: 0, skipped: 1 })
    assert.deepEqual(rowsToLoad(r), [
      { date: '03/10/2026', invested_gbp: 12000, total_value_gbp: 17600, interest: 5600, change: 0.466666666666667 },
      { date: '06/10/2026', invested_gbp: 13000, total_value_gbp: 18550, interest: 5550, change: 0.426923076923077 },
    ])
    assertIssue(r, 3, 'info', 'total_value_gbp', /skipped/)
  })
  test('Windows line endings, a byte-order mark, quotes and blank lines are fine', () => {
    const r = validateSnapshotCsv(`\uFEFF${HEAD}\r\n"03/10/2026","12000","17600",,\r\n\r\n`, ctx())
    assert.deepEqual(r.summary, { rows: 1, ready: 1, warning: 0, error: 0, skipped: 0 })
  })
})

describe('file problems', () => {
  test('a wrong header is caught', () => {
    assert.match(validateSnapshotCsv('date,total\n03/10/2026,1', ctx()).fileErrors[0], /first line must be exactly/)
  })
  test('semicolons are caught', () => {
    assert.match(validateSnapshotCsv('date;invested_gbp;total_value_gbp;interest;change', ctx()).fileErrors[0], /uses ";"/)
  })
  test('an empty file is caught', () => assert.match(validateSnapshotCsv('', ctx()).fileErrors[0], /empty/))
})

describe('row errors (block loading)', () => {
  const cases = [
    ['wrong number of columns', '03/10/2026,12000,17600', null, /Expected 5 values/],
    ['missing date', ',12000,17600,,', 'date', /Missing date/],
    ['date in another format', '2026-10-03,12000,17600,,', 'date', /not a real date/],
    ['impossible date', '31/02/2026,12000,17600,,', 'date', /not a real date/],
    ['today', '20/10/2026,13000,18500,,', 'date', /daily sync/],
    ['future date', '21/10/2026,13000,18500,,', 'date', /future/],
    ['date already in the database', '02/10/2026,12000,17550,,', 'date', /already exists/],
    ['£ sign and commas', '03/10/2026,12000,"£17,600",,', 'total_value_gbp', /plain number like 17600/],
    ['text instead of a number', '03/10/2026,12000,abc,,', 'total_value_gbp', /not a number/],
    ['zero total', '03/10/2026,12000,0,,', 'total_value_gbp', /above 0/],
    ['missing invested', '03/10/2026,,17600,,', 'invested_gbp', /Missing invested_gbp/],
    ['interest without a total', '03/10/2026,12000,,5600,', 'total_value_gbp', /interest or change is filled in/],
    ['interest that does not match', '03/10/2026,12000,17600,5500,', 'interest', /should be total - invested = 5600/],
    ['change that does not match', '03/10/2026,12000,17600,5600,0.5', 'change', /should be interest \/ invested = 0.466666666666667/],
  ]
  for (const [name, line, field, pattern] of cases) {
    test(`${name} is caught`, () => {
      const r = check(line)
      assertIssue(r, 2, 'error', field, pattern)
      assert.equal(r.rows[0].status, 'error')
      assert.deepEqual(rowsToLoad(r), [])
    })
  }
  test('a date listed twice is caught on the second line', () => {
    const r = check('03/10/2026,12000,17600,,', '03/10/2026,12000,17650,,')
    assertIssue(r, 3, 'error', 'date', /Same date as line 2/)
    assert.equal(r.rows[0].status, 'ready')
  })
  test('every problem in a row is reported, not just the first', () => {
    const r = check('2026-10-03,abc,"£1,000",,')
    assert.equal(issues(r, 2).filter((i) => i.level === 'error').length, 3)
  })
})

describe('warnings (need confirming)', () => {
  test('a very large move is flagged on that row and its neighbour in the file', () => {
    const r = check('03/10/2026,12000,12600,,', '04/10/2026,12000,17650,,')
    assertIssue(r, 2, 'warning', 'total_value_gbp', /Very unusual move: -28.2% since 02\/10\/2026/)
    assertIssue(r, 3, 'warning', 'total_value_gbp', /Very unusual move: \+40.1% since 03\/10\/2026/)
    assert.equal(r.rows[0].status, 'warning')
    assert.equal(rowsToLoad(r).length, 2, 'warnings do not block loading')
  })
  test('deposits are allowed for when judging a move', () => {
    const r = check('06/10/2026,13000,18575,,') // +£2,000 deposited, market +0.1%
    assert.deepEqual(issues(r, 2), [])
  })
  test('invested that does not match deposits is flagged', () => {
    assertIssue(check('06/10/2026,12000,17575,,'), 2, 'warning', 'invested_gbp', /deposits suggest £13,000/)
  })
})

test('parseCsv keeps line numbers and handles escaped quotes', () => {
  const lines = parseCsv('a,b\n"x ""y""",2')
  assert.deepEqual(lines[1], { line: 2, raw: '"x ""y""",2', cells: ['x "y"', '2'] })
})
