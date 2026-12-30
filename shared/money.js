// Sorts money in and out into what came from or went to your bank, and what only moved
// between your own accounts. Pure functions.

// Trading 212 records a move as a withdrawal in one account and a deposit of the same amount
// in the other, at the same moment
const SAME_MOMENT_MS = 60_000

// deposits: [{ t, account, amount }] (money out < 0). Adds `other`: the account a move came
// from or went to, or null for your bank.
export function sortMoney(deposits) {
  const list = [...deposits].sort((a, b) => a.t - b.t).map((d) => ({ ...d, other: null }))
  for (const out of list.filter((d) => d.amount < 0)) {
    const into = list.find((d) => d.amount > 0 && d.other === null && d.account !== out.account &&
      Math.abs(d.t - out.t) <= SAME_MOMENT_MS && Math.abs(d.amount + out.amount) < 0.005)
    if (into) {
      into.other = out.account
      out.other = into.account
    }
  }
  return list
}

// One account's money, split at each time it was emptied (periods: see openPeriods), newest
// last: [{ from, to, since, paidIn, paidOut, movedIn, movedOut, net, earned }]. paid: your bank;
// moved: your other accounts; since: the end of the period before, so late dividends count in
// the next one. A closed period earned what came out above what went in; an open one's
// earnings need its value now, so earned is null.
export function moneyByPeriod(money, periods) {
  return periods.map((p, i) => {
    const since = i ? periods[i - 1].to : -Infinity
    const own = money.filter((d) => d.t > since && d.t <= (p.to ?? Infinity))
    const sum = (test) => Math.abs(own.filter(test).reduce((s, d) => s + d.amount, 0))
    const x = {
      paidIn: sum((d) => !d.other && d.amount > 0), paidOut: sum((d) => !d.other && d.amount < 0),
      movedIn: sum((d) => d.other && d.amount > 0), movedOut: sum((d) => d.other && d.amount < 0),
    }
    const net = x.paidIn + x.movedIn - x.paidOut - x.movedOut
    return { from: p.from, to: p.to, since: i ? since : null, ...x, net, earned: p.to === null ? null : -net }
  })
}
