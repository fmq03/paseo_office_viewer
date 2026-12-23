import { chromium } from "playwright-core";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { pdf, docx, pptx } from "../client/generated/readers.ts";
import { sender } from "../shared/transfer.ts";
import assert from "node:assert/strict";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  for (const [format, html, files] of [
    ["docx",docx,["report.docx","corrupt.docx","complex.docx"]],
    ["pdf",pdf,["paper.pdf","corrupt.pdf","encrypted.pdf","scan.pdf","long.pdf"]],
    ["pptx",pptx,["briefing.pptx","corrupt.pptx"]],
  ]) {
    const page = await browser.newPage({colorScheme:"dark"});
    const workers = new Set();
    page.on("worker", worker => {
      workers.add(worker);
      worker.on("close", () => workers.delete(worker));
    });
    page.on("pageerror", e => console.error(e.message.slice(0,160), e.stack?.slice(0,240)));
    page.on("console", m => { if (m.type()==="error") console.warn(m.text().slice(0,200)); });
    await page.setContent('<iframe sandbox="allow-scripts" width="850" height="960"></iframe>');
    const csp = "default-src 'none';script-src 'unsafe-inline' 'unsafe-eval' blob:;style-src 'unsafe-inline';img-src data: blob:;font-src data:;connect-src 'none'";
    const body = '<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="'+csp+'">' + gunzipSync(Buffer.from(html,"base64"));
    await page.evaluate(body => {
      window.messages = [];
      addEventListener("message", ({data}) => messages.push(data));
      document.querySelector("iframe").srcdoc = body;
    }, body);
    const recv = async () => {
      await page.waitForFunction(() => messages.length, null, {timeout:5000});
      return page.evaluate(() => messages.shift());
    };
    const send = m => page.evaluate(msg => frames[0].postMessage(msg,"*"),m);
    assert.equal((await recv()).type,"ready");
    let id = 0;
    for (const file of files) {
      const bytes = readFileSync("samples/" + file);
      const next = sender(bytes, ++id);
      await send({type:"cancel",id});
      await send({type:"start",size:bytes.length,id});
      let m;
      while ((m=await recv()).type==="ack") await send(next(m.index));
      console.log(file,m,await page.frames()[1].locator("#total").allTextContents());
      assert.equal(m.type,/corrupt|encrypted/.test(file)?"error":"shown");
      const frame = page.frames()[1];
      assert.equal(await frame.locator(".reader").count(),1);
      if (file==="paper.pdf" || file==="report.docx" || file==="briefing.pptx") {
        assert.equal(await frame.locator("header").evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(36, 40, 46)");
        await frame.locator("#zoom").click();
        const query = frame.locator("#query");
        for (const [word,n] of [["检查",{pdf:6,docx:4,pptx:3}[format]],[format==="pdf"?"Pedestrian":"FIELD",3]]) {
          await frame.locator("#search").click();
          await query.fill(word);
          await frame.getByText("1 / "+n,{exact:true}).waitFor({timeout:3000});
          await query.press("Enter");
          await frame.getByText("2 / "+n,{exact:true}).waitFor({timeout:3000});
          await query.press("Escape");
        }
      }
      if (m.type==="error") {
        assert.equal(await frame.locator("#zoom").innerText(),"100%");
        assert.equal(await frame.locator("#total").innerText(),"3");
      }
    }
    await page.locator("iframe").evaluate(el=>el.remove());
    for(let i=0; i<20 && workers.size; i++) await page.waitForTimeout(100);
    assert.equal(workers.size,0,"workers still alive after frame detached");
    await page.close();
  }
} finally { await browser.close(); }
