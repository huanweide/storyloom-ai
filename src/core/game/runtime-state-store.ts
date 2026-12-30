/**
 * runtime-state-store.ts —— W3 接引擎（游戏侧）：每一轮把结算后的状态写进 RuntimeState 快照
 *
 * 输入是这一轮已经落库的权威状态：
 *   · GameSaga.relations    → facts（subject=角色名，predicate="好感度"，object=等级）
 *   · saga.causality 的叙事账本 commitments（五态） → hooks（InkOS HookRecord 五态）
 * 输出：RuntimeStateSnapshot 表里新增一行 { projectId, sagaId, chapter=round, snapshot }。
 *
 * 语义沿用 vendored InkOS reducer：
 *   · 第一份快照：直接从当前状态构建（manifest.lastAppliedChapter = round），不需要 delta；
 *   · 之后每轮：factOps.upsert（相同对象自动跳过、变化则封口旧事实并开新有效期）、
 *     hook 状态变化的走 hookOps.upsert、新伏笔走 newHookCandidates（编号由仲裁器分配 hook / hook-2…，
 *     并在本模块的 commitmentHookIds 里记下「承诺 id → hookId」映射）；
 *   · 同一轮重复同步：幂等跳过（already-applied）；
 *   · 跳轮（已有快照在第 2 轮、直接同步第 4 轮）：抛 STATE_PROJECTION_GAP；
 *   · 写快照失败由调用方（game-engine）兜底，不影响本轮正文与主账。
 */

import { prisma } from "@/lib/prisma";
import { readNarrative } from "./narrative/ledger";
import { applyRuntimeStateDelta, type RuntimeStateSnapshot } from "../vendor/inkos/state-reducer";
import { arbitrateRuntimeStateDeltaHooks } from "../vendor/inkos/hook-arbiter";
import type { HookRecord, NewHookCandidate } from "../vendor/inkos/runtime-state";
import { buildRuntimeStateSnapshot, commitmentToHookRecord } from "../shared/runtime-state-bridge";

export interface PersistedRuntimeState {
  /** vendored InkOS RuntimeStateSnapshot 原样（manifest / currentState / hooks / chapterSummaries） */
  runtime: RuntimeStateSnapshot;
  /** 承诺 id → hookId（新伏笔由仲裁器起名 hook / hook-2…，需与游戏账本里的承诺对上号） */
  commitmentHookIds: Record<string, string>;
}

export interface GameRuntimeSyncResult {
  persisted: boolean;
  chapter: number;
  mode?: "initial" | "delta" | "already-applied";
  hooks?: number;
  facts?: number;
}

interface CommitmentLike {
  id: string;
  description: string;
  status: string;
  source?: string;
  priority?: string;
  plantedRound?: number;
}

/** 关系表 → 好感事实（每轮全量 upsert；reducer 对相同对象自动跳过） */
export function relationFacts(relations: unknown): Array<{ subject: string; predicate: string; object: string }> {
  const out: Array<{ subject: string; predicate: string; object: string }> = [];
  if (!relations || typeof relations !== "object") return out;
  for (const [name, v] of Object.entries(relations as Record<string, unknown>)) {
    if (!name.trim()) continue;
    const level = (v as { level?: unknown } | null)?.level;
    if (typeof level === "number" && Number.isFinite(level)) {
      out.push({ subject: name.trim(), predicate: "好感度", object: String(Math.trunc(level)) });
    }
  }
  return out;
}

function unwrapPersisted(raw: unknown): PersistedRuntimeState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.runtime && typeof r.runtime === "object") {
    return {
      runtime: r.runtime as RuntimeStateSnapshot,
      commitmentHookIds: (r.commitmentHookIds as Record<string, string>) || {},
    };
  }
  // 兼容直接存了裸 RuntimeStateSnapshot 的情况
  if (r.manifest && r.currentState) return { runtime: raw as RuntimeStateSnapshot, commitmentHookIds: {} };
  return null;
}

/** 同步一轮：[round] 必须紧接在上一份快照之后（或就是同一轮 → 幂等跳过） */
export async function syncGameRuntimeState(input: {
  sagaId: string;
  /** 从零新建的游戏本没有小说项目（null）—— 快照仍要能落库 */
  projectId: string | null;
  round: number;
}): Promise<GameRuntimeSyncResult> {
  const { sagaId, projectId, round } = input;
  const existing = await prisma.runtimeStateSnapshot.findFirst({
    where: { sagaId },
    orderBy: { chapter: "desc" },
  });
  if (existing && existing.chapter >= round) {
    return { persisted: false, chapter: existing.chapter, mode: "already-applied" };
  }
  if (existing && existing.chapter < round - 1) {
    const err = Object.assign(
      new Error(`STATE_PROJECTION_GAP: 已有快照在第 ${existing.chapter} 轮，不能直接跳到第 ${round} 轮`),
      { code: "STATE_PROJECTION_GAP", firstPendingChapter: existing.chapter + 1 },
    );
    throw err;
  }

  const saga = await prisma.gameSaga.findUnique({
    where: { id: sagaId },
    select: { relations: true, causality: true },
  });
  const facts = relationFacts(saga?.relations);
  const ledger = readNarrative(saga?.causality);
  const commitments = ((ledger?.commitments || []) as unknown as CommitmentLike[]).filter(
    (c) => c && typeof c.id === "string" && c.id.length > 0 && typeof c.description === "string",
  );

  // ── 第一份快照：直接构建 ──
  if (!existing) {
    const runtime = buildRuntimeStateSnapshot({
      facts: facts.map((f) => ({ subject: f.subject, attribute: f.predicate, value: f.object })),
      commitments: commitments.map((c) => ({
        id: c.id,
        description: c.description,
        status: c.status,
        source: c.source,
        priority: c.priority,
      })),
      chapter: round,
      summaryChapter: round,
    });
    const ids: Record<string, string> = {};
    for (const c of commitments) ids[c.id] = c.id;
    const persisted: PersistedRuntimeState = { runtime, commitmentHookIds: ids };
    await prisma.runtimeStateSnapshot.create({
      data: { projectId: projectId ?? null, sagaId, chapter: round, snapshot: persisted as any },
    });
    return {
      persisted: true,
      chapter: round,
      mode: "initial",
      hooks: runtime.hooks.hooks.length,
      facts: runtime.currentState.facts.length,
    };
  }

  // ── 增量：上一份快照 + delta ──
  const prev = unwrapPersisted(existing.snapshot);
  if (!prev) throw new Error("RuntimeState 快照损坏：无法解析 snapshot");
  const prevRuntime = prev.runtime;
  const hookIds: Record<string, string> = { ...prev.commitmentHookIds };
  for (const c of commitments) {
    if (!hookIds[c.id] && prevRuntime.hooks.hooks.some((h) => h.hookId === c.id)) hookIds[c.id] = c.id;
  }

  const hookUpserts: HookRecord[] = [];
  const newHookCandidates: NewHookCandidate[] = [];
  const candidateCommitmentIds: string[] = [];
  for (const c of commitments) {
    const mappedId = hookIds[c.id];
    const existingHook = mappedId ? prevRuntime.hooks.hooks.find((h) => h.hookId === mappedId) : undefined;
    if (existingHook) {
      const desired = commitmentToHookRecord(
        { id: c.id, description: c.description, status: c.status, source: c.source },
        typeof c.plantedRound === "number" ? c.plantedRound : round,
      );
      if (existingHook.status !== desired.status) {
        hookUpserts.push({
          ...existingHook,
          status: desired.status,
          lastAdvancedChapter:
            desired.status === "progressing" || desired.status === "resolved" ? round : existingHook.lastAdvancedChapter,
          notes: desired.status === "superseded" ? desired.notes || existingHook.notes : existingHook.notes,
          expectedPayoff: existingHook.expectedPayoff || desired.expectedPayoff,
          type: existingHook.type || desired.type,
        });
      }
    } else {
      newHookCandidates.push({
        type: c.source || "commitment",
        expectedPayoff: c.description || c.id,
        notes: `commitment:${c.id}`,
      });
      candidateCommitmentIds.push(c.id);
    }
  }

  const deltaBase = {
    chapter: round,
    factOps: { upsert: facts, expire: [] },
    hookOps: { upsert: hookUpserts, mention: [], resolve: [], defer: [] },
    newHookCandidates,
  };
  const { resolvedDelta, decisions } = arbitrateRuntimeStateDeltaHooks({
    hooks: prevRuntime.hooks.hooks,
    delta: deltaBase as any,
    allowNewHooks: true,
  });
  for (const d of decisions) {
    const cid = d.candidate?.notes?.startsWith("commitment:") ? d.candidate.notes.slice("commitment:".length) : "";
    if (d.hookId && cid) hookIds[cid] = d.hookId;
    // 兜底：按顺序对上号
    else if (d.hookId) {
      const idx = decisions.indexOf(d);
      if (candidateCommitmentIds[idx]) hookIds[candidateCommitmentIds[idx]] = d.hookId;
    }
  }

  const next = applyRuntimeStateDelta({ snapshot: prevRuntime, delta: resolvedDelta });
  const persisted: PersistedRuntimeState = { runtime: next, commitmentHookIds: hookIds };
  await prisma.runtimeStateSnapshot.create({
    data: { projectId: projectId ?? null, sagaId, chapter: round, snapshot: persisted as any },
  });
  return {
    persisted: true,
    chapter: round,
    mode: "delta",
    hooks: next.hooks.hooks.length,
    facts: next.currentState.facts.length,
  };
}
