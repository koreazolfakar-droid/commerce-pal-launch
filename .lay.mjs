import { readFileSync } from "node:fs";
import { createDashboardBrowser } from "./e2e/helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./e2e/helpers/dashboard-sample-data.mjs";
const src=readFileSync("e2e/dashboard-record-pages.stack.mjs","utf8");
const body=src.slice(src.indexOf("page.evaluate(() => {\n    const box")+"page.evaluate(".length, src.indexOf("\n  });\n\nbefore(")+4);
const fn="("+body+")()";
const paths=(process.env.P||"").split(",");
const { browser, context } = await createDashboardBrowser({ role: "admin", fixtures: dashboardSampleData });
await Promise.all(["ar","en"].map(async l=>{ const page=await context.newPage();
 await page.addInitScript((l)=>{localStorage.setItem("spacecall-language",l)},l); page.on("pageerror",e=>console.log("ERR",l,page.url(),e.message));
 for(const p of paths){ await page.setViewportSize({width:390,height:844}); await page.goto("http://127.0.0.1:4173/dashboard/"+p,{waitUntil:"domcontentloaded"}); await page.locator("main h1").first().waitFor({state:"attached",timeout:15000}).catch(()=>console.log("no h1",p)); await page.waitForLoadState("networkidle",{timeout:4000}).catch(()=>{});
  const vis=await page.locator("main h1").first().isVisible(); if(!vis) console.log(l,p,"h1 hidden");
  for(const w of [320,360,390,768,1024,1100,1280]){ await page.setViewportSize({width:w,height:844}); await page.waitForTimeout(150); const r=await page.evaluate(fn); if(r.length) console.log(l,p,w,JSON.stringify(r)); } }
 }));
await browser.close(); console.log("done");
