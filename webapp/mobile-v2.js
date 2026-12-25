(function(){
  "use strict";

  var MOBILE_QUERY = "(max-width: 900px)";
  var STORAGE_PREFIX = "scada-mobile-v2:";
  var TAB_LABELS = {
    home: "Executive overview",
    walls: "Wall monitoring",
    cleaning: "Cleaning status",
    trends: "Performance trends",
    logs: "Recent logs",
    alarms: "Alarm center"
  };
  var NAV_ICONS = {
    home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10.5L12 4l8 6.5"></path><path d="M6.5 9.5V20h11V9.5"></path><path d="M10 20v-5h4v5"></path></svg>',
    walls: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16"></path><path d="M4 12h16"></path><path d="M4 18h16"></path><path d="M8 4v16"></path><path d="M16 4v16"></path></svg>',
    cleaning: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h9"></path><path d="M12.5 7l5.5 10"></path><path d="M9 11l-2 7"></path><path d="M15.5 14.5l3-1.5"></path><path d="M6.5 18.5h10.5"></path></svg>',
    trends: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 18V6"></path><path d="M5 18h14"></path><path d="M8 15l3-4 3 2 4-5"></path><path d="M18 8v2.5H15.5"></path></svg>',
    logs: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5h8l3 3V19.5H7z"></path><path d="M15 4.5v3h3"></path><path d="M9.5 11h6"></path><path d="M9.5 14h6"></path><path d="M9.5 17h4"></path></svg>',
    alarms: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6"></path><path d="M10 20h4"></path><path d="M6.5 18V11a5.5 5.5 0 0 1 11 0v7"></path><path d="M5 18h14"></path></svg>'
  };
  var TREND_METRICS = {
    hguLoad: {
      label: "HGU Load",
      unit: "%",
      color: "#7aa9ff",
      accessor: function(point){ return point ? point.hguLoad : null; }
    },
    avgCot: {
      label: "Avg COT",
      unit: "degC",
      color: "#57d3a8",
      accessor: function(point){
        if(!point) return null;
        var values = [toNumber(point.abCot), toNumber(point.cdCot)].filter(isFiniteNumber);
        if(!values.length) return null;
        return values.reduce(function(sum, item){ return sum + item; }, 0) / values.length;
      }
    },
    excessO2: {
      label: "Excess O2",
      unit: "%Vol",
      color: "#f3b65b",
      accessor: function(point){ return point ? point.excessO2 : null; }
    },
    methaneSlip: {
      label: "Methane Slip",
      unit: "%Vol",
      color: "#ff7b95",
      accessor: function(point){ return point ? point.methaneSlip : null; }
    }
  };
  var TST_ROW_KEYS = ["ab-bot", "cd-bot", "ab-top", "cd-top"];
  var TST_ROW_LABELS = {
    "ab-bot": "AB Bot",
    "cd-bot": "CD Bot",
    "ab-top": "AB Top",
    "cd-top": "CD Top"
  };
  var state = {
    activeTab: normalizeMobileTabKey(readStored("active-tab", "home")),
    wall: readStored("wall", "A"),
    trendMetric: readStored("trend-metric", "hguLoad"),
    alarmFilter: readStored("alarm-filter", "all"),
    sheetKind: "",
    sheetPayload: null,
    selectedCellKey: ""
  };
  var root = null;
  var renderTimer = 0;
  var lastTrendRequestAt = 0;
  var lastAlarmRefreshAt = 0;
  var sheetDrag = {
    active: false,
    dragging: false,
    startX: 0,
    startY: 0,
    deltaY: 0,
    panel: null,
    startedInHeader: false
  };

  function readStored(key, fallback){
    try{
      var raw = localStorage.getItem(STORAGE_PREFIX + key);
      return raw == null || raw === "" ? fallback : raw;
    }catch(e){
      return fallback;
    }
  }

  function normalizeMobileTabKey(value){
    var key = String(value || "").toLowerCase();
    return TAB_LABELS[key] ? key : "home";
  }

  function writeStored(key, value){
    try{
      localStorage.setItem(STORAGE_PREFIX + key, String(value));
    }catch(e){}
  }

  function persistState(){
    writeStored("active-tab", normalizeMobileTabKey(state.activeTab));
    writeStored("wall", state.wall);
    writeStored("trend-metric", state.trendMetric);
    writeStored("alarm-filter", state.alarmFilter);
  }

  function isMobileViewport(){
    return typeof window !== "undefined"
      && typeof window.matchMedia === "function"
      && window.matchMedia(MOBILE_QUERY).matches;
  }

  function isLoggedIn(){
    return typeof window.isUserLoggedIn === "function" ? !!window.isUserLoggedIn() : true;
  }

  function isStandaloneInstalled(){
    try{
      if(typeof window.scadaGetInstallState === "function"){
        var state = window.scadaGetInstallState();
        if(state && state.installed) return true;
      }
    }catch(e){}
    try{
      if(window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return true;
    }catch(e){}
    try{
      if(window.navigator && window.navigator.standalone) return true;
    }catch(e){}
    return false;
  }

  function getInstallPlatform(){
    var ua = String((window.navigator && window.navigator.userAgent) || "").toLowerCase();
    if(/iphone|ipad|ipod/.test(ua)) return "ios";
    if(/android/.test(ua)) return "android";
    if(/windows/.test(ua)) return "windows";
    return "mobile";
  }

  function isMobileShellActive(){
    return isMobileViewport() && isLoggedIn();
  }

  function getNotificationToolState(){
    var supported = typeof window !== "undefined" && "Notification" in window;
    var permission = supported && window.Notification ? String(window.Notification.permission || "default") : "unsupported";
    var enabled = supported && !!window.notificationsEnabled;
    if(!supported){
      return {
        enabled: false,
        disabled: true,
        icon: "&#128277;",
        label: "Notifications unavailable"
      };
    }
    if(permission === "denied"){
      return {
        enabled: false,
        disabled: false,
        icon: "&#128277;",
        label: "Notifications blocked"
      };
    }
    if(enabled){
      return {
        enabled: true,
        disabled: false,
        icon: "&#128276;",
        label: "Notifications on"
      };
    }
    return {
      enabled: false,
      disabled: false,
      icon: "&#128277;",
      label: "Notifications off"
    };
  }

  function mapDesktopTabToMobileTab(tab){
    var key = String(tab || "").toLowerCase();
    if(key === "cleaning") return "cleaning";
    if(key === "reformerdash") return "trends";
    if(key === "tempdata") return "logs";
    if(key === "alarms") return "alarms";
    if(key === "home") return "home";
    return "";
  }

  function ensureRoot(){
    if(root && document.body && document.body.contains(root)) return root;
    root = document.getElementById("mobile-v2-root");
    if(!root){
      root = document.createElement("div");
      root.id = "mobile-v2-root";
      var anchor = document.querySelector(".tab-panels");
      if(anchor && anchor.parentNode){
        anchor.parentNode.insertBefore(root, anchor);
      }else if(document.body){
        document.body.appendChild(root);
      }
    }
    return root;
  }

  function syncMobileBootVisibility(){
    if(!document.body) return;
    if(isMobileShellActive()){
      document.body.setAttribute("data-mobile-v2-boot", "1");
      ensureRoot();
    }else{
      document.body.removeAttribute("data-mobile-v2-boot");
    }
  }

  function toNumber(value){
    var num = Number(value);
    return isFinite(num) ? num : null;
  }

  function isFiniteNumber(value){
    return typeof value === "number" && isFinite(value);
  }

  function clamp(value, min, max){
    return Math.max(min, Math.min(max, value));
  }

  function escapeHtml(value){
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normalizeBurnerState(value){
    var code = String(value || "").toUpperCase().trim();
    return (code === "B" || code === "N" || code === "O" || code === "C") ? code : "C";
  }

  function parseDateSafe(value){
    if(!value) return null;
    var dt = new Date(value);
    return isNaN(dt.getTime()) ? null : dt;
  }

  function formatTimeAgo(value){
    var dt = parseDateSafe(value);
    if(!dt) return "—";
    var diffMs = Math.max(0, Date.now() - dt.getTime());
    var minutes = Math.round(diffMs / 60000);
    if(minutes < 1) return "Just now";
    if(minutes < 60) return minutes + "m ago";
    var hours = Math.round(minutes / 60);
    if(hours < 24) return hours + "h ago";
    var days = Math.round(hours / 24);
    return days + "d ago";
  }

  function formatDateTime(value){
    var dt = parseDateSafe(value);
    if(!dt) return "—";
    return dt.toLocaleString([], {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function formatNumber(value, digits){
    var num = toNumber(value);
    if(!isFiniteNumber(num)) return "—";
    return num.toFixed(digits == null ? 0 : digits);
  }

  function countFilledPeepValues(entry){
    if(!entry || !entry.peepHoles || typeof entry.peepHoles !== "object") return 0;
    var count = 0;
    Object.keys(entry.peepHoles).forEach(function(key){
      var values = Array.isArray(entry.peepHoles[key]) ? entry.peepHoles[key] : [];
      values.forEach(function(item){
        if(String(item || "").trim() !== "") count += 1;
      });
    });
    return count;
  }

  function getWallNames(){
    if(Array.isArray(window.WALL_NAMES) && window.WALL_NAMES.length) return window.WALL_NAMES.slice();
    return ["A", "B", "C", "D"];
  }

  function getBurnerGrid(){
    return window.data && typeof window.data === "object" ? window.data : {};
  }

  function getOpeningGrid(){
    return window.burnerOpeningData && typeof window.burnerOpeningData === "object" ? window.burnerOpeningData : {};
  }

  function getOpeningValue(wall, ri, ci, stateCode){
    if(typeof window.getBurnerOpeningValue === "function"){
      return window.getBurnerOpeningValue(wall, ri, ci, stateCode);
    }
    var openingGrid = getOpeningGrid();
    var val = openingGrid && openingGrid[wall] && openingGrid[wall][ri] ? openingGrid[wall][ri][ci] : null;
    var num = toNumber(val);
    if(!isFiniteNumber(num)) return stateCode === "C" ? 0 : 100;
    return clamp(num, 0, 100);
  }

  function getTempEntries(){
    var list = [];
    if(Array.isArray(window.tempDataEntries) && window.tempDataEntries.length){
      list = window.tempDataEntries.slice();
    }else if(typeof window.getAllTempEntries === "function"){
      try{ list = window.getAllTempEntries().slice(); }catch(e){ list = []; }
    }
    list.sort(function(a, b){
      var ta = parseDateSafe(a && (a.dt || a.date || a.createdAt || a.created_at));
      var tb = parseDateSafe(b && (b.dt || b.date || b.createdAt || b.created_at));
      return (tb ? tb.getTime() : 0) - (ta ? ta.getTime() : 0);
    });
    return list;
  }

  function getLatestTempEntry(){
    return getTempEntries()[0] || null;
  }

  function getTempEntryRecords(){
    var list = [];
    if(Array.isArray(window.tempDataEntries) && window.tempDataEntries.length){
      list = window.tempDataEntries.map(function(entry, index){
        return { entry: entry, originalIndex: index };
      });
    }else if(typeof window.getAllTempEntries === "function"){
      try{
        list = window.getAllTempEntries().map(function(entry, index){
          return { entry: entry, originalIndex: index };
        });
      }catch(e){
        list = [];
      }
    }
    list.sort(function(a, b){
      var ta = parseDateSafe(a && a.entry && (a.entry.dt || a.entry.date || a.entry.createdAt || a.entry.created_at));
      var tb = parseDateSafe(b && b.entry && (b.entry.dt || b.entry.date || b.entry.createdAt || b.entry.created_at));
      return (tb ? tb.getTime() : 0) - (ta ? ta.getTime() : 0);
    });
    return list;
  }

  function getProcessBindings(){
    return Array.isArray(window.TD_PROCESS_FIELD_BINDINGS) ? window.TD_PROCESS_FIELD_BINDINGS.slice() : [];
  }

  function getCurrentDateTimeLocalValue(){
    var now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    return now.toISOString().slice(0, 16);
  }

  function toDateTimeLocalValue(value){
    var dt = parseDateSafe(value);
    if(!dt) return getCurrentDateTimeLocalValue();
    var local = new Date(dt.getTime() - (dt.getTimezoneOffset() * 60000));
    return local.toISOString().slice(0, 16);
  }

  function createEmptyPeepHoles(){
    var peepHoles = {};
    TST_ROW_KEYS.forEach(function(key){
      peepHoles[key] = Array(15).fill("");
    });
    return peepHoles;
  }

  function buildTstDraft(entry){
    var draft = {
      dt: toDateTimeLocalValue(entry && entry.dt),
      shift: entry && entry.shift ? String(entry.shift) : "",
      peepHoles: createEmptyPeepHoles(),
      processValues: {}
    };
    getProcessBindings().forEach(function(binding){
      var raw = entry && typeof window.getTdProcessEntryValue === "function"
        ? window.getTdProcessEntryValue(entry, binding.key)
        : (entry ? entry[binding.key] : "");
      draft.processValues[binding.key] = typeof window.formatTdProcessFieldValue === "function"
        ? window.formatTdProcessFieldValue(binding, raw)
        : String(raw == null ? "" : raw);
    });
    TST_ROW_KEYS.forEach(function(rowKey){
      var values = entry && entry.peepHoles && Array.isArray(entry.peepHoles[rowKey]) ? entry.peepHoles[rowKey] : [];
      for(var i = 0; i < 15; i++){
        draft.peepHoles[rowKey][i] = values[i] == null ? "" : String(values[i]);
      }
    });
    return draft;
  }

  function getCleaningKey(ri, ci){
    return "R" + (ri + 1) + "B" + (ci + 1);
  }

  function getCleaningDateForCell(wall, ri, ci){
    var log = getCleaningLog();
    var key = getCleaningKey(ri, ci);
    return log[wall] && log[wall][key] ? String(log[wall][key]) : "";
  }

  function ensureAlarmDataFresh(force){
    var now = Date.now();
    if(!force && (now - lastAlarmRefreshAt) < 5000) return;
    lastAlarmRefreshAt = now;
    try{
      if(typeof window.syncMasterAlarmBanner === "function"){
        window.syncMasterAlarmBanner();
      }else{
        if(typeof window.rebuildWallAlarms === "function") window.rebuildWallAlarms();
        if(typeof window.rebuildFreqAlarms === "function") window.rebuildFreqAlarms();
      }
      if(typeof window.updateAlarmTabBadge === "function") window.updateAlarmTabBadge();
    }catch(e){}
  }

  function saveBurnerCellNative(wall, ri, ci, nextState, nextOpening){
    if(typeof window.stageBurnerCellChange === "function"){
      window.stageBurnerCellChange(wall, ri, ci, {
        state: nextState,
        opening: nextOpening
      });
      if(typeof window.commitBurnerPending === "function"){
        window.commitBurnerPending();
      }
    }else{
      if(window.data && window.data[wall] && window.data[wall][ri]){
        window.data[wall][ri][ci] = nextState;
      }
      if(typeof window.setBurnerOpeningValue === "function"){
        window.setBurnerOpeningValue(wall, ri, ci, nextOpening, nextState);
      }
      if(typeof window.saveData === "function") window.saveData();
      if(typeof window.saveBurnerOpeningData === "function") window.saveBurnerOpeningData();
    }
    if(typeof window.markCurrentAutoSyncDigest === "function"){
      try{ window.markCurrentAutoSyncDigest(); }catch(e){}
    }
    ensureAlarmDataFresh(true);
  }

  function addCleaningEventNative(wall, ri, ci, dateValue){
    var cleanDate = String(dateValue || "").trim();
    if(!cleanDate) return false;
    var key = getCleaningKey(ri, ci);
    if(typeof window.getBurnerDatesForSelection === "function" && typeof window.persistCleaningDatesForBurner === "function"){
      var dates = window.getBurnerDatesForSelection(wall, key).slice();
      dates.push(cleanDate);
      window.persistCleaningDatesForBurner(wall, key, dates);
    }else{
      var log = typeof window.loadCleaningLog === "function" ? (window.loadCleaningLog() || {}) : {};
      if(!log[wall]) log[wall] = {};
      log[wall][key] = cleanDate;
      if(typeof window.saveCleaningLog === "function") window.saveCleaningLog(log);
    }
    if(typeof window.markCurrentAutoSyncDigest === "function"){
      try{ window.markCurrentAutoSyncDigest(); }catch(e){}
    }
    ensureAlarmDataFresh(true);
    return true;
  }

  function saveTempEntryNative(entryDraft, editIndex){
    var rows = Array.isArray(window.tempDataEntries)
      ? window.tempDataEntries
      : (typeof window.getAllTempEntries === "function" ? window.getAllTempEntries().slice() : []);
    window.tempDataEntries = rows;

    var entry = {
      dt: String(entryDraft.dt || ""),
      shift: String(entryDraft.shift || ""),
      burnerSnapshot: typeof window.captureCurrentBurnerSnapshot === "function"
        ? window.captureCurrentBurnerSnapshot()
        : null,
      peepHoles: createEmptyPeepHoles()
    };

    if(typeof window.captureCurrentBurnerOpeningSnapshot === "function"){
      entry.openingSnapshot = window.captureCurrentBurnerOpeningSnapshot(entry.burnerSnapshot);
    }

    getProcessBindings().forEach(function(binding){
      entry[binding.key] = String(entryDraft.processValues[binding.key] || "").trim();
    });

    TST_ROW_KEYS.forEach(function(rowKey){
      for(var i = 0; i < 15; i++){
        entry.peepHoles[rowKey][i] = String(entryDraft.peepHoles[rowKey][i] || "").trim();
      }
    });

    if(editIndex >= 0 && editIndex < rows.length){
      rows[editIndex] = entry;
    }else{
      rows.unshift(entry);
    }

    try{
      localStorage.setItem("tempDataEntries", JSON.stringify(rows));
    }catch(e){}
    if(typeof window.ensureTempEntriesHaveSnapshots === "function"){
      try{ window.ensureTempEntriesHaveSnapshots(); }catch(e){}
    }
    if(typeof window.markCurrentAutoSyncDigest === "function"){
      try{ window.markCurrentAutoSyncDigest(); }catch(e){}
    }
    return entry;
  }

  function deleteTempEntryNative(index){
    var rows = Array.isArray(window.tempDataEntries)
      ? window.tempDataEntries
      : (typeof window.getAllTempEntries === "function" ? window.getAllTempEntries().slice() : []);
    if(!(index >= 0 && index < rows.length)) return false;
    rows.splice(index, 1);
    window.tempDataEntries = rows;
    try{
      localStorage.setItem("tempDataEntries", JSON.stringify(rows));
    }catch(e){}
    if(typeof window.markCurrentAutoSyncDigest === "function"){
      try{ window.markCurrentAutoSyncDigest(); }catch(e){}
    }
    return true;
  }

  function getCleaningLog(){
    try{
      if(typeof window.getMergedCleaningLog === "function"){
        return window.getMergedCleaningLog() || {};
      }
      if(typeof window.loadCleaningLog === "function"){
        return window.loadCleaningLog() || {};
      }
    }catch(e){}
    return {};
  }

  function getCleaningStats(){
    var log = getCleaningLog();
    var total = getWallNames().length * 6 * 15;
    var cleaned = 0;
    var recent7 = 0;
    Object.keys(log || {}).forEach(function(wall){
      var entries = log[wall] && typeof log[wall] === "object" ? log[wall] : {};
      Object.keys(entries).forEach(function(key){
        var dateValue = String(entries[key] || "").trim();
        if(!dateValue) return;
        cleaned += 1;
        var dt = parseDateSafe(dateValue);
        if(!dt) return;
        var diffDays = (Date.now() - dt.getTime()) / 86400000;
        if(diffDays <= 7) recent7 += 1;
      });
    });
    return {
      total: total,
      cleaned: cleaned,
      pending: Math.max(0, total - cleaned),
      recent7: recent7
    };
  }

  function getCleaningHistoryLog(){
    try{
      if(typeof window.loadCleaningHistory === "function"){
        return window.loadCleaningHistory() || {};
      }
    }catch(e){}
    return {};
  }

  function getCleaningMonthValue(){
    if(typeof window.getActiveCleaningMonthValue === "function"){
      try{ return window.getActiveCleaningMonthValue() || new Date().toISOString().slice(0, 7); }catch(e){}
    }
    return new Date().toISOString().slice(0, 7);
  }

  function formatShortDate(value){
    var dt = parseDateSafe(value);
    if(!dt) return "—";
    return dt.toLocaleDateString([], {
      day: "2-digit",
      month: "short"
    });
  }

  function formatMonthLabel(value){
    var raw = String(value || "").trim();
    var parts = raw.split("-");
    if(parts.length !== 2) return raw || "current month";
    var year = parseInt(parts[0], 10);
    var monthIndex = parseInt(parts[1], 10) - 1;
    if(!(year > 0) || !(monthIndex >= 0 && monthIndex < 12)) return raw;
    return new Date(year, monthIndex, 1).toLocaleDateString([], {
      month: "short",
      year: "numeric"
    });
  }

  function getCleaningMonthCount(wall, ri, ci){
    var key = getCleaningKey(ri, ci);
    if(typeof window.countCleaningsInMonth === "function"){
      try{
        return Number(window.countCleaningsInMonth(wall, key, getCleaningMonthValue(), { includePending: true }) || 0);
      }catch(e){}
    }
    var dates = [];
    if(typeof window.getBurnerDatesForSelection === "function"){
      try{
        dates = window.getBurnerDatesForSelection(wall, key, { includePending: true }) || [];
      }catch(e){
        dates = [];
      }
    }
    return dates.filter(function(item){
      return String(item || "").slice(0, 7) === getCleaningMonthValue();
    }).length;
  }

  function getCleaningCellMeta(wall, ri, ci){
    var cleanDate = getCleaningDateForCell(wall, ri, ci);
    var parsed = parseDateSafe(cleanDate);
    var monthCount = getCleaningMonthCount(wall, ri, ci);
    var daysSince = parsed ? Math.max(0, Math.floor((Date.now() - parsed.getTime()) / 86400000)) : null;
    var tone = "recent";
    if(monthCount > 3){
      tone = "freq";
    }else if(!cleanDate){
      tone = "missing";
    }else if(daysSince != null && daysSince > 14){
      tone = "watch";
    }
    return {
      wall: wall,
      ri: ri,
      ci: ci,
      key: getCleaningKey(ri, ci),
      cleanDate: cleanDate,
      monthCount: monthCount,
      daysSince: daysSince,
      tone: tone,
      label: monthCount > 3 ? "!" : (cleanDate ? String(cleanDate).slice(8, 10) : "—")
    };
  }

  function summarizeCleaningWall(wall){
    var counts = {
      recent: 0,
      watch: 0,
      missing: 0,
      freq: 0
    };
    for(var ri = 0; ri < 6; ri++){
      for(var ci = 0; ci < 15; ci++){
        var meta = getCleaningCellMeta(wall, ri, ci);
        counts[meta.tone] += 1;
      }
    }
    return counts;
  }

  function getRecentCleaningEvents(limit){
    var seen = {};
    var list = [];
    var history = getCleaningHistoryLog();
    var current = getCleaningLog();

    function pushEvent(wall, key, dateValue){
      var cleanDate = String(dateValue || "").trim();
      if(!cleanDate) return;
      var dedupeKey = wall + "|" + key + "|" + cleanDate;
      if(seen[dedupeKey]) return;
      seen[dedupeKey] = true;
      var match = key.match(/^R(\d+)B(\d+)$/i);
      if(!match) return;
      var ri = Math.max(0, parseInt(match[1], 10) - 1);
      var ci = Math.max(0, parseInt(match[2], 10) - 1);
      list.push({
        wall: wall,
        ri: ri,
        ci: ci,
        key: key,
        cleanDate: cleanDate,
        monthCount: getCleaningMonthCount(wall, ri, ci),
        tone: getCleaningCellMeta(wall, ri, ci).tone
      });
    }

    Object.keys(history).forEach(function(wall){
      var wallHist = history[wall] && typeof history[wall] === "object" ? history[wall] : {};
      Object.keys(wallHist).forEach(function(key){
        var dates = Array.isArray(wallHist[key]) ? wallHist[key] : [];
        dates.forEach(function(dateValue){
          pushEvent(wall, key, dateValue);
        });
      });
    });

    Object.keys(current).forEach(function(wall){
      var wallLog = current[wall] && typeof current[wall] === "object" ? current[wall] : {};
      Object.keys(wallLog).forEach(function(key){
        pushEvent(wall, key, wallLog[key]);
      });
    });

    list.sort(function(a, b){
      var ta = parseDateSafe(a.cleanDate);
      var tb = parseDateSafe(b.cleanDate);
      return (tb ? tb.getTime() : 0) - (ta ? ta.getTime() : 0);
    });
    return typeof limit === "number" ? list.slice(0, limit) : list;
  }

  function getCleaningFrequencyAlerts(limit){
    if(typeof window.getFreqAlarms !== "function") return [];
    try{
      var rows = window.getFreqAlarms() || [];
      return typeof limit === "number" ? rows.slice(0, limit) : rows;
    }catch(e){
      return [];
    }
  }

  function getLastSyncCopy(){
    var lastSync = document.getElementById("lastSync");
    var syncHealth = document.getElementById("syncHealthText");
    return {
      lastSync: String(lastSync && lastSync.textContent || "—").trim(),
      syncStatus: String(syncHealth && syncHealth.textContent || "Live").trim()
    };
  }

  function getTempEntryByIndex(index){
    if(!Array.isArray(window.tempDataEntries)) return null;
    return (index >= 0 && index < window.tempDataEntries.length) ? window.tempDataEntries[index] : null;
  }

  function showMobileToast(message){
    if(!message) return;
    if(typeof window.showToast === "function"){
      window.showToast(message);
    }
  }

  function syncMobileChanges(successMessage){
    if(typeof window.exportToExcel !== "function"){
      if(successMessage) showMobileToast(successMessage);
      return Promise.resolve(true);
    }
    return Promise.resolve(window.exportToExcel({ silent: true })).then(function(result){
      if(!successMessage) return result;
      if(result === "queued"){
        showMobileToast(successMessage + " Sync queued.");
      }else if(result === true){
        showMobileToast(successMessage);
      }else{
        showMobileToast(successMessage + " Saved locally.");
      }
      return result;
    }).catch(function(err){
      console.warn("Mobile sync failed:", err);
      showMobileToast("Saved locally. Central sync will retry.");
      return false;
    });
  }

  function severityRank(severity){
    var sev = String(severity || "normal").toLowerCase();
    return sev === "critical" ? 3 : sev === "major" ? 2 : sev === "warning" ? 1 : 0;
  }

  function severityTone(severity){
    var sev = String(severity || "normal").toLowerCase();
    return sev === "critical" ? "critical" : sev === "major" ? "major" : sev === "warning" ? "warning" : "good";
  }

  function severityStatusText(severity){
    var sev = String(severity || "normal").toLowerCase();
    if(sev === "critical" || sev === "major") return "Alert";
    if(sev === "warning") return "Watch";
    return "No alert";
  }

  function maxSeverity(a, b){
    return severityRank(a) >= severityRank(b) ? String(a || "normal").toLowerCase() : String(b || "normal").toLowerCase();
  }

  function coldWallSeverity(counts){
    var total = counts.B + counts.N + counts.O + counts.C;
    var ratio = total ? counts.C / total : 0;
    return ratio >= 0.5 ? "critical" : ratio >= 0.35 ? "major" : ratio >= 0.18 ? "warning" : "normal";
  }

  function buildWallSummary(wall){
    var grid = getBurnerGrid();
    var rows = Array.isArray(grid[wall]) ? grid[wall] : [];
    var counts = { B:0, N:0, O:0, C:0 };
    rows.forEach(function(row){
      (Array.isArray(row) ? row : []).forEach(function(cell){
        counts[normalizeBurnerState(cell)] += 1;
      });
    });
    if(!(counts.B + counts.N + counts.O + counts.C) || typeof window.imbalanceSeverity !== "function" || typeof window.getImbalanceInfo !== "function"){
      return {
        wall: wall, counts: counts, severity: "warning",
        issueCopy: "Wall " + wall + " count assessment unavailable.",
        actionCopy: "Check wall data and refresh the console."
      };
    }
    var gap = Math.abs(counts.N - counts.O);
    var imbalance = window.imbalanceSeverity(gap);
    var cold = coldWallSeverity(counts);
    var severity = maxSeverity(imbalance, cold);
    var info = window.getImbalanceInfo(counts.N, counts.O, gap, imbalance, "Wall " + wall);
    var issueCopy = info.desc;
    var actionCopy = imbalance === "normal" ? "No count alarm." : info.action;
    if(cold !== "normal"){
      issueCopy += " Cold burners: " + counts.C + " (" + cold + ").";
      actionCopy = (imbalance === "normal" ? "" : actionCopy + " ") + "Review " + counts.C + " cold burners on Wall " + wall + ".";
    }
    return {
      wall: wall,
      counts: counts,
      severity: severity,
      issueCopy: issueCopy,
      actionCopy: actionCopy
    };
  }

  function buildChamberSummary(label, walls){
    var items = walls.map(buildWallSummary);
    var worst = items.slice().sort(function(a, b){
      return severityRank(b.severity) - severityRank(a.severity);
    })[0] || buildWallSummary(walls[0]);
    var activeCount = items.reduce(function(sum, item){
      return sum + item.counts.B + item.counts.N + item.counts.O;
    }, 0);
    var coldCount = items.reduce(function(sum, item){
      return sum + item.counts.C;
    }, 0);
    return {
      label: label,
      severity: worst.severity,
      status: severityStatusText(worst.severity),
      copy: worst.issueCopy,
      activeCount: activeCount,
      coldCount: coldCount
    };
  }

  function getActiveAlarms(){
    ensureAlarmDataFresh(false);
    return Array.isArray(window.alarmLog) ? window.alarmLog.filter(function(item){ return !item.acked; }) : [];
  }

  function getResolvedAlarms(){
    ensureAlarmDataFresh(false);
    return Array.isArray(window.alarmLog) ? window.alarmLog.filter(function(item){ return !!item.acked; }) : [];
  }

  function getAlarmTone(alarm){
    if(!alarm) return "warning";
    if(alarm.type === "freq") return "warning";
    return String(alarm.sev || "warning").toLowerCase();
  }

  function getAlarmTitle(alarm){
    if(typeof window.buildAlarmChipTitle === "function"){
      return window.buildAlarmChipTitle(alarm);
    }
    return String(alarm && (alarm.title || alarm.wall || "Alarm") || "Alarm");
  }

  function getAlarmSummary(alarm){
    if(typeof window.buildAlarmChipSummary === "function"){
      return window.buildAlarmChipSummary(alarm);
    }
    return String(alarm && (alarm.desc || alarm.action || "") || "");
  }

  function getAlarmStableKeyLocal(alarm){
    if(typeof window.getAlarmStableKey === "function"){
      return window.getAlarmStableKey(alarm);
    }
    return [
      alarm && alarm.type || "",
      alarm && alarm.wall || "",
      alarm && alarm.sev || "",
      alarm && alarm.desc || "",
      alarm && alarm.action || ""
    ].join("|");
  }

  function getLeadActiveAlarm(active){
    return (active || []).slice().sort(function(a, b){
      var sevDiff = severityRank(getAlarmTone(b)) - severityRank(getAlarmTone(a));
      if(sevDiff !== 0) return sevDiff;
      var ta = parseDateSafe(a && a.ts);
      var tb = parseDateSafe(b && b.ts);
      return (tb ? tb.getTime() : 0) - (ta ? ta.getTime() : 0);
    })[0] || null;
  }

  function buildMobileAlarmRibbonHtml(){
    var active = getActiveAlarms();
    if(!active.length) return "";
    var reasonKey = typeof window.currentAlarmReasonKey === "string" && window.currentAlarmReasonKey
      ? window.currentAlarmReasonKey
      : active.map(getAlarmStableKeyLocal).join("||");
    var silencedKey = typeof window.silencedAlarmReasonKey === "string" ? window.silencedAlarmReasonKey : "";
    if(reasonKey && reasonKey === silencedKey) return "";
    var lead = getLeadActiveAlarm(active);
    if(!lead) return "";
    var tone = severityTone(getAlarmTone(lead));
    var countCopy = active.length > 1 ? (active.length + " active alarms") : "1 active alarm";
    return ''
      + '<div class="m2-master-alarm tone-' + tone + '">'
      +   '<div class="m2-master-alarm-copy">'
      +     '<div class="m2-master-alarm-kicker">' + escapeHtml(countCopy) + '</div>'
      +     '<div class="m2-master-alarm-title">' + escapeHtml(getAlarmTitle(lead)) + '</div>'
      +     '<div class="m2-master-alarm-text">' + escapeHtml(getAlarmSummary(lead)) + '</div>'
      +   '</div>'
      +   '<div class="m2-master-alarm-actions">'
      +     '<button class="m2-master-alarm-btn is-ack" type="button" data-action="ack-banner-alarm">Acknowledge</button>'
      +   '</div>'
      + '</div>';
  }

  function computeHealthScore(){
    var score = 100;
    var activeAlarms = getActiveAlarms();
    var walls = getWallNames().map(buildWallSummary);
    activeAlarms.forEach(function(alarm){
      var tone = getAlarmTone(alarm);
      score -= tone === "critical" ? 14 : tone === "major" ? 9 : 5;
    });
    walls.forEach(function(item){
      score -= severityRank(item.severity) * 4;
    });
    var latestEntry = getLatestTempEntry();
    var latestEntryDate = latestEntry && latestEntry.dt ? parseDateSafe(latestEntry.dt) : null;
    if(!latestEntryDate){
      score -= 6;
    }else{
      var ageHours = (Date.now() - latestEntryDate.getTime()) / 3600000;
      if(ageHours > 12) score -= 4;
    }
    return clamp(Math.round(score), 26, 99);
  }

  function buildFocusItems(){
    var items = [];
    getActiveAlarms().slice(0, 3).forEach(function(alarm){
      items.push({
        tone: getAlarmTone(alarm),
        title: getAlarmTitle(alarm),
        copy: getAlarmSummary(alarm)
      });
    });
    if(items.length < 3){
      getWallNames()
        .map(buildWallSummary)
        .sort(function(a, b){ return severityRank(b.severity) - severityRank(a.severity); })
        .forEach(function(item){
          if(items.length >= 3 || item.severity === "normal") return;
          items.push({
            tone: item.severity,
            title: "Wall " + item.wall + " monitoring",
            copy: item.actionCopy
          });
        });
    }
    if(!items.length){
      items.push({
        tone: "good",
        title: "Burner alarms",
        copy: "No active burner alarms."
      });
    }
    return items.slice(0, 3);
  }

  function buildRecentActivityItems(){
    var latestEntry = getLatestTempEntry();
    var sync = getLastSyncCopy();
    var alarms = getActiveAlarms();
    var list = [];
    if(latestEntry){
      list.push({
        title: "Latest TST snapshot",
        copy: (latestEntry.shift || "Saved entry") + " · " + formatDateTime(latestEntry.dt)
      });
    }
    list.push({
      title: "Last sync",
      copy: sync.lastSync || "—"
    });
    list.push({
      title: "Open alarms",
      copy: alarms.length ? (alarms.length + " active alarms") : "No active burner alarms"
    });
    return list;
  }

  function buildWallIssueBanner(summary){
    if(!summary || summary.severity === "normal"){
      return buildBannerHtml("Selected wall", summary ? summary.issueCopy : "Wall data unavailable.");
    }
    return buildBannerHtml(
      "Wall " + summary.wall + " needs review",
      summary.issueCopy,
      summary.severity
    );
  }

  function buildBannerHtml(title, copy, tone){
    var className = tone === "good" || !tone ? "m2-banner m2-banner-good" : "m2-banner";
    return ''
      + '<div class="' + className + '">'
      +   '<div class="m2-banner-title">' + escapeHtml(title) + '</div>'
      +   '<div class="m2-banner-copy">' + escapeHtml(copy) + '</div>'
      + '</div>';
  }

  function buildHomePaneHtml(){
    var sync = getLastSyncCopy();
    var alarms = getActiveAlarms();
    var chamberAB = buildChamberSummary("AB Chamber", ["A", "B"]);
    var chamberCD = buildChamberSummary("CD Chamber", ["C", "D"]);
    var latestEntry = getLatestTempEntry();
    var filledPoints = latestEntry ? countFilledPeepValues(latestEntry) : 0;
    var focusItems = buildFocusItems();
    var recentActivity = buildRecentActivityItems();

    return ''
      + (alarms.length
        ? buildBannerHtml(alarms.length + " issue" + (alarms.length > 1 ? "s" : "") + " need review", "Highest severity alarm: " + getAlarmTitle(alarms[0]), getAlarmTone(alarms[0]))
        : buildBannerHtml("No active burner alarms", "Wall imbalance and cleaning frequency", "good"))
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Live summary</div>'
      +   '<div class="m2-card-copy">' + escapeHtml((sync.syncStatus || "Live") + " feed · Last sync " + (sync.lastSync || "—")) + '</div>'
      +   '<div class="m2-chip-row" style="margin-top:14px;">'
      +     buildChipHtml("Active alarms", alarms.length)
      +     buildChipHtml("Sync", sync.syncStatus || "Live")
      +     buildChipHtml("TST points", filledPoints || "—")
      +     buildChipHtml("Cleaned", getCleaningStats().cleaned)
      +   '</div>'
      + '</div></section>'
      + '<section class="m2-grid-2">'
      +   buildChamberCardHtml(chamberAB)
      +   buildChamberCardHtml(chamberCD)
      + '</section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Actions</div>'
      +   buildActionRowHtml([
            buildActionButtonHtml("Cleaning", { "data-nav-tab": "cleaning" }, "is-primary"),
            buildActionButtonHtml("Logs", { "data-nav-tab": "logs" }),
            buildActionButtonHtml("Alarms", { "data-nav-tab": "alarms" }),
            buildActionButtonHtml("New TST", { "data-action": "open-tst-new" })
          ])
      + '</div></section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Focus wall</div>'
      +   '<div class="m2-card-copy">Wall ' + escapeHtml(state.wall) + '</div>'
      + '</div></section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Focus Now</div>'
      +   '<div class="m2-focus-list" style="margin-top:14px;">'
      +     focusItems.map(function(item){
              return ''
                + '<div class="m2-focus-item tone-' + severityTone(item.tone) + '">'
                +   '<div class="m2-focus-title">' + escapeHtml(item.title) + '</div>'
                +   '<div class="m2-focus-copy">' + escapeHtml(item.copy) + '</div>'
                + '</div>';
            }).join("")
      +   '</div>'
      + '</div></section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Recent Activity</div>'
      +   '<div class="m2-list" style="margin-top:14px;">'
      +     recentActivity.map(function(item){
              return ''
                + '<div class="m2-list-item">'
                +   '<div class="m2-list-title">' + escapeHtml(item.title) + '</div>'
                +   '<div class="m2-list-meta">' + escapeHtml(item.copy) + '</div>'
                + '</div>';
            }).join("")
      +   '</div>'
      + '</div></section>';
  }

  function buildChamberCardHtml(chamber){
    return ''
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-chamber-name">' + escapeHtml(chamber.label) + '</div>'
      +   '<div class="m2-chamber-status m2-status-' + (chamber.severity === "normal" ? "good" : chamber.severity === "warning" ? "watch" : "alert") + '">'
      +     escapeHtml(chamber.status)
      +   '</div>'
      +   '<div class="m2-card-copy">' + escapeHtml(chamber.copy) + '</div>'
      + '</div></section>';
  }

  function buildChipHtml(label, value){
    return '<div class="m2-chip"><span>' + escapeHtml(label) + '</span><strong>' + escapeHtml(value) + '</strong></div>';
  }

  function buildWallsPaneHtml(){
    var summary = buildWallSummary(state.wall);
    var counts = summary.counts;
    return ''
      + buildWallIssueBanner(summary)
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Wall selector</div>'
      +   '<div class="m2-seg" style="margin-top:14px;">'
      +     getWallNames().map(function(wall){
              return '<button class="m2-seg-btn' + (state.wall === wall ? ' is-active' : '') + '" type="button" data-wall="' + escapeHtml(wall) + '">' + escapeHtml(wall) + '</button>';
            }).join("")
      +   '</div>'
      +   '<div class="m2-wall-kpis">'
      +     buildMiniStatHtml("Severity", severityStatusText(summary.severity))
      +     buildMiniStatHtml("Active burners", counts.B + counts.N + counts.O)
      +     buildMiniStatHtml("Cold", counts.C)
      +     buildMiniStatHtml("Primary state", getDominantStateLabel(counts))
      +   '</div>'
      + '</div></section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Wall ' + escapeHtml(state.wall) + ' burner view</div>'
      +   buildWallMatrixHtml(state.wall)
      +   '<div class="m2-chip-row" style="margin-top:14px;">'
      +     buildChipHtml("Both", counts.B)
      +     buildChipHtml("NG/naphtha", counts.N)
      +     buildChipHtml("Off gas", counts.O)
      +     buildChipHtml("Cold", counts.C)
      +   '</div>'
      + '</div></section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Wall status</div>'
      +   '<div class="m2-card-copy">' + escapeHtml(summary.actionCopy) + '</div>'
      + '</div></section>';
  }

  function buildMiniStatHtml(label, value){
    return ''
      + '<div class="m2-mini-stat">'
      +   '<div class="m2-stat-label">' + escapeHtml(label) + '</div>'
      +   '<div class="m2-mini-value">' + escapeHtml(value) + '</div>'
      + '</div>';
  }

  function getDominantStateLabel(counts){
    var order = [
      { key:"B", label:"Both" },
      { key:"N", label:"NG/naphtha" },
      { key:"O", label:"Off gas" },
      { key:"C", label:"Cold" }
    ];
    order.sort(function(a, b){
      return (counts[b.key] || 0) - (counts[a.key] || 0);
    });
    return order[0] ? order[0].label : "—";
  }

  function buildWallMatrixHtml(wall){
    var grid = getBurnerGrid();
    var rows = Array.isArray(grid[wall]) ? grid[wall] : [];
    var selected = state.selectedCellKey || "";
    var html = ''
      + '<div class="m2-matrix-shell"><div class="m2-matrix-scroll"><div class="m2-matrix">'
      +   '<div class="m2-matrix-top"><div class="m2-axis">R/B</div>';
    for(var col = 1; col <= 15; col++){
      html += '<div class="m2-axis">' + col + '</div>';
    }
    html += '</div>';
    for(var ri = rows.length - 1; ri >= 0; ri--){
      html += '<div class="m2-matrix-row"><div class="m2-axis-row">R' + (ri + 1) + '</div>';
      for(var ci = 0; ci < 15; ci++){
        var stateCode = normalizeBurnerState(rows[ri] && rows[ri][ci]);
        var cellKey = wall + ":" + ri + ":" + ci;
        html += '<button'
          + ' type="button"'
          + ' class="m2-cell state-' + stateCode.toLowerCase() + (selected === cellKey ? ' is-selected' : '') + '"'
          + ' data-cell-wall="' + escapeHtml(wall) + '"'
          + ' data-cell-ri="' + ri + '"'
          + ' data-cell-ci="' + ci + '"'
          + ' aria-label="Wall ' + escapeHtml(wall) + ' row ' + (ri + 1) + ' burner ' + (ci + 1) + '">'
          + '</button>';
      }
      html += '</div>';
    }
    html += '</div></div></div>';
    return html;
  }

  function buildCleaningMatrixHtml(wall){
    var selected = state.selectedCellKey || "";
    var html = ''
      + '<div class="m2-matrix-shell m2-cleaning-shell"><div class="m2-matrix-scroll"><div class="m2-matrix m2-cleaning-matrix">'
      +   '<div class="m2-matrix-top"><div class="m2-axis">R/B</div>';
    for(var col = 1; col <= 15; col++){
      html += '<div class="m2-axis">' + col + '</div>';
    }
    html += '</div>';
    for(var ri = 5; ri >= 0; ri--){
      html += '<div class="m2-matrix-row"><div class="m2-axis-row">R' + (ri + 1) + '</div>';
      for(var ci = 0; ci < 15; ci++){
        var meta = getCleaningCellMeta(wall, ri, ci);
        var cellKey = wall + ":" + ri + ":" + ci;
        var aria = "Wall " + wall + " row " + (ri + 1) + " burner " + (ci + 1)
          + (meta.cleanDate ? (", last cleaned " + meta.cleanDate) : ", cleaning not logged");
        html += '<button'
          + ' type="button"'
          + ' class="m2-cleaning-cell tone-' + meta.tone + (selected === cellKey ? ' is-selected' : '') + '"'
          + ' data-cell-wall="' + escapeHtml(wall) + '"'
          + ' data-cell-ri="' + ri + '"'
          + ' data-cell-ci="' + ci + '"'
          + ' aria-label="' + escapeHtml(aria) + '">'
          + escapeHtml(meta.label)
          + '</button>';
      }
      html += '</div>';
    }
    html += '</div></div></div>';
    return html;
  }

  function buildCleaningEventItemHtml(item){
    var title = "Wall " + item.wall + " · R" + (item.ri + 1) + " · B" + (item.ci + 1);
    var copy = formatShortDate(item.cleanDate) + " · " + item.monthCount + " this month";
    return ''
      + '<div class="m2-list-item">'
      +   '<div class="m2-list-title">' + escapeHtml(title) + '</div>'
      +   '<div class="m2-list-meta">' + escapeHtml(copy) + '</div>'
      +   buildActionRowHtml([
            buildActionButtonHtml("Open", {
              "data-cell-wall": item.wall,
              "data-cell-ri": item.ri,
              "data-cell-ci": item.ci
            })
          ])
      + '</div>';
  }

  function buildCleaningPaneHtml(){
    var cleaning = getCleaningStats();
    var wallCounts = summarizeCleaningWall(state.wall);
    var recent = getRecentCleaningEvents(6);
    var freqAlerts = getCleaningFrequencyAlerts(5);
    var bannerTone = wallCounts.freq ? "critical" : wallCounts.missing ? "major" : wallCounts.watch ? "warning" : "good";
    var bannerCopy = wallCounts.freq
      ? (wallCounts.freq + " burners on Wall " + state.wall + " crossed monthly cleaning frequency.")
      : wallCounts.missing
        ? (wallCounts.missing + " burners on Wall " + state.wall + " have no cleaning date logged.")
        : ("Wall " + state.wall + " cleaning log is current.");

    return ''
      + buildBannerHtml("Cleaning overview", bannerCopy, bannerTone)
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Cleaning KPIs</div>'
      +   '<div class="m2-chip-row" style="margin-top:14px;">'
      +     buildChipHtml("Logged", cleaning.cleaned)
      +     buildChipHtml("Pending", cleaning.pending)
      +     buildChipHtml("Recent 7d", cleaning.recent7)
      +     buildChipHtml("Freq alerts", freqAlerts.length)
      +   '</div>'
      + '</div></section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Wall selector</div>'
      +   '<div class="m2-seg" style="margin-top:14px;">'
      +     getWallNames().map(function(wall){
              return '<button class="m2-seg-btn' + (state.wall === wall ? ' is-active' : '') + '" type="button" data-wall="' + escapeHtml(wall) + '">' + escapeHtml(wall) + '</button>';
            }).join("")
      +   '</div>'
      +   '<div class="m2-wall-kpis">'
      +     buildMiniStatHtml("Recent", wallCounts.recent)
      +     buildMiniStatHtml("Watch", wallCounts.watch)
      +     buildMiniStatHtml("Missing", wallCounts.missing)
      +     buildMiniStatHtml("Freq", wallCounts.freq)
      +   '</div>'
      + '</div></section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Wall ' + escapeHtml(state.wall) + ' cleaning map</div>'
      +   '<div class="m2-card-copy">Last cleaning · — missing · ! monthly alert</div>'
      +   buildCleaningMatrixHtml(state.wall)
      +   '<div class="m2-chip-row" style="margin-top:14px;">'
      +     buildChipHtml("Recent", wallCounts.recent)
      +     buildChipHtml("Watch", wallCounts.watch)
      +     buildChipHtml("Missing", wallCounts.missing)
      +     buildChipHtml("Freq", wallCounts.freq)
      +   '</div>'
      + '</div></section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Recent cleaning activity</div>'
      +   '<div class="m2-list" style="margin-top:14px;">'
      +     (recent.length ? recent.map(buildCleaningEventItemHtml).join("") : '<div class="m2-empty">No cleaning history recorded yet.</div>')
      +   '</div>'
      + '</div></section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Frequency watch</div>'
      +   '<div class="m2-list" style="margin-top:14px;">'
      +     (freqAlerts.length
              ? freqAlerts.map(function(item){
                  return buildListItemHtml(
                    "Wall " + item.wall + " · R" + item.row + " · B" + item.burner,
                    item.count + " cleanings in " + formatMonthLabel(item.monthStr)
                  );
                }).join("")
              : '<div class="m2-empty">No monthly cleaning frequency alerts.</div>')
      +   '</div>'
      + '</div></section>';
  }

  function buildTrendsPaneHtml(){
    var dashState = window.__reformerDashState || null;
    var current = dashState && dashState.data ? dashState.data : {};
    var historyPoints = dashState && Array.isArray(dashState.historyPoints) ? dashState.historyPoints.slice() : [];
    var currentMetric = TREND_METRICS[state.trendMetric] || TREND_METRICS.hguLoad;
    var trendBannerCopy = historyPoints.length
      ? (historyPoints.length + " samples loaded · " + (dashState && dashState.lastFetchAt ? formatTimeAgo(dashState.lastFetchAt) : "live"))
      : "Trend history unavailable";
    return ''
      + buildBannerHtml("Performance trends", trendBannerCopy, historyPoints.length ? "good" : "warning")
      + '<section class="m2-grid-2">'
      +   buildMetricCardHtml("HGU Load", formatNumber(current.hguLoad, 1), "%")
      +   buildMetricCardHtml("Avg COT", formatAvgCot(current), "degC")
      +   buildMetricCardHtml("Excess O2", formatNumber(current.excessO2, 2), "%Vol")
      +   buildMetricCardHtml("Methane Slip", formatNumber(current.methaneSlip, 2), "%Vol")
      + '</section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Primary trend chart</div>'
      +   '<div class="m2-chart-switch">'
      +     Object.keys(TREND_METRICS).map(function(key){
              var item = TREND_METRICS[key];
              return '<button class="m2-chip' + (state.trendMetric === key ? ' is-active' : '') + '" type="button" data-trend-metric="' + escapeHtml(key) + '">' + escapeHtml(item.label) + '</button>';
            }).join("")
      +   '</div>'
      +   (historyPoints.length
          ? buildTrendChartHtml(historyPoints, currentMetric)
          : '<div class="m2-chart-card"><div class="m2-empty">No trend history available.</div></div>')
      + '</div></section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Trend data</div>'
      +   '<div class="m2-list" style="margin-top:14px;">'
      +     buildListItemHtml(currentMetric.label + " latest", getMetricLatestCopy(historyPoints, currentMetric))
      +     buildListItemHtml("History window", historyPoints.length ? (historyPoints.length + " samples") : "Waiting for live history")
      +     buildListItemHtml("Last refresh", dashState && dashState.lastFetchAt ? formatDateTime(dashState.lastFetchAt) : "Not loaded")
      +   '</div>'
      + '</div></section>';
  }

  function buildMetricCardHtml(label, value, unit){
    return ''
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-stat-label">' + escapeHtml(label) + '</div>'
      +   '<div class="m2-stat-value">' + escapeHtml(value) + '</div>'
      +   '<div class="m2-card-copy">' + escapeHtml(unit) + '</div>'
      + '</div></section>';
  }

  function buildActionButtonHtml(label, attrs, tone){
    var attrText = "";
    Object.keys(attrs || {}).forEach(function(key){
      attrText += " " + key + '="' + escapeHtml(attrs[key]) + '"';
    });
    return '<button class="m2-inline-btn' + (tone ? (' ' + tone) : '') + '" type="button"' + attrText + '>' + escapeHtml(label) + '</button>';
  }

  function buildActionRowHtml(buttons){
    return buttons && buttons.length ? ('<div class="m2-list-actions">' + buttons.join("") + '</div>') : "";
  }

  function buildShiftOptionsHtml(selected){
    var options = ["Morning", "Evening", "Night"];
    return options.map(function(label){
      return '<option value="' + escapeHtml(label) + '"' + (selected === label ? ' selected' : '') + '>' + escapeHtml(label) + '</option>';
    }).join("");
  }

  function buildBurnerStateOptionsHtml(selected){
    var options = [
      { value: "B", label: "Both" },
      { value: "N", label: "NG/naphtha only" },
      { value: "O", label: "Off gas" },
      { value: "C", label: "Cold" }
    ];
    return options.map(function(item){
      return '<option value="' + item.value + '"' + (selected === item.value ? ' selected' : '') + '>' + escapeHtml(item.label) + '</option>';
    }).join("");
  }

  function buildTstRecordListItemHtml(record){
    var entry = record && record.entry ? record.entry : null;
    var index = record ? record.originalIndex : -1;
    if(!entry) return "";
    return ''
      + '<div class="m2-list-item">'
      +   '<div class="m2-list-title">' + escapeHtml((entry.shift || "Saved entry") + " · " + formatDateTime(entry.dt)) + '</div>'
      +   '<div class="m2-list-meta">Filled peep values: ' + escapeHtml(countFilledPeepValues(entry)) + '</div>'
      +   buildActionRowHtml([
            buildActionButtonHtml("View", { "data-entry-view": index }),
            buildActionButtonHtml("Edit", { "data-entry-edit": index })
          ])
      + '</div>';
  }

  function buildTstProcessFieldsHtml(draft){
    return getProcessBindings().map(function(binding){
      var value = draft.processValues[binding.key] || "";
      var label = binding.exportLabel || binding.label || binding.key;
      return ''
        + '<label class="m2-field">'
        +   '<span class="m2-field-label">' + escapeHtml(label) + '</span>'
        +   '<input class="m2-input" type="text" inputmode="decimal" data-tst-field-key="' + escapeHtml(binding.key) + '" value="' + escapeHtml(value) + '">'
        + '</label>';
    }).join("");
  }

  function buildTstPeepRowsHtml(draft){
    return TST_ROW_KEYS.map(function(rowKey){
      var values = draft.peepHoles[rowKey] || [];
      return ''
        + '<div class="m2-peep-row">'
        +   '<div class="m2-peep-label">' + escapeHtml(TST_ROW_LABELS[rowKey] || rowKey) + '</div>'
        +   '<div class="m2-peep-values">'
        +     Array.from({ length: 15 }, function(_, index){
              return '<input class="m2-peep-input" type="text" inputmode="decimal" data-tst-peep-row="' + escapeHtml(rowKey) + '" data-tst-peep-index="' + index + '" value="' + escapeHtml(values[index] || "") + '" placeholder="' + (index + 1) + '">';
            }).join("")
        +   '</div>'
        + '</div>';
    }).join("");
  }

  function buildTstReadonlyRowsHtml(entry){
    return TST_ROW_KEYS.map(function(rowKey){
      var values = entry && entry.peepHoles && Array.isArray(entry.peepHoles[rowKey]) ? entry.peepHoles[rowKey] : [];
      return ''
        + '<div class="m2-peep-readonly">'
        +   '<div class="m2-peep-label">' + escapeHtml(TST_ROW_LABELS[rowKey] || rowKey) + '</div>'
        +   '<div class="m2-row-values">'
        +     Array.from({ length: 15 }, function(_, index){
              var raw = values[index];
              return '<span class="m2-row-value">' + escapeHtml(raw == null || raw === "" ? "—" : raw) + '</span>';
            }).join("")
        +   '</div>'
        + '</div>';
    }).join("");
  }

  function formatAvgCot(current){
    var values = [toNumber(current.abCot), toNumber(current.cdCot)].filter(isFiniteNumber);
    if(!values.length) return "—";
    var avg = values.reduce(function(sum, item){ return sum + item; }, 0) / values.length;
    return formatNumber(avg, 1);
  }

  function getMetricLatestCopy(points, metric){
    if(!points.length) return "Waiting for live history";
    var latest = metric.accessor(points[points.length - 1]);
    return escapeHtml(metric.label + " " + formatNumber(latest, metric.unit === "degC" ? 1 : 2) + " " + metric.unit);
  }

  function buildTrendChartHtml(points, metric){
    var values = points.map(metric.accessor).filter(isFiniteNumber);
    if(!values.length){
      return '<div class="m2-chart-card"><div class="m2-empty">No valid ' + escapeHtml(metric.label) + ' points yet.</div></div>';
    }
    var min = Math.min.apply(null, values);
    var max = Math.max.apply(null, values);
    if(min === max){
      min -= 1;
      max += 1;
    }
    var width = 320;
    var height = 176;
    var paddingX = 18;
    var paddingY = 20;
    var usableWidth = width - (paddingX * 2);
    var usableHeight = height - (paddingY * 2);
    var path = "";
    var lastPoint = null;
    points.forEach(function(point, index){
      var val = metric.accessor(point);
      if(!isFiniteNumber(val)) return;
      var x = paddingX + (usableWidth * (points.length <= 1 ? 0 : index / (points.length - 1)));
      var y = paddingY + usableHeight - (((val - min) / (max - min)) * usableHeight);
      path += (path ? " L " : "M ") + x.toFixed(1) + " " + y.toFixed(1);
      lastPoint = { x: x, y: y, value: val };
    });
    return ''
      + '<div class="m2-chart-card">'
      +   '<div class="m2-chip-row">'
      +     buildChipHtml("Min", formatNumber(min, metric.unit === "degC" ? 1 : 2))
      +     buildChipHtml("Max", formatNumber(max, metric.unit === "degC" ? 1 : 2))
      +     buildChipHtml("Latest", formatNumber(lastPoint ? lastPoint.value : null, metric.unit === "degC" ? 1 : 2))
      +   '</div>'
      +   '<div class="m2-chart-frame">'
      +     '<svg class="m2-chart-svg" viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none" aria-hidden="true">'
      +       '<line class="m2-chart-axis" x1="' + paddingX + '" y1="' + (paddingY + usableHeight) + '" x2="' + (paddingX + usableWidth) + '" y2="' + (paddingY + usableHeight) + '"></line>'
      +       '<line class="m2-chart-axis" x1="' + paddingX + '" y1="' + paddingY + '" x2="' + paddingX + '" y2="' + (paddingY + usableHeight) + '"></line>'
      +       '<path class="m2-chart-path" d="' + path + '" style="stroke:' + escapeHtml(metric.color) + ';"></path>'
      +       (lastPoint ? '<circle class="m2-chart-dot" cx="' + lastPoint.x.toFixed(1) + '" cy="' + lastPoint.y.toFixed(1) + '" r="5" fill="' + escapeHtml(metric.color) + '"></circle>' : '')
      +     '</svg>'
      +   '</div>'
      + '</div>';
  }

  function buildLogsPaneHtml(){
    var records = getTempEntryRecords();
    var latestRecord = records[0] || null;
    var latestEntry = latestRecord ? latestRecord.entry : null;
    var cleaning = getCleaningStats();
    var entries = records.slice(0, 4);
    return ''
      + buildBannerHtml("Latest process snapshot", latestEntry ? ((latestEntry.shift || "Saved entry") + " · " + formatDateTime(latestEntry.dt)) : "No saved TST entries yet.", latestEntry ? "good" : "warning")
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-eyebrow">Latest snapshot</div>'
      +   '<div class="m2-hero-row" style="margin-top:8px;">'
      +     '<div>'
      +       '<div class="m2-chamber-status">' + escapeHtml(latestEntry ? (latestEntry.shift || "Latest") : "No TST") + '</div>'
      +       '<div class="m2-card-copy">' + escapeHtml(latestEntry ? formatDateTime(latestEntry.dt) : "No saved TST entry.") + '</div>'
      +     '</div>'
      +     '<div class="m2-live-stack">'
      +       '<div class="m2-live-pill">' + escapeHtml(latestEntry ? (countFilledPeepValues(latestEntry) + " points") : "Pending") + '</div>'
      +     '</div>'
      +   '</div>'
      +   buildActionRowHtml(latestRecord
            ? [
                buildActionButtonHtml("View latest", { "data-entry-view": latestRecord.originalIndex }),
                buildActionButtonHtml("Edit latest", { "data-entry-edit": latestRecord.originalIndex }),
                buildActionButtonHtml("New TST", { "data-action": "open-tst-new" }, "is-primary")
              ]
            : [
                buildActionButtonHtml("New TST", { "data-action": "open-tst-new" }, "is-primary"),
                buildActionButtonHtml("Download format", { "data-action": "download-tst-format" })
              ])
      + '</div></section>'
      + '<section class="m2-grid-2">'
      +   buildMetricCardHtml("Cleaned", String(cleaning.cleaned), "logged burners")
      +   buildMetricCardHtml("Pending", String(cleaning.pending), "not logged")
      +   buildMetricCardHtml("Recent 7d", String(cleaning.recent7), "cleaning updates")
      +   buildMetricCardHtml("History", String(records.length), "saved snapshots")
      + '</section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Recent records</div>'
      +   '<div class="m2-list" style="margin-top:14px;">'
      +     (entries.length
              ? entries.map(buildTstRecordListItemHtml).join("")
              : '<div class="m2-empty">No saved TST entries yet.</div>')
      +   '</div>'
      + '</div></section>';
  }

  function buildListItemHtml(title, copy){
    return ''
      + '<div class="m2-list-item">'
      +   '<div class="m2-list-title">' + escapeHtml(title) + '</div>'
      +   '<div class="m2-list-meta">' + escapeHtml(copy) + '</div>'
      + '</div>';
  }

  function buildAlarmsPaneHtml(){
    var active = getActiveAlarms();
    var resolved = getResolvedAlarms().slice(0, 3);
    var counts = {
      critical: active.filter(function(item){ return getAlarmTone(item) === "critical"; }).length,
      major: active.filter(function(item){ return getAlarmTone(item) === "major"; }).length,
      warning: active.filter(function(item){ return getAlarmTone(item) === "warning"; }).length,
      all: active.length
    };
    var filtered = active.filter(function(item){
      if(state.alarmFilter === "all") return true;
      return getAlarmTone(item) === state.alarmFilter;
    });

    return ''
      + buildBannerHtml(
          active.length ? "Alarm feed" : "No active burner alarms",
          active.length ? (counts.critical + " critical · " + counts.major + " major · " + counts.warning + " warning") : "Wall imbalance and cleaning frequency",
          active.length ? getAlarmTone(active[0]) : "good"
        )
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Severity filters</div>'
      +   '<div class="m2-chip-row" style="margin-top:14px;">'
      +     buildAlarmFilterChip("critical", "CRIT " + counts.critical)
      +     buildAlarmFilterChip("major", "MAJ " + counts.major)
      +     buildAlarmFilterChip("warning", "WARN " + counts.warning)
      +     buildAlarmFilterChip("all", "ALL " + counts.all)
      +   '</div>'
      + '</div></section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;">'
      +     '<div class="m2-card-title">Live alarm feed</div>'
      +     (active.length ? '<button class="m2-chip" type="button" data-action="ack-all">Acknowledge all</button>' : '')
      +   '</div>'
      +   '<div class="m2-list" style="margin-top:14px;">'
      +     (filtered.length ? filtered.map(buildAlarmCardHtml).join("") : '<div class="m2-empty">No alarms in this filter right now.</div>')
      +   '</div>'
      + '</div></section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Recent resolved</div>'
      +   '<div class="m2-list" style="margin-top:14px;">'
      +     (resolved.length ? resolved.map(function(item){
              return buildListItemHtml(getAlarmTitle(item), formatDateTime(item.ts));
            }).join("") : '<div class="m2-empty">Resolved alarms will appear here after acknowledgement.</div>')
      +   '</div>'
      + '</div></section>';
  }

  function buildAlarmFilterChip(filter, label){
    return '<button class="m2-chip' + (state.alarmFilter === filter ? ' is-active' : '') + '" type="button" data-alarm-filter="' + escapeHtml(filter) + '">' + escapeHtml(label) + '</button>';
  }

  function buildAlarmCardHtml(alarm){
    var tone = severityTone(getAlarmTone(alarm));
    return ''
      + '<div class="m2-alarm-card tone-' + tone + '">'
      +   '<div class="m2-alarm-title">' + escapeHtml(getAlarmTitle(alarm)) + '</div>'
      +   '<div class="m2-alarm-copy">' + escapeHtml(alarm.type === "imbalance" ? alarm.desc + " " + alarm.action : getAlarmSummary(alarm)) + '</div>'
      +   '<div class="m2-alarm-meta">'
      +     '<div class="m2-alarm-time">' + escapeHtml(formatDateTime(alarm.ts)) + '</div>'
      +     '<button class="m2-ack-btn" type="button" data-ack-id="' + escapeHtml(alarm.id) + '">Acknowledge</button>'
      +   '</div>'
      + '</div>';
  }

  function buildTstReadonlyFieldsHtml(entry){
    return getProcessBindings().map(function(binding){
      var raw = typeof window.getTdProcessEntryValue === "function"
        ? window.getTdProcessEntryValue(entry, binding.key)
        : (entry ? entry[binding.key] : "");
      var formatted = typeof window.formatTdProcessFieldValue === "function"
        ? window.formatTdProcessFieldValue(binding, raw)
        : String(raw == null ? "" : raw);
      return ''
        + '<div class="m2-field is-static">'
        +   '<span class="m2-field-label">' + escapeHtml(binding.exportLabel || binding.label || binding.key) + '</span>'
        +   '<div class="m2-field-static-value">' + escapeHtml(formatted || "—") + '</div>'
        + '</div>';
    }).join("");
  }

  function buildCellEditorSheetHtml(payload){
    if(!payload) return "";
    var wall = payload.wall;
    var ri = payload.ri;
    var ci = payload.ci;
    var grid = getBurnerGrid();
    var rows = Array.isArray(grid[wall]) ? grid[wall] : [];
    var stateCode = normalizeBurnerState(rows[ri] && rows[ri][ci]);
    var opening = getOpeningValue(wall, ri, ci, stateCode);
    var cleanDate = getCleaningDateForCell(wall, ri, ci);
    var latestEntry = getLatestTempEntry();
    var displayCleanDate = cleanDate || "Not logged";
    var openingDisabled = stateCode === "C" ? ' disabled' : "";
    return ''
      + '<div class="m2-sheet is-open">'
      +   '<div class="m2-sheet-backdrop" data-action="sheet-close"></div>'
      +   '<div class="m2-sheet-panel">'
      +     '<div class="m2-sheet-handle"></div>'
      +     '<div class="m2-sheet-title">Wall ' + escapeHtml(wall) + ' · Row ' + (ri + 1) + ' · Burner ' + (ci + 1) + '</div>'
      +     '<div class="m2-inline-grid">'
      +       '<div class="m2-inline-block"><div class="m2-stat-label">Current state</div><div class="m2-mini-value">' + escapeHtml(getStateLabel(stateCode)) + '</div></div>'
      +       '<div class="m2-inline-block"><div class="m2-stat-label">Opening</div><div class="m2-mini-value" data-cell-opening-preview>' + escapeHtml(opening + "%") + '</div></div>'
      +       '<div class="m2-inline-block"><div class="m2-stat-label">Last cleaned</div><div class="m2-mini-value">' + escapeHtml(displayCleanDate) + '</div></div>'
      +       '<div class="m2-inline-block"><div class="m2-stat-label">Latest TST</div><div class="m2-mini-value">' + escapeHtml(latestEntry ? formatTimeAgo(latestEntry.dt) : "No TST") + '</div></div>'
      +     '</div>'
      +     '<div class="m2-form-grid m2-form-grid-tight">'
      +       '<label class="m2-field">'
      +         '<span class="m2-field-label">Burner state</span>'
      +         '<select class="m2-select" data-cell-state>'
      +           buildBurnerStateOptionsHtml(stateCode)
      +         '</select>'
      +       '</label>'
      +       '<label class="m2-field">'
      +         '<span class="m2-field-label">Opening</span>'
      +         '<div class="m2-range-row">'
      +           '<input class="m2-range" type="range" min="0" max="100" step="5" data-cell-opening value="' + escapeHtml(opening) + '"' + openingDisabled + '>'
      +           '<strong class="m2-range-value" data-cell-opening-label>' + escapeHtml(opening + "%") + '</strong>'
      +         '</div>'
      +       '</label>'
      +       '<label class="m2-field m2-field-wide">'
      +         '<span class="m2-field-label">Log cleaning date</span>'
      +         '<input class="m2-input" type="date" data-cell-cleaning-date value="' + escapeHtml(cleanDate || "") + '">'
      +       '</label>'
      +     '</div>'
      +     '<div class="m2-sheet-actions">'
      +       '<button class="m2-tool-btn" type="button" data-action="save-cell">Save burner update</button>'
      +       '<button class="m2-tool-btn" type="button" data-action="log-cleaning">Add cleaning log</button>'
      +     '</div>'
      +   '</div>'
      + '</div>';
  }

  function buildTstFormSheetHtml(payload){
    var editIndex = payload && typeof payload.editIndex === "number" ? payload.editIndex : -1;
    var entry = editIndex >= 0 ? getTempEntryByIndex(editIndex) : null;
    var draft = buildTstDraft(entry);
    return ''
      + '<div class="m2-sheet is-open">'
      +   '<div class="m2-sheet-backdrop" data-action="sheet-close"></div>'
      +   '<div class="m2-sheet-panel">'
      +     '<div class="m2-sheet-handle"></div>'
      +     '<div class="m2-sheet-title">' + escapeHtml(editIndex >= 0 ? "Edit TST entry" : "New TST entry") + '</div>'
      +     '<div class="m2-form-grid">'
      +       '<label class="m2-field">'
      +         '<span class="m2-field-label">Date & time</span>'
      +         '<input class="m2-input" type="datetime-local" data-tst-dt value="' + escapeHtml(draft.dt) + '">'
      +       '</label>'
      +       '<label class="m2-field">'
      +         '<span class="m2-field-label">Shift</span>'
      +         '<select class="m2-select" data-tst-shift>'
      +           '<option value="">Select shift</option>'
      +           buildShiftOptionsHtml(draft.shift)
      +         '</select>'
      +       '</label>'
      +       buildTstProcessFieldsHtml(draft)
      +     '</div>'
      +     '<div class="m2-sheet-section">Peep-hole readings</div>'
      +     '<div class="m2-peep-shell">'
      +       buildTstPeepRowsHtml(draft)
      +     '</div>'
      +     '<div class="m2-sheet-actions">'
      +       '<button class="m2-tool-btn" type="button" data-action="save-tst">' + escapeHtml(editIndex >= 0 ? "Update TST" : "Save TST") + '</button>'
      +       '<button class="m2-tool-btn" type="button" data-action="sheet-close">Cancel</button>'
      +     '</div>'
      +   '</div>'
      + '</div>';
  }

  function buildTstViewSheetHtml(payload){
    var index = payload && typeof payload.index === "number" ? payload.index : -1;
    var entry = getTempEntryByIndex(index);
    if(!entry){
      return ''
        + '<div class="m2-sheet is-open">'
        +   '<div class="m2-sheet-backdrop" data-action="sheet-close"></div>'
        +   '<div class="m2-sheet-panel">'
        +     '<div class="m2-sheet-handle"></div>'
        +     '<div class="m2-sheet-title">Record unavailable</div>'
        +     '<div class="m2-sheet-copy">This TST record is no longer available.</div>'
        +   '</div>'
        + '</div>';
    }
    return ''
      + '<div class="m2-sheet is-open">'
      +   '<div class="m2-sheet-backdrop" data-action="sheet-close"></div>'
      +   '<div class="m2-sheet-panel">'
      +     '<div class="m2-sheet-handle"></div>'
      +     '<div class="m2-sheet-title">' + escapeHtml((entry.shift || "Saved entry") + " · " + formatDateTime(entry.dt)) + '</div>'
      +     '<div class="m2-sheet-copy">' + escapeHtml(countFilledPeepValues(entry) + " peep-hole values captured in this snapshot.") + '</div>'
      +     '<div class="m2-inline-grid">'
      +       '<div class="m2-inline-block"><div class="m2-stat-label">Shift</div><div class="m2-mini-value">' + escapeHtml(entry.shift || "—") + '</div></div>'
      +       '<div class="m2-inline-block"><div class="m2-stat-label">Saved</div><div class="m2-mini-value">' + escapeHtml(formatTimeAgo(entry.dt)) + '</div></div>'
      +       '<div class="m2-inline-block"><div class="m2-stat-label">Filled points</div><div class="m2-mini-value">' + escapeHtml(countFilledPeepValues(entry)) + '</div></div>'
      +       '<div class="m2-inline-block"><div class="m2-stat-label">Burner snapshot</div><div class="m2-mini-value">' + escapeHtml(entry.burnerSnapshot ? "Attached" : "Not saved") + '</div></div>'
      +     '</div>'
      +     '<div class="m2-sheet-section">Process values</div>'
      +     '<div class="m2-form-grid">'
      +       buildTstReadonlyFieldsHtml(entry)
      +     '</div>'
      +     '<div class="m2-sheet-section">Peep-hole readings</div>'
      +     '<div class="m2-peep-shell is-readonly">'
      +       buildTstReadonlyRowsHtml(entry)
      +     '</div>'
      +     '<div class="m2-sheet-actions">'
      +       '<button class="m2-tool-btn" type="button" data-entry-edit="' + escapeHtml(index) + '">Edit entry</button>'
      +       '<button class="m2-tool-btn" type="button" data-entry-delete="' + escapeHtml(index) + '">Delete entry</button>'
      +     '</div>'
      +   '</div>'
      + '</div>';
  }

  function buildSheetHtml(){
    if(!state.sheetKind) return "";
    if(state.sheetKind === "tools"){
      var isLight = document.body && document.body.classList.contains("light-theme");
      var showInstallAction = !isStandaloneInstalled();
      var notificationState = getNotificationToolState();
    return ''
      + '<div class="m2-sheet is-open">'
      +   '<div class="m2-sheet-backdrop" data-action="sheet-close"></div>'
      +   '<div class="m2-sheet-panel">'
      +     '<div class="m2-sheet-handle"></div>'
      +     '<div class="m2-sheet-title">Quick actions</div>'
        +     '<div class="m2-tools-grid">'
        +       '<button class="m2-tool-btn" type="button" data-action="refresh-shell">Refresh live data</button>'
        +       '<button class="m2-tool-btn' + (notificationState.enabled ? ' is-active' : '') + '" type="button" data-action="toggle-notifications"' + (notificationState.disabled ? ' disabled' : '') + '>' + notificationState.icon + ' ' + escapeHtml(notificationState.label) + '</button>'
        +       (showInstallAction ? '<button class="m2-tool-btn" type="button" data-action="install-app">Install app</button>' : '')
        +       '<button class="m2-tool-btn" type="button" data-action="toggle-theme">' + (isLight ? "Switch to dark mode" : "Switch to light mode") + '</button>'
        +       '<button class="m2-tool-btn" type="button" data-action="open-tst-new">New TST entry</button>'
        +       '<button class="m2-tool-btn" type="button" data-action="download-tst-format">Download TST format</button>'
        +       '<button class="m2-tool-btn wide" type="button" data-action="logout-shell">Logout</button>'
        +     '</div>'
        +   '</div>'
        + '</div>';
    }
    if(state.sheetKind === "cell" && state.sheetPayload){
      return buildCellEditorSheetHtml(state.sheetPayload);
    }
    if(state.sheetKind === "tst-form"){
      return buildTstFormSheetHtml(state.sheetPayload);
    }
    if(state.sheetKind === "tst-view"){
      return buildTstViewSheetHtml(state.sheetPayload);
    }
    return "";
  }

  function getStateLabel(code){
    if(typeof window.getBurnerStateLabel === "function"){
      return window.getBurnerStateLabel(code);
    }
    return code === "B" ? "Both" : code === "N" ? "NG/naphtha only" : code === "O" ? "Off gas" : "Cold";
  }

  function render(){
    syncMobileBootVisibility();
    if(!ensureMountedState()) return;
    var shell = ensureRoot();
    shell.innerHTML = buildShellHtml();
    bindRootEvents();
    if(state.activeTab === "trends"){
      var dashState = window.__reformerDashState || null;
      if(!dashState || !dashState.lastFetchAt){
        requestTrendData(false);
      }
    }
  }

  function ensureMountedState(){
    var active = isMobileShellActive();
    var mountedRoot = ensureRoot();
    if(!document.body) return false;
    if(active){
      document.body.setAttribute("data-mobile-v2-boot", "1");
      document.body.setAttribute("data-mobile-v2", "1");
      document.body.removeAttribute("data-mobile-legacy");
    }else{
      document.body.removeAttribute("data-mobile-v2-boot");
      document.body.removeAttribute("data-mobile-v2");
      document.body.removeAttribute("data-mobile-legacy");
      mountedRoot.innerHTML = "";
      state.sheetKind = "";
      state.sheetPayload = null;
      return false;
    }
    return true;
  }

  function buildShellHtml(){
    var alarmRibbon = buildMobileAlarmRibbonHtml();
    return ''
      + '<div class="m2-shell' + (alarmRibbon ? ' has-alert-ribbon' : '') + '">'
      +   '<header class="m2-head">'
      +     '<div class="m2-brand">'
      +       '<div class="m2-brand-kicker">Industrial monitoring</div>'
      +       '<div class="m2-brand-title">Reformer SCADA</div>'
      +       '<div class="m2-brand-subtitle">' + escapeHtml(TAB_LABELS[state.activeTab] || "Mobile monitoring") + '</div>'
      +     '</div>'
      +     '<div class="m2-head-actions">'
      +       '<button class="m2-icon-btn" type="button" title="Refresh live data" data-action="refresh-shell">&#8635;</button>'
      +       '<button class="m2-icon-btn" type="button" title="Quick actions" data-action="open-tools">&#8942;</button>'
      +     '</div>'
      +   '</header>'
      +   '<div class="m2-pane' + (state.activeTab === "home" ? ' is-active' : '') + '">' + (state.activeTab === "home" ? buildHomePaneHtml() : "") + '</div>'
      +   '<div class="m2-pane' + (state.activeTab === "walls" ? ' is-active' : '') + '">' + (state.activeTab === "walls" ? buildWallsPaneHtml() : "") + '</div>'
      +   '<div class="m2-pane' + (state.activeTab === "cleaning" ? ' is-active' : '') + '">' + (state.activeTab === "cleaning" ? buildCleaningPaneHtml() : "") + '</div>'
      +   '<div class="m2-pane' + (state.activeTab === "trends" ? ' is-active' : '') + '">' + (state.activeTab === "trends" ? buildTrendsPaneHtml() : "") + '</div>'
      +   '<div class="m2-pane' + (state.activeTab === "logs" ? ' is-active' : '') + '">' + (state.activeTab === "logs" ? buildLogsPaneHtml() : "") + '</div>'
      +   '<div class="m2-pane' + (state.activeTab === "alarms" ? ' is-active' : '') + '">' + (state.activeTab === "alarms" ? buildAlarmsPaneHtml() : "") + '</div>'
      +   '<nav class="m2-nav" aria-label="Mobile app navigation">'
      +     buildNavButtonHtml("home", "HOME")
      +     buildNavButtonHtml("walls", "WALLS")
      +     buildNavButtonHtml("cleaning", "CLEAN")
      +     buildNavButtonHtml("trends", "TRENDS")
      +     buildNavButtonHtml("logs", "LOGS")
      +     buildNavButtonHtml("alarms", "ALARMS")
      +   '</nav>'
      + '</div>'
      + alarmRibbon
      + buildSheetHtml();
  }

  function buildNavButtonHtml(key, label){
    return ''
      + '<button class="m2-nav-btn' + (state.activeTab === key ? ' is-active' : '') + '" type="button" data-nav-tab="' + escapeHtml(key) + '">'
      +   '<span class="m2-nav-icon">' + (NAV_ICONS[key] || NAV_ICONS.home) + '</span>'
      +   '<span>' + escapeHtml(label) + '</span>'
      + '</button>';
  }

  function openSheet(kind, payload){
    clearSheetDragState();
    state.sheetKind = kind || "";
    state.sheetPayload = payload || null;
    scheduleRender();
  }

  function closeSheet(){
    clearSheetDragState();
    state.sheetKind = "";
    state.sheetPayload = null;
    scheduleRender();
  }

  function clearSheetDragState(preserveStyles){
    var panel = sheetDrag.panel;
    sheetDrag.active = false;
    sheetDrag.dragging = false;
    sheetDrag.startX = 0;
    sheetDrag.startY = 0;
    sheetDrag.deltaY = 0;
    sheetDrag.panel = null;
    sheetDrag.startedInHeader = false;
    if(!preserveStyles && panel){
      panel.style.removeProperty("transform");
      panel.style.removeProperty("transition");
    }
  }

  function shouldTrackSheetGesture(target, touch, panel){
    if(!target || !touch || !panel || !state.sheetKind) return false;
    if(typeof panel.contains === "function" && !panel.contains(target)) return false;
    var rect = panel.getBoundingClientRect();
    var startedInHeader = touch.clientY <= (rect.top + 132)
      || !!(typeof target.closest === "function" && target.closest(".m2-sheet-handle, .m2-sheet-title, .m2-sheet-copy"));
    var interactive = !!(typeof target.closest === "function" && target.closest("input, select, textarea, button, label, a"));
    if(interactive && !startedInHeader) return false;
    if(!startedInHeader && panel.scrollTop > 0) return false;
    sheetDrag.startedInHeader = startedInHeader;
    return true;
  }

  function onSheetTouchStart(event){
    clearSheetDragState();
    if(!state.sheetKind || !event.touches || event.touches.length !== 1) return;
    var panel = ensureRoot().querySelector(".m2-sheet-panel");
    var target = event.target;
    var touch = event.touches[0];
    if(!shouldTrackSheetGesture(target, touch, panel)) return;
    sheetDrag.active = true;
    sheetDrag.panel = panel;
    sheetDrag.startX = touch.clientX;
    sheetDrag.startY = touch.clientY;
  }

  function onSheetTouchMove(event){
    if(!sheetDrag.active || !event.touches || event.touches.length !== 1 || !sheetDrag.panel) return;
    var touch = event.touches[0];
    var deltaX = touch.clientX - sheetDrag.startX;
    var deltaY = touch.clientY - sheetDrag.startY;
    if(!sheetDrag.dragging){
      if(Math.abs(deltaY) < 10) return;
      if(Math.abs(deltaX) > Math.abs(deltaY) || deltaY <= 0){
        clearSheetDragState();
        return;
      }
      if(sheetDrag.panel.scrollTop > 0 && !sheetDrag.startedInHeader){
        clearSheetDragState();
        return;
      }
      sheetDrag.dragging = true;
      sheetDrag.panel.style.transition = "none";
    }
    sheetDrag.deltaY = Math.max(0, Math.min(deltaY, 260));
    sheetDrag.panel.style.transform = "translateY(" + sheetDrag.deltaY + "px)";
    if(event.cancelable) event.preventDefault();
  }

  function finishSheetTouch(forceClose){
    if(!sheetDrag.active || !sheetDrag.panel) return;
    var panel = sheetDrag.panel;
    if(!sheetDrag.dragging){
      clearSheetDragState();
      return;
    }
    var shouldClose = !!forceClose || (sheetDrag.dragging && sheetDrag.deltaY > 72);
    if(shouldClose){
      panel.style.transition = "transform 180ms ease";
      panel.style.transform = "translateY(calc(100% + 24px))";
      clearSheetDragState(true);
      window.setTimeout(function(){
        panel.style.removeProperty("transform");
        panel.style.removeProperty("transition");
        closeSheet();
      }, 150);
      return;
    }
    panel.style.transition = "transform 180ms ease";
    panel.style.transform = "translateY(0)";
    clearSheetDragState(true);
    window.setTimeout(function(){
      panel.style.removeProperty("transform");
      panel.style.removeProperty("transition");
    }, 180);
  }

  function syncCellSheetControls(source){
    var panel = source && typeof source.closest === "function"
      ? source.closest(".m2-sheet-panel")
      : ensureRoot().querySelector(".m2-sheet-panel");
    if(!panel) return;
    var stateSelect = panel.querySelector("[data-cell-state]");
    var openingInput = panel.querySelector("[data-cell-opening]");
    var openingLabel = panel.querySelector("[data-cell-opening-label]");
    var openingPreview = panel.querySelector("[data-cell-opening-preview]");
    if(stateSelect && openingInput){
      if(String(stateSelect.value || "C") === "C"){
        openingInput.value = "0";
        openingInput.disabled = true;
      }else{
        if(openingInput.disabled && Number(openingInput.value || 0) <= 0){
          openingInput.value = "100";
        }
        openingInput.disabled = false;
      }
    }
    if(openingInput && openingLabel){
      openingLabel.textContent = String(openingInput.value || 0) + "%";
    }
    if(openingInput && openingPreview){
      openingPreview.textContent = String(openingInput.value || 0) + "%";
    }
  }

  function readCellSheetDraft(){
    if(!state.sheetPayload) return null;
    var panel = ensureRoot().querySelector(".m2-sheet-panel");
    if(!panel) return null;
    var stateSelect = panel.querySelector("[data-cell-state]");
    var openingInput = panel.querySelector("[data-cell-opening]");
    var cleanInput = panel.querySelector("[data-cell-cleaning-date]");
    var nextState = normalizeBurnerState(stateSelect ? stateSelect.value : "C");
    var nextOpening = nextState === "C" ? 0 : clamp(Number(openingInput && openingInput.value), 0, 100);
    if(!isFiniteNumber(nextOpening)) nextOpening = nextState === "C" ? 0 : 100;
    return {
      wall: state.sheetPayload.wall,
      ri: state.sheetPayload.ri,
      ci: state.sheetPayload.ci,
      stateCode: nextState,
      opening: nextOpening,
      cleanDate: String(cleanInput && cleanInput.value || "").trim()
    };
  }

  function readTstSheetDraft(){
    var panel = ensureRoot().querySelector(".m2-sheet-panel");
    if(!panel) return null;
    var draft = {
      dt: String(panel.querySelector("[data-tst-dt]") && panel.querySelector("[data-tst-dt]").value || "").trim(),
      shift: String(panel.querySelector("[data-tst-shift]") && panel.querySelector("[data-tst-shift]").value || "").trim(),
      processValues: {},
      peepHoles: createEmptyPeepHoles()
    };
    getProcessBindings().forEach(function(binding){
      var input = panel.querySelector('[data-tst-field-key="' + binding.key + '"]');
      draft.processValues[binding.key] = String(input && input.value || "").trim();
    });
    TST_ROW_KEYS.forEach(function(rowKey){
      for(var i = 0; i < 15; i++){
        var peep = panel.querySelector('[data-tst-peep-row="' + rowKey + '"][data-tst-peep-index="' + i + '"]');
        draft.peepHoles[rowKey][i] = String(peep && peep.value || "").trim();
      }
    });
    return draft;
  }

  function bindRootEvents(){
    var shell = ensureRoot();
    shell.onclick = function(event){
      var target = event.target;
      var navBtn = target.closest("[data-nav-tab]");
      if(navBtn){
        state.activeTab = normalizeMobileTabKey(navBtn.getAttribute("data-nav-tab") || "home");
        state.sheetKind = "";
        state.sheetPayload = null;
        persistState();
        scheduleRender();
        return;
      }

      var wallBtn = target.closest("[data-wall]");
      if(wallBtn){
        state.wall = String(wallBtn.getAttribute("data-wall") || "A").toUpperCase();
        persistState();
        scheduleRender();
        return;
      }

      var metricBtn = target.closest("[data-trend-metric]");
      if(metricBtn){
        state.trendMetric = String(metricBtn.getAttribute("data-trend-metric") || "hguLoad");
        persistState();
        scheduleRender();
        return;
      }

      var filterBtn = target.closest("[data-alarm-filter]");
      if(filterBtn){
        state.alarmFilter = String(filterBtn.getAttribute("data-alarm-filter") || "all");
        persistState();
        scheduleRender();
        return;
      }

      var cellBtn = target.closest("[data-cell-wall]");
      if(cellBtn){
        state.selectedCellKey = String(cellBtn.getAttribute("data-cell-wall")) + ":" + cellBtn.getAttribute("data-cell-ri") + ":" + cellBtn.getAttribute("data-cell-ci");
        openSheet("cell", {
          wall: String(cellBtn.getAttribute("data-cell-wall")),
          ri: parseInt(cellBtn.getAttribute("data-cell-ri"), 10),
          ci: parseInt(cellBtn.getAttribute("data-cell-ci"), 10)
        });
        return;
      }

      var ackBtn = target.closest("[data-ack-id]");
      if(ackBtn){
        if(typeof window.acknowledgeAlarmById === "function"){
          window.acknowledgeAlarmById(Number(ackBtn.getAttribute("data-ack-id")));
        }
        ensureAlarmDataFresh(true);
        scheduleRender();
        return;
      }

      var entryViewBtn = target.closest("[data-entry-view]");
      if(entryViewBtn){
        openSheet("tst-view", {
          index: parseInt(entryViewBtn.getAttribute("data-entry-view"), 10)
        });
        return;
      }

      var entryEditBtn = target.closest("[data-entry-edit]");
      if(entryEditBtn){
        openSheet("tst-form", {
          editIndex: parseInt(entryEditBtn.getAttribute("data-entry-edit"), 10)
        });
        return;
      }

      var entryDeleteBtn = target.closest("[data-entry-delete]");
      if(entryDeleteBtn){
        var deleteIndex = parseInt(entryDeleteBtn.getAttribute("data-entry-delete"), 10);
        if(deleteIndex >= 0 && typeof window.confirm === "function" && !window.confirm("Delete this TST entry?")){
          return;
        }
        if(deleteTempEntryNative(deleteIndex)){
          closeSheet();
          syncMobileChanges("TST entry deleted.");
        }
        return;
      }

      var actionBtn = target.closest("[data-action]");
      if(actionBtn){
        handleAction(String(actionBtn.getAttribute("data-action") || ""));
      }
    };

    shell.oninput = function(event){
      var target = event.target;
      if(target && (target.matches("[data-cell-opening]") || target.matches("[data-cell-state]"))){
        syncCellSheetControls(target);
      }
    };

    shell.onchange = function(event){
      var target = event.target;
      if(target && (target.matches("[data-cell-opening]") || target.matches("[data-cell-state]"))){
        syncCellSheetControls(target);
      }
    };

    shell.ontouchstart = function(event){
      onSheetTouchStart(event);
    };

    shell.ontouchmove = function(event){
      onSheetTouchMove(event);
    };

    shell.ontouchend = function(){
      finishSheetTouch(false);
    };

    shell.ontouchcancel = function(){
      finishSheetTouch(false);
    };
  }

  function handleAction(action){
    if(action === "open-tools"){
      openSheet("tools");
      return;
    }
    if(action === "sheet-close"){
      closeSheet();
      return;
    }
    if(action === "refresh-shell"){
      state.sheetKind = "";
      state.sheetPayload = null;
      scheduleRender();
      refreshCurrentMobileView();
      return;
    }
    if(action === "install-app"){
      state.sheetKind = "";
      state.sheetPayload = null;
      if(typeof window.scadaOpenInstallPrompt === "function"){
        Promise.resolve(window.scadaOpenInstallPrompt(getInstallPlatform())).finally(scheduleRender);
      }else{
        var fallback = typeof window.scadaGetInstallFallbackMessage === "function"
          ? window.scadaGetInstallFallbackMessage(getInstallPlatform())
          : "Browser menu → Install app or Add to Home screen";
        if(typeof window.alert === "function") window.alert(fallback);
        scheduleRender();
      }
      return;
    }
    if(action === "toggle-notifications"){
      if(typeof window.toggleNotifications === "function"){
        Promise.resolve(window.toggleNotifications()).finally(scheduleRender);
      }else{
        scheduleRender();
      }
      return;
    }
    if(action === "toggle-theme"){
      state.sheetKind = "";
      state.sheetPayload = null;
      if(typeof window.toggleTheme === "function" && document.body){
        window.toggleTheme(document.body.classList.contains("light-theme"));
      }
      scheduleRender();
      return;
    }
    if(action === "open-tst-new"){
      openSheet("tst-form", { editIndex: -1 });
      return;
    }
    if(action === "download-tst-format"){
      state.sheetKind = "";
      state.sheetPayload = null;
      if(typeof window.downloadTstTemplate === "function"){
        window.downloadTstTemplate();
      }
      scheduleRender();
      return;
    }
    if(action === "logout-shell"){
      if(typeof window.logout === "function") window.logout();
      return;
    }
    if(action === "ack-banner-alarm"){
      if(typeof window.acknowledgeAlarm === "function"){
        window.acknowledgeAlarm();
      }
      ensureAlarmDataFresh(true);
      scheduleRender();
      return;
    }
    if(action === "ack-all"){
      if(typeof window.acknowledgeAllAlarms === "function"){
        window.acknowledgeAllAlarms();
      }
      ensureAlarmDataFresh(true);
      scheduleRender();
      return;
    }
    if(action === "save-cell"){
      var cellDraft = readCellSheetDraft();
      if(!cellDraft) return;
      saveBurnerCellNative(cellDraft.wall, cellDraft.ri, cellDraft.ci, cellDraft.stateCode, cellDraft.opening);
      closeSheet();
      syncMobileChanges("Burner update saved.");
      return;
    }
    if(action === "log-cleaning"){
      var cleaningDraft = readCellSheetDraft();
      if(!cleaningDraft || !cleaningDraft.cleanDate){
        showMobileToast("Select a cleaning date first.");
        return;
      }
      if(addCleaningEventNative(cleaningDraft.wall, cleaningDraft.ri, cleaningDraft.ci, cleaningDraft.cleanDate)){
        closeSheet();
        syncMobileChanges("Cleaning log saved.");
      }
      return;
    }
    if(action === "save-tst"){
      var tstDraft = readTstSheetDraft();
      var editIndex = state.sheetPayload && typeof state.sheetPayload.editIndex === "number" ? state.sheetPayload.editIndex : -1;
      if(!tstDraft || !tstDraft.dt){
        showMobileToast("Select a date and time first.");
        return;
      }
      if(!tstDraft.shift){
        showMobileToast("Select a shift first.");
        return;
      }
      saveTempEntryNative(tstDraft, editIndex);
      state.activeTab = "logs";
      persistState();
      closeSheet();
      syncMobileChanges(editIndex >= 0 ? "TST entry updated." : "TST entry saved.");
      return;
    }
  }

  function refreshCurrentMobileView(){
    var refreshPromise;
    if(typeof window.autoImportFromServer === "function"){
      refreshPromise = Promise.resolve(window.autoImportFromServer(true));
    }else if(typeof window.smartRefresh === "function"){
      refreshPromise = Promise.resolve(window.smartRefresh());
    }else{
      refreshPromise = Promise.resolve(typeof window.handleGlobalRefreshClick === "function" ? window.handleGlobalRefreshClick() : true);
    }
    refreshPromise.finally(function(){
      ensureAlarmDataFresh(true);
      if(state.activeTab === "trends"){
        requestTrendData(true);
      }else{
        scheduleRender();
      }
    });
  }

  function requestTrendData(force){
    var refreshFn = typeof window.refreshReformerDashboardLite === "function"
      ? window.refreshReformerDashboardLite
      : window.refreshReformerDashboard;
    if(typeof refreshFn !== "function"){
      scheduleRender();
      return;
    }
    if(!force && (Date.now() - lastTrendRequestAt) < 12000){
      return;
    }
    lastTrendRequestAt = Date.now();
    Promise.resolve(refreshFn(!!force)).finally(scheduleRender);
  }

  function scheduleRender(){
    clearTimeout(renderTimer);
    syncMobileBootVisibility();
    renderTimer = window.setTimeout(render, 16);
  }

  window.addEventListener("resize", function(){
    scheduleRender();
  }, { passive: true });

  window.addEventListener("orientationchange", function(){
    setTimeout(scheduleRender, 120);
  });

  window.addEventListener("appinstalled", scheduleRender);
  window.addEventListener("pageshow", scheduleRender);
  window.addEventListener("storage", scheduleRender);
  document.addEventListener("visibilitychange", function(){
    if(document.visibilityState === "visible") scheduleRender();
  });
  document.addEventListener("keydown", function(event){
    if(event.key !== "Escape") return;
    if(state.sheetKind){
      state.sheetKind = "";
      state.sheetPayload = null;
      scheduleRender();
      return;
    }
  });

  window.scadaUpdateMobileShell = function(sourceTab){
    var mapped = mapDesktopTabToMobileTab(sourceTab);
    if(mapped){
      state.activeTab = normalizeMobileTabKey(mapped);
      persistState();
    }
    syncMobileBootVisibility();
    scheduleRender();
  };

  if(document.readyState === "loading"){
    document.addEventListener("DOMContentLoaded", function(){
      syncMobileBootVisibility();
      render();
    });
  }else{
    syncMobileBootVisibility();
    render();
  }
})();

/* ---------- Advanced Process Control Advisor (was AURA Reformer): one integrated model. Goals in strict order: TST <= 970 (hard) > tube life > pre-reformer bed > CH4 slip > fuel > efficiency > uniform heating ---------- */
(function(){
  var PK = "auraPricesV1", MODEL_VER = "scada-burner-v182";
  var FIELDS = { ng:"auraPriceNg", nap:"auraPriceNap", retube:"auraPriceRetube", o2t:"auraTargetO2", o2Low:"auraO2Low", scMin:"auraScMin", hours:"auraHours", tipNg:"auraTipNg", tipNap:"auraTipNap", tipOg:"auraTipOg", bedMin:"auraBedMin", slipMax:"auraSlipMax" };
  var DEF = { ng:38927, nap:45562, o2t:3.5, o2Low:1.5, scMin:2.5, psa2Unit:"nm3", o2Mode:"auto", swingFuel:"naphtha", slipMax:2.3, goLiveDate:"2026-09-05", hours:8000, bedMin:485, retube:43.2 }; /* retube: 240 tubes × ₹18 lakh */ /* NG 16-May-25, naphtha (EPP) current fortnight, ₹/MT */
  function loadP(){ var p = null; try{ p = JSON.parse(localStorage.getItem(PK) || "null"); }catch(e){ p = null; } p = p || {}; Object.keys(DEF).forEach(function(k){ if(p[k] == null) p[k] = DEF[k]; }); p.psa2Unit="nm3"; return p; }
  function liveIssueStart(){ var p = loadP(); var d = String(p.goLiveDate || "2026-09-05").slice(0, 10); return (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d : "2026-09-05") + "T00:00"; }
  function pos(v){ var n = Number(v); return v !== "" && v != null && isFinite(n) && n > 0 ? n : NaN; }
  function fill(){ var p = loadP(); Object.keys(FIELDS).forEach(function(k){ var el = document.getElementById(FIELDS[k]); if(el && isFinite(pos(p[k]))) el.value = p[k]; }); var om = document.getElementById("auraO2Mode"); if(om) om.value = p.o2Mode || "auto"; var sf = document.getElementById("auraSwingFuel"); if(sf) sf.value = p.swingFuel || "naphtha"; var pu = document.getElementById("auraPsa2Unit"); if(pu) pu.value = p.psa2Unit; var gl = document.getElementById("auraGoLiveDate"); if(gl) gl.value = String(p.goLiveDate || "2026-09-05").slice(0, 10); state(); }
  function state(){ var p = loadP(), miss = [];
    if(!isFinite(pos(p.retube))) miss.push("retube cost"); if(!isFinite(pos(p.tipNg)) || !isFinite(pos(p.tipNap))) miss.push("tip pressure limits");
    var el = document.getElementById("auraPriceState"); if(el) el.textContent = miss.length ? "· enter " + miss.join(", ") : ""; }
  window.auraSavePrices = function(){ var p = loadP(); Object.keys(FIELDS).forEach(function(k){ var el = document.getElementById(FIELDS[k]); if(el){ if(isFinite(pos(el.value))) p[k] = Number(el.value); else if(el.value === "") delete p[k]; } });
    var om = document.getElementById("auraO2Mode"); if(om) p.o2Mode = om.value || "auto";
    var sf = document.getElementById("auraSwingFuel"); if(sf) p.swingFuel = sf.value || "naphtha";
    p.psa2Unit = "nm3";
    var gl = document.getElementById("auraGoLiveDate"); if(gl && /^\d{4}-\d{2}-\d{2}$/.test(gl.value)) p.goLiveDate = gl.value;
    try{ localStorage.setItem(PK, JSON.stringify(p)); }catch(e){} state(); window.triggerAuraOptimizer(); };
  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", fill); else fill();

  function esc(v){ return String(v).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]; }); }
  function isNum(v){ return v !== null && v !== undefined && v !== "" && typeof v !== "boolean" && isFinite(Number(v)); }
  function f(v, d){ return isNum(v) ? Number(v).toLocaleString("en-IN", { minimumFractionDigits:d || 0, maximumFractionDigits:d || 0 }) : "—"; }
  function set(id, html){ if(window.__auraLedgerMode) return; var el = document.getElementById(id); if(el) el.innerHTML = html; }
  function mx(a){ a = (a || []).filter(isFinite); return a.length ? Math.max.apply(null, a) : NaN; }
  function sdv(a){ a = (a || []).filter(isFinite); if(a.length < 2) return NaN; var m = a.reduce(function(s, x){ return s + x; }, 0) / a.length; return Math.sqrt(a.reduce(function(s, x){ return s + (x - m) * (x - m); }, 0) / a.length); }
  function status(t){ set("auraStatus", esc(t)); }

  var H=window.HGU, building=false;
  H.evaluate=function(fo){
      var isHist=true, liveM=null;
      var p = loadP(), LIM = (typeof window.tstLimit === "function" ? window.tstLimit() : 970), COTLIM = 900, BEDMIN = pos(p.bedMin) > 400 ? Number(p.bedMin) : 485, O2_TST = 4.5; /* +4.5 °C TST per -1% O2 (calibrated from HGU-3 chamber dTST/dO2) */
      var noDcs=fo.noDcs, m=fo.surveyHeat, live=!!(m && m.totalHeat>0), notes=[], d={};
      var pl=fo.plans[fo.bestIdx || 0], kp=fo.kpis || {};
      var quality=(fo.quality || []).slice(), sample=fo.survey;
      if(!sample.map) quality.push("No recorded burner map");
      if(!m || !m.gasOK) quality.push("Confirm PSA gas analyses");
      if(!m || m.o2SoftSkewed) quality.push("O2 timestamp check failed");
      var input={survey:sample,quality:quality,tags:kp,prices:p,heat:m || null,weights:fo.fuelW,
        bedFit:fo.emptySurvey?null:window.__foBedFit,pressureAssumed:22,beta:fo.beta,gamma:fo.gamma,limit:LIM};
      if(fo.emptySurvey){
        var empty={model:MODEL_VER,v:3,input:input,mode:"information",limit:LIM,current:H.stats(sample.t,LIM),reasons:["Missing TST"],
          askMoves:[],rsCash:0,parts:{fuel:0,feed:0,air:0},issued:false,issuedAt:null};
        empty.fingerprint=H.fingerprint(empty); return empty;
      }
      var g = fo.gamma > 0 ? fo.gamma : 1, lifeAt = window.__foLifeAt || function(){ return NaN; };
      var T0=fo.cur.T,T1=pl.p.T,peakNow=mx(T0);
      var pk = { AB:mx(T1.slice(0, 30)), CD:mx(T1.slice(30, 60)) }, cap = isFinite(peakNow) ? Math.max(Math.min(LIM, peakNow), Math.min(LIM - 5, peakNow + (peakNow >= 955 ? 4 : 8))) : (LIM - 5); /* tube life first: keep hottest tube >=5 °C under limit and cap single-shift TST rise (+4 °C when >=955 °C, +8 °C below) */
      var cot = { AB:kp.cotAB ? kp.cotAB.cur : (isHist ? NaN : d.abCot), CD:kp.cotCD ? kp.cotCD.cur : (isHist ? NaN : d.cdCot) }, dc = { AB:0, CD:0 }, why = {}, burn = { AB:0, CD:0 }; /* burn = COT shift from the burner moves themselves (fired heat moved between chambers) */
      var scLive=m && H.number(m.scRatio) ? m.scRatio : NaN;
      var scAssumed=!isFinite(scLive);
      var slipNowInit = kp.ch4 ? kp.ch4.cur : (isHist ? NaN : d.methaneSlip);
      var smrKin = typeof window.__foSmrKinetics === "function"
        ? window.__foSmrKinetics((cot.AB + cot.CD) / 2, 22, scAssumed ? 3 : scLive, slipNowInit)
        : { slope: -0.022, plantSlope: -0.0115, ch4Eq: NaN, dTeq: NaN, scUsed: scLive, pUsed: 22 };
      var K = Math.abs(smrKin.plantSlope); /* measured plant slip response, not the equilibrium slope */
      /* 0. TST hard limit: if burner moves alone cannot bring a chamber under 970, lower that chamber's COT */
      /* one common fuel flow controller feeds both chambers, so COT moves together on AB and CD */
      /* a common fuel change moves each chamber's COT by its NG-firing share (burner pattern), R = 1 means average */
      var R = pl.p.fuelSplit || { AB:1, CD:1 }; R.AB = R.AB > 0.2 ? R.AB : 0.2; R.CD = R.CD > 0.2 ? R.CD : 0.2;
      var addF = function(x){ dc.AB += x * R.AB; dc.CD += x * R.CD; };
      /* COT rises and air cuts keep the full forecast margin, so each step is sized to fit it instead of holding the whole plan. */
      var guard = Math.min(cap, H.guardedPeak(LIM, fo.forecast && fo.forecast.margin));
      var roomF = function(){ return Math.min((guard - (pk.AB + g * dc.AB)) / (g * R.AB), (guard - (pk.CD + g * dc.CD)) / (g * R.CD), (COTLIM - (cot.AB + burn.AB + dc.AB)) / R.AB, (COTLIM - (cot.CD + burn.CD + dc.CD)) / R.CD); };
      var need = Math.max((pk.AB - LIM) / (g * R.AB), (pk.CD - LIM) / (g * R.CD));
      if(need > 0){ addF(-Math.min(25, Math.ceil(need))); /* TST is the hard limit: up to 25 °C, still moved 2 °C at a time */ why.AB = why.CD = "TST"; }
      /* 3a. CH4 slip: close the AB/CD COT gap at the same total fuel (colder chamber dominates the mixed slip) */
      var shift = 0;
      /* COT economics: lower CH4 slip = more H2 per kg naphtha feed (CH4 -> CO2 + 4 H2 via reforming + shift, x 89% PSA H2 recovery),
         minus extra reforming/sensible heat at fixed 88% overall thermal efficiency (crediting convection HP steam recovery)
         AND minus net lost PSA off-gas CH4 NCV (8,570 kcal/Nm3) replaced by paid NG/Naphtha. */
      var feedMode = (typeof window.getActiveReformerHguMode === "function" ? String(window.getActiveReformerHguMode() || "naphtha").toLowerCase() : "naphtha");
      var FEED_DES = (feedMode === "ng") ? 24485 : 26000, H2_DES = 100000, SLIP_DES = 2.3, H2CO = 84;
      var SLIP_MAX = Math.min(SLIP_DES,pos(p.slipMax) || SLIP_DES);
      var feedPriceMt = feedMode === "ng" ? pos(p.ng) : pos(p.nap);
      var swingFuel = String(p.swingFuel || "naphtha").toLowerCase();
      var PSA_REC = (m && m.psaH2Recovery > 0.5) ? m.psaH2Recovery : 0.89;
      var ETA_ECON = 0.88; /* Fixed 88% overall thermal efficiency (radiant + convection steam recovery) */
      var feedNow = kp.feed && kp.feed.cur > 1000 ? kp.feed.cur : NaN, slip0 = kp.ch4 ? kp.ch4.cur : (isHist ? NaN : d.methaneSlip);
      var procMassKgh = (m && isFinite(m.procSteam) && m.procSteam > 0 && isFinite(feedNow)) ? (feedNow + m.procSteam) : (feedNow * 4);
      var shareNg = swingFuel === "ng" ? 1 : swingFuel === "naphtha" ? 0 : (live && (m.ngHeat + m.napHeat) > 0 ? m.ngHeat / (m.ngHeat + m.napHeat) : 0.5);
      var ngGcalRs = (m && m.ngNCV > 0 && m.ngDensity > 0) ? (pos(p.ng) / 1000 * m.ngDensity / m.ngNCV * 1e6) : (pos(p.ng) / 1000 * 0.75 / 9077 * 1e6);
      var napGcalRs = (m && m.naphthaNCV > 0) ? (pos(p.nap) / 1000 / m.naphthaNCV * 1e6) : (pos(p.nap) / 1000 / 10500 * 1e6);
      var rsPerGcal = (shareNg * ngGcalRs) + ((1 - shareNg) * napGcalRs); /* ₹ per Gcal on selected swing fuel */
      var mixF = function(a, b, k){ k = k || K; return (Math.exp(-k * a) + Math.exp(-k * b)) / 2; };
      function econ(dA, dC, k){ /* ₹/h net plant-wide effect of a COT change, at the same product H2 make */
        var o = { dSlip:NaN, feedKg:NaN, feedRs:NaN, fuelGcal:NaN, fuelRs:NaN, ogLostGcal:NaN, net:NaN };
        if(!(slip0 > 0) || !isFinite(feedNow) || !isFinite(cot.AB) || !isFinite(cot.CD)) return o;
        var s1 = slip0 * mixF(cot.AB + dA, cot.CD + dC, k) / mixF(cot.AB, cot.CD, k); o.dSlip = s1 - slip0;
        var h2frac = 4 * PSA_REC * (slip0 - s1) / H2CO; o.feedKg = feedNow * h2frac / (1 + h2frac); o.feedRs = o.feedKg * feedPriceMt / 1000;
        var dT = (dA + dC) / 2, h2Nm3 = o.feedKg * H2_DES / FEED_DES, dCH4Nm3 = h2Nm3 / (4 * PSA_REC), need = H.cotFuel(procMassKgh, dT, dCH4Nm3);
        /* Same H2 make: paid fuel covers process gas heating and the off-gas methane that is no longer there */
        o.ogLostGcal = need.offgas;
        o.fuelGcal = need.process + o.ogLostGcal;
        o.fuelRs = o.fuelGcal * rsPerGcal;
        o.net = o.feedRs - o.fuelRs; return o; }
      var per1 = econ(1, 1), cotPays = per1.net > 0;
      /* The optimiser works out the chamber COT shift, because it also moves TST. The common fuel holds average COT. */
      if(pl.p.burn){ burn.AB = pl.p.burn.AB; burn.CD = pl.p.burn.CD; }
      var gap = (cot.AB + burn.AB) - (cot.CD + burn.CD); /* gap left after the burner moves */
      if(!why.AB && !why.CD && isFinite(gap) && Math.abs(gap) >= 6){
        var hot = gap > 0 ? "AB" : "CD", cool = gap > 0 ? "CD" : "AB", x = Math.abs(gap) / 2;
        x = Math.min(x, Math.max(0, (cap - pk[cool]) / g)); x = Math.floor(x);
        notes.push("COT gap AB/CD after the burner moves " + f(Math.abs(gap), 0) + " °C: with one common fuel controller it can only be closed by burner openings (more firing on " + cool + ", less on " + hot + ")" + (x >= 1 ? "; " + cool + " tubes have about " + f(x * g, 0) + " °C room for it." : "; the " + cool + " tubes have no room now."));
      }
      window.__auraEcon = { per1:per1, rsPerGcal:rsPerGcal, feedNow:feedNow, slip0:slip0 };
      /* 3b. CH4 slip: raise COT only when it pays net cash AND fits inside tube-life room (step <= 4 °C/shift); lower it only if that saves money AND keeps CH4 slip <= SLIP_MAX */
      var cb = fo.cotBox, bedPlan = isFinite(pl.p.bed) ? pl.p.bed : (kp.bed ? kp.bed.cur : NaN), BEDF = (window.__foBedFit && isFinite(window.__foBedFit.bedf)) ? window.__foBedFit.bedf : 0.051;
      /* A rise that pays does not need a slip target. The target is missing when the DCS window has no 30-day median. */
      var slipStep = cb && isFinite(cb.dCot) ? cb.dCot : 0;
      if(!scAssumed && !why.AB && !why.CD){
        if(slipStep >= 1 || cotPays){
          if(!cotPays){
            notes.push("COT rise skipped: each +1 °C would lose ₹ " + f(-per1.net, 0) + "/h (fuel + off-gas cost > naphtha saved).");
          } else {
            var room0 = roomF();
            var tgtUp = slipStep >= 1 ? Math.min(4, slipStep) : 4;
            var up0 = Math.floor(Math.min(tgtUp, room0)); /* one step per shift: next survey confirms TST before the next step */
            if(up0 >= 1){ addF(up0); } else notes.push("COT rise held: it would use the TST margin or shorten tube life (higher priority), although each +1 °C would save ₹ " + f(per1.net, 0) + "/h net.");
          }
        } else if(slipStep <= -1){
          var dn = Math.ceil(Math.max(slipStep, -4));
          var ecDn = econ(dn, dn);
          var slipAfterDn = (isFinite(slip0) && isFinite(ecDn.dSlip)) ? (slip0 + ecDn.dSlip) : NaN;
          if(isFinite(slipAfterDn) && slipAfterDn > SLIP_MAX){
            notes.push("COT cut skipped: predicted CH₄ slip (" + f(slipAfterDn, 2) + "%) would exceed " + f(SLIP_MAX, 2) + "% limit.");
          } else if(!isFinite(ecDn.net) || ecDn.net >= 0){
            if(isFinite(bedPlan) && bedPlan + BEDF * (dn + (burn.AB + burn.CD) / 2) < BEDMIN) notes.push("COT kept: lowering it would cool the pre-reformer bed below " + BEDMIN + " °C.");
            else { addF(dn); }
          } else {
            notes.push("COT cut skipped: lowering COT would lose ₹ " + f(-ecDn.net, 0) + "/h (extra CH₄ slip > fuel saved).");
          }
        }
      }
      var over = function(){ return Math.max(pk.AB + g * dc.AB, pk.CD + g * dc.CD) > guard; }, exact = { AB:dc.AB, CD:dc.CD };
      dc.AB = Math.round(dc.AB); dc.CD = Math.round(dc.CD);
      if(exact.AB > 0 && exact.CD > 0 && over()){ dc.AB = Math.floor(exact.AB); dc.CD = Math.floor(exact.CD); } /* rounding up must not use the margin */
      /* COT hard limit after the burner shift: if a chamber would pass COTLIM, take the common fuel down */
      var overC = Math.max((cot.AB + burn.AB + dc.AB - COTLIM) / R.AB, (cot.CD + burn.CD + dc.CD - COTLIM) / R.CD);
      if(overC > 0){ addF(-Math.ceil(overC)); dc.AB = Math.round(dc.AB); dc.CD = Math.round(dc.CD); notes.push("COT kept at or below " + COTLIM + " °C: the burner moves alone would push a chamber over it, so the fuel set point comes down."); }
      ["AB","CD"].forEach(function(sd){ var tot = burn[sd] + dc[sd]; if(tot <= -26) notes.push(sd + " COT falls " + f(-tot, 0) + " °C in all: " + f(-dc[sd], 0) + " °C from the fuel set point and " + f(-burn[sd], 0) + " °C because the burner moves fire less in " + sd + ". Lower the set point in 2 °C steps and stop if TST is already under " + LIM + " °C."); });
      var pkF = { AB:pk.AB + g * dc.AB, CD:pk.CD + g * dc.CD }, peakF = Math.max(pkF.AB, pkF.CD);
      var bedF = bedPlan + BEDF * (burn.AB + dc.AB + burn.CD + dc.CD) / 2;
      var airNow=m && m.airFlowLive ? Math.round(m.airNm3h) : NaN;
      var o2LowLim=Math.max(1.5,pos(p.o2Low) || 1.5), scMinLim=Math.max(2.5,pos(p.scMin) || 2.5);
      var scLowAlert=!scAssumed && scLive<scMinLim, lab=kp.o2Lab && kp.o2Lab.mode==="settled" ? kp.o2Lab.cur : null;
      var analyzer=kp.o2 && kp.o2.mode==="settled" ? kp.o2.cur : null;
      var source=H.number(lab) ? "Lab" : m && m.o2SoftValid ? "Soft sensor" : "Unverified";
      var o2=H.number(lab)?lab:m && m.o2SoftValid?H.oxygen(airNow,m.airBasis):NaN;
      /* With a measured O2 the air target comes from the measured value, not from the calculated one. */
      var basis=m ? (H.number(lab)?H.anchor(airNow,m.airBasis,lab):m.airBasis) : null;
      // Only measured or lab O2 holds the shift. Calculated (soft-sensor) O2 below the limit is a
      // caution to measure, and while O2 is only calculated no air cut is advised (user, 24 Dec 2026).
      var low=[lab,analyzer,sample.o2].filter(function(v){return H.number(v) && v>=0 && v<o2LowLim;});
      var o2Measured=source==="Lab", o2LowCalc=!low.length && !o2Measured && H.number(o2) && o2>=0 && o2<o2LowLim;
      var o2LowAlert=low.length>0, o2Untrusted=!!(noDcs || p.o2Mode==="bypass" || !H.number(o2) || !m || (H.number(lab) ? !basis : !m.o2SoftValid));
      if(o2LowAlert || scLowAlert || scAssumed || o2Untrusted){
        // Reject the redistribution as a unit. Clamping one chamber alone would
        // display COT values that the exported pattern cannot produce.
        if(o2LowAlert || scLowAlert){
          pl.p.actions=[]; pl.p.moves=[]; pl.p.finalMap=sample.map; pl.p.ogK=1; pl.p.tipK=1;
          pl.p.flueShift=0; pl.p.makeup={}; pl.p.T=T1=T0.slice();
          burn.AB=burn.CD=0; pl.p.burn=null; pl.p.stepPeaks=[]; bedPlan=kp.bed ? kp.bed.cur : NaN;
        }
        dc.AB=Math.min(0,dc.AB); dc.CD=Math.min(0,dc.CD);
      }
      var avgDc=(dc.AB+dc.CD)/2;
      bedF=bedPlan+BEDF*avgDc;
      var airTo=airNow,o2To=o2,airDelta=0,desired=null, saved=0,rsFuel=0;
      if(!o2Untrusted && isFinite(airNow)){
        if(o2LowAlert) desired=Math.max(2.5,o2LowLim+0.8);
        else if(o2Measured && !scLowAlert && !scAssumed && o2>p.o2t+0.05){
          desired=Math.max(o2LowLim,p.o2t,o2-Math.max(0,(guard-peakF)/O2_TST));
        }
        if(H.number(desired)){
          var candidate=H.airTarget(airNow,desired,basis);
          if(H.number(candidate) && (o2LowAlert?candidate>airNow:candidate<airNow)){
            airTo=candidate; airDelta=airTo-airNow; o2To=H.oxygen(airTo,basis);
          }
        }
      }
      if(airDelta<0 && m.stackTempLive){
        saved=-airDelta*1.293*m.cpFlueStack*(m.stackTemp-25)/1e6/ETA_ECON;
        rsFuel=saved*rsPerGcal;
      }
      var ec = noDcs ? { dSlip:NaN, feedKg:NaN, feedRs:NaN, fuelGcal:NaN, fuelRs:NaN, ogLostGcal:NaN, net:NaN } : econ(dc.AB, dc.CD); /* conservation-strict: burner redistribution keeps total fired duty constant; feed & fuel economics follow fuel-controller setpoint change (dc) */
      var safetyForced = !!(why.AB === "TST" || why.CD === "TST");
      var airEffect=airDelta ? O2_TST*(o2-o2To) : 0;
      var TF=T1.map(function(t,i){return isFinite(t)?t+g*(i<30?dc.AB:dc.CD)+airEffect:null;});
      var current=H.stats(sample.t,LIM), predicted=H.stats(TF,LIM);
      var slipAfter=(!scAssumed && isFinite(slip0) && isFinite(cot.AB) && isFinite(cot.CD)) ?
        slip0*mixF(cot.AB+burn.AB+dc.AB,cot.CD+burn.CD+dc.CD)/mixF(cot.AB,cot.CD) : null;
      var ng=swingFuel==="ng", fuel0=ng?(kp.fuelNg?kp.fuelNg.cur:NaN):(kp.fuelNap?Math.max(0,kp.fuelNap.cur-500):NaN);
      var ncv=m && (ng?m.ngNCV:m.naphthaNCV);
      var fuelDelta=ncv>0 && isFinite(ec.fuelGcal)?Math.round((ec.fuelGcal-saved)*1e6/ncv):NaN;
      /* Heat moved to lower (outlet) rows raises average COT at the same fuel, so fuel can be cut to hold COT; heat
         moved up needs extra fuel. The gain is not proven on the plant: it never enters fuel.to, parts or rsCash.
         low = heat the predicted flue temperature change can supply, high = the 0.35 burner-to-COT share. */
      var heatShift=null, hu=fo.px && fo.px.heatUnit;
      if(hu && pl.p.burn && sample.map && (pl.p.actions || []).length && ncv>0 && Math.abs(pl.p.burn.avg)>=0.1){
        var q0=pl.p.sideQc0, q1=pl.p.sideQc1, qs=pl.p.sideQ0, sign=pl.p.burn.avg>0 ? 1 : -1;
        var high=Math.abs(hu.gcal*(q1.AB+q1.CD-q0.AB-q0.CD)/(qs.AB+qs.CD));
        var flueGcal=m.flueGasKgh*m.cpFlueExit*-(pl.p.flueShift || 0)/1e6*sign, low=H.number(flueGcal) ? Math.min(high,Math.max(0,flueGcal)) : 0;
        heatShift={cot:pl.p.burn.avg,fuelLow:-sign*low*1e6/ncv,fuelHigh:-sign*high*1e6/ncv,rsLow:sign*low*rsPerGcal,rsHigh:sign*high*rsPerGcal,trial:true};
      }
      // Header redistribution changes pressure, not commanded net fuel flow.
      var fuel={tag:ng?"FIC-6311":"FI-6301",unit:ng?"Nm³/h":"kg/h",from:fuel0,to:fuel0+fuelDelta,delta:fuelDelta};
      var record={model:MODEL_VER,v:3,mode:"information",issued:false,issuedAt:null,input:input,limit:LIM,
        forecast:fo.forecast,current:current,predicted:predicted,scenario:TF,finalMap:pl.p.finalMap,askMoves:pl.p.actions || [],
        swingFuel:swingFuel,feedMode:feedMode,feed0:feedNow,peak0:current.peak,peak1:predicted.peak,slip0:slip0,slip1:slipAfter,
        heatShift:heatShift,stepPeak:pl.p.stepPeaks || [],burn:burn,dc:dc,airEffect:airEffect,bed1:bedF,flue1:kp.flue ? kp.flue.cur+pl.p.flueShift+window.__foBedFit.fluePerCot*avgDc : null,
        tip:kp.tipOg ? kp.tipOg.cur*pl.p.ogK : null,tipK:pl.p.tipK,kinetics:scAssumed ? null : smrKin,
        fuel:fuel,cot:{a0:cot.AB,c0:cot.CD,a1:cot.AB+burn.AB+dc.AB,c1:cot.CD+burn.CD+dc.CD},
        o2:{from:o2,to:o2To,source:source,untrusted:o2Untrusted,lowO2:o2LowAlert,lowCalc:o2LowCalc,measured:o2Measured,sampleAt:o2Measured?kp.o2Lab.at:null,calc:m && m.o2SoftValid?H.oxygen(airNow,m.airBasis):null,airNow:airNow,airTo:airTo,airDelta:airDelta},
        sc:{val:scLive,low:scLowAlert,min:scMinLim,source:m && m.scSource || "calculated",calc:m && H.number(m.scCalc) ? m.scCalc : null},dcs:!noDcs,burners:sample.map?"rec":"nr",safetyForced:safetyForced};
      if(!sample.map){record.askMoves=[]; record.finalMap=null;}
      record.reasons=H.check(record,record.finalMap);
      if(scAssumed) record.reasons.push("Kinetics unavailable");
      if(safetyForced) record.reasons.push("Tube protection");
      if(kp.tipNg && kp.tipNg.cur*pl.p.tipK*pl.p.tipK>pos(p.tipNg)) record.reasons.push("NG tip pressure");
      if(kp.tipNap && kp.tipNap.cur*pl.p.tipK*pl.p.tipK>pos(p.tipNap)) record.reasons.push("Naphtha tip pressure");
      var ok=!record.reasons.length && !safetyForced && !noDcs && [ec.feedRs,ec.fuelRs,rsFuel].every(H.number);
      record.parts=ok?{feed:ec.feedRs,fuel:-ec.fuelRs,air:rsFuel}:{feed:0,fuel:0,air:0};
      record.rsCash=record.parts.feed+record.parts.fuel+record.parts.air;
      record.cashEligible=ok;
      record.fingerprint=H.fingerprint(record);
      return JSON.parse(JSON.stringify(record));
  };
  function surveyList(){
    return (typeof cuboidGetSortedTempEntries==="function"?cuboidGetSortedTempEntries():[]).filter(function(e){
      return e && H.time(e.dt)<=Date.now();
    }).slice().sort(function(a,b){return H.time(b.dt)-H.time(a.dt);});
  }
  function db(){return JSON.parse(localStorage.getItem("auraLedgerV2") || "null");}
  function selected(){var all=surveyList();return window.__auraSurveyDt || (all[0] && all[0].dt);}
  function show(dt,row,whatIf){
    window.__auraLastRun={dt:dt,v2:row || {},whatIf:!!whatIf,isHist:true,rsH:0};
    window.__auraExtras={isHistorical:true};
    window.auraRenderLedger();
    if(window.renderAdjustmentFromOptimiser) window.renderAdjustmentFromOptimiser();
  }
  function runOne(dt){
    var all=surveyList(),at=H.time(dt),entry=all.filter(function(e){return e.dt===dt;})[0];
    if(!entry) return Promise.reject(new Error("Missing survey"));
    window.__foAt=at;window.__foNextAt=null;window.__foIsHistorical=true;window.__furnaceOptLast=null;
    var earlier=all.filter(function(e){return H.time(e.dt)<at;}).map(cuboidAiBuildProfileFromEntry).filter(Boolean);
    return Promise.resolve(window.furnaceOptRun(cuboidAiBuildProfileFromEntry(entry),earlier)).then(function(){
      var fo=window.__furnaceOptLast;
      if(!fo || fo.surveyDt!==dt) throw new Error("Incomplete calculation for "+dt);
      var r=H.evaluate(fo);
      if(r.reasons.indexOf("Action reconstruction failed")>=0 && fo.survey.map) throw new Error("Invalid action export");
      r.calculatedAt=Date.now();r.prospective=false;
      return r;
    });
  }
  function failed(e){console.warn("[Advisor]",e);status("Unsaved · "+e.message);}
  window.triggerAuraOptimizer=function(opt){
    if(building || !window.__sharedKvReady) return;
    window.auraFillSurveys();
    var dt=selected(), ledger=db(); if(!dt || !ledger) return;
    if(!opt || !opt.whatIf){
      if(window.__auraLastRun && window.__auraLastRun.whatIf && window.__auraLastRun.dt===dt) return;
      show(dt,ledger.rows[dt]);return;
    }
    building=true; status("Calculating scenario…");
    Promise.resolve().then(function(){return runOne(dt);}).then(function(row){
      if(dt===selected()) show(dt,row,true);
      status("What-if only · original preserved");
    }).catch(failed).then(function(){building=false;});
  };
  window.auraRenderLedger=function(){
    if(!window.__sharedKvReady || !H.view) return;
    var dt=selected(), ledger=db(), lr=window.__auraLastRun;
    if(!dt || !ledger) return;
    if(!lr || lr.dt!==dt || !lr.whatIf) window.__auraLastRun={dt:dt,v2:ledger.rows[dt] || {},isHist:true};
    if(window.v3AdvisorRender) window.v3AdvisorRender();
    else H.view.classic();
  };
  window.auraFillSurveys = function(){ var sel = document.getElementById("auraSurveySel"); if(!sel) return; var l = surveyList(), cur = window.__auraSurveyDt || "";
    if(cur && !l.some(function(x){ return String(x.dt) === cur; })){ cur = ""; window.__auraSurveyDt = null; }
    sel.innerHTML = '<option value="">Latest saved' + (l[0] ? " · " + esc(String(l[0].dt).replace("T", " ").slice(0, 16)) : "") + '</option>' + l.slice(1).map(function(x){ var v = String(x.dt); return '<option value="' + esc(v) + '">' + esc(v.replace("T", " ").slice(0, 16) + (x.shift ? " · " + x.shift : "")) + '</option>'; }).join("");
    sel.value = l[0] && cur === String(l[0].dt) ? "" : cur; };
  window.auraPickSurvey=function(v){
    if(window.__auraLedgerExplicit) return;
    status("");
    window.__auraSurveyDt=v || null;
    var dt=selected(), ledger=db();
    if(ledger && dt) show(dt,ledger.rows[dt]);
  };
  function admin(){return !!(window.hguAdminUnlocked && window.hguAdminUnlocked());}
  function sync(explicit){
    if(!explicit || building || !window.__sharedKvReady || !admin()) return;
    var ledger=db(), dates=surveyList().reverse().map(function(e){return e.dt;});
    if(!ledger || !ledger.rows || !dates.length) return;
    if(Number(String(ledger.model || "").split("-v")[1])>181){status("Newer version in use · refresh");return;}
    if(dates.some(function(dt,j){return j>0 && H.time(dt)===H.time(dates[j-1]);})){status("Duplicate shift times · review");return;}
    var work=dates;
    if(!work.length) return;
    var pending={}, i=0, button=document.getElementById("btnRebuildAuraLedgerV2");
    building=true;window.__auraLedgerMode=true;window.__auraLedgerExplicit=explicit;window.__auraLedgerRebuilding=true;
    if(button) button.disabled=true;
    function progress(txt){ var el=document.getElementById("auraStatus"); if(el) el.textContent=txt; var note=document.getElementById("hguAdminProgress");if(note) note.textContent=txt; }
    function next(){
      if(explicit && !admin()) throw new Error("Unlock Admin Settings first");
      if(i===work.length){
        return H.store.revision(pending,typeof getLoggedInEmpId==="function"?getLoggedInEmpId():"");
      }
      var dt=work[i++];
      progress((explicit?"Revising ":"Appending ")+i+"/"+work.length);
      return runOne(dt).then(function(row){
        pending[dt]=row;
        return new Promise(function(resolve){setTimeout(resolve,0);}).then(next);
      });
    }
    function done(){
      building=window.__auraLedgerMode=window.__auraLedgerRebuilding=window.__auraLedgerExplicit=false;
      if(button) button.disabled=false;
      window.__furnaceOptLast=null;
    }
    return Promise.resolve().then(next).then(function(){
      done();progress(explicit?"Revision saved · originals preserved":"New shifts saved");
      return window.sharedKvPull().then(function(){window.triggerAuraOptimizer();});
    }).catch(function(e){done();failed(e);progress("Unsaved · "+e.message);});
  }
  window.auraRebuildLedgerV2=function(){
    if(!admin()){status("Unlock Console → Admin Settings (PIN)");return;}
    return sync(true);
  };
  // The server owns automatic append. Browser operations only refresh or save separate admin revisions.
  window.auraAutoSyncLedger=function(){if(window.sharedKvPull) return window.sharedKvPull();};
  function auto(){
    if(document.hidden || building || !document.getElementById("auraReformerWidget") || !window.__sharedKvReady) return;
    window.triggerAuraOptimizer();
  }
  setTimeout(auto,7000);setInterval(auto,900000);
})();

/* ---------- Tube life usage: life used per peep hole (4 tubes each) since dynamic Tube Replacement Date (default 4 Sep 2026), survey by survey.
   Paralloy H39 WM (14.35 mm, 22 kg/cm2g) · Licensor API 530 Larson-Miller basis: 970 °C = 100,000 h, C = 20. ---------- */
(function(){
  var DEFAULT_START_DATE = "2026-09-04", LIFE = 100000, C = 20, PER_PH = 4;
  function getLim(){ return typeof window.tstLimit === "function" ? window.tstLimit() : 970; }
  function getP(){ return 1243.15*25; }
  function getTubeStartStr(){
    try{
      var saved = JSON.parse(localStorage.getItem("tubeLifeInputsV1") || "null");
      if(saved && saved.serviceStart && /^\d{4}-\d{2}-\d{2}$/.test(saved.serviceStart)){
        return saved.serviceStart;
      }
    }catch(e){}
    return DEFAULT_START_DATE;
  }
  function getStartMs(){ return Date.parse(getTubeStartStr() + "T00:00:00+05:30") || Date.parse(DEFAULT_START_DATE + "T00:00:00+05:30"); }
  function getStartShortLabel(){
    var d = new Date(getStartMs());
    return d.toLocaleDateString("en-GB", { day:"numeric", month:"short" });
  }
  function getStartFullLabel(){
    var d = new Date(getStartMs());
    return d.toLocaleDateString("en-GB", { day:"numeric", month:"short", year:"numeric" });
  }
  function getTubeRs(){
    try{
      var p = JSON.parse(localStorage.getItem("auraPricesV1") || "{}");
      if(p && Number(p.retube) > 0) return Number(p.retube) * 1e7 / 240;
    }catch(e){}
    return 1800000;
  }
  window.tluSetReplacementDate = function(dateStr){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ""))) return;
    try{
      var saved = JSON.parse(localStorage.getItem("tubeLifeInputsV1") || "{}") || {};
      saved.serviceStart = dateStr;
      localStorage.setItem("tubeLifeInputsV1", JSON.stringify(saved));
      localStorage.setItem("tubeLifeInputsV1_at", String(Date.now()));
      fetch("/api/sb/rest/v1/app_settings?on_conflict=key", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Prefer": "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify([{ key: "tube_life_inputs", value: saved, updated_at: new Date().toISOString() }])
      }).catch(function(){});
    }catch(e){}
    try{ if(typeof window.tubeLifeUsageRender === "function") window.tubeLifeUsageRender(); }catch(e){}
    try{ if(typeof window.tubeLifeRun === "function") window.tubeLifeRun(true); }catch(e){}
  };
  function tr(T){ return Math.pow(10, Math.min(12, getP() / (T + 273.15) - C)); } /* rupture hours at T */
  var Z = [["abBot","AB Bottom"],["abTop","AB Top"],["cdBot","CD Bottom"],["cdTop","CD Top"]];
  function isNum(v){ return v !== null && v !== undefined && v !== "" && typeof v !== "boolean" && isFinite(Number(v)); }
  function f(v, d){ return isNum(v) ? Number(v).toLocaleString("en-IN", { minimumFractionDigits:d || 0, maximumFractionDigits:d || 0 }) : "—"; }
  function esc(s){ return String(s == null ? "" : s).replace(/[&<>"]/g, function(c){ return { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]; }); }
  function money(v){ var a = Math.abs(v); return "₹ " + (a >= 1e7 ? f(a / 1e7, 2) + " Cr" : a >= 1e5 ? f(a / 1e5, 2) + " L" : f(a, 0)); }
  function med(a){ a = a.filter(isFinite).slice().sort(function(x, y){ return x - y; }); return a.length ? a[Math.floor(a.length / 2)] : NaN; }
  function tms(dt){ var t = Date.parse(String(dt).replace(" ", "T") + (/[+Z]/.test(String(dt).slice(10)) ? "" : "+05:30")); return isFinite(t) ? t : NaN; }
  function temps(e){
    var p=cuboidAiBuildProfileFromEntry(e);
    if(!p) return null;
    var a=window.HGU.profile(p).t.map(function(t){return t===null?NaN:t;});
    return a.some(isFinite)?a:null;
  }
  function compute(){ var START = getStartMs(), TUBE_RS = getTubeRs(); var L = []; try{ L = cuboidGetSortedTempEntries() || []; }catch(e){}
    var nowT = Date.now(); L = L.filter(function(e){ var t = e && e.dt ? tms(e.dt) : NaN; return isFinite(t) && t <= nowT; /* a survey stamped later than now has not happened yet */ }).sort(function(a, b){ return tms(a.dt) - tms(b.dt); });
    var S = L.map(function(e){ return { e:e, t:tms(e.dt), T:temps(e) }; }).filter(function(x){ return x.T; });
    var first = S.filter(function(x){ return x.t >= START; })[0]; if(!first) return null;
    var prev = S.filter(function(x){ return x.t < START; }).pop(); var seq = S.filter(function(x){ return x.t >= START; });
    var used = new Array(60).fill(0), rows = [], hist = [], now = Date.now();
    seq.forEach(function(x, i){ var t0 = Math.max(START, x.t), t1 = Math.min(x.t+28800000,now, i + 1 < seq.length ? seq[i + 1].t : now); var h = Math.max(0, (t1 - t0) / 3600000); if(!(h > 0)) return;
      var du = x.T.map(function(T){ return isFinite(T) ? h / tr(T) : 0; }); du.forEach(function(d, k){ used[k] += d; });
      var wk = 0; du.forEach(function(d, k){ if(d > du[wk]) wk = k; }); var sum = du.reduce(function(a, b){ return a + b; }, 0);
      rows.push({ dt:x.lead ? "Startup" : x.e.dt, shift:x.lead ? "" : x.e.shift, h:h, avg:sum / 60, worst:wk, worstD:du[wk], rs:sum * PER_PH * TUBE_RS, peak:Math.max.apply(null, x.T.filter(isFinite)) });
      hist.push({ t0:t0, t:t1, u:used.slice(), T:x.T.slice() }); });
    if(!hist.length) return null;
    var Tl = seq[seq.length - 1].T, rate = Tl.map(function(T){ return isFinite(T) ? 1 / tr(T) : 0; }); /* fraction per hour now */
    return { used:used, rows:rows, hist:hist, rate:rate, Tl:Tl, last:seq[seq.length - 1] }; }
  function lbl(k){ return Z[Math.floor(k / 15)][1] + " PH" + (k % 15 + 1); }
  function col(p){ var x = Math.max(0, Math.min(1, p)); var r = Math.round(52 + x * (248 - 52)), g = Math.round(211 - x * (211 - 113)), b = Math.round(153 - x * (153 - 113)); return "rgb(" + r + "," + g + "," + b + ")"; }
  var FIL = { ch:"AB", lv:"both", ph:0 }, LAST = null;
  window.tluFilter = function(k, v){ FIL[k] = k === "ph" ? Number(v) : v; drawPair(); };
  function drawPair(){ var box = document.getElementById("tluPair"); if(!box || !LAST) return; var R = LAST, H = R.hist, u = R.used;
    var zis = (FIL.ch === "AB" ? [0, 1] : [2, 3]).filter(function(zi){ return FIL.lv === "both" || (FIL.lv === "bot" ? zi % 2 === 0 : zi % 2 === 1); });
    var ks = []; zis.forEach(function(zi){ for(var i = 0; i < 15; i++) if(!FIL.ph || FIL.ph === i + 1) ks.push(zi * 15 + i); });
    var hot = ks.slice().sort(function(a, b){ return u[b] - u[a]; }).slice(0, 3), cols = ["#f87171","#fb923c","#a78bfa"];
    var START = getStartMs(), startShort = getStartShortLabel();
    var W = 520, Hh = 220, t0 = START, t1 = H[H.length - 1].t, X = function(t){ return 44 + (t - t0) / Math.max(1, t1 - t0) * (W - 54); };
    function svg(isT){ var vals = []; ks.forEach(function(k){ H.forEach(function(p){ vals.push(isT ? p.T[k] : p.u[k] * 100); }); }); vals = vals.filter(isFinite);
      var LIM_CUR = getLim(), lo = isT ? Math.min(Math.min.apply(null, vals), 940) - 5 : 0, hi = isT ? Math.max(Math.max.apply(null, vals), LIM_CUR) + 5 : Math.max(Math.max.apply(null, vals), 1e-6);
      var Y = function(v){ return Hh - 22 - (v - lo) / Math.max(1e-9, hi - lo) * (Hh - 34); };
      var out = '<svg viewBox="0 0 ' + W + ' ' + Hh + '" style="width:100%;height:' + Hh + 'px">';
      [0, 0.5, 1].forEach(function(q){ var v = lo + q * (hi - lo); out += '<line x1="44" x2="' + (W - 10) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" stroke="rgba(148,163,184,.18)"/><text x="2" y="' + (Y(v) + 4).toFixed(1) + '" class="tlu-ax">' + (isT ? f(v, 0) : f(v, 2) + "%") + '</text>'; });
      if(isT) out += '<line x1="44" x2="' + (W - 10) + '" y1="' + Y(LIM_CUR).toFixed(1) + '" y2="' + Y(LIM_CUR).toFixed(1) + '" stroke="#ef4444" stroke-dasharray="5 4"/><text x="' + (W - 70) + '" y="' + (Y(LIM_CUR) - 4).toFixed(1) + '" class="tlu-ax" style="fill:#ef4444;opacity:1">limit ' + LIM_CUR + '</text>';
      var order = ks.filter(function(k){ return hot.indexOf(k) < 0; }).concat(hot.slice().reverse());
      order.forEach(function(k){ var hi3 = hot.indexOf(k), c = hi3 >= 0 ? cols[hi3] : "rgba(148,163,184,.45)", w = hi3 >= 0 || ks.length === 1 ? 2.2 : 1.1, pts = [];
        if(isT) H.forEach(function(p){ if(isFinite(p.T[k])){ pts.push(X(p.t0).toFixed(1) + "," + Y(p.T[k]).toFixed(1)); pts.push(X(p.t).toFixed(1) + "," + Y(p.T[k]).toFixed(1)); } });
        else { pts.push(X(t0).toFixed(1) + "," + Y(0).toFixed(1)); H.forEach(function(p){ pts.push(X(p.t).toFixed(1) + "," + Y(p.u[k] * 100).toFixed(1)); }); }
        out += '<polyline fill="none" stroke="' + c + '" stroke-width="' + w + '" points="' + pts.join(" ") + '"><title>' + esc(lbl(k)) + ' · used ' + f(u[k] * 100, 3) + ' % · Last TST ' + f(R.Tl[k], 0) + ' °C</title></polyline>'; });
      out += '<text x="44" y="' + (Hh - 5) + '" class="tlu-ax">' + esc(startShort) + '</text><text x="' + (W - 54) + '" y="' + (Hh - 5) + '" class="tlu-ax">' + new Date(t1).toLocaleDateString("en-GB", { day:"2-digit", month:"short" }) + '</text></svg>';
      return out; }
    var leg = hot.map(function(k, j){ return '<span><i style="background:' + cols[j] + '"></i>' + esc(lbl(k)) + ' ' + f(u[k] * 100, 2) + '%</span>'; }).join("") + (ks.length > 3 ? '<span><i style="background:rgba(148,163,184,.6)"></i>other ' + (ks.length - 3) + ' peep holes (hover a line)</span>' : '');
    box.innerHTML = '<div class="tlu-g"><div><div class="tlu-s">Cumulative life used (%)</div>' + svg(false) + '</div><div><div class="tlu-s">TST at each survey (°C)</div>' + svg(true) + '</div></div><div class="tlu-lg">' + leg + '</div>'; }
  function render(){ var host0 = document.getElementById("tubeLifeUsage"); if(!host0){ var tc = document.getElementById("tube-life-card"); if(!tc) return; tc.insertAdjacentHTML("beforebegin", '<div id="tubeLifeUsage"></div>'); host0 = document.getElementById("tubeLifeUsage"); }
    /* merged panel: usage on top, the creep design basis card folded inside (hidden until opened) */
    if(!document.getElementById("tluMain")){ host0.innerHTML = '<div class="tlu"><div id="tluMain"></div><details id="tluDesign"><summary>Tube design basis (creep) · TMT limit, hoop stress, design inputs</summary></details></div>'; }
    var dz = document.getElementById("tluDesign"), tcard = document.getElementById("tube-life-card"); if(dz && tcard && tcard.parentNode !== dz) dz.appendChild(tcard);
    var host = { set innerHTML(h){ document.getElementById("tluMain").innerHTML = h.replace(/^<div class="tlu">/, "").replace(/<\/div>$/, ""); } };
    var START = getStartMs(), TUBE_RS = getTubeRs(), startShort = getStartShortLabel(), startFull = getStartFullLabel(), startVal = getTubeStartStr();
    var datePickerHtml = '<label style="display:inline-flex;align-items:center;gap:6px;margin-left:10px;font-size:11.5px;font-weight:600;">Tube Replaced: <input type="date" id="tluStartDate" value="' + esc(startVal) + '" onchange="window.tluSetReplacementDate(this.value)" style="background:rgba(15,23,42,.65);color:inherit;border:1px solid rgba(148,163,184,.4);border-radius:6px;padding:2px 6px;font-size:11.5px;"></label>';
    var R = compute(); LAST = R; if(!R){ host.innerHTML = '<div class="tlu"><div class="tlu-h">Tube life usage ' + datePickerHtml + '</div><div class="tlu-n">No TST survey since tube replacement (' + esc(startFull) + ') yet.</div></div>'; return; }
    var u = R.used, avg = u.reduce(function(a, b){ return a + b; }, 0) / 60, wk = 0; u.forEach(function(v, k){ if(v > u[wk]) wk = k; });
    var yrs = function(k){ return R.rate[k] > 0 ? (1 - u[k]) / R.rate[k] / 8760 : Infinity; };
    var rsDay = R.rate.reduce(function(a, b){ return a + b; }, 0) * 24 * PER_PH * TUBE_RS;
    var maxU = Math.max.apply(null, u.concat([1e-9]));
    /* The fastest measured location can differ from the cumulative worst location. */
    var fast = R.rate.map(function(v, k){ return [v, k]; }).filter(function(x){
      return isFinite(R.Tl[x[1]]);
    }).sort(function(a, b){ return b[0] - a[0]; }).slice(0, 6);
    var tiles = '<div class="tlu-t"><div><span>Last survey · worst life rate</span><b>' +
      (fast.length ? f(fast[0][0] * 100000, 2) + ' h life / op. h' : '—') +
      '</b><i>' + (fast.length ? esc(lbl(fast[0][1])) : 'No readings') + '</i></div>'
      + '<div><span>Cumulative · worst peep hole</span><b>' + f(u[wk] * 100, 3) + ' % used</b><i>' + esc(lbl(wk)) + ' · since ' + esc(startShort) + '</i></div>'
      + '<div><span>Cumulative · furnace average</span><b>' + f(avg * 100, 3) + ' % used</b><i>since ' + esc(startShort) + '</i></div></div>';
    var wear = '<details><summary>Engineering · Non-cash wear equivalents</summary><p>Estimated wear at last survey rates · ' +
      money(rsDay) + '/day across measured locations. Replacement basis ' + money(TUBE_RS) +
      ' per tube. Excluded from cash savings.</p><table class="tlu-tb"><tr><th>Location</th><th>Non-cash wear per day</th></tr>' +
      fast.map(function(x){
        return '<tr><td>' + esc(lbl(x[1])) + '</td><td>' + money(x[0] * 24 * PER_PH * TUBE_RS) + '</td></tr>';
      }).join("") + '</table></details>';
    var hm = '<div class="tlu-hm">' + Z.map(function(z, zi){ var c = ""; for(var i = 0; i < 15; i++){ var k = zi * 15 + i; c += '<div class="tlu-c" style="background:' + col(u[k] / maxU) + '" title="' + esc(lbl(k)) + ': ' + f(u[k] * 100, 3) + ' % used since ' + esc(startShort) + ' · Last TST ' + f(R.Tl[k], 0) + ' °C"><b>' + (i + 1) + '</b><small>' + f(u[k] * 100, 2) + '%</small></div>'; } return '<div class="tlu-r"><span>' + z[1] + '</span>' + c + '</div>'; }).join("") + '<div class="tlu-n">Cumulative since ' + esc(startShort) + ' · % used · Green lowest, red highest</div></div>';
    /* chart: cumulative % used, top 5 + average */
    var top = u.map(function(v, k){ return [v, k]; }).sort(function(a, b){ return b[0] - a[0]; }).slice(0, 5).map(function(x){ return x[1]; });
    var H = R.hist, W = 640, Hh = 170, t0 = START, t1 = H[H.length - 1].t, ymax = Math.max.apply(null, H.map(function(p){ return Math.max.apply(null, top.map(function(k){ return p.u[k]; })); }).concat([1e-9]));
    var X = function(t){ return 40 + (t - t0) / Math.max(1, t1 - t0) * (W - 50); }, Y = function(v){ return Hh - 20 - v / ymax * (Hh - 30); };
    var cols = ["#f87171","#fb923c","#fbbf24","#a78bfa","#60a5fa"];
    var lines = top.map(function(k, j){ return '<polyline fill="none" stroke="' + cols[j] + '" stroke-width="2" points="' + [X(t0) + "," + Y(0)].concat(H.map(function(p){ return X(p.t).toFixed(1) + "," + Y(p.u[k]).toFixed(1); })).join(" ") + '"/>'; }).join("")
      + '<polyline fill="none" stroke="#94a3b8" stroke-dasharray="4 3" stroke-width="2" points="' + [X(t0) + "," + Y(0)].concat(H.map(function(p){ return X(p.t).toFixed(1) + "," + Y(p.u.reduce(function(a, b){ return a + b; }, 0) / 60).toFixed(1); })).join(" ") + '"/>';
    var ax = '<text x="4" y="14" class="tlu-ax">' + f(ymax * 100, 3) + ' %</text><text x="4" y="' + (Hh - 20) + '" class="tlu-ax">0</text><text x="40" y="' + (Hh - 4) + '" class="tlu-ax">' + esc(startShort) + '</text><text x="' + (W - 60) + '" y="' + (Hh - 4) + '" class="tlu-ax">' + new Date(t1).toLocaleDateString("en-GB", { day:"2-digit", month:"short" }) + '</text>';
    var leg = top.map(function(k, j){ return '<span><i style="background:' + cols[j] + '"></i>' + esc(lbl(k)) + '</span>'; }).join("") + '<span><i style="background:#94a3b8"></i>Furnace average</span>';
    var chart = '<div class="tlu-ch"><svg viewBox="0 0 ' + W + ' ' + Hh + '" preserveAspectRatio="none" style="width:100%;height:' + Hh + 'px">' + ax + lines + '</svg><div class="tlu-lg">' + leg + '</div></div>';
    /* focus: fastest life use now */
    var focus = '<table class="tlu-tb"><tr><th>Peep hole</th><th>Last TST</th><th>Used so far</th><th>Years at last TST</th><th>h life / op. h</th><th>Burners facing</th></tr>' + fast.map(function(x){ var k = x[1], zi = Math.floor(k / 15), ph = k % 15 + 1, walls = zi < 2 ? "A / B" : "C / D", rowsTxt = zi % 2 ? "rows 4–6" : "rows 1–3";
      return '<tr><td>' + esc(lbl(k)) + '</td><td>' + f(R.Tl[k], 0) + ' °C</td><td>' + f(u[k] * 100, 3) + ' %</td><td>' + (isFinite(yrs(k)) ? f(Math.min(99, yrs(k)), 1) : "—") + '</td><td>' + f(x[0] * 100000, 2) + '</td><td>' + walls + ' · ' + rowsTxt + ' · B' + Math.max(1, ph - 1) + '–B' + Math.min(15, ph + 1) + '</td></tr>'; }).join("") + '</table><div class="tlu-n">Burners shown for location only. Check Advisor holds and site procedures.</div>';
    var tbl = '<details><summary>Per survey (life used in each interval)</summary><div class="tlu-sc"><table class="tlu-tb"><tr><th>Survey</th><th>Hours</th><th>Peak TST</th><th>Avg life used</th><th>Worst peep hole</th><th>Non-cash wear equivalent (₹)</th></tr>' + R.rows.slice().reverse().map(function(r){ return '<tr><td>' + esc(String(r.dt).replace("T", " ").slice(0, 16)) + (r.shift ? " · " + esc(r.shift) : "") + '</td><td>' + f(r.h, 1) + '</td><td>' + f(r.peak, 0) + ' °C</td><td>' + f(r.avg * 100, 4) + ' %</td><td>' + esc(lbl(r.worst)) + ' ' + f(r.worstD * 100, 4) + ' %</td><td>' + money(r.rs) + '</td></tr>'; }).join("") + '</table></div></details>';
    function sel(k, opts){ return '<select onchange="window.tluFilter(\'' + k + '\', this.value)">' + opts.map(function(o){ return '<option value="' + o[0] + '"' + (String(FIL[k]) === String(o[0]) ? " selected" : "") + '>' + o[1] + '</option>'; }).join("") + '</select>'; }
    host.innerHTML = '<div class="tlu"><div class="tlu-h">Tube life usage <small>API 530 · Paralloy H39 WM · 970 °C = 100,000 h</small>' + datePickerHtml + '</div>' + tiles + '<div class="tlu-s">Cumulative life used by peep hole</div>' + hm + '<div class="tlu-f"><b>Per peep hole over time</b>' + sel("ch", [["AB","AB chamber"],["CD","CD chamber"]]) + sel("lv", [["both","Bottom + Top"],["bot","Bottom"],["top","Top"]]) + sel("ph", [[0,"All peep holes"]].concat([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15].map(function(n){ return [n, "PH " + n]; }))) + '</div><div id="tluPair"></div><div class="tlu-s">Highest measured rates at last survey</div>' + focus + tbl + wear + '</div>'; drawPair(); }
  var css = '#tubeLifeUsage .tlu{margin:0 0 14px;padding:12px 14px;border-radius:14px;border:1px solid rgba(248,113,113,.3);background:rgba(15,23,42,.55);color:#e2e8f0;font-size:13px}'
    + 'body.light-theme #tubeLifeUsage .tlu{background:#fff;color:#0f172a;border-color:rgba(220,38,38,.25)}'
    + '#tubeLifeUsage .tlu-h{font-weight:800;font-size:15px;margin-bottom:8px}#tubeLifeUsage .tlu-h small{font-weight:500;opacity:.7;font-size:11px;margin-left:6px}'
    + '#tubeLifeUsage .tlu-t{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-bottom:10px}#tubeLifeUsage .tlu-t div{padding:8px 10px;border-radius:10px;background:rgba(148,163,184,.08);display:flex;flex-direction:column}'
    + '#tubeLifeUsage .tlu-t span{font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;opacity:.7}#tubeLifeUsage .tlu-t b{font-size:20px}#tubeLifeUsage .tlu-t i{font-style:normal;font-size:11px;opacity:.7}'
    + '#tubeLifeUsage .tlu-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px}#tubeLifeUsage .tlu-s{font-weight:700;font-size:11.5px;letter-spacing:.05em;text-transform:uppercase;opacity:.75;margin:8px 0 6px}'
    + '#tubeLifeUsage .tlu-r{display:grid;grid-template-columns:74px repeat(15,1fr);gap:3px;margin-bottom:3px;align-items:center}#tubeLifeUsage .tlu-r>span{font-size:11px;opacity:.8}'
    + '#tubeLifeUsage .tlu-c{border-radius:5px;padding:3px 0;text-align:center;color:#0f172a;line-height:1.1}#tubeLifeUsage .tlu-c b{display:block;font-size:10px}#tubeLifeUsage .tlu-c small{font-size:9px}'
    + '#tubeLifeUsage .tlu-n{font-size:11px;opacity:.7;margin-top:4px}#tubeLifeUsage .tlu-ax{font-size:10px;fill:currentColor;opacity:.6}'
    + '#tubeLifeUsage .tlu-lg{display:flex;flex-wrap:wrap;gap:10px;font-size:11px;margin-top:4px}#tubeLifeUsage .tlu-lg i{display:inline-block;width:10px;height:3px;margin-right:4px;vertical-align:middle}'
    + '#tubeLifeUsage .tlu-tb{width:100%;border-collapse:collapse;font-size:12px}#tubeLifeUsage .tlu-tb th,#tubeLifeUsage .tlu-tb td{padding:4px 6px;border-bottom:1px solid rgba(148,163,184,.15);text-align:right;white-space:nowrap}#tubeLifeUsage .tlu-tb th:first-child,#tubeLifeUsage .tlu-tb td:first-child,#tubeLifeUsage .tlu-tb td:last-child,#tubeLifeUsage .tlu-tb th:last-child{text-align:left}'
    + '#tubeLifeUsage .tlu-f{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:14px 0 4px}#tubeLifeUsage .tlu-f b{font-size:12.5px;margin-right:4px}#tubeLifeUsage .tlu-f select{font-size:12px;padding:4px 8px;border-radius:8px;background:rgba(148,163,184,.12);color:inherit;border:1px solid rgba(148,163,184,.35)}'
    + '#tluDesign{margin-top:12px;border-top:1px solid rgba(148,163,184,.2);padding-top:8px}#tluDesign>summary{cursor:pointer;font-weight:700;font-size:13px}#tluDesign #tube-life-card{margin:10px 0 0 !important;box-shadow:none !important}#tluDesign #tube-life-card .tl-title,#tluDesign #tube-life-card .lx-eyebrow,#tluDesign #tube-life-card .tl-sub{display:none !important}#tluDesign #tube-life-card .tl-head{display:none !important}#tluDesign #tube-life-card::after{display:none !important}'
    + '#tubeLifeUsage .tlu-sc{max-height:260px;overflow:auto}#tubeLifeUsage details summary{cursor:pointer;font-size:12px;margin-top:8px;opacity:.85}#tubeLifeUsage .tlu-ch{overflow:hidden}';
  function boot(){ if(!document.getElementById("tlu-css")){ var st = document.createElement("style"); st.id = "tlu-css"; st.textContent = css; document.head.appendChild(st); } try{ render(); }catch(e){ console.warn("[TubeLifeUsage]", e); } }
  window.tubeLifeUsageRender = boot;
  window.tluRemainingAsOf = function(asOfMs){
    try{
      var START = getStartMs();
      var cutoff = isFinite(asOfMs) ? asOfMs : Date.now();
      var L = (cuboidGetSortedTempEntries() || []).filter(function(e){ var t = e && e.dt ? tms(e.dt) : NaN; return isFinite(t) && t <= cutoff; }).sort(function(a, b){ return tms(a.dt) - tms(b.dt); });
      var S = L.map(function(e){ return { e:e, t:tms(e.dt), T:temps(e) }; }).filter(function(x){ return x.T; });
      if(!S.length) return null;
      var seq = S.filter(function(x){ return x.t >= START; }), prev = S.filter(function(x){ return x.t < START; }).pop();
      if(!seq.length){ var lastT = S[S.length - 1].T; var rMin = Math.min.apply(null, lastT.filter(isFinite).map(function(T){ return tr(T); })); return { remYears: Math.min(99, rMin / 8760), usedWorst: 0 }; }
      var used = new Array(60).fill(0);
      var list=seq;
      list.forEach(function(x, i){ var t0 = Math.max(START, x.t), t1 = Math.min(x.t+28800000,cutoff, i + 1 < list.length ? list[i + 1].t : cutoff), h = Math.max(0, (t1 - t0) / 3600000);
        if(h > 0) x.T.forEach(function(T, k){ if(isFinite(T)) used[k] += h / tr(T); }); });
      var Tl = list[list.length - 1].T, minYrs = Infinity, maxUsed = 0;
      for(var k = 0; k < 60; k++){ if(used[k] > maxUsed) maxUsed = used[k]; if(isFinite(Tl[k])){ var yrs = Math.max(0, 1 - used[k]) * tr(Tl[k]) / 8760; if(yrs < minYrs) minYrs = yrs; } }
      return isFinite(minYrs) ? { remYears: Math.min(99, minYrs), usedWorst: maxUsed } : null;
    }catch(e){ return null; }
  };
  setTimeout(boot, 9000); setInterval(boot, 5 * 60000);
})();

/* ---------- Survey selector link (27 Nov 2026): dashboard Shift/Date filter <-> APC Advisor survey dropdown, both ways ---------- */
(function(){
  function list(){ try{ return (cuboidGetSortedTempEntries() || []).filter(function(e){ return e && e.dt; }).slice().sort(function(a, b){ return String(b.dt).localeCompare(String(a.dt)); }); }catch(e){ return []; } }
  document.addEventListener("change", function(ev){ var t = ev.target; if(!t || !t.id) return;
    if(t.id === "stack-cuboid-shift-select" || t.id === "stack-cuboid-date-input"){
      var sh = (document.getElementById("stack-cuboid-shift-select") || {}).value || "All", d = (document.getElementById("stack-cuboid-date-input") || {}).value || "";
      var L = list(), hit = (sh === "All" && !d) ? null : L.filter(function(e){ return (!d || String(e.dt).slice(0, 10) === d) && (sh === "All" || String(e.shift || "") === sh); })[0];
      if(hit === undefined) return; /* nothing saved for that shift/date: leave the advisor as it is */
      var sel = document.getElementById("auraSurveySel"), latest = L[0] && hit && String(hit.dt) === String(L[0].dt);
      if(sel) sel.value = (!hit || latest) ? "" : String(hit.dt);
      try{ window.auraPickSurvey(hit && !latest ? String(hit.dt) : null); }catch(e){}
    } else if(t.id === "auraSurveySel"){
      var v = t.value, L2 = list(), e = v ? L2.filter(function(x){ return String(x.dt) === v; })[0] : null;
      var ss = document.getElementById("stack-cuboid-shift-select"), di = document.getElementById("stack-cuboid-date-input");
      if(ss) ss.value = e ? (e.shift || "All") : "All"; if(di) di.value = e ? String(e.dt).slice(0, 10) : "";
      try{ if(typeof requestTwinCuboidFilterApply === "function") requestTwinCuboidFilterApply(90, true); }catch(x){}
    }
  }, true);
})();

/* ---------- One-time purge of legacy localStorage demo entries (2026-12-09) ---------- */
(function(){
  var FLAG = "auraDemoPurgedV1", VER = "20261209";
  try{
    if(localStorage.getItem(FLAG) === VER) return;
    var hadDemoSeed = !!localStorage.getItem("auraDemoSeed");
    ["auraDemoSeed", "auraLedgerV1", "auraPredV1", "auraPlanLogV1", "auraTicksV1"].forEach(function(k){
      try{ localStorage.removeItem(k); }catch(e){}
    });
    if(hadDemoSeed){
      var raw = localStorage.getItem("tempDataEntries");
      if(raw){
        var arr = JSON.parse(raw);
        if(Array.isArray(arr)){
          var kept = arr.filter(function(e){
            var dt = String((e && e.dt) || "");
            return !(dt >= "2026-11-20" && dt <= "2026-11-28");
          });
          localStorage.setItem("tempDataEntries", JSON.stringify(kept));
        }
      }
    }
    localStorage.setItem(FLAG, VER);
  }catch(e){}
})();
