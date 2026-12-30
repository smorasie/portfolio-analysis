# Holdings

What you hold now: what each investment cost, what it's worth, and what it has earned. You can also save your
Trading 212 positions as a JSON file.

To open it, choose an account or **All accounts** at the top, then the **Holdings** tab.

## The table

There is one line per investment, with the largest first. Under All accounts, an investment held in two accounts has
two lines, because each account has its own cost.

| Column | What it is |
|---|---|
| **Shares** | How many you hold |
| **Avg cost (£)** | What one share cost you, on average, including fees |
| **Total spent (£)** | What the shares **you still hold** cost you. Shares you've sold aren't in it |
| **Market value (£)** | What they're worth now |
| **Unrealised (£)**, **Unreal %** | Market value minus Total spent, and as a share of Total spent |
| **Earned (£)** | Everything this investment has made in that account: unrealised, plus profit from shares already sold, plus dividends |
| **Earned %** | Earned, as a share of **everything you ever spent** on it in that account, including shares sold since |

The last line is the total, without cash. The line above the table says how current each account's prices are: live,
at closing prices, or from your file.

### How the average cost works

Each purchase changes the average. A sale doesn't: it takes shares out at the average so far. If you sell everything
and buy again later, it starts afresh.

| You do | Shares | Total spent | Avg cost |
|---|---|---|---|
| Buy 10 for £1,000 | 10 | £1,000 | £100 |
| Buy 10 for £1,400 | 20 | £2,400 | £120 |
| Sell 5 for £750 | 15 | £1,800 | £120 |

That sale made £150: £750, minus 5 × £120. If the 15 shares are now worth £2,100:

- **Unrealised** is £300, which is 16.67% of the £1,800 you still have in it.
- **Earned** is £450, which is 18.75% of the £2,400 you spent in all.

### Accounts from a file

For a SIPP or another [account held elsewhere](accounts.md#account-held-elsewhere), everything comes from the last file you
loaded. There are no sales or dividends in it, so Earned is the same as Unrealised.

### What isn't in the table

- **Cash.** It's in the figures at the top and in the [Overview](overview.md#portfolio-composition).
- **Investments you've sold completely.** Their sales are in [Transactions](activity.md#transactions).
- **Trades since the last sync.** See below.

## After you buy or sell

Prices are live, but **the list of what you hold comes from the daily sync**. Until the next sync:

| You | What the page shows |
|---|---|
| Bought something new | It isn't listed, and its value is **missing from your total** |
| Bought more of something | The value is right, but the number of shares and the cost are old, so the gain is too high |
| Sold part of something | The value is right, but the number of shares and the cost are old, so the gain is too low |
| Sold all of something | It's still listed with "—", and the page says live prices are unavailable |

To see it correctly at once, run this and refresh the page:

```sh
npm run sync:apply
```

The daily sync still runs at its usual time.

## Export JSON

Saves the positions of your **live Trading 212 account** in a file, with the sector, industry, region and asset class
of each. You can use it in a spreadsheet or another tool, or keep it as a record.

The button is on the live account's page and under All accounts. Both save only the live account. It needs
live prices. If you've traded today, [sync first](#after-you-buy-or-sell).

1. Press **Export JSON**. A window lists your positions, and where the information about each comes from.
2. **Fill in what's missing.** Trading 212 doesn't give the sector and the other three, so you type them once for each new
   investment. Lines that need it are red, with a **Look up** link that searches the web for the name. Fill in
   the empty texts in the box:

   ```json
   {
     "AAPL": {
       "name": "Apple",
       "isin": "US0378331005",
       "sector": "Technology",
       "industry": "Consumer Electronics",
       "region": "US",
       "asset_class": "Equity"
     }
   }
   ```

   `name` and `isin` are only there to help you, and aren't saved.
3. Press **Save**. The file is `positions/YYMMDD-positions.json`, such as `positions/261230-positions.json`.

**Good to know:**

- **Next time, the information is filled in** from the newest file in `positions/` that has it. If you delete all
  the files, you have to type it again.
- **To correct something**, type that investment in the box with all four texts. It replaces the saved information
  from then on.
- **Use the same words each time**, such as always `US`. The app doesn't check them, and "Aerospace & Defense" and "Aerospace &
  Defence" count as two in a spreadsheet.
- **A second export on the same day replaces the first.** The window warns you.
- **The files hold your financial data.** Keep the folder private.

### What's in the file

A list with one entry per position. Amounts are in pounds and aren't rounded.

| Field | Column in the table |
|---|---|
| `ticker` | The small text under the name |
| `sector`, `industry`, `region`, `asset_class` | What you typed |
| `shares` | Shares |
| `avg_cost_gbp` | Avg cost |
| `total_spent_gbp` | Total spent: only the shares you still hold |
| `market_value_gbp` | Market value |
| `unrealised_gbp`, `unrealised_pct` | Unrealised, Unreal % |
| `earned_gbp`, `earned_pct` | Earned, Earned % |
| `realised_gbp` | Profit or loss from shares sold (part of Earned) |
| `divs_gbp` | Dividends (part of Earned) |

Percentages are written as `12.5` for 12.5%.

> **Comparing with older files:** the way cost and percentages are calculated has changed, so files from an earlier version of
> the app can show quite different numbers for the same holding. Compare `shares` and `market_value_gbp`, which
> mean the same in all files.

### If it can't be saved

| Message | What to do |
|---|---|
| The button is grey | There are no live prices. Wait a minute and refresh |
| `No live price from Trading 212 for …` | If you've just sold it, [sync](#after-you-buy-or-sell) and refresh. If not, wait a minute and refresh |
| `Not valid JSON: …` | Usually a missing comma or quotation mark. Compare with the example above |
| `… must be non-empty text`, `… missing "sector"` | Fill in all four texts for that investment |
| `… not one of your current positions` | Check the ticker. It must be exactly as in the list, with the same capitals |
| `Information is still needed for: …` | Add those investments too |
| `Skipped unreadable files: …` | A file in `positions/` is damaged. You can still save. Correct or remove that file |

## If something looks wrong

| What you see | Why, and what to do |
|---|---|
| **A holding is missing, or the shares are old** | You traded since the last sync. [Sync now](#after-you-buy-or-sell) |
| **"—" instead of a value** | There's no price for it. If you've just sold it, sync. If not, wait a minute and refresh |
| **The number of shares is wrong by a round factor, such as 10** | The company split its shares. The app doesn't handle that here yet. |
| **The shares differ from Trading 212 after a sync** | Run `npm run sync`, which writes nothing. It lists each `Position mismatch` and each order it couldn't import |
| **A SIPP's value is old** | [Load a new file](accounts.md#3-keep-it-up-to-date) |
