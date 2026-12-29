import { describe, expect, it } from "vitest";
import {
  addEvidence,
  assignWitnessNames,
  bountyOf,
  caseBounty,
  caseWitnesses,
  deriveWanted,
  emptyJusticeState,
  jailbreak,
  judgeCase,
  justiceView,
  openCase,
  payFine,
  removeDeadWitnesses,
  setCaseStatus,
  type Evidence,
} from "./justice";

const wit = (name: string, text: string, weight = 3): Evidence => ({ kind: "witness", text, weight, witnessName: name });
const phys: Evidence = { kind: "physical", text: "门槛下捡到的撬锁铁签", weight: 2 };

describe("司法账 · 真实悬赏与具名证人存亡", () => {
  it("悬红赏格独立于罚金与销案赎金，多案叠加、收监撤榜", () => {
    const a = openCase(emptyJusticeState(), {
      crime: "burglary", round: 2,
      evidence: [wit("钱算子", "亲眼见他翻金库窗", 3)],
    });
    // 罚金 90+3*6=108，销案 324，而官府悬红 45+3*7=66 —— 三笔账各算各的
    expect(a.case.fine).toBe(108);
    expect(a.case.clearCost).toBe(324);
    expect(caseBounty(a.case)).toBe(bountyOf("burglary", 3));
    expect(a.state.bounty).toBe(a.case.bounty);

    const b = openCase(a.state, { crime: "theft", round: 3, evidence: [wit("小满", "在集市少了一锭银", 2)] });
    expect(b.opened).toBe(true);
    expect(b.state.bounty).toBe(a.state.bounty + b.case.bounty);

    // 只销盗窃案 → 盗窃悬红撤下，夜闯悬红还在
    const paidTheft = payFine(b.state, b.case.id, b.case.clearCost, 4).state;
    expect(paidTheft.bounty).toBe(a.case.bounty);
    expect(paidTheft.cases.some((c) => c.crime === "burglary" && c.status === "wanted")).toBe(true);

    // 另一案判刑收监 → 人已进牢，通缉悬红清零
    const judged = judgeCase(paidTheft, a.case.id, { defenseScore: 0, roll: 10, round: 5 });
    expect(judged.state.bounty).toBe(0);
    expect(judged.state.wanted).toBe("clear");
  });

  it("旧人证自动指派在世真人证人，证人卡带身份与头像信息", () => {
    const a = openCase(emptyJusticeState(), { crime: "assault", round: 2, evidence: [{ kind: "witness", text: "巷口有人看见动手", weight: 2 }] });
    const assigned = assignWitnessNames(a.state, (used) => ["柳三娘", "周伯"].find((n) => !used.has(n)) || null);
    expect(assigned.changed).toBe(true);
    expect(caseWitnesses(assigned.state.cases[0])[0].name).toBe("柳三娘");

    const view = justiceView(assigned.state, 2, { witnessInfo: { 柳三娘: { role: "茶摊掌柜", avatarUrl: "/avatar.png" } } });
    expect(view.witnesses).toHaveLength(1);
    expect(view.witnesses[0]).toMatchObject({ name: "柳三娘", role: "茶摊掌柜", avatarUrl: "/avatar.png", weight: 2 });
  });

  it("证人死了就没了：证人席除名、人证撤下、罚金赏格重算，甚至因无人作证而开释", () => {
    const a = openCase(emptyJusticeState(), {
      crime: "theft", round: 1,
      evidence: [wit("沈老三", "看见他在布庄顺走绸缎", 3)],
    });
    const withMore = addEvidence(addEvidence(a.state, a.case.id, wit("柳姨", "替他看包过绸缎", 2), 2), a.case.id, phys, 2);
    expect(justiceView(withMore, 2).witnesses.map((w) => w.name)).toEqual(expect.arrayContaining(["沈老三", "柳姨"]));

    // 沈老三死了 → 只剩柳姨的人证和物证，沈老三不在证人席
    const r1 = removeDeadWitnesses(withMore, ["沈老三"], 3);
    expect(r1.fallen).toEqual(["沈老三"]);
    const names1 = r1.state.cases[0].evidence.filter((e) => e.kind === "witness").map((e) => e.witnessName);
    expect(names1).toEqual(["柳姨"]);
    expect(justiceView(r1.state, 3).witnesses.map((w) => w.name)).toEqual(["柳姨"]);
    expect(justiceView(r1.state, 3).pros).toBeLessThan(justiceView(withMore, 2).pros);
    expect(r1.state.lastNote).toContain("沈老三");
    expect(r1.state.lastNote).toContain("已身故");

    // 柳姨也死了、物证也被翻掉 → 控方 0 证据，公堂当堂开释
    const r2 = removeDeadWitnesses(r1.state, ["柳姨"], 4);
    const onlyPhys = {
      ...r2.state,
      cases: r2.state.cases.map((c) => ({ ...c, evidence: [] })),
    };
    const verdict = judgeCase(onlyPhys, a.case.id, { defenseScore: 0, roll: 0, round: 4 });
    expect(verdict.verdict).toBe("acquitted");
    expect(verdict.state.cases[0].status).toBe("pardoned");
  });

  it("越狱成功赏格加赏四成，worldMarks 通缉只随在悬状态派生", () => {
    const a = openCase(emptyJusticeState(), { crime: "burglary", round: 2, evidence: [wit("周伯", "看见他从墙上跳下", 2)] });
    const custody = setCaseStatus(a.state, a.case.id, "custody", 3);
    expect(custody.bounty).toBe(0);
    const escaped = jailbreak(custody, a.case.id, 99, 1, 4);
    expect(escaped.escaped).toBe(true);
    expect(escaped.state.bounty).toBe(Math.round(a.case.bounty * 1.4));
    expect(deriveWanted(escaped.state, 4).wanted).not.toBe("clear");
  });
});
