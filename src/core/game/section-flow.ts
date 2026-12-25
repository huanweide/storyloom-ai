/**
 * P0 · 无界连续长河与自动分节纯函数（零 LLM / 零 DB）
 *
 * 把「死板一章一停」变成「不断流的长河 + 后台静默自动分节 / 滑窗总结」：
 *   - auto      写满目标字数 → 自动无感开新节，不打断输入、不弹出收束锁
 *   - prompt    写满目标字数 → 标记可开新节（允许玩家填新节开场提示词）
 *   - unlimited 不切节，但每累积一定字数静默触发后台总结（节纲 + 经历 + 故事线）
 */

import { DEFAULT_CHAPTER_WORDS, type SectionMode } from "./chapter-words";

export interface SectionTurn {
  round: number;
  playerAction: string;
  narrative: string;
}

export function shouldAutoRollSection(input: {
  mode: SectionMode;
  targetWords: number;
  currentWords: number;
}): boolean {
  if (input.mode !== "auto") return false;
  if (!Number.isFinite(input.targetWords) || input.targetWords <= 0) return false;
  return input.currentWords >= input.targetWords;
}

export function shouldPromptNewSection(input: {
  mode: SectionMode;
  targetWords: number;
  currentWords: number;
}): boolean {
  if (input.mode !== "prompt") return false;
  if (!Number.isFinite(input.targetWords) || input.targetWords <= 0) return false;
  return input.currentWords >= input.targetWords;
}

/**
 * 无上限模式（或 targetWords=0）下，按字数步长静默触发阶段总结。
 * 使用 lastSummaryWords 防止每轮重复触发，保证成本受控。
 */
export function shouldRunRollingSummary(input: {
  mode: SectionMode;
  targetWords: number;
  currentWords: number;
  lastSummaryWords?: number;
}): boolean {
  const isUnlimited = input.mode === "unlimited" || input.targetWords <= 0;
  if (!isUnlimited) return false;
  const step = Math.max(3000, input.targetWords > 0 ? input.targetWords : DEFAULT_CHAPTER_WORDS);
  const last = Math.max(0, Number(input.lastSummaryWords) || 0);
  return input.currentWords - last >= step;
}

/**
 * 跨节连续取最近轮次原文（解决「刚切新节 AI 就失忆 / 情绪断层」）。
 * 若当前节已有轮次不足 minCount，自动从上一节末尾补足，并保持先后顺序。
 */
export function mergeCrossSectionRounds(input: {
  currentRounds: SectionTurn[];
  previousRounds: SectionTurn[];
  minCount?: number;
}): SectionTurn[] {
  const minCount = Math.max(1, input.minCount ?? 4);
  const cur = input.currentRounds || [];
  if (cur.length >= minCount) return cur;
  const need = minCount - cur.length;
  const prev = (input.previousRounds || []).slice(-need);
  if (prev.length === 0) return cur;
  // 给补入的上一节轮次加上负序号偏移（仅作排序/显示兼容，不改原始正文）
  const baseRound = cur.length > 0 ? cur[0].round : 1;
  const bridged = prev.map((t, idx) => ({
    round: Math.min(t.round, baseRound - (prev.length - idx)),
    playerAction: t.playerAction,
    narrative: t.narrative,
  }));
  return [...bridged, ...cur];
}
