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
    var zis = (FIL.ch === "AB" ? [0, 1] : [2, 3]).filter(function(zi){ return FIL.lv === "both" || (FIL.lv === "bot" ? zi % 2 === 0 : zi % 2 === 1); });
    var ks = []; zis.forEach(function(zi){ for(var i = 0; i < 15; i++) if(!FIL.ph || FIL.ph === i + 1) ks.push(zi * 15 + i); });
    var hot = ks.slice().sort(function(a, b){ return uH[b] - uH[a]; }).slice(0, 3);
    var cols = ["#ef4444","#f97316","#8b5cf6"];
    var W = 540, Hh = 240, Lm = 58, Rm = 14, Tm = 14, Bm = 32, t0 = R.START, t1 = H[H.length - 1].t;
    var X = function(t){ return Lm + (t - t0) / Math.max(1, t1 - t0) * (W - Lm - Rm); };
    var xTickTs = [0, 0.25, 0.5, 0.75, 1].map(function(q){ return t0 + q * (t1 - t0); });
    window.__v3TluHoverCfg = { H:H, hot:hot, cols:cols, W:W, Hh:Hh, L:Lm, R:Rm, Tm:Tm, B:Bm, t0:t0, t1:t1, lim:R.lim, charts:{} };

    function svg(isBurn){
      var key = isBurn ? "burn" : "cum";
      var vals = [];
      ks.forEach(function(k){ H.forEach(function(p){ vals.push(isBurn ? p.br[k] : p.uH[k]); }); });
      if(!isBurn) vals.push(R.elapsedH);
      vals = vals.filter(isFinite);
      var lo = 0;
      var hi = isBurn ? Math.max(1.2, Math.max.apply(null, vals) * 1.12) : Math.max(10, Math.max.apply(null, vals) * 1.1);
      var Y = function(v){ return Hh - Bm - (v - lo) / Math.max(1e-9, hi - lo) * (Hh - Tm - Bm); };
      window.__v3TluHoverCfg.charts[key] = { lo:lo, hi:hi, isBurn:isBurn };
      var out = '<div class="v3a-chart-in"><svg id="tluSvg_' + key + '" viewBox="0 0 ' + W + ' ' + Hh + '" style="width:100%;height:' + Hh + 'px;display:block">';
      [0, 0.25, 0.5, 0.75, 1].forEach(function(q){
        var v = lo + q * (hi - lo), y = Y(v).toFixed(1);
        out += '<line x1="' + Lm + '" x2="' + (W - Rm) + '" y1="' + y + '" y2="' + y + '" stroke="rgba(148,163,184,.2)" stroke-dasharray="' + (q === 0 ? "" : "3 3") + '"/>'
          + '<line x1="' + (Lm - 4) + '" x2="' + Lm + '" y1="' + y + '" y2="' + y + '" stroke="rgba(148,163,184,.55)"/>'
          + '<text x="' + (Lm - 7) + '" y="' + (Number(y) + 3.5).toFixed(1) + '" text-anchor="end" class="tlu-ax">' + (isBurn ? f(v, 2) : f(v, 0) + ' h') + '</text>';
      });
      out += '<line x1="' + Lm + '" x2="' + Lm + '" y1="' + Tm + '" y2="' + (Hh - Bm) + '" stroke="rgba(148,163,184,.45)"/>'
        + '<line x1="' + Lm + '" x2="' + (W - Rm) + '" y1="' + (Hh - Bm) + '" y2="' + (Hh - Bm) + '" stroke="rgba(148,163,184,.45)"/>';
      xTickTs.forEach(function(ts, idx){
        var x = X(ts).toFixed(1);
        out += '<line x1="' + x + '" x2="' + x + '" y1="' + (Hh - Bm) + '" y2="' + (Hh - Bm + 4) + '" stroke="rgba(148,163,184,.55)"/>'
          + '<text x="' + x + '" y="' + (Hh - 8) + '" text-anchor="' + (idx === 0 ? "start" : idx === 4 ? "end" : "middle") + '" class="tlu-ax">' + esc(fmtDateShort(ts)) + '</text>';
      });
      if(isBurn){
        /* 1.00 hr/hr Licensor Limit (970 °C) */
        out += '<line x1="' + Lm + '" x2="' + (W - Rm) + '" y1="' + Y(1.0).toFixed(1) + '" y2="' + Y(1.0).toFixed(1) + '" stroke="#ef4444" stroke-dasharray="5 4" stroke-width="1.3"/>'
          + '<text x="' + (W - Rm - 2) + '" y="' + (Y(1.0) - 4).toFixed(1) + '" text-anchor="end" class="tlu-ax" style="fill:#ef4444;opacity:1;font-weight:600">1.00 hr/hr (' + R.lim + ' °C limit)</text>';
        if(hi >= 0.45){
          out += '<line x1="' + Lm + '" x2="' + (W - Rm) + '" y1="' + Y(0.30).toFixed(1) + '" y2="' + Y(0.30).toFixed(1) + '" stroke="#f59e0b" stroke-dasharray="3 4" stroke-width="1.1"/>';
        }
      } else {
        /* 1:1 Licensor Pace reference line (1.00 design-hr per operating hr) */
        var refPts = [X(t0).toFixed(1) + "," + Y(0).toFixed(1)].concat(H.map(function(p){ return X(p.t).toFixed(1) + "," + Y(p.elH).toFixed(1); }));
        out += '<polyline fill="none" stroke="#ef4444" stroke-dasharray="5 4" stroke-width="1.3" points="' + refPts.join(" ") + '"/>'
          + '<text x="' + (W - Rm - 2) + '" y="' + Math.max(14, Y(R.elapsedH) - 4).toFixed(1) + '" text-anchor="end" class="tlu-ax" style="fill:#ef4444;opacity:1;font-weight:600">1:1 pace (' + f(R.elapsedH, 0) + ' h)</text>';
      }
      var order = ks.filter(function(k){ return hot.indexOf(k) < 0; }).concat(hot.slice().reverse());
      order.forEach(function(k){
        var hi3 = hot.indexOf(k), c = hi3 >= 0 ? cols[hi3] : "rgba(148,163,184,.42)", w = hi3 >= 0 || ks.length === 1 ? 2.2 : 1.0, pts = [];
        if(isBurn){
          H.forEach(function(p){
            if(isFinite(p.br[k])){
              pts.push(X(p.t0).toFixed(1) + "," + Y(p.br[k]).toFixed(1));
              pts.push(X(p.t).toFixed(1) + "," + Y(p.br[k]).toFixed(1));
            }
          });
        } else {
          pts.push(X(t0).toFixed(1) + "," + Y(0).toFixed(1));
          H.forEach(function(p){ pts.push(X(p.t).toFixed(1) + "," + Y(p.uH[k]).toFixed(1)); });
        }
        out += '<polyline fill="none" stroke="' + c + '" stroke-width="' + w + '" points="' + pts.join(" ") + '"/>';
      });
      out += '<line id="tluXh_' + key + '" x1="0" x2="0" y1="' + Tm + '" y2="' + (Hh - Bm) + '" stroke="#475569" stroke-dasharray="3 3" stroke-width="1" style="display:none"/>'
        + hot.map(function(_, j){ return '<circle id="tluDot_' + key + '_' + j + '" r="3.8" fill="' + cols[j] + '" stroke="#fff" stroke-width="1.4" style="display:none"/>'; }).join("")
        + '<rect id="tluHit_' + key + '" x="' + Lm + '" y="' + Tm + '" width="' + (W - Lm - Rm) + '" height="' + (Hh - Tm - Bm) + '" fill="transparent" style="cursor:crosshair"/>'
        + '</svg><div id="tluTip_' + key + '" class="v3a-tip" style="display:none"></div></div>';
      return out;
    }

    var leg = hot.map(function(k, j){
      return '<span><i style="background:' + cols[j] + '"></i>' + esc(lbl(k)) + ' · ' + f(R.brNow[k], 2) + ' hr/hr (' + f(uH[k], 0) + ' h used)</span>';
    }).join("") + '<span><i style="background:#ef4444"></i>1.00 hr/hr (' + R.lim + ' °C limit)</span><span><i style="background:#f59e0b"></i>0.30 hr/hr (950 °C watch)</span>' + (ks.length > 3 ? '<span><i style="background:rgba(148,163,184,.6)"></i>other ' + (ks.length - 3) + ' peep holes</span>' : '');
    box.innerHTML =
      '<div class="tlu-g">' +
        '<div><div class="tlu-s">Cumulative design hours used vs 1:1 licensor pace (of 100,000 h)</div>' + svg(false) + '</div>' +
        '<div><div class="tlu-s">Tube life burn rate per operating hour (hr / hr)</div>' + svg(true) + '</div>' +
      '</div><div class="tlu-lg">' + leg + '</div>';
    bindTluHover("cum");
    bindTluHover("burn");
  }

  function bindTluHover(key){
    var cfg = window.__v3TluHoverCfg;
    if(!cfg || !cfg.charts[key]) return;
    var ch = cfg.charts[key], H = cfg.H;
    var svg = document.getElementById("tluSvg_" + key), hit = document.getElementById("tluHit_" + key);
    var xh = document.getElementById("tluXh_" + key), tip = document.getElementById("tluTip_" + key);
    if(!svg || !hit || !xh || !tip || !H.length) return;
    var X = function(t){ return cfg.L + (t - cfg.t0) / Math.max(1, cfg.t1 - cfg.t0) * (cfg.W - cfg.L - cfg.R); };
    var Y = function(v){ return cfg.Hh - cfg.B - (v - ch.lo) / Math.max(1e-9, ch.hi - ch.lo) * (cfg.Hh - cfg.Tm - cfg.B); };
    hit.addEventListener("mousemove", function(ev){
      var rc = svg.getBoundingClientRect();
      var sx = (ev.clientX - rc.left) * (cfg.W / Math.max(1, rc.width));
      var frac = Math.max(0, Math.min(1, (sx - cfg.L) / Math.max(1, cfg.W - cfg.L - cfg.R)));
      var tHover = cfg.t0 + frac * (cfg.t1 - cfg.t0);
      var best = H[0], bestD = Infinity;
      for(var i = 0; i < H.length; i++){
        var d = Math.abs(H[i].t - tHover);
        if(d < bestD){ bestD = d; best = H[i]; }
      }
      var px = X(best.t);
      xh.setAttribute("x1", px.toFixed(1)); xh.setAttribute("x2", px.toFixed(1)); xh.style.display = "";
      var rows = "";
      if(!ch.isBurn) rows += '<div><span>1:1 pace</span><b class="num">' + f(best.elH, 0) + ' h</b></div>';
      cfg.hot.forEach(function(k, j){
        var dot = document.getElementById("tluDot_" + key + "_" + j);
        var val = ch.isBurn ? best.br[k] : best.uH[k];
        if(dot && isFinite(val)){
          dot.setAttribute("cx", px.toFixed(1));
          dot.setAttribute("cy", Y(val).toFixed(1));
          dot.style.display = "";
        }
        rows += '<div><span style="color:' + cfg.cols[j] + '">' + esc(lbl(k)) + '</span><b class="num">' +
          (ch.isBurn ? (f(val, 2) + ' hr/hr (' + f(best.T[k], 0) + '°C)') : (f(val, 0) + ' h')) + '</b></div>';
      });
      var dObj = new Date(best.t);
      var dtStr = dObj.toLocaleDateString("en-GB", { day:"2-digit", month:"short" }) + " " + dObj.toTimeString().slice(0, 5);
      tip.innerHTML = '<div class="v3a-tip-h">' + esc(dtStr) + '</div>' + rows;
      tip.style.display = "block";
      var leftPct = px / cfg.W * 100;
      tip.style.left = (leftPct > 55 ? Math.max(2, leftPct - 42) : (leftPct + 2)) + "%";
      tip.style.top = "8px";
    });
    hit.addEventListener("mouseleave", function(){
      xh.style.display = "none"; tip.style.display = "none";
      cfg.hot.forEach(function(_, j){ var d = document.getElementById("tluDot_" + key + "_" + j); if(d) d.style.display = "none"; });
    });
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
      '<div><span>Worst tube burn rate</span><b style="color:' + brTone + '">' + f(br[wk], 2) + ' hr/hr</b><i>' + esc(lbl(wk)) + ' (' + f(R.Tl[wk], 0) + ' °C) · ' + f(br[wk] * 8, 1) + ' h per 8h shift</i></div>' +
      '<div><span>Design life used (worst)</span><b>' + f(uH[wu], 0) + ' h <small style="font-size:12px;opacity:.65">/ ' + f(dh, 0) + ' h</small></b><i>' + esc(lbl(wu)) + ' · ' + f(uH[wu] / dh * 100, 2) + '% · ' + (bankedH >= 0 ? '+' + f(bankedH, 0) + ' h banked' : f(Math.abs(bankedH), 0) + ' h over') + '</i></div>' +
    '</div>';

    var hm = '<div class="tlu-hm">' + Z.map(function(z, zi){
      var c = "";
      for(var i = 0; i < 15; i++){
        var k = zi * 15 + i;
        c += '<div class="tlu-c" style="background:' + brColor(br[k]) + '" title="' + esc(lbl(k)) + ': ' + f(br[k], 2) + ' hr/hr (' + f(br[k] * 8, 1) + ' h/8h shift) · TST ' + f(R.Tl[k], 0) + ' °C · Used ' + f(uH[k], 0) + ' / ' + f(dh, 0) + ' h since ' + esc(startShort) + '"><b>' + (i + 1) + '</b><small>' + f(br[k], 2) + '</small></div>';
      }
      return '<div class="tlu-r"><span>' + z[1] + '</span>' + c + '</div>';
    }).join("") + '<div class="tlu-n">Cell = current burn rate in <b>design-hr / operating-hr</b> (green &lt;0.30 · amber 0.30–0.60 · orange 0.60–1.00 · red &gt;1.00 = above ' + R.lim + ' °C). Hover any cell for cumulative hours used.</div></div>';

    var fast = br.map(function(v, k){ return [v, k]; }).sort(function(a, b){ return b[0] - a[0]; }).slice(0, 8);
    var focus = '<table class="tlu-tb"><tr><th>Peep hole</th><th>TST now</th><th>Burn rate (hr/hr)</th><th>Used / 8h shift</th><th>Burners facing</th></tr>' +
      fast.map(function(x){
        var k = x[1], r = x[0], zi = Math.floor(k / 15), ph = k % 15 + 1, walls = zi < 2 ? "A / B" : "C / D", rowsTxt = zi % 2 ? "rows 4–6" : "rows 1–3";
        return '<tr><td>' + esc(lbl(k)) + '</td><td>' + f(R.Tl[k], 0) + ' °C</td><td style="font-weight:700;color:' + brColor(r) + '">' + f(r, 2) + ' hr/hr</td><td>' + f(r * 8, 1) + ' h</td><td>' + walls + ' · ' + rowsTxt + ' · B' + Math.max(1, ph - 1) + '–B' + Math.min(15, ph + 1) + '</td></tr>';
      }).join("") + '</table><div class="tlu-n">1.00 hr/hr = exact Licensor design pace (' + R.lim + ' °C = ' + f(dh, 0) + ' h). Cutting firing on these burners directly reduces hr/hr burn rate.</div>';

    var tbl = '<details><summary>Per survey (design hours used in each interval)</summary><div class="tlu-sc"><table class="tlu-tb"><tr><th>Survey</th><th>Run hrs</th><th>Peak TST</th><th>Peak burn (hr/hr)</th><th>Avg used (h)</th><th>Worst tube used (h)</th></tr>' +
      R.rows.slice().reverse().map(function(r){
        return '<tr><td>' + esc(String(r.dt).replace("T", " ").slice(0, 16)) + (r.shift ? " · " + esc(r.shift) : "") + '</td><td>' + f(r.h, 1) + ' h</td><td>' + f(r.peak, 0) + ' °C</td><td>' + f(r.peakBr, 2) + ' hr/hr</td><td>' + f(r.avgH, 2) + ' h</td><td>' + esc(lbl(r.worst)) + ' · ' + f(r.worstH, 2) + ' h</td></tr>';
      }).join("") + '</table></div></details>';

    function sel(k, opts){ return '<select onchange="window.tluFilter(\'' + k + '\', this.value)">' + opts.map(function(o){ return '<option value="' + o[0] + '"' + (String(FIL[k]) === String(o[0]) ? " selected" : "") + '>' + o[1] + '</option>'; }).join("") + '</select>'; }

    main.innerHTML =
      '<div class="tlu-h">Tube life usage &amp; burn rate <small>Licensor basis: ' + R.lim + ' °C = ' + f(dh, 0) + ' h (1.00 hr/hr) · Paralloy H39 WM · Since ' + esc(startShort) + ' (' + f(R.elapsedH, 0) + ' run-h)</small>' + datePickerHtml + '</div>' +
      tiles +
      '<div class="tlu-s">Live tube life burn rate by peep hole (design-hr per operating-hr)</div>' + hm +
      '<div class="tlu-f"><b>Tube life trends over time</b>' +
        sel("ch", [["AB","AB chamber"],["CD","CD chamber"]]) +
        sel("lv", [["both","Bottom + Top"],["bot","Bottom"],["top","Top"]]) +
        sel("ph", [[0,"All peep holes"]].concat([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15].map(function(n){ return [n, "PH " + n]; }))) +
      '</div><div id="tluPair"></div>' +
      '<div class="tlu-s">Fastest tube life burn rate now (latest survey TST)</div>' + focus + tbl;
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
      var wantB = f(bCur, 2) + " → " + f(bPln, 2) + " hr/hr";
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
        var w2 = f(bCur, 2) + " hr/hr", w3 = "≤ 1.00 hr/hr (" + getLim() + " °C)", w4 = f(bPln, 2) + " hr/hr";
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
