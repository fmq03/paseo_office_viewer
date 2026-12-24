import { createCanvasTextMeasurer, parsePpt, PptError, renderSlide } from "@file-viewer/ppt";
import { maxSize } from "../shared/transfer";

export interface PptDeck {
  width: number;
  height: number;
  slides: string[];
  incomplete: boolean;
}

// Keep compound-file parsing, layout and static rendering off the UI thread.
// No playback runtime, password, embedded application or remote asset resolver.
function render(bytes: Uint8Array): PptDeck {
  const model = parsePpt(bytes, {limits: {
    maxFileBytes: maxSize, maxStreamBytes: maxSize, maxAssetBytes: maxSize,
    maxSlides: 1000, maxShapes: 50_000, maxRecords: 400_000, maxTextLength: 4 * 1024 * 1024,
  }});
  const {width, height} = model.size;
  if (!model.slides.length) throw new PptError("EMPTY", "No slides");
  if (width > 16384 || height > 16384) throw new PptError("LIMIT_SIZE", "Slide size");
  const textMeasurer = createCanvasTextMeasurer();
  if (!textMeasurer) throw new PptError("NO_CANVAS", "Canvas unavailable");
  let remaining = 96 * 1024 * 1024;
  let incomplete = false;
  const slides = model.slides.map((_, index) => {
    const {html, warnings} = renderSlide(model, index, {
      textOutput: "svg", textLayout: "measured", mediaControls: false, textMeasurer,
    });
    remaining -= html.length;
    if (remaining < 0) throw new PptError("LIMIT_OUTPUT", "SVG limit");
    if (warnings.some(w => w.severity === "error" || /UNSUPPORTED|MISSING|NO_DRAWING/.test(w.code)))
      incomplete = true;
    return html;
  });
  return {width, height, slides, incomplete};
}

self.onmessage = ({data}: MessageEvent<Uint8Array>) => {
  try {
    self.postMessage({data: render(data)});
  } catch (error) {
    const code = error instanceof PptError ? error.code : "";
    self.postMessage({error:
      code.startsWith("LIMIT") || code.endsWith("_LIMIT") ? "PPT 内容过多，请拆分后重试" :
      code.startsWith("ENCRYPT") ? "无法预览加密 PPT，请使用未加密副本" :
      code === "NO_CANVAS" ? "浏览器不支持 PPT 文字排版，请升级浏览器或导出 PDF" :
      code === "UNSUPPORTED_PPTX" ? "文件内容为压缩包，请检查是否应使用 .pptx 扩展名" :
      "无法读取 PPT，请检查文件是否为完整的 PowerPoint 97–2003 演示文稿"});
  }
};
