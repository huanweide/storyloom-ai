import { describe, it, expect } from "vitest";
import { classifyCamp, deriveParty, PARTY_THRESHOLD } from "./party";

/**
 * 「队伍 / 阵营」单一口径守卫（2027-01-02）。
 *
 * 钉死的不变量：
 *  1. 阵营只从已下发的好感账 relations.level 派生，不新造组队存档字段、不烧 LLM；
 *  2. 阈值沿用案头「人事」的 |level| >= 10，口径统一，不另立标准；
 *  3. level 降序、同分保在场顺序；无关记录 / 脏数据不进队伍；
 *  4. 空在场即空队伍——「此刻身边没人」是诚实答案，不拿全部角色卡顶替。
 */

describe("classifyCamp · 阵营阈值", () => {
  it(`±${PARTY_THRESHOLD} 为边界：达到即归入同行 / 对立，未达为未定`, () => {
    expect(classifyCamp(PARTY_THRESHOLD)).toBe("ally");
    expect(classifyCamp(PARTY_THRESHOLD - 1)).toBe("neutral");
    expect(classifyCamp(0)).toBe("neutral");
    expect(classifyCamp(-(PARTY_THRESHOLD - 1))).toBe("neutral");
    expect(classifyCamp(-PARTY_THRESHOLD)).toBe("hostile");
  });
});

describe("deriveParty · 队伍派生", () => {
  it("空在场 → 空队伍，三段皆空", () => {
    const v = deriveParty({ hereNames: [], relations: {} });
    expect(v.members).toEqual([]);
    expect(v.allies).toEqual([]);
    expect(v.neutrals).toEqual([]);
    expect(v.hostiles).toEqual([]);
    expect(v.total).toBe(0);
  });

  it("没有好感记录的人按 level 0 归入「立场未明」，保在场顺序", () => {
    const v = deriveParty({ hereNames: ["老黄", "阿苏", "陆公子"], relations: {} });
    expect(v.total).toBe(3);
    expect(v.members.map((m) => m.name)).toEqual(["老黄", "阿苏", "陆公子"]);
    expect(v.members.every((m) => m.level === 0 && m.camp === "neutral" && m.reason === "")).toBe(true);
  });

  it("按亲疏分三阵营，且 level 降序、同分保在场序", () => {
    const v = deriveParty({
      hereNames: ["甲", "乙", "丙", "丁", "戊", "己"],
      relations: {
        甲: { level: 12, reason: "一同闯过镖局" },
        乙: { level: -25, reason: "夺印之仇" },
        丙: { level: 4, reason: "有过一面" },
        丁: { level: 30, reason: "结义兄弟" },
        戊: { level: -10, reason: "话不投机" },
        己: { level: 12, reason: "同门" },
      },
    });
    expect(v.allies.map((m) => m.name)).toEqual(["丁", "甲", "己"]);
    expect(v.neutrals.map((m) => m.name)).toEqual(["丙"]);
    expect(v.hostiles.map((m) => m.name)).toEqual(["戊", "乙"]);
    expect(v.members.map((m) => m.name)).toEqual(["丁", "甲", "己", "丙", "戊", "乙"]);
    expect(v.members.find((m) => m.name === "乙")?.reason).toBe("夺印之仇");
    expect(v.total).toBe(6);
  });

  it("不在在场名单里的关系记录不进队伍", () => {
    const v = deriveParty({
      hereNames: ["老黄"],
      relations: { 老黄: { level: 20, reason: "同行" }, 远在京城的人: { level: 99, reason: "没在场" } },
    });
    expect(v.total).toBe(1);
    expect(v.members[0].name).toBe("老黄");
  });

  it("脏数据（null / 非数字 level / 空名）不崩，按 0 处理", () => {
    const v = deriveParty({
      hereNames: ["甲", "乙", "", "  "],
      relations: {
        甲: null as any,
        乙: { level: Number.NaN, reason: "坏数" },
      },
    });
    expect(v.total).toBe(2);
    expect(v.members.every((m) => m.level === 0 && m.camp === "neutral")).toBe(true);
  });
});
