/* ===== Furnace Optimiser: physics-informed TST model + constrained burner optimiser + CH4/COT + KPIs ===== */
(function(){
  var H = window.HGU;
  var WALLS = { ab:["A","B"], cd:["C","D"] };
  var ZONES = [
    { key:"abBot", ch:"ab", label:"AB Bottom", rowC:1.5 },
    { key:"abTop", ch:"ab", label:"AB Top", rowC:3.5 },
    { key:"cdBot", ch:"cd", label:"CD Bottom", rowC:1.5 },
    { key:"cdTop", ch:"cd", label:"CD Top", rowC:3.5 }
  ];
  var FUEL_W = { B:1.0, N:0.6, O:0.5, C:0 };
  var SIG_C = 1.0, SIG_R = 1.6, STEP = 25; /* SIG_R=1.6 keeps physical rowC 1.5/3.5 while reaching Rows 5-6 */
  var PRIOR = { beta:18, gamma:1.0, delta:2.5 }; /* delta: +2.5 C TST per t/h naphtha feed */
  var COT_DESIGN_LIMIT = 900, FLUE_DESIGN_LIMIT = 1110;
  /* Measured plant response: CH4 slip falls 1.15 % of its value per +1 °C COT (d ln slip/dT) at steady feed and S/C.
     27 Oct-8 Dec 2026: -0.0116 ± 0.003; 13-24 Dec hourly: -0.0115 ± 0.0013. The equilibrium slope (about -0.022) overstates it. */
  var PLANT_SLIP_SLOPE = -0.0115;
  var TAGS = {
    cotAB:["GJA.2041ti2503b.pv","GJA.2041ti2501.pv"], cotCD:["GJA.2041ti2503c.pv","GJA.2041ti2502.pv"],
    ch4:"GJA.2041ai2901.pv", o2:"GJA.2041ai2401.pv", o2Lab:"GJA.EXCESS_O2_LAB.pv",
    flue:"GJA.2041ti2408.pv", feed:"GJA.2041fic2405.pv",
    psa1:"GJA.2041fic2904.pv", offgas:"GJA.2041fic3009.pv", procSteam:"GJA.2041fic2402.pv",
    combAirFlow:"GJA.2041fi2301.pv", combAirTemp:"GJA.2041tic2308.pv", stackTemp:"GJA.2041ti2302.pv",
    bed:"GJA.2041ti2412.pv", tipOg:"GJA.2041pi2501a.pv", tipNg:"GJA.2041pi2504a.pv", tipNap:"GJA.2041pi2507a.pv",
    fuelNap:"GJA.2041fi6301.pv", fuelNg:"GJA.2041fic6311.pv"
  };
  var RANGE = { cot:[750,950], ch4:[0.3,10], o2:[0.3,15], o2Lab:[0.3,15], flue:[800,1200], feed:[5000,30000], psa1:[5000,60000], procSteam:[5000,120000], combAirFlow:[20000,250000], combAirTemp:[50,750], stackTemp:[80,450], offgas:[0,6000], bed:[350,650], tipOg:[0,6], tipNg:[0,6], tipNap:[0,6] };
  /* pre-reformer bed (naphtha mode): heated by reformer flue gas. Auto-fitted from 120d DCS (empirical HGU-3 prior 0.126 x 0.404 = 0.051) */
  var LOWER_ROW_GAIN = 0.5; /* objective points per °C average COT; peak TST counts 1 point per °C */
  var BED_MIN = 485, BED_PER_FLUE = 0.126, FLUE_PER_COT = 0.404, FLUE_PER_UPPER = 60;
  window.__foBedFit = { bedPerFlue: BED_PER_FLUE, fluePerCot: FLUE_PER_COT, bedf: BED_PER_FLUE * FLUE_PER_COT };
  /* SMR Equilibrium Kinetics (CH4 + H2O <=> CO + 3H2, dH = 206.2 kJ/mol):
     van't Hoff sensitivity & live Kinetic Approach to Equilibrium (dTeq = COT - Teq) at P (kg/cm2g) and S/C */
  window.__foSmrKinetics = function(cotC, pKg, scRatio, ch4Pct){
    var T = (isFinite(cotC) && cotC > 600 ? cotC : 860) + 273.15;
    var P = isFinite(pKg) && pKg > 5 ? pKg : 22;
    var sc = isFinite(scRatio) && scRatio > 1.5 && scRatio < 6 ? scRatio : 3.0;
    /* dH / (R * T^2) = 206200 / (8.314 * T^2) = 24801 / T^2; damped slightly by WGS shift & S/C */
    var slope = -(24801 / (T * T)) * (1.12 / (1 + 0.06 * (sc - 3.0)));
    slope = Math.max(-0.032, Math.min(-0.015, slope));
    /* Theoretical equilibrium dry CH4 %vol at (T, P, S/C): calibrated to HGU naphtha SMR (2.1% @ 860 C, 22 bar, S/C 3.0) */
    var ch4Eq = 2.10 * Math.pow(P / 22.0, 1.35) * Math.pow(3.0 / sc, 1.65) * Math.exp(slope * ((T - 273.15) - 860));
    var dTeq = (isFinite(ch4Pct) && ch4Pct > 0.2 && ch4Eq > 0.05) ? Math.log(ch4Pct / ch4Eq) / (-slope) : NaN;
    /* slope: equilibrium only (ch4Eq, dTeq). plantSlope: use for every slip prediction. */
    return { slope: slope, plantSlope: PLANT_SLIP_SLOPE, ch4Eq: ch4Eq, dTeq: dTeq, scUsed: sc, pUsed: P };
  };
  /* Row kernel weights (rows 1 = bottom … 6 = top). Process gas flows top → bottom: the lower rows face the outlet and drive COT most;
     the upper rows face the process inlet where the flue gas leaves, so they drive flue exit and the pre-reformer bed. Gaussian kernel on row distance. */
  var ROW_SIG = 2.0, ROW_COT_W = [0], ROW_TOP_W = [0];
  (function(){ var s = 0, r; for(r = 1; r <= 6; r++){ ROW_COT_W[r] = Math.exp(-(r - 1) * (r - 1) / (2 * ROW_SIG * ROW_SIG)); ROW_TOP_W[r] = Math.exp(-(r - 6) * (r - 6) / (2 * ROW_SIG * ROW_SIG)); s += ROW_COT_W[r]; }
    for(r = 1; r <= 6; r++) ROW_COT_W[r] *= 6 / s; })(); /* COT weights average 1: an even change on all rows moves COT exactly as before */
  function auraP(){ try{ return JSON.parse(localStorage.getItem("auraPricesV1") || "{}") || {}; }catch(e){ return {}; } }
  var st = { dcs:null, dcsAt:0 };

  function num(v){ var n=H.read(v); return n===null ? NaN : n; }
  function esc(v){ return String(v == null ? "" : v).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]; }); }
  function f1(v, d){ return isFinite(v) ? Number(v).toFixed(d == null ? 0 : d) : "—"; }
  function median(a){ a = a.filter(isFinite).sort(function(x, y){ return x - y; }); if(!a.length) return NaN; var m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }
  function mean(a){ a = a.filter(isFinite); return a.length ? a.reduce(function(s, x){ return s + x; }, 0) / a.length : NaN; }
  function sd(a){ a = a.filter(isFinite); if(a.length < 2) return 0; var m = mean(a); return Math.sqrt(a.reduce(function(s, x){ return s + (x - m) * (x - m); }, 0) / a.length); }

  function tubeLimit(){
    var lim = typeof window.tstLimit === "function" ? window.tstLimit() : 970;
    try{ var t = JSON.parse(localStorage.getItem("tubeLifeInputsV1") || "{}"); return { lim:lim, life:Number(t && t.designLife) > 0 ? Number(t.designLife) : 100000 }; }catch(e){}
    return { lim:lim, life:100000 };
  }
  function makeRupture(){ return function(t){ return 100000/H.rate(t); }; }

  /* ---------- firing + influence ---------- */
  function firingMap(hmData, openingData, weights){
    var f = {};
    ["A","B","C","D"].forEach(function(w){
      f[w] = [];
      for(var r = 1; r <= 6; r++){
        f[w][r] = [];
        for(var b = 1; b <= 15; b++){
          var s = hmBurnerStateFromData(hmData, w, r, b);
          var raw = openingData && openingData[w] && openingData[w][r - 1] ? openingData[w][r - 1][b - 1] : "";
          var o = typeof normalizeBurnerOpeningValue === "function" ? normalizeBurnerOpeningValue(raw, s) : (s === "C" ? 0 : 100);
          f[w][r][b] = { s:s, open:o, v:((weights || FUEL_W)[s] || 0) * o / 100 };
        }
      }
    });
    return f;
  }
  var KCACHE = null;
  function kern(){ /* K[zoneIdx][ph][wall,row,b] sparse list */
    if(KCACHE) return KCACHE;
    KCACHE = ZONES.map(function(z){
      var out = [];
      for(var ph = 1; ph <= 15; ph++){
        var list = [];
        WALLS[z.ch].forEach(function(w){
          for(var r = 1; r <= 6; r++) for(var b = Math.max(1, ph - 3); b <= Math.min(15, ph + 3); b++){
            var dc = b - ph, dr = r - z.rowC, k = Math.exp(-(dc * dc) / (2 * SIG_C * SIG_C) - (dr * dr) / (2 * SIG_R * SIG_R));
            if(k > 0.02) list.push({ w:w, r:r, b:b, k:k });
          }
        });
        out[ph] = list;
      }
      return out;
    });
    return KCACHE;
  }
  function bindField(f){
    return kern().map(function(zone){return zone.map(function(cells){return cells.map(function(c){return f[c.w][c.r][c.b];});});});
  }
  function heatField(f,refs){ /* returns H[zi][ph] centred per chamber */
    var K = kern(), H = [];
    ZONES.forEach(function(z, zi){ H[zi] = []; for(var ph = 1; ph <= 15; ph++){ var s = 0; var list=K[zi][ph], a=refs && refs[zi][ph];
      if(a){for(var j=0;j<list.length;j++) s+=a[j].v*list[j].k;}
      else list.forEach(function(c){ s += f[c.w][c.r][c.b].v * c.k; }); H[zi][ph] = s; } });
    ["ab","cd"].forEach(function(ch){
      var vals = []; ZONES.forEach(function(z, zi){ if(z.ch === ch) for(var ph = 1; ph <= 15; ph++) vals.push(H[zi][ph]); });
      var m = mean(vals); ZONES.forEach(function(z, zi){ if(z.ch === ch) for(var ph = 1; ph <= 15; ph++) H[zi][ph] -= m; });
    });
    return H;
  }

  /* ---------- survey dataset ---------- */
  function surveyFromProfile(p,weights){
    if(!p || !p.zones) return null;
    var f = firingMap(p.hmData, p.openingData,weights), H = heatField(f), obs = [];
    var cot = { ab:num(p.process && p.process.abCot), cd:num(p.process && p.process.cdCot) };
    var feedRaw = num(p.process && p.process.feedFlowMixingPoint);
    if(!(feedRaw > 5000)){ var hl = num(p.process && p.process.hguLoad); if(hl > 20 && hl < 130) feedRaw = hl / 100 * 26636; }
    var fLoad = isFinite(feedRaw) && feedRaw > 5000 ? (feedRaw - 18000) / 1000 : 0; /* t/h above 18 t/h nominal */
    ZONES.forEach(function(z, zi){
      var vals = (p.zones[z.key] && p.zones[z.key].values) || [];
      var ok = vals.map(Number).filter(function(v){ return v > 700 && v < 1100; }), zm = median(ok);
      for(var ph = 1; ph <= 15; ph++){
        var y = Number(vals[ph - 1]); if(!(y>700 && isFinite(y)) || (y<950 && isFinite(zm) && Math.abs(y-zm)>80)) continue;
        var nb = []; for(var q = ph - 3; q <= ph + 1; q++){ if(q !== ph - 1){ var v2 = Number(vals[q]); if(v2 > 700 && v2 < 1100) nb.push(v2); } }
        var nm = median(nb); if(isFinite(nm) && y-nm>40 && y<950) continue;
        obs.push({ zi:zi, ph:ph, y:y, h:H[zi][ph], c:isFinite(cot[z.ch]) && cot[z.ch] > 700 ? cot[z.ch] - 860 : 0, fl:fLoad });
      }
    });
    return obs.length ? { obs:obs, f:f, H:H, cot:cot, fLoad:fLoad, dt:p.dt } : null;
  }
  function invertMatrix(A){
    var n = A.length, M = A.map(function(r, i){ var id = []; for(var j = 0; j < n; j++) id.push(i === j ? 1 : 0); return r.concat(id); });
    for(var i = 0; i < n; i++){
      var p = i; for(var j = i + 1; j < n; j++) if(Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j;
      var t = M[i]; M[i] = M[p]; M[p] = t; if(Math.abs(M[i][i]) < 1e-12) continue;
      var piv = M[i][i]; for(var k = i; k < 2 * n; k++) M[i][k] /= piv;
      for(var j2 = 0; j2 < n; j2++){ if(j2 === i) continue; var fct = M[j2][i]; for(var k2 = i; k2 < 2 * n; k2++) M[j2][k2] -= fct * M[i][k2]; }
    }
    return M.map(function(r){ return r.slice(n); });
  }
  function solve(A, b){ var n = b.length, M = A.map(function(r, i){ return r.concat([b[i]]); });
    for(var i = 0; i < n; i++){ var p = i; for(var j = i + 1; j < n; j++) if(Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j;
      var t = M[i]; M[i] = M[p]; M[p] = t; if(Math.abs(M[i][i]) < 1e-12) continue;
      for(var j2 = 0; j2 < n; j2++){ if(j2 === i) continue; var fct = M[j2][i] / M[i][i]; for(var k = i; k <= n; k++) M[j2][k] -= fct * M[i][k]; } }
    return M.map(function(r, i){ return Math.abs(r[i]) < 1e-12 ? 0 : r[n] / r[i]; }); }
  function fit(surveys){
    var obs = []; surveys.forEach(function(s){ obs = obs.concat(s.obs); });
    var n = 7, A = [], b = [], i, j;
    for(i = 0; i < n; i++){ A.push([0,0,0,0,0,0,0]); b.push(0); }
    var zm = [0,1,2,3].map(function(zi){ var m = mean(obs.filter(function(o){ return o.zi === zi; }).map(function(o){ return o.y; })); return isFinite(m) ? m : 940; });
    var prior = [zm[0], zm[1], zm[2], zm[3], PRIOR.beta, PRIOR.gamma, PRIOR.delta], lam = [0.01, 0.01, 0.01, 0.01, 25, 400, 25];
    obs.forEach(function(o){ var x = [0,0,0,0,o.h,o.c,o.fl || 0]; x[o.zi] = 1; for(i = 0; i < n; i++){ b[i] += x[i] * o.y; for(j = 0; j < n; j++) A[i][j] += x[i] * x[j]; } });
    for(i = 0; i < n; i++){ A[i][i] += lam[i]; b[i] += lam[i] * prior[i]; }
    var th = solve(A, b);
    /* Causal within-zone first-difference beta estimator: avoids reverse-causality collapse when operators cut burners at hot tubes */
    var sxyC = 0, sxxC = 0, nC = 0;
    var svSorted = surveys.slice().filter(function(s){ return s && s.dt && s.H; }).sort(function(a, b){ return String(a.dt).localeCompare(String(b.dt)); });
    for(var si = 1; si < svSorted.length; si++){
      var sa = svSorted[si - 1], sb = svSorted[si], mapA = {}, mapB = {};
      sa.obs.forEach(function(o){ mapA[o.zi + "-" + o.ph] = o.y; });
      sb.obs.forEach(function(o){ mapB[o.zi + "-" + o.ph] = o.y; });
      for(var ziC = 0; ziC < 4; ziC++){
        var dHs = [], dTs = [];
        for(var phC = 1; phC <= 15; phC++){
          var kC = ziC + "-" + phC, ya = mapA[kC], yb = mapB[kC];
          if(isFinite(ya) && isFinite(yb) && Math.abs(yb - ya) <= 50){ dHs.push(sb.H[ziC][phC] - sa.H[ziC][phC]); dTs.push(yb - ya); }
        }
        if(dHs.length >= 5){
          var mH = mean(dHs), mT = mean(dTs);
          for(var di = 0; di < dHs.length; di++){
            var xC = dHs[di] - mH, yC = dTs[di] - mT;
            if(Math.abs(xC) > 0.02){ sxxC += xC * xC; sxyC += xC * yC; nC++; }
          }
        }
      }
    }
    var betaEst = (sxxC > 5 && sxyC > 0) ? ((sxyC + 25 * PRIOR.beta) / (sxxC + 25)) : PRIOR.beta;
    th[4] = Math.max(12, Math.min(36, betaEst)); th[5] = Math.max(0.55, Math.min(1.15, th[5])); th[6] = Math.max(-2, Math.min(10, th[6]));
    var res = {};
    obs.forEach(function(o){ var k = o.zi + "-" + o.ph, p = th[o.zi] + th[4] * o.h + th[5] * o.c + th[6] * (o.fl || 0); (res[k] = res[k] || []).push(o.y - p); });
    var bias = {}; Object.keys(res).forEach(function(k){ var r = res[k]; bias[k] = mean(r) * r.length / (r.length + 3); });
    return { a:th.slice(0, 4), beta:th[4], gamma:th[5], delta:th[6], bias:bias, n:obs.length, Ainv:invertMatrix(A) };
  }
  function predict(m, zi, ph, h, c, fl){ return m.a[zi] + m.beta * h + m.gamma * c + (m.delta || 0) * (fl || 0) + (m.bias[zi + "-" + ph] || 0); }
  function loso(surveys, fittedModel){
    if(surveys.length < 3) return NaN;
    /* O(N) closed-form Hat-matrix LOO RMSE (100x faster than O(N^2) refit loop) */
    var m = fittedModel || fit(surveys), Ainv = m.Ainv;
    var se = 0, cnt = 0;
    surveys.forEach(function(s){
      s.obs.forEach(function(o){
        var x = [0,0,0,0,o.h,o.c,o.fl || 0]; x[o.zi] = 1;
        var hii = 0;
        if(Ainv){ for(var i = 0; i < 7; i++) for(var j = 0; j < 7; j++) hii += x[i] * Ainv[i][j] * x[j]; }
        var e = (o.y - predict(m, o.zi, o.ph, o.h, o.c, o.fl || 0)) / Math.max(0.25, 1 - Math.min(0.75, hii));
        se += e * e; cnt++;
      });
    });
    return cnt ? Math.sqrt(se / cnt) : NaN;
  }

  function normalizeHeaders(a,b,w){
    var area=function(m,k){return m.reduce(function(total,x){return total+((x[0]===k || x[0]==="B")?+x.slice(1):0);},0);};
    var n=area(b,"N"), o=area(b,"O"), kn=n?area(a,"N")/n:0, ko=o?area(a,"O")/o:0;
    var f={A:[],B:[],C:[],D:[]};
    b.forEach(function(x,i){
      var p=H.position(i), s=x[0], open=+x.slice(1), row=f[p.w][p.r] || (f[p.w][p.r]=[]);
      row[p.b]={s:s,open:open,v:open/100*((s==="N" || s==="B"?w.N*kn:0)+(s==="O" || s==="B"?w.O*ko:0))};
    });
    return {f:f,scale:kn};
  }
  H.reconstruct=function(a,b,w,t,beta){
    var before=heatField(normalizeHeaders(a,a,w).f), after=heatField(normalizeHeaders(a,b,w).f);
    return t.map(function(y,i){var z=Math.floor(i/15), k=i%15+1;return H.number(y)?y+beta*(after[z][k]-before[z][k]):null;});
  };
  /* ---------- optimiser ---------- */
  function evalT(Tarr){ var vals = Tarr.filter(isFinite); var tr = makeRupture();
    var peak = Math.max.apply(null, vals), lo = Math.min.apply(null, vals), rate = vals.reduce(function(s, t){ return s + 1 / tr(t); }, 0) / vals.length;
    var LIM = tubeLimit().lim; return { peak:peak, lo:lo, sd:sd(vals), rate:rate, life:tr(peak) / (8760 * 0.96), cold:vals.reduce(function(s, t){ return s + Math.max(0, 905 - t); }, 0), over:vals.reduce(function(s, t){ return s + Math.max(0, t - LIM); }, 0), nOver:vals.filter(function(t){ return t > LIM; }).length }; }
  function upperShare(ff){ var u = 0, t = 0; ["A","B","C","D"].forEach(function(w){ for(var r = 1; r <= 6; r++) for(var b = 1; b <= 15; b++){ var v = ff[w][r][b].v; t += v; u += v * ROW_TOP_W[r]; } }); return t > 0 ? u / t : 0; }
  /* COT change (°C) per unit of row-weighted firing moved. 0.35: only part of a chamber's shifted heat reaches
     its own outlet (shared flue, radiant cross-talk). Set with the equilibrium slope. Not yet proven by a plant trial. */
  function heatShiftUnit(heat,kpis){
    function cur(k){ return kpis[k] ? kpis[k].cur : NaN; }
    var feed = cur("feed"), slip = cur("ch4"), a = cur("cotAB"), c = cur("cotCD");
    if(!heat || !(heat.totalHeat > 0) || !(feed > 1000) || !(slip > 0) || !isFinite(a) || !isFinite(c)) return null;
    var k = Math.abs(window.__foSmrKinetics((a + c) / 2, 22, H.number(heat.scRatio) ? heat.scRatio : 3, slip).slope);
    var rec = heat.psaH2Recovery > 0.5 ? heat.psaH2Recovery : 0.89;
    var h2 = 4 * rec * slip * (1 - Math.exp(-k)) / 84, saved = feed * h2 / (1 + h2);
    var des = typeof getActiveReformerHguMode === "function" && getActiveReformerHguMode() === "ng" ? 24485 : 26000;
    var ch4 = saved * 100000 / des / (4 * rec), steam = heat.procSteam > 0 ? heat.procSteam : 3 * feed;
    /* Response calibration that belongs with the 0.35 share. It is not the cost of a COT change (H.cotFuel). */
    var perChamber = (((feed + steam) * 0.7 + ch4 / 22.414 * 49280) / 1e6 / 0.88 + ch4 * (8570 - 4 * (1 - rec) * 2580) / 1e6) / 2;
    return perChamber > 0 ? { gcal:0.35 * heat.totalHeat, cot:0.35 * heat.totalHeat / perChamber, a:a, c:c } : null;
  }
  function optimise(cur, model, dCot, w, px){
    px = px || {};
    function sideQ(ff){ var q = { AB:0, CD:0 }; ["A","B","C","D"].forEach(function(w){ var sd = (w === "A" || w === "B") ? "AB" : "CD"; for(var r = 1; r <= 6; r++) for(var b = 1; b <= 15; b++){ var x = ff[w][r][b]; if(x.s !== "C" && x.v > 0) q[sd] += x.v; } }); return q; } /* fired heat per chamber, burner units */
    function sideQc(ff){ var q = { AB:0, CD:0 }; ["A","B","C","D"].forEach(function(w){ var sd = (w === "A" || w === "B") ? "AB" : "CD"; for(var r = 1; r <= 6; r++) for(var b = 1; b <= 15; b++){ var x = ff[w][r][b]; if(x.s !== "C" && x.v > 0) q[sd] += x.v * ROW_COT_W[r]; } }); return q; } /* fired heat per chamber weighted by row for COT (outlet rows count most) */
    var f = JSON.parse(JSON.stringify(cur.f)), Q0 = sideQ(cur.f), K = kern(), moves = [], U0 = upperShare(f), bed0 = px.bed, tipMaxNg = px.tipMaxNg, tipMaxNap = px.tipMaxNap;
    function bedOf(ff){ return isFinite(bed0) ? bed0 + BED_PER_FLUE * FLUE_PER_UPPER * (upperShare(ff) - U0) : NaN; }
    var BMIN = Number(auraP().bedMin) > 400 ? Number(auraP().bedMin) : BED_MIN;
    function bedDef(ff){ var b = bedOf(ff); return isFinite(b) ? Math.max(0, BMIN - b) : 0; }
    /* patterns: a single burner may be cut down to 0% (off), but no row may average under 50% (no full row or wall cuts) */
    function patternOk(ff, c){ var x = ff[c.w][c.r][c.b]; if(x.s === "C") return true; if(x.open < 0 || x.open > 100) return false; /* a single burner may go fully off; a whole row may not */
      var sum = 0, n = 0; for(var b3 = 1; b3 <= 15; b3++){ var z = ff[c.w][c.r][b3]; if(z.s !== "C"){ sum += z.open; n++; } } return !n || sum / n >= 50; }
    var tipK = 1;
    /* off-gas: all PSA off-gas must be burnt (no flaring). Total off-gas flow stays fixed, so its tip pressure rises as
       (open off-gas area before / after)^2; above the off-gas tip limit (default 1.0) the PSA vents to flare. */
    function ogArea(ff){ var a = 0; ["A","B","C","D"].forEach(function(w){ for(var r = 1; r <= 6; r++) for(var b = 1; b <= 15; b++){ var x = ff[w][r][b]; if(x.s === "O" || x.s === "B") a += Math.max(0, x.open) / 100; } }); return a; }
    var OG_A0 = ogArea(f), OGMAX = Math.min(1, Number(auraP().tipOg) > 0 ? Number(auraP().tipOg) : 1);
    function ogK(ff){ var a = ogArea(ff); return a > 0 && OG_A0 > 0 ? Math.pow(OG_A0 / a, 2) : 1; }
    function ogOk(ff, kBefore){ if(!isFinite(px.tipOg)) return ogK(ff) <= Math.max(1.3, kBefore); var t = px.tipOg * ogK(ff); return t <= Math.max(OGMAX, px.tipOg * kBefore) + 1e-9; }
    function tipOk(k){ var kk = Math.max(tipK, k); if(isFinite(tipMaxNg) && isFinite(px.tipNg) && px.tipNg * kk * kk > tipMaxNg) return false; if(isFinite(tipMaxNap) && isFinite(px.tipNap) && px.tipNap * kk * kk > tipMaxNap) return false; return true; }
    /* Chamber COT shift from the burner pattern. The common fuel controller holds the average COT, so AB and CD
       move by equal and opposite amounts; the average is the fuel cut (or extra fuel) needed to hold COT. */
    var QC0 = sideQc(cur.f), unit = px.heatUnit;
    function chamber(ff){
      if(!unit) return { AB:0, CD:0, avg:0 };
      var q = sideQc(ff), s = unit.cot / (Q0.AB + Q0.CD);
      var a = Math.max(-8, Math.min(8, (q.AB - QC0.AB) * s)), c = Math.max(-8, Math.min(8, (q.CD - QC0.CD) * s));
      var half = Math.round(5 * (a - c)) / 10;
      return { AB:half, CD:-half, avg:(a + c) / 2 };
    }
    /* AB/CD COT gap: never past 12 °C (or the present gap) and never past the 900 °C COT limit. */
    function gapOf(b){ return unit ? Math.abs((unit.a + b.AB) - (unit.c + b.CD)) : 0; }
    function gapOk(b){ return !unit || (!b.AB || (gapOf(b) <= Math.max(12, Math.abs(unit.a - unit.c)) && Math.max(unit.a + b.AB, unit.c + b.CD) <= COT_DESIGN_LIMIT)); }
    var searchMap=f, refs=bindField(f), side;
    function temps(ff){ side = chamber(ff); var H = heatField(ff,ff===searchMap?refs:null), T = []; ZONES.forEach(function(z, zi){ for(var ph = 1; ph <= 15; ph++){ var t0 = cur.T[zi][ph]; if(!isFinite(t0)){ T.push(NaN); continue; }
      T.push(t0 + model.beta * (H[zi][ph] - cur.H[zi][ph]) + model.gamma * (dCot + (z.ch === "ab" ? side.AB : side.CD))); } }); return T; }
    /* strict goal order: TST limit (hard) > tube life (peak + creep rate) > pre-reformer bed >= 485 > uniformity. Same total duty, so slip/fuel are handled after. */
    /* Last goals: keep the AB/CD COT gap near 5 °C, and prefer heat on the lower rows, which holds COT on less fuel. */
    function J(T){ var e = evalT(T); if(!gapOk(side) || (bedDef(f) > 0 && bedOf(f) < bed0 - 1e-9)) return Infinity; return 0.3 * Math.max(0, gapOf(side) - 5) - LOWER_ROW_GAIN * side.avg + 1000 * e.over + 30 * Math.log(e.rate) / Math.LN2 + 1.0 * e.peak + 40 * bedDef(f) + 0.3 * e.sd + 0.1 * e.cold; }
    function sameChamber(d, u){ return (d.w === "A" || d.w === "B") === (u.w === "A" || u.w === "B"); }
    var hs={};
    try{ if(typeof loadCleaningHistory==="function") hs=loadCleaningHistory() || {}; }catch(e){}
    function CLEAN(c){
      var dates=(hs[c.w] || {})["R"+c.r+"B"+c.b] || [];
      return Array.isArray(dates) && dates.some(function(d){
        var age=px.at-H.time(String(d).slice(0,10)+"T00:00");
        return age>=0 && age<90*86400000;
      });
    }
    var T = temps(f), best = J(T), makeup = {}, bedOf0 = bedOf(f), swaps = [];
    var original=H.pack(cur.f), Tstart=T.slice();
    for(var it = 0; it < (evalT(T).over > 0 ? 250 : 60); it++){
      // Each iteration changes at most two positions. Keep room for a full pair.
      if(it && H.changes(original,H.pack(f),FUEL_W).length>=H.maxMoves-1) break;
      var flat = []; ZONES.forEach(function(z, zi){ for(var ph = 1; ph <= 15; ph++) flat.push({ zi:zi, ph:ph, t:T[zi * 15 + ph - 1] }); });
      flat = flat.filter(function(x){ return isFinite(x.t); }).sort(function(a, b){ return b.t - a.t; });
      function near(list){ var seen = {}, out = []; list.forEach(function(x){ K[x.zi][x.ph].forEach(function(c){ if(c.k < (c.r >= 5 ? 0.12 : 0.25)) return; var key = c.w + c.r + "-" + c.b; if(seen[key]) return; seen[key] = 1; out.push(c); }); }); return out; }
      /* Real-plant rule: PSA Off-gas (O) burners CANNOT be pinched/throttled (25/50/75%).
         Only NG (N) burners are throttled in 25% steps; Both (B) burners are balanced via fuel swaps (Both <-> Off-gas / NG). */
      var downs = near(flat.slice(0, Math.max(8, flat.filter(function(x){ return x.t > tubeLimit().lim; }).length))).filter(function(c){ var x = f[c.w][c.r][c.b]; return (x.s === "N" && x.open >= STEP) || x.s === "B"; });
      var ups = near(flat.slice(-8)).filter(function(c){ var x = f[c.w][c.r][c.b]; return x.s === "N" && x.open <= 100 - STEP; });
      var cand = null;
      downs.forEach(function(d){
        if(f[d.w][d.r][d.b].s !== "N") return; /* only NG burners may be pinched in 25% steps */
        ups.forEach(function(u){
        if(!unit && !sameChamber(d, u)) return; /* AB <-> CD only when its COT effect can be calculated */
        if(d.w === u.w && d.r === u.r && d.b === u.b) return;
        var fd = f[d.w][d.r][d.b], fu = f[u.w][u.r][u.b];
        if(fd.s !== "N" || fu.s !== "N") return;
        var od = fd.open, ou = fu.open;
        fd.open -= STEP; fd.v = FUEL_W[fd.s] * fd.open / 100; fu.open += STEP; fu.v = FUEL_W[fu.s] * fu.open / 100;
        var okP = patternOk(f, d) && patternOk(f, u) && !(bedDef(f) > 0 && bedOf(f) < bedOf0);
        var Tn = temps(f), j = okP ? J(Tn) - (CLEAN(u) ? 0.3 : 0) + (CLEAN(d) ? 0.3 : 0) : Infinity; /* prefer firing up recently cleaned burners, cutting dirty ones */
        fd.open = od; fd.v = FUEL_W[fd.s] * od / 100; fu.open = ou; fu.v = FUEL_W[fu.s] * ou / 100;
        if(j < best - 0.2 && (!cand || j < cand.j)) cand = { d:d, u:u, j:j, T:Tn };
      }); });
      /* cut-only moves: NG burners only (never pinch Off-gas). COT controller makes up duty uniformly on lit NG/Both burners. */
      function sideList(d){ var ws = ["A","B","C","D"], out = []; ws.forEach(function(w){ for(var r = 1; r <= 6; r++) for(var b = 1; b <= 15; b++){ var x = f[w][r][b]; if(x.s !== "C" && x.v > 0) out.push(x); } }); return out; }
      function applyCut(d){ var fd = f[d.w][d.r][d.b]; if(fd.s !== "N") return null; var list = sideList(d).filter(function(x){ return x.s !== "O"; }), tot = list.reduce(function(s, x){ return s + x.v; }, 0), dv = (FUEL_W[fd.s] || 0) * STEP / 100;
        if(!(tot - dv > 0)) return null; var save = list.map(function(x){ return x.v; }), so = fd.open; fd.open -= STEP; fd.v = (FUEL_W[fd.s] || 0) * fd.open / 100;
        var others = list.filter(function(x){ return x !== fd; }), rest = others.reduce(function(s, x){ return s + x.v; }, 0), k = rest > 0 ? (tot - fd.v) / rest : 1;
        others.forEach(function(x){ x.v *= k; });
        return { undo:function(){ list.forEach(function(x, i){ x.v = save[i]; }); fd.open = so; }, k:k, side:"furnace" }; }
      /* fuel relocation & paired NG Cut+Take:
         - Swap fuel between hot Both/NG and cool lower-heat burner (Off-gas stays at 100%).
         - Paired full NG move: Cut hot NG (100% -> 0% off) + Take on cool Closed (Closed -> NG 100%) or cool Off-gas (Off-gas -> Both 100%). */
      var swapC = null, coolNear = near(flat.slice(-12));
      downs.forEach(function(d){ var fd = f[d.w][d.r][d.b]; if(!(fd.s === "B" || fd.s === "N")) return;
        coolNear.forEach(function(u){ if(!unit && !sameChamber(d, u)) return; var fu = f[u.w][u.r][u.b];
          if(fu === fd) return;
          // A swap keeps each physical opening. Either destination carrying off-gas must be fully open.
          if(fu.s !== "C" && FUEL_W[fu.s] < FUEL_W[fd.s] &&
              (fu.s === "N" || fd.open === 100) && (fd.s === "N" || fu.open === 100)){
            var k0s = ogK(f), sd = fd.s, su = fu.s; fd.s = su; fu.s = sd; fd.v = FUEL_W[fd.s] * fd.open / 100; fu.v = FUEL_W[fu.s] * fu.open / 100;
            var Tn = temps(f), j = ogOk(f, k0s) ? J(Tn) : Infinity;
            fd.s = sd; fu.s = su; fd.v = FUEL_W[sd] * fd.open / 100; fu.v = FUEL_W[su] * fu.open / 100;
            if(j < best - 0.2 && (!swapC || j < swapC.j)) swapC = { d:d, u:u, j:j, T:Tn, kind:"swap" };
          }
          if(fd.s === "N" && fd.open === 100 && (fu.s === "C" || (fu.s === "O" && fu.open === 100))){
            var sd2 = fd.s, od2 = fd.open, vd2 = fd.v, su2 = fu.s, ou2 = fu.open, vu2 = fu.v;
            var newSu = su2 === "C" ? "N" : "B";
            fd.open = 0; fd.v = 0;
            fu.s = newSu; fu.open = 100; fu.v = FUEL_W[newSu];
            var okNg = patternOk(f, d) && patternOk(f, u) && !(bedDef(f) > 0 && bedOf(f) < bedOf0);
            var Tn2 = temps(f), j2 = okNg ? J(Tn2) - (CLEAN(u) ? 0.3 : 0) + (CLEAN(d) ? 0.3 : 0) : Infinity;
            fd.s = sd2; fd.open = od2; fd.v = vd2; fu.s = su2; fu.open = ou2; fu.v = vu2;
            if(j2 < best - 0.2 && (!swapC || j2 < swapC.j)) swapC = { d:d, u:u, j:j2, T:Tn2, kind:"ngpair", newSu:newSu };
          }
        }); });
      if(swapC && (!cand || swapC.j < cand.j)) cand = swapC;
      if(!cand || evalT(T).over > 0){
        /* best NG cut on each side separately when no paired Cut+Take swap beats it */
        var bySide = {};
        downs.forEach(function(d){ if(f[d.w][d.r][d.b].s !== "N" || f[d.w][d.r][d.b].open - STEP < 0) return;
          var k0 = ogK(f), c = applyCut(d); if(!c) return; var cumK = (makeup[c.side] || 1) * c.k; var okC = patternOk(f, d) && c.k <= 1.25 && cumK <= 1.25 && tipOk(cumK) && ogOk(f, k0) && !(bedDef(f) > 0 && bedOf(f) < bedOf0); var Tn = temps(f), j = okC ? J(Tn) + (CLEAN(d) ? 0.3 : 0) : Infinity; c.undo();
          if(j < best - 0.2 && (!bySide[c.side] || j < bySide[c.side].j)) bySide[c.side] = { d:d, j:j }; });
        var sides = Object.keys(bySide);
        if(sides.length && (!cand || sides.some(function(s){ return bySide[s].j < cand.j; }))){
          sides.forEach(function(s){ var d = bySide[s].d, fc = f[d.w][d.r][d.b], fromO = fc.open, c2 = applyCut(d);
            moves.push({ w:d.w, r:d.r, b:d.b, s:fc.s, from:fromO, to:fc.open }); makeup[c2.side] = (makeup[c2.side] || 1) * c2.k; tipK = Math.max(tipK, makeup[c2.side]); });
          T = temps(f); best = J(T); continue;
        }
      }
      if(!cand) break;
      var a = f[cand.d.w][cand.d.r][cand.d.b], bb = f[cand.u.w][cand.u.r][cand.u.b];
      if(cand.kind === "swap"){ var sa = a.s, sb = bb.s; swaps.push({ hot:{ w:cand.d.w, r:cand.d.r, b:cand.d.b, s:sa }, cool:{ w:cand.u.w, r:cand.u.r, b:cand.u.b, s:sb } });
        moves.push({ w:cand.d.w, r:cand.d.r, b:cand.d.b, s:sa, sTo:sb, from:a.open, to:a.open });
        moves.push({ w:cand.u.w, r:cand.u.r, b:cand.u.b, s:sb, sTo:sa, from:bb.open, to:bb.open });
        a.s = sb; bb.s = sa; a.v = FUEL_W[a.s] * a.open / 100; bb.v = FUEL_W[bb.s] * bb.open / 100; best = cand.j; T = cand.T; continue; }
      if(cand.kind === "ngpair"){
        var sb0 = bb.s, ob0 = bb.open;
        moves.push({ w:cand.d.w, r:cand.d.r, b:cand.d.b, s:"N", from:100, to:0 });
        moves.push({ w:cand.u.w, r:cand.u.r, b:cand.u.b, s:sb0, sTo:cand.newSu, from:sb0 === "C" ? 0 : ob0, to:100 });
        a.open = 0; a.v = 0; bb.s = cand.newSu; bb.open = 100; bb.v = FUEL_W[cand.newSu];
        best = cand.j; T = cand.T; continue;
      }
      moves.push({ w:cand.d.w, r:cand.d.r, b:cand.d.b, s:a.s, from:a.open, to:a.open - STEP });
      moves.push({ w:cand.u.w, r:cand.u.r, b:cand.u.b, s:bb.s, from:bb.open, to:bb.open + STEP });
      a.open -= STEP; a.v = FUEL_W[a.s] * a.open / 100; bb.open += STEP; bb.v = FUEL_W[bb.s] * bb.open / 100;
      best = cand.j; T = cand.T;
    }
    // Rebuild duty from the final openings, independent of the path through the search.
    // Separate common paid-fuel and off-gas headers each preserve total heat.
    var initial=original, finalMap=H.pack(f), actions=H.changes(initial,finalMap,FUEL_W);
    var rebuilt=H.apply(initial,actions);
    if(!rebuilt || rebuilt.join(",")!==finalMap.join(",")) throw new Error("Incomplete burner export");
    var normalized=normalizeHeaders(initial,rebuilt,FUEL_W);
    f=normalized.f; T=temps(f); var burn=side; makeup={furnace:normalized.scale};
    tipK=normalized.scale;
    /* why tubes are still over the limit: count burners facing each one that could still be cut */
    var LIMs = tubeLimit().lim, stuck = [];
    ZONES.forEach(function(z, zi){ for(var ph = 1; ph <= 15; ph++){ var t = T[zi * 15 + ph - 1]; if(!(t > LIMs)) continue;
      var face = K[zi][ph].filter(function(c){ return c.k >= 0.3; }), lit = 0, og = 0, off = 0, rowLim = 0;
      face.forEach(function(c){ var x = f[c.w][c.r][c.b]; if(x.s === "C" || x.open <= 0) off++; else { x.open -= STEP; if(patternOk(f, c)) lit++; else rowLim++; x.open += STEP; } });
      stuck.push({ idx:zi * 15 + ph - 1, label:z.label + " PH" + ph, t:t, face:face.length, cuttable:lit, offgas:og, off:off, rowLim:rowLim }); } });
    return { finalMap:finalMap, actions:actions, moves:actions.map(function(m){
      return {w:m.w,r:m.r,b:m.b,s:m.s0,sTo:m.s,from:m.o0,to:m.open,cat:m.cat};
    }), burn:burn, stepPeaks:H.planned(actions,Tstart).reduce(function(out,step){
      // Predicted peak after each step, rebuilt from the survey map the same way as the full plan.
      out.done=out.done.concat(step);
      out.peaks.push(evalT(temps(normalizeHeaders(initial,H.apply(initial,out.done),FUEL_W).f)).peak);
      return out;
    },{done:[],peaks:[]}).peaks, swaps:swaps, stuck:stuck, T:T, e:evalT(T), makeup:makeup,
      bed:bedOf(f), bed0:bed0, upper0:U0, upper:upperShare(f), flueShift:FLUE_PER_UPPER * (upperShare(f) - U0), tipK:tipK, ogK:ogK(f), ogMax:OGMAX, sideQ0:Q0, sideQ1:sideQ(f), sideQc0:sideQc(cur.f), sideQc1:sideQc(f), fuelSplit:(function(){ /* how a common NG/naphtha fuel change splits between chambers: NG-gun heat share of each chamber's firing */
        var q = { AB:{ n:0, t:0 }, CD:{ n:0, t:0 } }; ["A","B","C","D"].forEach(function(w){ var sd = (w === "A" || w === "B") ? "AB" : "CD"; for(var r = 1; r <= 6; r++) for(var b = 1; b <= 15; b++){ var x = f[w][r][b]; if(x.s === "C" || !(x.v > 0)) continue; q[sd].t += x.v; if(x.s === "N") q[sd].n += x.v; else if(x.s === "B") q[sd].n += x.v * (FUEL_W.N / FUEL_W.B); } });
        var all = (q.AB.n + q.CD.n) / Math.max(1e-9, q.AB.t + q.CD.t), o = {}; ["AB","CD"].forEach(function(sd){ o[sd] = all > 0 && q[sd].t > 0 ? (q[sd].n / q[sd].t) / all : 1; }); return o; })() };
  }

  /* ---------- DCS: CH4 slip, COT, KPIs ---------- */
  window.__foDcs = function(){ return st.dcs; };
  function parseTs(dt){ return typeof window.parseIstMs === "function" ? window.parseIstMs(dt) : Date.parse(String(dt || "").replace(" ", "T") + "+05:30"); }
  function earliestSurveyIso(){
    var minMs = Infinity;
    try{
      (typeof cuboidGetSortedTempEntries === "function" ? cuboidGetSortedTempEntries() : []).forEach(function(e){
        var ms = e && e.dt ? parseTs(e.dt) : NaN;
        if(isFinite(ms) && ms < minMs) minMs = ms;
      });
    }catch(ex){}
    if(!isFinite(minMs)) minMs = Date.now() - 180 * 86400000;
    return new Date(minMs - 86400000).toISOString();
  }
  function fetchDcs(){
    var wantedFrom = earliestSurveyIso();
    if(st.dcs && Date.now() - st.dcsAt < 15 * 60000 && (!st.dcsFrom || st.dcsFrom <= wantedFrom)) return Promise.resolve(st.dcs);
    var url = "/api/sb";

    var tags = [].concat(TAGS.cotAB, TAGS.cotCD, [TAGS.ch4, TAGS.o2, TAGS.o2Lab, TAGS.flue, TAGS.feed, TAGS.psa1, TAGS.procSteam, TAGS.combAirFlow, TAGS.combAirTemp, TAGS.stackTemp, TAGS.offgas, TAGS.bed, TAGS.tipOg, TAGS.tipNg, TAGS.tipNap, TAGS.fuelNap, TAGS.fuelNg]);
    return fetch(url + "/rest/v1/rpc/tube_life_hourly", { method:"POST", headers:{ "Content-Type":"application/json" },
      body:JSON.stringify({ p_tags:tags, p_from:wantedFrom }) })
      .then(function(r){ if(!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function(rows){
        var by = {}; function put(k, h, v){ (by[k] = by[k] || {})[h] = v; }
        (rows || []).forEach(function(r){ var v = Number(r.v), h = Date.parse(r.h); if(!isFinite(v) || !isFinite(h)) return;
          var k = TAGS.cotAB.indexOf(r.t) >= 0 ? "cotAB" : TAGS.cotCD.indexOf(r.t) >= 0 ? "cotCD" : Object.keys(TAGS).filter(function(x){ return TAGS[x] === r.t; })[0];
          if(!k) return; var rg = RANGE[k.indexOf("cot") === 0 ? "cot" : k]; if(rg && (v < rg[0] || v > rg[1])) return;
          if(k.indexOf("cot") === 0 && by[k] && by[k][h] != null && (r.t === TAGS.cotAB[1] || r.t === TAGS.cotCD[1])) return;
          put(k, h, v); });
        st.dcs = by; st.dcsAt = Date.now(); st.dcsFrom = wantedFrom; return by;
      });
  }
  function series(by, k){ var o = by[k] || {}; return Object.keys(o).map(Number).sort(function(a, b){ return a - b; }).map(function(h){ return { h:h, v:o[h] }; }); }
        /* Auto-fit live Pre-reformer Bed coupling from completed buckets (shrunk toward HGU-3 empirical prior 0.126 / 0.404) */
  function fitBed(by,at){
          function ols(xs, ys, prior, w){
            if(xs.length < 20) return prior;
            var mx = mean(xs), my = mean(ys), sxx = 0, sxy = 0;
            for(var i = 0; i < xs.length; i++){ sxx += (xs[i] - mx) * (xs[i] - mx); sxy += (xs[i] - mx) * (ys[i] - my); }
            if(!(sxx > 1)) return prior;
            var sl = sxy / sxx;
            return (xs.length * sl + w * prior) / (xs.length + w);
          }
          var bfX = [], bfY = [], fcX = [], fcY = [];
          Object.keys(by.flue || {}).forEach(function(h){
            if(+h+3600000>at || (at>=H.regime && +h<H.regime)) return;
            var fl = by.flue[h], bd = by.bed && by.bed[h];
            if(isFinite(fl) && isFinite(bd)){ bfX.push(fl); bfY.push(bd); }
            var cA = by.cotAB && by.cotAB[h], cC = by.cotCD && by.cotCD[h];
            if(isFinite(fl) && isFinite(cA) && isFinite(cC)){ fcX.push((cA + cC) / 2); fcY.push(fl); }
          });
          BED_PER_FLUE = Math.max(0.05, Math.min(0.25, ols(bfX, bfY, 0.126, 30)));
          FLUE_PER_COT = Math.max(0.15, Math.min(0.80, ols(fcX, fcY, 0.404, 30)));
          window.__foBedFit = { bedPerFlue: BED_PER_FLUE, fluePerCot: FLUE_PER_COT, bedf: BED_PER_FLUE * FLUE_PER_COT, n: bfX.length };
  }

  function kpi(by,k,customAt){
    var at=H.number(customAt)?customAt:window.__foAt;
    if(!H.number(at)) return null;
    // UTC hourly bins close one hour after their timestamp. Never consume a future bin.
    var s=series(by,k).filter(function(x){return x.h+3600000<=at && x.h>=at-30*86400000;});
    var last=s[s.length-1];
    if(!last || at-last.h>9*3600000) return null;
    var a=s.map(function(x){return x.v;}), m=median(a), mad=median(a.map(function(x){return Math.abs(x-m);}))*1.4826;
    return {cur:last.v,at:last.h,mode:"completed-hour",n:s.length,med:m,z:mad>0?(last.v-m)/mad:0};
  }
  function kpiAfter(by, k, t0, tNext){
    if(!by || !isFinite(t0)) return null;
    var s = series(by, k); if(!s.length) return null;
    var end = isFinite(tNext) && tNext > t0 ? tNext : (t0 + 10 * 3600000);
    /* In shift-end regime, survey t0's own shift average sits at [t0+1h..t0+6h], so post-survey DCS is tNext's bucket or continuous > t0+2h */
    var cont = s.filter(function(p){ return p.h > t0 + 3600000 && p.h <= end; });
    if(cont.length >= 2) return cont[cont.length - 1].v;
    if(isFinite(tNext)){
      var nextK = kpi(by, k, tNext, tNext + 8 * 3600000, true);
      if(nextK && isFinite(nextK.cur)) return nextK.cur;
    }
    return cont.length ? cont[0].v : null;
  }
  window.__foKpiAt = kpi;
  window.__foKpiAfter = kpiAfter;
  function fromKpis(k,at){
    function v(key){return k[key]?k[key].cur:NaN;}
    if(!window.__reformerCalcAtSource) return null;
    var t={};
    Object.keys(k).forEach(function(key){if(k[key] && k[key].mode==="settled") t[key]=k[key].at;});
    return window.__reformerCalcAtSource({__isHistorical:true,__at:at,__times:t,abCot:v("cotAB"),cdCot:v("cotCD"),
      flueGas:v("flue"),feedFlowKgh:v("feed"),psa1Flow:v("psa1"),psa2Flow:v("offgas"),ngFlow:v("fuelNg"),
      naphthaFuel:Math.max(0,v("fuelNap")-500),excessO2Lab:t.o2Lab?v("o2Lab"):NaN,excessO2:v("o2"),
      procSteam:v("procSteam"),combAirFlow:v("combAirFlow"),combAirTemp:v("combAirTemp"),stackTemp:v("stackTemp")});
  }
  function buildHistHeatFromDcs(by,p,at){
    var k={}; Object.keys(TAGS).forEach(function(key){k[key]=kpi(by,key,at);});
    return fromKpis(k,at);
  }
  function rawWindow(at){
    var past=at<H.tagsLive, start=new Date(at-(past?H.hist:1200000)).toISOString(), end=new Date(at+(past?H.hist:0)).toISOString();
    var url="/api/sb/rest/v1/plant_data_history?select=tag_id,value,recorded_at,unit,source&recorded_at=gte."+start+
      "&recorded_at=lte."+end+"&order=recorded_at.desc,tag_id.asc&limit=1000";
    // Page through the whole window: a 3 h history window can hold several thousand rows.
    function page(offset,all){
      return fetch(url+"&offset="+offset,{cache:"no-store"}).then(function(r){if(!r.ok) throw new Error("DCS");return r.json();}).then(function(rows){
        all=all.concat(rows);
        return rows.length>=1000 && offset<9000 ? page(offset+1000,all) : all;
      });
    }
    var dcs={}; Object.keys(TAGS).forEach(function(k){if(k!=="o2Lab") dcs[k]=TAGS[k];});
    var labUrl="/api/sb/rest/v1/plant_data_history?select=id,tag_id,value,recorded_at,source&tag_id=eq."+TAGS.o2Lab+
      "&recorded_at=gte."+new Date(at-7200000).toISOString()+"&recorded_at=lte."+new Date(at).toISOString()+"&order=recorded_at.desc,id.desc&limit=50";
    var lab=fetch(labUrl,{cache:"no-store"}).then(function(r){if(!r.ok) throw new Error("O2");return r.json();});
    return Promise.all([page(0,[]),lab]).then(function(got){
      var rows=got[0], sample=H.settled(rows,dcs,RANGE,at), measured=H.labSample(got[1],at);
      if(measured) sample.values.o2Lab=measured;
      if(rows.length>=10000) sample.issues.push("Truncated window");
      return sample;
    }).catch(function(){return {values:{},issues:["DCS window unavailable"]};});
  }
  H.weights=function(p,hm){
    var e=p.entry || {}, gN=0,gO=0;
    if(!hm && window.__reformerCalcAtSource && [e.psa1Og,e.psa2Og,e.naphthaFuel,e.naphthaTipP].every(function(x){return H.read(x)!==null;})){
      hm=window.__reformerCalcAtSource({__isHistorical:true,psa1Flow:+e.psa1Og,psa2Flow:+e.psa2Og,naphthaFuel:+e.naphthaFuel,ngFlow:+e.naphthaTipP});
    }
    if(!hm || !hm.ngIsLive || !(hm.ngHeat+hm.napHeat>0) || !(hm.psa1Heat+hm.psa2Heat>0)) return null;
    var map=H.profile(p).map;
    if(!map) return null;
    map.forEach(function(x){if(/[NB]/.test(x)) gN+=+x.slice(1)/100;if(/[OB]/.test(x)) gO+=+x.slice(1)/100;});
    if(!gN || !gO) return null;
    var qN=(hm.ngHeat+hm.napHeat)/gN,qO=(hm.psa1Heat+hm.psa2Heat)/gO;
    return {B:1,N:qN/(qN+qO),O:qO/(qN+qO),C:0,qN:qN,qO:qO,qB:qN+qO,gN:gN,gO:gO};
  };
  window.__foBuildHistHeat = buildHistHeatFromDcs;
  function slipTarget(med){ try{ var t = Number(localStorage.getItem("furnaceOptSlipTarget")); if(t > 0) return t; }catch(e){} return med; }
  window.furnaceOptSetSlipTarget = function(v){ try{ if(Number(v) > 0) localStorage.setItem("furnaceOptSlipTarget", String(Number(v))); else localStorage.removeItem("furnaceOptSlipTarget"); }catch(e){} if(typeof runCuboidAiPrediction === "function") runCuboidAiPrediction(); };

  var runId=0;
  window.furnaceOptRun = function(currentProfile, historyProfiles){
    var host = document.getElementById("stack-opt-body"); if(!host) return;
    try{
      var at=H.time(currentProfile.dt), token=++runId, isHistView=true;
      var fw=H.weights(currentProfile), fallback={B:1,N:0.55,O:0.45,C:0};
      FUEL_W=fw || fallback;
      var cs=surveyFromProfile(currentProfile,FUEL_W);
      var survey=H.profile(currentProfile);
      survey.weights=fw;
      if(!cs){
        window.__furnaceOptLast = { emptySurvey:true, survey:survey, quality:["No TST"], at:Date.now(), surveyDt:currentProfile.dt || "", surveyAt:window.__foAt, nextAt:window.__foNextAt, isHistorical:isHistView, noDcs:true, burnersRecorded:!!(currentProfile && currentProfile.entry && currentProfile.entry.burnersRecorded === true), limit:tubeLimit().lim, cur:{ e:{ peak:NaN, sd:0, rate:0, life:NaN, nOver:0 }, T:[] }, plans:[{ name:"Priority plan", p:{ moves:[], swaps:[], stuck:[], T:[], e:{ peak:NaN, sd:0, life:NaN }, makeup:{} } }], bestIdx:0 };
        if(!window.__auraLedgerRebuilding) host.innerHTML = '<div class="stack-ai-empty">The optimiser needs a saved TST survey with peep-hole readings.</div>';
        try{ window.dispatchEvent(new Event("furnaceopt:done")); }catch(evErr){}
        return;
      }
      var histReal=(historyProfiles || []).filter(function(p){return H.time(p.dt)>=H.start && H.time(p.dt)<at;}).sort(function(a,b){return H.time(a.dt)-H.time(b.dt);});
      var prior=[], training=[];
      histReal.forEach(function(p){
        var x=H.profile(p); x.weights=H.weights(p);
        prior.push(x);
        if(!x.weights || !x.map || (x.at<H.regime)!==(at<H.regime)) return;
        var item=surveyFromProfile(p,x.weights);
        if(item) training.push(item);
      });
      var nMock=0, surveys, model, rmse, band;
      var T = [], Tflat = [];
      ZONES.forEach(function(z, zi){ T[zi] = []; var vals = (currentProfile.zones[z.key] && currentProfile.zones[z.key].values) || [];
        var ok = vals.map(Number).filter(function(v){ return v > 700 && v < 1100; }), zm = median(ok);
        for(var ph = 1; ph <= 15; ph++){ var y = Number(vals[ph - 1]); T[zi][ph] = (isFinite(y) && y>700) ? y : NaN; Tflat.push(T[zi][ph]); } });
      var cur = { f:cs.f, H:cs.H, T:T, e:evalT(Tflat) };
      var suspects = [];
      ZONES.forEach(function(z, zi){ var vals = ((currentProfile.zones[z.key] && currentProfile.zones[z.key].values) || []).map(Number), ok = vals.filter(function(v){ return v > 700 && v < 1100; }), zm = median(ok);
        vals.forEach(function(v, i){ if(!(v > 700 && v < 1100)) return; var nb = []; for(var q = i - 2; q <= i + 2; q++){ if(q !== i && vals[q] > 700 && vals[q] < 1100) nb.push(vals[q]); } var nm = median(nb);
          if(v>=950 || (isFinite(nm) && v - nm > 40)) suspects.push({ idx:zi * 15 + i, label:(z.label || z.key) + " PH" + (i + 1), t:v, nm:nm, dropped:false }); }); });
      host.innerHTML = '<div class="stack-ai-empty">Optimising burner firing…</div>';
      var finish = function(results){
        if(token!==runId) return;
        var by=results[0] || {}, sample=results[1], kpis={},cotBox=null,dCot=0;
        fitBed(by,at);
        Object.keys(TAGS).forEach(function(k){kpis[k]=sample.values[k] || kpi(by,k,at);});
        // TI-2412 is an outlet measurement. Preserve it as context only.
        kpis.preOutlet=kpis.bed;
        kpis.bed=H.number(survey.bed) && survey.bed>=350 && survey.bed<=650 ?
          {cur:survey.bed,mode:"survey minimum",at:at,n:1,unit:"°C"}:null;
        if(!kpis.bed && (typeof getActiveReformerHguMode!=="function" || getActiveReformerHguMode()!=="ng")) sample.issues.push("Measured bed minimum missing");
        var surveyHeat=fromKpis(sample.values,at);
        // A user-provided S/C reading for this shift is used first; the calculated value is kept alongside.
        var scGiven=H.scProvided ? H.scProvided(currentProfile.dt) : null;
        if(surveyHeat && scGiven!==null){
          surveyHeat.scCalc=H.number(surveyHeat.scRatio) ? surveyHeat.scRatio : null;
          surveyHeat.scRatio=scGiven; surveyHeat.scSource="provided";
        }
        var scAssumed=!(surveyHeat && H.number(surveyHeat.scRatio));
        var noDcs=!!sample.issues.length;
        if(!scAssumed) kpis.sc={cur:surveyHeat.scRatio,mode:surveyHeat.scSource==="provided"?"provided":"settled",at:at};
        if(!noDcs) fw=H.weights(currentProfile,surveyHeat) || fw;
        if(!fw) sample.issues.push("Unmeasured header weights");
        FUEL_W=fw || fallback; survey.weights=fw;
        cs=surveyFromProfile(currentProfile,FUEL_W);
        cur.f=cs.f; cur.H=cs.H;
        surveys=[cs].concat(training); model=fit(surveys);rmse=loso(surveys,model);band=Math.max(6,isFinite(rmse)?rmse:15);
        var forecast=H.forecast(prior.concat([survey]),tubeLimit().lim).pop();
        if(!noDcs){
          var slip = kpis.ch4 ? kpis.ch4.cur : (isHistView ? NaN : num(currentProfile.process.methaneSlip)), target = slipTarget(kpis.ch4 ? kpis.ch4.med : slip);
          var cAB = kpis.cotAB ? kpis.cotAB.cur : (isHistView ? NaN : num(currentProfile.process.abCot)), cCD = kpis.cotCD ? kpis.cotCD.cur : (isHistView ? NaN : num(currentProfile.process.cdCot));
          scAssumed = !(kpis.sc && isFinite(kpis.sc.cur));
          var smr = window.__foSmrKinetics(mean([cAB, cCD]), 22, !scAssumed ? kpis.sc.cur : 3.0, slip);
          if(slip > 0 && target > 0 && isFinite(cAB) && isFinite(cCD)){
            dCot = Math.max(-20, Math.min(20, Math.log(target / slip) / smr.plantSlope));
            var cotHi = Math.max(isFinite(cAB) ? cAB : -Infinity, isFinite(cCD) ? cCD : -Infinity), capped = false;
            if(isFinite(cotHi) && cotHi + dCot > COT_DESIGN_LIMIT){ dCot = COT_DESIGN_LIMIT - cotHi; capped = true; } /* never push COT past design */
            var tr = makeRupture(), after = cur.e.peak + model.gamma * dCot;
            cotBox = { slip:slip, target:target, cotAB:cAB, cotCD:cCD, cotStar:mean([cAB, cCD]) + dCot, dCot:dCot, capped:capped, lifeBefore:cur.e.life, lifeAfter:tr(after) / (8760 * 0.96), smr:smr, scAssumed:scAssumed };
          }
        }
        var ap = auraP(), px = { heatUnit:noDcs ? null : heatShiftUnit(surveyHeat,kpis), at:at,bed:kpis && kpis.bed ? kpis.bed.cur : NaN, tipNg:kpis && kpis.tipNg ? kpis.tipNg.cur : NaN, tipNap:kpis && kpis.tipNap ? kpis.tipNap.cur : NaN, tipOg:kpis && kpis.tipOg ? kpis.tipOg.cur : NaN,
          tipMaxNg:Number(ap.tipNg) > 0 ? Number(ap.tipNg) : NaN, tipMaxNap:Number(ap.tipNap) > 0 ? Number(ap.tipNap) : NaN };
        var plans = [{ name:"Priority plan", sub:"TST → tube life → bed → uniformity", w:{} }]
          .map(function(pl){ pl.p = optimise(cur, model, 0, pl.w, px); /* burner moves at constant duty; COT, chamber balance and O2 are set after, in goal order */ pl.score = pl.p.e.peak + 2 * pl.p.e.sd; return pl; });
        var bestIdx = 0; (function(){ var over = cur.e.peak > tubeLimit().lim, bi = 0, bv = Infinity; plans.forEach(function(pl, i){ var v = over ? pl.p.e.peak : pl.score; if(v < bv){ bv = v; bi = i; } }); bestIdx = bi; })();
        window.__foLifeAt = function(t){ return makeRupture()(t) / (8760 * 0.96); };
        window.__furnaceOptLast = { at:Date.now(),survey:survey,forecast:forecast,quality:sample.issues, fuelW:JSON.parse(JSON.stringify(FUEL_W)), fw:fw, px:px, beta:model.beta, rmse:rmse, nObs:model.n, cur:{ e:cur.e, T:Tflat }, surveyDt:currentProfile.dt || "", surveyAt:window.__foAt, nextAt:window.__foNextAt, isHistorical:isHistView, noDcs:noDcs, scAssumed:scAssumed, surveyHeat:surveyHeat, entryO2:currentProfile.process ? num(currentProfile.process.excessO2) : NaN, burnersRecorded:!!(currentProfile.entry && currentProfile.entry.burnersRecorded === true), gamma:model.gamma, nMock:nMock, plans:plans, bestIdx:bestIdx, band:band, cotBox:cotBox, kpis:kpis, nSurveys:surveys.length, suspects:suspects, limit:tubeLimit().lim };
        if(!window.__auraLedgerRebuilding) host.textContent="Information only · scenario under validation. See Advisor for the survey and uncertainty.";
        try{ window.dispatchEvent(new Event("furnaceopt:done")); }catch(evErr){}
      };
      return Promise.all([fetchDcs().catch(function(){return null;}),rawWindow(at)]).then(finish).catch(function(e){
        if(token!==runId) return;
        window.__furnaceOptLast=null; console.error("[FurnaceOpt]",e);
        window.dispatchEvent(new Event("furnaceopt:done"));
      });
    }catch(err){ console.error("[FurnaceOpt]", err); host.innerHTML = '<div class="stack-ai-empty">Optimiser could not run on this data.</div>'; try{ window.dispatchEvent(new Event("furnaceopt:done")); }catch(evErr){} }
  };
})();
