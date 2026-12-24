import { test } from "node:test";
import assert from "node:assert/strict";
import { address, cellAt, cellKey, cellPoint, columnName, intersects, parseRange, rangeName, rect } from "../reader/sheet-model.ts";
import { blankReview, describeAnchor, formatReview } from "../shared/review.ts";

const budget = { rows: 6, cols: 4 };

test("sparse cell lookup keeps unsigned keys, formula offsets and styles", () => {
  const points = [{r:0,c:0}, {r:5,c:3}, {r:249999,c:4095}];
  const cells = {
    keys:new Uint32Array(points.map(cellKey)), styles:new Uint16Array([0,1,8191]),
    text:["标题","5,120.00","末格"], formula:{1:"=SUM(D3:D5)"},
  };
  assert.deepEqual(Array.from(cells.keys,cellPoint),points);
  for (const [i,p] of points.entries())
    assert.deepEqual(cellAt(cells,p), {...p,text:cells.text[i],style:cells.styles[i],formula:cells.formula[i]});
  assert.equal(cellAt(cells,{r:5,c:2}),undefined);
  assert.equal(cellAt({...cells,keys:new Uint32Array()},points[0]),undefined);
});

test("A1 addresses round-trip across column boundaries using zero-based points", () => {
  const sheet = { rows: 1048576, cols: 16384 };
  for (const [c, name] of [[0,"A"], [25,"Z"], [26,"AA"], [51,"AZ"], [52,"BA"],
    [255,"IV"], [701,"ZZ"], [702,"AAA"], [16383,"XFD"]]) {
    assert.equal(columnName(c), name);
    const p = { r: sheet.rows - 1, c };
    assert.equal(address(p), name + "1048576");
    assert.deepEqual(parseRange(address(p), sheet), { s: p, e: p });
  }
  assert.equal(parseRange("XFE1", sheet), undefined);
  assert.equal(parseRange("ß1", sheet), undefined);
  assert.equal(parseRange("A1048577", sheet), undefined);
});

test("selection bounds are independent of drag direction and collapse to one cell", () => {
  const expected = { s: { r: 2, c: 1 }, e: { r: 4, c: 3 } };
  assert.deepEqual(rect({ r: 4, c: 1 }, { r: 2, c: 3 }), expected);
  for (const input of ["B3:D5", " d5:b3 ", "D3:B5", "b5:d3"]) {
    const range = parseRange(input, budget);
    assert.deepEqual(range, expected);
    assert.equal(rangeName(range), "B3:D5");
  }
  assert.equal(rangeName(parseRange("D6:D6", budget)), "D6");
  assert.equal(rangeName(parseRange("A1", budget)), "A1");
});

test("the address bar rejects malformed, cross-sheet and out-of-bounds references", () => {
  for (const input of ["", " ", "0", "A0", "A01", "A-1", "1A", "A 1", "$A$1", "A:B",
    "1:3", ":B2", "A1:", "A1::B2", "A1:B2:C3", "A1,B2", "项目预算!B3", "=A1", "A1\nB2",
    "E1", "A7", "A1:E6", "D7:B2", "AAAA1", "A12345678"]) {
    assert.equal(parseRange(input, budget), undefined, input);
  }
});

test("ranges intersect only if they share at least one cell, including corners", () => {
  const selection = parseRange("B3:D5", budget);
  for (const [input, match] of [["A1:B3", true], ["C4", true], ["D5:D6", true],
    ["A1:D6", true], ["A1:D2", false], ["A3:A5", false], ["B6:D6", false]]) {
    const other = parseRange(input, budget);
    assert.equal(intersects(selection, other), match, input);
    assert.equal(intersects(other, selection), match, input);
  }
});

const version = "a".repeat(64);
const note = { id: 1, version, resolved: false, page: 1, category: "核实", boxes: [],
  comment: "核对数量", quote: "12\t80.00\n8\t250.00" };

test("sheet anchors preserve Unicode names and quote spaces and apostrophes", () => {
  assert.equal(describeAnchor({ ...note, sheet: "项目预算_2", range: "D6" }), "项目预算_2!D6");
  assert.equal(describeAnchor({ ...note, sheet: "O'Brien's 预算", range: "B3:D5" }),
    "'O''Brien''s 预算'!B3:D5");
  assert.equal(describeAnchor({ ...note, sheet: "第二 期", quote: "" }), "'第二 期' · 整张工作表");
});

test("XLS and XLSX handoffs identify sheets and cells, retaining escaped TSV excerpts", () => {
  const state = blankReview();
  const first = { ...note, sheet: "项目预算", range: "B3:D5" };
  state.notes.push({ ...note, page: 2, id: 2, sheet: "执行记录", quote: "", comment: "复核状态" },
    first, { ...first, id: 3, resolved: true, comment: "已解决" },
    { ...first, id: 4, version: "b".repeat(64), comment: "旧版本" });
  for (const path of ["budget.XLS", "目录/budget.xlsx"]) {
    const text = formatReview(path, state, version);
    assert.match(text, /按工作表名和单元格地址定位/);
    assert.deepEqual(text.match(/^\d+\. .*$/gm), [
      "1. [核实] 项目预算!B3:D5", "2. [核实] 执行记录 · 整张工作表",
    ]);
    assert.ok(text.includes("原文 " + JSON.stringify(note.quote)));
    assert.doesNotMatch(text, /已解决|旧版本|区域坐标|第 \d+ 页/);
  }
});

test("notes saved without sheet fields keep page and slide labels", () => {
  const state = blankReview();
  state.notes.push(note, { ...note, id: 2, page: 2, quote: "" });
  for (const ext of ["doc", "docx", "pdf", "PPT", "pptx"]) {
    const label = /^ppt/i.test(ext) ? "张幻灯片" : "页";
    const text = formatReview("report." + ext, state, version);
    assert.ok(text.includes(`第 1 ${label} · 选文`));
    assert.ok(text.includes(`第 2 ${label} · 整页`));
    assert.doesNotMatch(text, /工作表/);
  }
});
