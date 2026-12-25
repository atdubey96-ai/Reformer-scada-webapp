/* Scheduled server execution. Neither report data nor calculation errors go to public logs. */
const {execFileSync}=require("node:child_process"),path=require("node:path");
const {engine,profile}=require("./advisor-engine.cjs");
const {HGU:H}=require("../webapp/js/advisor-core.js");
require("../webapp/js/advisor-store.js");
const base="https://blue-field-095a0c410.8.azurestaticapps.net", api="/api/sb/rest/v1/";
const keys={ledger:"kv:auraLedgerV2",prices:"kv:auraPricesV1",sc:"kv:auraScProvidedV1",trial:"kv:auraEvent:trial-v178",monitor:"kv:auraMonitorV178"};
async function request(route,opts={}){
  if(!route.startsWith(api)) throw Error("Unexpected destination");
  const r=await fetch(base+route,{...opts,signal:AbortSignal.timeout(30000),redirect:"error",cache:"no-store"});
  if(!r.ok) throw Error("Relay error "+r.status);
  return r;
}
function decode(report){
  if(!report || typeof report.data_base64!=="string" || report.data_base64.length>43000000) throw Error("Report missing");
  const workbook=execFileSync("python3",[path.join(__dirname,"advisor-workbook.py")],{
    input:Buffer.from(report.data_base64,"base64"),stdio:["pipe","pipe","pipe"],maxBuffer:64000000,timeout:40000
  });
  return JSON.parse(workbook);
}
function candidates(profiles,ledger,now){
  const seen=new Set(),work=[];
  for(const p of profiles){
    const at=H.time(p.dt);
    if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(p.dt) || !Number.isFinite(at) || seen.has(at)) throw Error("Invalid survey date");
    seen.add(at);
    if(at>=H.start && at<=now && !Object.hasOwn(ledger.rows,p.dt)){
      if(Object.hasOwn(ledger.rows,p.dt+":00")) throw Error("Ambiguous existing date");
      work.push(p);
    }
  }
  // Prioritise the current slot over a backlog. Original rows are never re-run.
  // A manual backfill may raise the batch; scheduled runs stay at six.
  const batch=Math.min(300,Math.max(1,parseInt(process.env.ADVISOR_BATCH || "6",10) || 6));
  return work.sort((a,b)=>H.time(b.dt)-H.time(a.dt)).slice(0,batch);
}
async function calculate(w,profiles,p,now=Date.now){
  const h=w.HGU,at=h.time(p.dt);
  w.__foAt=at;w.__furnaceOptLast=null;
  await w.furnaceOptRun(p,profiles.filter(q=>h.time(q.dt)<at));
  const fo=w.__furnaceOptLast;
  if(!fo || fo.surveyDt!==p.dt) throw Error("Incomplete engine run");
  const r=h.evaluate(fo);
  if(r.issued!==false || r.mode!=="information" || r.model!==H.model ||
     r.askMoves.length>H.maxMoves || (fo.survey.map && r.reasons.includes("Action reconstruction failed")) ||
     r.rsCash!==r.parts.feed+r.parts.fuel+r.parts.air) throw Error("Invalid export");
  r.calculatedAt=now(); r.runner="scheduled";
  r.prospective=!!r.forecast && r.calculatedAt>=at && r.calculatedAt-at<=H.due && /T(06|14|22):00$/.test(p.dt);
  return r;
}
async function run(write=false,send=request){
  const query=async r=>(await send(api+r)).json();
  const rpc=async(fn,body)=>(await send(api+"rpc/"+fn,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body || {})})).json();
  /* The ledger is several MB; a full read can pass the database time limit. Read its index
     (dates and receipt times), and fetch full rows only where scoring needs them. */
  const head=async()=>{
    const h=await rpc("advisor_ledger_head");
    if(!h || !h.index || typeof h.index!=="object") throw Error("Shared ledger unavailable");
    const v={...h,rows:{}};delete v.index;
    for(const k of Object.keys(h.index)) v.rows[k]={receivedAt:h.index[k]};
    return v;
  };
  const fetchRows=async(v,dts)=>{
    const need=dts.filter(k=>Object.hasOwn(v.rows,k));
    for(let i=0;i<need.length;i+=40){
      const part=need.slice(i,i+40),got=await rpc("advisor_ledger_rows",{keys:part});
      for(const k of part){ if(!got?.[k]) throw Error("Ledger row missing"); v.rows[k]=got[k]; }
    }
    return v;
  };
  const state=await query("app_settings?select=key,value&key=in.("+[keys.prices,keys.trial,keys.sc].join(",")+")");
  const get=k=>state.find(x=>x.key===k)?.value;
  const ledger=await head(),prices=get(keys.prices),trial=get(keys.trial);
  if(!ledger?.rows || !prices || (write && (!trial || trial.model!==H.trialModel))) throw Error("Missing configuration");
  if(write && +(ledger.model || "").split("-v")[1]>+H.model.split("-v")[1]) throw Error("Newer release");
  const reports=await query("scada_reports?select=data_base64&file_name=eq.Burner_SCADA_Report.xlsx&limit=2");
  if(reports.length!==1) throw Error("Ambiguous workbook");
  const {rows,clean,settings}=decode(reports[0]);
  const profiles=rows.map(profile).sort((a,b)=>H.time(a.dt)-H.time(b.dt));
  if(!profiles.length) throw Error("Missing surveys");
  const now=Date.now(), work=candidates(profiles,ledger,now);
  const read=async(route,opts)=>{
    if(!((route.startsWith(api+"plant_data_history?") && !opts.method) ||
        (route===api+"rpc/tube_life_hourly" && opts.method==="POST"))) throw Error("Invalid input route");
    return send(route,opts);
  };
  const w=engine({profiles,clean,settings,prices,read});
  w.HGU.setScProvided(get(keys.sc));
  let saved=ledger;
  for(const p of work){
    const row=await calculate(w,profiles,p);
    if(write) saved=await H.store.append({[p.dt]:row},send);
  }
  if(write && work.length){
    // Read back server-assigned receipt times before scoring, including conflict retries.
    saved=await head();
    if(work.some(p=>!saved.rows?.[p.dt]?.receivedAt)) throw Error("Missing server receipt");
  }
  const current=profiles.filter(p=>H.time(p.dt)<=now).at(-1);
  // Scoring reads the full rows of the trial period only.
  await fetchRows(saved,profiles.filter(p=>H.time(p.dt)<=now && H.time(p.dt)>=trial?.start).map(p=>p.dt));
  const h=w.HGU;
  const inputs=profiles.filter(p=>H.time(p.dt)<=now && H.time(p.dt)>=trial?.start).map(p=>{
    const row=saved.rows[p.dt],x=h.profile(p);
    x.weights=row?.input?.survey?.weights || null;
    return {x,row,f:row?.forecast};
  });
  const trialScore=h.trial(inputs,trial?.start,Date.now());
  const latest=await query("plant_data?select=tag_id,unit,synced_at,source");
  const watch={};
  for(const t of latest){
    if(!/^GJA\.2041(fi2301|fic2402|ti2302|tic2308|pi2501a|fic3009|fi6301|fic6311|fic2405|fic2904)\.pv$/.test(t.tag_id)) continue;
    const unit=H.fic3009Unit(t.tag_id,t.unit);
    const sample={at:H.time(t.synced_at),unit:unit || t.unit};
    if(unit) sample.sourceUnit=t.unit;
    watch[t.tag_id.split(".")[1].slice(4)]=sample;
  }
  const report={model:H.model,trialModel:H.trialModel,checked:Date.now(),latest:current?.dt || null,watch,
    frozen:!!(current && saved.rows[current.dt]),start:trial?.start || null,updated:work.length,
    weekly:trialScore.weeks.map(x=>({due:x.due,timely:x.timely,healthy:x.score.healthy,pairs:x.score.pairs.length,
      missed:x.score.miss,unassessed:x.score.unassessed,events:x.score.events,peak:x.score.metrics.peak || null})),
    complete:trialScore.complete || false,eligibleForReview:trialScore.pass};
  if(write){
    const response=await send(api+"app_settings?on_conflict=key&select=key",{
      method:"POST",headers:{"Content-Type":"application/json",Prefer:"resolution=merge-duplicates,return=representation"},
      body:JSON.stringify({key:keys.monitor,value:report,updated_at:new Date().toISOString()})});
    if((await response.json())[0]?.key!==keys.monitor) throw Error("Unconfirmed check");
  }
  return report;
}
/* Dry check: recompute every Nth stored shift without writing and report only counts. */
async function dry(step=10,send=request){
  const query=async r=>(await send(api+r)).json();
  const state=await query("app_settings?select=key,value&key=in.("+[keys.prices,keys.sc].join(",")+")");
  const prices=state.find(x=>x.key===keys.prices)?.value, scDoc=state.find(x=>x.key===keys.sc)?.value;
  const reports=await query("scada_reports?select=data_base64&file_name=eq.Burner_SCADA_Report.xlsx&limit=2");
  const {rows,clean,settings}=decode(reports[0]);
  const profiles=rows.map(profile).sort((a,b)=>H.time(a.dt)-H.time(b.dt)).filter(p=>H.time(p.dt)>=H.start);
  const read=async(route,opts)=>{
    if(!((route.startsWith(api+"plant_data_history?") && !opts.method) ||
        (route===api+"rpc/tube_life_hourly" && opts.method==="POST"))) throw Error("Invalid input route");
    return send(route,opts);
  };
  const w=engine({profiles,clean,settings,prices,read}),c={shifts:0,o2:0,sc:0,scProvided:0,scLow:0,cash:0,o2low:0,holdsOther:0,failed:0};
  w.HGU.setScProvided(scDoc);
  for(let i=profiles.length-1;i>=0;i-=step){
    try{
      const r=await calculate(w,profiles,profiles[i]);c.shifts++;
      if(r.o2 && /^soft[ -]sensor$/i.test(String(r.o2.source)) && Number.isFinite(r.o2.from)) c.o2++;
      if(r.sc && Number.isFinite(r.sc.val)) c.sc++;
      if(r.sc && r.sc.source==="provided") c.scProvided++;
      if(r.reasons.includes("SC-LOW")) c.scLow++;
      if(r.cashEligible) c.cash++;
      if(r.o2 && r.o2.lowO2) c.o2low++;
    }catch(e){c.failed++;}
  }
  return c;
}
module.exports={decode,candidates,calculate,run,dry};
if(require.main===module){
  if(process.argv[2]==="--dry"){
    const result=console.log; console.error=console.warn=console.log=()=>{};
    dry(+process.env.ADVISOR_DRY_STEP || 10).then(c=>result("Dry check (counts only): "+JSON.stringify(c)))
      .catch(()=>{result("Dry check failed.");process.exitCode=1;});
    return;
  }
  const write=process.argv[2]==="--append";
  // Code location only (file:line), never values.
  const where=e=>{const f=/\(?([^()\s]*?([\w.-]+\.(?:c?js)):(\d+)):\d+\)?/.exec(String(e && e.stack || "").split("\n")[1] || "");return f?" at "+f[2]+":"+f[3]:"";};
  const ok=/^(Ledger row missing|Unexpected destination|Invalid shift|Report missing)$/;
  // Keep diagnostic payloads in memory on the runner. Only the success status is public.
  const result=console.log; console.error=console.warn=console.log=()=>{};
  run(write).then(()=>result(write?"Advisor cycle completed":"Read-only cycle completed"))
    .catch(e=>{
      // Only fixed, value-free messages are printed; anything else stays generic.
      const m=String(e && e.message || "");
      const safe=/^(Relay error \d{3}|Ledger HTTP \d{3}|Write conflict\. Refresh and retry\.|Shared ledger unavailable|Ledger save unconfirmed|Invalid export|Incomplete engine run|Missing [a-z ]+|Invalid [a-z ]+|Ambiguous [a-z ]+|Newer release|Unconfirmed check|Check ledger version)$/.test(m) || ok.test(m);
      result("Advisor cycle failed. Check relay, receipt migration, workbook and application version. Reason: "+(safe?m:(e && e.name || "other")+where(e)));process.exitCode=1;});
}
