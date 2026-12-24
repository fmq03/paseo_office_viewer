import { DocxEditor } from "@eigenpal/docx-editor-react";
import { setGoogleFontsEnabled } from "@eigenpal/docx-editor-core";
import "@eigenpal/docx-editor-react/styles.css";
import { createRoot } from "react-dom/client";
import { checkArchive } from "./archive";
import { renderAllPagesNow } from "@eigenpal/docx-editor-core/layout-painter";
import { boot, ReaderError } from "./shell";
import { showWordPages } from "./doc-pages";
setGoogleFontsEnabled(false);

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
  return {
    ...showWordPages(pages, ui, saved, "ep-root"),
    word: {
      format: "docx",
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
  };
});
