import { pageWidth, ReaderError, type Controls, type Position, type Surface } from "./shell";
import "./pptx.css";

// Index runs within paragraphs so differently formatted words match, but
// adjacent cells or unrelated text boxes never form a single search hit.
function search(slides: HTMLElement[], query: string) {
  const matches: { range: Range; page: number }[] = [];
  if (!query) return matches;
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  slides.forEach((slide, index) => {
    const paragraphs = new Map<Element, Text[]>();
    const walker = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || !node.nodeValue || parent.closest('style,title,desc,defs,[data-pptx-static-hidden],.ppt-legacy [aria-hidden="true"]')) continue;
      const container = parent.closest("[data-ppt-line]") ?? parent.closest(".slide-prgrph,td,text,.content") ?? parent;
      const runs = paragraphs.get(container) ?? [];
      runs.push(node as Text);
      paragraphs.set(container, runs);
    }
    for (const runs of paragraphs.values()) {
      const text = runs.map(run => run.data).join("");
      let i = 0, offset = 0;
      for (const match of text.matchAll(pattern)) {
        const range = new Range();
        const start = match.index, end = start + match[0].length;
        while (offset + runs[i].length <= start) offset += runs[i++].length;
        range.setStart(runs[i], start - offset);
        while (offset + runs[i].length < end) offset += runs[i++].length;
        range.setEnd(runs[i], end - offset);
        matches.push({ range, page: index + 1 });
      }
    }
  });
  return matches;
}

export function createDeck(node: HTMLElement) {
  const scroll = document.createElement("div");
  scroll.className = "pptx-scroll";
  const stage = document.createElement("div");
  stage.className = "pptx-stage";
  scroll.append(stage);
  node.append(scroll);

  return { scroll, stage };
}

export function deckControls(ui: Surface, saved: Position, deck: ReturnType<typeof createDeck>,
    container: {content: HTMLElement; scaleBox: HTMLElement}, slides: HTMLElement[]): Controls {
  const {signal} = ui;
  const {scroll, stage} = deck;
  const {content, scaleBox} = container;
  content.classList.add("deck-content");
  scaleBox.classList.add("deck-box");
  slides.forEach((slide, i) => { slide.dataset.pageNumber = String(i + 1); });
  const width = slides[0].offsetWidth;
  if (!width) throw new ReaderError("幻灯片尺寸无效，请检查演示文稿");
  let zoom = saved.zoom, factor = 1;
  let page = Math.min(slides.length, saved.page);
  const update = () => {
    const threshold = scroll.getBoundingClientRect().top + Math.min(scroll.clientHeight, slides[0].offsetHeight * factor) * .35;
    let low = 0, high = slides.length - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (slides[mid].getBoundingClientRect().bottom < threshold) low = mid+1;
      else high = mid;
    }
    page = low + 1;
    ui.update(page, slides.length, factor, zoom === "fit");
  };
  const position = () => {
    const rect = slides[page-1].getBoundingClientRect();
    return { zoom, page, offset: (scroll.getBoundingClientRect().top - rect.top) / rect.height };
  };
  const jump = (n: number, offset = 0) => {
    const target = slides[n-1];
    if (!target) return;
    const rect = target.getBoundingClientRect();
    scroll.scrollTop += rect.top - scroll.getBoundingClientRect().top + offset * rect.height;
    update();
  };
  function scale(value: typeof zoom, anchor = position()) {
    zoom = value;
    if (!scroll.clientWidth) return;
    factor = typeof value === "number" ? value : Math.max(.05, pageWidth(value, scroll.clientWidth, 24) / width);
    // Keep the authored slide geometry and scale the entire deck once.
    content.style.setProperty("--deck-scale", String(factor));
    scaleBox.style.setProperty("--deck-width", Math.ceil(width * factor) + "px");
    scaleBox.style.setProperty("--deck-height", Math.ceil(content.scrollHeight * factor) + "px");
    stage.style.paddingBottom = Math.max(12, scroll.clientHeight - slides[0].offsetHeight * factor) + "px";
    jump(anchor.page, anchor.offset);
  }
  const resize = new ResizeObserver(() => scale(zoom));
  resize.observe(scroll);
  scroll.addEventListener("scroll", update, {signal, passive:true});
  window.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
        (event.target as Element)?.closest?.("input,textarea,select,[contenteditable]")) return;
    switch (event.key) {
      case "PageUp": case "ArrowLeft": jump(page-1); break;
      case "PageDown": case "ArrowRight": jump(page+1); break;
      case "Home": jump(1); break;
      case "End": jump(slides.length); break;
      default: return;
    }
    event.preventDefault();
  }, { signal });
  scale(zoom, {...saved, page});
  let matches: ReturnType<typeof search> = [], index = 0, previous = "";
  function clear() {
    CSS.highlights?.delete("results");
    CSS.highlights?.delete("active");
  }
  signal.addEventListener("abort", () => { resize.disconnect(); clear(); });
  return {
    position, jump, scale,
    find(query, direction) {
      clear();
      if (query !== previous) {
        matches = search(slides, query);
        previous = query;
        index = 0;
      } else if (matches.length) index = (index + direction + matches.length) % matches.length;
      ui.matches(matches.length ? index+1 : 0, matches.length);
      if (!matches.length) return;
      const hit = matches[index];
      if (CSS.highlights) {
        const highlight = new Highlight();
        for (const match of matches) highlight.add(match.range);
        CSS.highlights.set("results", highlight);
        CSS.highlights.set("active", new Highlight(hit.range));
      } else {
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(hit.range);
      }
      jump(hit.page);
      const rect = hit.range.getBoundingClientRect();
      const bounds = scroll.getBoundingClientRect();
      if (rect.bottom > bounds.bottom) scroll.scrollTop += rect.top - bounds.top - bounds.height / 3;
      if (rect.right > bounds.right || rect.left < bounds.left)
        scroll.scrollLeft += rect.left - bounds.left - 32;
    },
  };
}
