import { useState, useMemo, useEffect, useId, useCallback } from "react";
import { DB_BASE } from "./config";
import { BG, SURF, SURF2, BOR, TXT, TXT2, TXT3, ACC } from "./theme";
import ExportDialog from "./ExportDialog";
import SnapshotsDialog from "./SnapshotsDialog";
import BenchmarkTab from "./BenchmarkTab";

// ── Constants ─────────────────────────────────────────────────────────────
const COLORS=["#60A5FA","#34D399","#F87171","#A78BFA","#FBBF24","#38BDF8","#FB923C","#E879F9","#4ADE80","#F472B6","#818CF8","#2DD4BF"];
const card={background:SURF,borderRadius:14,padding:"1.1rem 1.25rem",border:`1px solid ${BOR}`,marginBottom:14};
const mc={background:SURF2,borderRadius:10,padding:"0.9rem 1rem",border:`1px solid ${BOR}`};
const MONTHS=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DB=DB_BASE;

const fmt=(n,d=2)=>n==null||isNaN(n)?"—":(n<0?"-":"")+"£"+Math.abs(n).toLocaleString(undefined,{minimumFractionDigits:d,maximumFractionDigits:d});
const fmtPct=n=>!isFinite(n)||n==null?"—":(n>=0?"+":"")+n.toFixed(2)+"%";
const pc=n=>n>=0?"#34D399":"#F87171";
// ── UI Components ─────────────────────────────────────────────────────────
function Tag({children,color,onClick,active}){
  return(
    <span onClick={onClick} style={{fontSize:11,padding:"3px 8px",borderRadius:6,background:active?color:color+"22",color:active?"#fff":color,fontWeight:600,whiteSpace:"nowrap",cursor:onClick?"pointer":"default",border:`1px solid ${active?color:color+"44"}`,transition:"all .15s"}}>
      {children}
    </span>
  );
}

function StatCard({label,value,sub,subColor}){
  return(
    <div style={mc}>
      <div style={{fontSize:10,color:TXT2,marginBottom:4,textTransform:"uppercase",letterSpacing:"0.07em"}}>{label}</div>
      <div style={{fontSize:19,fontWeight:700,color:TXT}}>{value}</div>
      {sub&&<div style={{fontSize:11,marginTop:3,color:subColor||TXT2}}>{sub}</div>}
    </div>
  );
}

function PBtn({label,active,onClick}){
  return(
    <button onClick={onClick} style={{padding:"4px 11px",fontSize:12,fontWeight:active?600:400,borderRadius:8,border:`1px solid ${active?ACC:BOR}`,background:active?"rgba(96,165,250,0.15)":"transparent",color:active?ACC:TXT2,cursor:"pointer"}}>
      {label}
    </button>
  );
}

function TBtn({label,active,onClick}){
  return(
    <button onClick={onClick} style={{padding:"8px 18px",fontSize:13,border:"none",borderBottom:`2px solid ${active?ACC:"transparent"}`,background:"transparent",color:active?ACC:TXT2,cursor:"pointer",fontWeight:active?600:400,borderRadius:0}}>
      {label}
    </button>
  );
}

function PieChart({slices,selected,onSelect,size=200}){
  const[hov,setHov]=useState(null);
  const total=slices.reduce((s,x)=>s+x.value,0);
  if(!total)return null;
  const W=size,cx=W/2,cy=W/2,R=W*0.41,inn=W*0.25;
  const paths=slices.map((s,i)=>{
    const st=slices.slice(0,i).reduce((a,x)=>a+x.value,0)/total,en=st+s.value/total;
    const a1=st*2*Math.PI-Math.PI/2,a2=en*2*Math.PI-Math.PI/2;
    const exp=(selected===i||hov===i)?5:0;
    const mid=(a1+a2)/2,ox=Math.cos(mid)*exp,oy=Math.sin(mid)*exp;
    if(en-st>=1)return <circle key={i} cx={cx+ox} cy={cy+oy} r={R} fill={s.color} stroke={BG} strokeWidth="2" style={{cursor:"pointer",transition:"all .2s"}} onClick={()=>onSelect(selected===i?null:i)} onMouseEnter={()=>setHov(i)} onMouseLeave={()=>setHov(null)}/>;
    const lg=en-st>0.5?1:0;
    const x1=cx+ox+R*Math.cos(a1),y1=cy+oy+R*Math.sin(a1),x2=cx+ox+R*Math.cos(a2),y2=cy+oy+R*Math.sin(a2);
    return <path key={i} d={`M${cx+ox},${cy+oy} L${x1},${y1} A${R},${R} 0 ${lg} 1 ${x2},${y2} Z`} fill={s.color} stroke={BG} strokeWidth="2" style={{cursor:"pointer",transition:"all .2s"}} onClick={()=>onSelect(selected===i?null:i)} onMouseEnter={()=>setHov(i)} onMouseLeave={()=>setHov(null)}/>;
  });
  const act=selected!=null?slices[selected]:hov!=null?slices[hov]:null;
  return(
    <svg width={W} height={W} viewBox={`0 0 ${W} ${W}`} style={{flexShrink:0}}>
      {paths}
      <circle cx={cx} cy={cy} r={inn} fill={SURF}/>
      {act
        ?<><text x={cx} y={cy-8} textAnchor="middle" fontSize={11} fontWeight="600" fill={TXT}>{act.label.length>18?act.label.slice(0,17)+"…":act.label}</text><text x={cx} y={cy+7} textAnchor="middle" fontSize={10} fill={TXT2}>{fmt(act.value,0)}</text><text x={cx} y={cy+20} textAnchor="middle" fontSize={10} fill={TXT3}>{(act.value/total*100).toFixed(1)}%</text></>
        :<><text x={cx} y={cy-4} textAnchor="middle" fontSize={10} fill={TXT2}>Total</text><text x={cx} y={cy+11} textAnchor="middle" fontSize={12} fontWeight="600" fill={TXT}>{fmt(total,0)}</text></>
      }
    </svg>
  );
}

// Points may carry a time `t` (ms): they are then spaced by date, not by index.
// With signColors, the line and shading are green above 0 and red below it,
// switching exactly where the line crosses 0.
const GREEN="#34D399",RED="#F87171";
function LineChart({points,color="#60A5FA",height=160,mode="value",signColors=false}){
  const uid=useId().replace(/:/g,"");
  if(!points||points.length<2)return <div style={{height,display:"flex",alignItems:"center",justifyContent:"center",color:TXT3,fontSize:13}}>Not enough data</div>;
  const W=540,H=height,pL=62,pR=12,pT=12,pB=28;
  const vals=points.map(p=>p.v);
  // Keep 0 in view when colouring by sign, so the switch point is visible
  const min=Math.min(...vals,...(signColors?[0]:[])),max=Math.max(...vals,...(signColors?[0]:[])),rng=max-min||1;
  const iW=W-pL-pR,iH=H-pT-pB;
  const byTime=points.every(p=>Number.isFinite(p.t));
  const t0=byTime?points[0].t:0,tSpan=byTime?(points[points.length-1].t-t0)||1:1;
  const xAt=(p,i)=>pL+(byTime?(p.t-t0)/tSpan:i/(points.length-1))*iW;
  const yAt=v=>pT+((max-v)/rng)*iH;
  const pts=points.map((p,i)=>[xAt(p,i),yAt(p.v)]);
  const pathD=pts.map((p,i)=>(i===0?`M${p[0]},${p[1]}`:`L${p[0]},${p[1]}`)).join(" ");
  // Missing days (over a week without data) are drawn dashed
  const GAP_MS=7*864e5;
  const isGap=i=>byTime&&points[i].t-points[i-1].t>GAP_MS;
  const solidD=pts.map((p,i)=>(i===0||isGap(i)?`M${p[0]},${p[1]}`:`L${p[0]},${p[1]}`)).join(" ");
  const gapD=pts.map((p,i)=>i>0&&isGap(i)?`M${pts[i-1][0]},${pts[i-1][1]} L${p[0]},${p[1]}`:"").join(" ");
  const ticks=4;
  const fmtY=v=>mode==="pct"?`${v>=0?"+":""}${v.toFixed(1)}%`:`£${(v/1000).toFixed(1)}k`;

  // X labels: evenly spaced dates when spaced by time, otherwise every few points
  const fmtX=t=>{const d=new Date(t);return `${d.getDate()} ${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;};
  const xLabels=byTime
    ?Array.from({length:6},(_,i)=>({x:pL+(i/5)*iW,label:fmtX(t0+(i/5)*tSpan),anchor:i===0?"start":i===5?"end":"middle"}))
    :points.map((p,i)=>({x:xAt(p,i),label:p.label,i})).filter(({i})=>{
      const skip=Math.max(1,Math.floor(points.length/6));
      return i%skip===0||i===points.length-1;
    }).map(l=>({...l,anchor:"middle"}));

  // Where 0 sits, as a fraction of the plot height (clamped when 0 is off-chart)
  const y0=yAt(0);
  const z=Math.min(1,Math.max(0,(y0-pT)/iH));
  const last=points[points.length-1].v;
  const lineStroke=signColors?`url(#${uid}-line)`:color;
  const dotColor=signColors?(last<0?RED:GREEN):color;
  // Shade between the line and 0 when colouring by sign, else down to the bottom
  const floorY=signColors?Math.min(pT+iH,Math.max(pT,y0)):pT+iH;
  const areaD=pathD+` L${pts[pts.length-1][0]},${floorY} L${pts[0][0]},${floorY} Z`;
  return(
    <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{overflow:"visible"}}>
      <defs>
        {signColors?(
          <>
            <linearGradient id={`${uid}-line`} gradientUnits="userSpaceOnUse" x1="0" y1={pT} x2="0" y2={pT+iH}>
              <stop offset={0} stopColor={GREEN}/><stop offset={z} stopColor={GREEN}/>
              <stop offset={z} stopColor={RED}/><stop offset={1} stopColor={RED}/>
            </linearGradient>
            <linearGradient id={`${uid}-area`} gradientUnits="userSpaceOnUse" x1="0" y1={pT} x2="0" y2={pT+iH}>
              <stop offset={0} stopColor={GREEN} stopOpacity="0.28"/><stop offset={z} stopColor={GREEN} stopOpacity="0.03"/>
              <stop offset={z} stopColor={RED} stopOpacity="0.03"/><stop offset={1} stopColor={RED} stopOpacity="0.28"/>
            </linearGradient>
          </>
        ):(
          <linearGradient id={`${uid}-area`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity="0.25"/><stop offset="100%" stopColor={color} stopOpacity="0"/></linearGradient>
        )}
      </defs>
      {Array.from({length:ticks},(_,i)=>min+(i/(ticks-1))*rng).map((t,i)=>{
        const y=yAt(t);
        return <g key={i}><line x1={pL} y1={y} x2={W-pR} y2={y} stroke={BOR} strokeWidth="1"/><text x={pL-6} y={y+4} textAnchor="end" fontSize={10} fill={TXT3}>{fmtY(t)}</text></g>;
      })}
      {signColors&&<line x1={pL} y1={y0} x2={W-pR} y2={y0} stroke={TXT3} strokeWidth="1" strokeDasharray="3 3"/>}
      {xLabels.map((l,i)=><text key={i} x={l.x} y={H-4} textAnchor={l.anchor} fontSize={10} fill={TXT3}>{l.label}</text>)}
      <path d={areaD} fill={`url(#${uid}-area)`}/>
      <path d={solidD} fill="none" stroke={lineStroke} strokeWidth="2" strokeLinejoin="round"/>
      {gapD.trim()&&<path d={gapD} fill="none" stroke={lineStroke} strokeWidth="1.5" strokeDasharray="5 4" opacity="0.7"><title>No data for these days</title></path>}
      <circle cx={pts[pts.length-1][0]} cy={pts[pts.length-1][1]} r={4} fill={dotColor}/>
    </svg>
  );
}

// ── Main App ──────────────────────────────────────────────────────────────
export default function App(){
  const[tab,setTab]=useState("overview");
  const[selSlice,setSelSlice]=useState(null);
  const[selDivSlice,setSelDivSlice]=useState(null);
  const[chartP,setChartP]=useState("All");
  const[divChartP,setDivChartP]=useState("All");
  const[txFilter,setTxFilter]=useState(null);
  const[chartMode,setChartMode]=useState("value");
  const[exportRows,setExportRows]=useState(null);  // set while the export pop-up is open
  const[showSnapshots,setShowSnapshots]=useState(false);

  // ── Which dataset is shown ──────────────────────────────────────────────
  const[accounts,setAccounts]=useState([]);
  const[account,setAccount]=useState(null);

  // ── DB state ────────────────────────────────────────────────────────────
  const[dbPositions,setDbPositions]=useState([]);
  const[dbDividends,setDbDividends]=useState([]);
  const[dbTransactions,setDbTransactions]=useState([]);
  const[dbSnapshots,setDbSnapshots]=useState([]);
  const[dbDeposits,setDbDeposits]=useState([]);
  const[dbLoading,setDbLoading]=useState(true);

  const[dbInstruments,setDbInstruments]=useState([]);  // names, incl. sold instruments

  useEffect(()=>{
    fetch(`${DB}/accounts`).then(r=>r.json()).then(a=>{setAccounts(a);setAccount(a[0].id);}).catch(e=>console.error("Accounts:",e));
  },[]);

  // Load the chosen account
  useEffect(()=>{
    if(!account)return;
    let cancelled=false;
    Promise.all([
      fetch(`${DB}/positions?account=${account}`).then(r=>r.json()),
      fetch(`${DB}/dividends?account=${account}`).then(r=>r.json()),
      fetch(`${DB}/transactions?account=${account}`).then(r=>r.json()),
      fetch(`${DB}/deposits?account=${account}`).then(r=>r.json()),
      fetch(`${DB}/snapshots?account=${account}`).then(r=>r.json()),
      fetch(`${DB}/instruments`).then(r=>r.ok?r.json():[]).catch(()=>[]),
    ]).then(([pos,divs,txs,deps,snaps,insts])=>{
      if(cancelled)return;
      setDbInstruments(insts||[]);
      setDbPositions(pos||[]);
      setDbDividends(divs||[]);
      setDbTransactions(txs||[]);
      setDbDeposits(deps||[]);
      setDbSnapshots(snaps||[]);
    }).catch(e=>console.error("DB load error:",e))
    .finally(()=>!cancelled&&setDbLoading(false));
    return()=>{cancelled=true;};
  },[account]);

  // Instrument names; falls back to the ticker
  const names=useMemo(()=>{
    const m={};
    dbInstruments.forEach(i=>{if(i.name)m[i.ticker]=i.name;});
    return m;
  },[dbInstruments]);
  const instrumentDetails=useMemo(()=>Object.fromEntries(dbInstruments.map(i=>[i.ticker,i])),[dbInstruments]);
  const nameOf=useCallback(t=>names[t]||t,[names]);

  const holdings=useMemo(()=>{
    return dbPositions.map((p,i)=>{
      const marketValue=p.market_value_gbp||0;
      const avgCost=p.avg_cost_gbp||0;
      const shares=p.shares_held||0;
      const totalSpent=avgCost*shares;

      // All in GBP — no conversion needed
      const unrealised=marketValue-totalSpent;
      const unrealisedPct=totalSpent>0?(unrealised/totalSpent)*100:0;
      const earned=(p.realised_gbp||0)+(p.divs_gbp||0)+unrealised;
      const earnedPct=totalSpent>0?(earned/totalSpent)*100:0;

      return{
        ticker:p.ticker,shares,
        marketValue,avgCost,totalSpent,
        unrealised,unrealisedPct,
        totalRealised:p.realised_gbp||0,
        totalDivs:p.divs_gbp||0,
        earned,earnedPct,
        color:COLORS[i%COLORS.length],
      };
    }).sort((a,b)=>b.marketValue-a.marketValue);
  },[dbPositions]);

  // ── Totals ────────────────────────────────────────────────────────────
  // Cash is what is left of the deposits, dividends and sells after the buys
  const cashFree     =useMemo(()=>{
    const add=rows=>rows.reduce((s,r)=>s+(r.amount_gbp||0),0);
    return add(dbDeposits)+add(dbDividends)+dbTransactions.reduce((s,r)=>s+(/sell/i.test(r.type)?r.total_gbp:-r.total_gbp),0);
  },[dbDeposits,dbDividends,dbTransactions]);
  const totalMV      =useMemo(()=>holdings.reduce((s,h)=>s+h.marketValue,0)+cashFree,[holdings,cashFree]);
  const totalCost    =useMemo(()=>holdings.reduce((s,h)=>s+h.totalSpent,0),[holdings]);
  const totalUnreal  =useMemo(()=>holdings.reduce((s,h)=>s+h.unrealised,0),[holdings]);
  const totalRealised=useMemo(()=>dbPositions.reduce((s,p)=>s+(p.realised_gbp||0),0),[dbPositions]);
  const totalDivs    =useMemo(()=>dbDividends.reduce((s,d)=>s+(d.amount_gbp||0),0),[dbDividends]);
  const totalDeposited = useMemo(()=>dbDeposits.reduce((s,d)=>s+(d.amount_gbp||0),0),[dbDeposits]);
  const invested = useMemo(()=>totalDeposited-cashFree,[totalDeposited,cashFree]);
  const totalEarned = useMemo(()=>(totalMV-cashFree)-invested,[totalMV,cashFree,invested]);
  const totalEarnedPct = useMemo(()=>invested>0?(totalEarned/invested)*100:0,[totalEarned,invested]);

  // The data ends on a fixed day, so the last snapshot stands in for today
  const now=useMemo(()=>{
    const last=dbSnapshots.at(-1)?.date.split("/");
    return last?new Date(`${last[2]}-${last[1]}-${last[0]}`):new Date();
  },[dbSnapshots]);

  // ── Snapshot chart ────────────────────────────────────────────────────
  
  const snapshotOT=useMemo(()=>{
    const cuts={"1M":30,"3M":90,"6M":180,"1Y":365,"All":99999};
    // YTD starts on 1 January this year
    const cutoff=chartP==="YTD"?new Date(now.getFullYear(),0,1):new Date(now-(cuts[chartP]||99999)*864e5);
    const parseDate=str=>{
      const[day,month,year]=str.split("/");
      return new Date(`${year}-${month}-${day}`);
    };
    if(!dbSnapshots.length)return[];

    // Sort ascending (oldest first = left side of chart)
    const sorted=[...dbSnapshots].sort((a,b)=>parseDate(a.date)-parseDate(b.date));

    // The period starts from the last snapshot on or before its start date
    // (the value at that moment), or the first snapshot if there is none
    const baseline=sorted.filter(s=>parseDate(s.date)<=cutoff).at(-1)??sorted[0];

    // Keep only snapshots from the baseline date onward
    const filtered=sorted.filter(s=>parseDate(s.date)>=parseDate(baseline.date));
    if(filtered.length<2)return[];

    // Subtract baseline so the chart always starts at £0 / 0%
    const baseVal=chartMode==="value"?(baseline.interest||0):((baseline.change||0)*100);

    return filtered.map(s=>{
      const d=parseDate(s.date);
      const raw=chartMode==="value"?(s.interest||0):((s.change||0)*100);
      return{
        label:`${d.getDate()} ${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`,
        t:d.getTime(),
        v:raw-baseVal
      };
    });
  },[dbSnapshots,chartP,chartMode,now]);

  // ── Dividends charts ──────────────────────────────────────────────────
  const divsByTickerLast12=useMemo(()=>{
    const cutoff=new Date(now);cutoff.setMonth(cutoff.getMonth()-12);
    const m={};
    dbDividends.filter(d=>new Date(d.date)>=cutoff).forEach(d=>{
      m[d.ticker]=(m[d.ticker]||0)+(d.amount_gbp||0);
    });
    return Object.entries(m).sort((a,b)=>b[1]-a[1]);
  },[dbDividends,now]);

  const divPieSlices=useMemo(()=>divsByTickerLast12.map(([t,value],i)=>({label:nameOf(t),value,color:COLORS[i%COLORS.length]})),[divsByTickerLast12,nameOf]);

  const divsOT=useMemo(()=>{
    const cuts={"1M":30,"6M":180,"1Y":365,"All":99999};
    const cutoff=new Date(now-(cuts[divChartP]||99999)*864e5);
    const bm={};
    dbDividends.filter(d=>new Date(d.date)>=cutoff).forEach(d=>{
      const dt=new Date(d.date);
      const k=`${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,"0")}`;
      bm[k]=(bm[k]||0)+(d.amount_gbp||0);
    });
    return Object.entries(bm).sort().reduce((out,[k,v])=>{
      const[y,m]=k.split("-");
      return[...out,{label:`${MONTHS[+m-1]} ${y.slice(2)}`,v:(out.at(-1)?.v||0)+v,monthly:v}];
    },[]);
  },[dbDividends,divChartP,now]);

  const last12Divs=useMemo(()=>{
    return divsOT.length>12?divsOT.slice(divsOT.length-12):divsOT;
  },[divsOT]);

  // ── Pie chart slices ──────────────────────────────────────────────────
  const pieSlices=useMemo(()=>{
    const sl=holdings.map(h=>({label:nameOf(h.ticker),value:h.marketValue,color:h.color}));
    if(cashFree>1)sl.push({label:"Cash",value:cashFree,color:"#4B5563"});
    return sl;
  },[holdings,cashFree,nameOf]);

  // ── Transaction filters ───────────────────────────────────────────────
  const uniqueTypes=useMemo(()=>[...new Set(dbTransactions.map(r=>r.type))].sort(),[dbTransactions]);
  const filteredTx=useMemo(()=>{
    return txFilter?dbTransactions.filter(r=>r.type===txFilter):dbTransactions;
  },[dbTransactions,txFilter]);

  if(dbLoading){
    return(
      <div style={{fontFamily:"system-ui,sans-serif",background:BG,minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",gap:16,color:TXT2,fontSize:14}}>
        <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
        <div style={{width:24,height:24,border:`3px solid ${BOR}`,borderTop:`3px solid ${ACC}`,borderRadius:"50%",animation:"spin 0.8s linear infinite"}}/>
        Loading portfolio…
      </div>
    );
  }

  return(
    <div style={{fontFamily:"system-ui,sans-serif",padding:"1.25rem",background:BG,minHeight:"100vh",color:TXT}}>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      <div style={{maxWidth:980,margin:"0 auto"}}>

        {/* Header */}
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:16,flexWrap:"wrap",gap:10}}>
          <div>
            <div style={{fontSize:22,fontWeight:700,color:TXT,marginBottom:2}}>Portfolio Dashboard</div>
            <div style={{fontSize:12,color:TXT3}}>{holdings.length} positions · {dbTransactions.length} transactions · {dbDividends.length} dividends</div>
          </div>
          <div style={{display:"flex",gap:8,alignItems:"center"}}>
            <div style={{padding:"5px 12px",background:"rgba(52,211,153,0.1)",borderRadius:8,border:"1px solid rgba(52,211,153,0.25)",fontSize:12,color:"#34D399"}}>
              Synthetic data · Cash: {fmt(cashFree)}
            </div>
            <select value={account??""} aria-label="Account" onChange={e=>{setAccount(e.target.value);setSelSlice(null);setSelDivSlice(null);setTxFilter(null);}} style={{padding:"5px 10px",fontSize:12,borderRadius:8,border:`1px solid ${BOR}`,background:SURF,color:TXT,cursor:"pointer"}}>
              {accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <button onClick={()=>window.location.reload()} style={{padding:"5px 12px",fontSize:12,borderRadius:8,border:`1px solid ${BOR}`,background:SURF,color:TXT2,cursor:"pointer"}}>↻ Refresh</button>
          </div>
        </div>

        {/* Summary cards */}
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:10,marginBottom:16}}>
          <StatCard label="Portfolio value (£)" value={fmt(totalMV,0)} sub={`Cash: ${fmt(cashFree,0)}`}/>
          <StatCard label="Invested" value={fmt(invested,0)} sub="Deposited minus cash"/>
          <StatCard label="Total earned (£)" value={fmt(totalEarned)} subColor={pc(totalEarned)} sub={fmtPct(totalEarnedPct)}/>
          <StatCard label="Dividends" value={fmt(totalDivs)} sub={`${dbDividends.length} payments`}/>
          <StatCard label="Realised P&L" value={fmt(totalRealised)} subColor={pc(totalRealised)} sub="From sells"/>
        </div>

        {/* Tabs */}
        <div style={{display:"flex",borderBottom:`1px solid ${BOR}`,marginBottom:16}}>
          {["overview","holdings","benchmark","dividends","transactions"].map(t=>(
            <TBtn key={t} label={t.charAt(0).toUpperCase()+t.slice(1)} active={tab===t} onClick={()=>setTab(t)}/>
          ))}
        </div>

        {/* ── OVERVIEW ── */}
        {tab==="overview"&&(
          <div>
            <div style={card}>
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:12,flexWrap:"wrap",gap:8}}>
                <div>
                  <div style={{fontSize:14,fontWeight:600,color:TXT}}>Earnings over time</div>
                  <div style={{fontSize:11,color:TXT3}}>
                    {chartMode==="value"?"£ earned since start of period (starts at £0)":"% gained since start of period (starts at 0%)"}
                  </div>
                </div>
                <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>
                  <div style={{display:"flex",gap:3,marginRight:6}}>
                    {["value","pct"].map(m=>(
                      <button key={m} onClick={()=>setChartMode(m)} style={{padding:"4px 10px",fontSize:11,fontWeight:chartMode===m?600:400,borderRadius:8,border:`1px solid ${chartMode===m?"#34D399":BOR}`,background:chartMode===m?"rgba(52,211,153,0.15)":"transparent",color:chartMode===m?"#34D399":TXT2,cursor:"pointer"}}>
                        {m==="value"?"£":"%"}
                      </button>
                    ))}
                  </div>
                  {["1M","3M","6M","1Y","YTD","All"].map(p=><PBtn key={p} label={p} active={chartP===p} onClick={()=>setChartP(p)}/>)}
                  <button onClick={()=>setShowSnapshots(true)} title="Fill in past values from a CSV file" style={{padding:"4px 10px",fontSize:11,borderRadius:8,border:`1px solid ${ACC}`,background:"rgba(96,165,250,0.1)",color:ACC,cursor:"pointer",fontWeight:500,marginLeft:6}}>↑ Load history</button>
                </div>
              </div>
              <LineChart points={snapshotOT} color={ACC} height={180} mode={chartMode} signColors/>
              {showSnapshots&&<SnapshotsDialog account={account} onClose={()=>setShowSnapshots(false)}
                onLoaded={()=>fetch(`${DB}/snapshots?account=${account}`).then(r=>r.json()).then(s=>setDbSnapshots(s||[])).catch(e=>console.error("Snapshots reload:",e))}/>}
            </div>
            <div style={card}>
              <div style={{marginBottom:10}}>
                <div style={{fontSize:14,fontWeight:600,color:TXT}}>Portfolio composition</div>
                <div style={{fontSize:11,color:TXT3}}>Market value (£)</div>
              </div>
              <div style={{display:"flex",alignItems:"center",gap:20,flexWrap:"wrap"}}>
                <PieChart slices={pieSlices} selected={selSlice} onSelect={setSelSlice}/>
                <div style={{flex:1,minWidth:160,display:"flex",flexDirection:"column",gap:6}}>
                  {pieSlices.map((s,i)=>(
                    <div key={i} onClick={()=>setSelSlice(selSlice===i?null:i)} style={{display:"flex",alignItems:"center",gap:8,fontSize:13,cursor:"pointer",padding:"5px 8px",borderRadius:8,background:selSlice===i?SURF2:"transparent",transition:"background .15s"}}>
                      <span style={{width:10,height:10,borderRadius:2,background:s.color,flexShrink:0}}/>
                      <span style={{flex:1,color:TXT,fontWeight:selSlice===i?600:400,textAlign:"left"}}>{s.label}</span>
                      <span style={{color:TXT2,fontSize:12}}>{fmt(s.value,0)}</span>
                      <span style={{color:TXT3,fontSize:11}}>{(s.value/pieSlices.reduce((a,x)=>a+x.value,0)*100).toFixed(1)}%</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── HOLDINGS ── */}
        {tab==="holdings"&&(
          <div>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:4,flexWrap:"wrap",gap:8}}>
              <div style={{fontSize:14,fontWeight:600,color:TXT}}>Current positions</div>
              <button onClick={()=>{
                // Instrument information is added in the export pop-up
                setExportRows(holdings.map(h=>({
                  ticker:h.ticker,shares:h.shares,
                  avg_cost_gbp:h.avgCost,total_spent_gbp:h.totalSpent,
                  market_value_gbp:h.marketValue,unrealised_gbp:h.unrealised,
                  unrealised_pct:h.unrealisedPct,earned_gbp:h.earned,earned_pct:h.earnedPct,
                  realised_gbp:h.totalRealised,divs_gbp:h.totalDivs,
                })));
              }} style={{padding:"6px 14px",fontSize:12,borderRadius:8,border:`1px solid ${ACC}`,background:"rgba(96,165,250,0.1)",color:ACC,cursor:"pointer",fontWeight:500}}>
                ↓ Export JSON
              </button>
              {exportRows&&<ExportDialog rows={exportRows} details={instrumentDetails} onClose={()=>setExportRows(null)}/>}
            </div>
            <div style={{fontSize:11,color:TXT3,marginBottom:12}}>
              Cost basis and prices from the local database (GBP) · Earned = realised + dividends + unrealised
            </div>
            <div style={card}>
              <div style={{overflowX:"auto"}}>
                <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
                  <thead>
                    <tr style={{borderBottom:`1px solid ${BOR}`}}>
                      {["Instrument","Shares","Avg cost (£)","Total spent (£)","Market value (£)","Unrealised (£)","Unreal %","Earned (£)","Earned %"].map((h,i)=>(
                        <th key={h} style={{textAlign:i===0?"left":"right",padding:"8px",fontWeight:500,color:TXT3,whiteSpace:"nowrap",fontSize:11}}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {holdings.map(h=>(
                      <tr key={h.ticker} style={{borderBottom:`1px solid ${BOR}`}} onMouseEnter={e=>e.currentTarget.style.background=SURF2} onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                        <td style={{padding:"10px 8px",textAlign:"left"}}>
                          <div style={{display:"flex",alignItems:"center",gap:6}}>
                            <div style={{width:8,height:8,borderRadius:2,background:h.color,flexShrink:0}}/>
                            <div>
                              <div style={{fontWeight:600,color:TXT}}>{nameOf(h.ticker)}</div>
                              {nameOf(h.ticker)!==h.ticker&&<div style={{fontSize:10,color:TXT3,marginTop:1}}>{h.ticker}</div>}
                            </div>
                          </div>
                        </td>
                        <td style={{padding:"10px 8px",textAlign:"right",color:TXT2}}>{h.shares.toFixed(4)}</td>
                        <td style={{padding:"10px 8px",textAlign:"right",color:TXT2}}>£{h.avgCost.toFixed(2)}</td>
                        <td style={{padding:"10px 8px",textAlign:"right",color:TXT2}}>£{h.totalSpent.toFixed(0)}</td>
                        <td style={{padding:"10px 8px",textAlign:"right",fontWeight:600,color:TXT}}>£{h.marketValue.toFixed(0)}</td>
                        <td style={{padding:"10px 8px",textAlign:"right",color:pc(h.unrealised),fontWeight:600}}>£{h.unrealised.toFixed(0)}</td>
                        <td style={{padding:"10px 8px",textAlign:"right",color:pc(h.unrealisedPct)}}>{fmtPct(h.unrealisedPct)}</td>
                        <td style={{padding:"10px 8px",textAlign:"right",color:pc(h.earned),fontWeight:700}}>£{h.earned.toFixed(0)}</td>
                        <td style={{padding:"10px 8px",textAlign:"right"}}>
                          <span style={{padding:"2px 8px",borderRadius:6,background:pc(h.earnedPct)+"22",color:pc(h.earnedPct),fontWeight:700,fontSize:12}}>{fmtPct(h.earnedPct)}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={{borderTop:`1px solid ${BOR}`}}>
                      <td colSpan={4} style={{padding:"10px 8px",fontWeight:700,color:TXT}}>Total</td>
                      <td style={{padding:"10px 8px",textAlign:"right",fontWeight:600,color:TXT}}>£{totalCost.toFixed(0)}</td>
                      <td/>
                      <td style={{padding:"10px 8px",textAlign:"right",fontWeight:700,color:TXT}}>£{totalMV.toFixed(0)}</td>
                      <td style={{padding:"10px 8px",textAlign:"right",fontWeight:700,color:pc(totalUnreal)}}>£{totalUnreal.toFixed(0)}</td>
                      <td style={{padding:"10px 8px",textAlign:"right",color:pc(totalCost>0?totalUnreal/totalCost*100:0)}}>{fmtPct(totalCost>0?totalUnreal/totalCost*100:0)}</td>
                      <td colSpan={2}/>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ── DIVIDENDS ── */}
        {tab==="dividends"&&(
          <div>
            <div style={card}>
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:12,flexWrap:"wrap",gap:8}}>
                <div><div style={{fontSize:14,fontWeight:600,color:TXT}}>Cumulative dividends over time</div><div style={{fontSize:11,color:TXT3}}>From DB</div></div>
                <div style={{display:"flex",gap:5}}>{["1M","6M","1Y","All"].map(p=><PBtn key={p} label={p} active={divChartP===p} onClick={()=>setDivChartP(p)}/>)}</div>
              </div>
              <LineChart points={divsOT} color="#34D399" height={160}/>
            </div>
            <div style={card}>
              <div style={{fontSize:14,fontWeight:600,color:TXT,marginBottom:4}}>Dividends by instrument</div>
              <div style={{fontSize:11,color:TXT3,marginBottom:14}}>Last 12 months</div>
              <div style={{display:"flex",alignItems:"center",gap:24,flexWrap:"wrap"}}>
                <PieChart slices={divPieSlices} selected={selDivSlice} onSelect={setSelDivSlice} size={180}/>
                <div style={{flex:1,minWidth:160,display:"flex",flexDirection:"column",gap:7}}>
                  {divsByTickerLast12.map(([t,v],i)=>{
                    const total12=divsByTickerLast12.reduce((s,[,x])=>s+x,0);
                    return(
                      <div key={t} onClick={()=>setSelDivSlice(selDivSlice===i?null:i)} style={{display:"flex",alignItems:"center",gap:8,fontSize:13,cursor:"pointer",padding:"4px 8px",borderRadius:8,background:selDivSlice===i?SURF2:"transparent",transition:"background .15s"}}>
                        <span style={{width:10,height:10,borderRadius:2,background:COLORS[i%COLORS.length],flexShrink:0}}/>
                        <span title={t} style={{flex:1,color:TXT,fontWeight:selDivSlice===i?600:400,textAlign:"left"}}>{nameOf(t)}</span>
                        <span style={{color:"#34D399",fontWeight:500}}>{fmt(v)}</span>
                        <span style={{color:TXT3,fontSize:11}}>{(v/total12*100).toFixed(1)}%</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            <div style={card}>
              <div style={{fontSize:14,fontWeight:600,color:TXT,marginBottom:12}}>Monthly dividends — last 12 months</div>
              <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
                <thead><tr style={{borderBottom:`1px solid ${BOR}`}}>{["Month","Received","Cumulative"].map(h=><th key={h} style={{textAlign:h==="Month"?"left":"right",padding:"6px 8px",fontWeight:500,color:TXT3}}>{h}</th>)}</tr></thead>
                <tbody>{last12Divs.map((p,i)=>(
                  <tr key={i} style={{borderBottom:`1px solid ${BOR}`}}>
                    <td style={{padding:"8px",color:TXT2}}>{p.label}</td>
                    <td style={{padding:"8px",textAlign:"right",color:"#34D399"}}>{fmt(p.monthly)}</td>
                    <td style={{padding:"8px",textAlign:"right",color:TXT}}>{fmt(p.v)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── TRANSACTIONS ── */}
        {tab==="benchmark"&&<BenchmarkTab key={account} account={account}/>}

        {tab==="transactions"&&(
          <div>
            <div style={{...card,marginBottom:10}}>
              <div style={{fontSize:13,fontWeight:600,color:TXT,marginBottom:10}}>Filter by type</div>
              <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
                <Tag color="#8B90A8" active={txFilter===null} onClick={()=>setTxFilter(null)}>All</Tag>
                {uniqueTypes.map(t=>(
                  <Tag key={t} active={txFilter===t} onClick={()=>setTxFilter(txFilter===t?null:t)}
                    color={/sell/i.test(t)?"#F87171":/buy/i.test(t)?"#60A5FA":/dividend/i.test(t)?"#34D399":t==="Deposit"?"#FBBF24":t==="Withdrawal"?"#A78BFA":"#8B90A8"}>
                    {t}
                  </Tag>
                ))}
              </div>
            </div>
            <div style={card}>
              <div style={{fontSize:14,fontWeight:600,color:TXT,marginBottom:4}}>
                {txFilter||"All"} transactions
                <span style={{fontSize:11,color:TXT3,fontWeight:400,marginLeft:8}}>({filteredTx.length})</span>
              </div>
              <div style={{overflowX:"auto"}}>
                <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
                  <thead>
                    <tr style={{borderBottom:`1px solid ${BOR}`}}>
                      {["Date","Type","Account","Instrument","Shares","Total (£)","Result (£)"].map((h,i)=>(
                        <th key={h} style={{textAlign:i<4?"left":"right",padding:"6px 8px",fontWeight:500,color:TXT3,whiteSpace:"nowrap"}}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTx.slice(0,300).map((r,i)=>(
                      <tr key={i} style={{borderBottom:`1px solid ${BOR}`}} onMouseEnter={e=>e.currentTarget.style.background=SURF2} onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                        <td style={{padding:"7px 8px",color:TXT2,whiteSpace:"nowrap"}}>{new Date(r.date).toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"2-digit"})}</td>
                        <td style={{padding:"7px 8px"}}><Tag color={/sell/i.test(r.type)?"#F87171":/buy/i.test(r.type)?"#60A5FA":/dividend/i.test(r.type)?"#34D399":r.type==="Deposit"?"#FBBF24":"#8B90A8"}>{r.type}</Tag></td>
                        <td style={{padding:"7px 8px"}}><Tag color="#60A5FA">{accounts.find(a=>a.id===r.account)?.name||"—"}</Tag></td>
                        <td style={{padding:"7px 8px",textAlign:"left"}}>
                          <div style={{fontWeight:600,color:TXT}}>{r.ticker?nameOf(r.ticker):"—"}</div>
                          {r.ticker&&nameOf(r.ticker)!==r.ticker&&<div style={{fontSize:10,color:TXT3,marginTop:1}}>{r.ticker}</div>}
                        </td>
                        <td style={{padding:"7px 8px",textAlign:"right",color:TXT2}}>{r.shares!=null?Number(r.shares).toFixed(4):"—"}</td>
                        <td style={{padding:"7px 8px",textAlign:"right",color:TXT}}>{r.total_gbp!=null?fmt(r.total_gbp):"—"}</td>
                        <td style={{padding:"7px 8px",textAlign:"right",color:r.result_gbp?pc(r.result_gbp):TXT3,fontWeight:r.result_gbp?600:400}}>{r.result_gbp?fmt(r.result_gbp):"—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filteredTx.length>300&&<div style={{textAlign:"center",fontSize:12,color:TXT3,marginTop:10}}>Showing 300 of {filteredTx.length}</div>}
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}