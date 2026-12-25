import { getCanvasContext } from "@eigenpal/docx-editor-core/layout-bridge";
import type { Document as WordDocument } from "@eigenpal/docx-editor-core/types/document";
import { paginateWord } from "./docx-layout";

self.onmessage = ({data}: MessageEvent<WordDocument>) => {
  try {
    // EigenPal 1.9 creates its cached text measurement canvas via document.
    // Adapt only that call, leaving all other code in a DOM-free worker.
    Object.assign(self, {document: {
      createElement(tag: string) {
        if (tag !== "canvas") throw Error("Unsupported layout element");
        return new OffscreenCanvas(300, 150);
      },
    }});
    try { getCanvasContext(); }
    finally { Reflect.deleteProperty(self, "document"); }
    self.postMessage({data: paginateWord(data)});
  } catch {
    self.postMessage({error: "无法使用后台排版"});
  }
};
