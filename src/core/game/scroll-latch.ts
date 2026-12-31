/**
 * 连续长河阅读区的滚动状态机与最新活跃节选择（纯函数，零 DOM / 零 LLM）
 */

export const SCROLL_BOTTOM_THRESHOLD = 80;

export interface ScrollMetrics {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}

function distanceFromBottom(metrics: ScrollMetrics): number {
  const scrollTop = Number.isFinite(metrics.scrollTop) ? metrics.scrollTop : 0;
  const clientHeight = Number.isFinite(metrics.clientHeight) ? metrics.clientHeight : 0;
  const scrollHeight = Number.isFinite(metrics.scrollHeight) ? metrics.scrollHeight : 0;
  return Math.max(0, scrollHeight - scrollTop - clientHeight);
}

/** 距底部在阈值内（默认 80px）视为贴底，允许新输出继续跟随。 */
export function isNearBottom(
  metrics: ScrollMetrics,
  threshold: number = SCROLL_BOTTOM_THRESHOLD,
): boolean {
  const cap = Number.isFinite(threshold) ? Math.max(0, threshold) : SCROLL_BOTTOM_THRESHOLD;
  return distanceFromBottom(metrics) <= cap;
}

/** 归档历史节从开头读；活跃节默认落到最新末尾。 */
export function resolveScrollTargetOnChapterOpen(status?: string | null): "top" | "bottom" {
  return status === "archived" ? "top" : "bottom";
}

export interface ResumableChapterLike {
  id: string;
  index: number;
  status?: string | null;
  sessionId?: string | null;
  sessionUpdatedAt?: string | null;
}

/**
 * 优先选 index 最大的未归档活跃节（确保后台自动分节到第 5 节后，
 * 即使 sessionRound=0 仍直接落到第 5 节），同 index 再按 sessionUpdatedAt 降序。
 */
export function pickLatestResumableChapter<T extends ResumableChapterLike>(
  chapters: T[],
): T | null {
  const candidates = (chapters || []).filter((c) => !!c.sessionId && c.status !== "archived");
  if (candidates.length === 0) return null;
  const timeOf = (c: T) => Date.parse(c.sessionUpdatedAt || "") || 0;
  return [...candidates].sort((a, b) => {
    const idxDiff = (Number(b.index) || 0) - (Number(a.index) || 0);
    if (idxDiff !== 0) return idxDiff;
    return timeOf(b) - timeOf(a);
  })[0];
}
