/**
 * game-outbox.ts —— 游戏尾账 Outbox（W7）：可晚点做的补账项，幂等、可重试、可查询
 *
 * 设计（对照 SPEC W7）：
 *   · 键 = (sagaId, round, kind) —— 同一轮同一种补账只入队一次；
 *   · 已完成的（status="done"）再次入队不会重置，不会重做；
 *   · 未完成重新入队会覆盖 payload 并回到 pending；
 *   · runOutbox 逐条交给对应 handler（按 kind 注册）：成功 → done；失败 → failed + attempts+1 + lastError；
 *     attempts 达到上限（默认 3）的不再被取出；没有 handler 的 kind 本轮跳过、保持 pending 等下一轮补上。
 *
 * 宿主（game-engine 尾账）以后只需：`void enqueueOutbox(...)` + 流结束后 `void runOutbox(sagaId, handlers)`；
 * 本模块本身不接 LLM、不改 GameState，只负责出队/入队/记账。
 */

import { prisma } from "@/lib/prisma";

export interface OutboxRow {
  id: string;
  sagaId: string;
  sessionId: string;
  round: number;
  kind: string;
  payload: unknown;
  status: string;
  attempts: number;
  lastError: string | null;
}

export type OutboxHandler = (payload: any, row: OutboxRow) => Promise<void> | void;

export const OUTBOX_MAX_ATTEMPTS = 3;

/** 入队（幂等：同 sagaId+round+kind 只保留一条） */
export async function enqueueOutbox(input: {
  sagaId: string;
  sessionId: string;
  round: number;
  kind: string;
  payload?: unknown;
}): Promise<{ id: string; created: boolean; skipped?: boolean }> {
  const existing = await prisma.gameOutbox.findUnique({
    where: { sagaId_round_kind: { sagaId: input.sagaId, round: input.round, kind: input.kind } },
  });
  if (existing) {
    if (existing.status === "done") return { id: existing.id, created: false, skipped: true };
    await prisma.gameOutbox.update({
      where: { id: existing.id },
      data: { payload: (input.payload ?? {}) as any, status: "pending", sessionId: input.sessionId },
    });
    return { id: existing.id, created: false };
  }
  const row = await prisma.gameOutbox.create({
    data: {
      sagaId: input.sagaId,
      sessionId: input.sessionId,
      round: input.round,
      kind: input.kind,
      payload: (input.payload ?? {}) as any,
    },
  });
  return { id: row.id, created: true };
}

/** 取该游戏本尚未完成（pending/failed 且未超重试上限）的补账项 */
export async function pendingOutbox(sagaId: string, opts?: { maxAttempts?: number; limit?: number }): Promise<OutboxRow[]> {
  const maxAttempts = opts?.maxAttempts ?? OUTBOX_MAX_ATTEMPTS;
  const rows = await prisma.gameOutbox.findMany({
    where: { sagaId, status: { in: ["pending", "failed"] }, attempts: { lt: maxAttempts } },
    orderBy: [{ round: "asc" }, { createdAt: "asc" }],
    ...(opts?.limit ? { take: opts.limit } : {}),
  });
  return rows as unknown as OutboxRow[];
}

export async function markOutboxDone(id: string): Promise<void> {
  await prisma.gameOutbox.update({ where: { id }, data: { status: "done", lastError: null } });
}

export async function markOutboxFailed(id: string, error: unknown): Promise<void> {
  const msg = error instanceof Error ? error.message : String(error ?? "unknown error");
  await prisma.gameOutbox.update({
    where: { id },
    data: { status: "failed", attempts: { increment: 1 }, lastError: msg.slice(0, 500) },
  });
}

/**
 * 处理该游戏本当前可处理的补账项。返回本批 done/failed/skipped 数量。
 */
export async function runOutbox(
  sagaId: string,
  handlers: Record<string, OutboxHandler>,
  opts?: { maxAttempts?: number; maxRows?: number },
): Promise<{ done: number; failed: number; skipped: number }> {
  const rows = await pendingOutbox(sagaId, { maxAttempts: opts?.maxAttempts, limit: opts?.maxRows ?? 10 });
  let done = 0;
  let failed = 0;
  let skipped = 0;
  for (const row of rows) {
    const handler = handlers[row.kind];
    if (!handler) {
      skipped += 1;
      continue;
    }
    try {
      await handler(row.payload, row);
      await markOutboxDone(row.id);
      done += 1;
    } catch (e) {
      await markOutboxFailed(row.id, e);
      failed += 1;
    }
  }
  return { done, failed, skipped };
}
