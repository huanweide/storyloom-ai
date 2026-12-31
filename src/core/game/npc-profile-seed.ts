/**
 * npc-profile-seed.ts —— NPC 分级建卡与自主生衣/装备/本事/声望底座（v3.94.0）
 *
 * 原则：
 *   1. 核心角色 / 高境界强者（core）：按性别、势力、境界、身份一次补齐合身衣着、
 *      对应兵刃与本事认知、合理初始知名度（声望）与堕落值，并配完整记忆与自述压缩策略；
 *   2. 普通路人（regular）：简洁够用的常服与轻量记录，不浪费资源胡编神兵绝学；
 *      多章反复出现后再升级固定建卡；
 *   3. 绝不覆盖已有字段（幂等补缺，保护玩家手动改动与已发生剧情）。
 */
import { cardGender } from "./character-gender";
import { defaultAttireFor, genderOfSheet, type AttireSlot, type AttireState, type AttireWorn } from "./attire";
import { ensureStructuredAppearanceFields } from "./appearance-profile";
import { applyFixedAppearanceBaseline } from "./npc-appearance-baseline";

export type NpcTier = "core" | "regular";

export interface NpcMemoryPolicy {
  tier: NpcTier;
  /** 胶囊记录单条上限字数 */
  capsuleMaxChars: number;
  /** 最多保留多少条近期胶囊 */
  capsuleKeep: number;
  /** 每几章收束一次个人自述日记/传记 */
  compressEveryChapters: number;
  /** 传记滚动上限 */
  biographyMaxEntries: number;
  /** 一句话策略说明（供角色卡展示） */
  summary: string;
}

export interface NpcSeedInput {
  name?: string;
  gender?: string;
  role?: string;
  title?: string;
  faction?: string;
  realm?: string;
  bio?: string;
  background?: string;
  isPlayer?: boolean;
  isTownNpc?: boolean;
  townVenue?: string;
  /** 已出场章数（多章出现自动升级） */
  chapterCount?: number;
}

const HIGH_REALM_RE = /神君|仙尊|天尊|魔尊|魔主|剑尊|剑仙|妖王|妖尊|帝|圣|大乘|合体|渡劫|化神|元婴/;
const MID_REALM_RE = /金丹|结丹|宗师|长老|少主|掌门|阁主|执事|城主/;
const CORE_ROLE_RE = /男主|女主|主角|少主|掌门|阁主|东家|掌柜|牙人|执事|司仪|擂主/;

export function classifyNpcTier(sheet: NpcSeedInput | null | undefined): NpcTier {
  if (!sheet) return "regular";
  if (sheet.isPlayer || sheet.isTownNpc) return "core";
  if ((sheet.chapterCount ?? 0) >= 2) return "core";
  const text = `${sheet.role || ""} ${sheet.title || ""} ${sheet.realm || ""}`;
  if (HIGH_REALM_RE.test(text) || CORE_ROLE_RE.test(text)) return "core";
  return "regular";
}

export function isHighRealmNpc(sheet: NpcSeedInput | null | undefined): boolean {
  if (!sheet) return false;
  const text = `${sheet.realm || ""} ${sheet.title || ""} ${sheet.role || ""}`;
  return HIGH_REALM_RE.test(text);
}

export function memoryPolicyFor(tier: NpcTier): NpcMemoryPolicy {
  if (tier === "core") {
    return {
      tier: "core",
      capsuleMaxChars: 80,
      capsuleKeep: 16,
      compressEveryChapters: 3,
      biographyMaxEntries: 20,
      summary: "重要互动实时记入胶囊（≤80字，留最近16条）；每3章压缩收束为个人自述与传记（最多留20条滚动）。",
    };
  }
  return {
    tier: "regular",
    capsuleMaxChars: 60,
    capsuleKeep: 3,
    compressEveryChapters: 0,
    biographyMaxEntries: 0,
    summary: "路人轻量记录（仅留最近3条互动胶囊，不占章末自述）；多章反复出现后再升级固定建卡。",
  };
}

function makeAttire(parts: Partial<Record<AttireSlot, string>>): AttireState {
  const worn: Partial<Record<AttireSlot, AttireWorn>> = {};
  for (const [slot, name] of Object.entries(parts) as Array<[AttireSlot, string]>) {
    if (name && name.trim()) worn[slot] = { slot, name: name.trim(), state: "worn" };
  }
  return { worn, off: {}, insertables: [] };
}

/** 按性别、势力、境界、身份生成合身且不违和的默认衣裳（绝不让男神君穿抹胸） */
export function generateNpcAttire(sheet: NpcSeedInput | null | undefined): AttireState {
  const s = (sheet || {}) as Record<string, unknown>;
  const g = genderOfSheet(s);
  const blob = `${sheet?.name || ""} ${sheet?.faction || ""} ${sheet?.realm || ""} ${sheet?.role || ""} ${sheet?.title || ""} ${sheet?.bio || ""} ${sheet?.background || ""}`;

  if (g === "unknown") return makeAttire({outer:"素色外袍",top:"布衣",bottom:"长裤",shoes:"布鞋"});
  if (g === "male") {
    if (/神君|玄天神宫|天尊|仙尊/.test(blob)) {
      return makeAttire({
        outer: "玄金云纹帝袍",
        top: "月白冰丝中衣",
        bottom: "玄缎长裤",
        underwear: "玄白中裤",
        shoes: "玄金踏云履",
        accessory: "九霄墨玉冠",
      });
    }
    if (/魔尊|魔域|魔主/.test(blob)) {
      return makeAttire({
        outer: "玄黑暗纹魔袍",
        top: "绯纹玄丝中衣",
        bottom: "玄甲暗纹长裤",
        underwear: "玄色中裤",
        shoes: "玄铁鳞纹靴",
        accessory: "血纹玉佩",
      });
    }
    if (/剑尊|剑仙|剑阁|青阳宗|剑修|剑客/.test(blob)) {
      return makeAttire({
        outer: "霜白剑修长袍",
        top: "素色束袖劲装",
        bottom: "玄布长裤",
        underwear: "素白中裤",
        shoes: "云纹短靴",
        accessory: "古玉剑穗",
        held: "长剑",
      });
    }
    if (/妖王|青丘|狐族/.test(blob)) {
      return makeAttire({
        outer: "绯金狐纹锦袍",
        top: "雪白暗纹中衣",
        bottom: "玄色软缎长裤",
        underwear: "素色中裤",
        shoes: "鎏金云履",
        accessory: "白玉耳坠",
        held: "玉骨折扇",
      });
    }
    if (/铁匠|剑斋|陆青砚|角斗|铁疤|擂主|厉行云/.test(blob)) {
      return makeAttire({
        outer: "深青麻布短袍",
        top: "炭灰束袖劲衣",
        bottom: "玄布长裤",
        underwear: "素布中裤",
        shoes: "牛皮短靴",
        accessory: "皮护腕",
      });
    }
    if (/掌柜|商人|牙人|老翁|茶摊|周伯|沈老三|陆九爷/.test(blob)) {
      return makeAttire({
        outer: "藏青暗纹直裰",
        top: "棉麻交领中衣",
        bottom: "灰青长裤",
        underwear: "素布中裤",
        shoes: "千层底布靴",
      });
    }
    return defaultAttireFor("male");
  }

  // 女性 NPC
  if (/神君|仙尊|帝|掌门|长老/.test(blob)) {
    return makeAttire({
      outer: "素锦流云鹤氅",
      top: "月白暗纹交领衫",
      bottom: "织金百褶长裙",
      intimate: "冰丝里衣",
      underwear: "素白亵裤",
      shoes: "云锦绣履",
      accessory: "白玉步摇",
    });
  }
  if (/幽阁|柳姨|青楼|花魁/.test(blob)) {
    return makeAttire({
      outer: "绛紫暗花纱氅",
      top: "绯红织锦抹胸衫",
      bottom: "玄底金线曳地裙",
      intimate: "素绢抹胸",
      underwear: "绯色亵裤",
      shoes: "金线绣鞋",
      accessory: "檀香折扇",
    });
  }
  if (/世家|苏婉|小姐/.test(blob)) {
    return makeAttire({
      outer: "青瓷素色褙子",
      top: "素白窄袖上衣",
      bottom: "浅青长裙",
      intimate: "素布里衣",
      underwear: "素白亵裤",
      shoes: "素面布履",
    });
  }
  if (/流民|阿蛮|力奴|杂役/.test(blob)) {
    return makeAttire({
      outer: "粗麻短褐",
      top: "灰布束袖衣",
      bottom: "粗布长裤",
      intimate: "素布裹胸",
      underwear: "素布亵裤",
      shoes: "麻底草履",
    });
  }
  if (classifyNpcTier(sheet) === "regular") {
    return makeAttire({
      outer: "素色布袍",
      top: "浅灰交领衫",
      bottom: "素布长裙",
      intimate: "素布里衣",
      underwear: "素白亵裤",
      shoes: "布鞋",
    });
  }
  return defaultAttireFor("female");
}

/** 根据势力/境界生成合理兵刃、本事认知、以及初始声望与堕落值（仅 core 才配重装） */
export function generateNpcCapabilities(sheet: NpcSeedInput | null | undefined): {
  weapons: string[];
  abilities: string[];
  initialRepute: { fame: number; corruption: number; marks: string[] };
} {
  const tier = classifyNpcTier(sheet);
  const blob = `${sheet?.name || ""} ${sheet?.faction || ""} ${sheet?.realm || ""} ${sheet?.role || ""} ${sheet?.title || ""}`;

  if (tier === "regular") {
    return {
      weapons: [],
      abilities: [],
      initialRepute: { fame: 4, corruption: 0, marks: [] },
    };
  }

  if (/神君|玄天神宫/.test(blob)) {
    return {
      weapons: ["九霄玄天印", "太虚玉剑"],
      abilities: ["神君威压（神念 +28）", "玄天雷法（雷系 +25）", "空间瞬移（身法 +24）", "护体神光（守御 +26）"],
      initialRepute: { fame: 92, corruption: 6, marks: ["九霄神君", "玄天至高"] },
    };
  }
  if (/魔尊|魔域/.test(blob)) {
    return {
      weapons: ["噬魂魔戟", "玄铁魔令"],
      abilities: ["魔尊领域（威压 +27）", "九幽魔炎（攻伐 +26）", "嗜血遁法（身法 +22）"],
      initialRepute: { fame: 89, corruption: 24, marks: ["魔域之主", "杀伐果决"] },
    };
  }
  if (/剑尊|剑仙/.test(blob)) {
    return {
      weapons: ["无垢霜华剑"],
      abilities: ["剑心通明（御剑 +28）", "断水斩岳（近战 +26）", "剑气凌霄（远攻 +24）"],
      initialRepute: { fame: 86, corruption: 8, marks: ["一代剑尊", "孤剑难近"] },
    };
  }
  if (/妖王|青丘|狐族/.test(blob)) {
    return {
      weapons: ["玉骨惑心扇"],
      abilities: ["天狐幻术（魅惑 +25）", "青丘狐火（法术 +23）", "读心窥念（洞察 +20）"],
      initialRepute: { fame: 80, corruption: 28, marks: ["青丘妖王", "风流绝色"] },
    };
  }
  if (MID_REALM_RE.test(blob)) {
    return {
      weapons: ["青锋灵剑"],
      abilities: ["护体灵罡（守御 +16）", "御剑术（近战 +18）"],
      initialRepute: { fame: 56, corruption: 10, marks: ["宗门栋梁"] },
    };
  }
  if (/陆青砚|剑斋/.test(blob)) {
    return {
      weapons: ["百炼重钢剑"],
      abilities: ["识铁锻器（鉴宝 +15）", "守关剑法（近战 +14）"],
      initialRepute: { fame: 28, corruption: 5, marks: ["剑斋东家"] },
    };
  }
  if (/柳姨|幽阁/.test(blob)) {
    return {
      weapons: ["檀香铁骨扇"],
      abilities: ["察言观色（交涉 +16）", "风月手段（驭心 +15）"],
      initialRepute: { fame: 38, corruption: 52, marks: ["幽阁当家", "风月老手"] },
    };
  }
  if (/沈老三|回春堂|周伯|陆九爷|铁疤|厉行云/.test(blob)) {
    return {
      weapons: /铁疤|厉行云/.test(blob) ? ["缺口重刀"] : [],
      abilities: /沈老三/.test(blob)
        ? ["辨药疗伤（医理 +14）", "算账识货（交易 +12）"]
        : /周伯/.test(blob)
          ? ["茶肆打听（消息 +13）"]
          : /陆九爷/.test(blob)
            ? ["黑市牙人（估价 +15）", "禁制识破（戒备 +12）"]
            : ["擂台搏杀（近战 +16）"],
      initialRepute: { fame: 26, corruption: 8, marks: [sheet?.title || "坊市熟面孔"].filter(Boolean) as string[] },
    };
  }
  return {
    weapons: [],
    abilities: [],
    initialRepute: { fame: 18, corruption: 4, marks: [] },
  };
}

const visibleSlots = ["outer","top","bottom","shoes","armor","accessory","held"] as const;
type Card = Record<string, any>;

export const outfitField = "outfit 为本人开局正在穿的衣装对象 {outer:外袍,top:上衣,bottom:下装,shoes:鞋履,armor:甲,accessory:配饰,held:手持}，值写简短品名。按身份和世界设计常服，兵甲仅用确实持有的，没穿的槽位省略。initialPack 写三至五件本人持有的日常物品名称数组，不含穿戴、金钱和未来奖励。";

function gearName(value: unknown) {
  return typeof value === "string" && /^[\p{L}\d· -]{1,26}$/u.test(value.trim()) &&
    !/^(?:无|空|空手|未知|未详|没有|不详|无装备|无武器|未穿|未佩戴|无门无派|null|none)$/i.test(value.trim()) ? value.trim() : "";
}

function firstLook(card: Card) {
  const text = [card.appearance, card.attireProfile?.style, card.background].filter(Boolean).join("。");
  const robe = text.match(/(?:身穿|穿着|一袭|身披|^|[、，。；|\s])([\p{Script=Han}]{1,8}?(?:外袍|长袍|教皇袍|披风|斗篷|大氅|道袍|锦袍|袈裟))(?=[，。、；\s|的]|$)/u)?.[1];
  const weapon = text.match(/(?:随身物品[：:]|手持|腰悬|兵器[：:])\s*[「《]?([\p{Script=Han}·]{1,12}(?:剑|刀|弓|杖|枪|棍|棒|锤|扇))(?=[，。、；\s|」》]|$)/u)?.[1];
  return { outer: robe, held: weapon || gearName(card.weapons?.[0]) };
}

/** 旧功法落表曾附带空壳。只修复这种空壳，保留脱衣记录和实际发生的换装。 */
export function dressCard(card: Card, design?: unknown, source?: Card): Card {
  const gender = cardGender(card, source);
  const next = gender && card.gender !== gender ? { ...card, gender } : card;
  if (next.companion && !next.companion.embodied) return next;
  const current = next.attire;
  const untouched = next.autoOutfit && current && !Object.keys(current.off || {}).length &&
    JSON.stringify(current.worn) === next.autoOutfit;
  const placeholder = current && (next.castOrigin || next.castMember || next.authored || next.powerPanel) &&
    Object.keys(current).every(k => ["worn","off","insertables"].includes(k)) &&
    !Object.keys(current.worn || {}).length && !Object.keys(current.off || {}).length && !current.insertables?.length;
  const requested = design ?? next.outfit;
  if (current && !placeholder && !(untouched && requested)) return next;
  if (/^(?:裸身|赤裸)|(?:此刻|目前|现在|开局|全身|浑身|身上)(?:正|仍|已|是|全身)?(?:赤裸|裸身|一丝不挂|未着寸缕|不着寸缕|没穿衣服)/.test(String(next.background || ""))) return next;
  const currentLook = String(next.background || "").match(/(?:此刻|目前|现在|开局)([^。；\n]{1,75})/)?.[1] || "";
  const attire = generateNpcAttire(next);
  const wrapped = currentLook.match(/(?:裹着|披着|只穿着)([^，。；\s]{1,8}?(?:袍|斗篷|外衣|披风))/)?.[1];
  if (wrapped) attire.worn = { outer: { slot: "outer", name: wrapped, state: "worn" } };
  if (/赤脚|赤足|光脚/.test(currentLook)) delete attire.worn.shoes;
  const hints: Card = firstLook(next);
  const outfit = requested && typeof requested === "object" ? requested as Card : {};
  for (const slot of visibleSlots) {
    if (wrapped || (slot === "shoes" && /赤脚|赤足|光脚/.test(currentLook))) continue;
    const name = gearName(outfit[slot]) || gearName(hints[slot]);
    if (name) attire.worn[slot] = { slot, name, state: "worn" };
  }
  const result: Card = { ...next, attire };
  delete result.outfit;
  if (requested || wrapped) delete result.autoOutfit;
  else result.autoOutfit = JSON.stringify(attire.worn);
  return result;
}

/** 幂等补齐一张 NPC 角色卡缺失的衣服 / 装备 / 本事 / 记忆策略（不覆盖已有数据） */
export function hydrateNpcProfile<T extends Record<string, any>>(sheet: T): {
  sheet: T & Record<string, any>;
  changed: boolean;
  initialRepute: { fame: number; corruption: number; marks: string[] };
  memoryPolicy: NpcMemoryPolicy;
} {
  const tier = classifyNpcTier(sheet);
  const memoryPolicy = memoryPolicyFor(tier);
  const caps = generateNpcCapabilities(sheet);
  const dressed = dressCard(sheet);
  let next: Record<string, any> = { ...dressed };
  let changed = dressed !== sheet;
  // 核心 NPC 缺兵刃/本事时按境界补齐（路人留空不乱编）
  if (tier === "core") {
    if ((!Array.isArray(next.weapons) || next.weapons.length === 0) && caps.weapons.length > 0) {
      next.weapons = caps.weapons;
      changed = true;
    }
    if ((!Array.isArray(next.abilities) || next.abilities.length === 0) && caps.abilities.length > 0) {
      next.abilities = caps.abilities;
      changed = true;
    }
  }
  if (!next.memoryPolicy) {
    next.memoryPolicy = memoryPolicy;
    changed = true;
  } else if (tier === "core" && next.memoryPolicy.tier !== "core") {
    // v3.92.0（P4）：路人多章复现升级为核心——策略必须跟着升级，否则还按 3 条胶囊、不写自述。
    next.memoryPolicy = memoryPolicy;
    changed = true;
  }
  const npcName = typeof next.name === "string" ? next.name.trim() : "";
  if (npcName) {
    const withBase = applyFixedAppearanceBaseline(npcName, next);
    if (withBase.appearance !== next.appearance || withBase.appearanceProfile !== next.appearanceProfile || withBase.attireProfile !== next.attireProfile) {
      next = withBase;
      changed = true;
    }
  }
  const withLook = ensureStructuredAppearanceFields(next);
  if (withLook.appearanceProfile !== next.appearanceProfile || withLook.attireProfile !== next.attireProfile) {
    next = withLook;
    changed = true;
  }
  return { sheet: next as T, changed, initialRepute: caps.initialRepute, memoryPolicy };
}

/** 读一张卡当前生效的记忆等级：显式策略优先（core 不回退），缺省用分类。 */
export function resolveMemoryTier(sheet: Record<string, any> | null | undefined): NpcTier {
  if (!sheet) return "regular";
  const policyTier = sheet.memoryPolicy && typeof sheet.memoryPolicy === "object" ? sheet.memoryPolicy.tier : undefined;
  if (policyTier === "core") return "core";
  if (policyTier === "regular") {
    // 分类已达 core（玩家 / 镇里正式 NPC / 多章）时仍以 core 为准，但不主动把 core 降回 regular。
    return classifyNpcTier(sheet as NpcSeedInput) === "core" ? "core" : "regular";
  }
  return classifyNpcTier(sheet as NpcSeedInput);
}

/**
 * v3.92.0（P4）：登记「这一章他在场」。
 * - 用 seenChapters 去重记录出场章号（旧卡以 experiences 的章号补种子）；
 * - 第二章起自动升级 tier: "core"，用 hydrateNpcProfile 补齐衣裳/兵刃/本事（不覆盖已有字段）；
 * - 路人已有的 experiences / capsule / biography 一律保留，不清空。
 */
export function registerNpcAppearance<T extends Record<string, any>>(
  sheet: T,
  chapterIndex: number,
): { sheet: T; tier: NpcTier; upgraded: boolean } {
  const seen = new Set<number>();
  const push = (v: unknown) => {
    const n = Math.trunc(Number(v));
    if (Number.isFinite(n) && n > 0) seen.add(n);
  };
  if (Array.isArray(sheet.seenChapters)) for (const c of sheet.seenChapters) push(c);
  if (Array.isArray(sheet.experiences)) for (const e of sheet.experiences) push(e && e.chapter);
  push(chapterIndex);
  const prevCount = Math.max(0, Math.trunc(Number(sheet.chapterCount)) || 0);
  const chapterCount = Math.max(prevCount, seen.size);
  const beforeTier = resolveMemoryTier(sheet);
  let next: Record<string, any> = {
    ...sheet,
    chapterCount,
    seenChapters: Array.from(seen).sort((a, b) => a - b),
  };
  let tier = beforeTier;
  let upgraded = false;
  if (chapterCount >= 2 || beforeTier === "core") tier = "core";
  if (tier === "core") {
    if (sheet.memoryPolicy && sheet.memoryPolicy.tier === "regular") upgraded = true;
    if (beforeTier !== "core" || upgraded || !sheet.memoryPolicy) {
      // 补齐缺失档案；已有字段由 hydrateNpcProfile 保证不被覆盖。
      const hy = hydrateNpcProfile(next);
      next = { ...hy.sheet, memoryPolicy: memoryPolicyFor("core"), chapterCount, seenChapters: next.seenChapters };
      if (beforeTier !== "core") upgraded = true;
    }
  } else if (!next.memoryPolicy) {
    next.memoryPolicy = memoryPolicyFor("regular");
  }
  return { sheet: next as T, tier, upgraded };
}

/**
 * v3.92.0（P4）：给 capsule-memory 的写入方一张「谁是什么等级」的表。
 * 默认排除玩家本人——玩家的行踪不是被降本的对象；没有策略的卡按 classify 推。
 */
export function memoryTiersOf(
  sheets: Record<string, any> | null | undefined,
  excludeName?: string,
): Record<string, NpcTier> {
  const out: Record<string, NpcTier> = {};
  if (!sheets || typeof sheets !== "object") return out;
  for (const [name, raw] of Object.entries(sheets)) {
    if (!name || name === excludeName) continue;
    if (!raw || typeof raw !== "object" || raw.isPlayer) continue;
    out[name] = resolveMemoryTier(raw);
  }
  return out;
}
