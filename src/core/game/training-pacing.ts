/**
 * training-pacing.ts —— 地牢节奏层（v3.103.0）
 *
 * 斯瑞：「如果太快射精，不够好玩」。
 * 旧逻辑里 cunnilingus / vaginal / rape / voluntary_sex 这类按钮 baseTargetClimax=true，一次就直接结算高潮；
 * 男体射精值门槛又浅，连点几下就结束，前戏、寸止、换招都来不及展开。
 *
 * 节奏层只在路由显式启用（applyTrainingButton 传 paceMode: true）时生效；旧单测直接调用不传 → 数值行为原样。
 * 规则（全部确定性、可单测）：
 *   1. 不再「必高潮」：任何按钮都必须把高潮值推到 100 才结算高潮；按钮变成「推高多少」的量级差异。
 *   2. 性别系数：男体 0.62（更耐、需要前戏与节奏），女体 0.80。
 *   3. 习惯化：同一轮内连续用同一招，增益系数 1 → 0.72 → 0.52 → 0.38 逐级递减。
 *   4. 换招新鲜感：同一轮内换成与上一招不同的刺激动作，额外 +0.08（封顶 1）。
 *   5. 寸止（edge_*）、休息 / 抚慰 / 事后照护 / 道具安放 不受系数影响，只负责记录节奏（刺激类才计连招）。
 */
import { EROTIC_METER_META } from "./training-erotic";

export interface PacingState {
  /** 上一次的刺激动作 id（空 = 尚未开始） */
  lastId: string;
  /** 同一轮内连续使用同一动作的次数 */
  streak: number;
  /** 上一次刺激动作所在的轮次（换轮即重新计连招） */
  lastRound: number;
}

export function defaultPacing(): PacingState {
  return { lastId: "", streak: 0, lastRound: 0 };
}

export function normalizePacing(raw: unknown): PacingState {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    lastId: String(o.lastId ?? "").slice(0, 40),
    streak: Math.max(0, Math.min(99, Math.trunc(Number(o.streak) || 0))),
    lastRound: Math.max(0, Math.trunc(Number(o.lastRound) || 0)),
  };
}

export const MALE_PACE_SCALE = 0.62;
export const FEMALE_PACE_SCALE = 0.8;
export const FRESH_SWITCH_BONUS = 0.08;
/** 同一轮内连续第 1/2/3/4+ 次同一动作的增益系数 */
export const REPEAT_DECAY = [1, 0.72, 0.52, 0.38] as const;

export interface PacingPlan {
  /** 传给 applyEroticMeters 的目标增益系数（0.1–1） */
  gainScale: number;
  /** true = 不再「必高潮」，必须推到 100 */
  suppressBaseClimax: boolean;
  /** 应用后的节奏状态（写回 TrainingState.pacing） */
  next: PacingState;
  streak: number;
  fresh: boolean;
  /** 给玩家看的一句节奏说明（空 = 这个按钮不吃节奏层） */
  note: string;
}

/** 吃节奏层的「刺激类」动作：EROTIC_METER_META 中 targetGain>0，且不是寸止 / 安放道具类。 */
export function isPacedStimulus(buttonId: string): boolean {
  const meta = EROTIC_METER_META[buttonId];
  if (!meta || meta.targetGain <= 0) return false;
  if (buttonId.startsWith("edge_") || buttonId.startsWith("insert_") || buttonId.startsWith("bead_") || buttonId === "remove_insertable") return false;
  return true;
}

export function planPacing(input: {
  pacing?: PacingState | null;
  buttonId: string;
  targetGender?: unknown;
  round: number;
}): PacingPlan {
  const cur = normalizePacing(input.pacing);
  const round = Math.max(0, Math.trunc(Number(input.round) || 0));
  if (!isPacedStimulus(input.buttonId)) {
    return { gainScale: 1, suppressBaseClimax: false, next: cur, streak: cur.streak, fresh: false, note: "" };
  }
  const sameRound = cur.lastRound === round && cur.lastId !== "";
  const same = sameRound && cur.lastId === input.buttonId;
  const fresh = sameRound && !same;
  const streak = same ? Math.min(REPEAT_DECAY.length, cur.streak + 1) : 1;
  const male = String(input.targetGender ?? "").toLowerCase() === "male" || String(input.targetGender ?? "").includes("男");
  const base = male ? MALE_PACE_SCALE : FEMALE_PACE_SCALE;
  const decay = REPEAT_DECAY[Math.min(REPEAT_DECAY.length, streak) - 1];
  const raw = base * decay + (fresh ? FRESH_SWITCH_BONUS : 0);
  const gainScale = Math.max(0.1, Math.min(1, Math.round(raw * 1000) / 1000));
  const pct = Math.round(gainScale * 100);
  const note = fresh
    ? `换招·新鲜感（节奏 ×${grainTenths(gainScale)}）`
    : streak >= 2
      ? `同一招连用 ${streak} 次·身体渐习惯（节奏 ×${grainTenths(gainScale)}）`
      : `${male ? "男体耐性" : "女体节奏"}（节奏 ×${grainTenths(gainScale)}）`;
  return {
    gainScale,
    suppressBaseClimax: true,
    next: { lastId: input.buttonId, streak, lastRound: round },
    streak,
    fresh,
    note: `${note} ${pct}%`,
  };
}

function grainTenths(v: number): string {
  return v.toFixed(2);
}
