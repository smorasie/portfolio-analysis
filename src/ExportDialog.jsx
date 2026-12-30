import { useEffect, useMemo, useState } from "react";
import {
  FIELD_LABELS, INSTRUMENT_FIELDS, isComplete, parseInstrumentInput, pickInstrument, templateFor, validateExport,
} from "../shared/instruments.js";
import { SURF, SURF2, BOR, TXT, TXT2, TXT3, ACC } from "./theme";

const RED = "#F87171", GREEN = "#34D399";
const btn = (primary, disabled) => ({
  padding: "8px 16px", fontSize: 13, borderRadius: 8, fontWeight: 500,
  cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.45 : 1,
  border: `1px solid ${primary ? ACC : BOR}`,
  background: primary ? "rgba(96,165,250,0.15)" : "transparent",
  color: primary ? ACC : TXT2,
});
const th = { textAlign: "left", padding: "6px 8px", color: TXT2, fontWeight: 500, whiteSpace: "nowrap" };
const td = { padding: "6px 8px", borderTop: `1px solid ${BOR}`, verticalAlign: "top" };

async function json(res) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || `Server returned ${res.status}`), { errors: body.errors });
  return body;
}

// `rows` are the positions to export, without instrument information
export default function ExportDialog({ rows, details = {}, noLivePrice = [], onClose }) {
  const [known, setKnown] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [text, setText] = useState("");
  const [template, setTemplate] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveErrors, setSaveErrors] = useState([]);
  const [saved, setSaved] = useState(null);

  const tickers = useMemo(() => rows.map((r) => r.ticker), [rows]);
  const missing = useMemo(() => (known ? tickers.filter((t) => !known.instruments[t]) : []), [known, tickers]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/instruments").then(json).then((k) => {
      if (cancelled) return;
      setKnown(k);
      const need = rows.map((r) => r.ticker).filter((t) => !k.instruments[t]);
      if (need.length) {
        setText(templateFor(need, details));
        setTemplate(templateFor(need, details));
      }
    }).catch((e) => !cancelled && setLoadError(e.message));
    return () => { cancelled = true; };
  }, [rows, details]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !saving && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const parsed = useMemo(
    () => (known ? parseInstrumentInput(text, { required: missing, held: tickers }) : { instruments: {}, errors: [] }),
    [known, text, missing, tickers],
  );

  // What each ticker will be exported with: typed information wins over files
  const info = useMemo(() => Object.fromEntries(tickers.map((t) => {
    const typed = parsed.instruments[t];
    if (typed && isComplete(typed)) return [t, { ...typed, source: "typed below" }];
    if (known?.instruments[t]) return [t, known.instruments[t]];
    return [t, typed ? { ...typed, source: null } : null];
  })), [tickers, parsed, known]);

  // Until the template is edited, a hint is clearer than a list of errors
  const untouched = template !== "" && text === template && saveErrors.length === 0;
  const ready = known && parsed.errors.length === 0 && noLivePrice.length === 0 && tickers.every((t) => isComplete(info[t]));

  async function save() {
    const positions = rows.map(({ ticker, ...numbers }) => ({ ticker, ...pickInstrument(info[ticker]), ...numbers }));
    const errors = validateExport(positions);
    if (errors.length) return setSaveErrors(errors);
    setSaving(true);
    setSaveErrors([]);
    try {
      const result = await fetch("/api/positions-export", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(positions),
      }).then(json);
      setSaved(result);
    } catch (e) {
      setSaveErrors(e.errors ?? [e.message]);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div onClick={() => !saving && onClose()} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, zIndex: 1000 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="export-title" onClick={(e) => e.stopPropagation()}
        style={{ background: SURF, border: `1px solid ${BOR}`, borderRadius: 14, width: "100%", maxWidth: 920, maxHeight: "90vh", overflowY: "auto", padding: "1.25rem 1.4rem", color: TXT, textAlign: "left" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, marginBottom: 4 }}>
          <div id="export-title" style={{ fontSize: 16, fontWeight: 600 }}>Export positions</div>
          <button onClick={onClose} disabled={saving} aria-label="Close" style={{ ...btn(false, saving), padding: "2px 10px" }}>✕</button>
        </div>

        {loadError && <div style={{ color: RED, fontSize: 13, margin: "12px 0" }}>Could not read saved instrument information: {loadError}</div>}
        {!known && !loadError && <div style={{ color: TXT2, fontSize: 13, margin: "12px 0" }}>Checking saved positions files…</div>}

        {known && !saved && (
          <>
            <div style={{ fontSize: 12, color: TXT2, marginBottom: 14 }}>
              Will save <b style={{ color: TXT }}>positions/{known.nextFile}</b> in the app folder.
              {known.files.includes(known.nextFile) && <span style={{ color: "#FBBF24" }}> Today's file already exists and will be replaced.</span>}
              {" "}Instrument information comes from the newest of {known.files.length} saved file{known.files.length === 1 ? "" : "s"}.
            </div>

            <div style={{ overflowX: "auto", border: `1px solid ${BOR}`, borderRadius: 10, marginBottom: 14 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, lineHeight: 1.35 }}>
                <thead style={{ background: SURF2 }}>
                  <tr>
                    <th style={th}>Instrument</th>
                    {INSTRUMENT_FIELDS.map((f) => <th key={f} style={th}>{FIELD_LABELS[f]}</th>)}
                    <th style={th}>From</th>
                  </tr>
                </thead>
                <tbody>
                  {tickers.map((t) => {
                    const i = info[t];
                    const ok = isComplete(i);
                    return (
                      <tr key={t} style={{ background: ok ? "transparent" : "rgba(248,113,113,0.08)" }}>
                        <td style={{ ...td, minWidth: 180 }}>
                          <div style={{ fontWeight: 600 }}>{t}</div>
                          {details[t]?.name && <div style={{ color: TXT2, marginTop: 2 }}>{details[t].name}</div>}
                          {(details[t]?.isin || details[t]?.t212Ticker) && (
                            <div style={{ color: TXT3, fontSize: 11, marginTop: 2 }}>
                              {[details[t].isin && `ISIN ${details[t].isin}`, details[t].t212Ticker && `T212 ${details[t].t212Ticker}`].filter(Boolean).join(" · ")}
                            </div>
                          )}
                          {!ok && details[t]?.name && (
                            <a href={`https://www.google.com/search?q=${encodeURIComponent(`${details[t].name} ${details[t].isin || ""} sector industry`.trim())}`}
                              target="_blank" rel="noopener noreferrer" style={{ color: ACC, fontSize: 11 }}>Look up ↗</a>
                          )}
                        </td>
                        {INSTRUMENT_FIELDS.map((f) => (
                          <td key={f} style={{ ...td, color: i?.[f] ? TXT : RED }}>{i?.[f] || "missing"}</td>
                        ))}
                        <td style={{ ...td, color: ok ? (i.source === "typed below" ? ACC : TXT3) : RED, whiteSpace: "nowrap" }}>
                          {ok ? i.source : "needs information"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <label htmlFor="instrument-json" style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 4 }}>
              {missing.length ? `Instrument information needed for ${missing.length} position${missing.length === 1 ? "" : "s"}` : "All instruments have information"}
            </label>
            <div style={{ fontSize: 12, color: TXT2, marginBottom: 6 }}>
              {missing.length
                ? "Fill in the JSON below. "
                : "Nothing is needed, but you can correct an instrument here. "}
              The template shows each instrument's full name and ISIN to help you look it up; those two are not saved. Use <code style={{ background: SURF2, color: TXT, padding: "1px 5px", borderRadius: 4, fontSize: 11 }}>{'{ "TICKER": { "sector": …, "industry": …, "region": …, "asset_class": … } }'}</code>, or paste entries from an earlier positions file.
            </div>
            <textarea id="instrument-json" value={text} onChange={(e) => { setText(e.target.value); setSaveErrors([]); }}
              autoFocus={missing.length > 0} spellCheck={false} rows={Math.min(16, Math.max(5, text.split("\n").length + 1))}
              placeholder={'{\n  "TICKER": { "sector": "", "industry": "", "region": "", "asset_class": "" }\n}'}
              style={{ width: "100%", boxSizing: "border-box", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12, background: SURF2, color: TXT, border: `1px solid ${parsed.errors.length && !untouched ? RED : BOR}`, borderRadius: 8, padding: 10, resize: "vertical" }} />

            {untouched && (
              <div style={{ color: TXT2, fontSize: 12, marginTop: 8 }}>Fill in all four fields for {missing.join(", ")}.</div>
            )}
            {!untouched && [...parsed.errors, ...saveErrors].length > 0 && (
              <ul style={{ color: RED, fontSize: 12, margin: "8px 0 0", paddingLeft: 18 }}>
                {[...parsed.errors, ...saveErrors].map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            )}
            {noLivePrice.length > 0 && (
              <div style={{ color: RED, fontSize: 12, marginTop: 8 }}>
                No live price from Trading 212 for {noLivePrice.join(", ")}, so the market values would be wrong. Close this and reload the page in a minute.
              </div>
            )}
            {known.problems.length > 0 && (
              <div style={{ color: "#FBBF24", fontSize: 12, marginTop: 8 }}>Skipped unreadable files: {known.problems.join("; ")}</div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <button onClick={onClose} disabled={saving} style={btn(false, saving)}>Cancel</button>
              <button onClick={save} disabled={!ready || saving} style={btn(true, !ready || saving)}>
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </>
        )}

        {saved && (
          <div style={{ margin: "14px 0 4px" }}>
            <div style={{ color: GREEN, fontSize: 14, fontWeight: 600, marginBottom: 6 }}>
              Saved positions/{saved.file}{saved.replaced ? " (replaced today's earlier file)" : ""}
            </div>
            <div style={{ fontSize: 12, color: TXT2, marginBottom: 14 }}>{tickers.length} positions, all with instrument information.</div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button onClick={onClose} style={btn(true, false)} autoFocus>Done</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
