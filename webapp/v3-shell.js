/* ==========================================================================
   HGU-3 Reformer · Performance & Integrity System — v3 shell
   Runs only on /webapp/v2.html (body[data-v3-shell="1"]), desktop (> 900 px).
   Presentation layer: every page reuses the existing panels and functions in
   v2.html. No data logic, storage keys or cuboid files are changed.
   ========================================================================== */
(function(){
  "use strict";
  if(typeof window === "undefined" || !document.body || document.body.getAttribute("data-v3-shell") !== "1") return;
  if(window.__v3Shell) return;
  window.__v3Shell = true;

  var APP = "HGU-3 Reformer", APP_SUB = "Performance & Integrity System";
  var DIR_KEY = "kv:plantInstructionsV1";
  var PIN_KEY = "kv:v3AdminPinHashV1";
  var DEFAULT_PIN_HASH = "e91d520a640f6bae593d27b526d0c486b6de524064ff3864d229791259cd9554"; /* SHA-256 of default 6-digit PIN */
  var IDLE_MIN = 15;
  var body = document.body;
  var mq = window.matchMedia("(min-width:901px)");
  var state = { page: "overview", sub: "", admPage: "limits", admSub: "", pinUnlocked: false, tstDirty: false, tipDirty: false };
  var moved = [];
  var directive = null;
  var lastActivity = Date.now();
  var internalModeSet = false;
  var pinHashCache = DEFAULT_PIN_HASH;
  try{ var _ph = localStorage.getItem("v3:adminPinHash"); if(_ph && /^[0-9a-f]{64}$/i.test(_ph)) pinHashCache = _ph.toLowerCase(); }catch(e){}
  try{ if(sessionStorage.getItem("v3:pinUnlocked") === "1") state.pinUnlocked = true; }catch(e){}

  function $(s, r){ return (r || document).querySelector(s); }
  function $$(s, r){ return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]; }); }
  function call(fn){ var a = Array.prototype.slice.call(arguments, 1); try{ if(typeof window[fn] === "function") return window[fn].apply(window, a); }catch(e){ console.warn("[v3]", fn, e); } }
  function isAdmin(){ return !!state.pinUnlocked; }
  window.hguAdminUnlocked = isAdmin;
  function setBodyMode(mode){
    if(body.getAttribute("data-user-mode") === mode) return;
    internalModeSet = true;
    try{ body.setAttribute("data-user-mode", mode); }finally{ setTimeout(function(){ internalModeSet = false; }, 0); }
  }
  function sha256Hex(str){
    if(window.crypto && window.crypto.subtle && typeof TextEncoder !== "undefined"){
      var buf = new TextEncoder().encode(String(str || ""));
      return window.crypto.subtle.digest("SHA-256", buf).then(function(ab){
        return Array.prototype.map.call(new Uint8Array(ab), function(b){ return ("00" + b.toString(16)).slice(-2); }).join("");
      });
    }
    return Promise.resolve(String(str || "") === "514267" ? DEFAULT_PIN_HASH : "");
  }
  function fetchPinHash(){
    fetch("/api/sb/rest/v1/app_settings?key=eq." + encodeURIComponent(PIN_KEY) + "&select=value")
      .then(function(r){ return r.ok ? r.json() : []; })
      .then(function(rows){
        var v = rows && rows[0] && rows[0].value;
        var h = typeof v === "string" ? v : (v && v.hash ? String(v.hash) : "");
        if(/^[0-9a-f]{64}$/i.test(h)){ pinHashCache = h.toLowerCase(); try{ localStorage.setItem("v3:adminPinHash", pinHashCache); }catch(e){} }
      }).catch(function(){});
  }
  function store(k, v){ try{ if(v === undefined) return sessionStorage.getItem("v3:" + k); sessionStorage.setItem("v3:" + k, v); }catch(e){} }

  /* ---------- page map ---------- */
  var OPS = [
    { id:"overview", label:"Overview", desc:"Live reformer state for this shift.", tab:"cuboidstack" },
    { id:"advisor", label:"Reformer Advisor", desc:"Shift checks, forecasts and operating results.", tab:"cuboidstack" },
    { id:"analytics", label:"Analytics", desc:"Process trends, TST trends, tube creep life, burner mix and cleaning log.",
      subs:[["trends","Trends","reformerdash"],["tst","TST trends","tempdata"],["tube","Tube life","cuboidstack"],["mix","Burner mix","burner"],["clean","Cleaning log","cleaning"]] },
    { id:"perf", label:"Energy Balance", desc:"Live efficiency and heat duty from DCS values.",
      subs:[["overview","Efficiency","reformerdash"],["heatduty","Heat duty","reformerdash"]] },
    { id:"log", label:"Shift Logs Entry", desc:"Record shift TST survey, burner state, and cleaning logs with saved history below.",
      subs:[["tst","1 · TST survey","tempdata"],["burner","2 · Burner state","burner"],["clean","3 · Cleaning & tips","cleaning"]] },
    { id:"jobs", label:"Jobs", desc:"Shutdown, routine and maintenance jobs on the reformer.", tab:"jobsreformer" },
    { id:"alarms", label:"Alarms", desc:"Active alarms and acknowledgement.", tab:"alarms" }
  ];
  var ADM = [
    { id:"limits", label:"Limits & targets", desc:"Hard limits and targets used by alarms, Reformer Advisor and tube life." },
    { id:"basis", label:"Plant & fuel basis", desc:"Fuel compositions, NCVs and the HGU load basis used by every calculation.", tab:"reformerdash", rd:"composition" },
    { id:"tube", label:"Tube design basis", desc:"Creep design inputs, metallurgy and the tube in-service date." },
    { id:"dcs", label:"DCS tags & data health", desc:"Where each value comes from, how fresh it is, and the Excel push.", tab:"reformerdash", rd:"overview" },
    { id:"fix", label:"Data corrections", desc:"Back-dating, OCR, deleting surveys and clearing cleaning records.",
      subs:[["burner","Burner snapshots","burner"],["tst","TST surveys","tempdata"],["clean","Cleaning records","cleaning"],["book","Workbook",""]] },
    { id:"model", label:"Model & ledger", desc:"Reformer Advisor model diagnostics, ledger rebuild and the heat-duty formula audit.", tab:"reformerdash", rd:"heatduty" },
    { id:"instr", label:"Instructions", desc:"Publish the shift instruction shown at the top of every operator screen." },
    { id:"access", label:"Access & devices", desc:"Password, login devices, alerts and the admin auto-lock." },
    { id:"look", label:"Appearance", desc:"Theme and burner icon style." }
  ];
  function findPage(list, id){ for(var i=0;i<list.length;i++) if(list[i].id === id) return list[i]; return list[0]; }

  /* ---------- shell DOM ---------- */
  function logoSrc(){ var i = $(".app-banner-logo"); return i ? i.getAttribute("src") : ""; }
  function shiftInfo(){
    var ist = new Date(Date.now() + (330 + new Date().getTimezoneOffset()) * 60000);
    var h = ist.getHours(), name = h >= 6 && h < 14 ? "Morning" : (h >= 14 && h < 22 ? "Evening" : "Night");
    var win = name === "Morning" ? "06:00–14:00" : name === "Evening" ? "14:00–22:00" : "22:00–06:00";
    var d = new Date(ist); if(name === "Night" && h < 6) d.setDate(d.getDate() - 1);
    var ds = d.toLocaleDateString("en-GB", { day:"2-digit", month:"short", year:"numeric" });
    return { name:name, text: name + " shift · " + ds + " · " + win };
  }

  function svgReformer(){
    return '<svg class="v3-ref-svg" viewBox="0 0 360 54" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<defs>' +
        '<radialGradient id="v3Hearth" cx="50%" cy="88%" r="54%">' +
          '<stop offset="0%" stop-color="#F37021" stop-opacity=".28"/>' +
          '<stop offset="55%" stop-color="#FB923C" stop-opacity=".10"/>' +
          '<stop offset="100%" stop-color="#F37021" stop-opacity="0"/>' +
        '</radialGradient>' +
        '<linearGradient id="v3Steel" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="currentColor" stop-opacity=".16"/>' +
          '<stop offset="100%" stop-color="currentColor" stop-opacity=".04"/>' +
        '</linearGradient>' +
      '</defs>' +
      '<ellipse cx="180" cy="48" rx="135" ry="18" fill="url(#v3Hearth)"/>' +
      /* Ground datum line */
      '<line x1="14" y1="49" x2="346" y2="49" stroke="currentColor" stroke-opacity=".16" stroke-width="1"/>' +
      /* Left & Right flue stacks */
      '<path d="M58 49V13h11v36M60 13V7h7v6" fill="url(#v3Steel)" stroke="currentColor" stroke-opacity=".30" stroke-width="1"/>' +
      '<path d="M291 49V10h12v39M293 10V5h8v5" fill="url(#v3Steel)" stroke="currentColor" stroke-opacity=".30" stroke-width="1"/>' +
      /* Convection ducts & risers */
      '<path d="M69 22h21M270 22h21M102 14h156v7H102z" fill="url(#v3Steel)" stroke="currentColor" stroke-opacity=".24" stroke-width="1"/>' +
      /* Main radiant reformer box */
      '<rect x="90" y="21" width="180" height="28" rx="1.5" fill="url(#v3Steel)" stroke="currentColor" stroke-opacity=".32" stroke-width="1.1"/>' +
      /* Structural bays & walkways */
      '<path d="M120 21v28M150 21v28M180 21v28M210 21v28M240 21v28" stroke="currentColor" stroke-opacity=".16" stroke-width=".9"/>' +
      '<line x1="86" y1="21" x2="274" y2="21" stroke="currentColor" stroke-opacity=".35" stroke-width="1.2"/>' +
      '<line x1="86" y1="17" x2="274" y2="17" stroke="currentColor" stroke-opacity=".18" stroke-width=".8" stroke-dasharray="3 3"/>' +
      '<line x1="88" y1="35" x2="272" y2="35" stroke="currentColor" stroke-opacity=".22" stroke-width=".9"/>' +
      /* Subtle side-fired radiant burner rows (warm Saffron embers) */
      '<g fill="#F37021">' +
        '<circle cx="105" cy="43" r="2.2" opacity=".88"/><circle cx="135" cy="43" r="2.2" opacity=".92"/><circle cx="165" cy="43" r="2.2" opacity=".95"/>' +
        '<circle cx="195" cy="43" r="2.2" opacity=".95"/><circle cx="225" cy="43" r="2.2" opacity=".92"/><circle cx="255" cy="43" r="2.2" opacity=".88"/>' +
        '<circle cx="105" cy="29" r="1.5" opacity=".50"/><circle cx="135" cy="29" r="1.5" opacity=".55"/><circle cx="165" cy="29" r="1.5" opacity=".58"/>' +
        '<circle cx="195" cy="29" r="1.5" opacity=".58"/><circle cx="225" cy="29" r="1.5" opacity=".55"/><circle cx="255" cy="29" r="1.5" opacity=".50"/>' +
      '</g>' +
      /* Side piping silhouettes fading outward */
      '<path d="M24 49V37h34M303 37h33v12M36 49V42h22M303 42h20v7" stroke="currentColor" stroke-opacity=".16" stroke-width=".9"/>' +
    '</svg>';
  }

  function istClockStr(){
    var d = new Date(Date.now() + (330 + new Date().getTimezoneOffset()) * 60000);
    var p2 = function(n){ return (n < 10 ? "0" : "") + n; };
    return p2(d.getHours()) + ":" + p2(d.getMinutes()) + ":" + p2(d.getSeconds()) + " IST";
  }

  function updateHeaderPulse(){
    var el = $("#v3Pulse"); if(!el) return;
    var pk = peakTst(latestSurvey());
    var pkCls = pk ? (pk.v >= 970 ? "c" : pk.v >= 950 ? "w" : "ok") : "";
    el.innerHTML =
      '<button type="button" class="v3-pkbtn ' + pkCls + '" data-act="go-tube" title="Open Tube life details"><i class="v3-pkdot"></i>Peak TST <b class="num">' + (pk ? fmt(pk.v, 0) + ' °C' : '—') + '</b></button>' +
      '<i class="v3-psep">·</i>' +
      '<span class="v3-clk num" id="v3Clk">' + istClockStr() + '</span>';
  }

  function buildShell(){
    if($("#v3Bar")) return;
    var bar = document.createElement("header");
    bar.id = "v3Bar";
    bar.innerHTML =
      '<div class="v3-topband">' +
        '<span class="v3-corp"><b>Indian Oil Corporation Limited</b> · Gujarat Refinery · Unit 2041</span>' +
        '<span class="v3-tag" id="v3AdmTag">ADMIN UNLOCKED</span>' +
        '<span class="v3-sp"></span>' +
        '<span class="v3-tb-shift num" id="v3Shift"></span>' +
        '<button type="button" class="v3-tb-live v3-live" id="v3Live" title="Refresh data"><i></i><span>Connecting…</span></button>' +
      '</div>' +
      '<div class="v3-mainbar">' +
        '<div class="v3-ref-bg" aria-hidden="true"></div>' +
        '<div class="v3-brand">' + (logoSrc() ? '<img src="' + esc(logoSrc()) + '" alt="IndianOil">' : '<span class="v3-logo">IOC</span>') +
          '<div class="v3-btxt"><div class="v3-btitle">IOCL REFORMER <em>SCADA</em> <span class="v3-b360">360</span></div><div class="v3-bsub">HGU-3 Live Telemetry, Burner APC &amp; Integrity</div></div>' +
        '</div>' +
        '<span class="v3-sp"></span>' +
        '<div class="v3-pulse" id="v3Pulse"></div>' +
        '<button type="button" class="v3-ib" id="v3Bell" title="Alarms">' + svgBell() + '<span class="v3-badge" id="v3BellN">0</span></button>' +
        '<div class="v3-um"><button type="button" class="v3-ib v3-user" id="v3UserBtn"><span id="v3UserTxt">—</span> ▾</button><div class="v3-menu" id="v3Menu"></div></div>' +
      '</div>';
    body.insertBefore(bar, body.firstChild);

    var rail = document.createElement("nav");
    rail.id = "v3Rail";
    rail.setAttribute("aria-label", "Main");
    body.insertBefore(rail, bar.nextSibling);

    var main = document.createElement("div");
    main.id = "v3Head";
    var panels = $(".tab-panels");
    panels.parentNode.insertBefore(main, panels);

    var ov = document.createElement("div");
    ov.id = "v3Overview";
    var stack = $("#tab-cuboidstack .cuboid-tab-stack") || $("#tab-cuboidstack");
    var boundary = $("#tab-cuboidstack .cuboid-chamber-boundary");
    if(boundary && boundary.parentNode) boundary.parentNode.insertBefore(ov, boundary);
    else if(stack) stack.insertBefore(ov, stack.firstChild);

    $$("#tab-cuboidstack .cuboid-tab-shell").forEach(function(sh, i){ sh.classList.add(i === 0 ? "v3-ab" : "v3-cd"); });
    var cards = document.createElement("div");
    cards.id = "v3OvCards";
    var follow = $("#tab-cuboidstack .cuboid-followup-stack");
    if(follow) follow.parentNode.insertBefore(cards, follow);

    var adm = document.createElement("div");
    adm.id = "v3Admin";
    panels.parentNode.insertBefore(adm, panels);

    var act = document.createElement("div");
    act.id = "v3Act";
    act.innerHTML = '<span class="v3-pill v3-w" id="v3ActPill">Unsaved</span><span class="v3-mu" id="v3ActTxt"></span><span class="v3-sp"></span>' +
      '<button type="button" class="v3-btn" id="v3Discard">Clear TST entry</button><button type="button" class="v3-btn v3-p" id="v3Save">Save shift log</button>';
    body.appendChild(act);

    var dir = document.createElement("div");
    dir.id = "v3Dir";
    panels.parentNode.insertBefore(dir, main);

    var pv = document.createElement("div");
    pv.id = "v3Preview";
    pv.innerHTML = '<b>Operator view preview.</b> You are seeing what operators see. <button type="button" class="v3-btn" id="v3PvExit">Back to admin console</button>';
    panels.parentNode.insertBefore(pv, dir);

    if(!$("#v3Print")){ var ps = document.createElement("div"); ps.id = "v3Print"; body.appendChild(ps); }

    bindShell();
  }

  function svgBell(){ return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>'; }
  var ICONS = {
    overview:'<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
    log:'<path d="M9 3h6v4H9z"/><path d="M5 5h4M15 5h4v16H5V5"/><path d="M9 12h6M9 16h4"/>',
    advisor:'<path d="M12 3v3M12 18v3M3 12h3M18 12h3"/><circle cx="12" cy="12" r="5"/>',
    perf:'<path d="M3 20h18"/><path d="M6 16l4-5 3 3 5-7"/>',
    analytics:'<path d="M18 20V10M12 20V4M6 20v-6"/><path d="M2 20h20"/>',
    history:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    jobs:'<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V4h8v3"/>',
    alarms:'<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
    limits:'<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>', basis:'<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/>',
    tube:'<rect x="9" y="2" width="6" height="20" rx="3"/>', dcs:'<path d="M2 12h4l3-8 6 16 3-8h4"/>', fix:'<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
    model:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 9h6v6H9z"/>', instr:'<path d="M4 4h16v12H8l-4 4z"/>',
    access:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', look:'<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z"/>',
    lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    unlock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
    help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 1-1 1.7M12 17h.01"/>', out:'<path d="M15 4h4v16h-4M10 17l5-5-5-5M15 12H3"/>', eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'
  };
  function ico(k){ return '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[k] || "") + '</svg>'; }

  function renderRail(){
    var rail = $("#v3Rail"); if(!rail) return;
    var unlocked = !!state.pinUnlocked;
    rail.innerHTML = '<div class="v3-rl">Console</div>' +
      OPS.map(function(p){
        return '<button type="button" class="v3-ri' + (state.page === p.id ? " on" : "") + '" data-go="' + p.id + '">' + ico(p.id) + '<span>' + esc(p.label) + '</span>' +
          (p.id === "alarms" ? '<span class="v3-badge" id="v3RailAl">0</span>' : "") + '</button>';
      }).join("") +
      '<div class="v3-rfoot">' +
        (unlocked ? '<button type="button" class="v3-ri" data-act="lock-admin">' + ico("lock") + '<span>Lock Admin</span></button><div class="v3-lock" id="v3Lock"></div>' : "") +
        '<button type="button" class="v3-ri" data-act="help">' + ico("help") + '<span>Help & limits</span></button>' +
      '</div>';
    syncAlarmCount();
  }

  function renderMenu(){
    var m = $("#v3Menu"); if(!m) return;
    var light = body.classList.contains("light-theme");
    var empTxt = (($("#operatorEmpId") || {}).textContent || (($("#operatorDisplay") || {}).textContent || "")).trim();
    var items = [];
    items.push('<div class="v3-mh">Console' + (empTxt ? " · " + esc(empTxt) : "") + '<br><span id="v3MenuSync">' + esc(($("#syncHealthChip") || {}).textContent || "") + '</span></div>');
    items.push(state.pinUnlocked ? ['open-admin', "Admin Settings (Unlocked)"] : ['unlock-admin', "Admin Settings (PIN)"]);
    if(state.pinUnlocked) items.push(['lock-admin', "Lock Admin"]);
    items.push(['notif', ($("#notifyToggleBtn") || {}).textContent || "Notifications"]);
    items.push(['sound', ($("#alarmSoundToggleBtn") || {}).textContent || "Alarm sound"]);
    items.push(['brief', "Print shift brief"]);
    items.push(['theme', light ? "Switch to dark theme" : "Switch to light theme"]);
    if($("#installAppBtn") && $("#installAppBtn").offsetParent !== null) items.push(['install', "Install app"]);
    items.push(['pwd', "Change password"]);
    items.push(['logout', "Sign out"]);
    m.innerHTML = items.map(function(it){ return typeof it === "string" ? it : '<button type="button" data-m="' + it[0] + '">' + esc(String(it[1]).replace(/^[^\w]+/, "").trim()) + '</button>'; }).join("");
  }

  function openPinModal(onUnlocked){
    var w = $("#v3PinModal");
    if(!w){
      w = document.createElement("div");
      w.id = "v3PinModal";
      w.innerHTML =
        '<div class="v3-pin-dlg" role="dialog" aria-modal="true" aria-labelledby="v3PinTitle">' +
          '<div class="v3-ch"><h3 id="v3PinTitle">Admin Settings — Enter PIN</h3><span class="v3-sp"></span><button type="button" class="v3-btn" id="v3PinCancel">Cancel</button></div>' +
          '<p class="v3-mu s" style="margin:6px 0 14px">Enter the 6-digit Admin PIN to unlock Engineering &amp; Admin settings inside Console.</p>' +
          '<form id="v3PinForm" autocomplete="off">' +
            '<input id="v3PinInput" class="v3-pin-input" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="• • • • • •" autocomplete="one-time-code" required />' +
            '<div id="v3PinErr" class="v3-pin-err"></div>' +
            '<div class="v3-row" style="margin-top:14px;justify-content:flex-end">' +
              '<button type="submit" class="v3-btn v3-p" id="v3PinSubmit">Unlock Admin</button>' +
            '</div>' +
          '</form>' +
        '</div>';
      body.appendChild(w);
      w.addEventListener("click", function(ev){ if(ev.target === w) w.classList.remove("open"); });
      $("#v3PinCancel").addEventListener("click", function(){ w.classList.remove("open"); });
      $("#v3PinInput").addEventListener("input", function(){
        this.value = this.value.replace(/\D/g, "").slice(0, 6);
        var er = $("#v3PinErr"); if(er) er.textContent = "";
      });
    }
    var form = $("#v3PinForm"), inp = $("#v3PinInput"), err = $("#v3PinErr");
    if(inp) inp.value = "";
    if(err) err.textContent = "";
    form.onsubmit = function(ev){
      ev.preventDefault();
      var code = (inp.value || "").trim();
      if(code.length !== 6){ err.textContent = "Please enter a 6-digit PIN."; inp.focus(); return; }
      sha256Hex(code).then(function(h){
        if(h && h === pinHashCache){
          state.pinUnlocked = true;
          lastActivity = Date.now();
          try{ sessionStorage.setItem("v3:pinUnlocked", "1"); }catch(e){}
          w.classList.remove("open");
          renderRail();
          tick();
          if(typeof onUnlocked === "function") onUnlocked();
        } else {
          err.textContent = "Incorrect PIN. Please try again.";
          inp.value = "";
          inp.focus();
        }
      });
    };
    w.classList.add("open");
    setTimeout(function(){ if(inp) inp.focus(); }, 40);
  }

  function lockAdmin(){
    state.pinUnlocked = false;
    try{ sessionStorage.removeItem("v3:pinUnlocked"); }catch(e){}
    if(state.page === "admin"){
      restoreAll();
      var a = $("#v3Admin"); if(a) a.innerHTML = "";
      body.classList.remove("v3-admin");
      setBodyMode("operator");
      go2(store("page") || "overview", store("sub") || "");
    } else {
      body.classList.remove("v3-admin");
      setBodyMode("operator");
      renderRail();
    }
    tick();
  }

  function bindShell(){
    document.addEventListener("click", function(e){
      var go = e.target.closest && e.target.closest("[data-go]");
      if(go){
        e.preventDefault();
        var target = go.getAttribute("data-go");
        if(target === "admin"){
          if(state.pinUnlocked) goAdmin(store("adm") || state.admPage, store("admsub") || "");
          else openPinModal(function(){ goAdmin(store("adm") || state.admPage, store("admsub") || ""); });
        } else {
          go2(target);
        }
        return;
      }
      var adm = e.target.closest && e.target.closest("[data-adm]");
      if(adm){ e.preventDefault(); goAdmin(adm.getAttribute("data-adm")); return; }
      var sub = e.target.closest && e.target.closest("[data-sub]");
      if(sub){ e.preventDefault(); if(state.page === "admin") goAdmin(state.admPage, sub.getAttribute("data-sub")); else go2(state.page, sub.getAttribute("data-sub")); return; }
      var act = e.target.closest && e.target.closest("[data-act]");
      if(act){
        var a = act.getAttribute("data-act");
        if(a === "lock-admin"){ lockAdmin(); }
        else if(a === "logout"){ call("logout"); }
        else if(a === "help"){ openHelp(); }
        else if(a === "go-advisor"){ go2("advisor"); }
        else if(a === "go-log"){ go2("log", "tst"); }
        else if(a === "go-tube"){ go2("analytics", "tube"); }
        else if(a === "go-jobs"){ go2("jobs"); }
        else if(a === "chamber"){ setChamber(act.getAttribute("data-v")); }
        return;
      }
      var mi = e.target.closest && e.target.closest("#v3Menu [data-m]");
      if(mi){
        var k = mi.getAttribute("data-m");
        $("#v3Menu").classList.remove("open");
        if(k === "notif") call("toggleNotifications");
        else if(k === "sound") call("toggleAlarmSound");
        else if(k === "brief") printBrief();
        else if(k === "theme") { call("toggleTheme", body.classList.contains("light-theme")); try{ localStorage.setItem("v3-theme-chosen", "1"); }catch(_){} }
        else if(k === "install") { var ib = $("#installAppBtn"); if(ib) ib.click(); }
        else if(k === "pwd") call("showChangePasswordModal");
        else if(k === "open-admin") goAdmin(store("adm") || state.admPage, store("admsub") || "");
        else if(k === "unlock-admin") openPinModal(function(){ goAdmin(store("adm") || state.admPage, store("admsub") || ""); });
        else if(k === "lock-admin") lockAdmin();
        else if(k === "logout") call("logout");
        return;
      }
      if(e.target.closest && e.target.closest("#v3UserBtn")){ renderMenu(); $("#v3Menu").classList.toggle("open"); return; }
      if(!(e.target.closest && e.target.closest(".v3-um"))){ var mm = $("#v3Menu"); if(mm) mm.classList.remove("open"); }
    });
    $("#v3Live").addEventListener("click", function(){ call("handleGlobalRefreshClick"); });
    $("#v3Bell").addEventListener("click", function(){ go2("alarms"); });
    $("#v3Save").addEventListener("click", saveShiftLog);
    $("#v3Discard").addEventListener("click", function(){ call("clearTempData"); state.tstDirty = false; syncActBar(); });
    $("#v3PvExit").addEventListener("click", function(){ state.preview = false; syncRole(); });
    var tst = $("#tab-tempdata .td-entry-layout");
    if(tst) tst.addEventListener("input", function(){ state.tstDirty = true; syncActBar(); });
    var tip = $("#tip-damage-panel");
    if(tip){ tip.addEventListener("input", function(){ state.tipDirty = true; syncActBar(); }); tip.addEventListener("change", function(){ state.tipDirty = true; syncActBar(); }); }
    ["mousemove","keydown","click","scroll"].forEach(function(ev){ window.addEventListener(ev, function(){ lastActivity = Date.now(); }, { passive:true }); });
    var tabPanel = $("#tab-tempdata");
    if(tabPanel) tabPanel.addEventListener("keydown", function(e){
      if(e.key !== "Enter" || !e.target || e.target.tagName !== "INPUT") return;
      var ins = $$('.td-entry-layout input:not([disabled]):not([type="hidden"])', tabPanel).filter(function(i){ return i.offsetParent !== null; });
      var i = ins.indexOf(e.target);
      if(i >= 0 && i + 1 < ins.length){ e.preventDefault(); ins[i + 1].focus(); if(ins[i + 1].select) ins[i + 1].select(); }
    });
  }

  /* ---------- routing ---------- */
  function activeTab(){ var p = $(".tab-panel.tab-active"); return p ? p.id.replace(/^tab-/, "") : ""; }
  function ensureTab(t){ if(t && activeTab() !== t) call("switchTab", t); }

  function go2(page, sub){
    if(state.page === "admin"){
      restoreAll();
      var a = $("#v3Admin"); if(a) a.innerHTML = "";
      body.classList.remove("v3-admin");
      setBodyMode("operator");
    }
    var p = findPage(OPS, page);
    state.page = p.id;
    state.sub = p.subs ? (sub && p.subs.some(function(s){ return s[0] === sub; }) ? sub : p.subs[0][0]) : "";
    store("page", state.page); store("sub", state.sub);
    var tab = p.tab;
    if(p.subs) p.subs.forEach(function(s){ if(s[0] === state.sub) tab = s[2]; });
    body.setAttribute("data-v3-page", state.page);
    body.setAttribute("data-v3-sub", state.sub);
    ensureTab(tab);
    if((p.id === "perf" || p.id === "analytics") && tab === "reformerdash") setTimeout(function(){ call("switchReformerDashTab", state.sub); }, 30);
    renderHead(p, state.sub);
    renderRail();
    syncActBar();
    if(p.id === "overview") setTimeout(renderOverview, 60);
    setTimeout(tidyText, 120);
    window.scrollTo(0, 0);
  }

  function goAdmin(page, sub){
    if(!state.pinUnlocked){ openPinModal(function(){ goAdmin(page, sub); }); return; }
    state.page = "admin";
    var p = findPage(ADM, page);
    state.admPage = p.id;
    state.admSub = p.subs ? (sub && p.subs.some(function(s){ return s[0] === sub; }) ? sub : p.subs[0][0]) : "";
    store("adm", state.admPage); store("admsub", state.admSub);
    body.classList.add("v3-admin");
    setBodyMode("admin");
    body.setAttribute("data-v3-page", "admin");
    body.setAttribute("data-v3-adm", state.admPage);
    body.setAttribute("data-v3-admsub", state.admSub);
    var tab = p.tab || "";
    if(p.subs) p.subs.forEach(function(s){ if(s[0] === state.admSub) tab = s[2]; });
    if(tab) ensureTab(tab);
    if(p.rd) setTimeout(function(){ call("switchReformerDashTab", p.rd); }, 40);
    renderHead(p, state.admSub, true);
    renderAdmin();
    renderRail();
    syncActBar();
    window.scrollTo(0, 0);
  }

  var logMoved = [];
  function moveLogNode(el, slot){
    if(!el || !slot || el.parentNode === slot) return;
    var ph = document.createComment("v3-log-restore");
    el.parentNode.insertBefore(ph, el);
    logMoved.push({ el:el, ph:ph });
    slot.appendChild(el);
  }
  function restoreLogBar(){
    while(logMoved.length){
      var m = logMoved.pop();
      try{ if(m.ph && m.ph.parentNode){ m.ph.parentNode.insertBefore(m.el, m.ph); m.ph.remove(); } }catch(e){}
    }
  }

  function syncHistoryFilters(){
    var bar = $("#v3HistBar .td-saved-filter-bar") || $("#td-saved-entries-panel .td-saved-filter-bar");
    if(!bar) return;
    var sh = bar.querySelector("[data-saved-filter-shift]");
    var dt = bar.querySelector("[data-saved-filter-date]");
    var bSh = $("#burner-history-shift"), bDt = $("#burner-history-date");
    if(sh && bSh && bSh.value !== sh.value){
      bSh.value = sh.value;
      call("setBurnerHistoryShiftFilter", sh.value);
    }
    if(dt && bDt && bDt.value !== dt.value){
      bDt.value = dt.value;
      call("setBurnerHistoryFilterFromControls", bDt);
    }
  }

  function renderHead(p, sub, isAdmView){
    var h = $("#v3Head"); if(!h) return;
    restoreLogBar();
    if(isAdmView){
      var admTabs = '<div class="v3-tabs" role="tablist">' + ADM.map(function(ap){
        return '<button type="button" role="tab" class="' + (ap.id === p.id ? "on" : "") + '" data-adm="' + ap.id + '">' + esc(ap.label) + '</button>';
      }).join("") + '</div>';
      var subTabs = p.subs ? '<div class="v3-tabs v3-tabs-sub" role="tablist">' + p.subs.map(function(s){
        return '<button type="button" role="tab" class="' + (s[0] === sub ? "on" : "") + '" data-sub="' + s[0] + '">' + esc(s[1]) + '</button>';
      }).join("") + '</div>' : "";
      h.innerHTML = '<div class="v3-ph"><div class="v3-ph-t"><h1>Admin Settings · ' + esc(p.label) + '</h1><p>' + esc(p.desc) + '</p></div><span class="v3-sp"></span>' +
        '<button type="button" class="v3-btn" data-act="lock-admin">' + ico("lock") + ' Lock Admin</button></div>' + admTabs + subTabs;
      return;
    }
    var right = p.id === "log" ? '<div id="v3LogBar" class="v3-logbar"></div>' : "";
    h.innerHTML = '<div class="v3-ph"><div class="v3-ph-t"><h1>' + esc(p.label) + '</h1><p>' + esc(p.desc) + '</p></div><span class="v3-sp"></span>' + right + '</div>' +
      (p.subs ? '<div class="v3-tabs" role="tablist">' + p.subs.map(function(s){ return '<button type="button" role="tab" class="' + (s[0] === sub ? "on" : "") + '" data-sub="' + s[0] + '">' + esc(s[1]) + '</button>'; }).join("") + '</div>' : "");
    if(p.id === "log"){
      var slot = $("#v3LogBar");
      var shiftSel = $("#td-shift"), dtInp = $("#td-datetime");
      if(shiftSel && shiftSel.closest(".td-toolbar-pill")) moveLogNode(shiftSel.closest(".td-toolbar-pill"), slot);
      if(dtInp && dtInp.closest(".td-toolbar-pill")) moveLogNode(dtInp.closest(".td-toolbar-pill"), slot);
      moveLogNode($("#v3ActPill"), slot);
      moveLogNode($("#v3Discard"), slot);
      moveLogNode($("#v3Save"), slot);
    }
  }

  /* ---------- overview ---------- */
  function tagVal(tag){
    try{
      var m = window.tdPlantLatestByTag;
      if(!m || typeof m.get !== "function") return null;
      var r = m.get(tag) || m.get("DEMO__" + tag);
      var v = r ? Number(r.value) : NaN;
      return isFinite(v) ? v : null;
    }catch(e){ return null; }
  }
  function fmt(v, d){ return v == null ? "—" : Number(v).toLocaleString("en-IN", { minimumFractionDigits:d, maximumFractionDigits:d }); }
  function latestSurvey(){
    var list = (Array.isArray(window.tempDataEntries) && window.tempDataEntries.length) ? window.tempDataEntries : null;
    if(!list){ try{ list = JSON.parse(localStorage.getItem("tempDataEntries") || "[]"); }catch(e){ list = []; } }
    var best = null;
    (list || []).forEach(function(e){ if(e && e.dt && (!best || String(e.dt) > String(best.dt))) best = e; });
    return best;
  }
  function peakTst(e){
    if(!e || !e.peepHoles) return null;
    var names = { "ab-bot":"AB bottom", "cd-bot":"CD bottom", "ab-top":"AB top", "cd-top":"CD top" }, pk = null;
    Object.keys(names).forEach(function(k){
      (e.peepHoles[k] || []).forEach(function(v, i){ var n = Number(v); if(v !== "" && isFinite(n) && n > 300 && (!pk || n > pk.v)) pk = { v:n, where:names[k] + " PH" + (i + 1) }; });
    });
    return pk;
  }
  function hguMode(){ try{ return String(window.REFORMER_DASH_HGU_MODE || localStorage.getItem("refdashHguMode") || "naphtha").toLowerCase(); }catch(e){ return "naphtha"; } }

  function tile(l, v, u, pct, hint, level){
    return '<div class="v3-k' + (level ? " " + level : "") + '"><div class="l">' + (level ? '<i class="d"></i>' : "") + esc(l) + '</div><div class="v num">' + v + '<small>' + esc(u) + '</small></div>' +
      '<div class="lim"><b style="width:' + Math.max(2, Math.min(100, pct || 0)) + '%"></b></div><div class="h">' + esc(hint) + '</div></div>';
  }

  function renderOverview(){
    var ov = $("#v3Overview"); if(!ov) return;
    var feed = tagVal("GJA.2041fic2405.pv"), mode = hguMode().indexOf("ng") === 0 ? "ng" : "naphtha";
    var load = feed != null ? feed / (mode === "ng" ? 24485 : 26636) * 100 : null;
    var ab = tagVal("GJA.2041ti2503b.pv"), cd = tagVal("GJA.2041ti2503c.pv");
    var flue = tagVal("GJA.2041ti2408.pv"), slip = tagVal("GJA.2041ai2901.pv"), bed = tagVal("GJA.2041ti2412.pv");
    var nap = tagVal("GJA.2041fi6301.pv"), ng = tagVal("GJA.2041fic6311.pv");
    if(nap != null) nap = nap - 500;
    var airFlow = tagVal("GJA.2041fi2301.pv"), procSteam = tagVal("GJA.2041fic2402.pv");
    var stackT = tagVal("GJA.2041ti2302.pv"), airInT = tagVal("GJA.2041tic2308.pv");
    var scLive = (procSteam != null && feed != null && feed > 1000)
      ? (procSteam / 18.015) / ((feed * (mode === "ng" ? 0.75 : 0.848)) / 12.011)
      : null;
    var sv = latestSurvey(), pk = peakTst(sv);
    var lvT = pk ? (pk.v >= 970 ? "c" : pk.v >= 950 ? "w" : "") : "";
    var lvC = function(v){ return v == null ? "" : v >= 900 ? "c" : v >= 890 ? "w" : ""; };
    var lvF = flue == null ? "" : flue >= 1110 ? "c" : flue >= 1090 ? "w" : "";
    var lvB = bed == null ? "" : bed < 485 ? "c" : bed < 488 ? "w" : "";
    var kp = '<div class="v3-kpis">' +
      tile("HGU load", fmt(load, 1), "%", load, "Feed " + fmt(feed, 0) + " kg/h" + (scLive != null ? " · S/C " + fmt(scLive, 2) : " · " + (mode === "ng" ? "NG" : "Naphtha")), "") +
      tile("COT AB", fmt(ab, 1), "°C", ab ? (ab - 800) / 1 : 0, "Limit 900", lvC(ab)) +
      tile("COT CD", fmt(cd, 1), "°C", cd ? (cd - 800) / 1 : 0, "Limit 900" + (ab != null && cd != null ? " · Δ " + fmt(Math.abs(ab - cd), 1) : ""), lvC(cd)) +
      tile("Peak TST", pk ? fmt(pk.v, 0) : "—", "°C", pk ? (pk.v - 850) / 1.2 : 0, pk ? pk.where + " · watch 950 · limit 970" : "No survey yet", lvT) +
      tile("Flue gas exit", fmt(flue, 1), "°C", flue ? flue / 11.1 : 0, "Limit 1110" + (stackT != null ? " · Stack " + fmt(stackT, 0) + " °C" : ""), lvF) +
      tile("CH₄ slip", fmt(slip, 2), "%", slip ? slip / 4 * 100 : 0, "Design 2.3" + (procSteam != null ? " · Steam " + fmt(procSteam / 1000, 1) + " t/h" : ""), "") +
      tile("Pre-ref bed", fmt(bed, 0), "°C", bed ? (bed - 460) / 0.6 : 0, "Min 485" + (airInT != null ? " · Air " + fmt(airInT, 0) + " °C" : ""), lvB) +
      tile("Fuel naphtha", fmt(nap, 0), "kg/h", nap ? nap / 60 : 0, "NG " + fmt(ng, 0) + " Nm³/h" + (airFlow != null ? " · Air " + fmt(airFlow / 1000, 0) + "k" : ""), "") +
      '</div>';
    var chamber = store("chamber") || "ab";
    var head = '<div class="v3-cubhead"><h3>Reformer walls</h3>' +
      '<div class="v3-seg">' + [["ab","AB chamber"],["cd","CD chamber"],["both","Both"]].map(function(c){ return '<button type="button" data-act="chamber" data-v="' + c[0] + '" class="' + (chamber === c[0] ? "on" : "") + '">' + c[1] + '</button>'; }).join("") + '</div>' +
      '<span class="v3-sp"></span><div class="v3-leg"><span><i style="background:#3B82F6"></i>Both</span><span><i style="background:#F59E0B"></i>NG</span><span><i style="background:#22C55E"></i>Off gas</span><span><i class="v3-off"></i>Closed</span></div></div>';
    if(!$("#v3Kpis")){
      ov.innerHTML = '<div id="v3Kpis"></div><div id="v3DayOne" class="hgu-panel"></div><div id="v3CubHead"></div><div id="v3FilterSlot"></div>';
      var flt = $("#tab-cuboidstack .csr5-filter");
      if(flt) $("#v3FilterSlot").appendChild(flt);
    }
    $("#v3Kpis").innerHTML = kp;
    var dayOne=$("#v3DayOne");
    if(dayOne && window.HGU && window.HGU.view){
      try{dayOne.innerHTML=window.HGU.view.dashboard();}
      catch(reportError){dayOne.textContent="Historical performance unavailable. Check survey data.";}
    }
    $("#v3CubHead").innerHTML = head;
    setChamber(chamber, true);
    renderOvCards(sv);
  }

  function setChamber(c, quiet){
    store("chamber", c);
    body.setAttribute("data-v3-chamber", c);
    $$("#v3Overview [data-act=chamber]").forEach(function(b){ b.classList.toggle("on", b.getAttribute("data-v") === c); });
    if(!quiet) setTimeout(function(){ call("scheduleCuboidFrameDataPush", 20, false); }, 40);
  }

  function renderOvCards(sv){
    var el = $("#v3OvCards"); if(!el) return;
    var rawNodes = [];
    $$("#stack-adjustment-list > *").forEach(function(n){
      if(n.classList.contains("au-cols")){
        Array.prototype.slice.call(n.querySelectorAll(".au-col")).forEach(function(c){ rawNodes.push(c); });
      } else {
        rawNodes.push(n);
      }
    });
    var items = rawNodes.filter(function(n){
      if(n.classList.contains("hm-adjust-empty") || n.classList.contains("au-notes")) return false;
      var t = (n.textContent || "").replace(/\s+/g, " ").trim();
      return t && !/^(then|next|after|or|and)$/i.test(t) && !/^Do the cuts and takes together/i.test(t);
    }).slice(0, 3);
    var acts = items.length ? items.map(function(n, i){
      var tbl = n.querySelector("table");
      var sum = n.querySelector("summary, .au-sec-t, .au-cut-h, h4, h3, strong");
      var title = "";
      if(sum){
        title = (sum.textContent || "").replace(/^\s*[▼▶▾▸▲•·]+\s*/, "").replace(/\s+/g, " ").trim();
      } else if(tbl){
        var clone = n.cloneNode(true);
        Array.prototype.slice.call(clone.querySelectorAll("table")).forEach(function(t){ t.remove(); });
        title = (clone.textContent || "").replace(/^\s*[▼▶▾▸▲•·]+\s*/, "").replace(/\s+/g, " ").trim();
      } else {
        title = (n.textContent || "").replace(/^\s*[▼▶▾▸▲•·]+\s*/, "").replace(/\s+/g, " ").trim();
      }
      var rows = tbl ? Array.prototype.slice.call(tbl.querySelectorAll("tbody tr")).slice(0, 2).map(function(tr){
        var tds = Array.prototype.slice.call(tr.querySelectorAll("td")).map(function(td){ return (td.textContent || "").replace(/\s+/g, " ").trim(); }).filter(function(x){ return x && x !== "—" && x !== "-"; });
        return tds.slice(0, 2).join(" · ");
      }).filter(Boolean) : [];
      var sub = rows.length ? '<div class="v3-mu s v3-mv-sub">' + esc(rows.join("  |  ")) + '</div>' : '';
      return '<div class="v3-mv"><span class="n">' + (i + 1) + '</span><div class="v3-mv-body"><div class="b v3-mv-t">' + esc(title) + '</div>' + sub + '</div></div>';
    }).join("")
      : '<p class="v3-mu">' + esc((($("#stack-adjustment-list") || {}).textContent || "No moves yet. Reformer Advisor runs every 15 minutes.").replace(/\s+/g, " ").trim()) + '</p>';
    var tl = $$("#tluMain .tlu-t > div");
    var tval = function(i){ var d = tl[i]; return d ? { b:((d.querySelector("b") || {}).textContent || "—").replace(/\s*used$/i, ""), i:(d.querySelector("i") || {}).textContent || "" } : { b:"—", i:"" }; };
    var t0 = tval(0), t1 = tval(1);
    var savedAt = sv && sv.dt ? String(sv.dt).replace("T", " ") : "";
    var si = shiftInfo();
    var thisShift = sv && sv.shift === si.name && String(sv.dt).slice(0, 10) === new Date(Date.now() + (330 + new Date().getTimezoneOffset()) * 60000 - (si.name === "Night" && new Date().getHours() < 6 ? 86400000 : 0)).toISOString().slice(0, 10);
    var burnerDirty = typeof window.hasBurnerPendingChanges === "function" && window.hasBurnerPendingChanges();
    var openJobs = 0;
    try{ (JSON.parse(localStorage.getItem("jobsReformerData") || localStorage.getItem("jobsReformerJobs") || "[]") || []).forEach(function(j){ if(j && j.status !== "done" && j.status !== "Done") openJobs++; }); }catch(e){}
    el.innerHTML =
      '<div class="v3-card"><div class="v3-ch"><h3>Shift actions</h3><span class="v3-sp"></span><button type="button" class="v3-link" data-act="go-advisor">Open Reformer Advisor →</button></div>' + acts + '</div>' +
      '<div class="v3-card"><div class="v3-ch"><h3>Tube life used</h3><span class="v3-sp"></span><button type="button" class="v3-link" data-act="go-tube">Details →</button></div>' +
        '<div class="v3-two"><div><div class="v3-mu s">Worst tube (h life / op. h)</div><div class="num big">' + esc(t0.b) + '</div><div class="v3-mu s">' + esc(t0.i) + '</div></div>' +
        '<div><div class="v3-mu s">Design life used</div><div class="num big">' + esc(t1.b) + '</div><div class="v3-mu s">' + esc(t1.i) + '</div></div></div></div>' +
      '<div class="v3-card"><div class="v3-ch"><h3>This shift</h3><span class="v3-sp"></span><button type="button" class="v3-link" data-act="go-log">Open shift log →</button></div>' +
        '<table class="v3-t"><tr><td>TST survey</td><td class="r">' + (thisShift ? '<span class="v3-pill v3-ok">Saved ' + esc(savedAt.slice(11, 16)) + '</span>' : '<span class="v3-pill v3-w">Not saved yet</span>') + '</td></tr>' +
        '<tr><td>Burner state</td><td class="r">' + (burnerDirty ? '<span class="v3-pill v3-w">Changes not saved</span>' : '<span class="v3-pill">No pending changes</span>') + '</td></tr>' +
        '<tr><td>Last survey</td><td class="r num">' + esc(savedAt || "—") + '</td></tr>' +
        '<tr><td>Open jobs</td><td class="r"><button type="button" class="v3-link" data-act="go-jobs">' + (openJobs ? openJobs + " open" : "View") + '</button></td></tr></table></div>';
  }

  /* ---------- shift log save ---------- */
  function cleaningDirty(){ try{ return Object.keys(window.cleaningPending || {}).some(function(w){ return Object.keys(window.cleaningPending[w] || {}).length > 0; }); }catch(e){ return false; } }
  function burnerDirty(){ return typeof window.hasBurnerPendingChanges === "function" && !!window.hasBurnerPendingChanges(); }
  function tstHasValues(){ return $$("#tab-tempdata .td-entry-layout input").some(function(i){ return /^td-ph-/.test(i.id) && String(i.value || "").trim() !== ""; }); }
  function syncActBar(){
    body.classList.toggle("v3-has-act", false);
    var parts = [];
    var t = tstHasValues() && state.tstDirty, b = burnerDirty(), c = cleaningDirty(), tp = state.tipDirty;
    if(t) parts.push("TST survey entered");
    if(b) parts.push("burner changes");
    if(c) parts.push("cleaning dates");
    if(tp) parts.push("tip log edits");
    var txt = $("#v3ActTxt"), pill = $("#v3ActPill");
    if(txt) txt.textContent = parts.length ? parts.join(" · ") : "Nothing to save yet.";
    if(pill){ pill.textContent = parts.length ? "Unsaved" : "No edits"; pill.className = "v3-pill " + (parts.length ? "v3-w" : ""); pill.title = parts.length ? parts.join(" · ") : "No pending edits. Check sync status for uploads."; }
    var d = $("#v3Discard"); if(d) d.style.display = state.sub === "tst" ? "" : "none";
  }
  async function saveShiftLog(){
    var btn = $("#v3Save"); if(btn){ btn.disabled = true; btn.textContent = "Saving…"; }
    try{
      var hadTip = state.tipDirty;
      if(hadTip){
        if(!call("saveTipData", true)) throw new Error("Tip log save failed");
        state.tipDirty = false;
      }
      if(tstHasValues()){
        await call("saveTempData");
        state.tstDirty = tstHasValues();
      } else if(burnerDirty() || cleaningDirty()){
        await call("exportToExcel");
      } else if(hadTip){
        call("showSaveActionToast", "✓ Tip log saved locally");
      } else {
        call("showToast", "No changes to save.");
      }
    }catch(e){
      console.warn("[v3] save", e);
      call("showSaveActionToast", "Save failed. Check the shift log and retry.");
    }
    if(btn){ btn.disabled = false; btn.textContent = "Save shift log"; }
    syncActBar();
  }

  /* ---------- admin console ---------- */
  function moveInto(el, slot){
    if(!el || !slot || el.parentNode === slot) return;
    var ph = document.createComment("v3-restore");
    el.parentNode.insertBefore(ph, el);
    moved.push({ el:el, ph:ph, open: el.tagName === "DETAILS" ? el.open : null });
    slot.appendChild(el);
    if(el.tagName === "DETAILS") el.open = true;
  }
  function restoreAll(){
    restoreLogBar();
    while(moved.length){
      var m = moved.pop();
      try{ if(m.ph.parentNode){ m.ph.parentNode.insertBefore(m.el, m.ph); m.ph.parentNode.removeChild(m.ph); } if(m.open !== null) m.el.open = m.open; }catch(e){}
    }
  }
  function card(title, sub, inner, full){ return '<section class="v3-card' + (full ? " full" : "") + '"><div class="v3-ch"><h3>' + esc(title) + '</h3></div>' + (sub ? '<p class="v3-mu s">' + esc(sub) + '</p>' : "") + inner + '</section>'; }

  function limitsRows(){
    var tl = {}; try{ tl = JSON.parse(localStorage.getItem("tube_life_inputs") || "{}") || {}; }catch(e){}
    var pr = {}; try{ pr = JSON.parse(localStorage.getItem("auraPricesV1") || "{}") || {}; }catch(e){}
    var rows = [
      ["Tube skin temperature (TST)", tl.tmtLimit || 970, "°C", "Hard", "Alarms, advisor, tube life", "Tube design basis"],
      ["TST watch line", 950, "°C", "Watch", "Amber marking on readings", "Fixed"],
      ["Coil outlet temperature (COT)", 900, "°C", "Hard", "Alarms, advisor", "Fixed in model"],
      ["Flue gas exit (TI-2408)", 1110, "°C", "Hard", "Alarms, advisor", "Fixed in model"],
      ["Pre-reformer bed minimum (TI-2412)", pr.bedMin || 485, "°C", "Hard", "Advisor", "Prices & limits form"],
      ["Off-gas tip pressure (PI-2501A)", pr.ogTipMax || 1.0, "kg/cm²g", "Hard", "Advisor (above = flaring)", "Prices & limits form"],
      ["Naphtha tip pressure (PI-2507A)", pr.napTipMax || "", "kg/cm²g", pr.napTipMax ? "Hard" : "Not set", "Advisor", "Prices & limits form"],
      ["NG tip pressure (PI-2504A)", pr.ngTipMax || "", "kg/cm²g", pr.ngTipMax ? "Hard" : "Not set", "Advisor", "Prices & limits form"],
      ["AB / CD COT gap", 12, "°C", "Soft", "Advisor", "Fixed in model"],
      ["Excess O₂ target", pr.o2t || 3.5, "%", "Target", "Advisor", "Prices & limits form"],
      ["Tube life alarm", tl.alarmUsed || 80, "% used", "Alarm", "Tube life", "Tube design basis"]
    ];
    return '<table class="v3-t"><thead><tr><th>Limit</th><th class="r">Value</th><th>Unit</th><th>Type</th><th>Used by</th><th>Set in</th></tr></thead><tbody>' +
      rows.map(function(r){ var cls = r[3] === "Hard" ? "v3-c" : r[3] === "Not set" ? "v3-w" : ""; return '<tr><td class="b">' + esc(r[0]) + '</td><td class="r num b">' + esc(r[1] === "" ? "—" : r[1]) + '</td><td>' + esc(r[2]) + '</td><td><span class="v3-pill ' + cls + '">' + esc(r[3]) + '</span></td><td>' + esc(r[4]) + '</td><td>' + esc(r[5]) + '</td></tr>'; }).join("") + '</tbody></table>';
  }

  var TAGS = [
    ["GJA.2041fic2405.pv","FIC-2405","Feed · HGU load","kg/h","÷ 26,636 naphtha / ÷ 24,485 NG"],
    ["GJA.2041ti2503b.pv","TI-2503B","COT AB","°C",""],["GJA.2041ti2503c.pv","TI-2503C","COT CD","°C",""],
    ["GJA.2041ti2408.pv","TI-2408","Flue gas exit","°C","Limit 1110"],["GJA.2041ai2401.pv","AI-2401","Excess O₂ analyser","%","Lab O₂ used for heat duty"],
    ["GJA.2041ai2901.pv","AI-2901","CH₄ slip","%",""],["GJA.2041fic2904.pv","FIC-2904","PSA-1 off gas","Nm³/h",""],["GJA.2041fic3009.pv","FIC-3009","PSA-2 off gas","Nm³/h","Uniformance kg/h label corrected · value unchanged"],
    ["GJA.2041fi6301.pv","FI-6301","Naphtha fuel","kg/h","Actual = value − 500"],["GJA.2041fic6311.pv","FIC-6311","NG fuel","Nm³/h",""],
    ["GJA.2041pi2501a.pv","PI-2501A","Off-gas tip pressure","kg/cm²g","≤ 1.0 (no flaring)"],
    ["GJA.2041pi2507a.pv","PI-2507A","Naphtha tip pressure","kg/cm²g","New in interface · limit not set"],
    ["GJA.2041pi2504a.pv","PI-2504A","NG tip pressure","kg/cm²g","New in interface · limit not set"],
    ["GJA.2041tic2411.pv","TIC-2411","Pre-reformer inlet","°C",""],["GJA.2041ti2412.pv","TI-2412","Pre-reformer outlet / bed","°C","Min 485"],
    ["GJA.2041fi2301.pv","FI-2301","Combustion air flow","Nm³/h","Soft-sensor O₂ & APH duty"],
    ["GJA.2041fic2402.pv","FIC-2402","Process steam flow","kg/h","Live Steam-to-Carbon (S/C)"],
    ["GJA.2041ti2302.pv","TI-2302","Flue gas stack temp","°C","True stack loss & overall eff."],
    ["GJA.2041tic2308.pv","TIC-2308","Combustion air inlet temp","°C","APH preheat recovery"]
  ];
  function tagsTable(){
    var m = window.tdPlantLatestByTag;
    return '<table class="v3-t"><thead><tr><th>Tag</th><th>Used as</th><th class="r">Value</th><th>Unit</th><th>Rule</th><th class="r">Age</th></tr></thead><tbody>' +
      TAGS.map(function(t){
        var r = m && m.get ? (m.get(t[0]) || m.get("DEMO__" + t[0])) : null;
        var age = "—", cls = "v3-w";
        if(r && (r.synced_at || r.pushed_at)){
          var mins = Math.round((Date.now() - new Date(r.synced_at || r.pushed_at).getTime()) / 60000);
          age = mins < 60 ? mins + " min" : mins < 2880 ? Math.round(mins / 60) + " h" : Math.round(mins / 1440) + " days";
          cls = mins <= 30 ? "v3-ok" : mins <= 180 ? "v3-w" : "v3-c";
        } else if(!r){ age = "No data"; }
        return '<tr><td class="num b">' + esc(t[1]) + '</td><td>' + esc(t[2]) + '</td><td class="r num">' + (r ? esc(fmt(r.value, 2)) : "—") + '</td><td>' + esc(t[3]) + '</td><td>' + esc(t[4]) + '</td><td class="r"><span class="v3-pill ' + cls + '">' + esc(age) + '</span></td></tr>';
      }).join("") + '</tbody></table>';
  }

  function renderAdmin(){
    var a = $("#v3Admin"); if(!a) return;
    restoreAll();
    var p = state.admPage, html = "";
    if(p === "limits"){
      html = '<div class="v3-grid2">' + card("Current limits", "Each limit, what it drives, and where it is set. Hard limits drive alarms and the advisor.", limitsRows(), true) +
        card("Prices, limits & tip pressures", "Fuel prices, O₂ target, bed minimum, retube cost and burner tip pressure limits used by the advisor.", '<div id="v3sPrices"></div>', true) + '</div>';
    } else if(p === "basis"){
      html = '<p class="v3-mu s v3-note">Edit the lab gas analysis, NCVs and the HGU load divisors below, then press Save fuel basis. After central sync, new calculations use the saved basis on every device. Frozen shifts retain their original inputs. Each gas must total 100 ± 0.05% by volume.</p>';
    } else if(p === "tube"){
      html = card("Tube design basis (creep)", "Paralloy H39 WM design inputs, TST limit, pressures and in-service date. Saved to the cloud and shared by all devices.", '<div id="v3sTube"></div>', true);
    } else if(p === "dcs"){
      html = card("Configured DCS tags", "Naphtha and NG tip pressure tags are now listed; their Excel push can be configured later.", tagsTable(), true) +
        '<p class="v3-mu s v3-note">Excel push and sync health:</p>';
    } else if(p === "fix"){
      if(state.admSub === "book"){
        html = card("Workbook", "Export the full workbook (burners, cleaning, TST, settings) or import one.", '<div class="v3-row"><button type="button" class="v3-btn" onclick="exportToExcel()">Export full workbook</button><button type="button" class="v3-btn" onclick="var i=document.getElementById(\'excelFile\');if(i)i.click();">Import workbook…</button></div>', true);
      } else {
        html = '<p class="v3-mu s v3-note">' + esc({ burner:"Pick a past shift in “Admin shift snapshot” to edit its burners, or copy the previous shift.", tst:"Back-date a survey, use the OCR engines, edit or delete saved surveys below.", clean:"Edit historical cleaning dates or clear cleaning records. Deletes cannot be undone." }[state.admSub] || "") + '</p>';
      }
    } else if(p === "model"){
      html = card("Ledger and model", "Recalculation saves a separate revision. All original shifts remain frozen.", '<div id="v3sRebuild" class="v3-row"></div><div id="v3sModel"></div>', true);
    } else if(p === "instr"){
      html = card("Shift instruction", "Shown at the top of every operator page until cleared.",
        '<div class="v3-form"><label>Title<input id="v3DirTitle" type="text" placeholder="e.g. Watch CD bottom PH 13–15"></label>' +
        '<label>Severity<select id="v3DirSev"><option value="info">Information</option><option value="caution">Caution</option><option value="mandatory">Mandatory</option></select></label>' +
        '<label class="full">Instruction<textarea id="v3DirBody" rows="3" placeholder="Clear instruction for the control room"></textarea></label></div>' +
        '<div class="v3-row"><button type="button" class="v3-btn v3-p" id="v3DirPub">Publish to operators</button><button type="button" class="v3-btn" id="v3DirClr">Clear instruction</button><span class="v3-mu s" id="v3DirSt"></span></div>', true);
    } else if(p === "access"){
      html = '<div class="v3-grid2">' +
        card("Admin PIN (6-digit)", "Change the 6-digit PIN that protects Admin Settings inside Console. Synced across all devices.",
          '<div class="v3-form">' +
            '<label>Current PIN<input id="v3PinCur" type="password" inputmode="numeric" maxlength="6" placeholder="6-digit PIN"></label>' +
            '<label>New 6-digit PIN<input id="v3PinNew" type="password" inputmode="numeric" maxlength="6" placeholder="6 digits"></label>' +
            '<label>Confirm new PIN<input id="v3PinCfg" type="password" inputmode="numeric" maxlength="6" placeholder="Repeat new PIN"></label>' +
          '</div>' +
          '<div class="v3-row"><button type="button" class="v3-btn v3-p" id="v3PinSaveBtn">Update Admin PIN</button><span class="v3-mu s" id="v3PinSaveSt"></span></div>') +
        card("Password", "Console login password and change-password OTP.", '<div class="v3-row"><button type="button" class="v3-btn" onclick="showChangePasswordModal()">Change password</button></div>') +
        card("Devices and alerts", "Signed-in plant devices, alarm sound and a test notification.", '<div class="v3-row"><button type="button" class="v3-btn" onclick="openDeviceLoginModal()">Login devices</button><button type="button" class="v3-btn" onclick="toggleAlarmSound()">Toggle alarm sound</button><button type="button" class="v3-btn" onclick="sendTestNotification()">Send test alert</button></div>') +
        card("Admin auto-lock", "Admin Settings automatically locks after " + IDLE_MIN + " minutes of inactivity (Console stays signed in).", '<div class="v3-mu" id="v3LockTxt"></div>') + '</div>';
    } else if(p === "look"){
      html = '<div class="v3-grid2">' + card("Theme", "Light is the default for everyone. Each person can switch in their own menu.", '<div class="v3-row"><button type="button" class="v3-btn" onclick="toggleTheme(false)">Light</button><button type="button" class="v3-btn" onclick="toggleTheme(true)">Dark</button></div>') +
        card("Burner icon style", "Flame style used on the wall drawing.", '<div id="v3sIcon"></div>') + '</div>';
    }
    a.innerHTML = html;
    var mv = function(sel, slot){ moveInto(typeof sel === "string" ? $(sel) : sel, $(slot)); };
    if(p === "limits") mv("#auraReformerWidget details.au-more", "#v3sPrices");
    if(p === "tube") mv("#tluDesign", "#v3sTube");
    if(p === "model"){ mv("#btnRebuildAuraLedgerV2", "#v3sRebuild"); window.HGU.view.admin($("#v3sModel")); }
    if(p === "look") mv("#hm-icon-picker", "#v3sIcon");
    if(p === "access"){
      var pbtn = $("#v3PinSaveBtn");
      if(pbtn) pbtn.onclick = function(){
        var cur = ($("#v3PinCur").value || "").trim(), nw = ($("#v3PinNew").value || "").trim(), cf = ($("#v3PinCfg").value || "").trim(), st = $("#v3PinSaveSt");
        if(!/^\d{6}$/.test(nw)){ st.textContent = "New PIN must be exactly 6 digits."; return; }
        if(nw !== cf){ st.textContent = "New PIN and confirmation do not match."; return; }
        st.textContent = "Verifying…";
        sha256Hex(cur).then(function(ch){
          if(ch !== pinHashCache){ st.textContent = "Current PIN is incorrect."; return; }
          return sha256Hex(nw).then(function(nh){
            st.textContent = "Saving…";
            return fetch("/api/sb/rest/v1/app_settings?on_conflict=key", {
              method:"POST", headers:{ "Content-Type":"application/json", "Prefer":"resolution=merge-duplicates" },
              body: JSON.stringify([{ key:PIN_KEY, value:{ hash:nh }, updated_at:new Date().toISOString() }])
            }).then(function(r){
              if(!r.ok) throw new Error("HTTP " + r.status);
              pinHashCache = nh;
              try{ localStorage.setItem("v3:adminPinHash", nh); }catch(e){}
              $("#v3PinCur").value = ""; $("#v3PinNew").value = ""; $("#v3PinCfg").value = "";
              st.textContent = "Admin PIN updated and synced.";
            });
          });
        }).catch(function(e){ st.textContent = "Could not save PIN: " + (e && e.message ? e.message : "error"); });
      };
    }
    if(p === "instr"){
      if(directive){ $("#v3DirTitle").value = directive.title || ""; $("#v3DirSev").value = directive.severity || "info"; $("#v3DirBody").value = directive.text || ""; }
      $("#v3DirPub").onclick = function(){ saveDirective(false); };
      $("#v3DirClr").onclick = function(){ saveDirective(true); };
    }
  }

  /* ---------- shift instruction ---------- */
  function renderDirective(){
    var el = $("#v3Dir"); if(!el) return;
    if(!directive || !directive.text){ el.className = ""; el.innerHTML = ""; return; }
    var sev = directive.severity || "info";
    el.className = "on sev-" + sev;
    el.innerHTML = '<b>' + (sev === "mandatory" ? "Mandatory instruction" : sev === "caution" ? "Shift caution" : "Shift instruction") + '</b><span>' +
      (directive.title ? esc(directive.title) + ". " : "") + esc(directive.text) + '</span><span class="v3-sp"></span><span class="v3-mu s">' + esc((directive.updatedBy || "Admin") + (directive.updatedAtIst ? " · " + directive.updatedAtIst : "")) + '</span>';
  }
  function fetchDirective(){
    fetch("/api/sb/rest/v1/app_settings?key=eq." + encodeURIComponent(DIR_KEY) + "&select=value,updated_at", { cache:"no-store" })
      .then(function(r){ return r.ok ? r.json() : []; })
      .then(function(rows){ if(Array.isArray(rows) && rows[0] && rows[0].value){ directive = rows[0].value; renderDirective(); } })
      .catch(function(){});
  }
  function saveDirective(clear){
    var st = $("#v3DirSt");
    var nowIst = new Date().toLocaleString("en-IN", { timeZone:"Asia/Kolkata", day:"2-digit", month:"short", hour:"2-digit", minute:"2-digit", hour12:false }) + " IST";
    var emp = (($("#operatorEmpId") || {}).textContent || "Admin").trim();
    var payload = clear ? { text:"", title:"", severity:"info", updatedBy:emp, updatedAtIst:nowIst }
      : { title:($("#v3DirTitle").value || "").trim(), severity:$("#v3DirSev").value || "info", text:($("#v3DirBody").value || "").trim(), updatedBy:emp, updatedAtIst:nowIst };
    if(!clear && !payload.text){ if(st) st.textContent = "Write the instruction first."; return; }
    if(st) st.textContent = "Saving…";
    fetch("/api/sb/rest/v1/app_settings?on_conflict=key", { method:"POST", headers:{ "Content-Type":"application/json", "Prefer":"resolution=merge-duplicates" },
      body: JSON.stringify([{ key:DIR_KEY, value:payload, updated_at:new Date().toISOString() }]) })
      .then(function(r){ if(!r.ok) throw new Error("HTTP " + r.status); directive = payload; renderDirective(); if(st) st.textContent = clear ? "Cleared." : "Published (" + nowIst + ")."; })
      .catch(function(e){ if(st) st.textContent = "Not saved: " + e.message + ". The database may not allow this key yet."; });
  }

  /* ---------- shift brief (print) ---------- */
  function printBrief(){
    var sh = $("#v3Print"); if(!sh) return;
    var si = shiftInfo(), sv = latestSurvey(), pk = peakTst(sv);
    var k = $$("#v3Overview .v3-k").map(function(t){ return '<div><span>' + esc((t.querySelector(".l") || {}).textContent) + '</span><b>' + esc((t.querySelector(".v") || {}).textContent) + '</b></div>'; }).join("");
    var moves = $$("#stack-adjustment-list > *").map(function(n){ return '<li>' + esc(n.textContent.replace(/\s+/g, " ").trim()) + '</li>'; }).join("");
    sh.innerHTML = '<h2>' + APP + ' · Shift handover brief</h2><p>' + esc(si.text) + ' · printed ' + esc(new Date().toLocaleString("en-IN", { timeZone:"Asia/Kolkata" })) + ' IST</p>' +
      (directive && directive.text ? '<h4>Shift instruction</h4><p>' + esc(directive.text) + '</p>' : "") +
      '<h4>Key values</h4><div class="g">' + k + '</div>' +
      '<h4>Latest TST survey</h4><p>' + (sv ? esc(String(sv.dt).replace("T", " ") + " · " + sv.shift + (pk ? " · peak " + pk.v + " °C at " + pk.where : "")) : "None") + '</p>' +
      '<h4>Reformer Advisor moves</h4>' + (moves ? '<ol>' + moves + '</ol>' : '<p>None</p>') +
      '<h4>Alarms</h4><p>' + esc((($("#headerAlarmDropdownMeta") || {}).textContent || "No active alarms").trim()) + '</p>';
    window.print();
  }

  function openHelp(){
    var w = $("#v3Help");
    if(!w){ w = document.createElement("div"); w.id = "v3Help"; body.appendChild(w); }
    w.innerHTML = '<div class="v3-dlg"><div class="v3-ch"><h3>Help & limits</h3><span class="v3-sp"></span><button type="button" class="v3-btn" onclick="this.closest(\'#v3Help\').classList.remove(\'open\')">Close</button></div>' +
      limitsRows() + '<p class="v3-mu s" style="margin-top:12px">Row 1 is the bottom row (process outlet). TST 950 °C is a watch line (amber); 970 °C is the hard limit (red). For support, contact the IT helpdesk listed on the login screen.</p></div>';
    w.classList.add("open");
  }

  /* ---------- live sync ---------- */
  function syncAlarmCount(){
    var n = 0;
    var src = $("#btab-alarm-count");
    if(src) n = parseInt(src.textContent, 10) || 0;
    if(!n){ var hb = $("#headerAlarmBtn"); if(hb){ var m = (hb.textContent || "").match(/(\d+)/); if(m) n = parseInt(m[1], 10) || 0; } }
    ["#v3BellN", "#v3RailAl"].forEach(function(s){ var b = $(s); if(b){ b.textContent = n; b.style.display = n ? "" : "none"; } });
  }
  function tick(){
    if(!body.classList.contains("v3")) return;
    var sh = $("#v3Shift"); if(sh) sh.textContent = shiftInfo().text;
    var chip = $("#syncHealthChip"), live = $("#v3Live");
    if(chip && live){
      var t = (chip.textContent || "").replace(/\s+/g, " ").trim();
      live.querySelector("span").textContent = t || "Live";
      var cls = chip.className || "";
      live.setAttribute("data-s", /error|offline|stale|fail/i.test(cls + t) ? "bad" : /sync|check/i.test(cls + t) ? "busy" : "ok");
    }
    var u = $("#v3UserTxt");
    if(u) u.textContent = state.pinUnlocked ? "Console · Admin 🔓" : "Console";
    syncAlarmCount();
    updateHeaderPulse();
    if(state.page === "log") syncActBar();
    if(state.pinUnlocked){
      var rem = Math.max(0, Math.ceil((IDLE_MIN * 60000 - (Date.now() - lastActivity)) / 60000));
      var lk = $("#v3Lock"); if(lk) lk.textContent = "Admin auto-lock in " + rem + " min";
      var lt = $("#v3LockTxt"); if(lt) lt.textContent = "Locks Admin Settings in " + rem + " min if idle.";
      if(Date.now() - lastActivity > IDLE_MIN * 60000){ lastActivity = Date.now(); lockAdmin(); }
    }
  }

  /* ---------- role ---------- */
  function syncRole(){
    if(state.page === "admin" && state.pinUnlocked){
      body.classList.add("v3-admin");
      setBodyMode("admin");
      goAdmin(store("adm") || state.admPage, store("admsub") || "");
    } else {
      restoreAll();
      var a = $("#v3Admin"); if(a) a.innerHTML = "";
      body.classList.remove("v3-admin");
      body.classList.remove("v3-preview");
      setBodyMode("operator");
      go2(store("page") || "overview", store("sub") || "");
    }
  }

  function tidyText(){
    /* Drop leading emoji from section titles, cards and buttons in the reused panels. */
    var rx = /^\s*[\u2190-\u2BFF\u2600-\u27BF\uD83C-\uDBFF\uDC00-\uDFFF\uFE0F\u200D]+\s*/;
    $$(".tab-panels h2, .tab-panels h3, .tab-panels .scada-panel-title, .tab-panels button, .tab-panels summary, .tab-panels .td-tst-trend-card-title, .tab-panels .td-entry-card > div:first-child, .tab-panels .td-plant-heading-title, .tab-panels .burner-history-title, #tip-damage-panel > div:first-child div, #tab-alarms .alarms-section p, #tab-alarms .alarms-section div").forEach(function(el){
      if(el.children.length){
        var fc = el.firstChild;
        if(fc && fc.nodeType === 3) fc.nodeValue = fc.nodeValue.replace(rx, "");
        return;
      }
      var t = el.textContent;
      var n = t.replace(rx, "");
      if(n !== t && n.trim()) el.textContent = n;
    });
    var s1 = $("#td-save-btn"); if(s1 && /SAVE/.test(s1.textContent)) s1.textContent = "Save TST only";
    var bLeg = $("#tab-burner .legend-item.li-B");
    if(bLeg && /\bFO\b/.test(bLeg.textContent)) bLeg.textContent = bLeg.textContent.replace(/\bFO\b/g, "Off gas");
    var auT = $("#auraReformerWidget .au-title");
    if(auT && auT.textContent.trim().toUpperCase() !== "REFORMER ADVISOR") auT.textContent = "REFORMER ADVISOR";
    var cs = $("#cleaning-log-summary-card .cleaning-subtitle");
    if(cs && /Select the date/i.test(cs.textContent)){
      cs.textContent = "Summary of cleaned burners across all 4 walls. To enter or update cleaning dates, open Shift Logs Entry → 3 · Cleaning & tips.";
    }
  }

  function wrapEdit(){
    if(window.__v3EditWrapped || typeof window.editTempEntry !== "function") return;
    window.__v3EditWrapped = true;
    var orig = window.editTempEntry;
    window.editTempEntry = function(){ var r = orig.apply(this, arguments); if(body.classList.contains("v3") && state.page !== "admin") go2("log", "tst"); state.tstDirty = true; return r; };
  }

  function loggedIn(){
    var ls = document.getElementById("loginScreen");
    return !ls || getComputedStyle(ls).display === "none";
  }
  var lastLoggedState = null;
  function apply(){
    var desktop = mq.matches;
    body.classList.toggle("v3", desktop);
    if(!desktop){
      restoreAll();
      document.documentElement.classList.remove("v3-booting","v3-boot-dark");
      return;
    }
    /* Always pre-build the native Console shell on desktop (even underneath #loginScreen)
       so signing in reveals the finished Console in 0 ms with zero legacy UI flash. */
    buildShell();
    if(!localStorage.getItem("v3-theme-chosen") && !body.classList.contains("light-theme")) call("toggleTheme", false);
    var isIn = loggedIn();
    lastLoggedState = isIn;
    if(isIn){
      tidyText();
      wrapEdit();
      syncRole();
      tick();
    }
    document.documentElement.classList.remove("v3-booting","v3-boot-dark");
  }

  function boot(){
    var logged = false;
    try{ logged = localStorage.getItem("scadaLoggedIn") === "true" || sessionStorage.getItem("scadaLoggedIn") === "true"; }catch(e){}
    apply();
    if(mq.addEventListener) mq.addEventListener("change", apply);
    fetchDirective();
    fetchPinHash();
    setInterval(tick, 3000); tick();
    setInterval(function(){ var c = $("#v3Clk"); if(c && body.classList.contains("v3")) c.textContent = istClockStr(); }, 1000);
    /* Instant MutationObserver on #loginScreen: 0 ms Console activation on Sign In */
    var lsEl = document.getElementById("loginScreen");
    if(lsEl){
      new MutationObserver(function(){
        var nowIn = loggedIn();
        if(nowIn !== lastLoggedState){
          lastLoggedState = nowIn;
          if(mq.matches && nowIn){
            tidyText();
            wrapEdit();
            syncRole();
            tick();
            setTimeout(function(){ if(state.page === "overview") renderOverview(); }, 120);
          }
        }
      }).observe(lsEl, { attributes:true, attributeFilter:["style","class","hidden"] });
    }
    setInterval(function(){ if(body.classList.contains("v3") && loggedIn() && state.page === "overview") renderOverview(); }, 30000);
    setInterval(function(){ if(body.classList.contains("v3") && loggedIn() && state.page === "admin" && state.admPage === "dcs"){ var t = $("#v3Admin .v3-card .v3-t"); if(t) t.outerHTML = tagsTable(); } }, 30000);
    var lastMode = body.getAttribute("data-user-mode");
    new MutationObserver(function(){
      if(internalModeSet) return;
      var m = body.getAttribute("data-user-mode");
      if(m !== lastMode){
        lastMode = m;
        if(body.classList.contains("v3") && state.page !== "admin" && m === "admin") setBodyMode("operator");
      }
    }).observe(body, { attributes:true, attributeFilter:["data-user-mode"] });
    [1500, 3500, 6500].forEach(function(ms){
      setTimeout(function(){ if(body.classList.contains("v3") && loggedIn()){ tidyText(); if(state.page === "overview") renderOverview(); } }, ms);
    });
    return logged;
  }

  window.v3Go = function(p, s){ go2(p, s); };
  window.v3GoAdmin = function(p, s){ goAdmin(p, s); };

  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
