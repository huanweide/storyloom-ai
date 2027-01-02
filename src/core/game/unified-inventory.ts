/**
 * unified-inventory.ts —— 统一物品栏与货币动态物品化（单一真相源）
 *
 * 目标：
 *   1. 把衣柜衣物、器具道具、货品、消耗品、货币全部收敛到同一套 InventoryItem 视角；
 *   2. 货币不再独立挂在旧钱囊里，而是作为 category="currency" 的动态数量物品存放在每个角色的背包中；
 *   3. 兼容老存档：自动迁移旧 extensions.economy.wallet 与 sheet.spiritStones/money 到背包货币物品；
 *   4. 所有金额读取/增减都经由本模块，确保交易、打赏、开店营收、掉落共用同一本账。
 */

import type { GameItem } from "./types";
import { isCityRelic } from "./city-relic";

export type UnifiedCategory = "all" | "clothing" | "tool" | "goods" | "consumable" | "currency";

export const UNIFIED_CATEGORY_ORDER: ReadonlyArray<UnifiedCategory> = [
  "all",
  "clothing",
  "tool",
  "goods",
  "consumable",
  "currency",
];

export const UNIFIED_CATEGORY_LABEL: Record<UnifiedCategory, string> = {
  all: "全部",
  clothing: "衣物",
  tool: "器具道具",
  goods: "货品",
  consumable: "消耗",
  currency: "货币",
};

export const UNIFIED_RARITY_LABEL: Record<string, string> = {
  common: "凡",
  fine: "良",
  rare: "珍",
  legend: "绝",
};

export interface UnifiedInventoryItem {
  id: string;
  name: string;
  owner: string;
  quantity: number;
  category: Exclude<UnifiedCategory, "all">;
  rawCategory: string;
  rarity: "common" | "fine" | "rare" | "legend";
  rarityLabel: string;
  tags: string[];
  description: string;
  price: number;
  worn: boolean;
  slot?: string;
  slotLabel?: string;
  equipped: boolean;
  damaged: boolean;
  hidden: boolean;
  source: string;
  craft?: GameItem["craft"];
  effect?: GameItem["effect"];
  usable?: GameItem["usable"];
  durability?: number;
  maxDurability?: number;
  imageUrl?: string;
  icon?: string;
}

const CLOTHING_RE = /袍|衫|裙|裤|衣|袄|披风|斗篷|靴|鞋|袜|丝袜|亵裤|内裤|抹胸|肚兜|纱|冠|簪|巾|甲|盔|裳|裳服/;
const TOOL_RE = /塞|拉珠|假阳具|阳具|眼罩|口球|项圈|缚绳|皮鞭|鞭|镣铐|铐|分腿器|牵绳|锁链|禁制符|调教|器具|手铐/;
const CONSUMABLE_RE = /丹|散|药|丸|膏|香|茶|酒|饼|糕|米|干粮|符|液|饮|肉/;
const CURRENCY_RE = /^(灵石|银两|铜钱|金币|银子|金镑|文钱)$/;

/** 判断一个物品是否属于货币物品 */
export function isCurrencyItem(item: Pick<GameItem, "name" | "category">, currencyName?: string): boolean {
  const c = String(item.category || "").toLowerCase();
  if (c === "currency") return true;
  const n = String(item.name || "").trim();
  if (currencyName && n === currencyName.trim()) return true;
  return CURRENCY_RE.test(n);
}

/** 规范化任意旧物品/衣物/器具到统一五分类之一 */
export function classifyUnifiedCategory(input: {
  name: string;
  category?: string;
  slot?: string;
  tags?: string[];
  isGarment?: boolean;
}): Exclude<UnifiedCategory, "all"> {
  const name = String(input.name || "").trim();
  const cat = String(input.category || "").toLowerCase();
  const tagText = (input.tags || []).join(" ");
  if (cat === "currency" || CURRENCY_RE.test(name)) return "currency";
  if (cat === "tool" || cat === "intimate" || TOOL_RE.test(name) || /器具|束缚|堵口|后穴|调教/.test(tagText)) return "tool";
  if (input.isGarment || cat === "clothing" || cat === "garment" || cat === "armor" || input.slot || CLOTHING_RE.test(name)) {
    return "clothing";
  }
  if (cat === "consumable" || cat === "medicine" || cat === "food" || CONSUMABLE_RE.test(name)) return "consumable";
  if (cat === "goods" || cat === "commodity" || cat === "quest" || cat === "other" || cat === "equipment") {
    return cat === "equipment" && !TOOL_RE.test(name) ? "clothing" : "goods";
  }
  return "goods";
}

function normalizeRarity(raw: unknown): "common" | "fine" | "rare" | "legend" {
  const s = String(raw || "").toLowerCase();
  if (s === "legend" || s === "绝") return "legend";
  if (s === "rare" || s === "珍") return "rare";
  if (s === "fine" || s === "良") return "fine";
  return "common";
}

function stableId(owner: string, name: string, cat: string): string {
  return `${owner}::${cat}::${name}`;
}

/** 从角色卡穿戴信息提取已穿戴物品名集合 */
export function wornNamesFromAttire(attire: unknown): Map<string, { slot: string; state: string }> {
  const map = new Map<string, { slot: string; state: string }>();
  if (!attire || typeof attire !== "object") return map;
  const worn = (attire as Record<string, any>).worn;
  if (worn && typeof worn === "object") {
    for (const [slot, entry] of Object.entries(worn)) {
      if (!entry || typeof entry !== "object") continue;
      const name = String((entry as any).name || "").trim();
      const state = String((entry as any).state || "worn");
      if (name && state !== "off") map.set(name, { slot, state });
    }
  }
  const insertables = (attire as Record<string, any>).insertables;
  if (Array.isArray(insertables)) {
    for (const ins of insertables) {
      const name = String(ins?.name || "").trim();
      if (name) map.set(name, { slot: `insert:${String(ins?.where || "rear")}`, state: "worn" });
    }
  }
  return map;
}

const SLOT_ZH: Record<string, string> = {
  armor: "甲胄",
  outer: "外袍",
  top: "上衫",
  bottom: "下裳",
  intimate: "里衣",
  underwear: "内裤",
  hosiery: "腿袜",
  shoes: "鞋袜",
  accessory: "配饰",
  held: "手持",
  "insert:rear": "后穴佩戴",
  "insert:front": "前穴佩戴",
  "insert:mouth": "口中佩戴",
};

/** 统一物品图像 URL（共用同一个后端哈希缓存接口） */
export function unifiedItemImageUrl(sagaId: string, name: string, opts?: { personName?: string; category?: string }): string {
  if (!sagaId || !name) return "";
  const params = new URLSearchParams({ name });
  if (opts?.personName) params.set("with", opts.personName);
  if (opts?.category) params.set("category", opts.category);
  return `/api/game/saga/${encodeURIComponent(sagaId)}/items/image?${params.toString()}`;
}

/** 把背包条目 + 穿戴态归一成统一物品列表（可选按分类筛选） */
export function buildUnifiedInventory(input: {
  items: GameItem[];
  owner: string;
  currencyName?: string;
  attire?: unknown;
  sagaId?: string;
  garmentImages?: Record<string, string>;
  filter?: UnifiedCategory;
  /** 防止旧衣装记录重新补出旁人的藏品和已经转手的实物。 */
  concealed?: ReadonlySet<string>;
}): UnifiedInventoryItem[] {
  const { owner, attire, sagaId, garmentImages } = input;
  const wornMap = wornNamesFromAttire(attire);
  const off = (attire as {off?:Record<string,string>} | null)?.off;
  const removed = new Set(Object.values(off ?? {}));
  const bySlot = (attire as { worn?: Record<string, { itemId?: string; state?: string }> } | null)?.worn;
  const craftIds = new Set(input.items.flatMap(it => it?.craft?.id ? [it.craft.id] : []));
  // 已有实物按编号对照；旧名账不再为同名衣物重复标记穿戴。
  for (const [name, { slot }] of wornMap) {
    const id = bySlot?.[slot]?.itemId;
    if ((typeof id === "string" && (id.startsWith("wf:") || craftIds.has(id) || input.concealed?.has(id))) || input.concealed?.has(name)) wornMap.delete(name);
  }
  const out: UnifiedInventoryItem[] = [];
  const seenNames = new Set<string>();
  const itemIds = new Set<string>();

  for (const raw of input.items || []) {
    if (!raw || typeof raw !== "object") continue;
    const itemOwner = String(raw.owner || "主角").trim() || "主角";
    if (itemOwner !== owner) continue;
    const name = String(raw.name || "").trim();
    if (!name) continue;
    // 抓获凭据不参与物品分类，也不能由旧穿戴账补为衣甲。
    if (raw.captiveId) {
      wornMap.delete(name);
      continue;
    }
    // 早期秘境只写 desc 和名称，已耗尽的物品仍按零份处理。
    const legacyLoot = raw.category === "quest" && raw.quantity == null && "desc" in raw;
    const qty = legacyLoot ? 1 : Math.max(0, Math.round(Number(raw.quantity) || 0));
    if (qty <= 0) continue;

    const craft = raw.craft?.id ? raw.craft : undefined;
    const wornHit = craft
      ? bySlot?.[craft.slot]?.itemId === craft.id && bySlot[craft.slot].state !== "off" ? craft : undefined
      : wornMap.get(name);
    const equipped = craft
      ? !raw.damaged && craft.durability > 0 && !!wornHit && bySlot?.[craft.slot]?.state === "worn"
      : !!wornHit || (!!raw.equipped && !removed.has(name));
    const category = isCurrencyItem(raw, input.currencyName)
      ? "currency"
      : classifyUnifiedCategory({
          name,
          category: raw.category,
          slot: craft?.slot || (raw as any).slot || wornHit?.slot,
          tags: Array.isArray((raw as any).tags) ? (raw as any).tags : undefined,
        });
    const rarity = normalizeRarity((raw as any).rarity);
    const tags = Array.isArray((raw as any).tags)
      ? (raw as any).tags.map((t: unknown) => String(t).trim()).filter(Boolean)
      : [];
    if (raw.custom && !tags.includes("自制")) tags.push("自制");
    if (raw.bound && !tags.includes(String(raw.bound))) tags.push(String(raw.bound));

    const imgUrl =
      (garmentImages && garmentImages[name]) ||
      (sagaId ? unifiedItemImageUrl(sagaId, name, { personName: owner, category }) : undefined);

    const baseId = craft?.id || (isCityRelic(raw) ? raw.cityRelic.id :
      raw.tradeLot && /^(?:lot|auction):[1-9]\d*$/.test(raw.tradeLot) ? raw.tradeLot : stableId(owner, name, category));
    let id=baseId, sequence=1;
    while (itemIds.has(id)) id=baseId+"#"+(++sequence);
    itemIds.add(id);
    out.push({
      id,
      craft, effect: raw.effect,
      ...(raw.usable ? { usable: raw.usable } : {}),
      ...(typeof raw.durability === "number" ? { durability: raw.durability } : {}),
      ...(typeof raw.maxDurability === "number" ? { maxDurability: raw.maxDurability } : {}),
      name,
      owner,
      quantity: qty,
      category,
      rawCategory: String(raw.category || category),
      rarity,
      rarityLabel: UNIFIED_RARITY_LABEL[rarity] || "凡",
      tags,
      description: String(raw.description || raw.source || "").trim(),
      price: Math.max(0, Math.round(Number(raw.price) || (category === "currency" ? 1 : 0))),
      worn: craft ? !!wornHit : equipped,
      slot: wornHit?.slot || (raw as any).slot,
      slotLabel: wornHit?.slot ? SLOT_ZH[wornHit.slot] || wornHit.slot : undefined,
      equipped,
      damaged: Boolean(raw.damaged),
      hidden: Boolean(raw.hidden),
      source: String(raw.source || "").trim(),
      imageUrl: imgUrl,
      icon: raw.icon,
    });
    seenNames.add(name);
  }

  // 把身上正穿着但旧背包尚未同步的衣物/器具补齐显示（单一真相源视图）
  for (const [name, info] of wornMap.entries()) {
    if (seenNames.has(name)) continue;
    const category = classifyUnifiedCategory({ name, slot: info.slot });
    const imgUrl =
      (garmentImages && garmentImages[name]) ||
      (sagaId ? unifiedItemImageUrl(sagaId, name, { personName: owner, category }) : undefined);
    out.push({
      id: stableId(owner, name, category),
      name,
      owner,
      quantity: 1,
      category,
      rawCategory: category,
      rarity: "common",
      rarityLabel: "凡",
      tags: ["穿戴中"],
      description: SLOT_ZH[info.slot] ? `此刻位于「${SLOT_ZH[info.slot]}」` : "此刻穿戴中",
      price: 0,
      worn: true,
      slot: info.slot,
      slotLabel: SLOT_ZH[info.slot] || info.slot,
      equipped: true,
      damaged: false,
      hidden: false,
      source: "角色穿戴",
      imageUrl: imgUrl,
    });
  }

  // 排序：货币置顶，其次穿戴中，再按分类顺序
  const catRank: Record<string, number> = { currency: 0, clothing: 1, tool: 2, consumable: 3, goods: 4 };
  out.sort((a, b) => {
    const cr = (catRank[a.category] ?? 9) - (catRank[b.category] ?? 9);
    if (cr !== 0) return cr;
    if (a.worn !== b.worn) return a.worn ? -1 : 1;
    return a.name.localeCompare(b.name, "zh-CN");
  });

  if (input.filter && input.filter !== "all") {
    return out.filter((it) => it.category === input.filter);
  }
  return out;
}

/** 读取指定角色背包里的主币余额（唯一真相源） */
export function readCurrencyAmount(items: GameItem[] | undefined | null, owner: string, currencyName: string): number {
  const cur = String(currencyName || "灵石").trim() || "灵石";
  const who = String(owner || "主角").trim() || "主角";
  let sum = 0;
  for (const it of items || []) {
    if (!it || typeof it !== "object") continue;
    const itemOwner = String(it.owner || "主角").trim() || "主角";
    if (itemOwner !== who) continue;
    if (it.name === cur && isCurrencyItem(it, cur)) {
      sum += Math.max(0, Math.round(Number(it.quantity) || 0));
    }
  }
  return sum;
}

/** 把某个角色的货币余额精确写入背包物品（设为 targetAmount；0 时移除或清零） */
export function syncWalletToCurrencyItem(
  items: GameItem[],
  owner: string,
  currencyName: string,
  targetAmount: number,
  round = 0,
): GameItem[] {
  const cur = String(currencyName || "灵石").trim() || "灵石";
  const who = String(owner || "主角").trim() || "主角";
  const amount = Math.max(0, Math.round(Number(targetAmount) || 0));
  const next: GameItem[] = [];
  let updated = false;

  for (const it of items || []) {
    if (!it || typeof it !== "object") continue;
    const itemOwner = String(it.owner || "主角").trim() || "主角";
    if (itemOwner === who && it.name === cur && isCurrencyItem(it, cur)) {
      if (!updated && amount > 0) {
        next.push({
          ...it,
          name: cur,
          owner: who,
          category: "currency",
          quantity: amount,
          price: 1,
        });
        updated = true;
      }
      // 合并重复的同名货币行，丢弃旧零额行
      continue;
    }
    next.push(it);
  }

  if (!updated && amount > 0) {
    next.push({
      name: cur,
      owner: who,
      category: "currency",
      quantity: amount,
      source: "随身货币账本",
      acquiredRound: round,
      description: `当前界通行主币「${cur}」`,
      price: 1,
    });
  }

  return next;
}

/** 增量调整某个角色的货币物品余额（防透支：余额不足时返回 ok:false 且原数组不变） */
export function adjustCurrencyItem(
  items: GameItem[],
  owner: string,
  currencyName: string,
  delta: number,
  round = 0,
): { ok: boolean; items: GameItem[]; balance: number; error?: string } {
  const cur = String(currencyName || "灵石").trim() || "灵石";
  const who = String(owner || "主角").trim() || "主角";
  const d = Math.round(Number(delta) || 0);
  const current = readCurrencyAmount(items, who, cur);
  const nextBalance = current + d;
  if (nextBalance < 0) {
    return { ok: false, items, balance: current, error: `${cur}不足（现有 ${current}，需 ${Math.abs(d)}）` };
  }
  return {
    ok: true,
    items: syncWalletToCurrencyItem(items, who, cur, nextBalance, round),
    balance: nextBalance,
  };
}

/** 按 NPC 身份/境界估算合理启动金（仅在老存档未记录其货币物品且无 money 字段时使用） */
export function seedNpcStartingCurrency(sheet: Record<string, any> | null | undefined): number {
  if (!sheet || typeof sheet !== "object") return 120;
  const rawMoney = Number(sheet.spiritStones ?? sheet.money);
  if (Number.isFinite(rawMoney) && rawMoney >= 0) return Math.round(rawMoney);

  const text = `${sheet.realm || ""} ${sheet.title || ""} ${sheet.role || ""}`;
  if (/大乘|渡劫|皇|帝|宗主|家主|教主/.test(text)) return 2600;
  if (/炼虚|合体|化神|掌柜|商贾|长老|城主|总管|王爷|侯爷/.test(text)) return 1200;
  if (/元婴|结丹|金丹|将军|统领|富|千金|公子/.test(text)) return 680;
  if (/筑基|管事|执事|教头|名医|镖头/.test(text)) return 320;
  if (/练气|炼气|弟子|护卫|丫鬟|小二|书生/.test(text)) return 120;
  return 180;
}

/**
 * 老存档无损迁移：
 *   - 若主角背包里还没有主币物品，把旧 `legacyWalletAmount` 迁入主角背包；
 *   - 若 NPC 背包里还没有主币物品，把 `sheet.spiritStones / money`（或按身份启动金）迁入 NPC 背包；
 *   - 绝不清零已有背包货币物品（幂等）。
 */
export function migrateLegacyEconomyToItems(input: {
  items: GameItem[];
  meName: string;
  currencyName: string;
  legacyWalletAmount?: number;
  sheets?: Record<string, any>;
  round?: number;
  seedMissingNpc?: boolean;
}): { items: GameItem[]; migrated: boolean } {
  const cur = String(input.currencyName || "灵石").trim() || "灵石";
  const me = String(input.meName || "主角").trim() || "主角";
  let next = Array.isArray(input.items) ? [...input.items] : [];
  let migrated = false;

  const hasMeRow = next.some(
    (it) => it && (String(it.owner || "主角").trim() || "主角") === me && it.name === cur && isCurrencyItem(it, cur),
  );
  if (!hasMeRow && Number.isFinite(Number(input.legacyWalletAmount)) && Number(input.legacyWalletAmount) > 0) {
    next = syncWalletToCurrencyItem(next, me, cur, Number(input.legacyWalletAmount), input.round || 0);
    migrated = true;
  }

  if (input.sheets && typeof input.sheets === "object") {
    for (const [name, sheet] of Object.entries(input.sheets)) {
      const npc = String(name || "").trim();
      if (!npc || npc === me) continue;
      const hasRow = next.some(
        (it) => it && (String(it.owner || "主角").trim() || "主角") === npc && it.name === cur && isCurrencyItem(it, cur),
      );
      if (hasRow) continue;
      const hasExplicit = sheet && (Number.isFinite(Number(sheet.spiritStones)) || Number.isFinite(Number(sheet.money)));
      if (!hasExplicit && !input.seedMissingNpc) continue;
      const amt = seedNpcStartingCurrency(sheet);
      if (amt > 0) {
        next = syncWalletToCurrencyItem(next, npc, cur, amt, input.round || 0);
        migrated = true;
      }
    }
  }

  return { items: next, migrated };
}

/** 保持兼容：把统一物品写回最新 GameState 时的货币镜像值 */
export function mirrorWalletFromItems(
  items: GameItem[],
  owner: string,
  currencyName: string,
): { currency: string; amount: number } {
  const cur = String(currencyName || "灵石").trim() || "灵石";
  return { currency: cur, amount: readCurrencyAmount(items, owner, cur) };
}
