/* Read-only import review. The clock on a backfill row identifies a shift.
   This module cannot issue an advisory, validate live O2 or save a ledger row. */
(function(H){
  "use strict";
  var first=H.start, end=H.time("2026-12-08T22:00"), step=H.step;
  var main="real_import", extra="PHD_BACKFILL", num=H.number;
  var tags=[
    ["FIC-2405","Naphtha feed","KG/HR",5000,30000],
    ["FI-6301","Naphtha fuel · raw","KG/HR",500],
    ["FIC-6311","NG fuel","NM3/HR",0],
    ["FIC-2904","PSA 1","NM3/HR",5000,60000],
    ["FIC-3009","PSA 2 off-gas","NM3/HR",0,6000],
    ["TI-2503B","AB COT","DEGC",750,950],
    ["TI-2503C","CD COT","DEGC",750,950],
    ["TI-2408","Flue gas","DEGC",800,1200],
    ["TIC-2411","Pre-reformer inlet","DEGC"],
    ["TI-2412","Pre-reformer outlet","DEGC",350,650],
    ["AI-2401","Analyzer O₂ · raw","V/V %",0,7.5],
    ["AI-2901","CH₄ slip","V/V %",0.3,10],
    ["PI-2504A","NG tip","KG/CM2-G",0,6],
    ["PI-2507A","Naphtha tip","KG/CM2-G",0,6],
    ["FIC-2402","Process steam","KG/HR",5000,120000,extra],
    ["FI-2301","Combustion air","NM3/HR",20000,250000,extra],
    ["TIC-2308","Air temperature","DEGC",50,750,extra],
    ["TI-2302","Stack temperature","DEGC",80,450,extra]
  ];
  var byId={};
  tags.forEach(function(t){byId["GJA.2041"+t[0].toLowerCase().replace("-","")+".pv"]=t;});
  // Inclusive start, exclusive end. The 22:00 slot includes the following morning before 06:00 IST.
  function slot(t){return first+Math.floor((t-first)/step)*step;}
  function insert(s,r,t,time){
    var k=t[0], v=H.read(r.value), old=s.tags[k], note="";
    var unit=k==="FIC-3009"?H.fic3009Unit(r.tag_id,r.unit):r.unit;
    if(old){
      if(old.time!==time || old.raw!==v || old.sourceUnit!==r.unit){
        old.note="Conflicting readings"; old.value=null; old.conflict=true;
      }
      return;
    }
    if(v===null) note="Invalid reading";
    else if(unit!==t[2]) note="Check unit";
    else if((num(t[3]) && v<t[3]) || (num(t[4]) && v>t[4])) note=k==="AI-2401"?"Outside analyzer model range":"Outside model range";
    else if(k==="AI-2901" && H.anomaly(s.at)) note="Instrument under review";
    s.tags[k]={time:time,unit:unit,sourceUnit:r.unit,raw:v,value:note?null:v,note:note ||
      (k==="FIC-3009" && /^kg/i.test(r.unit)?"KG/HR label corrected to Nm³/h":""),source:r.source};
  }
  function value(s,k){return s.tags[k]?s.tags[k].value:null;}
  function summarize(s,prev){
    var x=s.x, feed=value(s,"FIC-2405"), steam=value(s,"FIC-2402"), fuel=value(s,"FI-6301");
    s.main=0; s.extra=0;
    tags.forEach(function(t){
      var item=s.tags[t[0]];
      if(!item || item.conflict || !num(item.raw)) return;
      if(item.source===extra) s.extra++; else s.main++;
    });
    s.tst=x?H.stats(x.t,970):H.stats([],970);
    s.burners=!!(x && H.validMap(x.map));
    s.joined=!!(s.burners && s.tst.n && s.main===14 && s.extra===4);
    s.load=num(feed)?100*feed/26636:null;
    s.nap=num(fuel)?fuel-500:null;
    s.sc=num(feed) && num(steam)?(steam/18.015)/(feed*0.848/12.011):null;
    s.changed=null;
    if(s.burners && prev && prev.burners){
      s.changed=x.map.filter(function(v,i){return v!==prev.x.map[i];}).length;
    }
  }
  function build(surveys,raw){
    var rows=[], index={}, at, xs=[], out={rows:rows}, errors=[], bases=[];
    for(at=first;at<end;at+=step){
      index[at]={at:at,tags:{},x:null};
      rows.push(index[at]);
    }
    raw.forEach(function(r){
      var time=H.time(r.recorded_at), s=index[slot(time)], t=byId[r.tag_id];
      if(s && Array.isArray(t) && r.source===(t[5] || main)) insert(s,r,t,time);
    });
    surveys.forEach(function(x){
      var s=num(x.at) && index[slot(x.at)];
      if(!s || s.duplicate) return;
      if(s.x){s.x=null;s.duplicate=true;return;}
      s.x=x;
    });
    rows.forEach(function(s,i){
      summarize(s,rows[i-1]);
      // Give the replay a copy with a shift key. Keep the original time on the survey.
      if(s.x){
        var x={};Object.keys(s.x).forEach(function(k){x[k]=s.x[k];});
        x.at=s.at;xs.push(x);
      }
    });
    // Forecast using only information through the previous slot. No DCS backfill
    // enters the forecaster. Never bridge a missing shift or missing survey.
    var predictions=H.forecast(xs,970), n=0;
    rows.forEach(function(s,i){
      if(!s.x) return;
      var prev=rows[i-1], f=predictions[n-1];
      n++;
      if(!prev || !prev.tst.n || !s.tst.n || !f || !num(f.a.peak) || !num(f.base.peak)) return;
      s.pred=f.a.peak;s.base=f.base.peak;s.upper=num(f.width)?s.pred+f.width:null;
      s.error=Math.abs(s.tst.peak-s.pred);s.paired=prev.joined && s.joined;
      errors.push(s.error);bases.push(Math.abs(s.tst.peak-s.base));
      if(s.tst.hot) s.event=!num(s.upper)?"No interval":s.upper<970?"Missed":"Limit flagged";
    });
    out.pairs=errors.length;out.mae=H.mean(errors);out.baseline=H.mean(bases);
    return out;
  }
  // Each 14-day request normally contains at most 756 measurements. Fail closed
  // on a capped response, network error or malformed page, never show a partial load.
  function load(get){
    var rows=[];
    function page(start){
      if(start>=end) return rows;
      var stop=Math.min(end,start+14*H.day);
      var url="/api/sb/rest/v1/plant_data_history?select=tag_id,value,recorded_at,unit,source"+
        "&source=in.(real_import,PHD_BACKFILL)&recorded_at=gte."+new Date(start).toISOString()+
        "&recorded_at=lt."+new Date(stop).toISOString()+"&order=recorded_at.asc,tag_id.asc&limit=1000";
      return get(url,{cache:"no-store"}).then(function(r){
        if(!r.ok) throw Error("Import unavailable");
        return r.json();
      }).then(function(a){
        if(!Array.isArray(a) || !a.length || a.length>=1000 || a.some(function(r){
          var t=r && H.time(r.recorded_at);
          return !r || !num(t) || t<start || t>=stop || (r.source!==main && r.source!==extra);
        })) throw Error("Check import page");
        rows=rows.concat(a);return page(stop);
      });
    }
    return page(first);
  }
  H.history={build:build,slot:slot,load:load,tags:tags,first:first,end:end};
})(typeof window!=="undefined" ? window.HGU : require("./advisor-core.js").HGU);
