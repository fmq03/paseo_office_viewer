export type Paragraph = { page: number; text: string };
export type Change = {
  before?: Paragraph;
  after?: Paragraph;
  prefix: string;
  suffix: string;
};

const limit = 100;

function change(before?: Paragraph, after?: Paragraph): Change {
  if (!before || !after) return { before, after, prefix: "", suffix: "" };
  // Compare code points so a highlight never cuts a supplementary CJK character in two.
  const a = [...before.text], b = [...after.text];
  const n = Math.min(a.length, b.length);
  let left = 0, right = 0;
  while (left < n && a[left] === b[left]) left++;
  while (right < n - left && a[a.length - right - 1] === b[b.length - right - 1]) right++;
  return {
    before, after,
    prefix: a.slice(0, left).join(""),
    suffix: a.slice(a.length - right).join(""),
  };
}

// Myers' shortest edit path. Keep just the matching runs for reconstruction.
// Replacing 100 paragraphs takes at most 200 insertions/deletions. Stop there
// instead of letting unrelated documents force a quadratic comparison.
type Run = { x: number; y: number; length: number; parent?: Run };
function align(a: number[], b: number[]): Run | undefined {
  let previous = new Map<number, Run>();
  for (let cost = 0; cost <= 2 * limit; cost++) {
    const next = new Map<number, Run>();
    for (let k = -cost; k <= cost; k += 2) {
      const del = previous.get(k - 1), ins = previous.get(k + 1);
      const fromDelete = del ? del.x + del.length + 1 : -1;
      const fromInsert = ins ? ins.x + ins.length : -1;
      const x = Math.max(fromDelete, fromInsert, 0);
      const y = x - k;
      if (x > a.length || y > b.length || (cost && !del && !ins)) continue;
      let length = 0;
      while (x + length < a.length && y + length < b.length && a[x + length] === b[y + length]) length++;
      const run = { x, y, length, parent: fromDelete >= fromInsert ? del : ins };
      if (x + length === a.length && y + length === b.length) return run;
      next.set(k, run);
    }
    previous = next;
  }
}

export function compareText(previous: Paragraph[], current: Paragraph[]): { changes: Change[]; limited: boolean } {
  const changes: Change[] = [];
  const limited = { changes, limited: true };
  if (previous.length + current.length > 40000) return limited;
  let characters = 0;
  for (const paragraphs of [previous, current]) {
    for (const p of paragraphs) {
      characters += p.text.length;
      if (characters > 2_000_000 || p.text.length > 32768) return limited;
    }
  }

  // Intern exact text once. Page numbers are location hints, never alignment keys.
  const ids = new Map<string, number>();
  const key = ({ text }: Paragraph) => {
    if (!ids.has(text)) ids.set(text, ids.size);
    return ids.get(text)!;
  };
  const a = previous.map(key), b = current.map(key);
  const runs: Run[] = [];
  let x = 0, y = 0;
  while (x < a.length && y < b.length && a[x] === b[y]) { x++; y++; }
  let endA = a.length, endB = b.length;
  while (endA > x && endB > y && a[endA - 1] === b[endB - 1]) { endA--; endB--; }

  const oldText = a.slice(x, endA), newText = b.slice(y, endB);
  const oldIds = new Set(oldText);
  if (newText.some(id => oldIds.has(id))) {
    let run = align(oldText, newText);
    if (!run) return limited;
    for (; run; run = run.parent) {
      if (run.length) runs.push({ x: x + run.x, y: y + run.y, length: run.length });
    }
  }
  runs.reverse().push({ x: endA, y: endB, length: 0 });
  for (const run of runs) {
    while (x < run.x || y < run.y) {
      if (changes.length === limit) return limited;
      const before = x < run.x ? previous[x] : undefined;
      const after = y < run.y ? current[y] : undefined;
      const pair = change(before, after);
      // Avoid pairing a new heading with an unrelated deleted paragraph.
      if (before && after && !pair.prefix && !pair.suffix) {
        if (run.y - y > run.x - x) {
          changes.push(change(undefined, after));
          y++;
          continue;
        }
        if (run.x - x > run.y - y) {
          changes.push(change(before));
          x++;
          continue;
        }
      }
      changes.push(pair);
      if (before) x++;
      if (after) y++;
    }
    x += run.length;
    y += run.length;
  }
  return { changes, limited: false };
}
