import { DocxEditor } from "@eigenpal/docx-editor-react";
import { setGoogleFontsEnabled } from "@eigenpal/docx-editor-core";
import "@eigenpal/docx-editor-react/styles.css";
import { createRoot } from "react-dom/client";
import { checkArchive } from "./archive";
import { renderAllPagesNow } from "@eigenpal/docx-editor-core/layout-painter";
import { boot, pageWidth, ReaderError } from "./shell";
setGoogleFontsEnabled(false);

function searchPages(pages: HTMLElement[], query: string) {
  const matches: Range[] = [];
  for (const page of pages) {
    let text = "";
    const runs: { node: Node; start: number }[] = [];
    const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.nodeValue) continue;
      runs.push({ node: n, start: text.length });
      text += n.nodeValue;
    }
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    let i = 0;
    for (const match of text.matchAll(pattern)) {
      const start = match.index, end = start + match[0].length;
      while (runs[i+1]?.start <= start) i++;
      const range = new Range();
      range.setStart(runs[i].node, start - runs[i].start);
      while (runs[i+1]?.start < end) i++;
      range.setEnd(runs[i].node, end - runs[i].start);
      matches.push(range);
    }
  }
  return matches;
}

async function renderPages(bytes: Uint8Array, node: HTMLElement, signal: AbortSignal) {
  checkArchive(bytes);
  const stage = document.createElement("div");
  stage.style.height = "100%";
  node.append(stage);
  let cleanup = () => {};
  return new Promise<HTMLElement[]>((resolve, reject) => {
    const root = createRoot(stage, { onUncaughtError: reject });
    const cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    let frame = 0;
    const observer = new MutationObserver(() => {
      if (!stage.querySelector(".layout-page")) return;
      observer.disconnect();
      frame = requestAnimationFrame(() => {
        if (signal.aborted) return;
        try {
          // EigenPal virtualizes long documents. Populate the shells and clone
          // synchronously, before its viewport observer can clear distant pages.
          const container = stage.querySelector(".layout-page")?.parentElement;
          if (!container) throw Error("layout");
          renderAllPagesNow(container);
          const sheets = container.querySelectorAll<HTMLElement>(":scope > .layout-page");
          resolve(Array.from(sheets, sheet => {
            // Even a deliberately blank page has a content wrapper.
            if (!sheet.querySelector(".layout-page-content"))
              throw new ReaderError("Word 分页未完成，请重新加载");
            return sheet.cloneNode(true) as HTMLElement;
          }));
        } catch (error) {
          reject(error);
        }
      });
    });
    const timeout = setTimeout(() => reject(new ReaderError("Word 排版超时，请稍后重试")), 60000);
    cleanup = () => {
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
      observer.disconnect();
      signal.removeEventListener("abort", cancel);
      root.unmount();
      stage.remove();
    };
    observer.observe(stage, { subtree: true, childList: true });
    root.render(<DocxEditor documentBuffer={bytes} readOnly mode="viewing" colorMode="light"
      showToolbar={false} showFileOpen={false} showRuler={false} showHelpMenu={false}
      showZoomControl={false} showOutlineButton={false} documentNameEditable={false}
      disableFindReplaceShortcuts onError={reject} />);
  }).finally(() => cleanup());
}

// Preserve cell and paragraph boundaries, but skip repeating page furniture.
function paragraphs(pages: HTMLElement[]) {
  return pages.flatMap((page, i) =>
    Array.from(page.querySelectorAll(".layout-page-content .layout-paragraph"))
      .map(p => ({page: i + 1, text: p.textContent?.trim() || ""}))
      .filter(p => p.text));
}

boot("DOCX", async (bytes, ui, saved) => {
  const {node, signal} = ui;
  const pages = await renderPages(bytes, node, signal);
  signal.throwIfAborted();
  const scroll = document.createElement("div");
  scroll.className = "word-scroll";
  const stack = document.createElement("div");
  stack.className = "ep-root word-pages";
  stack.append(...pages);
  scroll.append(stack);
  node.append(scroll);
  const width = Math.max(...pages.map(p => p.offsetWidth));
  let zoom = saved.zoom, factor = 1, page = Math.min(saved.page, pages.length);
  const update = () => {
    const y = scroll.getBoundingClientRect().top + Math.min(scroll.clientHeight * .35, pages[0].getBoundingClientRect().height * .5);
    let lo = 0, hi = pages.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (pages[mid].getBoundingClientRect().bottom > y) hi = mid;
      else lo = mid + 1;
    }
    page = lo + 1;
    ui.update(page, pages.length, factor, zoom === "fit");
  };
  const position = () => {
    const rect = pages[page - 1].getBoundingClientRect();
    return { zoom, page, offset: (scroll.getBoundingClientRect().top - rect.top) / rect.height };
  };
  function jump(n: number, offset = 0) {
    const rect = pages[n-1].getBoundingClientRect();
    scroll.scrollTop += rect.top - scroll.getBoundingClientRect().top + offset * rect.height;
    update();
  }
  function scale(value: typeof zoom, anchor = position()) {
    zoom = value;
    if (!scroll.clientWidth) return;
    factor = typeof zoom === "number" ? zoom : Math.max(.1, pageWidth(zoom, scroll.clientWidth, 32) / width);
    stack.style.zoom = String(factor);
    jump(anchor.page, anchor.offset);
  }
  const resize = new ResizeObserver(() => { if (typeof zoom !== "number") scale(zoom); });
  resize.observe(scroll);
  scroll.addEventListener("scroll", update, {signal, passive: true});
  scale(zoom, {...saved,page});
  let matches: Range[] = [], index = 0, previous = "";
  const clear = () => {
    CSS.highlights?.delete("results");
    CSS.highlights?.delete("active");
  };
  signal.addEventListener("abort", () => { resize.disconnect(); clear(); });
  return {
    jump, scale, position,
    word: {
      current: () => paragraphs(pages),
      async read(bytes) {
        const temp = document.createElement("div");
        temp.className = "reader pending";
        document.body.append(temp);
        try {
          return paragraphs(await renderPages(bytes, temp, signal));
        } finally {
          temp.remove();
        }
      },
    },
    find(query, direction) {
      clear();
      if (previous !== query) {
        matches = query ? searchPages(pages, query) : [];
        previous = query;
        index = 0;
      } else if (matches.length) index = (index + direction + matches.length) % matches.length;
      ui.matches(matches.length ? index+1 : 0, matches.length);
      if (!matches.length) return;
      const range = matches[index];
      if (CSS.highlights) {
        const highlight = new Highlight();
        matches.forEach(r => highlight.add(r));
        CSS.highlights.set("results", highlight);
        CSS.highlights.set("active", new Highlight(range));
      } else {
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(range);
      }
      const rect = range.getBoundingClientRect();
      scroll.scrollTop += rect.top - scroll.getBoundingClientRect().top - scroll.clientHeight / 3;
      if (rect.right > scroll.clientWidth || rect.left < 0) scroll.scrollLeft += rect.left - 40;
      // Closing the search bar can resize the viewport before the next scroll
      // event. Capture the new page now so fit-to-width anchors to this hit.
      update();
    },
  };
});
