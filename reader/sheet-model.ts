export type Point = { r: number; c: number };
export type Rect = { s: Point; e: Point };
export type CellStyle = {
  ink?: string; fill?: string; size?: number; bold: boolean; italic: boolean;
  align: "left" | "right" | "center"; wrap: boolean;
};
export type Cell = Point & { text: string; formula?: string; style: number };
export type Sheet = {
  name: string; rows: number; cols: number; cells: Cell[]; merges: Rect[];
  widths: number[]; heights: number[];
};
export type Workbook = { sheets: Sheet[]; styles: CellStyle[]; format: "XLS" | "XLSX"; hidden: boolean };

export function columnName(index: number) {
  let name = "";
  for (let n = index + 1; n; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + (n - 1) % 26) + name;
  return name;
}
export function address(p: Point) { return columnName(p.c) + (p.r + 1); }
export function rangeName({s,e}: Rect) {
  return address(s) + (s.r === e.r && s.c === e.c ? "" : ":" + address(e));
}
export function rect(a: Point, b: Point): Rect {
  return {s:{r:Math.min(a.r,b.r), c:Math.min(a.c,b.c)}, e:{r:Math.max(a.r,b.r), c:Math.max(a.c,b.c)}};
}
export function parseRange(value: string, sheet: Sheet): Rect | undefined {
  const parts = value.trim().split(":");
  if (parts.length > 2) return;
  const points: Point[] = [];
  for (const part of parts) {
    const match = /^([A-Za-z]{1,3})([1-9]\d{0,6})$/.exec(part);
    if (!match) return;
    let c = 0;
    for (const ch of match[1].toUpperCase()) c = c * 26 + ch.charCodeAt(0) - 64;
    const r = Number(match[2]) - 1;
    if (c > sheet.cols || r >= sheet.rows) return;
    points.push({c:c-1,r});
  }
  return rect(points[0],points[1] ?? points[0]);
}
export function intersects(a: Rect, b: Rect) {
  return a.s.r <= b.e.r && b.s.r <= a.e.r && a.s.c <= b.e.c && b.s.c <= a.e.c;
}
