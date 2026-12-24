// Browser regression for the bundled workbook reader. The fixture stays in memory.
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright-core";
import { utils, write } from "styled-exceljs";
import { sheet } from "../client/generated/readers.ts";
import { chunkSize, sender } from "../shared/transfer.ts";

function workbook() {
  const book = utils.book_new();
  const rows = Array.from({length:10_000}, (_, i) => ["记录 " + (i+1), i+1, 2*(i+1)]);
  // Use a deliberately stale saved result to detect accidental recalculation.
  rows[9999] = ["末行核对", 10000, {t:"n", f:"B10000*2", v:77777}];
  rows[0].push("未公开列", '<img src="https://example.invalid/asset">');
  rows[1][0] = "未公开行";
  const data = utils.aoa_to_sheet(rows);
  utils.cell_set_hyperlink(data.A1, "https://example.invalid/link");
  data["!rows"] = [{},{hidden:true}];
  data["!cols"] = [{wch:20},{wch:12},{wch:16},{hidden:true}];
  utils.book_append_sheet(book,data,"一万行");
  for (const visibility of [1,2]) {
    utils.book_append_sheet(book,utils.aoa_to_sheet([["未公开内容"]]),"未公开表"+visibility);
    utils.book_set_sheet_visibility(book,visibility,visibility);
  }
  return write(book,{type:"buffer",bookType:"xlsx"});
}

const bytes = workbook();
assert.ok(bytes.length > chunkSize);
const browser = await chromium.launch({executablePath:process.env.CHROME});
try {
  const page = await browser.newPage({offline:true});
  const issues = [];
  page.on("pageerror", error => issues.push(error.message));
  page.on("console", message => { if (message.type()==="error") issues.push(message.text()); });
  await page.route(/^https?:/, route => {
    issues.push(route.request().url());
    return route.abort();
  });
  page.setDefaultTimeout(10_000);
  await page.setContent('<iframe sandbox="allow-scripts" width="850" height="640"></iframe>');
  const csp = "default-src 'none';script-src 'unsafe-inline' 'unsafe-eval' blob:;style-src 'unsafe-inline';img-src data: blob:;font-src data:;connect-src 'none'";
  await page.evaluate(body => {
    window.messages = [];
    addEventListener("message", ({data}) => messages.push(data));
    document.querySelector("iframe").srcdoc = body;
  }, '<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="'+csp+'">' + gunzipSync(Buffer.from(sheet,"base64")));
  const send = message => page.evaluate(m=>frames[0].postMessage(m,"*"),message);
  const receive = async () => {
    await page.waitForFunction(()=>messages.length);
    return page.evaluate(()=>messages.shift());
  };
  async function load(data,id) {
    const next = sender(data,id);
    await send({type:"cancel",id});
    await send({type:"start",id,size:data.length});
    let reply;
    while ((reply=await receive()).type==="ack") await send(next(reply.index));
    assert.equal(reply.id,id);
    return reply;
  }
  assert.equal((await receive()).type,"ready");
  assert.deepEqual(await load(bytes,1),{type:"shown",id:1});
  const frame = page.frames()[1];
  const grid = frame.getByRole("grid");
  const cell = address => grid.locator('[data-cell="'+address+'"]');
  const address = frame.locator("#address");
  const formula = frame.locator("#formula");
  const query = frame.locator("#query");
  // Count all attached cell nodes, including any hidden by CSS.
  const countCells = () => grid.locator(".sheet-cell").count();
  await cell("A1").waitFor();
  const initial = await countCells();
  assert.ok(initial > 0 && initial < 500);
  assert.equal(await cell("A10000").count(),0);
  assert.deepEqual(await frame.getByRole("tab").allTextContents(),["一万行"]);
  assert.equal(await frame.locator("#total").textContent(),"1");
  assert.doesNotMatch(await grid.textContent(),/未公开/);
  assert.equal(await grid.locator("a,img").count(),0);
  assert.match(await cell("E1").textContent(),/^<img /);
  await cell("A1").click();
  await grid.press("ArrowDown");
  assert.equal(await address.inputValue(),"A3","skip hidden rows");
  await grid.press("Shift+ArrowRight");
  await grid.press("Shift+ArrowRight");
  await grid.press("Shift+ArrowLeft");
  assert.equal(await address.inputValue(),"A3:B3");
  await cell("C3").click();
  await grid.press("Shift+ArrowLeft");
  await grid.press("Shift+ArrowLeft");
  assert.equal(await address.inputValue(),"A3:C3","reverse selection");
  await grid.press("ArrowRight");
  assert.equal(await address.inputValue(),"E3","skip hidden columns");
  await frame.locator("#search").click();
  await query.fill("未公开");
  assert.equal(await frame.locator("#count").textContent(),"0 / 0");
  await query.fill("末行核对");
  await cell("A10000").waitFor();
  assert.equal(await frame.locator("#count").textContent(),"1 / 1");
  assert.equal(await address.inputValue(),"A10000");
  assert.equal(await cell("A1").count(),0);
  const final = await countCells();
  assert.ok(final > 0 && final < 500);
  assert.ok(await grid.evaluate(el=>el.scrollTop+el.clientHeight >= el.scrollHeight-1));
  await query.press("Escape");
  await cell("C10000").click();
  assert.equal(await formula.isEditable(),false);
  assert.equal(await formula.inputValue(),"=B10000*2");
  assert.equal(await cell("C10000").textContent(),"77777");

  const damaged = await load(bytes.subarray(0,512),2);
  assert.equal(damaged.type,"error");
  assert.match(damaged.reason,/保留上次预览/);
  assert.equal(await frame.locator(".reader").count(),1);
  assert.equal(await address.inputValue(),"C10000");
  assert.equal(await formula.inputValue(),"=B10000*2");
  assert.equal(await cell("C10000").textContent(),"77777");
  assert.deepEqual(issues,[]);
  console.log("XLSX", {rows:10_000,bytes:bytes.length,initialCells:initial,finalCells:final});
} finally {
  await browser.close();
}
