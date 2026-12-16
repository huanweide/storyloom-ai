/**
 * L2 骰子快判的逻辑自测（2026-12-16）
 *
 * 这里只测不依赖模型的部分：State 压扁、本地兜底、硬超时常量。
 * 模型本体由真机 /api/game/roll 验证；本文件绝不连真实数据库、绝不发 LLM 请求。
 */
import { describe, it, expect } from "vitest";
import {
  FAST_ARBITER_TIMEOUT_MS,
  buildFastArbiterPrompt,
  localFallbackVerdict,
  type RollContextInput,
} from "./roll-arbiter";

const base: RollContextInput = {
  actionText: "沈砚握着断水剑走向渡口",
  actionType: "custom",
  personaBrief: "青云门弟子",
  recentNarrative: "雨落在剑上。",
  itemsBrief: "断水剑",
  adjustments: [],
};

describe("快判 prompt —— State 压扁", () => {
  it("超长档案与正文被截断，总长封顶 900 字", () => {
    const prompt = buildFastArbiterPrompt({
      ...base,
      backgroundBrief: "身份".repeat(1000),
      chapterBrief: "章纲".repeat(1000),
      recentNarrative: "正文".repeat(1000),
      recentActions: "动作".repeat(1000),
    });
    expect(prompt.length).toBeLessThanOrEqual(900);
  });

  it("行动文本与档案开头必须留下（判据不能丢）", () => {
    const prompt = buildFastArbiterPrompt({ ...base, backgroundBrief: "九皇子，生于东海" });
    expect(prompt).toContain("九皇子");
    expect(prompt).toContain("沈砚握着断水剑走向渡口");
  });

  it("动态调整进入 prompt（连胜/重复要被裁判看见）", () => {
    const prompt = buildFastArbiterPrompt({
      ...base,
      adjustments: [{ reason: "连胜2轮，对手与局势已警惕", value: -20 }],
    });
    expect(prompt).toContain("动态：");
    expect(prompt).toContain("-20");
  });
});

describe("本地兜底 —— 判定层的地板", () => {
  it("日常寒暄不掷骰", () => {
    const v = localFallbackVerdict({ ...base, actionText: "沈砚向阿棠打招呼，问她吃了没有" });
    expect(v.shouldRoll).toBe(false);
  });

  it("战斗必掷骰", () => {
    const v = localFallbackVerdict({ ...base, actionText: "沈砚拔剑与黑衣人战斗", actionType: "battle" });
    expect(v.shouldRoll).toBe(true);
  });

  it("字段完整：模型不在线时前端仍拿得到完整裁定", () => {
    const v = localFallbackVerdict(base);
    expect(typeof v.baseRate).toBe("number");
    expect(typeof v.finalRate).toBe("number");
    expect(v.eventGist.length).toBeGreaterThan(0);
    expect(v.stages.length).toBeGreaterThanOrEqual(3);
    expect(v.reasons.length).toBeGreaterThan(0);
    expect(v.note.length).toBeGreaterThan(0);
    expect(v.judgeSource).toBe("local");
    expect(v.judgeMs).toBe(0);
  });

  it("动态调整叠加，且最终成功率收口在 1-99", () => {
    const v = localFallbackVerdict({
      ...base,
      adjustments: [{ reason: "命运保底", value: 200 }],
    });
    expect(v.finalRate).toBe(99);
    const low = localFallbackVerdict({
      ...base,
      adjustments: [{ reason: "重复惩罚", value: -200 }],
    });
    expect(low.finalRate).toBe(1);
  });
});

describe("快判硬超时", () => {
  it("900ms 不等模型——慢的那层不能当裁判", () => {
    expect(FAST_ARBITER_TIMEOUT_MS).toBe(900);
    expect(FAST_ARBITER_TIMEOUT_MS).toBeLessThan(25_000);
  });
});
