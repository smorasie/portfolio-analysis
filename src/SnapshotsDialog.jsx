import { useCallback, useEffect, useState } from "react";
import { HEADER } from "../shared/snapshots.js";
import { SURF, SURF2, BOR, TXT, TXT2, TXT3, ACC } from "./theme";

const RED = "#F87171", AMBER = "#FBBF24", GREEN = "#34D399";
const LEVEL_COLOR = { error: RED, warning: AMBER, info: TXT3 };
const STATUS = {
  ready: { label: "Ready", color: GREEN },
  warning: { label: "Check", color: AMBER },
  error: { label: "Error", color: RED },
  skipped: { label: "Skipped", color: TXT3 },
};
const btn = (primary, disabled) => ({
  padding: "7px 14px", fontSize: 13, borderRadius: 8, fontWeight: 500,
  cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.45 : 1,
  border: `1px solid ${primary ? ACC : BOR}`, background: primary ? "rgba(96,165,250,0.15)" : "transparent",
  color: primary ? ACC : TXT2, whiteSpace: "nowrap",
});
const input = { background: SURF2, color: TXT, border: `1px solid ${BOR}`, borderRadius: 8, padding: "6px 8px", fontSize: 13, colorScheme: "dark" };
const th = { textAlign: "left", padding: "6px 8px", color: TXT2, fontWeight: 500, whiteSpace: "nowrap" };
const section = { border: `1px solid ${BOR}`, borderRadius: 10, padding: "12px 14px", marginBottom: 14 };
const iso = (d) => d.toISOString().slice(0, 10);
const code = { background: SURF2, color: TXT, padding: "1px 5px", borderRadius: 4, fontSize: 11 };

async function api(url, body) {
  const res = await fetch(url, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Server returned ${res.status}`), { result: data.result });
  return data;
}

function Chip({ color, children }) {
  return <span style={{ fontSize: 12, padding: "3px 9px", borderRadius: 6, background: color + "22", color, border: `1px solid ${color}44`, fontWeight: 600 }}>{children}</span>;
}

export default function SnapshotsDialog({ account, onClose, onLoaded }) {
  const yesterday = new Date(Date.now() - 864e5);
  const [from, setFrom] = useState(iso(new Date(Date.now() - 90 * 864e5)));
  const [to, setTo] = useState(iso(yesterday));
  const [created, setCreated] = useState(null);
  const [createError, setCreateError] = useState(null);

  const [files, setFiles] = useState([]);
  const [file, setFile] = useState("");
  const [result, setResult] = useState(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState(null);
  const [onlyIssues, setOnlyIssues] = useState(true);
  const [accepted, setAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(null);

  const refreshFiles = useCallback((select) => api("/api/snapshots/files").then(({ files }) => {
    setFiles(files);
    setFile((current) => select ?? (files.some((f) => f.name === current) ? current : files[0]?.name ?? ""));
  }).catch((e) => setError(e.message)), []);

  useEffect(() => { refreshFiles(); }, [refreshFiles]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !loading && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, loading]);

  async function create() {
    setCreateError(null);
    setCreated(null);
    try {
      const c = await api("/api/snapshots/template", { account, from, to });
      setCreated(c);
      setResult(null);
      setLoaded(null);
      await refreshFiles(c.file);
    } catch (e) {
      setCreateError(e.message);
    }
  }

  async function validate() {
    if (!file) return;
    setChecking(true);
    setError(null);
    setLoaded(null);
    setAccepted(false);
    try {
      const r = await api("/api/snapshots/validate", { account, file });
      setResult(r);
      setOnlyIssues(r.rows.some((x) => x.issues.some((i) => i.level !== "info")));
    } catch (e) {
      setError(e.message);
      setResult(null);
    } finally {
      setChecking(false);
    }
  }

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const l = await api("/api/snapshots/load", { account, file, acceptWarnings: accepted });
      setLoaded(l);
      setResult(null);
      onLoaded?.();
    } catch (e) {
      setError(e.message);
      if (e.result) setResult(e.result);
    } finally {
      setLoading(false);
    }
  }

  const s = result?.summary;
  const blocked = !result || result.fileErrors.length > 0 || s.error > 0;
  const toLoad = s ? s.ready + s.warning : 0;
  const canLoad = !blocked && toLoad > 0 && (s.warning === 0 || accepted) && !loading;
  const shown = result ? result.rows.filter((r) => !onlyIssues || r.issues.some((i) => i.level !== "info")) : [];

  return (
    <div onClick={() => !loading && onClose()} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, zIndex: 1000 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="snap-title" onClick={(e) => e.stopPropagation()}
        style={{ background: SURF, border: `1px solid ${BOR}`, borderRadius: 14, width: "100%", maxWidth: 960, maxHeight: "92vh", overflowY: "auto", padding: "1.25rem 1.4rem", color: TXT, textAlign: "left" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, marginBottom: 12 }}>
          <div>
            <div id="snap-title" style={{ fontSize: 16, fontWeight: 600 }}>Load historical snapshots</div>
            <div style={{ fontSize: 12, color: TXT2, marginTop: 2 }}>Fill in past portfolio values in a CSV file in the app's <b style={{ color: TXT }}>snapshots/</b> folder, then check and load it.</div>
          </div>
          <button onClick={onClose} disabled={loading} aria-label="Close" style={{ ...btn(false, loading), padding: "2px 10px" }}>✕</button>
        </div>

        {/* Step 1 */}
        <div style={section}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>1. Create a file to fill in</div>
          <div style={{ fontSize: 12, color: TXT2, marginBottom: 10 }}>
            Lists every date in the range that has no snapshot yet, with <code style={code}>invested_gbp</code> filled in from your deposits.
            Add <code style={code}>total_value_gbp</code> for the days you know; leave the rest empty and they are skipped.
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <label style={{ fontSize: 12, color: TXT2 }}>From <input type="date" value={from} max={iso(yesterday)} onChange={(e) => setFrom(e.target.value)} style={input} /></label>
            <label style={{ fontSize: 12, color: TXT2 }}>To <input type="date" value={to} max={iso(yesterday)} onChange={(e) => setTo(e.target.value)} style={input} /></label>
            <button onClick={create} disabled={!from || !to} style={btn(true, !from || !to)}>Create CSV</button>
          </div>
          {createError && <div style={{ color: RED, fontSize: 12, marginTop: 8 }}>{createError}</div>}
          {created && (
            <div style={{ color: GREEN, fontSize: 12, marginTop: 8 }}>
              Created <b>snapshots/{created.file}</b> with {created.count} date{created.count === 1 ? "" : "s"}. Open it, fill in the values, save it, then check it below.
            </div>
          )}
        </div>

        {/* Step 2 */}
        <div style={section}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>2. Check and load a file</div>
          <div style={{ fontSize: 12, color: TXT2, marginBottom: 10 }}>
            Columns: <code style={code}>{HEADER.join(",")}</code>. Dates as DD/MM/YYYY, plain numbers without £ or commas.
            <code style={code}> interest</code> and <code style={code}>change</code> can be left empty; they are calculated.
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <select value={file} onChange={(e) => { setFile(e.target.value); setResult(null); setLoaded(null); }} style={{ ...input, minWidth: 260 }} aria-label="File">
              {files.length === 0 && <option value="">No CSV files in snapshots/</option>}
              {files.map((f) => <option key={f.name} value={f.name}>{f.name}</option>)}
            </select>
            <button onClick={() => refreshFiles()} style={btn(false, false)} title="Look for new files">↻</button>
            <button onClick={validate} disabled={!file || checking} style={btn(true, !file || checking)}>{checking ? "Checking…" : result ? "Check again" : "Check file"}</button>
          </div>
          {error && <div style={{ color: RED, fontSize: 12, marginTop: 8 }}>{error}</div>}

          {loaded && (
            <div style={{ color: GREEN, fontSize: 13, fontWeight: 600, marginTop: 12 }}>
              Loaded {loaded.loaded} snapshot{loaded.loaded === 1 ? "" : "s"}{loaded.skipped ? `, skipped ${loaded.skipped} empty row${loaded.skipped === 1 ? "" : "s"}` : ""}.
              <span style={{ color: TXT2, fontWeight: 400 }}> The database was backed up first ({loaded.backup}).</span>
            </div>
          )}

          {result && (
            <div style={{ marginTop: 12 }}>
              {result.fileErrors.map((e, i) => <div key={i} style={{ color: RED, fontSize: 13, marginBottom: 4 }}>⚠ {e}</div>)}
              {result.fileErrors.length === 0 && (
                <>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
                    <Chip color={GREEN}>{s.ready} ready</Chip>
                    <Chip color={AMBER}>{s.warning} to check</Chip>
                    <Chip color={RED}>{s.error} with errors</Chip>
                    <Chip color={TXT3}>{s.skipped} empty, skipped</Chip>
                    <label style={{ marginLeft: "auto", fontSize: 12, color: TXT2, display: "flex", gap: 6, alignItems: "center" }}>
                      <input type="checkbox" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} /> Only rows with issues
                    </label>
                  </div>
                  {s.error > 0 && <div style={{ color: RED, fontSize: 12, marginBottom: 8 }}>Fix the errors in the file, save it, then press <b>Check again</b>. Nothing is loaded while there are errors.</div>}

                  <div style={{ overflowX: "auto", border: `1px solid ${BOR}`, borderRadius: 10 }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, lineHeight: 1.35 }}>
                      <thead style={{ background: SURF2 }}>
                        <tr><th style={th}>Line</th>{HEADER.map((h) => <th key={h} style={th}>{h}</th>)}<th style={th}>Status</th></tr>
                      </thead>
                      <tbody>
                        {shown.length === 0 && <tr><td colSpan={7} style={{ padding: 12, color: TXT2 }}>No issues found.</td></tr>}
                        {shown.map((r) => {
                          const worst = (f) => r.issues.find((i) => i.field === f && i.level === "error") ? "error" : r.issues.find((i) => i.field === f && i.level === "warning") ? "warning" : null;
                          const rowWide = r.issues.some((i) => i.field === null && i.level === "error");
                          return [
                            <tr key={r.line} style={{ borderTop: `1px solid ${BOR}` }}>
                              <td style={{ padding: "6px 8px", color: TXT3 }}>{r.line}</td>
                              {HEADER.map((f) => {
                                const lvl = rowWide ? "error" : worst(f);
                                const calculated = !r.cells[f] && r.values && (f === "interest" || f === "change");
                                return (
                                  <td key={f} style={{ padding: "6px 8px", whiteSpace: "nowrap", background: lvl ? LEVEL_COLOR[lvl] + "26" : "transparent", outline: lvl ? `1px solid ${LEVEL_COLOR[lvl]}66` : "none", color: lvl ? LEVEL_COLOR[lvl] : TXT }}>
                                    {calculated ? <span style={{ color: TXT3, fontStyle: "italic" }} title="Calculated">{r.values[f]}</span> : (r.cells[f] || <span style={{ color: TXT3 }}>—</span>)}
                                  </td>
                                );
                              })}
                              <td style={{ padding: "6px 8px" }}><Chip color={STATUS[r.status].color}>{STATUS[r.status].label}</Chip></td>
                            </tr>,
                            r.issues.length > 0 && (
                              <tr key={`${r.line}-issues`}>
                                <td />
                                <td colSpan={6} style={{ padding: "0 8px 8px" }}>
                                  {r.issues.map((i, k) => (
                                    <div key={k} style={{ color: LEVEL_COLOR[i.level], fontSize: 11 }}>
                                      {i.level === "error" ? "✖" : i.level === "warning" ? "⚠" : "·"} {i.field ? <b>{i.field}: </b> : null}{i.message}
                                    </div>
                                  ))}
                                </td>
                              </tr>
                            ),
                          ];
                        })}
                      </tbody>
                    </table>
                  </div>

                  {!blocked && s.warning > 0 && (
                    <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12, color: AMBER, marginTop: 10 }}>
                      <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
                      I've checked the {s.warning} row{s.warning === 1 ? "" : "s"} marked "Check" and the values are right
                    </label>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button onClick={onClose} disabled={loading} style={btn(false, loading)}>{loaded ? "Done" : "Cancel"}</button>
          <button onClick={load} disabled={!canLoad} style={btn(true, !canLoad)}>
            {loading ? "Loading…" : `Load ${toLoad || ""} snapshot${toLoad === 1 ? "" : "s"}`.replace("  ", " ")}
          </button>
        </div>
      </div>
    </div>
  );
}
