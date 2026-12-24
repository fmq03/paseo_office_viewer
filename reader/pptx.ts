import { PptxViewer } from "@file-viewer/pptx";
import { checkArchive } from "./archive";
import { boot, ReaderError } from "./shell";
import { createDeck, deckControls } from "./ppt-deck";

declare const WORKER_PPTX_SOURCE: string;

boot("PPTX", async (bytes, ui, saved) => {
  checkArchive(bytes, "pptx");
  const { node, signal } = ui;
  const deck = createDeck(node);

  // HtmlFrame has an opaque origin. Use a self-contained classic Worker
  // instead of the package's module Worker or a remote asset location.
  const url = URL.createObjectURL(new Blob([WORKER_PPTX_SOURCE], {type: "text/javascript"}));
  let viewer: PptxViewer;
  try {
    viewer = await PptxViewer.open(bytes.slice().buffer, deck.stage, {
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
  const { content } = viewer;
  const slides = Array.from(content.querySelectorAll<HTMLElement>(":scope > .slide"));
  if (!slides.length || slides.length !== viewer.slideCount || content.querySelector(".flyfish-pptx-slide-error"))
    throw new ReaderError("部分幻灯片无法显示，请检查 PPTX 或导出 PDF 后查看");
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

  return deckControls(ui, saved, deck, viewer, slides);
});
