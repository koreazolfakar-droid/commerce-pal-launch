import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";

// Product organization is folded until opened, as a person would open it.
async function openOrganization(page){
  await page.locator("#product-organization").evaluate((el)=>{ if(el instanceof HTMLDetailsElement) el.open=true; });
}

// So is the description.
async function openDescription(page){
  await page.locator("#product-description-panel").evaluate((el)=>{ el.open=true; });
}

const { browser, context, id: userId } = await createDashboardBrowser();
const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:5173";
const productId = "00000000-0000-4000-8000-000000000020";
const variantId = "00000000-0000-4000-8000-000000000021";
const brandId = "00000000-0000-4000-8000-000000000022";
const categoryId = "00000000-0000-4000-8000-000000000023";
const collectionId = "00000000-0000-4000-8000-000000000024";
const now = new Date().toISOString();
const evidence = process.env.SPACE_CALL_EDITOR_EVIDENCE || "/tmp/space-call-evidence/after";
await mkdir(evidence, { recursive: true });
const results = [];
const errors = [];
const requests = [];
let product = null;
let failSave = false;
let failAlt = false;
// Simulates the live database before migration 20261216090000 (no kind columns or typed save).
let noKindColumns = false;
let variant = { id: variantId, product_id: productId, title: "Default", sku: "", barcode: "", price: 100, compare_at_price: null, stock_quantity: 3, track_inventory: true, allow_backorder: false, options: {}, image_url: "", sort_order: 0, is_active: true, created_at: now, updated_at: now };
const images = [{ id: "image-1", product_id: productId, url: "https://example.test/photo.svg", alt_text: "Front view", sort_order: 0, is_primary: true, created_at: now }];
await context.route("https://example.test/**", route => route.fulfill({contentType:"image/svg+xml", body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#dbe4ef"/></svg>'}));
await context.route("**/rest/v1/**", async route => {
  const request=route.request(); const url=new URL(request.url());const name=url.pathname.split("/").at(-1);
  const json=(value)=>route.fulfill({json:value,headers:{"content-range":"0-0/1"}});
  if(noKindColumns&&name==="store_products"&&(url.searchParams.get("select")||"").includes("product_kind"))
    return route.fulfill({status:400,json:{code:"42703",message:"column store_products.product_kind does not exist"}});
  if(noKindColumns&&name==="save_store_typed_product")
    return route.fulfill({status:404,json:{code:"PGRST202",message:"Could not find the function public.save_store_typed_product"}});
  if(name==="user_roles")return json({user_id:userId,role:"admin",mfa_required:true,mfa_enrolled_at:now});
  if(Number(url.searchParams.get("offset")||0)>0)return json([]);
  if(name==="cms_brands")return json([{id:brandId,name:"Space",slug:"space",is_visible:true}]);
  if(name==="store_categories")return json([{id:categoryId,name:"Phones",slug:"phones",is_active:true,spec_template:{sections:[]}}]);
  if(name==="store_collections")return json([{id:collectionId,title:"Featured",handle:"featured",is_active:true}]);
  if(name==="store_collection_products")return json(product?.collections?.map(collection_id=>({collection_id}))||[]);
  if(name==="store_product_variants")return json(product?[variant]:[]);
  if(name==="store_product_images"){
    if(request.method()==="PATCH"){
      if(failAlt)return route.fulfill({status:403,json:{message:"Alternative text denied. Retry."}});
      Object.assign(images[0],request.postDataJSON());return json(images[0]);
    }
    return json(product?images:[]);
  }
  if(name==="store_products")return json(product);
  if(name==="check_store_product_csv_conflicts")return json([]);
  if(name==="import_store_product_drafts") { assert.equal(request.postDataJSON().p_rows[0].slug, "fixture-charger"); return json(1); }
  if(name==="store_product_expected_costs")return json(product?.expectedCost == null ? null : {expected_cost:product.expectedCost});
  if(name==="save_store_advanced_product"||name==="save_store_typed_product"){
    const body=request.postDataJSON();requests.push(body);
    if(failSave)return route.fulfill({status:503,json:{message:"Save unavailable. Retry."}});
    const p=body.p_editor,d=body.p_details;
    product={id:productId,handle:body.p_slug || "qa-phone",catalog_details:body.p_catalog_details,serial_tracking:body.p_serial_tracking,expectedCost:body.p_expected_cost,title:p.p_title,description:p.p_description,title_ar:d.titleAr,description_ar:d.descriptionAr,product_type:d.productType,tags:d.tags,brand_id:p.p_brand_id,category_id:p.p_category_id,status:p.p_status,base_price:p.p_price,compare_at_price:p.p_compare_at_price,stock_quantity:p.p_stock,sku:p.p_sku,barcode:p.p_barcode,seo_title:p.p_seo_title,seo_description:p.p_seo_description,specifications:{values:p.p_specifications,keySpecs:[]},average_cost:65,collections:p.p_collection_ids,product_kind:body.p_kind,attributes:body.p_attributes};
    variant={...variant,price:p.p_price,compare_at_price:p.p_compare_at_price,sku:p.p_sku,barcode:p.p_barcode,stock_quantity:p.p_stock};
    return json({id:productId,handle:product.handle,stock:variant.stock_quantity,variant_managed_separately:false});
  }
  if(name==="update_store_product_variant"){
    const p=request.postDataJSON();variant={...variant,options:p.p_options};return json(variant);
  }
  return route.fallback();
});
const GROUP_FOR_SECTION = {
  "Phone details": "essentials", General: "essentials", Pricing: "essentials", Inventory: "essentials",
  Media: "presentation", Condition: "presentation", Variants: "presentation", Warranty: "presentation", Specifications: "presentation",
  Collections: "discovery", "Product organization": "discovery", SEO: "discovery",
  Publishing: "review", Shipping: "review", Advanced: "review",
};
const SECTION_ID = {
  "Phone details": "product-kind", General: "product-information", Pricing: "product-pricing", Inventory: "product-inventory",
  Media: "product-media", Condition: "product-condition", Variants: "product-variants", Warranty: "product-warranty",
  Specifications: "product-specifications", Collections: "product-collections", "Product organization": "product-organization",
  SEO: "product-seo", Publishing: "product-publishing", Shipping: "product-shipping", Advanced: "product-advanced",
};
async function jumpToProductSection(page, label) {
  // The setup guide lives in the checklist drawer, which closes before the page moves.
  if (!await page.getByTestId("product-review-drawer").count()) await page.getByTestId("product-review-open").click();
  const nav = page.getByRole("navigation", { name: "Product sections", exact: true });
  const groupId = GROUP_FOR_SECTION[label];
  assert.ok(groupId, "Missing stage for section: " + label);
  const toggle = nav.locator('.dashboard-form-map-group-toggle[aria-controls="product-form-group-' + groupId + '"]');
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  await nav.getByRole("button", { name: label, exact: true }).click();
  const target = SECTION_ID[label];
  await page.waitForFunction((id) => document.activeElement?.id === id, target);
  assert.equal(await page.getByTestId("product-review-drawer").count(), 0, "the drawer closes before the jump");
  if (label === "SEO") {
    const seo = page.locator('details#product-seo[data-product-section="product-seo"]');
    assert.equal(await seo.count(), 1, "SEO navigation must have exactly one actual details target");
    assert.equal(await seo.evaluate(element => element.open), true, "SEO navigation opens the extracted section");
    assert.equal(await seo.evaluate(element => document.activeElement === element), true, "SEO navigation focuses its actual target");
    await seo.getByLabel("SEO title", { exact: true }).waitFor({ state: "visible" });
  }
}
// A new width changes paddings and card order through CSS transitions, which end a frame
// later even with reduced motion. Measure only once they are done.
async function layoutSettled(page){
  await page.evaluate(async()=>{
    const running=()=>document.getAnimations().filter((item)=>item instanceof CSSTransition);
    for(let left=running();left.length;left=running())await Promise.all(left.map((item)=>item.finished.catch(()=>{})));
  });
}
const page=await context.newPage();
await page.emulateMedia({ reducedMotion: "reduce" });
page.on("pageerror",error=>errors.push(error.message));
page.on("dialog",dialog=>dialog.accept());
try{
  await page.goto(`${origin}/dashboard/products/new`);
  await page.getByLabel("Title",{exact:true}).waitFor();
  for(const [width,height] of [[320,640],[360,780],[375,812],[390,844],[430,932],[600,900],[768,1024],[820,1180],[980,900],[1024,768],[1280,800],[1440,900],[1600,900],[1920,1080],[844,390],[1180,820]]){
    await page.setViewportSize({width,height});
    await page.getByLabel("Title",{exact:true}).waitFor();
    await page.locator('#product-pricing input').first().waitFor();
    await page.evaluate(()=>scrollTo({top:0,behavior:"instant"}));
    await layoutSettled(page);
    const metrics=await page.evaluate(()=>{
      const price=document.querySelector('#product-pricing input').getBoundingClientRect();
      return {width:innerWidth,documentWidth:document.documentElement.scrollWidth,priceWidth:price.width};
    });
    assert.ok(metrics.documentWidth<=width+1,`page overflow at ${width}px`);
    assert.ok(metrics.priceWidth>=(width<=600?120:140),`price field too narrow: ${metrics.priceWidth}px at ${width}px`);
    const panes=await page.evaluate(()=>{
      const box=(selector)=>document.querySelector(selector).getBoundingClientRect().toJSON();
      const nav=document.querySelector(".dashboard-mobile-nav").getBoundingClientRect();
      return {strip:box("[data-testid=product-review-strip]"),media:box("#product-media"),title:box("#product-information"),pricing:box("#product-pricing"),specs:box("#product-specifications"),
        collections:box("#product-collections"),bar:box(".dashboard-product-footer"),navTop:nav.height?nav.top:innerHeight,height:innerHeight,
        fields:[...document.querySelectorAll("#product-information :is(input,select,button.w-full), #product-pricing :is(input,select), #product-inventory input:not([type=checkbox])")]
          .filter((field)=>field.offsetParent).map((field)=>field.getBoundingClientRect().toJSON())};
    });
    if(width>=1200){
      // The form leads; the checklist, the store card and the tools stand beside it.
      assert.ok(panes.media.top>panes.title.bottom,`photos under the basic information at ${width}px`);
      assert.ok(panes.pricing.top>panes.media.bottom,`price under the photos at ${width}px`);
      assert.ok(panes.strip.left>=panes.media.right-1&&panes.strip.top<=panes.title.top,`the checklist is beside the form at ${width}px`);
    }else{
      // One list: the checklist, photos, basic information, price, then the folded sections.
      assert.ok(panes.media.top>panes.strip.bottom&&panes.title.top>panes.media.bottom,`photos before the basic information at ${width}px`);
      assert.ok(panes.pricing.top>panes.title.bottom,`price under the basic information at ${width}px`);
    }
    assert.ok(panes.specs.top>panes.pricing.bottom&&panes.collections.top>panes.specs.bottom,`folded sections last at ${width}px`);
    if(width<=600){
      // Fields may share a row on phones, two at most, and never overlap.
      for(const [index,field] of panes.fields.entries()){
        const row=panes.fields.filter((other)=>Math.abs(other.top-field.top)<8);
        assert.ok(row.length<=(width<600?2:3),`fields share a row only where they fit at ${width}px`);
        for(const other of panes.fields.slice(index+1))
          assert.ok(field.bottom<=other.top+1||other.bottom<=field.top+1||field.right<=other.left+1||other.right<=field.left+1,`fields never overlap at ${width}px`);
      }
      assert.ok(panes.fields.every((field)=>field.height>=43),`comfortable touch fields at ${width}px`);
    }
    assert.ok(panes.bar.top>=0&&panes.bar.bottom<=panes.navTop+1,`save bar above the navigation at ${width}px`);
    const end=await page.evaluate(async()=>{
      scrollTo({top:document.documentElement.scrollHeight,behavior:"instant"});
      await new Promise((resolve)=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const note=document.querySelector(".pf-note").getBoundingClientRect(),bar=document.querySelector(".dashboard-product-footer").getBoundingClientRect();
      const nav=document.querySelector(".dashboard-mobile-nav").getBoundingClientRect();
      const edge=nav.height?nav.top:innerHeight;
      return {gap:bar.top-note.bottom,under:edge-bar.bottom,top:bar.bottom<innerHeight/4};
    });
    // Wide screens keep the save buttons in the page's top row, phones at the bottom.
    if(end.top){
      assert.ok(width>=1024&&end.gap<0,`save bar on top only on wide screens at ${width}px`);
    }else{
      assert.ok(width<1024&&end.gap>=0,`save bar covers nothing at the end of the page at ${width}px`);
      assert.ok(end.under>=-1&&end.under<=40,`no blank space under the editor at ${width}px: ${end.under}px`);
    }
    // A new product has no category yet, so it is General and has no kind panel.
    for(const label of ["General","Media","Condition","Collections","Variants","Warranty","Specifications","SEO","Pricing","Inventory","Product organization"]){
      await jumpToProductSection(page, label);
    }
    // The example under an edited field takes no room, so the next click never misses its target.
    const title=page.locator('[data-product-field="title"]').first(),typeButton=page.getByTestId("product-type-select");
    await title.fill("Shift check");
    const offset=()=>typeButton.evaluate((el)=>el.offsetTop+(el.offsetParent?.offsetTop??0));
    const focused=await offset();
    await title.evaluate((el)=>el.blur());
    assert.equal(await offset(),focused,`fields stay put when one loses focus at ${width}px`);
    await title.fill("");
    // Publishing, shipping and saved-product settings only apply once the product exists.
    for(const id of ["product-publishing","product-shipping","product-advanced"]){
      assert.equal(await page.locator(`#${id}`).count(),0,`${id} is hidden for a new product`);
    }
    if([320,390,768,980,1280,1440,1920].includes(width)){
      await page.evaluate(()=>scrollTo(0,0));
      await page.screenshot({path:`${evidence}/editor-${width}.png`,fullPage:true});
    }
    results.push({case:"responsive editor and 11 section destinations",width,pass:true,...metrics});
    console.log(JSON.stringify(results.at(-1)));
  }
  // Photos of a new product: one selected photo with its own controls.
  await page.setViewportSize({width:390,height:844});
  await page.goto(`${origin}/dashboard/products/new`);
  await page.getByRole("button",{name:"Browse main image",exact:true}).waitFor();
  const pixel=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==","base64");
  const photos=page.locator('#product-media input[type=file]').first();
  await photos.setInputFiles(["front.png","back.png","side.png"].map((name)=>({name,mimeType:"image/png",buffer:pixel})));
  const stage=page.locator(".pf-gallery-stage"),rail=page.getByRole("list",{name:"All product images",exact:true});
  await stage.getByText("Primary",{exact:true}).waitFor();
  assert.equal(await rail.getByRole("button",{name:/^Image /}).count(),3);
  assert.equal(await stage.getByRole("img").getAttribute("alt"),"front.png");
  assert.equal(await page.getByRole("button",{name:"Set as main",exact:true}).isDisabled(),true,"the main photo is already main");
  assert.equal(await page.getByText("Unsaved changes",{exact:true}).isVisible(),true,"a queued photo is an unsaved change");
  await rail.getByRole("button",{name:"Image 3 of 3",exact:true}).click();
  assert.equal(await stage.getByRole("img").getAttribute("alt"),"side.png");
  await page.getByLabel("Image alternative text",{exact:true}).fill("Side view");
  await page.getByRole("button",{name:"Move image earlier",exact:true}).click();
  assert.equal(await stage.getByText("2/3",{exact:true}).isVisible(),true,"the moved photo stays selected");
  await page.getByRole("button",{name:"Set as main",exact:true}).click();
  await stage.getByText("Primary",{exact:true}).waitFor();
  assert.equal(await page.getByLabel("Image alternative text",{exact:true}).inputValue(),"Side view","the text follows its photo");
  await page.getByRole("button",{name:"Remove image",exact:true}).click();
  assert.equal(await rail.getByRole("button",{name:/^Image /}).count(),2);
  assert.equal(await stage.getByRole("img").getAttribute("alt"),"front.png");
  results.push({case:"queued photos: select, alternative text, order, main photo, removal",pass:true});
  // Phones keep SKU, compare-at price and cost behind one row: an error there opens it.
  await page.goto(`${origin}/dashboard/products/new`);
  await page.getByLabel("Title",{exact:true}).fill("Phone error check");
  const moreFields=page.locator(".pf-more-fields"),compareAt=page.getByLabel("Compare-at price",{exact:true});
  await page.getByLabel("Price",{exact:true}).fill("100");
  await moreFields.click();await compareAt.fill("50");await moreFields.click();
  await compareAt.waitFor({state:"hidden"});
  await page.getByRole("button",{name:"Save as Draft",exact:true}).click();
  await compareAt.waitFor({state:"visible"});
  await page.waitForFunction(()=>document.activeElement?.dataset.productField==="compareAt");
  // The library is one press away on phones too, and Tab reaches what a section holds.
  await page.getByRole("button",{name:"From library",exact:true}).click();
  await page.getByRole("dialog").getByRole("button",{name:"Close",exact:true}).click();
  await page.locator("#product-warranty > summary").evaluate((el)=>{el.parentElement.open=true;el.focus();});
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(()=>Boolean(document.activeElement.closest("#product-warranty")&&document.activeElement.tagName!=="SUMMARY")),true,"Tab enters an open section");
  results.push({case:"phone: hidden field errors, library, keyboard into sections",pass:true});
  // Before the kind migration is applied the editor keeps its previous fields,
  // so nothing typed into kind fields can be lost on save.
  noKindColumns=true;
  await page.setViewportSize({width:1440,height:1000});
  await page.goto(`${origin}/dashboard/products/new`);
  await page.getByLabel("Title",{exact:true}).waitFor();
  await openOrganization(page);
  await page.getByLabel("Type label",{exact:true}).fill("Smartphone");
  await page.waitForTimeout(300);
  assert.equal(await page.locator("#product-kind").count(),0,"no Kind panel before the kind migration");
  await page.getByTestId("product-review-open").click();
  assert.equal(await page.getByRole("navigation",{name:"Product sections",exact:true}).getByRole("button",{name:"Kind",exact:true}).count(),0);
  await page.keyboard.press("Escape");
  await page.getByTestId("product-review-drawer").waitFor({state:"detached"});
  assert.equal(await page.evaluate(()=>document.activeElement?.dataset.testid),"product-review-open","closing the drawer gives focus back");
  assert.equal(await page.locator('[data-testid="variant-options-from-kind"]').count(),0,"quick colour and storage stay before the migration");
  results.push({case:"editor keeps previous fields until the kind migration is applied",pass:true});
  noKindColumns=false;
  await page.goto(`${origin}/dashboard/products/new`);
  await page.getByRole("button",{name:"Save as Draft",exact:true}).first().click();
  assert.equal(await page.getByLabel("Title",{exact:true}).getAttribute("aria-invalid"),"true");
  await page.getByLabel("Title",{exact:true}).fill("QA Phone");
  await openDescription(page);
  await page.getByRole("textbox",{name:"Description",exact:true}).fill("A real product draft description.");
  await page.getByLabel("Price",{exact:true}).fill("-1");
  await page.getByRole("button",{name:"Save as Draft",exact:true}).first().click();
  assert.equal(await page.getByLabel("Price",{exact:true}).getAttribute("aria-invalid"),"true");
  await page.getByLabel("Price",{exact:true}).fill("100");
  await page.getByLabel("Expected unit cost (optional)",{exact:true}).fill("110");
  await page.getByText("Selling price is below cost.",{exact:true}).waitFor();
  await jumpToProductSection(page, "Condition");
  await page.getByLabel("Product condition",{exact:true}).selectOption("used");
  await page.getByLabel("Cosmetic grade",{exact:true}).selectOption("A");
  await page.getByLabel("Battery health (%)",{exact:true}).fill("92");
  await jumpToProductSection(page, "Warranty");
  await page.getByLabel("Warranty type",{exact:true}).selectOption("store");
  await page.getByLabel("Duration",{exact:true}).fill("6");
  await page.getByLabel("Warranty provider",{exact:true}).fill("Space Call");
  await page.getByRole("button",{name:"Preview",exact:true}).first().click();
  await page.locator("#product-preview").waitFor();

  await page.getByLabel("Compare-at price",{exact:true}).fill("150");
  await page.getByLabel("Stock",{exact:true}).fill("3");
  await page.getByLabel("SKU",{exact:true}).fill("QA-SKU");
  await page.getByLabel("Barcode",{exact:true}).fill("12345");
  await page.getByLabel("Brand",{exact:true}).selectOption(brandId);
  await page.getByLabel("Category",{exact:true}).selectOption(categoryId);
  await openOrganization(page);
  await page.getByLabel("Type label",{exact:true}).fill("Smartphone");
  await page.getByLabel("Tags",{exact:true}).fill("Phone, Android, Phone");
  await page.getByRole("tab",{name:"AR: Arabic translation",exact:true}).click();
  await page.getByLabel("Arabic title",{exact:true}).fill("هاتف للاختبار");
  await page.getByLabel("Arabic description",{exact:true}).fill("وصف عربي للاختبار");
  await jumpToProductSection(page, "Phone details");
  await page.getByRole("button",{name:"Color: Graphite",exact:true}).click();
  // The "Phones" category is the Phone product type, so the Phone kind follows it:
  // there is no separate Kind select, and colour and storage live in "Phone details".
  assert.equal(await page.getByLabel("Kind",{exact:true}).count(),0,"the kind follows the product type");
  await jumpToProductSection(page, "Phone details");
  await page.locator("#product-kind").getByText("Phone details",{exact:true}).first().waitFor();
  await page.getByLabel("Storage",{exact:true}).fill("128GB");
  await jumpToProductSection(page, "SEO");
  await page.getByLabel("SEO title",{exact:true}).fill("QA Phone | Space Call");
  await page.getByLabel("SEO description",{exact:true}).fill("QA Phone details and availability.");
  await page.getByLabel("Search engine preview",{exact:true}).getByText("QA Phone | Space Call",{exact:true}).waitFor();
  failSave=true;
  await page.getByRole("button",{name:"Save as Draft",exact:true}).first().click();
  await page.getByText("Saving product failed: Save unavailable. Retry.",{exact:true}).first().waitFor();
  assert.equal(await page.getByText("Saving product failed: Save unavailable. Retry.",{exact:true}).count(),1,"dashboard feedback must not be duplicated by the storefront toaster");
  assert.equal(await page.getByLabel("Title",{exact:true}).inputValue(),"QA Phone");
  failSave=false;
  await page.getByRole("button",{name:"Save as Draft",exact:true}).first().click();
  await page.waitForURL(`**/dashboard/products/${productId}`);
  await page.getByLabel("Title",{exact:true}).waitFor();
  assert.deepEqual(product.tags,["Android","Phone"]);
  assert.equal(product.catalog_details.condition, "used");
  assert.equal(product.catalog_details.grade, "A");
  assert.equal(product.catalog_details.batteryHealth, 92);
  assert.equal(product.catalog_details.warranty.duration, 6);
  assert.equal(product.expectedCost, 110);
  assert.equal(product.title_ar,"هاتف للاختبار");
  assert.deepEqual(variant.options,{color:"Graphite",storage:"128GB"});
  assert.equal(requests.at(-1).p_kind,"phone");
  assert.deepEqual(requests.at(-1).p_attributes,{storage:"128GB",color:"Graphite"});
  await page.reload();
  await page.getByLabel("Title",{exact:true}).waitFor();
  assert.equal(await page.getByLabel("Type label",{exact:true}).inputValue(),"Smartphone");
  assert.equal(await page.getByLabel("Tags",{exact:true}).inputValue(),"Android, Phone");
  // Unsaved variant edits must not vanish on close, backdrop or keyboard Escape.
  await jumpToProductSection(page, "Variants");
  await page.getByRole("button",{name:"Edit Default",exact:true}).click();
  const variantDialog=page.getByRole("dialog",{name:"Edit variant",exact:true});
  await variantDialog.waitFor();
  await variantDialog.getByLabel("Price",{exact:true}).fill("");
  await variantDialog.getByRole("button",{name:"Save variant",exact:true}).click();
  await page.getByText("Enter a valid variant price.",{exact:true}).first().waitFor();
  await variantDialog.getByLabel("Price",{exact:true}).fill("100");
  await variantDialog.getByLabel("Compare-at price",{exact:true}).fill("90");
  await variantDialog.getByRole("button",{name:"Save variant",exact:true}).click();
  await page.getByText("Compare-at price cannot be below the variant selling price.",{exact:true}).first().waitFor();
  await variantDialog.getByLabel("Variant title",{exact:true}).fill("Temporary unsaved name");
  await variantDialog.getByRole("button",{name:"Close variant editor",exact:true}).click();
  const discardDialog=page.getByRole("dialog",{name:"Discard unsaved variant changes?",exact:true});
  await discardDialog.waitFor();
  await discardDialog.getByRole("button",{name:"Cancel",exact:true}).click();
  assert.equal(await variantDialog.getByLabel("Variant title",{exact:true}).inputValue(),"Temporary unsaved name");
  await page.keyboard.press("Escape");
  await discardDialog.waitFor();
  await discardDialog.getByRole("button",{name:"Discard changes",exact:true}).click();
  assert.equal(await variantDialog.count(),0);
  assert.equal(variant.title,"Default");
  results.push({case:"variant price validation and unsaved editor dismissal",pass:true});
  await page.getByRole("button",{name:/^More gallery options/}).click();
  failAlt=true;
  await page.getByLabel("Alternative text",{exact:true}).fill("Rear view");
  await page.getByRole("button",{name:"Save alternative text",exact:true}).click();
  await page.getByText("Saving alternative text failed: Alternative text denied. Retry.",{exact:true}).first().waitFor();
  assert.equal(await page.getByLabel("Alternative text",{exact:true}).inputValue(),"Rear view");
  failAlt=false;
  await page.getByRole("button",{name:"Save alternative text",exact:true}).click();
  await page.getByText("Alternative text saved.",{exact:true}).first().waitFor();
  assert.equal(images[0].alt_text,"Rear view");
  await openDescription(page);
  await page.getByRole("textbox",{name:"Description",exact:true}).fill("Updated description");
  // A saved phone shows its publishing, shipping and settings sections again.
  for(const label of ["Publishing","Shipping","Advanced"]) await jumpToProductSection(page, label);
  await page.getByRole("button",{name:"Save changes",exact:true}).first().click();
  await page.getByRole("button",{name:"Save changes",exact:true}).first().isEnabled();
  await page.getByRole("button",{name:"Publish Product",exact:true}).first().click();
  const reviewPanel = page.locator("#product-publish-review");
  await reviewPanel.getByRole("button",{name:"Confirm publish",exact:true}).waitFor();
  assert.equal(await reviewPanel.getByText("Publish blockers",{exact:true}).count(),1);
  await reviewPanel.getByRole("button",{name:"Confirm publish",exact:true}).click();
  await page.getByRole("status").filter({hasText:"Active"}).waitFor();
  assert.equal(product.status,"active");
  await page.getByRole("button",{name:"More Actions",exact:true}).click();
  await page.getByRole("menuitem",{name:"Archive",exact:true}).click();
  const confirmation=page.getByRole("dialog",{name:"Archive this product?",exact:true});
  await confirmation.waitFor();await confirmation.getByRole("button",{name:"Cancel",exact:true}).click();
  assert.equal(product.status,"active");
  results.push({case:"create/edit, validation, save failure/retry, translations, tags, variant options, reload, alt text failure/retry, publish, archive cancellation",pass:true});
  await page.goto(`${origin}/dashboard/products/new`);
  await page.getByRole("button", {name:"Import Products",exact:true}).click();
  await page.getByLabel("Product CSV file", {exact:true}).setInputFiles({
    name:"products.csv", mimeType:"text/csv",
    buffer: Buffer.from("title,slug,price,condition\nFixture Charger,fixture-charger,35,brand_new\n"),
  });
  await page.getByRole("button", {name:"Check against catalog",exact:true}).click();
  await page.mouse.click(4,4);
  await page.getByRole("button", {name:"Import as drafts (1)",exact:true}).waitFor();
  await page.getByRole("button", {name:"Import as drafts (1)",exact:true}).click();
  await page.getByText("1 products saved as drafts.", {exact:true}).waitFor();
  await page.getByRole("dialog",{name:"Import products",exact:true}).getByRole("button",{name:"Close",exact:true}).click();
  await page.getByLabel("Title",{exact:true}).fill("Draft without a price");
  await page.getByText("Draft auto-saved",{exact:true}).waitFor({timeout: 8000});
  assert.equal(requests.at(-1).p_editor.p_price, 0);
  assert.equal(requests.at(-1).p_editor.p_status, "draft");
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(() => {
    localStorage.setItem("spacecall-language","ar");
    localStorage.setItem("spacecall-dashboard-theme","dark");
  });
  await page.reload();
  await page.locator('html[dir=rtl][data-dashboard-theme="dark"]').waitFor({state:"attached"});
  await page.locator("#product-condition > summary").getByText("حالة المنتج",{exact:true}).waitFor();
  await page.locator(".dashboard-product-footer [role=group]").waitFor({state:"visible"});
  assert.equal(await page.locator("html").getAttribute("data-dashboard-theme"), "dark");
  results.push({case:"CSV, autosave without price, mobile actions, Arabic RTL and dark mode",pass:true});
  assert.deepEqual(errors,[]);
  await writeFile(`${evidence}/interaction-results.json`,JSON.stringify({results,errors,saveRequests:requests.length},null,2));
  console.log(JSON.stringify({results,errors}));
}catch(error){
  // Report the original failure even when the page has crashed or is navigating.
  console.error("Original product editor browser failure:", error);
  const body = await page.locator("body").innerText({timeout: 2000}).catch(() => "Page body unavailable");
  console.error(JSON.stringify({url:page.url(),body:body.slice(-3000),errors,results}));
  await page.screenshot({path:`${evidence}/failure.png`,fullPage:true,timeout:5000}).catch(()=>{});
  throw error;
}finally{await browser.close();}
