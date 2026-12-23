// Reuse the report's page setup and live PAGE / NUMPAGES footer. No private
// documents or additional files are needed to exercise off-screen pages.
import { chromium } from "playwright-core";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { docx } from "../client/generated/readers.ts";
import { sender } from "../shared/transfer.ts";

const marker = n => "核对标记_" + String(n).padStart(3, "0");
function fixture(count) {
  const parts = unzipSync(readFileSync("samples/report.docx"));
  const key = "word/document.xml";
  const paragraphs = Array.from({ length: count }, (_, i) => `
    <w:p><w:pPr>${i ? "<w:pageBreakBefore/>" : ""}</w:pPr>
    <w:r><w:t>${marker(i + 1)}</w:t></w:r></w:p>
    <w:p><w:r><w:t>请检查本页</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>统计数据。</w:t></w:r></w:p>
  `).join("");
  const xml = strFromU8(parts[key]);
  parts[key] = strToU8(xml.replace(/<w:body>[\s\S]*?<w:sectPr\b/, "<w:body>" + paragraphs + "<w:sectPr"));
  return zipSync(parts);
}

const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 960 } });
  page.setDefaultTimeout(10000);
  await page.setContent('<iframe sandbox="allow-scripts" width="850" height="900"></iframe>');
  await page.evaluate(html => {
    window.messages = [];
    addEventListener("message", event => messages.push(event.data));
    document.querySelector("iframe").srcdoc = html;
  }, gunzipSync(Buffer.from(docx, "base64")).toString());
  const recv = async () => {
    await page.waitForFunction(() => messages.length);
    return page.evaluate(() => messages.shift());
  };
  const send = m => page.evaluate(msg => frames[0].postMessage(msg, "*"), m);
  assert.equal((await recv()).type, "ready");
  const frame = page.frames()[1];
  const input = frame.locator("#page");
  const sheets = frame.locator(".word-pages .layout-page");
  // EigenPal 1.9.0 switches to virtualized shells at eight pages.
  for (const count of [6, 8, 10, 20, 100]) {
    const bytes = fixture(count);
    const next = sender(bytes, count);
    await send({ type: "cancel", id: count });
    await send({ type: "start", id: count, size: bytes.length });
    let response;
    while ((response = await recv()).type === "ack") await send(next(response.index));
    assert.equal(response.type, "shown", response.reason);
    assert.equal(await sheets.count(), count);
    const texts = await sheets.allTextContents();
    texts.forEach((text, i) => {
      assert.ok(text.includes(marker(i + 1)), "Empty page " + (i + 1));
      assert.ok(text.includes("第 " + (i + 1) + " 页 / 共 " + count + " 页"));
    });
    for (const n of [Math.floor(count / 2), count]) {
      await input.fill(String(n));
      await input.press("Enter");
      await frame.getByText(marker(n), { exact: true }).waitFor();
      assert.equal(await input.inputValue(), String(n));
      assert.ok(await sheets.nth(n - 1).evaluate(el => {
        const r = el.getBoundingClientRect();
        return r.top < innerHeight && r.bottom > 0;
      }));
    }
    await frame.locator("#search").click();
    const query = frame.locator("#query");
    await query.fill("本页统计");
    assert.equal(await frame.locator("#count").innerText(), "1 / " + count);
    await query.press("Shift+Enter");
    assert.equal(await frame.locator("#count").innerText(), count + " / " + count);
    await query.fill(marker(count));
    assert.equal(await frame.locator("#count").innerText(), "1 / 1");
    await query.press("Escape");
    assert.equal(await input.inputValue(), String(count));
    console.log("DOCX", count, "pages, each footer, jumps and cross-run search passed");
  }
  // Use the browser's normal text selection and clipboard path on the last page.
  const last = frame.getByText(marker(100), { exact: true });
  const box = await last.boundingBox();
  assert.ok(box);
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 1, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, y, { steps: 12 });
  await page.mouse.up();
  assert.equal(await frame.evaluate(() => getSelection().toString().trim()), marker(100));
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+f");
  await page.keyboard.press("Control+v");
  assert.equal(await frame.locator("#query").inputValue(), marker(100));
  console.log("DOCX page 100 mouse selection and clipboard passed");
} finally {
  await browser.close();
}
