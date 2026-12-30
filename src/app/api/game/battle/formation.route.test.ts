import { beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { POST as arena } from "../world/arena/route";
import { POST as events } from "../world/events/route";

const db = vi.hoisted(() => ({
  raw: {} as any,
  items: [] as any[],
  rows: [] as any[],
  round: 2,
  saga: { id: "s", playAsName: "沈青", characterSheets: {} as any },
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    gameSaga: { findUnique: async () => structuredClone(db.saga) },
    gameSession: {
      findUnique: async () => ({
        sagaId: "s",
        status: "active",
        currentRound: db.round,
        saga: structuredClone(db.saga),
        extensions: structuredClone(db.raw),
      }),
    },
  },
}));
vi.mock("@/core/game/state-write", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/core/game/state-write")>();
  const stateWriter = actual.createStateWriter({
    readSession: async () => ({
      raw: structuredClone(db.raw),
      round: db.round,
      stateId: "row",
      stateItems: structuredClone(db.items),
    }),
    commitSession: async (_, raw, writes, sheet) => {
      await new Promise((r) => setTimeout(r, 4));
      db.raw = structuredClone(raw);
      if (writes.length) db.items = structuredClone(writes[0].items);
      if (sheet) db.saga.characterSheets = sheet.sheets;
    },
    readSheets: async () => structuredClone(db.saga.characterSheets),
    commitSheets: async () => {},
  });
  return { ...actual, stateWriter };
});
vi.mock("@/core/game/battle-store", () => ({
  saveBattle: async (_: string, b: any) => {
    db.rows = [structuredClone(b)];
  },
  readBattles: async () => structuredClone(db.rows),
  readBattleArchive: async () => [],
  getBattle: async (_: string, id: string) => db.rows.find((b) => b.id === id),
}));
vi.mock("@/core/llm/game-client", () => ({
  completeText: () => {
    throw Error("禁止出网");
  },
}));
beforeEach(() => {
  db.saga.playAsName = "沈青";
  db.round = 2;
  db.raw = { places: { current: "渡口", known: ["渡口"] }, clock: { day: 6, period: 2, clockVersion: 2 } };
  db.saga.characterSheets = {
    沈青: { location: "渡口" },
    陆云: { location: "渡口", faction: "灯会" },
    燕五: { location: "渡口", faction: "灯会", background: "鹤岭暗信" },
  };
  db.items = [{ name: "金疮药", owner: "主角", quantity: 2 }];
  db.rows = [];
});
const req = (body: Record<string, unknown>) =>
  new Request("http://127.0.0.1:3294/api/game/battle", {
    method: "POST",
    body: JSON.stringify({ sessionId: "a", sagaId: "s", ...body }),
  });
const post = async (body: Record<string, unknown>) => POST(req(body));
const start = () => post({ action: "start", left: ["沈青"], right: ["陆云"] });
const snap = async () => (await start()).json();
const list = () => GET(new Request("http://127.0.0.1:3294/api/game/battle?sagaId=s&includeArchive=1"));
it("双击、重放、旧回合、错档、越权与缺药不能多扣", async () => {
  const { field } = await snap();
  const b = { action: "exchange", kind: "bag", op: "eat", item: "金疮药", battleId: field.id, revision: 0 };
  expect((await post({ ...b, sagaId: "x" })).status).toBe(403);
  expect((await post({ ...b, actor: "p1" })).ok).toBe(false);
  expect((await post({ ...b, item: "仙丹" })).ok).toBe(false);
  expect((await Promise.all([post(b), post(b)])).map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await post(b)).ok).toBe(false);
  expect((await post({ ...b, revision: 1 })).ok).toBe(false);
  expect((await post({ ...b, action: "resolve" })).ok).toBe(false);
  db.round++;
  expect((await post({ ...b, revision: 1, kind: "defend" })).ok).toBe(false);
  expect(db.items[0].quantity).toBe(1);
});
it("竞技场共享窗口，不能绕到旧速战、重置或野战代打", async () => {
  const call = (body: any) => arena(req(body));
  const setup = await call({ op: "setup", leftName: "沈青", rightName: "陆云" });
  expect(setup.ok).toBe(true);
  const { field } = await (await call({ op: "exchange", kind: "start", matchId: db.raw.arena.id })).json();
  const b = { op: "exchange", kind: "attack", battleId: field.id, revision: 0, target: "p1" };
  for (const op of ["auto", "reset", "round"]) expect((await call({ op })).ok).toBe(false);
  expect((await post({ ...b, action: "exchange" })).ok).toBe(false);
  expect((await Promise.all([call(b), call(b)])).filter((r) => r.ok)).toHaveLength(1);
  expect((await call({ ...b, kind: "advance", revision: 1 })).ok).toBe(false);
  const { field: react } = await (
    await call({ op: "exchange", battleId: field.id, kind: "advance", revision: 1 })
  ).json();
  expect(react.pending.target).toBe("p0");
  expect((await call({ ...b, kind: "respond", revision: 2, choice: "block" })).ok).toBe(true);
});
it("伪造链拒绝，真实链只挑存活角色，匿名战报先锁后开", async () => {
  const ev = {
    id: "e",
    place: "渡口",
    status: "claimed",
    treasure: { name: "玉", holder: "沈青" },
    witnesses: ["陆云"],
    alertedFactions: ["灯会"],
    propagationQueue: [{ seenDay: 1, dueDay: 3, delivered: true, witness: "陆云", faction: "灯会" }],
  };
  db.raw.worldAutoEvents = { events: [ev] };
  expect((await events(req({ action: "claim_treasure", eventId: "e", witnesses: ["假人"] }))).ok).toBe(false);
  expect((await post({ action: "start", left: ["沈青"], right: ["陆云"], pack4Hook: {} })).ok).toBe(false);
  const { field } = await snap();
  expect(field.queue[0]).toBe("p1");
  const b = { action: "exchange", battleId: field.id };
  await post({ ...b, kind: "advance", revision: 0 });
  await post({ ...b, kind: "respond", revision: 1, choice: "pass" });
  expect(await (await list()).text()).not.toMatch(/燕五|鹤岭暗信|灯会/);
  expect(await (await post({ ...b, kind: "read" })).text()).not.toMatch(/燕五|鹤岭暗信|灯会/);
  const shown = await post({ ...b, kind: "unmask", revision: 2, method: "pull", target: "p1" });
  expect(await shown.text()).toContain("燕五摘下面具");
  expect(await (await post({ ...b, kind: "read" })).text()).toContain("燕五");
  db.saga.playAsName = "陆云";
  expect((await post({ ...b, kind: "read" })).ok).toBe(false);
  expect(await (await list()).text()).not.toContain("燕五");
});
it("旧档摘要兼容，私密战录不可旁观", async () => {
  db.rows = [
    { id: "old", title: "旧事", left: ["沈青"], right: ["陆云"], rounds: [], status: "finished" },
    { id: "other", title: "秘密", left: ["旁人"], right: ["另一人"], exposure: "secret", knownBy: ["旁人"] },
  ];
  const j = await (await list()).json();
  expect(j.battles.map((b: any) => b.id)).toEqual(["old"]);
});
