import { address, cellAt, columnName, intersects, type Rect, type Sheet, type CellStyle } from "./sheet-model";

type Row = { axis: HTMLElement; strip: HTMLElement; cells: Map<number, HTMLElement>; version: number };
// Limit new layout work during large jumps and zoom changes. A row is
// always painted as a unit, so completing a batch never splits a row.
const batchSize = 512;

function box(kind: string, left: number, top: number, width: number, height: number) {
  const el = document.createElement("div");
  el.className = kind;
  place(el, left, top, width, height);
  return el;
}
function place(el: HTMLElement, left: number, top: number, width: number, height: number) {
  Object.assign(el.style, {left:left+"px",top:top+"px",width:width+"px",height:height+"px"});
}
function indexAt(edges: number[], point: number) {
  let a = 0, b = edges.length - 1;
  while (a + 1 < b) {
    const mid = (a+b) >>> 1;
    if (edges[mid] <= point) a = mid;
    else b = mid;
  }
  return a;
}

// The frame measures document.body on DOM changes. The viewport has its
// own scroll area and a fixed outer size, so expose only that box to the
// document layout range instead of measuring thousands of cells per click.
const markup = `<style>
.sheet-scroll {
  position:relative;overflow:auto;flex:1;min-height:0;outline:none;user-select:none;
  background:#fff;color:#1e293b;overflow-anchor:none;
}
.sheet-canvas {position:relative;contain:strict}
.sheet-canvas div {position:absolute;box-sizing:border-box}
.sheet-canvas :is(.sheet-rows,.sheet-cols,.sheet-corner) {position:sticky;z-index:4;width:0;height:0}
/* Changing the selection should not repaint the cells between the old and
   new positions. Only these small overlays move or change colour on click. */
.sheet-selection,.sheet-rows,.sheet-cols {will-change:transform}
.sheet-selection {left:0;top:0}
.sheet-rows,.sheet-corner {left:0}
.sheet-cols,.sheet-corner {top:0}
.sheet-canvas .sheet-corner {z-index:5}
.sheet-marks {inset:0;pointer-events:none}
.sheet-row {contain:strict}
.sheet-canvas>.sheet-cell {z-index:1}
.sheet-cell,.sheet-axis {
  display:flex;align-items:center;justify-content:center;white-space:pre;
  border-right:1px solid #dfe5e9;border-bottom:1px solid #dfe5e9;
}
.sheet-cell {padding:0 6px;cursor:cell;font-family:Calibri,"Microsoft YaHei",sans-serif}
.sheet-cell span {width:100%;max-height:100%;overflow:hidden;text-overflow:ellipsis;pointer-events:none}
.sheet-cell.sheet-match {background:#ffda63!important;color:#172131!important}
.sheet-axis {z-index:4;background:#f1f5f7;color:#536473;font-size:12px;overflow:hidden}
.sheet-axis.picked {background:#d9efe8;color:#075e4b;font-weight:600}
.sheet-selection,.sheet-mark {pointer-events:none;border:2px solid #068365;background:rgba(11,155,112,.07);z-index:3}
.sheet-mark {border:2px solid #e29816;background:rgba(244,181,41,.18);z-index:2}
.sheet-mark::after {content:"";position:absolute;top:0;right:0;border:5px solid transparent;border-top-color:#bd7600;border-right-color:#bd7600}
</style>
<div class="sheet-scroll" role="grid" tabindex="0" aria-label="只读表格"><div class="sheet-canvas"></div></div>`;

export function sheetGrid(viewport: HTMLElement, styles: CellStyle[], header: number, gutter: number) {
  const root = viewport.attachShadow({mode:"open"});
  root.innerHTML = markup;
  const grid = root.querySelector<HTMLElement>(".sheet-scroll")!;
  const canvas = grid.querySelector<HTMLElement>(".sheet-canvas")!;
  // Sticky axes move with native scroll, even between JS frames. Keep the
  // selection and review marks in sheet coordinates, independent of cell DOM.
  canvas.innerHTML = `<div class="sheet-rows"></div><div class="sheet-cols"></div>
    <div class="sheet-corner"><div class="sheet-axis"></div></div>
    <div class="sheet-marks" aria-hidden="true"></div>
    <div class="sheet-selection" aria-hidden="true"></div>`;
  const rowAxes = canvas.querySelector<HTMLElement>(".sheet-rows")!;
  const colAxes = canvas.querySelector<HTMLElement>(".sheet-cols")!;
  place(canvas.querySelector(".sheet-corner div")!,0,0,gutter,header);
  const marks = canvas.querySelector<HTMLElement>(".sheet-marks")!;
  const outline = canvas.querySelector<HTMLElement>(".sheet-selection")!;
  const rows = new Map<number, Row>();
  const cols = new Map<number, HTMLElement>();
  const merged = new Map<Rect, HTMLElement>();
  let sheet: Sheet, scale: number, xs: number[], ys: number[];
  let view: Rect | undefined, query = "";
  let columnVersion = 0, pending = false;
  let selected: Rect;

  function reset(next: Sheet, factor: number, xEdges: number[], yEdges: number[]) {
    sheet = next;
    scale = factor;
    xs = xEdges;
    ys = yEdges;
    canvas.style.width = xs.at(-1)+"px";
    canvas.style.height = ys.at(-1)+"px";
    for (const row of rows.values()) row.strip.remove();
    for (const cell of merged.values()) cell.remove();
    rowAxes.replaceChildren();
    colAxes.replaceChildren();
    rows.clear();
    cols.clear();
    merged.clear();
    view = undefined;
  }
  function point(x: number, y: number) {
    return {r:indexAt(ys,y),c:indexAt(xs,x)};
  }
  function bounds({s,e}: Rect) {
    return {left:xs[s.c], top:ys[s.r], width:xs[e.c+1]-xs[s.c], height:ys[e.r+1]-ys[s.r]};
  }
  function select(range: Rect) {
    const prev = selected;
    selected = range;
    const {left,top,width,height} = bounds(range);
    outline.style.transform = `translate(${left}px,${top}px)`;
    outline.style.width = width+"px";
    outline.style.height = height+"px";
    // Ordinary single-cell clicks only change two row and column headers.
    // New headers get their initial state when they enter the viewport.
    if (!prev) return;
    if (prev.s.r===prev.e.r && range.s.r===range.e.r) {
      if (prev.s.r!==range.s.r) {
        rows.get(prev.s.r)?.axis.classList.remove("picked");
        rows.get(range.s.r)?.axis.classList.add("picked");
      }
    } else for (const [r,row] of rows)
      row.axis.classList.toggle("picked",range.s.r<=r && r<=range.e.r);
    if (prev.s.c===prev.e.c && range.s.c===range.e.c) {
      if (prev.s.c!==range.s.c) {
        cols.get(prev.s.c)?.classList.remove("picked");
        cols.get(range.s.c)?.classList.add("picked");
      }
    } else for (const [c,col] of cols)
      col.classList.toggle("picked",range.s.c<=c && c<=range.e.c);
  }
  function mark(ranges: Rect[]) {
    marks.replaceChildren(...ranges.map(range=>{
      const {left,top,width,height}=bounds(range);
      return box("sheet-mark",left,top,width,height);
    }));
  }
  function highlight(term: string) {
    if (query===term) return;
    query=term;
    for (const cell of canvas.querySelectorAll(".sheet-cell"))
      cell.classList.toggle("sheet-match",!!term && cell.textContent!.toLowerCase().includes(term));
  }
  function paint(r: number, c: number, top: number, width: number, height: number) {
    const div = box("sheet-cell",xs[c],top,width,height);
    div.dataset.cell = address({r,c});
    div.setAttribute("role","gridcell");
    const cell = cellAt(sheet.cells,{r,c});
    if (!cell) return div;
    const style = styles[cell.style];
    const text = document.createElement("span");
    text.textContent = cell.text;
    div.append(text);
    div.title = cell.formula ? cell.formula + "  ·  " + cell.text : cell.text;
    div.style.textAlign = style.align;
    div.style.fontSize = (style.size ?? 14)*scale+"px";
    if (style.bold) div.style.fontWeight = "bold";
    if (style.italic) div.style.fontStyle = "italic";
    if (style.wrap) div.style.whiteSpace = "pre-wrap";
    if (style.ink) div.style.color = style.ink;
    if (style.fill) div.style.backgroundColor = style.fill;
    if (query && cell.text.toLowerCase().includes(query)) div.classList.add("sheet-match");
    return div;
  }
  function draw() {
    // Read geometry before writing any styles. Overscan on both sides of the
    // viewport so the compositor can scroll a few pixels without JS work.
    const x=grid.scrollLeft, y=grid.scrollTop;
    const s=point(x+gutter-80,y+header-40);
    const e=point(x+grid.clientWidth+80,y+grid.clientHeight+40);
    const horizontal = !view || s.c!==view.s.c || e.c!==view.e.c;
    if (!pending && !horizontal && view && s.r===view.s.r && e.r===view.e.r) return false;
    const next={s,e};
    view=next;
    const group=document.createDocumentFragment();
    for (const [r,row] of rows) {
      if (r>=s.r && r<=e.r) continue;
      row.axis.remove();
      row.strip.remove();
      rows.delete(r);
    }
    if (horizontal) {
      for (const [c,col] of cols) {
        if (c>=s.c && c<=e.c) continue;
        col.remove();
        cols.delete(c);
        for (const row of rows.values()) {
          row.cells.get(c)?.remove();
          row.cells.delete(c);
        }
      }
      let added = false;
      for (let c=s.c;c<=e.c;c++) {
        if (xs[c]===xs[c+1] || cols.has(c)) continue;
        const axis=box("sheet-axis col",xs[c],0,xs[c+1]-xs[c],header);
        axis.textContent=columnName(c);
        axis.classList.toggle("picked",selected.s.c<=c && c<=selected.e.c);
        colAxes.append(axis);
        cols.set(c,axis);
        added = true;
      }
      if (added) columnVersion++;
    }
    // A merged cell stays mounted even when its top-left corner scrolls out.
    const spans=sheet.merges.filter(m=>intersects(m,next));
    for (const [m,cell] of merged) {
      if (intersects(m,view)) continue;
      cell.remove();
      merged.delete(m);
    }
    let created=0;
    pending=false;
    for (const m of spans) {
      if (merged.has(m)) continue;
      if (created>=batchSize) { pending=true; break; }
      const {top,width,height}=bounds(m);
      if (!width || !height) continue;
      const cell=paint(m.s.r,m.s.c,top,width,height);
      group.append(cell);
      merged.set(m,cell);
      created++;
    }
    for (let r=s.r;r<=e.r;r++) {
      const height=ys[r+1]-ys[r];
      if (!height) continue;
      let row=rows.get(r);
      if (row?.version===columnVersion) continue;
      if (created>=batchSize) { pending=true; break; }
      if (!row) {
        const axis=box("sheet-axis row",0,ys[r],gutter,height);
        axis.textContent=String(r+1);
        axis.classList.toggle("picked",selected.s.r<=r && r<=selected.e.r);
        rowAxes.append(axis);
        const strip=box("sheet-row",0,ys[r],xs.at(-1)!,height);
        group.append(strip);
        row={axis,strip,cells:new Map(),version:columnVersion};
        rows.set(r,row);
      }
      const covers=spans.filter(m=>m.s.r<=r && r<=m.e.r);
      for (const c of cols.keys()) {
        if (row.cells.has(c) || covers.some(m=>m.s.c<=c && c<=m.e.c)) continue;
        const cell=paint(r,c,0,xs[c+1]-xs[c],height);
        row.strip.append(cell);
        row.cells.set(c,cell);
        created++;
      }
      row.version=columnVersion;
    }
    canvas.append(group);
    if (pending) grid.setAttribute("aria-busy","true");
    else grid.removeAttribute("aria-busy");
    return pending;
  }
  return {grid,draw,point,bounds,select,mark,highlight,reset};
}
