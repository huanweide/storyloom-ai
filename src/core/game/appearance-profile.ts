/**
 * appearance-profile.ts —— 分层结构化外貌特征模型 + 6 套古风剪影分配（包 1 · 全局底座）
 *
 * 统一角色外貌数据层：
 *   - appearance: 容貌 / 发式 / 体态 / 显著特征 / 神态
 *   - attire:     衣着形制 / 配色 / 配饰随身物
 *   - background: 来历背景
 * 兼容老存档里的扁平 appearance / attire 字符串，并导出统一提示词序列化函数：
 *   - formatLookForSelfPrompt:  注入 NPC 对话 / 推演自我认知
 *   - formatLookForImagePrompt: 注入 AI 生图 prompt（严格按外貌 + 服饰）
 * 6 套古风剪影兜底：3 年龄段（<16 / 16–54 / ≥55）× 2 性别（男 / 女）= 6 套。
 */

import { normalizeGender } from "./character-gender";
import { parseAge } from "./family-life";

export type SilhouetteAgeBracket = "child" | "adult" | "elder";
export type SilhouetteGender = "male" | "female";

export interface AppearanceProfile {
  face: string;
  hair: string;
  build: string;
  features: string;
  temperament: string;
  summary: string;
}

export interface AttireProfile {
  style: string;
  colors: string;
  accessories: string;
  summary: string;
}

export interface StructuredCharacterLook {
  appearance: AppearanceProfile;
  attire: AttireProfile;
  background: string;
  gender?: "男" | "女";
  age?: number | null;
}

export const SILHOUETTE_PATHS: Readonly<Record<`${SilhouetteAgeBracket}-${SilhouetteGender}`, string>> = {
  "child-male": "/portraits/silhouettes/child-male.svg",
  "child-female": "/portraits/silhouettes/child-female.svg",
  "adult-male": "/portraits/silhouettes/adult-male.svg",
  "adult-female": "/portraits/silhouettes/adult-female.svg",
  "elder-male": "/portraits/silhouettes/elder-male.svg",
  "elder-female": "/portraits/silhouettes/elder-female.svg",
};

const SILHOUETTE_SET = new Set(Object.values(SILHOUETTE_PATHS));

export function isSilhouettePortrait(src?: string | null): boolean {
  if (!src || typeof src !== "string") return false;
  const clean = src.split("?")[0].trim();
  return SILHOUETTE_SET.has(clean) || /^\/portraits\/silhouettes\/(child|adult|elder)-(male|female)\.svg$/.test(clean);
}

/** 3 年龄段：<16 少年孩童 / 16–54 成人 / ≥55 老人（缺失默认 adult） */
export function ageBracketOf(age?: unknown): SilhouetteAgeBracket {
  const parsed = typeof age === "number" && Number.isFinite(age) ? age : parseAge(age);
  if (parsed == null) return "adult";
  if (parsed < 16) return "child";
  if (parsed >= 55) return "elder";
  return "adult";
}

/** 按性别与年龄返回 6 套古风剪影之一 */
export function silhouetteForCharacter(info?: { gender?: unknown; age?: unknown } | null): string {
  const g = normalizeGender(info?.gender);
  const sex: SilhouetteGender = g === "女" ? "female" : "male";
  const bracket = ageBracketOf(info?.age);
  return SILHOUETTE_PATHS[`${bracket}-${sex}`];
}

function cleanStr(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function joinParts(parts: string[]): string {
  return parts.map((p) => p.trim()).filter(Boolean).join("，");
}

function attireTextFromUnknown(raw: unknown): string {
  if (typeof raw === "string") return raw.trim();
  if (!raw || typeof raw !== "object") return "";
  const o = raw as Record<string, unknown>;
  if (o.worn && typeof o.worn === "object") {
    const items = Object.values(o.worn as Record<string, { name?: unknown; state?: unknown }>)
      .filter((x) => x && typeof x === "object" && x.state !== "off" && typeof x.name === "string" && x.name.trim())
      .map((x) => String(x.name).trim());
    if (items.length) return items.join("、");
  }
  return joinParts([cleanStr(o.style), cleanStr(o.colors), cleanStr(o.accessories), cleanStr(o.summary)]);
}

/**
 * 从任意角色卡（老档扁平字符串或新结构化对象）安全提取统一分层外貌结构。
 */
export function extractLookFromSheet(sheet?: Record<string, unknown> | null): StructuredCharacterLook {
  const s = sheet && typeof sheet === "object" ? sheet : {};
  const apRaw = (s.appearanceProfile && typeof s.appearanceProfile === "object")
    ? (s.appearanceProfile as Partial<AppearanceProfile>)
    : {};
  const atRaw = (s.attireProfile && typeof s.attireProfile === "object")
    ? (s.attireProfile as Partial<AttireProfile>)
    : {};

  const flatAppearance = cleanStr(s.appearance);
  const apFace = cleanStr(apRaw.face);
  const apHair = cleanStr(apRaw.hair);
  const apBuild = cleanStr(apRaw.build);
  const apFeatures = cleanStr(apRaw.features);
  const apTemp = cleanStr(apRaw.temperament);
  const apSummary = cleanStr(apRaw.summary) || joinParts([apFace, apHair, apBuild, apFeatures, apTemp]) || flatAppearance;

  const flatAttire = attireTextFromUnknown(s.attire);
  const atStyle = cleanStr(atRaw.style);
  const atColors = cleanStr(atRaw.colors);
  const atAcc = cleanStr(atRaw.accessories);
  const atSummary = cleanStr(atRaw.summary) || joinParts([atStyle, atColors, atAcc]) || flatAttire;

  const g = normalizeGender(s.gender);
  const ageParsed = typeof s.age === "number" && Number.isFinite(s.age) ? s.age : parseAge(s.age);

  return {
    appearance: {
      face: apFace || flatAppearance,
      hair: apHair,
      build: apBuild,
      features: apFeatures,
      temperament: apTemp,
      summary: apSummary,
    },
    attire: {
      style: atStyle || flatAttire,
      colors: atColors,
      accessories: atAcc,
      summary: atSummary,
    },
    background: cleanStr(s.background || s.bio),
    ...(g === "男" || g === "女" ? { gender: g } : {}),
    age: ageParsed,
  };
}

/** 序列化为 NPC 自知提示词（对话 / 推演共用） */
export function formatLookForSelfPrompt(input: StructuredCharacterLook | Record<string, unknown> | null | undefined): string {
  const look = input && "appearance" in input && typeof (input as StructuredCharacterLook).appearance === "object"
    ? (input as StructuredCharacterLook)
    : extractLookFromSheet(input as Record<string, unknown> | null | undefined);
  const lines: string[] = [];
  if (look.appearance.summary) lines.push(`容貌体态：${look.appearance.summary}`);
  if (look.attire.summary) lines.push(`随身服饰：${look.attire.summary}`);
  if (look.background) lines.push(`来历背景：${look.background.slice(0, 120)}`);
  return lines.join("\n");
}

/** 序列化为 AI 生图提示词（严格按外貌 + 服饰特征） */
export function formatLookForImagePrompt(input: StructuredCharacterLook | Record<string, unknown> | null | undefined): string {
  const look = input && "appearance" in input && typeof (input as StructuredCharacterLook).appearance === "object"
    ? (input as StructuredCharacterLook)
    : extractLookFromSheet(input as Record<string, unknown> | null | undefined);
  const parts: string[] = [];
  if (look.appearance.summary) parts.push(`容貌体态：${look.appearance.summary}`);
  if (look.attire.summary) parts.push(`服饰特征：${look.attire.summary}`);
  if (look.appearance.temperament && !look.appearance.summary.includes(look.appearance.temperament)) {
    parts.push(`神态：${look.appearance.temperament}`);
  }
  return parts.join("；");
}

/** 将结构化外貌写回角色卡补缺（不覆盖已有字段） */
export function ensureStructuredAppearanceFields(sheet: Record<string, unknown>): Record<string, unknown> {
  const look = extractLookFromSheet(sheet);
  const next = { ...sheet };
  if (!next.appearance && look.appearance.summary) next.appearance = look.appearance.summary;
  if (!next.appearanceProfile && look.appearance.summary) next.appearanceProfile = look.appearance;
  if (!next.attireProfile && look.attire.summary) next.attireProfile = look.attire;
  return next;
}
