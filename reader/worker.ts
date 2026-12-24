import { ReaderError } from "./errors";

// A parser owns a single document. Terminating it on cancellation also stops
// synchronous parsing and releases its memory on reload or tab closure.
export async function runWorker<T>(source: string, bytes: Uint8Array, signal: AbortSignal, label: string): Promise<T> {
  signal.throwIfAborted();
  const url = URL.createObjectURL(new Blob([source], {type:"text/javascript"}));
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: () => void;
  return new Promise<T>((resolve, reject) => {
    const fail = (message: string) => reject(new ReaderError(message));
    worker = new Worker(url);
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, {once:true});
    timer = setTimeout(() => fail(label + " 解析超时，请精简文件后重试"), 30000);
    worker.onerror = () => fail(label + " 解析失败，请检查文件或客户端版本");
    worker.onmessageerror = () => fail(label + " 解析结果无法读取");
    worker.onmessage = ({data}) => {
      if (data.error) fail(data.error);
      else resolve(data.data);
    };
    worker.postMessage(bytes, [bytes.buffer]);
  }).finally(() => {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
    worker?.terminate();
    URL.revokeObjectURL(url);
  });
}
