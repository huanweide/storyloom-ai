import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { existsSync, unlinkSync } from "node:fs";

// 路由、事务和 Prisma 查询都走实装。替换唯一的数据库入口，不载入项目连接配置。
const sandbox = vi.hoisted(() => {
  const blocked = vi.fn(() => { throw Error("本用例禁止外联或访问模型"); });
  vi.stubGlobal("fetch", blocked);
  return { blocked, file: "", model: vi.fn() };
});
vi.mock("@/core/llm/game-client", () => ({
  getEffectiveConfig: sandbox.blocked,
  completeText: sandbox.model,
  createLLMClient: sandbox.blocked,
}));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma/client");
  const { PrismaBetterSqlite3 } = await import("@prisma/adapter-better-sqlite3");
  const { tmpdir } = await import("node:os"), { join } = await import("node:path");
  const { randomUUID } = await import("node:crypto");
  const { execFileSync } = await import("node:child_process");
  const { DatabaseSync } = await import("node:sqlite");
  sandbox.file = join(tmpdir(), "storyloom-orders-" + randomUUID() + ".db");
  const url = "file:" + sandbox.file.replaceAll("\\", "/");
  const ddl = execFileSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "diff", "--from-empty", "--to-schema", "prisma/schema.prisma", "--script"],
    { encoding: "utf8", env: { ...process.env, DATABASE_URL: url, CHECKPOINT_DISABLE: "1", PRISMA_HIDE_UPDATE_MESSAGE: "1" } }
  );
  const db = new DatabaseSync(sandbox.file);
  try { db.exec(ddl); } finally { db.close(); }
  return { prisma: new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) }) };
});

import { prisma } from "@/lib/prisma";
import { GET, POST } from "./route";
import { parseExtensions } from "@/core/game/session-extensions";
import { advance } from "@/core/game/orders";
import type { GameItem } from "@/core/game/types";

afterEach(() => { expect(sandbox.blocked).not.toHaveBeenCalled(); });
afterAll(async () => {
  try { await prisma.$disconnect(); }
  finally {
    if (sandbox.file) {
      for (const suffix of ["", "-shm", "-wal", "-journal"]) {
        const file = sandbox.file + suffix;
        if (existsSync(file)) unlinkSync(file);
      }
    }
    vi.unstubAllGlobals();
  }
});

const plan = {
  name: "玄天宗",
  base: "黑石崖",
  creed: "只收敢提刀拼命的狠人",
  style: "砍完就跑，不恋战",
  ambition: "夺下芦花渡盐道",
  ranks: ["外刃", "执刃", "宗主"],
  rankThresholds: [0, 3, 10],
  mission: "夜袭渡口",
  destination: "芦花渡",
  risk: 3,
  kit: [
    { name: "玄天宗令牌", slot: "accessory" as const, kind: "token" as const, materials: { 铜料: 1 }, labor: 1, work: 1 },
    { name: "开山刀", slot: "held" as const, kind: "weapon" as const, materials: { 玄铁: 1 }, labor: 2, work: 1 },
  ],
  recruitPolicy: { minRealm: "练气", requiredSkill: "刀|斩|斧|武", maxMembers: 16 },
  treasury: { silver: 50, materials: { 铜料: 9, 玄铁: 9 }, source: "旧寨积蓄" },
  members: [
    { name: "沈狂", realm: "金丹", skill: "裂山刀法", motive: "称霸渡口", role: "leader" as const },
    { name: "赵狠", realm: "筑基", skill: "断魂斩", motive: "赎出家人", role: "field" as const },
    { name: "孙豹", realm: "筑基", skill: "伏击刀", motive: "替兄报仇", role: "field" as const },
    { name: "钱鬼", realm: "练气", skill: "夜袭斩", motive: "贪图盐利", role: "field" as const },
    { name: "周铁", realm: "练气", skill: "锻刀淬刃", motive: "打遍名刃", role: "artisan" as const },
    { name: "吴六", realm: "练气", skill: "操舟截船", motive: "躲避官府", role: "field" as const },
    { name: "郑七", realm: "练气", skill: "哨探护门", motive: "求口饱饭", role: "guard" as const },
    { name: "冯八", realm: "练气", skill: "重刀守寨", motive: "效忠沈狂", role: "guard" as const },
  ],
  candidate: { name: "快刀七", realm: "练气", skill: "快刀", motive: "混江湖" },
};

const url = "http://localhost/api/game/world/faction";
const id = "org-local";
const send = (body: Record<string, unknown>) =>
  POST(new Request(url, { method: "POST", body: JSON.stringify({ sessionId: id, ...body }) }));
const read = () => prisma.gameSession.findUniqueOrThrow({ where: { id }, include: { saga: true, states: { orderBy: { round: "desc" }, take: 1 } } });

beforeAll(async () => {
  await prisma.gameSaga.create({ data: { id, title: "名册", playAsName: "小明", characterSheets: { 小明: { name: "小明", realm: "练气", location: "黑石崖" } } } });
  await prisma.gameSagaChapter.create({ data: { id, sagaId: id, index: 1, title: "初会" } });
  await prisma.gameSession.create({
    data: {
      id,
      sagaId: id,
      sagaChapterId: id,
      currentRound: 1,
      extensions: { economy: { wallet: { currency: "两", amount: 10 }, priceScale: 1 } },
      states: { create: { round: 1, playerAction: "初来", narrative: "抵达山脚", items: [{ name: "铜料", owner: "小明", quantity: 1, category: "other", source: "集市", acquiredRound: 1 }] } },
    },
  });
});

it("无模型和伪造方案都不写入，陌生人无权派人/招新/造物", async () => {
  sandbox.model.mockRejectedValueOnce(Error("离线")).mockResolvedValueOnce("{}");
  expect((await send({ action: "organize", name: "聚集刀客夺渡口" })).status).toBe(503);
  expect((await send({ action: "organize", name: "聚集刀客夺渡口" })).status).toBe(422);
  expect((await send({ action: "dispatch", name: "玄天宗", note: "去" })).status).toBe(409);
  expect((await send({ action: "recruit", name: "玄天宗" })).status).toBe(409);
  expect((await send({ action: "craft", name: "玄天宗", member: "小明", slot: "accessory" })).status).toBe(409);
});

it("建派、视角隔离、造物入库、投帖入门、玩家领装幂等、自由选队与提前撤回全链路", async () => {
  // 1. 建派
  sandbox.model.mockResolvedValueOnce(JSON.stringify(plan));
  const result = await (await send({ action: "organize", name: "疯子刀客宗门玄天宗" })).json();
  expect(result).toMatchObject({ ok: true, name: "玄天宗" });
  let row = await read();
  let sheets = row.saga!.characterSheets as Record<string, any>;
  expect(Object.keys(sheets)).toHaveLength(9);

  // 2. 门外视角不泄露首领暗谋与账本
  const outsiderView = await (await GET(new Request(url + "?sessionId=" + id))).json();
  expect(outsiderView.factions.some((f: any) => f.name === "玄天宗")).toBe(true);
  expect(outsiderView.orders[0].news).toBe("");
  expect(JSON.stringify(outsiderView.orders)).not.toContain("夺下芦花渡盐道");
  expect(outsiderView.orders[0].treasury).toBeUndefined();

  // 3. 推进多拍完成原成员造物与录用
  const ext = parseExtensions(row.extensions);
  const state = { sheets, orders: ext.orders!, items: (row.states[0].items as unknown as GameItem[]) };
  for (let round = 2; round <= 19; round++) advance(state, round);
  await prisma.gameSaga.update({ where: { id }, data: { characterSheets: JSON.parse(JSON.stringify(sheets)) } });
  await prisma.gameState.update({ where: { id: row.states[0].id }, data: { items: JSON.parse(JSON.stringify(state.items)) } });
  await prisma.gameSession.update({ where: { id }, data: { extensions: JSON.parse(JSON.stringify(ext)) } });

  // 4. 无线索时打听毫无用处（不调模型、不白送规模/门人/据点）；隔空投帖 409 拦截；发现真实据点并亲赴现场后才能当面商议入门
  const callsBeforeScout = sandbox.model.mock.calls.length;
  const emptyScout = await (await send({ action: "scout", name: "玄天宗" })).json();
  expect(emptyScout).toMatchObject({ ok: true, facts: [], reason: "无线索" });
  expect(sandbox.model.mock.calls.length).toBe(callsBeforeScout);
  expect(parseExtensions((await read()).extensions).places?.landmarks || []).not.toContain("黑石崖");

  const remoteBlocked = await send({ action: "apply", name: "玄天宗", note: "隔空投帖" });
  expect(remoteBlocked.status).toBe(409);

  const disc = await (await send({ action: "discoverSite", name: "玄天宗", site: "黑石崖", source: "酒楼打听" })).json();
  expect(disc.ok).toBe(true);
  // 还没站到黑石崖仍拒绝
  expect((await send({ action: "apply", name: "玄天宗", note: "人还在外面" })).status).toBe(409);

  // 抵达黑石崖现场，且同步 places.landmarks
  const afterDisc = parseExtensions((await read()).extensions);
  expect(afterDisc.places?.landmarks).toContain("黑石崖");
  await prisma.gameSession.update({
    where: { id },
    data: { extensions: JSON.parse(JSON.stringify({ ...afterDisc, places: { ...afterDisc.places, current: "黑石崖", known: ["黑石崖"], visits: { 黑石崖: 1 } } })) },
  });

  sandbox.model.mockResolvedValueOnce(JSON.stringify({ decision: "accepted", reason: "有胆气", rank: "宗主" }));
  const apply = await (await send({ action: "apply", name: "玄天宗", note: "我敢提刀" })).json();
  expect(apply).toMatchObject({ ok: true, decision: { rank: "外刃" } });

  // 5. 门内视角可见成员表、库房、凭证核对
  const insiderView = await (await GET(new Request(url + "?sessionId=" + id))).json();
  expect(insiderView.orders[0].inside).toBe(true);
  expect(insiderView.orders[0].treasury).toBeDefined();
  expect(insiderView.orders[0].ledgerSummary.balanced).toBe(true);

  // 6. 玩家先尝试造领玄天宗令牌（缺铜料 409，绝不造物！）
  const lack = await send({ action: "craft", name: "玄天宗", member: "小明", slot: "accessory", requestId: "r-lack" });
  expect(lack.status).toBe(409);
  expect((await lack.json()).shortage?.reason).toContain("缺铜料");

  // 7. 超额注资被拒（不透支），再把行囊里真实的铜料和钱囊银子交入库房，造领令牌（含幂等重放）
  const overDep = await send({ action: "deposit", name: "玄天宗", silver: 50, requestId: "dep-over" });
  expect(overDep.status).toBe(409);
  const dep = await send({ action: "deposit", name: "玄天宗", silver: 5, materials: { 铜料: 1 }, requestId: "dep-1" });
  expect(dep.status).toBe(200);
  expect((parseExtensions((await read()).extensions).economy as any).wallet.amount).toBe(5);
  const c1 = await (await send({ action: "craft", name: "玄天宗", member: "小明", slot: "accessory", requestId: "craft-tok-1" })).json();
  expect(c1.ok).toBe(true);
  const c1Dup = await (await send({ action: "craft", name: "玄天宗", member: "小明", slot: "accessory", requestId: "craft-tok-1" })).json();
  expect(c1Dup).toMatchObject({ ok: true, idempotent: true });

  // 挂失撤销不自动补发
  const rev = await (await send({ action: "revoke", name: "玄天宗", voucherId: c1.voucher.id, reason: "丢失" })).json();
  expect(rev.ok).toBe(true);

  // 8. 自由选队出勤（选已齐装的赵狠与孙豹）→ 提前撤回
  sandbox.model.mockResolvedValueOnce(JSON.stringify({ accept: true, mission: "劫盐船", destination: "芦花渡" }));
  const disp = await (await send({ action: "dispatch", name: "玄天宗", note: "带赵狠孙豹去劫船", members: ["赵狠", "孙豹"] })).json();
  expect(disp.ok).toBe(true);
  expect(disp.expedition.team).toEqual(["赵狠", "孙豹"]);

  const rec = await (await send({ action: "recall", name: "玄天宗", note: "风紧先扯" })).json();
  expect(rec.ok).toBe(true);
  row = await read();
  expect(parseExtensions(row.extensions).orders?.[0].phase).toBe("归驻");
});
