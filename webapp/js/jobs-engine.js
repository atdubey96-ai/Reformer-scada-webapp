(function(){
  var JOBS_REFORMER_STORAGE_KEY = "scadaJobsReformerStateV1";
  var JOBS_REFORMER_QUEUE_KEY = "scadaJobsReformerQueuedExportV1";
  var JOBS_REFORMER_LAST_SNAPSHOT_KEY = "scadaJobsReformerLastSnapshotV1";
  var JOBS_REFORMER_LAST_IMPORTED_DIGEST_KEY = "scadaJobsReformerLastImportedDigestV1";
  var JOBS_REFORMER_PENDING_DIGEST_KEY = "scadaJobsReformerPendingDigestV1";
  var JOBS_REFORMER_FILE_NAME = "Jobs_Reformer_Register.json";
  var JOBS_REFORMER_EXPORT_DEBOUNCE_MS = 1200;
  var JOBS_REFORMER_AUTO_SYNC_MS = 70000;
  var JOBS_REFORMER_STATUS_CYCLE = ["pending", "in-progress", "done"];
  var JOBS_REFORMER_TYPES = ["shutdown", "routine", "emergency", "inspection", "modification"];
  var JOBS_REFORMER_PRIORITIES = ["low", "medium", "high"];
  var jobsReformerState = {
    initialized: false,
    eventsBound: false,
    onlineBound: false,
    jobs: [],
    editingJobId: "",
    selectedType: "shutdown",
    selectedPri: "low",
    activeFilter: "all",
    lastLocalSavedAt: "",
    lastServerSyncAt: "",
    lastAutoImportMs: 0,
    syncMessage: "Waiting for first sync",
    syncTone: "warn",
    exportTimer: 0,
    syncTimer: 0,
    clockTimer: 0,
    exportPromise: null,
    importPromise: null
  };

  function getJobsReformerEl(id){
    return document.getElementById(id);
  }

  function jobsReformerIsActive(){
    var panel = getJobsReformerEl("tab-jobsreformer");
    return !!(panel && panel.classList.contains("tab-active"));
  }

  function jobsReformerIsSyncEnabled(){
    return !!(typeof SERVER_SYNC_ENABLED === "undefined" || SERVER_SYNC_ENABLED);
  }

  function jobsReformerHasSupabaseConfig(){
    return jobsReformerIsSyncEnabled()
      && typeof fetch === "function"
      && !!getScadaServerApiBase();
  }

  function jobsReformerEncodeText(text){
    var raw = String(text == null ? "" : text);
    try{
      if(typeof TextEncoder === "function"){
        var bytes = new TextEncoder().encode(raw);
        var chunkSize = 32768;
        var binary = "";
        for(var i = 0; i < bytes.length; i += chunkSize){
          var chunk = bytes.subarray(i, i + chunkSize);
          binary += String.fromCharCode.apply(null, chunk);
        }
        return btoa(binary);
      }
      return btoa(unescape(encodeURIComponent(raw)));
    }catch(e){
      return "";
    }
  }

  function jobsReformerDecodeText(base64){
    try{
      var binary = atob(String(base64 || ""));
      if(typeof TextDecoder === "function"){
        var bytes = new Uint8Array(binary.length);
        for(var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return new TextDecoder().decode(bytes);
      }
      return decodeURIComponent(escape(binary));
    }catch(e){
      return "";
    }
  }

  function jobsReformerEscapeHtml(value){
    var div = document.createElement("div");
    div.textContent = String(value == null ? "" : value);
    return div.innerHTML;
  }

  function jobsReformerGenerateId(){
    return "job_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function jobsReformerNormalizeType(type){
    var value = String(type || "shutdown").toLowerCase();
    return JOBS_REFORMER_TYPES.indexOf(value) >= 0 ? value : "shutdown";
  }

  function jobsReformerNormalizePriority(priority){
    var value = String(priority || "low").toLowerCase();
    return JOBS_REFORMER_PRIORITIES.indexOf(value) >= 0 ? value : "low";
  }

  function jobsReformerNormalizeStatus(status){
    var value = String(status || "pending").toLowerCase();
    return JOBS_REFORMER_STATUS_CYCLE.indexOf(value) >= 0 ? value : "pending";
  }

  function jobsReformerNormalizeJob(job, index){
    job = job && typeof job === "object" ? job : {};
    var created = String(job.created || job.created_at || new Date(Date.now() - (index || 0) * 1000).toISOString());
    var updated = String(job.updated || job.updated_at || created);
    return {
      id: job.id ? String(job.id) : jobsReformerGenerateId(),
      title: String(job.title || job.name || "Untitled job"),
      desc: String(job.desc || job.description || ""),
      type: jobsReformerNormalizeType(job.type),
      priority: jobsReformerNormalizePriority(job.priority || job.pri),
      location: String(job.location || ""),
      assigned: String(job.assigned || ""),
      status: jobsReformerNormalizeStatus(job.status),
      created: created,
      updated: updated
    };
  }

  function jobsReformerNormalizeJobs(list){
    if(!Array.isArray(list)) return [];
    return list.map(function(job, index){
      return jobsReformerNormalizeJob(job, index);
    });
  }

  function jobsReformerFormatTime(value){
    if(!value) return "—";
    try{
      var d = value instanceof Date ? value : new Date(value);
      if(!isFinite(d.getTime())) return "—";
      return d.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata"
      }) + " · " + d.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "Asia/Kolkata"
      }) + " IST";
    }catch(e){
      return "—";
    }
  }

  function jobsReformerFormatCardTime(value){
    if(!value) return "—";
    try{
      var d = value instanceof Date ? value : new Date(value);
      if(!isFinite(d.getTime())) return "—";
      return d.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata"
      }) + "  " + d.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "Asia/Kolkata"
      });
    }catch(e){
      return "—";
    }
  }

  function jobsReformerTitleCase(value){
    return String(value || "").replace(/-/g, " ").replace(/\b[a-z]/g, function(ch){
      return ch.toUpperCase();
    });
  }

  function loadJobsReformerLocalState(){
    try{
      var raw = localStorage.getItem(JOBS_REFORMER_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    }catch(e){
      return null;
    }
  }

  function saveJobsReformerLocalState(){
    try{
      localStorage.setItem(JOBS_REFORMER_STORAGE_KEY, JSON.stringify({
        version: 1,
        jobs: jobsReformerState.jobs,
        selectedType: jobsReformerState.selectedType,
        selectedPri: jobsReformerState.selectedPri,
        activeFilter: jobsReformerState.activeFilter,
        lastLocalSavedAt: jobsReformerState.lastLocalSavedAt || ""
      }));
    }catch(e){}
  }

  function loadJobsReformerQueuedExport(){
    try{
      var raw = localStorage.getItem(JOBS_REFORMER_QUEUE_KEY);
      if(!raw) return null;
      var obj = JSON.parse(raw);
      if(!obj || typeof obj !== "object" || !obj.data_base64) return null;
      if(!getJobsReformerPendingDigest()){
        var digest = makeServerPayloadDigest(obj);
        if(digest) setJobsReformerPendingDigest(digest);
      }
      return obj;
    }catch(e){
      return null;
    }
  }

  function saveJobsReformerQueuedExport(payload){
    try{
      localStorage.setItem(JOBS_REFORMER_QUEUE_KEY, JSON.stringify(payload));
    }catch(e){}
    var digest = makeServerPayloadDigest(payload);
    if(digest) setJobsReformerPendingDigest(digest);
  }

  function clearJobsReformerQueuedExport(){
    try{
      localStorage.removeItem(JOBS_REFORMER_QUEUE_KEY);
    }catch(e){}
    clearJobsReformerPendingDigest();
  }

  function loadJobsReformerSnapshot(){
    try{
      var raw = localStorage.getItem(JOBS_REFORMER_LAST_SNAPSHOT_KEY);
      if(!raw) return null;
      var obj = JSON.parse(raw);
      if(!obj || typeof obj !== "object" || !obj.data_base64) return null;
      return obj;
    }catch(e){
      return null;
    }
  }

  function saveJobsReformerSnapshot(payload){
    try{
      if(!payload || !payload.data_base64) return;
      localStorage.setItem(JOBS_REFORMER_LAST_SNAPSHOT_KEY, JSON.stringify({
        file_name: payload.file_name || JOBS_REFORMER_FILE_NAME,
        data_base64: payload.data_base64,
        uploaded_by: payload.uploaded_by || null,
        created_at: payload.created_at || payload.saved_at || new Date().toISOString(),
        saved_at: payload.saved_at || new Date().toISOString()
      }));
    }catch(e){}
  }

  function getJobsReformerLastImportedDigest(){
    try{
      return String(localStorage.getItem(JOBS_REFORMER_LAST_IMPORTED_DIGEST_KEY) || "");
    }catch(e){
      return "";
    }
  }

  function setJobsReformerLastImportedDigest(digest){
    try{
      localStorage.setItem(JOBS_REFORMER_LAST_IMPORTED_DIGEST_KEY, String(digest || ""));
    }catch(e){}
  }

  function getJobsReformerPendingDigest(){
    try{
      return String(localStorage.getItem(JOBS_REFORMER_PENDING_DIGEST_KEY) || "");
    }catch(e){
      return "";
    }
  }

  function setJobsReformerPendingDigest(digest){
    try{
      localStorage.setItem(JOBS_REFORMER_PENDING_DIGEST_KEY, String(digest || ""));
    }catch(e){}
  }

  function clearJobsReformerPendingDigest(){
    try{
      localStorage.removeItem(JOBS_REFORMER_PENDING_DIGEST_KEY);
    }catch(e){}
  }

  function jobsReformerGetUploadedBy(){
    var emp = getJobsReformerEl("operatorEmpId");
    var text = emp ? String(emp.textContent || "").trim() : "";
    return text && text !== "—" ? text : "Jobs Reformer";
  }

  function jobsReformerBuildDataset(){
    return {
      version: 1,
      saved_at: jobsReformerState.lastLocalSavedAt || new Date().toISOString(),
      jobs: jobsReformerState.jobs
    };
  }

  function jobsReformerBuildServerPayload(){
    return {
      file_name: JOBS_REFORMER_FILE_NAME,
      data_base64: jobsReformerEncodeText(JSON.stringify(jobsReformerBuildDataset())),
      uploaded_by: jobsReformerGetUploadedBy()
    };
  }

  function jobsReformerParseDataset(payload){
    try{
      var text = jobsReformerDecodeText(payload && payload.data_base64);
      if(!text) return null;
      var parsed = JSON.parse(text);
      if(Array.isArray(parsed)){
        return { jobs: jobsReformerNormalizeJobs(parsed), saved_at: "" };
      }
      return {
        jobs: jobsReformerNormalizeJobs(parsed && parsed.jobs),
        saved_at: parsed && parsed.saved_at ? String(parsed.saved_at) : ""
      };
    }catch(e){
      return null;
    }
  }

  function jobsReformerSetSyncState(message, tone){
    jobsReformerState.syncMessage = String(message || "");
    jobsReformerState.syncTone = tone || "warn";
    renderJobsReformerSyncMeta();
  }

  function renderJobsReformerSyncMeta(){
    var stateEl = getJobsReformerEl("jobsdash-sync-state");
    var localEl = getJobsReformerEl("jobsdash-local-save");
    var serverEl = getJobsReformerEl("jobsdash-server-sync");
    var pendingEl = getJobsReformerEl("jobsdash-pending-upload");
    var countEl = getJobsReformerEl("jobsdash-register-count");
    if(localEl) localEl.textContent = jobsReformerFormatTime(jobsReformerState.lastLocalSavedAt);
    if(serverEl) serverEl.textContent = jobsReformerFormatTime(jobsReformerState.lastServerSyncAt);
    if(pendingEl) pendingEl.textContent = loadJobsReformerQueuedExport() ? "Yes" : "No";
    if(countEl) countEl.textContent = String(jobsReformerState.jobs.length);
    if(stateEl){
      stateEl.textContent = jobsReformerState.syncMessage || "Ready";
      stateEl.classList.remove("is-ok", "is-warn", "is-bad");
      stateEl.classList.add(
        jobsReformerState.syncTone === "ok" ? "is-ok" :
        jobsReformerState.syncTone === "bad" ? "is-bad" :
        "is-warn"
      );
    }
  }

  function renderJobsReformerSelectors(){
    Array.prototype.forEach.call(document.querySelectorAll("#jobsdash-type-grid .jobsdash-toggle"), function(btn){
      btn.classList.toggle("is-active", btn.getAttribute("data-type") === jobsReformerState.selectedType);
    });
    Array.prototype.forEach.call(document.querySelectorAll("#jobsdash-priority-grid .jobsdash-toggle"), function(btn){
      btn.classList.toggle("is-active", btn.getAttribute("data-pri") === jobsReformerState.selectedPri);
    });
    Array.prototype.forEach.call(document.querySelectorAll("#tab-jobsreformer .jobsdash-filter"), function(btn){
      btn.classList.toggle("is-active", btn.getAttribute("data-filter") === jobsReformerState.activeFilter);
    });
  }

  function getJobsReformerEditingJob(){
    if(!jobsReformerState.editingJobId) return null;
    return jobsReformerState.jobs.find(function(job){
      return String(job.id) === String(jobsReformerState.editingJobId);
    }) || null;
  }

  function renderJobsReformerFormState(){
    var titleEl = getJobsReformerEl("jobsdash-form-title");
    var subEl = getJobsReformerEl("jobsdash-form-sub");
    var chipEl = getJobsReformerEl("jobsdash-edit-chip");
    var submitEl = getJobsReformerEl("jobsdash-submit-btn");
    var cancelEl = getJobsReformerEl("jobsdash-cancel-btn");
    var editingJob = getJobsReformerEditingJob();
    if(titleEl) titleEl.textContent = editingJob ? "Edit Job" : "Log New Job";
    if(subEl){
      subEl.textContent = editingJob
        ? "Update the selected reformer job entry and save it back to the register."
        : "Create a new reformer activity or issue entry.";
    }
    if(chipEl){
      chipEl.classList.toggle("is-active", !!editingJob);
      chipEl.textContent = editingJob ? ("Editing: " + String(editingJob.title || "Selected Job")) : "Editing selected job";
    }
    if(submitEl) submitEl.textContent = editingJob ? "Update Job" : "Add Job";
    if(cancelEl) cancelEl.style.display = editingJob ? "inline-flex" : "none";
  }

  function renderJobsReformerList(){
    var listEl = getJobsReformerEl("jobsdash-list");
    var searchEl = getJobsReformerEl("jobsdash-search");
    var countEl = getJobsReformerEl("jobsdash-list-count");
    var totalEl = getJobsReformerEl("jobsdash-total-count");
    var pendingEl = getJobsReformerEl("jobsdash-pending-count");
    var progressEl = getJobsReformerEl("jobsdash-progress-count");
    var doneEl = getJobsReformerEl("jobsdash-done-count");
    var jobs = jobsReformerState.jobs.slice();
    var query = String(searchEl && searchEl.value ? searchEl.value : "").trim().toLowerCase();

    if(totalEl) totalEl.textContent = String(jobs.length);
    if(pendingEl) pendingEl.textContent = String(jobs.filter(function(job){ return job.status === "pending"; }).length);
    if(progressEl) progressEl.textContent = String(jobs.filter(function(job){ return job.status === "in-progress"; }).length);
    if(doneEl) doneEl.textContent = String(jobs.filter(function(job){ return job.status === "done"; }).length);

    if(jobsReformerState.activeFilter !== "all"){
      jobs = jobs.filter(function(job){
        return job.status === jobsReformerState.activeFilter;
      });
    }
    if(query){
      jobs = jobs.filter(function(job){
        return [
          job.title,
          job.desc,
          job.location,
          job.assigned,
          job.type,
          job.priority
        ].join(" ").toLowerCase().indexOf(query) >= 0;
      });
    }

    if(countEl){
      countEl.textContent = "Showing " + jobs.length + " of " + jobsReformerState.jobs.length + " jobs";
    }
    if(!listEl) return;

    if(!jobs.length){
      listEl.innerHTML = [
        '<div class="jobsdash-empty">',
          '<div class="jobsdash-empty-icon">⚙</div>',
          '<div class="jobsdash-empty-title">' + jobsReformerEscapeHtml(jobsReformerState.jobs.length ? "No matching jobs" : "No jobs logged yet") + '</div>',
          '<div class="jobsdash-empty-copy">' + jobsReformerEscapeHtml(jobsReformerState.jobs.length ? "Change the filter or search text to see matching register entries." : "The reformer jobs register is ready. Add the first shutdown, inspection, routine, emergency, or modification job from the left panel.") + '</div>',
        '</div>'
      ].join("");
      return;
    }

    listEl.innerHTML = jobs.map(function(job){
      var statusLabel = job.status === "in-progress"
        ? "In Progress"
        : job.status === "done"
          ? "Done"
          : "Pending";
      var tags = [
        '<span class="jobsdash-tag is-' + jobsReformerEscapeHtml(job.type) + '">' + jobsReformerEscapeHtml(jobsReformerTitleCase(job.type)) + '</span>',
        '<span class="jobsdash-tag is-pri-' + jobsReformerEscapeHtml(job.priority) + '">' + jobsReformerEscapeHtml(jobsReformerTitleCase(job.priority)) + '</span>'
      ];
      if(job.location){
        tags.push('<span class="jobsdash-tag">' + jobsReformerEscapeHtml(job.location) + '</span>');
      }
      if(job.assigned){
        tags.push('<span class="jobsdash-tag">Assigned: ' + jobsReformerEscapeHtml(job.assigned) + '</span>');
      }
      return [
        '<article class="jobsdash-card' + (job.status === "done" ? ' is-done' : '') + '" data-type="' + jobsReformerEscapeHtml(job.type) + '">',
          '<div>',
            '<div class="jobsdash-card-title">' + jobsReformerEscapeHtml(job.title) + '</div>',
            (job.desc ? '<div class="jobsdash-card-desc">' + jobsReformerEscapeHtml(job.desc) + '</div>' : ''),
            '<div class="jobsdash-card-tags">' + tags.join("") + '</div>',
            '<div class="jobsdash-card-date">Logged: ' + jobsReformerEscapeHtml(jobsReformerFormatCardTime(job.created)) + '</div>',
          '</div>',
          '<div class="jobsdash-card-actions">',
            '<button type="button" class="jobsdash-status-btn ' + (job.status === "in-progress" ? 'is-progress' : job.status === "done" ? 'is-done' : 'is-pending') + '" data-job-id="' + jobsReformerEscapeHtml(String(job.id)) + '" onclick="cycleJobsReformerStatus(this.dataset.jobId)">' + jobsReformerEscapeHtml(statusLabel) + '</button>',
            '<button type="button" class="jobsdash-edit-btn" data-job-id="' + jobsReformerEscapeHtml(String(job.id)) + '" onclick="editJobsReformerJob(this.dataset.jobId)">Edit</button>',
            '<button type="button" class="jobsdash-delete-btn" data-job-id="' + jobsReformerEscapeHtml(String(job.id)) + '" onclick="deleteJobsReformerJob(this.dataset.jobId)">Delete</button>',
          '</div>',
        '</article>'
      ].join("");
    }).join("");
  }

  function renderJobsReformerFromState(){
    renderJobsReformerSelectors();
    renderJobsReformerFormState();
    renderJobsReformerList();
    renderJobsReformerSyncMeta();
  }

  function jobsReformerTickClock(){
    var clockEl = getJobsReformerEl("jobsdash-clock");
    if(!clockEl) return;
    var now = new Date();
    clockEl.textContent = now.toLocaleTimeString("en-IN", {
      hour12: false,
      timeZone: "Asia/Kolkata"
    }) + " IST · " + now.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kolkata"
    });
  }

  function jobsReformerResetForm(){
    var titleEl = getJobsReformerEl("jobsdash-title");
    var descEl = getJobsReformerEl("jobsdash-desc");
    var locationEl = getJobsReformerEl("jobsdash-location");
    var assignedEl = getJobsReformerEl("jobsdash-assigned");
    if(titleEl) titleEl.value = "";
    if(descEl) descEl.value = "";
    if(locationEl) locationEl.value = "";
    if(assignedEl) assignedEl.value = "";
    if(titleEl) titleEl.focus();
  }

  function cancelEditJobsReformer(){
    jobsReformerState.editingJobId = "";
    renderJobsReformerFormState();
    jobsReformerResetForm();
  }

  function editJobsReformerJob(id){
    var job = jobsReformerState.jobs.find(function(item){
      return String(item.id) === String(id);
    });
    var titleEl = getJobsReformerEl("jobsdash-title");
    var descEl = getJobsReformerEl("jobsdash-desc");
    var locationEl = getJobsReformerEl("jobsdash-location");
    var assignedEl = getJobsReformerEl("jobsdash-assigned");
    if(!job) return;
    jobsReformerState.editingJobId = String(job.id);
    jobsReformerState.selectedType = jobsReformerNormalizeType(job.type);
    jobsReformerState.selectedPri = jobsReformerNormalizePriority(job.priority);
    if(titleEl) titleEl.value = String(job.title || "");
    if(descEl) descEl.value = String(job.desc || "");
    if(locationEl) locationEl.value = String(job.location || "");
    if(assignedEl) assignedEl.value = String(job.assigned || "");
    renderJobsReformerFromState();
    if(titleEl){
      titleEl.focus();
      try{
        titleEl.setSelectionRange(titleEl.value.length, titleEl.value.length);
      }catch(e){}
    }
    var formPanel = document.querySelector("#tab-jobsreformer .jobsdash-form-panel");
    if(formPanel && typeof formPanel.scrollIntoView === "function"){
      formPanel.scrollIntoView({ block:"start", behavior:"smooth" });
    }
  }

  function jobsReformerPersistLocal(queueExport){
    jobsReformerState.lastLocalSavedAt = new Date().toISOString();
    saveJobsReformerLocalState();
    renderJobsReformerFromState();
    if(queueExport !== false){
      scheduleJobsReformerExport();
    }
  }

  function scheduleJobsReformerExport(){
    var payload = jobsReformerBuildServerPayload();
    if(!payload.data_base64){
      jobsReformerSetSyncState("Could not encode jobs register", "bad");
      return;
    }
    saveJobsReformerQueuedExport(payload);
    jobsReformerSetSyncState("Pending upload to central server", "warn");
    if(jobsReformerState.exportTimer){
      clearTimeout(jobsReformerState.exportTimer);
    }
    jobsReformerState.exportTimer = setTimeout(function(){
      jobsReformerState.exportTimer = 0;
      flushJobsReformerQueuedExport(false).catch(function(){});
    }, JOBS_REFORMER_EXPORT_DEBOUNCE_MS);
  }

  async function jobsReformerFetchLatestRow(){
    if(!jobsReformerHasSupabaseConfig()) return null;
    return await fetchLatestServerReportViaRelay(JOBS_REFORMER_FILE_NAME);
  }

  async function jobsReformerInsertRow(payload){
    if(!jobsReformerHasSupabaseConfig()) return false;
    return await insertServerReportViaRelay(payload);
  }

  async function flushJobsReformerQueuedExport(showMsg){
    if(jobsReformerState.exportPromise) return jobsReformerState.exportPromise;
    jobsReformerState.exportPromise = (async function(){
      var pending = loadJobsReformerQueuedExport();
      if(!pending || !pending.data_base64){
        renderJobsReformerSyncMeta();
        return true;
      }
      if(typeof isUserLoggedIn === "function" && !isUserLoggedIn()){
        jobsReformerSetSyncState("Sign in required before sync", "bad");
        return false;
      }
      if(typeof navigator !== "undefined" && navigator.onLine === false){
        jobsReformerSetSyncState("Offline. Upload kept queued.", "warn");
        return false;
      }
      if(!jobsReformerHasSupabaseConfig()){
        jobsReformerSetSyncState("Server sync unavailable. Kept locally.", "bad");
        return false;
      }
      jobsReformerSetSyncState("Syncing register to central server...", "warn");
      var ok = await jobsReformerInsertRow(pending);
      if(ok){
        clearJobsReformerQueuedExport();
        saveJobsReformerSnapshot({
          file_name: pending.file_name,
          data_base64: pending.data_base64,
          uploaded_by: pending.uploaded_by,
          created_at: new Date().toISOString(),
          saved_at: new Date().toISOString()
        });
        setJobsReformerLastImportedDigest(makeServerPayloadDigest(pending));
        jobsReformerState.lastServerSyncAt = new Date().toISOString();
        jobsReformerSetSyncState("Synced to central server", "ok");
        if(showMsg && typeof showToast === "function"){
          showSaveActionToast("✅ Jobs Reformer synced to central server");
        }
        return true;
      }
      jobsReformerSetSyncState("Sync failed. Upload kept queued.", "bad");
      if(showMsg && typeof showToast === "function"){
        showSaveActionToast("📶 Jobs Reformer sync failed. Upload kept queued.");
      }
      return false;
    })();
    try{
      return await jobsReformerState.exportPromise;
    }finally{
      jobsReformerState.exportPromise = null;
      renderJobsReformerSyncMeta();
    }
  }

  async function importJobsReformerFromServer(showMsg){
    if(jobsReformerState.importPromise) return jobsReformerState.importPromise;
    jobsReformerState.importPromise = (async function(){
      if(loadJobsReformerQueuedExport()){
        jobsReformerSetSyncState("Pending local upload blocks import", "warn");
        if(showMsg && typeof showToast === "function"){
          showActionToast("⚠ Jobs Reformer has pending local changes. Sync Now before importing.");
        }
        return false;
      }
      if(typeof isUserLoggedIn === "function" && !isUserLoggedIn()){
        jobsReformerSetSyncState("Sign in required before import", "bad");
        return false;
      }
      if(typeof navigator !== "undefined" && navigator.onLine === false){
        jobsReformerSetSyncState("Offline. Using local jobs register.", "warn");
        if(showMsg && typeof showToast === "function"){
          showActionToast("📴 Jobs Reformer is offline. Using local register.");
        }
        return false;
      }
      if(!jobsReformerHasSupabaseConfig()){
        jobsReformerSetSyncState("Server sync unavailable", "bad");
        if(showMsg && typeof showToast === "function"){
          showActionToast("⚠ Server sync is unavailable for Jobs Reformer.");
        }
        return false;
      }
      jobsReformerSetSyncState("Checking central jobs register...", "warn");
      var row = await jobsReformerFetchLatestRow();
      if(!row || !row.data_base64){
        jobsReformerSetSyncState("No central jobs register found yet", "warn");
        if(showMsg && typeof showToast === "function"){
          showActionToast("ℹ No central Jobs Reformer register found yet.");
        }
        return false;
      }
      var rowDigest = makeServerPayloadDigest(row);
      if(rowDigest && rowDigest === getJobsReformerLastImportedDigest()){
        jobsReformerState.lastServerSyncAt = row.created_at || jobsReformerState.lastServerSyncAt;
        jobsReformerState.lastAutoImportMs = Date.now();
        jobsReformerSetSyncState("Central register already current", "ok");
        renderJobsReformerSyncMeta();
        return true;
      }
      var parsed = jobsReformerParseDataset(row);
      if(!parsed){
        jobsReformerSetSyncState("Central jobs data could not be read", "bad");
        if(showMsg && typeof showToast === "function"){
          showActionToast("⚠ Central Jobs Reformer data could not be read.");
        }
        return false;
      }
      jobsReformerState.jobs = parsed.jobs;
      jobsReformerState.editingJobId = "";
      jobsReformerState.lastLocalSavedAt = parsed.saved_at || row.created_at || new Date().toISOString();
      jobsReformerState.lastServerSyncAt = row.created_at || new Date().toISOString();
      saveJobsReformerLocalState();
      saveJobsReformerSnapshot({
        file_name: row.file_name || JOBS_REFORMER_FILE_NAME,
        data_base64: row.data_base64,
        uploaded_by: row.uploaded_by || null,
        created_at: row.created_at || new Date().toISOString(),
        saved_at: parsed.saved_at || row.created_at || new Date().toISOString()
      });
      if(rowDigest) setJobsReformerLastImportedDigest(rowDigest);
      jobsReformerState.lastAutoImportMs = Date.now();
      jobsReformerSetSyncState("Imported latest central register", "ok");
      renderJobsReformerFromState();
      if(showMsg && typeof showToast === "function"){
        showActionToast("✅ Jobs Reformer imported from central server");
      }
      return true;
    })();
    try{
      return await jobsReformerState.importPromise;
    }finally{
      jobsReformerState.importPromise = null;
      renderJobsReformerSyncMeta();
    }
  }

  async function exportJobsReformerToServer(showMsg){
    jobsReformerState.lastLocalSavedAt = new Date().toISOString();
    saveJobsReformerLocalState();
    var payload = jobsReformerBuildServerPayload();
    if(!payload.data_base64){
      jobsReformerSetSyncState("Could not encode jobs register", "bad");
      if(showMsg && typeof showToast === "function"){
        showSaveActionToast("⚠ Jobs Reformer could not be prepared for sync.");
      }
      return false;
    }
    saveJobsReformerQueuedExport(payload);
    renderJobsReformerSyncMeta();
    return flushJobsReformerQueuedExport(showMsg);
  }

  async function refreshJobsReformerTab(showMsg){
    await ensureJobsReformerLoaded(false);
    var flushed = await flushJobsReformerQueuedExport(false);
    if(loadJobsReformerQueuedExport() && !flushed){
      if(showMsg && typeof showToast === "function"){
        showSaveActionToast("📶 Pending Jobs Reformer upload is still queued.");
      }
      return false;
    }
    return importJobsReformerFromServer(!!showMsg);
  }

  function addJobsReformerJob(){
    var titleEl = getJobsReformerEl("jobsdash-title");
    var descEl = getJobsReformerEl("jobsdash-desc");
    var locationEl = getJobsReformerEl("jobsdash-location");
    var assignedEl = getJobsReformerEl("jobsdash-assigned");
    var title = titleEl ? String(titleEl.value || "").trim() : "";
    var editingJob = getJobsReformerEditingJob();
    if(!title){
      if(titleEl) titleEl.focus();
      if(typeof showToast === "function") showToast("⚠ Enter a job title first.");
      return;
    }
    if(editingJob){
      editingJob.title = title;
      editingJob.desc = descEl ? String(descEl.value || "").trim() : "";
      editingJob.type = jobsReformerState.selectedType;
      editingJob.priority = jobsReformerState.selectedPri;
      editingJob.location = locationEl ? String(locationEl.value || "").trim() : "";
      editingJob.assigned = assignedEl ? String(assignedEl.value || "").trim() : "";
      editingJob.updated = new Date().toISOString();
      jobsReformerState.editingJobId = "";
    }else{
      jobsReformerState.jobs.unshift({
        id: jobsReformerGenerateId(),
        title: title,
        desc: descEl ? String(descEl.value || "").trim() : "",
        type: jobsReformerState.selectedType,
        priority: jobsReformerState.selectedPri,
        location: locationEl ? String(locationEl.value || "").trim() : "",
        assigned: assignedEl ? String(assignedEl.value || "").trim() : "",
        status: "pending",
        created: new Date().toISOString(),
        updated: new Date().toISOString()
      });
    }
    jobsReformerPersistLocal(true);
    jobsReformerResetForm();
    if(editingJob && typeof showToast === "function"){
      showSaveActionToast("✅ Jobs Reformer entry updated.");
    }
  }

  function cycleJobsReformerStatus(id){
    var job = jobsReformerState.jobs.find(function(item){ return item.id === id; });
    if(!job) return;
    var index = JOBS_REFORMER_STATUS_CYCLE.indexOf(job.status);
    job.status = JOBS_REFORMER_STATUS_CYCLE[(index + 1) % JOBS_REFORMER_STATUS_CYCLE.length];
    job.updated = new Date().toISOString();
    jobsReformerPersistLocal(true);
  }

  function deleteJobsReformerJob(id){
    var before = jobsReformerState.jobs.length;
    if(String(jobsReformerState.editingJobId) === String(id)){
      jobsReformerState.editingJobId = "";
      jobsReformerResetForm();
    }
    jobsReformerState.jobs = jobsReformerState.jobs.filter(function(job){
      return job.id !== id;
    });
    if(jobsReformerState.jobs.length === before) return;
    jobsReformerPersistLocal(true);
  }

  function clearDoneJobsReformer(){
    var before = jobsReformerState.jobs.length;
    var editingJob = getJobsReformerEditingJob();
    jobsReformerState.jobs = jobsReformerState.jobs.filter(function(job){
      return job.status !== "done";
    });
    if(editingJob && editingJob.status === "done"){
      jobsReformerState.editingJobId = "";
      jobsReformerResetForm();
    }
    if(jobsReformerState.jobs.length === before){
      if(typeof showToast === "function") showToast("ℹ No completed jobs to clear.");
      return;
    }
    jobsReformerPersistLocal(true);
    if(typeof showToast === "function") showToast("🗑 Cleared completed Jobs Reformer entries.");
  }

  function bindJobsReformerEvents(){
    if(jobsReformerState.eventsBound) return;
    jobsReformerState.eventsBound = true;

    var typeGrid = getJobsReformerEl("jobsdash-type-grid");
    if(typeGrid){
      typeGrid.addEventListener("click", function(event){
        var btn = event.target && event.target.closest ? event.target.closest("[data-type]") : null;
        if(!btn) return;
        jobsReformerState.selectedType = jobsReformerNormalizeType(btn.getAttribute("data-type"));
        saveJobsReformerLocalState();
        renderJobsReformerSelectors();
      });
    }

    var priGrid = getJobsReformerEl("jobsdash-priority-grid");
    if(priGrid){
      priGrid.addEventListener("click", function(event){
        var btn = event.target && event.target.closest ? event.target.closest("[data-pri]") : null;
        if(!btn) return;
        jobsReformerState.selectedPri = jobsReformerNormalizePriority(btn.getAttribute("data-pri"));
        saveJobsReformerLocalState();
        renderJobsReformerSelectors();
      });
    }

    Array.prototype.forEach.call(document.querySelectorAll("#tab-jobsreformer .jobsdash-filter"), function(btn){
      btn.addEventListener("click", function(){
        jobsReformerState.activeFilter = String(btn.getAttribute("data-filter") || "all");
        saveJobsReformerLocalState();
        renderJobsReformerFromState();
      });
    });

    var searchEl = getJobsReformerEl("jobsdash-search");
    if(searchEl){
      searchEl.addEventListener("input", renderJobsReformerList);
    }

    var titleEl = getJobsReformerEl("jobsdash-title");
    if(titleEl){
      titleEl.addEventListener("keydown", function(event){
        if(event.key === "Enter"){
          event.preventDefault();
          addJobsReformerJob();
        }
      });
    }

    var descEl = getJobsReformerEl("jobsdash-desc");
    if(descEl){
      descEl.addEventListener("keydown", function(event){
        if((event.metaKey || event.ctrlKey) && event.key === "Enter"){
          event.preventDefault();
          addJobsReformerJob();
        }
      });
    }
  }

  function startJobsReformerClock(){
    if(jobsReformerState.clockTimer) return;
    jobsReformerTickClock();
    jobsReformerState.clockTimer = setInterval(jobsReformerTickClock, 1000);
  }

  function startJobsReformerSyncLoop(){
    if(jobsReformerState.syncTimer) return;
    jobsReformerState.syncTimer = setInterval(function(){
      if(!jobsReformerIsActive()) return;
      if(loadJobsReformerQueuedExport()){
        flushJobsReformerQueuedExport(false).catch(function(){});
        return;
      }
      importJobsReformerFromServer(false).catch(function(){});
    }, JOBS_REFORMER_AUTO_SYNC_MS);
    if(!jobsReformerState.onlineBound){
      jobsReformerState.onlineBound = true;
      window.addEventListener("online", function(){
        flushJobsReformerQueuedExport(false).catch(function(){});
        if(jobsReformerIsActive()){
          importJobsReformerFromServer(false).catch(function(){});
        }
      });
    }
  }

  function hydrateJobsReformerState(){
    var stored = loadJobsReformerLocalState() || {};
    var snapshot = loadJobsReformerSnapshot();
    jobsReformerState.jobs = jobsReformerNormalizeJobs(stored.jobs);
    jobsReformerState.editingJobId = "";
    jobsReformerState.selectedType = jobsReformerNormalizeType(stored.selectedType || "shutdown");
    jobsReformerState.selectedPri = jobsReformerNormalizePriority(stored.selectedPri || "low");
    jobsReformerState.activeFilter = String(stored.activeFilter || "all").toLowerCase();
    if(["all", "pending", "in-progress", "done"].indexOf(jobsReformerState.activeFilter) === -1){
      jobsReformerState.activeFilter = "all";
    }
    jobsReformerState.lastLocalSavedAt = stored.lastLocalSavedAt || (snapshot && (snapshot.saved_at || snapshot.created_at)) || "";
    jobsReformerState.lastServerSyncAt = snapshot && (snapshot.created_at || snapshot.saved_at) ? (snapshot.created_at || snapshot.saved_at) : "";
    if(loadJobsReformerQueuedExport()){
      jobsReformerState.syncMessage = "Pending upload to central server";
      jobsReformerState.syncTone = "warn";
    }else if(jobsReformerState.lastServerSyncAt){
      jobsReformerState.syncMessage = "Local cache ready";
      jobsReformerState.syncTone = "ok";
    }else{
      jobsReformerState.syncMessage = jobsReformerState.jobs.length ? "Local register ready" : "Waiting for first entry";
      jobsReformerState.syncTone = jobsReformerState.jobs.length ? "ok" : "warn";
    }
  }

  function ensureJobsReformerLoaded(forceRefresh){
    if(!getJobsReformerEl("tab-jobsreformer")) return Promise.resolve(false);
    if(!jobsReformerState.initialized){
      jobsReformerState.initialized = true;
      hydrateJobsReformerState();
      bindJobsReformerEvents();
      startJobsReformerClock();
      startJobsReformerSyncLoop();
      renderJobsReformerFromState();
    }else{
      renderJobsReformerFromState();
    }
    var queued = loadJobsReformerQueuedExport();
    if(queued){
      return flushJobsReformerQueuedExport(false).then(function(){
        if(forceRefresh || !jobsReformerState.jobs.length){
          return importJobsReformerFromServer(false);
        }
        return true;
      }).catch(function(){
        return false;
      });
    }
    if(forceRefresh || !jobsReformerState.jobs.length){
      return importJobsReformerFromServer(false);
    }
    return Promise.resolve(true);
  }

  window.ensureJobsReformerLoaded = ensureJobsReformerLoaded;
  window.refreshJobsReformerTab = refreshJobsReformerTab;
  window.importJobsReformerFromServer = importJobsReformerFromServer;
  window.exportJobsReformerToServer = exportJobsReformerToServer;
  window.addJobsReformerJob = addJobsReformerJob;
  window.editJobsReformerJob = editJobsReformerJob;
  window.cancelEditJobsReformer = cancelEditJobsReformer;
  window.cycleJobsReformerStatus = cycleJobsReformerStatus;
  window.deleteJobsReformerJob = deleteJobsReformerJob;
  window.clearDoneJobsReformer = clearDoneJobsReformer;
})();
