import { describe, it, expect } from "vitest";
import { clockFill, clockGap, clocksFor, gateChecklist, gateLine, windWords } from "./desk-clocks";

const AX = { affection: 20, trust: 22, desire: 8, fear: 6 };

describe("desk-clocks · 十格刻度", () => {
  it("亮格：0 不亮，>0 至少一格，满 100 亮十格", () => {
    expect(clockFill(0)).toBe(0);
    expect(clockFill(-5)).toBe(0);
    expect(clockFill(1)).toBe(1);
    expect(clockFill(10)).toBe(1);
    expect(clockFill(11)).toBe(2);
    expect(clockFill(100)).toBe(10);
    expect(clockFill(250)).toBe(10);
    expect(clockFill(Number.NaN)).toBe(0);
  });
  it("差多少到线：到线或过线都是 0", () => {
    expect(clockGap({ value: 40, line: 55 })).toBe(15);
    expect(clockGap({ value: 55, line: 55 })).toBe(0);
    expect(clockGap({ value: 80, line: 55 })).toBe(0);
  });
});

describe("desk-clocks · 哪些钟按什么摆", () => {
  it("空 / 看自己 → 不摆钟", () => {
    expect(clocksFor(null)).toEqual([]);
    expect(clocksFor({ mode: "self", axes: AX })).toEqual([]);
  });
  it("说服线默认三条：信任 / 情动 / 好感；畏惧到 30 才多摆一条", () => {
    expect(clocksFor({ mode: "persuasion", axes: AX }).map((c) => c.id)).toEqual(["trust", "desire", "affection"]);
    expect(clocksFor({ mode: "persuasion", axes: { ...AX, fear: 30 } }).map((c) => c.id)).toEqual(["trust", "desire", "affection", "fear"]);
  });
  it("囚禁线：风声打头，畏惧、信任、情动随后", () => {
    const cs = clocksFor({ mode: "captivity", imprisoned: true, axes: AX, pressure: 44 });
    expect(cs.map((c) => c.id)).toEqual(["pressure", "fear", "trust", "desire"]);
    const p = cs.find((c) => c.id === "pressure")!;
    expect(p.value).toBe(44);
    expect(p.line).toBe(70);
    expect(p.tone).toBe("danger");
  });
  it("已应下：只留情分读数", () => {
    expect(clocksFor({ mode: "persuasion", persuaded: true, axes: AX }).map((c) => c.id)).toEqual(["affection", "trust"]);
  });
  it("读数夹在 0..100，满线与关系账同一套常量", () => {
    const cs = clocksFor({ axes: { affection: 150, trust: -3, desire: 60, fear: 70 } });
    const by = Object.fromEntries(cs.map((c) => [c.id, c]));
    expect(by.affection.value).toBe(100);
    expect(by.trust.value).toBe(0);
    expect(by.trust.line).toBe(55);
    expect(by.desire.line).toBe(60);
    expect(by.fear.line).toBe(70);
  });
});

describe("desk-clocks · 条件清单只摆条件，不当按钮锁", () => {
  it("三项：好感 60 / 信任 55 / 她亲口应下", () => {
    const g = gateChecklist({ mode: "persuasion", axes: { ...AX, affection: 60, trust: 54 } });
    expect(g.map((i) => i.id)).toEqual(["affection", "trust", "consent"]);
    expect(g[0].done).toBe(true);
    expect(g[1].done).toBe(false);
    expect(g[1].gap).toBe(1);
    expect(g[2].done).toBe(false);
    const line = gateLine(g);
    expect(line).toContain("她肯信你还差 1");
    expect(line).toContain("还等她亲口应下");
  });
  it("全过线且已应下 → 条件已齐", () => {
    const g = gateChecklist({ mode: "persuasion", persuaded: true, axes: { ...AX, affection: 70, trust: 60 } });
    expect(g.every((i) => i.done)).toBe(true);
    expect(gateLine(g)).toContain("条件已齐");
  });
  it("囚禁线 / 看自己 → 不摆说服条件", () => {
    expect(gateChecklist({ mode: "captivity", imprisoned: true, axes: AX })).toEqual([]);
    expect(gateChecklist({ mode: "self", axes: AX })).toEqual([]);
    expect(gateChecklist(null)).toEqual([]);
    expect(gateLine([])).toBe("");
  });
});

describe("desk-clocks · 风声", () => {
  it("不在手里时明说风声不起", () => {
    expect(windWords(80, false)).toContain("风声钟只在人被留下之后才走");
  });
  it("阈值：0 没人注意 / 1–39 暂无人上门 / 40 起疑 / 70 快找来", () => {
    expect(windWords(0, true)).toBe("外面还没人注意到");
    expect(windWords(8, true)).toBe("暂时还没人找上门");
    expect(windWords(39, true)).toBe("暂时还没人找上门");
    expect(windWords(40, true)).toContain("起疑");
    expect(windWords(69, true)).toContain("起疑");
    expect(windWords(70, true)).toContain("快找来了");
  });
});
