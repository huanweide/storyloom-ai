import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { buildPlayerActionRecord, summarizePlayerBehavior } from "./player-telemetry";

describe("玩家行为遥测 · buildPlayerActionRecord 归一化", () => {
  it("选编号选项：selectedOption 记下编号，isCustom 为假", () => {
    const r = buildPlayerActionRecord({ sessionId: "s1", round: 3, actionType: "choice", selectedOption: 2, inputLength: 22, optionsCount: 4, outcome: "undecided", relationChanges: 0 });
    expect(r.selectedOption).toBe(2);
    expect(r.isCustom).toBe(false);
    expect(r.isPass).toBe(false);
    expect(r.inputLength).toBe(22);
    expect(r.optionsCount).toBe(4);
  });

  it("自填行动：selectedOption 为空、isCustom 为真；非法值被净化", () => {
    const r = buildPlayerActionRecord({ sessionId: "s1", round: -5, actionType: "", selectedOption: NaN as unknown as number, inputLength: -3, outcome: null, relationChanges: 2.9 });
    expect(r.selectedOption).toBeNull();
    expect(r.actionType).toBe("custom");
    expect(r.isCustom).toBe(true);
    expect(r.round).toBe(0);
    expect(r.inputLength).toBe(0);
    expect(r.relationChanges).toBe(2);
    expect(r.isPass).toBe(false);
  });

  it("空过：isPass 为真", () => {
    const r = buildPlayerActionRecord({ sessionId: "s1", round: 1, actionType: "pass" });
    expect(r.isPass).toBe(true);
  });
});

describe("玩家行为遥测 · summarizePlayerBehavior 汇总", () => {
  const logs = [
    { actionType: "choice", selectedOption: 1, isCustom: false, isPass: false, light: false, outcome: "gained", relationChanges: 1, optionsCount: 4, sagaId: "a" },
    { actionType: "choice", selectedOption: 1, isCustom: false, isPass: false, light: false, outcome: "undecided", relationChanges: 0, optionsCount: 4, sagaId: "a" },
    { actionType: "custom", selectedOption: null, isCustom: true, isPass: false, light: true, outcome: "blocked", relationChanges: 0, optionsCount: 3, sagaId: "a" },
    { actionType: "pass", selectedOption: null, isCustom: false, isPass: true, light: false, outcome: "undecided", relationChanges: 0, optionsCount: 4, sagaId: "b" },
  ];
  const sessions = [
    { id: "s1", sagaId: "a", currentRound: 5 },
    { id: "s2", sagaId: "a", currentRound: 1 },
    { id: "s3", sagaId: "b", currentRound: 2 },
  ];

  it("选项分布 / 自填占比 / 空过占比 / 判定档位分布 / 平均后果", () => {
    const s = summarizePlayerBehavior(logs, sessions);
    expect(s.totalTurns).toBe(4);
    expect(s.pickMix).toEqual({ option_1: 2, custom: 1, pass: 1 });
    expect(s.optionShare).toBe(0.5);
    expect(s.customShare).toBe(0.25);
    expect(s.passShare).toBe(0.25);
    expect(s.outcomeMix).toEqual({ gained: 1, undecided: 2, blocked: 1 });
    expect(s.avgRelationChanges).toBe(0.25);
    expect(s.avgOptionsOffered).toBe(3.75);
    expect(s.lightShare).toBe(0.25);
  });

  it("流失轮次直方图、早期流失率、重开率", () => {
    const s = summarizePlayerBehavior(logs, sessions);
    expect(s.stopRoundHistogram).toEqual({ "5": 1, "1": 1, "2": 1 });
    expect(s.earlyDropRate).toBe(0.667);
    expect(s.sagasWithPlay).toBe(2);
    expect(s.sagasRestarted).toBe(1);
    expect(s.restartRate).toBe(0.5);
  });

  it("空数据不崩，比率全为 0", () => {
    const s = summarizePlayerBehavior([], []);
    expect(s.totalTurns).toBe(0);
    expect(s.optionShare).toBe(0);
    expect(s.earlyDropRate).toBe(0);
    expect(s.restartRate).toBe(0);
    expect(s.pickMix).toEqual({});
  });
});
