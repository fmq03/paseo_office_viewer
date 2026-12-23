// A deliberate inconsistency between a table and an embedded picture gives
// reviewers a reason to check the numbers after the text comparison.
import { readFileSync, writeFileSync } from "node:fs";
import { unzipSync, zipSync, strToU8, strFromU8 } from "fflate";

const parts = unzipSync(readFileSync("samples/report.docx"));
const key = "word/document.xml";
parts[key] = strToU8(strFromU8(parts[key])
  .replace("城市绿道客流观察报告","城市绿道早高峰客流观察报告")
  .replace(">124<",">129<")
  .replace("在下一次检查时","在周五检查时"));
writeFileSync("samples/revised.docx",zipSync(parts, {mtime: new Date(2020,0,1)}));
