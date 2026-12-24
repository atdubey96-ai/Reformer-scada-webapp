/* Read-only projection of a saved plan or explicit what-if. Never re-optimise a saved shift. */
(function (H) {
  "use strict";
  var num = H.number,
    fuels = { B: "NG/naphtha + off-gas", N: "NG/naphtha", O: "Off-gas", C: "Cold" };

  function state(code) {
    if (!code) return "—";
    var fuel = fuels[code.charAt(0)],
      open = +code.slice(1);
    if (open === 0) return code.charAt(0) === "C" ? "Cold" : fuel + " closed";
    if (open === 100) return fuel + " full";
    return fuel + " " + ({ 25: "¼", 50: "½", 75: "¾" }[open] || String(open / 100)) + " open";
  }

  // Plain valve instruction: which valve (NG/naphtha or off-gas) and its opening before -> after.
  function action(s0, o0, s, open) {
    function valves(k, v) {
      return { "NG/naphtha": k === "N" || k === "B" ? v : 0, "off-gas": k === "O" || k === "B" ? v : 0 };
    }
    var a = valves(s0, o0), b = valves(s, open), change = [], keep = [];
    ["NG/naphtha", "off-gas"].forEach(function (k) {
      if (a[k] !== b[k]) {
        var verb = b[k] === 0 ? "Close" : a[k] === 0 ? "Open" : b[k] > a[k] ? "Increase" : "Reduce";
        change.push(verb + " " + k + " valve " + a[k] + "% → " + b[k] + "%");
      } else if (b[k] > 0) keep.push("keep " + k + " valve at " + b[k] + "%");
    });
    if (!change.length) return "No change";
    return change.join(", ") + (keep.length ? "; " + keep.join(", ") : "");
  }

  function validMove(m) {
    return (
      !!m &&
      typeof m.w === "string" &&
      /^[A-D]$/.test(m.w) &&
      num(m.r) &&
      m.r % 1 === 0 &&
      m.r >= 1 &&
      m.r <= 6 &&
      num(m.b) &&
      m.b % 1 === 0 &&
      m.b >= 1 &&
      m.b <= 15 &&
      [m.s0, m.s].every(function (s) {
        return typeof s === "string" && /^[BNOC]$/.test(s);
      }) &&
      [m.o0, m.open].every(function (v) {
        return num(v) && v >= 0 && v <= 100;
      }) &&
      (m.s0 !== "C" || m.o0 === 0) &&
      (m.s !== "C" || m.open === 0)
    );
  }

  // A direction is available from the move category or a change on the same fuel.
  // The optimiser scores the full pattern. It does not save a causal effect per burner.
  function direction(m) {
    if (m.cat === "cut") return "Reduce local heat";
    if (m.cat === "take") return "Redistribute heat here";
    if (m.s0 === m.s && m.o0 > m.open) return "Lower firing";
    if (m.s0 === m.s && m.o0 < m.open) return "Higher firing";
    if (!m.open) return "Firing removed";
    if (!m.o0) return "Firing added";
    return "Fuel mix changed";
  }

  var STEP = 6;

  function isHold(reason, limit) {
    return /^TST limit$/.test(reason) || /^TST ≥/.test(reason) || /O[2₂]-LOW/.test(reason);
  }

  // Split a plan into steps of six. Each step pairs cuts near the hottest tubes with takes near
  // the coolest tubes, so heat and COT stay about level. Later steps follow the next survey.
  function steps(moves, size) {
    var cuts = [], takes = [], other = [], out = [];
    moves.forEach(function (m) {
      (m.delta < 0 ? cuts : m.delta > 0 ? takes : other).push(m);
    });
    function hot(a, b) {
      return (num(b.local) ? b.local : -1e9) - (num(a.local) ? a.local : -1e9);
    }
    cuts.sort(hot);
    other.sort(hot);
    takes.sort(function (a, b) {
      return (num(a.local) ? a.local : 1e9) - (num(b.local) ? b.local : 1e9);
    });
    var half = Math.ceil(size / 2);
    while (cuts.length || takes.length || other.length) {
      var step = [];
      var nc = Math.min(cuts.length, half),
        nt = Math.min(takes.length, size - nc);
      if (nt < half) nc = Math.min(cuts.length, size - nt);
      for (var i = 0; i < Math.max(nc, nt); i++) {
        if (i < nc) step.push(cuts.shift());
        if (i < nt) step.push(takes.shift());
      }
      while (step.length < size && other.length) step.push(other.shift());
      out.push(step);
    }
    return out;
  }

  function inspect(d, shift) {
    var r = d.row,
      x = d.x,
      list = Array.isArray(r.askMoves) ? r.askMoves : [],
      seen = {};
    var map = H.validMap(x.map) ? x.map : null;
    var next = d.y && d.y.at === x.at + H.step ? d.y : {};
    var nextMap = H.validMap(next.map) ? next.map : null;
    var result = { moves: [], next: next, mismatches: 0, issues: [], holds: [], cautions: [], steps: [], matches: null };
    var sc = r.sc || {},
      o = r.o2 || {},
      limit = num(r.limit) ? r.limit : 970,
      stats = H.stats(x.t, limit);
    var malformed = !!r.model && !Array.isArray(r.askMoves);
    list.forEach(function (m) {
      if (!validMove(m)) {
        malformed = true;
        return;
      }
      var index = "ABCD".indexOf(m.w) * 90 + (m.r - 1) * 15 + m.b - 1;
      if (seen[index]) malformed = true;
      seen[index] = true;
      var before = m.s0 + String(m.o0),
        after = m.s + String(m.open);
      var different = !!map && map[index] !== before;
      if (different) result.mismatches++;
      // Same column and nearest observation band (model row centres 1.5 and 3.5).
      // This is temperature context, not a claim of a one-burner causal effect.
      var side = /[AB]/.test(m.w) ? "AB" : "CD",
        upper = m.r > 2;
      var point = (side === "AB" ? 0 : 30) + (upper ? 15 : 0) + m.b - 1;
      var local = x.t[point];
      var fire0 = m.s0 === "C" ? 0 : m.o0,
        fire1 = m.s === "C" ? 0 : m.open;
      result.moves.push({
        index: index,
        local: num(local) ? local : null,
        delta: fire1 - fire0,
        location: m.w + " · R" + m.r + " · B" + m.b,
        nearby: num(local) ? side + " " + (upper ? "top" : "bottom") + " · " + local + " °C" : "",
        actual: state(map && map[index]),
        before: state(before),
        after: state(after),
        action: action(m.s0, m.o0, m.s, m.open),
        next: state(nextMap && nextMap[index]),
        different: different,
        reason: direction(m)
      });
    });
    if (!map) result.issues.push("Survey burner map unavailable");
    if (malformed) result.issues.push("Invalid or duplicate burner record");
    if (result.mismatches)
      result.issues.push(result.mismatches + " of " + list.length + " starting states differ from the survey");
    if (!shift || (!d.preview && shift.conflict))
      result.issues.push((shift && shift.note) || "Shift cannot be paired");
    if (r.input && (!r.input.survey || !H.sameSurvey(r, x))) result.issues.push("Survey inputs have changed");
    if (map && !malformed && !result.mismatches && r.input && list.length) {
      var finalMap = H.apply(map, list);
      if (!finalMap || !H.validMap(r.finalMap) || H.canonical(finalMap) !== H.canonical(r.finalMap))
        result.issues.push("Target map cannot be verified");
    }
    if (!d.preview && !result.issues.length && nextMap && list.length) result.matches = H.match(list, nextMap);
    // Only two rules stop the plan: TST at the hard limit and O2-LOW (user decision, 21 Dec 2026).
    // Everything else is shown as a caution beside the moves.
    var caution = result.cautions;
    if (stats.hot) result.holds.push("TST ≥ " + limit + " °C");
    else if (stats.watch) caution.push("TST watch ≥ 950 °C · recheck hot readings");
    if (stats.n < 60) caution.push("Incomplete TST");
    // Calculated O2 below 1.5% is a caution to measure, not a hold (user, 24 Dec 2026).
    if (o.lowO2 || (num(o.from) && o.from < 1.5 && !o.lowCalc && o.source === "Lab")) result.holds.push("O₂-LOW · Add-Air · COT increase blocked");
    else if (o.lowCalc || (num(o.from) && o.from < 1.5)) caution.push("Low O₂ (calculated " + o.from.toFixed(1) + "%) · please measure");
    if (sc.low || (num(sc.val) && sc.val < Math.max(2.5, sc.min || 0)))
      caution.push("SC-LOW" + (num(sc.val) ? " " + sc.val.toFixed(2) : ""));
    // O2 is shown as a calculated value until AI-2401 is corrected, not as a caution.
    // Process steam was only logged from 13 Dec; earlier shifts are not flagged.
    var tagsLive = Date.parse("2026-12-13T00:00:00+05:30");
    if (!sc.low && !num(sc.val) && !(d.x && d.x.at < tagsLive)) caution.push("S/C unavailable");
    if (
      list.some(function (m) {
        return validMove(m) && /[BO]/.test(m.s) && m.open !== 100;
      })
    )
      caution.push("Off-gas opening conflict");
    (Array.isArray(r.reasons) ? r.reasons : []).forEach(function (reason) {
      if (/^Move budget$/.test(reason)) return; // handled by steps of six
      reason = plain(reason, r, caution);
      if (!reason) return;
      var target = isHold(reason, limit) ? result.holds : caution;
      if (target.indexOf(reason) < 0 && result.holds.indexOf(reason) < 0 && caution.indexOf(reason) < 0)
        target.push(reason);
    });
    // High slip stays visible even when the plan does not raise it.
    if (H.slipHigh(r) && !caution.some(function (c) { return /^CH4 slip/.test(c); })) caution.push("CH4 slip > 3.5 %");
    result.steps = steps(result.moves, STEP);
    return result;
  }

  /* Stored records carry engine wording. Show each problem once, in plain words,
     and drop checks that were retired (user, 21 Dec 2026: no nudges for non-issues). */
  function plain(reason, r, shown) {
    if (/^(O2 unavailable|O2 timestamp check failed|O2 untrusted)$/.test(reason)) return null;
    if (/^(Kinetics unavailable|S\/C unavailable)$/.test(reason))
      return r.input && r.input.survey && r.input.survey.at < Date.parse("2026-12-13T00:00:00+05:30") ? null : "S/C unavailable";
    if (/^(Repeat pyrometer check|TST margin unproven)$/.test(reason))
      return shown.some(function (c) { return /^TST watch/.test(c); }) ? null : "TST margin unproven";
    // The analyses are confirmed (user, 21 Dec 2026). The check failed only because PSA-2's
    // C3H6/C4/C5 have no slot in the website's component list, so its saved total is below 100 %.
    if (/^Confirm PSA gas analyses$/.test(reason)) return null;
    if (/^CH4 slip$/.test(reason)) {
      var slip = num(r.slip1) ? r.slip1 : r.slip0;
      return num(slip) && slip > 3.5 ? "CH4 slip > 3.5 %" : null;
    }
    // PI-2501A has never delivered data; the tip limit applies only when it is measured.
    if (/^Off-gas tip unverified$/.test(reason)) return null;
    if (/^Off-gas pressure$/.test(reason)) return num(r.tip) && r.tip > 1 ? "Off-gas tip > 1.0" : null;
    // DCS window checks on stored records judged plumbing, not the plant: tags such as air,
    // steam and stack did not exist before 13 Dec, and pushes were stamped with Excel time
    // before 21 Dec. The user confirmed the DCS data is complete (21 Dec 2026), so these stay hidden.
    if (/^(Incomplete 20 min DCS window|Sparse |Stale or skewed DCS|Writer unverified|Feed discontinuity|Duplicate |Fuel unverified|Truncated window|DCS window unavailable)/.test(reason))
      return null;
    return reason;
  }

  H.burners = { inspect: inspect, action: action, steps: steps, isHold: isHold, plain: plain, STEP: STEP };
})(typeof window !== "undefined" ? window.HGU : require("./advisor-core.js").HGU);
