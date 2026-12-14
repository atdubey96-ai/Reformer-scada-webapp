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

  function getWallSeverity(wall){
    return window.wallSeverity && window.wallSeverity[wall] ? String(window.wallSeverity[wall]).toLowerCase() : "normal";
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
    return "Healthy";
  }

  function maxSeverity(a, b){
    return severityRank(a) >= severityRank(b) ? String(a || "normal").toLowerCase() : String(b || "normal").toLowerCase();
  }

  function deriveWallSeverity(counts){
    var total = (counts.B || 0) + (counts.N || 0) + (counts.O || 0) + (counts.C || 0);
    if(!total) return "normal";
    var coldRatio = (counts.C || 0) / total;
    var activeStates = [counts.B || 0, counts.N || 0, counts.O || 0];
    var maxActive = Math.max.apply(null, activeStates);
    var minActive = Math.min.apply(null, activeStates);
    var gap = maxActive - minActive;
    if(coldRatio >= 0.5 || gap >= 24) return "critical";
    if(coldRatio >= 0.35 || gap >= 16) return "major";
    if(coldRatio >= 0.18 || gap >= 9) return "warning";
    return "normal";
  }

  function buildWallIssueCopy(wall, counts, severity){
    var active = (counts.B || 0) + (counts.N || 0) + (counts.O || 0);
    var cold = counts.C || 0;
    if(severity === "normal"){
      return active + " burners active and " + cold + " cold on Wall " + wall + ".";
    }
    if(cold >= 18){
      return cold + " burners are cold on Wall " + wall + ".";
    }
    return "Wall " + wall + " is showing " + getDominantStateLabel(counts).toLowerCase() + " dominance with " + cold + " cold burners.";
  }

  function buildWallActionCopy(wall, counts, severity){
    if(severity === "normal"){
      return "No immediate action required.";
    }
    if((counts.C || 0) >= 18){
      return "Review cold burners on Wall " + wall + " first.";
    }
    return "Open Wall " + wall + " and review burner states and openings.";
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
    var severity = maxSeverity(getWallSeverity(wall), deriveWallSeverity(counts));
    var issueCopy = buildWallIssueCopy(wall, counts, severity);
    var actionCopy = buildWallActionCopy(wall, counts, severity);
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
        title: "No immediate issues",
        copy: "All walls are stable and no active alarms are open."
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
      copy: alarms.length ? (alarms.length + " active alarms") : "No active alarms"
    });
    return list;
  }

  function buildWallIssueBanner(summary){
    if(!summary || summary.severity === "normal"){
      return buildBannerHtml("Stable wall view", "No wall imbalance is active on the selected wall.");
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
        : buildBannerHtml("Plant status looks stable", "No active alarms at the moment.", "good"))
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
      +   '<div class="m2-card-copy">Selected wall for quick actions and drilldown: ' + escapeHtml(state.wall) + '</div>'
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
      +   '<div class="m2-card-copy">Single-wall 2D monitoring is the core mobile surface for fast review.</div>'
      +   buildWallMatrixHtml(state.wall)
      +   '<div class="m2-chip-row" style="margin-top:14px;">'
      +     buildChipHtml("Both", counts.B)
      +     buildChipHtml("NG", counts.N)
      +     buildChipHtml("Off gas", counts.O)
      +     buildChipHtml("Cold", counts.C)
      +   '</div>'
      + '</div></section>'
      + '<section class="m2-card"><div class="m2-card-pad">'
      +   '<div class="m2-card-title">Status note</div>'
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
      { key:"N", label:"NG" },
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
      +   '<div class="m2-card-copy">Date = last logged day · Dash = missing · ! = monthly frequency alert</div>'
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
      +   '<div class="m2-card-title">Trend notes</div>'
      +   '<div class="m2-list" style="margin-top:14px;">'
      +     buildListItemHtml(currentMetric.label + " latest", getMetricLatestCopy(historyPoints, currentMetric))
      +     buildListItemHtml("History window", historyPoints.length ? (historyPoints.length + " recent samples from the plant feed") : "Waiting for live history")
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
      { value: "N", label: "NG only" },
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
          active.length ? "Alarm feed" : "No active alarms",
          active.length ? (counts.critical + " critical · " + counts.major + " major · " + counts.warning + " warning") : "All alarms are cleared.",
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
      +   '<div class="m2-alarm-copy">' + escapeHtml(getAlarmSummary(alarm)) + '</div>'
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
      +     '<div class="m2-sheet-copy">Current burner and cleaning status.</div>'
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
      +     '<div class="m2-sheet-copy">Shift, process values, and peep-hole readings.</div>'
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
      +     '<div class="m2-sheet-copy">Live mobile controls.</div>'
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
    return code === "B" ? "Both" : code === "N" ? "NG only" : code === "O" ? "Off gas" : "Cold";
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
          : "Install prompt not available yet. Open the browser menu and choose Install app or Add to Home screen.";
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
  var PK = "auraPricesV1", MODEL_VER = "scada-burner-v176";
  var FIELDS = { ng:"auraPriceNg", nap:"auraPriceNap", retube:"auraPriceRetube", o2t:"auraTargetO2", o2Low:"auraO2Low", scMin:"auraScMin", hours:"auraHours", tipNg:"auraTipNg", tipNap:"auraTipNap", tipOg:"auraTipOg", bedMin:"auraBedMin", slipMax:"auraSlipMax" };
  var DEF = { ng:38927, nap:45562, o2t:3.5, o2Low:1.5, scMin:2.8, psa2Unit:"nm3", o2Mode:"auto", swingFuel:"naphtha", slipMax:2.3, goLiveDate:"2026-09-05", hours:8000, bedMin:485, retube:43.2 }; /* retube: 240 tubes × ₹18 lakh */ /* NG 16-May-25, naphtha (EPP) current fortnight, ₹/MT */
  function loadP(){ var p = null; try{ p = JSON.parse(localStorage.getItem(PK) || "null"); }catch(e){ p = null; } p = p || {}; Object.keys(DEF).forEach(function(k){ if(p[k] == null) p[k] = DEF[k]; }); return p; }
  function liveIssueStart(){ var p = loadP(); var d = String(p.goLiveDate || "2026-09-05").slice(0, 10); return (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d : "2026-09-05") + "T00:00"; }
  function pos(v){ var n = Number(v); return v !== "" && v != null && isFinite(n) && n > 0 ? n : NaN; }
  function fill(){ var p = loadP(); Object.keys(FIELDS).forEach(function(k){ var el = document.getElementById(FIELDS[k]); if(el && isFinite(pos(p[k]))) el.value = p[k]; }); var om = document.getElementById("auraO2Mode"); if(om) om.value = p.o2Mode || "auto"; var sf = document.getElementById("auraSwingFuel"); if(sf) sf.value = p.swingFuel || "naphtha"; var pu = document.getElementById("auraPsa2Unit"); if(pu) pu.value = p.psa2Unit || "nm3"; var gl = document.getElementById("auraGoLiveDate"); if(gl) gl.value = String(p.goLiveDate || "2026-09-05").slice(0, 10); state(); }
  function state(){ var p = loadP(), miss = [];
    if(!isFinite(pos(p.retube))) miss.push("retube cost"); if(!isFinite(pos(p.tipNg)) || !isFinite(pos(p.tipNap))) miss.push("tip pressure limits");
    var el = document.getElementById("auraPriceState"); if(el) el.textContent = miss.length ? "· enter " + miss.join(", ") : ""; }
  window.auraSavePrices = function(){ var p = loadP(); Object.keys(FIELDS).forEach(function(k){ var el = document.getElementById(FIELDS[k]); if(el){ if(isFinite(pos(el.value))) p[k] = Number(el.value); else if(el.value === "") delete p[k]; } });
    var om = document.getElementById("auraO2Mode"); if(om) p.o2Mode = om.value || "auto";
    var sf = document.getElementById("auraSwingFuel"); if(sf) p.swingFuel = sf.value || "naphtha";
    var pu = document.getElementById("auraPsa2Unit"); if(pu) p.psa2Unit = pu.value || "nm3";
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

  window.triggerAuraOptimizer = function(opts){
    var isSilent = !!(opts && opts.silent);
    /* If user manually picks a shift or clicks Run while silent background sync is running, pause background sync cleanly WITHOUT overwriting the user's chosen shift */
    if(!window.__auraLedgerMode && building && !window.__auraLedgerExplicit){
      window.__auraLedgerAbort = true;
      window.__auraLedgerMode = false;
      window.__auraOptPending = false;
      building = false;
    }
    if(window.__auraOptPending) return;
    if(typeof window.runCuboidAiPrediction !== "function"){ window.__auraRunSummary(); return; }
    if(!window.__auraLedgerMode) try{ window.auraFillSurveys(); }catch(e){}
    window.__auraOptPending = true; window.__furnaceOptLast = null;
    if(!window.__auraLedgerMode && !isSilent){
      var b0 = document.getElementById("btnRunAuraOptimization"); if(b0) b0.disabled = true; status("Running…");
    }
    var done = false, go = function(){ if(done) return; done = true; window.removeEventListener("furnaceopt:done", go); window.__auraOptPending = false; window.__auraRunSummary(); };
    window.addEventListener("furnaceopt:done", go); setTimeout(go, 18000);
    var skipLiveSnap = !!window.__auraLedgerMode || !!window.__auraSurveyDt;
    var heat = typeof window.auraReformerSnapshot === "function" && !skipLiveSnap ? Promise.race([window.auraReformerSnapshot(), new Promise(function(r){ setTimeout(r, 6000); })]) : Promise.resolve(); /* live heat duty only when on Latest live survey */
    Promise.resolve(heat).catch(function(){}).then(function(){ try{ window.runCuboidAiPrediction(); }catch(e){ go(); } });
  };

  window.__auraRunSummary = function(){
    window.__auraRan = true;
    var btn = document.getElementById("btnRunAuraOptimization");
    var foPre = window.__furnaceOptLast;
    var isHistPre = !!(foPre && foPre.isHistorical);
    var snap = (!isHistPre && typeof window.auraReformerSnapshot === "function") ? window.auraReformerSnapshot() : Promise.resolve(null);
    Promise.resolve(snap).catch(function(){ return null; }).then(function(liveM){
      var p = loadP(), LIM = (typeof window.tstLimit === "function" ? window.tstLimit() : 970), COTLIM = 900, BEDMIN = pos(p.bedMin) > 400 ? Number(p.bedMin) : 485, O2_TST = 4.5; /* +4.5 °C TST per -1% O2 (calibrated from HGU-3 chamber dTST/dO2) */
      var fo = window.__furnaceOptLast, isHist = !!(fo && fo.isHistorical), noDcs = !!(fo && fo.noDcs);
      var m = isHist ? (fo && fo.surveyHeat ? fo.surveyHeat : null) : liveM;
      var d = (!isHist && m && m.data) || {}, live = !!(m && m.totalHeat > 0), notes = [], miss = [];
      var pl = fo && fo.plans ? fo.plans[fo.bestIdx || 0] : null, kp = (fo && fo.kpis) || {};
      if(!fo || !pl){ set("auraPrescriptionSummary", '<div class="au-notes">No saved TST survey could be read. Save a TST survey, then press Run.</div>'); if(btn) btn.disabled = false; status("No TST survey"); if(window.__auraRunDone) window.__auraRunDone(null); return; }
      if(fo.emptySurvey){
        var eRec = { v:2, model:MODEL_VER, limit:LIM, rsCash:0, parts:{feed:0,fuel:0,air:0}, lifeValue:0, cot:{a0:NaN,c0:NaN,a1:NaN,c1:NaN}, o2:{from:NaN,to:NaN}, askMoves:[], askText:"No TST readings recorded", peak0:NaN, peak1:NaN, slip0:NaN, slip1:NaN, feed0:NaN, dcs:false, burners:fo.burnersRecorded ? "rec" : "nr", lifeShift:{ actualHrs:NaN, planHrs:NaN, remYears:NaN } };
        var eRes = { dt:String(fo.surveyDt || ""), rsH:0, plan:{}, v2:eRec, isHist:isHist };
        if(!window.__auraLedgerMode){ window.__auraLastRun = eRes; if(btn) btn.disabled = false; }
        if(window.__auraRunDone) window.__auraRunDone(eRes);
        if(!window.__auraLedgerMode){ set("auraPrescriptionSummary", '<div class="au-notes">No peep-hole TST readings recorded for this survey.</div>'); window.auraRenderLedger(); }
        return;
      }
      var g = fo.gamma > 0 ? fo.gamma : 1, lifeAt = window.__foLifeAt || function(){ return NaN; };
      var sus = {}; (fo.suspects || []).forEach(function(x){ if(isFinite(x.idx)) sus[x.idx] = 1; }); /* readings to recheck do not drive COT */
      var clean = function(a){ return (a || []).map(function(t, i){ return sus[i] ? NaN : t; }); };
      var T0 = clean(fo.cur.T), T1 = clean(pl.p.T), peakNow = mx(T0);
      var pk = { AB:mx(T1.slice(0, 30)), CD:mx(T1.slice(30, 60)) }, cap = isFinite(peakNow) ? Math.max(Math.min(LIM, peakNow), Math.min(LIM - 5, peakNow + (peakNow >= 955 ? 4 : 8))) : (LIM - 5); /* tube life first: keep hottest tube >=5 °C under limit and cap single-shift TST rise (+4 °C when >=955 °C, +8 °C below) */
      var cot = { AB:kp.cotAB ? kp.cotAB.cur : (isHist ? NaN : d.abCot), CD:kp.cotCD ? kp.cotCD.cur : (isHist ? NaN : d.cdCot) }, dc = { AB:0, CD:0 }, why = {}, burn = { AB:0, CD:0 }; /* burn = COT shift from the burner moves themselves (fired heat moved between chambers) */
      var scLive = (m && isFinite(m.scRatio)) ? m.scRatio : ((kp.sc && isFinite(kp.sc.cur)) ? kp.sc.cur : 3.0);
      var scAssumed = !(m && isFinite(m.scRatio)) && !(kp.sc && isFinite(kp.sc.cur));
      var slipNowInit = kp.ch4 ? kp.ch4.cur : (isHist ? NaN : d.methaneSlip);
      var smrKin = typeof window.__foSmrKinetics === "function"
        ? window.__foSmrKinetics((cot.AB + cot.CD) / 2, 22, scLive, slipNowInit)
        : { slope: -0.022, ch4Eq: NaN, dTeq: NaN, scUsed: scLive, pUsed: 22 };
      var K = Math.abs(smrKin.slope || 0.022);
      /* 0. TST hard limit: if burner moves alone cannot bring a chamber under 970, lower that chamber's COT */
      /* one common fuel flow controller feeds both chambers, so COT moves together on AB and CD */
      /* a common fuel change moves each chamber's COT by its NG-firing share (burner pattern), R = 1 means average */
      var R = pl.p.fuelSplit || { AB:1, CD:1 }; R.AB = R.AB > 0.2 ? R.AB : 0.2; R.CD = R.CD > 0.2 ? R.CD : 0.2;
      var addF = function(x){ dc.AB += x * R.AB; dc.CD += x * R.CD; };
      var roomF = function(){ return Math.min((cap - (pk.AB + g * dc.AB)) / (g * R.AB), (cap - (pk.CD + g * dc.CD)) / (g * R.CD), (COTLIM - (cot.AB + burn.AB + dc.AB)) / R.AB, (COTLIM - (cot.CD + burn.CD + dc.CD)) / R.CD); };
      var need = Math.max((pk.AB - LIM) / (g * R.AB), (pk.CD - LIM) / (g * R.CD));
      if(need > 0){ addF(-Math.min(25, Math.ceil(need))); /* TST is the hard limit: up to 25 °C, still moved 2 °C at a time */ why.AB = why.CD = "TST"; }
      /* 3a. CH4 slip: close the AB/CD COT gap at the same total fuel (colder chamber dominates the mixed slip) */
      var shift = 0;
      /* COT economics: lower CH4 slip = more H2 per kg naphtha feed (CH4 -> CO2 + 4 H2 via reforming + shift, x 89% PSA H2 recovery),
         minus extra reforming/sensible heat at fixed 88% overall thermal efficiency (crediting convection HP steam recovery)
         AND minus net lost PSA off-gas CH4 NCV (8,570 kcal/Nm3) replaced by paid NG/Naphtha. */
      var feedMode = (typeof window.getActiveReformerHguMode === "function" ? String(window.getActiveReformerHguMode() || "naphtha").toLowerCase() : "naphtha");
      var FEED_DES = (feedMode === "ng") ? 24485 : 26636, H2_DES = 100000, SLIP_DES = 2.3, H2CO = 84, CP_PROC = 0.7, DH_REF = 49280;
      var SLIP_MAX = pos(p.slipMax) > 0.5 ? Number(p.slipMax) : SLIP_DES;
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
      var mixF = function(a, b){ return (Math.exp(-K * a) + Math.exp(-K * b)) / 2; };
      function econ(dA, dC){ /* ₹/h net plant-wide effect of a COT change, at the same product H2 make */
        var o = { dSlip:NaN, feedKg:NaN, feedRs:NaN, fuelGcal:NaN, fuelRs:NaN, ogLostGcal:NaN, net:NaN };
        if(!(slip0 > 0) || !isFinite(feedNow) || !isFinite(cot.AB) || !isFinite(cot.CD)) return o;
        var s1 = slip0 * mixF(cot.AB + dA, cot.CD + dC) / mixF(cot.AB, cot.CD); o.dSlip = s1 - slip0;
        var h2frac = 4 * PSA_REC * (slip0 - s1) / H2CO; o.feedKg = feedNow * h2frac / (1 + h2frac); o.feedRs = o.feedKg * feedPriceMt / 1000;
        var dT = (dA + dC) / 2, h2Nm3 = o.feedKg * H2_DES / FEED_DES, dCH4Nm3 = h2Nm3 / (4 * PSA_REC), dCH4Kmol = dCH4Nm3 / 22.414;
        var radFuelGcal = (procMassKgh * CP_PROC * dT + dCH4Kmol * DH_REF) / 1e6 / ETA_ECON;
        /* Lost PSA off-gas NCV: CH4 converted (8570 kcal/Nm3) minus unrecovered H2 (4*(1-PSA_REC)*2580 kcal/Nm3) must be replaced by paid fuel */
        var netOgLossPerNm3 = 8570 - 4 * (1 - PSA_REC) * 2580;
        o.ogLostGcal = (dCH4Nm3 * netOgLossPerNm3) / 1e6;
        o.fuelGcal = radFuelGcal + o.ogLostGcal;
        o.fuelRs = o.fuelGcal * rsPerGcal;
        o.net = o.feedRs - o.fuelRs; return o; }
      var per1 = econ(1, 1), cotPays = per1.net > 0; /* COT shift from the burner plan: each chamber's change in fired heat (cuts, takes, fuel swaps, NG make-up and off-gas
         redistribution over the common headers) at the furnace's fired heat, divided by the fuel needed per °C COT in one chamber */
      (function(){ var q0 = pl.p.sideQ0, q1 = pl.p.sideQ1, perC = per1.fuelGcal > 0 ? per1.fuelGcal / 2 : NaN, QT = live && m.totalHeat > 0 ? m.totalHeat : NaN;
        if(q0 && q1 && q0.AB + q0.CD > 0 && isFinite(perC) && isFinite(QT)) ["AB","CD"].forEach(function(sd){ var c0 = pl.p.sideQc0 || q0, c1 = pl.p.sideQc1 || q1, dq = (c1[sd] - c0[sd]) / (q0.AB + q0.CD) * QT; /* row-weighted: firing on the lower (outlet) rows moves COT most */ burn[sd] = Math.max(-8, Math.min(8, 0.35 * dq / perC)); }); /* 0.35: only part of a chamber's shifted heat reaches its own outlet (shared flue, radiant cross-talk); cap ±8 °C per chamber */
        var g0 = (cot.AB + burn.AB) - (cot.CD + burn.CD), gc = (cot.AB - cot.CD); if(Math.abs(g0) > 12 && Math.abs(g0) > Math.abs(gc) && Math.abs(g0 - gc) > 0){ var k = Math.max(0, Math.min(1, (11.4 * Math.sign(g0) - gc) / (g0 - gc))); burn.AB *= k; burn.CD *= k; } /* AB/CD COT gap kept within 12 °C; never amplify burn when |gc| already > 12 */
        /* Zero-mean burn: burner redistribution creates AB/CD differential only; common fuel header holds average COT */
        var halfBurn = Math.round((burn.AB - burn.CD) / 2);
        burn.AB = halfBurn;
        burn.CD = -halfBurn; })();
      var gap = (cot.AB + burn.AB) - (cot.CD + burn.CD); /* gap left after the burner moves */
      if(!why.AB && !why.CD && isFinite(gap) && Math.abs(gap) >= 6){
        var hot = gap > 0 ? "AB" : "CD", cool = gap > 0 ? "CD" : "AB", x = Math.abs(gap) / 2;
        x = Math.min(x, Math.max(0, (cap - pk[cool]) / g)); x = Math.floor(x);
        notes.push("COT gap AB/CD after the burner moves " + f(Math.abs(gap), 0) + " °C: with one common fuel controller it can only be closed by burner openings (more firing on " + cool + ", less on " + hot + ")" + (x >= 1 ? "; " + cool + " tubes have about " + f(x * g, 0) + " °C room for it." : "; the " + cool + " tubes have no room now."));
      }
      window.__auraEcon = { per1:per1, rsPerGcal:rsPerGcal, feedNow:feedNow, slip0:slip0 };
      /* 3b. CH4 slip: raise COT only when it pays net cash AND fits inside tube-life room (step <= 4 °C/shift); lower it only if that saves money AND keeps CH4 slip <= SLIP_MAX */
      var cb = fo.cotBox, bedPlan = isFinite(pl.p.bed) ? pl.p.bed : (kp.bed ? kp.bed.cur : NaN), BEDF = (window.__foBedFit && isFinite(window.__foBedFit.bedf)) ? window.__foBedFit.bedf : 0.051;
      if(cb && isFinite(cb.dCot) && !why.AB && !why.CD){
        if(cb.dCot >= 1 || cotPays){
          if(!cotPays){
            notes.push("COT rise skipped: each +1 °C would lose ₹ " + f(-per1.net, 0) + "/h (fuel + off-gas cost > naphtha saved).");
          } else {
            var room0 = roomF();
            var tgtUp = cb.dCot >= 1 ? Math.min(4, cb.dCot) : 4;
            var up0 = Math.floor(Math.min(tgtUp, room0)); /* one step per shift: next survey confirms TST before the next step */
            if(up0 >= 1){ addF(up0); } else notes.push("COT rise held: it would shorten tube life (higher priority), although each +1 °C would save ₹ " + f(per1.net, 0) + "/h net.");
          }
        } else if(cb.dCot <= -1){
          var dn = Math.ceil(Math.max(cb.dCot, -4));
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
      dc.AB = Math.round(dc.AB); dc.CD = Math.round(dc.CD);
      /* COT hard limit after the burner shift: if a chamber would pass COTLIM, take the common fuel down */
      var overC = Math.max((cot.AB + burn.AB + dc.AB - COTLIM) / R.AB, (cot.CD + burn.CD + dc.CD - COTLIM) / R.CD);
      if(overC > 0){ addF(-Math.ceil(overC)); dc.AB = Math.round(dc.AB); dc.CD = Math.round(dc.CD); notes.push("COT kept at or below " + COTLIM + " °C: the burner moves alone would push a chamber over it, so the fuel set point comes down."); }
      ["AB","CD"].forEach(function(sd){ var tot = burn[sd] + dc[sd]; if(tot <= -26) notes.push(sd + " COT falls " + f(-tot, 0) + " °C in all: " + f(-dc[sd], 0) + " °C from the fuel set point and " + f(-burn[sd], 0) + " °C because the burner moves fire less in " + sd + ". Lower the set point in 2 °C steps and stop if TST is already under " + LIM + " °C."); });
      var pkF = { AB:pk.AB + g * dc.AB, CD:pk.CD + g * dc.CD }, peakF = Math.max(pkF.AB, pkF.CD);
      var bedF = bedPlan + BEDF * (burn.AB + dc.AB + burn.CD + dc.CD) / 2;
      /* 4. Fuel: O2 trim only inside the TST / tube-life room that is left, gated by Smart O2 Tag Health Guard */
      var o2Check = (function(){
        var res = { val:NaN, frozen:false };
        try{
          var dt = String(fo && fo.surveyDt || ""), list = (cuboidGetSortedTempEntries() || []).slice().sort(function(a, b){ return String(a.dt || "").localeCompare(String(b.dt || "")); });
          var idx = -1;
          for(var i = 0; i < list.length; i++){ if(list[i] && String(list[i].dt) === dt){ idx = i; break; } }
          if(idx >= 0){
            var v = Number(list[idx].excessO2);
            if(v > 0 && v < 21) res.val = v;
            var recent = [];
            for(var j = Math.max(0, idx - 2); j <= idx; j++){
              var rv = Number(list[j] && list[j].excessO2);
              if(isFinite(rv) && rv > 0 && rv < 21) recent.push(rv);
            }
            if(recent.length >= 3){
              var sp = Math.max.apply(null, recent) - Math.min.apply(null, recent);
              if(sp < 0.05) res.frozen = true;
            }
          }
        }catch(x){}
        return res;
      })();
      var o2 = isFinite(o2Check.val) ? o2Check.val : (m ? m.o2Used : NaN), o2t = pos(p.o2t), o2To = o2, saved = 0;
      var o2LowLim = pos(p.o2Low) > 0.3 ? Number(p.o2Low) : 1.5;
      var scMinLim = pos(p.scMin) > 1.5 ? Number(p.scMin) : 2.8;
      var airNow = (m && m.airFlowLive && isFinite(m.airNm3h)) ? Math.round(m.airNm3h) : NaN;
      var stoichAir = (m && m.stoichAirNm3 > 5000) ? m.stoichAirNm3 : NaN;
      var airTgt = NaN, airTo = airNow, airDelta = NaN, o2LowAlert = false;
      var o2Mode = String(p.o2Mode || "auto");
      var o2Untrusted = false, o2Reason = "", o2Source = (!isFinite(o2Check.val) && m && m.o2SoftValid) ? "soft-sensor" : "analyzer";
      if(o2Mode === "bypass"){
        o2Untrusted = true; o2Reason = "Flue O₂ analyzer marked faulty / bypassed in Admin.";
      } else if(o2Mode === "auto" && isFinite(o2)){
        if(o2 > 7.5 || o2 < 1.0){
          if(m && m.o2SoftValid){
            o2 = m.o2Soft; o2To = o2; o2Source = "soft-sensor";
            notes.push("Flue O₂ analyzer (" + f(o2Check.val, 1) + "%) bypassed — using FI-2301 stoichiometric Soft-Sensor (" + f(o2, 2) + "% dry O₂).");
          } else {
            o2Untrusted = true;
            o2Reason = (m && m.o2SoftSkewed)
              ? "O₂ Soft-Sensor paused (FI-2301 timestamp lag > 15 min); analyzer (" + f(o2, 1) + "%) out of range."
              : "Flue O₂ (" + f(o2, 1) + "%) outside physical SMR range (1.0–7.5%) — likely analyzer fault or duct air ingress; air trim bypassed.";
          }
        } else if(o2Check.frozen){
          if(m && m.o2SoftValid){
            o2 = m.o2Soft; o2To = o2; o2Source = "soft-sensor";
            notes.push("Flue O₂ analyzer flatlined — using FI-2301 stoichiometric Soft-Sensor (" + f(o2, 2) + "% dry O₂).");
          } else {
            o2Untrusted = true;
            o2Reason = (m && m.o2SoftSkewed)
              ? "O₂ Soft-Sensor paused (FI-2301 timestamp lag > 15 min); analyzer flatlined."
              : "Flue O₂ (" + f(o2, 1) + "%) flatlined across 3 consecutive shifts — sensor suspected frozen; air trim bypassed.";
          }
        }
      }
      if(o2Untrusted){
        notes.push("Air trim bypassed: " + o2Reason);
      } else if(!noDcs && isFinite(o2) && o2 < o2LowLim){
        /* Priority #1B Low-O2 Safety Interlock: block COT/fuel increases and raise combustion air FI-2301 */
        o2LowAlert = true;
        o2To = Math.max(2.5, o2LowLim + 0.8);
        if(dc.AB > 0 || dc.CD > 0){
          dc.AB = Math.min(0, dc.AB); dc.CD = Math.min(0, dc.CD);
          pkF = { AB:pk.AB + g * dc.AB, CD:pk.CD + g * dc.CD }; peakF = Math.max(pkF.AB, pkF.CD);
          bedF = bedPlan + BEDF * (burn.AB + dc.AB + burn.CD + dc.CD) / 2;
          notes.push("Low Flue O₂ safety interlock (< " + f(o2LowLim, 1) + "%): COT/fuel increase blocked until combustion air is raised.");
        }
        if(isFinite(stoichAir)){
          airTgt = Math.round(stoichAir * (1 + o2To / (20.95 - o2To)));
          if(isFinite(airNow) && (airTgt - airNow) > 8000){
            airTgt = airNow + 8000;
            var eaUp = (airTgt - stoichAir) / stoichAir;
            if(eaUp > 0) o2To = Math.min(o2To, Math.round((20.95 * eaUp / (1 + eaUp)) * 10) / 10);
          }
        }
      } else if(!noDcs && isFinite(o2) && isFinite(o2t) && o2 > o2t + 0.05){
        var roomO2 = (cap - peakF) / O2_TST; o2To = Math.max(o2t, o2 - Math.max(0, Math.floor(roomO2 * 10) / 10));
        if(o2To > o2 - 0.05){
          o2To = o2; notes.push("Air trim held: less air makes the flame hotter, and the tubes have no room.");
        } else if(isFinite(stoichAir)){
          airTgt = Math.round(stoichAir * (1 + o2To / (20.95 - o2To)));
          if(isFinite(airNow) && (airNow - airTgt) > 8000){
            airTgt = airNow - 8000;
            var eaDn = (airTgt - stoichAir) / stoichAir;
            if(eaDn > 0) o2To = Math.max(o2t, Math.min(o2, Math.round((20.95 * eaDn / (1 + eaDn)) * 10) / 10));
          }
        }
        peakF += O2_TST * (o2 - o2To);
      }
      airTo = isFinite(airTgt) ? Math.round(airTgt) : airNow;
      airDelta = (isFinite(airNow) && isFinite(airTo)) ? (airTo - airNow) : NaN;
      /* Live Steam/Carbon (S/C) coking watch & APH stack temperature watch */
      var scLowAlert = false;
      if(!scAssumed && isFinite(scLive) && scLive < scMinLim){
        scLowAlert = true;
        notes.push("Low Steam/Carbon ratio (S/C " + f(scLive, 2) + " < " + f(scMinLim, 1) + "): catalyst coking watch — verify FIC-2402 steam flow.");
      }
      if(m && m.aphStatus === "dewpoint") notes.push("Low Stack Temp (TI-2302 " + f(m.stackTemp, 1) + " °C < 140 °C): APH cold-end acid dew-point corrosion watch.");
      if(m && m.aphStatus === "fouling") notes.push("High Stack Temp (TI-2302 " + f(m.stackTemp, 1) + " °C > 180 °C): APH fouling or air-preheater leakage watch.");
      if(!noDcs && live && o2To < o2){ var eaC = o2 / (21 - o2), eaT = o2To / (21 - o2To), eff0 = m.overallEff > 0 ? m.overallEff / 100 : NaN;
        var stoichAirKg = (m.stoichAirNm3 > 0) ? (m.stoichAirNm3 * 1.293) : (m.fuelKgh * 16.25);
        var cpStk = (m.cpFlueStack > 0.15) ? m.cpFlueStack : 0.247;
        saved = isFinite(eff0) ? stoichAirKg * (eaC - eaT) * cpStk * (m.stackTemp - 25) / 1e6 / eff0 : 0; }
      var trim = !noDcs && live ? (m.ngHeat + m.napHeat) : 0, pNg = pos(p.ng) / 1000 * (m && m.ngDensity), pNap = pos(p.nap) / 1000, hrs = pos(p.hours) || 8000, rsFuel = NaN;
      if(saved > 0 && isFinite(rsPerGcal)) rsFuel = saved * rsPerGcal; /* ₹/h on selected swing fuel (PSA off-gas always burned) */
      var ec = noDcs ? { dSlip:NaN, feedKg:NaN, feedRs:NaN, fuelGcal:NaN, fuelRs:NaN, ogLostGcal:NaN, net:NaN } : econ(dc.AB, dc.CD); /* conservation-strict: burner redistribution keeps total fired duty constant; feed & fuel economics follow fuel-controller setpoint change (dc) */
      var safetyForced = !!(why.AB === "TST" || why.CD === "TST");
      /* Safety-forced TST > 970 °C derating is Tube Protection, never booked as an economic cash profit */
      var rsCot = (!noDcs && !safetyForced && isFinite(ec.net)) ? ec.net : 0;
      var techNotes = [];
      if(isFinite(smrKin.dTeq)) techNotes.push("SMR kinetics (22 kg/cm²g, S/C " + f(smrKin.scUsed, 2) + (scAssumed ? " assumed" : "") + "): equilibrium CH₄ " + f(smrKin.ch4Eq, 2) + "%, actual " + f(slipNowInit, 2) + "% → approach ΔT_eq ≈ <b>" + f(smrKin.dTeq, 1) + " °C</b> (slope " + f(smrKin.slope * 100, 2) + "%/°C).");
      if(isFinite(per1.net)) techNotes.push("COT net economics (+1 °C, 89% PSA rec., PSA off-gas NCV deducted): CH₄ slip " + f(per1.dSlip, 3) + " pt, naphtha feed −" + f(per1.feedKg, 0) + " kg/h (₹ " + f(per1.feedRs, 0) + "/h), fuel +" + f(per1.fuelGcal, 2) + " Gcal/h (incl. " + f(per1.ogLostGcal, 2) + " Gcal/h lost PSA off-gas, ₹ " + f(per1.fuelRs, 0) + "/h), <b>net " + (per1.net >= 0 ? "saves" : "costs") + " ₹ " + f(Math.abs(per1.net), 0) + "/h</b>.");
      if(Math.abs(rsCot) >= 1) techNotes.push("This plan's COT change: feed " + (ec.feedKg >= 0 ? "−" : "+") + f(Math.abs(ec.feedKg), 0) + " kg/h, fuel " + (ec.fuelGcal >= 0 ? "+" : "−") + f(Math.abs(ec.fuelGcal), 2) + " Gcal/h, net " + (rsCot >= 0 ? "saves" : "costs") + " ₹ " + f(Math.abs(rsCot), 0) + "/h.");
      var effNow = !noDcs && live ? m.overallEff : NaN, effAfter = !noDcs && live && saved > 0 ? effNow * m.totalHeat / (m.totalHeat - saved) : effNow;
      /* Per-shift non-cash Tube life value & historical remaining life at survey date (Step 4) */
      var r0 = lifeAt(peakNow), r1 = lifeAt(peakF);
      var lifeHrsAt = function(T){ var y = lifeAt(T); return isFinite(y) && y > 0 ? y * 8760 * 0.96 : NaN; };
      var allSortedAsc = surveyList().slice().reverse(), svIdx = allSortedAsc.findIndex(function(x){ return x && String(x.dt) === String(fo.surveyDt || ""); });
      var nextSv = (svIdx >= 0 && svIdx + 1 < allSortedAsc.length) ? allSortedAsc[svIdx + 1] : null;
      var shiftHrs = (nextSv && isFinite(tms(nextSv.dt)) && isFinite(tms(fo.surveyDt))) ? Math.max(1, Math.min(24, (tms(nextSv.dt) - tms(fo.surveyDt)) / 3600000)) : 8;
      var tlCur = isHist ? (typeof window.tluRemainingAsOf === "function" ? window.tluRemainingAsOf(fo.surveyAt) : null)
        : (typeof window.tubeLifeLastResult === "function" ? window.tubeLifeLastResult() : null);
      var lifeNow = (tlCur && tlCur.remYears > 0) ? Math.min(99, tlCur.remYears) : Math.min(99, r0);
      var tubeUnitRs = (isFinite(pos(p.retube)) ? pos(p.retube) : 43.2) * 1e7 / 240;
      var TF = T1.map(function(t, i){ return t + g * (i < 30 ? dc.AB : dc.CD) + O2_TST * ((o2 - o2To) || 0); });
      var usedActSum = 0, usedPlanSum = 0;
      for(var ti = 0; ti < 60; ti++){
        var hAct = lifeHrsAt(T0[ti]), hPln = lifeHrsAt(isFinite(TF[ti]) ? TF[ti] : T0[ti]);
        if(isFinite(hAct) && hAct > 0) usedActSum += shiftHrs / hAct;
        if(isFinite(hPln) && hPln > 0) usedPlanSum += shiftHrs / hPln;
      }
      var lifeValueShift = (usedActSum - usedPlanSum) * 8 * tubeUnitRs; /* non-cash ₹ over this shift */
      var lifeValueHr = shiftHrs > 0 ? lifeValueShift / shiftHrs : 0;
      var actLifeHrsShift = isFinite(lifeHrsAt(peakNow)) ? shiftHrs * (100000 / lifeHrsAt(peakNow)) : NaN;
      var planLifeHrsShift = isFinite(lifeHrsAt(peakF)) ? shiftHrs * (100000 / lifeHrsAt(peakF)) : NaN;
      var slipNow = kp.ch4 ? kp.ch4.cur : (isHist ? NaN : d.methaneSlip), mix = function(a, b){ return (Math.exp(-K * a) + Math.exp(-K * b)) / 2; };
      var slipAfter = (!noDcs && isFinite(slipNow) && isFinite(cot.AB) && isFinite(cot.CD)) ? slipNow * mix(cot.AB + burn.AB + dc.AB, cot.CD + burn.CD + dc.CD) / mix(cot.AB, cot.CD) : NaN;
      var nOver0 = T0.filter(function(t){ return t > LIM; }).length, nOver1 = TF.filter(function(t){ return t > LIM; }).length, nTubes = T0.filter(isFinite).length;
      var sd0 = sdv(T0), sd1 = sdv(T1.map(function(t, i){ return t + g * (i < 30 ? dc.AB : dc.CD); }));
      /* Single-voice net Fuel FIC step (Step 6): never emit conflicting raise + lower steps */
      var cotSteps = [], cB = { AB:cot.AB + burn.AB, CD:cot.CD + burn.CD };
      var maxMk = Math.max.apply(null, [1].concat(Object.keys(pl.p.makeup || {}).map(function(s){ return Number(pl.p.makeup[s]) || 1; })));
      var mkPct = maxMk > 1.001 ? (maxMk - 1) * 100 : 0;
      var avgDc = (dc.AB + dc.CD) / 2;
      var cotFuelPct = (live && m && (m.ngHeat + m.napHeat) > 0 && isFinite(per1.fuelGcal) && Math.abs(avgDc) >= 0.5)
        ? (per1.fuelGcal / Math.max(10, m.ngHeat + m.napHeat) * 100 * avgDc)
        : (avgDc * 0.45);
      var netFuelPct = mkPct + cotFuelPct;
      if(Math.abs(burn.AB) >= 1 || Math.abs(burn.CD) >= 1){
        cotSteps.push({ key:"burn" + burn.AB + "_" + burn.CD, note:true, text:"Burner redistribution shifts heat slightly (AB " + (burn.AB >= 0 ? "+" : "−") + Math.abs(burn.AB) + " °C, CD " + (burn.CD >= 0 ? "+" : "−") + Math.abs(burn.CD) + " °C) before adjusting fuel." });
      }
      if(!noDcs && (mkPct >= 0.1 || Math.abs(dc.AB) >= 1 || Math.abs(dc.CD) >= 1)){
        var reason = why.AB || why.CD ? "to keep TST ≤ " + LIM + " °C" : shift ? "equalizes AB/CD slip" : (avgDc > 0 ? "reduces CH₄ slip" : "saves fuel below slip target");
        var partsDesc = [];
        if(mkPct >= 0.1) partsDesc.push("+" + mkPct.toFixed(1) + "% make-up for cuts");
        if(Math.abs(avgDc) >= 0.5) partsDesc.push((cotFuelPct >= 0 ? "+" : "−") + Math.abs(cotFuelPct).toFixed(1) + "% for COT " + (avgDc >= 0 ? "+" : "−") + f(Math.abs(avgDc), 0) + " °C");
        var actionTxt = isFinite(cB.AB) && isFinite(cB.CD)
          ? ("Net fuel FIC " + (netFuelPct >= 0 ? "+" : "−") + Math.abs(netFuelPct).toFixed(1) + "% (" + partsDesc.join(", ") + ") → target COT AB " + f(cB.AB + dc.AB, 0) + " °C, CD " + f(cB.CD + dc.CD, 0) + " °C in 2 °C steps (" + reason + ").")
          : ("Hold COT setpoint: net fuel FIC " + (netFuelPct >= 0 ? "+" : "−") + Math.abs(netFuelPct).toFixed(1) + "% make-up for burner cuts.");
        cotSteps.push({ key:"fic" + Math.round(netFuelPct * 10) + "_ab" + dc.AB + "_cd" + dc.CD, text:actionTxt });
      }
      window.__auraExtras = { cotSteps:cotSteps, cotNote:"", o2From:o2, o2To:(!noDcs && isFinite(o2To) && o2To < o2) ? o2To : NaN, isHistorical:isHist };
      /* tip pressure and bed checks -> put numeric tip diagnostics in collapsed Model details */
      var tipK = pl.p.tipK || 1, tips = [["NG", kp.tipNg, pos(p.tipNg)], ["Naphtha", kp.tipNap, pos(p.tipNap)], ["Off-gas", kp.tipOg, pos(p.tipOg) || 1.0]], ogK = pl.p.ogK || 1;
      var tipTxt = tips.filter(function(t){ return t[1]; }).map(function(t){ var a = t[1].cur * (t[0] === "Off-gas" ? ogK : tipK * tipK); return t[0] + " " + f(t[1].cur, 2) + (Math.abs(a - t[1].cur) > 0.005 ? " → " + f(a, 2) : "") + (isFinite(t[2]) ? " (max " + f(t[2], 2) + ")" : ""); }).join(" · ");
      if(nOver1 > 0){ var st = (pl.p.stuck || []).filter(function(x){ return !sus[x.idx] && x.t + g * (/^AB/.test(x.label) ? dc.AB : dc.CD) > LIM; }).slice().sort(function(a, b){ return b.t - a.t; }).slice(0, 5);
        notes.push('<b style="color:var(--au-bad)">TST still above ' + LIM + ' °C:</b> ' + st.map(function(x){ return esc(x.label) + " " + f(x.t + g * (/^AB/.test(x.label) ? dc.AB : dc.CD), 0) + " °C"; }).join(", ") + " — execute moves and re-survey next shift."); }
      if(kp.tipOg){ var ogA = kp.tipOg.cur * ogK, ogL = pos(p.tipOg) || 1.0; if(ogA > ogL) notes.push('<b style="color:var(--au-bad)">Off-gas tip P ' + f(ogA, 2) + ' > ' + f(ogL, 2) + ':</b> open other off-gas burners before cutting to avoid flare.'); else techNotes.push("No off-gas flaring: tip P " + f(ogA, 2) + " ≤ " + f(ogL, 2) + "."); }
      if(tipTxt) techNotes.push("Tip pressures: " + tipTxt + ".");
      if(fo.suspects && fo.suspects.length) notes.push("Recheck pyrometer readings: " + fo.suspects.slice(0, 4).map(function(s){ return esc(s.label) + " (" + f(s.t, 0) + " °C)"; }).join(", ") + ".");
      if(noDcs) notes.unshift('<b style="color:var(--au-warn)">No DCS at survey time:</b> cash feed/fuel savings set to ₹ 0 (burner map &amp; TST balance only).');
      Array.prototype.forEach.call(document.querySelectorAll(".ct-6m-nudge-banner"), function(nd){ notes.push(esc(nd.textContent.replace(/^\S+\s*/, ""))); });
      /* goal ladder — Cash saving ONLY + separate non-cash Tube life value line */
      var RS = function(v){ return Math.abs(v) < 0.5 ? "₹ 0" : (v > 0 ? "+" : "−") + "₹ " + f(Math.abs(v), 0); };
      /* Universal sign convention (+ = cash saved, - = cash cost) for all 3 components */
      var partsObj = {
        feed: (!noDcs && isFinite(ec.feedRs)) ? ec.feedRs : 0,
        fuel: (!noDcs && isFinite(ec.fuelRs)) ? -ec.fuelRs : 0,
        air:  (!noDcs && isFinite(rsFuel)) ? rsFuel : 0
      };
      var rsCash = noDcs ? 0 : ((safetyForced ? 0 : (partsObj.feed + partsObj.fuel)) + partsObj.air);
      var G = [
        ["★", "Peep holes above " + LIM + " °C (of " + nTubes + ")", nOver0, "0", nOver1, "", 0, function(v){ return v === 0; }, null, null, "in tube life"],
        ["★", "TST peak" + (Object.keys(sus).length ? " (recheck excluded)" : ""), peakNow, "≤ " + LIM, peakF, "°C", 0, function(v){ return v <= LIM; }, null, null, "in tube life"],
        ["1", "Tube life, hottest tube", lifeNow, "as-of survey", lifeNow, "yrs", 1, function(){ return true; }, f(lifeNow, 1) + " yrs", (isFinite(planLifeHrsShift) ? f(planLifeHrsShift, 2) + " h/shift use" : "—"), "non-cash below"],
        ["2", "Pre-reformer bed (TI-2412)", kp.bed ? kp.bed.cur : NaN, "≥ " + BEDMIN, bedF, "°C", 0, function(v){ return v >= BEDMIN; }, null, null, "limit"],
        ["3", "CH₄ slip" + (scAssumed ? " (S/C 3.0 assumed)" : ""), slipNow, cb ? f(cb.target, 2) : "lowest", slipAfter, "%", 2, function(v){ return !cb || v <= cb.target + 0.05; }, null, null, "in feed"],
        ["", "COT AB / CD", cot.AB, "≤ " + COTLIM, null, "", 0, null, f(cot.AB, 0) + " / " + f(cot.CD, 0), f(cot.AB + burn.AB + dc.AB, 0) + " / " + f(cot.CD + burn.CD + dc.CD, 0), "in feed & fuel"],
        ["4", "Feed naphtha (same H₂)", feedNow, "lowest", isFinite(feedNow) && isFinite(ec.feedKg) ? feedNow - ec.feedKg : NaN, "kg/h", 0, null, null, null, RS(ec.feedRs || 0)],
        ["4", "Fuel fired", live ? m.totalHeat : NaN, "lowest", live ? m.totalHeat - saved + (ec.fuelGcal || 0) : NaN, "Gcal/h", 2, null, null, null, RS((isFinite(rsFuel) ? rsFuel : 0) - (ec.fuelRs || 0))],
        ["", "Flue O₂", o2, isFinite(o2t) ? f(o2t, 1) : "—", o2To, "%", 1, null, null, null, "in fuel"],
        ["5", "Energy efficiency", effNow, "highest", effAfter, "%", 1, null, null, null, "in fuel"],
        ["6", "Uniform heating (TST σ)", sd0, "lowest", sd1, "°C", 1, null, null, null, "in tube life"]
      ];
      (function(){ try{
        var dt = String(fo.surveyDt || ""); if(!dt) return;
        var L0 = []; try{ L0 = cuboidGetSortedTempEntries() || []; }catch(e){} var prev = L0.map(function(e){ return String(e && e.dt || ""); }).filter(function(d){ return d && d < dt; }).sort().pop();
        var prevRow = prev ? (ld2Load().rows || {})[prev] : null;
        if(prevRow && isFinite(prevRow.slip1) && isFinite(prevRow.slip0) && isFinite(slipNow)){
          var s0 = prevRow.slip0, gain = s0 - prevRow.slip1, got = s0 - slipNow, pc = gain > 0.01 ? Math.max(0, Math.min(150, got / gain * 100)) : NaN;
          var qa = prevRow.cot ? prevRow.cot.a1 : NaN, qc = prevRow.cot ? prevRow.cot.c1 : NaN;
          techNotes.unshift("<b>Plan vs achieved</b> (prev survey " + esc(prev.replace("T", " ")) + "): COT " + f(qa, 0) + "/" + f(qc, 0) + " planned vs " + f(cot.AB, 0) + "/" + f(cot.CD, 0) + " actual; slip " + f(prevRow.slip1, 2) + " vs " + f(slipNow, 2) + " %" + (isFinite(pc) ? " (" + f(pc, 0) + "% of planned gain)" : "") + ".");
        }
      }catch(e){} })();
      var tbl = noDcs && !isFinite(peakNow) ? '<div class="au-notes">No DCS &amp; no TST at survey time.</div>' : ('<table class="au-goals"><tr><th class="pr">#</th><th>Goal</th><th>Now</th><th>Limit / target</th><th>After plan</th><th class="rs">₹/h cash</th><th></th></tr>'
        + (noDcs ? '<tr><td class="pr">⚠</td><td colspan="4"><b>No DCS at survey time</b> — feed, COT &amp; CH₄ slip offline for this shift</td><td class="rs">₹ 0</td><td><span class="au-dot warn"></span></td></tr>' : '')
        + G.map(function(r){
          if(!isFinite(r[2])) return "";
          var okN = r[7] ? r[7](r[2]) : true, okA = r[7] && isFinite(r[4]) ? r[7](r[4]) : true;
          var nowT = r[8] || f(r[2], r[6]) + " " + r[5], aftT = r[9] || (isFinite(r[4]) ? f(r[4], r[6]) + " " + r[5] : "—");
          return '<tr><td class="pr">' + r[0] + '</td><td>' + r[1] + '</td><td class="' + (okN ? "" : "bad") + '">' + nowT + '</td><td>' + r[3] + '</td><td class="' + (okA ? "" : "bad") + '"><b>' + aftT + '</b></td><td class="rs' + (/^\+/.test(r[10] || "") ? " up" : /^−/.test(r[10] || "") ? " dn" : "") + '">' + (r[10] || "") + '</td><td><span class="au-dot ' + (okA ? "" : "bad") + '"></span></td></tr>';
        }).join("")
        + '<tr class="au-tot"><td class="pr"></td><td><b>Total saving (cash)</b></td><td></td><td></td><td></td><td class="rs ' + (rsCash > 0 ? "up" : rsCash < 0 ? "dn" : "") + '"><b>' + RS(rsCash) + '</b></td><td></td></tr>'
        + '<tr><td class="pr">🕒</td><td><b>Tube life value</b> <small style="opacity:.7">(non-cash, retube deferred)</small></td><td>' + (isFinite(actLifeHrsShift) ? f(actLifeHrsShift, 2) + ' h used' : '—') + '</td><td>8 tubes/PH · ₹18 L</td><td><b>' + (isFinite(planLifeHrsShift) ? f(planLifeHrsShift, 2) + ' h plan' : '—') + '</b></td><td class="rs ' + (lifeValueHr > 0 ? 'up' : '') + '"><b>' + RS(lifeValueHr) + '/h</b> <small style="opacity:.7">(' + money(lifeValueShift) + '/shift)</small></td><td><span class="au-dot"></span></td></tr>'
        + '</table>');
      var plainNotes = notes.slice(0, 3);
      set("auraPrescriptionSummary", tbl + (plainNotes.length ? '<div class="au-notes">' + plainNotes.map(function(n){ return "<div>• " + n + "</div>"; }).join("") + '</div>' : ""));
      set("auraModelDetailsBody", techNotes.length ? '<div class="au-notes" style="margin-bottom:6px;">' + techNotes.map(function(n){ return "<div>• " + n + "</div>"; }).join("") + '</div>' : "");
      /* mode banner + hero tiles */
      var svLabel = fo.surveyDt ? String(fo.surveyDt).replace("T", " ").slice(0, 16) : "Latest";
      set("auraModeBanner", isHist
        ? ('<div class="au-mode-banner is-hist"><span>🕰️ <b>Historical replay</b> — ' + esc(svLabel) + (noDcs ? ' · No DCS at survey time' : ' · Survey-time DCS matched') + (fo.burnersRecorded ? '' : ' · Burner map not recorded') + '</span><button type="button" class="au-btn-rebuild" onclick="window.auraPickSurvey(\'\')">Jump to Latest Today</button></div>')
        : ('<div class="au-mode-banner"><span>🟢 <b>Live advisory</b> — Latest saved (' + esc(svLabel) + ')</span></div>'));
      var adv = (pl.p.moves || []).map(function(m){ return { w:m.w, r:m.r, b:m.b, s:m.sTo || m.s, open:m.to, s0:m.s, o0:m.from }; });
      var advMap = {}; adv.forEach(function(m){ advMap[m.w + m.r + "-" + m.b] = m; });
      var v2Rec = {
        v: 2,
        model: MODEL_VER,
        limit: LIM,
        swingFuel: swingFuel,
        feedMode: feedMode,
        rsCash: rsCash,
        parts: partsObj,
        lifeValue: lifeValueShift,
        cot: { a0: cot.AB, c0: cot.CD, a1: cB.AB + dc.AB, c1: cB.CD + dc.CD },
        o2: { from: o2, to: isFinite(o2To) ? o2To : o2, untrusted: o2Untrusted, reason: o2Reason, source: o2Source, airNow: airNow, airTo: airTo, airDelta: airDelta, lowO2: !!o2LowAlert, skewed: !!(m && m.o2SoftSkewed) },
        sc: { val: scAssumed ? NaN : scLive, low: !!scLowAlert, min: scMinLim },
        aph: { stackT: (m && m.stackTempLive ? m.stackTemp : NaN), airT: (m && m.airTempLive ? m.airTemp : NaN), status: (m && m.aphStatus) || "ok" },
        askMoves: adv,
        askText: cotSteps.map(function(s){ return s.text; }).join(" "),
        peak0: peakNow, peak1: peakF, slip0: slipNow, slip1: slipAfter, feed0: feedNow,
        dcs: !noDcs,
        burners: fo.burnersRecorded ? "rec" : "nr",
        lifeShift: { actualHrs: actLifeHrsShift, planHrs: planLifeHrsShift, remYears: lifeNow }
      };
      var runRes = { dt:String(fo.surveyDt || ""), rsH:rsCash, plan:advMap, v2:v2Rec, isHist:isHist };
      if(!window.__auraLedgerMode) window.__auraLastRun = runRes;
      var tiles = [
        ["is-money", isHist ? "Plan saving" : "Saving now", noDcs ? "₹ 0" : (rsCash >= 0 ? "₹ " + f(rsCash, 0) + " / h" : "−₹ " + f(-rsCash, 0) + " / h"), noDcs ? "no DCS at survey time" : (rsCash >= 0 ? "₹ " + f(rsCash * 8, 0) + " per 8 h shift (cash)" : "cash cost to keep TST ≤ " + LIM + " °C")],
        ["", "Efficiency", isFinite(effNow) ? f(effNow, 1) + (effAfter > effNow + 0.05 ? " → " + f(effAfter, 1) : "") + " %" : "—", scAssumed ? "overall · S/C 3.0 assumed" : "overall reformer"],
        ["", "Tubes above " + LIM + " °C", nOver0 + " → " + nOver1, "peak " + f(peakNow, 0) + " → " + f(peakF, 0) + " °C" + (nOver1 ? ' · <span style="color:var(--au-bad)">not all in range yet</span>' : "")],
        ["", "Tube life", isFinite(lifeNow) ? f(lifeNow, 1) + " yrs" : "—", isFinite(actLifeHrsShift) ? ("life used this shift: " + f(actLifeHrsShift, 2) + " h (plan " + f(planLifeHrsShift, 2) + " h)") : "hottest tube remaining"]
      ];
      set("auraHero", tiles.map(function(t){ return '<div class="au-tile ' + t[0] + '"><span>' + t[1] + '</span><b>' + t[2] + '</b><i>' + t[3] + '</i></div>'; }).join(""));
      /* dynamic model note inside collapsible details (no hardcoded 0.16 / -1.7) */
      var chk = "";
      try{
        var plog = JSON.parse(localStorage.getItem("auraPlanLogV1") || "[]"), sv = String(fo.surveyDt || "");
        var donel = plog.filter(function(x){ return sv > x.surveyDt; }).slice(-10), pe = [], ae = [];
        donel.forEach(function(x){ x.tubes.forEach(function(t){ var a = T0[t[0]]; if(isFinite(a)){ pe.push(t[2] - t[1]); ae.push(a - t[1]); } }); });
        if(pe.length){ var mp = pe.reduce(function(s, v){ return s + v; }, 0) / pe.length, ma = ae.reduce(function(s, v){ return s + v; }, 0) / ae.length;
          chk = " Last applied plans (" + pe.length + " tubes): predicted " + (mp >= 0 ? "+" : "") + f(mp, 1) + " °C, actual " + (ma >= 0 ? "+" : "") + f(ma, 1) + " °C."; }
      }catch(e){}
      var fitBed = (window.__foBedFit && isFinite(window.__foBedFit.bedPerFlue)) ? window.__foBedFit.bedPerFlue : 0.126;
      var smrSlopePct = smrKin && isFinite(smrKin.slope) ? (smrKin.slope * 100) : -2.2;
      set("auraModelNote", (fo.fw ? "Burner heat from fuel × NCV: NG gun " + f(fo.fw.qN, 2) + ", off-gas gun " + f(fo.fw.qO, 2) + ", Both " + f(fo.fw.qB, 2) + " Gcal/h (weights NG " + f(fo.fuelW.N, 2) + " · off-gas " + f(fo.fuelW.O, 2) + " · Both 1). " : "Burner heat weights: default (heat duty unavailable). ")
        + "Heat model fitted on " + fo.nSurveys + " TST surveys (" + f(fo.nObs, 0) + " readings), β " + f(fo.beta, 1) + " °C/unit, COT→TST γ " + f(g, 2) + ", ± " + f(fo.band, 0) + " °C." + chk
        + " Pre-reformer bed +" + f(fitBed, 3) + " °C per °C flue gas (live DCS fit, n=" + ((window.__foBedFit && window.__foBedFit.n) || 0) + "). SMR equilibrium CH₄ slope " + f(smrSlopePct, 2) + "%/°C COT at 22 kg/cm²g."
        + (fo.surveyDt ? " Survey " + esc(svLabel) + "." : ""));
      if(!window.__auraLedgerMode && typeof window.renderAdjustmentFromOptimiser === "function") window.renderAdjustmentFromOptimiser();
      if(!window.__auraLedgerMode && btn) btn.disabled = false;
      var nx = new Date(Date.now() + 15 * 60000);
      if(window.__auraRunDone) window.__auraRunDone(runRes);
      if(!window.__auraLedgerMode){
        try{ if(window.tubeLifeRun) window.tubeLifeRun(false); }catch(e){}
        try{ if(window.tubeLifeUsageRender) window.tubeLifeUsageRender(); }catch(e){}
        /* Only a live run (latest survey) writes to Ledger V2; passively viewing past surveys NEVER writes to DB */
        if(!isHist && v2Rec && runRes.dt){
          try{
            var lv2 = ld2Load(), dtNow = String(runRes.dt), prevRow = lv2.rows[dtNow] || {};
            var isLiveIssued = dtNow >= liveIssueStart();
            lv2.rows[dtNow] = Object.assign({}, v2Rec, { issued: isLiveIssued, issuedAt: isLiveIssued ? (prevRow.issuedAt || Date.now()) : null });
            ld2Save(lv2);
          }catch(e){}
        }
        try{ window.auraRenderLedger(); }catch(e){}
        status((window.__auraSurveyDt ? "Survey " + svLabel + " · " : "") + "Updated " + new Date().toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" }) + (isHist ? " · replay" : " · next " + nx.toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" })));
      }
    });
  };
  /* survey selector: default = latest saved survey; picking one reruns the advisor on that survey and the DCS data at that time */
  function surveyList(){ var l = []; try{ l = (typeof cuboidGetSortedTempEntries === "function" ? cuboidGetSortedTempEntries() : []) || []; }catch(e){}
    return l.filter(function(x){ return x && x.dt; }).sort(function(a, b){ return (tms(b.dt) || 0) - (tms(a.dt) || 0); }); }
  window.auraFillSurveys = function(){ var sel = document.getElementById("auraSurveySel"); if(!sel) return; var l = surveyList(), cur = window.__auraSurveyDt || "";
    if(cur && !l.some(function(x){ return String(x.dt) === cur; })){ cur = ""; window.__auraSurveyDt = null; }
    sel.innerHTML = '<option value="">Latest saved' + (l[0] ? " · " + esc(String(l[0].dt).replace("T", " ").slice(0, 16)) : "") + '</option>' + l.slice(1).map(function(x){ var v = String(x.dt); return '<option value="' + esc(v) + '">' + esc(v.replace("T", " ").slice(0, 16) + (x.shift ? " · " + x.shift : "")) + '</option>'; }).join("");
    sel.value = l[0] && cur === String(l[0].dt) ? "" : cur; };
  window.auraPickSurvey = function(v){ if(window.__auraLedgerExplicit){ return; } window.__auraLedgerAbort = true; window.__auraLedgerMode = false; window.__auraSurveyDt = v || null; window.__auraOptPending = false; window.triggerAuraOptimizer(); };
  /* ---------- Ledger V2 (WHOLE key auraLedgerV2; V1 backup kv:auraLedgerV1:* never touched) ---------- */
  var LKEY2 = "auraLedgerV2", building = false;
  function verNum(m){ var r = String(m || "").match(/-v(\d+)/); return r ? Number(r[1]) : 0; }
  function ld2Load(){
    try{
      var raw = JSON.parse(localStorage.getItem(LKEY2) || "null");
      if(raw && typeof raw === "object" && raw.rows && typeof raw.rows === "object") return raw;
    }catch(e){}
    return { ver:2, model:MODEL_VER, rebuiltAt:null, rows:{} };
  }
  function ld2Save(o){
    try{
      if(!o || typeof o !== "object") return;
      var cur = ld2Load();
      var curV = Math.max(verNum(cur && cur.model), window.__sharedKvCloudLedgerVer || 0);
      var newV = verNum(o.model);
      if(curV > 0 && newV < curV){
        console.warn("[auraLedgerV2] blocked downgrade write", o.model, "< v" + curV);
        return;
      }
      if(cur && cur.rows && o.rows){
        Object.keys(cur.rows).forEach(function(k){
          var cr = cur.rows[k], nr = o.rows[k];
          if(cr && nr && verNum(cr.model) > verNum(nr.model)) o.rows[k] = cr;
        });
      }
      localStorage.setItem(LKEY2, JSON.stringify(o));
    }catch(e){}
  }
  function tms(dt){ return typeof window.parseIstMs === "function" ? window.parseIstMs(dt) : Date.parse(String(dt).replace(" ", "T") + "+05:30"); }
  function burnerCompliance(moves, nextEntry){
    if(!moves || !moves.length) return { kind:"none", pct:null };
    if(!nextEntry || nextEntry.burnersRecorded !== true) return { kind:"nr", pct:null };
    var pr = null; try{ pr = typeof cuboidAiBuildProfileFromEntry === "function" ? cuboidAiBuildProfileFromEntry(nextEntry) : null; }catch(e){}
    if(!pr || !pr.hmData || !pr.openingData) return { kind:"nr", pct:null };
    var sc = 0;
    moves.forEach(function(a){
      var hs = ((pr.hmData[a.w] || [])[a.r - 1] || [])[a.b - 1], op = Number(((pr.openingData[a.w] || [])[a.r - 1] || [])[a.b - 1]);
      var want0 = a.open <= 0, isOff = hs === "C" || op <= 0, fuelOk = a.s === a.s0 ? true : hs === a.s;
      var openOk = want0 ? isOff : (isFinite(op) && Math.abs(op - a.open) <= 12.5 && !isOff);
      var fuelMove = a.s !== a.s0, openMove = a.open !== a.o0;
      sc += fuelMove && openMove ? ((fuelOk ? 0.5 : 0) + (openOk ? 0.5 : 0)) : fuelMove ? (fuelOk ? 1 : 0) : (openOk ? 1 : 0);
    });
    return { kind:"rec", pct:sc / moves.length };
  }
  function setpointCompliance(row, t0, tNext){
    var afterFn = window.__foKpiAfter, by = typeof window.__foDcs === "function" ? window.__foDcs() : null;
    if(!afterFn || !by || !row || !isNum(tNext)) return { kind:"no_dcs", pct:null, cotAct:NaN, o2Act:NaN };
    var cA1 = afterFn(by, "cotAB", t0, tNext), cC1 = afterFn(by, "cotCD", t0, tNext), o21 = afterFn(by, "o2", t0, tNext);
    var cot0 = (isNum(row.cot && row.cot.a0) && isNum(row.cot && row.cot.c0)) ? (Number(row.cot.a0) + Number(row.cot.c0)) / 2 : NaN;
    var cotPl = (isNum(row.cot && row.cot.a1) && isNum(row.cot && row.cot.c1)) ? (Number(row.cot.a1) + Number(row.cot.c1)) / 2 : NaN;
    var cotAct = (isNum(cA1) && isNum(cC1)) ? (Number(cA1) + Number(cC1)) / 2 : (isNum(cA1) ? Number(cA1) : (isNum(cC1) ? Number(cC1) : NaN));
    var o2Act = isNum(o21) ? Number(o21) : NaN;
    if(!isNum(cotAct)) return { kind:"no_dcs", pct:null, cotAct:NaN, o2Act:o2Act };
    var checks = [];
    if(isNum(cot0) && isNum(cotPl) && Math.abs(cotPl - cot0) >= 2){
      var dPl = cotPl - cot0, dAct = cotAct - cot0;
      checks.push(Math.max(0, Math.min(1, dAct / dPl)) >= 0.5 ? 1 : 0);
    }
    if(row.o2 && isNum(row.o2.from) && isNum(row.o2.to) && row.o2.from - row.o2.to >= 0.2 && isNum(o2Act)){
      checks.push((row.o2.from - o2Act) / (row.o2.from - row.o2.to) >= 0.5 ? 1 : 0);
    }
    if(!checks.length) return { kind:"rec", pct:1, cotAct:cotAct, o2Act:o2Act };
    return { kind:"rec", pct:checks.reduce(function(a, b){ return a + b; }, 0) / checks.length, cotAct:cotAct, o2Act:o2Act };
  }
  /* Step 5: Real (indicative) — full interval [prev, survey) vs [survey, next), COT >= 800 & load >= 50%, supports 8h shift averages pre-Dec 3 + >=2h Dec 3+ */
  function dcsIntervalCost(tPrev, t0, tNext, div){
    var by = typeof window.__foDcs === "function" ? window.__foDcs() : null; if(!by) return NaN;
    var p = loadP(), divisor = div > 1000 ? div : (typeof window.getActiveReformerHguLoadDivisor === "function" ? window.getActiveReformerHguLoadDivisor() : 26636);
    function validAt(h){
      var fd = by.feed && by.feed[h]; if(!(fd > divisor * 0.50)) return false;
      var cA = by.cotAB && by.cotAB[h], cC = by.cotCD && by.cotCD[h];
      var cotAvg = (isFinite(cA) && isFinite(cC)) ? (cA + cC) / 2 : (isFinite(cA) ? cA : cC);
      return !isFinite(cotAvg) || cotAvg >= 800;
    }
    function sideCost(a, b){
      var stamps = Object.keys(by.feed || {}).map(Number).filter(function(h){ return h >= a && h < b && validAt(h); });
      if(!stamps.length) return { rs:NaN, feed:NaN, n:0, multiHr:false };
      var isCont = stamps.some(function(h){ return h >= Date.parse("2026-12-03T00:00:00Z"); });
      if(isCont && stamps.length < 2) return { rs:NaN, feed:NaN, n:stamps.length, multiHr:false };
      var sRs = 0, sFd = 0;
      stamps.forEach(function(h){
        var fd = by.feed[h], fn = by.fuelNap && by.fuelNap[h], fg = by.fuelNg && by.fuelNg[h];
        var rs = fd * pos(p.nap) / 1000 + (isFinite(fn) ? Math.max(0, fn - 500) * pos(p.nap) / 1000 : 0) + (isFinite(fg) ? fg * 0.75 * pos(p.ng) / 1000 : 0);
        sRs += rs; sFd += fd;
      });
      return { rs:sRs / stamps.length, feed:sFd / stamps.length, n:stamps.length, ok:true };
    }
    var bef = sideCost(tPrev, t0), dur = sideCost(t0, tNext);
    if(!bef.ok || !dur.ok || !(dur.feed > 0)) return NaN;
    return bef.rs - dur.rs * (bef.feed / dur.feed);
  }
  function money(v){ var a = Math.abs(v); return (v < 0 ? "−" : "") + "₹ " + (a >= 1e7 ? f(a / 1e7, 2) + " Cr" : a >= 1e5 ? f(a / 1e5, 2) + " L" : f(a, 0)); }
  window.auraRenderLedger = function(prog){ var host = document.getElementById("auraLedger"); if(!host) return;
    var L = surveyList().slice().reverse(), db = ld2Load(), c = db.rows || {}, selDt = String(window.__auraSurveyDt || (L.length ? L[L.length - 1].dt : ""));
    var rows = [], issO = 0, issA = 0, issL = 0, issN = 0, issFs = 0, btO = 0, btN = 0, cM = 0, nM = 0, nrCount = 0, pts = [], selObj = null;
    var div = typeof window.getActiveReformerHguLoadDivisor === "function" ? window.getActiveReformerHguLoadDivisor() : 26636;
    L.forEach(function(e, i){
      var pv = L[i - 1], nx = L[i + 1], tPrev = pv ? tms(pv.dt) : (tms(e.dt) - 8 * 3600000), t0 = tms(e.dt), t1 = nx ? tms(nx.dt) : Math.min(Date.now(), t0 + 8 * 3600000);
      var hRaw = Math.max(0, (t1 - t0) / 3600000) || 0, h = Math.min(8, hRaw); /* Cap per-shift credit duration to 8.0h so missed-day 24h gaps never triple Offered/Real */
      var dc = nx ? dcsIntervalCost(tPrev, t0, t1, div) : NaN, meas = isNum(dc) ? dc * h : NaN;
      if(isNum(meas)){ cM += meas; nM++; }
      var x = c[e.dt]; if(!x) return;
      var rsCash = x.dcs === false ? 0 : (isNum(x.rsCash) ? x.rsCash : 0), offCash = rsCash * h;
      var hasBurn = Array.isArray(x.askMoves) && x.askMoves.length > 0;
      var bCmp = hasBurn ? burnerCompliance(x.askMoves, nx) : { kind:"none", pct:null };
      var sCmp = setpointCompliance(x, t0, nx ? t1 : null);
      var verdict = "running", pct = null, ach = NaN, lost = NaN;
      if(!nx){
        verdict = "running";
      } else if(x.dcs === false && !hasBurn){
        verdict = x.askText === "No TST readings recorded" ? "no TST" : "no DCS";
      } else if(hasBurn && bCmp.kind === "nr"){
        verdict = "not recorded"; nrCount++;
      } else if(hasBurn){
        pct = bCmp.pct; ach = offCash * pct; lost = Math.max(0, offCash * (1 - pct)); verdict = f(pct * 100, 0) + " %";
      } else if(sCmp.kind === "no_dcs"){
        verdict = "no DCS";
      } else {
        pct = sCmp.pct; ach = offCash * pct; lost = Math.max(0, offCash * (1 - pct)); verdict = f(pct * 100, 0) + " % (SP)";
      }
      if(nx && x.issued){
        issO += offCash; issN++;
        if(isNum(ach)){ issA += ach; issL += (isNum(lost) ? lost : 0); issFs += pct; }
      } else if(nx){
        btO += offCash; btN++;
      }
      pts.push(issA + (x.issued ? 0 : btO));
      var isSel = String(e.dt) === selDt;
      if(isSel) selObj = { e:e, nx:nx, x:x, h:h, offCash:offCash, ach:ach, lost:lost, meas:meas, dc:dc, verdict:verdict, sCmp:sCmp };
      rows.push('<tr' + (isSel ? ' class="is-selected"' : '') + '><td>' + esc(String(e.dt).replace("T", " ").slice(0, 16)) + (e.shift ? " · " + esc(e.shift) : "") + (x.issued ? ' <small title="Live-issued">●</small>' : '') + '</td><td>' + (x.dcs === false ? "no DCS" : f(rsCash, 0)) + '</td><td>' + f(h, 1) + '</td><td>' + esc(verdict) + '</td><td>' + (isNum(ach) ? money(ach) : "—") + '</td><td>' + money(x.lifeValue || 0) + '</td><td>' + money(offCash) + '</td><td style="color:' + (meas < 0 ? "var(--au-bad,#f87171)" : "#34d399") + '">' + (isNum(meas) ? money(meas) + ' <small style="opacity:.6">(' + (dc >= 0 ? "+" : "−") + f(Math.abs(dc), 0) + ')</small>' : "—") + '</td></tr>');
    });
    var shiftCard = "";
    if(selObj){
      var sx = selObj.x, askList = (sx.askMoves || []).slice(0, 3).map(function(m){
        var o0 = m.o0 != null ? m.o0 : m.from, o1 = m.open != null ? m.open : m.to;
        var stChg = m.s && m.s0 && m.s !== m.s0 ? (m.s0 + "→" + m.s + " ") : "";
        return esc(m.w + " R" + m.r + " B" + m.b + " " + stChg + (isNum(o0) && isNum(o1) ? (o0 + "→" + o1 + "%") : ""));
      });
      var askLine = (askList.length ? askList.join(", ") + ((sx.askMoves || []).length > 3 ? " (+" + ((sx.askMoves.length) - 3) + " more)" : "") : "Hold burners") + (sx.askText ? " · " + esc(sx.askText) : "");
      var doneLine = !selObj.nx
        ? "Pending next survey (burners & post-shift DCS verified once next survey arrives)"
        : ((sx.burners === "nr" ? "Burners: not recorded" : ("Burners: " + esc(selObj.verdict)))
          + (isNum(selObj.sCmp.cotAct) ? (" · Next COT avg " + f(selObj.sCmp.cotAct, 0) + " °C") : "")
          + (isNum(selObj.sCmp.o2Act) ? (" · O₂ " + f(selObj.sCmp.o2Act, 1) + "%") : ""));
      var resLine = "TST peak " + f(sx.peak0, 0) + "→" + f(sx.peak1, 0) + " °C"
        + (isNum(sx.slip0) ? (" · CH₄ " + f(sx.slip0, 2) + "%") : "")
        + (isNum(sx.feed0) ? (" · Feed " + f(sx.feed0, 0) + " kg/h") : "")
        + " · Plan cash " + money(selObj.offCash)
        + " · Tube life " + money(sx.lifeValue || 0) + " (non-cash)";
      shiftCard = '<div class="au-shift-card"><div style="font-weight:800;font-size:11.5px;margin-bottom:4px;">Selected Shift Story — ' + esc(String(selObj.e.dt).replace("T", " ").slice(0, 16)) + (selObj.e.shift ? " · " + esc(selObj.e.shift) : "") + '</div>'
        + '<div class="au-sc-row"><span class="au-sc-lbl">Asked</span><span>' + askLine + '</span></div>'
        + '<div class="au-sc-row"><span class="au-sc-lbl">Done</span><span>' + doneLine + '</span></div>'
        + '<div class="au-sc-row"><span class="au-sc-lbl">Result</span><span>' + resLine + '</span></div>'
        + '<div class="au-sc-row"><span class="au-sc-lbl">Verdict</span><span><b>' + esc(selObj.verdict) + '</b>' + (isNum(selObj.ach) ? (" · Achieved " + money(selObj.ach)) : "") + (isNum(selObj.meas) ? (" · Real Δ " + money(selObj.meas)) : "") + '</span></div></div>';
    }
    var mx = Math.max.apply(null, pts.concat([1])), W = 260, H = 34, sp = pts.length > 1 ? '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" style="max-width:100%"><polyline fill="none" stroke="#34d399" stroke-width="2" points="' + pts.map(function(v, i){ return f(i * W / (pts.length - 1), 1).replace(/,/g, "") + "," + f(H - 2 - v / mx * (H - 4), 1).replace(/,/g, ""); }).join(" ") + '"/></svg>' : "";
    var first = L.filter(function(e){ return c[e.dt]; })[0];
    host.innerHTML = '<div class="au-lg-h"><span>Savings ledger (V2)' + (first ? ' <small>since ' + esc(String(first.dt).replace("T", " ").slice(0, 10)) + ' · ' + rows.length + ' surveys</small>' : '') + '</span>' + (prog ? '<small>Rebuilding… ' + prog + '</small>' : sp) + '</div>'
      + '<div class="au-lg-t" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));">'
        + '<div><span>1 · Offered (issued)</span><b>' + (issN ? money(issO) : "₹ 0") + '</b><i>' + issN + ' live-issued closed shifts</i></div>'
        + '<div><span>2 · Achieved (issued)</span><b style="color:#34d399">' + (issN ? money(issA) : "₹ 0") + '</b><i>' + (issN ? (f(issFs / issN * 100, 0) + "% followed" + (issL > 0 ? " · " + money(issL) + " lost" : "")) : (nrCount ? nrCount + " shifts unrecorded burners" : "no issued closed shifts yet")) + '</i></div>'
        + '<div><span>3 · Real (indicative)</span><b style="color:' + (cM < 0 ? "#f87171" : "#34d399") + '">' + (nM ? money(cM) : "—") + '</b><i>' + nM + ' of ' + L.length + ' shifts with valid DCS (COT≥800, ≥50% load)</i></div>'
        + '<div><span>Model potential (back-test)</span><b style="color:#93c5fd">' + (btN ? money(btO) : "—") + '</b><i>' + btN + ' historical surveys (no Lost counted)</i></div></div>'
      + shiftCard
      + (rows.length ? '<details><summary>Per survey (' + rows.length + ' shifts)</summary><div class="au-scroll" style="max-height:260px"><table><tr><th>Survey</th><th>Cash ₹/h</th><th>Hours</th><th>Verdict</th><th>Achieved</th><th>Tube life (non-cash)</th><th>Plan cash ₹</th><th>Real (ind.)</th></tr>' + rows.slice().reverse().join("") + '</table></div><div style="font-size:11px;opacity:.7;margin-top:4px">Burners = not recorded when historical snapshot wasn\'t manually entered. Real (indicative) compares full previous interval vs full shift interval (excluding COT &lt; 800 °C or load &lt; 50%). Tube life value stays non-cash.</div></details>' : '<div style="font-size:12px;opacity:.7;margin-top:6px;">No Ledger V2 rows stored yet. Click <b>🔄 Rebuild ledger V2</b> (Admin) or run Live advisory.</div>');
  };
  /* Unthrottled yield via MessageChannel so manual rebuild never stalls when user switches browser tabs */
  var fastNext = (function(){
    if(typeof MessageChannel === "function"){
      var ch = new MessageChannel(), q = [];
      ch.port1.onmessage = function(){ var fn = q.shift(); if(fn) fn(); };
      return function(fn){ q.push(fn); ch.port2.postMessage(0); };
    }
    return function(fn){ setTimeout(fn, 0); };
  })();
  function runOne(dt){ return new Promise(function(res){ var done = false, fin = function(x){ if(done) return; done = true; window.__auraRunDone = null; res(x); };
    window.__auraRunDone = fin; window.__auraSurveyDt = dt; window.__auraOptPending = false; window.triggerAuraOptimizer(); setTimeout(function(){ fin(null); }, 10000); }); }
  window.auraRebuildLedgerV2 = function(){ return window.auraBuildLedger(true); };
  window.auraBuildLedger = function(explicitRebuild){
    if(building || !explicitRebuild) return;
    window.__auraLedgerAbort = false;
    var L = surveyList().slice().reverse(); if(!L.length) return;
    building = true;
    var rbBtn = document.getElementById("btnRebuildAuraLedgerV2");
    function setBtn(txt, dis){ if(rbBtn){ rbBtn.disabled = !!dis; rbBtn.textContent = txt; } }
    setBtn("⏳ Recalculating 0/" + L.length + "…", true);
    var keep = window.__auraSurveyDt || null, i = 0, prevDb = ld2Load(), prevRows = prevDb.rows || {}, nextRows = {}, glStart = liveIssueStart();
    window.__auraLedgerMode = true; window.__auraLedgerRebuilding = true; window.__auraLedgerExplicit = true;
    (function next(){
      if(window.__auraLedgerAbort){
        window.__auraLedgerMode = false; window.__auraLedgerRebuilding = false; window.__auraLedgerExplicit = false; building = false;
        setBtn("🔄 Recalculate Past Shifts", false);
        window.auraRenderLedger(); return;
      }
      if(i >= L.length){
        window.__auraLedgerMode = false; window.__auraLedgerRebuilding = false; window.__auraLedgerExplicit = false; building = false;
        /* Atomic commit: write all N/N shifts cleanly to Supabase kv:auraLedgerV2 */
        ld2Save({ ver:2, model:MODEL_VER, rebuiltAt:new Date().toISOString(), rows:nextRows });
        setBtn("✓ Saved " + L.length + "/" + L.length + " shifts", false);
        setTimeout(function(){ setBtn("🔄 Recalculate Past Shifts", false); }, 4000);
        window.__auraSurveyDt = keep; window.__auraOptPending = false;
        window.auraRenderLedger();
        if(typeof window.v3AdvisorRender === "function") window.v3AdvisorRender();
        window.triggerAuraOptimizer({ silent: true });
        return;
      }
      var curIdx = ++i, e = L[curIdx - 1];
      if(curIdx === 1 || curIdx % 10 === 0 || curIdx === L.length) setBtn("⏳ Recalculating " + curIdx + "/" + L.length + "…", true);
      if(curIdx === 1 || curIdx % 25 === 0) window.auraRenderLedger(curIdx + " / " + L.length);
      runOne(e.dt).then(function(x){
        if(x && x.dt === String(e.dt) && x.v2){
          var old = prevRows[e.dt] || {}, keepIssued = String(e.dt) >= glStart;
          nextRows[e.dt] = Object.assign({}, x.v2, { model:MODEL_VER, issued: keepIssued, issuedAt: keepIssued ? (old.issuedAt || tms(e.dt) || Date.now()) : null });
        }
        fastNext(next);
      });
    })();
  };
  /* Automatic append-only sync: calculates ONLY brand-new shifts not yet saved in Ledger V2.
     Already-calculated historical shifts stay untouched in Supabase unless Admin clicks "Recalculate Past Shifts". */
  window.auraAutoSyncLedger = function(){
    if(building || window.__auraSurveyDt) return;
    var L = surveyList().slice().reverse(); if(!L.length) return;
    var db = ld2Load(), curRows = db.rows || {}, validSet = {}, glStart = liveIssueStart();
    var myV = verNum(MODEL_VER), cloudV = Math.max(verNum(db && db.model), window.__sharedKvCloudLedgerVer || 0);
    if(cloudV > myV){
      console.warn("[auraAutoSyncLedger] stale tab detected (v" + myV + " < cloud v" + cloudV + "); aborting sync and refreshing");
      if(!window.__auraStaleReloaded){
        window.__auraStaleReloaded = true;
        setTimeout(function(){ window.location.reload(); }, 1500);
      }
      return;
    }
    L.forEach(function(e){ validSet[e.dt] = 1; });
    /* Append-only: ONLY compute brand-new shifts missing from Supabase; never auto-recompute saved past shifts */
    var dirty = L.filter(function(e){ return !curRows[e.dt]; });
    var hasOrphans = Object.keys(curRows).some(function(k){ return !validSet[k]; });
    if(!dirty.length && !hasOrphans) return;
    if(!dirty.length && hasOrphans){
      var pruned = {}; L.forEach(function(e){ if(curRows[e.dt]) pruned[e.dt] = curRows[e.dt]; });
      ld2Save({ ver:2, model:db.model || MODEL_VER, rebuiltAt:db.rebuiltAt || new Date().toISOString(), rows:pruned });
      window.auraRenderLedger(); return;
    }
    building = true; window.__auraLedgerAbort = false;
    var keep = window.__auraSurveyDt || null, i = 0, nextRows = {};
    L.forEach(function(e){ if(curRows[e.dt]) nextRows[e.dt] = curRows[e.dt]; });
    window.__auraLedgerMode = true; window.__auraLedgerRebuilding = true;
    (function next(){
      if(window.__auraLedgerAbort){
        window.__auraLedgerMode = false; window.__auraLedgerRebuilding = false; building = false;
        ld2Save({ ver:2, model:db.model || MODEL_VER, rebuiltAt:new Date().toISOString(), rows:nextRows });
        return;
      }
      if(i >= dirty.length){
        window.__auraLedgerMode = false; window.__auraLedgerRebuilding = false; building = false;
        window.__auraSurveyDt = keep;
        ld2Save({ ver:2, model:db.model || MODEL_VER, rebuiltAt:new Date().toISOString(), rows:nextRows });
        window.auraRenderLedger();
        if(typeof window.v3AdvisorRender === "function") window.v3AdvisorRender();
        return;
      }
      var curIdx = ++i, e = dirty[curIdx - 1];
      runOne(e.dt).then(function(x){
        if(x && x.dt === String(e.dt) && x.v2){
          var old = curRows[e.dt] || {}, keepIssued = String(e.dt) >= glStart;
          nextRows[e.dt] = Object.assign({}, x.v2, { model:MODEL_VER, issued: keepIssued, issuedAt: keepIssued ? (old.issuedAt || tms(e.dt) || Date.now()) : null });
        }
        if(curIdx % 25 === 0){
          ld2Save({ ver:2, model:db.model || MODEL_VER, rebuiltAt:new Date().toISOString(), rows:nextRows });
        }
        fastNext(next);
      });
    })();
  };
  /* Silent live DCS refresh waits for sharedKv readiness; appends any brand-new shift without recalculating past shifts */
  function auto(){
    if(!(document.getElementById("auraReformerWidget") && !document.hidden && !building && !window.__auraSurveyDt)) return;
    var ready = window.__sharedKvReadyPromise ? Promise.race([window.__sharedKvReadyPromise, new Promise(function(r){ setTimeout(r, 8000); })]) : Promise.resolve();
    Promise.resolve(ready).then(function(){
      if(document.getElementById("auraReformerWidget") && !document.hidden && !building && !window.__auraSurveyDt){
        try{ window.triggerAuraOptimizer({ silent: true }); }catch(e){}
        setTimeout(function(){ if(!building && !window.__auraSurveyDt) try{ window.auraAutoSyncLedger(); }catch(e){} }, 3500);
      }
    });
  }
  setTimeout(auto, 7000); setInterval(auto, 15 * 60000);
})();

/* ---------- Tube life usage: life used per peep hole (8 tubes each) since dynamic Tube Replacement Date (default 4 Sep 2026), survey by survey.
   Paralloy H39 WM (14.35 mm, 22 kg/cm2g) · Licensor API 530 Larson-Miller basis: 970 °C = 100,000 h, C = 20. ---------- */
(function(){
  var DEFAULT_START_DATE = "2026-09-04", LIFE = 100000, C = 20, PER_PH = 8;
  function getLim(){ return typeof window.tstLimit === "function" ? window.tstLimit() : 970; }
  function getP(){ return (getLim() + 273.15) * (C + Math.log(LIFE) / Math.LN10); }
  function getTubeStartStr(){
    try{
      var saved = JSON.parse(localStorage.getItem("tubeLifeInputsV1") || "null");
      if(saved && saved.serviceStart && /^\d{4}-\d{2}-\d{2}$/.test(saved.serviceStart) && saved.serviceStart !== "2026-11-19"){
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
  function temps(e){ var pr = null; try{ pr = cuboidAiBuildProfileFromEntry(e); }catch(x){} if(!pr || !pr.zones) return null; var out = [];
    Z.forEach(function(z){ var v = ((pr.zones[z[0]] && pr.zones[z[0]].values) || []).map(Number).map(function(t){ return t > 700 && t < 1100 ? t : NaN; }), zm = med(v);
      for(var i = 0; i < 15; i++){ var nb = []; for(var q = i - 2; q <= i + 2; q++) if(q !== i && isFinite(v[q])) nb.push(v[q]); var nm = med(nb), t = v[i];
        if(!isFinite(t)) t = isFinite(nm) ? nm : zm; else if(isFinite(nm) && t - nm > 40) t = nm; /* pyrometer spike: use neighbours */ out.push(t); } });
    return out.some(isFinite) ? out : null; }
  function compute(){ var START = getStartMs(), TUBE_RS = getTubeRs(); var L = []; try{ L = cuboidGetSortedTempEntries() || []; }catch(e){}
    var nowT = Date.now() + 10 * 60000; L = L.filter(function(e){ var t = e && e.dt ? tms(e.dt) : NaN; return isFinite(t) && t <= nowT; /* a survey stamped later than now has not happened yet */ }).sort(function(a, b){ return tms(a.dt) - tms(b.dt); });
    var S = L.map(function(e){ return { e:e, t:tms(e.dt), T:temps(e) }; }).filter(function(x){ return x.T; });
    var first = S.filter(function(x){ return x.t >= START; })[0]; if(!first) return null;
    var prev = S.filter(function(x){ return x.t < START; }).pop(); var seq = S.filter(function(x){ return x.t >= START; });
    var used = new Array(60).fill(0), rows = [], hist = [], now = Date.now();
    /* startup to first survey: the last survey before startup if any, else the first survey */
    var lead = { t:START, T:(prev || first).T, e:(prev || first).e, lead:true }; seq = [lead].concat(seq);
    seq.forEach(function(x, i){ var t0 = Math.max(START, x.t), t1 = Math.min(now, i + 1 < seq.length ? seq[i + 1].t : now); var h = Math.max(0, (t1 - t0) / 3600000); if(!(h > 0)) return;
      var du = x.T.map(function(T){ return isFinite(T) ? h / tr(T) : 0; }); du.forEach(function(d, k){ used[k] += d; });
      var wk = 0; du.forEach(function(d, k){ if(d > du[wk]) wk = k; }); var sum = du.reduce(function(a, b){ return a + b; }, 0);
      rows.push({ dt:x.lead ? "Startup" : x.e.dt, shift:x.lead ? "" : x.e.shift, h:h, avg:sum / 60, worst:wk, worstD:du[wk], rs:sum * PER_PH * TUBE_RS, peak:Math.max.apply(null, x.T.filter(isFinite)) });
      hist.push({ t0:t0, t:t1, u:used.slice(), T:x.T.slice() }); });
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
        out += '<polyline fill="none" stroke="' + c + '" stroke-width="' + w + '" points="' + pts.join(" ") + '"><title>' + esc(lbl(k)) + ' · used ' + f(u[k] * 100, 3) + ' % · TST now ' + f(R.Tl[k], 0) + ' °C</title></polyline>'; });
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
    var rsDay = R.rate.reduce(function(a, b){ return a + b; }, 0) * 24 * PER_PH * TUBE_RS, lastRow = R.rows[R.rows.length - 1];
    var maxU = Math.max.apply(null, u.concat([1e-9]));
    var tiles = '<div class="tlu-t"><div><span>Cumulative · worst peep hole</span><b>' + f(u[wk] * 100, 3) + ' % used</b><i>' + esc(lbl(wk)) + ' · since ' + esc(startShort) + '</i></div>'
      + '<div><span>Cumulative · furnace average</span><b>' + f(avg * 100, 3) + ' % used</b><i>since ' + esc(startShort) + '</i></div>'
      + '<div><span>Now · years left, worst</span><b>' + (isFinite(yrs(wk)) ? f(Math.min(99, yrs(wk)), 1) + ' yrs' : '—') + '</b><i>' + esc(lbl(wk)) + ' if today\'s TST continues</i></div>'
      + '<div><span>Now · tube life cost per day</span><b style="color:#f87171">' + money(rsDay) + '</b><i>240 tubes × ₹' + f(TUBE_RS / 1e5, 1) + ' L, at today\'s TST</i></div></div>';
    var hm = '<div class="tlu-hm">' + Z.map(function(z, zi){ var c = ""; for(var i = 0; i < 15; i++){ var k = zi * 15 + i; c += '<div class="tlu-c" style="background:' + col(u[k] / maxU) + '" title="' + esc(lbl(k)) + ': ' + f(u[k] * 100, 3) + ' % used since ' + esc(startShort) + ' · TST now ' + f(R.Tl[k], 0) + ' °C"><b>' + (i + 1) + '</b><small>' + f(u[k] * 100, 2) + '%</small></div>'; } return '<div class="tlu-r"><span>' + z[1] + '</span>' + c + '</div>'; }).join("") + '<div class="tlu-n">Cumulative since ' + esc(startShort) + ': colour and number = % of life used (green least, red most). Hover for TST now.</div></div>';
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
    var fast = R.rate.map(function(v, k){ return [v, k]; }).sort(function(a, b){ return b[0] - a[0]; }).slice(0, 6);
    var focus = '<table class="tlu-tb"><tr><th>Peep hole</th><th>TST now</th><th>Used so far</th><th>Years left at today\'s TST</th><th>₹ / day now</th><th>Burners facing</th></tr>' + fast.map(function(x){ var k = x[1], zi = Math.floor(k / 15), ph = k % 15 + 1, walls = zi < 2 ? "A / B" : "C / D", rowsTxt = zi % 2 ? "rows 4–6" : "rows 1–3";
      return '<tr><td>' + esc(lbl(k)) + '</td><td>' + f(R.Tl[k], 0) + ' °C</td><td>' + f(u[k] * 100, 3) + ' %</td><td>' + (isFinite(yrs(k)) ? f(Math.min(99, yrs(k)), 1) : "—") + '</td><td>' + money(x[0] * 24 * PER_PH * TUBE_RS) + '</td><td>' + walls + ' · ' + rowsTxt + ' · B' + Math.max(1, ph - 1) + '–B' + Math.min(15, ph + 1) + '</td></tr>'; }).join("") + '</table><div class="tlu-n">Cut firing on these burners first: the AI-Assisted Advanced Process Control Advisor\'s Cut list targets the same tubes.</div>';
    var tbl = '<details><summary>Per survey (life used in each interval)</summary><div class="tlu-sc"><table class="tlu-tb"><tr><th>Survey</th><th>Hours</th><th>Peak TST</th><th>Avg life used</th><th>Worst peep hole</th><th>₹ of tube life</th></tr>' + R.rows.slice().reverse().map(function(r){ return '<tr><td>' + esc(String(r.dt).replace("T", " ").slice(0, 16)) + (r.shift ? " · " + esc(r.shift) : "") + '</td><td>' + f(r.h, 1) + '</td><td>' + f(r.peak, 0) + ' °C</td><td>' + f(r.avg * 100, 4) + ' %</td><td>' + esc(lbl(r.worst)) + ' ' + f(r.worstD * 100, 4) + ' %</td><td>' + money(r.rs) + '</td></tr>'; }).join("") + '</table></div></details>';
    function sel(k, opts){ return '<select onchange="window.tluFilter(\'' + k + '\', this.value)">' + opts.map(function(o){ return '<option value="' + o[0] + '"' + (String(FIL[k]) === String(o[0]) ? " selected" : "") + '>' + o[1] + '</option>'; }).join("") + '</select>'; }
    host.innerHTML = '<div class="tlu"><div class="tlu-h">Tube life usage &amp; design basis <small>Paralloy H39 WM (14.35 mm, 22 kg/cm²g) · Licensor API 530 (' + getLim() + ' °C = 100,000 h)</small>' + datePickerHtml + '</div>' + tiles + '<div class="tlu-s">Cumulative life used by peep hole</div>' + hm + '<div class="tlu-f"><b>Per peep hole over time</b>' + sel("ch", [["AB","AB chamber"],["CD","CD chamber"]]) + sel("lv", [["both","Bottom + Top"],["bot","Bottom"],["top","Top"]]) + sel("ph", [[0,"All peep holes"]].concat([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15].map(function(n){ return [n, "PH " + n]; }))) + '</div><div id="tluPair"></div><div class="tlu-s">Now: where life is being used fastest (at the latest survey TST)</div>' + focus + tbl + '</div>'; drawPair(); }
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
      var lead = { t:START, T:(prev || seq[0]).T }; var list = [lead].concat(seq);
      list.forEach(function(x, i){ var t0 = Math.max(START, x.t), t1 = Math.min(cutoff, i + 1 < list.length ? list[i + 1].t : cutoff), h = Math.max(0, (t1 - t0) / 3600000);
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
