/**
 * W7 Outbox 测试（mock prisma，不起真库）
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    gameOutbox: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { prisma } from "@/lib/prisma";
import { enqueueOutbox, pendingOutbox, markOutboxDone, markOutboxFailed, runOutbox } from "./game-outbox";

const findUnique = prisma.gameOutbox.findUnique as any;
const findMany = prisma.gameOutbox.findMany as any;
const create = prisma.gameOutbox.create as any;
const update = prisma.gameOutbox.update as any;

beforeEach(() => {
  vi.clearAllMocks();
  create.mockImplementation(async ({ data }: any) => ({ id: "ob-new", ...data }));
  update.mockResolvedValue({});
});

describe("W7 · enqueueOutbox 幂等", () => {
  it("不存在 → 创建一条，键为 (sagaId, round, kind)", async () => {
    findUnique.mockResolvedValue(null);
    const r = await enqueueOutbox({ sagaId: "s1", sessionId: "sess", round: 3, kind: "semantic", payload: { a: 1 } });
    expect(r).toEqual({ id: "ob-new", created: true });
    expect(findUnique).toHaveBeenCalledWith({ where: { sagaId_round_kind: { sagaId: "s1", round: 3, kind: "semantic" } } });
    expect(create).toHaveBeenCalledWith({
      data: { sagaId: "s1", sessionId: "sess", round: 3, kind: "semantic", payload: { a: 1 } },
    });
  });

  it("同 (sagaId, round, kind) 再入队 → 不新建，只更新 payload/status，created=false", async () => {
    findUnique.mockResolvedValue({ id: "ob-1", status: "pending" });
    const r = await enqueueOutbox({ sagaId: "s1", sessionId: "sess", round: 3, kind: "semantic", payload: { a: 2 } });
    expect(r).toEqual({ id: "ob-1", created: false });
    expect(create).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({ where: { id: "ob-1" }, data: { payload: { a: 2 }, status: "pending", sessionId: "sess" } });
  });

  it("已 done 的补账项再次入队 → 跳过，不重置状态", async () => {
    findUnique.mockResolvedValue({ id: "ob-1", status: "done" });
    const r = await enqueueOutbox({ sagaId: "s1", sessionId: "sess", round: 3, kind: "semantic", payload: {} });
    expect(r).toEqual({ id: "ob-1", created: false, skipped: true });
    expect(update).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
});

describe("W7 · pendingOutbox 只取可重试的", () => {
  it("where: status in pending/failed 且 attempts < maxAttempts（默认 3）", async () => {
    findMany.mockResolvedValue([]);
    await pendingOutbox("s1");
    expect(findMany).toHaveBeenCalledWith({
      where: { sagaId: "s1", status: { in: ["pending", "failed"] }, attempts: { lt: 3 } },
      orderBy: [{ round: "asc" }, { createdAt: "asc" }],
    });
  });
});

describe("W7 · markOutboxDone / Failed", () => {
  it("done 清掉 lastError；failed 累加 attempts 并截断 lastError", async () => {
    await markOutboxDone("ob-1");
    expect(update).toHaveBeenCalledWith({ where: { id: "ob-1" }, data: { status: "done", lastError: null } });
    const long = "x".repeat(900);
    await markOutboxFailed("ob-2", new Error(long));
    const arg = update.mock.calls.at(-1)[0];
    expect(arg.data.status).toBe("failed");
    expect(arg.data.attempts).toEqual({ increment: 1 });
    expect(arg.data.lastError.length).toBe(500);
  });
});

describe("W7 · runOutbox：按 kind 分派，成功 done、失败 failed、无 handler 跳过", () => {
  it("三条：semantic 成功 / relay 抛错 / family 无 handler", async () => {
    findMany.mockResolvedValue([
      { id: "o1", sagaId: "s1", sessionId: "x", round: 1, kind: "semantic", payload: {}, status: "pending", attempts: 0, lastError: null },
      { id: "o2", sagaId: "s1", sessionId: "x", round: 1, kind: "relay", payload: {}, status: "pending", attempts: 0, lastError: null },
      { id: "o3", sagaId: "s1", sessionId: "x", round: 1, kind: "family", payload: {}, status: "pending", attempts: 0, lastError: null },
    ]);
    const semantic = vi.fn(async () => {});
    const relay = vi.fn(async () => {
      throw new Error("boom");
    });
    const res = await runOutbox("s1", { semantic, relay });
    expect(res).toEqual({ done: 1, failed: 1, skipped: 1 });
    expect(semantic).toHaveBeenCalledTimes(1);
    expect(relay).toHaveBeenCalledTimes(1);
    const updates = update.mock.calls.map((c: any) => c[0]);
    expect(updates).toContainEqual({ where: { id: "o1" }, data: { status: "done", lastError: null } });
    expect(updates.find((u: any) => u.where.id === "o2")!.data).toMatchObject({ status: "failed", attempts: { increment: 1 } });
    expect(updates.find((u: any) => u.where.id === "o2")!.data.lastError).toContain("boom");
    // 没有 handler 的保持 pending，不被改写
    expect(updates.some((u: any) => u.where.id === "o3")).toBe(false);
  });

  it("同一条补账重复 run 时：已 done 的不会被 findMany 再取出（由 where 保证）", async () => {
    findMany.mockResolvedValueOnce([
      { id: "o1", sagaId: "s1", sessionId: "x", round: 1, kind: "semantic", payload: {}, status: "pending", attempts: 0, lastError: null },
    ]);
    findMany.mockResolvedValueOnce([]);
    const h = vi.fn(async () => {});
    await runOutbox("s1", { semantic: h });
    await runOutbox("s1", { semantic: h });
    expect(h).toHaveBeenCalledTimes(1);
    // 每次查询条件都排除了 done
    for (const call of findMany.mock.calls) {
      expect(call[0].where.status).toEqual({ in: ["pending", "failed"] });
      expect(call[0].where.attempts).toEqual({ lt: 3 });
    }
  });
});