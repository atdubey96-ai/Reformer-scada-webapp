/* HGU-3. Pure functions. All survey times use IST, all horizons are scheduled slots. */
(function(root){
  "use strict";
  /* A shift record is on time when calculated within 20 min of the shift start.
     DCS rows carry their settled data time, so a run at +17 min already holds a 17 min window. */
  var DUE = 1200000;
  var STEP = 28800000, DAY = 3 * STEP, Z = ["abBot","abTop","cdBot","cdTop"];
  var BREAK = Date.parse("2026-10-27T00:00:00+05:30");
  var MODEL = "scada-burner-v182";
  /* Up to 12 burner changes, done as two steps of 6 with a TST check between them (user, 25 Dec 2026). */
  var MAX_MOVES = 12, STEP_MOVES = 6;
  /* Before 13 Dec the DCS history is 8-hourly (core tags 03:12/11:12/19:12 IST, air/steam/stack
     07:38/15:38/23:38 IST). Those shifts use the nearest reading within 3 h of the shift. */
  var TAGS_LIVE = Date.parse("2026-12-13T00:00:00+05:30"), HIST = 3 * 3600000;
  function number(v){ return typeof v === "number" && isFinite(v); }
  function read(v){ return number(v) || (typeof v === "string" && v.trim() && isFinite(+v)) ? +v : null; }
  function time(s){
    if(number(s)) return s;
    s = String(s || "").replace(" ","T");
    if(/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(s)) s += "+05:30";
    return Date.parse(s);
  }
  function mean(a){ a = a.filter(number); return a.length ? a.reduce(function(x,y){ return x+y; },0)/a.length : null; }
  function peak(a){ a = a.filter(number); return a.length ? Math.max.apply(null,a) : null; }
  function quant(a,p){
    a = a.filter(number).sort(function(x,y){ return x-y; });
    if(!a.length) return null;
    var x = (a.length-1)*p, i = Math.floor(x);
    return a[i]+(a[Math.ceil(x)]-a[i])*(x-i);
  }
  function median(a){ return quant(a,0.5); }
  function round(v){ return number(v) ? Math.round(10000*v)/10000 : null; }
  function rate(t){ return number(t) && t>0 ? 100000/Math.pow(10,1243.15*25/(t+273.15)-20) : null; }
  function stats(t,lim){
    var v = t.filter(number), p = peak(v);
    return {ab:peak(t.slice(0,30)),cd:peak(t.slice(30)),peak:p,life:rate(p),n:v.length,
      hot:v.filter(function(y){ return y>=lim; }).length,watch:v.filter(function(y){ return y>=950; }).length};
  }
  function canonical(o){
    if(Array.isArray(o)) return "["+o.map(canonical).join(",")+"]";
    if(!o || typeof o!=="object") return JSON.stringify(o) || "null";
    return "{"+Object.keys(o).sort().filter(function(k){ return o[k]!==undefined; }).map(function(k){
      return JSON.stringify(k)+":"+canonical(o[k]);
    }).join(",")+"}";
  }
  /* Stable comparison fingerprint only. Database concurrency uses the row revision. */
  function fingerprint(o){
    var s = canonical(o), h = 5381, i;
    for(i=0;i<s.length;i++) h = ((h*33)^s.charCodeAt(i))>>>0;
    return h.toString(16)+"-"+s.length;
  }
  function position(i){ return {w:"ABCD".charAt(Math.floor(i/90)),r:1+Math.floor(i/15)%6,b:1+i%15}; }
  function index(m){ return "ABCD".indexOf(m.w)*90+(m.r-1)*15+m.b-1; }
  function pack(f){
    var a = [], i, p, x;
    for(i=0;i<360;i++){
      p=position(i); x=f[p.w][p.r][p.b];
      a.push(x.s+String(x.open));
    }
    return a;
  }
  function validMap(a){
    return !!a && a.length===360 && a.every(function(x){
      return typeof x==="string" && /^[BNOC]\d+(\.\d+)?$/.test(x) && +x.slice(1)<=100 && (x[0]!=="C" || +x.slice(1)===0);
    });
  }
  function changes(a,b,weights){
    var list=[];
    if(!validMap(a) || !validMap(b)) return null;
    a.forEach(function(x,i){
      if(x===b[i]) return;
      var m=position(i);
      m.s0=x[0]; m.s=b[i][0]; m.o0=+x.slice(1); m.open=+b[i].slice(1);
      m.cat=(weights[m.s]*m.open < weights[m.s0]*m.o0) ? "cut" : "take";
      list.push(m);
    });
    return list;
  }
  function apply(a,list){
    if(!validMap(a) || !list) return null;
    var out=a.slice(), seen={};
    for(var j=0;j<list.length;j++){
      var m=list[j], i=index(m);
      if(seen[i] || i<0 || i>=360 || position(i).w!==m.w || position(i).r!==m.r ||
        position(i).b!==m.b || out[i]!==m.s0+String(m.o0)) return null;
      seen[i]=true; out[i]=m.s+String(m.open);
    }
    return validMap(out) ? out : null;
  }
  function profile(p){
    var a=[], t=[], j, pt, h, o, entry=p.entry || {}, v, d=p.process || {};
    for(j=0;j<360;j++){
      pt=position(j);
      h=((p.hmData && p.hmData[pt.w] || [])[pt.r-1] || [])[pt.b-1];
      o=((p.openingData && p.openingData[pt.w] || [])[pt.r-1] || [])[pt.b-1];
      a.push(String(h)+String(read(o)));
    }
    Z.forEach(function(k){
      for(j=0;j<15;j++){
        v=read(((p.zones[k] || {}).values || [])[j]);
        t.push(v!==null && v>700 ? v : null);
      }
    });
    return {dt:p.dt,at:time(p.dt),t:t,peak:peak(t),map:entry.burnersRecorded===true && validMap(a) ? a : null,
      load:read(d.hguLoad),ab:read(d.abCot),cd:read(d.cdCot),slip:read(d.methaneSlip),bed:read(d.preRefMin),
      flue:read(d.flueGas),o2:read(d.excessO2),fuelNap:read(entry.naphthaFuel),fuelNg:read(entry.naphthaTipP),
      feedKg:read(entry.feedFlowMixingPoint),psa1:read(entry.psa1Og),psa2:read(entry.psa2Og),
      audit:entry.advisorAudit || null};
  }
  function aligned(at,times){
    return number(at) && times.length>0 && times.every(function(t){ return number(t) && t<=at && at-t<=20*60000; }) &&
      Math.max.apply(null,times)-Math.min.apply(null,times)<=15*60000;
  }
  /* Readings used together for a calculation. Live data must sit in the settled 20 min window;
     8-hourly history before 13 Dec only needs to be within 3 h of the shift. */
  function timely(at,times,historical){
    if(historical && number(at) && at<TAGS_LIVE)
      return times.length>0 && times.every(function(t){ return number(t) && Math.abs(t-at)<=HIST; });
    return aligned(at,times);
  }
  /* dry flue volume = air + CO2 + fuel nitrogen - stoichiometric oxygen */
  function oxygen(air,b){
    if(!b || !number(air) || !number(b.need) || !number(b.offset) || air+b.offset<=0) return null;
    return 100*(air*0.2095-b.need)/(air+b.offset);
  }
  function airTarget(air,target,b){
    if(!number(oxygen(air,b)) || !number(target) || target<0 || target>=20.95) return null;
    var a=(b.need+target*b.offset/100)/(0.2095-target/100);
    return Math.min(air+8000,Math.max(air-8000,Math.round(a)));
  }
  /* Fuel O2 demand that makes the air balance agree with a measured dry O2 at the same air flow. The calculated
     O2 is a small difference between metered air and fuel, so a measured value corrects it before an air target. */
  function anchor(air,b,measured){
    if(!b || !number(air) || !number(b.offset) || air+b.offset<=0 || !number(measured) || measured<0 || measured>=20.95) return null;
    return {need:air*0.2095-measured/100*(air+b.offset),offset:b.offset};
  }
  /* Measured O2: operator entry stored as tag GJA.EXCESS_O2_LAB.pv with the sample time. A shift uses the latest
     sample taken in the 2 h before it. A second entry for the same sample time replaces the first. */
  var LAB_TAG="GJA.EXCESS_O2_LAB.pv", LAB_WINDOW=2*3600000;
  function labSample(rows,at){
    var best=null;
    (rows || []).forEach(function(r){
      var t=time(r.recorded_at), v=read(r.value), id=read(r.id) || 0;
      if(r.tag_id!==LAB_TAG || !number(t) || t>at || t<at-LAB_WINDOW || v===null || v<0 || v>15) return;
      if(!best || t>best.at || (t===best.at && id>best.id)) best={cur:v,at:t,id:id,n:1,mode:"settled",source:r.source};
    });
    return best;
  }
  /* The shift start a sample feeds, or null when it is more than 2 h before the next start (06, 14, 22 IST). */
  function labShift(t){
    var first=time("2026-09-05T06:00"), next=first+Math.ceil((t-first)/STEP)*STEP;
    return next-t<=LAB_WINDOW ? next : null;
  }
  function labEntry(value,t,now,by){
    var v=read(value);
    if(v===null || v<0 || v>15) return {error:"Enter O2 between 0 and 15 % (dry)."};
    if(!number(t)) return {error:"Enter the sample time."};
    if(t>now+60000) return {error:"The sample time is in the future."};
    if(now-t>86400000) return {error:"The sample is more than 24 h old."};
    return {row:{tag_id:LAB_TAG,label:"Measured O2 (dry, reformer exit)",unit:"%Vol",value:v,recorded_at:new Date(t).toISOString(),
      synced_at:new Date(t).toISOString(),pushed_at:new Date(now).toISOString(),source:"operator_entry"+(by ? ":"+by : "")}};
  }
  function anomaly(at){
    return at>=time("2026-10-04T00:00") && at<time("2026-10-09T00:00");
  }
  // FIC-3009 is volumetric at the plant. Uniformance labels this one tag KG/HR.
  // Correct the metadata only. Never change the source row or rescale its value.
  function fic3009Unit(tag,unit){
    var u=String(unit || "").toUpperCase().replace("³","3").replace(/\s/g,"");
    if(tag!=="GJA.2041fic3009.pv" || !/^(KG|NM3)\/HR?$/.test(u)) return null;
    return "NM3/HR";
  }
  /* Only tag measurements in the preceding window can enter an as-of calculation.
     Hourly aggregates are handled separately as context. They cannot certify alignment. */
  function history(rows,tags,ranges,at){
    var by={}, best={}, values={}, issues=[];
    Object.keys(tags).forEach(function(k){ by[Array.isArray(tags[k])?tags[k][0]:tags[k]]=k; });
    rows.forEach(function(r){
      var k=by[r.tag_id], t=time(r.recorded_at), v=read(r.value);
      if(!k || !number(t) || Math.abs(t-at)>HIST || v===null) return;
      var range=ranges[k.indexOf("cot")===0?"cot":k];
      if(range && (v<range[0] || v>range[1])) return;
      var b=best[k], d=Math.abs(t-at);
      // Nearest reading wins; on a tie the earlier (non-look-ahead) one is kept.
      if(!b || d<b.d || (d===b.d && t<b.t)) best[k]={t:t,v:v,d:d,unit:r.unit,source:r.source};
    });
    ["cotAB","cotCD","ch4","feed","flue","psa1","offgas","fuelNap","fuelNg","bed"].forEach(function(k){ if(!best[k]) issues.push("Incomplete 20 min DCS window"); });
    var bases={feed:"KG",procSteam:"KG",fuelNap:"KG",fuelNg:"NM3",psa1:"NM3",combAirFlow:"NM3"};
    Object.keys(best).forEach(function(k){
      var b=best[k], unit=b.unit, u=String(unit || "").toUpperCase().replace("³","3").replace(/\s/g,"");
      if(k==="offgas"){
        unit=fic3009Unit(tags.offgas,b.unit);
        if(!unit){ issues.push("FIC-3009 unit mismatch"); return; }
      }
      if(bases[k] && u!==bases[k]+"/HR" && u!==bases[k]+"/H") issues.push("Unit "+k);
      values[k]={cur:b.v,at:b.t,first:b.t,n:1,unit:unit,source:b.source,mode:"settled",history:true};
      if(k==="offgas") values[k].sourceUnit=b.unit;
    });
    return {values:values,issues:issues.filter(function(x,i,a){return a.indexOf(x)===i;}),history:true};
  }
  function settled(rows,tags,ranges,at){
    if(number(at) && at<TAGS_LIVE) return history(rows,tags,ranges,at);
    var by={}, values={}, issues=[], sources={}, stamps=[], groups={}, bad=false;
    Object.keys(tags).forEach(function(k){ by[Array.isArray(tags[k])?tags[k][0]:tags[k]]=k; });
    rows.forEach(function(r){
      var k=by[r.tag_id], t=time(r.recorded_at), v=read(r.value);
      if(!k || !number(t) || t>at || t<at-1200000 || v===null) return;
      var range=ranges[k.indexOf("cot")===0?"cot":k];
      if(range && (v<range[0] || v>range[1])){ issues.push("Range "+k); return; }
      var group=groups[k] || (groups[k]=[]);
      var same=group.filter(function(a){return a.t===t;});
      // Excel can re-push one settled reading. An identical copy is not a new sample.
      if(same.some(function(a){return a.v===v && a.source===r.source;})) return;
      if(same.length){ issues.push("Duplicate "+k); return; }
      group.push({t:t,v:v,unit:r.unit,source:r.source});
    });
    var required=["cotAB","cotCD","ch4","feed","flue","psa1","offgas","fuelNap","fuelNg","procSteam","combAirFlow","combAirTemp","stackTemp","bed"];
    // PI-2501A (off-gas tip) has never delivered data. It is checked when present, not required.
    required.forEach(function(k){ if(!groups[k]) bad=true; });
    if(bad) issues.push("Incomplete 20 min DCS window");
    Object.keys(groups).sort().forEach(function(k){
      var a=groups[k].sort(function(x,y){return x.t-y.t;}), last=a[a.length-1], vals=a.map(function(x){return x.v;});
      var requiredTag=required.indexOf(k)>=0;
      if(requiredTag){
        stamps.push(last.t);
        a.forEach(function(x){ sources[x.source || "unknown"]=true; });
        if(a.length<2 || last.t-a[0].t<15*60000) issues.push("Sparse "+k);
      }
      if(a.length>=3 && peak(vals)===Math.min.apply(null,vals) && (k==="o2" || k==="ch4")) issues.push("Flat "+k);
      if(k==="feed" && peak(vals)-Math.min.apply(null,vals)>4000) issues.push("Feed discontinuity");
      var effective=last.unit;
      if(k==="offgas"){
        if(a.some(function(x){return !fic3009Unit(tags.offgas,x.unit);})){
          issues.push("FIC-3009 unit mismatch");return;
        }
        effective=fic3009Unit(tags.offgas,last.unit);
      }
      var bases={feed:"KG",procSteam:"KG",fuelNap:"KG",fuelNg:"NM3",psa1:"NM3",combAirFlow:"NM3"};
      if(bases[k] && a.some(function(x){
        var u=String(x.unit || "").toUpperCase().replace("³","3").replace(/\s/g,"");
        return u!==bases[k]+"/HR" && u!==bases[k]+"/H";
      })) issues.push("Unit "+k);
      values[k]={cur:median(vals),at:last.t,first:a[0].t,n:a.length,unit:effective,source:last.source,mode:"settled"};
      if(k==="offgas") values[k].sourceUnit=last.unit;
    });
    if(!aligned(at,stamps)) issues.push("Stale or skewed DCS");
    if(Object.keys(sources).length!==1 || sources.unknown) issues.push("Writer unverified");
    return {values:values,issues:issues};
  }
  function match(list,next){
    if(!validMap(next) || !list || !list.length) return null;
    return list.filter(function(m){
      var x=next[index(m)];
      return x && (m.open===0 ? +x.slice(1)===0 : x===m.s+String(m.open));
    }).length;
  }
  function slipHigh(row){
    var s=number(row.slip1) ? row.slip1 : row.slip0;
    return number(s) && s>3.5;
  }
  /* AI-2901 reads to 0.01 %, so a smaller change is no change. An unknown prediction counts as a rise. */
  function slipRises(row){
    return !number(row.slip0) || !number(row.slip1) || row.slip1-row.slip0>0.01;
  }
  /* The forecast margin guards only plans that add heat to the tubes: a higher predicted peak, a COT
     rise or an air cut (user, 25 Dec 2026). A plan that keeps or lowers the peak needs only 970 °C. */
  function marginHold(row){
    var p1=row.peak1, m=row.forecast.margin, dc=row.dc || {}, o=row.o2 || {};
    if(!number(p1) || p1>=row.limit) return true;
    var guarded=!number(row.peak0) || p1>row.peak0+0.01 || dc.AB>0 || dc.CD>0 || o.airDelta<0;
    return guarded && (!number(m) || p1+m>=row.limit);
  }
  /* Paid fuel (Gcal/h) for a COT change of dT °C at the SAME H2 make, with ch4 Nm3/h less methane in the off-gas.
     The feed is cut to hold H2, so the reforming heat of the extra methane is offset by the feed no longer reformed,
     and the H2 lost to the off-gas does not change. Only process gas heating and the lost methane need paid fuel. */
  function cotFuel(massKgh,dT,ch4){
    return {process:massKgh*0.7*dT/1e6/0.88,offgas:ch4*8570/1e6};
  }
  /* Highest peak TST a plan with a COT rise or air cut may predict: the full forecast margin below the limit. */
  function guardedPeak(limit,margin){ return number(margin) ? limit-margin-0.1 : -Infinity; }
  /* Split a plan into steps of `size`. Each step pairs cuts near the hottest tubes with takes near
     the coolest tubes, so heat and COT stay about level. Later steps follow the next TST check. */
  function planSteps(moves,size){
    var cuts=[],takes=[],other=[],out=[];
    function key(v,d){return number(v)?v:d;}
    function hot(a,b){return key(b.local,-1e9)-key(a.local,-1e9);}
    moves.forEach(function(m){(m.delta<0?cuts:m.delta>0?takes:other).push(m);});
    cuts.sort(hot);other.sort(hot);
    takes.sort(function(a,b){return key(a.local,1e9)-key(b.local,1e9);});
    var half=Math.ceil(size/2);
    while(cuts.length || takes.length || other.length){
      var step=[], nc=Math.min(cuts.length,half), nt=Math.min(takes.length,size-nc);
      if(nt<half) nc=Math.min(cuts.length,size-nt);
      for(var i=0;i<Math.max(nc,nt);i++){
        if(i<nc) step.push(cuts.shift());
        if(i<nt) step.push(takes.shift());
      }
      while(step.length<size && other.length) step.push(other.shift());
      out.push(step);
    }
    return out;
  }
  /* Peep-hole index (0-59) nearest to a burner: same column, bottom or top observation band. */
  function nearest(m){ return (/[AB]/.test(m.w)?0:30)+(m.r>2?15:0)+m.b-1; }
  function planned(moves,t){
    return planSteps(moves.map(function(m){
      return {move:m,local:t[nearest(m)],delta:(m.s==="C"?0:m.open)-(m.s0==="C"?0:m.o0)};
    }),STEP_MOVES).map(function(g){return g.map(function(x){return x.move;});});
  }
  function check(row,plan){
    var a=row.input, from=a.survey.map, to=apply(from,row.askMoves), q=a.quality.slice(), c=row.cot, o=row.o2;
    if(!to || canonical(to)!==canonical(plan)) q.push("Action reconstruction failed");
    if(to && to.some(function(v,i){return v!==from[i] && /[OB]/.test(v[0]) && +v.slice(1)!==100;})) q.push("Off-gas opening");
    if(to && !to.some(function(v){return /[OB]/.test(v[0]) && +v.slice(1)>0;})) q.push("Off-gas header unavailable");
    if(to){
      for(var i=0;i<360;i+=15){
        var lit=function(x){return +x.slice(1)>0;};
        if(from.slice(i,i+15).some(lit) && !to.slice(i,i+15).some(lit)) q.push("Full row cut");
      }
    }
    if(row.askMoves.length>MAX_MOVES) q.push("Move budget");
    if(marginHold(row)) q.push("TST margin unproven");
    // Step 1 is done alone until the next TST check, so it must be safe without step 2.
    if(row.stepPeak && row.stepPeak.length>1 && number(row.peak0) && row.stepPeak[0]>row.peak0+0.01) q.push("Step 1 raises peak TST");
    // A reading at or above 950 °C is a reminder to recheck (shown as a caution), not a block (user, 24 Dec 2026).
    if(row.current.hot) q.push("TST limit");
    if(row.current.n!==60) q.push("Incomplete TST");
    if(!number(c.a1) || !number(c.c1) || c.a1>900 || c.c1>900) q.push("COT limit or missing");
    if(Math.abs(c.a1-c.c1)>Math.max(12,Math.abs(c.a0-c.c0))) q.push("COT gap");
    if(row.burn.AB+row.burn.CD!==0) q.push("Nonzero burner mean");
    if(number(row.tip) && row.tip>1) q.push("Off-gas pressure");
    if(!number(row.flue1) || row.flue1>1110) q.push("Flue limit or missing");
    if(row.feedMode!=="ng" && (!number(row.bed1) || row.bed1<485)) q.push("Bed limit or missing");
    // Site normal slip is 2.9-3.4 %. Above 3.5 % a plan is held only if it raises slip (user, 24 Dec 2026).
    if(slipHigh(row) && slipRises(row)) q.push("CH4 slip");
    if(o.untrusted || !number(o.from)) q.push("O2 unavailable");
    if(o.lowO2 || (number(o.from) && o.from<1.5 && !o.lowCalc && o.source==="Lab")) q.push("O2-LOW · Add-Air");
    if(o.airDelta && Math.abs(o.airDelta)>8000) q.push("Air cap");
    if(!number(row.sc.val)) q.push("S/C unavailable");
    else if(row.sc.low || row.sc.val<Math.max(2.5,row.sc.min || 0)) q.push("SC-LOW");
    if(anomaly(a.survey.at)) q.push("AI-2901 under review");
    if(!number(row.fuel.to) || row.fuel.to<0) q.push("Fuel unverified");
    return q;
  }
  /* User-provided S/C readings (app_settings kv:auraScProvidedV1, values keyed by shift start). */
  var scData=null;
  function scProvided(dt){
    var v=scData && Object.prototype.hasOwnProperty.call(scData,dt) ? scData[dt] : null;
    return number(v) && v>1.5 && v<6 ? v : null;
  }
  function setScProvided(doc){ scData=doc && doc.values && typeof doc.values==="object" ? doc.values : null; }
  root.HGU={start:time("2026-09-05T06:00"),due:DUE,tagsLive:TAGS_LIVE,hist:HIST,trialModel:"scada-burner-v178",step:STEP,day:DAY,regime:BREAK,model:MODEL,number:number,read:read,time:time,mean:mean,median:median,
    peak:peak,quant:quant,round:round,rate:rate,stats:stats,canonical:canonical,fingerprint:fingerprint,pack:pack,
    position:position,validMap:validMap,changes:changes,apply:apply,profile:profile,aligned:aligned,timely:timely,oxygen:oxygen,
    airTarget:airTarget,anchor:anchor,labTag:LAB_TAG,labSample:labSample,labShift:labShift,labEntry:labEntry,guardedPeak:guardedPeak,anomaly:anomaly,settled:settled,fic3009Unit:fic3009Unit,match:match,check:check,marginHold:marginHold,cotFuel:cotFuel,maxMoves:MAX_MOVES,stepMoves:STEP_MOVES,planSteps:planSteps,planned:planned,nearest:nearest,slipHigh:slipHigh,slipRises:slipRises,scProvided:scProvided,setScProvided:setScProvided};
})(typeof window!=="undefined" ? window : module.exports);
