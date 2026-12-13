/* ==========================================================================
   HGU-3 Reformer — 3-Tab Advisor UI (v2.html / v3-shell only)
   Tabs: 1 · Actions | 2 · Shift values & why | 3 · Ledger
   Uses 100% live optimizer (__auraLastRun / __furnaceOptLast), real 278-shift
   auraLedgerV2, and our Licensor 970 °C = 100,000 h (C = 20) burn-rate model.
   ========================================================================== */
(function(){
  "use strict";
  if(typeof window === "undefined" || !document.body || document.body.getAttribute("data-v3-shell") !== "1") return;
  if(window.__v3AdvisorInit) return;
  window.__v3AdvisorInit = true;

  var LKEY2 = "auraLedgerV2";
  var SKIP_KEY = "v3AdvSkippedV1";
  var PREF_KEY = "v3AdvPrefsV1";
  var state = { tab: "actions", viewMode: "vs", range: "all", ledgerMode: "live", openWhy: {} };
  try{
    var p = JSON.parse(localStorage.getItem(PREF_KEY) || "null");
    if(p && typeof p === "object"){
      state.whyTableOpen = !!p.whyTableOpen;
      state.learnOpen = !!p.learnOpen;
    }
  }catch(e){}

  function $(s, r){ return (r || document).querySelector(s); }
  function $$(s, r){ return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s){ return String(s == null ? "" : s).replace(/[&<>"]/g, function(c){ return { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]; }); }
  function isNum(v){ return v !== null && v !== undefined && v !== "" && typeof v !== "boolean" && isFinite(Number(v)); }
  function f(v, d){ return isNum(v) ? Number(v).toLocaleString("en-IN", { minimumFractionDigits:d || 0, maximumFractionDigits:d || 0 }) : "—"; }
  function rsFmt(v){
    if(!isNum(v)) return "—";
    var n = Number(v), a = Math.abs(n), sg = n < 0 ? "−" : "";
    return sg + "₹ " + (a >= 1e7 ? f(a / 1e7, 2) + " Cr" : a >= 1e5 ? f(a / 1e5, 2) + " L" : f(a, 0));
  }
  function savePrefs(){
    try{ localStorage.setItem(PREF_KEY, JSON.stringify({ whyTableOpen:!!state.whyTableOpen, learnOpen:!!state.learnOpen })); }catch(e){}
  }
  function getSkips(){ try{ return JSON.parse(localStorage.getItem(SKIP_KEY) || "{}") || {}; }catch(e){ return {}; } }
  function saveSkips(o){ try{ localStorage.setItem(SKIP_KEY, JSON.stringify(o)); }catch(e){} }

  function limTst(){
    try{ return typeof window.tstLimit === "function" ? window.tstLimit() : 970; }catch(e){ return 970; }
  }
  function burnRate(T){
    if(!isNum(T)) return NaN;
    if(typeof window.v3BurnRate === "function") return window.v3BurnRate(Number(T));
    var lim = limTst(), P = (lim + 273.15) * 25;
    return 100000 / Math.pow(10, Math.min(12, P / (Number(T) + 273.15) - 20));
  }
  function fmtDt(dt){
    if(!dt) return "—";
    var s = String(dt).replace("T", " ");
    var d = new Date(s.replace(" ", "T") + (/[+Z]/.test(s.slice(10)) ? "" : "+05:30"));
    if(!isFinite(d.getTime())) return s.slice(0, 16);
    return d.toLocaleDateString("en-GB", { day:"2-digit", month:"short" }) + " " + s.slice(11, 16);
  }

  /* Colour-coded binding-limit chips (matching design spec families) */
  var CODE_FAM = {
    "TST-HARD":"red", "TST-WATCH":"red", "TST-STEP":"red", "O2-LOW":"red", "SC-LOW":"red",
    "LIFE":"pink",
    "COT-MAX":"amber", "COT-GAP":"amber", "COT-STEP":"amber", "APH-WARN":"amber",
    "BED-MIN":"teal", "FLUE-MAX":"teal",
    "ECON":"green", "SLIP-TGT":"green",
    "HEAT-KEEP":"blue", "FUEL-ONE":"blue", "H2-HOLD":"blue",
    "OG-TIP":"purple", "O2-TRIM":"purple", "AIR-TRIM":"purple", "O2-HOLD":"purple", "O2-UNTRUSTED":"grey",
    "MOVE-CAP":"grey", "DATA-MISS":"grey", "NONE":"grey"
  };
  function chip(code){
    var fam = CODE_FAM[code] || "grey";
    return '<span class="v3a-chip v3a-c-' + fam + '">' + esc(code) + '</span>';
  }

  /* Parse live survey list + next shift for Selected Shift comparison */
  function getSurveys(){
    var L = [];
    try{ L = (typeof window.cuboidGetSortedTempEntries === "function" ? window.cuboidGetSortedTempEntries() : window.tempDataEntries) || []; }catch(e){}
    return L.slice().sort(function(a, b){ return String(a.dt || "").localeCompare(String(b.dt || "")); });
  }
  function peakZones(entry){
    var out = { ab:NaN, cd:NaN, peak:NaN, abWhere:"", cdWhere:"", nOver950:0, nOver970:0, count:0 };
    if(!entry || !entry.peepHoles) return out;
    var ph = entry.peepHoles, lim = limTst();
    [["ab-bot","AB Bot"],["ab-top","AB Top"]].forEach(function(z){
      (ph[z[0]] || []).forEach(function(v, i){
        var n = Number(v);
        if(v !== "" && isFinite(n) && n > 600 && n < 1150){
          out.count++;
          if(n >= 950) out.nOver950++;
          if(n >= lim) out.nOver970++;
          if(!isFinite(out.ab) || n > out.ab){ out.ab = n; out.abWhere = z[1] + " PH" + (i + 1); }
          if(!isFinite(out.peak) || n > out.peak) out.peak = n;
        }
      });
    });
    [["cd-bot","CD Bot"],["cd-top","CD Top"]].forEach(function(z){
      (ph[z[0]] || []).forEach(function(v, i){
        var n = Number(v);
        if(v !== "" && isFinite(n) && n > 600 && n < 1150){
          out.count++;
          if(n >= 950) out.nOver950++;
          if(n >= lim) out.nOver970++;
          if(!isFinite(out.cd) || n > out.cd){ out.cd = n; out.cdWhere = z[1] + " PH" + (i + 1); }
          if(!isFinite(out.peak) || n > out.peak) out.peak = n;
        }
      });
    });
    return out;
  }

  /* Parse live goals table already computed by __auraRunSummary so every number matches 100% */
  function parseLegacyGoals(){
    var map = {};
    $$("#auraPrescriptionSummary .au-goals tr").forEach(function(tr){
      var tds = tr.querySelectorAll("td");
      if(tds.length >= 5){
        var name = (tds[1].textContent || "").trim().toLowerCase();
        map[name] = {
          now: (tds[2].textContent || "").trim(),
          lim: (tds[3].textContent || "").trim(),
          after: (tds[4].textContent || "").trim(),
          rs: tds[5] ? (tds[5].textContent || "").trim() : ""
        };
      }
    });
    return map;
  }

  function parseLegacyLedgerRows(){
    var db = { rows:{} };
    try{ db = JSON.parse(localStorage.getItem(LKEY2) || "null") || { rows:{} }; }catch(e){}
    var rows = [];
    $$("#auraLedger table tbody tr").forEach(function(tr){
      var tds = tr.querySelectorAll("td");
      if(tds.length >= 7){
        var dtTxt = (tds[0].textContent || "").replace(/[●•]/g, "").trim();
        var dtMatch = dtTxt.match(/(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})/);
        rows.push({
          dt: dtMatch ? dtMatch[1].replace(" ", "T") : dtTxt,
          dtLabel: dtTxt,
          cashH: (tds[1].textContent || "").trim(),
          hrs: (tds[2].textContent || "").trim(),
          verdict: (tds[3].textContent || "").trim(),
          achieved: (tds[4].textContent || "").trim(),
          lifeNonCash: (tds[5].textContent || "").trim(),
          planCash: (tds[6].textContent || "").trim(),
          realInd: tds[7] ? (tds[7].textContent || "").trim() : "—"
        });
      }
    });
    return { db:db, tableRows:rows };
  }

  function loadData(){
    var lr = window.__auraLastRun || {};
    var v2 = lr.v2 || {};
    var fo = window.__furnaceOptLast || {};
    var surveys = getSurveys();
    var selDt = String(lr.dt || fo.surveyDt || (surveys.length ? surveys[surveys.length - 1].dt : ""));
    var idx = -1;
    for(var i = 0; i < surveys.length; i++){ if(String(surveys[i].dt) === selDt){ idx = i; break; } }
    if(idx < 0 && surveys.length) idx = surveys.length - 1;
    var curEntry = idx >= 0 ? surveys[idx] : null;
    var nextEntry = (idx >= 0 && idx + 1 < surveys.length) ? surveys[idx + 1] : null;
    var curZ = peakZones(curEntry);
    var nextZ = peakZones(nextEntry);
    var goals = parseLegacyGoals();
    var led = parseLegacyLedgerRows();
    return { lr:lr, v2:v2, fo:fo, surveys:surveys, curEntry:curEntry, nextEntry:nextEntry, curZ:curZ, nextZ:nextZ, goals:goals, led:led, lim:limTst() };
  }

  /* Lookup historical DCS tag value near a survey timestamp (±3.5h, or shift-end 8h-avg up to +5.5h) */
  function dcsValAt(key, entry){
    if(!entry || !entry.dt) return NaN;
    try{
      var by = typeof window.__foDcs === "function" ? window.__foDcs() : null;
      var map = by && by[key];
      if(!map) return NaN;
      var t0 = Date.parse(String(entry.dt).replace(" ", "T") + "+05:30");
      if(!isFinite(t0)) return NaN;
      var bestV = NaN, bestD = 3.5 * 3600000;
      var shV = NaN, shD = 5.5 * 3600000;
      Object.keys(map).forEach(function(k){
        var tk = Number(k), v = Number(map[k]);
        if(!isFinite(tk) || !isFinite(v)) return;
        var d = Math.abs(tk - t0);
        if(d <= bestD){ bestD = d; bestV = v; }
        if(tk >= t0 && (tk - t0) < shD){ shD = tk - t0; shV = v; }
      });
      return isFinite(bestV) ? bestV : shV;
    }catch(e){ return NaN; }
  }

  function scValAt(entry, isLive){
    if(isLive){
      var rd = window.__reformerDashState;
      if(rd && rd.metrics && isNum(rd.metrics.scRatio)) return Number(rd.metrics.scRatio);
    }
    var stm = dcsValAt("procSteam", entry);
    var fd = dcsValAt("feed", entry);
    if(isFinite(stm) && stm > 1000 && isFinite(fd) && fd > 1000){
      var mode = (typeof window.getActiveReformerHguMode === "function" ? String(window.getActiveReformerHguMode() || "naphtha").toLowerCase() : "naphtha");
      var cFrac = mode === "ng" ? 0.75 : 0.848;
      return (stm / 18.015) / ((fd * cFrac) / 12.011);
    }
    return NaN;
  }

  /* Build numbered action cards from live v2.askMoves + Fuel/COT + O2 */
  function buildActions(D){
    var v2 = D.v2, lim = D.lim, moves = Array.isArray(v2.askMoves) ? v2.askMoves : [];
    var rawMoves = (D.fo && D.fo.plans && D.fo.plans[D.fo.bestIdx || 0] && D.fo.plans[D.fo.bestIdx || 0].p && D.fo.plans[D.fo.bestIdx || 0].p.moves) || [];
    var fuelName = { B:"Both", N:"NG", O:"Off-gas", C:"Closed" };
    var list = [], num = 1;
    moves.forEach(function(m, idx){
      var rm = rawMoves[idx] || {};
      var s0 = m.s0 || rm.s || m.s || "";
      var s1 = m.s || rm.sTo || s0;
      var o0 = isNum(m.o0) ? Number(m.o0) : (isNum(rm.from) ? Number(rm.from) : (isNum(m.from) ? Number(m.from) : null));
      var o1 = isNum(m.open) ? Number(m.open) : (isNum(rm.to) ? Number(rm.to) : (isNum(m.to) ? Number(m.to) : null));
      var isCut = rm.cat ? (rm.cat === "cut") : ((s0 === "B" && s1 !== "B") || (s0 === "N" && s1 === "O") || (o0 !== null && o1 !== null && o1 < o0));
      var f0 = fuelName[s0] || s0, f1 = fuelName[s1] || s1;
      var fuelLbl = (s0 && s1 && s0 !== s1) ? (f0 + " → " + f1) : f1;
      var actLbl = "";
      if(s0 === "C" && s1 === "N"){
        actLbl = "Light NG (100%)";
      } else if(s0 === "O" && s1 === "B"){
        actLbl = "Add NG (Both)";
      } else if(s0 && s1 && s0 !== s1){
        actLbl = "Switch to " + f1;
      } else if(o0 !== null && o1 !== null){
        actLbl = (isCut ? "Cut " : "Open ") + f1 + " " + o0 + "% → " + o1 + "%" + (o1 === 0 ? " (off)" : "");
      } else {
        actLbl = isCut ? ("Cut " + f1) : ("Add " + f1);
      }
      var phLbl = (m.w || "") + " R" + m.r + " B" + m.b;
      var dT = isNum(rm.dT) ? Number(rm.dT) : (isNum(m.dT) ? Number(m.dT) : NaN);
      var code = isCut ? ((v2.peak0 >= lim) ? "TST-HARD" : "TST-WATCH") : "HEAT-KEEP";
      var side = isCut ? ["LIFE"] : ["FUEL-ONE"];
      var effTxt = isCut ? (isFinite(dT) ? "−" + f(Math.abs(dT), 0) + " °C" : "Cut heat") : (isFinite(dT) ? "+" + f(Math.abs(dT), 0) + " °C" : "Take heat");
      var why = isCut
        ? "Hot zone facing " + phLbl + " is pushing peak TST (" + f(v2.peak0, 0) + " °C, " + f(burnRate(v2.peak0), 2) + " h life / op. h). Reducing NG / switching fuel relieves local tube skin temperature without pinching Off-gas."
        : "Cooler tube zone takes up heat removed from hot tubes (Off-gas stays at 100%, never pinched) so total reformer duty stays balanced.";
      list.push({
        id: "m-" + (m.w + "" + m.r + "-" + m.b),
        kind: "burner",
        cat: isCut ? "cut" : "take",
        burner: m.w + " · R" + m.r + " · B" + m.b,
        fuel: fuelLbl,
        action: actLbl,
        n: num++, hold: false,
        title: "Wall " + m.w + " · Row " + m.r + " · Burner " + m.b + " — " + actLbl,
        eff: effTxt, effSub: isCut ? "Hot tube relief" : "Cool zone balance",
        code: code, side: side, why: why
      });
    });

    /* Helper: active Swing Fuel mode ("naphtha" default = FI-6301 kg/h, "ng" = FIC-6311 Nm3/h, "mixed") */
    function getSwingFuel(){
      if(v2 && v2.swingFuel) return String(v2.swingFuel).toLowerCase();
      try{ var p = JSON.parse(localStorage.getItem("auraPricesV1") || "null"); if(p && p.swingFuel) return String(p.swingFuel).toLowerCase(); }catch(e){}
      return "naphtha";
    }
    var swingFuel = getSwingFuel();
    var isNapSwing = swingFuel === "naphtha";
    var swingTag = isNapSwing ? "Fuel FI-6301 (Naphtha)" : (swingFuel === "ng" ? "Fuel FIC-6311 (NG)" : "Fuel FIC-6311 / FI-6301");
    var swingUnit = isNapSwing ? "kg/h" : "Nm³/h";

    /* Helper: resolve exact live/historical swing fuel flow (Naphtha FI-6301-500 kg/h OR NG FIC-6311 Nm3/h) */
    function swingFlowAt(entry, isLive){
      if(isNapSwing){
        if(entry && isNum(entry.naphthaFuel) && Number(entry.naphthaFuel) > 100) return Number(entry.naphthaFuel);
        try{
          var byN = typeof window.__foDcs === "function" ? window.__foDcs() : null;
          if(byN && byN.fuelNap && entry && entry.dt){
            var t0n = Date.parse(String(entry.dt).replace(" ", "T") + "+05:30"), bdn = 4 * 3600000, bvn = NaN;
            Object.keys(byN.fuelNap).forEach(function(k){ var d = Math.abs(Number(k) - t0n), v = Number(byN.fuelNap[k]) - 500; if(isFinite(v) && v > 100 && d < bdn){ bdn = d; bvn = v; } });
            if(isFinite(bvn)) return bvn;
          }
        }catch(e){}
        if(isLive){
          var shn = D.fo && D.fo.surveyHeat;
          if(shn && isNum(shn.naphthaMassKgh) && Number(shn.naphthaMassKgh) > 100) return Number(shn.naphthaMassKgh);
          var rdn = window.__reformerDashState;
          if(rdn && rdn.metrics && isNum(rdn.metrics.naphthaMassKgh) && Number(rdn.metrics.naphthaMassKgh) > 100) return Number(rdn.metrics.naphthaMassKgh);
        }
        return NaN;
      }
      if(entry && isNum(entry.naphthaTipP) && Number(entry.naphthaTipP) > 50) return Number(entry.naphthaTipP);
      try{
        var by = typeof window.__foDcs === "function" ? window.__foDcs() : null;
        if(by && by.fuelNg && entry && entry.dt){
          var t0 = Date.parse(String(entry.dt).replace(" ", "T") + "+05:30");
          if(isFinite(t0)){
            var bestV = NaN, bestD = 4 * 3600000;
            Object.keys(by.fuelNg).forEach(function(k){
              var d = Math.abs(Number(k) - t0), v = Number(by.fuelNg[k]);
              if(isFinite(v) && v > 50 && d < bestD){ bestD = d; bestV = v; }
            });
            if(isFinite(bestV)) return bestV;
          }
        }
      }catch(e){}
      if(isLive){
        var sh = D.fo && D.fo.surveyHeat;
        if(sh && isNum(sh.ngFuelFlow) && Number(sh.ngFuelFlow) > 50) return Number(sh.ngFuelFlow);
        var rd = window.__reformerDashState;
        if(rd && rd.metrics && isNum(rd.metrics.ngFuelFlow) && Number(rd.metrics.ngFuelFlow) > 50) return Number(rd.metrics.ngFuelFlow);
      }
      return NaN;
    }

    /* COT / Fuel step or Hold card (uses active Swing Fuel valve & absolute kg/h or Nm3/h, never vague "Adjust") */
    var cot = v2.cot || {};
    var dcAB = isNum(cot.a1) && isNum(cot.a0) ? cot.a1 - cot.a0 : 0;
    var dcCD = isNum(cot.c1) && isNum(cot.c0) ? cot.c1 - cot.c0 : 0;
    var avgDc = (dcAB + dcCD) / 2;
    var askTxt = String(v2.askText || "").trim();
    var flNow = swingFlowAt(D.curEntry, !D.lr.isHist);
    var mFic = askTxt.match(/FIC\s*([+\-−]?\d+(?:\.\d+)?)%/i);
    var pctNum = mFic ? parseFloat(mFic[1].replace("−", "-")) : (Math.abs(avgDc) >= 0.5 ? avgDc * 0.45 : 0);
    var flDelta = isFinite(flNow)
      ? Math.round(flNow * pctNum / 100)
      : (Math.abs(pctNum) >= 0.1 ? Math.round((isNapSwing ? 3400 : 950) * pctNum / 100) : 0);
    var flTgt = isFinite(flNow) ? Math.round(flNow + flDelta) : NaN;
    var cotTgtStr = (isNum(cot.a1) && isNum(cot.c1))
      ? (" · Target COT AB " + f(cot.a1, 0) + " / CD " + f(cot.c1, 0) + " °C")
      : (isNum(cot.a0) && isNum(cot.c0) ? (" · COT AB " + f(cot.a0, 0) + " / CD " + f(cot.c0, 0) + " °C") : "");
    var fuelRs = isNum(v2.parts && v2.parts.fuel) ? v2.parts.fuel : 0;

    if(Math.abs(flDelta) >= 5){
      var ficPart = isFinite(flTgt)
        ? (swingTag + ": " + f(flNow, 0) + " → " + f(flTgt, 0) + " " + swingUnit + " (" + (flDelta >= 0 ? "+" : "−") + f(Math.abs(flDelta), 0) + " " + swingUnit + ")")
        : (swingTag + ": " + (flDelta >= 0 ? "+" : "−") + f(Math.abs(flDelta), 0) + " " + swingUnit + " (est.)");
      var whyAbs = isFinite(flTgt)
        ? ("Move " + swingTag + " from " + f(flNow, 0) + " to " + f(flTgt, 0) + " " + swingUnit + " (" + (flDelta >= 0 ? "+" : "−") + f(Math.abs(flDelta), 0) + " " + swingUnit + ") to balance burner cuts and reach COT AB " + f(cot.a1, 0) + " °C / CD " + f(cot.c1, 0) + " °C in 2 °C steps.")
        : ("Change " + swingTag + " by " + (flDelta >= 0 ? "+" : "−") + f(Math.abs(flDelta), 0) + " " + swingUnit + " to balance burner cuts and reach COT AB " + f(cot.a1, 0) + " °C / CD " + f(cot.c1, 0) + " °C in 2 °C steps.");
      list.push({
        id: "cot-fuel", n: num++, hold: false,
        title: ficPart + cotTgtStr,
        eff: (flDelta >= 0 ? "+" : "−") + f(Math.abs(flDelta), 0) + " " + swingUnit,
        effSub: fuelRs !== 0 ? (rsFmt(fuelRs) + "/h · Fuel & COT") : "Fuel & COT",
        code: Math.abs(dcAB) < 1 && moves.length ? "HEAT-KEEP" : "ECON",
        side: ["FUEL-ONE"],
        why: whyAbs
      });
    } else if(isFinite(flNow) || isNum(cot.a0)){
      var holdTitle = isFinite(flNow)
        ? ("Hold " + swingTag + " at " + f(flNow, 0) + " " + swingUnit + cotTgtStr)
        : ("Hold COT at AB " + f(cot.a0, 0) + " / CD " + f(cot.c0, 0) + " °C — no fuel setpoint change");
      list.push({
        id: "cot-hold", n: "–", hold: true,
        title: holdTitle,
        eff: isFinite(flNow) ? (f(flNow, 0) + " " + swingUnit) : "Hold",
        effSub: "Hold · Fuel & COT",
        code: (isNum(D.curEntry && D.curEntry.preRefMin) && Number(D.curEntry.preRefMin) <= 492) ? "BED-MIN" : "HEAT-KEEP",
        side: ["COT-MAX"],
        why: isFinite(flNow)
          ? ("Net fuel change is negligible (< 5 " + swingUnit + "). Keep " + swingTag + " steady at " + f(flNow, 0) + " " + swingUnit + " within Pre-reformer bed (≥ 485 °C), CH₄ slip, and 900 °C COT limits.")
          : "Current COT sits at the economic optimum within Pre-reformer bed (≥ 485 °C), CH₄ slip, and 900 °C COT limits."
      });
    }

    /* Flue O2 / Combustion Air FI-2301 Action Card (Low-O2 Interlock, Air Trim, or Hold) */
    var o2 = v2.o2 || {};
    var airRs = isNum(v2.parts && v2.parts.air) ? v2.parts.air : 0;
    var airNow = isNum(o2.airNow) ? Number(o2.airNow) : dcsValAt("combAirFlow", D.curEntry);
    var airTo = isNum(o2.airTo) ? Number(o2.airTo) : NaN;
    var airDelta = isNum(o2.airDelta) ? Number(o2.airDelta) : (isFinite(airNow) && isFinite(airTo) ? (airTo - airNow) : NaN);
    if(o2.untrusted){
      list.push({
        id: "o2-untrusted", n: "–", hold: true,
        title: o2.skewed ? "O₂ Soft-Sensor paused — FI-2301 timestamp lag" : "No air (O₂) trim this shift — analyzer bypassed",
        eff: isNum(o2.from) ? f(o2.from, 1) + "%" : "—",
        effSub: o2.skewed ? "Timestamp lag" : "Tag untrusted",
        code: "O2-UNTRUSTED", side: [],
        why: o2.reason || "Flue O₂ reading outside trusted SMR range (1.0–7.5%) or frozen. Air trim and its phantom savings are excluded until valid."
      });
    } else if(o2.lowO2){
      var lowTitle = (isFinite(airNow) && isFinite(airTo) && airTo > airNow)
        ? ("▲ Increase Combustion Air FI-2301: " + f(airNow, 0) + " → " + f(airTo, 0) + " Nm³/h (+" + f(Math.abs(airDelta), 0) + " Nm³/h) · Low O₂ " + f(o2.from, 1) + "% → " + f(o2.to, 1) + "%")
        : ("▲ Increase Combustion Air FI-2301 · Low O₂ " + f(o2.from, 1) + "% → " + f(o2.to, 1) + "% (CO/afterburn safety)");
      list.push({
        id: "o2-low", n: num++, hold: false, urgent: true,
        title: lowTitle,
        eff: isFinite(airDelta) && airDelta > 0 ? ("+" + f(Math.abs(airDelta), 0) + " Nm³/h") : (f(o2.from, 1) + "% O₂"),
        effSub: "Low-O₂ safety",
        code: "O2-LOW", side: ["FLUE-MAX"],
        why: "Calculated Flue O₂ (" + f(o2.from, 1) + "%) is below the safety floor. Raise FI-2301 combustion air in 2,000 Nm³/h steps to restore O₂ ≥ " + f(o2.to, 1) + "% and prevent CO breakthrough / afterburning. COT/fuel increases are blocked until air is restored."
      });
    } else if(isNum(o2.from) && isNum(o2.to) && o2.from > o2.to + 0.15){
      var trimTitle = (isFinite(airNow) && isFinite(airTo) && airNow > airTo + 50)
        ? ("Combustion Air FI-2301: " + f(airNow, 0) + " → " + f(airTo, 0) + " Nm³/h (−" + f(Math.abs(airDelta), 0) + " Nm³/h) · Calc O₂ " + f(o2.from, 1) + "% → " + f(o2.to, 1) + "%")
        : ("Trim Combustion Air FI-2301 · Calc O₂ " + f(o2.from, 1) + "% → " + f(o2.to, 1) + "% (in 2,000 Nm³/h steps)");
      list.push({
        id: "o2-trim", n: num++, hold: false,
        title: trimTitle,
        eff: airRs > 0 ? "+" + rsFmt(airRs) + "/h" : (isFinite(airDelta) ? ("−" + f(Math.abs(airDelta), 0) + " Nm³/h") : "Fuel save"),
        effSub: o2.source === "soft-sensor" ? "FI-2301 · Stack loss" : "Stack loss cut",
        code: "AIR-TRIM", side: ["ECON"],
        why: "Excess flue O₂ (" + f(o2.from, 1) + "%) carries extra heat up the stack. Trim FD fan air FI-2301 in 2,000 Nm³/h steps toward " + f(o2.to, 1) + "% O₂ while watching CO and flame stability."
      });
    } else if(isFinite(airNow)){
      list.push({
        id: "o2-hold", n: "–", hold: true,
        title: "Hold Combustion Air FI-2301 at " + f(airNow, 0) + " Nm³/h · Calc O₂ " + (isNum(o2.from) ? f(o2.from, 1) + "%" : "—"),
        eff: f(airNow, 0) + " Nm³/h",
        effSub: isNum(o2.from) ? ("Calc O₂ " + f(o2.from, 1) + "%") : "FI-2301",
        code: "O2-HOLD", side: [],
        why: "Calculated Flue O₂ is within target range; hold FD fan combustion air steady."
      });
    } else {
      list.push({
        id: "o2-hold", n: "–", hold: true,
        title: "Hold combustion air — no O₂ trim required this shift",
        eff: isNum(o2.from) ? f(o2.from, 1) + "%" : "—",
        effSub: "Flue O₂",
        code: "O2-HOLD", side: [],
        why: "Flue O₂ is already near target or awaiting valid O₂ measurement."
      });
    }
    return list;
  }

  /* Build the 13-row "How each prediction was reached" table for Tab 2 */
  function buildDecisionRows(D){
    var v2 = D.v2, cur = D.curEntry || {}, nxt = D.nextEntry || {}, curZ = D.curZ, nxtZ = D.nextZ, g = D.goals, lim = D.lim;
    var cot = v2.cot || {}, o2 = v2.o2 || {};
    var bNow = burnRate(v2.peak0 || curZ.peak), bPln = burnRate(v2.peak1 || curZ.peak), bAct = burnRate(nxtZ.peak);
    var nMoves = (v2.askMoves || []).length;
    var cutCnt = (v2.askMoves || []).filter(function(m){ return m.cat === "cut"; }).length;
    var takeCnt = nMoves - cutCnt;
    var gap0 = isNum(cot.a0) && isNum(cot.c0) ? Math.abs(cot.a0 - cot.c0) : NaN;
    var gap1 = isNum(cot.a1) && isNum(cot.c1) ? Math.abs(cot.a1 - cot.c1) : NaN;
    var gapA = isNum(nxt.abCot) && isNum(nxt.cdCot) ? Math.abs(Number(nxt.abCot) - Number(nxt.cdCot)) : NaN;
    var bed0 = isNum(cur.preRefMin) ? Number(cur.preRefMin) : NaN;
    var bedA = isNum(nxt.preRefMin) ? Number(nxt.preRefMin) : NaN;
    var flue0 = isNum(cur.flueGas) ? Number(cur.flueGas) : NaN;
    var flueA = isNum(nxt.flueGas) ? Number(nxt.flueGas) : NaN;
    var swFuel2 = (v2 && v2.swingFuel) || (function(){ try{ var p = JSON.parse(localStorage.getItem("auraPricesV1") || "null"); return (p && p.swingFuel) || "naphtha"; }catch(e){ return "naphtha"; } })();
    var isNapSw2 = String(swFuel2).toLowerCase() === "naphtha";
    var swTag2 = isNapSw2 ? "Fuel FI-6301 (Naphtha)" : "Fuel FIC-6311 (NG)";
    var swUnit2 = isNapSw2 ? "kg/h" : "Nm³/h";
    var mFic2 = String(v2.askText || "").match(/FIC\s*([+\-−]?\d+(?:\.\d+)?)%/i);
    var pct2 = mFic2 ? parseFloat(mFic2[1].replace("−", "-")) : NaN;
    var flCur2 = isNapSw2 ? (isNum(cur.naphthaFuel) && Number(cur.naphthaFuel) > 100 ? Number(cur.naphthaFuel) : NaN) : (isNum(cur.naphthaTipP) && Number(cur.naphthaTipP) > 50 ? Number(cur.naphthaTipP) : NaN);
    if(!isFinite(flCur2)){
      try{
        var by2 = typeof window.__foDcs === "function" ? window.__foDcs() : null;
        var map2 = by2 && (isNapSw2 ? by2.fuelNap : by2.fuelNg);
        if(map2 && cur && cur.dt){
          var t0b = Date.parse(String(cur.dt).replace(" ", "T") + "+05:30"), bd2 = 4 * 3600000;
          Object.keys(map2).forEach(function(k){ var d = Math.abs(Number(k) - t0b), v = Number(map2[k]) - (isNapSw2 ? 500 : 0); if(isFinite(v) && v > 50 && d < bd2){ bd2 = d; flCur2 = v; } });
        }
      }catch(e){}
    }
    var flNxt2 = isNapSw2 ? (isNum(nxt.naphthaFuel) && Number(nxt.naphthaFuel) > 100 ? Number(nxt.naphthaFuel) : NaN) : (isNum(nxt.naphthaTipP) && Number(nxt.naphthaTipP) > 50 ? Number(nxt.naphthaTipP) : NaN);
    var flPln2 = (isFinite(flCur2) && isFinite(pct2)) ? Math.round(flCur2 * (1 + pct2 / 100)) : flCur2;
    var feedG = g["feed naphtha (same h₂)"] || {};
    var fuelG = g["fuel fired"] || {};
    var effG = g["energy efficiency"] || {};
    var dbRows2 = (D.led && D.led.db && D.led.db.rows) || {};
    var nxtRow = (nxt && nxt.dt) ? (dbRows2[nxt.dt] || dbRows2[String(nxt.dt).replace("T", " ")] || null) : null;
    var rd2 = window.__reformerDashState;
    var scCur2 = (v2.sc && isNum(v2.sc.val)) ? Number(v2.sc.val) : scValAt(cur, !D.lr.isHist);
    var scNxt2 = (nxtRow && nxtRow.sc && isNum(nxtRow.sc.val)) ? Number(nxtRow.sc.val) : scValAt(nxt, false);
    var scMin2 = (v2.sc && isNum(v2.sc.min)) ? Number(v2.sc.min) : 2.8;
    var stkCur2 = (v2.aph && isNum(v2.aph.stackT)) ? Number(v2.aph.stackT) : (isFinite(dcsValAt("stackTemp", cur)) ? dcsValAt("stackTemp", cur) : (!D.lr.isHist && rd2 && rd2.metrics && rd2.metrics.stackTempLive ? rd2.metrics.stackTemp : (isNum(cur.stackTemp) ? Number(cur.stackTemp) : NaN)));
    var stkNxt2 = (nxtRow && nxtRow.aph && isNum(nxtRow.aph.stackT)) ? Number(nxtRow.aph.stackT) : (isFinite(dcsValAt("stackTemp", nxt)) ? dcsValAt("stackTemp", nxt) : (isNum(nxt.stackTemp) ? Number(nxt.stackTemp) : NaN));
    var airCur2 = isNum(o2.airNow) ? Number(o2.airNow) : dcsValAt("combAirFlow", cur);
    var airPln2 = isNum(o2.airTo) ? Number(o2.airTo) : airCur2;
    var airNxt2 = (nxtRow && nxtRow.o2 && isNum(nxtRow.o2.airNow)) ? Number(nxtRow.o2.airNow) : dcsValAt("combAirFlow", nxt);
    var aphCur2 = (v2.aph && isNum(v2.aph.airT)) ? Number(v2.aph.airT) : (isFinite(dcsValAt("combAirTemp", cur)) ? dcsValAt("combAirTemp", cur) : (!D.lr.isHist && rd2 && rd2.metrics && rd2.metrics.airTempLive ? rd2.metrics.airTemp : NaN));
    var aphNxt2 = (nxtRow && nxtRow.aph && isNum(nxtRow.aph.airT)) ? Number(nxtRow.aph.airT) : dcsValAt("combAirTemp", nxt);
    var o2NxtVal = (nxtRow && nxtRow.o2 && isNum(nxtRow.o2.from) && !nxtRow.o2.untrusted) ? Number(nxtRow.o2.from) : (isNum(nxt.excessO2) ? Number(nxt.excessO2) : NaN);

    return [
      {
        val: "TST peak AB" + (curZ.abWhere ? " (" + curZ.abWhere + ")" : ""),
        now: isNum(curZ.ab) ? f(curZ.ab, 0) + " °C" : "—",
        pred: isNum(v2.peak1) ? f(v2.peak1, 0) + " °C" : "—",
        act: isNum(nxtZ.ab) ? f(nxtZ.ab, 0) + " °C" : "—",
        movedBy: cutCnt ? (cutCnt + " burner cuts") : "—",
        code: (curZ.ab >= lim) ? "TST-HARD" : (curZ.ab >= 950 ? "TST-WATCH" : "LIFE"),
        why: curZ.ab >= 950 ? ("Hot tube above 950 °C watch line (" + f(burnRate(curZ.ab), 2) + " h life / op. h). Cuts target facing burners to pull peak TST down.") : "Within 950 °C watch line; minor balancing trims only.",
        room: isNum(v2.peak1) ? (f(lim - v2.peak1, 0) + " °C to " + lim) : "—"
      },
      {
        val: "TST peak CD" + (curZ.cdWhere ? " (" + curZ.cdWhere + ")" : ""),
        now: isNum(curZ.cd) ? f(curZ.cd, 0) + " °C" : "—",
        pred: isNum(v2.peak1) && isNum(curZ.cd) ? f(Math.min(curZ.cd, v2.peak1), 0) + " °C" : "—",
        act: isNum(nxtZ.cd) ? f(nxtZ.cd, 0) + " °C" : "—",
        movedBy: cutCnt ? "CD-side cuts" : "—",
        code: (curZ.cd >= lim) ? "TST-HARD" : (curZ.cd >= 950 ? "TST-WATCH" : "LIFE"),
        why: "CD chamber balanced alongside AB under the common fuel header to keep peak TST below " + lim + " °C.",
        room: isNum(curZ.cd) ? (f(lim - curZ.cd, 0) + " °C to " + lim) : "—"
      },
      {
        val: "Tubes ≥ 950 °C (watch)",
        now: String(curZ.nOver950),
        pred: isNum(v2.peak1) ? String(v2.peak1 >= 950 ? Math.max(1, Math.round(curZ.nOver950 * 0.5)) : 0) : "—",
        act: nxt.peepHoles ? String(nxtZ.nOver950) : "—",
        movedBy: nMoves ? (cutCnt + " cuts / " + takeCnt + " takes") : "—",
        code: curZ.nOver950 > 0 ? "TST-WATCH" : "NONE",
        why: curZ.nOver950 > 0 ? (curZ.nOver950 + " peep holes above 950 °C watch line; burner redistribution flattens hot spots.") : "Zero tubes above 950 °C watch line.",
        room: curZ.nOver970 + " > " + lim + " °C"
      },
      {
        val: "COT AB",
        now: isNum(cot.a0) ? f(cot.a0, 0) + " °C" : "—",
        pred: isNum(cot.a1) ? f(cot.a1, 0) + " °C" : "—",
        act: isNum(nxt.abCot) ? f(Number(nxt.abCot), 0) + " °C" : "—",
        movedBy: nMoves ? "Burners + Fuel FIC" : "Fuel FIC",
        code: (isNum(cot.a1) && cot.a1 >= 898) ? "COT-MAX" : (Math.abs((cot.a1 || 0) - (cot.a0 || 0)) <= 1 ? "HEAT-KEEP" : "ECON"),
        why: "Fuel make-up balances the heat removed by burner cuts and targets economic COT within the 900 °C limit.",
        room: isNum(cot.a1) ? (f(900 - cot.a1, 0) + " °C to 900") : "—"
      },
      {
        val: "COT CD",
        now: isNum(cot.c0) ? f(cot.c0, 0) + " °C" : "—",
        pred: isNum(cot.c1) ? f(cot.c1, 0) + " °C" : "—",
        act: isNum(nxt.cdCot) ? f(Number(nxt.cdCot), 0) + " °C" : "—",
        movedBy: "Shared fuel header",
        code: "FUEL-ONE",
        why: "AB and CD chambers share one fuel controller, so net fuel make-up moves both chambers together.",
        room: isNum(cot.c1) ? (f(900 - cot.c1, 0) + " °C to 900") : "—"
      },
      {
        val: "COT AB − CD gap",
        now: isNum(gap0) ? f(gap0, 1) + " °C" : "—",
        pred: isNum(gap1) ? f(gap1, 1) + " °C" : "—",
        act: isNum(gapA) ? f(gapA, 1) + " °C" : "—",
        movedBy: "Chamber balance",
        code: (isNum(gap1) && gap1 > 10) ? "COT-GAP" : "NONE",
        why: (isNum(gap1) && gap1 <= 12) ? "Inside the 12 °C soft chamber balance limit; not binding this shift." : "Approaching 12 °C chamber gap limit.",
        room: isNum(gap1) ? (f(Math.max(0, 12 - gap1), 1) + " °C") : "—"
      },
      {
        val: "CH₄ slip",
        now: isNum(v2.slip0) ? f(v2.slip0, 2) + " %" : "—",
        pred: isNum(v2.slip1) ? f(v2.slip1, 2) + " %" : "—",
        act: isNum(nxt.methaneSlip) ? f(Number(nxt.methaneSlip), 2) + " %" : "—",
        movedBy: "COT change",
        code: "ECON",
        why: "SMR equilibrium links COT and CH₄ slip (fixed 88% overall efficiency); COT will not be lowered past the Admin CH₄ slip limit.",
        room: (function(){ var sm = 2.3; try{ var p = JSON.parse(localStorage.getItem("auraPricesV1") || "null"); if(p && Number(p.slipMax) > 0.5) sm = Number(p.slipMax); }catch(e){} return isNum(v2.slip1) ? (f(Math.max(0, sm - v2.slip1), 2) + " % to " + f(sm, 1)) : "—"; })()
      },
      {
        val: "Steam / Carbon (S/C · FIC-2402)",
        now: isFinite(scCur2) ? f(scCur2, 2) + " mol/mol" : "—",
        pred: "Hold",
        act: isFinite(scNxt2) ? f(scNxt2, 2) + " mol/mol" : "—",
        movedBy: "FIC-2402 / FIC-2405",
        code: (isFinite(scCur2) && scCur2 < scMin2) ? "SC-LOW" : "NONE",
        why: (isFinite(scCur2) && scCur2 < scMin2)
          ? ("Low S/C (" + f(scCur2, 2) + " < " + f(scMin2, 1) + "): catalyst coking watch — verify FIC-2402 process steam flow.")
          : "Molar Steam-to-Carbon ratio from Process Steam (FIC-2402) and Feed (FIC-2405); protects catalyst coking margin and sets SMR CH₄ equilibrium.",
        room: isFinite(scCur2) ? ("Min " + f(scMin2, 1) + " · " + (scCur2 >= scMin2 ? ("+" + f(scCur2 - scMin2, 2)) : ("−" + f(scMin2 - scCur2, 2)))) : "Design 2.9–3.3"
      },
      {
        val: "Stack temp (TI-2302)",
        now: isFinite(stkCur2) ? f(stkCur2, 1) + " °C" : "—",
        pred: "—",
        act: isFinite(stkNxt2) ? f(stkNxt2, 1) + " °C" : "—",
        movedBy: "Air trim & APH",
        code: (isFinite(stkCur2) && (stkCur2 < 140 || stkCur2 > 180)) ? "APH-WARN" : "NONE",
        why: (isFinite(stkCur2) && stkCur2 < 140)
          ? "Stack temp below 140 °C — APH cold-end acid dew-point corrosion watch."
          : (isFinite(stkCur2) && stkCur2 > 180)
            ? "Stack temp above 180 °C — APH fouling or air-preheater leakage watch."
            : "Flue gas stack temperature (TI-2302) drives true stack sensible heat loss and overall thermal efficiency.",
        room: "Band 140–180 °C"
      },
      {
        val: "Combustion Air (FI-2301)",
        now: isFinite(airCur2) ? f(airCur2, 0) + " Nm³/h" : "—",
        pred: isFinite(airPln2) ? f(airPln2, 0) + " Nm³/h" : "—",
        act: isFinite(airNxt2) ? f(airNxt2, 0) + " Nm³/h" : "—",
        movedBy: o2.lowO2 ? "Low-O₂ safety raise" : ((isFinite(airCur2) && isFinite(airPln2) && Math.abs(airPln2 - airCur2) >= 100) ? ((airPln2 > airCur2 ? "+" : "−") + f(Math.abs(airPln2 - airCur2), 0) + " Nm³/h") : "FD Fan Hold"),
        code: o2.lowO2 ? "O2-LOW" : ((isFinite(airCur2) && isFinite(airPln2) && airCur2 > airPln2 + 100) ? "AIR-TRIM" : "O2-HOLD"),
        why: "FD fan combustion air flow (FI-2301) directly controls excess O₂ via 7-species molar stoichiometry.",
        room: "Step ≤ 8,000 Nm³/h"
      },
      {
        val: "APH Air Inlet (TIC-2308)",
        now: isFinite(aphCur2) ? f(aphCur2, 1) + " °C" : "—",
        pred: "Hold",
        act: isFinite(aphNxt2) ? f(aphNxt2, 1) + " °C" : "—",
        movedBy: "Air Preheater",
        code: "NONE",
        why: "Preheated combustion air temperature entering 2041-F-101 burners from APH; boosts radiant heat recovery.",
        room: "Design ~540 °C"
      },
      {
        val: "Pre-reformer bed (TI-2412)",
        now: isNum(bed0) ? f(bed0, 0) + " °C" : "—",
        pred: isNum(bed0) ? f(bed0, 0) + " °C" : "—",
        act: isNum(bedA) ? f(bedA, 0) + " °C" : "—",
        movedBy: "Upper-row guard",
        code: (isNum(bed0) && bed0 <= 492) ? "BED-MIN" : "NONE",
        why: (isNum(bed0) && bed0 <= 492) ? "Close to 485 °C minimum; COT may not drop further and upper-row cuts are restricted." : "Healthy margin above the 485 °C minimum bed temperature.",
        room: isNum(bed0) ? (f(bed0 - 485, 0) + " °C to 485") : "—"
      },
      {
        val: "Flue gas exit (TI-2408)",
        now: isNum(flue0) ? f(flue0, 0) + " °C" : "—",
        pred: isNum(flue0) ? f(flue0, 0) + " °C" : "—",
        act: isNum(flueA) ? f(flueA, 0) + " °C" : "—",
        movedBy: "Firing & O₂",
        code: (isNum(flue0) && flue0 >= 1090) ? "FLUE-MAX" : "NONE",
        why: "Monitored against the 1110 °C flue gas exit design limit.",
        room: isNum(flue0) ? (f(1110 - flue0, 0) + " °C to 1110") : "—"
      },
      {
        val: swTag2,
        now: isFinite(flCur2) ? f(flCur2, 0) + " " + swUnit2 : (fuelG.now || "—"),
        pred: isFinite(flPln2) ? f(flPln2, 0) + " " + swUnit2 : (fuelG.after || "—"),
        act: isFinite(flNxt2) ? f(flNxt2, 0) + " " + swUnit2 : "—",
        movedBy: (isFinite(flCur2) && isFinite(flPln2) && flPln2 !== Math.round(flCur2)) ? ((flPln2 > flCur2 ? "+" : "−") + f(Math.abs(flPln2 - Math.round(flCur2)), 0) + " " + swUnit2) : "Make-up",
        code: "HEAT-KEEP",
        why: "Combines burner-cut heat make-up and COT target shift in absolute " + swUnit2 + " on " + swTag2 + ".",
        room: fuelG.rs || "—"
      },
      {
        val: "Naphtha feed (same H₂)",
        now: feedG.now || (isNum(v2.feed0) ? f(v2.feed0, 0) + " kg/h" : "—"),
        pred: feedG.after || "—",
        act: isNum(nxt.hguLoad) ? ("Load " + f(Number(nxt.hguLoad), 1) + "%") : "—",
        movedBy: "Slip Δ (same H₂)",
        code: "H2-HOLD",
        why: "Feed adjusts only to maintain identical H₂ production at the predicted CH₄ slip.",
        room: feedG.rs || "—"
      },
      {
        val: "Flue O₂" + (o2.source === "soft-sensor" ? " (Calc · FI-2301)" : ""),
        now: isNum(o2.from) ? f(o2.from, 1) + " %" : "—",
        pred: isNum(o2.to) ? f(o2.to, 1) + " %" : "—",
        act: isFinite(o2NxtVal) ? f(o2NxtVal, 1) + " %" : "—",
        movedBy: o2.untrusted ? "Bypassed" : (o2.lowO2 ? "Increase FI-2301 air" : ((isNum(o2.from) && isNum(o2.to) && o2.from > o2.to + 0.1) ? "FI-2301 air trim" : "—")),
        code: o2.untrusted ? "O2-UNTRUSTED" : (o2.lowO2 ? "O2-LOW" : ((isNum(o2.from) && isNum(o2.to) && o2.from > o2.to + 0.1) ? "AIR-TRIM" : "O2-HOLD")),
        why: o2.untrusted ? (o2.reason || "Analyzer untrusted; air trim & phantom ₹ excluded.") : (o2.lowO2 ? "Low-O₂ safety interlock active (< 1.5%): raise combustion air FI-2301 before any COT/fuel rise." : ((isNum(o2.from) && isNum(o2.to) && o2.from > o2.to + 0.1) ? "Trimming excess O₂ via FI-2301 toward target cuts stack loss and raises radiant efficiency." : "No air trim recommended on this shift.")),
        room: o2.untrusted ? "Untrusted" : (isNum(o2.to) ? ("Target " + f(o2.to, 1) + "%") : "—")
      },
      {
        val: "Hottest tube life used",
        now: isNum(bNow) ? f(bNow, 2) + " h life / op. h" : "—",
        pred: isNum(bPln) ? f(bPln, 2) + " h life / op. h" : "—",
        act: isNum(bAct) ? f(bAct, 2) + " h life / op. h" : "—",
        movedBy: cutCnt ? (cutCnt + " hot-zone cuts") : "—",
        code: (bNow >= 1.0) ? "TST-HARD" : "LIFE",
        why: "Licensor basis: " + lim + " °C = 100,000 h (1.00 h tube life used per hour of plant operation, C = 20). Plan uses " + f(bPln || 0, 2) + " vs " + f(bNow || 0, 2) + " h life / op. h.",
        room: isNum(bPln) ? (f(Math.max(0, 1.0 - bPln), 2) + " to 1.00") : "—"
      }
    ];
  }

  function renderTab1(D){
    var v2 = D.v2, curZ = D.curZ, cot = v2.cot || {}, o2 = v2.o2 || {}, lim = D.lim;
    var acts = buildActions(D);
    var skips = getSkips();
    var bNow = burnRate(v2.peak0 || curZ.peak), bPln = burnRate(v2.peak1 || curZ.peak);
    var eqSaved = isNum(bNow) && isNum(bPln) ? (bNow - bPln) * 8 * 4 : 0; /* 4 tubes per peep hole */
    var shiftCash = isNum(v2.rsCash) ? v2.rsCash * 8 : 0;
    var bed0 = isNum(D.curEntry && D.curEntry.preRefMin) ? Number(D.curEntry.preRefMin) : NaN;
    var susCnt = (D.fo && Array.isArray(D.fo.suspects)) ? D.fo.suspects.length : 0;

    var goalTxt = isNum(v2.peak0)
      ? ("Keep peak TST (" + f(v2.peak0, 0) + " °C · " + f(bNow, 2) + " h/h) under " + lim + " °C while balancing firing & fuel. Est. cash " + (shiftCash >= 0 ? "+" : "") + rsFmt(shiftCash) + " / 8h shift.")
      : "Run APC Control on a saved TST survey to generate shift actions.";

    var scPillVal = (v2.sc && isNum(v2.sc.val)) ? Number(v2.sc.val) : scValAt(D.curEntry, !D.lr.isHist);
    var scPillLow = !!(v2.sc && v2.sc.low);
    var o2PillCls = o2.lowO2 ? "bad" : (o2.untrusted || o2.skewed ? "w" : (isNum(o2.from) ? "ok" : "w"));
    var o2PillStyle = o2.lowO2 ? ' style="border-color:rgba(239,68,68,.55);color:#ef4444;background:rgba(239,68,68,.10)"' : '';
    var scPillCls = scPillLow ? "w" : (isFinite(scPillVal) ? "ok" : "w");
    var scPillStyle = scPillLow ? ' style="border-color:rgba(239,68,68,.5);color:#ef4444;background:rgba(239,68,68,.08)"' : '';
    var quals = [
      '<span class="v3a-q ok"><i></i>TST ' + curZ.count + ' / 60 readings</span>',
      '<span class="v3a-q ' + (v2.burners === "rec" ? "ok" : "w") + '"><i></i>Burner map ' + (v2.burners === "rec" ? "recorded" : "not recorded") + '</span>',
      '<span class="v3a-q ' + (v2.dcs ? "ok" : "w") + '"><i></i>DCS ' + (v2.dcs ? "synced" : "missing") + '</span>',
      '<span class="v3a-q ' + o2PillCls + '"' + o2PillStyle + '><i></i>Calc O₂ ' + (isNum(o2.from) ? f(o2.from, 1) + "%" : "—") + (o2.source === "soft-sensor" ? " (FI-2301)" : "") + (o2.lowO2 ? " · LOW SAFETY" : o2.skewed ? " · lag paused" : o2.untrusted ? " · bypassed" : "") + '</span>',
      '<span class="v3a-q ' + scPillCls + '"' + scPillStyle + '><i></i>S/C ' + (isFinite(scPillVal) ? f(scPillVal, 2) : "—") + (scPillLow ? " · LOW COKING" : "") + '</span>'
    ];
    if(v2.aph && v2.aph.status === "dewpoint") quals.push('<span class="v3a-q w"><i></i>Stack ' + f(v2.aph.stackT, 0) + ' °C · APH dew-point watch</span>');
    else if(v2.aph && v2.aph.status === "fouling") quals.push('<span class="v3a-q w"><i></i>Stack ' + f(v2.aph.stackT, 0) + ' °C · APH fouling watch</span>');
    if(susCnt) quals.push('<span class="v3a-q w"><i></i>' + susCnt + ' reading(s) to recheck</span>');

    var burnerActs = acts.filter(function(a){ return a.kind === "burner"; });
    var cutActs = burnerActs.filter(function(a){ return a.cat === "cut"; });
    var takeActs = burnerActs.filter(function(a){ return a.cat === "take"; });
    var procActs = acts.filter(function(a){ return a.kind !== "burner"; });

    function burnerPanel(cat, title, rows, emptyMsg){
      var body = rows.length ? (
        '<table class="v3a-btbl"><thead><tr><th>Burner</th><th>Fuel</th><th>Action</th><th class="r">Details</th></tr></thead><tbody>' +
        rows.map(function(a){
          var k = String(D.lr.dt || "") + "|" + a.id;
          var open = !!state.openWhy[k];
          var skipped = skips[k] || "";
          return '<tr class="' + (skipped ? "is-skip" : "") + '">' +
            '<td class="b num">' + esc(a.burner) + '</td>' +
            '<td>' + esc(a.fuel) + '</td>' +
            '<td class="v3a-bact ' + cat + '">' + esc(a.action) + '</td>' +
            '<td class="r"><button type="button" class="v3a-whybtn" data-v3a-why="' + esc(k) + '">' + (open ? "Hide ▴" : "Why ▾") + '</button></td>' +
          '</tr>' +
          (open ? '<tr class="v3a-bwhy"><td colspan="4"><div class="v3a-bwhy-in">' + chip(a.code) + (a.side || []).map(chip).join("") + ' <span>' + esc(a.why) + '</span>' +
            '<button type="button" class="v3a-skipbtn" data-v3a-skip="' + esc(k) + '">' + (skipped ? "Skipped: " + esc(skipped) : "Couldn\'t do") + '</button></div></td></tr>' : '');
        }).join("") + '</tbody></table>'
      ) : '<div class="v3a-bempty">' + esc(emptyMsg) + '</div>';
      return '<div class="v3a-bpanel v3a-bp-' + cat + '"><div class="v3a-bph"><b>' + title + '</b><span>' + rows.length + '</span></div>' + body + '</div>';
    }

    var swLblEmpty = (v2 && v2.swingFuel === "ng") ? "Fuel FIC-6311 (NG)" : "Fuel FI-6301 (Naphtha)";
    var burnerGridHtml = '<div class="v3a-bgrid">' +
      burnerPanel("cut", "▼ CUT · Hot Tubes (NG / Fuel Swap)", cutActs, "No hot-tube burner cuts needed this shift.") +
      burnerPanel("take", "▲ TAKE · Cool Tubes (Balance Duty)", takeActs, cutActs.length ? ("All cool-zone burners at 100% — heat balanced via " + swLblEmpty + " below.") : "No cool-tube burner increases needed this shift.") +
    '</div>';

    var pNum = 1;
    var procHtml = '<div class="v3a-phead">Process Setpoints (Fuel FIC, COT &amp; Combustion Air)</div>' +
      procActs.map(function(a){
        var k = String(D.lr.dt || "") + "|" + a.id;
        var open = !!state.openWhy[k];
        var skipped = skips[k] || "";
        var badge = a.hold ? "–" : String(pNum++);
        var urgStyle = a.urgent ? ' style="border-color:rgba(239,68,68,.55);background:rgba(239,68,68,.08)"' : '';
        return '<div class="v3a-act' + (a.hold ? " is-hold" : "") + (skipped ? " is-skip" : "") + '"' + urgStyle + '>' +
          '<div class="v3a-act-top">' +
            '<span class="v3a-num' + (a.hold ? " is-hold" : "") + '"' + (a.urgent ? ' style="background:#ef4444;color:#fff"' : '') + '>' + esc(badge) + '</span>' +
            '<div class="v3a-act-main">' +
              '<div class="v3a-act-row">' +
                '<span class="v3a-act-t">' + esc(a.title) + '</span>' +
                '<button type="button" class="v3a-whybtn" data-v3a-why="' + esc(k) + '">' + (open ? "Hide why ▴" : "Why ▾") + '</button>' +
                (!a.hold ? '<button type="button" class="v3a-skipbtn" data-v3a-skip="' + esc(k) + '" title="Mark if operator could not execute">' + (skipped ? "Skipped: " + esc(skipped) : "Couldn\'t do") + '</button>' : '') +
              '</div>' +
              (open ? '<div class="v3a-whybox">' + chip(a.code) + (a.side || []).map(chip).join("") + ' <span>' + esc(a.why) + '</span></div>' : '') +
            '</div>' +
            '<div class="v3a-act-eff"><b>' + esc(a.eff) + '</b><span>' + esc(a.effSub) + '</span></div>' +
          '</div>' +
        '</div>';
      }).join("");
    var cardsHtml = burnerGridHtml + procHtml;

    var sideHtml =
      '<div class="v3a-side">' +
        '<div class="v3a-scard"><h4>Where we should land (next TST)</h4>' +
          '<table class="v3a-st">' +
            '<tr><td>TST peak</td><td class="r num">' + f(v2.peak0, 0) + '</td><td class="r num g">' + f(v2.peak1, 0) + ' °C</td></tr>' +
            '<tr><td>Tubes ≥ 950 °C</td><td class="r num">' + curZ.nOver950 + '</td><td class="r num g">' + (isNum(v2.peak1) && v2.peak1 < 950 ? 0 : Math.max(0, Math.round(curZ.nOver950 * 0.5))) + '</td></tr>' +
            '<tr><td>COT AB / CD</td><td class="r num">' + f(cot.a0, 0) + ' / ' + f(cot.c0, 0) + '</td><td class="r num b">' + f(cot.a1, 0) + ' / ' + f(cot.c1, 0) + ' °C</td></tr>' +
            '<tr><td>CH₄ slip</td><td class="r num">' + f(v2.slip0, 2) + '%</td><td class="r num b">' + f(v2.slip1, 2) + ' %</td></tr>' +
            '<tr><td>Pre-reformer bed</td><td class="r num">' + f(bed0, 0) + '</td><td class="r num b">' + f(bed0, 0) + ' °C</td></tr>' +
            '<tr><td>Tube life used (h life / op. h)</td><td class="r num">' + f(bNow, 2) + '</td><td class="r num g">' + f(bPln, 2) + '</td></tr>' +
          '</table></div>' +
        '<div class="v3a-scard"><h4>Value of this plan (per 8 h shift)</h4>' +
          '<div class="v3a-val ' + (shiftCash >= 0 ? "ok" : "neg") + '">' + (shiftCash >= 0 ? "+" : "") + rsFmt(shiftCash) + ' <small>cash</small></div>' +
          '<div class="v3a-sub">' + (isNum(v2.rsCash) ? rsFmt(v2.rsCash) + " / h · fuel + feed + air" : "No DCS data") + '</div>' +
          '<div class="v3a-val2">' + (isNum(bNow) && isNum(bPln) ? ((bNow - bPln >= 0 ? "−" : "+") + f(Math.abs(bNow - bPln), 2)) : "—") + ' <small style="font-size:12px;font-weight:600">h life / op. h</small></div>' +
          '<div class="v3a-sub">hours tube life used per hour of plant operation (' + (eqSaved >= 0 ? "+" : "") + f(eqSaved, 1) + ' h saved / 8h shift)</div>' +
        '</div>' +
        '<div class="v3a-scard"><h4>Model confidence</h4>' +
          (function(){
            var dbR = (D.led && D.led.db && D.led.db.rows) || {};
            var svs = D.surveys || [], cotErrs = [], slipErrs = [];
            for(var i = 0; i < svs.length - 1; i++){
              var s0 = svs[i], s1 = svs[i + 1];
              if(!s0 || !s1 || !s0.dt) continue;
              var rec = dbR[s0.dt] || dbR[String(s0.dt).replace("T", " ")];
              if(!rec) continue;
              if(rec.cot && isNum(rec.cot.a1) && isNum(rec.cot.c1) && isNum(s1.abCot) && isNum(s1.cdCot)){
                var ce = Math.abs(((Number(s1.abCot) + Number(s1.cdCot)) / 2) - ((Number(rec.cot.a1) + Number(rec.cot.c1)) / 2));
                if(ce < 30) cotErrs.push(ce);
              }
              if(isNum(rec.slip1) && isNum(s1.methaneSlip)){
                var se = Math.abs(Number(s1.methaneSlip) - Number(rec.slip1));
                if(se < 3.0) slipErrs.push(se);
              }
            }
            var avgA = function(a){ return a.length ? a.reduce(function(s, x){ return s + x; }, 0) / a.length : NaN; };
            var cMae = avgA(cotErrs.slice(-60)), sMae = avgA(slipErrs.slice(-60));
            var confTxt = (isFinite(cMae) || isFinite(sMae))
              ? ("COT MAE ± " + (isFinite(cMae) ? f(cMae, 1) + " °C" : "—") + " · CH₄ Slip MAE ± " + (isFinite(sMae) ? f(sMae, 2) + "%" : "—"))
              : "Calibrating on live plant shifts…";
            var nObs = Math.max(cotErrs.length, slipErrs.length);
            return '<div class="v3a-conf">' + esc(confTxt) + '</div>' +
              '<div class="v3a-sub">Rolling plant MAE (' + Math.min(60, nObs) + ' closed shifts of ' + D.surveys.length + ') · Licensor 970 °C = 100,000 h (C = 20)</div>';
          })() +
        '</div>' +
      '</div>';

    return '<div class="v3a-quals">' + quals.join("") + '</div>' +
      '<div class="v3a-t1"><div class="v3a-list">' + cardsHtml + '</div>' + sideHtml + '</div>';
  }

  function renderTab2(D){
    var v2 = D.v2, curZ = D.curZ, nxtZ = D.nextZ, cot = v2.cot || {}, cur = D.curEntry || {}, nxt = D.nextEntry || {};
    var bNow = burnRate(v2.peak0 || curZ.peak), bPln = burnRate(v2.peak1 || curZ.peak), bAct = burnRate(nxtZ.peak);
    var bed0 = isNum(cur.preRefMin) ? Number(cur.preRefMin) : NaN, bedA = isNum(nxt.preRefMin) ? Number(nxt.preRefMin) : NaN;
    var slipA = isNum(nxt.methaneSlip) ? Number(nxt.methaneSlip) : NaN;
    var cotAbA = isNum(nxt.abCot) ? Number(nxt.abCot) : NaN;
    var vm = state.viewMode;

    function kcard(title, nowV, predV, actV, unit, d){
      var err = isNum(actV) && isNum(predV) ? (actV - predV) : NaN;
      var main = vm === "now" ? (f(nowV, d) + unit)
        : vm === "pred" ? (f(predV, d) + unit)
        : (f(nowV, d) + " → " + f(predV, d));
      var sub = isNum(actV)
        ? ("actual " + f(actV, d) + (isNum(err) ? " · error " + (err >= 0 ? "+" : "") + f(err, d) : ""))
        : "awaiting next survey";
      return '<div class="v3a-k"><span>' + esc(title) + '</span><b class="num">' + main + '</b><i>' + esc(sub) + '</i></div>';
    }

    var kpis = '<div class="v3a-kpis">' +
      kcard("TST peak AB", curZ.ab, v2.peak1, nxtZ.ab, " °C", 0) +
      kcard("TST peak CD", curZ.cd, isNum(curZ.cd) && isNum(v2.peak1) ? Math.min(curZ.cd, v2.peak1) : v2.peak1, nxtZ.cd, " °C", 0) +
      kcard("COT AB", cot.a0, cot.a1, cotAbA, " °C", 0) +
      kcard("CH₄ slip %", v2.slip0, v2.slip1, slipA, " %", 2) +
      kcard("Bed °C", bed0, bed0, bedA, " °C", 0) +
      kcard("Tube life (h life / op. h)", bNow, bPln, bAct, "", 2) +
    '</div>';

    var rows = buildDecisionRows(D);
    var tblHtml = '<table class="v3a-tbl"><thead><tr><th>Value</th><th class="r">Now</th><th class="r">Predicted</th><th class="r">Actual</th><th>Moved by</th><th>Binding limit</th><th>Why, in plain words</th><th class="r">Room left</th></tr></thead><tbody>' +
      rows.map(function(r){
        return '<tr><td class="b">' + esc(r.val) + '</td><td class="r num">' + esc(r.now) + '</td><td class="r num b">' + esc(r.pred) + '</td><td class="r num">' + esc(r.act) + '</td><td>' + esc(r.movedBy) + '</td><td>' + chip(r.code) + '</td><td class="v3a-whycol">' + esc(r.why) + '</td><td class="r num">' + esc(r.room) + '</td></tr>';
      }).join("") + '</tbody></table>';

    var errTst = isNum(nxtZ.peak) && isNum(v2.peak1) ? (nxtZ.peak - v2.peak1) : NaN;
    var errCot = isNum(cotAbA) && isNum(cot.a1) ? (cotAbA - cot.a1) : NaN;
    var errSlip = isNum(slipA) && isNum(v2.slip1) ? (slipA - v2.slip1) : NaN;
    var curDtKey = String(D.curEntry && D.curEntry.dt || "");
    var ledRow = (D.led && D.led.tableRows || []).filter(function(r){ return r.dt === curDtKey || r.dt.replace("T", " ") === curDtKey.replace("T", " "); })[0];
    var fMatch = ledRow && String(ledRow.verdict || "").match(/(\d+)\s*%/);
    var folPct = fMatch ? Number(fMatch[1]) : NaN;
    var learnTxt = !D.nextEntry
      ? "This shift is currently running. Once the next TST survey arrives, actual vs predicted errors will be scored and fed back into model calibration."
      : (isFinite(folPct) && folPct < 50)
        ? ("Unfollowed shift (" + folPct + "% compliance) — excluded from model calibration error. Closed by next TST (" + fmtDt(D.nextEntry.dt) + "): actual peak TST " + f(nxtZ.peak, 0) + " °C vs post-advice target " + f(v2.peak1, 0) + " °C (unfollowed gap " + (isNum(errTst) ? ((errTst >= 0 ? "+" : "") + f(errTst, 1) + " °C") : "—") + "). Model bias only updates on verified shifts (≥ 50% followed).")
        : ("Verified shift (" + (isFinite(folPct) ? folPct + "% followed" : "closed") + " by next TST " + fmtDt(D.nextEntry.dt) + "). Peak TST error: " + (isNum(errTst) ? ((errTst >= 0 ? "+" : "") + f(errTst, 1) + " °C") : "—") +
           " · COT AB error: " + (isNum(errCot) ? ((errCot >= 0 ? "+" : "") + f(errCot, 1) + " °C") : "—") +
           " · CH₄ slip error: " + (isNum(errSlip) ? ((errSlip >= 0 ? "+" : "") + f(errSlip, 2) + " pt") : "—") +
           ". Within-zone burner gain β and peep-hole bias continuously update from verified plant shifts.");

    var shiftBanner = '<div class="v3a-sban">' +
      '<div><b>' + esc(fmtDt(D.curEntry && D.curEntry.dt)) + (D.curEntry && D.curEntry.shift ? " · " + esc(D.curEntry.shift) : "") + '</b>' +
        '<span>' + (D.nextEntry ? (" · closed by next TST " + esc(fmtDt(D.nextEntry.dt))) : " · live shift (awaiting next TST)") + '</span></div>' +
      '<div class="v3a-seg">' +
        [["now","At TST","Values when this TST survey arrived"],["pred","Predicted","Model target after advice"],["vs","Next TST Result","Predicted vs actual when next TST arrived"]].map(function(o){
          return '<button type="button" class="' + (vm === o[0] ? "on" : "") + '" data-v3a-vm="' + o[0] + '" title="' + o[2] + '">' + o[1] + '</button>';
        }).join("") +
      '</div></div>';

    return shiftBanner + kpis +
      '<div class="v3a-fold">' +
        '<div class="v3a-fold-h" data-v3a-fold="why"><div><b>How each prediction was reached</b><span>' + rows.length + ' values · binding limits and plain reasons</span></div><button type="button" class="v3a-fbtn">' + (state.whyTableOpen ? "Hide ▴" : "Show ▾") + '</button></div>' +
        (state.whyTableOpen ? '<div class="v3a-fold-b">' + tblHtml + '</div>' : '') +
      '</div>' +
      '<div class="v3a-fold">' +
        '<div class="v3a-fold-h" data-v3a-fold="learn"><div><b>What the model learnt from this shift</b><span>Prediction error &amp; calibration feedback</span></div><button type="button" class="v3a-fbtn">' + (state.learnOpen ? "Hide ▴" : "Show ▾") + '</button></div>' +
        (state.learnOpen ? '<div class="v3a-fold-b"><p class="v3a-learn">' + esc(learnTxt) + '</p></div>' : '') +
      '</div>';
  }

  function renderTab3(D){
    var dbRows = (D.led.db && D.led.db.rows) || {};
    var tRows = D.led.tableRows || [];
    var nowMs = Date.now();
    var cutMs = state.range === "7d" ? (nowMs - 7 * 86400000) : state.range === "30d" ? (nowMs - 30 * 86400000) : 0;

    /* Read live cumulative totals directly from #auraLedger KPI elements so numbers match 100% */
    var lgNums = $$("#auraLedger .au-lg-t > div").map(function(d){
      return {
        val: ((d.querySelector("b") || {}).textContent || "—").trim(),
        sub: ((d.querySelector("i") || d.querySelector("small") || {}).textContent || "").trim()
      };
    });
    var offVal = lgNums[0] ? lgNums[0].val : "—", offSub = lgNums[0] ? lgNums[0].sub : "";
    var achVal = lgNums[1] ? lgNums[1].val : "—", achSub = lgNums[1] ? lgNums[1].sub : "";
    var realVal = lgNums[2] ? lgNums[2].val : "—", realSub = lgNums[2] ? lgNums[2].sub : "";

    /* Filter rows & compute cumulative series for chart */
    var filtered = tRows.filter(function(r){
      if(!cutMs) return true;
      var ms = Date.parse(String(r.dt || "").replace(" ", "T") + "+05:30");
      return !isFinite(ms) || ms >= cutMs;
    });
    var parseRs = function(s){
      if(!s || s === "—") return 0;
      var neg = /[−-]/.test(s);
      var m = s.match(/([\d,.]+)\s*(Cr|L)?/i);
      if(!m) return 0;
      var v = parseFloat(m[1].replace(/,/g, "")) || 0;
      if(m[2] === "Cr") v *= 1e7; else if(m[2] === "L") v *= 1e5;
      return neg ? -v : v;
    };
    var chrono = filtered.slice().reverse();
    var cOff = 0, cAch = 0, cReal = 0, cLifeH = 0, cFuelCot = 0, cAirTrim = 0, pts = [];
    chrono.forEach(function(r){
      var isRun = /running/i.test(r.verdict);
      var rec = dbRows[r.dt] || dbRows[String(r.dt).replace("T", " ")];
      if(!isRun){
        cOff += parseRs(r.planCash);
        cAch += parseRs(r.achieved);
        cReal += parseRs(r.realInd);
        if(rec && rec.parts && rec.dcs){
          var shH = parseFloat(r.hrs); if(!(shH > 0)) shH = 8;
          var pAir = isNum(rec.parts.air) ? Number(rec.parts.air) : 0;
          var pTot = isNum(rec.rsCash) ? Number(rec.rsCash) : 0;
          cAirTrim += pAir * shH;
          cFuelCot += (pTot - pAir) * shH;
        }
      }
      if(rec && rec.lifeShift && isNum(rec.lifeShift.actualHrs) && isNum(rec.lifeShift.planHrs)){
        cLifeH += Math.max(0, (rec.lifeShift.actualHrs - rec.lifeShift.planHrs) * 4);
      }
      pts.push({ dt:r.dt, o:cOff, a:cAch, r:cReal });
    });
    var lostNum = Math.max(0, cOff - cAch);
    var offBreakSub = "Fuel/COT " + rsFmt(cFuelCot) + " · Air Trim " + rsFmt(cAirTrim);

    /* Store series for Chart.js dual-axis study chart (mounted right after DOM insert) */
    window.__v3AdvChartPts = { pts:pts };
    var svg = pts.length >= 2
      ? '<div class="v3a-cjs-wrap" style="height:295px"><canvas id="v3AdvChartCanvas"></canvas></div>'
      : '<div class="v3-mu s">Not enough shifts in selected range for cumulative chart.</div>';

    var tblRows = filtered.slice(0, 120).map(function(r){
      var stCls = /running/i.test(r.verdict) ? "run" : /no tst|no dcs/i.test(r.verdict) ? "nr" : "ver";
      var stTxt = /running/i.test(r.verdict) ? "running" : /no tst/i.test(r.verdict) ? "no TST" : "verified";
      var rec = dbRows[r.dt] || dbRows[String(r.dt).replace("T", " ")] || {};
      var mainCode = (rec.peak0 >= D.lim) ? "TST-HARD" : (rec.o2 && rec.o2.lowO2 ? "O2-LOW" : (rec.peak0 >= 950 ? "TST-WATCH" : (rec.o2 && !rec.o2.untrusted && rec.o2.from > rec.o2.to + 0.2 ? "AIR-TRIM" : "ECON")));
      var calcO2Txt = (rec.o2 && isNum(rec.o2.from) && !rec.o2.untrusted) ? (f(rec.o2.from, 1) + "%") : "—";
      var lostR = Math.max(0, parseRs(r.planCash) - parseRs(r.achieved));
      return '<tr class="v3a-lrow" data-v3a-pick="' + esc(r.dt) + '">' +
        '<td class="b num">' + esc(r.dtLabel) + '</td>' +
        '<td><span class="v3a-st v3a-st-' + stCls + '">' + stTxt + '</span></td>' +
        '<td class="r num">' + esc(r.planCash) + '</td>' +
        '<td class="r num">' + esc(r.verdict) + '</td>' +
        '<td class="r num g">' + esc(r.achieved) + '</td>' +
        '<td class="r num">' + (stTxt === "verified" ? rsFmt(lostR) : "—") + '</td>' +
        '<td class="r num">' + esc(r.realInd) + '</td>' +
        '<td class="r num">' + (isNum(rec.peak0) ? f(rec.peak0, 0) + " °C" : "—") + '</td>' +
        '<td class="r num">' + calcO2Txt + '</td>' +
        '<td>' + chip(mainCode) + '</td>' +
      '</tr>';
    }).join("");

    return '<div class="v3a-lbar">' +
        '<div class="v3a-seg">' +
          [["all","All shifts (" + tRows.length + ")"],["7d","Last 7 days"],["30d","This month"]].map(function(o){
            return '<button type="button" class="' + (state.range === o[0] ? "on" : "") + '" data-v3a-rng="' + o[0] + '">' + o[1] + '</button>';
          }).join("") +
        '</div>' +
        '<span class="v3-sp"></span><span class="v3-mu s">Click any shift row to inspect its predictions &amp; binding limits in Tab 2.</span>' +
      '</div>' +
      '<div class="v3a-ltiles">' +
        '<div class="v3a-lt"><span>1 · Offered</span><b class="num">' + esc(state.range === "all" ? offVal : rsFmt(cOff)) + '</b><i>' + esc(offBreakSub) + '</i></div>' +
        '<div class="v3a-lt"><span>2 · Achieved</span><b class="num g">' + esc(state.range === "all" ? achVal : rsFmt(cAch)) + '</b><i>' + esc(state.range === "all" ? achSub : "advice followed") + '</i></div>' +
        '<div class="v3a-lt"><span>3 · Lost opportunity</span><b class="num r">' + rsFmt(lostNum) + '</b><i>advice not executed</i></div>' +
        '<div class="v3a-lt"><span>4 · Real (measured)</span><b class="num">' + esc(state.range === "all" ? realVal : rsFmt(cReal)) + '</b><i>' + esc(state.range === "all" ? realSub : "DCS cost, same load") + '</i></div>' +
        '<div class="v3a-lt"><span>Tube life saved (non-cash)</span><b class="num pk">' + f(cLifeH / Math.max(1, filtered.length * 8), 2) + ' h life / op. h</b><i>avg reduction · ' + f(cLifeH, 0) + ' h total tube life saved</i></div>' +
      '</div>' +
      '<div class="v3a-chart">' + svg + '</div>' +
      '<div class="v3a-ltbl-wrap"><table class="v3a-tbl"><thead><tr><th>Shift</th><th>Status</th><th class="r">Offered</th><th class="r">Followed</th><th class="r">Achieved</th><th class="r">Lost</th><th class="r">Real</th><th class="r">Peak TST</th><th class="r">Calc O₂</th><th>Main limit</th></tr></thead><tbody>' + tblRows + '</tbody></table></div>';
  }

  function renderSimpleTab(D){
    var v2 = D.v2, curZ = D.curZ, nxtZ = D.nextZ, cot = v2.cot || {}, o2 = v2.o2 || {}, cur = D.curEntry || {}, nxt = D.nextEntry || {};
    var acts = buildActions(D);
    var burnerActs = acts.filter(function(a){ return a.kind === "burner"; });
    var cutActs = burnerActs.filter(function(a){ return a.cat === "cut"; });
    var takeActs = burnerActs.filter(function(a){ return a.cat === "take"; });
    var fuelAct = acts.filter(function(a){ return a.id === "cot-fuel" || a.id === "cot-hold"; })[0];
    var bNow = burnRate(v2.peak0 || curZ.peak), bPln = burnRate(v2.peak1 || curZ.peak), bAct = burnRate(nxtZ.peak);
    var dTst = isNum(v2.peak0) && isNum(v2.peak1) ? (v2.peak1 - v2.peak0) : NaN;
    var dropPct = (isNum(bNow) && isNum(bPln) && bNow > 0.01) ? Math.round((1 - bPln / bNow) * 100) : 0;
    var hotAfter = isNum(v2.peak1) && v2.peak1 < 950 ? 0 : Math.max(0, Math.round(curZ.nOver950 * 0.5));
    var shiftCash = isNum(v2.rsCash) ? v2.rsCash * 8 : 0;

    /* 1. Two-card 30-second summary: Tube Protection vs Cash Impact */
    var tubeTitle = isNum(v2.peak0) && isNum(v2.peak1)
      ? (dTst <= -1 ? ("Cool peak tube: " + f(v2.peak0, 0) + " → " + f(v2.peak1, 0) + " °C (" + f(dTst, 0) + " °C)") : ("Peak tube steady at " + f(v2.peak0, 0) + " °C"))
      : "Run APC Control to check tube temperatures";
    var tubeSub = isNum(bNow) && isNum(bPln)
      ? ("Tube wear drops from <b>" + f(bNow, 2) + " → " + f(bPln, 2) + " h life / op. h</b>" + (dropPct > 5 ? (" (" + dropPct + "% slower aging)") : "") + " · Hot tubes (≥ 950 °C): <b>" + curZ.nOver950 + " → " + hotAfter + "</b>.")
      : "No TST readings for this shift.";

    var cashTitle = shiftCash >= 500
      ? ("Save " + rsFmt(shiftCash) + " / 8h shift (" + rsFmt(v2.rsCash) + "/h)")
      : "No cash valve saving this shift (₹ 0/h)";
    var cashWhy = o2.untrusted
      ? ("Flue O₂ analyzer reads <b>" + f(o2.from, 1) + "% (faulty)</b> — air-trim cash savings are paused until calibrated. Today's moves are purely for <b>tube-life protection</b>.")
      : (shiftCash >= 500
          ? "Savings come from balancing COT / CH₄ slip and combustion air within safe tube limits."
          : "COT and fuel are already near economic optimum; today's moves focus on cooling hot tubes.");

    var summaryHtml = '<div class="v3s-hero">' +
      '<div class="v3s-card v3s-c-tube">' +
        '<div class="v3s-kicker">1 · Tube Life Protection (Main Goal)</div>' +
        '<div class="v3s-big">' + esc(tubeTitle) + '</div>' +
        '<div class="v3s-desc">' + tubeSub + '</div>' +
      '</div>' +
      '<div class="v3s-card v3s-c-cash">' +
        '<div class="v3s-kicker">2 · Fuel &amp; Feed Cash Savings</div>' +
        '<div class="v3s-big">' + esc(cashTitle) + '</div>' +
        '<div class="v3s-desc">' + cashWhy + '</div>' +
      '</div>' +
    '</div>';

    /* 2. Simple Operator Action Plan (Cut NG vs Light/Add NG + 1-line DCS footer) */
    function simpleCol(cat, head, rows, emptyTxt){
      var inner = rows.length ? (
        '<table class="v3s-tbl"><thead><tr><th>Burner</th><th>What to do</th><th>Why</th></tr></thead><tbody>' +
        rows.map(function(a){
          var whyShort = cat === "cut" ? ("Cools hot tube near " + f(v2.peak0, 0) + " °C") : "Balances heat on cool tube";
          return '<tr><td class="b num">' + esc(a.burner) + '</td><td class="v3a-bact ' + cat + '">' + esc(a.action) + '</td><td class="v3s-mu">' + esc(whyShort) + '</td></tr>';
        }).join("") + '</tbody></table>'
      ) : '<div class="v3s-empty">' + esc(emptyTxt) + '</div>';
      return '<div class="v3s-box v3s-b-' + cat + '"><div class="v3s-bh"><b>' + head + '</b><span>' + rows.length + '</span></div>' + inner + '</div>';
    }

    var dcsFuelTxt = fuelAct ? fuelAct.title : ("Hold COT at AB " + f(cot.a0, 0) + " / CD " + f(cot.c0, 0) + " °C");
    var airAct = acts.filter(function(a){ return a.id === "o2-low" || a.id === "o2-trim" || a.id === "o2-hold" || a.id === "o2-untrusted"; })[0];
    var dcsAirTxt = airAct ? airAct.title : "No combustion air change needed";
    var scSimp = (v2.sc && isNum(v2.sc.val)) ? Number(v2.sc.val) : scValAt(cur, !D.lr.isHist);
    var stkSimp = (v2.aph && isNum(v2.aph.stackT)) ? Number(v2.aph.stackT) : dcsValAt("stackTemp", cur);

    var swLblSimp = (v2 && v2.swingFuel === "ng") ? "DCS FIC-6311 (NG)" : "DCS FI-6301 (Naphtha)";
    var actionsHtml = '<div class="v3s-sec">' +
      '<div class="v3s-sh">What the Operator Should Do This Shift <span>(PSA Off-gas is never pinched)</span></div>' +
      '<div class="v3s-cols">' +
        simpleCol("cut", "▼ CUT NG · Hot Tubes", cutActs, "No hot-tube burner cuts needed this shift.") +
        simpleCol("take", "▲ LIGHT / ADD NG · Cool Tubes", takeActs, cutActs.length ? ("Cool burners already at 100% — heat is balanced on " + swLblSimp + " below.") : "No cool-tube burner increases needed.") +
      '</div>' +
      '<div class="v3s-dcs">' +
        '<div><b>Fuel FI-6301 / COT:</b> ' + esc(dcsFuelTxt) + '</div>' +
        '<div><b>Air FI-2301:</b> ' + esc(dcsAirTxt) + '</div>' +
        '<div><b>S/C (FIC-2402):</b> ' + (isFinite(scSimp) ? (f(scSimp, 2) + " mol/mol" + (v2.sc && v2.sc.low ? " · ⚠ LOW COKING WATCH" : "")) : "—") + ' · <b>Stack Temp (TI-2302):</b> ' + (isFinite(stkSimp) ? (f(stkSimp, 1) + " °C" + (v2.aph && v2.aph.status === "dewpoint" ? " · ⚠ Dew-point" : v2.aph && v2.aph.status === "fouling" ? " · ⚠ APH fouling" : "")) : "—") + '</div>' +
      '</div>' +
    '</div>';

    /* 3. Simple "Did It Work?" Before -> Target -> Next Shift Actual check */
    var curDtKey = String(cur.dt || "");
    var ledRow = (D.led && D.led.tableRows || []).filter(function(r){ return r.dt === curDtKey || r.dt.replace("T", " ") === curDtKey.replace("T", " "); })[0];
    var fMatch = ledRow && String(ledRow.verdict || "").match(/(\d+)\s*%/);
    var folPct = fMatch ? Number(fMatch[1]) : NaN;
    var cotNowAvg = isNum(cot.a0) && isNum(cot.c0) ? (cot.a0 + cot.c0) / 2 : cot.a0;
    var cotPlnAvg = isNum(cot.a1) && isNum(cot.c1) ? (cot.a1 + cot.c1) / 2 : cot.a1;
    var cotActAvg = isNum(nxt.abCot) && isNum(nxt.cdCot) ? (Number(nxt.abCot) + Number(nxt.cdCot)) / 2 : (isNum(nxt.abCot) ? Number(nxt.abCot) : NaN);

    var checkVerdict = !D.nextEntry
      ? "Live shift — when the next shift's TST is saved, this table will automatically show whether the hot tubes cooled down as predicted."
      : (isFinite(folPct) && folPct < 50)
        ? ("Operators followed " + folPct + "% of these burner moves (historical / pre-rollout shift). Because moves were not executed, actual temperatures stayed near starting levels.")
        : ("Operators followed " + (isFinite(folPct) ? folPct + "%" : "the") + " advice — peak tube moved from " + f(v2.peak0, 0) + " °C to " + f(nxtZ.peak, 0) + " °C (model target was " + f(v2.peak1, 0) + " °C).");

    var checkHtml = '<div class="v3s-sec">' +
      '<div class="v3s-sh">Did It Actually Work? <span>(Before → Model Target → Next Shift Actual)</span></div>' +
      '<div class="v3s-check-wrap"><table class="v3s-tbl">' +
        '<thead><tr><th>Parameter</th><th class="r">When TST Came</th><th class="r">Model Target</th><th class="r">Next Shift Actual</th></tr></thead>' +
        '<tbody>' +
          '<tr><td class="b">Peak Tube Temp (TST)</td><td class="r num">' + f(v2.peak0, 0) + ' °C</td><td class="r num g">' + f(v2.peak1, 0) + ' °C</td><td class="r num b">' + (isNum(nxtZ.peak) ? f(nxtZ.peak, 0) + ' °C' : 'Awaiting next TST') + '</td></tr>' +
          '<tr><td class="b">Tube Wear (h life / op. h)</td><td class="r num">' + f(bNow, 2) + '</td><td class="r num g">' + f(bPln, 2) + '</td><td class="r num b">' + (isNum(bAct) ? f(bAct, 2) : '—') + '</td></tr>' +
          '<tr><td class="b">Average COT</td><td class="r num">' + f(cotNowAvg, 0) + ' °C</td><td class="r num">' + f(cotPlnAvg, 0) + ' °C</td><td class="r num">' + (isNum(cotActAvg) ? f(cotActAvg, 0) + ' °C' : '—') + '</td></tr>' +
          '<tr><td class="b">CH₄ Slip</td><td class="r num">' + f(v2.slip0, 2) + ' %</td><td class="r num">' + f(v2.slip1, 2) + ' %</td><td class="r num">' + (isNum(nxt.methaneSlip) ? f(Number(nxt.methaneSlip), 2) + ' %' : '—') + '</td></tr>' +
        '</tbody></table></div>' +
      '<div class="v3s-note">' + esc(checkVerdict) + '</div>' +
    '</div>';

    return summaryHtml + actionsHtml + checkHtml;
  }

  function render(){
    if(window.__auraLedgerMode) return;
    var w = $("#auraReformerWidget"); if(!w) return;
    var root = $("#v3AdvRoot");
    if(!root){
      root = document.createElement("div");
      root.id = "v3AdvRoot";
      var hd = $(".au-head", w);
      if(hd && hd.nextSibling) w.insertBefore(root, hd.nextSibling);
      else w.appendChild(root);
    }
    var D = loadData();
    var actCnt = buildActions(D).filter(function(a){ return !a.hold; }).length;
    var tabs = [
      ["actions", "1 · Actions to be Taken", actCnt + " to do"],
      ["why", "2 · Shift Predictions & Logic", buildDecisionRows(D).length + " parameters"],
      ["ledger", "3 · Cumulative Savings", D.surveys.length + " shifts"],
      ["simple", "★ Simple View", "preview"]
    ];
    var nav = '<div class="v3a-tabs" role="tablist">' + tabs.map(function(t){
      return '<button type="button" role="tab" class="' + (state.tab === t[0] ? "on" : "") + '" data-v3a-tab="' + t[0] + '">' +
        '<b>' + t[1] + '</b><span>' + t[2] + '</span></button>';
    }).join("") + '</div>';

    var bodyHtml = state.tab === "actions" ? renderTab1(D)
      : state.tab === "why" ? renderTab2(D)
      : state.tab === "simple" ? renderSimpleTab(D)
      : renderTab3(D);

    root.innerHTML = nav + '<div class="v3a-body">' + bodyHtml + '</div>';
    syncHeaderPicker(D);
    if(state.tab === "ledger") bindLedgerHover();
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

  function bindLedgerHover(){
    var canvas = $("#v3AdvChartCanvas");
    var cfg = window.__v3AdvChartPts;
    if(!canvas || !cfg || !cfg.pts || cfg.pts.length < 2 || typeof window.Chart !== "function") return;
    if(window.__v3AdvChartInst){ try{ window.__v3AdvChartInst.destroy(); }catch(e){} window.__v3AdvChartInst = null; }
    var pts = cfg.pts;
    var isDark = !document.body.classList.contains("light-theme");
    var gridCol = isDark ? "rgba(148,163,184,0.14)" : "rgba(15,23,42,0.08)";
    var zeroCol = isDark ? "rgba(226,232,240,0.42)" : "rgba(15,23,42,0.35)";
    var txtCol = isDark ? "#94A3B8" : "#475569";
    var labels = pts.map(function(p){ return fmtDt(p.dt); });
    window.__v3AdvChartInst = new window.Chart(canvas.getContext("2d"), {
      type: "line",
      data: {
        labels: labels,
        datasets: [
          {
            label: "Offered (Left ₹)",
            data: pts.map(function(p){ return p.o; }),
            yAxisID: "y",
            borderColor: "#64748B",
            backgroundColor: "rgba(100,116,139,0.07)",
            borderDash: [6, 4],
            borderWidth: 2,
            fill: true,
            pointRadius: 0,
            pointHoverRadius: 4.5,
            tension: 0.2
          },
          {
            label: "Real Measured (Left ₹)",
            data: pts.map(function(p){ return p.r; }),
            yAxisID: "y",
            borderColor: "#F37021",
            backgroundColor: "rgba(243,112,33,0.08)",
            borderWidth: 2.2,
            fill: false,
            pointRadius: 0,
            pointHoverRadius: 4.5,
            tension: 0.15
          },
          {
            label: "Achieved (Right ₹)",
            data: pts.map(function(p){ return p.a; }),
            yAxisID: "y1",
            borderColor: "#15803D",
            backgroundColor: "rgba(21,128,61,0.12)",
            borderWidth: 2.4,
            fill: true,
            stepped: true,
            pointRadius: 0,
            pointHoverRadius: 5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 220 },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: {
            position: "top",
            align: "start",
            labels: {
              usePointStyle: true,
              boxWidth: 8,
              boxHeight: 8,
              padding: 16,
              color: txtCol,
              font: { family: "Inter, system-ui, sans-serif", size: 12, weight: "600" }
            }
          },
          tooltip: {
            backgroundColor: "rgba(15,23,42,0.95)",
            titleColor: "#E2E8F0",
            bodyColor: "#F8FAFC",
            borderColor: "rgba(148,163,184,0.28)",
            borderWidth: 1,
            padding: 10,
            titleFont: { family: "Inter, system-ui, sans-serif", size: 11.5, weight: "700" },
            bodyFont: { family: "Inter, system-ui, sans-serif", size: 12 },
            callbacks: {
              label: function(ctx){ return " " + ctx.dataset.label.replace(/\s*\(.*?\)/, "") + ": " + rsFmt(ctx.parsed.y); }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              color: txtCol,
              maxTicksLimit: 9,
              maxRotation: 0,
              font: { family: "Inter, system-ui, sans-serif", size: 11 },
              callback: function(val){ var s = this.getLabelForValue(val); return s ? s.slice(0, 6) : ""; }
            }
          },
          y: {
            type: "linear",
            position: "left",
            title: { display: true, text: "Offered & Real (₹)", color: txtCol, font: { family: "Inter, system-ui, sans-serif", size: 11, weight: "600" } },
            grid: {
              color: function(ctx){ return ctx.tick && Math.abs(ctx.tick.value) < 1 ? zeroCol : gridCol; },
              lineWidth: function(ctx){ return ctx.tick && Math.abs(ctx.tick.value) < 1 ? 1.4 : 1; }
            },
            ticks: {
              color: txtCol,
              font: { family: "Inter, system-ui, sans-serif", size: 11 },
              callback: function(v){ return Math.abs(v) < 1 ? "₹ 0" : rsFmt(v); }
            }
          },
          y1: {
            type: "linear",
            position: "right",
            beginAtZero: true,
            title: { display: true, text: "Achieved (₹)", color: "#15803D", font: { family: "Inter, system-ui, sans-serif", size: 11, weight: "600" } },
            grid: { drawOnChartArea: false },
            ticks: {
              color: "#15803D",
              font: { family: "Inter, system-ui, sans-serif", size: 11, weight: "600" },
              callback: function(v){ return v === 0 ? "₹ 0" : rsFmt(v); }
            }
          }
        }
      }
    });
  }

  document.addEventListener("click", function(e){
    var t = e.target; if(!t || !t.closest) return;
    var tb = t.closest("[data-v3a-tab]");
    if(tb){ state.tab = tb.getAttribute("data-v3a-tab"); render(); return; }
    var wb = t.closest("[data-v3a-why]");
    if(wb){ var k = wb.getAttribute("data-v3a-why"); state.openWhy[k] = !state.openWhy[k]; render(); return; }
    var sb = t.closest("[data-v3a-skip]");
    if(sb){
      var sk = sb.getAttribute("data-v3a-skip"), map = getSkips();
      if(map[sk]){ delete map[sk]; saveSkips(map); render(); return; }
      var why = window.prompt("Reason this move could not be done (e.g. tip pressure, flame, maintenance):", "flame / tip limit");
      if(why !== null){ map[sk] = why.trim() || "operator hold"; saveSkips(map); render(); }
      return;
    }
    var vm = t.closest("[data-v3a-vm]");
    if(vm){ state.viewMode = vm.getAttribute("data-v3a-vm"); render(); return; }
    var fl = t.closest("[data-v3a-fold]");
    if(fl){
      var fk = fl.getAttribute("data-v3a-fold");
      if(fk === "why") state.whyTableOpen = !state.whyTableOpen;
      else if(fk === "learn") state.learnOpen = !state.learnOpen;
      savePrefs(); render(); return;
    }
    var rn = t.closest("[data-v3a-rng]");
    if(rn){ state.range = rn.getAttribute("data-v3a-rng"); render(); return; }
    var pk = t.closest("[data-v3a-pick]");
    if(pk){
      var dt = pk.getAttribute("data-v3a-pick");
      state.tab = "why";
      if(typeof window.auraPickSurvey === "function") window.auraPickSurvey(dt);
      setTimeout(render, 250);
      return;
    }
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
        if(insideRoot) return;
        clearTimeout(tmr);
        tmr = setTimeout(render, 140);
      }).observe(w, { childList:true, subtree:true });
    }
  }

  window.v3AdvisorRender = render;
  window.addEventListener("load", function(){ setTimeout(install, 600); setTimeout(install, 2500); });
  setTimeout(install, 1400);
})();
