// Project UI integration test. Only files under webapp/ and in-memory HTTP fixtures.
const {chromium}=require("playwright");
const fs=require("node:fs"),path=require("node:path"), assert=require("node:assert/strict");
const {fixture}=require("./replay-advisor.cjs");
async function main(){
  const dir=process.argv[2],html=fs.readFileSync(process.argv[3] || "webapp/index.html","utf8");
  const fixtureData=fixture(dir),ledger=JSON.parse(fs.readFileSync(path.join(dir,"kv"))).find(x=>x.key==="kv:auraLedgerV2");
  const browser=await chromium.launch({executablePath:process.env.CHROME || undefined,headless:true});
  try{
    for(const width of [390,1360]){
      const page=await browser.newPage({viewport:{width,height:870},serviceWorkers:"block"});
      const errors=[],writes=[];
      page.on("console",m=>{if(m.text().includes("[Advisor]") || m.text().includes("[FurnaceOpt]")) console.log(m.text().slice(0,160));});
      page.on("pageerror",e=>errors.push(e.message) && console.log(e.message.slice(0,100)));
      await page.route("**/*",async route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.hostname!=="hgu.test") return route.abort();
        const target=url.pathname;
        if(req.method()!=="GET" && !target.endsWith("/rpc/tube_life_hourly")) writes.push([target,req.method()]);
        if(target==="/webapp/") return route.fulfill({contentType:"text/html",body:html});
        if(target.startsWith("/webapp/") && fs.existsSync("."+target))return route.fulfill({path:"."+target});
        if(target.endsWith("/app_settings") && url.searchParams.has("or"))return route.fulfill({json:[ledger]});
        if(target.endsWith("/rpc/tube_life_hourly")) return route.fulfill({json:fixtureData.rpc});
        return route.fulfill({json:[]});
      });
      await page.goto("https://hgu.test/webapp/",{waitUntil:"domcontentloaded"});
      console.log("Loaded",width,await page.evaluate(()=>[!!window.HGU,!!window.HGU?.evaluate,!!window.__sharedKvReady,!!window.v3AdvisorRender]));
      await page.waitForFunction(()=>window.HGU && window.HGU.evaluate && window.__sharedKvReady && window.v3AdvisorRender);
      await page.evaluate(list=>{
        window.cuboidGetSortedTempEntries=()=>list.map(x=>x.entry);
        window.cuboidAiBuildProfileFromEntry=e=>list.find(x=>x.dt===e.dt);
        window.triggerAuraOptimizer();
        window.v3AdvisorRender();
      },fixtureData.profiles);
      const read=()=>page.evaluate(()=>document.querySelector("#v3AdvRoot")?.textContent || document.querySelector("#auraPrescriptionSummary").textContent);
      assert.match(await read(),/Information only/);
      if(width>900){
        for(const [name,want] of [["health",/243/],["ledger",/Unproven/],["evidence",/Record evidence/],["why",/60 peep holes/],["simple",/Measured peak/],["actions",/Burner pattern/]]){
          await page.locator('[data-v3a-tab="'+name+'"]').dispatchEvent("click");
          assert.match(await read(),want);
        }
      }
      await page.evaluate(()=>window.auraPickSurvey("2026-09-05T06:00"));
      assert.match(await read(),/2026-09-05 06:00/);
      await page.locator("#btnRunAuraOptimization").dispatchEvent("click");
      await page.waitForFunction(()=>window.__auraLastRun.whatIf===true,null,{timeout:15000}).catch(async e=>{ console.error(await page.evaluate(()=>[window.__auraLastRun?.dt,window.__auraLastRun?.whatIf,document.getElementById("auraStatus").textContent,window.__foAt,window.__auraSurveyDt]));throw e;});
      assert.match(await read(),/What-if/);
      await page.evaluate(()=>{window.auraPickSurvey("");window.auraRebuildLedgerV2();window.auraAutoSyncLedger();});
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("auraLedgerV2")).rows["2026-12-08T14:00"].peak1),ledger.value.rows["2026-12-08T14:00"].peak1);
      assert.deepEqual(writes.filter(([p])=>p.endsWith("app_settings")),[]);
      assert.deepEqual(errors,[]);
      console.log("Passed app integration at width",width);
      await page.close();
    }
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e.message.slice(0,500),e.stack.split("\n").slice(-3));process.exitCode=1;});
