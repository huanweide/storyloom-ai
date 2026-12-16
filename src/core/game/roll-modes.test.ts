import { describe, it, expect } from "vitest";
import {
  judgeInMode,
  weightPhrase,
  mockAssistBonus,
  NEUTRAL_RATE,
  BONUS_CAP,
  type JudgeMode,
} from "./roll-modes";

describe("judgeInMode · 判定双模式", () => {
  it("真随机模式：bonus 恒为 0，成功率取中性基准 50", () => {
    const r = judgeInMode({ mode: "pure", d20: 12 });
    expect(r.bonus).toBe(0);
    expect(r.finalRate).toBe(NEUTRAL_RATE);
    expect(r.reasons).toEqual([]);
    expect(r.additionalHint).toContain("真随机");
  });

  it("真随机模式：即便传了 bonus 也忽略", () => {
    const r = judgeInMode({ mode: "pure", d20: 10, bonus: 30 });
    expect(r.bonus).toBe(0);
    expect(r.finalRate).toBe(NEUTRAL_RATE);
  });

  it("加成模式：bonus 叠加到成功率，并产出依据", () => {
    const r = judgeInMode({ mode: "assisted", d20: 10, bonus: 20, reasons: ["武艺加成"] });
    expect(r.bonus).toBe(20);
    expect(r.finalRate).toBe(NEUTRAL_RATE + 20);
    expect(r.reasons).toEqual(["武艺加成"]);
    expect(r.additionalHint).toContain("+20");
    expect(r.additionalHint).toContain("武艺加成");
  });

  it("加成模式：bonus 被 clamp 到 ±BONUS_CAP", () => {
    expect(judgeInMode({ mode: "assisted", d20: 10, bonus: 999 }).bonus).toBe(BONUS_CAP);
    expect(judgeInMode({ mode: "assisted", d20: 10, bonus: -999 }).bonus).toBe(-BONUS_CAP);
  });

  it("nat20 / nat1 恒定大成功 / 大失败，不受模式与加成影响", () => {
    expect(judgeInMode({ mode: "pure", d20: 20 }).key).toBe("critical_success");
    expect(judgeInMode({ mode: "assisted", d20: 20, bonus: -30 }).key).toBe("critical_success");
    expect(judgeInMode({ mode: "pure", d20: 1 }).key).toBe("critical_fail");
    expect(judgeInMode({ mode: "assisted", d20: 1, bonus: 30 }).key).toBe("critical_fail");
  });

  it("主链路口径：传入服务端 finalRate 时以它为准，bonus 只作展示差值", () => {
    const r = judgeInMode({ mode: "assisted", d20: 14, bonus: 3, finalRate: 73 });
    expect(r.finalRate).toBe(73);
    expect(r.bonus).toBe(23);
    expect(r.key).toBe("partial");
    expect(r.additionalHint).toContain("成功率73%");
  });

  it("附加提示词带权重，且标注为「附加层」（不改写原提示词的契约）", () => {
    const r = judgeInMode({ mode: "pure", d20: 9, weight: 80 });
    expect(r.weight).toBe(80);
    expect(r.additionalHint).toContain("附加层");
    expect(r.additionalHint).toContain("权重80%");
    expect(r.additionalHint).toContain("明显主导");
  });
});

describe("weightPhrase", () => {
  it("按权重分档给措辞", () => {
    expect(weightPhrase(85)).toContain("明显主导");
    expect(weightPhrase(60)).toContain("明显推进");
    expect(weightPhrase(30)).toContain("适度推进");
    expect(weightPhrase(10)).toContain("轻微体现");
  });
});

describe("mockAssistBonus · 演示口径的上下文+角色卡分析", () => {
  it("武艺身份给正向加成并说明依据", () => {
    const r = mockAssistBonus("拔剑比试", "主角：剑术大成，佩剑");
    expect(r.bonus).toBeGreaterThan(0);
    expect(r.reasons.length).toBeGreaterThan(0);
  });

  it("隐秘+醉态给负向加成", () => {
    const r = mockAssistBonus("深夜潜入", "主角带伤，醉酒");
    expect(r.bonus).toBeLessThan(0);
  });

  it("无显著项按中性并给一条依据", () => {
    const r = mockAssistBonus("走路", "");
    expect(r.bonus).toBe(0);
    expect(r.reasons).toEqual(["上下文无显著加成项，按中性判定"]);
  });
});
