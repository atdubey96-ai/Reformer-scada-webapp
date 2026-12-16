/* Day-one reporting. Read frozen scenarios and measured surveys. Never call the
   optimiser, infer implementation, issue instructions or update the ledger. */
(function(H){
  "use strict";
  var num=H.number, step=H.step;
  function key(t){return new Date(t+19800000).toISOString().slice(0,16);}
  function totals(){
    return {slots:0,surveys:0,tst:0,partial:0,maps:0,closed:0,conflicts:0,missing:0,
      blocked:0,archive:0,archived:0,feed:0,fuel:0,air:0,net:0,scenarios:0,eligible:0,opportunity:0,
      life:0,used:0,lifeN:0,usedN:0,delta:0,matched:0,hits:0,asks:0,followed:0,
      pairs:0,error:0,baseError:0,events:0,miss:0,unassessed:0,bands:0,covered:0,alerts:0,frozen:0};
  }
  function add(o,s){
    o.slots++;
    if(s.duplicate) o.conflicts++;
    if(!s.x){o.missing++;return;}
    o.surveys++;
    if(s.x.map) o.maps++;
    if(s.n){o.tst++;if(s.n<60) o.partial++;}
    if(s.closed) o.closed++;
    if(s.conflict) o.conflicts++;
    if(num(s.archive)){o.archive+=s.archive;o.archived++;}
    if(num(s.net)){
      o.feed+=s.feed;o.fuel+=s.fuel;o.air+=s.air;o.net+=s.net;o.scenarios++;if(s.blocked) o.blocked++;
      if(s.eligible){o.eligible++;o.opportunity+=s.net;}
    }
    if(num(s.used)){o.used+=s.used;o.usedN++;}
    if(num(s.life)){o.life+=s.life;o.lifeN++;}
    if(num(s.delta)){o.delta+=s.delta;o.matched++;}
    if(num(s.hits)){o.hits+=s.hits;o.asks+=s.asks;if(s.hits===s.asks) o.followed++;}
    if(num(s.error)){
      o.pairs++;o.error+=s.error;o.baseError+=s.baseError;
      if(s.timed) o.frozen++;
      if(s.event) o.events++;
      if(s.miss) o.miss++;
      if(s.band){o.bands++;if(s.covered) o.covered++;if(s.alert) o.alerts++;}
      else if(s.event) o.unassessed++;
    }
  }
  function receipt(r,x){
    return !!(r && r.prospective && r.runner==="scheduled" && H.sameSurvey(r,x) && r.input.survey.at===x.at &&
      num(r.calculatedAt) && num(r.receivedAt) && r.calculatedAt>=x.at && r.receivedAt>=r.calculatedAt &&
      r.receivedAt<=x.at+1200000 && (x.at-H.start)%step===0);
  }
  function scenario(s,r){
    var x=s.x, p=r.parts, flags=[];
    if(s.closed && s.n===60) s.used=8*H.rate(x.peak);
    if(!r.model){s.note="No saved plan";return;}
    if(!s.closed){s.note="Shift open";return;}
    if(!s.n){s.note="Missing TST";return;}
    if(num(r.rsCash)) s.archive=8*r.rsCash;
    if(!num(r.peak0) || r.peak0!==x.peak) flags.push("Peak mismatch");
    if(r.input && !H.sameSurvey(r,x)) flags.push("Survey changed");
    if(!p || ![p.feed,p.fuel,p.air,r.rsCash].every(num) ||
      Math.abs(p.feed+p.fuel+p.air-r.rsCash)>0.000001) flags.push("Cash mismatch");
    if(flags.length){s.conflict=true;s.note=flags.join(" / ");return;}
    if(s.n!==60 || !H.validMap(x.map)){s.note="Incomplete survey";return;}
    if(!num(r.peak1) || r.peak1<=700 || r.peak1>=1100){s.note="Plan peak unavailable";return;}
    s.scenario=r.peak1;
    s.life=8*(H.rate(x.peak)-H.rate(r.peak1));
    s.eligible=!!(r.cashEligible && receipt(r,x) && H.healthy(r,x) && r.reasons && !r.reasons.length);
    if(!r.input || s.eligible || r.cashEligible){
      s.feed=p.feed*8;s.fuel=p.fuel*8;s.air=p.air*8;s.net=s.feed+s.fuel+s.air;
    }
    s.blocked=!!((r.sc && r.sc.low) || (r.o2 && (r.o2.lowO2 || r.o2.untrusted)) || x.peak>=970 || H.anomaly(s.at));
    if(s.blocked) s.eligible=false;
    s.note=s.eligible?"Eligible shadow":!r.input?(s.blocked?"Legacy · flagged":"Legacy estimate"):r.cashEligible?"Replay only":"Withheld";
  }
  // Descriptive paid-fuel variance vs the median of comparable, prior shifts.
  // Feed throughput is a proxy. This is never credited as H2-normalized savings.
  function benchmark(s,earlier,price){
    var x=s.x;
    if(!s.closed || s.mode!=="naphtha" || ![price.nap,price.ng,price.density].every(function(v){return num(v) && v>0;}) ||
      ![x.feedKg,x.fuelNap,x.fuelNg,x.ab,x.cd,x.psa1,x.psa2].every(num) ||
      x.feedKg<5000 || x.feedKg>30000 || x.fuelNap<0 || x.fuelNg<0 || x.psa1<=0 || x.psa2<=0 ||
      x.ab<750 || x.ab>950 || x.cd<750 || x.cd>950) return;
    // The survey already stores FI-6301 after the 500 kg/h correction.
    s.cost=(x.fuelNap*price.nap+x.fuelNg*price.density*price.ng)/1000;
    var refs=[];
    for(var i=earlier.length-1;i>=0;i--){
      var q=earlier[i], y=q.x;
      if(s.at-q.at>30*H.day || (q.at<H.regime)!==(s.at<H.regime)) break;
      if(!num(q.cost) || Math.abs(y.feedKg/x.feedKg-1)>0.05 ||
        Math.abs(y.ab-x.ab)>5 || Math.abs(y.cd-x.cd)>5 ||
        Math.abs(y.psa1/x.psa1-1)>0.10 || Math.abs(y.psa2/x.psa2-1)>0.20) continue;
      refs.push(q.cost/y.feedKg);
    }
    s.matches=refs.length;
    if(refs.length>=5){
      s.reference=H.median(refs)*x.feedKg;
      s.delta=8*(s.reference-s.cost);
    }
  }
  function build(surveys,ledger,price,now){
    var index={}, rows=[],byDate={},months={},days={},total=totals(),latest=null,history=[],t;
    surveys.forEach(function(x){
      if(!num(x.at) || x.at<H.start || x.at>now) return;
      var at=H.history.slot(x.at);
      if(index[at]){index[at]={duplicate:true};return;}
      index[at]={survey:x};latest=Math.max(latest || at,at);
    });
    if(latest===null) return {rows:[],total:total,byDate:{},months:{},days:{}};
    // Do not move an origin into the next available slot when a survey is missing.
    for(t=H.start;t<=latest;t+=step){
      var item=index[t] || {},orig=item.survey, s={at:t,key:key(t),closed:t+step<=now,duplicate:!!item.duplicate};
      if(orig){
        var copy={};Object.keys(orig).forEach(function(k){copy[k]=orig[k];});
        copy.at=t;s.x=copy;s.dt=orig.dt;s.n=copy.t.filter(num).length;
        history.push(copy);byDate[s.dt]=s;
      } else s.note=s.duplicate?"Duplicate surveys":"Missing survey";
      rows.push(s);
    }
    var forecasts=H.forecast(history,970),n=0,prev=null,earlier=[];
    rows.forEach(function(s){
      var x=s.x, r=ledger[s.dt] || {}, f, a;
      if(x){
        s.mode=r.feedMode || null;
        scenario(s,r);
        benchmark(s,earlier,price);
        earlier.push(s);
        f=forecasts[n++];
        s.saved=!!(r.forecast && H.sameSurvey(r,x) && r.input.survey.at===s.at);
        s.referenceForecast=s.saved?r.forecast:f;
        a=s.saved && r.forecast.adaptive;
        s.frozen=!!(a && (a.model===H.model || a.model==="scada-burner-v180") && a.model===r.model && a.origin===s.at && a.target===s.at+step && num(a.peak));
        s.forecast=s.frozen?a:f.adaptive;
        s.prospective=s.frozen && receipt(r,x);
        if(prev && prev.x){
          var old=ledger[prev.dt] || {}, list=old.askMoves;
          if(prev.x.map && x.map && list && list.length && H.apply(prev.x.map,list)){
            s.hits=H.match(list,x.map);s.asks=list.length;
          }
          var p=prev.forecast,base=prev.referenceForecast.base;
          if(s.n && prev.n && p && num(p.peak) && base && num(base.peak)){
            s.timed=prev.prospective;s.from=p.peak;s.error=Math.abs(x.peak-p.peak);
            s.baseError=Math.abs(x.peak-base.peak);s.event=x.peak>=970;
            if(num(p.width) && p.width>=0){
              s.band=true;s.upper=p.peak+p.width;s.covered=s.error<=p.width;
              s.alert=s.upper>=970;s.miss=s.event && !s.alert;
            }
          }
        }
      }
      var m=s.key.slice(0,7), d=s.key.slice(0,10);
      add(total,s);add(months[m] || (months[m]=totals()),s);add(days[d] || (days[d]=totals()),s);
      s.running=total.scenarios?total.net:null;s.cumulativeLife=total.lifeN?total.life:null;
      prev=s;
    });
    return {rows:rows,total:total,byDate:byDate,days:days,months:months,price:price};
  }
  H.performance={build:build,receipt:receipt,summarize:function(rows){
    var result=totals();rows.forEach(function(s){add(result,s);});return result;
  }};
})(typeof window!=="undefined" ? window.HGU : require("./advisor-core.js").HGU);
