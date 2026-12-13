function clearLegacyPasswordOverrides(){
  try{
    localStorage.removeItem("scadaPwHash");
    var toRemove = [];
    for(var i=0;i<localStorage.length;i++){
      var k = localStorage.key(i);
      if(k && k.indexOf("scadaPwHash::") === 0) toRemove.push(k);
    }
    toRemove.forEach(function(k){ localStorage.removeItem(k); });
  }catch(e){}
}

/* Persistent auth: keep user logged in until explicit logout */
function isUserLoggedIn(){
  try{
    if(localStorage.getItem("scadaLoggedIn") === "true") return true;
    if(sessionStorage.getItem("scadaLoggedIn") === "true") return true; /* backward compatibility */
  }catch(e){}
  return false;
}
function getLoggedInEmpId(){
  try{
    return localStorage.getItem("scadaEmpId") || sessionStorage.getItem("scadaEmpId") || "";
  }catch(e){
    return "";
  }
}
function getStoredUserRole(){
  try{
    return localStorage.getItem("scadaUserRole") || sessionStorage.getItem("scadaUserRole") || "operator";
  }catch(e){
    return "operator";
  }
}
function setSessionIdentityLabel(empId, isAdmin){
  var wrap = document.getElementById("operatorDisplay");
  if(!wrap) return;
  var cleanEmpId = String(empId || "").trim();
  wrap.innerHTML = "<b>" + (isAdmin ? "Admin" : "Operator") + ":</b> " + (cleanEmpId ? ("EMP-" + cleanEmpId) : "—");
}
function isAdminPortalSessionActive(){
  try{
    return localStorage.getItem("scadaAdminPortalSession") === "1" || sessionStorage.getItem("scadaAdminPortalSession") === "1";
  }catch(e){
    return false;
  }
}
function setAdminPortalSessionActive(active){
  try{
    if(active){
      localStorage.setItem("scadaAdminPortalSession", "1");
      sessionStorage.setItem("scadaAdminPortalSession", "1");
    }else{
      localStorage.removeItem("scadaAdminPortalSession");
      sessionStorage.removeItem("scadaAdminPortalSession");
    }
  }catch(e){}
}
function restoreAdminPortalSession(silent){
  if(!isAdminPortalSessionActive()) return;
  bindAdminModeActivityListeners();
  adminModeActive = true;
  adminModeLastActivityAt = Date.now();
  clearAdminModeExpiryTimer();
  updateAdminModeUi();
  if(!silent && typeof showToast === "function"){
    showToast("🔓 Admin account signed in");
  }
}
async function finishPortalLogin(empId, matchedHash, isAdmin, errEl, afterInit){
  var adminLogin = !!isAdmin;
  setAdminPortalSessionActive(adminLogin);
  persistLogin(empId, adminLogin ? "admin" : "operator");
  if(!adminLogin && matchedHash && typeof saveLocalDevicePasswordHash === "function"){
    saveLocalDevicePasswordHash(matchedHash);
  }
  primeMobileShellBootVisibility();
  document.getElementById("loginScreen").style.display = "none";
  if(errEl) errEl.style.display = "none";
  setSessionIdentityLabel(empId, adminLogin);
  if(typeof init === "function") init();
  if(adminLogin){
    restoreAdminPortalSession(true);
  }else{
    adminModeActive = false;
    adminModeLastActivityAt = 0;
    clearAdminModeExpiryTimer();
    updateAdminModeUi();
    try{ await maybeOfferBiometricEnrollment(empId); }catch(e){}
  }
  if(typeof afterInit === "function"){
    await afterInit();
  }
  return true;
}
function persistLogin(empId, role){
  var cleanRole = String(role || "operator").toLowerCase() === "admin" ? "admin" : "operator";
  try{
    localStorage.setItem("scadaLoggedIn", "true");
    localStorage.setItem("scadaEmpId", String(empId || ""));
    localStorage.setItem("scadaUserRole", cleanRole);
    sessionStorage.setItem("scadaLoggedIn", "true");
    sessionStorage.setItem("scadaEmpId", String(empId || ""));
    sessionStorage.setItem("scadaUserRole", cleanRole);
  }catch(e){}
  try{
    setTimeout(function(){
      recordDeviceLoginEvent(String(empId || ""), cleanRole);
    }, 0);
  }catch(e){}
}
function clearLoginState(){
  try{ localStorage.removeItem("scadaLoggedIn"); }catch(e){}
  try{ localStorage.removeItem("scadaEmpId"); }catch(e){}
  try{ localStorage.removeItem("scadaUserRole"); }catch(e){}
  try{ localStorage.removeItem("scadaAdminPortalSession"); }catch(e){}
  try{ sessionStorage.removeItem("scadaLoggedIn"); }catch(e){}
  try{ sessionStorage.removeItem("scadaEmpId"); }catch(e){}
  try{ sessionStorage.removeItem("scadaUserRole"); }catch(e){}
  try{ sessionStorage.removeItem("scadaAdminPortalSession"); }catch(e){}
  try{ sessionStorage.removeItem("scadaSwControllerReloaded"); }catch(e){}
  try{
    if(document.body){
      document.body.removeAttribute("data-mobile-v2-boot");
      document.body.removeAttribute("data-mobile-v2");
      document.body.removeAttribute("data-mobile-legacy");
    }
  }catch(e){}
  try{
    document.documentElement.removeAttribute("data-scada-auth-boot");
  }catch(e){}
}

function getDeviceLoginAuditId(){
  var existing = "";
  try{ existing = String(localStorage.getItem(DEVICE_LOGIN_AUDIT_ID_KEY) || ""); }catch(e){}
  if(existing) return existing;
  var next = "";
  try{
    if(window.crypto && typeof window.crypto.randomUUID === "function"){
      next = String(window.crypto.randomUUID()).replace(/-/g, "");
    }
  }catch(e){}
  if(!next){
    next = (Date.now().toString(36) + Math.random().toString(36).slice(2, 12)).replace(/[^a-z0-9]/gi, "");
  }
  try{ localStorage.setItem(DEVICE_LOGIN_AUDIT_ID_KEY, next); }catch(e){}
  return next;
}

function getDeviceLoginPlatformLabel(){
  var nav = typeof navigator !== "undefined" ? navigator : {};
  var ua = String(nav.userAgent || "").toLowerCase();
  var platform = String((nav.userAgentData && nav.userAgentData.platform) || nav.platform || "").toLowerCase();
  if(/iphone/.test(ua)) return "iPhone";
  if(/ipad/.test(ua)) return "iPad";
  if(/android/.test(ua)) return "Android";
  if(/windows|win32|win64/.test(platform) || /windows/.test(ua)) return "Windows";
  if(/mac/.test(platform) || /mac os/.test(ua)) return "Mac";
  if(/linux/.test(platform) || /linux/.test(ua)) return "Linux";
  return "Browser";
}

function getDeviceLoginBrowserLabel(){
  var ua = String((typeof navigator !== "undefined" && navigator.userAgent) || "").toLowerCase();
  if(ua.indexOf("edg/") >= 0) return "Edge";
  if(ua.indexOf("opr/") >= 0 || ua.indexOf("opera") >= 0) return "Opera";
  if(ua.indexOf("samsungbrowser") >= 0) return "Samsung Internet";
  if(ua.indexOf("firefox") >= 0 || ua.indexOf("fxios") >= 0) return "Firefox";
  if(ua.indexOf("chrome") >= 0 || ua.indexOf("crios") >= 0) return "Chrome";
  if(ua.indexOf("safari") >= 0) return "Safari";
  return "Browser";
}

function getDeviceLoginAuditCode(deviceId){
  var raw = String(deviceId || "").replace(/[^a-z0-9]/gi, "").toUpperCase();
  if(!raw) return "UNKNOWN";
  return raw.slice(-6);
}

function buildDeviceLoginAuditPayload(empId, role){
  var cleanEmpId = String(empId || "").trim();
  if(!cleanEmpId) return null;
  var platformLabel = getDeviceLoginPlatformLabel();
  var browserLabel = getDeviceLoginBrowserLabel();
  var deviceId = getDeviceLoginAuditId();
  return {
    emp_id: cleanEmpId,
    role: String(role || "operator").toLowerCase() === "admin" ? "admin" : "operator",
    device_id: deviceId,
    device_code: getDeviceLoginAuditCode(deviceId),
    device_label: platformLabel + " " + browserLabel,
    browser_label: browserLabel,
    platform_label: platformLabel,
    logged_in_at: new Date().toISOString(),
    session_kind: "login"
  };
}

function recordDeviceLoginEvent(empId, role){
  var payload = buildDeviceLoginAuditPayload(empId, role);
  if(!payload) return Promise.resolve(false);
  return Promise.resolve()
    .then(function(){
      return scadaServerApiSendJson(DEVICE_LOGIN_AUDIT_API_PATH, "POST", payload, 10000);
    })
    .then(function(){
      return true;
    })
    .catch(function(err){
      try{ console.warn("Device login audit write failed", err); }catch(_e){}
      return false;
    });
}

function escapeDeviceLoginAuditHtml(value){
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDeviceLoginAuditTime(value){
  if(!value) return "—";
  var dt = new Date(value);
  if(isNaN(dt.getTime())) return String(value);
  try{
    return dt.toLocaleString(undefined, {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit"
    });
  }catch(e){
    return dt.toISOString();
  }
}

function setDeviceLoginModalStatus(message, tone){
  var statusEl = document.getElementById("deviceLoginStatus");
  if(!statusEl) return;
  var text = String(message || "").trim();
  statusEl.textContent = text;
  statusEl.dataset.tone = String(tone || "info");
  statusEl.style.display = text ? "block" : "none";
}

function renderDeviceLoginModal(data){
  var summaryEl = document.getElementById("deviceLoginSummary");
  var listEl = document.getElementById("deviceLoginList");
  var devices = data && Array.isArray(data.devices) ? data.devices : [];
  var uniqueDevices = Number(data && data.unique_device_count) || 0;
  var totalLogins = Number(data && data.total_logins) || 0;
  var uniqueEmployees = Number(data && data.unique_employee_count) || 0;

  if(summaryEl){
    summaryEl.innerHTML = [
      '<div class="device-login-metric"><div class="device-login-metric-label">Unique Devices</div><div class="device-login-metric-value">' + escapeDeviceLoginAuditHtml(uniqueDevices) + '</div></div>',
      '<div class="device-login-metric"><div class="device-login-metric-label">Total Logins</div><div class="device-login-metric-value">' + escapeDeviceLoginAuditHtml(totalLogins) + '</div></div>',
      '<div class="device-login-metric"><div class="device-login-metric-label">Employees</div><div class="device-login-metric-value">' + escapeDeviceLoginAuditHtml(uniqueEmployees) + '</div></div>'
    ].join("");
  }

  if(!listEl) return;
  if(!devices.length){
    listEl.innerHTML = '<div class="device-login-empty">No website logins were recorded in the last 72 hours.</div>';
    return;
  }

  listEl.innerHTML = devices.map(function(item){
    var employees = Array.isArray(item.employees) ? item.employees.filter(Boolean) : [];
    var employeeText = employees.length ? employees.join(", ") : (item.last_emp_id || "—");
    var deviceCode = item.device_code || getDeviceLoginAuditCode(item.device_id || "");
    var roleText = item.last_role ? ("Last role: " + item.last_role) : "";
    var browserText = item.browser_label || "Browser";
    var platformText = item.platform_label || "Unknown";
    return '' +
      '<div class="device-login-row">' +
        '<div class="device-login-row-head">' +
          '<div>' +
            '<div class="device-login-device">' + escapeDeviceLoginAuditHtml(item.device_label || "Unknown Device") + '</div>' +
            '<div class="device-login-meta">Device ID: ' + escapeDeviceLoginAuditHtml(deviceCode) + ' · ' + escapeDeviceLoginAuditHtml(browserText) + ' · ' + escapeDeviceLoginAuditHtml(platformText) + '</div>' +
          '</div>' +
          '<div class="device-login-badge">' + escapeDeviceLoginAuditHtml(item.login_count || 0) + ' logins</div>' +
        '</div>' +
        '<div class="device-login-meta">Employees: ' + escapeDeviceLoginAuditHtml(employeeText) + '</div>' +
        '<div class="device-login-meta">Last seen: ' + escapeDeviceLoginAuditHtml(formatDeviceLoginAuditTime(item.last_seen_at)) + (roleText ? (' · ' + escapeDeviceLoginAuditHtml(roleText)) : '') + '</div>' +
      '</div>';
  }).join("");
}

function closeDeviceLoginModal(){
  var modal = document.getElementById("deviceLoginModal");
  if(modal){
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
  }
}

function openDeviceLoginModal(){
  if(!(typeof window.isAdminModeActive === "function" && window.isAdminModeActive())){
    if(typeof showToast === "function") showToast("🔒 Admin mode required.");
    return;
  }
  var modal = document.getElementById("deviceLoginModal");
  if(!modal) return;
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  refreshDeviceLoginModal();
}

async function refreshDeviceLoginModal(){
  if(deviceLoginAuditBusy) return;
  if(!(typeof window.isAdminModeActive === "function" && window.isAdminModeActive())){
    closeDeviceLoginModal();
    if(typeof showToast === "function") showToast("🔒 Admin mode required.");
    return;
  }
  deviceLoginAuditBusy = true;
  var refreshBtn = document.getElementById("deviceLoginRefreshBtn");
  var listEl = document.getElementById("deviceLoginList");
  if(refreshBtn){
    refreshBtn.disabled = true;
    refreshBtn.textContent = "Loading...";
  }
  if(listEl){
    listEl.innerHTML = '<div class="device-login-empty">Loading recent device activity...</div>';
  }
  setDeviceLoginModalStatus("Fetching login devices from the last 72 hours...", "info");
  try{
    var data = await scadaServerApiGetJson(DEVICE_LOGIN_AUDIT_API_PATH, { hours: DEVICE_LOGIN_AUDIT_HOURS }, 12000);
    renderDeviceLoginModal(data || {});
    setDeviceLoginModalStatus("Showing login devices from the last 72 hours.", "ok");
  }catch(err){
    if(listEl){
      listEl.innerHTML = '<div class="device-login-empty">Could not load device logins right now.</div>';
    }
    setDeviceLoginModalStatus("Could not load login devices. Please try again.", "error");
    if(typeof showToast === "function") showToast("⚠ Could not load login devices.");
  }finally{
    deviceLoginAuditBusy = false;
    if(refreshBtn){
      refreshBtn.disabled = false;
      refreshBtn.textContent = "Refresh";
    }
  }
}

function primeMobileShellBootVisibility(){
  try{
    if(typeof isMobileLandingViewport === "function" && isMobileLandingViewport() && document.body){
      document.body.setAttribute("data-mobile-v2-boot", "1");
      document.body.setAttribute("data-mobile-v2", "1");
      var mobileRoot = document.getElementById("mobile-v2-root");
      if(!mobileRoot){
        mobileRoot = document.createElement("div");
        mobileRoot.id = "mobile-v2-root";
        var anchor = document.querySelector(".tab-panels");
        if(anchor && anchor.parentNode){
          anchor.parentNode.insertBefore(mobileRoot, anchor);
        }else{
          document.body.appendChild(mobileRoot);
        }
      }
      if(typeof window.scadaUpdateMobileShell === "function"){
        window.scadaUpdateMobileShell("home");
      }
    }
  }catch(e){}
}

async function sha256Hex(input){
  var raw = String(input == null ? "" : input);
  var bytes = new TextEncoder().encode(raw);
  var digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map(function(x){
    return x.toString(16).padStart(2, "0");
  }).join("");
}
function normalizeAdminAuthResponse(obj){
  if(!obj || typeof obj !== "object") return null;
  var data = (obj.data && typeof obj.data === "object") ? obj.data : obj;
  var role = String(data.role || "").toLowerCase();
  if(data.ok === true && (role === "admin" || data.isAdmin === true)){
    return { ok:true, role:"admin" };
  }
  return null;
}
async function verifyAdminPortalCredentialServer(empId, password){
  var cleanEmpId = String(empId || "").trim();
  var rawPassword = String(password == null ? "" : password);
  if(!cleanEmpId || !rawPassword) return false;
  try{
    var res = await fetchWithTimeout(ADMIN_PORTAL_AUTH_ENDPOINT, {
      method:"POST",
      cache:"no-store",
      headers:{
        "Content-Type":"application/json",
        Accept:"application/json",
        "Cache-Control":"no-cache"
      },
      body: JSON.stringify({
        empId: cleanEmpId,
        password: rawPassword
      })
    }, 8000);
    if(!res || !res.ok) return false;
    var payload = normalizeAdminAuthResponse(await res.json().catch(function(){ return null; }));
    return !!(payload && payload.ok === true && payload.role === "admin");
  }catch(e){
    return false;
  }
}

function getPasswordCandidates(pw){
  var raw = String(pw || "");
  var list = [raw, raw.trim(), raw.toLowerCase(), raw.toUpperCase(), raw.trim().toLowerCase(), raw.trim().toUpperCase()];
  var seen = {};
  var out = [];
  for(var i=0;i<list.length;i++){
    var k = list[i];
    if(seen[k]) continue;
    seen[k] = true;
    out.push(k);
  }
  return out;
}
async function login(){
  if(window._scadaLoginInFlight) return false;
  window._scadaLoginInFlight = true;

  function setLoginBusyState(busy){
    var loginBtn = document.querySelector("#loginScreen .ls-btn-login");
    if(loginBtn){
      loginBtn.disabled = !!busy;
      loginBtn.style.pointerEvents = busy ? "none" : "";
      loginBtn.style.opacity = busy ? "0.72" : "";
    }
    var bioBtn = document.getElementById("ls-biometric-btn");
    if(bioBtn){
      if(busy){
        if(!bioBtn.disabled) bioBtn.setAttribute("data-busy-temp-disabled", "1");
        bioBtn.disabled = true;
        bioBtn.style.pointerEvents = "none";
        bioBtn.style.opacity = "0.72";
      }else{
        if(bioBtn.getAttribute("data-busy-temp-disabled") === "1"){
          bioBtn.disabled = false;
          bioBtn.removeAttribute("data-busy-temp-disabled");
        }
        bioBtn.style.pointerEvents = "";
        bioBtn.style.opacity = bioBtn.disabled ? "0.6" : "1";
      }
    }
  }

  setLoginBusyState(true);
  try{
  var empId2 = document.getElementById("employeeIdInput").value.trim();
  var pw = document.getElementById("passwordInput").value;
  var err = document.getElementById("ls-error");
  if(!empId2){ err.style.display="block"; err.textContent="Please enter your Employee ID."; return false; }

  /* Primary path */
  if(typeof loginWithFolderSupport === "function") {
    try {
      await loginWithFolderSupport();
      if(isUserLoggedIn()) return true;
    } catch(e) {
      console.warn("loginWithFolderSupport failed, falling back:", e);
      if(isUserLoggedIn()) return true;
    }
  }

  /* Safe fallback: same hash logic as main login flow */
  var _h = async function(s){const b=new TextEncoder().encode(String(s||""));const d=await crypto.subtle.digest("SHA-256",b);return Array.from(new Uint8Array(d)).map(x=>x.toString(16).padStart(2,"0")).join("");};
  var _valid = (typeof getEffectivePasswordHash === "function") ? await getEffectivePasswordHash() : SCADA_PASSWORD;
  var _localDev = (typeof getLocalDevicePasswordHash === "function") ? getLocalDevicePasswordHash() : "";
  var _adminLogin = await verifyAdminPortalCredentialServer(empId2, pw);

  if(_adminLogin){
    await finishPortalLogin(empId2, "", true, err);
    return true;
  }

  var _cands = getPasswordCandidates(pw);
  var _ok = false;
  var _matched = "";
  for(var _i=0; _i<_cands.length; _i++){
    var _hash = await _h(_cands[_i]);
    if(_hash === _valid || _hash === SCADA_PASSWORD || (_localDev && _hash === _localDev)){ _ok = true; _matched = _hash; break; }

  }

  if(_ok){
    await finishPortalLogin(empId2, _matched, false, err);
    return true;
  } else {
    err.style.display="block";
    err.textContent="Incorrect password. Please try again.";
    document.getElementById("passwordInput").value="";
    document.getElementById("passwordInput").focus();
    return false;
  }
  } finally {
    window._scadaLoginInFlight = false;
    setLoginBusyState(false);
  }
}

function handleLoginEnterKey(event){
  var e = event || window.event;
  if(e && String(e.type || "").toLowerCase() !== "keydown") return true;
  if(e && e.repeat) return false;
  if(window._scadaLoginInFlight) return false;
  var key = e && e.key ? String(e.key).toLowerCase() : "";
  var code = e && typeof e.keyCode === "number" ? e.keyCode : 0;
  var which = e && typeof e.which === "number" ? e.which : 0;
  if(key === "enter" || key === "go" || code === 13 || which === 13){
    if(e && typeof e.preventDefault === "function") e.preventDefault();
    login();
    return false;
  }
  return true;
}

function toggleLoginPasswordVisibility(){
  var input = document.getElementById("passwordInput");
  var btn = document.getElementById("passwordEyeBtn");
  if(!input || !btn) return;
  var EYE_OPEN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
  var EYE_CLOSED_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18"></path><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"></path><path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a16.7 16.7 0 0 1-3.1 4.2"></path><path d="M6.2 6.2A16.7 16.7 0 0 0 2 12s3.5 7 10 7a10.8 10.8 0 0 0 5-1.2"></path></svg>';
  var show = input.type === "password";
  input.type = show ? "text" : "password";
  btn.innerHTML = show ? EYE_CLOSED_SVG : EYE_OPEN_SVG;
  btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
  btn.title = show ? "Hide password" : "Show password";
}

/* ── Mobile biometric convenience login (local credential only) ── */
var BIO_LOGIN_KEY = "scadaBiometricLogin";
function _bioIsMobile(){
  return (window.matchMedia && window.matchMedia("(max-width: 900px)").matches) ||
    (window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches);
}
function _bioAvailable(){
  return !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext);
}
function _bufToB64url(buf){
  var bytes = new Uint8Array(buf);
  var s = "";
  for(var i=0;i<bytes.length;i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
function _b64urlToBuf(s){
  var b64 = String(s||"").replace(/-/g,"+").replace(/_/g,"/");
  while(b64.length % 4) b64 += "=";
  var str = atob(b64);
  var out = new Uint8Array(str.length);
  for(var i=0;i<str.length;i++) out[i] = str.charCodeAt(i);
  return out.buffer;
}
function _bioRead(){
  try{
    var raw = localStorage.getItem(BIO_LOGIN_KEY);
    return raw ? JSON.parse(raw) : null;
  }catch(e){ return null; }
}
function _bioWrite(obj){
  try{ localStorage.setItem(BIO_LOGIN_KEY, JSON.stringify(obj||{})); }catch(e){}
}
function isBiometricAdminRecord(rec){
  return !!(rec && String(rec.role || "").toLowerCase() === "admin");
}
function updateBiometricLoginUI(){
  var btn = document.getElementById("ls-biometric-btn");
  if(!btn) return;
  if(!_bioIsMobile() || !_bioAvailable()){
    btn.style.display = "none";
    return;
  }
  var rec = _bioRead();
  var adminOnly = isBiometricAdminRecord(rec);
  btn.style.display = "flex";
  btn.disabled = !(rec && rec.credId && rec.empId) || adminOnly;
  btn.style.opacity = btn.disabled ? "0.6" : "1";
  btn.title = adminOnly
    ? "Admin sign-in requires ID and password"
    : (btn.disabled ? "Sign in once with password to enable fingerprint login" : "Use fingerprint to sign in");
}
async function enrollBiometricForEmp(empId){
  if(!_bioAvailable()) return false;
  var challenge = crypto.getRandomValues(new Uint8Array(32));
  var userId = crypto.getRandomValues(new Uint8Array(16));
  var credential = await navigator.credentials.create({
    publicKey: {
      challenge: challenge,
      rp: { name: "IOCL SCADA Local" },
      user: {
        id: userId,
        name: "EMP-" + String(empId || "").trim(),
        displayName: "IOCL EMP-" + String(empId || "").trim()
      },
      pubKeyCredParams: [{type:"public-key",alg:-7},{type:"public-key",alg:-257}],
      authenticatorSelection: { userVerification: "required", residentKey: "preferred" },
      timeout: 60000,
      attestation: "none"
    }
  });
  if(!credential || !credential.rawId) return false;
  _bioWrite({
    credId: _bufToB64url(credential.rawId),
    empId: String(empId || "").trim(),
    role: "operator",
    createdAt: new Date().toISOString()
  });
  updateBiometricLoginUI();
  return true;
}
async function maybeOfferBiometricEnrollment(empId){
  if(!_bioIsMobile() || !_bioAvailable()) return;
  var empKey = String(empId || "").trim();
  if(!empKey) return;
  if(window._scadaBioOfferInFlight) return;
  var seenKey = "scadaBioOfferShown::" + empKey;
  try{
    if(sessionStorage.getItem(seenKey) === "1") return;
    sessionStorage.setItem(seenKey, "1");
  }catch(e){}

  window._scadaBioOfferInFlight = true;
  try{
  var current = _bioRead();
  if(current && current.credId && current.empId === empKey) return;
    try{
      /* Skip the extra site-level confirm and hand off directly to the native passkey sheet. */
      var ok = await enrollBiometricForEmp(empId);
      if(ok) showToast("✅ Fingerprint login enabled on this device");
    }catch(e){
      showToast("⚠ Fingerprint setup was cancelled or failed");
    }
  } finally {
    window._scadaBioOfferInFlight = false;
  }
}
async function loginWithBiometric(){
  var err = document.getElementById("ls-error");
  var rec = _bioRead();
  if(!rec || !rec.credId || !rec.empId){
    if(err){
      err.style.display = "block";
      err.textContent = "Fingerprint login is not set. Sign in once with password first.";
    }
    return;
  }
  if(!_bioAvailable()){
    if(err){
      err.style.display = "block";
      err.textContent = "Fingerprint login is not available on this browser/device.";
    }
    return;
  }
  if(isBiometricAdminRecord(rec)){
    if(err){
      err.style.display = "block";
      err.textContent = "Admin sign-in requires ID and password.";
    }
    return;
  }
  try{
    var assertion = await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [{ type: "public-key", id: _b64urlToBuf(rec.credId) }],
        userVerification: "required",
        timeout: 60000
      }
    });
    if(!assertion || !assertion.rawId) throw new Error("Biometric failed");
    if(_bufToB64url(assertion.rawId) !== rec.credId) throw new Error("Credential mismatch");

    persistLogin(rec.empId, "operator");
    primeMobileShellBootVisibility();
    document.getElementById("loginScreen").style.display="none";
    if(err) err.style.display="none";
    setSessionIdentityLabel(rec.empId, false);
    init();
    var serverOk = await autoImportFromServer(true);
    if(!serverOk) syncHealthMarkQueued("Server unavailable · local mode");
  }catch(e){
    if(err){
      err.style.display = "block";
      err.textContent = "Fingerprint authentication failed or cancelled.";
    }
  }
}
/* ==================================================
   REFORMER HEAT MAP
================================================== */
var TEMP_ENTRY_PEEP_ROW_KEYS = ["ab-bot","cd-bot","ab-top","cd-top"];

function normalizeTempEntryPeepRowKey(raw){
  var s = String(raw == null ? "" : raw).toLowerCase().trim();
  if(!s) return "";
  s = s.replace(/[^a-z0-9]+/g, "");
  if(s === "abbot" || s === "abbottom") return "ab-bot";
  if(s === "cdbot" || s === "cdbottom") return "cd-bot";
  if(s === "abtop") return "ab-top";
  if(s === "cdtop") return "cd-top";
  return "";
}

function normalizeTempEntryPeepIndex(raw){
  var s = String(raw == null ? "" : raw).trim().toLowerCase();
  if(!s) return -1;
  if(/^\d+$/.test(s)){
    var direct = parseInt(s, 10);
    if(direct >= 1 && direct <= 15) return direct - 1;
    if(direct >= 0 && direct < 15) return direct;
  }
  var match = s.match(/(\d{1,2})$/);
  if(!match) return -1;
  var n = parseInt(match[1], 10);
  if(n >= 1 && n <= 15) return n - 1;
  if(n >= 0 && n < 15) return n;
  return -1;
}

function sanitizeTempEntryPeepRow(raw){
  if(typeof raw === "string"){
    var trimmed = raw.trim();
    if(trimmed && (trimmed.charAt(0) === "[" || trimmed.charAt(0) === "{")){
      try{
        return sanitizeTempEntryPeepRow(JSON.parse(trimmed));
      }catch(e){}
    }
  }

  var out = Array(15).fill("");
  function assignValue(idx, value){
    if(idx < 0 || idx >= 15) return;
    out[idx] = sanitizeTstValue(value);
  }

  if(Array.isArray(raw)){
    for(var i=0; i<15; i++) assignValue(i, raw[i]);
    return out;
  }

  if(raw && typeof raw === "object"){
    Object.keys(raw).forEach(function(key){
      assignValue(normalizeTempEntryPeepIndex(key), raw[key]);
    });
  }
  return out;
}

function getLegacyTempEntryPeepRow(entry, rowKey){
  if(!entry || typeof entry !== "object") return null;
  if(rowKey === "ab-bot") return entry.abBot != null ? entry.abBot : entry.abBottom;
  if(rowKey === "cd-bot") return entry.cdBot != null ? entry.cdBot : entry.cdBottom;
  if(rowKey === "ab-top") return entry.abTop;
  if(rowKey === "cd-top") return entry.cdTop;
  return null;
}

function buildSanitizedTempEntryPeepHoles(entry){
  var source = (entry && entry.peepHoles && typeof entry.peepHoles === "object") ? entry.peepHoles : {};
  var out = {};
  TEMP_ENTRY_PEEP_ROW_KEYS.forEach(function(rowKey){
    var direct = source[rowKey];
    if(direct == null){
      var sourceKeys = Object.keys(source);
      for(var i=0; i<sourceKeys.length; i++){
        if(normalizeTempEntryPeepRowKey(sourceKeys[i]) === rowKey){
          direct = source[sourceKeys[i]];
          break;
        }
      }
    }
    if(direct == null) direct = getLegacyTempEntryPeepRow(entry, rowKey);
    out[rowKey] = sanitizeTempEntryPeepRow(direct);
  });
  return out;
}

function sanitizeTempEntryRecord(entry){
  if(!entry || typeof entry !== "object") return false;
  var nextPeepHoles = buildSanitizedTempEntryPeepHoles(entry);
  var prevRaw = "";
  try{
    prevRaw = JSON.stringify(entry.peepHoles || {});
  }catch(e){}
  var nextRaw = JSON.stringify(nextPeepHoles);
  if(prevRaw === nextRaw) return false;
  entry.peepHoles = nextPeepHoles;
  return true;
}

function sanitizeTempEntriesCollection(entries){
  if(!Array.isArray(entries)) return false;
  var changed = false;
  for(var i=0; i<entries.length; i++){
    if(sanitizeTempEntryRecord(entries[i])) changed = true;
  }
  return changed;
}

function parseTempDataPeepHeader(raw){
  var text = String(raw == null ? "" : raw).toLowerCase().trim();
  if(!text) return null;
  text = text.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  var match = text.match(/^(ab|cd)\s+(bot|bottom|top)\s+(?:(?:peep ?hole|peephole|ph)\s*)?(\d{1,2})$/i);
  if(!match) return null;
  var phNum = parseInt(match[3], 10);
  if(!(phNum >= 1 && phNum <= 15)) return null;
  return {
    rowKey: match[1].toLowerCase() + "-" + (match[2].toLowerCase() === "top" ? "top" : "bot"),
    phIndex: phNum - 1
  };
}

function buildTempDataPeepColumnMap(headerRow){
  var map = {};
  var count = 0;
  var headers = Array.isArray(headerRow) ? headerRow : [];
  for(var i=0; i<headers.length; i++){
    var parsed = parseTempDataPeepHeader(headers[i]);
    if(!parsed) continue;
    var key = parsed.rowKey + ":" + parsed.phIndex;
    if(map[key] == null){
      map[key] = i;
      count++;
    }
  }
  return { map: map, count: count };
}

function getAllTempEntries(){
  try{
    var saved = localStorage.getItem("tempDataEntries");
    if(saved){
      var parsed = JSON.parse(saved) || [];
      if(Array.isArray(parsed) && sanitizeTempEntriesCollection(parsed)){
        try{ localStorage.setItem("tempDataEntries", JSON.stringify(parsed)); }catch(ignorePersistError){}
      }
      return Array.isArray(parsed) ? parsed : [];
    }
  }catch(e){}
  return [];
}

function normalizeBurnerStateSnapshotValue(raw){
  var s = String(raw == null ? "" : raw).toUpperCase().trim();
  if(s === "O" || s === "N" || s === "B" || s === "C") return s;
  return "C";
}

function sanitizeBurnerSnapshotShape(source){
  var walls = ["A","B","C","D"];
  var rowCount = 6;
  var burnerCount = 15;
  var src = source;

  if(!src || typeof src !== "object"){
    if(typeof buildDefaultData === "function"){
      try{ src = buildDefaultData(); }catch(e){ src = {}; }
    }else{
      src = {};
    }
  }

  var out = {};
  for(var wi=0; wi<walls.length; wi++){
    var wall = walls[wi];
    var srcRows = Array.isArray(src[wall]) ? src[wall] : [];
    out[wall] = [];
    for(var ri=0; ri<rowCount; ri++){
      var srcRow = Array.isArray(srcRows[ri]) ? srcRows[ri] : [];
      var row = [];
      for(var bi=0; bi<burnerCount; bi++){
        row.push(normalizeBurnerStateSnapshotValue(srcRow[bi]));
      }
      out[wall].push(row);
    }
  }
  return out;
}

function readLiveBurnerTableData(){
  try{
    if(typeof data !== "undefined" && data && typeof data === "object" && Object.keys(data).length){
      return data;
    }
  }catch(e){}
  try{
    var raw = localStorage.getItem("burnerData");
    if(raw){
      var parsed = JSON.parse(raw);
      if(parsed && typeof parsed === "object") return parsed;
    }
  }catch(e){}
  return null;
}

function captureCurrentBurnerSnapshot(){
  return sanitizeBurnerSnapshotShape(readLiveBurnerTableData());
}

function getEntryBurnerSnapshot(entry){
  if(!entry || typeof entry !== "object") return null;
  var candidates = [
    entry.burnerSnapshot,
    entry.burner_snapshot,
    entry.snapshot,
    entry.burnerSnapshotJson
  ];
  for(var i=0; i<candidates.length; i++){
    var snap = candidates[i];
    if(!snap) continue;
    if(typeof snap === "string"){
      try{ snap = JSON.parse(snap); }catch(e){ snap = null; }
    }
    if(snap && typeof snap === "object"){
      return sanitizeBurnerSnapshotShape(snap);
    }
  }
  return null;
}

function captureCurrentBurnerOpeningSnapshot(stateSource){
  var states = (stateSource && typeof stateSource === "object")
    ? stateSource
    : (typeof data === "object" ? data : null);
  try{
    return sanitizeBurnerOpeningShape(
      (burnerOpeningData && typeof burnerOpeningData === "object") ? burnerOpeningData : null,
      states
    );
  }catch(e){
    return buildDefaultBurnerOpeningData(states);
  }
}

function getEntryBurnerOpeningSnapshot(entry, stateSource){
  if(!entry || typeof entry !== "object") return null;
  var states = (stateSource && typeof stateSource === "object")
    ? stateSource
    : getEntryBurnerSnapshot(entry);
  var candidates = [
    entry.openingSnapshot,
    entry.opening_snapshot,
    entry.burnerOpeningSnapshot,
    entry.burnerOpeningSnapshotJson,
    entry.burnerOpeningData,
    entry.openingData
  ];
  for(var i=0; i<candidates.length; i++){
    var snap = candidates[i];
    if(!snap) continue;
    if(typeof snap === "string"){
      try{ snap = JSON.parse(snap); }catch(e){ snap = null; }
    }
    if(snap && typeof snap === "object"){
      return sanitizeBurnerOpeningShape(snap, states || data);
    }
  }
  return null;
}

function ensureTempEntriesHaveSnapshots(){
  if(!Array.isArray(tempDataEntries) || !tempDataEntries.length) return false;
  var fallback = captureCurrentBurnerSnapshot();
  var hasFallback = !!(fallback && typeof fallback === "object");
  var fallbackOpening = hasFallback
    ? captureCurrentBurnerOpeningSnapshot(fallback)
    : null;
  var changed = false;
  for(var i=0; i<tempDataEntries.length; i++){
    var ent = tempDataEntries[i];
    if(!ent || typeof ent !== "object") continue;
    if(sanitizeTempEntryRecord(ent)) changed = true;
    var snap = getEntryBurnerSnapshot(ent);
    var usedFallback = false;
    if(!snap && hasFallback){
      ent.burnerSnapshot = sanitizeBurnerSnapshotShape(fallback);
      snap = ent.burnerSnapshot;
      usedFallback = true;
      changed = true;
    }
    if(snap && !getEntryBurnerOpeningSnapshot(ent, snap)){
      ent.openingSnapshot = sanitizeBurnerOpeningShape(
        usedFallback && fallbackOpening
          ? fallbackOpening
          : buildDefaultBurnerOpeningData(snap),
        snap
      );
      changed = true;
    }
  }
  if(changed){
    try{ localStorage.setItem("tempDataEntries", JSON.stringify(tempDataEntries)); }catch(e){}
  }
  return changed;
}

function tempToColor(val, minT, maxT){
  /* Fixed scale: 860°C (cold) -> 1000°C (hot). Clamp out-of-range values. */
  if(val === null || isNaN(val)) return "#334155";
  var fixedMin = 860;
  var fixedMax = 1000;
  var n = Number(val);
  if(!isFinite(n)) return "#334155";
  var clamped = Math.max(fixedMin, Math.min(fixedMax, n));
  var ratio = (clamped - fixedMin) / (fixedMax - fixedMin);
  var r, g, b;
  if(ratio < 0.5){
    var t = ratio / 0.5;
    r = Math.round(22 + t*(250-22)); g = Math.round(101 + t*(204-101)); b = Math.round(52 + t*(21-52));
  } else {
    var t = (ratio - 0.5) / 0.5;
    r = Math.round(250 + t*(127-250)); g = Math.round(204 + t*(29-204)); b = Math.round(21 + t*(29-21));
  }
  return "rgb("+r+","+g+","+b+")";
}

/* Burner Icon SVG presets for heat map walls + cuboid faces */
var HM_BURNER_ICON_PRESETS = {
  flame: { label:"Classic Flame", glyph:"🔥" },
  twin:  { label:"Twin Flame",    glyph:"♨️" },
  jet:   { label:"Jet Cone",      glyph:"⚡" },
  ring:  { label:"Halo Core",     glyph:"⭕" },
  spark: { label:"Spark Tip",     glyph:"✨" },
  plume: { label:"Plume Rise",    glyph:"🌀" },
  blade: { label:"Blade Flame",   glyph:"🔺" },
  torch: { label:"Torch Stem",    glyph:"🕯️" },
  pulse: { label:"Pulse Core",    glyph:"🔆" },
  inferno:{label:"Reformer Flame",glyph:"🔥" }
};
var _hmBurnerIconSet = (function(){
  var raw = "";
  try{ raw = String(localStorage.getItem("hm-burner-icon-set") || "").toLowerCase(); }catch(e){}
  if(raw === "crystal"){
    raw = "inferno";
    try{ localStorage.setItem("hm-burner-icon-set", raw); }catch(e){}
  }
  return HM_BURNER_ICON_PRESETS[raw] ? raw : "inferno";
})();

function getHeatMapBurnerIconSet(){
  if(!HM_BURNER_ICON_PRESETS[_hmBurnerIconSet]) _hmBurnerIconSet = "inferno";
  return _hmBurnerIconSet;
}

function getHeatMapBurnerIconPreset(key){
  return HM_BURNER_ICON_PRESETS[key] || HM_BURNER_ICON_PRESETS.inferno;
}

function buildHeatMapActiveBurnerSvg(iconSet, c){
  var setKey = HM_BURNER_ICON_PRESETS[iconSet] ? iconSet : "inferno";
  if(setKey === "twin"){
    return '<svg width="20" height="28" viewBox="0 0 20 28" xmlns="http://www.w3.org/2000/svg">'
      + '<path d="M7.2 4.5 C5.7 7 4.7 8.8 5 11 C5.3 12.8 7.2 14 7.2 14 C7.2 14 9.1 12.8 9.4 11 C9.7 8.9 8.7 7.1 7.2 4.5Z" fill="'+c.flame+'" opacity="0.9"/>'
      + '<path d="M12.8 4.5 C11.3 7.1 10.3 8.9 10.6 11 C10.9 12.8 12.8 14 12.8 14 C12.8 14 14.7 12.8 15 11 C15.3 8.8 14.3 7 12.8 4.5Z" fill="'+c.flame+'" opacity="0.9"/>'
      + '<circle cx="7.2" cy="10.2" r="1.5" fill="'+c.core+'" opacity="0.85"/>'
      + '<circle cx="12.8" cy="10.2" r="1.5" fill="'+c.core+'" opacity="0.85"/>'
      + '<rect x="8" y="14.5" width="4" height="7" rx="2" fill="'+c.stem+'" opacity="0.65"/>'
      + '<rect x="4" y="22" width="12" height="3" rx="1.5" fill="#1a2a3a"/>'
      + '</svg>';
  }
  if(setKey === "jet"){
    return '<svg width="20" height="28" viewBox="0 0 20 28" xmlns="http://www.w3.org/2000/svg">'
      + '<path d="M10 2 L14.3 11.8 L10 18 L5.7 11.8 Z" fill="'+c.flame+'" opacity="0.92"/>'
      + '<path d="M10 5.3 L12.4 11.3 L10 14.8 L7.6 11.3 Z" fill="'+c.core+'" opacity="0.88"/>'
      + '<circle cx="10" cy="10.8" r="1.4" fill="'+c.inner+'" opacity="0.65"/>'
      + '<rect x="8.4" y="18" width="3.2" height="4.8" rx="1.6" fill="'+c.stem+'" opacity="0.68"/>'
      + '<rect x="4" y="22.2" width="12" height="2.8" rx="1.4" fill="#1a2a3a"/>'
      + '</svg>';
  }
  if(setKey === "ring"){
    return '<svg width="20" height="28" viewBox="0 0 20 28" xmlns="http://www.w3.org/2000/svg">'
      + '<ellipse cx="10" cy="10" rx="5.2" ry="6.2" fill="none" stroke="'+c.flame+'" stroke-width="2.6" opacity="0.9"/>'
      + '<ellipse cx="10" cy="10" rx="2.4" ry="3.1" fill="'+c.core+'" opacity="0.72"/>'
      + '<ellipse cx="10" cy="10" rx="1.3" ry="1.7" fill="'+c.inner+'" opacity="0.62"/>'
      + '<rect x="8.4" y="16.4" width="3.2" height="6.2" rx="1.6" fill="'+c.stem+'" opacity="0.64"/>'
      + '<rect x="4" y="22.3" width="12" height="2.8" rx="1.4" fill="#1a2a3a"/>'
      + '</svg>';
  }
  if(setKey === "spark"){
    return '<svg width="20" height="28" viewBox="0 0 20 28" xmlns="http://www.w3.org/2000/svg">'
      + '<path d="M10 2 L11.3 7.2 L16.3 8.6 L11.8 11.3 L12.8 16.4 L10 13.1 L7.2 16.4 L8.2 11.3 L3.7 8.6 L8.7 7.2 Z" fill="'+c.flame+'" opacity="0.9"/>'
      + '<circle cx="10" cy="9.2" r="2.1" fill="'+c.core+'" opacity="0.78"/>'
      + '<circle cx="10" cy="9.2" r="1.1" fill="'+c.inner+'" opacity="0.62"/>'
      + '<rect x="8.6" y="16.6" width="2.8" height="5.8" rx="1.4" fill="'+c.stem+'" opacity="0.66"/>'
      + '<rect x="4" y="22.4" width="12" height="2.6" rx="1.3" fill="#1a2a3a"/>'
      + '</svg>';
  }
  if(setKey === "plume"){
    return '<svg width="20" height="28" viewBox="0 0 20 28" xmlns="http://www.w3.org/2000/svg">'
      + '<path d="M10 2 C6 4.5 4.3 8.5 5.5 12 C6.4 14.6 9.4 15.8 10 16 C10.7 15.8 13.6 14.6 14.5 12 C15.7 8.4 14 4.5 10 2Z" fill="'+c.flame+'" opacity="0.9"/>'
      + '<path d="M9.8 5.2 C7.9 7 7 9.3 7.5 11.2 C7.9 12.7 9.4 13.6 10 13.8 C10.6 13.6 12.1 12.7 12.5 11.2 C13 9.2 12.1 7 9.8 5.2Z" fill="'+c.core+'" opacity="0.82"/>'
      + '<ellipse cx="10" cy="10.2" rx="1.4" ry="2.2" fill="'+c.inner+'" opacity="0.58"/>'
      + '<rect x="8.4" y="16.6" width="3.2" height="5.8" rx="1.6" fill="'+c.stem+'" opacity="0.62"/>'
      + '<rect x="4" y="22.3" width="12" height="2.8" rx="1.4" fill="#1a2a3a"/>'
      + '</svg>';
  }
  if(setKey === "blade"){
    return '<svg width="20" height="28" viewBox="0 0 20 28" xmlns="http://www.w3.org/2000/svg">'
      + '<path d="M10 2 L14.8 13.3 L10 18.2 L5.2 13.3 Z" fill="'+c.flame+'" opacity="0.92"/>'
      + '<path d="M10 4.8 L12.6 12.4 L10 15.2 L7.4 12.4 Z" fill="'+c.core+'" opacity="0.84"/>'
      + '<path d="M10 7.1 L11.1 11.2 L10 12.4 L8.9 11.2 Z" fill="'+c.inner+'" opacity="0.64"/>'
      + '<rect x="8.6" y="18.1" width="2.8" height="4.5" rx="1.4" fill="'+c.stem+'" opacity="0.66"/>'
      + '<rect x="4" y="22.4" width="12" height="2.6" rx="1.3" fill="#1a2a3a"/>'
      + '</svg>';
  }
  if(setKey === "torch"){
    return '<svg width="20" height="28" viewBox="0 0 20 28" xmlns="http://www.w3.org/2000/svg">'
      + '<path d="M10 3 C7.6 5.3 6.3 8 6.6 10.6 C6.9 13.4 9.2 15.3 10 15.8 C10.8 15.3 13.1 13.4 13.4 10.6 C13.7 8 12.4 5.3 10 3Z" fill="'+c.flame+'" opacity="0.9"/>'
      + '<path d="M10 6 C8.7 7.3 8 8.8 8.1 10.2 C8.2 11.6 9.3 12.7 10 13 C10.7 12.7 11.8 11.6 11.9 10.2 C12 8.8 11.3 7.3 10 6Z" fill="'+c.core+'" opacity="0.82"/>'
      + '<circle cx="10" cy="9.7" r="1.2" fill="'+c.inner+'" opacity="0.6"/>'
      + '<rect x="8.3" y="15.2" width="3.4" height="7.2" rx="1.2" fill="'+c.stem+'" opacity="0.72"/>'
      + '<rect x="4.2" y="22.1" width="11.6" height="3" rx="1.4" fill="#1a2a3a"/>'
      + '</svg>';
  }
  if(setKey === "pulse"){
    return '<svg width="20" height="28" viewBox="0 0 20 28" xmlns="http://www.w3.org/2000/svg">'
      + '<circle cx="10" cy="10.2" r="5.2" fill="'+c.flame+'" opacity="0.48"/>'
      + '<circle cx="10" cy="10.2" r="3.4" fill="'+c.core+'" opacity="0.74"/>'
      + '<circle cx="10" cy="10.2" r="1.7" fill="'+c.inner+'" opacity="0.72"/>'
      + '<path d="M5.6 10.2 H7.8 L8.8 8.6 L10.1 11.6 L11.2 9.8 H14.4" fill="none" stroke="'+c.inner+'" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" opacity="0.84"/>'
      + '<rect x="8.5" y="16.2" width="3" height="6" rx="1.5" fill="'+c.stem+'" opacity="0.62"/>'
      + '<rect x="4" y="22.3" width="12" height="2.8" rx="1.4" fill="#1a2a3a"/>'
      + '</svg>';
  }
  if(setKey === "inferno"){
    return '<svg width="20" height="28" viewBox="0 0 20 28" xmlns="http://www.w3.org/2000/svg">'
      + '<path d="M10 1.4 C8.7 4.4 7.1 5.5 5.9 7.9 C4.4 10.8 4.2 14.9 6.2 17.3 C7.8 19.2 9.5 19.8 10 20 C10.5 19.8 12.2 19.2 13.8 17.3 C15.8 14.9 15.6 10.8 14.1 7.9 C12.9 5.5 11.3 4.4 10 1.4Z" fill="'+c.flame+'" opacity="0.96"/>'
      + '<path d="M6.3 8.7 C6 10.7 6.6 12.8 7.8 14.3 C8.7 15.4 9.6 15.9 10 16 C10.4 15.9 11.3 15.4 12.2 14.3 C13.4 12.8 14 10.7 13.7 8.7 C13 7 11.5 5.8 10 4.2 C8.5 5.8 7 7 6.3 8.7Z" fill="'+c.core+'" opacity="0.9"/>'
      + '<path d="M10 7 C8.9 8.4 8.4 9.8 8.6 11.2 C8.8 12.4 9.5 13.3 10 13.7 C10.5 13.3 11.2 12.4 11.4 11.2 C11.6 9.8 11.1 8.4 10 7Z" fill="'+c.inner+'" opacity="0.86"/>'
      + '<path d="M5.9 12.4 C4.5 11.8 3.7 10.6 3.6 8.8 C3.5 7.3 4.1 5.7 5.3 4.5 C5 6 5.2 7.7 5.9 9 C6.4 9.9 6.6 11.1 5.9 12.4Z" fill="'+c.stem+'" opacity="0.74"/>'
      + '<path d="M14.1 12.4 C15.5 11.8 16.3 10.6 16.4 8.8 C16.5 7.3 15.9 5.7 14.7 4.5 C15 6 14.8 7.7 14.1 9 C13.6 9.9 13.4 11.1 14.1 12.4Z" fill="'+c.stem+'" opacity="0.74"/>'
      + '<rect x="8.4" y="19.4" width="3.2" height="3" rx="1.5" fill="'+c.stem+'" opacity="0.72"/>'
      + '<rect x="4" y="22.4" width="12" height="2.6" rx="1.3" fill="#1a2a3a"/>'
      + '</svg>';
  }
  return '<svg width="20" height="28" viewBox="0 0 20 28" xmlns="http://www.w3.org/2000/svg">'
    + '<path d="M10 1 C7 5 4.5 9 5 13.5 C5.5 16.5 10 18 10 18 C10 18 14.5 16.5 15 13.5 C15.5 9 13 5 10 1Z" fill="'+c.flame+'" opacity="0.92"/>'
    + '<path d="M10 5 C8.5 7.5 7 10 7.2 12.5 C7.5 14.5 10 15.5 10 15.5 C10 15.5 12.5 14.5 12.8 12.5 C13 10 11.5 7.5 10 5Z" fill="'+c.core+'" opacity="0.85"/>'
    + '<ellipse cx="10" cy="11.5" rx="2" ry="3" fill="'+c.inner+'" opacity="0.5"/>'
    + '<rect x="8.5" y="17" width="3" height="6" rx="1.5" fill="'+c.stem+'" opacity="0.55"/>'
    + '<rect x="4" y="22" width="12" height="3" rx="1.5" fill="#1a2a3a"/>'
    + '</svg>';
}

function burnerIconHTML(state, tip, burnerNum, cleanedDate){
  var s = (state||"C").toUpperCase();
  var cleaned = !!String(cleanedDate || "").trim();
  var cleanTitle = cleaned ? ("Cleaned: " + formatYMDToDisplay(cleanedDate)) : "Not cleaned";
  var cleanClass = cleaned ? "hm-clean-dot hm-clean-yes" : "hm-clean-dot hm-clean-no";
  var finalTip = tip + " | " + cleanTitle;
  if(s === "C"){
    return '<div class="hm-burner-wrap" title="'+finalTip+'">'
      + '<svg width="20" height="28" viewBox="0 0 20 28" xmlns="http://www.w3.org/2000/svg">'
      + '<rect x="7" y="15" width="6" height="9" rx="2" fill="#2d3f55"/>'
      + '<rect x="5" y="23" width="10" height="3" rx="1.5" fill="#1e293b"/>'
      + '<rect x="3" y="12" width="14" height="4" rx="2" fill="#3a5068"/>'
      + '</svg><span class="'+cleanClass+'" aria-hidden="true"></span></div>';
  }
  var colors = {
    "O": {flame:"#16a34a", core:"#86efac", inner:"#dcfce7", stem:"#15803d"},
    "N": {flame:"#d97706", core:"#fcd34d", inner:"#fef9c3", stem:"#b45309"},
    "B": {flame:"#2563eb", core:"#93c5fd", inner:"#dbeafe", stem:"#1d4ed8"}
  };
  var c = colors[s] || colors["N"];
  var iconSet = getHeatMapBurnerIconSet();
  return '<div class="hm-burner-wrap hm-flame hm-flame-'+s+'" title="'+finalTip+'">'
    + buildHeatMapActiveBurnerSvg(iconSet, c)
    + '<span class="'+cleanClass+'" aria-hidden="true"></span>'
    + '</div>';
}

function buildWallHTML(wallName, peepBotVals, peepTopVals, wallData){
  var rows = wallData || null;
  var cleaningView = (typeof getMergedCleaningLog === "function") ? getMergedCleaningLog() : loadCleaningLog();
  var wallCleaning = (cleaningView && cleaningView[wallName]) ? cleaningView[wallName] : {};

  function calcRange(vals){
    var nums = vals.filter(function(v){ return v !== "" && v !== null && !isNaN(Number(v)); }).map(Number);
    if(!nums.length) return {min:860, max:1000, hasData:false};
    return {min:860, max:1000, hasData:true};
  }
  var botRange = calcRange(peepBotVals);
  var topRange = calcRange(peepTopVals);

  /* Count burner states per row */
  function countStates(rowData){
    var counts = {O:0, N:0, B:0, C:0};
    if(!rowData) return counts;
    for(var ci = 0; ci < 15; ci++){
      var s = (rowData[ci] || "C").toUpperCase();
      if(counts.hasOwnProperty(s)) counts[s]++;
      else counts["C"]++;
    }
    return counts;
  }

  function buildStateBadges(counts){
    var html = '<div class="hm-row-data-strip">';
    var stateOrder = ["O","N","B","C"];
    var stateLabels = {O:"O", N:"N", B:"B", C:"C"};
    for(var si=0; si<stateOrder.length; si++){
      var s = stateOrder[si];
      if(counts[s] > 0){
        html += '<span class="hm-row-data-badge hm-row-data-badge-'+s+'">'+counts[s]+stateLabels[s]+'</span>';
      }
    }
    html += '</div>';
    return html;
  }

  var html = '<div class="hm-wall-card">';
  html += '<div class="hm-wall-header"><span class="hm-wall-title">WALL ' + wallName + '</span><span class="hm-wall-meta">6 rows × 15 burners</span></div>';
  html += '<div class="hm-body">';

  /* Burner number header row */
  html += '<div class="hm-row-wrap" style="margin-bottom:2px;">'
    + '<div class="hm-row-label" style="color:transparent;">—</div>'
    + '<div class="hm-burner-nums">';
  for(var bn = 1; bn <= 15; bn++){
    html += '<div class="hm-bnum">B'+bn+'</div>';
  }
  html += '</div><div class="hm-row-data-strip" style="visibility:hidden;"><span class="hm-row-data-badge">—</span></div></div>';

  for(var ri = 5; ri >= 0; ri--){
    var displayRowNum = ri + 1;
    var rowData = rows ? rows[ri] : null;
    var counts = countStates(rowData);

    html += '<div class="hm-row-wrap">'
      + '<div class="hm-row-label">ROW ' + displayRowNum + '</div>'
      + '<div class="hm-burners-line">';
    for(var ci = 0; ci < 15; ci++){
      var state = rowData ? (rowData[ci] || "C") : "C";
      var key = "R" + displayRowNum + "B" + (ci+1);
      var cleanedDate = wallCleaning[key] || "";
      var tip = "Wall " + wallName + " R" + displayRowNum + " B" + (ci+1) + " [" + state + "]";
      html += burnerIconHTML(state, tip, ci+1, cleanedDate);
    }
    html += '</div>'
      + buildStateBadges(counts)
      + '</div>';

    if(ri === 1) html += buildPeepLine(peepBotVals, botRange, "PH TST");
    if(ri === 3) html += buildPeepLine(peepTopVals, topRange, "PH TST");
  }
  html += '</div></div>';
  return html;
}

function buildPeepLine(vals, range, label){
  /* Build a continuous gradient bar for the peep hole row */
  var numericVals = [];
  var positions = [];
  var trackSlots = 15;
  for(var ph = 0; ph < 15; ph++){
    var val = vals[ph];
    var numVal = (val !== "" && val !== null && val !== undefined && !isNaN(Number(val))) ? Number(val) : null;
    numericVals.push(numVal);
    if(numVal !== null){
      /* Align markers to burner column centers (B1..B15). */
      positions.push({idx: ph, val: numVal, pct: ((ph + 0.5) / trackSlots * 100)});
    }
  }

  /* No data fallback */
  if(!range.hasData || positions.length === 0){
    var html = '<div class="hm-peep-gradient-wrap">';
    html += '<div class="hm-peep-label">' + label + '</div>';
    html += '<div class="hm-peep-gradient-bar-wrap">';
    html += '<div class="hm-peep-gradient-bar" style="background:#1a2235;"></div>';
    html += '</div>';
    html += '<div class="hm-peep-range" style="color:#64748b;">No data</div>';
    html += '</div>';
    return html;
  }

  /* Build CSS linear-gradient stops from temperature values */
  var gradientStops = [];
  for(var i = 0; i < positions.length; i++){
    var col = tempToColor(positions[i].val, range.min, range.max);
    gradientStops.push(col + " " + positions[i].pct.toFixed(1) + "%");
  }
  /* Extend gradient to edges if first/last aren't at 0%/100% */
  if(positions[0].pct > 0){
    var firstCol = tempToColor(positions[0].val, range.min, range.max);
    gradientStops.unshift(firstCol + " 0%");
  }
  if(positions[positions.length-1].pct < 100){
    var lastCol = tempToColor(positions[positions.length-1].val, range.min, range.max);
    gradientStops.push(lastCol + " 100%");
  }
  var gradientCSS = "linear-gradient(to right," + gradientStops.join(",") + ")";

  var html = '<div class="hm-peep-gradient-wrap">';
  html += '<div class="hm-peep-label">' + label + '</div>';
  html += '<div class="hm-peep-gradient-bar-wrap">';
  html += '<div class="hm-peep-gradient-bar" style="background:' + gradientCSS + ';box-shadow:0 0 12px rgba(0,0,0,0.5),0 0 20px ' + tempToColor((range.min+range.max)/2, range.min, range.max) + '33;"></div>';

  /* Overlay dots + temperature labels at each peep hole with data */
  for(var i = 0; i < positions.length; i++){
    var p = positions[i];
    var dotCol = tempToColor(p.val, range.min, range.max);
    var leftPct = p.pct.toFixed(2);
    /* Peep hole marker line */
    html += '<div class="hm-peep-marker" style="left:' + leftPct + '%;"></div>';
    /* Dot with tooltip */
    html += '<div class="hm-peep-dot" style="left:' + leftPct + '%;background:' + dotCol + ';" title="PH' + (p.idx+1) + ': ' + p.val + '°C"></div>';
    /* Temperature label above: show all available PH values (1..15) */
    html += '<div class="hm-peep-temp-label" style="left:' + leftPct + '%;">' + p.val + '°</div>';
  }

  html += '</div>';
  html += '<div class="hm-peep-range">' + range.min + '–' + range.max + '°C</div>';
  html += '</div>';
  return html;
}

/* Keep the latest parsed heatmap data so wall-button clicks can switch instantly
   without re-running the full render pipeline. */
window._hmRenderSnapshot = null;

function clearHeatMapPanelContent(){
  var panelIds = ["A","B","C","D"];
  for(var i=0; i<panelIds.length; i++){
    var p = document.getElementById("hm-wall-panel-" + panelIds[i]);
    if(p) p.innerHTML = "";
  }
  var ab = document.getElementById("hm-side-ab");
  var cd = document.getElementById("hm-side-cd");
  if(ab) ab.innerHTML = "";
  if(cd) cd.innerHTML = "";
}

function buildHeatMapPanelForWall(wall){
  var s = window._hmRenderSnapshot;
  if(!s || !wall) return;

  var hmData = s.hmData || {};
  var abBot = s.abBot || Array(15).fill("");
  var abTop = s.abTop || Array(15).fill("");
  var cdBot = s.cdBot || Array(15).fill("");
  var cdTop = s.cdTop || Array(15).fill("");

  if(wall === "A"){
    var wallPanelA = document.getElementById("hm-wall-panel-A");
    if(wallPanelA) wallPanelA.innerHTML = '<div class="hm-mobile-scroll">' + buildWallHTML("A", abBot, abTop, hmData["A"]) + '</div>';
    return;
  }
  if(wall === "B"){
    var wallPanelB = document.getElementById("hm-wall-panel-B");
    if(wallPanelB) wallPanelB.innerHTML = '<div class="hm-mobile-scroll">' + buildWallHTML("B", abBot, abTop, hmData["B"]) + '</div>';
    return;
  }
  if(wall === "C"){
    var wallPanelC = document.getElementById("hm-wall-panel-C");
    if(wallPanelC) wallPanelC.innerHTML = '<div class="hm-mobile-scroll">' + buildWallHTML("C", cdBot, cdTop, hmData["C"]) + '</div>';
    return;
  }
  if(wall === "D"){
    var wallPanelD = document.getElementById("hm-wall-panel-D");
    if(wallPanelD) wallPanelD.innerHTML = '<div class="hm-mobile-scroll">' + buildWallHTML("D", cdBot, cdTop, hmData["D"]) + '</div>';
    return;
  }
  if(wall === "ALL"){
    var abSideDiv = document.getElementById("hm-side-ab");
    var cdSideDiv = document.getElementById("hm-side-cd");
    if(abSideDiv){
      abSideDiv.innerHTML = '<div class="hm-mobile-scroll">' + buildWallHTML("A", abBot, abTop, hmData["A"]) + '</div>'
        + '<div class="hm-mobile-scroll">' + buildWallHTML("B", abBot, abTop, hmData["B"]) + '</div>';
    }
    if(cdSideDiv){
      cdSideDiv.innerHTML = '<div class="hm-mobile-scroll">' + buildWallHTML("C", cdBot, cdTop, hmData["C"]) + '</div>'
        + '<div class="hm-mobile-scroll">' + buildWallHTML("D", cdBot, cdTop, hmData["D"]) + '</div>';
    }
  }
}

function ensureHeatMapWallBuilt(wall){
  if(!wall) return;
  if(wall === "ALL"){
    var ab = document.getElementById("hm-side-ab");
    var cd = document.getElementById("hm-side-cd");
    var hasAll = !!(ab && cd && ab.innerHTML && cd.innerHTML && ab.innerHTML.trim() && cd.innerHTML.trim());
    if(!hasAll) buildHeatMapPanelForWall("ALL");
    return;
  }
  var panel = document.getElementById("hm-wall-panel-" + wall);
  var hasContent = !!(panel && panel.innerHTML && panel.innerHTML.trim());
  if(!hasContent) buildHeatMapPanelForWall(wall);
}

function getHeatMapEntryDateKey(rawDt){
  var s = String(rawDt || "").trim();
  if(!s) return "";
  var m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if(m && m[1]) return m[1];
  var d = new Date(s);
  if(isFinite(d.getTime())) return d.toISOString().slice(0, 10);
  return s;
}

function resolveHeatMapEntryByDateValue(filteredEntries, dateVal){
  var list = Array.isArray(filteredEntries) ? filteredEntries : [];
  var val = String(dateVal || "").trim();
  if(!val || val === "latest") return list.length ? list[0] : null;
  if(/^d:/.test(val)) val = val.slice(2);
  for(var i=0; i<list.length; i++){
    if(getHeatMapEntryDateKey(list[i] ? list[i].dt : "") === val) return list[i];
  }
  return null;
}

function hmCountStatesForWalls(hmData, wallKeys){
  var counts = {O:0,N:0,B:0,C:0};
  if(!hmData || typeof hmData !== "object" || !Array.isArray(wallKeys)) return counts;
  for(var wi=0; wi<wallKeys.length; wi++){
    var rows = hmData[wallKeys[wi]];
    if(!rows || !Array.isArray(rows)) continue;
    for(var ri=0; ri<rows.length; ri++){
      var row = rows[ri];
      if(!row || !Array.isArray(row)) continue;
      for(var ci=0; ci<row.length; ci++){
        var s = String(row[ci] || "C").toUpperCase();
        if(s !== "O" && s !== "N" && s !== "B") s = "C";
        counts[s] += 1;
      }
    }
  }
  return counts;
}

function hmAverageTempInfo(valsA, valsB){
  var nums = hmToNumericTemps((valsA || []).concat(valsB || []));
  if(!nums.length){
    return { text:"PH Avg --", chipClass:"cb-kpi-temp-none", sceneClass:"cb-scene-none" };
  }
  var sum = 0;
  for(var i=0; i<nums.length; i++) sum += nums[i];
  var avg = Math.round(sum / nums.length);
  if(avg < 910){
    return { text:"❄ PH Avg " + avg + "°C", chipClass:"cb-kpi-temp-cool", sceneClass:"cb-scene-cool" };
  }
  var _lim = (typeof window.tstLimit === "function" ? window.tstLimit() : 970);
  if(avg > _lim){
    return { text:"🔥 PH Avg " + avg + "°C", chipClass:"cb-kpi-temp-hot", sceneClass:"cb-scene-hot" };
  }
  return { text:"✅ PH Avg " + avg + "°C", chipClass:"cb-kpi-temp-ok", sceneClass:"cb-scene-ok" };
}

function updateHeatMapCuboidKpiCards(hmData, abBot, abTop, cdBot, cdTop){
  function setText(id, val){
    var el = document.getElementById(id);
    if(el) el.textContent = String(val);
  }
  function setTempVisual(chipId, sceneId, info){
    var chip = document.getElementById(chipId);
    var scene = document.getElementById(sceneId);
    if(chip){
      chip.textContent = info && info.text ? info.text : "PH Avg --";
      chip.classList.remove("cb-kpi-temp-cool","cb-kpi-temp-ok","cb-kpi-temp-hot","cb-kpi-temp-none");
      chip.classList.add(info && info.chipClass ? info.chipClass : "cb-kpi-temp-none");
    }
    if(scene){
      scene.classList.remove("cb-scene-cool","cb-scene-ok","cb-scene-hot","cb-scene-none");
      if(info && info.sceneClass) scene.classList.add(info.sceneClass);
    }
  }
  var ab = hmCountStatesForWalls(hmData, ["A","B"]);
  var cd = hmCountStatesForWalls(hmData, ["C","D"]);

  setText("cb-ab-o", ab.O);
  setText("cb-ab-n", ab.N);
  setText("cb-ab-b", ab.B);
  setText("cb-ab-c", ab.C);
  setText("cb-cd-o", cd.O);
  setText("cb-cd-n", cd.N);
  setText("cb-cd-b", cd.B);
  setText("cb-cd-c", cd.C);

  setTempVisual("cb-ab-temp", "ab-scene", hmAverageTempInfo(abBot, abTop));
  setTempVisual("cb-cd-temp", "cd-scene", hmAverageTempInfo(cdBot, cdTop));
}

function renderHeatMap(){
  /* ── Self-contained burner data loading ── */
  /* Read burner data DIRECTLY from localStorage, bypassing loadData() entirely */
  var hmData = null;
  var heatMapUiEnabled = (typeof isHeatMapTabEnabled === "function") ? isHeatMapTabEnabled() : false;

  try {
    var raw = localStorage.getItem("burnerData");
    if(raw) hmData = JSON.parse(raw);
  } catch(e){ hmData = null; }

  /* Check if loaded data has any active (non-capped) burners */
  var hasActive = false;
  if(hmData && typeof hmData === 'object'){
    var wKeys = Object.keys(hmData);
    for(var wi=0; wi<wKeys.length && !hasActive; wi++){
      var wRows = hmData[wKeys[wi]];
      if(!wRows || !Array.isArray(wRows)) continue;
      for(var ri=0; ri<wRows.length && !hasActive; ri++){
        if(!wRows[ri] || !Array.isArray(wRows[ri])) continue;
        for(var ci=0; ci<wRows[ri].length; ci++){
          var sv = String(wRows[ri][ci]||"").toUpperCase();
          if(sv==="O"||sv==="N"||sv==="B"){ hasActive=true; break; }
        }
      }
    }
  }

  /* If no active burners or no data, build realistic defaults inline */
  if(!hasActive){
    var defaultPatterns = [
      ["N","O","N","B","N","O","N","O","B","N","O","N","O","N","O"],
      ["O","N","O","N","O","B","O","N","O","N","B","O","N","O","N"],
      ["B","N","O","N","N","O","N","O","N","O","N","O","B","N","O"],
      ["N","O","B","O","N","O","N","B","O","N","O","N","O","O","N"],
      ["O","N","N","O","B","N","O","N","O","B","N","O","N","N","O"],
      ["N","B","O","N","O","N","O","N","B","O","N","O","N","O","N"]
    ];
    hmData = {};
    var wn = ["A","B","C","D"];
    for(var wi=0; wi<wn.length; wi++){
      hmData[wn[wi]] = [];
      for(var ri=0; ri<6; ri++){
        hmData[wn[wi]].push(defaultPatterns[(ri+wi) % defaultPatterns.length].slice());
      }
    }
    /* Also fix the global and persist so other tabs work too */
    try{
      data = hmData;
      burnerOpeningData = sanitizeBurnerOpeningShape(burnerOpeningData, data);
      reconcileBurnerStateOpeningStores(true);
      hmData = sanitizeBurnerSnapshotShape(data);
    }catch(e){}
  } else {
    /* Sync to global for other features */
    try{
      data = hmData;
      burnerOpeningData = sanitizeBurnerOpeningShape(burnerOpeningData, data);
      reconcileBurnerStateOpeningStores(true);
      hmData = sanitizeBurnerSnapshotShape(data);
    }catch(e){}
  }

  var shiftSel = document.getElementById("hm-shift-select");
  var selectedShift = shiftSel ? shiftSel.value : "All";

  /* ── Filter by selected shift, then optional selected date ── */
  var allEntries = getAllTempEntries();
  var filteredEntries = allEntries;
  if(selectedShift && selectedShift !== "All"){
    filteredEntries = allEntries.filter(function(e){ return e.shift === selectedShift; });
  }
  var dateInput = document.getElementById("hm-date-input");
  var selectedDate = dateInput ? String(dateInput.value || "").trim() : "";
  if(dateInput){
    var todayIso = new Date().toISOString().slice(0, 10);
    dateInput.max = todayIso;
    if(selectedDate && selectedDate > todayIso){
      dateInput.value = todayIso;
      selectedDate = todayIso;
    }
  }

  /* ── Pick entry by chosen date (or latest if date blank) ── */
  var entry = resolveHeatMapEntryByDateValue(filteredEntries, selectedDate || "latest");

  function getPH(e, key){
    if(!e || !e.peepHoles || !e.peepHoles[key]) return Array(15).fill("");
    return e.peepHoles[key];
  }
  var abBot = getPH(entry, "ab-bot");
  var abTop = getPH(entry, "ab-top");
  var cdBot = getPH(entry, "cd-bot");
  var cdTop = getPH(entry, "cd-top");
  updateHeatMapCuboidKpiCards(hmData, abBot, abTop, cdBot, cdTop);

  /* ── Prominent shift/data status banner ── */
  var tsBadgeEl = document.getElementById("hm-ts-badge");
  var shiftBannerEl = document.getElementById("hm-shift-banner");
  var isLightTheme = !!(document.body && document.body.classList.contains("light-theme"));

  var shiftColors  = {Morning:"#34d399", Evening:"#fb923c", Night:"#818cf8"};
  var shiftIcons   = {Morning:"🌅", Evening:"🌆", Night:"🌙"};
  var shiftBg      = {Morning:"rgba(52,211,153,0.12)", Evening:"rgba(251,146,60,0.12)", Night:"rgba(129,140,248,0.12)"};
  var shiftBorder  = {Morning:"rgba(52,211,153,0.35)", Evening:"rgba(251,146,60,0.35)", Night:"rgba(129,140,248,0.35)"};

  var dateVal = selectedDate || "latest";
  var noDataMsg = "";
  if(selectedDate){
    noDataMsg = (selectedShift === "All")
      ? ("No temp data for " + selectedDate)
      : ("No " + selectedShift + " shift data for " + selectedDate);
  }else{
    noDataMsg = (selectedShift === "All")
      ? "No temp data saved"
      : ("No " + selectedShift + " shift data");
  }

  if(entry){
    var sc   = shiftColors[entry.shift]  || "#7ec8f0";
    var icon = shiftIcons[entry.shift]   || "📋";
    var bg   = shiftBg[entry.shift]      || "rgba(126,200,240,0.1)";
    var bdr  = shiftBorder[entry.shift]  || "rgba(126,200,240,0.3)";
    var bannerBg = isLightTheme
      ? "linear-gradient(180deg,rgba(255,255,255,0.96),rgba(237,244,251,0.95))"
      : bg;
    var labelColor = isLightTheme ? "#64748b" : "#94a3b8";
    var dateColor = isLightTheme ? "#334155" : "#e2e8f0";
    var dividerColor = isLightTheme ? "rgba(129,140,248,0.24)" : bdr;

    /* small badge in header */
    if(tsBadgeEl){
      tsBadgeEl.innerHTML = '<span style="color:'+(isLightTheme ? "#64748b" : "#94a3b8")+';">Data:</span> <b style="color:'+(isLightTheme ? "#0f172a" : "#e2e8f0")+';">'+entry.dt+'</b>';
      tsBadgeEl.style.borderColor = bdr;
    }

    /* inline compact banner beside shift buttons */
    if(shiftBannerEl){
      shiftBannerEl.style.display = "flex";
      shiftBannerEl.style.background = bannerBg;
      shiftBannerEl.style.borderColor = bdr;
      shiftBannerEl.innerHTML =
        '<span style="font-size:14px;">'+icon+'</span>'
        +'<span class="hm-shift-banner-label" style="font-size:11px;color:'+labelColor+';letter-spacing:0.5px;">Displaying:</span>'
        +'<span style="font-size:13px;font-weight:800;color:'+sc+';letter-spacing:1px;">'+entry.shift.toUpperCase()+' SHIFT</span>'
        +'<div class="hm-shift-banner-divider" style="width:1px;height:22px;background:'+dividerColor+';margin:0 4px;"></div>'
        +'<span class="hm-shift-banner-date" style="font-size:11px;font-weight:700;color:'+dateColor+';">'+entry.dt+'</span>';
    }
  } else {
    if(tsBadgeEl){
      tsBadgeEl.innerHTML = '<span style="color:'+(isLightTheme ? "#b91c1c" : "#f87171")+';">'+noDataMsg+'</span>';
      tsBadgeEl.style.borderColor = "rgba(248,113,113,0.35)";
    }
    if(shiftBannerEl){
      shiftBannerEl.style.display = "flex";
      shiftBannerEl.style.background = isLightTheme
        ? "linear-gradient(180deg,rgba(255,255,255,0.96),rgba(254,242,242,0.95))"
        : "rgba(248,113,113,0.08)";
      shiftBannerEl.style.borderColor = isLightTheme
        ? "rgba(239,68,68,0.26)"
        : "rgba(248,113,113,0.25)";
      shiftBannerEl.innerHTML =
        '<span style="font-size:14px;">⚠️</span>'
        +'<span class="hm-shift-banner-date" style="font-size:12px;font-weight:700;color:'+(isLightTheme ? "#b91c1c" : "#f87171")+';">'+noDataMsg+'</span>';
    }
  }

  /* ── Render wall cards on demand (lighter initial load) ── */
  var activeWall = (typeof _activeHeatMapWall !== "undefined" && _activeHeatMapWall) ? _activeHeatMapWall : "A";
  var wallPanelsVisible = (typeof _hmWallPanelsVisible === "boolean") ? _hmWallPanelsVisible : false;
  window._hmRenderSnapshot = {
    hmData: hmData,
    abBot: abBot,
    abTop: abTop,
    cdBot: cdBot,
    cdTop: cdTop,
    selectedShift: selectedShift,
    dateVal: dateVal,
    entryDt: entry ? entry.dt : ""
  };

  if(heatMapUiEnabled && typeof r3dSyncFromHeatMapSnapshot === "function"){
    r3dSyncFromHeatMapSnapshot(window._hmRenderSnapshot);
  }
  if(heatMapUiEnabled && typeof hmUploadedSyncFromHeatMapSnapshot === "function"){
    hmUploadedSyncFromHeatMapSnapshot(window._hmRenderSnapshot);
  }
  updateHeatMapAdjustmentLogic(window._hmRenderSnapshot);
  if(heatMapUiEnabled){
    clearHeatMapPanelContent();
    if(typeof applyHeatMapWallPanelState === "function") applyHeatMapWallPanelState();
    if(wallPanelsVisible && activeWall) ensureHeatMapWallBuilt(activeWall);
  }
}

function hmToNumericTemps(vals){
  var out = [];
  if(!Array.isArray(vals)) return out;
  for(var i=0; i<vals.length; i++){
    var n = Number(vals[i]);
    if(isFinite(n)) out.push(n);
  }
  return out;
}

function hmZoneStats(vals){
  var nums = hmToNumericTemps(vals);
  if(!nums.length) return {hasData:false, avg:null, min:null, max:null, count:0};
  var sum = 0, min = nums[0], max = nums[0];
  for(var i=0; i<nums.length; i++){
    var v = nums[i];
    sum += v;
    if(v < min) min = v;
    if(v > max) max = v;
  }
  return {
    hasData:true,
    avg:Math.round((sum / nums.length) * 10) / 10,
    min:Math.round(min * 10) / 10,
    max:Math.round(max * 10) / 10,
    count:nums.length
  };
}

function hmBurnerStateFromData(hmData, wall, row, burner){
  var rows = hmData && hmData[wall];
  if(!rows || !Array.isArray(rows) || !rows[row-1] || !Array.isArray(rows[row-1])) return "C";
  var s = String(rows[row-1][burner-1] || "C").toUpperCase();
  return (s === "B" || s === "N" || s === "O" || s === "C") ? s : "C";
}

function hmLatestCleaningDate(log, hist, wall, row, burner){
  var key = "R" + row + "B" + burner;
  var best = "";
  try{
    if(log && log[wall] && log[wall][key]) best = String(log[wall][key]);
  }catch(e){}
  try{
    var arr = (hist && hist[wall] && Array.isArray(hist[wall][key])) ? hist[wall][key] : [];
    for(var i=0; i<arr.length; i++){
      var d = String(arr[i] || "");
      if(d && d > best) best = d;
    }
  }catch(e){}
  return best;
}

function hmEscapeHtml(value){
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function hmMatchesFuelRule(state, fuel, mode){
  var s = String(state || "C").toUpperCase();
  if(fuel === "offgas"){
    return mode === "cut" ? (s === "O" || s === "B") : !(s === "O" || s === "B");
  }
  return mode === "cut" ? (s === "N" || s === "B") : !(s === "N" || s === "B");
}

function hmStateTransition(state, fuel, mode){
  var s = String(state || "C").toUpperCase();
  if(mode === "cut"){
    if(fuel === "offgas") return s === "B" ? "B → N" : "O → C";
    return s === "B" ? "B → O" : "N → C";
  }
  if(fuel === "offgas") return s === "N" ? "N → B" : "C → O";
  return s === "O" ? "O → B" : "C → N";
}

function hmGetOpeningAdjustmentPlan(temp){
  var n = Number(temp);
  if(!isFinite(n)) return null;
  if(n < 890){
    return { mode:"take", actionWord:"Take", targetOpening:100, stepOpening:100, bandLabel:"< 890°C" };
  }
  if(n <= 900){
    return { mode:"take", actionWord:"Take", targetOpening:75, stepOpening:75, bandLabel:"890°C-900°C" };
  }
  if(n < 910){
    return { mode:"take", actionWord:"Take", targetOpening:50, stepOpening:50, bandLabel:"900°C-910°C" };
  }
  var _lim = (typeof window.tstLimit === "function" ? window.tstLimit() : 970);
  if(n > _lim + 10){
    return { mode:"cut", actionWord:"Cut", targetOpening:0, stepOpening:100, bandLabel:"> " + (_lim + 10) + "°C" };
  }
  if(n >= _lim + 5){
    return { mode:"cut", actionWord:"Cut", targetOpening:25, stepOpening:75, bandLabel:(_lim + 5) + "°C-" + (_lim + 10) + "°C" };
  }
  if(n > _lim){
    return { mode:"cut", actionWord:"Cut", targetOpening:50, stepOpening:50, bandLabel:_lim + "°C-" + (_lim + 5) + "°C" };
  }
  return null;
}

function hmPickPriorityBurnerForPeep(hmData, priorityRows, burnerNo, fuel, mode, log, hist){
  var candidates = [];
  for(var i=0; i<priorityRows.length; i++){
    var p = priorityRows[i];
    var b = burnerNo;
    var state = hmBurnerStateFromData(hmData, p.wall, p.row, b);
    if(!hmMatchesFuelRule(state, fuel, mode)) continue;
    var cleanDate = hmLatestCleaningDate(log, hist, p.wall, p.row, b);
    candidates.push({
      wall:p.wall, row:p.row, burner:b, state:state,
      opening:getBurnerOpeningValue(p.wall, p.row - 1, b - 1, state),
      order:i, cleanDate:cleanDate
    });
  }
  if(!candidates.length) return null;

  var cleaned = candidates.filter(function(c){ return !!c.cleanDate; });
  var useCleaned = cleaned.length > 0;
  var pool = useCleaned ? cleaned : candidates;
  pool.sort(function(a,b){
    if(useCleaned && a.cleanDate !== b.cleanDate){
      return a.cleanDate < b.cleanDate ? 1 : -1;
    }
    if(a.order !== b.order) return a.order - b.order;
    return a.burner - b.burner;
  });
  var best = pool[0];
  best.cleanedPriority = useCleaned;
  return best;
}

function hmBuildAdjustmentForZone(zoneLabel, vals, hmData, priorityRows, log, hist){
  var stats = hmZoneStats(vals);
  var orderText = priorityRows.map(function(p){ return p.wall + "-R" + p.row; }).join(" → ");
  if(!stats.hasData){
    return {
      className:"hm-adjust-item hm-adjust-item-empty",
      zone:zoneLabel,
      meta:"No peep-hole TST data available for this filter.",
      rule:"Save TST data to generate burner adjustment suggestions.",
      suggestions:[]
    };
  }

  var suggestions = [];
  var highCount = 0;
  var lowCount = 0;
  var stableCount = 0;

  for(var ph=1; ph<=15; ph++){
    var temp = Number(Array.isArray(vals) ? vals[ph-1] : "");
    if(!isFinite(temp)) continue;

    var plan = hmGetOpeningAdjustmentPlan(temp);
    if(!plan){
      stableCount++;
      continue;
    }
    if(plan.mode === "cut") highCount++;
    else lowCount++;

    var mode = plan.mode;
    var primaryFuel = "offgas";
    var fallbackFuel = "ng";
    var primary = hmPickPriorityBurnerForPeep(hmData, priorityRows, ph, primaryFuel, mode, log, hist);
    var chosen = primary;
    var usedFuel = primaryFuel;
    var fallbackUsed = false;
    if(!chosen){
      chosen = hmPickPriorityBurnerForPeep(hmData, priorityRows, ph, fallbackFuel, mode, log, hist);
      usedFuel = fallbackFuel;
      fallbackUsed = true;
    }

    if(chosen){
      var fuelLabel = usedFuel === "offgas" ? "Off-gas" : "NG";
      var actionText = (mode === "take" ? plan.actionWord : (plan.stepOpening >= 100 ? plan.actionWord : "Reduce"))
        + " " + fuelLabel + " at Wall " + chosen.wall + " R" + chosen.row + " B" + chosen.burner
        + " to " + plan.targetOpening + "%";
      suggestions.push({
        ph:ph,
        temp:temp,
        actionText:actionText
      });
    }else{
      suggestions.push({
        ph:ph,
        temp:temp,
        actionText:"No eligible burner found in the priority rows for this peep hole.",
        isUnavailable:true
      });
    }
  }

  var meta = "Avg " + stats.avg + "°C";
  meta += " · Range " + stats.min + "°C-" + stats.max + "°C";
  meta += " · High " + highCount + " · Low " + lowCount + " · Stable " + stableCount;

  var rule = "Priority rows: " + orderText + ". ";
  rule += "Low TST adds Off-gas first, then NG fallback. High TST cuts Off-gas first, then NG fallback.";

  var _limRule = (typeof window.tstLimit === "function" ? window.tstLimit() : 970);
  if(!suggestions.length){
    return {
      className:"hm-adjust-item hm-adjust-item-normal",
      zone:zoneLabel,
      meta:meta,
      rule:"TST is within 910°C–" + _limRule + "°C target band.",
      suggestions:[]
    };
  }

  var cls = "hm-adjust-item hm-adjust-item-normal";
  if(highCount > 0 && lowCount === 0) cls = "hm-adjust-item hm-adjust-item-high";
  if(lowCount > 0 && highCount === 0) cls = "hm-adjust-item hm-adjust-item-low";

  return {
    className: cls,
    zone:zoneLabel,
    meta:meta,
    rule:rule,
    suggestions:suggestions
  };
}

function renderAdjustmentFromOptimiser(){
  if(window.__auraLedgerMode) return; /* background savings-ledger runs must not touch the work list */
  var targets = Array.prototype.slice.call(document.querySelectorAll("[data-cuboid-adjust-list]"));
  if(!targets.length){ var fb = document.getElementById("hm-adjustment-list"); if(fb) targets = [fb]; }
  if(!targets.length) return;
  var fo = window.__furnaceOptLast, ex = window.__auraExtras || {}, html = "";
  if(!fo || !fo.plans){
    html = '<div class="hm-adjust-empty">Press <b>Run</b> above to get the work list.</div>';
    targets.forEach(function(el){ if(el) el.innerHTML = html; }); return;
  }
  var pl = fo.plans[fo.bestIdx || 0], mv = (pl && pl.p && pl.p.moves) || [];
  var log = {}, hist = {}; try{ if(typeof loadCleaningLog === "function") log = loadCleaningLog() || {}; }catch(e){} try{ if(typeof loadCleaningHistory === "function") hist = loadCleaningHistory() || {}; }catch(e){}
  var fuel = { B:"Both", N:"NG", O:"Off-gas" }, lim = fo.limit || (typeof window.tstLimit === "function" ? window.tstLimit() : 970), ticks = auraLoadTicks(), sv = String(fo.surveyDt || "");
  /* one row per burner, split into two tables: where to cut fuel (hot tubes) and where to take it (cool tubes) */
  var by = {}, ord = [];
  function ent(q){ var k = q.w + q.r + "-" + q.b; if(!by[k]){ by[k] = { k:k, w:q.w, r:q.r, b:q.b, s:q.s, sTo:null, from:null, to:null, cat:null }; ord.push(k); } return by[k]; }
  ((pl.p && pl.p.swaps) || []).forEach(function(x){ var h = ent(x.hot); h.sTo = x.cool.s; h.cat = h.cat || "cut"; var c = ent(x.cool); c.sTo = x.hot.s; c.cat = c.cat || "take"; });
  mv.forEach(function(m){ var e = ent(m); if(e.from == null) e.from = m.from; e.to = m.to; e.cat = m.to < m.from ? "cut" : "take"; });
  var list = ord.map(function(k){ return by[k]; }).filter(function(e){ return (e.sTo && e.sTo !== e.s) || (e.from != null && e.to !== e.from); })
    .sort(function(x, y){ return (x.w + x.r + String(100 + x.b)).localeCompare(y.w + y.r + String(100 + y.b)); });
  var tickBox = ex.isHistorical ? function(){ return ''; } : function(key){ var tk = ticks[sv + "|" + key]; return '<input type="checkbox" ' + (tk ? 'checked ' : '') + 'onchange="auraTickStep(\'' + hmEscapeHtml(key) + '\', this.checked)" style="width:15px;height:15px;cursor:pointer;">'; };
  var th = 'style="text-align:left;padding:5px 6px;font-size:10.5px;opacity:.7;text-transform:uppercase;border-bottom:1px solid var(--au-line,#334155);"', td = 'style="padding:5px 6px;border-bottom:1px solid var(--au-line,#334155);"';
  function table(cat, title, color){
    var rs = list.filter(function(e){ return e.cat === cat; }); if(!rs.length) return "";
    return '<div class="au-col" style="min-width:0;border-top:3px solid ' + color + ';background:var(--au-card,rgba(255,255,255,0.03));border-radius:10px;padding:8px 10px;"><div style="font-weight:800;color:' + color + ';margin-bottom:4px;">' + title + ' <span style="opacity:.7;font-weight:600;">(' + rs.length + ')</span></div>'
      + '<div class="au-scroll"><table style="width:100%;border-collapse:collapse;font-size:12.5px;"><tr><th ' + th + '></th><th ' + th + '>Burner</th><th ' + th + '>Fuel</th><th ' + th + '>Opening</th></tr>'
      + rs.map(function(e){ var key = cat + "-" + e.k, done = ticks[sv + "|" + key];
        var fuelT = e.sTo && e.sTo !== e.s ? '<b style="color:' + color + '">' + hmEscapeHtml(fuel[e.s] || e.s) + ' → ' + hmEscapeHtml(fuel[e.sTo] || e.sTo) + '</b>' : '<span style="opacity:.7">' + hmEscapeHtml(fuel[e.s] || e.s) + '</span>';
        var openT = e.from != null && e.to !== e.from ? '<b style="color:' + color + '">' + hmEscapeHtml(e.from) + ' → ' + hmEscapeHtml(e.to) + '%</b>' + (e.to === 0 ? ' <span style="opacity:.7">off</span>' : '') : '<span style="opacity:.5">—</span>';
        return '<tr style="' + (done ? 'opacity:.45;' : '') + '"><td ' + td + '>' + tickBox(key) + '</td><td ' + td + ' title="' + (e.r >= 4 ? 'upper rows' : 'lower rows') + '"><b>' + hmEscapeHtml(e.w) + '</b> · R' + hmEscapeHtml(e.r) + ' · B' + hmEscapeHtml(e.b) + '</td><td ' + td + '>' + fuelT + '</td><td ' + td + '>' + openT + '</td></tr>'; }).join("")
      + '</table></div></div>';
  }
  var after = [];
  /* Single-voice fuel instruction: ex.cotSteps already holds the combined net % Fuel FIC + COT move */
  if(ex.cotSteps && ex.cotSteps.length) ex.cotSteps.forEach(function(c){ after.push({ key:"cot-" + c.key, text:c.text, note:!!c.note }); });
  if(ex.cotNote) after.push({ note:true, text:ex.cotNote });
  if(isFinite(ex.o2From) && isFinite(ex.o2To) && ex.o2From > ex.o2To + 0.05) after.push({ key:"air", text:"Trim combustion air: O₂ " + ex.o2From.toFixed(1) + " → " + ex.o2To.toFixed(1) + "%, in small steps, watching CO and flame." });
  var afterHtml = after.map(function(st){ if(st.note || ex.isHistorical) return '<div style="padding:5px 8px;border-radius:7px;background:var(--au-card,rgba(255,255,255,0.04));margin-top:6px;font-size:12px;opacity:.9;">' + hmEscapeHtml(st.text) + '</div>';
    var tk = ticks[sv + "|" + st.key]; return '<label style="display:flex;gap:10px;align-items:center;padding:7px 8px;border-radius:7px;background:var(--au-card,rgba(255,255,255,0.04));margin-top:6px;cursor:pointer;' + (tk ? 'opacity:.55;' : '') + '">' + tickBox(st.key) + '<span style="flex:1;">' + hmEscapeHtml(st.text) + '</span></label>'; }).join("");
  if(!list.length && !after.length) html = '<div style="padding:8px 0;">' + (fo.cur.e.peak > lim ? 'A tube is above ' + lim + ' °C and no burner move lowers it. Recheck the reading, then cut the facing burners by hand or lower COT / total firing.' : 'No change needed. Firing is already near best.') + '</div>';
  else html = '<div class="au-cols" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:10px;align-items:start;">' + table("cut", "▼ Cut · hot tubes", "#f87171") + table("take", "▲ Take · cool tubes", "#34d399") + '</div>'
    + (afterHtml ? '<div style="margin-top:10px;font-weight:800;">Then</div>' + afterHtml : '')
    + '<div style="font-size:11px;opacity:.6;margin-top:6px;">' + (ex.isHistorical ? 'Historical replay (work-list ticks disabled).' : 'Do the cuts and takes together, side by side, then the steps under Then. Tick each one. The next TST survey checks the prediction.') + '</div>';
  targets.forEach(function(el){ if(el) el.innerHTML = html; });
}
function auraLoadTicks(){ try{ return JSON.parse(localStorage.getItem("auraTicksV1") || "{}") || {}; }catch(e){ return {}; } }
function auraTickStep(key, on){
  var fo = window.__furnaceOptLast; if(!fo) return;
  var sv = String(fo.surveyDt || ""), ticks = auraLoadTicks(), k = sv + "|" + key;
  if(on) ticks[k] = { at:Date.now() }; else delete ticks[k];
  try{ localStorage.setItem("auraTicksV1", JSON.stringify(ticks)); }catch(e){}
  /* Step 5: on the first tick for this survey, log the plan's predicted tube temperatures for the before/after check */
  if(on){ try{
    var plog = JSON.parse(localStorage.getItem("auraPlanLogV1") || "[]");
    if(!plog.some(function(x){ return x.surveyDt === sv; })){
      var pl = fo.plans[fo.bestIdx || 0], before = fo.cur.T || [], after = (pl && pl.p && pl.p.T) || [], tubes = [];
      for(var i = 0; i < before.length; i++){ if(isFinite(before[i]) && isFinite(after[i]) && Math.abs(after[i] - before[i]) >= 2) tubes.push([i, Math.round(before[i]), Math.round(after[i] * 10) / 10]); }
      plog.push({ surveyDt:sv, at:Date.now(), tubes:tubes });
      localStorage.setItem("auraPlanLogV1", JSON.stringify(plog.slice(-20)));
    }
  }catch(e){} }
  renderAdjustmentFromOptimiser();
}
window.renderAdjustmentFromOptimiser = renderAdjustmentFromOptimiser;
window.auraTickStep = auraTickStep;
window.addEventListener("furnaceopt:done", function(){ try{ renderAdjustmentFromOptimiser(); }catch(e){} });

function updateHeatMapAdjustmentLogic(snapshot){
  /* operator view only: shows the Furnace Optimiser moves, no independent rules */
  return renderAdjustmentFromOptimiser();
}
function updateHeatMapAdjustmentLogicRules(snapshot){
  var targets = Array.prototype.slice.call(document.querySelectorAll("[data-cuboid-adjust-list]"));
  if(!targets.length){
    var fallback = document.getElementById("hm-adjustment-list");
    if(fallback) targets = [fallback];
  }
  if(!targets.length) return;
  function setTargets(html){
    targets.forEach(function(el){
      if(el) el.innerHTML = html;
    });
  }

  var hmData = snapshot && snapshot.hmData ? snapshot.hmData : null;
  if(!hmData){
    setTargets('<div class="hm-adjust-empty">No burner map data available.</div>');
    return;
  }

  var log = {};
  var hist = {};
  try{ if(typeof loadCleaningLog === "function") log = loadCleaningLog() || {}; }catch(e){}
  try{ if(typeof loadCleaningHistory === "function") hist = loadCleaningHistory() || {}; }catch(e){}

  var zones = [
    {
      label:"AB Bottom",
      vals:snapshot ? snapshot.abBot : null,
      priority:[{wall:"A",row:1},{wall:"B",row:1},{wall:"A",row:2},{wall:"B",row:2}]
    },
    {
      label:"AB Top",
      vals:snapshot ? snapshot.abTop : null,
      priority:[{wall:"A",row:4},{wall:"B",row:4},{wall:"A",row:3},{wall:"B",row:3}]
    },
    {
      label:"CD Bottom",
      vals:snapshot ? snapshot.cdBot : null,
      priority:[{wall:"C",row:1},{wall:"D",row:1},{wall:"C",row:2},{wall:"D",row:2}]
    },
    {
      label:"CD Top",
      vals:snapshot ? snapshot.cdTop : null,
      priority:[{wall:"C",row:4},{wall:"D",row:4},{wall:"C",row:3},{wall:"D",row:3}]
    }
  ];

  var html = "";
  for(var i=0; i<zones.length; i++){
    var z = zones[i];
    var row = hmBuildAdjustmentForZone(z.label, z.vals, hmData, z.priority, log, hist);
    var listHtml = "";
    if(Array.isArray(row.suggestions) && row.suggestions.length){
      for(var j=0; j<row.suggestions.length; j++){
        var s = row.suggestions[j];
        listHtml += '<div class="hm-adjust-suggest' + (s.isUnavailable ? ' is-unavailable' : '') + '">'
          + '<div class="hm-adjust-suggest-row">'
          + '<span class="hm-adjust-suggest-ph">PH' + hmEscapeHtml(s.ph) + ' · ' + hmEscapeHtml(s.temp) + '°C</span>'
          + '<span class="hm-adjust-suggest-action-pill">' + hmEscapeHtml(s.actionText) + '</span>'
          + '</div>'
          + '</div>';
      }
      var isScrollableList = row.suggestions.length > 6;
      listHtml = '<div class="hm-adjust-suggest-list' + (isScrollableList ? ' is-scrollable' : '') + '">' + listHtml + '</div>';
      if(isScrollableList){
        listHtml += '<div class="hm-adjust-scroll-cue" aria-hidden="true"><span class="hm-adjust-scroll-cue-arrows"></span></div>';
      }
    }else{
      listHtml = '<div class="hm-adjust-empty">All peep holes are currently inside the preferred TST band.</div>';
    }
    html += '<div class="' + row.className + '">'
      + '<div class="hm-adjust-zone">' + row.zone + '</div>'
      + '<div class="hm-adjust-meta">' + row.meta + '</div>'
      + '<div class="hm-adjust-rule">' + row.rule + '</div>'
      + listHtml
      + '</div>';
  }
  setTargets(html || '<div class="hm-adjust-empty">No adjustment data available.</div>');
}

var CUBOID_AI_ZONE_META = [
  { key:"abBot", rowKey:"ab-bot", label:"AB Bottom", priority:[{wall:"A",row:1},{wall:"B",row:1},{wall:"A",row:2},{wall:"B",row:2}] },
  { key:"abTop", rowKey:"ab-top", label:"AB Top", priority:[{wall:"A",row:4},{wall:"B",row:4},{wall:"A",row:3},{wall:"B",row:3}] },
  { key:"cdBot", rowKey:"cd-bot", label:"CD Bottom", priority:[{wall:"C",row:1},{wall:"D",row:1},{wall:"C",row:2},{wall:"D",row:2}] },
  { key:"cdTop", rowKey:"cd-top", label:"CD Top", priority:[{wall:"C",row:4},{wall:"D",row:4},{wall:"C",row:3},{wall:"D",row:3}] }
];
var cuboidAiAdvisorState = { digest:"", runToken:0 };

function cuboidAiGetRunButton(){
  return document.getElementById("stack-ai-run-btn");
}

function cuboidAiGetBodyEl(){
  return document.getElementById("stack-ai-body");
}

function cuboidAiSetStatus(text, tone){
  var el = document.getElementById("stack-ai-status");
  if(!el) return;
  el.className = "stack-ai-status" + (tone ? (" is-" + tone) : "");
  el.textContent = String(text || "");
}

function cuboidAiSetBodyHtml(html){
  var body = cuboidAiGetBodyEl();
  if(body) body.innerHTML = String(html || "");
}

function cuboidAiSetRunBusy(isBusy, label){
  var btn = cuboidAiGetRunButton();
  if(!btn) return;
  btn.disabled = !!isBusy;
  btn.textContent = isBusy ? String(label || "Analyzing...") : "Start AI Prediction";
}

function cuboidAiFormatEntryStamp(rawDt){
  return formatTwinCuboidEntryStamp(rawDt || "");
}

function cuboidAiReadEntryNumber(entry, key){
  if(!entry || !key) return NaN;
  if(key === "hguLoad"){
    return typeof normalizeTdHguLoadPercent === "function"
      ? normalizeTdHguLoadPercent(entry[key])
      : parseSavedEntryFilterNumber(entry[key]);
  }
  return parseSavedEntryFilterNumber(entry[key]);
}

function cuboidAiFormatValue(value, decimals){
  var n = Number(value);
  if(!isFinite(n)) return "—";
  var places = typeof decimals === "number" ? decimals : 1;
  if(Math.abs(n - Math.round(n)) < 0.000001) return String(Math.round(n));
  return n.toFixed(places);
}

function cuboidAiFormatSigned(value, unit, decimals){
  var n = Number(value);
  if(!isFinite(n)) return "—";
  var sign = n > 0 ? "+" : "";
  return sign + cuboidAiFormatValue(n, decimals) + (unit || "");
}

function cuboidAiMedian(values){
  var nums = (Array.isArray(values) ? values : []).filter(function(item){
    return isFinite(Number(item));
  }).map(function(item){
    return Number(item);
  }).sort(function(a, b){
    return a - b;
  });
  if(!nums.length) return NaN;
  var mid = Math.floor(nums.length / 2);
  if(nums.length % 2) return nums[mid];
  return (nums[mid - 1] + nums[mid]) / 2;
}

function cuboidAiGetZoneMeta(zoneKey){
  for(var i = 0; i < CUBOID_AI_ZONE_META.length; i++){
    if(CUBOID_AI_ZONE_META[i].key === zoneKey) return CUBOID_AI_ZONE_META[i];
  }
  return null;
}

function cuboidAiGetZoneValuesFromSnapshot(snapshot, zoneKey){
  if(!snapshot || !zoneKey) return [];
  var vals = snapshot[zoneKey];
  return Array.isArray(vals) ? vals.slice() : [];
}

function cuboidAiGetZoneValuesFromEntry(entry, zoneKey){
  var meta = cuboidAiGetZoneMeta(zoneKey);
  if(!meta || !entry) return [];
  return cuboidBuildPeepRow(entry, meta.rowKey);
}

function cuboidAiBuildZoneProfile(values){
  var stats = hmZoneStats(values);
  var out = {
    stats: stats,
    highCount: 0,
    lowCount: 0,
    criticalHighCount: 0,
    criticalLowCount: 0,
    highSeverity: 0,
    lowSeverity: 0,
    hottest: { ph:0, temp:NaN },
    coldest: { ph:0, temp:NaN }
  };
  if(!stats || !stats.hasData) return out;
  for(var i = 0; i < values.length; i++){
    var temp = Number(values[i]);
    if(!isFinite(temp)) continue;
    if(!isFinite(out.hottest.temp) || temp > out.hottest.temp){
      out.hottest = { ph:i + 1, temp:temp };
    }
    if(!isFinite(out.coldest.temp) || temp < out.coldest.temp){
      out.coldest = { ph:i + 1, temp:temp };
    }
    var _limZ = (typeof window.tstLimit === "function" ? window.tstLimit() : 970);
    if(temp > _limZ){
      out.highCount++;
      out.highSeverity += (temp - _limZ);
      if(temp > _limZ + 10){
        out.criticalHighCount++;
        out.highSeverity += (temp - (_limZ + 10)) * 1.8;
      }
    }
    if(temp < 910){
      out.lowCount++;
      out.lowSeverity += (910 - temp);
      if(temp < 890){
        out.criticalLowCount++;
        out.lowSeverity += (890 - temp) * 1.8;
      }
    }
  }
  return out;
}

function cuboidAiBuildOverallProfile(zones){
  var allTemps = [];
  var highCount = 0;
  var lowCount = 0;
  var hottestZoneKey = "";
  var coldestZoneKey = "";
  var hottestTemp = NaN;
  var coldestTemp = NaN;
  Object.keys(zones || {}).forEach(function(zoneKey){
    var zone = zones[zoneKey];
    if(!zone || !zone.stats || !zone.stats.hasData) return;
    highCount += zone.highCount || 0;
    lowCount += zone.lowCount || 0;
    if(isFinite(zone.hottest.temp) && (!isFinite(hottestTemp) || zone.hottest.temp > hottestTemp)){
      hottestTemp = zone.hottest.temp;
      hottestZoneKey = zoneKey;
    }
    if(isFinite(zone.coldest.temp) && (!isFinite(coldestTemp) || zone.coldest.temp < coldestTemp)){
      coldestTemp = zone.coldest.temp;
      coldestZoneKey = zoneKey;
    }
    CUBOID_AI_ZONE_META.forEach(function(meta){
      if(meta.key !== zoneKey) return;
      var vals = zone.values || [];
      for(var i = 0; i < vals.length; i++){
        var n = Number(vals[i]);
        if(isFinite(n)) allTemps.push(n);
      }
    });
  });
  var overallStats = hmZoneStats(allTemps);
  return {
    stats: overallStats,
    highCount: highCount,
    lowCount: lowCount,
    hottestZoneKey: hottestZoneKey,
    coldestZoneKey: coldestZoneKey,
    hottestTemp: hottestTemp,
    coldestTemp: coldestTemp
  };
}

function cuboidAiBuildStateFingerprint(hmData){
  var counts = { B:0, O:0, N:0, C:0 };
  var walls = ["A","B","C","D"];
  var total = 0;
  for(var wi = 0; wi < walls.length; wi++){
    var wall = walls[wi];
    var rows = hmData && hmData[wall];
    for(var ri = 0; ri < 6; ri++){
      for(var bi = 0; bi < 15; bi++){
        var state = hmBurnerStateFromData(hmData, wall, ri + 1, bi + 1);
        counts[state] = (counts[state] || 0) + 1;
        total++;
      }
    }
  }
  return { counts:counts, total:total };
}

function cuboidAiBuildOpeningFingerprint(openingData, hmData){
  var walls = ["A","B","C","D"];
  var sumAll = 0;
  var countAll = 0;
  var sumLive = 0;
  var countLive = 0;
  for(var wi = 0; wi < walls.length; wi++){
    var wall = walls[wi];
    for(var ri = 0; ri < 6; ri++){
      for(var bi = 0; bi < 15; bi++){
        var state = hmBurnerStateFromData(hmData, wall, ri + 1, bi + 1);
        var raw = openingData && openingData[wall] && openingData[wall][ri]
          ? openingData[wall][ri][bi]
          : "";
        var val = typeof normalizeBurnerOpeningValue === "function"
          ? normalizeBurnerOpeningValue(raw, state)
          : parseSavedEntryFilterNumber(raw);
        if(!isFinite(val)) continue;
        sumAll += val;
        countAll++;
        if(state !== "C"){
          sumLive += val;
          countLive++;
        }
      }
    }
  }
  return {
    avgAll: countAll ? (sumAll / countAll) : NaN,
    avgLive: countLive ? (sumLive / countLive) : NaN
  };
}

var __cuboidProfileWeakCache = typeof WeakMap === "function" ? new WeakMap() : null;
function cuboidAiBuildProfileFromEntry(entry){
  if(!entry) return null;
  var cacheKey = String(entry.dt || "") + "|" + (entry.burnersRecorded === true ? 1 : 0);
  if(__cuboidProfileWeakCache){
    var cached = __cuboidProfileWeakCache.get(entry);
    if(cached && cached.__cacheKey === cacheKey) return cached;
  }
  var hmData = getEntryBurnerSnapshot(entry) || cuboidLegendDefaultHmData();
  var openingData = getEntryBurnerOpeningSnapshot(entry, hmData) || buildDefaultBurnerOpeningData(hmData);
  var zones = {};
  for(var i = 0; i < CUBOID_AI_ZONE_META.length; i++){
    var meta = CUBOID_AI_ZONE_META[i];
    var vals = cuboidAiGetZoneValuesFromEntry(entry, meta.key);
    var zone = cuboidAiBuildZoneProfile(vals);
    zone.values = vals;
    zones[meta.key] = zone;
  }
  var built = {
    __cacheKey: cacheKey,
    entry: entry,
    shift: normalizeTwinCuboidShift(entry.shift || "All"),
    dt: String(entry.dt || ""),
    timeMs: Date.parse(String(entry.dt || "")),
    process: {
      hguLoad: cuboidAiReadEntryNumber(entry, "hguLoad"),
      abCot: cuboidAiReadEntryNumber(entry, "abCot"),
      cdCot: cuboidAiReadEntryNumber(entry, "cdCot"),
      flueGas: cuboidAiReadEntryNumber(entry, "flueGas"),
      excessO2: cuboidAiReadEntryNumber(entry, "excessO2"),
      preRefMin: cuboidAiReadEntryNumber(entry, "preRefMin"),
      methaneSlip: cuboidAiReadEntryNumber(entry, "methaneSlip")
    },
    zones: zones,
    overall: cuboidAiBuildOverallProfile(zones),
    stateFingerprint: cuboidAiBuildStateFingerprint(hmData),
    openingFingerprint: cuboidAiBuildOpeningFingerprint(openingData, hmData),
    hmData: hmData,
    openingData: openingData
  };
  if(__cuboidProfileWeakCache) try{ __cuboidProfileWeakCache.set(entry, built); }catch(e){}
  return built;
}

function cuboidAiBuildCurrentProfile(snapshot, entry){
  if(!snapshot || !entry) return null;
  var hmData = snapshot.hmData || cuboidLegendDefaultHmData();
  var openingData = snapshot.openingData || buildDefaultBurnerOpeningData(hmData);
  var zones = {};
  for(var i = 0; i < CUBOID_AI_ZONE_META.length; i++){
    var meta = CUBOID_AI_ZONE_META[i];
    var vals = cuboidAiGetZoneValuesFromSnapshot(snapshot, meta.key);
    var zone = cuboidAiBuildZoneProfile(vals);
    zone.values = vals;
    zones[meta.key] = zone;
  }
  return {
    entry: entry,
    shift: normalizeTwinCuboidShift((snapshot.entryShift || entry.shift || "All")),
    dt: String(snapshot.entryDt || entry.dt || ""),
    timeMs: Date.parse(String(entry.dt || snapshot.entryDt || "")),
    process: {
      hguLoad: cuboidAiReadEntryNumber(entry, "hguLoad"),
      abCot: cuboidAiReadEntryNumber(entry, "abCot"),
      cdCot: cuboidAiReadEntryNumber(entry, "cdCot"),
      flueGas: cuboidAiReadEntryNumber(entry, "flueGas"),
      excessO2: cuboidAiReadEntryNumber(entry, "excessO2"),
      preRefMin: cuboidAiReadEntryNumber(entry, "preRefMin"),
      methaneSlip: cuboidAiReadEntryNumber(entry, "methaneSlip")
    },
    zones: zones,
    overall: cuboidAiBuildOverallProfile(zones),
    stateFingerprint: cuboidAiBuildStateFingerprint(hmData),
    openingFingerprint: cuboidAiBuildOpeningFingerprint(openingData, hmData),
    hmData: hmData,
    openingData: openingData
  };
}

function cuboidAiDetermineFocus(profile){
  if(!profile || !profile.zones) return { type:"empty", zoneKey:"", zoneLabel:"No data", severity:0 };
  var best = null;
  for(var i = 0; i < CUBOID_AI_ZONE_META.length; i++){
    var meta = CUBOID_AI_ZONE_META[i];
    var zone = profile.zones[meta.key];
    if(!zone || !zone.stats || !zone.stats.hasData) continue;
    var highSeverity = Number(zone.highSeverity || 0);
    var lowSeverity = Number(zone.lowSeverity || 0);
    var severity = Math.max(highSeverity, lowSeverity);
    if(severity <= 0) continue;
    var type = highSeverity >= lowSeverity ? "high" : "low";
    if(!best || severity > best.severity){
      best = {
        type: type,
        zoneKey: meta.key,
        zoneLabel: meta.label,
        severity: severity,
        zone: zone
      };
    }
  }
  if(best) return best;
  return {
    type:"stable",
    zoneKey:"",
    zoneLabel:"Balanced",
    severity:0,
    zone:null
  };
}

function cuboidAiCompareProfiles(currentProfile, candidateProfile){
  var distance = 0;
  function addDiff(a, b, range, weight){
    var na = Number(a);
    var nb = Number(b);
    if(!isFinite(na) || !isFinite(nb)) return;
    distance += Math.min(Math.abs(na - nb) / range, 4) * weight;
  }

  addDiff(currentProfile.process.hguLoad, candidateProfile.process.hguLoad, 12, 1.15);
  addDiff(currentProfile.process.abCot, candidateProfile.process.abCot, 25, 0.95);
  addDiff(currentProfile.process.cdCot, candidateProfile.process.cdCot, 25, 0.95);
  addDiff(currentProfile.process.flueGas, candidateProfile.process.flueGas, 30, 0.9);
  addDiff(currentProfile.process.excessO2, candidateProfile.process.excessO2, 1.1, 0.75);
  addDiff(currentProfile.process.preRefMin, candidateProfile.process.preRefMin, 28, 0.55);
  addDiff(currentProfile.process.methaneSlip, candidateProfile.process.methaneSlip, 1.2, 0.75);

  for(var i = 0; i < CUBOID_AI_ZONE_META.length; i++){
    var key = CUBOID_AI_ZONE_META[i].key;
    var currentZone = currentProfile.zones[key];
    var candidateZone = candidateProfile.zones[key];
    if(!currentZone || !candidateZone) continue;
    addDiff(currentZone.stats.avg, candidateZone.stats.avg, 24, 1.5);
    addDiff(currentZone.stats.max, candidateZone.stats.max, 32, 0.65);
    addDiff(currentZone.stats.min, candidateZone.stats.min, 32, 0.55);
    distance += Math.abs((currentZone.highCount || 0) - (candidateZone.highCount || 0)) * 0.2;
    distance += Math.abs((currentZone.lowCount || 0) - (candidateZone.lowCount || 0)) * 0.2;
  }

  var states = ["B","O","N","C"];
  for(var si = 0; si < states.length; si++){
    var stateKey = states[si];
    distance += Math.abs((currentProfile.stateFingerprint.counts[stateKey] || 0) - (candidateProfile.stateFingerprint.counts[stateKey] || 0)) / 42;
  }
  addDiff(currentProfile.openingFingerprint.avgLive, candidateProfile.openingFingerprint.avgLive, 22, 0.45);
  if(currentProfile.shift && candidateProfile.shift && currentProfile.shift === candidateProfile.shift){
    distance -= 0.8;
  }

  var score = Math.max(0, Math.min(100, Math.round((100 - distance * 7.8) * 10) / 10));
  return {
    score: score,
    distance: Math.round(distance * 100) / 100
  };
}

function cuboidAiFindFollowUpEntry(candidateEntry, ascendingEntries){
  if(!candidateEntry || !Array.isArray(ascendingEntries) || !ascendingEntries.length) return null;
  var startIndex = ascendingEntries.indexOf(candidateEntry);
  var baseMs = Date.parse(String(candidateEntry.dt || ""));
  if(startIndex < 0 || !isFinite(baseMs)) return null;
  for(var i = startIndex + 1; i < ascendingEntries.length; i++){
    var next = ascendingEntries[i];
    var nextMs = Date.parse(String(next && next.dt || ""));
    if(!isFinite(nextMs) || nextMs <= baseMs) continue;
    if(((nextMs - baseMs) / 3600000) > 8) break;
    return next;
  }
  return null;
}

function cuboidAiSummarizeFollowUp(candidateProfile, nextEntry, focus){
  if(!candidateProfile || !nextEntry || !focus || !focus.zoneKey) return null;
  var nextProfile = cuboidAiBuildProfileFromEntry(nextEntry);
  if(!nextProfile) return null;
  var beforeZone = candidateProfile.zones[focus.zoneKey];
  var afterZone = nextProfile.zones[focus.zoneKey];
  if(!beforeZone || !afterZone || !beforeZone.stats.hasData || !afterZone.stats.hasData) return null;
  var deltaFocusAvg = Number(afterZone.stats.avg) - Number(beforeZone.stats.avg);
  var deltaMax = Number(nextProfile.overall.hottestTemp) - Number(candidateProfile.overall.hottestTemp);
  var verdict = "stable";
  if(focus.type === "high"){
    if(deltaFocusAvg <= -8 || deltaMax <= -10) verdict = "good";
    else if(deltaFocusAvg >= 6 || deltaMax >= 8) verdict = "warn";
  }else if(focus.type === "low"){
    if(deltaFocusAvg >= 8) verdict = "good";
    else if(deltaFocusAvg <= -6) verdict = "warn";
  }
  return {
    nextEntry: nextEntry,
    nextProfile: nextProfile,
    deltaFocusAvg: deltaFocusAvg,
    deltaMax: deltaMax,
    verdict: verdict
  };
}

function cuboidAiBuildFocusedActions(snapshot, focus, log, hist){
  if(!snapshot || !focus || !focus.zoneKey || (focus.type !== "high" && focus.type !== "low")) return [];
  var meta = cuboidAiGetZoneMeta(focus.zoneKey);
  if(!meta) return [];
  var vals = cuboidAiGetZoneValuesFromSnapshot(snapshot, meta.key);
  var actions = [];
  for(var ph = 1; ph <= 15; ph++){
    var temp = Number(vals[ph - 1]);
    if(!isFinite(temp)) continue;
    var plan = hmGetOpeningAdjustmentPlan(temp);
    if(!plan || plan.mode !== focus.type) continue;
    var primary = hmPickPriorityBurnerForPeep(snapshot.hmData, meta.priority, ph, "offgas", focus.type, log, hist);
    var chosen = primary;
    var fuel = "offgas";
    if(!chosen){
      chosen = hmPickPriorityBurnerForPeep(snapshot.hmData, meta.priority, ph, "ng", focus.type, log, hist);
      fuel = "ng";
    }
    var _limF = (typeof window.tstLimit === "function" ? window.tstLimit() : 970);
    var severity = focus.type === "high"
      ? (temp - _limF + (temp > _limF + 10 ? ((temp - (_limF + 10)) * 1.8) : 0))
      : (910 - temp + (temp < 890 ? ((890 - temp) * 1.8) : 0));
    if(chosen){
      var fuelLabel = fuel === "offgas" ? "Off-gas" : "NG";
      var actionText = (focus.type === "high" && plan.targetOpening > 0 ? "Reduce" : plan.actionWord)
        + " " + fuelLabel + " at Wall " + chosen.wall + " R" + chosen.row + " B" + chosen.burner
        + " to " + plan.targetOpening + "%";
      var noteText = plan.bandLabel + " · " + hmStateTransition(chosen.state, fuel, focus.type);
      noteText += chosen.cleanedPriority ? " · recently cleaned burner prioritized" : " · row priority applied";
      actions.push({
        ph: ph,
        temp: temp,
        severity: severity,
        actionText: actionText,
        noteText: noteText
      });
    }else{
      actions.push({
        ph: ph,
        temp: temp,
        severity: severity,
        actionText: "No eligible burner found in the priority rows for PH" + ph + ".",
        noteText: plan.bandLabel + " · review burner state availability before actioning."
      });
    }
  }
  actions.sort(function(a, b){
    return Number(b.severity || 0) - Number(a.severity || 0);
  });
  return actions.slice(0, 4);
}

function cuboidAiBuildParameterWatch(currentProfile, historyProfiles){
  var meta = [
    { key:"flueGas", label:"Flue Gas", unit:"°C", threshold:15, note:"above saved median; check draft and excess air before taking large fuel cuts." },
    { key:"excessO2", label:"Excess O2", unit:" %Vol", threshold:0.45, note:"above saved median; air leakage or over-air may be contributing to high losses." },
    { key:"methaneSlip", label:"Methane Slip", unit:" %Vol", threshold:0.35, note:"above saved median; keep an eye on reforming stability while changing firing." },
    { key:"hguLoad", label:"HGU Load", unit:" %", threshold:4, note:"away from your saved median; compare suggestions with current production demand." },
    { key:"preRefMin", label:"Pre-ref Min", unit:"°C", threshold:12, note:"away from saved median; use it as a secondary check before large burner moves." }
  ];
  var items = [];
  for(var i = 0; i < meta.length; i++){
    var field = meta[i];
    var currentVal = Number(currentProfile.process[field.key]);
    if(!isFinite(currentVal)) continue;
    var samples = historyProfiles.map(function(profile){
      return profile && profile.process ? profile.process[field.key] : NaN;
    }).filter(function(val){
      return isFinite(Number(val));
    }).map(function(val){
      return Number(val);
    });
    if(samples.length < 4) continue;
    var median = cuboidAiMedian(samples);
    if(!isFinite(median)) continue;
    var delta = currentVal - median;
    if(Math.abs(delta) < field.threshold) continue;
    items.push({
      label: field.label,
      delta: delta,
      text: field.label + " is " + (delta > 0 ? "above" : "below") + " the saved median by " + cuboidAiFormatValue(Math.abs(delta), 1) + field.unit + " and is " + field.note,
      score: Math.abs(delta) / field.threshold
    });
  }
  items.sort(function(a, b){
    return Number(b.score || 0) - Number(a.score || 0);
  });
  return items.slice(0, 3);
}

function cuboidAiBuildConfidence(matches){
  var topScore = matches.length ? Number(matches[0].score || 0) : 0;
  var withFollowUp = matches.filter(function(item){ return !!item.followUp; }).length;
  if(withFollowUp >= 3 && topScore >= 70) return { label:"High", tone:"good" };
  if(matches.length >= 3 && topScore >= 58) return { label:"Medium", tone:"" };
  return { label:"Low", tone:"warn" };
}

function cuboidAiBuildPrediction(matches, focus){
  var followed = matches.filter(function(item){
    return item && item.followUp;
  });
  if(!followed.length || !focus || !focus.zoneKey || (focus.type !== "high" && focus.type !== "low")){
    return {
      headline:"No matched follow-up trend was found in the saved history.",
      detail:"The advisor can still rank local suggestions, but its forward prediction confidence stays limited until more sequential saved cases accumulate."
    };
  }
  var deltaFocusAvg = cuboidAiMedian(followed.map(function(item){
    return item.followUp.deltaFocusAvg;
  }));
  var deltaMax = cuboidAiMedian(followed.map(function(item){
    return item.followUp.deltaMax;
  }));
  var detail = "";
  if(focus.type === "high"){
    detail = "Matched cases showed a median " + focus.zoneLabel + " average change of " + cuboidAiFormatSigned(deltaFocusAvg, "°C", 1) + " by the next saved record.";
    detail += " Overall peak TST moved " + cuboidAiFormatSigned(deltaMax, "°C", 1) + ".";
  }else{
    detail = "Matched cases showed a median " + focus.zoneLabel + " average change of " + cuboidAiFormatSigned(deltaFocusAvg, "°C", 1) + " by the next saved record.";
    detail += " Use the suggestions to lift the low zone without pushing peak TST too high.";
  }
  return {
    headline: focus.type === "high"
      ? (isFinite(deltaFocusAvg) && deltaFocusAvg < 0 ? "Historical follow-up points toward TST cooling after action." : "Historical follow-up suggests this high-TST condition can stay stubborn.")
      : (isFinite(deltaFocusAvg) && deltaFocusAvg > 0 ? "Historical follow-up points toward TST recovery after action." : "Historical follow-up suggests the low-TST condition may need a stronger response."),
    detail: detail
  };
}

function cuboidAiBuildResultsHtml(result){
  var summaryHtml = ''
    + '<div class="stack-ai-summary-grid">'
    + '<div class="stack-ai-summary-card">'
    + '<div class="stack-ai-summary-label">Operating Focus</div>'
    + '<div class="stack-ai-summary-value">' + hmEscapeHtml(result.focusLabel) + '</div>'
    + '<div class="stack-ai-summary-note">' + hmEscapeHtml(result.focusNote) + '</div>'
    + '</div>'
    + '<div class="stack-ai-summary-card">'
    + '<div class="stack-ai-summary-label">Confidence</div>'
    + '<div class="stack-ai-summary-value">' + hmEscapeHtml(result.confidence.label) + '</div>'
    + '<div class="stack-ai-summary-note">Top historical match score ' + hmEscapeHtml(cuboidAiFormatValue(result.topScore, 1)) + ' / 100</div>'
    + '</div>'
    + '<div class="stack-ai-summary-card">'
    + '<div class="stack-ai-summary-label">Matched Cases</div>'
    + '<div class="stack-ai-summary-value">' + hmEscapeHtml(String(result.matches.length)) + '</div>'
    + '<div class="stack-ai-summary-note">' + hmEscapeHtml(String(result.followUpCount)) + ' cases had a saved follow-up record for trend comparison.</div>'
    + '</div>'
    + '<div class="stack-ai-summary-card">'
    + '<div class="stack-ai-summary-label">Data Source</div>'
    + '<div class="stack-ai-summary-value">' + hmEscapeHtml(result.sourceLabel) + '</div>'
    + '<div class="stack-ai-summary-note">' + hmEscapeHtml(result.entryStamp) + '</div>'
    + '</div>'
    + '</div>';

  var chipHtml = ''
    + '<div class="stack-ai-chip-row">'
    + '<span class="stack-ai-chip"><strong>Shift</strong> ' + hmEscapeHtml(result.shiftLabel) + '</span>'
    + '<span class="stack-ai-chip"><strong>Peak TST</strong> ' + hmEscapeHtml(result.peakLabel) + '</span>'
    + '<span class="stack-ai-chip"><strong>Band Check</strong> ' + hmEscapeHtml(result.bandLabel) + '</span>'
    + '</div>';

  var actionHtml = "";
  if(result.actions.length){
    for(var i = 0; i < result.actions.length; i++){
      var action = result.actions[i];
      actionHtml += ''
        + '<div class="stack-ai-action-item">'
        + '<div class="stack-ai-action-top">'
        + '<div class="stack-ai-action-title">PH' + hmEscapeHtml(String(action.ph)) + ' @ ' + hmEscapeHtml(cuboidAiFormatValue(action.temp, 1)) + '°C · ' + hmEscapeHtml(action.actionText) + '</div>'
        + '<span class="stack-ai-badge">Priority ' + hmEscapeHtml(String(i + 1)) + '</span>'
        + '</div>'
        + '<div class="stack-ai-action-meta">' + hmEscapeHtml(action.noteText) + '</div>'
        + '</div>';
    }
  }else{
    actionHtml = '<div class="stack-ai-empty">Current TST values are inside the preferred band, so the advisor does not see a strong burner move to prioritize right now.</div>';
  }

  var watchHtml = "";
  if(result.parameterWatch.length){
    for(var wi = 0; wi < result.parameterWatch.length; wi++){
      var watch = result.parameterWatch[wi];
      watchHtml += '<div class="stack-ai-watch-item"><div class="stack-ai-watch-meta">' + hmEscapeHtml(watch.text) + '</div></div>';
    }
  }else{
    watchHtml = '<div class="stack-ai-empty">No major saved-history process deviation stands out right now.</div>';
  }

  var matchHtml = "";
  if(result.matches.length){
    for(var mi = 0; mi < result.matches.length; mi++){
      var match = result.matches[mi];
      var badgeClass = "stack-ai-badge";
      var badgeText = "Similarity " + cuboidAiFormatValue(match.score, 1);
      if(match.followUp && match.followUp.verdict === "good") badgeClass += " is-good";
      if(match.followUp && match.followUp.verdict === "warn") badgeClass += " is-warn";
      var followText = match.followUp
        ? ("Next record: " + cuboidAiFormatEntryStamp(match.followUp.nextEntry.dt) + " · " + result.focusZoneLabel + " avg " + cuboidAiFormatSigned(match.followUp.deltaFocusAvg, "°C", 1))
        : "No near-term saved follow-up record was found.";
      matchHtml += ''
        + '<div class="stack-ai-match-item">'
        + '<div class="stack-ai-match-top">'
        + '<div class="stack-ai-match-title">' + hmEscapeHtml(cuboidAiFormatEntryStamp(match.entry.dt)) + ' · ' + hmEscapeHtml(match.shiftLabel) + ' shift</div>'
        + '<span class="' + badgeClass + '">' + hmEscapeHtml(badgeText) + '</span>'
        + '</div>'
        + '<div class="stack-ai-match-meta">Peak ' + hmEscapeHtml(cuboidAiFormatValue(match.profile.overall.hottestTemp, 1)) + '°C · HGU ' + hmEscapeHtml(cuboidAiFormatValue(match.profile.process.hguLoad, 1)) + '% · ' + hmEscapeHtml(followText) + '</div>'
        + '</div>';
    }
  }else{
    matchHtml = '<div class="stack-ai-empty">The advisor could not find close saved cases yet. Keep saving TST data to make this section smarter.</div>';
  }

  var lxTone = result.actions.length ? "watch" : "ok";
  var lxHead = result.actions.length
    ? ("Do now: PH" + result.actions[0].ph + " " + result.actions[0].actionText)
    : "No burner change needed. TST is inside the preferred band.";
  var lxLine = (result.focusLabel ? (result.focusLabel + ". ") : "") + "Based on " + result.matches.length + " similar past cases, confidence " + String(result.confidence.label).toLowerCase() + ". " + result.prediction.headline;
  var verdictHtml = '<div class="lx-verdict is-' + lxTone + '"><div class="lx-verdict-icon">' + (lxTone === "ok" ? "✓" : "!") + '</div><div><div class="lx-verdict-head">' + hmEscapeHtml(lxHead) + '</div><div class="lx-verdict-line">' + hmEscapeHtml(lxLine) + '</div></div></div>';
  return verdictHtml
    + summaryHtml
    + '<div class="stack-ai-panel">'
    + '<div class="stack-ai-panel-title">' + hmEscapeHtml(result.prediction.headline) + '</div>'
    + '<div class="stack-ai-panel-sub">' + hmEscapeHtml(result.prediction.detail) + '</div>'
    + chipHtml
    + '</div>'
    + '<div class="stack-ai-grid-two">'
    + '<div class="stack-ai-panel">'
    + '<div class="stack-ai-panel-title">Suggested Moves</div>'
    + '<div class="stack-ai-panel-sub">Local prediction combines your current cuboid condition with saved history, then ranks the burner moves already allowed by your existing firing logic.</div>'
    + '<div class="stack-ai-action-list">' + actionHtml + '</div>'
    + '</div>'
    + '<div class="stack-ai-panel">'
    + '<div class="stack-ai-panel-title">Process Watch</div>'
    + '<div class="stack-ai-panel-sub">These are the saved-history process deviations most worth checking alongside the burner moves.</div>'
    + '<div class="stack-ai-watch-list">' + watchHtml + '</div>'
    + '</div>'
    + '</div>'
    + '<div class="stack-ai-panel">'
    + '<div class="stack-ai-panel-title">Matched Historical Cases</div>'
    + '<div class="stack-ai-panel-sub">Closest saved TST cases from local history. Follow-up notes use the next saved record when one exists within 8 hours.</div>'
    + '<div class="stack-ai-match-list">' + matchHtml + '</div>'
    + '</div>';
}

function resetCuboidAiAdvisorPanel(snapshot){
  var body = cuboidAiGetBodyEl();
  if(!body) return;
  var nextDigest = hashStringFNV1a(cuboidSafeStringify(snapshot || {}));
  if(cuboidAiAdvisorState.digest === nextDigest) return;
  cuboidAiAdvisorState.digest = nextDigest;
  cuboidAiSetRunBusy(false);

  if(!snapshot || (snapshot.heldSelection && !snapshot.entryFound)){
    cuboidAiSetStatus("No saved TST snapshot is available for the selected cuboid filter.", "warn");
    cuboidAiSetBodyHtml('<div class="stack-ai-empty">No saved cuboid TST snapshot is available for the current shift/date filter. Choose a saved TST case first, then run the local prediction.</div>');
    return;
  }

  if(!snapshot.entryFound){
    cuboidAiSetStatus("Save TST data to unlock the local AI prediction panel.", "warn");
    cuboidAiSetBodyHtml('<div class="stack-ai-empty">This panel needs at least one saved TST entry with cuboid history. Save TST data first, then click Start AI Prediction.</div>');
    return;
  }

  var sourceLabel = snapshot.filterActive ? "Saved burner + TST snapshot ready" : "Live burners + latest saved TST ready";
  cuboidAiSetStatus(sourceLabel, "ready");
  cuboidAiSetBodyHtml('<div class="stack-ai-empty">Click Start AI Prediction to compare <strong>' + hmEscapeHtml(cuboidAiFormatEntryStamp(snapshot.entryDt)) + '</strong> against saved historical TST cases and generate local suggestions.</div>');
}

function runCuboidAiPrediction(){
  var runToken = ++cuboidAiAdvisorState.runToken;
  cuboidAiSetRunBusy(true, "Analyzing...");
  cuboidAiSetStatus("Scanning local history and current cuboid snapshot...", "busy");

  setTimeout(function(){
    if(runToken !== cuboidAiAdvisorState.runToken) return;

    var snapshot = window.__auraLedgerRebuilding
      ? (getCuboidRenderSnapshot(false) || refreshCuboidRenderSnapshot(false))
      : (refreshCuboidRenderSnapshot(false) || getCuboidRenderSnapshot(false));
    var resolved = cuboidResolveConfiguredTempEntry();
    var entry = resolved && resolved.entry ? resolved.entry : null;

    if(!snapshot || (snapshot.heldSelection && !snapshot.entryFound) || !entry){
      cuboidAiSetRunBusy(false);
      if(!window.__auraLedgerRebuilding){
        cuboidAiSetStatus("Prediction stopped because no saved TST snapshot is active.", "warn");
        cuboidAiSetBodyHtml('<div class="stack-ai-empty">No saved TST snapshot is active for the current cuboid view. Pick a saved case or keep the cuboids on the latest saved TST, then run the advisor again.</div>');
      } else { try{ window.dispatchEvent(new Event("furnaceopt:done")); }catch(evErr){} }
      return;
    }

    var currentProfile = cuboidAiBuildCurrentProfile(snapshot, entry);
    var allEntries = cuboidGetSortedTempEntries();
    var parseTs = typeof window.parseIstMs === "function" ? window.parseIstMs : function(d){ return Date.parse(String(d || "").replace(" ", "T") + "+05:30"); };
    var ascAll = allEntries.filter(function(x){ return x && x.dt && isFinite(parseTs(x.dt)); }).slice().sort(function(a, b){ return parseTs(a.dt) - parseTs(b.dt); });
    /* advisor survey selector: a chosen saved survey replaces the cuboid's entry (burners + TST from that survey) */
    window.__foAt = null; window.__foNextAt = null; window.__foIsHistorical = false;
    if(window.__auraSurveyDt){
      var pick = allEntries.filter(function(x){ return x && String(x.dt || "") === String(window.__auraSurveyDt); })[0];
      if(pick){
        var pp = cuboidAiBuildProfileFromEntry(pick);
        if(pp){
          entry = pick; currentProfile = pp;
          var at = parseTs(pick.dt);
          window.__foAt = isFinite(at) ? at : null;
          var latestAsc = ascAll[ascAll.length - 1];
          window.__foIsHistorical = !latestAsc || String(pick.dt) !== String(latestAsc.dt);
          var pickIdx = ascAll.indexOf(pick);
          if(pickIdx >= 0 && pickIdx + 1 < ascAll.length){
            var nxtAt = parseTs(ascAll[pickIdx + 1].dt);
            window.__foNextAt = isFinite(nxtAt) ? nxtAt : null;
          }
        }
      }
    }
    if(!currentProfile){
      cuboidAiSetRunBusy(false);
      if(!window.__auraLedgerRebuilding){
        cuboidAiSetStatus("Prediction could not build the current cuboid profile.", "warn");
        cuboidAiSetBodyHtml('<div class="stack-ai-empty">The current cuboid data could not be profiled. Try again after reloading the cuboid view.</div>');
      } else { try{ window.dispatchEvent(new Event("furnaceopt:done")); }catch(evErr){} }
      return;
    }

    var curAt = parseTs(entry && entry.dt);
    var historyEntries = allEntries.filter(function(item){
      if(!item) return false;
      if(item === entry) return false;
      if(window.__auraSurveyDt && isFinite(curAt) && parseTs(item.dt) > curAt) return false; /* a past survey learns only from surveys before it */
      return String(item.dt || "") !== String(entry.dt || "");
    });
    var historyProfiles = [];
    for(var hi = 0; hi < historyEntries.length; hi++){
      var profile = cuboidAiBuildProfileFromEntry(historyEntries[hi]);
      if(profile) historyProfiles.push(profile);
    }
    if(typeof window.furnaceOptRun === "function"){
      try{ window.furnaceOptRun(currentProfile, historyProfiles); }catch(foErr){ console.warn("[FurnaceOpt]", foErr); }
    }
    if(window.__auraLedgerRebuilding){
      cuboidAiSetRunBusy(false);
      return;
    }

    if(!historyEntries.length){
      cuboidAiSetRunBusy(false);
      cuboidAiSetStatus("Only one saved TST case exists, so history matching is limited.", "warn");
      cuboidAiSetBodyHtml('<div class="stack-ai-empty">The panel needs more than one saved TST case to match history. Keep saving TST entries and this section will become more useful.</div>');
      return;
    }

    if(!historyProfiles.length){
      cuboidAiSetRunBusy(false);
      cuboidAiSetStatus("Saved history could not be profiled.", "warn");
      cuboidAiSetBodyHtml('<div class="stack-ai-empty">Saved TST history was found, but it could not be converted into comparison profiles yet.</div>');
      return;
    }

    var focus = cuboidAiDetermineFocus(currentProfile);
    var ascendingEntries = historyEntries.slice().sort(function(a, b){
      var ta = Date.parse(String(a && a.dt || ""));
      var tb = Date.parse(String(b && b.dt || ""));
      ta = isFinite(ta) ? ta : 0;
      tb = isFinite(tb) ? tb : 0;
      return ta - tb;
    });

    var matches = historyProfiles.map(function(profile){
      var similarity = cuboidAiCompareProfiles(currentProfile, profile);
      return {
        entry: profile.entry,
        profile: profile,
        score: similarity.score,
        distance: similarity.distance,
        shiftLabel: profile.shift || "All"
      };
    }).sort(function(a, b){
      return Number(b.score || 0) - Number(a.score || 0);
    }).slice(0, 5);

    for(var mi = 0; mi < matches.length; mi++){
      var nextEntry = cuboidAiFindFollowUpEntry(matches[mi].entry, ascendingEntries);
      matches[mi].followUp = cuboidAiSummarizeFollowUp(matches[mi].profile, nextEntry, focus);
    }

    var confidence = cuboidAiBuildConfidence(matches);
    var prediction = cuboidAiBuildPrediction(matches, focus);
    var log = {};
    var hist = {};
    try{ if(typeof loadCleaningLog === "function") log = loadCleaningLog() || {}; }catch(ignoreLogError){}
    try{ if(typeof loadCleaningHistory === "function") hist = loadCleaningHistory() || {}; }catch(ignoreHistError){}
    var actions = cuboidAiBuildFocusedActions(snapshot, focus, log, hist);
    var parameterWatch = cuboidAiBuildParameterWatch(currentProfile, historyProfiles);
    var sourceLabel = snapshot.filterActive ? "Saved burner + TST" : "Live burners + latest saved TST";
    var focusLabel = focus.type === "high"
      ? (focus.zoneLabel + " high-TST focus")
      : (focus.type === "low" ? (focus.zoneLabel + " low-TST focus") : "Balanced condition");
    var _limN = (typeof window.tstLimit === "function" ? window.tstLimit() : 970);
    var focusNote = focus.type === "high"
      ? ("Peak issue at " + focus.zoneLabel + " around PH" + focus.zone.hottest.ph + " @ " + cuboidAiFormatValue(focus.zone.hottest.temp, 1) + "°C.")
      : (focus.type === "low"
          ? ("Lowest issue at " + focus.zoneLabel + " around PH" + focus.zone.coldest.ph + " @ " + cuboidAiFormatValue(focus.zone.coldest.temp, 1) + "°C.")
          : "All four zones are inside the preferred 910°C–" + _limN + "°C band.");
    var bandLabel = currentProfile.overall.highCount > 0
      ? (currentProfile.overall.highCount + " high PH readings above " + _limN + "°C")
      : (currentProfile.overall.lowCount > 0 ? (currentProfile.overall.lowCount + " low PH readings below 910°C") : "All PH readings inside target band");
    var result = {
      confidence: confidence,
      topScore: matches.length ? matches[0].score : 0,
      matches: matches,
      followUpCount: matches.filter(function(item){ return !!item.followUp; }).length,
      actions: actions,
      parameterWatch: parameterWatch,
      prediction: prediction,
      sourceLabel: sourceLabel,
      entryStamp: cuboidAiFormatEntryStamp(snapshot.entryDt),
      shiftLabel: currentProfile.shift || "All",
      peakLabel: isFinite(currentProfile.overall.hottestTemp) ? (cuboidAiFormatValue(currentProfile.overall.hottestTemp, 1) + "°C") : "—",
      bandLabel: bandLabel,
      focusLabel: focusLabel,
      focusNote: focusNote,
      focusZoneLabel: focus.zoneLabel || "Selected zone"
    };

    cuboidAiSetRunBusy(false);
    cuboidAiSetStatus("Local AI prediction ready. Review the ranked moves and matched cases below.", "success");
    cuboidAiSetBodyHtml(cuboidAiBuildResultsHtml(result));
  }, 40);
}

function toggleHeatMapAdjustmentCard(forceOpenOrSource){
  var forceOpen = (typeof forceOpenOrSource === "boolean") ? forceOpenOrSource : null;
  var source = (forceOpenOrSource && typeof forceOpenOrSource === "object" && forceOpenOrSource.nodeType === 1)
    ? forceOpenOrSource
    : null;
  var cards = [];
  if(source && source.closest){
    var nearest = source.closest("[data-cuboid-adjust-card]");
    if(nearest) cards.push(nearest);
  }
  if(!cards.length){
    cards = Array.prototype.slice.call(document.querySelectorAll("[data-cuboid-adjust-card]"));
  }
  if(!cards.length){
    var legacy = document.getElementById("hm-adjust-card");
    if(legacy) cards = [legacy];
  }
  cards.forEach(function(card){
    var btn = card.querySelector("[data-cuboid-adjust-toggle]") || (card.id === "hm-adjust-card" ? document.getElementById("hm-adjust-toggle-btn") : null);
    if(!btn) return;
    var open = (typeof forceOpen === "boolean") ? forceOpen : card.classList.contains("hm-adjust-collapsed");
    if(open) card.classList.remove("hm-adjust-collapsed");
    else card.classList.add("hm-adjust-collapsed");
    btn.textContent = open ? "Hide" : "Show";
  });
}

/* Coalesce burst updates from dropdown/tab/button events */
var _heatMapRenderTimer = null;
/* True = next heatmap render should skip expensive cuboid texture rebuild */
window._hmSkipCuboidRefresh = false;
function requestHeatMapRender(delayMs){
  var wait = (typeof delayMs === "number" && delayMs >= 0) ? delayMs : 120;
  if(_heatMapRenderTimer) clearTimeout(_heatMapRenderTimer);
  _heatMapRenderTimer = setTimeout(function(){
    _heatMapRenderTimer = null;
    if(typeof renderHeatMap === "function") renderHeatMap();
  }, wait);
}

function onHeatMapShiftChanged(){
  requestHeatMapRender(90);
}

function onHeatMapDateChanged(){
  requestHeatMapRender(90);
}

function clearHeatMapDateFilter(){
  var inp = document.getElementById("hm-date-input");
  if(inp) inp.value = "";
  requestHeatMapRender(90);
}

var _twinCuboidFilterTimer = null;

function normalizeTwinCuboidShift(raw){
  var s = String(raw || "All").trim();
  if(s === "Morning" || s === "Evening" || s === "Night") return s;
  return "All";
}

function twinCuboidHasSpecificSelection(shift, date){
  return !!String(date || "").trim();
}

function getTwinCuboidSelectedShift(){
  var sel = document.getElementById("stack-cuboid-shift-select");
  return normalizeTwinCuboidShift(sel ? sel.value : "All");
}

function getTwinCuboidSelectedDate(){
  var input = document.getElementById("stack-cuboid-date-input");
  var value = input ? String(input.value || "").trim() : "";
  if(input){
    var todayIso = new Date().toISOString().slice(0, 10);
    input.max = todayIso;
    if(value && value > todayIso){
      input.value = todayIso;
      value = todayIso;
    }
  }
  return value;
}

function openTwinCuboidDatePicker(event){
  var input = document.getElementById("stack-cuboid-date-input");
  if(!input) return;
  var target = event && event.target ? event.target : null;
  if(target && target === input) return;
  if(event && typeof event.preventDefault === "function") event.preventDefault();
  if(event && typeof event.stopPropagation === "function") event.stopPropagation();
  try{
    if(typeof input.showPicker === "function"){
      input.showPicker();
      return;
    }
  }catch(e){}
  try{ input.focus({ preventScroll:true }); }catch(e){ try{ input.focus(); }catch(err){} }
  try{ input.click(); }catch(e){}
}

function cuboidGetSortedTempEntries(){
  var list = Array.isArray(tempDataEntries) && tempDataEntries.length
    ? tempDataEntries.slice()
    : getAllTempEntries().slice();
  list.sort(function(a, b){
    var ta = Date.parse(String(a && (a.dt || a.date || a.createdAt || a.created_at) || ""));
    var tb = Date.parse(String(b && (b.dt || b.date || b.createdAt || b.created_at) || ""));
    ta = isFinite(ta) ? ta : 0;
    tb = isFinite(tb) ? tb : 0;
    return tb - ta;
  });
  return list;
}

function cuboidResolveConfiguredTempEntry(){
  var selectedShift = getTwinCuboidSelectedShift();
  var selectedDate = getTwinCuboidSelectedDate();
  var filterActive = twinCuboidHasSpecificSelection(selectedShift, selectedDate);
  var list = cuboidGetSortedTempEntries();
  if(filterActive && selectedShift !== "All"){
    list = list.filter(function(entry){
      return String((entry && entry.shift) || "") === selectedShift;
    });
  }
  return {
    selectedShift: selectedShift,
    selectedDate: selectedDate,
    filterActive: filterActive,
    entry: resolveHeatMapEntryByDateValue(list, filterActive ? selectedDate : "latest"),
    entries: list
  };
}

function formatTwinCuboidEntryStamp(rawDt){
  var parts = (typeof formatTempEntryDateTime === "function")
    ? formatTempEntryDateTime(rawDt)
    : { date:String(rawDt || "").trim(), time:"" };
  if(!parts || !parts.date) return "Latest";
  return parts.time ? (parts.date + " · " + parts.time) : parts.date;
}

function renderTwinCuboidFilterUi(snapshot){
  var badge = document.getElementById("stack-cuboid-filter-badge");
  var banner = document.getElementById("stack-cuboid-filter-banner");
  if(!badge && !banner) return;

  var view = (snapshot && typeof snapshot === "object") ? snapshot : null;
  if(!view){
    var resolved = cuboidResolveConfiguredTempEntry();
    var resolvedEntry = resolved.entry || null;
    view = {
      filterShift: resolved.selectedShift,
      filterDate: resolved.selectedDate,
      filterActive: !!resolved.filterActive,
      entryFound: !!resolvedEntry,
      entryShift: resolvedEntry && (resolvedEntry.selectedShift || resolvedEntry.shift) ? (resolvedEntry.selectedShift || resolvedEntry.shift) : resolved.selectedShift,
      entryDt: resolvedEntry && resolvedEntry.dt ? resolvedEntry.dt : (resolved.filterActive ? "No Saved Snapshot" : "No Saved TST"),
      burnerSource: resolved.filterActive ? "saved" : "live",
      openingSource: resolved.filterActive ? "saved" : "live",
      cleaningSource: "live"
    };
  }

  var heldSelection = !!view.heldSelection;
  var selectedShift = normalizeTwinCuboidShift((heldSelection ? view.heldShift : view.filterShift) || "All");
  var selectedDate = String(heldSelection ? view.heldDate : view.filterDate || "").trim();
  var filterActive = heldSelection ? !!selectedDate : !!view.filterActive;
  var entryFound = !!view.entryFound;
  var actualShift = normalizeTwinCuboidShift(view.entryShift || view.selectedShift || selectedShift);
  var entryStamp = (entryFound && view.entryDt && view.entryDt !== "No Saved TST" && view.entryDt !== "No Saved Snapshot")
    ? formatTwinCuboidEntryStamp(view.entryDt)
    : "";

  var shiftColors = {Morning:"#34d399", Evening:"#fb923c", Night:"#818cf8", All:"#7dd3fc"};
  var shiftIcons = {Morning:"🌅", Evening:"🌆", Night:"🌙", All:"🕘"};
  var shiftText = actualShift !== "All" ? actualShift : selectedShift;
  var shiftColor = shiftColors[shiftText] || shiftColors.All;
  var shiftIcon = shiftIcons[shiftText] || shiftIcons.All;

  if(heldSelection){
    var heldLabel = selectedShift === "All"
      ? ("No snapshot for " + formatTwinCuboidEntryStamp(selectedDate))
      : ("No " + selectedShift + " snapshot for " + formatTwinCuboidEntryStamp(selectedDate));
    if(badge){
      badge.classList.add("is-empty");
      badge.innerHTML = '<span>' + heldLabel + '</span><span style="opacity:0.72;">•</span><span>Showing previous cuboid data</span>';
    }
    if(banner){
      banner.classList.add("is-empty");
      banner.style.display = "flex";
      banner.innerHTML =
        '<span style="font-size:14px;">⚠️</span>' +
        '<span>' + heldLabel + '. Cuboids are still showing the previous valid data.</span>';
    }
    return;
  }

  if(entryFound){
    var latestLabel = filterActive ? "Saved Burner + TST" : "Live Burners + Latest TST";
    if(badge){
      badge.classList.remove("is-empty");
      badge.innerHTML = '<span>' + latestLabel + '</span><span style="opacity:0.76;">•</span><span style="color:' + shiftColor + ';font-weight:800;">' + shiftText + '</span><span style="opacity:0.76;">•</span><span>' + entryStamp + '</span>';
    }
    if(banner){
      banner.classList.remove("is-empty");
      banner.style.display = "flex";
      banner.innerHTML =
        '<span style="font-size:14px;">' + shiftIcon + '</span>' +
        (filterActive
          ? ('<span>Both cuboids are showing saved burner state and opening with <strong style="color:' + shiftColor + ';">' + shiftText + ' shift</strong> TST from <strong>' + entryStamp + '</strong>. Cleaning stays live.</span>')
          : ('<span>Both cuboids are showing live burner state, opening, and cleaning with latest saved <strong style="color:' + shiftColor + ';">' + shiftText + ' shift</strong> TST from <strong>' + entryStamp + '</strong>.</span>'));
    }
    return;
  }

  var noDataMsg = filterActive
    ? (selectedDate
        ? (selectedShift === "All" ? ("No saved cuboid snapshot for " + selectedDate + ". Live burner state, opening, and cleaning are still shown.") : ("No saved " + selectedShift + " shift cuboid snapshot for " + selectedDate + ". Live burner state, opening, and cleaning are still shown."))
        : (selectedShift === "All" ? "No saved cuboid snapshot found. Live burner state, opening, and cleaning are still shown." : ("No saved " + selectedShift + " shift cuboid snapshot found. Live burner state, opening, and cleaning are still shown.")))
    : (selectedDate
        ? (selectedShift === "All" ? ("No saved TST data for " + selectedDate + ". Live burner state, opening, and cleaning are still shown.") : ("No " + selectedShift + " shift TST data for " + selectedDate + ". Live burner state, opening, and cleaning are still shown."))
        : (selectedShift === "All" ? "No saved TST data available yet. Live burner state, opening, and cleaning are still shown." : ("No saved " + selectedShift + " shift TST data. Live burner state, opening, and cleaning are still shown.")));
  var noDataDateLabel = selectedDate ? formatTwinCuboidEntryStamp(selectedDate) : "";

  if(badge){
    badge.classList.add("is-empty");
    if(selectedShift !== "All" || noDataDateLabel){
      badge.innerHTML = '<span>' + (filterActive ? 'Live Burners • No Snapshot' : 'Live Burners • No TST') + '</span>'
        + (selectedShift !== "All" ? ('<span style="opacity:0.72;">•</span><span style="font-weight:800;">' + selectedShift + '</span>') : '')
        + (noDataDateLabel ? ('<span style="opacity:0.72;">•</span><span>' + noDataDateLabel + '</span>') : '');
    }else{
      badge.textContent = filterActive ? "Live Burners • No Snapshot" : "Live Burners • No Saved TST";
    }
  }
  if(banner){
    banner.classList.add("is-empty");
    banner.style.display = "flex";
    banner.innerHTML = '<span style="font-size:14px;">⚠️</span><span>' + noDataMsg + '</span>';
  }
}

function requestTwinCuboidFilterApply(delayMs, force){
  var wait = (typeof delayMs === "number" && delayMs >= 0) ? delayMs : 90;
  if(_twinCuboidFilterTimer) clearTimeout(_twinCuboidFilterTimer);
  _twinCuboidFilterTimer = setTimeout(function(){
    _twinCuboidFilterTimer = null;
    if(typeof invalidateCuboidRefreshCaches === "function") invalidateCuboidRefreshCaches();
    var snapshot = (typeof refreshCuboidRenderSnapshot === "function") ? refreshCuboidRenderSnapshot(!!force) : null;
    renderTwinCuboidFilterUi(snapshot);
    if(typeof ensureCuboidViewerLoaded === "function" && typeof isCuboidTabActive === "function" && isCuboidTabActive()){
      ensureCuboidViewerLoaded(false);
    }
    if(typeof scheduleCuboidFrameDataPush === "function") scheduleCuboidFrameDataPush(0, true);
    if(typeof scheduleCuboidPanelRefresh === "function") scheduleCuboidPanelRefresh(20, true);
  }, wait);
}

function onTwinCuboidShiftChanged(){
  requestTwinCuboidFilterApply(90, true);
}

function onTwinCuboidDateChanged(){
  requestTwinCuboidFilterApply(90, true);
}

function clearTwinCuboidDateFilter(){
  var shiftSel = document.getElementById("stack-cuboid-shift-select");
  var input = document.getElementById("stack-cuboid-date-input");
  if(shiftSel) shiftSel.value = "All";
  if(input) input.value = "";
  requestTwinCuboidFilterApply(0, true);
}
