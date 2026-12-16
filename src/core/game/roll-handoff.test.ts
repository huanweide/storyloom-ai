import { describe, it, expect } from "vitest";
import { judgeRoll } from "./d20";
import { NEUTRAL_RATE } from "./roll-modes";
import {
  buildHandoff,
  draftVerdictForMode,
  makePrefetchBody,
  shouldAutoContinue,
  type VerdictDraft,
} from "./roll-handoff";

const assisted: VerdictDraft = {
  successRate: 73,
  reasons: ["角色卡：剑术大成", "对手带伤"],
  eventGist: "找赵三问话",
  stages: ["问话", "对方表态"],
  stakes: "成了拿到线索",
  note: "上下文+角色卡快判",
  judgeMs: 240,
  judgeSource: "model",
  rerollsLeft: 2,
  rerollMax: 3,
};

describe("buildHandoff · 骰面 → 结果 → 附加层 → 预掷载荷", () => {
  it("加成模式：成功率与档位以服务端裁定为唯一口径", () => {
    const { result, preRolled } = buildHandoff({ mode: "assisted", d20: 9, verdict: assisted });
    const expected = judgeRoll(9, 73);
    expect(result.successRate).toBe(73);
    expect(result.key).toBe(expected.key);
    expect(result.label).toBe(expected.label);
    expect(result.success).toBe(expected.success);
    expect(preRolled.successRate).toBe(73);
    expect(preRolled.d100).toBe(9);
  });

  it("真随机：无视裁定加成，成功率恒 50，且附加层标注真随机", () => {
    const { result, preRolled } = buildHandoff({
      mode: "pure", d20: 9, verdict: { ...assisted, successRate: 95 },
    });
    expect(result.successRate).toBe(NEUTRAL_RATE);
    expect(result.bonus).toBe(0);
    expect(result.label).toBe(judgeRoll(9, NEUTRAL_RATE).label);
    expect(result.additionalHint).toContain("真随机");
    expect(preRolled.successRate).toBe(NEUTRAL_RATE);
  });

  it("附加提示词是独立一层：不改写判定依据，不覆盖原提示词", () => {
    const { result, preRolled } = buildHandoff({ mode: "assisted", d20: 4, verdict: assisted, weight: 85 });
    expect(result.additionalHint).toContain("附加层");
    expect(result.additionalHint).toContain("权重85%");
    expect(result.additionalHint).toContain("角色卡：剑术大成");
    expect(preRolled.reasons).toEqual(assisted.reasons);
    expect(preRolled.additionalHint).toBe(result.additionalHint);
    expect(preRolled.additionalHint).not.toContain("原提示词已替换");
  });

  it("整件事的信息无损透传给正文引擎（gist/阶段/成败含义/快判来源）", () => {
    const { preRolled } = buildHandoff({ mode: "assisted", d20: 12, verdict: assisted });
    expect(preRolled.eventGist).toBe("找赵三问话");
    expect(preRolled.stages).toEqual(["问话", "对方表态"]);
    expect(preRolled.stakes).toBe("成了拿到线索");
    expect(preRolled.judgeMs).toBe(240);
    expect(preRolled.judgeSource).toBe("model");
    expect(preRolled.rerollsLeft).toBe(2);
    expect(preRolled.rerollMax).toBe(3);
  });

  it("同一个 d20 与成功率，无论档位都只出一个结论", () => {
    for (const d20 of [1, 4, 9, 12, 17, 20]) {
      const { result } = buildHandoff({ mode: "assisted", d20, verdict: assisted });
      expect(result.label).toBe(judgeRoll(d20, 73).label);
    }
  });
});

describe("预取裁定契约 · 骰子还在滚时先要草稿", () => {
  it("真随机草稿零模型：成功率 50、无依据、本地来源", () => {
    const draft = draftVerdictForMode("pure", "去问赵三")!;
    expect(draft.successRate).toBe(50);
    expect(draft.reasons).toEqual([]);
    expect(draft.judgeSource).toBe("local");
    expect(draft.eventGist).toBe("去问赵三");
  });

  it("加成模式没有本地草稿，必须走服务端裁定官", () => {
    expect(draftVerdictForMode("assisted", "去问赵三")).toBeNull();
  });

  it("预取请求带 deferDice 与 mode，绝不带点数", () => {
    const body = makePrefetchBody("assisted", {
      sagaId: "s1", sessionId: "sess", actionType: "custom", actionText: "拔剑", target: "赵三",
    });
    expect(body.deferDice).toBe(true);
    expect(body.mode).toBe("assisted");
    expect(body).not.toHaveProperty("forcedD100");
    expect(body.target).toBe("赵三");
  });
});

describe("shouldAutoContinue · 落定即流式", () => {
  it("骰子停稳且结果存在 → 自动进下一楼，不再等玩家点继续", () => {
    expect(shouldAutoContinue({ rolling: false, result: { label: "成功" } })).toBe(true);
  });

  it("还在滚 / 没有结果 / 没有骰卡 → 不进下一楼", () => {
    expect(shouldAutoContinue({ rolling: true, result: { label: "成功" } })).toBe(false);
    expect(shouldAutoContinue({ rolling: false, result: null })).toBe(false);
    expect(shouldAutoContinue(null)).toBe(false);
  });
});
