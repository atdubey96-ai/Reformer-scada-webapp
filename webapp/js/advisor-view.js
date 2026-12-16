/* The same frozen record drives both the classic and Console displays. */
(function(H){
  "use strict";
  var num=H.number, evidence=[], evidenceStatus="", loaded=false, truncated=false, busy=false;
  var labels={peak:"Peak TST · °C",ab:"AB COT · °C",cd:"CD COT · °C",bed:"Pre-reformer minimum · °C",
    slip:"CH₄ slip · %vol",flue:"Flue gas · °C",o2:"Analyzer O₂ · %vol",fuelNap:"FI-6301 · kg/h",fuelNg:"FIC-6311 · Nm³/h",
    load:"HGU load",point:"Peep-hole TST · °C",actualPattern:"C · observed pattern · °C"};
  function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
  function f(n,d){return num(n)?n.toLocaleString("en-IN",{maximumFractionDigits:d==null?2:d}):"—";}
  function cash(v){return num(v)?(v>0?"+":v<0?"−":"")+"₹"+f(Math.abs(v)):"—";}
  function stamp(dt){return esc(String(dt || "").replace("T"," ").slice(0,16));}
  function ist(t){return num(t)?new Date(t+19800000).toISOString().slice(0,16).replace("T"," "):"—";}
  function point(i){return ["AB bottom","AB top","CD bottom","CD top"][Math.floor(i/15)]+" · PH "+(i%15+1);}
  function card(label,v,note){return '<div><span>'+label+'</span><strong>'+v+'</strong><small>'+note+'</small></div>';}
  function grid(html){return '<div class="hgu-grid">'+html+'</div>';}
  function table(labels,rows){
    return '<div class="hgu-scroll"><table><thead><tr>'+labels.map(function(k){return "<th>"+k+"</th>";}).join("")+
      "</tr></thead><tbody>"+rows.map(function(row){return "<tr>"+row.map(function(t){return "<td>"+t+"</td>";}).join("")+"</tr>";}).join("")+"</tbody></table></div>";
  }
  function survey(e){
    if(!e) return {};
    var p=cuboidAiBuildProfileFromEntry(e),x=H.profile(p);x.weights=H.weights(p);return x;
  }
  function data(){
    var db=JSON.parse(localStorage.getItem("auraLedgerV2") || "null") || {rows:{}};
    var list=(typeof cuboidGetSortedTempEntries==="function"?cuboidGetSortedTempEntries():[]).slice().filter(function(e){
      return e && H.time(e.dt)>=H.start && H.time(e.dt)<=Date.now();
    }).sort(function(a,b){return H.time(a.dt)-H.time(b.dt);});
    var lr=window.__auraLastRun || {},dt=window.__auraSurveyDt || (list.length && list[list.length-1].dt);
    var i=-1;list.forEach(function(e,j){if(e.dt===dt)i=j;});
    var cur=list[i],next=list[i+1],preview=lr.dt===dt && lr.whatIf;
    var row=(preview?lr.v2:db.rows[dt]) || {},x=survey(cur);
    var y=next && H.time(next.dt)-x.at===H.step ? survey(next) : {};
    return {db:db,surveys:list,curEntry:cur,x:x,y:y,dt:dt,row:row,preview:preview,legacy:!row.input};
  }
  function banner(d){
    var r=d.row, s=H.stats(d.x.t,r.limit || 970);
    var flags=(r.reasons || []).slice();
    if(d.legacy) flags.push(r.model?"Historical calculation · issue time unverified":"Awaiting first calculation");
    if(s.hot) flags.unshift("TST limit reached"); else if(s.watch) flags.unshift("Repeat high readings");
    if(d.x.at+H.step<Date.now()) flags.push("Historical survey");
    if(r.input && !H.sameSurvey(r,d.x)) flags.push("Survey edited since calculation");
    return '<div class="hgu-status'+(s.hot?' hgu-hot':'')+'"><b>Information only · '+(d.preview?"What-if":r.prospective?"Shadow forecast":"Shift record")+
      ' · '+stamp(d.dt)+' IST</b><div>'+esc(flags.join(" · ") || "Prospective validation pending")+
      '</div><small>No work order issued. Follow site procedures. Model '+esc(r.model || "pending")+'</small></div>';
  }
  function overview(d,simple){
    var r=d.row,x=d.x,y=d.y,now=H.stats(x.t,r.limit || 970), plan=r.predicted || {}, forecast=r.forecast || {}, a=forecast.a || {};
    var report=book(d), shift=report.byDate[d.dt];
    var ref=forecast.base && forecast.base.peak;
    if(shift && shift.conflict) plan={};
    if(d.legacy && num(x.peak)){
      ref=H.median(d.surveys.filter(function(e){var diff=x.at-H.time(e.dt);return diff>=0 && diff<=2*H.step && diff%H.step===0;}).map(function(e){return survey(e).peak;}));
    }
    var moves=r.askMoves || [], hits=H.match(moves,y.map), cuts=moves.filter(function(m){return m.cat==="cut";}).length;
    var out=grid(card("Measured peak",f(now.peak)+" °C",now.n+" of 60 locations")+
      card("Next shift · median",f(ref)+" °C","Last three scheduled slots")+
      card("Scenario · B",shift && shift.conflict && !d.preview?"Excluded":f(r.peak1)+" °C",shift && shift.conflict && !d.preview?esc(shift.note):d.legacy?"Legacy estimate":"Conditional on complete pattern")+
      card("Next survey · Y",f(y.peak)+" °C",y.dt?stamp(y.dt):"Awaiting exact 8 h pair"));
    out+=grid(card("AB peak · °C",f(now.ab)+" → "+f(plan.ab),"Measured → scenario")+
      card("CD peak · °C",f(now.cd)+" → "+f(plan.cd),"Measured → scenario")+
      card("At or above "+f(r.limit || 970)+" °C",now.hot+" → "+f(plan.hot),now.watch+" at or above 950 °C")+
      card("Tube life · non-cash",f(now.life,3)+" → "+f(plan.life,3),"h life / op. h"));
    if(num(a.peak)) out+='<p>Shadow forecast A · '+f(a.peak)+' °C · '+(num(forecast.width)?'90% interval '+f(a.peak-forecast.width)+' to '+f(a.peak+forecast.width)+' °C':'Insufficient interval history')+'</p>';
    var high=[];
    x.t.forEach(function(t,i){if(t>=950) high.push([point(i),f(t),t>=970?"Limit":"Watch",f(H.rate(t),3),f((y.t || [])[i])]);});
    if(high.length) out+='<h4>Readings for repeat check</h4>'+table(["Location","Raw °C","Status","h life / op. h","Next °C"],high);
    out=headline(report)+forecastPanel(shift,y)+out;
    if(shift && !d.preview){
      out+=grid(card("Shift scenario · net",cash(shift.net),esc(shift.note))+
        card("Running net",cash(shift.running),"Modelled through selected shift")+
        card("Potential life Δ",num(shift.life)?f(shift.life)+" h":"—","Peak equivalent · non-cash")+
        card("Fuel variance",cash(shift.delta),f(shift.matches)+" prior matches · independent"));
    }
    if(simple) return out;
    var o=r.o2 || {}, sc=r.sc || {}, fuel=r.fuel || {};
    if(r.parts && !d.legacy && r.cashEligible) out+='<p>Conditional cash per operating hour · Feed '+cash(r.parts.feed)+' · Fuel '+cash(r.parts.fuel)+' · Air '+cash(r.parts.air)+' · Total '+cash(r.rsCash)+(r.cashEligible?'':' · Excluded from opportunity')+'</p>';
    if(!d.legacy && r.scenario){
      out+='<h4>Furnace checks</h4>'+table(["Variable","Survey","Scenario","Basis"],[
        ["O₂ · %vol",f(o.from),f(o.to),o.lowO2?"O2-LOW · Add-Air · verify":o.untrusted?"Unverified":esc(o.source)],
        ["Air · FI-2301 · Nm³/h",f(o.airNow),f(o.airTo),o.airDelta<0?"Trim "+f(o.airDelta):o.airDelta>0?"Add-Air +"+f(o.airDelta):o.untrusted?"Unavailable":"Unchanged"],
        [esc(fuel.tag)+" · "+esc(fuel.unit),f(fuel.from),f(fuel.to),"Common header"],
        ["Steam / carbon",f(sc.val),"—",sc.low?"SC-LOW":"Minimum 2.8"],
        ["Off-gas tip pressure",f(r.input.tags.tipOg && r.input.tags.tipOg.cur),f(r.tip),"Maximum 1.0"],
        ["Peak screening margin · °C","—",f(forecast.margin),"Larger of 90% half-width and twice RMS error of A"],
        ["TST exceedance risk","—",num(forecast.risk)?f(100*forecast.risk,1)+"%":"—","A · "+f(forecast.n)+" previous residuals"]
      ]);
    }
    out+='<h4>Burner pattern · '+moves.length+' positions</h4><p>'+(d.legacy?"Legacy export may omit fuel swaps.":cuts+" cuts · "+(moves.length-cuts)+" takes. ")+
      (num(hits)?hits+" exact matches in the next map. ":"")+"A matching position alone cannot establish execution.</p>";
    if(moves.length) out+='<details><summary>Inspect the recorded scenario</summary>'+table(["Position","State","Opening","Change"],moves.map(function(m){
      return [esc(m.w)+" R"+f(m.r)+" B"+f(m.b),esc(m.s0)+" → "+esc(m.s),f(m.o0)+" → "+f(m.open),esc(m.cat || "Legacy")];
    }))+"</details>";
    if(d.preview) out+='<button type="button" data-hgu-original>Return to saved shift</button>';
    return out;
  }
  function details(d,section){
    var r=d.row, x=d.x,y=d.y,k=r.input && r.input.tags || {},a=r.forecast && r.forecast.a || {},b=r.cot || {};
    var f1=r.fuel || {}, col={peak:r.peak1,ab:b.a1,cd:b.c1,bed:r.bed1,flue:r.flue1,slip:r.slip1};
    if(f1.tag) col[f1.tag==="FI-6301"?"fuelNap":"fuelNg"]=f1.to;
    var shift=book(d).byDate[d.dt],ft=shift && shift.referenceForecast || r.forecast || {};
    a=ft.a || {};
    if(shift && shift.conflict && !d.preview) col={};
    var out=forecastPanel(shift,y)+'<p>'+(shift && shift.saved?"Saved reference. ":"Reconstructed reference. ")+'A is the next-shift reference. B models the scenario. C uses the subsequent recorded pattern, COT and load retrospectively. Y is the observed next survey.</p>'+
      table(["Variable","Survey","A","B","Y"],H.fields.map(function(key){return [labels[key],f(x[key]),f(a[key]),f(col[key]),f(y[key])];}));
    var ct=y.dt && ft.t && H.response(ft,shift && shift.saved?r.input.survey:x,y);
    out+='<details><summary>All 60 peep holes · °C</summary>'+table(["Location","Raw","Corrected","A","B","C","Y"],x.t.map(function(t,i){
      return [point(i),f(t),f(x.audit && x.audit.corrected && x.audit.corrected[i]),f((ft.t || [])[i]),f((r.scenario || [])[i]),f(ct && ct[i]),f((y.t || [])[i])];
    }))+"</details>";
    if(section==="heat" || section==="quality"){
      out=section==="quality"?'<h4>Data quality</h4>'+table(["Survey","TST readings","Burner positions","Next survey"],[[stamp(d.dt),x.t.filter(num).length+"/60",H.validMap(x.map)?"360":"Incomplete",y.dt?stamp(y.dt):"No exact pair"]]):"";
      if(!r.input)return out+"<p>This legacy shift has no saved "+(section==="heat"?"heat balance":"source timestamps")+". Use Historical review for imported readings.</p>";
    }
    if(r.input){
      var heat=r.input.heat || {}, kin=r.kinetics || {};
      var calc=r.input.bedFit || {};
      out+='<h4>Energy and reaction model</h4>'+table(["Quantity","Value","Basis"],[
        ["Fired duty · Gcal/h",r.dcs?f(heat.totalHeat):"—","Measured fuels × NCV"],
        ["Thermal efficiency · economics","88%","Fixed"],
        ["Estimated overall efficiency",r.dcs?f(heat.overallEff)+"%":"—","Heat balance"],
        ["CH₄ equilibrium · %vol",f(kin.ch4Eq),"Measured S/C required"],
        ["Approach temperature · °C",f(kin.dTeq),"Pressure assumed"],
        ["Bed response · °C/°C",f(calc.bedPerFlue,3),f(calc.n)+" earlier pairs"]
      ]);
      if(section==="heat")return out;
      out+='<details '+(section==="quality"?"open":"")+'><summary>DCS source times · IST</summary>'+table(["Tag","Value","Unit","Measured / bin start","Source","Samples"],
        Object.keys(k).filter(function(key){return k[key];}).map(function(key){
          var v=k[key];return [esc(key),f(v.cur),esc(v.unit || "—")+(v.sourceUnit && v.sourceUnit!==v.unit?" · source "+esc(v.sourceUnit):""),ist(v.at),esc(v.source || v.mode),f(v.n)];
        }))+'<p>Completed hours provide context only. Pressure assumption 22 kg/cm²g. FIC-3009 uses Nm³/h. Confirm the gas analyses before use.</p></details>';
      out+='<p>Fingerprint '+esc(r.fingerprint)+' · Calculated '+ist(r.calculatedAt)+' IST · '+f(ft.trainCount)+' pooled response observations</p>';
    }
    return out;
  }
  function scoreRows(d){
    var xs=d.surveys.map(survey), pred=H.forecast(xs,970);
    return xs.map(function(x,i){
      var row=d.db.rows[x.dt];
      return {x:x,row:row,f:row && H.sameSurvey(row,x) && row.forecast || pred[i]};
    });
  }
  function health(d){
    var rows=scoreRows(d), s=H.score(rows,970,0,false), now=Date.now(), live=H.score(rows,970,now-28*H.day,true);
    var monitor=JSON.parse(localStorage.getItem("auraMonitorV178") || "null") || {};
    var cohort=H.trial(rows,monitor.start,now), m=s.metrics.peak || {}, lm=live.metrics.peak || {},weeks=[];
    var pass=cohort.pass && monitor.model===H.model && now-monitor.checked<2*3600000;
    cohort.weeks.forEach(function(week){
      var q=week.score,p=q.metrics.peak || {};
      weeks.push([ist(week.end),week.timely+"/21",week.due,q.healthy,p.n || 0,f(p.mae),f(p.baseline),q.miss,q.unassessed,q.events]);
    });
    var watch=monitor.watch || {};
    var status=grid(card("Server check · IST",ist(monitor.checked),!monitor.checked || now-monitor.checked>2*3600000?"Check overdue":"Last completed run")+
      card("Latest survey · IST",stamp(monitor.latest),monitor.frozen?"Saved":"Awaiting record")+
      card("Trial starts · IST",ist(cohort.start),"06, 14 and 22 IST · 84 shifts")+
      card("Final outcome due · IST",ist(cohort.end),cohort.complete?"Window elapsed":num(cohort.timely)?cohort.timely+" on time · "+cohort.due+" windows closed":"Waiting for server"));
    status+='<details><summary>Instrument sync times</summary>'+table(["DCS tag","Unit","Last sync · IST","Age at check"],Object.keys(watch).sort().map(function(k){
      var v=watch[k],age=num(v.at)?(monitor.checked-v.at)/60000:null;
      return [esc(k.toUpperCase()),k==="fic3009" && H.fic3009Unit("GJA.2041fic3009.pv",v.unit)?"Nm³/h · source "+esc(v.sourceUnit || v.unit):esc(v.unit),ist(v.at),num(age)?f(age,0)+" min"+(age>20?" · stale":""):"Missing"];
    }))+'<p>Sync times are diagnostic. Forecasts require measured history in the preceding 20 minutes.</p></details>';
    var month=H.score(rows,970,now-30*H.day,true);
    var enough=[s,live,month].every(function(result){
      return ["ab","cd","slip","fuelNap","fuelNg","o2"].every(function(k){
        var v=result.metrics[k];return v && v.n>=20 && v.mae<v.last;
      });
    });
    var uptake=s.asks ? f(100*s.matches/s.asks,1)+"%" : "unavailable";
    return performanceHealth(book(d)) + '<h4>Original trial reference</h4>'+status+grid(card("Walk-forward MAE",f(m.mae)+" °C",f(m.n)+" paired shifts")+
      card("Pass mark",f(m.baseline*0.9)+" °C","10% below rolling median")+
      card("90% interval coverage",num(s.coverage)?f(s.coverage*100,1)+"%":"—",s.bands+" pairs · mean width "+f(s.width)+" °C")+
      card("Live · four weeks",f(lm.mae)+" °C",live.healthy+"/84 healthy shifts"))+
      '<p>Historical forecasts without frozen inputs are reconstructed for scoring only. Unobserved outcomes are excluded. Skill gate '+(s.skill && live.skill && month.skill && enough && pass?"ready for engineering review":"closed")+
      '. No automatic promotion. Last 30 days · '+f(month.metrics.peak && month.metrics.peak.mae)+' °C MAE.</p>'+table(["Variable","Pairs","MAE","Median 3","Last value","Bias"],Object.keys(s.metrics).map(function(key){
        var o=s.metrics[key];return [labels[key],o.n,f(o.mae),f(o.baseline),f(o.last),f(o.bias)];
      }))+'<h4>Prospective evidence</h4>'+table(["Week ending · IST","On time","Due","Healthy","Pairs","Peak MAE","Median 3","Missed","No interval","Events"],weeks)+
      '<p>'+s.miss+' missed and '+s.unassessed+' without intervals out of '+s.events+' paired events at or above 970 °C. Brier score '+f(s.brier,3)+
      '. Pattern matches '+s.matches+' of '+s.asks+' ('+uptake+'). All listed positions matched in '+s.full+
      ' pairs, with '+s.fullHot+' subsequent peaks at or above 970 °C. Legacy lists can omit swaps. A match cannot prove execution or causation.</p>';
  }
  // Cache only the analytical read model. Saved decisions are never reconstructed
  // or written here. Invalidate on survey edits, price changes and shift close.
  var cachedKey="", cachedBook=null;
  function book(d){
    var price={}, gas, prices={}, now=Date.now();
    try{
      prices=JSON.parse(localStorage.getItem("auraPricesV1") || "{}") || {};
      gas=H.balance.gas(window.getReformerDashSyncSettings().composition.ng);
    }catch(ignore){}
    price.nap=H.read(prices.nap);price.ng=H.read(prices.ng);price.density=gas && gas.density;
    var sig=JSON.stringify([H.history.slot(now),d.db.model,d.db.revision,d.surveys,price,d.db.rows]);
    if(cachedBook && sig===cachedKey) return cachedBook;
    var xs=d.surveys.map(function(e){
      var x=H.profile(cuboidAiBuildProfileFromEntry(e));
      if(!getEntryBurnerSnapshot(e) || !getEntryBurnerOpeningSnapshot(e)) x.map=null;
      return x;
    });
    cachedBook=H.performance.build(xs,d.db.rows,price,now);cachedKey=sig;
    return cachedBook;
  }
  function amount(t,k){return t.scenarios?cash(t[k]):"—";}
  function hours(t){return t.lifeN?f(t.life,1)+" h":"—";}
  function mae(t){return t.pairs?t.error/t.pairs:null;}
  function headline(b){
    var t=b.total,last=b.rows[b.rows.length-1],a=last && last.forecast;
    if(!last) return "";
    var stale=last.at+H.step<=Date.now();
    return '<div class="hgu-summary"><div class="hgu-period"><b>Since 5 Sep 2026</b> · Through '+ist(last.at)+' IST · '+t.surveys+' surveys · '+t.missing+' missing slots</div>'+
      grid(card("Modelled net · unverified",amount(t,"net"),t.scenarios+" scenarios · includes legacy holds")+
        card("Potential life preserved",hours(t),"Peak equivalent · non-cash")+
        card(stale?"Historical forecast":"Next shift · information only",a?f(a.peak)+" °C":"—",a?ist(a.target)+" IST"+(last.prospective?" · frozen":" · replay"):"Awaiting TST")+
        card("Peak error · MAE",num(mae(t))?f(mae(t))+" °C":"—",t.pairs+" pairs · target "+(t.pairs?f(0.9*t.baseError/t.pairs)+" °C":"pending")))+
      '<small>'+t.blocked+' scenarios have recorded warnings or an instrument anomaly. These figures do not establish achieved savings.'+(stale?' Latest survey is historical. No current shift forecast.':'')+'</small></div>';
  }
  function dashboard(){
    if(!window.__sharedKvReady || typeof cuboidAiBuildProfileFromEntry!=="function") return "";
    var d=data();return d.curEntry?headline(book(d)):"";
  }
  function forecastPanel(s,y){
    var a=s && s.forecast;
    if(!a) return '<p>Forecast unavailable for this shift. Check the TST survey and duplicate times.</p>';
    var interval=num(a.width)?f(a.peak-a.width)+" – "+f(a.peak+a.width)+" °C":"Insufficient history";
    var status=num(a.width)?a.peak+a.width>=970?"Upper bound reaches limit":"Upper bound below limit":"Limit risk unassessed";
    return '<h4>Adaptive TST forecast · '+ist(a.target)+' IST</h4>'+
      grid(card("Predicted peak",f(a.peak)+" °C",s.prospective?"Frozen on time":s.frozen?"Recorded after the fact":"Historical reconstruction")+
        card("90% interval",interval,a.n+" previous errors")+
        card("Measured peak",num(y.peak)?f(y.peak)+" °C":"—",num(y.peak)?"Absolute error "+f(Math.abs(y.peak-a.peak))+" °C":"No paired survey")+
        card("970 °C screening",num(y.peak) && y.peak>=970 && num(a.width) && a.peak+a.width<970?"Missed":num(a.width)?"Estimate":"Unknown",status))+
      '<p>Information only. Recorded TST alarms use raw readings. This forecast cannot clear a safety hold.</p>';
  }
  function performanceHealth(b){
    var t=b.total;
    return '<h4>Adaptive forecast · from 5 Sep 2026</h4>'+
      grid(card("Peak MAE",f(mae(t))+" °C",t.pairs+" adjacent pairs · "+t.frozen+" frozen on time")+
        card("Median of three",t.pairs?f(t.baseError/t.pairs)+" °C":"—","Target "+(t.pairs?f(0.9*t.baseError/t.pairs)+" °C":"pending"))+
        card("90% interval coverage",t.bands?f(100*t.covered/t.bands,1)+"%":"—",t.bands+" intervals · "+t.alerts+" flagged")+
        card("Limit misses",t.miss+" of "+t.events,t.unassessed+" more without intervals"))+
      '<p>Only preceding observations enter each replay. A rolling estimate combines the raw maximum with the five hottest readings. The estimate restarts after a long gap or regime change. The independent four-week trial continues with its original reference model.</p>';
  }
  function performanceEvidence(d,b){
    var inputs={},months={},total=0,proven=0,n=0,ok=0;
    if(loaded && !truncated) evidence.forEach(function(e){
      var row=d.db.rows[e.dt],s=b.byDate[e.dt];
      if(e.kind==="measurement" && e.info.dt===e.dt && row && e.info.reference===row.fingerprint &&
        s && s.closed && H.healthy(row,s.x) && H.performance.receipt(row,s.x)) inputs[e.dt]=e.info;
    });
    var records=Object.keys(inputs).map(function(k){return inputs[k];});
    Object.keys(b.months).forEach(function(m){
      var result=H.cash(records,m);
      months[m]=result;
      if(num(result.estimate)){total+=result.estimate;n++;}
      if(result.verified){proven+=result.estimate;ok++;}
    });
    return {months:months,estimate:n?total:null,verified:ok===n && n?proven:null,count:n};
  }
  function breakdown(b,groups,title,money){
    return table([title,"Surveys","Scenarios","Feed","Fuel","Air","Modelled net","Life Δ · h","Fuel variance","Pairs","MAE °C"].concat(money?["H₂ estimate","Verified"]:[]),
      Object.keys(groups).sort().reverse().map(function(k){
        var t=groups[k],m=money && money.months[k];
        return [esc(k),t.surveys+"/"+t.slots,t.scenarios,amount(t,"feed"),amount(t,"fuel"),amount(t,"air"),amount(t,"net"),
          t.lifeN?f(t.life):"—",t.matched?cash(t.delta):"—",t.pairs,f(mae(t))].concat(money?[cash(m.estimate),m.verified?cash(m.estimate):"Unproven"]:[]);
      }));
  }
  function ledger(d){
    var b=book(d),t=b.total,price=b.price || {},ev=performanceEvidence(d,b),month=d.dt.slice(0,7),m=ev.months[month] || {};
    var out=headline(b)+'<h4>Cash and integrity · cumulative</h4>'+
      grid(card("Feed",amount(t,"feed"),"Modelled")+
        card("Fuel",amount(t,"fuel"),"Modelled")+
        card("Air",amount(t,"air"),"Modelled")+
        card("Eligible opportunity",t.eligible?cash(t.opportunity):"—",t.eligible+" qualified shadow shifts"))+
      grid(card("Fuel cost variance",t.matched?cash(t.delta):"—",t.matched+" matched shifts · diagnostic")+
        card("Estimated achieved",cash(ev.estimate),ev.count+" months with reviewed H₂ comparisons")+
        card("Verified savings",num(ev.verified)?cash(ev.verified):"Unproven","Requires positive 90% lower bound for each estimated month")+
        card("Life consumed",t.usedN?f(t.used,1)+" h":"—",t.usedN+" complete peak surveys · non-cash"))+
      '<p>+ saved · − cost. Only feed, fuel and air form the modelled net. Fuel variance and measured estimates are separate comparisons. Tube life never enters cash.</p>'+
      '<details><summary>Calculation basis and exclusions</summary><p>Original saved net '+cash(t.archived?t.archive:null)+' across '+t.archived+' closed shifts with TST. The reconciled series excludes '+t.conflicts+' conflicts, incomplete surveys and unavailable scenarios. '+t.partial+' partial TST surveys. Legacy plans are unverified and can include safety holds. No permission to act is implied.</p>'+
      '<p>Each closed shift represents eight operating hours. A measured peak is treated as representative for that shift. Life saved is 8 × (measured rate − scenario rate) in hours of design life at the hottest location, using the API 530 basis of 970 °C for 100,000 h and C = 20. This historical comparison does not change installed tube age.</p>'+
      '<p>Paid fuel variance compares cost per kg feed with the median of at least five earlier naphtha shifts within 30 days and the same operating regime. Matches require feed within 5%, both COTs within 5 °C, PSA 1 within 10% and PSA 2 within 20%. Current rates per tonne are '+cash(price.nap)+' for naphtha and '+cash(price.ng)+' for NG at '+f(price.density,4)+' kg/Nm³. No H₂ or advisor attribution is inferred.</p>'+
      '<p>'+esc(month)+' · '+esc(evidenceStatus || "Waiting for evidence")+' · '+(m.baselines || 0)+'/30 prior baseline shifts · '+(m.confirmed || 0)+'/20 confirmed shifts. Reviewed H₂ comparison interval '+(num(m.low)?cash(m.low)+" to "+cash(m.high):"unavailable")+'.</p></details>'+
      '<h4>Monthly results · IST</h4>'+breakdown(b,b.months,"Month",ev)+
      '<details><summary>Daily results · IST</summary>'+breakdown(b,b.days,"Date")+'</details>'+
      '<h4>Every shift · IST</h4><button type="button" data-hgu-download>Download cumulative CSV</button>'+
      '<p>Peak forecast and error refer to this shift. Burner matches compare the preceding request with the observed map. '+t.hits+' of '+t.asks+' requested positions matched, with '+t.followed+' complete matches. Matching alone cannot demonstrate execution.</p>';
    return out+table(["Shift","Review","Pred. °C","Actual °C","Error °C","Plan °C","Matched","Feed","Fuel","Air","Net","Running net","Life Δ · h","Running life Δ · h","Fuel variance"],
      b.rows.slice().reverse().map(function(s){
        return [s.x?'<button type="button" data-hgu-shift="'+esc(s.dt)+'">'+ist(s.at)+'</button>':ist(s.at),esc(s.note),
          f(s.from),s.x?f(s.x.peak):"—",f(s.error),f(s.scenario),num(s.hits)?s.hits+"/"+s.asks:"—",
          cash(s.feed),cash(s.fuel),cash(s.air),cash(s.net),cash(s.running),f(s.life),f(s.cumulativeLife),cash(s.delta)];
      }));
  }
  function exportPerformance(rows){
    var b=book(data()), lines=[["Shift IST","Review","TST count","Predicted peak C","Actual peak C","Absolute error C","Upper C","Forecast receipt on time",
      "Next peak forecast C","Scenario C","Matched positions","Requested positions","Archived INR","Model feed INR","Model fuel INR","Model air INR","Model net INR","Running model net INR",
      "Life rate h life / op. h","Peak life used h","Model life saved h","Running model life saved h","Fuel comparator count","Fuel variance INR","Eligible opportunity INR"]];
    var running=null,life=null;
    (rows || b.rows).forEach(function(s){
      if(num(s.net)) running=(running||0)+s.net;
      if(num(s.life)) life=(life||0)+s.life;
      lines.push([ist(s.at),s.note,s.n,s.from,s.x && s.x.peak,s.error,s.upper,s.timed,s.forecast && s.forecast.peak,s.scenario,s.hits,s.asks,s.archive,s.feed,s.fuel,s.air,s.net,running,
        s.x && H.rate(s.x.peak),s.used,s.life,life,s.matches,s.delta,s.eligible?s.net:null]);
    });
    download(lines,rows?"HGU3-performance-"+rows[0].key.slice(0,10)+"-to-"+rows[rows.length-1].key.slice(0,10)+".csv":"HGU3-performance-since-2026-09-05.csv");
  }
  function review(d){
    var items=evidence.filter(function(e){return e.dt===d.dt;});
    var out='<h4>Shift evidence</h4><p>'+esc(evidenceStatus)+'</p>';
    if(items.length) out+=table(["Recorded · IST","Type","Notes"],items.map(function(e){return [ist(H.time(e.at)),esc(e.kind),esc(e.info.note)];}));
    out+='<form id="hgu-evidence"><label>Outcome <select name="kind"><option value="observed">Observed change</option><option value="held">Held</option><option value="partial">Partial</option><option value="confirmed">Confirmed action</option></select></label> '+
      '<label>Reason / source <input required maxlength="240" name="note"></label> <button>Record evidence</button></form>';
    if(window.hguAdminUnlocked && window.hguAdminUnlocked()) out+='<h4>Reviewed measurements · Admin</h4>'+
      '<form id="hgu-measure"><label>Equivalent H₂ · Nm³/h <input name="h2" type="number" min="1" step="any" required></label> '+
      '<label>Feed + fuel cost · ₹/h <input name="cost" type="number" min="0.01" step="any" required></label> '+
      '<label>Basis <select name="sample"><option value="baseline">Comparable baseline</option><option value="confirmed">Confirmed implementation</option></select></label> '+
      '<label>Review reference <input name="note" required maxlength="240"></label> <button>Record reviewed shift</button></form>';
    return out;
  }
  var streams=[
    ["feed","Process feed"],["steam","Process steam"],["product","Product gas"],["water","Water out incl. vapour"],
    ["psa1","PSA-1 off-gas"],["psa2","PSA-2 off-gas"],["ng","NG fuel"],["nap","Naphtha fuel"],
    ["radiant","Radiant duty"],["recovered","Net convection recovery"],["stack","Stack loss"],["loss","Other losses"]
  ];
  function balanceRows(d){
    var p=d.row.input || {}, tags=p.tags || {}, heat=p.heat || {}, comp=heat.composition || {}, guessed={};
    function v(k){var r=tags[k];return r && r.mode==="settled" && num(r.cur)?r.cur:null;}
    guessed.feed=v("feed");guessed.steam=v("procSteam");
    guessed.nap=num(v("fuelNap"))?Math.max(0,v("fuelNap")-500):null;
    var draft=streams.map(function(s,i){
      var k=s[0],b=H.balance.gas(comp[k]),q=guessed[k],nc=k==="nap"?heat.naphthaNCV:null;
      if(b){
        var raw=v({ng:"fuelNg",psa1:"psa1",psa2:"offgas"}[k]);
        if(num(raw) && (k!=="psa2" || H.fic3009Unit("GJA.2041fic3009.pv",tags.offgas.unit))) q=raw*b.density;
        if(num(heat[k+"NCV"])) nc=heat[k+"NCV"]/b.density;
      }
      return {id:k,label:s[1],rate:q,ncv:nc,fraction:b?b.fraction:[],duty:i>=8};
    });
    return draft;
  }
  function streamLine(x){
    var k=x.id,assay=["feed","product","psa1","psa2"].indexOf(k)>=0 || /^extra/.test(k);
    function input(field,n){
      return '<input aria-label="'+esc(x.label+" "+field)+'" type="number" min="0" step="any" name="'+k+'_'+field+'" value="'+(num(n)?H.round(n):"")+'">';
    }
    var label=esc(x.label);
    if(k==="psa2") label+='<br><select name="psa2_dir" aria-label="PSA-2 boundary"><option value="">Confirm boundary</option><option value="0">External fuel</option><option value="-1">Process outlet</option></select>';
    if(/^extra/.test(k)) label='<input required maxlength="36" placeholder="Stream name" name="'+k+'_label"> <select name="'+k+'_dir"><option value="1">In</option><option value="-1">Out</option></select> <button type="button" data-drop>Remove</button>';
    return [label,x.duty?"Gcal/h":"kg/h",input("rate",x.rate),input("sd",x.sd)].concat(H.balance.elements.map(function(a,i){
      return assay?input(a,num(x.fraction[i])?x.fraction[i]*100:null):"—";
    }),[["psa1","psa2","ng","nap"].indexOf(k)>=0?input("ncv",x.ncv):"—"]);
  }
  function reportBalance(r){
    if(!r || !Array.isArray(r.issues)) return "";
    var out='<p><b>'+(r.ok?"Within declared uncertainty":"Review required")+'</b> '+esc(r.issues.join(" · "))+'</p>';
    if(!Array.isArray(r.residual) || !Array.isArray(r.fit)) return out;
    return out+'<p>χ² '+f(r.cost,3)+' · 95% threshold '+f(r.limit,3)+' · '+f(r.rank)+' independent constraints. Positive gap means excess input.</p>'+
      table(["Boundary","Measured in","Measured out","Raw gap","Fitted gap"],r.residual.map(function(x){
        return [esc(x.label)+(x.label==="Heat"?" · Gcal/h":" · kg/h"),f(x.input,3),f(x.output,3),f(x.gap,3),f(x.after,5)];
      }))+'<details><summary>Instrument adjustments for review only</summary>'+table(["Stream","Measured","Reconciled","Shift in σ"],r.fit.map(function(x){
        return [esc(x.id),f(x.raw,4),f(x.rate,4),f(x.z,3)];
      }))+'</details>';
  }
  function balance(d){
    var records=evidence.filter(function(e){return e.dt===d.dt && e.kind==="balance";});
    var html='<h4>Process mass and furnace heat balance</h4><p>Use one steady interval ending at the survey. Include all process inputs and outlets through PSA. Steam and net water use H₂O. Enter elemental mass percentages for the other process streams. The remainder is tracked as other mass. Include PSA-2 as a process outlet only if it comes from this boundary.</p>'+
      '<p>Fuel heat uses NCV in kcal/kg. Supply independent duties and losses, excluding internal air preheat. σ is the standard uncertainty in the rate unit. A confirmed absent stream needs zero for both. Missing inputs stay blank.</p>';
    if(records.length) html+='<h4>Last reviewed balance</h4>'+reportBalance(records[records.length-1].info.result);
    if(d.preview) return html+'<p>Return to the saved shift to review measurements.</p>';
    html+='<p>Check prefilled measurements against the source. Gas conversion requires an assay totalling 100% and a 0 °C normal-volume basis. Raw measurements and stored forecasts stay unchanged.</p>';
    return html+'<form id="hgu-balance" data-shift="'+esc(d.dt)+'">'+
      table(["Stream","Unit","Rate","σ","C wt%","H wt%","O wt%","N wt%","NCV"],balanceRows(d).map(streamLine))+
      '<p><button type="button" data-extra>Add process stream</button> <button type="submit">Reconcile</button></p>'+
      '<section aria-live="polite"></section>'+
      (window.hguAdminUnlocked && window.hguAdminUnlocked()?'<p><label>Lab and meter reference <input maxlength="240" name="source"></label> <label><input type="checkbox" name="reviewed"> Same interval, complete streams and assays confirmed</label> <button type="submit" name="archive">Save review</button></p>':"")+'</form>';
  }
  function balanceSubmit(form,save){
    var d=data(),fields=form.elements,el=form.querySelector("section");
    if(d.dt!==form.getAttribute("data-shift") || d.preview) return;
    function get(k){return fields[k]?H.read(fields[k].value):null;}
    var items=Array.prototype.map.call(form.querySelectorAll('input[name$="_rate"]'),function(inp){
      var k=inp.name.split("_")[0];
      return {id:k,label:fields[k+"_label"]?fields[k+"_label"].value:k,rate:get(k+"_rate"),sd:get(k+"_sd"),dir:get(k+"_dir"),
        fraction:H.balance.elements.map(function(a){var v=get(k+"_"+a);return num(v)?v/100:null;}),ncv:get(k+"_ncv")};
    });
    var r=H.balance.solve(items);el.innerHTML=reportBalance(r);
    if(!save || !r.fit || !window.hguAdminUnlocked || !window.hguAdminUnlocked()) return;
    if(!fields.source || !fields.source.value.trim() || !fields.reviewed.checked) return window.alert("Confirm the interval and enter the evidence reference.");
    var info={note:fields.source.value.trim(),reference:d.row.fingerprint || d.row.model,items:items,result:r,
      by:typeof getLoggedInEmpId==="function"?getLoggedInEmpId():""};
    fields.archive.disabled=true;
    H.store.event(d.dt,"balance",info).then(function(){form.setAttribute("data-saved","1");el.innerHTML+="<p>Review saved</p>";refresh();}).catch(function(){fields.archive.disabled=false;window.alert("Review was not saved.");});
  }
  var extraId=0;
  document.addEventListener("click",function(e){
    var el=e.target, form=el.closest && el.closest("#hgu-balance");
    if(!form) return;
    if(el.hasAttribute("data-drop")) el.closest("tr").remove();
    if(el.hasAttribute("data-extra")){
      var row=form.querySelector("tbody").insertRow();
      streamLine({id:"extra"+(++extraId),label:"Other",fraction:[]}).forEach(function(cell){row.insertCell().innerHTML=cell;});
    }
  });
  document.addEventListener("input",function(e){
    var form=e.target.closest && e.target.closest("#hgu-balance");
    if(form && e.target.name!=="source" && e.target.name!=="reviewed"){
      form.querySelector("section").innerHTML="";
      if(form.elements.reviewed) form.elements.reviewed.checked=false;
    }
  });
  // Kept separate from the live view, editable evidence and Admin revision paths.
  var archive=null, reading=false, loadError=false, picked=null, filter="all";
  function rawTime(t){return num(t)?new Date(t+19800000).toISOString().slice(0,19).replace("T"," "):"—";}
  function assessment(s){
    if(s.duplicate) return "Duplicate surveys";
    if(!s.x) return "No survey";
    if(!s.tst.n) return "No TST";
    if(s.event) return s.event;
    if(!num(s.pred)) return "No prior TST";
    return s.tst.watch?"Watch":"Below watch";
  }
  function importDetail(s){
    var t=s.tst, a=s.x, sc=num(s.sc)?(s.sc<2.8?"Below 2.8 · verify basis":"At or above 2.8"):"Missing feed or steam";
    var warning=t.hot?"TST limit reached":t.watch?"TST watch":t.n?"Recorded values below watch":"No TST";
    var out='<div class="hgu-status'+(t.hot?' hgu-hot':'')+'"><b>'+ist(s.at)+' – '+ist(s.at+H.step)+' IST · '+warning+'</b>'+
      '<div>'+assessment(s)+' · '+(a?"Survey stamp "+rawTime(a.at):"Check survey records")+' · '+(s.burners?"360 burner positions":"Burner map unavailable")+
      (num(s.changed)?" · "+s.changed+" changed since prior shift":"")+'</div></div>';
    out+=grid(card("Peak TST",f(t.peak)+" °C",t.n+"/60 readings · "+t.hot+" at or above 970 °C")+
      card("Prior shift prediction",f(s.pred)+" °C","Upper bound "+f(s.upper)+" °C · absolute error "+f(s.error)+" °C")+
      card("Estimated S/C",f(s.sc,3),sc)+
      card("FI-6301 corrected",f(s.nap)+" kg/h","Raw less 500 kg/h · load "+f(s.load)+"%"));
    out+='<p>Approximate naphtha basis. S/C uses steam ÷ 18.015 divided by feed × 0.848 ÷ 12.011. Load uses 26,636 kg/h. Verify feed mode, carbon fraction and meters before interpreting low ratios.</p>';
    out+='<details><summary>DCS readings · '+s.main+'/14 main · '+s.extra+'/4 air, steam and temperatures</summary>'+
      table(["Tag","Measurement","Raw","Tag unit","Recorded · IST","Source","Review"],H.history.tags.map(function(tag){
        var v=s.tags[tag[0]];
        return [tag[0],tag[1],v && !v.conflict?f(v.raw,4):"—",esc(v && (v.unit || v.sourceUnit)),v && !v.conflict?rawTime(v.time):"—",
          v?esc(v.source):"—",!v?"Missing":v.note || "—"];
      }))+'<p>TI-2412 measures the outlet. The import lacks off-gas tip pressure PI-2501A. Analyzer O₂ is shown as recorded. Live soft-sensor O₂ still requires synchronized measurements.</p></details>';
    var cols=["Zone"],j;
    for(j=1;j<=15;j++) cols.push(j);
    if(t.n) out+='<details><summary>TST readings · °C by peep hole</summary>'+table(cols,["AB bottom","AB top","CD bottom","CD top"].map(function(k,i){
      return [k].concat(a.t.slice(15*i,15*i+15).map(function(y){return (y>=970?"Limit · ":y>=950?"Watch · ":"")+f(y);}));
    }))+'</details>';
    if(s.burners){
      var walls=[];cols[0]="Wall · row";
      for(j=0;j<24;j++) walls.push(["ABCD".charAt(Math.floor(j/6))+" · "+(j%6+1)].concat(a.map.slice(j*15,j*15+15).map(esc)));
      out+='<details><summary>Burner status and opening · 360 positions</summary><p>B both fuels · N supplemental fuel · O off-gas · C closed. The number is the recorded opening. Row 1 is the bottom row.</p>'+table(cols,walls)+'</details>';
    }
    return out;
  }
  function importTable(){
    var rows=archive.rows.filter(function(s){
      if(filter==="hot") return s.tst.hot;
      if(filter==="gaps") return !s.joined || s.tst.n<60;
      if(filter==="low") return s.tst.n && num(s.sc) && s.sc<2.8;
      return true;
    });
    return '<p>'+rows.length+' shifts · choose a start time for details</p>'+table(
      ["Start · IST","TST","Map","Main","Extra","S/C est.","Peak °C","Pred. °C","Upper °C","Error °C","Review"],
      rows.slice().reverse().map(function(s){
        return ['<button type="button" data-import-at="'+s.at+'">'+ist(s.at)+'</button>',s.tst.n+"/60",s.burners?"Yes":"—",
          s.main+"/14",s.extra+"/4",f(s.sc,3),f(s.tst.peak),f(s.pred),f(s.upper),f(s.error),assessment(s)];
      }));
  }
  function importPanel(){
    var out='<h4>Historical review · 5 Sep – 8 Dec 2026</h4><p>Imported observations share an eight-hour shift starting at 06:00, 14:00 or 22:00 IST. Times are approximate. This read-only review leaves the ledger, live interlocks and validation trial unchanged.</p>'+
      '<button type="button" data-import-load'+(reading?' disabled':'')+'>'+(reading?"Loading shifts…":archive?"Refresh shifts":"Load imported shifts")+'</button> '+
      '<span role="status">'+(loadError?"Could not verify the full import. Please retry.":"")+'</span>';
    if(!archive) return out;
    var rows=archive.rows, cur=rows[(picked-H.history.first)/H.step];
    function count(fn){return rows.filter(fn).length;}
    var paired=rows.filter(function(s){return s.paired;});
    var both=H.mean(paired.map(function(s){return s.error;}));
    var baseline=H.mean(paired.map(function(s){return Math.abs(s.base-s.tst.peak);}));
    out+='<button type="button" data-import-export>Download shift CSV</button>';
    out+=grid(card("TST, burner map and all 18 tags",count(function(s){return s.joined;})+" shifts",count(function(s){return s.tst.n;})+" with TST · "+count(function(s){return s.burners;})+" maps")+
      card("Peak error · MAE",f(archive.mae)+" °C",archive.pairs+" pairs · median baseline "+f(archive.baseline)+" °C")+
      card("Both shifts with all 18 tags",f(both)+" °C MAE",paired.length+" pairs · median baseline "+f(baseline)+" °C")+
      card("Peaks ≥970 °C",count(function(s){return s.tst.hot;})+" shifts",count(function(s){return s.event==="Missed";})+" missed · "+
        count(function(s){return s.event==="No interval";})+" without interval · "+count(function(s){return s.tst.hot && !num(s.pred);})+" unpaired"));
    out+='<p>Of '+count(function(s){return s.tst.n && num(s.sc);})+' TST shifts with a feed and steam reading, '+
      count(function(s){return s.tst.n && num(s.sc) && s.sc<2.8;})+' have estimated S/C below 2.8. These estimates cannot establish an instantaneous breach.</p>';
    out+='<p>Counts show availability. The original trial reference is shown here. Adaptive forecasts appear in Predictions and Savings ledger. Forecasts are reconstructed from earlier shifts only. A miss means the upper bound stayed below 970 °C and the measured peak reached or exceeded it. The target is 10% lower error than the three-shift median.</p>';
    out+='<div class="hgu-import-selection"><label>Review shift · IST <select data-import-select>'+
      rows.slice().reverse().map(function(s){return '<option value="'+s.at+'"'+(s.at===picked?' selected':'')+'>'+ist(s.at)+'</option>';}).join("")+
      '</select></label><div data-import-detail>'+importDetail(cur)+'</div></div>';
    out+='<h4>Shift register</h4><label>Show <select data-import-filter>'+
      [["all","All shifts"],["hot","Peak ≥970 °C"],["gaps","Missing or partial inputs"],["low","TST with estimated S/C below 2.8"]].map(function(a){
        return '<option value="'+a[0]+'"'+(filter===a[0]?' selected':'')+'>'+a[1]+'</option>';
      }).join("")+'</select></label><div data-import-table>'+importTable()+'</div>';
    return out;
  }
  function importHtml(){return '<div class="hgu-panel" data-import-panel>'+importPanel()+'</div>';}
  function redrawImports(){
    var panels=document.querySelectorAll("[data-import-panel]");
    for(var i=0;i<panels.length;i++) panels[i].innerHTML=importPanel();
  }
  function loadImports(){
    if(reading) return;
    reading=true;loadError=false;archive=null;redrawImports();
    H.history.load(function(url,opts){return fetch(url,opts);}).then(function(raw){
      var d=data(), list=d.surveys.filter(function(e){var t=H.time(e.dt);return t>=H.history.first && t<H.history.end;});
      if(!raw.length || !list.length) throw Error("No imported measurements");
      var report=H.history.build(list.map(function(e){
        var x=H.profile(cuboidAiBuildProfileFromEntry(e));
        if(!getEntryBurnerSnapshot(e) || !getEntryBurnerOpeningSnapshot(e)) x.map=null;
        return x;
      }),raw);
      var at=H.history.slot(H.time(d.dt));
      if(picked===null) picked=at>=H.history.first && at<H.history.end?at:H.history.end-H.step;
      archive=report;
    }).catch(function(){loadError=true;}).then(function(){reading=false;redrawImports();});
  }
  function exportImports(){
    var lines=[["Shift IST","Survey IST","TST count","Burner map","Positions changed","Peak C","Predicted C","Upper C","Absolute error C","Median 3 C","Assessment",
      "S/C naphtha estimate","Load naphtha percent","FI-6301 corrected kg/h"]];
    H.history.tags.forEach(function(t){lines[0].push(t[0]+" raw "+t[2],t[0]+" IST",t[0]+" check");});
    archive.rows.forEach(function(s){
      var row=[ist(s.at),s.x?rawTime(s.x.at):"",s.tst.n,s.burners?"Recorded":"Missing",s.changed,s.tst.peak,s.pred,s.upper,s.error,s.base,assessment(s),H.round(s.sc),H.round(s.load),H.round(s.nap)];
      H.history.tags.forEach(function(t){
        var v=s.tags[t[0]];
        row.push(v && !v.conflict && v.unit===t[2]?v.raw:null,v && !v.conflict?rawTime(v.time):"",v?v.note:"Missing");
      });
      lines.push(row);
    });
    download(lines,"HGU3-imported-shifts-2026.csv");
  }
  function download(lines,name){
    var csv=lines.map(function(row){return row.map(function(v){
      if(v==null) return "";
      var value=String(v);
      return /[,"\r\n]/.test(value)?'"'+value.replace(/"/g,'""')+'"':value;
    }).join(",");}).join("\r\n");
    var a=document.createElement("a"),url=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}));
    a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
    setTimeout(function(){URL.revokeObjectURL(url);},1000);
  }
  function selectImport(panel,at){
    var s=archive.rows[(at-H.history.first)/H.step];
    if(!s) return;
    picked=at;
    var select=panel.querySelector("[data-import-select]");
    select.value=String(at);panel.querySelector("[data-import-detail]").innerHTML=importDetail(s);
    select.focus();select.scrollIntoView({block:"center"});
  }
  document.addEventListener("click",function(e){
    var t=e.target,panel=t.closest && t.closest("[data-import-panel]");
    if(!panel) return;
    if(t.hasAttribute("data-import-load")) return loadImports();
    if(!archive) return;
    if(t.hasAttribute("data-import-export")) exportImports();
    if(t.hasAttribute("data-import-at")) selectImport(panel,+t.getAttribute("data-import-at"));
  });
  document.addEventListener("change",function(e){
    var t=e.target,panel=t.closest && t.closest("[data-import-panel]");
    if(!panel || !archive) return;
    if(t.hasAttribute("data-import-select")) selectImport(panel,+t.value);
    if(t.hasAttribute("data-import-filter")){filter=t.value;panel.querySelector("[data-import-table]").innerHTML=importTable();}
  });
  function body(tab,d){
    if(tab==="history") return importHtml();
    if(!d.curEntry) return '<div class="hgu-panel">Waiting for saved surveys…</div>';
    return '<div class="hgu-panel">'+banner(d)+(tab==="balance"?balance(d):tab==="health"?health(d):tab==="ledger"?ledger(d):tab==="why"?details(d):
      tab==="evidence"?review(d):overview(d,tab==="simple"))+"</div>";
  }
  function classic(){
    var d=data(), host=document.getElementById("auraPrescriptionSummary");
    if(d.curEntry && !loaded && !evidenceStatus && window.__sharedKvReady) refresh();
    if(host) host.innerHTML=body("actions",d)+(d.curEntry?details(d):"");
    var led=document.getElementById("auraLedger");
    if(led && d.curEntry){
      var open=led.querySelector("[data-import-classic]");
      led.innerHTML='<details class="hgu-panel"><summary>Shift ledger</summary>'+ledger(d)+'</details>';
      if(open) led.appendChild(open);
      else led.insertAdjacentHTML("beforeend",'<details class="hgu-panel" data-import-classic><summary>Historical review</summary>'+importHtml()+'</details>');
    }
  }
  function refresh(){
    if(busy){refresh.again=true;return;}
    busy=true;
    // Read all append-only evidence, including check logs beyond the first REST page.
    var all=[];
    function page(){
      return fetch("/api/sb/rest/v1/app_settings?key=like.kv:auraEvent:*&select=value&order=updated_at.asc,key.asc&limit=500&offset="+all.length,{cache:"no-store"})
        .then(function(r){if(!r.ok) throw Error("Unavailable");return r.json();}).then(function(rows){
          if(!Array.isArray(rows)) throw Error("Invalid evidence");
          all=all.concat(rows);
          if(rows.length===500 && all.length<50000) return page();
          truncated=rows.length===500;return all;
        });
    }
    page().then(function(rows){
        evidence=rows.map(function(row){return row.value;}).filter(function(x){return x && x.info && x.dt;});

        evidenceStatus=truncated?"Evidence truncated · verify records":"Shared shift records";loaded=true;
      }).catch(function(){loaded=false;evidence=[];evidenceStatus="Evidence unavailable";}).then(function(){busy=false;if(refresh.again){refresh.again=false;refresh();return;}if(window.auraRenderLedger) window.auraRenderLedger();});
  }
  document.addEventListener("click",function(e){
    if(e.target.closest && e.target.closest("[data-hgu-download]")) return exportPerformance();
    var el=e.target.closest && e.target.closest("[data-hgu-shift],[data-hgu-original]");
    if(el) window.auraPickSurvey(el.getAttribute("data-hgu-shift") || data().dt);
  });
  document.addEventListener("submit",function(e){
    var form=e.target;
    if(form.id==="hgu-balance"){e.preventDefault();return balanceSubmit(form,e.submitter && e.submitter.name==="archive");}
    if(form.id!=="hgu-evidence" && form.id!=="hgu-measure") return;
    e.preventDefault();
    var d=data(),fields=form.elements, info={note:fields.note.value.trim(),by:typeof getLoggedInEmpId==="function"?getLoggedInEmpId():"",
      reference:d.row.fingerprint || d.row.model},kind;
    if(!info.note || !d.dt || d.preview) return window.alert("Select the original shift and enter a reason.");
    if(form.id==="hgu-measure"){
      if(!window.hguAdminUnlocked || !window.hguAdminUnlocked() || !d.y.dt || !H.healthy(d.row,d.x) || !H.performance.receipt(d.row,d.x))
        return window.alert("Requires Admin review, a healthy on-time shift and an exact 8 h outcome.");
      kind="measurement";info.dt=d.dt;info.h2=+fields.h2.value;info.cost=+fields.cost.value;info.reviewed=true;
      info.healthy=true;info.hours=8;info.baseline=fields.sample.value==="baseline";info.confirmed=!info.baseline;
    } else kind=fields.kind.value;
    form.querySelector("button").disabled=true;
    H.store.event(d.dt,kind,info).then(refresh).catch(function(){form.querySelector("button").disabled=false;window.alert("Evidence was not saved.");});
  });
  function admin(host){
    if(!host || !window.hguAdminUnlocked || !window.hguAdminUnlocked()) return;
    var d=data();
    host.innerHTML='<div id="hguAdminProgress" role="status"></div><div id="hguRevisions">Checking revisions…</div>'+
      (d.curEntry?'<div class="hgu-panel"><h4>Model health</h4>'+health(d)+'</div>':"");
    var el=host.querySelector("#hguRevisions");
    H.store.revisions().then(function(records){
      if(!window.hguAdminUnlocked()) return;
      if(!records.length){el.textContent="No saved revisions";return;}
      el.innerHTML='<form class="hgu-panel"><select name="version" aria-label="Revision">'+records.map(function(rec,i){
        return '<option value="'+i+'">'+ist(H.time(rec.value.at))+' IST · '+f(rec.value.count)+' shifts</option>';
      }).join("")+'</select><select name="shift" aria-label="Survey">'+d.surveys.slice().reverse().map(function(e){
        return '<option value="'+esc(e.dt)+'">'+stamp(e.dt)+'</option>';
      }).join("")+'</select><button>Review revision</button></form><div class="hgu-panel"></div>';
      var result=el.lastChild;
      el.firstChild.onsubmit=function(e){
        e.preventDefault();
        var dt=this.elements.shift.value, v=records[+this.elements.version.value].value;
        result.textContent="Loading revision…";
        H.store.revisionRow(v,dt).then(function(row){
          if(!row || !window.hguAdminUnlocked()){result.textContent="No matching shift";return;}
          var x=row.input.survey, next=d.surveys.filter(function(s){return H.time(s.dt)===x.at+H.step;})[0];
          var item={dt:dt,x:x,y:survey(next),row:row};
          result.innerHTML='<h4>Revision · '+stamp(dt)+'</h4>'+banner(item)+overview(item,false)+details(item);
        }).catch(function(){result.textContent="Revision unavailable";});
      };
    }).catch(function(){el.textContent="Unable to check revisions";});
  }
  function engineering(section,d){return '<div class="hgu-panel">'+banner(d)+details(d,section)+'</div>';}
  H.view={engineering:engineering,book:book,performanceEvidence:performanceEvidence,download:download,exportPerformance:exportPerformance,escape:esc,point:point,ist:ist,
    refresh:refresh,events:function(){return {items:evidence.slice(),ready:loaded && !truncated,status:evidenceStatus};},
    dashboard:dashboard,admin:admin,data:data,body:body,classic:classic,load:function(){if(!loaded && !evidenceStatus) refresh();},health:health};
})(window.HGU);
