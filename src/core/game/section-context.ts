/**
 * v3.107 · 无感续节的上文窗口（只读查询，零 LLM）
 *
 * 自动分节后，新节是一个新的 GameSession（轮次从 0 重新数）。
 * 为了「切节不用重新开场、读者不断片」，这里把当前节之前最近若干节的**已写正文轮次**读出来，
 * 作为只读上文交给前端贴在正文最上面；窗口上限默认 5 节（含当前节），更早的自动不取——
 * 它们的正文仍完整保存在 chapters 归档里，可去章目节点回看。
 */
import { prisma } from "@/lib/prisma";
import { buildContextWindow, type SectionContextTurn, type SectionTurn } from "./section-flow";

/** 阅读区上下文窗口：最多保留最新 5 节（当前节 + 之前 4 节） */
export const RECENT_SECTION_CONTEXT_LIMIT = 5;

/**
 * 读取当前会话之前最近 (maxSections - 1) 节的正文轮次。
 * 返回的轮次带 contextOnly=true 与负 round 占位；任何失败都返回空数组，绝不影响续节主流程。
 */
export async function loadPreviousSectionsContext(
  sessionId: string,
  maxSections: number = RECENT_SECTION_CONTEXT_LIMIT,
): Promise<SectionContextTurn[]> {
  const total = Math.max(1, Math.min(8, Math.trunc(Number(maxSections) || RECENT_SECTION_CONTEXT_LIMIT)));
  const prevCap = total - 1; // 当前节自己占一节
  if (!sessionId || prevCap <= 0) return [];
  try {
    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { sagaId: true, sagaChapterId: true },
    });
    if (!session?.sagaId || !session.sagaChapterId) return [];
    const cur = await prisma.gameSagaChapter.findUnique({
      where: { id: session.sagaChapterId },
      select: { index: true },
    });
    if (!cur) return [];
    const prevChapters = await prisma.gameSagaChapter.findMany({
      where: { sagaId: session.sagaId, index: { lt: cur.index } },
      orderBy: { index: "desc" },
      take: prevCap,
      select: { id: true, index: true, title: true },
    });
    const groups: Array<{ index: number; title: string; turns: SectionTurn[] }> = [];
    for (const ch of [...prevChapters].reverse()) {
      const s = await prisma.gameSession.findFirst({
        where: { sagaChapterId: ch.id },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (!s) continue;
      const states = await prisma.gameState.findMany({
        where: { sessionId: s.id, round: { gte: 1 } },
        orderBy: { round: "asc" },
        select: { round: true, playerAction: true, narrative: true },
      });
      const turns: SectionTurn[] = states
        .filter((st) => String(st.narrative || "").trim().length > 0)
        .map((st) => ({ round: st.round, playerAction: st.playerAction || "", narrative: st.narrative || "" }));
      if (turns.length) groups.push({ index: ch.index, title: ch.title || `第${ch.index}节`, turns });
    }
    return buildContextWindow(groups, prevCap);
  } catch (e) {
    console.warn("[section-context] 读取上文章节失败（不影响续节）", e instanceof Error ? e.message : e);
    return [];
  }
}
