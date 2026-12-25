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
  const live=H.time("2026-12-15T06:00");
  const rows=[{tag_id:"feed",value:20000,recorded_at:live,source:"A"},{tag_id:"feed",value:25000,recorded_at:live-1000000,source:"B"}];
  const v=H.settled(rows.concat(rows[0],{tag_id:"feed",value:21000,recorded_at:live,source:"A"}),{feed:"feed"},{},live);
  assert(v.issues.includes("Duplicate feed") && v.issues.includes("Writer unverified") && v.issues.includes("Feed discontinuity"));
  const again=H.settled(rows.concat(rows[0]),{feed:"feed"},{},live);
  assert(!again.issues.includes("Duplicate feed"),"an identical re-push is ignored");
  assert.equal(again.values.feed.n,2);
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
test("append sends only new shifts, keeps original rows, rejects downgrade",async()=>{
  let db={model:H.model,revision:0,rows:{old:{value:1}}},stamp=new Date(time).toISOString(),sent=[];
  const send=async(url,opt)=>{
    let ret;
    if(url.endsWith("/rpc/advisor_ledger_head")){
      const index={};for(const k of Object.keys(db.rows)) index[k]=db.rows[k].receivedAt ?? 1;
      ret={model:db.model,revision:db.revision,index};
    } else if(opt.method==="POST"){
      assert(url.endsWith("/rpc/append_advisor_shifts"));
      const add=JSON.parse(opt.body).add;sent.push(Object.keys(add));let n=0;
      for(const k of Object.keys(add)) if(!(k in db.rows)){db.rows[k]=add[k];n++;}
      if(n) db.revision++;
      ret={added:n,revision:db.revision};
    } else ret=[{value:structuredClone(db),updated_at:stamp}];
    return {ok:true,json:async()=>ret};
  };
  const one=dt(time),two=dt(time+H.step);
  await Promise.all([H.store.append({[one]:{model:H.model}},send),H.store.append({[two]:{model:H.model}},send)]);
  assert.equal(db.revision,2);assert.equal(Object.keys(db.rows).length,3);
  assert.deepEqual(sent.flat().sort(),[one,two].sort());
  const back=await H.store.append({[one]:{model:H.model,rewrite:true}},send);
  assert.equal(sent.length,2);assert.equal(back.rows[one].rewrite,undefined);
  assert.equal(db.rows[one].rewrite,undefined);assert.deepEqual(db.rows.old,{value:1});
  assert.throws(()=>H.store.merge({model:"scada-burner-v999",rows:{}},{}));
  let fails=2;const flaky=async(url,opt)=>{if(url.endsWith("/append_advisor_shifts") && fails-->0) throw Error("Relay error 500");return send(url,opt);};
  H.store.retry(3,1);const three=dt(time+2*H.step);
  const r=await H.store.append({[three]:{model:H.model}},flaky);
  assert.equal(fails,-1);assert(r.rows[three]);H.store.retry(4,5000);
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
  // Calculated (soft-sensor) O2 below 1.5 %: caution only, no hold and no air change (user, 24 Dec 2026).
  const soft=w.HGU.evaluate(structuredClone(fo));
  assert(!soft.o2.lowO2);assert(soft.o2.lowCalc);assert.equal(soft.o2.airDelta,0);
  assert(!soft.reasons.includes("O2-LOW · Add-Air"));
  // Measured (lab) O2 below 1.5 % still holds the shift and adds air.
  fo.kpis.o2Lab={cur:1.2,mode:"settled"};
  const r=w.HGU.evaluate(structuredClone(fo));
  assert(r.o2.lowO2);assert(r.reasons.includes("O2-LOW · Add-Air"));assert(r.o2.airDelta>0 && r.o2.airDelta<=8000);assert.equal(r.askMoves.length,0);
  assert(r.cot.a1<=r.cot.a0 && r.cot.c1<=r.cot.c0);assert(Math.abs(r.o2.to-2.5)<0.001,"air target follows the measured O2");
  assert.equal(r.rsCash,0);audit(r,w.HGU);
  fo.surveyHeat.scRatio=2.45;
  assert(w.HGU.evaluate(fo).reasons.includes("SC-LOW"));
  fo.surveyHeat.scRatio=2.55;
  assert(!w.HGU.evaluate(fo).reasons.includes("SC-LOW")); // limit 2.5 (user, 24 Dec 2026)
});
test("only timely unedited submissions can qualify and matching positions do not assert issue",()=>{
  const x=H.profile(data().profiles[0]),y={...x,dt:dt(time+H.step),at:time+H.step,map:x.map.slice()};
  y.map[0]="O100";y.map[1]="N100";
  const f=H.forecast([x],970)[0], row={input:{survey:structuredClone(x),quality:[]},forecast:f,model:H.model,
    dcs:true,sc:{val:3},o2:{untrusted:false},issued:false,runner:"scheduled",receivedAt:time+35000,prospective:true,calculatedAt:time+30000,askMoves:H.changes(x.map,y.map,weights)};
  const score=()=>H.score([{row,x,f},{x:y}],970,0,true);
  assert.equal(score().healthy,1);assert.equal(score().full,1);assert.equal(score().fullHot,1);
  assert.equal(score().matches,2);assert.equal(row.issued,false);
  row.calculatedAt+=H.due;assert.equal(score().pairs.length,0);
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
  assert.equal((await calculate(w,d.profiles,p,()=>time+H.due+1)).prospective,false);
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
  rows[1].row.receivedAt+=H.due;rows.splice(6,1);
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

require("../webapp/js/advisor-history.js");
function imported(id,at,value,source="real_import",unit="KG/HR"){
  return {tag_id:"GJA.2041"+id+".pv",recorded_at:new Date(at).toISOString(),unit,source,value};
}
test("historical IST shifts are half-open, including the overnight date rollover",()=>{
  const {slot,first,end}=H.history, night=H.time("2026-09-05T22:00");
  assert.equal(end-first,284*H.step);
  for(const at of [first,first+H.step,night,night+H.step,end]){
    assert.equal(slot(at-1),at-H.step);assert.equal(slot(at),at);assert.equal(slot(at+H.step-1),at);
  }
  assert.equal(slot(H.time("2026-09-06T03:12")),night);
  assert.equal(slot(H.time("2026-09-05T21:42Z")),night);
  assert.equal(slot(H.time("2026-09-06T05:59:59.999+05:30")),night);
});
test("import joins approximate observations without relaxing live skew or mutating input",()=>{
  const start=H.history.first, t=start+2*H.step, x=H.profile(data().profiles[0]);
  x.at=t+30000;x.dt=dt(x.at);
  const feed=imported("fic2405",t+18720000,18000),
    steam=imported("fic2402",t+5895000,60000,"PHD_BACKFILL");
  const raw=[feed,steam,feed,imported("fic2405",t+100,14000,"PC1"),
    imported("fi6301",t,4200),imported("fi2301",t+H.step,120000,"PHD_BACKFILL","NM3/HR"),
    imported("ti2503b",t,0,"real_import","DEGC"),imported("ai2401",t,9,"real_import","V/V %")];
  const frozen=JSON.stringify([x,raw]), r=H.history.build([x],raw);
  const s=r.rows[2];
  assert.equal(JSON.stringify([x,raw]),frozen);
  assert.equal(s.at,t);assert.equal(s.x.at,x.at);assert.equal(s.burners,true);
  assert.equal(s.main,4);assert.equal(s.extra,1);assert.equal(s.joined,false);
  assert.equal(s.nap,3700);assert.equal(s.load,100*18000/26636);
  assert.equal(s.sc,(60000/18.015)/(18000*0.848/12.011));
  assert.equal(s.tags["TI-2503B"].value,null);assert.equal(s.tags["TI-2503B"].raw,0);
  assert.equal(s.tags["AI-2401"].value,null);assert.equal(s.tags["AI-2401"].raw,9);
  assert.equal(s.tags["FI-2301"],undefined);assert.equal(r.rows[3].extra,1);
  assert.equal(H.aligned(t+18720000,[s.tags["FIC-2405"].time,s.tags["FIC-2402"].time]),false);
  assert.equal(r.rows[1].sc,null);assert.equal(r.rows[3].sc,null);
});
test("missing, conflicting, wrong-unit or unapproved inputs cannot supply a ratio",()=>{
  const t=H.history.first, feed=imported("fic2405",t,18000);
  for(const extra of [[],[imported("fic2402",t,60000,"real_import")],
    [imported("fic2402",t,60000,"PHD_BACKFILL","NM3/HR")],
    [imported("fic2402",t,60000,"PHD_BACKFILL"),imported("fic2405",t,18500)],
    [imported("fic2402",t-1,60000,"PHD_BACKFILL")]]){
    assert.equal(H.history.build([],[feed,...extra]).rows[0].sc,null);
  }
});
test("historical forecast scores only consecutive shifts, independent of next observations",()=>{
  const start=H.history.first;
  function x(i,temp){
    const y=H.profile(data().profiles[0]); y.at=start+H.step*i+300000;y.dt=dt(y.at);
    y.peak=temp;y.t=Array(60).fill(temp);return y;
  }
  const xs=[x(0,940),x(1,980),x(3,956),x(4,999),x(4,960),x(5,945)];
  const r=H.history.build(xs,[]);
  assert.equal(r.pairs,1);assert.equal(r.rows[1].pred,940);assert.equal(r.rows[1].event,"No interval");
  assert.equal(r.rows[3].pred,undefined);assert.equal(r.rows[4].duplicate,true);assert.equal(r.rows[5].pred,undefined);
  assert.equal(H.history.build([x(1,955),x(0,940)],[]).rows[1].pred,940);
  assert.equal(H.history.build([x(0,940),x(1,955)],[]).rows[1].changed,0);
});
test("archive fetch restricts sources and time, and rejects incomplete reads",async()=>{
  const history=H.history;let start=history.first;
  const response=a=>({ok:true,json:async()=>a});
  const results=await history.load(async(url,options)=>{
    const query=new URL(url,"https://hgu.test").searchParams;
    assert.equal(options.method,undefined);assert.equal(options.cache,"no-store");
    assert.equal(query.get("source"),"in.(real_import,PHD_BACKFILL)");
    const [a,b]=query.getAll("recorded_at");
    assert.equal(a,"gte."+new Date(start).toISOString());assert.ok(b.startsWith("lt."));
    const row=imported("fic2405",start,15500);
    start=Date.parse(b.slice(3));return response([row]);
  });
  assert.equal(start,history.end);assert.equal(results.length,7);
  await assert.rejects(history.load(async()=>({ok:false})),/unavailable/);
  await assert.rejects(history.load(async()=>response(Array(1000).fill({}))),/page/);
  await assert.rejects(history.load(async()=>response([imported("fic2405",history.end,15000)])),/page/);
});

require("../webapp/js/advisor-performance.js");
function performanceFixture(n){
  const base=H.profile(data().profiles[0]), xs=[],ledger={};
  for(let i=0;i<n;i++){
    const at=H.start+H.step*i, peak=935+i%6;
    const x={...base,dt:dt(at),at,peak,t:Array(60).fill(peak),feedKg:18000,fuelNap:3400,fuelNg:900,
      psa1:31000,psa2:1700,ab:858,cd:860};
    xs.push(x);
    ledger[x.dt]={model:"scada-burner-v175",peak0:peak,peak1:peak-2,feedMode:"naphtha",
      parts:{feed:-100,fuel:120,air:5},rsCash:25,issued:true,lifeValue:100000};
  }
  const price={nap:45562,ng:38927,density:0.8};
  return {xs,ledger,price,now:H.start+n*H.step};
}
test("Day 1 rollups reconcile by date, sign and shift, never paying for life or assumed execution",()=>{
  const {xs,ledger,price,now}=performanceFixture(9);
  const original=JSON.stringify([xs,ledger]);
  const b=H.performance.build(xs,ledger,price,now),t=b.total;
  assert.equal(t.net,1800);assert.equal(t.feed,-7200);assert.equal(t.fuel,8640);assert.equal(t.air,360);
  assert.equal(t.eligible,0);assert.equal(t.opportunity,0);assert.equal(t.scenarios,9);
  assert.equal(b.days["2026-09-05"].net,600);assert.equal(b.months["2026-09"].net,t.net);
  assert.equal(b.rows.at(-1).running,t.net);assert.equal(b.rows.at(-1).cumulativeLife,t.life);
  assert.equal(b.rows[0].life,(H.rate(935)-H.rate(933))*8);
  assert.equal(t.matched,4);assert(Math.abs(t.delta)<1e-6);
  assert.equal(JSON.stringify([xs,ledger]),original);
  const early=H.performance.build(xs,ledger,price,now-1);
  assert.equal(early.total.net,1600);assert.equal(early.rows.at(-1).note,"Shift open");
});
test("report omits collisions, mismatches and partial readings and cannot bridge gaps",()=>{
  const {xs,ledger,price,now}=performanceFixture(8);
  ledger[xs[0].dt].peak0++;
  ledger[xs[1].dt].rsCash=500;
  xs[2].t[0]=null;xs[4].at=xs[3].at+1000;
  const b=H.performance.build(xs.concat({...xs[0],at:H.start-1}),ledger,price,now);
  assert.equal(b.rows.length,8);assert.equal(b.total.conflicts,3);assert.equal(b.total.scenarios,3);
  assert.equal(b.total.net,600);assert.equal(b.rows[5].error,undefined);
  assert.equal(b.rows[3].note,"Duplicate surveys");assert.equal(b.rows[4].note,"Missing survey");
  assert.equal(b.rows[5].matches,3);
});
test("adaptive bounds use only past adjacent errors and the original trial stays distinct",()=>{
  const {xs,ledger,price,now}=performanceFixture(38);
  const f=H.forecast(xs,970);
  assert.equal(f[19].adaptive.width,null);assert.equal(f[20].adaptive.n,20);
  assert.equal(f[0].adaptive.peak,xs[0].peak);
  const b=H.performance.build(xs,ledger,price,now);
  xs[34].peak=995;xs[34].t[2]=995;xs[34].fuelNap+=10;
  const c=H.performance.build(xs,ledger,price,now);
  assert.deepEqual(b.rows[33],c.rows[33]);assert.equal(c.rows[34].miss,true);
  assert(Math.abs(c.rows[34].delta+8*10*price.nap/1000)<0.01);
  const x=xs[1],at=x.at;
  ledger[x.dt]={...ledger[x.dt],input:{survey:structuredClone(x),quality:[]},model:H.model,
    prospective:true,calculatedAt:at+2000,receivedAt:at+3000,runner:"scheduled",forecast:structuredClone(f[1])};
  ledger[x.dt].forecast.adaptive.peak=949;
  const frozen=H.performance.build(xs,ledger,price,now);
  assert.equal(frozen.rows[2].from,949);assert(frozen.rows[2].timed);
  assert.equal(frozen.rows[1].referenceForecast.a.peak,f[1].a.peak);
  ledger[x.dt].receivedAt=at+H.due+1;
  assert(!H.performance.build(xs,ledger,price,now).rows[2].timed);
  xs[1].feedKg++;
  assert(!H.performance.build(xs,ledger,price,now).rows[1].frozen);
});

test("FIC-3009 is volume even under the old Uniformance label, without relabelling other tags",()=>{
  for(const unit of ["KG/HR","kg/h","Nm³/h","NM3/HR"]){
    const live=H.time("2026-12-15T06:00");
    const rows=[1,17].map(n=>imported("fic3009",live-n*60000,1200,"PC1",unit));
    const source=structuredClone(rows);
    const sample=H.settled(rows,{offgas:"GJA.2041fic3009.pv"},{},live);
    assert.equal(sample.values.offgas.cur,1200);
    assert.equal(sample.values.offgas.unit,"NM3/HR");assert.equal(sample.values.offgas.sourceUnit,unit);
    assert(!sample.issues.some(x=>x.includes("3009")));assert.deepEqual(rows,source);
    const archive=H.history.build([],[imported("fic3009",H.start,1200,"real_import",unit)]);
    const tag=archive.rows[0].tags["FIC-3009"];
    assert.equal(tag.value,1200);assert.equal(tag.unit,"NM3/HR");assert.equal(tag.sourceUnit,unit);
  }
  assert.equal(H.fic3009Unit("GJA.2041fic2904.pv","KG/HR"),null);
  const bad=H.settled([imported("fic3009",H.time("2026-12-15T06:00"),1200,"PC1","L/min")],{offgas:"GJA.2041fic3009.pv"},{},H.time("2026-12-15T06:00"));
  assert(bad.issues.includes("FIC-3009 unit mismatch"));assert(!bad.values.offgas);
  const other=H.settled([imported("fic2904",time,1200,"PC1","KG/HR")],{psa1:"GJA.2041fic2904.pv"},{},time);
  assert(other.issues.includes("Unit psa1"));
});
test("PSA-2 volume drives heat unchanged, mass uses density once and incomplete lab data stays blocked",()=>{
  const mix={CH4:70,C2H6:0,C3H8:0,H2:30,CO:0,CO2:0,N2:0};
  const calc=(gas,unit)=>{
    const d=data();d.prices.psa2Unit=unit;d.settings.composition={psa1:mix,psa2:gas,ng:mix};
    return engine(d).__reformerCalcAtSource({__isHistorical:true,psa2Flow:1000,psa1Flow:30000,ngFlow:900,naphthaFuel:3500});
  };
  for(const unit of ["kg","nm3","",undefined]){
    const r=calc(mix,unit);
    assert.equal(r.psa2Unit,"nm3");assert(r.psa2UnitConfirmed);assert.equal(r.psa2Nm3,1000);
    assert(Math.abs(r.psa2Mass-1000*(0.7*16.043+0.3*2.016)/22.414)<1e-8);
    assert.equal(r.psa2Heat,1000*r.psa2NCV/1000000);
    assert(r.gasOK);assert.equal(r.psaH2Recovery,0.89);assert.equal(r.o2SoftValid,false);
  }
  const partial=calc({...mix,H2:23.9},"kg");
  assert.equal(partial.gasOK,false);assert.equal(partial.o2SoftValid,false);
  const heavy={H2:58.3,CH4:26.65,C2H6:6.87,C3H8:0,C3H6:4.69,iC4H10:1.63,nC4H10:1.16,iC5H12:0.47,nC5H12:0.23,CO:0,CO2:0,N2:0};
  const h=calc(heavy,"nm3");
  assert(h.gasOK,"site PSA-2 analysis with C3H6/C4/C5 sums to 100 %");
  const mw=0.583*2.016+0.2665*16.043+0.0687*30.07+0.0469*42.081+0.0279*58.123+0.007*72.15;
  assert(Math.abs(h.psa2Mass-1000*mw/22.414)<1e-6);
});

require("../webapp/js/advisor-burners.js");
test("burner review compares absolute states with the exact next map and preserves fuel-only swaps",()=>{
  const x=H.profile(data().profiles[0]),finalMap=x.map.slice();
  finalMap[0]="O100";finalMap[1]="N100";finalMap[359]="C0";finalMap[2]="N75";
  const row={model:H.model,input:{survey:x},askMoves:H.changes(x.map,finalMap,weights),finalMap,
    sc:{val:2.45},o2:{from:1.3},reasons:["TST margin unproven"]};
  const d={row,x,y:{at:x.at+H.step,map:finalMap}},saved=JSON.stringify(d);
  const a=H.burners.inspect(d,{});
  assert.deepEqual(a.issues,[]);
  assert.equal(a.matches,4);
  assert.equal(a.moves[0].actual,"NG/naphtha full");assert.equal(a.moves[0].after,"Off-gas full");
  assert.equal(a.moves[2].after,"NG/naphtha ¾ open");
  assert.equal(a.moves[3].location,"D · R6 · B15");
  assert.ok(a.cautions.some(t=>t.includes("SC-LOW")));
  assert.ok(!a.holds.some(t=>t.includes("O₂-LOW")));
  assert.ok(a.cautions.some(t=>t.includes("please measure")));
  assert.ok(H.burners.inspect({...d,row:{...row,o2:{from:1.3,source:"Lab"}}},{}).holds.some(t=>t.includes("O₂-LOW")));
  assert.ok(a.cautions.includes("TST margin unproven"));
  assert.ok(!a.holds.some(t=>t.includes("SC-LOW")));
  assert.equal(JSON.stringify(d),saved);
  d.y.at+=H.step;
  const gap=H.burners.inspect(d,{});
  assert.equal(gap.matches,null);assert.equal(gap.moves[0].next,"—");
});
test("only the TST hard limit and O2-LOW hold a plan; long plans split into paired steps of six",()=>{
  const B=H.burners;
  assert.equal(B.isHold("TST limit"),true);assert.equal(B.isHold("O2-LOW · Add-Air"),true);
  assert.equal(B.isHold("SC-LOW"),false);assert.equal(B.isHold("Move budget"),false);assert.equal(B.isHold("TST margin unproven"),false);
  const mk=(i,delta,local)=>({index:i,delta,local});
  const moves=[];for(let i=0;i<14;i++) moves.push(mk(i,-100,950+i));for(let i=0;i<10;i++) moves.push(mk(100+i,100,900+i));
  const st=B.steps(moves,6);
  assert.equal(st.length,4);
  assert.deepEqual(st.map(g=>g.length),[6,6,6,6]);
  assert.equal(st[0].filter(m=>m.delta<0).length,3);assert.equal(st[0].filter(m=>m.delta>0).length,3);
  assert.equal(st[0][0].local,963);assert.equal(st[0][1].local,900);
  assert.equal(new Set([].concat(...st)).size,24);
  assert.deepEqual(B.steps([],6),[]);
});
test("the TST margin holds only plans that add heat; 970 °C stays the limit",()=>{
  const row=(peak0,peak1,more)=>({peak0,peak1,limit:970,forecast:{margin:15},dc:{AB:0,CD:0},o2:{airDelta:0},...more});
  assert.equal(H.marginHold(row(964,960)),false);assert.equal(H.marginHold(row(960,960)),false);
  assert.equal(H.marginHold(row(956,958)),true);assert.equal(H.marginHold(row(940,945)),false);
  assert.equal(H.marginHold(row(964,960,{dc:{AB:1,CD:1}})),true);
  assert.equal(H.marginHold(row(964,960,{o2:{airDelta:-2000}})),true);
  assert.equal(H.marginHold(row(985,970)),true);assert.equal(H.marginHold(row(960,null)),true);
  // No proven margin yet (warm-up): a cooler plan may go, a hotter one may not.
  assert.equal(H.marginHold(row(960,955,{forecast:{}})),false);assert.equal(H.marginHold(row(950,951,{forecast:{}})),true);
});
test("plans may use 12 moves and 12 °C between chambers, and heat-shift fuel never enters cash",async()=>{
  assert.equal(H.maxMoves,12);assert.equal(H.stepMoves,6);
  const fixture=data(),p=fixture.profiles[0],w=engine(fixture),at=H.time("2026-12-15T06:00");
  p.dt=p.entry.dt=dt(at);p.zones.abBot.values[7]=962;
  for(const [k,i,v] of [["abBot",3,958],["abTop",11,957],["cdBot",9,955]]) p.zones[k].values[i]=v;
  Object.assign(p.process,{preRefMin:492,methaneSlip:3.2,flueGas:980,hguLoad:70});
  Object.assign(p.entry,{psa1Og:35000,psa2Og:2000,naphthaFuel:4400,naphthaTipP:900});
  const tag={fic2405:[18600,"KG/HR"],fic2402:[61700,"KG/HR"],fi2301:[132000,"NM3/HR"],fi6301:[4400,"KG/HR"],fic6311:[900,"NM3/HR"],
    fic2904:[35000,"NM3/HR"],fic3009:[2000,"KG/HR"],ai2901:[3.2,"V/V %"],ti2503b:[862,"DEGC"],ti2503c:[854,"DEGC"],
    ti2408:[980,"DEGC"],ti2412:[492,"DEGC"],ti2302:[160,"DEGC"],tic2308:[580,"DEGC"]};
  fixture.dcs[at]=Object.entries(tag).flatMap(([id,[v,u]])=>[1,17].map(n=>imported(id,at-n*60000,v,"PC1",u)));
  w.__foAt=at;await w.furnaceOptRun(p,[]);
  const r=w.HGU.evaluate(w.__furnaceOptLast);audit(r,w.HGU);
  assert(r.askMoves.length>6 && r.askMoves.length<=12,String(r.askMoves.length));
  assert.equal(r.stepPeak.length,2);assert(Math.abs(r.stepPeak[1]-r.peak1)<1e-6);
  assert.notEqual(r.burn.AB,0);assert.equal(r.burn.AB+r.burn.CD,0);
  assert(Math.abs(r.cot.a1-r.cot.c1)<=12);assert(r.peak1<r.peak0);
  assert(r.heatShift && r.heatShift.trial);assert(Math.abs(r.heatShift.fuelHigh)>=Math.abs(r.heatShift.fuelLow));
  assert(Math.abs(r.rsCash)<1e-6);assert.equal(r.fuel.to,r.fuel.from);
});
test("a conflicting start, stale final map or missing map cannot get a match",()=>{
  const x=H.profile(data().profiles[0]),finalMap=x.map.slice();
  finalMap[0]="N0";
  const row={model:H.model,input:{survey:x},askMoves:H.changes(x.map,finalMap,weights),finalMap};
  const d={row,x,y:{at:x.at+H.step,map:finalMap}};
  row.finalMap=x.map;
  assert.match(H.burners.inspect(d,{}).issues.join(),/Target map/);
  row.finalMap=finalMap;
  d.x={...x,map:x.map.slice()};d.x.map[0]="C0";
  const a=H.burners.inspect(d,{});
  assert.equal(a.mismatches,1);
  assert.equal(a.moves[0].actual,"Cold");assert.equal(a.moves[0].before,"NG/naphtha full");
  assert.equal(a.matches,null);
  d.x.map=null;
  assert.equal(H.burners.inspect(d,{}).matches,null);
  d.x=x;row.askMoves.push(row.askMoves[0]);
  assert.match(H.burners.inspect(d,{}).issues.join(),/duplicate/);
  row.askMoves=[null,{w:"X",r:1,b:1}];
  assert.equal(H.burners.inspect(d,{}).moves.length,0);
});
test("stored engine reasons are shown once in plain words",()=>{
  require("../webapp/js/advisor-burners.js");
  const reasons=["Incomplete 20 min DCS window","Sparse feed","Off-gas tip unverified","Confirm PSA gas analyses","O2 timestamp check failed",
    "TST margin unproven","Repeat pyrometer check","Off-gas pressure","CH4 slip","O2 unavailable","S/C unavailable","Fuel unverified","Kinetics unavailable"];
  const shown=["TST watch ≥ 950 °C · recheck hot readings","S/C unavailable"];
  reasons.forEach(x=>{const y=H.burners.plain(x,{tip:null,slip0:3.275,slip1:null},shown);if(y && !shown.includes(y)) shown.push(y);});
  assert.deepEqual(shown,["TST watch ≥ 950 °C · recheck hot readings","S/C unavailable"]);
  assert.equal(H.burners.plain("Off-gas pressure",{tip:1.2},[]),"Off-gas tip > 1.0");
  assert.equal(H.burners.plain("CH4 slip",{slip0:3.6},[]),"CH4 slip > 3.5 %");
});
test("shifts before 13 Dec use the nearest 8-hourly reading within 3 h",()=>{
  const at=H.time("2026-12-01T14:00"),h=3600000;
  const rows=[{tag_id:"core",value:850,recorded_at:at-2.8*h,source:"real_import"},{tag_id:"core",value:860,recorded_at:at+5.2*h,source:"real_import"},
    {tag_id:"air",value:134000,recorded_at:at+1.63*h,source:"PHD_BACKFILL"},{tag_id:"far",value:1,recorded_at:at-4*h,source:"real_import"}];
  const v=H.settled(rows,{cotAB:"core",combAirFlow:"air",feed:"far"},{},at);
  assert.equal(v.values.cotAB.cur,850);assert.equal(v.values.combAirFlow.cur,134000);assert(!v.values.feed);
  assert(v.history && !v.issues.includes("Writer unverified") && !v.issues.some(x=>/^Sparse/.test(x)));
});
test("history readings count as together within 3 h only before 13 Dec",()=>{
  const at=H.time("2026-12-01T14:00"),h=3600000,live=H.time("2026-12-15T14:00");
  assert(H.timely(at,[at-2.8*h,at+1.6*h],true));assert(!H.timely(at,[at-2.8*h,at+3.1*h],true));
  assert(!H.timely(at,[at-2.8*h],false));assert(!H.timely(live,[live-2.8*h],true));
});
test("PSA-2 heavier gases close the element balance and old analyses without them still pass",()=>{
  const psa2={H2:58.3,CH4:26.65,C2H6:6.87,C3H6:4.69,iC4H10:1.63,nC4H10:1.16,iC5H12:0.47,nC5H12:0.23,C3H8:0,CO:0,CO2:0,N2:0};
  const g=H.balance && H.balance.gas ? H.balance.gas(psa2) : null;
  if(H.balance && H.balance.gas){ assert(g); assert(H.balance.gas({CH4:100,C2H6:0,C3H8:0,H2:0,CO:0,CO2:0,N2:0})); }
});
test("a provided S/C reading replaces the calculated one only for its own shift",()=>{
  const w=engine(data());
  w.HGU.setScProvided({values:{"2026-09-09T14:00":2.52,"bad":9}});
  assert.equal(w.HGU.scProvided("2026-09-09T14:00"),2.52);
  assert.equal(w.HGU.scProvided("2026-09-09T22:00"),null);
  assert.equal(w.HGU.scProvided("bad"),null);
  w.HGU.setScProvided(null);assert.equal(w.HGU.scProvided("2026-09-09T14:00"),null);
});

test("high slip holds a plan only when the plan raises slip, and stays visible as a caution",()=>{
  const reasons=(slip0,slip1)=>{
    const row={input:{survey:{map:null,at:H.start},quality:[]},cot:{},o2:{},askMoves:[],forecast:{},current:{n:60},burn:{AB:0,CD:0},sc:{},fuel:{},slip0,slip1};
    return H.check(row,null);
  };
  assert(!reasons(3.8,3.8).includes("CH4 slip"));
  assert(!reasons(3.8,3.7).includes("CH4 slip"));
  assert(reasons(3.8,3.85).includes("CH4 slip"));
  assert(reasons(3.8,null).includes("CH4 slip"));
  assert(!reasons(3.0,3.2).includes("CH4 slip"));
  assert(H.slipHigh({slip0:3.8,slip1:3.7}));assert(!H.slipHigh({slip0:3.2,slip1:3.2}));
});
test("a measured O2 re-anchors the air balance and picks the latest sample in the 2 h before the shift",()=>{
  const b={need:27000,offset:-5000},air=130000,x=H.anchor(air,b,5);
  assert(Math.abs(H.oxygen(air,x)-5)<1e-9);assert(H.oxygen(air,b)<1);
  assert(H.airTarget(air,3.5,x)<air);assert(H.airTarget(air,3.5,b)>air);assert.equal(H.anchor(air,b,null),null);
  const at=H.time("2026-12-20T06:00"),row=(m,value,id)=>({id,tag_id:H.labTag,value,recorded_at:new Date(at+m*60000).toISOString()});
  assert.equal(H.labSample([row(-121,4,1),row(5,4,2)],at),null);
  assert.equal(H.labSample([row(-60,4,1),row(-30,5,2),row(-30,4.6,3)],at).cur,4.6,"a correction replaces the first entry");
  assert.equal(H.labSample([{...row(-30,4,1),tag_id:"other"}],at),null);
  assert.equal(H.labShift(at-60000),at);assert.equal(H.labShift(at),at);assert.equal(H.labShift(at+60000),null);
});
test("a measured O2 entry needs a value, a past sample time and a believable range",()=>{
  const now=H.time("2026-12-20T05:50"),t=now-600000;
  for(const v of ["",null,-1,15.1,"x"]) assert(H.labEntry(v,t,now).error);
  assert(H.labEntry(4,NaN,now).error);assert(H.labEntry(4,now+120000,now).error);assert(H.labEntry(4,now-90000000,now).error);
  const e=H.labEntry("4.2",t,now,"123").row;
  assert.equal(e.value,4.2);assert.equal(Date.parse(e.recorded_at),t);assert.equal(e.source,"operator_entry:123");
});
test("COT cost at the same H2 make has no reforming heat or off-gas H2 credit",()=>{
  const c=H.cotFuel(80000,1,30);
  assert(Math.abs(c.process-80000*0.7/1e6/0.88)<1e-12);assert(Math.abs(c.offgas-30*8570/1e6)<1e-12);
  assert.equal(H.guardedPeak(970,13),970-13-0.1);assert.equal(H.guardedPeak(970,null),-Infinity);
});
test("a measured high O2 gives an air cut that keeps the full TST margin",()=>{
  const fixture=data(),p=fixture.profiles[0];
  for(const k in p.zones) p.zones[k].values=p.zones[k].values.map(()=>930);
  const w=engine(fixture),survey=w.HGU.profile(p);
  const heat={totalHeat:70,ngHeat:12,napHeat:16,gasOK:true,o2SoftSkewed:false,o2SoftValid:true,stackTempLive:true,stackTemp:160,cpFlueStack:0.247,
    airFlowLive:true,airNm3h:130000,airBasis:{need:25000,offset:-5000},scRatio:3,ngDensity:0.74,ngNCV:9000,naphthaNCV:10500};
  const run=(o2,margin)=>w.HGU.evaluate(structuredClone({survey,surveyDt:p.dt,cur:{T:survey.t},gamma:0.75,beta:17,forecast:{margin},fuelW:weights,
    kpis:{cotAB:{cur:850},cotCD:{cur:855},feed:{cur:18000},bed:{cur:495},flue:{cur:1030},ch4:{cur:2.2},fuelNap:{cur:1500},tipOg:{cur:0.4},...(o2===null?{}:{o2Lab:{cur:o2,at:time,mode:"settled"}})},
    plans:[{p:{actions:[],T:survey.t,bed:495,tipK:1,ogK:1,flueShift:0,finalMap:survey.map,sideQ0:{AB:100,CD:100},sideQ1:{AB:100,CD:100}}}],surveyHeat:heat}));
  const cut=run(5,13);
  assert(cut.o2.airDelta<0 && cut.o2.airDelta>=-8000 && cut.o2.to>=3.5);assert(cut.o2.measured && cut.o2.calc<cut.o2.from);
  assert(cut.peak1+13<970 && !cut.reasons.includes("TST margin unproven"));
  assert.equal(run(5,null).o2.airDelta,0,"no margin, no air cut");
  const tight=run(5,39);assert(tight.peak1+39<970);assert(tight.o2.airDelta>cut.o2.airDelta);
  assert.equal(run(null,13).o2.airDelta,0,"calculated O2 never cuts air");
});
test("a COT rise appears only when it pays, at the full TST margin, and never on naphtha at saved prices",()=>{
  const go=(swing,margin)=>{
    const fixture=data(),p=fixture.profiles[0];fixture.prices={...fixture.prices,ng:38927,nap:45562,swingFuel:swing};
    for(const k in p.zones) p.zones[k].values=p.zones[k].values.map(()=>940);
    const w=engine(fixture),survey=w.HGU.profile(p);
    const heat={totalHeat:70,ngHeat:12,napHeat:16,gasOK:true,o2SoftSkewed:false,o2SoftValid:true,procSteam:52000,
      airFlowLive:true,airNm3h:130000,airBasis:{need:24000,offset:-5000},scRatio:3,ngDensity:0.82,ngNCV:9070,naphthaNCV:10500};
    return w.HGU.evaluate({survey,surveyDt:p.dt,cur:{T:survey.t},gamma:0.6,beta:17,forecast:{margin},fuelW:weights,
      kpis:{cotAB:{cur:858},cotCD:{cur:855},feed:{cur:18600},bed:{cur:495},flue:{cur:1030},ch4:{cur:3.5},fuelNap:{cur:3500},fuelNg:{cur:800},tipOg:{cur:0.4}},
      plans:[{p:{actions:[],T:survey.t,bed:495,tipK:1,ogK:1,flueShift:0,finalMap:survey.map,sideQ0:{AB:100,CD:100},sideQ1:{AB:100,CD:100}}}],surveyHeat:heat});
  };
  assert.deepEqual(go("naphtha",13).dc,{AB:0,CD:0});
  const up=go("ng",13);assert(up.dc.AB>0 && up.dc.AB<=4);assert(up.peak1+13<970);assert(up.slip1<up.slip0);
  assert.equal(go("ng",null).dc.AB,0);assert.equal(go("ng",30).dc.AB,0);
});
