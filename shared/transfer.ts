import { fromByteArray, toByteArray } from "base64-js";

export const chunkSize = 512 * 1024;
export const maxSize = 64 * 1024 * 1024;

// Exactly one message in flight. The receiver ACKs the next index it expects.
export function sender(bytes: Uint8Array, id: number) {
  let next = 0;
  return (index: number) => {
    if (index !== next) return;
    const offset = next++ * chunkSize;
    if (offset >= bytes.length) return { type: "end", id };
    return { type: "chunk", id, index, data: fromByteArray(bytes.subarray(offset, offset + chunkSize)) };
  };
}

export function receiver(size: number) {
  if (!Number.isSafeInteger(size) || size <= 0 || size > maxSize) throw Error("文件大小无效");
  const bytes = new Uint8Array(size);
  let next = 0;
  return {
    append(index: number, data: string) {
      const offset = next * chunkSize;
      if (index !== next || offset >= size || typeof data !== "string" || data.length > 700000)
        throw Error("分块顺序异常，请重试");
      const chunk = toByteArray(data);
      if (chunk.length !== Math.min(size - offset, chunkSize)) throw Error("分块长度异常，请重试");
      bytes.set(chunk, offset);
      return ++next;
    },
    finish() {
      if (next * chunkSize < size) throw Error("传输中断，请重试");
      return bytes;
    },
  };
}
