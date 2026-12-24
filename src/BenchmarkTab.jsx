import { useEffect, useMemo, useRef, useState } from "react";
import { DAY, netFlowsTo, periodStats, twrSeries, valueAt } from "../shared/benchmark.js";
import { SURF, SURF2, BOR, TXT, TXT2, TXT3, ACC } from "./theme";

const YOU = ACC, BENCH = "#C084FC", GREEN = "#34D399", RED = "#F87171";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PERIODS = ["1M", "3M", "6M", "1Y", "YTD", "All"];
const VIEWS = [["earnings", "Earnings"], ["value", "Value"], ["return", "Return %"]];
const MODES = [
  ["deposits", "Invest each deposit", "Every deposit buys the benchmark on the day it arrived: what if all your money had gone into it?"],
  ["trades", "Copy my trades", "Each of your buys spends the same £ on the benchmark and each sell sells the same £ of it: same timing, different instrument."],
];

const card = { background: SURF, borderRadius: 14, padding: "1.1rem 1.25rem", border: `1px solid ${BOR}`, marginBottom: 14, textAlign: "left" };
const gbp = (n, d = 0) => n == null || !isFinite(n) ? "—" : (n < 0 ? "-" : "") + "£" + Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d });
const signedGbp = (n) => n == null || !isFinite(n) ? "—" : (n >= 0 ? "+" : "") + gbp(n);
const pct = (r) => r == null || !isFinite(r) ? "—" : `${r >= 0 ? "+" : ""}${(r * 100).toFixed(2)}%`;
const fmtDay = (t) => { const d = new Date(t); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`; };

function Toggle({ options, value, onChange, color = ACC }) {
  return (
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
      {options.map(([key, label, title]) => (
        <button key={key} onClick={() => onChange(key)} title={title} style={{ padding: "4px 11px", fontSize: 12, fontWeight: value === key ? 600 : 400, borderRadius: 8, border: `1px solid ${value === key ? color : BOR}`, background: value === key ? color + "26" : "transparent", color: value === key ? color : TXT2, cursor: "pointer" }}>
          {label}
        </button>
      ))}
    </div>
  );
}

// Several lines over time, with a hover readout. Points: [{ t, v }]. Gaps of over
// a week between a series' points are drawn dashed.
function Chart({ series, fmtY, height = 240 }) {
  const wrap = useRef(null);
  const [hover, setHover] = useState(null);
  const all = series.flatMap((s) => s.points);
  if (all.length < 2) return <div style={{ height, display: "flex", alignItems: "center", justifyContent: "center", color: TXT3, fontSize: 13 }}>Not enough data for this period</div>;
  const W = 640, H = height, pL = 64, pR = 14, pT = 12, pB = 28, iW = W - pL - pR, iH = H - pT - pB;
  const t0 = Math.min(...all.map((p) => p.t)), t1 = Math.max(...all.map((p) => p.t)), span = t1 - t0 || 1;
  const vals = all.map((p) => p.v);
  let min = Math.min(...vals, 0), max = Math.max(...vals, 0);
  if (max - min < 1e-9) max = min + 1;
  const x = (t) => pL + ((t - t0) / span) * iW;
  const y = (v) => pT + ((max - v) / (max - min)) * iH;
  const ticks = Array.from({ length: 5 }, (_, i) => min + (i / 4) * (max - min));
  const paths = (pts) => {
    let solid = "", dashed = "";
    pts.forEach((p, i) => {
      const cmd = `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`;
      if (i === 0) { solid += `M${cmd}`; return; }
      const gap = p.t - pts[i - 1].t > 7 * DAY;
      if (gap) { dashed += `M${x(pts[i - 1].t).toFixed(1)},${y(pts[i - 1].v).toFixed(1)} L${cmd} `; solid += ` M${cmd}`; }
      else solid += ` L${cmd}`;
    });
    return { solid, dashed };
  };
  const onMove = (e) => {
    const r = wrap.current.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const t = Math.round((t0 + ((px - pL) / iW) * span) / DAY) * DAY;
    if (t < t0 || t > t1) return setHover(null);
    setHover({ t, left: (x(t) / W) * 100 });
  };
  // Read from the lines being drawn now, so switching views never shows old values
  const rows = hover && hover.t >= t0 && hover.t <= t1
    ? series.map((s) => ({ name: s.name, color: s.color, p: valueAt(s.points.map((q) => ({ t: q.t, value: q.v })), hover.t) }))
    : null;
  return (
    <div ref={wrap} style={{ position: "relative" }} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ overflow: "visible", display: "block" }}>
        {ticks.map((v, i) => (
          <g key={i}><line x1={pL} y1={y(v)} x2={W - pR} y2={y(v)} stroke={BOR} /><text x={pL - 6} y={y(v) + 4} textAnchor="end" fontSize={10} fill={TXT3}>{fmtY(v)}</text></g>
        ))}
        <line x1={pL} y1={y(0)} x2={W - pR} y2={y(0)} stroke={TXT3} strokeDasharray="3 3" />
        {Array.from({ length: 6 }, (_, i) => (
          <text key={i} x={pL + (i / 5) * iW} y={H - 6} textAnchor={i === 0 ? "start" : i === 5 ? "end" : "middle"} fontSize={10} fill={TXT3}>{fmtDay(t0 + (i / 5) * span)}</text>
        ))}
        {series.map((s) => {
          const { solid, dashed } = paths(s.points);
          return (
            <g key={s.name}>
              <path d={solid} fill="none" stroke={s.color} strokeWidth={s.width ?? 2} strokeDasharray={s.dash} strokeLinejoin="round" />
              {dashed && <path d={dashed} fill="none" stroke={s.color} strokeWidth="1.5" strokeDasharray="5 4" opacity="0.7" />}
              {s.points.length > 0 && !s.dash && <circle cx={x(s.points.at(-1).t)} cy={y(s.points.at(-1).v)} r={3.5} fill={s.color} />}
            </g>
          );
        })}
        {rows && <line x1={x(hover.t)} y1={pT} x2={x(hover.t)} y2={pT + iH} stroke={TXT3} />}
      </svg>
      {rows && (
        <div style={{ position: "absolute", top: 4, left: `${hover.left}%`, transform: hover.left > 60 ? "translateX(calc(-100% - 10px))" : "translateX(10px)", background: SURF2, border: `1px solid ${BOR}`, borderRadius: 8, padding: "6px 9px", fontSize: 11, pointerEvents: "none", whiteSpace: "nowrap", zIndex: 2 }}>
          <div style={{ color: TXT2, marginBottom: 3 }}>{fmtDay(hover.t)}</div>
          {rows.map((r) => (
            <div key={r.name} style={{ display: "flex", gap: 8, justifyContent: "space-between" }}>
              <span style={{ color: r.color }}>{r.name}</span>
              <span style={{ color: TXT, fontWeight: 600 }}>{r.p ? fmtY(r.p.value) : "—"}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function periodFrom(period, to, first) {
  const d = new Date(to);
  if (period === "All") return first;
  if (period === "YTD") return Date.UTC(d.getUTCFullYear(), 0, 1);
  const months = { "1M": 1, "3M": 3, "6M": 6, "1Y": 12 }[period];
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - months, d.getUTCDate());
}

export default function BenchmarkTab({ account }) {
  const [options, setOptions] = useState(null);
  const [choice, setChoice] = useState(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState({ q: "", results: [] });
  const [mode, setMode] = useState("deposits");
  const [period, setPeriod] = useState("All");
  const [view, setView] = useState("earnings");
  // The latest answer, and which request it belongs to
  const [result, setResult] = useState({ key: null, data: null, error: null });
  const [optionsError, setOptionsError] = useState(null);
  const key = choice ? `${choice.ticker}|${mode}` : null;
  const loading = key !== null && result.key !== key;
  const data = result.data;
  const error = optionsError ?? (loading ? null : result.error);

  useEffect(() => {
    fetch(`/api/benchmark/options?account=${account}`).then((r) => r.json()).then((o) => { setOptions(o); setChoice(o.default ?? null); })
      .catch((e) => setOptionsError(`Could not load the instrument list: ${e.message}`));
  }, [account]);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const [ticker, m] = key.split("|");
    fetch(`/api/benchmark?account=${account}&ticker=${encodeURIComponent(ticker)}&mode=${m}`)
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || `Server returned ${r.status}`); return j; })
      .then((j) => { if (!cancelled) setResult({ key, data: j, error: null }); })
      .catch((e) => { if (!cancelled) setResult({ key, data: null, error: e.message }); });
    return () => { cancelled = true; };
  }, [key, account]);

  // Search every instrument as you type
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
    const { flows, actual, actualFlows, series, to, latest } = data;
    const from = periodFrom(period, to, data.from);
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
    if (view === "earnings") lines = [{ name: "You", color: YOU, points: earnings(actual, you, actualFlows) }, { name, color: BENCH, points: earnings(series, bench, flows) }];
    else if (view === "return") lines = [{ name: "You", color: YOU, points: returns(actual, actualFlows) }, { name, color: BENCH, points: returns(series, flows) }];
    else {
      const dep = [{ t: startT, v: netFlowsTo(flows, startT) }];
      for (const f of flows) if (f.t > startT && f.t <= to) { dep.push({ t: f.t, v: dep.at(-1).v }); dep.push({ t: f.t, v: netFlowsTo(flows, f.t) }); }
      dep.push({ t: to, v: netFlowsTo(flows, to) });
      lines = [{ name: "Money in", color: TXT3, points: dep, dash: "2 3", width: 1.5 }, { name: "You", color: YOU, points: values(actual, you) }, { name, color: BENCH, points: values(series, bench) }];
    }
    return { from, you, bench, lines };
  }, [data, period, view]);

  const fmtY = view === "return" ? (v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%` : (v) => `£${(v / 1000).toFixed(1)}k`;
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
          <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end", flex: "1 1 320px", maxWidth: 440 }}>
            <label style={{ fontSize: 12, color: TXT2, display: "flex", gap: 8, alignItems: "center", width: "100%" }}>
              Compare with
              <select value={choice?.ticker ?? ""} disabled={!options} aria-label="Benchmark"
                onChange={(e) => pick([...options.instruments, ...options.others].find((i) => i.ticker === e.target.value))}
                style={{ flex: 1, minWidth: 0, background: SURF2, color: TXT, border: `1px solid ${BOR}`, borderRadius: 8, padding: "6px 8px", fontSize: 13 }}>
                <optgroup label="Instruments you've held">
                  {(options?.instruments ?? []).map((i) => <option key={i.ticker} value={i.ticker}>{i.name} ({i.ticker})</option>)}
                </optgroup>
                {options?.others.length > 0 && (
                  <optgroup label="Others">
                    {options.others.map((i) => <option key={i.ticker} value={i.ticker}>{i.name} ({i.ticker})</option>)}
                  </optgroup>
                )}
              </select>
            </label>
            <div style={{ position: "relative", width: "100%" }}>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="…or search by name, ticker or ISIN"
                aria-label="Search instruments" style={{ width: "100%", boxSizing: "border-box", background: SURF2, color: TXT, border: `1px solid ${BOR}`, borderRadius: 8, padding: "6px 8px", fontSize: 12 }} />
              {results.length > 0 && (
                <div style={{ position: "absolute", top: "100%", left: 0, right: 0, marginTop: 4, background: SURF2, border: `1px solid ${BOR}`, borderRadius: 8, zIndex: 5, maxHeight: 280, overflowY: "auto", boxShadow: "0 8px 24px rgba(0,0,0,0.4)" }}>
                  {results.map((r) => (
                    <button key={r.ticker} onClick={() => pick(r)}
                      style={{ display: "block", width: "100%", textAlign: "left", padding: "7px 10px", background: "transparent", border: "none", borderBottom: `1px solid ${BOR}`, color: TXT, cursor: "pointer", fontSize: 12 }}>
                      <div style={{ fontWeight: 600 }}>{r.name}</div>
                      <div style={{ color: TXT3, fontSize: 11 }}>{[r.ticker, r.asset_class, r.currency, r.isin].filter(Boolean).join(" · ")}</div>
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
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Toggle options={MODES} value={mode} onChange={setMode} color={BENCH} />
          <span style={{ fontSize: 11, color: TXT3, flex: 1, minWidth: 220 }}>{MODES.find((m) => m[0] === mode)[2]}</span>
        </div>
      </div>

      {error && <div style={{ ...card, color: RED, fontSize: 13 }}>{error}</div>}
      {loading && !data && <div style={{ ...card, color: TXT2, fontSize: 13 }}>Loading…</div>}

      {data && view_ && (
        <>
          {you && bench && (
            <div style={{ ...card, borderColor: (ahead >= 0 ? GREEN : RED) + "55" }}>
              <div style={{ fontSize: 15, fontWeight: 600, color: ahead >= 0 ? GREEN : RED }}>
                {ahead >= 0 ? "You're ahead" : `${b.name} is ahead`} by {gbp(Math.abs(ahead))}
                <span style={{ color: TXT2, fontWeight: 400, fontSize: 13 }}> {period === "All" ? "since your first deposit" : `over ${period === "YTD" ? "this year" : `the last ${period}`}`}</span>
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

          <div style={card}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
              <div style={{ display: "flex", gap: 14, alignItems: "center", fontSize: 12 }}>
                {view_.lines.map((l) => <span key={l.name} style={{ display: "flex", alignItems: "center", gap: 6, color: TXT2 }}><span style={{ width: 14, height: 2, background: l.color, display: "inline-block" }} />{l.name}</span>)}
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Toggle options={VIEWS} value={view} onChange={setView} color={GREEN} />
                <Toggle options={PERIODS.map((p) => [p, p])} value={period} onChange={setPeriod} />
              </div>
            </div>
            <Chart series={view_.lines} fmtY={fmtY} />
            <div style={{ fontSize: 11, color: TXT3, marginTop: 6 }}>
              {view === "earnings" ? "£ gained since the start of the period, after the money put in" : view === "value" ? "Portfolio value, and the money put in" : "Time-weighted return since the start of the period"}
              {view_.lines.some((l) => l.points.some((p, i) => i > 0 && p.t - l.points[i - 1].t > 7 * DAY)) && " · Dashed: days without a value"}
            </div>
          </div>

          <div style={card}>
            {data.notes.map((n, i) => <div key={i} style={{ fontSize: 12, color: "#FBBF24", marginBottom: 6 }}>⚠ {n}</div>)}
            <details>
              <summary style={{ fontSize: 13, fontWeight: 600, color: TXT, cursor: "pointer" }}>How this is worked out</summary>
              <div style={{ fontSize: 12, color: TXT2, lineHeight: 1.6, marginTop: 8 }}>
                <p style={{ margin: "0 0 8px" }}><b style={{ color: TXT }}>Your line</b> is rebuilt for each day from your trades, cash and market prices, the same way as the benchmark, so both have every deposit on its real day. It matches your recorded snapshots closely; "Value now", the gain and the money-weighted return use your latest recorded value.</p>
                <p style={{ margin: "0 0 8px" }}><b style={{ color: TXT }}>Time-weighted return</b> measures how the investments performed, removing the effect of deposits. It is the fair way to compare your picks with the benchmark. Each day's return is linked to the next (Modified Dietz where values are missing).</p>
                <p style={{ margin: "0 0 8px" }}><b style={{ color: TXT }}>Money-weighted return</b> (XIRR) is the yearly rate that turns your deposits, on their real dates, into today's value. It includes the effect of when you added money, so it is your own experience as an investor.</p>
                <p style={{ margin: "0 0 8px" }}><b style={{ color: TXT }}>The benchmark</b> uses the same deposits on the same days. {mode === "deposits" ? "Each deposit buys it at that day's closing price (the last close before, on weekends and holidays)." : "Deposits wait as cash; each of your buys and sells is copied in £ on the same day, limited to the cash and holding the benchmark has."}</p>
                <p style={{ margin: 0 }}><b style={{ color: TXT }}>Prices</b> are synthetic daily closes from the local database, in {b.currency}. They are adjusted for dividends, which are treated as reinvested (before any withholding tax).</p>
              </div>
            </details>
          </div>
        </>
      )}
    </div>
  );
}
