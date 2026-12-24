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

// Paseo 0.22.2 has no file-tree icon registration. Keep this optional Web
// decoration isolated from file handling and the cross-platform card UI.
interface TreeElement {
  isConnected: boolean;
  textContent: string | null;
  previousElementSibling: TreeElement | null;
  style: { backgroundImage: string; opacity: string };
  matches(selector: string): boolean;
  querySelector(selector: string): TreeElement | null;
  querySelectorAll(selector: string): ArrayLike<TreeElement>;
}
declare const document: { body: TreeElement };
declare const MutationObserver: new (callback: (records: {
  addedNodes: ArrayLike<Partial<TreeElement>>;
}[]) => void) => {
  observe(target: TreeElement, options: {childList: true; subtree: true; characterData?: true}): void;
  disconnect(): void;
};

const treeSelector = '[data-testid="file-explorer-tree-scroll"]';
const nameSelector = '[data-testid^="file-explorer-row-"][data-testid$="-name"]';
const images = new Map(Object.values(fileIcons).map(icon =>
  [icon, 'url("data:image/svg+xml,' + encodeURIComponent(icon.svg) + '")']));

function watchTree(tree: TreeElement) {
  const applied = new Map<TreeElement, {image: string; restore(): void}>();
  function refresh() {
    const visible = new Set<TreeElement>();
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

export function decorateFileTrees() {
  if (Platform.OS !== "web" || typeof document === "undefined" || !document.body ||
      typeof MutationObserver === "undefined") return () => {};
  const trees = new Map<TreeElement, () => void>();
  function discover() {
    for (const tree of Array.from(document.body.querySelectorAll(treeSelector))) {
      if (!trees.has(tree)) trees.set(tree, watchTree(tree));
    }
  }
  // Only look for mounted explorers here. Read filenames inside the tree.
  const observer = new MutationObserver(records => {
    for (const [tree, stop] of trees) {
      if (!tree.isConnected) {
        stop();
        trees.delete(tree);
      }
    }
    if (records.some(r => Array.from(r.addedNodes).some(node =>
      node.matches?.(treeSelector) || node.querySelector?.(treeSelector)))) discover();
  });
  observer.observe(document.body, {childList: true, subtree: true});
  discover();
  return () => {
    observer.disconnect();
    for (const stop of trees.values()) stop();
    trees.clear();
  };
}
