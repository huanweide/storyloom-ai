import { describe, expect, it } from "vitest";
import {
  ART_MASTERY_LADDER,
  VOID_CHANCE_MAX,
  VOID_CHANCE_MIN,
  addCombatInsight,
  advanceArtMastery,
  attemptManualComprehension,
  attemptVoidEnlightenment,
  canUseMonthlyCultivation,
  extractManualItems,
  gameMonthOfClock,
  normalizeCultivationState,
  voidChanceOf,
} from "./seclusion-cultivation";

describe("洞府每月硬锁 · 秘籍参悟 · 虚空悟道 · 本事升阶（包 3）", () => {
  it("按 30 日游戏月校验每月最多 1 次硬锁，全项共用", () => {
    const base = normalizeCultivationState(undefined);
    const c1 = { day: 1, period: 0, clockVersion: 2 as const };
    const c2 = { day: 29, period: 5, clockVersion: 2 as const };
    const cNext = { day: 31, period: 0, clockVersion: 2 as const };

    expect(gameMonthOfClock(c1)).toBe(0);
    expect(gameMonthOfClock(c2)).toBe(0);
    expect(gameMonthOfClock(cNext)).toBe(1);
    expect(canUseMonthlyCultivation(base, c1).ok).toBe(true);

    // 本月参悟失败也占用当月 1 次机会
    const fail = attemptManualComprehension(base, {
      manualName: "青莲剑谱",
      clock: c1,
      rng: () => 0.99,
      cooldownRng: () => 0.5,
    });
    expect(fail.ok).toBe(true);
    expect(fail.succeeded).toBe(false);
    expect(fail.cooldownMonths).toBeGreaterThanOrEqual(1);
    expect(fail.cooldownMonths).toBeLessThanOrEqual(3);

    // 同月再次尝试虚空领悟或任何修炼动作都被硬锁拦住
    expect(canUseMonthlyCultivation(fail.state, c2).ok).toBe(false);
    const blockedVoid = attemptVoidEnlightenment(fail.state, { clock: c2, rng: () => 0.0 });
    expect(blockedVoid.ok).toBe(false);
    expect(blockedVoid.reason).toContain("本月");

    // 跨月后解锁，但仍在冷却期内的同一本秘籍不能强参
    expect(canUseMonthlyCultivation(fail.state, cNext).ok).toBe(true);
    const blockedCd = attemptManualComprehension(fail.state, {
      manualName: "青莲剑谱",
      clock: cNext,
      rng: () => 0.0,
    });
    expect(blockedCd.ok).toBe(false);
    expect(blockedCd.reason).toContain("冷却");
  });

  it("游历/实战攒感悟提升下次参悟成功率，悟成后写入初学本事", () => {
    const s0 = addCombatInsight(normalizeCultivationState(undefined), 30, "实战破敌");
    expect(s0.insights).toBeGreaterThanOrEqual(30);
    const okRes = attemptManualComprehension(s0, {
      manualName: "流云身法",
      clock: { day: 31, period: 1, clockVersion: 2 },
      rng: () => 0.1,
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.succeeded).toBe(true);
    expect(okRes.art?.name).toBe("流云身法");
    expect(okRes.art?.mastery).toBe("初学");
    expect(okRes.state.arts.some((a) => a.name === "流云身法" && a.mastery === "初学")).toBe(true);
  });

  it("虚空悟道概率严格钳制在 1%–5%，绝不超过 5%", () => {
    expect(voidChanceOf(0)).toBeGreaterThanOrEqual(VOID_CHANCE_MIN);
    expect(voidChanceOf(0)).toBeLessThanOrEqual(VOID_CHANCE_MAX);
    expect(voidChanceOf(9999)).toBeLessThanOrEqual(VOID_CHANCE_MAX);

    const miss = attemptVoidEnlightenment(normalizeCultivationState(undefined), {
      clock: { day: 1, period: 0, clockVersion: 2 },
      rng: () => 0.08, // 高于 5% 必失败
    });
    expect(miss.ok).toBe(true);
    expect(miss.succeeded).toBe(false);

    const hit = attemptVoidEnlightenment(normalizeCultivationState(undefined), {
      clock: { day: 1, period: 0, clockVersion: 2 },
      rng: () => 0.005, // 低于 1% 必悟成
    });
    expect(hit.ok).toBe(true);
    expect(hit.succeeded).toBe(true);
    expect(hit.art?.mastery).toBe("初学");
  });

  it("靠真实战斗/切磋逐阶精进：初学 → 小成 → 大成 → 化境（禁跳阶）", () => {
    expect(ART_MASTERY_LADDER).toEqual(["初学", "小成", "大成", "化境"]);
    const learned = attemptManualComprehension(normalizeCultivationState(undefined), {
      manualName: "寒霜诀",
      clock: { day: 1, period: 0, clockVersion: 2 },
      rng: () => 0.01,
    });
    let st = learned.state;

    // 缺乏实战切磋次数时不可空升
    const noCombat = advanceArtMastery(st, {
      artName: "寒霜诀",
      clock: { day: 31, period: 1, clockVersion: 2 },
    });
    expect(noCombat.ok).toBe(false);

    // 累计真实战斗后，按月逐阶升：初学 -> 小成 -> 大成 -> 化境
    st = addCombatInsight(st, 10, "擂台切磋", 2);
    const r1 = advanceArtMastery(st, {
      artName: "寒霜诀",
      clock: { day: 31, period: 1, clockVersion: 2 },
    });
    expect(r1.ok).toBe(true);
    expect(r1.newMastery).toBe("小成");

    st = addCombatInsight(r1.state, 15, "荒野迎战", 3);
    const r2 = advanceArtMastery(st, {
      artName: "寒霜诀",
      clock: { day: 61, period: 1, clockVersion: 2 },
    });
    expect(r2.ok).toBe(true);
    expect(r2.newMastery).toBe("大成");

    st = addCombatInsight(r2.state, 20, "秘境死战", 4);
    const r3 = advanceArtMastery(st, {
      artName: "寒霜诀",
      clock: { day: 91, period: 1, clockVersion: 2 },
    });
    expect(r3.ok).toBe(true);
    expect(r3.newMastery).toBe("化境");

    const top = advanceArtMastery(r3.state, {
      artName: "寒霜诀",
      clock: { day: 121, period: 1, clockVersion: 2 },
    });
    expect(top.ok).toBe(false);
  });

  it("自动识别背包里的秘籍/功法/残页物品", () => {
    const manuals = extractManualItems(
      [
        { name: "青莲剑谱", quantity: 1, owner: "阿青", description: "残缺剑法" },
        { name: "粗布衣", quantity: 1, owner: "阿青" },
        { name: "太阴心法残页", quantity: 1, owner: "阿青" },
        { name: "他人秘籍", quantity: 1, owner: "陆三" },
      ],
      "阿青",
    );
    expect(manuals.map((m) => m.name)).toEqual(["青莲剑谱", "太阴心法残页"]);
  });
});
