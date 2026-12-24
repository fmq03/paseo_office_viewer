import { parseMsDoc, renderMsDoc, type MsDocParseResult } from "@file-viewer/doc";

export type LegacyWord = {
  html: string;
  sections: MsDocParseResult["pageSections"];
  positioned: boolean;
};

// Transfer only the rendered body and page geometry. In particular, keep
// embedded files, binary streams and the full parse tree out of the UI.
self.onmessage = ({data: bytes}: MessageEvent<Uint8Array>) => {
  try {
    const parsed = parseMsDoc(bytes, {includePageGeometry: true, maxPictureBytes: 8 * 1024 * 1024});
    if (parsed.meta.counts.paragraphs > 40_000 || parsed.meta.counts.assets > 4096) {
      self.postMessage({error: "DOC 段落或图片过多，请精简后重试"});
      return;
    }
    const rendered = renderMsDoc(parsed, {
      externalLinkPolicy: "block", externalResourcePolicy: "block", reviewMode: "final",
    });
    if (rendered.html.length > 48 * 1024 * 1024) {
      self.postMessage({error: "DOC 排版结果过大，请精简图片后重试"});
      return;
    }
    // A single formatted paragraph can expand into many spans or breaks.
    // Bound the main thread's work before parsing the markup into a DOM.
    let count = 0;
    const tags = /<[a-z]/gi;
    while (tags.test(rendered.html)) {
      if (++count > 200_000) {
        self.postMessage({error: "DOC 排版内容过多，请拆分后重试"});
        return;
      }
    }
    const data: LegacyWord = {
      html: rendered.html, sections: parsed.pageSections, positioned: !!rendered.layoutPages?.length,
    };
    self.postMessage({data});
  } catch (error) {
    self.postMessage({error: error instanceof Error && /encrypt/i.test(error.message)
      ? "暂不支持加密 DOC，请使用未加密副本"
      : "无法读取 DOC，请确认是完整的 Word 97–2003 文档"});
  }
};
