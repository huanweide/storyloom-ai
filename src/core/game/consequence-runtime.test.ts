import { describe, it, expect } from "vitest";
import { defaultRelationState, type RelationState } from "./relation-state";
import { registerImprisonment, listPrisoners } from "./dungeon";
import { emptyConsequenceState, normalizeConsequenceState, buildConsequenceBoard } from "./consequence-state";
import { recordPromiseBreach, contractBreachLabel } from "./contract-ledger";
import { settleDungeonUpkeep, normalizeUpkeepState, isRationName, UPKEEP_RULES } from "./upkeep";
import { advanceEncounters, normalizeEncounterState, markRaidRescued, buildEncounterBoard, ENCOUNTER_INFO, raidRank } from "./encounter";
import { advanceBeliefs, beliefText } from "./belief-propagation";
import { deriveWorldAttitude, emptyTransgressionState, recordTransgression } from "./transgression";
import { normalizeEconomy } from "./economy";
import { checkPromises, type ChatPromise } from "./world-promise";

const AT = "2026-12-24T06:00:00.000Z";
const AT2 = "2026-12-24T06:05:00.000Z";
const AT3 = "2026-12-24T06:10:00.000Z";
const actor = "主角";
const rs = (extra: Partial<RelationState> = {}): RelationState => ({ ...defaultRelationState(), ...extra });
function sheetsFor(): Record<string, any> {
  return {
    苏晚: { name: "苏晚", gender: "女", faction: "青云宗", relations: [{ name: "阿青", relation: "师妹" }], relationState: rs({ imprisoned: true, imprisonedAt: AT, pressure: 20 }) },
    阿青: { name: "阿青", gender: "女", relations: [{ name: "苏晚", relation: "师姐" }, { name: "林砚", relation: "好友" }], relationState: rs() },
    林砚: { name: "林砚", gender: "男", relations: [{ name: "阿青", relation: "好友" }], relationState: rs() },
  };
}
function economy(amount = 50, currency = "灵石") { return normalizeEconomy({ wallet: { currency, amount }, priceScale: 1 }); }
function base(extra: Record<string, unknown> = {}) {
  const cons0 = emptyConsequenceState();
  const cons = { ...cons0, dungeon: registerImprisonment(cons0.dungeon, "苏晚", 2, AT), ...extra };
  const items: Array<{ id: string; name: string; quantity: number; owner?: string; hidden?: boolean }> = [{ id: "ration-1", name: "干粮", quantity: 2, owner: "" }, { id: "pill-1", name: "回春丹", quantity: 3, owner: "" }];
  return { cons, sheets: sheetsFor(), items, eco: economy(50) };
}
function runUpkeep(ctx: ReturnType<typeof base>, round = 3) {
  return settleDungeonUpkeep({ consequences: ctx.cons, sheets: ctx.sheets, items: ctx.items, economy: ctx.eco, actor, round, at: AT2 });
}

describe("v3.83.0 P0 · 暗牢看守开销真实结算", () => {
  it("口粮与主币同时足够才扣：每完整主回合 1 份干粮 + 5 主币，丹药不动；同轮重放不重复扣", () => {
    const ctx = base();
    const a = runUpkeep(ctx);
    expect(UPKEEP_RULES).toEqual({ food: 1, coins: 5, missLimit: 2 });
    expect(a.chargedPeople).toBe(1);
    expect(a.changedItems).toBe(true); expect(a.changedEconomy).toBe(true);
    expect((a.items[0] as any).quantity).toBe(1);
    expect((a.items[1] as any).quantity).toBe(3);
    expect(a.economy.wallet).toEqual({ currency: "灵石", amount: 45 });
    expect(a.entries).toEqual([expect.objectContaining({ name: "苏晚", outcome: "fed", foodPaid: true, coinsPaid: 5, missStreak: 0 })]);
    expect(a.consequences.upkeep.records.find((r) => r.name === "苏晚")).toMatchObject({ lastRound: 3, lastOutcome: "fed", missStreak: 0 });
    const replay = settleDungeonUpkeep({ consequences: a.consequences, sheets: a.sheets, items: a.items, economy: a.economy, actor, round: 3, at: AT3 });
    expect(replay.entries).toEqual([]); expect(replay.chargedPeople).toBe(0);
    expect((replay.items[0] as any).quantity).toBe(1); expect(replay.economy.wallet.amount).toBe(45);
    expect(buildConsequenceBoard(a.consequences, [])).toBe("");
  });
  it("入牢当轮不扣、未到下一完整主回合不扣；钱不够时整笔不扣：口粮不减少、主币也不动，只记一次缺供", () => {
    const ctx0 = base();
    expect(runUpkeep(ctx0, 2).entries).toEqual([]);
    const ctx = { ...ctx0, eco: economy(4) };
    const a = runUpkeep(ctx, 3);
    expect(a.changedItems).toBe(false); expect(a.changedEconomy).toBe(false);
    expect((a.items[0] as any).quantity).toBe(2); expect(a.economy.wallet.amount).toBe(4);
    expect(a.entries[0]).toMatchObject({ outcome: "missing", foodPaid: false, coinsPaid: 0, missStreak: 1 });
    expect(a.entries[0].line).toContain("未扣任何物资"); expect(a.entries[0].line).toContain("再缺一轮");
    expect(a.sheets).toBe(ctx.sheets); // 没逃走，不改人物表。
    expect(a.consequences.upkeep.records.find((r) => r.name === "苏晚")?.lastOutcome).toBe("missing");
    expect(buildConsequenceBoard(a.consequences, [])).toContain("缺供");
  });
  it("只有普通口粮算数：丹药/药草/种子/别人寄存/藏起的都不动；合法散件名字可识别", () => {
    expect(isRationName("干粮")).toBe(true); expect(isRationName("口粮×3")).toBe(true); expect(isRationName("馒头")).toBe(true);
    expect(isRationName("回春丹")).toBe(false); expect(isRationName("灵草")).toBe(false); expect(isRationName("灵米种子")).toBe(false);
    const ctx = base();
    ctx.items = [
      { id: "a", name: "回春丹", quantity: 2, owner: "" }, { id: "b", name: "灵草", quantity: 2, owner: "" },
      { id: "c", name: "灵米种子", quantity: 2, owner: "" }, { id: "d", name: "干粮", quantity: 2, owner: "阿青" },
      { id: "e", name: "肉干", quantity: 2, hidden: true }, { id: "f", name: "馒头", quantity: 1 },
    ];
    const a = runUpkeep(ctx);
    expect(a.chargedPeople).toBe(1); expect(a.changedItems).toBe(true);
    expect(a.items.map((x: any) => x.id)).toEqual(["a", "b", "c", "d", "e"]); // 吃掉唯一馒头，其他原样。
    expect(a.economy.wallet.amount).toBe(45);
    const ineligible = ctx.items.slice(0, 5);
    const none = runUpkeep({ ...ctx, items: ineligible }, 3);
    expect(none.chargedPeople).toBe(0); expect(none.entries[0].outcome).toBe("missing");
    expect(none.items).toEqual(ineligible); // 全是不能动用的物品：整笔不扣、钱也不动。
    expect(none.economy.wallet.amount).toBe(50);
  });
  it("连续两轮缺供 → 真实逃走：不伪造放走、压力归零、附属记录 escaped、目标先知道并沿关系网延迟转述", () => {
    const zero = base(); zero.eco = economy(0);
    const first = runUpkeep(zero, 3);
    expect(first.entries[0].outcome).toBe("missing");
    const second = settleDungeonUpkeep({ consequences: first.consequences, sheets: first.sheets, items: first.items, economy: first.economy, actor, round: 4, at: AT3 });
    expect(second.entries).toEqual([expect.objectContaining({ outcome: "escaped", missStreak: 2 })]);
    const s: any = (second.sheets as any)["苏晚"];
    expect(s.relationState).toMatchObject({ imprisoned: false, pressure: 0 });
    expect(s.relationState.dead).not.toBe(true);
    expect(s.relationState.history.at(-1)).toMatchObject({ kind: "escape" });
    expect(s.relationState.history.at(-1).text).not.toContain("放走");
    const rec = second.consequences.dungeon.records.find((r) => r.name === "苏晚")!;
    expect(rec.status).toBe("escaped"); expect(rec.lastAct).toBeUndefined();
    expect(listPrisoners(second.consequences.dungeon, second.sheets)).toEqual([]);
    expect(second.consequences.upkeep.records).toEqual([]); expect(second.consequences.upkeep.ledger.at(-1)?.outcome).toBe("escaped");
    expect(second.lines.join(" ")).toContain("逃出"); expect(second.events[0]).toMatchObject({ who: ["苏晚", "主角"], kind: "move" });
    const b = second.consequences.beliefs;
    expect(b.records.filter((r) => r.event.eventId.includes("upkeep_escape")).map((r) => r.recipient)).toEqual(["苏晚"]);
    expect(b.pending.some((d) => d.to === "阿青" && d.channel === "reliable" && d.dueRound === 5)).toBe(true);
    const later = advanceBeliefs(b, 5, second.sheets, AT3);
    const heard = later.delivered.find((r) => r.recipient === "阿青")!;
    expect(heard.event.eventId).toContain("upkeep_escape"); expect(beliefText(heard)).toContain("阿青从苏晚口中得知"); expect(beliefText(heard)).toContain("趁看守松懈逃了出去");
    expect((later.sheets["阿青"] as any).relationState.history.at(-1)).toMatchObject({ kind: "heard" });
  });
  it("缺供不是永久叠加：中间补上一次再看下一轮，不会一缺就逃", () => {
    const zero = base(); zero.eco = economy(0);
    const miss = runUpkeep(zero, 3);
    const fedCtx = { cons: miss.consequences, sheets: miss.sheets, items: miss.items as ReturnType<typeof base>["items"], eco: economy(20) };
    const fed = runUpkeep(fedCtx, 4);
    expect(fed.entries[0]).toMatchObject({ outcome: "fed", missStreak: 0 });
    expect((fed.sheets as any)["苏晚"].relationState.imprisoned).toBe(true);
    const gap = settleDungeonUpkeep({ consequences: fed.consequences, sheets: fed.sheets, items: fed.items, economy: economy(0), actor, round: 6, at: AT3 });
    expect(gap.entries[0]).toMatchObject({ outcome: "missing", missStreak: 1 });
    expect((gap.sheets as any)["苏晚"].relationState.imprisoned).toBe(true);
  });
});

describe("v3.83.0 P0 · 契约违约自动入同一本越界账", () => {
  const promise = (extra: Partial<ChatPromise> = {}): ChatPromise => ({ id: "p1", by: "主角", to: "苏晚", what: "明日午时去渡口接她", madeRound: 3, dueRound: 4, condition: { round: 4, place: "渡口" }, status: "broken", knownBy: ["主角", "苏晚"], ...extra });
  it("约定核验先到期、宽限后才失信；只有玩家自己的 broken 约定入账，NPC 失信不记成玩家的越界", () => {
    const made = promise({ status: "open", knownBy: [actor, "苏晚"] });
    const due = checkPromises({ promises: [made], round: 4, place: "别处", player: actor });
    expect(due.promises[0].status).toBe("due"); expect(due.promises[0].status).not.toBe("broken");
    expect(checkPromises({ promises: due.promises, round: 6, place: "别处", player: actor }).promises[0].status).toBe("due");
    const broken = checkPromises({ promises: due.promises, round: 7, place: "别处", player: actor });
    expect(broken.promises[0].status).toBe("broken");
    const ctx = base();
    const hit = recordPromiseBreach(ctx.cons, { actor, promise: broken.promises[0], sheets: ctx.sheets, round: 7, at: AT2 });
    expect(hit.added).toBe(true); expect(hit.incident).toMatchObject({ kind: "contract", severity: 2, target: "苏晚", actor });
    expect(hit.consequences.transgression.counts.contract).toBe(2);
    const npc = recordPromiseBreach(hit.consequences, { actor, promise: promise({ id: "npc-1", by: "苏晚", to: actor }), sheets: ctx.sheets, round: 7 });
    expect(npc.added).toBe(false); expect(npc.consequences.transgression.counts.contract).toBe(2);
    for (const st of ["open", "due", "kept"] as const) {
      expect(recordPromiseBreach(hit.consequences, { actor, promise: promise({ id: "x-" + st, status: st }), sheets: ctx.sheets, round: 7 }).added).toBe(false);
    }
    expect(contractBreachLabel("  很长的承诺  ")).toBe("应下「很长的承诺」却没有做到");
  });
  it("当事人立即知道、旁人只排延迟转述；同 id 重放不二次计数、不重复排程；到期沿关系边送达", () => {
    const ctx = base();
    const first = recordPromiseBreach(ctx.cons, { actor, promise: promise(), sheets: ctx.sheets, round: 5, at: AT2 });
    const id = "contract:p1";
    expect(first.incident?.id).toBe(id); expect(first.incident?.affiliations).toEqual(["青云宗"]);
    const own = first.consequences.beliefs.records.filter((r) => r.event.eventId === id);
    expect(own.map((r) => r.recipient)).toEqual(["苏晚"]); expect(own[0].channel).toBe("witness");
    expect(first.consequences.beliefs.pending.map((d) => d.to)).toEqual(["阿青"]);
    expect(first.consequences.beliefs.pending[0]).toMatchObject({ channel: "reliable", dueRound: 6 });
    const again = recordPromiseBreach(first.consequences, { actor, promise: promise(), sheets: ctx.sheets, round: 5, at: AT3 });
    expect(again.added).toBe(false); expect(again.consequences.transgression.counts.contract).toBe(2);
    expect(again.consequences.beliefs.pending).toHaveLength(1); expect(again.consequences.beliefs.records).toHaveLength(1);
    const before = advanceBeliefs(first.consequences.beliefs, 5, ctx.sheets, AT3);
    expect(before.delivered.filter((d) => d.event.eventId === id)).toEqual([]); // 未到点不送。
    const later = advanceBeliefs(first.consequences.beliefs, 6, ctx.sheets, AT3);
    const got = later.delivered.find((d) => d.event.eventId === id && d.recipient === "阿青")!;
    expect(got.channel).toBe("reliable"); expect(beliefText(got)).toContain("阿青从苏晚口中得知"); expect(beliefText(got)).toContain("可信之人所言");
    expect((later.sheets["阿青"] as any).relationState.history.at(-1)).toMatchObject({ kind: "heard" });
  });
});

describe("v3.83.0 P0 · 越界档位 → 已排定预警 → 到点真实来袭", () => {
  function heat(n: number) { let s = emptyTransgressionState(); for (let i = 0; i < n; i += 1) s = recordTransgression(s, { id: "cap-" + i, kind: "captivity", severity: 3, actor, target: "苏晚", label: "关进暗牢", at: AT, round: 2 }).next; return s; }
  function fortified() {
    const ctx = base({ transgression: heat(4) });
    ctx.cons = { ...ctx.cons, dungeon: registerImprisonment(ctx.cons.dungeon, "阿青", 2, AT) };
    ctx.sheets["苏晚"].relationState = rs({ imprisoned: true, imprisonedAt: AT, pressure: 40 });
    ctx.sheets["阿青"].relationState = rs({ imprisoned: true, imprisonedAt: AT, pressure: 70, axes: { affection: 0, trust: 0, desire: 0, fear: 20 } });
    ctx.eco = economy(100);
    return ctx;
  }
  it("平静不排兵；跨入新档只排下一主回合预警，未到点绝不扣钱/改人/救人；探子到点只升压力、不罚不拿", () => {
    const ctx = base();
    const calm = advanceEncounters({ state: ctx.cons.encounters, transgression: emptyTransgressionState(), beliefs: ctx.cons.beliefs, round: 2, actor, economy: ctx.eco, sheets: ctx.sheets, at: AT2 });
    expect(calm.state).toEqual({ highestTier: "none", history: [] }); expect(calm.announced).toBeUndefined(); expect(calm.lines).toEqual([]);
    const day = base({ transgression: heat(1) });
    expect(deriveWorldAttitude(day.cons.transgression).encounter).toBe("scouts");
    const warned = advanceEncounters({ state: day.cons.encounters, transgression: day.cons.transgression, beliefs: day.cons.beliefs, round: 2, actor, economy: day.eco, sheets: day.sheets, at: AT2 });
    expect(warned.announced).toEqual({ tier: "scouts", announcedRound: 2, arrivesRound: 3 });
    expect(warned.state).toMatchObject({ highestTier: "scouts", pending: { tier: "scouts", arrivesRound: 3 } }); expect(warned.arrived).toBeUndefined();
    expect(warned.changedSheets).toBe(false); expect(warned.changedEconomy).toBe(false); expect(warned.sheets).toBe(day.sheets);
    expect(warned.lines.join(" ")).toContain("下一主回合");
    const board = buildEncounterBoard(warned.state); expect(board).toContain("已排定"); expect(board).toContain("第 3 轮"); expect(board).toContain("不得撤回");
    const arrived = advanceEncounters({ state: warned.state, transgression: day.cons.transgression, beliefs: warned.beliefs, round: 3, actor, economy: warned.economy, sheets: warned.sheets, at: AT3 });
    expect(arrived.arrived).toMatchObject({ tier: "scouts", arrivedRound: 3, title: ENCOUNTER_INFO.scouts.title });
    expect(arrived.arrived?.effects).toMatchObject({ coinsTaken: 0, rescued: [] });
    expect((arrived.sheets["苏晚"] as any).relationState).toMatchObject({ imprisoned: true, pressure: 30 });
    expect((arrived.sheets["苏晚"] as any).relationState.history.at(-1)).toMatchObject({ kind: "search" });
    expect(arrived.economy).toEqual(warned.economy); expect(arrived.state.pending).toBeUndefined(); expect(arrived.state.history).toHaveLength(1);
    const next = advanceEncounters({ state: arrived.state, transgression: day.cons.transgression, beliefs: arrived.beliefs, round: 4, actor, economy: arrived.economy, sheets: arrived.sheets, at: AT3 });
    expect(next.announced).toBeUndefined(); expect(next.arrived).toBeUndefined(); expect(next.state.history).toHaveLength(1);
    expect(buildEncounterBoard(arrived.state)).toContain("已发生 · 第 3 轮");
  });
  it("拿人者到点：罚没至多 30 且不透支，救走搜索压力最高的一人；其余仍被关着且压力真实上升", () => {
    const ctx = fortified();
    expect(deriveWorldAttitude(ctx.cons.transgression).encounter).toBe("enforcers");
    const warned = advanceEncounters({ state: ctx.cons.encounters, transgression: ctx.cons.transgression, beliefs: ctx.cons.beliefs, round: 5, actor, economy: ctx.eco, sheets: ctx.sheets, at: AT2 });
    expect(warned.announced).toMatchObject({ tier: "enforcers", arrivesRound: 6 });
    const hit = advanceEncounters({ state: warned.state, transgression: ctx.cons.transgression, beliefs: warned.beliefs, round: 6, actor, economy: warned.economy, sheets: warned.sheets, at: AT3 });
    const rec = hit.arrived!;
    expect(rec.effects).toMatchObject({ coinsTaken: 30, currency: "灵石", rescued: ["阿青"] });
    expect(hit.economy.wallet.amount).toBe(70); expect(hit.changedEconomy).toBe(true);
    const q: any = hit.sheets["阿青"]; const s: any = hit.sheets["苏晚"];
    expect(q.relationState).toMatchObject({ imprisoned: false, pressure: 0 });
    expect(q.relationState.dead).not.toBe(true);
    expect(q.relationState.axes.fear).toBe(12); expect(q.relationState.history.at(-1)).toMatchObject({ kind: "rescue" });
    expect(s.relationState).toMatchObject({ imprisoned: true, pressure: 62 });
    expect(rec.lines.join(" ")).toContain("阿青被拿人者从暗牢里带了出去");
    expect(hit.events.some((e) => e.kind === "help" && e.who.includes("阿青"))).toBe(true);
    expect(hit.state.pending).toBeUndefined(); expect(hit.state.highestTier).toBe("enforcers");
    const own = hit.beliefs.records.filter((r) => r.recipient === "阿青"); expect(own).toHaveLength(1); expect(own[0].event.label).toContain("获自由");
    expect(hit.beliefs.records.some((r) => r.recipient === "苏晚")).toBe(false);
    expect(hit.beliefs.pending.some((d) => d.to === "苏晚" && d.dueRound === 7)).toBe(true);
    const d = markRaidRescued(ctx.cons.dungeon, rec.effects.rescued, AT3);
    expect(d.records.find((r) => r.name === "阿青")).toMatchObject({ status: "rescued", binding: "none" });
    expect(d.records.find((r) => r.name === "苏晚")?.status).toBe("alive");
    expect(listPrisoners(d, hit.sheets).map((p) => p.name)).toEqual(["苏晚"]);
    expect(buildEncounterBoard(hit.state)).toContain("被救走：阿青");
  });
  it("钱包不足额时罚没只取现有余额，绝不打成负数；升级围捕时一次救走全部在押者", () => {
    const en = fortified(); en.eco = economy(20);
    const w1 = advanceEncounters({ state: en.cons.encounters, transgression: en.cons.transgression, beliefs: en.cons.beliefs, round: 5, actor, economy: en.eco, sheets: en.sheets, at: AT2 });
    const h1 = advanceEncounters({ state: w1.state, transgression: en.cons.transgression, beliefs: w1.beliefs, round: 6, actor, economy: w1.economy, sheets: w1.sheets, at: AT3 });
    expect(h1.arrived?.effects.coinsTaken).toBe(20); expect(h1.economy.wallet.amount).toBe(0); expect(h1.arrived?.effects.rescued).toEqual(["阿青"]);
    const man = fortified(); man.cons = { ...man.cons, transgression: heat(5) };
    expect(deriveWorldAttitude(man.cons.transgression).encounter).toBe("manhunt");
    const w2 = advanceEncounters({ state: man.cons.encounters, transgression: man.cons.transgression, beliefs: man.cons.beliefs, round: 5, actor, economy: man.eco, sheets: man.sheets, at: AT2 });
    expect(w2.announced).toMatchObject({ tier: "manhunt", arrivesRound: 6 });
    const h2 = advanceEncounters({ state: w2.state, transgression: man.cons.transgression, beliefs: w2.beliefs, round: 6, actor, economy: w2.economy, sheets: w2.sheets, at: AT3 });
    expect(h2.arrived?.effects.coinsTaken).toBe(60); expect(h2.economy.wallet.amount).toBe(40); expect(h2.economy.wallet.amount).toBeGreaterThanOrEqual(0);
    expect(h2.arrived?.effects.rescued).toEqual(["阿青", "苏晚"]); // 同一个人同一排序：搜索压力高的先被救走。
    for (const name of ["苏晚", "阿青"]) expect((h2.sheets[name] as any).relationState).toMatchObject({ imprisoned: false, pressure: 0 });
    const zh = (a: string, b: string) => a.localeCompare(b, "zh-CN");
    expect(h2.beliefs.records.filter((r) => r.event.eventId.startsWith("raid_rescue_")).map((r) => r.recipient).sort(zh)).toEqual(["苏晚", "阿青"].sort(zh));
    expect(h2.arrived?.lines.join(" ")).toContain("苏晚被围捕队从暗牢里带了出去");
    const closed = markRaidRescued(man.cons.dungeon, h2.arrived!.effects.rescued, AT3);
    expect(closed.records.every((r) => r.status === "rescued")).toBe(true); expect(listPrisoners(closed, h2.sheets)).toEqual([]);
  });
  it("同档不重复排兵；来袭未到前新越界跨更高档会覆盖旧预警，升级后正式来一次；旧档历史使最高档只升不降", () => {
    const day = base({ transgression: heat(1) });
    const first = advanceEncounters({ state: day.cons.encounters, transgression: day.cons.transgression, beliefs: day.cons.beliefs, round: 2, actor, economy: day.eco, sheets: day.sheets, at: AT2 });
    const hotter = heat(5);
    const upgraded = advanceEncounters({ state: first.state, transgression: hotter, beliefs: first.beliefs, round: 2, actor, economy: day.eco, sheets: day.sheets, at: AT2 });
    expect(upgraded.announced).toEqual({ tier: "manhunt", announcedRound: 2, arrivesRound: 3 });
    expect(upgraded.state.pending?.tier).toBe("manhunt"); expect(raidRank(upgraded.state.highestTier)).toBeGreaterThan(raidRank("scouts"));
    const hit = advanceEncounters({ state: upgraded.state, transgression: hotter, beliefs: upgraded.beliefs, round: 3, actor, economy: upgraded.economy, sheets: upgraded.sheets, at: AT3 });
    expect(hit.arrived?.tier).toBe("manhunt"); expect(hit.state.history.map((r) => r.tier)).toEqual(["manhunt"]);
    const cold = advanceEncounters({ state: hit.state, transgression: heat(1), beliefs: hit.beliefs, round: 4, actor, economy: hit.economy, sheets: hit.sheets, at: AT3 });
    expect(cold.announced).toBeUndefined(); expect(cold.arrived).toBeUndefined(); expect(cold.state.highestTier).toBe("manhunt");
    const restored = normalizeEncounterState({ highestTier: "none", history: hit.state.history }); expect(restored.highestTier).toBe("manhunt"); expect(restored.pending).toBeUndefined();
  });
  it("旧存档没有新字段也能归一回空账；未知项被丢弃、待来时保留预告且不改写已定历史", () => {
    const c = normalizeConsequenceState({ transgression: { counts: { violence: 1 } }, dungeon: {} });
    expect(c.encounters).toEqual({ highestTier: "none", history: [] }); expect(c.upkeep).toEqual({ records: [], ledger: [] });
    expect(c.transgression.counts.violence).toBe(1);
    expect(normalizeEncounterState({ pending: { tier: "dragons", arrivesRound: 4 }, history: [{ tier: "x" }] })).toEqual({ highestTier: "none", history: [] });
    const n = normalizeEncounterState({ pending: { tier: "trackers", announcedRound: 3, arrivesRound: 4 }, history: [{ tier: "scouts", arrivedRound: 2, id: "e1", title: "暗处的眼睛", lines: ["盯梢"], effects: { coinsTaken: 0, currency: "灵石", rescued: [], pressureRaised: ["苏晚"] } }, { tier: "bad", lines: ["不应保留"] }] });
    expect(n.pending).toEqual({ tier: "trackers", announcedRound: 3, arrivesRound: 4 }); expect(n.highestTier).toBe("trackers"); expect(n.history).toHaveLength(1); expect(n.history[0].id).toBe("e1");
    expect(normalizeUpkeepState({ records: [{ name: "苏晚", missStreak: 1, lastRound: 3, lastOutcome: "missing", lastLine: "缺供" }, { name: "", lastOutcome: "bogus" }], ledger: [{ name: "苏晚", outcome: "bogus", round: 3 }] }).ledger[0]).toMatchObject({ outcome: "fed", foodPaid: false, coinsPaid: 0 });
  });
});
