/* One shift selection and console for desktop, classic and phone layouts. */
(function () {
  "use strict";
  if (!document.body || document.body.getAttribute("data-v3-shell") !== "1" || window.__v3AdvisorInit) return;
  window.__v3AdvisorInit = true;
  var H = window.HGU,
    V = H.view,
    U = H.consoleUI,
    btn = U.btn,
    icon = U.icon,
    esc = V.escape;
  var ui = { tab: "actions", tool: "thermal", period: "all", group: "month", trend: "tst", offset: 0 };
  var root,
    drawer,
    dialogTrigger,
    busy = false;
  function $(s, n) {
    return (n || document).querySelector(s);
  }
  function small() {
    return window.innerWidth <= 900;
  }
  function tabNav(d) {
    var tabs = [
      ["actions", "This Shift", "waves"],
      ["performance", "Results", "chart"],
      ["engineering", "Engineering", "settings"]
    ];
    return (
      '<div class="navrow"><div class="tabs" role="group" aria-label="Advisor views">' +
      tabs
        .map(function (t) {
          return btn(
            "tab:" + t[0],
            (ui.compact ? "" : icon(t[2])) + t[1],
            ui.tab === t[0] ? "selected" : "",
            'data-v3a-tab="' + t[0] + '" aria-pressed="' + (ui.tab === t[0]) + '"'
          );
        })
        .join("") +
      '</div><div class="filter">' +
      (ui.tab === "performance" && !d.preview
        ? periodBar(d)
        : ui.tab === "engineering" && ui.tool === "history"
          ? ""
          : picker(d)) +
      "</div></div>"
    );
  }
  function picker(d) {
    if (!d.curEntry) return "";
    var list = d.surveys,
      i = list.indexOf(d.curEntry),
      date = d.dt.slice(0, 10);
    var prev = btn(
      "step:-1",
      icon("left", 15),
      "arrow",
      'aria-label="Previous shift" ' + (i === 0 ? "disabled" : "")
    );
    var next = btn(
      "step:1",
      icon("right", 15),
      "arrow",
      'aria-label="Next shift" ' + (i === list.length - 1 ? "disabled" : "")
    );
    var input =
      '<input type="date" aria-label="Survey date" id="v3AdvDate" value="' +
      esc(date) +
      '" min="' +
      esc(list[0].dt.slice(0, 10)) +
      '" max="' +
      esc(list[list.length - 1].dt.slice(0, 10)) +
      '">';
    var shifts = ["Morning", "Evening", "Night"]
      .map(function (name, j) {
        var hour = ["06", "14", "22"][j],
          at = H.time(date + "T" + hour + ":00");
        var found = list.some(function (s) {
          return H.time(s.dt) === at;
        });
        if (ui.compact)
          return (
            '<option value="' +
            at +
            '" ' +
            (found ? "" : "disabled ") +
            (at === d.x.at ? "selected" : "") +
            ">" +
            name +
            "</option>"
          );
        return btn(
          "at:" + at,
          name,
          at === d.x.at ? "active" : "",
          'data-v3a-sh="' + name + '" aria-pressed="' + (at === d.x.at) + '" ' + (found ? "" : "disabled")
        );
      })
      .join("");
    return (
      '<div class="selector">' +
      prev +
      input +
      next +
      "</div>" +
      (ui.compact
        ? '<select aria-label="Shift" data-rx-field="shift">' + shifts + "</select>"
        : '<div class="segment">' + shifts + "</div>") +
      (i === list.length - 1 && !window.__auraSurveyDt ? "" : btn("latest", "Latest", "link"))
    );
  }
  function periodBar(d) {
    if (!d.curEntry) return "";
    var end = d.surveys[d.surveys.length - 1].dt.slice(0, 10),
      start = V.ist(H.start).slice(0, 10);
    var select =
      '<select data-rx-field="period" aria-label="Reporting period">' +
      [
        ["7", "7 days"],
        ["30", "30 days"],
        ["all", "Since 5 Sep 2026"],
        ["custom", "Custom dates"]
      ]
        .map(function (k) {
          return (
            '<option value="' +
            k[0] +
            '" ' +
            (ui.period === k[0] ? "selected" : "") +
            ">" +
            k[1] +
            "</option>"
          );
        })
        .join("") +
      "</select>";
    var dates =
      ui.period === "custom"
        ? ["start", "end"]
            .map(function (k) {
              return (
                '<input type="date" data-rx-field="' +
                k +
                '" aria-label="Period ' +
                k +
                '" min="' +
                start +
                '" max="' +
                esc(end) +
                '" value="' +
                esc(ui[k]) +
                '">'
              );
            })
            .join("")
        : "<small>Through " + esc(end) + "</small>";
    return (
      select +
      dates +
      btn("csv", icon("download", 15) + " CSV", "button") +
      btn("print", "Print / PDF", "button")
    );
  }
  function render(force) {
    var w = $("#auraReformerWidget");
    if (!w) return;
    if (!root) {
      root = document.createElement("div");
      root.id = "v3AdvRoot";
      root.className = "rx";
      w.insertBefore(root, $(".au-head", w).nextSibling);
    }
    var d = V.data(),
      history = ui.tab === "engineering" && ui.tool === "history" && !d.preview;
    ui.compact = small();
    w.classList.toggle("hgu-reviewing", history);
    if (history && $("[data-import-panel]", root) && force !== true) return;
    var old = $("#hgu-balance", root),
      oldEvidence = $("#hgu-evidence", root),
      admin = !!(window.hguAdminUnlocked && window.hguAdminUnlocked());
    var same = root.getAttribute("data-shift") === d.dt && root.getAttribute("data-admin") === String(admin);
    if (
      drawer &&
      drawer.classList.contains("rxPlan") &&
      (!same || d.preview || drawer.getAttribute("data-origin") !== d.dt)
    )
      close();
    var keep =
      same && old && !old.hasAttribute("data-saved") && ui.tab === "engineering" && ui.tool === "balance";
    if (
      force !== true &&
      same &&
      !d.preview &&
      ((keep && old.contains(document.activeElement)) ||
        (oldEvidence && root.contains(document.activeElement) && document.activeElement.closest("form")) ||
        /* Keep an open native shift picker attached until the change event. */
        (root.contains(document.activeElement) &&
          (document.activeElement.tagName === "INPUT" ||
            document.activeElement.getAttribute("data-rx-field") === "shift")))
    )
      return;
    var drafts = [];
    if (same && oldEvidence && ui.tab === "engineering" && ui.tool === "evidence") {
      ["#hgu-evidence", "#hgu-measure"].forEach(function (id) {
        var f = $(id, root);
        if (f && !$("button", f).disabled) drafts.push(f);
      });
    }
    var open = [];
    if (same && (!force || root.getAttribute("data-tab") === ui.tab))
      Array.prototype.forEach.call(root.querySelectorAll("details[open]"), function (z) {
        var h = $("summary", z);
        if (h && (!force || z.hasAttribute("data-rx-detail"))) open.push(h.textContent);
      });
    var html = U.render(d, ui);
    root.innerHTML = tabNav(d) + '<div class="rxpage">' + html + "</div>";
    w.classList.add("integrated-ready");
    root.setAttribute("data-tab", ui.tab);
    root.setAttribute("data-shift", d.dt || "");
    root.setAttribute("data-admin", String(admin));
    var fresh = $("#hgu-balance", root);
    if (keep && fresh) fresh.parentNode.replaceChild(old, fresh);
    drafts.forEach(function (f) {
      var dest = $("#" + f.id, root);
      if (dest) dest.parentNode.replaceChild(f, dest);
    });
    if (open.length)
      Array.prototype.forEach.call(root.querySelectorAll("details"), function (z) {
        var h = $("summary", z);
        if (h && open.indexOf(h.textContent) >= 0) z.open = true;
      });
    if (d.curEntry) V.load();
  }
  function close() {
    if (!drawer || busy) return;
    drawer.close();
    drawer.remove();
    drawer = null;
    if (dialogTrigger && document.body.contains(dialogTrigger)) dialogTrigger.focus();
  }
  function showDrawer(id, d, el) {
    var html = U.drawer(d, id);
    if (!html || drawer) return;
    dialogTrigger = el;
    drawer = document.createElement("dialog");
    drawer.id = "rxDrawer";
    drawer.className = id === "burners" ? "rx rxPlan" : "rx";
    drawer.setAttribute("aria-labelledby", "rxTitle");
    drawer.setAttribute("data-origin", d.dt);
    drawer.innerHTML = html;
    document.body.appendChild(drawer);
    drawer.addEventListener("cancel", function (e) {
      e.preventDefault();
      close();
    });
    drawer.addEventListener("submit", function (e) {
      e.preventDefault();
      if (busy) return;
      var form = e.target,
        submit = $(".save", form),
        msg = $(".result", form);
      submit.disabled = true;
      busy = true;
      msg.textContent = "Saving…";
      Promise.resolve()
        .then(function () {
          return U.save(form);
        })
        .then(function () {
          busy = false;
          close();
          ui.tab = "engineering";
          ui.tool = "checks";
          render(true);
          V.refresh();
        })
        .catch(function (err) {
          busy = false;
          submit.disabled = false;
          msg.textContent = err.message || "Save failed. Please retry.";
        });
    });
    drawer.showModal();
  }
  function pick(s) {
    if (!s) return;
    window.auraPickSurvey(s.dt);
    render(true);
  }
  function pickAt(at, d) {
    pick(
      d.surveys.filter(function (s) {
        return H.time(s.dt) === at;
      })[0]
    );
  }
  function printReport(d) {
    var rows = U.period(V.book(d), ui);
    if (!rows.length) return window.alert("No shifts in this period.");
    var report = document.createElement("div"),
      title = document.createElement("h2");
    report.id = "rxReport";
    report.className = "rx";
    title.textContent =
      "IndianOil HGU-3 · Reformer performance · " +
      rows[0].key.slice(0, 10) +
      " to " +
      rows[rows.length - 1].key.slice(0, 10) +
      " IST";
    report.appendChild(title);
    var summary = document.createElement("div");
    summary.className = "rxpage";
    summary.innerHTML = U.render(d, {
      tab: "performance",
      print: true,
      compact: false,
      period: ui.period,
      start: ui.start,
      end: ui.end,
      group: "month",
      offset: 0
    });
    report.appendChild(summary);
    document.body.appendChild(report);
    function finish() {
      report.remove();
      window.removeEventListener("afterprint", finish);
    }
    window.addEventListener("afterprint", finish);
    window.print();
  }
  function navigate(k) {
    if (drawer) close();
    ui.tab = "engineering";
    ui.tool = k;
  }
  document.addEventListener("click", function (e) {
    var target = e.target;
    if (!target.closest) return;
    if (target.closest("[data-hgu-shift]")) {
      ui.tab = "actions";
      render(true);
      root.scrollIntoView({ block: "start" });
      return;
    }
    var el = target.closest("[data-rx]");
    if (!el || el.disabled || busy) return;
    var args = el.getAttribute("data-rx").split(":"),
      cmd = args[0],
      v = args[1],
      d = V.data(),
      rows;
    if (cmd === "close") return close();
    if (cmd === "burners") return showDrawer("burners", d, el);
    if (cmd === "reveal") {
      var section = $('[data-rx-detail="' + v + '"]', root);
      if (section) {
        section.open = true;
        $("summary", section).focus();
        section.scrollIntoView({ block: "start" });
      }
      return;
    }
    if (cmd === "check") return showDrawer(v, d, el);
    if (cmd === "refresh") return V.refresh();
    if (cmd === "step") return pick(d.surveys[d.surveys.indexOf(d.curEntry) + Number(v)]);
    if (cmd === "at") return pickAt(+v, d);
    if (cmd === "priorEvidence") {
      navigate("evidence");
      return pickAt(+v, d);
    }
    if (cmd === "latest") {
      window.auraPickSurvey("");
      return render(true);
    }
    if (cmd === "csv") {
      rows = U.period(V.book(d), ui);
      if (!rows.length) return window.alert("No shifts in this period.");
      return V.exportPerformance(rows);
    }
    if (cmd === "exportTemp") return U.exportTemp(d);
    if (cmd === "print") return printReport(d);
    if (d.preview && cmd === "tab") window.auraPickSurvey(d.dt);
    if (cmd === "tool") navigate(v);
    if (cmd === "tab") ui.tab = v;
    if (cmd === "trend") ui.trend = v;
    if (cmd === "expand") ui.expanded = !ui.expanded;
    if (cmd === "temperatures") ui.allTemp = !ui.allTemp;
    if (cmd === "group") {
      ui.group = v;
      ui.offset = 0;
    }
    if (cmd === "page") ui.offset = Math.max(0, ui.offset + Number(v));
    render(true);
    if (cmd === "tool" || cmd === "tab") root.scrollIntoView({ block: "start" });
  });
  document.addEventListener("change", function (e) {
    var el = e.target;
    if (!root || !root.contains(el)) return;
    var k = el.getAttribute("data-rx-field"),
      d = V.data(),
      v = el.value;
    if (el.id === "v3AdvDate") {
      var day = d.surveys.filter(function (s) {
        return s.dt.slice(0, 10) === v;
      });
      if (!day.length) {
        el.value = d.dt.slice(0, 10);
        return window.alert("No saved survey for that date.");
      }
      return pick(
        day.filter(function (s) {
          return s.dt.slice(11, 16) === d.dt.slice(11, 16);
        })[0] || day[0]
      );
    }
    if (!k) return;
    if (k === "shift") return pickAt(+v, d);
    if (k === "tool") navigate(v);
    if (k === "period") {
      ui.period = v;
      ui.start = V.ist(H.start).slice(0, 10);
      ui.end = d.surveys[d.surveys.length - 1].dt.slice(0, 10);
    }
    if (k === "start" || k === "end") {
      if (!v || !el.validity.valid) {
        el.value = ui[k];
        return;
      }
      ui[k] = v;
      if (ui.start > ui.end) ui[k === "start" ? "end" : "start"] = v;
    }
    ui.offset = 0;
    render(true);
  });
  window.v3AdvisorRender = render;
  window.addEventListener("resize", function () {
    if (ui.compact !== small()) render(true);
  });
  function install() {
    render();
    var w = $("#auraReformerWidget");
    if (!w || w.__v3AdvObs) return;
    w.__v3AdvObs = true;
    var timer;
    new MutationObserver(function (muts) {
      if (
        muts.every(function (m) {
          return root.contains(m.target);
        })
      )
        return;
      clearTimeout(timer);
      timer = setTimeout(render, 150);
    }).observe(w, { childList: true, subtree: true });
  }
  window.addEventListener("load", function () {
    setTimeout(install, 600);
  });
  setTimeout(install, 1400);
})();
