import { AnnotationMode, getDocument, PDFWorker } from "pdfjs-dist";
import { EventBus, FindState, PDFViewer, PDFLinkService, PDFFindController } from "pdfjs-dist/web/pdf_viewer.mjs";
import "pdfjs-dist/web/pdf_viewer.css";
import { boot, pageWidth, ReaderError } from "./shell";

declare const PDF_RESOURCES: Record<string,string>;
declare const WORKER_SOURCE: string;
const asset = (key: string) => Uint8Array.from(atob(PDF_RESOURCES[key]), c => c.charCodeAt(0));
class CMaps {
  async fetch({ name }: {name: string}) {
    return { cMapData: asset(name + ".bcmap"), isCompressed: true };
  }
}
class Fonts {
  async fetch({filename}: {filename: string}) { return asset(filename); }
}

boot("PDF", async (bytes, ui, saved) => {
  const { signal, node } = ui;
  const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "text/javascript" }));
  const port = new Worker(url);
  // PDF.js 4.10 types infer only the default null, but runtime accepts a Worker port.
  // @ts-expect-error Type declarations omit Worker ports.
  const worker = new PDFWorker({ port });
  const task = getDocument({
    data: bytes, worker, useWorkerFetch: false, isEvalSupported: false,
    CMapReaderFactory: CMaps, StandardFontDataFactory: Fonts, enableXfa: false,
    maxImageSize: 48_000_000,
  });
  signal.addEventListener("abort", () => {
    void task.destroy().finally(() => {
      worker.destroy(); port.terminate(); URL.revokeObjectURL(url);
    });
  });
  const pdf = await Promise.race([
    task.promise,
    new Promise<never>((_, reject) => {
      port.onerror = () => reject(new ReaderError("无法启动 PDF Worker，请检查客户端版本"));
      task.onPassword = () => reject(new ReaderError("PDF 已加密，请先在本地解锁副本"));
    }),
  ]);
  signal.throwIfAborted();
  const eventBus = new EventBus();
  const linkService = new PDFLinkService({ eventBus });
  const findController = new PDFFindController({ linkService, eventBus });
  const container = document.createElement("div");
  container.className = "pdf-scroll";
  const pages = document.createElement("div");
  pages.className = "pdfViewer";
  container.append(pages);
  node.append(container);
  const viewer = new PDFViewer({
    container, viewer: pages, eventBus, linkService, findController, ...{ abortSignal: signal },
    annotationMode: AnnotationMode.DISABLE, maxCanvasPixels: 12_000_000,
    removePageBorders: true,
  });
  signal.addEventListener("abort", () => viewer.setDocument(null!));
  linkService.setViewer(viewer);
  linkService.setDocument(pdf);
  let zoom = saved.zoom;
  const update = () => {
    ui.update(viewer.currentPageNumber, pdf.numPages, viewer.currentScale, zoom === "fit");
  };
  function scale(value: typeof zoom) {
    zoom = value;
    if (typeof value === "number") viewer.currentScale = value;
    else if (container.clientWidth) {
      const width = pageWidth(value, container.clientWidth);
      if (width === container.clientWidth) viewer.currentScaleValue = "page-width";
      else {
        const view = viewer.getPageView(viewer.currentPageNumber - 1);
        viewer.currentScale = width / view.width * view.scale;
      }
    }
    update();
  }
  const resize = new ResizeObserver(() => { if (typeof zoom !== "number") scale(zoom); });
  signal.addEventListener("abort", () => resize.disconnect());
  eventBus.on("pagechanging", update);
  eventBus.on("scalechanging", update);
  for (const type of ["updatefindmatchescount","updatefindcontrolstate"]) {
    eventBus.on(type, ({ state, matchesCount }: {state?: number; matchesCount: {current:number;total:number}}) => {
      // PDF.js includes the previous query's counts until it has indexed the new text.
      if (state === FindState.PENDING) return ui.matches(0, 0);
      ui.matches(matchesCount.current, matchesCount.total);
    });
  }
  let lastCheck = 0;
  eventBus.on("pagechanging", checkText);
  function checkText() {
    const n = viewer.currentPageNumber;
    if (lastCheck === n) return;
    lastCheck = n;
    void pdf.getPage(n).then(p => p.getTextContent()).then(text => {
      if (n === lastCheck && !signal.aborted)
        ui.notice(text.items.some(i => "str" in i && i.str.trim()) ? "" : "本页没有可选文字，扫描件暂不支持 OCR");
    }).catch(() => {});
  }
  await new Promise<void>((resolve,reject) => {
    eventBus.on("pagesinit", () => {
      scale(zoom);
      resize.observe(container);
      viewer.currentPageNumber = Math.min(pdf.numPages, saved.page);
      const page = viewer.getPageView(viewer.currentPageNumber - 1).div;
      container.scrollTop += saved.offset * page.clientHeight;
      checkText();
      update();
    });
    eventBus.on("pagerendered", ({error}: {error: unknown}) => error ? reject(error) : resolve());
    signal.addEventListener("abort", () => reject(signal.reason));
    viewer.setDocument(pdf);
  });
  return {
    position() {
      const page = viewer.currentPageNumber;
      const div = viewer.getPageView(page - 1).div;
      return { zoom, page, offset: (container.scrollTop - div.offsetTop) / div.clientHeight };
    },
    jump(page) { viewer.currentPageNumber = page; },
    scale,
    find(query, direction) {
      if (!query) {
        eventBus.dispatch("findbarclose", { source: container });
        return;
      }
      eventBus.dispatch("find", {
        source: container, query, type: direction ? "again" : "",
        caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: direction < 0,
      });
    },
  };
});
