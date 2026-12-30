# Daily sync

Keeps your Trading 212 account up to date. Once a day, it gets your new trades, dividends and deposits, and records what the
account is worth.

There's nothing to open: it runs by itself for as long as the app is running. To keep the app running all the time, see
[Run it automatically](setup.md#run-it-automatically).

## What it does

Every day at 22:00, after the US market closes, it does this:

1. **Backs up** the database.
2. **Gets everything from Trading 212**, and checks it. If anything is missing or has the wrong format, nothing is written.
3. **Adds what's new.**
4. **Records today's value** of the account.
5. **Calculates past values** for days without a recorded one, from your trades and closing prices.

| Part | What the sync does with it |
|---|---|
| **Trades** | Adds new market and limit orders, and stop sells |
| **Dividends** | Adds new ones, with the amount you received |
| **Money in and out** | Adds new deposits, withdrawals and transfers |
| **Names** | Updates the names of your investments |
| **Today's value** | Records it, or updates it if today already has one from an earlier sync |

**Good to know:**

- **Your existing trades, dividends and deposits are never changed.**
- **Some things aren't imported:** interest on cash, tax withheld from dividends, and stop-buy and stop-limit orders.
- **Accounts from a file aren't updated.** [Load a new file](accounts.md#3-keep-it-up-to-date) for those.

## When it runs

| Case | What happens |
|---|---|
| **The app is running at 22:00** | It runs within 5 minutes |
| **The computer was asleep or off at 22:00** | It runs within about 5 minutes of waking up, or when the app starts. After midnight, the value is recorded for the new day, and the missed day gets a calculated value |
| **The computer was off for days** | Nothing is lost. The next sync adds all trades, dividends and deposits, and the missed days get calculated values |
| **The sync failed** | It tries again every 5 minutes, or after an hour if Trading 212's data was wrong |
| **It's the first start** | It runs at once, and imports the whole history. This takes about a minute |

To never miss a day, run the app on a computer that's always on, such as a home server.

### Change the time

Set these in `.env`, and restart the app:

| Setting | What it does |
|---|---|
| **`SYNC_AT`** | The time, as hours and minutes. Default: `22:00` |
| **`TZ`** | The time zone, such as `Europe/London`. Default: your computer's |

Keep it at 22:00 UK time or later, but before midnight. An earlier value is from before the US market closed, so the chart
uses a calculated one instead.

## Check that it's working

Run this while the app is running:

```sh
curl http://localhost:9001/api/status
```

```json
{"lastSync":"2026-12-07T22:00:41.120Z","nextSync":"2026-12-08T22:00:00.000Z","syncAt":"22:00","timeZone":"Europe/London","status":"ok"}
```

| Status | What it means |
|---|---|
| **`ok`** | The latest sync ran on time |
| **`never synced`** | The first sync hasn't worked yet. Look at the log |
| **`overdue`** | A sync is more than 30 minutes late. Look at the log |

The times of `lastSync` and `nextSync` are in UTC.

### Read the log

It's in the terminal where you ran `npm start`. If the app runs as a service, use `journalctl --user -u portfolio-analysis`.
A good sync is one line:

```
Sync: +2 transactions, +0 dividends, +0 deposits; snapshot 08/12/2026 = 1234.56
```

Lines that start with `Warning:` tell you what wasn't imported, or doesn't match. **The status is `ok` even when there are warnings**, so look at
the log now and then, or run `npm run sync`.

## Sync by hand

| Command | What it does |
|---|---|
| **`npm run sync`** | Shows what a sync would add, and any problems. Writes nothing |
| **`npm run sync:apply`** | Syncs now. Use it after a trade, to see it at once |

**Good to know:**

- **The app can be running.** Refresh the page afterwards.
- **The daily sync still runs** at its usual time.
- **No backup is made** when you sync by hand.
- **Past values aren't calculated** until the next daily sync. To do it now, run `npm run update:values`.

## Backups

They're in `data/backups/`.

| Backup | When it's made, and how long it's kept |
|---|---|
| **`mydb_2026-12-07.db`** | Before each daily sync. The newest 30 are kept. Change the number with `BACKUPS_TO_KEEP` in `.env` |
| **`mydb_<time>_before-….db`** | Before you load a file. Kept until you delete it |

They're on the same disk as the app. To be safe if the disk fails, also copy the `data/` folder to another place now and then, with the app
stopped.

### Go back to a backup

Everything after the backup is undone. The next sync gets the Trading 212 data again, but not the files you loaded since.

1. **Stop the app.**
2. **Keep a copy of the database as it is now**, and put the backup in its place:

   ```sh
   cp data/mydb.db data/backups/mydb_before-restore.db
   cp data/backups/mydb_2026-12-07.db data/mydb.db
   ```

3. **Start the app** again.

## If something looks wrong

| Message | What it means, and what to do |
|---|---|
| `T212_API_KEY is not set` | Add the key to `.env`, and restart. See [Trading 212 account](accounts.md#trading-212-account) |
| `Trading 212 returned 401`, or `403` | The key is wrong, has been removed, or can't read everything it needs. Create a new one |
| `fetch failed` | There's no internet connection. It tries again by itself |
| `Still rate limited on …` | Trading 212 had too many requests. It tries again by itself |
| `Trading 212 data failed validation, nothing was written` | Trading 212 sent something unexpected. It tries again after an hour. If it stays, the app has to be changed |
| `"currency" should be GBP` | The account isn't in pounds, which the app doesn't support |
| `Warning: Unsupported order: …` | That order wasn't imported. |
| `Warning: Position mismatch: …` | The shares differ from Trading 212's. Often an order wasn't imported, or a company split its shares |
| `Warning: Cash movement not imported: …` | For example interest. |
| `Warning: No name for …` | The ticker is shown instead of a name. Nothing else is affected |
| `Warning: A snapshot for … already exists` | Today's value was recorded in another way, and was left alone |
| `Daily values were not updated: …` | Past values weren't calculated. To try again, run `npm run update:values` |
| `Bad SYNC_AT: …` | The app doesn't start. Write the time like `22:00` |
| `UNIQUE constraint failed: synced_rows…` | Two syncs ran at once. One worked, and the other wrote nothing |
