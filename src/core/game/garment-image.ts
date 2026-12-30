/**
 * 衣裳绘图服务（2026-12-24 · 按角色卡本人照片优先图生图）
 *
 * 原则：
 *   - 优先读取目标角色的角色卡本人照片（复用 loadCharacterAvatarRef，支持普通角色与家室子嗣）；
 *   - 有本人照片时：走 generateImageWithReference（不换脸、按本人身段穿上这件衣服）；
 *   - 无本人照片时：兜底画单件衣裳静物图，并在返回体里明示 referenceUsed:false，提示先补本人照片。
 * 独立放在 core 层，避免 Next.js App Router route.ts 导出非 HTTP handler 导致 build 失败。
 */
import { mkdir, readFile, unlink, writeFile } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import { avatarFileHash } from "./avatar";
import { loadCharacterAvatarRef } from "./avatar-ref";
import { genderOfSheet } from "./attire";
import { composeGarmentImagePrompt, composeGarmentOnPersonPrompt, normalizeCustomWardrobe } from "./wardrobe";
import { stateWriter } from "./state-write";
import { IMAGE_DEFAULTS, generateImage, generateImageWithReference, sniffMime } from "@/core/llm/image-client";

const GARMENT_SIZE = "768x1024";

export function garmentsDir(sagaId: string): string {
  return path.join(process.cwd(), "data", "garments", sagaId);
}

/** 有目标角色时按「角色哈希-衣服哈希」隔离，确保每个人都是自己的照片试穿 */
export function garmentFileBase(name: string, personName?: string): string {
  const g = avatarFileHash(name);
  const p = (personName || "").trim();
  return p ? `p-${avatarFileHash(p)}-${g}` : g;
}

export function garmentImageUrl(sagaId: string, name: string, personName?: string, version?: number): string {
  const p = (personName || "").trim();
  const pq = p ? `&with=${encodeURIComponent(p)}` : "";
  const v = version ? `&v=${version}` : "";
  return `/api/game/world/attire/garment-image?sagaId=${encodeURIComponent(sagaId)}&name=${encodeURIComponent(name)}${pq}${v}`;
}

export async function findGarmentFile(
  sagaId: string,
  name: string,
  personName?: string,
): Promise<{ ext: string; file: string; personalized: boolean } | null> {
  const dir = garmentsDir(sagaId);
  const tries: Array<{ base: string; personalized: boolean }> = [];
  if (personName?.trim()) tries.push({ base: garmentFileBase(name, personName), personalized: true });
  tries.push({ base: garmentFileBase(name), personalized: false });

  for (const t of tries) {
    for (const ext of ["png", "webp", "jpeg"]) {
      const file = path.join(dir, `${t.base}.${ext}`);
      try {
        await readFile(file);
        return { ext, file, personalized: t.personalized };
      } catch { /* next */ }
    }
  }
  return null;
}

export async function listGarmentImages(
  sagaId: string,
  names: string[],
  personName?: string,
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!sagaId || !names.length) return out;
  await Promise.all(
    Array.from(new Set(names.filter(Boolean))).map(async (name) => {
      const hit = await findGarmentFile(sagaId, name, personName);
      if (hit) out[name] = garmentImageUrl(sagaId, name, hit.personalized ? personName : undefined);
    }),
  );
  return out;
}

export async function generateGarmentImageFile(input: {
  sagaId: string;
  name: string;
  /** 要穿这件衣服的目标角色（有本人角色卡照片时据此图生图） */
  personName?: string;
  personSheet?: Record<string, any> | null;
  slot?: string;
  kind?: string;
  note?: string;
  lore?: string;
  promptOverride?: string;
  force?: boolean;
  ownerName?: string;
}): Promise<{
  ok: boolean;
  url?: string;
  cached?: boolean;
  error?: string;
  version?: number;
  prompt?: string;
  referenceUsed?: boolean;
  referenceHint?: string;
}> {
  const { sagaId, name } = input;
  const personName = (input.personName || "").trim();
  if (!sagaId || !name) return { ok: false, error: "缺少 sagaId 或衣服名" };

  // 查找目标角色本人照片（角色卡正本）
  const ref = personName ? await loadCharacterAvatarRef(sagaId, personName, input.personSheet) : null;

  if (!input.force && !input.promptOverride) {
    const hit = await findGarmentFile(sagaId, name, personName);
    // 如果本人已经有照片，但命中的只是旧的静物图，则忽略旧缓存，按本人照片重绘
    if (hit && (!ref || hit.personalized)) {
      return {
        ok: true,
        cached: true,
        url: garmentImageUrl(sagaId, name, hit.personalized ? personName : undefined),
        referenceUsed: hit.personalized,
      };
    }
  }

  const settings = await prisma.appSettings.findUnique({ where: { id: "default" } });
  const apiKey = settings?.imageApiKey || settings?.llmApiKey || "";
  if (!apiKey) {
    return { ok: false, error: "还没配置生图 API Key——请先在「设置 → 生图」里填写" };
  }

  const useRef = Boolean(ref);
  const prompt = (input.promptOverride || "").trim().slice(0, 380) || (
    useRef
      ? composeGarmentOnPersonPrompt({
          personName,
          gender: input.personSheet ? genderOfSheet(input.personSheet) : "",
          garmentName: name,
          slot: input.slot,
          kind: input.kind,
          note: input.note,
          lore: input.lore,
        })
      : composeGarmentImagePrompt({
          name,
          slot: input.slot,
          kind: input.kind,
          note: input.note,
          lore: input.lore,
        })
  );

  const cfg = { baseUrl: settings?.imageBaseUrl || IMAGE_DEFAULTS.baseUrl, apiKey, model: settings?.imageModel || "" };
  const result = useRef && ref
    ? await generateImageWithReference(cfg, prompt, { bytes: ref.bytes, mime: ref.mime }, GARMENT_SIZE)
    : await generateImage(cfg, prompt, GARMENT_SIZE);

  if (!result.ok || !result.bytes) {
    return { ok: false, error: result.error || "生图失败", prompt, referenceUsed: useRef };
  }

  const bytes: Buffer = result.bytes;
  const mime = result.mime || sniffMime(undefined, bytes);
  const ext = mime === "png" || mime === "webp" || mime === "jpeg" ? mime : "png";
  const dir = garmentsDir(sagaId);
  await mkdir(dir, { recursive: true });
  const fileBase = useRef ? garmentFileBase(name, personName) : garmentFileBase(name);
  await writeFile(path.join(dir, `${fileBase}.${ext}`), bytes);
  for (const oldExt of ["png", "jpeg", "webp"]) {
    if (oldExt !== ext) {
      try { await unlink(path.join(dir, `${fileBase}.${oldExt}`)); } catch { /* ignore */ }
    }
  }

  let version = Date.now();
  if (input.ownerName) {
    try {
      await stateWriter.updateSheets(sagaId, (ctx) => {
        const meSheet = (ctx.sheets[input.ownerName!] || {}) as Record<string, any>;
        const list = normalizeCustomWardrobe(meSheet.customWardrobe);
        const idx = list.findIndex((x) => x.name === name);
        if (idx < 0) return {};
        const nextV = Number(list[idx].imageVersion || 0) + 1;
        version = nextV;
        const nextList = list.slice();
        nextList[idx] = { ...list[idx], imageVersion: nextV };
        return { sheets: { ...ctx.sheets, [input.ownerName!]: { ...meSheet, customWardrobe: nextList } } };
      });
    } catch { /* 版本号写入失败不阻塞出图 */ }
  }

  return {
    ok: true,
    cached: false,
    url: garmentImageUrl(sagaId, name, useRef ? personName : undefined, version),
    version,
    prompt,
    referenceUsed: useRef,
    ...(useRef ? {} : { referenceHint: personName ? `尚未找到「${personName}」的角色卡照片，已先按静物图绘制；在角色卡补上本人照片后点「重绘」即可按本人上身出图。` : undefined }),
  };
}
