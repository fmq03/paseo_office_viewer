// Local installs need npm run build. Git installs build inside the temporary host.
// Requires Linux/WSL, Paseo 0.22.2 and Chromium (or CHROME).
// No existing profile, daemon, workspace, or agent is accepted as input.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { testTurnCards } from "./turn-browser.mjs";
import { testOfficeFormats } from "./office-formats.mjs";

const project = fileURLToPath(new URL("../", import.meta.url));
const sourceIndex = process.argv.indexOf("--from-source");
const managed = sourceIndex !== -1;
execFileSync("npm", ["run", "typecheck"], { cwd: project, stdio: "inherit" });
const socket = createServer().listen(0, "127.0.0.1");
await once(socket, "listening");
const { port } = socket.address();
await new Promise(resolve => socket.close(resolve));
assert.ok(port > 10000);
const listen = "127.0.0.1:" + port;
const origin = "http://" + listen;
const tmp = mkdtempSync("/tmp/office-agent-draft-");
const home = tmp + "/home", profile = tmp + "/profile", cwd = tmp + "/samples";
const env = {
  PATH: process.env.PATH, HOME: profile, XDG_CONFIG_HOME: profile, PASEO_HOME: home,
  PASEO_NODE_ENV: "development", PASEO_RELAY_ENABLED: "false",
  PASEO_LISTEN: listen, PASEO_WEB_UI_ENABLED: "true",
};
let daemon, browser;
try {
  for (const dir of [home, profile, cwd]) mkdirSync(dir);
  copyFileSync(project + "samples/report.docx", cwd + "/report.docx");
  if (!process.argv.includes("--turn-cards")) {
    copyFileSync(project + "samples/paper.pdf", cwd + "/paper.PDF");
    copyFileSync(project + "samples/briefing.pptx", cwd + "/briefing.pptx");
    mkdirSync(cwd + "/folder.docx");
    writeFileSync(cwd + "/notes.txt", "plain text");
  }
  const providers = Object.fromEntries(["claude", "codex", "copilot", "opencode", "omp", "pi"]
    .map(key => [key, { enabled: false }]));
  providers.mock = { enabled: true };
  writeFileSync(home + "/config.json", JSON.stringify({
    pluginsEnabled: true, agents: { providers },
    daemon: { usage: { enabled: false }, tools: { enabled: false } },
  }));
  daemon = spawn("paseo", ["--home", home, "daemon", "run"], { env, cwd: tmp, stdio: "ignore" });
  const record = home + "/paseo.pid";
  let state;
  for (let i = 0; i < 120 && daemon.exitCode === null; i++) {
    if (existsSync(record)) state = JSON.parse(readFileSync(record));
    if (state?.listen && state.serverId) break;
    await delay(100);
  }
  assert.equal(state?.listen, listen);
  // The CLI supervises a daemon child in Paseo 0.22.2.
  if (state.pid !== daemon.pid) {
    const status = readFileSync("/proc/" + state.pid + "/status", "utf8");
    assert.equal(Number(status.match(/^PPid:\s+(\d+)$/m)?.[1]), daemon.pid);
  }
  assert.ok(state.serverId);
  function cli(...args) {
    assert.equal(daemon.exitCode, null);
    return JSON.parse(execFileSync("paseo", ["--home", home, ...args, "--json"],
      { cwd: tmp, env, timeout: 30000 }));
  }
  if (!managed) assert.equal(cli("plugin", "install", project).status, "running");
  const turn = cli("run", "--cwd", cwd, "--provider", "mock", "--model", "e2e-fast-stream",
    "--title", "Mock review", "--wait-timeout", "12s", "test");
  assert.equal(turn.provider, "mock");
  const agents = cli("ls");
  assert.equal(agents.length, 1);
  const [agent] = agents;
  assert.equal(agent.id, turn.agentId);
  assert.equal(agent.provider, "mock/e2e-fast-stream");
  assert.equal(agent.cwd, cwd);
  assert.ok(agent.lastUserMessageAt);

  browser = await chromium.launch({ executablePath: process.env.CHROME, env });
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 1660, height: 1100 } });
  page.setDefaultTimeout(10000);
  await page.route(/^https?:/, r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
  await page.goto(origin);
  if (managed) {
    // Exercise the same installation sheet as a new user. A file:// Git clone
    // uses committed files only, without the developer's node_modules or build.
    const source = process.argv[sourceIndex + 1] ?? pathToFileURL(project).href;
    const git = (...args) => execFileSync("git", args, {cwd: project, env, encoding:"utf8", timeout:30000}).trim();
    const revision = git("rev-parse", "HEAD");
    if (process.argv[sourceIndex + 1]) {
      assert.match(source, /^github:[\w.-]+\/[\w.-]+$/);
      const remote = "https://github.com/" + source.slice(7) + ".git";
      assert.equal(git("ls-remote", remote, "HEAD").split("\t")[0], revision, "publish the tested commit first");
    }
    await page.getByTestId(`sidebar-workspace-title-${state.serverId}:${agent.workspaceId}`).waitFor();
    await page.goto(origin + "/settings/hosts/" + encodeURIComponent(state.serverId) + "/plugins");
    await page.getByTestId("plugin-gallery-menu").click();
    await page.getByText("Install from source", {exact: true}).click();
    await page.getByTestId("plugin-source-input").fill(source);
    await page.getByTestId("plugin-install-confirm").click();
    const sheet = page.getByTestId("plugin-install-sheet");
    try {
      await sheet.waitFor({state: "hidden", timeout: 300000});
    } catch (error) {
      console.error((await sheet.innerText()).slice(-1200));
      throw error;
    }
    const plugins = cli("plugin", "ls");
    assert.equal(plugins.length, 1);
    const [installed] = plugins;
    assert.equal(installed.id, "paseo-office-viewer");
    assert.equal(installed.status, "running");
    assert.equal(installed.installation.identity.kind, "git");
    assert.equal(installed.installation.currentRevision, revision);
    assert.ok(existsSync(installed.path + "/client/generated/readers.ts"));
    assert.ok(!existsSync(installed.path + "/node_modules/playwright-core"));
    console.log("PASS: installed Office Viewer from source in Paseo Web at", revision);
  }
  const modal = page.getByTestId("plugin-execution-approval");
  const plugin = await modal.getByTestId("plugin-execution-approval-plugin").innerText();
  assert.ok(["paseo-office-viewer", "Office Viewer (paseo-office-viewer)"].includes(plugin));
  const host = await modal.getByTestId("plugin-execution-approval-host").innerText();
  assert.ok(host === state.serverId || host.endsWith("(" + state.serverId + ")"));
  await modal.getByTestId("plugin-execution-approval-allow").click();
  await modal.waitFor({ state: "hidden" });
  if (managed) await page.goto(origin);
  if (process.argv.includes("--office-formats")) {
    await testOfficeFormats({ page, cli, agent, serverId: state.serverId, project,
      evidence: managed ? tmp : project + "evidence" });
  } else if (process.argv.includes("--turn-cards")) {
    await testTurnCards({ page, cli, agent, serverId: state.serverId, project,
      evidence: managed ? tmp : project + "evidence" });
  } else {
    await testDraft({ page, cli, agent, serverId: state.serverId });
  }
} finally {
  await browser?.close();
  if (daemon?.pid && daemon.exitCode === null) {
    daemon.kill();
    await once(daemon, "exit");
  }
  rmSync(tmp, { recursive: true, force: true });
}

async function testDraft({ page, cli, agent, serverId }) {
  await page.goto(origin + "/h/" + serverId + "/workspace/" + agent.workspaceId);
  const input = page.locator('textarea[placeholder^="Message the agent"]:visible').first();
  const draft = "保留这段原草稿 📄";
  await input.fill(draft);
  assert.equal(await input.inputValue(), draft);
  if (!await page.getByLabel("Browse workspace files").isVisible()) await page.getByLabel("Open Explorer sidebar").click();
  await page.getByLabel("Browse workspace files").click();
  const tree = page.getByTestId("file-explorer-tree-scroll");
  const row = name => tree.getByTestId(/^file-explorer-row-\d+$/).filter({hasText:name});
  const mark = name => row(name).locator('svg[style*="background-image"]');
  for (const name of ["report.docx", "briefing.pptx", "paper.PDF"]) await mark(name).waitFor();
  assert.equal(await mark("folder.docx").count(),0);
  assert.equal(await mark("notes.txt").count(),0);
  const clip = await tree.boundingBox();
  await page.screenshot({path: project + "evidence/web-file-tree.png", clip:{...clip, height:150}});
  const label = tree.getByText("report.docx", {exact:true});
  const light = await label.evaluate(el => getComputedStyle(el).color);
  await page.emulateMedia({colorScheme:"dark"});
  await page.waitForFunction(([el,color]) => getComputedStyle(el).color !== color,
    [await label.elementHandle(), light]);
  renameSync(cwd + "/paper.PDF", cwd + "/paper.txt");
  await page.getByLabel("Refresh files", {exact:true}).click();
  await row("paper.txt").waitFor();
  assert.equal(await mark("paper.txt").count(),0);
  renameSync(cwd + "/paper.txt", cwd + "/paper.pdf");
  await page.getByLabel("Refresh files", {exact:true}).click();
  await mark("paper.pdf").waitFor();
  await page.screenshot({path: project + "evidence/web-file-tree-dark.png", clip:{...clip, height:150}});
  await page.emulateMedia({colorScheme:"light"});
  await mark("report.docx").click();
  const frame = page.locator("iframe:visible").last().contentFrame();
  const comment = "请核对第 1 页的图表";
  await frame.locator("#review").click();
  await frame.locator("#new-page").click();
  await frame.locator("#comment").fill(comment);
  await frame.locator("#save").click();
  await frame.locator("#handoff").click();
  const preview = await page.getByTestId("review-preview").textContent();
  assert.ok(preview.includes(comment));
  await page.getByTestId("review-append-" + agent.id).click();
  await page.waitForFunction(el => document.activeElement === el, await input.elementHandle());
  assert.equal(await input.inputValue(), draft + "\n\n" + preview);
  const after = cli("ls");
  assert.equal(after.length, 1);
  assert.equal(after[0].id, agent.id);
  assert.equal(after[0].status, "idle");
  assert.equal(after[0].lastUserMessageAt, agent.lastUserMessageAt);
  console.log("PASS: appended the exact preview to the existing draft and focused it without sending.");
  await mark("report.docx").waitFor();
  cli("plugin", "disable", "paseo-office-viewer");
  await mark("report.docx").waitFor({state:"detached"});
  assert.equal(await row("report.docx").locator("svg path").evaluate(el => el.style.opacity), "");
  console.log("PASS: Web explorer icons, unchanged directory and text file, rename and plugin cleanup.");
}
