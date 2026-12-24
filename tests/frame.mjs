import { chromium } from "playwright-core";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { pdf, docx, pptx, doc, ppt } from "../client/generated/readers.ts";
import { sender } from "../shared/transfer.ts";
import { blankReview } from "../shared/review.ts";
import assert from "node:assert/strict";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  for (const [format, html, files, total, searches] of [
    ["docx",docx,["report.docx","corrupt.docx","complex.docx"],3,[["检查",4],["FIELD",3]]],
    ["pdf",pdf,["paper.pdf","corrupt.pdf","encrypted.pdf","scan.pdf","long.pdf"],3,[["检查",6],["Pedestrian",3]]],
    ["pptx",pptx,["briefing.pptx","corrupt.pptx"],3,[["检查",3],["FIELD",3]]],
    ["doc",doc,["legacy.doc","truncated.doc"],1,[["检查",2]]],
    ["ppt",ppt,["legacy.ppt","truncated.ppt"],2,[["检查",3],["城市绿道",2]]],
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
    const frame = page.frames()[1];
    const transfer = async bytes => {
      const next = sender(bytes, ++id);
      await send({type:"cancel",id});
      await send({type:"start",size:bytes.length,id,version:format==="doc"? String(id).repeat(64) : ""});
      let m;
      while ((m=await recv()).type==="ack") await send(next(m.index));
      if (m.type==="shown" && format==="doc") await send({type:"review-load",id,data:blankReview()});
      return m;
    };
    for (const file of files) {
      // Truncate a real compound file so the parser sees a valid signature.
      const bytes = file.startsWith("truncated.")
        ? readFileSync("samples/" + files[0]).subarray(0,512) : readFileSync("samples/" + file);
      const m = await transfer(bytes);
      console.log(file,m,await frame.locator("#total").allTextContents());
      assert.equal(m.type,/corrupt|encrypted|truncated/.test(file)?"error":"shown");
      assert.equal(await frame.locator(".reader").count(),1);
      if (format==="doc") {
        const sheet = frame.locator(".word-pages > .layout-page");
        assert.match(await sheet.textContent(), /城市绿道设施更新简报/);
        assert.equal(await sheet.locator("table tr").count(),4);
        assert.deepEqual(await sheet.locator("table tr").last().locator("td").allTextContents(),["照明灯","2160"]);
        assert.ok(await sheet.locator("img").evaluate(image=>image.naturalWidth>0));
      }
      if (format==="ppt") {
        const slides = frame.locator(".slide[data-page-number]");
        assert.equal(await slides.count(),2);
        assert.match(await slides.nth(0).textContent(), /三项设施共需 5,120 元/);
        assert.match(await slides.nth(1).textContent(), /验收前的现场检查/);
      }
      if (file===files[0]) {
        assert.equal(await frame.locator("#total").innerText(),String(total));
        assert.equal(await frame.locator("header").evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(36, 40, 46)");
        await frame.locator("#zoom").click();
        const query = frame.locator("#query");
        for (const [word,n] of searches) {
          await frame.locator("#search").click();
          await query.fill(word);
          await frame.getByText("1 / "+n,{exact:true}).waitFor({timeout:3000});
          await query.press("Enter");
          await frame.getByText("2 / "+n,{exact:true}).waitFor({timeout:3000});
          if (format==="ppt") assert.equal(await frame.locator("#page").inputValue(),"2");
          await query.press("Escape");
        }
      }
      if (m.type==="error") {
        assert.equal(await frame.locator("#zoom").innerText(),"100%");
        assert.equal(await frame.locator("#total").innerText(),String(total));
      }
    }
    if (format==="doc") {
      // Swap one UTF-16 code unit for a hard break without moving any streams.
      const revision = readFileSync("samples/legacy.doc");
      revision.writeUInt16LE(0x0c,revision.indexOf(Buffer.from("、","utf16le")));
      assert.equal((await transfer(revision)).type,"shown");
      assert.equal(await frame.locator("#total").innerText(),"2");
      assert.match(await frame.locator("#text-diff [role=status]").textContent(),/上次预览.*文字变化/);
      await frame.locator("#search").click();
      await frame.locator("#query").fill("检查");
      await frame.locator("#query").press("Enter");
      assert.equal(await frame.locator("#page").inputValue(),"2");
      await frame.locator("#query").press("Escape");
      const cell = frame.locator(".layout-page").nth(1).locator("td").last();
      await cell.evaluate(el => {
        getSelection().selectAllChildren(el);
        el.dispatchEvent(new MouseEvent("mouseup",{bubbles:true}));
      });
      await frame.locator(".quote-action").click({timeout:3000});
      await frame.locator("#comment").fill("核对金额");
      await frame.locator("#save").click();
      const request = await recv();
      assert.equal(request.type,"review-save");
      const [note] = request.data.notes;
      assert.equal(note.page,2);
      assert.equal(note.quote,"2160");
      assert.ok(note.boxes.length);
    }
    await page.locator("iframe").evaluate(el=>el.remove());
    for(let i=0; i<20 && workers.size; i++) await page.waitForTimeout(100);
    assert.equal(workers.size,0,"workers still alive after frame detached");
    await page.close();
  }
} finally { await browser.close(); }
