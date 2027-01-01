/**
 * 体力/精神真消耗自测（2026-12-16）
 *
 * 底线：所有代价只调难度、不禁止行动。
 * 体力见底是「更难」，不是「不许做」——这里只算数值与判定加成，
 * 不产出任何「不能行动」的开关。
 */
import { describe, it, expect } from "vitest";
import { applyVigorCost, vigorAdjustment } from "./vigor-cost";

describe("applyVigorCost —— 行动后的体力/精神", () => {
  it("没填数值按 60 起算，不凭空制造惩罚", () => {
    expect(applyVigorCost(undefined, "combat")).toEqual({
      hp: 46, spirit: 52, hpDelta: -14, spiritDelta: -8,
    });
    expect(applyVigorCost({}, "explore")).toEqual({
      hp: 52, spirit: 50, hpDelta: -8, spiritDelta: -10,
    });
  });

  it("战斗、探索消耗大，交谈、观察、用物轻微", () => {
    const full = { hp: 80, spirit: 80 };
    expect(applyVigorCost(full, "combat").hpDelta).toBe(-14);
    expect(applyVigorCost(full, "explore").spiritDelta).toBe(-10);
    expect(applyVigorCost(full, "dialogue").hpDelta).toBe(-1);
    expect(applyVigorCost(full, "observe").spiritDelta).toBe(-2);
    expect(applyVigorCost(full, "use_item").hpDelta).toBe(0);
    expect(applyVigorCost(full, "custom").spiritDelta).toBe(-2);
  });

  it("休息回复，但不高于 100", () => {
    expect(applyVigorCost({ hp: 60, spirit: 60 }, "rest")).toEqual({
      hp: 78, spirit: 74, hpDelta: 18, spiritDelta: 14,
    });
    const capped = applyVigorCost({ hp: 95, spirit: 98 }, "rest");
    expect(capped.hp).toBe(100);
    expect(capped.spirit).toBe(100);
    expect(capped.hpDelta).toBe(5);
    expect(capped.spiritDelta).toBe(2);
  });

  it("见底不低于 0，delta 反映真实变化（不是名义消耗）", () => {
    const r = applyVigorCost({ hp: 5, spirit: 3 }, "combat");
    expect(r).toEqual({ hp: 0, spirit: 0, hpDelta: -5, spiritDelta: -3 });
  });

  it("容错：越界值先夹回 0-100，非数字按 60，未知行动按 custom", () => {
    expect(applyVigorCost({ hp: -20, spirit: 999 }, "custom").hp).toBe(0);
    expect(applyVigorCost({ hp: -20, spirit: 999 }, "custom").spirit).toBe(98);
    expect(applyVigorCost({ hp: NaN, spirit: undefined }, "combat")).toEqual({
      hp: 46, spirit: 52, hpDelta: -14, spiritDelta: -8,
    });
    expect(applyVigorCost({ hp: 60, spirit: 60 }, "fly" as any)).toEqual({
      hp: 58, spirit: 58, hpDelta: -2, spiritDelta: -2,
    });
  });
});

describe("vigorAdjustment —— 只调难度，不禁止行动", () => {
  it("健康或未填 → 无加成（不凭空制造惩罚）", () => {
    expect(vigorAdjustment(undefined)).toEqual([]);
    expect(vigorAdjustment({})).toEqual([]);
    expect(vigorAdjustment({ hp: 60, spirit: 80 })).toEqual([]);
    expect(vigorAdjustment({ hp: NaN })).toEqual([]);
  });

  it("体力见底 -8，精神见底 -6", () => {
    const hp = vigorAdjustment({ hp: 20, spirit: 80 });
    expect(hp).toHaveLength(1);
    expect(hp[0].value).toBe(-8);
    expect(hp[0].reason).toContain("体力");

    const sp = vigorAdjustment({ hp: 80, spirit: 20 });
    expect(sp).toHaveLength(1);
    expect(sp[0].value).toBe(-6);
    expect(sp[0].reason).toContain("精神");
  });

  it("带伤（≤40）各 -3，不重复叠加更重的档", () => {
    const hp = vigorAdjustment({ hp: 40 });
    expect(hp).toHaveLength(1);
    expect(hp[0].value).toBe(-3);
    const deep = vigorAdjustment({ hp: 10 });
    expect(deep).toHaveLength(1);
    expect(deep[0].value).toBe(-8);
  });

  it("双双见底叠加两条，仍是加成而非禁行", () => {
    const both = vigorAdjustment({ hp: 10, spirit: 15 });
    expect(both.map((x) => x.value)).toEqual([-8, -6]);
    const text = both.map((x) => x.reason).join("|");
    expect(text).not.toMatch(/不能|禁止|不许|拒绝/);
  });

  it("41 以上不罚，边界 40 与 20 精准落档", () => {
    expect(vigorAdjustment({ hp: 41, spirit: 41 })).toEqual([]);
    expect(vigorAdjustment({ hp: 21, spirit: 21 }).map((x) => x.value)).toEqual([-3, -3]);
  });
});
