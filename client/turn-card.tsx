import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSettings, useWorkspaceLayout, type PluginSurfaceProps,
  type PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { Icon, SettingsAction, SettingsCard, SettingsSection, SettingsSwitch, useToast } from "@getpaseo/plugin/client/ui";
import { preferences, type CardData } from "../shared/turn";

function fileSize(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return Math.ceil(bytes / 1024) + " KB";
  return (bytes / 1024 / 1024).toFixed(1) + " MB";
}

const collapsed = 4;
export function TurnCard({ item: {data}, theme, layout }: PluginTimelineItemProps<CardData>) {
  const workspace = useWorkspaceLayout(data.workspaceId);
  const toast = useToast();
  const [expanded, setExpanded] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const colors = theme.colors;
  const small = theme.fontSize?.sm ?? 13;
  const label = {fontSize: small, color: colors.foregroundMuted};
  const count = data.files.length + data.omitted;
  const showing = expanded ? data.files : data.files.slice(0, collapsed);
  function open(path: string, beside = false) {
    try {
      workspace.open({panelId: "paseo/file", params: { path }},
        {intent: "reveal", placement: {type: beside ? "beside" : "focused"}});
    } catch {
      toast.error("无法打开文件，请确认工作区仍然可用。");
    }
  }
  return <View testID="office-turn-card" onLayout={e => setNarrow(e.nativeEvent.layout.width < 395)}
    style={{ marginVertical: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 10,
      overflow: "hidden", backgroundColor: colors.surface0 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 7,
      paddingVertical: 9, paddingHorizontal: 12, backgroundColor: colors.surface1 }}>
      <Icon name="Files" size={15} color={colors.foregroundMuted} />
      <Text style={{ fontSize: small, fontWeight: "600", color: colors.foreground }}>本轮文档变更 · {count}</Text>
      {data.outcome !== "completed" && <Text style={label}>{data.outcome === "failed" ? "任务失败" : "已停止"}</Text>}
    </View>
    {showing.map(file => {
      const last = file.path.lastIndexOf("/");
      const folder = file.path.slice(0, Math.max(0,last));
      const name = file.path.slice(last+1);
      const ext = name.split(".").pop()!.toUpperCase();
      const fresh = file.status === "new";
      return <View key={file.path} testID="office-turn-row" style={{ flexDirection: "row",
        borderTopColor: colors.border, borderTopWidth: 1, alignItems: "center", paddingHorizontal: 10 }}>
        <Pressable testID="office-turn-open" accessibilityRole="button" accessibilityLabel={"打开 " + file.path}
          onPress={() => open(file.path)} style={({pressed}) => ({ flex: 1, minWidth: 0, flexDirection: "row",
            alignItems: "center", gap: 10, paddingVertical: 10, opacity: pressed ? .65 : 1 })}>
          {!narrow && <View style={{ minWidth: 45, paddingVertical: 6, borderRadius: 6, alignItems: "center",
            backgroundColor: colors.surface1 }}>
            <Text style={{ fontSize: 11, fontWeight: "700", color: colors.foreground }}>{ext}</Text>
          </View>}
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text numberOfLines={1} ellipsizeMode="middle" style={{ fontSize: theme.fontSize?.base ?? 14,
              fontWeight: "500", color: colors.foreground }}>{name}</Text>
            <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
              <Text style={{ fontSize: small, color: fresh ? colors.statusSuccess : colors.foregroundMuted }}>
                {fresh ? "新增" : "更新"}
              </Text>
              <Text style={label}>{fileSize(file.size)}</Text>
              {!!folder && <Text style={{...label, flexShrink: 1}} numberOfLines={1} ellipsizeMode="head">{folder}/</Text>}
            </View>
          </View>
          {!narrow && <Text style={{...label, marginRight: 6}}>打开</Text>}
        </Pressable>
        {!layout.compact && <Pressable testID="office-turn-beside" accessibilityRole="button"
          accessibilityLabel={"并排打开 " + file.path} onPress={() => open(file.path, true)}
          style={{ flexDirection: "row", gap: 4, alignItems: "center", paddingVertical: 9, paddingHorizontal: 6 }}>
          <Icon name="Columns2" size={15} color={colors.foregroundMuted} />
          <Text style={label}>并排</Text>
        </Pressable>}
      </View>;
    })}
    {data.files.length > collapsed && <Pressable accessibilityRole="button" onPress={() => setExpanded(!expanded)}
      style={{ alignItems: "center", padding: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
      <Text style={label}>{expanded ? "收起" : "展开其余 " + (data.files.length - collapsed) + " 份"}</Text>
    </Pressable>}
    {(data.partial || !!data.omitted) && <Text style={{...label, padding: 10}}>
      {[data.partial && "仅检查了部分目录", data.omitted && "另有 " + data.omitted + " 份未列出"].filter(Boolean).join(" · ")}
    </Text>}
  </View>;
}

export function TurnSettings({ theme }: PluginSurfaceProps) {
  const settings = useSettings(preferences);
  const muted = { color: theme.colors.foregroundMuted };
  if (settings.status === "loading") return <Text style={muted}>加载中…</Text>;
  if (settings.status !== "ready") return <SettingsSection title="对话">
    <Text style={muted}>{settings.error}</Text>
    <SettingsAction label="重新加载设置" actionLabel="重试" onPress={settings.reload} />
    {settings.status === "invalid" && <SettingsAction label="恢复默认设置" actionLabel="恢复" onPress={settings.reset} />}
  </SettingsSection>;
  return <SettingsSection title="对话">
    <SettingsCard>
      <SettingsSwitch label="每轮结束后列出变更的文档" value={settings.values.cards}
        hint="在本机检查工作区文件信息，列出本轮期间新增或更新的 DOCX、PDF 和 PPTX。对这台主机上的所有工作区生效。"
        disabled={settings.saving} onValueChange={cards => void settings.save({cards}, settings.revision)} />
    </SettingsCard>
    {!!settings.saveError && <Text style={{ color: theme.colors.statusDanger }}>{settings.saveError}</Text>}
  </SettingsSection>;
}
