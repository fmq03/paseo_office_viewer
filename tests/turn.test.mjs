import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findSvgIconProblem } from "@getpaseo/plugin";
import { fileIcons } from "../shared/file-icons.ts";
import { cardSchema, documentFormat, documentPath, formats, maxRows } from "../shared/turn.ts";
import { changes, scan } from "../server/documents.ts";
import contribute from "../index.server.ts";

const stamp = (time, overrides = {}) => ({size:100, mtime:time, ctime:time, birth:time, ino:1, ...overrides});
const snapshot = (entries = {}, partial = false) => ({files:new Map(Object.entries(entries)), partial});
const diff = (left, right) => changes(left, right, 10, 20);
async function temporary(t) {
  const root = await mkdtemp(join(tmpdir(), "office-turn-test-"));
  t.after(() => rm(root, {recursive:true,force:true}));
  return root;
}

test("each supported file extension has a distinct valid icon, independent of case", () => {
  for (const format of formats) {
    assert.equal(documentFormat("目录/报告.v2." + format.toUpperCase()), format);
    assert.equal(findSvgIconProblem(fileIcons[format].svg), null);
  }
  assert.equal(new Set(formats.map(format => fileIcons[format].svg)).size, formats.length);
  assert.equal(documentFormat("word.docx.bak"), undefined);
});

test("only workspace-relative supported paths, never traversal, locks, hidden or disguised names", () => {
  for (const p of ["/t.docx","dir//file.pdf","../t.pdf","docs/../x.pdf","~$test.docx","x/~$y.pptx",
    ".hidden/public.pdf","a/.b.pdf","foo.pdf\n","C:/a.docx","folder\\f.pptx","\u202ex.pdf","a.txt","x.docm"])
    assert.equal(documentPath(p), false, p);
  assert.ok(documentPath("新版 2/简报.PptX"));
});

test("non-Git output, duplicate basenames and dependency, symlink, scan and cancellation bounds", async t => {
  const root = await temporary(t);
  const work = join(root,"workspace");
  for (const folder of ["dist", "报告", ".git", "node_modules", "__pycache__"]) {
    await mkdir(join(work,folder),{recursive:true});
    await writeFile(join(work,folder,"report.DOCX"), "synthetic");
  }
  await writeFile(join(work,"~$report.docx"), "lock");
  await writeFile(join(root,"private.pdf"), "unrelated");
  await symlink(join(root,"private.pdf"),join(work,"outside.pdf"));
  await symlink(root, join(work,"loop"));
  const controller = new AbortController();
  const result = await scan(work,controller.signal);
  assert.deepEqual([...result.files.keys()].sort(),["dist/report.DOCX","报告/report.DOCX"]);
  assert.equal(result.partial,false);
  assert.equal((await scan(work,controller.signal,
    {depth:0,entries:100,directory:20,documents:3,ms:2000})).partial,true);
  controller.abort();
  assert.equal((await scan(work,controller.signal)).files.size,0);
});

test("report only surviving changes, atomically replaced files, and writes during the initial scan", () => {
  const old = stamp(1);
  const before = snapshot({"a.pdf":old,"b.docx":old,"gone.pdf":old,"fast.pptx":stamp(11),
    "untouched.docx":old,"early.pdf":stamp(11,{birth:1})});
  const after = snapshot({"a.pdf":stamp(19,{birth:1}),"b.docx":stamp(16,{mtime:1,ino:5}),
    "fast.pptx":stamp(11),"untouched.docx":old,"early.pdf":stamp(11,{birth:1}),"new.pdf":stamp(15),
    "next-round.pdf":stamp(30)});
  const result = diff(before,after);
  assert.equal(result.partial,false);
  assert.deepEqual(result.files.map(f=>[f.path,f.status]),[
    ["a.pdf","changed"],["b.docx","changed"],["new.pdf","new"],["early.pdf","changed"],["fast.pptx","new"],
  ]);
  assert.deepEqual(diff(snapshot({a:old}),snapshot({a:old})).files,[]);
  assert.deepEqual(diff(snapshot({},true),snapshot({a:old})),{files:[],partial:true,omitted:0});
});

test("a bounded card stays under 64 KiB even with long non-ASCII paths", () => {
  for (const n of [1,1300]) {
    const files = Object.fromEntries(Array.from({length:200}, (_,i) => ["报".repeat(n)+i+".pdf",stamp(15)]));
    const data = {workspaceId:"w",outcome:"completed",...diff(snapshot(),snapshot(files))};
    cardSchema.parse(data);
    assert.ok(data.files.length <= maxRows);
    assert.ok(data.files.length > 0);
    assert.ok(Buffer.byteLength(JSON.stringify(data)) < 65536);
    assert.equal(data.files.length + data.omitted,200);
  }
});

test("pair hooks by agent and turn, preserve outcome and drop duplicates and disabled or background turns", async t => {
  const root = await temporary(t);
  let enabled = true, settingsChanged, lookups = 0;
  const rows = [], handlers = {};
  const state = () => ({status:"ready",values:{cards:enabled}});
  const stop = contribute({
    registerSettings: () => ({
      read:async () => state(), subscribe:f => {settingsChanged = f; return () => {};},
    }),
    addHook(name, handler) { handlers[name]=handler; return () => delete handlers[name]; },
  });
  const ctx = {signal:new AbortController().signal,paseo:{
    workspaces:{ref:id=>({refresh: async () => {
      lookups++;
      assert.equal(id,"w");
      return {workspaceDirectory:root,projectRootPath:tmpdir()};
    }})},
    agents:{ref:id=>({timeline:{append:async row => rows.push({id,row})}})},
  }};
  const run = (event,id="a",turnId="turn",overrides={}) => handlers["agent."+event]({
    agent:{id,workspaceId:"w",...overrides},turnId,outcome:{kind:"canceled",reason:"private"},
  },ctx);
  await run("turn.after");
  await run("turn.before","helper","test",{background:true});
  await run("turn.before","other","other",{workspaceId:null});
  assert.equal(lookups,0);
  await run("turn.before");
  await run("turn.before","b");
  await run("turn.after","a","wrong");
  await run("close.after","b");
  await writeFile(join(root,"change.pdf"),"test");
  await run("turn.after");
  await run("turn.after");
  await run("turn.after","b");
  assert.equal(rows.length,1);
  assert.equal(rows[0].id,"a");
  const data=cardSchema.parse(rows[0].row.data);
  assert.equal(data.outcome,"canceled");
  assert.equal(data.files[0].path,"change.pdf");
  assert.ok(!JSON.stringify(rows).includes(root));
  assert.ok(!JSON.stringify(rows).includes("private"));
  await run("turn.before","c",null);
  enabled = false;
  settingsChanged(state());
  await run("turn.after","c",null);
  const current = lookups;
  await run("turn.before","d");
  await run("turn.after","d");
  assert.equal(lookups,current);
  assert.equal(rows.length,1);
  stop();
  assert.deepEqual(handlers,{});
});
