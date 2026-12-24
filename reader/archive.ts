import { Unzip, UnzipInflate, unzipSync } from "fflate";
import { ReaderError } from "./errors";

// Check both declared and actual inflated lengths before parsing Office XML.
export function checkArchive(bytes: Uint8Array, kind: "docx" | "pptx" | "xlsx" = "docx") {
  const label = kind.toUpperCase();
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf)
    throw new ReaderError(`文件可能已加密或是旧版格式，请用未加密的 ${label} 副本`);
  let total = 0, declared = 0, entries = 0;
  const limit = 96 * 1024 * 1024;
  const tooLarge = () => new ReaderError(`${label} 解压后超过 96 MiB 或文件项过多，请精简后重试`);
  const directory = new Map<string, number>();
  // Check the central directory without allocating uncompressed entries. It can
  // disagree with the local headers, or still be missing during a file rewrite.
  unzipSync(bytes, {filter(file) {
    declared += file.originalSize;
    if (directory.size >= 4096 || declared > limit) throw tooLarge();
    if (directory.has(file.name)) throw new ReaderError(`${label} 包含重复文件项，请检查文件`);
    directory.set(file.name, file.originalSize);
    return false;
  }});
  if (!directory.has({docx:"word/document.xml", pptx:"ppt/presentation.xml", xlsx:"xl/workbook.xml"}[kind])) throw new ReaderError(`${label} 缺少正文，请检查文件是否完整`);
  const unzip = new Unzip(file => {
    const expected = directory.get(file.name);
    if (expected === undefined || ++entries > 4096) throw Error("Invalid ZIP directory");
    if (/vbaProject\.bin$/i.test(file.name)) throw new ReaderError("不支持包含宏的文件");
    let size = 0;
    file.ondata = (err, chunk, final) => {
      if (err) throw err;
      total += chunk.byteLength;
      size += chunk.byteLength;
      if (total > limit) throw tooLarge();
      if (size > expected || (final && size !== expected)) throw Error("Invalid ZIP length");
      if (final) directory.delete(file.name);
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += 8192)
    unzip.push(bytes.subarray(i, i + 8192), i + 8192 >= bytes.length);
  if (directory.size) throw new ReaderError(`${label} 不完整，请等待写入完成后重试`);
}
