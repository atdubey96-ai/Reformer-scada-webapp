// Project UI integration test. Only files under webapp/ and in-memory HTTP fixtures.
const {chromium}=require("playwright");
const fs=require("node:fs"),path=require("node:path"), assert=require("node:assert/strict");
const {fixture}=require("./replay-advisor.cjs");
async function main(){
  const dir=process.argv[2],html=fs.readFileSync(process.argv[3] || "webapp/index.html","utf8");
  const fixtureData=fixture(dir),ledger=JSON.parse(fs.readFileSync(path.join(dir,"kv"))).find(x=>x.key==="kv:auraLedgerV2");
  const imported=[];
  for(let i=0;fs.existsSync(path.join(dir,"d"+i));i++){
    const rows=JSON.parse(fs.readFileSync(path.join(dir,"d"+i)));
    for(const row of rows) if(["real_import","PHD_BACKFILL"].includes(row.source)) imported.push(row);
  }
  const browser=await chromium.launch({executablePath:process.env.CHROME || undefined,headless:true});
  try{
    for(const width of [390,1360]){
      const page=await browser.newPage({viewport:{width,height:870},serviceWorkers:"block"});
      const errors=[],writes=[],checks=[];let pages=0;
      page.on("console",m=>{if(m.text().includes("[Advisor]") || m.text().includes("[FurnaceOpt]")) console.log(m.text().slice(0,160));});
      page.on("pageerror",e=>errors.push(e.message) && console.log(e.message.slice(0,100)));
      await page.route("**/*",async route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.hostname!=="hgu.test") return route.abort();
        const target=url.pathname;
        if(target.endsWith("/app_settings") && req.method()==="POST" && req.postDataJSON().value?.kind==="check"){
          const record=req.postDataJSON();
          checks.push(record);
          return route.fulfill({json:[{key:record.key}]});
        }
        if(target.endsWith("/app_settings") && url.searchParams.get("key")?.includes("auraEvent"))
          return route.fulfill({json:checks});
        if(req.method()!=="GET" && !target.endsWith("/rpc/tube_life_hourly")) writes.push([target,req.method()]);
        if(target==="/webapp/") return route.fulfill({contentType:"text/html",body:html});
        if(target.startsWith("/webapp/") && fs.existsSync("."+target))return route.fulfill({path:"."+target});
        if(target.endsWith("/plant_data_history") && url.searchParams.has("source")){
          const [a,b]=url.searchParams.getAll("recorded_at").map(x=>Date.parse(x.slice(x.indexOf(".")+1)));
          pages++;
          return route.fulfill({json:imported.filter(x=>Date.parse(x.recorded_at)>=a && Date.parse(x.recorded_at)<b)});
        }
        if(target.endsWith("/app_settings") && url.searchParams.has("or"))return route.fulfill({json:[ledger,{key:"kv:auraPricesV1",value:fixtureData.prices}]});
        if(target.endsWith("/rpc/tube_life_hourly")) return route.fulfill({json:fixtureData.rpc});
        return route.fulfill({json:[]});
      });
      await page.goto("https://hgu.test/webapp/",{waitUntil:"domcontentloaded"});
      console.log("Loaded",width,await page.evaluate(()=>[!!window.HGU,!!window.HGU?.evaluate,!!window.__sharedKvReady,!!window.v3AdvisorRender]));
      await page.waitForFunction(()=>window.HGU && window.HGU.evaluate && window.__sharedKvReady && window.v3AdvisorRender);
      await page.evaluate(list=>{
        for(const x of list){
          x.entry.burnerSnapshot=x.hmData;x.entry.openingSnapshot=x.openingData;
          x.entry.peepHoles={"ab-bot":x.zones.abBot.values,"cd-bot":x.zones.cdBot.values,
            "ab-top":x.zones.abTop.values,"cd-top":x.zones.cdTop.values};
        }
        window.cuboidGetSortedTempEntries=()=>list.map(x=>x.entry);
        window.triggerAuraOptimizer();
        window.v3AdvisorRender();
      },fixtureData.profiles);
      assert.equal(await page.locator("#auraPsa2Unit").inputValue(),"nm3");
      assert(await page.locator("#auraPsa2Unit").isDisabled());
      const read=()=>page.evaluate(()=>document.querySelector("#v3AdvRoot")?.textContent || document.querySelector("#auraPrescriptionSummary").textContent);
      assert.match(await read(),/Information only/);
      const top=await page.evaluate(()=>HGU.view.dashboard());
      assert.match(top,/Since 5 Sep 2026/); assert.match(top,/232 scenarios/);
      assert.match(top,/4\.65 °C/);assert.match(top,/243 pairs/);
      const action=key=>page.locator('[data-rx="'+key+'"]').first().dispatchEvent("click",{timeout:4000});
      // The Advisor can repaint between a locator lookup and a dispatched change.
      // Look up the current control and dispatch in the same browser task.
      const choose=(field,k)=>page.evaluate(([field,v])=>{
        const el=document.querySelector('#v3AdvRoot [data-rx-field="'+field+'"]');
        el.value=v;
        if(el.value!==v) throw Error("Unavailable "+field+" choice");
        el.dispatchEvent(new Event("change",{bubbles:true}));
      },[field,k]);
      const tool=k=>width>900?action("tool:"+k):choose("tool",k);
      assert.equal(await page.locator("#v3AdvRoot [data-v3a-tab]").count(),3);
      if(width>900)await page.evaluate(()=>window.v3Go("advisor"));
      const fits=async selector=>{
        const clipped=await page.locator("#v3AdvRoot "+selector).evaluateAll(cells=>cells.filter(x=>x.clientWidth && x.scrollWidth>x.clientWidth+2).map(x=>x.textContent).slice(0,4));
        assert.deepEqual(clipped,[]);
      };
      const burner=page.locator("#v3AdvRoot [data-burner-review]");
      const burnerSummary=page.locator("#v3AdvRoot .rxHold");
      assert.match(await burnerSummary.textContent(),/Burner adjustments on hold/);
      assert.equal(await page.locator("#v3AdvRoot .rxDetails[open]").count(),0);
      assert.match(await page.locator("#v3AdvRoot .rxPeak").textContent(),/90% range.*970\s°C/);
      assert.doesNotMatch(await page.locator("#v3AdvRoot .rxPeak").textContent(),/950\.3/);
      assert.match(await page.locator("#v3AdvRoot .rxLast").textContent(),/0\.1 °C/);
      await fits(".rxOverview, .rxHold, .rxLast");
      await action("burners");
      const dialog=page.locator("#rxDrawer.rxPlan");
      assert.equal(await dialog.locator("tbody tr").count(),5);
      assert.equal(await dialog.locator(".brFlag").count(),5);
      assert.match(await dialog.textContent(),/Do not apply/);
      assert.match(await dialog.textContent(),/961\.0 °C.*Next survey forecast.*950\.3 °C.*Archived plan estimate/);
      assert.equal(await dialog.locator("form, input, textarea").count(),0);
      assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await page.keyboard.press("Escape");
      assert.equal(await dialog.count(),0);
      await action("burners");
      await dialog.locator('[data-rx="tool:pattern"]').dispatchEvent("click");
      assert.equal(await dialog.count(),0);
      assert.equal(await burner.count(),1);
      const latest=ledger.value.rows["2026-12-08T14:00"];
      assert.equal(await burner.locator(".brMoves tbody tr").count(),latest.askMoves.length);
      const review=await burner.textContent();
      assert.match(review,/Burner adjustments/);
      assert.match(review,/No work order/);
      assert.match(review,/SC-LOW/);
      assert.doesNotMatch(review,/O₂ unverified/);
      if(latest.askMoves.length===5 && latest.sc.val<2.6){
        assert.match(review,/5 of 5 starting states differ/);
        assert.match(review,/Do not apply/);
        assert.equal(await burner.locator(".brFlag").count(),5);
        assert.match(review,/Plan used NG\/naphtha full/);
        assert.match(review,/Off-gas full/);
      }
      assert.ok(!review.includes("undefined") && !review.includes("NaN"));
      assert.match(review,/Awaiting the exact .8 h survey/);
      if(width<=900){
        await page.evaluate(()=>{
          const picker=document.querySelector('#v3AdvRoot select[data-rx-field="shift"]');
          picker.focus();
          const focused=document.activeElement===picker;
          window.v3AdvisorRender();
          if(focused && !picker.isConnected) throw Error("Background render detached the shift picker");
        });
        await choose("shift",String(Date.parse("2026-12-08T06:00:00+05:30")));
        assert.equal(await page.locator("#v3AdvRoot").getAttribute("data-shift"),"2026-12-08T06:00");
        assert.match(await burner.textContent(),/matched at .8 h/);
        await choose("shift",String(Date.parse("2026-12-08T14:00:00+05:30")));
        assert.equal(await page.locator("#v3AdvRoot").getAttribute("data-shift"),"2026-12-08T14:00");
        assert.match(await burner.textContent(),/5 of 5 starting states differ/);
      }
      await action("step:-1");
      assert.match(await burner.textContent(),/matched at .8 h/);
      assert.ok(await burner.locator(".brMore").count());
      await burner.locator(".brMore summary").evaluate(el=>el.click());
      assert.equal(await burner.locator(".brMoves tbody tr").count(),ledger.value.rows["2026-12-08T06:00"].askMoves.length);
      await fits(".brMoves td");
      await action("latest");
      await action("tab:actions");
      await action("reveal:shift");
      assert.equal(await page.locator("details[data-rx-detail=shift][open]").count(),1);
      await fits(".scrollbox td");
      assert.match(await read(),/Previous shift check/);
      assert.match(await read(),/90% range/);
      await action("trend:cash");
      assert.equal(await page.locator("details[data-rx-detail=shift][open]").count(),1);
      assert.match(await read(),/Modelled cash/);
      await action("tab:performance");
      const totals=page.locator("#v3AdvRoot .rxTotals");
      assert.match(await totals.textContent(),/Verified cash savingsPending.*Modelled savings.*96,766.*372\.88 h.*Non-cash/);
      assert.match(await read(),/Below target/);
      assert.match(await read(),/13 surveys at or above 970 °C.*2 missed warnings.*2 without a range.*1 unpaired/);
      assert.equal(await page.locator("details[data-rx-detail=records][open]").count(),0);
      await fits(".rxResults, .rxTotals");
      await action("reveal:records");
      assert.equal(await page.locator("details[data-rx-detail=records][open]").count(),1);
      assert.match(await read(),/Verified savings pending/);
      assert.match(await read(),/96,766/);
      await fits(".scrollbox td");
      await choose("period","7");
      assert.match(await read(),/20 slots/);
      const periodDownload=page.waitForEvent("download",{timeout:8000});
      await action("csv");
      const lines=fs.readFileSync(await (await periodDownload).path(),"utf8").trim().split(/\r?\n/).slice(1).map(row=>row.split(","));
      assert.equal(lines.length,20);
      for(const col of [16,20])assert.ok(Math.abs(lines.reduce((a,row)=>a+Number(row[col]),0)-Number(lines.at(-1)[col+1]))<0.0001);
      await page.evaluate(()=>{window.print=()=>{window.printed=document.querySelector("#rxReport").textContent;window.dispatchEvent(new Event("afterprint"));};});
      await action("print");
      assert.match(await page.evaluate(()=>window.printed),/2026-12-02 to 2026-12-08/);
      assert.match(await page.evaluate(()=>window.printed),/Monthly review.*Verified cash savings/);
      assert.equal(await page.locator("#rxReport").count(),0);
      await action("group:shift");
      await action("page:8");
      assert.match(await read(),/9–16/);
      assert.equal(await page.locator("details[data-rx-detail=records][open]").count(),1);
      await choose("period","all");
      await action("tab:engineering");
      await tool("thermal");
      assert.equal(await page.locator("#v3AdvRoot .matrix .cell").count(),60);
      await fits(".temp td");
      await fits(".reason.engineer");
      await action("temperatures");
      assert.equal(await page.locator("table.temp tbody tr").count(),60);
      await fits(".temp td");
      const tempDownload=page.waitForEvent("download",{timeout:8000});
      await action("exportTemp");
      assert.equal(fs.readFileSync(await (await tempDownload).path(),"utf8").trim().split(/\r?\n/).length,61);
      await tool("ledger");
      const reportDownload=page.waitForEvent("download",{timeout:10000});
      await page.locator("[data-hgu-download]").first().dispatchEvent("click");
      const report=fs.readFileSync(await (await reportDownload).path(),"utf8").trim().split(/\r?\n/).map(row=>row.split(","));
      assert.equal(report.length,285);assert.ok(report.every(line=>line.length===25));
      const values=report.slice(1);
      assert.equal(values.filter(row=>row[5]).length,243);
      assert.equal(values.filter(row=>row[16]).length,232);
      assert.equal(values.filter(row=>row[1].includes("mismatch")).length,10);
      const sum=col=>values.reduce((a,row)=>a+Number(row[col]),0);
      assert.ok(Math.abs(sum(16)-sum(13)-sum(14)-sum(15))<0.0001);
      assert.ok(Math.abs(sum(16)-Number(values.at(-1)[17]))<0.0001);
      assert.ok(Math.abs(sum(20)-Number(values.at(-1)[21]))<0.0001);
      assert.ok(values.every(row=>row[24]===""));
      assert.equal(values.filter(row=>row[23]).length,163);
      if(width>900){
        for(const [name,want] of [["health",/243/],["balance",/Process mass and furnace heat/],["ledger",/Unproven/],["evidence",/Record evidence/],["why",/60 peep holes/],["pattern",/Burner pattern/],["heat",/heat balance/],["quality",/Data quality/],["checks",/Shift check log/]]){
          await tool(name);
          assert.match(await read(),want);
          if(name==="balance"){
            const text=await page.evaluate(()=>{
              const form=document.querySelector("#hgu-balance"), el=form.elements;
              form.requestSubmit();
              if(!form.textContent.includes("Review required")) throw Error("Missing measurements accepted");
              const values={feed:100,steam:50,product:10,water:50,psa1:90,psa2:10,ng:0,nap:0,radiant:0.3,recovered:0.1,stack:0.08,loss:0.02};
              for(const k in values){el[k+"_rate"].value=values[k];el[k+"_sd"].value=values[k]*0.01;}
              for(const [key,c] of [["feed",80],["product",0],["psa1",800/9]]){
                el[key+"_C"].value=c;el[key+"_H"].value=100-c;el[key+"_N"].value=0;el[key+"_O"].value=0;
              }
              el.psa1_ncv.value=el.psa2_ncv.value=5000;el.psa2_dir.value=0;
              form.requestSubmit();return form.querySelector("section").textContent;
            });
            assert.match(text,/Within declared uncertainty/);
          }
        }
      }
      assert.equal(pages,0);
      const before=await page.evaluate(()=>localStorage.getItem("auraLedgerV2"));
      await tool("history");
      if(width>900) assert.equal(await page.locator("#auraReformerWidget .au-head .au-hr").evaluate(el=>getComputedStyle(el).display),"none");
      const panel=page.locator("[data-import-panel]").first();
      await panel.locator("[data-import-load]").dispatchEvent("click",{timeout:5000});
      await page.waitForFunction(()=>document.querySelector("[data-import-select]") ||
        document.querySelector("[data-import-panel]").textContent.includes("Please retry."),null,{timeout:10000});
      assert.equal(pages,7);
      const summary=await panel.textContent();
      for(const pattern of [/250 shifts/,/262 with TST/,/278 maps/,/243 pairs/,/232 pairs/,/2 missed/,/2 without interval/,/1 unpaired/]) assert.match(summary.slice(0,1000),pattern);
      const set=async(attr,value)=>panel.locator("[data-import-"+attr+"]").evaluate((el,v)=>{
        el.value=v;el.dispatchEvent(new Event("change",{bubbles:true}));
      },String(value));
      await set("filter","hot");
      assert.equal(await panel.locator("[data-import-at]").count(),13);
      await panel.locator('[data-import-at="'+Date.parse("2026-12-02T22:00+05:30")+'"]').dispatchEvent("click");
      const detail=panel.locator("[data-import-detail]");
      const hot=await detail.textContent();
      for(const re of [/Missed/,/2026-12-03 03:12:00/,/2026-12-02 23:38:15/,/360 positions/])assert.match(hot.slice(0,3500),re);
      assert.match(hot,/KG\/HR label corrected to Nm³\/h/);
      const reading=imported.find(r=>r.tag_id==="GJA.2041fi6301.pv" && Date.parse(r.recorded_at)===Date.parse("2026-12-03T03:12:00+05:30"));
      assert.ok(hot.includes((reading.value-500).toLocaleString("en-IN",{maximumFractionDigits:2})+" kg/h"));
      await page.evaluate(()=>window.v3AdvisorRender());
      assert.equal(await detail.textContent(),hot);
      await set("select",Date.parse("2026-10-31T06:00+05:30"));
      assert.match((await detail.textContent()).slice(0,500),/No survey/);
      await set("select",Date.parse("2026-12-08T14:00+05:30"));
      assert.match((await detail.textContent()).slice(0,500),/Missing feed or steam/);
      const pending=page.waitForEvent("download",{timeout:6000});
      await panel.locator("[data-import-export]").dispatchEvent("click");
      const saved=await pending, csv=fs.readFileSync(await saved.path(),"utf8").trim().split(/\r?\n/);
      assert.ok(csv[0].includes("FIC-3009 raw NM3/HR"));
      const col=csv[0].split(",").indexOf("FIC-3009 raw NM3/HR");
      assert.equal(csv.slice(1).filter(row=>row.split(",")[col]!=="").length,283);
      assert.equal(csv.length,285);assert.ok(csv.every(row=>row.split(",").length===68));
      assert.equal(csv.filter(row=>row.includes(",Missed,")).length,2);
      assert.equal(await page.evaluate(()=>localStorage.getItem("auraLedgerV2")),before);
      await action("tab:actions");
      await action("check:thermal");
      const contrast=await page.evaluate(()=>{
        const lum=rgb=>rgb.match(/[0-9.]+/g).slice(0,3).reduce((sum,x,i)=>{
          const v=Number(x)/255;
          return sum+[0.2126,0.7152,0.0722][i]*(v<=0.04045?v/12.92:Math.pow((v+0.055)/1.055,2.4));
        },0);
        const body=document.body, light=body.classList.contains("light-theme");
        const ratios=[true,false].flatMap(enabled=>{
          body.classList.toggle("light-theme",enabled);
          const bg=lum(getComputedStyle(document.querySelector("#rxCheck")).backgroundColor);
          return [[".drawerBody p"],["p.result"],["textarea","::placeholder"]].map(([selector,pseudo])=>{
            const fg=lum(getComputedStyle(document.querySelector("#rxCheck "+selector),pseudo).color);
            return (Math.max(bg,fg)+0.05)/(Math.min(bg,fg)+0.05);
          });
        });
        body.classList.toggle("light-theme",light);
        return ratios;
      });
      assert.ok(contrast.every(ratio=>ratio>=4.5), "Check text contrast "+contrast);
      await page.evaluate(()=>{
        const form=document.querySelector("#rxCheck");
        form.elements.outcome.value="Done";
        form.elements.note.value="Fixture <observation>";
        form.requestSubmit();
      });
      await page.waitForFunction(()=>document.querySelector("#v3AdvRoot").textContent.includes("Fixture <observation>"),null,{timeout:8000});
      assert.equal(checks.length,1);
      assert.match(checks[0].key,/^kv:auraEvent:/);
      assert.equal(checks[0].value.info.outcome,"Done");
      assert.equal(await page.evaluate(()=>localStorage.getItem("auraLedgerV2")),before);
      await action("tab:actions");
      assert.match(await read(),/Advice withheld/);
      await page.evaluate(()=>window.auraPickSurvey("2026-09-05T06:00"));
      assert.equal(await page.locator("#v3AdvDate").inputValue(),"2026-09-05");
      await page.locator("#btnRunAuraOptimization").dispatchEvent("click");
      await page.waitForFunction(()=>window.__auraLastRun.whatIf===true,null,{timeout:15000}).catch(async e=>{ console.error(await page.evaluate(()=>[window.__auraLastRun?.dt,window.__auraLastRun?.whatIf,document.getElementById("auraStatus").textContent,window.__foAt,window.__auraSurveyDt]));throw e;});
      assert.match(await read(),/What-if/);
      assert.equal(await burner.count(),1);
      assert.match(await burner.textContent(),/What-if/);
      assert.equal(await burner.locator(".brTotals").count(),0);
      await burner.locator("[data-hgu-original]").dispatchEvent("click");
      assert.equal(await page.evaluate(()=>!!window.__auraLastRun.whatIf),false);
      assert.equal(await page.evaluate(()=>localStorage.getItem("auraLedgerV2")),before);
      await page.evaluate(()=>{window.auraPickSurvey("");window.auraRebuildLedgerV2();window.auraAutoSyncLedger();});
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("auraLedgerV2")).rows["2026-12-08T14:00"].peak1),ledger.value.rows["2026-12-08T14:00"].peak1);
      // Exercise the editable basis in the browser fixture, without a central save.
      const edit=await page.evaluate(()=>{
        const before=window.getReformerDashSyncSettings().composition;
        const value=before.psa2.CH4===4.125 ? 3.375 : 4.125;
        window.updateReformerDashComposition("psa2","CH4",String(value));
        const after=window.getReformerDashSyncSettings().composition;
        window.updateReformerDashComposition("psa2","CH4",String(before.psa2.CH4));
        return {before,value,after,restored:window.getReformerDashSyncSettings().composition};
      });
      assert.equal(edit.after.psa2.CH4,edit.value);
      assert.deepEqual(edit.after.psa1,edit.before.psa1);
      assert.deepEqual(edit.after.ng,edit.before.ng);
      assert.deepEqual(edit.restored,edit.before);
      assert.deepEqual(writes.filter(([p])=>p.endsWith("app_settings")),[]);
      assert.deepEqual(errors,[]);
      console.log("Passed app integration at width",width);
      await page.close();
    }
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e.message.slice(0,500),e.stack.split("\n").slice(-3));process.exitCode=1;});
