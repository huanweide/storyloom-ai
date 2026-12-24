import { describe, it, expect } from "vitest";
import { clocksFor, gateChecklist, gateLine, windWords } from "./desk-clocks";
import { buildTaskOffers } from "./task-core";

describe("v3.95 · 人物称谓他/她 + 任务告示刷新", () => {
  it("男性 NPC（墨渊）关系钟、条件清单与风声全用「他」不用「她」", () => {
    const subj = { mode: null, imprisoned: false, persuaded: false, axes: { affection: 17, trust: 14, desire: 8, fear: 0 }, pressure: 0 };
    const clocks = clocksFor(subj, "他");
    expect(clocks.map((c) => c.atLine)).toEqual(["他信你", "他不再躲", "他愿意留"]);
    expect(clocks.every((c) => !c.hint.includes("她"))).toBe(true);
    const gates = gateChecklist(subj, "他");
    expect(gates.map((g) => g.label)).toEqual(["他心里有你", "他肯信你", "他亲口应下"]);
    expect(gateLine(gates, "他")).toContain("还等他亲口应下");
    expect(gateLine(gates, "他")).not.toContain("她");
    expect(windWords(10, true, "他")).not.toContain("她");
    expect(windWords(0, false, "他")).toContain("他现在还不在你手里");
  });

  it("buildTaskOffers：seed=0 保持默认；seed>0 轮换告示顺序并带新标识", () => {
    const base = buildTaskOffers(1, 0);
    const ref1 = buildTaskOffers(1, 1);
    const ref2 = buildTaskOffers(1, 2);
    expect(base.length).toBe(6);
    expect(ref1.length).toBe(6);
    expect(ref1[0].id).not.toBe(base[0].id);
    expect(ref2[0].id).not.toBe(ref1[0].id);
    expect(ref1[0].title).toContain("·");
  });
});
