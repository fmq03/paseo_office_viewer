import type { PluginClientContext } from "@getpaseo/plugin/client";
import { OfficePanel } from "./client/panel";
import { TurnCard, TurnSettings } from "./client/turn-card";
import { fileIcons } from "./shared/file-icons";
import { decorateFileTrees } from "./client/web";
import { cardKind, cardSchema, formats } from "./shared/turn";

export default function contribute(client: PluginClientContext) {
  const remove = formats.map(extension => client.addFilePanel({
    id: extension,
    title: "Office Viewer",
    icon: fileIcons[extension],
    files: { extensions: [extension] },
    Component: OfficePanel,
  }));
  remove.push(
    client.addTimelineRenderer({kind: cardKind, version: 1, schema: cardSchema, Component: TurnCard}),
    client.addSettingsScreen({id: "turns", title: "Office Viewer", icon: "Files", Component: TurnSettings}),
    decorateFileTrees(),
  );
  return () => { for (const dispose of remove) dispose(); };
}
