// Exercise the real sandbox bundles after npm run build. Keep the host window
// wide so a narrow file pane cannot accidentally use the outer screen width.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright-core";
import { doc, docx, pdf, ppt, pptx } from "../client/generated/readers.ts";
import { sender } from "../shared/transfer.ts";

const csp = "default-src 'none';script-src 'unsafe-inline' 'unsafe-eval' blob:;style-src 'unsafe-inline';img-src data: blob:;font-src data:;connect-src 'none'";
const browser = await chromium.launch({ executablePath: process.env.CHROME });

async function check(file, html, selector, initialWidth) {
  const page = await browser.newPage({ viewport: {width: 1600, height: 960}, hasTouch: initialWidth === 390 });
  page.setDefaultTimeout(10000);
  const bytes = readFileSync("samples/" + file);
  const body = '<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="' + csp + '">' +
    gunzipSync(Buffer.from(html, "base64"));
  await page.setContent(`<iframe sandbox="allow-scripts" width="${initialWidth}" height="900"></iframe>`);
  await page.evaluate(body => {
    window.messages = [];
    addEventListener("message", ({data}) => messages.push(data));
    document.querySelector("iframe").srcdoc = body;
  }, body);
  const recv = async () => {
    await page.waitForFunction(() => messages.length);
    return page.evaluate(() => messages.shift());
  };
  const send = m => page.evaluate(msg => frames[0].postMessage(msg, "*"), m);
  assert.equal((await recv()).type, "ready");
  const frame = page.frames()[1];
  let id = 0;
  async function load() {
    const next = sender(bytes, ++id);
    await send({type:"cancel", id});
    await send({type:"start", id, size:bytes.length});
    let m;
    while ((m = await recv()).type === "ack") await send(next(m.index));
    assert.equal(m.type, "shown", m.reason);
  }
  async function measure(width) {
    await page.locator("iframe").evaluate((el,w) => { el.width = String(w); }, width);
    await frame.waitForFunction(w => innerWidth === w, width);
    return frame.locator(selector).first().evaluate(async sheet => {
      // ResizeObserver can rescale the document on the next layout pass.
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      const rect = sheet.getBoundingClientRect();
      return { width: rect.width, center: rect.x + rect.width / 2, zoom: document.querySelector("#zoom").innerText };
    });
  }
  async function expectSize(width, fraction) {
    const result = await measure(width);
    const context = `${file} at ${width}px, expected ${fraction} of the pane, got ${JSON.stringify(result)}`;
    // Allow for the reader's 24–32 px margins and a reserved scrollbar.
    assert.ok(result.width >= width * fraction - 52 && result.width <= width * fraction + 3, context);
    assert.ok(Math.abs(result.center - width / 2) <= 12, context);
  }

  await load();
  await expectSize(initialWidth, initialWidth === 390 ? 1 : .5);
  if (initialWidth === 390) {
    await expectSize(844, 1); // Touch screen in landscape orientation.
  } else {
    await expectSize(620, 1);
    await expectSize(390, 1);
    await expectSize(1440, .5);
    await frame.locator("#fit").click();
    await expectSize(1440, 1);
    await frame.locator("#fit").click();
    await expectSize(1440, .5);
    await load();
    await expectSize(1440, .5);
    await frame.locator("#zoom").click();
    const manual = await measure(1440);
    assert.equal(manual.zoom, "100%");
    const resized = await measure(620);
    assert.equal(resized.zoom, "100%");
    assert.ok(Math.abs(resized.width - manual.width) < 2, file + " manual width changed on resize");
    await load();
    const reloaded = await measure(620);
    assert.equal(reloaded.zoom, "100%");
    assert.ok(Math.abs(reloaded.width - manual.width) < 2, file + " manual width changed on reload");
  }
  await page.close();
  console.log("PASS", file, "initial pane", initialWidth);
}

try {
  for (const [file, html, selector] of [
    ["report.docx", docx, ".word-pages .layout-page"],
    ["legacy.doc", doc, ".word-pages .layout-page"],
    ["paper.pdf", pdf, ".pdfViewer .page"],
    ["legacy.ppt", ppt, ".pptx-stage .slide"],
    ["briefing.pptx", pptx, ".pptx-stage .slide"],
  ]) {
    await check(file, html, selector, 1440);
    await check(file, html, selector, 390);
  }
} finally {
  await browser.close();
}
