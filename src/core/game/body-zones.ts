/**
 * 身体分区（v3.30.0）—— 把开源人体模特（react-native-body-highlighter 的男女正背面分区路径）
 * 的每块肌肉 slug，归一成玩家看得懂、点得动的「部位」，并给出对应的行动文案。
 *
 * 纯函数、无 DOM 依赖：测试与前端共用同一份口径。
 */

import { bodyPlayHints } from "./player-actions";
import { elegantize, zoneLabelLex, type ExplicitLevel } from "./lexicon";

export type BodyZoneGender = "female" | "male";
export type BodyZoneSide = "front" | "back";

export interface BodyZoneHint {
  key: string;
  label: string;
  text: string;
}

/** 开源人体分区的肌肉 slug → 互动坞的「玩点」key（几个相邻肌肉合成一个可点的区块） */
const SLUG_TO_ZONE: Record<string, string> = {
  hair: "hair",
  head: "face",
  neck: "neck",
  trapezius: "shoulder",
  deltoids: "shoulder",
  chest: "chest",
  biceps: "arm",
  triceps: "arm",
  forearm: "arm",
  hands: "hand",
  obliques: "waist",
  abs: "belly",
  adductors: "thigh_inner",
  quadriceps: "thigh",
  knees: "knee",
  tibialis: "shin",
  calves: "shin",
  ankles: "ankle",
  feet: "foot",
  gluteal: "butt",
  "upper-back": "back",
  "lower-back": "lowerback",
  hamstring: "hamstring",
};

export function zoneKeyForSlug(slug: string): string {
  return SLUG_TO_ZONE[String(slug || "")] ?? String(slug || "");
}

/** bodyPlayHints 的十个标准部位（中文）→ 归一后的 key */
const REGION_TO_KEY: Record<string, string> = {
  唇: "lip",
  樱唇: "lip",
  颈: "neck",
  玉颈: "neck",
  耳: "ear",
  胸: "chest",
  酥胸: "chest",
  腰: "waist",
  柳腰: "waist",
  臀: "butt",
  玉臀: "butt",
  腿: "thigh",
  玉腿: "thigh",
  足: "foot",
  玉足: "foot",
  小穴: "vagina",
  玉门: "vagina",
  花径: "vagina",
  屁眼: "anus",
  后庭: "anus",
  玉关: "anus",
  阳物: "penis",
  玉茎: "penis",
  玉柱: "penis",
};

/** 十个标准部位（私密处用古风雅称，中性部位保持简洁；含蓄档） */
const BASE_LABELS: Record<string, string> = {
  lip: "唇",
  ear: "耳",
  neck: "颈",
  chest: "胸",
  waist: "腰",
  butt: "臀",
  thigh: "腿",
  foot: "足",
  vagina: "玉门",
  anus: "后庭",
  penis: "玉茎",
};

/** 只在这个文件里有的补充分区（开源分区里不是「标准十部位」的那些） */
const EXTRA_ZONES: Record<string, { label: string; text: string }> = {
  hair: { label: "头发", text: "手指穿过{n}的发丝，慢慢拢到耳后" },
  face: { label: "脸", text: "指腹蹭过{n}的脸颊，把那张脸抬起来看" },
  shoulder: { label: "肩", text: "手掌按在{n}的肩上，慢慢揉开那里的紧绷" },
  arm: { label: "手臂", text: "指尖沿着{n}的手臂慢慢滑下去，再扣住手腕" },
  hand: { label: "手", text: "牵住{n}的手，指腹摩挲过掌心" },
  belly: { label: "腹", text: "掌心贴着{n}的小腹，慢慢打圈" },
  thigh_inner: { label: "腿心", text: "手掌贴着{n}的腿心，一寸寸往里探" },
  knee: { label: "膝", text: "屈指敲了敲{n}的膝头，手掌顺着膝弯往上滑" },
  shin: { label: "小腿", text: "手指顺着{n}的小腿往下滑，握住了脚踝" },
  ankle: { label: "脚踝", text: "握住{n}的脚踝，拇指在踝骨上慢慢打圈" },
  back: { label: "背", text: "掌心贴着{n}的后背，自肩胛一寸寸往下抚" },
  lowerback: { label: "后腰", text: "手掌覆在{n}的后腰上，顺着脊线往下一按" },
  hamstring: { label: "大腿后侧", text: "手指从{n}的膝弯沿着大腿后侧慢慢往上滑" },
};

export function zoneLabelForKey(key: string): string {
  return EXTRA_ZONES[key]?.label ?? BASE_LABELS[key] ?? key;
}

/** 某个归一后的 zone key 对应的行动文案（{n} 已替换成对象名）。标准十部位沿用 player-actions 同一份口径。 */
export function zoneTextForKey(key: string, targetName: string): string {
  const n = String(targetName || "").trim() || "对方";
  const fromHints = new Map(bodyPlayHints(n).map((h) => [REGION_TO_KEY[h.region], h.text]));
  const hit = fromHints.get(key);
  if (hit) return hit;
  if (key === "penis") return `指尖顺着${n}的小腹滑下去，覆上玉茎缓缓抚弄`;
  const extra = EXTRA_ZONES[key];
  if (extra) return extra.text.replace(/\{n\}/g, n);
  return `指尖落在${n}的身上，轻轻碰了碰`;
}

export function zoneHintForKey(key: string, targetName: string): BodyZoneHint {
  return { key, label: zoneLabelForKey(key), text: zoneTextForKey(key, targetName) };
}

export function zoneHintForSlug(slug: string, targetName: string): BodyZoneHint {
  return zoneHintForKey(zoneKeyForSlug(slug), targetName);
}

/** 模特身上的额外光点（开源肌肉图没有的私密部位 / 脸耳）——坐标是各自 viewBox 的用户单位 */
export interface BodyPinDef {
  key: string;
  label: string;
  x: number;
  y: number;
}

export const BODY_PINS: Record<BodyZoneGender, Record<BodyZoneSide, BodyPinDef[]>> = {
  female: {
    front: [
      { key: "lip", label: "唇", x: 320, y: 200 },
      { key: "ear", label: "耳", x: 384, y: 152 },
      { key: "vagina", label: "玉门", x: 320, y: 662 },
    ],
    back: [{ key: "anus", label: "后庭", x: 1143, y: 735 }],
  },
  male: {
    front: [
      { key: "lip", label: "唇", x: 364, y: 218 },
      { key: "ear", label: "耳", x: 420, y: 170 },
      { key: "penis", label: "玉茎", x: 364, y: 722 },
    ],
    back: [{ key: "anus", label: "后庭", x: 1083, y: 722 }],
  },
};

/** 面板上的「快捷部位」一排：按性别给出 key 顺序（男的把「小穴」换成「阳物」）。 */
export function quickZoneKeys(gender: BodyZoneGender): string[] {
  const core = ["lip", "ear", "neck", "chest", "waist", "belly", "butt", "thigh", "foot"];
  return gender === "male" ? [...core, "penis", "anus"] : [...core, "vagina", "anus"];
}
