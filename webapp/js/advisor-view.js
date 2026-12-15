/* The same frozen record drives both the classic and Console displays. */
(function(H){
  "use strict";
  var num=H.number, evidence=[], evidenceStatus="", loaded=false, busy=false;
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
      return e && H.time(e.dt)<=Date.now();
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
    var ref=forecast.base && forecast.base.peak;
    if(d.legacy && num(x.peak)){
      ref=H.median(d.surveys.filter(function(e){var diff=x.at-H.time(e.dt);return diff>=0 && diff<=2*H.step && diff%H.step===0;}).map(function(e){return survey(e).peak;}));
    }
    var moves=r.askMoves || [], hits=H.match(moves,y.map), cuts=moves.filter(function(m){return m.cat==="cut";}).length;
    var out=grid(card("Measured peak",f(now.peak)+" °C",now.n+" of 60 locations")+
      card("Next shift · median",f(ref)+" °C","Last three scheduled slots")+
      card("Scenario · B",f(r.peak1)+" °C",d.legacy?"Legacy estimate":"Conditional on complete pattern")+
      card("Next survey · Y",f(y.peak)+" °C",y.dt?stamp(y.dt):"Awaiting exact 8 h pair"));
    out+=grid(card("AB peak · °C",f(now.ab)+" → "+f(plan.ab),"Measured → scenario")+
      card("CD peak · °C",f(now.cd)+" → "+f(plan.cd),"Measured → scenario")+
      card("At or above "+f(r.limit || 970)+" °C",now.hot+" → "+f(plan.hot),now.watch+" at or above 950 °C")+
      card("Tube life · non-cash",f(now.life,3)+" → "+f(plan.life,3),"h life / op. h"));
    if(num(a.peak)) out+='<p>Shadow forecast A · '+f(a.peak)+' °C · '+(num(forecast.width)?'90% interval '+f(a.peak-forecast.width)+' to '+f(a.peak+forecast.width)+' °C':'Insufficient interval history')+'</p>';
    var high=[];
    x.t.forEach(function(t,i){if(t>=950) high.push([point(i),f(t),t>=970?"Limit":"Watch",f(H.rate(t),3),f((y.t || [])[i])]);});
    if(high.length) out+='<h4>Readings for repeat check</h4>'+table(["Location","Raw °C","Status","h life / op. h","Next °C"],high);
    if(simple) return out;
    var o=r.o2 || {}, sc=r.sc || {}, fuel=r.fuel || {};
    if(r.parts && !d.legacy) out+='<p>Conditional cash per operating hour · Feed '+cash(r.parts.feed)+' · Fuel '+cash(r.parts.fuel)+' · Air '+cash(r.parts.air)+' · Total '+cash(r.rsCash)+(r.cashEligible?'':' · Excluded from opportunity')+'</p>';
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
  function details(d){
    var r=d.row, x=d.x,y=d.y,k=r.input && r.input.tags || {},a=r.forecast && r.forecast.a || {},b=r.cot || {};
    var f1=r.fuel || {}, col={peak:r.peak1,ab:b.a1,cd:b.c1,bed:r.bed1,flue:r.flue1,slip:r.slip1};
    if(f1.tag) col[f1.tag==="FI-6301"?"fuelNap":"fuelNg"]=f1.to;
    var out='<p>A is the next-shift reference. B models the scenario. C uses the subsequent recorded pattern, COT and load retrospectively. Y is the observed next survey.</p>'+
      table(["Variable","Survey","A","B","Y"],H.fields.map(function(key){return [labels[key],f(x[key]),f(a[key]),f(col[key]),f(y[key])];}));
    var ft=r.forecast || {}, ct=y.dt && ft.t && H.response(ft,r.input.survey,y);
    out+='<details><summary>All 60 peep holes · °C</summary>'+table(["Location","Raw","Corrected","A","B","C","Y"],x.t.map(function(t,i){
      return [point(i),f(t),f(x.audit && x.audit.corrected && x.audit.corrected[i]),f((ft.t || [])[i]),f((r.scenario || [])[i]),f(ct && ct[i]),f((y.t || [])[i])];
    }))+"</details>";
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
      out+='<details><summary>DCS source times · IST</summary>'+table(["Tag","Value","Unit","Measured / bin start","Source","Samples"],
        Object.keys(k).filter(function(key){return k[key];}).map(function(key){
          var v=k[key];return [esc(key),f(v.cur),esc(v.unit || "—"),ist(v.at),esc(v.source || v.mode),f(v.n)];
        }))+'<p>Completed hours provide context only. Pressure assumption 22 kg/cm²g. Confirm FIC-3009 units and gas analyses before use.</p></details>';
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
    var m=s.metrics.peak || {}, lm=live.metrics.peak || {},weeks=[],pass=true;
    for(var j=0;j<4;j++){
      var end=now-j*7*H.day;
      var week=H.score(rows.filter(function(r){return r.x.at<end;}),970,end-7*H.day,true);
      var p=week.metrics.peak || {};
      if(week.healthy<20) pass=false;
      weeks.push([ist(end).slice(0,10),week.healthy+"/21",p.n || 0,f(p.mae),f(p.baseline),week.miss+"/"+week.events]);
    }
    var month=H.score(rows,970,now-30*H.day,true);
    var enough=[s,live,month].every(function(result){
      return ["ab","cd","slip","fuelNap","fuelNg","o2"].every(function(k){
        var v=result.metrics[k];return v && v.n>=20 && v.mae<v.last;
      });
    });
    var uptake=s.asks ? f(100*s.matches/s.asks,1)+"%" : "unavailable";
    return grid(card("Walk-forward MAE",f(m.mae)+" °C",f(m.n)+" paired shifts")+
      card("Pass mark",f(m.baseline*0.9)+" °C","10% below rolling median")+
      card("90% interval coverage",num(s.coverage)?f(s.coverage*100,1)+"%":"—",s.bands+" pairs · mean width "+f(s.width)+" °C")+
      card("Live · four weeks",f(lm.mae)+" °C",live.healthy+"/84 healthy shifts"))+
      '<p>Historical forecasts without frozen inputs are reconstructed for scoring only. Unobserved outcomes are excluded. Skill gate '+(s.skill && live.skill && month.skill && enough && pass?"ready for engineering review":"closed")+
      '. No automatic promotion. Last 30 days · '+f(month.metrics.peak && month.metrics.peak.mae)+' °C MAE.</p>'+table(["Variable","Pairs","MAE","Median 3","Last value","Bias"],Object.keys(s.metrics).map(function(key){
        var o=s.metrics[key];return [labels[key],o.n,f(o.mae),f(o.baseline),f(o.last),f(o.bias)];
      }))+'<h4>Prospective evidence</h4>'+table(["Week ending","Healthy","Pairs","Peak MAE","Median 3","Missed / events"],weeks)+
      '<p>'+s.miss+' missed or unassessed of '+s.events+' paired events at or above 970 °C. Brier score '+f(s.brier,3)+
      '. Pattern matches '+s.matches+' of '+s.asks+' ('+uptake+'). All listed positions matched in '+s.full+
      ' pairs, with '+s.fullHot+' subsequent peaks at or above 970 °C. Legacy lists can omit swaps. A match cannot prove execution or causation.</p>';
  }
  function ledger(d){
    var keys=Object.keys(d.db.rows).sort().reverse(),money=0,count=0,selected=d.dt;
    var lines=keys.map(function(dt){
      var r=d.db.rows[dt],ok=r.cashEligible && r.prospective;
      if(ok){money+=r.rsCash*8;count++;}
      return ['<button type="button" data-hgu-shift="'+esc(dt)+'">'+stamp(dt)+'</button>',esc(r.model),r.prospective?"Shadow":r.input?"Replay":"Legacy",
        f(r.peak0),f(r.peak1),f((r.askMoves || []).length),ok?cash(r.rsCash*8):"Excluded"];
    });
    var inputs={},month=selected.slice(0,7),observed={};
    d.surveys.forEach(function(e){observed[e.dt]=e;});
    evidence.forEach(function(e){
      var row=d.db.rows[e.dt];
      if(e.kind==="measurement" && e.info.dt===e.dt && row && e.info.reference===row.fingerprint &&
         observed[e.dt] && H.healthy(row,survey(observed[e.dt]))) inputs[e.dt]=e.info;
    });
    var m=evidence.length>=1000 ? {} : H.cash(Object.keys(inputs).map(function(k){return inputs[k];}),month);
    return grid(card("Model opportunity",count?cash(money):"—",count+" eligible shadow shifts")+
      card("Measured difference",cash(m.estimate),esc(month)+" · matched H₂ output")+
      card("90% interval",m.low!=null?cash(m.low)+" to "+cash(m.high):"—","Reviewed full shifts only")+
      card("Verified savings",m.verified?cash(m.estimate):"Unproven","Tube life excluded"))+
      '<p>Positive values indicate savings. Negative values indicate costs. A burner match earns no cash credit.</p>'+
      table(["Shift · IST","Model","Record","Peak °C","Scenario °C","Moves","Opportunity"],lines);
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
  function body(tab,d){
    if(!d.curEntry) return '<div class="hgu-panel">Waiting for saved surveys…</div>';
    return '<div class="hgu-panel">'+banner(d)+(tab==="health"?health(d):tab==="ledger"?ledger(d):tab==="why"?details(d):
      tab==="evidence"?review(d):overview(d,tab==="simple"))+"</div>";
  }
  function classic(){
    var d=data(), host=document.getElementById("auraPrescriptionSummary");
    if(host) host.innerHTML=body("actions",d)+(d.curEntry?details(d):"");
    var led=document.getElementById("auraLedger"); if(led && d.curEntry) led.innerHTML='<details class="hgu-panel"><summary>Shift ledger</summary>'+ledger(d)+'</details>';
  }
  function refresh(){
    if(busy) return;
    busy=true;
    fetch("/api/sb/rest/v1/app_settings?key=like.kv:auraEvent:*&select=value&order=updated_at.asc",{cache:"no-store"})
      .then(function(r){if(!r.ok) throw Error("Unavailable");return r.json();}).then(function(rows){
        evidence=rows.map(function(row){return row.value;}).filter(function(x){return x && x.info && x.dt;});
        evidenceStatus=rows.length>=1000?"Evidence truncated · verify records":"Shared shift records";loaded=true;
      }).catch(function(){evidenceStatus="Evidence unavailable";}).then(function(){busy=false;if(window.auraRenderLedger) window.auraRenderLedger();});
  }
  document.addEventListener("click",function(e){
    var el=e.target.closest && e.target.closest("[data-hgu-shift],[data-hgu-original]");
    if(el) window.auraPickSurvey(el.getAttribute("data-hgu-shift") || data().dt);
  });
  document.addEventListener("submit",function(e){
    var form=e.target;
    if(form.id!=="hgu-evidence" && form.id!=="hgu-measure") return;
    e.preventDefault();
    var d=data(),fields=form.elements, info={note:fields.note.value.trim(),by:typeof getLoggedInEmpId==="function"?getLoggedInEmpId():"",
      reference:d.row.fingerprint || d.row.model},kind;
    if(!info.note || !d.dt || d.preview) return window.alert("Select the original shift and enter a reason.");
    if(form.id==="hgu-measure"){
      if(!window.hguAdminUnlocked || !window.hguAdminUnlocked() || !d.y.dt || !H.healthy(d.row,d.x))
        return window.alert("Requires Admin review, a healthy shift and an exact 8 h outcome.");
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
  H.view={admin:admin,data:data,body:body,classic:classic,load:function(){if(!loaded && !evidenceStatus) refresh();},health:health};
})(window.HGU);
