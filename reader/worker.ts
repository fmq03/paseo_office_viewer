import { ReaderError } from "./errors";

export class WorkerTimeout extends ReaderError {}

// A parser owns a single document. Terminating it on cancellation also stops
// synchronous parsing and releases its memory on reload or tab closure.
export async function runWorker<T>(source: string, input: object, signal: AbortSignal, label: string, phase = "解析"): Promise<T> {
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
    timer = setTimeout(() => reject(new WorkerTimeout(label + " " + phase + "超时，请精简文件后重试")), 30000);
    worker.onerror = () => fail(label + " " + phase + "失败，请检查文件或客户端版本");
    worker.onmessageerror = () => fail(label + " " + phase + "结果无法读取");
    worker.onmessage = ({data}) => {
      if (data.error) fail(data.error);
      else resolve(data.data);
    };
    worker.postMessage(input, input instanceof Uint8Array ? [input.buffer] : []);
  }).finally(() => {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
    worker?.terminate();
    URL.revokeObjectURL(url);
  });
}
