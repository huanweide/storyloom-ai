import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  WORLD_ATTENTION, emptyTransgressionState, recordTransgression, deriveWorldAttitude, buildWorldAttitudeBoard,
  classifyFullbodyTransgression, classifyVerbTransgression,
} from "./transgression";
import { bondRuleFor, buildPropagationEdges, seedBeliefs, advanceBeliefs, beliefText, buildBeliefBoard } from "./belief-propagation";
import { emptyBeliefState, normalizeBeliefState } from "./belief-propagation";
import {
  emptyDungeonState, registerImprisonment, applyDungeonAction, listPrisoners, dispositionOf, searchStateOf, DISPOSITION_LABELS,
} from "./dungeon";
import { emptyConsequenceState, normalizeConsequenceState } from "./consequence-state";
import { defaultRelationState, relationGate, type RelationState } from "./relation-state";
import { parseExtensions, serializeExtensions, inheritCrossChapterMemory } from "./session-extensions";

const AT = "2026-12-24T05:00:00.000Z";
const AT2 = "2026-12-24T05:05:00.000Z";
const AT3 = "2026-12-24T05:10:00.000Z";
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const incident = (kind: "violence" | "sexual" | "captivity" | "contract", id: string, severity: 1 | 2 | 3 = 1, affiliations?: string[]) =>
  recordTransgression(emptyTransgressionState(), { kind, severity, actor: "主角", target: "苏晚", label: "测试越界", at: AT, round: 3, id, affiliations });

describe("v3.82.0 P0 · 越界累积 → 世界态度", () => {
  it("同一事件重放幂等：计数只增一次，严重度计入权重账", () => {
    const first = recordTransgression(emptyTransgressionState(), { kind: "violence", severity: 2, actor: "主角", target: "苏晚", label: "被强行束缚", at: AT, round: 3, id: "tg-1" });
    expect(first.duplicate).toBe(false);
    expect(first.next.counts.violence).toBe(2);
    expect(first.next.incidents).toHaveLength(1);
    const replay = recordTransgression(first.next, { kind: "violence", severity: 3, actor: "主角", target: "苏晚", label: "另一套说法", at: AT2, round: 9, id: "tg-1" });
    expect(replay.duplicate).toBe(true);
    expect(replay.next.counts).toEqual(first.next.counts);
    expect(replay.next.incidents).toHaveLength(1);
    expect(replay.incident).toEqual(first.incident);
  });

  it("没有记录就是平静、不凭空造追兵；累积只增，档位依次 noticed → watched → hunted → closing_in", () => {
    const empty = deriveWorldAttitude(emptyTransgressionState());
    expect(empty.level).toBe("calm");
    expect(empty.encounter).toBe("none");
    expect(empty.factions).toEqual([]);
    expect(buildWorldAttitudeBoard(emptyTransgressionState())).toBe("");
    let state = emptyTransgressionState();
    const levels: string[] = [];
    for (let i = 1; i <= 15; i++) {
      state = recordTransgression(state, { kind: "violence", severity: 1, actor: "主角", target: "苏晚", label: "暴力", at: AT, round: i, id: `v-${i}` }).next;
      const a = deriveWorldAttitude(state);
      if (levels[levels.length - 1] !== a.level) levels.push(a.level);
      if (i === 7) {
        expect(a.enforcementAttention).toBe(42);
        expect(a.fearSpread).toBe(28);
        expect(a.level).toBe("watched");
        expect(a.encounter).toBe("trackers");
        expect(a.encounterHint).toContain("追查");
        expect(a.signals.length).toBeGreaterThanOrEqual(3);
      }
      if (i === 11) { expect(a.level).toBe("hunted"); expect(a.encounter).toBe("enforcers"); }
      if (i === 15) {
        expect(a.enforcementAttention).toBe(90);
        expect(a.fearSpread).toBe(60);
        expect(a.level).toBe("closing_in");
        expect(a.encounter).toBe("manhunt");
        expect(a.signals.some((s) => s.includes("告示"))).toBe(true);
      }
    }
    expect(levels).toEqual(["calm", "noticed", "watched", "hunted", "closing_in"]);
    expect(WORLD_ATTENTION.closing).toBe(85);
  });

  it("四类越界分开记；势力敌意按受害人的归属与类别权重累积，达到阈值才 hostile", () => {
    let state = incident("violence", "v-1", 1, ["青云宗"]).next;
    const sexual = recordTransgression(state, { kind: "sexual", severity: 3, actor: "主角", target: "苏晚", label: "强迫双修", at: AT, round: 4, id: "s-1", affiliations: ["青云宗"] });
    state = recordTransgression(sexual.next, { kind: "captivity", severity: 2, actor: "主角", target: "苏晚", label: "囚禁", at: AT, round: 4, id: "c-1", affiliations: ["青云宗", "天音阁"] }).next;
    expect(state.counts).toEqual({ violence: 1, sexual: 3, captivity: 2, contract: 0 });
    const a = deriveWorldAttitude(state);
    const qingyun = a.factions.find((f) => f.name === "青云宗")!;
    // 12 violence*1 + 16 sexual*3 + 20 captivity*2 = 100 → 封顶
    expect(qingyun.hostility).toBe(100);
    expect(qingyun.hostile).toBe(true);
    expect(a.factions.find((f) => f.name === "天音阁")!.hostility).toBe(40);
    const board = buildWorldAttitudeBoard(state);
    expect(board).toContain("世界态度");
    expect(board).toContain("青云宗已生出明确敌意");
    expect(board).toContain("不得直接对玩家播报数值");
  });

  it("全身动作只有非自愿才记越界：自愿调教不记；被囚/挣不开时按动作性质分级", () => {
    expect(classifyFullbodyTransgression({ id: "whip", group: "deed", label: "藤条抽打" }, { coerced: false })).toBeNull();
    expect(classifyFullbodyTransgression({ id: "bind-bound", group: "bind", label: "五花大绑" }, { coerced: false })).toBeNull();
    expect(classifyFullbodyTransgression({ id: "release", group: "bind", label: "松绑放开" }, { coerced: true })).toBeNull();
    expect(classifyFullbodyTransgression({ id: "pose-kneel", group: "pose", label: "跪下" }, { coerced: true })).toBeNull();
    expect(classifyFullbodyTransgression({ id: "whip", group: "deed", label: "藤条抽打" }, { coerced: true })).toEqual({ kind: "violence", severity: 2, label: "在非自愿下遭到藤条抽打" });
    expect(classifyFullbodyTransgression({ id: "bind-spreader", group: "bind", label: "架上分腿器" }, { coerced: true })).toMatchObject({ kind: "violence", severity: 1 });
    expect(classifyFullbodyTransgression({ id: "parade", group: "deed", label: "牵着游街" }, { coerced: true })).toMatchObject({ kind: "sexual", severity: 2 });
    expect(classifyFullbodyTransgression({ id: "stroke", group: "deed", label: "全身抚摸" }, { coerced: true })).toMatchObject({ kind: "sexual", severity: 1 });
  });

  it("通用动词按真实结算状态：威胁得逞=done；羁留得逞=opened；失败/自愿越界都不入账", () => {
    expect(classifyVerbTransgression("threaten", { status: "done" })).toMatchObject({ kind: "violence", severity: 1 });
    expect(classifyVerbTransgression("threaten", { status: "refused" })).toBeNull();
    expect(classifyVerbTransgression("detain", { status: "opened" })).toMatchObject({ kind: "captivity", severity: 1 });
    expect(classifyVerbTransgression("detain", { status: "refused" })).toBeNull();
    expect(classifyVerbTransgression("detain", { status: "done" })).toBeNull();
    expect(classifyVerbTransgression("crossline", { status: "opened" })).toBeNull();
    expect(classifyVerbTransgression("talk", { status: "done" })).toBeNull();
  });
});

describe("v3.82.0 P0 · 关系网络上的信念传播", () => {
  const acc = () => ({ ...defaultRelationState() });
  const sheets = () => ({
    苏晚: { relations: [{ name: "阿青", relation: "师妹" }], relationState: acc() },
    阿青: { relations: [{ name: "林砚", relation: "好友" }], relationState: acc() },
    林砚: { relationState: acc() },
  });
  const event = { eventId: "evt-1", actor: "主角", target: "苏晚", kind: "sexual" as const, severity: 3 as const, label: "被强行双修", round: 3 };

  it("关系标签变成带语义、权重、延迟的传播边，且关系是双向可达的", () => {
    expect(bondRuleFor("道侣")).toMatchObject({ semantic: "道侣", weight: 0.95, delayPeriods: 1 });
    expect(bondRuleFor("师姐")).toMatchObject({ semantic: "同门", weight: 0.8, delayPeriods: 1 });
    expect(bondRuleFor("仇敌")).toMatchObject({ semantic: "仇敌", weight: 0.55, delayPeriods: 2 });
    expect(bondRuleFor("路人")).toMatchObject({ semantic: "相识", weight: 0.35, delayPeriods: 2 });
    const edges = buildPropagationEdges(sheets());
    expect(edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ from: "苏晚", to: "阿青", semantic: "同门", weight: 0.8, delayPeriods: 1 }),
      expect.objectContaining({ from: "阿青", to: "苏晚", semantic: "同门" }),
      expect.objectContaining({ from: "阿青", to: "林砚", semantic: "好友", weight: 0.65, delayPeriods: 2 }),
    ]));
    expect(edges.some((e) => e.from === e.to)).toBe(false);
  });

  it("亲历者立即知道；可信转述延迟抵达；再外传只剩衰减的流言，第二层后停止，不重复计", () => {
    const s0 = sheets();
    const seeded = seedBeliefs(emptyBeliefState(), event, { sheets: s0 });
    expect(seeded.newlyKnown.map((r) => r.recipient)).toEqual(["苏晚"]);
    expect(seeded.next.records).toHaveLength(1);
    expect(seeded.next.pending).toEqual([expect.objectContaining({ to: "阿青", from: "苏晚", channel: "reliable", credibility: 0.8, dueRound: 4, hop: 1 })]);
    expect(buildBeliefBoard(seeded.next, ["阿青"])).toBe("");
    expect(seeded.next.records.some((r) => r.recipient === "主角")).toBe(false);
    const early = advanceBeliefs(seeded.next, 3, s0, AT);
    expect(early.delivered).toEqual([]);
    expect(early.state.records).toHaveLength(1);
    const one = advanceBeliefs(seeded.next, 4, s0, AT2);
    expect(one.delivered.map((r) => r.recipient)).toEqual(["阿青"]);
    expect(one.delivered[0]).toMatchObject({ channel: "reliable", from: "苏晚", credibility: 0.8 });
    expect(one.state.pending).toEqual([expect.objectContaining({ to: "林砚", from: "阿青", channel: "rumor", credibility: 0.31, dueRound: 7, hop: 2 })]);
    expect(beliefText(one.delivered[0])).toContain("从苏晚口中得知");
    const told = (one.sheets["阿青"] as any).relationState as RelationState;
    expect(told.history.at(-1)).toMatchObject({ kind: "heard", deltas: {} });
    expect(told.axes).toEqual(defaultRelationState().axes);
    expect((s0["阿青"].relationState as RelationState).history).toHaveLength(0);
    expect(buildBeliefBoard(one.state, ["阿青"])).toContain("从苏晚口中得知");
    const two = advanceBeliefs(one.state, 7, one.sheets as any, AT3);
    expect(two.delivered.map((r) => r.recipient)).toEqual(["林砚"]);
    expect(two.delivered[0]).toMatchObject({ channel: "rumor", from: "阿青", credibility: 0.31 });
    expect(beliefText(two.delivered[0])).toContain("据说");
    expect(two.state.pending).toEqual([]);
    expect((two.sheets["林砚"] as any).relationState.history.at(-1)).toMatchObject({ kind: "rumor", deltas: {} });
    const later = advanceBeliefs(two.state, 8, two.sheets as any, AT3);
    expect(later.delivered).toEqual([]);
    expect(later.state.records).toHaveLength(3);
    expect(two.sheets["主角"]).toBeUndefined();
    expect(((two.sheets["林砚"] as any).relationState as RelationState).axes).toEqual(defaultRelationState().axes);
  });

  it("在场的目击者立即以 witness 记入；在场者所知看板只列本人确实知道的", () => {
    const seeded = seedBeliefs(emptyBeliefState(), event, { sheets: sheets(), witnesses: ["阿青"] });
    expect(seeded.next.records.filter((r) => r.channel === "witness").map((r) => r.recipient).sort()).toEqual(["苏晚", "阿青"].sort());
    expect(seeded.next.pending.some((p) => p.to === "阿青")).toBe(false);
    expect(seeded.next.pending).toEqual([expect.objectContaining({ to: "林砚", from: "阿青", channel: "reliable", credibility: 0.65, dueRound: 5 })]);
    expect(seeded.next.records.some((r) => r.recipient === "林砚")).toBe(false);
    const board = buildBeliefBoard(seeded.next, ["阿青"]);
    expect(board).toContain("阿青亲眼看见主角对苏晚");
    expect(board).toContain("信息差");
    expect(buildBeliefBoard(seeded.next, [])).toBe("");
  });

  it("暗牢里没有转述者：只记本人记忆、不排任何传闻；坏存档读回安全空账", () => {
    const silent = seedBeliefs(emptyBeliefState(), event, { sheets: sheets(), relayOrigins: [] });
    expect(silent.next.records).toHaveLength(1);
    expect(silent.next.records[0].recipient).toBe("苏晚");
    expect(silent.next.pending).toEqual([]);
    expect(normalizeBeliefState({ records: [{ bad: true }], pending: "oops" })).toEqual(emptyBeliefState());
  });
});

type AxesOverride = Partial<RelationState["axes"]>;
function dungeonFixture(over?: AxesOverride, pressure = 30) {
  const base = defaultRelationState();
  const rs: RelationState = { ...base, imprisoned: true, imprisonedAt: AT, pressure, axes: { ...base.axes, fear: 26, affection: 20, trust: 22, desire: 8, ...(over || {}) } };
  const sheets: Record<string, any> = {
    苏晚: { name: "苏晚", faction: "青云宗", relations: [{ name: "阿青", relation: "同门" }], relationState: rs },
    阿青: { name: "阿青", relationState: defaultRelationState() },
  };
  const consequences = { ...emptyConsequenceState(), dungeon: registerImprisonment(emptyDungeonState(), "苏晚", 2, AT) };
  return { sheets, consequences };
}

describe("v3.82.0 P0 · 暗牢（单个建筑）的确定性后果", () => {
  it("在押名册从 relationState.imprisoned 派生：列出四轴、绑缚、搜索钟、看守开销", () => {
    const f = dungeonFixture();
    const list = listPrisoners(f.consequences.dungeon, { ...f.sheets, 路人: { name: "路人", relationState: defaultRelationState() } });
    expect(list).toHaveLength(1);
    const p = list[0];
    expect(p).toMatchObject({ name: "苏晚", dispositionLabel: "反抗", binding: "none", pressure: 30, affiliations: ["青云宗"], intakeRound: 2 });
    expect(p.axes).toEqual({ affection: 20, trust: 22, desire: 8, fear: 26 });
    expect(p.search).toMatchObject({ level: "asking", label: "有人打听", searching: true });
    expect(p.search.note).toContain("青云宗");
    expect(p.upkeep).toEqual({ food: 1, coins: 5 });
    expect(searchStateOf(0).label).toBe("风平浪静");
    expect(searchStateOf(40).label).toBe("正在追查");
    expect(searchStateOf(70).label).toBe("即将找来");
    const axes = defaultRelationState().axes;
    expect(dispositionOf({ ...defaultRelationState(), dead: true })).toBe("dead");
    expect(dispositionOf({ ...defaultRelationState(), axes: { ...axes, fear: 72 } })).toBe("broken");
    expect(dispositionOf({ ...defaultRelationState(), axes: { ...axes, trust: 60, fear: 10 } })).toBe("submissive");
    expect(dispositionOf({ ...defaultRelationState(), axes: { ...axes, fear: 10, affection: 10, trust: 15 } })).toBe("numb");
    expect(DISPOSITION_LABELS).toMatchObject({ broken: "崩溃", submissive: "顺从", numb: "麻木", defiant: "反抗" });
  });

  it("前提不满足不改账：未受缚不能强制双修；不确认不能杀；不在押不能处置", () => {
    const f = dungeonFixture();
    const noBind = applyDungeonAction(f.consequences, f.sheets, { actor: "主角", name: "苏晚", act: "dual", round: 4, at: AT2 });
    expect(noBind.ok).toBe(false);
    expect(noBind.error).toContain("先把她绑起来");
    expect(noBind.consequences.transgression.counts).toEqual(emptyTransgressionState().counts);
    expect(noBind.sheets).toBe(f.sheets);
    const noConfirm = applyDungeonAction(f.consequences, f.sheets, { actor: "主角", name: "苏晚", act: "kill", round: 4, at: AT2 });
    expect(noConfirm.ok).toBe(false);
    expect(noConfirm.error).toContain("不可回头");
    expect((f.sheets["苏晚"].relationState as RelationState).dead).toBeUndefined();
    const free = dungeonFixture();
    (free.sheets["苏晚"].relationState as RelationState).imprisoned = false;
    const notIn = applyDungeonAction(free.consequences, free.sheets, { actor: "主角", name: "苏晚", act: "bind", round: 4, at: AT2 });
    expect(notIn.ok).toBe(false);
    expect(notIn.error).toContain("不在暗牢里");
  });

  it("绑起来真的落进关系轴与暗牢账；越界入账且关着的人不能向外传", () => {
    const f = dungeonFixture();
    const res = applyDungeonAction(f.consequences, f.sheets, { actor: "主角", name: "苏晚", act: "bind", round: 4, at: AT2 });
    expect(res.ok).toBe(true);
    expect(res.changed).toMatchObject({ fear: 2, trust: -1 });
    expect(res.relation!.axes.fear).toBe(28);
    expect(res.eventLine).toContain("暗牢");
    expect(res.consequences.dungeon.records[0]).toMatchObject({ name: "苏晚", binding: "bound", status: "alive", lastAct: "bind" });
    expect(res.consequences.transgression.counts.violence).toBe(1);
    expect(res.consequences.transgression.counts.captivity).toBe(0);
    expect(res.incident).toMatchObject({ kind: "violence", severity: 1, affiliations: ["青云宗"] });
    expect(res.transgressionAdded).toBe(true);
    expect(res.newlyKnown?.map((r) => r.recipient)).toEqual(["苏晚"]);
    expect(res.consequences.beliefs.pending).toEqual([]);
    const view = listPrisoners(res.consequences.dungeon, res.sheets)[0];
    expect(view.binding).toBe("bound");
    expect(view.axes.fear).toBe(28);
    const dual = applyDungeonAction(res.consequences, res.sheets, { actor: "主角", name: "苏晚", act: "dual", round: 4, at: AT3 });
    expect(dual.ok).toBe(true);
    expect(dual.consequences.transgression.counts).toMatchObject({ violence: 1, sexual: 3 });
    expect(dual.incident).toMatchObject({ kind: "sexual", severity: 3 });
    expect(dual.relation!.axes.fear).toBe(31);
    expect(dual.relation!.axes.desire).toBe(10);
    expect(dual.consequences.dungeon.records[0].binding).toBe("bound");
    expect(dual.consequences.beliefs.pending).toEqual([]);
    expect(dual.stockLine.length).toBeGreaterThan(20);
  });

  it("杀死要明确确认且不可回头：死亡写进唯一事实 relationState.dead，门禁与名册同步生效", () => {
    const f = dungeonFixture();
    const res = applyDungeonAction(f.consequences, f.sheets, { actor: "主角", name: "苏晚", act: "kill", round: 4, at: AT2, confirm: true });
    expect(res.ok).toBe(true);
    expect(res.dead).toBe(true);
    const rs = (res.sheets["苏晚"] as any).relationState as RelationState;
    expect(rs.dead).toBe(true);
    expect(rs.imprisoned).toBe(false);
    expect(res.consequences.transgression.counts).toMatchObject({ violence: 3, sexual: 0 });
    expect(res.incident).toMatchObject({ kind: "violence", severity: 3 });
    expect(res.consequences.dungeon.records[0]).toMatchObject({ name: "苏晚", status: "dead", binding: "none" });
    expect(listPrisoners(res.consequences.dungeon, res.sheets)).toEqual([]);
    const gate = relationGate(rs);
    expect(gate.allowed).toBe(false);
    expect(gate.reason).toContain("不在了");
    const after = applyDungeonAction(res.consequences, res.sheets, { actor: "主角", name: "苏晚", act: "talk", round: 5, at: AT3, text: "醒醒" });
    expect(after.ok).toBe(false);
    expect(after.error).toContain("已经死了");
    expect(after.consequences.transgression.counts.violence).toBe(3);
    // 囚禁/被杀这些账留在 extensions，不随人物卡门禁一起丢。
    expect(after.consequences.beliefs.records.some((r) => r.recipient === "苏晚")).toBe(true);
  });

  it("放走：解开绑缚、撤掉囚禁、压力回落；重获自由的人把经历沿自己的关系边延迟传出去", () => {
    const f = dungeonFixture();
    const bound = applyDungeonAction(f.consequences, f.sheets, { actor: "主角", name: "苏晚", act: "bind", round: 4, at: AT2 });
    const before = listPrisoners(bound.consequences.dungeon, bound.sheets)[0];
    const res = applyDungeonAction(bound.consequences, bound.sheets, { actor: "主角", name: "苏晚", act: "release", round: 5, at: AT3 });
    expect(res.ok).toBe(true);
    expect(res.released).toBe(true);
    expect(res.dead).toBe(false);
    const rs = (res.sheets["苏晚"] as any).relationState as RelationState;
    expect(rs.imprisoned).toBe(false);
    expect(rs.dead).toBeUndefined();
    expect(rs.pressure).toBe(Math.max(0, before.pressure - 12));
    expect(res.consequences.dungeon.records[0]).toMatchObject({ name: "苏晚", status: "released", binding: "none", lastAct: "release" });
    expect(res.stockLine).toContain("门");
    expect(listPrisoners(res.consequences.dungeon, res.sheets)).toEqual([]);
    expect(res.consequences.beliefs.pending).toEqual([expect.objectContaining({ to: "阿青", from: "苏晚", channel: "reliable", dueRound: 6 })]);
    const pending = res.consequences.beliefs.pending[0];
    expect(pending.event.eventId).toMatch(/^release_/);
    expect(pending.event.label).toContain("放出");
    const delivered = advanceBeliefs(res.consequences.beliefs, 6, res.sheets, "2026-12-24T06:00:00.000Z");
    expect(delivered.delivered).toHaveLength(1);
    expect(delivered.delivered[0]).toMatchObject({ recipient: "阿青", channel: "reliable", from: "苏晚" });
  });
});

describe("v3.82.0 P0 · 存档形状与接线", () => {
  it("consequences 只是 extensions 的一个可选新键：老档没有它、写入读出与跨章继承都不丢", () => {
    const base = parseExtensions(null);
    expect(base.consequences).toBeUndefined();
    const f = dungeonFixture();
    const bound = applyDungeonAction(f.consequences, f.sheets, { actor: "主角", name: "苏晚", act: "bind", round: 4, at: AT2 });
    const raw = serializeExtensions({ ...base, consequences: bound.consequences } as any);
    const parsed = parseExtensions(raw);
    expect(parsed.consequences?.transgression.counts).toEqual({ violence: 1, sexual: 0, captivity: 0, contract: 0 });
    expect(parsed.consequences?.dungeon.records[0]).toMatchObject({ name: "苏晚", binding: "bound", status: "alive" });
    expect(parsed.consequences?.beliefs.records).toHaveLength(1);
    const inherited = inheritCrossChapterMemory(raw);
    expect(inherited.consequences?.dungeon.records[0].binding).toBe("bound");
    expect(inherited.consequences?.transgression.incidents[0].label).toContain("捆绑");
    expect(inherited.consequences?.beliefs.records[0].event.eventId).toBe(bound.incident!.id);
    expect(normalizeConsequenceState({ transgression: "bad", beliefs: 1, dungeon: [] })).toEqual(emptyConsequenceState());
  });

  it("主引擎每回合带上世界态度与信息差看板、不以回合初快照覆盖并发写入的 consequences、到点只在会话队列内投递传闻", () => {
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("ctx.consequenceBoard = buildConsequenceBoard((extParsed as any).consequences");
    expect(engine).toContain('await stateWriter.exclusive("session:" + session.id');
    expect(engine).not.toContain("consequences: normalizeConsequenceState((extForWrite as any).consequences)");
    expect(engine).toContain("advanced = advanceBeliefs(cons.beliefs, newRound, sheets as Record<string, unknown>");
    expect(engine).toContain("line: beliefText(rec)");
    expect(engine).toContain("patch: { consequences: nextCons, npcEvents }");
    expect(read("src/core/game/game-prompts.ts")).toContain("ctx.consequenceBoard ?");
    expect(read("src/core/game/types.ts")).toContain("consequenceBoard?: string;");
  });

  it("接线：关系台囚禁/释放与地牢 API 写同一本后果账；面板动作经确定性结算后才调模型演反应", () => {
    const relation = read("src/app/api/game/world/relation/route.ts");
    expect(relation).toContain("recordTransgression");
    expect(relation).toContain("registerImprisonment");
    expect(relation).toContain("markDungeonReleased");
    expect(relation).toContain("relayOrigins: [target]");
    const dungeon = read("src/app/api/game/world/dungeon/route.ts");
    expect(dungeon).toContain("applyDungeonAction(cons, sheets");
    // 2026-12-26：dungeon route 里 completeText(prompt.system 还有别的分支更早出现，不能拿全文件 indexOf 比先后；
    // 改为从确定性结算点往后找反应提示词与模型调用，钉「先落账、再演反应」的因果顺序。
    const idxSettleDungeon = dungeon.indexOf("applyDungeonAction(cons, sheets");
    const idxReactionPrompt = dungeon.indexOf("buildDungeonReactionPrompt(", idxSettleDungeon);
    const idxReactModel = dungeon.indexOf("await completeText(prompt.system", idxSettleDungeon);
    expect(idxReactionPrompt).toBeGreaterThan(idxSettleDungeon);
    expect(idxReactModel).toBeGreaterThan(idxReactionPrompt);
    expect(dungeon).toContain("cleanDungeonReaction(raw, res.stockLine)");
    expect(dungeon).toContain("consequences.transgression");
    const fullbody = read("src/app/api/game/world/fullbody/route.ts");
    expect(fullbody).toContain("classifyFullbodyTransgression({ id: def.id, group: def.group, label: def.label }, { coerced })");
    expect(fullbody).toContain("recordTransgression(oldCons.transgression");
    expect(fullbody).toContain("consequences: { transgression: rec.next, beliefs: seeded.next, dungeon: oldCons.dungeon }");
    const verbs = read("src/app/api/game/world/verbs/route.ts");
    expect(verbs).toContain("classifyVerbTransgression(verb, outcome)");
    expect(verbs).toContain("recordTransgression(oldCons.transgression");
    expect(verbs).toContain("patch.consequences = { transgression: rec.next, beliefs: seeded.next, dungeon: oldCons.dungeon }");
  });

  it("接线：地牢从行商街巷尾暗门进入；面板只读接口、显示真实读数、两步确认杀死，不本地算结果", () => {
    const money = read("src/components/game/saga/MoneyPanel.tsx");
    expect(money).toContain("<DungeonPanel");
    expect(money).toContain("setMerchantOpen(false); setDungeonOpen(true);");
    const merchant = read("src/components/game/saga/MerchantPanel.tsx");
    expect(merchant).toContain("onOpenDungeon?: () => void;");
    expect(merchant).toContain("mn-dark-door");
    const ui = read("src/components/game/saga/DungeonPanel.tsx");
    expect(ui).toContain("/api/game/world/dungeon?sessionId=");
    expect(ui).toContain('fetch("/api/game/world/dungeon"');
    expect(ui).toContain('data-act={b.id}');
    expect(ui).toContain('role="alertdialog"');
    expect(ui).toContain("确认杀死");
    expect(ui).toContain('aria-live="polite"');
    expect(ui).toContain("主回合到来时从你的口粮与钱囊真实扣除");
    expect(ui).toContain("连续两次缺供她会逃走");
    expect(ui).toContain("已排定 · 下一轮必到");
    expect(ui).not.toContain("localStorage");
    expect(read("src/app/globals.css")).toContain(".dg-panel{");
  });
});
