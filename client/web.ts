import { Platform } from "react-native";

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
