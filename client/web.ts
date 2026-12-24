import { Platform } from "react-native";
import { fileIcons } from "../shared/file-icons";
import { documentFormat } from "../shared/turn";

// Only the host app can persist a review. The sandbox cannot choose a storage
// key or access the clipboard, other files, or other applications' drafts.
declare const window: {
  localStorage: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
  };
};

export function readLocal(key: string): string | null {
  if (Platform.OS !== "web") throw Error("unavailable");
  return window.localStorage.getItem(key);
}

export function writeLocal(key: string, data: string | null) {
  if (Platform.OS !== "web") throw Error("unavailable");
  if (data === null) window.localStorage.removeItem(key);
  else window.localStorage.setItem(key, data);
}

// React Native Web filters the title prop. Set it on the card's own row so
// the browser can show the full path even when the surrounding pane clips it.
export function filePathHint(row: unknown, path: string) {
  if (Platform.OS !== "web") return;
  (row as { setAttribute?(key: string, value: string): void } | null)?.setAttribute?.("title", "./" + path);
}

// Paseo 0.22.2 exposes no file-tree icon or Markdown link hint registration.
// Keep these optional Web decorations separate from file handling.
interface WebElement {
  isConnected: boolean;
  textContent: string | null;
  firstChild: {nodeType: number; nodeValue: string | null} | null;
  previousElementSibling: WebElement | null;
  style: { backgroundImage: string; opacity: string };
  getAttribute(name: string): string | null;
  matches(selector: string): boolean;
  querySelector(selector: string): WebElement | null;
  querySelectorAll(selector: string): ArrayLike<WebElement>;
}
declare const document: { body: WebElement };
declare const MutationObserver: new (callback: (records: {
  addedNodes: ArrayLike<WebElement>;
}[]) => void) => {
  observe(target: WebElement, options: {childList: true; subtree: true; characterData?: true}): void;
  disconnect(): void;
};

const treeSelector = '[data-testid="file-explorer-tree-scroll"]';
const nameSelector = '[data-testid^="file-explorer-row-"][data-testid$="-name"]';
const images = new Map(Object.values(fileIcons).map(icon =>
  [icon, 'url("data:image/svg+xml,' + encodeURIComponent(icon.svg) + '")']));

function watchTree(tree: WebElement) {
  const applied = new Map<WebElement, {image: string; restore(): void}>();
  function refresh() {
    const visible = new Set<WebElement>();
    for (const label of Array.from(tree.querySelectorAll(nameSelector))) {
      const format = documentFormat(label.textContent ?? "");
      if (!format) continue;
      // Match only Paseo's generic grey file glyph, never a directory,
      // disclosure control or a future format-specific host icon.
      const svg = label.previousElementSibling?.querySelector('svg[viewBox="0 0 16 16"]');
      const path = svg?.querySelector(':scope > path[fill="#96a3a9"]:only-child');
      if (!svg || !path) continue;
      const image = images.get(fileIcons[format])!;
      visible.add(path);
      const old = applied.get(path);
      if (old?.image === image) continue;
      old?.restore();
      const background = svg.style.backgroundImage, opacity = path.style.opacity;
      svg.style.backgroundImage = image;
      path.style.opacity = "0";
      applied.set(path, {image, restore() {
        svg.style.backgroundImage = background;
        path.style.opacity = opacity;
      }});
    }
    for (const [path, entry] of applied) {
      if (!visible.has(path)) {
        entry.restore();
        applied.delete(path);
      }
    }
  }
  const observer = new MutationObserver(refresh);
  observer.observe(tree, {childList: true, subtree: true, characterData: true});
  refresh();
  return () => {
    observer.disconnect();
    for (const entry of applied.values()) entry.restore();
    applied.clear();
  };
}

const tooltipSelector = '[role="tooltip"]';
const linkSelector = '[data-testid="assistant-message"] a[href]';

// Paseo strips "./" from workspace paths, leaving just a basename at the
// root. Only prefix the matching native path, never a custom title or URL.
function showRelativePath(tip: WebElement) {
  const link = document.body.querySelector(linkSelector + ":hover") ??
    document.body.querySelector(linkSelector + ":focus");
  const href = link?.getAttribute("href");
  if (!href || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return;
  const label = tip.querySelector(":scope > :only-child");
  const node = label?.firstChild;
  const path = node?.nodeValue;
  if (!node || node.nodeType !== 3 || !path || path !== label?.textContent ||
      /^(?:\.{1,2}\/|\/|~\/)/.test(path)) return;
  let target: string;
  try {
    target = decodeURIComponent(href.split(/[?#]/, 1)[0]);
  } catch {
    return;
  }
  if (target.replace(/^(?:\.\/)+/, "") !== path &&
      !(target.startsWith("/") && target.endsWith("/" + path))) return;
  node.nodeValue = "./" + path;
  return () => {
    if (node.nodeValue === "./" + path) node.nodeValue = path;
  };
}

export function decorateWebFiles() {
  if (Platform.OS !== "web" || typeof document === "undefined" || !document.body ||
      typeof MutationObserver === "undefined") return () => {};
  const tracked = new Map<WebElement, () => void>();
  const selector = treeSelector + "," + tooltipSelector;
  function mount(el: WebElement) {
    if (tracked.has(el)) return;
    const restore = el.matches(treeSelector) ? watchTree(el) : showRelativePath(el);
    if (restore) tracked.set(el, restore);
  }
  const observer = new MutationObserver(records => {
    for (const [element, stop] of tracked) {
      if (!element.isConnected) {
        stop();
        tracked.delete(element);
      }
    }
    for (const record of records) for (const node of Array.from(record.addedNodes)) {
      if (!node.matches || !node.isConnected) continue;
      if (node.matches(selector)) mount(node);
      for (const el of Array.from(node.querySelectorAll(selector))) mount(el);
    }
  });
  observer.observe(document.body, {childList: true, subtree: true});
  for (const el of Array.from(document.body.querySelectorAll(selector))) mount(el);
  return () => {
    observer.disconnect();
    for (const stop of tracked.values()) stop();
    tracked.clear();
  };
}
