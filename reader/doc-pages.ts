import { pageWidth, type Controls, type Position, type Surface } from "./shell";
import type { WordText } from "./compare";

export type WordPage = { width: number; height: number; paint(): HTMLElement };

// Give the browser a paint opportunity between phases. Hidden file tabs may
// have no animation frames, so also allow a timer to resume their work.
export async function afterPaint(signal: AbortSignal) {
  await new Promise<void>(resolve => {
    const finish = () => { clearTimeout(timer); cancelAnimationFrame(frame); resolve(); };
    const frame = requestAnimationFrame(() => setTimeout(finish, 0));
    const timer = setTimeout(finish, 100);
  });
  signal.throwIfAborted();
}

type Format = WordText["format"];
type PageText = {text: string; paragraphs: string[]};
function textIndex(sources: WordPage[], format: Format, mounted: Map<number, HTMLElement>) {
  const selector = format === "docx" ? ".layout-page-content .layout-paragraph" : ".msdoc-paragraph";
  const cache: PageText[] = [];
  // Build this only for search or comparison. A detached page lives for one
  // iteration. No off-screen Ranges, images or text nodes enter the index.
  async function read(signal: AbortSignal) {
    let start = performance.now();
    while (cache.length < sources.length) {
      signal.throwIfAborted();
      const i = cache.length;
      const el = mounted.get(i) ?? sources[i].paint();
      cache.push({
        text: el.textContent ?? "",
        paragraphs: Array.from(el.querySelectorAll(selector), p => p.textContent?.trim() || "").filter(Boolean),
      });
      if (performance.now() - start > 7 && cache.length < sources.length) {
        await new Promise(resolve => setTimeout(resolve, 0));
        start = performance.now();
      }
    }
    return cache;
  }
  return {
    read,
    async paragraphs(signal: AbortSignal) {
      return (await read(signal)).flatMap((p,i) => p.paragraphs.map(text => ({page: i+1, text})));
    },
  };
}

// Keep a cumulative count per page. A search for one common character must
// not retain an object (or worse, a Range) for every hit in the document.
async function searchPages(pages: PageText[], query: string, signal: AbortSignal) {
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  const starts = [];
  let total = 0, start = performance.now();
  for (const page of pages) {
    signal.throwIfAborted();
    starts.push(total);
    total += page.text.match(pattern)?.length ?? 0;
    if (performance.now() - start > 7) {
      await new Promise(resolve => setTimeout(resolve, 0));
      start = performance.now();
    }
  }
  return {pattern, starts, total, query};
}

// Translate offsets back into live text nodes, including hits across runs.
function* ranges(page: HTMLElement, pattern: RegExp) {
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode(), offset = 0;
  function locate(pos: number, end: boolean) {
    while (node) {
      const next = offset + (node.nodeValue?.length ?? 0);
      if (pos < next || (end && pos === next)) return node;
      offset = next;
      node = walker.nextNode();
    }
  }
  for (const match of (page.textContent ?? "").matchAll(pattern)) {
    const start = match.index, end = start + match[0].length;
    const range = new Range();
    const first = locate(start, false);
    if (!first) break;
    range.setStart(first, start - offset);
    const last = locate(end, true);
    if (!last) break;
    range.setEnd(last, end - offset);
    yield range;
  }
}

export function showWordPages(sources: WordPage[], ui: Surface, saved: Position, format: Format,
    readOld: (bytes: Uint8Array) => Promise<WordPage[]>): Controls {
  const {node, signal} = ui;
  const scroll = document.createElement("div");
  scroll.className = "word-scroll";
  const stack = document.createElement("div");
  stack.className = (format === "docx" ? "ep-root" : "legacy-word") + " word-pages";
  const mounted = new Map<number, HTMLElement>();
  const text = textIndex(sources, format, mounted);
  // Keep the paper geometry and the absolute page index used by annotations.
  const blanks = sources.map(({width,height}) => {
    const blank = document.createElement("div");
    blank.className = "layout-page";
    blank.style.width = width + "px";
    blank.style.height = height + "px";
    return blank;
  });
  const pages: HTMLElement[] = blanks.slice();
  stack.append(...pages);
  scroll.append(stack);
  node.append(scroll);
  const width = sources.reduce((w, p) => Math.max(w, p.width), 1);
  let zoom = saved.zoom, factor = 1, page = Math.min(saved.page, pages.length);
  let matches: Awaited<ReturnType<typeof searchPages>> | undefined;
  let index = 0;
  function highlight() {
    CSS.highlights?.delete("results");
    CSS.highlights?.delete("active");
    if (!matches?.total) return;
    const visible = CSS.highlights && new Highlight();
    let active: Range | undefined;
    for (const [i, el] of mounted) {
      let ordinal = matches.starts[i];
      if (ordinal === (matches.starts[i + 1] ?? matches.total)) continue;
      for (const range of ranges(el, matches.pattern)) {
        visible?.add(range);
        if (ordinal++ === index) active = range;
      }
    }
    if (visible) {
      CSS.highlights.set("results", visible);
      if (active) CSS.highlights.set("active", new Highlight(active));
    }
    return active;
  }
  function pageAt(y: number) {
    let lo = 0, hi = pages.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (pages[mid].getBoundingClientRect().bottom > y) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }
  function mount(i: number) {
    if (mounted.has(i)) return;
    const el = sources[i].paint();
    pages[i].replaceWith(el);
    pages[i] = el;
    mounted.set(i, el);
  }
  function update() {
    const {top, bottom} = scroll.getBoundingClientRect();
    const y = top + Math.min(scroll.clientHeight * .35, pages[0].getBoundingClientRect().height * .5);
    page = pageAt(y) + 1;
    const from = pages.length < 8 ? 0 : Math.max(0, pageAt(top) - 2);
    const to = pages.length < 8 ? pages.length - 1 : Math.min(pages.length - 1, pageAt(bottom) + 2);
    let changed = false;
    const selection = getSelection();
    for (const [i, el] of mounted) {
      if (i >= from && i <= to) continue;
      if (selection && !selection.isCollapsed && selection.containsNode(el, true)) continue;
      el.replaceWith(blanks[i]);
      pages[i] = blanks[i];
      mounted.delete(i);
      changed = true;
    }
    for (let i = from; i <= to; i++) {
      if (mounted.has(i)) continue;
      mount(i);
      changed = true;
    }
    if (changed && matches?.total) highlight();
    ui.update(page, pages.length, factor, zoom === "fit");
  }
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
  const resize = new ResizeObserver(() => { if (typeof zoom !== "number") scale(zoom); else update(); });
  resize.observe(scroll);
  scroll.addEventListener("scroll", update, {signal, passive: true});
  scale(zoom, {...saved,page});
  let search: AbortController | undefined;
  signal.addEventListener("abort", () => {
    search?.abort();
    resize.disconnect();
    mounted.clear();
    CSS.highlights?.delete("results");
    CSS.highlights?.delete("active");
  });
  return {
    jump, scale, position,
    word: {
      format, current: text.paragraphs,
      async read(bytes) {
        return textIndex(await readOld(bytes), format, new Map()).paragraphs(signal);
      },
    },
    async find(query, direction) {
      search?.abort();
      if (matches?.query !== query) {
        matches = undefined;
        highlight();
        index = 0;
        if (query) {
          ui.searching();
          const job = search = new AbortController();
          try {
            const all = await text.read(job.signal);
            const results = await searchPages(all, query, job.signal);
            if (job.signal.aborted) return;
            matches = results;
          } catch {
            if (!job.signal.aborted) {
              ui.matches(0, 0);
              ui.notice("全文查找失败，请重新打开文档");
            }
            return;
          }
        }
      } else if (matches.total) index = (index + direction + matches.total) % matches.total;
      ui.matches(matches?.total ? index+1 : 0, matches?.total ?? 0);
      if (!matches?.total) return;
      mount(matches.starts.findLastIndex(start => start <= index));
      const range = highlight();
      if (!range) return;
      if (!CSS.highlights) {
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(range);
      }
      const rect = range.getBoundingClientRect();
      scroll.scrollTop += rect.top - scroll.getBoundingClientRect().top - scroll.clientHeight / 3;
      if (rect.right > scroll.clientWidth || rect.left < 0) scroll.scrollLeft += rect.left - 40;
      // Closing the search bar can resize the viewport before the next scroll.
      update();
    },
  };
}
