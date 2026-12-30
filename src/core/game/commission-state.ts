import type { Prisma } from "@/generated/prisma/client";
import { parseExtensions } from "./session-extensions";
import { normalizeEconomy } from "./economy";
import { readBook } from "./commission-book";
import { BoardError, settleBoard } from "./commission-sources";
import type { Scene } from "./commission-actions";
export async function readWorld(db: Pick<Prisma.TransactionClient, "gameSession">, id: string) {
  const row = await db.gameSession.findUnique({
    where: { id }, select: {
      status: true, currentRound: true, extensions: true, sagaChapter: { select: { index: true } },
      saga: { select: { id: true, characterSheets: true, relations: true, sourceSnapshot: true, causality: true, playAsName: true } },
      states: { take: 1, orderBy: { round: "desc" }, select: { id: true, narrative: true, entities: true, items: true } },
    },
  });
  const saga = row?.saga, st = row?.states[0];
  if (!row || !saga || !st) throw new BoardError("还没有可用的游戏存档。");
  const ext = parseExtensions(row.extensions);
  const book = readBook(ext.commissions);
  const w: Scene = {
    sessionId: id, stateId: st.id, round: row.currentRound, chapter: row.sagaChapter?.index || 1,
    me: saga.playAsName || "主角", sheets: (saga.characterSheets || {}) as Scene["sheets"],
    snapshot: saga.sourceSnapshot, causality: saga.causality, relations: (saga.relations || {}) as unknown as Scene["relations"],
    items: Array.isArray(st.items) ? st.items as unknown as Scene["items"] : [],
    narrative: st.narrative, entities: Array.isArray(st.entities) ? (st.entities as { name: string }[]).map(e => e?.name).filter(Boolean) : [],
    ext, book, currency: normalizeEconomy(ext.economy).wallet.currency || "灵石",
  };
  settleBoard(w);
  return { w, sagaId: saga.id, raw: row.extensions, active: row.status === "active" };
}

