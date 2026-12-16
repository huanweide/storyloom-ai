/**
 * 跑团判定模式的唯一正本（2026-12-16 用户令）。
 *
 * 模式只在「设置 · 跑团判定」里切换，骰卡上不再放开关——
 * 玩家在投掷途中改设置会撕成两张口径，所以游戏页开局读一次、这一掷锁定。
 *
 * 默认 LLM 上下文加成（assisted）：快模型短暂分析上下文 + 角色卡背景给成功率加成；
 * 真随机（pure）是备选：零模型等待，骰面即结论。
 */

import type { JudgeMode } from "./roll-modes";

export type { JudgeMode };

export const DEFAULT_JUDGE_MODE: JudgeMode = "assisted";
export const JUDGE_MODE_STORAGE_KEY = "nf-judge-mode";

export function isJudgeMode(v: unknown): v is JudgeMode {
  return v === "pure" || v === "assisted";
}

/** SSR 阶段返回默认值，客户端挂载后从本机偏好恢复；不抛异常。 */
export function readJudgeMode(): JudgeMode {
  if (typeof window === "undefined") return DEFAULT_JUDGE_MODE;
  try {
    const saved = window.localStorage.getItem(JUDGE_MODE_STORAGE_KEY);
    return isJudgeMode(saved) ? saved : DEFAULT_JUDGE_MODE;
  } catch {
    return DEFAULT_JUDGE_MODE;
  }
}

export function saveJudgeMode(mode: JudgeMode): void {
  if (!isJudgeMode(mode)) return;
  try {
    window.localStorage.setItem(JUDGE_MODE_STORAGE_KEY, mode);
  } catch {
    /* 隐私模式下写不了本机偏好，仅本次生效 */
  }
}
