/* Read-only charts. Keep a slot for every scheduled shift and break paths at gaps. */
(function (H) {
  "use strict";
  var num = H.number,
    view = H.view,
    esc = view.escape;
  var series = {
    actual: ["Measured", "actual", "#1662c9"],
    forecast: ["Forecast", "est", "#d87315", true],
    model: ["Advisor", "actual", "#1662c9"],
    median: ["3-shift median", "est", "#d87315", true],
    naive: ["No change", "naive", "#879bb8", true],
    cash: ["Modelled", "cashkey", "#0a8569"],
    life: ["Potential life saved", "actual", "#1662c9"]
  };
  function day(at) {
    var d = new Date(at + 19800000);
    return (
      d.getUTCDate() +
      " " +
      ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]
    );
  }
  function key(title, c) {
    return '<span class="key"><i class="' + c + '"></i>' + title + "</span>";
  }
  function label(v, kind) {
    if (kind === "cash") return "₹" + (Math.abs(v) >= 1000 ? +(v / 1000).toFixed(1) + "k" : +v.toFixed(1));
    return +v.toFixed(2);
  }
  function path(d, c, w, fill, dash) {
    return (
      '<path d="' +
      d +
      '" stroke="' +
      c +
      '" stroke-width="' +
      w +
      '" fill="' +
      (fill || "none") +
      '" stroke-linecap="round" stroke-linejoin="round"' +
      (dash ? ' stroke-dasharray="5 5"' : "") +
      "/>"
    );
  }
  function plot(input, kind, compact, wide) {
    var tst = kind === "tst",
      err = kind === "error",
      keys = tst ? ["actual", "forecast"] : err ? ["naive", "median", "model"] : [kind];
    var bounds = tst ? [950, 970] : [],
      count = 0,
      net = null,
      rows = [],
      i,
      lines = "",
      body = "",
      grid = "",
      axes = "",
      dots = "";
    input.forEach(function (s) {
      var v = {
        at: s.at,
        dt: s.dt,
        actual: s.x && s.x.peak,
        forecast: s.from,
        model: s.model,
        median: s.median,
        naive: s.naive
      };
      if (s.band && num(s.upper) && num(s.from)) {
        v.upper = s.upper;
        v.lower = 2 * s.from - s.upper;
        if (tst) bounds.push(v.lower, v.upper);
      }
      if (!tst && !err) {
        var amount = kind === "cash" ? s.net : s.life;
        if (num(amount)) net = (net || 0) + amount;
        v[kind] = net;
      }
      keys.forEach(function (k) {
        if (num(v[k])) {
          count++;
          bounds.push(v[k]);
        }
      });
      rows.push(v);
    });
    if (!count) return '<p class="empty">No comparable readings in this period.</p>';
    if (!tst) bounds.push(0);
    var w = compact ? 346 : wide ? 1220 : 610,
      h = compact ? 150 : wide ? 135 : 157,
      left = kind === "cash" ? 53 : 36,
      right = 13,
      bottom = 25,
      top = 10;
    var min = Math.min.apply(null, bounds),
      max = Math.max.apply(null, bounds);
    var raw = Math.max((max - min) / 4, 0.01),
      pow = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)),
      unit = raw / pow;
    var step = (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10) * pow;
    var lo = Math.floor(min / step) * step,
      hi = Math.ceil(max / step) * step;
    if (hi === lo) hi = lo + 1;
    function x(j) {
      return +(left + (w - left - right) * (rows.length === 1 ? 0.5 : j / (rows.length - 1))).toFixed(2);
    }
    function y(n) {
      return +(top + ((h - bottom - top) * (hi - n)) / (hi - lo)).toFixed(2);
    }
    function text(a, b, s, anchor) {
      return (
        '<text fill="currentColor" x="' +
        a +
        '" y="' +
        b +
        '" text-anchor="' +
        (anchor || "end") +
        '" font-size="' +
        (compact ? 10.5 : 11.6) +
        '">' +
        esc(s) +
        "</text>"
      );
    }
    for (i = 0; i < 10 && lo + i * step <= hi + 0.0001; i++) {
      var mark = lo + i * step;
      grid += path("M" + left + " " + y(mark) + "H" + (w - right), "currentColor", 0.7);
      axes += text(left - 6, y(mark) + 4, label(mark, kind));
    }
    var n = Math.min(rows.length, compact ? 4 : wide ? 7 : 5),
      short = rows[rows.length - 1].at - rows[0].at <= H.day;
    for (i = 0; i < n; i++) {
      var ix = n === 1 ? 0 : Math.round(((rows.length - 1) * i) / (n - 1));
      axes += text(
        x(ix),
        h - 5,
        short ? view.ist(rows[ix].at).slice(-5) : day(rows[ix].at),
        n === 1 ? "middle" : i === 0 ? "start" : i === n - 1 ? "end" : "middle"
      );
    }
    function groups(k, draw) {
      var g = [];
      rows.forEach(function (row, j) {
        if (num(row[k])) g.push(j);
        else if (g.length) {
          draw(g);
          g = [];
        }
      });
      if (g.length) draw(g);
    }
    function coords(g, k) {
      return g
        .map(function (j) {
          return x(j) + "," + y(rows[j][k]);
        })
        .join(" L");
    }
    if (tst) {
      groups("upper", function (g) {
        body += path(
          "M" + coords(g, "upper") + " L" + coords(g.slice().reverse(), "lower") + "Z",
          "none",
          0,
          "#629ae52b"
        );
      });
      [950, 970].forEach(function (v) {
        lines += path(
          "M" + left + " " + y(v) + "H" + (w - right),
          v === 970 ? "#ce5045" : "#dea13e",
          1.3,
          "none",
          true
        );
      });
    }
    keys.forEach(function (k) {
      var c = series[k][2];
      groups(k, function (g) {
        var d = "M" + coords(g, k);
        if (!tst && !err)
          body += path(
            d + " L" + x(g[g.length - 1]) + " " + y(0) + " H" + x(g[0]) + "Z",
            "none",
            0,
            c + "14"
          );
        lines += path(d, c, 2.25, "none", series[k][3]);
        g.forEach(function (j) {
          if (g.length === 1 || j === rows.length - 1 || (k === "actual" && rows.length <= 30))
            dots +=
              '<circle cx="' +
              x(j) +
              '" cy="' +
              y(rows[j][k]) +
              '" r="3.2" stroke="white" stroke-width="1.2" fill="' +
              (k === "actual" && rows[j].actual >= 970 ? "#bf3b35" : c) +
              '"/>';
        });
      });
    });
    var legend = keys
      .map(function (k) {
        return key(series[k][0], series[k][1]);
      })
      .join("");
    if (tst)
      legend +=
        key("90% range", "ci") +
        key(compact ? "950" : "Watch 950", "watch") +
        key(compact ? "970" : "Limit 970", "limit");
    var hits = rows
      .map(function (v, j) {
        var desc =
          view.ist(v.at) +
          " IST · " +
          keys
            .map(function (k) {
              return series[k][0] + " " + (num(v[k]) ? v[k].toFixed(2) : "—");
            })
            .join(" · ");
        var l = j ? (x(j - 1) + x(j)) / 2 : left,
          r = j === rows.length - 1 ? w - right : (x(j + 1) + x(j)) / 2;
        return (
          '<rect x="' +
          l +
          '" width="' +
          (r - l) +
          '" height="' +
          (h - bottom) +
          '" fill="transparent" ' +
          (v.dt ? 'data-hgu-shift="' + esc(v.dt) + '"' : "") +
          "><title>" +
          esc(desc) +
          "</title></rect>"
        );
      })
      .join("");
    return (
      '<div class="chartbar"><span class="legend">' +
      legend +
      '</span></div><svg role="img" aria-label="' +
      esc(kind + " trend, select a shift for details") +
      '" class="graph" width="100%" viewBox="0 0 ' +
      w +
      " " +
      h +
      '"><g opacity=".22">' +
      grid +
      "</g>" +
      body +
      lines +
      dots +
      axes +
      hits +
      "</svg>"
    );
  }
  // Compute all three benchmarks over the same exact pairs, even at a period boundary.
  function accuracy(all, rows) {
    var result = [],
      sum = 0,
      count = 0,
      origin = rows.length ? all.indexOf(rows[0]) : 0;
    function unchanged(i) {
      return Math.abs(all[i].x.peak - all[i - 1].x.peak);
    }
    rows.forEach(function (s, j) {
      var i = origin + j,
        model = 0,
        median = 0,
        naive = 0,
        n = 0,
        q;
      if (num(s.error)) {
        sum += unchanged(i);
        count++;
      }
      if (i < 41) return;
      for (q = i - 41; q <= i; q++)
        if (num(all[q].error)) {
          model += all[q].error;
          median += all[q].baseError;
          naive += unchanged(q);
          n++;
        }
      result.push({
        at: s.at,
        dt: s.dt,
        model: n ? model / n : null,
        median: n ? median / n : null,
        naive: n ? naive / n : null
      });
    });
    return { rolling: result, naive: count ? sum / count : null };
  }
  // Only measured peaks up to the selected shift. Leave gaps in the line for missed surveys.
  function peak(rows, a, limit, compact) {
    if (!rows.length) return "";
    var w = compact ? 330 : 466,
      h = compact ? 112 : 130,
      left = 32,
      right = w - 49,
      n = rows.length,
      low = Math.min(950, limit),
      high = Math.max(970, limit),
      valid = a && num(a.peak),
      width = valid && num(a.width) ? a.width : 0,
      svg = "";
    function include(v) {
      if (num(v)) {
        low = Math.min(low, v);
        high = Math.max(high, v);
      }
    }
    rows.forEach(function (r) {
      if (r.x) include(r.x.peak);
    });
    if (valid) {
      include(a.peak - width);
      include(a.peak + width);
    }
    function x(i) {
      return left + 5 + (i * (right - left - 15)) / n;
    }
    function y(v) {
      return 9 + ((high - v) * (h - 39)) / (high - low);
    }
    function text(px, py, t, anchor, color) {
      return (
        '<text x="' +
        px +
        '" y="' +
        py +
        '" text-anchor="' +
        anchor +
        '" font-size="' +
        (compact ? 11 : 12) +
        '" fill="' +
        (color || "currentColor") +
        '">' +
        esc(String(t)) +
        "</text>"
      );
    }
    [950, limit].forEach(function (v, i) {
      if (!i && limit === 950) return;
      var color = i ? "#ad3029" : "#975200";
      svg +=
        path("M" + left + " " + y(v) + "H" + right, color, 1, "none", true) +
        text(left - 5, y(v) + 4, v, "end", color) +
        text(right + 5, y(v) + 4, i ? "Limit" : "Watch", "start", color);
    });
    var prev = null,
      blue = "#1859ad",
      dots = "";
    rows.forEach(function (r, i) {
      var v = r.x && r.x.peak;
      if (num(v)) {
        if (num(prev)) svg += path("M" + x(i - 1) + " " + y(prev) + "L" + x(i) + " " + y(v), blue, 2.4);
        dots +=
          '<circle cx="' +
          x(i) +
          '" cy="' +
          y(v) +
          '" r="3.6" fill="' +
          (v >= limit ? "#ad3029" : blue) +
          '" stroke="white" stroke-width="1.2"><title>' +
          esc(view.ist(r.at)) +
          " IST · " +
          v +
          " °C</title></circle>";
      }
      prev = v;
    });
    if (valid) {
      if (num(prev))
        svg += path("M" + x(n - 1) + " " + y(prev) + "L" + x(n) + " " + y(a.peak), blue, 2, "none", true);
      if (width) {
        var band = "M" + x(n) + " " + y(a.peak - width) + "V" + y(a.peak + width);
        svg += path(band, "#2065c624", 12) + path(band, "#729ac8", 1.4);
      }
      dots +=
        '<circle cx="' +
        x(n) +
        '" cy="' +
        y(a.peak) +
        '" r="4.2" fill="white" stroke="' +
        blue +
        '" stroke-width="2"/>';
    }
    if (n > 1) svg += text(x(0) - 2, h - 5, day(rows[0].at), "start");
    if (n >= 6) svg += text(x(2), h - 5, day(rows[2].at), "middle");
    var at = rows[n - 1].at;
    return (
      '<svg viewBox="0 0 ' +
      w +
      " " +
      h +
      '" role="img" aria-label="Measured peak TST and next survey forecast in °C">' +
      svg +
      dots +
      text(x(n - 1), h - 5, view.ist(at).slice(11), "end", blue) +
      text(x(n), h - 5, view.ist(at + H.step).slice(11), "middle", blue) +
      "</svg>"
    );
  }
  H.charts = { peak: peak, plot: plot, accuracy: accuracy, day: day };
})(window.HGU);
