const test=require("node:test"),assert=require("node:assert/strict");
const {HGU:H}=require("../webapp/js/advisor-core.js");
require("../webapp/js/advisor-model.js");
require("../webapp/js/advisor-store.js");
const {engine,audit}=require("./replay-advisor.cjs");
const time=H.time("2026-11-01T06:00"), weights={B:1,N:0.6,O:0.4,C:0};
const dt=t=>new Date(t+19800000).toISOString().slice(0,16);
function data(){
  const p={dt:dt(time),entry:{dt:dt(time),burnersRecorded:true},hmData:{},openingData:{},process:{abCot:859,cdCot:860},zones:{}};
  for(const w of "ABCD"){
    p.hmData[w]=Array.from({length:6},()=>Array.from({length:15},(_,i)=>i%2?"O":"N"));
    p.openingData[w]=Array.from({length:6},()=>Array(15).fill(100));
  }
  for(const k of ["abBot","cdBot","abTop","cdTop"]) p.zones[k]={values:Array(15).fill(910)};
  p.zones.abBot.values[7]=987;
  return {profiles:[p],settings:{},clean:{},rpc:[],dcs:{},prices:{}};
}
test("complete final state including swaps at identical openings",()=>{
  const before=Array(360).fill("N100"),after=before.slice();
  before[359]="O100";after[0]="O100";after[359]="N100";after[160]="N0";
  const list=H.changes(before,after,weights);
  assert.equal(list.length,3);assert.equal(list[0].cat,"cut");assert.equal(list[1].cat,"cut");
  assert.deepEqual(H.apply(before,list),after);assert.equal(H.apply(before,list.concat(list)),null);
  assert.equal(H.match(list,after),3);
  after[0]="N100";assert.equal(H.match(list,after),2);
});
test("raw hot readings and fixed design reference",()=>{
  assert.equal(H.rate(970),1);assert(Math.abs(H.rate(987)-2.174)<0.002);
  const x=H.profile(data().profiles[0]);assert.equal(x.peak,987);assert.equal(H.stats([950,970,987,null],970).hot,2);
  assert.equal(H.read(null),null);assert.equal(H.read(""),null);
});
test("skew, missing, future and jointly stale stamps",()=>{
  assert(H.aligned(time,[time,time-900000]));
  for(const stamps of [[time,time-900001],[null,time],[time+1,time],[time-1200001,time-1200001]]) assert(!H.aligned(time,stamps));
  const rows=[{tag_id:"feed",value:20000,recorded_at:time,source:"A"},{tag_id:"feed",value:25000,recorded_at:time-1000000,source:"B"}];
  const v=H.settled(rows.concat(rows[0]),{feed:"feed"},{},time,"kg");
  assert(v.issues.includes("Duplicate feed") && v.issues.includes("Writer unverified") && v.issues.includes("Feed discontinuity"));
});
test("dry flue inverse, cap and round trip",()=>{
  const b={need:19000,offset:-4000};
  const a=H.airTarget(100000,2.7,b);
  assert(Math.abs(H.oxygen(a,b)-2.7)<0.001);
  assert.equal(H.airTarget(100000,8,b),108000);assert.equal(H.airTarget(130000,0,b),122000);
});
test("walk forward, missing slots and future independence",()=>{
  const xs=Array.from({length:41},(_,i)=>({dt:dt(time+i*H.step),at:time+i*H.step,peak:950+i%7,t:[940+i%5]}));
  xs[5].peak=null;xs.splice(8,1);
  const f=H.forecast(xs,970);
  assert.deepEqual(f.slice(0,10),H.forecast(xs.slice(0,10),970));
  assert.equal(f[8].base.peak,(950+952)/2);
  const s=H.score(xs.map((x,i)=>({x,f:f[i]})),970,0,false);
  assert.equal(s.metrics.peak.n,36);assert(!s.skill);
  assert.equal(H.score(xs.map((x,i)=>({x,f:f[i]})),970,0,true).pairs.length,0);
});
test("concurrent writers preserve original rows, reject downgrade, retry conflict",async()=>{
  let db={model:H.model,rows:{old:{value:1}}},stamp=new Date(time).toISOString(), conflicts=0;
  const send=async(url,opt)=>{
    let ret;
    if(opt.method==="PATCH"){
      if(!url.endsWith("select=updated_at") || !url.includes(encodeURIComponent(stamp))){conflicts++;ret=[];}
      else{const o=JSON.parse(opt.body);db=o.value;stamp=o.updated_at;ret=[{updated_at:stamp}];}
    } else ret=[{value:structuredClone(db),updated_at:stamp}];
    return {ok:true,json:async()=>ret};
  };
  const one=dt(time),two=dt(time+H.step);
  await Promise.all([H.store.append({[one]:{model:H.model}},send),H.store.append({[two]:{model:H.model}},send)]);
  assert.equal(conflicts,1);assert.equal(db.revision,2);assert.equal(Object.keys(db.rows).length,3);
  await H.store.append({[one]:{model:H.model,rewrite:true}},send);
  assert.equal(db.rows[one].rewrite,undefined);assert.deepEqual(db.rows.old,{value:1});
  assert.throws(()=>H.store.merge({model:"scada-burner-v999",rows:{}},{}));
});
test("two independent engines agree and untrusted input cannot issue actions",async()=>{
  const fixture=data(),p=fixture.profiles[0],a=engine(fixture),b=engine(fixture);
  async function run(w){w.__foAt=time;await w.furnaceOptRun(p,[]);return w.HGU.evaluate(w.__furnaceOptLast);}
  const r=await run(a);
  audit(r,a.HGU);assert.equal(r.sc.val,null);assert.equal(r.sc.low,false);
  assert.equal(r.fingerprint,(await run(b)).fingerprint);
  assert.equal(r.peak0,987);assert.equal(r.rsCash,0);
  p.process.excessO2=1.49; const low=await run(b);audit(low,b.HGU);assert(low.o2.lowO2);
  assert.equal(low.askMoves.length,0);
  assert.equal(low.peak0,987);
});
test("cash attribution requires reviewed, comparable H2 and operating intervals",()=>{
  assert.equal(H.cash([],"2026-12").verified,false);
  const samples=Array.from({length:90},(_,i)=>({dt:dt(time+H.step*i),h2:70000+i%4*1000,cost:1e5+(i%4)*500,healthy:true,reviewed:true,hours:8,baseline:true}));
  const y=samples.slice(0,30).map(x=>({...x,dt:x.dt.replace("11-","12-"),cost:x.cost-100,baseline:false,confirmed:true}));
  const c=H.cash(samples.concat(y),"2026-12");assert(c.verified);assert.equal(c.estimate,24000);
  y[0].h2=80000;assert(!H.cash(samples.concat(y),"2026-12").verified);
});
test("low oxygen suppresses both COT increases, triggers Add-Air and reconstructs the capped target",()=>{
  const fixture=data(),w=engine(fixture),p=fixture.profiles[0],survey=H.profile(p);
  const heat={totalHeat:70,ngHeat:12,napHeat:16,gasOK:true,o2SoftSkewed:false,o2SoftValid:true,
    airFlowLive:true,airNm3h:100000,airBasis:{need:20200,offset:-4500},scRatio:3,ngDensity:0.74,ngNCV:9000,naphthaNCV:10500};
  const fo={survey,surveyDt:p.dt,cur:{T:survey.t},gamma:0.75,beta:17,forecast:{width:10},fuelW:weights,
    kpis:{cotAB:{cur:850},cotCD:{cur:855},feed:{cur:18000},bed:{cur:495},flue:{cur:1030},ch4:{cur:2.2},fuelNap:{cur:1500},tipOg:{cur:0.4}},
    plans:[{p:{actions:[{w:"A",r:1,b:1}],T:survey.t,bed:495,tipK:1,ogK:1,flueShift:0,
      finalMap:survey.map,sideQ0:{AB:100,CD:100},sideQ1:{AB:105,CD:95}}}],surveyHeat:heat};
  const r=w.HGU.evaluate(structuredClone(fo));
  assert(r.o2.lowO2);assert.equal(r.o2.airDelta,8000);assert.equal(r.askMoves.length,0);
  assert(r.cot.a1<=r.cot.a0 && r.cot.c1<=r.cot.c0);assert.equal(r.o2.to,H.oxygen(r.o2.airTo,heat.airBasis));
  assert.equal(r.rsCash,0);audit(r,w.HGU);
  fo.surveyHeat.scRatio=2.7;
  assert(w.HGU.evaluate(fo).reasons.includes("SC-LOW"));
});
test("only timely unedited submissions can qualify and matching positions do not assert issue",()=>{
  const x=H.profile(data().profiles[0]),y={...x,dt:dt(time+H.step),at:time+H.step,map:x.map.slice()};
  y.map[0]="O100";y.map[1]="N100";
  const f=H.forecast([x],970)[0], row={input:{survey:structuredClone(x),quality:[]},forecast:f,model:H.model,
    dcs:true,sc:{val:3},o2:{untrusted:false},issued:false,runner:"scheduled",receivedAt:time+35000,prospective:true,calculatedAt:time+30000,askMoves:H.changes(x.map,y.map,weights)};
  const score=()=>H.score([{row,x,f},{x:y}],970,0,true);
  assert.equal(score().healthy,1);assert.equal(score().full,1);assert.equal(score().fullHot,1);
  assert.equal(score().matches,2);assert.equal(row.issued,false);
  row.calculatedAt+=1200000;assert.equal(score().pairs.length,0);
  row.calculatedAt=time; x.ab+=1;assert.equal(score().healthy,0);assert.equal(score().pairs.length,0);
});

require("../webapp/js/advisor-balance.js");
const {calculate,candidates}=require("./schedule-advisor.cjs");
test("server calculates only missing slots, preserves source and rejects duplicates",async()=>{
  const d=data(),p=d.profiles[0],w=engine(d);
  assert.equal(candidates(d.profiles,{rows:{[p.dt]:{}}},time).length,0);
  assert.equal(candidates(d.profiles,{rows:{}},time-1).length,0);
  assert.throws(()=>candidates([p,p],{rows:{}},time));
  const r=await calculate(w,d.profiles,p,()=>time+100);
  audit(r,w.HGU);assert(r.prospective);assert.equal(r.runner,"scheduled");
  assert.equal((await calculate(w,d.profiles,p,()=>time+1200001)).prospective,false);
});
test("four weeks need 84 origins and an exact next outcome, never a backdated forecast",()=>{
  const base=H.profile(data().profiles[0]);
  const xs=Array.from({length:85},(_,i)=>({...base,at:time+i*H.step,dt:dt(time+i*H.step)}));
  const forecasts=H.forecast(xs,970);
  const rows=xs.map((x,i)=>({x,f:forecasts[i],row:{input:{survey:x,quality:[]},forecast:forecasts[i],model:H.model,
    dcs:true,sc:{val:3},o2:{untrusted:false},prospective:true,calculatedAt:x.at+1000,receivedAt:x.at+2000,runner:"scheduled"}}));
  const end=xs[84].at;
  const s=H.trial(rows,time,end);
  assert.equal(s.timely,84);assert.equal(s.score.pairs.length,84);assert.equal(s.weeks[0].score.pairs.length,21);
  assert.equal(s.score.healthy,84);assert.equal(s.score.unassessed,20);
  assert(!H.trial(rows,time,end-1).complete);assert.equal(H.trial(rows,time,time-1).timely,0);
  rows[1].row.receivedAt+=1200000;rows.splice(6,1);
  const partial=H.trial(rows,time,end);assert.equal(partial.timely,82);assert.equal(partial.score.pairs.length,81);
  assert(!partial.pass);assert.equal(partial.weeks[0].score.healthy,19);
});
function closedStreams(){
  const add=(id,rate,fraction,ncv)=>({id,rate,sd:rate*0.01,fraction,ncv});
  return [add("feed",100,[0.8,0.2,0,0]),add("steam",50),add("product",10,[0,1,0,0]),add("water",50),
    add("psa1",90,[8/9,1/9,0,0],5000),{...add("psa2",10,null,5000),dir:0},add("ng",0),add("nap",0),
    add("radiant",0.3),add("recovered",0.1),add("stack",0.08),add("loss",0.02)];
}
test("WLS closes independent process element and furnace heat constraints without rewriting measurements",()=>{
  const x=closedStreams(),b=H.balance.solve(x);assert(b.ok);assert(b.cost<1e-15);
  x[0].rate+=0.5;const saved=structuredClone(x),r=H.balance.solve(x);
  assert(r.ok);assert(Math.abs(r.residual[0].gap-0.4)<1e-7);
  assert(r.residual.every(v=>Math.abs(v.after)<1e-7));assert.deepEqual(x,saved);
  x[1].sd=null;assert(!H.balance.solve(x).ok);
  x[1].sd=0.5;x[5].dir=null;assert(!H.balance.solve(x).ok);
  x[5].dir=0;x[0].rate=220;assert(!H.balance.solve(x).ok);
  const ch4={CH4:100,C2H6:0,C3H8:0,H2:0,CO:0,CO2:0,N2:0};
  assert.equal(H.balance.gas({...ch4,CH4:93.9}),null);
  assert(Math.abs(H.balance.gas(ch4).density-16.043/22.414)<1e-7);
});
