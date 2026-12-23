import { test } from "node:test";
import assert from "node:assert/strict";
import { blankReview, formatReview, reviewStatus } from "../shared/review.ts";

const a = "a".repeat(64), b = "b".repeat(64);
const note = {id: 2, page: 3, version:a, resolved:false, category:"核实", quote:"南园\n124", boxes:[], comment:"核实人数"};

test("reviewed state belongs only to the exact content, old issues need review", () => {
  const r = blankReview();
  assert.equal(reviewStatus(r,a),"未审阅");
  r.notes.push(note);
  assert.equal(reviewStatus(r,a),"审阅中");
  assert.equal(reviewStatus(r,b),"待复核");
  assert.equal(formatReview("file.docx",r,b),"");
  r.notes = [{...note,resolved:true}];
  assert.equal(formatReview("file.docx",r,a),"");
  r.reviewed = a;
  assert.equal(reviewStatus(r,a),"已审阅");
  assert.equal(reviewStatus(r,b),"待复核");
});

test("handoff sorts by page, describes boxes and excludes resolved and outdated notes", () => {
  const r = blankReview();
  r.notes.push(note, {...note,id:3,version:b,comment:"stale"}, {...note,id:4,resolved:true,comment:"done"},
    {...note,id:5,page:1,quote:"",boxes:[{x:3.2,y:4,w:20,h:30}],comment:"改图例"});
  const text = formatReview("briefing.pptx",r,a);
  assert.ok(text.includes(a) && text.includes("briefing.pptx"));
  assert.ok(text.includes("南园\\n124"));
  assert.ok(text.includes("左 3% 上 4% 宽 20% 高 30%"));
  assert.ok(text.indexOf("改图例") < text.indexOf("核实人数"));
  assert.doesNotMatch(text,/stale|done/);
});
