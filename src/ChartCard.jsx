import { useId, useState } from "react";
import { isoToT, tToIso } from "../shared/benchmark.js";
import { PERIODS, dateProblem, windowOf } from "../shared/chart.js";
import { SURF, SURF2, BOR, TXT, TXT2, ACC } from "./theme";

const showDay = (t) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function Toggle({ options, value, onChange, color = ACC, label }) {
  return (
    <div role="group" aria-label={label} style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
      {options.map(([key, text, title]) => (
        <button key={key} aria-pressed={value === key} onClick={() => onChange(key)} title={title} style={{ padding: "4px 11px", fontSize: 12, fontWeight: value === key ? 600 : 400, borderRadius: 8, border: `1px solid ${value === key ? color : BOR}`, background: value === key ? color + "26" : "transparent", color: value === key ? color : TXT2, cursor: "pointer" }}>
          {text}
        </button>
      ))}
    </div>
  );
}

// Presets, and two dates for an exact window. The dates always show what the chart covers
function WindowPicker({ choice, onChange, range }) {
  const id = useId();
  const [draft, setDraft] = useState(null);  // while typing: not every step is a usable date
  const win = windowOf(choice, range);
  const dates = draft ?? { from: tToIso(win.from), to: tToIso(win.to) };
  const problem = draft && dateProblem(draft.from, draft.to, range);
  const edit = (part) => (e) => {
    const next = { ...dates, [part]: e.target.value };
    setDraft(next);
    if (!dateProblem(next.from, next.to, range)) onChange({ from: isoToT(next.from), to: isoToT(next.to) });
  };
  const input = (part, text) => (
    <label htmlFor={`${id}${part}`} style={{ display: "flex", alignItems: "center", gap: 6 }}>{text}
      <input id={`${id}${part}`} type="date" value={dates[part]} min={tToIso(range.first)} max={tToIso(range.last)} onChange={edit(part)}
        style={{ colorScheme: "dark", background: SURF2, color: TXT, border: `1px solid ${problem ? "#F87171" : typeof choice === "string" ? BOR : ACC}`, borderRadius: 8, padding: "3px 8px", fontSize: 12, fontFamily: "inherit" }} />
    </label>
  );
  return (
    <div style={{ display: "flex", gap: "8px 14px", flexWrap: "wrap", alignItems: "center", fontSize: 12, color: TXT2 }}
      onBlur={(e) => { if (!problem && !e.currentTarget.contains(e.relatedTarget)) setDraft(null); }}>
      <Toggle label="Period" options={PERIODS.map((p) => [p, p])} value={typeof choice === "string" ? choice : null} onChange={(p) => { setDraft(null); onChange(p); }} />
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>{input("from", "From")}{input("to", "to")}</div>
      {problem && <span role="alert" style={{ color: "#F87171" }}>{problem}</span>}
    </div>
  );
}

// The card around every chart over time: title, views, period, headline, chart, notes
//   headline: { value, color?, text? }; views: [[key, label]]; range: { first, last } of the data
export default function ChartCard({ title, subtitle, views, view, onView, choice, onChoice, range, headline, actions, notes = [], children }) {
  const win = range && windowOf(choice, range);
  return (
    <div style={{ background: SURF, borderRadius: 14, padding: "1.1rem 1.25rem", border: `1px solid ${BOR}`, marginBottom: 14, textAlign: "left" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={{ flex: "1 1 260px" }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: TXT }}>{title}</div>
          <div style={{ fontSize: 12, color: TXT2 }}>{subtitle}</div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {views && <Toggle label="View" options={views} value={view} onChange={onView} color="#34D399" />}
          {actions}
        </div>
      </div>
      {range && <WindowPicker choice={choice} onChange={onChoice} range={range} />}
      {headline && (
        <div style={{ margin: "14px 0 6px", display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 22, fontWeight: 700, color: headline.color ?? TXT }}>{headline.value}</span>
          <span style={{ fontSize: 12, color: TXT2 }}>{headline.text ?? (win && `${showDay(win.from)} – ${showDay(win.to)}`)}</span>
        </div>
      )}
      <div style={{ marginTop: headline ? 0 : 14 }}>{children}</div>
      {notes.filter(Boolean).map((n, i) => <div key={i} style={{ fontSize: 12, color: TXT2, marginTop: 6 }}>{n}</div>)}
    </div>
  );
}
