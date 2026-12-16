/* Read-only projection of a saved plan or explicit what-if. Never re-optimise a saved shift. */
(function (H) {
  "use strict";
  var num = H.number,
    fuels = { B: "NG + off-gas", N: "NG", O: "Off-gas", C: "Cold" };

  function state(code) {
    if (!code) return "—";
    var fuel = fuels[code.charAt(0)],
      open = +code.slice(1);
    if (open === 0) return code.charAt(0) === "C" ? "Cold" : fuel + " closed";
    if (open === 100) return fuel + " full";
    return fuel + " " + ({ 25: "¼", 50: "½", 75: "¾" }[open] || String(open / 100)) + " open";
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

  function inspect(d, shift) {
    var r = d.row,
      x = d.x,
      list = Array.isArray(r.askMoves) ? r.askMoves : [],
      seen = {};
    var map = H.validMap(x.map) ? x.map : null;
    var next = d.y && d.y.at === x.at + H.step ? d.y : {};
    var nextMap = H.validMap(next.map) ? next.map : null;
    var result = { moves: [], next: next, mismatches: 0, issues: [], holds: [], matches: null };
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
      result.moves.push({
        location: m.w + " · R" + m.r + " · B" + m.b,
        nearby: num(local) ? side + " " + (upper ? "top" : "bottom") + " · " + local + " °C" : "",
        actual: state(map && map[index]),
        before: state(before),
        after: state(after),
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
    if (stats.hot) result.holds.push("TST ≥ " + limit + " °C");
    else if (stats.watch) result.holds.push("TST watch ≥ 950 °C");
    if (stats.n < 60) result.holds.push("Incomplete TST");
    if (o.lowO2 || (num(o.from) && o.from < 1.5)) result.holds.push("O₂-LOW · Add-Air · COT increase blocked");
    if (sc.low || (num(sc.val) && sc.val < Math.max(2.8, sc.min || 0)))
      result.holds.push("SC-LOW" + (num(sc.val) ? " " + sc.val.toFixed(2) : ""));
    if (o.untrusted || o.skewed || !num(o.from)) result.holds.push("O₂ unverified");
    if (!sc.low && !num(sc.val)) result.holds.push("S/C unavailable");
    if (list.length > 6) result.holds.push("More than six changes");
    if (
      list.some(function (m) {
        return validMove(m) && /[BO]/.test(m.s) && m.open !== 100;
      })
    )
      result.holds.push("Off-gas opening conflict");
    (Array.isArray(r.reasons) ? r.reasons : []).forEach(function (reason) {
      if (result.holds.indexOf(reason) < 0) result.holds.push(reason);
    });
    return result;
  }

  H.burners = { inspect: inspect };
})(typeof window !== "undefined" ? window.HGU : require("./advisor-core.js").HGU);
