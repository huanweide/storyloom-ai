import { prisma } from "@/lib/prisma";
import { battleTranscript, mergeBattleNarrative } from "./battle-narrative";
import type { BattleRecord } from "./battle-types";
import { buildPostBattleOptions } from "./fallback-options";

/**
 * 公共战录正文同步（battle & arena 共用）。
 * 只跳过已写在正文里的开场。重复调用幂等，不会叠罗汉。
 */
export async function syncBattleNarrative(battle: BattleRecord): Promise<number> {
  if (!battle.triggerRound) return 0;
  const state = await prisma.gameState
    .findFirst({
      where: battle.sessionId
        ? { sessionId: battle.sessionId, round: battle.triggerRound }
        : { session: { sagaId: battle.sagaId }, round: battle.triggerRound },
      orderBy: { createdAt: "desc" },
    })
    .catch(() => null);
  if (!state) return 0;
  const transcript = battleTranscript(battle.rounds, state.narrative || "");
  if (!transcript) return 0;
  const merged = mergeBattleNarrative(state.narrative || "", battle.id, transcript);
  const settled = battle.status !== "active";
  const nextOptions = settled
    ? buildPostBattleOptions({
        left: battle.left,
        right: battle.right,
        outcome: battle.outcome || "draw",
      })
    : null;
  if (merged.narrative === (state.narrative || "") && !nextOptions) return 0;
  await prisma.gameState.update({
    where: { id: state.id },
    data: {
      ...(merged.narrative !== (state.narrative || "")
        ? { narrative: merged.narrative, wordCount: merged.narrative.length }
        : {}),
      ...(nextOptions ? { options: nextOptions } : {}),
    },
  });
  const session = await prisma.gameSession.findFirst({
    where: { id: state.sessionId },
    select: { totalWords: true },
  });
  if (session && merged.addedChars > 0) {
    await prisma.gameSession.update({
      where: { id: state.sessionId },
      data: { totalWords: Math.max(0, (session.totalWords || 0) + merged.addedChars) },
    });
  }
  return merged.addedChars;
}
