(function(){
  var REFORMER_DASH_HISTORY_TABLE = "plant_data_history";
  var REFORMER_DASH_REFRESH_MS = 60000;
  var REFORMER_DASH_TREND_RANGE = "8h";
  var REFORMER_DASH_HISTORY_WINDOW_MS = 8 * 60 * 60 * 1000;
  var REFORMER_DASH_BUCKET_MS = 15 * 60 * 1000;
  var REFORMER_DASH_DYNAMIC_TAGS = {
    combAirFlow: "GJA.2041fi2301.pv",      /* Nm3/h, FD fan combustion air (fallback: stoichiometry) */
    combAirTemp: "GJA.2041tic2308.pv",     /* degC, APH preheated air to 2041-F-101 (fallback: 540 C) */
    excessO2Lab: "GJA.EXCESS_O2_LAB.pv",   /* %Vol (fallback: Soft-Sensor FI-2301 / manual / AI-2401) */
    stackTemp:   "GJA.2041ti2302.pv",      /* degC, flue gas to chimney (fallback: 160 C) */
    procSteam:   "GJA.2041fic2402.pv"      /* kg/h, process steam to reformer (live S/C ratio) */
  };
  var REFORMER_DASH_AIR_INLET_TEMP_DEFAULT = 540; /* degC, HGU-3 APH combustion air inlet */
  var REFORMER_DASH_CASING_LOSS_FRAC = 0.015;     /* 1.5% LHV radiation/casing loss (API 560) */
  var REFORMER_DASH_PSA_H2_RECOVERY = 0.89;       /* 89% PSA H2 recovery */
  var REFORMER_DASH_DEFAULT_NCV = {
    CH4: 8570,
    C2H6: 15370,
    C3H8: 22350,
    H2: 2580,
    CO: 3020,
    CO2: 0,
    N2: 0,
    /* PSA-2 heavier gases (site analysis, 21 Dec 2026). LHV per Nm3 at 0 °C. */
    C3H6: 20540,
    iC4H10: 28250,
    nC4H10: 28340,
    iC5H12: 34790,
    nC5H12: 34870
  };
  /* One table for every fuel-gas component: molecular weight, O2 / CO2 / H2O per mole burnt, N2. */
  var REFORMER_GAS = {
    CH4:{mw:16.043,o2:2,co2:1,h2o:2,n2:0}, C2H6:{mw:30.07,o2:3.5,co2:2,h2o:3,n2:0}, C3H8:{mw:44.097,o2:5,co2:3,h2o:4,n2:0},
    C3H6:{mw:42.081,o2:4.5,co2:3,h2o:3,n2:0}, iC4H10:{mw:58.123,o2:6.5,co2:4,h2o:5,n2:0}, nC4H10:{mw:58.123,o2:6.5,co2:4,h2o:5,n2:0},
    iC5H12:{mw:72.15,o2:8,co2:5,h2o:6,n2:0}, nC5H12:{mw:72.15,o2:8,co2:5,h2o:6,n2:0},
    H2:{mw:2.016,o2:0.5,co2:0,h2o:1,n2:0}, CO:{mw:28.01,o2:0.5,co2:1,h2o:0,n2:0}, CO2:{mw:44.01,o2:0,co2:1,h2o:0,n2:0}, N2:{mw:28.014,o2:0,co2:0,h2o:0,n2:1}
  };
  function gasTable(field){ var o={}; Object.keys(REFORMER_GAS).forEach(function(k){ o[k]=REFORMER_GAS[k][field]; }); return o; }
  window.REFORMER_GAS_KEYS = Object.keys(REFORMER_GAS);
  var REFORMER_DASH_NCV = Object.assign({}, REFORMER_DASH_DEFAULT_NCV);
  var REFORMER_DASH_SETTINGS_STORAGE_KEY = "scadaReformerDashSettingsV1";
  var REFORMER_DASH_NAPHTHA_DEFAULT_DENSITY_FACTOR = 0.7;
  var REFORMER_DASH_COMB_AIR_NM3H = 133000; /* combustion air, Nm3/h (no live tag yet) */
  var REFORMER_DASH_AIR_DENSITY = 1.293;    /* kg/Nm3 */
  var REFORMER_DASH_STOICH_AIR_KG = 16.25;  /* kg air / kg fuel */
  var REFORMER_DASH_FLUE_GAS_KG = 17.25;    /* kg flue gas / kg fuel */
  /* manual O2 (lab) used instead of AI-2401 while analyser reads high; 0/blank = use tag */
  var REFORMER_DASH_MANUAL_O2 = (function(){ try{ var v = localStorage.getItem("refdashManualO2"); if(v !== null) return Number(v) || 0; }catch(e){} return 6.1; })();
  var REFORMER_DASH_STACK_TEMP = 160;      /* degC, stack (no tag) */
  var REFORMER_DASH_FLUE_CP = 0.3059;       /* kcal/kg C, mean 25-2727 C */
  var REFORMER_DASH_NAPHTHA_DEFAULT_NCV = 10500;
  var REFORMER_DASH_HGU_DEFAULT_MODE = "naphtha";
  var REFORMER_DASH_HGU_DEFAULT_DIVISOR = (typeof TD_HGU_LOAD_DIVISOR === "number" && isFinite(TD_HGU_LOAD_DIVISOR) && TD_HGU_LOAD_DIVISOR > 0) ? TD_HGU_LOAD_DIVISOR : 26636;
  var REFORMER_DASH_NAPHTHA_DENSITY_FACTOR = REFORMER_DASH_NAPHTHA_DEFAULT_DENSITY_FACTOR;
  var REFORMER_DASH_NAPHTHA_NCV = REFORMER_DASH_NAPHTHA_DEFAULT_NCV;
  var REFORMER_DASH_HGU_MODE = REFORMER_DASH_HGU_DEFAULT_MODE;
  /* Design feed basis (user, Dec 3 2026): naphtha 26636, NG 24485. HGU Load % = FIC2405 / basis x 100 */
  var REFORMER_DASH_HGU_NG_DEFAULT_DIVISOR = 24485;
  var REFORMER_DASH_HGU_DIVISORS = {
    naphtha: REFORMER_DASH_HGU_DEFAULT_DIVISOR,
    ng: REFORMER_DASH_HGU_NG_DEFAULT_DIVISOR
  };
  var REFORMER_DASH_FIELD_ALIAS = {
    hguLoad: "hguLoad",
    abCot: "abCot",
    cdCot: "cdCot",
    flueGas: "flueGas",
    excessO2: "excessO2",
    methaneSlip: "methaneSlip",
    psa1Og: "psa1Flow",
    psa2Og: "psa2Flow",
    naphthaFuel: "naphthaFuel",
    psa1TipP: "psa1Tip",
    ngTipP: "ngTip",
    naphthaTipP: "ngFlow",
    tag2411: "preInlet",
    ngFuelTemp: "preOutlet",
    combAirFlow: "combAirFlow",
    procSteam: "procSteam",
    stackTemp: "stackTemp",
    combAirTemp: "combAirTemp"
  };
  var REFORMER_DASH_PROCESS_ROWS = [
    { label:"HGU Load", key:"hguLoad", unit:"%", min:65, max:110 },
    { label:"AB Side COT", key:"abCot", unit:"degC", min:800, max:900 },
    { label:"CD Side COT", key:"cdCot", unit:"degC", min:800, max:900 },
    { label:"Flue Gas Temp", key:"flueGas", unit:"degC", min:850, max:1110 },
    { label:"Excess O2", key:"excessO2", unit:"%Vol", min:2, max:7 },
    { label:"Methane Slip", key:"methaneSlip", unit:"%Vol", min:1, max:5 },
    { label:"PSA-1 Off Gas", key:"psa1Flow", unit:"Nm3/h", min:15000, max:35000 },
    { label:"PSA-2 Off Gas", key:"psa2Flow", unit:"Nm3/h", min:0, max:35000 },
    { label:"Naphtha Fuel (FI-6301)", key:"naphthaFuel", unit:"kg/h", min:0, max:2000 },
    { label:"NG Fuel Flow (FIC-6311)", key:"ngFlow", unit:"Nm3/h", min:0, max:5000 },
    { label:"Pre reformer Inlet", key:"preInlet", unit:"degC", min:420, max:470 },
    { label:"Pre-reformer Outlet", key:"preOutlet", unit:"degC", min:470, max:520 },
    { label:"Pre-ref Bed Min", key:"preBedMin", unit:"degC", min:470, max:510 }
  ];

  function makeDefaultComposition(){
    return {
      psa1: { CH4:18.5, C2H6:0.3, C3H8:0.1, H2:42.0, CO:12.5, CO2:25.6, N2:1.0 },
      psa2: { CH4:20.0, C2H6:0.5, C3H8:0.2, C3H6:0, iC4H10:0, nC4H10:0, iC5H12:0, nC5H12:0, H2:38.0, CO:14.0, CO2:26.3, N2:1.0 },
      ng: { CH4:87.5, C2H6:6.2, C3H8:2.8, H2:0.0, CO:0.0, CO2:1.8, N2:1.7 }
    };
  }

  function makeEmptyData(){
    return {
      hguLoad: null,
      abCot: null,
      cdCot: null,
      flueGas: null,
      excessO2: null,
      preBedMin: null,
      methaneSlip: null,
      psa1Flow: null,
      psa2Flow: null,
      naphthaFuel: null,
      psa1Tip: null,
      ngTip: null,
      ngFlow: null,
      preInlet: null,
      preOutlet: null,
      h2Production: null,
      combAirFlow: null,
      combAirTemp: null,
      excessO2Lab: null,
      stackTemp: null,
      procSteam: null,
      feedFlowKgh: null
    };
  }

  function cloneReformerComposition(source){
    var defaults = makeDefaultComposition();
    var out = makeDefaultComposition();
    ["psa1","psa2","ng"].forEach(function(group){
      var src = source && source[group] && typeof source[group] === "object" ? source[group] : {};
      Object.keys(defaults[group]).forEach(function(key){
        var n = parseNumberOrNull(src[key]);
        out[group][key] = isFiniteNumber(n) ? clamp(n, 0, 100) : defaults[group][key];
      });
      Object.keys(src).forEach(function(key){
        var n = parseNumberOrNull(src[key]);
        if(key in REFORMER_GAS && !(key in out[group]) && isFiniteNumber(n)) out[group][key] = clamp(n, 0, 100);
      });
    });
    return out;
  }

  function cloneReformerNcvReference(source){
    var src = source && typeof source === "object" ? source : {};
    var out = {};
    Object.keys(REFORMER_DASH_DEFAULT_NCV).forEach(function(key){
      var n = parseNumberOrNull(src[key]);
      out[key] = isFiniteNumber(n) ? clamp(n, 0, 100000) : REFORMER_DASH_DEFAULT_NCV[key];
    });
    return out;
  }

  function getReformerDashHguModeLabel(mode){
    return String(mode || "").toLowerCase() === "ng" ? "NG Mode" : "Naphtha Mode";
  }

  function sanitizeReformerDashHguMode(raw){
    var mode = String(raw || "").trim().toLowerCase();
    return mode === "ng" ? "ng" : "naphtha";
  }

  function cloneReformerHguBasis(source){
    var src = source && typeof source === "object" ? source : {};
    var divisors = src.divisors && typeof src.divisors === "object" ? src.divisors : src;
    var naphtha = parseNumberOrNull(divisors.naphtha != null ? divisors.naphtha : (src.naphthaDivisor != null ? src.naphthaDivisor : src.divisor));
    var ng = parseNumberOrNull(divisors.ng != null ? divisors.ng : src.ngDivisor);
    return {
      mode: sanitizeReformerDashHguMode(src.mode || src.activeMode || REFORMER_DASH_HGU_DEFAULT_MODE),
      divisors: {
        naphtha: isFiniteNumber(naphtha) ? clamp(naphtha, 1, 1000000) : REFORMER_DASH_HGU_DEFAULT_DIVISOR,
        /* 26636 was the old shared default for both feeds; NG design basis is 24485 */
        ng: (isFiniteNumber(ng) && Math.round(ng) !== 26636) ? clamp(ng, 1, 1000000) : REFORMER_DASH_HGU_NG_DEFAULT_DIVISOR
      }
    };
  }

  function getActiveReformerHguLoadDivisor(){
    return sanitizeReformerDashHguMode(REFORMER_DASH_HGU_MODE) === "ng"
      ? REFORMER_DASH_HGU_DIVISORS.ng
      : REFORMER_DASH_HGU_DIVISORS.naphtha;
  }

  function getCurrentReformerHguFeedFlowRaw(){
    try{
      if(typeof getTdProcessBindingByKey !== "function" || typeof getTdPlantBindingTagId !== "function") return null;
      var binding = getTdProcessBindingByKey("hguLoad");
      var tagId = getTdPlantBindingTagId(binding);
      var row = tagId && tdPlantLatestByTag && tdPlantLatestByTag.get ? tdPlantLatestByTag.get(tagId) : null;
      var rawValue = row ? parseNumberOrNull(row.value) : null;
      return isFiniteNumber(rawValue) ? rawValue : null;
    }catch(ignoreHguRawError){
      return null;
    }
  }

  function sanitizeReformerDashSettings(raw){
    var source = raw && typeof raw === "object" ? raw : {};
    var naphtha = source.naphtha && typeof source.naphtha === "object" ? source.naphtha : {};
    var hgu = cloneReformerHguBasis(source.hgu || source.hguLoad || {});
    var density = parseNumberOrNull(naphtha.densityFactor);
    var ncv = parseNumberOrNull(naphtha.ncv);
    var componentNcvSource = source.componentNcv || source.ncvReference || source.ncv || {};
    return {
      version: 1,
      componentNcv: cloneReformerNcvReference(componentNcvSource),
      composition: cloneReformerComposition(source.composition),
      naphtha: {
        densityFactor: isFiniteNumber(density) ? clamp(density, 0.01, 10) : REFORMER_DASH_NAPHTHA_DEFAULT_DENSITY_FACTOR,
        ncv: isFiniteNumber(ncv) ? clamp(ncv, 0, 50000) : REFORMER_DASH_NAPHTHA_DEFAULT_NCV
      },
      hgu: hgu,
      updatedAt: String(source.updatedAt || source.updated_at || "").trim(),
      updatedBy: String(source.updatedBy || source.updated_by || "").trim()
    };
  }

  function loadReformerDashSettingsFromStorage(){
    var parsed = null;
    try{
      var raw = localStorage.getItem(REFORMER_DASH_SETTINGS_STORAGE_KEY);
      if(raw) parsed = JSON.parse(raw);
    }catch(e){}
    if(!parsed && window.__pendingReformerDashSyncSettings){
      parsed = window.__pendingReformerDashSyncSettings;
    }
    var settings = sanitizeReformerDashSettings(parsed || {});
    if(!settings.updatedAt) settings.updatedAt = "";
    return settings;
  }

  var initialReformerDashSettings = loadReformerDashSettingsFromStorage();
  REFORMER_DASH_NCV = cloneReformerNcvReference(initialReformerDashSettings.componentNcv);
  REFORMER_DASH_NAPHTHA_DENSITY_FACTOR = initialReformerDashSettings.naphtha.densityFactor;
  REFORMER_DASH_NAPHTHA_NCV = initialReformerDashSettings.naphtha.ncv;
  REFORMER_DASH_HGU_MODE = initialReformerDashSettings.hgu.mode;
  REFORMER_DASH_HGU_DIVISORS = cloneReformerHguBasis(initialReformerDashSettings.hgu).divisors;

  var reformerDashState = window.__reformerDashState || (window.__reformerDashState = {
    initialized: false,
    resizeBound: false,
    refreshTimer: 0,
    fetchPromise: null,
    activePane: "overview",
    charts: {},
    composition: initialReformerDashSettings.composition,
    settingsUpdatedAt: initialReformerDashSettings.updatedAt,
    settingsUpdatedBy: initialReformerDashSettings.updatedBy,
    settingsDirty: false,
    settingsSaving: false,
    data: makeEmptyData(),
    rowMeta: {},
    latestMap: new Map(),
    historyRows: [],
    historyPoints: [],
    historySynthetic: false,
    historySessionOnly: false,
    historyLoaded: false,
    lastHistoryFetchAt: null,
    liveSessionSamples: [],
    historyMessage: "",
    errorMessage: "",
    mappedCount: 0,
    lastFetchAt: null,
    lastPhdAt: null,
    lastPushAt: null
  });

  function getReformerDashEl(id){
    return document.getElementById(id);
  }

  function isFiniteNumber(value){
    return typeof value === "number" && isFinite(value);
  }

  function parseNumberOrNull(raw){
    if(raw === null || raw === undefined) return null;
    var token = String(raw).trim().replace(/,/g, "");
    if(!token) return null;
    var num = Number(token);
    return isFinite(num) ? num : null;
  }

  function nz(value){
    return isFiniteNumber(value) ? value : 0;
  }

  function clamp(value, min, max){
    var num = isFiniteNumber(value) ? value : min;
    if(num < min) return min;
    if(num > max) return max;
    return num;
  }

  function meanAvailable(list){
    var vals = [];
    (Array.isArray(list) ? list : []).forEach(function(item){
      if(isFiniteNumber(item)) vals.push(item);
    });
    if(!vals.length) return null;
    return vals.reduce(function(sum, item){ return sum + item; }, 0) / vals.length;
  }

  function formatValue(value, decimals, fallback){
    if(!isFiniteNumber(value)) return fallback || "—";
    var places = typeof decimals === "number" ? decimals : 2;
    if(Math.abs(value - Math.round(value)) < 0.000001 && places > 0){
      return String(Math.round(value));
    }
    return Number(value).toFixed(places);
  }

  function parseDashDate(raw){
    if(typeof parseTdPlantDate === "function") return parseTdPlantDate(raw);
    if(!raw) return null;
    var dt = raw instanceof Date ? raw : new Date(raw);
    return isFinite(dt.getTime()) ? dt : null;
  }

  function formatDashMoment(dt){
    if(typeof formatTdPlantStatMoment === "function") return formatTdPlantStatMoment(dt);
    if(!dt) return "—";
    return dt.toLocaleTimeString([], {hour:"2-digit", minute:"2-digit", second:"2-digit"});
  }

  function formatDashDateTime(dt){
    if(typeof formatTdPlantDateTime === "function") return formatTdPlantDateTime(dt);
    if(!dt) return "—";
    return dt.toLocaleDateString([], {day:"2-digit", month:"short"}) + " " + dt.toLocaleTimeString([], {hour:"2-digit", minute:"2-digit", second:"2-digit"});
  }

  function getDashAgoLabel(dt){
    if(typeof getTdPlantAgoLabel === "function") return getTdPlantAgoLabel(dt);
    if(!dt) return "";
    var diff = Math.round((Date.now() - dt.getTime()) / 60000);
    if(diff < 1) return "just now";
    if(diff === 1) return "1 min ago";
    if(diff < 60) return diff + " min ago";
    var hours = Math.round(diff / 60);
    return hours === 1 ? "1 hr ago" : (hours + " hr ago");
  }

  function getReformerDashSettingsPayload(){
    return {
      version: 1,
      componentNcv: cloneReformerNcvReference(REFORMER_DASH_NCV),
      composition: cloneReformerComposition(reformerDashState.composition),
      naphtha: {
        densityFactor: REFORMER_DASH_NAPHTHA_DENSITY_FACTOR,
        ncv: REFORMER_DASH_NAPHTHA_NCV
      },
      hgu: {
        mode: REFORMER_DASH_HGU_MODE,
        divisors: {
          naphtha: REFORMER_DASH_HGU_DIVISORS.naphtha,
          ng: REFORMER_DASH_HGU_DIVISORS.ng
        }
      },
      updatedAt: reformerDashState.settingsUpdatedAt || "",
      updatedBy: reformerDashState.settingsUpdatedBy || ""
    };
  }

  function persistReformerDashSettings(){
    try{
      localStorage.setItem(REFORMER_DASH_SETTINGS_STORAGE_KEY, JSON.stringify(getReformerDashSettingsPayload()));
    }catch(e){}
  }

  function getReformerDashEditorId(){
    try{
      if(typeof getLoggedInEmpId === "function") return getLoggedInEmpId() || "";
    }catch(e){}
    return "";
  }

  function markReformerDashSettingsEdited(){
    reformerDashState.settingsUpdatedAt = new Date().toISOString();
    reformerDashState.settingsUpdatedBy = getReformerDashEditorId();
    reformerDashState.settingsDirty = true;
    persistReformerDashSettings();
    renderReformerDashSettingsStatus();
  }

  function refreshReformerHguDerivedViews(){
    if(typeof restoreTdPlantImportedValues === "function"){
      restoreTdPlantImportedValues();
    }
    if(typeof renderCuboidReformerSummary === "function"){
      renderCuboidReformerSummary();
    }
  }

  function renderReformerDashSettingsStatus(){
    var status = getReformerDashEl("refdash-comp-save-status");
    var btn = getReformerDashEl("refdash-comp-save-btn");
    if(btn) btn.disabled = !!reformerDashState.settingsSaving;
    if(!status) return;
    if(reformerDashState.settingsSaving){
      status.textContent = "Saving to central...";
      return;
    }
    var savedAt = parseDashDate(reformerDashState.settingsUpdatedAt);
    var stamp = savedAt ? (formatDashDateTime(savedAt) + " (" + getDashAgoLabel(savedAt) + ")") : "defaults";
    var by = reformerDashState.settingsUpdatedBy ? (" by " + reformerDashState.settingsUpdatedBy) : "";
    if(!savedAt && !reformerDashState.settingsDirty){
      status.textContent = "Local default reformer basis";
      return;
    }
    status.textContent = (reformerDashState.settingsDirty ? "Unsaved reformer basis · " : "Synced reformer basis · ") + stamp + by;
  }

  function applyReformerDashSyncSettings(raw, opts){
    var options = opts || {};
    var incoming = sanitizeReformerDashSettings(raw || {});
    var incomingMs = incoming.updatedAt ? Date.parse(incoming.updatedAt) : 0;
    var localMs = reformerDashState.settingsUpdatedAt ? Date.parse(reformerDashState.settingsUpdatedAt) : 0;
    if(options.source === "server" && reformerDashState.settingsDirty && localMs && incomingMs && incomingMs < localMs){
      renderReformerDashSettingsStatus();
      return false;
    }
    reformerDashState.composition = incoming.composition;
    REFORMER_DASH_NCV = cloneReformerNcvReference(incoming.componentNcv);
    REFORMER_DASH_NAPHTHA_DENSITY_FACTOR = incoming.naphtha.densityFactor;
    REFORMER_DASH_NAPHTHA_NCV = incoming.naphtha.ncv;
    REFORMER_DASH_HGU_MODE = incoming.hgu.mode;
    REFORMER_DASH_HGU_DIVISORS = cloneReformerHguBasis(incoming.hgu).divisors;
    reformerDashState.settingsUpdatedAt = incoming.updatedAt || reformerDashState.settingsUpdatedAt || "";
    reformerDashState.settingsUpdatedBy = incoming.updatedBy || "";
    reformerDashState.settingsDirty = options.source !== "server" && !!options.dirty;
    persistReformerDashSettings();
    refreshReformerHguDerivedViews();
    if(options.render !== false) renderReformerDashboardFromState();
    else renderReformerDashSettingsStatus();
    return true;
  }

  async function saveReformerDashFuelBasis(){
    persistReformerDashSettings();
    reformerDashState.settingsSaving = true;
    renderReformerDashSettingsStatus();
    try{
      if(typeof exportToExcel !== "function") throw new Error("Central save is not available.");
      var result = await exportToExcel({ silent:true, source:"reformer-fuel-basis" });
      if(result === true || result === "queued"){
        reformerDashState.settingsDirty = false;
        persistReformerDashSettings();
        renderReformerDashSettingsStatus();
        if(typeof showSaveActionToast === "function"){
          showSaveActionToast(result === true ? "✅ Reformer basis synced across devices" : "📶 Reformer basis queued for central sync");
        }
        return result;
      }
      throw new Error("Central save did not complete.");
    }catch(err){
      if(typeof showSaveActionToast === "function"){
        showSaveActionToast("⚠ Fuel basis saved locally, central sync failed.");
      }
      console.warn("Fuel basis save failed:", err);
      return false;
    }finally{
      reformerDashState.settingsSaving = false;
      renderReformerDashSettingsStatus();
    }
  }

  function getDashTheme(){
    var root = getReformerDashEl("tab-reformerdash") || document.documentElement;
    var styles = window.getComputedStyle(root);
    return {
      text: (styles.getPropertyValue("--refdash-text") || "").trim() || "#e8eef7",
      dim: (styles.getPropertyValue("--refdash-dim") || "").trim() || "#91a5bb",
      muted: (styles.getPropertyValue("--refdash-muted") || "").trim() || "#5f7289",
      border: (styles.getPropertyValue("--refdash-border") || "").trim() || "rgba(126,200,240,0.18)",
      accent: (styles.getPropertyValue("--refdash-accent") || "").trim() || "#7ec8f0",
      accent2: (styles.getPropertyValue("--refdash-accent-2") || "").trim() || "#f59e0b",
      green: (styles.getPropertyValue("--refdash-green") || "").trim() || "#22c55e",
      red: (styles.getPropertyValue("--refdash-red") || "").trim() || "#fb7185",
      purple: (styles.getPropertyValue("--refdash-purple") || "").trim() || "#c084fc",
      blue: (styles.getPropertyValue("--refdash-blue") || "").trim() || "#60a5fa",
      cyan: (styles.getPropertyValue("--refdash-cyan") || "").trim() || "#22d3ee",
      panel: (styles.getPropertyValue("--refdash-panel-strong") || "").trim() || "rgba(15,23,42,0.94)"
    };
  }

  function getBindingByKey(bindingKey){
    if(typeof getTdProcessBindingByKey === "function"){
      return getTdProcessBindingByKey(bindingKey);
    }
    if(!Array.isArray(TD_PROCESS_FIELD_BINDINGS)) return null;
    for(var i = 0; i < TD_PROCESS_FIELD_BINDINGS.length; i++){
      if(TD_PROCESS_FIELD_BINDINGS[i] && TD_PROCESS_FIELD_BINDINGS[i].key === bindingKey){
        return TD_PROCESS_FIELD_BINDINGS[i];
      }
    }
    return null;
  }

  function getStateKeyFromHistoryRow(row){
    var tagId = String(row && row.tag_id || "").trim();
    if(tagId){
      for(var bindingKey in REFORMER_DASH_FIELD_ALIAS){
        if(!Object.prototype.hasOwnProperty.call(REFORMER_DASH_FIELD_ALIAS, bindingKey)) continue;
        var binding = getBindingByKey(bindingKey);
        var resolvedTagId = typeof getTdPlantBindingTagId === "function" ? getTdPlantBindingTagId(binding) : String(binding && binding.plantTagId || "").trim();
        if(binding && resolvedTagId === tagId) return REFORMER_DASH_FIELD_ALIAS[bindingKey];
      }
    }
    var label = String(row && (row.label || row.name) || "").trim().toLowerCase();
    if(!label) return "";
    for(var key in REFORMER_DASH_FIELD_ALIAS){
      if(!Object.prototype.hasOwnProperty.call(REFORMER_DASH_FIELD_ALIAS, key)) continue;
      var rowBinding = getBindingByKey(key);
      if(!rowBinding) continue;
      var exportLabel = String(rowBinding.exportLabel || "").toLowerCase();
      if(exportLabel && label.indexOf(exportLabel) >= 0) return REFORMER_DASH_FIELD_ALIAS[key];
      var tokens = Array.isArray(rowBinding.importLabels) ? rowBinding.importLabels : [];
      for(var t = 0; t < tokens.length; t++){
        if(label.indexOf(String(tokens[t] || "").toLowerCase()) >= 0){
          return REFORMER_DASH_FIELD_ALIAS[key];
        }
      }
    }
    return "";
  }

  function getLatestSavedEntry(){
    if(Array.isArray(tempDataEntries) && tempDataEntries.length) return tempDataEntries[0] || null;
    try{
      var raw = localStorage.getItem("tempDataEntries");
      var parsed = raw ? JSON.parse(raw) : [];
      if(Array.isArray(parsed) && parsed.length) return parsed[0] || null;
    }catch(ignoreStorageError){}
    return null;
  }

  function readFallbackValue(entryKey, inputId){
    var directRaw = getReformerDashEl(inputId) && getReformerDashEl(inputId).value;
    var direct = entryKey === "hguLoad"
      ? normalizeTdHguLoadPercent(directRaw)
      : parseNumberOrNull(directRaw);
    if(isFiniteNumber(direct)) return direct;
    var list = Array.isArray(tempDataEntries) ? tempDataEntries.slice() : [];
    list.sort(function(a, b){
      var ta = Date.parse(String((a && a.dt) || "").replace(" ", "T"));
      var tb = Date.parse(String((b && b.dt) || "").replace(" ", "T"));
      return (isFinite(tb) ? tb : -Infinity) - (isFinite(ta) ? ta : -Infinity);
    });
    for(var fi = 0; fi < list.length; fi++){
      var cand = list[fi];
      if(!cand) continue;
      var parsed = entryKey === "hguLoad"
        ? normalizeTdHguLoadPercent(cand[entryKey])
        : parseNumberOrNull(cand[entryKey]);
      if(isFiniteNumber(parsed)) return parsed;
    }
    return null;
  }

  function collectLatestRowsSafe(rows){
    if(typeof collectTdPlantLatestRows === "function"){
      return collectTdPlantLatestRows(rows);
    }
    var latest = new Map();
    (Array.isArray(rows) ? rows : []).forEach(function(row){
      if(!row) return;
      var tagId = String(row.tag_id || "").trim();
      if(tagId && !latest.has(tagId)) latest.set(tagId, row);
    });
    return latest;
  }

  function deriveDashTimeline(latestMap){
    reformerDashState.lastPhdAt = null;
    reformerDashState.lastPushAt = null;
    if(!latestMap || !latestMap.forEach) return;
    latestMap.forEach(function(row){
      var phdAt = parseDashDate(row && row.synced_at);
      var pushAt = parseDashDate(row && (row.pushed_at || row.synced_at));
      if(phdAt && (!reformerDashState.lastPhdAt || phdAt > reformerDashState.lastPhdAt)) reformerDashState.lastPhdAt = phdAt;
      if(pushAt && (!reformerDashState.lastPushAt || pushAt > reformerDashState.lastPushAt)) reformerDashState.lastPushAt = pushAt;
    });
  }

  function mapCurrentRowsToState(rows){
    var latestMap = collectLatestRowsSafe(rows);
    var data = makeEmptyData();
    var rowMeta = {};
    for(var bindingKey in REFORMER_DASH_FIELD_ALIAS){
      if(!Object.prototype.hasOwnProperty.call(REFORMER_DASH_FIELD_ALIAS, bindingKey)) continue;
      var binding = getBindingByKey(bindingKey);
      if(!binding || !binding.plantTagId) continue;
      var resolvedTagId = typeof getTdPlantBindingTagId === "function" ? getTdPlantBindingTagId(binding) : binding.plantTagId;
      var row = latestMap.get(resolvedTagId);
      if(!row) continue;
      var stateKey = REFORMER_DASH_FIELD_ALIAS[bindingKey];
      data[stateKey] = bindingKey === "hguLoad"
        ? normalizeTdHguLoadPercent(row.value)
        : parseNumberOrNull(row.value);
      if(stateKey==="psa2Flow"){
        data.__psa2UnitValid=!!window.HGU.fic3009Unit(row.tag_id || resolvedTagId,row.unit);
      }
      rowMeta[stateKey] = {
        label: row.label || binding.exportLabel || stateKey,
        unit: row.unit || "",
        tagId: row.tag_id || resolvedTagId,
        syncedAt: row.synced_at || "",
        pushedAt: row.pushed_at || row.synced_at || ""
      };
    }
    data.preBedMin = readFallbackValue("preRefMin", "td-prereformer-min");
    if(!isFiniteNumber(data.preBedMin) && isFiniteNumber(data.preOutlet)) data.preBedMin = data.preOutlet;
    data.h2Production = data.hguLoad;
    /* Read optional dynamic DCS tags (Excel -> Supabase plant_data) with safe physical fallbacks */
    var feedRow = latestMap.get("GJA.2041fic2405.pv");
    if(feedRow) data.feedFlowKgh = parseNumberOrNull(feedRow.value);
    Object.keys(REFORMER_DASH_DYNAMIC_TAGS).forEach(function(dk){
      var dTag = REFORMER_DASH_DYNAMIC_TAGS[dk];
      var dRow = latestMap.get(dTag);
      if(dRow){
        var dv = parseNumberOrNull(dRow.value);
        if(isFiniteNumber(dv)) data[dk] = dv;
      }
    });
    reformerDashState.mappedCount = Object.keys(rowMeta).length;
    deriveDashTimeline(latestMap);
    return {
      latestMap: latestMap,
      data: data,
      rowMeta: rowMeta
    };
  }

  async function fetchReformerCurrentRows(){
    if(typeof fetchTdPlantImportRows === "function"){
      return await fetchTdPlantImportRows();
    }
    throw new Error("Plant data service is not available.");
  }

  function buildReformerHistoryLimit(tagCount){
    var tags = Math.max(1, parseInt(tagCount, 10) || 0);
    return Math.min(10000, Math.max(6000, tags * 960));
  }

  function getReformerHistoryStampMs(row){
    return Date.parse(String((row && (row.pushed_at || row.synced_at || row.recorded_at || row.created_at)) || "")) || 0;
  }

  function normalizeReformerHistoryRows(rows, sinceIso, limit){
    var sinceMs = Date.parse(String(sinceIso || ""));
    var filtered = (Array.isArray(rows) ? rows : []).filter(function(row){
      if(!row || !String(row.tag_id || "").trim()) return false;
      var stampMs = getReformerHistoryStampMs(row);
      if(isFinite(sinceMs) && (!stampMs || stampMs < sinceMs)) return false;
      return !!stampMs;
    }).sort(function(left, right){
      return getReformerHistoryStampMs(left) - getReformerHistoryStampMs(right);
    });
    if(Number.isFinite(limit) && limit > 0 && filtered.length > limit){
      filtered = filtered.slice(-limit);
    }
    return filtered;
  }

  async function fetchReformerHistoryRowsFromApi(sinceIso, wantedTags, limit){
    if(typeof fetch !== "function") return [];
    var query = [
      "since=" + encodeURIComponent(String(sinceIso || "")),
      "limit=" + encodeURIComponent(String(limit || 5000)),
      "prefer_live=1",
      "_ts=" + encodeURIComponent(String(Date.now()))
    ];
    if(Array.isArray(wantedTags) && wantedTags.length){
      query.push("tags=" + encodeURIComponent(wantedTags.join(",")));
    }
    var response = await fetch("/api/scada/plant/history?" + query.join("&"), {
      method: "GET",
      cache: "no-store"
    });
    var text = await response.text().catch(function(){ return ""; });
    var payload = null;
    try{
      payload = text ? JSON.parse(text) : null;
    }catch(ignoreParseError){
      payload = null;
    }
    if(!response.ok){
      var err = new Error(parseTdPlantFetchErrorMessage(payload, "HTTP " + response.status));
      err.status = response.status;
      err.payload = payload;
      err.responseText = text;
      throw err;
    }
    if(Array.isArray(payload)) return normalizeReformerHistoryRows(payload, sinceIso, limit);
    if(payload && Array.isArray(payload.rows)) return normalizeReformerHistoryRows(payload.rows, sinceIso, limit);
    return [];
  }

  async function fetchTdPlantHistoryRowsDirect(sinceIso, wantedTags, limit){
    var tagsFilter = "";
    if(Array.isArray(wantedTags) && wantedTags.length){
      tagsFilter = "&tag_id=in.(" + wantedTags.map(function(tag){
        return String(tag || "").trim();
      }).filter(Boolean).join(",") + ")";
    }
    var pushQuery = encodeURIComponent(TD_PLANT_HISTORY_TABLE)
      + "?select=tag_id,label,value,pushed_at,synced_at,recorded_at"
      + "&pushed_at=gte." + encodeURIComponent(String(sinceIso || ""))
      + tagsFilter
      + "&order=pushed_at.desc&limit=" + encodeURIComponent(String(limit || 5000));
    try{
      var pushedRows = await fetchTdPlantDirectJson(pushQuery);
      return normalizeReformerHistoryRows(pushedRows, sinceIso, limit);
    }catch(pushErr){
      var pushMsg = String((pushErr && (pushErr.message || pushErr.responseText)) || "").toLowerCase();
      if(!(pushErr && pushErr.status === 400 && pushMsg.indexOf("pushed_at") >= 0)){
        throw pushErr;
      }
    }
    var query = encodeURIComponent(TD_PLANT_HISTORY_TABLE)
      + "?select=tag_id,label,value,recorded_at,synced_at"
      + "&recorded_at=gte." + encodeURIComponent(String(sinceIso || ""))
      + tagsFilter;
    query += "&order=recorded_at.desc&limit=" + encodeURIComponent(String(limit || 5000));
    var rows = await fetchTdPlantDirectJson(
      query
    );
    return normalizeReformerHistoryRows(rows, sinceIso, limit);
  }

  async function fetchReformerHistoryRows(){
    if(typeof isTdPlantDemoMode === "function" && isTdPlantDemoMode()){
      return await fetchTdDemoHistoryRows();
    }
    if(typeof fetch !== "function") return { rows: [], error: "History service is not available." };
    var wantedTags = (typeof getTdPlantMappedBindings === "function" ? getTdPlantMappedBindings() : [])
      .map(function(binding){ return String(typeof getTdPlantBindingTagId === "function" ? getTdPlantBindingTagId(binding) : (binding && binding.plantTagId) || "").trim(); })
      .filter(Boolean);
    var sinceIso = new Date(Date.now() - REFORMER_DASH_HISTORY_WINDOW_MS).toISOString();
    var limit = buildReformerHistoryLimit(wantedTags.length);
    try{
      var data = [];
      if(REFORMER_DASH_HISTORY_WINDOW_MS > 24 * 3600000){
        /* Use hourly RPC for 7d/30d/90d ranges so full Sep-Dec history loads fast without row truncation */
        var sbUrl = (typeof getTdPlantSupabaseUrl === "function" ? getTdPlantSupabaseUrl() : "https://lawrglgxkrfibajixfkp.supabase.co").replace(/\/+$/, "");
        var sbKey = typeof getTdPlantSupabaseKey === "function" ? getTdPlantSupabaseKey() : "";
        var rpcRes = await fetch(sbUrl + "/rest/v1/rpc/tube_life_hourly", {
          method: "POST",
          headers: { "apikey": sbKey, "Authorization": "Bearer " + sbKey, "Content-Type": "application/json" },
          body: JSON.stringify({ p_tags: wantedTags, p_from: sinceIso })
        });
        if(rpcRes.ok){
          var rpcRows = await rpcRes.json();
          data = (Array.isArray(rpcRows) ? rpcRows : []).map(function(r){
            return { tag_id: r.t, value: Number(r.v), recorded_at: r.h, pushed_at: r.h, synced_at: r.h };
          });
        }
      }
      if(!data.length){
        try{
          data = await fetchReformerHistoryRowsFromApi(sinceIso, wantedTags, limit);
        }catch(apiErr){
          data = await fetchTdPlantHistoryRowsDirect(sinceIso, wantedTags, limit);
        }
      }
      return {
        rows: normalizeReformerHistoryRows(data, sinceIso, Math.max(limit, data.length)),
        error: ""
      };
    }catch(e){
      return { rows: [], error: "History data could not be loaded right now." };
    }
  }

  function bucketHistoryRows(rows){
    var buckets = new Map();
    (Array.isArray(rows) ? rows : []).forEach(function(row){
      var stateKey = getStateKeyFromHistoryRow(row);
      if(!stateKey) return;
      var dt = parseDashDate(row.pushed_at || row.synced_at || row.recorded_at || row.created_at);
      if(!dt) return;
      var num = parseNumberOrNull(row.value);
      if(!isFiniteNumber(num)) return;
      var bucketKey = Math.floor(dt.getTime() / REFORMER_DASH_BUCKET_MS) * REFORMER_DASH_BUCKET_MS;
      if(!buckets.has(bucketKey)){
        buckets.set(bucketKey, { time: new Date(bucketKey), values: {} });
      }
      var bucket = buckets.get(bucketKey);
      if(!bucket.values[stateKey]) bucket.values[stateKey] = [];
      bucket.values[stateKey].push(num);
    });
    return Array.from(buckets.keys()).sort(function(a, b){ return a - b; }).map(function(key){
      var bucket = buckets.get(key);
      var point = { time: bucket.time, label: formatHistoryBucketLabel(bucket.time) };
      for(var field in bucket.values){
        if(!Object.prototype.hasOwnProperty.call(bucket.values, field)) continue;
        var vals = bucket.values[field];
        point[field] = vals.reduce(function(sum, item){ return sum + item; }, 0) / vals.length;
      }
      point.efficiency = calcReformerMetrics(point).efficiency;
      return point;
    });
  }

  function hashSyntheticDemoSeed(text){
    var input = String(text || "");
    var hash = 2166136261;
    for(var i = 0; i < input.length; i++){
      hash ^= input.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function getSyntheticDemoAmplitude(fieldKey, baseValue){
    var base = Math.abs(nz(baseValue));
    if(fieldKey === "hguLoad") return Math.max(0.35, base * 0.012);
    if(fieldKey === "abCot" || fieldKey === "cdCot" || fieldKey === "flueGas" || fieldKey === "preInlet" || fieldKey === "preOutlet" || fieldKey === "preBedMin"){
      return Math.max(1.2, base * 0.01);
    }
    if(fieldKey === "psa1Flow" || fieldKey === "psa2Flow" || fieldKey === "ngFlow"){
      return Math.max(40, base * 0.018);
    }
    if(fieldKey === "naphthaFuel"){
      return Math.max(0.4, base * 0.08);
    }
    if(fieldKey === "psa1Tip" || fieldKey === "ngTip"){
      return Math.max(0.01, base * 0.08);
    }
    if(fieldKey === "methaneSlip" || fieldKey === "excessO2"){
      return Math.max(0.06, base * 0.04);
    }
    return Math.max(0.08, base * 0.02);
  }

  function clampSyntheticDemoValue(fieldKey, baseValue, nextValue){
    if(!isFiniteNumber(nextValue)) return null;
    var base = nz(baseValue);
    var lower = 0;
    var upper = Math.max(0, base);
    if(fieldKey === "psa1Tip" || fieldKey === "ngTip"){
      lower = Math.max(0, base - 0.05);
      upper = base + 0.05;
    }else if(fieldKey === "methaneSlip" || fieldKey === "excessO2"){
      lower = Math.max(0, base * 0.92);
      upper = Math.max(lower + 0.2, base * 1.08);
    }else if(fieldKey === "abCot" || fieldKey === "cdCot" || fieldKey === "flueGas" || fieldKey === "preInlet" || fieldKey === "preOutlet" || fieldKey === "preBedMin"){
      lower = Math.max(0, base - 8);
      upper = base + 8;
    }else{
      lower = Math.max(0, base * 0.95);
      upper = Math.max(lower + 1, base * 1.05);
    }
    return clamp(nextValue, lower, upper);
  }

  function buildSyntheticDemoHistoryPoints(baseData){
    var points = [];
    if(!baseData) return points;
    var now = Date.now();
    var bucketCount = Math.max(1, Math.round(REFORMER_DASH_HISTORY_WINDOW_MS / REFORMER_DASH_BUCKET_MS));
    var seedBase = hashSyntheticDemoSeed(JSON.stringify(baseData));
    for(var i = bucketCount - 1; i >= 0; i--){
      var bucketTime = now - (i * REFORMER_DASH_BUCKET_MS);
      var bucketDate = new Date(bucketTime);
      var point = {
        time: bucketDate,
        label: formatHistoryBucketLabel(bucketDate)
      };
      for(var key in baseData){
        if(!Object.prototype.hasOwnProperty.call(baseData, key) || key === "h2Production") continue;
        var baseValue = baseData[key];
        if(!isFiniteNumber(baseValue)) continue;
        var seed = hashSyntheticDemoSeed(key + ":" + seedBase);
        var wavePrimary = Math.sin((bucketCount - i + (seed % 5)) / 2.7);
        var waveSecondary = Math.cos((bucketCount - i + (seed % 11)) / 4.8);
        var wobble = (((seed + (bucketCount - i) * 37) % 1000) / 1000) - 0.5;
        var amplitude = getSyntheticDemoAmplitude(key, baseValue);
        var nextValue = baseValue + ((wavePrimary * 0.55) + (waveSecondary * 0.25) + (wobble * 0.2)) * amplitude;
        point[key] = clampSyntheticDemoValue(key, baseValue, nextValue);
      }
      point.h2Production = point.hguLoad;
      point.efficiency = calcReformerMetrics(point).efficiency;
      points.push(point);
    }
    return points;
  }

  function trimReformerLiveSessionSamples(){
    var cutoffMs = Date.now() - REFORMER_DASH_HISTORY_WINDOW_MS;
    reformerDashState.liveSessionSamples = (Array.isArray(reformerDashState.liveSessionSamples) ? reformerDashState.liveSessionSamples : []).filter(function(sample){
      var dt = sample && sample.time instanceof Date ? sample.time : parseDashDate(sample && sample.time);
      return !!(dt && dt.getTime() >= cutoffMs);
    });
  }

  function captureReformerLiveSessionSample(data){
    var sourceMode = typeof getTdPlantSourceMode === "function" ? getTdPlantSourceMode() : "live";
    if(sourceMode !== "live") return;
    var pv = data || reformerDashState.data || makeEmptyData();
    var sample = {
      time: new Date(),
      sourceMode: sourceMode
    };
    var valueCount = 0;
    for(var key in pv){
      if(!Object.prototype.hasOwnProperty.call(pv, key) || key === "h2Production") continue;
      if(!isFiniteNumber(pv[key])) continue;
      sample[key] = pv[key];
      valueCount += 1;
    }
    if(!valueCount) return;
    sample.h2Production = sample.hguLoad;
    reformerDashState.liveSessionSamples.push(sample);
    trimReformerLiveSessionSamples();
  }

  function buildReformerLiveSessionHistoryPoints(){
    trimReformerLiveSessionSamples();
    var buckets = new Map();
    (Array.isArray(reformerDashState.liveSessionSamples) ? reformerDashState.liveSessionSamples : []).forEach(function(sample){
      if(!sample || sample.sourceMode !== "live") return;
      var dt = sample.time instanceof Date ? sample.time : parseDashDate(sample.time);
      if(!dt) return;
      var bucketKey = Math.floor(dt.getTime() / REFORMER_DASH_BUCKET_MS) * REFORMER_DASH_BUCKET_MS;
      if(!buckets.has(bucketKey)){
        buckets.set(bucketKey, { time: new Date(bucketKey), values: {} });
      }
      var bucket = buckets.get(bucketKey);
      for(var key in sample){
        if(!Object.prototype.hasOwnProperty.call(sample, key) || key === "time" || key === "sourceMode" || key === "h2Production") continue;
        if(!isFiniteNumber(sample[key])) continue;
        if(!bucket.values[key]) bucket.values[key] = [];
        bucket.values[key].push(sample[key]);
      }
    });
    return Array.from(buckets.keys()).sort(function(a, b){ return a - b; }).map(function(key){
      var bucket = buckets.get(key);
      var point = { time: bucket.time, label: formatHistoryBucketLabel(bucket.time) };
      for(var field in bucket.values){
        if(!Object.prototype.hasOwnProperty.call(bucket.values, field)) continue;
        var vals = bucket.values[field];
        point[field] = vals.reduce(function(sum, item){ return sum + item; }, 0) / Math.max(vals.length, 1);
      }
      point.h2Production = point.hguLoad;
      point.efficiency = calcReformerMetrics(point).efficiency;
      return point;
    });
  }

  function formatHistoryBucketLabel(dt){
    if(!dt) return "";
    return dt.toLocaleDateString([], { day:"2-digit", month:"short" }) + " " + dt.toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" });
  }

  function calcMixNCV(comp){
    var total = 0;
    for(var key in comp){
      if(!Object.prototype.hasOwnProperty.call(comp, key)) continue;
      total += (nz(comp[key]) / 100) * nz(REFORMER_DASH_NCV[key]);
    }
    return total;
  }

  /* FI-6301 is already kg/h (offset-corrected on fetch) */
  function calcNaphthaMassFlowKgh(flowKgh){
    return isFiniteNumber(flowKgh) ? Math.max(0, flowKgh) : null;
  }

  function calcNaphthaMassFlowTph(flowKgh){
    var kgh = calcNaphthaMassFlowKgh(flowKgh);
    return isFiniteNumber(kgh) ? (kgh / 1000) : null;
  }

  function calcReformerMetrics(source){
    var pv = source || reformerDashState.data || makeEmptyData();
    var psa1NCV = calcMixNCV(reformerDashState.composition.psa1);
    var psa2NCV = calcMixNCV(reformerDashState.composition.psa2);
    var ngNCV = calcMixNCV(reformerDashState.composition.ng);
    // Site-confirmed FIC-3009 is already a normal volume rate, including
    // old Uniformance records labelled KG/HR. Ignore stale browser preferences.
    var psa2Unit="nm3", unitConfirmed=pv.__psa2UnitValid!==false;

    /* Component-wise exact 7-species stoichiometry & molecular weight from live Fuel Comp lab basis */
    var COMP_MW  = gasTable("mw");
    var COMP_O2  = gasTable("o2");
    var COMP_CO2 = gasTable("co2");
    var COMP_H2O = gasTable("h2o");
    var COMP_N2  = gasTable("n2");
    function gasProps(comp){
      var mw = 0, o2m = 0, co2m = 0, h2om = 0, n2m = 0, pctSum = 0;
      for(var k in COMP_MW){
        var frac = nz(comp && comp[k]) / 100;
        pctSum += frac;
        mw   += frac * COMP_MW[k];
        o2m  += frac * COMP_O2[k];
        co2m += frac * COMP_CO2[k];
        h2om += frac * COMP_H2O[k];
        n2m  += frac * COMP_N2[k];
      }
      if(pctSum > 0.1 && Math.abs(pctSum - 1) > 0.01){
        mw /= pctSum; o2m /= pctSum; co2m /= pctSum; h2om /= pctSum; n2m /= pctSum;
      }
      return { density: mw / 22.414, stoichAirNm3: o2m / 0.2095, o2m: o2m, co2m: co2m, h2om: h2om, n2m: n2m };
    }
    var gpPsa1 = gasProps(reformerDashState.composition.psa1);
    var gpPsa2 = gasProps(reformerDashState.composition.psa2);
    var gpNg   = gasProps(reformerDashState.composition.ng);

    var psa1Nm3 = nz(pv.psa1Flow);
    var psa2Nm3 = nz(pv.psa2Flow);
    var psa2Mass = psa2Nm3 * gpPsa2.density;
    var totalOffGas = psa1Nm3 + psa2Nm3;
    var naphthaMassTph = calcNaphthaMassFlowTph(pv.naphthaFuel);
    var naphthaMassKgh = calcNaphthaMassFlowKgh(pv.naphthaFuel);
    var ngIsLive = isFiniteNumber(pv.ngFlow);
    var ngFuelFlow = ngIsLive ? Math.max(0, pv.ngFlow) : Math.max(0, 2400 - (totalOffGas * 0.018) - (nz(naphthaMassTph) * 0.12));
    var psa1Heat = (psa1Nm3 * psa1NCV) / 1000000;
    var psa2Heat = (psa2Nm3 * psa2NCV) / 1000000;
    var napHeat = (nz(naphthaMassKgh) * REFORMER_DASH_NAPHTHA_NCV) / 1000000;
    var ngHeat = (ngFuelFlow * ngNCV) / 1000000;
    var totalHeat = psa1Heat + psa2Heat + napHeat + ngHeat;
    var avgCot = meanAvailable([pv.abCot, pv.cdCot]);
    var cotImbalance = isFiniteNumber(pv.abCot) && isFiniteNumber(pv.cdCot) ? Math.abs(pv.abCot - pv.cdCot) : 0;
    var preDeltaT = isFiniteNumber(pv.preInlet) && isFiniteNumber(pv.preOutlet) ? (pv.preOutlet - pv.preInlet) : 0;

    var napMassVal = nz(naphthaMassKgh);
    var cMol = napMassVal * 0.848 / 12.011;
    var h2Mol = napMassVal * 0.152 / 2.016;
    var o2Nap = (cMol + 0.5 * h2Mol) * 22.414;
    var co2Nap = cMol * 22.414;
    var h2oNap = h2Mol * 22.414;

    var fuelMassKgh = psa1Nm3 * gpPsa1.density
      + psa2Mass
      + napMassVal
      + ngFuelFlow * gpNg.density;
    var o2StoichNm3 = psa1Nm3 * gpPsa1.o2m
      + psa2Nm3 * gpPsa2.o2m
      + ngFuelFlow * gpNg.o2m
      + o2Nap;
    var stoichAirNm3 = o2StoichNm3 / 0.2095;
    var co2Tot = psa1Nm3 * gpPsa1.co2m + psa2Nm3 * gpPsa2.co2m + ngFuelFlow * gpNg.co2m + co2Nap;
    var h2oTot = psa1Nm3 * gpPsa1.h2om + psa2Nm3 * gpPsa2.h2om + ngFuelFlow * gpNg.h2om + h2oNap;
    var n2Fuel = psa1Nm3 * gpPsa1.n2m + psa2Nm3 * gpPsa2.n2m + ngFuelFlow * gpNg.n2m;

    /* Dynamic Combustion Air Flow (GJA.2041fi2301.pv) & Exact 7-Species Molar Dry/Wet Flue O2 Soft-Sensor */
    var airFlowLive = isFiniteNumber(pv.combAirFlow) && pv.combAirFlow > 5000;
    var o2Soft = NaN, o2WetSoft = NaN, o2SoftValid = false, o2SoftSkewed = false;
    var H=window.HGU, at=pv.__isHistorical ? pv.__at : Date.now();
    function stamp(k,id){
      if(pv.__isHistorical) return (pv.__times || {})[k];
      var map=reformerDashState.latestMap || window.tdPlantLatestByTag;
      var r=map && map.get && map.get("GJA.2041"+id+".pv");
      return r ? H.time(r.recorded_at || r.phd_timestamp || r.timestamp || r.synced_at) : NaN;
    }
    var basis={need:o2StoichNm3,offset:co2Tot+n2Fuel-o2StoichNm3};
    var marks=[stamp("combAirFlow","fi2301"),stamp("fuelNap","fi6301"),stamp("fuelNg","fic6311"),
      stamp("psa1","fic2904"),stamp("offgas","fic3009")];
    // 8-hourly history before 13 Dec: accept readings within 3 h of the shift.
    o2SoftSkewed=!H.timely(at,marks,pv.__isHistorical);
    var gasOK=["psa1","psa2","ng"].every(function(key){
      var g=reformerDashState.composition[key] || {};
      var sum=Object.keys(COMP_MW).reduce(function(a,k){return a+nz(g[k]);},0);
      return Math.abs(sum-100)<=0.05 && Object.keys(COMP_MW).every(function(k){return g[k]==null || (isFiniteNumber(g[k]) && g[k]>=0 && g[k]<=100);});
    });
    if(airFlowLive && stoichAirNm3 > 5000){
      var o2In = pv.combAirFlow * 0.2095;
      var n2In = pv.combAirFlow * 0.7905;
      var o2Rem = o2In - o2StoichNm3;
      var n2Tot = n2In + n2Fuel;
      var fgDry = co2Tot + n2Tot + o2Rem;
      var fgWet = fgDry + h2oTot;
      if(fgDry > 1000){
        var o2d=H.oxygen(pv.combAirFlow,basis);
        if(isFinite(o2d)){
          o2Soft = Math.round(o2d * 100) / 100;
          o2SoftValid = unitConfirmed && !o2SoftSkewed && gasOK && ngIsLive && o2d>=0 && o2d<=9 && [pv.psa1Flow,pv.psa2Flow,pv.naphthaFuel].every(isFiniteNumber);
        }
      }
      if(fgWet > 1000){
        var o2w = 100 * o2Rem / fgWet;
        if(isFinite(o2w)) o2WetSoft = Math.round(o2w * 100) / 100;
      }
    }
    /* Dynamic Excess O2 priority: live GJA.EXCESS_O2_LAB.pv -> valid Soft-Sensor (FI-2301) -> manual lab override -> AI-2401 */
    var o2LabLive = isFiniteNumber(pv.excessO2Lab) && pv.excessO2Lab > 0 && pv.excessO2Lab < 20;
    var o2Manual = !pv.__isHistorical && !o2LabLive && !o2SoftValid && REFORMER_DASH_MANUAL_O2 > 0 && REFORMER_DASH_MANUAL_O2 < 20;
    var o2 = o2LabLive ? pv.excessO2Lab : (o2SoftValid ? o2Soft : (o2Manual ? REFORMER_DASH_MANUAL_O2 : (isFiniteNumber(pv.excessO2) && pv.excessO2 >= 0 && pv.excessO2 < 20 ? pv.excessO2 : 0)));
    var excessAir = o2 / Math.max(1, 20.95 - o2);

    var airNm3h = airFlowLive ? pv.combAirFlow : (stoichAirNm3 > 0 ? stoichAirNm3 * (1 + excessAir) : REFORMER_DASH_COMB_AIR_NM3H);
    var airKgh = airNm3h * REFORMER_DASH_AIR_DENSITY;
    var fuelKgh = fuelMassKgh > 0 ? fuelMassKgh : (airKgh / (REFORMER_DASH_STOICH_AIR_KG * (1 + excessAir)));
    var flueGasKgh = airKgh + fuelKgh;

    /* Dynamic Air Inlet Temp (GJA.COMB_AIR_TEMP.pv, fallback 540 C) & Stack Temp (GJA.STACK_TEMP.pv, fallback 160 C) */
    var airTempLive = isFiniteNumber(pv.combAirTemp) && pv.combAirTemp > 20 && pv.combAirTemp < 800;
    var airTemp = airTempLive ? pv.combAirTemp : REFORMER_DASH_AIR_INLET_TEMP_DEFAULT;
    var stackTempLive = isFiniteNumber(pv.stackTemp) && pv.stackTemp > 50 && pv.stackTemp < 500;
    var stackTemp = stackTempLive ? pv.stackTemp : REFORMER_DASH_STACK_TEMP;
    var aphStatus = (stackTempLive && stackTemp < 140) ? "dewpoint" : ((stackTempLive && stackTemp > 180) ? "fouling" : "ok");

    /* Temperature-dependent mean specific heats (kcal/kg.degC, ref 25 C) */
    function cpAirMean(T){ return 0.239 + 0.000023 * Math.max(0, T - 25); }
    function cpFlueMean(T){ return 0.242 + 0.000040 * Math.max(0, T - 25); }
    var cpAir = cpAirMean(airTemp);
    var flueT = isFiniteNumber(pv.flueGas) && pv.flueGas > 25 ? pv.flueGas : null;
    var cpFlueExit = flueT !== null ? cpFlueMean(flueT) : 0.280;
    var cpFlueStack = cpFlueMean(stackTemp);

    var airPreheatHeat = (airKgh * cpAir * Math.max(0, airTemp - 25)) / 1000000;
    var boxInputHeat = totalHeat + airPreheatHeat;
    var casingLoss = totalHeat * REFORMER_DASH_CASING_LOSS_FRAC;
    var flueLoss = flueT === null ? 0 : (flueGasKgh * cpFlueExit * (flueT - 25)) / 1000000;
    if(boxInputHeat > 0) flueLoss = Math.min(flueLoss, boxInputHeat);
    var absorbed = Math.max(boxInputHeat - flueLoss - casingLoss, 0);
    var otherLoss = casingLoss;
    var stackLoss = (flueGasKgh * cpFlueStack * Math.max(0, stackTemp - 25)) / 1000000;
    var convRecovered = flueT === null ? 0 : Math.max(flueLoss - stackLoss - airPreheatHeat, 0);
    var convEff = flueLoss > 0 ? (Math.max(flueLoss - stackLoss, 0) / flueLoss) * 100 : 0;
    var overallEff = totalHeat > 0 ? clamp(((totalHeat - stackLoss - casingLoss) / totalHeat) * 100, 0, 99.5) : 0;
    var flueLossFactor = totalHeat > 0 ? flueLoss / totalHeat : 0;
    var slipLossFactor = 0, balanceLossFactor = 0;
    var totalLossFactor = flueLossFactor;
    var procSteam = isFiniteNumber(pv.procSteam) && pv.procSteam > 0 ? pv.procSteam : null;
    var feedForSc = isFiniteNumber(pv.feedFlowKgh) && pv.feedFlowKgh > 1000 ? pv.feedFlowKgh : (!pv.__isHistorical && typeof getCurrentReformerHguFeedFlowRaw === "function" ? getCurrentReformerHguFeedFlowRaw() : null);
    var activeFeedMode = sanitizeReformerDashHguMode(REFORMER_DASH_HGU_MODE);
    var cFrac = activeFeedMode === "ng" ? 0.75 : 0.848;
    var scRatio = (H.timely(at,[stamp("feed","fic2405"),stamp("procSteam","fic2402")],pv.__isHistorical) && procSteam !== null && isFiniteNumber(feedForSc) && feedForSc > 1000)
      ? (procSteam / 18.015) / ((feedForSc * cFrac) / 12.011)
      : null;
    return {
      psa1NCV: psa1NCV,
      psa2NCV: psa2NCV,
      ngNCV: ngNCV,
      naphthaMassTph: naphthaMassTph,
      naphthaMassKgh: naphthaMassKgh,
      ngFuelFlow: ngFuelFlow,
      ngIsLive: ngIsLive,
      airNm3h: airNm3h,
      airFlowLive: airFlowLive,
      airKgh: airKgh,
      airTemp: airTemp,
      airTempLive: airTempLive,
      airPreheatHeat: airPreheatHeat,
      stoichAirNm3: stoichAirNm3,
      cpFlueExit: cpFlueExit,
      cpFlueStack: cpFlueStack,
      stackTemp: stackTemp,
      stackTempLive: stackTempLive,
      stackLoss: stackLoss,
      casingLoss: casingLoss,
      convRecovered: convRecovered,
      convEff: convEff,
      overallEff: overallEff,
      excessAir: excessAir,
      o2Used: o2,
      o2Soft:o2Soft, airBasis:basis, gasOK:gasOK, composition:reformerDashState.composition,
      o2WetSoft: o2WetSoft,
      o2SoftValid: o2SoftValid,
      o2SoftSkewed: o2SoftSkewed,
      aphStatus: aphStatus,
      psa2Unit: psa2Unit, psa2UnitConfirmed:unitConfirmed,
      psa2Nm3: psa2Nm3, psa2Mass: psa2Mass,
      ngDensity: gpNg.density,
      naphthaNCV: REFORMER_DASH_NAPHTHA_NCV,
      o2Manual: o2Manual,
      o2LabLive: o2LabLive,
      fuelKgh: fuelKgh,
      flueGasKgh: flueGasKgh,
      flueT: flueT,
      psa1Heat: psa1Heat,
      psa2Heat: psa2Heat,
      napHeat: napHeat,
      ngHeat: ngHeat,
      totalHeat: totalHeat,
      boxInputHeat: boxInputHeat,
      absorbed: absorbed,
      flueLoss: flueLoss,
      otherLoss: otherLoss,
      flueLossFactor: flueLossFactor,
      slipLossFactor: slipLossFactor,
      balanceLossFactor: balanceLossFactor,
      totalLossFactor: totalLossFactor,
      efficiency: totalHeat > 0 ? (absorbed / totalHeat) * 100 : 0,
      avgCot: avgCot,
      cotImbalance: cotImbalance,
      preDeltaT: preDeltaT,
      procSteam: procSteam,
      scRatio: scRatio,
      psaH2Recovery: REFORMER_DASH_PSA_H2_RECOVERY
    };
  }

  function buildReformerFuelModel(metricsArg, source){
    var metrics = metricsArg || calcReformerMetrics(source);
    var pv = source || reformerDashState.data || makeEmptyData();
    return [
      {
        name:"PSA-1 Off Gas",
        flow: pv.psa1Flow,
        flowUnit:"Nm3/h",
        flowNote:"",
        ncv: metrics.psa1NCV,
        ncvUnit:"kcal/Nm3",
        duty: metrics.psa1Heat,
        color:"var(--refdash-cyan)",
        formula: isFiniteNumber(pv.psa1Flow) ? (formatValue(pv.psa1Flow, 1) + " x " + formatValue(metrics.psa1NCV, 0) + " / 1,000,000") : "—"
      },
      {
        name:"PSA-2 Off Gas",
        flow: pv.psa2Flow,
        flowUnit: "Nm³/h"+(metrics.psa2UnitConfirmed?"":" (verify)"),
        flowNote: metrics.psa2UnitConfirmed?"FIC-3009 · volume flow":"Check source unit",
        ncv: metrics.psa2NCV,
        ncvUnit:"kcal/Nm3",
        duty: metrics.psa2Heat,
        color:"var(--refdash-purple)",
        formula: isFiniteNumber(pv.psa2Flow) ? (formatValue(metrics.psa2Nm3, 1) + " x " + formatValue(metrics.psa2NCV, 0) + " / 1,000,000") : "—"
      },
      {
        name:"Naphtha",
        flow: pv.naphthaFuel,
        flowUnit:"kg/h",
        flowNote: isFiniteNumber(metrics.naphthaMassTph) ? ("= " + formatValue(metrics.naphthaMassTph, 2) + " t/h") : "",
        ncv: REFORMER_DASH_NAPHTHA_NCV,
        ncvUnit:"kcal/kg",
        duty: metrics.napHeat,
        color:"var(--refdash-accent-2)",
        formula: isFiniteNumber(pv.naphthaFuel)
          ? (formatValue(metrics.naphthaMassKgh, 1) + " x " + formatValue(REFORMER_DASH_NAPHTHA_NCV, 0) + " / 1,000,000")
          : "—"
      },
      {
        name: metrics.ngIsLive ? "Natural Gas (FIC-6311)" : "Natural Gas (estimated)",
        flow: metrics.ngFuelFlow,
        flowUnit:"Nm3/h",
        flowNote:"",
        ncv: metrics.ngNCV,
        ncvUnit:"kcal/Nm3",
        duty: metrics.ngHeat,
        color:"var(--refdash-green)",
        formula: isFiniteNumber(metrics.ngFuelFlow) ? (formatValue(metrics.ngFuelFlow, 1) + " x " + formatValue(metrics.ngNCV, 0) + " / 1,000,000") : "—"
      }
    ];
  }

  function buildRefdashStyleVars(vars){
    var parts = [];
    if(!vars || typeof vars !== "object") return "";
    for(var key in vars){
      if(!Object.prototype.hasOwnProperty.call(vars, key)) continue;
      if(!key) continue;
      if(vars[key] == null || vars[key] === "") continue;
      parts.push(key + ":" + vars[key]);
    }
    return parts.length ? (' style="' + parts.join(";") + ';"') : "";
  }

  function buildHeatDutyCalcRow(label, formula, result, color){
    return ''
      + '<div class="refdash-calc-row">'
      + '<div class="refdash-calc-row-head">'
      + '<div class="refdash-calc-row-copy">'
      + '<div class="refdash-calc-row-label">' + label + '</div>'
      + '<div class="refdash-calc-row-formula refdash-mono">' + formula + '</div>'
      + '</div>'
      + '<div class="refdash-calc-row-result refdash-mono"' + buildRefdashStyleVars({ "--refdash-tone": color || "var(--refdash-text)" }) + '>' + result + '</div>'
      + '</div>'
      + '</div>';
  }

  function buildHeatDutyCalcCard(title, color, rows, note){
    return ''
      + '<div class="refdash-calc-card"' + buildRefdashStyleVars({ "--refdash-tone": color }) + '>'
      + '<div class="refdash-calc-head">'
      + '<span class="refdash-calc-dot"></span>'
      + '<div class="refdash-calc-title">' + title + '</div>'
      + '</div>'
      + rows.join("")
      + (note ? ('<div class="refdash-calc-note">' + note + '</div>') : '')
      + '</div>';
  }

  function buildRefdashStatCard(label, value, unit, color){
    return ''
      + '<div class="refdash-stat-card"' + buildRefdashStyleVars({ "--refdash-tone": color }) + '>'
      + '<div class="refdash-stat-label">' + label + '</div>'
      + '<div class="refdash-mono refdash-stat-value">' + value + '</div>'
      + '<div class="refdash-stat-unit">' + unit + '</div>'
      + '</div>';
  }

  function renderHeatDutyAdminCalcSection(metricsArg, fuelsArg){
    var calcRoot = getReformerDashEl("refdash-admin-calc-section");
    if(!calcRoot) return;
    var showAdminCalc = typeof isAdminModeActive === "function" && isAdminModeActive();
    if(!showAdminCalc){
      calcRoot.style.display = "none";
      calcRoot.innerHTML = "";
      return;
    }
    var metrics = metricsArg || calcReformerMetrics();
    var pv = reformerDashState.data || makeEmptyData();
    var hguRaw = getCurrentReformerHguFeedFlowRaw();
    var hguMode = sanitizeReformerDashHguMode(REFORMER_DASH_HGU_MODE);
    var hguDivisor = getActiveReformerHguLoadDivisor();
    var hguUsesDivisor = isFiniteNumber(hguRaw) && Math.abs(hguRaw) > TD_HGU_LOAD_RAW_THRESHOLD && hguDivisor > 0;
    var totalOffGas = nz(pv.psa1Flow) + nz(pv.psa2Flow);
    var fuels = Array.isArray(fuelsArg) ? fuelsArg : buildReformerFuelModel(metrics, pv);
    calcRoot.style.display = "block";
    calcRoot.innerHTML = ''
      + '<div class="refdash-section-head">'
      + '<span class="refdash-section-bar refdash-accent"></span>'
      + '<div>'
      + '<h3 class="refdash-section-title">Admin Calculation Trace</h3>'
      + '<p class="refdash-section-sub">How heat duty, loss factors, absorbed heat, and estimated efficiency are being calculated from the current live values.</p>'
      + '</div>'
      + '</div>'
      + '<div class="refdash-info-bar refdash-inline-bar refdash-mono">This section is visible only in admin mode and shows the exact formulas currently used by the dashboard model.</div>'
      + '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;">'
      + [
        buildHeatDutyCalcCard("HGU Load Basis", "var(--refdash-accent)", [
          buildHeatDutyCalcRow("Active mode", "manual admin selector", getReformerDashHguModeLabel(hguMode), "var(--refdash-accent)"),
          buildHeatDutyCalcRow("Active divisor", hguMode === "ng" ? "saved NG divisor" : "saved naphtha divisor", formatValue(hguDivisor, 0), "var(--refdash-accent)"),
          buildHeatDutyCalcRow("Live FIC2405", "current feed-flow mixing-point tag", isFiniteNumber(hguRaw) ? (formatValue(hguRaw, 2) + " Nm3/h") : "—", "var(--refdash-cyan)"),
          buildHeatDutyCalcRow("Displayed HGU Load", hguUsesDivisor ? ("(" + formatValue(hguRaw, 2) + " / " + formatValue(hguDivisor, 0) + ") x 100") : "raw FIC2405 direct % when abs(FIC2405) <= 500", formatValue(pv.hguLoad, 2) + " %", "var(--refdash-green)")
        ], "FIC2405 values above 500 are converted using the active divisor. Values at or below 500 are treated as already being percentage load."),
        buildHeatDutyCalcCard("NCV Basis", "var(--refdash-accent)", [
          buildHeatDutyCalcRow("PSA-1 NCV", "sum(component % / 100 x NCV reference)", formatValue(metrics.psa1NCV, 0) + " kcal/Nm3", "var(--refdash-cyan)"),
          buildHeatDutyCalcRow("PSA-2 NCV", "sum(component % / 100 x NCV reference)", formatValue(metrics.psa2NCV, 0) + " kcal/Nm3", "var(--refdash-purple)"),
          buildHeatDutyCalcRow("Natural Gas NCV", "sum(component % / 100 x NCV reference)", formatValue(metrics.ngNCV, 0) + " kcal/Nm3", "var(--refdash-green)"),
          buildHeatDutyCalcRow("Naphtha NCV", "saved fuel-basis value", formatValue(REFORMER_DASH_NAPHTHA_NCV, 0) + " kcal/kg", "var(--refdash-accent-2)")
        ], "PSA and NG NCVs come from the editable gas composition, while naphtha uses the saved liquid-fuel NCV basis."),
        buildHeatDutyCalcCard("Naphtha Conversion", "var(--refdash-accent-2)", [
          buildHeatDutyCalcRow("Live FI-6301 flow", "plant tag value - 500 offset", formatValue(pv.naphthaFuel, 1) + " kg/h", "var(--refdash-accent-2)"),
          buildHeatDutyCalcRow("Heat basis flow", "max(0, FI-6301 - 500)", formatValue(metrics.naphthaMassKgh, 0) + " kg/h", "var(--refdash-accent-2)")
        ], "FI-6301 reads in kg/h and is 500 high, so the site uses FI-6301 - 500 as actual naphtha flow."),
        buildHeatDutyCalcCard(metrics.ngIsLive ? "NG Flow (FIC-6311)" : "Estimated NG Flow", "var(--refdash-green)", [
          buildHeatDutyCalcRow("Total off gas", "PSA-1 flow + PSA-2 flow", formatValue(totalOffGas, 1) + " Nm3/h", "var(--refdash-cyan)"),
          buildHeatDutyCalcRow("NG fuel flow", metrics.ngIsLive ? "live FIC-6311 tag" : "max(0, 2400 - (totalOffGas x 0.018) - (naphthaMassTph x 0.12))", formatValue(metrics.ngFuelFlow, 1) + " Nm3/h", "var(--refdash-green)")
        ], (metrics.ngIsLive ? "NG flow comes live from FIC-6311 (Nm3/h)." : "FIC-6311 has no value, so NG flow is estimated by the model.")),
        buildHeatDutyCalcCard("Fuel Heat Duty", "var(--refdash-accent-2)", fuels.map(function(item){
          return buildHeatDutyCalcRow(item.name, item.formula, formatValue(item.duty, 3) + " Gcal/h", item.color);
        }), "Gas duties use Nm3/h x kcal/Nm3. Naphtha duty uses (FI-6301 - 500) kg/h x kcal/kg."),
        buildHeatDutyCalcCard("Flue Gas, APH & Stack Loss", "var(--refdash-red)", [
          buildHeatDutyCalcRow("Combustion air (FI-2301)", (metrics.airFlowLive ? "live FI-2301 (" + formatValue(metrics.airNm3h, 0) + " Nm3/h)" : "stoich fallback") + " x 1.293 kg/Nm3", formatValue(metrics.airKgh, 0) + " kg/h", "var(--refdash-cyan)"),
          buildHeatDutyCalcRow("Air inlet temp (TIC-2308)", metrics.airTempLive ? "live APH outlet to 2041-F-101" : "default 540 C APH", formatValue(metrics.airTemp, 1) + " degC (+" + formatValue(metrics.airPreheatHeat, 2) + " Gcal/h)", "var(--refdash-accent)"),
          buildHeatDutyCalcRow("Excess air & O2", "O2 = " + formatValue(metrics.o2Used, 2) + (metrics.o2LabLive ? " % (Lab tag)" : metrics.o2SoftValid ? " % (Soft-Sensor FI-2301)" : metrics.o2Manual ? " % (manual lab)" : " % (AI-2401)"), formatValue(metrics.excessAir * 100, 1) + " %", "var(--refdash-cyan)"),
          buildHeatDutyCalcRow("Stack temp (TI-2302)", metrics.stackTempLive ? "live chimney exit temp" : "default 160 C stack", formatValue(metrics.stackTemp, 1) + " degC (loss " + formatValue(metrics.stackLoss, 2) + " Gcal/h)", "var(--refdash-red)"),
          buildHeatDutyCalcRow("Process steam & S/C (FIC-2402)", metrics.procSteam ? (formatValue(metrics.procSteam, 0) + " kg/h steam") : "no live FIC-2402", metrics.scRatio ? (formatValue(metrics.scRatio, 2) + " mol/mol") : "—", "var(--refdash-green)"),
          buildHeatDutyCalcRow("Flue gas exit (TI-2408)", "flue gas x Cp x (TI-2408 - 25) / 1e6", formatValue(metrics.flueLoss, 3) + " Gcal/h", "var(--refdash-red)")
        ], "Uses live FI-2301 combustion air, TIC-2308 APH air temp, TI-2302 stack temp, and FIC-2402 process steam."),
        buildHeatDutyCalcCard("Heat Balance", "var(--refdash-blue)", [
          buildHeatDutyCalcRow("Total heat input", "PSA-1 + PSA-2 + naphtha + natural gas duties", formatValue(metrics.totalHeat, 3) + " Gcal/h", "var(--refdash-accent-2)"),
          buildHeatDutyCalcRow("Flue gas loss", "from flue gas card", formatValue(metrics.flueLoss, 3) + " Gcal/h", "var(--refdash-red)"),
          buildHeatDutyCalcRow("Heat absorbed (radiant)", "totalHeat - flue gas loss", formatValue(metrics.absorbed, 3) + " Gcal/h", "var(--refdash-green)"),
          buildHeatDutyCalcRow("Convection heat recovered", "flue gas x 0.3059 x (TI-2408 - " + REFORMER_DASH_STACK_TEMP + " stack)", formatValue(metrics.convRecovered, 3) + " Gcal/h", "var(--refdash-cyan)"),
          buildHeatDutyCalcRow("Convection efficiency", "recovered / radiant flue loss", formatValue(metrics.convEff, 1) + " %", "var(--refdash-cyan)"),
          buildHeatDutyCalcRow("Stack loss", "flue gas x 0.3059 x (" + REFORMER_DASH_STACK_TEMP + " - 25)", formatValue(metrics.stackLoss, 3) + " Gcal/h", "var(--refdash-red)"),
          buildHeatDutyCalcRow("Overall furnace efficiency", "(radiant absorbed + convection recovered) / totalHeat", formatValue(metrics.overallEff, 1) + " %", "var(--refdash-green)")
        ], "Radiant absorbed = fuel heat - flue loss at reformer exit. Convection recovers flue heat down to the " + REFORMER_DASH_STACK_TEMP + " degC stack."),
        buildHeatDutyCalcCard("Efficiency Result", "var(--refdash-green)", [
          buildHeatDutyCalcRow("Average COT", "mean(AB COT, CD COT)", formatValue(metrics.avgCot, 1) + " degC", "var(--refdash-accent)"),
          buildHeatDutyCalcRow("COT delta", "abs(AB COT - CD COT)", formatValue(metrics.cotImbalance, 1) + " degC", "var(--refdash-accent-2)"),
          buildHeatDutyCalcRow("Pre-reformer delta T", "preOutlet - preInlet", formatValue(metrics.preDeltaT, 1) + " degC", "var(--refdash-cyan)"),
          buildHeatDutyCalcRow("Radiant efficiency", "(absorbed / totalHeat) x 100", formatValue(metrics.efficiency, 2) + " %", "var(--refdash-green)")
        ], "Radiant-section efficiency at reformer exit. Convection-section heat recovery is not included.")
      ].join("")
      + '</div>';
  }

  function getStatusClass(value, min, max){
    if(!isFiniteNumber(value)) return "";
    if(value < min || value > max) return "alarm";
    var band = Math.max((max - min) * 0.08, 0.5);
    if(value <= (min + band) || value >= (max - band)) return "warning";
    return "normal";
  }

  function getStatusDot(className){
    if(!className) return '<span class="refdash-status-dot" style="background:rgba(148,163,184,0.45);box-shadow:none;"></span>';
    return '<span class="refdash-status-dot refdash-status-' + className + '"></span>';
  }

  function kpiCardHtml(label, value, unit, color, opts){
    var options = opts || {};
    var status = options.status ? getStatusDot(options.status) : "";
    var subtitle = options.subtitle ? ('<div class="refdash-kpi-subtitle">' + options.subtitle + '</div>') : "";
    var display = isFiniteNumber(value)
      ? (formatValue(value, options.decimals == null ? 2 : options.decimals) + '<span class="refdash-kpi-unit">' + (unit || "") + '</span>')
      : '<span class="refdash-kpi-empty">—</span>';
    return ''
      + '<div class="refdash-panel refdash-panel-toned"' + buildRefdashStyleVars({ "--refdash-tone": color, padding: "16px 18px" }) + '>'
      + '<div class="refdash-kpi-top">'
      + '<div class="refdash-kpi-title">' + label + '</div>'
      + status
      + '</div>'
      + '<div class="refdash-mono refdash-kpi-value">' + display + '</div>'
      + subtitle
      + '</div>';
  }

  function gaugeHtml(value, max, label, unit, color, warn, alarm){
    var percent = isFiniteNumber(value) && max > 0 ? clamp((value / max) * 100, 0, 100) : 0;
    var tone = color;
    if(isFiniteNumber(value)){
      if(isFiniteNumber(alarm) && value >= alarm) tone = "var(--refdash-red)";
      else if(isFiniteNumber(warn) && value >= warn) tone = "var(--refdash-accent-2)";
    }else{
      tone = "var(--refdash-muted)";
    }
    var valueLabel = isFiniteNumber(value) ? formatValue(value, 1) : "—";
    return ''
      + '<div class="refdash-gauge-card"' + buildRefdashStyleVars({ "--refdash-tone": tone }) + '>'
      + '<svg viewBox="0 0 120 65" width="112" height="62" aria-hidden="true">'
      + '<path d="M 10 60 A 50 50 0 0 1 110 60" fill="none" stroke="rgba(148,163,184,0.18)" stroke-width="8" stroke-linecap="round"></path>'
      + '<path d="M 10 60 A 50 50 0 0 1 110 60" fill="none" stroke="' + tone + '" stroke-width="8" stroke-linecap="round" stroke-dasharray="' + (percent * 1.57) + ' 157" style="filter:drop-shadow(0 0 6px ' + tone + ');transition:all 0.6s ease;"></path>'
      + '</svg>'
      + '<div class="refdash-mono refdash-gauge-value">' + valueLabel + '</div>'
      + '<div class="refdash-gauge-label">' + label + '</div>'
      + '<div class="refdash-gauge-unit">' + unit + '</div>'
      + '</div>';
  }

  function setRefreshButtonState(loading){
    var btn = document.querySelector("#tab-reformerdash .refdash-refresh-btn");
    if(btn){
      btn.disabled = !!loading;
      btn.textContent = loading ? "Refreshing..." : "Refresh Data";
    }
    var topBtn = document.getElementById("refreshDataBtn");
    if(!topBtn) return;
    var active = document.querySelector(".tab-panel.tab-active");
    var activeTab = active && active.id ? active.id.replace("tab-", "") : "";
    if(loading){
      if(activeTab !== "reformerdash") return;
      topBtn.disabled = true;
      topBtn.style.opacity = "0.75";
      topBtn.style.pointerEvents = "none";
      topBtn.setAttribute("data-refresh-busy", "1");
      topBtn.textContent = "⏳ Refreshing Reformer...";
      return;
    }
    topBtn.disabled = false;
    topBtn.style.opacity = "1";
    topBtn.style.pointerEvents = "auto";
    topBtn.removeAttribute("data-refresh-busy");
    updateGlobalRefreshButtonLabel(activeTab || "reformerdash");
  }

  function renderReformerStatus(){
    var liveDot = getReformerDashEl("refdash-live-dot");
    var liveLabel = getReformerDashEl("refdash-live-label");
    var fetchEl = getReformerDashEl("refdash-last-fetch");
    var phdEl = getReformerDashEl("refdash-phd-time");
    var pushEl = getReformerDashEl("refdash-excel-push");
    var historyEl = getReformerDashEl("refdash-history-count");
    if(fetchEl) fetchEl.textContent = formatDashMoment(reformerDashState.lastFetchAt);
    if(phdEl) phdEl.textContent = formatDashMoment(reformerDashState.lastPhdAt);
    if(pushEl) pushEl.textContent = formatDashMoment(reformerDashState.lastPushAt);
    if(historyEl){
      historyEl.textContent = reformerDashState.historySynthetic
        ? (String((reformerDashState.historyPoints || []).length) + " demo")
        : reformerDashState.historySessionOnly
          ? (String((reformerDashState.historyPoints || []).length) + " session")
        : String((reformerDashState.historyRows || []).length);
    }
    var sourceLabel = typeof getTdPlantSourceLabel === "function" ? getTdPlantSourceLabel() : "Live";
    var stale = false;
    if(reformerDashState.lastPushAt){
      var minutes = Math.round((Date.now() - reformerDashState.lastPushAt.getTime()) / 60000);
      stale = minutes > 10;
    }
    if(liveDot){
      liveDot.classList.toggle("is-stale", !!(reformerDashState.errorMessage || stale));
    }
    if(liveLabel){
      if(reformerDashState.errorMessage){
        liveLabel.textContent = sourceLabel + " source error";
      }else if(!reformerDashState.latestMap || !reformerDashState.latestMap.size){
        liveLabel.textContent = "Waiting for " + sourceLabel.toLowerCase() + " plant data";
      }else if(stale){
        liveLabel.textContent = sourceLabel + " stale · last push " + getDashAgoLabel(reformerDashState.lastPushAt);
      }else{
        liveLabel.textContent = sourceLabel + " · " + reformerDashState.mappedCount + " mapped tags"
          + (reformerDashState.historySynthetic ? " · synthetic trend preview" : "")
          + (reformerDashState.historySessionOnly ? " · session trend preview" : "");
      }
    }
    if(fetchEl && reformerDashState.lastFetchAt) fetchEl.title = "Dashboard fetched at " + formatDashDateTime(reformerDashState.lastFetchAt);
    if(phdEl && reformerDashState.lastPhdAt) phdEl.title = "Latest PHD data at " + formatDashDateTime(reformerDashState.lastPhdAt);
    if(pushEl && reformerDashState.lastPushAt) pushEl.title = "Latest Excel push at " + formatDashDateTime(reformerDashState.lastPushAt);
  }

  function renderOverviewPane(){
    var metrics = calcReformerMetrics();
    var avgCotStatus = getStatusClass(metrics.avgCot, 820, 850);
    var effStatus = metrics.efficiency < 50 ? "alarm" : metrics.efficiency < 55 ? "warning" : "normal";
    var o2Status = getStatusClass(metrics.o2Manual ? metrics.o2Used : reformerDashState.data.excessO2, 3, 5);
    var slipStatus = getStatusClass(reformerDashState.data.methaneSlip, 0, 4);
    var overviewRoot = getReformerDashEl("refdash-kpi-overview");
    if(overviewRoot){
      overviewRoot.innerHTML = [
        kpiCardHtml("Radiant Efficiency", metrics.efficiency, "%", "var(--refdash-green)", { status: effStatus, subtitle: "Fuel heat minus flue gas loss at reformer exit", decimals: 2 }),
        kpiCardHtml("Average COT", metrics.avgCot, "degC", "var(--refdash-accent-2)", { status: avgCotStatus, subtitle: "AB/CD delta " + formatValue(metrics.cotImbalance, 1) + " degC", decimals: 1 }),
        kpiCardHtml("Overall Efficiency", metrics.overallEff, "%", "var(--refdash-green)", { subtitle: "Radiant + convection, stack " + REFORMER_DASH_STACK_TEMP + " degC", decimals: 2 }),
        kpiCardHtml("Convection Heat", metrics.convRecovered, "Gcal/h", "var(--refdash-cyan)", { subtitle: formatValue(metrics.convEff, 1) + "% of flue heat recovered", decimals: 3 }),
        kpiCardHtml("Excess O2", metrics.o2Manual ? metrics.o2Used : reformerDashState.data.excessO2, "%Vol", "var(--refdash-cyan)", { status: o2Status, subtitle: metrics.o2Manual ? ("Manual lab value (AI-2401 reads " + formatValue(reformerDashState.data.excessO2, 2) + ")") : "Target band 3-5 %Vol", decimals: 2 }),
        kpiCardHtml("Methane Slip", reformerDashState.data.methaneSlip, "%Vol", "var(--refdash-purple)", { status: slipStatus, subtitle: "Lower slip improves firing efficiency", decimals: 2 }),
        kpiCardHtml("Total Heat Input", metrics.totalHeat, "Gcal/h", "var(--refdash-blue)", { subtitle: "Combined off gas, naphtha, and NG", decimals: 3 }),
        kpiCardHtml("HGU Load", reformerDashState.data.hguLoad, "%", "var(--refdash-accent)", { subtitle: "Current live process load", decimals: 2 })
      ].join("");
    }
    var gauges = getReformerDashEl("refdash-gauges");
    if(gauges){
      gauges.innerHTML = [
        gaugeHtml(metrics.efficiency, 100, "Efficiency", "%", "var(--refdash-green)", 55, 65),
        gaugeHtml(reformerDashState.data.methaneSlip, 8, "CH4 Slip", "%Vol", "var(--refdash-purple)", 3.5, 5),
        gaugeHtml(metrics.o2Manual ? metrics.o2Used : reformerDashState.data.excessO2, 10, "Excess O2", "%Vol", "var(--refdash-cyan)", 5, 7),
        gaugeHtml(metrics.cotImbalance, 30, "COT Delta", "degC", "var(--refdash-accent-2)", 15, 25)
      ].join("");
    }

    var processTable = getReformerDashEl("refdash-process-table");
    if(processTable){
      var html = '<thead><tr><th>Parameter</th><th class="refdash-right">Value</th><th class="refdash-center">Unit</th><th class="refdash-center">Status</th><th class="refdash-right">Min</th><th class="refdash-right">Max</th></tr></thead><tbody>';
      REFORMER_DASH_PROCESS_ROWS.forEach(function(item){
        var val = reformerDashState.data[item.key];
        var statusClass = getStatusClass(val, item.min, item.max);
        var statusText = !isFiniteNumber(val) ? "—" : (val > item.max ? "HIGH" : (val < item.min ? "LOW" : "OK"));
        html += ''
          + '<tr>'
          + '<td class="refdash-text">' + item.label + '</td>'
          + '<td class="refdash-right refdash-text refdash-strong">' + (isFiniteNumber(val) ? formatValue(val, 2) : "—") + '</td>'
          + '<td class="refdash-center refdash-dim refdash-sm">' + item.unit + '</td>'
          + '<td class="refdash-center" style="white-space:nowrap;">' + getStatusDot(statusClass) + ' <span class="refdash-sm refdash-mono" style="margin-left:4px;">' + statusText + '</span></td>'
          + '<td class="refdash-right refdash-muted refdash-sm">' + item.min + '</td>'
          + '<td class="refdash-right refdash-muted refdash-sm">' + item.max + '</td>'
          + '</tr>';
      });
      html += '</tbody>';
      processTable.innerHTML = html;
    }

    var tips = [
      { label:"PSA-1 Off Gas", value: reformerDashState.data.psa1Tip, min:0.05, max:0.30, color:"var(--refdash-cyan)" },
      { label:"Natural Gas / Naphtha", value: reformerDashState.data.ngTip, min:0.20, max:0.50, color:"var(--refdash-green)" }
    ];
    var tipsRoot = getReformerDashEl("refdash-tip-pressures");
    if(tipsRoot){
      tipsRoot.innerHTML = tips.map(function(item){
        var pct = isFiniteNumber(item.value) ? clamp(((item.value - item.min) / Math.max(item.max - item.min, 0.0001)) * 100, 0, 100) : 0;
        return ''
          + '<div class="refdash-meter-row">'
          + '<div class="refdash-meter-head">'
          + '<span class="refdash-meter-label">' + item.label + '</span>'
          + '<span class="refdash-mono refdash-meter-value"' + buildRefdashStyleVars({ "--refdash-tone": item.color }) + '>' + (isFiniteNumber(item.value) ? (formatValue(item.value, 2) + ' kg/cm²') : '—') + '</span>'
          + '</div>'
          + '<div class="refdash-meter-track">'
          + '<div class="refdash-meter-fill"' + buildRefdashStyleVars({ "--refdash-tone": item.color, "--refdash-fill": pct + "%" }) + '></div>'
          + '</div>'
          + '<div class="refdash-meter-meta">'
          + '<span>' + item.min + '</span>'
          + '<span>' + item.max + '</span>'
          + '</div>'
          + '</div>';
      }).join("");
    }

    var preRefBox = getReformerDashEl("refdash-prereformer-box");
    if(preRefBox){
      preRefBox.innerHTML = ''
        + '<div class="refdash-xs refdash-strong refdash-muted" style="letter-spacing:1px;text-transform:uppercase;margin-bottom:8px;">Pre-reformer</div>'
        + '<div class="refdash-meter-head" style="margin-bottom:4px;">'
        + '<span class="refdash-meter-label">Inlet → Outlet</span>'
        + '<span class="refdash-mono refdash-meter-value"' + buildRefdashStyleVars({ "--refdash-tone": "var(--refdash-accent-2)" }) + '>'
        + (isFiniteNumber(reformerDashState.data.preInlet) ? formatValue(reformerDashState.data.preInlet, 1) : "—")
        + ' → '
        + (isFiniteNumber(reformerDashState.data.preOutlet) ? formatValue(reformerDashState.data.preOutlet, 1) : "—")
        + ' degC'
        + '</span>'
        + '</div>'
        + '<div class="refdash-mono refdash-strong" style="font-size:12px;color:var(--refdash-green);">'
        + (isFiniteNumber(metrics.preDeltaT) ? ("Delta T = " + formatValue(metrics.preDeltaT, 1) + " degC") : "Delta T = —")
        + '</div>'
        + '<div class="refdash-comp-note" style="margin-top:8px;">Bed minimum · Current survey or latest saved TST</div>';
    }

    renderTempProfileChart();
    renderFuelMixChart(metrics);
  }

  function renderHeatDutyPane(){
    var metrics = calcReformerMetrics();
    var heatRoot = getReformerDashEl("refdash-kpi-heatduty");
    if(heatRoot){
      heatRoot.innerHTML = [
        kpiCardHtml("Total Heat Input", metrics.totalHeat, "Gcal/h", "var(--refdash-accent-2)", { decimals: 3 }),
        kpiCardHtml("Heat Absorbed", metrics.absorbed, "Gcal/h", "var(--refdash-green)", { subtitle: formatValue(metrics.efficiency, 1) + "% of total input", decimals: 3 }),
        kpiCardHtml("Flue Gas Loss", metrics.flueLoss, "Gcal/h", "var(--refdash-red)", { subtitle: "Radiant flue loss at reformer exit", decimals: 3 }),
        kpiCardHtml("Flue Gas Flow", metrics.flueGasKgh / 1000, "t/h", "var(--refdash-purple)", { subtitle: "Reformer exit, from 133 kNm3/h air", decimals: 1 }),
        kpiCardHtml("Convection Heat", metrics.convRecovered, "Gcal/h", "var(--refdash-cyan)", { subtitle: formatValue(metrics.convEff, 1) + "% convection efficiency", decimals: 3 }),
        kpiCardHtml("Stack Loss", metrics.stackLoss, "Gcal/h", "var(--refdash-red)", { subtitle: "Flue gas out at " + REFORMER_DASH_STACK_TEMP + " degC", decimals: 3 }),
        kpiCardHtml("Overall Efficiency", metrics.overallEff, "%", "var(--refdash-green)", { subtitle: "(radiant + convection) / fuel heat", decimals: 2 })
      ].join("");
    }
    var fuels = buildReformerFuelModel(metrics);
    var table = getReformerDashEl("refdash-heat-duty-table");
    if(table){
      var html = '<thead><tr><th>Fuel</th><th class="refdash-right">Flow</th><th class="refdash-right">NCV</th><th class="refdash-right">Heat Duty</th><th class="refdash-right">Share</th></tr></thead><tbody>';
      fuels.forEach(function(item){
        var share = metrics.totalHeat > 0 ? (item.duty / metrics.totalHeat) * 100 : 0;
        var flowHtml = (isFiniteNumber(item.flow) ? formatValue(item.flow, 1) : "—") + (isFiniteNumber(item.flow) ? (' <span class="refdash-xs refdash-muted">' + item.flowUnit + '</span>') : "");
        if(item.flowNote){
          flowHtml += '<span class="refdash-table-note">' + item.flowNote + '</span>';
        }
        html += ''
          + '<tr>'
          + '<td class="refdash-text refdash-strong">'
          + '<span class="refdash-fuel-chip"' + buildRefdashStyleVars({ "--refdash-tone": item.color }) + '></span>'
          + item.name
          + '</td>'
          + '<td class="refdash-right refdash-text">' + flowHtml + '</td>'
          + '<td class="refdash-right refdash-dim">' + formatValue(item.ncv, 0) + ' <span class="refdash-xs refdash-muted">' + item.ncvUnit + '</span></td>'
          + '<td class="refdash-right refdash-text refdash-strong">' + formatValue(item.duty, 3) + ' <span class="refdash-xs refdash-muted">Gcal/h</span></td>'
          + '<td class="refdash-right refdash-table-share"' + buildRefdashStyleVars({ "--refdash-tone": item.color }) + '>' + formatValue(share, 1) + '%</td>'
          + '</tr>';
      });
      html += '<tr class="refdash-table-total">'
        + '<td class="refdash-strong" style="color:var(--refdash-accent-2);">TOTAL</td>'
        + '<td colspan="2"></td>'
        + '<td class="refdash-right refdash-strong" style="color:var(--refdash-accent-2);">' + formatValue(metrics.totalHeat, 3) + ' Gcal/h</td>'
        + '<td class="refdash-right refdash-strong" style="color:var(--refdash-accent-2);">100%</td>'
        + '</tr></tbody>';
      table.innerHTML = html;
    }
    var effHero = getReformerDashEl("refdash-eff-hero");
    if(effHero){
      effHero.innerHTML = ''
        + '<div class="refdash-eff-copy">'
        + '<div class="refdash-eff-kicker">Radiant Efficiency · Overall ' + formatValue(metrics.overallEff, 1) + '%</div>'
        + '<div class="refdash-mono refdash-eff-value">' + formatValue(metrics.efficiency, 2) + '<span class="refdash-eff-symbol">%</span></div>'
        + '<div class="refdash-eff-note">Radiant excludes exit flue heat. Overall includes convection recovery.</div>'
        + '</div>'
        + '<div class="refdash-eff-stats">'
        + buildRefdashStatCard("Fired Duty", formatValue(metrics.totalHeat, 2), "Gcal/h", "var(--refdash-accent-2)")
        + buildRefdashStatCard("Absorbed", formatValue(metrics.absorbed, 2), "Gcal/h", "var(--refdash-green)")
        + buildRefdashStatCard("Radiant Flue Loss", formatValue(metrics.flueLoss, 2), "Gcal/h", "var(--refdash-red)")
        + buildRefdashStatCard("Convection Heat", formatValue(metrics.convRecovered, 2), "Gcal/h", "var(--refdash-cyan)")
        + buildRefdashStatCard("Stack Loss", formatValue(metrics.stackLoss, 2), "Gcal/h", "var(--refdash-red)")
        + '</div>';
    }
    renderHeatDutyAdminCalcSection(metrics, fuels);
    renderHeatBalanceChart(metrics);
  }

  function renderCompositionPane(){
    var metrics = calcReformerMetrics();
    var showAdminTools = typeof isAdminModeActive === "function" && isAdminModeActive();
    var hguRaw = getCurrentReformerHguFeedFlowRaw();
    var activeHguMode = sanitizeReformerDashHguMode(REFORMER_DASH_HGU_MODE);
    var activeHguDivisor = getActiveReformerHguLoadDivisor();
    var groups = [
      { key:"psa1", title:"PSA-1 Off Gas (%Vol)", color:"var(--refdash-cyan)" },
      { key:"psa2", title:"PSA-2 Off Gas (%Vol)", color:"var(--refdash-purple)" },
      { key:"ng", title:"Natural Gas (%Vol)", color:"var(--refdash-green)" }
    ];
    var panelRoot = getReformerDashEl("refdash-comp-panels");
    if(panelRoot){
      function buildStaticCompCell(label, value, note){
        return ''
          + '<div class="refdash-comp-field">'
          + '<div class="refdash-comp-label refdash-mono">' + label + '</div>'
          + '<div class="refdash-comp-input refdash-comp-static refdash-mono">' + value + '</div>'
          + (note ? ('<div class="refdash-comp-note">' + note + '</div>') : '')
          + '</div>';
      }
      function buildEditableCompCell(label, value, step, handler, note){
        return ''
          + '<div class="refdash-comp-field">'
          + '<div class="refdash-comp-label refdash-mono">' + label + '</div>'
          + '<input class="refdash-comp-input refdash-mono" type="number" step="' + step + '" value="' + value + '" onchange="' + handler + '">'
          + (note ? ('<div class="refdash-comp-note">' + note + '</div>') : '')
          + '</div>';
      }
      function buildSelectCompCell(label, value, handler, options, note){
        var items = Array.isArray(options) ? options : [];
        return ''
          + '<div class="refdash-comp-field">'
          + '<div class="refdash-comp-label refdash-mono">' + label + '</div>'
          + '<select class="refdash-comp-input refdash-mono" onchange="' + handler + '">'
          + items.map(function(item){
            var selected = String(item.value) === String(value) ? ' selected' : '';
            return '<option value="' + item.value + '"' + selected + '>' + item.label + '</option>';
          }).join("")
          + '</select>'
          + (note ? ('<div class="refdash-comp-note">' + note + '</div>') : '')
          + '</div>';
      }
      panelRoot.innerHTML = groups.map(function(group){
        var mix = reformerDashState.composition[group.key];
        var total = Object.keys(mix).reduce(function(sum, item){ return sum + nz(mix[item]); }, 0);
        var inputs = Object.keys(mix).map(function(item){
          return ''
            + '<div class="refdash-comp-field">'
            + '<div class="refdash-comp-label refdash-mono">' + item + '</div>'
            + '<input class="refdash-comp-input refdash-mono" type="number" step="any" min="0" max="100" value="' + String(mix[item]) + '" '
            + 'onchange="updateReformerDashComposition(\'' + group.key + '\', \'' + item + '\', this.value)">'
            + '</div>';
        }).join("");
        return ''
          + '<div class="refdash-comp-panel refdash-comp-panel-toned"' + buildRefdashStyleVars({ "--refdash-tone": group.color }) + '>'
          + '<div class="refdash-comp-title refdash-mono">' + group.title + '</div>'
          + '<div class="refdash-comp-grid">' + inputs + '</div>'
          + '<div class="refdash-comp-summary refdash-mono' + (Math.abs(total - 100) > 0.05 ? ' is-alert' : '') + '">Σ = ' + formatValue(total, 3) + '% | NCV = ' + formatValue(calcMixNCV(mix), 0) + ' kcal/Nm3' + (Math.abs(total-100)>0.05?' · Check lab total before use':'') + '</div>'
          + '</div>';
      }).join("")
        + ''
        + '<div class="refdash-comp-panel refdash-comp-panel-toned"' + buildRefdashStyleVars({ "--refdash-tone": "var(--refdash-accent-2)" }) + '>'
        + '<div class="refdash-comp-title refdash-mono">Naphtha Fuel Basis (FI-6301)</div>'
        + '<div class="refdash-comp-grid">'
        + buildStaticCompCell("Live Flow", isFiniteNumber(reformerDashState.data.naphthaFuel) ? (formatValue(reformerDashState.data.naphthaFuel, 1) + " kg/h") : "—", "FI-6301 - 500 offset")
        + buildStaticCompCell("Mass Flow", isFiniteNumber(metrics.naphthaMassTph) ? (formatValue(metrics.naphthaMassTph, 2) + " t/h") : "—", isFiniteNumber(metrics.naphthaMassKgh) ? (formatValue(metrics.naphthaMassKgh, 0) + " kg/h heat basis") : "")
        + buildEditableCompCell("NCV Basis", formatValue(REFORMER_DASH_NAPHTHA_NCV, 0, "10500"), "10", "updateReformerDashNaphthaBasis('ncv', this.value)", "kcal/kg")
        + buildEditableCompCell("Manual O2 (lab, 0 = use AI-2401)", formatValue(REFORMER_DASH_MANUAL_O2, 1, "0"), "0.1", "updateReformerDashNaphthaBasis('manualO2', this.value)", "%")
        + '</div>'
        + '<div class="refdash-comp-summary refdash-mono">Heat duty = (FI-6301 - 500) kg/h x ' + formatValue(REFORMER_DASH_NAPHTHA_NCV, 0) + ' / 1,000,000</div>'
        + '</div>'
        + (showAdminTools ? (
          '<div class="refdash-comp-panel refdash-comp-panel-toned" data-admin-only="true"' + buildRefdashStyleVars({ "--refdash-tone": "var(--refdash-accent)" }) + '>'
          + '<div class="refdash-comp-title refdash-mono">HGU Load Basis (FIC2405)</div>'
          + '<div class="refdash-comp-grid">'
          + buildSelectCompCell("Active Mode", activeHguMode, "updateReformerDashHguBasisMode(this.value)", [
              { value:"naphtha", label:"Naphtha Mode" },
              { value:"ng", label:"NG Mode" }
            ], "Selected mode decides which divisor is applied.")
          + buildEditableCompCell("Naphtha Divisor", formatValue(REFORMER_DASH_HGU_DIVISORS.naphtha, 0, String(REFORMER_DASH_HGU_DEFAULT_DIVISOR)), "1", "updateReformerDashHguBasisDivisor('naphtha', this.value)", "Used when Naphtha mode is active")
          + buildEditableCompCell("NG Divisor", formatValue(REFORMER_DASH_HGU_DIVISORS.ng, 0, String(REFORMER_DASH_HGU_DEFAULT_DIVISOR)), "1", "updateReformerDashHguBasisDivisor('ng', this.value)", "Used when NG mode is active")
          + buildStaticCompCell("Live FIC2405", isFiniteNumber(hguRaw) ? (formatValue(hguRaw, 2) + " Nm3/h") : "—", Math.abs(nz(hguRaw)) > TD_HGU_LOAD_RAW_THRESHOLD ? ("Current HGU Load = " + formatValue(reformerDashState.data.hguLoad, 2) + "%") : "If FIC2405 is 500 or below, the raw value is treated as % directly.")
          + '</div>'
          + '<div class="refdash-comp-summary refdash-mono">HGU Load = ' + (isFiniteNumber(hguRaw) && Math.abs(hguRaw) > TD_HGU_LOAD_RAW_THRESHOLD ? ('FIC2405 / ' + formatValue(activeHguDivisor, 0) + ' x 100') : 'raw FIC2405 (direct %)') + ' · Active ' + getReformerDashHguModeLabel(activeHguMode) + '</div>'
          + '</div>'
        ) : '')
        ;
    }
    renderReformerDashSettingsStatus();
    var refTable = getReformerDashEl("refdash-ncv-ref-table");
    if(refTable){
      var html = '<thead><tr><th>Component / Fuel</th><th class="refdash-right">NCV</th><th class="refdash-center">Unit</th><th class="refdash-right">Formula</th></tr></thead><tbody>';
      [
        { name:"Methane", formula:"CH4", key:"CH4", value:REFORMER_DASH_NCV.CH4, unit:"kcal/Nm3" },
        { name:"Ethane", formula:"C2H6", key:"C2H6", value:REFORMER_DASH_NCV.C2H6, unit:"kcal/Nm3" },
        { name:"Propane", formula:"C3H8", key:"C3H8", value:REFORMER_DASH_NCV.C3H8, unit:"kcal/Nm3" },
        { name:"Hydrogen", formula:"H2", key:"H2", value:REFORMER_DASH_NCV.H2, unit:"kcal/Nm3" },
        { name:"Carbon Monoxide", formula:"CO", key:"CO", value:REFORMER_DASH_NCV.CO, unit:"kcal/Nm3" },
        { name:"Carbon Dioxide", formula:"CO2", key:"CO2", value:REFORMER_DASH_NCV.CO2, unit:"kcal/Nm3" },
        { name:"Nitrogen", formula:"N2", key:"N2", value:REFORMER_DASH_NCV.N2, unit:"kcal/Nm3" },
        { name:"Propylene", formula:"C3H6", key:"C3H6", value:REFORMER_DASH_NCV.C3H6, unit:"kcal/Nm3" },
        { name:"Isobutane", formula:"i-C4H10", key:"iC4H10", value:REFORMER_DASH_NCV.iC4H10, unit:"kcal/Nm3" },
        { name:"n-Butane", formula:"n-C4H10", key:"nC4H10", value:REFORMER_DASH_NCV.nC4H10, unit:"kcal/Nm3" },
        { name:"Isopentane", formula:"i-C5H12", key:"iC5H12", value:REFORMER_DASH_NCV.iC5H12, unit:"kcal/Nm3" },
        { name:"n-Pentane", formula:"n-C5H12", key:"nC5H12", value:REFORMER_DASH_NCV.nC5H12, unit:"kcal/Nm3" },
        { name:"Naphtha", formula:"Saved basis", key:"naphtha", value:REFORMER_DASH_NAPHTHA_NCV, unit:"kcal/kg" }
      ].forEach(function(item){
        var inputHandler = item.key === "naphtha"
          ? "updateReformerDashNaphthaBasis('ncv', this.value)"
          : "updateReformerDashComponentNcv('" + item.key + "', this.value)";
        var inputValue = formatValue(item.value, 0, "0");
        html += '<tr>'
          + '<td class="refdash-text">' + item.name + '</td>'
          + '<td class="refdash-right refdash-strong">'
          + '<input class="refdash-comp-input refdash-mono" type="number" step="10" value="' + inputValue + '" onchange="' + inputHandler + '" '
          + 'style="max-width:150px;text-align:right;color:' + (item.value > 0 ? "var(--refdash-accent-2)" : "var(--refdash-muted)") + ';font-weight:800;">'
          + '</td>'
          + '<td class="refdash-center refdash-dim refdash-sm">' + item.unit + '</td>'
          + '<td class="refdash-right refdash-dim">' + item.formula + '</td>'
          + '</tr>';
      });
      html += '</tbody>';
      refTable.innerHTML = html;
    }
    renderNcvChart();
  }

  function renderTrendsPane(){
    var status = getReformerDashEl("refdash-trend-status");
    if(status){
      var message = "";
      if(reformerDashState.historyMessage){
        message = reformerDashState.historyMessage;
      }else if(!reformerDashState.historyPoints.length){
        message = "No samples in 8 h · Waiting for 15-minute history.";
      }else{
        var lastPoint = reformerDashState.historyPoints[reformerDashState.historyPoints.length - 1];
        if(lastPoint && lastPoint.time){
          message = "History through " + formatDashMoment(lastPoint.time) + " · " + String(reformerDashState.historyPoints.length) + " buckets";
        }
      }
      status.style.display = message ? "block" : "none";
      status.textContent = message || "";
    }
    renderTrendCharts();
  }

  function destroyChart(key){
    if(reformerDashState.charts[key]){
      try{ reformerDashState.charts[key].destroy(); }catch(ignoreDestroyError){}
      delete reformerDashState.charts[key];
    }
  }

  function replaceChart(key, canvasId, config){
    var canvas = getReformerDashEl(canvasId);
    if(!canvas || !window.Chart) return;
    destroyChart(key);
    reformerDashState.charts[key] = new Chart(canvas, config);
  }

  function resizeCharts(){
    for(var key in reformerDashState.charts){
      if(!Object.prototype.hasOwnProperty.call(reformerDashState.charts, key)) continue;
      try{ reformerDashState.charts[key].resize(); }catch(ignoreResizeError){}
    }
  }

  function lineOptions(theme, extra){
    var base = {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { intersect: false, mode: "index" },
      plugins: {
        legend: {
          position: "bottom",
          labels: {
            color: theme.dim,
            boxWidth: 12,
            padding: 14,
            font: { family:"ui-monospace,SFMono-Regular,Menlo,Consolas,monospace", size:10 }
          }
        },
        tooltip: {
          backgroundColor: theme.panel,
          borderColor: theme.border,
          borderWidth: 1,
          cornerRadius: 10,
          titleColor: theme.text,
          bodyColor: theme.dim
        }
      },
      scales: {
        x: {
          ticks: { color: theme.dim, maxRotation: 0, autoSkip: true, maxTicksLimit: 12 },
          grid: { color: theme.border }
        },
        y: {
          ticks: { color: theme.dim },
          grid: { color: theme.border }
        }
      }
    };
    if(extra){
      for(var key in extra){
        if(Object.prototype.hasOwnProperty.call(extra, key)) base[key] = extra[key];
      }
    }
    return base;
  }

  function buildReformerTrendXAxis(theme){
    var points = Array.isArray(reformerDashState.historyPoints) ? reformerDashState.historyPoints : [];
    return {
      ticks: {
        color: theme.dim,
        maxRotation: 0,
        autoSkip: false,
        callback: function(value, index){
          var total = points.length;
          if(!total) return "";
          if(index === 0 || index === total - 1) return points[index] && points[index].label ? points[index].label : "";
          if((index % 4) === 0) return points[index] && points[index].label ? points[index].label : "";
          return "";
        }
      },
      grid: { color: theme.border }
    };
  }

  function renderTempProfileChart(){
    var theme = getDashTheme();
    var labels = ["Pre-Ref In", "Pre-Ref Out", "Bed Min", "AB COT", "CD COT", "Avg COT", "Flue Gas"];
    var metrics = calcReformerMetrics();
    replaceChart("tempProfile", "refdash-chart-temp-profile", {
      type: "bar",
      data: {
        labels: labels,
        datasets: [
          {
            label: "Actual",
            data: [
              reformerDashState.data.preInlet,
              reformerDashState.data.preOutlet,
              reformerDashState.data.preBedMin,
              reformerDashState.data.abCot,
              reformerDashState.data.cdCot,
              metrics.avgCot,
              reformerDashState.data.flueGas
            ],
            backgroundColor: theme.accent2,
            borderRadius: 6,
            barPercentage: 0.7
          },
          {
            label: "Design Ref",
            data: [450, 490, 495, 900, 900, 900, 1110], /* design limits: COT 900 °C, flue gas outlet 1110 °C */
            backgroundColor: "rgba(148,163,184,0.24)",
            borderRadius: 6,
            barPercentage: 0.7
          }
        ]
      },
      options: lineOptions(theme, {
        scales: {
          x: { ticks:{ color:theme.dim }, grid:{ display:false } },
          y: { ticks:{ color:theme.dim }, grid:{ color:theme.border }, min: 400, suggestedMax: 1150 }
        }
      })
    });
  }

  function renderFuelMixChart(metrics){
    var theme = getDashTheme();
    var items = [
      { name:"PSA-1 OG", value: metrics.psa1Heat, color: theme.cyan },
      { name:"PSA-2 OG", value: metrics.psa2Heat, color: theme.purple },
      { name:"Naphtha", value: metrics.napHeat, color: theme.accent2 },
      { name:"NG", value: metrics.ngHeat, color: theme.green }
    ].filter(function(item){ return item.value > 0; });
    replaceChart("fuelMix", "refdash-chart-fuel-mix", {
      type: "doughnut",
      data: {
        labels: items.map(function(item){ return item.name; }),
        datasets: [{
          data: items.map(function(item){ return item.value; }),
          backgroundColor: items.map(function(item){ return item.color; }),
          borderColor: theme.panel,
          borderWidth: 3
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "58%",
        plugins: { legend: { display: false } }
      }
    });
    var legend = getReformerDashEl("refdash-fuel-mix-legend");
    if(legend){
      legend.innerHTML = items.map(function(item){
        var pct = metrics.totalHeat > 0 ? (item.value / metrics.totalHeat) * 100 : 0;
        return ''
          + '<div class="refdash-legend-row">'
          + '<span class="refdash-legend-item"><span class="refdash-legend-swatch"' + buildRefdashStyleVars({ "--refdash-tone": item.color }) + '></span>' + item.name + '</span>'
          + '<span class="refdash-mono refdash-legend-value">' + formatValue(pct, 1) + '%</span>'
          + '</div>';
      }).join("");
    }
  }

  function renderHeatBalanceChart(metrics){
    var theme = getDashTheme();
    var items = [
      { name:"Heat Absorbed", value: metrics.absorbed, color: theme.green },
      { name:"Flue Gas Loss", value: metrics.flueLoss, color: theme.red },
      { name:"Other Losses", value: metrics.otherLoss, color: theme.accent2 }
    ];
    replaceChart("heatBalance", "refdash-chart-heat-balance", {
      type: "doughnut",
      data: {
        labels: items.map(function(item){ return item.name; }),
        datasets: [{
          data: items.map(function(item){ return item.value; }),
          backgroundColor: items.map(function(item){ return item.color; }),
          borderColor: theme.panel,
          borderWidth: 3
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "58%",
        plugins: { legend: { display: false } }
      }
    });
    var legend = getReformerDashEl("refdash-heat-balance-legend");
    if(legend){
      legend.innerHTML = items.map(function(item){
        var pct = metrics.totalHeat > 0 ? (item.value / metrics.totalHeat) * 100 : 0;
        return ''
          + '<div class="refdash-balance-row">'
          + '<span class="refdash-balance-swatch"' + buildRefdashStyleVars({ "--refdash-tone": item.color }) + '></span>'
          + '<div class="refdash-balance-copy">'
          + '<div class="refdash-balance-head">'
          + '<span class="refdash-balance-name">' + item.name + '</span>'
          + '<span class="refdash-mono refdash-balance-value"' + buildRefdashStyleVars({ "--refdash-tone": item.color }) + '>' + formatValue(item.value, 3) + ' Gcal/h</span>'
          + '</div>'
          + '<div class="refdash-balance-bar"><div class="refdash-balance-fill"' + buildRefdashStyleVars({ "--refdash-tone": item.color, "--refdash-fill": pct + "%" }) + '></div></div>'
          + '</div>'
          + '</div>';
      }).join("");
    }
  }

  function renderTrendCharts(){
    var theme = getDashTheme();
    var labels = reformerDashState.historyPoints.map(function(point){ return point.label; });
    replaceChart("tempTrend", "refdash-chart-temp-trend", {
      type: "line",
      data: {
        labels: labels,
        datasets: [
          { label:"AB COT", data: reformerDashState.historyPoints.map(function(point){ return point.abCot; }), borderColor: theme.accent2, backgroundColor: "rgba(245,158,11,0.08)", tension:0.24, borderWidth:2.4, pointRadius:2.6, pointHoverRadius:4, spanGaps:true, yAxisID:"y" },
          { label:"CD COT", data: reformerDashState.historyPoints.map(function(point){ return point.cdCot; }), borderColor: theme.cyan, backgroundColor: "rgba(34,211,238,0.08)", tension:0.24, borderWidth:2.4, pointRadius:2.6, pointHoverRadius:4, spanGaps:true, yAxisID:"y" },
          { label:"Flue Gas", data: reformerDashState.historyPoints.map(function(point){ return point.flueGas; }), borderColor: theme.red, backgroundColor: "rgba(251,113,133,0.08)", tension:0.24, borderWidth:2.6, pointRadius:2.8, pointHoverRadius:4.2, spanGaps:true, yAxisID:"y" },
          { label:"Pre-Ref In", data: reformerDashState.historyPoints.map(function(point){ return point.preInlet; }), borderColor: theme.green, borderDash:[6,5], tension:0.18, borderWidth:2, pointRadius:2.4, pointHoverRadius:3.8, spanGaps:true, yAxisID:"y1" },
          { label:"Pre-Ref Out", data: reformerDashState.historyPoints.map(function(point){ return point.preOutlet; }), borderColor: theme.purple, borderDash:[6,5], tension:0.18, borderWidth:2, pointRadius:2.4, pointHoverRadius:3.8, spanGaps:true, yAxisID:"y1" }
        ]
      },
      options: lineOptions(theme, {
        interaction: { mode:"index", intersect:false },
        scales: {
          x: buildReformerTrendXAxis(theme),
          y: {
            position: "left",
            ticks: { color: theme.dim },
            grid: { color: theme.border },
            title: { display:true, text:"COT / Flue Gas (°C)", color:theme.muted }
          },
          y1: {
            position: "right",
            ticks: { color: theme.dim },
            grid: { display:false },
            title: { display:true, text:"Pre-Reformer (°C)", color:theme.muted }
          }
        }
      })
    });

    replaceChart("combustionTrend", "refdash-chart-combustion", {
      type: "line",
      data: {
        labels: labels,
        datasets: [
          { label:"Methane Slip", data: reformerDashState.historyPoints.map(function(point){ return point.methaneSlip; }), borderColor: theme.purple, backgroundColor: "rgba(192,132,252,0.12)", fill:true, tension:0.3, borderWidth:2, spanGaps:true },
          { label:"Excess O2", data: reformerDashState.historyPoints.map(function(point){ return point.excessO2; }), borderColor: theme.cyan, backgroundColor: "rgba(34,211,238,0.12)", fill:true, tension:0.3, borderWidth:2, spanGaps:true }
        ]
      },
      options: lineOptions(theme)
    });

    replaceChart("flowTrend", "refdash-chart-flow-trend", {
      type: "line",
      data: {
        labels: labels,
        datasets: [
          { label:"PSA-1 OG", data: reformerDashState.historyPoints.map(function(point){ return point.psa1Flow; }), borderColor: theme.cyan, borderWidth:2, tension:0.3, yAxisID:"y", spanGaps:true },
          { label:"PSA-2 OG", data: reformerDashState.historyPoints.map(function(point){ return point.psa2Flow; }), borderColor: theme.purple, borderWidth:2, tension:0.3, yAxisID:"y", spanGaps:true },
          { label:"Naphtha", data: reformerDashState.historyPoints.map(function(point){ return point.naphthaFuel; }), borderColor: theme.accent2, borderWidth:2, tension:0.3, yAxisID:"y1", spanGaps:true }
        ]
      },
      options: lineOptions(theme, {
        scales: {
          x: buildReformerTrendXAxis(theme),
          y: { position:"left", ticks:{ color:theme.dim }, grid:{ color:theme.border }, title:{ display:true, text:"Nm3/h", color:theme.muted } },
          y1: { position:"right", ticks:{ color:theme.dim }, grid:{ display:false }, title:{ display:true, text:"kg/h (FI-6301)", color:theme.muted } }
        }
      })
    });

    replaceChart("effTrend", "refdash-chart-eff-trend", {
      type: "line",
      data: {
        labels: labels,
        datasets: [{
          label:"Estimated Efficiency",
          data: reformerDashState.historyPoints.map(function(point){ return point.efficiency; }),
          borderColor: theme.green,
          backgroundColor: "rgba(34,197,94,0.12)",
          fill: true,
          tension: 0.3,
          borderWidth: 2.4,
          spanGaps: true
        }]
      },
      options: lineOptions(theme, {
        scales: {
          x: buildReformerTrendXAxis(theme),
          y: (function(){ var v = reformerDashState.historyPoints.map(function(p){ return Number(p.efficiency); }).filter(function(x){ return isFinite(x) && x > 0; }); var lo = v.length ? Math.min.apply(null, v) : 72, hi = v.length ? Math.max.apply(null, v) : 92; return { ticks:{ color:theme.dim }, grid:{ color:theme.border }, min: Math.floor(lo - 1), max: Math.min(100, Math.ceil(hi + 1)) }; })()
        }
      })
    });
  }

  function renderNcvChart(){
    var theme = getDashTheme();
    var ncvUnits = ["kcal/Nm3", "kcal/Nm3", "kcal/Nm3", "kcal/kg"];
    replaceChart("ncv", "refdash-chart-ncv", {
      type: "bar",
      data: {
        labels: ["PSA-1 OG", "PSA-2 OG", "Natural Gas", "Naphtha"],
        datasets: [{
          label: "Fuel NCV Basis",
          data: [
            calcMixNCV(reformerDashState.composition.psa1),
            calcMixNCV(reformerDashState.composition.psa2),
            calcMixNCV(reformerDashState.composition.ng),
            REFORMER_DASH_NAPHTHA_NCV
          ],
          backgroundColor: [theme.cyan, theme.purple, theme.green, theme.accent2],
          borderRadius: 6,
          barPercentage: 0.6
        }]
      },
      options: lineOptions(theme, {
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: theme.panel,
            borderColor: theme.border,
            borderWidth: 1,
            cornerRadius: 10,
            titleColor: theme.text,
            bodyColor: theme.dim,
            callbacks: {
              label: function(context){
                var unit = ncvUnits[context.dataIndex] || "";
                return " " + formatValue(context.parsed.y, 0) + " " + unit;
              }
            }
          }
        },
        scales: {
          x: { ticks:{ color:theme.dim }, grid:{ display:false } },
          y: { ticks:{ color:theme.dim }, grid:{ color:theme.border } }
        }
      })
    });
  }

  /* Calculated O2 view (operator visible). Display only: reads calcReformerMetrics(), changes nothing. */
  function renderO2Pane(){
    var kpiRoot = getReformerDashEl("refdash-kpi-o2");
    if(!kpiRoot) return;
    prepareO2Form();
    var pv = reformerDashState.data || makeEmptyData();
    var m = calcReformerMetrics();
    var ai = isFiniteNumber(pv.excessO2) ? pv.excessO2 : null;
    var srcLabel = m.o2LabLive ? "Lab O2 tag" : (m.o2SoftValid ? "Calculated O2 (this page)" : (m.o2Manual ? "Manual lab value" : "AI-2401 analyser"));
    var softOk = m.o2SoftValid;
    kpiRoot.innerHTML = [
      kpiCardHtml("Calculated O2 (dry)", m.o2Soft, "%Vol", "var(--refdash-cyan)", { status: isFiniteNumber(m.o2Soft) ? getStatusClass(m.o2Soft, 3, 5) : null, subtitle: softOk ? "Valid now" : "Not valid now, see reasons below", decimals: 2 }),
      kpiCardHtml("Calculated O2 (wet)", m.o2WetSoft, "%Vol", "var(--refdash-blue)", { subtitle: "Same calculation, water vapour included", decimals: 2 }),
      kpiCardHtml("AI-2401 analyser", ai, "%Vol", "var(--refdash-purple)", { subtitle: "For comparison (analyser reads high)", decimals: 2 }),
      kpiCardHtml("O2 used in heat duty", m.o2Used, "%Vol", "var(--refdash-green)", { subtitle: "Source: " + srcLabel + " · excess air " + formatValue(m.excessAir * 100, 1) + " %", decimals: 2 })
    ].join("");

    var reasons = [];
    if(!m.airFlowLive) reasons.push("FI-2301 combustion air is missing or below 5,000 Nm3/h");
    if(!m.ngIsLive) reasons.push("FIC-6311 NG fuel reading is missing");
    if(!isFiniteNumber(pv.psa1Flow)) reasons.push("FIC-2904 PSA-1 off gas reading is missing");
    if(!isFiniteNumber(pv.psa2Flow)) reasons.push("FIC-3009 PSA-2 off gas reading is missing");
    if(!isFiniteNumber(pv.naphthaFuel)) reasons.push("FI-6301 naphtha fuel reading is missing");
    if(!m.gasOK) reasons.push("A fuel gas composition (PSA-1, PSA-2 or NG) does not add up to 100 %");
    if(m.o2SoftSkewed) reasons.push("Air and fuel readings are not from the same time (older than 20 min or more than 15 min apart)");
    if(!m.psa2UnitConfirmed) reasons.push("FIC-3009 unit is not confirmed");
    if(isFiniteNumber(m.o2Soft) && (m.o2Soft < 0 || m.o2Soft > 9)) reasons.push("Result " + formatValue(m.o2Soft, 2) + " % is outside the believable 0 to 9 % range");
    if(m.airFlowLive && !(m.stoichAirNm3 > 5000)) reasons.push("Fuel flows are too low to calculate");
    var status = getReformerDashEl("refdash-o2-status");
    if(status){
      status.style.display = "";
      status.innerHTML = softOk
        ? '<span style="color:var(--refdash-green);font-weight:700;">Calculated O2 is valid.</span> It is the value used for excess air and heat duty' + (m.o2LabLive ? " unless the lab O2 tag is live (it is live now, so the lab value is used)." : ".")
        : '<span style="color:var(--refdash-accent-2);font-weight:700;">Calculated O2 is not used right now.</span> ' + (reasons.length ? escapeO2Html(reasons.join("; ")) + "." : "") + ' Heat duty uses: ' + srcLabel + ".";
    }

    var latest = reformerDashState.latestMap || window.tdPlantLatestByTag;
    function when(id){
      var r = latest && latest.get && latest.get("GJA.2041" + id + ".pv");
      var t = r ? new Date(r.recorded_at || r.phd_timestamp || r.timestamp || r.synced_at) : null;
      return t && !isNaN(t.getTime()) ? t.toLocaleString("en-IN", { day:"2-digit", month:"short", hour:"2-digit", minute:"2-digit", hour12:false }) : "—";
    }
    var rows = [
      ["Combustion air", "FI-2301", pv.combAirFlow, "Nm3/h", "fi2301", 0],
      ["Air needed to burn the fuel", "calculated", m.stoichAirNm3, "Nm3/h", null, 0],
      ["PSA-1 off gas", "FIC-2904", pv.psa1Flow, "Nm3/h", "fic2904", 0],
      ["PSA-2 off gas", "FIC-3009", pv.psa2Flow, "Nm3/h", "fic3009", 0],
      ["NG fuel", "FIC-6311", pv.ngFlow, "Nm3/h", "fic6311", 0],
      ["Naphtha fuel", "FI-6301", pv.naphthaFuel, "kg/h", "fi6301", 0],
      ["Air / air needed", "ratio", (isFiniteNumber(pv.combAirFlow) && m.stoichAirNm3 > 0) ? pv.combAirFlow / m.stoichAirNm3 : null, "", null, 3]
    ];
    var table = getReformerDashEl("refdash-o2-inputs");
    if(table){
      table.innerHTML = '<thead><tr><th>Input</th><th>Tag</th><th class="refdash-right">Value</th><th class="refdash-right">Reading time</th></tr></thead><tbody>'
        + rows.map(function(r){
          return '<tr><td class="refdash-text refdash-strong">' + r[0] + '</td><td class="refdash-text">' + r[1] + '</td>'
            + '<td class="refdash-right refdash-text">' + formatValue(r[2], r[5]) + (r[3] ? ' <span class="refdash-xs refdash-muted">' + r[3] + '</span>' : '') + '</td>'
            + '<td class="refdash-right refdash-text">' + (r[4] ? when(r[4]) : "") + '</td></tr>';
        }).join("") + '</tbody>';
    }
    var method = getReformerDashEl("refdash-o2-method");
    if(method){
      method.innerHTML = [
        buildHeatDutyCalcRow("1. Air needed", "O2 to burn each fuel (from Fuel Comp lab basis) ÷ 0.2095", formatValue(m.stoichAirNm3, 0) + " Nm3/h", "var(--refdash-cyan)"),
        buildHeatDutyCalcRow("2. Spare O2", "FI-2301 air × 0.2095 − O2 needed", (isFiniteNumber(pv.combAirFlow) && m.airBasis ? formatValue(pv.combAirFlow * 0.2095 - m.airBasis.need, 0) : "—") + " Nm3/h", "var(--refdash-blue)"),
        buildHeatDutyCalcRow("3. Dry O2", "Spare O2 ÷ dry flue gas (air + CO2 + fuel N2 − O2 used)", formatValue(m.o2Soft, 2) + " %", "var(--refdash-green)"),
        buildHeatDutyCalcRow("4. Wet O2", "Spare O2 ÷ (dry flue gas + water vapour)", formatValue(m.o2WetSoft, 2) + " %", "var(--refdash-purple)"),
        buildHeatDutyCalcRow("O2 priority", "Lab O2 tag → calculated O2 (if valid) → manual lab value → AI-2401", srcLabel, "var(--refdash-text)")
      ].join("");
    }
  }
  /* Measured O2 entry. Saved as tag GJA.EXCESS_O2_LAB.pv with the sample time; the advisor reads it for the next shift. */
  var o2Readings = null, O2_URL = "/api/sb/rest/v1/plant_data_history";
  function o2Clock(t){ return new Date(t).toLocaleString("en-IN", { timeZone:"Asia/Kolkata", day:"2-digit", month:"short", hour:"2-digit", minute:"2-digit", hour12:false }); }
  function o2Use(t){
    var shift = window.HGU.labShift(t);
    return shift ? o2Clock(shift) + " shift" : "Record only (more than 2 h before a shift)";
  }
  function o2Message(text, bad){
    var el = getReformerDashEl("refdash-o2-message");
    if(el){ el.textContent = text; el.style.color = bad ? "var(--refdash-accent-2)" : "var(--refdash-green)"; }
  }
  function renderO2Readings(){
    var table = getReformerDashEl("refdash-o2-readings");
    if(!table) return;
    var seen = {}, rows = (o2Readings || []).filter(function(r){ var k = r.recorded_at; if(seen[k]) return false; seen[k] = true; return true; }).slice(0, 5);
    table.innerHTML = !rows.length ? '<tbody><tr><td class="refdash-text">No measured O2 saved in the last 30 days.</td></tr></tbody>'
      : '<thead><tr><th>Sample time</th><th class="refdash-right">Measured O2</th><th>Used for</th><th>Entered by</th></tr></thead><tbody>' + rows.map(function(r){
        var by = String(r.source || "").split(":")[1] || "—";
        return '<tr><td class="refdash-text">' + o2Clock(r.recorded_at) + '</td><td class="refdash-right refdash-text refdash-strong">' + formatValue(Number(r.value), 2) + ' %</td><td class="refdash-text">'
          + o2Use(Date.parse(r.recorded_at)) + '</td><td class="refdash-text">' + escapeO2Html(by) + '</td></tr>';
      }).join("") + '</tbody>';
  }
  function loadO2Readings(){
    return fetch(O2_URL + "?select=id,value,recorded_at,source&tag_id=eq." + window.HGU.labTag + "&recorded_at=gte." + new Date(Date.now() - 30 * 86400000).toISOString() + "&order=recorded_at.desc,id.desc&limit=30", { cache:"no-store" })
      .then(function(r){ if(!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function(rows){ o2Readings = rows; renderO2Readings(); })
      .catch(function(){ o2Readings = null; o2Message("Saved readings could not be loaded. Check the connection.", true); });
  }
  window.saveMeasuredO2 = function(event){
    if(event) event.preventDefault();
    var value = getReformerDashEl("refdash-o2-value"), when = getReformerDashEl("refdash-o2-time"), button = getReformerDashEl("refdash-o2-save");
    if(!value || !when || button.disabled) return false;
    var t = window.HGU.time(when.value), entry = window.HGU.labEntry(value.value, t, Date.now(), typeof getLoggedInEmpId === "function" ? getLoggedInEmpId() : "");
    if(entry.error){ o2Message(entry.error, true); return false; }
    button.disabled = true; o2Message("Saving…");
    fetch(O2_URL, { method:"POST", headers:{ "Content-Type":"application/json", Prefer:"return=minimal" }, body:JSON.stringify(entry.row) })
      .then(function(r){ if(!r.ok) throw new Error("HTTP " + r.status); })
      .then(function(){
        var shift = window.HGU.labShift(t), late = shift && Date.now() > shift + 10 * 60000;
        o2Message("Saved " + formatValue(entry.row.value, 2) + " % at " + o2Clock(t) + ". " + (!shift ? "It is a record only, because it is more than 2 h before a shift."
          : late ? "The " + o2Clock(shift) + " shift may already be calculated, and a saved shift does not change." : "The advisor will use it for the " + o2Clock(shift) + " shift."));
        value.value = "";
        return loadO2Readings();
      })
      .catch(function(){ o2Message("Not saved. Check the connection and try again.", true); })
      .then(function(){ button.disabled = false; });
    return false;
  };
  function prepareO2Form(){
    var when = getReformerDashEl("refdash-o2-time");
    if(!when || when.dataset.ready) return;
    when.dataset.ready = "1";
    when.value = new Date(Date.now() + 19800000).toISOString().slice(0, 16);
    loadO2Readings();
  }
  function escapeO2Html(t){ return String(t).replace(/[&<>"']/g, function(c){ return { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]; }); }

  function renderReformerDashboardFromState(){
    renderReformerStatus();
    renderOverviewPane();
    renderHeatDutyPane();
    renderO2Pane();
    renderCompositionPane();
    renderTrendsPane();
    setTimeout(resizeCharts, 80);
  }

  async function refreshReformerDashboardCore(forceHistory, options){
    var opts = options || {};
    if(reformerDashState.fetchPromise) return reformerDashState.fetchPromise;
    reformerDashState.fetchPromise = (async function(){
      setRefreshButtonState(true);
      try{
        if(typeof isTdPlantImportConfigured === "function" && !isTdPlantImportConfigured()){
          throw new Error("Plant data Supabase is not configured.");
        }
        var rows = await fetchReformerCurrentRows();
        var mapped = mapCurrentRowsToState(rows || []);
        var fetchTime = new Date();
        reformerDashState.latestMap = mapped.latestMap;
        reformerDashState.data = mapped.data;
        reformerDashState.rowMeta = mapped.rowMeta;
        reformerDashState.lastFetchAt = fetchTime;
        reformerDashState.errorMessage = "";
        if(typeof syncTdPlantSharedState === "function"){
          syncTdPlantSharedState(rows || [], fetchTime, Object.keys(mapped.rowMeta || {}).length);
        }
        captureReformerLiveSessionSample(reformerDashState.data);

        if(forceHistory || !reformerDashState.historyLoaded || !reformerDashState.lastHistoryFetchAt || (Date.now() - reformerDashState.lastHistoryFetchAt.getTime()) >= (2 * 60 * 1000)){
          var historyResult = await fetchReformerHistoryRows();
          reformerDashState.historyRows = Array.isArray(historyResult.rows) ? historyResult.rows : [];
          reformerDashState.historyPoints = bucketHistoryRows(reformerDashState.historyRows);
          reformerDashState.historySynthetic = false;
          reformerDashState.historySessionOnly = false;
          reformerDashState.historyLoaded = true;
          reformerDashState.lastHistoryFetchAt = new Date();
          reformerDashState.historyMessage = historyResult.error || "";
          if(!reformerDashState.historyPoints.length && typeof isTdPlantDemoMode === "function" && isTdPlantDemoMode()){
            reformerDashState.historyPoints = buildSyntheticDemoHistoryPoints(reformerDashState.data);
            reformerDashState.historySynthetic = reformerDashState.historyPoints.length > 0;
            reformerDashState.historyMessage = reformerDashState.historySynthetic
              ? "Demo history is being synthesized from the current demo snapshot until stored demo history accumulates."
              : "No demo history samples were found yet. Start the demo publisher on your Mac and let it run for a few minutes.";
          }else if(!reformerDashState.historyPoints.length && !reformerDashState.historyMessage){
            reformerDashState.historyPoints = buildReformerLiveSessionHistoryPoints();
            reformerDashState.historySessionOnly = reformerDashState.historyPoints.length > 0;
            reformerDashState.historyMessage = reformerDashState.historySessionOnly
              ? "Live current data is available, but plant_data_history has no rows yet. Showing trend captured from this browser session only."
              : "Live current data is available, but plant_data_history has no rows yet. Leave the page open for a while or enable history logging to build the full 8-hour trend.";
          }else if(!reformerDashState.historyRows.length && !reformerDashState.historyMessage){
            reformerDashState.historyMessage = "No samples in 8 h · Waiting for 15-minute history.";
          }
        }
      }catch(err){
        reformerDashState.errorMessage = err && err.message ? err.message : String(err || "Unknown error");
        console.warn("Reformer dashboard refresh failed:", err);
        if(typeof tdPlantLastErrorMessage !== "undefined"){
          tdPlantLastErrorMessage = reformerDashState.errorMessage;
          if(typeof refreshTdPlantLiveHealthState === "function") refreshTdPlantLiveHealthState();
        }
      }finally{
        if(opts.render !== false){
          renderReformerDashboardFromState();
        }
        setRefreshButtonState(false);
        reformerDashState.fetchPromise = null;
      }
      return reformerDashState.data;
    })();
    return reformerDashState.fetchPromise;
  }

  async function refreshReformerDashboard(forceHistory){
    return refreshReformerDashboardCore(forceHistory, { render:true });
  }

  async function refreshReformerDashboardLite(forceHistory){
    return refreshReformerDashboardCore(forceHistory, { render:false });
  }

  function switchReformerDashTab(tab){
    var target = String(tab || "overview").toLowerCase();
    if(["overview","heatduty","o2","trends","composition"].indexOf(target) === -1) target = "overview";
    reformerDashState.activePane = target;
    ["overview","heatduty","o2","trends","composition"].forEach(function(key){
      var pane = getReformerDashEl("refdash-pane-" + key);
      var btn = getReformerDashEl("refdash-tabbtn-" + key);
      if(pane) pane.classList.toggle("is-active", key === target);
      if(btn) btn.classList.toggle("is-active", key === target);
    });
    setTimeout(resizeCharts, 50);
    if(target === "trends"){
      refreshReformerDashboard(true).catch(function(){});
    }
  }

  function startReformerDashboardRefreshLoop(){
    if(typeof isMobileLandingViewport === "function" && isMobileLandingViewport()) return;
    if(reformerDashState.refreshTimer) return;
    reformerDashState.refreshTimer = setInterval(function(){
      if(typeof isMobileLandingViewport === "function" && isMobileLandingViewport()) return;
      if(!getReformerDashEl("tab-reformerdash")) return;
      if(!(getReformerDashEl("tab-reformerdash") || {}).classList.contains("tab-active")) return;
      refreshReformerDashboard(false).catch(function(){});
    }, REFORMER_DASH_REFRESH_MS);
  }

  function ensureReformerDashboardLoaded(forceRefresh){
    if(!getReformerDashEl("tab-reformerdash")) return Promise.resolve(false);
    if(!reformerDashState.initialized){
      reformerDashState.initialized = true;
      switchReformerDashTab(reformerDashState.activePane || "overview");
      renderReformerDashboardFromState();
      startReformerDashboardRefreshLoop();
      if(!reformerDashState.resizeBound){
        reformerDashState.resizeBound = true;
        window.addEventListener("resize", function(){
          setTimeout(resizeCharts, 60);
        });
      }
      if(!reformerDashState.wakeRefreshBound){
        reformerDashState.wakeRefreshBound = true;
        var refreshHistoryOnWake = function(){
          if(typeof document !== "undefined" && document.visibilityState && document.visibilityState !== "visible") return;
          var tab = getReformerDashEl("tab-reformerdash");
          if(!tab || !tab.classList.contains("tab-active")) return;
          if(reformerDashState.activePane !== "trends") return;
          refreshReformerDashboard(true).catch(function(){});
        };
        window.addEventListener("focus", refreshHistoryOnWake);
        window.addEventListener("pageshow", refreshHistoryOnWake);
        document.addEventListener("visibilitychange", function(){
          if(document.visibilityState === "visible") refreshHistoryOnWake();
        });
      }
    }
    if(forceRefresh || !reformerDashState.lastFetchAt){
      return refreshReformerDashboard(!reformerDashState.historyLoaded);
    }
    renderReformerDashboardFromState();
    return Promise.resolve(true);
  }

  function updateReformerDashComposition(group, key, value){
    if(!reformerDashState.composition[group] || !Object.prototype.hasOwnProperty.call(reformerDashState.composition[group], key)) return;
    reformerDashState.composition[group][key] = clamp(nz(parseNumberOrNull(value)), 0, 100);
    markReformerDashSettingsEdited();
    renderReformerDashboardFromState();
  }

  function updateReformerDashNaphthaBasis(key, value){
    var num = parseNumberOrNull(value);
    if(key === "manualO2"){
      REFORMER_DASH_MANUAL_O2 = isFiniteNumber(num) ? clamp(num, 0, 20) : 0;
      try{ localStorage.setItem("refdashManualO2", String(REFORMER_DASH_MANUAL_O2)); }catch(e){}
      renderReformerDashboardFromState();
      return;
    }
    if(!isFiniteNumber(num)) return;
    if(key === "densityFactor"){
      REFORMER_DASH_NAPHTHA_DENSITY_FACTOR = clamp(num, 0.01, 10);
    }else if(key === "ncv"){
      REFORMER_DASH_NAPHTHA_NCV = clamp(num, 0, 50000);
    }else{
      return;
    }
    markReformerDashSettingsEdited();
    renderReformerDashboardFromState();
  }

  function updateReformerDashHguBasisMode(value){
    REFORMER_DASH_HGU_MODE = sanitizeReformerDashHguMode(value);
    markReformerDashSettingsEdited();
    refreshReformerHguDerivedViews();
    renderReformerDashboardFromState();
  }

  function updateReformerDashHguBasisDivisor(mode, value){
    var targetMode = sanitizeReformerDashHguMode(mode);
    var num = parseNumberOrNull(value);
    if(!isFiniteNumber(num)) return;
    REFORMER_DASH_HGU_DIVISORS[targetMode] = clamp(num, 1, 1000000);
    markReformerDashSettingsEdited();
    refreshReformerHguDerivedViews();
    renderReformerDashboardFromState();
  }

  function updateReformerDashComponentNcv(key, value){
    if(!Object.prototype.hasOwnProperty.call(REFORMER_DASH_DEFAULT_NCV, key)) return;
    var num = parseNumberOrNull(value);
    if(!isFiniteNumber(num)) return;
    REFORMER_DASH_NCV[key] = clamp(num, 0, 100000);
    markReformerDashSettingsEdited();
    renderReformerDashboardFromState();
  }

  if(window.__pendingReformerDashSyncSettings){
    applyReformerDashSyncSettings(window.__pendingReformerDashSyncSettings, { source:"server", render:false });
    window.__pendingReformerDashSyncSettings = null;
  }

window.switchReformerDashTab = switchReformerDashTab;
window.refreshReformerDashboard = refreshReformerDashboard;
window.refreshReformerDashboardLite = refreshReformerDashboardLite;
window.__reformerHeatNow = function(){ try{ return calcReformerMetrics(); }catch(e){ return null; } };
window.__reformerCalcAtSource = function(src){
  try{
    var m = calcReformerMetrics(src);
    var MW = gasTable("mw"), ngc = reformerDashState.composition.ng || {}, mw = 0, tot = 0;
    for(var ck in ngc){ if(MW[ck] && isFinite(Number(ngc[ck]))){ mw += Number(ngc[ck]) / 100 * MW[ck]; tot += Number(ngc[ck]); } }
    m.ngDensity = tot > 50 ? mw / 22.414 : NaN;
    m.naphthaNCV = REFORMER_DASH_NAPHTHA_NCV;
    return m;
  }catch(e){ return null; }
};
window.auraReformerSnapshot = async function(){ try{ await refreshReformerDashboardLite(false); }catch(e){} var m = calcReformerMetrics(); var MW = gasTable("mw"), ngc = reformerDashState.composition.ng || {}, mw = 0, tot = 0; for(var ck in ngc){ if(MW[ck] && isFinite(Number(ngc[ck]))){ mw += Number(ngc[ck]) / 100 * MW[ck]; tot += Number(ngc[ck]); } } m.ngDensity = tot > 50 ? mw / 22.414 : NaN; m.naphthaNCV = REFORMER_DASH_NAPHTHA_NCV; m.data = reformerDashState.data; m.fetchedAt = reformerDashState.lastFetchAt; m.error = reformerDashState.errorMessage; return m; };
window.setReformerDashTrendRange = function(rangeKey){
  var cfg = {
    "8h":  { ms: 8 * 3600000,      bucket: 15 * 60000,   title: "Temperature Trends — Last 8 Hours",  sub: "15-minute buckets from Supabase history" },
    "24h": { ms: 24 * 3600000,     bucket: 30 * 60000,   title: "Temperature Trends — Last 24 Hours", sub: "30-minute buckets from Supabase history" },
    "7d":  { ms: 7 * 86400000,     bucket: 4 * 3600000,  title: "Temperature Trends — Last 7 Days",   sub: "4-hour buckets from Supabase history" },
    "30d": { ms: 30 * 86400000,    bucket: 8 * 3600000,  title: "Temperature Trends — Last 30 Days",  sub: "8-hour buckets from Supabase history" },
    "90d": { ms: 90 * 86400000,    bucket: 24 * 3600000, title: "Temperature Trends — Last 90 Days",  sub: "Daily buckets from Supabase history (Sep–Dec)" }
  };
  var c = cfg[rangeKey] || cfg["8h"];
  REFORMER_DASH_TREND_RANGE = rangeKey in cfg ? rangeKey : "8h";
  REFORMER_DASH_HISTORY_WINDOW_MS = c.ms;
  REFORMER_DASH_BUCKET_MS = c.bucket;
  var tEl = document.getElementById("refdash-trend-title"); if(tEl) tEl.textContent = c.title;
  var sEl = document.getElementById("refdash-trend-sub"); if(sEl) sEl.textContent = c.sub;
  document.querySelectorAll("#refdash-trend-range-bar [data-trend-range]").forEach(function(b){
    b.classList.toggle("is-active", b.getAttribute("data-trend-range") === REFORMER_DASH_TREND_RANGE);
  });
  reformerDashState.lastHistoryFetchAt = null;
  if(typeof refreshReformerDashboard === "function") refreshReformerDashboard(true);
};
window.ensureReformerDashboardLoaded = ensureReformerDashboardLoaded;
window.getActiveReformerHguLoadDivisor = getActiveReformerHguLoadDivisor;
window.getActiveReformerHguMode = function(){ return sanitizeReformerDashHguMode(REFORMER_DASH_HGU_MODE); };
window.updateReformerDashComposition = updateReformerDashComposition;
window.updateReformerDashNaphthaBasis = updateReformerDashNaphthaBasis;
window.updateReformerDashHguBasisMode = updateReformerDashHguBasisMode;
window.updateReformerDashHguBasisDivisor = updateReformerDashHguBasisDivisor;
window.updateReformerDashComponentNcv = updateReformerDashComponentNcv;
window.getReformerDashSyncSettings = getReformerDashSettingsPayload;
window.applyReformerDashSyncSettings = applyReformerDashSyncSettings;
window.saveReformerDashFuelBasis = saveReformerDashFuelBasis;
})();
