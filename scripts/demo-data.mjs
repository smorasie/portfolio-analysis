// Writes the made-up data in data/demo/:  npm run demo:data
//
// Everything here is invented: companies, prices, dates and amounts come from the lists
// below and a random generator with a fixed seed, so the same code gives the same files.
// It never opens your database. Don't put real holdings, dates or amounts in this file.
//
// The story it tells, to exercise every part of the app:
//   Invest  a "pie" of about 55 small holdings, sold and paid out; then a second period of
//           more active trading, wound down in steps and moved to the ISA. Now closed
//   ISA     opened with money moved from Invest, then saved into. Open
//   SIPP    held elsewhere, known only from a holdings file per month
import fs from 'fs'
import path from 'path'
import process from 'process'
import { fileURLToPath } from 'url'
import { DAY, isoToT, tToIso } from '../shared/benchmark.js'
import { accountPools } from '../shared/ledger.js'
import { DEMO_DATA, DEMO_TODAY } from './env.mjs'

// ticker, name, industry. The sector sets how prices move together
const US = {
  Technology: 'CRVN Corvane Semiconductors:Semiconductors|LUMT Lumetric Software:Software|QBRX Qubrix Systems:Hardware|NIMB Nimbary Cloud:Software|DTRL Datarelle Networks:Networking|SYNQ Synqora Devices:Hardware|PXLN Pixeline Displays:Hardware|OMNR Omnirra Analytics:Software|KRYP Kryptane Security:Software|VLTC Voltacore Chips:Semiconductors|HXGN Hexagrove Labs:Semiconductors|ZENV Zenvaria Robotics:Automation',
  Communication: 'STRW Streamwell Media:Entertainment|CHTR Chatterly Social:Social media|TLVX Televox Mobile:Telecoms|PLYG Playgrove Games:Games',
  Healthcare: 'MDRA Medirra Therapeutics:Pharmaceuticals|GENQ Genquill Biotech:Biotechnology|CURV Curvanta Devices:Medical devices|HLXA Helixara Labs:Diagnostics|VITL Vitalune Care:Health services|NVRX Novarix Pharma:Pharmaceuticals|ORTH Orthelia Implants:Medical devices',
  Financials: 'BRKM Brackmoor Capital:Asset management|PYRN Payrune Cards:Payments|LNDX Lendaxis Bank:Banks|ASRN Assurane Mutual:Insurance|FNTR Finterra Exchange:Exchanges|CRDL Credlow Ratings:Financial data',
  Consumer: 'SNKR Sneakora Sports:Apparel|BRGW Burgwell Diners:Restaurants|HMSD Homestead & Fern:Home improvement|CFFN Caffinity Roasters:Restaurants|TOYB Toybrook Brands:Leisure|MRKT Marketown Stores:Retail|VOYG Voyagelle Travel:Travel|DRVN Drivenna Motors:Cars',
  Staples: 'GRNL Grainlow Foods:Food|SODA Sodaline Drinks:Beverages|CLNR Cleanora Household:Household goods|SNCK Snackwick Brands:Food|WHLS Wholesmere Clubs:Retail',
  Industrials: 'AERQ Aeroquill Aviation:Aerospace|TRKL Truckline Freight:Transport|TRBN Turbinel Power:Machinery|DIGG Diggerstone Equipment:Machinery|WSTE Wastenot Services:Waste services|RKTM Rocketmere Launch:Aerospace',
  Energy: 'OILW Oilwick Petroleum:Oil and gas|PIPX Pipexa Midstream:Pipelines|SOLR Solarrow Panels:Renewables',
  Utilities: 'GRDL Gridlow Electric:Electricity|WTRX Waterix Supply:Water',
  Materials: 'LTHM Lithmere Mining:Mining|CHMX Chemaxa Coatings:Chemicals|STLW Steelwick Mills:Steel',
  'Real estate': 'TWRX Towerix Estates:Property trust|WRHS Warehome Logistics:Property trust',
}
// ticker, name, currency, start price, yearly growth, own swings, market link, dividend yield, [sector, industry, region, asset class], type
const OTHERS = [
  ['GWET', 'Globewide All-World ETF', 'GBP', 84, 0.10, 0.02, 1, 0.016, ['Diversified', 'Equity fund', 'Global', 'Equity'], 'ETF'],
  ['USLC', 'Globewide US Large Cap ETF', 'GBP', 61, 0.12, 0.03, 1.08, 0.011, ['Diversified', 'Equity fund', 'North America', 'Equity'], 'ETF'],
  ['EMKT', 'Globewide Emerging Markets ETF', 'GBP', 27, 0.06, 0.09, 0.9, 0.024, ['Diversified', 'Equity fund', 'Emerging markets', 'Equity'], 'ETF'],
  ['NXTG', 'Globewide Next Generation Tech ETF', 'GBP', 18, 0.19, 0.12, 1.4, 0, ['Technology', 'Equity fund', 'Global', 'Equity'], 'ETF'],
  ['UKDV', 'Albemont UK Dividend ETF', 'GBP', 9.4, 0.04, 0.05, 0.7, 0.046, ['Diversified', 'Equity fund', 'United Kingdom', 'Equity'], 'ETF'],
  ['GILT', 'Albemont UK Gilt ETF', 'GBP', 41, 0.005, 0.05, 0.05, 0.034, ['Bonds', 'Bond fund', 'United Kingdom', 'Government bonds'], 'ETF'],
  ['GLDB', 'Albemont Physical Gold', 'GBP', 29, 0.15, 0.13, 0.05, 0, ['Commodities', 'Gold', 'Global', 'Commodities'], 'ETF'],
  ['HLDM', 'Haldmoor Bank', 'GBX', 472, 0.12, 0.17, 0.9, 0.047, ['Financials', 'Banks', 'United Kingdom', 'Equity'], 'STOCK'],
  ['BRWD', 'Brightwold Utilities', 'GBX', 918, 0.05, 0.12, 0.4, 0.051, ['Utilities', 'Water and power', 'United Kingdom', 'Equity'], 'STOCK'],
  ['TARN', 'Tarnbeck Retail', 'GBX', 263, 0.03, 0.2, 0.8, 0.034, ['Consumer', 'High street retail', 'United Kingdom', 'Equity'], 'STOCK'],
  ['KSTR', 'Kestrelgate Aerospace', 'GBX', 388, 0.33, 0.24, 1.1, 0.006, ['Industrials', 'Aerospace', 'United Kingdom', 'Equity'], 'STOCK'],
  ['PEAT', 'Peatmoor Spirits', 'GBX', 3120, -0.09, 0.17, 0.6, 0.031, ['Staples', 'Beverages', 'United Kingdom', 'Equity'], 'STOCK'],
  ['OSTRd', 'Osterlyn Pharma', 'EUR', 92, 0.07, 0.17, 0.7, 0.021, ['Healthcare', 'Pharmaceuticals', 'Europe', 'Equity'], 'STOCK'],
  ['VXLRd', 'Vexelon Robotics', 'EUR', 37, 0.3, 0.25, 1.2, 0.004, ['Industrials', 'Automation', 'Europe', 'Equity'], 'STOCK'],
]
const FIRST = isoToT('2023-02-01'), LAST = isoToT(DEMO_TODAY)
const SUFFIX = { USD: '_US_EQ', GBP: 'l_EQ', GBX: 'l_EQ', EUR: '_EQ' } // tickers on Xetra already end in d

// ── Random numbers: the same every time ───────────────────────────────────
const SEED = 20240229
let state = SEED
function rnd() {
  state = (state + 0x6d2b79f5) | 0
  let t = Math.imul(state ^ (state >>> 15), 1 | state)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const between = (a, b) => a + rnd() * (b - a)
const normal = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd())
const shuffled = (list) => list.map((x) => [rnd(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1])
const round = (n, d = 2) => Number(n.toFixed(d))

// ── Instruments and prices ────────────────────────────────────────────────
function makeInstruments() {
  const list = []
  for (const [sector, text] of Object.entries(US)) {
    for (const item of text.split('|')) {
      const [, ticker, name, industry] = /^(\w+) (.+):(.+)$/.exec(item)
      const growthy = ['Technology', 'Communication', 'Consumer'].includes(sector)
      list.push({
        ticker, name, currency: 'USD', type: 'STOCK', sector, industry, region: 'North America', asset_class: 'Equity',
        start: round(Math.exp(between(3, 5.9))), growth: between(-0.12, growthy ? 0.42 : 0.24), own: between(0.13, growthy ? 0.4 : 0.26),
        beta: between(0.5, growthy ? 1.6 : 1.1), yield: rnd() < (growthy ? 0.45 : 0.85) ? between(0.004, 0.038) : 0,
      })
    }
  }
  for (const [ticker, name, currency, start, growth, own, beta, y, [sector, industry, region, asset_class], type] of OTHERS) {
    list.push({ ticker, name, currency, type, sector, industry, region, asset_class, start, growth, own, beta, yield: y })
  }
  return list.map((x, i) => ({ ...x, isin: `ZZ00000${50017 + i * 373}`, t212_ticker: x.ticker + SUFFIX[x.currency], payMonth: Math.floor(rnd() * 3), payDay: 5 + Math.floor(rnd() * 20) }))
}

function makePrices(instruments) {
  const days = []
  for (let t = FIRST; t <= LAST; t += DAY) {
    if (new Date(t).getUTCDay() % 6 && !['12-25', '12-26', '01-01'].includes(tToIso(t).slice(5))) days.push(t)
  }
  const now = Object.fromEntries(instruments.map((x) => [x.ticker, x.start]))
  const fx = { USD: 1.24, EUR: 1.145 }
  const sectors = [...new Set(instruments.map((x) => x.sector))]
  // Two made-up falls with recoveries, so the charts have something to show
  const swings = [['2024-10-07', '2024-10-28', -0.0065], ['2024-11-11', '2024-12-30', 0.0025], ['2026-05-18', '2026-06-05', -0.0055], ['2026-06-22', '2026-08-10', 0.0024]]
  const prices = [], rates = []
  let mood = 1 // calmer and rougher times
  for (const t of days) {
    mood = Math.max(0.6, mood + 0.05 * (1 - mood) + 0.09 * normal())
    const swing = swings.find(([a, b]) => t >= isoToT(a) && t < isoToT(b))?.[2] ?? 0
    const market = swing + 0.0075 * mood * normal()
    const bySector = Object.fromEntries(sectors.map((s) => [s, 0.0035 * mood * normal()]))
    for (const x of instruments) {
      const jump = x.type === 'STOCK' && rnd() < 0.008 ? 0.06 * normal() : 0 // results day
      now[x.ticker] *= Math.exp(x.growth / 252 + x.beta * market + (x.type === 'STOCK' ? bySector[x.sector] : 0) + (x.own / 16) * normal() + jump - (x.own ** 2) / 504)
    }
    fx.USD += 0.004 * (1.29 - fx.USD) + 0.0052 * normal()
    fx.EUR += 0.01 * (1.16 - fx.EUR) + 0.003 * normal()
    prices.push({ t, ...Object.fromEntries(instruments.map((x) => [x.ticker, round(now[x.ticker], now[x.ticker] < 10 ? 4 : 2)])) })
    rates.push({ t, USD: round(fx.USD, 5), EUR: round(fx.EUR, 5) })
  }
  return { days, prices, rates }
}

// ── The accounts ──────────────────────────────────────────────────────────
function simulate(instruments, { days, prices, rates }) {
  const byTicker = Object.fromEntries(instruments.map((x) => [x.ticker, x]))
  const index = new Map(days.map((t, i) => [t, i]))
  const on = (t) => { t = Math.floor(t / DAY) * DAY; while (!index.has(t)) t -= DAY; return index.get(t) }
  const rate = (cur, t) => (cur === 'GBP' ? 1 : cur === 'GBX' ? 100 : rates[on(t)][cur])
  const quote = (ticker, t) => prices[on(t)][ticker]
  const deposits = [], transactions = [], dividends = [], interest = [], snapshots = [], trades = []
  const cash = { invest: 0, isa: 0 }
  const pools = (account) => accountPools(trades.filter((x) => x.account === account)).filter((p) => p.shares > 0)
  // Some rows have no time zone, like those from Trading 212's export files
  const stamp = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' ') + (t < isoToT('2024-03-01') || t > isoToT('2025-10-01') ? '+00:00' : '')

  const events = []
  let order = 0
  const at = (iso, time, run) => events.push({ t: Date.parse(`${iso}T${time}Z`), n: order++, run })
  const clock = (h, m, s) => [h, m, s].map((n) => String(n).padStart(2, '0')).join(':')

  const pay = (account, amount) => (t) => { cash[account] += amount; deposits.push({ date: stamp(t), account, amount_gbp: round(amount) }) }
  const buy = (account, ticker, gbp) => (t) => {
    const x = byTicker[ticker], r = rate(x.currency, t)
    const total = round(Math.min(typeof gbp === 'function' ? gbp() : gbp, Math.floor(cash[account] * 100) / 100))
    if (total < 0.5) return
    const fee = x.currency === 'GBX' ? 1.005 : x.currency === 'GBP' ? 1 : 1.0015 // stamp duty, or currency conversion
    const price = round(quote(ticker, t) * (1 + 0.002 * normal()), 4)
    const shares = round((total / fee) * r / price, 8)
    cash[account] -= total
    trades.push({ t, id: trades.length, account, ticker, side: 'buy', shares, amount: total })
    transactions.push({ date: stamp(t), account, type: 'Market buy', ticker, shares, price_native: price, currency: x.currency, exchange_rate: r, total_gbp: total, result_gbp: '' })
  }
  const sell = (account, ticker, part = 1, type = 'Market sell') => (t) => {
    const pool = pools(account).find((p) => p.ticker === ticker)
    if (!pool) return
    const x = byTicker[ticker], r = rate(x.currency, t)
    const price = round(quote(ticker, t) * (1 + 0.002 * normal()), 4)
    const shares = round(pool.shares * part, 8)
    const total = round(shares * price / r * (['USD', 'EUR'].includes(x.currency) ? 0.9985 : 1))
    const result = round(total - pool.cost * (shares / pool.shares))
    cash[account] += total
    trades.push({ t, id: trades.length, account, ticker, side: 'sell', shares, amount: total, result })
    transactions.push({ date: stamp(t), account, type, ticker, shares, price_native: price, currency: x.currency, exchange_rate: r, total_gbp: total, result_gbp: result })
  }
  // Both sides of a move between accounts have the same time
  const moveAll = (iso, time) => at(iso, time, (t) => {
    const x = Math.floor(cash.invest * 100 + 1e-6) / 100
    pay('invest', -x)(t)
    pay('isa', x)(t)
  })
  const spread = (iso, h, m, runs) => runs.forEach((run, i) => at(iso, clock(h, m + Math.floor(i / 20), 2 + (i % 20) * 2), run))

  // Invest, first period: a pie of many small holdings, topped up now and then
  const usTickers = instruments.filter((x) => x.currency === 'USD').map((x) => x.ticker)
  const pie = shuffled(usTickers).slice(0, 52).concat('GWET', 'HLDM', 'OSTRd')
  const weight = Object.fromEntries(pie.map((t) => [t, between(0.4, 2.1)]))
  const totalWeight = Object.values(weight).reduce((a, b) => a + b, 0)
  for (const [iso, amount] of [['2023-03-14', 1500], ['2023-05-09', 650], ['2023-08-22', 1250], ['2023-11-07', 400]]) {
    at(iso, '08:12:09', pay('invest', amount))
    spread(iso, 14, 31, pie.map((t) => buy('invest', t, amount * 0.985 * weight[t] / totalWeight)))
  }
  at('2023-09-19', '15:02:41', sell('invest', pie[7]))
  at('2023-12-05', '09:44:10', pay('invest', 900))
  for (const [i, [t, gbp]] of [['GWET', 380], ['CRVN', 210], ['NXTG', 190], ['VXLRd', 115]].entries()) at('2023-12-05', clock(14, 40 + i, 17), buy('invest', t, gbp))
  // Everything sold on one day, and paid out
  at('2024-02-20', '14:35:00', (t) => pools('invest').forEach((p, i) => sell('invest', p.ticker)(t + i * 3000)))
  at('2024-02-22', '10:20:33', (t) => pay('invest', -Math.floor(cash.invest * 100 + 1e-6) / 100)(t))

  // Invest, second period: fewer, larger positions, often traded in groups
  const reopened = '2024-04-23'
  for (const [iso, amount] of [[reopened, 3200], ['2024-06-11', 1800], ['2024-07-09', 750], ['2024-09-03', 1400], ['2024-10-22', 2600], ['2024-12-10', 600], ['2025-01-21', 1900], ['2025-03-18', 850], ['2025-04-15', 1300], ['2025-06-24', 2100], ['2025-08-05', 450]]) at(iso, '07:48:26', pay('invest', amount))
  const favourites = shuffled(usTickers).slice(0, 19).concat('GWET', 'NXTG', 'VXLRd', 'KSTR', 'HLDM', 'PEAT', 'GLDB')
  for (const [iso, count, each] of [[reopened, 9, 230], ['2024-05-14', 5, 130], ['2024-06-11', 8, 190], ['2024-07-09', 6, 125], ['2024-09-03', 9, 140], ['2024-10-22', 9, 260], ['2024-12-10', 6, 95], ['2025-01-21', 8, 210], ['2025-03-18', 7, 120], ['2025-04-15', 8, 150], ['2025-06-24', 9, 215], ['2025-08-05', 5, 85], ['2025-08-27', 3, 180]]) {
    spread(iso, 14, 33, shuffled(favourites).slice(0, count).map((t) => buy('invest', t, round(each * between(0.75, 1.25), 0))))
  }
  for (const [i, [iso, count, type]] of [['2024-05-30', 1], ['2024-07-02', 2], ['2024-08-13', 2], ['2024-10-02', 1, 'Stop sell'], ['2024-11-19', 3], ['2025-02-11', 3], ['2025-04-03', 2, 'Limit sell'], ['2025-05-20', 3], ['2025-07-15', 2]].entries()) {
    at(iso, clock(15, 6 + i, 12), (t) => shuffled(pools('invest')).slice(0, count).forEach((p, k) => sell('invest', p.ticker, rnd() < 0.6 ? 1 : 0.5, type)(t + k * 41000)))
  }
  // Wound down in five steps, with the money moved to the ISA each time
  for (const [iso, part] of [['2025-10-14', 0.35], ['2025-11-04', 0.45], ['2025-12-02', 0.5], ['2026-01-13', 0.7], ['2026-02-17', 1]]) {
    at(iso, '14:41:20', (t) => { const own = pools('invest'); own.slice(0, Math.ceil(own.length * part)).forEach((p, i) => sell('invest', p.ticker)(t + i * 4000)) })
    moveAll(iso, '16:20:45')
  }
  const closed = isoToT('2026-02-17')

  // ISA: mostly funds, with a few shares, some of them sold again
  for (const [iso, amount] of [['2026-01-27', 2500], ['2026-03-10', 1200], ['2026-04-08', 7500], ['2026-05-27', 1500], ['2026-06-30', 800], ['2026-08-18', 1750], ['2026-09-22', 1100], ['2026-10-27', 2200], ['2026-12-01', 950]]) at(iso, '08:05:31', pay('isa', amount))
  for (const [iso, time, ticker, part] of [ // part of the cash there is
    ['2025-10-15', '08:31:07', 'GWET', 0.7], ['2025-10-15', '14:36:22', 'CRVN', 0.5], ['2025-10-16', '09:15:40', 'KSTR', 0.6],
    ['2025-11-05', '08:22:51', 'GWET', 0.55], ['2025-11-05', '08:25:13', 'NXTG', 0.5], ['2025-11-06', '14:52:30', 'LUMT', 0.55],
    ['2025-12-03', '09:02:18', 'EMKT', 0.35], ['2025-12-03', '15:11:44', 'PYRN', 0.4], ['2025-12-04', '08:40:09', 'HLDM', 0.45],
    ['2026-01-14', '08:17:36', 'GWET', 0.8], ['2026-01-14', '14:44:58', 'VXLRd', 0.4], ['2026-01-28', '14:33:15', 'RKTM', 0.4], ['2026-01-28', '14:39:03', 'USLC', 0.75],
    ['2026-03-11', '08:12:49', 'GLDB', 0.5], ['2026-03-11', '14:48:21', 'MDRA', 0.45],
    ['2026-04-09', '08:09:55', 'GWET', 0.6], ['2026-04-09', '08:14:37', 'EMKT', 0.4], ['2026-04-10', '14:57:02', 'KRYP', 0.45], ['2026-04-21', '15:20:19', 'QBRX', 0.4],
    ['2026-05-28', '14:35:46', 'CRVN', 0.55], ['2026-06-02', '08:33:28', 'GWET', 0.7], ['2026-07-01', '08:20:12', 'NXTG', 0.6], ['2026-07-08', '14:41:57', 'STRW', 0.55],
    ['2026-08-19', '08:27:34', 'GWET', 0.5], ['2026-08-19', '15:04:08', 'OILW', 0.4], ['2026-09-23', '08:18:53', 'USLC', 0.65],
    ['2026-10-28', '08:11:26', 'GWET', 0.6], ['2026-10-28', '14:38:40', 'LUMT', 0.4], ['2026-12-02', '08:16:05', 'GWET', 0.75],
  ]) at(iso, time, buy('isa', ticker, () => cash.isa * part))
  for (const [iso, time, ticker, part, type] of [
    ['2026-02-24', '15:12:29', 'PYRN', 1], ['2026-04-20', '14:50:11', 'RKTM', 0.5], ['2026-05-26', '15:33:42', 'HLDM', 1], ['2026-06-09', '14:46:20', 'MDRA', 1],
    ['2026-07-07', '15:02:33', 'QBRX', 1, 'Limit sell'], ['2026-08-11', '14:55:48', 'RKTM', 1], ['2026-09-15', '09:37:17', 'KSTR', 0.4, 'Limit sell'], ['2026-10-13', '15:21:06', 'STRW', 1], ['2026-11-17', '15:08:51', 'OILW', 1],
  ]) at(iso, time, sell('isa', ticker, part, type))

  // Dividends: every quarter, at each instrument's own yield
  const distributions = []
  for (const x of instruments.filter((i) => i.yield)) {
    for (let q = 0; q < 16; q++) {
      let t = Date.UTC(2023, q * 3 + x.payMonth, x.payDay)
      while (t > FIRST && !index.has(t)) t -= DAY
      if (t <= FIRST || t > LAST) continue
      const perShare = round(quote(x.ticker, t) * x.yield / 4, 5)
      distributions.push({ date: tToIso(t), ticker: x.ticker, amount_native: perShare })
      // Paid to whoever held it two weeks before
      events.push({ t: t + (46800 + Math.floor(rnd() * 7200)) * 1000, n: order++, run: (when) => {
        for (const account of ['invest', 'isa']) {
          if (account === 'invest' && when > closed) continue
          const held = accountPools(trades.filter((s) => s.account === account && s.ticker === x.ticker && s.t < when - 14 * DAY))[0]?.shares
          const gross = (held ?? 0) * perShare / rate(x.currency, when)
          const tax = round(gross * (x.currency === 'USD' ? 0.15 : x.currency === 'EUR' ? 0.2 : 0))
          const amount = round(gross - tax)
          if (amount < 0.01) continue
          cash[account] += amount
          // The sync doesn't get the tax, so the newest rows don't have it
          dividends.push({ date: stamp(when), account, ticker: x.ticker, amount_gbp: amount, withholding_tax_gbp: when > isoToT('2026-10-01') ? '' : tax })
        }
      } })
    }
  }
  events.sort((a, b) => a.t - b.t || a.n - b.n)

  const value = (account, t) => cash[account] + pools(account).reduce((s, p) => s + p.shares * quote(p.ticker, t) / rate(byTicker[p.ticker].currency, t), 0)
  let k = 0
  for (let t = FIRST; t <= LAST; t += DAY) {
    // A few pence of interest on Invest cash, soon after midnight
    const earned = round(cash.invest * 0.042 / 365)
    if (earned >= 0.01) {
      cash.invest += earned
      interest.push({ date: stamp(t + (3700 + Math.floor(rnd() * 3600)) * 1000), account: 'invest', amount_gbp: earned })
    }
    for (; k < events.length && events[k].t < t + DAY; k++) events[k].run(events[k].t)
    // Recorded values start with the second period. Some days are missing, and most were
    // recorded at another time than the close
    if (t >= isoToT(reopened) && index.has(t) && (rnd() > 0.07 || t === LAST)) {
      const bySync = t > isoToT('2026-11-27')
      const total = round((value('invest', t) + value('isa', t)) * (bySync ? 1 : 1 + 0.0025 * normal()))
      const invested = round(deposits.filter((d) => d.date >= reopened).reduce((s, d) => s + d.amount_gbp, 0))
      snapshots.push({ date: tToIso(t), invested_gbp: invested, total_value_gbp: total, by_sync: bySync ? 1 : 0 })
    }
    for (const a of ['invest', 'isa']) if (cash[a] < -0.005) throw new Error(`${a} is overdrawn on ${tToIso(t)}`)
  }

  // SIPP: the holdings on a few days, as another provider's file lists them
  const then = isoToT('2025-05-01')
  const sipp = [['GWET', 31000, 0.83], ['OSTRd', 3900, 1.04], ['HXGN', 2700, 0.94]] // ticker, worth in May 2025, cost compared with that
    .map(([ticker, gbp, costPart]) => [ticker, Math.round(gbp * rate(byTicker[ticker].currency, then) / quote(ticker, then)), costPart])
  const files = ['2026-06-30', '2026-07-31', '2026-08-28', '2026-09-30', '2026-10-30', '2026-11-30', DEMO_TODAY].map((iso, i) => {
    const t = isoToT(iso), [y, m, d] = iso.split('-').map(Number)
    const date = `${d}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]}-${y % 100}`
    const lines = sipp.map(([ticker, first, costPart], j) => {
      const x = byTicker[ticker], r = rate(x.currency, t), price = quote(ticker, t)
      const extra = j ? 0 : 6 * i // a monthly contribution buys more of the fund
      const v = round((first + extra) * price / r)
      const cost = round(first * quote(ticker, then) / rate(x.currency, then) * costPart + extra * quote(ticker, isoToT('2026-07-31')) / r)
      const market = { USD: 'NASDAQ', EUR: 'XETRA', GBP: 'LSE' }[x.currency]
      return [`${x.name} (${market}:${ticker})`, first + extra, price, v, cost, round(v - cost), x.currency, r, date, 'SIPP', ticker]
    })
    const left = round(5310 + 41.37 * i)
    lines.push(['Cash GBP', left, 1, left, left, 0, 'GBP', 1, date, 'SIPP', ''])
    return { name: `sipp/${iso}.csv`, text: ['Investment,Quantity,Price,Value (£),Cost (£),Change (£),Valuation currency,Exchange rate,Date,Portfolio,Ticker', ...lines.map((l) => l.join(','))].join('\n') + '\n' }
  })
  distributions.sort((a, b) => a.date.localeCompare(b.date) || a.ticker.localeCompare(b.ticker))
  return { deposits, transactions, dividends, interest, snapshots, distributions, files }
}

// Returns { file name: text }
export function makeDemoFiles() {
  state = SEED
  const instruments = makeInstruments()
  const market = makePrices(instruments)
  const { files, ...tables } = simulate(instruments, market)
  const csv = (rows, columns = Object.keys(rows[0])) => [columns.join(','), ...rows.map((r) => columns.map((c) => r[c]).join(','))].join('\n') + '\n'
  const dated = (rows) => rows.map(({ t, ...r }) => ({ date: tToIso(t), ...r }))
  return {
    'instruments.csv': csv(instruments, ['ticker', 'name', 'isin', 't212_ticker', 'currency', 'type', 'sector', 'industry', 'region', 'asset_class']),
    'prices.csv': csv(dated(market.prices)),
    'exchange-rates.csv': csv(dated(market.rates)),
    ...Object.fromEntries(Object.entries(tables).map(([name, rows]) => [`${name}.csv`, csv(rows)])),
    ...Object.fromEntries(files.map((f) => [f.name, f.text])),
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [name, text] of Object.entries(makeDemoFiles())) {
    const file = path.join(DEMO_DATA, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text)
    console.log(`data/demo/${name}: ${text.split('\n').length - 2} rows`)
  }
}
