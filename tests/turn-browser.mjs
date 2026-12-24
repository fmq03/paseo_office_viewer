// node tests/agent-draft.mjs --turn-cards. Uses its temporary mock-only daemon.
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";

export async function testTurnCards({ page, cli, agent, serverId, project, evidence }) {
  const { id, cwd, workspaceId } = agent;
  await page.getByTestId(`sidebar-workspace-title-${serverId}:${workspaceId}`).click();
  await page.getByText(/end of synthetic stream/).first().waitFor();
  const card = page.getByTestId("office-turn-card");
  assert.equal(await card.count(), 0, "the initial unchanged turn should have no card");

  // Paseo 0.22.2's mock emits three reasoning updates over 3.5s for this exact
  // prompt. The harness makes the writes while the mock is still streaming.
  cli("send", id, "--no-wait", "Stream separate Thinking paragraphs.");
  await page.getByText("Thinking", { exact: true }).first().waitFor();
  const copy = (src, dst) => copyFileSync(project + "samples/" + src, cwd + "/" + dst);
  const folder = "中文文件夹/";
  mkdirSync(cwd + "/" + folder);
  copy("revised.docx", "report.docx");
  copy("briefing.pptx", folder + "briefing.pptx");
  copy("paper.pdf", folder + "paper.pdf");
  copy("report.docx", folder + "~$lock.docx");
  copy("paper.pdf", ".hidden.pdf");
  writeFileSync(cwd + "/notes.txt", "ignored");
  assert.equal(cli("ls")[0].status, "running");
  assert.equal(await card.count(), 0, "no premature card");
  cli("wait", id, "--timeout", "20");

  // The after hook is asynchronous and can finish after the CLI returns.
  await card.waitFor();
  assert.equal(await card.count(), 1);
  const rows = card.getByTestId("office-turn-row");
  assert.equal(await rows.count(), 3);
  const row = name => rows.filter({ hasText: name });
  for (const name of ["report.docx", "briefing.pptx", "paper.pdf"]) {
    const fresh = name !== "report.docx";
    const file = row(name);
    const path = (fresh ? folder : "") + name;
    assert.equal(await file.getByTestId("office-turn-open").getAttribute("aria-label"), "打开 " + path);
    await file.getByTestId("office-turn-open").hover();
    assert.equal(await file.getAttribute("title"), "./" + path);
    const text = await file.innerText();
    assert.ok(text.includes(fresh ? "新增" : "更新"));
    assert.match(text, /\d+ KB/);
    if (fresh) assert.ok(text.includes(folder));
  }
  const text = await card.innerText();
  for (const privateValue of [serverId, workspaceId, id, cwd, "/tmp/"]) assert.ok(!text.includes(privateValue));
  async function checkIcons(size) {
    const icons = card.getByTestId("office-turn-open").locator(`svg[width="${size}"]`);
    await icons.first().waitFor();
    assert.equal(await icons.count(), 3);
    const fills = await icons.evaluateAll(nodes => nodes.map(icon =>
      icon.querySelector("path[fill],rect[fill]")?.getAttribute("fill")));
    assert.ok(fills.every(Boolean));
    assert.equal(new Set(fills).size, 3, "each format uses a distinct color");
  }
  await page.mouse.move(1, 1);
  await checkIcons(32);
  await card.screenshot({ path: evidence + "/web-turn.png", animations: "disabled" });
  const light = await card.evaluate(el => getComputedStyle(el).backgroundColor);
  await page.emulateMedia({colorScheme:"dark"});
  await page.setViewportSize({width: 390, height: 844});
  await page.waitForFunction(([el,color]) => getComputedStyle(el).backgroundColor !== color,
    [await card.elementHandle(),light]);
  assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth));
  await checkIcons(24);
  await card.screenshot({ path: evidence + "/web-turn-dark.png", animations: "disabled" });
  await page.setViewportSize({width: 1660, height: 1100});
  await page.emulateMedia({colorScheme:"light"});

  const word = row("report.docx");
  await word.getByTestId("office-turn-beside").click();
  const side = page.locator('[data-testid^="workspace-pane-pane_"] iframe:visible').contentFrame();
  await side.locator(".reader:not(.pending) .layout-page").filter({ hasText: "早高峰" }).first().waitFor();
  assert.ok(await card.isVisible(), "the original chat should remain visible beside Word");
  await word.getByTestId("office-turn-open").locator("svg").click();
  const tabs = page.getByTestId("workspace-tabs-scroll");
  assert.equal(await tabs.getByLabel("report.docx", { exact: true }).count(), 1, "reuse the file tab");

  await row("briefing.pptx").getByText("briefing.pptx", { exact: true }).click();
  // Paseo uses the relative path as the tab's accessible name, including folders.
  const tab = tabs.getByLabel(folder + "briefing.pptx", { exact: true });
  await tab.waitFor();
  const pane = page.getByTestId(/^workspace-pane-(main|pane_)/).filter({ has: tab });
  const slides = pane.locator("iframe:visible").contentFrame();
  await slides.locator(".reader:not(.pending) .slide").filter({ hasText: "城市绿道客流观察" }).first().waitFor();
  await row("paper.pdf").getByTestId("office-turn-beside").click();
  await tabs.getByLabel(folder + "paper.pdf", { exact: true }).waitFor();
  await side.locator(".reader:not(.pending) .pdfViewer .page").first().waitFor();
  assert.ok(await card.isVisible());
  // A new turn must get its own card, with only the new batch of outputs.
  cli("send", id, "--no-wait", "Stream separate Thinking paragraphs.");
  await page.getByText("Thinking", { exact:true }).last().waitFor();
  for (let i = 1; i <= 6; i++) copy("paper.pdf", folder + "第 " + i + " 份.pdf");
  assert.equal(cli("ls")[0].status, "running");
  cli("wait", id, "--timeout", "20");
  const batch = card.filter({hasText:"本轮文档变更 · 6"});
  const batchRows = batch.getByTestId("office-turn-row");
  await batch.waitFor();
  assert.equal(await card.count(),2);
  assert.equal(await batchRows.count(),4);
  await batch.getByText("展开其余 2 份").click();
  assert.equal(await batchRows.count(),6);
  assert.doesNotMatch(await batch.innerText(),/report\.docx|briefing\.pptx|paper\.pdf/);
  await batch.getByText("收起",{exact:true}).click();
  assert.equal(await batchRows.count(),4);
  console.log("PASS: streamed turns, filtered cards, side-by-side Word and PDF, tab reuse, PPTX and per-turn expansion.");

  // The mock accepts a settled Markdown reply starting with an image.
  copyFileSync(project + "evidence/web-file-tree.png", cwd + "/tree.png");
  const links = [
    ["report.docx", "./report.docx"],
    ["第 1 份.pdf", "./中文文件夹/第%201%20份.pdf"],
  ];
  cli("send", id, "--no-wait", "emit settled assistant image markdown: ![tree](./tree.png) " +
    links.map(([name, href]) => `[${name}](${href})`).join(" · "));
  cli("wait", id, "--timeout", "20");
  const reply = page.getByTestId("assistant-message").last();
  for (const [name, href] of links) {
    const link = reply.locator(`a[href="${href}"]`);
    await link.hover();
    const hint = page.getByRole("tooltip").getByText(decodeURIComponent(href), {exact:true});
    await hint.waitFor();
    assert.equal(await link.innerText(), name);
    assert.equal(await link.getAttribute("href"), href);
    await page.mouse.move(1,1);
    await hint.waitFor({state:"hidden"});
  }
  await reply.locator(`a[href="${links[1][1]}"]`).click();
  await tabs.getByLabel(folder + "第 1 份.pdf", {exact:true}).waitFor();
  console.log("PASS: native chat links keep their filenames, show explicit relative paths and open files.");
}
