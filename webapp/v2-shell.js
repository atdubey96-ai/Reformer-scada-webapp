/* ==========================================================================
   IndianOil HGU-3 Reformer SCADA — V2 Shell & Dedicated Admin Console
   Runs exclusively on /webapp/v2.html (body[data-v2-shell="1"]).
   Preserves 100% of existing index.html engines, 3D Cuboids, and mobile-v2.js.
   ========================================================================== */
(function(){
  "use strict";
  if(typeof window === "undefined" || !document.body || document.body.getAttribute("data-v2-shell") !== "1") return;
  if(window.__v2ShellInit) return;
  window.__v2ShellInit = true;

  var DIR_KEY = "kv:plantInstructionsV1";
  var IDLE_LIMIT_MIN = 15;
  var activeAdminTab = "limits";
  var previewOpMode = false;
  var lastAdminActivity = Date.now();
  var relocatedNodes = []; /* { el, placeholder, wasDetailsOpen } */
  var currentDirective = null;

  function esc(s){
    return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){
      return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c];
    });
  }
  function isDesktop(){ return window.innerWidth > 900; }
  function isAdminActive(){
    return document.body.getAttribute("data-user-mode") === "admin"
      || (typeof window.isAdminPortalSessionActive === "function" && window.isAdminPortalSessionActive());
  }

  /* ---------- 1. Header Utility Pills (Shift Brief, TV Mode, Classic Link) ---------- */
  function injectHeaderControls(){
    var right = document.getElementById("appMetaRight");
    if(!right || document.getElementById("v2ShiftBriefBtn")) return;

    var briefBtn = document.createElement("button");
    briefBtn.id = "v2ShiftBriefBtn";
    briefBtn.type = "button";
    briefBtn.className = "v2-hd-pill";
    briefBtn.innerHTML = "🖨 Shift Brief";
    briefBtn.title = "Generate 1-page printable Shift Handover & Management Brief";
    briefBtn.onclick = function(){ window.v2PrintShiftBrief(); };

    var tvBtn = document.createElement("button");
    tvBtn.id = "v2TvModeBtn";
    tvBtn.type = "button";
    tvBtn.className = "v2-hd-pill";
    tvBtn.innerHTML = "⛶ TV Mode";
    tvBtn.title = "Control-room fullscreen view (KPIs + 3D Cuboids)";
    tvBtn.onclick = function(){ toggleTvMode(); };

    var previewBadge = document.createElement("a");
    previewBadge.id = "v2ClassicLink";
    previewBadge.className = "v2-hd-badge";
    previewBadge.href = "./index.html";
    previewBadge.title = "You are previewing V2. Click to return to Classic /webapp/";
    previewBadge.textContent = "V2 Preview · Classic ↗";

    right.insertBefore(previewBadge, right.firstChild);
    right.insertBefore(tvBtn, previewBadge.nextSibling);
    right.insertBefore(briefBtn, tvBtn.nextSibling);

    if(!document.getElementById("v2TvExitBtn")){
      var exitBtn = document.createElement("button");
      exitBtn.id = "v2TvExitBtn";
      exitBtn.type = "button";
      exitBtn.textContent = "✕ Exit TV Mode (Esc)";
      exitBtn.onclick = function(){ toggleTvMode(false); };
      document.body.appendChild(exitBtn);
    }
  }

  function toggleTvMode(force){
    var next = typeof force === "boolean" ? force : !document.body.classList.contains("v2-tv-mode");
    document.body.classList.toggle("v2-tv-mode", next);
    if(next && typeof window.switchTab === "function") window.switchTab("cuboidstack");
    try{
      if(next && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function(){});
      else if(!next && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function(){});
    }catch(e){}
  }
  document.addEventListener("keydown", function(e){
    if(e.key === "Escape" && document.body.classList.contains("v2-tv-mode")) toggleTvMode(false);
  });

  /* ---------- 2. Offline Strip + Pinned Directive Banner + Read-Only Preview Bar ---------- */
  function injectTopBars(){
    var header = document.querySelector(".app-header");
    if(!header || !header.parentNode) return;

    if(!document.getElementById("v2OfflineBar")){
      var off = document.createElement("div");
      off.id = "v2OfflineBar";
      off.innerHTML = "⚠ Network offline — viewing cached plant data. Pending edits will sync once reconnected.";
      header.parentNode.insertBefore(off, header);
    }
    if(!document.getElementById("v2PreviewBanner")){
      var pb = document.createElement("div");
      pb.id = "v2PreviewBanner";
      pb.innerHTML = '<span>👁 <b>Admin Read-Only Preview</b> — Viewing Operator Portal layout</span><button type="button" class="v2-btn-primary" style="padding:4px 12px;font-size:11.5px;" onclick="window.v2ExitOperatorPreview()">← Return to Admin Console</button>';
      header.parentNode.insertBefore(pb, header.nextSibling);
    }
    if(!document.getElementById("v2DirectiveBanner")){
      var db = document.createElement("div");
      db.id = "v2DirectiveBanner";
      var anchor = document.getElementById("v2PreviewBanner") || header;
      anchor.parentNode.insertBefore(db, anchor.nextSibling);
    }
    if(!document.getElementById("v2PrintSheet")){
      var ps = document.createElement("div");
      ps.id = "v2PrintSheet";
      document.body.appendChild(ps);
    }
    function syncOnline(){
      var el = document.getElementById("v2OfflineBar");
      if(el) el.classList.toggle("is-offline", navigator.onLine === false);
    }
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    syncOnline();
  }

  /* ---------- 3. Plant Operating Directives (Supabase kv:plantInstructionsV1) ---------- */
  function renderDirectiveBanner(d){
    currentDirective = d && d.text ? d : null;
    var el = document.getElementById("v2DirectiveBanner");
    if(!el) return;
    if(!currentDirective){
      el.className = "";
      el.innerHTML = "";
      return;
    }
    var sev = currentDirective.severity || "info";
    el.className = "is-visible sev-" + sev;
    var tag = sev === "mandatory" ? "Mandatory Directive" : sev === "caution" ? "Shift Caution" : "Plant Directive";
    el.innerHTML = '<div><span class="v2-dir-tag">' + esc(tag) + '</span>'
      + (currentDirective.title ? '<b>' + esc(currentDirective.title) + ':</b> ' : '')
      + esc(currentDirective.text) + '</div>'
      + '<div class="v2-dir-meta">' + esc(currentDirective.updatedBy || "Admin") + (currentDirective.updatedAtIst ? " · " + esc(currentDirective.updatedAtIst) : "") + '</div>';

    /* Also hydrate Admin form if mounted */
    var tEl = document.getElementById("v2DirTitle"), sEl = document.getElementById("v2DirSev"), bEl = document.getElementById("v2DirBody");
    if(tEl && !tEl.dataset.dirty) tEl.value = currentDirective.title || "";
    if(sEl && !sEl.dataset.dirty) sEl.value = sev;
    if(bEl && !bEl.dataset.dirty) bEl.value = currentDirective.text || "";
  }

  function fetchPlantDirective(){
    fetch("/api/sb/rest/v1/app_settings?key=eq." + encodeURIComponent(DIR_KEY) + "&select=value,updated_at", { cache: "no-store" })
      .then(function(r){ return r.ok ? r.json() : []; })
      .then(function(rows){
        if(Array.isArray(rows) && rows[0] && rows[0].value) renderDirectiveBanner(rows[0].value);
      })
      .catch(function(){});
  }

  window.v2SaveDirective = function(clearIt){
    var stEl = document.getElementById("v2DirStatus");
    var title = clearIt ? "" : (document.getElementById("v2DirTitle") || {}).value || "";
    var sev = clearIt ? "info" : (document.getElementById("v2DirSev") || {}).value || "info";
    var text = clearIt ? "" : ((document.getElementById("v2DirBody") || {}).value || "").trim();
    var nowIst = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) + " IST";
    var emp = (document.getElementById("operatorEmpId") && document.getElementById("operatorEmpId").textContent) || "Admin";
    var payload = clearIt ? { text: "", title: "", severity: "info", updatedBy: emp, updatedAtIst: nowIst }
      : { title: title.trim(), severity: sev, text: text, updatedBy: emp, updatedAtIst: nowIst };
    if(stEl) stEl.textContent = "Saving…";
    fetch("/api/sb/rest/v1/app_settings?on_conflict=key", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Prefer": "resolution=merge-duplicates" },
      body: JSON.stringify([{ key: DIR_KEY, value: payload, updated_at: new Date().toISOString() }])
    }).then(function(r){
      if(!r.ok) throw new Error("HTTP " + r.status);
      renderDirectiveBanner(payload);
      if(clearIt){
        ["v2DirTitle","v2DirBody"].forEach(function(id){ var x = document.getElementById(id); if(x){ x.value = ""; delete x.dataset.dirty; } });
      }
      if(stEl) stEl.textContent = clearIt ? "Cleared for operators." : "Published live to all operators (" + nowIst + ").";
    }).catch(function(err){
      if(stEl) stEl.textContent = "Save failed: " + err.message;
    });
  };

  /* ---------- 4. 1-Click Printable Management / Shift Handover Brief ---------- */
  window.v2PrintShiftBrief = function(){
    var sheet = document.getElementById("v2PrintSheet");
    if(!sheet) return;
    var nowIst = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) + " IST";
    var shiftLbl = (document.getElementById("stack-cuboid-filter-badge") && document.getElementById("stack-cuboid-filter-badge").textContent) || "Latest Live";
    var alarmTxt = (document.getElementById("headerAlarmBtnState") && document.getElementById("headerAlarmBtnState").textContent) || "Normal";
    var alarmMeta = (document.getElementById("headerAlarmDropdownMeta") && document.getElementById("headerAlarmDropdownMeta").textContent) || "";
    var heroTiles = Array.prototype.map.call(document.querySelectorAll("#auraHero .au-tile"), function(t){
      var s = t.querySelector("span"), b = t.querySelector("b"), i = t.querySelector("i");
      return { lbl: s ? s.textContent : "", val: b ? b.textContent : "", sub: i ? i.textContent : "" };
    });
    var ledgerTiles = Array.prototype.map.call(document.querySelectorAll("#auraLedger .au-lg-t > div"), function(t){
      var s = t.querySelector("span"), b = t.querySelector("b");
      return { lbl: s ? s.textContent : "", val: b ? b.textContent : "" };
    });
    var storyRows = Array.prototype.map.call(document.querySelectorAll("#auraLedger .au-sc-row"), function(r){
      return r.textContent.trim();
    });
    var dirHtml = currentDirective ? ('<div class="v2-pr-sec"><h4>Active Plant Directive</h4><p><b>' + esc(currentDirective.title || "Directive") + ':</b> ' + esc(currentDirective.text) + ' (' + esc(currentDirective.updatedAtIst || "") + ')</p></div>') : "";

    sheet.innerHTML = '<div class="v2-pr-head"><div><h2 style="margin:0;font-size:17px;">IndianOil HGU-3 Reformer — Shift Handover Brief</h2><div style="font-size:11px;color:#475569;">' + esc(shiftLbl) + '</div></div><div style="text-align:right;font-size:11px;"><b>Printed:</b> ' + esc(nowIst) + '<br><b>Alarms:</b> ' + esc(alarmTxt) + '</div></div>'
      + dirHtml
      + (heroTiles.length ? '<div class="v2-pr-grid">' + heroTiles.map(function(k){ return '<div class="v2-pr-kpi"><span>' + esc(k.lbl) + '</span><b>' + esc(k.val) + '</b><div style="font-size:9.5px;color:#64748b;">' + esc(k.sub) + '</div></div>'; }).join("") + '</div>' : '')
      + (ledgerTiles.length ? '<div class="v2-pr-sec"><h4>APC Advisor Savings Ledger (V2)</h4><div class="v2-pr-grid">' + ledgerTiles.map(function(k){ return '<div class="v2-pr-kpi"><span>' + esc(k.lbl) + '</span><b>' + esc(k.val) + '</b></div>'; }).join("") + '</div></div>' : '')
      + (storyRows.length ? '<div class="v2-pr-sec"><h4>Selected Shift Story & Recommended Actions</h4><ul>' + storyRows.map(function(s){ return '<li>' + esc(s) + '</li>'; }).join("") + '</ul></div>' : '')
      + '<div class="v2-pr-sec"><h4>Alarm Status</h4><p>' + esc(alarmMeta || "No active alarms.") + '</p></div>';
    window.print();
  };

  /* ---------- 5. Dedicated 6-Domain Admin Engineering Console ---------- */
  function moveIntoSlot(el, slotId){
    if(!el) return;
    var slot = document.getElementById(slotId);
    if(!slot || el.parentNode === slot) return;
    var ph = document.createComment("v2-restore-" + (el.id || "node"));
    el.parentNode.insertBefore(ph, el);
    var wasOpen = el.tagName === "DETAILS" ? el.open : null;
    relocatedNodes.push({ el: el, placeholder: ph, wasOpen: wasOpen });
    slot.appendChild(el);
    if(el.tagName === "DETAILS") el.open = true;
  }

  function restoreAllNodes(){
    while(relocatedNodes.length){
      var item = relocatedNodes.pop();
      try{
        if(item.placeholder && item.placeholder.parentNode){
          item.placeholder.parentNode.insertBefore(item.el, item.placeholder);
          item.placeholder.parentNode.removeChild(item.placeholder);
        }
        if(item.el && item.el.tagName === "DETAILS" && item.wasOpen !== null){
          item.el.open = item.wasOpen;
        }
      }catch(e){}
    }
  }

  function ensureAdminConsoleDom(){
    if(document.getElementById("v2AdminConsole")) return;
    var tabPanels = document.querySelector(".tab-panels");
    if(!tabPanels || !tabPanels.parentNode) return;

    var wrap = document.createElement("div");
    wrap.id = "v2AdminConsole";
    wrap.innerHTML =
      '<aside class="v2-adm-nav">'
        + '<div class="v2-adm-brand-pill">⚙ ADMIN CONSOLE</div>'
        + '<div class="v2-adm-nav-title">Engineering Domains</div>'
        + '<button type="button" class="v2-adm-nav-btn is-active" data-adm-tab="limits">📐 Design Limits &amp; Metallurgy</button>'
        + '<button type="button" class="v2-adm-nav-btn" data-adm-tab="fuel">🧪 Fuel Lab &amp; Plant Basis</button>'
        + '<button type="button" class="v2-adm-nav-btn" data-adm-tab="model">🤖 AI Model &amp; Ledger V2</button>'
        + '<button type="button" class="v2-adm-nav-btn" data-adm-tab="data">🗂 Backdate, OCR &amp; Data Tools</button>'
        + '<button type="button" class="v2-adm-nav-btn" data-adm-tab="dcs">📡 DCS Tags &amp; Sync Health</button>'
        + '<button type="button" class="v2-adm-nav-btn" data-adm-tab="access">📋 Instructions &amp; Access</button>'
        + '<div class="v2-adm-nav-foot">'
          + '<div id="v2IdleLockTxt">🔒 Auto-lock: 15m</div>'
          + '<button type="button" class="v2-btn-ghost" onclick="window.v2EnterOperatorPreview()">👁 Preview Operator View</button>'
          + '<button type="button" class="v2-btn-ghost" style="color:#dc2626;border-color:rgba(220,38,38,0.35);" onclick="if(typeof logout===\'function\')logout();">⏏ Sign Out Admin</button>'
        + '</div>'
      + '</aside>'
      + '<main class="v2-adm-main">'
        + '<div class="v2-adm-head">'
          + '<div><h2 id="v2AdmHeading">Design Limits &amp; Metallurgy</h2><p id="v2AdmSub">Process hard limits, economic prices, Paralloy H39 WM creep basis, and tube replacement date.</p></div>'
          + '<div class="v2-adm-head-actions"><button type="button" class="v2-btn-ghost" onclick="if(typeof handleGlobalRefreshClick===\'function\')handleGlobalRefreshClick();">🔄 Refresh Sync</button></div>'
        + '</div>'

        + '<section class="v2-adm-pane is-active" data-adm-pane="limits"><div class="v2-adm-grid">'
          + '<div class="v2-adm-card"><h3>Operating Limits, Tip Pressures &amp; Economics</h3><p class="v2-adm-card-sub">Naphtha / NG prices, target excess O₂, pre-reformer bed min, retube cost, and burner tip pressure limits.</p><div id="v2SlotPrices"></div></div>'
          + '<div class="v2-adm-card"><h3>Tube Metallurgy &amp; Replacement Date</h3><p class="v2-adm-card-sub">Paralloy H39 WM (14.35 mm, 22 kg/cm²g), 970 °C = 100,000 h licensor basis, and dynamic retube start date.</p><div id="v2SlotTubeInputs"></div></div>'
        + '</div></section>'

        + '<section class="v2-adm-pane" data-adm-pane="fuel"><div class="v2-adm-grid">'
          + '<div class="v2-adm-card v2-adm-card-full"><div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px;"><div><h3>Fuel Gas Lab Compositions, NCVs &amp; HGU Load Basis</h3><p class="v2-adm-card-sub" style="margin:0;">PSA-1 / PSA-2 / NG gas analysis, component NCVs, Naphtha NCV (10,500), and Naphtha vs. NG load divisors.</p></div><div id="v2SlotFuelSave"></div></div><div id="v2SlotFuelComp"></div></div>'
        + '</div></section>'

        + '<section class="v2-adm-pane" data-adm-pane="model"><div class="v2-adm-grid">'
          + '<div class="v2-adm-card"><h3>Ledger V2 Rebuild &amp; Model Diagnostics</h3><p class="v2-adm-card-sub">Force full 278-shift recompute (automatic incremental sync also runs on load) and inspect live fitted physics parameters.</p><div id="v2SlotRebuild" style="margin-bottom:12px;"></div><div id="v2SlotModelDetails"></div></div>'
          + '<div class="v2-adm-card"><h3>Heat Duty &amp; Efficiency Formula Audit</h3><p class="v2-adm-card-sub">Live stoichiometric air, flue Cp, radiant vs. overall efficiency breakdown.</p><div id="v2SlotCalcAudit"></div></div>'
        + '</div></section>'

        + '<section class="v2-adm-pane" data-adm-pane="data"><div class="v2-adm-grid">'
          + '<div class="v2-adm-card v2-adm-card-full"><h3>Backdate Burner Snapshot Editor</h3><p class="v2-adm-card-sub">Select a historical shift to inspect, copy from previous shift, or update its burner snapshot.</p><div id="v2SlotBackdateBurner"></div></div>'
          + '<div class="v2-adm-card"><h3>Historical TST Backdate &amp; Vision OCR</h3><p class="v2-adm-card-sub">Backdate TST stamps, upload scanned TST sheets via Claude/GPT-4/PDF OCR, or export full workbook.</p><div id="v2SlotTstTools" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;"></div><div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;"><button type="button" class="v2-btn-ghost" onclick="if(typeof exportToExcel===\'function\')exportToExcel();">⬇ Export Full Excel Workbook</button><button type="button" class="v2-btn-ghost" onclick="var i=document.getElementById(\'excelFile\');if(i)i.click();">⬆ Import Excel Workbook</button></div></div>'
          + '<div class="v2-adm-card"><h3>Maintenance &amp; Data Cleanup</h3><p class="v2-adm-card-sub">Use caution — bulk cleanup tools for cleaning history or test entries.</p><div style="display:flex;gap:8px;flex-wrap:wrap;"><button type="button" class="v2-btn-ghost" onclick="if(typeof openBurnerDateEditModal===\'function\')openBurnerDateEditModal();">✏️ Edit Historical Cleaning Dates</button></div></div>'
        + '</div></section>'

        + '<section class="v2-adm-pane" data-adm-pane="dcs"><div class="v2-adm-grid">'
          + '<div class="v2-adm-card v2-adm-card-full"><h3>Plant DCS Sync &amp; Tag Monitor</h3><p class="v2-adm-card-sub">Live Supabase &amp; Excel push health, PHD tag freshness, and workbook sync actions.</p><div id="v2SlotSyncChip" style="margin-bottom:10px;"></div><div id="v2SlotPlantMon"></div><div id="v2SlotRefMon" style="margin-top:12px;"></div></div>'
        + '</div></section>'

        + '<section class="v2-adm-pane" data-adm-pane="access"><div class="v2-adm-grid">'
          + '<div class="v2-adm-card"><h3>Plant Operating Instructions (Pinned to Operators)</h3><p class="v2-adm-card-sub">Publish official management or process engineering directives shown at the top of the Operator Overview.</p>'
            + '<div class="v2-form-row"><label>Directive Title</label><input id="v2DirTitle" type="text" placeholder="e.g. Hold COT ≤ 870 °C until arch O₂ check" oninput="this.dataset.dirty=1"></div>'
            + '<div class="v2-form-row"><label>Severity</label><select id="v2DirSev" onchange="this.dataset.dirty=1"><option value="info">Info (Blue)</option><option value="caution">Shift Caution (Amber)</option><option value="mandatory">Mandatory Directive (Red)</option></select></div>'
            + '<div class="v2-form-row"><label>Instruction Details</label><textarea id="v2DirBody" rows="3" placeholder="Enter clear shift instructions for control-room operators…" oninput="this.dataset.dirty=1"></textarea></div>'
            + '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;"><button type="button" class="v2-btn-primary" onclick="window.v2SaveDirective(false)">Publish to Operators</button><button type="button" class="v2-btn-ghost" onclick="window.v2SaveDirective(true)">Clear Directive</button><span id="v2DirStatus" style="font-size:11.5px;color:var(--v2-muted);"></span></div>'
          + '</div>'
          + '<div class="v2-adm-card"><h3>Security, Devices &amp; Alert Policy</h3><p class="v2-adm-card-sub">Inspect logged-in plant devices, test alarm notifications, and manage credentials.</p>'
            + '<div style="display:flex;flex-wrap:wrap;gap:8px;">'
              + '<button type="button" class="v2-btn-ghost" onclick="if(typeof openDeviceLoginModal===\'function\')openDeviceLoginModal();">🖥 Login Devices Audit</button>'
              + '<button type="button" class="v2-btn-ghost" onclick="if(typeof toggleAlarmSound===\'function\')toggleAlarmSound();">🔊 Toggle Alarm Sound</button>'
              + '<button type="button" class="v2-btn-ghost" onclick="if(typeof sendTestNotification===\'function\')sendTestNotification();">🧪 Send Test Alert</button>'
              + '<button type="button" class="v2-btn-ghost" onclick="if(typeof showChangePasswordModal===\'function\')showChangePasswordModal();">🔑 Change Password</button>'
            + '</div>'
          + '</div>'
        + '</div></section>'
      + '</main>';

    tabPanels.parentNode.insertBefore(wrap, tabPanels);

    var metaMap = {
      limits: ["Design Limits & Metallurgy", "Process hard limits, economic prices, Paralloy H39 WM creep basis, and tube replacement date."],
      fuel:   ["Fuel Lab & Plant Basis", "PSA-1 / PSA-2 / NG gas compositions, component NCVs, Naphtha NCV, and HGU load divisors."],
      model:  ["AI Model & Ledger V2", "Force full ledger rebuilds, inspect causal physics parameters, and audit heat-duty formulas."],
      data:   ["Backdate, OCR & Data Tools", "Historical burner snapshots, TST backdate stamps, Vision OCR importers, and workbook export/import."],
      dcs:    ["DCS Tags & Sync Health", "Live PHD push health, active tag mapping, and backend sync status."],
      access: ["Plant Instructions & Access", "Publish pinned shift directives to operators, audit login devices, and manage alarm/password policy."]
    };

    wrap.querySelectorAll(".v2-adm-nav-btn").forEach(function(btn){
      btn.addEventListener("click", function(){
        activeAdminTab = btn.getAttribute("data-adm-tab") || "limits";
        wrap.querySelectorAll(".v2-adm-nav-btn").forEach(function(b){ b.classList.toggle("is-active", b === btn); });
        wrap.querySelectorAll(".v2-adm-pane").forEach(function(p){ p.classList.toggle("is-active", p.getAttribute("data-adm-pane") === activeAdminTab); });
        var info = metaMap[activeAdminTab] || metaMap.limits;
        var h = document.getElementById("v2AdmHeading"), s = document.getElementById("v2AdmSub");
        if(h) h.textContent = info[0];
        if(s) s.textContent = info[1];
        if(activeAdminTab === "fuel" && typeof window.ensureReformerDashboardLoaded === "function"){
          try{ window.ensureReformerDashboardLoaded(); }catch(e){}
        }
      });
    });
  }

  function mountAdminControls(){
    ensureAdminConsoleDom();
    moveIntoSlot(document.querySelector("#auraReformerWidget .au-more"), "v2SlotPrices");
    moveIntoSlot(document.getElementById("tube-life-inputs"), "v2SlotTubeInputs");
    moveIntoSlot(document.getElementById("refdash-comp-save-btn"), "v2SlotFuelSave");
    moveIntoSlot(document.getElementById("refdash-pane-composition"), "v2SlotFuelComp");
    moveIntoSlot(document.getElementById("btnRebuildAuraLedgerV2"), "v2SlotRebuild");
    moveIntoSlot(document.getElementById("auraModelDetailsWrap"), "v2SlotModelDetails");
    moveIntoSlot(document.getElementById("refdash-admin-calc-section"), "v2SlotCalcAudit");
    moveIntoSlot(document.getElementById("burner-backdate-bar"), "v2SlotBackdateBurner");
    moveIntoSlot(document.getElementById("td-backdate-pill"), "v2SlotTstTools");
    moveIntoSlot(document.getElementById("td-ocr-claude-btn"), "v2SlotTstTools");
    moveIntoSlot(document.getElementById("td-ocr-pdf-btn"), "v2SlotTstTools");
    moveIntoSlot(document.getElementById("syncHealthChip"), "v2SlotSyncChip");
    moveIntoSlot(document.getElementById("td-plant-admin-monitor"), "v2SlotPlantMon");
    moveIntoSlot(document.getElementById("refdash-admin-monitor"), "v2SlotRefMon");
    if(currentDirective) renderDirectiveBanner(currentDirective);
  }

  function syncRoleShell(){
    var adm = isDesktop() && isAdminActive();
    var showConsole = adm && !previewOpMode;
    document.body.classList.toggle("v2-admin-console-active", showConsole);
    document.body.classList.toggle("v2-admin-preview-op", adm && previewOpMode);
    if(showConsole){
      mountAdminControls();
    } else {
      restoreAllNodes();
    }
  }

  window.v2EnterOperatorPreview = function(){
    previewOpMode = true;
    syncRoleShell();
  };
  window.v2ExitOperatorPreview = function(){
    previewOpMode = false;
    syncRoleShell();
  };

  /* 15-minute shared-PC idle auto-lock for Admin Engineering Console */
  ["mousemove","keydown","click","scroll"].forEach(function(ev){
    window.addEventListener(ev, function(){ lastAdminActivity = Date.now(); }, { passive: true });
  });
  setInterval(function(){
    if(!isAdminActive()) return;
    var remMs = IDLE_LIMIT_MIN * 60000 - (Date.now() - lastAdminActivity);
    var el = document.getElementById("v2IdleLockTxt");
    if(el) el.textContent = "🔒 Auto-lock: " + Math.max(0, Math.ceil(remMs / 60000)) + "m";
    if(remMs <= 0 && typeof window.logout === "function"){
      previewOpMode = false;
      window.logout();
    }
  }, 15000);

  /* ---------- 6. Operator Speed Enhancers (Keyboard TST Entry & Clickable AI Moves) ---------- */
  function bindKeyboardTstEntry(){
    var panel = document.getElementById("tab-tempdata");
    if(!panel || panel.dataset.v2KbdBound) return;
    panel.dataset.v2KbdBound = "1";
    panel.addEventListener("keydown", function(e){
      if(e.key !== "Enter" || !e.target || e.target.tagName !== "INPUT") return;
      var inputs = Array.prototype.slice.call(panel.querySelectorAll('input[type="number"]:not([disabled])')).filter(function(i){ return i.offsetParent !== null; });
      var idx = inputs.indexOf(e.target);
      if(idx >= 0 && idx + 1 < inputs.length){
        e.preventDefault();
        inputs[idx + 1].focus();
        if(typeof inputs[idx + 1].select === "function") inputs[idx + 1].select();
      }
    });
  }

  window.v2JumpToBurner = function(wall, row, burner){
    if(typeof window.switchTab === "function") window.switchTab("burner");
    setTimeout(function(){
      var wBtn = document.querySelector('#tab-burner button[onclick*="\'' + wall + '\'"], #tab-burner button[data-wall="' + wall + '"]');
      if(wBtn) wBtn.click();
      setTimeout(function(){
        var cell = document.querySelector('#tab-burner [data-wall="' + wall + '"][data-row="' + row + '"][data-burner="' + burner + '"], #tab-burner #cell-' + wall + '-' + row + '-' + burner);
        if(cell){
          cell.scrollIntoView({ behavior: "smooth", block: "center" });
          cell.classList.remove("v2-burner-highlight");
          void cell.offsetWidth;
          cell.classList.add("v2-burner-highlight");
        }
      }, 150);
    }, 120);
  };

  function enhanceBurnerSplitLayout(){
    var tab = document.getElementById("tab-burner");
    if(!tab || tab.querySelector(".v2-burner-split")) return;
    var analytics = tab.querySelector(".analytics");
    var gridWrap = tab.querySelector(".wall-grid-wrapper, .burner-matrix-wrap, #burnerWallContainer, #burnerGrid");
    if(!analytics || !gridWrap || analytics.parentNode !== gridWrap.parentNode) return;
    var split = document.createElement("div");
    split.className = "v2-burner-split";
    gridWrap.parentNode.insertBefore(split, gridWrap);
    split.appendChild(gridWrap);
    split.appendChild(analytics);
  }

  function bindBottomTabScrollReset(){
    document.addEventListener("click", function(e){
      var b = e.target && e.target.closest ? e.target.closest(".bottom-tab-bar .btab") : null;
      if(b) setTimeout(function(){ window.scrollTo(0, 0); }, 0);
    });
  }

  /* ---------- Boot ---------- */
  function boot(){
    if(!localStorage.getItem("scada-theme") && !document.body.classList.contains("light-theme")){
      document.body.classList.add("light-theme");
      var tc = document.getElementById("themeToggleChk");
      if(tc) tc.checked = true;
    }
    injectTopBars();
    injectHeaderControls();
    bindKeyboardTstEntry();
    bindBottomTabScrollReset();
    enhanceBurnerSplitLayout();
    fetchPlantDirective();
    syncRoleShell();

    var obs = new MutationObserver(function(){ syncRoleShell(); });
    obs.observe(document.body, { attributes: true, attributeFilter: ["data-user-mode"] });
    window.addEventListener("resize", syncRoleShell);
    setTimeout(syncRoleShell, 1500);
    setTimeout(syncRoleShell, 4500);
  }

  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
