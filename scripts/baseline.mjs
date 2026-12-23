/**
 * Capture the installed Office Viewer 4.2.3 webviews without running VS Code.
 * Only requests to the extension's own web assets are fulfilled, from disk.
 */
import { readFile, mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const ext = resolve(process.env.OFFICE_VIEWER_DIR ??
  join(homedir(), ".vscode-server/extensions/cweijan.vscode-office-4.2.3"));
const out = join(root, "evidence");
const meta = JSON.parse(await readFile(join(ext, "package.json"), "utf8"));
if (meta.version !== "4.2.3") throw Error("This harness expects Office Viewer 4.2.3.");
const browser = await chromium.launch({ executablePath: process.env.CHROME });
await mkdir(out, { recursive: true });
const origin = "https://office.test";

async function capture(name) {
  const pdf = name.endsWith(".pdf");
  const page = await browser.newPage({ viewport: { width: 1024, height: 1280 }, locale: "zh-CN" });
  page.on("pageerror", e => console.warn(name, e.message));
  const entry = pdf ? "/resource/pdf/viewer.html" : "/out/webview/index.html";
  const html = (await readFile(ext + entry, "utf8"))
    .replace("{{baseUrl}}", "/resource/pdf")
    .replace("{{configs}}", JSON.stringify({ route: "word", language: "zh-cn" }))
    .replace('<base href="/">', '<base href="/out/webview/">');
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === entry) return route.fulfill({ contentType: "text/html", body: html });
    const path = resolve(ext, "." + decodeURIComponent(url.pathname));
    if (!["resource", "out/webview"].some(dir => path.startsWith(join(ext, dir) + sep))) {
      return route.abort();
    }
    await route.fulfill({ path }).catch(() => route.abort());
  });
  const bytes = await readFile(join(root, "samples", name));
  await page.addInitScript(payload => {
    window.acquireVsCodeApi = () => ({
      async postMessage(message) {
        if (message.type === "init") {
          await window.PDFViewerApplication?.initializedPromise;
          window.postMessage({ type: "open", content: payload }, "*");
        }
      }
    });
  }, { readOnly: true, fileName: name, buffer: [...bytes] });
  await page.goto(origin + entry);
  const pages = page.locator(pdf ? "#viewer .page" : ".layout-page");
  if (pdf) {
    await page.waitForFunction(() => window.PDFViewerApplication.pagesCount === 3);
    await page.waitForSelector('#viewer .page[data-page-number="1"] .textLayer span');
    await page.evaluate(() => window.PDFViewerApplication.pdfSidebar.close());
    await page.locator("#scaleSelectTrigger").click();
    await page.locator('#scaleSelectMenu [data-value="1"]').click();
    await page.waitForFunction(() => window.PDFViewerApplication.pdfViewer.currentScale === 1);
  } else {
    await page.waitForFunction(() => document.querySelector(".layout-page-footer")?.innerText.includes("共 "));
  }
  await page.evaluate(() => document.fonts.ready);
  const count = await pages.count();
  if (name === "report.docx") {
    assert.equal(count, 3);
    assert.deepEqual(await pages.locator(".layout-page-footer").allInnerTexts(),
      ["第 1 页 / 共 3 页", "第 2 页 / 共 3 页", "第 3 页 / 共 3 页"]);
  }
  for (const number of [1, count]) {
    const sheet = pages.nth(number - 1);
    await sheet.evaluate(el => el.scrollIntoView({ block: "center" }));
    if (pdf) await sheet.locator(".textLayer span").first().waitFor();
    await sheet.evaluate(el => Promise.all([...el.querySelectorAll("img")].map(img => img.decode())));
    // Allow asynchronous pagination and canvas rendering to settle.
    await page.waitForTimeout(350);
    const bounds = await sheet.boundingBox();
    console.log(name, number, "/", count, Math.round(bounds.width), "px",
      pdf ? await sheet.locator(".textLayer span").count() + " spans" :
      await sheet.locator(".layout-page-footer").innerText());
    await page.screenshot({ path: join(out, `baseline-${name.split(".")[0]}-${number}.png`) });
  }
  await page.close();
}

try {
  console.log("Chromium", browser.version());
  for (const name of ["report.docx", "paper.pdf", "complex.docx"]) await capture(name);
} finally {
  await browser.close();
}
