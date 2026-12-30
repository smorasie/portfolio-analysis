# Setup

How to install the app, keep it running, and change its settings.

All commands are run in the project folder, in a terminal.

## What you need

| You need | Details |
|---|---|
| **[Node.js](https://nodejs.org/)** | Version 24 or later. Check with `node --version` |
| **A Trading 212 account in GBP** | A Stocks & Shares ISA or Invest account |
| **An API key and secret for it** | In the Trading 212 app, under Settings → API. Give it read access to account data, history and portfolio |

## Install

1. **Create the settings file:**

   ```sh
   cp .env.example .env
   ```

2. **Encode your key and secret.** This works on Linux, macOS and Windows:

   ```sh
   node -p "'Basic ' + Buffer.from('YOUR_API_KEY:YOUR_API_SECRET').toString('base64')"
   ```

3. **Fill in `.env`.** Put the whole result between the quotes, and say which account it is, `isa` or `invest`:

   ```sh
   T212_API_KEY="<result>"
   T212_ACCOUNT=isa
   ```

4. **Install and start:**

   ```sh
   npm ci
   npm start
   ```

5. **Open** http://localhost:9001.

To stop the app, press Ctrl+C in the terminal.

### The first start

| Step | What happens |
|---|---|
| **1. The database is created** | In `data/mydb.db` |
| **2. The first sync runs** | It imports the account's whole history, which takes about a minute. Until it's done, the dashboard shows £0. Refresh the page afterwards |
| **3. The chart starts today** | To see earlier years, use [Load history](overview.md#load-history) |

### After that

- **Add your other accounts**, such as a SIPP. See [Accounts](accounts.md).
- **Keep the app running**, so that it updates itself every day. See below.

## Run it automatically

The [daily sync](daily-sync.md) only works while the app is running. So let it start with your computer.

### Linux

1. **Create the file** `~/.config/systemd/user/portfolio-analysis.service`. Change `WorkingDirectory` to your project folder:

   ```ini
   [Unit]
   Description=Portfolio Analysis
   After=network-online.target

   [Service]
   WorkingDirectory=/path/to/portfolio-analysis
   ExecStart=/usr/bin/env npm start
   Restart=on-failure
   RestartSec=30

   [Install]
   WantedBy=default.target
   ```

2. **Turn it on:**

   ```sh
   systemctl --user daemon-reload
   systemctl --user enable --now portfolio-analysis
   ```

3. **Keep it running when you're not signed in:**

   ```sh
   loginctl enable-linger "$USER"
   ```

| You want to | Command |
|---|---|
| **See if it's running** | `systemctl --user status portfolio-analysis` |
| **Read the log** | `journalctl --user -u portfolio-analysis -f` |
| **Restart it** | `systemctl --user restart portfolio-analysis` |
| **Stop it** | `systemctl --user stop portfolio-analysis` |

### macOS and Windows

Use launchd on macOS, or Task Scheduler on Windows, to run `npm start` in the project folder when you sign in.

## Settings

They're in `.env`. Restart the app after a change.

| Setting | What it does |
|---|---|
| **`T212_API_KEY`** | Your encoded key and secret. Required for Trading 212 |
| **`T212_ACCOUNT`** | `isa` or `invest`. Set it before the first start. Default: `isa` |
| **`PORT`** | The number in the app's address. Default: `9001` |
| **`SYNC_AT`** | When the daily sync runs. Default: `22:00` |
| **`TZ`** | The time zone, such as `Europe/London`. Default: your computer's |
| **`BACKUPS_TO_KEEP`** | How many daily backups are kept. Default: `30` |
| **`DB_PATH`** | Where the database is. Backups and saved prices are kept next to it. Default: `data/mydb.db` |

> **Don't set `HOST`.** The app can only be opened on your own computer, and `HOST` changes that. There is no password, so anyone on
> your network could then see your finances.

## Where your data is

| Place | What's in it |
|---|---|
| **`data/mydb.db`** | The database |
| **`data/backups/`** | [Backups](daily-sync.md#backups) of the database |
| **`data/prices.db`** | Saved prices and Trading 212's list of investments. If you delete it, it's downloaded again |
| **`data/manual_load/`** | The holdings files you load |
| **`positions/`** | Files from [Export JSON](holdings.md#export-json) |
| **`snapshots/`** | Files for [Load history](overview.md#load-history) |
| **`.env`** | Your settings and API key |

All of these are private. Don't share them.

### Move to another computer

1. **Stop the app** on the old computer, and don't start it there again.
2. **Copy the whole project folder**, without `node_modules/`. Check that `.env` is copied too: it's a hidden file.
3. **Install and start** on the new one, with `npm ci` and `npm start`.

### Update the app

After the code has changed, stop the app, and run `npm ci` and `npm start`. As a service, run `npm ci`, and restart it. Your data
stays.

## Limits

| Limit | What it means |
|---|---|
| **Pounds only** | The Trading 212 account has to be in GBP, and everything is shown in pounds. Investments can be in other currencies |
| **One live Trading 212 account** | For another one, use a [second installation](accounts.md#second-trading-212-account) |
| **Calculated values need complete data** | If a deposit or trade is missing, the values are wrong by about that amount from that day |
| **Prices are from Yahoo Finance** | The service is free but unofficial. If it doesn't work, the app uses the prices it saved last |

## If something looks wrong

| What you see | Why, and what to do |
|---|---|
| **The log says `Server running`, and then `web stopped`** | Another program uses the port, or the app is already running. Stop the other one, or set `PORT=9002` in `.env` |
| **`ERR_MODULE_NOT_FOUND`, or `vite: not found`** | Run `npm ci` first |
| **`Module did not self-register`, or an error about the Node version** | Node.js was updated. Run `npm rebuild better-sqlite3` |
| **The dashboard shows £0 everywhere** | The first sync hasn't finished, or it failed. Look at the log, and see [Daily sync](daily-sync.md#if-something-looks-wrong) |
| **`T212_API_KEY is not set`** | There is no `.env` in the project folder, or the key isn't in it |
| **`Trading 212 returned 401`** | The key in `.env` is wrong. It has to start with `Basic `, and both the key and the secret have to be encoded |
| **The service doesn't start, and the log says `npm` isn't found** | Put the full path in `ExecStart`. Find it with `which npm` |
| **Export or Load history can't save a file** | The folders belong to another user. Run `sudo chown -R "$USER" positions snapshots` |
