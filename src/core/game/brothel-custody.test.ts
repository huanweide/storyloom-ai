import { describe, expect, it } from "vitest";
import { createCustody } from "./custody";
import { custodyPatchOf, escapeRiskOf, guardStrength, judgeEscape, judgeIntake } from "./brothel-custody";

describe("brothel-custody · 听雨楼并账接口", () => {
  it("judgeIntake：打晕/迷晕/骗入 → held，心服口服 → 不设囚、逃跑率 0", () => {
    const k = judgeIntake({ method: "knockout", round: 3, subject: { axes: { fear: 80 } } });
    expect(k.custody.held).toBe(true);
    expect(k.custody.method).toBe("knockout");
    expect(k.custody.place).toBe("brothel");
    expect(k.custody.escapeRisk).toBeGreaterThan(0);
    expect(judgeIntake({ method: "tricked" }).custody.held).toBe(true);
    expect(judgeIntake({ method: "drugged" }).custody.method).toBe("drugged");

    const w = judgeIntake({ method: "willing", round: 3 });
    expect(w.custody.held).toBe(false);
    expect(w.custody.escapeRisk).toBe(0);
  });

  it("看守：人数→强度，guardStrength 合并进补丁", () => {
    expect(guardStrength(0)).toBe(0);
    expect(guardStrength(2)).toBe(36);
    const p = judgeIntake({ method: "bought", guards: 3 });
    expect(p.custody.guarded).toBe(true);
    expect(p.custody.guardStrength).toBe(54);
    expect(p.custody.method).toBe("bought");
  });

  it("逃跑率由她本人状态与重要背景决定（可解释）", () => {
    const s = createCustody({ entry: "knockout", place: "brothel", round: 1 });
    const low = escapeRiskOf(s, { axes: { fear: 90, trust: 80, desire: 70 }, background: "孤女" });
    const high = escapeRiskOf(s, { faction: "青云宗", realm: "筑基", role: "掌门亲传", hp: 95 });
    expect(high.chance).toBeGreaterThan(low.chance);
    expect(high.reasons.map((r) => r.label)).toEqual(expect.arrayContaining(["有靠山", "有修为", "出身不凡"]));
  });

  it("judgeEscape：成功/失败都出补丁；成功 held=false", () => {
    const s = createCustody({ entry: "knockout", place: "brothel", round: 2 });
    const win = judgeEscape(s, {}, 0, 5);
    expect(win.success).toBe(true);
    expect(win.patch.custody.held).toBe(false);
    expect(win.next.escaped).toBe(true);
    const lose = judgeEscape(s, {}, 99, 5);
    expect(lose.success).toBe(false);
    expect(lose.next.escapeAttempts).toBe(1);
    expect(lose.patch.custody.held).toBe(true);
  });

  it("custodyPatchOf：直接拿状态出补丁", () => {
    const s = createCustody({ entry: "willing", place: "brothel" });
    expect(custodyPatchOf(s).custody.held).toBe(false);
  });
});
