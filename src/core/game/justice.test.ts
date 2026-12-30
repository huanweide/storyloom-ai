import { describe, expect, it } from "vitest";
import {
  addDefense,
  addEvidence,
  defenseScoreOf,
  deriveWanted,
  emptyJusticeState,
  executeSentence,
  jailbreak,
  judgeCase,
  justiceView,
  normalizeJustice,
  openCase,
  payFine,
  serveDay,
  setCaseStatus,
  setMask,
  type Evidence,
} from "./justice";

const witness: Evidence = { kind: "witness", text: "巡夜人看见蒙面人从柜房翻出", weight: 3 };
const physical: Evidence = { kind: "physical", text: "门槛下捡到撬锁铁签", weight: 3 };

describe("司法账 · 立案与通缉", () => {
  it("空账归一化稳定，无案则无事", () => {
    const s = normalizeJustice(null);
    expect(s).toEqual(emptyJusticeState());
    expect(justiceView(s, 1).wantedLabel).toBe("无事");
  });

  it("皇城夜访被押到卫所，收押、定罪、销案各自显示本人的处境", () => {
    const a = openCase(emptyJusticeState(), { crime: "burglary", location: "皇城·兰昭宫", round: 3, evidence: [witness], identityConfirmed: true });
    const held = setCaseStatus(a.state, a.case.id, "custody", 3);
    expect(justiceView(held, 3)).toMatchObject({ wanted: "clear", wantedLabel: "在押候审", bounty: 0 });
    expect(justiceView(setCaseStatus(held, a.case.id, "trial", 3), 3).wantedLabel).toBe("在押候审");
    const convicted = judgeCase(held, a.case.id, { defenseScore: 0, roll: 40, round: 4 });
    expect(justiceView(convicted.state, 4).wantedLabel).toBe("在押");
    expect(justiceView(setCaseStatus(held, a.case.id, "pardoned", 5), 5).wantedLabel).toBe("无事");
  });

  it("在押期间另有实名通缉，顶栏仍提示追捕，羁押案保留在牢簿", () => {
    const a = openCase(emptyJusticeState(), { crime: "burglary", round: 3, evidence: [witness] });
    const held = setCaseStatus(a.state, a.case.id, "custody", 3);
    const b = openCase(held, { crime: "theft", round: 4, evidence: [physical], identityConfirmed: true });
    const view = justiceView(b.state, 4);
    expect(view.wanted).not.toBe("clear");
    expect(view.wantedLabel).toMatch(/通缉|重赏缉拿|生死不论|被留意/);
    expect(view.custodyList.map(c => c.id)).toEqual([a.case.id]);
  });

  it("立案生成通缉、赏格、罚金与刑期；同罪叠加证据不开新案", () => {
    const a = openCase(emptyJusticeState(), { crime: "burglary", round: 3, evidence: [witness] });
    expect(a.opened).toBe(true);
    expect(a.case.status).toBe("wanted");
    expect(a.state.wanted).not.toBe("clear");
    expect(a.state.bounty).toBeGreaterThan(0);
    const n = a.case.fine;
    const b = openCase(a.state, { crime: "burglary", round: 4, evidence: [physical] });
    expect(b.opened).toBe(false);
    expect(b.case.evidence).toHaveLength(2);
    expect(b.case.fine).toBeGreaterThan(n);
    expect(b.state.cases).toHaveLength(1);
  });

  it("戴面具且证据不足时通缉降级为「被留意」", () => {
    const a = openCase(emptyJusticeState(), { crime: "theft", round: 1, evidence: [witness] });
    const masked = setMask(a.state, true);
    expect(masked.wanted).toBe("noticed");
    expect(masked.masked).toBe(true);
  });
});

describe("司法账 · 公堂判决（空口大概率无凭）", () => {
  it("有一份人证、玩家空口辩解 → 罪成", () => {
    const a = openCase(emptyJusticeState(), { crime: "burglary", round: 5, evidence: [witness] });
    const r = judgeCase(a.state, a.case.id, { defenseScore: 0, roll: 40, round: 5 });
    expect(r.verdict).toBe("guilty");
    expect(r.state.cases[0].status).toBe("custody");
  });

  it("全无证据 → 当堂开释", () => {
    const a = openCase(emptyJusticeState(), { crime: "theft", round: 5 });
    const r = judgeCase(a.state, a.case.id, { defenseScore: 0, roll: 10, round: 5 });
    expect(r.verdict).toBe("acquitted");
    expect(r.state.cases[0].status).toBe("pardoned");
    expect(r.state.wanted).toBe("clear");
  });

  it("实证充分 + 辩护有力 → 从轻或无罪", () => {
    const a = openCase(emptyJusticeState(), { crime: "burglary", round: 5, evidence: [witness, physical] });
    const r = judgeCase(a.state, a.case.id, { defenseScore: 9, counterEvidence: 3, roll: 80, round: 5 });
    expect(["reduced", "acquitted"]).toContain(r.verdict);
  });

  it("人命案证据确凿 → 死刑带三日复核，不是当场执行", () => {
    const a = openCase(emptyJusticeState(), {
      crime: "homicide",
      round: 5,
      evidence: [witness, physical, { kind: "confession", text: "凶器与供述相符", weight: 4 }],
    });
    const r = judgeCase(a.state, a.case.id, { defenseScore: 0, roll: 5, round: 5 });
    expect(r.verdict).toBe("death");
    expect(r.state.cases[0].reviewUntil).toBe(8);
    expect(justiceView(r.state, 5).deathUnderReview).toBe(true);
    const early = executeSentence(r.state, a.case.id, 6);
    expect(early.cases[0].status).not.toBe("executed");
    const late = executeSentence(r.state, a.case.id, 8);
    expect(late.cases[0].status).toBe("executed");
  });

  it("辩护分只给具体锚点，纯喊冤几乎不得分", () => {
    expect(defenseScoreOf("我冤枉啊！我没干！", [witness])).toBeLessThan(3);
    expect(defenseScoreOf("巡夜人看见蒙面人从柜房翻出时，我在东巷茶摊买茶，掌柜可证。", [witness])).toBeGreaterThan(4);
  });
});

describe("司法账 · 服刑 / 赎刑 / 越狱", () => {
  it("交够罚金销案、通缉撤下；交不够不销", () => {
    const a = openCase(emptyJusticeState(), { crime: "theft", round: 1, evidence: [witness] });
    const need = a.case.clearCost;
    const part = payFine(a.state, a.case.id, need - 1, 2);
    expect(part.done).toBe(false);
    const full = payFine(a.state, a.case.id, need, 2);
    expect(full.done).toBe(true);
    expect(full.state.cases[0].status).toBe("pardoned");
    expect(full.state.wanted).toBe("clear");
  });

  it("按日服刑，刑满释放", () => {
    const a = openCase(emptyJusticeState(), { crime: "theft", round: 1, evidence: [witness] });
    let cur = setCaseStatus(a.state, a.case.id, "custody", 2);
    const total = cur.cases[0].sentenceDays;
    for (let i = 0; i < total; i++) cur = serveDay(cur, a.case.id, 2 + i).state;
    expect(cur.cases[0].status).toBe("served");
    expect(cur.cases[0].daysServed).toBe(total);
  });

  it("越狱成功转 escaped，失败加刑三日", () => {
    const a = openCase(emptyJusticeState(), { crime: "burglary", round: 1, evidence: [witness] });
    const s = setCaseStatus(a.state, a.case.id, "custody", 2);
    const fail = jailbreak(s, a.case.id, 1, 3, 2);
    expect(fail.escaped).toBe(false);
    expect(fail.state.cases[0].sentenceDays).toBe(s.cases[0].sentenceDays + 3);
    const ok = jailbreak(s, a.case.id, 99, 3, 2);
    expect(ok.escaped).toBe(true);
    expect(ok.state.cases[0].status).toBe("escaped");
  });

  it("证据、辩护、状态往返归一化不丢", () => {
    const a = openCase(emptyJusticeState(), { crime: "assault", round: 2, evidence: [witness] });
    const b = addEvidence(addDefense(a.state, a.case.id, "我当时不在场"), a.case.id, physical, 3);
    const roundtrip = normalizeJustice(JSON.parse(JSON.stringify(b)));
    expect(roundtrip.cases[0].evidence).toHaveLength(2);
    expect(roundtrip.cases[0].defense).toEqual(["我当时不在场"]);
    expect(roundtrip.wanted).toBe(deriveWanted(b, 3).wanted);
  });
});
