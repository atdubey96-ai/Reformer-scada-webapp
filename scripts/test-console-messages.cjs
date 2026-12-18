/* Run the deployed save and notification handlers with an in-memory transport. */
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");
const engine = fs.readFileSync("webapp/js/scada-engine.js", "utf8");

function between(start, end) {
  const left = engine.indexOf(start), right = engine.indexOf(end, left + 1);
  assert(left >= 0 && right > left, "Missing handler " + start);
  return engine.slice(left, right);
}

function saveContext() {
  const noop = () => {};
  const calls = [];
  const context = {
    window: {}, burnerPending: {A:1}, cleaningPending: {A:1},
    commitBurnerPending:noop, refreshBurnerWallTablesInPlace:()=>true,
    commitCleaningPending:noop, buildCleaningTable:noop, data:{},
    WALL_NAMES:[], loadCleaningLog:noop, loadCleaningHistory:noop,
    loadTipData:()=>[], TD_PROCESS_FIELD_BINDINGS:[], tempDataEntries:[],
    XLSX:{utils:{book_new:()=>({}),aoa_to_sheet:()=>({}),book_append_sheet:noop}},
    appendReformerSettingsSheet:noop, SERVER_SYNC_FILE_NAME:"test.xlsx",
    syncHealthMarkSyncing:noop, syncHealthMarkOk:noop, syncHealthMarkQueued:noop,
    markCurrentAutoSyncDigest:noop, showSaveActionToast:text=>calls.push(text),
    broadcastSharedNotification:key=>calls.push(key),
    autoExportToServer:()=>true, calls
  };
  vm.runInNewContext(between("async function exportToExcel(options)", "/* =================================================="), context);
  return context;
}

test("a combined shift save waits for central acceptance and gives one confirmation", async () => {
  const ctx = saveContext();
  let finish;
  ctx.autoExportToServer = () => new Promise(resolve => {finish=resolve;});
  const pending = ctx.exportToExcel({tstSave:true});
  assert.deepEqual(ctx.calls, []);
  finish(true);
  assert.equal(await pending, true);
  assert.deepEqual(ctx.calls, ["✓ Saved to server", "shift_saved"]);
});

test("a queued upload only shows its warning, and silent sync stays quiet", async () => {
  for(const result of ["queued",false]){
    const ctx = saveContext();
    ctx.autoExportToServer = () => result;
    assert.equal(await ctx.exportToExcel(), "queued");
    assert.equal(ctx.calls.length,1);
    assert.match(ctx.calls[0],/queued/);
    await ctx.exportToExcel({silent:true});
    assert.equal(ctx.calls.length,1);
  }
  const ctx = saveContext();
  await ctx.exportToExcel({silent:true});
  assert.deepEqual(ctx.calls,[]);
});

test("remote saves refresh the data without a notification, other alerts still arrive", () => {
  let receive;
  const imports = [], alerts = [];
  const channel = {
    on(type, filter, handler){receive=handler;return this;},
    subscribe(cb){ cb("SUBSCRIBED"); }
  };
  const ctx = {
    supaClient:{channel:()=>channel},realtimeNotifyChannel:null,realtimeNotifyClientId:"me",
    notifyIfAllowed:title=>alerts.push(title),triggerServerAutoImport:key=>imports.push(key),
    setTimeout:fn=>fn()
  };
  vm.runInNewContext(between("var realtimeNotifySubscribed", "function startRealtimeNotifyEnsureLoop"),ctx);
  ctx.subscribeCrossDeviceNotifications();
  const types = ["shift_saved","burner_data_saved","burner_cleaning_saved",
    "burner_tip_data_saved","tst_data_saved","post_cleaning_burner_nudge"];
  for(const eventType of types)receive({payload:{eventType,senderId:"other"}});
  receive({payload:{eventType:"shift_saved",senderId:"me"}});
  assert.equal(imports.length,types.length);
  assert.deepEqual(alerts,[]);
  receive({payload:{eventType:"alarm",senderId:"other",title:"Burner alarm"}});
  assert.deepEqual(alerts,["Burner alarm"]);
});

test("tube life uses the actual design curve for its watch marker and gives no firing order", () => {
  const nodes={tubeLifeUsage:{},tluMain:{},tluPair:{},tluBurnCanvas:{getContext:()=>({})}};
  const ctx={
    document:{body:{getAttribute:()=>"1",classList:{contains:()=>true}},
      getElementById:id=>nodes[id]},
    localStorage:{getItem:()=>null},
    window:{addEventListener:()=>{},HGU:{profile:p=>p,mean:xs=>xs.reduce((a,b)=>a+b,0)/xs.length},
      Chart:function(canvas, config){ this.data=config.data; }},
    setTimeout:fn=>fn(),
    cuboidAiBuildProfileFromEntry:e=>e,
    cuboidGetSortedTempEntries:()=>[{dt:"2026-10-01T06:00",t:Array(60).fill(950)}]
  };
  vm.runInNewContext(fs.readFileSync("webapp/v3-tubelife.js","utf8"),ctx);
  const [design,watch]=ctx.window.__tluBurnInst.data.datasets;
  assert.equal(design.data[0],1);
  const expected=100000/Math.pow(10,1243.15*25/1223.15-20);
  assert(Math.abs(watch.data[0]-expected)<1e-10);
  assert.match(watch.label,/0\.39 h life \/ op\. h.*950 °C/);
  assert.match(nodes.tluMain.innerHTML,/0\.39 h life \/ op\. h/);
  assert.doesNotMatch(nodes.tluMain.innerHTML,/cut firing|₹/i);
  assert.doesNotMatch(fs.readFileSync("webapp/mobile-v2.js","utf8"),/Cut firing on these burners first/);
});

test("Wall count alarms match desktop and mobile without authorising burner moves", () => {
  const mobile = fs.readFileSync("webapp/mobile-v2.js", "utf8");
  const context = {data:{}, alarmLog:[], pushAlarm(type, sev, wall, title, desc, action){
    context.alarmLog.push({type, sev, wall, title, desc, action});
  }};
  context.window = context;
  vm.runInNewContext([
    between("function imbalanceSeverity", "function isAnalyticsLightTheme"),
    between("function rebuildWallAlarms", "/* Rebuild freq cleaning alarms"),
    between("function normalizeAlarmChipText", "var headerAlarmDropdownBound"),
    mobile.slice(mobile.indexOf("function normalizeBurnerState("), mobile.indexOf("function parseDateSafe(")),
    mobile.slice(mobile.indexOf("function getBurnerGrid("), mobile.indexOf("function getOpeningGrid(")),
    mobile.slice(mobile.indexOf("function severityRank("), mobile.indexOf("function buildChamberSummary("))
  ].join("\n"), context);
  function wall(cells){
    context.data.A = [cells.split("")];
    context.rebuildWallAlarms();
    return context.buildWallSummary("A");
  }
  for(const [gap, sev] of [[0,"normal"],[5,"normal"],[6,"warning"],[10,"warning"],[11,"major"],[20,"major"],[21,"critical"],[90,"critical"]]){
    for(const code of ["N","O"]){
      const summary = wall(code.repeat(gap) + "B".repeat(90-gap));
      assert.equal(summary.severity, sev);
      assert.match(summary.issueCopy, /Wall A/);
      assert.equal(context.alarmLog.length, sev === "normal" ? 0 : 1);
      if(sev === "normal") continue;
      const alarm = context.alarmLog[0];
      assert.equal(alarm.sev, sev);
      assert.equal(alarm.desc, summary.issueCopy);
      assert.equal(alarm.action, summary.actionCopy);
      assert.match(context.buildAlarmChipSummary(alarm), new RegExp("of " + gap + " burners"));
      assert.doesNotMatch(alarm.action, /switch|shutdown|shut down|reassign|redistribute/i);
      assert.match(alarm.action, /Respect active holds/);
      if(sev === "critical") assert.match(alarm.action, /supervisor immediately/);
    }
  }
  assert.equal(wall("B".repeat(60)+"N".repeat(15)+"O".repeat(15)).severity, "normal");
  for(const [cold, sev] of [[17,"warning"],[32,"major"],[45,"critical"],[90,"critical"]]){
    const summary = wall("C".repeat(cold)+"B".repeat(90-cold));
    assert.equal(summary.severity, sev);
    assert.match(summary.issueCopy, /Wall A/);
    assert.match(summary.actionCopy, /cold burners/);
    assert.equal(context.alarmLog.length, 0);
  }
  assert.match(wall("C".repeat(45)+"N".repeat(45)).actionCopy, /supervisor immediately.*cold burners/);
  assert.match(wall("").issueCopy, /unavailable/);
});
