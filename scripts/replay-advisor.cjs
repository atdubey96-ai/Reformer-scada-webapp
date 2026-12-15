/* Run the production modules with local fixtures and no external I/O. */
const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
const read = name => fs.readFileSync(path.join(__dirname,"../webapp",name),"utf8");
const slice = (s,first,last) => {const a=s.indexOf(first),b=s.indexOf(last,a); assert(a>=0 && b>a,first);return s.slice(a,b);};
function engine(fixture){
  const {profiles,settings,prices,rpc,clean,dcs}=fixture;
  const w={tstLimit:()=>970,dispatchEvent:()=>{},__auraLedgerRebuilding:true};
  const store={scadaReformerDashSettingsV1:settings,auraPricesV1:prices};
  const env={window:w, document:{readyState:"loading",addEventListener(){},getElementById:k=>k==="stack-opt-body"?{}:null},
    localStorage:{getItem:k=>k in store?JSON.stringify(store[k]):null,setItem(){throw Error("Storage write");}},
    setTimeout(){},setInterval(){},loadCleaningHistory:()=>clean,
    cuboidGetSortedTempEntries:()=>profiles.map(p=>p.entry),cuboidAiBuildProfileFromEntry:e=>profiles.find(p=>p.entry===e),
    fetch:async(url,args={})=>{
      if(url.includes("rpc/tube_life_hourly") && args.method==="POST") return {ok:true,json:async()=>rpc};
      if(url.includes("plant_data_history?") && !args.method) return {ok:true,json:async()=>dcs[w.__foAt] || []};
      throw Error("Unexpected request");
    }};
  const auth=read("js/auth-core.js"), scada=read("js/scada-engine.js");
  const source=[slice(auth,"function normalizeBurnerStateSnapshotValue","function sanitizeBurnerSnapshotShape"),
    slice(auth,"function hmBurnerStateFromData","function hmLatestCleaningDate"),
    slice(scada,"const BURNER_OPENING_MIN","const BURNER_OPENING_ACTIVE_MIN").concat("const BURNER_OPENING_ACTIVE_MIN=0;"),
    slice(scada,"function normalizeBurnerOpeningValue","function normalizeBurnerStateOpeningPair"),
    ...["core","model","store","furnace"].map(x=>read("js/advisor-"+x+".js")),
    read("js/energy-balance.js").split("window.auraReformerSnapshot = async")[0]+"})();",
    slice(read("mobile-v2.js"),"/* ---------- Advanced Process Control Advisor","/* ---------- Tube life usage:")];
  new Function(...Object.keys(env),source.join("\n"))(...Object.values(env));
  return w;
}
function audit(r,H){
  assert.equal(r.mode,"information");
  assert.equal(r.issued,false);
  assert.equal(r.rsCash,r.parts.feed+r.parts.fuel+r.parts.air);
  if(!r.scenario) return;
  const {survey:x,weights,beta,gamma}=r.input;
  assert.equal(r.peak0,x.peak);
  assert.equal(r.peak1,H.peak(r.scenario));
  assert.equal(r.burn.AB+r.burn.CD,0);
  assert(Math.abs(r.o2.airDelta)<=8000);
  if(r.o2.lowO2){
    assert(r.dc.AB<=0 && r.dc.CD<=0 && !r.askMoves.length);
    assert(r.reasons.includes("O2-LOW · Add-Air"));
  }
  if(!x.map){ assert(!r.askMoves.length);return; }
  assert(r.askMoves.length<=6,x.dt+" move count");
  for(const m of r.askMoves) if(m.s==="O" || m.s==="B") assert.equal(m.open,100,x.dt+" off-gas opening");
  const rebuilt=H.apply(x.map,r.askMoves);
  assert.deepEqual(rebuilt,r.finalMap);
  const temps=H.reconstruct(x.map,rebuilt,weights,x.t,beta);
  const result=temps.map((v,i)=>v===null?null:v+gamma*r.dc[i<30?"AB":"CD"]+r.airEffect);
  for(let i=0;i<60;i++) assert(result[i]===r.scenario[i] || Math.abs(result[i]-r.scenario[i])<1e-7,x.dt+" location "+i);
  assert(Math.abs(H.peak(result)-r.peak1)<1e-7);
  assert.equal(H.stats(result,970).hot,r.predicted.hot);
  assert(!r.reasons.length || r.rsCash===0);
}
function profile(x){
  const zones={},process={};
  ["abBot","abTop","cdBot","cdTop"].forEach((k,i)=>{const a=[18,48,33,63][i];zones[k]={values:x.slice(a,a+15).map(v=>v==null?NaN:+v)};});
  ["hguLoad","feedFlowMixingPoint","abCot","cdCot","flueGas","excessO2","preRefMin","methaneSlip"].forEach((k,i)=>{if(i!==1)process[k]=x[i+2]==null?NaN:+x[i+2];});
  return {dt:x[0],zones,process,hmData:JSON.parse(x[78]),openingData:JSON.parse(x[79]),entry:{dt:x[0],burnersRecorded:x[80]==="true",
    ...process,psa1Og:x[10],psa2Og:x[11],naphthaFuel:x[12],naphthaTipP:x[15]}};
}
function fixture(dir){
  const get=f=>JSON.parse(fs.readFileSync(path.join(dir,f),"utf8"));
  const profiles=get("tt").map(profile), dcs={};
  for(const x of profiles)dcs[Date.parse(x.dt+"+05:30")]=[];
  const ts=Object.keys(dcs).map(Number);
  let i=0;
  while(fs.existsSync(path.join(dir,"d"+i))){
    for(const r of get("d"+i++)){
      const t=Date.parse(r.recorded_at), end=ts.find(h=>t<=h && t>=h-1200000);
      if(end)dcs[end].push(r);
    }
  }
  return {profiles,settings:get("settings"),prices:get("kv").find(x=>x.key==="kv:auraPricesV1").value,rpc:get("rpc"),clean:get("clean"),dcs};
}
async function replay(data,start=0,end=data.profiles.length){
  const w=engine(data),H=w.HGU, rows=[];
  for(let i=start;i<end;i++){
    const p=data.profiles[i];
    w.__foAt=H.time(p.dt); w.__furnaceOptLast=null;
    await w.furnaceOptRun(p,data.profiles.slice(0,i));
    assert.equal(w.__furnaceOptLast?.surveyDt,p.dt);
    const row=H.evaluate(w.__furnaceOptLast);
    audit(row,H); rows.push({row,x:row.input.survey,f:row.forecast});
    if(i%25===0) console.error("Reconciled",i+1);
  }
  const result=H.score(rows,970,0,false);
  const summary={rows:rows.length,scenarios:rows.filter(x=>x.row.scenario).length,
    withMaps:rows.filter(x=>x.x.map).length,paired:result.pairs.length,metrics:result.metrics,
    coverage:result.coverage,events:result.events,miss:result.miss,skill:result.skill,
    moves:rows.reduce((n,x)=>n+x.row.askMoves.length,0),fingerprint:H.fingerprint(rows.map(x=>x.row.fingerprint))};
  return {rows,summary};
}
module.exports={engine,fixture,profile,audit,replay};
if(require.main===module){
  replay(fixture(process.argv[2]),+process.argv[3] || 0,+process.argv[4] || undefined).then(({summary,rows})=>{
    console.log(JSON.stringify(summary,null,2));
    if(process.env.REPLAY_OUTPUT) fs.writeFileSync(process.env.REPLAY_OUTPUT,JSON.stringify(rows));
  });
}
