import { accountLabel } from "../shared/accounts.js";
import { SURF, BOR, TXT, TXT2, TXT3, accountColor } from "./theme";

const card = { background: SURF, borderRadius: 14, padding: "1.1rem 1.25rem", border: `1px solid ${BOR}`, marginBottom: 14, textAlign: "left" };
const th = (left) => ({ textAlign: left ? "left" : "right", padding: "6px 8px", fontWeight: 500, color: TXT3, whiteSpace: "nowrap" });
const td = (left) => ({ textAlign: left ? "left" : "right", padding: "8px", color: TXT2, whiteSpace: "nowrap" });
const gbp = (n) => (n < 0 ? "-" : "") + "£" + Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (t) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const row = { borderTop: `1px solid ${BOR}` };

function Account({ id }) {
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: TXT }}><span style={{ width: 8, height: 8, borderRadius: "50%", background: accountColor(id) }} />{accountLabel(id)}</span>;
}

// accounts: the Trading 212 accounts to show. With several, a move between them is one line
export default function DepositsTab({ accounts }) {
  const periods = accounts.flatMap((a) => a.periods.map((p) => ({ id: a.id, ...p, earned: p.earned ?? a.value - p.net }))).sort((a, b) => b.from - a.from);
  const several = accounts.length > 1;
  const lines = accounts.flatMap((a) => a.money).filter((m) => !(several && m.other && m.amount < 0)).sort((a, b) => b.t - a.t);
  const what = (m) => {
    if (!m.other) return m.amount > 0 ? "Paid in from your bank" : "Sent back to your bank";
    if (several) return `Moved from ${accountLabel(m.other)} to ${accountLabel(m.account)}`;
    return m.amount > 0 ? `Moved in from ${accountLabel(m.other)}` : `Moved to ${accountLabel(m.other)}`;
  };
  const zero = (n) => (n ? gbp(n) : "—");
  return (
    <div>
      <div style={card}>
        <div style={{ fontSize: 14, fontWeight: 600, color: TXT }}>Where the money came from</div>
        <div style={{ fontSize: 12, color: TXT2, margin: "3px 0 12px" }}>One line for each time an account was in use. Money moved between your own accounts isn't new money.</div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead><tr>{["Account", "In use", "From your bank", "Moved in", "Moved out", "Back to your bank", "Earned"].map((h, i) => <th key={h} style={th(i < 2)}>{h}</th>)}</tr></thead>
            <tbody>
              {periods.map((p) => (
                <tr key={`${p.id}${p.from}`} style={row}>
                  <td style={td(true)}><Account id={p.id} /></td>
                  <td style={td(true)}>{day(p.from)} – {p.to ? day(p.to) : "now"}</td>
                  <td style={{ ...td(), color: TXT, fontWeight: 600 }}>{zero(p.paidIn)}</td>
                  <td style={td()}>{zero(p.movedIn)}</td>
                  <td style={td()}>{zero(p.movedOut)}</td>
                  <td style={td()}>{zero(p.paidOut)}</td>
                  <td style={{ ...td(), color: p.earned >= 0 ? "#34D399" : "#F87171", fontWeight: 600 }}>{gbp(p.earned)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div style={card}>
        <div style={{ fontSize: 14, fontWeight: 600, color: TXT, marginBottom: 10 }}>Every payment <span style={{ fontSize: 12, color: TXT2, fontWeight: 400 }}>({lines.length})</span></div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead><tr><th style={th(true)}>Date</th>{several && <th style={th(true)}>Account</th>}<th style={th(true)}>What</th><th style={th()}>Amount</th></tr></thead>
            <tbody>
              {lines.map((m, i) => (
                <tr key={i} style={row}>
                  <td style={td(true)}>{day(m.t)}</td>
                  {several && <td style={td(true)}><Account id={m.account} /></td>}
                  <td style={td(true)}>{what(m)}</td>
                  <td style={{ ...td(), color: m.other ? TXT2 : TXT, fontWeight: m.other ? 400 : 600 }}>{gbp(m.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
