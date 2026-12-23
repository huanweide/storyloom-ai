/**
 * runtime-state-bridge.ts —— Storyloom 既有表 ↔ vendored InkOS RuntimeState 桥接（W3）
 *
 * 目的：不推翻现有 Prisma 模型，让小说侧已有的
 *   - ConsistencyFact（subject, attribute, value）
 *   - PendingCommitment（五态）
 * 能以 InkOS 的 RuntimeStateSnapshot（facts 带有效期 / hooks 五态）形态进入
 * vendored `applyRuntimeStateDelta` 与 `hook-arbiter`，以后整条链路切到新内核时只换调用处。
 *
 * 纯映射、零 IO、零 LLM。
 */

import type {
  ChapterSummaryRow,
  ChapterSummariesState,
  CurrentStateFact,
  CurrentStateState,
  HookRecord,
  HookStatus,
  HooksState,
  StateManifest,
} from "../vendor/inkos/runtime-state";
import type { RuntimeStateSnapshot } from "../vendor/inkos/state-reducer";
import type { RuntimeStateDelta } from "../vendor/inkos/runtime-state";
import { applyFactDelta, type FactLedger } from "./fact-ledger";

export interface ConsistencyFactLike {
  subject: string;
  attribute: string;
  value: string;
  source?: string | null;
  /** 下列可选列在迁移后存在（见 spec §3）；没有时按默认 0/null 处理 */
  validFromChapter?: number | null;
  validUntilChapter?: number | null;
  sourceChapter?: number | null;
}

export interface PendingCommitmentLike {
  id?: string;
  description: string;
  status: string; // pending | detected | partially_fulfilled | fulfilled | voided
  voidReason?: string | null;
  source?: string | null;
  sourceNodeId?: string | null;
  priority?: string | null;
}

/** ConsistencyFact → InkOS CurrentStateFact（predicate = attribute，object = value） */
export function factToCurrentStateFact(f: ConsistencyFactLike, fallbackChapter = 0): CurrentStateFact {
  const from = typeof f.validFromChapter === "number" ? f.validFromChapter : fallbackChapter;
  return {
    subject: String(f.subject ?? "").trim(),
    predicate: String(f.attribute ?? "").trim(),
    object: String(f.value ?? "").trim(),
    validFromChapter: Math.max(0, Math.trunc(from)),
    validUntilChapter: typeof f.validUntilChapter === "number" ? Math.max(0, Math.trunc(f.validUntilChapter)) : null,
    sourceChapter: typeof f.sourceChapter === "number" ? Math.max(0, Math.trunc(f.sourceChapter)) : Math.max(0, Math.trunc(from)),
  };
}

/** InkOS CurrentStateFact → ConsistencyFact 形状 */
export function currentStateFactToFact(c: CurrentStateFact): Required<Pick<ConsistencyFactLike, "subject" | "attribute" | "value" | "validFromChapter" | "validUntilChapter" | "sourceChapter">> {
  return {
    subject: c.subject,
    attribute: c.predicate,
    value: c.object,
    validFromChapter: c.validFromChapter,
    validUntilChapter: c.validUntilChapter,
    sourceChapter: c.sourceChapter,
  };
}

const COMMITMENT_TO_HOOK: Record<string, HookStatus> = {
  pending: "open",
  detected: "open",
  partially_fulfilled: "progressing",
  fulfilled: "resolved",
  voided: "superseded",
};

const HOOK_TO_COMMITMENT: Record<HookStatus, string> = {
  open: "pending",
  progressing: "partially_fulfilled",
  deferred: "pending",
  resolved: "fulfilled",
  superseded: "voided",
};

/** PendingCommitment（五态）→ InkOS HookRecord（五态） */
export function commitmentToHookRecord(c: PendingCommitmentLike, chapter = 1): HookRecord {
  const status: HookStatus = COMMITMENT_TO_HOOK[c.status] || "open";
  const hookId = (c.id && c.id.trim()) || `commitment-${hashId(c.description)}`;
  const notes =
    status === "superseded"
      ? [c.voidReason, c.description].filter(Boolean).join(" | ").trim()
      : (c.description || "");
  return {
    hookId,
    startChapter: Math.max(0, Math.trunc(chapter)),
    type: c.source || "commitment",
    status,
    lastAdvancedChapter: Math.max(0, Math.trunc(chapter)),
    expectedPayoff: c.description || "",
    notes,
  };
}

/** InkOS HookRecord → Prisma PendingCommitment 形状（写入侧） */
export function hookRecordToCommitment(h: HookRecord): {
  description: string;
  status: string;
  voidReason: string | null;
  source: string;
} {
  return {
    description: h.expectedPayoff || h.notes || "",
    status: HOOK_TO_COMMITMENT[h.status] || "pending",
    voidReason: h.status === "superseded" ? h.notes || null : null,
    source: h.type || "commitment",
  };
}

/** 现有 ConsistencyFact[] → FactLedger（接入 fact-ledger 的带有效期算法） */
export function ledgerFromFacts(facts: ConsistencyFactLike[], chapter = 0): FactLedger {
  const out: FactLedger = { chapter: Math.max(0, Math.trunc(chapter)), facts: [] };
  for (const f of facts || []) {
    const c = factToCurrentStateFact(f, 0);
    if (!c.subject || !c.predicate || !c.object) continue;
    out.facts.push({
      subject: c.subject,
      predicate: c.predicate,
      object: c.object,
      validFromChapter: c.validFromChapter,
      validUntilChapter: c.validUntilChapter,
      sourceChapter: c.sourceChapter,
    });
  }
  return out;
}

/**
 * 把 InkOS RuntimeStateDelta 的 factOps 应用到我们的 FactLedger。
 * 注意：fact-ledger 的章节规则是「chapter 必须 ≥ ledger.chapter，且同章需 allowReapply」；
 * 这里沿用同一口径，返回新账本。
 */
export function applyDeltaFactsToLedger(
  ledger: FactLedger,
  delta: Pick<RuntimeStateDelta, "chapter" | "factOps">,
  opts?: { allowReapply?: boolean },
): FactLedger {
  return applyFactDelta(
    ledger,
    {
      chapter: delta.chapter,
      upsert: delta.factOps.upsert.map((f) => ({ subject: f.subject, predicate: f.predicate, object: f.object })),
      expire: delta.factOps.expire.map((f) => ({
        subject: f.subject,
        predicate: f.predicate,
        ...(f.object !== undefined ? { object: f.object } : {}),
      })),
    },
    opts,
  );
}

/** 组装 vendored applyRuntimeStateDelta 需要的完整快照 */
export function buildRuntimeStateSnapshot(input: {
  facts: ConsistencyFactLike[];
  commitments: PendingCommitmentLike[];
  summaries?: ChapterSummaryRow[];
  chapter: number;
  language?: "zh" | "en";
  projectionVersion?: number;
  summaryChapter?: number;
}): RuntimeStateSnapshot {
  const manifest: StateManifest = {
    schemaVersion: 2,
    language: input.language || "zh",
    lastAppliedChapter: Math.max(0, Math.trunc(input.chapter)),
    projectionVersion: Math.max(1, Math.trunc(input.projectionVersion || 1)),
  };
  const currentState: CurrentStateState = {
    chapter: Math.max(0, Math.trunc(input.chapter)),
    facts: input.facts.map((f) => factToCurrentStateFact(f, 0)),
  };
  const hooks: HooksState = {
    hooks: input.commitments.map((c) => commitmentToHookRecord(c, input.summaryChapter || input.chapter || 1)),
  };
  const chapterSummaries: ChapterSummariesState = { rows: input.summaries || [] };
  return { manifest, currentState, hooks, chapterSummaries };
}

/** 简易稳定 hash（只用于给没有 id 的承诺生成稳定 hookId） */
function hashId(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}