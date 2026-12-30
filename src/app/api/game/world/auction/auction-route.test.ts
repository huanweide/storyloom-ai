import { expect, it, vi } from "vitest";
import { brothelSheetsSeed, emptyBrothelState } from "@/core/game/brothel";
import { visitState } from "@/core/game/town-visit";
import { towerStep } from "@/core/game/rain-tower";
import { GET, POST } from "./route";

type Row = Record<string, any>;
const save = vi.hoisted(() => ({} as Row));
vi.mock("@/lib/prisma", () => {
  const db = {
    gameSession: {
      findUnique: async () => structuredClone(save),
      update: async ({ data }: Row) => structuredClone(Object.assign(save, data)),
    },
    gameSaga: { update: async ({ data }: Row) => Object.assign(save.saga, data) },
    gameState: { update: async ({ data }: Row) => Object.assign(save.states[0], data) },
  };
  return { prisma: { ...db, $transaction: async (run: (tx: Row) => Promise<Row>) => run(db) } };
});
const url = "http://localhost/api/game/world/auction?sessionId=room";
const get = () => GET(new Request(url));
const post = (rev: string, op: string, fields = {}) => POST(new Request(url, {
  method: "POST", body: JSON.stringify({ sessionId: "room", rev, op, ...fields }),
}));
it("服务器拒绝越层，重复寄拍与落槌只记一次，读回行囊、账本和记忆", async () => {
  const c = {
    session: "room", me: "阿青", round: 2,
    sheets: { ...brothelSheetsSeed(), 阿青: { age: 27, rainCareer: { tower: { sponsor: "九娘" } } } },
    ext: {
      townVisit: visitState({ venue: "brothel", room: "hall" }),
      clock: { day: 3, period: 2, clockVersion: 2 }, brothel: { ...emptyBrothelState(), entered: true },
      economy: { wallet: { currency: "银两", amount: 80 } },
    },
  };
  Object.assign(save, {
    id: "room", status: "active", sagaId: "book", currentRound: 2, extensions: c.ext,
    saga: { playAsName: c.me, characterSheets: c.sheets },
    states: [{ id: "s", items: [{ name:"玉扣", owner:"主角", quantity:1, category:"other", price:20 }] }],
  });
  expect((await get()).status).toBe(403);
  towerStep(c,{ op:"tower_stairs" });
  towerStep(c,{ op:"tower_answer", id:"sponsor" });
  const initial = await (await get()).json();
  expect(initial.error).toBeUndefined();
  const open = () => post(initial.rev,"consign",{key:initial.goods[0].key,reserve:3});
  expect((await open()).status).toBe(200);
  expect((await (await open()).json()).notice).toBeTruthy();
  const saved = await (await get()).json();
  expect(saved.active.mine).toBe(true);
  const both = await Promise.all([post(saved.rev,"call"),post(saved.rev,"call")]);
  expect(both.map(r=>r.status)).toEqual([200,200]);
  const results=await Promise.all(both.map(r=>r.json()));
  expect(results.filter(x=>x.notice)).toHaveLength(1);
  const done = await (await get()).json();
  expect(done.ledger).toHaveLength(1);
  expect(done.balance).toBe(80+done.ledger[0].price);
  expect(save.states[0].items.find((i:Row)=>i.name==="玉扣").owner).toBe(done.ledger[0].buyer);
  expect(save.extensions.npcEvents.at(-1).line).toContain("拍得");
  const target=done.seats.find((p:Row)=>!p.mine && p.role);
  const reacted=await post(done.rev,"declare",{text:"笑他连花牌都买不起",target:target.key});
  expect(reacted.status).toBe(200);
  expect(save.saga.characterSheets[target.name].auctionMood).toBeDefined();
  expect(save.extensions.npcEvents.at(-1)).toMatchObject({action:"provoke",turnId:null});
  save.extensions.clock.day++;
  expect((await post(done.rev,"mask")).status).toBe(403);
});
