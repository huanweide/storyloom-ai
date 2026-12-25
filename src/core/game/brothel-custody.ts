/**
 * brothel-custody.ts —— 听雨楼并账接口：入楼判定 / 看守 / 逃跑（v3.105.0）
 *
 * 按协作台「千惠·听雨楼」并账分工（批注 m_qmwith）：
 *   「听雨楼只保留一份状态 extensions.brothel；自由度/关押作为纯函数层接进来：
 *     judgeIntake（打晕/迷晕/骗入/自愿四路）、看守强度、逃跑成功率（她本人状态 × 重要背景）、
 *     逃跑落定；返回可合并进 BrothelMember 的补丁 custody: { held, guarded, guardStrength, escapeRisk, method }，
 *     不自己存第二份状态。」
 *
 * 本文件不存状态：生活账的状态仍挂在 extensions.custody[name]（或由听雨楼按需把 patch 抄进 BrothelMember），
 * 这里只做「判定 → 补丁」。纯函数，零 IO。
 */
import {
  attemptEscape,
  createCustody,
  custodyView,
  escapeChance,
  guardStrengthOf,
  type CustodyEntry,
  type CustodyState,
  type EscapeReason,
  type EscapeSubject,
} from "./custody";

export type IntakeMethod = CustodyEntry;

/** 可合并进 BrothelMember 的关押补丁（不另存第二份青楼状态）。 */
export interface BrothelCustodyPatch {
  custody: {
    /** 是否处于被看管/关着（心服口服 willing 为 false：自愿留下，不设囚） */
    held: boolean;
    /** 有没有雇看守 */
    guarded: boolean;
    /** 看守强度 0–100 */
    guardStrength: number;
    /** 逃跑成功率 0–100（心服口服为 0） */
    escapeRisk: number;
    /** 怎么进来的 */
    method: IntakeMethod;
    /** 关在哪儿（brothel / dungeon / …） */
    place: string;
    satiety: number;
    health: number;
  };
}

function toPatch(state: CustodyState, subject: EscapeSubject = {}): BrothelCustodyPatch {
  const view = custodyView(state, subject);
  return {
    custody: {
      held: state.mode !== "willing" && !state.escaped,
      guarded: state.guards.count > 0,
      guardStrength: state.guards.strength,
      escapeRisk: view.escapeChance,
      method: state.entry,
      place: state.place,
      satiety: state.satiety,
      health: state.health,
    },
  };
}

/** 入楼四路（打晕 / 迷晕 / 骗入 / 心服口服）及买卖抵债：返回可合并进 BrothelMember 的补丁。 */
export function judgeIntake(input: {
  method: IntakeMethod;
  guards?: number;
  place?: string;
  round?: number;
  subject?: EscapeSubject;
}): BrothelCustodyPatch {
  const state = createCustody({
    entry: input.method,
    guards: input.guards,
    place: input.place || "brothel",
    round: input.round,
  });
  return toPatch(state, input.subject || {});
}

/** 看守强度：人数 → 0–100（1 人约 18，5 人封顶）。 */
export function guardStrength(count: number): number {
  return guardStrengthOf(count);
}

/** 逃跑成功率（0–100）与加减项——她本人状态 × 重要背景 × 看守。 */
export function escapeRiskOf(state: CustodyState, subject: EscapeSubject = {}): { chance: number; reasons: EscapeReason[] } {
  return escapeChance(state, subject);
}

/** 逃跑落定：掷骰（roll 0–99 由调用方掷）→ 新状态 + 补丁。 */
export function judgeEscape(
  state: CustodyState,
  subject: EscapeSubject,
  roll: number,
  round = 0,
): { success: boolean; chance: number; roll: number; note: string; next: CustodyState; patch: BrothelCustodyPatch } {
  const outcome = attemptEscape(state, subject, roll, round);
  return {
    success: outcome.success,
    chance: outcome.chance,
    roll: outcome.roll,
    note: outcome.note,
    next: outcome.state,
    patch: toPatch(outcome.state, subject),
  };
}

export { toPatch as custodyPatchOf };
