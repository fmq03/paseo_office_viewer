import { pageWidth, type Controls, type Position, type Surface } from "./shell";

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

export function showWordPages(pages: HTMLElement[], ui: Surface, saved: Position, className: string): Controls {
  const {node, signal} = ui;
  const scroll = document.createElement("div");
  scroll.className = "word-scroll";
  const stack = document.createElement("div");
  stack.className = className + " word-pages";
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
}
