// Reuse the report's page setup and live PAGE / NUMPAGES footer. No private
// documents or additional files are needed to exercise off-screen pages.
import { chromium } from "playwright-core";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { docx } from "../client/generated/readers.ts";
import { blankReview } from "../shared/review.ts";
import { sender } from "../shared/transfer.ts";

const marker = n => "核对标记_" + String(n).padStart(3, "0");
function fixture(count, changed = 0) {
  const parts = unzipSync(readFileSync("samples/report.docx"));
  const key = "word/document.xml";
  const paragraphs = Array.from({ length: count }, (_, i) => `
    <w:p><w:pPr>${i ? "<w:pageBreakBefore/>" : ""}</w:pPr>
    <w:r><w:t>${marker(i + 1)}${changed === i+1 ? "已修订" : ""}</w:t></w:r></w:p>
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
  const viewer = frame.locator(".reader:not(.pending)");
  const input = viewer.locator("#page");
  const sheets = viewer.locator(".word-pages > .layout-page");
  const content = frame.locator(".layout-page-content > *");
  const mounted = sheets.filter({ has: content });

  // The first visible preview may already be gone by the time the full
  // layout reports "shown". Observe it before sending the first file.
  await frame.evaluate(first => {
    // Count successful background layouts rather than silent main-thread fallbacks.
    window.layouts = 0;
    window.Worker = class extends Worker {
      constructor(url) {
        super(url);
        this.addEventListener("message", e => {
          if (e.data.data?.layout?.pages.length) window.layouts++;
        });
      }
      postMessage(...args) {
        if (window.holdLayout) window.blocked = true;
        else super.postMessage(...args);
      }
    };
    window.earlyPreview = { seen: false, wrongTotal: false };
    window.previewObserver = new MutationObserver(() => {
      const preview = document.querySelector(".word-preview");
      if (!preview?.checkVisibility({ visibilityProperty: true })) return;
      const text = preview.innerText;
      if (text.includes(first)) {
        window.earlyPreview.seen = true;
        preview.scrollTop = 240;
      }
      if ([...text.matchAll(/共\s*(\d+)\s*页/g)].some(m => Number(m[1]) !== 100))
        window.earlyPreview.wrongTotal = true;
    });
    window.previewObserver.observe(document.body, {
      childList: true, subtree: true, attributes: true, characterData: true,
    });
  }, marker(1));

  async function jump(n, count) {
    await input.fill(String(n));
    await input.press("Enter");
    const target = sheets.nth(n - 1);
    await target.getByText(marker(n), { exact: true }).waitFor();
    assert.ok((await target.textContent()).includes("第 " + n + " 页 / 共 " + count + " 页"),
      "Incorrect footer on page " + n);
    assert.equal(await input.inputValue(), String(n));
    assert.ok(await target.evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.top < innerHeight && r.bottom > 0;
    }));
  }
  async function checkHit(pageNumber, text, expectedCount) {
    await viewer.locator("#count").filter({ hasText: new RegExp("^" + expectedCount + "$") }).waitFor();
    await frame.waitForFunction(([pageNumber, text]) => {
      const pages = document.querySelectorAll(".reader:not(.pending) .word-pages > .layout-page");
      const hit = CSS.highlights.get("active")?.values().next().value;
      if (!hit || !pages[pageNumber - 1]?.contains(hit.startContainer) || hit.toString() !== text) return false;
      const rect = hit.getBoundingClientRect();
      return rect.top < innerHeight && rect.bottom > 0;
    }, [pageNumber, text]);
  }
  async function checkWindow() {
    const n = await mounted.count();
    assert.ok(n > 0 && n <= 10, "Expected 1–10 mounted pages, got " + n);
  }

  // A revision identifies a transfer, independently of document length.
  let id = 0;
  async function transfer(bytes, version = "") {
    const next = sender(bytes, ++id);
    await send({ type: "cancel", id });
    await send({ type: "start", id, size: bytes.length, version, progress: true });
    let response;
    while ((response = await recv()).type === "ack") await send(next(response.index));
    const stages = [];
    while (response.type === "progress") {
      assert.equal(response.id, id);
      stages.push(response.data);
      response = await recv();
    }
    assert.equal(response.type, "shown", response.reason);
    assert.equal(response.id, id);
    if (version) await send({type:"review-load", id, data:blankReview()});
    return stages;
  }
  const lengths = [100, 6, 8, 10, 20, 100];
  for (const [i, count] of lengths.entries()) {
    const phases = await transfer(fixture(count), i === lengths.length - 1 ? "a".repeat(64) : "");
    assert.deepEqual(phases, id === 1 ? ["layout", "preview"] : ["layout"]);
    if (id === 1) {
      assert.equal(await frame.evaluate(() => window.layouts), 1);
      const preview = await frame.evaluate(() => {
        window.previewObserver.disconnect();
        return window.earlyPreview;
      });
      assert.deepEqual(preview, { seen: true, wrongTotal: false });
      await frame.locator(".word-preview").waitFor({ state: "hidden" });
      assert.ok(await viewer.locator(".word-scroll").evaluate(el => el.scrollTop > 220));
    }
    assert.equal(await sheets.count(), count);
    assert.equal(await viewer.locator("#total").textContent(), String(count));
    if (count === 100) await checkWindow();
    for (let n = 1; n <= count; n++) await jump(n, count);
    if (count === 100) {
      const middle = sheets.nth(49).locator(content).first();
      await middle.waitFor({ state: "detached" });
      await checkWindow();
      await jump(50, count);
      await sheets.last().locator(content).first().waitFor({ state: "detached" });
      await checkWindow();
      await jump(count, count);
      await middle.waitFor({ state: "detached" });
    }
    await viewer.locator("#search").click();
    const query = viewer.locator("#query");
    await query.fill("本页统计");
    await checkHit(1, "本页统计", "1 / " + count);
    await query.press("Shift+Enter");
    await checkHit(count, "本页统计", count + " / " + count);
    await query.press("Enter");
    await checkHit(1, "本页统计", "1 / " + count);
    await query.fill(marker(count));
    await checkHit(count, marker(count), "1 / 1");
    await query.press("Escape");
    assert.equal(await input.inputValue(), String(count));
    console.log("DOCX", count, "pages, each footer, jumps and cross-run search passed, mounted", await mounted.count());
  }
  // Use the browser's normal text selection and clipboard path on the last page.
  const last = sheets.last().getByText(marker(100), { exact: true });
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
  await viewer.locator("#query").press("Escape");

  // Supersede a blocked background job while still reading the old file.
  await frame.evaluate(() => window.holdLayout = true);
  const stale = fixture(20);
  const next = sender(stale, ++id);
  await send({type:"cancel", id});
  await send({type:"start", id, size:stale.length, progress:true});
  let msg;
  while ((msg = await recv()).type === "ack") await send(next(msg.index));
  assert.equal(msg.data, "layout");
  await frame.waitForFunction(() => window.blocked);
  assert.equal(await sheets.count(), 100);
  assert.equal(await frame.locator(".word-preview").count(), 0);
  await frame.evaluate(() => window.holdLayout = false);
  await transfer(fixture(100, 37), "b".repeat(64));
  await viewer.locator("#review").click();
  const diff = viewer.locator("#text-diff");
  await diff.getByText("已修订", {exact:true}).waitFor();
  await checkWindow();
  await diff.getByText("现第 37 页").click();
  assert.equal(await input.inputValue(), "37");
  const revised = sheets.nth(36).getByText(marker(37)+"已修订", {exact:true});
  await revised.evaluate(el => {
    getSelection().selectAllChildren(el);
    el.dispatchEvent(new MouseEvent("mouseup", {bubbles:true}));
  });
  await viewer.locator(".quote-action").click();
  await viewer.locator("#comment").fill("核对修订");
  await viewer.locator("#save").click();
  const save = await recv();
  assert.equal(save.type, "review-save");
  assert.equal(save.data.notes[0].page, 37);
  assert.equal(save.data.notes[0].quote, marker(37) + "已修订");
  console.log("DOCX cancellation, offscreen diff, jump and quote passed");

  await frame.evaluate(() => { window.OffscreenCanvas = undefined; });
  await transfer(fixture(20));
  await jump(20, 20);
  await checkWindow();
  console.log("DOCX without OffscreenCanvas passed");
} finally {
  await browser.close();
}
