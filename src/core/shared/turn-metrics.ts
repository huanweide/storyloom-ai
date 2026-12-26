/**
 * turn-metrics.ts —— W10 遥测：一回合五个数字（首字延迟 / 尾账时长 / token 用量 / trace id / outbox 延迟）
 *
 * 数据源：game-engine 在回合里采集（turnStartedAt / firstTokenAt / tailStartAt / doneAt / outboxDoneAt，
 * 以及流式 chunk 带的 usage），回合结束（含 game_done 之后的补账箱）后调用 recordTurnMetric 写入 TurnMetric 表。
 *
 * 纯逻辑（sanitizeTurnMetric / newTurnTraceId）可单测；prisma 只在 recordTurnMetric / 查询函数里用到。
 */

import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";

export interface TurnMetricInput {
  traceId?: string;
  projectId?: string | null;
  sagaId?: string | null;
  sessionId?: string | null;
  round: number;
  firstTokenMs?: number | null;
  tailMs?: number | null;
  promptTokens?: number;
  completionTokens?: number;
  outboxLagMs?: number | null;
}

export interface TurnMetricData {
  traceId: string;
  projectId: string | null;
  sagaId: string | null;
  sessionId: string | null;
  round: number;
  firstTokenMs: number | null;
  tailMs: number | null;
  promptTokens: number;
  completionTokens: number;
  outboxLagMs: number | null;
}

export function newTurnTraceId(): string {
  return randomUUID();
}

function nonNegIntOrNull(v: number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return Math.max(0, Math.round(v));
}

/** 规范化输入：负数/NaN/小数都收敛；traceId 缺失时自动生成 */
export function sanitizeTurnMetric(input: TurnMetricInput): TurnMetricData {
  const roundRaw = typeof input.round === "number" && Number.isFinite(input.round) ? input.round : 0;
  return {
    traceId: (typeof input.traceId === "string" && input.traceId.trim()) || newTurnTraceId(),
    projectId: input.projectId ?? null,
    sagaId: input.sagaId ?? null,
    sessionId: input.sessionId ?? null,
    round: Math.max(0, Math.trunc(roundRaw)),
    firstTokenMs: nonNegIntOrNull(input.firstTokenMs),
    tailMs: nonNegIntOrNull(input.tailMs),
    promptTokens: nonNegIntOrNull(input.promptTokens) ?? 0,
    completionTokens: nonNegIntOrNull(input.completionTokens) ?? 0,
    outboxLagMs: nonNegIntOrNull(input.outboxLagMs),
  };
}

/** 写入一条回合遥测；调用方负责 catch（记录失败不影响本轮） */
export async function recordTurnMetric(input: TurnMetricInput): Promise<{ id: string; traceId: string }> {
  const data = sanitizeTurnMetric(input);
  const row = await prisma.turnMetric.create({ data });
  return { id: row.id, traceId: row.traceId };
}

/** 按 trace id 查这一回合的五个数字 */
export async function getTurnMetricByTrace(traceId: string) {
  return prisma.turnMetric.findUnique({ where: { traceId } });
}

/** 最近的回合遥测（按游戏本） */
export async function listTurnMetrics(sagaId: string, limit = 20) {
  return prisma.turnMetric.findMany({
    where: { sagaId },
    orderBy: { createdAt: "desc" },
    take: Math.max(1, Math.min(200, Math.trunc(limit))),
  });
}
