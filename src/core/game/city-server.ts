import { prisma } from "@/lib/prisma";
import { readSecrets, addThread } from "./city-secrets";
import { stateWriter } from "./state-write";
import { arrivals, writeCityCards } from "./city-life";
import { visitView } from "./town-visit";
import { residentSheet } from "./town-companion";
type Row = Record<string, any>;
export async function syncCity(
  saga: string,
  ext: Row,
  me: string,
  sheets: Row,
  round: number,
  move?: { name: string; room: string },
  involved?: string,
  items:readonly unknown[]=[],
) {
  const view = visitView(ext, me, sheets, items);
  const day =
    view.v.venue === "inn" && !view.entry.outside && !view.entry.privateDoor
      ? view.clock.day
      : 0;
  const result = await stateWriter.updateSheets(saga, ({ sheets: latest }) => {
    const add = arrivals(saga, day, latest, me);
    Object.assign(latest, add);
    if (move && Object.hasOwn(latest, move.name))
      latest[move.name] = residentSheet(latest[move.name], move.room, round);
    const current = visitView(ext, me, latest, items);
    const changed = writeCityCards(current, latest);
    return move || changed || Object.keys(add).length ? { sheets: latest } : {};
  });
  Object.assign(sheets, result.sheets);
  // 先定来历再见面。未展开的过客保持轻量，隐情不放进卡片或客户端会话。
  const first =
    involved ||
    Object.keys(sheets).find(
      (n) =>
        sheets[n]?.streetId === "舟" + day &&
        sheets[n]?.origin === "town-resident",
    );
  if (
    (involved || day) &&
    first &&
    Object.hasOwn(sheets, first) &&
    !sheets[first].cityStory
  ) {
    await stateWriter.exclusive("saga:" + saga, async () => {
      const row = await prisma.gameSaga.findUnique({
        where: { id: saga },
        select: { secretLedger: true },
      });
      if (!row) return;
      const ledger = readSecrets(row.secretLedger);
      if (
        involved ||
        !ledger.some((s) => s.city) ||
        Number(sheets[first].streetSeed) % 5 === 0
      ) {
        if (addThread(ledger, first, sheets, ext, me, view.clock.day, round)) {
          await prisma.gameSaga.updateMany({
            where: { id: saga, secretLedger: row.secretLedger },
            data: { secretLedger: JSON.stringify(ledger) },
          });
        }
      }
    });
  }
  return visitView(ext, me, sheets, items);
}
