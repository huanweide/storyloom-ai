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

/** v3.107：无感续节后留在阅读区里的「上文」（只读展示，不属于当前会话轮次） */
export interface SectionContextTurn extends SectionTurn {
  contextOnly: true;
  sectionIndex?: number;
  sectionTitle?: string;
}

/**
 * 把已经写进正文的轮次改列为「上文」：
 *   - round 改成负占位（-n … -1），只作排序 / DOM 锚点用，绝不拿来 PATCH / DELETE 当前会话；
 *   - contextOnly=true，前端据此隐藏「编辑本轮」并显示节名而不是「第 -2 轮」；
 *   - 空正文（如第 0 轮纯状态快照）一律剔除。
 */
export function toContextOnlyTurns<T extends { round: number; playerAction?: string; narrative?: string }>(
  turns: T[],
  section?: { index?: number; title?: string },
): Array<T & SectionContextTurn> {
  const list = (turns || []).filter((t) => String(t?.narrative || "").trim().length > 0);
  return list.map((t, i) => ({
    ...t,
    round: i - list.length,
    playerAction: String(t.playerAction || ""),
    narrative: String(t.narrative || ""),
    contextOnly: true as const,
    ...(section?.index != null ? { sectionIndex: section.index } : {}),
    ...(section?.title ? { sectionTitle: section.title } : {}),
  })) as Array<T & SectionContextTurn>;
}

/**
 * 上下文滑窗：「仅仅保留最新 maxSections 节（默认 5 节）可滑动看，再早的自动清理」。
 * 传入按时间正序（旧→新）的节；只保留末尾 maxSections 节，展平为负序号的上文轮次。
 * 旧节正文仍在章节归档里，不删除，只是不再往阅读区里堆。
 */
export function buildContextWindow(
  sections: Array<{ index: number; title: string; turns: SectionTurn[] }>,
  maxSections = 5,
): SectionContextTurn[] {
  const cap = Math.max(1, Math.trunc(Number(maxSections) || 5));
  const keep = (sections || []).slice(-cap);
  const flat: Array<{ round: number; playerAction: string; narrative: string; sectionIndex: number; sectionTitle: string }> = [];
  for (const sec of keep) {
    for (const t of sec.turns || []) {
      if (!String(t?.narrative || "").trim()) continue;
      flat.push({
        round: 0,
        playerAction: String(t.playerAction || ""),
        narrative: String(t.narrative || ""),
        sectionIndex: sec.index,
        sectionTitle: sec.title || `第${sec.index}节`,
      });
    }
  }
  return flat.map((t, i) => ({ ...t, round: i - flat.length, contextOnly: true as const }));
}
