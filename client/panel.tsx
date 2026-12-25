import { gunzipSync, strFromU8 } from "fflate";
import { toByteArray } from "base64-js";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { PluginFileDeletedError, type PluginFilePanelProps } from "@getpaseo/plugin/client";
import { HtmlFrame, type HtmlFrameHandle } from "@getpaseo/plugin/client/ui";
import { chunkSize, maxSize, sender } from "../shared/transfer";
import { pdf, docx, pptx, doc, ppt, sheet } from "./generated/readers";
import { documentFormat } from "../shared/turn";
import { reviewStore, digest } from "./reviews";
import { formatReview } from "../shared/review";
import { ReviewHandoff } from "./handoff";

const readers = { pdf, docx, pptx, doc, ppt, xls:sheet, xlsx:sheet };

export function OfficePanel(props: PluginFilePanelProps) {
  return <Panel key={JSON.stringify([props.host.id,props.workspaceId,props.file.path])} {...props} />;
}

function Panel({ file, theme, host, workspaceId }: PluginFilePanelProps) {
  const frame = useRef<HtmlFrameHandle>(null);
  const [ready, setReady] = useState(0);
  const [mount, setMount] = useState(0);
  const [status, setStatus] = useState("正在启动阅读器…");
  const [error, setError] = useState("");
  const [fatal, setFatal] = useState(false);
  const revision = useRef(0);
  const transfer = useRef<{ next: ReturnType<typeof sender>; size: number } | null>(null);
  const retry = useRef(() => {});
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const colors = theme.colors;
  const format = documentFormat(file.path);
  const word = format === "doc" || format === "docx";
  const html = useMemo(() => format ? strFromU8(gunzipSync(toByteArray(readers[format]))) : "", [format]);
  const reviews = useMemo(() => reviewStore(host.id, workspaceId, file.path), [host.id, workspaceId, file.path]);
  const [message, preview] = useState("");
  const version = useRef("");
  function fail(message: string, restart = false) {
    clearTimeout(timeout.current);
    transfer.current = null;
    if (restart) revision.current++;
    setError(message);
    setFatal(restart);
  }
  function arm(ms: number) {
    clearTimeout(timeout.current);
    timeout.current = setTimeout(() => fail("阅读器响应超时，请重新加载", true), ms);
  }
  // Send only display colors. A theme change must not restart the reader.
  useEffect(() => {
    if (ready) frame.current?.postMessage({
      type: "theme", paper: colors.surface0, ink: colors.foreground,
      line: colors.border, hover: colors.surface2, canvas: colors.surface1,
    });
  }, [ready, colors]);
  useEffect(() => {
    if (!ready) {
      arm(20000);
      return () => clearTimeout(timeout.current);
    }
    let timer: ReturnType<typeof setTimeout>;
    const refresh = (deleted = false, delay = 0) => {
      clearTimeout(timer);
      clearTimeout(timeout.current);
      const id = ++revision.current;
      preview("");
      transfer.current = null;
      frame.current?.postMessage({ type: "cancel", id });
      if (deleted) return fail("文件已删除，恢复后会自动刷新");
      setError("");
      setStatus(word ? "正在读取 Word 文件…" : "正在读取文件…");
      arm(60000);
      timer = setTimeout(async () => {
        try {
          if (file.size > maxSize) return fail("文件超过 64 MiB，请拆分后打开");
          const bytes = await file.readBytes();
          if (id !== revision.current) return;
          if (bytes.length === 0) return fail("文件为空或尚未写完，请稍后重试");
          if (bytes.length > maxSize) return fail("文件超过 64 MiB，请拆分后打开");
          if (word) {
            setStatus("正在校验 Word 文件…");
            // Give the client a turn to render before hashing the entire file.
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            if (id !== revision.current) return;
          }
          version.current = digest(bytes);
          transfer.current = { next: sender(bytes, id), size: bytes.length };
          setStatus(word ? "正在传给阅读器… 0%" : "正在加载文档…");
          frame.current?.postMessage({ type: "start", id, size: bytes.length, version: version.current, progress: word });
        } catch (e) {
          if (id === revision.current) fail(e instanceof PluginFileDeletedError
            ? "文件已删除，恢复后会自动刷新" : "读取失败，请检查主机连接和文件权限");
        }
      }, delay);
    };
    retry.current = () => refresh();
    const stop = file.watch(event => refresh(event.type === "deleted", 240));
    refresh();
    return () => {
      stop();
      clearTimeout(timer);
      clearTimeout(timeout.current);
      revision.current++;
      transfer.current = null;
    };
  }, [file, ready, word]);

  function receive(value: unknown) {
    if (!value || typeof value !== "object") return;
    const m = value as { type: string; id: number; index: number; reason: string; data: unknown };
    if (m.type === "ready") return setReady(n => n + 1);
    if (m.id !== revision.current) return;
    if (m.type === "review-save") {
      const result = reviews.save(m.data);
      frame.current?.postMessage({ type: "review-result", id: m.id, ...result });
      return;
    }
    if (m.type === "review-preview") {
      const latest = reviews.load();
      frame.current?.postMessage({ type: "review-load", id: m.id, ...latest });
      if (!latest.error) preview(formatReview(file.path, latest.data, version.current));
      return;
    }
    if (m.type === "error" && typeof m.reason === "string") return fail(m.reason.slice(0, 160));
    if (word && m.type === "progress") {
      if (m.data === "layout") setStatus("正在排版 Word…");
      else if (m.data === "preview") setStatus("前几页可先阅读，正在排版全文…");
      else return;
      arm(60000);
      return;
    }
    if (m.type === "ack") {
      const active = transfer.current;
      if (!active) return;
      const next = active.next(m.index);
      if (!next) return;
      if (next.type === "end") {
        transfer.current = null;
        if (word) setStatus("正在解析 Word…");
      } else if (word && m.index > 0) {
        // ACK i confirms blocks [0, i) in the reader. The host read is already complete.
        const percent = Math.floor(m.index * chunkSize * 100 / active.size);
        setStatus("正在传给阅读器… " + percent + "%");
      }
      arm(60000);
      frame.current?.postMessage(next);
    }
    if (m.type === "shown") {
      clearTimeout(timeout.current);
      frame.current?.postMessage({ type: "review-load", id: m.id, ...reviews.load() });
      setStatus("");
      setError("");
    }
  }
  if (!html) return <Text style={{color: colors.foreground}}>暂不支持这种文件格式</Text>;
  if (!HtmlFrame) return <Text style={{ color: colors.foreground }}>请升级 Paseo 客户端以支持 HtmlFrame</Text>;
  return <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
    {!!(error || status) && <View style={{ flexDirection: "row", padding: 10, alignItems: "center" }}>
      <Text style={{ flex: 1, color: error ? colors.statusDanger : colors.foregroundMuted }}>{error || status}</Text>
      {!!error && <Pressable onPress={() => {
        if (!fatal) return retry.current();
        setError("");
        setStatus("正在重启…");
        setReady(0);
        setMount(n => n + 1);
        arm(20000);
      }}><Text style={{ color: colors.foreground }}>重试</Text></Pressable>}
    </View>}
    <HtmlFrame key={mount} testID="office-reader" ref={frame} fill
      html={html}
      onMessage={receive} onError={event => fail("阅读器运行失败（" + event.type + "），请重试", true)} />
    {!!message && <ReviewHandoff hostId={host.id} workspaceId={workspaceId} theme={theme}
      message={message} onClose={() => preview("")} />}
  </View>;
}
