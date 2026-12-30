# Deposits, Dividends and Transactions

What happened in your accounts: the money you put in and took out, the dividends you were paid, and every trade.

To open them, choose an account or **All accounts** at the top, then the **Deposits**, **Dividends** or **Transactions** tab.
They're for Trading 212 accounts. [Accounts from a file](accounts.md#what-these-accounts-dont-have) don't have them.

New activity is added by the [daily sync](daily-sync.md). To see it at once, run `npm run sync:apply` and refresh
the page.

## Deposits

### Where the money came from

There is one line for each time an account was in use. If you emptied an account and used it again later, it has two.

| Column | What it is |
|---|---|
| **In use** | From the first money in, until a withdrawal emptied it, or "now" |
| **From your bank** | New money you paid in |
| **Moved in**, **Moved out** | Money from and to your other Trading 212 accounts. It isn't new money |
| **Back to your bank** | Money you withdrew |
| **Earned** | What the account made in that time: its value now, plus what went out, minus what came in |

For example, you pay £1,000 into Invest. It grows to £1,200, and you move all of it to your ISA, where it grows to £1,300:

| Account | From your bank | Moved in | Moved out | Earned |
|---|---|---|---|---|
| **ISA** | — | £1,200 | — | £100 |
| **Invest** | £1,000 | — | £1,200 | £200 |

You put in £1,000 of your own money, and earned £300 in all.

### Every payment

All money in and out, with the newest first. Money out has a minus sign. Under All accounts, a move between two accounts is one line,
such as "Moved from Invest to ISA".

**Good to know:**

- **How a move is recognised:** a withdrawal from one account, and a deposit of the same amount in the other within a minute. Anything
  else counts as money to or from your bank.
- **Both accounts have to be in this installation.** If only the ISA is, money moved from Invest is shown as paid in from your bank.
- **A transfer from another provider** is also shown as paid in from your bank.

## Dividends

Amounts are what you received, after any tax that was withheld.

| Part | What it shows |
|---|---|
| **Dividends over time** | A running total for the period you choose. It works like the [Overview chart](overview.md#the-chart). Point at a day to see who paid |
| **Dividends by instrument** | Who paid the most in the last 12 months. Click a name to see its share |
| **Monthly dividends** | What you received in each of the last 12 calendar months, and the total so far. Months without dividends are left out |

**Good to know:**

- **The total can be higher than the Dividends figure at the top of the page.** This tab includes a time before an account was emptied, and
  the [figure at the top](overview.md#the-figures-at-the-top) doesn't.
- **Funds marked (Acc) don't pay dividends.** They reinvest them, so the price goes up instead.
- **A dividend adjustment has no name in the chart**, because Trading 212 doesn't link it to one company.
- **Interest on cash isn't a dividend.** Only its total is shown, at the top of the page.

## Transactions

Every purchase and sale, with the newest first. To see only one type, such as "Market sell", click it above the list.

| Column | What it is |
|---|---|
| **Type** | The kind of order: market, limit or stop, and buy or sell |
| **Shares** | How many you bought or sold |
| **Total (£)** | What you paid or received, including fees |
| **Result (£)** | For a sale, the profit or loss that Trading 212 calculated. A purchase has none |

Deposits, dividends and interest aren't in this list.

### Find an older trade

The list shows **only the newest 300**. To see older ones, choose one account at the top, or click a type. If that isn't enough, run this
in the project folder, with the ticker you're looking for instead of `CRVN`:

```sh
node -e "console.table(require('better-sqlite3')('data/mydb.db', { readonly: true }).prepare('SELECT date, type, account, shares, total_gbp, result_gbp FROM transactions WHERE ticker = ? ORDER BY date').all('CRVN'))"
```

It lists all your trades in it, and changes nothing. The ticker is the small text under the name in the list.

## If something looks wrong

| What you see | Why, and what to do |
|---|---|
| **A new trade, deposit or dividend is missing** | It comes with the next sync. To get it now, run `npm run sync:apply` |
| **It's still missing after a sync** | Run `npm run sync`, which writes nothing, and read what it lists. Some orders aren't imported |
| **An old trade is missing** | Only the newest 300 are shown. See [Find an older trade](#find-an-older-trade) |
| **A move between accounts is shown as bank money** | The amounts or times differ, or the other account isn't in this installation |
| **The date differs by a day** | For something around midnight in summer, Deposits and Dividends use UTC, and Transactions uses your computer's time |
| **There's no interest** | The sync doesn't import it |
