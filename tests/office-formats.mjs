// Runs only with the temporary mock daemon in agent-draft.mjs.
import assert from "node:assert/strict";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { read, write } from "styled-exceljs";

export async function testOfficeFormats({ page, cli, agent, serverId, project, evidence }) {
  const { id, cwd, workspaceId } = agent;
  await page.getByTestId("sidebar-workspace-title-" + serverId + ":" + workspaceId).click();
  await page.getByText(/end of synthetic stream/).first().waitFor();
  const names = ["legacy.doc","legacy.ppt","budget.xls","budget.xlsx"];
  cli("send", id, "--no-wait", "Stream separate Thinking paragraphs.");
  await page.getByText("Thinking", { exact:true }).first().waitFor();
  for (const name of names) copyFileSync(project+"samples/"+name,cwd+"/"+name);
  cli("wait",id,"--timeout","20");
  const lastMessage=cli("ls")[0].lastUserMessageAt;
  const card = page.getByTestId("office-turn-card");
  await card.waitFor();
  const rows = card.getByTestId("office-turn-row");
  assert.equal(await rows.count(),names.length);
  for (const name of names) {
    const row = rows.filter({has:page.getByText(name,{exact:true})});
    await row.getByTestId("office-turn-open").locator("svg").first().hover();
    assert.equal(await row.getAttribute("title"),"./"+name);
  }
  if (!await page.getByLabel("Browse workspace files").isVisible()) await page.getByLabel("Open Explorer sidebar").click();
  await page.getByLabel("Browse workspace files").click();
  const tree = page.getByTestId("file-explorer-tree-scroll");
  await page.getByLabel("Refresh files",{exact:true}).click();
  const iframe=page.locator("iframe:visible").last();
  const view=iframe.contentFrame().locator(".reader:not(.pending)");
  const get=id=>view.locator("#"+id);
  const cell=address=>view.locator('.sheet-cell[data-cell="'+address+'"]');
  const tab=label=>view.getByRole("tab",{name:label});
  for (const name of names) {
    const format=name.split(".")[1].toUpperCase();
    const item=tree.getByText(name,{exact:true});
    const row=tree.getByTestId(/^file-explorer-row-\d+$/).filter({has:page.getByText(name,{exact:true})});
    await row.locator('svg[style*="background-image"]').waitFor();
    await item.click();
    try {
      await view.locator("header strong",{hasText:new RegExp("^"+format+"$")}).waitFor();
    } catch(e) {
      console.error("Opening",name,(await page.locator("body").innerText()).slice(-480));
      throw e;
    }
    await get("review").waitFor();
    if (format==="DOC" || format==="PPT") {
      assert.equal(await get("total").textContent(), format==="DOC" ? "1" : "2");
      await get("search").click();
      await get("query").fill("检查");
      await get("count").filter({hasText:format==="DOC"?"1 / 2":"1 / 3"}).waitFor();
      await get("close").click();
      await iframe.screenshot({path:evidence+"/web-legacy-"+format.toLowerCase()+".png",animations:"disabled"});
      console.log("PASS:",name,"opened from the Web tree, search and page count");
      continue;
    }
    assert.equal(await get("total").textContent(),"2");
    await cell("D6").click();
    assert.equal(await get("formula").inputValue(),"=SUM(D3:D5)");
    assert.equal(await cell("D6").textContent(),"5,120.00");
    assert.notEqual(await cell("D6").evaluate(el=>getComputedStyle(el).color),"rgb(255, 255, 255)");
    assert.equal(await cell("B1").count(),0,"merged header");
    await get("search").click();
    await get("query").fill("待复核");
    await cell("D5").filter({hasText:"待复核"}).waitFor();
    assert.equal(await cell("A3").textContent(),"2026-05-04");
    assert.equal(await tab("执行记录").getAttribute("aria-selected"),"true");
    await get("close").click();
    await tab("项目预算").click();
    await get("address").fill("d5:b3");
    await get("address").press("Enter");
    assert.equal(await get("address").inputValue(),"B3:D5");
    await cell("D6").click();
    if (format==="XLS") await iframe.screenshot({path:evidence+"/web-xls.png",animations:"disabled"});
    const move=({x,y,width,height})=>{
      return page.mouse.move(x+width/2,y+height/2,{steps:5});
    };
    const [start,end]=await view.locator('.sheet-cell:is([data-cell="B3"],[data-cell="D5"])')
      .evaluateAll(cells=>cells.map(cell=>cell.getBoundingClientRect().toJSON()));
    const frame=await iframe.boundingBox();
    for (const item of [start,end]) {item.x+=frame.x;item.y+=frame.y;}
    await move(start);
    await page.mouse.down();
    await move(end);
    await page.mouse.up();
    assert.equal(await get("address").inputValue(),"B3:D5");
    const tsv=await view.locator(".sheet-scroll").evaluate(el=>{
      const clipboardData=new DataTransfer();
      el.dispatchEvent(new ClipboardEvent("copy",{clipboardData,bubbles:true,cancelable:true}));
      return clipboardData.getData("text/plain");
    });
    assert.deepEqual(tsv.split("\n").map(row=>row.split("\t").length),[3,3,3]);
    console.log("PASS:",name,"cells, merged title, formula, date, sheet search, address, drag and TSV");
  }

  const title="项目预算!B3:D5", comment="请复核这三项的单价和数量，保留计算公式。";
  await get("sheet-note").click();
  assert.equal(await get("location").textContent(),title);
  await get("comment").fill(comment);
  await get("save").click();
  const note=get("notes").locator(".note-title").filter({hasText:title});
  await note.waitFor();
  await tab("执行记录").click();
  await note.click();
  assert.equal(await get("address").inputValue(),"B3:D5");
  await view.locator(".sheet-mark").waitFor();
  await page.mouse.move(1,1);
  await iframe.screenshot({path:evidence+"/web-xlsx-review.png",animations:"disabled"});
  await get("handoff").click();
  const preview=await page.getByTestId("review-preview").textContent();
  assert.ok(preview.includes(title) && preview.includes(comment) && preview.includes("960"));
  await page.getByTestId("review-append-"+id).click();
  const input=page.locator('textarea[placeholder^="Message the agent"]:visible').first();
  await page.waitForFunction(el=>document.activeElement===el,await input.elementHandle());
  assert.equal(await input.inputValue(),preview);
  const after=cli("ls")[0];
  assert.equal(after.status,"idle");
  assert.equal(after.lastUserMessageAt,lastMessage);
  console.log("PASS: range batch, saved note, location and exact mock Agent draft, no sending");
  await tree.getByText("budget.xlsx",{exact:true}).click();
  await get("review").waitFor();
  if (!(await note.isVisible())) await get("review").click();
  await note.waitFor();
  const path=cwd+"/budget.xlsx";
  const book=read(readFileSync(path));
  book.Sheets["项目预算"].A3={t:"s",v:"变更后"};
  writeFileSync(path,write(book,{type:"buffer",bookType:"xlsx"}));
  await cell("A3").filter({hasText:"变更后"}).waitFor({timeout:20000});
  if (!(await note.isVisible())) await get("review").click();
  await note.waitFor();
  assert.equal(await get("state").textContent(),"待复核");
  assert.equal(await note.isDisabled(),true);
  assert.equal(await get("handoff").isDisabled(),true);
  console.log("PASS: reloaded changed workbook, prevented stale range handoff");
}
