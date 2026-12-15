/* Console advisor. Classic and V3 share the same measurements and model outputs. */
(function(){
  "use strict";
  if(!document.body || document.body.getAttribute("data-v3-shell")!=="1" || window.__v3AdvisorInit) return;
  window.__v3AdvisorInit=true;
  var state={tab:"actions"},view=window.HGU.view;
  function $(s,r){return (r || document).querySelector(s);}
  function esc(s){return String(s).replace(/[^0-9T: -]/g,"");}
  function render(){
    var w=$("#auraReformerWidget");if(!w) return;
    if(!document.body.classList.contains("v3")){view.classic();return;}
    var root=$("#v3AdvRoot");
    if(!root){
      root=document.createElement("div");root.id="v3AdvRoot";
      w.insertBefore(root,$(".au-head",w).nextSibling);
    }
    w.classList.toggle("hgu-reviewing",state.tab==="history");
    // Keep the independent register, open details and scroll position through background refreshes.
    if(state.tab==="history" && root.querySelector("[data-import-panel]")) return;
    var d=view.data();
    var tabs=[["actions","Shift overview"],["why","Predictions"],["health","Model health"],["history","Historical review"],["balance","Balance"],["ledger","Savings ledger"],["evidence","Evidence"],["simple","Simple view"]];
    var nav=tabs.map(function(t){
      return '<button type="button" role="tab" aria-selected="'+(state.tab===t[0])+'" class="'+(state.tab===t[0]?"on":"")+'" data-v3a-tab="'+t[0]+'"><b>'+t[1]+'</b></button>';
    }).join("");
    var openForm=root.querySelector("#hgu-balance");
    var keep=openForm && state.tab==="balance" && openForm.getAttribute("data-shift")===d.dt &&
      !openForm.hasAttribute("data-saved") && !!openForm.elements.archive===!!(window.hguAdminUnlocked && window.hguAdminUnlocked());
    if(keep && openForm.contains(document.activeElement)) return;
    root.innerHTML='<div class="v3a-tabs" role="tablist">'+nav+'</div>'+view.body(state.tab,d);
    var fresh=root.querySelector("#hgu-balance");
    if(keep && fresh) fresh.parentNode.replaceChild(openForm,fresh);
    syncHeaderPicker(d);
    if(state.tab==="ledger" || state.tab==="evidence" || state.tab==="balance") view.load();
  }
  function shiftKeyOf(entry){
    if(!entry) return "";
    var s = String(entry.shift || "").toLowerCase();
    if(s.indexOf("morn") >= 0) return "Morning";
    if(s.indexOf("eve") >= 0) return "Evening";
    if(s.indexOf("night") >= 0) return "Night";
    var hh = Number(String(entry.dt || "").slice(11, 13));
    if(hh >= 4 && hh < 12) return "Morning";
    if(hh >= 12 && hh < 20) return "Evening";
    return "Night";
  }

  function syncHeaderPicker(D){
    var w = $("#auraReformerWidget"); if(!w) return;
    var actBox = $(".au-head > div:nth-of-type(2)", w) || $(".au-head", w);
    if(!actBox) return;
    var surveys = D.surveys || [];
    if(!surveys.length) return;
    var cur = D.curEntry || surveys[surveys.length - 1];
    var latest = surveys[surveys.length - 1];
    var curDate = String(cur.dt || "").slice(0, 10);
    var curShift = shiftKeyOf(cur);
    var minDate = String(surveys[0].dt || "").slice(0, 10);
    var maxDate = String(latest.dt || "").slice(0, 10);

    var byDate = {};
    surveys.forEach(function(e){
      var d = String(e.dt || "").slice(0, 10);
      if(!byDate[d]) byDate[d] = {};
      byDate[d][shiftKeyOf(e)] = e;
    });
    window.__v3AdvByDate = byDate;
    window.__v3AdvSurveys = surveys;

    var host = $("#v3AdvPicker");
    if(!host){
      host = document.createElement("div");
      host.id = "v3AdvPicker";
      host.className = "v3a-picker";
      actBox.insertBefore(host, actBox.firstChild);
    }
    var avail = byDate[curDate] || {};
    var isLatest = String(cur.dt) === String(latest.dt);
    var shifts = ["Morning", "Evening", "Night"];
    host.innerHTML =
      '<div class="v3a-dp-wrap" title="Pick survey date">' +
        '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>' +
        '<input type="date" id="v3AdvDate" value="' + esc(curDate) + '" min="' + esc(minDate) + '" max="' + esc(maxDate) + '">' +
      '</div>' +
      '<div class="v3a-seg v3a-shseg" role="group" aria-label="Shift">' +
        shifts.map(function(sh){
          var has = !!avail[sh];
          var on = has && curShift === sh;
          return '<button type="button" class="' + (on ? "on" : "") + (has ? "" : " is-off") + '" data-v3a-sh="' + sh + '"' + (has ? "" : ' disabled title="No saved survey for ' + sh + ' on ' + curDate + '"') + '>' + sh + '</button>';
        }).join("") +
      '</div>' +
      (!isLatest ? '<button type="button" class="v3a-latest-btn" data-v3a-latest="1" title="Jump to latest saved survey">Latest</button>' : '');

    var inp = $("#v3AdvDate", host);
    if(inp){
      inp.onchange = function(){
        var d = inp.value;
        if(!d) return;
        var map = window.__v3AdvByDate || {};
        var dayMap = map[d];
        var pick = null;
        if(dayMap){
          pick = dayMap[curShift] || dayMap["Evening"] || dayMap["Morning"] || dayMap["Night"];
        } else {
          /* Snap to nearest saved survey date if user picked a day with no TST */
          var targetMs = Date.parse(d + "T12:00:00+05:30"), bestD = Infinity;
          (window.__v3AdvSurveys || []).forEach(function(e){
            var em = Date.parse(String(e.dt || "").replace(" ", "T") + "+05:30");
            if(isFinite(em) && Math.abs(em - targetMs) < bestD){ bestD = Math.abs(em - targetMs); pick = e; }
          });
        }
        if(pick && typeof window.auraPickSurvey === "function"){
          window.auraPickSurvey(pick.dt);
          setTimeout(render, 220);
        }
      };
    }
  }


  document.addEventListener("click",function(e){
    var t=e.target;if(!t || !t.closest) return;
    if(t.closest("[data-hgu-shift]")){state.tab="actions";render();return;}
    var tb=t.closest("[data-v3a-tab]");
    if(tb){state.tab=tb.getAttribute("data-v3a-tab");render();return;}
    var shb = t.closest("[data-v3a-sh]");
    if(shb && !shb.disabled){
      var sh = shb.getAttribute("data-v3a-sh");
      var inp = $("#v3AdvDate");
      var d = inp ? inp.value : "";
      var dayMap = (window.__v3AdvByDate || {})[d];
      if(dayMap && dayMap[sh] && typeof window.auraPickSurvey === "function"){
        window.auraPickSurvey(dayMap[sh].dt);
        setTimeout(render, 220);
      }
      return;
    }
    if(t.closest("[data-v3a-latest]")){
      if(typeof window.auraPickSurvey === "function"){
        window.auraPickSurvey("");
        setTimeout(render, 220);
      }
      return;
    }
    if(t.closest("[data-v3a-print]")){ window.print(); return; }
  });

  function install(){
    render();
    var w = $("#auraReformerWidget");
    if(w && !w.__v3AdvObs){
      w.__v3AdvObs = true;
      var tmr = null;
      new MutationObserver(function(muts){
        var insideRoot = muts.every(function(m){ return m.target && m.target.closest && (m.target.closest("#v3AdvRoot") || m.target.closest("#v3AdvPicker")); });
        if(insideRoot || !document.body.classList.contains("v3")) return;
        clearTimeout(tmr);
        tmr = setTimeout(render, 140);
      }).observe(w, { childList:true, subtree:true });
    }
  }

  window.v3AdvisorRender = render;
  window.addEventListener("load", function(){ setTimeout(install, 600); setTimeout(install, 2500); });
  setTimeout(install, 1400);
})();
