import { useEffect, useMemo, useState } from "react";
import { windowOf } from "../shared/chart.js";
import Chart from "./Chart";
import ChartCard, { Toggle } from "./ChartCard";
import { netFlowsTo, periodStats, twrSeries } from "../shared/benchmark.js";
import { SURF, SURF2, BOR, TXT, TXT2, TXT3, ACC } from "./theme";
import { axisGbp, axisPct } from "./format";

const YOU = ACC, BENCH = "#C084FC", GREEN = "#34D399", RED = "#F87171";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const VIEWS = [["value", "Value"], ["earnings", "Earnings"], ["return", "Return %"]];
const MODES = [
  ["deposits", "Invest each deposit", "Every deposit buys the benchmark on the day it arrived: what if all your money had gone into it?"],
  ["trades", "Copy my trades", "Each of your buys spends the same £ on the benchmark and each sell sells the same £ of it: same timing, different instrument."],
];

const card = { background: SURF, borderRadius: 14, padding: "1.1rem 1.25rem", border: `1px solid ${BOR}`, marginBottom: 14, textAlign: "left" };
const gbp = (n, d = 0) => n == null || !isFinite(n) ? "—" : (n < 0 ? "-" : "") + "£" + Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d });
const signedGbp = (n) => n == null || !isFinite(n) ? "—" : (n >= 0 ? "+" : "") + gbp(n);
const pct = (r) => r == null || !isFinite(r) ? "—" : `${r >= 0 ? "+" : ""}${(r * 100).toFixed(2)}%`;
const fmtDay = (t) => { const d = new Date(t); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`; };

export default function BenchmarkTab() {
  const [options, setOptions] = useState(null);
  // { ticker } for one of your instruments, or { t212, name } for any Trading 212 instrument
  const [choice, setChoice] = useState(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState({ q: "", results: [] });
  const [mode, setMode] = useState("deposits");
  const [period, setPeriod] = useState("All");
  const [view, setView] = useState("earnings");
  // The latest answer, and which request it belongs to
  const [result, setResult] = useState({ key: null, data: null, error: null });
  const [optionsError, setOptionsError] = useState(null);
  const choiceKey = choice ? (choice.ticker ? `h:${choice.ticker}` : `t:${choice.t212}`) : null;
  const key = choiceKey ? `${choiceKey}|${mode}` : null;
  const loading = key !== null && result.key !== key;
  const data = result.data;
  const error = optionsError ?? (loading ? null : result.error);

  useEffect(() => {
    fetch("/api/benchmark/options").then((r) => r.json()).then((o) => { setOptions(o); setChoice(o.default ?? null); })
      .catch((e) => setOptionsError(`Could not load the instrument list: ${e.message}`));
  }, []);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const [c, m] = key.split("|");
    const param = c.startsWith("h:") ? `ticker=${encodeURIComponent(c.slice(2))}` : `t212=${encodeURIComponent(c.slice(2))}`;
    fetch(`/api/benchmark?${param}&mode=${m}`)
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || `Server returned ${r.status}`); return j; })
      .then((j) => { if (!cancelled) setResult({ key, data: j, error: null }); })
      .catch((e) => { if (!cancelled) setResult({ key, data: null, error: e.message }); });
    return () => { cancelled = true; };
  }, [key]);

  // Search all Trading 212 instruments as you type
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch(`/api/benchmark/search?q=${encodeURIComponent(q)}`).then((r) => r.json())
        .then((j) => { if (!cancelled) setFound({ q, results: j.results ?? [] }); })
        .catch(() => { if (!cancelled) setFound({ q, results: [] }); });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query]);
  const results = query.trim().length >= 2 && found.q === query.trim() ? found.results : [];
  const pick = (c) => { setChoice(c); setQuery(""); };

  const view_ = useMemo(() => {
    if (!data) return null;
    const { flows, actual, actualFlows, series, latest } = data;
    const { from, to } = windowOf(period, { first: data.from, last: data.to });
    const inception = from <= flows[0].t;
    const you = periodStats(actual, flows, from, to, { twrFlows: actualFlows, end: latest });
    const bench = periodStats(series, flows, from, to);
    if (!you || !bench) return { from, you, bench, lines: [] };

    const startT = Math.min(you.startT, bench.startT);
    // Earnings since the start of the period: value change minus money put in
    // Your line uses the money in recorded with each snapshot, so a deposit that arrived
    // after that day's snapshot doesn't show as a one-day loss
    const earnings = (points, s, f) => {
      const base = inception ? 0 : s.startValue - netFlowsTo(f, s.startT);
      const out = inception ? [{ t: s.startT, v: 0 }] : [];
      for (const p of points) if (p.t >= s.startT && p.t <= to) out.push({ t: p.t, v: p.value - netFlowsTo(f, p.t) - base });
      return out;
    };
    const values = (points, s) => points.filter((p) => p.t >= s.startT && p.t <= to).map((p) => ({ t: p.t, v: p.value }));
    const returns = (points, f) => twrSeries(points, f, from, to).map((p) => ({ t: p.t, v: p.cum * 100 }));
    const name = data.benchmark.name;

    let lines;
    if (view === "earnings") lines = [{ id: "you", name: "You", color: YOU, points: earnings(actual, you, actualFlows) }, { id: "benchmark", name, color: BENCH, points: earnings(series, bench, flows) }];
    else if (view === "return") lines = [{ id: "you", name: "You", color: YOU, points: returns(actual, actualFlows) }, { id: "benchmark", name, color: BENCH, points: returns(series, flows) }];
    else {
      const dep = [{ t: startT, v: netFlowsTo(flows, startT) }];
      for (const f of flows) if (f.t > startT && f.t <= to) { dep.push({ t: f.t, v: dep.at(-1).v }); dep.push({ t: f.t, v: netFlowsTo(flows, f.t) }); }
      dep.push({ t: to, v: netFlowsTo(flows, to) });
      lines = [{ id: "money", name: "Money in", color: TXT3, points: dep, dash: "2 3" }, { id: "you", name: "You", color: YOU, points: values(actual, you) }, { id: "benchmark", name, color: BENCH, points: values(series, bench) }];
    }
    return { from, you, bench, lines };
  }, [data, period, view]);

  const fmtY = view === "return" ? axisPct : axisGbp;
  const b = data?.benchmark;
  const you = view_?.you, bench = view_?.bench;
  const ahead = you && bench ? you.gain - bench.gain : null;

  return (
    <div>
      <div style={card}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 600, color: TXT }}>Benchmark</div>
            <div style={{ fontSize: 11, color: TXT3, marginTop: 2 }}>Your portfolio against the same money put into one instrument</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end", flex: "1 1 300px", minWidth: 0, maxWidth: 440 }}>
            <label style={{ fontSize: 12, color: TXT2, display: "flex", gap: 8, alignItems: "center", width: "100%" }}>
              Compare with
              <select value={choiceKey ?? ""} disabled={!options} aria-label="Benchmark"
                onChange={(e) => {
                  const v = e.target.value;
                  if (v.startsWith("h:")) pick({ ticker: v.slice(2) });
                  else pick({ t212: v.slice(2), name: e.target.selectedOptions[0]?.textContent });
                }}
                style={{ flex: 1, minWidth: 0, background: SURF2, color: TXT, border: `1px solid ${BOR}`, borderRadius: 8, padding: "6px 8px", fontSize: 13 }}>
                {(options?.suggested ?? []).some((x) => !x.held) && (
                  <optgroup label="Popular benchmarks">
                    {options.suggested.filter((x) => !x.held).map((x) => <option key={x.t212} value={`t:${x.t212}`}>{x.name}</option>)}
                  </optgroup>
                )}
                <optgroup label="Instruments you've held">
                  {(options?.instruments ?? []).map((i) => <option key={i.ticker} value={`h:${i.ticker}`}>{i.name} ({i.ticker})</option>)}
                </optgroup>
                {choice?.t212 && !(options?.suggested ?? []).some((x) => x.t212 === choice.t212) && (
                  <optgroup label="From search"><option value={`t:${choice.t212}`}>{choice.name ?? choice.t212}</option></optgroup>
                )}
              </select>
            </label>
            <div style={{ position: "relative", width: "100%" }}>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="…or search any instrument (name, ticker or ISIN)"
                aria-label="Search instruments" style={{ width: "100%", boxSizing: "border-box", background: SURF2, color: TXT, border: `1px solid ${BOR}`, borderRadius: 8, padding: "6px 8px", fontSize: 12 }} />
              {results.length > 0 && (
                <div style={{ position: "absolute", top: "100%", left: 0, right: 0, marginTop: 4, background: SURF2, border: `1px solid ${BOR}`, borderRadius: 8, zIndex: 5, maxHeight: 280, overflowY: "auto", boxShadow: "0 8px 24px rgba(0,0,0,0.4)" }}>
                  {results.map((r) => (
                    <button key={r.t212_ticker} onClick={() => pick({ t212: r.t212_ticker, name: r.name })}
                      style={{ display: "block", width: "100%", textAlign: "left", padding: "7px 10px", background: "transparent", border: "none", borderBottom: `1px solid ${BOR}`, color: TXT, cursor: "pointer", fontSize: 12 }}>
                      <div style={{ fontWeight: 600 }}>{r.name}</div>
                      <div style={{ color: TXT3, fontSize: 11 }}>{[r.short_name, r.type === "ETF" ? "ETF" : "Stock", r.currency, r.isin].filter(Boolean).join(" · ")}</div>
                    </button>
                  ))}
                </div>
              )}
              {query.trim().length >= 2 && found.q === query.trim() && results.length === 0 && (
                <div style={{ fontSize: 11, color: TXT3, marginTop: 4 }}>No instruments match "{query.trim()}"</div>
              )}
            </div>
          </div>
        </div>
        {options?.warning && <div style={{ fontSize: 11, color: "#FBBF24", marginBottom: 8 }}>⚠ {options.warning}</div>}
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Toggle options={MODES} value={mode} onChange={setMode} color={BENCH} />
          <span style={{ fontSize: 11, color: TXT3, flex: 1, minWidth: 220 }}>{MODES.find((m) => m[0] === mode)[2]}</span>
        </div>
      </div>

      {error && <div style={{ ...card, color: RED, fontSize: 13 }}>{error}</div>}
      {loading && !data && <div style={{ ...card, color: TXT2, fontSize: 13 }}>Loading prices… The first time can take a few seconds.</div>}

      {data && view_ && (
        <>
          {you && bench && (
            <div style={{ ...card, borderColor: (ahead >= 0 ? GREEN : RED) + "55" }}>
              <div style={{ fontSize: 15, fontWeight: 600, color: ahead >= 0 ? GREEN : RED }}>
                {ahead >= 0 ? "You're ahead" : `${b.name} is ahead`} by {gbp(Math.abs(ahead))}
                <span style={{ color: TXT2, fontWeight: 400, fontSize: 13 }}> {period === "All" ? "since your first deposit" : `from ${fmtDay(you.startT)} to ${fmtDay(you.endT)}`}</span>
              </div>
              <div style={{ fontSize: 12, color: TXT2, marginTop: 4 }}>
                {(ahead >= 0) === (you.twr >= bench.twr)
                  ? <>Your investments did {you.twr >= bench.twr ? "better" : "worse"} too: time-weighted return {pct(you.twr)} for you vs {pct(bench.twr)}.</>
                  : <>But your investments did {you.twr >= bench.twr ? "better" : "worse"}: time-weighted return {pct(you.twr)} for you vs {pct(bench.twr)}. The difference in £ comes from when your money was invested, not from the picks themselves.</>}
                {loading && <span style={{ color: TXT3 }}> · updating…</span>}
              </div>

              <div style={{ overflowX: "auto", marginTop: 12 }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                  <thead>
                    <tr style={{ color: TXT3, textAlign: "right" }}>
                      <th style={{ textAlign: "left", fontWeight: 500, padding: "6px 8px" }}>{fmtDay(you.startT)} – {fmtDay(you.endT)}</th>
                      <th style={{ fontWeight: 500, padding: "6px 8px", color: YOU }}>You</th>
                      <th style={{ fontWeight: 500, padding: "6px 8px", color: BENCH }}>{b.name}</th>
                      <th style={{ fontWeight: 500, padding: "6px 8px" }}>Difference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ["Value now", you.endValue, bench.endValue, gbp, true],
                      ["Money in", you.moneyIn, bench.moneyIn, gbp, false],
                      ["Gain", you.gain, bench.gain, signedGbp, true],
                      ["Time-weighted return", you.twr, bench.twr, pct, true, "How your investments did, whatever the timing and size of your deposits. Use this to judge your picks."],
                      ...(you.twrYearly != null ? [["   per year", you.twrYearly, bench.twrYearly, pct, true]] : []),
                      ["Money-weighted return, per year", you.mwrYearly, bench.mwrYearly, pct, true, "Your own yearly rate of return (XIRR), including when and how much you deposited."],
                      ["   over the period", you.mwrPeriod, bench.mwrPeriod, pct, true],
                    ].map(([label, a, c, f, diff, help]) => {
                      const d = diff && a != null && c != null ? a - c : null;
                      return (
                        <tr key={label} style={{ borderTop: `1px solid ${BOR}` }} title={help}>
                          <td style={{ padding: "7px 8px", color: label.startsWith(" ") ? TXT3 : TXT, whiteSpace: "pre" }}>{label}{help && <span style={{ color: TXT3 }}> ⓘ</span>}</td>
                          <td style={{ padding: "7px 8px", textAlign: "right", color: TXT, fontWeight: 600 }}>{f(a)}</td>
                          <td style={{ padding: "7px 8px", textAlign: "right", color: TXT, fontWeight: 600 }}>{f(c)}</td>
                          <td style={{ padding: "7px 8px", textAlign: "right", color: d == null ? TXT3 : d >= 0 ? GREEN : RED }}>
                            {d == null ? "" : f === pct ? `${d >= 0 ? "+" : ""}${(d * 100).toFixed(2)} pts` : signedGbp(d)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <ChartCard title={{ value: "Value over time", earnings: "Earnings over time", return: "Return over time" }[view]}
            subtitle={{ value: "Portfolio value, and the money put in", earnings: "£ gained since the start, after the money put in", return: "Time-weighted return since the start" }[view]}
            views={VIEWS} view={view} onView={setView} choice={period} onChoice={setPeriod} range={{ first: data.from, last: data.to }}>
            <Chart series={view_.lines} fmtY={fmtY} fmtTip={view === "return" ? (v) => pct(v / 100) : (v) => gbp(v, 2)} label="Your portfolio against the benchmark" />
          </ChartCard>

          <div style={card}>
            {data.notes.map((n, i) => <div key={i} style={{ fontSize: 12, color: "#FBBF24", marginBottom: 6 }}>⚠ {n}</div>)}
            <details>
              <summary style={{ fontSize: 13, fontWeight: 600, color: TXT, cursor: "pointer" }}>How this is worked out</summary>
              <div style={{ fontSize: 12, color: TXT2, lineHeight: 1.6, marginTop: 8 }}>
                <p style={{ margin: "0 0 8px" }}><b style={{ color: TXT }}>Your line</b> is rebuilt for each day from your trades, cash and market prices, the same way as the benchmark, so both have every deposit on its real day. It matches your recorded snapshots closely; "Value now", the gain and the money-weighted return use your latest recorded value.</p>
                <p style={{ margin: "0 0 8px" }}><b style={{ color: TXT }}>Time-weighted return</b> measures how the investments performed, removing the effect of deposits. It is the fair way to compare your picks with the benchmark. Each day's return is linked to the next (Modified Dietz where values are missing).</p>
                <p style={{ margin: "0 0 8px" }}><b style={{ color: TXT }}>Money-weighted return</b> (XIRR) is the yearly rate that turns your deposits, on their real dates, into today's value. It includes the effect of when you added money, so it is your own experience as an investor.</p>
                <p style={{ margin: "0 0 8px" }}><b style={{ color: TXT }}>The benchmark</b> uses the same deposits on the same days. {mode === "deposits" ? "Each deposit buys it at that day's closing price (the last close before, on weekends and holidays)." : "Deposits wait as cash; each of your buys and sells is copied in £ on the same day, limited to the cash and holding the benchmark has."}</p>
                {data.demo
                  ? <p style={{ margin: 0 }}><b style={{ color: TXT }}>Prices</b> are made up, like everything in the demo. They are adjusted for dividends, which are treated as reinvested, and converted to GBP at made-up exchange rates.</p>
                  : <p style={{ margin: 0 }}><b style={{ color: TXT }}>Prices</b> come from Yahoo Finance ({b.symbol}, in {b.currency}), updated {new Date(b.pricesUpdated).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}. They are adjusted for dividends, which are treated as reinvested (before any withholding tax), and converted to GBP at each day's exchange rate, without Trading 212's FX fee. Only the instrument's symbol and ISIN are sent to Yahoo.</p>}
              </div>
            </details>
          </div>
        </>
      )}
    </div>
  );
}
