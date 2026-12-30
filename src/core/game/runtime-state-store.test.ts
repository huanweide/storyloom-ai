/**
 * W3 接引擎（游戏侧）测试：syncGameRuntimeState
 * mock prisma，用内存数组模拟 RuntimeStateSnapshot 表；叙事账本用真实 readNarrative（emptyLedger + commitments）。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    runtimeStateSnapshot: { findFirst: vi.fn(), create: vi.fn() },
    gameSaga: { findUnique: vi.fn() },
  },
}));

import { prisma } from "@/lib/prisma";
import { emptyLedger, writeEnvelope } from "./narrative/ledger";
import { syncGameRuntimeState, type PersistedRuntimeState } from "./runtime-state-store";

const findFirst = prisma.runtimeStateSnapshot.findFirst as any;
const create = prisma.runtimeStateSnapshot.create as any;
const findSaga = prisma.gameSaga.findUnique as any;

let rows: Array<{ chapter: number; snapshot: any }> = [];
let saga: { relations: any; causality: any } = { relations: {}, causality: null };

beforeEach(() => {
  rows = [];
  saga = { relations: {}, causality: null };
  vi.clearAllMocks();
  findFirst.mockImplementation(async () => {
    if (rows.length === 0) return null;
    return [...rows].sort((a, b) => b.chapter - a.chapter)[0];
  });
  create.mockImplementation(async ({ data }: any) => {
    rows.push({ chapter: data.chapter, snapshot: data.snapshot });
    return { id: "row-" + data.chapter, ...data };
  });
  findSaga.mockImplementation(async () => saga);
});

function causalityWith(commitments: any[]) {
  return writeEnvelope(null, [], { ...emptyLedger(), commitments: commitments as any });
}

describe("W3 · 第一份快照（initial）", () => {
  it("从 relations 生成好感事实、从 commitments 生成五态 hook；chapter=round", async () => {
    saga.relations = { 苏绾: { level: 5, reason: "" }, 沈砚: { level: -3, reason: "" } };
    saga.causality = causalityWith([
      { id: "c1", description: "找回玉佩", status: "pending", source: "player", priority: "high", plantedRound: 1 },
      { id: "c2", description: "揭开身世", status: "partially_fulfilled", source: "causality", priority: "medium", plantedRound: 1 },
    ]);
    const res = await syncGameRuntimeState({ sagaId: "s1", projectId: "p1", round: 1 });
    expect(res).toMatchObject({ persisted: true, chapter: 1, mode: "initial" });
    expect(rows).toHaveLength(1);
    const { runtime, commitmentHookIds } = rows[0].snapshot as PersistedRuntimeState;
    expect(runtime.manifest.lastAppliedChapter).toBe(1);
    expect(runtime.currentState.facts).toHaveLength(2);
    expect(runtime.currentState.facts.find((f) => f.subject === "苏绾")).toMatchObject({ predicate: "好感度", object: "5", validFromChapter: 0, validUntilChapter: null });
    expect(runtime.hooks.hooks).toHaveLength(2);
    expect(runtime.hooks.hooks.find((h) => h.hookId === "c1")!.status).toBe("open");
    expect(runtime.hooks.hooks.find((h) => h.hookId === "c2")!.status).toBe("progressing");
    expect(commitmentHookIds).toEqual({ c1: "c1", c2: "c2" });
  });
});

describe("W3 · 增量同步（delta）", () => {
  beforeEach(async () => {
    saga.relations = { 苏绾: { level: 5, reason: "" } };
    saga.causality = causalityWith([
      { id: "c1", description: "找回玉佩", status: "pending", source: "player", priority: "high", plantedRound: 1 },
    ]);
    await syncGameRuntimeState({ sagaId: "s1", projectId: "p1", round: 1 });
  });

  it("好感变化 → 旧事实封口到上一轮、新事实开新有效期；新角色开新事实", async () => {
    saga.relations = { 苏绾: { level: 0, reason: "" }, 沈砚: { level: 10, reason: "" } };
    const res = await syncGameRuntimeState({ sagaId: "s1", projectId: "p1", round: 2 });
    expect(res).toMatchObject({ persisted: true, chapter: 2, mode: "delta" });
    const { runtime } = rows.find((r) => r.chapter === 2)!.snapshot as PersistedRuntimeState;
    const oldFact = runtime.currentState.facts.find((f) => f.subject === "苏绾" && f.object === "5")!;
    const newFact = runtime.currentState.facts.find((f) => f.subject === "苏绾" && f.object === "0")!;
    expect(oldFact.validUntilChapter).toBe(1);
    expect(newFact.validFromChapter).toBe(2);
    expect(newFact.validUntilChapter).toBeNull();
    expect(runtime.currentState.facts.find((f) => f.subject === "沈砚")!.object).toBe("10");
    expect(runtime.manifest.lastAppliedChapter).toBe(2);
    // 第一份快照本身没被改
    expect((rows.find((r) => r.chapter === 1)!.snapshot as PersistedRuntimeState).runtime.currentState.facts.find((f) => f.object === "5")!.validUntilChapter).toBeNull();
  });

  it("承诺 fulfilled → hook resolved；新承诺 → 仲裁器起名 hook 并写入映射", async () => {
    saga.causality = causalityWith([
      { id: "c1", description: "找回玉佩", status: "fulfilled", source: "player", priority: "high", plantedRound: 1 },
      { id: "c3", description: "查明纵火者", status: "pending", source: "ai", priority: "medium", plantedRound: 2 },
    ]);
    await syncGameRuntimeState({ sagaId: "s1", projectId: "p1", round: 2 });
    const { runtime, commitmentHookIds } = rows.find((r) => r.chapter === 2)!.snapshot as PersistedRuntimeState;
    const h1 = runtime.hooks.hooks.find((h) => h.hookId === "c1")!;
    expect(h1.status).toBe("resolved");
    expect(h1.lastAdvancedChapter).toBe(2);
    // 新承诺由仲裁器命名（不叫 c3），映射记下 c3 → hook
    expect(commitmentHookIds.c3).toBeTruthy();
    expect(commitmentHookIds.c3).not.toBe("c3");
    const h3 = runtime.hooks.hooks.find((h) => h.hookId === commitmentHookIds.c3)!;
    expect(h3.status).toBe("open");
    expect(h3.expectedPayoff).toBe("查明纵火者");
  });

  it("同一轮重复同步 → 幂等跳过（already-applied），不再新建快照", async () => {
    const before = rows.length;
    const res = await syncGameRuntimeState({ sagaId: "s1", projectId: "p1", round: 2 });
    const res2 = await syncGameRuntimeState({ sagaId: "s1", projectId: "p1", round: 2 });
    expect(res.persisted).toBe(true);
    expect(res2).toMatchObject({ persisted: false, mode: "already-applied", chapter: 2 });
    expect(rows.filter((r) => r.chapter === 2)).toHaveLength(1);
  });

  it("跳轮（已有第 2 轮，直接同步第 4 轮）→ STATE_PROJECTION_GAP", async () => {
    await syncGameRuntimeState({ sagaId: "s1", projectId: "p1", round: 2 });
    try {
      await syncGameRuntimeState({ sagaId: "s1", projectId: "p1", round: 4 });
      throw new Error("应该抛错");
    } catch (e: any) {
      expect(e.code).toBe("STATE_PROJECTION_GAP");
      expect(e.firstPendingChapter).toBe(3);
    }
    expect(rows.some((r) => r.chapter === 4)).toBe(false);
  });

  it("关系不变时重复 upsert 是 no-op：不产生重复事实", async () => {
    saga.relations = { 苏绾: { level: 5, reason: "" } };
    await syncGameRuntimeState({ sagaId: "s1", projectId: "p1", round: 2 });
    const { runtime } = rows.find((r) => r.chapter === 2)!.snapshot as PersistedRuntimeState;
    expect(runtime.currentState.facts.filter((f) => f.subject === "苏绾")).toHaveLength(1);
  });
});
