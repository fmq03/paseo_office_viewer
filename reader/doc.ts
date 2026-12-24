import { defaultMsDocCss, type MsDocSectionGeometry } from "@file-viewer/doc";
import createDOMPurify from "dompurify";
import { showWordPages } from "./doc-pages";
import type { LegacyWord } from "./doc-worker";
import { boot, ReaderError } from "./shell";
import { runWorker } from "./worker";

declare const WORKER_DOC_SOURCE: string;

const style = document.createElement("style");
style.textContent = defaultMsDocCss() + `
  .legacy-word .msdoc-root { max-width:none }
  .legacy-word .layout-page-content { display:flex; flex-direction:column; align-items:stretch }
  .legacy-word .layout-page-content > * { flex:none }
  .legacy-word .msdoc-page-break { display:none }
  .legacy-word .msdoc-image { max-width:100% }
`;
document.head.append(style);

// A parsed document still contains untrusted text and embedded objects.
// Keep local images and typography but no navigation or resource references.
const purifier = createDOMPurify(window);
purifier.addHook("uponSanitizeAttribute", (_node, data) => {
  if (data.attrName === "src" && !/^data:image\/(png|jpeg|gif|bmp|webp|svg\+xml);base64,/i.test(data.attrValue))
    data.keepAttr = false;
  if (data.attrName === "style" && /url\s*\(|image-set\s*\(|@import|\\|\/\*/i.test(data.attrValue))
    data.keepAttr = false;
});

function pageGeometry(section?: MsDocSectionGeometry) {
  // 1 inch = 1440 twips at 96 CSS pixels per inch.
  const px = (value: number | undefined, fallback: number, min: number, max: number) =>
    value != null && value >= min * 15 && value <= max * 15 ? value / 15 : fallback;
  const width = px(section?.pageWidthTwips, 794, 200, 4096);
  const height = px(section?.pageHeightTwips, 1123, 200, 4096);
  const m = section?.marginsTwips;
  const horizontal = (twips?: number) => px(twips, Math.min(90, width / 5), 0, width * .4);
  const vertical = (twips?: number) => px(twips, Math.min(80, height / 5), 0, height * .4);
  const top = vertical(m?.top), bottom = vertical(m?.bottom);
  return {
    width, height, available: height - top - bottom,
    padding: `${top}px ${horizontal(m?.right)}px ${bottom}px ${horizontal(m?.left)}px`,
  };
}

// The renderer marks hard breaks inside a paragraph with an empty span.
// Split that paragraph into runs while preserving its character formatting.
function splitParagraph(block: HTMLElement) {
  if (!block.matches("p") || !block.querySelector(":scope > .msdoc-page-break")) return [block];
  const parts: HTMLElement[] = [];
  let part = block.cloneNode(false) as HTMLElement;
  for (const child of Array.from(block.childNodes)) {
    if (child instanceof Element && child.classList.contains("msdoc-page-break")) {
      parts.push(part);
      part = block.cloneNode(false) as HTMLElement;
    } else {
      part.append(child);
    }
  }
  parts.push(part);
  return parts;
}

async function renderPages(bytes: Uint8Array, signal: AbortSignal) {
  const signature = [0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1];
  if (!signature.every((b,i) => bytes[i] === b))
    throw new ReaderError("请使用 Word 97–2003 二进制 DOC 文件，暂不支持改名的 HTML、RTF 或 DOCX");
  const result = await runWorker<LegacyWord>(WORKER_DOC_SOURCE, bytes, signal, "DOC");
  signal.throwIfAborted();
  const root = purifier.sanitize(result.html, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: ["section","div","p","span","br","table","tbody","tr","td","colgroup","col","ul","li","img"],
    ALLOWED_ATTR: ["class","style","rowspan","colspan","span","alt","src","width","height"],
    ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
  });
  if (!root?.childElementCount) throw new ReaderError("没有读到可显示的 DOC 正文");
  const stage = document.createElement("div");
  stage.className = "reader pending legacy-word";
  const sections = new Map(result.sections?.map(s => [s.blockIndex, s.section]));
  const sheets: HTMLElement[] = [];
  let geometry = pageGeometry(sections.get(0));
  function sheet(size: ReturnType<typeof pageGeometry>) {
    const page = document.createElement("div");
    page.className = "layout-page msdoc-root";
    page.style.width = size.width + "px";
    page.style.minHeight = size.height + "px";
    page.style.padding = result.positioned ? "0" : size.padding;
    const body = document.createElement("div");
    body.className = "layout-page-content";
    page.append(body);
    return {page, body};
  }
  let current = sheet(geometry);
  const blocks: {element: HTMLElement; pageBreak: boolean; geometry: ReturnType<typeof pageGeometry>}[] = [];
  stage.append(current.page);
  for (const [index, block] of Array.from(root.children).entries()) {
    const section = sections.get(index);
    const newSection = index > 0 && !!section && section.breakKind !== 0;
    if (newSection) {
      geometry = pageGeometry(section);
      current = sheet(geometry);
      stage.append(current.page);
    }
    const parts = splitParagraph(block as HTMLElement);
    for (const [i, element] of parts.entries()) {
      current.body.append(element);
      blocks.push({element, pageBreak: newSection || i > 0 || element.style.breakBefore === "page", geometry});
    }
  }
  document.body.append(stage);
  try {
    await Promise.all(Array.from(stage.querySelectorAll("img"), image => image.decode().catch(() => {
      image.alt = "［图片无法显示］";
    })));
    signal.throwIfAborted();
    // Measure once, then redistribute without repeatedly forcing layout.
    // Long tables stay intact, growing the paper rather than losing rows.
    const heights = blocks.map(({element}) => {
      const css = getComputedStyle(element);
      return element.getBoundingClientRect().height + parseFloat(css.marginTop) + parseFloat(css.marginBottom);
    });
    let used = 0;
    for (const [i, {element, pageBreak, geometry: size}] of blocks.entries()) {
      if (!i || pageBreak || used + heights[i] > size.available) {
        if (sheets.length >= 5000) throw new ReaderError("DOC 页数超过 5000，请拆分后重试");
        current = sheet(size);
        sheets.push(current.page);
        used = 0;
      }
      current.body.append(element);
      used += heights[i];
    }
    return sheets;
  } finally {
    stage.remove();
  }
}

function paragraphs(pages: HTMLElement[]) {
  return pages.flatMap((page, i) =>
    Array.from(page.querySelectorAll(".msdoc-paragraph"))
      .map(p => ({page: i + 1, text: p.textContent?.trim() || ""}))
      .filter(p => p.text));
}

boot("DOC", async (bytes, ui, saved) => {
  const pages = await renderPages(bytes, ui.signal);
  ui.notice("旧版 DOC 按正文重新分页，页码、页眉页脚和浮动对象请对照原稿");
  return {
    ...showWordPages(pages, ui, saved, "legacy-word"),
    word: {
      format: "doc",
      current: () => paragraphs(pages),
      async read(previous) { return paragraphs(await renderPages(previous, ui.signal)); },
    },
  };
});
