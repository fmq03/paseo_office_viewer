import { lstat, opendir, realpath } from "node:fs/promises";
import { join, parse } from "node:path";
import { documentPath, maxRows, type CardData } from "../shared/turn.ts";

type Stamp = { size: number; mtime: number; ctime: number; birth: number; ino: number };
export type Snapshot = { files: Map<string, Stamp>; partial: boolean };
const ignored = new Set(["node_modules", "__pycache__", "venv", "vendor", "bower_components"]);
const limits = { entries: 50_000, directory: 8000, documents: 5000, depth: 20, ms: 5000 };

// Scan only at turn boundaries. opendir bounds memory even for large directories.
// Traverse breadth first, keeping generated outputs (including untracked files).
export async function scan(root: string, signal: AbortSignal, budget = limits): Promise<Snapshot> {
  if (parse(root).root === root) throw Error("No workspace directory");
  const files = new Map<string, Stamp>();
  const queue = [{ folder: "", depth: 0 }];
  const deadline = Date.now() + budget.ms;
  let partial = false, visited = 0;
  for (let i = 0; i < queue.length; i++) {
    if (signal.aborted || Date.now() > deadline) return { files, partial: true };
    const { folder, depth } = queue[i];
    const absolute = join(root, folder);
    try {
      // A folder seen at discovery time may have since become a symlink.
      if (await realpath(absolute) !== absolute) { partial = true; continue; }
      const dir = await opendir(absolute);
      let count = 0;
      for await (const entry of dir) {
        if (++visited > budget.entries || signal.aborted || Date.now() > deadline)
          return { files, partial: true };
        if (++count > budget.directory) { partial = true; break; }
        const name = entry.name;
        if (name.startsWith(".") || name.startsWith("~$") || entry.isSymbolicLink()) continue;
        const path = folder ? folder + "/" + name : name;
        if (entry.isDirectory()) {
          if (ignored.has(name.toLowerCase())) continue;
          if (depth < budget.depth) queue.push({ folder: path, depth: depth + 1 });
          else partial = true;
        } else if (entry.isFile() && documentPath(path)) {
          if (files.size >= budget.documents) return { files, partial: true };
          const stat = await lstat(join(root, path)).catch(() => null);
          if (!stat?.isFile()) { partial = true; continue; }
          files.set(path, { size: stat.size, mtime: stat.mtimeMs, ctime: stat.ctimeMs,
            birth: stat.birthtimeMs, ino: stat.ino });
        }
      }
    } catch {
      // An inaccessible or concurrently deleted folder must not fail the turn.
      partial = true;
    }
  }
  return { files, partial };
}

export function changes(before: Snapshot, after: Snapshot, started: number, ended: number) {
  const candidates: (CardData["files"][number] & { at: number })[] = [];
  // On WSL the kernel's file timestamp may lag Date.now() by several ms.
  const earliest = started - 5;
  for (const [path, file] of after.files) {
    const old = before.files.get(path);
    // ctime catches atomic replaces and copies that preserve mtime. The initial
    // scan is asynchronous: a write may already be visible when it reaches us.
    const at = Math.max(file.ctime, file.mtime <= ended + 1 ? file.mtime : 0);
    if (file.ctime > ended + 1) continue;
    const different = old && (old.size !== file.size || old.mtime !== file.mtime ||
      old.ctime !== file.ctime || old.ino !== file.ino);
    const within = at >= earliest && at <= ended + 1;
    const appeared = !old && !before.partial;
    if (!different && !within && !appeared) continue;
    const added = appeared || (!different && file.birth >= earliest && file.birth <= ended + 1);
    candidates.push({ path, size: file.size, status: added ? "new" : "changed", at });
  }
  candidates.sort((a,b) => b.at - a.at || a.path.localeCompare(b.path));
  // Leave room below Paseo's 64 KiB serialized timeline data limit. Count
  // UTF-8 after JSON escaping, including paths with non-ASCII characters.
  const files: CardData["files"] = [];
  let remaining = 56 * 1024;
  for (const { path, size, status } of candidates) {
    if (files.length === maxRows) break;
    const row = { path, size, status };
    const cost = Buffer.byteLength(JSON.stringify(row)) + 1;
    if (cost > remaining) continue;
    files.push(row);
    remaining -= cost;
  }
  return { files, omitted: candidates.length - files.length, partial: before.partial || after.partial };
}
