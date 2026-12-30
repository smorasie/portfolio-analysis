import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { T212_BASE, DB_BASE } from "./config";
import { BG, SURF, SURF2, BOR, TXT, TXT2, TXT3, ACC, accountColor } from "./theme";
import { accountLabel, chartLine } from "../shared/accounts.js";
import { windowOf } from "../shared/chart.js";
import { axisGbp, axisPct } from "./format";
import ChartCard from "./ChartCard";
import Chart from "./Chart";
import ExportDialog from "./ExportDialog";
import SnapshotsDialog from "./SnapshotsDialog";
import BenchmarkTab from "./BenchmarkTab";
import DepositsTab from "./DepositsTab";

// ── Constants ─────────────────────────────────────────────────────────────
const COLORS=["#60A5FA","#34D399","#F87171","#A78BFA","#FBBF24","#38BDF8","#FB923C","#E879F9","#4ADE80","#F472B6","#818CF8","#2DD4BF"];
const card={background:SURF,borderRadius:14,padding:"1.1rem 1.25rem",border:`1px solid ${BOR}`,marginBottom:14};
const mc={background:SURF2,borderRadius:10,padding:"0.9rem 1rem",border:`1px solid ${BOR}`};
const MONTHS=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DB=DB_BASE;

const fmt=(n,d=2)=>n==null||isNaN(n)?"—":(n<0?"-":"")+"£"+Math.abs(n).toLocaleString(undefined,{minimumFractionDigits:d,maximumFractionDigits:d});
const fmtPct=n=>!isFinite(n)||n==null?"—":(n>=0?"+":"")+n.toFixed(2)+"%";
const pc=n=>n>=0?"#34D399":"#F87171";

// ── T212 API ──────────────────────────────────────────────────────────────
function cleanTicker(t=""){
  return t
    .replace(/_[A-Z]{2}_EQ$|_EQ$|_US$|_UK$|_DE$|_L$/,"")
    .replace(/l$/,"");
}

async function fetchPositions(){
  try{
    const r=await fetch(`${T212_BASE}/api/v0/equity/positions`);
    if(!r.ok)return null;  // null: no live prices, which is not the same as no positions
    const data=await r.json();
    if(data?.code==="BusinessException"){console.warn("T212:",data.errorMessage);return null;}
    const items=Array.isArray(data)?data:(data.items||data.positions||[]);
    // Extract only what we need: ticker + currentValue in GBP, and the
    // instrument's real name, which the export pop-up shows
    return items.map(p=>({
      ticker: cleanTicker(p.instrument?.ticker||p.ticker||""),
      currentValue: p.walletImpact?.currentValue||0,  // already GBP
      instrument: {
        name: p.instrument?.name||"",
        isin: p.instrument?.isin||"",
        t212Ticker: p.instrument?.ticker||p.ticker||"",
        currency: p.instrument?.currency||"",
      },
    }));
  }catch(e){console.error("Positions fetch:",e);return null;}
}

async function fetchCash(){
  try{
    const r=await fetch(`${T212_BASE}/api/v0/equity/account/cash`);
    if(!r.ok)return null;
    const data=await r.json();
    return typeof data?.free==="number"?data:null;
  }catch{return null;}
}

// ── UI Components ─────────────────────────────────────────────────────────
function Tag({children,color,onClick,active}){
  return(
    <span onClick={onClick} style={{fontSize:11,padding:"3px 8px",borderRadius:6,background:active?color:color+"22",color:active?"#fff":color,fontWeight:600,whiteSpace:"nowrap",cursor:onClick?"pointer":"default",border:`1px solid ${active?color:color+"44"}`,transition:"all .15s"}}>
      {children}
    </span>
  );
}

function AccountTag({id}){
  return <span style={{display:"inline-flex",alignItems:"center",gap:6,fontSize:12,color:TXT2,whiteSpace:"nowrap"}}><span style={{width:8,height:8,borderRadius:"50%",background:accountColor(id)}}/>{accountLabel(id)}</span>;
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
    const st=slices.slice(0,i).reduce((n,q)=>n+q.value,0)/total,en=st+s.value/total;
    const a1=st*2*Math.PI-Math.PI/2,a2=en*2*Math.PI-Math.PI/2;
    const exp=(selected===i||hov===i)?5:0;
    const mid=(a1+a2)/2,ox=Math.cos(mid)*exp,oy=Math.sin(mid)*exp;
    if(en-st>=1)return <circle key={i} cx={cx+ox} cy={cy+oy} r={R} fill={s.color} stroke={BG} strokeWidth="2" style={{cursor:"pointer",transition:"all .2s"}} onClick={()=>onSelect(selected===i?null:i)} onMouseEnter={()=>setHov(i)} onMouseLeave={()=>setHov(null)}/>;
    const lg=en-st>0.5?1:0;
    const x1=cx+ox+R*Math.cos(a1),y1=cy+oy+R*Math.sin(a1),x2=cx+ox+R*Math.cos(a2),y2=cy+oy+R*Math.sin(a2);
    return <path key={i} d={`M${cx+ox},${cy+oy} L${x1},${y1} A${R},${R} 0 ${lg} 1 ${x2},${y2} Z`} fill={s.color} stroke={BG} strokeWidth="2" style={{cursor:"pointer",transition:"all .2s"}} onClick={()=>onSelect(selected===i?null:i)} onMouseEnter={()=>setHov(i)} onMouseLeave={()=>setHov(null)}/>;
  });
  const act=hov!=null?slices[hov]:selected!=null?slices[selected]:null;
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

// ── Main App ──────────────────────────────────────────────────────────────
const fmtDate=t=>new Date(t).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
// Stored dates without an offset are UTC
const utc=d=>Date.parse(/(Z|[+-]\d{2}:?\d{2})$/.test(d)?d.replace(" ","T"):`${d.replace(" ","T")}Z`);
const sumOf=(list,f)=>list.reduce((s,x)=>s+(f(x)??0),0);
const lowerFirst=t=>t.charAt(0).toLowerCase()+t.slice(1);
const readHash=()=>window.location.hash.slice(1)||"all";

// Where an account's value comes from, when it isn't live
// The accounts money was moved in from (sign 1) or out to (-1)
function others(a,sign){
  return [...new Set(a.money.filter(m=>m.other&&m.amount*sign>0&&m.t>(a.period.since??-Infinity)).map(m=>accountLabel(m.other)))].join(", ");
}

function valueNote(a){
  if(a.closed)return `Closed ${fmtDate(a.closed)}`;
  if(a.live)return a.demo?"Demo prices":"Live";
  const {kind,t}=a.valueFrom;
  return {file:`From your file, ${t&&fmtDate(t)}`,prices:`At closing prices, ${t&&fmtDate(t)}`,recorded:`Recorded ${t&&fmtDate(t)}`,cost:"At cost"}[kind];
}

export default function App(){
  // Which dashboard is open: "all" or an account. Kept in the address, so it can be bookmarked
  const[picked,setPicked]=useState(readHash);
  const[tab,setTab]=useState("overview");
  const[selSlice,setSelSlice]=useState(null);
  const[selDivSlice,setSelDivSlice]=useState(null);
  const[chartP,setChartP]=useState("All");
  const[divChartP,setDivChartP]=useState("All");
  const[txFilter,setTxFilter]=useState(null);
  const[pickedMode,setChartMode]=useState(null);
  const[exportRows,setExportRows]=useState(null);  // set while the export pop-up is open
  const[showSnapshots,setShowSnapshots]=useState(false);

  // ── DB state ────────────────────────────────────────────────────────────
  const[accountData,setAccountData]=useState({accounts:[],liveAccount:null});
  // The demo's data ends on a fixed day, which it treats as today
  const now=useMemo(()=>accountData.today?new Date(accountData.today):new Date(),[accountData.today]);
  const[dbError,setDbError]=useState(false);
  const[dbDividends,setDbDividends]=useState([]);
  const[dbTransactions,setDbTransactions]=useState([]);
  const[dbInterest,setDbInterest]=useState([]);  // interest on uninvested cash
  const[dbLoading,setDbLoading]=useState(true);

  // ── T212 state ──────────────────────────────────────────────────────────
  const[liveValues,setLiveValues]=useState(null);  // ticker -> currentValue in GBP
  const[instrumentDetails,setInstrumentDetails]=useState({});  // ticker -> name, ISIN, T212 ticker
  const[dbInstruments,setDbInstruments]=useState([]);  // names saved by the sync, incl. sold instruments
  const[cash,setCash]=useState(null);
  const[apiLoading,setApiLoading]=useState(true);
  const fetchedRef=useRef(false);

  useEffect(()=>{
    const onHash=()=>{setPicked(readHash());setTab("overview");setSelSlice(null);setSelDivSlice(null);setTxFilter(null);};
    window.addEventListener("hashchange",onHash);
    return()=>window.removeEventListener("hashchange",onHash);
  },[]);

  const loadAccounts=()=>fetch("/api/accounts").then(r=>{if(!r.ok)throw new Error(`Server returned ${r.status}`);return r.json();});

  // Load DB data
  useEffect(()=>{
    Promise.all([
      loadAccounts(),
      fetch(`${DB}/dividends`).then(r=>r.json()),
      fetch(`${DB}/transactions`).then(r=>r.json()),
      fetch(`${DB}/instruments`).then(r=>r.ok?r.json():[]).catch(()=>[]),
      fetch(`${DB}/cash-interest`).then(r=>r.ok?r.json():[]).catch(()=>[]),
    ]).then(([accts,divs,txs,insts,interest])=>{
      setDbInterest(interest||[]);
      setDbInstruments(insts||[]);
      setAccountData(accts);
      setDbDividends(divs||[]);
      setDbTransactions(txs||[]);
    }).catch(e=>{console.error("DB load error:",e);setDbError(true);})
    .finally(()=>setDbLoading(false));
  },[]);

  // Load T212 — exactly once
  useEffect(()=>{
    if(fetchedRef.current)return;
    fetchedRef.current=true;
    Promise.all([fetchPositions(),fetchCash()]).then(([positions,cashData])=>{
      const map={};
      const details={};
      (positions||[]).forEach(p=>{map[p.ticker]=p.currentValue;details[p.ticker]=p.instrument;});
      setLiveValues(positions&&map);
      setInstrumentDetails(details);
      setCash(cashData);
      setApiLoading(false);
    });
  },[]);

  // ── Live position map — remove stale liveMap reference ───────────────

  // ── Merge DB positions with live GBP values ───────────────────────────
  // Instrument names as Trading 212 shows them; falls back to the ticker
  const names=useMemo(()=>{
    const m={};
    accountData.accounts.forEach(a=>a.holdings.forEach(h=>{if(h.name)m[h.ticker]=h.name;}));
    dbInstruments.forEach(i=>{if(i.name)m[i.ticker]=i.name;});
    Object.entries(instrumentDetails).forEach(([t,d])=>{if(d?.name)m[t]=d.name;});
    return m;
  },[accountData,dbInstruments,instrumentDetails]);
  const nameOf=useCallback(t=>names[t]||t,[names]);

  // ── Accounts, with live prices where there are any ────────────────────
  // Trading 212 gives live prices for one account: the one the API key belongs to
  const liveOk=liveValues!==null&&cash!==null;
  const accounts=useMemo(()=>{
    const colors=new Map();
    const colorOf=t=>{if(!colors.has(t))colors.set(t,COLORS[colors.size%COLORS.length]);return colors.get(t);};
    return accountData.accounts.map(a=>{
      const live=liveOk&&a.id===accountData.liveAccount&&!a.closed;
      const rows=a.holdings.map(h=>{
        // All in GBP. null when there is no price, which is not the same as worth nothing
        const marketValue=live?liveValues[h.ticker]??null:h.value;
        const unrealised=marketValue===null?null:marketValue-h.cost;
        const earned=unrealised===null?null:h.realised+h.dividends+unrealised;
        return{
          key:`${a.id}:${h.ticker}`,account:a.id,ticker:h.ticker,shares:h.shares,
          avgCost:h.cost/h.shares,totalSpent:h.cost,marketValue,unrealised,
          unrealisedPct:unrealised===null||!h.cost?null:unrealised/h.cost*100,
          // Of all that was ever spent on it: earnings include shares sold since
          earned,earnedPct:earned===null||!h.spent?null:earned/h.spent*100,
          totalRealised:h.realised,totalDivs:h.dividends,color:colorOf(h.ticker),
        };
      }).sort((x,y)=>(y.marketValue??0)-(x.marketValue??0));
      const cashFree=live?cash.free:a.cash;
      const complete=rows.every(h=>h.marketValue!==null);
      const value=live&&complete?sumOf(rows,h=>h.marketValue)+cashFree:a.value;
      const cost=sumOf(rows,h=>h.totalSpent);
      // The money behind what is in the account now: since it was last emptied. A holdings file
      // has no deposits, so what was earned is known only for what is held now
      const period=a.periods?.at(-1)??null;
      const moneyIn=a.source==="file"?cost+cashFree:period?period.paidIn+period.movedIn:0;
      const earned=a.source==="file"?value-moneyIn:period?period.earned??value-period.net:0;
      return{...a,demo:accountData.demo,live:live&&complete,rows,cost,cashFree,value,period,moneyIn,earned,earnedPct:moneyIn>0?earned/moneyIn*100:null};
    });
  },[accountData,liveValues,cash,liveOk]);

  const account=accounts.find(a=>a.id===picked)??null;  // null: all accounts together
  const shown=useMemo(()=>account?[account]:accounts,[account,accounts]);
  const files=accounts.filter(a=>a.source==="file");
  const isFile=account?.source==="file";
  const inView=useCallback(r=>!account||(r.account??accountData.liveAccount)===account.id,[account,accountData]);
  const dividends=useMemo(()=>dbDividends.filter(inView),[dbDividends,inView]);
  const interest=useMemo(()=>dbInterest.filter(inView),[dbInterest,inView]);
  const transactions=useMemo(()=>dbTransactions.filter(inView),[dbTransactions,inView]);

  // ── Totals ────────────────────────────────────────────────────────────
  const holdings=useMemo(()=>shown.flatMap(a=>a.rows).sort((x,y)=>(y.marketValue??0)-(x.marketValue??0)),[shown]);
  const pricesMissing=holdings.some(h=>h.marketValue===null);
  const totalValue=sumOf(shown,a=>a.value);
  const cashFree=sumOf(shown,a=>a.cashFree);
  // Your own money: what came from your bank and hasn't gone back. Moves between accounts cancel out
  const tracked=shown.filter(a=>a.period);
  const fromBank=sumOf(tracked,a=>a.period.paidIn-a.period.paidOut);
  const ownMoney=fromBank+sumOf(files,a=>a.moneyIn);
  const totalEarned=sumOf(shown,a=>a.earned);
  const totalEarnedPct=account?account.earnedPct:ownMoney>0?totalEarned/ownMoney*100:null;
  // Earlier times an account was in use, before it was emptied: listed under Deposits, not counted above
  const earlier=tracked.flatMap(a=>a.periods.slice(0,-1).map(p=>({label:a.label,...p})));
  const sinceOf=new Map(tracked.map(a=>[a.id,a.period.since]));
  const counts=r=>utc(r.date)>(sinceOf.get(r.account??accountData.liveAccount)??-Infinity);
  const totalCost=sumOf(holdings,h=>h.totalSpent);
  const totalHeld=pricesMissing?null:sumOf(holdings,h=>h.marketValue);
  const totalUnreal=pricesMissing?null:totalHeld-totalCost;
  const totalRealised=sumOf(transactions.filter(counts),r=>r.result_gbp);
  const countedDivs=dividends.filter(counts),countedInterest=interest.filter(counts);
  const totalDivs=sumOf(countedDivs,d=>d.amount_gbp);
  const totalInterest=sumOf(countedInterest,i=>i.amount_gbp);

  // ── Main chart ────────────────────────────────────────────────────────
  // Values add up, so all accounts are stacked; earnings can be negative and percentages
  // don't add up, so those are lines
  const today=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate());
  const chartMode=pickedMode??(account?"earned":"value");
  // With live prices, a line ends on what the account is worth now, like the figures above it
  const histories=useMemo(()=>shown.map(a=>({a,history:a.live?[...a.history.filter(p=>p.t<today),{t:today,value:a.value,invested:a.investedNow}]:a.history})),[shown,today]);
  const chartRange=useMemo(()=>{
    const ts=histories.flatMap(({history})=>history.length?[history[0].t,history.at(-1).t]:[]);
    return ts.length?{first:Math.min(...ts),last:Math.max(...ts)}:null;
  },[histories]);
  const chartWindow=chartRange&&windowOf(chartP,chartRange);
  const from=chartWindow?.from,to=chartWindow?.to;
  const linesFor=useCallback(mode=>from===undefined?[]:histories.map(({a,history})=>{
    const cutoff=from<=chartRange.first?-Infinity:from;
    const points=chartLine(history,{mode,cutoff,until:to,fromGain:a.source==="file"});
    return{id:a.id,name:a.label,color:accountColor(a.id),ended:!!a.closed&&a.closed<to,points};
  // An account closed before the window has nothing to show
  }).filter(l=>l.points.length>1||(l.points.length===1&&!l.ended&&l.points[0].t>=from)),[histories,chartRange,from,to]);
  const fmtLine=chartMode==="pct"?fmtPct:v=>fmt(v,2);
  const lines=useMemo(()=>linesFor(chartMode).map(l=>({...l,
    note:l.ended?`${chartMode==="value"?"":`${chartMode==="pct"?fmtPct(l.points.at(-1).v):fmt(l.points.at(-1).v,0)}, `}closed ${fmtDate(l.points.at(-1).t)}`:chartMode==="pct"?fmtPct(l.points.at(-1).v):fmt(l.points.at(-1).v,0)})),[linesFor,chartMode]);
  // One account: everything about the day pointed at, whichever view is shown
  const dayDetails=useMemo(()=>{
    if(!account)return undefined;
    const on=mode=>new Map((linesFor(mode)[0]?.points??[]).map(p=>[p.t,p.v]));
    const earned=on("earned"),returns=on("pct"),points=new Map(histories[0].history.map(p=>[p.t,p]));
    return t=>[
      {name:"Value",value:fmt(points.get(t)?.value)},
      {name:account.source==="file"?"Cost":"Earned since start",value:fmt(account.source==="file"?points.get(t)?.invested:earned.get(t))},
      {name:"Return since start",value:fmtPct(returns.get(t))},
    ];
  },[account,histories,linesFor]);
  const endTotal=sumOf(lines,l=>l.ended&&chartMode==="value"?0:l.points.at(-1)?.v);
  const chartHeadline=!lines.length||chartMode==="pct"&&!account?null:{
    value:chartMode==="value"?fmt(endTotal,0):`${endTotal>=0?"+":""}${chartMode==="pct"?fmtPct(endTotal).replace("+",""):fmt(endTotal,0)}`,
    color:chartMode==="value"?TXT:pc(endTotal),
    text:chartMode==="value"?`on ${fmtDate(to)}`:`${fmtDate(Math.max(from,Math.min(...lines.map(l=>l.points[0].t))))} – ${fmtDate(Math.max(...lines.map(l=>l.points.at(-1).t)))}`,
  };

  // ── Dividends charts ──────────────────────────────────────────────────
  const divsByTickerLast12=useMemo(()=>{
    const cutoff=new Date(now);cutoff.setMonth(cutoff.getMonth()-12);
    const m={};
    dividends.filter(d=>new Date(d.date)>=cutoff).forEach(d=>{
      m[d.ticker]=(m[d.ticker]||0)+(d.amount_gbp||0);
    });
    return Object.entries(m).sort((a,b)=>b[1]-a[1]);
  },[dividends,now]);

  const divPieSlices=useMemo(()=>divsByTickerLast12.map(([t,value],i)=>({label:nameOf(t),value,color:COLORS[i%COLORS.length]})),[divsByTickerLast12,nameOf]);

  // Running total of dividends, by the day they were paid
  const divDays=useMemo(()=>{
    const m=new Map();
    dividends.forEach(d=>{const t=Math.floor(utc(d.date)/864e5)*864e5;m.set(t,[...(m.get(t)??[]),d]);});
    return m;
  },[dividends]);
  const divRange=useMemo(()=>divDays.size?{first:Math.min(...divDays.keys())-864e5,last:today}:null,[divDays,today]);
  const divWindow=divRange&&windowOf(divChartP,divRange);
  const divFrom=divWindow?.from,divTo=divWindow?.to;
  const divPoints=useMemo(()=>{
    if(divFrom===undefined)return[];
    const paid=[...divDays].filter(([t])=>t>divFrom&&t<=divTo).sort((a,b)=>a[0]-b[0]);
    const points=paid.reduce((list,[t,ds])=>[...list,{t,v:list.at(-1).v+sumOf(ds,d=>d.amount_gbp)}],[{t:divFrom,v:0}]);
    return points.at(-1).t<divTo?[...points,{t:divTo,v:points.at(-1).v}]:points;
  },[divDays,divFrom,divTo]);
  const divDetails=t=>[
    ...(t>divFrom?divDays.get(t)??[]:[]).map(d=>({name:nameOf(d.ticker),value:fmt(d.amount_gbp)})),
    {name:"Total since start",value:fmt(divPoints.filter(p=>p.t<=t).at(-1)?.v),strong:divDays.has(t)&&t>divFrom},
  ];

  const last12Divs=useMemo(()=>{
    const m={};
    dividends.forEach(d=>{const k=new Date(utc(d.date)).toISOString().slice(0,7);m[k]=(m[k]||0)+(d.amount_gbp||0);});
    const start=new Date(Date.UTC(now.getFullYear(),now.getMonth()-11,1)).toISOString().slice(0,7);
    return Object.entries(m).filter(([k])=>k>=start).sort().reduce((list,[k,v])=>[...list,{label:`${MONTHS[+k.slice(5)-1]} ${k.slice(2,4)}`,monthly:v,v:(list.at(-1)?.v??0)+v}],[]);
  },[dividends,now]);

  // ── Pie chart slices ──────────────────────────────────────────────────
  // The same instrument in two accounts is one slice
  const pieSlices=useMemo(()=>{
    const m=new Map();
    holdings.forEach(h=>{
      const x=m.get(h.ticker)??{label:nameOf(h.ticker),value:0,color:h.color};
      x.value+=h.marketValue??0;m.set(h.ticker,x);
    });
    const sl=[...m.values()].sort((a,b)=>b.value-a.value);
    if(cashFree>1)sl.push({label:"Cash",value:cashFree,color:"#4B5563"});
    return sl;
  },[holdings,cashFree,nameOf]);

  // ── Transaction filters ───────────────────────────────────────────────
  const uniqueTypes=useMemo(()=>[...new Set(transactions.map(r=>r.type))].sort(),[transactions]);
  const filteredTx=useMemo(()=>{
    return txFilter?transactions.filter(r=>r.type===txFilter):transactions;
  },[transactions,txFilter]);

  const isLoading=apiLoading||dbLoading;

  if(isLoading){
    return(
      <div style={{fontFamily:"system-ui,sans-serif",background:BG,minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",gap:16,color:TXT2,fontSize:14}}>
        <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
        <div style={{width:24,height:24,border:`3px solid ${BOR}`,borderTop:`3px solid ${ACC}`,borderRadius:"50%",animation:"spin 0.8s linear infinite"}}/>
        Loading portfolio…
      </div>
    );
  }

  if(dbError){
    return(
      <div style={{fontFamily:"system-ui,sans-serif",background:BG,minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",gap:8,color:TXT2,fontSize:14,padding:20}}>
        <div style={{fontSize:16,fontWeight:600,color:TXT}}>Your data couldn't be loaded</div>
        <div>The data server isn't answering. Your database isn't affected.</div>
        <div>Run <b>npm start</b>, or <b>npm run proxy</b> next to <b>npm run dev</b>, then refresh this page.</div>
      </div>
    );
  }

  const tabs=isFile?["overview","holdings"]:account?["overview","holdings","deposits","dividends","transactions"]:["overview","holdings","benchmark","deposits","dividends","transactions"];
  const liveExpected=shown.some(a=>a.id===accountData.liveAccount&&!a.closed);
  const liveShown=shown.some(a=>a.live);
  const badge=liveShown?"#34D399":liveExpected?"#FBBF24":TXT2;

  return(
    <div style={{fontFamily:"system-ui,sans-serif",padding:"1.25rem",background:BG,minHeight:"100vh",color:TXT}}>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      <div style={{maxWidth:980,margin:"0 auto"}}>

        {/* Header */}
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:16,flexWrap:"wrap",gap:10}}>
          <div>
            <div style={{fontSize:22,fontWeight:700,color:TXT,marginBottom:2,textAlign:"left"}}>{account?`${account.label} dashboard`:"Portfolio dashboard"}</div>
            <div style={{fontSize:12,color:TXT3,textAlign:"left"}}>{holdings.length} positions{!isFile&&` · ${transactions.length} transactions · ${dividends.length} dividends`}</div>
          </div>
          <div style={{display:"flex",gap:8,alignItems:"center"}}>
            <div style={{padding:"5px 12px",background:badge+"1A",borderRadius:8,border:`1px solid ${badge}40`,fontSize:12,color:badge}}>
              {accountData.demo?"Demo: made-up data":liveShown?(accounts.length>1?`✓ ${accountLabel(accountData.liveAccount)} live`:"✓ Live"):liveExpected?"⚠ Live prices unavailable":valueNote(shown[0]??{closed:null,valueFrom:{}})} · Cash: {fmt(cashFree)}
            </div>
            <button onClick={()=>window.location.reload()} style={{padding:"5px 12px",fontSize:12,borderRadius:8,border:`1px solid ${BOR}`,background:SURF,color:TXT2,cursor:"pointer"}}>↻ Refresh</button>
          </div>
        </div>

        {/* Account switcher */}
        {accounts.length>1&&(
          <div role="group" aria-label="Dashboard" style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:14}}>
            {[{id:"all",label:"All accounts"},...accounts].map(a=>{
              const on=a.id===(account?.id??"all"),c=a.id==="all"?ACC:accountColor(a.id);
              return(
                <button key={a.id} aria-pressed={on} onClick={()=>{window.location.hash=a.id;}} style={{display:"flex",alignItems:"center",gap:7,padding:"7px 14px",fontSize:13,fontWeight:on?600:400,borderRadius:9,border:`1px solid ${on?c:BOR}`,background:on?c+"26":SURF,color:on?TXT:TXT2,cursor:"pointer"}}>
                  {a.id!=="all"&&<span style={{width:9,height:9,borderRadius:"50%",background:c}}/>}{a.label}{a.closed&&<span style={{fontSize:11,color:TXT2}}>closed</span>}
                </button>
              );
            })}
          </div>
        )}
        {liveExpected&&!liveShown&&(
          <div style={{fontSize:12,color:"#FBBF24",background:"rgba(251,191,36,0.08)",border:"1px solid rgba(251,191,36,0.25)",borderRadius:9,padding:"8px 12px",marginBottom:14,textAlign:"left"}}>
            Trading 212 isn't giving live prices, so {accountLabel(accountData.liveAccount)} values aren't live ({lowerFirst(valueNote(shown.find(a=>a.id===accountData.liveAccount)))}). If this doesn't go away in a minute, check T212_API_KEY in .env.
          </div>
        )}

        {/* Summary cards */}
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:10,marginBottom:16}}>
          {!account?.closed&&<StatCard label={account?"Account value":"Portfolio value"} value={fmt(totalValue,0)} sub={`Cash: ${fmt(cashFree,0)}`}/>}
          {isFile
            ?<StatCard label="Cost" value={fmt(account.moneyIn,0)} sub={`Holdings ${fmt(account.cost,0)}, cash ${fmt(cashFree,0)}`}/>
            :!account
            ?<StatCard label="Your money in" value={fmt(ownMoney,0)} sub={files.length?`${fmt(fromBank,0)} paid in, ${fmt(ownMoney-fromBank,0)} ${files.map(a=>a.label).join(", ")} at cost`:"Paid in from your bank"}/>
            :account.period&&<>
              <StatCard label="Paid in from bank" value={fmt(account.period.paidIn,0)} sub="New money"/>
              {account.period.movedIn>0&&<StatCard label="Moved in" value={fmt(account.period.movedIn,0)} sub={`From ${others(account,1)}`}/>}
              {account.period.movedOut>0&&<StatCard label="Moved out" value={fmt(account.period.movedOut,0)} sub={`To ${others(account,-1)}`}/>}
              {account.period.paidOut>0&&<StatCard label="Back to bank" value={fmt(account.period.paidOut,0)} sub="Withdrawn"/>}
            </>}
          <StatCard label={isFile?"Gain on holdings":"Total earned"} value={fmt(totalEarned)} subColor={pc(totalEarned)} sub={`${fmtPct(totalEarnedPct)} of ${isFile?"cost":account?"money put in":"your money"}`}/>
          {!isFile&&<>
            <StatCard label="Dividends" value={fmt(totalDivs)} sub={`${countedDivs.length} payments`}/>
            {countedInterest.length>0&&<StatCard label="Cash interest" value={fmt(totalInterest)} sub={`${countedInterest.length} payments`}/>}
            <StatCard label="Realised P&L" value={fmt(totalRealised)} subColor={pc(totalRealised)} sub="From all sells"/>
          </>}
        </div>
        {earlier.length>0&&<div style={{fontSize:12,color:TXT2,margin:"-4px 0 14px",textAlign:"left"}}>
          {earlier.map(p=>`Not counted above: ${p.label} from ${fmtDate(p.from)} to ${fmtDate(p.to)}, when you paid in ${fmt(p.paidIn,0)}, took ${fmt(p.paidOut+p.movedOut,0)} back out and earned ${fmt(p.earned,0)}.`).join(" ")} See Deposits.
        </div>}

        {/* Tabs */}
        <div style={{display:"flex",overflowX:"auto",borderBottom:`1px solid ${BOR}`,marginBottom:16}}>
          {tabs.map(t=>(
            <TBtn key={t} label={t.charAt(0).toUpperCase()+t.slice(1)} active={tab===t} onClick={()=>setTab(t)}/>
          ))}
        </div>

        {/* ── OVERVIEW ── */}
        {tab==="overview"&&(
          <div>
            {!account&&accounts.length>1&&(
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:10,marginBottom:14}}>
                {accounts.map(a=>(
                  <button key={a.id} onClick={()=>{window.location.hash=a.id;}} style={{textAlign:"left",font:"inherit",background:SURF,border:`1px solid ${BOR}`,borderLeft:`3px solid ${accountColor(a.id)}`,borderRadius:10,padding:"0.8rem 1rem",cursor:"pointer",color:TXT}}>
                    <div style={{display:"flex",justifyContent:"space-between",fontSize:12,color:TXT2}}><span style={{fontWeight:600,color:TXT}}>{a.label}</span><span>{totalValue>0&&a.value>0?`${(a.value/totalValue*100).toFixed(0)}% of total`:""}</span></div>
                    <div style={{fontSize:19,fontWeight:700}}>{fmt(a.value,0)}</div>
                    <div style={{fontSize:12,color:TXT2}}><span style={{color:pc(a.earned)}}>{a.earned>=0?"+":""}{fmt(a.earned,0)}</span> {a.source==="file"?"on holdings":"earned"} · {valueNote(a)}</div>
                  </button>
                ))}
              </div>
            )}
            <ChartCard title={{value:"Value over time",earned:"Earnings over time",pct:"Return over time"}[chartMode]}
              subtitle={{value:account?"What the account was worth":"What your accounts were worth, on top of each other",earned:"£ earned since the start, after money paid in and taken out",pct:"Time-weighted return since the start, whatever you paid in or took out"}[chartMode]}
              views={[["value","Value"],["earned","Earnings"],["pct","Return %"]]} view={chartMode} onView={setChartMode}
              choice={chartP} onChoice={setChartP} range={account?.history.length===1?null:chartRange} headline={account?.history.length===1?null:chartHeadline}
              actions={liveExpected&&<button onClick={()=>setShowSnapshots(true)} title="Fill in past values from a CSV file" style={{padding:"4px 10px",fontSize:12,borderRadius:8,border:`1px solid ${ACC}`,background:"rgba(96,165,250,0.1)",color:ACC,cursor:"pointer",fontWeight:500,whiteSpace:"nowrap"}}>↑ Load history</button>}
              notes={[
                lines.length>0&&!isFile&&"Values at the end of each day, from Trading 212 or worked out from your trades, cash and closing prices.",
                !account&&lines.some(l=>files.some(f=>f.id===l.id&&f.history.length===1))&&`${files.filter(f=>f.history.length===1).map(f=>f.label).join(", ")} has one day recorded, so it's only at the right-hand edge for now. It grows with each file you load. Click its name to hide it.`,
              ]}>
              {account&&account.history.length===1
                ?<div style={{minHeight:120,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:4,fontSize:13,color:TXT2}}>
                  <div>One day recorded so far: {fmtDate(account.history[0].t)}. The chart starts with the second.</div>
                  {account.id==="sipp"&&<div>Save a new file over data/manual_load/portfolio-SIPP.csv, then run <b>npm run import:sipp</b></div>}
                </div>
                :<Chart key={account?.id??"all"} series={lines} kind={chartMode==="value"?"stacked":account?"signed":"lines"} details={dayDetails}
                  fmtY={chartMode==="pct"?axisPct:axisGbp} fmtTip={fmtLine} label={account?`${account.label} over time`:"All accounts over time"}/>}
            </ChartCard>
            {showSnapshots&&<SnapshotsDialog today={now} onClose={()=>setShowSnapshots(false)}
              onLoaded={()=>loadAccounts().then(setAccountData).catch(e=>console.error("Snapshots reload:",e))}/>}
            <div style={card}>
              <div style={{marginBottom:10}}>
                <div style={{fontSize:14,fontWeight:600,color:TXT}}>Portfolio composition</div>
                <div style={{fontSize:11,color:TXT3}}>Market value (£)</div>
              </div>
              {pricesMissing||!pieSlices.length
                ?<div style={{fontSize:13,color:TXT2,padding:"20px 0"}}>{pricesMissing?"Some prices are missing, so the mix can't be shown.":"Nothing is held in this account."}</div>
                :<div style={{display:"flex",alignItems:"center",gap:20,flexWrap:"wrap"}}>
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
              </div>}
            </div>
          </div>
        )}

        {/* ── HOLDINGS ── */}
        {tab==="holdings"&&(
          <div>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:4,flexWrap:"wrap",gap:8}}>
              <div style={{fontSize:14,fontWeight:600,color:TXT}}>Current positions</div>
              {liveExpected&&<button disabled={!liveOk} title={liveOk?`Saves your ${accountLabel(accountData.liveAccount)} positions`:"Needs live prices from Trading 212"} onClick={()=>{
                // Instrument information is added in the export pop-up
                setExportRows(holdings.filter(h=>h.account===accountData.liveAccount).map(h=>({
                  ticker:h.ticker,shares:h.shares,
                  avg_cost_gbp:h.avgCost,total_spent_gbp:h.totalSpent,
                  market_value_gbp:h.marketValue??0,unrealised_gbp:h.unrealised??-h.totalSpent,
                  unrealised_pct:h.unrealisedPct??-100,earned_gbp:h.earned??h.totalRealised+h.totalDivs-h.totalSpent,earned_pct:h.earnedPct??-100,
                  realised_gbp:h.totalRealised,divs_gbp:h.totalDivs,
                })));
              }} style={{padding:"6px 14px",fontSize:12,borderRadius:8,border:`1px solid ${ACC}`,background:"rgba(96,165,250,0.1)",color:ACC,cursor:liveOk?"pointer":"not-allowed",opacity:liveOk?1:0.5,fontWeight:500}}>
                ↓ Export JSON
              </button>}
              {exportRows&&<ExportDialog rows={exportRows} details={instrumentDetails} noLivePrice={exportRows.filter(h=>liveValues?.[h.ticker]==null).map(h=>h.ticker)} onClose={()=>setExportRows(null)}/>}
            </div>
            <div style={{fontSize:11,color:TXT3,marginBottom:12}}>
              {shown.filter(a=>!a.closed).map(a=>`${a.label}: ${lowerFirst(valueNote(a))}`).join(" · ")} · Earned = realised + dividends + unrealised{!isFile&&", in that account"} · Earned % is of everything spent on it
            </div>
            <div style={card}>
              <div style={{overflowX:"auto"}}>
                <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
                  <thead>
                    <tr style={{borderBottom:`1px solid ${BOR}`}}>
                      {["Instrument",...(account?[]:["Account"]),"Shares","Avg cost (£)","Total spent (£)","Market value (£)","Unrealised (£)","Unreal %","Earned (£)","Earned %"].map((h,i)=>(
                        <th key={h} style={{textAlign:i===0||h==="Account"?"left":"right",padding:"8px",fontWeight:500,color:TXT3,whiteSpace:"nowrap",fontSize:11}}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {holdings.map(h=>(
                      <tr key={h.key} style={{borderBottom:`1px solid ${BOR}`}} onMouseEnter={e=>e.currentTarget.style.background=SURF2} onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                        <td style={{padding:"10px 8px",textAlign:"left"}}>
                          <div style={{display:"flex",alignItems:"center",gap:6}}>
                            <div style={{width:8,height:8,borderRadius:2,background:h.color,flexShrink:0}}/>
                            <div>
                              <div style={{fontWeight:600,color:TXT}}>{nameOf(h.ticker)}</div>
                              {nameOf(h.ticker)!==h.ticker&&<div style={{fontSize:10,color:TXT3,marginTop:1}}>{h.ticker}</div>}
                            </div>
                          </div>
                        </td>
                        {!account&&<td style={{padding:"10px 8px",textAlign:"left"}}><AccountTag id={h.account}/></td>}
                        <td style={{padding:"10px 8px",textAlign:"right",color:TXT2}}>{h.shares.toFixed(4)}</td>
                        <td style={{padding:"10px 8px",textAlign:"right",color:TXT2}}>£{h.avgCost.toFixed(2)}</td>
                        <td style={{padding:"10px 8px",textAlign:"right",color:TXT2}}>£{h.totalSpent.toFixed(0)}</td>
                        <td style={{padding:"10px 8px",textAlign:"right",fontWeight:600,color:TXT}}>{fmt(h.marketValue,0)}</td>
                        <td style={{padding:"10px 8px",textAlign:"right",color:pc(h.unrealised),fontWeight:600}}>{fmt(h.unrealised,0)}</td>
                        <td style={{padding:"10px 8px",textAlign:"right",color:pc(h.unrealisedPct)}}>{fmtPct(h.unrealisedPct)}</td>
                        <td style={{padding:"10px 8px",textAlign:"right",color:pc(h.earned),fontWeight:700}}>{fmt(h.earned,0)}</td>
                        <td style={{padding:"10px 8px",textAlign:"right"}}>
                          <span style={{padding:"2px 8px",borderRadius:6,background:pc(h.earnedPct)+"22",color:pc(h.earnedPct),fontWeight:700,fontSize:12}}>{fmtPct(h.earnedPct)}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={{borderTop:`1px solid ${BOR}`}}>
                      <td colSpan={account?3:4} style={{padding:"10px 8px",fontWeight:700,color:TXT,textAlign:"left"}}>Total, without cash</td>
                      <td style={{padding:"10px 8px",textAlign:"right",fontWeight:600,color:TXT}}>{fmt(totalCost,0)}</td>
                      <td style={{padding:"10px 8px",textAlign:"right",fontWeight:700,color:TXT}}>{fmt(totalHeld,0)}</td>
                      <td style={{padding:"10px 8px",textAlign:"right",fontWeight:700,color:pc(totalUnreal)}}>{fmt(totalUnreal,0)}</td>
                      <td style={{padding:"10px 8px",textAlign:"right",color:pc(totalUnreal)}}>{fmtPct(totalUnreal===null||!totalCost?null:totalUnreal/totalCost*100)}</td>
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
            <ChartCard title="Dividends over time" subtitle="Running total of what you were paid" choice={divChartP} onChoice={setDivChartP} range={divRange}
              headline={divPoints.length?{value:fmt(divPoints.at(-1).v)}:null}>
              <Chart key={account?.id??"all"} series={[{id:"dividends",name:"Dividends",color:"#34D399",step:true,points:divPoints}]} domain={divWindow} details={divDetails}
                fmtY={axisGbp} fmtTip={v=>fmt(v)} label="Dividends over time"/>
            </ChartCard>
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
        {tab==="deposits"&&<DepositsTab accounts={tracked}/>}

        {tab==="benchmark"&&<>
          {files.length>0&&<div style={{fontSize:12,color:TXT2,marginBottom:10,textAlign:"left"}}>Covers {accounts.filter(a=>a.source==="t212").map(a=>a.label).join(" and ")} together. {files.map(a=>a.label).join(", ")} can't be compared without its deposits and trades.</div>}
          <BenchmarkTab/>
        </>}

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
                        <td style={{padding:"7px 8px"}}><AccountTag id={r.account}/></td>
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
