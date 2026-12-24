import { boot, type Position } from "./shell";
import { runWorker } from "./worker";
import { address, columnName, intersects, parseRange, rangeName, rect,
  type Workbook, type Rect, type Cell, type Point } from "./sheet-model";
import type { Anchor } from "../shared/review";
import "./sheet.css";

declare const WORKER_SHEET_SOURCE: string;
const header = 28, gutter = 48;
const origin = {r:0,c:0};

function edges(sizes: number[], scale: number, start: number, minimum: number, fallback: number) {
  const result = [start];
  for (let i=0;i<Math.max(sizes.length,minimum);i++)
    result.push(result[i]+Math.round((sizes[i] ?? fallback)*scale));
  return result;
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

boot("Excel", async (bytes, ui, saved) => {
  const {node,signal} = ui;
  const book = await runWorker<Workbook>(WORKER_SHEET_SOURCE, bytes, signal, "Excel");
  const host = node.closest(".reader")!;
  host.querySelector("header strong")!.textContent = book.format;
  for (const [id,label] of [["prev","上一张工作表"],["next","下一张工作表"],["page","工作表序号"]]) {
    const item = host.querySelector<HTMLElement>("#"+id)!;
    item.setAttribute("aria-label",label);
    item.title = label;
  }
  if (book.hidden) ui.notice("仅显示可见工作表及行列，已略过隐藏内容或图表页");
  node.classList.add("excel");
  node.innerHTML = `
    <div class="formula-bar">
      <input id="address" aria-label="单元格地址或范围" title="输入地址或范围，如 B3:D5" spellcheck="false"/>
      <i>fx</i><input id="formula" readonly aria-label="公式或单元格内容" placeholder="空白单元格"/>
      <button id="sheet-note" hidden>批注选区</button>
    </div>
    <div class="sheet-scroll" role="grid" tabindex="0" aria-label="只读表格"><div class="sheet-canvas"></div></div>
    <div class="sheet-bar"><div class="sheet-tabs" role="tablist" aria-label="工作表"></div>
      <span class="sheet-info"></span></div>`;
  const grid = node.querySelector<HTMLElement>(".sheet-scroll")!;
  const canvas = node.querySelector<HTMLElement>(".sheet-canvas")!;
  const tabs = node.querySelector<HTMLElement>(".sheet-tabs")!;
  const info = node.querySelector<HTMLElement>(".sheet-info")!;
  const input = node.querySelector<HTMLInputElement>("#address")!;
  const formula = node.querySelector<HTMLInputElement>("#formula")!;

  let sheet = book.sheets[0], page = 1;
  let zoom = saved.zoom, scale = 1;
  let xs: number[], ys: number[];
  let selected = rect(origin,origin);
  let anchor = origin, caret = origin;
  let marks: Anchor[] = [];
  let data = new Map<number, Cell>();
  let hits: {cell: Cell; page: number}[] = [], current = 0, query = "";
  let drag: Point | undefined, frame = 0;
  const key = ({r,c}: Point) => r*16384+c;
  const value = (p: Point) => data.get(key(p));
  const sheetSize = () => ({...sheet,rows:ys.length-1,cols:xs.length-1});
  const bounds = (box: Rect) => ({
    left: xs[box.s.c], top: ys[box.s.r],
    width: xs[box.e.c+1]-xs[box.s.c], height: ys[box.e.r+1]-ys[box.s.r],
  });

  function draw() {
    const view = {
      s: {r:indexAt(ys,grid.scrollTop+header), c:indexAt(xs,grid.scrollLeft+gutter)},
      e: {r:indexAt(ys,grid.scrollTop+grid.clientHeight+40), c:indexAt(xs,grid.scrollLeft+grid.clientWidth+80)},
    };
    const group = document.createDocumentFragment();
    function box(className:string, x:number, y:number, width:number, height:number, text = "") {
      const div = document.createElement("div");
      div.className = className;
      div.textContent = text;
      Object.assign(div.style,{left:x+"px",top:y+"px",width:width+"px",height:height+"px"});
      group.append(div);
      return div;
    }
    function paint(range: Rect) {
      const {left,top,width,height} = bounds(range);
      if (!width || !height) return;
      const cell = value(range.s);
      const div = box("sheet-cell",left,top,width,height);
      div.dataset.cell = address(range.s);
      div.setAttribute("role","gridcell");
      if (!cell) return;
      const style = book.styles[cell.style];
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
    }
    const merged = sheet.merges.filter(m=>intersects(m,view));
    for (const m of merged) paint(m);
    for (let r=view.s.r;r<=view.e.r;r++) {
      if (ys[r]===ys[r+1]) continue;
      const rowMerges = merged.filter(m=>m.s.r<=r && r<=m.e.r);
      for (let c=view.s.c;c<=view.e.c;c++) {
        if (xs[c]===xs[c+1] || rowMerges.some(m=>m.s.c<=c && c<=m.e.c)) continue;
        paint({s:{r,c},e:{r,c}});
      }
      box("sheet-axis row",grid.scrollLeft,ys[r],gutter,ys[r+1]-ys[r],String(r+1))
        .classList.toggle("picked",selected.s.r<=r && r<=selected.e.r);
    }
    for (let c=view.s.c;c<=view.e.c;c++) {
      if (xs[c]===xs[c+1]) continue;
      box("sheet-axis col",xs[c],grid.scrollTop,xs[c+1]-xs[c],header,columnName(c))
        .classList.toggle("picked",selected.s.c<=c && c<=selected.e.c);
    }
    box("sheet-axis corner",grid.scrollLeft,grid.scrollTop,gutter,header);
    function outline(range: Rect, type: string) {
      if (!intersects(range,view)) return;
      const {left,top,width,height}=bounds(range);
      box(type,left,top,width,height).setAttribute("aria-hidden","true");
    }
    for (const mark of marks) {
      if (mark.sheet !== sheet.name || !mark.range) continue;
      const range = parseRange(mark.range,sheetSize());
      if (range) outline(range,"sheet-mark");
    }
    outline(selected,"sheet-selection");
    canvas.replaceChildren(group);
  }
  function schedule() {
    if (!frame && !signal.aborted) frame = requestAnimationFrame(()=>{ frame=0;draw(); });
  }
  function choose(range: Rect, reveal: boolean | Point = false, start = range.s, end = range.e) {
    const merge = sheet.merges.find(m=>intersects(m,range));
    selected = merge && range.s.r===range.e.r && range.s.c===range.e.c ? merge : range;
    anchor = start;
    caret = end;
    input.value = rangeName(selected);
    const first = value(selected.s);
    formula.value = first?.formula ?? first?.text ?? "";
    formula.title = first?.formula ? "公式及已保存的结果  ·  " + first.text : formula.value;
    const size = (selected.e.r-selected.s.r+1)*(selected.e.c-selected.s.c+1);
    info.textContent = size>1 ? "选中 " + size + " 格" : first?.formula ?
      first.text === "未保存结果" ? first.text : "保存值 " + first.text : "只读";
    if (reveal) {
      const b = bounds(reveal === true ? selected : rect(reveal,reveal));
      if (b.left < grid.scrollLeft+gutter || b.left+b.width > grid.scrollLeft+grid.clientWidth)
        grid.scrollLeft = Math.max(0, b.left-gutter-24);
      if (b.top < grid.scrollTop+header || b.top+b.height > grid.scrollTop+grid.clientHeight)
        grid.scrollTop = Math.max(0,b.top-header-24);
    }
    schedule();
  }
  function resize(mode: Position["zoom"]) {
    zoom = mode;
    const width = sheet.widths.reduce((sum,w)=>sum+w,0);
    scale = typeof mode === "number" ? mode : mode==="fit" ?
      Math.max(.2,Math.min(2,(grid.clientWidth-gutter)/Math.max(width,1))) : 1;
    xs = edges(sheet.widths,scale,gutter,12,112);
    ys = edges(sheet.heights,scale,header,40,30);
    canvas.style.width = xs.at(-1)+"px";
    canvas.style.height = ys.at(-1)+"px";
    ui.update(page,book.sheets.length,scale,zoom==="fit");
    schedule();
  }
  function jump(n: number) {
    if (!book.sheets[n-1]) return;
    page = n;
    sheet = book.sheets[n-1];
    data = new Map(sheet.cells.map(cell=>[key(cell),cell]));
    drag = undefined;
    grid.scrollTo(0,0);
    grid.setAttribute("aria-label",sheet.name);
    for (const [i,tab] of Array.from(tabs.children).entries())
      tab.setAttribute("aria-selected", String(i===n-1));
    tabs.children[n-1].scrollIntoView({block:"nearest",inline:"nearest"});
    resize(zoom);
    choose(rect(origin,origin));
  }
  book.sheets.forEach(({name},i)=>{
    const button = document.createElement("button");
    button.type="button";
    button.setAttribute("role","tab");
    button.textContent=name;
    button.onclick=()=>jump(i+1);
    tabs.append(button);
  });
  const prior = book.sheets.findIndex(item=>item.name===saved.sheet);
  jump(prior>=0 ? prior+1 : Math.min(saved.page,book.sheets.length));
  grid.scrollTo((saved.left ?? 0)*scale,saved.offset*scale);
  grid.addEventListener("scroll",schedule,{passive:true,signal});
  const observer = new ResizeObserver(()=>resize(zoom));
  observer.observe(grid);
  signal.addEventListener("abort",()=>{ observer.disconnect(); cancelAnimationFrame(frame); },{once:true});
  function point(e: PointerEvent) {
    const area=grid.getBoundingClientRect();
    return {r:indexAt(ys,e.clientY-area.top+grid.scrollTop),c:indexAt(xs,e.clientX-area.left+grid.scrollLeft)};
  }
  grid.onpointerdown=e=>{
    if (e.button!==0 || !(e.target as Element).closest(".sheet-cell")) return;
    grid.focus({preventScroll:true});
    const to = point(e);
    drag = e.shiftKey ? anchor : to;
    choose(rect(drag,to),false,drag,to);
    if (e.pointerType==="mouse") grid.setPointerCapture(e.pointerId);
  };
  grid.onpointermove=e=>{
    if (!drag || !grid.hasPointerCapture(e.pointerId)) return;
    const to = point(e);
    if (to.r!==caret.r || to.c!==caret.c) choose(rect(drag,to),false,drag,to);
  };
  grid.onpointerup=grid.onpointercancel=grid.onlostpointercapture=()=>{drag=undefined;};
  grid.onkeydown=e=>{
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const delta:Record<string,number[]> = {ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]};
    const step = delta[e.key];
    if (!step) return;
    e.preventDefault();
    function next(index: number, amount: number, edges: number[]) {
      if (!amount) return index;
      for (let i=index+amount; i>=0 && i<edges.length-1; i+=amount)
        if (edges[i+1]>edges[i]) return i;
      return index;
    }
    const from = e.shiftKey ? caret : step[0]>0 || step[1]>0 ? selected.e : selected.s;
    const to = {r:next(from.r,step[0],ys),c:next(from.c,step[1],xs)};
    const start=e.shiftKey ? anchor : to;
    choose(rect(start,to),to,start,to);
  };
  input.onfocus=()=>input.select();
  input.onkeydown=e=>{
    if (e.key==="Escape") {input.value=rangeName(selected);grid.focus();}
    if (e.key!=="Enter") return;
    const range=parseRange(input.value,sheetSize());
    if (!range) { input.setCustomValidity("请输入当前表内的地址，例如 B3:D5"); input.reportValidity(); return; }
    choose(range,true);
    grid.focus();
  };
  input.oninput=()=>input.setCustomValidity("");
  input.onblur=()=>{input.value=rangeName(selected);input.setCustomValidity("");};
  function selectionText(limit:number) {
    let text="";
    for (let r=selected.s.r;r<=selected.e.r;r++) {
      if (r>selected.s.r) text+="\n";
      for (let c=selected.s.c;c<=selected.e.c;c++) {
        if (c>selected.s.c) text+="\t";
        const item=value({r,c})?.text ?? "";
        text+=/[\t\r\n"]/.test(item) ? '"' + item.replace(/"/g,'""') + '"' : item;
        if (text.length>limit) return;
      }
    }
    return text;
  }
  grid.oncopy=e=>{
    const text=selectionText(1_000_000);
    e.preventDefault();
    if (text===undefined) {info.textContent="选区过大，请缩小后复制"; return;}
    e.clipboardData?.setData("text/plain",text);
  };
  return {
    jump, position:()=>({zoom,page,sheet:sheet.name,offset:grid.scrollTop/scale,left:grid.scrollLeft/scale}),
    scale(value) {
      const left=grid.scrollLeft/scale, top=grid.scrollTop/scale;
      resize(value);
      grid.scrollTo(left*scale,top*scale);
    },
    find(text,direction) {
      const term=text.toLowerCase();
      if (term!==query) {
        query=term;
        hits=[];
        current=0;
        if (term) book.sheets.forEach((s,i)=>{
          for (const cell of s.cells) if (cell.text.toLowerCase().includes(term)) hits.push({cell,page:i+1});
        });
      } else if (hits.length) current=(current+direction+hits.length)%hits.length;
      ui.matches(hits.length ? current+1 : 0,hits.length);
      const hit=hits[current];
      if (hit) {
        if (page!==hit.page) jump(hit.page);
        choose(rect(hit.cell,hit.cell),true);
      }
      schedule();
    },
    cells: {
      anchor(whole) {
        return {page,sheet:sheet.name,boxes:[],range:whole ? undefined : rangeName(selected),
          quote:whole ? "" : selectionText(800) ?? ""};
      },
      reveal(note) {
        const index=book.sheets.findIndex(s=>s.name===note.sheet);
        if (index<0) return;
        jump(index+1);
        const target=note.range && parseRange(note.range,sheetSize());
        if (target) choose(target,true);
      },
      mark(anchors) {marks=anchors;schedule();},
    },
  };
});
