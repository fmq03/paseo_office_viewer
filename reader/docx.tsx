import { DocxEditor } from "@eigenpal/docx-editor-react";
import { setGoogleFontsEnabled } from "@eigenpal/docx-editor-core";
import "@eigenpal/docx-editor-react/styles.css";
import { createRoot } from "react-dom/client";
import { Unzip, UnzipInflate, unzipSync } from "fflate";
import { boot, ReaderError } from "./shell";
setGoogleFontsEnabled(false);

// Check both the declared and actual inflated lengths before invoking EigenPal.
function checkArchive(bytes: Uint8Array) {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf)
    throw new ReaderError("文件可能已加密或是旧版 DOC，请用未加密的 DOCX 副本");
  let total = 0, declared = 0, entries = 0;
  const limit = 96 * 1024 * 1024;
  const tooLarge = () => new ReaderError("DOCX 解压后超过 96 MiB 或文件项过多，请精简后重试");
  const directory = new Map<string, number>();
  // Check the central directory without allocating uncompressed entries. It can
  // disagree with the local headers, or still be missing during a file rewrite.
  unzipSync(bytes, {filter(file) {
    declared += file.originalSize;
    if (directory.size >= 4096 || declared > limit) throw tooLarge();
    if (directory.has(file.name)) throw new ReaderError("DOCX 包含重复文件项，请检查文件");
    directory.set(file.name, file.originalSize);
    return false;
  }});
  if (!directory.has("word/document.xml")) throw new ReaderError("DOCX 缺少正文，请检查文件是否完整");
  const unzip = new Unzip(file => {
    const expected = directory.get(file.name);
    if (expected === undefined || ++entries > 4096) throw Error("Invalid ZIP directory");
    if (file.name.endsWith("vbaProject.bin")) throw new ReaderError("不支持包含宏的 Word 文档");
    let size = 0;
    file.ondata = (err, chunk, final) => {
      if (err) throw err;
      total += chunk.byteLength;
      size += chunk.byteLength;
      if (total > limit) throw tooLarge();
      if (size > expected || (final && size !== expected)) throw Error("Invalid ZIP length");
      if (final) directory.delete(file.name);
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += 8192)
    unzip.push(bytes.subarray(i, i + 8192), i + 8192 >= bytes.length);
  if (directory.size) throw new ReaderError("DOCX 不完整，请等待写入完成后重试");
}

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

boot("DOCX", async (bytes, ui, saved) => {
  checkArchive(bytes);
  const {node, signal} = ui;
  const stage = document.createElement("div");
  stage.style.height = "100%";
  node.append(stage);
  const pages = await new Promise<HTMLElement[]>((resolve, reject) => {
    const root = createRoot(stage, { onUncaughtError: reject });
    signal.addEventListener("abort", () => { root.unmount(); reject(signal.reason); });
    const observer = new MutationObserver(() => {
      if (!stage.querySelector(".layout-page")) return;
      observer.disconnect();
      requestAnimationFrame(() => {
        if (signal.aborted) return;
        // Snapshot the painted pages without the editor event handlers or hidden editable model.
        const result = Array.from(stage.querySelectorAll(".layout-page"), p => p.cloneNode(true) as HTMLElement);
        if (result.length) resolve(result);
        else reject(Error("layout"));
        root.unmount();
        stage.remove();
      });
    });
    observer.observe(stage, { subtree: true, childList: true });
    signal.addEventListener("abort", () => observer.disconnect());
    root.render(<DocxEditor documentBuffer={bytes} readOnly mode="viewing" colorMode="light"
      showToolbar={false} showFileOpen={false} showRuler={false} showHelpMenu={false}
      showZoomControl={false} showOutlineButton={false} documentNameEditable={false}
      disableFindReplaceShortcuts onError={reject} />);
  });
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
    let i = pages.findIndex(p => p.getBoundingClientRect().bottom > y);
    page = i < 0 ? pages.length : i + 1;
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
    factor = zoom === "fit" ? Math.max(.1, (scroll.clientWidth - 32) / width) : zoom;
    stack.style.zoom = String(factor);
    jump(anchor.page, anchor.offset);
  }
  const resize = new ResizeObserver(() => { if (zoom === "fit") scale(zoom); });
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
    },
  };
});
