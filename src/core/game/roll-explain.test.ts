import { describe, expect, it } from "vitest";
import { explainRoll, rollZones } from "./roll-explain";

describe("explainRoll —— 让玩家看懂这一掷（d20 化）", () => {
  it("7 ≤ 成功线 11 且余量充足 → 顺利成功", () => {
    const s = explainRoll(7, 55, "成功");
    expect(s).toContain("d20 = 7");
    expect(s).toContain("11");
    expect(s).toContain("成功");
  });

  it("压线 2 格内 → 勉强成功，要付代价", () => {
    const s = explainRoll(10, 55, "勉强成功");
    expect(s).toContain("压着成功线");
    expect(s).toContain("代价");
  });

  it("失败：掷出高于成功线，但写成局势改变而非原地不动", () => {
    const s = explainRoll(15, 55, "失败");
    expect(s).toContain("15");
    expect(s).toContain("高于成功线");
    expect(s).toContain("走向");
  });

  it("大成功：nat20 与成功率无关", () => {
    const s = explainRoll(20, 5, "大成功");
    expect(s).toContain("20");
    expect(s).toContain("大成功");
  });

  it("大失败：nat1，明说仍会推进", () => {
    const s = explainRoll(1, 55, "大失败");
    expect(s).toContain("1");
    expect(s).toContain("往前走");
  });

  it("判定尺：金区固定 nat20，成功区到成功率阈值", () => {
    expect(rollZones(55)).toEqual({ luckyEnd: 20, passEnd: 11 });
    expect(rollZones(120)).toEqual({ luckyEnd: 20, passEnd: 19 });
    expect(rollZones(0)).toEqual({ luckyEnd: 20, passEnd: 1 });
  });
});
