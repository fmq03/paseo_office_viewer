import { ReaderError } from "./errors";
export { ReaderError };
import { receiver } from "../shared/transfer";
import "./style.css";
import { attachReview } from "./review";
import type { WordText } from "./compare";
import type { Anchor } from "../shared/review";

export interface Position { zoom: number | "auto" | "fit"; page: number; offset: number; left?: number; sheet?: string }

// Work from the actual reading pane, which can shrink for splits or review.
// Keep a readable column at intermediate sizes and fit small panes/phones.
export function pageWidth(mode: "auto" | "fit", pane: number, gutter = 0) {
  const available = pane - gutter;
  if (mode === "fit" || matchMedia("(pointer: coarse) and (max-width: 960px)").matches) return available;
  return Math.min(available, Math.max(576, pane / 2));
}
export type Controls = {
  word?: WordText;
  cells?: {
    anchor(wholeSheet: boolean): Anchor;
    reveal(anchor: Anchor): void;
    mark(anchors: Anchor[]): void;
  };
  position(): Position;
  jump(page: number): void;
  scale(zoom: Position["zoom"]): void;
  find(query: string, direction: 1 | 0 | -1): void;
};
export interface Surface {
  node: HTMLElement;
  signal: AbortSignal;
  update(page: number, total: number, scale: number, fit: boolean): void;
  matches(current: number, total: number): void;
  searching(): void;
  progress(stage: "layout" | "preview"): void;
  notice(message: string): void;
}
const post = (data: object) => parent.postMessage(data, "*");
const icons = {
  prev: "M5 15l7-7 7 7", next: "M5 9l7 7 7-7",
  minus: "M5 12h14", plus: "M5 12h14M12 5v14",
  fit: "M3 5v14M21 5v14M6 12h12M9 9l-3 3 3 3M15 9l3 3-3 3",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
  close: "M6 6l12 12M6 18L18 6",
};
function button(id: string, title: string, icon?: keyof typeof icons) {
  const body = icon ? `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[icon]}"/></svg>` : "100%";
  return `<button type="button" id="${id}" aria-label="${title}" title="${title}">${body}</button>`;
}

function surface(kind: string, controller: AbortController, progress: Surface["progress"]) {
  const host = document.createElement("section");
  host.className = "reader pending";
  host.innerHTML = `<header>
    <strong>${kind}</strong>
    <div class="pages">
      ${button("prev","上一页","prev")}
      <input id="page" aria-label="页码" inputmode="numeric" value="1"/>
      <span>/</span><span id="total">–</span>
      ${button("next","下一页","next")}
    </div>
    <div>
      ${button("minus","缩小","minus")}${button("zoom","恢复 100%")}${button("plus","放大","plus")}
      ${button("fit","适合宽度","fit")}
    </div>
    ${button("search","查找 (Ctrl/⌘ F)","search")}
    <button type="button" id="review" hidden aria-label="审阅" aria-expanded="false">审阅</button>
  </header>
  <aside hidden>
    <input id="query" type="search" placeholder="在文档中查找" aria-label="查找内容"/>
    <span id="count" role="status"></span>
    ${button("back","上一个匹配项","prev")}${button("forward","下一个匹配项","next")}${button("close","关闭查找","close")}
  </aside>
  <div class="notice" role="status" hidden></div>
  <div class="workspace"><main></main></div>`;
  document.body.append(host);
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => host.querySelector<T>(selector)!;
  const pageInput = get<HTMLInputElement>("#page");
  const query = get<HTMLInputElement>("#query");
  const bar = get("aside");
  const notice = get(".notice");
  let factor = 1, page = 1, total = 1;
  const ui: Surface = {
    signal: controller.signal,
    progress,
    node: get("main"),
    update(p, n, scale, fit) {
      factor = scale;
      page = p;
      total = n;
      if (document.activeElement !== pageInput) pageInput.value = String(p);
      get("#total").textContent = String(n);
      get("#zoom").textContent = Math.round(scale * 100) + "%";
      const widthButton = get("#fit");
      widthButton.setAttribute("aria-pressed", String(fit));
      widthButton.title = fit ? "恢复自动宽度" : "适合宽度";
      widthButton.setAttribute("aria-label", widthButton.title);
      get<HTMLButtonElement>("#prev").disabled = page <= 1;
      get<HTMLButtonElement>("#next").disabled = page >= total;
    },
    matches(i, n) { get("#count").textContent = query.value ? i + " / " + n : ""; },
    searching() { get("#count").textContent = "正在查找…"; },
    notice(message) { notice.textContent = message; notice.hidden = !message; },
  };
  function bind(c: Controls) {
    const open = () => { bar.hidden = false; query.focus(); query.select(); };
    const close = () => { bar.hidden = true; c.find("", 0); query.value = ""; ui.matches(0,0); };
    const zoom = (value: number) => c.scale(Math.min(4, Math.max(.2, Math.round(value * 100) / 100)));
    get("#prev").onclick = () => c.jump(page-1);
    get("#next").onclick = () => c.jump(page+1);
    get("#minus").onclick = () => zoom(factor / 1.2);
    get("#plus").onclick = () => zoom(factor * 1.2);
    get("#zoom").onclick = () => zoom(1);
    get("#fit").onclick = () => c.scale(c.position().zoom === "fit" ? "auto" : "fit");
    pageInput.onfocus = () => pageInput.select();
    pageInput.onchange = () => {
      const n = Number(pageInput.value);
      if (Number.isInteger(n) && n >= 1 && n <= total) c.jump(n);
      pageInput.value = String(page);
    };
    pageInput.onkeydown = e => { if (e.key === "Enter") pageInput.blur(); };
    get("#search").onclick = open;
    get("#close").onclick = close;
    get("#back").onclick = () => c.find(query.value,-1);
    get("#forward").onclick = () => c.find(query.value,1);
    query.oninput = () => c.find(query.value,0);
    query.onkeydown = e => { if (e.key === "Enter" && !e.isComposing) c.find(query.value, e.shiftKey ? -1 : 1); };
    window.addEventListener("keydown", e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault(); e.stopImmediatePropagation(); open();
      } else if (e.key === "Escape" && !bar.hidden) {
        e.preventDefault(); close();
      }
    }, { capture: true, signal: ui.signal });
  }
  controller.signal.addEventListener("abort", () => host.remove());
  return { ui, host, bind, controller };
}

type Render = (bytes: Uint8Array, ui: Surface, position: Position) => Promise<Controls>;
export function boot(kind: string, render: Render) {
  let id = 0;
  let parts: ReturnType<typeof receiver> | undefined;
  let current: { controller: AbortController; controls: Controls } | undefined;
  let pending: AbortController | undefined;
  let version = "";
  let report = false;
  let review: ReturnType<typeof attachReview> | undefined;
  // Block external links even when an engine renders one inside the sandbox.
  for (const type of ["click", "auxclick"]) {
    document.addEventListener(type, e => {
      if ((e.target as Element)?.closest("a")) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
  }
  window.addEventListener("message", async event => {
    const m = event.data;
    if (event.source !== parent) return;
    if (m?.type === "theme") {
      for (const key of ["paper","ink","line","canvas","hover"]) {
        if (typeof m[key] === "string" && CSS.supports("color", m[key]))
          document.documentElement.style.setProperty("--" + key, m[key]);
      }
      return;
    }
    if (!Number.isSafeInteger(m?.id)) return;
    if (m.type === "cancel" && m.id > id) {
      id = m.id;
      review?.freeze();
      parts = undefined;
      pending?.abort();
      return;
    }
    if (m.id !== id) return;
    if (m.type === "review-load" || m.type === "review-result") {
      review?.receive(m.data, m.error);
      return;
    }
    try {
      if (m.type === "start") {
        version = m.version || "";
        report = m.progress === true;
        parts = receiver(m.size);
        post({ type: "ack", id, index: 0 });
      } else if (m.type === "chunk" && parts) {
        post({ type: "ack", id, index: parts.append(m.index, m.data) });
      } else if (m.type === "end" && parts) {
        const bytes = parts.finish();
        parts = undefined;
        pending = new AbortController();
        const s = surface(kind, pending, data => {
          if (report && id === m.id && pending === s.controller) post({ type: "progress", id, data });
        });
        const position = current?.controls.position() ?? { zoom: "auto", page: 1, offset: 0 };
        const controls = await render(bytes, s.ui, position);
        if (s.ui.signal.aborted) return;
        const previous = review?.snapshot(version);
        current?.controller.abort();
        current = { controller: s.controller, controls };
        pending = undefined;
        s.bind(controls);
        review = version ? attachReview(s.host, s.ui, controls, version, id, previous) : undefined;
        s.host.classList.remove("pending");
        post({ type: "shown", id });
      }
    } catch (error) {
      if (m.id !== id) return;
      pending?.abort();
      parts = undefined;
      const reason = error instanceof ReaderError ? error.message : "文件损坏或格式不支持，请检查文件后重试";
      post({ type: "error", id, reason: current ? reason + "（保留上次预览）" : reason });
    }
  });
  window.addEventListener("pagehide", () => { pending?.abort(); current?.controller.abort(); });
  post({ type: "ready" });
}
