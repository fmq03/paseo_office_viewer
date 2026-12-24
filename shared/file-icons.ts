import type { PluginSvgIcon } from "@getpaseo/plugin";
import type { formats } from "./turn";

// Self-contained artwork for Paseo's Icon and file panel registrations.
// Draw the letters as paths so small icons don't depend on installed fonts.
function icon(art: string) {
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${art}</svg>` };
}

function page(color: string, content: string) {
  return icon(`
    <path fill="${color}" d="M7 2h13l8 8v17a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3Z"/>
    <path fill="#fff" fill-opacity=".45" d="M20 2v6a2 2 0 0 0 2 2h6Z"/>
    ${content}`);
}

function word(color: string) {
  return page(color, `
    <path fill="#fff" d="M8 12h3l1.7 6.5 2-6.5h2.6l2 6.5L21 12h3l-3 10h-3l-2-6.5-2 6.5h-3Z"/>
    <path stroke="#fff" stroke-opacity=".75" stroke-width="2" stroke-linecap="round" d="M10 25h12"/>`);
}
function presentation(color: string) {
  return icon(`
    <path stroke="#DA571A" stroke-width="2.5" stroke-linecap="round" d="M16 23v5m-6 1 6-2 6 2"/>
    <rect x="2" y="4" width="28" height="20" rx="3" fill="${color}"/>
    <path fill="#fff" fill-rule="evenodd" d="M6 9h5a4 4 0 0 1 0 8H9v3H6Zm3 2.4v3.2h1.8a1.6 1.6 0 0 0 0-3.2Z"/>
    <path fill="#fff" fill-opacity=".65" d="M21 10v5h5a5 5 0 1 1-5-5Z"/>
    <path fill="#fff" d="M22.5 8.5a5 5 0 0 1 5 5h-5Z"/>`);
}
function workbook(color: string) {
  return page(color, `
    <path fill="#fff" d="M8 12h4l4 5 4-5h4l-6 7 6 7h-4l-4-5-4 5H8l6-7Z"/>`);
}

// Use a darker shade for legacy formats.
export const fileIcons = {
  doc: word("#174A9D"), docx: word("#2563CE"),
  ppt: presentation("#AE3F0B"), pptx: presentation("#D85416"),
  xls: workbook("#086140"), xlsx: workbook("#108457"),
  pdf: page("#D63242", `
    <path fill="#fff" fill-rule="evenodd" d="M6 14h3.2a3 3 0 0 1 0 6H8v2.5H6Zm2 1.8v2.4h1a1.2 1.2 0 0 0 0-2.4Z
      M13 14h2.8a4.25 4.25 0 0 1 0 8.5H13Zm2 1.9v4.7h.7a2.35 2.35 0 0 0 0-4.7Z
      M21 14h5.3v1.9H23v1.6h3v1.9h-3v3.1h-2Z"/>`),
} satisfies Record<(typeof formats)[number], PluginSvgIcon>;
