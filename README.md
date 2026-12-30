# Portfolio Analysis

A dashboard for investments held in more than one place: Trading 212 accounts (Stocks & Shares ISA and
Invest), and accounts held elsewhere, such as a SIPP (a UK pension). It keeps their history in a local database, updates
it every day, and shows how the investments are really doing.

It runs on your own computer, and your data stays there. **All the data in this repository is made up.**

## Try the demo

You need [Node.js](https://nodejs.org) 24 or later. No account or key is needed.

```sh
npm install
npm run demo
```

Open **http://localhost:9002**. The demo uses the made-up data in `data/demo/`, never reads your settings or database, and
doesn't contact any other service.

## Use your own data

```sh
cp .env.example .env     # then add your Trading 212 key: see docs/setup.md
npm start
```

Open **http://localhost:9001**. The first start imports the account's history. For an account held elsewhere, load a file of
its holdings: see [Accounts](docs/accounts.md). The demo and your own app can run at the same time.

## Your data stays private

| | Your data | Demo |
|---|---|---|
| **Start** | `npm start` | `npm run demo` |
| **Database** | `data/mydb.db` | `data/.demo/`, built from `data/demo/` at each start |
| **Settings and key** | `.env` | None |
| **In git** | Never | Only `data/demo/` |

- **Git ignores everything in `data/`** except `data/demo/`, and also `.env`, exports, databases and CSV files elsewhere.
- **`npm run check:private`** looks for private files, and compares every file in git with your own trades, amounts and key.
- **To run that check before every push**, turn it on once: `git config core.hooksPath .githooks`
- **What leaves your computer:** requests to Trading 212 with your key, and instrument symbols and ISINs sent to Yahoo Finance
  for prices.

## What it shows

| Feature | What it does |
|---|---|
| **[Accounts](docs/accounts.md)** | One dashboard per account, and one for all of them together |
| **[Overview](docs/overview.md)** | Value, earnings and return over any dates, and what the portfolio is made of |
| **[Holdings](docs/holdings.md)** | Cost, market value and gains for each position, with a JSON export |
| **[Benchmark](docs/benchmark.md)** | The same money put into one instrument instead |
| **[Deposits, Dividends, Transactions](docs/activity.md)** | Money in and out, income, and every trade |
| **[Daily sync](docs/daily-sync.md)** | Backs up the database, then imports new activity |

## The demo's data

`npm run demo:data` writes it, with a random generator that always gives the same result. See `scripts/demo-data.mjs`.
It ends on 18 December 2026, which the demo treats as today.

| File in `data/demo/` | Contents |
|---|---|
| `transactions.csv`, `deposits.csv`, `dividends.csv`, `interest.csv` | Activity of the ISA and Invest accounts |
| `snapshots.csv` | The recorded value of both together, day by day |
| `sipp/` | One holdings file for each date |
| `instruments.csv`, `prices.csv`, `exchange-rates.csv`, `distributions.csv` | Made-up companies and funds, daily closes in their own currency, and dividends per share |

## Development

```sh
npm test
npm run lint
npm run proxy -- --demo            # the server, with the demo's data
PORT=9002 npm run dev              # hot reload on http://localhost:5173
```

See [Development](docs/development.md) for how it fits together, and [Setup](docs/setup.md) for settings and running it in the
background.

## Licence

[MIT](LICENSE)
