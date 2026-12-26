import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { verbRelationShift, type VerbRelationOutcome } from "./verb-relation";
import { applyRelationDelta, defaultRelationState, seedRelationState, relationGate } from "./relation-state";
import type { VerbId } from "./verb-core";

const out = (status: VerbRelationOutcome["status"], trustDelta = 0, fearDelta = 0): VerbRelationOutcome => ({ status, trustDelta, fearDelta });

describe("v3.78.0 · 世界动词后果写进妆阁同一关系轴", () => {
  it("交谈成功：信任跟旧账走 +1，再添一点好感；没信任变化就不写", () => {
    expect(verbRelationShift("talk", out("continued", 1))).toEqual({ delta: { affection: 1, trust: 1 }, note: expect.any(String) });
    expect(verbRelationShift("talk", out("refused", 0)).delta).toEqual({});
  });

  it("打听：只记她肯应的那点信任；空结果不写", () => {
    expect(verbRelationShift("ask", out("continued", 1)).delta).toEqual({ trust: 1 });
    expect(verbRelationShift("ask", out("continued", 0)).delta).toEqual({});
  });

  it("邀请：成了才有好感+信任；被婉拒什么都没变", () => {
    expect(verbRelationShift("invite", out("done", 1)).delta).toEqual({ affection: 1, trust: 1 });
    expect(verbRelationShift("invite", out("refused", 0)).delta).toEqual({});
  });

  it("触碰：被容许才涨好感/信任/情动；当众被让开或独处被挡开只掉信任", () => {
    expect(verbRelationShift("touch", out("done", 3)).delta).toEqual({ affection: 1, trust: 3, desire: 1 });
    expect(verbRelationShift("touch", out("refused", -2)).delta).toEqual({ trust: -2 });
    expect(verbRelationShift("touch", out("refused", -1)).delta).toEqual({ trust: -1 });
  });

  it("偷窃：被当场识破信任 -20；得手而她没察觉则关系一点不动", () => {
    expect(verbRelationShift("steal", out("caught", -20, 0)).delta).toEqual({ trust: -20 });
    expect(verbRelationShift("steal", out("done", 0, 0)).delta).toEqual({});
  });

  it("威胁：压住了怕 +10、信任 -4、亲近 -2；没压住信任 -8、怕 -2、亲近 -2", () => {
    expect(verbRelationShift("threaten", out("done", -4, 10)).delta).toEqual({ affection: -2, trust: -4, fear: 10 });
    expect(verbRelationShift("threaten", out("refused", -8, -2)).delta).toEqual({ affection: -2, trust: -8, fear: -2 });
  });

  it("羁留成功：信任跟旧账 -2，多一分戒备；被拒或门槛没开不记", () => {
    expect(verbRelationShift("detain", out("opened", -2)).delta).toEqual({ trust: -2, fear: 3 });
    expect(verbRelationShift("detain", out("refused", 0)).delta).toEqual({});
  });

  it("越界被容许：情动 +2、好感 +1；被拒不动", () => {
    expect(verbRelationShift("crossline", out("opened", 0)).delta).toEqual({ affection: 1, desire: 2 });
    expect(verbRelationShift("crossline", out("refused", 0)).delta).toEqual({});
  });

  it("观察/拿取/离开和赠予都不在这里动关系轴（赠予有自己的妆阁礼物账）", () => {
    for (const v of ["look", "take", "leave", "gift"] as VerbId[]) {
      expect(verbRelationShift(v, out("done", 5, 5)).delta).toEqual({});
    }
  });

  it("落进关系轴：默认态交谈后好感/信任各 +1，历史添一条 kind=verb 的回声", () => {
    const base = defaultRelationState();
    const shift = verbRelationShift("talk", out("continued", 1));
    const applied = applyRelationDelta(base, shift.delta, shift.note, { kind: "verb", at: "2026-12-23T12:50:00.000Z" });
    expect(applied.next.axes.affection).toBe(base.axes.affection + 1);
    expect(applied.next.axes.trust).toBe(base.axes.trust + 1);
    expect(applied.changed).toEqual({ affection: 1, trust: 1 });
    expect(applied.next.history.at(-1)).toMatchObject({ kind: "verb", deltas: { affection: 1, trust: 1 }, at: "2026-12-23T12:50:00.000Z" });
  });

  it("门槛字段不被动词改写：已说服/已囚禁/压力原样保留，新 seed 默认也未说服", () => {
    const locked = { ...defaultRelationState(), persuaded: true, imprisoned: true, pressure: 35 };
    const applied = applyRelationDelta(locked, verbRelationShift("crossline", out("opened", 0)).delta, "她没躲开", { kind: "verb" });
    expect(applied.next.persuaded).toBe(true);
    expect(applied.next.imprisoned).toBe(true);
    expect(applied.next.pressure).toBe(35);
    expect(applied.next.axes.desire).toBe(locked.axes.desire + 2);
    const seeded = seedRelationState({ affinity: 5, score: 12, stage: "familiar", bondKind: "friend" });
    expect(seeded.persuaded).toBe(false);
    expect(seeded.imprisoned).toBe(false);
    expect(seeded.pressure).toBe(0);
    const cold = applyRelationDelta({ ...defaultRelationState(), axes: { affection: 2, trust: 1, desire: 0, fear: 50 } }, verbRelationShift("steal", out("caught", -20)).delta, "偷窃被识破", { kind: "verb" });
    expect(cold.next.axes.trust).toBe(0);
    expect(cold.changed.trust).toBe(-1);
    expect(relationGate(cold.next).allowed).toBe(false);
  });

  it("源码接线：路由用 verbRelationShift 并把结果写进 sheets[target].relationState，赠予缺轴时先 seed", () => {
    const src = readFileSync(join(process.cwd(), "src/app/api/game/world/verbs/route.ts"), "utf8");
    expect(src).toContain('from "@/core/game/verb-relation"');
    expect(src).toContain("const shift = verbRelationShift(r.outcome.verb, r.outcome)");
    expect(src).toContain('applyRelationDelta(cur, shift.delta, shift.note, { kind: "verb" })');
    expect(src).toContain("relationState: applied.next, updatedAt: new Date().toISOString()");
    expect(src).toContain("seedRelationState({ ...data.ties, existing: raw.relationState, tendency: raw.tendency })");
    expect(src).toContain('...(relationEcho ? { relation: relationEcho } : {})');
  });

  it("源码接线：动词结果卡显示妆阁记下的一行（不展示数字，只显示方向与原因）", () => {
    const panel = readFileSync(join(process.cwd(), "src/components/game/saga/MarketVerbPanel.tsx"), "utf8");
    expect(panel).toContain("relation?: { changed?: Record<string, number>; note?: string } | null;");
    expect(panel).toContain('const AXIS_LABEL: Record<string, string> = { affection: "好感", trust: "信任", desire: "情动", fear: "畏惧" };');
    expect(panel).toContain("妆阁记下：{relationWords(packet.relation.changed)}——{packet.relation.note}");
  });
});
