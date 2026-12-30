# Benchmark

Would you have done better by putting the same money into one fund or share? This tab replays your deposits into it, and
compares the result with yours.

To open it, choose **All accounts** at the top, then the **Benchmark** tab. It covers all your Trading 212 accounts together.
Accounts from a file, such as a SIPP, aren't included, because the app doesn't know their deposits and trades.

> **Check first:** in two cases, the benchmark's figures are wrong. See [When the result is wrong](#when-the-result-is-wrong).

## Make a comparison

1. **Choose what to compare with**, from the list or with the search. Vanguard FTSE All-World (VWRP) is chosen at first.
2. **Choose how to replay your money**: Invest each deposit, or Copy my trades.
3. **Choose the period** above the chart. It applies to the table too.

The first time, it can take a few seconds to get the prices.

### What to compare with

| Choice | What's in it |
|---|---|
| **Popular benchmarks** | Well-known funds that you haven't held |
| **Instruments you've held** | Everything you have or had at Trading 212 |
| **Search** | Any Trading 212 share or ETF, by name, ticker or ISIN |

The same fund is often listed several times, in different currencies. One in GBP or GBX is the simplest choice.

### How to replay your money

| Option | What the benchmark does |
|---|---|
| **Invest each deposit** | Every deposit buys it on the day it arrived, and every withdrawal sells it. It answers: what if I'd put everything into this, and left it alone? |
| **Copy my trades** | Deposits wait as cash. When you bought something, it buys for the same amount. When you sold, it sells for the same amount. It answers: did I choose the right things, given when I bought and sold? |

## Read the result

The sentence at the top says who is ahead in pounds, and whether your investments did better too. The two can disagree: you can be
ahead in pounds because of when you added money, although your choices did worse.

| Line | What it is |
|---|---|
| **Value now** | Value at the end of the period. For a past period, that's its last day, not today |
| **Money in** | Deposits minus withdrawals in the period. Always the same for both |
| **Gain** | What was earned in the period, in pounds |
| **Time-weighted return** | How well the investments did, whatever you paid in and when. For a year or longer, also per year |
| **Money-weighted return** | How well **your money** did, including when you added it. Per year, and over the period |

### Which return to look at

| Your question | Look at |
|---|---|
| **Did I pick well?** | Time-weighted return. Fund managers are measured this way too |
| **How did I do overall?** | Gain, and money-weighted return |
| **How was the last month?** | "Over the period", not "per year". Per year assumes that the rest of the year goes the same way: a month of 4.7% becomes more than 70% |

### The chart

| View | What it shows |
|---|---|
| **Earnings** | What each had earned, in pounds. Shown first |
| **Value** | What each was worth, with the money put in as a dotted line |
| **Return %** | Time-weighted return |

It works like the [Overview chart](overview.md#reading-it).

### Why it differs from the Overview

- **All** starts with your very first deposit here, including a time before an account was emptied. The
  [Overview](overview.md#the-figures-at-the-top) leaves that time out.
- **Accounts from a file** are in the Overview, but not here.
- **Prices** here are closing prices, not live.

## When the result is wrong

In these two cases, only the benchmark is wrong. Your own figures are right.

| Case | What happens, and what to do |
|---|---|
| **You withdrew more than the benchmark would have been worth**, for example when you emptied an account | The benchmark looks **better** than it was. Choose a period that starts after that withdrawal |
| **You use Copy my trades, and sold and bought on the same day** | Part of the benchmark can be left in cash, and it usually looks **worse** than it was. Use Invest each deposit |


## How it's worked out

| Part | How |
|---|---|
| **Your line** | Calculated for each day from your deposits, withdrawals, trades, dividends and interest, and that day's closing prices. Stock splits are taken into account |
| **Value now and Gain** | From the recorded value if it's from the last day of the period, and otherwise from your line |
| **The benchmark** | The same deposits on the same days, at the closing price. On weekends and holidays, it's the last close before |
| **Prices** | Daily closing prices from Yahoo Finance, changed to pounds at that day's exchange rate. For the benchmark, dividends are reinvested |

**Good to know:**

- **The comparison slightly favours the benchmark.** It pays no fees, stamp duty or tax on dividends, and you did.
- **Yahoo Finance gets only symbols and ISINs**, never amounts. Trading 212's list of instruments is read with your API key, at most
  once a week.
- **Prices are kept** in `data/prices.db`, and read again after 6 hours.

## If something looks wrong

| Message | What it means, and what to do |
|---|---|
| `No market prices for …, so it is valued at the last trade price` | Something you held has no prices, often because it's no longer listed. Your line is slightly less exact while you held it |
| `Your rebuilt value on … differs from your recorded value … by more than 3%` | Deposits or trades are probably missing. Run `npm run sync` and read what it lists |
| `… has prices only from …` | The benchmark is newer than your first deposit. Until then, its money waits as cash. Choose a later period |
| `… of your trades were before …` | The same, for Copy my trades: those trades are left out |
| `… of your buys were bigger than the cash the benchmark had` | Copy my trades can't copy them in full. A few are normal |
| `… of your sells were bigger than the benchmark holding` | The same, for sales |
| `Prices for … could not be refreshed` | Yahoo Finance couldn't be reached, so saved prices are used. There can be a long list, and the tab can take half a minute to open. Try later |
| `No price history found for …` | Choose another benchmark. If it's a well-known one, see below |
| `Prices in CAD can't be converted to GBP yet` | Choose a listing of the same company in another currency |
| `There are no deposits to replay yet` | Wait for the first sync |
| `Only your own instruments can be picked for now` | Trading 212's list couldn't be read. Try again in a minute |

### "No price history found" for a well-known share

If Yahoo Finance was busy the first time, the app remembers the failure for a week. To try again at once, stop the app, and run
this in the project folder:

```sh
node -e "require('better-sqlite3')('data/prices.db').exec('DELETE FROM symbols WHERE symbol IS NULL')"
```

It only removes remembered failures.
