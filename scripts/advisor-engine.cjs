/* One calculation adapter for the scheduled worker and offline tests.
   Only committed application code is compiled. Inputs remain plain data. */
const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
const read = name => fs.readFileSync(path.join(__dirname,"../webapp",name),"utf8");
const slice = (s,first,last) => {const a=s.indexOf(first),b=s.indexOf(last,a); assert(a>=0 && b>a,first);return s.slice(a,b);};
function engine(fixture){
  const {profiles,settings,prices,rpc,clean,dcs}=fixture;
  const w={tstLimit:()=>970,dispatchEvent:()=>{},__auraLedgerRebuilding:true};
  const store={scadaReformerDashSettingsV1:settings,auraPricesV1:prices};
  const env={window:w,getActiveReformerHguMode:()=>settings.hgu?.mode || "naphtha", document:{readyState:"loading",addEventListener(){},getElementById:k=>k==="stack-opt-body"?{}:null},
    localStorage:{getItem:k=>k in store?JSON.stringify(store[k]):null,setItem(){throw Error("Storage write");}},
    setTimeout(){},setInterval(){},loadCleaningHistory:()=>clean,
    cuboidGetSortedTempEntries:()=>profiles.map(p=>p.entry),cuboidAiBuildProfileFromEntry:e=>profiles.find(p=>p.entry===e),
    fetch:async(url,args={})=>{
      if(fixture.read) return fixture.read(url,args);
      if(url.includes("rpc/tube_life_hourly") && args.method==="POST") return {ok:true,json:async()=>rpc};
      if(url.includes("plant_data_history?") && !args.method) return {ok:true,json:async()=>dcs[w.__foAt] || []};
      throw Error("Unexpected request");
    }};
  const auth=read("js/auth-core.js"), scada=read("js/scada-engine.js");
  const source=[slice(auth,"function normalizeBurnerStateSnapshotValue","function sanitizeBurnerSnapshotShape"),
    slice(auth,"function hmBurnerStateFromData","function hmLatestCleaningDate"),
    slice(scada,"const BURNER_OPENING_MIN","const BURNER_OPENING_ACTIVE_MIN")+scada.match(/const BURNER_OPENING_ACTIVE_MIN[^;]*;/)[0],
    slice(scada,"function normalizeBurnerOpeningValue","function normalizeBurnerStateOpeningPair"),
    ...["core","model","store","furnace"].map(x=>read("js/advisor-"+x+".js")),
    read("js/energy-balance.js").split("window.auraReformerSnapshot = async")[0]+"})();",
    slice(read("mobile-v2.js"),"/* ---------- Advanced Process Control Advisor","/* ---------- Tube life usage:")];
  new Function(...Object.keys(env),source.join("\n"))(...Object.values(env));
  return w;
}
function profile(x){
  const zones={},process={};
  ["abBot","abTop","cdBot","cdTop"].forEach((k,i)=>{const a=[18,48,33,63][i];zones[k]={values:x.slice(a,a+15).map(v=>v==null?NaN:+v)};});
  ["hguLoad","feedFlowMixingPoint","abCot","cdCot","flueGas","excessO2","preRefMin","methaneSlip"].forEach((k,i)=>{if(i!==1)process[k]=x[i+2]==null?NaN:+x[i+2];});
  return {dt:x[0],zones,process,hmData:x[78]?JSON.parse(x[78]):{},openingData:x[79]?JSON.parse(x[79]):{},entry:{dt:x[0],burnersRecorded:String(x[80])==="true",advisorAudit:x[81]?JSON.parse(x[81]):null,
    ...process,feedFlowMixingPoint:x[3],psa1Og:x[10],psa2Og:x[11],naphthaFuel:x[12],naphthaTipP:x[15]}};
}
module.exports={engine,profile};
