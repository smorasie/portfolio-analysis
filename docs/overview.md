# Overview

The first page you see: what your accounts are worth, what they've earned, and what they hold.

To open it, choose an account or **All accounts** at the top. It's the first tab. To add an account, see
[Accounts](accounts.md).

## The figures at the top

They depend on what you've chosen: all accounts, or one.

### All accounts

| Figure | What it is |
|---|---|
| **Portfolio value** | All holdings, plus cash |
| **Your money in** | What came from your bank, minus what went back. Accounts from a file count at cost |
| **Total earned** | What all accounts have made, also as a share of your money in |
| **Dividends** | Dividends received |
| **Cash interest** | Interest received on cash. Shown only if there is any |
| **Realised P&L** | Profit or loss on what you've sold |

### One Trading 212 account

| Figure | What it is |
|---|---|
| **Account value** | Holdings plus cash. Not shown for a closed account |
| **Paid in from bank**, **Back to bank** | Money from and to your bank |
| **Moved in**, **Moved out** | Money from and to your other Trading 212 accounts |
| **Total earned** | Value now, plus money taken out, minus money put in |
| **Dividends**, **Cash interest**, **Realised P&L** | As under All accounts, for this account |

### An account from a file

| Figure | What it is |
|---|---|
| **Account value** | Holdings plus cash, on the day of the last file |
| **Cost** | What the holdings cost, plus cash |
| **Gain on holdings** | Value minus cost, for what it holds now |

**Good to know:**

- **Total earned is more than the figures after it.** It also includes the gain or loss on what you still hold.
- **Moves between your own accounts aren't new money**, so they cancel out under All accounts.
- **If an account was emptied and used again**, the figures cover only the latest time. A line that starts with "Not counted
  above" gives the dates and the result of the earlier time. See also [Deposits](activity.md#deposits).

### How current the values are

The badge at the top right tells you. Prices are read when the page opens. Press **Refresh** to read them again.

| Badge | What it means |
|---|---|
| **Live** | Current prices from Trading 212. With several accounts, it names the one that's live |
| **Live prices unavailable** | Trading 212 didn't give prices. The last saved values are used, and a message says from when |
| **From your file** | The account is from a holdings file, and has the values of that day |
| **Closed** | The account is closed |

## The account cards

Under All accounts, each account has a card with its value, its share of the total, what it has earned, and how current the
value is. Click a card to open the account.

An account's address can be bookmarked, such as `http://localhost:9001/#isa`.

## The chart

Choose a view and a period above it. They stay when you switch accounts, and go back to normal when you refresh the page.

| View | What it shows |
|---|---|
| **Value** | What it was worth at the end of each day. All accounts are stacked, so the top edge is the total |
| **Earnings** | Pounds earned since the start of the period, without money paid in or out |
| **Return %** | How well the investments did, whatever you paid in or took out |

The period can be one of the buttons, or two dates that you type:

| Period | What it covers |
|---|---|
| **1M**, **3M**, **6M**, **1Y** | From the same day of the month, at the close. 1M from 27 December starts from the close on 27 November |
| **YTD** | This year |
| **All** | Everything, from [where the chart starts](#where-the-chart-starts) |
| **Two dates** | Exactly those days. The value at the end of the first day is the starting point |

### Reading it

| You want to | Do this |
|---|---|
| **See one day's details** | Point at the chart, or touch it. With the keyboard, select it and use the left and right arrows |
| **Hide an account** | Click its name above the chart. Click again to show it |

What the lines tell you:

| You see | It means |
|---|---|
| **Green and red** | Above and below zero, for one account's Earnings and Return % |
| **A dashed line** | More than a week without data, in Earnings and Return % |
| **A thin bar at the edge** | The account has only one day so far. It grows with each file you load |
| **A line that ends** | The account was closed on that day. It isn't shown in periods after that |

### Why two percentages differ

**Total earned** is a share of the money you put in. **Return %** is a time-weighted return: it measures the investments, and
ignores when you added money.

| What happens | Value | Money in |
|---|---|---|
| You invest £1,000 | £1,000 | £1,000 |
| It grows by 20% | £1,200 | £1,000 |
| You add £9,000, and nothing changes after that | £10,200 | £10,000 |

- **Return %** is 20%, because that's how the investments did.
- **Total earned** is £200, which is 2% of the £10,000 you put in.

### Where each day's value comes from

For a Trading 212 account, the app uses the first of these that it has:

1. **The value recorded by the daily sync** after the US market closed, if only one Trading 212 account was open.
2. **A calculated value**, from your trades, cash and that day's closing prices. These are updated after each daily sync, or with
   `npm run update:values`.
3. **Any other recorded value**, such as one from Load history, if only one Trading 212 account was open.

An account from a file has only the days you loaded.

### Where the chart starts

It starts on the **first recorded day**, not on your first trade. On a new installation, that's the day you installed it. To see
earlier years, use Load history.

## Load history

Adds portfolio values from the past. Its main use is to **make the chart start earlier**, and for that **one day is enough**: the
app then calculates the days after it from your trades and closing prices.

The button is above the chart, under All accounts and on the live account's page.

> **Before you start:** if there's a "Not counted above" line under the figures, load only days **after** the last date in it.
> An earlier day makes that account's earnings and returns wrong.

1. **Find one old value.** Choose a day soon after your first deposit, and find the total value of your Trading 212
   accounts on that day, for example in a statement.
2. **Create the file.** Press **Load history**, put that day in both **From** and **To**, and press **Create CSV**.
   The file is saved in the `snapshots/` folder, with a line for each day that has no value yet.
3. **Fill it in.** Open the file and add the value as `total_value_gbp`:

   ```csv
   date,invested_gbp,total_value_gbp,interest,change
   15/01/2025,1000,1012.50,,
   ```

   `invested_gbp` is filled in from your deposits. Leave `interest` and `change` empty: they're calculated. Use
   plain numbers, without `£` or commas. Lines without a value are skipped.
4. **Check it.** Save the file, choose it in step 2 of the window, and press **Check file**.
5. **Load it.** Press **Load**. The database is backed up first.
6. **Calculate the days after it.** Run `npm run update:values`, or wait for the next daily sync. Then refresh the page.

**Good to know:**

- **Days that already have a calculated value don't change on the chart**, even though the window says
  they were loaded. The calculated value is used instead.
- **Loaded values can't be edited or removed in the app.** To undo a load, stop the app and go back to the backup
  named in the window, as in [Undoing a load](accounts.md#undoing-a-load).
- **It's for Trading 212 accounts.** For other accounts, load a [holdings file](accounts.md#account-held-elsewhere) with an older date.

### If the check finds something

Errors stop the whole file from loading. Warnings only need you to tick the box that says the values are right.

| Message | What to do |
|---|---|
| `the first line must be exactly: …` | Put the five columns back, in that order |
| `The file uses ";" between values` | Save it as a comma-separated CSV |
| `… is not a real date in DD/MM/YYYY format` | Write dates like `15/01/2025`. Spreadsheets often change them when saving |
| `A snapshot for this date already exists` | Remove the line. Existing values are never changed |
| `Today's snapshot is recorded by the daily sync`, `Date is in the future` | Use days up to yesterday |
| `… should be a plain number` | Remove the `£` sign and commas |
| `invested_gbp must be above 0` | Choose a day after your first deposit |
| `interest should be …`, `change should be …` | Empty those two cells |
| Warning: `Your deposits suggest £…` | Check `invested_gbp`. It's normally right as it was filled in |
| Warning: `Large move`, `Very unusual move` | Check the value for a typing mistake |

## Portfolio composition

What you hold now, by market value, with cash as its own slice. Point at a slice, or click it, to see its share. Under All
accounts, the same investment in two accounts is one slice.

## If something looks wrong

| What you see | Why, and what to do |
|---|---|
| **"Loading portfolio…" doesn't go away** | The app can't reach Trading 212. Check your internet connection, then refresh. |
| **The value is wrong after you bought or sold** | New trades are only added by the sync. See [After you buy or sell](holdings.md#after-you-buy-or-sell) |
| **The mix isn't shown under Portfolio composition** | A price is missing, so the shares would be wrong. Wait a minute and refresh |
| **The chart ends on a slightly different value than the figure at the top** | Without live prices, they can be from different days |
| **"Live prices unavailable"** | Often a limit on how many requests Trading 212 allows. Wait a minute and refresh. If it stays, check `T212_API_KEY` in `.env` |
| **"Your data couldn't be loaded"** | The app's server isn't running. Run `npm start` |
| **"One day recorded so far"** | The chart needs two days. Wait for the next sync, load another file, or use Load history |
| **Return % is -100%, or earnings dropped after Load history** | A day from before the account was emptied was loaded. [Go back to the backup](accounts.md#undoing-a-load) made before it |
