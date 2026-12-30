# Development

How the app is built, and how to change it safely.

All commands are run in the project folder, after `npm ci`. For installing, see [Setup](setup.md).

## Work on the app

Use the demo's made-up data, so that a mistake can't damage your own.

1. **Start the server:** `npm run proxy -- --demo`
2. **Start the dashboard** in a second terminal: `PORT=9002 npm run dev`
3. **Open** http://localhost:5173. This address is only for development. Changes in `src/` appear at once. After a change in
   `proxy-server.js`, `scripts/` or `shared/`, restart the server.

To use a copy of your own data instead, copy `data/mydb.db` and `data/prices.db` to `data/dev/`, stop the app, and start
`DB_PATH=data/dev/mydb.db npm run proxy` and `npm run dev`.

**Good to know:**

- **The daily sync doesn't run** this way. To try a sync on the copy, run `DB_PATH=data/dev/mydb.db npm run sync`.
- **Exports and Load history files** still go to `positions/` and `snapshots/`. To change that, set `POSITIONS_DIR` and `SNAPSHOTS_DIR`.
- **Both need the same `PORT`**. Without one, your own app uses 9001 and the demo 9002.

### Commands

| Command | What it does |
|---|---|
| **`npm test`** | Runs all tests. They use made-up data, and need no key or internet |
| **`npm run lint`** | Checks the code in `.js` and `.jsx` files. It doesn't check `.mjs` files yet |
| **`npm run build`** | Builds the dashboard into `dist/`. `npm start` does this too |
| **`npm run proxy`** | Starts only the server |
| **`npm run dev`** | Starts the dashboard with changes shown at once |
| **`npm run demo`** | Runs the app with made-up data |
| **`npm run demo:data`** | Writes `data/demo/` again, after a change in `scripts/demo-data.mjs` |
| **`npm run check:private`** | Checks that no private data is in git |

### Before you use a change

1. **Run** `npm test` and `npm run lint`.
2. **Compare the figures** on the copy with those in the real app.
3. **Update the page in `docs/`**.

## How it fits together

```
Trading 212 ──► daily sync ──► data/mydb.db ──► web server ──► dashboard
Yahoo Finance ──► prices ────► data/prices.db ──────┘
```

`npm start` runs two programs. If one stops, the other is stopped too.

| Program | What it does |
|---|---|
| **Web server** (`proxy-server.js`) | Serves the dashboard, and reads the database. It gets live prices from Trading 212, and adds the API key, so the key never reaches the browser |
| **Daily sync** (`scripts/sync-loop.mjs`) | Backs up, syncs, and calculates past values |

### Rules to keep

| Rule | Why |
|---|---|
| **Check everything before writing** | Wrong data from Trading 212 or a file must never be stored in part |
| **Never change imported trades, dividends or deposits** | They're the record. Everything else can be calculated again |
| **Back up before loading a file** | A load can be undone |
| **Keep calculations in `shared/`** | They have no access to files or the database, so they're easy to test, and the same for server and browser |
| **Only read from Trading 212** | The server passes on two addresses, and refuses everything else |
| **Never put real data in code, tests or docs** | They're public. Invent examples, also for dates and amounts |
| **Send no amounts to others** | Yahoo Finance gets only symbols and ISINs |

## Files

### The dashboard: `src/`

| File | What it does |
|---|---|
| **`App.jsx`** | The page itself, with all tabs that don't have their own file |
| **`BenchmarkTab.jsx`**, **`DepositsTab.jsx`** | Those tabs |
| **`ExportDialog.jsx`**, **`SnapshotsDialog.jsx`** | The windows for Export JSON and Load history |
| **`Chart.jsx`**, **`ChartCard.jsx`** | The chart used everywhere, and the frame with its buttons |
| **`theme.js`**, **`format.js`**, **`config.js`** | Colours, numbers on charts, and addresses |

### Calculations and checks: `shared/`

| File | What it does |
|---|---|
| **`ledger.js`** | Average cost, holdings, and when an account was emptied |
| **`accounts.js`** | Each account's value for each day, and the lines in the Overview chart |
| **`money.js`** | Sorts money into bank money and moves between accounts |
| **`benchmark.js`** | The benchmark, returns, and calculated values |
| **`chart.js`** | Periods and axes |
| **`holdings.js`** | Reads and checks a holdings file |
| **`snapshots.js`** | Creates and checks files for Load history |
| **`instruments.js`** | Checks the JSON export |

### Programs: `scripts/`

| File | What it does |
|---|---|
| **`start.mjs`** | Starts the server and the sync together |
| **`sync-loop.mjs`**, **`sync.mjs`** | When to sync, and the sync itself |
| **`validate.mjs`** | Checks what Trading 212 sends |
| **`init-db.mjs`** | Creates the database |
| **`env.mjs`** | Settings and paths, and what separates the demo from your own data |
| **`demo-data.mjs`**, **`demo-db.mjs`** | Make the demo's data, and its database |
| **`check-private.mjs`** | Looks for private data in git |
| **`accounts.mjs`** | Reads everything the dashboard shows for each account |
| **`daily-values.mjs`**, **`history.mjs`** | Calculate past values |
| **`prices.mjs`** | Prices from Yahoo Finance, and Trading 212's list of investments |
| **`import-holdings.mjs`**, **`import-db.mjs`** | Load a holdings file, and an older database |
| **`fixtures.mjs`** | Made-up Trading 212 answers for the tests |

Tests are next to the code they test, with names that end in `.test.mjs`.

## The database

It's an SQLite file, `data/mydb.db`. The tables are created in `scripts/init-db.mjs`, and three of them by the first sync.

| Table | What's in it |
|---|---|
| **`transactions`** | Purchases and sales |
| **`dividends`** | Dividends received |
| **`deposits`** | Money in, and money out with a minus sign |
| **`cash_interest`** | Interest on cash. The sync doesn't fill it |
| **`manual_holdings`** | Accounts from a file: one set of rows per account and day |
| **`portfolio_snapshots`** | The recorded value of each day. One total for all Trading 212 accounts |
| **`rebuilt_values`** | The calculated value of each account and day. Can be calculated again |
| **`positions`** | Current holdings, for all accounts together. Made again after each sync with new trades or dividends |
| **`instruments`** | Names and ISINs. The sync never changes rows with the source `manual` |
| **`synced_rows`** | Which Trading 212 rows have been imported, so that none is added twice |
| **`sync_state`** | The last sync, and from which date each kind of row is imported |

**Good to know:**

- **Dates are in UTC**, with and without `+00:00` at the end. Read them with `parseDate` in `scripts/sync.mjs`. Only
  `portfolio_snapshots` has dates like `07/12/2026`.
- **Tickers are Trading 212's**, without the ending: `CRVN_US_EQ` is `CRVN`, and `VXLd_EQ` is `VXLd`.
- **`data/prices.db`** is separate, and can be deleted. It's downloaded again.

## The server's addresses

| Address | What it's for |
|---|---|
| **`/api/accounts`** | Accounts, holdings and history |
| **`/api/status`** | When the last sync ran |
| **`/api/benchmark`**, **`/api/benchmark/options`**, **`/api/benchmark/search`** | The Benchmark tab |
| **`/api/instruments`**, **`/api/positions-export`** | Export JSON |
| **`/api/snapshots/…`** | Load history |
| **`/db/…`** | Rows from the database, as they are |
| **`/t212/…`** | Live positions and cash from Trading 212 |

## If something looks wrong

| What you see | Why, and what to do |
|---|---|
| **"Your data couldn't be loaded" at port 5173** | The server isn't running on port 9001. Start `npm run proxy` |
| **A change in `shared/` has no effect** | The server still uses the old code. Restart it |
| **A change has no effect at port 9001** | That's the built dashboard. Run `npm run build`, or restart `npm start` |
| **`Module did not self-register`** | Run `npm rebuild better-sqlite3` |
