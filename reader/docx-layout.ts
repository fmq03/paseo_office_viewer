import { parseDocx } from "@eigenpal/docx-editor-core/docx/parser";
import { computeLayout } from "@eigenpal/docx-editor-core/editor";
import {
  getCachedParagraphMeasure, getColumns, getMargins, getPageSize, measureBlocksWithFloats,
  measureParagraph, measureTableBlock, resolveHeaderFooter, setCachedParagraphMeasure,
  type MeasureBlockFn,
} from "@eigenpal/docx-editor-core/layout-bridge";
import { DEFAULT_TEXTBOX_MARGINS, DEFAULT_TEXTBOX_WIDTH } from "@eigenpal/docx-editor-core/layout-engine";
import { buildBlockLookup, renderPage } from "@eigenpal/docx-editor-core/layout-painter";
import {
  createDocumentContextPlugin, createDocumentStylesPlugin, ensureParaIdsInState, toProseDoc,
} from "@eigenpal/docx-editor-core/prosemirror";
import type { Document as WordDocument } from "@eigenpal/docx-editor-core/types/document";
import { setGoogleFontsEnabled } from "@eigenpal/docx-editor-core/utils";
import { EditorState } from "prosemirror-state";
import { checkArchive } from "./archive";
import { ReaderError } from "./errors";

setGoogleFontsEnabled(false);

export async function parseWord(bytes: Uint8Array): Promise<WordDocument> {
  checkArchive(bytes);
  return parseDocx(bytes, {detectVariables: false});
}

// EigenPal delegates individual block measurement to the host. Match its React
// adapter, including the cache bypass when wrapping around floating objects.
const measureBlock: MeasureBlockFn = (block, width, floatingZones, paragraphYOffset = 0) => {
  switch (block.kind) {
    case "paragraph": {
      const cached = !floatingZones?.length && getCachedParagraphMeasure(block, width);
      if (cached) return cached;
      const measure = measureParagraph(block, width, {floatingZones, paragraphYOffset});
      if (!floatingZones?.length) setCachedParagraphMeasure(block, width, measure);
      return measure;
    }
    case "table":
      return measureTableBlock(block, width, measureBlock);
    case "image":
      return {kind: block.kind, width: block.width ?? 100, height: block.height ?? 100};
    case "textBox": {
      const margins = block.margins ?? DEFAULT_TEXTBOX_MARGINS;
      const boxWidth = block.width ?? DEFAULT_TEXTBOX_WIDTH;
      const contentWidth = boxWidth - margins.left - margins.right;
      const innerMeasures = block.content.map(p => measureParagraph(p, contentWidth));
      const height = block.height ?? innerMeasures.reduce(
        (sum, p) => sum + p.totalHeight, margins.top + margins.bottom);
      return {kind: block.kind, width: boxWidth, height, innerMeasures};
    }
    case "pageBreak":
    case "columnBreak":
    case "sectionBreak":
      return {kind: block.kind};
  }
};

export function paginateWord(doc: WordDocument) {
  const {document: body, styles, theme, settings} = doc.package;
  const state = ensureParaIdsInState(EditorState.create({
    doc: toProseDoc(doc, {styles}),
    plugins: [
      createDocumentStylesPlugin(styles),
      createDocumentContextPlugin({theme: theme ?? null, defaultTableStyleId: settings?.defaultTableStyle ?? null}),
    ],
  }));
  const final = body.finalSectionProperties;
  const initial = body.sections?.[0]?.properties ?? final;
  const last = final ?? initial;
  const pageSize = getPageSize(initial);
  const margins = getMargins(initial);
  const hf = resolveHeaderFooter(doc, last);
  return computeLayout({
    state, document: doc, styles, theme, pageGap: 24,
    sectionProperties: initial, pageSize, margins, columns: getColumns(initial),
    contentWidth: pageSize.w - margins.left - margins.right,
    finalSectionProperties: final, finalPageSize: getPageSize(last),
    finalMargins: getMargins(last), finalColumns: getColumns(last),
    headerContent: hf.header, footerContent: hf.footer,
    firstPageHeaderContent: hf.firstHeader, firstPageFooterContent: hf.firstFooter,
    getHfPmDoc: () => null,
    measureBlocks: (blocks, width, geometry) => measureBlocksWithFloats(blocks, width, measureBlock, geometry),
  });
}

export function wordPages(doc: WordDocument, result: ReturnType<typeof paginateWord>) {
  const {document: body, theme} = doc.package;
  const {pages} = result.layout;
  if (!pages.length) throw new ReaderError("Word 分页未完成，请重新加载");
  const blockLookup = buildBlockLookup(result.blocks, result.measures);
  const resolvedCommentIds = new Set(body.comments?.filter(c => c.done && c.parentId == null).map(c => c.id));

  // PAGE and NUMPAGES must use the layout's numbering even when only one
  // sheet is mounted. Each call creates an independent, disposable page.
  return pages.map(page => ({
    width: page.size.w, height: page.size.h,
    paint() {
      const first = result.hasTitlePg && page.number === 1;
      return renderPage(page, {
        pageNumber: page.number, totalPages: pages.length, section: "body", resolvedCommentIds,
      }, {
        blockLookup, theme, resolvedCommentIds, showShadow: true,
        pageBorders: result.pageBorders, watermark: result.watermark,
        headerDistance: result.headerDistancePx, footerDistance: result.footerDistancePx,
        headerContent: first ? result.firstPageHeaderForRender : result.headerContentForRender,
        footerContent: first ? result.firstPageFooterForRender : result.footerContentForRender,
        footnoteArea: result.footnotesByPage?.get(page.number),
      });
    },
  }));
}
