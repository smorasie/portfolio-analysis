# Portfolio Analysis

A dashboard for investments held in more than one place: a Stocks & Shares ISA, a SIPP
(a UK pension) and an investment account, each with its own history.

**All the data is synthetic.** The accounts, companies, funds, prices and ISINs are made up.

## Run it

You need [Node.js](https://nodejs.org) 22.16 or later. SQLite comes with it.

```sh
npm install
npm run build
npm start
```

Open **http://localhost:9001**. The first start creates a local SQLite database,
`data/portfolio.db`, from the CSV files in `data/`. To use another port, run
`PORT=9002 npm start`.

There are no API keys, and the app doesn't call any other service.

## What it shows

Pick an account at the top right.

- **Overview**: earnings over time, and what the account holds
- **Holdings**: cost, market value and gains for each position, with a JSON export
- **Benchmark**: the same deposits (or trades) put into one instrument instead, with
  time-weighted and money-weighted returns
- **Dividends** and **Transactions**: the full history

Accounts are shown one at a time.

## The data

| Folder | Account | From |
|---|---|---|
| `data/isa/` | Stocks & Shares ISA: monthly saving into funds and a few shares | January 2022 |
| `data/sipp/` | SIPP: personal and employer contributions, and tax relief | March 2022 |
| `data/invest/` | Investment account: more active trading in individual shares | February 2022 |

All three run to 18 December 2026, which the app treats as today. Everything is in pounds.

Each account has the same four files:

| File | Columns |
|---|---|
| `deposits.csv` | `date, kind, amount_gbp`. Kinds: `contribution`, `employer`, `tax_relief`, `transfer_in`, `transfer_out`, `withdrawal`. Money out is negative. |
| `transactions.csv` | `date, type, ticker, shares, price_native, currency, exchange_rate, total_gbp, result_gbp`. `result_gbp` is the gain or loss on a sell. |
| `dividends.csv` | `date, ticker, amount_gbp` |
| `snapshots.csv` | `date, invested_gbp, total_value_gbp`: the account at the end of each trading day |

`data/instruments.csv` and `data/prices.csv` are shared. `close` is the closing price, and
`adjclose` is adjusted for dividends. Dealing fees, account fees and taxes are left out.

Money moved from the investment account to the ISA twice, in April 2024 and April 2026. The
second transfer took two days to arrive.

### Rebuild the database

```sh
npm run db:reset
```

This deletes `data/portfolio.db`, including any history loaded through the app, and builds
it again from the CSV files.

## Development

```sh
npm test         # includes checks that the data adds up
npm run lint
npm run dev      # hot reload on http://localhost:5173, with "npm start" also running
```

```
server.js             web server and database API
scripts/init-db.mjs   creates the database from data/
scripts/prices.mjs    reads prices from the database
scripts/history.mjs   rebuilds past daily values from trades, cash and prices
shared/               rules shared by the server and the browser
src/                  React app
```

## Licence

[MIT](LICENSE)
