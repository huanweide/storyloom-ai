/**
 * 角色卡本人照片（头像）统一读取正本（2026-12-24）
 *
 * 复用 avatars/route.ts 的同一套存储规矩：
 *   data/avatars/<sagaId>/<avatarFileHash(storageName)>.<ext>
 * 支持家室子嗣按 stage（adult → youth → child）回退，确保换装画像与单件试穿绘图
 * 永远读取同一个「本人照片」正本，不会出现上传了照片却找不到的分叉。
 */
import { readFile } from "fs/promises";
import path from "path";
import { avatarFileHash } from "./avatar";
import { familyAvatarName } from "./family-avatar";

export interface CharacterAvatarRef {
  bytes: Buffer;
  mime: "image/png" | "image/jpeg" | "image/webp";
  ext: "png" | "jpeg" | "webp";
  filePath: string;
}

const MIME_BY_EXT: Record<"png" | "jpeg" | "webp", "image/png" | "image/jpeg" | "image/webp"> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

export async function loadCharacterAvatarRef(
  sagaId: string,
  name: string,
  sheet?: Record<string, any> | null,
): Promise<CharacterAvatarRef | null> {
  if (!sagaId || !name) return null;
  const dir = path.join(process.cwd(), "data", "avatars", sagaId);
  const stageOrder = ["child", "youth", "adult"] as const;
  let candidates: string[] = [name];
  if (sheet?.family?.childId) {
    const curStage = String(sheet.family.stage || "child") as (typeof stageOrder)[number];
    const idx = stageOrder.indexOf(curStage);
    const stages: Array<(typeof stageOrder)[number]> = idx >= 0 ? stageOrder.slice(0, idx + 1).reverse() : ["child"];
    candidates = stages.map((st) => familyAvatarName(String(sheet.family.childId), st));
  }

  for (const candidate of candidates) {
    const hash = avatarFileHash(candidate);
    for (const ext of ["png", "jpeg", "webp"] as const) {
      const filePath = path.join(dir, `${hash}.${ext}`);
      try {
        const bytes = await readFile(filePath);
        return { bytes, mime: MIME_BY_EXT[ext], ext, filePath };
      } catch { /* next */ }
    }
  }
  return null;
}
