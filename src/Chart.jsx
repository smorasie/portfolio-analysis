import { useEffect, useId, useRef, useState } from "react";
import { DAY, valueAt } from "../shared/benchmark.js";
import { allTimes, dateTicks, nearest, niceTicks, stackSeries } from "../shared/chart.js";
import { SURF, SURF2, BOR, TXT, TXT2, TXT3 } from "./theme";

const GREEN = "#34D399", RED = "#F87171";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const fullDay = (t) => { const d = new Date(t); return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const axisDay = (t, long) => { const d = new Date(t); return long ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
const pad = { left: 58, right: 14, top: 12, bottom: 26 };

function Key({ color, dash, block }) {
  return block
    ? <span style={{ width: 10, height: 10, borderRadius: 2, background: color, flexShrink: 0 }} />
    : <span style={{ width: 14, borderTop: `2px ${dash ? "dotted" : "solid"} ${color}`, flexShrink: 0 }} />;
}

// The one chart over time used everywhere.
//   series:  [{ id, name, color, points: [{ t, v }], ended?, dash?, step?, note? }]
//   kind:    "lines", "stacked" (areas on top of each other), or "signed" (one series,
//            green above 0 and red below)
//   fmtY / fmtTip: numbers on the axis / in the details
//   details: (t) => [{ name, value, color? }], the rows shown for a day instead of one per series
//   domain:  { from, to } to show, if it isn't just the data
// Point at it, touch it, or use the arrow keys for a day's details. With several series,
// clicking a name hides or shows it.
export default function Chart({ series, kind = "lines", fmtY, fmtTip = fmtY, details, domain, height = 280, label = "Chart" }) {
  const uid = useId().replace(/:/g, "");
  const box = useRef(null);
  const [width, setWidth] = useState(900);
  const [hover, setHover] = useState(null);  // the day pointed at
  const [hidden, setHidden] = useState([]);  // ids
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(([e]) => setWidth(Math.max(280, Math.round(e.contentRect.width))));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const visible = series.filter((s) => !hidden.includes(s.id));
  const shown = visible.length ? visible : series;
  const stacked = kind === "stacked", signed = kind === "signed";
  const times = allTimes(shown);
  const enough = times.length > 1;
  const stack = stacked && enough ? stackSeries(shown) : null;

  const t0 = domain?.from ?? times[0], t1 = domain?.to ?? times.at(-1), span = t1 - t0 || 1;
  const values = stack ? stack.totals : shown.flatMap((s) => s.points.map((p) => p.v));
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
  const min = ticks[0], max = ticks.at(-1);
  const iW = width - pad.left - pad.right, iH = height - pad.top - pad.bottom;
  const x = (t) => pad.left + ((t - t0) / span) * iW;
  const y = (v) => pad.top + ((max - v) / (max - min || 1)) * iH;
  const at = (t, v) => `${x(t).toFixed(1)},${y(v).toFixed(1)}`;
  const long = span > 75 * DAY;

  // Days missing for over a week are drawn dashed
  const path = (s) => {
    const solid = [], dashed = [];
    s.points.forEach((p, i) => {
      const q = s.points[i - 1];
      if (!q) solid.push(`M${at(p.t, p.v)}`);
      else if (s.step) solid.push(`L${at(p.t, q.v)} L${at(p.t, p.v)}`);
      else if (p.t - q.t > 7 * DAY) { dashed.push(`M${at(q.t, q.v)} L${at(p.t, p.v)}`); solid.push(`M${at(p.t, p.v)}`); }
      else solid.push(`L${at(p.t, p.v)}`);
    });
    return { solid: solid.join(" "), dashed: dashed.join(" ") };
  };
  const outline = (s) => s.points.map((p, i) => (i && s.step ? `L${at(p.t, s.points[i - 1].v)} ` : "") + `${i ? "L" : "M"}${at(p.t, p.v)}`).join(" ");
  const area = (s) => `${outline(s)} L${at(s.points.at(-1).t, 0)} L${at(s.points[0].t, 0)} Z`;

  // One day of data has no width, so it is drawn as a narrow bar at its edge
  const layers = stack?.layers.map((l, i) => {
    const on = stack.times.map((t, k) => k).filter((k) => l.high[k] - l.low[k] > 1e-9);
    if (!on.length) return null;
    const a = Math.max(0, on[0]), b = Math.min(stack.times.length - 1, on.at(-1) + (shown[i].ended ? 1 : 0));
    const k = Array.from({ length: b - a + 1 }, (_, n) => a + n);
    const top = k.map((n) => at(stack.times[n], l.high[n])), low = k.map((n) => at(stack.times[n], l.low[n])).reverse();
    if (k.length > 1) return { ...l, line: `M${top.join(" L")}`, fill: `M${top.join(" L")} L${low.join(" L")} Z` };
    const right = Math.min(x(stack.times[a]) + 4, pad.left + iW + 4), yTop = y(l.high[a]).toFixed(1), yLow = y(l.low[a]).toFixed(1);
    return { ...l, line: `M${right - 8},${yTop} L${right},${yTop}`, fill: `M${right - 8},${yTop} L${right},${yTop} L${right},${yLow} L${right - 8},${yLow} Z` };
  });

  const day = hover !== null && enough ? times[nearest(times, hover)] : null;
  const point = (e) => {
    const r = box.current.getBoundingClientRect();
    setHover(t0 + ((e.clientX - r.left - pad.left) / iW) * span);
  };
  const key = (e) => {
    const i = day === null ? times.length - 1 : times.indexOf(day);
    const to = { ArrowLeft: i - (day === null ? 0 : 1), ArrowRight: i + 1, Home: 0, End: times.length - 1 }[e.key];
    if (e.key === "Escape") setHover(null);
    if (to === undefined) return;
    e.preventDefault();
    setHover(times[Math.min(times.length - 1, Math.max(0, to))]);
  };
  // A series has no value before it starts or after it ended
  const valueOn = (s, t) => (s.ended && t > s.points.at(-1)?.t ? null : valueAt(s.points.map((p) => ({ t: p.t, value: p.v })), t)?.value ?? null);
  const dayIndex = stack && day !== null ? stack.times.indexOf(day) : -1;
  const total = dayIndex >= 0 ? stack.totals[dayIndex] : null;
  const rows = day === null ? []
    : details ? details(day)
    : stacked
      ? [...shown.map((s, i) => {
        const v = valueOn(s, day) === null ? null : stack.layers[i].high[dayIndex] - stack.layers[i].low[dayIndex];
        return { name: s.name, color: s.color, value: v === null ? "—" : `${fmtTip(v)}${total > 0 ? ` · ${((v / total) * 100).toFixed(0)}%` : ""}` };
      }).reverse(), ...(shown.length > 1 ? [{ name: "Total", value: fmtTip(total), strong: true }] : [])]
      : shown.map((s) => { const v = valueOn(s, day); return { name: s.name, color: s.color, dash: s.dash, value: v === null ? "—" : fmtTip(v) }; });
  const dots = day === null ? []
    : stacked ? stack.layers.map((l, i) => ({ id: l.id, color: shown[i].color, v: l.high[dayIndex], on: valueOn(shown[i], day) !== null })).filter((d) => d.on)
    : shown.map((s) => ({ id: s.id, v: valueOn(s, day), color: signed ? (valueOn(s, day) < 0 ? RED : GREEN) : s.color })).filter((d) => d.v !== null);
  const zero = Math.min(1, Math.max(0, (y(0) - pad.top) / iH));
  const dayX = day === null ? 0 : x(day);

  return (
    <div style={{ textAlign: "left" }}>
      {series.length > 1 && (
        <div style={{ display: "flex", gap: "4px 8px", flexWrap: "wrap", marginBottom: 8, marginLeft: -8 }}>
          {series.map((s) => {
            const off = hidden.includes(s.id) && visible.length > 0;
            return (
              <button key={s.id} aria-pressed={!off} title={off ? `Show ${s.name}` : `Hide ${s.name}`}
                onClick={() => setHidden(off ? hidden.filter((h) => h !== s.id) : shown.length > 1 ? [...hidden, s.id] : [])}
                style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: TXT2, background: "transparent", border: "none", borderRadius: 6, padding: "3px 8px", cursor: "pointer", opacity: off ? 0.45 : 1, textDecoration: off ? "line-through" : "none" }}>
                <Key color={s.color} dash={s.dash} block={stacked} />{s.name}
                {s.note && <b style={{ color: TXT, fontWeight: 600 }}>{s.note}</b>}
              </button>
            );
          })}
        </div>
      )}
      <div ref={box} tabIndex={0} role="group" aria-label={`${label}. Use the left and right arrow keys for each day's details.`}
        style={{ position: "relative", height, touchAction: "pan-y", borderRadius: 8 }}
        onPointerMove={point} onPointerDown={point} onPointerLeave={() => setHover(null)} onKeyDown={key} onBlur={() => setHover(null)}>
        {!enough && <div style={{ height, display: "flex", alignItems: "center", justifyContent: "center", color: TXT2, fontSize: 13 }}>Not enough data for these dates</div>}
        {enough && (
          <svg width={width} height={height} aria-hidden="true" style={{ display: "block", overflow: "visible" }}>
            {signed && (
              <defs>
                {[["line", 1, 1], ["area", 0.28, 0.04]].map(([name, far, near]) => (
                  <linearGradient key={name} id={`${uid}-${name}`} gradientUnits="userSpaceOnUse" x1="0" y1={pad.top} x2="0" y2={pad.top + iH}>
                    <stop offset={0} stopColor={GREEN} stopOpacity={far} /><stop offset={zero} stopColor={GREEN} stopOpacity={near} />
                    <stop offset={zero} stopColor={RED} stopOpacity={near} /><stop offset={1} stopColor={RED} stopOpacity={far} />
                  </linearGradient>
                ))}
              </defs>
            )}
            {ticks.map((v) => (
              <g key={v}>
                <line x1={pad.left} y1={y(v)} x2={width - pad.right} y2={y(v)} stroke={v === 0 ? TXT3 : BOR} />
                <text x={pad.left - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill={TXT2}>{fmtY(v)}</text>
              </g>
            ))}
            {dateTicks(t0, t1, Math.max(2, Math.min(8, Math.floor(iW / 80)))).map((t) => (
              <text key={t} x={x(t)} y={height - 7} textAnchor={x(t) < pad.left + 24 ? "start" : x(t) > width - pad.right - 24 ? "end" : "middle"} fontSize={11} fill={TXT2}>{axisDay(t, long)}</text>
            ))}
            {layers?.map((l, i) => l && (
              <g key={l.id}>
                <path d={l.fill} fill={shown[i].color} fillOpacity={0.5} />
                <path d={l.line} fill="none" stroke={shown[i].color} strokeWidth={2} strokeLinejoin="round" />
              </g>
            ))}
            {!stacked && shown.map((s) => {
              if (!s.points.length) return null;
              const { solid, dashed } = path(s), end = s.points.at(-1);
              const stroke = signed ? `url(#${uid}-line)` : s.color;
              return (
                <g key={s.id}>
                  {shown.filter((q) => !q.dash).length === 1 && !s.dash && <path d={area(s)} fill={signed ? `url(#${uid}-area)` : s.color} fillOpacity={signed ? 1 : 0.12} />}
                  <path d={solid} fill="none" stroke={stroke} strokeWidth={s.dash ? 1.5 : 2} strokeDasharray={s.dash} strokeLinejoin="round" />
                  {dashed && <path d={dashed} fill="none" stroke={stroke} strokeWidth={1.5} strokeDasharray="5 4" opacity={0.7} />}
                  {!s.dash && <circle cx={x(end.t)} cy={y(end.v)} r={4} fill={signed ? (end.v < 0 ? RED : GREEN) : s.color} stroke={SURF} strokeWidth={2} />}
                </g>
              );
            })}
            {day !== null && <line x1={dayX} y1={pad.top} x2={dayX} y2={pad.top + iH} stroke={TXT2} />}
            {dots.map((d) => <circle key={d.id} cx={dayX} cy={y(d.v)} r={4.5} fill={d.color} stroke={SURF} strokeWidth={2} />)}
          </svg>
        )}
        {day !== null && (
          <div role="status" style={{ position: "absolute", top: 6, left: dayX, transform: dayX > width * 0.55 ? "translateX(calc(-100% - 12px))" : "translateX(12px)", background: SURF2, border: `1px solid ${TXT3}`, borderRadius: 8, padding: "8px 11px", fontSize: 12, lineHeight: 1.6, pointerEvents: "none", whiteSpace: "nowrap", zIndex: 3, boxShadow: "0 6px 20px rgba(0,0,0,0.35)" }}>
            <div style={{ color: TXT2, marginBottom: 3 }}>{fullDay(day)}</div>
            {rows.map((r, i) => (
              <div key={i} style={{ display: "flex", gap: 16, justifyContent: "space-between", alignItems: "center", ...(r.strong && { borderTop: `1px solid ${TXT3}`, marginTop: 3, paddingTop: 3 }) }}>
                <span style={{ color: TXT2, display: "flex", alignItems: "center", gap: 7 }}>{r.color && <Key color={r.color} dash={r.dash} />}{r.name}</span>
                <span style={{ color: TXT, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{r.value}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
