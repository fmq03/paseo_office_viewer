import type { PluginClientContext } from "@getpaseo/plugin/client";
import { OfficePanel } from "./client/panel";

export default function contribute(client: PluginClientContext) {
  const remove = ["pdf", "docx", "pptx"].map(extension => client.addFilePanel({
    id: extension,
    title: "Office Viewer",
    icon: "FileText",
    files: { extensions: [extension] },
    Component: OfficePanel,
  }));
  return () => { for (const dispose of remove) dispose(); };
}
