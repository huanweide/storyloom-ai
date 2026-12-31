/**
 * world-substance.ts —— 六大系统统一底座（世界观基调 / 反水货质量闸门 / 实物与角色实力实装）
 *
 * 职责：
 *   1. 从世界标题、前史、世界卡与势力提取 WorldTone（修仙/武侠/古风权谋/奇幻/现代），拦截串戏设定。
 *   2. 反死鱼/反水货/反开挂质量闸门：物品、传闻、武功须有真实用途、悬念或限制代价。
 *   3. 实物实装构造器（materializeFieldItem / materializeTreasureItem）：按品级硬封顶，产出可装备、可使用、可参悟的 GameItem。
 *   4. 角色实力实装构造器（materializeCharacterPower）：写入 realm / abilities / abilityLimits / powerPanel / study.lessons / attire.worn。
 *
 * 纯函数、确定性、零运行时依赖。
 */

import { patchPower } from "./power-panel";
import { categoryOf } from "./study-catalog";
import type { GameItem } from "./types";

export type WorldTone = "xianxia" | "wuxia" | "historical" | "fantasy" | "modern";
export type ItemRarity = "common" | "fine" | "rare" | "legend";
export type FieldItemKind = "weapon" | "armor" | "accessory" | "outer" | "consumable" | "manual" | "artifact";

export interface WorldToneInfo {
  tone: WorldTone;
  label: string;
  currency: string;
  realms: string[];
  forbiddenHint: string;
  /** 现代世界若原文含灵气复苏/都市修仙等明确设定，放宽修仙词校验 */
  allowHybridXianxia?: boolean;
}

export const RARITY_CAPS: Readonly<Record<ItemRarity, { atk: number; def: number; hp: number; qi: number; speed: number }>> = {
  common: { atk: 3, def: 3, hp: 10, qi: 8, speed: 1 },
  fine: { atk: 6, def: 5, hp: 20, qi: 14, speed: 2 },
  rare: { atk: 10, def: 8, hp: 32, qi: 22, speed: 3 },
  legend: { atk: 14, def: 11, hp: 45, qi: 30, speed: 4 },
};

const RARITY_DURABILITY: Readonly<Record<ItemRarity, number>> = {
  common: 40,
  fine: 60,
  rare: 80,
  legend: 100,
};

function clampInt(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function cleanStr(v: unknown, max = 120): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** 从世界资料推导基调、币名、境界阶梯与禁忌提示 */
export function deriveWorldTone(input: {
  title?: string;
  sourceSnapshot?: string | null;
  worldCards?: ReadonlyArray<{ title?: string; content?: string }>;
  factions?: ReadonlyArray<string>;
}): WorldToneInfo {
  let snapText = "";
  if (input.sourceSnapshot) {
    try {
      const snap = JSON.parse(input.sourceSnapshot) as Record<string, unknown>;
      snapText = [snap?.synopsis, snap?.bookName, snap?.genre, snap?.tone, snap?.setting]
        .filter((x) => typeof x === "string")
        .join(" ");
    } catch {
      snapText = String(input.sourceSnapshot).slice(0, 600);
    }
  }
  const cardText = (input.worldCards || [])
    .slice(0, 12)
    .map((c) => `${c.title || ""} ${String(c.content || "").slice(0, 160)}`)
    .join(" ");
  const rawText = `${input.title || ""} ${snapText} ${cardText} ${(input.factions || []).join(" ")}`;
  // 先剥离否定设定（如「无修仙法术」「非魔法世界」），避免否定句反向误判世界观！
  const text = rawText.replace(/(?:无|没有|并非|不含|不存在|禁绝|绝无)(?:任何)?(?:修仙|修真|仙侠|灵气|法术|魔法|奥术|机甲|枪械|修仙法术|仙术)/g, "");

  const allowHybridXianxia = /灵气复苏|都市修仙|修真都市|现代修仙|高武都市/.test(text);
  const hasModern = /现代|都市|赛博|校园|公司|警局|地铁|手机|高铁|财阀|黑客|枪战|末世丧尸/.test(text);
  const hasFantasy = /魔法|法师|骑士|巨龙|精灵|魔导|圣殿|魔兽|奥术|魔王|工会/.test(text);
  const hasXianxia = /修仙|修真|仙侠|灵气|金丹|元婴|筑基|化神|渡劫|飞升|丹田|灵脉|灵石|宗门|秘境|道侣|仙宗|修士/.test(text);
  const hasWuxia = /武侠|江湖|镖局|大侠|门派|内力|轻功|盟主|刀客|剑客|暗器|少林|武林|山庄/.test(text);

  if (hasModern) {
    return {
      tone: "modern",
      label: allowHybridXianxia ? "都市超凡" : "现代",
      currency: "信用点",
      realms: allowHybridXianxia ? ["初觉", "炼体", "凝气", "筑基", "金丹"] : ["素人", "好手", "老练", "顶尖"],
      forbiddenHint: allowHybridXianxia ? "禁违背都市常识的古代帝制称谓" : "禁出现修仙飞剑、金丹元婴、宗门渡劫等玄幻词",
      allowHybridXianxia,
    };
  }
  if (hasFantasy) {
    return {
      tone: "fantasy",
      label: "奇幻",
      currency: "金币",
      realms: ["学徒", "见习", "正式", "高阶", "大导师", "传奇"],
      forbiddenHint: "禁出现现代枪械电子词与中式元婴飞升词",
    };
  }
  if (hasXianxia) {
    return {
      tone: "xianxia",
      label: "修仙",
      currency: "灵石",
      realms: ["凡人", "炼气", "筑基", "金丹", "元婴", "化神", "炼虚", "合体", "大乘"],
      forbiddenHint: "禁出现现代枪械、手机、电脑、机甲等科技词",
    };
  }
  if (hasWuxia) {
    return {
      tone: "wuxia",
      label: "武侠江湖",
      currency: "银两",
      realms: ["三流", "二流", "一流", "先天", "宗师", "大宗师"],
      forbiddenHint: "禁出现元婴、化神、渡劫、飞剑、储物戒等高魔修仙词，及现代科技词",
    };
  }
  return {
    tone: "historical",
    label: "古风权谋",
    currency: "银两",
    realms: ["布衣", "练家", "好手", "骁将", "名宿"],
    forbiddenHint: "禁出现元婴、化神、渡劫、飞剑、灵脉、储物戒等高魔修仙词，及现代科技词",
  };
}

const MODERN_TECH_RE = /手枪|步枪|机枪|冲锋枪|狙击枪|导弹|火箭筒|核弹|智能手机|电脑|笔记本电脑|机甲|无人机|激光枪|充电宝/;
const HIGH_XIANXIA_RE = /元婴|化神|渡劫|大乘|炼虚|合体|飞剑|储物戒|乾坤袋|御剑飞行|灵脉|元神出窍|仙帝|渡劫期/;
const WUXIA_XIANXIA_RE = /元婴|化神|渡劫|大乘|炼虚|合体|金丹|筑基|炼气|练气|灵石|飞剑|储物戒|乾坤袋|御剑飞行|灵脉|元神出窍|仙帝|渡劫期/;
const XIANXIA_RE_FOR_MODERN = /元婴|化神|渡劫|大乘|飞剑|金丹|御剑|宗门大比|储物戒|灵石矿/;

/** 检查文本是否符合本局世界观基调，拦截串戏词 */
export function checkSettingConsistency(
  text: string,
  tone: WorldTone,
  opts?: { allowHybridXianxia?: boolean },
): { ok: boolean; reason?: string } {
  const s = String(text || "");
  if (!s.trim()) return { ok: true };
  if (tone === "wuxia" || tone === "historical") {
    const mTech = s.match(MODERN_TECH_RE);
    if (mTech) return { ok: false, reason: `古风世界不可出现现代器物「${mTech[0]}」` };
    const mXian = s.match(tone === "wuxia" ? WUXIA_XIANXIA_RE : HIGH_XIANXIA_RE);
    if (mXian) return { ok: false, reason: `${tone === "wuxia" ? "武侠" : "古风"}世界不可出现高魔修仙词「${mXian[0]}」` };
  } else if (tone === "xianxia" || tone === "fantasy") {
    const mTech = s.match(MODERN_TECH_RE);
    if (mTech) return { ok: false, reason: `此处世界观不可出现现代科技词「${mTech[0]}」` };
  } else if (tone === "modern" && !opts?.allowHybridXianxia) {
    const mXian = s.match(XIANXIA_RE_FOR_MODERN);
    if (mXian) return { ok: false, reason: `现代世界不可出现修仙词「${mXian[0]}」` };
  }
  return { ok: true };
}

/** 垃圾水货黑名单（反“死鱼”闸门） */
const TRASH_ITEM_RE = /^(?:一条|一根|一块|一只|半个|几个)?(?:死鱼|臭鱼|烂鱼|死虾|死耗子|死老鼠|死虫子?|烂草鞋|破草鞋|破鞋|烂木头|朽木|枯枝|树枝|树叶|枯叶|碎石子?|小石头|石头|石子|泥巴|泥块|沙子|尘土|灰尘|杂草|野草|废纸|破纸|废布|破布条|空碗|空瓶子?|空罐子?|空盒子?|垃圾|废物|破烂|剩饭|剩菜|馊饭|馊水|半块馍|发霉的?|无用之物)$/;
const EMPTY_PLACEHOLDER_RE = /^(?:无|暂无|未知|未详|没有|无特殊(?:物品|技能|能力|本领|限制)?|普通物品|普通物件|随身物品|随身杂物|杂物|奇怪的东西|神秘物品|东西|物件|道具)$/;

/** 物品实质性校验：拦截死鱼废品与空洞占位，不误杀皱信封/铜牌/铜星盘等有剧情用途的信物 */
export function validateItemSubstance(item: { name: string; desc?: string; kind?: string }): { ok: boolean; reason?: string } {
  const name = cleanStr(item.name, 40);
  if (name.length < 2) return { ok: false, reason: "物件名称过短" };
  if (EMPTY_PLACEHOLDER_RE.test(name)) return { ok: false, reason: `不可使用空洞物件名「${name}」` };
  if (TRASH_ITEM_RE.test(name) || /(?:死鱼|臭鱼|烂草鞋|破草鞋|剩饭剩菜|一堆垃圾|一坨泥)/.test(name)) {
    return { ok: false, reason: `「${name}」属于无意义水货废品，请换成有来历或实用价值的器物、信物、丹药、装备或秘籍` };
  }
  if (item.desc !== undefined) {
    const desc = cleanStr(item.desc, 160);
    if (desc.length < 4 || EMPTY_PLACEHOLDER_RE.test(desc) || desc === name) {
      return { ok: false, reason: `「${name}」缺少具体来历或用途说明` };
    }
    if (/(?:没什么用|毫无用处|只是一条死鱼|烂了不能用|纯属废品|随处可见的垃圾)/.test(desc)) {
      return { ok: false, reason: `「${name}」用途无效，请写清可介入的价值或作用` };
    }
  }
  return { ok: true };
}

const BORING_RUMOR_RE = /(?:只是一条死鱼|去看发现是.*死鱼|风平浪静|一切如常|一切正常|无事发生|没什么事发生|什么都没发生|路边摔了一跤|吃了顿饭|喝了杯茶|打了个哈欠|睡了一觉|天气不错|太阳升起)/;
const RUMOR_SUBSTANCE_RE = /(?:失踪|被杀|遇害|伏击|截杀|现世|开启|封印|秘境|遗迹|古冢|矿脉|宝物|异宝|秘籍|残卷|剑谱|刀谱|神兵|盟主|宗主|长老|堂主|叛徒|密信|账册|名册|求援|拦路|追杀|争宝|僵持|悬赏|比武|拍卖|毒|阵法|兵权|易主|被毁|围城|夺|藏|暗算|交易|欠|失窃|旧怨|报仇|托付|传话|急信|密谋|私会|异象|重伤)/;

/** 传闻/世界新闻实质性校验：拦截空洞段子与无戏肉废话 */
export function validateRumorSubstance(text: string): { ok: boolean; reason?: string } {
  const s = cleanStr(text, 240);
  if (s.length < 10) return { ok: false, reason: "传闻或大事内容过短，缺乏具体动态" };
  if (BORING_RUMOR_RE.test(s)) return { ok: false, reason: "传闻流于平庸无戏肉，请提供可介入的冲突、机缘、秘宝或人物动向" };
  if (!RUMOR_SUBSTANCE_RE.test(s) && s.length < 18) {
    return { ok: false, reason: "传闻缺少实质线索、利益或冲突焦点" };
  }
  return { ok: true };
}

const OVERPOWERED_ART_RE = /(?:一招必死|绝对无敌|秒杀一切|天下无敌|无条件免疫|无限真气|百分百命中|永不消耗|一击必杀任何|无视一切防御|免死金牌|无限生命)/;

/** 武功/本领实质性校验：拦截空壳与无代价开挂词，强制保留限制与代价 */
export function validateArtSubstance(art: { name: string; limit?: string; desc?: string }): { ok: boolean; reason?: string } {
  const name = cleanStr(art.name, 48);
  if (name.length < 2 || EMPTY_PLACEHOLDER_RE.test(name)) {
    return { ok: false, reason: "缺少具体的武功或谋生本领名称" };
  }
  if (/^(?:普通攻击|平砍|乱打|发呆|睡觉|吃饭)$/.test(name)) {
    return { ok: false, reason: `「${name}」不算可实装的本领` };
  }
  const combined = `${name} ${art.limit || ""} ${art.desc || ""}`;
  const mOp = combined.match(OVERPOWERED_ART_RE);
  if (mOp) {
    return { ok: false, reason: `招式存在失衡开挂描述「${mOp[0]}」，须改为有条件、代价和反制的本领` };
  }
  if (art.limit !== undefined) {
    const limit = cleanStr(art.limit, 140);
    if (limit.length < 2 || EMPTY_PLACEHOLDER_RE.test(limit) || /^(?:无限制|无代价|没有弱点|无弱点|无破绽)$/.test(limit)) {
      return { ok: false, reason: `「${name}」必须写清实际的使用条件、代价或反制` };
    }
  }
  return { ok: true };
}

function inferRarity(raw: string | undefined, text: string, value?: number): ItemRarity {
  if (raw === "legend" || raw === "rare" || raw === "fine" || raw === "common") return raw;
  if ((value ?? 0) >= 480 || /绝世|太阴|赤霞|神器|仙器|天阶|传世|母矿|玉印|古宝|残卷|真经|无上/.test(text)) return "legend";
  if ((value ?? 0) >= 240 || /珍品|玄铁|寒玉|玉简|神兵|宝甲|秘籍|法宝|丹王|古镜|鉴心/.test(text)) return "rare";
  if ((value ?? 0) >= 80 || /精钢|精铁|名刀|名剑|良药|金创|佩|环|星盘|铜牌|令牌|阵盘|护心/.test(text)) return "fine";
  return "common";
}

function inferItemKind(explicit: FieldItemKind | undefined, name: string, desc: string): FieldItemKind {
  if (explicit) return explicit;
  const text = `${name} ${desc}`;
  if (/秘籍|功法|心法|剑谱|刀谱|拳谱|枪谱|身法|真解|残页|残卷|残经|残篇|古卷|孤本|经卷|玉简|谱录|宝典|秘录|法诀|口诀/.test(name)) return "manual";
  if (/丹|药|散|丸|膏|露|伤药|止血|绷带|急救包|疗伤|解毒|灵液/.test(name)) return "consumable";
  if (/护甲|甲|铠|盔|护心镜|护胸|软甲|铁衣|盾/.test(name)) return "armor";
  if (/剑|刀|枪|棍|棒|弓|匕|矛|戟|斧|鞭|扇|弩|刃|锤|刺|杖|镐|尺|锅铲|铁铲|剪|钩/.test(name)) return "weapon";
  if (/袍|衫|衣|披风|斗篷|大氅|蓑衣|劲装|裙|裤|靴|鞋|履/.test(name)) return "outer";
  if (/符|镖|针|雷|阵盘|阵旗|印|镜|铃|笛|炉|塔|鼎|钟|盘/.test(name)) return "artifact";
  if (/玉|佩|簪|钗|戒|环|链|令|牌|带|扣|囊|坠|珠|星盘/.test(name) || /护身|佩饰|信物|令牌/.test(text)) return "accessory";
  return "accessory";
}

function deriveArtName(manualName: string, explicit?: string): string {
  if (explicit && cleanStr(explicit, 28)) return cleanStr(explicit, 28);
  const cleaned = cleanStr(manualName, 26)
    .replace(/(?:残页|残卷|古卷|玉简|副本|秘籍|谱录)$/, "")
    .trim();
  return cleaned || cleanStr(manualName, 26) || "无名法诀";
}

export interface MaterializeItemInput {
  name: string;
  desc: string;
  owner: string;
  round: number;
  fieldItemId?: string;
  kind?: FieldItemKind;
  rarity?: ItemRarity;
  value?: number;
  quantity?: number;
  equipped?: boolean;
  source?: string;
  artName?: string;
  artGrade?: string;
  artLimit?: string;
}

/** 构造实装 GameItem：自动赋槽位、品级、封顶属性、耐久与可用效果 */
export function materializeFieldItem(input: MaterializeItemInput): GameItem {
  const name = cleanStr(input.name, 40);
  const desc = cleanStr(input.desc, 160) || name;
  const kind = inferItemKind(input.kind, name, desc);
  const rarity = inferRarity(input.rarity, `${name} ${desc}`, input.value);
  const cap = RARITY_CAPS[rarity];
  const durability = RARITY_DURABILITY[rarity];
  const baseQty = Math.max(1, Math.trunc(Number(input.quantity) || 1));

  const item: GameItem = {
    name,
    owner: input.owner,
    quantity: baseQty,
    category: kind === "consumable" ? "consumable" : kind === "manual" ? "manual" : "equipment",
    source: cleanStr(input.source || desc, 120),
    description: desc,
    acquiredRound: Math.max(0, Math.trunc(input.round || 0)),
    rarity,
    ...(input.fieldItemId ? { fieldItemId: input.fieldItemId } : {}),
    ...(input.value && input.value > 0 ? { price: Math.trunc(input.value) } : {}),
  };

  if (kind === "weapon") {
    item.slot = "weapon";
    item.effect = {
      atk: clampInt(Math.round(cap.atk * 0.8), 1, cap.atk),
      ...(rarity === "rare" || rarity === "legend" ? { speed: clampInt(cap.speed - 1, 0, cap.speed) } : {}),
    };
    item.durability = durability;
    item.maxDurability = durability;
    if (input.equipped !== false && input.owner !== "主角") item.equipped = true;
  } else if (kind === "armor") {
    item.slot = "armor";
    item.effect = {
      def: clampInt(Math.round(cap.def * 0.85), 1, cap.def),
      hp: clampInt(Math.round(cap.hp * 0.8), 4, cap.hp),
    };
    item.durability = durability;
    item.maxDurability = durability;
    if (input.equipped !== false && input.owner !== "主角") item.equipped = true;
  } else if (kind === "outer") {
    item.slot = "outer";
    item.effect = {
      def: clampInt(Math.round(cap.def * 0.5), 1, cap.def),
      hp: clampInt(Math.round(cap.hp * 0.5), 2, cap.hp),
    };
    item.durability = durability;
    item.maxDurability = durability;
    if (input.equipped !== false && input.owner !== "主角") item.equipped = true;
  } else if (kind === "accessory") {
    item.slot = "accessory";
    item.effect = {
      qi: clampInt(Math.round(cap.qi * 0.65), 2, cap.qi),
      ...(rarity !== "common" ? { def: clampInt(Math.round(cap.def * 0.35), 1, cap.def) } : {}),
    };
    item.durability = durability;
    item.maxDurability = durability;
    if (input.equipped !== false && input.owner !== "主角") item.equipped = true;
  } else if (kind === "consumable") {
    const isQi = /回气|聚气|灵丹|真气|补气|凝神|蓝/.test(`${name} ${desc}`);
    const isDispel = /解毒|清心|祛毒|醒神/.test(`${name} ${desc}`);
    const uKind = isDispel ? "dispel" : isQi ? "qi" : "heal";
    const power = uKind === "qi"
      ? clampInt(12 + cap.qi * 0.6, 10, 30)
      : uKind === "dispel"
        ? clampInt(10 + cap.hp * 0.4, 8, 22)
        : clampInt(15 + cap.hp * 0.7, 15, 45);
    item.usable = { kind: uKind, power, desc, cost: "消耗 1 份" };
  } else if (kind === "artifact") {
    const isBreak = /破甲|破防|雷|震|裂|击/.test(`${name} ${desc}`);
    const isShield = !isBreak && /阵盘|阵旗|钟|罩|镜|护体|防御|护身|守/.test(`${name} ${desc}`);
    const uKind = isBreak ? "break" : isShield ? "shield" : "damage";
    const charges = rarity === "legend" ? 5 : rarity === "rare" ? 4 : 3;
    item.slot = "accessory";
    item.effect = isShield
      ? { def: clampInt(Math.round(cap.def * 0.7), 1, cap.def), qi: clampInt(Math.round(cap.qi * 0.5), 2, cap.qi) }
      : { atk: clampInt(Math.round(cap.atk * 0.6), 1, cap.atk), qi: clampInt(Math.round(cap.qi * 0.5), 2, cap.qi) };
    item.durability = durability;
    item.maxDurability = durability;
    item.usable = {
      kind: uKind,
      power: uKind === "shield" ? clampInt(10 + cap.def * 2, 10, 30) : clampInt(10 + cap.atk * 1.1, 8, 24),
      desc,
      cost: "消耗 1 次灵韵充能",
      charges,
      maxCharges: charges,
    };
  } else if (kind === "manual") {
    const artName = deriveArtName(name, input.artName);
    item.usable = {
      kind: "manual",
      power: 0,
      desc,
      artName,
      artGrade: cleanStr(input.artGrade || (rarity === "legend" ? "绝品" : rarity === "rare" ? "上品" : "中品"), 16),
      artLimit: cleanStr(input.artLimit || "耗气较重，未登堂前不宜临阵强催", 120),
    };
  }

  return item;
}

/** 把世界大事宝物转换为带唯一 fieldItemId 的实装 GameItem（防重复发放） */
export function materializeTreasureItem(
  treasure: { id: string; name: string; kind: string; value: number; desc: string },
  owner: string,
  round: number,
): GameItem {
  const mappedKind: FieldItemKind =
    treasure.kind === "manual" ? "manual"
      : treasure.kind === "relic" ? "artifact"
        : treasure.kind === "ore" ? "accessory"
          : "artifact";
  return materializeFieldItem({
    name: treasure.name,
    desc: treasure.desc,
    owner,
    round,
    fieldItemId: `treasure:${treasure.id}`,
    kind: mappedKind,
    value: treasure.value,
    source: `奇遇所得：${treasure.desc.slice(0, 60)}`,
    quantity: 1,
    equipped: false,
  });
}

export interface CharacterPowerInput {
  realm?: string;
  arts: Array<{
    name: string;
    limit?: string;
    grade?: string;
    mastery?: string;
    desc?: string;
    source?: string;
  }>;
  wear?: string;
  item?: GameItem;
  stage?: string;
  event?: string;
}

/** 实装角色实力：同步 realm / abilities / abilityLimits / powerPanel / study.lessons / attire.worn */
export function materializeCharacterPower(card: Record<string, any>, input: CharacterPowerInput): Record<string, any> {
  const realm = cleanStr(input.realm || card.realm || "", 32);
  if (realm) card.realm = realm;

  const existingAbilities = Array.isArray(card.abilities) ? card.abilities.filter((x: unknown) => typeof x === "string" && x.trim()) : [];
  const abilityLimits: Record<string, string> =
    card.abilityLimits && typeof card.abilityLimits === "object" && !Array.isArray(card.abilityLimits)
      ? { ...card.abilityLimits }
      : {};
  const existingLessons = Array.isArray(card.study?.lessons) ? [...card.study.lessons] : [];

  const panelArts: Array<{ name: string; grade: string; mastery: string; desc: string; source: string }> = [];
  for (const art of input.arts) {
    const name = cleanStr(art.name, 26);
    if (!name) continue;
    if (!existingAbilities.includes(name)) existingAbilities.push(name);
    const limit = cleanStr(art.limit || "", 120);
    if (limit) abilityLimits[name] = limit;
    const mastery = cleanStr(art.mastery || "大成", 16);
    const grade = cleanStr(art.grade || "上品", 16);
    const desc = cleanStr(art.desc || (limit ? `局限：${limit}` : `${name}，可临阵施展`), 72);
    const source = cleanStr(art.source || card.faction || "师承旧学", 36);
    panelArts.push({ name, grade, mastery, desc, source });

    if (!existingLessons.some((l: any) => l?.name === name)) {
      const xp = mastery === "化境" ? 9 : mastery === "大成" ? 6 : mastery === "小成" ? 4 : 3;
      existingLessons.push({
        name,
        category: categoryOf(name),
        source: "teach",
        teacher: source,
        xp,
        need: 3,
        stage: xp >= 8 ? "炉火纯青" : "登堂",
        defect: limit || undefined,
      });
    }
  }

  card.abilities = existingAbilities;
  card.abilityLimits = abilityLimits;
  card.study = { ...(card.study || {}), lessons: existingLessons };

  const equipmentNames = Array.isArray(card.powerPanel?.equipment) ? [...card.powerPanel.equipment] : [];
  if (input.item?.name && !equipmentNames.includes(input.item.name)) equipmentNames.push(input.item.name);

  card.powerPanel = patchPower(
    card,
    {
      realm: realm || undefined,
      title: card.role || card.title,
      overview: cleanStr(card.personality || card.background || "", 96),
      arts: panelArts,
      traits: input.arts
        .filter((a) => a.limit)
        .slice(0, 4)
        .map((a) => ({ name: cleanStr(a.name, 20), level: cleanStr(a.mastery || "受限", 16), desc: cleanStr(a.limit, 72) })),
      equipment: equipmentNames,
    },
    {
      event: input.event || "初遇显露",
      stage: input.stage || "现世",
      advance: true,
      practice: true,
    },
  );

  // 同步穿戴到 attire.worn（不覆盖已有自定义槽位）
  const prevAttire = card.attire && typeof card.attire === "object"
    ? card.attire
    : { worn: {}, off: {}, insertables: [] };
  const worn = prevAttire.worn && typeof prevAttire.worn === "object" ? { ...prevAttire.worn } : {};
  if (input.wear && !worn.outer) {
    worn.outer = { name: cleanStr(input.wear, 36), slot: "outer", state: "worn" };
  }
  if (input.item?.slot && ["weapon", "held", "armor", "accessory", "outer"].includes(input.item.slot)) {
    const slotKey = input.item.slot === "weapon" ? "held" : input.item.slot;
    if (!worn[slotKey] || input.item.equipped !== false) {
      worn[slotKey] = {
        name: input.item.name,
        slot: slotKey,
        state: "worn",
        ...(input.item.fieldItemId ? { itemId: input.item.fieldItemId } : {}),
      };
    }
  }
  if (card.attire || Object.keys(worn).length) card.attire = { ...prevAttire, worn };

  return card;
}
