/**
 * W10 遥测模块单测（mock prisma）
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    turnMetric: { create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
  },
}));

import { prisma } from "@/lib/prisma";
import { sanitizeTurnMetric, recordTurnMetric, getTurnMetricByTrace, listTurnMetrics, newTurnTraceId } from "./turn-metrics";

const create = prisma.turnMetric.create as any;
const findUnique = prisma.turnMetric.findUnique as any;
const findMany = prisma.turnMetric.findMany as any;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("W10 · sanitizeTurnMetric", () => {
  it("五个数字都在：traceId / firstTokenMs / tailMs / promptTokens / completionTokens / outboxLagMs", () => {
    const d = sanitizeTurnMetric({
      traceId: " t-1 ",
      projectId: "p1",
      sagaId: "s1",
      sessionId: "sess",
      round: 3,
      firstTokenMs: 812,
      tailMs: 1500,
      promptTokens: 1200,
      completionTokens: 340,
      outboxLagMs: 45,
    });
    expect(d).toEqual({
      traceId: "t-1",
      projectId: "p1",
      sagaId: "s1",
      sessionId: "sess",
      round: 3,
      firstTokenMs: 812,
      tailMs: 1500,
      promptTokens: 1200,
      completionTokens: 340,
      outboxLagMs: 45,
    });
  });

  it("缺 traceId 自动生成；负数/NaN/小数被收敛；缺省 token 记 0、缺省耗时记 null", () => {
    const d = sanitizeTurnMetric({ round: 2.7, firstTokenMs: -5, tailMs: Number.NaN, promptTokens: -1, completionTokens: 12.6 });
    expect(d.traceId).toMatch(/[0-9a-f-]{20,}/);
    expect(d.round).toBe(2);
    expect(d.firstTokenMs).toBe(0);
    expect(d.tailMs).toBeNull();
    expect(d.promptTokens).toBe(0);
    expect(d.completionTokens).toBe(13);
    expect(d.outboxLagMs).toBeNull();
    expect(d.sagaId).toBeNull();
  });

  it("newTurnTraceId 每次不同", () => {
    expect(newTurnTraceId()).not.toBe(newTurnTraceId());
  });
});

describe("W10 · recordTurnMetric / 查询", () => {
  it("create 收到的是规范化后的数据，返回 id 与 traceId", async () => {
    create.mockResolvedValue({ id: "row1", traceId: "t-9" });
    const r = await recordTurnMetric({ traceId: "t-9", round: 1, firstTokenMs: 300, tailMs: 900, promptTokens: 100, completionTokens: 50, outboxLagMs: 20 });
    expect(r).toEqual({ id: "row1", traceId: "t-9" });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ traceId: "t-9", round: 1, firstTokenMs: 300, tailMs: 900, promptTokens: 100, completionTokens: 50, outboxLagMs: 20 }),
    });
  });

  it("getTurnMetricByTrace 按 traceId 唯一查；listTurnMetrics 按 sagaId 取最近 limit 条", async () => {
    findUnique.mockResolvedValue({ traceId: "t-9" });
    await getTurnMetricByTrace("t-9");
    expect(findUnique).toHaveBeenCalledWith({ where: { traceId: "t-9" } });
    findMany.mockResolvedValue([]);
    await listTurnMetrics("s1", 5);
    expect(findMany).toHaveBeenCalledWith({ where: { sagaId: "s1" }, orderBy: { createdAt: "desc" }, take: 5 });
    await listTurnMetrics("s1", 9999);
    expect(findMany.mock.calls.at(-1)[0].take).toBe(200);
  });
});
