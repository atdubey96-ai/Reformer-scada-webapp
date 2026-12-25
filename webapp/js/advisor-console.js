/* Shared Console and phone presentation. No model evaluation, ledger edits, or control commands. */
(function (H) {
  "use strict";
  var V = H.view,
    C = H.charts,
    esc = V.escape,
    num = H.number,
    point = V.point,
    ist = V.ist;
  var paths = {
    pause: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9.8 8.5v7m4.4-7v7",
    down: "M6 9l6 6 6-6",
    right: "M9 6l6 6-6 6",
    left: "M15 6l-6 6 6 6",
    arrow: "M4 12h16m-6-6 6 6-6 6",
    trend: "M3 18l7-7 4 4 7-8m-6 0h6v6",
    waves: "M2 12h5l3-8 4 16 3-8h5",
    meter: "M3 18a10 10 0 1 1 18 0M12 15l5-6M5 12h1m2-5 .5 1M12 6v1M19 12h-1",
    chart: "M4 4v16h17M8 15v-4m5 4V6m5 9V9",
    thermo: "M9 14.7V5a3 3 0 0 1 6 0v9.7a5 5 0 1 1-6 0ZM12 10v8m-1 0h2M18 5h2m-2 4h2",
    warn: "M10.3 4a2 2 0 0 1 3.4 0l8.5 14.5a2 2 0 0 1-1.7 3H3.5a2 2 0 0 1-1.7-3ZM12 9v5m0 3.5v.1",
    alert: "M12 8v5m0 3v.1M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0",
    settings: "M4 7h5m4 0h7M4 17h10m4 0h2M9 4h4v6H9Zm5 10h4v6h-4Z",
    calendar: "M4 5h16a1 1 0 0 1 1 1v14H3V6a1 1 0 0 1 1-1M7 3v4m10-4v4M3 10h18",
    eye: "M2 12q10-16 20 0-10 16-20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
    clock: "M12 6v6l4 2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0",
    history: "M3 5v6h6M3 11a9 9 0 1 1 2 7M12 7v5l4 2",
    shield: "M12 2q5 3 9 3v6q-1 8-9 11-8-3-9-11V5q4 0 9-3ZM8 12l3 3 5-6",
    check: "M5 12l5 5L20 7",
    money: "M6 4h12M6 9h12M6 4h5a5 5 0 0 1 0 10H7l8 7",
    bulb: "M9 17c0-4-4-5-4-9a7 7 0 1 1 14 0c0 4-4 5-4 9Zm1 4h4",
    flame: "M13 2q1 6-5 10L6 8q-8 12 6 14 16-3 1-20ZM12 14q6 6 0 8-4-1 0-8Z",
    tube: "M4 4h6v12a2 2 0 0 0 4 0V4h6v12a8 8 0 0 1-16 0V4ZM3 4h8m2 0h8",
    gauge: "M3 17a10 10 0 0 1 18 0M12 15l5-6M5 12h1m2-5 .5 1M12 6v1m7 5h-1M3 20h18",
    user: "M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z",
    tool: "M14 5q2-3 6-2l-4 4 2 2 4-4q1 8-7 8L6 22l-4-4 9-9q0-3 3-4Z",
    download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
    list: "M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5",
    target:
      "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM12 1v5M12 18v5M1 12h5M18 12h5",
    box: "M4 5l8-3 8 3v14l-8 3-8-3ZM4 5l8 4 8-4M12 9v13",
    pin: "M19 10q0 4-7 12-7-8-7-12a7 7 0 1 1 14 0ZM14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z",
    menu: "M3 6h18M3 12h18M3 18h18",
    lines: "M3 6h18M6 12h12M9 18h6",
    info: "M12 11v5m0-9v.1M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0",
    table: "M3 4h18v16H3ZM3 9h18M3 15h18M9 9v11"
  };
  function icon(k, size) {
    var a = size || 17;
    return (
      '<svg class="ic" aria-hidden="true" width="' +
      a +
      '" height="' +
      a +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      paths[k] +
      '"/></svg>'
    );
  }
  function btn(cmd, label, cls, extra) {
    return (
      '<button type="button" class="' +
      (cls || "") +
      '" data-rx="' +
      esc(cmd) +
      '" ' +
      (extra || "") +
      ">" +
      label +
      "</button>"
    );
  }
  function link(cmd, label) {
    return btn(cmd, label + icon("right", 14), "link");
  }
  // Until the shared ledger has loaded, a missing row means "not loaded yet", not "no plan".
  // A shift still queued in the background load counts as loading, and is fetched first.
  function ledgerReady(dt) {
    if (typeof window === "undefined") return true;
    if (!window.__sharedKvReady) return false;
    if (dt && window.__sharedKvLedgerPending && window.__sharedKvLedgerPending(dt)) {
      if (window.__sharedKvLedgerWant) window.__sharedKvLedgerWant(dt);
      return false;
    }
    return true;
  }
  var TAGS_LIVE = Date.parse("2026-12-13T00:00:00+05:30");
  function calcO2(o) {
    return o && /^soft[ -]sensor$/i.test(String(o.source)) && num(o.from) ? o.from : null;
  }
  function badge(s, c) {
    return '<span class="badge ' + (c || "blue") + '">' + s + "</span>";
  }
  function panel(title, body, tools, cls) {
    return (
      '<section class="integrated ' +
      (cls || "") +
      '"><h2>' +
      title +
      '<span class="space"></span>' +
      (tools || "") +
      "</h2>" +
      body +
      "</section>"
    );
  }
  function empty(s) {
    return '<p class="empty">' + s + "</p>";
  }
  function tip(s) {
    return '<div class="tip">' + icon("info", 15) + "<span>" + s + "</span></div>";
  }
  function table(head, rows, c) {
    return (
      '<div class="scrollbox"><table class="' +
      (c || "") +
      '"><thead><tr>' +
      head
        .map(function (x) {
          return '<th scope="col">' + x + "</th>";
        })
        .join("") +
      "</tr></thead><tbody>" +
      rows
        .map(function (x) {
          return (
            "<tr>" +
            x
              .map(function (z) {
                return "<td" + (String(z).indexOf("−₹") >= 0 ? ' class="cost"' : "") + ">" + z + "</td>";
              })
              .join("") +
            "</tr>"
          );
        })
        .join("") +
      "</tbody></table></div>"
    );
  }
  function number(a, n) {
    return num(a) ? a.toFixed(n == null ? 1 : n) : "—";
  }
  function cash(a) {
    if (!num(a)) return "—";
    return (a >= 0.5 ? "+" : a <= -0.5 ? "−" : "") + "₹" + Math.round(Math.abs(a)).toLocaleString("en-IN");
  }
  function life(a) {
    return num(a) ? (a >= 0.005 ? "+" : "") + number(a, 2) + " h" : "—";
  }
  function value(a, n, u) {
    return num(a) ? number(a, n) + "<em> " + u + "</em>" : "—";
  }
  function limits(d) {
    return num(d.row.limit) ? d.row.limit : 970;
  }
  function cards(items) {
    return (
      '<section class="kpis">' +
      items
        .map(function (it) {
          return (
            '<div class="metric"><div class="mTitle"><span class="mi ' +
            it[4] +
            '">' +
            icon(it[0], 18) +
            "</span>" +
            it[1] +
            "</div><strong" +
            (String(it[2]).indexOf("−₹") === 0 ? ' class="cost"' : "") +
            ">" +
            it[2] +
            "</strong><small>" +
            it[3] +
            "</small></div>"
          );
        })
        .join("") +
      "</section>"
    );
  }
  function chips(cmd, items, selected) {
    return (
      '<div class="chips">' +
      items
        .map(function (it) {
          return btn(
            cmd + ":" + it[0],
            it[1],
            selected === it[0] ? "sel" : "",
            'aria-pressed="' + (selected === it[0]) + '"'
          );
        })
        .join("") +
      "</div>"
    );
  }
  function stamp(at) {
    return C.day(at) + " · " + ist(at).slice(11) + " IST";
  }
  function pair(d, b) {
    var s = b.byDate[d.dt],
      i = b.rows.indexOf(s),
      before = b.rows[i - 1];
    return { s: s, i: i, prev: before && before.x ? before : null, x: d.x, stats: H.stats(d.x.t, limits(d)) };
  }
  function reference(d) {
    return H.fingerprint([
      d.dt,
      d.row.model || "",
      d.row.fingerprint || "",
      d.x.t,
      d.x.map,
      d.row.sc || null,
      d.row.o2 || null,
      d.row.reasons || []
    ]);
  }
  function hotList(x) {
    var hot = [];
    x.t.forEach(function (t, i) {
      if (num(t) && t >= 950) hot.push({ n: t, i: i });
    });
    return hot.sort(function (a, b) {
      return b.n - a.n || a.i - b.i;
    });
  }
  function checks(d, b) {
    var q = pair(d, b),
      a = q.stats,
      limit = limits(d),
      hot = hotList(d.x),
      out = [],
      sc = d.row.sc || {},
      o = d.row.o2 || {},
      top = hot[0],
      prev = q.prev;
    function add(id, title, reason, status, color) {
      out.push({ id: id, title: title, reason: reason, status: status, color: color });
    }
    if (a.hot && top)
      add(
        "limit",
        "Review the TST limit alarm",
        point(top.i) + " reached " + top.n + " °C. Limit " + limit + " °C.",
        "Limit reached",
        "red"
      );
    if (o.lowO2 || (num(o.from) && o.from < 1.5 && !o.lowCalc && o.source === "Lab"))
      add(
        "oxygenLow",
        "Review O₂-LOW · Add-Air",
        "Positive COT changes are blocked. Follow the site procedure.",
        "O₂ below 1.5%",
        "red"
      );
    else if (o.lowCalc || (num(o.from) && o.from < 1.5))
      add(
        "oxygenMeasure",
        "Low O₂, please measure",
        "Calculated O₂ is " + number(o.from, 1) + "%. Measure O₂ and enter it under Energy Balance, Calculated O2. Air cuts are not advised until then.",
        "Calculated O₂ below 1.5%",
        "gold"
      );
    if (sc.low || (num(sc.val) && sc.val < Math.max(2.5, sc.min || 0)))
      add(
        "steam",
        "Review the steam-to-carbon ratio",
        number(sc.val, 2) + " is below the minimum of " + number(Math.max(2.5, sc.min || 0), 2) + ".",
        "Below minimum",
        "red"
      );
    if (q.s && q.s.conflict)
      add(
        "conflict",
        "Review the saved shift",
        q.s.note + ". The original record is preserved.",
        "Conflict",
        "red"
      );
    if (!a.hot && top) {
      var old = prev && prev.x.t[top.i],
        diff = num(old) ? top.n - old : null;
      add(
        "thermal",
        "Recheck " + a.watch + " hot location" + (a.watch === 1 ? "" : "s"),
        point(top.i) +
          (diff ? " " + (diff > 0 ? "rose" : "fell") + " " + Math.abs(diff) + " °C to " : " measured ") +
          top.n +
          " °C.",
        "TST watch",
        "gold"
      );
    }
    if (a.n !== 60)
      add(
        "survey",
        "Review missing TST readings",
        a.n + " of 60 locations have a temperature.",
        "Incomplete",
        "gold"
      );
    if (!d.row.model && ledgerReady(d.dt))
      add("plan", "Check the saved shift record", "Waiting for the first calculation.", "Pending", "gold");
    // AI-2401 reads high. Show the calculated O2 as information until the analyser is
    // corrected; never as an error (user, 21 Dec 2026).
    add(
      "oxygen",
      o.measured ? "Flue O₂ · measured" : "Flue O₂ · calculated",
      o.measured
        ? "Operator reading of " + number(o.from, 1) + "%" +
          (num(o.calc) ? ". The calculated value was " + number(o.calc, 1) + "%." : ".") +
          (o.airDelta < 0 ? " Air can be cut by " + number(-o.airDelta, 0) + " Nm³/h." : "")
        : calcO2(o) !== null
        ? "Calculated from air and fuel flow. Shown until the AI-2401 analyser is corrected."
        : d.x.at < TAGS_LIVE
          ? "No air-flow reading within 3 h of this shift (air-flow history has a gap from 4 to 13 Dec)."
          : "No calculated value for this shift.",
      o.measured ? "Measured" : "Calculated",
      "blue"
    );
    // Process steam (FIC-2402) and air flow were only logged from 13 Dec; earlier shifts are not flagged.
    if (!num(sc.val) && d.x.at >= TAGS_LIVE)
      add(
        "scMissing",
        "Check steam and feed readings",
        "The steam-to-carbon ratio is unavailable.",
        "Missing",
        "gold"
      );
    // PSA analyses are confirmed (user, 21 Dec 2026); the 100 % check failed only for
    // components the website has no slot for, so it is not shown as a shift check.
    return out;
  }
  function eventsFor(d) {
    var ref = reference(d);
    return V.events().items.filter(function (e) {
      return e.kind === "check" && e.dt === d.dt && e.info.reference === ref;
    });
  }
  function actions(d, b) {
    var items = checks(d, b),
      events = eventsFor(d),
      sc = d.row.sc || {},
      hot = hotList(d.x);
    var rows = items
      .map(function (it) {
        var found = events
          .filter(function (e) {
            return e.info.check === it.id;
          })
          .pop();
        var name = it.title,
          desc = it.reason,
          status = badge(esc(it.status), it.color);
        var kind = "list";
        if (it.id === "steam" && num(sc.val)) {
          name = "Check steam-to-carbon ratio";
          desc = "Minimum " + number(Math.max(2.5, sc.min || 0), 2);
          status = '<span class="rxRead low">' + number(sc.val, 2) + "<small>Low</small></span>";
          kind = "settings";
        }
        if (it.id === "thermal") {
          name = "Check " + hot.length + " hot " + (hot.length === 1 ? "reading" : "readings");
          desc = "Hottest at " + point(hot[0].i).replace(" · PH ", ", peep hole ");
          status = '<span class="rxRead">' + number(d.x.peak, 1) + " °C<small>Watch 950 °C</small></span>";
          kind = "thermo";
        }
        if (it.id === "oxygen") {
          var ox = d.row.o2 || {}, calc = ox.measured ? ox.from : calcO2(ox);
          status = '<span class="rxRead">' + (calc === null ? "—" : number(calc, 1) + " %") + "<small>" + (ox.measured ? "Measured" : "Calculated") + "</small></span>";
          kind = "waves";
        }
        return btn(
          "check:" + it.id,
          '<span class="index">' +
            icon(kind, 19) +
            '</span><span class="text"><b>' +
            esc(name) +
            "</b><small>" +
            esc(desc) +
            "</small>" +
            (found ? "<small>Last entry · " + esc(found.info.outcome) + "</small>" : "") +
            '</span><span class="space"></span>' +
            status +
            icon("right", 16),
          "priority"
        );
      })
      .join("");
    return panel(
      "Shift checks",
      '<div class="priorities">' +
        (rows || empty("No checks flagged.")) +
        "</div>",
      link("tool:checks", "Check log"),
      "actions"
    );
  }
  function forecastTable(d, q, ui) {
    var a = q.s && q.s.forecast,
      ref = q.s && q.s.referenceForecast,
      other = (ref && ref.a) || {},
      x = q.x;
    var rows = [
      ["peak", "Peak TST · °C"],
      ["ab", "AB outlet · °C"],
      ["cd", "CD outlet · °C"],
      ["bed", "Bed minimum · °C"],
      ["slip", "Methane slip · %", 2],
      ["flue", "Flue gas · °C"]
    ];
    if (ui.expanded)
      rows = rows.concat([
        ["fuelNap", "FI-6301 · kg/h"],
        ["fuelNg", "FIC-6311 · Nm³/h"],
        ["o2", "Analyzer O₂ · %"],
        ["load", "HGU load · %"]
      ]);
    var range =
      a && num(a.width) && num(a.peak) ? number(a.peak - a.width) + "–" + number(a.peak + a.width) : "—";
    var content = table(
      ["Parameter", ist(x.at).slice(11), "Forecast", "90% range"],
      rows.map(function (row) {
        var key = row[0],
          peak = key === "peak";
        return [
          row[1],
          number(x[key], row[2]),
          number(peak ? a && a.peak : other[key], row[2]),
          peak ? range : "—"
        ];
      }),
      "readings"
    );
    return panel(
      "Next survey · " + ist(x.at + H.step).slice(11) + " IST",
      content +
        tip(
          range === "—"
            ? "Forecast uncertainty unavailable. Limit risk is unassessed."
            : "Range applies to peak TST only."
        ),
      btn(
        "expand",
        ui.expanded ? "Show less" : ui.compact ? "All" : "All parameters",
        "link",
        'aria-expanded="' + !!ui.expanded + '"'
      ),
      "fc"
    );
  }
  function explain(q, limit) {
    var a = q.s && q.s.forecast,
      peak = q.stats.peak,
      head = "Why this forecast?",
      body;
    if (!a || !num(a.peak) || !num(peak))
      body = "No paired forecast is available. Review the TST survey and its timestamp.";
    else {
      var diff = a.peak - peak;
      head = Math.abs(diff) < 0.5 ? "Why is the forecast steady?" : "Why does the peak change?";
      body =
        (q.stats.n === 60 ? "Recent peaks and the hottest readings" : "Available peak readings") +
        " suggest " +
        (Math.abs(diff) < 0.5
          ? "little change"
          : number(Math.abs(diff)) + " °C " + (diff > 0 ? "higher" : "lower")) +
        ". ";
      if (num(a.width)) {
        var upper = a.peak + a.width;
        body +=
          "The upper estimate of <b>" +
          number(upper) +
          " °C</b> " +
          (upper >= limit ? "reaches or exceeds" : "is below") +
          " the <b>" +
          limit +
          " °C</b> limit.";
      } else body += "There is too little error history to assess limit risk.";
    }
    return (
      '<section class="reason"><span class="round">' +
      icon("bulb", 19) +
      "</span><div><b>" +
      head +
      "</b> " +
      body +
      "</div></section>"
    );
  }
  function previous(d, q) {
    var s = q.s,
      a = q.prev,
      good = s && num(s.error) && a;
    var body = good ? "" : empty("Comparison needs two surveys exactly 8 hours apart.");
    if (good) {
      var alert = s.miss || !s.covered;
      body +=
        '<div class="baseline' +
        (alert ? " amber" : "") +
        '">' +
        icon(alert ? "alert" : "check", 16) +
        "<div><b>" +
        (s.miss
          ? "Limit missed."
          : !s.band
            ? "Range unavailable."
            : s.covered
              ? "Within range."
              : "Outside range.") +
        "</b> No-change error " +
        number(Math.abs(d.x.peak - a.x.peak)) +
        " °C.</div></div>";
    }
    var r = a && d.db.rows[a.dt];
    body +=
      '<div class="under thin"><span>' +
      (good ? (s.timed ? "On-time forecast" : "Historical replay") : "Unpaired") +
      '</span><div class="space"></div>' +
      (r && r.issued
        ? link("priorEvidence:" + a.at, "Review evidence")
        : "<b>" + (r ? "No issued actions recorded" : "No previous record") + "</b>") +
      "</div>";
    return panel(
      "Previous shift check",
      body,
      "<small>" + ist(d.x.at - H.step).slice(11) + " → " + ist(d.x.at).slice(11) + " IST</small>",
      "previous"
    );
  }
  function benefits(d, q, b) {
    var s = q.s || {},
      paid = V.events().ready && q.i === b.rows.length - 1 ? V.performanceEvidence(d, b).verified : null;
    var rows = [
      ["Modelled net cash", cash(s.net), "<b>" + cash(s.running) + "</b>"],
      ["Potential life saved", life(s.life), "<b>" + life(s.cumulativeLife) + "</b>"],
      ["Verified savings", "Pending", num(paid) ? cash(paid) : "Pending"]
    ];
    var foot = (s.note ? esc(s.note) + " · " : "") + "Tube life is separate from cash.";
    return panel(
      "Shift benefits",
      table(["", "This shift", "Since 5 Sep"], rows, "benefit") +
        '<div class="fine">' +
        icon("info", 14) +
        foot +
        "</div>",
      link("tool:ledger", "Breakdown"),
      "earn"
    );
  }
  function burnerPanel(d, b, ui) {
    var r = d.row,
      x = d.x,
      s = b.byDate[d.dt],
      a = H.burners.inspect(d, s);
    var n = a.moves.length,
      m = ui.compact,
      y = a.next,
      cot = r.cot || {},
      fuel = r.fuel || {},
      o = r.o2 || {};
    var conflict = a.issues.length > 0,
      archived = d.legacy || conflict;
    var title = d.preview ? "What-if" : archived ? "Saved plan" : "Model";
    var status = conflict
      ? "Review only"
      : d.preview
        ? "What-if only"
        : d.legacy
          ? "Historical only"
          : "Information only";
    var top =
      "<h2>" +
      icon("flame", 19) +
      "Burner adjustments " +
      badge(String(n) + (n === 1 ? " position" : " positions"), "blue") +
      '<span class="space"></span>' +
      badge(status, conflict ? "red" : "gold") +
      (d.preview
        ? '<button type="button" class="link" data-hgu-original>Return to saved shift</button>'
        : ui.tab === "engineering"
          ? ""
          : link("tool:pattern", "Details")) +
      "</h2>";
    var conflictText = conflict
      ? '<div class="brIssue">' +
        icon("alert", 16) +
        "<span><b>" +
        (a.mismatches ? "Map mismatch. " : "Check inputs. ") +
        "</b>" +
        esc(a.issues.join(" · ")) +
        ". Do not apply this scenario.</span></div>"
      : "";
    var holds = (a.holds.length ? a.holds : a.cautions || []).map(esc);
    var restrictions =
      '<div class="brHolds"><b>' + (a.holds.length ? "On hold" : holds.length ? "Cautions" : "No work order") + "</b>" +
      (holds.length
        ? "<span>" + holds.slice(0, 4).join(" · ") + "</span>"
        : "<span>No cautions</span>") +
      (holds.length > 4
        ? "<details><summary>All (" +
          holds.length +
          ")</summary>" +
          holds.join(" · ") +
          "</details>"
        : "") +
      "</div>";

    function changeRows(moves) {
      var head = [m ? "Wall · R · B" : "Wall · Row · Burner"].concat(conflict ? [] : ["What to do"], ["Survey", title]);
      if (y.dt) head.push("+8 h");
      if (!m) head.push(d.legacy ? "Change type" : "Purpose");
      return table(
        head,
        moves.map(function (move) {
          var id = "<b>" + move.location + "</b>";
          var context = !conflict && move.nearby ? "<small>" + move.nearby + "</small>" : "";
          var from = move.actual;
          if (move.different || move.actual === "—")
            from += '<small class="brFlag">Plan used ' + move.before + "</small>";
          var line = [id].concat(conflict ? [] : ["<b>" + esc(move.action) + "</b>"], [from, "<b>" + move.after + "</b>"]);
          if (y.dt) line.push(move.next);
          if (m) line[0] += "<small>" + move.reason + "</small>" + context;
          else line.push(move.reason + context);
          return line;
        }),
        "brMoves"
      );
    }

    var plan = conflict || !a.steps || !a.steps.length ? [a.moves.slice(0, 6), a.moves.slice(6)] : a.steps;
    var changes = n
      ? (!conflict && plan.length > 1
          ? '<p class="brStep"><b>Step 1 of ' + plan.length + "</b> · do these " + plan[0].length +
            " moves now, then check TST" +
            (num((r.stepPeak || [])[0]) ? " (model peak " + number(r.stepPeak[0]) + " °C)" : "") +
            ". Start step 2 only if the peak has not risen.</p>"
          : "") +
        changeRows(plan[0]) +
        plan
          .slice(1)
          .filter(function (g) {
            return g.length;
          })
          .map(function (g, i) {
            return (
              '<details class="brMore"><summary>' +
              (conflict
                ? "Show " + g.length + " more recorded positions"
                : "Step " + (i + 2) + " of " + plan.length + " · " + g.length + " moves · after the TST check") +
              "</summary>" +
              changeRows(g) +
              "</details>"
            );
          })
          .join("")
      : empty(
          !r.model
            ? "No saved plan for this survey."
            : conflict
              ? "No usable positions in this record."
              : "No burner changes recorded for this scenario."
        );
    var next = num(a.matches)
      ? a.matches + " of " + n + " target states matched at +8 h. A match does not prove execution."
      : y.dt
        ? "Next survey · " + ist(y.at) + " IST"
        : "Awaiting the exact +8 h survey.";
    var origin = d.legacy
      ? "Reasons unavailable. Fuel swaps may be missing."
      : "The model redistributes heat to limit peak TST and tube wear. Effects are for the full plan.";
    if (!conflict && n) origin += " Temperatures refer to the nearest survey band.";
    if (!n) origin = r.model ? "No per-position effect is available." : "Waiting for a saved calculation.";
    var notes = '<div class="brNote">' + esc(origin) + " " + esc(next) + "</div>";

    // Keep the original calculation basis separate from the survey (older DCS snapshots can differ).
    function nfmt(v, digits) {
      return number(v, digits == null ? 1 : digits);
    }
    function dual(ab, cd) {
      return nfmt(ab) + " / " + nfmt(cd);
    }
    var effects = [
      ["Peak TST · °C", nfmt(r.peak0), nfmt(r.peak1), nfmt(y.peak)],
      ["COT AB · °C", nfmt(cot.a0), nfmt(cot.a1), nfmt(y.ab)],
      ["COT CD · °C", nfmt(cot.c0), nfmt(cot.c1), nfmt(y.cd)]
    ];
    var ng = fuel.tag === "FIC-6311" || (!fuel.tag && r.swingFuel === "ng");
    var hasFuel = fuel.tag === "FIC-6311" || fuel.tag === "FI-6301";
    effects.push([
      ng ? "FIC-6311 · Nm³/h" : "FI-6301 · kg/h",
      hasFuel ? nfmt(fuel.from, 0) : "—",
      hasFuel ? nfmt(fuel.to, 0) : "—",
      nfmt(ng ? y.fuelNg : y.fuelNap, 0)
    ]);
    var after = y.dt && d.db.rows[y.dt];
    var air = after && after.input && H.sameSurvey(after, y) && after.o2 ? after.o2.airNow : null;
    effects.push(["FI-2301 · Nm³/h", nfmt(o.airNow, 0), nfmt(o.airTo, 0), nfmt(air, 0)]);
    var basis = "Plan basis";
    var note = conflict
      ? "For audit only. The scenario cannot be verified against this survey."
      : "Combined effect of the burner pattern, fuel and air. The next survey is observational.";
    if (!hasFuel) note += " Fuel setpoint unavailable.";
    else if (num(fuel.delta) && num(o.airDelta)) {
      note +=
        " Fuel Δ " +
        (fuel.delta > 0 ? "+" : "") +
        nfmt(fuel.delta, 0) +
        (ng ? " Nm³/h" : " kg/h") +
        " · Air Δ " +
        (o.airDelta > 0 ? "+" : "") +
        nfmt(o.airDelta, 0) +
        " Nm³/h.";
    }
    if (!r.model) note = "No calculated scenario available.";
    if (num(x.ab) && num(x.cd) && (x.ab !== cot.a0 || x.cd !== cot.c0) && r.model)
      note += " Survey COT AB / CD " + dual(x.ab, x.cd) + " °C.";
    var values = table(["Full plan", basis, title, "+8 h"], effects, "brEffects");
    var shiftNote = conflict ? "" : heatShift(r, ng);
    var totals = "";
    if (!d.preview && s && (num(s.net) || num(s.life))) {
      totals =
        '<div class="brTotals"><span>' +
        (conflict ? "Archive only · " : "") +
        "Modelled cash <b>" +
        cash(s.net) +
        "</b></span><span>Potential life Δ <b>" +
        life(s.life) +
        "</b> · non-cash</span></div>";
    }
    return (
      '<section class="integrated brPanel" data-burner-review>' +
      top +
      conflictText +
      restrictions +
      '<div class="brGrid"><div>' +
      changes +
      notes +
      "</div><div>" +
      values +
      '<div class="brNote">' +
      esc(note) +
      "</div>" +
      shiftNote +
      "</div></div>" +
      totals +
      "</section>"
    );
  }
  // Fuel effect of moving heat between rows. Trial information only, always outside the cash totals.
  function heatShift(r, ng) {
    var h = r.heatShift,
      cot = r.cot || {};
    if (!h || !num(h.fuelHigh) || !num(cot.a0) || !num(cot.c0)) return "";
    var unit = ng ? " Nm³/h" : " kg/h",
      down = h.cot > 0;
    var text = down
      ? "Heat moved to the lower rows may raise average COT by about " +
        number(h.cot) +
        " °C. If it does, cut fuel in small steps until COT is back to " +
        number(cot.a1) +
        " / " +
        number(cot.c1) +
        " °C (AB / CD). Model range " +
        number(-h.fuelLow, 0) +
        " to " +
        number(-h.fuelHigh, 0) +
        unit +
        ", worth " +
        cash(h.rsLow) +
        " to " +
        cash(h.rsHigh) +
        "/h."
      : "Heat moved to the upper rows may lower average COT by about " +
        number(-h.cot) +
        " °C. Holding COT may need up to " +
        number(h.fuelHigh, 0) +
        unit +
        " more fuel.";
    return (
      '<div class="brNote" data-heat-shift><b>Fuel change from the heat shift · trial only.</b> ' +
      esc(text) +
      " Not counted in cash until a plant trial proves it.</div>"
    );
  }
  function fold(id, title, body, expanded) {
    return (
      '<details class="rxDetails" data-rx-detail="' +
      id +
      '"' +
      (expanded ? " open" : "") +
      "><summary>" +
      title +
      '</summary><div class="rxExtra">' +
      body +
      "</div></details>"
    );
  }

  // The saved optimizer scenario and the time-series forecast have different meanings.
  // Never substitute the scenario temperature for a missing forecast.
  function burnerStatus(d, a, hot) {
    var n = a.moves.length,
      bad = a.issues.length > 0,
      k = (a.steps || []).length,
      first = k ? a.steps[0].length : n,
      cautions = a.cautions || [];
    var title = hot
      ? "TST limit reached · Burner adjustments on hold"
      : bad || a.holds.length
        ? "Burner adjustments on hold"
        : !d.row.model
          ? ledgerReady(d.dt) ? "Waiting for a burner plan" : "Loading saved burner plans"
          : n
            ? k > 1
              ? "Step 1 of " + k + " · " + first + " burner moves now"
              : "Burner adjustments for review"
            : "No burner changes recorded";
    var issue =
      a.mismatches && a.issues.length === 1
        ? "The plan conflicts with the survey at " +
          (a.mismatches === n ? (n === 1 ? "one" : "all " + n) : a.mismatches + " of " + n) +
          (n === 1 ? " burner" : " burners")
        : a.issues.join(" · ");
    var description = bad
      ? esc(issue) + ". <b>Do not apply this plan.</b>"
      : !d.row.model
        ? ledgerReady(d.dt)
          ? "No saved calculation for this survey."
          : window.__sharedKvError
            ? "Saved plans could not be loaded yet. Retrying."
            : "Reading the saved shift records."
        : a.holds.length
          ? esc(a.holds.join(" · "))
          : (k > 1 ? "Do Step 1, check TST, then the next step. " : "") +
            (cautions.length ? "<b>Cautions:</b> " + esc(cautions.join(" · ")) : "Review only. No work order issued.");
    var label = n ? "Review " + n + (n === 1 ? " burner" : " burners") : "Review plan";
    return (
      '<section class="rxHold' +
      (bad || a.holds.length ? " blocked" : "") +
      '">' +
      '<span class="signal">' +
      icon(bad || a.holds.length ? "pause" : "flame", 26) +
      "</span><div><strong>" +
      title +
      "</strong><p>" +
      description +
      "</p></div>" +
      btn("burners", label + icon("right", 16), "reviewPlan", 'aria-haspopup="dialog"') +
      "</section>"
    );
  }

  function burnerDrawer(d, b) {
    var s = b.byDate[d.dt],
      a = H.burners.inspect(d, s),
      bad = a.issues.length > 0,
      forecast = s && s.forecast,
      r = d.row;
    var message = bad ? "Do not apply this plan" : "Information only · No work order";
    var comparison = a.moves.length
      ? table(
          (bad ? [] : ["Step"]).concat(["Wall · Row · Burner"], bad ? [] : ["What to do"], ["Survey", bad ? "Plan assumed" : "Saved scenario"]),
          (bad ? a.moves : [].concat.apply([], a.steps)).map(function (m) {
            var step = bad
              ? []
              : [
                  String(
                    1 +
                      a.steps.findIndex(function (g) {
                        return g.indexOf(m) >= 0;
                      })
                  )
                ];
            return step.concat(["<b>" + esc(m.location) + "</b>"], bad ? [] : ["<b>" + esc(m.action) + "</b>"], [
              esc(m.actual),
              '<span class="' +
                (m.different ? "brFlag" : "") +
                '">' +
                esc(bad ? m.before : m.after) +
                "</span>"
            ]);
          }),
          "surveyCompare"
        )
      : empty(r.model ? "No usable burner changes recorded." : "No saved plan for this survey.");
    var note = bad ? a.issues.join(" · ") : "The saved scenario shows modelled changes only.";
    var next = num(a.matches)
      ? a.matches +
        " of " +
        a.moves.length +
        " target states matched at +8 h. A match does not prove execution."
      : a.next.dt
        ? "Next survey · " + ist(a.next.at) + " IST"
        : "Awaiting the exact +8 h survey.";
    return (
      '<div class="rxBurners"><div class="drawerTitle"><div><small>' +
      ist(d.x.at) +
      ' IST</small><b id="rxTitle">Burner plan review</b></div><span class="space"></span>' +
      btn("close", "×", "cross", 'aria-label="Close"') +
      '</div><div class="drawerBody"><div class="demo' +
      (bad ? " blocked" : "") +
      '">' +
      icon("alert", 19) +
      "<div><b>" +
      message +
      "</b><small>" +
      esc(note) +
      "</small></div></div><h3>" +
      (bad ? "Survey compared with plan assumptions" : "Survey and saved scenario") +
      "</h3>" +
      comparison +
      '<small class="rxNext">' +
      esc(next) +
      "</small><h3>Forecast and plan estimate</h3>" +
      '<div class="rxCompare"><div><b>' +
      value(forecast && forecast.peak, 1, "°C") +
      "</b><span>Next survey forecast<small>" +
      stamp(d.x.at + H.step) +
      "</small></span></div><div><b>" +
      value(r.model ? r.peak1 : null, 1, "°C") +
      "</b><span>" +
      (bad || d.legacy ? "Archived" : "Saved") +
      " plan estimate<small>" +
      (bad ? "Conflicting inputs · review only" : "Combined effect of the modelled plan") +
      "</small></span></div></div>" +
      (a.holds.length
        ? '<p class="rxRestrictions">On hold · ' + esc(a.holds.join(" · ")) + "</p>"
        : a.cautions && a.cautions.length
          ? '<p class="rxRestrictions">Cautions · ' + esc(a.cautions.join(" · ")) + "</p>"
          : "") +
      '</div><div class="drawerFoot">' +
      link("tool:pattern", "Engineering record") +
      '<span class="space"></span>' +
      btn("close", "Back to shift", "btn save") +
      "</div></div>"
    );
  }

  function peakSummary(d, q, rows, ui) {
    var a = q.s && q.s.forecast,
      limit = limits(d),
      hasPeak = a && num(a.peak),
      hasBand = hasPeak && num(a.width),
      upper = hasBand ? a.peak + a.width : null;
    var warning = !hasPeak
      ? "No forecast available for the next survey."
      : !hasBand
        ? "90% range unavailable. Limit risk is unassessed."
        : "90% range <b>" +
          number(a.peak - a.width) +
          "–" +
          number(upper) +
          " °C</b>" +
          (upper >= limit
            ? (upper > limit ? " exceeds" : " reaches") + " the <b>" + limit + "&nbsp;°C</b> limit."
            : " · Limit " + limit + "&nbsp;°C");
    return panel(
      ui.compact ? "Peak TST" : "Peak tube skin temperature",
      '<div class="rxTemps"><div><small>Measured · ' +
        ist(d.x.at).slice(11) +
        "</small><b>" +
        value(q.stats.peak, 1, "°C") +
        "</b></div>" +
        icon("arrow", 20) +
        "<div><small>Forecast · " +
        ist(d.x.at + H.step).slice(11) +
        "</small><b>" +
        value(a && a.peak, 1, "°C") +
        "</b></div></div>" +
        C.peak(rows.slice(-6), a, limit, ui.compact) +
        '<div class="rxBand' +
        (!hasBand || upper >= limit ? " caution" : "") +
        '">' +
        icon(!hasBand || upper >= limit ? "warn" : "info", 16) +
        "<span>" +
        warning +
        "</span></div>",
      link("tool:thermal", "All readings"),
      "rxPeak"
    );
  }

  function lastResult(d, q) {
    var s = q.s,
      paired = q.prev && s && num(s.error);
    var values = paired
      ? [
          ["Forecast", s.from],
          ["Measured", d.x.peak],
          ["Error", s.error]
        ]
          .map(function (v) {
            return "<div><small>" + v[0] + "</small><b>" + value(v[1], 1, "°C") + "</b></div>";
          })
          .join("")
      : "<small>No exact 8-hour pair available.</small>";
    var flag =
      paired && (s.miss ? "Limit missed" : !s.band ? "Range unavailable" : !s.covered ? "Outside range" : "");
    return (
      '<section class="rxLast">' +
      icon("history", 22) +
      "<div><b>Last forecast check</b><small>" +
      ist(d.x.at - H.step).slice(11) +
      " to " +
      ist(d.x.at).slice(11) +
      ' IST</small></div><div class="rxValues">' +
      values +
      "</div>" +
      (flag ? badge(flag, s.miss ? "red" : "gold") : "") +
      link("reveal:shift", "Compare") +
      "</section>"
    );
  }
  function shift(d, b, ui) {
    var q = pair(d, b),
      s = q.s,
      a = s && s.forecast,
      limit = limits(d),
      past = d.x.at + H.step <= Date.now(),
      m = ui.compact;
    var source =
      s && s.prospective
        ? "On-time forecast"
        : s && s.frozen
          ? "Recalculated record"
          : past
            ? "Historical replay"
            : "Reconstructed forecast";
    var strip =
      '<div class="rxContext">' +
      icon("history", 16) +
      "<b>" +
      source +
      '</b><span>Information only</span><span class="space"></span>' +
      (m
        ? ist(d.x.at).slice(11) + " IST"
        : stamp(d.x.at) +
          (d.legacy ? (source === "Historical replay" ? "" : " · Historical data") :
            " · DCS on record")) +
      "</div>";
    var inspection = H.burners.inspect(d, s),
      holdReasons = inspection.holds.map(esc);
    var why = holdReasons.length
      ? tip("Advice withheld · " + holdReasons.join(" · "))
      : inspection.cautions.length
        ? tip("Cautions · " + inspection.cautions.map(esc).join(" · "))
        : "";
    var k = cards([
      ["thermo", "Peak TST", value(q.stats.peak, 1, "°C"), q.stats.n + "/60 readings", "gold"],
      ["trend", "Next peak forecast", value(a && a.peak, 1, "°C"), stamp(d.x.at + H.step), "blue"],
      [
        "gauge",
        "Margin to limit",
        value(num(q.stats.peak) ? limit - q.stats.peak : null, 1, "°C"),
        "Measured vs " + limit + " °C",
        q.stats.hot ? "red" : "grey"
      ],
      ["tube", "Peak life use", number(q.stats.life, 3), "h life / op. h", "blue"]
    ]);
    var rows = q.i < 0 ? [] : b.rows.slice(Math.max(0, q.i - 20), q.i + 1);
    var chart = panel(
      { tst: "Peak TST · °C", cash: "Modelled cash · ₹", life: "Potential life saved · h" }[ui.trend],
      C.plot(rows, ui.trend, m, true),
      chips(
        "trend",
        [
          ["tst", "TST"],
          ["cash", "Net cash"],
          ["life", "Tube life"]
        ],
        ui.trend
      ),
      "trend"
    );
    var more =
      why +
      k +
      explain(q, limit) +
      '<div class="two">' +
      previous(d, q) +
      benefits(d, q, b) +
      "</div>" +
      forecastTable(d, q, ui) +
      chart;
    return (
      strip +
      burnerStatus(d, inspection, q.stats.hot) +
      '<div class="two rxOverview">' +
      actions(d, b) +
      peakSummary(d, q, rows, ui) +
      "</div>" +
      lastResult(d, q) +
      fold("shift", "Forecast comparison, savings and trends", more)
    );
  }
  function period(b, ui) {
    var last = b.rows[b.rows.length - 1],
      end = last.key.slice(0, 10),
      start = b.rows[0].key.slice(0, 10);
    if (ui.period === "custom") {
      start = ui.start;
      end = ui.end;
    } else if (ui.period !== "all") start = ist(last.at - (+ui.period - 1) * H.day).slice(0, 10);
    return b.rows.filter(function (s) {
      var day = s.key.slice(0, 10);
      return day >= start && day <= end;
    });
  }
  function score(t) {
    return t.pairs ? t.error / t.pairs : null;
  }
  function shiftLabel(s) {
    return C.day(s.at) + " · " + s.key.slice(11);
  }
  function months(rows, t, ui) {
    var map = {},
      m = ui.compact;
    rows.forEach(function (s) {
      var key = s.key.slice(0, 7);
      if (!map[key]) map[key] = [];
      map[key].push(s);
    });
    function line(name, z) {
      var values = [
        name,
        z.surveys,
        z.scenarios,
        number(score(z), 2),
        cash(z.scenarios ? z.net : null),
        life(z.lifeN ? z.life : null)
      ];
      return m ? [values[0], values[1], values[4], values[5]] : values;
    }
    var records = Object.keys(map)
      .sort()
      .map(function (key) {
        var list = map[key],
          first = list[0].key,
          last = list[list.length - 1].key;
        return line(
          C.day(list[0].at).split(" ")[1] +
            " " +
            first.slice(0, 4) +
            " · " +
            first.slice(8, 10) +
            "–" +
            last.slice(8, 10),
          H.performance.summarize(list)
        );
      });
    records.push(line("Total", t));
    return table(
      m
        ? ["Period", "Surveys", "Modelled", "Life Δ"]
        : ["Period", "Surveys", "Scenarios", "Error °C", "Modelled cash", "Life Δ"],
      records,
      "monthly"
    );
  }
  function shiftRows(rows, ui) {
    var m = ui.compact,
      off = ui.offset;
    var lines = rows
      .slice()
      .reverse()
      .slice(off, off + 8)
      .map(function (s) {
        var a = [
          s.dt
            ? '<button type="button" class="link" data-hgu-shift="' +
              esc(s.dt) +
              '">' +
              shiftLabel(s) +
              "</button>"
            : shiftLabel(s),
          number(s.from),
          number(s.x && s.x.peak),
          number(s.error),
          cash(s.net),
          life(s.life),
          esc(s.note || "—")
        ];
        return m ? [a[0], a[1], a[2], a[4]] : a;
      });
    return (
      table(
        m
          ? ["Shift IST", "Pred. °C", "Actual °C", "Net ₹"]
          : ["Shift IST", "Pred. °C", "Actual °C", "Error °C", "Net ₹", "Life Δ", "Status"],
        lines,
        "recent"
      ) +
      '<div class="under">' +
      btn("page:-8", "Newer", "link", off ? "" : "disabled") +
      '<div class="space"></div>' +
      (off + 1) +
      "–" +
      Math.min(off + 8, rows.length) +
      " / " +
      rows.length +
      '<div class="space"></div>' +
      btn("page:8", "Older", "link", off + 8 < rows.length ? "" : "disabled") +
      "</div>"
    );
  }
  function performance(d, b, ui) {
    var rows = period(b, ui),
      m = ui.compact;
    if (!rows.length) return empty("No shift records in this period.");
    var t = H.performance.summarize(rows),
      last = rows[rows.length - 1],
      ahead = last.forecast,
      cmp = C.accuracy(b.rows, rows),
      baseline = t.pairs ? t.baseError / t.pairs : null,
      goal = num(baseline) ? 0.9 * baseline : null;
    var evidence = V.events(),
      full = rows.length === b.rows.length,
      ev = full && evidence.ready ? V.performanceEvidence(d, b) : null,
      verified = ev && ev.verified;
    var issued = rows.filter(function (s) {
      return s.dt && d.db.rows[s.dt] && d.db.rows[s.dt].issued;
    });
    var confirmed = issued.filter(function (s) {
      return evidence.items.some(function (e) {
        return (
          e.kind === "confirmed" &&
          e.dt === s.dt &&
          e.info.reference === (d.db.rows[s.dt].fingerprint || d.db.rows[s.dt].model)
        );
      });
    });
    var warn =
      '<div class="rxContext">' +
      icon("history", 16) +
      "<b>" +
      (t.frozen ? t.frozen + " on-time pairs" : "Historical replay") +
      "</b><span>" +
      t.surveys +
      " surveys · " +
      t.missing +
      " missing slots · through " +
      ist(last.at) +
      ' IST</span><span class="space"></span>' +
      t.pairs +
      (m ? " pairs" : " forecast comparisons") +
      "</div>";
    var evidenceNote = !full
      ? "Verification covers reviewed months"
      : !evidence.ready
        ? "Evidence unavailable"
        : issued.length
          ? confirmed.length + " of " + issued.length + " shifts confirmed"
          : "No issued moves";
    var k =
      '<section class="rxTotals">' +
      [
        [
          "Verified cash savings",
          num(verified) ? cash(verified) : full ? "Pending" : "See ledger",
          num(verified) ? "Reviewed months only" : evidenceNote
        ],
        ["Modelled savings", cash(t.scenarios ? t.net : null), t.scenarios + " shift scenarios · unverified"],
        [
          m ? "Potential life saved" : "Potential tube life saved",
          life(t.lifeN ? t.life : null),
          "Non-cash estimate"
        ],
        [
          last.at + H.step <= Date.now() ? "Historical forecast" : "Next shift forecast",
          ahead ? number(ahead.peak, 2) + " °C" : "—",
          ahead ? "Peak TST · " + ist(ahead.target) + " IST" + (last.prospective ? " · frozen" : " · replay") : "Awaiting TST"
        ]
      ]
        .map(function (it) {
          return (
            "<div><span>" +
            it[0] +
            "</span><b" +
            (it[1].charAt(0) === "−" ? ' class="cost"' : "") +
            ">" +
            it[1] +
            "</b><small>" +
            it[2] +
            "</small></div>"
          );
        })
        .join("") +
      "</section>";
    var dates = C.day(rows[0].at) + " – " + C.day(rows[rows.length - 1].at);
    var money = panel(
      m ? "Savings trend" : "Modelled savings over time",
      '<div class="rxSub">Cumulative model estimate · ' +
        dates +
        "</div>" +
        C.plot(rows, "cash", m) +
        tip(
          t.scenarios
            ? t.blocked + " of " + t.scenarios + " scenarios include warnings."
            : "No modelled cash in this period."
        ),
      link("reveal:records", "Breakdown"),
      "cashPlot"
    );
    var errors = panel(
      "Forecast error · °C",
      C.plot(cmp.rolling, "error", m),
      "<small>14-day rolling mean</small>",
      "errorPlot"
    );
    var review = panel(
      ui.group === "month" ? "Monthly review" : "Shift history",
      (ui.group === "month" ? months(rows, t, ui) : shiftRows(rows, ui)) +
        tip(
          t.blocked +
            " modelled scenarios flagged · " +
            t.conflicts +
            " conflicts. Cash and life are unverified estimates."
        ),
      chips(
        "group",
        [
          ["month", "Month"],
          ["shift", "Shift"]
        ],
        ui.group
      ),
      "month"
    );
    var verification = panel(
      "Implementation & verification",
      '<div class="verifylist">' +
        [
          [
            "Confirmed shifts",
            issued.length
              ? evidence.ready
                ? confirmed.length + " of " + issued.length
                : "Unavailable"
              : "No issued moves"
          ],
          ["Verified cash savings", num(verified) ? cash(verified) : full ? "Pending" : "See monthly ledger"],
          ["Forecast pairs", t.pairs + " · " + t.frozen + " on time"],
          ["Missed 970 °C events", t.miss + " of " + t.events + " paired"],
          ["Events without a range", t.unassessed + " of " + t.events]
        ]
          .map(function (it, i) {
            return (
              "<div><span>" +
              it[0] +
              '</span><b class="' +
              (i > 2 ? "amber" : "") +
              '">' +
              it[1] +
              "</b></div>"
            );
          })
          .join("") +
        "</div>",
      link("tool:ledger", "Ledger"),
      "evidence"
    );
    var lifeChart = panel(
      "Tube life preserved · h",
      C.plot(rows, "life", m),
      "<small>Modelled · Non-cash</small>",
      "lifePlot"
    );
    var scale = Math.max(0.1, cmp.naive || 0, baseline || 0, score(t) || 0);
    // A measured limit crossing still counts when there is no prior forecast to grade.
    var high = rows.filter(function (row) {
      return row.x && num(row.x.peak) && row.x.peak >= 970;
    }).length;
    var unpaired = high - t.events, alert = t.miss || t.unassessed || unpaired;
    var compare = panel(
      "Forecast accuracy",
      '<div class="rxSub">Average peak TST error</div>' +
        '<div class="acc">' +
        [
          ["Advisor", score(t), "#2065c6"],
          ["3-shift median", baseline, "#91a2b8"],
          ["Target", goal, "#13816c"]
        ]
          .map(function (it) {
            return (
              "<div><b>" +
              it[0] +
              '</b><span><i style="width:' +
              (100 * (it[1] || 0)) / scale +
              "%;background:" +
              it[2] +
              '"></i></span><strong>' +
              number(it[1], 2) +
              " °C</strong></div>"
            );
          })
          .join("") +
        '</div><div class="rxBand' +
        (alert ? " caution" : "") +
        '">' +
        icon(alert ? "warn" : "info", 17) +
        (t.pairs || high
          ? "<div><b>" +
            high +
            (high === 1 ? " survey" : " surveys") + " at or above 970 °C</b><small>" +
            t.miss +
            " missed warnings · " +
            t.unassessed +
            " without a range" +
            (unpaired ? " · " + unpaired + " unpaired" : "") +
            "</small></div>"
          : "No forecast pairs to assess.") +
        "</div>",
      badge(
        !t.pairs ? "Pending" : score(t) <= goal ? "Within target" : "Below target",
        t.pairs && score(t) <= goal ? "blue" : "gold"
      ),
      "overall"
    );
    var records =
      tip(
        t.slots +
          " slots · " +
          t.missing +
          " missing · No-change error " +
          number(cmp.naive, 2) +
          " °C · " +
          (num(verified)
            ? "Verified savings cover reviewed months"
            : full
              ? "Verified savings pending"
              : "Filtered model estimates")
      ) +
      '<div class="two wide">' +
      review +
      verification +
      '</div><div class="two">' +
      errors +
      lifeChart +
      "</div>" +
      link("tool:evidence", "Review evidence");
    return (
      warn +
      k +
      '<div class="two rxResults">' +
      money +
      compare +
      "</div>" +
      fold("records", "Monthly and shift results", records, ui.print)
    );
  }
  var zones = ["AB bottom", "AB top", "CD bottom", "CD top"];
  function heat(x, m, limit) {
    function blocks(start, end) {
      var html =
          '<div class="matrix" style="grid-template-columns:' +
          (m ? 62 : 86) +
          "px repeat(" +
          (end - start) +
          ',minmax(0,1fr))"><span class="rowKey">Location</span>',
        j;
      for (j = start; j < end; j++) html += "<span>PH " + (j + 1) + "</span>";
      zones.forEach(function (k, i) {
        html += '<span class="rowKey">' + k + "</span>";
        for (j = start; j < end; j++) {
          var n = x.t[15 * i + j],
            c = !num(n)
              ? ""
              : n >= limit
                ? "hot"
                : n >= 950
                  ? "wt"
                  : n >= 940
                    ? "w3"
                    : n >= 930
                      ? "w2"
                      : "w1";
          html +=
            '<div class="cell ' +
            c +
            (num(n) && n === x.peak ? " peak" : "") +
            '" title="' +
            point(15 * i + j) +
            '">' +
            (num(n) ? n : "—") +
            "</div>";
        }
      });
      return html + "</div>";
    }
    return (
      (m ? blocks(0, 8) + blocks(8, 15) : blocks(0, 15)) +
      '<div class="mapLegend">' +
      [
        ["&lt;930", "w1"],
        ["930–939", "w2"],
        ["940–949", "w3"],
        ["950–" + (limit - 1), "wt"],
        ["≥" + limit + " °C", "hot"]
      ]
        .map(function (it) {
          return '<span><i class="' + it[1] + '"></i>' + it[0] + "</span>";
        })
        .join("") +
      "</div>"
    );
  }
  function spark(rows, index) {
    var points = rows.map(function (s) {
        return s.x && s.x.t[index];
      }),
      values = points.filter(num).concat([910, 970]);
    var min = Math.min.apply(null, values),
      max = Math.max.apply(null, values);
    function y(v) {
      return 28 - (24 * (v - min)) / (max - min);
    }
    var path = "",
      marks = "",
      down = false;
    points.forEach(function (t, i) {
      if (!num(t)) {
        down = false;
        return;
      }
      var x = 107 - 17 * (points.length - 1 - i);
      path += (down ? " L" : "M") + x + "," + y(t);
      down = true;
      marks +=
        '<circle cx="' +
        x +
        '" cy="' +
        y(t) +
        '" r="' +
        (i === points.length - 1 ? 2.8 : 1.4) +
        '" fill="' +
        (t >= 950 ? "#c76615" : "#266abc") +
        '"/>';
    });
    return (
      '<svg width="113" height="32"><title>' +
      points
        .map(function (t) {
          return num(t) ? t : "—";
        })
        .join(" · ") +
      '</title><path d="M2 ' +
      y(950) +
      'H112" stroke="#d9a657" stroke-dasharray="3 3"/><path d="' +
      path +
      '" fill="none" stroke="#266abc" stroke-width="1.85"/>' +
      marks +
      "</svg>"
    );
  }
  function readings(q) {
    return q.x.t
      .map(function (n, i) {
        var old = q.prev && q.prev.x.t[i];
        return { i: i, n: n, old: old, diff: num(old) && num(n) ? +(n - old).toFixed(2) : null };
      })
      .sort(function (a, b) {
        return (b.n || 0) - (a.n || 0) || a.i - b.i;
      });
  }
  function thermal(d, b, ui) {
    var q = pair(d, b),
      a = q.stats,
      z = readings(q),
      limit = limits(d),
      m = ui.compact,
      top = z[0],
      numHot = a.watch;
    var intro =
      '<div class="toolHead"><div><b>Thermal analysis</b><small>' +
      ist(d.x.at) +
      ' IST</small></div><span class="space"></span>' +
      btn("exportTemp", icon("download", 16) + (m ? "CSV" : "Export readings"), "button") +
      "</div>";
    var metrics = cards([
      [
        "thermo",
        "Hottest reading",
        value(a.peak, 1, "°C"),
        a.n ? point(top.i) : "Missing",
        a.hot ? "red" : "gold"
      ],
      ["eye", "At watch level", a.n ? a.watch - a.hot : "—", "950 to &lt;" + limit + " °C", "gold"],
      [
        "shield",
        "At or above limit",
        a.n ? a.hot : "—",
        limit + " °C and above",
        a.hot ? "red" : a.n === 60 ? "green" : "grey"
      ],
      ["tube", "Peak life use", number(a.life, 3), "h life / op. h", "blue"]
    ]);
    var msg =
      '<div class="note">' +
      icon("history", 16) +
      "<b>" +
      (d.x.at + H.step <= Date.now() ? "Historical survey" : "Selected shift") +
      '</b><span class="rule"></span>Raw TST readings' +
      (a.n !== 60 ? " · Incomplete" : "") +
      "</div>";
    var map = panel(
      m ? "TST map · °C" : "Tube skin temperatures · °C",
      heat(d.x, m, limit),
      "<small>" + a.n + " of 60 readings</small>",
      "map"
    );
    var callout = numHot
      ? '<section class="reason engineer"><span class="round">' +
        icon("pin", 19) +
        "</span><div><b>" +
        point(top.i) +
        "</b> " +
        (num(top.old) ? "changed from " + top.old + " to " : "measured ") +
        top.n +
        " °C. " +
        numHot +
        ' locations reached 950 °C or higher.</div><div class="space"></div>' +
        link("check:" + (a.hot ? "limit" : "thermal"), "Review check") +
        "</section>"
      : "";
    var list = ui.allTemp ? z : z.slice(0, numHot);
    var prev = q.prev ? ist(q.prev.at).slice(11) : "Previous";
    var rows = list.map(function (it) {
      var status = !num(it.n) ? "Missing" : it.n >= limit ? "Limit" : it.n >= 950 ? "Watch" : "Below watch";
      var unit = m ? "" : " °C";
      var v = [
        point(it.i),
        num(it.old) ? it.old + unit : "—",
        num(it.n) ? "<b>" + it.n + unit + "</b>" : "—",
        num(it.diff) ? (it.diff > 0 ? "+" : "") + it.diff + unit : "—"
      ];
      if (!m) v.push(spark(b.rows.slice(Math.max(0, q.i - 6), q.i + 1), it.i));
      v.push(badge(status, status === "Limit" ? "red" : status === "Watch" ? "gold" : "grey"));
      return v;
    });
    return (
      intro +
      msg +
      metrics +
      map +
      callout +
      panel(
        ui.allTemp ? "All locations" : "Locations to recheck",
        rows.length
          ? table(
              [m ? "Point · °C" : "Position", prev, ist(q.x.at).slice(11), m ? "Δ" : "Change"]
                .concat(m ? [] : ["Last 7 shifts"])
                .concat("Status"),
              rows,
              "recent temp"
            )
          : empty(a.n ? "No recorded readings at or above watch." : "No TST readings available."),
        link("temperatures", ui.allTemp ? "Watch only" : m ? "All 60" : "All 60 readings"),
        "watchTable"
      )
    );
  }
  var tools = [
    ["thermal", "Thermal analysis", "thermo"],
    ["checks", "Check log", "list"],
    ["why", "Prediction analysis", "trend"],
    ["pattern", "Burner patterns", "flame"],
    ["heat", "Energy balance", "waves"],
    ["balance", "Material balance", "box"],
    ["ledger", "Economics & ledger", "money"],
    ["health", "Model validation", "target"],
    ["quality", "Data quality", "shield"],
    ["history", "Historical review", "history"],
    ["evidence", "Evidence & audit", "check"]
  ];
  function log(d, b) {
    var feed = V.events(),
      ref = reference(d),
      entries = feed.items
        .filter(function (e) {
          return e.dt === d.dt && e.kind === "check";
        })
        .reverse();
    var rows = entries.map(function (e) {
      var info = e.info;
      return [
        ist(H.time(e.at)),
        esc(info.title) + (info.reference !== ref ? " · Earlier inputs" : ""),
        esc(info.outcome),
        esc(info.note),
        esc(info.source),
        esc(info.by)
      ];
    });
    return (
      actions(d, b) +
      panel(
        "Shift check log",
        tip(esc(feed.status || "Loading entries…")) +
          (rows.length
            ? table(["Recorded IST", "Check", "Outcome", "Reason", "Evidence", "Recorded by"], rows, "recent")
            : empty(feed.ready ? "No entries for this shift." : "No confirmed entries loaded.")),
        btn("refresh", "Refresh", "link")
      )
    );
  }
  function engineering(d, b, ui) {
    var m = ui.compact,
      k = ui.tool;
    var menu = m
      ? '<label class="miniMenu">' +
        icon("settings") +
        'Engineering tools<select data-rx-field="tool" aria-label="Engineering tool">' +
        tools
          .map(function (it) {
            return (
              '<option value="' + it[0] + '" ' + (it[0] === k ? "selected" : "") + ">" + it[1] + "</option>"
            );
          })
          .join("") +
        "</select></label>"
      : '<section class="side"><h2>Engineering tools</h2>' +
        tools
          .map(function (it) {
            return btn(
              "tool:" + it[0],
              icon(it[2]) + it[1] + '<span class="space"></span>' + icon("right", 14),
              k === it[0] ? "chosen" : "",
              'aria-pressed="' + (k === it[0]) + '"'
            );
          })
          .join("") +
        "</section>";
    var content;
    if (k === "history") content = V.body("history", d);
    else if (!d.curEntry) content = empty("Waiting for a saved survey.");
    else if (k === "thermal") content = thermal(d, b, ui);
    else if (k === "checks") content = log(d, b);
    else if (k === "heat") content = V.engineering("heat", d);
    else if (k === "quality") content = V.engineering("quality", d);
    else if (k === "pattern") content = burnerPanel(d, b, ui) + V.body("actions", d);
    else content = V.body(k, d);
    return '<div class="eng">' + menu + "<article>" + content + "</article></div>";
  }
  function drawer(d, id) {
    if (!d.curEntry || d.preview) return "";
    var b = V.book(d);
    if (id === "burners") return burnerDrawer(d, b);
    var items = checks(d, b),
      item = items.filter(function (it) {
        return it.id === id;
      })[0];
    if (!item) return "";
    var q = pair(d, b),
      hot = hotList(q.x)[0],
      details = "";
    if ((id === "thermal" || id === "limit") && hot) {
      var prior = q.prev && q.prev.x.t[hot.i];
      details =
        '<div class="drawerStats">' +
        [
          [ist(d.x.at - H.step).slice(11), prior],
          [ist(d.x.at).slice(11), hot.n],
          ["Watch level", 950]
        ]
          .map(function (it) {
            return "<div><small>" + it[0] + "</small><b>" + value(it[1], 1, "°C") + "</b></div>";
          })
          .join("") +
        "</div>" +
        link("tool:thermal", "See all locations");
    }
    var valid = !!d.row.model && q.s && !q.s.conflict;
    return (
      '<form id="rxCheck" data-origin="' +
      esc(d.dt) +
      '" data-id="' +
      esc(id) +
      '" data-ref="' +
      esc(reference(d)) +
      '">' +
      '<div class="drawerTitle"><span class="tile">' +
      icon("list", 22) +
      '</span><div><b id="rxTitle">Record a check</b><small>Shift log · ' +
      ist(d.x.at) +
      ' IST</small></div><span class="space"></span>' +
      btn("close", "×", "cross", 'aria-label="Close"') +
      "</div>" +
      '<div class="drawerBody"><div class="demo">' +
      icon("eye", 16) +
      (valid
        ? d.x.at + H.step <= Date.now()
          ? "Historical check · Logged now"
          : "Observation only · No control action"
        : "Read only · Check the saved shift first") +
      "</div>" +
      '<div class="subtle">CHECK ' +
      (items.indexOf(item) + 1) +
      " OF " +
      items.length +
      "</div><h3>" +
      esc(item.title) +
      "</h3><p>" +
      esc(item.reason) +
      "</p>" +
      details +
      "<hr>" +
      '<fieldset class="fld" ' +
      (valid ? "" : "disabled") +
      '><legend>Outcome</legend><div class="outcomes">' +
      ["Done", "Partial", "Held", "Couldn’t do"]
        .map(function (label) {
          return (
            '<label><input type="radio" name="outcome" required value="' + label + '">' + label + "</label>"
          );
        })
        .join("") +
      "</div></fieldset>" +
      '<label class="fld"><b>Reason or observation</b><textarea name="note" maxlength="240" required placeholder="Describe what you checked and any remaining concern."></textarea></label>' +
      '<label class="fld"><b>Evidence reference</b><input type="text" name="source" maxlength="140" placeholder="Survey, instrument or log reference"></label>' +
      tip("Logging a check cannot clear a hold or verify savings.") +
      '<p role="status" class="result"></p></div>' +
      '<div class="drawerFoot">' +
      btn("close", "Cancel", "btn") +
      '<button type="submit" class="btn save" ' +
      (valid ? "" : "disabled") +
      ">Save to shift log</button></div></form>"
    );
  }
  function save(form) {
    var d = V.data(),
      item =
        d.curEntry &&
        checks(d, V.book(d)).filter(function (it) {
          return it.id === form.getAttribute("data-id");
        })[0];
    var s = d.curEntry && V.book(d).byDate[d.dt],
      fields = form.elements;
    if (
      !item ||
      !s ||
      s.conflict ||
      !d.row.model ||
      d.preview ||
      d.dt !== form.getAttribute("data-origin") ||
      reference(d) !== form.getAttribute("data-ref")
    )
      return Promise.reject(Error("Shift or inputs changed. Open the check again."));
    if (!fields.note.value.trim() || !fields.outcome.value)
      return Promise.reject(Error("Choose an outcome and enter an observation."));
    var info = {
      reference: reference(d),
      check: item.id,
      title: item.title,
      outcome: fields.outcome.value,
      note: fields.note.value.trim(),
      source: fields.source.value.trim(),
      by: typeof getLoggedInEmpId === "function" ? getLoggedInEmpId() : "",
      historical: d.x.at + H.step <= Date.now()
    };
    return H.store.event(d.dt, "check", info);
  }
  function exportTemp(d) {
    var q = pair(d, V.book(d));
    V.download(
      [["Survey IST", "Position", "Current C", "Previous C", "Change C", "h life / op. h"]].concat(
        readings(q).map(function (it) {
          return [ist(d.x.at), point(it.i), it.n, it.old, it.diff, H.rate(it.n)];
        })
      ),
      "HGU3-TST-" + ist(d.x.at).replace(/[: ]/g, "-") + ".csv"
    );
  }
  function render(d, ui) {
    var b = d.curEntry && V.book(d);
    if (d.preview && d.curEntry) return burnerPanel(d, b, ui) + V.body("actions", d);
    if (ui.tab === "engineering") return engineering(d, b, ui);
    if (!b || !b.rows.length) return empty("Waiting for saved surveys…");
    if (ui.tab === "performance") return performance(d, b, ui);
    return shift(d, b, ui);
  }
  H.consoleUI = {
    render: render,
    icon: icon,
    btn: btn,
    drawer: drawer,
    save: save,
    period: period,
    exportTemp: exportTemp,
    tools: tools
  };
})(window.HGU);
