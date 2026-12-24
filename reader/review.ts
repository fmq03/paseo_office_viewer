import "./review.css";
import { blankReview, categories, describeAnchor, openNotes, reviewStatus,
  type Anchor, type Box, type Note, type Review } from "../shared/review";
import type { Controls, Surface } from "./shell";
import { attachComparison, type ComparisonSnapshot } from "./compare";

type Draft = Anchor & { id?: number; category: Note["category"]; comment: string; version: string };
type Snapshot = { version: string; open: boolean; draft?: Draft; comparison?: ComparisonSnapshot };

function relative(bounds: DOMRect, rect: DOMRect): Box {
  const clamp = (n: number) => Math.min(100, Math.max(0, n));
  const x = clamp((rect.left - bounds.left) * 100 / bounds.width);
  const y = clamp((rect.top - bounds.top) * 100 / bounds.height);
  return { x, y, w: clamp((rect.right - bounds.left) * 100 / bounds.width) - x,
    h: clamp((rect.bottom - bounds.top) * 100 / bounds.height) - y };
}

function action(label: string, handler: () => void, style = "") {
  const el = document.createElement("button");
  el.type = "button";
  el.className = style;
  el.textContent = label;
  el.onclick = handler;
  return el;
}

export function attachReview(host: HTMLElement, ui: Surface, controls: Controls,
    version: string, id: number, previous?: Snapshot) {
  const { node, signal } = ui;
  const post = (type: string, data?: Review) => parent.postMessage({ type, id, data }, "*");
  const pages = () => Array.from(node.querySelectorAll<HTMLElement>(
    ".word-pages > .layout-page, .pdfViewer > .page, .slide[data-page-number]"));
  const toggle = host.querySelector<HTMLButtonElement>("#review")!;
  const panel = document.createElement("div");
  panel.className = "review-panel";
  panel.hidden = true;
  // Only constant markup goes into innerHTML. Document text and notes are untrusted.
  panel.innerHTML = `
    <div class="review-title"><b>审阅</b><span id="state"></span><button id="hide-review" aria-label="关闭审阅">×</button></div>
    <div id="review-feedback" role="status"></div>
    <div class="review-body">
      <div class="review-tools"><button id="new-page">评本页</button><button id="region">框选区域</button></div>
      <div id="editor" hidden>
        <div id="location"></div><blockquote id="quote"></blockquote>
        <select aria-label="意见类型" id="category"></select>
        <textarea rows="3" id="comment" maxlength="1600" aria-label="修改意见" placeholder="希望怎样改？有哪些内容要保留？"></textarea>
        <div class="note-buttons"><button id="discard">取消</button><button id="save" class="primary">保存批注</button></div>
      </div>
      <div id="comparison"></div>
      <div id="notes"></div>
    </div>
    <div class="review-footer">
      <small>批注与选文仅保存在本机，不写入原文件。</small>
      <button id="approve"></button><button class="primary" id="handoff">交给 Agent</button>
    </div>`;
  node.after(panel);
  const get = <T extends HTMLElement = HTMLButtonElement>(key: string) => panel.querySelector<T>("#"+key)!;
  const cellNote = node.querySelector<HTMLButtonElement>("#sheet-note");
  if (controls.cells) get("new-page").textContent = "评整表";
  const overlay = document.createElement("div");
  overlay.className = "review-overlay";
  node.append(overlay);
  let state = blankReview();
  let storageError = "";
  let draft = previous?.draft;
  let frozen = false, saving = false, drawing = false;
  let changed = !!previous && previous.version !== version;
  const editor = get<HTMLElement>("editor");
  const category = get<HTMLSelectElement>("category");
  const input = get<HTMLTextAreaElement>("comment");
  const comparison = controls.word && attachComparison(get("comparison"), controls.word,
    controls.jump, signal, previous?.comparison);
  for (const name of categories) category.add(new Option(name, name));
  const hint = (text: string) => { get("review-feedback").textContent = text; };
  const marker = action("＋ 批注", () => { if (selected) begin(selected); }, "quote-action");
  marker.hidden = true;
  marker.onmousedown = e => e.preventDefault();
  node.append(marker);
  let selected: Anchor | undefined;

  function setOpen(open: boolean) {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (!open) setDrawing(false);
    schedule();
  }
  function setDrawing(value: boolean) {
    drawing = value;
    overlay.classList.toggle("drawing", value);
    get("region").textContent = controls.cells ? "批注选区" : value ? "取消框选" : "框选区域";
    if (value) {
      marker.hidden = true;
      hint("在页面上拖动鼠标框选要修改的位置");
    } else if (!frozen) hint("");
  }
  function begin(anchor: Anchor, old?: Note) {
    if (frozen || saving) return;
    if (draft) {
      setOpen(true);
      hint("请先保存或取消正在编辑的批注");
      input.focus();
      return;
    }
    marker.hidden = true;
    getSelection()?.removeAllRanges();
    setOpen(true);
    setDrawing(false);
    draft = { ...anchor, id: old?.id, category: old?.category ?? "修改",
      comment: old?.comment ?? "", version: old?.version ?? version };
    showDraft();
  }
  function showDraft() {
    editor.hidden = !draft;
    setBusy();
    if (draft) {
      input.value = draft.comment;
      category.value = draft.category;
      get("location").textContent = (draft.version === version ? "" : "旧版 · ") +
        (draft.sheet ? "" : "第 " + draft.page + " 页 · ") + describeAnchor(draft);
      get("quote").textContent = draft.quote;
      get("quote").hidden = !draft.quote;
      get("save").disabled = !input.value.trim();
      panel.querySelector(".review-body")!.scrollTop = 0;
      input.focus();
    }
    schedule();
  }
  function setBusy() {
    const busy = frozen || saving;
    const editing = busy || !!draft;
    get("new-page").disabled = get("region").disabled = editing;
    if (cellNote) cellNote.disabled = editing;
    get("save").disabled = busy || !input.value.trim();
    get("discard").disabled = input.disabled = category.disabled = busy;
    for (const button of panel.querySelectorAll<HTMLButtonElement>("#notes .note-buttons button"))
      button.disabled = editing;
    get("approve").disabled = editing || state.notes.some(n => !n.resolved);
    get("handoff").disabled = editing || !openNotes(state,version).length;
    get("comparison").inert = busy;
  }
  function save(next: Review) {
    if (frozen || saving) return;
    saving = true;
    setBusy();
    hint("正在保存…");
    post("review-save", next);
  }
  function refreshList() {
    const status = reviewStatus(state, version);
    const pending = openNotes(state, version);
    const stale = state.notes.filter(n => n.version !== version && !n.resolved).length;
    const count = pending.length + stale;
    get("state").textContent = status;
    toggle.hidden = false;
    if (cellNote) cellNote.hidden = false;
    toggle.textContent = (changed ? "已更新" : status === "未审阅" ? "审阅" : status) + (count ? " · "+count : "");
    toggle.title = "审阅 · " + status;
    get("handoff").textContent = pending.length ? "交给 Agent · " + pending.length : "交给 Agent";
    get("approve").textContent = state.reviewed === version ? "撤销已审阅" : "标记已审阅";
    get("approve").title = count ? "请先处理未解决的批注" : "";
    const list = get<HTMLElement>("notes");
    list.replaceChildren();
    if (!state.notes.length) {
      list.textContent = controls.cells ? "点选单元格或拖选范围，再点「批注选区」。也可以在左上角输入 B3:D5。" :
        "选中文字添加批注，也可以框选图表或评论整页。";
    }
    for (const n of [...state.notes].sort((a,b) => Number(a.resolved)-Number(b.resolved) || a.page-b.page)) {
      const row = document.createElement("div");
      row.className = "review-note" + (n.resolved ? " resolved" : "");
      const outdated = n.version !== version;
      const title = action([outdated ? "旧版" : "", n.sheet ? describeAnchor(n) : "第 "+n.page+" 页", n.category,
        n.resolved ? "已解决" : ""].filter(Boolean).join(" · "), () => {
        if (n.sheet && controls.cells) return controls.cells.reveal(n);
        controls.jump(n.page);
        const region = n.boxes[0];
        if (region) requestAnimationFrame(() => {
          const page = pages()[n.page-1];
          if (!page) return;
          const rect = page.getBoundingClientRect(), bounds = node.getBoundingClientRect();
          const scroller = page.closest<HTMLElement>(".pdf-scroll,.word-scroll,.pptx-scroll");
          if (!scroller) return;
          scroller.scrollTop += rect.top + rect.height*region.y/100 - bounds.top - bounds.height/3;
          scroller.scrollLeft += rect.left + rect.width*region.x/100 - bounds.left - bounds.width/3;
        });
      }, "note-title");
      title.disabled = outdated;
      row.append(title);
      const quote = document.createElement("blockquote");
      quote.textContent = n.quote || describeAnchor(n);
      const text = document.createElement("p");
      text.textContent = n.comment;
      const buttons = document.createElement("div");
      buttons.className = "note-buttons";
      buttons.append(action("编辑", () => begin(n,n)),
        action(n.resolved ? "重新打开" : "解决", () => save({
          reviewed: n.resolved ? "" : state.reviewed,
          notes: state.notes.map(item => item.id === n.id ? {...n, resolved: !n.resolved} : item),
        })));
      const remove = action("删除", () => {
        if (remove.textContent !== "确认删除") { remove.textContent = "确认删除"; return; }
        save({...state, notes: state.notes.filter(item => item.id !== n.id)});
      });
      buttons.append(remove);
      row.append(quote, text, buttons);
      list.append(row);
    }
    if (storageError) hint(storageError);
    else if (stale) hint("文件已变更，旧版批注不参与交接。请对照原文，解决旧批注或在新版重新标注。");
    else if (changed) hint("文档内容已更新，请复核。");
    else hint("");
    setBusy();
    schedule();
  }

  input.oninput = () => {
    if (draft) draft.comment = input.value;
    get("save").disabled = !input.value.trim();
  };
  category.onchange = () => { if (draft) draft.category = category.value as Note["category"]; };
  get("save").onclick = () => {
    if (!draft || !draft.comment.trim()) return;
    if (!draft.id && state.notes.length >= 100) return hint("已达 100 条，请先删除不再需要的批注。");
    const note: Note = {...draft, id: draft.id ?? Math.max(0,...state.notes.map(n=>n.id))+1,
      comment: draft.comment.trim(), resolved: false };
    save({reviewed: "", notes: [...state.notes.filter(n => n.id !== note.id), note]});
  };
  get("discard").onclick = () => { draft = undefined; showDraft(); refreshList(); };
  get("new-page").onclick = () => begin(controls.cells?.anchor(true) ??
    { page: controls.position().page, quote:"", boxes:[] });
  get("region").onclick = () => controls.cells ? begin(controls.cells.anchor(false)) : setDrawing(!drawing);
  if (cellNote) cellNote.onclick = get("region").onclick;
  setDrawing(false);
  get("hide-review").onclick = () => setOpen(false);
  toggle.onclick = () => {
    setOpen(panel.hidden);
    if (!panel.hidden && !frozen) { changed = false; refreshList(); }
  };
  get("approve").onclick = () => save({...state, reviewed: state.reviewed === version ? "" : version});
  get("handoff").onclick = () => post("review-preview");
  window.addEventListener("keydown", e => {
    if (e.key === "Escape" && drawing) setDrawing(false);
  }, {signal});

  // Keep overlays outside the painted content. They must never enter the
  // searchable text, alter layout, or disappear when PDF.js recycles a canvas.
  const selector = ".layout-page,.pdfViewer > .page,.slide[data-page-number]";
  function pageOf(n: Node) {
    return (n instanceof Element ? n : n.parentElement)?.closest<HTMLElement>(selector);
  }
  function selection() {
    marker.hidden = true;
    if (frozen || drawing || draft || saving) return;
    const sel = getSelection();
    if (!sel?.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const sheet = pageOf(range.startContainer);
    if (!sheet || !node.contains(sheet) || sheet !== pageOf(range.endContainer)) return;
    const quote = sel.toString().trim();
    if (!quote) return;
    const rect = sheet.getBoundingClientRect();
    const boxes = Array.from(range.getClientRects(), r => relative(rect, r))
      .filter(b => b.w > 0 && b.h > 0);
    const page = pages().indexOf(sheet)+1;
    if (!page || !boxes.length) return;
    const tooLong = quote.length > 800 || boxes.length > 32;
    marker.textContent = tooLong ? "选文过长，请缩短" : "＋ 批注";
    marker.disabled = tooLong;
    selected = tooLong ? undefined : {page, quote, boxes};
    const r = range.getBoundingClientRect(), b = node.getBoundingClientRect();
    marker.style.left = Math.max(4,Math.min(b.width-(tooLong?150:88),r.left-b.left))+"px";
    marker.style.top = Math.max(4,Math.min(b.height-36,r.bottom-b.top+6))+"px";
    marker.hidden = false;
  }
  if (!controls.cells) {
    node.addEventListener("mouseup", () => requestAnimationFrame(selection), {signal});
    document.addEventListener("selectionchange", () => {
      if (getSelection()?.isCollapsed) marker.hidden = true;
    }, {signal});
  }

  let start: { index:number; x:number; y:number } | undefined;
  let drag: Anchor | undefined;
  overlay.onpointerdown = event => {
    if (!drawing || event.button !== 0) return;
    const index = pages().findIndex(p => {
      const r = p.getBoundingClientRect();
      return r.left <= event.clientX && r.right >= event.clientX && r.top <= event.clientY && r.bottom >= event.clientY;
    });
    if (index < 0) return;
    start = {index,x:event.clientX,y:event.clientY};
    overlay.setPointerCapture(event.pointerId);
  };
  function dragBox(event: PointerEvent) {
    if (!start) return;
    const {index,x,y} = start;
    const rect = new DOMRect(Math.min(x,event.clientX),Math.min(y,event.clientY),
      Math.abs(event.clientX-x),Math.abs(event.clientY-y));
    drag = {page:index+1, quote:"", boxes:[relative(pages()[index].getBoundingClientRect(),rect)]};
    schedule();
  }
  overlay.onpointermove = dragBox;
  overlay.onpointerup = event => {
    dragBox(event);
    const anchor = drag;
    start = drag = undefined;
    if (anchor && anchor.boxes[0].w > .4 && anchor.boxes[0].h > .4) begin(anchor);
    schedule();
  };
  overlay.onpointercancel = () => { start = drag = undefined; schedule(); };
  let raf = 0;
  function schedule() {
    if (raf || signal.aborted) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      overlay.replaceChildren();
      const visible: Anchor[] = state.notes.filter(n => !n.resolved && n.version === version && n.id !== draft?.id);
      if (draft?.version === version) visible.push(draft);
      if (controls.cells) return controls.cells.mark(visible);
      if (drag) visible.push(drag);
      if (!visible.length) return;
      const sheets = pages(), origin = node.getBoundingClientRect();
      for (const a of visible) {
        const r = sheets[a.page-1]?.getBoundingClientRect();
        if (!r || r.bottom < origin.top || r.top > origin.bottom) continue;
        for (const b of a.boxes) {
          const el = document.createElement("i");
          el.className = a.quote ? "text-mark" : "box-mark";
          Object.assign(el.style, {left:(r.left-origin.left+r.width*b.x/100)+"px",
            top:(r.top-origin.top+r.height*b.y/100)+"px",width:r.width*b.w/100+"px",height:r.height*b.h/100+"px"});
          overlay.append(el);
        }
      }
    });
  }
  // Excel positions marks inside the scrolling sheet. Its grid already
  // handles zoom, tab changes and resize without re-reading the review list.
  if (!controls.cells) {
    node.addEventListener("scroll", () => { marker.hidden = true; schedule(); }, {capture:true,signal});
    const resize = new ResizeObserver(schedule);
    resize.observe(node);
    const first = pages()[0];
    if (first) resize.observe(first);
    host.querySelector("header")!.addEventListener("click", schedule, {signal});
    signal.addEventListener("abort", () => resize.disconnect());
  }
  signal.addEventListener("abort", () => cancelAnimationFrame(raf));
  return {
    snapshot: (nextVersion: string): Snapshot => ({version, open: !panel.hidden, draft,
      comparison: comparison?.snapshot(nextVersion !== version)}),
    freeze() {
      frozen = true;
      setBusy();
      marker.hidden = true;
      setDrawing(false);
      hint("正在显示旧版，暂时不能修改批注。");
    },
    receive(data: Review, error: string) {
      if (frozen) return;
      state = data;
      storageError = error;
      if (!error && saving) draft = undefined;
      saving = false;
      refreshList();
      if (previous?.open) setOpen(true);
      previous = undefined;
      showDraft();
      if (error) hint(error);
    },
  };
}
