import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { z } from "zod";
import { blankReview, categories, type Review } from "../shared/review";
import { readLocal, writeLocal } from "./web";

const version = z.string().regex(/^[a-f0-9]{64}$/);
const percent = z.number().min(0).max(100);
const schema = z.object({
  reviewed: z.union([version, z.literal("")]),
  notes: z.array(z.object({
    id: z.number().int().positive(), version, category: z.enum(categories),
    page: z.number().int().positive(), quote: z.string().max(800),
    sheet: z.string().min(1).max(128).regex(/^[^\x00-\x1f]+$/).optional(),
    range: z.string().regex(/^[A-Z]{1,3}[1-9]\d{0,6}(:[A-Z]{1,3}[1-9]\d{0,6})?$/).optional(),
    boxes: z.array(z.object({ x: percent, y: percent, w: percent, h: percent })).max(32),
    comment: z.string().trim().min(1).max(1600), resolved: z.boolean(),
  })).max(100),
});
export const digest = (bytes: Uint8Array) => bytesToHex(sha256(bytes));
export function reviewStore(host: string, workspace: string, path: string) {
  const key = "paseo-office-viewer:review:v1:" + digest(new TextEncoder().encode(JSON.stringify([host,workspace,path])));
  let last: string | null = null;
  let data = blankReview();
  let error = "";
  function load() {
    try {
      last = readLocal(key);
      data = last === null ? blankReview() : schema.parse(JSON.parse(last));
      error = "";
    } catch {
      error = "无法读取本机批注，请检查客户端存储权限";
    }
    return { data, error };
  }
  function save(input: unknown): {data:Review; error:string} {
    const result = schema.safeParse(input);
    if (!result.success) return { data, error: "批注格式或条数超限，未保存" };
    try {
      if (readLocal(key) !== last) {
        load();
        return {data, error: "其他窗口已修改批注，请核对后重新操作"};
      }
      if (error) return {data,error};
      const next = result.data;
      const value = next.notes.length || next.reviewed ? JSON.stringify(next) : null;
      writeLocal(key, value);
      last = value;
      data = next;
      return {data, error:""};
    } catch {
      return {data,error:"未保存，请检查本机存储空间和权限"};
    }
  }
  return {load, save};
}
