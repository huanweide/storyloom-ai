import { describe, expect, it } from "vitest";
import { computeBeadStep } from "./training-fixed-extra";
import { applyTrainingButton, normalizeTrainingState } from "./training-buttons";
import { buildSelfAwarenessContext, deriveArousalSnapshot } from "./world-status";
import { normalizeAttire } from "./attire";

describe("v3.96 · 拉珠多节多次进出与痛感随开发度降低", () => {
  it("开发度/堕落越高，单节痛感越低，快感加成越高", () => {
    const raw = computeBeadStep({ action: "push", prevDepth: 0, corruption: 0, analSkill: 0 });
    const dev = computeBeadStep({ action: "push", prevDepth: 0, corruption: 80, analSkill: 80 });
    expect(raw.ok).toBe(true);
    expect(raw.nextDepth).toBe(1);
    expect(dev.ok).toBe(true);
    expect(dev.painDelta).toBeLessThan(raw.painDelta);
    expect(dev.painReductionPct).toBeGreaterThan(raw.painReductionPct);
    expect(dev.arousalDelta).toBeGreaterThan(raw.arousalDelta);
  });

  it("推满 5 节再推拦截；拔出刺激高于推入，拔到 0 自动取出", () => {
    const full = computeBeadStep({ action: "push", prevDepth: 5, corruption: 20, analSkill: 20 });
    expect(full.ok).toBe(false);
    const pull1 = computeBeadStep({ action: "pull", prevDepth: 1, corruption: 20, analSkill: 20 });
    expect(pull1.ok).toBe(true);
    expect(pull1.nextDepth).toBe(0);
    const push1 = computeBeadStep({ action: "push", prevDepth: 0, corruption: 20, analSkill: 20 });
    expect(pull1.arousalDelta).toBeGreaterThan(push1.arousalDelta);
    const empty = computeBeadStep({ action: "pull", prevDepth: 0, corruption: 20, analSkill: 20 });
    expect(empty.ok).toBe(false);
  });

  it("按钮链路：塞入第1节 → 推进第2节 → 拔回第1节 → 拔空移除", () => {
    const base = normalizeTrainingState({ climaxGauge: 10, pain: 0 });
    const r1 = applyTrainingButton({ state: base, buttonId: "insert_beads", actor: "阮白", target: "青鸾", round: 2, currentBeadDepth: 0, corruption: 0 });
    expect(r1.ok).toBe(true);
    expect((r1 as { insertablePatch?: Array<{ depth?: number }> }).insertablePatch?.[0]?.depth).toBe(1);
    expect((r1.state.pain || 0)).toBeGreaterThan(0);
    expect(r1.corruptionDelta).toBe(1);

    const r2 = applyTrainingButton({ state: r1.state, buttonId: "bead_push", actor: "阮白", target: "青鸾", round: 2, currentBeadDepth: 1, corruption: 10 });
    expect(r2.ok).toBe(true);
    expect((r2 as { insertablePatch?: Array<{ depth?: number }> }).insertablePatch?.[0]?.depth).toBe(2);

    const r3 = applyTrainingButton({ state: r2.state, buttonId: "bead_pull", actor: "阮白", target: "青鸾", round: 2, currentBeadDepth: 1, corruption: 10 });
    expect(r3.ok).toBe(true);
    expect((r3 as { removeInsertableItem?: { name: string; where: string } }).removeInsertableItem).toEqual({ name: "拉珠", where: "rear" });
  });
});

describe("v3.96 · 性欲快照与周围人察觉", () => {
  it("高性欲男女均标记 noticeable，并写入主正文自我认知提示词", () => {
    const low = deriveArousalSnapshot({ trainingState: { climaxGauge: 12 } });
    expect(low.noticeable).toBe(false);
    expect(low.label).toBe("平复");

    const hi = deriveArousalSnapshot({ trainingState: { climaxGauge: 85 } });
    expect(hi.noticeable).toBe(true);
    expect(hi.label).toBe("难耐");

    const attire = normalizeAttire({ insertables: [{ name: "拉珠", where: "rear", at: 1, depth: 3 }] });
    const ctxM = buildSelfAwarenessContext("墨渊", attire, { corruption: 20 }, hi, "male");
    expect(ctxM).toContain("明显挺起");
    expect(ctxM).toContain("拉珠（体内 3/5 节）");
    expect(ctxM).toContain("近处的人一眼就能察觉");

    const ctxF = buildSelfAwarenessContext("阮白", attire, { corruption: 20 }, 65, "female");
    expect(ctxF).toContain("面颊泛红");
    expect(ctxF).toContain("贴近的人可能会察觉");
  });
});
