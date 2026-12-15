var alarmLog = [];


/* ==================================================
   CONSTANTS
================================================== */
const SCADA_PASSWORD = "d06b2c4efe3519e98c052cced2f117599b7771edea220f6b45a4d7b63c8b9ca8"; /* SHA-256 */
const ADMIN_PORTAL_AUTH_ENDPOINT = "/api/scada/admin-login";
const ADMIN_MODE_PIN_HASH = "dc19305e959e6753cbe6ff3e4156aac5fc5cd4e5393cadc06b7ff058ba324e4f";
const ADMIN_MODE_IDLE_TIMEOUT_MS = 15 * 60 * 1000;
const WALL_NAMES     = ["A","B","C","D"];
const ROWS           = 6;
const BURNERS        = 15;
const TEXT_MAP       = {B:"#000",N:"#000",O:"#000",C:"#fff"};
const BURNER_STATE_META = {
  B:{short:"B", label:"Both (NG + FO)"},
  N:{short:"N", label:"NG Only"},
  O:{short:"O", label:"Off Gas"},
  C:{short:"C", label:"None / Cold"}
};
const BURNER_OPENING_MIN = 0;
const BURNER_OPENING_MAX = 100;
const BURNER_OPENING_STEP = 25;
const BURNER_OPENING_ACTIVE_MIN = 0;
const chartInstances = {};
const hmChartInstances = {};
const stackChartInstances = {};
var burnerUiReady = false;
var adminModeActive = false;
var adminModeLastActivityAt = 0;
var adminModeExpiryTimer = 0;
var adminModeActivityListenersBound = false;
var adminPinVerifyBusy = false;
var deviceLoginAuditBusy = false;
var DEVICE_LOGIN_AUDIT_HOURS = 72;
var DEVICE_LOGIN_AUDIT_API_PATH = "/device-logins";
var DEVICE_LOGIN_AUDIT_ID_KEY = "scadaDeviceAuditIdV1";

/* ==================================================
   LOGIN / LOGOUT
================================================== */


document.addEventListener("DOMContentLoaded",function(){
  clearLegacyPasswordOverrides();
  updateBiometricLoginUI();
  loadNotificationPrefs();
  updateNotificationToggleUI();
  updateAlarmSoundToggleUI();
  updateAlarmToneUI();
  var adminModal = document.getElementById("adminPinModal");
  if(adminModal) adminModal.addEventListener("click",function(e){ if(e.target===this) hideAdminPinModal(); });
  var deviceLoginModal = document.getElementById("deviceLoginModal");
  if(deviceLoginModal) deviceLoginModal.addEventListener("click",function(e){ if(e.target===this) closeDeviceLoginModal(); });

  document.addEventListener("click", function(e){
    var wrap = document.getElementById("quickMenuWrap");
    if(!wrap) return;
    if(!wrap.contains(e.target)) closeQuickMenu();
  });
  document.addEventListener("keydown", function(e){
    if(e.key === "Escape"){
      hideAdminPinModal();
      closeDeviceLoginModal();
      closeQuickMenu();
    }
  });
  initHistoryScrollHandoff();
  updateAdminModeUi();
  window.addEventListener("focus", function(){
    if(isUserLoggedIn() && !isMobileLandingViewport()){
      subscribeCrossDeviceNotifications();
      startRealtimeNotifyEnsureLoop();
    }
  });
  document.addEventListener("visibilitychange", function(){
    if(document.visibilityState === "visible" && isUserLoggedIn() && !isMobileLandingViewport()){
      subscribeCrossDeviceNotifications();
      startRealtimeNotifyEnsureLoop();
    }
  });
});




/* Called when user picks a file from the auto-import dialog after login */
function handleAutoImport(event){
  const file = event.target.files[0];
  if(!file){ init(); return; }
  lastImportedFileName = file.name;
  _doImport(file, ()=>{
    event.target.value="";
    buildCleaningTable();
    showToast("✅ "+file.name+" loaded successfully");
  });
}

var scadaActionToastAnchorEl = null;
var scadaActionToastAnchorUntil = 0;
var scadaActionToastCaptureBound = false;
var scadaToastViewportSyncBound = false;

function normalizeActionToastText(value){
  return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function findActionToastButton(source){
  var btn = source && source.closest ? source.closest('button, input[type="button"], input[type="submit"], [role="button"], a') : null;
  if(!btn || btn.disabled) return null;
  if(btn.dataset && btn.dataset.toastAnchor === "action") return btn;
  var text = normalizeActionToastText(btn.getAttribute("data-refresh-default-label") || btn.getAttribute("aria-label") || btn.textContent || btn.value || "");
  var meta = normalizeActionToastText([btn.id || "", btn.className || "", btn.getAttribute("onclick") || "", btn.getAttribute("title") || ""].join(" "));
  if(btn.id === "jobsdash-submit-btn" || btn.id === "td-save-btn" || btn.id === "refreshDataBtn") return btn;
  if(text.indexOf("latest data") !== -1) return btn;
  if(/\b(refresh|save|sync)\b/.test(text)) return btn;
  if(/\b(update entry|update job|save dates)\b/.test(text)) return btn;
  if(/\b(refresh|save|sync)\b/.test(meta)) return btn;
  if(meta.indexOf("cleartwincuboiddatefilter") !== -1) return btn;
  if(meta.indexOf("addjobsreformerjob") !== -1) return btn;
  if(meta.indexOf("savetempdata") !== -1) return btn;
  if(meta.indexOf("savetipdata") !== -1) return btn;
  if(meta.indexOf("saveburnerediteddates") !== -1) return btn;
  return null;
}

function setActionToastAnchor(anchor, holdMs){
  var el = anchor && anchor.nodeType === 1 ? anchor : null;
  if(!el && typeof anchor === "string") el = document.getElementById(anchor);
  if(!el || !document.documentElement.contains(el)) return null;
  scadaActionToastAnchorEl = el;
  scadaActionToastAnchorUntil = Date.now() + Math.max(3000, holdMs || 26000);
  return el;
}

function getActionToastAnchor(anchor){
  var el = anchor && anchor.nodeType === 1 ? anchor : null;
  if(!el && typeof anchor === "string") el = document.getElementById(anchor);
  if(!el && scadaActionToastAnchorEl && scadaActionToastAnchorUntil > Date.now() && document.documentElement.contains(scadaActionToastAnchorEl)){
    el = scadaActionToastAnchorEl;
  }
  if(!el){
    var fallback = document.getElementById("refreshDataBtn");
    if(fallback && document.documentElement.contains(fallback)) el = fallback;
  }
  if(!el || !el.getBoundingClientRect) return null;
  var rect = el.getBoundingClientRect();
  if(!rect || (!rect.width && !rect.height)) return null;
  var viewportH = window.innerHeight || document.documentElement.clientHeight || 0;
  var viewportW = window.innerWidth || document.documentElement.clientWidth || 0;
  return {
    element: el,
    rect: rect,
    inViewport: rect.bottom >= 0 && rect.top <= viewportH && rect.right >= 0 && rect.left <= viewportW
  };
}

function bindActionToastCapture(){
  if(scadaActionToastCaptureBound) return;
  scadaActionToastCaptureBound = true;
  document.addEventListener("click", function(evt){
    var btn = findActionToastButton(evt.target);
    if(btn) setActionToastAnchor(btn);
  }, true);
}

function bindToastViewportSync(){
  if(scadaToastViewportSyncBound) return;
  scadaToastViewportSyncBound = true;
  function syncToastPosition(){
    var t = document.getElementById("scada-toast");
    if(!t || t.style.opacity !== "1" || !t._options) return;
    if(t._options.position === "action-button" && t.dataset.toastPlacement === "action"){
      var anchorInfo = getActionToastAnchor(t._options.anchorEl || t._options.anchorId);
      if(!anchorInfo || !anchorInfo.inViewport){
        clearTimeout(t._timer);
        t._options = null;
        t.style.opacity = "0";
        return;
      }
    }
    placeToastElement(t, t._options);
  }
  window.addEventListener("scroll", syncToastPosition, { passive:true });
  window.addEventListener("resize", syncToastPosition);
}

function placeToastElement(t, options){
  options = options || {};
  if(options.position === "action-button"){
    var anchorInfo = getActionToastAnchor(options.anchorEl || options.anchorId);
    var rect = anchorInfo ? anchorInfo.rect : null;
    var availableLeft = rect ? Math.floor(rect.left) - 24 : 0;
    var availableRight = rect ? Math.floor(window.innerWidth - rect.right) - 24 : 0;
    var useLeft = availableLeft >= availableRight;
    var availableSide = useLeft ? availableLeft : availableRight;
    if(rect && anchorInfo && anchorInfo.inViewport && availableSide >= 220){
      t.style.top = Math.max(12, Math.round(rect.top + rect.height / 2)) + "px";
      t.style.left = useLeft
        ? Math.max(12, Math.round(rect.left - 10)) + "px"
        : Math.round(rect.right + 10) + "px";
      t.style.right = "auto";
      t.style.bottom = "auto";
      t.style.transform = useLeft ? "translate(-100%, -50%)" : "translate(0, -50%)";
      t.style.textAlign = "left";
      t.style.padding = "8px 16px";
      t.style.borderRadius = "999px";
      t.style.fontSize = "13px";
      t.style.lineHeight = "1.1";
      t.style.whiteSpace = "nowrap";
      t.style.width = "max-content";
      t.style.maxWidth = Math.min(620, availableSide) + "px";
      t.dataset.toastPlacement = "action";
      return true;
    }
    if(rect && anchorInfo && anchorInfo.inViewport){
      t.style.top = Math.max(12, Math.round(rect.bottom + 10)) + "px";
      t.style.left = Math.max(12, Math.min(window.innerWidth - 12, Math.round(rect.left + rect.width / 2))) + "px";
      t.style.right = "auto";
      t.style.bottom = "auto";
      t.style.transform = "translateX(-50%)";
      t.style.textAlign = "center";
      t.style.padding = "8px 16px";
      t.style.borderRadius = "999px";
      t.style.fontSize = "13px";
      t.style.lineHeight = "1.1";
      t.style.whiteSpace = "nowrap";
      t.style.width = "max-content";
      t.style.maxWidth = "min(calc(100vw - 24px), 320px)";
      t.dataset.toastPlacement = "action";
      return true;
    }
  }
  t.style.top = "auto";
  t.style.left = "50%";
  t.style.right = "auto";
  t.style.bottom = "28px";
  t.style.transform = "translateX(-50%)";
  t.style.textAlign = "center";
  t.style.padding = "10px 24px";
  t.style.borderRadius = "8px";
  t.style.fontSize = "14px";
  t.style.lineHeight = "1.35";
  t.style.whiteSpace = "normal";
  t.style.width = "auto";
  t.style.maxWidth = "min(calc(100vw - 32px), 420px)";
  t.dataset.toastPlacement = "fallback";
  return true;
}

function showActionToast(msg, options){
  options = options || {};
  options.position = "action-button";
  showToast(msg, options);
}

function isActionToastAnchorVisible(el){
  if(!el || !document.documentElement.contains(el) || !el.getBoundingClientRect) return false;
  var rect = el.getBoundingClientRect();
  if(!rect || (!rect.width && !rect.height)) return false;
  if(typeof window !== "undefined" && typeof window.getComputedStyle === "function"){
    var cs = window.getComputedStyle(el);
    if(!cs || cs.display === "none" || cs.visibility === "hidden") return false;
  }
  return true;
}

function getPreferredSaveToastAnchor(){
  var active = document.querySelector(".tab-panel.tab-active");
  var activeId = active && active.id ? active.id : "";
  var candidates = [];
  if(activeId === "tab-tempdata"){
    candidates.push(document.getElementById("refreshDataBtn"));
  }
  if(activeId === "tab-cuboidstack" || activeId === "tab-cuboid"){
    candidates.push(active ? active.querySelector('.cuboid-twin-control-btn') : null);
  }
  if(activeId === "tab-reformerdash"){
    candidates.push(active ? active.querySelector(".refdash-refresh-btn") : null);
  }
  candidates.push(document.getElementById("refreshDataBtn"));
  for(var i=0; i<candidates.length; i++){
    if(isActionToastAnchorVisible(candidates[i])) return candidates[i];
  }
  return null;
}

function showSaveActionToast(msg){
  showToast(msg, { position:"action-button", anchorEl:getPreferredSaveToastAnchor() });
}

function showHeaderActionToast(msg){
  showActionToast(msg);
}

function showToast(msg, options){
  options = options || {};
  bindActionToastCapture();
  bindToastViewportSync();
  let t=document.getElementById("scada-toast");
  if(!t){
    t=document.createElement("div");
    t.id="scada-toast";
    t.style.cssText="position:fixed;bottom:28px;left:50%;transform:translateX(-50%);"
      +"background:#16a34a;color:#fff;padding:10px 24px;border-radius:8px;"
      +"font-size:14px;font-weight:700;line-height:1.35;white-space:normal;box-sizing:border-box;"
      +"z-index:9999;box-shadow:0 4px 20px rgba(0,0,0,0.4);"
      +"opacity:0;transition:opacity .3s;pointer-events:none;";
    document.body.appendChild(t);
  }
  t._options = options;
  if(!placeToastElement(t, options)){
    clearTimeout(t._timer);
    t.style.opacity = "0";
    t._options = null;
    return;
  }
  t.textContent=msg;
  t.style.opacity="1";
  clearTimeout(t._timer);
  t._timer=setTimeout(function(){
    t.style.opacity="0";
    t._options = null;
  }, 3000);
}

var notificationsEnabled = false;
var notificationLastFire = {};
var alarmTonePreset = "classic";
var alarmSoundEnabled = false;
var ALARM_SOUND_DEFAULT_MODE_VERSION = "2026-04-06-default-off";
var ALARM_SOUND_DEFAULT_MODE_KEY = "scada-alarm-sound-default-version";

function loadNotificationPrefs(){
  try{
    notificationsEnabled = localStorage.getItem("scada-notifications-enabled") === "1";
    notificationLastFire = JSON.parse(localStorage.getItem("scada-notification-lastfire") || "{}");
    if(!notificationLastFire || typeof notificationLastFire !== "object") notificationLastFire = {};
    var savedTone = localStorage.getItem("scada-alarm-tone");
    if(savedTone) alarmTonePreset = savedTone;
    var savedDefaultVersion = localStorage.getItem(ALARM_SOUND_DEFAULT_MODE_KEY);
    var savedAlarmSound = localStorage.getItem("scada-alarm-sound-enabled");
    if(savedDefaultVersion !== ALARM_SOUND_DEFAULT_MODE_VERSION){
      alarmSoundEnabled = false;
      try{ localStorage.setItem(ALARM_SOUND_DEFAULT_MODE_KEY, ALARM_SOUND_DEFAULT_MODE_VERSION); }catch(e){}
      try{ localStorage.setItem("scada-alarm-sound-enabled", "0"); }catch(e){}
    }else if(savedAlarmSound === "1"){
      alarmSoundEnabled = true;
    }else{
      alarmSoundEnabled = false;
    }
  }catch(e){
    notificationsEnabled = false;
    notificationLastFire = {};
    alarmTonePreset = "classic";
    alarmSoundEnabled = false;
  }
}

function saveNotificationPrefs(){
  try{ localStorage.setItem("scada-notifications-enabled", notificationsEnabled ? "1" : "0"); }catch(e){}
  try{ localStorage.setItem("scada-notification-lastfire", JSON.stringify(notificationLastFire)); }catch(e){}
  try{ localStorage.setItem("scada-alarm-tone", alarmTonePreset || "classic"); }catch(e){}
  try{ localStorage.setItem("scada-alarm-sound-enabled", alarmSoundEnabled ? "1" : "0"); }catch(e){}
  try{ localStorage.setItem(ALARM_SOUND_DEFAULT_MODE_KEY, ALARM_SOUND_DEFAULT_MODE_VERSION); }catch(e){}
}

function setAlarmTonePreset(tone){
  var valid = { classic:1, urgent:1, siren:1, industrial:1, soft:1, ping:1, double:1, horn:1, evac:1, triple:1 };
  alarmTonePreset = valid[tone] ? tone : "classic";
  saveNotificationPrefs();
  updateAlarmToneUI();
  showToast("🎵 Alarm sound set to " + alarmTonePreset);
}

function updateAlarmToneUI(){
  var sel = document.getElementById("alarmToneSelect");
  if(sel) sel.value = alarmTonePreset || "classic";
}

function updateAlarmSoundToggleUI(){
  var btn = document.getElementById("alarmSoundToggleBtn");
  if(!btn) return;
  if(alarmSoundEnabled){
    btn.textContent = "🔊 Alarm Sound On";
    btn.classList.add("hd-btn-notify-on");
    btn.setAttribute("aria-pressed", "true");
    btn.title = "Turn alarm sound off";
  }else{
    btn.textContent = "🔇 Alarm Sound Off";
    btn.classList.remove("hd-btn-notify-on");
    btn.setAttribute("aria-pressed", "false");
    btn.title = "Turn alarm sound on";
  }
}

function hasUnackedActiveAlarms(){
  return Array.isArray(alarmLog) && alarmLog.some(function(a){ return a && !a.acked; });
}

function toggleAlarmSound(){
  alarmSoundEnabled = !alarmSoundEnabled;
  saveNotificationPrefs();
  updateAlarmSoundToggleUI();
  if(!alarmSoundEnabled){
    stopAlarm();
    masterAlarmActive = false;
    showToast("🔇 Alarm sound turned off.");
  }else{
    if(hasUnackedActiveAlarms() && currentAlarmReasonKey !== silencedAlarmReasonKey){
      startAlarm();
      masterAlarmActive = true;
    }
    showToast("🔊 Alarm sound turned on.");
  }
}

function updateNotificationToggleUI(){
  var btn = document.getElementById("notifyToggleBtn");
  if(!btn) return;
  var supported = ("Notification" in window);
  if(!supported){
    btn.textContent = "🔕 Notifications N/A";
    btn.disabled = true;
    btn.classList.remove("hd-btn-notify-on");
    return;
  }
  btn.disabled = false;
  if(notificationsEnabled){
    btn.textContent = "🔔 Notifications On";
    btn.classList.add("hd-btn-notify-on");
  }else{
    btn.textContent = "🔕 Notifications Off";
    btn.classList.remove("hd-btn-notify-on");
  }
}

async function toggleNotifications(){
  if(!("Notification" in window)){
    showToast("⚠ Notifications are not supported in this browser.");
    return;
  }

  if(notificationsEnabled){
    notificationsEnabled = false;
    saveNotificationPrefs();
    updateNotificationToggleUI();
    showToast("🔕 Notifications turned off.");
    return;
  }

  if(Notification.permission === "granted"){
    notificationsEnabled = true;
    saveNotificationPrefs();
    updateNotificationToggleUI();
    showToast("🔔 Notifications turned on.");
    notifyIfAllowed("SCADA Alerts Enabled", "You will receive save and alarm notifications.", "scada_notify_on", 0);
    return;
  }

  if(Notification.permission === "denied"){
    showToast("⚠ Notification permission is blocked. Allow it in browser settings.");
    return;
  }

  try{
    var perm = await Notification.requestPermission();
    if(perm === "granted"){
      notificationsEnabled = true;
      saveNotificationPrefs();
      updateNotificationToggleUI();
      showToast("🔔 Notifications turned on.");
      notifyIfAllowed("SCADA Alerts Enabled", "You will receive save and alarm notifications.", "scada_notify_on", 0);
    }else{
      notificationsEnabled = false;
      saveNotificationPrefs();
      updateNotificationToggleUI();
      showToast("⚠ Notification permission was not granted.");
    }
  }catch(e){
    showToast("⚠ Unable to request notification permission.");
  }
}

var notificationWarnAt = 0;

async function showBrowserNotification(title, body, key){
  try{
    if("serviceWorker" in navigator){
      var reg = await navigator.serviceWorker.getRegistration();
      if(reg && typeof reg.showNotification === "function"){
        await reg.showNotification(title, {
          body: body,
          tag: key,
          renotify: true,
          silent: false,
          data: { url: location.href }
        });
        return true;
      }
    }
  }catch(e){}

  try{
    var n = new Notification(title, { body: body, tag: key, renotify: true, silent: false });
    setTimeout(function(){ try{ n.close(); }catch(e){} }, 7000);
    return true;
  }catch(e){}

  return false;
}

function notifyIfAllowed(title, body, tag, cooldownMs){
  if(!notificationsEnabled) return;
  if(!("Notification" in window)) return;
  if(Notification.permission !== "granted") return;

  var now = Date.now();
  var key = tag || "scada_generic";
  var cd = Math.max(0, Number(cooldownMs || 0));
  var last = Number(notificationLastFire[key] || 0);
  if(cd > 0 && (now - last) < cd) return;

  notificationLastFire[key] = now;
  saveNotificationPrefs();

  showBrowserNotification(title, body, key).then(function(ok){
    if(ok) return;
    if((Date.now() - notificationWarnAt) < 10000) return;
    notificationWarnAt = Date.now();
    showToast("⚠ Notification could not be shown. Check browser/site notification settings.");
  });
}

function sendTestNotification(){
  if(!notificationsEnabled){
    showToast("⚠ Enable notifications first.");
    return;
  }
  notifyIfAllowed("SCADA Test Alert", "Notification channel is working on this device.", "scada_test_alert_" + Date.now(), 0);
}

var realtimeNotifyChannel = null;
var realtimeNotifyClientId = "dev_" + Math.random().toString(36).slice(2) + "_" + Date.now().toString(36);
var realtimeNotifySubscribed = false;
var realtimeNotifyRetryTimer = null;
var realtimeEnsureTimer = null;

function cleanupRealtimeNotifyChannel(){
  try{
    if(supaClient && realtimeNotifyChannel){
      if(typeof supaClient.removeChannel === "function"){
        supaClient.removeChannel(realtimeNotifyChannel);
      }
    }
  }catch(e){}
  realtimeNotifyChannel = null;
  realtimeNotifySubscribed = false;
}

function subscribeCrossDeviceNotifications(){
  if(!supaClient) return;
  if(realtimeNotifyChannel && realtimeNotifySubscribed) return;
  if(realtimeNotifyChannel && !realtimeNotifySubscribed){
    cleanupRealtimeNotifyChannel();
  }
  try{
    realtimeNotifyChannel = supaClient.channel("scada-live-notifications", {
      config: { broadcast: { self: false, ack: true } }
    });
    realtimeNotifyChannel
      .on("broadcast", { event: "data_saved" }, function(msg){
        try{
          var p = (msg && msg.payload) ? msg.payload : {};
          if(!p || p.senderId === realtimeNotifyClientId) return;
          var title = p.title || "SCADA Update";
          var body = p.body || "New data was saved from another device.";
          var tag = "shared_" + (p.eventType || "save") + "_" + (p.eventId || Date.now());
          notifyIfAllowed(title, body, tag, 0);
          setTimeout(function(){
            triggerServerAutoImport("realtime-broadcast");
          }, 450);
        }catch(e){}
      })
      .subscribe(function(status){
        realtimeNotifySubscribed = (status === "SUBSCRIBED");
        if((status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") && !realtimeNotifyRetryTimer){
          cleanupRealtimeNotifyChannel();
          realtimeNotifyRetryTimer = setTimeout(function(){
            realtimeNotifyRetryTimer = null;
            subscribeCrossDeviceNotifications();
          }, 3000);
        }
      });
  }catch(e){
    cleanupRealtimeNotifyChannel();
  }
}

function startRealtimeNotifyEnsureLoop(){
  if(realtimeEnsureTimer) return;
  realtimeEnsureTimer = setInterval(function(){
    if(!isUserLoggedIn()) return;
    if(!supaClient) return;
    if(realtimeNotifySubscribed) return;
    subscribeCrossDeviceNotifications();
  }, 8000);
}

function stopRealtimeNotifyEnsureLoop(){
  if(realtimeEnsureTimer){
    clearInterval(realtimeEnsureTimer);
    realtimeEnsureTimer = null;
  }
}

function broadcastSharedNotification(eventType, title, body){
  if(!supaClient) return;
  try{
    if(!realtimeNotifyChannel) subscribeCrossDeviceNotifications();
    var payload = {
      type: "broadcast",
      event: "data_saved",
      payload: {
        eventId: Date.now().toString(36) + "_" + Math.random().toString(36).slice(2,8),
        eventType: eventType || "save",
        title: title || "SCADA Update",
        body: body || "New data was saved.",
        senderId: realtimeNotifyClientId,
        senderEmpId: getLoggedInEmpId() || ""
      }
    };

    var _send = function(){
      if(!realtimeNotifyChannel) return;
      Promise.resolve(realtimeNotifyChannel.send(payload)).catch(function(){});
    };

    if(realtimeNotifySubscribed){
      _send();
    }else{
      setTimeout(_send, 450);
    }
  }catch(e){}
}

function notifyAndBroadcast(eventType, title, body, tag, cooldownMs){
  notifyIfAllowed(title, body, tag, cooldownMs);
  broadcastSharedNotification(eventType, title, body);
}

var serverSaveWatcherTimer = null;
var serverSaveWatcherLastAt = "";
var serverSaveWatcherBootstrapped = false;

function stopServerSaveWatcher(){
  if(serverSaveWatcherTimer){
    clearInterval(serverSaveWatcherTimer);
    serverSaveWatcherTimer = null;
  }
}

function startServerSaveWatcher(){
  if(!supaClient || serverSaveWatcherTimer) return;
  var tick = async function(){
    try{
      var q = await supaClient
        .from(SUPABASE_TABLE)
        .select("created_at,uploaded_by")
        .order("created_at", {ascending:false})
        .limit(1);
      if(q.error || !q.data || !q.data.length) return;
      var row = q.data[0] || {};
      var createdAt = String(row.created_at || "");
      if(!createdAt) return;

      if(!serverSaveWatcherBootstrapped){
        serverSaveWatcherBootstrapped = true;
        serverSaveWatcherLastAt = createdAt;
        return;
      }

      if(createdAt !== serverSaveWatcherLastAt){
        serverSaveWatcherLastAt = createdAt;
        var myEmp = (getLoggedInEmpId() || "").trim();
        var sender = String(row.uploaded_by || "").trim();
        if(sender && myEmp && sender === myEmp) return;
        var byTxt = sender ? (" by EMP-" + sender) : "";
        notifyIfAllowed(
          "Central Data Saved",
          "New burner data was saved" + byTxt + ".",
          "server_save_" + createdAt,
          0
        );
        triggerServerAutoImport("save-watcher");
      }
    }catch(e){}
  };

  tick();
  serverSaveWatcherTimer = setInterval(tick, 10000);
}

function getAdminModeRemainingMs(){
  if(isAdminPortalSessionActive()) return ADMIN_MODE_IDLE_TIMEOUT_MS;
  if(!adminModeActive || !adminModeLastActivityAt) return 0;
  return Math.max(0, ADMIN_MODE_IDLE_TIMEOUT_MS - (Date.now() - adminModeLastActivityAt));
}

function clearAdminModeExpiryTimer(){
  if(adminModeExpiryTimer){
    clearTimeout(adminModeExpiryTimer);
    adminModeExpiryTimer = 0;
  }
}

function updateAdminModeUi(){
  var persistentAdmin = isAdminPortalSessionActive();
  var active = persistentAdmin || !!adminModeActive;
  var badge = document.getElementById("adminModeBadge");
  var toggleBtn = document.getElementById("adminModeToggleBtn");
  var minsLeft = Math.max(1, Math.ceil(getAdminModeRemainingMs() / 60000));
  var badgeTitle = active
    ? (persistentAdmin
      ? "Admin account signed in. Sign out to return to operator mode."
      : ("Admin active for this session. Tap to return to operator mode. Timeout in about " + minsLeft + " min."))
    : "";

  if(document.body){
    document.body.setAttribute("data-user-mode", active ? "admin" : "operator");
  }
  if(badge){
    badge.classList.toggle("active", active);
    badge.setAttribute("aria-hidden", active ? "false" : "true");
    badge.title = badgeTitle;
  }
  if(toggleBtn){
    toggleBtn.style.display = "none";
    toggleBtn.textContent = "Admin Login";
    toggleBtn.classList.toggle("admin-active", active);
    toggleBtn.setAttribute("aria-pressed", active ? "true" : "false");
    toggleBtn.title = persistentAdmin ? "Sign out to leave admin account" : "Admin access is available from the login screen";
  }
  if(typeof notifyAllCuboidHostStates === "function"){
    notifyAllCuboidHostStates();
  }
  if(updateAdminModeUi._lastAdminCalcState !== active){
    updateAdminModeUi._lastAdminCalcState = active;
    if(typeof renderHeatDutyAdminCalcSection === "function" && typeof reformerDashState !== "undefined" && reformerDashState){
      renderHeatDutyAdminCalcSection();
    }
  }
}

function scheduleAdminModeExpiryTimer(){
  clearAdminModeExpiryTimer();
  if(isAdminPortalSessionActive()){
    updateAdminModeUi();
    return;
  }
  if(!adminModeActive) return;
  var remaining = getAdminModeRemainingMs();
  if(remaining <= 0){
    deactivateAdminMode(true, "timeout");
    return;
  }
  adminModeExpiryTimer = setTimeout(function(){
    scheduleAdminModeExpiryTimer();
  }, remaining + 120);
  updateAdminModeUi();
}

function touchAdminModeActivity(){
  if(isAdminPortalSessionActive()){
    adminModeLastActivityAt = Date.now();
    return;
  }
  if(!adminModeActive) return;
  adminModeLastActivityAt = Date.now();
  scheduleAdminModeExpiryTimer();
}

function bindAdminModeActivityListeners(){
  if(adminModeActivityListenersBound) return;
  var kick = function(){
    touchAdminModeActivity();
  };
  ["pointerdown","mousedown","touchstart","keydown"].forEach(function(evtName){
    document.addEventListener(evtName, kick, true);
  });
  window.addEventListener("focus", function(){
    if(adminModeActive) scheduleAdminModeExpiryTimer();
  });
  document.addEventListener("visibilitychange", function(){
    if(adminModeActive && document.visibilityState === "visible"){
      scheduleAdminModeExpiryTimer();
    }
  });
  window.addEventListener("pagehide", function(){
    deactivateAdminMode(false, "pagehide");
  });
  adminModeActivityListenersBound = true;
}

function setAdminPinError(message){
  var err = document.getElementById("adminPinError");
  if(!err) return;
  var msg = String(message || "").trim();
  err.textContent = msg;
  err.style.display = msg ? "block" : "none";
}

function showAdminPinModal(){
  if(isAdminPortalSessionActive()){
    updateAdminModeUi();
    return;
  }
  if(adminModeActive){
    updateAdminModeUi();
    return;
  }
  if(typeof isUserLoggedIn === "function" && !isUserLoggedIn()){
    if(typeof showToast === "function") showToast("⚠ Please sign in first.");
    return;
  }
  if(typeof showToast === "function"){
    showToast("Sign out and log in with admin ID to access admin tools.");
    return;
  }
}

function hideAdminPinModal(){
  var modal = document.getElementById("adminPinModal");
  var input = document.getElementById("adminPinInput");
  var submitBtn = document.getElementById("adminPinSubmitBtn");
  if(modal){
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
  }
  if(input) input.value = "";
  if(submitBtn){
    submitBtn.disabled = false;
    submitBtn.textContent = "Unlock Admin";
  }
  adminPinVerifyBusy = false;
  setAdminPinError("");
}

function activateAdminMode(){
  if(isAdminPortalSessionActive()){
    restoreAdminPortalSession(true);
    return;
  }
  bindAdminModeActivityListeners();
  adminModeActive = true;
  adminModeLastActivityAt = Date.now();
  closeQuickMenu();
  updateAdminModeUi();
  scheduleAdminModeExpiryTimer();
  if(typeof showToast === "function"){
    showToast("🔓 Admin mode enabled for this session");
  }
}

function deactivateAdminMode(showNotice, reason){
  var why = String(reason || "").toLowerCase();
  if(isAdminPortalSessionActive() && why !== "logout" && why !== "login-switch"){
    updateAdminModeUi();
    if(showNotice && typeof showToast === "function"){
      showToast("Sign out to leave admin account.");
    }
    return;
  }
  if(why === "logout" || why === "login-switch"){
    setAdminPortalSessionActive(false);
  }
  var wasActive = !!adminModeActive;
  adminModeActive = false;
  adminModeLastActivityAt = 0;
  clearAdminModeExpiryTimer();
  hideAdminPinModal();
  closeDeviceLoginModal();
  updateAdminModeUi();
  if(wasActive && showNotice && typeof showToast === "function"){
    if(String(reason || "").toLowerCase() === "timeout"){
      showToast("🔒 Admin mode timed out. Returned to operator mode.");
    }else{
      showToast("🔒 Returned to operator mode.");
    }
  }
}

function handleAdminModeQuickMenuAction(){
  if(isAdminPortalSessionActive()){
    closeQuickMenu();
    if(typeof showToast === "function") showToast("Sign out to leave admin account.");
    return;
  }
  if(adminModeActive){
    deactivateAdminMode(true, "manual");
    closeQuickMenu();
    return;
  }
  closeQuickMenu();
  showAdminPinModal();
}

function handleAdminPinKeydown(event){
  var e = event || window.event;
  if(!e) return true;
  if(e.key === "Enter"){
    if(e.preventDefault) e.preventDefault();
    submitAdminPin();
    return false;
  }
  if(e.key === "Escape"){
    if(e.preventDefault) e.preventDefault();
    hideAdminPinModal();
    return false;
  }
  return true;
}

async function submitAdminPin(){
  showAdminPinModal();
}

window.isAdminModeActive = function(){
  return isAdminPortalSessionActive() || !!adminModeActive;
};

function toggleQuickMenu(){
  var panel = document.getElementById("quickMenuPanel");
  var btn = document.getElementById("quickMenuBtn");
  if(!panel) return;
  panel.classList.toggle("open");
  var isOpen = panel.classList.contains("open");
  panel.setAttribute("aria-hidden", isOpen ? "false" : "true");
  if(btn) btn.setAttribute("aria-expanded", isOpen ? "true" : "false");
  if(!panel.classList.contains("open") && typeof closeHeatMapIconMenu === "function"){
    closeHeatMapIconMenu();
  }
}

function isDesktopPrimaryInterfaceViewport(){
  return !(window.matchMedia && window.matchMedia("(max-width: 900px)").matches);
}

function isHeatMapTabEnabled(){
  if(isMobileLandingViewport()) return false;
  var panel = document.getElementById("tab-heatmap");
  var btn = document.getElementById("btab-heatmap");
  return !!(panel && !panel.hasAttribute("hidden") && btn);
}

function isMobileLandingViewport(){
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(max-width:900px)").matches;
}

function getDefaultLiveTab(){
  if(isMobileLandingViewport()) return "burner";
  return isHeatMapTabEnabled() ? "heatmap" : "cuboidstack";
}

function getDesktopPrimaryInterfaceMode(){
  return getDefaultLiveTab();
}

function updateDesktopPrimaryInterfacePickerUi(){
  var wrap = document.getElementById("interfaceModeWrap");
  if(wrap) wrap.style.display = "none";
  var heatBtn = document.getElementById("interfaceModeHeatBtn");
  if(heatBtn){
    var heatActive = isHeatMapTabEnabled() && getDesktopPrimaryInterfaceMode() === "heatmap";
    heatBtn.classList.toggle("active", heatActive);
    heatBtn.setAttribute("aria-pressed", heatActive ? "true" : "false");
  }
}

function applyDesktopPrimaryInterfaceMode(forceSwitch){
  var heatBtn = document.getElementById("btab-heatmap");
  if(heatBtn) heatBtn.style.display = isHeatMapTabEnabled() ? "" : "none";

  updateDesktopPrimaryInterfacePickerUi();

  if(!forceSwitch) return;
  if(typeof isUserLoggedIn === "function" && !isUserLoggedIn()) return;
  var active = document.querySelector(".tab-panel.tab-active");
  var activeTab = active && active.id ? active.id.replace("tab-", "") : "";
  if((!activeTab || activeTab === "heatmap") && !isHeatMapTabEnabled() && typeof switchTab === "function"){
    switchTab(getDefaultLiveTab());
  }
}

function setDesktopPrimaryInterfaceMode(mode){
  applyDesktopPrimaryInterfaceMode(true);
  closeQuickMenu();
}

function closeQuickMenu(){
  var panel = document.getElementById("quickMenuPanel");
  var btn = document.getElementById("quickMenuBtn");
  if(!panel) return;
  panel.classList.remove("open");
  panel.setAttribute("aria-hidden", "true");
  if(btn) btn.setAttribute("aria-expanded", "false");
  if(typeof closeHeatMapIconMenu === "function"){
    closeHeatMapIconMenu();
  }
}

function logout(){
  deactivateAdminMode(false, "logout");
  stopServerSaveWatcher();
  stopRealtimeNotifyEnsureLoop();
  cleanupRealtimeNotifyChannel();
  clearLoginState();
  location.reload();
}

/* ── Change Password ── */
function showChangePasswordModal(){
  var m = document.getElementById("changePwModal");
  if(m){ m.style.display="flex"; }
  /* Clear fields */
  ["cpw-empid","cpw-new","cpw-confirm"].forEach(function(id){ var el=document.getElementById(id); if(el) el.value=""; });
  var e=document.getElementById("cpw-error"); if(e) e.style.display="none";
  var s=document.getElementById("cpw-success"); if(s) s.style.display="none";
}
function hideChangePasswordModal(){
  var m = document.getElementById("changePwModal");
  if(m) m.style.display="none";
}
async function doChangePassword(){
  var errEl  = document.getElementById("cpw-error");
  var sucEl  = document.getElementById("cpw-success");
  errEl.style.display="none"; sucEl.style.display="none";

  var empId  = document.getElementById("cpw-empid").value.trim();
  var newPw  = document.getElementById("cpw-new").value;
  var conPw  = document.getElementById("cpw-confirm").value;

  if(!empId){ errEl.textContent="Please enter Employee ID."; errEl.style.display="block"; return; }
  if(!newPw || newPw.length < 4){ errEl.textContent="New password must be at least 4 characters."; errEl.style.display="block"; return; }
  if(newPw !== conPw){ errEl.textContent="New passwords do not match."; errEl.style.display="block"; return; }

  var enteredOtp = prompt("Enter OTP to confirm password change:");
  if(enteredOtp === null){ errEl.textContent="Password change cancelled. OTP not entered."; errEl.style.display="block"; return; }
  enteredOtp = String(enteredOtp).trim();
  if(!enteredOtp){
    errEl.textContent="Password change cancelled. OTP not entered.";
    errEl.style.display="block";
    return;
  }
  try{
    var upd = await scadaServerApiSendJson("/password", "POST", {
      empId: empId,
      otp: enteredOtp,
      newPassword: newPw
    }, CENTRAL_AUTH_TIMEOUT_MS + 4000);
    if(upd && isSha256Hex(upd.password_hash)){
      centralPasswordHashCache = String(upd.password_hash).toLowerCase();
      saveCentralAuthCacheToStorage();
    }
  }catch(e){
    var payload = e && e.payload ? e.payload : null;
    var code = String((payload && (payload.error || payload.message)) || "").trim();
    if(code === "otp_not_configured"){
      errEl.textContent="Central OTP is not configured. Contact admin.";
    }else if(code === "invalid_otp"){
      errEl.textContent="Invalid OTP. Password not changed.";
    }else if(code === "invalid_new_password"){
      errEl.textContent="New password must be at least 4 characters.";
    }else if(code === "missing_emp_id"){
      errEl.textContent="Please enter Employee ID.";
    }else{
      errEl.textContent="Central password update failed.";
    }
    errEl.style.display="block";
    return;
  }
  clearLegacyPasswordOverrides();
  sucEl.textContent="Password changed successfully for all PCs.";
  sucEl.style.display="block";
  errEl.style.display="none";
  /* Clear inputs */
  ["cpw-empid","cpw-new","cpw-confirm"].forEach(function(id){ var el=document.getElementById(id); if(el) el.value=""; });
  /* Auto-close after 2 seconds */
  setTimeout(function(){ hideChangePasswordModal(); if(typeof showToast==="function") showToast("🔑 Password changed successfully"); }, 2000);
}
/* Click outside to close */
document.addEventListener("DOMContentLoaded",function(){
  var m=document.getElementById("changePwModal");
  if(m) m.addEventListener("click",function(e){ if(e.target===this) hideChangePasswordModal(); });
});

if(isUserLoggedIn()){
  primeMobileShellBootVisibility();
  document.getElementById("loginScreen").style.display="none";
  setSessionIdentityLabel(getLoggedInEmpId(), getStoredUserRole() === "admin" || isAdminPortalSessionActive());
}

/* ==================================================
   CLOCK
================================================== */
function updateClock(){
  const now=new Date();
  const s=now.toLocaleDateString("en-IN")+"  "+now.toLocaleTimeString("en-IN");
  const c=document.getElementById("clock");
  const c2=document.getElementById("ls-clock");
  if(c)  c.textContent=s;
  if(c2) c2.textContent=s;
}
function updateLastSyncLabel(ts){
  var ls = document.getElementById("lastSync");
  if(!ls) return;
  var d = ts instanceof Date ? ts : new Date(ts || Date.now());
  if(isNaN(d.getTime())) d = new Date();
  ls.textContent = d.toLocaleDateString("en-IN") + " " + d.toLocaleTimeString("en-IN");
}
function formatSyncHealthTime(ts){
  var d = ts instanceof Date ? ts : new Date(ts || Date.now());
  if(isNaN(d.getTime())) d = new Date();
  var ddmmyy = d.toLocaleDateString("en-IN", { day:"2-digit", month:"2-digit", year:"2-digit" });
  var hhmm = d.toLocaleTimeString("en-IN", { hour:"2-digit", minute:"2-digit" });
  return ddmmyy + " " + hhmm;
}
function setSyncHealth(state, detail, ts){
  var chip = document.getElementById("syncHealthChip");
  var text = document.getElementById("syncHealthText");
  if(!chip || !text) return;

  var label = "Checking";
  var cls = "sync-syncing";
  if(state === "ok"){
    label = "Server OK";
    cls = "sync-ok";
  }else if(state === "queued"){
    label = "Queued";
    cls = "sync-queued";
  }else if(state === "error"){
    label = "Sync Error";
    cls = "sync-error";
  }else if(state === "syncing"){
    label = "Syncing";
    cls = "sync-syncing";
  }

  chip.classList.remove("sync-ok","sync-queued","sync-error","sync-syncing");
  chip.classList.add(cls);

  var suffix = "";
  if(ts) suffix = formatSyncHealthTime(ts);
  if(detail){
    suffix = suffix ? (suffix + " · " + detail) : String(detail);
  }
  var msg = suffix ? (label + " · " + suffix) : label;
  text.textContent = msg;

  var lastErr = "";
  try{
    if(typeof lastServerSyncError === "string" && lastServerSyncError.trim()){
      lastErr = lastServerSyncError.trim();
    }
  }catch(e){}
  chip.title = lastErr ? (msg + " | " + lastErr) : msg;
}
function syncHealthMarkOk(ts, note){
  setSyncHealth("ok", note || "", ts || new Date());
}
function syncHealthMarkQueued(note){
  setSyncHealth("queued", note || "Waiting for network");
}
function syncHealthMarkError(note){
  setSyncHealth("error", note || "Check network and refresh");
}
function syncHealthMarkSyncing(note){
  setSyncHealth("syncing", note || "Working");
}
var syncDebugStickyFailUntil = 0;
function normalizeSyncDebugDetail(detail){
  var t = String(detail || "").replace(/\s+/g, " ").trim();
  if(!t) return "";
  if(t.length > 70) t = t.slice(0, 67) + "...";
  return t;
}
function setSyncDebug(endpoint, code, detail, level, force){
  var chip = document.getElementById("syncDebugChip");
  var text = document.getElementById("syncDebugText");
  if(!chip || !text) return;
  var now = Date.now();
  var lvl = String(level || "info").toLowerCase();
  var ep = String(endpoint || "Sync").trim();
  if(!ep) ep = "Sync";
  var sc = (code == null || code === "") ? "--" : String(code).trim();
  var dt = normalizeSyncDebugDetail(detail);

  if(!force && lvl !== "fail" && syncDebugStickyFailUntil > now){
    return;
  }
  if(lvl === "fail"){
    syncDebugStickyFailUntil = now + 45000;
  }else if(force){
    syncDebugStickyFailUntil = 0;
  }

  chip.classList.remove("sync-debug-ok", "sync-debug-fail", "sync-debug-info");
  if(lvl === "ok"){
    chip.classList.add("sync-debug-ok");
  }else if(lvl === "fail"){
    chip.classList.add("sync-debug-fail");
  }else{
    chip.classList.add("sync-debug-info");
  }

  var msg = "DBG " + ep + " " + sc;
  if(dt) msg += " · " + dt;
  text.textContent = msg;
  chip.title = msg + " · " + new Date(now).toLocaleTimeString("en-IN");
}
function clearSyncDebug(detail){
  setSyncDebug("Sync", "--", detail || "idle", "info", true);
}
setInterval(updateClock,1000);
updateClock();
syncHealthMarkSyncing("Checking server");
clearSyncDebug("Checking server");

/* ==================================================
   DATA
================================================== */
function buildDefaultData(){
  const d={};
  var patterns = [
    ["N","O","N","B","N","O","N","O","B","N","O","N","O","N","O"],
    ["O","N","O","N","O","B","O","N","O","N","B","O","N","O","N"],
    ["B","N","O","N","N","O","N","O","N","O","N","O","B","N","O"],
    ["N","O","B","O","N","O","N","B","O","N","O","N","O","O","N"],
    ["O","N","N","O","B","N","O","N","O","B","N","O","N","N","O"],
    ["N","B","O","N","O","N","O","N","B","O","N","O","N","O","N"]
  ];
  WALL_NAMES.forEach(function(w,wi){
    d[w]=[];
    for(var ri=0;ri<ROWS;ri++){
      var patIdx = (ri + wi) % patterns.length;
      d[w].push(patterns[patIdx].slice());
    }
  });
  return d;
}

var data={};
var burnerOpeningData={};

function normalizeBurnerOpeningValue(raw, state){
  var s = normalizeBurnerStateSnapshotValue(state);
  var fallback = (s === "C") ? 0 : 100;
  var hasRaw = !(raw == null || raw === "");
  var n = Number(raw);
  if(!hasRaw || !isFinite(n) || n < 0) n = fallback;
  n = Math.round(n / BURNER_OPENING_STEP) * BURNER_OPENING_STEP;
  n = Math.max(s === "C" ? BURNER_OPENING_MIN : BURNER_OPENING_ACTIVE_MIN, Math.min(BURNER_OPENING_MAX, n));
  return n;
}

function normalizeBurnerStateOpeningPair(state, opening){
  var nextState = normalizeBurnerStateSnapshotValue(state);
  var nextOpening = normalizeBurnerOpeningValue(opening, nextState);
  if(nextOpening <= 0){
    nextState = "C";
    nextOpening = 0;
  }
  if(nextState === "C") nextOpening = 0;
  return {
    state: nextState,
    opening: nextOpening
  };
}

function buildDefaultBurnerOpeningData(sourceData){
  var src = (sourceData && typeof sourceData === "object") ? sourceData : buildDefaultData();
  var out = {};
  WALL_NAMES.forEach(function(w){
    out[w] = [];
    for(var ri=0; ri<ROWS; ri++){
      var srcRow = Array.isArray(src[w] && src[w][ri]) ? src[w][ri] : [];
      var row = [];
      for(var ci=0; ci<BURNERS; ci++){
        row.push(normalizeBurnerOpeningValue(null, srcRow[ci]));
      }
      out[w].push(row);
    }
  });
  return out;
}

function sanitizeBurnerOpeningShape(source, stateSource){
  var src = (source && typeof source === "object") ? source : {};
  var states = (stateSource && typeof stateSource === "object") ? stateSource : data;
  var out = {};
  WALL_NAMES.forEach(function(w){
    var srcRows = Array.isArray(src[w]) ? src[w] : [];
    out[w] = [];
    for(var ri=0; ri<ROWS; ri++){
      var srcRow = Array.isArray(srcRows[ri]) ? srcRows[ri] : [];
      var stateRow = Array.isArray(states[w] && states[w][ri]) ? states[w][ri] : [];
      var row = [];
      for(var ci=0; ci<BURNERS; ci++){
        row.push(normalizeBurnerOpeningValue(srcRow[ci], stateRow[ci]));
      }
      out[w].push(row);
    }
  });
  return out;
}

function loadBurnerOpeningData(){
  try{
    var raw = localStorage.getItem("burnerOpeningData");
    if(raw){
      var parsed = JSON.parse(raw);
      burnerOpeningData = sanitizeBurnerOpeningShape(parsed, data);
      return;
    }
  }catch(e){}
  burnerOpeningData = buildDefaultBurnerOpeningData(data);
}

function saveBurnerOpeningData(){
  localStorage.setItem("burnerOpeningData", JSON.stringify(sanitizeBurnerOpeningShape(burnerOpeningData, data)));
  if(typeof scheduleCuboidPanelRefresh === "function") scheduleCuboidPanelRefresh(20, false);
  if(typeof scheduleCuboidFrameDataPush === "function") scheduleCuboidFrameDataPush(10, false);
}

function getBurnerOpeningValue(wallName, ri, ci, state){
  if(!burnerOpeningData || typeof burnerOpeningData !== "object"){
    burnerOpeningData = buildDefaultBurnerOpeningData(data);
  }
  var wallRows = burnerOpeningData[wallName];
  if(!Array.isArray(wallRows) || !Array.isArray(wallRows[ri])) return normalizeBurnerOpeningValue(null, state);
  return normalizeBurnerOpeningValue(wallRows[ri][ci], state);
}

function setBurnerOpeningValue(wallName, ri, ci, value, state){
  burnerOpeningData = sanitizeBurnerOpeningShape(burnerOpeningData, data);
  burnerOpeningData[wallName][ri][ci] = normalizeBurnerOpeningValue(value, state);
}

function reconcileBurnerStateOpeningStores(shouldPersist){
  data = sanitizeBurnerSnapshotShape(data);
  burnerOpeningData = sanitizeBurnerOpeningShape(burnerOpeningData, data);
  var changed = false;
  WALL_NAMES.forEach(function(wallName){
    for(var ri=0; ri<ROWS; ri++){
      for(var ci=0; ci<BURNERS; ci++){
        var pair = normalizeBurnerStateOpeningPair(data[wallName][ri][ci], burnerOpeningData[wallName][ri][ci]);
        if(data[wallName][ri][ci] !== pair.state){
          data[wallName][ri][ci] = pair.state;
          changed = true;
        }
        if(burnerOpeningData[wallName][ri][ci] !== pair.opening){
          burnerOpeningData[wallName][ri][ci] = pair.opening;
          changed = true;
        }
      }
    }
  });
  if(changed && shouldPersist){
    saveData();
    saveBurnerOpeningData();
  }
  return changed;
}

function loadData(){
  try{
    var raw=localStorage.getItem("burnerData");
    if(raw){var p=JSON.parse(raw);if(p && typeof p==='object' && Object.keys(p).length>0){data=p;return;}}
  }catch(e){/* localStorage might not be available */}
  try{ data=buildDefaultData(); }catch(e2){ data={}; }
}
function saveData(){
  localStorage.setItem("burnerData",JSON.stringify(data));
  if(typeof invalidateCuboidRefreshCaches === "function") invalidateCuboidRefreshCaches();
  if(typeof isHeatMapTabEnabled === "function" && isHeatMapTabEnabled() && typeof requestHeatMapRender === "function") requestHeatMapRender(0);
  if(typeof scheduleCuboidPanelRefresh === "function") scheduleCuboidPanelRefresh(70, false);
  if(typeof scheduleCuboidFrameDataPush === "function") scheduleCuboidFrameDataPush(12, false);
}

/* ==================================================
   PENDING BURNER CHANGES
================================================== */
var burnerPending = {}; /* {wallName: {ri_ci:{state,opening,prevState,prevOpening}}} — staged, not yet saved */

function hasBurnerPendingChanges(){
  return Object.keys(burnerPending || {}).some(function(wallName){
    return burnerPending[wallName] && Object.keys(burnerPending[wallName]).length > 0;
  });
}

function syncBurnerUnsavedBadge(){
  var badge = document.getElementById("burnerUnsavedBadge");
  var dirty = hasBurnerPendingChanges();
  if(badge) badge.style.display = dirty ? "inline-flex" : "none";
  if(!dirty) burnerPending = {};
}

function markBurnerUnsaved(){
  syncBurnerUnsavedBadge();
}
function clearBurnerUnsaved(){
  burnerPending = {};
  syncBurnerUnsavedBadge();
}
function commitBurnerPending(){
  if(!hasBurnerPendingChanges()) return;
  if(typeof closeBurnerCellEditor === "function") closeBurnerCellEditor();
  /* data object is already updated in-place during staging — just persist */
  saveData();
  saveBurnerOpeningData();
  clearBurnerUnsaved();
}

var wallSeverity={};
var masterAlarmActive=false;
var currentAlarmReasonKey="";
var silencedAlarmReasonKey="";
var burnerMobileResizeTimer = null;
var burnerMobileActiveWall = (function(){
  var fallback = WALL_NAMES[0] || "A";
  try{
    var saved = String(localStorage.getItem("burner-mobile-wall") || "").toUpperCase().trim();
    if(saved && WALL_NAMES.indexOf(saved) >= 0) return saved;
  }catch(e){}
  return fallback;
})();

function isBurnerSingleWallMode(){
  return (
    (window.matchMedia && window.matchMedia("(max-width: 900px)").matches) ||
    (window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches)
  );
}

function normalizeBurnerWallKey(wall){
  var key = String(wall || "").toUpperCase().trim();
  return WALL_NAMES.indexOf(key) >= 0 ? key : "";
}

function syncBurnerMobileSwitcherVisibility(){
  var wrap = document.getElementById("burner-mobile-wall-switch");
  if(!wrap) return;
  wrap.style.display = isBurnerSingleWallMode() ? "flex" : "none";
}

function updateBurnerMobileWallButtons(){
  var wrap = document.getElementById("burner-mobile-wall-switch");
  if(!wrap) return;
  var btns = wrap.querySelectorAll(".burner-mobile-wall-btn");
  btns.forEach(function(btn){
    var wall = normalizeBurnerWallKey(btn.getAttribute("data-wall"));
    btn.classList.toggle("burner-mobile-wall-btn-active", !!wall && wall === burnerMobileActiveWall);
  });
}

function persistBurnerMobileWallKey(){
  try{ localStorage.setItem("burner-mobile-wall", burnerMobileActiveWall); }catch(e){}
}

function ensureBurnerMobileWallFallback(){
  var cards = document.querySelectorAll("#walls .wall[data-wall]");
  if(!cards.length) return;
  var found = false;
  cards.forEach(function(card){
    if(card.getAttribute("data-wall") === burnerMobileActiveWall) found = true;
  });
  if(found) return;
  var first = normalizeBurnerWallKey(cards[0].getAttribute("data-wall"));
  if(first) burnerMobileActiveWall = first;
}

function applyBurnerMobileWallFilter(){
  syncBurnerMobileSwitcherVisibility();

  var walls = document.querySelectorAll("#walls .wall");
  var blocks = document.querySelectorAll("#analysisContainer .analysis-block");
  var singleMode = isBurnerSingleWallMode();

  ensureBurnerMobileWallFallback();

  walls.forEach(function(card){
    if(!singleMode){
      card.style.display = "";
      return;
    }
    var wall = normalizeBurnerWallKey(card.getAttribute("data-wall"));
    card.style.display = (!!wall && wall === burnerMobileActiveWall) ? "block" : "none";
  });

  blocks.forEach(function(block){
    if(!singleMode){
      block.style.display = "";
      return;
    }
    var wall = normalizeBurnerWallKey(block.getAttribute("data-wall-analysis"));
    block.style.display = (!!wall && wall === burnerMobileActiveWall) ? "block" : "none";
  });

  updateBurnerMobileWallButtons();
}

function setBurnerMobileWall(wall){
  var next = normalizeBurnerWallKey(wall);
  if(!next) return;
  burnerMobileActiveWall = next;
  persistBurnerMobileWallKey();
  applyBurnerMobileWallFilter();
}

function getBurnerStateShortLabel(state){
  var s = normalizeBurnerStateSnapshotValue(state);
  return (BURNER_STATE_META[s] && BURNER_STATE_META[s].short) ? BURNER_STATE_META[s].short : s;
}

function getBurnerStateLabel(state){
  var s = normalizeBurnerStateSnapshotValue(state);
  return (BURNER_STATE_META[s] && BURNER_STATE_META[s].label) ? BURNER_STATE_META[s].label : s;
}

function getBurnerOpeningDisplayText(opening, state){
  var val = normalizeBurnerOpeningValue(opening, state);
  return val + "%";
}

function getBurnerCellTip(wallName, ri, ci, state, opening, pending){
  var tip = "Wall " + wallName + " · R" + (ri + 1) + " B" + (ci + 1) + " · " + getBurnerStateLabel(state) + " · Opening " + getBurnerOpeningDisplayText(opening, state);
  if(pending) tip += " (unsaved)";
  return tip;
}

function stageBurnerCellChange(wallName, ri, ci, patch){
  patch = patch || {};
  var key = ri + "_" + ci;
  var currentState = normalizeBurnerStateSnapshotValue(data[wallName][ri][ci]);
  var currentOpening = getBurnerOpeningValue(wallName, ri, ci, currentState);
  var existing = burnerPending[wallName] && burnerPending[wallName][key] ? burnerPending[wallName][key] : null;
  var originalState = existing ? normalizeBurnerStateSnapshotValue(existing.prevState) : currentState;
  var originalOpening = existing ? normalizeBurnerOpeningValue(existing.prevOpening, originalState) : currentOpening;

  var nextState = (patch.state != null) ? normalizeBurnerStateSnapshotValue(patch.state) : currentState;
  var nextOpening = (patch.opening != null) ? normalizeBurnerOpeningValue(patch.opening, nextState) : currentOpening;

  if(currentState === "C" && nextState !== "C" && patch.opening == null && currentOpening === 0){
    nextOpening = 100;
  }
  var nextPair = normalizeBurnerStateOpeningPair(nextState, nextOpening);
  nextState = nextPair.state;
  nextOpening = nextPair.opening;

  data[wallName][ri][ci] = nextState;
  setBurnerOpeningValue(wallName, ri, ci, nextOpening, nextState);

  if(nextState === originalState && nextOpening === originalOpening){
    if(burnerPending[wallName]) delete burnerPending[wallName][key];
    if(burnerPending[wallName] && !Object.keys(burnerPending[wallName]).length) delete burnerPending[wallName];
  }else{
    if(!burnerPending[wallName]) burnerPending[wallName] = {};
    burnerPending[wallName][key] = {
      prevState: originalState,
      prevOpening: originalOpening,
      state: nextState,
      opening: nextOpening
    };
  }
  syncBurnerUnsavedBadge();
  return {
    state: nextState,
    opening: nextOpening,
    stateChanged: nextState !== currentState,
    openingChanged: nextOpening !== currentOpening
  };
}

function ensureBurnerCellTrigger(td, wallName, ri, ci){
  var btn = td.querySelector(".burner-cell-trigger");
  if(btn) return btn;
  btn = document.createElement("button");
  btn.type = "button";
  btn.className = "burner-cell-trigger";
  btn.setAttribute("data-wall", wallName);
  btn.setAttribute("data-row", String(ri));
  btn.setAttribute("data-col", String(ci));
  btn.innerHTML = '<span class="burner-cell-state"></span><span class="burner-cell-opening"></span>';
  btn.addEventListener("click", function(ev){
    ev.preventDefault();
    ev.stopPropagation();
    openBurnerCellEditor(td, wallName, ri, ci);
  });
  td.appendChild(btn);
  return btn;
}

function updateBurnerCellVisual(td, wallName, ri, ci){
  if(!td) return;
  var state = normalizeBurnerStateSnapshotValue(data[wallName][ri][ci]);
  var opening = getBurnerOpeningValue(wallName, ri, ci, state);
  var pending = !!(burnerPending[wallName] && burnerPending[wallName][ri + "_" + ci]);
  var btn = ensureBurnerCellTrigger(td, wallName, ri, ci);
  var stateEl = btn.querySelector(".burner-cell-state");
  var openingEl = btn.querySelector(".burner-cell-opening");

  ["B","N","O","C"].forEach(function(code){ td.classList.remove(code); });
  td.classList.add(state);
  td.classList.toggle("burner-pending", pending);
  btn.classList.toggle("burner-cell-trigger-pending", pending);
  td.setAttribute("data-tip", getBurnerCellTip(wallName, ri, ci, state, opening, pending));
  btn.setAttribute("aria-label", getBurnerCellTip(wallName, ri, ci, state, opening, pending));
  if(stateEl) stateEl.textContent = getBurnerStateShortLabel(state);
  if(openingEl) openingEl.textContent = getBurnerOpeningDisplayText(opening, state);
}

function refreshBurnerWallSeverityBars(){
  var walls = document.querySelectorAll("#walls .wall[data-wall]");
  walls.forEach(function(wallCard){
    var wallName = normalizeBurnerWallKey(wallCard.getAttribute("data-wall"));
    if(!wallName) return;
    var sev = wallSeverity[wallName] || "normal";
    var bar = wallCard.querySelector(".wall-alarm");
    if(!bar) return;
    bar.className = "wall-alarm severity-" + sev;
    if(sev !== "normal") bar.classList.add("blink-" + sev);
    bar.dataset.wall = wallName;
    bar.innerText = "Wall " + wallName + "  —  " + sev.toUpperCase();
  });
}

var burnerCellEditor = null;
var burnerCellEditorState = null;

function ensureBurnerCellEditor(){
  if(burnerCellEditor) return burnerCellEditor;
  var editor = document.createElement("div");
  editor.id = "burnerCellEditor";
  editor.className = "burner-cell-editor";
  editor.hidden = true;
  editor.innerHTML =
    '<div class="burner-cell-editor-head">'
      + '<div class="burner-cell-editor-loc" data-burner-editor-loc></div>'
      + '<div class="burner-cell-editor-meta" data-burner-editor-meta></div>'
    + '</div>'
    + '<div class="burner-cell-editor-group">'
      + '<div class="burner-cell-editor-label">Burner State</div>'
      + '<div class="burner-cell-editor-state-grid">'
        + '<button type="button" class="burner-cell-editor-state-btn" data-burner-editor-state="B" data-state="B"><span class="burner-cell-editor-state-code">B</span><span class="burner-cell-editor-state-name">Both</span></button>'
        + '<button type="button" class="burner-cell-editor-state-btn" data-burner-editor-state="N" data-state="N"><span class="burner-cell-editor-state-code">N</span><span class="burner-cell-editor-state-name">NG</span></button>'
        + '<button type="button" class="burner-cell-editor-state-btn" data-burner-editor-state="O" data-state="O"><span class="burner-cell-editor-state-code">O</span><span class="burner-cell-editor-state-name">Off Gas</span></button>'
        + '<button type="button" class="burner-cell-editor-state-btn" data-burner-editor-state="C" data-state="C"><span class="burner-cell-editor-state-code">C</span><span class="burner-cell-editor-state-name">Cold</span></button>'
      + '</div>'
    + '</div>'
    + '<div class="burner-cell-editor-group">'
      + '<div class="burner-cell-editor-label-row">'
        + '<span class="burner-cell-editor-label">Opening Percentage</span>'
        + '<span class="burner-cell-editor-value" data-burner-editor-opening>0%</span>'
      + '</div>'
      + '<input class="burner-cell-editor-slider" data-burner-editor-slider type="range" min="' + BURNER_OPENING_MIN + '" max="' + BURNER_OPENING_MAX + '" step="' + BURNER_OPENING_STEP + '" value="100">'
    + '</div>';
  document.body.appendChild(editor);
  editor.addEventListener("click", function(ev){ ev.stopPropagation(); });
  editor.addEventListener("click", function(ev){
    var btn = ev.target && ev.target.closest ? ev.target.closest("[data-burner-editor-state]") : null;
    if(!btn || !burnerCellEditorState) return;
    var td = burnerCellEditorState.anchor;
    var result = stageBurnerCellChange(burnerCellEditorState.wallName, burnerCellEditorState.ri, burnerCellEditorState.ci, {
      state: btn.getAttribute("data-burner-editor-state")
    });
    updateBurnerCellVisual(td, burnerCellEditorState.wallName, burnerCellEditorState.ri, burnerCellEditorState.ci);
    td.classList.add("burner-editor-open");
    if(result.stateChanged) generateAnalysis({ skipRender: true });
    updateBurnerCellEditorUI();
    positionBurnerCellEditor();
  });
  var slider = editor.querySelector("[data-burner-editor-slider]");
  if(slider){
    slider.addEventListener("input", function(){
      if(!burnerCellEditorState || slider.disabled) return;
      var td = burnerCellEditorState.anchor;
      stageBurnerCellChange(burnerCellEditorState.wallName, burnerCellEditorState.ri, burnerCellEditorState.ci, {
        opening: Number(slider.value)
      });
      updateBurnerCellVisual(td, burnerCellEditorState.wallName, burnerCellEditorState.ri, burnerCellEditorState.ci);
      td.classList.add("burner-editor-open");
      updateBurnerCellEditorUI();
    });
  }
  document.addEventListener("click", function(ev){
    if(!burnerCellEditor || burnerCellEditor.hidden) return;
    if(burnerCellEditor.contains(ev.target)) return;
    if(burnerCellEditorState && burnerCellEditorState.anchor && burnerCellEditorState.anchor.contains(ev.target)) return;
    closeBurnerCellEditor();
  });
  document.addEventListener("keydown", function(ev){
    if(ev.key === "Escape") closeBurnerCellEditor();
  });
  window.addEventListener("resize", closeBurnerCellEditor);
  window.addEventListener("scroll", closeBurnerCellEditor, true);
  burnerCellEditor = editor;
  return burnerCellEditor;
}

function updateBurnerCellEditorUI(){
  if(!burnerCellEditorState) return;
  var editor = ensureBurnerCellEditor();
  var wallName = burnerCellEditorState.wallName;
  var ri = burnerCellEditorState.ri;
  var ci = burnerCellEditorState.ci;
  var state = normalizeBurnerStateSnapshotValue(data[wallName][ri][ci]);
  var opening = getBurnerOpeningValue(wallName, ri, ci, state);
  var loc = editor.querySelector("[data-burner-editor-loc]");
  var meta = editor.querySelector("[data-burner-editor-meta]");
  var openingEl = editor.querySelector("[data-burner-editor-opening]");
  var slider = editor.querySelector("[data-burner-editor-slider]");
  var activeMin = BURNER_OPENING_ACTIVE_MIN;
  editor.dataset.state = state;
  if(loc) loc.textContent = "Wall " + wallName + " · R" + (ri + 1) + " B" + (ci + 1);
  if(meta) meta.textContent = getBurnerStateLabel(state);
  if(openingEl) openingEl.textContent = getBurnerOpeningDisplayText(opening, state);
  if(slider){
    slider.min = state === "C" ? String(BURNER_OPENING_MIN) : String(activeMin);
    slider.value = String(opening);
    slider.disabled = (state === "C");
  }
  var stateButtons = editor.querySelectorAll("[data-burner-editor-state]");
  stateButtons.forEach(function(btn){
    btn.classList.toggle("is-active", btn.getAttribute("data-burner-editor-state") === state);
  });
}

function positionBurnerCellEditor(){
  if(!burnerCellEditorState || !burnerCellEditor || burnerCellEditor.hidden) return;
  var anchor = burnerCellEditorState.anchor;
  if(!anchor || !document.body.contains(anchor)) return;
  var rect = anchor.getBoundingClientRect();
  var editorRect = burnerCellEditor.getBoundingClientRect();
  var margin = 10;
  var top = rect.bottom + 10;
  var left = rect.left + (rect.width / 2) - (editorRect.width / 2);
  if(left < margin) left = margin;
  if(left + editorRect.width > window.innerWidth - margin){
    left = window.innerWidth - editorRect.width - margin;
  }
  if(top + editorRect.height > window.innerHeight - margin){
    top = rect.top - editorRect.height - 10;
  }
  if(top < margin) top = margin;
  burnerCellEditor.style.left = Math.round(left) + "px";
  burnerCellEditor.style.top = Math.round(top) + "px";
}

function openBurnerCellEditor(td, wallName, ri, ci){
  if(!td) return;
  var sameCell = burnerCellEditorState
    && burnerCellEditorState.anchor === td
    && burnerCellEditor
    && !burnerCellEditor.hidden;
  if(sameCell){
    closeBurnerCellEditor();
    return;
  }
  closeBurnerCellEditor();
  var editor = ensureBurnerCellEditor();
  burnerCellEditorState = { anchor: td, wallName: wallName, ri: ri, ci: ci };
  td.classList.add("burner-editor-open");
  editor.hidden = false;
  updateBurnerCellEditorUI();
  positionBurnerCellEditor();
}

function closeBurnerCellEditor(){
  if(burnerCellEditorState && burnerCellEditorState.anchor){
    burnerCellEditorState.anchor.classList.remove("burner-editor-open");
  }
  burnerCellEditorState = null;
  if(burnerCellEditor){
    burnerCellEditor.hidden = true;
  }
}

var cuboidBurnerEditor = null;
var cuboidBurnerEditorState = null;

function ensureCuboidBurnerEditor(){
  if(cuboidBurnerEditor) return cuboidBurnerEditor;
  var editor = document.createElement("div");
  editor.id = "cuboidBurnerEditor";
  editor.className = "burner-cell-editor cuboid-burner-editor";
  editor.hidden = true;
  editor.innerHTML =
    '<div class="burner-cell-editor-head">'
      + '<div class="burner-cell-editor-loc" data-cuboid-burner-loc></div>'
      + '<div class="burner-cell-editor-meta" data-cuboid-burner-meta></div>'
    + '</div>'
    + '<div class="burner-cell-editor-group">'
      + '<div class="burner-cell-editor-label">Burner State</div>'
      + '<div class="burner-cell-editor-state-grid">'
        + '<button type="button" class="burner-cell-editor-state-btn" data-cuboid-burner-state="B" data-state="B"><span class="burner-cell-editor-state-code">B</span><span class="burner-cell-editor-state-name">Both</span></button>'
        + '<button type="button" class="burner-cell-editor-state-btn" data-cuboid-burner-state="N" data-state="N"><span class="burner-cell-editor-state-code">N</span><span class="burner-cell-editor-state-name">NG</span></button>'
        + '<button type="button" class="burner-cell-editor-state-btn" data-cuboid-burner-state="O" data-state="O"><span class="burner-cell-editor-state-code">O</span><span class="burner-cell-editor-state-name">Off Gas</span></button>'
        + '<button type="button" class="burner-cell-editor-state-btn" data-cuboid-burner-state="C" data-state="C"><span class="burner-cell-editor-state-code">C</span><span class="burner-cell-editor-state-name">Cold</span></button>'
      + '</div>'
    + '</div>'
    + '<div class="burner-cell-editor-group">'
      + '<div class="burner-cell-editor-label-row">'
        + '<span class="burner-cell-editor-label">Opening Percentage</span>'
        + '<span class="burner-cell-editor-value" data-cuboid-burner-opening>0%</span>'
      + '</div>'
      + '<input class="burner-cell-editor-slider" data-cuboid-burner-slider type="range" min="' + BURNER_OPENING_MIN + '" max="' + BURNER_OPENING_MAX + '" step="' + BURNER_OPENING_STEP + '" value="100">'
    + '</div>';
  document.body.appendChild(editor);
  editor.addEventListener("click", function(ev){ ev.stopPropagation(); });
  editor.addEventListener("click", function(ev){
    var btn = ev.target && ev.target.closest ? ev.target.closest("[data-cuboid-burner-state]") : null;
    if(!btn) return;
    applyCuboidBurnerEditorPatch({
      state: btn.getAttribute("data-cuboid-burner-state")
    });
  });
  var slider = editor.querySelector("[data-cuboid-burner-slider]");
  if(slider){
    slider.addEventListener("input", function(){
      if(slider.disabled) return;
      applyCuboidBurnerEditorPatch({
        opening: Number(slider.value)
      });
    });
  }
  document.addEventListener("click", function(ev){
    if(!cuboidBurnerEditor || cuboidBurnerEditor.hidden) return;
    if(cuboidBurnerEditor.contains(ev.target)) return;
    closeCuboidBurnerEditor();
  });
  document.addEventListener("keydown", function(ev){
    if(ev.key === "Escape") closeCuboidBurnerEditor();
  });
  window.addEventListener("resize", closeCuboidBurnerEditor);
  window.addEventListener("scroll", closeCuboidBurnerEditor, true);
  cuboidBurnerEditor = editor;
  return cuboidBurnerEditor;
}

function closeCuboidBurnerEditor(){
  cuboidBurnerEditorState = null;
  if(cuboidBurnerEditor){
    cuboidBurnerEditor.hidden = true;
  }
}

function isCuboidBurnerEditingLive(){
  if(typeof isCuboidTabActive === "function" && !isCuboidTabActive()) return false;
  var snapshot = refreshCuboidRenderSnapshot(false) || getCuboidRenderSnapshot(false);
  return !!(
    snapshot
    && !snapshot.filterActive
    && snapshot.burnerSource === "live"
    && snapshot.openingSource === "live"
  );
}

function updateCuboidBurnerEditorLinkedCell(){
  if(!cuboidBurnerEditorState) return;
  var td = document.querySelector(
    '#walls .wall[data-wall="' + cuboidBurnerEditorState.wallName + '"] td[data-row="' + cuboidBurnerEditorState.ri + '"][data-col="' + cuboidBurnerEditorState.ci + '"]'
  );
  if(td) updateBurnerCellVisual(td, cuboidBurnerEditorState.wallName, cuboidBurnerEditorState.ri, cuboidBurnerEditorState.ci);
}

function positionCuboidBurnerEditor(){
  if(!cuboidBurnerEditorState || !cuboidBurnerEditor || cuboidBurnerEditor.hidden) return;
  var editorRect = cuboidBurnerEditor.getBoundingClientRect();
  var margin = 10;
  var x = Number(cuboidBurnerEditorState.anchorClientX || 0);
  var y = Number(cuboidBurnerEditorState.anchorClientY || 0);
  var top = y + 14;
  var left = x - (editorRect.width / 2);
  if(left < margin) left = margin;
  if(left + editorRect.width > window.innerWidth - margin){
    left = window.innerWidth - editorRect.width - margin;
  }
  if(top + editorRect.height > window.innerHeight - margin){
    top = y - editorRect.height - 14;
  }
  if(top < margin) top = margin;
  cuboidBurnerEditor.style.left = Math.round(left) + "px";
  cuboidBurnerEditor.style.top = Math.round(top) + "px";
}

function updateCuboidBurnerEditorUI(){
  if(!cuboidBurnerEditorState) return;
  var editor = ensureCuboidBurnerEditor();
  var wallName = cuboidBurnerEditorState.wallName;
  var ri = cuboidBurnerEditorState.ri;
  var ci = cuboidBurnerEditorState.ci;
  var state = normalizeBurnerStateSnapshotValue(data[wallName][ri][ci]);
  var opening = getBurnerOpeningValue(wallName, ri, ci, state);
  editor.dataset.state = state;
  var loc = editor.querySelector("[data-cuboid-burner-loc]");
  var meta = editor.querySelector("[data-cuboid-burner-meta]");
  var openingEl = editor.querySelector("[data-cuboid-burner-opening]");
  var slider = editor.querySelector("[data-cuboid-burner-slider]");
  if(loc) loc.textContent = "Wall " + wallName + " · R" + (ri + 1) + " B" + (ci + 1);
  if(meta) meta.textContent = getBurnerStateLabel(state);
  if(openingEl) openingEl.textContent = getBurnerOpeningDisplayText(opening, state);
  if(slider){
    slider.min = state === "C" ? String(BURNER_OPENING_MIN) : String(BURNER_OPENING_ACTIVE_MIN);
    slider.value = String(opening);
    slider.disabled = (state === "C");
  }
  editor.querySelectorAll("[data-cuboid-burner-state]").forEach(function(btn){
    btn.classList.toggle("is-active", btn.getAttribute("data-cuboid-burner-state") === state);
  });
}

function applyCuboidBurnerEditorPatch(patch){
  if(!cuboidBurnerEditorState) return;
  if(!isCuboidBurnerEditingLive()){
    closeCuboidBurnerEditor();
    showHeaderActionToast("Switch to Latest Data to edit live burners");
    return;
  }
  var result = stageBurnerCellChange(
    cuboidBurnerEditorState.wallName,
    cuboidBurnerEditorState.ri,
    cuboidBurnerEditorState.ci,
    patch || {}
  );
  updateCuboidBurnerEditorLinkedCell();
  if(result.stateChanged) generateAnalysis({ skipRender:true });
  if(typeof scheduleCuboidPanelRefresh === "function") scheduleCuboidPanelRefresh(0, false);
  if(typeof scheduleCuboidFrameDataPush === "function") scheduleCuboidFrameDataPush(0, true);
  updateCuboidBurnerEditorUI();
  positionCuboidBurnerEditor();
}

function openCuboidBurnerEditorFromViewer(sourceWindow, payload){
  var frame = findCuboidFrameByWindow(sourceWindow);
  if(!frame) return;
  if(!isCuboidBurnerEditingLive()){
    closeCuboidBurnerEditor();
    showHeaderActionToast("Switch to Latest Data to edit live burners");
    return;
  }
  var wallName = normalizeBurnerWallKey(payload && payload.wallName);
  var ri = Math.floor(Number(payload && payload.rowIndex));
  var ci = Math.floor(Number(payload && payload.burnerIndex));
  if(!wallName || !isFinite(ri) || !isFinite(ci) || ri < 0 || ri >= ROWS || ci < 0 || ci >= BURNERS) return;
  var frameRect = frame.getBoundingClientRect();
  var rawAnchorX = Number(payload && payload.anchorClientX);
  var rawAnchorY = Number(payload && payload.anchorClientY);
  if(!isFinite(rawAnchorX)) rawAnchorX = frameRect.width / 2;
  if(!isFinite(rawAnchorY)) rawAnchorY = frameRect.height / 2;
  var anchorClientX = frameRect.left + Math.max(0, Math.min(frameRect.width, rawAnchorX));
  var anchorClientY = frameRect.top + Math.max(0, Math.min(frameRect.height, rawAnchorY));
  var editor = ensureCuboidBurnerEditor();
  var sameBurner = cuboidBurnerEditorState
    && cuboidBurnerEditorState.frame === frame
    && cuboidBurnerEditorState.wallName === wallName
    && cuboidBurnerEditorState.ri === ri
    && cuboidBurnerEditorState.ci === ci
    && !editor.hidden;
  if(sameBurner){
    closeCuboidBurnerEditor();
    return;
  }
  cuboidBurnerEditorState = {
    frame: frame,
    wallName: wallName,
    ri: ri,
    ci: ci,
    anchorClientX: anchorClientX,
    anchorClientY: anchorClientY
  };
  editor.hidden = false;
  updateCuboidBurnerEditorUI();
  positionCuboidBurnerEditor();
}

function bindBurnerTableHover(gridWrap, tbl){
  if(!gridWrap || !tbl) return;
  var overlay = gridWrap.querySelector(".burner-grid-crosshair");
  var rowGuide = overlay ? overlay.querySelector('[data-burner-guide="row"]') : null;
  var colGuide = overlay ? overlay.querySelector('[data-burner-guide="col"]') : null;
  var activeCell = null;
  var activeRowHead = null;
  var activeColHead = null;

  function clearHover(){
    if(activeCell) activeCell.classList.remove("burner-hover-cell");
    if(activeRowHead) activeRowHead.classList.remove("burner-hover-head");
    if(activeColHead) activeColHead.classList.remove("burner-hover-head");
    activeCell = null;
    activeRowHead = null;
    activeColHead = null;
    if(rowGuide) rowGuide.style.display = "none";
    if(colGuide) colGuide.style.display = "none";
    if(overlay) overlay.classList.remove("is-active");
  }

  function activateCell(cell){
    if(!cell || cell === activeCell) return;
    clearHover();
    activeCell = cell;
    activeCell.classList.add("burner-hover-cell");

    var row = cell.getAttribute("data-row");
    var col = cell.getAttribute("data-col");
    activeRowHead = tbl.querySelector('th[data-row-head="' + row + '"]');
    activeColHead = tbl.querySelector('th[data-col-head="' + col + '"]');
    if(activeRowHead) activeRowHead.classList.add("burner-hover-head");
    if(activeColHead) activeColHead.classList.add("burner-hover-head");

    if(overlay && rowGuide && colGuide){
      var wrapRect = gridWrap.getBoundingClientRect();
      var cellRect = cell.getBoundingClientRect();
      var rowHeadRect = activeRowHead ? activeRowHead.getBoundingClientRect() : null;
      var colHeadRect = activeColHead ? activeColHead.getBoundingClientRect() : null;
      if(rowHeadRect){
        var rowStart = rowHeadRect.right - wrapRect.left + 6;
        var rowEnd = cellRect.left - wrapRect.left - 8;
        var rowWidth = Math.max(0, rowEnd - rowStart);
        if(rowWidth > 10){
          rowGuide.style.display = "";
          rowGuide.style.left = rowStart + "px";
          rowGuide.style.top = (cellRect.top - wrapRect.top + (cellRect.height / 2) - 7) + "px";
          rowGuide.style.width = rowWidth + "px";
          rowGuide.style.height = "14px";
        }else{
          rowGuide.style.display = "none";
        }
      }else{
        rowGuide.style.display = "none";
      }
      if(colHeadRect){
        var colStart = colHeadRect.bottom - wrapRect.top + 6;
        var colEnd = cellRect.top - wrapRect.top - 8;
        var colHeight = Math.max(0, colEnd - colStart);
        if(colHeight > 10){
          colGuide.style.display = "";
          colGuide.style.left = (cellRect.left - wrapRect.left + (cellRect.width / 2) - 7) + "px";
          colGuide.style.top = colStart + "px";
          colGuide.style.width = "14px";
          colGuide.style.height = colHeight + "px";
        }else{
          colGuide.style.display = "none";
        }
      }else{
        colGuide.style.display = "none";
      }
      overlay.classList.add("is-active");
    }
  }

  tbl.addEventListener("mouseover", function(e){
    var cell = e.target && e.target.closest ? e.target.closest("td[data-row][data-col]") : null;
    if(cell && tbl.contains(cell)) activateCell(cell);
  });
  tbl.addEventListener("focusin", function(e){
    var cell = e.target && e.target.closest ? e.target.closest("td[data-row][data-col]") : null;
    if(cell && tbl.contains(cell)) activateCell(cell);
  });
  gridWrap.addEventListener("mouseleave", clearHover);
  tbl.addEventListener("focusout", function(e){
    if(!tbl.contains(e.relatedTarget)) clearHover();
  });
}

/* ==================================================
   ALARM SOUND (Web Audio)
================================================== */
let audioCtx=null,alarmTimer=null;
function playBeep(){
  if(!alarmSoundEnabled) return;
  if(!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if(audioCtx.state === "suspended"){
    try{ audioCtx.resume(); }catch(e){}
  }
  var now = audioCtx.currentTime;

  function playTone(freq, startAt, dur, peak){
    var osc = audioCtx.createOscillator();
    var g = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, startAt);
    g.gain.setValueAtTime(0.0001, startAt);
    g.gain.linearRampToValueAtTime(peak, startAt + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
    osc.connect(g);
    g.connect(audioCtx.destination);
    osc.start(startAt);
    osc.stop(startAt + dur + 0.02);
  }

  function playToneType(freq, startAt, dur, peak, type){
    var osc = audioCtx.createOscillator();
    var g = audioCtx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, startAt);
    g.gain.setValueAtTime(0.0001, startAt);
    g.gain.linearRampToValueAtTime(peak, startAt + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
    osc.connect(g);
    g.connect(audioCtx.destination);
    osc.start(startAt);
    osc.stop(startAt + dur + 0.02);
  }

  var p = alarmTonePreset || "classic";
  if(p === "urgent"){
    playToneType(920, now, 0.09, 0.07, "square");
    playToneType(720, now + 0.11, 0.10, 0.07, "square");
    playToneType(920, now + 0.24, 0.09, 0.07, "square");
  }else if(p === "siren"){
    playToneType(620, now, 0.18, 0.06, "sawtooth");
    playToneType(780, now + 0.18, 0.18, 0.06, "sawtooth");
    playToneType(620, now + 0.36, 0.18, 0.06, "sawtooth");
  }else if(p === "industrial"){
    playToneType(520, now, 0.14, 0.065, "triangle");
    playToneType(520, now + 0.20, 0.14, 0.065, "triangle");
  }else if(p === "soft"){
    playTone(680, now, 0.18, 0.045);
    playTone(560, now + 0.16, 0.20, 0.04);
  }else if(p === "ping"){
    playToneType(980, now, 0.08, 0.072, "triangle");
    playToneType(760, now + 0.10, 0.10, 0.055, "triangle");
  }else if(p === "double"){
    playToneType(650, now, 0.11, 0.068, "square");
    playToneType(650, now + 0.18, 0.11, 0.068, "square");
  }else if(p === "horn"){
    playToneType(430, now, 0.18, 0.07, "sawtooth");
    playToneType(520, now + 0.06, 0.16, 0.05, "square");
  }else if(p === "evac"){
    playToneType(520, now, 0.12, 0.06, "sawtooth");
    playToneType(640, now + 0.12, 0.12, 0.06, "sawtooth");
    playToneType(760, now + 0.24, 0.12, 0.06, "sawtooth");
  }else if(p === "triple"){
    playToneType(860, now, 0.07, 0.07, "square");
    playToneType(860, now + 0.11, 0.07, 0.07, "square");
    playToneType(860, now + 0.22, 0.09, 0.075, "square");
  }else{
    playTone(740, now, 0.16, 0.055);
    playTone(620, now + 0.12, 0.20, 0.048);
  }
}
function startAlarm(){
  if(!alarmSoundEnabled){
    stopAlarm();
    return;
  }
  if(!alarmTimer) alarmTimer = setInterval(playBeep, 1200);
}
function stopAlarm(){ clearInterval(alarmTimer); alarmTimer=null; }
function getAlarmStableKey(a){
  return [a && a.type || "", a && a.wall || "", a && a.sev || "", a && a.desc || "", a && a.action || ""].join("|");
}

function normalizeAlarmChipText(text){
  return String(text || "").replace(/\s+/g, " ").trim();
}

function buildAlarmChipTitle(a){
  var wall = a && a.wall ? String(a.wall).replace(/^Wall\s+/i, "Wall ") : "General";
  if(a && a.type === "freq"){
    var freqMatch = normalizeAlarmChipText(a.title).match(/^(Wall\s+[A-D]\s+R\d+\s+B\d+)/i);
    return (freqMatch ? freqMatch[1] : wall) + " • Cleaning Frequency";
  }
  if(a && a.type === "imbalance"){
    var sevTxt = String((a && a.sev) || "warning");
    sevTxt = sevTxt.charAt(0).toUpperCase() + sevTxt.slice(1);
    return wall + " • " + sevTxt + " Imbalance";
  }
  var title = normalizeAlarmChipText(a && a.title);
  if(title){
    return title.replace(/\s+—\s+/g, " • ").replace(/\s+Alarm$/i, "");
  }
  return wall + " • Alarm";
}

function buildAlarmChipSummary(a){
  var desc = normalizeAlarmChipText(a && a.desc);
  if(a && a.type === "freq"){
    var freqMatch = desc.match(/has\s+(\d+)\s+cleaning entries in\s+([A-Za-z]{3}\s+\d{4})/i);
    if(freqMatch){
      return freqMatch[1] + " cleanings in " + freqMatch[2] + ". Tap for details.";
    }
    return "Repeated cleaning frequency detected. Tap for details.";
  }
  if(a && a.type === "imbalance"){
    var imbalanceMatch = desc.match(/has a (minor|significant|severe) imbalance of (\d+) burner/i);
    if(imbalanceMatch){
      return imbalanceMatch[1].charAt(0).toUpperCase() + imbalanceMatch[1].slice(1) + " imbalance of " + imbalanceMatch[2] + " burners.";
    }
    return "Burner imbalance detected. Tap for details.";
  }
  if(desc){
    var sentenceMatch = desc.match(/^.*?[.!?](?:\s|$)/);
    var firstSentence = sentenceMatch ? sentenceMatch[0].trim() : desc;
    return firstSentence.length > 72 ? (firstSentence.slice(0, 69).trimEnd() + "...") : firstSentence;
  }
  return "Tap for full alarm details";
}

var headerAlarmDropdownBound = false;

function setHeaderAlarmDropdownOpen(open){
  var wrap = document.getElementById("headerAlarmWrap");
  var btn = document.getElementById("headerAlarmBtn");
  var dropdown = document.getElementById("headerAlarmDropdown");
  var next = !!open;
  if(wrap) wrap.classList.toggle("is-open", next);
  if(btn) btn.setAttribute("aria-expanded", next ? "true" : "false");
  if(dropdown) dropdown.hidden = !next;
}

function closeHeaderAlarmDropdown(){
  setHeaderAlarmDropdownOpen(false);
}

function toggleHeaderAlarmDropdown(event){
  if(event && event.preventDefault) event.preventDefault();
  if(event && event.stopPropagation) event.stopPropagation();
  var wrap = document.getElementById("headerAlarmWrap");
  var isOpen = !!(wrap && wrap.classList.contains("is-open"));
  setHeaderAlarmDropdownOpen(!isOpen);
}

function bindHeaderAlarmDropdown(){
  if(headerAlarmDropdownBound) return;
  headerAlarmDropdownBound = true;
  document.addEventListener("click", function(evt){
    var wrap = document.getElementById("headerAlarmWrap");
    if(!wrap) return;
    if(wrap.contains(evt.target)) return;
    closeHeaderAlarmDropdown();
  });
  document.addEventListener("keydown", function(evt){
    if(evt && evt.key === "Escape") closeHeaderAlarmDropdown();
  });
  window.addEventListener("scroll", function(){
    var wrap = document.getElementById("headerAlarmWrap");
    if(!wrap || !wrap.classList.contains("is-open")) return;
    var btn = document.getElementById("headerAlarmBtn");
    if(!btn || !btn.getBoundingClientRect) return;
    var rect = btn.getBoundingClientRect();
    if(rect.bottom < 0 || rect.top > (window.innerHeight || document.documentElement.clientHeight || 0)) closeHeaderAlarmDropdown();
  }, { passive:true });
}

function renderHeaderAlarmDropdown(activeAlarms){
  var list = document.getElementById("headerAlarmDropdownList");
  if(!list) return;
  var items = Array.isArray(activeAlarms) ? activeAlarms : [];
  if(!items.length){
    list.innerHTML = '<div class="header-alarm-empty">No active alarms. All walls are within normal parameters.</div>';
    return;
  }
  var html = "";
  items.forEach(function(a){
    var sev = (a.type === "freq") ? "freq" : (a.sev || "warning");
    var icon = (a.type === "freq") ? "⚠" : ({critical:"🔴", major:"🟠", warning:"🟡", normal:"🟢"}[sev] || "🔵");
    var titleText = buildAlarmChipTitle(a);
    var summaryText = buildAlarmChipSummary(a);
    var alarmKey = getAlarmStableKey(a);
    html += ''
      + '<button type="button" class="alarm-chip alarm-chip-' + hmEscapeHtml(sev) + ' header-alarm-chip" data-alarm-key="' + hmEscapeHtml(alarmKey) + '">'
      + '<span class="alarm-chip-title">' + hmEscapeHtml(icon + " " + titleText) + '</span>'
      + '<span class="alarm-chip-desc">' + hmEscapeHtml(summaryText) + '</span>'
      + '</button>';
  });
  list.innerHTML = html;
  Array.prototype.slice.call(list.querySelectorAll(".header-alarm-chip")).forEach(function(chip){
    chip.addEventListener("click", function(){
      openAlarmFromBanner(chip.getAttribute("data-alarm-key") || "");
    });
  });
}

function syncMasterAlarmBanner(){
  bindHeaderAlarmDropdown();
  rebuildWallAlarms();
  rebuildFreqAlarms();
  var activeAlarms = (alarmLog || []).filter(function(a){ return !a.acked; });
  var hasAny = activeAlarms.length > 0;
  var btn = document.getElementById("headerAlarmBtn");
  var countEl = document.getElementById("headerAlarmBtnCount");
  var stateEl = document.getElementById("headerAlarmBtnState");
  var metaEl = document.getElementById("headerAlarmDropdownMeta");
  var ackBtn = document.getElementById("headerAlarmAckBtn");
  currentAlarmReasonKey = "";
  renderHeaderAlarmDropdown(activeAlarms);
  currentAlarmReasonKey = activeAlarms.map(getAlarmStableKey).join("||");

  var silenced = hasAny && currentAlarmReasonKey === silencedAlarmReasonKey;
  if(stateEl) stateEl.textContent = hasAny ? (activeAlarms.length === 1 ? "1 Active" : (activeAlarms.length + " Active")) : "Normal";
  if(countEl){
    if(hasAny){
      countEl.textContent = activeAlarms.length > 99 ? "99+" : String(activeAlarms.length);
      countEl.style.display = "inline-flex";
    }else{
      countEl.style.display = "none";
    }
  }
  if(metaEl){
    metaEl.textContent = hasAny
      ? (!alarmSoundEnabled
          ? "Alarm sound is off from Quick Menu. Visual alarms remain active below."
          : (silenced
          ? "Alarm pulse acknowledged. Tap any alarm pill below for full details."
          : (activeAlarms.length === 1
              ? "1 active alarm is waiting for attention."
              : (activeAlarms.length + " active alarms are waiting for attention."))))
      : "No active alarms. All walls are within normal parameters.";
  }
  if(ackBtn){
    ackBtn.disabled = !hasAny || silenced;
    ackBtn.textContent = silenced ? "Acknowledged" : "Acknowledge";
  }
  if(btn){
    btn.classList.toggle("is-active", hasAny && !silenced);
    btn.classList.toggle("is-muted", hasAny && silenced);
    btn.setAttribute("title", hasAny
      ? (silenced ? "Active alarms acknowledged. Open to review details." : "Active alarms detected. Open to review details.")
      : "No active alarms");
  }

  if(hasAny){
    if(!silenced && alarmSoundEnabled){
      if(!masterAlarmActive){
        masterAlarmActive = true;
        startAlarm();
      }
    } else {
      if(masterAlarmActive) stopAlarm();
      masterAlarmActive = false;
    }
  }
  if(!hasAny){
    currentAlarmReasonKey = "";
    silencedAlarmReasonKey = "";
    if(masterAlarmActive) stopAlarm();
    masterAlarmActive = false;
  }
}

function openAlarmFromBanner(alarmKey){
  closeHeaderAlarmDropdown();
  switchTab("alarms");
  if(!alarmKey) return;
  setTimeout(function(){
    var cards = Array.prototype.slice.call(document.querySelectorAll(".alarm-card"));
    var target = cards.find(function(c){ return c.dataset.alarmKey === alarmKey; }) || null;
    if(!target) return;
    target.scrollIntoView({behavior:"smooth", block:"center"});
    target.classList.add("alarm-card-jump");
    setTimeout(function(){ target.classList.remove("alarm-card-jump"); }, 1200);
  }, 80);
}

/* ==================================================
   RENDER
================================================== */
function render(){
  closeBurnerCellEditor();
  const wallsDiv=document.getElementById("walls");
  wallsDiv.innerHTML="";
  Object.entries(data).forEach(([wallName,rows])=>{
    const wall=document.createElement("div");
    wall.className="wall";
    wall.setAttribute("data-wall", wallName);
    const sev=wallSeverity[wallName]||"normal";
    const bar=document.createElement("div");
    bar.className="wall-alarm severity-"+sev;
    if(sev!=="normal")bar.classList.add("blink-"+sev);
    bar.dataset.wall=wallName;
    bar.innerText="Wall "+wallName+"  —  "+sev.toUpperCase();
    wall.appendChild(bar);
    const gridWrap=document.createElement("div");
    gridWrap.className="burner-grid-wrap";
    const tbl=document.createElement("table");
    tbl.className="burner-grid-table";
    const hr=document.createElement("tr");
    hr.setAttribute("data-header-row","1");
    hr.innerHTML="<th>R/B</th>";
    for(let i=1;i<=BURNERS;i++)hr.innerHTML+=`<th>B${i}</th>`;
    Array.from(hr.children).forEach((th,idx)=>{
      if(idx===0) return;
      th.setAttribute("data-col-head", String(idx-1));
    });
    tbl.appendChild(hr);
    for(let ri = rows.length - 1; ri >= 0; ri--){
      const row = Array.isArray(rows[ri]) ? rows[ri] : [];
      const tr=document.createElement("tr");
      tr.setAttribute("data-row-index", String(ri));
      tr.innerHTML=`<th>R${ri+1}</th>`;
      const rowHead=tr.querySelector("th");
      if(rowHead) rowHead.setAttribute("data-row-head", String(ri));
      const STATE_LABEL={B:"Both (NG+FO)",N:"NG Only",O:"Off Gas",C:"Cold"};
      row.forEach((cell,ci)=>{
        const td=document.createElement("td");
        td.setAttribute("data-row", String(ri));
        td.setAttribute("data-col", String(ci));
        td.setAttribute("data-tip","Wall "+wallName+" · R"+(ri+1)+" B"+(ci+1)+" · "+STATE_LABEL[cell]);
        updateBurnerCellVisual(td, wallName, ri, ci);
        tr.appendChild(td);
      });
      tbl.appendChild(tr);
    }
    gridWrap.appendChild(tbl);
    const crosshair=document.createElement("div");
    crosshair.className="burner-grid-crosshair";
    crosshair.innerHTML='<div class="burner-grid-guide" data-burner-guide="row"></div><div class="burner-grid-guide" data-burner-guide="col"></div>';
    gridWrap.appendChild(crosshair);
    bindBurnerTableHover(gridWrap, tbl);
    wall.appendChild(gridWrap);wallsDiv.appendChild(wall);
  });
  applyBurnerMobileWallFilter();
}

function refreshBurnerWallTablesInPlace(){
  closeBurnerCellEditor();
  var wallsDiv = document.getElementById("walls");
  if(!wallsDiv) return false;
  var wallEntries = Object.entries(data || {});
  if(!wallEntries.length) return false;
  var existingWalls = wallsDiv.querySelectorAll(".wall[data-wall]");
  if(existingWalls.length !== wallEntries.length) return false;

  for(var wi=0; wi<wallEntries.length; wi++){
    var wallName = wallEntries[wi][0];
    var rows = wallEntries[wi][1];
    if(!Array.isArray(rows) || rows.length !== ROWS) return false;

    var wallCard = wallsDiv.querySelector('.wall[data-wall="' + wallName + '"]');
    if(!wallCard) return false;

    var table = wallCard.querySelector(".burner-grid-table");
    if(!table) return false;

    var headerRow = table.querySelector('tr[data-header-row="1"]');
    if(!headerRow || headerRow.children.length !== (BURNERS + 1)) return false;

    for(var ri=0; ri<ROWS; ri++){
      var rowData = Array.isArray(rows[ri]) ? rows[ri] : [];
      if(rowData.length !== BURNERS) return false;
      var tr = table.querySelector('tr[data-row-index="' + ri + '"]');
      if(!tr) return false;

      for(var ci=0; ci<BURNERS; ci++){
        var td = tr.querySelector('td[data-row="' + ri + '"][data-col="' + ci + '"]');
        if(!td) return false;
        updateBurnerCellVisual(td, wallName, ri, ci);
      }
    }
  }

  refreshBurnerWallSeverityBars();
  applyBurnerMobileWallFilter();
  return true;
}

/* ==================================================
   ANALYSIS
================================================== */

/* Returns imbalance direction label, description and recommended action */
function getImbalanceInfo(N, O, imb, sev, wallName){
  if(sev==="normal"){
    return {
      direction: "Balanced",
      dirColor:  "#4ade80",
      desc:      "NG and Off Gas burner counts are within acceptable range.",
      action:    "No action required. Continue normal monitoring."
    };
  }
  const ngHeavy = N > O;
  const direction  = ngHeavy ? "NG Heavy" : "Off Gas Heavy";
  const dirColor   = ngHeavy ? "#fde047"  : "#fb923c";
  const dominant   = ngHeavy ? "Natural Gas (NG)" : "Off Gas";
  const deficient  = ngHeavy ? "Off Gas"           : "Natural Gas (NG)";
  const domCount   = ngHeavy ? N : O;
  const defCount   = ngHeavy ? O : N;

  let desc="", action="";

  if(sev==="warning"){
    desc   = `${wallName} has a minor imbalance of ${imb} burner(s). `
           + `${dominant} burners (${domCount}) exceed ${deficient} burners (${defCount}). `
           + `Combustion efficiency may be slightly affected.`;
    action = `Monitor closely. Consider switching ${Math.ceil(imb/2)} burner(s) `
           + `from ${dominant} to ${deficient} to restore balance.`;
  } else if(sev==="major"){
    desc   = `${wallName} has a significant imbalance of ${imb} burner(s). `
           + `${dominant} burners (${domCount}) are considerably higher than ${deficient} burners (${defCount}). `
           + `Uneven heat distribution and increased emissions risk.`;
    action = `Immediate attention required. Reassign approximately ${Math.ceil(imb/2)} burner(s) `
           + `from ${dominant} to ${deficient}. Inspect flame pattern on affected rows.`;
  } else { // critical
    desc   = `CRITICAL: ${wallName} has a severe imbalance of ${imb} burner(s). `
           + `${dominant} burners (${domCount}) far exceed ${deficient} burners (${defCount}). `
           + `Risk of hot spots, structural stress, and excessive emissions.`;
    action = `Immediate corrective action mandatory. Shutdown or redistribute at least `
           + `${Math.ceil(imb/2)} burner(s) from ${dominant} to ${deficient}. `
           + `Notify shift supervisor and inspect reformer wall immediately.`;
  }
  return {direction, dirColor, desc, action};
}

function isAnalyticsLightTheme(){
  return !!(document.body && document.body.classList.contains("light-theme"));
}

function getAnalyticsPieStops(idx){
  const darkPalette = [
    { core:"#9ad9ff", mid:"#3385ff", edge:"#123fba", border:"#9ad9ff" }, // Both
    { core:"#ffe2a2", mid:"#f59e0b", edge:"#b45309", border:"#ffd88a" }, // NG
    { core:"#9ef2bf", mid:"#22c55e", edge:"#15803d", border:"#b4f7cd" }, // Off Gas
    { core:"#e4ebf5", mid:"#8aa0b8", edge:"#4f6379", border:"#eff4fb" }  // Cold
  ];
  const lightPalette = [
    { core:"#d8ecff", mid:"#5ea8ff", edge:"#2a66d3", border:"#3b82f6" }, // Both
    { core:"#ffefcb", mid:"#f7b53f", edge:"#cf7a0d", border:"#d97706" }, // NG
    { core:"#cef7df", mid:"#52d586", edge:"#1f9a57", border:"#16a34a" }, // Off Gas
    { core:"#f2f6fb", mid:"#b4c1d1", edge:"#76879b", border:"#64748b" }  // Cold
  ];
  const palette = isAnalyticsLightTheme() ? lightPalette : darkPalette;
  return palette[idx] || palette[0];
}

function buildAnalyticsPieSliceGradient(context){
  const idx = context.dataIndex || 0;
  const stops = getAnalyticsPieStops(idx);
  const chart = context.chart;
  const meta = chart.getDatasetMeta(context.datasetIndex);
  const arc = meta && meta.data ? meta.data[idx] : null;
  if(!arc || !Number.isFinite(arc.x) || !Number.isFinite(arc.y)) return stops[1];
  /* Rich radial sweep: bright core -> saturated mid -> deep edge for premium look. */
  const outer = arc.outerRadius || Math.min(chart.width, chart.height) * 0.38;
  const inner = Math.max(0, (arc.innerRadius || 0) * 0.6);
  const gradient = chart.ctx.createRadialGradient(
    arc.x - outer * 0.12, arc.y - outer * 0.16, inner,
    arc.x, arc.y, outer
  );
  gradient.addColorStop(0, stops.core);
  gradient.addColorStop(0.54, stops.mid);
  gradient.addColorStop(1, stops.edge);
  return gradient;
}

function buildAnalyticsPieBorderColor(context){
  const idx = context.dataIndex || 0;
  const stops = getAnalyticsPieStops(idx);
  return stops.border;
}

function analyticsPieHoverBorderColor(){
  return isAnalyticsLightTheme() ? "rgba(15,23,42,0.92)" : "rgba(241,245,249,0.96)";
}

function analyticsLegendColor(){
  return isAnalyticsLightTheme() ? "#111827" : "#f1f5f9";
}

function analyticsAxisColor(){
  return isAnalyticsLightTheme() ? "#374151" : "#cbd5e1";
}

function analyticsAxisMutedColor(){
  return isAnalyticsLightTheme() ? "#6b7280" : "#94a3b8";
}

function analyticsGridColor(){
  return isAnalyticsLightTheme() ? "rgba(15,23,42,0.10)" : "rgba(148,163,184,0.16)";
}

function destroyChartStore(store){
  Object.keys(store || {}).forEach(function(key){
    try{
      if(store[key] && typeof store[key].destroy === "function") store[key].destroy();
    }catch(e){}
    delete store[key];
  });
}

function buildAnalyticsBlockHtml(displayName, B, N, O, C, imb, sc, direction, dirColor, sev, desc, action, canvasId){
  return `
      <h3>${displayName}</h3>
      <div class="ab-row">
        <span class="ab-label">Imbalance</span>
        <span class="ab-val" style="color:${sc}"><b>${imb}</b> burner(s)</span>
      </div>
      <div class="ab-row">
        <span class="ab-label">Direction</span>
        <span class="ab-val" style="color:${dirColor}"><b>${direction}</b></span>
      </div>
      <div class="ab-row">
        <span class="ab-label">Severity</span>
        <span class="ab-val" style="color:${sc}"><b>${sev.toUpperCase()}</b></span>
      </div>
      ${sev!=="normal"?`
      <div class="ab-alarm-box ab-alarm-${sev}">
        <div class="ab-alarm-title">⚠ Alarm Description</div>
        <div class="ab-alarm-desc">${desc}</div>
        <div class="ab-alarm-action"><b>▶ Recommended Action:</b> ${action}</div>
      </div>`:`
      <div class="ab-alarm-box ab-alarm-normal">
        <div class="ab-alarm-title">✅ Status</div>
        <div class="ab-alarm-desc">${desc}</div>
      </div>`}
      <div class="chart-wrap chart-wrap-pie">
        <div class="ab-chart-totals">
          <span class="ab-pill ab-both">Both: <b>${B}</b></span>
          <span class="ab-pill ab-ng">NG: <b>${N}</b></span>
          <span class="ab-pill ab-og">Off Gas: <b>${O}</b></span>
          <span class="ab-pill ab-cold">Cold: <b>${C}</b></span>
        </div>
        <canvas id="${canvasId}"></canvas>
      </div>`;
}

function createAnalyticsPieChart(canvas, B, N, O, C){
  if(!canvas) return null;
  return new Chart(canvas,{
    type:"pie",
    data:{
      labels:["Both","NG","Off Gas","Cold"],
      datasets:[{
        data:[B,N,O,C],
        backgroundColor:buildAnalyticsPieSliceGradient,
        borderColor:buildAnalyticsPieBorderColor,
        borderWidth:3,
        spacing:0,
        hoverOffset:8,
        hoverBorderColor:analyticsPieHoverBorderColor(),
        hoverBorderWidth:3.4
      }]
    },
    options:{
      responsive:true,
      maintainAspectRatio:false,
      animation:{duration:900,easing:"easeOutQuart"},
      layout:{padding:{top:34,right:6,bottom:4,left:6}},
      plugins:{
        tooltip:{
          backgroundColor:"rgba(15,23,42,0.95)",
          borderColor:"rgba(148,163,184,0.28)",
          borderWidth:1,
          padding:10,
          titleColor:"#f8fafc",
          bodyColor:"#e2e8f0"
        },
        legend:{
          display:false
        }
      }
    }
  });
}

function createAnalyticsSummaryChart(canvas, wallLabels, cntBoth, cntNG, cntOG, cntCold){
  if(!canvas) return null;
  return new Chart(canvas, {
    type:"bar",
    data:{
      labels: wallLabels,
      datasets:[
        {label:"NG", data:cntNG, backgroundColor:"#f59e0b"},
        {label:"Off Gas", data:cntOG, backgroundColor:"#22c55e"},
        {label:"Both", data:cntBoth, backgroundColor:"#3b82f6"},
        {label:"None", data:cntCold, backgroundColor:"#64748b"}
      ]
    },
    options:{
      responsive:true,
      maintainAspectRatio:false,
      layout:{padding:{top:4,right:6,bottom:2,left:6}},
      interaction:{mode:"index", intersect:false},
      scales:{
        x:{ticks:{color:analyticsAxisColor(),font:{size:11,weight:"600"}},grid:{display:false}},
        y:{beginAtZero:true,ticks:{color:analyticsAxisMutedColor(),font:{size:11,weight:"600"}},grid:{color:analyticsGridColor()}}
      },
      plugins:{
        legend:{
          position:"bottom",
          labels:{color:analyticsLegendColor(),font:{size:12,weight:"600"},boxWidth:12,padding:12}
        }
      }
    }
  });
}

function renderBurnerAnalysisMirror(targetId, chartStore, canvasPrefix, wallEntries, wallLabels, cntBoth, cntNG, cntOG, cntCold){
  var target = document.getElementById(targetId);
  if(!target) return;
  destroyChartStore(chartStore);
  target.innerHTML = "";

  wallEntries.forEach(function(item){
    var block = document.createElement("div");
    block.className = "analysis-block analysis-wall-card";
    block.setAttribute("data-wall-analysis", item.wallName);
    var canvasId = canvasPrefix + "_ch_" + String(item.wallName).replace(/\s/g, "_");
    block.innerHTML = buildAnalyticsBlockHtml(
      item.displayName,
      item.B,
      item.N,
      item.O,
      item.C,
      item.imb,
      item.sc,
      item.direction,
      item.dirColor,
      item.sev,
      item.desc,
      item.action,
      canvasId
    );
    target.appendChild(block);
    chartStore[item.wallName] = createAnalyticsPieChart(document.getElementById(canvasId), item.B, item.N, item.O, item.C);
  });

  var summaryBlock = document.createElement("div");
  summaryBlock.className = "analysis-block analysis-summary-card";
  summaryBlock.setAttribute("data-wall-analysis", "SUMMARY");
  var summaryCanvasId = canvasPrefix + "_analysisWallSummaryChart";
  summaryBlock.innerHTML = '<h3>Wall-Wise Burner Mix Summary</h3><div class="chart-wrap"><canvas id="' + summaryCanvasId + '"></canvas></div>';
  target.appendChild(summaryBlock);
  chartStore["_wallSummary"] = createAnalyticsSummaryChart(document.getElementById(summaryCanvasId), wallLabels, cntBoth, cntNG, cntOG, cntCold);
}

function buildBurnerAnalysisPayloadFromHmData(sourceHmData){
  var hmData = cuboidLegendSanitizeHmData(sourceHmData || cuboidLegendDefaultHmData());
  var wallLabels = [];
  var cntBoth = [];
  var cntNG = [];
  var cntOG = [];
  var cntCold = [];
  var wallEntries = [];

  Object.entries(hmData).forEach(function(entry){
    var wallName = entry[0];
    var rows = Array.isArray(entry[1]) ? entry[1] : [];
    var N = 0, O = 0, B = 0, C = 0;
    rows.flat().forEach(function(cell){
      if(cell === "N") N++;
      else if(cell === "O") O++;
      else if(cell === "B") B++;
      else C++;
    });
    var imb = Math.abs(N - O);
    var sev = "normal";
    if(imb > 5 && imb <= 10) sev = "warning";
    if(imb > 10 && imb <= 20) sev = "major";
    if(imb > 20) sev = "critical";
    var sc = sev === "normal" ? "#4ade80" : sev === "warning" ? "#facc15" : sev === "major" ? "#fb923c" : "#f87171";
    var displayName = "Wall " + wallName;
    var info = getImbalanceInfo(N, O, imb, sev, displayName);

    wallLabels.push(displayName);
    cntBoth.push(B);
    cntNG.push(N);
    cntOG.push(O);
    cntCold.push(C);
    wallEntries.push({
      wallName: wallName,
      displayName: displayName,
      B: B,
      N: N,
      O: O,
      C: C,
      imb: imb,
      sev: sev,
      sc: sc,
      direction: info.direction,
      dirColor: info.dirColor,
      desc: info.desc,
      action: info.action
    });
  });

  return {
    wallEntries: wallEntries,
    wallLabels: wallLabels,
    cntBoth: cntBoth,
    cntNG: cntNG,
    cntOG: cntOG,
    cntCold: cntCold
  };
}

function renderCuboidTwinAnalysisFromSnapshot(snapshot){
  var target = document.getElementById("stack-analysisContainer");
  if(!target) return;
  var payload = buildBurnerAnalysisPayloadFromHmData(snapshot && snapshot.hmData ? snapshot.hmData : (typeof data === "object" ? data : null));
  renderBurnerAnalysisMirror(
    "stack-analysisContainer",
    stackChartInstances,
    "stack",
    payload.wallEntries,
    payload.wallLabels,
    payload.cntBoth,
    payload.cntNG,
    payload.cntOG,
    payload.cntCold
  );
}

function mirrorBurnerAnalysisToHeatMap(wallEntries, wallLabels, cntBoth, cntNG, cntOG, cntCold){
  renderBurnerAnalysisMirror("hm-analysisContainer", hmChartInstances, "hm", wallEntries, wallLabels, cntBoth, cntNG, cntOG, cntCold);
  renderBurnerAnalysisMirror("stack-analysisContainer", stackChartInstances, "stack", wallEntries, wallLabels, cntBoth, cntNG, cntOG, cntCold);
}

function generateAnalysis(options){
  _burnerAnalysisPrimed = true;
  options = options || {};
  wallSeverity={};
  const container=document.getElementById("analysisContainer");
  destroyChartStore(chartInstances);
  destroyChartStore(hmChartInstances);
  destroyChartStore(stackChartInstances);
  if(container) container.innerHTML="";
  var wallLabels = [];
  var cntBoth = [];
  var cntNG = [];
  var cntOG = [];
  var cntCold = [];
  var wallEntries = [];

  Object.entries(data).forEach(([wallName,rows])=>{
    let N=0,O=0,B=0,C=0;
    rows.flat().forEach(c=>{
      if(c==="N")N++;else if(c==="O")O++;
      else if(c==="B")B++;else C++;
    });
    const imb=Math.abs(N-O);
    let sev="normal";
    if(imb>5&&imb<=10) sev="warning";
    if(imb>10&&imb<=20) sev="major";
    if(imb>20) sev="critical";
    wallSeverity[wallName]=sev;
    wallLabels.push("Wall " + wallName);
    cntBoth.push(B);
    cntNG.push(N);
    cntOG.push(O);
    cntCold.push(C);

    const displayName = "Wall "+wallName;
    const {direction,dirColor,desc,action}=getImbalanceInfo(N,O,imb,sev,displayName);
    const sc=sev==="normal"?"#4ade80":sev==="warning"?"#facc15":sev==="major"?"#fb923c":"#f87171";
    wallEntries.push({
      wallName: wallName,
      displayName: displayName,
      B: B,
      N: N,
      O: O,
      C: C,
      imb: imb,
      sev: sev,
      sc: sc,
      direction: direction,
      dirColor: dirColor,
      desc: desc,
      action: action
    });

    if(container){
      const block=document.createElement("div");
      block.className="analysis-block analysis-wall-card";
      block.setAttribute("data-wall-analysis", wallName);
      block.innerHTML = buildAnalyticsBlockHtml(displayName, B, N, O, C, imb, sc, direction, dirColor, sev, desc, action, "ch_" + wallName.replace(/\s/g,'_'));
      container.appendChild(block);

      const cv=document.getElementById("ch_"+wallName.replace(/\s/g,'_'));
      chartInstances[wallName] = createAnalyticsPieChart(cv, B, N, O, C);
    }
  });

  if(container){
    var summaryBlock = document.createElement("div");
    summaryBlock.className = "analysis-block analysis-summary-card";
    summaryBlock.setAttribute("data-wall-analysis", "SUMMARY");
    summaryBlock.innerHTML = '<h3>Wall-Wise Burner Mix Summary</h3><div class="chart-wrap"><canvas id="analysisWallSummaryChart"></canvas></div>';
    container.appendChild(summaryBlock);
    const summaryCanvas=document.getElementById("analysisWallSummaryChart");
    if(summaryCanvas){
      chartInstances["_wallSummary"] = createAnalyticsSummaryChart(summaryCanvas, wallLabels, cntBoth, cntNG, cntOG, cntCold);
    }
  }

  /* Unified bottom banner + sound for imbalance and high-frequency cleaning alarms */
  syncMasterAlarmBanner();

  /* Keep wall severity/current cell state fresh, but avoid tearing down
     the whole burner grid when an in-place update is sufficient. */
  if(options.skipRender){
    refreshBurnerWallSeverityBars();
  }else{
    if(!refreshBurnerWallTablesInPlace()) render();
  }
  refreshAlarmPanel();
  updateAlarmTabBadge();
  window._latestBurnerAnalysisPayload = {
    wallEntries: wallEntries,
    wallLabels: wallLabels,
    cntBoth: cntBoth,
    cntNG: cntNG,
    cntOG: cntOG,
    cntCold: cntCold
  };
  mirrorBurnerAnalysisToHeatMap(wallEntries, wallLabels, cntBoth, cntNG, cntOG, cntCold);
}

function refreshThemeSensitivePanels(){
  if(typeof isUserLoggedIn === "function" && !isUserLoggedIn()) return;
  if(typeof generateAnalysis !== "function") return;
  if(!document.getElementById("analysisContainer") && !document.getElementById("hm-analysisContainer") && !document.getElementById("stack-analysisContainer")) return;
  if(!burnerUiReady) return;
  setTimeout(function(){
    generateAnalysis({ skipRender:true });
  }, 0);
}

/* ==================================================
   EXPORT
================================================== */

/* Track the last imported file name so Save writes back same filename */
let lastImportedFileName = "Burner_SCADA_Report.xlsx";

function showPostCleaningBurnerDataNudge(){
  var body = "After burner cleaning, if burner condition changed, update inline Burner Data in Burner Data & Analysis tab.";
  showSaveActionToast("📝 Nudge: After cleaning, update inline Burner Data if condition changed.");
  notifyAndBroadcast("post_cleaning_burner_nudge", "Post-Cleaning Nudge", body, "post_cleaning_burner_nudge", 4000);
}

var REFORMER_SETTINGS_SHEET_NAME = "Reformer Settings";

function appendReformerSettingsSheet(wb){
  if(!wb || typeof XLSX === "undefined" || !XLSX.utils) return false;
  if(typeof window.getReformerDashSyncSettings !== "function") return false;
  var settings = window.getReformerDashSyncSettings();
  if(!settings || typeof settings !== "object") return false;
  var updatedAt = settings.updatedAt || new Date().toISOString();
  var updatedBy = settings.updatedBy || (typeof getLoggedInEmpId === "function" ? getLoggedInEmpId() : "");
  var rows = [["Section","Group","Key","Value","Updated At","Updated By"]];
  var componentNcv = settings.componentNcv || {};
  ["CH4","C2H6","C3H8","H2","CO","CO2","N2"].forEach(function(key){
    if(componentNcv[key] == null) return;
    rows.push(["Component NCV", "gas", key, componentNcv[key], updatedAt, updatedBy]);
  });
  var composition = settings.composition || {};
  ["psa1","psa2","ng"].forEach(function(group){
    var mix = composition[group] || {};
    ["CH4","C2H6","C3H8","H2","CO","CO2","N2"].forEach(function(key){
      if(mix[key] == null) return;
      rows.push(["Gas Composition", group, key, mix[key], updatedAt, updatedBy]);
    });
  });
  var naphtha = settings.naphtha || {};
  rows.push(["Naphtha Basis", "naphtha", "densityFactor", naphtha.densityFactor, updatedAt, updatedBy]);
  rows.push(["Naphtha Basis", "naphtha", "ncv", naphtha.ncv, updatedAt, updatedBy]);
  var hgu = settings.hgu || {};
  var hguDivisors = hgu.divisors || {};
  rows.push(["HGU Basis", "hgu", "mode", hgu.mode || "naphtha", updatedAt, updatedBy]);
  rows.push(["HGU Basis", "hgu", "naphthaDivisor", hguDivisors.naphtha, updatedAt, updatedBy]);
  rows.push(["HGU Basis", "hgu", "ngDivisor", hguDivisors.ng, updatedAt, updatedBy]);
  var ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [{wch:18},{wch:12},{wch:14},{wch:14},{wch:24},{wch:14}];
  XLSX.utils.book_append_sheet(wb, ws, REFORMER_SETTINGS_SHEET_NAME);
  return true;
}

function importReformerSettingsFromWorkbook(wb){
  if(!wb || !wb.SheetNames || typeof XLSX === "undefined" || !XLSX.utils) return false;
  var sheetName = wb.SheetNames.find(function(name){
    return String(name || "").trim().toLowerCase() === REFORMER_SETTINGS_SHEET_NAME.toLowerCase();
  });
  if(!sheetName || !wb.Sheets[sheetName]) return false;
  var rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header:1, raw:false, defval:"" });
  if(!rows || rows.length < 2) return false;
  var payload = {
    version: 1,
    componentNcv: {},
    composition: { psa1:{}, psa2:{}, ng:{} },
    naphtha: {},
    hgu: { mode:"naphtha", divisors:{} },
    updatedAt: "",
    updatedBy: ""
  };
  rows.slice(1).forEach(function(row){
    var section = String(row && row[0] != null ? row[0] : "").trim().toLowerCase();
    var group = String(row && row[1] != null ? row[1] : "").trim();
    var key = String(row && row[2] != null ? row[2] : "").trim();
    var value = row ? row[3] : "";
    var textValue = String(value == null ? "" : value).trim();
    if(row && row[4] && !payload.updatedAt) payload.updatedAt = String(row[4]).trim();
    if(row && row[5] && !payload.updatedBy) payload.updatedBy = String(row[5]).trim();
    if(section.indexOf("hgu") >= 0 && key){
      if(/^mode/i.test(key)){
        if(/^ng/i.test(textValue)) payload.hgu.mode = "ng";
        else if(/^naphtha/i.test(textValue)) payload.hgu.mode = "naphtha";
        return;
      }
    }
    var num = Number(String(value == null ? "" : value).replace(/,/g, "").trim());
    if(!isFinite(num)) return;
    if(section.indexOf("component") >= 0 && section.indexOf("ncv") >= 0 && key){
      payload.componentNcv[key] = num;
    }else if(section.indexOf("gas") >= 0 && payload.composition[group] && key){
      payload.composition[group][key] = num;
    }else if(section.indexOf("naphtha") >= 0 && key){
      if(/^density/i.test(key)) payload.naphtha.densityFactor = num;
      else if(/^ncv/i.test(key)) payload.naphtha.ncv = num;
    }else if(section.indexOf("hgu") >= 0 && key){
      if(/^naphtha/i.test(key)) payload.hgu.divisors.naphtha = num;
      else if(/^ng/i.test(key)) payload.hgu.divisors.ng = num;
    }
  });
  if(!payload.updatedAt) payload.updatedAt = new Date().toISOString();
  if(typeof window.applyReformerDashSyncSettings === "function"){
    return !!window.applyReformerDashSyncSettings(payload, { source:"server" });
  }
  window.__pendingReformerDashSyncSettings = payload;
  return true;
}

async function exportToExcel(options){
  if(window.__burnerBackdateActive && !(options && options.allowFromBackdate)){
    return await saveBackdateBurnerSnapshot();
  }
  options = options || {};
  var silent = !!options.silent;
  /* Commit pending burner changes */
  const hadBurnerPending = Object.keys(burnerPending).length > 0;
  commitBurnerPending();
  if(hadBurnerPending){
    if(!refreshBurnerWallTablesInPlace()) render();
    if(!silent){
      showSaveActionToast("✅ Burner data saved successfully");
      notifyAndBroadcast("burner_data_saved", "Burner Data Saved", "New burner data has been saved.", "burner_data_saved", 3000);
    }
  }

  /* Commit pending cleaning changes */
  const hadCleaningPending = Object.keys(cleaningPending).length > 0;
  commitCleaningPending();
  if(hadCleaningPending){
    buildCleaningTable();
    if(!silent){
      showSaveActionToast("✅ Cleaning dates saved successfully");
      notifyAndBroadcast("burner_cleaning_saved", "Burner Cleaning Saved", "New burner cleaning data has been saved.", "burner_cleaning_saved", 3000);
      setTimeout(showPostCleaningBurnerDataNudge, 900);
    }
  }

  const wb = XLSX.utils.book_new();

  /* Sheet 1: Burner Data */
  const rows = [["Wall","Row","Burner","Value","Opening (%)"]];
  Object.entries(data).forEach(([w,wr])=>{
    wr.forEach((r,ri)=>r.forEach((c,ci)=>rows.push([w,"R"+(ri+1),"B"+(ci+1),c,getBurnerOpeningValue(w, ri, ci, c)])));
  });
  const ws1 = XLSX.utils.aoa_to_sheet(rows);
  ws1["!cols"] = [{wch:12},{wch:8},{wch:10},{wch:10},{wch:12}];
  XLSX.utils.book_append_sheet(wb, ws1, "Burner Data");

  /* Sheet 2+: Cleaning Log per wall */
  const log = loadCleaningLog();
  WALL_NAMES.forEach(w=>{
    const clRows = [["Row \\ Burner",...Array.from({length:BURNERS},(_,i)=>"B"+(i+1))]];
    for(let r=1;r<=ROWS;r++){
      const row = ["R"+r];
      for(let b=1;b<=BURNERS;b++){
        const key="R"+r+"B"+b;
        row.push((log[w]&&log[w][key])?log[w][key]:"—");
      }
      clRows.push(row);
    }
    const ws2 = XLSX.utils.aoa_to_sheet(clRows);
    ws2["!cols"] = clRows[0].map((_,i)=>({wch:i===0?12:14}));
    XLSX.utils.book_append_sheet(wb, ws2, "Cleaning Wall "+w);
  });

  /* Sheet: Cleaning History (all cleaning events) */
  const hist = loadCleaningHistory();
  const histRows = [["Wall","Row","Burner","Date"]];
  WALL_NAMES.forEach(function(w){
    const wallHist = (hist && hist[w]) ? hist[w] : {};
    const keys = Object.keys(wallHist).sort(function(a,b){
      var ma = String(a || "").match(/^R(\d+)B(\d+)$/i);
      var mb = String(b || "").match(/^R(\d+)B(\d+)$/i);
      var ra = ma ? parseInt(ma[1], 10) : 0;
      var rb = mb ? parseInt(mb[1], 10) : 0;
      if(ra !== rb) return ra - rb;
      var ba = ma ? parseInt(ma[2], 10) : 0;
      var bb = mb ? parseInt(mb[2], 10) : 0;
      return ba - bb;
    });
    keys.forEach(function(key){
      var mm = String(key || "").match(/^R(\d+)B(\d+)$/i);
      if(!mm) return;
      var rNum = parseInt(mm[1], 10);
      var bNum = parseInt(mm[2], 10);
      var dates = Array.isArray(wallHist[key]) ? wallHist[key].filter(Boolean).slice().sort() : [];
      dates.forEach(function(d){
        histRows.push([w, "R" + rNum, "B" + bNum, d]);
      });
    });
  });
  const wsHist = XLSX.utils.aoa_to_sheet(histRows);
  wsHist["!cols"] = [{wch:8},{wch:8},{wch:10},{wch:14}];
  XLSX.utils.book_append_sheet(wb, wsHist, "Cleaning History");

  /* Sheet: Tip Damage Log */
  var tipDataSaved = loadTipData();
  var tipHeaders = ["#","Wall","Row","Burner","Tip Damage","Damage Date","Replaced","Replacement Date","Remarks"];
  var tipSheetRows = [tipHeaders];
  tipDataSaved.forEach(function(r, i){
    tipSheetRows.push([i+1, r.wall||"", "R"+(r.row||""), "B"+(r.burner||""), r.damaged||"No", r.damageDate||"", r.replaced||"No", r.replaceDate||"", r.remarks||""]);
  });
  var wsTip = XLSX.utils.aoa_to_sheet(tipSheetRows);
  wsTip["!cols"] = [{wch:4},{wch:6},{wch:6},{wch:8},{wch:14},{wch:14},{wch:12},{wch:16},{wch:24}];
  XLSX.utils.book_append_sheet(wb, wsTip, "Tip Damage Log");

  /* Sheet: Temp Data */
  var tdProcessHeaders = (Array.isArray(TD_PROCESS_FIELD_BINDINGS) && TD_PROCESS_FIELD_BINDINGS.length)
    ? TD_PROCESS_FIELD_BINDINGS.map(function(binding){
        return binding.exportLabel || binding.label || binding.key || "";
      })
    : [
        "HGU Load (%)",
        "Feed Flow Mixing Point",
        "AB Side COT (°C)",
        "CD Side COT (°C)",
        "Flue Gas (°C)",
        "Excess O2 (%Vol)",
        "Pre-ref Min (°C)",
        "Methane Slip (%Vol)"
      ];
  var tdHeaders = ["Date/Time","Shift"].concat(tdProcessHeaders);
  var phRowKeys   = ["ab-bot","cd-bot","ab-top","cd-top"];
  var phRowLabels = {"ab-bot":"AB Bot","cd-bot":"CD Bot","ab-top":"AB Top","cd-top":"CD Top"};
  phRowKeys.forEach(function(rk){
    for(var ph=1;ph<=15;ph++) tdHeaders.push(phRowLabels[rk]+" PH"+ph);
  });
  tdHeaders.push("Burner Snapshot JSON");
  tdHeaders.push("Burner Opening Snapshot JSON");
  tdHeaders.push("Burners Recorded","Advisor audit");
  var tdRows = [tdHeaders];
  if(Array.isArray(tempDataEntries) && tempDataEntries.length){
    tempDataEntries.forEach(function(e){
      var row=[e.dt||"", e.shift||""];
      if(Array.isArray(TD_PROCESS_FIELD_BINDINGS) && TD_PROCESS_FIELD_BINDINGS.length){
        TD_PROCESS_FIELD_BINDINGS.forEach(function(binding){
          row.push(formatTdProcessFieldValue(binding, getTdProcessEntryValue(e, binding.key)));
        });
      }else{
        row.push(
          e.hguLoad||"",
          e.feedFlowMixingPoint||"",
          e.abCot||"",
          e.cdCot||"",
          e.flueGas||"",
          e.excessO2||"",
          e.preRefMin||"",
          e.methaneSlip||""
        );
      }
      phRowKeys.forEach(function(rk){
        var vals=(e.peepHoles&&e.peepHoles[rk])?e.peepHoles[rk]:[];
        for(var ph=0;ph<15;ph++) row.push(vals[ph]!==undefined?vals[ph]:"");
      });
      var snapshot = getEntryBurnerSnapshot(e);
      var openingSnapshot = getEntryBurnerOpeningSnapshot(e, snapshot || data);
      row.push(snapshot ? JSON.stringify(snapshot) : "");
      row.push(openingSnapshot ? JSON.stringify(openingSnapshot) : "");
      row.push(e && e.burnersRecorded === true ? "true" : "false", e && e.advisorAudit ? JSON.stringify(e.advisorAudit) : "");
      tdRows.push(row);
    });
  }
  var wsTD = XLSX.utils.aoa_to_sheet(tdRows);
  wsTD["!cols"] = tdHeaders.map(function(_,i){ return {wch: i<2?18:14}; });
  XLSX.utils.book_append_sheet(wb, wsTD, "Temp Data");

  appendReformerSettingsSheet(wb);

  const fname = SERVER_SYNC_FILE_NAME || "Burner_SCADA_Report.xlsx";

  /* Primary: central server save (works on any PC) */
  syncHealthMarkSyncing("Uploading");
  var saveStatus = await autoExportToServer(wb, fname);
  if(saveStatus === true){
    syncHealthMarkOk(new Date(), "Uploaded");
    markCurrentAutoSyncDigest();
    if(!silent) showSaveActionToast("✅ Saved to central SCADA server");
    return true;
  }
  if(saveStatus === "queued"){
    var qTag = (typeof shortServerSyncErrorTag === "function") ? shortServerSyncErrorTag() : "";
    var relayHint = "";
    if(qTag === "DNS/NET" && (typeof getRelayBaseUrl === "function") && !getRelayBaseUrl()){
      relayHint = " | Configure relay";
    }
    syncHealthMarkQueued(qTag ? ("Retry " + qTag) : "Waiting network");
    markCurrentAutoSyncDigest();
    if(!silent) showSaveActionToast("📶 Weak network: save queued, will auto-sync" + (qTag ? " (" + qTag + ")" : "") + relayHint);
    return "queued";
  }
  syncHealthMarkQueued("Central offline · local save");
  if(!silent) showSaveActionToast("📶 Central unavailable. Data kept locally and queued for auto-sync.");
  return "queued";
}

/* ==================================================
   IMPORT
================================================== */
function importFromExcel(event){
  const file=event.target.files[0];if(!file)return;
  lastImportedFileName = file.name;
  _doImport(file, ()=>{ event.target.value=""; });
}

/* ── Smart Refresh: server sync only ── */
var smartRefreshInFlight = false;
function setRefreshButtonBusy(busy){
  var btn = document.getElementById("refreshDataBtn");
  if(!btn) return;
  btn.disabled = !!busy;
  btn.style.opacity = busy ? "0.75" : "1";
  btn.style.pointerEvents = busy ? "none" : "auto";
  if(busy){
    btn.setAttribute("data-refresh-busy", "1");
    btn.textContent = "⏳ Refreshing...";
  }else{
    btn.removeAttribute("data-refresh-busy");
    btn.textContent = btn.getAttribute("data-refresh-default-label") || "🔄 Refresh Data";
  }
  if(busy) syncHealthMarkSyncing("Refreshing");
}
async function smartRefresh(){
  if(smartRefreshInFlight){
    showHeaderActionToast("⏳ Refresh already in progress");
    return false;
  }
  smartRefreshInFlight = true;
  setRefreshButtonBusy(true);
  clearSyncDebug("Manual refresh");
  showHeaderActionToast("🔄 Refreshing...");
  flushQueuedServerExport(false).catch(function(){});
  try{
    var okServer = await withTimeout(autoImportFromServer(true), 22000);
    if(!okServer){
      var localFallback = loadLastServerSnapshot();
      var loadedLocal = await importServerReportPayload(localFallback);
      if(loadedLocal){
        syncHealthMarkQueued("Server offline · local snapshot");
        showHeaderActionToast("📴 Server unavailable. Loaded last synced local copy.");
        return true;
      }
      syncHealthMarkQueued("No central update");
      showHeaderActionToast("ℹ No central update found. Keeping current local data.");
      return true;
    }
    return true;
  }catch(e){
    try{
      var localFallback2 = loadLastServerSnapshot();
      var loadedLocal2 = await importServerReportPayload(localFallback2);
      if(loadedLocal2){
        syncHealthMarkQueued("Refresh timeout · local snapshot");
        showHeaderActionToast("📴 Refresh timed out. Showing last synced local copy.");
        return true;
      }
    }catch(_ignore){}
    syncHealthMarkQueued("Refresh timeout");
    showHeaderActionToast("📶 Refresh timed out. Keeping current local data.");
    return true;
  }finally{
    setRefreshButtonBusy(false);
    smartRefreshInFlight = false;
  }
}

function normalizeImportedCleaningDate(rawVal){
  if(rawVal == null) return "";
  var s = String(rawVal).trim();
  if(!s || s === "—" || s === "-" || /^n\/a$/i.test(s) || /^na$/i.test(s) || /^null$/i.test(s)) return "";
  if(/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  var dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if(dmy){
    var dd = parseInt(dmy[1], 10);
    var mm = parseInt(dmy[2], 10);
    var yy = String(dmy[3]);
    if(yy.length === 2){
      var yyNum = parseInt(yy, 10);
      yy = String(yyNum >= 70 ? (1900 + yyNum) : (2000 + yyNum));
    }
    var yyyy = parseInt(yy, 10);
    var dt = new Date(Date.UTC(yyyy, mm - 1, dd));
    if(!isNaN(dt.getTime()) && (dt.getUTCFullYear() === yyyy) && (dt.getUTCMonth() + 1 === mm) && (dt.getUTCDate() === dd)){
      return String(yyyy).padStart(4, "0") + "-" + String(mm).padStart(2, "0") + "-" + String(dd).padStart(2, "0");
    }
  }

  var parsed = new Date(s);
  if(!isNaN(parsed.getTime())){
    return parsed.toISOString().slice(0, 10);
  }
  return "";
}

function parseImportedCleaningWall(sheetName){
  var s = String(sheetName || "").trim().toUpperCase();
  var m = s.match(/(?:CLEANING\s+)?WALL\s*([ABCD])\b/);
  return m ? m[1] : "";
}

function parseImportedIndex(rawVal){
  if(rawVal == null) return 0;
  var m = String(rawVal).match(/(\d{1,3})/);
  if(!m) return 0;
  var n = parseInt(m[1], 10);
  return n > 0 ? n : 0;
}

function _doImport(file, onDone, silent){
  const reader=new FileReader();

  reader.onload=e=>{
    try{
      /* FIX 1: use ArrayBuffer — readAsBinaryString is deprecated and fails silently
         in modern Chrome/Edge, causing nd to stay empty so nothing updates */
      const wb=XLSX.read(new Uint8Array(e.target.result),{type:"array"});
      const ws=wb.Sheets[wb.SheetNames[0]];
      const rows=XLSX.utils.sheet_to_json(ws,{header:1,raw:false});

      const nd={};
      const importedOpeningData={};
      let parsedCount=0;

      /* First pass: collect all valid cells */
      const cells=[];
      rows.slice(1).forEach(r=>{
        const w  = r[0]!=null ? String(r[0]).trim() : "";
        const rl = r[1]!=null ? String(r[1]).trim() : "";
        const bl = r[2]!=null ? String(r[2]).trim() : "";
        const v  = r[3]!=null ? String(r[3]).trim().toUpperCase() : "";
        const op = r[4];
        if(!w||!rl||!bl||!v)return;
        const ri=parseInt(rl.replace(/\D/g,""))-1;
        const ci=parseInt(bl.replace(/\D/g,""))-1;
        if(ri>=0&&ci>=0&&["B","N","O","C"].includes(v))
          cells.push({w,ri,ci,v,op});
      });

      /* Detect actual row/burner count from data — never hardcode and clip */
      const maxRows    = cells.reduce((m,c)=>Math.max(m,c.ri+1), ROWS);
      const maxBurners = cells.reduce((m,c)=>Math.max(m,c.ci+1), BURNERS);

      /* Second pass: write into correctly sized grids */
      cells.forEach(({w,ri,ci,v,op})=>{
        if(!nd[w])
          nd[w]=Array.from({length:maxRows},()=>Array(maxBurners).fill("C"));
        if(!importedOpeningData[w])
          importedOpeningData[w]=Array.from({length:maxRows},()=>Array(maxBurners).fill(0));
        nd[w][ri][ci]=v;
        importedOpeningData[w][ri][ci]=normalizeBurnerOpeningValue(op, v);
        parsedCount++;
      });

      if(!Object.keys(nd).length||parsedCount===0){
        alert("No valid burner data found.\n\nExpected columns: Wall | Row (R1…) | Burner (B1…) | Value (B/N/O/C) | Opening (%) optional");
        return;
      }

      /* Parse Cleaning sheets (current log + optional history) */
      var importedCleaningLog = {};
      var importedCleaningHist = {};
      var foundCleaningSheets = false;
      var foundCleaningHistorySheet = false;

      wb.SheetNames.forEach(function(sheetName){
        var wall = parseImportedCleaningWall(sheetName);
        if(!wall) return;
        foundCleaningSheets = true;
        var cws = wb.Sheets[sheetName];
        if(!cws) return;
        var cRows = XLSX.utils.sheet_to_json(cws, {header:1, raw:false, defval:""});
        for(var rr=1; rr<=ROWS; rr++){
          var rowVals = cRows[rr] || [];
          for(var bb=1; bb<=BURNERS; bb++){
            var ymd = normalizeImportedCleaningDate(rowVals[bb]);
            if(!ymd) continue;
            var key = "R" + rr + "B" + bb;
            if(!importedCleaningLog[wall]) importedCleaningLog[wall] = {};
            importedCleaningLog[wall][key] = ymd;
            if(!importedCleaningHist[wall]) importedCleaningHist[wall] = {};
            if(!importedCleaningHist[wall][key]) importedCleaningHist[wall][key] = [];
            if(importedCleaningHist[wall][key].indexOf(ymd) === -1) importedCleaningHist[wall][key].push(ymd);
          }
        }
      });

      var histSheetName = wb.SheetNames.find(function(n){
        return String(n || "").trim().toLowerCase() === "cleaning history";
      });
      if(histSheetName){
        foundCleaningHistorySheet = true;
        var hws = wb.Sheets[histSheetName];
        var hRows = XLSX.utils.sheet_to_json(hws, {header:1, raw:false, defval:""});
        hRows.slice(1).forEach(function(row){
          var wallRaw = row && row[0] != null ? String(row[0]).trim().toUpperCase() : "";
          var wallMatch = wallRaw.match(/[ABCD]/);
          var wall = wallMatch ? wallMatch[0] : "";
          var rNum = parseImportedIndex(row ? row[1] : "");
          var bNum = parseImportedIndex(row ? row[2] : "");
          var ymd = normalizeImportedCleaningDate(row ? row[3] : "");
          if(!wall || !rNum || !bNum || !ymd) return;
          if(rNum < 1 || rNum > ROWS || bNum < 1 || bNum > BURNERS) return;

          var key = "R" + rNum + "B" + bNum;
          if(!importedCleaningHist[wall]) importedCleaningHist[wall] = {};
          if(!importedCleaningHist[wall][key]) importedCleaningHist[wall][key] = [];
          if(importedCleaningHist[wall][key].indexOf(ymd) === -1) importedCleaningHist[wall][key].push(ymd);
          if(!importedCleaningLog[wall]) importedCleaningLog[wall] = {};
          if(!importedCleaningLog[wall][key] || ymd > importedCleaningLog[wall][key]){
            importedCleaningLog[wall][key] = ymd;
          }
        });
      }

      Object.keys(importedCleaningHist).forEach(function(w){
        Object.keys(importedCleaningHist[w]).forEach(function(k){
          importedCleaningHist[w][k].sort();
          if(!importedCleaningLog[w]) importedCleaningLog[w] = {};
          if(!importedCleaningLog[w][k] && importedCleaningHist[w][k].length){
            importedCleaningLog[w][k] = importedCleaningHist[w][k][importedCleaningHist[w][k].length - 1];
          }
        });
      });

      /* overwrite in-memory data and persist */
      data=nd;
      burnerOpeningData = sanitizeBurnerOpeningShape(importedOpeningData, nd);
      reconcileBurnerStateOpeningStores(true);

      if(foundCleaningSheets || foundCleaningHistorySheet){
        saveCleaningLog(importedCleaningLog);
        saveCleaningHistory(importedCleaningHist);
        if(typeof clearCleaningUnsaved === "function") clearCleaningUnsaved();
      }

      /* FIX 3: force full re-render, then show alert so DOM paints first */
      generateAnalysis();   /* rebuilds wall tables and analysis */
      buildCleaningTable(); /* rebuild cleaning log after import */

      /* ── Import Temp Data sheet if present ── */
      try{
        var tdSheetName = wb.SheetNames.find(function(n){ return n.trim().toLowerCase()==="temp data"; });
        if(tdSheetName){
          var tdWS   = wb.Sheets[tdSheetName];
          var tdData = XLSX.utils.sheet_to_json(tdWS, {header:1, raw:false, defval:""});
          if(tdData.length > 1){
            var tdHeader = tdData[0] || [];
            var low = tdHeader.map(function(h){ return String(h||"").toLowerCase(); });
            function colIdx(matchers, fallback){
              for(var i=0;i<low.length;i++){
                for(var j=0;j<matchers.length;j++) if(low[i].indexOf(matchers[j])>=0) return i;
              }
              return fallback;
            }

            var idxDate       = colIdx(["date/time","date"], 0);
            var idxShift      = colIdx(["shift"], 1);
            var idxHguLoad    = colIdx(["hgu load"], -1);
            var idxFeedFlowMixingPoint = colIdx(["feed flow mixing point","feed flow","fic2405"], -1);
            var idxAbCot      = colIdx(["ab side cot","ab cot"], idxHguLoad>=0 ? (idxFeedFlowMixingPoint>=0 ? 4 : 3) : 2);
            var idxCdCot      = colIdx(["cd side cot","cd cot"], idxHguLoad>=0 ? (idxFeedFlowMixingPoint>=0 ? 5 : 4) : 3);
            var idxFlue       = colIdx(["flue gas"], idxHguLoad>=0 ? (idxFeedFlowMixingPoint>=0 ? 6 : 5) : 4);
            var idxExcessO2   = colIdx(["excess o2","o2 excess","o2"], idxHguLoad>=0 ? (idxFeedFlowMixingPoint>=0 ? 7 : 6) : 5);
            var idxPreMax     = colIdx(["pre-ref max","prereformer max"], idxHguLoad>=0 ? (idxFeedFlowMixingPoint>=0 ? 8 : 7) : 6);
            var idxPreMin     = colIdx(["pre-ref min","prereformer min"], idxHguLoad>=0 ? (idxFeedFlowMixingPoint>=0 ? 9 : 8) : 7);
            var idxMethane    = colIdx(["methane slip","ch4 slip"], -1);
            var idxPsa1Og     = colIdx(["psa-1 off gas","psa-1 og","psa1 og"], -1);
            var idxPsa2Og     = colIdx(["psa-2 off gas","psa-2 og","psa2 og"], -1);
            var idxNaphthaFuel = colIdx(["naphtha fuel"], -1);
            var idxPsa1TipP   = colIdx(["psa-1 off gas tip pressure","psa-1 tip p","psa1 tip p"], -1);
            var idxNgTipP     = colIdx(["natural gas tip pressure","ng tip p"], -1);
            var idxNaphthaTipP = colIdx(["ng fuel flow","ng flow","naphtha tip pressure","naphtha tip p"], -1);
            var idxNgFuelTemp = colIdx(["ng fuel temp","ng fuel temperature"], -1);
            var idxTag2411    = colIdx(["gja.2041tic2411","tag 2411","unknown"], -1);
            var idxSnapshot   = colIdx(["burner snapshot json","burner snapshot","snapshot"], -1);
            var idxOpeningSnapshot = colIdx(["burner opening snapshot json","burner opening snapshot","opening snapshot json","opening snapshot"], -1);
            var auditIndex=colIdx(["advisor audit"],-1);
            var idxBurnersRec = colIdx(["burners recorded","burnersrecorded","burner state recorded"], -1);
            var phRowKeys2    = ["ab-bot","cd-bot","ab-top","cd-top"];
            var peepColumnMeta = buildTempDataPeepColumnMap(tdHeader);
            var hasExplicitPeepColumns = peepColumnMeta.count > 0;
            var scalarIndexes = [
              idxHguLoad, idxFeedFlowMixingPoint, idxAbCot, idxCdCot, idxFlue, idxExcessO2, idxPreMax, idxPreMin, idxMethane,
              idxPsa1Og, idxPsa2Og, idxNaphthaFuel, idxPsa1TipP, idxNgTipP, idxNaphthaTipP, idxNgFuelTemp, idxTag2411
            ].filter(function(idx){ return idx >= 0; });
            var colOffsetStart = scalarIndexes.length
              ? (Math.max.apply(null, scalarIndexes) + 1)
              : (idxHguLoad>=0 ? (idxFeedFlowMixingPoint>=0 ? 11 : 10) : 8);

            tempDataEntries = [];
            tdData.slice(1).forEach(function(row){
              if(!row[idxDate] && !row[idxShift]) return; /* skip completely empty rows */
              var entry = {
                dt:         row[idxDate]||"",
                shift:      row[idxShift]||"",
                hguLoad:    idxHguLoad>=0 ? (row[idxHguLoad]||"") : "",
                feedFlowMixingPoint: idxFeedFlowMixingPoint>=0 ? (row[idxFeedFlowMixingPoint]||"") : "",
                abCot:      row[idxAbCot]||"",
                cdCot:      row[idxCdCot]||"",
                flueGas:    row[idxFlue]||"",
                excessO2:   row[idxExcessO2]||"",
                preRefMin:  row[idxPreMin]||"",
                methaneSlip: idxMethane>=0 ? (row[idxMethane]||"") : "",
                psa1Og:     idxPsa1Og>=0 ? (row[idxPsa1Og]||"") : "",
                psa2Og:     idxPsa2Og>=0 ? (row[idxPsa2Og]||"") : "",
                naphthaFuel: idxNaphthaFuel>=0 ? (row[idxNaphthaFuel]||"") : "",
                psa1TipP:   idxPsa1TipP>=0 ? (row[idxPsa1TipP]||"") : "",
                ngTipP:     idxNgTipP>=0 ? (row[idxNgTipP]||"") : "",
                naphthaTipP: idxNaphthaTipP>=0 ? (row[idxNaphthaTipP]||"") : "",
                ngFuelTemp: idxNgFuelTemp>=0 ? (row[idxNgFuelTemp]||"") : "",
                tag2411:    idxTag2411>=0 ? (row[idxTag2411]||"") : "",
                peepHoles:  {}
              };
              var colOffset = colOffsetStart;
              phRowKeys2.forEach(function(rk){
                entry.peepHoles[rk] = [];
                for(var ph=0;ph<15;ph++){
                  var explicitIdx = peepColumnMeta.map[rk + ":" + ph];
                  var mappedIdx = (explicitIdx != null) ? explicitIdx : colOffset;
                  entry.peepHoles[rk].push(sanitizeTstValue(mappedIdx != null ? row[mappedIdx] : ""));
                  if(!hasExplicitPeepColumns || explicitIdx == null) colOffset++;
                }
              });
              if(idxSnapshot >= 0){
                var rawSnap = row[idxSnapshot];
                var parsedSnap = null;
                if(rawSnap && typeof rawSnap === "string"){
                  try{ parsedSnap = JSON.parse(rawSnap); }catch(e){}
                }else if(rawSnap && typeof rawSnap === "object"){
                  parsedSnap = rawSnap;
                }
                if(parsedSnap && typeof parsedSnap === "object"){
                  entry.burnerSnapshot = sanitizeBurnerSnapshotShape(parsedSnap);
                }
              }
              if(idxOpeningSnapshot >= 0){
                var rawOpeningSnap = row[idxOpeningSnapshot];
                var parsedOpeningSnap = null;
                if(rawOpeningSnap && typeof rawOpeningSnap === "string"){
                  try{ parsedOpeningSnap = JSON.parse(rawOpeningSnap); }catch(e){}
                }else if(rawOpeningSnap && typeof rawOpeningSnap === "object"){
                  parsedOpeningSnap = rawOpeningSnap;
                }
                if(parsedOpeningSnap && typeof parsedOpeningSnap === "object"){
                  entry.openingSnapshot = sanitizeBurnerOpeningShape(parsedOpeningSnap, entry.burnerSnapshot || data);
                }
              }
              sanitizeTempEntryRecord(entry);
              if(auditIndex>=0 && row[auditIndex]) try{ entry.advisorAudit=JSON.parse(row[auditIndex]); }catch(auditError){}
              var recRaw = idxBurnersRec >= 0 ? row[idxBurnersRec] : "";
              entry.burnersRecorded = (recRaw === true || /^true|1|yes$/i.test(String(recRaw || "").trim()));
              tempDataEntries.push(entry);
            });
            ensureTempEntriesHaveSnapshots();
            try{ localStorage.setItem("tempDataEntries", JSON.stringify(tempDataEntries)); }catch(e){}
            renderTempDataTable();
          }
        }
      } catch(tdErr){
        console.warn("Temp Data sheet import error:", tdErr);
      }

      try{
        importReformerSettingsFromWorkbook(wb);
      }catch(refSettingsErr){
        console.warn("Reformer Settings sheet import error:", refSettingsErr);
      }

      setTimeout(()=>{
        if(!silent) alert("✅ Import successful!\n"+Object.keys(nd).length+" wall(s) loaded, "+parsedCount+" cells updated.");
      },50);
      if(!silent){
        setTimeout(function(){
          exportToExcel().catch(function(syncErr){
            console.warn("Auto sync after import failed:", syncErr);
            showSaveActionToast("⚠ Import done locally, but central sync failed.");
          });
        }, 120);
      }

    }catch(err){
      alert("Import error: "+err.message);
    }

    if(onDone) onDone();
  };

  reader.readAsArrayBuffer(file);
}

/* ==================================================
   BURNER CLEANING LOG
================================================== */
const CLEANING_KEY    = "burnerCleaningLog";
const CLEANING_HIST   = "burnerCleaningHistory";
const TIP_DAMAGE_KEY  = "burnerTipDamageLog";

/* ── Tip Damage helpers ── */
function loadTipData(){
  try{ var r=localStorage.getItem(TIP_DAMAGE_KEY); return r?JSON.parse(r):[]; }catch(e){ return []; }
}
function saveTipDataStore(rows){
  localStorage.setItem(TIP_DAMAGE_KEY, JSON.stringify(rows));
}

var tipRows = [];  /* in-memory working copy */

function initTipTable(){
  _tipTablePrimed = true;
  tipRows = loadTipData();
  if(!tipRows.length) tipRows = [newTipRow()];  /* start with one blank row */
  renderTipTable();
}

function newTipRow(){
  return {wall:"A", row:"1", burner:"1", damaged:"No", damageDate:"", replaced:"No", replaceDate:"", remarks:""};
}

function addTipRow(){
  tipRows.push(newTipRow());
  renderTipTable();
  markTipUnsaved();
  /* scroll to last row */
  var tbody = document.getElementById("tipDamageBody");
  if(tbody){ var last = tbody.lastElementChild; if(last) last.scrollIntoView({behavior:"smooth",block:"nearest"}); }
}

function deleteTipRow(idx){
  if(tipRows.length <= 1){ tipRows = [newTipRow()]; }
  else { tipRows.splice(idx, 1); }
  renderTipTable();
  markTipUnsaved();
}

function markTipUnsaved(){
  var b = document.getElementById("tipUnsavedBadge");
  if(b) b.style.display = "inline-block";
}
function clearTipUnsaved(){
  var b = document.getElementById("tipUnsavedBadge");
  if(b) b.style.display = "none";
}

function saveTipData(){
  collectTipFromDOM();
  saveTipDataStore(tipRows);
  clearTipUnsaved();
  showSaveActionToast("✅ Burner tip data saved successfully!");
  notifyAndBroadcast("burner_tip_data_saved", "Burner Tip Data Saved", "Burner tip inspection data has been saved.", "burner_tip_data_saved", 3000);
}

function collectTipFromDOM(){
  /* Pull current values from DOM inputs/selects into tipRows */
  var tbody = document.getElementById("tipDamageBody");
  if(!tbody) return;
  var trs = tbody.querySelectorAll("tr");
  trs.forEach(function(tr, i){
    if(!tipRows[i]) return;
    var inputs = tr.querySelectorAll("input,select,textarea");
    /* field order matches renderTipTable column order */
    tipRows[i].wall        = inputs[0] ? inputs[0].value : "";
    tipRows[i].row         = inputs[1] ? inputs[1].value : "";
    tipRows[i].burner      = inputs[2] ? inputs[2].value : "";
    tipRows[i].damaged     = inputs[3] ? inputs[3].value : "No";
    tipRows[i].damageDate  = inputs[4] ? inputs[4].value : "";
    tipRows[i].replaced    = inputs[5] ? inputs[5].value : "No";
    tipRows[i].replaceDate = inputs[6] ? inputs[6].value : "";
    tipRows[i].remarks     = inputs[7] ? inputs[7].value : "";
  });
}

function renderTipTable(){
  var tbody = document.getElementById("tipDamageBody");
  if(!tbody) return;

  var selectStyle = "background:#0f1f38;border:1px solid #334155;border-radius:5px;color:#e2e8f0;font-size:12px;font-weight:600;font-family:Rajdhani,sans-serif;padding:4px 7px;outline:none;cursor:pointer;width:100%;";
  var inputStyle  = "background:#0f1f38;border:1px solid #334155;border-radius:5px;color:#e2e8f0;font-size:12px;font-family:Rajdhani,sans-serif;padding:4px 7px;outline:none;width:100%;";
  var cellStyle   = "padding:6px 8px;border-bottom:1px solid rgba(255,255,255,0.05);vertical-align:middle;";

  var wallOpts   = ["A","B","C","D"].map(function(w){ return '<option value="'+w+'">'+w+'</option>'; }).join("");
  var rowOpts    = [1,2,3,4,5,6].map(function(r){ return '<option value="'+r+'">R'+r+'</option>'; }).join("");
  var burnerOpts = Array.from({length:15},function(_,i){ return '<option value="'+(i+1)+'">B'+(i+1)+'</option>'; }).join("");

  var html = "";
  tipRows.forEach(function(row, i){
    var dmgColor  = row.damaged  === "Yes" ? "#f87171" : "#4ade80";
    var repColor  = row.replaced === "Yes" ? "#4ade80" : (row.damaged === "Yes" ? "#fb923c" : "#64748b");

    /* Damage select options */
    var dmgOpts = ['<option value="No"'+(row.damaged==="No"?" selected":"")+'>✅ No Damage</option>',
                   '<option value="Yes"'+(row.damaged==="Yes"?" selected":"")+'>⚠️ Damaged</option>'].join("");
    /* Replaced select */
    var repOpts = ['<option value="No"'+(row.replaced==="No"?" selected":"")+'>❌ Not Replaced</option>',
                   '<option value="Yes"'+(row.replaced==="Yes"?" selected":"")+'>✅ Replaced</option>'].join("");

    /* Set wall/row/burner selected */
    var wOpts = ["A","B","C","D"].map(function(w){ return '<option value="'+w+'"'+(row.wall===w?" selected":"")+'>'+w+'</option>'; }).join("");
    var rOpts = [1,2,3,4,5,6].map(function(r){ return '<option value="'+r+'"'+(row.row==r?" selected":"")+'>R'+r+'</option>'; }).join("");
    var bOpts = Array.from({length:15},function(_,b){ return '<option value="'+(b+1)+'"'+(row.burner==(b+1)?" selected":"")+'>B'+(b+1)+'</option>'; }).join("");

    html += '<tr style="background:'+(i%2===0?'rgba(255,255,255,0.015)':'rgba(0,0,0,0.1)')+';transition:background 0.15s;"'
          + ' onmouseenter="this.style.background=\'rgba(243,112,34,0.06)\'"'
          + ' onmouseleave="this.style.background=\''+(i%2===0?'rgba(255,255,255,0.015)':'rgba(0,0,0,0.1)')+'\'">';

    html += '<td style="'+cellStyle+'text-align:center;color:#64748b;font-size:11px;font-weight:700;">'+(i+1)+'</td>';

    /* Wall */
    html += '<td style="'+cellStyle+'"><select style="'+selectStyle+'" onchange="markTipUnsaved()">'+wOpts+'</select></td>';
    /* Row */
    html += '<td style="'+cellStyle+'"><select style="'+selectStyle+'" onchange="markTipUnsaved()">'+rOpts+'</select></td>';
    /* Burner */
    html += '<td style="'+cellStyle+'"><select style="'+selectStyle+'" onchange="markTipUnsaved()">'+bOpts+'</select></td>';

    /* Tip Damage */
    html += '<td style="'+cellStyle+'"><select style="'+selectStyle+'color:'+dmgColor+';border-color:'+dmgColor+'66;" onchange="handleTipDmgChange(this,'+i+')">'+dmgOpts+'</select></td>';

    /* Damage Date */
    html += '<td style="'+cellStyle+'"><input type="date" style="'+inputStyle+'" value="'+( row.damageDate||"" )+'" onchange="markTipUnsaved()" '+(row.damaged==="Yes"?'':'disabled style="'+inputStyle+'opacity:0.35;cursor:not-allowed;"')+'></td>';

    /* Replaced */
    html += '<td style="'+cellStyle+'"><select style="'+selectStyle+'color:'+repColor+';border-color:'+repColor+'66;" onchange="handleTipRepChange(this,'+i+')">'+repOpts+'</select></td>';

    /* Replacement Date */
    html += '<td style="'+cellStyle+'"><input type="date" style="'+inputStyle+'" value="'+(row.replaceDate||"")+'" onchange="markTipUnsaved()" '+(row.replaced==="Yes"?'':'disabled style="'+inputStyle+'opacity:0.35;cursor:not-allowed;"')+'></td>';

    /* Remarks */
    html += '<td style="'+cellStyle+'"><input type="text" placeholder="Optional remark..." style="'+inputStyle+'" value="'+( row.remarks||"" ).replace(/"/g,"&quot;")+'" onchange="markTipUnsaved()"></td>';

    /* Delete */
    html += '<td style="'+cellStyle+'text-align:center;">'
          + '<button onclick="deleteTipRow('+i+')" style="background:rgba(239,68,68,0.15);border:1px solid rgba(239,68,68,0.35);color:#f87171;padding:4px 10px;border-radius:4px;font-size:12px;font-weight:700;font-family:Rajdhani,sans-serif;cursor:pointer;" title="Delete this row">🗑</button>'
          + '</td>';

    html += '</tr>';
  });

  if(!html) html = '<tr><td colspan="10" style="text-align:center;color:#475569;padding:20px;">No records. Click ＋ Add Row to begin.</td></tr>';
  tbody.innerHTML = html;
}

function handleTipDmgChange(sel, idx){
  collectTipFromDOM();
  tipRows[idx].damaged = sel.value;
  if(sel.value === "No"){ tipRows[idx].damageDate = ""; tipRows[idx].replaced = "No"; tipRows[idx].replaceDate = ""; }
  renderTipTable();
  markTipUnsaved();
}
function handleTipRepChange(sel, idx){
  collectTipFromDOM();
  tipRows[idx].replaced = sel.value;
  if(sel.value === "No") tipRows[idx].replaceDate = "";
  renderTipTable();
  markTipUnsaved();
}
const FREQ_ALARM_MAX  = 3; /* alarm if cleaned more than this many times in a month */

/* --- Current date log (single date per burner) --- */
function loadCleaningLog(){
  try{
    const raw = localStorage.getItem(CLEANING_KEY);
    return raw ? JSON.parse(raw) : {};
  }catch(e){ return {}; }
}
function saveCleaningLog(log){
  localStorage.setItem(CLEANING_KEY, JSON.stringify(log));
  if(typeof scheduleCuboidPanelRefresh === "function") scheduleCuboidPanelRefresh(20, false);
  if(typeof scheduleCuboidFrameDataPush === "function") scheduleCuboidFrameDataPush(12, false);
}

/* --- History log (array of dates per burner) --- */
function loadCleaningHistory(){
  try{
    const raw = localStorage.getItem(CLEANING_HIST);
    return raw ? JSON.parse(raw) : {};
  }catch(e){ return {}; }
}
function saveCleaningHistory(hist){
  localStorage.setItem(CLEANING_HIST, JSON.stringify(hist));
  if(typeof scheduleCuboidPanelRefresh === "function") scheduleCuboidPanelRefresh(20, false);
  if(typeof scheduleCuboidFrameDataPush === "function") scheduleCuboidFrameDataPush(12, false);
}

/* Add a cleaning event to history */
function recordCleaningEvent(wall, key, date){
  const hist = loadCleaningHistory();
  if(!hist[wall]) hist[wall] = {};
  if(!hist[wall][key]) hist[wall][key] = [];
  /* Avoid duplicate same-date entries */
  if(!hist[wall][key].includes(date)){
    hist[wall][key].push(date);
    hist[wall][key].sort();
  }
  saveCleaningHistory(hist);
}

/* Get all recorded dates for a burner across history, current log, and optional pending edits */
function getBurnerDatesForSelection(wall, key, options){
  var opts = options || {};
  var dates = [];
  var hist = loadCleaningHistory();
  var log = loadCleaningLog();

  if(hist[wall] && Array.isArray(hist[wall][key])){
    dates = dates.concat(hist[wall][key]);
  }
  if(log[wall] && log[wall][key]){
    dates.push(log[wall][key]);
  }
  if(opts.includePending){
    var pendingVal = cleaningPending[wall] && cleaningPending[wall][key];
    if(pendingVal) dates.push(pendingVal);
  }

  return Array.from(new Set(dates.map(function(d){
    return normalizeImportedCleaningDate(d);
  }).filter(Boolean))).sort();
}

/* Cleanings within 6 months (183 days) ending at the burner's latest cleaning */
var CLEAN_6M_NUDGE_MIN = 2;
function countCleaningsIn6Months(wall, key, options){
  var dates = getBurnerDatesForSelection(wall, key, options);
  if(!dates.length) return 0;
  var last = new Date(dates[dates.length-1] + "T00:00:00").getTime();
  if(!isFinite(last)) return 0;
  var from = last - 183*86400000;
  return dates.filter(function(d){ var t = new Date(d + "T00:00:00").getTime(); return isFinite(t) && t >= from && t <= last; }).length;
}

/* Count cleanings in a given YYYY-MM month for a burner */
function countCleaningsInMonth(wall, key, monthStr, options){
  return getBurnerDatesForSelection(wall, key, options).filter(function(d){
    return d.slice(0,7) === monthStr;
  }).length;
}

/* Get all history entries for a burner */
function getBurnerHistory(wall, key){
  const hist = loadCleaningHistory();
  return (hist[wall] && hist[wall][key]) ? hist[wall][key] : [];
}
function formatYMDToDisplay(d){
  if(!d || d.indexOf("-") === -1) return d || "—";
  var p = d.split("-");
  if(p.length !== 3) return d;
  return p[2] + "/" + p[1] + "/" + p[0].slice(2);
}
function populateBurnerSelectorOptions(wallSel, rowSel, burSel){
  if(!wallSel || !rowSel || !burSel) return;
  if(!wallSel.options.length){
    wallSel.innerHTML = WALL_NAMES.map(function(w){ return '<option value="'+w+'">Wall '+w+'</option>'; }).join("");
  }
  if(!rowSel.options.length){
    rowSel.innerHTML = Array.from({length:ROWS}, function(_,i){ var r=i+1; return '<option value="'+r+'">Row '+r+'</option>'; }).join("");
  }
  if(!burSel.options.length){
    burSel.innerHTML = Array.from({length:BURNERS}, function(_,i){ var b=i+1; return '<option value="'+b+'">Burner '+b+'</option>'; }).join("");
  }
}
function setDefaultBurnerSelectorValues(wallSel, rowSel, burSel){
  if(!wallSel || !rowSel || !burSel) return;
  var sel = (typeof getCleaningHistorySelection === "function")
    ? getCleaningHistorySelection()
    : { wall: (typeof cleaningWallFilter !== "undefined" && cleaningWallFilter) ? cleaningWallFilter : "A", row: 1, burner: 1 };
  wallSel.value = sel.wall;
  rowSel.value = String(sel.row);
  burSel.value = String(sel.burner);
}
function getBurnerSelection(wallId, rowId, burnerId){
  var wallEl = document.getElementById(wallId);
  var rowEl = document.getElementById(rowId);
  var burnerEl = document.getElementById(burnerId);
  var wall = wallEl ? wallEl.value : "A";
  var row = rowEl ? parseInt(rowEl.value, 10) : 1;
  var burner = burnerEl ? parseInt(burnerEl.value, 10) : 1;
  return { wall: wall, row: row, burner: burner, key: "R" + row + "B" + burner };
}
var cleaningHistorySelection = { wall:"A", row:1, burner:1, key:"R1B1" };
var cleaningHistoryInlineEdit = { date:"", value:"" };

function getCleaningHistorySelection(){
  var sel = cleaningHistorySelection || {};
  var wall = WALL_NAMES.indexOf(sel.wall) >= 0
    ? sel.wall
    : ((typeof cleaningWallFilter !== "undefined" && cleaningWallFilter) ? cleaningWallFilter : "A");
  var row = parseInt(sel.row, 10);
  var burner = parseInt(sel.burner, 10);
  if(!row || row < 1 || row > ROWS) row = 1;
  if(!burner || burner < 1 || burner > BURNERS) burner = 1;
  return { wall: wall, row: row, burner: burner, key: "R" + row + "B" + burner };
}
function setCleaningHistorySelection(wall, row, burner){
  var current = getCleaningHistorySelection();
  if(current.wall !== wall || current.row !== row || current.burner !== burner){
    cleaningHistoryInlineEdit = { date:"", value:"" };
  }
  cleaningHistorySelection = {
    wall: wall,
    row: row,
    burner: burner,
    key: "R" + row + "B" + burner
  };
  updateCleaningHistoryCellSelectionUI();
  renderCleaningHistoryInspector();
}
function updateCleaningHistoryCellSelectionUI(){
  var sel = getCleaningHistorySelection();
  var cells = document.querySelectorAll('#tab-cleaning [data-cleaning-history-cell="1"]');
  Array.prototype.forEach.call(cells, function(cell){
    var match = cell.getAttribute("data-history-wall") === sel.wall
      && parseInt(cell.getAttribute("data-history-row"), 10) === sel.row
      && parseInt(cell.getAttribute("data-history-burner"), 10) === sel.burner;
    cell.classList.toggle("ct-history-selected", !!match);
  });
}
function clearPendingCleaningForKey(wall, key){
  if(typeof cleaningPending === "undefined" || !cleaningPending[wall] || cleaningPending[wall][key] === undefined) return;
  delete cleaningPending[wall][key];
  if(!Object.keys(cleaningPending[wall]).length) delete cleaningPending[wall];
  if(!Object.keys(cleaningPending).length){
    ["cleaningUnsavedBadge","hm-cleaningUnsavedBadge"].forEach(function(id){
      var unsaved = document.getElementById(id);
      if(unsaved) unsaved.style.display = "none";
    });
  }
}
function persistCleaningDatesForBurner(wall, key, dates){
  var cleaned = (dates || []).filter(function(d){ return !!d; });
  var uniqueSorted = Array.from(new Set(cleaned)).sort();

  var log = loadCleaningLog();
  var hist = loadCleaningHistory();
  if(!log[wall]) log[wall] = {};
  if(!hist[wall]) hist[wall] = {};

  if(uniqueSorted.length){
    hist[wall][key] = uniqueSorted;
    log[wall][key] = uniqueSorted[uniqueSorted.length - 1];
  } else {
    delete hist[wall][key];
    delete log[wall][key];
  }

  saveCleaningLog(log);
  saveCleaningHistory(hist);
  clearPendingCleaningForKey(wall, key);
  return uniqueSorted;
}
function startCleaningHistoryInlineEdit(date){
  if(!date) return;
  cleaningHistoryInlineEdit = { date: date, value: date };
  renderCleaningHistoryInspector();
}
function setCleaningHistoryInlineEditValue(value){
  cleaningHistoryInlineEdit.value = value || "";
}
function cancelCleaningHistoryInlineEdit(){
  cleaningHistoryInlineEdit = { date:"", value:"" };
  renderCleaningHistoryInspector();
}
function saveCleaningHistoryInlineEdit(){
  var sel = getCleaningHistorySelection();
  var original = cleaningHistoryInlineEdit.date;
  var next = cleaningHistoryInlineEdit.value;
  if(!original) return;
  if(!next){
    showToast("⚠ Select a valid cleaning date first.");
    return;
  }

  var dates = getBurnerDatesForSelection(sel.wall, sel.key).slice();
  var replaced = false;
  dates = dates.map(function(d){
    if(!replaced && d === original){
      replaced = true;
      return next;
    }
    return d;
  });
  if(!replaced) dates.push(next);

  persistCleaningDatesForBurner(sel.wall, sel.key, dates);
  cleaningHistoryInlineEdit = { date:"", value:"" };
  buildCleaningTable();
  showSaveActionToast("✅ Cleaning date updated for Wall " + sel.wall + " R" + sel.row + " B" + sel.burner);
}
function deleteCleaningHistoryDate(date){
  var sel = getCleaningHistorySelection();
  if(!date) return;
  var label = formatYMDToDisplay(date);
  if(!confirm("Delete cleaning date " + label + " for Wall " + sel.wall + " R" + sel.row + " B" + sel.burner + "?")) return;

  var dates = getBurnerDatesForSelection(sel.wall, sel.key).filter(function(d){ return d !== date; });
  persistCleaningDatesForBurner(sel.wall, sel.key, dates);
  if(cleaningHistoryInlineEdit.date === date){
    cleaningHistoryInlineEdit = { date:"", value:"" };
  }
  buildCleaningTable();
  showToast("🗑 Cleaning date removed for Wall " + sel.wall + " R" + sel.row + " B" + sel.burner);
}
function renderCleaningHistoryInspector(){
  var panel = document.getElementById("cleaning-history-panel");
  if(!panel) return;

  var sel = getCleaningHistorySelection();
  var dates = getBurnerDatesForSelection(sel.wall, sel.key).slice().sort().reverse();
  if(cleaningHistoryInlineEdit.date && dates.indexOf(cleaningHistoryInlineEdit.date) === -1){
    cleaningHistoryInlineEdit = { date:"", value:"" };
  }

  var selectedEl = document.getElementById("cleaning-history-selected");
  if(selectedEl) selectedEl.textContent = "Wall " + sel.wall + " · Row " + sel.row + " · Burner " + sel.burner;

  var countEl = document.getElementById("cleaning-history-count");
  if(countEl) countEl.textContent = dates.length === 1 ? "1 date" : (dates.length + " dates");

  var latestEl = document.getElementById("cleaning-history-latest");
  if(latestEl) latestEl.textContent = dates.length ? formatYMDToDisplay(dates[0]) : "No history yet";

  var tbody = document.getElementById("cleaning-history-tbody");
  if(!tbody) return;
  if(!dates.length){
    tbody.innerHTML = '<tr><td colspan="3" class="cleaning-history-empty">No cleaning history saved for this burner yet.</td></tr>';
    return;
  }
  tbody.innerHTML = dates.map(function(d, index){
    var editing = cleaningHistoryInlineEdit.date === d;
    var dateCell = editing
      ? '<div class="cleaning-history-date-cell"><input type="date" class="cleaning-history-inline-input" value="' + (cleaningHistoryInlineEdit.value || d) + '" onchange="setCleaningHistoryInlineEditValue(this.value)" oninput="setCleaningHistoryInlineEditValue(this.value)"></div>'
      : '<div class="cleaning-history-date-cell"><strong class="cleaning-history-date-text">' + formatYMDToDisplay(d) + '</strong></div>';
    var actionCell = editing
      ? '<div class="cleaning-history-actions">'
          + '<button type="button" class="cleaning-history-action-btn cha-save" onclick="saveCleaningHistoryInlineEdit()">Save</button>'
          + '<button type="button" class="cleaning-history-action-btn cha-cancel" onclick="cancelCleaningHistoryInlineEdit()">Cancel</button>'
          + '<button type="button" class="cleaning-history-action-btn cha-delete" onclick="deleteCleaningHistoryDate(\'' + d + '\')">Delete</button>'
        + '</div>'
      : '<div class="cleaning-history-actions">'
          + '<button type="button" class="cleaning-history-action-btn cha-edit" onclick="startCleaningHistoryInlineEdit(\'' + d + '\')">Edit</button>'
          + '<button type="button" class="cleaning-history-action-btn cha-delete" onclick="deleteCleaningHistoryDate(\'' + d + '\')">Delete</button>'
        + '</div>';
    return '<tr>'
      + '<td>' + (index + 1) + '</td>'
      + '<td>' + dateCell + '</td>'
      + '<td>' + actionCell + '</td>'
      + '</tr>';
  }).join("");
}
function openBurnerHistoryModal(){
  var modal = document.getElementById("burnerHistoryModal");
  if(!modal) return;

  var wallSel = document.getElementById("bh-wall");
  var rowSel  = document.getElementById("bh-row");
  var burSel  = document.getElementById("bh-burner");

  populateBurnerSelectorOptions(wallSel, rowSel, burSel);
  setDefaultBurnerSelectorValues(wallSel, rowSel, burSel);
  renderBurnerHistoryPreview();
  modal.style.display = "flex";
}
function closeBurnerHistoryModal(){
  var modal = document.getElementById("burnerHistoryModal");
  if(modal) modal.style.display = "none";
}

var burnerDateEditState = { dates: [] };

function openBurnerDateEditModal(){
  var modal = document.getElementById("burnerDateEditModal");
  if(!modal) return;

  var wallSel = document.getElementById("be-wall");
  var rowSel  = document.getElementById("be-row");
  var burSel  = document.getElementById("be-burner");

  populateBurnerSelectorOptions(wallSel, rowSel, burSel);
  setDefaultBurnerSelectorValues(wallSel, rowSel, burSel);
  renderBurnerDateEditor();
  modal.style.display = "flex";
}
function closeBurnerDateEditModal(){
  var modal = document.getElementById("burnerDateEditModal");
  if(modal) modal.style.display = "none";
}
function renderBurnerDateEditor(){
  var sel = getBurnerSelection("be-wall", "be-row", "be-burner");
  burnerDateEditState.dates = getBurnerDatesForSelection(sel.wall, sel.key);

  var title = document.getElementById("be-selected");
  if(title) title.textContent = "Wall " + sel.wall + " · Row " + sel.row + " · Burner " + sel.burner;

  renderBurnerDateEditorRows();
}
function renderBurnerDateEditorRows(){
  var body = document.getElementById("be-list");
  if(!body) return;

  if(!burnerDateEditState.dates.length){
    body.innerHTML = '<div style="text-align:center;color:#94a3b8;padding:12px 8px;">No cleaning dates yet. Click <b>Add Date</b> to create one.</div>';
    return;
  }

  body.innerHTML = burnerDateEditState.dates.map(function(d, i){
    return '<div style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;margin-bottom:8px;">'
      + '<input type="date" value="' + d + '" onchange="setBurnerEditDate(' + i + ', this.value)" style="width:100%;background:#0a1628;border:1px solid #334155;border-radius:6px;color:#e2e8f0;padding:7px 10px;font-family:Rajdhani,sans-serif;font-size:13px;font-weight:700;">'
      + '<button onclick="removeBurnerEditDate(' + i + ')" style="background:rgba(239,68,68,0.15);border:1px solid rgba(239,68,68,0.4);color:#fecaca;padding:7px 11px;border-radius:6px;font-size:12px;font-weight:700;cursor:pointer;">✕</button>'
      + '</div>';
  }).join("");
}
function setBurnerEditDate(index, value){
  burnerDateEditState.dates[index] = value;
}
function addBurnerEditDate(){
  burnerDateEditState.dates.push("");
  renderBurnerDateEditorRows();
}
function removeBurnerEditDate(index){
  burnerDateEditState.dates.splice(index, 1);
  renderBurnerDateEditorRows();
}
function saveBurnerEditedDates(){
  var sel = getBurnerSelection("be-wall", "be-row", "be-burner");
  var uniqueSorted = persistCleaningDatesForBurner(sel.wall, sel.key, burnerDateEditState.dates);

  burnerDateEditState.dates = uniqueSorted.slice();
  renderBurnerDateEditorRows();
  setCleaningHistorySelection(sel.wall, sel.row, sel.burner);
  buildCleaningTable();

  showSaveActionToast("✅ Cleaning dates updated for Wall " + sel.wall + " R" + sel.row + " B" + sel.burner);
  setTimeout(showPostCleaningBurnerDataNudge, 900);
}
function renderBurnerHistoryPreview(){
  var wall = document.getElementById("bh-wall").value;
  var row  = parseInt(document.getElementById("bh-row").value,10);
  var burner = parseInt(document.getElementById("bh-burner").value,10);
  var key = "R"+row+"B"+burner;

  var dates = getBurnerHistory(wall, key).slice();
  var log = loadCleaningLog();
  if(!dates.length && log[wall] && log[wall][key]) dates.push(log[wall][key]);

  dates = Array.from(new Set(dates)).filter(Boolean).sort();
  var lastFive = dates.slice(-5).reverse();

  var title = document.getElementById("bh-selected");
  var body  = document.getElementById("bh-list");
  if(title) title.textContent = "Wall " + wall + " · Row " + row + " · Burner " + burner;

  if(!body) return;
  if(!lastFive.length){
    body.innerHTML = '<div style="text-align:center;color:#94a3b8;padding:16px 8px;">No cleaning history found for this burner.</div>';
    return;
  }
  body.innerHTML = '<ol style="margin:0;padding-left:20px;color:#e2e8f0;">'
    + lastFive.map(function(d){ return '<li style="margin:5px 0;"><b style="color:#7ec8f0;">'+formatYMDToDisplay(d)+'</b></li>'; }).join("")
    + '</ol>';
}

/* Check if any burner has freq alarm this month */
function getFreqAlarms(){
  const monthStr = getActiveCleaningMonthValue();
  const alarms   = [];

  WALL_NAMES.forEach(w => {
    for(let r=1; r<=ROWS; r++){
      for(let b=1; b<=BURNERS; b++){
        const key = "R"+r+"B"+b;
        const cnt = countCleaningsInMonth(w, key, monthStr, { includePending:true });

        if(cnt > FREQ_ALARM_MAX){
          alarms.push({wall:w, row:r, burner:b, key, count:cnt, monthStr});
        }
      }
    }
  });
  return alarms;
}

/* Format date input label: empty = blank, selected = DD/MM/YY */
function formatDateInput(input){
  const td = input.closest("td");
  const label = td ? td.querySelector(".ct-date-label") : null;
  if(input.value){
    const [y,m,d] = input.value.split("-");
    const fmt = d+"/"+m+"/"+String(y||"").slice(-2);
    if(label){
      label.textContent = fmt;
      label.classList.add("ct-date-filled");
      label.classList.remove("ct-date-placeholder");
    }
    if(td){ td.setAttribute("data-val", fmt); }
  } else {
    if(label){
      label.textContent = "";
      label.classList.add("ct-date-placeholder");
      label.classList.remove("ct-date-filled");
    }
    if(td){ td.removeAttribute("data-val"); }
  }
}

function openCleaningDatePicker(input, event){
  if(!input) return false;
  if(event && typeof event.preventDefault === "function") event.preventDefault();
  if(event && typeof event.stopPropagation === "function") event.stopPropagation();
  try{
    input.focus({preventScroll:true});
  }catch(e){
    try{ input.focus(); }catch(_){}
  }
  try{
    if(typeof input.showPicker === "function"){
      input.showPicker();
      return true;
    }
  }catch(e){}
  try{
    input.click();
    return true;
  }catch(e){}
  return false;
}

/* ==================================================
   PENDING CLEANING CHANGES
================================================== */
var cleaningPending = {}; /* staged edits not yet saved */

/* Merge saved log with pending changes for display */
function getMergedCleaningLog(){
  var saved  = loadCleaningLog();
  var merged = JSON.parse(JSON.stringify(saved)); /* deep copy */
  Object.keys(cleaningPending).forEach(function(w){
    if(!merged[w]) merged[w] = {};
    Object.keys(cleaningPending[w]).forEach(function(k){
      var v = cleaningPending[w][k];
      if(v) merged[w][k] = v;
      else  delete merged[w][k];
    });
  });
  return merged;
}

function markCleaningUnsaved(){
  ["cleaningUnsavedBadge","hm-cleaningUnsavedBadge"].forEach(function(id){
    var btn = document.getElementById(id);
    if(btn) btn.style.display = "inline-flex";
  });
}

function clearCleaningUnsaved(){
  ["cleaningUnsavedBadge","hm-cleaningUnsavedBadge"].forEach(function(id){
    var btn = document.getElementById(id);
    if(btn) btn.style.display = "none";
  });
  cleaningPending = {};
}

/* Commit all pending cleaning changes to localStorage */
function commitCleaningPending(){
  if(!Object.keys(cleaningPending).length) return;
  var cl = loadCleaningLog();
  var hist = loadCleaningHistory();

  Object.keys(cleaningPending).forEach(function(w){
    if(!cl[w]) cl[w] = {};
    if(!hist[w]) hist[w] = {};
    Object.keys(cleaningPending[w]).forEach(function(k){
      var v = cleaningPending[w][k];
      if(v){
        cl[w][k] = v;
        if(!hist[w][k]) hist[w][k] = [];
        if(!hist[w][k].includes(v)){
          hist[w][k].push(v);
          hist[w][k].sort();
        }
      } else {
        delete cl[w][k];
      }
    });
  });

  saveCleaningLog(cl);
  saveCleaningHistory(hist);
  clearCleaningUnsaved(); /* resets cleaningPending = {} */
}

var cleaningWallFilter = "A"; /* default wall for cleaning status */

function switchCleaningWall(wall){
  cleaningWallFilter = wall;
  var sel = getCleaningHistorySelection();
  cleaningHistorySelection = {
    wall: wall,
    row: sel.row,
    burner: sel.burner,
    key: "R" + sel.row + "B" + sel.burner
  };
  ["A","B","C","D"].forEach(function(w){
    ["cw-btn-","hm-cw-btn-"].forEach(function(prefix){
      var btn = document.getElementById(prefix + w);
      if(btn) btn.className = (w === wall) ? "cw-btn cw-btn-active" : "cw-btn";
    });
  });
  buildCleaningTable();
}

function renderCleaningTableInto(wrapId, log){
  const wrap = document.getElementById(wrapId);
  if(!wrap) return;
  wrap.innerHTML = "";

  var monthStr = getActiveCleaningMonthValue();
  var wallsToShow = [cleaningWallFilter];
  var selected = getCleaningHistorySelection();

  wallsToShow.forEach(function(w){
    const section = document.createElement("div");
    section.className = "cleaning-wall-section";

    const title = document.createElement("div");
    title.className = "cleaning-wall-title";
    title.textContent = "Wall " + w;
    section.appendChild(title);

    const tbl = document.createElement("table");
    tbl.className = "cleaning-table";
    var nudge6m = [];

    const htr = document.createElement("tr");
    const thRow = document.createElement("th");
    thRow.textContent = "Row / Burner";
    thRow.className = "burner-col";
    htr.appendChild(thRow);
    for(let b = 1; b <= BURNERS; b++){
      const th = document.createElement("th");
      th.textContent = "B" + b;
      htr.appendChild(th);
    }
    tbl.appendChild(htr);

    for(let r = 1; r <= ROWS; r++){
      const tr = document.createElement("tr");
      const tdLabel = document.createElement("td");
      tdLabel.textContent = "R" + r;
      tdLabel.style.cssText = "background:#162032;font-weight:700;color:#f97316;white-space:nowrap;padding:4px 8px;";
      tr.appendChild(tdLabel);

      for(let b = 1; b <= BURNERS; b++){
        const key = "R"+r+"B"+b;
        const td = document.createElement("td");
        const input = document.createElement("input");
        input.type = "date";
        td.setAttribute("data-cleaning-history-cell", "1");
        td.setAttribute("data-history-wall", w);
        td.setAttribute("data-history-row", String(r));
        td.setAttribute("data-history-burner", String(b));

        const savedVal = (log[w] && log[w][key]) ? log[w][key] : "";
        const pendingVal = cleaningPending[w] && Object.prototype.hasOwnProperty.call(cleaningPending[w], key)
          ? cleaningPending[w][key]
          : undefined;
        input.value = savedVal;

        const histCnt = countCleaningsInMonth(w, key, monthStr, { includePending:true });
        if(histCnt > FREQ_ALARM_MAX) td.classList.add("freq-alarm");
        if(savedVal) td.classList.add("date-filled");
        if(pendingVal !== undefined) td.classList.add("ct-pending");

        const histDates = getBurnerHistory(w, key);
        if(histDates.length) td.title = "History: " + histDates.join(", ");
        const cnt6m = countCleaningsIn6Months(w, key, { includePending:true });
        if(cnt6m >= CLEAN_6M_NUDGE_MIN){
          td.classList.add("ct-6m-nudge");
          td.title = (td.title ? td.title + "\n" : "") + "Cleaned " + cnt6m + "x within 6 months - check burner/tip condition";
          nudge6m.push(key + " (" + cnt6m + "x)");
        }
        if(selected.wall === w && selected.row === r && selected.burner === b){
          td.classList.add("ct-history-selected");
        }

        const cellWrap = document.createElement("div");
        cellWrap.className = "ct-cell";
        cellWrap.tabIndex = 0;
        cellWrap.setAttribute("role", "button");
        cellWrap.setAttribute("aria-haspopup", "dialog");
        cellWrap.setAttribute("aria-label", "Select cleaning date for Wall " + w + " Row " + r + " Burner " + b);

        const dateLabel = document.createElement("span");
        dateLabel.className = "ct-date-label";
        const calIcon = document.createElement("span");
        calIcon.className = "ct-cal-icon";
        calIcon.setAttribute("aria-hidden", "true");

        const alarmBadge = document.createElement("span");
        alarmBadge.className = "ct-alarm-badge";
        alarmBadge.textContent = histCnt > FREQ_ALARM_MAX ? ("⚠ " + histCnt + "x") : (cnt6m >= CLEAN_6M_NUDGE_MIN ? ("🔁 " + cnt6m + "x/6m") : "");

        cellWrap.appendChild(dateLabel);
        cellWrap.appendChild(calIcon);
        cellWrap.appendChild(input);
        cellWrap.appendChild(alarmBadge);
        td.appendChild(cellWrap);

        formatDateInput(input);
        function handleDatePickerOpen(ev){
          setCleaningHistorySelection(w, r, b);
          openCleaningDatePicker(input, ev);
        }
        td.addEventListener("click", handleDatePickerOpen);
        cellWrap.addEventListener("keydown", function(ev){
          var key = String(ev && ev.key || "");
          if(key === "Enter" || key === " " || key === "Spacebar"){
            handleDatePickerOpen(ev);
          }
        });
        input.addEventListener("focus", function(){
          setCleaningHistorySelection(w, r, b);
        });

        input.addEventListener("change", function(e){
          const v = e.target.value;
          if(!cleaningPending[w]) cleaningPending[w] = {};
          if(v){
            cleaningPending[w][key] = v;
          } else {
            delete cleaningPending[w][key];
            if(!Object.keys(cleaningPending[w]).length) delete cleaningPending[w];
          }
          if(Object.keys(cleaningPending).length){
            markCleaningUnsaved();
          }else{
            ["cleaningUnsavedBadge","hm-cleaningUnsavedBadge"].forEach(function(id){
              var badge = document.getElementById(id);
              if(badge) badge.style.display = "none";
            });
          }
          buildCleaningTable();
        });
        tr.appendChild(td);
      }
      tbl.appendChild(tr);
    }

    if(nudge6m.length){
      const nd = document.createElement("div");
      nd.className = "ct-6m-nudge-banner";
      nd.style.cssText = "margin:0 0 8px;padding:8px 12px;border-radius:8px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.45);color:#b45309;font-size:12px;font-weight:600;";
      nd.textContent = "🔁 Repeat cleaning nudge (2+ in 6 months), Wall " + w + ": " + nudge6m.join(", ") + ". Check tip, fuel quality and air register.";
      section.appendChild(nd);
    }
    section.appendChild(tbl);
    wrap.appendChild(section);
  });
}

function buildCleaningTable(){
  _cleaningTablePrimed = true;
  const log = getMergedCleaningLog();
  renderCleaningTableInto("cleaningTablesWrap", log);
  renderCleaningTableInto("hm-cleaningTablesWrap", log);
  updateCleaningStatus(log);
  updateCleaningHistoryCellSelectionUI();
  renderCleaningHistoryInspector();
  renderFreqAlarmPanel();
}

function getCleaningMonthSelectIds(){
  return ["cleaningMonthSelect","hm-cleaningMonthSelect","stack-cleaningMonthSelect"];
}
function getActiveCleaningMonthValue(){
  var ids = getCleaningMonthSelectIds();
  for(var i=0; i<ids.length; i++){
    var el = document.getElementById(ids[i]);
    if(el && el.value) return el.value;
  }
  return new Date().toISOString().slice(0,7);
}
function syncCleaningMonthSelectors(value){
  var next = value || new Date().toISOString().slice(0,7);
  getCleaningMonthSelectIds().forEach(function(id){
    var el = document.getElementById(id);
    if(el && el.value !== next) el.value = next;
  });
}
function populateMonthDropdown(){
  var now = new Date();
  var mNames = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  var active = getActiveCleaningMonthValue();
  getCleaningMonthSelectIds().forEach(function(id){
    var sel = document.getElementById(id);
    if(!sel) return;
    var prev = sel.value || active;
    sel.innerHTML = "";
    for(var i=0;i<24;i++){
      var d = new Date(now.getFullYear(), now.getMonth()-i, 1);
      var val = d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");
      var opt = document.createElement("option");
      opt.value = val;
      opt.textContent = mNames[d.getMonth()]+" "+d.getFullYear();
      if(val === prev || (!prev && i===0)) opt.selected = true;
      sel.appendChild(opt);
    }
  });
  syncCleaningMonthSelectors(active);
}
function handleCleaningMonthSelectChange(value){
  syncCleaningMonthSelectors(value);
  buildCleaningTable();
}
function updateCleaningStatus(log){
  populateMonthDropdown();
  var now   = new Date();
  var today = now.toISOString().slice(0,10);
  var dow  = now.getDay();
  var diff = (dow===0?6:dow-1);
  var weekStart = new Date(now); weekStart.setDate(now.getDate()-diff);
  var weekStr   = weekStart.toISOString().slice(0,10);
  var monthStr = getActiveCleaningMonthValue();
  var mNames2 = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  var mParts = monthStr.split("-");
  var mLabel = mNames2[parseInt(mParts[1])-1]+" "+mParts[0];

  var total=0, filled=0, todayC=0, weekC=0, monthC=0;
  var wallCounts = {};
  var rowCounts  = {};

  WALL_NAMES.forEach(function(w){
    wallCounts[w] = 0;
    for(var r=1; r<=ROWS; r++){
      if(!rowCounts[r]) rowCounts[r]=0;
      for(var b=1; b<=BURNERS; b++){
        total++;
        var key = "R"+r+"B"+b;
        var d   = (log[w] && log[w][key]) ? log[w][key] : null;
        if(d){
          filled++;
          wallCounts[w]++;
          rowCounts[r]++;
          if(d === today)                  todayC++;
          if(d >= weekStr && d <= today)   weekC++;
          if(d.slice(0,7) === monthStr)    monthC++;
        }
      }
    }
  });

  syncCleaningMonthSelectors(monthStr);
  var freqLbl=document.getElementById("freqAlarmMonthLabel"); if(freqLbl) freqLbl.textContent="Burners cleaned more than 3 times in "+mLabel;

  ["","hm-","stack-"].forEach(function(prefix){
    function setEl(id,v){ var el=document.getElementById(prefix + id); if(el) el.textContent=v; }
    setEl("cdash-val-today",  todayC);
    setEl("cdash-val-week",   weekC);
    setEl("cdash-val-month",  monthC);
    setEl("cdash-val-total",  filled);
    setEl("cdash-val-pct",    "of "+total+" ("+Math.round(filled/total*100)+"%)");

    var wallWrap = document.getElementById(prefix + "cdash-wall-bars");
    if(wallWrap){
      wallWrap.innerHTML="";
      var maxW = Math.max.apply(null, Object.values(wallCounts).concat([1]));
      WALL_NAMES.forEach(function(w){
        var cnt     = wallCounts[w];
        var pct     = Math.round(cnt/maxW*100);
        var total_w = ROWS*BURNERS;
        var div = document.createElement("div");
        div.className = "cdash-bar-row";
        div.innerHTML = '<div class="cdash-bar-label">Wall '+w+'</div>'
          +'<div class="cdash-bar-track"><div class="cdash-bar-fill" style="width:'+pct+'%"></div></div>'
          +'<div class="cdash-bar-count">'+cnt+'<span class="cdash-bar-of">/'+total_w+'</span></div>';
        wallWrap.appendChild(div);
      });
    }

    var rowWrap = document.getElementById(prefix + "cdash-row-bars");
    if(rowWrap){
      rowWrap.innerHTML="";
      var maxR = Math.max.apply(null, Object.values(rowCounts).concat([1]));
      for(var r=1; r<=ROWS; r++){
        var cnt     = rowCounts[r]||0;
        var pct     = Math.round(cnt/maxR*100);
        var total_r = WALL_NAMES.length*BURNERS;
        var div = document.createElement("div");
        div.className = "cdash-bar-row";
        div.innerHTML = '<div class="cdash-bar-label">Row '+r+'</div>'
          +'<div class="cdash-bar-track"><div class="cdash-bar-fill cdash-bar-row-fill" style="width:'+pct+'%"></div></div>'
          +'<div class="cdash-bar-count">'+cnt+'<span class="cdash-bar-of">/'+total_r+'</span></div>';
        rowWrap.appendChild(div);
      }
    }

    var el = document.getElementById(prefix + "cleaningStatus");
    if(el){
      el.textContent = filled===0 ? "No dates set yet." : filled+" / "+total+" burner cleaning dates recorded";
      el.style.color = filled===total ? "#4ade80" : filled>0 ? "#fbbf24" : "#475569";
    }
  });
}

/* ==================================================
   FREQUENCY ALARM
================================================== */
function showFreqAlarmBanner(wall, row, burner, cnt, monthStr){
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const mLabel = months[parseInt(monthStr.slice(5))-1] + " " + monthStr.slice(0,4);
  showToast("🚨 ALARM: Wall "+wall+" R"+row+" B"+burner+" cleaned "+cnt+" times in "+mLabel+"!");
}

function renderFreqAlarmPanel(){
  /* High-frequency cleaning alarms are now shown in the bottom master alarm banner
     (same behavior as burner imbalance, including sound). */
  syncMasterAlarmBanner();
}

function clearCleaningLog(){
  openClearAllBurners();
}

function renderDeleteModePicker(defaultMode){
  var dm = defaultMode || "both";
  return `
    <label class="sdm-label">What to delete?</label>
    <div style="display:grid;gap:8px;margin-bottom:14px;">
      <label style="display:flex;align-items:center;gap:8px;background:#0f2744;border:1px solid #334155;border-radius:7px;padding:9px 12px;cursor:pointer;font-size:13px;font-weight:600;color:#cbd5e1;">
        <input type="radio" name="sdm-delete-mode" value="current" ${dm==="current"?"checked":""} style="accent-color:#F37022;width:15px;height:15px;"> Current Data Only
      </label>
      <label style="display:flex;align-items:center;gap:8px;background:#0f2744;border:1px solid #334155;border-radius:7px;padding:9px 12px;cursor:pointer;font-size:13px;font-weight:600;color:#cbd5e1;">
        <input type="radio" name="sdm-delete-mode" value="history" ${dm==="history"?"checked":""} style="accent-color:#F37022;width:15px;height:15px;"> History Only
      </label>
      <label style="display:flex;align-items:center;gap:8px;background:#0f2744;border:1px solid #334155;border-radius:7px;padding:9px 12px;cursor:pointer;font-size:13px;font-weight:600;color:#cbd5e1;">
        <input type="radio" name="sdm-delete-mode" value="both" ${dm==="both"?"checked":""} style="accent-color:#F37022;width:15px;height:15px;"> Both Current + History
      </label>
    </div>`;
}
function getSelectedDeleteMode(){
  var el = document.querySelector('input[name="sdm-delete-mode"]:checked');
  return el ? el.value : "both";
}
function getDeleteModeText(mode){
  if(mode==="current") return "current data";
  if(mode==="history") return "history";
  return "current + history";
}
function openClearAllBurners(){
  closeCleaningClearMenu();
  document.getElementById("sdm-title").textContent = "⚠️ Clear All Burners";
  document.getElementById("sdm-body").innerHTML = `
    ${renderDeleteModePicker("both")}
    <div class="sdm-preview">Choose what to clear for all walls and burners.</div>`;
  document.getElementById("sdm-confirm").onclick = function(){
    var mode = getSelectedDeleteMode();
    if(!confirm("Clear " + getDeleteModeText(mode) + " for ALL burners and ALL walls?")) return;
    if(mode==="current" || mode==="both"){
      localStorage.removeItem(CLEANING_KEY);
      cleaningPending = {};
      clearCleaningUnsaved();
    }
    if(mode==="history" || mode==="both"){
      localStorage.removeItem(CLEANING_HIST);
    }
    buildCleaningTable();
    refreshAlarmPanel();
    closeSmartDeleteModal();
    showToast("🗑 Cleared " + getDeleteModeText(mode) + " for all burners");
  };
  openSmartDeleteModal();
}

/* ── Smart Delete Menu ── */
function toggleCleaningClearMenu(e){
  toggleCleaningClearMenuById(e, "cleaningClearMenu");
}
function toggleCleaningClearMenuById(e, menuId){
  if(e && typeof e.stopPropagation === "function") e.stopPropagation();
  var targetId = menuId || "cleaningClearMenu";
  ["cleaningClearMenu","hm-cleaningClearMenu"].forEach(function(id){
    var menu = document.getElementById(id);
    if(!menu) return;
    var shouldOpen = (id === targetId && menu.style.display !== "block");
    menu.style.display = shouldOpen ? "block" : "none";
    if(shouldOpen) positionCleaningClearMenu(menu);
  });
}
function positionCleaningClearMenu(menu){
  if(!menu) return;
  menu.style.top = "calc(100% + 6px)";
  menu.style.bottom = "auto";

  var viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
  var wrap = menu.parentElement;
  var anchorRect = wrap ? wrap.getBoundingClientRect() : menu.getBoundingClientRect();
  var menuRect = menu.getBoundingClientRect();
  var gap = 12;
  var menuHeight = menuRect.height || menu.offsetHeight || 0;
  var spaceBelow = viewportHeight - anchorRect.bottom - gap;
  var spaceAbove = anchorRect.top - gap;

  if(menuHeight > spaceBelow && spaceAbove > spaceBelow){
    menu.style.top = "auto";
    menu.style.bottom = "calc(100% + 6px)";
  }
}
function closeCleaningClearMenu(){
  ["cleaningClearMenu","hm-cleaningClearMenu"].forEach(function(id){
    var menu = document.getElementById(id);
    if(menu) menu.style.display = "none";
  });
}
document.addEventListener("click", function(e){
  var wraps = document.querySelectorAll("[data-cleaning-clear-wrap]");
  for(var i=0; i<wraps.length; i++){
    if(wraps[i].contains(e.target)) return;
  }
  closeCleaningClearMenu();
});

/* ── Clear by Wall ── */
function openClearByWall(){
  closeCleaningClearMenu();
  document.getElementById("sdm-title").textContent = "🧱 Clear by Wall";
  document.getElementById("sdm-body").innerHTML = `
    <label class="sdm-label">Select Wall(s) to Clear</label>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px;">
      ${["A","B","C","D"].map(w=>`<label style="display:flex;align-items:center;gap:8px;background:#0f2744;border:1px solid #334155;border-radius:7px;padding:10px 14px;cursor:pointer;font-size:13px;font-weight:600;color:#cbd5e1;">
        <input type="checkbox" value="${w}" class="sdm-wall-cb" style="accent-color:#F37022;width:15px;height:15px;" checked> Wall ${w}</label>`).join("")}
    </div>
    ${renderDeleteModePicker("both")}
    <div class="sdm-preview" id="sdm-preview">All dates in selected walls will be removed.</div>`;
  document.getElementById("sdm-confirm").onclick = function(){
    var cbs = document.querySelectorAll(".sdm-wall-cb:checked");
    if(!cbs.length){ showToast("⚠ Select at least one wall"); return; }
    var walls = Array.from(cbs).map(cb=>cb.value);
    var mode = getSelectedDeleteMode();
    if(!confirm("Clear " + getDeleteModeText(mode) + " for Wall(s): " + walls.join(", ") + "?")) return;
    var log = loadCleaningLog();
    var hist = loadCleaningHistory();
    walls.forEach(function(w){
      if(mode==="current" || mode==="both"){
        delete log[w];
        if(cleaningPending[w]) delete cleaningPending[w];
      }
      if(mode==="history" || mode==="both"){
        delete hist[w];
      }
    });
    saveCleaningLog(log);
    saveCleaningHistory(hist);
    buildCleaningTable();
    refreshAlarmPanel();
    closeSmartDeleteModal();
    showToast("🗑 Cleared " + getDeleteModeText(mode) + " for Wall " + walls.join(", "));
  };
  openSmartDeleteModal();
}

/* ── Clear by Row ── */
function openClearByRow(){
  closeCleaningClearMenu();
  document.getElementById("sdm-title").textContent = "📋 Clear by Row";
  document.getElementById("sdm-body").innerHTML = `
    <label class="sdm-label">Select Wall</label>
    <select class="sdm-select" id="sdm-row-wall">
      <option value="ALL">All Walls</option>
      ${["A","B","C","D"].map(w=>`<option value="${w}">Wall ${w}</option>`).join("")}
    </select>
    <label class="sdm-label">Select Row(s) to Clear</label>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:14px;">
      ${[1,2,3,4,5,6].map(r=>`<label style="display:flex;align-items:center;gap:8px;background:#0f2744;border:1px solid #334155;border-radius:7px;padding:9px 12px;cursor:pointer;font-size:13px;font-weight:600;color:#cbd5e1;">
        <input type="checkbox" value="${r}" class="sdm-row-cb" style="accent-color:#F37022;width:15px;height:15px;" checked> Row ${r}</label>`).join("")}
    </div>
    ${renderDeleteModePicker("both")}
    <div class="sdm-preview" id="sdm-preview">All burners in selected rows will be cleared.</div>`;
  document.getElementById("sdm-confirm").onclick = function(){
    var rowCbs = document.querySelectorAll(".sdm-row-cb:checked");
    if(!rowCbs.length){ showToast("⚠ Select at least one row"); return; }
    var rows = Array.from(rowCbs).map(cb=>Number(cb.value));
    var wallSel = document.getElementById("sdm-row-wall").value;
    var walls = wallSel === "ALL" ? ["A","B","C","D"] : [wallSel];
    var mode = getSelectedDeleteMode();
    if(!confirm("Clear " + getDeleteModeText(mode) + " for Row(s) " + rows.join(",") + " across Wall(s) " + walls.join(",") + "?")) return;
    var log = loadCleaningLog();
    var hist = loadCleaningHistory();
    walls.forEach(w=>{
      rows.forEach(r=>{
        for(var b=1;b<=BURNERS;b++){
          var key = "R"+r+"B"+b;
          if(mode==="current" || mode==="both"){
            if(log[w]) delete log[w][key];
            if(cleaningPending[w]) delete cleaningPending[w][key];
          }
          if(mode==="history" || mode==="both"){
            if(hist[w]) delete hist[w][key];
          }
        }
      });
    });
    saveCleaningLog(log);
    saveCleaningHistory(hist);
    buildCleaningTable();
    refreshAlarmPanel();
    closeSmartDeleteModal();
    showToast("🗑 Cleared " + getDeleteModeText(mode) + " for Row(s) " + rows.join(",") + " in Wall(s) " + walls.join(","));
  };
  openSmartDeleteModal();
}

/* ── Clear by Date Range ── */
function openClearByDateRange(){
  closeCleaningClearMenu();
  var today = new Date().toISOString().slice(0,10);
  document.getElementById("sdm-title").textContent = "📅 Clear by Date Range";
  document.getElementById("sdm-body").innerHTML = `
    <label class="sdm-label">Select Wall</label>
    <select class="sdm-select" id="sdm-dr-wall">
      <option value="ALL">All Walls</option>
      ${["A","B","C","D"].map(w=>`<option value="${w}">Wall ${w}</option>`).join("")}
    </select>
    <label class="sdm-label">From Date</label>
    <input type="date" class="sdm-input" id="sdm-dr-from" value="2020-01-01">
    <label class="sdm-label">To Date</label>
    <input type="date" class="sdm-input" id="sdm-dr-to" value="${today}">
    ${renderDeleteModePicker("both")}
    <div class="sdm-preview" id="sdm-preview">All burners with a cleaning date within this range will be removed.</div>`;
  // Live count preview
  function updateDRPreview(){
    var from = document.getElementById("sdm-dr-from").value;
    var to   = document.getElementById("sdm-dr-to").value;
    var wallSel = document.getElementById("sdm-dr-wall").value;
    var mode = getSelectedDeleteMode();
    var walls = wallSel === "ALL" ? ["A","B","C","D"] : [wallSel];
    var log = loadCleaningLog();
    var hist = loadCleaningHistory();
    var count=0;
    walls.forEach(function(w){
      if((mode==="current" || mode==="both") && log[w]){
        Object.values(log[w]).forEach(function(d){ if(d && d>=from && d<=to) count++; });
      }
      if((mode==="history" || mode==="both") && hist[w]){
        Object.keys(hist[w]).forEach(function(k){
          if(Array.isArray(hist[w][k])){
            count += hist[w][k].filter(function(d){ return d>=from && d<=to; }).length;
          }
        });
      }
    });
    document.getElementById("sdm-preview").innerHTML = "<b>"+count+"</b> cleaning " + getDeleteModeText(mode) + " record(s) will be removed.";
  }
  setTimeout(function(){
    document.getElementById("sdm-dr-from").addEventListener("change",updateDRPreview);
    document.getElementById("sdm-dr-to").addEventListener("change",updateDRPreview);
    document.getElementById("sdm-dr-wall").addEventListener("change",updateDRPreview);
    document.querySelectorAll('input[name="sdm-delete-mode"]').forEach(function(el){ el.addEventListener("change",updateDRPreview); });
    updateDRPreview();
  },50);
  document.getElementById("sdm-confirm").onclick = function(){
    var from = document.getElementById("sdm-dr-from").value;
    var to   = document.getElementById("sdm-dr-to").value;
    if(!from||!to||from>to){ showToast("⚠ Invalid date range"); return; }
    var mode = getSelectedDeleteMode();
    var wallSel = document.getElementById("sdm-dr-wall").value;
    var walls = wallSel === "ALL" ? ["A","B","C","D"] : [wallSel];
    var log = loadCleaningLog(); var hist = loadCleaningHistory(); var count=0;
    walls.forEach(w=>{
      if((mode==="current" || mode==="both") && log[w]){
        Object.keys(log[w]).forEach(k=>{ if(log[w][k]>=from && log[w][k]<=to){ delete log[w][k]; count++; } });
        if(cleaningPending[w]){
          Object.keys(cleaningPending[w]).forEach(function(k){
            var pv = cleaningPending[w][k];
            if(pv && pv>=from && pv<=to) delete cleaningPending[w][k];
          });
        }
      }
      if((mode==="history" || mode==="both") && hist[w]){
        Object.keys(hist[w]).forEach(k=>{
          if(Array.isArray(hist[w][k])){
            var before = hist[w][k].length;
            hist[w][k] = hist[w][k].filter(d => !(d>=from && d<=to));
            count += before - hist[w][k].length;
            if(!hist[w][k].length) delete hist[w][k];
          }
        });
      }
    });
    if(!count){ showToast("⚠ No dates found in that range"); return; }
    if(!confirm("Remove "+count+" " + getDeleteModeText(mode) + " record(s) in range "+from+" to "+to+"?")) return;
    saveCleaningLog(log);
    saveCleaningHistory(hist);
    buildCleaningTable();
    refreshAlarmPanel();
    closeSmartDeleteModal();
    showToast("🗑 Removed " + count + " " + getDeleteModeText(mode) + " record(s)");
  };
  openSmartDeleteModal();
}

/* ── Clear Older Than ── */
function openClearOlderThan(){
  closeCleaningClearMenu();
  document.getElementById("sdm-title").textContent = "🕐 Clear Older Than…";
  document.getElementById("sdm-body").innerHTML = `
    <label class="sdm-label">Delete cleaning dates older than</label>
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;">
      <input type="number" class="sdm-input" id="sdm-age-val" value="90" min="1" max="3650" style="margin-bottom:0;width:100px;">
      <select class="sdm-select" id="sdm-age-unit" style="margin-bottom:0;">
        <option value="days">Days</option>
        <option value="months">Months</option>
        <option value="years">Years</option>
      </select>
    </div>
    <label class="sdm-label">Select Wall</label>
    <select class="sdm-select" id="sdm-age-wall">
      <option value="ALL">All Walls</option>
      ${["A","B","C","D"].map(w=>`<option value="${w}">Wall ${w}</option>`).join("")}
    </select>
    ${renderDeleteModePicker("both")}
    <div class="sdm-preview" id="sdm-preview">Calculating…</div>`;
  function getCutoff(){
    var val  = parseInt(document.getElementById("sdm-age-val").value)||90;
    var unit = document.getElementById("sdm-age-unit").value;
    var d = new Date();
    if(unit==="days")   d.setDate(d.getDate()-val);
    if(unit==="months") d.setMonth(d.getMonth()-val);
    if(unit==="years")  d.setFullYear(d.getFullYear()-val);
    return d.toISOString().slice(0,10);
  }
  function updateAgePreview(){
    var cutoff = getCutoff();
    var wallSel = document.getElementById("sdm-age-wall").value;
    var mode = getSelectedDeleteMode();
    var walls = wallSel === "ALL" ? ["A","B","C","D"] : [wallSel];
    var log = loadCleaningLog();
    var hist = loadCleaningHistory();
    var count=0;
    walls.forEach(function(w){
      if((mode==="current" || mode==="both") && log[w]){
        Object.values(log[w]).forEach(function(d){ if(d && d<cutoff) count++; });
      }
      if((mode==="history" || mode==="both") && hist[w]){
        Object.keys(hist[w]).forEach(function(k){
          if(Array.isArray(hist[w][k])){
            count += hist[w][k].filter(function(d){ return d && d<cutoff; }).length;
          }
        });
      }
    });
    document.getElementById("sdm-preview").innerHTML = "<b>"+count+"</b> " + getDeleteModeText(mode) + " record(s) older than <b>"+cutoff+"</b> will be removed.";
  }
  setTimeout(function(){
    document.getElementById("sdm-age-val").addEventListener("input",updateAgePreview);
    document.getElementById("sdm-age-unit").addEventListener("change",updateAgePreview);
    document.getElementById("sdm-age-wall").addEventListener("change",updateAgePreview);
    document.querySelectorAll('input[name="sdm-delete-mode"]').forEach(function(el){ el.addEventListener("change",updateAgePreview); });
    updateAgePreview();
  },50);
  document.getElementById("sdm-confirm").onclick = function(){
    var cutoff = getCutoff();
    var mode = getSelectedDeleteMode();
    var wallSel = document.getElementById("sdm-age-wall").value;
    var walls = wallSel === "ALL" ? ["A","B","C","D"] : [wallSel];
    var log = loadCleaningLog(); var hist = loadCleaningHistory(); var count=0;
    walls.forEach(w=>{
      if((mode==="current" || mode==="both") && log[w]){
        Object.keys(log[w]).forEach(k=>{ if(log[w][k] && log[w][k]<cutoff){ delete log[w][k]; count++; } });
        if(cleaningPending[w]){
          Object.keys(cleaningPending[w]).forEach(function(k){
            var pv = cleaningPending[w][k];
            if(pv && pv<cutoff) delete cleaningPending[w][k];
          });
        }
      }
      if((mode==="history" || mode==="both") && hist[w]){
        Object.keys(hist[w]).forEach(k=>{
          if(Array.isArray(hist[w][k])){
            var before = hist[w][k].length;
            hist[w][k] = hist[w][k].filter(d => !(d && d<cutoff));
            count += before - hist[w][k].length;
            if(!hist[w][k].length) delete hist[w][k];
          }
        });
      }
    });
    if(!count){ showToast("⚠ No dates older than " + cutoff + " found"); return; }
    if(!confirm("Remove "+count+" " + getDeleteModeText(mode) + " record(s) older than "+cutoff+"?")) return;
    saveCleaningLog(log);
    saveCleaningHistory(hist);
    buildCleaningTable();
    refreshAlarmPanel();
    closeSmartDeleteModal();
    showToast("🗑 Removed " + count + " old " + getDeleteModeText(mode) + " record(s)");
  };
  openSmartDeleteModal();
}

function openSmartDeleteModal(){
  document.getElementById("smartDeleteModal").classList.add("open");
}
function closeSmartDeleteModal(){
  document.getElementById("smartDeleteModal").classList.remove("open");
}

function exportCleaningLog(){
  const log  = loadCleaningLog();
  const wb   = XLSX.utils.book_new();
  WALL_NAMES.forEach(w => {
    const rows = [["Row \\ Burner", ...Array.from({length:BURNERS},(_,i)=>"B"+(i+1))]];
    for(let r = 1; r <= ROWS; r++){
      const row = ["R"+r];
      for(let b = 1; b <= BURNERS; b++){
        const key = "R"+r+"B"+b;
        row.push((log[w] && log[w][key]) ? log[w][key] : "—");
      }
      rows.push(row);
    }
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!cols"] = rows[0].map((_,i) => ({wch: i===0 ? 12 : 14}));
    XLSX.utils.book_append_sheet(wb, ws, "Wall "+w);
  });
  XLSX.writeFile(wb, "Burner_Cleaning_Log.xlsx");
}

/* ==================================================
   ACKNOWLEDGE
================================================== */
function acknowledgeAlarm(){
  silencedAlarmReasonKey = currentAlarmReasonKey || silencedAlarmReasonKey;
  if(masterAlarmActive) stopAlarm();
  masterAlarmActive=false;
  syncMasterAlarmBanner();
}

/* =================
   INIT
================================================== */
function init(){
  loadData();
  loadBurnerOpeningData();
  reconcileBurnerStateOpeningStores(true);
  burnerUiReady = true;
  if(isMobileLandingViewport()){
    if(Array.isArray(tempDataEntries) && tempDataEntries.length && typeof ensureTempEntriesHaveSnapshots === "function"){
      ensureTempEntriesHaveSnapshots();
    }
    if(typeof rebuildWallAlarms === "function") rebuildWallAlarms();
    if(typeof rebuildFreqAlarms === "function") rebuildFreqAlarms();
    if(typeof syncMasterAlarmBanner === "function") syncMasterAlarmBanner();
    if(typeof updateAlarmTabBadge === "function") updateAlarmTabBadge();
    return;
  }
  applyMobileHorizontalScrollFixes();
  updateNotificationToggleUI();
  subscribeCrossDeviceNotifications();
  startRealtimeNotifyEnsureLoop();
  if(notificationsEnabled){
  }
  startServerSaveWatcher();
  if(getDefaultLiveTab() !== "cuboidstack"){
    ensureBurnerAnalysisBuilt(false);
    ensureCleaningTableBuilt(false);
    ensureTipTableBuilt(false);
  }
  /* Build the shared snapshot on load and prime the default twin view. */
  setTimeout(function(){
    if(typeof invalidateCuboidRefreshCaches === "function") invalidateCuboidRefreshCaches();
    if(typeof isHeatMapTabEnabled === "function" && isHeatMapTabEnabled() && typeof requestHeatMapRender === "function") requestHeatMapRender(0);
    if(typeof ensureCuboidViewerLoaded === "function" && !isMobileLandingViewport()) ensureCuboidViewerLoaded();
  }, 0);
  if(isMobileLandingViewport()){
    applyDesktopPrimaryInterfaceMode(true);
  }else{
    setTimeout(function(){ applyDesktopPrimaryInterfaceMode(true); }, 40);
  }
}

/* auto-init for logged sessions is handled later, after sync stack initialization */


/* ==================================================
   THEME TOGGLE
================================================== */
function toggleTheme(isDark){
  if(isDark){
    document.body.classList.remove('light-theme');
    localStorage.setItem('scada-theme','dark');
  } else {
    document.body.classList.add('light-theme');
    localStorage.setItem('scada-theme','light');
  }
  if(typeof applyLightThemeCuboidFaceBlack === "function"){
    setTimeout(applyLightThemeCuboidFaceBlack, 0);
    setTimeout(applyLightThemeCuboidFaceBlack, 180);
  }
  if(typeof initMobileCuboidToggle === "function"){
    setTimeout(initMobileCuboidToggle, 0);
  }
  refreshThemeSensitivePanels();
}
// Init theme from saved preference (script is at bottom so DOM is ready)
(function initTheme(){
  var saved = localStorage.getItem('scada-theme');
  var chk = document.getElementById('themeToggleChk');
  if(saved === 'light'){
    document.body.classList.add('light-theme');
    if(chk) chk.checked = false;
  } else {
    document.body.classList.remove('light-theme');
    if(chk) chk.checked = true;
  }
  if(typeof applyLightThemeCuboidFaceBlack === "function"){
    setTimeout(applyLightThemeCuboidFaceBlack, 0);
    setTimeout(applyLightThemeCuboidFaceBlack, 180);
  }
  if(typeof initMobileCuboidToggle === "function"){
    setTimeout(initMobileCuboidToggle, 0);
  }
  refreshThemeSensitivePanels();
})();

/* ==================================================
   TAB SWITCHING
================================================== */
var _tabsRowAutoHide = { lastY:0, ticking:false };

function setTabsRowHidden(hidden){
  var bar = document.querySelector(".bottom-tab-bar");
  if(bar) bar.classList.toggle("is-scroll-hidden", !!hidden);
  if(hidden) closeHeaderAlarmDropdown();
}

function updateTabsRowAutoHide(){
  var y = window.pageYOffset || document.documentElement.scrollTop || 0;
  if(y < 28){
    setTabsRowHidden(false);
    _tabsRowAutoHide.lastY = y;
    return;
  }
  var delta = y - _tabsRowAutoHide.lastY;
  if(Math.abs(delta) < 10) return;
  if(delta > 0 && y > 120){
    setTabsRowHidden(true);
  }else if(delta < 0){
    setTabsRowHidden(false);
  }
  _tabsRowAutoHide.lastY = y;
}

function initTabsRowAutoHide(){
  _tabsRowAutoHide.lastY = window.pageYOffset || document.documentElement.scrollTop || 0;
  window.addEventListener("scroll", function(){
    if(_tabsRowAutoHide.ticking) return;
    _tabsRowAutoHide.ticking = true;
    window.requestAnimationFrame(function(){
      updateTabsRowAutoHide();
      _tabsRowAutoHide.ticking = false;
    });
  }, { passive:true });
}

function syncHeatMapHeaderTools(tab){
  document.body.classList.toggle('heatmap-header-active', tab === 'heatmap');
}

function isCuboidDashboardTabName(tab){
  var key = String(tab || "").toLowerCase();
  return key === "cuboidstack";
}

function getActiveCuboidDashboardPanel(){
  var active = document.querySelector(".tab-panel.tab-active");
  return !!(active && active.hasAttribute("data-cuboid-dashboard")) ? active : null;
}

function syncGlobalRefreshButtonDock(tab){
  var btn = document.getElementById("refreshDataBtn");
  if(!btn) return;
  var key = String(tab || "").toLowerCase();
  var metaRight = document.getElementById("appMetaRight");
  var headerAlarmWrap = document.getElementById("headerAlarmWrap");
  if(metaRight){
    if(headerAlarmWrap && headerAlarmWrap.parentNode === metaRight){
      if(btn.parentNode !== metaRight || btn.nextSibling !== headerAlarmWrap){
        metaRight.insertBefore(btn, headerAlarmWrap);
      }
    }else if(btn.parentNode !== metaRight){
      metaRight.appendChild(btn);
    }
  }
  btn.classList.remove("td-plant-refresh-docked");
  btn.setAttribute("title", key === "tempdata"
    ? "Refresh central data and fetch the latest mapped plant tags into the TST cells"
    : "Refresh latest dashboard data");
}

function updateGlobalRefreshButtonLabel(tab){
  var btn = document.getElementById("refreshDataBtn");
  if(!btn) return;
  var key = String(tab || "").toLowerCase();
  syncGlobalRefreshButtonDock(key);
  var label =
    key === "tempdata" ? "↻ Refresh Data" :
    key === "alarms" ? "↻ Refresh Alarms" :
    key === "jobsreformer" ? "↻ Refresh Data" :
    key === "reformerdash" ? "↻ Refresh Data" :
    key === "cuboidstack" ? "↻ Refresh Data" :
    "🔄 Refresh Data";
  btn.setAttribute("data-refresh-default-label", label);
  if(btn.getAttribute("data-refresh-busy") === "1") return;
  btn.textContent = label;
}

function initMobileMetaLogo(){
  var mobileLogo = document.getElementById("mobileMetaLogo");
  if(!mobileLogo) return;
  if(mobileLogo.getAttribute("src")) return;
  var desktopLogo = document.querySelector(".app-banner-left .app-banner-logo");
  var src = desktopLogo ? desktopLogo.getAttribute("src") : "";
  if(src) mobileLogo.setAttribute("src", src);
}

function getCuboidFrames(scope){
  var root = scope && scope.querySelectorAll ? scope : document;
  return Array.prototype.slice.call(root.querySelectorAll("[data-cuboid-dashboard] .cuboid-tab-frame"));
}

function getCuboidFrameByChamber(chamber){
  return String(chamber || "").toLowerCase() === "cd"
    ? document.getElementById("cuboid-stack-frame-bottom")
    : document.getElementById("cuboid-stack-frame-top");
}

function getCuboidShells(scope){
  var root = scope && scope.querySelectorAll ? scope : document;
  return Array.prototype.slice.call(root.querySelectorAll("[data-cuboid-dashboard] .cuboid-tab-shell"));
}

function getCuboidLegendPanels(){
  return Array.prototype.slice.call(document.querySelectorAll("[data-cuboid-dashboard] .cuboid-legend-panel"));
}

function getCuboidLegendPanelByChamber(chamber){
  return document.querySelector('[data-cuboid-dashboard] .cuboid-legend-panel[data-cuboid-legend="' + String(chamber || "").toLowerCase() + '"]');
}

function getCuboidLegendPanelsByChamber(chamber){
  return Array.prototype.slice.call(document.querySelectorAll('[data-cuboid-dashboard] .cuboid-legend-panel[data-cuboid-legend="' + String(chamber || "").toLowerCase() + '"]'));
}

function getCuboidFollowupStack(){
  var activePanel = getActiveCuboidDashboardPanel();
  if(activePanel){
    var activeStack = activePanel.querySelector(".cuboid-followup-stack");
    if(activeStack) return activeStack;
  }
  return document.querySelector("[data-cuboid-dashboard] .cuboid-followup-stack");
}

function isCuboidTabActive(){
  if(isMobileLandingViewport()) return false;
  return !!getActiveCuboidDashboardPanel();
}

function cuboidSafeStringify(value){
  try{
    return JSON.stringify(value == null ? null : value);
  }catch(e){
    return "";
  }
}

function cuboidReadLocalStorageString(key){
  try{
    return String(localStorage.getItem(key) || "");
  }catch(e){
    return "";
  }
}

window._cuboidRenderSnapshot = null;
window._cuboidLastStableSnapshot = null;
var _cuboidRenderSnapshotDigest = "";
var _cuboidLegendDigest = "";
var _cuboidExtendedDigests = {
  analysis:"",
  cleaning:"",
  temp:"",
  adjustment:""
};
var _cuboidFrameVisibilityObserver = null;
var _cuboidFrameInView = new WeakMap();
var _cuboidFrameDataDigest = "";
var _cuboidFrameDataTimer = null;
var _cuboidFrameReady = new WeakMap();
var _cuboidFollowupObserver = null;
var _cuboidFollowupInView = false;
var _cuboidExtendedRefreshPending = false;
var _burnerAnalysisPrimed = false;
var _cleaningTablePrimed = false;
var _tipTablePrimed = false;

function getCuboidShellForFrame(frame){
  return frame && frame.closest ? frame.closest(".cuboid-tab-shell") : null;
}

function cuboidSetFrameReady(frame, ready){
  if(!frame) return;
  var next = !!ready;
  _cuboidFrameReady.set(frame, next);
  var shell = getCuboidShellForFrame(frame);
  if(shell) shell.classList.toggle("cuboid-shell-frame-ready", next);
}

function applyCuboidFrameHintVisibilityFix(frame){
  try{
    if(!frame || !frame.contentDocument) return;
    var doc = frame.contentDocument;
    var hint = doc.getElementById("hint");
    if(!hint) return;
    var styleId = "cuboid-host-hint-visibility-fix";
    var styleEl = doc.getElementById(styleId);
    if(!styleEl){
      styleEl = doc.createElement("style");
      styleEl.id = styleId;
      styleEl.textContent =
        "#hint{"
          + "z-index:12 !important;"
          + "bottom:12px !important;"
          + "padding:7px 12px !important;"
          + "border-radius:999px !important;"
          + "background:linear-gradient(180deg,rgba(6,12,20,0.84),rgba(10,17,28,0.72)) !important;"
          + "border:1px solid rgba(126,200,240,0.22) !important;"
          + "box-shadow:0 10px 26px rgba(0,0,0,0.34),inset 0 1px 0 rgba(255,255,255,0.05) !important;"
          + "color:rgba(237,245,255,0.84) !important;"
          + "font-size:10px !important;"
          + "font-weight:700 !important;"
          + "letter-spacing:1.8px !important;"
          + "text-shadow:0 1px 10px rgba(0,0,0,0.45) !important;"
          + "backdrop-filter:blur(10px) saturate(120%) !important;"
          + "-webkit-backdrop-filter:blur(10px) saturate(120%) !important;"
        + "}"
        + "@media (max-width:900px){"
          + "#hint{"
            + "bottom:10px !important;"
            + "font-size:8px !important;"
            + "letter-spacing:1.3px !important;"
            + "padding:6px 10px !important;"
            + "max-width:calc(100% - 18px) !important;"
            + "white-space:normal !important;"
            + "text-align:center !important;"
          + "}"
        + "}";
      (doc.head || doc.documentElement).appendChild(styleEl);
    }
  }catch(e){}
}

function cuboidIsFrameReady(frame){
  return !!(frame && _cuboidFrameReady.get(frame));
}

function cuboidFrameNeedsLoad(frame){
  if(!frame) return false;
  var current = String(frame.getAttribute("src") || "").trim();
  return !current || current === "about:blank";
}

function cuboidIsFrameInActiveDashboard(frame){
  var activePanel = getActiveCuboidDashboardPanel();
  return !!(activePanel && frame && activePanel.contains(frame));
}

function cuboidGetFrameLoadMode(frame){
  return String(frame && frame.getAttribute("data-cuboid-load") || "eager").toLowerCase();
}

function cuboidShouldLoadFrame(frame){
  if(!frame) return false;
  if(cuboidGetFrameLoadMode(frame) === "eager") return true;
  if(frame.closest && frame.closest(".cuboid-tab-shell.cuboid-shell-expanded")) return true;
  if(!isCuboidTabActive()) return false;
  if(cuboidIsFrameInActiveDashboard(frame)) return true;
  var meta = cuboidGetFrameViewMeta(frame);
  return !!(meta.inView || Number(meta.ratio || 0) > 0.02);
}

function cuboidMaybeRunPendingExtendedRefresh(){
  if(!_cuboidExtendedRefreshPending || !_cuboidFollowupInView || !isCuboidTabActive()) return;
  _cuboidExtendedRefreshPending = false;
  scheduleCuboidExtendedRefresh(0, false);
}

function ensureBurnerAnalysisBuilt(force){
  if(typeof generateAnalysis !== "function") return false;
  if(!force && _burnerAnalysisPrimed) return false;
  generateAnalysis();
  _burnerAnalysisPrimed = true;
  return true;
}

function ensureCleaningTableBuilt(force){
  if(typeof buildCleaningTable !== "function") return false;
  if(!force && _cleaningTablePrimed) return false;
  buildCleaningTable();
  _cleaningTablePrimed = true;
  return true;
}

function ensureTipTableBuilt(force){
  if(typeof initTipTable !== "function") return false;
  if(!force && _tipTablePrimed) return false;
  initTipTable();
  _tipTablePrimed = true;
  return true;
}

function cuboidBuildPeepRow(entry, key){
  var vals = entry && entry.peepHoles ? entry.peepHoles[key] : null;
  var out = [];
  for(var i=0; i<15; i++){
    var n = Number(vals && vals[i]);
    out.push(isFinite(n) ? n : "");
  }
  return out;
}

function cuboidPickLatestTempEntry(){
  var list = Array.isArray(tempDataEntries) && tempDataEntries.length
    ? tempDataEntries.slice()
    : getAllTempEntries();
  if(!list.length) return null;
  list.sort(function(a, b){
    var ta = Date.parse(String(a && (a.dt || a.date || a.createdAt || a.created_at) || ""));
    var tb = Date.parse(String(b && (b.dt || b.date || b.createdAt || b.created_at) || ""));
    ta = isFinite(ta) ? ta : 0;
    tb = isFinite(tb) ? tb : 0;
    return tb - ta;
  });
  return list[0] || null;
}

function cuboidBuildCurrentBurnerHmData(){
  return cuboidLegendSanitizeHmData(
    (typeof captureCurrentBurnerSnapshot === "function")
      ? captureCurrentBurnerSnapshot()
      : cuboidLegendDefaultHmData()
  );
}

function cuboidBuildRenderSnapshot(){
  var resolved = cuboidResolveConfiguredTempEntry();
  var entry = resolved.entry || null;
  var filterShift = resolved.selectedShift || "All";
  var filterDate = resolved.selectedDate || "";
  var filterActive = !!resolved.filterActive;
  var entryShift = entry && (entry.selectedShift || entry.shift) ? (entry.selectedShift || entry.shift) : filterShift;
  var liveHmData = cuboidBuildCurrentBurnerHmData();
  var savedHmData = entry ? getEntryBurnerSnapshot(entry) : null;
  var useSavedBurnerData = !!(filterActive && entry && savedHmData);
  var hmData = useSavedBurnerData ? cuboidLegendSanitizeHmData(savedHmData) : liveHmData;
  var liveOpeningData = captureCurrentBurnerOpeningSnapshot(liveHmData);
  var savedOpeningData = useSavedBurnerData ? getEntryBurnerOpeningSnapshot(entry, hmData) : null;
  var openingData = useSavedBurnerData
    ? (savedOpeningData || buildDefaultBurnerOpeningData(hmData))
    : liveOpeningData;
  var fallbackEntryLabel = filterActive ? "No Saved Snapshot" : "No Saved TST";
  return {
    hmData: hmData,
    openingData: openingData,
    abBot: cuboidBuildPeepRow(entry, "ab-bot"),
    abTop: cuboidBuildPeepRow(entry, "ab-top"),
    cdBot: cuboidBuildPeepRow(entry, "cd-bot"),
    cdTop: cuboidBuildPeepRow(entry, "cd-top"),
    entryDt: entry && entry.dt ? entry.dt : fallbackEntryLabel,
    selectedShift: entryShift || "All",
    entryShift: entryShift || "All",
    filterShift: filterShift,
    filterDate: filterDate,
    filterActive: filterActive,
    entryFound: !!entry,
    burnerSource: useSavedBurnerData ? "saved" : "live",
    openingSource: useSavedBurnerData ? (savedOpeningData ? "saved" : "derived") : "live",
    cleaningSource: "live"
  };
}

function cuboidBuildHeldSnapshot(baseSnapshot, requestedShift, requestedDate){
  var base = (baseSnapshot && typeof baseSnapshot === "object") ? baseSnapshot : {};
  var hmData = cuboidLegendSanitizeHmData(base.hmData || cuboidLegendDefaultHmData());
  return {
    hmData: hmData,
    openingData: sanitizeBurnerOpeningShape(base.openingData || null, hmData),
    abBot: Array.isArray(base.abBot) ? base.abBot.slice() : [],
    abTop: Array.isArray(base.abTop) ? base.abTop.slice() : [],
    cdBot: Array.isArray(base.cdBot) ? base.cdBot.slice() : [],
    cdTop: Array.isArray(base.cdTop) ? base.cdTop.slice() : [],
    entryDt: base.entryDt || "Latest",
    selectedShift: base.selectedShift || "All",
    entryShift: base.entryShift || base.selectedShift || "All",
    filterShift: requestedShift || "All",
    filterDate: String(requestedDate || "").trim(),
    filterActive: !!String(requestedDate || "").trim(),
    entryFound: !!base.entryFound,
    burnerSource: base.burnerSource || "live",
    openingSource: base.openingSource || "live",
    cleaningSource: base.cleaningSource || "live",
    heldSelection: true,
    heldShift: requestedShift || "All",
    heldDate: String(requestedDate || "").trim()
  };
}

function refreshCuboidRenderSnapshot(force){
  var snapshot = cuboidBuildRenderSnapshot();
  if(snapshot && snapshot.filterActive && !snapshot.entryFound){
    var heldBase = window._cuboidRenderSnapshot || window._cuboidLastStableSnapshot || null;
    if(heldBase){
      snapshot = cuboidBuildHeldSnapshot(heldBase, snapshot.filterShift, snapshot.filterDate);
    }
  }
  var digest = hashStringFNV1a(cuboidSafeStringify(snapshot));
  if(!force && window._cuboidRenderSnapshot && digest === _cuboidRenderSnapshotDigest){
    if(typeof renderTwinCuboidFilterUi === "function") renderTwinCuboidFilterUi(window._cuboidRenderSnapshot);
    return window._cuboidRenderSnapshot;
  }
  window._cuboidRenderSnapshot = snapshot;
  if(snapshot && !snapshot.heldSelection){
    window._cuboidLastStableSnapshot = snapshot;
  }
  _cuboidRenderSnapshotDigest = digest;
  if(typeof renderTwinCuboidFilterUi === "function") renderTwinCuboidFilterUi(snapshot);
  return snapshot;
}

function getCuboidRenderSnapshot(force){
  if(force || !window._cuboidRenderSnapshot) return refreshCuboidRenderSnapshot(!!force);
  return window._cuboidRenderSnapshot;
}

function invalidateCuboidRefreshCaches(){
  window._cuboidRenderSnapshot = null;
  _cuboidRenderSnapshotDigest = "";
  _cuboidLegendDigest = "";
  _cuboidExtendedDigests = {
    analysis:"",
    cleaning:"",
    temp:"",
    adjustment:""
  };
  _cuboidFrameDataDigest = "";
  if(typeof WeakMap === "function") __cuboidProfileWeakCache = new WeakMap();
}

function cuboidGetFrameViewMeta(frame){
  var meta = frame ? _cuboidFrameInView.get(frame) : null;
  return (meta && typeof meta === "object")
    ? meta
    : { inView:true, ratio:1 };
}

function cuboidGetFocusedFrame(){
  var activePanel = getActiveCuboidDashboardPanel();
  var expanded = activePanel
    ? activePanel.querySelector(".cuboid-tab-shell.cuboid-shell-expanded .cuboid-tab-frame")
    : document.querySelector("[data-cuboid-dashboard] .cuboid-tab-shell.cuboid-shell-expanded .cuboid-tab-frame");
  if(expanded) return expanded;
  var frames = (activePanel ? getCuboidFrames(activePanel) : getCuboidFrames()).filter(function(frame){
    return cuboidIsFrameReady(frame) || cuboidGetFrameLoadMode(frame) === "eager";
  });
  if(!frames.length) frames = activePanel ? getCuboidFrames(activePanel) : getCuboidFrames();
  var best = null;
  var bestRatio = -1;
  frames.forEach(function(frame){
    var meta = cuboidGetFrameViewMeta(frame);
    var ratio = meta.inView ? Number(meta.ratio || 0) : 0;
    if(ratio > bestRatio){
      best = frame;
      bestRatio = ratio;
    }
  });
  return best || frames[0] || null;
}

function notifyAllCuboidHostStates(){
  getCuboidFrames().forEach(function(frame){
    notifyCuboidHostState(frame);
  });
}

function cuboidComputeLegendDigest(){
  var snap = refreshCuboidRenderSnapshot(false) || null;
  var cleanSource = "";
  try{
    cleanSource = cuboidSafeStringify(
      (typeof getMergedCleaningLog === "function")
        ? getMergedCleaningLog()
        : ((typeof loadCleaningLog === "function") ? (loadCleaningLog() || {}) : {})
    );
  }catch(e){
    cleanSource = cuboidReadLocalStorageString(CLEANING_KEY);
  }
  return hashStringFNV1a([
    cuboidSafeStringify(snap && snap.hmData ? snap.hmData : (typeof data === "object" ? data : {})),
    cuboidSafeStringify(snap && snap.abTop ? snap.abTop : []),
    cuboidSafeStringify(snap && snap.abBot ? snap.abBot : []),
    cuboidSafeStringify(snap && snap.cdTop ? snap.cdTop : []),
    cuboidSafeStringify(snap && snap.cdBot ? snap.cdBot : []),
    String(snap && snap.entryDt ? snap.entryDt : ""),
    String(snap && snap.selectedShift ? snap.selectedShift : ""),
    cleanSource
  ].join("|"));
}

function cuboidBuildExtendedDigests(){
  var snap = refreshCuboidRenderSnapshot(false) || null;
  var burnerSource = cuboidSafeStringify(typeof data === "object" ? data : {});
  var tempSource = cuboidSafeStringify(Array.isArray(tempDataEntries) ? tempDataEntries : []);
  var cleanPendingSource = cuboidSafeStringify(typeof cleaningPending === "object" ? cleaningPending : {});
  var cleanLogRaw = cuboidReadLocalStorageString(CLEANING_KEY);
  var cleanHistRaw = cuboidReadLocalStorageString(CLEANING_HIST);
  var snapshotSource = hashStringFNV1a([
    burnerSource,
    tempSource,
    String(snap && snap.entryDt ? snap.entryDt : ""),
    String(snap && snap.selectedShift ? snap.selectedShift : ""),
    cuboidSafeStringify(snap && snap.abTop ? snap.abTop : []),
    cuboidSafeStringify(snap && snap.abBot ? snap.abBot : []),
    cuboidSafeStringify(snap && snap.cdTop ? snap.cdTop : []),
    cuboidSafeStringify(snap && snap.cdBot ? snap.cdBot : [])
  ].join("|"));
  return {
    analysis:hashStringFNV1a(burnerSource),
    cleaning:hashStringFNV1a([cleanLogRaw, cleanHistRaw, cleanPendingSource].join("|")),
    temp:hashStringFNV1a(tempSource),
    adjustment:hashStringFNV1a([snapshotSource, cleanLogRaw, cleanHistRaw].join("|"))
  };
}

function notifyCuboidHostState(frame){
  if(!frame || !frame.contentWindow || !cuboidIsFrameReady(frame)) return;
  var meta = cuboidGetFrameViewMeta(frame);
  var focusedFrame = cuboidGetFocusedFrame();
  var userMode = "operator";
  try{
    userMode = (document.body && document.body.getAttribute("data-user-mode") === "admin") ? "admin" : "operator";
  }catch(e){}
  try{
    frame.contentWindow.postMessage({
      type:"cuboid-host-state",
      active:isCuboidTabActive(),
      inView:!!meta.inView,
      focused:focusedFrame ? focusedFrame === frame : !!meta.inView,
      userMode:userMode
    }, "*");
  }catch(e){}
}

function initCuboidFrameVisibilityObserver(){
  if(_cuboidFrameVisibilityObserver || typeof IntersectionObserver !== "function") return;
  _cuboidFrameVisibilityObserver = new IntersectionObserver(function(entries){
    entries.forEach(function(entry){
      var frame = entry && entry.target;
      if(!frame) return;
      var ratio = (entry && entry.isIntersecting) ? Number(entry.intersectionRatio || 0) : 0;
      _cuboidFrameInView.set(frame, {
        inView:ratio > 0.18,
        ratio:ratio
      });
    });
    if(isCuboidTabActive()){
      ensureCuboidViewerLoaded(false);
    }
    notifyAllCuboidHostStates();
  }, {
    rootMargin:"260px 0px 340px 0px",
    threshold:[0, 0.02, 0.18, 0.35]
  });
  getCuboidFrames().forEach(function(frame){
    _cuboidFrameInView.set(frame, {
      inView:cuboidGetFrameLoadMode(frame) === "eager",
      ratio:cuboidGetFrameLoadMode(frame) === "eager" ? 1 : 0
    });
    cuboidSetFrameReady(frame, false);
    _cuboidFrameVisibilityObserver.observe(frame);
  });
}

function cuboidBuildLivePayload(){
  var snap = refreshCuboidRenderSnapshot(false) || null;
  var hmData = cuboidLegendSanitizeHmData(snap && snap.hmData ? snap.hmData : cuboidLegendDefaultHmData());
  var openingData = {};
  var cleaningLog = {};
  var payload = {
    hmData:hmData,
    openingData:{},
    cleaningLog:{},
    abBot:[],
    abTop:[],
    cdBot:[],
    cdTop:[],
    entryDt:"Latest",
    selectedShift:"All",
    entryShift:"All",
    filterShift:"All",
    filterDate:"",
    filterActive:false,
    entryFound:false,
    burnerSource:"live",
    openingSource:"live",
    cleaningSource:"live"
  };

  try{
    openingData = sanitizeBurnerOpeningShape(
      (snap && snap.openingData && typeof snap.openingData === "object")
        ? snap.openingData
        : ((burnerOpeningData && typeof burnerOpeningData === "object") ? burnerOpeningData : null),
      hmData
    );
  }catch(e){
    openingData = buildDefaultBurnerOpeningData(hmData);
  }
  payload.openingData = openingData;

  try{
    cleaningLog = (typeof getMergedCleaningLog === "function")
      ? (getMergedCleaningLog() || {})
      : ((typeof loadCleaningLog === "function") ? (loadCleaningLog() || {}) : {});
  }catch(e){
    cleaningLog = {};
  }
  payload.cleaningLog = cleaningLog;

  if(snap){
    payload.abBot = cuboidLegendGetPeepRow({ peepHoles:{ "ab-bot":snap.abBot || [] } }, "ab-bot");
    payload.abTop = cuboidLegendGetPeepRow({ peepHoles:{ "ab-top":snap.abTop || [] } }, "ab-top");
    payload.cdBot = cuboidLegendGetPeepRow({ peepHoles:{ "cd-bot":snap.cdBot || [] } }, "cd-bot");
    payload.cdTop = cuboidLegendGetPeepRow({ peepHoles:{ "cd-top":snap.cdTop || [] } }, "cd-top");
    payload.entryDt = snap.entryDt || payload.entryDt;
    payload.selectedShift = snap.selectedShift || payload.selectedShift;
    payload.entryShift = snap.entryShift || payload.entryShift;
    payload.filterShift = snap.filterShift || payload.filterShift;
    payload.filterDate = snap.filterDate || payload.filterDate;
    payload.filterActive = !!snap.filterActive;
    payload.entryFound = !!snap.entryFound;
    payload.burnerSource = snap.burnerSource || payload.burnerSource;
    payload.openingSource = snap.openingSource || payload.openingSource;
    payload.cleaningSource = snap.cleaningSource || payload.cleaningSource;
    return payload;
  }
  return payload;
}

function cuboidBuildLiveBridgeState(){
  var payload = cuboidBuildLivePayload();
  return {
    digest: hashStringFNV1a(cuboidSafeStringify(payload)),
    payload: payload
  };
}

window.cuboidHostGetLiveState = function(){
  return cuboidBuildLiveBridgeState();
};

function pushCuboidFrameData(force){
  var frames = getCuboidFrames();
  if(!frames.length) return false;
  if(!force && !isCuboidTabActive()) return false;
  var bridgeState = cuboidBuildLiveBridgeState();
  var payload = bridgeState.payload;
  var digest = bridgeState.digest;
  if(!force && digest && digest === _cuboidFrameDataDigest) return false;
  _cuboidFrameDataDigest = digest;
  frames.forEach(function(frame){
    if(!frame || !frame.contentWindow || !cuboidIsFrameReady(frame)) return;
    try{
      frame.contentWindow.postMessage({
        type:"cuboid-live-data",
        digest:digest,
        payload:payload
      }, "*");
    }catch(e){}
  });
  return true;
}

function scheduleCuboidFrameDataPush(delayMs, force){
  var wait = (typeof delayMs === "number" && delayMs >= 0) ? delayMs : 30;
  if(_cuboidFrameDataTimer) clearTimeout(_cuboidFrameDataTimer);
  _cuboidFrameDataTimer = setTimeout(function(){
    _cuboidFrameDataTimer = null;
    pushCuboidFrameData(!!force);
  }, wait);
}

function scheduleCuboidPanelRefresh(delayMs, force){
  var wait = (typeof delayMs === "number" && delayMs >= 0) ? delayMs : 20;
  setTimeout(function(){
    refreshCuboidLegendPanels(!!force);
    refreshCuboidExtendedPanels(!!force);
  }, wait);
}

function scheduleCuboidExtendedRefresh(delayMs, force){
  var wait = (typeof delayMs === "number" && delayMs >= 0) ? delayMs : 120;
  setTimeout(function(){
    var run = function(){
      refreshCuboidExtendedPanels(!!force);
    };
    if(!force && typeof window.requestIdleCallback === "function"){
      window.requestIdleCallback(run, { timeout:220 });
    }else{
      run();
    }
  }, wait);
}

function cuboidLegendNormalizeBurnerState(raw){
  var s = String(raw == null ? "" : raw).toUpperCase().trim();
  return (s === "O" || s === "N" || s === "B" || s === "C") ? s : "C";
}

function cuboidLegendDefaultHmData(){
  var defaultPatterns = [
    ["N","O","N","B","N","O","N","O","B","N","O","N","O","N","O"],
    ["O","N","O","N","O","B","O","N","O","N","B","O","N","O","N"],
    ["B","N","O","N","N","O","N","O","N","O","N","O","B","N","O"],
    ["N","O","B","O","N","O","N","B","O","N","O","N","O","O","N"],
    ["O","N","N","O","B","N","O","N","O","B","N","O","N","N","O"],
    ["N","B","O","N","O","N","O","N","B","O","N","O","N","O","N"]
  ];
  var walls = ["A","B","C","D"];
  var hmData = {};
  for(var wi=0; wi<walls.length; wi++){
    hmData[walls[wi]] = [];
    for(var ri=0; ri<6; ri++){
      hmData[walls[wi]].push(defaultPatterns[(ri + wi) % defaultPatterns.length].slice());
    }
  }
  return hmData;
}

function cuboidLegendSanitizeHmData(source){
  var walls = ["A","B","C","D"];
  var out = {};
  var src = source && typeof source === "object" ? source : {};
  for(var wi=0; wi<walls.length; wi++){
    var wall = walls[wi];
    var srcRows = Array.isArray(src[wall]) ? src[wall] : [];
    out[wall] = [];
    for(var ri=0; ri<6; ri++){
      var srcRow = Array.isArray(srcRows[ri]) ? srcRows[ri] : [];
      var row = [];
      for(var bi=0; bi<15; bi++) row.push(cuboidLegendNormalizeBurnerState(srcRow[bi]));
      out[wall].push(row);
    }
  }
  return out;
}

function cuboidLegendLoadHmData(){
  var snap = getCuboidRenderSnapshot(false);
  return cuboidLegendSanitizeHmData(snap && snap.hmData ? snap.hmData : cuboidLegendDefaultHmData());
}

function cuboidLegendLoadTempEntries(){
  if(Array.isArray(tempDataEntries) && tempDataEntries.length) return tempDataEntries.slice();
  try{
    var raw = localStorage.getItem("tempDataEntries");
    if(raw){
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  }catch(e){}
  return [];
}

function cuboidLegendPickLatestEntry(entries){
  var list = Array.isArray(entries) ? entries.slice() : [];
  if(!list.length) return null;
  list.sort(function(a, b){
    var ta = Date.parse(String(a && (a.dt || a.date || a.createdAt || a.created_at) || ""));
    var tb = Date.parse(String(b && (b.dt || b.date || b.createdAt || b.created_at) || ""));
    ta = isFinite(ta) ? ta : 0;
    tb = isFinite(tb) ? tb : 0;
    return tb - ta;
  });
  return list[0] || null;
}

function cuboidLegendGetPeepRow(entry, key){
  var vals = entry && entry.peepHoles ? entry.peepHoles[key] : null;
  var out = [];
  for(var i=0; i<15; i++){
    var n = Number(vals && vals[i]);
    out.push(isFinite(n) ? n : "");
  }
  return out;
}

function cuboidLegendBuildSnapshot(chamber){
  var zone = String(chamber || "").toLowerCase() === "cd" ? "cd" : "ab";
  var snap = getCuboidRenderSnapshot(false);
  var snapshot = {
    hmData: cuboidLegendLoadHmData(),
    top: [],
    bot: [],
    entryDt: "Latest",
    selectedShift: "All"
  };
  if(snap){
    snapshot.top = zone === "cd" ? (snap.cdTop || []) : (snap.abTop || []);
    snapshot.bot = zone === "cd" ? (snap.cdBot || []) : (snap.abBot || []);
    snapshot.entryDt = snap.entryDt || snapshot.entryDt;
    snapshot.selectedShift = snap.selectedShift || snapshot.selectedShift;
    return snapshot;
  }
  var entry = cuboidLegendPickLatestEntry(cuboidLegendLoadTempEntries());
  if(entry){
    snapshot.top = cuboidLegendGetPeepRow(entry, zone + "-top");
    snapshot.bot = cuboidLegendGetPeepRow(entry, zone + "-bot");
    snapshot.entryDt = entry.dt || snapshot.entryDt;
    snapshot.selectedShift = entry.selectedShift || entry.shift || snapshot.selectedShift;
  }
  return snapshot;
}

function cuboidLegendCountCleaning(log, walls){
  var cleaned = 0;
  for(var wi=0; wi<walls.length; wi++){
    var wallMap = log && log[walls[wi]] && typeof log[walls[wi]] === "object" ? log[walls[wi]] : {};
    for(var row=1; row<=6; row++){
      for(var burner=1; burner<=15; burner++){
        if(String(wallMap["R" + row + "B" + burner] || "").trim()) cleaned++;
      }
    }
  }
  return { cleaned: cleaned, uncleaned: Math.max(0, (walls.length * 90) - cleaned) };
}

function cuboidLegendSetText(panel, key, value){
  var el = panel ? panel.querySelector('[data-legend-value="' + key + '"]') : null;
  if(el) el.textContent = String(value);
}

function cuboidLegendRoundRectPath(ctx, x, y, w, h, r){
  var rad = Math.max(0, Math.min(Number(r) || 0, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function cuboidLegendGetBurnerPalette(state){
  return {
    O:{flame:"#22c55e", core:"#86efac", inner:"#ecfdf5", stem:"#15803d", glow:"rgba(34,197,94,0.52)"},
    N:{flame:"#f59e0b", core:"#fcd34d", inner:"#fef3c7", stem:"#b45309", glow:"rgba(245,158,11,0.54)"},
    B:{flame:"#3b82f6", core:"#93c5fd", inner:"#dbeafe", stem:"#1d4ed8", glow:"rgba(59,130,246,0.54)"},
    C:{flame:"#6b7280", core:"#d7dde6", inner:"#f8fafc", stem:"#4b5563", glow:"rgba(226,232,240,0.12)"}
  }[state] || {flame:"#6b7280", core:"#d7dde6", inner:"#f8fafc", stem:"#4b5563", glow:"rgba(226,232,240,0.12)"};
}

function cuboidLegendDrawTipFlameGlow(ctx, x, y, state, phase, scale, intensity){
  var s = normalizeBurnerStateSnapshotValue(state);
  if(s !== "O" && s !== "N" && s !== "B") return;
  var palette = cuboidLegendGetBurnerPalette(s);
  var glowIntensity = Math.max(0, Math.min(1, Number(intensity == null ? 1 : intensity)));
  if(glowIntensity <= 0.01) return;
  var waveA = 0.5 + (0.5 * Math.sin(phase * 1.8));
  var waveB = 0.5 + (0.5 * Math.sin((phase * 2.45) + 1.3));
  var waveC = 0.5 + (0.5 * Math.sin((phase * 2.05) + 2.5));
  var waveD = 0.5 + (0.5 * Math.sin((phase * 3.15) + 0.4));
  var scaleX = scale * 0.88;
  var scaleY = scale * 1.52;
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.globalAlpha = (0.18 + (waveA * 0.16)) * glowIntensity;
  ctx.fillStyle = palette.glow;
  ctx.beginPath();
  ctx.ellipse(x, y - (18 * scaleY), (13 * scaleX) + (waveB * 3.6), (16.5 * scaleY) + (waveA * 5.6), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = (0.14 + (waveC * 0.11)) * glowIntensity;
  ctx.beginPath();
  ctx.ellipse(x - (6 * scaleX), y - (16 * scaleY), (5.8 * scaleX) + (waveA * 1.5), (8.2 * scaleY) + (waveB * 2.1), -0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x + (6 * scaleX), y - (16 * scaleY), (5.8 * scaleX) + (waveB * 1.5), (8.2 * scaleY) + (waveA * 2.1), 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = (0.12 + (waveD * 0.1)) * glowIntensity;
  ctx.fillStyle = palette.inner;
  ctx.beginPath();
  ctx.ellipse(x, y - (22 * scaleY) - (waveA * 2.6), (2.7 * scaleX) + (waveC * 0.7), (4.9 * scaleY) + (waveB * 1.3), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function cuboidLegendDrawOpeningWindow(ctx, x, baseX, baseY, baseW, baseH, state, opening, iconScale, scaleX){
  var s = normalizeBurnerStateSnapshotValue(state);
  var palette = cuboidLegendGetBurnerPalette(s);
  var openingRatio = Math.max(0, Math.min(1, normalizeBurnerOpeningValue(opening, s) / 100));
  var bezelW = Math.min(baseW * 0.86, 19.4 * scaleX);
  var bezelH = Math.max(baseH * 0.78, 3.15 * iconScale);
  var bezelX = x - (bezelW / 2);
  var bezelY = baseY + ((baseH - bezelH) / 2);
  var bezelGrad = ctx.createLinearGradient(0, bezelY, 0, bezelY + bezelH);
  var innerPad = Math.max(0.78, 0.24 * iconScale);
  var innerX;
  var innerY;
  var innerW;
  var innerH;
  var cavityGrad;
  var fillW;
  var fillGrad;
  var ribCount;
  var si;
  var ribX;
  var capX;
  var glossGrad;
  bezelGrad.addColorStop(0, "rgba(34,41,49,0.98)");
  bezelGrad.addColorStop(0.4, "rgba(10,14,19,0.98)");
  bezelGrad.addColorStop(1, "rgba(58,66,76,0.94)");
  innerX = bezelX + innerPad;
  innerY = bezelY + innerPad;
  innerW = bezelW - (innerPad * 2);
  innerH = bezelH - (innerPad * 2);
  cavityGrad = ctx.createLinearGradient(0, innerY, 0, innerY + innerH);
  cavityGrad.addColorStop(0, "rgba(2,5,9,0.98)");
  cavityGrad.addColorStop(0.52, "rgba(10,15,20,0.98)");
  cavityGrad.addColorStop(1, "rgba(28,34,40,0.94)");
  fillW = Math.max(0, innerW * openingRatio);

  ctx.fillStyle = bezelGrad;
  cuboidLegendRoundRectPath(ctx, bezelX, bezelY, bezelW, bezelH, bezelH / 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(196,203,211,0.24)";
  ctx.lineWidth = Math.max(0.6, 0.28 * iconScale);
  ctx.stroke();

  ctx.fillStyle = cavityGrad;
  cuboidLegendRoundRectPath(ctx, innerX, innerY, innerW, innerH, Math.min(innerH / 2, 0.72 * iconScale));
  ctx.fill();

  if(fillW > 0.2 && s !== "C"){
    fillGrad = ctx.createLinearGradient(innerX, 0, innerX + Math.max(fillW, 0.8), 0);
    fillGrad.addColorStop(0, palette.flame);
    fillGrad.addColorStop(0.5, palette.core);
    fillGrad.addColorStop(1, palette.inner);
    ctx.save();
    ctx.shadowBlur = 4.6 * iconScale;
    ctx.shadowColor = palette.glow;
    ctx.fillStyle = fillGrad;
    cuboidLegendRoundRectPath(ctx, innerX, innerY, fillW, innerH, Math.min(innerH / 2, 0.72 * iconScale));
    ctx.fill();
    ctx.restore();
  }

  ribCount = 5;
  for(si = 1; si < ribCount; si++){
    ribX = innerX + ((innerW * si) / ribCount);
    ctx.strokeStyle = "rgba(230,236,244,0.16)";
    ctx.lineWidth = Math.max(0.45, 0.16 * iconScale);
    ctx.beginPath();
    ctx.moveTo(ribX, innerY + 0.28);
    ctx.lineTo(ribX, innerY + innerH - 0.28);
    ctx.stroke();
  }

  if(fillW > 0.2 && s !== "C"){
    capX = innerX + fillW;
    ctx.strokeStyle = "rgba(255,255,255,0.42)";
    ctx.lineWidth = Math.max(0.75, 0.24 * iconScale);
    ctx.beginPath();
    ctx.moveTo(capX, innerY + 0.22);
    ctx.lineTo(capX, innerY + innerH - 0.22);
    ctx.stroke();
  }

  if(s === "C"){
    ctx.strokeStyle = "rgba(245,158,11,0.72)";
    ctx.lineWidth = Math.max(0.9, 0.3 * iconScale);
    ctx.beginPath();
    ctx.moveTo(innerX + (0.9 * iconScale), innerY + innerH - (0.35 * iconScale));
    ctx.lineTo(innerX + innerW - (0.9 * iconScale), innerY + (0.35 * iconScale));
    ctx.stroke();
  }else{
    glossGrad = ctx.createLinearGradient(0, innerY, 0, innerY + (innerH * 0.55));
    glossGrad.addColorStop(0, "rgba(255,255,255,0.34)");
    glossGrad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glossGrad;
    cuboidLegendRoundRectPath(ctx, innerX + 0.18, innerY + 0.18, innerW - 0.36, innerH * 0.46, Math.min(innerH / 2, 0.64 * iconScale));
    ctx.fill();
  }
}

function cuboidLegendDrawBurnerGlyph(ctx, x, y, state, phase, scale, opening){
  var s = normalizeBurnerStateSnapshotValue(state);
  var palette = cuboidLegendGetBurnerPalette(s);
  var iconScale = Math.max(0.82, Number(scale) || 1.45);
  var scaleX = iconScale * 0.9;
  var scaleY = iconScale * 1.55;
  var openingValue = normalizeBurnerOpeningValue(opening, s);
  var openingRatio = openingValue / 100;
  var flameTier = s === "C" ? 0 : (openingValue >= 100 ? 4 : (openingValue >= 75 ? 3 : (openingValue >= 50 ? 2 : (openingValue >= 25 ? 1 : 0))));
  var flameHeightFactor = s !== "C" ? ([0,0.42,0.68,0.92,1.14][flameTier] || 0) : 1;
  var flameWidthFactor = s !== "C" ? ([0,0.26,0.56,0.84,1.04][flameTier] || 0) : 1;
  var glowIntensity = s !== "C" ? ([0,0.08,0.14,0.28,0.58][flameTier] || 0) : 0;
  var outerScale = flameTier >= 4 ? 1.04 : (flameTier === 3 ? 0.96 : (flameTier === 2 ? 0.84 : 0.74));
  var midScale = flameTier >= 4 ? 1 : (flameTier === 3 ? 0.94 : (flameTier === 2 ? 0.82 : 0));
  var innerScale = flameTier >= 4 ? 0.96 : (flameTier === 3 ? 0.82 : 0);
  var hotScale = flameTier >= 4 ? 0.62 : 0;
  var flicker = 0.94 + (Math.sin(phase * 1.95) * 0.11) + (Math.sin((phase * 2.8) + 0.9) * 0.07);
  var sidePulse = 0.94 + (Math.sin((phase * 2.35) + 0.4) * 0.12);
  var lift = (s === "C") ? 0 : ((1.8 + (Math.sin(phase * 1.75) * 1.15)) * scaleY * flameHeightFactor);
  var stemW = 6.6 * scaleX;
  var stemH = 8.6 * iconScale;
  var stemX = x - (stemW / 2);
  var stemY = y + (0.4 * iconScale);
  var baseW = 20.5 * scaleX;
  var baseH = 4.25 * iconScale;
  var baseX = x - (baseW / 2);
  var baseY = y + (4.7 * iconScale);
  var baseShadowY = baseY + (baseH * 0.96);
  var inletPortX = baseX + (1.22 * iconScale);
  var inletCenterY = baseY + (baseH * 0.57);
  var inletStubW = Math.max(4.9 * iconScale, baseH * 0.94);
  var inletStubH = Math.max(2.15 * iconScale, baseH * 0.54);
  var inletStubX = inletPortX - (inletStubW * 0.58);
  var inletStubY = inletCenterY - (inletStubH / 2);
  var inletCapR = Math.max(1.18 * iconScale, inletStubH * 0.56);
  var baseGrad = ctx.createLinearGradient(0, baseY, 0, baseY + baseH);
  var inletGrad = ctx.createLinearGradient(inletStubX, 0, inletStubX + inletStubW, 0);
  var collarW = Math.max(11 * scaleX, baseW * 0.58);
  var collarH = 2.35 * iconScale;
  var collarX = x - (collarW / 2);
  var collarY = baseY - (0.68 * iconScale);
  var collarGrad = ctx.createLinearGradient(0, collarY, 0, collarY + collarH);
  var closedCapW;
  var closedCapH;
  var closedCapX;
  var closedCapY;
  var closedCapGrad;
  var closedStemH;
  var closedStemY;

  baseGrad.addColorStop(0, "rgba(207,214,224,0.92)");
  baseGrad.addColorStop(0.26, "rgba(96,104,115,0.97)");
  baseGrad.addColorStop(0.62, "rgba(41,47,55,0.99)");
  baseGrad.addColorStop(1, "rgba(17,22,29,0.98)");
  inletGrad.addColorStop(0, "rgba(55,62,70,0.98)");
  inletGrad.addColorStop(0.26, "rgba(224,231,239,0.94)");
  inletGrad.addColorStop(0.58, "rgba(118,127,137,0.98)");
  inletGrad.addColorStop(1, "rgba(34,40,47,0.98)");
  collarGrad.addColorStop(0, "rgba(224,229,235,0.78)");
  collarGrad.addColorStop(0.45, "rgba(82,91,102,0.92)");
  collarGrad.addColorStop(1, "rgba(28,34,41,0.96)");

  ctx.fillStyle = "rgba(0,0,0,0.34)";
  ctx.beginPath();
  ctx.ellipse(x, baseShadowY, baseW * 0.62, baseH * 0.44, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = collarGrad;
  cuboidLegendRoundRectPath(ctx, collarX, collarY, collarW, collarH, collarH / 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(232,236,241,0.18)";
  ctx.lineWidth = Math.max(0.8, 0.45 * iconScale);
  ctx.stroke();

  ctx.fillStyle = baseGrad;
  cuboidLegendRoundRectPath(ctx, baseX, baseY, baseW, baseH, baseH * 0.46);
  ctx.fill();
  ctx.strokeStyle = "rgba(236,241,247,0.26)";
  ctx.lineWidth = Math.max(0.85, 0.42 * iconScale);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.28)";
  ctx.lineWidth = Math.max(0.7, 0.34 * iconScale);
  ctx.beginPath();
  ctx.moveTo(baseX + (baseH * 0.42), baseY + 0.9);
  ctx.lineTo(baseX + baseW - (baseH * 0.42), baseY + 0.9);
  ctx.stroke();

  ctx.fillStyle = "rgba(0,0,0,0.26)";
  ctx.beginPath();
  ctx.ellipse(inletPortX - (0.22 * iconScale), inletCenterY + (0.18 * iconScale), inletStubW * 0.58, inletStubH * 0.70, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = inletGrad;
  cuboidLegendRoundRectPath(ctx, inletStubX, inletStubY, inletStubW, inletStubH, inletStubH / 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(239,244,248,0.34)";
  ctx.lineWidth = Math.max(0.78, 0.34 * iconScale);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(inletPortX, inletCenterY, inletCapR, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(22,28,34,0.96)";
  ctx.fill();
  ctx.lineWidth = Math.max(0.92, 0.42 * iconScale);
  ctx.strokeStyle = "rgba(232,238,244,0.38)";
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(inletPortX - (0.16 * iconScale), inletCenterY - (0.04 * iconScale), Math.max(0.46 * iconScale, 0.7), 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,255,255,0.34)";
  ctx.fill();

  cuboidLegendDrawOpeningWindow(ctx, x, baseX, baseY, baseW, baseH, s, opening, iconScale, scaleX);

  if(s === "C"){
    closedCapW = 18.5 * scaleX;
    closedCapH = 5.9 * iconScale;
    closedCapX = x - (closedCapW / 2);
    closedCapY = y - (1.8 * iconScale);
    closedCapGrad = ctx.createLinearGradient(0, closedCapY, 0, closedCapY + closedCapH);
    closedCapGrad.addColorStop(0, "rgba(224,228,234,0.95)");
    closedCapGrad.addColorStop(0.26, "rgba(109,117,127,0.98)");
    closedCapGrad.addColorStop(0.68, "rgba(53,59,67,1)");
    closedCapGrad.addColorStop(1, "rgba(24,29,36,0.98)");
    closedStemH = 8.9 * iconScale;
    closedStemY = y + (0.6 * iconScale);

    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.beginPath();
    ctx.ellipse(x, y + (2.3 * iconScale), 8.6 * scaleX, 3.9 * iconScale, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = palette.stem;
    cuboidLegendRoundRectPath(ctx, stemX, closedStemY, stemW, closedStemH, 3.1 * iconScale);
    ctx.fill();
    ctx.lineWidth = Math.max(0.95, 0.62 * iconScale);
    ctx.strokeStyle = "rgba(226,232,240,0.20)";
    ctx.stroke();

    ctx.fillStyle = closedCapGrad;
    cuboidLegendRoundRectPath(ctx, closedCapX, closedCapY, closedCapW, closedCapH, 3.4 * iconScale);
    ctx.fill();
    ctx.lineWidth = Math.max(1.05, 0.68 * iconScale);
    ctx.strokeStyle = "rgba(240,244,247,0.34)";
    ctx.stroke();

    ctx.strokeStyle = "rgba(255,255,255,0.42)";
    ctx.lineWidth = Math.max(0.85, 0.42 * iconScale);
    ctx.beginPath();
    ctx.moveTo(closedCapX + (closedCapH * 0.46), closedCapY + 1.05);
    ctx.lineTo(closedCapX + closedCapW - (closedCapH * 0.46), closedCapY + 1.05);
    ctx.stroke();

    ctx.strokeStyle = "rgba(245,158,11,0.90)";
    ctx.lineWidth = Math.max(1.5, 0.86 * iconScale);
    ctx.beginPath();
    ctx.moveTo(closedCapX + (2.6 * scaleX), closedCapY + (1.4 * iconScale));
    ctx.lineTo(closedCapX + closedCapW - (2.6 * scaleX), closedCapY + closedCapH - (1.3 * iconScale));
    ctx.stroke();

    ctx.fillStyle = "rgba(15,23,32,0.92)";
    ctx.beginPath();
    ctx.arc(closedCapX + (3.15 * scaleX), closedCapY + (closedCapH / 2), 1.2 * iconScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(closedCapX + closedCapW - (3.15 * scaleX), closedCapY + (closedCapH / 2), 1.2 * iconScale, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = palette.core;
    ctx.beginPath();
    ctx.arc(x, closedStemY + (1.55 * iconScale), 1.35 * iconScale, 0, Math.PI * 2);
    ctx.fill();
  }else{
    cuboidLegendDrawTipFlameGlow(ctx, x, y, s, phase, iconScale, glowIntensity);
    ctx.fillStyle = palette.stem;
    cuboidLegendRoundRectPath(ctx, stemX, stemY, stemW, stemH, 3.2 * iconScale);
    ctx.fill();

    if(flameTier >= 1){
      ctx.save();
      ctx.shadowBlur = (flameTier >= 4 ? 11 : (flameTier === 1 ? 4.8 : 6.4)) * iconScale;
      ctx.shadowColor = palette.glow;
      ctx.globalAlpha = flameTier === 1 ? 0.94 : (flameTier >= 4 ? 1 : 0.88);
      ctx.beginPath();
      ctx.moveTo(x, y - (12.8 * scaleY * outerScale) - lift);
      ctx.bezierCurveTo(
        x + (11 * scaleX) * flicker * flameWidthFactor * outerScale,
        y - (6.9 * scaleY * outerScale) - (lift * 0.52),
        x + (8.2 * scaleX) * sidePulse * flameWidthFactor * outerScale,
        y + (0.9 * iconScale),
        x,
        y + (2.4 * iconScale)
      );
      ctx.bezierCurveTo(
        x - (8.2 * scaleX) * sidePulse * flameWidthFactor * outerScale,
        y + (0.9 * iconScale),
        x - (11 * scaleX) * flicker * flameWidthFactor * outerScale,
        y - (6.9 * scaleY * outerScale) - (lift * 0.52),
        x,
        y - (12.8 * scaleY * outerScale) - lift
      );
      ctx.closePath();
      ctx.fillStyle = palette.flame;
      ctx.fill();
      ctx.restore();
    }

    if(flameTier >= 2){
      ctx.beginPath();
      ctx.moveTo(x, y - (8.5 * scaleY * midScale) - (lift * 0.46));
      ctx.bezierCurveTo(
        x + (6.5 * scaleX) * sidePulse * flameWidthFactor * midScale,
        y - (4.6 * scaleY * midScale) - (lift * 0.18),
        x + (4.8 * scaleX) * flicker * flameWidthFactor * midScale,
        y + (0.15 * iconScale),
        x,
        y + (1.6 * iconScale)
      );
      ctx.bezierCurveTo(
        x - (4.8 * scaleX) * flicker * flameWidthFactor * midScale,
        y + (0.15 * iconScale),
        x - (6.5 * scaleX) * sidePulse * flameWidthFactor * midScale,
        y - (4.6 * scaleY * midScale) - (lift * 0.18),
        x,
        y - (8.5 * scaleY * midScale) - (lift * 0.46)
      );
      ctx.closePath();
      ctx.globalAlpha = flameTier === 2 ? 0.94 : 1;
      ctx.fillStyle = palette.core;
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    if(flameTier >= 3){
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x, y - (5.6 * scaleY * innerScale) - (lift * 0.22));
      ctx.bezierCurveTo(
        x + (3.2 * scaleX) * sidePulse * flameWidthFactor * innerScale,
        y - (3.0 * scaleY * innerScale) - (lift * 0.1),
        x + (2.4 * scaleX) * flicker * flameWidthFactor * innerScale,
        y + (0.22 * iconScale),
        x,
        y + (1.2 * iconScale)
      );
      ctx.bezierCurveTo(
        x - (2.4 * scaleX) * flicker * flameWidthFactor * innerScale,
        y + (0.22 * iconScale),
        x - (3.2 * scaleX) * sidePulse * flameWidthFactor * innerScale,
        y - (3.0 * scaleY * innerScale) - (lift * 0.1),
        x,
        y - (5.6 * scaleY * innerScale) - (lift * 0.22)
      );
      ctx.closePath();
      ctx.fillStyle = palette.inner;
      ctx.fill();
      ctx.restore();
    }
    if(flameTier >= 4){
      ctx.save();
      ctx.shadowBlur = 4.2 * iconScale;
      ctx.shadowColor = "rgba(255,255,255,0.72)";
      ctx.beginPath();
      ctx.moveTo(x, y - (4.3 * scaleY * hotScale) - (lift * 0.12));
      ctx.bezierCurveTo(
        x + (1.8 * scaleX) * hotScale,
        y - (2.1 * scaleY * hotScale) - (lift * 0.04),
        x + (1.2 * scaleX) * hotScale,
        y + (0.14 * iconScale),
        x,
        y + (0.55 * iconScale)
      );
      ctx.bezierCurveTo(
        x - (1.2 * scaleX) * hotScale,
        y + (0.14 * iconScale),
        x - (1.8 * scaleX) * hotScale,
        y - (2.1 * scaleY * hotScale) - (lift * 0.04),
        x,
        y - (4.3 * scaleY * hotScale) - (lift * 0.12)
      );
      ctx.closePath();
      ctx.fillStyle = "rgba(255,255,255,0.98)";
      ctx.fill();
      ctx.restore();
    }
  }
}

function paintCuboidLegendGlyphCanvas(canvas){
  var ctx;
  var dpr;
  var rect;
  var cssW;
  var cssH;
  var role;
  var state;
  var opening;
  var scale;
  if(!canvas || !canvas.getContext) return false;
  rect = canvas.getBoundingClientRect();
  cssW = Math.max(1, Math.round(rect.width || canvas.clientWidth || 48));
  cssH = Math.max(1, Math.round(rect.height || canvas.clientHeight || 52));
  if(cssW < 6 || cssH < 6) return false;
  dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  if(canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)){
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  ctx = canvas.getContext("2d");
  if(!ctx) return false;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  state = normalizeBurnerStateSnapshotValue(canvas.getAttribute("data-glyph-state"));
  opening = normalizeBurnerOpeningValue(canvas.getAttribute("data-glyph-opening"), state);
  role = canvas.classList.contains("cuboid-legend-opening-canvas") ? "opening" : "state";
  if(role === "opening"){
    scale = Math.min(cssW / 24, cssH / 30);
  }else if(state === "C"){
    scale = Math.min(cssW / 28, cssH / 34);
  }else{
    scale = Math.min(cssW / 28, cssH / 34);
  }
  cuboidLegendDrawBurnerGlyph(
    ctx,
    cssW / 2,
    role === "opening" ? (cssH * 0.60) : (state === "C" ? (cssH * 0.62) : (cssH * 0.64)),
    state,
    0.92,
    scale,
    opening
  );
  return true;
}

function renderCuboidLegendGlyphs(){
  Array.prototype.forEach.call(document.querySelectorAll("[data-cuboid-dashboard] .cuboid-legend-glyph-canvas"), function(canvas){
    paintCuboidLegendGlyphCanvas(canvas);
  });
}

function refreshCuboidLegendPanels(force){
  if(!force && !isCuboidTabActive()) return false;
  var nextDigest = cuboidComputeLegendDigest();
  if(!force && nextDigest && nextDigest === _cuboidLegendDigest){
    renderCuboidLegendGlyphs();
    return false;
  }
  _cuboidLegendDigest = nextDigest;
  var log = {};
  try{
    log = (typeof getMergedCleaningLog === "function")
      ? (getMergedCleaningLog() || {})
      : ((typeof loadCleaningLog === "function") ? (loadCleaningLog() || {}) : {});
  }catch(e){
    log = {};
  }
  var allWalls = ["A","B","C","D"];
  ["ab","cd"].forEach(function(chamber){
    var panels = getCuboidLegendPanelsByChamber(chamber);
    if(!panels.length) return;
    var walls = chamber === "cd" ? ["C","D"] : ["A","B"];
    var snapshot = cuboidLegendBuildSnapshot(chamber);
    var counts = hmCountStatesForWalls(snapshot.hmData, walls);
    var temps = hmToNumericTemps((snapshot.top || []).concat(snapshot.bot || []));
    var min = "--", max = "--";
    if(temps.length){
      var lo = temps[0];
      var hi = temps[0];
      for(var i=0; i<temps.length; i++){
        var n = temps[i];
        if(n < lo) lo = n;
        if(n > hi) hi = n;
      }
      min = Math.round(lo) + "°C";
      max = Math.round(hi) + "°C";
    }
    var cleaning = cuboidLegendCountCleaning(log, walls);
    panels.forEach(function(panel){
      cuboidLegendSetText(panel, "count-b", counts.B || 0);
      cuboidLegendSetText(panel, "count-c", counts.C || 0);
      cuboidLegendSetText(panel, "count-o", counts.O || 0);
      cuboidLegendSetText(panel, "count-n", counts.N || 0);
      cuboidLegendSetText(panel, "cleaned", cleaning.cleaned);
      cuboidLegendSetText(panel, "uncleaned", cleaning.uncleaned);
      cuboidLegendSetText(panel, "tst-min", min);
      cuboidLegendSetText(panel, "tst-max", max);
    });
  });
  var sharedPanels = getCuboidLegendPanelsByChamber("shared");
  if(sharedPanels.length){
    var sharedHmData = cuboidLegendLoadHmData();
    var sharedCounts = hmCountStatesForWalls(sharedHmData, allWalls);
    var sharedCleaning = cuboidLegendCountCleaning(log, allWalls);
    var abSnapshot = cuboidLegendBuildSnapshot("ab");
    var cdSnapshot = cuboidLegendBuildSnapshot("cd");
    var sharedTemps = hmToNumericTemps(
      (abSnapshot.top || []).concat(abSnapshot.bot || [], cdSnapshot.top || [], cdSnapshot.bot || [])
    );
    var sharedMin = "--";
    var sharedMax = "--";
    if(sharedTemps.length){
      var sharedLo = sharedTemps[0];
      var sharedHi = sharedTemps[0];
      for(var ti = 0; ti < sharedTemps.length; ti++){
        var temp = sharedTemps[ti];
        if(temp < sharedLo) sharedLo = temp;
        if(temp > sharedHi) sharedHi = temp;
      }
      sharedMin = Math.round(sharedLo) + "°C";
      sharedMax = Math.round(sharedHi) + "°C";
    }
    sharedPanels.forEach(function(panel){
      cuboidLegendSetText(panel, "count-b", sharedCounts.B || 0);
      cuboidLegendSetText(panel, "count-c", sharedCounts.C || 0);
      cuboidLegendSetText(panel, "count-o", sharedCounts.O || 0);
      cuboidLegendSetText(panel, "count-n", sharedCounts.N || 0);
      cuboidLegendSetText(panel, "cleaned", sharedCleaning.cleaned);
      cuboidLegendSetText(panel, "uncleaned", sharedCleaning.uncleaned);
      cuboidLegendSetText(panel, "tst-min", sharedMin);
      cuboidLegendSetText(panel, "tst-max", sharedMax);
    });
  }
  renderCuboidLegendGlyphs();
  return true;
}

function refreshCuboidExtendedPanels(force){
  if(!force && !isCuboidTabActive()) return false;
  if(!force && !_cuboidFollowupInView){
    _cuboidExtendedRefreshPending = true;
    return false;
  }
  _cuboidExtendedRefreshPending = false;
  var digests = cuboidBuildExtendedDigests();
  var snapshot = refreshCuboidRenderSnapshot(false) || getCuboidRenderSnapshot(false);
  if(typeof generateAnalysis === "function" && (force || digests.analysis !== _cuboidExtendedDigests.analysis)){
    generateAnalysis();
    _cuboidExtendedDigests.analysis = digests.analysis;
  }
  if(document.getElementById("stack-analysisContainer")){
    renderCuboidTwinAnalysisFromSnapshot(snapshot);
  }
  if(typeof buildCleaningTable === "function" && (force || digests.cleaning !== _cuboidExtendedDigests.cleaning)){
    buildCleaningTable();
    _cuboidExtendedDigests.cleaning = digests.cleaning;
  }
  if(typeof renderTempDataTable === "function" && (force || digests.temp !== _cuboidExtendedDigests.temp)){
    renderTempDataTable();
    _cuboidExtendedDigests.temp = digests.temp;
  }
  if(typeof updateHeatMapAdjustmentLogic === "function" && snapshot && (force || digests.adjustment !== _cuboidExtendedDigests.adjustment)){
    if(typeof resetCuboidAiAdvisorPanel === "function") resetCuboidAiAdvisorPanel(snapshot);
    updateHeatMapAdjustmentLogic(snapshot);
    _cuboidExtendedDigests.adjustment = digests.adjustment;
  }
}

function bindCuboidLegendActions(){
  return;
}

function findCuboidFrameByWindow(win){
  var frames = getCuboidFrames();
  for(var i=0;i<frames.length;i++){
    try{
      if(frames[i].contentWindow === win) return frames[i];
    }catch(e){}
  }
  return null;
}

function findCuboidShellByWindow(win){
  var frame = findCuboidFrameByWindow(win);
  return frame && frame.closest ? frame.closest(".cuboid-tab-shell") : null;
}

function ensureCuboidViewerLoaded(forceReload){
  var frames = getCuboidFrames();
  if(!frames.length) return;
  var stamp = Date.now();
  frames.forEach(function(frame, idx){
    var baseSrc = String(frame.getAttribute("data-src") || "./cuboid-fixed_v5_2.html").trim();
    var shouldLoad = forceReload ? (cuboidIsFrameReady(frame) || cuboidShouldLoadFrame(frame)) : cuboidShouldLoadFrame(frame);
    if(!baseSrc) return;
    if(forceReload){
      if(!shouldLoad) return;
      cuboidSetFrameReady(frame, false);
      frame.setAttribute("src", baseSrc + (baseSrc.indexOf("?") >= 0 ? "&" : "?") + "ts=" + stamp + "-" + idx);
      return;
    }
    if(cuboidFrameNeedsLoad(frame) && shouldLoad){
      cuboidSetFrameReady(frame, false);
      frame.setAttribute("src", baseSrc);
    }
    notifyCuboidHostState(frame);
  });
  scheduleCuboidFrameDataPush(0, !!forceReload);
}

function notifyCuboidOverlayState(active, frame){
  if(!frame || !frame.contentWindow || !cuboidIsFrameReady(frame)) return;
  try{
    frame.contentWindow.postMessage({ type:"cuboid-overlay-state", active:!!active }, "*");
  }catch(e){}
}

function setCuboidOverlayActive(active, shell){
  var backdrop = document.getElementById("cuboid-overlay-backdrop");
  if(!backdrop) return;
  closeCuboidBurnerEditor();
  var activePanel = shell && shell.closest ? shell.closest("[data-cuboid-dashboard]") : getActiveCuboidDashboardPanel();
  var shells = getCuboidShells(activePanel || document);
  var targetShell = shell || (activePanel ? activePanel.querySelector(".cuboid-tab-shell.cuboid-shell-expanded") : document.querySelector("[data-cuboid-dashboard] .cuboid-tab-shell.cuboid-shell-expanded")) || shells[0] || null;
  if(!targetShell) return;
  var next = !!active;
  shells.forEach(function(item){
    var isTarget = next && item === targetShell;
    item.classList.toggle("cuboid-shell-expanded", isTarget);
    var frame = item.querySelector(".cuboid-tab-frame");
    notifyCuboidOverlayState(isTarget, frame);
  });
  notifyAllCuboidHostStates();
  backdrop.classList.toggle("is-active", next);
  document.body.classList.toggle("cuboid-overlay-lock", next);
}

function toggleCuboidOverlay(sourceWindow){
  var activePanel = getActiveCuboidDashboardPanel();
  var shell = findCuboidShellByWindow(sourceWindow) || (activePanel ? activePanel.querySelector(".cuboid-tab-shell") : null);
  if(!shell) return;
  setCuboidOverlayActive(!shell.classList.contains("cuboid-shell-expanded"), shell);
}

function handleGlobalRefreshClick(){
  var active = document.querySelector('.tab-panel.tab-active');
  var tab = active && active.id ? active.id.replace('tab-','') : '';
  if(tab === 'alarms'){
    refreshAlarmPanel();
    showHeaderActionToast("↻ Alarm panel refreshed");
    return;
  }
  if(tab === 'jobsreformer' && typeof exportJobsReformerToServer === 'function'){
    exportJobsReformerToServer(true).catch(function(err){
      console.warn("Jobs Reformer top sync failed:", err);
    });
    return;
  }
  if(tab === 'reformerdash' && typeof refreshReformerDashboard === 'function'){
    refreshReformerDashboard(true).catch(function(err){
      console.warn("Reformer dashboard top refresh failed:", err);
    });
    return;
  }
  if(tab === 'tempdata'){
    (async function(){
      var refreshed = await smartRefresh();
      if(refreshed === false) return;
      if(typeof refreshTdPlantImportNow === 'function'){
        try{
          await refreshTdPlantImportNow(true);
        }catch(err){
          console.warn("TST top refresh failed:", err);
        }
      }
    })();
    return;
  }
  if(isCuboidDashboardTabName(tab)){
    ensureCuboidViewerLoaded(true);
    scheduleCuboidFrameDataPush(20, true);
    refreshCuboidLegendPanels(true);
    scheduleCuboidExtendedRefresh(60, true);
    showHeaderActionToast("↻ Twin view refreshed");
    return;
  }
  smartRefresh();
}

var _pendingTabAfterViewerFullscreen = "";

function exitViewerFullscreenIfNeeded(nextTab){
  var activeFs = document.fullscreenElement || document.webkitFullscreenElement || null;
  if(!activeFs) return false;
  var inHeatMap = !!(activeFs.closest && activeFs.closest("#tab-heatmap"));
  if(nextTab === "heatmap" && inHeatMap) return false;
  try{
    if(document.exitFullscreen) document.exitFullscreen();
    else if(document.webkitExitFullscreen) document.webkitExitFullscreen();
  }catch(e){}
  return true;
}

function switchTab(tab){
  tab = String(tab || "").toLowerCase();
  closeCuboidBurnerEditor();
  if(tab === "cuboid") tab = "cuboidstack";
  if(tab === "heatmap" && typeof isHeatMapTabEnabled === "function" && !isHeatMapTabEnabled()){
    tab = getDefaultLiveTab();
  }
  if(!document.getElementById('tab-' + tab) || !document.getElementById('btab-' + tab)){
    tab = getDefaultLiveTab();
  }
  if(!isCuboidDashboardTabName(tab)) setCuboidOverlayActive(false);
  if(exitViewerFullscreenIfNeeded(tab)){
    _pendingTabAfterViewerFullscreen = tab;
    return;
  }
  _pendingTabAfterViewerFullscreen = "";
  if(tab !== 'heatmap' && typeof setHeatMapCuboidZoom === 'function'){
    setHeatMapCuboidZoom(false);
  }
  if(tab !== 'heatmap' && typeof setHmUploadedViewerZoom === 'function'){
    setHmUploadedViewerZoom(false);
  }
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('tab-active'));
  document.querySelectorAll('.btab').forEach(b => b.classList.remove('btab-active'));
  document.getElementById('tab-'+tab).classList.add('tab-active');
  document.getElementById('btab-'+tab).classList.add('btab-active');
  if(tab === 'reformerdash' && typeof ensureReformerDashboardLoaded === 'function'){
    setTimeout(function(){ ensureReformerDashboardLoaded(true); }, 20);
  }
  if(tab === 'jobsreformer' && typeof ensureJobsReformerLoaded === 'function'){
    setTimeout(function(){ ensureJobsReformerLoaded(true); }, 20);
  }
  setTabsRowHidden(false);
  syncHeatMapHeaderTools(tab);
  if(tab === 'alarms') refreshAlarmPanel();
  if(tab === 'heatmap'){
    if(typeof requestHeatMapRender === 'function') requestHeatMapRender(40);
    if(typeof window.hmUploadedEnsureViewer === 'function'){
      setTimeout(window.hmUploadedEnsureViewer, 60);
      if(typeof window.hmUploadedResizeAllViewers === 'function'){
        setTimeout(window.hmUploadedResizeAllViewers, 180);
      }
      if(typeof window.hmUploadedScheduleNormalize === 'function'){
        setTimeout(window.hmUploadedScheduleNormalize, 30);
      }
    }
  }
  if(tab === 'burner'){
    setTimeout(function(){
      ensureBurnerAnalysisBuilt(false);
      applyBurnerMobileWallFilter();
    }, 0);
  }
  if(tab === 'cleaning'){
    setTimeout(function(){
      ensureCleaningTableBuilt(false);
    }, 0);
  }
  if(tab === 'tempdata' || isCuboidDashboardTabName(tab)){
    setTimeout(function(){
      if(tab === 'tempdata'){
        ensureTipTableBuilt(false);
        applyMobileHorizontalScrollFixes();
      }
      bindTdPlantLiveInputs();
      startTdPlantDataRefresh();
      if(typeof renderCuboidReformerSummary === "function") renderCuboidReformerSummary();
    }, 0);
  }else{
    stopTdPlantDataRefresh();
  }
  if(isCuboidDashboardTabName(tab)){
    setTimeout(ensureCuboidViewerLoaded, 0);
    setTimeout(function(){ scheduleCuboidFrameDataPush(20, false); }, 12);
    setTimeout(bindCuboidLegendActions, 0);
    setTimeout(function(){ refreshCuboidLegendPanels(false); }, 0);
    if(tab === "cuboidstack"){
      setTimeout(function(){
        renderTwinCuboidFilterUi(getCuboidRenderSnapshot(false));
        if(typeof renderCuboidReformerSummary === "function") renderCuboidReformerSummary();
      }, 0);
    }
    scheduleCuboidExtendedRefresh(190, tab === "cuboidstack");
    setTimeout(function(){
      getCuboidFrames().forEach(function(frame){
        notifyCuboidOverlayState(false, frame);
        notifyCuboidHostState(frame);
      });
    }, 28);
  }else{
    setTimeout(function(){
      notifyAllCuboidHostStates();
    }, 0);
  }
  updateGlobalRefreshButtonLabel(tab);
  updateDesktopPrimaryInterfacePickerUi();
  if(typeof window.scadaUpdateMobileShell === "function"){
    window.scadaUpdateMobileShell(tab);
  }
}

function handlePendingViewerTabSwitch(){
  if(_pendingTabAfterViewerFullscreen && !(document.fullscreenElement || document.webkitFullscreenElement)){
    var nextTab = _pendingTabAfterViewerFullscreen;
    _pendingTabAfterViewerFullscreen = "";
    setTimeout(function(){
      switchTab(nextTab);
    }, 30);
  }
}

(function initCuboidFrameBridge(){
  initCuboidFrameVisibilityObserver();
  var frames = getCuboidFrames();
  if(!frames.length) return;
  frames.forEach(function(frame){
    var onFrameLoad = function(){
      var currentSrc = String(frame.getAttribute("src") || "").trim();
      var ready = !!currentSrc && currentSrc !== "about:blank";
      cuboidSetFrameReady(frame, ready);
      if(!ready) return;
      applyCuboidFrameHintVisibilityFix(frame);
      var shell = frame.closest(".cuboid-tab-shell");
      notifyCuboidOverlayState(!!(shell && shell.classList.contains("cuboid-shell-expanded")), frame);
      notifyCuboidHostState(frame);
      scheduleCuboidFrameDataPush(0, true);
    };
    frame.addEventListener("load", onFrameLoad);
    try{
      if(!cuboidFrameNeedsLoad(frame) && frame.contentDocument && frame.contentDocument.readyState === "complete"){
        setTimeout(onFrameLoad, 0);
      }
    }catch(e){}
  });
})();

(function initCuboidFollowupVisibility(){
  var stack = getCuboidFollowupStack();
  if(!stack) return;
  if(typeof IntersectionObserver !== "function"){
    _cuboidFollowupInView = true;
    return;
  }
  if(_cuboidFollowupObserver) return;
  var syncFollowupState = function(entry){
    if(entry){
      _cuboidFollowupInView = !!(entry.isIntersecting || Number(entry.intersectionRatio || 0) > 0);
    }else{
      try{
        var rect = stack.getBoundingClientRect();
        _cuboidFollowupInView = rect.top < (window.innerHeight + 260) && rect.bottom > -120;
      }catch(e){
        _cuboidFollowupInView = false;
      }
    }
    cuboidMaybeRunPendingExtendedRefresh();
  };
  _cuboidFollowupObserver = new IntersectionObserver(function(entries){
    syncFollowupState(entries && entries[0] ? entries[0] : null);
  }, {
    rootMargin:"280px 0px 360px 0px",
    threshold:[0, 0.01, 0.08]
  });
  _cuboidFollowupObserver.observe(stack);
  syncFollowupState(null);
})();

(function initCuboidLegendUi(){
  bindCuboidLegendActions();
  refreshCuboidLegendPanels(true);
})();

(function initTwinCuboidFilterUi(){
  renderTwinCuboidFilterUi(getCuboidRenderSnapshot(false));
})();

(function initHeatMapHeaderTools(){
  var active = document.querySelector('.tab-panel.tab-active');
  var tab = active && active.id ? active.id.replace('tab-','') : getDefaultLiveTab();
  syncHeatMapHeaderTools(tab);
  updateGlobalRefreshButtonLabel(tab);
  initMobileMetaLogo();
})();
initTabsRowAutoHide();

window.addEventListener("resize", function(){
  clearTimeout(burnerMobileResizeTimer);
  burnerMobileResizeTimer = setTimeout(function(){
    applyBurnerMobileWallFilter();
    applyMobileHorizontalScrollFixes();
    applyDesktopPrimaryInterfaceMode(true);
    if(typeof initMobileCuboidToggle === "function") initMobileCuboidToggle();
  }, 120);
});
window.addEventListener("orientationchange", function(){
  setTimeout(function(){
    applyBurnerMobileWallFilter();
    applyMobileHorizontalScrollFixes();
    applyDesktopPrimaryInterfaceMode(true);
    if(typeof initMobileCuboidToggle === "function") initMobileCuboidToggle();
  }, 120);
});
window.addEventListener("fullscreenchange", handlePendingViewerTabSwitch);
window.addEventListener("webkitfullscreenchange", handlePendingViewerTabSwitch);
window.addEventListener("storage", function(ev){
  var key = ev && ev.key ? String(ev.key) : "";
  var active = document.querySelector(".tab-panel.tab-active");
  var activeTab = active && active.id ? active.id.replace("tab-", "") : "";
  if(key && ["burnerData","burnerOpeningData","tempDataEntries",CLEANING_KEY,CLEANING_HIST].indexOf(key) === -1) return;
  if(!isCuboidTabActive()){
    invalidateCuboidRefreshCaches();
    return;
  }
  setTimeout(function(){
    invalidateCuboidRefreshCaches();
    if(isCuboidDashboardTabName(activeTab)){
      refreshCuboidLegendPanels(true);
      scheduleCuboidExtendedRefresh(120, true);
    }
    scheduleCuboidFrameDataPush(0, true);
  }, 0);
});
window.addEventListener("message", function(ev){
  var data = ev && ev.data ? ev.data : null;
  if(!data || typeof data !== "object") return;
  if(data.type === "cuboid-toggle-overlay"){
    toggleCuboidOverlay(ev.source);
    return;
  }
  if(data.type === "cuboid-dismiss-burner-editor"){
    closeCuboidBurnerEditor();
    return;
  }
  if(data.type === "cuboid-open-burner-editor"){
    openCuboidBurnerEditorFromViewer(ev.source, data);
  }
});
document.addEventListener("keydown", function(e){
  if(e.key === "Escape"){
    setCuboidOverlayActive(false);
  }
});

function bindPeepHoleHorizontalDrag(el){
  if(!el || el._tdPhDragBound) return;
  el._tdPhDragBound = true;
  var startX = 0;
  var startY = 0;
  var startLeft = 0;
  var dragging = false;
  var axisLock = "";
  function canScrollX(){
    return (el.scrollWidth - el.clientWidth) > 4;
  }

  el.addEventListener("touchstart", function(ev){
    if(!ev.touches || ev.touches.length !== 1) return;
    if(!canScrollX()) return;
    var t = ev.touches[0];
    startX = t.clientX;
    startY = t.clientY;
    startLeft = el.scrollLeft;
    dragging = true;
    axisLock = "";
  }, { passive:true, capture:true });

  el.addEventListener("touchmove", function(ev){
    if(!dragging || !ev.touches || ev.touches.length !== 1) return;
    if(!canScrollX()) return;
    var t = ev.touches[0];
    var dx = t.clientX - startX;
    var dy = t.clientY - startY;
    if(!axisLock){
      if(Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
      axisLock = (Math.abs(dx) > Math.abs(dy)) ? "x" : "y";
    }
    if(axisLock !== "x") return;
    el.scrollLeft = startLeft - dx;
    if(ev.cancelable) ev.preventDefault();
  }, { passive:false, capture:true });

  function endDrag(){
    dragging = false;
    axisLock = "";
  }
  el.addEventListener("touchend", endDrag, { passive:true });
  el.addEventListener("touchcancel", endDrag, { passive:true });
}

function bindVerticalScrollHandoff(el){
  if(!el || el._verticalScrollHandoffBound) return;
  el._verticalScrollHandoffBound = true;

  el.addEventListener("wheel", function(ev){
    if(!ev) return;
    var dx = Number(ev.deltaX || 0);
    var dy = Number(ev.deltaY || 0);
    if(!dy) return;
    if(Math.abs(dx) > Math.abs(dy)) return;

    var maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
    if(maxScrollTop <= 2){
      ev.preventDefault();
      window.scrollBy({ top: dy, left: 0, behavior: "auto" });
      return;
    }

    var top = el.scrollTop;
    var atTop = top <= 1;
    var atBottom = top >= (maxScrollTop - 1);

    if((dy < 0 && atTop) || (dy > 0 && atBottom)){
      ev.preventDefault();
      window.scrollBy({ top: dy, left: 0, behavior: "auto" });
    }
  }, { passive:false });
}

function initHistoryScrollHandoff(){
  document.querySelectorAll(".td-saved-scroll, .burner-history-scroll").forEach(function(el){
    bindVerticalScrollHandoff(el);
  });
}

function ensurePeepHoleHorizontalDragBindings(){
  var isMobile =
    (window.matchMedia && window.matchMedia("(max-width: 900px)").matches) ||
    (window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches);
  if(!isMobile) return;
  var wraps = document.querySelectorAll("#tab-tempdata .td-ph-grid-scroll,#all-ph-modal-body .td-ph-grid-scroll");
  wraps.forEach(bindPeepHoleHorizontalDrag);
}

function applyMobileHorizontalScrollFixes(){
  var isMobile =
    (window.matchMedia && window.matchMedia("(max-width: 900px)").matches) ||
    (window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches);
  var tabRows = document.querySelectorAll('#tab-tempdata .td-ph-grid-row,#tab-tempdata [style*="grid-template-columns:80px repeat(15,1fr)"],#tab-tempdata [style*="grid-template-columns:80px repeat(15,56px)"]');
  var tabWraps = document.querySelectorAll('#tab-tempdata .td-ph-grid-scroll');
  var modalRows = document.querySelectorAll('#all-ph-modal-body .td-ph-grid-row,#all-ph-modal-body [style*="grid-template-columns:80px repeat(15,1fr)"],#all-ph-modal-body [style*="grid-template-columns:80px repeat(15,56px)"]');
  var modalWraps = document.querySelectorAll('#all-ph-modal-body .td-ph-grid-scroll');
  var mobileMatrix = document.getElementById("td-ph-mobile-matrix");

  if(!isMobile){
    /* Keep desktop grid templates intact. */
    tabRows.forEach(function(row){
      row.style.minWidth = "";
      row.style.width = "";
      row.style.maxWidth = "";
      row.style.gridTemplateColumns = "";
    });
    /* Preserve saved-entry modal table layout on desktop. */
    modalRows.forEach(function(row){
      row.style.minWidth = "1010px";
      row.style.width = "max-content";
      row.style.maxWidth = "none";
      row.style.gridTemplateColumns = "80px repeat(15,56px)";
    });
    tabWraps.forEach(function(wrap){
      wrap.classList.remove("td-temp-scroll");
      wrap.style.overflowX = "";
      wrap.style.overflowY = "";
      wrap.style.webkitOverflowScrolling = "";
      wrap.style.touchAction = "";
      wrap.style.display = "";
    });
    modalWraps.forEach(function(wrap){
      wrap.classList.add("td-temp-scroll");
      wrap.style.overflowX = "auto";
      wrap.style.overflowY = "hidden";
      wrap.style.webkitOverflowScrolling = "touch";
      wrap.style.touchAction = "pan-x";
    });
    if(mobileMatrix){
      mobileMatrix.style.display = "";
    }
    return;
  }

  /* Mobile TST tab is intentionally vertical-only to avoid fragile horizontal scroll behavior. */
  tabWraps.forEach(function(wrap){
    wrap.classList.remove("td-temp-scroll");
    wrap.style.display = "none";
    wrap.style.overflowX = "hidden";
    wrap.style.overflowY = "hidden";
    wrap.style.touchAction = "auto";
  });
  tabRows.forEach(function(row){
    row.style.minWidth = "";
    row.style.width = "";
    row.style.maxWidth = "";
    row.style.gridTemplateColumns = "";
    var parent = row.parentElement;
    if(parent) parent.classList.remove("td-temp-scroll");
  });
  if(mobileMatrix){
    mobileMatrix.style.display = "block";
  }
  if(typeof buildTdMobileMatrixIfNeeded === "function") buildTdMobileMatrixIfNeeded();
  if(typeof syncTdMobileMatrixFromBase === "function") syncTdMobileMatrixFromBase();

  /* Keep modal/table viewers horizontally scrollable on mobile. */
  modalWraps.forEach(function(wrap){
    wrap.classList.add("td-temp-scroll");
    wrap.style.overflowX = "auto";
    wrap.style.overflowY = "hidden";
    wrap.style.webkitOverflowScrolling = "touch";
    wrap.style.touchAction = "pan-x";
  });
  modalRows.forEach(function(row){
    row.style.minWidth = "1010px";
    row.style.width = "max-content";
    row.style.maxWidth = "none";
    row.style.gridTemplateColumns = "80px repeat(15,56px)";
    var parent = row.parentElement;
    if(parent){
      parent.classList.add("td-temp-scroll");
      parent.style.overflowX = "auto";
      parent.style.overflowY = "hidden";
      parent.style.webkitOverflowScrolling = "touch";
      parent.style.touchAction = "pan-x";
    }
  });
  ensurePeepHoleHorizontalDragBindings();
}

/* ==================================================
   ALARM ENGINE
================================================== */
/* NOTE: alarmLog declared early at top of script to avoid hoisting issues */
var alarmIdCounter = 0;
var acknowledgedAlarms = {};

function pushAlarm(type, sev, wall, title, desc, action){
  var id = ++alarmIdCounter;
  var ts = new Date();
  alarmLog.unshift({id:id, type:type, sev:sev, wall:wall, title:title, desc:desc, action:action, ts:ts, acked:false});
  /* keep last 200 */
  if(alarmLog.length > 200) alarmLog.pop();

  var sevTxt = (sev || "warning").toString().toLowerCase();
  var titleTxt = title || "SCADA Alarm";
  var bodyTxt = (wall ? (wall + " - ") : "") + (desc || "Check alarm panel");
  var cooldown = (sevTxt === "critical") ? 10000 : (sevTxt === "major" ? 15000 : 30000);
  notifyIfAllowed(titleTxt, bodyTxt, "alarm_" + (type || "generic") + "_" + (wall || "all"), cooldown);

  /* NOTE: do NOT call refreshAlarmPanel() here — callers do it after all pushes */
}

function acknowledgeAlarmById(id){
  var a = alarmLog.find(function(x){ return x.id===id; });
  if(a){ a.acked=true; refreshAlarmPanel(); updateAlarmTabBadge(); syncMasterAlarmBanner(); }
}

function acknowledgeAllAlarms(){
  alarmLog.forEach(function(a){ a.acked=true; });
  refreshAlarmPanel();
  updateAlarmTabBadge();
  syncMasterAlarmBanner();
}

function updateAlarmTabBadge(){
  var unacked = alarmLog.filter(function(a){ return !a.acked; }).length;
  var badge = document.getElementById("btab-alarm-count");
  var btn   = document.getElementById("btab-alarms");
  if(!badge) return;
  if(unacked > 0){
    badge.textContent = unacked > 99 ? "99+" : unacked;
    badge.style.display = "inline-flex";
    btn.classList.add("btab-alarm-active");
  } else {
    badge.style.display = "none";
    btn.classList.remove("btab-alarm-active");
  }
}

function refreshAlarmPanel(){
  var list = document.getElementById("alarmList");
  if(!list) return;
  if(!Array.isArray(alarmLog)) alarmLog = [];

  /* Collect live wall imbalance alarms */
  rebuildWallAlarms();

  /* Also collect freq alarms */
  rebuildFreqAlarms();

  /* Render */
  var active = alarmLog.filter(function(a){ return !a.acked; });
  var acked  = alarmLog.filter(function(a){ return a.acked; });

  /* Summary counts */
  var counts = {critical:0, major:0, warning:0, freq:0, normal:0};
  active.forEach(function(a){
    if(a.sev==="critical") counts.critical++;
    else if(a.sev==="major") counts.major++;
    else if(a.sev==="warning") counts.warning++;
    else if(a.type==="freq") counts.freq++;
    else counts.normal++;
  });
  function sc(id,v){ var el=document.getElementById(id); if(el) el.textContent=v; }
  sc("asp-cnt-critical", counts.critical);
  sc("asp-cnt-major",    counts.major);
  sc("asp-cnt-warning",  counts.warning);
  sc("asp-cnt-freq",     counts.freq);
  sc("asp-cnt-normal",   counts.normal);

  /* Highlight summary pills */
  ["critical","major","warning","freq","normal"].forEach(function(s){
    var el = document.getElementById("asp-"+s);
    if(!el) return;
    el.classList.toggle("asp-active", counts[s] > 0);
  });

  if(alarmLog.length === 0){
    list.innerHTML = "<div class='alarm-empty'>✅ No active alarms. All walls are within normal parameters.</div>";
    return;
  }

  list.innerHTML = "";
  var months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

  function renderCard(a){
    var card = document.createElement("div");
    var sevClass = a.type==="freq" ? "alarm-card-freq" : "alarm-card-"+a.sev;
    card.className = "alarm-card " + sevClass + (a.acked?" alarm-card-acked":"");
    card.id = "alarm-card-" + a.id;
    card.dataset.alarmKey = getAlarmStableKey(a);

    var ts = a.ts;
    var timeStr = ("0"+ts.getHours()).slice(-2)+":"+("0"+ts.getMinutes()).slice(-2)+":"+("0"+ts.getSeconds()).slice(-2);
    var dateStr = ts.getDate()+" "+months[ts.getMonth()]+" "+ts.getFullYear();

    var sevLabel = a.type==="freq" ? "FREQ CLEAN" : a.sev.toUpperCase();
    var sevIcon  = {critical:"🔴",major:"🟠",warning:"🟡",normal:"🟢"}[a.sev] || "🔵";
    if(a.type==="freq") sevIcon = "⚠";

    card.innerHTML =
      "<div class='alc-header'>"
        +"<div class='alc-left'>"
          +"<span class='alc-icon'>"+sevIcon+"</span>"
          +"<div>"
            +"<div class='alc-title'>"+a.title+"</div>"
            +"<div class='alc-meta'>"
              +"<span class='alc-sev-badge alc-sev-"+a.sev+"'>"+sevLabel+"</span>"
              +(a.wall?"<span class='alc-wall'>"+a.wall+"</span>":"")
              +"<span class='alc-time'>"+timeStr+" &nbsp;·&nbsp; "+dateStr+"</span>"
              +(a.acked?"<span class='alc-acked'>✔ Acknowledged</span>":"")
            +"</div>"
          +"</div>"
        +"</div>"
        +(!a.acked?"<button class='alc-ack-btn' onclick='acknowledgeAlarmById("+a.id+")'>Acknowledge</button>":"")
      +"</div>"
      +"<div class='alc-desc'>"+a.desc+"</div>"
      +"<div class='alc-action'><b>▶ Recommended Action:</b> "+a.action+"</div>";
    list.appendChild(card);
  }

  /* Active first, then acked */
  if(active.length > 0){
    var ah = document.createElement("div");
    ah.className = "alarm-group-header alarm-group-active";
    ah.textContent = "🔴 Active Alarms ("+active.length+")";
    list.appendChild(ah);
    active.forEach(renderCard);
  }
  if(acked.length > 0){
    var ah2 = document.createElement("div");
    ah2.className = "alarm-group-header alarm-group-acked";
    ah2.textContent = "✔ Acknowledged ("+acked.length+")";
    list.appendChild(ah2);
    acked.forEach(renderCard);
  }
  syncMasterAlarmBanner();
}

/* Rebuild wall imbalance alarms from current wallSeverity */
function rebuildWallAlarms(){
  /* Remove old wall alarms (non-acked), re-add fresh ones */
  if(!Array.isArray(alarmLog)) alarmLog = [];
  alarmLog = alarmLog.filter(function(a){ return a.type!=="imbalance" || a.acked; });

  Object.entries(data).forEach(function(entry){
    var wallName = entry[0]; var rows = entry[1];
    var N=0,O=0,B=0,C=0;
    rows.flat().forEach(function(c){
      if(c==="N")N++; else if(c==="O")O++; else if(c==="B")B++; else C++;
    });
    var imb = Math.abs(N-O);
    var sev = "normal";
    if(imb>5&&imb<=10) sev="warning";
    if(imb>10&&imb<=20) sev="major";
    if(imb>20) sev="critical";
    if(sev==="normal") return;

    var dominant = N>O?"Natural Gas (NG)":"Off Gas";
    var deficient= N>O?"Off Gas":"Natural Gas (NG)";
    var domCnt   = N>O?N:O;
    var defCnt   = N>O?O:N;

    var title = "Wall "+wallName+" — Burner Imbalance Alarm";
    var desc, action;
    if(sev==="warning"){
      desc   = "Wall "+wallName+" has a minor imbalance of "+imb+" burner(s). "+dominant+" burners ("+domCnt+") exceed "+deficient+" burners ("+defCnt+"). Combustion efficiency may be slightly affected.";
      action = "Monitor closely. Consider switching "+Math.ceil(imb/2)+" burner(s) from "+dominant+" to "+deficient+" to restore balance.";
    } else if(sev==="major"){
      desc   = "Wall "+wallName+" has a significant imbalance of "+imb+" burner(s). "+dominant+" burners ("+domCnt+") are considerably higher than "+deficient+" burners ("+defCnt+"). Uneven heat distribution and increased emissions risk.";
      action = "Immediate attention required. Reassign approximately "+Math.ceil(imb/2)+" burner(s) from "+dominant+" to "+deficient+". Inspect flame pattern on affected rows.";
    } else {
      desc   = "CRITICAL: Wall "+wallName+" has a severe imbalance of "+imb+" burner(s). "+dominant+" burners ("+domCnt+") far exceed "+deficient+" burners ("+defCnt+"). Risk of hot spots, structural stress, and excessive emissions.";
      action = "Immediate corrective action mandatory. Shutdown or redistribute at least "+Math.ceil(imb/2)+" burner(s) from "+dominant+" to "+deficient+". Notify shift supervisor and inspect reformer wall immediately.";
    }
    pushAlarm("imbalance", sev, "Wall "+wallName, title, desc, action);
  });
}

/* Rebuild freq cleaning alarms */
function rebuildFreqAlarms(){
  if(!Array.isArray(alarmLog)) alarmLog = [];
  alarmLog = alarmLog.filter(function(a){ return a.type!=="freq" || a.acked; });
  var freqList = getFreqAlarms();
  var months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  freqList.forEach(function(a){
    var mLabel = months[parseInt(a.monthStr.slice(5))-1]+" "+a.monthStr.slice(0,4);
    var title  = "Wall "+a.wall+" R"+a.row+" B"+a.burner+" — High Frequency Cleaning";
    var desc   = "Burner B"+a.burner+" on Wall "+a.wall+", Row "+a.row+" has "+a.count+" cleaning entries in "+mLabel+", which is above allowed monthly frequency. This usually points to recurring fouling, unstable combustion, or fuel-quality/supply issues.";
    var action = "Check tip/nozzle condition, verify NG and Off-gas pressure stability, confirm filter health, and inspect flame quality at the peep hole. If repeated cleaning continues, schedule burner tip/nozzle replacement.";
    pushAlarm("freq", "warning", "Wall "+a.wall, title, desc, action);
  });
}

/* ==================================================
   DIRECT SUPABASE SYNC (FREE MODE)
================================================== */
var SERVER_SYNC_ENABLED = true;
var SUPABASE_URL = "https://lawrglgxkrfibajixfkp.supabase.co";
var SUPABASE_TABLE = "scada_reports";
var AUTH_TABLE = "scada_auth";
var AUTH_ROW_ID = 1;
var SUPABASE_DEFAULT_ANON_KEY = "";
var SCADA_SERVER_API_BASE = "/api/scada";
function purgeStaleSupabaseAnonKeyOverride(){
  try{
    if(window.SCADA_ALLOW_LOCAL_SUPABASE_KEY === true) return;
  }catch(e){}
  try{
    var stored = localStorage.getItem("scadaSupabaseAnonKey");
    if(stored && String(stored).trim()){
      localStorage.removeItem("scadaSupabaseAnonKey");
    }
  }catch(e){}
}
function getSupabaseAnonKey(){
  purgeStaleSupabaseAnonKeyOverride();
  try{
    if(window.SCADA_SUPABASE_ANON_KEY && String(window.SCADA_SUPABASE_ANON_KEY).trim()){
      return String(window.SCADA_SUPABASE_ANON_KEY).trim();
    }
    if(window.SCADA_ALLOW_LOCAL_SUPABASE_KEY === true){
      var stored = localStorage.getItem("scadaSupabaseAnonKey");
      if(stored && String(stored).trim()){
        return String(stored).trim();
      }
    }
  }catch(e){}
  return SUPABASE_DEFAULT_ANON_KEY;
}
var SUPABASE_ANON_KEY = getSupabaseAnonKey();
function getScadaServerApiBase(){
  try{
    if(window.SCADA_SERVER_API_BASE && String(window.SCADA_SERVER_API_BASE).trim()){
      return trimTrailingSlash(String(window.SCADA_SERVER_API_BASE).trim());
    }
  }catch(e){}
  return trimTrailingSlash(SCADA_SERVER_API_BASE || "/api/scada");
}
function buildScadaServerApiUrl(path, query){
  var base = getScadaServerApiBase();
  var rel = String(path || "").trim();
  if(rel && rel.charAt(0) !== "/") rel = "/" + rel;
  var url = base + rel;
  if(query && typeof query === "object"){
    var sp = new URLSearchParams();
    Object.keys(query).forEach(function(key){
      var value = query[key];
      if(value === null || value === undefined) return;
      var text = String(value).trim();
      if(!text) return;
      sp.set(key, text);
    });
    var qs = sp.toString();
    if(qs){
      url += (url.indexOf("?") >= 0 ? "&" : "?") + qs;
    }
  }
  return url;
}
async function scadaServerApiRequest(path, method, payload, timeoutMs, query){
  if(typeof fetch !== "function") throw new Error("browser-fetch-unavailable");
  var m = String(method || "GET").toUpperCase();
  return await fetchWithTimeout(buildScadaServerApiUrl(path, query), {
    method: m,
    cache: "no-store",
    headers: Object.assign({
      Accept: "application/json",
      "Cache-Control": "no-cache"
    }, (m !== "GET" && m !== "HEAD") ? { "Content-Type": "application/json" } : null),
    body: (payload != null && m !== "GET" && m !== "HEAD") ? JSON.stringify(payload) : undefined
  }, timeoutMs || 12000);
}
async function scadaServerApiGetJson(path, query, timeoutMs){
  var res = await scadaServerApiRequest(path, "GET", null, timeoutMs, query);
  var data = null;
  try{ data = await res.json(); }catch(e){ data = null; }
  if(!res || !res.ok){
    var err = new Error((data && (data.message || data.error)) || ("HTTP " + (res ? res.status : "ERR")));
    if(res) err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}
async function scadaServerApiSendJson(path, method, payload, timeoutMs, query){
  var res = await scadaServerApiRequest(path, method || "POST", payload, timeoutMs, query);
  var data = null;
  try{ data = await res.json(); }catch(e){ data = null; }
  if(!res || !res.ok){
    var err = new Error((data && (data.message || data.error)) || ("HTTP " + (res ? res.status : "ERR")));
    if(res) err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}
function trimTrailingSlash(v){
  return String(v || "").trim().replace(/\/+$/, "");
}
function getQueryParam(name){
  try{
    if(!location || !location.search) return "";
    var sp = new URLSearchParams(location.search);
    return String(sp.get(name) || "").trim();
  }catch(e){
    return "";
  }
}
var SYNC_RELAY_DEFAULT_URL = "https://scada-relay.iocscadasync.workers.dev";
var SYNC_RELAY_DEFAULT_TOKEN = "";
function getSyncRelayUrl(){
  try{
    var qp = getQueryParam("relay");
    if(qp && /^https?:\/\//i.test(qp)){
      localStorage.setItem("scadaSyncRelayUrl", trimTrailingSlash(qp));
    }
  }catch(e){}
  try{
    if(window.SCADA_SYNC_RELAY_URL && String(window.SCADA_SYNC_RELAY_URL).trim()){
      return trimTrailingSlash(window.SCADA_SYNC_RELAY_URL);
    }
  }catch(e){}
  try{
    var stored = localStorage.getItem("scadaSyncRelayUrl");
    if(stored && String(stored).trim()){
      return trimTrailingSlash(stored);
    }
  }catch(e){}
  return SYNC_RELAY_DEFAULT_URL;
}
function getSyncRelayToken(){
  try{
    var qk = getQueryParam("relay_key");
    if(qk){
      localStorage.setItem("scadaSyncRelayToken", qk);
    }
  }catch(e){}
  try{
    if(window.SCADA_SYNC_RELAY_TOKEN && String(window.SCADA_SYNC_RELAY_TOKEN).trim()){
      return String(window.SCADA_SYNC_RELAY_TOKEN).trim();
    }
  }catch(e){}
  try{
    var stored = localStorage.getItem("scadaSyncRelayToken");
    if(stored && String(stored).trim()){
      return String(stored).trim();
    }
  }catch(e){}
  var fallback = String(SYNC_RELAY_DEFAULT_TOKEN || "").trim();
  return fallback;
}
var SYNC_RELAY_URL = getSyncRelayUrl();
var SYNC_RELAY_TOKEN = getSyncRelayToken();
function refreshSyncRelayConfig(){
  SYNC_RELAY_URL = getSyncRelayUrl();
  SYNC_RELAY_TOKEN = getSyncRelayToken();
}
var supaClient = null;
var centralPasswordHashCache = SCADA_PASSWORD;
var centralOtpHashCache = null;
var CENTRAL_AUTH_CACHE_KEY = "scadaCentralAuthCacheV1";
var CENTRAL_AUTH_TIMEOUT_MS = 3200;
var CENTRAL_AUTH_RETRY_COUNT = 3;
var CENTRAL_AUTH_RETRY_DELAY_MS = 550;
var centralAuthFetchInFlight = null;
var centralAuthLastFetchAt = 0;
var centralAuthMinRefreshMs = 12000;

try{
  if(window.supabase && SUPABASE_ANON_KEY){
    supaClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
}catch(e){
  console.warn("Supabase init failed:", e);
}


function delayMs(ms){
  return new Promise(function(resolve){ setTimeout(resolve, ms); });
}
function isSha256Hex(v){
  return typeof v === "string" && (new RegExp("^[a-f0-9]{64}$","i")).test(v);
}
function loadCentralAuthCacheFromStorage(){
  try{
    var raw = localStorage.getItem(CENTRAL_AUTH_CACHE_KEY);
    if(!raw) return false;
    var parsed = JSON.parse(raw);
    if(parsed && isSha256Hex(parsed.password_hash)){
      centralPasswordHashCache = String(parsed.password_hash).toLowerCase();
    }
    centralOtpHashCache = null;
    return true;
  }catch(e){
    return false;
  }
}
function saveCentralAuthCacheToStorage(){
  try{
    localStorage.setItem(CENTRAL_AUTH_CACHE_KEY, JSON.stringify({
      password_hash: centralPasswordHashCache || null,
      updated_at: new Date().toISOString()
    }));
  }catch(e){}
}
var LOCAL_PASSWORD_HASH_KEY = "scadaLocalPasswordHashV1";
function getLocalDevicePasswordHash(){
  try{
    var v = localStorage.getItem(LOCAL_PASSWORD_HASH_KEY);
    return isSha256Hex(v) ? String(v).toLowerCase() : "";
  }catch(e){
    return "";
  }
}
function saveLocalDevicePasswordHash(hash){
  try{
    if(isSha256Hex(hash)) localStorage.setItem(LOCAL_PASSWORD_HASH_KEY, String(hash).toLowerCase());
  }catch(e){}
}

async function withTimeout(promise, ms){
  var timer = null;
  try{
    return await Promise.race([
      promise,
      new Promise(function(_, reject){
        timer = setTimeout(function(){ reject(new Error("central-auth-timeout")); }, ms);
      })
    ]);
  } finally {
    if(timer) clearTimeout(timer);
  }
}
async function fetchWithTimeout(url, options, ms){
  var opts = options ? Object.assign({}, options) : {};
  var timeoutMs = (typeof ms === "number" && ms > 0) ? ms : 12000;
  var controller = (typeof AbortController !== "undefined") ? new AbortController() : null;
  if(controller) opts.signal = controller.signal;
  var timer = null;
  var timeoutPromise = new Promise(function(_, reject){
    timer = setTimeout(function(){
      if(controller){
        try{ controller.abort(); }catch(_e){}
      }
      reject(new Error("fetch-timeout"));
    }, timeoutMs);
  });
  try{
    return await Promise.race([
      fetch(url, opts),
      timeoutPromise
    ]);
  } finally {
    if(timer) clearTimeout(timer);
  }
}
function getRetryDelayMs(baseMs, attempt){
  var mult = Math.pow(1.6, attempt || 0);
  var jitter = Math.floor(Math.random() * 220);
  return Math.round((baseMs || 700) * mult + jitter);
}
var centralReachability = { ok:true, checkedAt:0, lockMs:20000 };
function setCentralReachability(ok){
  centralReachability.ok = !!ok;
  centralReachability.checkedAt = Date.now();
}
function getRelayBaseUrl(){
  refreshSyncRelayConfig();
  return trimTrailingSlash(SYNC_RELAY_URL || "");
}
function normalizeRelayToken(v){
  var t = String(v == null ? "" : v).trim();
  if(!t || /^undefined$/i.test(t) || /^null$/i.test(t)) return "";
  return t;
}
function getRelayBaseCandidates(){
  refreshSyncRelayConfig();
  var list = [];
  function addBase(u){
    var b = trimTrailingSlash(String(u || ""));
    if(!b || !/^https?:\/\//i.test(b)) return;
    if(list.indexOf(b) >= 0) return;
    list.push(b);
  }
  addBase(SYNC_RELAY_URL);
  try{ addBase(window.SCADA_SYNC_RELAY_URL || ""); }catch(e){}
  addBase(SYNC_RELAY_DEFAULT_URL);
  return list;
}
function getRelayTokenCandidates(){
  refreshSyncRelayConfig();
  var list = [];
  function addToken(v){
    var t = normalizeRelayToken(v);
    if(!t) return;
    if(list.indexOf(t) >= 0) return;
    list.push(t);
  }
  addToken(SYNC_RELAY_TOKEN);
  try{ addToken(localStorage.getItem("scadaSyncRelayToken")); }catch(e){}
  addToken(SYNC_RELAY_DEFAULT_TOKEN);
  if(!list.length) list.push("");
  return list;
}
function rememberRelayWorkingConfig(base, token){
  var b = trimTrailingSlash(String(base || ""));
  var t = normalizeRelayToken(token);
  if(b){
    SYNC_RELAY_URL = b;
    try{ localStorage.setItem("scadaSyncRelayUrl", b); }catch(e){}
  }
  if(t){
    SYNC_RELAY_TOKEN = t;
    try{ localStorage.setItem("scadaSyncRelayToken", t); }catch(e){}
  }
}
function makeRelayHeaders(method, relayToken){
  var h = {
    Accept:"application/json",
    "Cache-Control":"no-cache"
  };
  if(method !== "GET" && method !== "HEAD") h["Content-Type"] = "application/json";
  var tok = normalizeRelayToken(relayToken);
  if(tok) h["x-scada-relay-key"] = tok;
  return h;
}
async function relayRequest(path, method, payload, timeoutMs){
  var bases = getRelayBaseCandidates();
  if(!bases.length || typeof fetch !== "function") return null;
  var p = String(path || "");
  if(p && p.charAt(0) !== "/") p = "/" + p;
  var m = method || "GET";
  var tokens = getRelayTokenCandidates();
  var lastRes = null;
  var lastErr = null;

  for(var bi=0; bi<bases.length; bi++){
    var base = bases[bi];
    var url = base + p;
    for(var ti=0; ti<tokens.length; ti++){
      var token = tokens[ti];
      try{
        var res = await fetchWithTimeout(url,{
          method: m,
          cache: "no-store",
          headers: makeRelayHeaders(m, token),
          body: (payload != null && m !== "GET" && m !== "HEAD") ? JSON.stringify(payload) : undefined
        }, timeoutMs || SERVER_SYNC_TIMEOUT_MS);
        lastRes = res;
        if(res && (res.ok || res.status === 201 || res.status === 202 || res.status === 204)){
          setSyncDebug("Relay", res.status, p || "/", "ok");
          rememberRelayWorkingConfig(base, token);
          return res;
        }
        if(res){
          setSyncDebug("Relay", res.status, p || "/", "fail");
        }
        if(res && (res.status === 401 || res.status === 403)){
          continue;
        }
      }catch(e){
        lastErr = e;
        setSyncDebug("Relay", "ERR", (p || "/") + " " + String((e && e.message) || e || "network"), "fail");
      }
    }
  }

  if(lastRes) return lastRes;
  if(lastErr) throw lastErr;
  return null;
}
function normalizeAuthPayload(obj){
  if(!obj || typeof obj !== "object") return null;
  var d = (obj.data && typeof obj.data === "object") ? obj.data : obj;
  var p = d.password_hash || d.passwordHash || "";
  var o = d.otp_hash || d.otpHash || "";
  if(!p && !o) return null;
  return { password_hash: p || "", otp_hash: o || "" };
}
function normalizeReportPayload(obj){
  if(!obj) return null;
  var d = obj;
  if(Array.isArray(d)) d = d.length ? d[0] : null;
  if(d && typeof d === "object" && d.data && typeof d.data === "object") d = d.data;
  if(!d || typeof d !== "object") return null;
  var base64 = d.data_base64 || d.dataBase64 || d.base64 || "";
  if(!base64) return null;
  return {
    file_name: d.file_name || d.fileName || "Burner_SCADA_Report.xlsx",
    data_base64: base64,
    created_at: d.created_at || d.createdAt || null,
    uploaded_by: d.uploaded_by || d.uploadedBy || null
  };
}
async function fetchCentralAuthConfigViaRelay(){
  try{
    return normalizeAuthPayload(await scadaServerApiGetJson("/auth", null, CENTRAL_AUTH_TIMEOUT_MS));
  }catch(e){
    return null;
  }
}
async function fetchLatestServerReportViaRelay(fileName){
  try{
    var q = { _t: String(Date.now()) };
    if(fileName) q.file_name = String(fileName || "");
    return normalizeReportPayload(await scadaServerApiGetJson("/report/latest", q, SERVER_SYNC_TIMEOUT_MS));
  }catch(e){
    return null;
  }
}
async function insertServerReportViaRelay(payload){
  try{
    var data = await scadaServerApiSendJson("/report", "POST", payload, SERVER_SYNC_TIMEOUT_MS);
    return !data || data.ok !== false;
  }catch(e){
    return false;
  }
}
function ensureSupaClient(){
  if(supaClient) return true;
  try{
    if(window.supabase && SUPABASE_ANON_KEY){
      supaClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
      return !!supaClient;
    }
  }catch(e){}
  return false;
}
async function fetchCentralAuthConfigViaRest(){
  return await fetchCentralAuthConfigViaRelay();
}

loadCentralAuthCacheFromStorage();
setTimeout(function(){ fetchCentralAuthConfig(true).catch(function(){}); }, 0);


async function fetchCentralAuthConfig(forceRefresh){
  ensureSupaClient();
  var now = Date.now();
  if(!forceRefresh && (now - centralAuthLastFetchAt) < centralAuthMinRefreshMs){
    return true;
  }
  if(typeof navigator !== "undefined" && navigator.onLine === false){
    return false;
  }
  if(centralAuthFetchInFlight) return centralAuthFetchInFlight;

  centralAuthFetchInFlight = (async function(){
    for(var attempt=0; attempt<CENTRAL_AUTH_RETRY_COUNT; attempt++){
      try{
        var data = null;

        if(ensureSupaClient()){
          try{
            var q = await withTimeout(
              supaClient
                .from(AUTH_TABLE)
                .select("password_hash,otp_hash")
                .eq("id", AUTH_ROW_ID)
                .single(),
              CENTRAL_AUTH_TIMEOUT_MS
            );
            if(q && !q.error && q.data) data = q.data;
          }catch(_e1){}
        }

        if(!data){
          try{ data = await fetchCentralAuthConfigViaRest(); }catch(_e2){ data = null; }
        }
        if(!data){
          try{ data = await fetchCentralAuthConfigViaRelay(); }catch(_e3){ data = null; }
        }

        if(!data) throw new Error("central-auth-empty");

        if(isSha256Hex(data.password_hash)) centralPasswordHashCache = String(data.password_hash).toLowerCase();
        centralOtpHashCache = null;
        saveCentralAuthCacheToStorage();
        centralAuthLastFetchAt = Date.now();
        setCentralReachability(true);
        return true;
      }catch(e){
        setCentralReachability(false);
        if(attempt < CENTRAL_AUTH_RETRY_COUNT - 1){
          await delayMs(getRetryDelayMs(CENTRAL_AUTH_RETRY_DELAY_MS, attempt));
        }
      }
    }
    return false;
  })();

  try{
    return await centralAuthFetchInFlight;
  }finally{
    centralAuthFetchInFlight = null;
  }
}


async function getEffectivePasswordHash(){
  if(isSha256Hex(centralPasswordHashCache)){
    fetchCentralAuthConfig(false).catch(function(){});
    return centralPasswordHashCache;
  }
  var localHash = getLocalDevicePasswordHash();
  if(isSha256Hex(localHash)){
    fetchCentralAuthConfig(false).catch(function(){});
    return localHash;
  }
  var ok = await fetchCentralAuthConfig(false);
  if(!ok && typeof navigator !== "undefined" && navigator.onLine){
    fetchCentralAuthConfig(true).catch(function(){});
  }
  return centralPasswordHashCache || SCADA_PASSWORD;
}


/* Auto import once when already logged in.
   NOTE: invoked later after sync constants are initialized. */
async function restoreServerSyncOnLoad(){
  if(!isUserLoggedIn()) return;
  var lastSnap = loadLastServerSnapshot();
  var hasQueued = !!loadQueuedServerExport();
  if(lastSnap && lastSnap.saved_at){
    updateLastSyncLabel(lastSnap.saved_at);
    if(hasQueued){
      syncHealthMarkQueued("Pending upload");
    }else{
      syncHealthMarkOk(lastSnap.saved_at, "Cached");
    }
  }else if(hasQueued){
    syncHealthMarkQueued("Pending upload");
  }else{
    syncHealthMarkSyncing("Checking server");
  }
  clearSyncDebug("Startup restore");
  flushQueuedServerExport(false).catch(function(){});
  var okInit = await autoImportFromServer(false);
  if(!okInit){
    if(loadQueuedServerExport()){
      syncHealthMarkQueued("Pending upload");
    }else{
      syncHealthMarkQueued("No central update");
    }
  }else{
    markCurrentAutoSyncDigest();
  }
  scheduleAutoRefreshOnOpen();
}

function base64ToFile(base64, filename){
  var bin = atob(base64);
  var len = bin.length;
  var arr = new Uint8Array(len);
  for(var i=0;i<len;i++) arr[i] = bin.charCodeAt(i);
  return new File([arr], filename || "Burner_SCADA_Report.xlsx", {
    type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
}

var SERVER_SYNC_TIMEOUT_MS = 22000;
var SERVER_SYNC_RETRY_COUNT = 4;
var SERVER_SYNC_RETRY_DELAY_MS = 1100;
var SERVER_SYNC_FILE_NAME = "Burner_SCADA_Report.xlsx";
var serverImportInFlight = null;
var serverExportInFlight = null;
var serverQueueFlushInFlight = null;
var SERVER_SYNC_QUEUE_KEY = "scadaQueuedServerExportV1";
var SERVER_SYNC_LAST_SNAPSHOT_KEY = "scadaLastServerSnapshotV1";
var SERVER_SYNC_LAST_IMPORTED_DIGEST_KEY = "scadaLastImportedServerDigestV1";
var SERVER_SYNC_PENDING_DIGEST_KEY = "scadaPendingServerDigestV1";
var lastServerSyncError = "";
var lastServerAutoImportMs = 0;

function loadQueuedServerExport(){
  try{
    var raw = localStorage.getItem(SERVER_SYNC_QUEUE_KEY);
    if(!raw) return null;
    var obj = JSON.parse(raw);
    if(!obj || typeof obj !== "object") return null;
    if(!obj.data_base64) return null;
    if(!getPendingServerDigest()){
      var digest = makeServerPayloadDigest(obj);
      if(digest) setPendingServerDigest(digest);
    }
    return obj;
  }catch(e){
    return null;
  }
}
function saveQueuedServerExport(payload){
  try{ localStorage.setItem(SERVER_SYNC_QUEUE_KEY, JSON.stringify(payload)); }catch(e){}
  var digest = makeServerPayloadDigest(payload);
  if(digest) setPendingServerDigest(digest);
}
function clearQueuedServerExport(){
  try{ localStorage.removeItem(SERVER_SYNC_QUEUE_KEY); }catch(e){}
  clearPendingServerDigest();
}
function loadLastServerSnapshot(){
  try{
    var raw = localStorage.getItem(SERVER_SYNC_LAST_SNAPSHOT_KEY);
    if(!raw) return null;
    var obj = JSON.parse(raw);
    if(!obj || typeof obj !== "object") return null;
    if(!obj.data_base64) return null;
    return obj;
  }catch(e){
    return null;
  }
}
function saveLastServerSnapshot(payload){
  try{
    if(!payload || !payload.data_base64) return;
    localStorage.setItem(SERVER_SYNC_LAST_SNAPSHOT_KEY, JSON.stringify({
      file_name: payload.file_name || SERVER_SYNC_FILE_NAME || "Burner_SCADA_Report.xlsx",
      data_base64: payload.data_base64,
      uploaded_by: payload.uploaded_by || null,
      saved_at: new Date().toISOString()
    }));
  }catch(e){}
}
function hashStringFNV1a(str){
  var h = 2166136261 >>> 0;
  for(var i=0; i<str.length; i++){
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ("00000000" + ((h >>> 0).toString(16))).slice(-8);
}
function makeServerPayloadDigest(payload){
  if(!payload || !payload.data_base64) return "";
  var b64 = String(payload.data_base64);
  return [
    String(payload.file_name || SERVER_SYNC_FILE_NAME || ""),
    String(b64.length),
    hashStringFNV1a(b64)
  ].join("|");
}
function getLastImportedServerDigest(){
  try{
    return String(localStorage.getItem(SERVER_SYNC_LAST_IMPORTED_DIGEST_KEY) || "");
  }catch(e){
    return "";
  }
}
function setLastImportedServerDigest(digest){
  try{
    localStorage.setItem(SERVER_SYNC_LAST_IMPORTED_DIGEST_KEY, String(digest || ""));
  }catch(e){}
}
function getPendingServerDigest(){
  try{
    return String(localStorage.getItem(SERVER_SYNC_PENDING_DIGEST_KEY) || "");
  }catch(e){
    return "";
  }
}
function setPendingServerDigest(digest){
  try{
    localStorage.setItem(SERVER_SYNC_PENDING_DIGEST_KEY, String(digest || ""));
  }catch(e){}
}
function clearPendingServerDigest(){
  try{
    localStorage.removeItem(SERVER_SYNC_PENDING_DIGEST_KEY);
  }catch(e){}
}
function setLastServerSyncError(msg){
  lastServerSyncError = String(msg || "");
}
function shortServerSyncErrorTag(){
  if(!lastServerSyncError) return "";
  var msg = String(lastServerSyncError);
  if(/relay-write-failed/i.test(msg)) return "RELAY FAIL";
  if(/failed to fetch|networkerror|name_not_resolved|dns|could not resolve|net::err_/i.test(msg)) return "DNS/NET";
  if(/timeout|aborted|timed out|abort/i.test(msg)) return "TIMEOUT";
  var m = msg.match(/\b(401|403|404|409|413|429|500|502|503|504)\b/);
  return m ? ("HTTP " + m[1]) : "";
}
async function readResponseErrorText(res){
  try{
    var txt = await res.text();
    if(!txt) return "HTTP " + (res && res.status ? res.status : 0);
    return String(txt).replace(/\s+/g, " ").slice(0, 200);
  }catch(e){
    return "HTTP " + (res && res.status ? res.status : 0);
  }
}
async function supabaseRestRequest(path, method, body, preferHeader){
  if(!SUPABASE_URL || !SUPABASE_ANON_KEY || typeof fetch !== "function") return null;
  var baseUrl = SUPABASE_URL + path;
  var urlWithKey = baseUrl + (baseUrl.indexOf("?") >= 0 ? "&" : "?") + "apikey=" + encodeURIComponent(SUPABASE_ANON_KEY);
  var modes = [
    { url: baseUrl, headers:{ apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + SUPABASE_ANON_KEY } },
    { url: baseUrl, headers:{ apikey: SUPABASE_ANON_KEY } },
    { url: baseUrl, headers:{ Authorization: "Bearer " + SUPABASE_ANON_KEY } },
    { url: urlWithKey, headers:{} }
  ];
  var lastErr = null;
  for(var i=0; i<modes.length; i++){
    var headers = Object.assign({
      Accept: "application/json",
      "Cache-Control": "no-cache"
    }, modes[i].headers || {});
    if(method !== "GET" && method !== "HEAD"){
      headers["Content-Type"] = "application/json";
    }
    if(preferHeader) headers["Prefer"] = preferHeader;
    try{
      var res = await fetchWithTimeout(modes[i].url, {
        method: method,
        cache: "no-store",
        headers: headers,
        body: (body != null && method !== "GET" && method !== "HEAD") ? JSON.stringify(body) : undefined
      }, SERVER_SYNC_TIMEOUT_MS);
      if(res && (res.status === 401 || res.status === 403) && i < modes.length - 1){
        setSyncDebug("Supabase", res.status, path, "fail");
        continue;
      }
      if(res){
        setSyncDebug("Supabase", res.status, path, res.ok ? "ok" : "fail");
      }
      return res;
    }catch(e){
      lastErr = e;
      setSyncDebug("Supabase", "ERR", path + " " + String((e && e.message) || e || "network"), "fail");
    }
  }
  if(lastErr) throw lastErr;
  return null;
}

async function fetchLatestServerReportRow(){
  setLastServerSyncError("");
  var row = null;
  try{
    if(getRelayBaseUrl()){
      var relayRowFast = await withTimeout(fetchLatestServerReportViaRelay(), 6000);
      if(relayRowFast){
        setCentralReachability(true);
        setLastServerSyncError("");
        return relayRowFast;
      }
    }
  }catch(_eRelayFast){
    setLastServerSyncError(String((_eRelayFast && _eRelayFast.message) || _eRelayFast || "relay-read-fast-error"));
  }
  var canonicalName = SERVER_SYNC_FILE_NAME || "Burner_SCADA_Report.xlsx";
  if(ensureSupaClient()){
    try{
      var q = await withTimeout(
        supaClient
          .from(SUPABASE_TABLE)
          .select("file_name,data_base64,created_at,uploaded_by")
          .eq("file_name", canonicalName)
          .order("created_at", {ascending:false})
          .limit(1),
        SERVER_SYNC_TIMEOUT_MS
      );
      if(q && !q.error){
        setCentralReachability(true);
        if(q.data && q.data.length) row = q.data[0];
        if(!row){
          var qAny = await withTimeout(
            supaClient
              .from(SUPABASE_TABLE)
              .select("file_name,data_base64,created_at,uploaded_by")
              .ilike("file_name", "%.xlsx")
              .order("created_at", {ascending:false})
              .limit(1),
            SERVER_SYNC_TIMEOUT_MS
          );
          if(qAny && !qAny.error && qAny.data && qAny.data.length){
            row = qAny.data[0];
          }
        }
      }else if(q && q.error){
        setLastServerSyncError(String(q.error.message || q.error.code || "sdk-read-failed"));
      }
    }catch(_e1){
      setLastServerSyncError(String((_e1 && _e1.message) || _e1 || "sdk-read-error"));
    }
  }
  if(!row){
    var canonicalEq = encodeURIComponent(canonicalName);
    var readPaths = [
      "/rest/v1/" + encodeURIComponent(SUPABASE_TABLE) + "?select=file_name,data_base64,created_at,uploaded_by&file_name=eq." + canonicalEq + "&order=created_at.desc&limit=1",
      "/rest/v1/" + encodeURIComponent(SUPABASE_TABLE) + "?select=file_name,data_base64,created_at,uploaded_by&file_name=ilike.*.xlsx&order=created_at.desc&limit=1"
    ];
    for(var r=0; r<readPaths.length; r++){
      try{
        var res = await supabaseRestRequest(readPaths[r], "GET", null, null);
        if(res && res.ok){
          setCentralReachability(true);
          var arr = await res.json();
          if(Array.isArray(arr) && arr.length){
            row = arr[0];
            setLastServerSyncError("");
            break;
          }
        }else if(res){
          var errTxt = await readResponseErrorText(res);
          setLastServerSyncError("read " + res.status + ": " + errTxt);
        }
      }catch(_e2){
        setLastServerSyncError(String((_e2 && _e2.message) || _e2 || "rest-read-error"));
      }
    }
  }
  if(!row){
    try{
      var relayRow = await fetchLatestServerReportViaRelay();
      if(relayRow){
        row = relayRow;
        setCentralReachability(true);
        setLastServerSyncError("");
      }
    }catch(_eRelay){
      setLastServerSyncError(String((_eRelay && _eRelay.message) || _eRelay || "relay-read-error"));
    }
  }
  return row;
}

async function insertServerReportRow(payload){
  setLastServerSyncError("");
  var fileName = SERVER_SYNC_FILE_NAME || "Burner_SCADA_Report.xlsx";
  var writePayload = {
    file_name: fileName,
    data_base64: (payload && payload.data_base64) ? String(payload.data_base64) : "",
    uploaded_by: (payload && payload.uploaded_by) ? payload.uploaded_by : null
  };
  if(!writePayload.data_base64){
    setLastServerSyncError("empty-data");
    return false;
  }

  try{
    if(getRelayBaseUrl()){
      var relayOkFast = await withTimeout(insertServerReportViaRelay(writePayload), 6500);
      if(relayOkFast){
        setCentralReachability(true);
        setLastServerSyncError("");
        return true;
      }
      setLastServerSyncError("relay-write-failed");
    }
  }catch(_eRelayFast){
    setLastServerSyncError(String((_eRelayFast && _eRelayFast.message) || _eRelayFast || "relay-write-fast-error"));
  }

  if(ensureSupaClient()){
    try{
      var ins = await withTimeout(
        supaClient.from(SUPABASE_TABLE).insert(writePayload),
        SERVER_SYNC_TIMEOUT_MS
      );
      if(ins && !ins.error){
        setCentralReachability(true);
        setLastServerSyncError("");
        return true;
      }else if(ins && ins.error){
        setLastServerSyncError(String(ins.error.message || ins.error.code || "sdk-insert-failed"));
      }
    }catch(_e1){
      setLastServerSyncError(String((_e1 && _e1.message) || _e1 || "sdk-insert-error"));
    }
  }

  try{
    var insertPath = "/rest/v1/" + encodeURIComponent(SUPABASE_TABLE);
    var res = await supabaseRestRequest(insertPath, "POST", writePayload, "return=minimal");
    var ok = !!(res && (res.ok || res.status === 201 || res.status === 204));
    if(ok){
      setCentralReachability(true);
      setLastServerSyncError("");
      return true;
    }
    if(res){
      var errTxt = await readResponseErrorText(res);
      setLastServerSyncError("insert " + res.status + ": " + errTxt);
    }
  }catch(_e2){
    setLastServerSyncError(String((_e2 && _e2.message) || _e2 || "rest-insert-error"));
  }

  try{
    var upsertPath = "/rest/v1/" + encodeURIComponent(SUPABASE_TABLE) + "?on_conflict=" + encodeURIComponent("file_name");
    var up = await supabaseRestRequest(upsertPath, "POST", writePayload, "resolution=merge-duplicates,return=minimal");
    var upOk = !!(up && (up.ok || up.status === 201 || up.status === 204));
    if(upOk){
      setCentralReachability(true);
      setLastServerSyncError("");
      return true;
    }
    if(up){
      var upTxt = await readResponseErrorText(up);
      setLastServerSyncError("upsert " + up.status + ": " + upTxt);
    }
  }catch(_e3){
    setLastServerSyncError(String((_e3 && _e3.message) || _e3 || "rest-upsert-error"));
  }

  try{
    var patchPath = "/rest/v1/" + encodeURIComponent(SUPABASE_TABLE)
      + "?file_name=eq." + encodeURIComponent(fileName);
    var patch = await supabaseRestRequest(patchPath, "PATCH", {
      data_base64: writePayload.data_base64,
      uploaded_by: writePayload.uploaded_by
    }, "return=minimal");
    var patchOk = !!(patch && (patch.ok || patch.status === 204));
    if(patchOk){
      setCentralReachability(true);
      setLastServerSyncError("");
      return true;
    }
    if(patch){
      var patchTxt = await readResponseErrorText(patch);
      setLastServerSyncError("patch " + patch.status + ": " + patchTxt);
    }
  }catch(_e4){
    setLastServerSyncError(String((_e4 && _e4.message) || _e4 || "rest-patch-error"));
  }
  try{
    var relayOk = await insertServerReportViaRelay(writePayload);
    if(relayOk){
      setCentralReachability(true);
      setLastServerSyncError("");
      return true;
    }
    if(getRelayBaseUrl()){
      setLastServerSyncError("relay-write-failed");
    }
  }catch(_e5){
    setLastServerSyncError(String((_e5 && _e5.message) || _e5 || "relay-write-error"));
  }
  return false;
}

async function importServerReportPayload(payload){
  if(!payload || !payload.data_base64) return false;
  try{
    var digest = makeServerPayloadDigest(payload);
    var lastDigest = getLastImportedServerDigest();
    if(digest && digest === lastDigest){
      return true; /* already synced on this device */
    }
    var fileName = payload.file_name || SERVER_SYNC_FILE_NAME || "Burner_SCADA_Report.xlsx";
    var file = base64ToFile(payload.data_base64, fileName);
    lastImportedFileName = fileName;
    var imported = await new Promise(function(resolve){
      var done = false;
      var t = setTimeout(function(){
        if(done) return;
        done = true;
        resolve(false);
      }, SERVER_SYNC_TIMEOUT_MS + 12000);
      _doImport(file, function(){
        if(done) return;
        done = true;
        clearTimeout(t);
        buildCleaningTable();
        if(digest) setLastImportedServerDigest(digest);
        refreshHeatMapAfterServerSync();
        resolve(true);
      }, true);
    });
    return imported;
  }catch(err){
    console.warn("importServerReportPayload failed:", err);
    return false;
  }
}

function refreshHeatMapAfterServerSync(){
  var refreshNow = function(){
    try{
      if(typeof invalidateCuboidRefreshCaches === "function") invalidateCuboidRefreshCaches();
      if(isCuboidTabActive()){
        if(typeof scheduleCuboidPanelRefresh === "function") scheduleCuboidPanelRefresh(40, true);
        if(typeof scheduleCuboidExtendedRefresh === "function") scheduleCuboidExtendedRefresh(140, true);
        if(typeof scheduleCuboidFrameDataPush === "function") scheduleCuboidFrameDataPush(16, true);
      }
      if(typeof isHeatMapTabEnabled === "function" && isHeatMapTabEnabled()){
        if(typeof renderHeatMap === "function"){
          try{ window._hmSkipCuboidRefresh = false; }catch(_e){}
          renderHeatMap();
        }else if(typeof requestHeatMapRender === "function"){
          requestHeatMapRender(0);
        }
        if(window._hmRenderSnapshot){
          if(typeof updateHeatMapAdjustmentLogic === "function"){
            updateHeatMapAdjustmentLogic(window._hmRenderSnapshot);
          }
          if(typeof ensureHeatMapWallBuilt === "function" && typeof _activeHeatMapWall !== "undefined" && _activeHeatMapWall){
            ensureHeatMapWallBuilt(_activeHeatMapWall);
          }
        }
      }
    }catch(err){
      console.warn("refreshHeatMapAfterServerSync failed:", err);
    }
  };
  refreshNow();
  setTimeout(refreshNow, 140);
}

async function flushQueuedServerExport(showMsg){
  if(!SERVER_SYNC_ENABLED) return false;
  if(serverQueueFlushInFlight) return serverQueueFlushInFlight;
  serverQueueFlushInFlight = (async function(){
    var queued = loadQueuedServerExport();
    if(!queued || !queued.data_base64) return false;
    syncHealthMarkQueued("Sending pending data");
    var queuedDigest = makeServerPayloadDigest(queued);
    for(var a=0; a<SERVER_SYNC_RETRY_COUNT; a++){
      var ok = await insertServerReportRow({
        file_name: SERVER_SYNC_FILE_NAME || "Burner_SCADA_Report.xlsx",
        data_base64: queued.data_base64,
        uploaded_by: queued.uploaded_by || null
      });
      if(ok){
        setCentralReachability(true);
        clearQueuedServerExport();
        if(queuedDigest) setLastImportedServerDigest(queuedDigest);
        saveLastServerSnapshot({
          file_name: SERVER_SYNC_FILE_NAME || "Burner_SCADA_Report.xlsx",
          data_base64: queued.data_base64,
          uploaded_by: queued.uploaded_by || null
        });
        updateLastSyncLabel(new Date());
        syncHealthMarkOk(new Date(), "Queued upload sent");
        if(showMsg) showSaveActionToast("✅ Pending save synced to central server");
        return true;
      }
      setCentralReachability(false);
      if(a < SERVER_SYNC_RETRY_COUNT - 1) await delayMs(getRetryDelayMs(SERVER_SYNC_RETRY_DELAY_MS, a));
    }
    syncHealthMarkQueued("Retry pending upload");
    return false;
  })();
  try{
    return await serverQueueFlushInFlight;
  }finally{
    serverQueueFlushInFlight = null;
  }
}

/* ── Auto-import from server (works on any PC without folder picker) ── */
async function autoImportFromServer(showMsg){
  if(!SERVER_SYNC_ENABLED) return false;
  if(serverImportInFlight) return serverImportInFlight;
  serverImportInFlight = (async function(){
    if(showMsg) syncHealthMarkSyncing("Downloading");
    for(var attempt=0; attempt<SERVER_SYNC_RETRY_COUNT; attempt++){
      try{
        var row = await fetchLatestServerReportRow();
        var rowDigest = makeServerPayloadDigest(row);
        var pendingDigest = getPendingServerDigest();
        if(row && rowDigest && pendingDigest && rowDigest === pendingDigest){
          clearQueuedServerExport();
          if(rowDigest === getLastImportedServerDigest()){
            saveLastServerSnapshot({
              file_name: row.file_name || SERVER_SYNC_FILE_NAME || "Burner_SCADA_Report.xlsx",
              data_base64: row.data_base64,
              uploaded_by: row.uploaded_by || null
            });
            setCentralReachability(true);
            updateLastSyncLabel(new Date());
            syncHealthMarkOk(new Date(), "Downloaded");
            markCurrentAutoSyncDigest();
            refreshHeatMapAfterServerSync();
            if(showMsg) showActionToast("✅ Auto-loaded from central server");
            return true;
          }
        }
        var imported = await importServerReportPayload(row);
        if(imported){
          saveLastServerSnapshot({
            file_name: row.file_name || SERVER_SYNC_FILE_NAME || "Burner_SCADA_Report.xlsx",
            data_base64: row.data_base64,
            uploaded_by: row.uploaded_by || null
          });
          setCentralReachability(true);
          updateLastSyncLabel(new Date());
          syncHealthMarkOk(new Date(), "Downloaded");
          markCurrentAutoSyncDigest();
          refreshHeatMapAfterServerSync();
          if(showMsg) showActionToast("✅ Auto-loaded from central server");
          return true;
        }
      }catch(err){
        setCentralReachability(false);
        console.warn("autoImportFromServer attempt error:", err);
      }
      if(attempt < SERVER_SYNC_RETRY_COUNT - 1) await delayMs(getRetryDelayMs(SERVER_SYNC_RETRY_DELAY_MS, attempt));
    }
    var localFallback = loadLastServerSnapshot();
    var loadedLocal = await importServerReportPayload(localFallback);
    if(loadedLocal){
      updateLastSyncLabel(new Date());
      syncHealthMarkError("Server offline (local copy)");
      markCurrentAutoSyncDigest();
      refreshHeatMapAfterServerSync();
      if(showMsg) showActionToast("📴 Server unreachable: loaded last synced local copy");
      return true;
    }
    syncHealthMarkError("No server data");
    return false;
  })();
  try{
    return await serverImportInFlight;
  }finally{
    serverImportInFlight = null;
  }
}

/* ── Auto-export to server (central save shared across PCs) ── */
async function autoExportToServer(wb, filename){
  if(!SERVER_SYNC_ENABLED) return false;
  if(serverExportInFlight) return serverExportInFlight;
  serverExportInFlight = (async function(){
    syncHealthMarkSyncing("Uploading");
    var base64 = "";
    try{
      base64 = XLSX.write(wb, {bookType:"xlsx", type:"base64"});
    }catch(err){
      console.warn("XLSX write failed:", err);
      syncHealthMarkError("Export encoding failed");
      return false;
    }

    var payload = {
      file_name: SERVER_SYNC_FILE_NAME || "Burner_SCADA_Report.xlsx",
      data_base64: base64,
      uploaded_by: (getLoggedInEmpId() || "") || null
    };
    var payloadDigest = makeServerPayloadDigest(payload);
    if(payloadDigest) setPendingServerDigest(payloadDigest);
    saveLastServerSnapshot(payload);

    for(var attempt=0; attempt<SERVER_SYNC_RETRY_COUNT; attempt++){
      var ok = await insertServerReportRow(payload);
      if(ok){
        setCentralReachability(true);
        clearQueuedServerExport();
        if(payloadDigest) setLastImportedServerDigest(payloadDigest);
        updateLastSyncLabel(new Date());
        syncHealthMarkOk(new Date(), "Uploaded");
        return true;
      }
      setCentralReachability(false);
      if(attempt < SERVER_SYNC_RETRY_COUNT - 1) await delayMs(getRetryDelayMs(SERVER_SYNC_RETRY_DELAY_MS, attempt));
    }

    saveQueuedServerExport(payload);
    syncHealthMarkQueued("Waiting network");
    setTimeout(function(){ flushQueuedServerExport(false).catch(function(){}); }, 5000);
    return "queued";
  })();
  try{
    return await serverExportInFlight;
  }finally{
    serverExportInFlight = null;
  }
}

var AUTO_SYNC_INTERVAL_MS = 5 * 60 * 1000;
var AUTO_SYNC_SAVE_MIN_GAP_MS = AUTO_SYNC_INTERVAL_MS - 5000;
var autoSyncCycleInFlight = false;
var autoSaveLastAtMs = 0;
var autoRefreshOnOpenDone = false;
var AUTO_SYNC_LAST_DIGEST_KEY = "scadaAutoSyncDigestV1";

function getAutoSyncDigest(){
  try{
    var dataPart = JSON.stringify(data || {});
    var tempPart = JSON.stringify(Array.isArray(tempDataEntries) ? tempDataEntries : []);
    var cleanPart = JSON.stringify((typeof loadCleaningLog === "function") ? (loadCleaningLog() || {}) : {});
    var cleanHistPart = JSON.stringify((typeof loadCleaningHistory === "function") ? (loadCleaningHistory() || {}) : {});
    var tipPart = JSON.stringify((typeof loadTipData === "function") ? (loadTipData() || []) : []);
    var reformerSettingsPart = "";
    try{
      if(typeof window.getReformerDashSyncSettings === "function"){
        reformerSettingsPart = JSON.stringify(window.getReformerDashSyncSettings() || {});
      }
    }catch(_refDigestFn){}
    if(!reformerSettingsPart){
      try{ reformerSettingsPart = String(localStorage.getItem("scadaReformerDashSettingsV1") || ""); }catch(_refDigestLs){}
    }
    return hashStringFNV1a([dataPart,tempPart,cleanPart,cleanHistPart,tipPart,reformerSettingsPart].join("|"));
  }catch(e){
    return "";
  }
}
function getLastAutoSyncDigest(){
  try{
    return String(localStorage.getItem(AUTO_SYNC_LAST_DIGEST_KEY) || "");
  }catch(e){
    return "";
  }
}
function setLastAutoSyncDigest(digest){
  try{
    localStorage.setItem(AUTO_SYNC_LAST_DIGEST_KEY, String(digest || ""));
  }catch(e){}
}
function markCurrentAutoSyncDigest(){
  var digest = getAutoSyncDigest();
  if(digest) setLastAutoSyncDigest(digest);
}
function hasPendingLocalEdits(){
  var burner = !!(burnerPending && typeof burnerPending === "object" && Object.keys(burnerPending).length);
  var cleaning = !!(cleaningPending && typeof cleaningPending === "object" && Object.keys(cleaningPending).length);
  return burner || cleaning;
}
async function autoSaveToServerIfNeeded(reason, forceSave){
  if(!SERVER_SYNC_ENABLED || !isUserLoggedIn()) return false;
  if(serverImportInFlight || serverExportInFlight || serverQueueFlushInFlight) return false;

  var hasQueued = !!loadQueuedServerExport();
  if(hasQueued){
    syncHealthMarkQueued("Pending upload");
    flushQueuedServerExport(false).catch(function(){});
  }

  var now = Date.now();
  if(!forceSave && (now - autoSaveLastAtMs) < AUTO_SYNC_SAVE_MIN_GAP_MS) return false;

  var digest = getAutoSyncDigest();
  if(!digest) return false;
  var lastDigest = getLastAutoSyncDigest();
  var pendingEdits = hasPendingLocalEdits();

  if(!forceSave && !pendingEdits && lastDigest && digest === lastDigest){
    return false;
  }

  autoSaveLastAtMs = now;
  var res = await exportToExcel({ silent:true, source:reason || "auto-sync" });
  if(res === true || res === "queued"){
    setLastAutoSyncDigest(digest);
  }
  return res;
}
async function autoRefreshFromServer(reason){
  if(!SERVER_SYNC_ENABLED || !isUserLoggedIn()) return false;
  if(serverImportInFlight || serverExportInFlight || serverQueueFlushInFlight || smartRefreshInFlight) return false;
  if(typeof navigator !== "undefined" && navigator.onLine === false){
    if(loadQueuedServerExport()) syncHealthMarkQueued("Offline pending upload");
    return false;
  }
  syncHealthMarkSyncing((reason === "open") ? "Auto refresh on open" : "Auto refresh");
  try{
    var ok = await withTimeout(autoImportFromServer(false), 22000);
    if(!ok) syncHealthMarkQueued("Auto refresh deferred");
    return !!ok;
  }catch(e){
    syncHealthMarkQueued("Auto refresh timeout");
    return false;
  }
}
async function runAutoSyncCycle(reason, opts){
  opts = opts || {};
  if(autoSyncCycleInFlight) return false;
  if(!SERVER_SYNC_ENABLED || !isUserLoggedIn()) return false;
  autoSyncCycleInFlight = true;
  try{
    if(opts.save !== false){
      await autoSaveToServerIfNeeded(reason, !!opts.forceSave);
    }
    if(opts.refresh !== false){
      await autoRefreshFromServer(reason || "interval");
    }
    return true;
  }finally{
    autoSyncCycleInFlight = false;
  }
}
function scheduleAutoRefreshOnOpen(){
  if(autoRefreshOnOpenDone) return;
  autoRefreshOnOpenDone = true;
  setTimeout(function(){
    runAutoSyncCycle("open", { save:false, refresh:true }).catch(function(err){
      console.warn("auto refresh on open failed:", err);
    });
  }, 1200);
}

function isSyncBootstrapLikelyStuck(){
  try{
    var txt = "";
    var dbg = "";
    var tEl = document.getElementById("syncHealthText");
    var dEl = document.getElementById("syncDebugText");
    if(tEl) txt = String(tEl.textContent || "").trim();
    if(dEl) dbg = String(dEl.textContent || "").trim();
    var checking = /checking server/i.test(txt) || /checking server/i.test(dbg);
    var unknown = /dbg\s+sync\s+--/i.test(dbg);
    return checking || unknown;
  }catch(e){
    return false;
  }
}

function ensureStartupServerSyncRecovery(){
  if(!SERVER_SYNC_ENABLED || !isUserLoggedIn()) return;
  if(serverImportInFlight || serverExportInFlight || serverQueueFlushInFlight || smartRefreshInFlight) return;
  if(!isSyncBootstrapLikelyStuck()) return;
  clearSyncDebug("Recovery bootstrap");
  syncHealthMarkSyncing("Recovery sync");
  if(typeof restoreServerSyncOnLoad === "function"){
    restoreServerSyncOnLoad().catch(function(err){
      console.warn("startup recovery restore failed:", err);
      syncHealthMarkQueued("Recovery deferred");
    });
    return;
  }
  if(typeof smartRefresh === "function"){
    smartRefresh().catch(function(err){
      console.warn("startup recovery refresh failed:", err);
      syncHealthMarkQueued("Recovery deferred");
    });
  }
}

function triggerServerAutoImport(reason){
  if(!SERVER_SYNC_ENABLED) return;
  if(!isUserLoggedIn()) return;
  if(typeof navigator !== "undefined" && navigator.onLine === false) return;
  if(serverImportInFlight || serverExportInFlight || serverQueueFlushInFlight) return;
  var now = Date.now();
  if(now - lastServerAutoImportMs < 20000) return;
  lastServerAutoImportMs = now;
  autoRefreshFromServer(reason || "trigger").catch(function(err){
    console.warn("autoImport trigger failed (" + String(reason || "manual") + "):", err);
  });
}

window.addEventListener("online", function(){
  syncHealthMarkSyncing("Network restored");
  flushQueuedServerExport(true).catch(function(){});
  triggerServerAutoImport("online");
});
window.addEventListener("focus", function(){
  flushQueuedServerExport(false).catch(function(){});
  triggerServerAutoImport("focus");
});
window.addEventListener("pageshow", function(){
  flushQueuedServerExport(false).catch(function(){});
  triggerServerAutoImport("pageshow");
});
document.addEventListener("visibilitychange", function(){
  if(document.visibilityState === "visible"){
    flushQueuedServerExport(false).catch(function(){});
    triggerServerAutoImport("visible");
  }
});
setInterval(function(){
  if(!SERVER_SYNC_ENABLED) return;
  if(serverImportInFlight || serverExportInFlight || serverQueueFlushInFlight) return;
  if(typeof navigator !== "undefined" && navigator.onLine === false) return;
  runAutoSyncCycle("interval", { save:true, refresh:true }).catch(function(err){
    console.warn("auto sync interval failed:", err);
  });
}, AUTO_SYNC_INTERVAL_MS);

/* Run logged-in bootstrap only after all sync constants/helpers are initialized. */
var loggedSessionBootDone = false;
function bootLoggedSessionAfterRefresh(){
  if(loggedSessionBootDone) return;
  if(!isUserLoggedIn()) return;
  loggedSessionBootDone = true;
  try{
    init();
    if(isAdminPortalSessionActive()) restoreAdminPortalSession(true);
  }catch(err){
    console.warn("init on logged session failed:", err);
  }
  restoreServerSyncOnLoad().catch(function(err){
    console.warn("restoreServerSyncOnLoad failed:", err);
    syncHealthMarkQueued("Restore deferred");
  });
}
if(isUserLoggedIn()){
  bootLoggedSessionAfterRefresh();
}
window.addEventListener("load", function(){
  setTimeout(ensureStartupServerSyncRecovery, 1500);
});
window.addEventListener("pageshow", function(){
  setTimeout(bootLoggedSessionAfterRefresh, 0);
  setTimeout(ensureStartupServerSyncRecovery, 600);
});


/* ── Full login with server auto-import support ── */
async function loginWithFolderSupport(){
  var empId = document.getElementById("employeeIdInput").value.trim();
  var pw  = document.getElementById("passwordInput").value;
  var err = document.getElementById("ls-error");
  if(!empId){ err.style.display="block"; err.textContent="Please enter your Employee ID."; return false; }
  var adminServerLogin = await verifyAdminPortalCredentialServer(empId, pw);
  if(adminServerLogin){
    await finishPortalLogin(empId, "", true, err, async function(){
      syncHealthMarkSyncing("Checking server");
      flushQueuedServerExport(false).catch(function(){});
      var serverOkAdmin = await autoImportFromServer(true);
      if(!serverOkAdmin){
        syncHealthMarkQueued("Server unavailable · local mode");
      }else{
        markCurrentAutoSyncDigest();
      }
      refreshHeatMapAfterServerSync();
      scheduleAutoRefreshOnOpen();
    });
    return true;
  }
  /* SHA-256 verify — plaintext never compared directly */
  async function _sha256(s){const b=new TextEncoder().encode(s);const d=await crypto.subtle.digest("SHA-256",b);return Array.from(new Uint8Array(d)).map(x=>x.toString(16).padStart(2,"0")).join("");}
  var validHash = await getEffectivePasswordHash();
  var _localDev2 = (typeof getLocalDevicePasswordHash === "function") ? getLocalDevicePasswordHash() : "";

  var _cands2 = getPasswordCandidates(pw);
  var _ok2 = false;
  var _matched2 = "";
  for(var _j=0; _j<_cands2.length; _j++){
    var _h2 = await _sha256(_cands2[_j]);
    if(_h2 === validHash || _h2 === SCADA_PASSWORD || (_localDev2 && _h2 === _localDev2)){ _ok2 = true; _matched2 = _h2; break; }

  }
  if(_ok2){
    await finishPortalLogin(empId, _matched2, false, err, async function(){
      syncHealthMarkSyncing("Checking server");
      flushQueuedServerExport(false).catch(function(){});
      var serverOk = await autoImportFromServer(true);
      if(!serverOk){
        syncHealthMarkQueued("Server unavailable · local mode");
      }else{
        markCurrentAutoSyncDigest();
      }
      refreshHeatMapAfterServerSync();
      scheduleAutoRefreshOnOpen();
    });
    return true;
  } else {
    err.style.display = "block";
    err.textContent   = "Incorrect password. Please try again.";
    return false;
  }
}

/* ==================================================
   TEMP DATA TAB — JavaScript
================================================== */
var tempDataEntries = [];
var tdEditingIndex = -1;
var TD_PLANT_DATA_SUPABASE_URL = "https://lawrglgxkrfibajixfkp.supabase.co";
var TD_PLANT_DATA_SUPABASE_KEY = "";
var TD_PLANT_DATA_SUPABASE_DEFAULT_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imxhd3JnbGd4a3JmaWJhaml4ZmtwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTUxNTM5NjYsImV4cCI6MjExMDcyOTk2Nn0.Nj6Akeof0-kAfspgBCoAmm0htFO7iFG315QTg-htOSo";
var TD_PLANT_CURRENT_TABLE = "plant_data";
var TD_PLANT_HISTORY_TABLE = "plant_data_history";
var TD_PLANT_DIRECT_FETCH_LIMIT = 300;
var TD_PLANT_PUSH_INTERVAL_MINUTES = 5;
var TD_PLANT_PUSH_HISTORY_SLOT_COUNT = 12;
var TD_PLANT_PUSH_FUTURE_SLOT_COUNT = 1;
var TD_HGU_LOAD_DIVISOR = 26636;
var TD_HGU_LOAD_RAW_THRESHOLD = 500;
var TD_PROCESS_FIELD_BINDINGS = [
  { key:"hguLoad", inputId:"td-hgu-load", exportLabel:"HGU Load (%)", importLabels:["hgu load"], plantTagId:"GJA.2041fic2405.pv" },
  { key:"feedFlowMixingPoint", inputId:"td-feed-flow-mixing-point", exportLabel:"Feed Flow Mixing Point", importLabels:["feed flow mixing point","feed flow","fic2405"] },
  { key:"abCot", inputId:"td-ab-cot", exportLabel:"AB Side COT (degC)", importLabels:["ab side cot","ab cot"], plantTagId:"GJA.2041ti2503b.pv" },
  { key:"cdCot", inputId:"td-cd-cot", exportLabel:"CD Side COT (degC)", importLabels:["cd side cot","cd cot"], plantTagId:"GJA.2041ti2503c.pv" },
  { key:"flueGas", inputId:"td-flue-gas", exportLabel:"Flue Gas (degC)", importLabels:["flue gas","flue gas temp","reformer flue gas"], plantTagId:"GJA.2041ti2408.pv" },
  { key:"excessO2", inputId:"td-excess-o2", exportLabel:"Excess O2 (%Vol)", importLabels:["excess o2","o2 excess","o2"], plantTagId:"GJA.2041ai2401.pv" },
  { key:"preRefMin", inputId:"td-prereformer-min", exportLabel:"Pre-ref Min (degC)", importLabels:["pre-ref min","prereformer min"] },
  { key:"methaneSlip", inputId:"td-methane-slip", exportLabel:"Methane Slip (%Vol)", importLabels:["methane slip","ch4 slip","ai2901"], plantTagId:"GJA.2041ai2901.pv" },
  { key:"psa1Og", inputId:"td-psa1-og", exportLabel:"PSA-1 Off Gas", importLabels:["psa-1 og","psa1 og","psa-1 off gas"], plantTagId:"GJA.2041fic2904.pv" },
  { key:"psa2Og", inputId:"td-psa2-og", exportLabel:"PSA-2 Off Gas", importLabels:["psa-2 og","psa2 og","psa-2 off gas"], plantTagId:"GJA.2041fic3009.pv" },
  { key:"naphthaFuel", inputId:"td-naphtha-fuel", exportLabel:"Naphtha Fuel (kg/h)", importLabels:["naphtha fuel","fi6301","fi6303a","fic6303a"], plantTagId:"GJA.2041fi6301.pv" },
  { key:"psa1TipP", inputId:"td-psa1-tip-p", exportLabel:"PSA-1 Off Gas Tip Pressure", importLabels:["psa-1 tip p","psa1 tip p","psa-1 off gas tip pressure"], plantTagId:"GJA.2041pi2501a.pv" },
  { key:"ngTipP", inputId:"td-ng-tip-p", exportLabel:"Natural Gas Tip Pressure", importLabels:["ng tip p","natural gas tip pressure"], plantTagId:"GJA.2041pi2504a.pv" },
  { key:"naphthaTipP", inputId:"td-naphtha-tip-p", exportLabel:"NG Fuel Flow (Nm3/h)", importLabels:["ng fuel flow","ng flow","fic6311","naphtha tip p","naphtha tip pressure"], plantTagId:"GJA.2041fic6311.pv" },
  { key:"tag2411", inputId:"td-tag-2411", exportLabel:"Pre reformer Inlet (degC)", importLabels:["pre reformer inlet","pre-reformer inlet","gja.2041tic2411","tag 2411","unknown"], plantTagId:"GJA.2041tic2411.pv" },
  { key:"ngFuelTemp", inputId:"td-ng-fuel-temp", exportLabel:"Pre-reformer Outlet (degC)", importLabels:["pre reformer outlet","pre-reformer outlet","ng fuel temp","ng fuel temperature"], plantTagId:"GJA.2041ti2412.pv" },
  { key:"combAirFlow", inputId:"td-comb-air-flow", exportLabel:"Combustion Air Flow (Nm3/h)", importLabels:["combustion air flow","comb air flow","fi-2301","fi2301"], plantTagId:"GJA.2041fi2301.pv" },
  { key:"procSteam", inputId:"td-proc-steam", exportLabel:"Process Steam Flow (kg/h)", importLabels:["process steam flow","steam to process","fic-2402","fic2402"], plantTagId:"GJA.2041fic2402.pv" },
  { key:"stackTemp", inputId:"td-stack-temp", exportLabel:"Stack Temp (degC)", importLabels:["stack temp","flue gas to chimney","ti-2302","ti2302"], plantTagId:"GJA.2041ti2302.pv" },
  { key:"combAirTemp", inputId:"td-comb-air-temp", exportLabel:"Comb. Air Inlet Temp (degC)", importLabels:["comb air inlet temp","combustion air inlet","tic-2308","tic2308"], plantTagId:"GJA.2041tic2308.pv" }
];
var TD_PLANT_SOURCE_STORAGE_KEY = "scadaPlantSourceMode";
var TD_PLANT_DEMO_TAG_PREFIX = "DEMO__";
var tdPlantSourceMode = loadTdPlantSourceMode();
var tdPlantDataRefreshTimer = null;
var tdPlantFetchInFlight = null;
var tdPlantLatestByTag = new Map();
var tdPlantRawRows = [];
var tdPlantSnapshotRows = [];
var tdPlantLastMappedCount = 0;
var tdPlantLastFetchTime = null;
var tdPlantLastExcelPush = null;
var tdPlantLastPhdTime = null;
var tdPlantLastErrorMessage = "";
var tdPlantPushBuckets = new Map();
var tdPlantPushHealthPct = null;
var tdPlantPushOkCount = 0;
var tdPlantPushMissedCount = 0;
var tdPlantMetaTickTimer = null;
var tdPlantControlsBound = false;
var tdPlantExcelHandle = null;
var tdPlantExcelTransientFile = null;
var TD_PLANT_EXCEL_PATH_STORAGE_KEY = "bms_excel_path";
var TD_PLANT_EXCEL_FILE_NAME_STORAGE_KEY = "bms_excel_file_name";
var TD_PLANT_EXCEL_HANDLE_DB_NAME = "bms_excel_handles";
var TD_PLANT_EXCEL_HANDLE_STORE_NAME = "handles";
var TD_PLANT_EXCEL_HANDLE_KEY = "td_plant_excel";
var TD_PLANT_EXCEL_FILE_NAME = "Data_website2.xlsm";
var TD_PLANT_DEMO_EXCEL_FILE_NAME = "Data_website_demo.xlsx";
var TD_DEMO_CURRENT_REPORT_FILE_NAME = "SCADA_DEMO_CURRENT.json";
var TD_DEMO_HISTORY_REPORT_FILE_NAME = "SCADA_DEMO_HISTORY.json";
var TD_LOCAL_EXCEL_HELPER_PORT = 8766;
var TD_LOCAL_EXCEL_HELPER_BASE_URLS = [
  "http://127.0.0.1:" + TD_LOCAL_EXCEL_HELPER_PORT,
  "http://localhost:" + TD_LOCAL_EXCEL_HELPER_PORT
];

function normalizeTdPlantSourceMode(raw){
  var mode = String(raw || "live").trim().toLowerCase();
  return mode === "demo" ? "demo" : "live";
}

function loadTdPlantSourceMode(){
  try{
    if(window.SCADA_PLANT_SOURCE_MODE){
      return normalizeTdPlantSourceMode(window.SCADA_PLANT_SOURCE_MODE);
    }
  }catch(e){}
  try{
    if(typeof getQueryParam === "function"){
      var qp = getQueryParam("plant_source");
      if(qp){
        var normalized = normalizeTdPlantSourceMode(qp);
        localStorage.setItem(TD_PLANT_SOURCE_STORAGE_KEY, normalized);
        return normalized;
      }
    }
  }catch(e){}
  try{
    return normalizeTdPlantSourceMode(localStorage.getItem(TD_PLANT_SOURCE_STORAGE_KEY));
  }catch(e){}
  return "live";
}

function getTdPlantSourceMode(){
  return normalizeTdPlantSourceMode(tdPlantSourceMode);
}

function isTdPlantDemoMode(){
  return getTdPlantSourceMode() === "demo";
}

function getTdPlantSourceLabel(){
  return isTdPlantDemoMode() ? "Demo" : "Live";
}

function getTdPlantCurrentExcelFileName(){
  return isTdPlantDemoMode() ? TD_PLANT_DEMO_EXCEL_FILE_NAME : TD_PLANT_EXCEL_FILE_NAME;
}

function getTdPlantOpenWorkbookLabel(){
  return isTdPlantDemoMode() ? "demo Excel workbook" : "update data workbook";
}

function getTdDemoReportsUrl(){
  return typeof SUPABASE_URL === "string" ? SUPABASE_URL : "";
}

function getTdDemoReportsKey(){
  if(typeof getSupabaseAnonKey === "function"){
    return getSupabaseAnonKey();
  }
  return typeof SUPABASE_ANON_KEY === "string" ? SUPABASE_ANON_KEY : "";
}

function buildTdDemoReportsHeaders(){
  var key = getTdDemoReportsKey();
  return {
    apikey: key,
    Authorization: "Bearer " + key,
    Accept: "application/json",
    "Cache-Control": "no-cache"
  };
}

function decodeTdDemoReportPayload(raw){
  try{
    var binary = atob(String(raw || ""));
    var bytes = new Uint8Array(binary.length);
    for(var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    var text = typeof TextDecoder === "function" ? new TextDecoder().decode(bytes) : binary;
    return JSON.parse(text);
  }catch(e){
    return null;
  }
}

async function fetchTdDemoRowsFromReports(fileName){
  var row = await fetchLatestServerReportViaRelay(fileName);
  if(!row){
    row = normalizeReportPayload(await scadaServerApiGetJson("/report/latest", {
      file_name: String(fileName || "").trim()
    }, 9000));
  }
  var payload = decodeTdDemoReportPayload(row && row.data_base64);
  return payload && Array.isArray(payload.rows) ? payload.rows : [];
}

async function fetchTdDemoCurrentRows(){
  return await fetchTdDemoRowsFromReports(TD_DEMO_CURRENT_REPORT_FILE_NAME);
}

async function fetchTdDemoHistoryRows(){
  try{
    return { rows: await fetchTdDemoRowsFromReports(TD_DEMO_HISTORY_REPORT_FILE_NAME), error: "" };
  }catch(err){
    return { rows: [], error: err && err.message ? err.message : "Demo history report is unavailable." };
  }
}

function getTdPlantSupabaseUrl(){
  return String(TD_PLANT_DATA_SUPABASE_URL || "").trim().replace(/\/+$/, "");
}

function getTdPlantSupabaseKey(){
  return String(TD_PLANT_DATA_SUPABASE_KEY || TD_PLANT_DATA_SUPABASE_DEFAULT_KEY || "").trim();
}

function buildTdPlantSupabaseHeaders(){
  var key = getTdPlantSupabaseKey();
  return {
    apikey: key,
    Authorization: "Bearer " + key,
    Accept: "application/json",
    "Cache-Control": "no-cache"
  };
}

function buildTdPlantRestUrl(pathAndQuery){
  return getTdPlantSupabaseUrl() + "/rest/v1/" + String(pathAndQuery || "");
}

function parseTdPlantFetchErrorMessage(payload, fallback){
  if(payload && typeof payload === "object"){
    if(payload.message) return String(payload.message);
    if(payload.error_description) return String(payload.error_description);
    if(payload.error) return String(payload.error);
    if(Array.isArray(payload.errors) && payload.errors.length && payload.errors[0] && payload.errors[0].message){
      return String(payload.errors[0].message);
    }
  }
  return String(fallback || "").trim();
}

async function fetchTdPlantDirectJson(pathAndQuery){
  var response = await fetch(buildTdPlantRestUrl(pathAndQuery), {
    method: "GET",
    cache: "no-store",
    headers: buildTdPlantSupabaseHeaders()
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
  if(Array.isArray(payload)) payload.forEach(applyTdNaphthaFlowOffset);
  return payload;
}

/* FI-6301 naphtha fuel tag reads 500 kg/h high: actual = tag - 500 */
var TD_NAPHTHA_FLOW_TAG = "GJA.2041fi6301.pv";
var TD_NAPHTHA_FLOW_OFFSET = 500;
function applyTdNaphthaFlowOffset(row){
  if(!row || row.__napOffset || String(row.tag_id || "").toLowerCase().indexOf(TD_NAPHTHA_FLOW_TAG.toLowerCase()) < 0) return;
  var v = Number(row.value);
  if(row.value === null || row.value === "" || !isFinite(v)) return;
  row.value = Math.round((v - TD_NAPHTHA_FLOW_OFFSET) * 100) / 100;
  row.__napOffset = true;
}

function getTdPlantSourceTagId(tagId){
  var raw = String(tagId || "").trim();
  if(!raw) return "";
  var clean = raw.indexOf(TD_PLANT_DEMO_TAG_PREFIX) === 0 ? raw.slice(TD_PLANT_DEMO_TAG_PREFIX.length) : raw;
  return isTdPlantDemoMode() ? (TD_PLANT_DEMO_TAG_PREFIX + clean) : clean;
}

function getTdPlantBindingTagId(binding){
  return getTdPlantSourceTagId(binding && binding.plantTagId);
}

function resetTdPlantImportCaches(){
  tdPlantLatestByTag = new Map();
  tdPlantRawRows = [];
  tdPlantSnapshotRows = [];
  tdPlantLastMappedCount = 0;
  tdPlantLastFetchTime = null;
  tdPlantLastExcelPush = null;
  tdPlantLastPhdTime = null;
  tdPlantLastErrorMessage = "";
  tdPlantPushBuckets = new Map();
  tdPlantPushHealthPct = null;
  tdPlantPushOkCount = 0;
  tdPlantPushMissedCount = 0;
}

function refreshTdPlantSourceUi(){
  var activeMode = getTdPlantSourceMode();
  document.querySelectorAll("[data-plant-source-option]").forEach(function(btn){
    var isActive = String(btn.getAttribute("data-plant-source-option") || "") === activeMode;
    btn.classList.toggle("is-active", isActive);
    btn.setAttribute("aria-pressed", isActive ? "true" : "false");
  });
  var openBtn = document.getElementById("td-plant-open-excel-btn");
  if(openBtn){
    openBtn.textContent = activeMode === "demo" ? "Open demo Excel" : "Update data";
    openBtn.title = activeMode === "demo"
      ? "Open the demo Excel workbook through the local helper running on this Mac"
      : "Open the dedicated Excel workbook with the local helper on this PC, or download it on any device";
  }
  var downloadBtn = document.getElementById("td-plant-download-btn");
  if(downloadBtn){
    downloadBtn.textContent = activeMode === "demo" ? "⬇ Download Live Excel" : "⬇ Download Excel";
  }
}

function setTdPlantSourceMode(mode, options){
  var opts = options || {};
  var nextMode = normalizeTdPlantSourceMode(mode);
  var changed = nextMode !== tdPlantSourceMode;
  tdPlantSourceMode = nextMode;
  try{
    localStorage.setItem(TD_PLANT_SOURCE_STORAGE_KEY, nextMode);
  }catch(e){}
  refreshTdPlantSourceUi();
  if(!changed && !opts.force) return;
  resetTdPlantImportCaches();
  updateTdPlantImportStats(new Map(), 0);
  refreshTdPlantLiveHealthState();
  if(typeof reformerDashState !== "undefined" && reformerDashState){
    reformerDashState.historyLoaded = false;
    reformerDashState.historyRows = [];
    reformerDashState.historyPoints = [];
    reformerDashState.historySynthetic = false;
    reformerDashState.historyMessage = "";
    reformerDashState.lastHistoryFetchAt = null;
  }
  if(isTdPlantRefreshTabActive()){
    refreshTdPlantImportNow(true).catch(function(){});
  }
  if(typeof refreshReformerDashboard === "function"){
    refreshReformerDashboard(true).catch(function(){});
  }
}
window.setTdPlantSourceMode = setTdPlantSourceMode;
var TD_PLANT_EXCEL_B64 = "UEsDBBQABgAIAAAAIQDfE5pPnQEAAL8FAAATAAgCW0NvbnRlbnRfVHlwZXNdLnhtbCCiBAIooAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACsVM1O4zAQvq/EO0S+otiFwwqtmnKAcgQk2AeY2tPG1LEtj1vat99JGqrdVWlA7SVx4sz3Mxl/49tN44o1JrLBV+JKjkSBXgdj/aISv18fyhtRUAZvwAWPldgiidvJxY/x6zYiFVztqRJ1zvGXUqRrbIBkiOh5Zx5SA5kf00JF0EtYoLoejX4qHXxGn8vcYojJ+B7nsHK5mG749U7JzHpR3O2+a6kqATE6qyGzULX2RjZUhvncapTrGTyn8IY6C3UQLKGjAbR/JZe9XMmVHSPVNtIle/qEod35XG5f98R9TtZg8QwpP0LDptTGqfeQlrMQlvI4SO8ZNxqdpBoxywZ0ClMPM4fcD7D+Q+ERpq6SVHe7+gLlf43ZtdwEvWr4D0qKCcF0YI2TrZNuPaAj85ig6q6nS+hgBggpbx3Smd3uQIeYa0hoXnLiA3V2AX9jD+gwCd5bCapfnN73HmiAV4PTdzWP5pmbv8c9xs9jysEQiQMn4fcFfIRAW11GBsKULe5j4NAh2zNyWp3sGNs4NGgOcKsufid/AAAA//8DAFBLAwQUAAYACAAAACEAtVUwI/QAAABMAgAACwAIAl9yZWxzLy5yZWxzIKIEAiigAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAKySTU/DMAyG70j8h8j31d2QEEJLd0FIuyFUfoBJ3A+1jaMkG92/JxwQVBqDA0d/vX78ytvdPI3qyCH24jSsixIUOyO2d62Gl/pxdQcqJnKWRnGs4cQRdtX11faZR0p5KHa9jyqruKihS8nfI0bT8USxEM8uVxoJE6UchhY9mYFaxk1Z3mL4rgHVQlPtrYawtzeg6pPPm3/XlqbpDT+IOUzs0pkVyHNiZ9mufMhsIfX5GlVTaDlpsGKecjoieV9kbMDzRJu/E/18LU6cyFIiNBL4Ms9HxyWg9X9atDTxy515xDcJw6vI8MmCix+o3gEAAP//AwBQSwMEFAAGAAgAAAAhACRcbkjeBAAAsg4AAA8AAAB4bC93b3JrYm9vay54bWysV1tP40YUfq/U/+BaPLQPxjO+2yKsfN2NRBLkGNhKSGiwJ8TCsdOxQ4LQ/veecRKIoa0ctijYmcv55jvnfGdmcvZlsyiEJ8rqvCoHIj5FokDLtMry8mEgXiWRZIlC3ZAyI0VV0oH4TGvxy/mvv5ytK/Z4X1WPAgCU9UCcN83SkeU6ndMFqU+rJS1hZFaxBWmgyR7keskoyeo5pc2ikBWEDHlB8lLcIjisD0Y1m+UpDap0taBlswVhtCAN0K/n+bLeoy3SPnALwh5XSymtFkuAuM+LvHluQUVhkTrDh7Ji5L4AtzdYFzYMPgb8YwQPZb8SDH1YapGnrKqrWXMK0PKW9Af/MZIx7oRg8zEG/ZA0mdGnnOfwlRUzPsnKeMUy3sAw+mk0DNJqteJA8D6Jpr9yU8Tzs1le0OutdAWyXI7JgmeqEIWC1E2Y5Q3NBqIJzWpNOx1stfRWeQGjim0pkEkQPN2avyiWatmhaUqmoSHJDrEluYHuS6FthUqkuZZnqT9E+fy1AC7ZgXkyz+ubXWWIQkZnZFU0CZTEnigsiRQVIY4AEnOLhrKSNNSvygYUvYvQz6q3xfbnFdSKENO/VjmjUKKgVIgaPEnqkPv6kjRzYcWKgeg7t1c1BPIWIR1rimHeBtW6LCqo1tsxXQuzqsgoE35X/rg9UD35WGJH6J6kPAQyxGDLc/v9fTyALnP22r5smADfh8EF5HdKniDboKlstxkMIZ1YvStT5uC7F1e3XUOLLAl5kS9pimtIXmggKXJdU1eCCBvI/AHOMMNJK7Jq5jshceiBqIFqPgyNyGY/gpGzyrM3Gi9o9yfx97vHfqxVDd8yr3O6rt8ExJvC5iYvs2o9ECWsgFPP3ea6HbzJs2bONYs0mLLt+0bzhzkwxrrJ7aC0OLOB+IJUbPuBpkuGqbmSFgW25LqqJ+m2Z6PI9FXbwC0j+YBSuzkDtfYtlG1BTfmGjeEU4O82yKLAHL4GG2a4TeLeDPSelzTjlQQgB60d1NV4eOe6d9dhPB1OxqIwz7OM8mNHPBdVBZ0qp6p4Jh/Y/RvIZRxO7/yLyTScJh0YHSv9AaLhRRLGHXvc3/pb6AbD8ddp197oDzAcQyC69I8gP3KTePi9s7jWf+1RGH8Ng461dYR1HPqTuGtuHLP6NBmOwu7q2D7C+cvJu7wr+hGBv4yHk27aFaQd4T54H467icNIOcL/aeImQ78rHOUIAknsjqcQg24INWT3C0IcJnduAvLxOhR6ZpBb+5Nx1LFV+yWP2wbhtOt6v8Bx08T9+olqbS0/6K2X2rkpbFqfKVJueu1eXHVzhHtlKJrEI3fsh1Mcq77WcXm7G/92Epyozsm3E2y+8+Nw94Q9OCVFyi8o8Gq3bhuEavM9m26ai7pp33AHyOHAwBpyTWRrEgpVXdIsW5EsTVUkXwuUUDfDIPR0fmLy677zf1x626uIs/8dwVnOCWsSRtJH+PUR05lHajjit0cM8D0k6+mWh1SgqEU4kjRsI8nzDE3Sg0jVTRz4oR69keXuzz555bTk1pqSZgWXKH5/atsOf0a73tfO2bZjd9x1bkMO7JcQ9531f02cgvcF7Tk5uu450R+PklHPuReg3Zuo72R35AVu//luHLt/JuH3/RLyPwZUbhPOn61M5b1Mzv8GAAD//wMAUEsDBBQABgAIAAAAIQAGhP5oJwEAALkDAAAaAAgBeGwvX3JlbHMvd29ya2Jvb2sueG1sLnJlbHMgogQBKKAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACsU0FOwzAQvCPxB8t34qRAhVCTHkBIvSEID3CdTWwaeyPbFPJ7rFQkqZSGSy6WdlaeGe+sN9sfXZMjWKfQpDSJYkrACCyUqVL6kb/cPFDiPDcFr9FASltwdJtdX23eoOY+XHJSNY4EFuNSKr1vHhlzQoLmLsIGTOiUaDX3obQVa7g48ArYKo7XzI45aHbGSXZFSu2uuKUkb5ug/D83lqUS8IziS4PxExLM+bYODyA5txX4lJ7qKHikbFp+taS8D2OBQb0rWXcmcx6SJT18oz04CeAHHz3kWNeZNbO+YEYrYdFh6SOBmp2imIrguOevFj9BjAwMWLRX5lIU90uOQfBaPEke1Ppl6KG5LO4WXUfJLRTv3obfNt7KMfxnhp19uOwXAAD//wMAUEsDBBQABgAIAAAAIQD5uuqIfQYAAPMXAAAYAAAAeGwvd29ya3NoZWV0cy9zaGVldDEueG1spFhbb6M4FH5faf8Di+ZhVttCzDWJkoxyIUmlbadqMjOPFSVOgwohC/QyWu1/3+NLwNh0NpmV2gDmO5/tz8fHhzP49JYm2gvOizjbD3VkdHQN76NsE+8fh/qX9fyyq2tFGe43YZLt8VD/jgv90+jXXwavWf5U7DAuNWDYF0N9V5aHvmkW0Q6nYWFkB7yHN9ssT8MSHvNHszjkONxQozQxrU7HM9Mw3uuMoZ+fwpFtt3GEZ1n0nOJ9yUhynIQljL/YxYfiyJZGp9ClYf70fLiMsvQAFA9xEpffKamupVH/6nGf5eFDAvN+Q04YaW85/Fnwbx+7oe1KT2kc5VmRbUsDmE02ZnX6PbNnhlHFpM7/JBrkmDl+ickC1lTWzw0JuRWXVZPZP0nmVWRErrz/HG+G+t8zJxjbnju5HPu+e+m4rnc5sTz7suvavu95cztwZv/oowH1k9tcA2fEN2EKa7Ai7oZ0czTYxLD6ZMZajrdDfYL6S+STF9Toa4xfC+FeK8OHFU5wVGIYANI14rsPWfZEgFfQ1CHdUQChDKMyfsFTnCRD/boH7v8X7QRuoQOz6kG8P/Y2p94Og97gbficlHfZ6xLHj7sSunVBA+JE/c33GS4i8F7o2LBcwhplCVDAr5bGsA1B+zR8o9fXeFPuwLprdF3X8bo+0DzgopzHhFPXoueizNJvHMW5GIvDWeD6P1igPzoWuB5ZXMP1OzaCoZ86FI+TwJWTuP75E/I5C1w5i+WfPRSIZ3Q+cD17PiZbJ+oCs7AMR4M8e9Vg38JCFIeQREGrD8Tt6wwLTLAzAiYmo8FWi0J6d/P528ffB+Z2NHgZOR7q9Ay/ZzmuBStu9dyB+QLOFnH7oMV+hv7b2ISxVgMGDxMHzBzUIM5V7uLoaZIx72qZiE18jE8btvXJ054Q8FAHZwTqAib/Muo0JzZlCLYhqFLHBmpS5qJi929JYgRvEU6mJHbvYeMa8+c9bF04B4zb5WyBS7JEH3W4v19+Xq31CxY/fvsw+WD34Qd5VUvwAVX3M7jX9Qt9DKdi+Ijhzk31i86FPsFwmMHzl5ur+7tgfb8eL/443s+C1bR6gMZ19bC+ug6qh6/jP78ElOD2LljdL4Px7OpmsaLvact1cLcIZvXz+m58s7r9vAq4d5AIVDmCrNdcblg0BKSaI6cp+pJBPPqydj3U7XWR062wDeeBNTx92Ql4qMOWrZYdfFX05ylDWDR20WVnDTCw9zwlUBFI2iXzFojX7HjRAvEldRiky6TrOX7PcOx2UWDrnC4KATdFsSRRGEIQhTWIokg6Bi2IegFp6Jm3QHqSKCrEkvbpkkGYKF27azj14Bt+AtH+dEkIuClJLTQd/JQhBElYgyiJpGKgIpAsSQtElqSlH0n7JYNwSayu0as5GpLAPjhdEgJuSiJt3ilDCJKwBlESScVARSiSqBBLEnbRApE6WjIIk6SHkPFOMCHfF6cenRMCbioibfspQwiKsAZREUnEQEUoiqgQS2JZtECksS0ZhCniOL5hv7NvSM55siQE3JRECnNThhAkYQ2iJHKKoSIUSVSIJcfXFogcXxmES9J1jfp9Y9sg+Cw9XRKKbmoi9TvlEEEU3iKqIs0naIFYcjhpw8jxpAVjyzGWY5gytt1BjiEc3U1xzsk+J4ilj+KBLM1hyiGiOMxIFEdSNOBGjQNKPpNbMLYUSRdtGCn6LDmGiVMr11RFSnF/mJNPEEE3XUZatSmHiKowI3HKkpQBN6JJMzuCq5Y6u7Gl0Llow8h5G8fw1MTq+O8ew4ikeCfHE4qWEjY5UecYUQqWRopSSPoF3KhxNikOotLYclRp45HDCsdwBzHs98LKWZksakll5VyWY0RlWrJMSc+AW/1YGpVHOZXbeCSPXHJMJc07xzIpV5zhNGpCi+SMljKSmgapd7AP4ZZ0VE5qudWPpVF5bCXmqhhHibliYtsxOrXnNSPLWXktUhNbJGe2HCNK05KWysktt2qkNpJ88xaM6jVqX0JGT5dqyXmY13iGsCmb0kj57Vl1Be4WE6jkkVhMy20s8+ctcCbWvsNA5CSoPyzlXPdoJ4IcRaIWJuEjj45g0cqkhGTOZNHPRVtViRUPWeXoALWF6zB/jPeFluAtLQaCfc6qhR2DHNDZgZQIackvK6HMd3zaQRkdQympY8Dib7OsPD6Q0mgevkLxXsv7pNqaX21owdSsyvWjfwEAAP//AwBQSwMEFAAGAAgAAAAhAPZgtEG4BwAAESIAABMAAAB4bC90aGVtZS90aGVtZTEueG1s7FrNjxu3Fb8HyP9AzF3WzOh7YTnQpzf27nrhlV3kSEmUhl7OcEBSuysUAQrn1EuBAmnRS4HeeiiKBmiABrnkjzFgI03/iDxyRprhioq9/kCSYncvM9TvPf7mvcfHN49z95OrmKELIiTlSdcL7vgeIsmMz2my7HpPJuNK20NS4WSOGU9I11sT6X1y7+OP7uIDFZGYIJBP5AHuepFS6UG1KmcwjOUdnpIEfltwEWMFt2JZnQt8CXpjVg19v1mNMU08lOAY1D5aLOiMoIlW6d3bKB8xuE2U1AMzJs60amJJGOz8PNAIuZYDJtAFZl0P5pnzywm5Uh5iWCr4oev55s+r3rtbxQe5EFN7ZEtyY/OXy+UC8/PQzCmW0+2k/ihs14OtfgNgahc3auv/rT4DwLMZPGnGpawzaDT9dphjS6Ds0qG70wpqNr6kv7bDOeg0+2Hd0m9Amf767jOOO6Nhw8IbUIZv7OB7ftjv1Cy8AWX45g6+Puq1wpGFN6CI0eR8F91stdvNHL2FLDg7dMI7zabfGubwAgXRsI0uPcWCJ2pfrMX4GRdjAGggw4omSK1TssAziOJeqrhEQypThtceSnHCJQz7YRBA6NX9cPtvLI4PCC5Ja17ARO4MaT5IzgRNVdd7AFq9EuTlN9+8eP71i+f/efHFFy+e/wsd0WWkMlWW3CFOlmW5H/7+x//99Xfov//+2w9f/smNl2X8q3/+/tW33/2UelhqhSle/vmrV19/9fIvf/j+H186tPcEnpbhExoTiU7IJXrMY3hAYwqbP5mKm0lMIkwtCRyBbofqkYos4MkaMxeuT2wTPhWQZVzA+6tnFtezSKwUdcz8MIot4DHnrM+F0wAP9VwlC09WydI9uViVcY8xvnDNPcCJ5eDRKoX0Sl0qBxGxaJ4ynCi8JAlRSP/GzwlxPN1nlFp2PaYzwSVfKPQZRX1MnSaZ0KkVSIXQIY3BL2sXQXC1ZZvjp6jPmeuph+TCRsKywMxBfkKYZcb7eKVw7FI5wTErG/wIq8hF8mwtZmXcSCrw9JIwjkZzIqVL5pGA5y05/SGGxOZ0+zFbxzZSKHru0nmEOS8jh/x8EOE4dXKmSVTGfirPIUQxOuXKBT/m9grR9+AHnOx191NKLHe/PhE8gQRXplQEiP5lJRy+vE+4vR7XbIGJK8v0RGxl156gzujor5ZWaB8RwvAlnhOCnnzqYNDnqWXzgvSDCLLKIXEF1gNsx6q+T4iEMknXNbsp8ohKK2TPyJLv4XO8vpZ41jiJsdin+QS8boXuVMBidFB4xGbnZeAJhfIP4sVplEcSdJSCe7RP62mErb1L30t3vK6F5b83WWOwLp/ddF2CDLmxDCT2N7bNBDNrgiJgJpiiI1e6BRHL/YWI3leN2Mopt7AXbeEGKIyseiemyeuKnxMsBL/8eWqfD1b1uBW/S72zL68cXqty9uF+hbXNEK+SUwLbyW7iui1tbksb7/++tNm3lm8LmtuC5ragcb2CfZCCpqhhoLwpWj2m8RPv7fssKGNnas3IkTStHwmvNfMxDJqelGlMbvuAaQSX+nlgAgu3FNjIIMHVb6iKziKcQn8oMF3MpcxVLyVKuYS2kRk2/VRyTbdpPq3iYz7P2p2mv+RnJpRYFeN+AxpP2Ti0qlSGbrbyQc1vQ92wXZpW64aAlr0JidJkNomag0RrM/gaErpz9n5YdBws2lr9xlU7pgBqW6/AezeCt/Wu16hnjKAjBzX6XPspc/XGu9o579XT+4zJyhEArcVdT3c0172Pp58uC7U38LRFwjglCyubhPGVKfBkBG/DeXSW++4/FXA39XWncKlFT5tisxoKGq32h/C1TiLXcgNLypmCJegS1ngIi85DM5x2vQX0jeEyTiF4pH73wmwJhy8zJbIV/zapJRVSDbGMMoubrJP5J6aKCMRo3PX082/DgSUmiWTkOrB0f6nkQr3gfmnkwOu2l8liQWaq7PfSiLZ0dgspPksWzl+N+NuDtSRfgbvPovklmrKVeIwhxBqtQHt3TiUcHwSZq+cUzsO2mayIv2s7U579rUOuIh9jlkY431LK2TyDmw1lS8fcbW1QusufGQy6a8LpUu+w77ztvn6v1pYr9sdOsWlaaUVvm+5s+uF2+RKrYhe1WGW5+3rO7WySHQSqc5t4972/RK2YzKKmGe/mYZ2081Gb2nusCEq7T3OP3babhNMSb7v1g9z1qNU7xKawNIFvDs7LZ9t8+gySxxBOEVcsO+1mCdyZ0jI9Fca3Uz5f55dMZokm87kuSrNU/pgsEJ1fdb3QVTnmh8d5NcASQJuaF1bYVtBZ7dmCerPLRbMFuxXOythr9aotvJXYHLNuhU1r0UVbXW1O1HWtbmbWDsue2qRhYym42rUitMkFhtI5O8zNci/kmSuVV9pwhVaCdr3f+o1efRA2BhW/3RhV6rW6X2k3erVKr9GoBaNG4A/74edAT0Vx0Mi+fBjDaRBb598/mPGdbyDizYHXnRmPq9x841A13jffQATh/m8gwJFAKxwF9bAXDiqDYdCs1MNhs9Ju1XqVQdgchj3YtJvj3uceujDgoD8cjseNsNIcAK7u9xqVXr82qDTbo344Dkb1oQ/gfPu5grcYnXNzW8Cl4XXvRwAAAP//AwBQSwMEFAAGAAgAAAAhAFGMgK+pAwAAyxIAAA0AAAB4bC9zdHlsZXMueG1s1Fjbbts4EH0vsP8g6F3RxZJrG5KKuI6AAm2wQLLAvtISZRPlRaDoVG7Rf98hJdlK0yZ2ajfZF1scDc+c4YyGQ8bvGkatOyxrInhi+xeebWGei4LwVWL/c5s5E9uqFeIFooLjxN7i2n6X/vUmrtWW4ps1xsoCCF4n9lqpaua6db7GDNUXosIc3pRCMqRgKFduXUmMilpPYtQNPG/sMkS43SLMWH4ICEPy86ZycsEqpMiSUKK2Bsu2WD77sOJCoiUFqo0fotxq/LEMrEb2Roz0gR1GcilqUaoLwHVFWZIcP6Q7dacuyvdIgPw8JD9yveCe7418JlLoSnxHdPjsNC4FV7WViw1XEEwgqpdg9pmLLzzTr7Sw1Urj+qt1hyhIfNtN41xQIS0FoYOVMxKOGG41LislausaSSm+aN0SMUK37btAC0zIO2VGIABa6Goy3V8NkwilO2qBZgGCNIYYKix5BgOre77dVsCBQ7q1MEbvCe2VRFs/iAYTXGMwjZdCFpDeu0XxwHQrS2OKSwVMJVmt9b8SFfwuhVKQA2lcELQSHFHtSz9jOBO+C/gEElutIYX7FSS8wA0uEnscGjLaRGfhIH3DxVA5SB0o94wP0m+dO9w3hguyYWf07gkD5/bvzLH7n3n3BN2HufnC/p09Ox9Nj9eWm0dH70W9e3Wxe4LQsZXzle0KL+zd2XPzN/zrNnfoUXJM6Y3e1P8tB11UGjelxTcsY+oDbOzQIevOpn+E7qR7bHuDdqB7hiFaiz2EHcGmejyu1ZQ7A/dmB8EhtHbTLVRVdHu9YUssM9Ohd13fsZR0k9lRajHnpt86PVqLfknJijPctrdpjPqhtRaSfIWw6I7W7FOm+2rK4xcZFvKEHo0ORzskhOGPcD+G8ARBiE66AONfo/2xkL49qUdwIj5hgjyC9sfWZ3qGGJnyBwVvUFXv1dRddbT0QTOxr3UVogMiyw2hivCf1FPALJp9hfb0p670md/U7p0VKNQFLtGGqtvdy8TeP38yZxv43Dutv8mdUAYisffPH/Xh0B9rG7hRH2s4zcG/tZEksb9dzd9OF1dZ4Ey8+cQJRzhyptF84UTh+/likU29wHv/fXDz8Bv3DuaiBKqZH85qCrcTsnO2I3+zlyX2YNDSN8UQaA+5T4Oxdxn5npONPN8Jx2jiTMajyMkiP1iMw/lVlEUD7tEz7yc81/fbmw5NPpopwjAlvI9VH6GhFIIEw0eccPtIuPtbqPQ/AAAA//8DAFBLAwQUAAYACAAAACEAmi6NMRsCAAA4BwAAFAAAAHhsL3NoYXJlZFN0cmluZ3MueG1slJVbj5pAGIbvm/Q/TEh6iQyI7iHIZlZndFsQMw426R3RWSWRQx3ctP++A1TdNc7QXjK8vN/p+Qbv6Ve2B2/8INIiHxl2DxqA5+tik+bbkREzYt4bQFRJvkn2Rc5Hxm8ujCf/8ydPiArIb3MxMnZVVT5alljveJaIXlHyXL55LQ5ZUsnHw9YS5YEnG7HjvMr2lgPh0MqSNDfAujjm1ci4k2GPefrzyMftgTswfE+kvlf506+o50DXfk3XjgsHvfLNsyrfs+q3HxVV6gyg3SVw9AIX3msFMgm7I4Zr62LUdTxAVxNEKvoQPugVwz7sJxpJWTfjrlPhdipsnSJJ5Ux07ZCC4U0BSzMuwcrK62l+m1ozen04R4sZmyFAaBSCmgaTmjZ0wLOKhQstwARIAp5s+bV2gqfj6zOGwwWmiMUUA0bRfBm+MIapSUgndepAJ4QbQGs21FISxBhM0bKtlGIS0RDTtmQiS7Y1abToqr0VtakdT6yrLaOYBZgB2bL3idaz6esSbRZE7ToP+zcYIEH0/cNMJgvd9NsdUwdZLBGICKl7zaJ/aPBlKzXTi3EAzqzKfDUJnhZY7SY3YRw65vTaZIUWEUUvP/DkEqsOLMtg8XMcIAr+A5zLRdENcKNtrgwNEoSYZ4Blk1UtaLyay0XttbJW4IvK4Hz3qL//24ZJs1GnKdd0usAcz1yNc3tp3XK25J/P/wMAAP//AwBQSwMEFAAGAAgAAAAhAFCJqBiRBAAAdRcAABgAAAB4bC9kcmF3aW5ncy9kcmF3aW5nMS54bWzsWFtv2zYUfh+w/8DxXTUlUb4hcmHL1lCgN9Tb0zAMjETFwihSoJjEadH/vkNSdpzUHeANTTrMfrApXs45/Pid84m+eLltBLrhuquVTHH4gmDEZaHKWl6l+Ndf8mCMUWeYLJlQkqf4jnf45ezHHy62pZ7edkuNwIDspvCY4o0x7XQw6IoNb1j3QrVcwmildMMMPOqrQanZLZhuxCAiZDjoWs1Z2W04N0s/gnt77B9Ya1gt8cxFZm5VxoWYy2KjNOJlbeZditllp8S14f2kSqvGTy+UmE0uBnZPtulMQONdVc3Ivts+uRGtbnfdtrnrs+MJGZN+BQy5Fc7qvSuj7l2G4XGfNA73Zvow9o77JY8dh8MkPOp5569rUcMKrVL8G/n9pzdMXjOxvpMFRoZvjajlnynucZE36/a97sN8e/Neo7pMcYKRZA1QYPFm/cfB+tkFm4KF153pW+ha1yn+lOfRIlnlNMihFVCyoMFiRSdBHsXjVTTKsygefgaPLBxOC6CBAQa+KnfHHw6/IEBTQ/idqsyLQjUDVVV1wXeEAjqFdOAI4IL9lBAypitCg5AO4yAkeQJxrLJgTJIRyWNKR/PkMx7MLgYu+t2v24Xngd34HgMLiJ1sGXIIT+eAYtNtpYFKbApRoS3kURSGCRwhRncAnOWEdeU8ocKOu9OC4QLGY0L7CRDLzlCrO/MzVw2yjRRrdS3LD7wwFrApu4E4fey7ebYbyF2XeS2AwPCgry4zodENEykmZEQyFwO4eDBNSHQL8UxIYqNhbYorwQw0mxbOvJNXGDFxBaWhMNr5lsp6cLuxvpes23gfzqzfZlMbrpGomxTDzuDTAy2kA6GqYCN+B8epMwkj4EsEXBmORwHNaRJMRmQckHCymAwJndBl7qlDp5u6LLl8XUu+pw49mTqkp85pUDzE2xY9vkecFQWXJnSQdRtWcg9SCLzcn8NuhSPfA2OnIhse4vB1Tnu2Wg535k5wexhCfuAVpAyQMvLB/st9OIPWcgU02dvugThu2zO5n3/PkP1i8neB9SnsOAUrnGclzX5xU0vlmetk6f6EBJxO79nP79O7h8aiZLYLVd5Zk5fwC3UQhNK8g69KKKBKIeoWIxCYj4/7tBGZsnkH2eMkyOePyxrRmbVF36eQNQ41pE8y4fMH6g6baugVzMowl8GrtyDDHyFRLX3QJTQ8Jl/NeCi68Ok3eMAtyH8wbO2bGUK+jCOrA7YQQgW34+677eHYYeBKXwe9TiRFDexeMsN2RfGB4D6RBke+Hj+WQhpGo2Q/9C00OD7uOEyS5Kjn4xq8Nkyb+bVRJ8nw8FCGnQm3vFeX70yFKYmjCaXzYBHnebAYQTUPswkNllmWRVG0ossRfSIV9u9Uzy3DC6uzvuqcZfiLN7izDJ9lGBTcS41/Q/lfyLAr48hKQfAflWL6XFJ8L/QP7uEnS7FqT1bi0UMlVu13LMSj+XK1mEd5sKRxFCxXKxKMh0kWwJV4Fc+Hcbig0RMJ8TiMnv0+nB3eSs9CfBbi830Yn+/DCK2Nar+VDru3GvuP+ewvAAAA//8DAFBLAwQUAAYACAAAACEAolr/O+BvAAAAEAEAEQAAAHhsL3ZiYVByb2plY3QuYmlu7H0PcFTHmWfP0wCDEGSQMZaxDM8Ym4HIZACZyES2B0mAYEGMkbBl4sQzQoNnjP6MpREIQjaD0aVUu9yt4uOyqpyTU3ZTKV2dq1bZTTm6u1RK2colSs57q1y5trR7ro3ideW0db49rSup0sY+5n6/ft1Prac3Qnbi2rpUnmj6e7/++t/X3V//ed+bN/WXG2e++o0tPxWe6zFRIm4V1orVBm6BDuj7sBD6/lahUNDw74LA7W+v/08k8H9RTrYx2zAIfxXcObg2ha2FXwq3G64Mbj3cBriPwKELiI1w5XB3KP474W+GuwuuAu5uuC1w98BVwt0LtxVuG5wNdx/cdrj74XbAPQD3INxOuAjcLrg1cDG4KriH4PbAfQwuCrcXbh/cfrhquIfhDsB9HK4G7hG4g3CfgKuFexTuMbjH4UJwh+Dq4OrhGuAOwx2BOwrXCHcM7jjc78CdgDsJ1wR3Ci4O9wTcabhmuBa4M3BPwj0F1wr3NNxZuE/CPQP3KbhPwz0LR5knlf8Z+ClFn4d/FS4Nl4F7Hu4CXAdcJ1wXXDdcAu4FuB4VLwe/D+4i3CW4frjLcFfg2hUP8+TFds8DO42UukUObXEY6eaQFmOs/NqMHqO7OvvFclf0H1of+NZ33giUgGmCHQnXk5A+2+CDXiFoJJ0/+6/fpfPVvsnTAilnRC/aqxt1v4B+T3lQ2iu7tggrwPw5TuivJNY6MH2fAwfXs/hrRivE4bMfv98rDC1sqpqVxr+phEV9Tj3ONtHjn/qAY47jQ49/lnm58c9+tQk8HP+kbzf+yWOD93bjn3zUPR+F4/jnPcc//Sj8YuNf93NTNr+ll0qg50weUuRFX9PU0Gx5Xo5fIrUt7y38sfM+zWkB1z+pJcJfs8uQn90G1z8q/4cqoWPsQgxnN8J1Wfk/Vul8gVMProDi+3uqf1wvcDrA9dfKX6vwH0s0iPHPPhwQ/1HF/6ny16pysc467RDmBc4Se1UYtS/jPm3wahlZolSiJYnrqFlAlCTWMiPU/pjyf1P7kyUqAnepOj6l/H74FY6y6N/59q2dZYWDtVB2TVWFYFXhF5TpPQFxjyV2358rSC9buKcEdx3OXbpwTxB37c5dwvGeKdyzSuw+cqLw6dVik3gre6Wwb4PIFbKFjkK60F5IFJ4pHAiJE4WqQlnh7VviIxeuFP7nL9jLflD5r6Ghfl4YKBNbwwG0yKrfgeZ9IniiULoGWuzn/AugXKUhrFF+sRZ67b3zlYUHdtYWHrhnrQAbwt69WVZ4IDh76771lVjghGZvrW8vWSe2zN46sFpliVRvFYT93nlEk4ks4g4FJTeV5x1yhqe+vAkZ7ZB6E/2cywCpM2Unw39cf2gkVwiILFwHXBquHS4B9wzc7K0SFMESVXBlcG/fssRriMk1AfL71M75WzsrCgcbC2WiqaYQrCn8giuXe9Z75b9hkfw/AlG3GqIOuaKGkFsLNYWKwrwWMjv+DyqxllhTGnYyFXc89QSpoBhAOYrXkTramTkE0l9cx1bUpQauAm4edUJTYtlYLf0A/LgQn2PslY+rqOWvv1hoR+0szI5MOSZrEBEB1asx7yWC4mqw0s2TXNdkHSSL2Hr/DnFIcVMHQEcG7UXcZKa+xIWFmayAiAVvFabRMxKoSgjcthMucdbuGRe/XfmDi/KiSg1C+k4J5RSOEnEtpy+VERfT/17SVJBcKRZhMtcfXEO/3wvrjwB7C0vGMqwkPvcK/0YxNmP9lcJfTs7k7z//DcifE8iS+i+TFNcpSaejYj3fjbVxH9bWqQ9UAtafEw4ns5XWn2uZuhecAprypxZ9vxfzN8fLSuI/B6YIhYBr/dWjHd1tyY77At9rzibPBV46kgx19KbK2ut7UslwLtnWcee2eE/Kbk+d60iK1cfaN4r/0NLTt77ucH821N2b2lTZkurMio5kLtWQ6smsvmjteKmurzfX3VmWuRJsKOGa9iQ2VU4ZmaPTRwoFZwz+RN2XvY9R/+HMu3mMV0t88oTTigHRHHapm7plrdqwKq9V2+hSgy61yaUqXIq6hfW2aqk3HGqHS0Vcqsqloi5V7VI1LlXrUjGXGnCpBpc64VJxl2pxqVZFPSKS+KsWAUwW2KCexjJvNzbj50UgvAjYi5WTh2evF0iJQLmKtFemshfb8uhSsBojzcNZDb5Hlua5X/xknzxm+AAjA1Fu/SggtgZEfq3cyss0QFeC4NZe49xmk6YaG1M0Ffq4ojkspxV9AD5WHJKfdKOiY4QUze3KhKIrQM8pmuvWEPdayMuGF1U084ormmXIKrocdL+imf6Qonl8MaVoTvxh7t2QJsvZqmjWb0jRINHY6Hr5kNzqTS/B18ojjxniAyGZToRzC+g34GGGlDTrEqOuQ14LaTpxW4mDn1plRNGs77iiKZMZAw+zouDnmr5G0dTICQMfUnSU6SiabTdL2qcMIS4NkSaPIeKKplpOGHSWtCeuWRfKLa94eGw0qWjiIc5xRtzt10LoM2UiLvFQkF4r/7sWCm5CF094+Bk3huB+g39c8ZdjCTHh0KEqtMa0wktx4BaiuD1lrgFUoXAuK+Okke8+rGWHFL0J9KSiN4t1YsalS8W8onfgsCzM+dOTfh2gGok79cqTvhYORrFIG5Q08bVi3KFDmzFKJxS9FQvdaUWXoYXnFR3CwWCIm7trobJKHAiGFf0gDtOiig5jo9/q0lUiregQDhz7HRpDKCTyii5HvoOKDmE1OeLQQfKMkvap15jEnXrNS/5wsJaHdewskCHrFXNoWa9GRbNeCUWzXnlFs15DDl1mo17Dima9xhXNes24dJWYUzTrJc9Ur4VkvUI8FgNNeYYVzXpFHFrWK0rar70krtpL8oeDDdDpgyou6zWl0tyE9KdJBzYH0ImhoW6ix70FYBCa5Sn0jhTcSXWiRwX27neae6lH7icP3KugnSlcT46FgjM1ff7k9x/70bt/fGrg4v95d8PmP375bqn0oBMRC9cRx1v4n6m/8c5ffib+T2fr/2DLX7z1b5+//FAYGNURVQaHoJ7yAwEODN71ww95o3mzdubblaw/OPv+814jqNDt1h8Htmthbwm5lKPcEfs2mFrZCPGl0oX1zErXGk4M3eQBnIFHxWfg+LcPrgYK7xGczjtIdBFVr9CFUM1Fvxoq6LOykanUAoE82tzKO+d3XG1FKBescXWH0a3E+3vhHlAdolH5xK3rTnzuvdIyohOL5OL4ZTL+iyNbLeKMNSzbwaGL8ZOXpS3buKnElrvDkoSXl/dDCJu91S1mVb5XMZVukBPUTXlslbm+uYRpcfW7TtWR93IpgTiJgQoZfgUYd7KyKjLfrRJ3dqRLdz/jGDvzty64dc0HA5gA1iHnm/IRXrF0tWxGkQfrxXsud+jrOmge0w8pHr8wjTVCsQyjXHPwiYVAL8e/kjAuoTTfaWtLyVkrblWWNFmfthosKgruwxPgyTE/cNpKgMS5tMr64Fxmdfjgo8DTPvgE8HYffGX7f6dALI8NeXCIsi+Y5awBXuuDx4FX+eBp4JU+eB54mQ9O+b2Hju/Nl/jbRfBZ4GuNcpKXEwf95a7ECvpJFmOEaUwpf1b5t0t7ufBWIw32kxb0E7vkSS6i5bKf8h8Ej18/GQHu10/Ggfv1E5bDr59wLmtFmFfOFcAbffAo8BofvBF4xAdPAK/wwVkeThZ+7TvvaV/ycrvCM37jWb+gPtDypcw0rXUE702c91mOPzXeqCJjgvsIrNCDV4M6/mI/BA6eM3/5S7MXoB53qL3keexG+bcbk8UB/LXhqKYGk43vxhV70MU7WWw1b7uT3ee38/Tfy/oV6uOLCtWGTe9P5JwgxcRd2a9ycQ97t9h+rQwdlataXHlnjRcmfS0SjAb65aN2rl3LsJ6Ue1KsISsxqbayIMBxRC5Fy3UjJy45wYAnCHzc4Qntw8NsuW9V+LzCS4XtPCOU6VgijL4RxN7Hwgqtgv1kyZ7IErbCuUeOSNopM5WxuGYHX8eD8LSknTLHuNhDvqtRZio2p8yW3M/qvBI++1aKQHY+owy8DwSyanrhOvGLQXZgPnx/J8ip6utY/ZbiIdYGuE1wm+FexTLmcfupQ6ebjjUdPWgf6st1P9R7ueucfSnT0WE3t5yK25nz9uXuPvtcB8697MP951Ide2xx2toI+fD/V7GUaUnjqCzZm27rTva0O1HP96RSV1J2d5edQ2BHsjdnM91Uu30x2dGX6t2zEH+viDc2IH4u6URtOtVi92Vxn7L7unKZDidTO9Nr96S6s6muVPselHxxGbaJQziuYzl7+xRxKdmVs3PdTsEflzG2lNjirLUOZa4QdSeb7WbW9A/telm1p5I9XZmu53bgVKIEhhgV4KWrLFklXpa961vBnWJzyQzihoWdbOvuQfKomxQM5dzOqQFynkF/3SuQairZhYpIpt5z6VR7Xweqf6qrJdOZsp/vbrPbUue7UVgmgIzFD6EpZpCOLZqsV7A5eQU03Q7xaZSIpUYv6etNN3VfElPiW+BrsOpipSWOghHihxgmI+B3QiLiiFT0NKLANAW8G35e9gtn8TYDxRMV9ulUZ6ar3e7rTfVQXL25JCrm9IF0qss+n+lImbJ3+hOntK9j66j7U1j2pTsXpCqjOa11n6etdon6jsy5C/bTh5sXMpQ9T7ZHprMz1Z5B63dcXmjnV6FenFhNpxYiZXJ2Z7KrL9nRcRldLIcKRI6i33XZbX25XHfXLic+W71Ftvpms9WbZUWZ5eMLbc52dNrdlu3O+0PCmTIpxxnUm3Kchs8RN6V8TBvdfyYO5XI9GeQtUvaTdc82JTtBPGpvb0nD1uKp7p4Lbd3d4Qvb15eW3qhL9gasG9HPRKPRfdF4zd5HHhLhaEmofo3YZJUHdkSj1Qc+e02fUgemwvqUuiOoT6lzIX1K3T6kT6nFN0L6lLobjM4pdYdQp9QXS6xydUqdOSBPqeP5inyl3Rzqa7P/xReerUudt9Ef6zvyNZF6kcRg7bAP9Qq7rrubXTm8a32pDXOhTGfYTnb1BsqOdeWiqedSPdfXXVv7qC1O9j5X190f2e7qE6EVitAaRWiVklc65Vp1CKNbVO/Zbj+Yty+21fecOL82uPXZkj2B2s8H8v8LakVovRK4vlspFaG1SpRq5VrlRMPFZJRK5ffvOn1nvLG8IXZnLlmyCXokTEVyrRFqJJjpqN8l+3FeKZFMVSN0hlXb2xe0LsUcZVEfezy0vcr+wo6LbU+nEr1N3fZHsXM/BhF2JnOZ7q6qvL1dKo5rLcE/tOsu2FQaQxi824OZY+f/PP35R8WGiY9AHXb94Im7gxcftQMvijM77WQ/tEXsfozr9uulhz/z4p+t+tTOibsn8vkGq7U35qiG/FOnQlANsf9BzbC1re4PXqzOb19TeaoLNko9Pd09GKcDvX0TpU2p/tzRNbFD2SwGkXVgzzeCd0AhTNR+985m8Wo+2RHZW2VH8+LPd8Ueo7KYWBM7UVllB//zf4n8rOxod0uo2442l6Hv5xJ9vXXJnonO2TWH8xj/x86vL/2p+GqsbX3p+tJ97adijx+PDFTtFFs6M2JN3yC0w7VHoBtmIn9X/6nYHqgF+3ORI/eX/2RbOpB+sPbF0P1N932uPXVfcHt9frcc22vW3GG98EdH5HDel0l8suPytnMNa5tOBXauVeM2zoGb6MyNbIuUHxXZLtsew6j93q492862HetK/MuNZ79lV49Efrrp8amn7Tb7fz/9ua/+3qGPBSp/uvrvquIHv8uTyg948fxHbkWr8VTqLSSShhJtA/0JuD+B4yKA7t3v/CNs15Y//3GWgcfbK/8++yd/2vT15MkffzFaf4+9gvOf+lW9Xz41G6n/d18Jf/f1977cFkaOKzj/uV2lV37+89vnT/88z5+s2mfQqdiOVm3CpbiAcLC0S3W4VNalci7V71JXXSrvUjdcasilbrrUsEu97FIjLvU1lxp1qVdcasylvulS4y71bZeacKnvudSkS73mUlMu9bpLTbvUGy4141JvudSsS73tUnMu9XOXmnep91zKGbrLne/xlO+Dn+9pG4FAIIZnPswtDq2ShuN2xbt/1OPawYPycZ3eKzrnZwPUSfKxXAV8hnnPz4jxnIuqhLQ+P7NxX7Zxawm3Qcvn64TrfNfi+By7V1k0v3TrkBrrww0Ht2l5ON6n4bcNf99iviw0+fiswS/vtuEfST5m4vBt8OVjusyDWwXy3qva8V6ky/NQ7Tfi7JyP4/hojPxsBeZbtvE1i/Wn/Qv/13WUkOa5FXNxnpXF8beP9YdetgcuWGHw9at21PHsgf8mcdq3zMkWctKWj+bAlBj4KxnOcyjaDTPeA/hLDExLnAcDGq9HeGLgbyTO8ymNr5H4GxL/uYGzfRMDfytxnltpfuL2wJsSnwbOcyp96XLZA6tlP2lAOM/5tEwWwkMyvAbhkz7xyzbWSXkWO4+VfdGQ51UrgN60Vryo5JkYaJTlO2/0U555JwaOS5zni7r/Uu5lG5+U+WELntBl1f1J308b+eUtS+b3+yq/so1lsv+XLBPfTHcA2y48kMLpsdP+urzmuGK5dHmX4hvcccj2Y9pOPdplPYLLlCNYoE2Dcw1aQTwtWy++5tbjhIy/apn4myAHnu0xhRvWKrwJ8AnxDTFgcTCyfTkOOBr1M4ZR8L6IsDH4metpi/olbIQzHYbzfNIcBzNq97kK7bbQ33tk+/G8jufPrHdItmtO4vq8jjjzSQxclfhfoZ+Z5/2Jgd+V+GvAdTqMkxgYkPi31TkeMQf/PYmPGOPAwW9I/GUjHdk3B/6VxIcNnPkkBoYk/kWjPONIqGrjS1Luq0VJgunq9tH5y75YiEmFw3oMWauFjb+3xSvyYSPlw3Qod8qD8WwopzzkSjlkrt905a7DY4vCvyjDNxnxaTqwEH9YhlcgnO3B9PMqPCzT75HhlUb8ERVO3gyeH+l5RfcL1slGmCOXL0m56PNixmE/Sgx8ReI8F+b5OHFeiYE/kjjPf3X7Mb0ZKmVc5vOuGsiGeYb53BOXKVvzeRflV4MpaRgyWyNKEl5efT/8S/R/qf8LhZvWGvCuEWUBpx2Yv7cdRsFLOTYiZ792oEkEw21kkLm+tB1mVTjzz1xf2g40o2B81itzfWk7RBaFL7SD7ge6HUpk/xxb0g7Mt2rjuOyfoWXkEkX/HEFebI9hPC2iPr4j8IrUC5RrDOmY/ZPmGQvlLl4ulo/xeZnPIeVRrGpNb1u9OLLdff6YgGw4ZjDkFp2pM04CHaBiEx7Aw2yB7aPT8abXNvSgXEeMu3zOWzJL+XZLPrkOk+lRqkvzbRuOSj6qOGddsroIX7Xk4zrD4aN0/dI7KPnY/R2+dUX4Jj3rofW+fJQLbYnj8BpZSJicDKINIvDZZmwProX6EaTHk+knEI6zcDGt2i2Bgo2BrlD9lLx5daBMegTpTMLNedKbwtqAR9kTWHORj2YhwwYPj86Jtyo/C38Ibkzd88jdr3y/boxWJ1nkFRHpXATl+9jHOruv9PV1X7rUfv7yCy9czGYup3IX9vT2ZZNtyd7UnnPdzvOjKZG6PAX+c5lTmePHzlw5trcpc6z3WNfph8/VHztw7EK29cn644/sSV0+nj23/ySZrrS31qWf7jxy5WwzGY93nM2AsXPvxVTXk3vb9rfvP3v07MPnWo/sO3e04+Gzrad7jmUuZc51PtILfvAd6WvbV505UX88+3TrE5lTzx/e33TliX0nW87sb3r+Qu+xziermfHJ5w89fLLh8MMnW87tO9Ua3dP8QvOh7vil/ufimQPnnux5OnXsifqa/rpUW9uTx5rOHk7GLz3U3f5U+wtn4qpe7D8TYZihiJ9ZscA/WL+0bkEj4A0jmMhkUV/qef28kzqBzwvBLp/78t4GTZ/8xBNF+Kn//dJpKRROmfgQ0uHYWI33nJjeCO5b4Tcgvs5vEPe6HNUGTn6N7yiCb/LgQzD0YX50vEZwPwv/Dc/zQZ3uZBF83MDZZzX/qIHTRFHjXG/o+pj8g0Xw/iJ4ugjeauAzXLerdmsBzrkvASiKcTCh6n+nqv8U7itAx8E3Dpp8vIjzqsH4oazuVngj7slzAvzmc3Fdz0YPTr0QBj+fQ+v6U20xHeYbA39UpckspkHzSqt8d6p8+xV/LfgTPvzDih/nePIaVfzV4B9S/KyHTn9S8T+i+ImzPFHwT/ikzzZj/EfhwnAzKNgU/Crwc/zYoBmu5RBZhC/0jx1FcLsIXlkEryiCbzJwVk2XJ2zg5rgu8+Csp6nHeR8x5gPe6ytcBDd5fl10fKMzX1DunEP4uOy0xV5VKHCfRXwYOPfpul/STkDXn3YKuv9l0QHnkV4M8oE+8h2Xpv5hHfz0j4mb+idSjvkGjv3E1D9me3D/r8tDvFXxc5+vcbM/vWXgD1qvWIOK//VF/Avl/J6BM71xxf9ND67r9TUPTnnyvOqmD049MlSkP90oglPP6XHC9tH5DhTpxzSL0/ymnK8a+LTRvtSXmp+m2Dr9XJF0skXwjiI49a47zrEudedFAzfbN+HB2Rc5rmjT0q/WTKzXpNqvjwIbUrhpB0RbGtrHfBhjimmObsZYwGQwfD90GsZPg9VktVk11kHrirQrg32unDfMdQH7td+6gPgk0uL8ba4LTP640e9HjHRiBm7yR4vge4DL8y6kofONgTbtf8x05o1+bOKzHnwUbcvwPVbUylsHrM9bg64cIsCnDX7mp+XAcWiWx4bcOH7hySsKgun+91uFbZqPAfm7NJ8z7tkOHHdcX+j+Zuprjl8/fKwI/koRnOsUM50xtBvL95LlrMOm8BYdd0gszzhwjlNz/WeOrwV9ZawXPfw1qCfT53rEL50GD55W/NVF+Hd4cJaT6W/y4OzjbIf9an3Je3N+m8AGTo+taUXPKZ/nKAzjeQt9Hip/GOOwEQuPPFwCjvWokWcOC+d07Ce6fto+lnXilUUch3bkquvLklIejDcLf4cVsThvsN24ZyU+xfhSPs76hfy6XXmurdvJxE37PRM37fdM3LTfixnpm/Z7Jr93/LKcHHecL/W8rutFnw2i+zHT97avX3vx3CeyBeMMgmM4z3Ho8+zow2hf5pWAi9HH/iuKdZONnPQ5D6uh25frF9ZHt28ccfzb1xmnTI96+1VrnKt+2X5cXxPn+T3P03U7Uj5zLAd8c91DOVaAn368SH+IFekPUU/68Xuc9O0i/OEiOAXv19/mPPo2XOkYPM149Lbut1NF8IkiOPWmX74jBk59odPnusdvH8f1ih/OdYaJZ1F+yp/rAz/+eBE8ZuD9TAPjmO0VNXD2pymVvm3iEK65DzDXnRqHenTLM2LUdw7zgOYfVP0qC3/GwFkOV/5F8AkDZ/0n8S4g430buB6/HOc6nVc86cxsX9izg02O0xnUleN1EgPkZYOf4TqdG0Xwq0XwDg9uo5ws7zNF+E8UwWuL4FUePK/SryzCX1YEf++9xfsHXd+3PXjrNmf+fqMI/2tF8G97cK2fxoHr9jLlPFokneEi+GARvL8Invbg46gX26W1CH9jEbymCB7x4BW2k35FEf5QEXz+Xf92mfXgjUif/X+6CP+kB+9X/ONF+Ec9+LQq/3AR/sEieH8RPO3Ba+5T8i/C31gErymCRzz4sEq/ogh/qAg+/8si8vfg8yr96SL8k0Xw8SL4qAfX42XYg1NfmevPYusNPq8xwyah/z6MtYnUn0h7Dq4Ra4CaB7E/xfokvML1CePrtQr1AePzPR7z4sKEuA3cPIcx9QfPi/3mJXO9qdPn+0bmelPjE8B5Puynn7hOMXGWZwj8H5ZMP2i6NTvU3IbzlznsAxqs71uTlnPSRTnzXIaGyB1F5PVMEfyEB59BPtQ/lK/fOa5Xvnp+MdfzlHsF5MhnRzz/8pM714F+eGURnPsCP36eo/nhXE/64WVFcO4v/Pi5v/DD2UH8cNrp+OE8Z/DDzXMGyo3tSPmb5wnE2W8GcQZBPwrZOhcErC7i+uJzc/O+GB7G871ZNUiZkn4/qd/ql89il6bB3xrk5byf9BM39w9A8K0ep5iBABd4zMxWBR/DQTvvqYzpCzUg+eBE3ovA6FgxC/vmdCqWyu2laf1sXTDZa+Wkaf3EvmjNvuhDwg6GNtTDsr7Ssay3Pot3bvhe+xweMPH9G77XHuZDDtB8r9126DK+1x5RNN9rb1Q032vPunSVyCua77XzoRLT4VtLw4rme+d8uOSkf4fgwxXnXZ+QfAiz6L32a9HggcDnxSR49DtAsnd43n2n+KVcgDeCDoXxH2gbXlzRxLOK1vz69xvGiePdpip4E5InFGSx5hROWv7iHX7/IA0yvJH8keDP4PWDdsqGzUs5gCJlc/KyRFrxNLA8pJHvHvxoKA+i+fsKp3FMOCvpaLA88BURu2Oh7q0YAMv9dsURBCfAo/PioR3Tx68WiLElcVUd5fv/c2B8D93wdfh8DE5pfnU33m8561hhs6+++53rMkTPYn7v/wcRk8J6/1cYUZgyznRhnrIwgBe/788pc9nLyX4l7/vXLjPHFZ//WMFf15VHbfCi3M1CoQMUZFuLfaqs4WPG+/kDSqRWLdcBrLz5G0S0f3KwCpeqdCnbpXa4VMSlqlwq6lLVLlWjKOM3BThZytwMLOxiC6FxH8wN/ZLfLxhw+nFSlvJljXzzXcgDUvOWxaoddEt/w6WGXOq39t5W7XuuNBz5aXtvxzKZlkeBQBproDeHIlYec2MMSKOMw9P5pXY8bw5XWXG0Fs/WHDseZ4SwBfU4If3m8B5rFOlRczp8zq8GL+XbZ02Bj2rA4eNTTL98D1iT4OH07fBxtebHV2PNg4mqxeErLcIH+2ysB6joHD6ONr/0fiTXBiy3w+dvn10qsh14j+pZbZ+9WmBexrR8L0r8AOLOYIrnta78NYvrc1wJ/mfKTN+X3Tru4iyR1w6bcXg+OrGwHHJ/F4P22Azn+ndmUXhQloP22AznulDbS8vCwB6bONd/i/G/kbhpj+3wvyHxn2Odt5j/b61R5GvaY5Of9thMn+s82pbr6170JMqH9tiTiMfnH3x+vTQ8JH//ogbhzgmvw6Hjryuvs3iejCSKypVGYlreGAdL7LF1GHu+zp/2zX74uvInrSzyQ1F98+NPHU0bv8fBp2K0N9T22OvKy0rmER//fOOPYnlWuSj+UntslmsznF95uU9YjG9wfncEuLbHZh3XlcMeG4MZ/5aRm9PnHTkstsdeV37CGsPgxT/f+Pkwn0VdEP1qkcHeYtpjZ66fd/ojZK7tbofBS3trXrTHZr5hI5z3Opz22OTneJiiUlIXzQPZrxIDPTI+92vcj+jwxEBO4vr5ywJ+VeJ+9tjM188em7ifPXYIQuH5+eLxcUOmb9pjM+8E7LEpo2G1b1ooz5DkN+2xGfbR8pcsPqfDvwTvnbZZqF+Iy7/CBTGHMjiaXNtj31jFQZK5/rsWl4vUevr5SxiJ5V2533TlrsOji8K/KMNNe+z4ovBhR75IX9tjZxeFO+3CtYtp56vzTwx8Scbn8/bF7fYViWeBL7G3RvrUeyb/R8tftqawvsQ/XzlN4XnvyC8viAowMB5Hh2MvvSAnoqacaK+9nJxaF4UvlVP/ovClchpeFH47OY1Z5PfK6aPl41JOmAp96x3GeXsU/SMMBqfeIfl7QXcEbqjfKfpP7rj0a583h3ZY/Om7EOxtnfWC3qp61gGwS2b/5E/LOXz+dslvDu22uC2Ou+sPf7vkN2GX3A++hfWHv13ym8PV1gj4+IzXmbedWnrHypvDB605gAvrCn+75DeHJy2e7/By0vO3S2Yd2F/irDMKybUI11Vca9DmOgqa45Z10GPW9ClTzgtcE/Fi3+U6yrRL5ryj44yAZxJuzpMe1xicD6mbeVnXy6X+pxSWs0unfXAu23vw9vbBThloH3w83Xb0N8c+2LFL9mub94u10uYTbhJrAcaNgP5V0+VPGeo0nF+9Ms9FneebM+Axz0XJz3NL/vSheS6qcdoem+eiGqdvnotqPIZ6mOeiYfQvpt+PdMxzUXZh4lnwm+ei1KXEB4HbSFSfE2p8BLh5Lqpx/rSieS6q8Sngfueis5S/kT7HAfPlzy/6nYtW0Abbh5823n7noo08QvPhTwD3Oxel/PzORYl7z0VZTl5+56IywPhvEuN8xtAJOmjMB9NhczjjSsDxvl/53nTfzz2PBzU/bVIbrBPyxP5H+GU23Q94PGj2S43TFtvslzw6ZP1H4Zv9UvNPA8fRifuchMeF5A9hj1Vl4JrfBs7+pJ+rzCt+lpf9SZ/7a37aerP9ND/7J9OPA+e+xovTRvsNHzwPnOtFLz9ttPV60UYX0unzGJh2al5+2mhzvejF54Df8MF5HHrVgw9tc+YB1lmP1xoQHQYfw1hPG/gzPjjDT/jgPHKt9cHTwKuKpFPpwePKtrMGflrRzG9c7RuGgeUVPu3uJfDOMWhb4aM4Rq3BgUMejnFpKz2paN4vd9Hu2C/cvsM5tmXYbmsrfmVwsV0o5ZVGHlx/eZ8fzQA37Y60/mFaCR/+YfDHget21vxjwGM+eAxljvrgTH8PHFcy7F86Hdp6U7950w8jHdMuVPOnUXevXrKRxiuiyvLahVIONeD36ivieaT/OtrbtPccBkaZb0YZtR5nuU27UN7PI03G34xC8Z7pTeDetAvV+DTwbyIfPZ9ofA447Zu8eAhpc7x5ccYz7UJ5Tzv2fVa19RJWxTbWVtRvJbAsk3oB6QwY/VnXJw8854MPA2/3wceAt/jgk8AbfPAZ4NU+OMu7w8C1nTnxTR5+YpTvfsiXeoH33OfR5zVk0KOK1rai3M+Rh/s++txr0g9zTwU3j/0l7yOgdXofxOc+dQZuAi4RZAsUCl77zymEyccfqj/pfPjdKF2vl60Ry2v/qedZjkc9LmKQA/FxlLsVuO4fTId4DDjXRZpf463AzXXRsOLPAjfXRSybXP8A1+cPttG/GW6OU81Pn+sQrWdMnAI2+zHDuA/VcvDzuY/NYmCNKz7uS8nHvTD9OYTRn1b+hPKXS3O5MOZFO/tBuETwZdmOPLdhuTn3Uo7DCCOfvnR6LImzMysUvmn9qUU7T7YT5cQTaDlv3bX0/Ty5LgDeAj7dXqa+iav8KX/auUs9Bv6YDz9t1KMGTn0mxz9w28BZdjkvAA/74MPAKVhdHtq5y35VgX2cMT4pD+Jj4J/xwSeBT/ngM8AnfPB54NSD3n4bRr48p9L4uMo3AnzIh78VeN4HHwGe9cFpm53wwQeBx33wceAxH5wv30V98Cnw2wau13GzwMMGzr5EeVbwJT4Dpz6T8wpw086T+ox4FLhp56nTaQTO9wO03DSeAG7aeWq8H/iYwT+Ee6ZPf8THvnEU+JCB63pNA88buLZnt2HTnDVw3c/nwJ9YlI4jhxD44z78NbSN9sHzwKM+OG2zbR88DTzsgw8DFwau56cYbKbn3lu6zh0D/4yBa3lOAp8ycOozynMG+ISBU58Rnwc+5pNOGPmO+OAR4EM+eCvwvIHznumPwM8auNYDWeCJRfVy+AeBx334x5meget25HdMoj74FPhtH7nNAg/78FcgHeGDR4HPGfaEOt9G4DM+eAL4lA9Ou+wJH3wC+JgPPgR8xAcfBT7kg08Dz/vgNg79sz74HPgTPngI/HEfvAZ4zAfPA4/64HHgtg+eBh72wYf5cMIHnwE+Z9hJavmPAZ/xwSeBT/ng88AnfHCOm7Ei+IgHJ+9KLp4fm3xjOFfW9wnsOUnz07/0o8pfadpePqY9C0eb+UTQOd/2rh+mEUY+fek0WALKkxdXDxyvnF+pz/Q8XoHypRHuXSc0Auc60G/9YK4DzXWFuQ7UeD/SqUY63vMuKRsPTozvROpymvpM6xWW39RnJm7qMxM39ZmJm/rMxL36bNBGmcBg6jOT30+fsZymPjP5TX1GfFalb+ozk9/UZyZu6jMTN/UZ8Yr7nHWmqc9MflOfEW9U/KY+M/lNfUZ8FPwx+KY+M/lNfWbipj4zcVOfEQ9tV/I39IfJb+ozEzf1mYmb+ox4WqVv6jOT39RnJm7qMxM39Rlx2m/H4Jv6zOQ39ZmJm/rMxE19RpzjJgzf1GcaH1bhy+kfrz7L3/+r7V2Xy4tpj8PRRp580yifqc9Y7lGEcd2nL/J570eMcJI4npDpDcI39RnDtD4x9ZmJm/qMOPOLwTf1mcYjIEx9ZqbDfZLWc5qf6yTaQODY0r34TEzqP888wudexM3nXqYsZ/A8TV/8igDDdD5+Mn9ANCLGMt8ZWPqT/j4frKuBgYn32wI1S6EDSyF8b2/xl/L24WsG+/0+n9e+YvBhvw/tJUVg+c8o0DAANqIb+BQEBxCL7UvVdwaIg6cSPwBa4eW5VhEcFv9V1CyJu1b+cAgfqDPuFtRuFrS24+UL9MvbypaJMHkQlw93KyQdDh4EzZfINZ5QNOf4tKQrgudB81BB2+Xy4OJ233ybVzxoUhHjhlzZEvcrWncm/R2GCYk78uHGm+XhN9+mPPxMB4a0Ylbx8FsKFdiIkr9BHBfcVHvLZgPiJll/52HIoIdV3C345AQ32EynDG034dChqKgX3AA7NtXYsXJzCxvsqDgsQg6Nb0HgM7ykTVtl+d2zNSKmeEIwe+CG1q8/xBVPOYZu61Ie/r6byKp8t8NWnBtdlmE7bMhHivBPKp4t+MzklEvfJbhZRdyyGMyEwtwoguY3K7jJZJqsSyvpxXUJVcCUhS8XO3V/QvQreg++cTHq5c/T1h2H1YpnK4TGTePSNDFYoLRYhg0wj6iQdLisFT9Gyc2hU55VIm/wcFMHu+6yJnxgdtjlsQQ3Yx7ZQm1hwe/wBEthnDYP2h0v3KTdxu6dLwGTh4q4VdGNhDxx665VinLIbVLiTh/mS6PsM6z77JK8HB5ukMizHTvPMOlF5XF4uFly0tksYl4eOZZXyZewyVMBM0VuikjvEXcJbqgc/C7BTY6DbxPc2JCuBg83M6Q3oAZRDnrZ/zeKmKJDmB7jiub3SVpJLy6nlHNC8dgYs2lFl6LPDxrpDIPW8h9Zko4z48iJRumKUcWzge2oaMqfGx6zDFr+3EjoMc7NEevyIH5kP+3hF9dqgt8OfNPiQztdnjgWlovTdL4P00pc6tv7RULRu8WnRV7RW8VBMWbQU4qm3OZA6/T57sly/Y3V0nXXNO9hr48l3QygQ8J+9Fe8ZDp4B+XkqYYzJw7bB+1m9Xt0/FRFm+iV4XXCjp85HT/VfPggPgyQbLfxCZWjqVwDP6LSk+rt68j12ud7ujttxwIXH2xot7P4HAC/naHTY3l50b9L2Idb6w+fsE8cevrUmRY74sTbxZmH4XuEbdsNe/EfrkftR5tOPRXZZduRVFf7Qzl+zwRfMjHKsEunG2W8wwvxVBIR+ZWRIjGZn4xXt/9g3d4DzG9vtZ1LPmcfa+i1I0ZNM13Zvpzdk+x6LoUcGe+gLOd+XU6DFwXs7OtI2pFkT0/yst3dl0PcKjuH2L1ZfNqmfRfj75Dxqw827P04821Rmfakcn09+PCM3XaZtVyQW7msX/XBww7/ma5MrpfpbCd+pPrgEQdvSPWe68lk+QmJXvtj9olkW6pD8m0hX6NZXpufh4F4OrNMp0KGVx9sdNI5kbmYUh/Qceqr5Vwm7MZTT9ktp+wz6BIL5ZPyaM6lsvZedJS+LpsfuM6l6uT3UXrxeZ5zKXaJZDuqpjD2EGm2zfw/zvxPym+syI+z4O6hx5yeJOMaH2uxI+wDOZQd38NgB2D8RxlffmmFH3iRSej4Xd2XIH5+YiZ1MdVz2d5rp7v7euwk+PixjXP8OISsCNOR/a851511k2E5zjkfKeFXeHrdD+zwYyO9Wi6Hfg3j8S/CziNkliMm7Mcft5vPxA/VHWo+bNefajpy7CiglV94v6jhVfkTlCszMXsnRHM5Xoz3m2dq9k6I5n66fuYrBO/IaeQe2Y+U3BsPH27RKgqyb2451NTSvDLxO/LTryS800iDRE75xF/B7PhOI1cQlchtD76OZR/J9ODbMvKjVD3dl+z/x963x7dVXPnPvZIs+S07TmLHhoxlJ5YTW5H8CI4bYz39SBzbsZQXGGzZUmKBIjmSnEcpRE4ohEe3CbC8Shu7BfqikNA228dnWyehlHZ3C9ntsrS/LTiU7Xa73SVQ2KUNjX7fM/fexAlQoD/2j9/v81MyGt/R3HmcOXPmzDln5li9TbWUrwj5+s/nm88wledmQz7HFYL4zSmXTBeVcufBK1Q8OrE9xr2EviBpQ5GQqN+AcnefL7fofD4f5ZsAVVHLy0I+MotUygN1UMvroHyhC1RG65cJ+afOlwtqpebvovzCE5fSfx173fQM8lHvL4dPKHS5sY4yc5GTHHQRmRd0ieCAck1k1kn5ceZQK1XAcxbf6nht6fXw7t6Ab2Cjq+dDzZL2dqVdEtp/BuURg0j1MtRLZqRa/+hZM0mlej+K+U7lNDI4P/P1gyjdxwc29PJAV7ef9/V6fERiPQM+V8DH3RsCAeAgkrmfENOB994yfnR8wL16Egwo/rboOMl/YBdFFxdfLi9hMVylb2PXkZQDY6CHX0Dy4xXH6hCM7eHh3RFBhTn5KtLo+laB0dbgzngkxEMT5D4IK0GyVviHo2MnGZT/E/kcvq+TK9nfy3crYBaplSxLegycZTUui5XhiUxHnrSwI/kM6xS/u50/RVuuE29o5RA+ae1zCLqpLDscy21EWQqthGgOHsSiVMdHxdRI8jX1PbVAFtGvlbR+8P5okDzHBcmf23h9IrJtDB7K4rR47OGheKwmxdHzRDQ4TouzmLQq3Ly/Rr+KhfNlmuM17HmZMBbzFgXx+NatyXCKR2JoUSSWEouGCm+SH3Xg78ewAtcwumRAjIO3FH9p5e3DLz/HM/zree1z0rOQ/s9Kur5LLecYk7DvJcguwRVNEqsEHGvYi+fHb7WAj8OmrrWKZzqrG06tCBTv91HgTH7+hlHio+hpLgwJCF9+BXx5EeF5hJ8jvICgjO4S9grcAtjYy7IkcXy/iVEtoFEdurDcr8KoKz7oHsOFwI+xGYy/U9KxZvZrYMhvYKzuxO+c/aeMFKxpvxX9kaRmuLul8swYvXaNfxB9amav462QwOvHgHFa0Mp9HeW+gTC3/MewK6T36Bcr+y/04A+oT3t+C8/n5FXsbXkHeHM6PnIM+ef2AcgqPpzpdauYrKN8/chH80aBe4NN4VEU/4eCS1Ecyb0P8C/APf0n4P4CfM9xYAR9v/sYZIkW0jhk6Qhu+WIcBNtEjcHsvjAORwCz/g85DljPaBwUj3fnPe1pY/E/MQ5nAA/qx0WsH/pBYzF3HOhasgvj0EjjgIl5wRmgdQCM+fvOgAvjMPUnx0EZhcsAQRlSnPceD3LSTIdCOTOJ8chTxyM+TsOhjAbNi5k5Pho/zLwAH6CMx9y+ChynufE/MR7DmHHHIB2ay0Iro3HxeLQg36Pgf4ziIEyugNJ8/L1Q+J+sYI3nl5NRsZEIkYdPZbtQebFHTtoBEf0SGwZlOqpUjbYIYgtRCz5H9SFai9yK60bwJZfgKXaZczYIted9fx6D1IZj2QthhRBvXQRNrWythkambXqw2nAcVKUVBaRfWXX4GrEIcauyLvAk7YBU/5EB+RhbNNdzpFaQspcKuZzkMVTxC/kW5Pqz+Puj4kPQw/4N7p5uD/cTL+XrDQxs4f194Kn8H1k99+pnBN0+htHQvKK2cnIeiI3cXIGBzWYjn6OaZ1Fab2g+v64vFfOFsy7Q4jWyi/XA8Y6yDhWCUz0GLLpQrjceC3PQr15BIUxsbKx1+/bWZLJazEryJ2vCqH6C8761bTSGXcLHLHhMLtwgJtvE+K8R/meVtpBfW8JXmtFlCOUCV+era4DiynQ0vn08Gk6FK1WM07AiT3hUJbesayFpuVCfARxCcFtyDq7lKW4Yk0A2NSe14Rh4oItzaiWvZJ6xMLycdmvuTPkmuFmlrYQnlYgu76wVIhNUUj+yp56EG6FwKhiJCr+4hHGm8zCbi1/3Q2Fxr94u4E1080ptpyJcbAa3kg/UZp4Mj8ZjoSTxSMKtazIcTnI4XdwFH6Q0pgoHFdwVFBtsxd+sts4b3tXfrOZrVhvXLDGulXPG1e/p8pHAyguOOTEBMYcyaQHvpwWccAuIgO8z4kli2wVsL2DTxXSHaM6FsSxmFxwTC8lROHQJtSllyoZNgAGz+jwM5vgZziU/xZq0QdSutAyyL5I8WJO1Fwsf3ulluI4J/8fkRrRjwOejuQH48hhES8IH7Ug4tYvczwoRxJyaL1N915KgYgAQUlhyxY9tfFyp593HnNYh8jc7lavQFeyrPKiKmOG5chKSS6mOhRWwC1HKfWCOOXlTxnicd5RL+DMu8OcY+OB3zHcxx997dl46/4+I+U+Hb2gduXj+E32YFet9L+gCuYIjtyY/ljV/xjWsQLz3KHCd6MRCgVMlc9okNtdiSP8UvcAMJGIhRvS9qcUxWu+JrpAD1VYuchfoaJ5dSoG0PtL8wo7Zr0qWeAwvClCi3XN9Mc+dG9p4ncEe9V49HWKEX2biNfFMfHkBSVpB+94NHh/Ev/P9KOcY2n5h3MhHd7/Pi1K1uUTwNKC3RBOPoQdz5058fBzuszUaZZmDl51A6N45mAkpMjlIfh96ZEJ7Psr1zgH87hvw8Z6+Tqx5oCRhyAFHIbeFM3CxJl+QZGMaKJT3o6r/Xj0dVlX223Tk5k/ttyEnHpjbtPjFAng4KkZrk1QazQvy0z0u1ljluVfQd7u9lf43VLMR7AiJG6V8w/h7FvKHCsYbIMNXxOokoK0HWSP/3OFUKhqmcgg/IT+G2F9se8/LZxTBf1cjzT86JkTxGcSctQDvyAUR7UJ3Yo2uZLvlGpZSW8bxVzX7OOp/SG13St5ccQwehvbgU799e30oFNAmC1YJ4qJpX3sV8LGGJeQQ6NRbMCPW5uoHfY/8apP5MUl3athWHJyjeEwWfuuhzCV5wieEXKIObbfJdylgFf2iY0/0K2f2S/q1mVfDmF1CSTed799NgDtd08CRRi2342+dkGE8yPbJivRCgRcdwVLKXfkOeMGJngqfmwGvW1AH5AlwrVfNDuBvnQo9xq5mPwN89IxkHFQWcQsy41biMm4STwtZbStWj1h9bGJ7OBEZrePJ6yM0QwHR5xm1iVwBEHymEJOcoR/xfEgmiI+5Wd5cUsNuJzh56biYlk7QaHhPaNwp4JpGfqUUyk3uq+bixAXY/QX6SuNAR8+o1Zz9BcKdCLcjJNDnuyBFqBHXJ3J8P4aD2ARf+utHAroP4YnGlDCcRlehg2bIVQg+70XXiRYSVQezJSi1Ai8dpPnK8+0qF6E83Ymn5xnhH+3/OXBHq2/sQ9XnGxi4qD5qQ1cg0K/UclDUooyHGfV8AeMj7g1T8VOTd9F6fUb30dJF7KZEQ+7jG/r9voEAtl1Q3IBrvESf5/oI9B20fuSB/pQg3Gs6gpFXPoQHdBRKwYN7MP73Ityv4sFDAg8eVPGFjkn9h1h91vk3r+tpsOGLOmBbabNXsykhvfycOo+oXJr/2BVgVmazFbT0rNjpWCFG3gqo17DPI++P2MMyXYtDcwqazwBH6l/hrc+Bai6AVIr2t554LBWOpeoDe8bDJH8KCjfpwnf7iuuS2KuK3I+K/ckxXIwQHI9cDyEiI8dxVA79QnILrJlj8UTk4+JNpBiZO4x9Y4KjvqVi76HlpvZksf5EeGs4cQx7DzQeckwSb7ZhTm8L118QtaptVWqn/j6o1volwIOePwcZ11dAke8SkPkPdgTyuc/JH6f5jwxfoP4jVuhKHhMIESbf8K3A2sfw7uMCQwn3FwBmSik0Dko5EZRD1x7Moq6PAk+oHOzVunw9/b4B/0dX7sX4RxdFXMA/OqZFOEfS3Gr2DYzWZk6UvE6sRDakPYm9eI1wC/QoaIweLayivRRCECGJ8Cmk0js3YMWx4I1jgD7R5iymKGSKLkmXoFW+OI1mQDX7lnjv4jKoJZe+b2BR0ve+I/3dyr3nQ5SrZ6QY+iCtvfdDtVZRC717uRyQJVi9Wz+zGbHq4dBQMPWB+ppASZdC70bBSzwk8J/wlaxL7jU9h1Gncf+OWLUHxTo6OKiN9XfOr8ffAV5oI0ptHLyo/HfPn6NiAK3Ng7G5eai+x0ALFAwRvycu/b0GWEDthNJMWIaQpY5ihil97VvvdVvpuniITUTDdF1pTR5vW82kW8jYg2nWHky4H4SoUR6V7IqZB9PsPJhm0gBkVSw9mGbqod62xoNMM/aoSMWzuphX6oRtB9OMO7pg3aFbUdsqlXEzmXTIDPYcTDPocCoWHezft/40njjQWqsr9RlLb77MqVhslJa5nYpRRvqzDqYZZZhglXFgGxljpFVrjJsbKryNhrWmeelOGF0wzerCTGYXrBxq/0lWoVhdGC6fEtYWk1cE9CtBPBU7i1JsaCfHbg7BsMKlmyesKnQ5HSbYU+hyyJaCacYUTLOmCOuzu7preGBmTdq53T3uMXfBaMJj7mGaxURW+Hi+yyiMJEphJcEmdLmwizDBMMK5m+wiULdiGOFOuSrItuF4InhlyFn/lH5yp/sGXeG6oD02EYy67pDW1l+pO7lXLlBsHyrT86J7uPX4jlR4SijdvF1+V9ROmy650FcQi8u7nBCQktyBaWYOZrJzmMmGmYNTsXP4ZH18zfgthXymcDSYXh6FSEkxaXg5LD0T4smZo+6evT8y5ef0uUe4b/d4Grq7SCo/x2VhmjUC08wRzGSPYGX5Of1dichOZzf3pAdT0tPFQxsGergrWc39zkxsW/CmsRTTDBCY5gSTaV4wzeQG85Wd8IBZld4XyFnr27I2J7yHaZfcMM0LJtPcYDLND6YJjjDTevKDKU3qVTeYZvKDKRngBRNzxaB4wWSaG0ym+cFkmiNMLjxhzhpWdjPNEybTXGEyzRcm05xhmuANUyokX5hMc4bJNG+YTHOHyTR/mExziMk0j5hOxSVm3+IAc7l7fEO9rnVZvhn/V2rFXYYVQyHnA7NL/qUFCt6swCfvGV4lbA7O+V9adbztP1uC2UsKv2r7wuHKnzQN9G0a4gUDAV1lpDKrG1zItnBOYri9ySXXwJjATNYEwQU8EZ9RjAn+rmDSNObr9bpN/A6TtI/31qQPRExpk+OKx02emb6eoYCr86jJWwSORjEYGJXiM1+GuUB9UdC04bHe7i+ULS9qlnJr2LXNIyZf0DQxc9hh6nF9zz379GnD1BVGC/82Hy5rftjcUWkKbXukKHuj67GeDZPOOy0ta4q6pOxbP//IOtPpZYFu3BvbdOe6/q+WyUdr+ABv+EZj3eQifsKUfpq7Xmh/6sm1CbnuH7Lrim+9c0tvWlXnT+WtaK9d0Vkq/SLPf0Q/1HWkb8OAf7bw9vmOJ2TW6xla1927IdDk899QaH8CB879vj+mG71PyMm8oc2LpcXSQqlyspX06+PB+yCL0PTrQsHu2O4ZYJp+/Rko2IMS969vsecvHrprKGuxVCa9luufGMkvT1gPNkrV3sh2rt+VPF20CbLN5G2v7cjPmZT84dSk5IT51lgkeVQaORiPX2+TnUnriexPW9zD+t/Jw9VQlvMb0qqyXE5OCVW5eSrFRvR8a4NTqMmPkJ780NjMaPKAyZQcGz9k8o8Fx3PCfkOH8x5fcHTsdT4tdcfM2dz0nJTeoXPlOFj3Vt4T3lqSspplm+vROt64s9a1bcpomck9s/uQ5DWHIYX2GiCDejwlGSaLivQ19lp+9/7f8IMHI547rEHHwenxT5qgDHd7SBNe0VP7nLyk8DkdVODFo1OHgqnZW6ABt0IFfsQQP/qJPdypKMCdRYndUIBP313cf1I3uXBkOBULxMcrTQfrvOn4xEg03Mq9Ul0bf33NjFRzyMDjXVB+8zLIFHIiP4lJ9+3QBfRd4YTxan2lV2rjDU3LjJsiLaHU2Amv1ehBym8djTOO+w2d6dxZ9hmDw4WklZsMB92JVHx96enyDYZOqW1H+by+5IzVssZSazsq/2ahFQpt3QPc/ZdW90vjhw8teNZVLj2Y7/jnKkfdktkSxyzflby5yua6ORSSl1q3J+P7GDbLE7FQODRgCo+m7N+Ihuv4i0N+Q9DczJ7Oq9MvSrBnB+bdxU4u+EbdpghbMGn87136z9eGaofuLpgsmErNz3LaOiLRqI2tCE8eLI4nbAOd7jOy1M+s9jrucDSUOdmqBn2WQ2friaRjYdvGSDIyXHXyoDyb1xGMJptsRXL2iMkWeM7WkQhu/2244er8fdLA+pN3MbN+1kJau0jpC9nFxpPT+nm6Dmw2CnMNubMNzc113MesuX36qZTNH/n4jtOOUI2uUo7LKZs7Hg05PAWBxERLwZPyxrA7IR9zxUbHmKctix8xf52ti4RC0ct+LfvGXwwWHSjri7muHS1ql8yfLjtjsFmu3G7ChobLu6MdCR4Od0Tj/K9j254d1XcafoeNf4ONHTn4i6/wQ9+r99R3TuliQ/V/tai+Sp9qayisP13TkDa1F9bTv9PFjaygni/PTBuSdV9nw1cO2c6sK7ns5SXGftvuJVfZ/FPHwFIkUqThNIMz4XoGUDLAsiOeCHtYPKpA00Rb8BICJ3NcsbKOt9hrJdO3eiICmDwZAaqx/u1JZ5zgGTa6N7FIaozbAuHd6RTBNNxgbNgvvSyXDpDZppwtMZeAK/dPSg8qmt+8qcq8ZgLuwq83NLcAtAa96ViR1x9p+PjksMN+b/++Znf8qWhIlwJQDyTlWrYxnBAWgzME2HhCN2+/gQuwmhb6YnkhLn3KuNIGwE6N0saMlVv27dVJe/OfFYYlAsDpYgIwEwDGpq8itm1/9a3L9xtrePvBdt5oY1+Kj9/6RScXCmmW365bxPabifiMpFisEQsrtKDe4LjXAdqz39BmBmrb5KykzdUUCrmhMtsnywNxMOyE2+HRfSnnHsLtIc/83ONrf8CSrhtANVK317lKAs5ly7k1XcG6wsLOZbnkMnQGx2v5Mr6vYZ9pUwRz0i0f3m+6eeeJByeX3Vpq62WflVwBstyAdvdX4/mB57/rWDWziP3197+bubX1vu92bzvwy8kCU/7e77KfJ+Wivd/ltu9fs2Tx966JZ40fvubwNeuS29xxtptbhHKXpchGFdpdmNtAzTB1nX8MUEk5Ki18aZrvHPEkerZmS7o7BoYPKupdBt2r0O/qo/x4BzSo4STYQDI2rv2xqflxY+dsIjZt/O393Mo0Pe4ZUk88ZHKmZmuc5s7jG8emF5dyi/uVxUEz6WZdt0AzyzTV7Bh0szNycKos3Rs/sJUnpapam2Vdku0c6Y6RUe+hqTvisbrhnHX+kzx1H/9BrufkcraxcrXfjFUip5LV8DbdYtaqB7MNXSrTlKlM06bOKOrUoO6l3KGP6adLZuY//LHJj1lDB1ybITxwfks6apu6IvXcRNIdrPy2hR04sbgU2lHmZI9D+AL1gGKdbQ9Dc/LwzulH4tdLwUeU9T8xU8e3QqdnkvffbSa1jSXbFY2mYVSctMavrzLoMuaTdtBlyHIKuLR+5s2pJmtvfJfeWsuahZx1FnpRS63Td73fkND9ik3ZFLVo7g79eO5SZiCN6FvxRNIiHc3V5f6gWe/ISo7vZ0uEqvPK8FDzy82fcOyYd6Slb+1veetI7itZqecKTxk3rspEdf9gKsod1b1csiPnL3SL9VKiwKKoK2cUfeWsM70L2whFXelU9JX9Nl45oyd15TDjodXhlLm80FHouLvUkn9lzm9WTC7Z19687ptLangpdHFm75PzoI4Ey6vo4pimkNRPJM2SUEimVY3k+qUnEg3jpI1MlmYvS6t6rPRinTMxzfyQiwajZ48+ePD65uPctfCMZM85ata9VP9ivaJxxK5JUTnutQeq1hYtuqPsyfnd7FDrEAyiwZSM11jGdA2XN0iCJfH9YkDafrPpH6sri+tfN7vTfxsOPVH9RDW37C4ZX5ffUWLbW52VY4GasCLGf5j3v3LkLdAKPsSD9i9W9vU/FN1zVq97dckJg0WoAZmmB5y33jVewWOH/LBYnuFCCXjQ6CroSBbm/Fc2t3jSndfPCI5+4LmFVdEbT+uTw3e8ZKV/wd6aAj7dMX7Fg/mkwiv8aVVVkRQxLya93cN9gcnFfPtd8ehwzX9L9anq+EAsPvBaYOvA1PrMXbxvjXeNK2e9+bD/sH+H/Oph/33+qoZD+pj5hycc/V+NeZ3td0sbpba+RmNlXb5721Bo+U+Z3+fp293r9c9u+YL+iabHm3rOBX9w5Y7aQvPQVa/lt7Mz815acdWyqz597TX6/df29hf5A4U/NRmKrhudX1YDNdiZsXBoYuoXO+T1ld8vbA9UH9DXdMbXT9Vds74vdly3DQqR5MSpHntOJp4Vynq8d6j8ZMdg+d4fGotPWAy5dbyO//rfb8me7YwHYLl3Or54ccCpqK4O98aP/2Wv0Ex932nN/uZfOTudvl791045E/YvtY+fLXTRv0OX/dMDrx2T25qwtamBkohpWiKmqYmYpidiZLxBiiKmWKoHozOKqkja2vyiZLgiPwe7o0Rk305pKzhJzOVhM+ZlgF1rde9hA2HQmInRURZOJj1gRlKMiDtNaL4tnKjjusu3Bm+ORPPLa7FGMuakNWBXcrJs0wtgQOURXZ4/vZXlqcznZP4IJ+bTP5lIWpmwEsUG406w3FX7F4Lbvu0WpmmOzHR2I303NEfGdH36lslVLhJdMthoYsWyeYyGqf2W7PxNQUwaBiLBl+OgANse3hiEjY3VbIEmSZIaLLUSwwQUiiM5Ia1U9EYgpYri6H5ojqTPSFfU8LTHsM+cYlXCoJdpGiOd7rLjTkWII7vcff5UAtYCZT/MSiVnLp/s2hhMHIngfndPlsfQ5uxjNk84Gk1aBxh2PrSN8E8FXOv665y399yqy6u17VvhKQA33D2QZB1h6wlzbXpzuCC2P+v48lssbbwj7oTSPGX1mHLrTNwCQwRSMDFNw2QC5XN6lnLLVS9bPEW+aNLZfrz4H+Y9wDZYay3F6a93bzUMvLbmgTZu15Ub79un1xnaJgORyR7v5z2GdCOYNHAprjXObkjKnwrEZR12WoYyV93vXIXs2W6vy9w9Khl1Wa6ZRxKR7VaP02i9Z1fSOxzxXuPqfOrqy2u93z6e77zmkwUWC8/rSxxP8rw2brFbLBY774zPFPWG+e4U1Dp/VwQZwa5DTinXq7O6XjFvdJX2bPAta3/F3BtPSdzZq6h1cqy/NNa6iruTvu3PjKf2dMiBsWzPtHHGGx6Z2GabmmQ3nrDMlnAssMPL0u0V3OqSPBUzEnRDinJof14dT6uaoWrvq67sIFt7+SOy78dXTsvVDQYX55MNXmLyS8HlT1on5TbuafGORP9lwRfafp21IbbYuefWVb/M2if/vmVDb3dWwLwqVCSOoBi35+yXH8jpcbl9Pbov5Vw/n+699ad2B1MT7s/fvul42TO6tjTfMJ4EezV15A/Wfba6YOXLhRZpulyW9s5UTa146o6nH5nO5gM5OQ2/tdsnnVHZ8bf7K411O177sbScO7YtmjR0d+hvP2lI/82tpM9hWT/q+s+htdnHs8OQ1O3xGiqdmcr+pyTX4n/NuuPQtLH2lm1SdmZByvrmAlLGGC3BHwz9YYHQfbz0svzFBW/lPL3iYWfr16VTzMwj+TnHHZjBeyX3szc+cdNiqVxy6F833ceFksS+Ph7LCk9XT0bFEv168PhgDf+0Xtl/npRyN9zcMREbPb2rre7QvzbV8ehZMJrt8294hCfYhOPKI7eatzyXrNsNI/m/X3W3+yXdd3R8J7B2gb72uGlRy2T7+ExwTzQeDN2ac7JMCmM35J6IREP2Nf6+3g2rEhixXaez3dnPtvBJwzRfb+g7M3JdeLT6JsfBhDS7Li8Rnr3vpGS1rPMPC/WIk02X2+xQjljubTuun0gY7++el1OJUnHUBHIJCHcgvynuSV9tWTF+CMoRvWPFdGOABBbGgb88ukgq7ouBG/ivxJlPJa7qmul+mc0zHMpmtr5xCJ4s/WZoSyz2gkS0roV3BJ/fWyzPHBwIsx0TULR0hYPpEFZpiyc+O51WVSf9Or0l+N/3C5VJluUtw0s6oSh5es+47lgepEGLdVD0ajqSk8WHJSOpRyZNZrOxT9+X684V+pCOxCkdnwf5xenlbS6WErqQ3z0cPpf8TG56daryl9lZVx9cO5C14u5rT0rfunx2z1jWlG/33qnr32zYUbaxNOVatOeu1eH8yvJWuWN2kQ1yvyN0iErK3Wuqf+qqzKvGuzseML7akbmSBv7ljhlFD/Gq/lldhlKkol5fXcv6Zp+rz5epKvpn569Yn6/P933dfAkJbt9J037jqdaDa7i0LeduSReQnvtKWJgFLvn6owP8+ZD1iFTHf9pU6/hGXWWt7V/bny7MP73jhmDbbr9nLGEtbWyqPdR+8DpIZO54TeqSWs8yX3L0vp6z63Vfkuum5ScM0wb3gs/oX7QcNtxl+Lx82LD0R9d2GX93uvTThqW8Rl6Se0jea/jiXsNJ85mSiTASXaHF02Uzn8wUPFoyejlk6MbF+i9nP8/vOcKWcqqxsYnV8qV8CMsOlDiWG7FH88VYiBMWpyLgr5RljUd2gnHP6sF+NDlK2GhNihWMiHkpDmYZS3R3JSHwxXItepu2Juu4ZdAimd4atNQWr9YfgALqU/qC9QuXO7C1Wx4r7XV8p1G2JAwW/TfYvcnClyUpmZ+jKWX+74xl3Ckm4/4wGXeCybj/S8ZdX1DNI5gRGMLs2zLu1ZJxh5aM+2Vk3I2FdxDSCMMI/QhOBI5gRoD9Oe6HQn6EKYSDCGmEYYR+BCcCRzAjMITZP6B8hBmEKQQJyqwejKueNIEyq3qTAPsmqRLepJTyq1n5IEvnsdx+aLX+WJPH2LVvWvCDfiyTMwCllvKwWX24+OXWrswg02/OnH21JfPHc/YM3vnjuabM3NIa9LjFwp5ZmYVLfsYyLRnW+iYN8fnSL2nNNfTLpWWsaMo0j9GbsFF8zzev/RNvmtAiz25cYVHiEIY4JtYDeFjRO/pkb6Rvs/ibQMKk3fBfwsWzoqNuwrMdYQy3GW1GaEFAQcVoDb4l8a2k6MTfevFtEN9Z4tsovk24ToDtFQWzL1crcbBKibvVuGyJ8rxHfb5NfT6kPh/XYtFUPfuZ+pytludQ4y1qfEiNi5Yq5f5eLc+hPq9XYzt+xuCzt59W8ilHhJS/KV09SycS6Fn7XPqeYvL7/u89hfb3Kzi5QR/NACn07A3DG+wNph/M5EgYjzezAd0aa2ZJTUtmSTngG83gp7P39GSW6LsyBpwZgreUCtiCmLoy+SFdFlvURXgWhXuengzbXG5kb0hn/1hVnVlWxTPlJrasqiLzBkNKKVJKMuW4SqIjmlkiqnlngSZ9FmuADi/DMxW4yLokg9Kboxn2uZoXztX0ZFpb0OTeQWrRm070thzmwXls2RAbYn42gIMUQzC7//AfM5Ml0kmS5lG7deX9SlmADBZVVTnENkIl7ULt/WhFH44G+YBzgQ/ckEWoee4NLx/kxSQyfbNIyRliEZb4M/qtvWL6M+qn8/2e8/2/AH/7nwf/D91/mtDOEqWyUyLS0/gNi2sYzwPzfGOq2e/VTLo/lalSnd+YA+9VUh3rVjOBTA2b6Jaui6p7QNQjseNqLKKlS1ezHeprsICAh8NLXzutZleaCRMGhSgybAHxkdgqNaanLLvdvty+mj2glgjc/T8s0SxKtLLjaomgO8P6d7Rxy5w2mO04G/G+n5hKeQWh0fdnyiuZ3pnJsYCwIT57jx1UJZWR2p9MC3qOftq/skaGWVKXLON2oxlLSVaXDuMaekUP26wcVrHR7epPJ+JgvlMGtqgUOCDnSDqJKaJfiNa7XzCzgjTmMRJJBqyJgGPbnlhpZnr9SCrWsKpE/auxFX9lqbkVSVXgH3H84DGrRKhNhyawOY/MmuFRkuyF6TD/sSozbN+G3EM7g4khEvOuP4038mAFQEYAI0VmVqIn7dUIJAVD7jBkmmFPFDcSPPlPqErvEWfcX7vfzHR6XFWwO0WHHXaObAkne+OXfRbNwkNv/ItLzCz/QinE938GtRiUnMF2tEBt9JwKbvoY6BjdXgHMVadTFWxaCi+aWiakZDI56N27XSk1T0esy9xfSsWVxotgmZPJVMAWJ5NZjHcLYddlFmi58l1QQGDJRelaimxyUrpsRi0w3omzrQwCGVDMrfgH6QgLw8gjgfQ40gcvSnfgsqBB0NXNoKw+cBI28TckL2wd24mbCb4mLzBCRlJiyirOlovTyrVYefKa4tVyzgImrUqmQuZ4NHylXJZE2bAujOM2m3A/DELG2JJrmW4ZG+y8AbOgwX6kqRFOZnFlk4fl6OQCqdhub1p5YxVrsNmr7FWeVjaoHP1IskH/nuSmvk0r9U2DunCDLRUdYVV9MPvAViotbj2AcsK+n0n7fX1bt0ZGb/YdQE/T1NF9vkUPp4seTEuTvgZvB2vx2ps89c1u1uGqd9gd7vqDbq+vOe1zudKeRU1pQ8MBX/r+bYkg2w7lcxSnP5h1d8vK2kFP3Lx9ezymyx5ch0IT8WR8K+RJUGsmwqHBPtbR0e3xOVYOsnX+Ppu3p6dKd6t5P05BY2PK9X0jk0/xnshIYnMwsYf1Mqlw3z/pvGzePt3Z75Xt+2qAQdsq8NgJRO5kpel5AZcTWrok2+S8OtEPO9aRGSixpUXzf5Lb8PPcCrrCvsvglhwn9vhxe8zld7hlyVB3otKftLhNOcvdUtmJG+lo2ZdSjs4T5X5nVXhmCxS0DjAQxoZe47pny7/J5v9d+WvX/E25cXLmMmU+sYrbZmrYuvTHYGIjP9g4WWEyNbBCU99lo1cd7Vu1X1954grPKvMJoGSPwATCIcKfd8ctuihnJTDHLnBuBAecw8ifYokNmE1sbgB63nTjBdoFdFc+l67SSrri10n5m0yQWXYtvujjUM3dFD5OohXKREkKGcAqA2fFmAkQUGrySbxIVviMNA1CYEmvEEMMa7Zur/YgTNDogThrshtDg8UxR1h7UQlUnyL5c4mfaAIm/WqHuo88UzvgD1S+DX+BeD/bSYp1jWSBbRkDhmKUAcYEjbKYjtejAOVgIDgtqJDwj8aOMZXuYRbGMakmaFKJdCIwBIHTCiCYdCCoQlHPpul2IXwEr4WmdXvbLDc0Nftaml32lnrvFU1N9U0rfd56d0tLS73d7WvxrVzV0tjQ5KBdsjc+CjlcLNV2odXvHD+A5qZPqN2lyrTx08ZIGQ890rPBteF3lbneo8an1B1x2UKlpUXqYvdvasslHOChzyo1/ZQav6bGp4k9pHJVDuVnwuQNPurU59NqXDlfyXdIjbeo73Wr5TvU+h/Q2lGm5NdYkGysgPTZocYPqPEpNZ6ep/zuVCIVDjI7pJoBT6rlfVmNT6nxKuUuDZZNV4jh82X1uVZ9vk2Ny+gqK3ym1edva7+r6b9X41Nq+u+19+gGCHxuU2ONN5pWn0+p8Wvas9r/b6twyVbbo3FAEbqqCp+IRYn/TR3HH6npQRUOErGt+NSqcbcaH1LjbK78vkWNs83K823q8yk1liqVdIcaH1XjU2r8M7UdMOkSn9+r6f9///n/4v4Tu13ahtKGN19seMVTaaa8AE8lGbEhNmP7m5cpL0SKScmtVyKWKcf9m1VvnxMvvXWuvEjskHOKYbHfUDpnK2yGh1sTvGWwzNvn3jq30qTuuV84BwkLIZmePYy9ffVF8pW5MoN+gYlF4ruaZC0IFQilCCUIZoQ8BBOCHoEhvH1Ogh8dCb5BdKgOJrUIPQgvnINkAER2ihYWiMU0WUJrXWYeEyIu8dU6mClhvT0ZPf5DjrA6kzMfbUV89tUKTQZQepFQoTSTTzKARaUZ0cGezGoIAsALl2T0CzJg5EC47VpliEly8YaE4oXsAvHZe1Zn3u5L5SkyCXqd/c2cxi38oI1rfftc6f9m73qgo6rS+00ySMgkdgRUINGdFcGASZiZ/B+ITDKZIQFCRhIwYtTEZIBASLJJkIAosaKu1nZT3Vq2y6npbv+4W3aL1nbpam1s1VWLXda2Vlvbsq3dsz3HCltZi5mZ9/r73XvfzMskQVl7ero9Dty89+6f7373u9+9773v/r77ROzMe8buK8z6d4zYmZOG/zljMaKOGbsXmvVHEfWI4T9oLEFUr2Fr8kYDTV5jOPA/12xqN+YGHEWGancRChUY2vYxa7sXQdKq3e8ZJ41jxiPGGqPXKDIKDFGqrDNxY9l1RdI6059rJmLteImaRk2aZhbhFqx1oyNj/AK6EZBaQUsfv9+i+pr9vAahAOE99PdJhGMIjyD0IqxBKEIoQPCgnN2OpVwl1dx3ITsWn2wO8hkmU3gdHaa/28wXfCOcUyCuvUrkTWRcLbKHYWfC9oO9HSagSotHzBUOfJqqwxRuZUNCZptRCplbAf1fMmyK9Y4SU2WJKEPXrO+faQQmqIDD1KCIGYAZVVQUdkMmywrPG/jyNbjLHjHzTuEZEqwZX4vIxxy8H9UGzKUi/uEiE2XLEZuHTnFei2FZsDxDBG0akm0uE5sCJl6AkSO+KRGLmA6PHhoe03/eWA6desvo8BZyECge3jKu3sPHxxAaIV+mbfS6U/SmUso2Z6QEMnPPicPoFx5ceJ0753C8aZy7zOh6w4DLVfPuN416EEV78SXrj2nvhjAs0G8ZOdfxlZ5MnzQouxTf4orek0Z+oYh5eFyB40sFH2aIOVf3OURlqqZPINnnSJmSvdLxnOFcCcn+BU+ux8lLBXDjW51fJEAQtsYTxsqlzxj5xZhXjxuoduXSY0Z+Ca7wDazLzLxV0FVYGU8YzxjHMcCeNBQ33Ic1BxTjDcPjBs5tcphz8XI4mi6HKQQvuXiCR9IJLnYUmo5xw3HUcBwxHCcNpweDfeBxQyzc/bjxwSviZR5eFS+/VPBBlnAeysVM+Q32+uEZdQizltLJdB3ySm2EFMPnMX8dNvw/NnyIGjb6x43E7m7EtRr+eqMUcWVG71EjfC2i8FEuCLoMgq6Yn1Thw8aw0WqUGQuNq3tprXMeckmeoIK9F8dT+XSeKiRPaHK9YilZ/6Vp9cteftPofsPAd4HV9Ag2d2YcdASm2NsL5fSlHtyfwxx3FPfBEcwDR3AslPdNzokZePPkD23A7wSun0E4jnAM4UmEYZTpQIhgHg0gePT98zBoDiO0IpQhLEQYA0f16p66uLdA9OJesFD0ukQvlooqwasX81oBBlN+lcB0mVMNxnGMl8XPD5jlmBOvyPeL/NVQ9DYzf41Y6W03V7WZYs6GjAxxFdaNaqB17WbisexAfPsic1n2gGkcuYEvrFcica1Y5i80A0JF1/JdldF1Mjpoj/4couvFsvyQyA/iYaVDU2IRMsFSYVlqnb3UfMwkrFrW2kAL0GU4vanDbBRbBg5I9rPjXWyJyLoct4M207keIl3sMLMdZl6R2CDyN4reNjxH4cXRGsUOLA0JcwmeiuaeM0FFWCTgP4vfInEQ8vRMeSZSr0bqBR22RzGAvmnns5DsQd6M+G0M9fzjkH2H+xyjWSRThH/Kc/RMU7c5J+BoNXOa0AvpC3ybRH6zQGJ8w9KIKVf50HWrImaFA9/taoUG4FZ3o17mAwmu+SF37EzA9HvMFqiy21RrgC6d6EKiMP1njVYknjZU4ilDlTyFETdhUEm2YDIMH8fluM4yprOMIW7U8A8YzSjfoRMjOjGCxIDh9xhbWbNOdOlEFxKF4T+bkDUndM0JXXMCNSegobpmXI7rLGM6yxjiRhP+gYSsWSdGdGIEiYGE35O4iTXrRJdOdCFRJPxn47LmuK45rmuOo+Y4hoeuGZfjOsuYzjKGuNG4fyAua9aJEZ0YQWIg7vfE21izTnTpRBcSRdx/NiZrjvUOm+FTMdQX8x+Pkdh4TDEzFlPMjCFxNOYfiN1M6erEiE6MIDEQ83skMbdOdOlEFxJFDADh8NlJdOykbuSkbiTiJib9xye3sdLJDu+IWQFrZ+J0/FR8In48Ph4fi4/GO+KReCDujrviIn46NhEbj43FRmMdsUgsEHPHXDEROz15anJicnyyFQ80btOFIXPaOGVM4PY3bowZo0aHETEChttwGcI4nTiVmEgcT4wnxhKjiY5EJBFIuBOuhDVXLhLvYKOgIjmmCjPUOq4yZ2DG0Ou4HFdxOZLWyL8RXFPrOf+5EVwIAuE05rxTCBMIxxHGOQcijCJ0IEQQAghuBBcC9obDd8tQBmEC4TjCeKIJc3ADDFetWH8r0RY+WNmcsEiKVTBiRWHOGsbZnbBMreKasJP2nwjsyy0og2GdwetmbIoXFX1sl5NzBEDyuALmVf4tRs79Mgcev5xupHfiagD2LtocO5EPoA3kXAWrIq2PfaR7CPamDOYdkvayzfj7BdjIFD8NOHbCZhYFh3gMdvI5mTR7YHSLoi7yQXNJLUoMw+ZGc1yPOGCri6VokKqTlNjOQTyVWrQisuXbZSzMUk6a6pUsaPomTcVxDTbvYckd+AvIHlLsrSKvloTYCmBUKMEMctsCGmz5XumIq6Rm9YNb0qQtdpDbOLNM1ontL/72E435rmdHxDdF1Zpn8b4xd4W26NAWeBKb6nGLR/7S076FNOyUL384OHlaxHuUPCtJnt2VbD952wHrXg84tvL5ZSqNe3BjhGkziqOlD3vRth60htfMcSdyUE5RvE8oXRpCr/TJVYpu0GXLLbp3T+P3NfBbqPlNb8srSONWkjO1swNp3OaAP4t6O3vAydtOO/6lzqWO6fhBvn/hoZja0ISewTKA5hYbNqBdtMu60RtKx6OQyefhVi6cm1EiqLV4N3LcjHUVlh5GXrccN53oQa7SKD3sh46kKAOzKrWHK9CUB+W5H2MQWnkIpjvn9jTqmzDKZqJNubtBCc6ukDjlTjpu2UukSr0uxOak1F/qoBt9Rw0ml31iBWqEjJ1FM7Z+oZuyoDaodljcrxVbLFxISIzIbu0FIUu8eVhuhC4ewmOBcycI0y5OEXaD0BDOaRcnScCSxT4pYDh6QtSKxQNa3GSVg5clqXKciCjWlCK5bYo2hPox5J13oL4IpjTuA8T6yLy9FoqxFTEcqiqd9KnAHNTkI9Uit7TmY3cP8GDvfu5TJZw3oKZameYGT3BpkdztTYvZJzuGnCu16EIdXGSJirXsarx4zKR2FDxVS+V0Y0WB8uIg68PAtCaviJw+dmIFqh9y5DTxt3qcT6hREEaPyA+ub60LVXIZK304tZzsfJpL5Oa8ACzuoPCuhF2p0lxXxvNbBtb3oD93wVLBfz6EMggpDG1WMZ4pZ0Edm0q1cvFYhnvM3VhvKkN3+XCsRghilmtHp3HG24G/WKuDuMJ65A3hvBBKVoWSK5CP9xaOHGqvPReW6uT9ZOoaFldcKDqO2naNNbGOleDBq2ND2OC9BEqzUa6GbZUdr0YTtgKUysd7FevjrMwRPdMdbEgJTv9dPoPkqlBj6aeSnBd8Umqei5bcTPL5tOvH01cN7cNn5jVDN2Tcg0mAPT2IoWP/PYfP5UzXtlK09tNom0+uXNplBmc8eT/mwMFqtJyXuXDXjFAB7WyX041e6oamlmD49oLnpcixEdqfmtM581rPA/aWlCV73we9wkI1/lL/g2hJOXQqDB0qhjZ4EOpwVof0EFJUO2uRqsZLmY73yXFDTqp+pt7/NOMG6+H41yjxAwpNwPskHB+SI+bjdGu29eML6QLRKwRVXCJycTu/FPALF47zERbi/AoEBbFQq6WUvYIuKETYdJjGVHjGTCAOFZcxRSPVRez5LLwRz7bAuxB9VYF/fCqqwujsxL8yCfiYvYxptsjpIgObken1XD67tOCmwI9L2peKSZ5iT5GvxnRmmkszp+YzzZ/cqthdRFJ/dD1JXZq2vkxi0z9vZprzs9JzmuZ98pUe8tAcklPRtc0SbUZGm06YXZifpcil+gvIyer+/w1JUS/+p+t578nf+/Cbjx6tHXvwUCL4oyNfIX0OoR80LfjO+22Phn9/zat/lehav8uK57EB6VlHzwWeONcS/t3o6717QnuW29PJ56hU5V/N+BWRlXGsGrvV5Upnw9HrAQDLBZjtv/4FsC4HAEXeihfu0aelvrkwjMrYirIRnGY5mjq7/vBpgtZQpOJbQKDJs8pv4yyHZCIKEvf8nwFjlg2oE5BOj3XwXAKPopfvdYncXDvM4+C/usQ8MEeY3O0h7hEEN4NFb6NIroJ5/HgJijisT6Nwu5Hf3DAlBn4jG4Gey3FIvxVutBEKvs9ryy+uKXT+q6jEwa00sM3G5tbv7wbYTV7Cf+vw53gRVFtjHL2cCDtewKOp9XvfZjFeSVemubdbl/jsxJbQG43ExpGo9FKjk9omwOnyFC06rjHq4R+R4g58I6cPTm8ngDjLceygM7zE1CzvcuF9aofcglhGrCfnGvWX2mz+qU5kE9JzTznu/c5KsMJd0IfpPzz42lEg7hz9u3/pNnYIETs/fZGEiRukCyI8g4Ml6D56+C37LmQrpHP2yK9v5rlyvv6DY+A96f0s3QOf7kOUZmbKjuth5L3Mwa2jb7c+w3E7nEBvu0qRgGb1dvJjO/19979C6RKyCAk4q9E4Qeyicr+9/yRxhvQ9/A10wjyZIh0PvxtHDycrTn2dZ/X32PN2lFJPHfskiVEKQzczsW/H47Kr5N4ddNp8wWA7pT4N5WCVex5wT3r7z9ivsX8siNIt0Ns5juEhcPF8gDhH6Yu45Jd5Kjl7F7p3CbangVdl1Pc1wAcdPR0uWYaoqC852aBWOP8FzrDd3BMW/nzlVURcDnbuA4lHMYzmgYD24bsWHTkXl6E98ODL+Yj5gK9CvokrSQDncpci1JrNC+led3OISqR86qgADdCZeQ7lToeufuJN8iOBWYuhNw4HYVn3PsHRi+H1jxjncx0DysnsxR0sKT3M6NLjR5pDEt7xHQhaqI3Im+lhNnz+YRLYO9j70T+zTAM8+qTWjr/qwpIDdg/dHLX8vuD2tbSSghjCpk+vvytFLzX1UU42cr9rEHMK29ernnez5WAP7kSrMZjnwl9WuhFtv5Sil7t3HMPYycLu14MbMD/NdcAtijzf9mV2wtAudEJ2Eqi6exEVUUNjsc8EdPE0MK3Z1jxTH93eiW+Z7fpzsqGzsdf2tFJBdQRqageSFfMI9Vx6fV+3Xc48vFZ+3y0P3pqMoRc0nKBdB1KDZspXsYYfpASx38vbf402aVa480v0EPi4xB4xFFuTiqnn3i7REyOUEEDD2H7lHWj5PJ6rvRz+poFtx6XcxCGyX2fE7g43YqKb55Ab7hIg/MADEJyuR+3/MzSAISmxyN4qiN0SUG13t2TsK0XYUFMWyBLYR0XGWTupQCew00ZvNBNzq0MT5R4pRWdTE7rc4oM7fCxYkKqZe6NgN48/hhRUfZK23NYjjEkqR9PCzh56Y49nr0tRZKzc4eMDTHDJarGnxxYogHWNnVKi78dS19wq5T6MLdV2WR12+Ii+l5dCaFs7faiNPv7jH1ziF1LtVpFy44/oAUyxlpiw84fc+OPwuGbQ7v/hlTfci/tD/w+aIbnAIx90PkHxFchzRueb6vWxD+/1F/dbiEdT+wPNJyldjExbZ6z/4gXA9vNhh/iPT9r+Vcj77kwvGT+D/FnkYttvr6Z/96rlDcBuy58NIaqeZKakKbhqjUat5uVswhY2NdeknqAAMG2I9g7IjUdHhglM9SAKajqEu2oQnx3A7RWjqNRXc01pdanP50OdyBBsWldzTUVtRVVduLzSV19eZw8ErUbqaq6pL6uv8HiDAHj7aj0+FZC2LghaodJgqK6yrjRcFa6tqvYwlFciMS/nloZ+bDYWGsFGqHTs5S4pt+blJNvrrbmrFNjY+ooyT3EwXO0p9nqD4eKqUFlpscdT6wlWe70eT3nt3athPVttlxIoyxv1AD6dAYL2h8MalMFeVz4vNlkq9/qK3NXlcKnOy1HyrPH6KpFQwT/lvmruGYTcwbwcLdSaiirE4Xtj3rJKJFR6sa2Q9DDlsgINvMMwnltWTWuxwv6miPe1TKrilGkcqnYIYxSAGmtFhJZoy5Bqt1Qr27ZllqQFbjDN7EqTKO1u5Qg0Yn72+/mWwL1g/xcR7kM4jHA/wgMIA2nzymev8f8/JfDYhpVP03fV8jkgUE7Z01I3KOl7IdWccTQBccmAtjl1NgfPu+n/sF66ZRQz1CiyWAGT0z2IugdUpgQ8O9xjBdCUafa4jzvH/fQQOSFsRXkpAIkreQNORjfjLw//8KnlW16e5r/BFQ+VVT1HZIn7Hra8LTLF29oHhX2fKfbrq6eSsUL8ia4nE8ue6ffhH+q0C/lvMAvLzRM/WKCy/5aCkooX9PHf9TFD+0+s0MdGfezRx4f0kb33ka4ZXhqqk/R16mB52aQncA1opl+19npIT+MNh+vZ9nsgqsykiNQ9j1dEgulbHFekuEScem7gutUZIqLxm1D0w5BFJm1EQX877DNw37K8tyznLfpuKYcu+G9Z7lvaewuk2xEqS7w4qHUvmjD5iIpoVJ7j1VpByXONi1qjPDQhO53WMaWpZHJB2uKaC0TXzs5kii9lSWof7O8fblfn8CyTX5kuCbWFKCBKV1q3yF2n7jNlEFMa/ZCOu4ytwG9gGneeNBFiBGTSNQMi1E53ls9dWbsyc0m3O6uzVBSrv1dXoZRe1fMNHfcTfRydVv3GU+eLJ2/Jd/3pvwGgUP9Pm+ej+tDswsHz4AV6sNlyv9PedxaTSnhSRlpPFZNqtD+k4z6vdXVsGpN/n9aD7NUHml6+4bXY15sP33kmdukVXz/KuMUz5HvnP79/V+SjbcEvLXn93a/u2l/MfPPpVYbfhKopudxqeYRhFGQuRNpMTq0cORzayTS6qkK8ebmwYwSSrBMK0I2rtXjgugmLQpux2tuIsE5CQ1LAgtTjXGpFnRCdZiys8qFtO/5aq9SpNWj7avdn6/d8pP05W78H5GVc64qFCnCjp0PQk804uiWUKn3V/xqU0io7DXyTj7TTmiJBLhGc75RwkQFIxw+Q1iq5+H4AktorcQf78EayHbr1Bfy7U4Kw9uPFYBhQrBIpzwG8udwhl9CjiOlCGesekDIXW4Nhis3WunNoX3LrVmP/ciMp0fxgMxszinNm0rpoRSSNhhZdbY+zxpz1yCAkkmL+DFPA29Pj5mSKF/SN13Jw5JSE2c9ZBybSAUWEc7VgGbUBPVQPEA2XkolUId4Du23h1YpwhyjkSOAOYTzgTsKUduIcjEvI1h5+X9hJByKC3dZLRM06SLYHo70H10AFA+zWiDXDTbhuBM1GUN6Ml7Yu1N2IlcRG9M4AHMK34no9FixLNKUB5CiVQApF6QD6tg2t2Alw0x4sAR/AN45akhTX4610m6yBFPegPvLdB6pe9HgpypYifR0Ca25DeR+O61CqHHFt4GgQ5XokBqgL5avBqaKv6IUhkTtQpgx5NkpOB8BHm7hRtnQXZFeKFh7AtQ88t6LVvN6FtrHFe8BHWbLFTYivRb1Nejmd+btQrhn0PGh/C7S3BTn6MV/uA9xkB449kFQXqAyi1igo3ggeqpBG0OAd+LdVzsTbwEenLFWM0t2YpbtBawti+mEVFk7eAP7Pvr9zOBKXSPgUmcWQ13AtvuXbFZEosRKk4qNCEuw0CFTOEBA5bjSeeDKichQSgphOhUIrwZq5cLah1HRQVRjdH5JICgWMIhKSUKw+ibAhLQvJxmXvYXSKhV+zbnXk2QX6ftC34/As0Bjpc3DZ8W52BB0hXSUSoQgq04YqBtsl1tC2Pqw+G06Qw9oCYymIVgkolyCW+EdS34l/folb8qOdQxzKuXxcyRCPyCmalOk1MdOEsVFOnnbwm8SESqQlp/hm4PtrkkhLNf0PSjQVrTc1yX5lykEEbJsJWY5ApuQ7/ebwZaIvMbXwx2ecv5thInwrLc5qJRErfolb4V+fRL/Kh33Zm8SD0g61HJT363/FUibEznZLvZsmJTnhbZNTHzmypkBPEnu6Wd6EUhMl0WKWrq6QLaRG9cHiRXykwusStVSEtg9hquiRSC5avlJ98sUkxM6SL4+qDr7ZuCHV1HSscMO8CzBPCsWbLtmriF3Vkk1PKyZ2dZa0bKR9cZY0L9KenCWtBGmv6DTL/kfcThsmwY0S09Qm/hsAAP//AwBQSwMEFAAGAAgAAAAhABWvqjy9AAAAKwEAACMAAAB4bC93b3Jrc2hlZXRzL19yZWxzL3NoZWV0MS54bWwucmVsc4SPzQrCMBCE74LvEPZu0noQkaZeRPAq9QGWZPuDbRKy8advby6CguBtZ5f9ZqbaP6dR3Cny4J2GUhYgyBlvB9dpuDTH1RYEJ3QWR+9Iw0wM+3q5qM40YspP3A+BRaY41tCnFHZKselpQpY+kMuX1scJU5axUwHNFTtS66LYqPjJgPqLKU5WQzzZEkQzh+z8n+3bdjB08OY2kUs/LJSN+MjNMhJjR0mDlO8dv4dS5sig6kp9VaxfAAAA//8DAFBLAwQUAAYACAAAACEAhepO16MAAADRAAAAEAAAAHhsL2NhbGNDaGFpbi54bWxEjsEKwjAQRO+C/xD2btMqiEjTHqx+gX5ASNcmkGxKNoj+vRFKvQzs22Fm2v4dvHhhYhdJQVPVIJBMHB1NCh732+4EgrOmUftIqOCDDH233bRGe3Ox2pEoCcQKbM7zWUo2FoPmKs5I5fOMKehczjRJnhPqkS1iDl7u6/ooQwmArjUiKRgaEK5sAOF/Khd8XXEp+ePhsLiLT65jui8AAAD//wMAUEsDBBQABgAIAAAAIQAXpNgjgQEAAMMCAAARAAgBZG9jUHJvcHMvY29yZS54bWwgogQBKKAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACkkrtOwzAYhXck3sHyBBKpc0FVZaVB5SYGCpXaistm2T9tROJEtqF0ZIGB10iZmOF18ig46YUiGJAY/Z/jT+c/drj3kCboHpSOM9nGXsPFCCTPRCxHbTwcHDstjLRhUrAkk9DGU9B4L9rcCHlOeaagp7IclIlBI0uSmvK8jcfG5JQQzceQMt2wDmnFm0ylzNijGpGc8Vs2AuK7bpOkYJhghpEK6OQrIl4gBV8h8zuV1ADBCSSQgjSaeA2PfHkNqFT/eqFW1pxpbKa53WkRd50t+FxcuR90vDJOJpPGJKhj2Pweueye9utVnVhWXXHAUSg45QqYyVR0ONw/utpBnf7JcHDeP0FbZfFazh7L4q2cPe+gsngqi/d6UJSzl7L42Ead7lbvbDska5Sq8YRp07WPcxOD2J/+B/wTZhPXBc1jg0B2ZTovaKlcBAeHg2Mc+a7fdNzA8VsDz6W7Leq1rqus3+5XFcwH6SLxH4kBDTzq+WvEJSAKyY9vF30CAAD//wMAUEsDBBQABgAIAAAAIQBhSQkQiQEAABEDAAAQAAgBZG9jUHJvcHMvYXBwLnhtbCCiBAEooAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJySQW/bMAyF7wP6HwzdGzndUAyBrGJIV/SwYQGStmdNpmOhsiSIrJHs14+20dTZeuqN5Ht4+kRJ3Rw6X/SQ0cVQieWiFAUEG2sX9pV42N1dfhUFkgm18TFAJY6A4kZffFKbHBNkcoAFRwSsREuUVlKibaEzuGA5sNLE3BniNu9lbBpn4Tbalw4CyauyvJZwIAg11JfpFCimxFVPHw2tox348HF3TAys1beUvLOG+Jb6p7M5Ymyo+H6w4JWci4rptmBfsqOjLpWct2prjYc1B+vGeAQl3wbqHsywtI1xGbXqadWDpZgLdH94bVei+G0QBpxK9CY7E4ixBtvUjLVPSFk/xfyMLQChkmyYhmM5985r90UvRwMX58YhYAJh4Rxx58gD/mo2JtM7xMs58cgw8U4424FvOnPON16ZT/onex27ZMKRhVP1w4VnfEi7eGsIXtd5PlTb1mSo+QVO6z4N1D1vMvshZN2asIf61fO/MDz+4/TD9fJ6UX4u+V1nMyXf/rL+CwAA//8DAFBLAQItABQABgAIAAAAIQDfE5pPnQEAAL8FAAATAAAAAAAAAAAAAAAAAAAAAABbQ29udGVudF9UeXBlc10ueG1sUEsBAi0AFAAGAAgAAAAhALVVMCP0AAAATAIAAAsAAAAAAAAAAAAAAAAA1gMAAF9yZWxzLy5yZWxzUEsBAi0AFAAGAAgAAAAhACRcbkjeBAAAsg4AAA8AAAAAAAAAAAAAAAAA+wYAAHhsL3dvcmtib29rLnhtbFBLAQItABQABgAIAAAAIQAGhP5oJwEAALkDAAAaAAAAAAAAAAAAAAAAAAYMAAB4bC9fcmVscy93b3JrYm9vay54bWwucmVsc1BLAQItABQABgAIAAAAIQD5uuqIfQYAAPMXAAAYAAAAAAAAAAAAAAAAAG0OAAB4bC93b3Jrc2hlZXRzL3NoZWV0MS54bWxQSwECLQAUAAYACAAAACEA9mC0QbgHAAARIgAAEwAAAAAAAAAAAAAAAAAgFQAAeGwvdGhlbWUvdGhlbWUxLnhtbFBLAQItABQABgAIAAAAIQBRjICvqQMAAMsSAAANAAAAAAAAAAAAAAAAAAkdAAB4bC9zdHlsZXMueG1sUEsBAi0AFAAGAAgAAAAhAJoujTEbAgAAOAcAABQAAAAAAAAAAAAAAAAA3SAAAHhsL3NoYXJlZFN0cmluZ3MueG1sUEsBAi0AFAAGAAgAAAAhAFCJqBiRBAAAdRcAABgAAAAAAAAAAAAAAAAAKiMAAHhsL2RyYXdpbmdzL2RyYXdpbmcxLnhtbFBLAQItABQABgAIAAAAIQCiWv874G8AAAAQAQARAAAAAAAAAAAAAAAAAPEnAAB4bC92YmFQcm9qZWN0LmJpblBLAQItABQABgAIAAAAIQAVr6o8vQAAACsBAAAjAAAAAAAAAAAAAAAAAACYAAB4bC93b3Jrc2hlZXRzL19yZWxzL3NoZWV0MS54bWwucmVsc1BLAQItABQABgAIAAAAIQCF6k7XowAAANEAAAAQAAAAAAAAAAAAAAAAAP6YAAB4bC9jYWxjQ2hhaW4ueG1sUEsBAi0AFAAGAAgAAAAhABek2COBAQAAwwIAABEAAAAAAAAAAAAAAAAAz5kAAGRvY1Byb3BzL2NvcmUueG1sUEsBAi0AFAAGAAgAAAAhAGFJCRCJAQAAEQMAABAAAAAAAAAAAAAAAAAAh5wAAGRvY1Byb3BzL2FwcC54bWxQSwUGAAAAAA4ADgCUAwAARp8AAAAA";

function normalizeTdPlantExcelPath(raw){
  return String(raw || "").trim().replace(/^["']|["']$/g, "").trim();
}

function getTdPlantExcelFileName(){
  try{
    var saved = normalizeTdPlantExcelPath(localStorage.getItem(TD_PLANT_EXCEL_FILE_NAME_STORAGE_KEY) || "");
    if(saved) return saved;
    var legacyPath = normalizeTdPlantExcelPath(localStorage.getItem(TD_PLANT_EXCEL_PATH_STORAGE_KEY) || "");
    if(!legacyPath) return "";
    var normalized = legacyPath.replace(/\\/g, "/");
    return normalized.split("/").pop() || "";
  }catch(e){
    return "";
  }
}

function saveTdPlantExcelFileName(name){
  var clean = normalizeTdPlantExcelPath(name);
  try{
    if(clean){
      localStorage.setItem(TD_PLANT_EXCEL_FILE_NAME_STORAGE_KEY, clean);
    }else{
      localStorage.removeItem(TD_PLANT_EXCEL_FILE_NAME_STORAGE_KEY);
    }
    localStorage.removeItem(TD_PLANT_EXCEL_PATH_STORAGE_KEY);
  }catch(e){}
  return clean;
}

function isValidTdPlantExcelPath(path){
  return /\.(xlsm|xlsx|xlsb|xls)$/i.test(normalizeTdPlantExcelPath(path));
}

function openTdPlantExcelHandleDb(){
  return new Promise(function(resolve, reject){
    if(typeof indexedDB === "undefined"){
      resolve(null);
      return;
    }
    try{
      var request = indexedDB.open(TD_PLANT_EXCEL_HANDLE_DB_NAME, 1);
      request.onupgradeneeded = function(){
        var db = request.result;
        if(db && !db.objectStoreNames.contains(TD_PLANT_EXCEL_HANDLE_STORE_NAME)){
          db.createObjectStore(TD_PLANT_EXCEL_HANDLE_STORE_NAME);
        }
      };
      request.onsuccess = function(){
        resolve(request.result || null);
      };
      request.onerror = function(){
        reject(request.error || new Error("Could not open Excel file storage."));
      };
    }catch(err){
      reject(err);
    }
  });
}

function loadTdPlantExcelHandleFromDb(){
  return openTdPlantExcelHandleDb().then(function(db){
    return new Promise(function(resolve){
      if(!db){
        resolve(null);
        return;
      }
      try{
        var tx = db.transaction(TD_PLANT_EXCEL_HANDLE_STORE_NAME, "readonly");
        var store = tx.objectStore(TD_PLANT_EXCEL_HANDLE_STORE_NAME);
        var request = store.get(TD_PLANT_EXCEL_HANDLE_KEY);
        request.onsuccess = function(){
          resolve(request.result || null);
          try{ db.close(); }catch(ignoreClose){}
        };
        request.onerror = function(){
          resolve(null);
          try{ db.close(); }catch(ignoreClose){}
        };
      }catch(err){
        resolve(null);
        try{ db.close(); }catch(ignoreClose){}
      }
    });
  }).catch(function(){
    return null;
  });
}

function saveTdPlantExcelHandleToDb(handle){
  return openTdPlantExcelHandleDb().then(function(db){
    return new Promise(function(resolve, reject){
      if(!db){
        resolve(false);
        return;
      }
      try{
        var tx = db.transaction(TD_PLANT_EXCEL_HANDLE_STORE_NAME, "readwrite");
        var store = tx.objectStore(TD_PLANT_EXCEL_HANDLE_STORE_NAME);
        store.put(handle, TD_PLANT_EXCEL_HANDLE_KEY);
        tx.oncomplete = function(){
          resolve(true);
          try{ db.close(); }catch(ignoreClose){}
        };
        tx.onerror = function(){
          reject(tx.error || new Error("Could not save Excel file handle."));
          try{ db.close(); }catch(ignoreClose){}
        };
      }catch(err){
        reject(err);
        try{ db.close(); }catch(ignoreClose){}
      }
    });
  });
}

function updateTdPlantExcelUi(){
  var btn = document.getElementById("td-plant-open-excel-btn");
  var bar = document.getElementById("td-plant-excel-path-bar");
  var display = document.getElementById("td-plant-excel-path-display");
  if(btn){
    btn.classList.remove("td-plant-btn-no-path");
  }
  if(bar) bar.classList.add("hidden");
  if(display){
    display.textContent = "";
    display.title = "";
  }
  refreshTdPlantSourceUi();
}

function getTdPlantPathPicker(){
  return document.getElementById("td-plant-path-picker");
}

function restoreTdPlantExcelHandle(){
  return loadTdPlantExcelHandleFromDb().then(function(handle){
    tdPlantExcelHandle = handle || null;
    if(tdPlantExcelHandle && !getTdPlantExcelFileName()){
      saveTdPlantExcelFileName(tdPlantExcelHandle.name || TD_PLANT_EXCEL_FILE_NAME);
    }
    updateTdPlantExcelUi();
    return tdPlantExcelHandle;
  });
}

function rememberTdPlantExcelSelection(handle, file){
  var fileName = normalizeTdPlantExcelPath(file && file.name ? file.name : (handle && handle.name ? handle.name : ""));
  if(!isValidTdPlantExcelPath(fileName)){
    showToast("⚠ Please choose an Excel workbook");
    return Promise.resolve(false);
  }
  tdPlantExcelHandle = handle || null;
  tdPlantExcelTransientFile = file || null;
  saveTdPlantExcelFileName(fileName);
  var persistPromise = handle ? saveTdPlantExcelHandleToDb(handle).catch(function(err){
    console.warn("Could not persist Excel file handle:", err);
    return false;
  }) : Promise.resolve(false);
  return persistPromise.then(function(){
    updateTdPlantExcelUi();
    showToast("✅ Excel file selected");
    return true;
  });
}

function triggerTdPlantInputPicker(){
  var picker = getTdPlantPathPicker();
  if(!picker) return;
  try{
    picker.value = "";
  }catch(ignorePickerReset){}
  picker.click();
}

function pickTdPlantExcelWorkbook(){
  if(typeof window !== "undefined" && typeof window.showOpenFilePicker === "function"){
    return window.showOpenFilePicker({
      multiple: false,
      excludeAcceptAllOption: false,
      types: [{
        description: "Excel Workbook",
        accept: {
          "application/vnd.ms-excel": [".xls"],
          "application/vnd.ms-excel.sheet.macroEnabled.12": [".xlsm"],
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
          "application/vnd.ms-excel.sheet.binary.macroEnabled.12": [".xlsb"]
        }
      }]
    }).then(function(handles){
      var handle = handles && handles[0];
      if(!handle || handle.kind !== "file") return false;
      return handle.getFile().then(function(file){
        return rememberTdPlantExcelSelection(handle, file);
      });
    }).catch(function(err){
      if(err && err.name === "AbortError") return false;
      console.warn("showOpenFilePicker failed, falling back to input:", err);
      triggerTdPlantInputPicker();
      return false;
    });
  }
  triggerTdPlantInputPicker();
  return Promise.resolve(false);
}

function handleTdPlantPathPickerChange(event){
  var picker = event && event.target ? event.target : getTdPlantPathPicker();
  var file = picker && picker.files ? picker.files[0] : null;
  if(!file) return;
  try{
    if(picker) picker.value = "";
  }catch(ignorePickerReset){}
  return rememberTdPlantExcelSelection(null, file);
}

function maybePromptTdPlantExcelPath(){
  updateTdPlantExcelUi();
}

function parseTdPlantHelperJson(text){
  if(!text) return {};
  try{
    return JSON.parse(text);
  }catch(ignoreParseError){
    return {};
  }
}

function requestTdPlantLocalHelper(baseUrl){
  return fetch(baseUrl + "/open-excel", {
    method: "POST",
    mode: "cors",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      action: "open-excel",
      workbook: getTdPlantCurrentExcelFileName(),
      source: "td-update-data-button"
    })
  }).then(function(response){
    return response.text().then(function(text){
      var payload = parseTdPlantHelperJson(text);
      if(response.ok && payload && payload.ok) return payload;
      var msg = payload && (payload.error || payload.message);
      if(!msg) msg = "Local helper request failed (" + response.status + ")";
      throw new Error(msg);
    });
  });
}

function openTdPlantExcelViaLocalHelper(index, lastErr){
  if(index >= TD_LOCAL_EXCEL_HELPER_BASE_URLS.length){
    return Promise.reject(lastErr || new Error("Local Excel helper is not running on this PC."));
  }
  return requestTdPlantLocalHelper(TD_LOCAL_EXCEL_HELPER_BASE_URLS[index]).catch(function(err){
    return openTdPlantExcelViaLocalHelper(index + 1, err);
  });
}

function openTdPlantExcelPath(path){
  return openTdPlantExcelViaLocalHelper(0);
}

function handleTdPlantOpenExcel(){
  showToast("🔄 Opening Excel workbook...");
  return openTdPlantExcelViaLocalHelper(0).then(function(payload){
    showToast("✅ " + getTdPlantOpenWorkbookLabel() + " opened");
    return payload;
  }).catch(function(err){
    console.warn("Local Excel helper request failed:", err);
    if(downloadTdPlantExcelWorkbook({
      message: "🌐 Local helper is unavailable on this device. Downloading the Excel workbook instead.",
      errorMessage: "⚠ Local helper is unavailable and the workbook could not be downloaded."
    })){
      return { ok: true, fallback: "downloaded-workbook" };
    }
    throw err;
  });
}

function downloadTdPlantExcelWorkbook(options){
  var opts = options || {};
  try{
    var byteChars = atob(TD_PLANT_EXCEL_B64);
    var byteArr = new Uint8Array(byteChars.length);
    for(var i = 0; i < byteChars.length; i++) byteArr[i] = byteChars.charCodeAt(i);
    var blob = new Blob([byteArr], { type: "application/vnd.ms-excel.sheet.macroEnabled.12" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = TD_PLANT_EXCEL_FILE_NAME;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast(opts.message || "⬇ Excel workbook downloaded");
    return true;
  }catch(e){
    console.warn("TST workbook download failed:", e);
    showToast(opts.errorMessage || "⚠ Could not download Excel workbook");
    return false;
  }
}

function updateTempSaveButtonLabel(){
  var btn = document.getElementById("td-save-btn");
  if(!btn) return;
  btn.textContent = tdEditingIndex >= 0 ? "💾 UPDATE TST DATA" : "💾 SAVE TST DATA";
}

function setTempEditMode(idx){
  tdEditingIndex = (typeof idx === "number" && idx >= 0) ? idx : -1;
  updateTempSaveButtonLabel();
  if(isTempDataTabActive()){
    refreshTdPlantLiveHealthState();
  }
}

function getTdProcessFieldInput(binding){
  return binding ? document.getElementById(binding.inputId) : null;
}

function getTdProcessBindingByKey(bindingKey){
  if(!Array.isArray(TD_PROCESS_FIELD_BINDINGS)) return null;
  for(var i = 0; i < TD_PROCESS_FIELD_BINDINGS.length; i++){
    if(TD_PROCESS_FIELD_BINDINGS[i] && TD_PROCESS_FIELD_BINDINGS[i].key === bindingKey){
      return TD_PROCESS_FIELD_BINDINGS[i];
    }
  }
  return null;
}

function isTempDataTabActive(){
  var panel = document.getElementById("tab-tempdata");
  return !!(panel && panel.classList.contains("tab-active"));
}

function isTdPlantRefreshTabActive(){
  return isTempDataTabActive() || (typeof isCuboidTabActive === "function" && isCuboidTabActive());
}

function parseTdProcessNumericValue(raw){
  if(raw === null || raw === undefined) return null;
  var token = String(raw).trim().replace(/,/g, "");
  if(!token) return null;
  var num = Number(token);
  return isFinite(num) ? num : null;
}

function formatTdProcessNumericValue(raw, decimals){
  var num = parseTdProcessNumericValue(raw);
  if(num === null) return raw == null ? "" : String(raw).trim();
  var places = typeof decimals === "number" ? decimals : 2;
  return num.toFixed(places)
    .replace(/\.0+$/, "")
    .replace(/(\.\d*?)0+$/, "$1");
}

function getTdConfiguredHguLoadDivisor(){
  var divisor = null;
  try{
    if(typeof window.getActiveReformerHguLoadDivisor === "function"){
      divisor = window.getActiveReformerHguLoadDivisor();
    }
  }catch(ignoreHguDivisorError){}
  return (typeof divisor === "number" && isFinite(divisor) && divisor > 0)
    ? divisor
    : TD_HGU_LOAD_DIVISOR;
}

function normalizeTdHguLoadPercent(raw){
  var num = parseTdProcessNumericValue(raw);
  if(num === null) return null;
  var divisor = getTdConfiguredHguLoadDivisor();
  if(Math.abs(num) > TD_HGU_LOAD_RAW_THRESHOLD && divisor > 0){
    num = (num / divisor) * 100;
  }
  return num;
}

function formatTdProcessFieldValue(bindingOrKey, raw){
  var key = typeof bindingOrKey === "string"
    ? bindingOrKey
    : (bindingOrKey && bindingOrKey.key ? bindingOrKey.key : "");
  if(raw === null || raw === undefined) return "";
  if(key === "hguLoad"){
    var pct = normalizeTdHguLoadPercent(raw);
    return pct === null ? String(raw).trim() : formatTdProcessNumericValue(pct, 2);
  }
  if(key === "feedFlowMixingPoint"){
    return formatTdProcessNumericValue(raw, 2);
  }
  return String(raw).trim();
}

function getTdProcessEntryValue(entry, key){
  if(!entry) return "";
  var direct = entry[key];
  if(direct != null && String(direct).trim() !== "") return direct;
  if(key === "feedFlowMixingPoint"){
    var legacyRaw = parseTdProcessNumericValue(entry.hguLoad);
    if(legacyRaw !== null && Math.abs(legacyRaw) > TD_HGU_LOAD_RAW_THRESHOLD){
      return legacyRaw;
    }
  }
  return "";
}

function getTempEntryFieldDisplayValue(entry, key){
  if(!entry) return "—";
  var formatted = formatTdProcessFieldValue(key, getTdProcessEntryValue(entry, key));
  return formatted || "—";
}

function getTempEntryFieldFilterValue(entry, key){
  if(!entry) return NaN;
  if(key === "hguLoad"){
    var pct = normalizeTdHguLoadPercent(getTdProcessEntryValue(entry, key));
    return pct === null ? NaN : pct;
  }
  return parseSavedEntryFilterNumber(getTdProcessEntryValue(entry, key));
}

function readTdProcessFieldInputs(){
  var values = {};
  TD_PROCESS_FIELD_BINDINGS.forEach(function(binding){
    var input = getTdProcessFieldInput(binding);
    values[binding.key] = input ? formatTdProcessFieldValue(binding, input.value) : "";
  });
  return values;
}

function writeTdProcessFieldInputs(entry){
  TD_PROCESS_FIELD_BINDINGS.forEach(function(binding){
    var input = getTdProcessFieldInput(binding);
    if(input) input.value = formatTdProcessFieldValue(binding, getTdProcessEntryValue(entry, binding.key));
  });
}

function clearTdProcessFieldInputs(){
  TD_PROCESS_FIELD_BINDINGS.forEach(function(binding){
    var input = getTdProcessFieldInput(binding);
    if(input) input.value = "";
  });
}

function getTdPlantRefreshSelect(){
  return document.getElementById("td-plant-refresh-interval");
}

function getTdPlantMappedBindings(){
  return TD_PROCESS_FIELD_BINDINGS.filter(function(binding){
    return !!binding.plantTagId;
  });
}

function setTdPlantConfigBarVisible(show, text){
  var bar = document.getElementById("td-plant-config-bar");
  if(!bar) return;
  bar.style.display = show ? "block" : "none";
  if(text) bar.textContent = text;
}

function getTdPlantLiveWarningCompactText(level, text){
  var message = String(text || "").trim();
  var normalized = message.toLowerCase();
  if(!message) return "";
  if(normalized.indexOf("no data received yet") !== -1){
    return "No Excel data yet";
  }
  if(normalized.indexOf("excel has not pushed in over 10 minutes") !== -1){
    return "Stale > 10 min";
  }
  if(level === "error"){
    if(normalized.indexOf("not configured") !== -1){
      return "Config required";
    }
    return "Import issue";
  }
  return message.length > 38 ? (message.slice(0, 35) + "...") : message;
}

function setTdPlantLiveWarning(level, text){
  var bar = document.getElementById("td-plant-live-warning");
  var inlineBar = document.getElementById("td-plant-live-warning-inline");
  var inlineText = document.getElementById("td-plant-live-warning-inline-text");
  if(!bar) return;
  if(!text){
    bar.style.display = "none";
    bar.textContent = "";
    if(inlineBar){
      inlineBar.style.display = "none";
      inlineBar.title = "";
    }
    if(inlineText){
      inlineText.textContent = "";
    }
    return;
  }
  var bg = "rgba(251,191,36,0.08)";
  var border = "rgba(251,191,36,0.2)";
  var color = "#fbbf24";
  if(level === "error"){
    bg = "rgba(248,113,113,0.08)";
    border = "rgba(248,113,113,0.22)";
    color = "#fca5a5";
  }
  bar.style.display = "block";
  bar.style.background = bg;
  bar.style.border = "1px solid " + border;
  bar.style.color = color;
  bar.textContent = text;
  if(inlineBar){
    inlineBar.style.display = "inline-flex";
    inlineBar.style.background = bg;
    inlineBar.style.border = "1px solid " + border;
    inlineBar.style.color = color;
    inlineBar.title = text;
  }
  if(inlineText){
    inlineText.textContent = getTdPlantLiveWarningCompactText(level, text);
  }
}

function setTdPlantImportStatus(state, text){
  var dot = document.getElementById("td-plant-status-dot");
  var label = document.getElementById("td-plant-status-text");
  if(dot){
    var color = "#64748b";
    var glow = "0 0 0 1px rgba(255,255,255,0.18) inset";
    if(state === "online"){
      color = "#34d399";
      glow = "0 0 14px rgba(52,211,153,0.45), 0 0 0 1px rgba(255,255,255,0.22) inset";
    }else if(state === "syncing"){
      color = "#fbbf24";
      glow = "0 0 14px rgba(251,191,36,0.35), 0 0 0 1px rgba(255,255,255,0.22) inset";
    }else if(state === "stale"){
      color = "#fbbf24";
      glow = "0 0 14px rgba(251,191,36,0.38), 0 0 0 1px rgba(255,255,255,0.22) inset";
    }else if(state === "offline"){
      color = "#f87171";
      glow = "0 0 14px rgba(248,113,113,0.28), 0 0 0 1px rgba(255,255,255,0.16) inset";
    }
    dot.style.background = color;
    dot.style.boxShadow = glow;
  }
  if(label) label.textContent = text || "";
}

function isTdPlantImportConfigured(){
  if(isTdPlantDemoMode()) return true;
  return !!(typeof fetch === "function" && getTdPlantSupabaseUrl() && getTdPlantSupabaseKey());
}

function parseTdPlantDate(raw){
  if(!raw) return null;
  var dt = raw instanceof Date ? raw : new Date(raw);
  return isFinite(dt.getTime()) ? dt : null;
}

function formatTdPlantTime(dt){
  return dt ? dt.toLocaleTimeString([], {hour:"2-digit", minute:"2-digit", second:"2-digit"}) : "—";
}

function formatTdPlantDateTime(dt){
  if(!dt) return "—";
  return dt.toLocaleDateString([], {day:"2-digit", month:"short"}) + " " + formatTdPlantTime(dt);
}

function getTdPlantMinutesAgo(dt){
  if(!dt) return null;
  return Math.round((Date.now() - dt.getTime()) / 60000);
}

function getTdPlantAgoLabel(dt){
  var mins = getTdPlantMinutesAgo(dt);
  if(mins == null) return "";
  if(mins < 1) return "just now";
  if(mins === 1) return "1 min ago";
  if(mins < 60) return mins + " min ago";
  var hrs = Math.round(mins / 60);
  if(hrs === 1) return "1 hr ago";
  return hrs + " hr ago";
}

function getTdPlantBucketDate(raw){
  var dt = parseTdPlantDate(raw);
  if(!dt) return null;
  var bucket = new Date(dt.getTime());
  bucket.setSeconds(0, 0);
  bucket.setMinutes(Math.floor(bucket.getMinutes() / TD_PLANT_PUSH_INTERVAL_MINUTES) * TD_PLANT_PUSH_INTERVAL_MINUTES);
  return bucket;
}

function getTdPlantBucketKey(raw){
  var dt = raw instanceof Date ? raw : getTdPlantBucketDate(raw);
  if(!dt) return "";
  return dt.getFullYear()
    + "-" + String(dt.getMonth() + 1).padStart(2, "0")
    + "-" + String(dt.getDate()).padStart(2, "0")
    + " " + String(dt.getHours()).padStart(2, "0")
    + ":" + String(dt.getMinutes()).padStart(2, "0");
}

function formatTdPlantStatMoment(dt){
  if(!dt) return "—";
  var ago = getTdPlantAgoLabel(dt);
  return ago ? (formatTdPlantTime(dt) + " (" + ago + ")") : formatTdPlantTime(dt);
}

function formatCuboidReformerSummaryValue(key, rawDisplay){
  var display = String(rawDisplay == null ? "" : rawDisplay).trim();
  if(!display) return "—";
  if(/[%°]/.test(display)) return display;
  if(key === "psa1Og" || key === "psa2Og" || key === "ngFuelFlow"){
    var flowInt = parseTdProcessNumericValue(display);
    return flowInt === null ? display : Math.round(flowInt).toLocaleString("en-US");
  }
  if(key === "naphthaFuel"){
    var naphthaNum = parseTdProcessNumericValue(display);
    return naphthaNum === null
      ? display
      : naphthaNum.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 1 });
  }
  if(key === "hguLoad") return display + "%";
  if(key === "abCot" || key === "cdCot" || key === "flueGas") return display + "°C";
  if(key === "excessO2" || key === "methaneSlip") return display + "%";
  return display;
}

function splitCuboidReformerSummaryDisplay(key, rawDisplay){
  var display = String(rawDisplay == null ? "" : rawDisplay).trim() || "—";
  var tempMatch;
  var pctMatch;
  var decMatch;
  if(display === "—") return { main:"—", tail:"" };
  if(key === "abCot" || key === "cdCot" || key === "flueGas"){
    tempMatch = display.match(/^(-?[\d,]+)(\.\d+)?(°C)$/);
    if(tempMatch){
      return {
        main: tempMatch[1],
        tail: (tempMatch[2] || "") + tempMatch[3]
      };
    }
  }
  if(key === "hguLoad" || key === "excessO2" || key === "methaneSlip"){
    pctMatch = display.match(/^(.+?)(%)$/);
    if(pctMatch){
      return {
        main: pctMatch[1],
        tail: pctMatch[2]
      };
    }
  }
  if(key === "naphthaFuel"){
    decMatch = display.match(/^(-?[\d,]+)(\.\d+)$/);
    if(decMatch){
      return {
        main: decMatch[1],
        tail: decMatch[2]
      };
    }
  }
  return { main: display, tail:"" };
}

function setCuboidReformerSummaryFieldContent(el, key, display){
  if(!el) return;
  var parts = splitCuboidReformerSummaryDisplay(key, display);
  var mainEl = el.querySelector(".cuboid-param-main");
  var tailEl = el.querySelector(".cuboid-param-unit");
  if(mainEl && tailEl){
    mainEl.textContent = parts.main || "—";
    tailEl.textContent = parts.tail || "";
    tailEl.style.display = parts.tail ? "" : "none";
    el.classList.toggle("is-empty", parts.main === "—" && !parts.tail);
  }else{
    el.textContent = display;
  }
}

function getCuboidReformerBindingState(key){
  var binding = getTdProcessBindingByKey(key);
  var display = "";
  var title = "";
  var numericValue = null;
  if(binding){
    var resolvedTagId = getTdPlantBindingTagId(binding);
    var row = resolvedTagId && tdPlantLatestByTag && tdPlantLatestByTag.get ? tdPlantLatestByTag.get(resolvedTagId) : null;
    if(row){
      display = formatTdProcessFieldValue(binding, row.value);
      title = (row.label || binding.exportLabel || key)
        + (row.synced_at ? (" · PHD " + formatTdPlantDateTime(parseTdPlantDate(row.synced_at))) : "")
        + ((row.pushed_at || row.synced_at) ? (" · Excel " + formatTdPlantDateTime(parseTdPlantDate(row.pushed_at || row.synced_at))) : "");
    }else{
      var input = getTdProcessFieldInput(binding);
      if(input){
        display = formatTdProcessFieldValue(binding, input.value);
        title = input.title || binding.exportLabel || key;
      }
    }
  }
  numericValue = parseTdProcessNumericValue(display);
  return {
    binding: binding,
    display: display,
    title: title,
    numericValue: numericValue
  };
}

function getCuboidReformerSummaryFieldState(key){
  if(key === "ngFuelFlow"){
    var ngLive = getCuboidReformerBindingState("naphthaTipP"); /* FIC-6311 NG fuel flow, Nm3/h */
    if(ngLive && ngLive.numericValue !== null && isFinite(ngLive.numericValue) && ngLive.numericValue >= 0){
      return { display: Math.round(ngLive.numericValue).toLocaleString("en-US"), title: "NG fuel flow FIC-6311 (Nm³/h), live" };
    }
    var psa1State = getCuboidReformerBindingState("psa1Og");
    var psa2State = getCuboidReformerBindingState("psa2Og");
    var naphthaState = getCuboidReformerBindingState("naphthaFuel");
    var hasFuelInputs = psa1State.numericValue !== null || psa2State.numericValue !== null || naphthaState.numericValue !== null;
    if(!hasFuelInputs || typeof calcReformerMetrics !== "function"){
      return {
        display: "—",
        title: "Estimated from current PSA-1, PSA-2, and Naphtha flow values"
      };
    }
    var metrics = calcReformerMetrics({
      psa1Flow: psa1State.numericValue,
      psa2Flow: psa2State.numericValue,
      naphthaFuel: naphthaState.numericValue
    });
    return {
      display: formatCuboidReformerSummaryValue(key, metrics && isFiniteNumber(metrics.ngFuelFlow) ? formatValue(metrics.ngFuelFlow, 0) : ""),
      title: "Estimated NG fuel flow · max(0, 2400 - (totalOffGas x 0.018) - (naphthaMassTph x 0.12))"
    };
  }
  var state = getCuboidReformerBindingState(key);
  return {
    display: formatCuboidReformerSummaryValue(key, state.display),
    title: state.title
  };
}

function renderCuboidReformerSummary(){
  var root = document.getElementById("stack-cuboid-live-summary");
  if(!root) return;
  [
    { key:"hguLoad", id:"stack-cuboid-live-hgu" },
    { key:"abCot", id:"stack-cuboid-live-abcot" },
    { key:"cdCot", id:"stack-cuboid-live-cdcot" },
    { key:"flueGas", id:"stack-cuboid-live-flue" },
    { key:"excessO2", id:"stack-cuboid-live-o2" },
    { key:"methaneSlip", id:"stack-cuboid-live-slip" },
    { key:"psa1Og", id:"stack-cuboid-live-psa1" },
    { key:"psa2Og", id:"stack-cuboid-live-psa2" },
    { key:"naphthaFuel", id:"stack-cuboid-live-naphtha" },
    { key:"ngFuelFlow", id:"stack-cuboid-live-ng" }
  ].forEach(function(field){
    var state = getCuboidReformerSummaryFieldState(field.key);
    var el = document.getElementById(field.id);
    if(!el) return;
    setCuboidReformerSummaryFieldContent(el, field.key, state.display);
    el.title = state.title || "";
    try{
      var card = el.closest(".csr5-param-card");
      if(card) card.title = state.title || "";
    }catch(e){}
  });
  var metaEl = document.getElementById("stack-cuboid-live-meta-text");
  if(!metaEl) return;
  root.classList.remove("is-live", "is-warn", "is-error", "is-empty");
  var sourceLabel = getTdPlantSourceLabel();
  var metaText = "";
  var metaTitle = "";
  if(!isTdPlantImportConfigured()){
    root.classList.add("is-empty");
    metaText = "Plant import unavailable";
  }else if(tdPlantLastErrorMessage){
    root.classList.add("is-error");
    metaText = sourceLabel + " source error";
    metaTitle = tdPlantLastErrorMessage;
  }else if(!tdPlantLatestByTag || !tdPlantLatestByTag.size){
    root.classList.add("is-empty");
    metaText = "Waiting for " + sourceLabel.toLowerCase() + " plant data";
  }else{
    var pushAge = getTdPlantMinutesAgo(tdPlantLastExcelPush);
    if(pushAge != null && pushAge > 10){
      root.classList.add("is-warn");
      metaText = sourceLabel + " stale · last push " + getTdPlantAgoLabel(tdPlantLastExcelPush);
    }else{
      root.classList.add("is-live");
      metaText = sourceLabel + " · last push " + (getTdPlantAgoLabel(tdPlantLastExcelPush) || "just now");
    }
    metaTitle = [
      tdPlantLastPhdTime ? ("PHD " + formatTdPlantDateTime(tdPlantLastPhdTime)) : "",
      tdPlantLastExcelPush ? ("Excel " + formatTdPlantDateTime(tdPlantLastExcelPush)) : "",
      tdPlantLastFetchTime ? ("Fetched " + formatTdPlantDateTime(tdPlantLastFetchTime)) : ""
    ].filter(Boolean).join(" · ");
  }
  metaEl.textContent = metaText;
  metaEl.title = metaTitle || metaText;
}

function setTdPlantStatTone(el, tone){
  if(!el) return;
  el.style.color = "";
  if(tone === "green") el.style.color = "#86efac";
  if(tone === "amber") el.style.color = "#fbbf24";
  if(tone === "red") el.style.color = "#fca5a5";
}

function deriveTdPlantTimeline(latestMap){
  tdPlantLastPhdTime = null;
  tdPlantLastExcelPush = null;
  tdPlantPushBuckets = new Map();
  tdPlantPushHealthPct = null;
  tdPlantPushOkCount = 0;
  tdPlantPushMissedCount = 0;
  if(latestMap && latestMap.size){
    latestMap.forEach(function(row){
      var phdDt = parseTdPlantDate(row && row.synced_at);
      var pushDt = parseTdPlantDate(row && (row.pushed_at || row.synced_at));
      if(phdDt && (!tdPlantLastPhdTime || phdDt > tdPlantLastPhdTime)) tdPlantLastPhdTime = phdDt;
      if(pushDt && (!tdPlantLastExcelPush || pushDt > tdPlantLastExcelPush)) tdPlantLastExcelPush = pushDt;
    });
  }
  if(!Array.isArray(tdPlantRawRows) || !tdPlantRawRows.length) return;
  var oneHourAgo = new Date(Date.now() - (70 * 60 * 1000));
  tdPlantRawRows.forEach(function(row){
    var pushDt = parseTdPlantDate(row && (row.pushed_at || row.synced_at));
    if(!pushDt || pushDt < oneHourAgo) return;
    var bucket = getTdPlantBucketDate(pushDt);
    var key = getTdPlantBucketKey(bucket);
    var current = key ? tdPlantPushBuckets.get(key) : null;
    if(!key) return;
    if(!current || pushDt > current.time){
      tdPlantPushBuckets.set(key, { pushed: true, time: pushDt, bucket: bucket });
    }
  });
  var currentBucket = getTdPlantBucketDate(new Date());
  var currentKey = getTdPlantBucketKey(currentBucket);
  var slotCount = 0;
  for(var offset = -(TD_PLANT_PUSH_HISTORY_SLOT_COUNT - 1); offset <= TD_PLANT_PUSH_FUTURE_SLOT_COUNT; offset++){
    var slotTime = new Date(currentBucket.getTime() + (offset * TD_PLANT_PUSH_INTERVAL_MINUTES * 60000));
    var slotKey = getTdPlantBucketKey(slotTime);
    var isFuture = slotTime > currentBucket;
    var isCurrent = slotKey === currentKey;
    if(isFuture) continue;
    slotCount += 1;
    if(tdPlantPushBuckets.has(slotKey)){
      tdPlantPushOkCount += 1;
    }else if(!isCurrent){
      tdPlantPushMissedCount += 1;
    }
  }
  tdPlantPushHealthPct = slotCount > 0 ? Math.round((tdPlantPushOkCount / slotCount) * 100) : null;
}

function getTdPlantMonitorTimestamp(dt){
  return dt ? dt.toLocaleDateString([], { day:"2-digit", month:"short" }) + " " + dt.toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" }) : "—";
}

function getTdPlantSourceStatusCards(){
  var excel = { tone: "error", title: "UNKNOWN", detail: "No push received yet" };
  if(tdPlantLastExcelPush){
    var excelAge = getTdPlantMinutesAgo(tdPlantLastExcelPush);
    if(excelAge <= 12){
      excel = { tone: "ok", title: "OPEN & PUSHING", detail: "Last push: " + getTdPlantAgoLabel(tdPlantLastExcelPush) };
    }else if(excelAge <= 25){
      excel = { tone: "warn", title: "DELAYED", detail: "No push for " + excelAge + " min" };
    }else{
      excel = { tone: "error", title: "LIKELY CLOSED", detail: "No push for " + excelAge + " min" };
    }
  }

  var phd = { tone: "error", title: "UNKNOWN", detail: "No PHD data received" };
  if(tdPlantLastPhdTime){
    var phdAge = getTdPlantMinutesAgo(tdPlantLastPhdTime);
    var excelOk = tdPlantLastExcelPush && getTdPlantMinutesAgo(tdPlantLastExcelPush) <= 15;
    if(phdAge <= 15){
      phd = { tone: "ok", title: "LIVE", detail: "Sample: " + getTdPlantAgoLabel(tdPlantLastPhdTime) };
    }else if(excelOk){
      phd = { tone: "error", title: "SERVER ISSUE", detail: "PHD stale " + phdAge + " min — Excel is OK" };
    }else{
      phd = { tone: "warn", title: "STALE", detail: "Data " + phdAge + " min old" };
    }
  }

  var supabase = { tone: "error", title: "UNREACHABLE", detail: "Check network" };
  if(tdPlantLastErrorMessage){
    supabase = { tone: "error", title: "SOURCE ERROR", detail: tdPlantLastErrorMessage };
  }else if(tdPlantLastFetchTime){
    supabase = { tone: "ok", title: "CONNECTED", detail: "Fetched: " + getTdPlantAgoLabel(tdPlantLastFetchTime) };
  }

  return {
    excel: excel,
    phd: phd,
    supabase: supabase
  };
}

function buildTdPlantTimelineSlots(){
  var currentBucket = getTdPlantBucketDate(new Date());
  var currentKey = getTdPlantBucketKey(currentBucket);
  var slots = [];
  for(var offset = -(TD_PLANT_PUSH_HISTORY_SLOT_COUNT - 1); offset <= TD_PLANT_PUSH_FUTURE_SLOT_COUNT; offset++){
    var slotTime = new Date(currentBucket.getTime() + (offset * TD_PLANT_PUSH_INTERVAL_MINUTES * 60000));
    var slotKey = getTdPlantBucketKey(slotTime);
    var isFuture = slotTime > currentBucket;
    var isCurrent = slotKey === currentKey;
    var status = "future";
    var tooltip = "Expected at " + getTdPlantMonitorTimestamp(slotTime);
    if(isCurrent){
      if(tdPlantPushBuckets.has(slotKey)){
        status = "ok";
        tooltip = "Pushed at " + getTdPlantMonitorTimestamp(tdPlantPushBuckets.get(slotKey).time);
      }else{
        status = "current";
        tooltip = "Waiting — due " + getTdPlantMonitorTimestamp(slotTime);
      }
    }else if(!isFuture){
      if(tdPlantPushBuckets.has(slotKey)){
        status = "ok";
        tooltip = "Pushed at " + getTdPlantMonitorTimestamp(tdPlantPushBuckets.get(slotKey).time);
      }else{
        status = "missed";
        tooltip = "Missed — expected " + getTdPlantMonitorTimestamp(slotTime);
      }
    }
    slots.push({
      time: slotTime,
      status: status,
      tooltip: tooltip,
      label: slotTime.toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" })
    });
  }
  return slots;
}

function buildTdPlantAdminMonitorHtml(){
  var activeTags = tdPlantLatestByTag && tdPlantLatestByTag.size ? tdPlantLatestByTag.size : 0;
  var mappedTotal = getTdPlantMappedBindings().length;
  var cards = getTdPlantSourceStatusCards();
  var sourceName = isTdPlantDemoMode() ? "plant_data demo" : "plant_data table";
  var healthValue = tdPlantPushHealthPct == null ? "—" : (String(tdPlantPushHealthPct) + "%");
  var healthTone = tdPlantPushHealthPct == null ? "muted" : (tdPlantPushHealthPct < 45 ? "error" : tdPlantPushHealthPct < 75 ? "warn" : "ok");
  var healthSummary = tdPlantPushHealthPct == null
    ? "Waiting for recent push buckets"
    : (tdPlantPushOkCount + " ok, " + tdPlantPushMissedCount + " missed (last 1h)");
  var slots = buildTdPlantTimelineSlots();
  return ''
    + '<div class="plantmon-grid plantmon-grid-kpi">'
    + '<div class="plantmon-kpi plantmon-tone-ok"><div class="plantmon-kpi-label">Active Tags</div><div class="plantmon-kpi-value plantmon-kpi-value-number">' + activeTags + '</div><div class="plantmon-kpi-sub">' + sourceName + '</div></div>'
    + '<div class="plantmon-kpi plantmon-tone-warn"><div class="plantmon-kpi-label">Last Excel Push</div><div class="plantmon-kpi-value plantmon-kpi-value-long">' + getTdPlantMonitorTimestamp(tdPlantLastExcelPush) + '</div><div class="plantmon-kpi-sub">' + (getTdPlantAgoLabel(tdPlantLastExcelPush) || "Waiting for push") + '</div></div>'
    + '<div class="plantmon-kpi plantmon-tone-cyan"><div class="plantmon-kpi-label">PHD Sample Time</div><div class="plantmon-kpi-value plantmon-kpi-value-long">' + getTdPlantMonitorTimestamp(tdPlantLastPhdTime) + '</div><div class="plantmon-kpi-sub">' + (getTdPlantAgoLabel(tdPlantLastPhdTime) || "Waiting for sample") + '</div></div>'
    + '<div class="plantmon-kpi plantmon-tone-' + healthTone + '"><div class="plantmon-kpi-label">Push Health (1h)</div><div class="plantmon-kpi-value plantmon-kpi-value-number">' + healthValue + '</div><div class="plantmon-kpi-sub">' + healthSummary + '</div></div>'
    + '</div>'
    + '<div class="plantmon-source-row">'
    + '<div class="plantmon-source-card is-' + cards.excel.tone + '"><div class="plantmon-source-top"><div class="plantmon-source-name">Excel / VBA</div><span class="plantmon-source-dot"></span></div><div class="plantmon-source-status">' + cards.excel.title + '</div><div class="plantmon-source-detail">' + cards.excel.detail + '</div></div>'
    + '<div class="plantmon-source-arrow">→</div>'
    + '<div class="plantmon-source-card is-' + cards.phd.tone + '"><div class="plantmon-source-top"><div class="plantmon-source-name">PHD / Uniformance</div><span class="plantmon-source-dot"></span></div><div class="plantmon-source-status">' + cards.phd.title + '</div><div class="plantmon-source-detail">' + cards.phd.detail + '</div></div>'
    + '<div class="plantmon-source-arrow">→</div>'
    + '<div class="plantmon-source-card is-' + cards.supabase.tone + '"><div class="plantmon-source-top"><div class="plantmon-source-name">Supabase DB</div><span class="plantmon-source-dot"></span></div><div class="plantmon-source-status">' + cards.supabase.title + '</div><div class="plantmon-source-detail">' + cards.supabase.detail + '</div></div>'
    + '</div>'
    + '<div class="plantmon-health">'
    + '<div class="plantmon-health-head"><div><div class="plantmon-health-title">Excel Push Timeline — Last 1 Hour</div><div class="plantmon-health-sub">5-minute buckets · ' + TD_PLANT_PUSH_HISTORY_SLOT_COUNT + ' expected windows</div></div><div class="plantmon-health-summary">' + healthSummary + '</div></div>'
    + '<div class="plantmon-health-body">'
    + '<div class="plantmon-health-main">'
    + '<div class="plantmon-timeline">'
    + slots.map(function(slot){
        return ''
          + '<div class="plantmon-slot">'
          + '<div class="plantmon-slot-bar is-' + slot.status + '" title="' + slot.tooltip.replace(/"/g, "&quot;") + '"></div>'
          + '<div class="plantmon-slot-label">' + slot.label + '</div>'
          + '</div>';
      }).join("")
    + '</div>'
    + '<div class="plantmon-legend">'
    + '<span class="plantmon-legend-item"><span class="plantmon-legend-dot is-ok"></span>Push received</span>'
    + '<span class="plantmon-legend-item"><span class="plantmon-legend-dot is-missed"></span>Missed</span>'
    + '<span class="plantmon-legend-item"><span class="plantmon-legend-dot is-current"></span>Current window</span>'
    + '<span class="plantmon-legend-item"><span class="plantmon-legend-dot is-future"></span>Upcoming</span>'
    + '</div>'
    + '</div>'
    + '<div class="plantmon-health-side">'
    + '<div class="plantmon-mini-stat"><div class="plantmon-mini-label">Expected</div><div class="plantmon-mini-value">' + TD_PLANT_PUSH_HISTORY_SLOT_COUNT + '</div><div class="plantmon-mini-sub">5-minute windows</div></div>'
    + '<div class="plantmon-mini-stat"><div class="plantmon-mini-label">Mapped</div><div class="plantmon-mini-value">' + String(tdPlantLastMappedCount || 0) + ' / ' + mappedTotal + '</div><div class="plantmon-mini-sub">current live fields</div></div>'
    + '</div>'
    + '</div>'
    + '</div>';
}

function renderTdPlantAdminMonitors(){
  ["td-plant-admin-monitor", "refdash-admin-monitor"].forEach(function(id){
    var root = document.getElementById(id);
    if(!root) return;
    root.innerHTML = buildTdPlantAdminMonitorHtml();
  });
}

function updateTdPlantImportRateStat(){
  var stat = document.getElementById("td-plant-stat-rate");
  var select = getTdPlantRefreshSelect();
  if(!stat) return;
  if(!select) return;
  var sec = parseInt(select.value, 10);
  if(sec > 0){
    stat.textContent = sec < 60 ? ("every " + sec + "s") : ("every " + Math.round(sec / 60) + "m");
  }else{
    stat.textContent = "Manual only";
  }
}

function updateTdPlantImportStats(latestMap, mappedCount){
  var tagsEl = document.getElementById("td-plant-stat-tags");
  var mappedEl = document.getElementById("td-plant-stat-mapped");
  var syncEl = document.getElementById("td-plant-stat-sync");
  var pushEl = document.getElementById("td-plant-stat-push");
  var fetchEl = document.getElementById("td-plant-stat-fetch");
  tdPlantLastMappedCount = typeof mappedCount === "number" ? mappedCount : tdPlantLastMappedCount;
  deriveTdPlantTimeline(latestMap);
  if(tagsEl) tagsEl.textContent = latestMap && latestMap.size ? String(latestMap.size) : "0";
  if(mappedEl) mappedEl.textContent = String(tdPlantLastMappedCount || 0) + " / " + String(getTdPlantMappedBindings().length);
  if(syncEl){
    syncEl.textContent = formatTdPlantStatMoment(tdPlantLastPhdTime);
    syncEl.title = tdPlantLastPhdTime ? ("Latest PHD sampled at " + formatTdPlantDateTime(tdPlantLastPhdTime)) : "";
    setTdPlantStatTone(syncEl, tdPlantLastPhdTime ? "green" : "");
  }
  if(pushEl){
    pushEl.textContent = formatTdPlantStatMoment(tdPlantLastExcelPush);
    pushEl.title = tdPlantLastExcelPush ? ("Latest Excel push at " + formatTdPlantDateTime(tdPlantLastExcelPush)) : "";
    var pushAge = getTdPlantMinutesAgo(tdPlantLastExcelPush);
    setTdPlantStatTone(pushEl, pushAge == null ? "" : (pushAge > 20 ? "red" : pushAge > 10 ? "amber" : "green"));
  }
  if(fetchEl){
    fetchEl.textContent = formatTdPlantStatMoment(tdPlantLastFetchTime);
    fetchEl.title = tdPlantLastFetchTime ? ("Dashboard fetched at " + formatTdPlantDateTime(tdPlantLastFetchTime)) : "";
    setTdPlantStatTone(fetchEl, tdPlantLastFetchTime ? "green" : "");
  }
  updateTdPlantImportRateStat();
  renderTdPlantAdminMonitors();
}

function refreshTdPlantLiveHealthState(){
  var sourceLabel = getTdPlantSourceLabel();
  if(!isTdPlantImportConfigured()){
    setTdPlantLiveWarning("", "");
    setTdPlantImportStatus("offline", "Plant import unavailable");
    renderTdPlantAdminMonitors();
    renderCuboidReformerSummary();
    return;
  }
  if(tdPlantLastErrorMessage){
    setTdPlantLiveWarning("error", tdPlantLastErrorMessage);
    setTdPlantImportStatus("offline", sourceLabel + " source error");
    renderTdPlantAdminMonitors();
    renderCuboidReformerSummary();
    return;
  }
  if(!tdPlantLatestByTag || !tdPlantLatestByTag.size){
    if(isTdPlantDemoMode()){
      setTdPlantLiveWarning("warn", "No demo data received yet. Start the demo publisher on your Mac and keep the demo workbook open.");
      setTdPlantImportStatus("offline", "No demo data — waiting for publisher");
    }else{
      setTdPlantLiveWarning("warn", "No data received yet. Make sure Excel is open with macros enabled and auto-sync is running.");
      setTdPlantImportStatus("offline", "No data — waiting for sync");
    }
    renderTdPlantAdminMonitors();
    renderCuboidReformerSummary();
    return;
  }
  var pushAge = getTdPlantMinutesAgo(tdPlantLastExcelPush);
  if(pushAge != null && pushAge > 10){
    if(isTdPlantDemoMode()){
      setTdPlantLiveWarning("warn", "Demo Excel has not pushed in over 10 minutes — data may be stale. Check that the demo publisher is running on your Mac.");
      setTdPlantImportStatus("stale", "Demo stale — last push " + getTdPlantAgoLabel(tdPlantLastExcelPush));
    }else{
      setTdPlantLiveWarning("warn", "Excel has not pushed in over 10 minutes — data may be stale. Check that the Excel file is open with macros enabled.");
      setTdPlantImportStatus("stale", "Stale — last push " + getTdPlantAgoLabel(tdPlantLastExcelPush));
    }
    renderTdPlantAdminMonitors();
    renderCuboidReformerSummary();
    return;
  }
  setTdPlantLiveWarning("", "");
  if(tdEditingIndex >= 0){
    setTdPlantImportStatus("online", sourceLabel + " synced · process fields paused during edit");
  }else{
    setTdPlantImportStatus("online", sourceLabel + " plant data imported to process fields");
  }
  renderTdPlantAdminMonitors();
  renderCuboidReformerSummary();
}

function ensureTdPlantMetaTicker(){
  if(tdPlantMetaTickTimer) return;
  tdPlantMetaTickTimer = setInterval(function(){
    if(!tdPlantControlsBound) return;
    if(!tdPlantLastFetchTime && !tdPlantLastExcelPush && !tdPlantLastPhdTime) return;
    updateTdPlantImportStats(tdPlantLatestByTag, tdPlantLastMappedCount);
    refreshTdPlantLiveHealthState();
  }, 30000);
}

function checkTdPlantImportConfig(){
  var ok = isTdPlantImportConfigured();
  setTdPlantConfigBarVisible(!ok, "Live plant data Supabase is not configured right now.");
  if(!ok){
    tdPlantLastErrorMessage = "";
    tdPlantLatestByTag = new Map();
    tdPlantRawRows = [];
    tdPlantSnapshotRows = [];
    tdPlantLastMappedCount = 0;
    tdPlantLastFetchTime = null;
    tdPlantLastExcelPush = null;
    tdPlantLastPhdTime = null;
    setTdPlantLiveWarning("", "");
    setTdPlantImportStatus("offline", "Plant import unavailable");
    updateTdPlantImportStats(new Map(), 0);
  }
  return ok;
}

function normalizeTdPlantNumericValue(raw){
  if(raw === null || raw === undefined) return "";
  var token = String(raw).trim().replace(/,/g, "");
  if(!token) return "";
  var n = Number(token);
  if(!isFinite(n)) return "";
  if(Math.abs(n - Math.round(n)) < 0.000001) return String(Math.round(n));
  return String(Number(n.toFixed(2)));
}

function pulseTdPlantProcessField(input){
  if(!input) return;
  input.style.transition = "box-shadow 180ms ease, border-color 180ms ease";
  input.style.borderColor = "rgba(52,211,153,0.88)";
  input.style.boxShadow = "0 0 0 3px rgba(52,211,153,0.18)";
  setTimeout(function(){
    input.style.borderColor = "";
    input.style.boxShadow = "";
  }, 520);
}

function collectTdPlantLatestRows(rows){
  var latest = new Map();
  var bindings = getTdPlantMappedBindings();
  (Array.isArray(rows) ? rows : []).forEach(function(row){
    if(!row) return;
    var tagId = String(row.tag_id || "").trim();
    if(!tagId){
      var labelLow = String(row.label || row.name || "").trim().toLowerCase();
      if(labelLow){
        for(var i=0; i<bindings.length; i++){
          var binding = bindings[i];
          var matches = (binding.importLabels || []).some(function(token){
            return labelLow.indexOf(String(token || "").toLowerCase()) >= 0;
          }) || labelLow.indexOf(String(binding.exportLabel || "").toLowerCase()) >= 0;
          if(matches){
            tagId = getTdPlantBindingTagId(binding);
            break;
          }
        }
      }
    }
    if(tagId && !latest.has(tagId)){
      row.tag_id = tagId;
      latest.set(tagId, row);
    }
  });
  return latest;
}

function syncTdPlantSharedState(rows, fetchTime, mappedCount){
  tdPlantRawRows = Array.isArray(rows) ? rows.slice() : [];
  tdPlantLatestByTag = collectTdPlantLatestRows(tdPlantRawRows);
  tdPlantLastFetchTime = fetchTime instanceof Date ? fetchTime : new Date();
  tdPlantLastErrorMessage = "";
  updateTdPlantImportStats(tdPlantLatestByTag, typeof mappedCount === "number" ? mappedCount : tdPlantLastMappedCount);
  refreshTdPlantLiveHealthState();
  return tdPlantLatestByTag;
}

async function fetchTdPlantCurrentRowsDirect(){
  var baseQuery = encodeURIComponent(TD_PLANT_CURRENT_TABLE) + "?select=tag_id,label,value,unit,synced_at,pushed_at&order=synced_at.desc&limit=" + encodeURIComponent(String(TD_PLANT_DIRECT_FETCH_LIMIT));
  try{
    var rows = await fetchTdPlantDirectJson(baseQuery);
    return Array.isArray(rows) ? rows : [];
  }catch(err){
    var msg = String((err && err.message) || "").toLowerCase();
    if(err && err.status === 400 && msg.indexOf("pushed_at") >= 0){
      var fallbackRows = await fetchTdPlantDirectJson(
        encodeURIComponent(TD_PLANT_CURRENT_TABLE) + "?select=tag_id,label,value,unit,synced_at&order=synced_at.desc&limit=" + encodeURIComponent(String(TD_PLANT_DIRECT_FETCH_LIMIT))
      );
      return (Array.isArray(fallbackRows) ? fallbackRows : []).map(function(row){
        return {
          tag_id: row && row.tag_id ? row.tag_id : "",
          label: row && row.label ? row.label : "",
          value: row ? row.value : null,
          unit: row && row.unit ? row.unit : "",
          synced_at: row && row.synced_at ? row.synced_at : null,
          pushed_at: row && row.synced_at ? row.synced_at : null
        };
      });
    }
    throw err;
  }
}

async function fetchTdPlantImportRows(){
  if(isTdPlantDemoMode()){
    return await fetchTdDemoCurrentRows();
  }
  if(typeof fetch !== "function") return null;
  return await fetchTdPlantCurrentRowsDirect();
}

function applyTdPlantImportToInputs(latestMap){
  var mappedRows = [];
  getTdPlantMappedBindings().forEach(function(binding){
    var resolvedTagId = getTdPlantBindingTagId(binding);
    if(!resolvedTagId) return;
    var row = latestMap && latestMap.get ? latestMap.get(resolvedTagId) : null;
    if(!row) return;
    var normalizedValue = normalizeTdPlantNumericValue(row.value);
    var displayValue = formatTdProcessFieldValue(binding, normalizedValue);
    mappedRows.push({
      key: binding.key,
      label: binding.exportLabel,
      tag_id: row.tag_id || resolvedTagId,
      source_label: row.label || "",
      value: displayValue,
      unit: row.unit || "",
      synced_at: row.synced_at || "",
      pushed_at: row.pushed_at || row.synced_at || ""
    });
    if(tdEditingIndex >= 0) return;
    var input = getTdProcessFieldInput(binding);
    if(!input) return;
    var nextValue = displayValue;
    if(nextValue === "") return;
    var prevValue = String(input.value || "");
    input.value = nextValue;
    input.setAttribute("data-plant-tag-id", row.tag_id || resolvedTagId);
    input.setAttribute("data-plant-synced-at", row.synced_at || "");
    input.setAttribute("data-plant-pushed-at", row.pushed_at || row.synced_at || "");
    input.title = (row.label || binding.exportLabel || binding.key) + (row.unit ? (" [" + row.unit + "]") : "")
      + (row.synced_at ? (" · PHD " + formatTdPlantDateTime(parseTdPlantDate(row.synced_at))) : "")
      + ((row.pushed_at || row.synced_at) ? (" · Excel " + formatTdPlantDateTime(parseTdPlantDate(row.pushed_at || row.synced_at))) : "");
    if(prevValue !== nextValue) pulseTdPlantProcessField(input);
  });
  if(tdEditingIndex < 0){
    var feedFlowBinding = getTdProcessBindingByKey("feedFlowMixingPoint");
    var hguBinding = getTdProcessBindingByKey("hguLoad");
    var feedFlowInput = getTdProcessFieldInput(feedFlowBinding);
    var hguResolvedTagId = getTdPlantBindingTagId(hguBinding);
    var feedFlowRow = hguResolvedTagId && latestMap && latestMap.get ? latestMap.get(hguResolvedTagId) : null;
    if(feedFlowInput && feedFlowRow){
      var feedFlowValue = formatTdProcessFieldValue("feedFlowMixingPoint", normalizeTdPlantNumericValue(feedFlowRow.value));
      var prevFeedFlowValue = String(feedFlowInput.value || "");
      feedFlowInput.value = feedFlowValue;
      feedFlowInput.setAttribute("data-plant-tag-id", feedFlowRow.tag_id || hguResolvedTagId);
      feedFlowInput.setAttribute("data-plant-synced-at", feedFlowRow.synced_at || "");
      feedFlowInput.setAttribute("data-plant-pushed-at", feedFlowRow.pushed_at || feedFlowRow.synced_at || "");
      feedFlowInput.title = (feedFlowBinding && feedFlowBinding.exportLabel ? feedFlowBinding.exportLabel : "Feed Flow Mixing Point")
        + (feedFlowRow.unit ? (" [" + feedFlowRow.unit + "]") : "")
        + (feedFlowRow.synced_at ? (" · PHD " + formatTdPlantDateTime(parseTdPlantDate(feedFlowRow.synced_at))) : "")
        + ((feedFlowRow.pushed_at || feedFlowRow.synced_at) ? (" · Excel " + formatTdPlantDateTime(parseTdPlantDate(feedFlowRow.pushed_at || feedFlowRow.synced_at))) : "");
      if(prevFeedFlowValue !== feedFlowValue) pulseTdPlantProcessField(feedFlowInput);
    }
  }
  tdPlantSnapshotRows = mappedRows;
  tdPlantLastMappedCount = mappedRows.length;
  return mappedRows.length;
}

async function refreshTdPlantImportNow(force){
  if(!force && !isTdPlantRefreshTabActive()) return tdPlantLatestByTag;
  if(!checkTdPlantImportConfig()) return null;
  if(tdPlantFetchInFlight) return tdPlantFetchInFlight;
  setTdPlantImportStatus("syncing", tdEditingIndex >= 0 ? "Syncing plant data while edit is paused" : "Syncing plant data...");
  tdPlantFetchInFlight = (async function(){
    try{
      var rows = await fetchTdPlantImportRows();
      var fetchTime = new Date();
      var latestMap = collectTdPlantLatestRows(rows);
      tdPlantLatestByTag = latestMap;
      var mappedCount = applyTdPlantImportToInputs(latestMap);
      syncTdPlantSharedState(rows, fetchTime, mappedCount);
      return tdPlantLatestByTag;
    }catch(e){
      console.warn("TST plant import failed:", e);
      tdPlantLastErrorMessage = "Unable to reach " + getTdPlantSourceLabel().toLowerCase() + " plant data right now. Check server connectivity and try again.";
      refreshTdPlantLiveHealthState();
      return null;
    }finally{
      tdPlantFetchInFlight = null;
    }
  })();
  return tdPlantFetchInFlight;
}

function restoreTdPlantImportedValues(){
  if(!isTdPlantRefreshTabActive()) return;
  if(tdEditingIndex >= 0) return;
  if(tdPlantLatestByTag && tdPlantLatestByTag.size){
    var mappedCount = applyTdPlantImportToInputs(tdPlantLatestByTag);
    updateTdPlantImportStats(tdPlantLatestByTag, mappedCount);
    refreshTdPlantLiveHealthState();
    return;
  }
  refreshTdPlantImportNow(true).catch(function(){});
}

function stopTdPlantDataRefresh(){
  if(tdPlantDataRefreshTimer){
    clearInterval(tdPlantDataRefreshTimer);
    tdPlantDataRefreshTimer = null;
  }
}

function startTdPlantDataRefresh(){
  stopTdPlantDataRefresh();
  if(!isTdPlantRefreshTabActive()) return;
  maybePromptTdPlantExcelPath();
  refreshTdPlantImportNow(true).catch(function(){});
  var select = getTdPlantRefreshSelect();
  var sec = select ? parseInt(select.value, 10) : 30;
  updateTdPlantImportRateStat();
  if(!(sec > 0)) return;
  tdPlantDataRefreshTimer = setInterval(function(){
    if(!isTdPlantRefreshTabActive()){
      stopTdPlantDataRefresh();
      return;
    }
    refreshTdPlantImportNow(false).catch(function(){});
  }, sec * 1000);
}

function bindTdPlantLiveInputs(){
  if(tdPlantControlsBound) return;
  tdPlantControlsBound = true;
  var refreshSelect = getTdPlantRefreshSelect();
  var openBtn = document.getElementById("td-plant-open-excel-btn");
  var downloadBtn = document.getElementById("td-plant-download-btn");
  var pathPicker = getTdPlantPathPicker();
  if(refreshSelect){
    refreshSelect.addEventListener("change", function(){
      updateTdPlantImportRateStat();
      startTdPlantDataRefresh();
    });
  }
  if(openBtn) openBtn.addEventListener("click", handleTdPlantOpenExcel);
  if(downloadBtn) downloadBtn.addEventListener("click", downloadTdPlantExcelWorkbook);
  if(pathPicker) pathPicker.addEventListener("change", handleTdPlantPathPickerChange);
  updateTdPlantExcelUi();
  refreshTdPlantSourceUi();
  restoreTdPlantExcelHandle().catch(function(err){
    console.warn("Could not restore Excel file handle:", err);
  });
  ensureTdPlantMetaTicker();
  checkTdPlantImportConfig();
  refreshTdPlantLiveHealthState();
}

var TST_FORMAT_XLSX_B64 =
 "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";

function downloadTstTemplate(){
  var pdfPath = "./tst-ocr-template.pdf";
  var pdfName = "TST OCR template.pdf";
  try{
    /* Preferred: fixed PDF template file provided by operations team */
    var aPdf = document.createElement("a");
    aPdf.href = pdfPath;
    aPdf.download = pdfName;
    aPdf.style.display = "none";
    document.body.appendChild(aPdf);
    aPdf.click();
    aPdf.remove();
    showToast("⬇️ TST format downloaded");
    return;

  }catch(ignorePdf){}

  try{
    if(typeof TST_FORMAT_XLSX_B64 === "string" && TST_FORMAT_XLSX_B64.length > 100){
      var binary = atob(TST_FORMAT_XLSX_B64);
      var bytes = new Uint8Array(binary.length);
      for(var i=0;i<binary.length;i++) bytes[i] = binary.charCodeAt(i);
      var blob = new Blob([bytes], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "TST sheet.xlsx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast("⬇️ TST format downloaded");
      return;
    }

    var rows = [["Peep hole number","AB Bot","CD bot","AB Top","CD Top"]];
    for(var r=1; r<=15; r++) rows.push([r,"","","",""]);
    var wb = XLSX.utils.book_new();
    var ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{wch:18},{wch:12},{wch:12},{wch:12},{wch:12}];
    XLSX.utils.book_append_sheet(wb, ws, "TST Format");
    XLSX.writeFile(wb, "TST_sheet_format.xlsx");
    showToast("⬇️ TST format downloaded");
  }catch(e){
    alert("Could not download TST format: " + (e && e.message ? e.message : e));
  }
}

var tdPdfOcrBusy = false;
var TD_PDF_OCR_MAX_MB = 12;
var tdVoiceFillListening = false;
var tdVoiceFillRecognition = null;
var tdVoiceFillCellIndex = 0;
var tdVoiceFillWritten = 0;
var tdVoiceFillKeepAlive = false;
var tdVoiceFillManualStop = false;
var tdVoiceFillRestartTimer = null;
var tdVoiceFillSilenceTimer = null;
var tdVoiceFillStoppedBySilence = false;
var tdVoiceUtteranceCommittedValues = [];
var tdVoiceFillUseFocusedOrder = false;
var tdVoiceLastFocusedIndex = -1;
var tdVoiceLastFocusedAt = 0;
var TD_VOICE_FOCUS_OVERRIDE_MS = 3500;
var TD_VOICE_FILL_MIN_TEMP = 800;
var TD_VOICE_FILL_MAX_TEMP = 1200;
var TD_VOICE_AUTO_STOP_SILENCE_MS = 10000;
var TD_RAMP_PRESET_BASE = 930;
var tdClaudeOcrBusy = false;
var TD_CLAUDE_OCR_MAX_MB = 12;
var TD_CLAUDE_OCR_WORKER_URL = "https://ocr-proxy.iocscadasync.workers.dev/";
var TD_CLAUDE_OCR_PH_COUNT = 15;
var TD_CLAUDE_OCR_HEADER_MAP = [
  { patterns: ["ab bot", "ab bottom"], row: 0 },
  { patterns: ["cd bot", "cd bottom"], row: 1 },
  { patterns: ["ab top"], row: 2 },
  { patterns: ["cd top"], row: 3 }
];
var tdClaudeFileType = null;
var tdClaudeImageBase64 = null;
var tdClaudeImageMediaType = null;
var tdClaudePdfDoc = null;
var tdClaudePageCanvases = {};
var tdClaudeSelectedPages = new Set();
var tdClaudeAllResults = [];
var TD_GPT4_VISION_OCR_WORKER_URL = "https://gpt-4vision.iocscadasync.workers.dev/";
var TD_GPT4_VISION_OCR_MODEL = "gpt-4o";
var tdPdfFileType = null;
var tdPdfImageBase64 = null;
var tdPdfImageMediaType = null;
var tdPdfPdfDoc = null;
var tdPdfPageCanvases = {};
var tdPdfSelectedPages = new Set();
var tdPdfAllResults = [];
var tdOperatorOcrBusy = false;
var tdOperatorOcrBusyLabel = "";
var TD_TST_OCR_QUOTA_STORAGE_KEY = "tstOcrQuotaUsageV1";
var TD_TST_OCR_QUOTA_LIMITS = { day: 6, week: 25, month: 100 };
var TD_OPERATOR_OCR_USAGE_STORAGE_KEY = "tstOperatorOcrUsageV1";
var TD_OPERATOR_CLAUDE_USAGE_LIMIT = 200;

function padTstOcrQuotaNum(n){
  var num = Math.max(0, parseInt(n, 10) || 0);
  return num < 10 ? ("0" + num) : String(num);
}

function getTstOcrQuotaOwnerKey(){
  var empId = "";
  try{
    if(typeof getLoggedInEmpId === "function") empId = String(getLoggedInEmpId() || "").trim();
  }catch(e){}
  return empId ? ("emp:" + empId) : "browser";
}

function createEmptyTstOcrQuotaStore(){
  return { owners: {} };
}

function normalizeTstOcrQuotaBucketMap(map){
  var src = (map && typeof map === "object") ? map : {};
  var out = {};
  Object.keys(src).forEach(function(key){
    var num = Math.max(0, parseInt(src[key], 10) || 0);
    if(num > 0) out[key] = num;
  });
  return out;
}

function loadTstOcrQuotaStore(){
  var fallback = createEmptyTstOcrQuotaStore();
  try{
    var raw = localStorage.getItem(TD_TST_OCR_QUOTA_STORAGE_KEY);
    if(!raw) return fallback;
    var parsed = JSON.parse(raw);
    if(!parsed || typeof parsed !== "object") return fallback;
    var ownersIn = (parsed.owners && typeof parsed.owners === "object") ? parsed.owners : {};
    var ownersOut = {};
    Object.keys(ownersIn).forEach(function(ownerKey){
      var entry = ownersIn[ownerKey] || {};
      ownersOut[ownerKey] = {
        day: normalizeTstOcrQuotaBucketMap(entry.day),
        week: normalizeTstOcrQuotaBucketMap(entry.week),
        month: normalizeTstOcrQuotaBucketMap(entry.month),
        lastUsedAt: typeof entry.lastUsedAt === "string" ? entry.lastUsedAt : "",
        lastSource: typeof entry.lastSource === "string" ? entry.lastSource : ""
      };
    });
    return { owners: ownersOut };
  }catch(e){
    return fallback;
  }
}

function saveTstOcrQuotaStore(store){
  try{
    localStorage.setItem(TD_TST_OCR_QUOTA_STORAGE_KEY, JSON.stringify(store || createEmptyTstOcrQuotaStore()));
    return true;
  }catch(e){
    return false;
  }
}

function ensureTstOcrQuotaOwner(store, ownerKey){
  if(!store || typeof store !== "object") store = createEmptyTstOcrQuotaStore();
  if(!store.owners || typeof store.owners !== "object") store.owners = {};
  if(!store.owners[ownerKey] || typeof store.owners[ownerKey] !== "object"){
    store.owners[ownerKey] = { day: {}, week: {}, month: {}, lastUsedAt: "", lastSource: "" };
  }
  var owner = store.owners[ownerKey];
  owner.day = normalizeTstOcrQuotaBucketMap(owner.day);
  owner.week = normalizeTstOcrQuotaBucketMap(owner.week);
  owner.month = normalizeTstOcrQuotaBucketMap(owner.month);
  owner.lastUsedAt = typeof owner.lastUsedAt === "string" ? owner.lastUsedAt : "";
  owner.lastSource = typeof owner.lastSource === "string" ? owner.lastSource : "";
  return owner;
}

function getTstOcrQuotaDayKey(now){
  var d = now instanceof Date ? now : new Date();
  return d.getFullYear() + "-" + padTstOcrQuotaNum(d.getMonth() + 1) + "-" + padTstOcrQuotaNum(d.getDate());
}

function getTstOcrQuotaMonthKey(now){
  var d = now instanceof Date ? now : new Date();
  return d.getFullYear() + "-" + padTstOcrQuotaNum(d.getMonth() + 1);
}

function getTstOcrQuotaWeekKey(now){
  var d = now instanceof Date ? now : new Date();
  var utcDate = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  var dayNum = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  var yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  var weekNo = Math.ceil((((utcDate - yearStart) / 86400000) + 1) / 7);
  return utcDate.getUTCFullYear() + "-W" + padTstOcrQuotaNum(weekNo);
}

function getTstOcrQuotaSnapshot(now){
  var stamp = now instanceof Date ? now : new Date();
  var store = loadTstOcrQuotaStore();
  var ownerKey = getTstOcrQuotaOwnerKey();
  var owner = ensureTstOcrQuotaOwner(store, ownerKey);
  var dayKey = getTstOcrQuotaDayKey(stamp);
  var weekKey = getTstOcrQuotaWeekKey(stamp);
  var monthKey = getTstOcrQuotaMonthKey(stamp);
  return {
    ownerKey: ownerKey,
    dayKey: dayKey,
    weekKey: weekKey,
    monthKey: monthKey,
    dayUsed: Math.max(0, parseInt(owner.day[dayKey], 10) || 0),
    weekUsed: Math.max(0, parseInt(owner.week[weekKey], 10) || 0),
    monthUsed: Math.max(0, parseInt(owner.month[monthKey], 10) || 0),
    limits: TD_TST_OCR_QUOTA_LIMITS
  };
}

function getTstOcrQuotaExceededScope(snapshot){
  var info = snapshot || getTstOcrQuotaSnapshot();
  var limits = info.limits || TD_TST_OCR_QUOTA_LIMITS;
  if(info.dayUsed >= limits.day) return "day";
  if(info.weekUsed >= limits.week) return "week";
  if(info.monthUsed >= limits.month) return "month";
  return "";
}

function formatTstOcrQuotaCounts(snapshot){
  var info = snapshot || getTstOcrQuotaSnapshot();
  var limits = info.limits || TD_TST_OCR_QUOTA_LIMITS;
  return "Today " + info.dayUsed + "/" + limits.day + " · Week " + info.weekUsed + "/" + limits.week + " · Month " + info.monthUsed + "/" + limits.month;
}

function buildTstOcrQuotaBlockedMessage(snapshot){
  var info = snapshot || getTstOcrQuotaSnapshot();
  var scope = getTstOcrQuotaExceededScope(info);
  var limits = info.limits || TD_TST_OCR_QUOTA_LIMITS;
  var scopeText = "OCR limit reached";
  if(scope === "day") scopeText = "Daily OCR limit reached (" + info.dayUsed + "/" + limits.day + ")";
  else if(scope === "week") scopeText = "Weekly OCR limit reached (" + info.weekUsed + "/" + limits.week + ")";
  else if(scope === "month") scopeText = "Monthly OCR limit reached (" + info.monthUsed + "/" + limits.month + ")";
  return scopeText + ". Shared quota covers Vision OCR and GPT-4 Vision OCR. Please contact administrator for more OCR access.";
}

function renderTstOcrQuotaHint(customText, state){
  var el = document.getElementById("td-ocr-quota-hint");
  if(!el) return;
  var snapshot = getTstOcrQuotaSnapshot();
  var blocked = !!getTstOcrQuotaExceededScope(snapshot);
  var status = String(state || (blocked ? "blocked" : "ok")).trim();
  if(customText){
    el.textContent = String(customText);
  }else if(blocked){
    el.textContent = "OCR limit reached. " + formatTstOcrQuotaCounts(snapshot) + ". Contact administrator for more OCR access.";
  }else{
    el.textContent = "Shared OCR quota: " + formatTstOcrQuotaCounts(snapshot) + ".";
  }
  el.classList.toggle("is-blocked", status === "blocked");
  el.classList.toggle("is-error", status === "error");
}

function showTstOcrQuotaNudge(sourceLabel, message){
  var snapshot = getTstOcrQuotaSnapshot();
  var msg = String(message || buildTstOcrQuotaBlockedMessage(snapshot));
  renderTstOcrQuotaHint(msg, getTstOcrQuotaExceededScope(snapshot) ? "blocked" : "error");
  if(sourceLabel === "Vision OCR"){
    setTstClaudeOcrStatus("Limit reached", "#fbbf24");
    var modal = document.getElementById("td-claude-ocr-modal");
    if(modal && modal.style.display === "flex"){
      setTstClaudeModalStatus(msg, "#fbbf24");
    }
  }else if(sourceLabel === "GPT-4 Vision OCR"){
    setTstPdfOcrStatus("Limit reached", "#fbbf24");
    var pdfModal = document.getElementById("td-pdf-ocr-modal");
    if(pdfModal && pdfModal.style.display === "flex"){
      setTstPdfModalStatus(msg, "#fbbf24");
    }
  }
  if(typeof showToast === "function") showToast("⚠ OCR limit reached. Contact administrator.");
  alert(msg);
}

function reserveTstOcrQuotaSlot(sourceKey){
  var now = new Date();
  var store = loadTstOcrQuotaStore();
  var ownerKey = getTstOcrQuotaOwnerKey();
  var owner = ensureTstOcrQuotaOwner(store, ownerKey);
  var snapshot = getTstOcrQuotaSnapshot(now);
  if(getTstOcrQuotaExceededScope(snapshot)){
    return { ok: false, snapshot: snapshot, reason: buildTstOcrQuotaBlockedMessage(snapshot) };
  }

  owner.day[snapshot.dayKey] = snapshot.dayUsed + 1;
  owner.week[snapshot.weekKey] = snapshot.weekUsed + 1;
  owner.month[snapshot.monthKey] = snapshot.monthUsed + 1;
  owner.lastUsedAt = now.toISOString();
  owner.lastSource = String(sourceKey || "ocr");

  if(!saveTstOcrQuotaStore(store)){
    return {
      ok: false,
      snapshot: snapshot,
      reason: "OCR quota could not be updated on this browser. Please contact administrator before trying again."
    };
  }

  return {
    ok: true,
    snapshot: {
      ownerKey: snapshot.ownerKey,
      dayKey: snapshot.dayKey,
      weekKey: snapshot.weekKey,
      monthKey: snapshot.monthKey,
      dayUsed: snapshot.dayUsed + 1,
      weekUsed: snapshot.weekUsed + 1,
      monthUsed: snapshot.monthUsed + 1,
      limits: snapshot.limits
    }
  };
}

function createEmptyTstOperatorOcrUsageStore(){
  return { owners: {} };
}

function loadTstOperatorOcrUsageStore(){
  var fallback = createEmptyTstOperatorOcrUsageStore();
  try{
    var raw = localStorage.getItem(TD_OPERATOR_OCR_USAGE_STORAGE_KEY);
    if(!raw) return fallback;
    var parsed = JSON.parse(raw);
    if(!parsed || typeof parsed !== "object") return fallback;
    var ownersIn = (parsed.owners && typeof parsed.owners === "object") ? parsed.owners : {};
    var ownersOut = {};
    Object.keys(ownersIn).forEach(function(ownerKey){
      var entry = ownersIn[ownerKey] || {};
      ownersOut[ownerKey] = {
        claudeUsed: Math.max(0, parseInt(entry.claudeUsed, 10) || 0),
        gptUsed: Math.max(0, parseInt(entry.gptUsed, 10) || 0),
        lastProvider: typeof entry.lastProvider === "string" ? entry.lastProvider : "",
        updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : ""
      };
    });
    return { owners: ownersOut };
  }catch(e){
    return fallback;
  }
}

function saveTstOperatorOcrUsageStore(store){
  try{
    localStorage.setItem(TD_OPERATOR_OCR_USAGE_STORAGE_KEY, JSON.stringify(store || createEmptyTstOperatorOcrUsageStore()));
    return true;
  }catch(e){
    return false;
  }
}

function ensureTstOperatorOcrUsageOwner(store, ownerKey){
  if(!store || typeof store !== "object") store = createEmptyTstOperatorOcrUsageStore();
  if(!store.owners || typeof store.owners !== "object") store.owners = {};
  if(!store.owners[ownerKey] || typeof store.owners[ownerKey] !== "object"){
    store.owners[ownerKey] = { claudeUsed: 0, gptUsed: 0, lastProvider: "", updatedAt: "" };
  }
  var owner = store.owners[ownerKey];
  owner.claudeUsed = Math.max(0, parseInt(owner.claudeUsed, 10) || 0);
  owner.gptUsed = Math.max(0, parseInt(owner.gptUsed, 10) || 0);
  owner.lastProvider = typeof owner.lastProvider === "string" ? owner.lastProvider : "";
  owner.updatedAt = typeof owner.updatedAt === "string" ? owner.updatedAt : "";
  return owner;
}

function getTstOperatorOcrUsageSnapshot(){
  var store = loadTstOperatorOcrUsageStore();
  var ownerKey = getTstOcrQuotaOwnerKey();
  var owner = ensureTstOperatorOcrUsageOwner(store, ownerKey);
  return {
    ownerKey: ownerKey,
    claudeUsed: owner.claudeUsed,
    gptUsed: owner.gptUsed,
    claudeLimit: TD_OPERATOR_CLAUDE_USAGE_LIMIT,
    claudeRemaining: Math.max(0, TD_OPERATOR_CLAUDE_USAGE_LIMIT - owner.claudeUsed),
    lastProvider: owner.lastProvider,
    updatedAt: owner.updatedAt
  };
}

function reserveTstOperatorOcrProviderUsage(providerKey){
  var safeProvider = providerKey === "gpt4" ? "gpt4" : "claude";
  var store = loadTstOperatorOcrUsageStore();
  var ownerKey = getTstOcrQuotaOwnerKey();
  var owner = ensureTstOperatorOcrUsageOwner(store, ownerKey);
  if(safeProvider === "gpt4") owner.gptUsed += 1;
  else owner.claudeUsed += 1;
  owner.lastProvider = safeProvider;
  owner.updatedAt = new Date().toISOString();

  if(!saveTstOperatorOcrUsageStore(store)){
    return {
      ok: false,
      reason: "Operator OCR usage could not be saved on this browser. Please try again."
    };
  }

  return {
    ok: true,
    snapshot: {
      ownerKey: ownerKey,
      claudeUsed: owner.claudeUsed,
      gptUsed: owner.gptUsed,
      claudeLimit: TD_OPERATOR_CLAUDE_USAGE_LIMIT,
      claudeRemaining: Math.max(0, TD_OPERATOR_CLAUDE_USAGE_LIMIT - owner.claudeUsed),
      lastProvider: owner.lastProvider,
      updatedAt: owner.updatedAt
    }
  };
}

function getTstOperatorOcrProviderLabel(providerKey){
  return providerKey === "gpt4" ? "GPT-4 Vision OCR" : "Claude Vision OCR";
}

function getTstOperatorOcrShortLabel(providerKey){
  return providerKey === "gpt4" ? "GPT-4 Vision" : "Claude Vision";
}

function getPreferredTstOperatorOcrProvider(snapshot){
  var info = snapshot || getTstOperatorOcrUsageSnapshot();
  return info.claudeUsed < TD_OPERATOR_CLAUDE_USAGE_LIMIT ? "claude" : "gpt4";
}

function buildTstOperatorOcrButtonTitle(snapshot){
  var info = snapshot || getTstOperatorOcrUsageSnapshot();
  if(info.claudeUsed < TD_OPERATOR_CLAUDE_USAGE_LIMIT){
    return "Upload scanned TST file. Operator mode processes automatically with protected OCR routing and emergency fallback when needed. Automatic route usage: " + info.claudeUsed + "/" + info.claudeLimit + ".";
  }
  return "Upload scanned TST file. Operator mode processes automatically with protected OCR routing and emergency fallback when needed. Automatic route usage: " + info.claudeUsed + "/" + info.claudeLimit + ".";
}

function createEmptyTstClaudeGrid(){
  return Array.from({length:4}, function(){ return Array(TD_CLAUDE_OCR_PH_COUNT).fill(""); });
}

function isAnyTstOcrBusy(){
  return !!(tdPdfOcrBusy || tdClaudeOcrBusy || tdOperatorOcrBusy);
}

function renderTstOcrButtonStates(){
  var anyBusy = isAnyTstOcrBusy();
  var quotaSnapshot = getTstOcrQuotaSnapshot();
  var quotaBlocked = !!getTstOcrQuotaExceededScope(quotaSnapshot);
  var quotaMessage = buildTstOcrQuotaBlockedMessage(quotaSnapshot);

  var claudeBtn = document.getElementById("td-ocr-claude-btn");
  if(claudeBtn){
    claudeBtn.disabled = anyBusy;
    claudeBtn.style.opacity = anyBusy ? "0.72" : (quotaBlocked ? "0.9" : "1");
    claudeBtn.style.cursor = anyBusy ? "not-allowed" : "pointer";
    claudeBtn.textContent = tdClaudeOcrBusy ? "⏳ Vision OCR running..." : "🤖 Vision OCR";
    claudeBtn.title = quotaBlocked ? quotaMessage : "Upload PDF or photo and fill TST cells using Vision OCR";
  }

  var legacyBtn = document.getElementById("td-ocr-pdf-btn");
  if(legacyBtn){
    legacyBtn.disabled = anyBusy;
    legacyBtn.style.opacity = anyBusy ? "0.72" : (quotaBlocked ? "0.9" : "1");
    legacyBtn.style.cursor = anyBusy ? "not-allowed" : "pointer";
    legacyBtn.textContent = tdPdfOcrBusy ? "⏳ GPT-4 Vision running..." : "🧠 GPT-4 Vision";
    legacyBtn.title = quotaBlocked ? quotaMessage : "Upload PDF or photo and fill TST cells using GPT-4 Vision OCR";
  }

  var operatorBtn = document.getElementById("td-ocr-operator-btn");
  if(operatorBtn){
    var operatorSnapshot = getTstOperatorOcrUsageSnapshot();
    operatorBtn.disabled = anyBusy;
    operatorBtn.style.opacity = anyBusy ? "0.72" : "1";
    operatorBtn.style.cursor = anyBusy ? "not-allowed" : "pointer";
    operatorBtn.textContent = tdOperatorOcrBusy ? (tdOperatorOcrBusyLabel || "⏳ Processing scanned TST...") : "📄 Drop Scanned TST file";
    operatorBtn.title = tdOperatorOcrBusy ? String(tdOperatorOcrBusyLabel || "Processing scanned TST file...") : buildTstOperatorOcrButtonTitle(operatorSnapshot);
  }
}

function getSelectedTstFillMode(){
  return "ramp";
}

function updateTstFillRunButtonState(){
  var btn = document.getElementById("td-fill-run-btn");
  if(!btn) return;

  var busy = isAnyTstOcrBusy();
  btn.disabled = busy;
  btn.style.opacity = busy ? "0.72" : "1";
  btn.style.cursor = busy ? "not-allowed" : "pointer";
  btn.textContent = "📈 Ramp 930";
  btn.style.background = "rgba(245,158,11,0.14)";
  btn.style.borderColor = "rgba(245,158,11,0.45)";
  btn.style.color = "#fbbf24";
}

function onTstFillModeChanged(){
  if(tdVoiceFillListening) return;
  updateTstFillRunButtonState();
}

function runSelectedTstFillAction(){
  fillTstRampPreset930();
}

function setTstPdfOcrStatus(msg, color){
  var st = document.getElementById("td-ocr-pdf-status");
  if(!st) return;
  st.textContent = msg || "GPT-4 Vision OCR idle";
  st.style.color = color || "#94a3b8";
}

function setTstPdfOcrBusy(busy){
  tdPdfOcrBusy = !!busy;
  renderTstOcrButtonStates();
  updateTstFillRunButtonState();
  setTstVoiceFillButtonState(tdVoiceFillListening);
  updateTstPdfExtractButtonState();
}

function setTstOperatorOcrBusy(busy, label){
  tdOperatorOcrBusy = !!busy;
  tdOperatorOcrBusyLabel = tdOperatorOcrBusy ? String(label || "⏳ Processing scanned TST...") : "";
  renderTstOcrButtonStates();
  updateTstFillRunButtonState();
  setTstVoiceFillButtonState(tdVoiceFillListening);
}

function setTstOperatorOcrBusyLabel(label){
  if(!tdOperatorOcrBusy) return;
  tdOperatorOcrBusyLabel = String(label || "⏳ Processing scanned TST...");
  renderTstOcrButtonStates();
}

function setTstVoiceFillStatus(msg, color){
  var st = document.getElementById("td-voice-fill-status");
  if(!st) return;
  st.textContent = msg || "Voice idle";
  st.style.color = color || "#94a3b8";
}

function setTstVoiceLivePreview(msg, color){
  var el = document.getElementById("td-voice-live-preview");
  if(!el) return;
  var txt = String(msg || "").trim();
  if(!txt){
    el.textContent = "";
    el.style.display = "none";
    return;
  }
  el.textContent = txt;
  el.style.display = "inline-flex";
  el.style.color = color || "#7dd3fc";
}

function clearTstVoiceRestartTimer(){
  if(!tdVoiceFillRestartTimer) return;
  try{ clearTimeout(tdVoiceFillRestartTimer); }catch(e){}
  tdVoiceFillRestartTimer = null;
}

function clearTstVoiceSilenceTimer(){
  if(!tdVoiceFillSilenceTimer) return;
  try{ clearTimeout(tdVoiceFillSilenceTimer); }catch(e){}
  tdVoiceFillSilenceTimer = null;
}

function armTstVoiceSilenceTimer(){
  clearTstVoiceSilenceTimer();
  if(!tdVoiceFillKeepAlive) return;
  tdVoiceFillSilenceTimer = setTimeout(function(){
    tdVoiceFillSilenceTimer = null;
    if(!tdVoiceFillKeepAlive) return;
    tdVoiceFillKeepAlive = false;
    tdVoiceFillManualStop = true;
    tdVoiceFillStoppedBySilence = true;
    setTstVoiceFillStatus("Voice auto-stopped after 10s silence", "#fbbf24");
    setTstVoiceLivePreview("", "#7dd3fc");
    try{
      if(tdVoiceFillRecognition && tdVoiceFillListening) tdVoiceFillRecognition.stop();
      else{
        tdVoiceFillListening = false;
        setTstVoiceFillButtonState(false);
      }
    }catch(e){
      tdVoiceFillListening = false;
      setTstVoiceFillButtonState(false);
    }
  }, TD_VOICE_AUTO_STOP_SILENCE_MS);
}

function setTstVoiceFillButtonState(isListening){
  var btn = document.getElementById("td-voice-fill-btn");
  var listening = !!isListening;
  var supported = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  var busy = isAnyTstOcrBusy();
  if(btn){
    btn.disabled = !supported || (!listening && busy);
    btn.style.opacity = (!supported || (!listening && busy)) ? "0.55" : "1";
    btn.style.cursor = (!supported || (!listening && busy)) ? "not-allowed" : "pointer";
    btn.textContent = listening ? "⏹" : "🎙️";
    btn.title = listening ? "Stop Voice Fill TST" : "Voice Fill TST";
    btn.setAttribute("aria-label", listening ? "Stop Voice Fill TST" : "Voice Fill TST");
    btn.style.background = listening ? "rgba(239,68,68,0.16)" : "rgba(16,185,129,0.14)";
    btn.style.borderColor = listening ? "rgba(248,113,113,0.55)" : "rgba(16,185,129,0.45)";
    btn.style.color = listening ? "#fecaca" : "#6ee7b7";
  }
  updateTstFillRunButtonState();
}

function setTstRampFillStatus(msg, color){
  var st = document.getElementById("td-ramp-fill-status");
  if(!st) return;
  st.textContent = msg || "Ramp preset idle";
  st.style.color = color || "#94a3b8";
}

function countFilledTstInputCells(){
  var ids = getTdPeepFieldIds();
  var cnt = 0;
  for(var i=0; i<ids.length; i++){
    var el = document.getElementById(ids[i]);
    if(!el) continue;
    if(String(el.value || "").trim() !== "") cnt++;
  }
  return cnt;
}

function fillTstRampPreset930(){
  if(isAnyTstOcrBusy()){
    alert("OCR is in progress. Please wait until it completes.");
    return;
  }
  if(tdVoiceFillListening){
    try{ stopTstVoiceInput(); }catch(e){}
  }

  var existing = countFilledTstInputCells();
  if(existing > 0){
    var ok = confirm("This will overwrite current TST values and set all 60 cells to 930. Continue?");
    if(!ok){
      setTstRampFillStatus("Ramp fill cancelled", "#fbbf24");
      return;
    }
  }

  var presetVal = sanitizeTstValue(TD_RAMP_PRESET_BASE);
  if(!presetVal) presetVal = "930";
  var values = [];
  for(var i=0; i<60; i++) values.push(presetVal);

  var written = fillTdPeepFieldsFromList(values, false);
  setTstRampFillStatus("Preset applied: " + written + "/60 @ " + presetVal, "#34d399");
  showToast("📈 TST ramp preset applied (" + written + " cells @ " + presetVal + ").");
}

function getTstVoiceRecognitionCtor(){
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function getTdActivePeepIndex(){
  var ids = getTdPeepFieldIds();
  var active = document.activeElement;
  if(!active || !active.id) return -1;
  return ids.indexOf(active.id);
}

function noteTdPeepFocusByElement(el){
  if(!el || !el.id) return;
  if(String(el.id).indexOf("td-ph-") !== 0) return;
  var ids = getTdPeepFieldIds();
  var idx = ids.indexOf(el.id);
  if(idx < 0) return;
  tdVoiceLastFocusedIndex = idx;
  tdVoiceLastFocusedAt = Date.now();
}

function getFirstEmptyTdPeepIndex(){
  var ids = getTdPeepFieldIds();
  for(var i=0; i<ids.length; i++){
    var el = document.getElementById(ids[i]);
    if(!el) continue;
    if(String(el.value || "").trim() === "") return i;
  }
  return 0;
}

function resolveTstVoiceStartCursor(){
  var ids = getTdPeepFieldIds();
  var max = ids.length;

  var activeIndex = getTdActivePeepIndex();
  if(activeIndex >= 0 && activeIndex < max){
    return { index: activeIndex, source: "selected" };
  }

  var now = Date.now();
  if(
    tdVoiceLastFocusedIndex >= 0 &&
    tdVoiceLastFocusedIndex < max &&
    (now - tdVoiceLastFocusedAt) <= TD_VOICE_FOCUS_OVERRIDE_MS
  ){
    return { index: tdVoiceLastFocusedIndex, source: "selected" };
  }

  if(tdVoiceFillCellIndex >= 0 && tdVoiceFillCellIndex < max){
    return { index: tdVoiceFillCellIndex, source: "resume" };
  }
  if(tdVoiceFillCellIndex >= max){
    return { index: max, source: "end" };
  }

  return { index: getFirstEmptyTdPeepIndex(), source: "empty" };
}

function normalizeTstVoiceTranscript(text){
  return String(text || "")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTstVoiceNumbers(text){
  var raw = normalizeTstVoiceTranscript(text);
  if(!raw) return [];

  var out = [];
  var hits = raw.match(/-?\d+(?:[.,]\d+)?/g) || [];
  function splitMergedToken(token){
    var digits = String(token || "").replace(/\D/g, "");
    var results = [];
    function walk(rest){
      if(!rest) return true;
      var lens = [4,3];
      for(var li=0; li<lens.length; li++){
        var len = lens[li];
        if(rest.length < len) continue;
        var piece = rest.slice(0, len);
        var n = Number(piece);
        if(!isFinite(n)) continue;
        if(n < TD_VOICE_FILL_MIN_TEMP || n > TD_VOICE_FILL_MAX_TEMP) continue;
        results.push(String(Math.round(n)));
        if(walk(rest.slice(len))) return true;
        results.pop();
      }
      return false;
    }
    if(digits.length > 4 && walk(digits)) return results.slice();
    return [];
  }
  for(var i=0; i<hits.length; i++){
    var token = String(hits[i]).replace(",", ".");
    var n = Number(token);
    if(!isFinite(n)) continue;
    var rounded = Math.round(n);
    if(rounded >= TD_VOICE_FILL_MIN_TEMP && rounded <= TD_VOICE_FILL_MAX_TEMP){
      out.push(String(rounded));
      continue;
    }
    var merged = splitMergedToken(token);
    if(merged.length){
      out = out.concat(merged);
    }
  }
  return out;
}

function getTstVoiceCommittedOverlap(committed, incoming){
  var a = Array.isArray(committed) ? committed : [];
  var b = Array.isArray(incoming) ? incoming : [];
  var max = Math.min(a.length, b.length);
  for(var size=max; size>0; size--){
    var ok = true;
    for(var i=0; i<size; i++){
      if(String(a[a.length - size + i] || "") !== String(b[i] || "")){
        ok = false;
        break;
      }
    }
    if(ok) return size;
  }
  return 0;
}

function sanitizeTstVoiceValue(raw){
  if(raw === null || raw === undefined) return "";
  var token = String(raw).trim();
  if(!token) return "";
  var temp = parseTstLikelyTempFromToken(token);
  if(isFinite(temp)){
    var t = Math.round(temp);
    return (t >= TD_VOICE_FILL_MIN_TEMP && t <= TD_VOICE_FILL_MAX_TEMP) ? String(t) : "";
  }
  var n = Number(String(token).replace(",", "."));
  if(isFinite(n)){
    var r = Math.round(n);
    return (r >= TD_VOICE_FILL_MIN_TEMP && r <= TD_VOICE_FILL_MAX_TEMP) ? String(r) : "";
  }
  return "";
}

function fillTdPeepFieldsFromVoiceNumbers(values){
  if(!Array.isArray(values) || values.length < 1) return 0;

  var ids = getTdPeepFieldIds();
  var writes = 0;
  for(var i=0; i<values.length; i++){
    while(tdVoiceFillCellIndex < ids.length){
      var current = document.getElementById(ids[tdVoiceFillCellIndex]);
      if(!current){
        tdVoiceFillCellIndex++;
        continue;
      }

      var v = sanitizeTstVoiceValue(values[i]);
      if(!v){
        break;
      }
      current.value = v;
      try{
        current.dispatchEvent(new Event("input", {bubbles:true}));
      }catch(e){}
      tdVoiceFillCellIndex++;
      writes++;
      break;
    }
    if(tdVoiceFillCellIndex >= ids.length) break;
  }
  if(writes > 0) syncTdMobileMatrixFromBase();
  return writes;
}

function ensureTstVoiceRecognition(){
  if(tdVoiceFillRecognition) return tdVoiceFillRecognition;
  var Ctor = getTstVoiceRecognitionCtor();
  if(!Ctor) return null;

  var rec = new Ctor();
  rec.lang = "en-IN";
  rec.continuous = true;
  rec.interimResults = true;
  rec.maxAlternatives = 1;

  rec.onresult = function(event){
    if(!event || !event.results) return;
    var interimChunk = "";
    var finalChunk = "";
    for(var i=event.resultIndex; i<event.results.length; i++){
      var r = event.results[i];
      if(!r || !r[0]) continue;
      var txt = String(r[0].transcript || "").trim();
      if(!txt) continue;
      if(r.isFinal) finalChunk += " " + txt;
      else interimChunk += " " + txt;
    }
    if(finalChunk || interimChunk) armTstVoiceSilenceTimer();

    var preview = normalizeTstVoiceTranscript(interimChunk);
    var interimNums = extractTstVoiceNumbers(preview);
    var interimLead = [];
    if(interimNums.length > 1){
      var safeLeadCount = Math.max(0, interimNums.length - 1);
      var overlapLead = getTstVoiceCommittedOverlap(tdVoiceUtteranceCommittedValues, interimNums.slice(0, safeLeadCount));
      interimLead = interimNums.slice(overlapLead, safeLeadCount);
    }
    if(interimLead.length){
      var interimWritten = fillTdPeepFieldsFromVoiceNumbers(interimLead);
      if(interimWritten > 0){
        tdVoiceFillWritten += interimWritten;
        tdVoiceUtteranceCommittedValues = tdVoiceUtteranceCommittedValues.concat(interimLead.slice(0, interimWritten));
        setTstVoiceLivePreview("Saved: " + interimLead.slice(0, 4).join(", "), "#34d399");
        setTstVoiceFillStatus("Captured " + tdVoiceFillWritten + " values", "#34d399");
      }
    }

    var consumed = extractTstVoiceNumbers(finalChunk);
    if(consumed.length){
      var overlapFinal = getTstVoiceCommittedOverlap(tdVoiceUtteranceCommittedValues, consumed);
      var finalToCommit = consumed.slice(overlapFinal);
      var written = fillTdPeepFieldsFromVoiceNumbers(finalToCommit);
      if(written > 0){
        tdVoiceFillWritten += written;
        tdVoiceUtteranceCommittedValues = tdVoiceUtteranceCommittedValues.concat(finalToCommit.slice(0, written));
        setTstVoiceLivePreview("Saved: " + finalToCommit.slice(0, 4).join(", "), "#34d399");
        setTstVoiceFillStatus("Captured " + tdVoiceFillWritten + " values", "#34d399");
      }else{
        setTstVoiceLivePreview("Heard: " + consumed.slice(0, 4).join(", "), "#fbbf24");
      }
    }

    if(interimNums.length){
      setTstVoiceLivePreview("Heard: " + interimNums.slice(0, 4).join(", "), "#7dd3fc");
    }
    if(preview){
      setTstVoiceFillStatus("Listening: " + preview.slice(0, 38) + (preview.length > 38 ? "..." : ""), "#7dd3fc");
    }else if(tdVoiceFillWritten > 0){
      setTstVoiceFillStatus("Captured " + tdVoiceFillWritten + " values", "#34d399");
    }else{
      setTstVoiceFillStatus("Listening...", "#7dd3fc");
    }
  };

  rec.onerror = function(event){
    clearTstVoiceSilenceTimer();
    var code = event && event.error ? String(event.error) : "unknown";
    if(code === "no-speech"){
      setTstVoiceFillStatus("No speech detected. Try again.", "#fbbf24");
    }else if(code === "not-allowed" || code === "service-not-allowed"){
      tdVoiceFillKeepAlive = false;
      tdVoiceFillManualStop = true;
      clearTstVoiceRestartTimer();
      setTstVoiceFillStatus("Microphone permission blocked", "#fca5a5");
    }else{
      setTstVoiceFillStatus("Voice error: " + code, "#fca5a5");
    }
    setTstVoiceLivePreview("", "#7dd3fc");
  };

  rec.onend = function(){
    tdVoiceFillListening = false;
    clearTstVoiceRestartTimer();
    clearTstVoiceSilenceTimer();
    var ids = getTdPeepFieldIds();
    var canContinue = tdVoiceFillKeepAlive && !tdVoiceFillManualStop && tdVoiceFillCellIndex < ids.length;
    if(canContinue){
      tdVoiceUtteranceCommittedValues = [];
      setTstVoiceFillButtonState(true);
      if(tdVoiceFillWritten > 0){
        setTstVoiceFillStatus("Captured " + tdVoiceFillWritten + " values. Listening for next...", "#34d399");
      }else{
        setTstVoiceFillStatus("Listening for next value...", "#7dd3fc");
      }
      setTstVoiceLivePreview("", "#7dd3fc");
      tdVoiceFillRestartTimer = setTimeout(function(){
        tdVoiceFillRestartTimer = null;
        if(!tdVoiceFillKeepAlive || tdVoiceFillManualStop || tdVoiceFillListening) return;
        try{
          rec.start();
          tdVoiceFillListening = true;
          setTstVoiceFillButtonState(true);
          setTstVoiceFillStatus("Listening...", "#7dd3fc");
          armTstVoiceSilenceTimer();
        }catch(err){
          if(tdVoiceFillKeepAlive && !tdVoiceFillManualStop){
            setTstVoiceFillStatus("Reconnecting microphone...", "#7dd3fc");
            tdVoiceFillRestartTimer = setTimeout(function(){
              tdVoiceFillRestartTimer = null;
              if(!tdVoiceFillKeepAlive || tdVoiceFillManualStop || tdVoiceFillListening) return;
              try{
                rec.start();
                tdVoiceFillListening = true;
                setTstVoiceFillButtonState(true);
                setTstVoiceFillStatus("Listening...", "#7dd3fc");
                armTstVoiceSilenceTimer();
              }catch(e2){
                tdVoiceFillKeepAlive = false;
                tdVoiceFillManualStop = true;
                setTstVoiceFillButtonState(false);
                setTstVoiceFillStatus("Could not resume microphone", "#fca5a5");
              }
            }, 100);
          }
        }
      }, 35);
      return;
    }

    tdVoiceFillKeepAlive = false;
    tdVoiceUtteranceCommittedValues = [];
    setTstVoiceFillButtonState(false);
    if(tdVoiceFillStoppedBySilence){
      if(tdVoiceFillWritten > 0){
        setTstVoiceFillStatus("Voice auto-stopped after 10s silence (" + tdVoiceFillWritten + " cells filled)", "#fbbf24");
      }else{
        setTstVoiceFillStatus("Voice auto-stopped after 10s silence", "#fbbf24");
      }
    }else if(tdVoiceFillWritten > 0){
      setTstVoiceFillStatus("Voice filled " + tdVoiceFillWritten + " cells", "#34d399");
      showToast("🎙️ Voice filled " + tdVoiceFillWritten + " TST cells.");
    }else{
      var current = document.getElementById("td-voice-fill-status");
      var txt = current ? String(current.textContent || "") : "";
      if(!txt || txt === "Listening..." || txt === "Listening for next value..."){
        setTstVoiceFillStatus("Voice stopped (no values captured)", "#fbbf24");
      }
    }
    setTstVoiceLivePreview("", "#7dd3fc");
    tdVoiceFillStoppedBySilence = false;
    tdVoiceFillManualStop = false;
  };

  tdVoiceFillRecognition = rec;
  return tdVoiceFillRecognition;
}

function startTstVoiceInput(){
  if(tdVoiceFillListening || tdVoiceFillKeepAlive) return;
  if(isAnyTstOcrBusy()){
    setTstVoiceFillButtonState(false);
    setTstVoiceFillStatus("OCR is running. Please wait.", "#fbbf24");
    return;
  }
  var rec = ensureTstVoiceRecognition();
  if(!rec){
    setTstVoiceFillButtonState(false);
    setTstVoiceFillStatus("Voice input not supported in this browser", "#fca5a5");
    alert("Voice input is not supported in this browser. Please use Chrome or Edge.");
    return;
  }

  var cursor = resolveTstVoiceStartCursor();
  var ids = getTdPeepFieldIds();
  tdVoiceFillUseFocusedOrder = cursor.source === "selected";
  tdVoiceFillCellIndex = cursor.index;
  tdVoiceFillWritten = 0;
  tdVoiceUtteranceCommittedValues = [];
  tdVoiceFillKeepAlive = true;
  tdVoiceFillManualStop = false;
  tdVoiceFillStoppedBySilence = false;
  clearTstVoiceRestartTimer();
  clearTstVoiceSilenceTimer();
  if(tdVoiceFillCellIndex >= ids.length){
    tdVoiceFillKeepAlive = false;
    setTstVoiceFillButtonState(false);
    setTstVoiceFillStatus("All cells already reached. Select a cell to start overwrite.", "#fbbf24");
    setTstVoiceLivePreview("", "#7dd3fc");
    return;
  }

  try{
    rec.start();
    tdVoiceFillListening = true;
    armTstVoiceSilenceTimer();
    setTstVoiceFillButtonState(true);
    setTstVoiceLivePreview("Listening...", "#7dd3fc");
    if(cursor.source === "selected"){
      setTstVoiceFillStatus("Listening from selected cell...", "#7dd3fc");
    }else if(cursor.source === "resume"){
      setTstVoiceFillStatus("Listening from previous stop position...", "#7dd3fc");
    }else if(cursor.source === "empty"){
      setTstVoiceFillStatus("Listening from first empty cell...", "#7dd3fc");
    }else{
      setTstVoiceFillStatus("Listening...", "#7dd3fc");
    }
  }catch(err){
    tdVoiceFillListening = false;
    tdVoiceFillKeepAlive = false;
    clearTstVoiceSilenceTimer();
    setTstVoiceFillButtonState(false);
    setTstVoiceFillStatus("Could not start microphone", "#fca5a5");
    setTstVoiceLivePreview("", "#7dd3fc");
  }
}

function stopTstVoiceInput(){
  tdVoiceFillKeepAlive = false;
  tdVoiceFillManualStop = true;
  tdVoiceFillStoppedBySilence = false;
  tdVoiceUtteranceCommittedValues = [];
  clearTstVoiceRestartTimer();
  clearTstVoiceSilenceTimer();
  if(!tdVoiceFillListening){
    setTstVoiceFillButtonState(false);
    setTstVoiceLivePreview("", "#7dd3fc");
    if(tdVoiceFillWritten > 0){
      setTstVoiceFillStatus("Voice filled " + tdVoiceFillWritten + " cells", "#34d399");
    }else{
      setTstVoiceFillStatus("Voice stopped", "#fbbf24");
    }
    tdVoiceFillManualStop = false;
    return;
  }
  try{
    if(tdVoiceFillRecognition) tdVoiceFillRecognition.stop();
  }catch(e){
    tdVoiceFillListening = false;
    setTstVoiceFillButtonState(false);
    setTstVoiceLivePreview("", "#7dd3fc");
    tdVoiceFillManualStop = false;
  }
}

function toggleTstVoiceInput(){
  if(tdVoiceFillListening || tdVoiceFillKeepAlive) stopTstVoiceInput();
  else startTstVoiceInput();
}

function openTstOperatorOcrPicker(){
  if(isAnyTstOcrBusy()) return;
  var input = document.getElementById("td-ocr-operator-file");
  if(input) input.click();
}

function openTstPdfOcrPicker(){
  if(isAnyTstOcrBusy()) return;
  if(getTstOcrQuotaExceededScope(getTstOcrQuotaSnapshot())){
    showTstOcrQuotaNudge("GPT-4 Vision OCR");
    return;
  }
  var input = document.getElementById("td-ocr-pdf-file");
  if(input) input.click();
}

function setTstClaudeOcrStatus(msg, color){
  var st = document.getElementById("td-ocr-claude-status");
  if(!st) return;
  st.textContent = msg || "Vision OCR idle";
  st.style.color = color || "#94a3b8";
}

function setTstClaudeOcrBusy(busy){
  tdClaudeOcrBusy = !!busy;
  renderTstOcrButtonStates();
  updateTstFillRunButtonState();
  setTstVoiceFillButtonState(tdVoiceFillListening);
  updateTstClaudeExtractButtonState();
}

function setTstClaudeModalStatus(msg, color){
  var el = document.getElementById("td-claude-modal-status");
  if(!el) return;
  el.textContent = msg || "Choose a file to begin.";
  el.style.color = color || "#7ec8f0";
}

function setTstClaudeProgress(pct){
  var wrap = document.getElementById("td-claude-progress-wrap");
  var bar = document.getElementById("td-claude-progress-bar");
  if(!wrap || !bar) return;
  var value = Math.max(0, Math.min(100, Number(pct) || 0));
  bar.style.width = value + "%";
  wrap.style.display = (value > 0 && value < 100) ? "block" : "none";
  if(value <= 0) bar.style.width = "0%";
}

function updateTstClaudeExtractButtonState(){
  var btn = document.getElementById("td-claude-extract-btn");
  if(!btn) return;
  var hasFile = !!tdClaudeFileType;
  var noPdfPages = (tdClaudeFileType === "pdf" && tdClaudeSelectedPages.size < 1);
  var quotaSnapshot = getTstOcrQuotaSnapshot();
  var quotaBlocked = !!getTstOcrQuotaExceededScope(quotaSnapshot);
  var disabled = tdClaudeOcrBusy || !hasFile || noPdfPages || quotaBlocked;
  btn.disabled = disabled;
  btn.style.opacity = disabled ? "0.62" : "1";
  btn.style.cursor = disabled ? "not-allowed" : "pointer";
  btn.textContent = tdClaudeOcrBusy ? "⏳ Extracting..." : "⚡ Extract & Fill TST";
  btn.title = quotaBlocked ? buildTstOcrQuotaBlockedMessage(quotaSnapshot) : "";
  var modal = document.getElementById("td-claude-ocr-modal");
  if(quotaBlocked && modal && modal.style.display === "flex" && !tdClaudeOcrBusy){
    setTstClaudeModalStatus(buildTstOcrQuotaBlockedMessage(quotaSnapshot), "#fbbf24");
  }
}

function updateTstClaudePageCountLabel(totalPages){
  var el = document.getElementById("td-claude-page-count");
  if(!el) return;
  var total = Number(totalPages || (tdClaudePdfDoc && tdClaudePdfDoc.numPages) || 0);
  if(total < 1){
    el.textContent = "";
    return;
  }
  el.textContent = tdClaudeSelectedPages.size + "/" + total + " pages selected";
}

function openTstClaudeModal(){
  var modal = document.getElementById("td-claude-ocr-modal");
  if(modal) modal.style.display = "flex";
}

function closeTstClaudeModal(){
  var modal = document.getElementById("td-claude-ocr-modal");
  if(modal) modal.style.display = "none";
  setTstClaudeProgress(0);
}

function handleTstClaudeModalBackdrop(event){
  if(!event) return;
  if(event.target && event.target.id === "td-claude-ocr-modal"){
    cancelTstClaudeOcr();
  }
}

function resetTstClaudeOcrState(clearInput){
  tdClaudeFileType = null;
  tdClaudeImageBase64 = null;
  tdClaudeImageMediaType = null;
  tdClaudePdfDoc = null;
  tdClaudePageCanvases = {};
  tdClaudeSelectedPages = new Set();
  tdClaudeAllResults = [];

  var fileChip = document.getElementById("td-claude-file-chip");
  if(fileChip){
    fileChip.textContent = "";
    fileChip.style.display = "none";
  }

  var previewWrap = document.getElementById("td-claude-preview-wrap");
  var preview = document.getElementById("td-claude-img-preview");
  if(previewWrap) previewWrap.style.display = "none";
  if(preview) preview.src = "";

  var pdfSection = document.getElementById("td-claude-pdf-pages-section");
  var pagesGrid = document.getElementById("td-claude-pages-grid");
  var pageCount = document.getElementById("td-claude-page-count");
  if(pdfSection) pdfSection.style.display = "none";
  if(pagesGrid) pagesGrid.innerHTML = "";
  if(pageCount) pageCount.textContent = "";

  setTstClaudeProgress(0);
  setTstClaudeOcrStatus("Vision OCR idle", "#94a3b8");
  setTstClaudeModalStatus("Choose a file to begin.", "#7ec8f0");
  updateTstClaudeExtractButtonState();

  if(clearInput){
    var input = document.getElementById("td-ocr-claude-file");
    if(input) input.value = "";
  }
}

function cancelTstClaudeOcr(){
  if(tdClaudeOcrBusy){
    alert("Vision OCR is still running. Please wait for it to finish.");
    return;
  }
  closeTstClaudeModal();
  resetTstClaudeOcrState(true);
}

function openTstClaudeOcrPicker(){
  if(isAnyTstOcrBusy()) return;
  if(getTstOcrQuotaExceededScope(getTstOcrQuotaSnapshot())){
    showTstOcrQuotaNudge("Vision OCR");
    return;
  }
  var input = document.getElementById("td-ocr-claude-file");
  if(input) input.click();
}

function reselectTstClaudeOcrFile(){
  if(tdClaudeOcrBusy) return;
  if(getTstOcrQuotaExceededScope(getTstOcrQuotaSnapshot())){
    showTstOcrQuotaNudge("Vision OCR");
    return;
  }
  var input = document.getElementById("td-ocr-claude-file");
  if(input) input.click();
}

async function loadTstClaudeImage(file){
  var dataUrl = await readFileAsDataUrl(file);
  tdClaudeFileType = "image";
  tdClaudeImageMediaType = file.type || "image/jpeg";
  tdClaudeImageBase64 = toBase64FromDataUrl(dataUrl) || "";

  var previewWrap = document.getElementById("td-claude-preview-wrap");
  var preview = document.getElementById("td-claude-img-preview");
  var pdfSection = document.getElementById("td-claude-pdf-pages-section");
  if(preview) preview.src = dataUrl;
  if(previewWrap) previewWrap.style.display = "block";
  if(pdfSection) pdfSection.style.display = "none";

  setTstClaudeModalStatus("Image ready. Review and run Vision OCR extraction.", "#7ec8f0");
  updateTstClaudeExtractButtonState();
}

function toggleTstClaudePage(pageNum, el){
  if(tdClaudeSelectedPages.has(pageNum)){
    tdClaudeSelectedPages.delete(pageNum);
    if(el) el.classList.remove("is-selected");
  }else{
    tdClaudeSelectedPages.add(pageNum);
    if(el) el.classList.add("is-selected");
  }
  updateTstClaudePageCountLabel();
  updateTstClaudeExtractButtonState();
}

function selectAllTstClaudePages(){
  document.querySelectorAll("#td-claude-pages-grid .td-claude-page-thumb").forEach(function(el){
    var pageNum = Number(el.getAttribute("data-page"));
    if(pageNum >= 1) tdClaudeSelectedPages.add(pageNum);
    el.classList.add("is-selected");
  });
  updateTstClaudePageCountLabel();
  updateTstClaudeExtractButtonState();
}

function deselectAllTstClaudePages(){
  document.querySelectorAll("#td-claude-pages-grid .td-claude-page-thumb").forEach(function(el){
    var pageNum = Number(el.getAttribute("data-page"));
    if(pageNum >= 1) tdClaudeSelectedPages.delete(pageNum);
    el.classList.remove("is-selected");
  });
  updateTstClaudePageCountLabel();
  updateTstClaudeExtractButtonState();
}

async function loadTstClaudePdf(file){
  var ready = await ensurePdfJsReady();
  if(!ready) throw new Error("PDF reader is not available.");

  tdClaudeFileType = "pdf";
  tdClaudePdfDoc = null;
  tdClaudePageCanvases = {};
  tdClaudeSelectedPages = new Set();

  var buf = await file.arrayBuffer();
  tdClaudePdfDoc = await window.pdfjsLib.getDocument({ data: buf }).promise;

  var count = tdClaudePdfDoc.numPages || 0;
  var pdfSection = document.getElementById("td-claude-pdf-pages-section");
  var previewWrap = document.getElementById("td-claude-preview-wrap");
  var pagesGrid = document.getElementById("td-claude-pages-grid");
  var pageCount = document.getElementById("td-claude-page-count");
  if(previewWrap) previewWrap.style.display = "none";
  if(pdfSection) pdfSection.style.display = "block";
  if(pagesGrid) pagesGrid.innerHTML = "";
  if(pageCount) pageCount.textContent = "";

  for(var i=1; i<=count; i++){
    setTstClaudeModalStatus("Rendering PDF page " + i + "/" + count + "...", "#7ec8f0");
    setTstClaudeProgress(Math.round((i - 1) / Math.max(1, count) * 100));

    var thumb = document.createElement("div");
    thumb.className = "td-claude-page-thumb is-selected";
    thumb.setAttribute("data-page", String(i));
    thumb.innerHTML = '<canvas></canvas><div class="td-claude-page-label">Page ' + i + '</div><div class="td-claude-page-check">✓</div>';
    thumb.addEventListener("click", (function(pageNum, el){
      return function(){ toggleTstClaudePage(pageNum, el); };
    })(i, thumb));
    if(pagesGrid) pagesGrid.appendChild(thumb);

    tdClaudeSelectedPages.add(i);
    var page = await tdClaudePdfDoc.getPage(i);

    var viewportThumb = page.getViewport({ scale:0.4 });
    var thumbCanvas = thumb.querySelector("canvas");
    thumbCanvas.width = Math.ceil(viewportThumb.width);
    thumbCanvas.height = Math.ceil(viewportThumb.height);
    await page.render({ canvasContext:thumbCanvas.getContext("2d"), viewport:viewportThumb }).promise;

    var viewportFull = page.getViewport({ scale:2.5 });
    var fullCanvas = document.createElement("canvas");
    fullCanvas.width = Math.ceil(viewportFull.width);
    fullCanvas.height = Math.ceil(viewportFull.height);
    await page.render({ canvasContext:fullCanvas.getContext("2d"), viewport:viewportFull }).promise;
    tdClaudePageCanvases[i] = fullCanvas.toDataURL("image/jpeg", 0.92).split(",")[1];
  }

  setTstClaudeProgress(100);
  setTimeout(function(){ setTstClaudeProgress(0); }, 400);
  updateTstClaudePageCountLabel(count);
  setTstClaudeModalStatus("PDF ready. Select pages and run Vision OCR extraction.", "#7ec8f0");
  updateTstClaudeExtractButtonState();
}

function mergeClaudeResultIntoTstGrid(targetGrid, headers, rows){
  var safeGrid = Array.isArray(targetGrid) ? targetGrid : createEmptyTstClaudeGrid();
  var safeHeaders = Array.isArray(headers) ? headers : [];
  var safeRows = Array.isArray(rows) ? rows : [];
  var colToRow = {};

  safeHeaders.forEach(function(h, i){
    if(i === 0) return;
    var key = String(h || "").toLowerCase().replace(/[.\s_]+/g, " ").trim();
    for(var hi=0; hi<TD_CLAUDE_OCR_HEADER_MAP.length; hi++){
      var entry = TD_CLAUDE_OCR_HEADER_MAP[hi];
      if(entry.patterns.some(function(pattern){ return key.indexOf(pattern) >= 0; })){
        colToRow[i] = entry.row;
        break;
      }
    }
  });

  safeRows.forEach(function(row){
    var phNum = parseInt(row && row[0], 10);
    if(isNaN(phNum) || phNum < 1 || phNum > TD_CLAUDE_OCR_PH_COUNT) return;
    var phIdx = phNum - 1;
    Object.keys(colToRow).forEach(function(ci){
      var ri = colToRow[ci];
      var value = row[ci];
      if(value !== undefined && value !== null && String(value).trim() !== ""){
        safeGrid[ri][phIdx] = String(value);
      }
    });
  });

  return safeGrid;
}

function extractTstValuesFromClaudeResults(results){
  var merged = createEmptyTstClaudeGrid();
  var list = Array.isArray(results) ? results : [results];
  for(var i=0; i<list.length; i++){
    var res = list[i] || {};
    if(Array.isArray(res.headers) && Array.isArray(res.rows)){
      mergeClaudeResultIntoTstGrid(merged, res.headers, res.rows);
    }
  }
  return merged[0].concat(merged[1], merged[2], merged[3]);
}

async function callClaudeVisionForTst(b64, mediaType) {
  var sys = 'You are an expert OCR assistant for handwritten data tables used in industrial BMS systems.\nExtract ALL data from the table in the image. Return ONLY valid JSON with NO markdown, NO backticks, NO explanation:\n{"headers":["Peep hole no.","AB Bot","CD Bot","AB Top","CD Top"],"rows":[[1,960,850,942,941],[2,950,834,943,982]]}\nRules: First column is always the peep hole number (integer). Other 4 columns are numeric temperature/pressure readings. Include all rows. Never skip a row.';

  try {
    var resp = await fetch(TD_CLAUDE_OCR_WORKER_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514", max_tokens: 2000,
        system: sys,
        messages: [{ role:"user", content:[
          { type:"image", source:{ type:"base64", media_type:mediaType, data:b64 } },
          { type:"text",  text:"Extract the complete handwritten table. Return JSON only." }
        ]}]
      })
    });
    var data = await resp.json();
    if (data.error) return { error: typeof data.error === "string" ? data.error : data.error.message, headers:[], rows:[] };
    if (!data.content || !data.content.length) return { error:"Empty API response", headers:[], rows:[], raw: JSON.stringify(data) };
    var text = data.content.map(function(block){ return block.text || ""; }).join("");
    try {
      var parsed = JSON.parse(text.replace(/```json|```/g, "").trim());
      return { headers: parsed.headers || [], rows: parsed.rows || [], raw: text };
    } catch(parseErr) {
      return { headers:[], rows:[], raw:"Parse error: " + parseErr.message + "\n\n" + text };
    }
  } catch(err) {
    return { error:"Fetch failed: " + err.message, headers:[], rows:[] };
  }
}

async function startTstClaudeExtraction() {
  if(tdClaudeOcrBusy || !tdClaudeFileType) return;
  if(getTstOcrQuotaExceededScope(getTstOcrQuotaSnapshot())){
    showTstOcrQuotaNudge("Vision OCR");
    updateTstClaudeExtractButtonState();
    return;
  }
  if(tdClaudeFileType === "pdf" && tdClaudeSelectedPages.size < 1){
    setTstClaudeModalStatus("Select at least one PDF page first.", "#fbbf24");
    updateTstClaudeExtractButtonState();
    return;
  }

  if(tdVoiceFillListening || tdVoiceFillKeepAlive){
    try{ stopTstVoiceInput(); }catch(e){}
  }

  var quotaReservation = reserveTstOcrQuotaSlot("vision");
  if(!quotaReservation.ok){
    showTstOcrQuotaNudge("Vision OCR", quotaReservation.reason);
    updateTstClaudeExtractButtonState();
    renderTstOcrButtonStates();
    return;
  }
  renderTstOcrQuotaHint();
  renderTstOcrButtonStates();
  tdClaudeAllResults = [];
  setTstClaudeOcrBusy(true);

  var success = false;
  try {
    if (tdClaudeFileType === "image") {
      setTstClaudeModalStatus("Sending image to Vision OCR...", "#7ec8f0");
      var imageResult = await callClaudeVisionForTst(tdClaudeImageBase64, tdClaudeImageMediaType || "image/jpeg");
      imageResult.page = "Image";
      tdClaudeAllResults.push(imageResult);
    } else {
      var pages = Array.from(tdClaudeSelectedPages).sort(function(a,b){ return a-b; });
      if (!pages.length) {
        setTstClaudeModalStatus("Select at least one PDF page first.", "#fbbf24");
        return;
      }
      for (var i=0; i<pages.length; i++) {
        setTstClaudeModalStatus("Extracting page " + pages[i] + " (" + (i+1) + "/" + pages.length + ")...", "#7ec8f0");
        setTstClaudeProgress(Math.round(i / Math.max(1, pages.length) * 100));
        var pageResult = await callClaudeVisionForTst(tdClaudePageCanvases[pages[i]], "image/jpeg");
        pageResult.page = pages[i];
        tdClaudeAllResults.push(pageResult);
      }
      setTstClaudeProgress(100);
      setTimeout(function(){ setTstClaudeProgress(0); }, 800);
    }

    var values = extractTstValuesFromClaudeResults(tdClaudeAllResults);
    var written = fillTdPeepFieldsFromList(values, true);
    if (written < 1) {
      var failMsg = (tdClaudeAllResults[0] && (tdClaudeAllResults[0].error || tdClaudeAllResults[0].raw)) || "No valid TST values detected from Vision OCR.";
      setTstClaudeModalStatus("Vision OCR could not detect usable TST values.", "#fca5a5");
      setTstClaudeOcrStatus("Vision OCR failed", "#fca5a5");
      alert("Vision OCR failed: " + failMsg);
      return;
    }

    success = true;
    setTstClaudeOcrStatus("Filled " + written + " cells", "#34d399");
    setTstClaudeModalStatus("Filled " + written + " TST cells from Vision OCR.", "#34d399");
    showToast("✅ Vision OCR filled " + written + " TST cells.");
  } catch(err) {
    setTstClaudeModalStatus("Vision OCR failed.", "#fca5a5");
    setTstClaudeOcrStatus("Vision OCR failed", "#fca5a5");
    alert("Vision OCR failed: " + (err && err.message ? err.message : err));
  } finally {
    setTstClaudeOcrBusy(false);
    if(success){
      closeTstClaudeModal();
      resetTstClaudeOcrState(true);
    }else{
      updateTstClaudeExtractButtonState();
    }
  }
}

async function handleTstClaudeOcrSelect(event){
  var fileInput = document.getElementById("td-ocr-claude-file");
  var file = event && event.target && event.target.files ? event.target.files[0] : null;
  if(!file || isAnyTstOcrBusy()){
    if(fileInput) fileInput.value = "";
    return;
  }

  try{
    var fileKind = getTstOcrFileKind(file);
    if(!fileKind){
      alert("Please upload a PDF or image file (JPG, PNG, WEBP, HEIC).");
      return;
    }
    if((file.size || 0) > TD_CLAUDE_OCR_MAX_MB * 1024 * 1024){
      alert("File is too large. Please keep it under " + TD_CLAUDE_OCR_MAX_MB + " MB.");
      return;
    }
    if(getTstOcrQuotaExceededScope(getTstOcrQuotaSnapshot())){
      showTstOcrQuotaNudge("Vision OCR");
      return;
    }
    if(tdVoiceFillListening || tdVoiceFillKeepAlive){
      try{ stopTstVoiceInput(); }catch(e){}
    }

    resetTstClaudeOcrState(false);
    openTstClaudeModal();

    var chip = document.getElementById("td-claude-file-chip");
    if(chip){
      chip.textContent = file.name || (fileKind === "pdf" ? "tst.pdf" : "tst-image");
      chip.style.display = "inline-flex";
    }

    setTstClaudeOcrStatus(fileKind === "pdf" ? "Preparing Vision OCR PDF..." : "Preparing Vision OCR image...", "#7ec8f0");
    setTstClaudeModalStatus(fileKind === "pdf" ? "Loading PDF pages..." : "Loading image preview...", "#7ec8f0");

    if(fileKind === "pdf") await loadTstClaudePdf(file);
    else await loadTstClaudeImage(file);
  }catch(err){
    closeTstClaudeModal();
    resetTstClaudeOcrState(true);
    setTstClaudeOcrStatus("Vision OCR failed", "#fca5a5");
    alert("Could not prepare Vision OCR file: " + (err && err.message ? err.message : err));
  }finally{
    if(fileInput) fileInput.value = "";
  }
}

function getTstOcrFileKind(file){
  var mime = String(file && file.type || "").toLowerCase();
  var name = String(file && file.name || "");
  if(mime === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  if(mime.indexOf("image/") === 0 || /\.(jpg|jpeg|png|webp|bmp|gif|tif|tiff|heic|heif)$/i.test(name)) return "image";
  return "";
}

function readFileAsDataUrl(file){
  return new Promise(function(resolve, reject){
    try{
      var fr = new FileReader();
      fr.onload = function(){ resolve(String(fr.result || "")); };
      fr.onerror = function(){ reject(new Error("Could not read selected image file.")); };
      fr.readAsDataURL(file);
    }catch(err){
      reject(err);
    }
  });
}

function loadImageFromDataUrl(dataUrl){
  return new Promise(function(resolve, reject){
    try{
      var img = new Image();
      img.onload = function(){ resolve(img); };
      img.onerror = function(){ reject(new Error("Could not decode selected image.")); };
      img.src = dataUrl;
    }catch(err){
      reject(err);
    }
  });
}

function toBase64FromDataUrl(dataUrl){
  var str = String(dataUrl || "");
  var idx = str.indexOf(",");
  if(idx < 0) return "";
  return str.slice(idx + 1).trim();
}

function getTstOcrFailureMessage(results, fallbackText){
  var list = Array.isArray(results) ? results : [results];
  for(var i=0; i<list.length; i++){
    var item = list[i] || {};
    if(item.error) return String(item.error);
    if(item.raw) return String(item.raw);
  }
  return String(fallbackText || "No valid TST values detected.");
}

async function buildOperatorTstOcrPayload(file){
  var fileKind = getTstOcrFileKind(file);
  if(!fileKind){
    throw new Error("Please upload a PDF or image file (JPG, PNG, WEBP, HEIC).");
  }

  var maxMb = Math.max(TD_CLAUDE_OCR_MAX_MB, TD_PDF_OCR_MAX_MB);
  if((file.size || 0) > maxMb * 1024 * 1024){
    throw new Error("File is too large. Please keep it under " + maxMb + " MB.");
  }

  if(fileKind === "image"){
    setTstOperatorOcrBusyLabel("⏳ Preparing scanned image...");
    var dataUrl = await readFileAsDataUrl(file);
    return {
      fileKind: "image",
      name: file.name || "tst-image",
      pages: [{
        page: "Image",
        base64: toBase64FromDataUrl(dataUrl) || "",
        mediaType: file.type || "image/jpeg"
      }]
    };
  }

  var ready = await ensurePdfJsReady();
  if(!ready) throw new Error("PDF reader is not available.");

  setTstOperatorOcrBusyLabel("⏳ Opening scanned PDF...");
  var buf = await file.arrayBuffer();
  var pdfDoc = await window.pdfjsLib.getDocument({ data: buf }).promise;
  var totalPages = pdfDoc.numPages || 0;
  if(totalPages < 1) throw new Error("PDF has no pages to scan.");

  var pages = [];
  for(var i=1; i<=totalPages; i++){
    setTstOperatorOcrBusyLabel("⏳ Preparing PDF page " + i + "/" + totalPages + "...");
    var page = await pdfDoc.getPage(i);
    var viewportFull = page.getViewport({ scale: 2.5 });
    var fullCanvas = document.createElement("canvas");
    fullCanvas.width = Math.ceil(viewportFull.width);
    fullCanvas.height = Math.ceil(viewportFull.height);
    await page.render({ canvasContext: fullCanvas.getContext("2d"), viewport: viewportFull }).promise;
    pages.push({
      page: i,
      base64: fullCanvas.toDataURL("image/jpeg", 0.92).split(",")[1],
      mediaType: "image/jpeg"
    });
  }

  return {
    fileKind: "pdf",
    name: file.name || "tst.pdf",
    pages: pages
  };
}

async function runOperatorTstOcrWithProvider(providerKey, payload){
  var safeProvider = providerKey === "gpt4" ? "gpt4" : "claude";
  var reservation = reserveTstOperatorOcrProviderUsage(safeProvider);
  var providerLabel = getTstOperatorOcrProviderLabel(safeProvider);
  if(!reservation.ok){
    return { ok: false, providerKey: safeProvider, providerLabel: providerLabel, results: [], written: 0, error: reservation.reason };
  }

  var pages = Array.isArray(payload && payload.pages) ? payload.pages : [];
  if(!pages.length){
    return { ok: false, providerKey: safeProvider, providerLabel: providerLabel, results: [], written: 0, error: "No scan pages were prepared for OCR." };
  }

  var results = [];
  try{
    for(var i=0; i<pages.length; i++){
      var page = pages[i] || {};
      if(pages.length > 1){
        setTstOperatorOcrBusyLabel("⏳ Processing scanned TST page " + (i + 1) + "/" + pages.length + "...");
      }else{
        setTstOperatorOcrBusyLabel("⏳ Processing scanned TST...");
      }
      var result = safeProvider === "gpt4"
        ? await callGpt4VisionForTst(page.base64, page.mediaType || "image/jpeg")
        : await callClaudeVisionForTst(page.base64, page.mediaType || "image/jpeg");
      result.page = page.page;
      results.push(result);
    }
  }catch(err){
    return {
      ok: false,
      providerKey: safeProvider,
      providerLabel: providerLabel,
      results: results,
      written: 0,
      error: err && err.message ? err.message : String(err)
    };
  }

  var values = extractTstValuesFromClaudeResults(results);
  var written = fillTdPeepFieldsFromList(values, true);
  if(written < 1){
    return {
      ok: false,
      providerKey: safeProvider,
      providerLabel: providerLabel,
      results: results,
      written: 0,
      error: getTstOcrFailureMessage(results, "OCR could not detect usable TST values.")
    };
  }

  return {
    ok: true,
    providerKey: safeProvider,
    providerLabel: providerLabel,
    results: results,
    written: written,
    snapshot: reservation.snapshot
  };
}

async function handleTstOperatorOcrSelect(event){
  var fileInput = document.getElementById("td-ocr-operator-file");
  var file = event && event.target && event.target.files ? event.target.files[0] : null;
  if(!file || isAnyTstOcrBusy()){
    if(fileInput) fileInput.value = "";
    return;
  }

  try{
    if(tdVoiceFillListening || tdVoiceFillKeepAlive){
      try{ stopTstVoiceInput(); }catch(e){}
    }

    setTstOperatorOcrBusy(true, "⏳ Preparing scanned TST...");
    var payload = await buildOperatorTstOcrPayload(file);
    var usageSnapshot = getTstOperatorOcrUsageSnapshot();
    var primaryProvider = getPreferredTstOperatorOcrProvider(usageSnapshot);
    var fallbackProvider = primaryProvider === "claude" ? "gpt4" : "claude";

    var primaryResult = await runOperatorTstOcrWithProvider(primaryProvider, payload);
    if(primaryResult.ok){
      setTstOperatorOcrBusyLabel("✅ Filled " + primaryResult.written + " TST cells");
      showToast("✅ OCR filled " + primaryResult.written + " TST cells.");
      return;
    }

    showToast("⚠ Retrying scanned TST with backup OCR route...");
    var fallbackResult = await runOperatorTstOcrWithProvider(fallbackProvider, payload);
    if(fallbackResult.ok){
      setTstOperatorOcrBusyLabel("✅ Filled " + fallbackResult.written + " TST cells");
      showToast("✅ OCR filled " + fallbackResult.written + " TST cells.");
      return;
    }

    alert(
      "Scanned TST processing failed.\n\n"
      + "First attempt: " + primaryResult.error
      + "\n\n"
      + "Backup attempt: " + fallbackResult.error
    );
  }catch(err){
    alert("Could not process scanned TST file: " + (err && err.message ? err.message : err));
  }finally{
    setTstOperatorOcrBusy(false);
    if(fileInput) fileInput.value = "";
  }
}

function setTstPdfModalStatus(msg, color){
  var el = document.getElementById("td-pdf-modal-status");
  if(!el) return;
  el.textContent = msg || "Choose a file to begin.";
  el.style.color = color || "#7ec8f0";
}

function setTstPdfProgress(pct){
  var wrap = document.getElementById("td-pdf-progress-wrap");
  var bar = document.getElementById("td-pdf-progress-bar");
  if(!wrap || !bar) return;
  var value = Math.max(0, Math.min(100, Number(pct) || 0));
  bar.style.width = value + "%";
  wrap.style.display = (value > 0 && value < 100) ? "block" : "none";
  if(value <= 0) bar.style.width = "0%";
}

function updateTstPdfExtractButtonState(){
  var btn = document.getElementById("td-pdf-extract-btn");
  if(!btn) return;
  var hasFile = !!tdPdfFileType;
  var noPdfPages = (tdPdfFileType === "pdf" && tdPdfSelectedPages.size < 1);
  var quotaSnapshot = getTstOcrQuotaSnapshot();
  var quotaBlocked = !!getTstOcrQuotaExceededScope(quotaSnapshot);
  var disabled = tdPdfOcrBusy || !hasFile || noPdfPages || quotaBlocked;
  btn.disabled = disabled;
  btn.style.opacity = disabled ? "0.62" : "1";
  btn.style.cursor = disabled ? "not-allowed" : "pointer";
  btn.textContent = tdPdfOcrBusy ? "⏳ Extracting..." : "⚡ Extract & Fill TST";
  btn.title = quotaBlocked ? buildTstOcrQuotaBlockedMessage(quotaSnapshot) : "";
  var modal = document.getElementById("td-pdf-ocr-modal");
  if(quotaBlocked && modal && modal.style.display === "flex" && !tdPdfOcrBusy){
    setTstPdfModalStatus(buildTstOcrQuotaBlockedMessage(quotaSnapshot), "#fbbf24");
  }
}

function updateTstPdfPageCountLabel(totalPages){
  var el = document.getElementById("td-pdf-page-count");
  if(!el) return;
  var total = Number(totalPages || (tdPdfPdfDoc && tdPdfPdfDoc.numPages) || 0);
  if(total < 1){
    el.textContent = "";
    return;
  }
  el.textContent = tdPdfSelectedPages.size + "/" + total + " pages selected";
}

function openTstPdfModal(){
  var modal = document.getElementById("td-pdf-ocr-modal");
  if(modal) modal.style.display = "flex";
}

function closeTstPdfModal(){
  var modal = document.getElementById("td-pdf-ocr-modal");
  if(modal) modal.style.display = "none";
  setTstPdfProgress(0);
}

function handleTstPdfModalBackdrop(event){
  if(!event) return;
  if(event.target && event.target.id === "td-pdf-ocr-modal"){
    cancelTstPdfOcr();
  }
}

function resetTstPdfOcrState(clearInput){
  tdPdfFileType = null;
  tdPdfImageBase64 = null;
  tdPdfImageMediaType = null;
  tdPdfPdfDoc = null;
  tdPdfPageCanvases = {};
  tdPdfSelectedPages = new Set();
  tdPdfAllResults = [];

  var fileChip = document.getElementById("td-pdf-file-chip");
  if(fileChip){
    fileChip.textContent = "";
    fileChip.style.display = "none";
  }

  var previewWrap = document.getElementById("td-pdf-preview-wrap");
  var preview = document.getElementById("td-pdf-img-preview");
  if(previewWrap) previewWrap.style.display = "none";
  if(preview) preview.src = "";

  var pdfSection = document.getElementById("td-pdf-pdf-pages-section");
  var pagesGrid = document.getElementById("td-pdf-pages-grid");
  var pageCount = document.getElementById("td-pdf-page-count");
  if(pdfSection) pdfSection.style.display = "none";
  if(pagesGrid) pagesGrid.innerHTML = "";
  if(pageCount) pageCount.textContent = "";

  setTstPdfProgress(0);
  setTstPdfOcrStatus("GPT-4 Vision OCR idle", "#94a3b8");
  setTstPdfModalStatus("Choose a file to begin.", "#7ec8f0");
  updateTstPdfExtractButtonState();

  if(clearInput){
    var input = document.getElementById("td-ocr-pdf-file");
    if(input) input.value = "";
  }
}

function cancelTstPdfOcr(){
  if(tdPdfOcrBusy){
    alert("GPT-4 Vision OCR is still running. Please wait for it to finish.");
    return;
  }
  closeTstPdfModal();
  resetTstPdfOcrState(true);
}

function reselectTstPdfOcrFile(){
  if(tdPdfOcrBusy) return;
  if(getTstOcrQuotaExceededScope(getTstOcrQuotaSnapshot())){
    showTstOcrQuotaNudge("GPT-4 Vision OCR");
    return;
  }
  var input = document.getElementById("td-ocr-pdf-file");
  if(input) input.click();
}

async function loadTstPdfImage(file){
  var dataUrl = await readFileAsDataUrl(file);
  tdPdfFileType = "image";
  tdPdfImageMediaType = file.type || "image/jpeg";
  tdPdfImageBase64 = toBase64FromDataUrl(dataUrl) || "";

  var previewWrap = document.getElementById("td-pdf-preview-wrap");
  var preview = document.getElementById("td-pdf-img-preview");
  var pdfSection = document.getElementById("td-pdf-pdf-pages-section");
  if(preview) preview.src = dataUrl;
  if(previewWrap) previewWrap.style.display = "block";
  if(pdfSection) pdfSection.style.display = "none";

  setTstPdfModalStatus("Image ready. Review and run GPT-4 Vision OCR extraction.", "#7ec8f0");
  updateTstPdfExtractButtonState();
}

function toggleTstPdfPage(pageNum, el){
  if(tdPdfSelectedPages.has(pageNum)){
    tdPdfSelectedPages.delete(pageNum);
    if(el) el.classList.remove("is-selected");
  }else{
    tdPdfSelectedPages.add(pageNum);
    if(el) el.classList.add("is-selected");
  }
  updateTstPdfPageCountLabel();
  updateTstPdfExtractButtonState();
}

function selectAllTstPdfPages(){
  document.querySelectorAll("#td-pdf-pages-grid .td-claude-page-thumb").forEach(function(el){
    var pageNum = Number(el.getAttribute("data-page"));
    if(pageNum >= 1) tdPdfSelectedPages.add(pageNum);
    el.classList.add("is-selected");
  });
  updateTstPdfPageCountLabel();
  updateTstPdfExtractButtonState();
}

function deselectAllTstPdfPages(){
  document.querySelectorAll("#td-pdf-pages-grid .td-claude-page-thumb").forEach(function(el){
    var pageNum = Number(el.getAttribute("data-page"));
    if(pageNum >= 1) tdPdfSelectedPages.delete(pageNum);
    el.classList.remove("is-selected");
  });
  updateTstPdfPageCountLabel();
  updateTstPdfExtractButtonState();
}

async function ensurePdfJsReady(){
  if(!window.pdfjsLib) return false;
  if(window.pdfjsLib.GlobalWorkerOptions){
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker.min.js";
  }
  return true;
}

async function loadTstPdfPdf(file){
  var ready = await ensurePdfJsReady();
  if(!ready) throw new Error("PDF reader is not available.");

  tdPdfFileType = "pdf";
  tdPdfPdfDoc = null;
  tdPdfPageCanvases = {};
  tdPdfSelectedPages = new Set();

  var buf = await file.arrayBuffer();
  tdPdfPdfDoc = await window.pdfjsLib.getDocument({ data: buf }).promise;

  var count = tdPdfPdfDoc.numPages || 0;
  var pdfSection = document.getElementById("td-pdf-pdf-pages-section");
  var previewWrap = document.getElementById("td-pdf-preview-wrap");
  var pagesGrid = document.getElementById("td-pdf-pages-grid");
  var pageCount = document.getElementById("td-pdf-page-count");
  if(previewWrap) previewWrap.style.display = "none";
  if(pdfSection) pdfSection.style.display = "block";
  if(pagesGrid) pagesGrid.innerHTML = "";
  if(pageCount) pageCount.textContent = "";

  for(var i=1; i<=count; i++){
    setTstPdfModalStatus("Rendering PDF page " + i + "/" + count + "...", "#7ec8f0");
    setTstPdfProgress(Math.round((i - 1) / Math.max(1, count) * 100));

    var thumb = document.createElement("div");
    thumb.className = "td-claude-page-thumb is-selected";
    thumb.setAttribute("data-page", String(i));
    thumb.innerHTML = '<canvas></canvas><div class="td-claude-page-label">Page ' + i + '</div><div class="td-claude-page-check">✓</div>';
    thumb.addEventListener("click", (function(pageNum, el){
      return function(){ toggleTstPdfPage(pageNum, el); };
    })(i, thumb));
    if(pagesGrid) pagesGrid.appendChild(thumb);

    tdPdfSelectedPages.add(i);
    var page = await tdPdfPdfDoc.getPage(i);

    var viewportThumb = page.getViewport({ scale: 0.4 });
    var thumbCanvas = thumb.querySelector("canvas");
    thumbCanvas.width = Math.ceil(viewportThumb.width);
    thumbCanvas.height = Math.ceil(viewportThumb.height);
    await page.render({ canvasContext: thumbCanvas.getContext("2d"), viewport: viewportThumb }).promise;

    var viewportFull = page.getViewport({ scale: 2.5 });
    var fullCanvas = document.createElement("canvas");
    fullCanvas.width = Math.ceil(viewportFull.width);
    fullCanvas.height = Math.ceil(viewportFull.height);
    await page.render({ canvasContext: fullCanvas.getContext("2d"), viewport: viewportFull }).promise;
    tdPdfPageCanvases[i] = fullCanvas.toDataURL("image/jpeg", 0.92).split(",")[1];
  }

  setTstPdfProgress(100);
  setTimeout(function(){ setTstPdfProgress(0); }, 400);
  updateTstPdfPageCountLabel(count);
  setTstPdfModalStatus("PDF ready. Select pages and run GPT-4 Vision OCR extraction.", "#7ec8f0");
  updateTstPdfExtractButtonState();
}

function extractGptVisionMessageText(data){
  if(!data || !Array.isArray(data.choices) || !data.choices.length) return "";
  var message = data.choices[0] && data.choices[0].message ? data.choices[0].message : {};
  var content = message.content;
  if(typeof content === "string") return content;
  if(content && typeof content === "object" && typeof content.text === "string") return content.text;
  if(Array.isArray(content)){
    return content.map(function(part){
      if(!part) return "";
      if(typeof part === "string") return part;
      if(typeof part.text === "string") return part.text;
      return "";
    }).join("");
  }
  return "";
}

function parseTstVisionJsonPayload(text){
  var raw = String(text || "").replace(/```json|```/gi, "").trim();
  if(!raw) return { headers: [], rows: [], raw: "" };
  var candidates = [raw];
  var start = raw.indexOf("{");
  var end = raw.lastIndexOf("}");
  if(start >= 0 && end > start){
    var sliced = raw.slice(start, end + 1);
    if(sliced !== raw) candidates.push(sliced);
  }
  for(var i=0; i<candidates.length; i++){
    try{
      var parsed = JSON.parse(candidates[i]);
      return {
        headers: Array.isArray(parsed.headers) ? parsed.headers : [],
        rows: Array.isArray(parsed.rows) ? parsed.rows : [],
        raw: raw
      };
    }catch(e){}
  }
  return { headers: [], rows: [], raw: "Parse error: Could not decode JSON response.\n\n" + raw };
}

async function callGpt4VisionForTst(b64, mediaType){
  var prompt = 'You are an expert OCR assistant for handwritten TST data tables used in industrial furnaces.\nExtract ALL visible data from the table in the image. Return ONLY valid JSON with NO markdown, NO backticks, NO explanation:\n{"headers":["Peep hole no.","AB Bot","CD Bot","AB Top","CD Top"],"rows":[[1,930,931,932,933],[2,934,935,936,937]]}\nRules: First column is the peep hole number (integer 1-15). The other 4 columns are numeric TST readings. Keep one row per peep hole. Include every visible row. If a cell is unreadable, use an empty string for that cell. Never invent values.';

  try{
    var resp = await fetch(TD_GPT4_VISION_OCR_WORKER_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: TD_GPT4_VISION_OCR_MODEL,
        max_tokens: 2000,
        messages: [{
          role: "user",
          content: [
            {
              type: "image_url",
              image_url: {
                url: "data:" + (mediaType || "image/jpeg") + ";base64," + b64,
                detail: "high"
              }
            },
            {
              type: "text",
              text: prompt
            }
          ]
        }]
      })
    });

    var rawBody = await resp.text();
    var data = {};
    try{
      data = rawBody ? JSON.parse(rawBody) : {};
    }catch(parseErr){
      return { error: "Invalid JSON response from GPT-4 Vision OCR", headers: [], rows: [], raw: rawBody };
    }
    if(!resp.ok){
      var errMsg = "HTTP " + resp.status;
      if(data && data.error){
        errMsg = typeof data.error === "string" ? data.error : (data.error.message || errMsg);
      }
      return { error: errMsg, headers: [], rows: [], raw: rawBody };
    }
    if(data && data.error){
      return {
        error: typeof data.error === "string" ? data.error : (data.error.message || JSON.stringify(data.error)),
        headers: [],
        rows: [],
        raw: rawBody
      };
    }
    if(!data || !Array.isArray(data.choices) || !data.choices.length){
      return { error: "No choices in response", headers: [], rows: [], raw: rawBody };
    }

    return parseTstVisionJsonPayload(extractGptVisionMessageText(data));
  }catch(err){
    return { error: "Fetch failed: " + err.message, headers: [], rows: [] };
  }
}

async function startTstPdfExtraction(){
  if(tdPdfOcrBusy || !tdPdfFileType) return;
  if(getTstOcrQuotaExceededScope(getTstOcrQuotaSnapshot())){
    showTstOcrQuotaNudge("GPT-4 Vision OCR");
    updateTstPdfExtractButtonState();
    return;
  }
  if(tdPdfFileType === "pdf" && tdPdfSelectedPages.size < 1){
    setTstPdfModalStatus("Select at least one PDF page first.", "#fbbf24");
    updateTstPdfExtractButtonState();
    return;
  }

  if(tdVoiceFillListening || tdVoiceFillKeepAlive){
    try{ stopTstVoiceInput(); }catch(e){}
  }

  var quotaReservation = reserveTstOcrQuotaSlot("gpt4-vision");
  if(!quotaReservation.ok){
    showTstOcrQuotaNudge("GPT-4 Vision OCR", quotaReservation.reason);
    updateTstPdfExtractButtonState();
    renderTstOcrButtonStates();
    return;
  }

  renderTstOcrQuotaHint();
  renderTstOcrButtonStates();
  tdPdfAllResults = [];
  setTstPdfOcrBusy(true);

  var success = false;
  try{
    if(tdPdfFileType === "image"){
      setTstPdfModalStatus("Sending image to GPT-4 Vision OCR...", "#7ec8f0");
      var imageResult = await callGpt4VisionForTst(tdPdfImageBase64, tdPdfImageMediaType || "image/jpeg");
      imageResult.page = "Image";
      tdPdfAllResults.push(imageResult);
    }else{
      var pages = Array.from(tdPdfSelectedPages).sort(function(a, b){ return a - b; });
      if(!pages.length){
        setTstPdfModalStatus("Select at least one PDF page first.", "#fbbf24");
        return;
      }
      for(var i=0; i<pages.length; i++){
        setTstPdfModalStatus("Extracting page " + pages[i] + " (" + (i + 1) + "/" + pages.length + ")...", "#7ec8f0");
        setTstPdfProgress(Math.round(i / Math.max(1, pages.length) * 100));
        var pageResult = await callGpt4VisionForTst(tdPdfPageCanvases[pages[i]], "image/jpeg");
        pageResult.page = pages[i];
        tdPdfAllResults.push(pageResult);
      }
      setTstPdfProgress(100);
      setTimeout(function(){ setTstPdfProgress(0); }, 800);
    }

    var values = extractTstValuesFromClaudeResults(tdPdfAllResults);
    var written = fillTdPeepFieldsFromList(values, true);
    if(written < 1){
      var failMsg = (tdPdfAllResults[0] && (tdPdfAllResults[0].error || tdPdfAllResults[0].raw)) || "No valid TST values detected from GPT-4 Vision OCR.";
      setTstPdfModalStatus("GPT-4 Vision OCR could not detect usable TST values.", "#fca5a5");
      setTstPdfOcrStatus("GPT-4 Vision OCR failed", "#fca5a5");
      alert("GPT-4 Vision OCR failed: " + failMsg);
      return;
    }

    success = true;
    setTstPdfOcrStatus("Filled " + written + " cells", "#34d399");
    setTstPdfModalStatus("Filled " + written + " TST cells from GPT-4 Vision OCR.", "#34d399");
    showToast("✅ GPT-4 Vision OCR filled " + written + " TST cells.");
  }catch(err){
    setTstPdfModalStatus("GPT-4 Vision OCR failed.", "#fca5a5");
    setTstPdfOcrStatus("GPT-4 Vision OCR failed", "#fca5a5");
    alert("GPT-4 Vision OCR failed: " + (err && err.message ? err.message : err));
  }finally{
    setTstPdfOcrBusy(false);
    if(success){
      closeTstPdfModal();
      resetTstPdfOcrState(true);
    }else{
      updateTstPdfExtractButtonState();
    }
  }
}

async function handleTstPdfOcrSelect(event){
  var fileInput = document.getElementById("td-ocr-pdf-file");
  var file = event && event.target && event.target.files ? event.target.files[0] : null;
  if(!file || isAnyTstOcrBusy()){
    if(fileInput) fileInput.value = "";
    return;
  }

  try{
    var fileKind = getTstOcrFileKind(file);
    if(!fileKind){
      alert("Please upload a PDF or image file (JPG, PNG, WEBP, HEIC).");
      return;
    }
    if((file.size || 0) > TD_PDF_OCR_MAX_MB * 1024 * 1024){
      alert("File is too large. Please keep it under " + TD_PDF_OCR_MAX_MB + " MB.");
      return;
    }
    if(getTstOcrQuotaExceededScope(getTstOcrQuotaSnapshot())){
      showTstOcrQuotaNudge("GPT-4 Vision OCR");
      return;
    }
    if(tdVoiceFillListening || tdVoiceFillKeepAlive){
      try{ stopTstVoiceInput(); }catch(e){}
    }

    resetTstPdfOcrState(false);
    openTstPdfModal();

    var chip = document.getElementById("td-pdf-file-chip");
    if(chip){
      chip.textContent = file.name || (fileKind === "pdf" ? "tst.pdf" : "tst-image");
      chip.style.display = "inline-flex";
    }

    setTstPdfOcrStatus(fileKind === "pdf" ? "Preparing GPT-4 Vision PDF..." : "Preparing GPT-4 Vision image...", "#7ec8f0");
    setTstPdfModalStatus(fileKind === "pdf" ? "Loading PDF pages..." : "Loading image preview...", "#7ec8f0");

    if(fileKind === "pdf") await loadTstPdfPdf(file);
    else await loadTstPdfImage(file);
  }catch(err){
    closeTstPdfModal();
    resetTstPdfOcrState(true);
    setTstPdfOcrStatus("GPT-4 Vision OCR failed", "#fca5a5");
    alert("Could not prepare GPT-4 Vision OCR file: " + (err && err.message ? err.message : err));
  }finally{
    if(fileInput) fileInput.value = "";
  }
}

function parseTstLikelyTempFromToken(token){
  var tk = String(token || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if(!tk) return NaN;
  var digitCount = (tk.match(/\d/g) || []).length;
  if(digitCount < 2) return NaN;
  tk = tk
    .replace(/[OQ]/g, "0")
    .replace(/D/g, "0")
    .replace(/[IL]/g, "1")
    .replace(/Z/g, "2")
    .replace(/S/g, "5")
    .replace(/G/g, "6");
  if(!/^\d{3,4}$/.test(tk)) return NaN;
  var n = Number(tk);
  return (isFinite(n) && n >= 100 && n <= 1800) ? n : NaN;
}

function getTdPeepFieldIds(){
  var ids = [];
  ["ab-bot","cd-bot","ab-top","cd-top"].forEach(function(rowKey){
    for(var ph=1; ph<=15; ph++) ids.push("td-ph-" + rowKey + "-" + ph);
  });
  return ids;
}

var TD_MOBILE_MATRIX_ROW_KEYS = ["ab-bot","cd-bot","ab-top","cd-top"];
var TD_MOBILE_MATRIX_ROW_LABELS = {
  "ab-bot":"AB Bot",
  "cd-bot":"CD Bot",
  "ab-top":"AB Top",
  "cd-top":"CD Top"
};
var tdMobileMatrixBuilt = false;
var tdMobileMatrixBaseBound = false;

function buildTdMobileMatrixIfNeeded(){
  var root = document.getElementById("td-ph-mobile-matrix");
  if(!root || tdMobileMatrixBuilt) return;

  var html = '';
  html += '<div class="td-ph-mobile-matrix-header">';
  html += '<div class="td-ph-mobile-matrix-cell td-ph-mobile-matrix-head">PH</div>';
  html += '<div class="td-ph-mobile-matrix-cell td-ph-mobile-matrix-head td-ph-mobile-matrix-head-ab">AB Bot</div>';
  html += '<div class="td-ph-mobile-matrix-cell td-ph-mobile-matrix-head td-ph-mobile-matrix-head-cd">CD Bot</div>';
  html += '<div class="td-ph-mobile-matrix-cell td-ph-mobile-matrix-head td-ph-mobile-matrix-head-ab">AB Top</div>';
  html += '<div class="td-ph-mobile-matrix-cell td-ph-mobile-matrix-head td-ph-mobile-matrix-head-cd">CD Top</div>';
  html += '</div>';

  for(var ph=1; ph<=15; ph++){
    html += '<div class="td-ph-mobile-matrix-row">';
    html += '<div class="td-ph-mobile-matrix-cell td-ph-mobile-matrix-cell-ph">' + ph + '</div>';
    for(var k=0; k<TD_MOBILE_MATRIX_ROW_KEYS.length; k++){
      var rowKey = TD_MOBILE_MATRIX_ROW_KEYS[k];
      var targetId = "td-ph-" + rowKey + "-" + ph;
      var aria = (TD_MOBILE_MATRIX_ROW_LABELS[rowKey] || rowKey) + " PH " + ph;
      html += '<input type="number" class="td-ph-input td-ph-mobile-input" step="2" placeholder="' + ph + '" data-target="' + targetId + '" aria-label="' + aria + '">';
    }
    html += '</div>';
  }

  root.innerHTML = html;

  var mirrors = root.querySelectorAll("input[data-target]");
  for(var i=0; i<mirrors.length; i++){
    (function(mirror){
      mirror.addEventListener("input", function(){
        var targetId = mirror.getAttribute("data-target");
        if(!targetId) return;
        var base = document.getElementById(targetId);
        if(!base) return;
        if(base.value !== mirror.value){
          base.value = mirror.value;
          try{ base.dispatchEvent(new Event("input", { bubbles:true })); }catch(e){}
        }
      });
      mirror.addEventListener("focus", function(){
        var targetId = mirror.getAttribute("data-target");
        if(!targetId) return;
        var base = document.getElementById(targetId);
        if(base) noteTdPeepFocusByElement(base);
      });
    })(mirrors[i]);
  }

  tdMobileMatrixBuilt = true;
  bindTdMobileMatrixBaseInputs();
  syncTdMobileMatrixFromBase();
}

function bindTdMobileMatrixBaseInputs(){
  if(tdMobileMatrixBaseBound) return;
  var ids = getTdPeepFieldIds();
  for(var i=0; i<ids.length; i++){
    var base = document.getElementById(ids[i]);
    if(!base) continue;
    base.addEventListener("input", syncTdMobileMatrixFromBase);
    base.addEventListener("change", syncTdMobileMatrixFromBase);
  }
  tdMobileMatrixBaseBound = true;
}

function syncTdMobileMatrixFromBase(){
  if(!tdMobileMatrixBuilt) return;
  var root = document.getElementById("td-ph-mobile-matrix");
  if(!root) return;
  var mirrors = root.querySelectorAll("input[data-target]");
  for(var i=0; i<mirrors.length; i++){
    var mirror = mirrors[i];
    var targetId = mirror.getAttribute("data-target");
    if(!targetId) continue;
    var base = document.getElementById(targetId);
    if(!base) continue;
    var v = String(base.value || "");
    if(mirror.value !== v) mirror.value = v;
  }
}

function sanitizeTstValue(raw){
  if(raw === null || raw === undefined) return "";
  var token = String(raw).trim();
  if(!token) return "";
  var temp = parseTstLikelyTempFromToken(token);
  if(isFinite(temp)) return String(temp);
  var n = Number(token);
  if(isFinite(n) && n >= 100 && n <= 1800) return String(Math.round(n));
  return "";
}

function fillTdPeepFieldsFromList(values, onlyNonEmpty){
  var ids = getTdPeepFieldIds();
  var n = Math.min(ids.length, Array.isArray(values) ? values.length : 0);
  var written = 0;
  for(var i=0; i<n; i++){
    var el = document.getElementById(ids[i]);
    if(!el) continue;
    var val = sanitizeTstValue(values[i]);
    if(onlyNonEmpty && val === "") continue;
    el.value = val;
    if(val !== "") written++;
  }
  syncTdMobileMatrixFromBase();
  return written;
}

/* Initialize datetime field with current time */
(function initTempDataTab(){
  document.addEventListener("DOMContentLoaded", function(){
    var dtInput = document.getElementById("td-datetime");
    if(dtInput){
      var now = new Date();
      now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
      dtInput.value = now.toISOString().slice(0,16);
    }
    /* Load saved entries from localStorage if any */
    try{
      var saved = localStorage.getItem("tempDataEntries");
      if(saved) tempDataEntries = JSON.parse(saved);
      ensureTempEntriesHaveSnapshots();
      if(!isMobileLandingViewport()) renderTempDataTable();
    } catch(e){}
    if(isMobileLandingViewport()){
      return;
    }
    buildTdMobileMatrixIfNeeded();
    syncTdMobileMatrixFromBase();
    applyMobileHorizontalScrollFixes();
    bindTdPlantLiveInputs();
    resetTstClaudeOcrState(false);
    setTstClaudeOcrStatus("Vision OCR idle", "#94a3b8");
    setTstPdfOcrStatus("GPT-4 Vision OCR idle", "#94a3b8");
    setTstVoiceFillButtonState(false);
    if(getTstVoiceRecognitionCtor()){
      setTstVoiceFillStatus("Voice idle", "#94a3b8");
    }else{
      setTstVoiceFillStatus("Voice not supported in this browser", "#fca5a5");
    }
    document.addEventListener("focusin", function(ev){
      noteTdPeepFocusByElement(ev && ev.target ? ev.target : null);
    });
    setTstRampFillStatus("Ramp preset idle", "#94a3b8");
    renderTstOcrQuotaHint();
    renderTstOcrButtonStates();
    updateTstFillRunButtonState();
    window.addEventListener("storage", function(ev){
      if(ev && (ev.key === TD_TST_OCR_QUOTA_STORAGE_KEY || ev.key === TD_OPERATOR_OCR_USAGE_STORAGE_KEY)){
        renderTstOcrQuotaHint();
        renderTstOcrButtonStates();
        updateTstClaudeExtractButtonState();
      }
    });
    if(isTdPlantRefreshTabActive()) startTdPlantDataRefresh();
  });
})();

function editTempEntry(idx){
  var ent = tempDataEntries[idx];
  if(!ent) return;

  document.getElementById("td-datetime").value = ent.dt || "";
  document.getElementById("td-shift").value = ent.shift || "";
  writeTdProcessFieldInputs(ent);

  ["ab-bot","cd-bot","ab-top","cd-top"].forEach(function(rowKey){
    var vals = (ent.peepHoles && ent.peepHoles[rowKey]) ? ent.peepHoles[rowKey] : [];
    for(var ph=1; ph<=15; ph++){
      var inp = document.getElementById("td-ph-" + rowKey + "-" + ph);
      if(inp) inp.value = (vals[ph-1] != null ? vals[ph-1] : "");
    }
  });
  syncTdMobileMatrixFromBase();

  setTempEditMode(idx);
  showToast("✏️ Entry loaded for editing. Update values and click Update Entry.");
  try{ document.getElementById("tab-tempdata").scrollIntoView({behavior:"smooth", block:"start"}); }catch(e){}
}

async function saveTempData(){
  var dt    = document.getElementById("td-datetime").value;
  var shift = document.getElementById("td-shift").value;

  if(!dt){ alert("Please select a date and time."); return; }
  if(!shift){ alert("Please select a shift (Morning / Evening / Night)."); return; }

  var wasEdit = tdEditingIndex >= 0;
  var prevEditEntry = wasEdit ? tempDataEntries[tdEditingIndex] : null;
  var burnerSnapshot = (prevEditEntry && typeof getEntryBurnerSnapshot === "function" && getEntryBurnerSnapshot(prevEditEntry))
    ? getEntryBurnerSnapshot(prevEditEntry)
    : captureCurrentBurnerSnapshot();
  var openingSnapshot = (prevEditEntry && typeof getEntryBurnerOpeningSnapshot === "function" && getEntryBurnerOpeningSnapshot(prevEditEntry, burnerSnapshot))
    ? getEntryBurnerOpeningSnapshot(prevEditEntry, burnerSnapshot)
    : captureCurrentBurnerOpeningSnapshot(burnerSnapshot);
  var entry = Object.assign({
    dt: dt,
    shift: shift,
    burnerSnapshot: burnerSnapshot,
    openingSnapshot: openingSnapshot,
    burnersRecorded: wasEdit ? !!(prevEditEntry && prevEditEntry.burnersRecorded === true) : true,
    peepHoles: {}
  }, readTdProcessFieldInputs());

  ["ab-bot","cd-bot","ab-top","cd-top"].forEach(function(rowKey){
    entry.peepHoles[rowKey] = [];
    for(var ph=1;ph<=15;ph++){
      var inp = document.getElementById("td-ph-"+rowKey+"-"+ph);
      entry.peepHoles[rowKey].push(sanitizeTstValue(inp ? inp.value : ""));
    }
  });
  sanitizeTempEntryRecord(entry);
  var H=window.HGU, prior=tempDataEntries.filter(function(e){return H.time(e.dt)<H.time(dt);})
    .sort(function(a,b){return H.time(b.dt)-H.time(a.dt);})[0];
  var here=H.profile(cuboidAiBuildProfileFromEntry(entry)), before=prior && H.profile(cuboidAiBuildProfileFromEntry(prior));
  var changes=before && H.changes(before.map,here.map,{N:1,O:1,B:2,C:0});
  var oldAudit=(prevEditEntry && prevEditEntry.advisorAudit) || {};
  var stamp=new Date().toISOString(), author=typeof getLoggedInEmpId==="function"?getLoggedInEmpId():"";
  entry.advisorAudit={enteredAt:wasEdit ? oldAudit.enteredAt || null : stamp,enteredBy:wasEdit ? oldAudit.enteredBy || null : author,
    modifiedAt:stamp,modifiedBy:author,changes:changes ? changes.length : null,previous:prior ? prior.dt : null};
  var basis={};
  try{basis=JSON.parse(localStorage.getItem("tubeLifeInputsV1") || "{}") || {};}catch(ignoreBasis){}
  entry.advisorAudit.pyroCorrection=H.read(basis.pyroCorr);
  entry.advisorAudit.raw=here.t;
  entry.advisorAudit.corrected=here.t.map(function(t){return H.number(t) && H.number(entry.advisorAudit.pyroCorrection)?t+entry.advisorAudit.pyroCorrection:null;});
  var check=here.t.filter(function(t){return t>=950;}).length;
  var review=changes ? changes.slice(0,10).map(function(m){return m.w+" R"+m.r+" B"+m.b+" "+m.s0+" "+m.o0+" → "+m.s+" "+m.open;}).join("\n") : "";
  if((changes && changes.length || check) && !window.confirm((check?check+" readings at or above 950 °C. Repeat check required. Raw values are retained.\n":"")+
      (changes?changes.length+" changed burner positions since "+prior.dt+"\n"+review+(changes.length>10?"\n…":""):"")+"\nSave this survey?")) return;

  if(wasEdit){
    tempDataEntries[tdEditingIndex] = entry;
  }else{
    tempDataEntries.unshift(entry);
  }

  try{ localStorage.setItem("tempDataEntries", JSON.stringify(tempDataEntries)); } catch(e){}
  if(typeof invalidateCuboidRefreshCaches === "function") invalidateCuboidRefreshCaches();
  if(typeof isHeatMapTabEnabled === "function" && isHeatMapTabEnabled() && typeof requestHeatMapRender === "function") requestHeatMapRender(0);
  if(typeof scheduleCuboidPanelRefresh === "function") scheduleCuboidPanelRefresh(70, false);
  if(typeof scheduleCuboidFrameDataPush === "function") scheduleCuboidFrameDataPush(14, false);
  renderTempDataTable();
  clearTempData();
  showSaveActionToast(wasEdit ? "✅ Temperature entry updated." : "✅ Temperature entry saved successfully!");
  notifyAndBroadcast("tst_data_saved", wasEdit ? "TST Data Updated" : "TST Data Saved", wasEdit ? "A TST entry was updated successfully." : "A new TST entry was saved successfully.", "tst_data_saved", 5000);

  try{
    await exportToExcel();
  }catch(syncErr){
    console.warn("Auto save-to-file after TST save failed:", syncErr);
    showSaveActionToast("⚠ Entry saved, but burner data file sync failed.");
  }
}

var selectedTempEntries = new Set();
var visibleTempEntries = [];

function deleteTempEntry(idx){
  var entry = tempDataEntries[idx];
  if(entry) deleteTempEntries([entry]);
}

function deleteSelectedTempEntries(){
  deleteTempEntries(Array.from(selectedTempEntries));
}

function deleteTempEntries(entries){
  var requested = new Set(entries);
  var deleting = new Set(tempDataEntries.filter(function(entry){ return requested.has(entry); }));
  if(!deleting.size) return;
  var message = deleting.size === 1 ? "Delete this TST entry?" : "Delete " + deleting.size + " selected TST entries?";
  if(!confirm(message)) return;

  var editingEntry = tempDataEntries[tdEditingIndex];
  tempDataEntries = tempDataEntries.filter(function(entry){ return !deleting.has(entry); });
  deleting.forEach(function(entry){ selectedTempEntries.delete(entry); });
  if(editingEntry){
    var nextIndex = tempDataEntries.indexOf(editingEntry);
    if(nextIndex < 0){
      clearTempData();
    }else if(nextIndex !== tdEditingIndex){
      tdEditingIndex = nextIndex;
      updateTempSaveButtonLabel();
    }
  }
  try{ localStorage.setItem("tempDataEntries", JSON.stringify(tempDataEntries)); } catch(e){}
  if(typeof invalidateCuboidRefreshCaches === "function") invalidateCuboidRefreshCaches();
  if(typeof isHeatMapTabEnabled === "function" && isHeatMapTabEnabled() && typeof requestHeatMapRender === "function") requestHeatMapRender(0);
  if(typeof scheduleCuboidPanelRefresh === "function") scheduleCuboidPanelRefresh(70, false);
  if(typeof scheduleCuboidFrameDataPush === "function") scheduleCuboidFrameDataPush(14, false);
  renderTempDataTable();
  showToast(deleting.size === 1 ? "TST entry deleted" : deleting.size + " TST entries deleted");
  autoSaveToServerIfNeeded("tst-delete", true).catch(function(){
    showSaveActionToast("TST deletion saved locally. Server sync failed.");
  });
}

function clearTempData(){
  setTempEditMode(-1);
  tdVoiceFillCellIndex = 0;
  tdVoiceLastFocusedIndex = -1;
  tdVoiceLastFocusedAt = 0;
  clearTdProcessFieldInputs();
  ["ab-bot","cd-bot","ab-top","cd-top"].forEach(function(rowKey){
    for(var ph=1;ph<=15;ph++){
      var inp=document.getElementById("td-ph-"+rowKey+"-"+ph);
      if(inp) inp.value="";
    }
  });
  document.getElementById("td-shift").value="";
  var dtInput=document.getElementById("td-datetime");
  if(dtInput){
    var now=new Date(); now.setMinutes(now.getMinutes()-now.getTimezoneOffset());
    dtInput.value=now.toISOString().slice(0,16);
  }
  syncTdMobileMatrixFromBase();
  setTimeout(function(){
    restoreTdPlantImportedValues();
  }, 20);
}

function phMinMax(entry, rk){
  var rawVals = (entry.peepHoles && entry.peepHoles[rk]) ? entry.peepHoles[rk] : [];
  var nums = rawVals.filter(function(v){ return v !== "" && !isNaN(Number(v)); }).map(Number);
  if(!nums.length) return "—";
  var mn = Math.min.apply(null, nums);
  var mx = Math.max.apply(null, nums);
  return mn === mx ? mn + "°C" : mn + "°C / " + mx + "°C";
}

function formatTempEntryDateTime(rawDt){
  var s = String(rawDt || "").trim();
  if(!s) return {date:"—", time:""};

  var months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if(m){
    var y = Number(m[1]);
    var mo = Number(m[2]);
    var d = Number(m[3]);
    var hh = m[4] || "";
    var mm = m[5] || "";
    var moTxt = (mo >= 1 && mo <= 12) ? months[mo - 1] : m[2];
    return {
      date: String(d).padStart(2, "0") + " " + moTxt + " " + y,
      time: (hh && mm) ? (hh + ":" + mm) : ""
    };
  }

  var dt = new Date(s);
  if(isFinite(dt.getTime())){
    var day = String(dt.getDate()).padStart(2, "0");
    var monTxt = months[dt.getMonth()];
    var year = dt.getFullYear();
    var h = String(dt.getHours()).padStart(2, "0");
    var min = String(dt.getMinutes()).padStart(2, "0");
    return {date: day + " " + monTxt + " " + year, time: h + ":" + min};
  }

  return {date:s, time:""};
}

function getSavedEntryShiftChipClass(shift){
  var s = String(shift || "").trim().toLowerCase();
  if(s === "morning") return "td-shift-chip td-shift-morning";
  if(s === "evening") return "td-shift-chip td-shift-evening";
  if(s === "night") return "td-shift-chip td-shift-night";
  return "td-shift-chip td-shift-generic";
}

var SAVED_ENTRY_FILTER_STORAGE_KEY = "scadaSavedEntryRangeFilter";
var SAVED_ENTRY_FILTER_FIELDS = [
  {key:"hguLoad", label:"HGU Load (%)"},
  {key:"abCot", label:"AB COT (°C)"},
  {key:"cdCot", label:"CD COT (°C)"},
  {key:"flueGas", label:"Flue Gas (°C)"},
  {key:"excessO2", label:"O2 (%Vol)"},
  {key:"preRefMin", label:"Pre-ref Min (°C)"},
  {key:"methaneSlip", label:"Methane Slip (%Vol)"}
];

function normalizeSavedEntryShift(raw){
  var s = String(raw || "All").trim();
  if(s === "Morning" || s === "Evening" || s === "Night") return s;
  return "All";
}

function sanitizeSavedEntryFilterState(raw){
  var fallback = {shift:"All", date:"", field:"", min:"", max:""};
  if(!raw || typeof raw !== "object") return fallback;
  var field = String(raw.field || "").trim();
  var validField = "";
  for(var i=0;i<SAVED_ENTRY_FILTER_FIELDS.length;i++){
    if(SAVED_ENTRY_FILTER_FIELDS[i].key === field){
      validField = field;
      break;
    }
  }
  return {
    shift: normalizeSavedEntryShift(raw.shift || "All"),
    date: normalizeImportedCleaningDate(raw.date || ""),
    field: validField,
    min: String(raw.min == null ? "" : raw.min).trim(),
    max: String(raw.max == null ? "" : raw.max).trim()
  };
}

function loadSavedEntryFilterState(){
  try{
    var saved = localStorage.getItem(SAVED_ENTRY_FILTER_STORAGE_KEY);
    if(saved) return sanitizeSavedEntryFilterState(JSON.parse(saved));
  }catch(e){}
  return {shift:"All", date:"", field:"", min:"", max:""};
}

var savedEntryFilterState = loadSavedEntryFilterState();

function persistSavedEntryFilterState(){
  try{
    localStorage.setItem(SAVED_ENTRY_FILTER_STORAGE_KEY, JSON.stringify(savedEntryFilterState));
  }catch(e){}
}

function getSavedEntryFilterFieldMeta(fieldKey){
  for(var i=0;i<SAVED_ENTRY_FILTER_FIELDS.length;i++){
    if(SAVED_ENTRY_FILTER_FIELDS[i].key === fieldKey) return SAVED_ENTRY_FILTER_FIELDS[i];
  }
  return null;
}

function ensureSavedEntryFilterOptions(){
  var options = '<option value="">Select parameter</option>';
  for(var i=0;i<SAVED_ENTRY_FILTER_FIELDS.length;i++){
    var meta = SAVED_ENTRY_FILTER_FIELDS[i];
    options += '<option value="' + meta.key + '">' + meta.label + '</option>';
  }
  document.querySelectorAll("[data-saved-filter-field]").forEach(function(selectEl){
    if(selectEl.getAttribute("data-options-ready") === "1") return;
    selectEl.innerHTML = options;
    selectEl.setAttribute("data-options-ready", "1");
  });
}

function parseSavedEntryFilterNumber(raw){
  var s = String(raw == null ? "" : raw).trim();
  if(!s) return NaN;
  s = s.replace(/,/g, "");
  var match = s.match(/-?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : NaN;
}

function syncSavedEntryFilterUi(meta){
  ensureSavedEntryFilterOptions();
  var activeFieldMeta = getSavedEntryFilterFieldMeta(savedEntryFilterState.field);
  var hasBounds = savedEntryFilterState.min !== "" || savedEntryFilterState.max !== "";
  var statusText = "";
  if(meta && typeof meta.displayCount === "number" && typeof meta.totalCount === "number"){
    statusText = meta.totalCount ? (meta.displayCount + " / " + meta.totalCount + " shown") : "No entries";
  }else if(activeFieldMeta && hasBounds){
    statusText = activeFieldMeta.label;
  }else{
    statusText = tempDataEntries.length ? (tempDataEntries.length + " entries") : "No entries";
  }
  document.querySelectorAll("[data-saved-filter-bar]").forEach(function(bar){
    var shiftEl = bar.querySelector("[data-saved-filter-shift]");
    var dateEl = bar.querySelector("[data-saved-filter-date]");
    var fieldEl = bar.querySelector("[data-saved-filter-field]");
    var minEl = bar.querySelector("[data-saved-filter-min]");
    var maxEl = bar.querySelector("[data-saved-filter-max]");
    var statusEl = bar.querySelector("[data-saved-filter-status]");
    if(shiftEl) shiftEl.value = savedEntryFilterState.shift || "All";
    if(dateEl) dateEl.value = savedEntryFilterState.date || "";
    if(fieldEl) fieldEl.value = savedEntryFilterState.field || "";
    if(minEl){
      minEl.value = savedEntryFilterState.min || "";
      minEl.disabled = !savedEntryFilterState.field;
    }
    if(maxEl){
      maxEl.value = savedEntryFilterState.max || "";
      maxEl.disabled = !savedEntryFilterState.field;
    }
    if(statusEl) statusEl.textContent = statusText;
  });
}

function setSavedEntryFilterFromControls(sourceEl){
  var bar = sourceEl && sourceEl.closest ? sourceEl.closest("[data-saved-filter-bar]") : document.querySelector("[data-saved-filter-bar]");
  if(!bar) return;
  savedEntryFilterState = sanitizeSavedEntryFilterState({
    shift: (bar.querySelector("[data-saved-filter-shift]") || {}).value || "All",
    date: (bar.querySelector("[data-saved-filter-date]") || {}).value || "",
    field: (bar.querySelector("[data-saved-filter-field]") || {}).value || "",
    min: (bar.querySelector("[data-saved-filter-min]") || {}).value || "",
    max: (bar.querySelector("[data-saved-filter-max]") || {}).value || ""
  });
  persistSavedEntryFilterState();
  renderTempDataTable();
}

function clearSavedEntryFilter(){
  savedEntryFilterState = {shift:"All", date:"", field:"", min:"", max:""};
  persistSavedEntryFilterState();
  renderTempDataTable();
}

function getFilteredTempDataEntries(){
  var rows = tempDataEntries.map(function(ent, idx){
    return {ent: ent, originalIndex: idx};
  });
  var state = sanitizeSavedEntryFilterState(savedEntryFilterState);
  if(state.shift !== "All"){
    rows = rows.filter(function(row){
      return String((row && row.ent && row.ent.shift) || "") === state.shift;
    });
  }
  if(state.date){
    rows = rows.filter(function(row){
      return getTempEntryDateIso(row && row.ent ? row.ent.dt : "") === state.date;
    });
  }
  if(!state.field) return rows;
  var min = parseSavedEntryFilterNumber(state.min);
  var max = parseSavedEntryFilterNumber(state.max);
  var hasMin = isFinite(min);
  var hasMax = isFinite(max);
  if(!hasMin && !hasMax) return rows;
  if(hasMin && hasMax && min > max){
    var swap = min;
    min = max;
    max = swap;
  }
  return rows.filter(function(row){
    var value = getTempEntryFieldFilterValue(row && row.ent, state.field);
    if(!isFinite(value)) return false;
    if(hasMin && value < min) return false;
    if(hasMax && value > max) return false;
    return true;
  });
}

var SAVED_TEMP_TREND_STORAGE_KEY = "scadaSavedTempTrendStateV2";
var SAVED_TEMP_TREND_SHIFT_ORDER = ["Morning", "Evening", "Night"];
var SAVED_TEMP_TREND_SECTION_META = {
  "ab-bot": { label:"AB Bottom", color:"#f97316" },
  "cd-bot": { label:"CD Bottom", color:"#06b6d4" },
  "ab-top": { label:"AB Top", color:"#fb923c" },
  "cd-top": { label:"CD Top", color:"#38bdf8" }
};
var savedTempTrendChart = null;

function normalizeSavedTempTrendShift(raw){
  var s = String(raw || "All").trim();
  if(s === "Morning" || s === "Evening" || s === "Night") return s;
  return "All";
}

function normalizeSavedTempTrendSection(raw){
  var s = String(raw || "ab-top").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SAVED_TEMP_TREND_SECTION_META, s) ? s : "ab-top";
}

function normalizeSavedTempTrendDays(raw){
  var n = parseInt(raw, 10);
  if(n === 7 || n === 14 || n === 30 || n === 90) return n;
  return 30;
}

function normalizeSavedTempTrendHole(raw){
  var value = String(raw == null ? "" : raw).trim().toLowerCase();
  if(value === "summary" || value === "compare" || value === "all") return value;
  var num = parseInt(raw, 10);
  if(Number.isFinite(num) && num >= 1 && num <= 15) return num;
  return "summary";
}

function sanitizeSavedTempTrendState(raw){
  if(!raw || typeof raw !== "object"){
    return { shift:"All", section:"ab-top", hole:"summary", days:30, endDate:"" };
  }
  return {
    shift: normalizeSavedTempTrendShift(raw.shift),
    section: normalizeSavedTempTrendSection(raw.section),
    hole: normalizeSavedTempTrendHole(raw.hole),
    days: normalizeSavedTempTrendDays(raw.days),
    endDate: normalizeImportedCleaningDate(raw.endDate || "")
  };
}

function loadSavedTempTrendState(){
  try{
    var saved = localStorage.getItem(SAVED_TEMP_TREND_STORAGE_KEY);
    if(saved){
      var state = sanitizeSavedTempTrendState(JSON.parse(saved));
      state.endDate = "";
      return state;
    }
  }catch(e){}
  return { shift:"All", section:"ab-top", hole:"summary", days:30, endDate:"" };
}

var savedTempTrendState = loadSavedTempTrendState();

function persistSavedTempTrendState(){
  try{
    localStorage.setItem(SAVED_TEMP_TREND_STORAGE_KEY, JSON.stringify(savedTempTrendState));
  }catch(e){}
}

function getSavedTempTrendPanels(){
  return Array.prototype.slice.call(document.querySelectorAll("[data-tst-trend-panel]"));
}

function getSavedTempTrendPanelEl(panel, role){
  return panel && panel.querySelector ? panel.querySelector('[data-tst-trend-role="' + role + '"]') : null;
}

function ensureSavedTempTrendHoleOptions(){
  getSavedTempTrendPanels().forEach(function(panel){
    var select = getSavedTempTrendPanelEl(panel, "hole");
    if(!select || select.getAttribute("data-options-ready") === "v2") return;
    var options = ''
      + '<option value="summary">Peak / Avg / Min + Load</option>'
      + '<option value="compare">Compare AB vs CD</option>'
      + '<option value="all">All 15 Peep Holes</option>';
    for(var i=1; i<=15; i++){
      options += '<option value="' + i + '">PH ' + i + ' vs Avg</option>';
    }
    select.innerHTML = options;
    select.setAttribute("data-options-ready", "v2");
  });
}

function getSavedTempTrendEntries(){
  var list = Array.isArray(tempDataEntries) ? tempDataEntries.slice() : [];
  if(!list.length) list = getAllTempEntries().slice();
  sanitizeTempEntriesCollection(list);
  return list;
}

function getSavedTempTrendEntryTimestamp(entry){
  var raw = String(entry && (entry.dt || entry.date || entry.createdAt || entry.created_at) || "").trim();
  if(!raw) return 0;
  var stamp = Date.parse(raw);
  if(Number.isFinite(stamp)) return stamp;
  var iso = getTempEntryDateIso(raw);
  stamp = iso ? Date.parse(iso + "T00:00:00") : NaN;
  return Number.isFinite(stamp) ? stamp : 0;
}

function getSavedTempTrendDateBounds(entries){
  var earliest = "";
  var latest = "";
  (Array.isArray(entries) ? entries : []).forEach(function(entry){
    var iso = getTempEntryDateIso(entry && entry.dt);
    if(!iso) return;
    if(!earliest || iso < earliest) earliest = iso;
    if(!latest || iso > latest) latest = iso;
  });
  return { earliest: earliest, latest: latest };
}

function formatSavedTempTrendLocalDateIso(dateObj){
  if(!(dateObj instanceof Date) || !isFinite(dateObj.getTime())) return "";
  var year = dateObj.getFullYear();
  var month = String(dateObj.getMonth() + 1).padStart(2, "0");
  var day = String(dateObj.getDate()).padStart(2, "0");
  return year + "-" + month + "-" + day;
}

function getSavedTempTrendTodayIso(){
  return formatSavedTempTrendLocalDateIso(new Date());
}

function buildSavedTempTrendDateWindow(endDateIso, days){
  var match = String(endDateIso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  var endDate = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(String(endDateIso || "") + "T00:00:00");
  if(!isFinite(endDate.getTime())) return [];
  var list = [];
  for(var i = (days - 1); i >= 0; i--){
    var dt = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate() - i);
    list.push(formatSavedTempTrendLocalDateIso(dt));
  }
  return list;
}

function formatSavedTempTrendShortDate(iso){
  var parts = formatTempEntryDateTime(iso);
  var label = String(parts && parts.date || iso || "").trim();
  return label ? label.replace(/\s+\d{4}$/, "") : "—";
}

function formatSavedTempTrendFullDate(iso){
  var parts = formatTempEntryDateTime(iso);
  return String(parts && parts.date || iso || "").trim() || "—";
}

function getSavedTempTrendShiftShort(shift){
  if(shift === "Morning") return "Mor";
  if(shift === "Evening") return "Eve";
  if(shift === "Night") return "Ngt";
  return shift || "—";
}

function getSavedTempTrendSectionLabel(section){
  return SAVED_TEMP_TREND_SECTION_META[section] ? SAVED_TEMP_TREND_SECTION_META[section].label : "AB Top";
}

function getSavedTempTrendPeepValue(entry, section, holeIndex){
  var vals = entry && entry.peepHoles && Array.isArray(entry.peepHoles[section]) ? entry.peepHoles[section] : [];
  var value = vals[holeIndex];
  var num = parseSavedEntryFilterNumber(value);
  return Number.isFinite(num) ? num : null;
}

function formatSavedTempTrendValue(value){
  return Number.isFinite(value) ? (Math.round(value) + "°C") : "—";
}

function savedTempTrendIsFiniteNumber(value){
  return typeof value === "number" && isFinite(value);
}

function computeSavedTempTrendStats(values){
  var nums = (Array.isArray(values) ? values : []).filter(function(value){
    return savedTempTrendIsFiniteNumber(value);
  });
  if(!nums.length){
    return { min:null, max:null, avg:null };
  }
  var total = nums.reduce(function(sum, value){ return sum + value; }, 0);
  return {
    min: Math.min.apply(null, nums),
    max: Math.max.apply(null, nums),
    avg: total / nums.length
  };
}

function getSavedTempTrendTheme(){
  var light = !!(document.body && document.body.classList.contains("light-theme"));
  return light
    ? {
        axis:"#475569",
        grid:"rgba(148,163,184,0.22)",
        text:"#0f172a",
        dim:"#64748b",
        panel:"#ffffff",
        border:"rgba(148,163,184,0.24)"
      }
    : {
        axis:"#94a3b8",
        grid:"rgba(125,155,201,0.18)",
        text:"#f8fafc",
        dim:"#cbd5e1",
        panel:"rgba(15,23,42,0.96)",
        border:"rgba(126,200,240,0.18)"
      };
}

function getSavedTempTrendShiftColor(shift){
  if(shift === "Morning") return "#34d399";
  if(shift === "Evening") return "#fb923c";
  if(shift === "Night") return "#818cf8";
  return "#7ec8f0";
}

function getSavedTempTrendHoleColor(holeNumber){
  var palette = [
    "#60a5fa", "#f97316", "#34d399", "#f43f5e", "#facc15",
    "#a78bfa", "#22d3ee", "#fb7185", "#84cc16", "#38bdf8",
    "#fb923c", "#4ade80", "#c084fc", "#f87171", "#2dd4bf"
  ];
  var index = Math.max(0, Math.min(palette.length - 1, Number(holeNumber || 1) - 1));
  return palette[index];
}

function getSavedTempTrendCellTone(value, minValue, maxValue){
  if(!savedTempTrendIsFiniteNumber(value)){
    return { bg:"rgba(15,23,42,0.56)", text:"#64748b" };
  }
  var ratio = maxValue === minValue ? 0.5 : Math.max(0, Math.min(1, (value - minValue) / Math.max(1, maxValue - minValue)));
  var hue = 214 - (ratio * 214);
  var sat = 84;
  var lightness = 62 - (ratio * 14);
  return {
    bg:"hsl(" + hue + "," + sat + "%," + lightness + "%)",
    text: ratio > 0.56 ? "#ffffff" : "#0f172a"
  };
}

function destroySavedTempTrendChart(){
  getSavedTempTrendPanels().forEach(function(panel){
    var canvas = getSavedTempTrendPanelEl(panel, "chart-canvas");
    if(canvas && canvas.__savedTempTrendChart){
      try{ canvas.__savedTempTrendChart.destroy(); }catch(e){}
      canvas.__savedTempTrendChart = null;
    }
  });
}

function getSavedTempTrendSectionStats(entry, section){
  var vals = [];
  var maxVal = null, maxPh = null, minVal = null, sum = 0;
  for(var i = 0; i < 15; i++){
    var v = getSavedTempTrendPeepValue(entry, section, i);
    if(!savedTempTrendIsFiniteNumber(v) || v < 600 || v > 1100) continue;
    vals.push(v);
    sum += v;
    if(maxVal === null || v > maxVal){ maxVal = v; maxPh = i + 1; }
    if(minVal === null || v < minVal){ minVal = v; }
  }
  return vals.length ? { max: maxVal, maxPh: maxPh, min: minVal, avg: sum / vals.length, spread: maxVal - minVal } : null;
}

function getSavedTempTrendLoad(entry){
  if(!entry) return null;
  var n = parseSavedEntryFilterNumber(entry.hguLoad);
  return (savedTempTrendIsFiniteNumber(n) && n > 10 && n < 130) ? n : null;
}

function buildSavedTempTrendModel(){
  var entries = getSavedTempTrendEntries();
  var state = sanitizeSavedTempTrendState(savedTempTrendState);
  state.shift = "All";
  var bounds = getSavedTempTrendDateBounds(entries);
  var todayIso = getSavedTempTrendTodayIso();
  /* Default window ends on the latest saved survey so zero blank future days waste slots */
  var endDateResolved = state.endDate || bounds.latest || todayIso;
  var windowDays = normalizeSavedTempTrendDays(state.days);
  var dates = endDateResolved ? buildSavedTempTrendDateWindow(endDateResolved, windowDays) : [];
  var dateLookup = {};
  dates.forEach(function(dateIso){ dateLookup[dateIso] = true; });
  var shifts = SAVED_TEMP_TREND_SHIFT_ORDER.slice();
  var bucketMap = {};

  entries.forEach(function(entry){
    var dateIso = getTempEntryDateIso(entry && entry.dt);
    if(!dateIso || !dateLookup[dateIso]) return;
    var shift = normalizeSavedTempTrendShift(entry && entry.shift);
    if(shifts.indexOf(shift) === -1) return;
    var key = dateIso + "|" + shift;
    var stamp = getSavedTempTrendEntryTimestamp(entry);
    var prev = bucketMap[key];
    if(!prev || stamp >= prev.stamp){
      bucketMap[key] = {
        entry: entry,
        stamp: stamp,
        dateIso: dateIso,
        shift: shift
      };
    }
  });

  var columns = [];
  dates.forEach(function(dateIso){
    shifts.forEach(function(shift){
      var b = bucketMap[dateIso + "|" + shift] || null;
      if(windowDays >= 30 && !b) return; /* On 30d/90d plot actual shifts without empty spacing gaps */
      columns.push({ dateIso: dateIso, shift: shift, bucket: b });
    });
  });

  var chartLabels = [];
  var chartTooltipLabels = [];
  columns.forEach(function(column){
    chartLabels.push(formatSavedTempTrendShortDate(column.dateIso) + " " + getSavedTempTrendShiftShort(column.shift)[0]);
    chartTooltipLabels.push(formatSavedTempTrendFullDate(column.dateIso) + " · " + column.shift);
  });

  var mode = state.hole; /* "summary" | "compare" | "all" | 1..15 */
  var isAllHoles = mode === "all";
  var sec = state.section;
  var pairedSec = sec === "ab-top" ? "cd-top" : sec === "cd-top" ? "ab-top" : sec === "ab-bot" ? "cd-bot" : "ab-bot";
  var datasets = [];
  var selectedValues = [];
  var peakInfoList = [];
  var latestAvg = null, prevAvg = null, latestSpread = null, latestMax = null, latestMaxPh = null, latestLoad = null;
  var _tstLim = (typeof window.tstLimit === "function" ? window.tstLimit() : 970);
  var windowPeak = null, windowPeakLabel = "—", nOver970 = 0, nWatch950 = 0;

  var secPeakSeries = [], secAvgSeries = [], secMinSeries = [], loadSeries = [];
  var pairPeakSeries = [], pairAvgSeries = [];

  columns.forEach(function(column, idx){
    var ent = column.bucket ? column.bucket.entry : null;
    var st = ent ? getSavedTempTrendSectionStats(ent, sec) : null;
    var stP = ent ? getSavedTempTrendSectionStats(ent, pairedSec) : null;
    var ld = ent ? getSavedTempTrendLoad(ent) : null;
    secPeakSeries.push(st ? st.max : null);
    secAvgSeries.push(st ? Number(st.avg.toFixed(1)) : null);
    secMinSeries.push(st ? st.min : null);
    loadSeries.push(ld !== null ? Number(ld.toFixed(1)) : null);
    pairPeakSeries.push(stP ? stP.max : null);
    pairAvgSeries.push(stP ? Number(stP.avg.toFixed(1)) : null);
    peakInfoList.push(st ? { ph: st.maxPh, spread: st.spread, load: ld } : { ph: null, spread: null, load: ld });
    if(st){
      selectedValues.push(st.avg, st.max, st.min);
      if(windowPeak === null || st.max > windowPeak){
        windowPeak = st.max;
        windowPeakLabel = "PH " + st.maxPh + " · " + formatSavedTempTrendShortDate(column.dateIso) + " " + getSavedTempTrendShiftShort(column.shift);
      }
      if(st.max > _tstLim) nOver970++;
      else if(st.max >= 950) nWatch950++;
      if(latestAvg !== null) prevAvg = latestAvg;
      latestAvg = st.avg; latestSpread = st.spread; latestMax = st.max; latestMaxPh = st.maxPh; latestLoad = ld;
    }
  });

  if(mode === "summary"){
    datasets.push({ label:"Peak (Hottest PH)", data:secPeakSeries, borderColor:"#f43f5e", backgroundColor:"rgba(244,63,94,0.10)", borderWidth:2.4, pointRadius:windowDays <= 14 ? 3 : 1.5, fill:"+1", yAxisID:"y" });
    datasets.push({ label:"Section Avg", data:secAvgSeries, borderColor:"#38bdf8", backgroundColor:"rgba(56,189,248,0.12)", borderWidth:2.5, pointRadius:windowDays <= 14 ? 3 : 1.5, fill:"+1", yAxisID:"y" });
    datasets.push({ label:"Min (Coolest PH)", data:secMinSeries, borderColor:"#14b8a6", backgroundColor:"transparent", borderWidth:1.6, borderDash:[4,3], pointRadius:0, fill:false, yAxisID:"y" });
    datasets.push({ label:"HGU Load (%)", data:loadSeries, borderColor:"#a855f7", backgroundColor:"transparent", borderWidth:1.8, borderDash:[6,3], pointRadius:0, fill:false, yAxisID:"yLoad" });
  }else if(mode === "compare"){
    var chA = getSavedTempTrendSectionLabel(sec), chB = getSavedTempTrendSectionLabel(pairedSec);
    datasets.push({ label:chA + " Peak", data:secPeakSeries, borderColor:"#f43f5e", backgroundColor:"transparent", borderWidth:2.4, pointRadius:windowDays <= 14 ? 3 : 1.5, fill:false, yAxisID:"y" });
    datasets.push({ label:chA + " Avg", data:secAvgSeries, borderColor:"#fb923c", backgroundColor:"transparent", borderWidth:2.0, borderDash:[4,3], pointRadius:0, fill:false, yAxisID:"y" });
    datasets.push({ label:chB + " Peak", data:pairPeakSeries, borderColor:"#3b82f6", backgroundColor:"transparent", borderWidth:2.4, pointRadius:windowDays <= 14 ? 3 : 1.5, fill:false, yAxisID:"y" });
    datasets.push({ label:chB + " Avg", data:pairAvgSeries, borderColor:"#22d3ee", backgroundColor:"transparent", borderWidth:2.0, borderDash:[4,3], pointRadius:0, fill:false, yAxisID:"y" });
  }else if(isAllHoles){
    selectedValues = [];
    for(var holeNumber = 1; holeNumber <= 15; holeNumber++){
      var holeData = columns.map(function(column){
        var v = column.bucket ? getSavedTempTrendPeepValue(column.bucket.entry, sec, holeNumber - 1) : null;
        return (savedTempTrendIsFiniteNumber(v) && v >= 600 && v <= 1100) ? v : null;
      });
      holeData.forEach(function(value){ if(savedTempTrendIsFiniteNumber(value)) selectedValues.push(value); });
      datasets.push({
        label: "PH " + holeNumber,
        data: holeData,
        borderColor: getSavedTempTrendHoleColor(holeNumber),
        backgroundColor: "transparent",
        borderWidth: 1.7,
        pointRadius: windowDays <= 7 ? 2 : 0,
        fill: false,
        yAxisID: "y"
      });
    }
  }else{
    selectedValues = [];
    var selectedHoleIndex = Number(mode) - 1;
    var singleSeries = columns.map(function(column){
      var v = column.bucket ? getSavedTempTrendPeepValue(column.bucket.entry, sec, selectedHoleIndex) : null;
      return (savedTempTrendIsFiniteNumber(v) && v >= 600 && v <= 1100) ? v : null;
    });
    singleSeries.forEach(function(v){ if(savedTempTrendIsFiniteNumber(v)) selectedValues.push(v); });
    datasets.push({ label:"PH " + mode, data:singleSeries, borderColor:"#f59e0b", backgroundColor:"rgba(245,158,11,0.14)", borderWidth:2.8, pointRadius:windowDays <= 14 ? 3.5 : 1.8, fill:false, yAxisID:"y" });
    datasets.push({ label:getSavedTempTrendSectionLabel(sec) + " Avg", data:secAvgSeries, borderColor:"#38bdf8", backgroundColor:"transparent", borderWidth:1.8, borderDash:[4,3], pointRadius:0, fill:false, yAxisID:"y" });
    datasets.push({ label:"HGU Load (%)", data:loadSeries, borderColor:"#a855f7", backgroundColor:"transparent", borderWidth:1.5, borderDash:[6,3], pointRadius:0, fill:false, yAxisID:"yLoad" });
  }

  /* Add dynamic Hard Limit (default 970°C) & 950°C Watch horizontal reference lines */
  var ref970 = columns.map(function(){ return _tstLim; });
  var ref950 = columns.map(function(){ return 950; });
  datasets.push({ label:_tstLim + "°C Limit", data:ref970, borderColor:"rgba(239,68,68,0.85)", backgroundColor:"transparent", borderWidth:1.4, borderDash:[6,4], pointRadius:0, fill:false, yAxisID:"y" });
  datasets.push({ label:"950°C Watch", data:ref950, borderColor:"rgba(245,158,11,0.70)", backgroundColor:"transparent", borderWidth:1.2, borderDash:[3,4], pointRadius:0, fill:false, yAxisID:"y" });

  /* Build Axial Profile (PH 1..15): exclusively from the single newest survey having any valid reading; missing holes stay null */
  var axialLatest = new Array(15).fill(null);
  var axialSums = new Array(15).fill(0), axialCounts = new Array(15).fill(0);
  var latestAxialLabel = "—", latestMeasuredCount = 0;
  columns.forEach(function(col){
    if(!col.bucket) return;
    var rowVals = new Array(15).fill(null), rowOkCount = 0;
    for(var phi = 0; phi < 15; phi++){
      var pv = getSavedTempTrendPeepValue(col.bucket.entry, sec, phi);
      if(savedTempTrendIsFiniteNumber(pv) && pv >= 600 && pv <= 1100){
        axialSums[phi] += pv; axialCounts[phi]++;
        rowVals[phi] = pv;
        rowOkCount++;
      }
    }
    if(rowOkCount > 0){
      axialLatest = rowVals;
      latestMeasuredCount = rowOkCount;
      latestAxialLabel = formatSavedTempTrendShortDate(col.dateIso) + " · " + col.shift;
    }
  });
  var axialAvg = axialSums.map(function(s, i){ return axialCounts[i] ? Number((s / axialCounts[i]).toFixed(1)) : null; });

  var emptyMessage = "";
  if(!entries.length) emptyMessage = "No saved TST entries are available yet.";
  else if(!selectedValues.length) emptyMessage = "No saved " + getSavedTempTrendSectionLabel(sec) + " readings in this " + windowDays + "-day window.";

  return {
    state: state,
    windowDays: windowDays,
    earliestDate: bounds.earliest,
    latestDate: bounds.latest,
    todayIso: todayIso,
    endDateResolved: endDateResolved,
    columns: columns,
    chartLabels: chartLabels,
    chartTooltipLabels: chartTooltipLabels,
    peakInfoList: peakInfoList,
    datasets: datasets,
    hasLoadAxis: (mode === "summary" || (!isAllHoles && mode !== "compare")),
    isAllHoles: isAllHoles,
    mode: mode,
    kpis: {
      windowPeak: windowPeak,
      windowPeakLabel: windowPeakLabel,
      latestMax: latestMax,
      latestMaxPh: latestMaxPh,
      latestAvg: latestAvg,
      deltaAvg: (latestAvg !== null && prevAvg !== null) ? (latestAvg - prevAvg) : null,
      latestSpread: latestSpread,
      latestLoad: latestLoad,
      nOver970: nOver970,
      nWatch950: nWatch950,
      surveyCount: columns.filter(function(c){ return !!c.bucket; }).length
    },
    axial: { latest: axialLatest, avg: axialAvg, latestLabel: latestAxialLabel, measuredCount: latestMeasuredCount, limit: _tstLim },
    sectionLabel: getSavedTempTrendSectionLabel(sec),
    pairedLabel: getSavedTempTrendSectionLabel(pairedSec),
    emptyMessage: emptyMessage
  };
}

function syncSavedTempTrendControls(model){
  ensureSavedTempTrendHoleOptions();
  var state = model && model.state ? model.state : sanitizeSavedTempTrendState(savedTempTrendState);
  getSavedTempTrendPanels().forEach(function(panel){
    var daysEl = getSavedTempTrendPanelEl(panel, "days");
    var sectionEl = getSavedTempTrendPanelEl(panel, "section");
    var holeEl = getSavedTempTrendPanelEl(panel, "hole");
    var endDateEl = getSavedTempTrendPanelEl(panel, "end-date");
    if(daysEl) daysEl.value = String(state.days || 30);
    if(sectionEl) sectionEl.value = state.section;
    if(holeEl) holeEl.value = String(state.hole);
    if(endDateEl){
      var todayIso = (model && model.todayIso) || getSavedTempTrendTodayIso();
      endDateEl.max = todayIso;
      endDateEl.min = model && model.earliestDate ? model.earliestDate : "";
      endDateEl.value = state.endDate || (model && model.endDateResolved) || "";
    }
  });
}

function setSavedTempTrendFromControls(sourceEl){
  var panel = sourceEl && sourceEl.closest ? sourceEl.closest("[data-tst-trend-panel]") : null;
  if(!panel){
    var panels = getSavedTempTrendPanels();
    panel = panels.length ? panels[0] : null;
  }
  var daysEl = getSavedTempTrendPanelEl(panel, "days");
  var sectionEl = getSavedTempTrendPanelEl(panel, "section");
  var holeEl = getSavedTempTrendPanelEl(panel, "hole");
  var endDateEl = getSavedTempTrendPanelEl(panel, "end-date");
  var nextEndDate = savedTempTrendState && savedTempTrendState.endDate ? savedTempTrendState.endDate : "";
  if(sourceEl === endDateEl){
    nextEndDate = endDateEl ? endDateEl.value : "";
  }
  savedTempTrendState = sanitizeSavedTempTrendState({
    days: daysEl ? daysEl.value : 30,
    section: sectionEl ? sectionEl.value : "ab-top",
    hole: holeEl ? holeEl.value : "summary",
    endDate: nextEndDate
  });
  persistSavedTempTrendState();
  renderSavedTempTrendPanel();
}

function resetSavedTempTrendState(){
  savedTempTrendState = sanitizeSavedTempTrendState({
    shift: "All",
    days: savedTempTrendState.days || 30,
    section: savedTempTrendState.section,
    hole: savedTempTrendState.hole,
    endDate: ""
  });
  persistSavedTempTrendState();
  renderSavedTempTrendPanel();
}

function openSavedTempTrendDatePicker(){
  var panel = arguments.length ? (arguments[0] && arguments[0].closest ? arguments[0].closest("[data-tst-trend-panel]") : null) : null;
  if(!panel){
    var panels = getSavedTempTrendPanels();
    panel = panels.length ? panels[0] : null;
  }
  var endDateEl = getSavedTempTrendPanelEl(panel, "end-date");
  if(!endDateEl) return;
  try{
    if(typeof endDateEl.showPicker === "function"){
      endDateEl.showPicker();
      return;
    }
  }catch(e){}
  endDateEl.focus();
  endDateEl.click();
}

function selectSavedTempTrendHoleFromHeatmap(hole){
  savedTempTrendState = sanitizeSavedTempTrendState({
    shift: "All",
    days: savedTempTrendState.days || 30,
    section: savedTempTrendState.section,
    hole: hole,
    endDate: savedTempTrendState.endDate
  });
  persistSavedTempTrendState();
  renderSavedTempTrendPanel();
}

function renderSavedTempTrendSummary(model){
  var k = model.kpis || {};
  var modeLabel = model.mode === "summary" ? "Peak / Avg / Min + HGU Load"
    : model.mode === "compare" ? (model.sectionLabel + " vs " + model.pairedLabel)
    : model.mode === "all" ? "All 15 Peep Holes"
    : ("PH " + model.mode + " vs Section Avg");
  var lim = (model.axial && model.axial.limit) || (typeof window.tstLimit === "function" ? window.tstLimit() : 970);
  var kpisHtml = ''
    + '<div class="td-tst-trend-kpi"><div class="td-tst-trend-kpi-label">Window Peak (' + model.sectionLabel + ')</div>'
    + '<div class="td-tst-trend-kpi-value" style="color:' + (k.windowPeak > lim ? "#f43f5e" : k.windowPeak >= 950 ? "#f59e0b" : "#22c55e") + ';">' + (k.windowPeak !== null ? (Math.round(k.windowPeak) + "°C") : "—") + '</div>'
    + '<div class="td-tst-trend-kpi-sub">' + k.windowPeakLabel + (k.windowPeak !== null ? (" · " + (k.windowPeak <= lim ? (Math.round(lim - k.windowPeak) + "°C margin") : (Math.round(k.windowPeak - lim) + "°C OVER " + lim + "°"))) : "") + '</div></div>'

    + '<div class="td-tst-trend-kpi"><div class="td-tst-trend-kpi-label">Latest Section Avg</div>'
    + '<div class="td-tst-trend-kpi-value">' + (k.latestAvg !== null ? (k.latestAvg.toFixed(1) + "°C") : "—") + '</div>'
    + '<div class="td-tst-trend-kpi-sub">' + (k.deltaAvg !== null ? ((k.deltaAvg >= 0 ? "+" : "") + k.deltaAvg.toFixed(1) + "°C vs prior shift") : "—") + (k.latestLoad !== null ? (" · Load " + k.latestLoad.toFixed(1) + "%") : "") + '</div></div>'

    + '<div class="td-tst-trend-kpi"><div class="td-tst-trend-kpi-label">Uniformity Spread (Max−Min)</div>'
    + '<div class="td-tst-trend-kpi-value" style="color:' + (k.latestSpread > 60 ? "#f59e0b" : "#38bdf8") + ';">' + (k.latestSpread !== null ? (Math.round(k.latestSpread) + "°C") : "—") + '</div>'
    + '<div class="td-tst-trend-kpi-sub">Latest Max ' + (k.latestMax !== null ? (Math.round(k.latestMax) + "°C at PH " + k.latestMaxPh) : "—") + ' · Target ≤45°C</div></div>'

    + '<div class="td-tst-trend-kpi"><div class="td-tst-trend-kpi-label">Limit Breaches (' + k.surveyCount + ' shifts)</div>'
    + '<div class="td-tst-trend-kpi-value" style="color:' + (k.nOver970 > 0 ? "#ef4444" : k.nWatch950 > 0 ? "#f59e0b" : "#22c55e") + ';">' + k.nOver970 + ' <span style="font-size:13px;font-weight:600;opacity:.75;">&gt;' + lim + '° · ' + k.nWatch950 + ' watch</span></div>'
    + '<div class="td-tst-trend-kpi-sub">' + model.windowDays + '-day window ending ' + formatSavedTempTrendShortDate(model.endDateResolved) + '</div></div>';

  getSavedTempTrendPanels().forEach(function(panel){
    var subtitleEl = getSavedTempTrendPanelEl(panel, "subtitle");
    if(subtitleEl){
      subtitleEl.textContent = model.sectionLabel + " · " + modeLabel + " · " + k.surveyCount + " shifts (" + model.windowDays + "d)";
    }
    var kpiEl = getSavedTempTrendPanelEl(panel, "kpis");
    if(kpiEl) kpiEl.innerHTML = kpisHtml;
  });
}

function renderSavedTempTrendHeatmap(model){
  var wrap = document.getElementById("td-tst-trend-heatmap-scroll");
  var grid = document.getElementById("td-tst-trend-heatmap");
  var emptyEl = document.getElementById("td-tst-trend-heatmap-empty");
  var subEl = document.getElementById("td-tst-trend-heatmap-sub");
  if(!wrap || !grid || !emptyEl) return;

  if(subEl){
    subEl.textContent = model.state.shift === "All"
      ? "Each day is split into Morning, Evening, and Night buckets. Click any row or cell to focus a peep-hole."
      : (model.state.shift + " shift only across the last 7 saved days. Click any row or cell to focus a peep-hole.");
  }

  if(model.emptyMessage){
    emptyEl.style.display = "block";
    emptyEl.textContent = model.emptyMessage;
    wrap.style.display = "none";
    grid.innerHTML = "";
    return;
  }

  emptyEl.style.display = "none";
  wrap.style.display = "block";
  grid.style.gridTemplateColumns = "78px repeat(" + model.columns.length + ", minmax(66px,1fr))";

  var html = '<div class="td-tst-trend-hm-corner">Peep<br>Hole</div>';
  model.columns.forEach(function(column){
    html += '<div class="td-tst-trend-hm-col">'
      + '<div class="td-tst-trend-hm-col-main">' + formatSavedTempTrendShortDate(column.dateIso) + '</div>'
      + '<div class="td-tst-trend-hm-col-sub">' + getSavedTempTrendShiftShort(column.shift) + '</div>'
      + '</div>';
  });

  for(var holeIndex = 0; holeIndex < 15; holeIndex++){
    var rowClass = "td-tst-trend-hm-row" + ((holeIndex + 1) === model.state.hole ? " is-selected" : "");
    html += '<div class="' + rowClass + '" onclick="selectSavedTempTrendHoleFromHeatmap(' + (holeIndex + 1) + ')" title="Focus PH ' + (holeIndex + 1) + ' trend">PH ' + (holeIndex + 1) + '</div>';
    for(var ci = 0; ci < model.columns.length; ci++){
      var column = model.columns[ci];
      var value = model.heatmapRows[holeIndex][ci];
      if(!savedTempTrendIsFiniteNumber(value)){
        html += '<div class="td-tst-trend-hm-cell is-empty" onclick="selectSavedTempTrendHoleFromHeatmap(' + (holeIndex + 1) + ')" title="PH ' + (holeIndex + 1) + ' · ' + model.sectionLabel + ' · ' + formatSavedTempTrendFullDate(column.dateIso) + ' · ' + column.shift + ': no saved reading">—</div>';
        continue;
      }
      var tone = getSavedTempTrendCellTone(value, model.scaleMin, model.scaleMax);
      var selectedClass = (holeIndex + 1) === model.state.hole ? " is-selected" : "";
      html += '<div class="td-tst-trend-hm-cell' + selectedClass + '"'
        + ' onclick="selectSavedTempTrendHoleFromHeatmap(' + (holeIndex + 1) + ')"'
        + ' title="PH ' + (holeIndex + 1) + ' · ' + model.sectionLabel + ' · ' + formatSavedTempTrendFullDate(column.dateIso) + ' · ' + column.shift + ': ' + Math.round(value) + '°C"'
        + ' style="background:' + tone.bg + ';color:' + tone.text + ';">' + Math.round(value) + '°</div>';
    }
  }
  grid.innerHTML = html;
}

function renderSavedTempTrendChart(model){
  var datasets = Array.isArray(model.datasets) ? model.datasets : [];
  var hasData = datasets.some(function(dataset){
    return dataset.yAxisID !== "yLoad" && String(dataset.label || "").indexOf("Limit") === -1 && String(dataset.label || "").indexOf("Watch") === -1
      && (Array.isArray(dataset.data) ? dataset.data : []).some(function(value){
        return savedTempTrendIsFiniteNumber(value);
      });
  });

  var theme = getSavedTempTrendTheme();
  getSavedTempTrendPanels().forEach(function(panel){
    var canvas = getSavedTempTrendPanelEl(panel, "chart-canvas");
    var profCanvas = getSavedTempTrendPanelEl(panel, "profile-canvas");
    var emptyEl = getSavedTempTrendPanelEl(panel, "chart-empty");
    var titleEl = getSavedTempTrendPanelEl(panel, "chart-title");
    var subEl = getSavedTempTrendPanelEl(panel, "chart-sub");
    var profTitleEl = getSavedTempTrendPanelEl(panel, "profile-title");
    var profSubEl = getSavedTempTrendPanelEl(panel, "profile-sub");
    if(titleEl){
      titleEl.textContent = model.mode === "summary" ? (model.sectionLabel + " · Peak / Avg / Min & HGU Load (" + model.windowDays + "d)")
        : model.mode === "compare" ? (model.sectionLabel + " vs " + model.pairedLabel + " (" + model.windowDays + "d)")
        : model.isAllHoles ? (model.sectionLabel + " · All 15 Peep Holes (" + model.windowDays + "d)")
        : (model.sectionLabel + " · PH " + model.mode + " vs Section Avg (" + model.windowDays + "d)");
    }
    if(subEl){
      var limChart = (model.axial && model.axial.limit) || (typeof window.tstLimit === "function" ? window.tstLimit() : 970);
      subEl.textContent = "Shaded Peak–Min thermal spread with " + limChart + "°C hard limit & 950°C watch reference.";
    }
    if(profTitleEl) profTitleEl.textContent = model.sectionLabel + " · Axial Profile (PH 1 → 15)";
    if(profSubEl) profSubEl.textContent = "Latest (" + (model.axial ? model.axial.latestLabel + " · " + (model.axial.measuredCount || 0) + "/15 holes measured" : "—") + ") vs " + model.windowDays + "d Avg · click a bar";

    if(!canvas || !emptyEl){
      if(canvas && canvas.__savedTempTrendChart){ try{ canvas.__savedTempTrendChart.destroy(); }catch(e){} canvas.__savedTempTrendChart = null; }
      return;
    }

    if(model.emptyMessage || !hasData || !window.Chart){
      if(canvas.__savedTempTrendChart){ try{ canvas.__savedTempTrendChart.destroy(); }catch(e){} canvas.__savedTempTrendChart = null; }
      if(profCanvas && profCanvas.__savedAxialChart){ try{ profCanvas.__savedAxialChart.destroy(); }catch(e){} profCanvas.__savedAxialChart = null; }
      emptyEl.style.display = "block";
      emptyEl.textContent = model.emptyMessage || "No saved peep-hole trend points are available.";
      return;
    }

    emptyEl.style.display = "none";
    if(canvas.__savedTempTrendChart){ try{ canvas.__savedTempTrendChart.destroy(); }catch(e){} canvas.__savedTempTrendChart = null; }

    var scalesCfg = {
      x: {
        ticks: { color: theme.axis, maxRotation: 0, autoSkip: true, maxTicksLimit: 10, font: { size: 10 } },
        grid: { color: theme.grid }
      },
      y: {
        position: "left",
        suggestedMin: 860,
        suggestedMax: 980,
        ticks: { color: theme.axis, callback: function(v){ return Math.round(v) + "°C"; }, font: { size: 10 } },
        grid: { color: theme.grid }
      }
    };
    if(model.hasLoadAxis){
      scalesCfg.yLoad = {
        position: "right",
        min: 40,
        max: 110,
        ticks: { color: "#a855f7", callback: function(v){ return Math.round(v) + "%"; }, font: { size: 10 } },
        grid: { drawOnChartArea: false }
      };
    }

    canvas.__savedTempTrendChart = new Chart(canvas, {
      type: "line",
      data: {
        labels: model.chartLabels,
        datasets: datasets.map(function(dataset){
          return {
            label: dataset.label,
            data: dataset.data,
            borderColor: dataset.borderColor || "#7ec8f0",
            backgroundColor: dataset.backgroundColor || "transparent",
            borderWidth: dataset.borderWidth || 2,
            borderDash: dataset.borderDash || [],
            pointRadius: dataset.pointRadius != null ? dataset.pointRadius : 2,
            pointHoverRadius: 4.5,
            tension: 0.25,
            fill: dataset.fill != null ? dataset.fill : false,
            spanGaps: true,
            yAxisID: dataset.yAxisID || "y"
          };
        })
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode:"index", intersect:false },
        layout: { padding:{ top:6, right:6, bottom:2, left:4 } },
        plugins: {
          legend: {
            display: !model.isAllHoles,
            position: "bottom",
            labels: { color: theme.dim, boxWidth: 12, usePointStyle: true, padding: 10, font: { size: 10.5 } }
          },
          tooltip: {
            backgroundColor: theme.panel,
            borderColor: theme.border,
            borderWidth: 1,
            cornerRadius: 10,
            titleColor: theme.text,
            bodyColor: theme.dim,
            callbacks: {
              title: function(items){
                var idx = items && items[0] ? items[0].dataIndex : -1;
                var base = idx >= 0 && model.chartTooltipLabels[idx] ? model.chartTooltipLabels[idx] : "";
                var info = idx >= 0 && model.peakInfoList ? model.peakInfoList[idx] : null;
                return info && info.ph ? (base + "  (Hottest: PH " + info.ph + " · Spread " + Math.round(info.spread) + "°C)") : base;
              },
              label: function(context){
                var val = context && context.parsed ? context.parsed.y : null;
                if(!savedTempTrendIsFiniteNumber(val)) return null;
                if(context.dataset && context.dataset.yAxisID === "yLoad") return context.dataset.label + ": " + val.toFixed(1) + "%";
                return (context.dataset ? context.dataset.label + ": " : "") + val.toFixed(1) + "°C";
              }
            }
          }
        },
        scales: scalesCfg
      }
    });

    /* Render companion Axial Profile (PH 1 -> 15) chart */
    if(profCanvas && model.axial){
      if(profCanvas.__savedAxialChart){ try{ profCanvas.__savedAxialChart.destroy(); }catch(e){} profCanvas.__savedAxialChart = null; }
      var axLabels = Array.from({ length: 15 }, function(_, i){ return "PH " + (i + 1); });
      var axLim = (model.axial && model.axial.limit) || (typeof window.tstLimit === "function" ? window.tstLimit() : 970);
      var barColors = model.axial.latest.map(function(v, idx){
        var sel = !model.isAllHoles && Number(model.mode) === (idx + 1);
        if(!savedTempTrendIsFiniteNumber(v)) return "rgba(148,163,184,0.2)";
        if(v > axLim) return sel ? "#dc2626" : "rgba(239,68,68,0.85)";
        if(v >= 950) return sel ? "#d97706" : "rgba(245,158,11,0.82)";
        return sel ? "#0284c7" : "rgba(56,189,248,0.75)";
      });
      var axLimit970 = axLabels.map(function(){ return axLim; });
      profCanvas.__savedAxialChart = new Chart(profCanvas, {
        type: "bar",
        data: {
          labels: axLabels,
          datasets: [
            { type:"line", label:model.windowDays + "d Avg", data:model.axial.avg, borderColor:"#a855f7", borderWidth:2, borderDash:[4,3], pointRadius:2, tension:0.25 },
            { type:"line", label:axLim + "°C Limit", data:axLimit970, borderColor:"rgba(239,68,68,0.8)", borderWidth:1.3, borderDash:[5,4], pointRadius:0 },
            { type:"bar", label:"Latest Shift", data:model.axial.latest, backgroundColor:barColors, borderRadius:4, barPercentage:0.72 }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: function(evt, elements){
            if(elements && elements.length){
              var ph = elements[0].index + 1;
              if(ph >= 1 && ph <= 15) selectSavedTempTrendHoleFromHeatmap(ph);
            }
          },
          plugins: {
            legend: { position:"bottom", labels:{ color:theme.dim, boxWidth:10, padding:8, font:{ size:10 } } },
            tooltip: {
              backgroundColor: theme.panel, borderColor: theme.border, borderWidth: 1, titleColor: theme.text, bodyColor: theme.dim,
              callbacks: {
                label: function(ctx){
                  var y = ctx.parsed ? ctx.parsed.y : null;
                  return savedTempTrendIsFiniteNumber(y) ? (ctx.dataset.label + ": " + y.toFixed(1) + "°C") : null;
                }
              }
            }
          },
          scales: {
            x: { ticks:{ color:theme.axis, font:{ size:9.5 }, maxRotation:45 }, grid:{ display:false } },
            y: { suggestedMin:860, suggestedMax:980, ticks:{ color:theme.axis, callback:function(v){ return Math.round(v) + "°C"; }, font:{ size:10 } }, grid:{ color:theme.grid } }
          }
        }
      });
    }
  });
}

function renderSavedTempTrendPanel(){
  if(!getSavedTempTrendPanels().length) return;
  var model = buildSavedTempTrendModel();
  syncSavedTempTrendControls(model);
  renderSavedTempTrendSummary(model);
  renderSavedTempTrendChart(model);
}

var BURNER_HISTORY_SHIFT_STORAGE_KEY = "scadaBurnerHistoryShiftFilter";
var BURNER_HISTORY_FILTER_STORAGE_KEY = "scadaBurnerHistoryFilter";

function normalizeBurnerHistoryShift(raw){
  var s = String(raw || "All").trim();
  if(s === "Morning" || s === "Evening" || s === "Night") return s;
  return "All";
}

function loadBurnerHistoryShiftFilter(){
  try{
    return normalizeBurnerHistoryShift(localStorage.getItem(BURNER_HISTORY_SHIFT_STORAGE_KEY));
  }catch(e){}
  return "All";
}

var burnerHistoryShiftFilter = loadBurnerHistoryShiftFilter();

function sanitizeBurnerHistoryFilterState(raw){
  if(!raw || typeof raw !== "object"){
    return {date:"", min:"", max:""};
  }
  return {
    date: normalizeImportedCleaningDate(raw.date || ""),
    min: String(raw.min == null ? "" : raw.min).trim(),
    max: String(raw.max == null ? "" : raw.max).trim()
  };
}

function loadBurnerHistoryFilterState(){
  try{
    var saved = localStorage.getItem(BURNER_HISTORY_FILTER_STORAGE_KEY);
    if(saved) return sanitizeBurnerHistoryFilterState(JSON.parse(saved));
  }catch(e){}
  return {date:"", min:"", max:""};
}

function persistBurnerHistoryFilterState(){
  try{
    localStorage.setItem(BURNER_HISTORY_FILTER_STORAGE_KEY, JSON.stringify(burnerHistoryFilterState));
  }catch(e){}
}

function getTempEntryDateIso(rawDt){
  var s = String(rawDt || "").trim();
  if(!s) return "";
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if(m) return m[1] + "-" + m[2] + "-" + m[3];
  var dt = new Date(s);
  if(isFinite(dt.getTime())) return dt.toISOString().slice(0, 10);
  return "";
}

var burnerHistoryFilterState = loadBurnerHistoryFilterState();

function setBurnerHistoryShiftFilter(raw){
  burnerHistoryShiftFilter = normalizeBurnerHistoryShift(raw);
  try{
    localStorage.setItem(BURNER_HISTORY_SHIFT_STORAGE_KEY, burnerHistoryShiftFilter);
  }catch(e){}
  renderBurnerHistoryTable();
}

function setBurnerHistoryFilterFromControls(sourceEl){
  var root = sourceEl && sourceEl.closest ? sourceEl.closest("[data-burner-history-root]") : document.querySelector("[data-burner-history-root]");
  if(!root) return;
  burnerHistoryFilterState = sanitizeBurnerHistoryFilterState({
    date: ((root.querySelector("[data-burner-history-date]") || {}).value || ""),
    min: ((root.querySelector("[data-burner-history-min]") || {}).value || ""),
    max: ((root.querySelector("[data-burner-history-max]") || {}).value || "")
  });
  persistBurnerHistoryFilterState();
  renderBurnerHistoryTable();
}

function clearBurnerHistoryFilter(){
  burnerHistoryFilterState = {date:"", min:"", max:""};
  persistBurnerHistoryFilterState();
  renderBurnerHistoryTable();
}

function getBurnerHistoryFilteredEntries(){
  var rows = tempDataEntries.map(function(ent, idx){
    return {ent: ent, originalIndex: idx};
  }).filter(function(row){
    return !!getEntryBurnerSnapshot(row && row.ent);
  });
  if(burnerHistoryShiftFilter !== "All"){
    rows = rows.filter(function(row){
      return String((row && row.ent && row.ent.shift) || "") === burnerHistoryShiftFilter;
    });
  }

  var dateIso = normalizeImportedCleaningDate(burnerHistoryFilterState.date || "");
  if(dateIso){
    rows = rows.filter(function(row){
      return getTempEntryDateIso(row && row.ent ? row.ent.dt : "") === dateIso;
    });
  }

  var min = parseSavedEntryFilterNumber(burnerHistoryFilterState.min);
  var max = parseSavedEntryFilterNumber(burnerHistoryFilterState.max);
  var hasMin = isFinite(min);
  var hasMax = isFinite(max);
  if(hasMin && hasMax && min > max){
    var swap = min;
    min = max;
    max = swap;
  }
  if(hasMin || hasMax){
    rows = rows.filter(function(row){
      var value = getTempEntryFieldFilterValue(row && row.ent, "hguLoad");
      if(!isFinite(value)) return false;
      if(hasMin && value < min) return false;
      if(hasMax && value > max) return false;
      return true;
    });
  }
  return rows;
}

function openBurnerHistorySnapshot(entryIndex){
  openAllPHModal(entryIndex, "snapshot");
}

function renderBurnerHistoryTable(){
  var tbodies = Array.prototype.slice.call(document.querySelectorAll("[data-burner-history-tbody]"));
  if(!tbodies.length) return;

  document.querySelectorAll("[data-burner-history-shift]").forEach(function(el){
    el.value = burnerHistoryShiftFilter;
  });
  document.querySelectorAll("[data-burner-history-date]").forEach(function(el){
    el.value = burnerHistoryFilterState.date || "";
  });
  document.querySelectorAll("[data-burner-history-min]").forEach(function(el){
    el.value = burnerHistoryFilterState.min || "";
  });
  document.querySelectorAll("[data-burner-history-max]").forEach(function(el){
    el.value = burnerHistoryFilterState.max || "";
  });
  
  var totalCount = tempDataEntries.filter(function(ent){
    return !!getEntryBurnerSnapshot(ent);
  }).length;
  var display = getBurnerHistoryFilteredEntries();
  display = display.slice().sort(function(a, b){ var k = function(r){ var d = r && r.ent ? r.ent.dt : ""; var t = Date.parse(d); if(!isFinite(t)) t = Date.parse(String(d || "").replace(" ", "T")); return isFinite(t) ? t : -Infinity; }; return k(b) - k(a) || b.originalIndex - a.originalIndex; }); /* latest on top */
  document.querySelectorAll("[data-burner-history-count]").forEach(function(countEl){
    countEl.textContent = totalCount
      ? (display.length + " / " + totalCount + " snapshots")
      : "No snapshots";
  });

  if(!totalCount){
    tbodies.forEach(function(tbody){
      tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:#64748b;padding:20px;">No burner history snapshots available yet.</td></tr>';
    });
    return;
  }
  if(!display.length){
    tbodies.forEach(function(tbody){
      tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:#94a3b8;padding:20px;">No burner history matches the selected shift/date/load filter.</td></tr>';
    });
    return;
  }

  var rowsHtml = "";
  for(var i = 0; i < display.length; i++){
    var row = display[i];
    var ent = row.ent || {};
    var originalIndex = row.originalIndex;
    var shiftLabel = ent.shift || "—";
    var shiftChipClass = getSavedEntryShiftChipClass(shiftLabel);
    var dtView = formatTempEntryDateTime(ent.dt);
    var dtHtml = '<div class="td-dt-wrap"><span class="td-dt-date">' + dtView.date + '</span>'
      + (dtView.time ? (' <span class="td-dt-time">' + dtView.time + '</span>') : '')
      + '</div>';
    rowsHtml += '<tr onclick="openBurnerHistorySnapshot(' + originalIndex + ')" title="Open burner snapshot history" style="cursor:pointer;">'
      + '<td>' + dtHtml + '</td>'
      + '<td style="text-align:center;"><span class="' + shiftChipClass + '">' + shiftLabel + '</span></td>'
      + '<td style="text-align:center;">' + getTempEntryFieldDisplayValue(ent, "hguLoad") + '</td>'
      + '</tr>';
  }

  tbodies.forEach(function(tbody){
    tbody.innerHTML = rowsHtml;
  });
}

function updateTempEntrySelection(){
  var all = document.getElementById("td-history-select-visible");
  var count = document.getElementById("td-history-selection-count");
  var button = document.getElementById("td-history-delete-selected");
  var size = selectedTempEntries.size;
  all.disabled = !visibleTempEntries.length;
  all.checked = size > 0 && size === visibleTempEntries.length;
  all.indeterminate = size > 0 && !all.checked;
  count.textContent = size + " selected";
  button.disabled = !size;
  document.querySelectorAll("#td-saved-tbody input[data-tst-selection]").forEach(function(input){
    input.checked = selectedTempEntries.has(visibleTempEntries[Number(input.dataset.tstSelection)]);
    input.closest("tr").classList.toggle("td-history-selected", input.checked);
  });
}

function selectVisibleTempEntries(checked){
  selectedTempEntries = new Set(checked ? visibleTempEntries : []);
  updateTempEntrySelection();
}

function selectTempEntry(input){
  var entry = visibleTempEntries[Number(input.dataset.tstSelection)];
  if(!entry) return;
  if(input.checked) selectedTempEntries.add(entry);
  else selectedTempEntries.delete(entry);
  updateTempEntrySelection();
}

function renderTempDataTableInto(tbodyId, display, totalCount){
  var tbody = document.getElementById(tbodyId);
  if(!tbody) return;
  var showActions = tbodyId !== "stack-td-saved-tbody";
  var showSelection = tbodyId === "td-saved-tbody";
  var columnCount = 13 + Number(showActions) + Number(showSelection);
  if(!totalCount){
    tbody.innerHTML = '<tr><td colspan="' + columnCount + '" style="text-align:center;color:#475569;padding:20px;">No entries saved yet.</td></tr>';
    return;
  }
  if(!display.length){
    tbody.innerHTML = '<tr><td colspan="' + columnCount + '" style="text-align:center;color:#94a3b8;padding:20px;">No entries match the selected shift/date/value filter.</td></tr>';
    return;
  }
  var rows = "";
  for(var i = 0; i < display.length; i++){
    var row = display[i];
    var ent = row.ent;
    var originalIndex = row.originalIndex;
    var shiftLabel = ent.shift || "—";
    var shiftChipClass = getSavedEntryShiftChipClass(shiftLabel);
    var dtView = formatTempEntryDateTime(ent.dt);
    var dtHtml = '<div class="td-dt-wrap"><span class="td-dt-date">' + dtView.date + '</span>'
      + (dtView.time ? (' <span class="td-dt-time">' + dtView.time + '</span>') : '')
      + '</div>';
    rows += '<tr onclick="openAllPHModal(' + originalIndex + ')" title="Open peep-hole details" style="border-bottom:1px solid rgba(255,255,255,0.05);cursor:pointer;">'
      + (showSelection ? '<td class="td-history-select" onclick="event.stopPropagation();"><input type="checkbox" data-tst-selection="' + i + '" aria-label="Select TST entry ' + (i + 1) + '" onchange="selectTempEntry(this)"></td>' : '')
      + '<td style="text-align:left;">' + dtHtml + '</td>'
      + '<td style="text-align:center;"><span class="' + shiftChipClass + '">' + shiftLabel + '</span></td>'
      + '<td style="text-align:center;">' + getTempEntryFieldDisplayValue(ent, "hguLoad") + '</td>'
      + '<td style="text-align:center;">' + getTempEntryFieldDisplayValue(ent, "abCot") + '</td>'
      + '<td style="text-align:center;">' + getTempEntryFieldDisplayValue(ent, "cdCot") + '</td>'
      + '<td style="text-align:center;">' + getTempEntryFieldDisplayValue(ent, "flueGas") + '</td>'
      + '<td style="text-align:center;">' + getTempEntryFieldDisplayValue(ent, "excessO2") + '</td>'
      + '<td style="text-align:center;">' + getTempEntryFieldDisplayValue(ent, "preRefMin") + '</td>'
      + '<td style="text-align:center;">' + getTempEntryFieldDisplayValue(ent, "methaneSlip") + '</td>'
      + '<td style="text-align:center;font-size:11px;">' + phMinMax(ent,"ab-bot") + '</td>'
      + '<td style="text-align:center;font-size:11px;">' + phMinMax(ent,"cd-bot") + '</td>'
      + '<td style="text-align:center;font-size:11px;">' + phMinMax(ent,"ab-top") + '</td>'
      + '<td style="text-align:center;font-size:11px;">' + phMinMax(ent,"cd-top") + '</td>';
    if(showActions){
      rows += '<td style="text-align:center;">'
        + '<div class="td-history-actions">'
          + '<button onclick="event.stopPropagation();editTempEntry(' + originalIndex + ')" style="background:rgba(16,185,129,0.18);color:#34d399;border:1px solid rgba(16,185,129,0.45);border-radius:4px;font-size:11px;padding:3px 6px;cursor:pointer;font-family:Rajdhani,sans-serif;" title="Edit entry">✏️ Edit</button>'
          + '<button onclick="event.stopPropagation();deleteTempEntry(' + originalIndex + ')" style="background:rgba(192,57,43,0.2);color:#f87171;border:1px solid rgba(192,57,43,0.4);border-radius:4px;font-size:11px;padding:3px 6px;cursor:pointer;font-family:Rajdhani,sans-serif;" title="Delete entry">🗑 Del</button>'
        + '</div>'
      + '</td>';
    }
    rows += '</tr>';
  }
  tbody.innerHTML = rows || '<tr><td colspan="' + columnCount + '" style="text-align:center;color:#475569;padding:20px;">No entries saved yet.</td></tr>';
}

function renderTempDataTable(){
  var display = getFilteredTempDataEntries();
  /* latest survey on top in every saved-TST table (TST tab, dashboard, stack) */
  var dtKey = function(r){ var d = r && r.ent ? r.ent.dt : ""; var t = typeof window.parseIstMs === "function" ? window.parseIstMs(d) : Date.parse(String(d || "").replace(" ", "T") + "+05:30"); return isFinite(t) ? t : -Infinity; };
  display = display.slice().sort(function(a, b){ return dtKey(b) - dtKey(a) || b.originalIndex - a.originalIndex; });
  clearTimeout(window.__tluRT); window.__tluRT = setTimeout(function(){ try{ if(window.tubeLifeUsageRender) window.tubeLifeUsageRender(); }catch(e){} }, 1500); /* new/edited survey -> tube life usage refresh */
  syncSavedEntryFilterUi({displayCount: display.length, totalCount: tempDataEntries.length});
  visibleTempEntries = display.map(function(row){ return row.ent; });
  var visibleSet = new Set(visibleTempEntries);
  selectedTempEntries.forEach(function(entry){
    if(!visibleSet.has(entry)) selectedTempEntries.delete(entry);
  });
  renderTempDataTableInto("td-saved-tbody", display, tempDataEntries.length);
  updateTempEntrySelection();
  renderTempDataTableInto("hm-td-saved-tbody", display, tempDataEntries.length);
  renderTempDataTableInto("stack-td-saved-tbody", display, tempDataEntries.length);
  renderSavedTempTrendPanel();
  renderBurnerHistoryTable();
  if(typeof refreshBurnerBackdateShiftOptions === "function") refreshBurnerBackdateShiftOptions();
  if(Array.isArray(tempDataEntries) && tempDataEntries.length && typeof window.triggerAuraOptimizer === "function" && !window.__auraLedgerMode && !window.__furnaceOptLast){
    clearTimeout(window.__auraRetryAfterTst);
    window.__auraRetryAfterTst = setTimeout(function(){
      if(!window.__auraLedgerMode && !window.__furnaceOptLast){
        try{ window.triggerAuraOptimizer(); }catch(e){}
      }
    }, 600);
  }
}


/* ==================================================
   ALL PEEP HOLE TST DATA MODAL
================================================== */
var allPhFocusedEntryIndex = -1;
var allPhViewMode = "full";

function openAllPHModal(entryIndex, mode){
  var idx = Number(entryIndex);
  allPhFocusedEntryIndex = (isFinite(idx) && idx >= 0) ? Math.floor(idx) : -1;
  allPhViewMode = (String(mode || "").toLowerCase() === "snapshot") ? "snapshot" : "full";
  document.getElementById("all-ph-modal").style.display = "block";
  renderAllPHData();
}
function closeAllPHModal(){
  allPhFocusedEntryIndex = -1;
  allPhViewMode = "full";
  document.getElementById("all-ph-modal").style.display = "none";
}

function burnerStateVisual(state){
  var s = String(state || "C").toUpperCase();
  if(s === "O") return {bg:"linear-gradient(180deg,#166534,#14532d)", border:"rgba(74,222,128,0.55)", text:"#dcfce7"};
  if(s === "N") return {bg:"linear-gradient(180deg,#92400e,#78350f)", border:"rgba(251,191,36,0.55)", text:"#fef3c7"};
  if(s === "B") return {bg:"linear-gradient(180deg,#1e40af,#1e3a8a)", border:"rgba(96,165,250,0.55)", text:"#dbeafe"};
  return {bg:"linear-gradient(180deg,#374151,#1f2937)", border:"rgba(148,163,184,0.45)", text:"#e2e8f0"};
}

var snapshotWallRenderCounter = 0;

function switchEntrySnapshotWall(groupId, wall){
  var host = document.getElementById(groupId);
  if(!host) return;
  var target = String(wall || "A").toUpperCase();
  host.querySelectorAll("[data-snap-wall-btn]").forEach(function(btn){
    var isActive = String(btn.getAttribute("data-wall") || "").toUpperCase() === target;
    btn.classList.toggle("active", isActive);
  });
  host.querySelectorAll("[data-snap-wall-panel]").forEach(function(panel){
    var isShow = String(panel.getAttribute("data-wall") || "").toUpperCase() === target;
    panel.style.display = isShow ? "block" : "none";
  });
}

function buildEntryBurnerSnapshotHtml(entry){
  var snap = getEntryBurnerSnapshot(entry);
  if(!snap){
    return '<div class="all-ph-empty all-ph-snapshot-empty">Burner snapshot not available for this old entry.</div>';
  }
  var openingSnap = getEntryBurnerOpeningSnapshot(entry, snap) || sanitizeBurnerOpeningShape(buildDefaultBurnerOpeningData(snap), snap);

  var walls = ["A","B","C","D"];
  snapshotWallRenderCounter += 1;
  var groupId = "entry-snapshot-wall-group-" + snapshotWallRenderCounter;
  var html = '<div id="' + groupId + '" class="all-ph-snapshot-wrap">';
  html += '<div class="all-ph-snapshot-title">Burner Table Snapshot (state + opening saved with this TST entry)</div>';
  html += '<div class="snap-wall-switch">';
  for(var bi=0; bi<walls.length; bi++){
    var bWall = walls[bi];
    var isActiveBtn = bWall === "A" ? " active" : "";
    html += '<button type="button" class="snap-wall-btn' + isActiveBtn + '" data-snap-wall-btn data-wall="' + bWall + '" onclick="switchEntrySnapshotWall(\'' + groupId + '\',\'' + bWall + '\')">🔥 Wall ' + bWall + '</button>';
  }
  html += '</div>';

  for(var wi=0; wi<walls.length; wi++){
    var wall = walls[wi];
    var rows = Array.isArray(snap[wall]) ? snap[wall] : [];
    var openingRows = Array.isArray(openingSnap[wall]) ? openingSnap[wall] : [];
    var panelDisplay = wall === "A" ? "block" : "none";

    html += '<div data-snap-wall-panel data-wall="' + wall + '" class="all-ph-snapshot-panel" style="display:' + panelDisplay + ';">';
    html += '<div class="all-ph-snapshot-wall-title">Wall ' + wall + '</div>';
    html += '<div class="all-ph-snapshot-grid-wrap">';
    html += '<div class="all-ph-snapshot-grid">';
    html += '<div class="all-ph-snapshot-grid-label">Row</div>';
    for(var b=1; b<=15; b++){
      html += '<div class="all-ph-snapshot-burner-num">B' + b + '</div>';
    }

    for(var r=5; r>=0; r--){
      html += '<div class="all-ph-snapshot-row-label">R' + (r+1) + '</div>';
      var row = Array.isArray(rows[r]) ? rows[r] : [];
      var openingRow = Array.isArray(openingRows[r]) ? openingRows[r] : [];
      for(var c=0; c<15; c++){
        var state = String(row[c] || "C").toUpperCase();
        var opening = normalizeBurnerOpeningValue(openingRow[c], state);
        var v = burnerStateVisual(state);
        html += '<div class="all-ph-snapshot-state" title="Wall ' + wall + ' R' + (r+1) + ' B' + (c+1) + ' = ' + state + ' · ' + opening + '%" style="--snap-text:' + v.text + ';--snap-bg:' + v.bg + ';--snap-border:' + v.border + ';">'
          + '<span class="all-ph-snapshot-state-code">' + state + '</span>'
          + '<span class="all-ph-snapshot-state-opening">' + opening + '%</span>'
          + '</div>';
      }
    }
    html += '</div></div></div>';
  }

  html += '</div>';
  return html;
}

function renderAllPHData(){
  var filterEl = document.getElementById("all-ph-shift-filter");
  var filterShift = filterEl ? filterEl.value : "All";
  var titleEl = document.getElementById("all-ph-title");
  var subtitleEl = document.getElementById("all-ph-subtitle");
  var filterWrap = document.getElementById("all-ph-filter-wrap");

  var allEntries = getAllTempEntries();
  var entries = [];
  var singleMode = (allPhFocusedEntryIndex >= 0 && allPhFocusedEntryIndex < allEntries.length);
  var snapshotOnlyMode = !!(singleMode && allPhViewMode === "snapshot");

  if(snapshotOnlyMode){
    entries = [allEntries[allPhFocusedEntryIndex]];
    if(filterWrap) filterWrap.style.display = "none";
    if(titleEl) titleEl.textContent = "🔥 BURNER SNAPSHOT HISTORY";
    if(subtitleEl) subtitleEl.textContent = "Selected burner state and opening snapshot captured with this saved entry.";
  }else if(singleMode){
    entries = [allEntries[allPhFocusedEntryIndex]];
    if(filterWrap) filterWrap.style.display = "none";
    if(titleEl) titleEl.textContent = "👁️ PEEP HOLE TST DATA";
    if(subtitleEl) subtitleEl.textContent = "Selected saved entry temperature readings at that timestamp.";
  }else{
    if(filterWrap) filterWrap.style.display = "flex";
    if(titleEl) titleEl.textContent = "👁️ ALL PEEP HOLE TST DATA";
    if(subtitleEl) subtitleEl.textContent = "All saved temperature readings by shift · AB Bot · CD Bot · AB Top · CD Top";
    entries = allEntries;
    if(filterShift && filterShift !== "All"){
      entries = entries.filter(function(e){ return e.shift === filterShift; });
    }
  }

  var body = document.getElementById("all-ph-modal-body");
  if(!entries.length){
    body.innerHTML = '<div class="all-ph-empty">No saved TST data found'+(filterShift!=="All"?' for '+filterShift+' shift':'')+'. Go to the Temp. Data tab and save some entries first.</div>';
    return;
  }

  var shiftColors = {Morning:"#34d399", Evening:"#fb923c", Night:"#818cf8"};
  var phRowKeys   = ["ab-bot","cd-bot","ab-top","cd-top"];
  var phRowLabels = {"ab-bot":"AB Bot","cd-bot":"CD Bot","ab-top":"AB Top","cd-top":"CD Top"};
  var phRowColors = {"ab-bot":"#F37022","cd-bot":"#7ec8f0","ab-top":"#fb923c","cd-top":"#60c8ff"};

  var html = '';

  entries.forEach(function(ent, idx){
    var sc = shiftColors[ent.shift] || "#94a3b8";
    html += '<div class="all-ph-entry">';
    // Entry header
    html += '<div class="all-ph-entry-head">';
    html += '<span class="all-ph-entry-dt">'+ent.dt+'</span>';
    html += '<span class="all-ph-entry-shift" style="--shift-color:'+sc+';">'+ent.shift+'</span>';
    if(snapshotOnlyMode){
      var hguLoadLabel = formatTdProcessFieldValue("hguLoad", ent.hguLoad);
      if(hguLoadLabel) html += '<span class="all-ph-entry-meta">HGU Load: <b>'+hguLoadLabel+'%</b></span>';
    }else{
      if(ent.abCot) html += '<span class="all-ph-entry-meta">AB COT: <b>'+ent.abCot+'°C</b></span>';
      if(ent.cdCot) html += '<span class="all-ph-entry-meta">CD COT: <b>'+ent.cdCot+'°C</b></span>';
      if(ent.flueGas) html += '<span class="all-ph-entry-meta">Flue Gas: <b>'+ent.flueGas+'°C</b></span>';
    }
    html += '</div>';

    if(!snapshotOnlyMode){
      html += '<div class="all-ph-entry-body">';
      html += '<div class="td-ph-grid-scroll all-ph-grid-scroll">';
      html += '<div class="td-ph-grid-row all-ph-grid-row all-ph-grid-row-head">';
      html += '<div class="all-ph-grid-head-label">PH No.</div>';
      for(var ph=1;ph<=15;ph++){
        html += '<div class="all-ph-grid-head-cell">'+ph+'</div>';
      }
      html += '</div>';

      phRowKeys.forEach(function(rk){
        var vals = (ent.peepHoles && ent.peepHoles[rk]) ? ent.peepHoles[rk] : [];
        var nums = vals.filter(function(v){ return v!=='' && !isNaN(Number(v)); }).map(Number);
        var minT = nums.length ? Math.min.apply(null,nums) : null;
        var maxT = nums.length ? Math.max.apply(null,nums) : null;
        var rowColor = phRowColors[rk];

        html += '<div class="td-ph-grid-row all-ph-grid-row all-ph-grid-row-series">';
        html += '<div class="all-ph-grid-series-label" style="--row-accent:'+rowColor+';">'+phRowLabels[rk]+'</div>';

        for(var ph=0;ph<15;ph++){
          var val = vals[ph];
          var numVal = (val!=='' && val!==null && val!==undefined && !isNaN(Number(val))) ? Number(val) : null;
          var cellBg = (numVal!==null && minT!==null && maxT!==null) ? tempToColorInline(numVal, minT, maxT) : "#1e293b";
          var textColor = (numVal!==null) ? "#111827" : "#334155";
          var textShadow = (numVal!==null) ? "0 1px 0 rgba(255,255,255,0.42), 0 0 8px rgba(255,255,255,0.08)" : "none";
          var dispVal = (numVal!==null) ? numVal+'°' : '—';
          html += '<div class="all-ph-grid-temp-cell" title="PH'+(ph+1)+': '+(numVal!==null?numVal+'°C':'No data')+'" style="--cell-text:'+textColor+';--cell-shadow:'+textShadow+';--cell-bg:'+cellBg+';--cell-glow:'+(numVal!==null?('0 0 6px 1px '+cellBg+'99'):'none')+';">'+dispVal+'</div>';
        }
        html += '</div>';
      });

      html += '</div>';
      html += '</div>';
    }
    if(snapshotOnlyMode){
      html += buildEntryBurnerSnapshotHtml(ent);
    }
    html += '</div>';
  });

  body.innerHTML = html;
  setTimeout(applyMobileHorizontalScrollFixes, 0);
}

function tempToColorInline(val, minT, maxT){
  if(val===null || isNaN(val)) return "#334155";
  var ratio = maxT===minT ? 0.5 : Math.max(0,Math.min(1,(val-minT)/(maxT-minT)));
  var r,g,b;
  if(ratio<0.5){ var t=ratio/0.5; r=Math.round(34+t*216); g=Math.round(197+t*7); b=Math.round(94+t*(-73)); }
  else { var t=(ratio-0.5)/0.5; r=Math.round(250+t*(-11)); g=Math.round(204+t*(-136)); b=Math.round(21+t*47); }
  return "rgb("+r+","+g+","+b+")";
}

