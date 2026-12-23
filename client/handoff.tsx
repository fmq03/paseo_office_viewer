import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  useAgent, useAgents, useComposers,
  type AgentRef, type PluginFilePanelProps,
} from "@getpaseo/plugin/client";
import { copyText, Modal, ScrollView, useToast } from "@getpaseo/plugin/client/ui";

type HandoffProps = {
  workspaceId: string;
  hostId: string;
  theme: PluginFilePanelProps["theme"];
  message: string;
  onClose: () => void;
};

function AgentRow({ target, workspaceId, hostId, theme, message, onClose }: HandoffProps & { target: AgentRef }) {
  const agent = useAgent(target);
  const [composer] = useComposers({ agentId: target.id });
  const toast = useToast();
  if (!agent || agent.hostId !== hostId || agent.workspaceId !== workspaceId || agent.background) return null;

  const colors = theme.colors;
  const title = agent.title?.trim() || agent.provider + " · " + agent.id.slice(-6);
  const available = composer?.context === "agent" && agent.status !== "closed";
  async function append() {
    if (!available) return;
    // Read the subscribed prompt and write the combined draft in the same
    // event. Inserting at the cursor could replace an existing selection.
    const current = composer.prompt;
    const draft = current ? current + "\n\n" + message : message;
    try {
      composer.setPrompt(draft);
    } catch {
      toast.error("无法追加到草稿，请复制审阅意见后手动粘贴。");
      return;
    }
    onClose();
    try {
      await composer.focus({ selection: { start: draft.length, end: draft.length } });
    } catch {
      toast.show("已追加到草稿，请打开对应对话查看。", { variant: "warning" });
    }
  }

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 }}>
      <Text numberOfLines={2} style={{ flex: 1, color: colors.foreground, fontSize: theme.fontSize?.base ?? 14 }}>
        {title}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={"追加到 " + title + " 的草稿"}
        disabled={!available} onPress={append} testID={"review-append-" + target.id}
        style={{ borderRadius: 7, paddingHorizontal: 10, paddingVertical: 8,
          backgroundColor: available ? colors.accent : colors.surface1 }}>
        <Text style={{ color: available ? colors.accentForeground : colors.foregroundMuted,
          fontSize: theme.fontSize?.sm ?? 13 }}>
          {available ? "追加到草稿" : "暂不可用"}
        </Text>
      </Pressable>
    </View>
  );
}

export function ReviewHandoff(props: HandoffProps) {
  const { workspaceId, hostId, theme, message, onClose } = props;
  const colors = theme.colors;
  const agents = useAgents({
    hosts: [hostId],
    where: agent => agent.workspaceId === workspaceId && !agent.background && agent.status !== "closed",
    orderBy: ["lastActivityAt", "desc"],
  });
  const [copyState, setCopyState] = useState<"ready" | "copied" | "failed">("ready");
  async function copy() {
    try {
      await copyText(message);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }
  const muted = { color: colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 13 };
  return (
    <Modal title="审阅意见预览" open onOpenChange={open => { if (!open) onClose(); }}>
      <Modal.Content contentContainerStyle={{ gap: 12, padding: 16 }}>
        <ScrollView style={{ maxHeight: 240, backgroundColor: colors.surface1, borderRadius: 8 }}
          contentContainerStyle={{ padding: 12 }}>
          <Text selectable testID="review-preview"
            style={{ color: colors.foreground, fontSize: theme.fontSize?.base ?? 14 }}>
            {message}
          </Text>
        </ScrollView>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
          <Pressable accessibilityRole="button" testID="review-copy" onPress={copy}
            style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 7,
              borderColor: colors.border, borderWidth: 1 }}>
            <Text style={{ color: colors.foreground, fontSize: theme.fontSize?.sm ?? 13 }}>
              {copyState === "copied" ? "已复制" : "复制审阅意见"}
            </Text>
          </Pressable>
          {copyState === "failed" && <Text accessibilityLiveRegion="polite"
            style={{ ...muted, color: colors.statusWarning }}>复制失败，请手动选中上方文字复制。</Text>}
        </View>
        <Text style={muted}>{agents.length
          ? "选择本工作区的对话，意见会追加到现有草稿末尾，由你确认发送。"
          : "当前工作区没有可用的对话。可先复制意见，再新建对话。"}</Text>
        {agents.map(target => <AgentRow key={target.key} target={target} {...props} />)}
      </Modal.Content>
    </Modal>
  );
}
