# Accounts

How to add each of your accounts, and keep its data up to date. One installation can have one live Trading 212
account, and any number of accounts held elsewhere. All amounts are in pounds.

To add an account, you run a command in the project folder. It can't be done in the dashboard yet.

## Choose how to add it

Find your account on the left, and follow the link.

| Your account | How to add it |
|---|---|
| **Trading 212 ISA or Invest** | [With an API key](#trading-212-account). After that, it updates itself every day |
| **Any account held elsewhere** | [With a holdings file](#account-held-elsewhere), which you load when you want to update it. For a SIPP, general investment account (GIA), Lifetime ISA, ISA at another provider, or cash savings |
| **An older database of this app** | [Import the database](#existing-database), for example for a closed account |
| **A second Trading 212 account** | [In a second installation](#second-trading-212-account), with its own dashboard |

### What you get

| Added with | What you see |
|---|---|
| **An API key** | Everything: live values, trades, dividends, deposits and the benchmark |
| **A holdings file** | Value, cost, gain and holdings, for each day you load |

## Trading 212 account

Your ISA or Invest account has to be in GBP. You set it up once, and the [daily sync](daily-sync.md)
does the rest.

1. **Create an API key.** In the Trading 212 app, switch to the account you want to follow. Under Settings → API, create a
   key with read access to account data, history and portfolio. A key belongs to one account.
2. **Create the settings file**, if you have no `.env` yet:

   ```sh
   cp .env.example .env
   ```

3. **Encode the key and secret:**

   ```sh
   node -p "'Basic ' + Buffer.from('YOUR_API_KEY:YOUR_API_SECRET').toString('base64')"
   ```

4. **Fill in `.env`** with the result, and say which account it is, `isa` or `invest`:

   ```sh
   T212_API_KEY="<result>"
   T212_ACCOUNT=isa
   ```

5. **Start the app** with `npm start`. The first sync imports the account's whole history.
6. **Check it.** Open http://localhost:9001. The badge at the top says **Live**. You can also run `npm run sync`, which writes
   nothing, and should end with "No problems found."

**Good to know:**

- **Set `T212_ACCOUNT` before the first start.** It's stored with every imported row, and changing it later doesn't change
  those rows.
- **Never put another account's key in an installation that already has data.** Part of the new account's history can be skipped, and
  the "invested" figure becomes wrong. Use a [second installation](#second-trading-212-account).
- **Some things aren't imported:** interest on cash, tax withheld from dividends, and stop-buy and stop-limit orders. The sync logs a
  warning for each such order.

## Account held elsewhere

You give the app a CSV file that lists what the account holds on one day. Each file adds one day to the account's history.

### 1. Get or make the file

If your provider's export already has the columns below, use it as it is. Extra columns are ignored, and the order doesn't
matter. Otherwise, make the file in a spreadsheet, and save it as **CSV (UTF-8, comma-separated)**.

This example is a complete, valid file:

```csv
Investment,Quantity,Price,Value (£),Cost (£),Change (£),Valuation currency,Exchange rate,Date,Portfolio,Ticker
Example World ETF (LSE:VWRP),10,140.00,1400.00,1250.00,150.00,GBP,1,28-Dec-26,GIA,VWRP
Example US Share (NASDAQ:AAPL),5,250.00,1000.00,900.00,100.00,USD,1.25,28-Dec-26,GIA,AAPL
Example UK Share (LSE:TSCO),100,400,400.00,350.00,50.00,GBX,100,28-Dec-26,GIA,TSCO
Cash GBP,300,1,300,300,0,GBP,1,28-Dec-26,GIA,
```

| Column | What to put in it |
|---|---|
| **Investment** | The name. Add the exchange and ticker in brackets if you know them: `(LSE:VWRP)` |
| **Quantity** | Number of shares or units |
| **Price** | Price of one, in its own currency |
| **Value (£)** | What the holding is worth, in pounds |
| **Cost (£)** | What you paid for it, in pounds |
| **Change (£)** | Value minus cost |
| **Valuation currency** | The currency of the price: `GBP`, `USD`, `EUR`, or `GBX` for pence |
| **Exchange rate** | How many of that currency make £1: `1` for GBP, `100` for GBX, such as `1.25` for USD |
| **Date** | The day the values are for, like `28-Dec-26`. The same on every line |
| **Portfolio** | [The account's name](#choosing-the-name). The same on every line |
| **Ticker** | The ticker. For a fund without one, any short code, and always the same one |

**Good to know:**

- **Numbers** can have thousands commas, in quotes: `"1,400.00"`. They can't have `£` or `%` signs.
- **Cash is one line.** The name starts with `Cash`, the price is `1`, and the ticker is empty. The amount goes in Quantity,
  Value and Cost. Add several cash balances together.
- **For a savings account**, the file has only the cash line.

### Choosing the name

The name in **Portfolio** creates the account, and identifies it from then on. A different name makes a new account. Capitals
don't matter.

| Name | Works? |
|---|---|
| **`GIA`, `LISA`, `Vanguard-ISA`** | Yes. Use only letters, numbers and hyphens |
| **`Vanguard ISA`** | It loads, but its page doesn't open, because of the space |
| **`S/S-ISA`** | No, because of the `/` |
| **`ISA`, `Invest`** | No. They're kept for Trading 212 |
| **`All`** | It loads, but clashes with the All accounts page |

Names are shown in small letters and grey. Only `SIPP` has its own label and colour.

### 2. Load it

Save the file anywhere, for example in `data/manual_load/`, and run:

```sh
node scripts/import-holdings.mjs data/manual_load/gia.csv
```

For a SIPP saved as `data/manual_load/portfolio-SIPP.csv`, `npm run import:sipp` does the same.

The command lists each holding, and ends with a total such as `Loaded GIA for 2026-12-28: £3100.00`. Compare it with your
provider's total, and refresh the dashboard. The account has its own button at the top.

**Good to know:**

- **The app can be running** while you load.
- **The figures are checked first.** If anything is wrong, nothing is loaded.
- **The database is backed up** before each load.

### 3. Keep it up to date

Load a new file whenever you want a new value, for example once a month. Between files, the account keeps its last value.

| You load | What happens |
|---|---|
| **A new date** | The day is added. The chart starts with the second day |
| **The same date** | The day is replaced. Use this to correct a mistake |
| **An older date** | The past is filled in. The order doesn't matter |

### What these accounts don't have

The file says only what you hold, so there are no trades, dividends or deposits.

- **The gain** is on what you hold now. Anything sold earlier isn't in it.
- **The tabs** are only Overview and Holdings. The account isn't in the Benchmark.

### If the file is refused

| Message | What to do |
|---|---|
| `Missing columns: …` | Add those columns, spelled exactly as in the table above |
| `not a number: …` | Remove `£` signs and text, and fill in empty cells |
| `quantity × price ÷ exchange rate is £…, but the value is £…` | Usually a price in pence (use `GBX` and `100`), or an exchange rate the wrong way round |
| `value minus cost is not the change` | Correct `Change (£)` |
| `missing ticker` | Add a ticker. Only the cash line can be without one |
| `… is listed twice` | Combine the lines for the same investment, or for cash |
| `Expected one date like 27-Dec-26 …` | Use that date format, and one date per file. Spreadsheets often change it when saving |
| `The date … is in the future` | Correct the date |
| `Expected one portfolio, found: …` | Put each account in its own file |
| `"isa" is a Trading 212 account …` | [Choose another name](#choosing-the-name) |
| `Cannot save backup because the directory does not exist` | Remove the `/` from the account's name |

### Undoing a load

To correct a day, load it again. To remove an account or a day, go back to the backup made just before the load. This also
undoes everything that happened after it.

1. **Stop the app.**
2. **Find the backup** in `data/backups/`. Its name is `mydb_<time>_before-<account>-load.db`.
3. **Put it back:**

   ```sh
   cp data/mydb.db data/backups/mydb_before-undo.db
   cp "data/backups/<the backup>" data/mydb.db
   ```

4. **Start the app** again.

## Existing database

For history in an older `mydb.db`, such as a closed account. Do it in a new installation, **before the first `npm start`**:

```sh
node scripts/import-db.mjs /path/to/mydb.db
```

**Good to know:**

- **It copies the whole database**, and can't merge two. If the app already has data, it refuses.
- **If this app never synced that database**, the first sync imports only what is newer than its newest rows, whichever account
  those belong to. Check the result with `npm run sync`.

## Second Trading 212 account

Install the app again in another folder, with these settings in that folder's `.env`:

```sh
T212_API_KEY="<the other account's encoded key>"
T212_ACCOUNT=invest
PORT=9002
```

Each installation has its own database and dashboard, so there's no combined total. To see both together, you can also load the
second account into the first installation as a [holdings file](#account-held-elsewhere), with a name such as `T212-Invest`.

## If something looks wrong

| What you see | Why, and what to do |
|---|---|
| **The account's button opens All accounts** | Its name has a space. [Undo the load](#undoing-a-load), and use a hyphen |
| **There are two accounts instead of one** | The name in Portfolio was different in one file. Undo that load, and correct the name |
| **The total differs from your provider's** | Compare the lines the command listed. Often the cash line is missing |
| **The badge doesn't say Live** | Check the key in `.env`, and restart the app. See [Overview](overview.md#if-something-looks-wrong) |
| **Trading 212 rows have the wrong account** | `T212_ACCOUNT` was wrong at the first start. In a new installation, stop the app, correct it, rename `data/mydb.db` to `data/mydb-old.db`, and start again |
