/**
 * W3 桥接测试：现有 Prisma 形状 ↔ vendored InkOS RuntimeState
 */
import { describe, it, expect } from "vitest";
import {
  factToCurrentStateFact,
  currentStateFactToFact,
  commitmentToHookRecord,
  hookRecordToCommitment,
  ledgerFromFacts,
  applyDeltaFactsToLedger,
  buildRuntimeStateSnapshot,
} from "./runtime-state-bridge";
import { applyRuntimeStateDelta } from "../vendor/inkos/state-reducer";

describe("ConsistencyFact ↔ CurrentStateFact", () => {
  it("往返保持 subject/attribute/value，且补默认有效期", () => {
    const f = { subject: "主角", attribute: "佩剑", value: "铁剑" };
    const c = factToCurrentStateFact(f, 0);
    expect(c).toEqual({ subject: "主角", predicate: "佩剑", object: "铁剑", validFromChapter: 0, validUntilChapter: null, sourceChapter: 0 });
    const back = currentStateFactToFact(c);
    expect(back).toMatchObject({ subject: "主角", attribute: "佩剑", value: "铁剑" });
  });

  it("带有效期的列被保留（迁移后的数据）", () => {
    const c = factToCurrentStateFact({ subject: "A", attribute: "p", value: "v1", validFromChapter: 3, validUntilChapter: 7, sourceChapter: 3 });
    expect(c.validFromChapter).toBe(3);
    expect(c.validUntilChapter).toBe(7);
    expect(c.sourceChapter).toBe(3);
  });
});

describe("PendingCommitment ↔ HookRecord", () => {
  it("五态映射：pending→open / detected→open / partially_fulfilled→progressing / fulfilled→resolved / voided→superseded", () => {
    expect(commitmentToHookRecord({ description: "d", status: "pending" }, 2).status).toBe("open");
    expect(commitmentToHookRecord({ description: "d", status: "detected" }, 2).status).toBe("open");
    expect(commitmentToHookRecord({ description: "d", status: "partially_fulfilled" }, 2).status).toBe("progressing");
    expect(commitmentToHookRecord({ description: "d", status: "fulfilled" }, 2).status).toBe("resolved");
    const v = commitmentToHookRecord({ description: "d", status: "voided", voidReason: "作者废弃" }, 2);
    expect(v.status).toBe("superseded");
    expect(v.notes).toContain("作者废弃");
  });

  it("有 id 用 id；无 id 用描述生成稳定 hookId", () => {
    const a = commitmentToHookRecord({ id: "c1", description: "找回玉佩", status: "pending" }, 1);
    expect(a.hookId).toBe("c1");
    const b1 = commitmentToHookRecord({ description: "找回玉佩", status: "pending" }, 1);
    const b2 = commitmentToHookRecord({ description: "找回玉佩", status: "pending" }, 5);
    expect(b1.hookId).toBe(b2.hookId);
    expect(b1.hookId.startsWith("commitment-")).toBe(true);
  });

  it("反向映射回五态；superseded → voided 带 voidReason", () => {
    const h = commitmentToHookRecord({ description: "找回玉佩", status: "voided", voidReason: "不再需要" }, 1);
    const back = hookRecordToCommitment(h);
    expect(back.status).toBe("voided");
    expect(back.voidReason).toContain("不再需要");
    expect(back.description).toBe("找回玉佩");
  });
});

describe("接入 fact ledger 与 vendored reducer", () => {
  it("ledgerFromFacts 构建账本；applyDeltaFactsToLedger 应用 upsert/expire", () => {
    const base = ledgerFromFacts([
      { subject: "主角", attribute: "佩剑", value: "铁剑", validFromChapter: 1, sourceChapter: 1 },
    ], 1);
    expect(base.facts).toHaveLength(1);
    const next = applyDeltaFactsToLedger(base, {
      chapter: 2,
      factOps: { upsert: [{ subject: "主角", predicate: "佩剑", object: "龙渊" }], expire: [] },
    });
    const old = next.facts.find((f) => f.object === "铁剑")!;
    const neu = next.facts.find((f) => f.object === "龙渊")!;
    expect(old.validUntilChapter).toBe(1);
    expect(neu.validFromChapter).toBe(2);
    const expired = applyDeltaFactsToLedger(next, {
      chapter: 3,
      factOps: { upsert: [], expire: [{ subject: "主角", predicate: "佩剑" }] },
    });
    expect(expired.facts.find((f) => f.object === "龙渊")!.validUntilChapter).toBe(2);
  });

  it("buildRuntimeStateSnapshot → vendored applyRuntimeStateDelta：resolve 伏笔 + 结算新事实", () => {
    const snapshot = buildRuntimeStateSnapshot({
      facts: [{ subject: "主角", attribute: "佩剑", value: "铁剑", validFromChapter: 1, sourceChapter: 1 }],
      commitments: [
        { id: "hk-1", description: "找回玉佩", status: "pending", source: "outline_summary" },
        { id: "hk-2", description: "揭开身世", status: "partially_fulfilled", source: "outline_summary" },
      ],
      chapter: 1,
    });
    const delta = {
      chapter: 2,
      factOps: { upsert: [{ subject: "主角", predicate: "佩剑", object: "龙渊" }], expire: [] },
      hookOps: { upsert: [], mention: ["hk-2"], resolve: ["hk-1"], defer: [] },
      newHookCandidates: [],
      chapterSummary: {
        chapter: 2,
        title: "第二章",
        characters: "主角",
        events: "找到了玉佩",
        stateChanges: "",
        hookActivity: "",
        mood: "",
        chapterType: "",
      },
    };
    const next = applyRuntimeStateDelta({ snapshot, delta: delta as any });
    expect(next.manifest.lastAppliedChapter).toBe(2);
    expect(next.hooks.hooks.find((h) => h.hookId === "hk-1")!.status).toBe("resolved");
    expect(next.hooks.hooks.find((h) => h.hookId === "hk-2")!.status).toBe("progressing");
    expect(next.currentState.facts.find((f) => f.object === "龙渊")!.validFromChapter).toBe(2);
    expect(next.currentState.facts.find((f) => f.object === "铁剑")!.validUntilChapter).toBe(1);
    expect(next.chapterSummaries.rows).toHaveLength(1);
  });

  it("章节缺口：快照在第 1 章，delta 第 3 章 → STATE_PROJECTION_GAP", () => {
    const snapshot = buildRuntimeStateSnapshot({ facts: [], commitments: [], chapter: 1 });
    expect(() =>
      applyRuntimeStateDelta({
        snapshot,
        delta: {
          chapter: 3,
          factOps: { upsert: [], expire: [] },
          hookOps: { upsert: [], mention: [], resolve: [], defer: [] },
          newHookCandidates: [],
        } as any,
      }),
    ).toThrow(/projection/i);
  });

  it("defer 不推进 lastAdvancedChapter（照搬 InkOS 语义）", () => {
    const snapshot = buildRuntimeStateSnapshot({
      facts: [],
      commitments: [{ id: "hk-9", description: "剑的下落", status: "pending", source: "outline_summary" }],
      chapter: 4,
    });
    const next = applyRuntimeStateDelta({
      snapshot,
      delta: {
        chapter: 5,
        factOps: { upsert: [], expire: [] },
        hookOps: { upsert: [], mention: [], resolve: [], defer: ["hk-9"] },
        newHookCandidates: [],
      } as any,
    });
    const h = next.hooks.hooks.find((x) => x.hookId === "hk-9")!;
    expect(h.status).toBe("deferred");
    expect(h.lastAdvancedChapter).toBe(4);
  });
});