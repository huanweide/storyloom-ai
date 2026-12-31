import { prisma } from "@/lib/prisma";
import { dressCard } from "./npc-profile-seed";
import { issueKits } from "./npc-outfit";
import { stateWriter } from "./state-write";
import type { GameItem } from "./types";

type Cards = Record<string, Record<string, any>>;

// 写手返回期间可能刚好有人换装、改名、交接物品。只写本次填的空白，和当前回合的行李一并提交。
export async function saveFilledCards(sagaId: string, sessionId: unknown, hero: string, before: Cards, filled: Cards) {
  const saved: Cards = {};
  function merge(current: Cards, items?: GameItem[], round = 0) {
    for (const [name, next] of Object.entries(filled)) {
      if (name in Object.prototype || before[name] && !current[name]) continue;
      const card: Cards[string] = { ...current[name], name };
      for (const [key, value] of Object.entries(next)) {
        if (key in Object.prototype) continue;
        const old = before[name]?.[key];
        if (JSON.stringify(card[key]) === JSON.stringify(old)) card[key] = value;
      }
      if (current[name]?.attire && JSON.stringify(current[name].attire) !== JSON.stringify(before[name]?.attire)) {
        card.attire = current[name].attire;
        card.autoOutfit = current[name].autoOutfit;
      } else if (next.attire && !next.autoOutfit) {
        delete card.autoOutfit;
      }
      saved[name] = dressCard(card);
    }
    if (items) issueKits(saved, items, hero, round);
    Object.assign(current, saved);
  }

  const session = typeof sessionId === "string" && sessionId
    ? await prisma.gameSession.findFirst({ where: { id:sessionId, sagaId, status:"active" }, select: { id:true } })
    : null;
  if (session) {
    await stateWriter.updateSession(session.id, ({ items, round, stateId }) => ({
      withSheets: { sagaId, settle(sheets) {
        merge(sheets, stateId ? items : undefined, round);
        return { saveSheets:true, stateWrites: stateId ? [{ id:stateId, items }] : [] };
      } },
    }));
  } else {
    await stateWriter.updateSheets(sagaId, ({ sheets }) => {
      merge(sheets);
      return { sheets };
    });
  }
  return saved;
}
