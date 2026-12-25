import { compareText, type Change, type Paragraph } from "../shared/changes";
import { maxSize } from "../shared/transfer";

export type WordText = {
  format: "doc" | "docx";
  current(signal: AbortSignal): Promise<Paragraph[]>;
  read(bytes: Uint8Array): Promise<Paragraph[]>;
};
type Result = ReturnType<typeof compareText> & { label: string };
export type ComparisonSnapshot = { before?: WordText["current"]; result?: Result };

// The previous version is consulted only in memory at the point of a swap.
// Nothing from this view is stored with notes or included in a handoff.
export function attachComparison(container: HTMLElement, word: WordText, jump: (n:number)=>void,
    signal: AbortSignal, snapshot?: ComparisonSnapshot) {
  const format = word.format;
  const label = format.toUpperCase();
  container.innerHTML = `
    <details id="text-diff">
      <summary>Word 文字对比</summary>
      <small>仅比较正文和表格文字。跨页分段可能产生误差，图片和格式请单独核对。</small>
      <button type="button" id="choose-${format}">选择本机旧版 ${label}</button>
      <input type="file" hidden accept=".${format}"/>
      <div role="status"></div>
      <div class="differences"></div>
    </details>`;
  const section = container.querySelector("details")!;
  const input = container.querySelector("input")!;
  const choose = container.querySelector("button")!;
  const status = container.querySelector<HTMLElement>('[role="status"]')!;
  const list = container.querySelector<HTMLElement>(".differences")!;
  let result = snapshot?.result;
  function draw(c: Change, side: "before"|"after") {
    const p = c[side];
    if (!p) return;
    const row = document.createElement("div");
    row.className = "difference " + side;
    const title = document.createElement(side === "after" ? "button" : "span");
    title.textContent = (side === "after" ? "现第 " : "原第 ") + p.page + " 页";
    if (side === "after") title.onclick = () => jump(p.page);
    const delta = document.createElement(side === "after" ? "ins" : "del");
    delta.textContent = p.text.slice(c.prefix.length, p.text.length - c.suffix.length);
    row.append(title, c.prefix, delta, c.suffix);
    list.append(row);
  }
  function display(value: Result) {
    result = value;
    list.replaceChildren();
    const n = value.changes.length;
    const summary = n ? "显示 " + n + " 处文字变化" : value.limited ? "超出对比范围" : "未发现正文文字变化";
    section.querySelector("summary")!.textContent = "Word 文字对比" + (n ? " · " + n : "");
    status.textContent = value.label + " → 当前文件 · " + summary + (value.limited ? "。结果不完整，请核对原件。" : "");
    for (const change of value.changes) {
      draw(change,"before");
      draw(change,"after");
    }
  }
  async function compare(before: Promise<Paragraph[]>, name: string) {
    const previous = await before;
    signal.throwIfAborted();
    const current = await word.current(signal);
    if (!signal.aborted) display({ ...compareText(previous,current), label: name });
  }
  if (snapshot?.before) {
    section.open = true;
    status.textContent = "正在对比上次预览…";
    choose.disabled = true;
    // Read the old layout in short batches under the new view's lifetime.
    // It no longer needs a mounted page or a live controller of its own.
    compare(snapshot.before(signal), "上次预览").catch(() => {
      if (!signal.aborted) status.textContent = "上次预览对比失败，请手动选择旧版。";
    }).finally(() => { choose.disabled = false; });
    snapshot.before = undefined;
  } else if (result) display(result);

  choose.onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    list.replaceChildren();
    result = undefined;
    section.querySelector("summary")!.textContent = "Word 文字对比";
    if (!file.name.toLowerCase().endsWith("." + format) || file.size > maxSize) {
      status.textContent = `请选择不超过 64 MiB 的 ${label} 文件`;
      return;
    }
    status.textContent = "正在本机对比…";
    choose.disabled = true;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      signal.throwIfAborted();
      await compare(word.read(bytes), file.name);
    } catch {
      status.textContent = `旧版 ${label} 无法打开，请检查是否损坏、加密或超出大小限制。`;
    } finally {
      choose.disabled = false;
    }
  };
  return {
    snapshot(changed: boolean): ComparisonSnapshot {
      return changed ? {before: word.current} : {result};
    },
  };
}
