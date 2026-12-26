import { describe, it, expect } from "vitest";
import {
  attemptTone,
  attemptNextStep,
  attemptSourceLabel,
  isAttemptSource,
  type AttemptOutcome,
} from "./attempt";

const ALL: AttemptOutcome[] = ["undecided", "gained", "costly", "blocked", "fatal"];

describe("尝试回执 · 界面着色语气 attemptTone", () => {
  it("五个档位各有自己的语气", () => {
    expect(attemptTone("undecided")).toBe("neutral");
    expect(attemptTone("gained")).toBe("good");
    expect(attemptTone("costly")).toBe("mixed");
    expect(attemptTone("blocked")).toBe("blocked");
    expect(attemptTone("fatal")).toBe("grim");
  });
});

describe("尝试回执 · fail forward 下一步提示 attemptNextStep", () => {
  it("每个档位都给出一句非空的去处提示", () => {
    for (const a of ALL) {
      const s = attemptNextStep(a);
      expect(typeof s).toBe("string");
      expect(s.length).toBeGreaterThan(8);
    }
  });

  it("未定档明确告诉玩家事情还在走、可以换法子（不是静默无后果）", () => {
    const s = attemptNextStep("undecided");
    expect(s).toMatch(/还在走/);
    expect(s).toMatch(/换个/);
  });

  it("受阻档明确告诉玩家还能再试（fail forward：被拦下不等于结案）", () => {
    const s = attemptNextStep("blocked");
    expect(s).toMatch(/不等于结案/);
    expect(s).toMatch(/再试/);
  });

  it("不出现宣判式措辞：你失败了 / 游戏结束 / 你死了", () => {
    for (const a of ALL) {
      expect(attemptNextStep(a)).not.toMatch(/你失败了|游戏结束|你死了/);
    }
  });

  it("不同档位的下一步提示互不相同", () => {
    const uniq = new Set(ALL.map((a) => attemptNextStep(a)));
    expect(uniq.size).toBe(ALL.length);
  });
});

describe("判定来源可读化（XAI）attemptSourceLabel / isAttemptSource", () => {
  it("四个来源各有人话说明且互不相同", () => {
    const srcs = ["result_line", "god_mode", "item_evidence", "default"] as const;
    const labels = srcs.map((s) => attemptSourceLabel(s));
    for (const l of labels) {
      expect(l.length).toBeGreaterThan(6);
    }
    expect(new Set(labels).size).toBe(4);
    expect(attemptSourceLabel("result_line")).toContain("RESULT");
    expect(attemptSourceLabel("god_mode")).toContain("上帝视角");
    expect(attemptSourceLabel("item_evidence")).toContain("物品");
    expect(attemptSourceLabel("default")).toContain("默认未定");
  });

  it("isAttemptSource 只认四个来源，挡住页面传来的脏值", () => {
    expect(isAttemptSource("result_line")).toBe(true);
    expect(isAttemptSource("god_mode")).toBe(true);
    expect(isAttemptSource("item_evidence")).toBe(true);
    expect(isAttemptSource("default")).toBe(true);
    expect(isAttemptSource("hacked")).toBe(false);
    expect(isAttemptSource(undefined)).toBe(false);
    expect(isAttemptSource(null)).toBe(false);
  });
});
