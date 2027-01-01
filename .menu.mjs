import { createDashboardBrowser } from "./e2e/helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./e2e/helpers/dashboard-sample-data.mjs";
const { browser, context } = await createDashboardBrowser({ role: "admin", fixtures: dashboardSampleData });
for (const [path,a,b,prod] of [["categories",process.env.A1,process.env.A2],["brands","Samsung","Anker"]]) {
 const page=await context.newPage(); page.setDefaultTimeout(4000); await page.addInitScript(()=>localStorage.setItem("spacecall-language","en"));
 await page.setViewportSize({width:390,height:844}); await page.goto("http://127.0.0.1:4173/dashboard/"+path); await page.waitForLoadState("networkidle").catch(()=>{});
 const use=async(n,at)=>{ await page.locator(`button[aria-label="Actions for ${n}"]`).filter({visible:true}).click(); await page.getByRole("menu").waitFor(); await page.mouse.click(page.viewportSize().width/2,90); await page.getByRole("menu").waitFor({state:"detached"}); console.log(path,at,"menu",n,page.url().slice(30)); };
 try{ for(const [w,h] of [[360,330],[980,400],[1440,400]]){ await page.setViewportSize({width:w,height:h}); const back=page.getByRole("button",{name:/^(Back to|العودة)/}); console.log("back",await back.isVisible()); if(await back.isVisible()) await back.click();
  for(const n of [b,a]) await use(n,w);
  await page.locator("#dashboard-main").getByText(a,{exact:true}).filter({visible:true}).first().click(); await page.waitForTimeout(400);
  console.log("opened",await page.locator("button[aria-label^='Actions for']").filter({visible:true}).evaluateAll(l=>l.map(x=>x.getAttribute("aria-label")).slice(-3)));
 }}catch(e){console.log("FAIL",path,e.message.slice(0,300)); await page.screenshot({path:`/tmp/menu-${path}.png`})}
 await page.close(); }
await browser.close();
