import { test } from "node:test";
import assert from "node:assert/strict";
import { compareText } from "../shared/changes.ts";

const paragraphs = (...texts) => texts.map((text, i) => ({ page: i + 1, text }));

test("page shifts do not count as text changes", () => {
  const original = paragraphs("概述", "数据", "数据");
  const moved = original.map(p => ({ ...p, page: 8 }));
  assert.deepEqual(compareText(original, moved), { changes: [], limited: false });
  assert.deepEqual(compareText([], []), { changes: [], limited: false });
});

test("insertions, deletions and Chinese substitutions retain their original page references", () => {
  const a = paragraphs("标题", "说明", "共计370人次。", "结论", "附录");
  const b = paragraphs("摘要", "标题", "说明", "共计380人次。", "结论");
  const { changes, limited } = compareText(a, b);
  assert.equal(limited, false);
  assert.equal(changes.length, 3);
  assert.equal(changes[0].before, undefined);
  assert.equal(changes[0].after, b[0]);
  assert.deepEqual(changes[1], { before: a[2], after: b[3], prefix: "共计3", suffix: "0人次。" });
  assert.equal(changes[2].before, a[4]);
  assert.equal(changes[2].after, undefined);
});

test("repeated paragraphs are aligned by occurrence, including adjacent changes", () => {
  const a = paragraphs("入口", "南园 124", "入口", "西城 68", "入口");
  const b = paragraphs("入口", "新增说明", "南园 134", "入口", "入口");
  const { changes } = compareText(a, b);
  assert.deepEqual(changes.map(c => [c.before?.text, c.after?.text]), [
    [undefined, "新增说明"], ["南园 124", "南园 134"], ["西城 68", undefined],
  ]);
});

test("prefix and suffix cannot overlap or split a supplementary-plane character", () => {
  for (const [oldText, newText, prefix, suffix] of [
    ["南园", "南园园", "南园", ""],
    ["第𠀀页", "第𠀁页", "第", "页"],
    ["待复核", "待重新复核", "待", "复核"],
    ["四处入口", "入口", "", "入口"],
  ]) {
    const { changes } = compareText(paragraphs(oldText), paragraphs(newText));
    assert.deepEqual([changes[0].prefix, changes[0].suffix], [prefix, suffix]);
  }
});

test("long documents with sparse edits retain matching paragraphs", () => {
  const a = Array.from({ length: 8000 }, (_, i) => ({ page: 1, text: String(i) }));
  const { changes, limited } = compareText(a, [...paragraphs("前言"), ...a, ...paragraphs("后记")]);
  assert.equal(limited, false);
  assert.deepEqual(changes.map(c => c.after.text), ["前言", "后记"]);
});

test("return at most 100 results and distinguish complete results from skipped work", () => {
  const many = (n, text) => Array.from({ length: n }, () => ({ page: 1, text }));
  assert.equal(compareText([], many(100, "正文")).limited, false);
  for (const a of [[], many(120, "甲")]) {
    const result = compareText(a, many(120, "乙"));
    assert.equal(result.changes.length, 100);
    assert.equal(result.limited, true);
  }
  assert.equal(compareText(many(500, "甲"), [...many(500, "乙"), ...many(5, "甲"), ...many(500, "乙")]).limited, true);
  assert.equal(compareText([], many(40001, "甲")).limited, true);
  assert.equal(compareText([], paragraphs("乙".repeat(32769))).limited, true);
  assert.equal(compareText([], many(1000, "甲".repeat(2100))).limited, true);
});
