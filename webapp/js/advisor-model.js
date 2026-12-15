/* Prediction and validation are deliberately separate from the optimiser.
   A deployment never promotes its own challenger or infers execution from a match. */
(function(H){
  "use strict";
  var num=H.number, mean=H.mean, med=H.median, round=H.round, step=H.step;
  var fields=["peak","ab","cd","slip","flue","bed","o2","fuelNap","fuelNg","load"];
  function clip(v,k){ return Math.min(k,Math.max(-k,v)); }
  function usable(x,k){
    if(!x || !num(x[k])) return false;
    if(k==="ab" || k==="cd") return x[k]>=750 && x[k]<=950;
    if(k==="slip") return !H.anomaly(x.at) && x[k]>0 && x[k]<10;
    if(k==="o2") return x[k]>=0 && x[k]<=7.5;
    return true;
  }
  function slots(history,x,k){
    return history.filter(function(a){
      return a.at>=x.at-2*step && a.at<=x.at && (x.at-a.at)%step===0 &&
        (!(k==="ab" || k==="cd") || (x.at<H.regime)===(a.at<H.regime));
    });
  }
  function medianAt(history,x,k){
    return med(slots(history,x,k).filter(function(a){return usable(a,k);}).map(function(a){return a[k];}));
  }
  /* Grouped horizontal influence. A/B and C/D are indistinguishable at a peep hole.
     Area normalization holds each header's total heat fixed. */
  function field(map,w){
    if(!H.validMap(map) || !w || !num(w.N) || !num(w.O)) return null;
    var n=0,o=0,h=[],j;
    for(j=0;j<60;j++) h[j]=0;
    map.forEach(function(v){ var a=+v.slice(1)/100; if(/[NB]/.test(v)) n+=a; if(/[OB]/.test(v)) o+=a; });
    if(!n || !o) return null;
    map.forEach(function(v,i){
      var p=H.position(i), u=(/[NB]/.test(v)?w.N/n:0)+(/[OB]/.test(v)?w.O/o:0);
      if(!u) return;
      for(var z=0;z<2;z++){
        var base=(i<180?0:30)+15*z, dr=(p.r-(z?3.5:1.5))/1.6;
        for(var b=Math.max(1,p.b-3);b<=Math.min(15,p.b+3);b++){
          h[base+b-1]+=u*(+v.slice(1))*Math.exp(-0.5*((p.b-b)*(p.b-b)+dr*dr));
        }
      }
    });
    return h.map(function(v,i){ var s=i<30?0:30; return v-mean(h.slice(s,s+30)); });
  }
  function delta(x,y,k){ return usable(y,k) && usable(x,k) ? y[k]-x[k] : null; }
  function effect(x,y,i,f0,f1){
    var cot=delta(x,y,i<30?"ab":"cd"), load=delta(x,y,"load");
    if(!f0 || !f1 || !num(cot) || !num(load) || (x.at<H.regime)!==(y.at<H.regime)) return null;
    return [clip(f1[i]-f0[i],2),clip(cot/10,3),clip(load/10,3)];
  }
  function dot(a,b){ return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]; }
  /* Ridge with a zero burner-effect prior. A single pooled coefficient avoids
     inventing 360 independent responses. Use only completed training pairs. */
  function train(g,e,d){
    if(!e || !num(d)) return;
    var i,j;
    for(i=0;i<3;i++){
      g.r[i]+=e[i]*clip(d,30);
      for(j=0;j<3;j++) g.a[i][j]+=e[i]*e[j];
    }
    g.n++;
  }
  function solve(g){
    var b=[0,0,0],i,j;
    for(j=0;j<12;j++) for(i=0;i<3;i++){
      b[i]+=(g.r[i]-dot(g.a[i],b))/g.a[i][i];
      b[i]=i===2?clip(b[i],10):Math.max(0,clip(b[i],15));
    }
    return b;
  }
  /* Shadow challenger. Preserve every v178 trial prediction and calibration rule.
     Update only after the outcome of an adjacent, previously forecast slot arrives.
     The recorded peak and all alarms remain raw, including isolated hot readings. */
  function adaptive(data,forecasts){
    var level=null,last=null,spreads=[],errors=[],prev=null;
    data.forEach(function(x,i){
      var f=forecasts[i], y=x.peak, at=x.at, values=x.t.filter(num).sort(function(a,b){return b-a;});
      if(at<H.start) return;
      if(last!==null && (at-last>4*step || (last<H.regime && at>=H.regime))){
        level=null;spreads=[];errors=[];prev=null;last=null;
      }
      if(!num(y) || !values.length){prev=null;return;}
      if(prev && last+step===at){
        errors.push(Math.abs(y-prev.peak));
        if(errors.length>90) errors.shift();
      }
      var center=y, top=mean(values.slice(0,5));
      if(values.length===60){
        if(spreads.length>=12) center=0.75*y+0.25*(top+med(spreads));
        spreads.push(y-top); if(spreads.length>30) spreads.shift();
      }
      // One quarter of the innovation, bounded to keep a single shot from
      // dominating later shifts. A regime change or a long gap restarts learning.
      level=level===null ? y : level+0.25*clip(center-level,12);
      var n=errors.length, rank=Math.ceil(0.90*(n+1)), width=n>=20 ?
        errors.slice().sort(function(a,b){return a-b;})[rank-1]:null;
      f.adaptive={peak:round(level),width:round(width),n:n,origin:at,target:at+step,model:H.model};
      last=at;prev=f.adaptive;
    });
  }
  function forecast(data,limit){
    var history=[],errors=[],residual={},prev=null,g,local=[],zMean=[],out=[];
    data.forEach(function(x){
      var a={},base={},p={},i,k;
      if(!g || (prev && prev.x.at<H.regime && x.at>=H.regime)){
        g={a:[[400,0,0],[0,100,0],[0,0,100]],r:[0,0,0],n:0};
        residual={}; local=[]; zMean=[]; errors=[];
      }
      if(prev && x.at-prev.x.at===step){
        fields.forEach(function(key){
          if(usable(x,key) && num(prev.base[key]) && (!(key==="ab" || key==="cd") || prev.x.at>=H.regime || x.at<H.regime)){
            var r=x[key]-prev.base[key];
            (residual[key] || (residual[key]=[])).push(r);
            if(key==="peak" && num(prev.a.peak) && (prev.x.at>=H.regime || x.at<H.regime)) errors.push(x.peak-prev.a.peak);
          }
        });
        var weights=prev.x.weights, u=field(prev.x.map,weights), v=field(x.map,weights);
        x.t.forEach(function(y,j){
          if(num(y) && num(prev.x.t[j])) train(g,effect(prev.x,x,j,u,v),y-prev.x.t[j]);
        });
      }
      history.push(x);
      fields.forEach(function(key){
        var value=usable(x,key) ? medianAt(history,x,key) : null;
        base[key]=value;
        // Five days smooth the maximum of 60 noisy shots. Never average across outages.
        if(!num(value)) a[key]=null;
        else if(key==="peak"){
          a[key]=med(history.slice(-15).filter(function(h){return x.at-h.at<15*step && (x.at-h.at)%step===0;}).map(function(h){return h.peak;}));
        } else {
          // Persistence is the prior for process measurements. Shrink toward the
          // recent centre only in proportion to previously observed reversals.
          var prevErr=(residual[key] || []).slice(-30);
          var correction=prevErr.length>=10 ? med(prevErr) : 0;
          a[key]=round(x[key]+0.15*(value+correction-x[key]));
        }
      });
      var recent=slots(history,x,"t"), t=[], tbase=[],gain=solve(g);
      for(i=0;i<4;i++){
        var z=mean(x.t.slice(i*15,i*15+15));
        if(num(z)) zMean[i]=num(zMean[i]) ? 0.7*zMean[i]+0.3*z : z;
      }
      for(i=0;i<60;i++){
        k=Math.floor(i/15);
        var m=med(recent.map(function(s){return s.t[i];}));
        tbase.push(m);
        if(num(m)){
          local[i]=num(local[i]) ? 0.65*local[i]+0.35*m : m;
          t.push(round(0.6*m+0.3*local[i]+0.1*(zMean[k] || m)));
        } else t.push(null);
      }
      var e=errors.slice(-90), w=e.length>=20 ? H.quant(e.map(Math.abs),Math.min(1,0.90*(e.length+1)/e.length)) : null;
      // Residuals provide a screening margin only. A scenario has no measured causal band.
      var rms=num(w) ? Math.sqrt(mean(e.map(function(r){return r*r;}))) : null;
      p={a:a,base:base,t:t,tbase:tbase,gain:gain.map(round),trainCount:g.n,width:round(w),n:e.length,
        margin:num(rms)?round(Math.max(w,2*rms)):null,
        risk:num(a.peak) && num(w) ? round((1+e.filter(function(r){return r+a.peak>=limit;}).length)/(2+e.length)) : null};
      out.push(p); prev={x:x,a:a,base:base};
    });
    adaptive(data,out);
    return out;
  }
  function response(f,x,y){
    var u=field(x.map,x.weights),v=field(y.map,x.weights);
    if(!u || !v || !f.trainCount) return null;
    var t=f.t.map(function(a,i){
      var e=effect(x,y,i,u,v);
      return e && num(a) ? round(a+dot(f.gain,e)) : null;
    });
    return t.some(num)?t:null;
  }
  function sameSurvey(row,x){
    var a=row && row.input && row.input.survey;
    return !!a && H.canonical(a.t)===H.canonical(x.t) && H.canonical(a.map)===H.canonical(x.map) &&
      fields.every(function(k){return a[k]===x[k];}) &&
      ((row.model!==H.model && row.model!=="scada-burner-v180") || ["feedKg","psa1","psa2"].every(function(k){return a[k]===x[k];}));
  }
  // The immutable trial scores forecast.a exclusively. The new forecast is
  // frozen alongside it, never substituted for a trial prediction.
  function supported(row){return row && (row.model===H.model || row.model==="scada-burner-v180" || row.model===H.trialModel);}
  function healthy(row,x){
    return !!(supported(row) && sameSurvey(row,x) && x.map && x.t.filter(num).length===60 &&
      row.dcs && !row.input.quality.length && row.sc && num(row.sc.val) && row.o2 && !row.o2.untrusted &&
      !H.anomaly(x.at));
  }
  function score(rows,lim,from,prospective){
    var followed=0, followedHot=0, noBand=0;
    var metrics={}, matches=0,asks=0,events=0,miss=0,covered=0,bands=0,intervals=[],brier=[],pairs=[],healthy=0;
    function add(k,y,p,b,x){
      if(!num(y) || !num(p) || !num(x) || !num(b)) return;
      var m=metrics[k] || (metrics[k]={n:0,mae:0,baseline:0,last:0,bias:0});
      m.n++; m.mae+=Math.abs(y-p); m.baseline+=Math.abs(y-b); m.last+=Math.abs(y-x); m.bias+=p-y;
    }
    rows.forEach(function(item,i){
      var x=item.x, f=item.f, row=item.row, nx=rows[i+1], y=nx && nx.x;
      if(x.at<from || (prospective && (!row || !row.prospective || !supported(row)))) return;
      if(prospective && (!row.forecast || !num(row.receivedAt) || row.receivedAt>x.at+1200000 ||
         row.receivedAt<row.calculatedAt || row.runner!=="scheduled" || !num(row.calculatedAt) || row.calculatedAt<x.at ||
         row.calculatedAt>x.at+1200000 || !sameSurvey(row,x))) return;
      if(H.healthy(row,x)) healthy++;
      if(!y || y.at-x.at!==step || !num(x.peak) || !num(y.peak)) return;
      var moves=row && row.askMoves, hits=H.match(moves,y.map);
      if(hits!==null){
        matches+=hits; asks+=moves.length;
        if(hits===moves.length){followed++;if(y.peak>=lim) followedHot++;}
      }
      if(!f) return;
      fields.forEach(function(key){
        if(usable(x,key) && usable(y,key) && !((key==="ab" || key==="cd") && x.at<H.regime && y.at>=H.regime))
          add(key,y[key],f.a[key],f.base[key],x[key]);
      });
      var c=response(f,x,y);
      y.t.forEach(function(v,j){
        add("point",v,f.t[j],f.tbase[j],x.t[j]);
        if(c) add("actualPattern",v,c[j],f.tbase[j],x.t[j]);
      });
      if(num(f.a.peak) && num(f.width)){
        bands++; intervals.push(f.width*2);
        if(Math.abs(y.peak-f.a.peak)<=f.width) covered++;
        brier.push(Math.pow((y.peak>=lim?1:0)-f.risk,2));
      }
      if(y.peak>=lim){ events++; if(!num(f.width)) noBand++; else if(f.a.peak+f.width<lim) miss++; }
      pairs.push({dt:x.dt,a:f.a.peak,b:row && row.peak1,actual:y.peak,hits:hits,c:c});
    });
    Object.keys(metrics).forEach(function(k){
      var m=metrics[k]; ["mae","baseline","last","bias"].forEach(function(v){ m[v]=round(m[v]/m.n); });
    });
    var pm=metrics.peak, coverage=bands ? covered/bands : null;
    return {metrics:metrics,matches:matches,asks:asks,full:followed,fullHot:followedHot,pairs:pairs,healthy:healthy,events:events,miss:miss,unassessed:noBand,bands:bands,
      coverage:coverage,width:mean(intervals),brier:mean(brier),skill:!!(pm && pm.mae<=pm.baseline*0.9 &&
        coverage>=0.85 && coverage<=0.95 && bands>=0.95*pm.n && events && !miss && !noBand)};
  }
  /* Fit baseline fuel + feed cost vs measured saleable H2. Require comparable
     operation and closed, reviewed intervals. Report a day-clustered 90% interval. */
  function cash(records,month){
    var a=[],b=[],out={verified:false,estimate:null};
    records.forEach(function(x){
      if(!x.healthy || !x.reviewed || !(x.h2>0) || !num(x.cost) || x.cost<=0 || !(x.hours>0) || x.hours>8 || H.anomaly(H.time(x.dt))) return;
      if(x.dt.slice(0,7)<month && x.baseline) a.push(x);
      if(x.dt.slice(0,7)===month && x.confirmed) b.push(x);
    });
    out.baselines=a.length; out.confirmed=b.length;
    if(a.length<30 || b.length<20) return out;
    var loads=a.map(function(x){return x.h2;}), mx=mean(loads), my=mean(a.map(function(x){return x.cost;})), xx=0, xy=0;
    a.forEach(function(x){xx+=Math.pow(x.h2-mx,2);xy+=(x.h2-mx)*(x.cost-my);});
    if(!xx || b.some(function(x){return x.h2<Math.min.apply(null,loads) || x.h2>H.peak(loads);})) return out;
    var by={}, total=0, hours=0, dx=0;
    function residual(x){return my+xy/xx*(x.h2-mx)-x.cost;}
    b.forEach(function(x){total+=residual(x)*x.hours;hours+=x.hours;dx+=(x.h2-mx)*x.hours;});
    function cluster(x,v){ var d=x.dt.slice(0,10); by[d]=(by[d] || 0)+v; }
    b.forEach(function(x){cluster(x,(residual(x)-total/hours)*x.hours);});
    a.forEach(function(x){cluster(x,-residual(x)*(hours/a.length+dx*(x.h2-mx)/xx));});
    var keys=Object.keys(by);
    if(keys.length<20) return out;
    var margin=1.73*Math.sqrt(keys.reduce(function(s,k){return s+by[k]*by[k];},0)*keys.length/(keys.length-1));
    return {estimate:total,low:total-margin,high:total+margin,verified:total-margin>0,n:b.length,baselines:a.length,confirmed:b.length};
  }
  // Use 84 scheduled origins and the 85th observation for the last outcome.
  // A missing observation never shifts the clock. Only frozen receipts qualify.
  function trial(rows,start,now){
    var end=start+84*step, index={}, weeks=[], good=true, n=0;
    rows.forEach(function(v){ if(v.x.at<=now) index[v.x.at]=v; });
    if(!num(start) || !num(now)) return {pass:false,weeks:[]};
    function period(a,b){
      var list=[],i,timely=0,due=0;
      for(i=a;i<=b;i+=step){
        var r=index[i], row=r && r.row;
        if(i<b && i+1200000<=now) due++;
        if(!r) continue;
        // Keep Y for the last target but exclude that row as an origin.
        var valid=i<b && row && row.prospective && supported(row) && row.runner==="scheduled" &&
          row.forecast && num(row.receivedAt) && row.receivedAt<=now && row.receivedAt<=i+1200000 &&
          num(row.calculatedAt) && row.calculatedAt>=i && row.calculatedAt<=row.receivedAt && sameSurvey(row,r.x);
        if(valid) timely++;
        list.push({x:r.x,row:valid?row:null,f:valid?row.forecast:null});
      }
      var q=score(list,970,a,true);
      return {end:b,score:q,timely:timely,due:due};
    }
    for(var i=0;i<4;i++){
      var week=period(start+i*21*step,start+(i+1)*21*step);
      weeks.push(week);n+=week.timely;
      if(week.score.healthy<20 || week.score.pairs.length<20) good=false;
    }
    var combined=period(start,end);
    return {start:start,end:end,score:combined.score,weeks:weeks,timely:n,due:combined.due,
      complete:now>=end,pass:now>=end && good && combined.score.skill};
  }
  H.trial=trial;
  H.sameSurvey=sameSurvey; H.healthy=healthy; H.forecast=forecast; H.score=score; H.cash=cash; H.response=response; H.fields=fields;
})(typeof window!=="undefined" ? window.HGU : require("./advisor-core.js").HGU);
