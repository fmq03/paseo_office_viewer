import { PptxViewer } from "@file-viewer/pptx";
import { checkArchive } from "./archive";
import { boot, pageWidth, ReaderError } from "./shell";
import "./pptx.css";

declare const WORKER_PPTX_SOURCE: string;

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
      if (!parent || !node.nodeValue || parent.closest("style,title,desc,defs,[data-pptx-static-hidden]")) continue;
      const container = parent.closest(".slide-prgrph,td,text,.content") ?? parent;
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

boot("PPTX", async (bytes, ui, saved) => {
  checkArchive(bytes, "pptx");
  const { node, signal } = ui;
  const scroll = document.createElement("div");
  scroll.className = "pptx-scroll";
  const stage = document.createElement("div");
  stage.className = "pptx-stage";
  scroll.append(stage);
  node.append(scroll);

  // HtmlFrame has an opaque origin. Use a self-contained classic Worker
  // instead of the package's module Worker or a remote asset location.
  const url = URL.createObjectURL(new Blob([WORKER_PPTX_SOURCE], {type: "text/javascript"}));
  let viewer: PptxViewer;
  try {
    viewer = await PptxViewer.open(bytes.slice().buffer, stage, {
      signal, workerFactory: () => new Worker(url),
      mode: "list", fitMode: "none", interactive: false, externalLinkPolicy: "block",
      lazySlides: false, mediaProcess: false,
      playback: { animations: false, transitions: false, autoAdvance: false },
    });
    await viewer.ready;
  } catch (error) {
    if ((error as {code?:string})?.code === "PPTX_WORKER_FAILED")
      throw new ReaderError("无法启动 PPTX 阅读器，请检查客户端版本");
    throw error;
  } finally {
    URL.revokeObjectURL(url);
  }

  signal.throwIfAborted();
  const { content, scaleBox } = viewer;
  const slides = Array.from(content.querySelectorAll<HTMLElement>(":scope > .slide"));
  if (!slides.length || slides.length !== viewer.slideCount || content.querySelector(".flyfish-pptx-slide-error"))
    throw new ReaderError("部分幻灯片无法显示，请检查 PPTX 或导出 PDF 后查看");
  slides.forEach((slide, i) => { slide.dataset.pageNumber = String(i + 1); });
  // Static mode omits link handlers and playback. Restore only native selection.
  content.removeAttribute("inert");
  content.classList.remove("flyfish-pptx-static");
  const missingCharts = content.querySelectorAll<HTMLElement>('[data-file-viewer-missing-capability="pptx-charts"]');
  if (missingCharts.length) {
    ui.notice("部分内嵌图表无法显示，可导出 PDF 核对");
    for (const chart of missingCharts) {
      chart.removeAttribute("title");
      chart.textContent = "暂不支持此图表";
    }
  }

  const width = slides[0].offsetWidth;
  if (!width) throw new ReaderError("幻灯片尺寸无效，请检查 PPTX 文件");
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
    // The built-in zoom clamps narrow split panes to 25% and wide slides to
    // 300%. Keep the authored slide geometry and scale the entire deck once.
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
});
