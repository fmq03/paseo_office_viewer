// Run through bash scripts/web.sh. Only synthetic samples in a temporary daemon are touched.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile, copyFile, rename, unlink, mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";

const tmp = process.argv[2];
assert.match(tmp, /^\/tmp\/paseo-office-web-[\w-]{6}$/);
const { listen, serverId } = JSON.parse(await readFile(tmp + "/home/paseo.pid"));
assert.match(listen, /^127\.0\.0\.1:\d+$/);
const origin = "http://" + listen;
const source = name => tmp + "/samples/" + name;
const digest = async name => createHash("sha256").update(await readFile(source(name))).digest("hex");
const desktop = process.env.PASEO_DESKTOP_WS;
if (desktop) assert.match(desktop, /^(?:http|ws):\/\/(?:localhost|127\.0\.0\.1):\d+(?:\/|$)/);
const out = desktop ? "evidence/desktop-" : "evidence/web-";
await mkdir("evidence", { recursive: true });
const browser = desktop ? await chromium.connectOverCDP(desktop) : await chromium.launch({
  executablePath: process.env.CHROME, args: ["--enable-precise-memory-info"],
});
const page = desktop ? browser.contexts()[0].pages()[0] : await browser.newPage({ locale: "en-US" });
await page.setViewportSize({ width: 1344, height: 1368 });
const panel = page.getByTestId("workspace-pane-main");
const fileRow = name => page.getByTestId("file-explorer-tree-scroll").getByText(name, { exact: true });
const iframe = panel.locator("iframe:visible").last();
const frame = iframe.contentFrame();
const viewer = frame.locator("section.reader:not(.pending)");
const report = { browser: browser.version(), workers: 0, blockedRequestsFromFrame: 0, files: {}, checks: [] };
page.setDefaultTimeout(10000);
page.on("worker", () => report.workers++);
page.on("pageerror", e => console.error("pageerror", e.message.slice(0, 160)));
page.on("console", m => {
  if (m.type() === "error" || m.type() === "warning") console.warn(m.text().slice(0, 200));
});
if (!desktop) await page.route(/^https?:/, route => {
  const r = route.request();
  if (r.frame().parentFrame()) {
    report.blockedRequestsFromFrame++;
    return route.abort();
  }
  return new URL(r.url()).origin === origin ? route.continue() : route.abort();
});
// Measure counters only. No document payloads or paths are kept.
function counters() {
  if (window === top) {
    window.__peakHeap = 0;
    setInterval(() => window.__peakHeap = Math.max(window.__peakHeap, performance.memory.usedJSHeapSize), 100);
  } else {
    window.__chunks = 0;
    addEventListener("message", ({ data }) => { if (data?.type === "chunk") window.__chunks++; });
  }
}
await page.addInitScript(counters);
if (desktop) await page.evaluate(counters);
await page.addLocatorHandler(page.getByText(/^Open \.(docx|pdf|pptx) files with$/), async () => {
  await page.getByText(/Office Viewer .*paseo-office-viewer/).click();
  await page.getByText("Use", { exact: true }).click();
});

async function check(name, run) {
  console.log("Testing", name);
  try {
    const details = await run();
    report.checks.push({ name, ok: true, details });
    console.log("PASS", name, details ?? "");
  } catch (error) {
    const reason = error.message.split("\n").slice(0, 2).join(" ").slice(0, 180);
    console.error("FAIL", name, reason, (await panel.innerText()).slice(0, 180));
    report.checks.push({ name, ok: false, reason });
    await page.screenshot({ path: tmp + (desktop ? "/desktop-" : "/web-") + "failure-" + report.checks.length + ".png" });
    process.exitCode = 1;
  }
}
async function until(test, description, timeout = 6000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await test()) return;
    await page.waitForTimeout(90);
  }
  throw Error("Timeout waiting for " + description);
}
async function snapshot(name) {
  await page.waitForTimeout(450);
  await page.mouse.move(1, 1);
  await panel.screenshot({ path: out + name + ".png" });
}
const current = () => viewer.locator("#page").inputValue();
const total = () => viewer.locator("#total").innerText();
const zoom = () => viewer.locator("#zoom").innerText();
const text = () => viewer.locator("main").textContent();
const click = id => viewer.locator("#" + id).click();
async function open(name, pages) {
  const hash = await digest(name);
  const start = performance.now();
  await fileRow(name).click();
  if (!pages) {
    await panel.getByText("重试", { exact: true }).first().waitFor();
    return;
  }
  await viewer.waitFor();
  if (pages > 0) assert.equal(await total(), String(pages));
  const stats = {
    readyMs: Math.round(performance.now() - start),
    pages: await total(), zoom: await zoom(),
    chunks: await viewer.evaluate(() => window.__chunks),
    unchanged: hash === await digest(name),
  };
  report.files[name] ??= stats;
  console.log(name, stats);
  assert.ok(stats.unchanged);
  return stats;
}
async function jump(n) {
  const control = viewer.locator("#page");
  await control.fill(String(n));
  await control.press("Enter");
  await until(async () => (await current()) === String(n), "page " + n);
  await page.waitForTimeout(350);
}
async function resetZoom() {
  await click("zoom");
  await until(async () => (await zoom()) === "100%", "100%");
  await page.waitForTimeout(400);
}
async function magnify() {
  await click("plus");
  await until(async () => (await zoom()) === "120%", "120%");
}
async function search(term) {
  await viewer.locator("header").click({ position: { x: 2, y: 2 } });
  await page.keyboard.press("Control+f");
  const query = viewer.locator("#query");
  const count = viewer.locator("#count");
  await query.fill(term);
  await until(async () => /^1\s*\/\s*[2-9]/.test(await count.innerText()), "multiple matches for " + term);
  const matches = await count.innerText();
  await query.press("Enter");
  await until(async () => (await count.innerText()).startsWith("2"), "next match");
  await query.press("Shift+Enter");
  await until(async () => (await count.innerText()).startsWith("1"), "previous match");
  await query.press("Escape");
  await query.waitFor({ state: "hidden" });
  return matches;
}

async function selectTitle(title) {
  await jump(1);
  const bounds = await iframe.boundingBox();
  const rect = await viewer.locator("main").evaluate((main, title) => {
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const i = node.data.indexOf(title);
      if (i < 0) continue;
      const range = document.createRange();
      range.setStart(node, i);
      range.setEnd(node, i + title.length);
      const rect = range.getBoundingClientRect();
      if (rect.width > 10 && rect.y > 0 && rect.y < innerHeight) return rect.toJSON();
    }
  }, title);
  assert.ok(rect, "title not found on text layer");
  const y = bounds.y + rect.y + rect.height / 2;
  await page.mouse.move(bounds.x + rect.x + 1, y);
  await page.mouse.down();
  await page.mouse.move(bounds.x + rect.x + rect.width - 1, y, { steps: 30 });
  await page.mouse.up();
  const selected = await viewer.evaluate(() => getSelection().toString().trim());
  assert.equal(selected, title);
  return selected;
}

async function copyTitle(title) {
  const selected = await selectTitle(title);
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+f");
  const query = viewer.locator("#query");
  await query.press("Control+v");
  assert.equal(await query.inputValue(), selected);
  await query.press("Escape");
  return "Mouse selection and keyboard copy/paste into the viewer search box";
}

async function ordinary(name, title, label) {
  const docx = name.endsWith(".docx");
  const state = await open(name, 3);
  await check(label + " default width", async () => {
    await page.setViewportSize({ width: 1760, height: 1000 });
    try {
      const sheet = viewer.locator(docx ? ".layout-page" : ".pdfViewer .page").first();
      await until(async () => {
        const pane = await iframe.boundingBox(), box = await sheet.boundingBox();
        return pane.width > 1300 && box && Math.abs(box.width / pane.width - .5) < .02 &&
          Math.abs(box.x + box.width / 2 - pane.x - pane.width / 2) < 12;
      }, "centered page at half pane width");
      await snapshot(label + "-auto");
    } finally {
      await page.setViewportSize({ width: 1344, height: 1368 });
      await until(async () => await zoom() === state.zoom, "restore initial pane");
    }
  });
  await resetZoom();
  await snapshot(label + "-1");
  await check(label + " selection", () => copyTitle(title));
  await check(label + " Chinese search", () => search("检查"));
  await check(label + " English search", () => search(docx ? "FIELD" : "greenways"));
  await check(label + " zoom", async () => {
    await magnify();
    await resetZoom();
  });
  if (docx) {
    await check("Word page breaks, footers, image and table", async () => {
      const sheets = viewer.locator(".layout-page");
      const expected = [title, "观察方法与核对步骤", "复核结果与后续安排"];
      const footers = await sheets.locator(".layout-page-footer").allInnerTexts();
      assert.deepEqual(footers, [1, 2, 3].map(n => "第 " + n + " 页 / 共 3 页"));
      for (let i = 0; i < 3; i++) assert.ok((await sheets.nth(i).innerText()).includes(expected[i]));
      const first = sheets.first();
      assert.ok(await first.locator("img").evaluateAll(imgs => imgs.some(i => i.naturalWidth === 1200)));
      for (const cell of ["东湖", "86", "南园", "124", "待复核", "西城", "68"]) {
        assert.ok((await first.innerText()).includes(cell));
      }
      assert.equal(await viewer.locator('[contenteditable="true"]:visible').count(), 0);
      return footers;
    });
  }
  await jump(3);
  await snapshot(label + "-3");
  await check(label + " narrow", async () => {
    await click("fit");
    const wideFit = parseInt(await zoom());
    assert.ok(wideFit > parseInt(state.zoom));
    await page.setViewportSize({ width: 946, height: 900 });
    try {
      await until(async () => parseInt(await zoom()) < wideFit, "narrow fit");
      const width = (await iframe.boundingBox()).width;
      await snapshot(label + "-narrow");
      return { width, zoom: await zoom(), page: await current() };
    } finally {
      await page.setViewportSize({ width: 1344, height: 1368 });
    }
  });
}
async function review() {
  const hash = await digest("briefing.pptx");
  await open("briefing.pptx",3);
  await selectTitle("城市绿道客流观察");
  await viewer.locator(".quote-action").click();
  assert.equal(await viewer.locator("#quote").innerText(), "城市绿道客流观察");
  await viewer.locator("#category").selectOption("修改");
  await viewer.locator("#comment").fill("标题中补充观察时间。");
  await click("save");
  const notes = viewer.locator(".review-note");
  await notes.first().waitFor({timeout:3000}).catch(async () => {
    throw Error("保存失败 " + await viewer.locator("#review-feedback").textContent());
  });
  await viewer.locator(".text-mark").first().waitFor();
  await jump(2);
  await click("region");
  const chart = await viewer.locator(".slide").nth(1).locator("img").first().boundingBox();
  await page.mouse.move(chart.x + 3, chart.y + 3);
  await page.mouse.down();
  await page.mouse.move(chart.x + chart.width - 4, chart.y + chart.height - 3, {steps:6});
  await page.mouse.up();
  await viewer.locator("#category").selectOption("核实");
  await viewer.locator("#comment").fill("核对南园的客流量和第 3 页表格是否一致。");
  await click("save");
  await notes.nth(1).waitFor();
  await viewer.locator(".box-mark").waitFor();
  await snapshot("review");
  await click("handoff");
  const preview = page.getByTestId("review-preview");
  await preview.waitFor();
  const text = await preview.innerText();
  assert.ok(text.includes(hash) && text.includes("城市绿道客流观察") && text.includes("区域") && text.includes("核对南园"));
  assert.equal(await page.locator('[data-testid^="review-append-"]').count(),0);
  await page.keyboard.press("Escape");
  await preview.waitFor({state:"hidden"});
  await fileRow("report.docx").click();
  await viewer.locator(".layout-page").first().waitFor();
  await click("review");
  assert.equal(await notes.count(),0);
  await click("hide-review");
  await selectTitle("城市绿道客流观察报告");
  await viewer.locator(".quote-action").click();
  await viewer.locator("#comment").fill("核实标题");
  await click("save");
  await notes.first().waitFor();
  await viewer.locator(".text-mark").first().waitFor();
  const noteAction = name => notes.getByRole("button",{name,exact:true}).click();
  await noteAction("编辑");
  await viewer.locator("#comment").fill("标题应包含调查日期");
  assert.ok(await viewer.locator("#handoff").isDisabled());
  await click("save");
  await notes.getByText("标题应包含调查日期").waitFor();
  await noteAction("解决");
  await notes.getByText("重新打开").waitFor();
  assert.ok(await viewer.locator("#handoff").isDisabled());
  await noteAction("重新打开");
  await notes.getByText("解决",{exact:true}).waitFor();
  await noteAction("删除");
  await noteAction("确认删除");
  await notes.first().waitFor({state:"detached"});
  await fileRow("briefing.pptx").click();
  await viewer.locator(".slide").first().waitFor();
  await click("review");
  await notes.nth(1).waitFor();
  assert.equal(hash, await digest("briefing.pptx"));
  return "选文、区域、编辑、解决、重开、删除、交接预览、重开恢复、跨文件隔离、源文件哈希未变";
}
async function compareWord() {
  const file = source("versions.docx");
  const revised = await readFile(source("revised.docx"));
  await open("versions.docx",3);
  await writeFile(file,revised);
  const diff = viewer.locator("#text-diff");
  await viewer.locator("#review").filter({hasText:"已更新"}).waitFor();
  await click("review");
  await diff.getByText("早高峰",{exact:true}).waitFor();
  assert.ok((await diff.locator(".after").allTextContents()).some(t=>t.includes("129")));
  assert.ok((await diff.locator(".before").allTextContents()).some(t=>t.includes("124")));
  assert.equal(await diff.locator(".after").count(),3);
  await snapshot("changes");
  const upload = diff.locator("input");
  await upload.setInputFiles(source("corrupt.docx"));
  await diff.getByText(/旧版 DOCX 无法打开/).waitFor();
  await upload.setInputFiles(source("report.docx"));
  await diff.getByText(/report.docx.*3 处文字变化/).waitFor();
  await diff.locator(".after button").last().click();
  await until(async () => await current() !== "1","jump to new paragraph");
  assert.deepEqual(await readFile(file),Buffer.from(revised));
  return "热重载、本机旧版对比、损坏旧版、正文与表格、定位新版页，源文件无写入";
}

async function reload() {
  const file = source("reload.pdf");
  await copyFile(source("paper.pdf"), file);
  await open("reload.pdf", 3);
  await resetZoom();
  await jump(2);
  await click("review");
  await click("new-page");
  await viewer.locator("#comment").fill("复核本页");
  await click("save");
  await viewer.locator(".review-note").waitFor();
  await click("hide-review");
  await writeFile(file, "");
  await panel.getByText(/文件为空/).waitFor();
  assert.equal(await total(), "3");
  const replace = async name => {
    await copyFile(source(name), file + ".tmp");
    await rename(file + ".tmp", file);
  };
  const start = performance.now();
  for (const name of ["long.pdf", "corrupt.pdf", "paper.pdf", "long.pdf"]) await replace(name);
  await until(async () => await total() === "120", "last write");
  const ms = Math.round(performance.now() - start);
  assert.equal(await zoom(), "100%");
  assert.equal(await current(), "2");
  await click("review");
  assert.equal(await viewer.locator("#state").innerText(), "待复核");
  assert.ok(await viewer.locator("#handoff").isDisabled());
  await click("hide-review");
  await unlink(file);
  await panel.getByText(/文件已删除/).waitFor();
  await replace("paper.pdf");
  await until(async () => await total() === "3", "recreated file");
  await click("review");
  await viewer.getByRole("button",{name:"解决",exact:true}).click();
  await until(async () => await viewer.locator("#approve").isEnabled(), "review allowed");
  await click("approve");
  await until(async () => await viewer.locator("#state").innerText()==="已审阅", "version reviewed");
  await click("hide-review");
  return { rapidReplaceMs: ms, page: await current(), zoom: await zoom() };
}

try {
  if (!desktop) await page.goto(origin);
  const approval = page.getByTestId("plugin-execution-approval");
  if (desktop) await approval.waitFor({timeout: 6000}).catch(() => {});
  else await approval.waitFor();
  if (await approval.isVisible()) {
    assert.match(await approval.innerText(), /Allow plugin in this app\?/);
    assert.equal(await approval.getByTestId("plugin-execution-approval-plugin").innerText(),
      "Office Viewer (paseo-office-viewer)");
    assert.ok((await approval.getByTestId("plugin-execution-approval-host").innerText()).endsWith("(" + serverId + ")"));
    await approval.getByTestId("plugin-execution-approval-allow").click();
    await approval.waitFor({ state: "hidden" });
  }
  if (!desktop || !await fileRow("report.docx").isVisible()) {
    if (!await panel.isVisible()) await page.getByText("Viewer samples", { exact: true }).first().click();
    if (!desktop) await page.waitForURL("**/h/" + serverId + "/workspace/**");
    if (!await page.getByLabel("Browse workspace files").isVisible()) {
      await page.getByLabel("Open Explorer sidebar").click();
    }
    await page.getByLabel("Browse workspace files").click();
    if (await page.getByLabel("Close menu", { exact: true }).isVisible()) {
      await page.getByLabel("Close menu", { exact: true }).click();
    }
  }
  await fileRow("report.docx").waitFor();
  await page.waitForTimeout(500);
  await check("Word", () => ordinary("report.docx", "城市绿道客流观察报告", "report"));
  await check("PDF", () => ordinary("paper.pdf", "绿道步行客流观察", "paper"));
  if (!desktop) await check("dark mode", async () => {
    const headerColor = () => viewer.locator("header").evaluate(el => getComputedStyle(el).backgroundColor);
    const light = await headerColor();
    await page.emulateMedia({ colorScheme: "dark" });
    try {
      await until(async () => light !== await headerColor(), "dark toolbar");
      await snapshot("dark");
      return await headerColor();
    } finally {
      await page.emulateMedia({ colorScheme: "light" });
    }
  });
  await check("tab reuse", async () => {
    for (const name of ["report.docx", "paper.pdf", "report.docx"]) {
      await fileRow(name).click();
    }
    await viewer.locator(".layout-page").first().waitFor();
    assert.ok((await text()).includes("城市绿道客流观察报告"));
    assert.equal(await viewer.locator(".pdfViewer").count(), 0);
  });
  await check("PPTX", async () => {
    await page.setViewportSize({ width: 1344, height: 740 });
    try {
      const state = await open("briefing.pptx", 3);
      const slide = n => viewer.locator(`.slide[data-page-number="${n}"]`);
      const title = "城市绿道客流观察";
      await slide(1).getByText(title, { exact: true }).first().waitFor();
      await snapshot("briefing-1");
      await check("briefing selection", () => copyTitle(title));
      await check("briefing search", async () => {
        const counts = [await search("检查"), await search("FIELD")];
        for (const count of counts) assert.match(count, /^1\s*\/\s*3$/);
        return counts;
      });
      await check("briefing zoom and fit", async () => {
        await resetZoom();
        await magnify();
        await click("fit");
        await until(async () => parseInt(await zoom()) > parseInt(state.zoom), "slide fit");
        return zoom();
      });
      await jump(2);
      await slide(2).getByText("四处入口的客流量", { exact: true }).first().waitFor();
      await snapshot("briefing-2");
      await check("briefing embedded chart", async () => {
        const image = slide(2).locator("img, svg image").first();
        await image.waitFor();
        const box = await image.boundingBox();
        assert.ok(box.width > 300 && Math.abs(box.width / box.height - 1200 / 370) < 0.05);
        if (await image.evaluate(el => el instanceof HTMLImageElement))
          assert.equal(await image.evaluate(el => el.naturalWidth), 1200);
      });
      await jump(3);
      await slide(3).getByText("现场检查记录", { exact: true }).first().waitFor();
      await snapshot("briefing-3");
      const rows = slide(3).locator("table tr");
      assert.equal(await rows.count(), 5);
      const cells = (await rows.nth(2).locator("td").allTextContents()).map(s => s.trim());
      assert.deepEqual(cells, ["南园", "124", "13", "待复核"]);
      return { tableRow: cells };
    } finally {
      await page.setViewportSize({ width: 1344, height: 1368 });
    }
  });
  await check("corrupt.pptx", async () => {
    await open("corrupt.pptx", 0);
    return panel.getByText(/损坏|无效|不完整|缺少正文/).first().innerText();
  });
  await check("review and handoff",review);
  await check("Word text changes",compareWord);
  await check("complex", async () => {
    await open("complex.docx", -1);
    await resetZoom();
    await snapshot("complex-1");
    await jump(Number(await total()));
    await snapshot("complex-last");
    const body = (await text()).replace(/\s+/g, "");
    return {
      formula: body.includes("N=86+124+92+68=370"),
      footnote: body.includes("数值仅供版式检查"),
      lastSection: body.includes("分节后的最后一页"),
    };
  });
  await check("large scan", async () => {
    const { chunks } = await open("scan.pdf", 3);
    await viewer.locator(".notice").getByText(/扫描件/).waitFor();
    await jump(2);
    await snapshot("scan");
    assert.ok(chunks > 8, "expected more than eight 512 KiB chunks");
  });
  await check("long PDF", async () => {
    await open("long.pdf", 120);
    await jump(120);
    await viewer.getByText(/Page 120 of 120/).waitFor();
    const canvases = await viewer.locator("canvas").count();
    assert.ok(canvases < 120);
    return { canvases };
  });
  for (const name of ["corrupt.docx", "corrupt.pdf", "encrypted.pdf"]) {
    await check(name, async () => {
      await open(name, 0);
      const reason = await panel.getByText(/损坏|加密|无效|不完整|缺少正文/).first().innerText();
      if (name === "encrypted.pdf") assert.match(reason, /加密/);
      return reason;
    });
  }
  await check("empty, rapid replacement, delete and recreate", reload);
  if (!desktop) await check("split PDF and Word", async () => {
    await page.setViewportSize({ width: 1680, height: 1120 });
    await fileRow("report.docx").click({ button: "right" });
    await page.getByText("Open to the side", { exact: true }).click();
    const right = page.locator('[data-testid^="workspace-pane-pane_"] iframe:visible').contentFrame();
    await right.locator(".reader:not(.pending) .layout-page").first().waitFor();
    await right.locator("#next").click();
    await jump(1);
    assert.equal(await right.locator("#page").inputValue(), "2");
    assert.equal(await viewer.locator("header strong").innerText(), "PDF");
    await page.getByLabel("Close Explorer sidebar").click();
    await page.waitForTimeout(500);
    await page.mouse.move(1, 1);
    await page.screenshot({ path: out + "split.png" });
  });
  if (!desktop) await check("close PDF tab", async () => {
    const workers = page.workers().length;
    const tab = panel.getByTestId("workspace-tabs-scroll").getByLabel("reload.pdf", { exact: true });
    await tab.hover();
    await tab.click({ button: "right" });
    await page.getByText("Close", { exact: true }).last().click();
    await until(() => page.workers().length < workers, "Worker termination");
    return { before: workers, after: page.workers().length };
  });
  if (desktop) delete report.blockedRequestsFromFrame;
  else await check("offline", async () => assert.equal(report.blockedRequestsFromFrame, 0));
  report.peakHostJsHeapMiB = await page.evaluate(() => Math.round(window.__peakHeap / (1024 ** 2)));
} finally {
  await browser.close();
  await writeFile(out + "results.json", JSON.stringify(report, null, 2) + "\n");
}
