import DOMPurify from "dompurify";
import { boot, ReaderError } from "./shell";
import { createDeck, deckControls } from "./ppt-deck";
import type { PptDeck } from "./ppt-worker";
import { runWorker } from "./worker";

declare const WORKER_PPT_SOURCE: string;

// The renderer frequently emits one <text> per CJK character. Chromium
// inserts a newline between them on copy, including in review quotations.
// Use positioned spans in a single SVG text block for each horizontal line.
function joinLineRuns(svg: SVGSVGElement) {
  for (const line of svg.querySelectorAll("[data-ppt-line]")) {
    if (line.children.length < 2 || line.querySelector("[writing-mode],[direction]")) continue;
    const runs = Array.from(line.children);
    if (runs.some(run => run.localName !== "text")) continue;
    const text = document.createElementNS(svg.namespaceURI, "text");
    for (let i = 0; i < runs.length;) {
      const run = runs[i];
      const span = document.createElementNS(svg.namespaceURI, "tspan");
      const attrs = Array.from(run.attributes);
      for (const attr of attrs) span.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
      // Merge adjacent full-width Han glyphs only at regular spacing.
      // This keeps a sentence within the review anchor rectangle limit.
      const start = i++;
      const advance = Number(run.getAttribute("font-size"));
      if (/^\p{Script=Han}$/u.test(run.textContent ?? "") && advance > 0) {
        while (i < runs.length && /^\p{Script=Han}$/u.test(runs[i].textContent ?? "") &&
            Math.abs(Number(runs[i].getAttribute("x")) - Number(runs[i-1].getAttribute("x")) - advance) < .05 &&
            runs[i].attributes.length === attrs.length &&
            attrs.every(a => a.name === "x" || runs[i].getAttribute(a.name) === a.value)) i++;
      }
      span.textContent = runs.slice(start, i).map(r => r.textContent).join("");
      text.append(span);
    }
    line.replaceChildren(text);
  }
}

function staticSlide(markup: string) {
  const fragment = DOMPurify.sanitize(markup, {
    USE_PROFILES: {svg: true, svgFilters: true},
    ADD_TAGS: ["use"],
    FORBID_TAGS: ["a", "style", "foreignObject", "feImage", "animate", "set"],
    FORBID_ATTR: ["style", "tabindex"],
    RETURN_DOM_FRAGMENT: true,
  });
  const svg = fragment?.firstElementChild;
  if (!(svg instanceof SVGSVGElement)) throw new ReaderError("PPT 幻灯片无法显示");
  // Retain embedded images and references to the renderer's own definitions.
  for (const element of svg.querySelectorAll("[*|href]")) {
    for (const attr of Array.from(element.attributes)) {
      if (attr.localName !== "href") continue;
      const valid = element.localName === "image" ?
        /^data:image\/(?:png|jpeg|gif|bmp|webp|svg\+xml);base64,/i : /^#ppt-[\w-]+$/;
      if (!valid.test(attr.value)) element.removeAttributeNode(attr);
    }
  }
  joinLineRuns(svg);
  const slide = document.createElement("div");
  slide.className = "slide";
  slide.append(svg);
  return slide;
}

boot("PPT", async (bytes, ui, saved) => {
  const {node, signal} = ui;
  const model = await runWorker<PptDeck>(WORKER_PPT_SOURCE, bytes, signal, "PPT");
  const deck = createDeck(node);
  const scaleBox = document.createElement("div");
  scaleBox.className = "ppt-legacy";
  const content = document.createElement("div");
  content.style.width = model.width + "px";
  const slides = [];
  for (const markup of model.slides) {
    signal.throwIfAborted();
    const slide = staticSlide(markup);
    slide.style.height = model.height + "px";
    slides.push(slide);
    content.append(slide);
    if (slides.length % 10 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
  signal.throwIfAborted();
  scaleBox.append(content);
  deck.stage.append(scaleBox);
  if (model.incomplete) ui.notice("部分 PPT 内容可能无法还原，请对照原件核实");
  return deckControls(ui, saved, deck, {content, scaleBox}, slides);
});
