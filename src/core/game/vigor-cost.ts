/**
 * vigor-cost.ts —— 体力 / 精神真消耗（2026-12-16）
 *
 * 底线（用户口径）：所有代价只调难度、不禁止行动。
 * 体力见底是「更难」，不是「不许做」——本模块只算数值与判定加成，
 * 不产出任何「不能行动」的开关。
 *
 * 纯函数，零 IO，可单测。
 */

export type VigorKind =
  | "combat"
  | "explore"
  | "dialogue"
  | "observe"
  | "use_item"
  | "rest"
  | "custom";

export interface VigorState {
  hp?: number;
  spirit?: number;
}

export interface VigorResult {
  hp: number;
  spirit: number;
  hpDelta: number;
  spiritDelta: number;
}

export interface VigorAdjustment {
  value: number;
  reason: string;
}

/** 各类行动的体力 / 精神消耗（负数消耗，正数回复） */
const COSTS: Record<VigorKind, { hp: number; spirit: number }> = {
  combat: { hp: -14, spirit: -8 },
  explore: { hp: -8, spirit: -10 },
  dialogue: { hp: -1, spirit: -1 },
  observe: { hp: 0, spirit: -2 },
  use_item: { hp: 0, spirit: 0 },
  rest: { hp: 18, spirit: 14 },
  custom: { hp: -2, spirit: -2 },
};

const clamp01 = (v: number): number => Math.min(100, Math.max(0, v));

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? clamp01(v) : 60;
}

/**
 * 行动后的体力 / 精神。
 * 未填数值按 60 起算；越界先夹回 0-100；未知行动按 custom。
 * delta 反映真实变化（夹到边界后的差，不是名义消耗）。
 */
export function applyVigorCost(vigor: unknown, kind: string): VigorResult {
  const v = vigor && typeof vigor === "object" ? (vigor as VigorState) : {};
  const beforeHp = num(v.hp);
  const beforeSpirit = num(v.spirit);
  const cost = COSTS[kind as VigorKind] ?? COSTS.custom;
  const hp = clamp01(beforeHp + cost.hp);
  const spirit = clamp01(beforeSpirit + cost.spirit);
  return {
    hp,
    spirit,
    hpDelta: hp - beforeHp,
    spiritDelta: spirit - beforeSpirit,
  };
}

/**
 * 体力 / 精神的判定加成（纯调难度）。
 * 健康或未填 → 无加成；见底 -8 / -6；带伤（≤40）-3。只按最重一档给一条，不叠加。
 */
export function vigorAdjustment(vigor: unknown): VigorAdjustment[] {
  if (!vigor || typeof vigor !== "object") return [];
  const v = vigor as VigorState;
  const out: VigorAdjustment[] = [];

  if (typeof v.hp === "number" && Number.isFinite(v.hp)) {
    if (v.hp <= 20) out.push({ value: -8, reason: "体力见底，动作吃力更难成" });
    else if (v.hp <= 40) out.push({ value: -3, reason: "带伤乏力，动作更难" });
  }
  if (typeof v.spirit === "number" && Number.isFinite(v.spirit)) {
    if (v.spirit <= 20) out.push({ value: -6, reason: "精神见底，判断迟滞更难成" });
    else if (v.spirit <= 40) out.push({ value: -3, reason: "心力不济，判断更难" });
  }
  return out;
}
