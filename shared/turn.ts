import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const formats = ["pdf", "docx", "pptx", "doc", "ppt", "xls", "xlsx"] as const;
export function documentFormat(path: string) {
  const lower = path.toLowerCase();
  return formats.find(format => lower.endsWith("." + format));
}

export const cardKind = "office-changes";
export const maxRows = 80;
export const preferences = defineSettings({
  id: "turns", version: 1, scope: "host",
  schema: z.object({ cards: z.boolean().default(true) }),
});

// Both runtimes use workspace-relative paths with forward slashes. Ignore
// Office lock files, hidden paths and ambiguous cross-platform filenames.
export function documentPath(path: string) {
  return path.length <= 4096 && !/[\\:\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(path)
    && path.split("/").every(part => part && !part.startsWith(".") && !part.startsWith("~$"))
    && documentFormat(path) !== undefined;
}

export const cardSchema = z.object({
  workspaceId: z.string().min(1).max(256),
  outcome: z.enum(["completed", "failed", "canceled"]),
  partial: z.boolean(),
  omitted: z.number().int().nonnegative(),
  files: z.array(z.object({
    path: z.string().refine(documentPath),
    size: z.number().int().nonnegative(),
    status: z.enum(["new", "changed"]),
  })).min(1).max(maxRows),
});
export type CardData = z.infer<typeof cardSchema>;
