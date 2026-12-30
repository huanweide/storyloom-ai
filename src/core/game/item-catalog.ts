/**
 * item-catalog.ts —— AI 自定义物品的真实化与可编辑化（2026-12-19）
 *
 * 竞品里那个功能：AI 在对话/剧情里"编"出来的道具（加速器、九阴真经…）
 * 在游戏里并不真实存在，所以给了也发不出来、背包里也没有。
 * 我们这边：凡是从正文 CI|获得 进入背包的新物品，一律标记 custom=true —— 它就是真的，
 * 有名字、有归属、有数量、有来源轮次；并且能由玩家在修改器里改：
 *   改名 / 换图标 / 写描述(作用) / 定价 / 改品类 / 改加成。
 *
 * 纯函数，不改原数组；零 LLM。
 */

import type { GameItem } from "./types";

export interface CustomItemPatch {
  name?: string;
  icon?: string;
  description?: string;
  price?: number;
  category?: string;
  effect?: { atk?: number; def?: number };
}

const CATS = new Set(["consumable", "equipment", "quest", "currency", "other"]);

function isFiniteNumber(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

/** 所有 AI/剧情创造出来的物品 */
export function listCustomItems(items: GameItem[]): GameItem[] {
  return (items || []).filter((i) => i.custom === true);
}

/** 玩家自己造一件新物品：也走同一张账（custom=true），立即可被持有/使用/交易 */
export function createCustomItem(input: {
  name: string;
  owner?: string;
  round?: number;
  quantity?: number;
  icon?: string;
  description?: string;
  price?: number;
  category?: string;
}): GameItem {
  const name = String(input.name || "").trim();
  if (!name) throw new Error("物品名不能为空");
  const category = input.category && CATS.has(input.category) ? input.category : "other";
  return {
    name,
    quantity: isFiniteNumber(input.quantity) && input.quantity > 0 ? Math.trunc(input.quantity) : 1,
    category,
    source: input.round ? `第${input.round}轮·自定义创造` : "玩家自定义创造",
    acquiredRound: input.round || 0,
    owner: input.owner || "主角",
    custom: true,
    ...(input.icon ? { icon: input.icon } : {}),
    ...(input.description ? { description: input.description } : {}),
    ...(isFiniteNumber(input.price) ? { price: Math.max(0, Math.trunc(input.price)) } : {}),
  };
}

/**
 * 编辑一件自定义物品（按 名字/归属 定位）：改名、换图标、写描述、定价、改品类、改加成。
 * 找不到时原样返回（不抛错、不新造）。
 */
export function editCustomItem(
  items: GameItem[],
  match: { name: string; owner?: string },
  patch: CustomItemPatch,
): GameItem[] {
  const owner = match.owner || "主角";
  return (items || []).map((i) => {
    if (i.name !== match.name || (i.owner || "主角") !== owner) return i;
    const next: GameItem = { ...i };
    if (typeof patch.name === "string" && patch.name.trim()) next.name = patch.name.trim();
    if (typeof patch.icon === "string") next.icon = patch.icon.trim() || undefined;
    if (typeof patch.description === "string") next.description = patch.description.trim() || undefined;
    if (isFiniteNumber(patch.price)) next.price = Math.max(0, Math.trunc(patch.price));
    if (typeof patch.category === "string" && CATS.has(patch.category)) next.category = patch.category;
    if (patch.effect && typeof patch.effect === "object") {
      next.effect = {
        ...(next.effect || {}),
        ...(isFiniteNumber(patch.effect.atk) ? { atk: Math.trunc(patch.effect.atk) } : {}),
        ...(isFiniteNumber(patch.effect.def) ? { def: Math.trunc(patch.effect.def) } : {}),
      };
    }
    return next;
  });
}

/** 把一件新物品标记为自定义（AI 创造）——已经在背包里但不带标记的老物品也可补标 */
export function markAsCustom(items: GameItem[], name: string, owner = "主角"): GameItem[] {
  return (items || []).map((i) =>
    i.name === name && (i.owner || "主角") === owner ? { ...i, custom: true } : i,
  );
}
