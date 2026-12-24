import { read, utils, type CellObject, type CellStyle as ExcelStyle } from "styled-exceljs";
import { checkArchive } from "./archive";
import { ReaderError } from "./errors";
import type { Workbook, Sheet, CellStyle, Point } from "./sheet-model";

// Keep only a small set of visual properties. Never render workbook HTML,
// links, macros, embedded objects or executable formulas in the frame.
function color(rgb?: string) {
  return typeof rgb === "string" && /^(?:[0-9a-f]{2})?[0-9a-f]{6}$/i.test(rgb)
    ? "#" + rgb.slice(-6) : undefined;
}
function styleFor(cell: CellObject): CellStyle {
  const s = cell.s as ExcelStyle | undefined;
  const alignment = s?.alignment?.horizontal;
  const size = s?.font?.sz;
  const fill = s?.fill ?? s;
  return {
    fill: fill?.patternType === "solid" ? color(fill.fgColor?.rgb) : undefined,
    // BIFF automatic text colour (0x7fff) may be decoded as palette white.
    ink: s?.font?.color?.indexed === 0x7fff ? undefined : color(s?.font?.color?.rgb),
    bold: !!s?.font?.bold, italic: !!s?.font?.italic, wrap: !!s?.alignment?.wrapText,
    size: size && Number.isFinite(size) ? Math.min(28,Math.max(10,Math.round(size*4/3))) : undefined,
    align: alignment === "center" || alignment === "left" || alignment === "right"
      ? alignment : cell.t === "n" || cell.t === "d" ? "right" : "left",
  };
}
function parse(bytes: Uint8Array) {
  const zip = bytes[0] === 80 && bytes[1] === 75;
  if (zip) checkArchive(bytes, "xlsx");
  else if (![208,207,17,224,161,177,26,225].every((v,i) => bytes[i] === v))
    throw new ReaderError("需要 Excel 工作簿格式，请将文本或网页表格另存为 XLSX");
  const book = read(bytes, { type: "array", cellStyles:true, browserPixels:true,
    cellHTML:false, cellText:true, cellFormula:true, sheetStubs:true, bookVBA:false });
  const result: Workbook = {sheets:[], styles:[], format: zip ? "XLSX" : "XLS", hidden:false};
  const styles = new Map<string, number>();
  let count = 0, chars = 0, rows = 0;
  const tooLarge = () => new ReaderError("表格过大，请拆分工作表后重试");
  if (book.SheetNames.length > 128) throw tooLarge();
  for (const [index,name] of book.SheetNames.entries()) {
    const ws = book.Sheets[name];
    if (book.Workbook?.Sheets?.[index]?.Hidden || ws?.["!type"] === "chart") {
      result.hidden = true;
      continue;
    }
    if (!ws || !name || name.length > 128 || /[\u0000-\u001f]/.test(name))
      throw new ReaderError("工作表信息无效");
    const sheet: Sheet = { name, rows:1, cols:1, cells:[], merges:[], widths:[], heights:[] };
    const extend = (p: Point) => {
      if (!Number.isInteger(p.r) || !Number.isInteger(p.c) || p.r < 0 || p.c < 0 ||
          p.r >= 250000 || p.c >= 4096) throw tooLarge();
      sheet.rows = Math.max(sheet.rows, p.r+1);
      sheet.cols = Math.max(sheet.cols, p.c+1);
    };
    const columns = ws["!cols"] ?? [], heights = ws["!rows"] ?? [];
    for (const key in ws) {
      if (!Object.hasOwn(ws,key) || !/^[A-Z]+[1-9]\d*$/.test(key)) continue;
      if (++count > 300000) throw tooLarge();
      const cell = ws[key] as CellObject;
      if (!cell || (cell.t === "z" && !cell.f && !cell.s)) continue;
      const p = utils.decode_cell(key);
      extend(p);
      if (columns[p.c]?.hidden || heights[p.r]?.hidden) { result.hidden = true; continue; }
      const formula = cell.f ? "=" + cell.f : undefined;
      const text = cell.v == null && formula ? "未保存结果" : String(cell.w ?? cell.v ?? "");
      chars += text.length + (formula?.length ?? 0);
      if (chars > 12000000) throw tooLarge();
      const style = styleFor(cell);
      const signature = JSON.stringify(style);
      if (!styles.has(signature)) {
        if (styles.size >= 8192) throw tooLarge();
        styles.set(signature,result.styles.push(style)-1);
      }
      sheet.cells.push({...p,text,formula,style:styles.get(signature)!});
    }
    for (const {s,e} of ws["!merges"] ?? []) {
      extend(s);
      extend(e);
      if (sheet.merges.length >= 5000) throw tooLarge();
      if (s.r <= e.r && s.c <= e.c) sheet.merges.push({s,e});
    }
    rows += sheet.rows;
    if (rows > 500000) throw tooLarge();
    for (let i=0;i<sheet.cols;i++) {
      const col = columns[i];
      sheet.widths.push(col?.hidden ? 0 : Math.min(640,Math.max(56, Math.round(col?.wpx || 116))));
    }
    for (let i=0;i<sheet.rows;i++) {
      const row = heights[i];
      sheet.heights.push(row?.hidden ? 0 : Math.min(360,Math.max(28, Math.round(row?.hpx || 30))));
    }
    sheet.cells.sort((a,b)=>a.r-b.r || a.c-b.c);
    result.sheets.push(sheet);
  }
  if (!result.sheets.length) throw new ReaderError("没有可显示的工作表");
  return result;
}
self.onmessage = ({data}: MessageEvent<Uint8Array>) => {
  try {
    self.postMessage({ data: parse(data) });
  } catch (error) {
    self.postMessage({ error: error instanceof ReaderError ? error.message :
      "表格损坏、加密或格式不支持，请检查文件或使用未加密的 XLSX 副本" });
  }
};
