import "@eigenpal/docx-editor-react/styles.css";
import { boot, pageWidth } from "./shell";
import { afterPaint, showWordPages } from "./doc-pages";
import { getEmbeddedFontFamilies } from "@eigenpal/docx-editor-core/utils";
import { paginateWord, parseWord, wordPages } from "./docx-layout";
import { runWorker, WorkerTimeout } from "./worker";

declare const WORKER_DOCX_SOURCE: string;

type WordDocument = Awaited<ReturnType<typeof parseWord>>;

// Cap the provisional layout at the beginning of the document. Use the
// parsed nodes so embedded objects, styles and lists retain their context.
function opening(doc: WordDocument): WordDocument | undefined {
  const body = doc.package.document;
  const content: typeof body.content = [];
  let budget = 48, breaks = 0, chars = 6000;
  blocks: for (const block of body.content) {
    if (!budget) break;
    if (block.type === "table" && block.rows.length > budget) {
      content.push({...block, rows: block.rows.slice(0, budget)});
      break;
    }
    if (block.type === "paragraph") {
      if (block.formatting?.pageBreakBefore && ++breaks === 3) break;
      // A single paragraph can span many pages even without hard breaks.
      for (const [i, run] of block.content.entries()) {
        if (run.type !== "run") continue;
        for (const [j, part] of run.content.entries()) {
          if (part.type !== "text") continue;
          if (part.text.length > chars) {
            const text = part.text.slice(0, chars).replace(/[\uD800-\uDBFF]$/, "");
            const tail = {...run, content: [...run.content.slice(0, j), {...part, text}]};
            content.push({...block, content: [...block.content.slice(0, i), tail]});
            break blocks;
          }
          chars -= part.text.length;
        }
      }
    }
    budget -= block.type === "table" ? Math.max(1, block.rows.length) : 1;
    content.push(block);
  }
  if (content.length === body.content.length && content.at(-1) === body.content.at(-1)) return;
  return {...doc, package: {...doc.package, document: {...body, content}}};
}

async function layout(doc: WordDocument, large: boolean, signal: AbortSignal) {
  if (large && typeof OffscreenCanvas !== "undefined" && !getEmbeddedFontFamilies(doc.package.fontTable).size) {
    // Parsed runs already contain the images needed for layout. Keep the ZIP
    // and the spare media archive out of the cross-thread copy.
    const input = {package: {...doc.package, media: undefined}};
    try {
      const result = await runWorker<ReturnType<typeof paginateWord>>(
        WORKER_DOCX_SOURCE, input, signal, "Word", "排版");
      signal.throwIfAborted();
      return wordPages(doc, result);
    } catch (error) {
      // Some webviews prohibit workers or cannot measure on OffscreenCanvas.
      signal.throwIfAborted();
      if (error instanceof WorkerTimeout) throw error;
    }
  }
  return wordPages(doc, paginateWord(doc));
}

function preview(doc: WordDocument) {
  const scroll = document.createElement("div");
  scroll.className = "word-preview word-scroll";
  const stack = document.createElement("div");
  stack.className = "ep-root word-pages";
  const first = wordPages(doc, paginateWord(doc)).slice(0, 2);
  for (const source of first) {
    const page = source.paint();
    // PAGE / NUMPAGES are provisional until the entire document is laid out.
    page.querySelectorAll(".layout-page-header,.layout-page-footer").forEach(el => el.remove());
    stack.append(page);
  }
  scroll.append(stack);
  document.body.append(scroll);
  const width = Math.max(...first.map(p => p.width));
  stack.style.zoom = String(Math.max(.1, pageWidth("auto", scroll.clientWidth, 32) / width));
  return scroll;
}

boot("DOCX", async (bytes, ui, saved) => {
  const {signal} = ui;
  const doc = await parseWord(bytes);
  signal.throwIfAborted();
  ui.progress("layout");
  await afterPaint(signal);
  // A refresh must keep the last good view until its replacement succeeds.
  const start = opening(doc);
  let early: HTMLElement | undefined;
  try {
    if (start && !document.querySelector(".reader:not(.pending)")) {
      // A cut through a complex structure may not be independently renderable.
      try { early = preview(start); } catch { /* Fall through to full layout. */ }
      if (early) {
        ui.progress("preview");
        await afterPaint(signal);
      }
    }
    const pages = await layout(doc, !!start, signal);
    signal.throwIfAborted();
    const controls = showWordPages(pages, ui, saved, "docx", async old => {
      const previous = await parseWord(old);
      signal.throwIfAborted();
      return layout(previous, !!opening(previous), signal);
    });
    if (early?.scrollTop) {
      const scroller = ui.node.querySelector<HTMLElement>(".word-scroll")!;
      scroller.scrollTop = early.scrollTop;
      scroller.dispatchEvent(new Event("scroll"));
    }
    return controls;
  } finally {
    early?.remove();
  }
});
