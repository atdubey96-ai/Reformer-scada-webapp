/* ==========================================================================
   HGU-3 Reformer — Unified Licensor Tube Life Burn-Rate Model (v2.html only)
   Basis: 970 °C (or Admin tmtLimit) = 100,000 design hours (C = 20).
   Metric: Design-equivalent hours consumed per operating hour (hr / hr).
     - 970 °C => 1.00 hr/hr (8.0 design-h per 8-hr shift)
     - 960 °C => 0.55 hr/hr (4.4 design-h per 8-hr shift)
     - 950 °C => 0.30 hr/hr (2.4 design-h per 8-hr shift)
     - 980 °C => 1.79 hr/hr (14.3 design-h per 8-hr shift)
   ========================================================================== */
(function(){
  "use strict";
  if(typeof window === "undefined" || !document.body || document.body.getAttribute("data-v3-shell") !== "1") return;

  var C = 20, DESIGN_H = 100000, PER_PH = 4;
  var Z = [["abBot","AB Bottom"],["abTop","AB Top"],["cdBot","CD Bottom"],["cdTop","CD Top"]];
  var FIL = { ch:"AB", lv:"both", ph:0 }, LAST = null;

  function getLim(){
    try{
      var t = JSON.parse(localStorage.getItem("tubeLifeInputsV1") || "null");
      var n = Number(t && t.tmtLimit);
      if(isFinite(n) && n > 600) return n;
    }catch(e){}
    return 970;
  }
  function getDesignH(){
    try{
      var t = JSON.parse(localStorage.getItem("tubeLifeInputsV1") || "null");
      var n = Number(t && t.designLife);
      if(isFinite(n) && n >= 10000) return n;
    }catch(e){}
    return DESIGN_H;
  }
  function getP(){
    var lim = getLim(), dh = getDesignH();
    return (lim + 273.15) * (C + Math.log(dh) / Math.LN10);
  }
  function tr(T){
    if(!isFinite(T) || T <= 300) return Infinity;
    return Math.pow(10, Math.min(12, getP() / (T + 273.15) - C));
  }
  function burnRate(T){
    var r = tr(T);
    return isFinite(r) && r > 0 ? getDesignH() / r : 0;
  }
  function getStartStr(){
    try{
      var t = JSON.parse(localStorage.getItem("tubeLifeInputsV1") || "null");
      if(t && t.serviceStart && /^\d{4}-\d{2}-\d{2}/.test(String(t.serviceStart))) return String(t.serviceStart).slice(0, 10);
    }catch(e){}
    return "2026-09-04";
  }
  function getStartMs(){
    var ms = Date.parse(getStartStr() + "T00:00:00+05:30");
    return isFinite(ms) ? ms : Date.parse("2026-09-04T00:00:00+05:30");
  }
  function fmtDateShort(ms){ return new Date(ms).toLocaleDateString("en-GB", { day:"2-digit", month:"short" }); }
  function fmtDateFull(ms){ return new Date(ms).toLocaleDateString("en-GB", { day:"2-digit", month:"short", year:"numeric" }); }
  function isNum(v){ return v !== null && v !== undefined && v !== "" && typeof v !== "boolean" && isFinite(Number(v)); }
  function f(v, d){ return isNum(v) ? Number(v).toLocaleString("en-IN", { minimumFractionDigits:d || 0, maximumFractionDigits:d || 0 }) : "—"; }
  function esc(s){ return String(s == null ? "" : s).replace(/[&<>"]/g, function(c){ return { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]; }); }
  function med(a){ a = a.filter(isFinite).slice().sort(function(x, y){ return x - y; }); return a.length ? a[Math.floor(a.length / 2)] : NaN; }
  function tms(dt){ var t = Date.parse(String(dt).replace(" ", "T") + (/[+Z]/.test(String(dt).slice(10)) ? "" : "+05:30")); return isFinite(t) ? t : NaN; }
  function lbl(k){ return Z[Math.floor(k / 15)][1] + " PH" + (k % 15 + 1); }

  function temps(e){
    var pr = null;
    try{ pr = cuboidAiBuildProfileFromEntry(e); }catch(x){}
    if(!pr || !pr.zones) return null;
    var out = [];
    Z.forEach(function(z){
      var v = ((pr.zones[z[0]] && pr.zones[z[0]].values) || []).map(Number).map(function(t){ return t > 700 && t < 1100 ? t : NaN; });
      var zm = med(v);
      for(var i = 0; i < 15; i++){
        var nb = [];
        for(var q = i - 2; q <= i + 2; q++) if(q !== i && isFinite(v[q])) nb.push(v[q]);
        var nm = med(nb), t = v[i];
        if(!isFinite(t)) t = isFinite(nm) ? nm : zm;
        else if(isFinite(nm) && t - nm > 40) t = nm;
        out.push(t);
      }
    });
    return out.some(isFinite) ? out : null;
  }

  function compute(){
    var START = getStartMs(), dh = getDesignH(), L = [];
    try{ L = cuboidGetSortedTempEntries() || []; }catch(e){}
    var nowT = Date.now() + 10 * 60000;
    L = L.filter(function(e){ var t = e && e.dt ? tms(e.dt) : NaN; return isFinite(t) && t <= nowT; })
         .sort(function(a, b){ return tms(a.dt) - tms(b.dt); });
    var S = L.map(function(e){ return { e:e, t:tms(e.dt), T:temps(e) }; }).filter(function(x){ return x.T; });
    var first = S.filter(function(x){ return x.t >= START; })[0];
    if(!first) return null;
    var prev = S.filter(function(x){ return x.t < START; }).pop();
    var seq = [{ t:START, T:(prev || first).T, e:(prev || first).e, lead:true }].concat(S.filter(function(x){ return x.t >= START; }));
    var usedH = new Array(60).fill(0), rows = [], hist = [], now = Date.now(), elapsedH = 0;
    seq.forEach(function(x, i){
      var t0 = Math.max(START, x.t), t1 = Math.min(now, i + 1 < seq.length ? seq[i + 1].t : now);
      var h = Math.max(0, (t1 - t0) / 3600000);
      if(!(h > 0)) return;
      elapsedH += h;
      var br = x.T.map(function(T){ return isFinite(T) ? burnRate(T) : 0; });
      var duH = br.map(function(r){ return h * r; });
      duH.forEach(function(d, k){ usedH[k] += d; });
      var wk = 0;
      duH.forEach(function(d, k){ if(d > duH[wk]) wk = k; });
      var avgUsedH = duH.reduce(function(a, b){ return a + b; }, 0) / 60;
      var peakT = Math.max.apply(null, x.T.filter(isFinite));
      rows.push({
        dt: x.lead ? "Startup" : x.e.dt,
        shift: x.lead ? "" : x.e.shift,
        h: h, peak: peakT,
        peakBr: isFinite(peakT) ? burnRate(peakT) : 0,
        avgH: avgUsedH, worst: wk, worstH: duH[wk], worstBr: br[wk]
      });
      hist.push({ t0:t0, t:t1, elH:elapsedH, uH:usedH.slice(), br:br.slice(), T:x.T.slice() });
    });
    var Tl = seq[seq.length - 1].T;
    var brNow = Tl.map(function(T){ return isFinite(T) ? burnRate(T) : 0; });
    return { usedH:usedH, brNow:brNow, Tl:Tl, rows:rows, hist:hist, elapsedH:elapsedH, dh:dh, lim:getLim(), START:START };
  }

  /* Heatmap color scaled directly around 1.00 hr/hr licensor limit (0.0 green -> 0.30 watch amber -> 1.00+ red) */
  function brColor(r){
    if(r >= 1.0) return "#f87171";
    if(r >= 0.6) return "#fb923c";
    if(r >= 0.3) return "#fbbf24";
    return "#34d399";
  }

  window.tluFilter = function(k, v){ FIL[k] = k === "ph" ? Number(v) : v; drawPair(); };

  function drawPair(){
    var box = document.getElementById("tluPair"); if(!box || !LAST) return;
    var R = LAST, H = R.hist, uH = R.usedH, dh = R.dh;
    if(!H || !H.length) return;
    var zis = (FIL.ch === "AB" ? [0, 1] : [2, 3]).filter(function(zi){ return FIL.lv === "both" || (FIL.lv === "bot" ? zi % 2 === 0 : zi % 2 === 1); });
    var ks = []; zis.forEach(function(zi){ for(var i = 0; i < 15; i++) if(!FIL.ph || FIL.ph === i + 1) ks.push(zi * 15 + i); });
    var hot = ks.slice().sort(function(a, b){ return uH[b] - uH[a]; }).slice(0, 3);
    var cols = ["#EF4444", "#F97316", "#7C3AED"];
    var fills = ["rgba(239,68,68,0.08)", "rgba(249,115,22,0.06)", "rgba(124,58,237,0.06)"];

    box.innerHTML =
      '<div class="tlu-g">' +
        '<div class="v3a-cjs-card"><div class="tlu-s">Cumulative design hours used vs 1:1 licensor pace (of ' + f(dh, 0) + ' h)</div><div class="v3a-cjs-wrap" style="height:290px"><canvas id="tluCumCanvas"></canvas></div></div>' +
        '<div class="v3a-cjs-card"><div class="tlu-s">Hours of tube life used per hour of plant operation</div><div class="v3a-cjs-wrap" style="height:290px"><canvas id="tluBurnCanvas"></canvas></div></div>' +
      '</div>';

    if(typeof window.Chart !== "function") return;
    if(window.__tluCumInst){ try{ window.__tluCumInst.destroy(); }catch(e){} window.__tluCumInst = null; }
    if(window.__tluBurnInst){ try{ window.__tluBurnInst.destroy(); }catch(e){} window.__tluBurnInst = null; }

    var isDark = !document.body.classList.contains("light-theme");
    var gridCol = isDark ? "rgba(148,163,184,0.14)" : "rgba(15,23,42,0.08)";
    var txtCol = isDark ? "#94A3B8" : "#475569";

    var labels = H.map(function(p){
      var d = new Date(p.t);
      return d.toLocaleDateString("en-GB", { day:"2-digit", month:"short" }) + " " + d.toTimeString().slice(0, 5);
    });

    /* Chart 1: Cumulative Design Hours Used vs 1:1 Licensor Pace */
    var cumDatasets = [
      {
        label: "1:1 Licensor Pace (" + R.lim + " °C)",
        data: H.map(function(p){ return Number(p.elH.toFixed(1)); }),
        borderColor: "#DC2626",
        borderDash: [6, 4],
        borderWidth: 1.8,
        fill: false,
        pointRadius: 0,
        pointHoverRadius: 4,
        tension: 0
      }
    ];
    hot.forEach(function(k, j){
      cumDatasets.push({
        label: lbl(k) + " (" + f(uH[k], 0) + " h)",
        data: H.map(function(p){ return Number((p.uH[k] || 0).toFixed(1)); }),
        borderColor: cols[j],
        backgroundColor: fills[j],
        borderWidth: 2.3,
        fill: j === 0,
        pointRadius: 0,
        pointHoverRadius: 4.5,
        tension: 0.2
      });
    });
    if(ks.length > 3){
      cumDatasets.push({
        label: "Selection Median",
        data: H.map(function(p){ return Number((med(ks.map(function(k){ return p.uH[k]; })) || 0).toFixed(1)); }),
        borderColor: "#64748B",
        borderDash: [3, 3],
        borderWidth: 1.6,
        fill: false,
        pointRadius: 0,
        pointHoverRadius: 4,
        tension: 0.2
      });
    }

    var cumCanvas = document.getElementById("tluCumCanvas");
    if(cumCanvas){
      window.__tluCumInst = new window.Chart(cumCanvas.getContext("2d"), {
        type: "line",
        data: { labels: labels, datasets: cumDatasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 220 },
          interaction: { mode: "index", intersect: false },
          plugins: {
            legend: {
              position: "bottom",
              align: "start",
              labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 12, color: txtCol, font: { family:"Inter, system-ui, sans-serif", size:11.5, weight:"600" } }
            },
            tooltip: {
              backgroundColor: "rgba(15,23,42,0.95)",
              titleColor: "#E2E8F0",
              bodyColor: "#F8FAFC",
              borderColor: "rgba(148,163,184,0.28)",
              borderWidth: 1,
              padding: 10,
              callbacks: {
                label: function(ctx){ return " " + ctx.dataset.label.replace(/\s*\(\d.*?\)/, "") + ": " + f(ctx.parsed.y, 0) + " h (" + f(ctx.parsed.y / dh * 100, 2) + "%)"; }
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: {
                color: txtCol, maxTicksLimit: 7, maxRotation: 0,
                font: { family:"Inter, system-ui, sans-serif", size:11 },
                callback: function(val){ var s = this.getLabelForValue(val); return s ? s.slice(0, 6) : ""; }
              }
            },
            y: {
              beginAtZero: true,
              title: { display: true, text: "Design Hours Used (h)", color: txtCol, font: { family:"Inter, system-ui, sans-serif", size:11, weight:"600" } },
              grid: { color: gridCol },
              ticks: { color: txtCol, font: { family:"Inter, system-ui, sans-serif", size:11 }, callback: function(v){ return f(v, 0) + " h"; } }
            }
          }
        }
      });
    }

    /* Chart 2: Tube Life Burn Rate per Operating Hour (hr / hr) */
    var burnDatasets = [
      {
        label: "1.00 h life / op. h (" + R.lim + " °C Limit)",
        data: H.map(function(){ return 1.0; }),
        borderColor: "#DC2626",
        borderDash: [6, 4],
        borderWidth: 1.6,
        fill: false,
        pointRadius: 0,
        pointHoverRadius: 0
      },
      {
        label: "0.30 h life / op. h (950 °C Watch)",
        data: H.map(function(){ return 0.30; }),
        borderColor: "#D97706",
        borderDash: [4, 4],
        borderWidth: 1.3,
        fill: false,
        pointRadius: 0,
        pointHoverRadius: 0
      }
    ];
    hot.forEach(function(k, j){
      burnDatasets.push({
        label: lbl(k) + " (" + f(R.brNow[k], 2) + " h life / op. h)",
        _phIdx: k,
        data: H.map(function(p){ return isFinite(p.br[k]) ? Number(p.br[k].toFixed(3)) : null; }),
        borderColor: cols[j],
        backgroundColor: fills[j],
        borderWidth: 2,
        fill: false,
        pointRadius: 0,
        pointHoverRadius: 4.5,
        tension: 0.18
      });
    });

    var burnCanvas = document.getElementById("tluBurnCanvas");
    if(burnCanvas){
      window.__tluBurnInst = new window.Chart(burnCanvas.getContext("2d"), {
        type: "line",
        data: { labels: labels, datasets: burnDatasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 220 },
          interaction: { mode: "index", intersect: false },
          plugins: {
            legend: {
              position: "bottom",
              align: "start",
              labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 12, color: txtCol, font: { family:"Inter, system-ui, sans-serif", size:11.5, weight:"600" } }
            },
            tooltip: {
              backgroundColor: "rgba(15,23,42,0.95)",
              titleColor: "#E2E8F0",
              bodyColor: "#F8FAFC",
              borderColor: "rgba(148,163,184,0.28)",
              borderWidth: 1,
              padding: 10,
              filter: function(item){ return item.datasetIndex >= 2; },
              callbacks: {
                label: function(ctx){
                  var k = ctx.dataset._phIdx, p = H[ctx.dataIndex];
                  var tStr = (p && p.T && isFinite(p.T[k])) ? (" (" + f(p.T[k], 0) + " °C)") : "";
                  return " " + lbl(k) + ": " + f(ctx.parsed.y, 2) + " h life / op. h" + tStr;
                }
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: {
                color: txtCol, maxTicksLimit: 7, maxRotation: 0,
                font: { family:"Inter, system-ui, sans-serif", size:11 },
                callback: function(val){ var s = this.getLabelForValue(val); return s ? s.slice(0, 6) : ""; }
              }
            },
            y: {
              beginAtZero: true,
              suggestedMax: 1.2,
              title: { display: true, text: "Hours tube life used / operating hour", color: txtCol, font: { family:"Inter, system-ui, sans-serif", size:11, weight:"600" } },
              grid: { color: gridCol },
              ticks: { color: txtCol, font: { family:"Inter, system-ui, sans-serif", size:11 }, callback: function(v){ return f(v, 2); } }
            }
          }
        }
      });
    }
  }

  function renderV3TubeLife(){
    var host0 = document.getElementById("tubeLifeUsage");
    if(!host0){
      var tc = document.getElementById("tube-life-card");
      if(!tc) return;
      tc.insertAdjacentHTML("beforebegin", '<div id="tubeLifeUsage"></div>');
      host0 = document.getElementById("tubeLifeUsage");
    }
    if(!document.getElementById("tluMain")){
      host0.innerHTML = '<div class="tlu"><div id="tluMain"></div><details id="tluDesign"><summary>Tube design basis (creep) · TMT limit, hoop stress, design inputs</summary></details></div>';
    }
    var dz = document.getElementById("tluDesign"), tcard = document.getElementById("tube-life-card");
    if(dz && tcard && tcard.parentNode !== dz) dz.appendChild(tcard);
    var main = document.getElementById("tluMain"); if(!main) return;

    var startVal = getStartStr(), startShort = fmtDateShort(getStartMs()), startFull = fmtDateFull(getStartMs());
    var datePickerHtml = '<label style="display:inline-flex;align-items:center;gap:6px;margin-left:10px;font-size:11.5px;font-weight:600;">Tube Replaced: <input type="date" id="tluStartDate" value="' + esc(startVal) + '" onchange="window.tluSetReplacementDate(this.value)" style="border:1px solid var(--v3-bd,#cbd5e1);border-radius:6px;padding:2px 6px;font-size:11.5px;"></label>';
    var R = compute(); LAST = R;
    if(!R){
      main.innerHTML = '<div class="tlu-h">Tube life usage &amp; burn rate ' + datePickerHtml + '</div><div class="tlu-n">No TST survey since tube replacement (' + esc(startFull) + ') yet.</div>';
      return;
    }

    var uH = R.usedH, br = R.brNow, dh = R.dh;
    var wk = 0; br.forEach(function(v, k){ if(v > br[wk]) wk = k; });
    var wu = 0; uH.forEach(function(v, k){ if(v > uH[wu]) wu = k; });
    var avgBr = br.reduce(function(a, b){ return a + b; }, 0) / 60;
    var avgUsedH = uH.reduce(function(a, b){ return a + b; }, 0) / 60;
    var overCount = br.filter(function(v){ return v > 1.0; }).length;
    var watchCount = br.filter(function(v){ return v >= 0.30 && v <= 1.0; }).length;
    var remH = Math.max(0, dh - uH[wu]);
    var yrsAtPace = br[wk] > 0 ? remH / (8760 * br[wk]) : 99;
    var bankedH = R.elapsedH - uH[wu];
    var brTone = br[wk] >= 1.0 ? "#ef4444" : (br[wk] >= 0.6 ? "#f97316" : (br[wk] >= 0.3 ? "#d97706" : "#15803d"));

    var tiles = '<div class="tlu-t tlu-t2">' +
      '<div><span>Worst tube life usage rate</span><b style="color:' + brTone + '">' + f(br[wk], 2) + ' h life / op. h</b><i>' + esc(lbl(wk)) + ' (' + f(R.Tl[wk], 0) + ' °C) · hours of tube life used per hour of plant operation</i></div>' +
      '<div><span>Cumulative tube life used (worst)</span><b>' + f(uH[wu], 0) + ' h <small style="font-size:12px;opacity:.65">/ ' + f(dh, 0) + ' h</small></b><i>' + esc(lbl(wu)) + ' · ' + f(uH[wu] / dh * 100, 2) + '% · ' + (bankedH >= 0 ? '+' + f(bankedH, 0) + ' h banked' : f(Math.abs(bankedH), 0) + ' h over') + '</i></div>' +
    '</div>';

    var hm = '<div class="tlu-hm">' + Z.map(function(z, zi){
      var c = "";
      for(var i = 0; i < 15; i++){
        var k = zi * 15 + i;
        c += '<div class="tlu-c" style="background:' + brColor(br[k]) + '" title="' + esc(lbl(k)) + ': ' + f(br[k], 2) + ' h tube life used per hour of plant operation · TST ' + f(R.Tl[k], 0) + ' °C · Used ' + f(uH[k], 0) + ' / ' + f(dh, 0) + ' h since ' + esc(startShort) + '"><b>' + (i + 1) + '</b><small>' + f(br[k], 2) + '</small></div>';
      }
      return '<div class="tlu-r"><span>' + z[1] + '</span>' + c + '</div>';
    }).join("") + '<div class="tlu-n">Cell = <b>hours of tube life used per hour of plant operation</b> (green &lt;0.30 · amber 0.30–0.60 · orange 0.60–1.00 · red &gt;1.00 = above ' + R.lim + ' °C). Hover any cell for cumulative hours used.</div></div>';

    var fast = br.map(function(v, k){ return [v, k]; }).sort(function(a, b){ return b[0] - a[0]; }).slice(0, 8);
    var focus = '<table class="tlu-tb"><tr><th>Peep hole</th><th>TST now</th><th>Tube life used (h life / op. h)</th><th>Used / 8h shift</th><th>Burners facing</th></tr>' +
      fast.map(function(x){
        var k = x[1], r = x[0], zi = Math.floor(k / 15), ph = k % 15 + 1, walls = zi < 2 ? "A / B" : "C / D", rowsTxt = zi % 2 ? "rows 4–6" : "rows 1–3";
        return '<tr><td>' + esc(lbl(k)) + '</td><td>' + f(R.Tl[k], 0) + ' °C</td><td style="font-weight:700;color:' + brColor(r) + '">' + f(r, 2) + ' h life / op. h</td><td>' + f(r * 8, 1) + ' h</td><td>' + walls + ' · ' + rowsTxt + ' · B' + Math.max(1, ph - 1) + '–B' + Math.min(15, ph + 1) + '</td></tr>';
      }).join("") + '</table><div class="tlu-n">1.00 h tube life / operating h = exact Licensor design pace (' + R.lim + ' °C = ' + f(dh, 0) + ' h). Cutting firing on these burners directly reduces tube life used per hour of plant operation.</div>';

    var tbl = '<details><summary>Per survey (hours of tube life used in each interval)</summary><div class="tlu-sc"><table class="tlu-tb"><tr><th>Survey</th><th>Run hrs</th><th>Peak TST</th><th>Peak (h life / op. h)</th><th>Avg used (h)</th><th>Worst tube used (h)</th></tr>' +
      R.rows.slice().reverse().map(function(r){
        return '<tr><td>' + esc(String(r.dt).replace("T", " ").slice(0, 16)) + (r.shift ? " · " + esc(r.shift) : "") + '</td><td>' + f(r.h, 1) + ' h</td><td>' + f(r.peak, 0) + ' °C</td><td>' + f(r.peakBr, 2) + ' h life / op. h</td><td>' + f(r.avgH, 2) + ' h</td><td>' + esc(lbl(r.worst)) + ' · ' + f(r.worstH, 2) + ' h</td></tr>';
      }).join("") + '</table></div></details>';

    function sel(k, opts){ return '<select onchange="window.tluFilter(\'' + k + '\', this.value)">' + opts.map(function(o){ return '<option value="' + o[0] + '"' + (String(FIL[k]) === String(o[0]) ? " selected" : "") + '>' + o[1] + '</option>'; }).join("") + '</select>'; }

    main.innerHTML =
      '<div class="tlu-h">Tube life used per hour of plant operation <small>Licensor basis: ' + R.lim + ' °C = ' + f(dh, 0) + ' h (1.00 h life / op. h) · Paralloy H39 WM · Since ' + esc(startShort) + ' (' + f(R.elapsedH, 0) + ' run-h)</small>' + datePickerHtml + '</div>' +
      tiles +
      '<div class="tlu-s">Live tube life used by peep hole (hours tube life used per hour of plant operation)</div>' + hm +
      '<div class="tlu-f"><b>Tube life trends over time</b>' +
        sel("ch", [["AB","AB chamber"],["CD","CD chamber"]]) +
        sel("lv", [["both","Bottom + Top"],["bot","Bottom"],["top","Top"]]) +
        sel("ph", [[0,"All peep holes"]].concat([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15].map(function(n){ return [n, "PH " + n]; }))) +
      '</div><div id="tluPair"></div>' +
      '<div class="tlu-s">Highest tube life usage now (hours tube life used per hour of plant operation)</div>' + focus + tbl;
    drawPair();
    window.__v3TubeLifeSummary = { worstLbl:lbl(wk), worstBr:br[wk], worstUsedH:uH[wu], dh:dh, remYrs:Math.min(99, yrsAtPace), bankedH:bankedH, avgBr:avgBr };
  }

  /* Enhance Advisor Tube Life KPI tile & Goals row to display unified hr/hr burn-rate impact */
  function syncAdvisorTubeLife(){
    var w = document.getElementById("auraReformerWidget"); if(!w) return;
    var bCur = NaN, bPln = NaN, shCur = NaN, shPln = NaN;
    var fo = window.__furnaceOptLast;
    if(fo && fo.cur && fo.plan){
      var pCur = Number((fo.cur.e && fo.cur.e.peak) || fo.cur.peak);
      var pPln = Number((fo.plan.e && fo.plan.e.peak) || fo.plan.peak);
      if(isFinite(pCur) && isFinite(pPln)){
        bCur = burnRate(pCur); bPln = burnRate(pPln);
        shCur = bCur * 8; shPln = bPln * 8;
      }
    }
    var tiles = w.querySelectorAll(".au-tile");
    tiles.forEach(function(tile){
      var sp = tile.querySelector("span");
      if(!sp || !/tube life/i.test(sp.textContent || "")) return;
      var b = tile.querySelector("b"), i = tile.querySelector("i");
      if((!isFinite(bCur) || !isFinite(bPln)) && i){
        var m = (i.textContent || "").match(/([\d.]+)\s*h\s*\(plan\s*([\d.]+)\s*h\)/i);
        if(m){ shCur = Number(m[1]); shPln = Number(m[2]); bCur = shCur / 8; bPln = shPln / 8; }
      }
      if(!isFinite(bCur) || !isFinite(bPln)) return;
      var savedH = shCur - shPln;
      var wantB = f(bCur, 2) + " → " + f(bPln, 2) + " h life / op. h";
      var wantI = f(shCur, 1) + " → " + f(shPln, 1) + " h / 8h shift (" + (savedH >= 0 ? "+" + f(savedH, 1) + " h saved" : f(savedH, 1) + " h") + ")";
      if(b && b.textContent !== wantB) b.textContent = wantB;
      if(i && i.textContent !== wantI) i.textContent = wantI;
    });
    if(!isFinite(bCur) || !isFinite(bPln)) return;
    var savedH = shCur - shPln;
    var rows = w.querySelectorAll(".au-goals tr");
    rows.forEach(function(tr){
      var tds = tr.querySelectorAll("td");
      if(tds.length >= 5 && /tube life/i.test(tds[1].textContent || "")){
        var w2 = f(bCur, 2) + " h life / op. h", w3 = "≤ 1.00 h life / op. h (" + getLim() + " °C)", w4 = f(bPln, 2) + " h life / op. h";
        var w5 = (savedH >= 0 ? "+" + f(savedH, 1) : f(savedH, 1)) + " h / 8h";
        if(tds[2].textContent !== w2) tds[2].textContent = w2;
        if(tds[3].textContent !== w3) tds[3].textContent = w3;
        if(tds[4].textContent !== w4) tds[4].textContent = w4;
        if(tds[5] && tds[5].textContent !== w5) tds[5].textContent = w5;
      }
    });
  }

  function install(){
    window.tubeLifeUsageRender = renderV3TubeLife;
    window.v3BurnRate = burnRate;
    renderV3TubeLife();
    syncAdvisorTubeLife();
    var au = document.getElementById("auraReformerWidget");
    if(au && !au.__v3TlObs){
      au.__v3TlObs = true;
      var tmr = null;
      new MutationObserver(function(){ clearTimeout(tmr); tmr = setTimeout(syncAdvisorTubeLife, 80); }).observe(au, { childList:true, subtree:true });
    }
  }

  window.addEventListener("load", function(){ setTimeout(install, 400); setTimeout(install, 2500); });
  setTimeout(install, 1200);
})();
