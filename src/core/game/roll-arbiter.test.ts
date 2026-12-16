/**
 * 检定官纯函数单测（2026-11-08 P0-4 进阶，2026-12-16 快判改造后更新）
 * arbitrateRoll 本体走 LLM 不在此测；快判的 State 压扁与本地兜底见 fast-arbiter.test.ts。
 * 本文件测动态调整/掷骰判定/状态机。
 */
import { describe, it, expect } from "vitest";
import { computeAdjustments, nextRollStats, judgeRoll, pickD100, rateLabel, rateToThreshold } from "./roll-arbiter";

describe("computeAdjustments —— 防退化三件套", () => {
  const key = "custom|偷袭老头|";

  it("无历史 → 无调整", () => {
    const adj = computeAdjustments({ winStreak: 0, loseStreak: 0, lastKey: "", repeatCount: 0 }, key);
    expect(adj).toHaveLength(0);
  });

  it("连胜骄敌：连胜 2 轮 -10、3 轮 -30 封顶", () => {
    expect(computeAdjustments({ winStreak: 2, loseStreak: 0, lastKey: "x", repeatCount: 0 }, key)).toEqual([
      { reason: "连胜2轮，对手与局势已警惕", value: -20 },
    ]);
    expect(computeAdjustments({ winStreak: 5, loseStreak: 0, lastKey: "x", repeatCount: 0 }, key)[0].value).toBe(-30);
  });

  it("命运保底：连败 ≥2 → +15（防全败劝退）", () => {
    expect(computeAdjustments({ winStreak: 0, loseStreak: 2, lastKey: "x", repeatCount: 0 }, key)).toEqual([
      { reason: "连败2轮，命运保底", value: 15 },
    ]);
  });

  it("重复惩罚：同一行动每次 -15，第 3 次 -25（卡 bug 无效）", () => {
    const rep1 = computeAdjustments({ winStreak: 0, loseStreak: 0, lastKey: key, repeatCount: 0 }, key);
    expect(rep1[0].value).toBe(-15);
    const rep3 = computeAdjustments({ winStreak: 0, loseStreak: 0, lastKey: key, repeatCount: 2 }, key);
    expect(rep3[0].value).toBe(-25);
    expect(rep3[0].reason).toContain("3次");
  });

  it("重复优先于连胜（先堵 bug 再谈运气）", () => {
    const adj = computeAdjustments({ winStreak: 4, loseStreak: 0, lastKey: key, repeatCount: 0 }, key);
    expect(adj).toHaveLength(1);
    expect(adj[0].reason).toContain("重复");
  });
});

describe("nextRollStats —— 动态状态机", () => {
  it("成功：连胜累积、连败清零、重复计数累进", () => {
    const s = nextRollStats({ winStreak: 1, loseStreak: 2, lastKey: "a", repeatCount: 1 }, "a", true);
    expect(s).toEqual({ winStreak: 2, loseStreak: 0, lastKey: "a", repeatCount: 2 });
  });

  it("失败：连败累积、连胜清零、换行动重置重复", () => {
    const s = nextRollStats({ winStreak: 3, loseStreak: 0, lastKey: "a", repeatCount: 2 }, "b", false);
    expect(s).toEqual({ winStreak: 0, loseStreak: 1, lastKey: "b", repeatCount: 0 });
  });
});

describe("rateToThreshold —— 成功率 → d20 阈值", () => {
  it("成功率按比例映射到 1-19，留出 nat1/nat20 独立空间", () => {
    expect(rateToThreshold(50)).toBe(10);
    expect(rateToThreshold(60)).toBe(12);
    expect(rateToThreshold(1)).toBe(1);
    expect(rateToThreshold(99)).toBe(19);
  });

  it("越界收口 1-99", () => {
    expect(rateToThreshold(0)).toBe(1);
    expect(rateToThreshold(200)).toBe(19);
  });
});

describe("judgeRoll —— d20 + 成功率 → 五档（2026-12-16 d20 化）", () => {
  it("d20≤阈值 → 成功；压线 2 格内 → 勉强成功", () => {
    expect(judgeRoll(5, 60).key).toBe("success"); // 阈值 12
    expect(judgeRoll(11, 60).key).toBe("partial"); // 压线
    expect(judgeRoll(11, 60).success).toBe(true);
    expect(judgeRoll(13, 60).key).toBe("fail");
  });

  it("nat20 恒定大成功：哪怕成功率 1% 也留戏剧性（D&D 味）", () => {
    expect(judgeRoll(20, 60).key).toBe("critical_success");
    expect(judgeRoll(20, 1).key).toBe("critical_success");
  });

  it("nat1 恒定大失败：即使阈值算成 1 也不许判成成功", () => {
    expect(judgeRoll(1, 99).key).toBe("critical_fail");
    expect(judgeRoll(1, 1).key).toBe("critical_fail");
  });

  it("自由感：失败档只有普通失败，没有 d100 那种灾难性大失败", () => {
    expect(judgeRoll(15, 20).key).toBe("fail"); // 旧规则 d100 会是大失败
    expect(judgeRoll(15, 20).success).toBe(false);
  });
});

describe("rateLabel —— 成功率语义梯度", () => {
  it("五个梯度", () => {
    expect(rateLabel(90)).toBe("手到擒来");
    expect(rateLabel(75)).toBe("颇有把握");
    expect(rateLabel(60)).toBe("五五之数偏乐观");
    expect(rateLabel(45)).toBe("五五之数偏凶险");
    expect(rateLabel(30)).toBe("希望渺茫");
    expect(rateLabel(10)).toBe("几乎不可能");
  });
});

/**
 * 按停骰子（2026-12-11）：玩家揭开骰盅时点数已经定了，服务端必须沿用，
 * 不能自己再抽一次——否则屏幕上的 37 和判定用的 82 不是同一次投掷。
 */
describe("pickD100 —— 按停后沿用既定点数（d20 值域 1-20，字段名兼容旧存档）", () => {
  it("合法点数原样沿用", () => {
    expect(pickD100(7)).toBe(7);
    expect(pickD100(1)).toBe(1);
    expect(pickD100(20)).toBe(20);
  });

  it("越界、小数、字符串一律不认，回退到本地掷点", () => {
    for (const bad of [0, 21, 37.5, "37", null, undefined, NaN]) {
      const d = pickD100(bad);
      expect(Number.isInteger(d) && d >= 1 && d <= 20).toBe(true);
    }
  });

  it("不传点数时掷出 1-20（同一进程内多次会变，不是常量）", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 200; i += 1) seen.add(pickD100());
    expect(seen.size).toBeGreaterThan(1);
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...seen)).toBeLessThanOrEqual(20);
  });
});
