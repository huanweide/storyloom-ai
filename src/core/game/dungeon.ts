/**
 * dungeon.ts —— 地牢（行商街暗门后的单个建筑）· 处置动作与持续伤口（v3.82.0 · P0）
 *
 * 唯一事实：谁被关着 = 人物卡 relationState.imprisoned；地牢只记绑缚、进账、最后处置与死活。
 * 纯函数：动作前提 → 关系轴/压力 → 越界账 → 记忆（信念由人自己传，不全局广播）。
 */
import { applyRelationDelta, chatRelationDelta, pushChat, releaseRelation, tickPressure, type RelationDelta, type RelationState } from "./relation-state";
import { recordTransgression, type TransgressionState, type TransgressionIncident } from "./transgression";
import { seedBeliefs, type BeliefState, type BeliefRecord } from "./belief-propagation";
import type { ConsequenceState } from "./consequence-state";

export type DungeonAct = "bind" | "dual" | "humiliate" | "demand" | "talk" | "release" | "kill";
export const DUNGEON_ACTS: readonly DungeonAct[] = ["bind", "dual", "humiliate", "demand", "talk", "release", "kill"];
export interface DungeonActionDef { id: DungeonAct; label: string; glyph: string; hint: string; danger: boolean; confirm: boolean; }
export const DUNGEON_ACTION_DEFS: readonly DungeonActionDef[] = [
  { id: "bind", label: "绑起来", glyph: "缚", hint: "收紧绳索，让她挣不开；强力处置前先制住她。", danger: false, confirm: false },
  { id: "dual", label: "强制双修", glyph: "采", hint: "强行取乐。她人被捆着，身体有反应也不等于甘愿。", danger: true, confirm: false },
  { id: "humiliate", label: "羞辱", glyph: "辱", hint: "以言语与姿态折她的脸面，试她哪里最怕被碰。", danger: true, confirm: false },
  { id: "demand", label: "索要", glyph: "索", hint: "逼她低头听话。恐惧够深或认命时她会从，只是未必服。", danger: false, confirm: false },
  { id: "talk", label: "谈话", glyph: "问", hint: "坐下来同她说几句。放软还是紧逼，她都会记着。", danger: false, confirm: false },
  { id: "release", label: "放走", glyph: "释", hint: "解开绳索放她出去。她重获自由，也会带着这段记忆回到世上。", danger: false, confirm: false },
  { id: "kill", label: "杀死", glyph: "殇", hint: "取她性命。不可撤销；尸身与死讯都会成为世界的事实。", danger: true, confirm: true },
];
export function isDungeonAct(v: unknown): v is DungeonAct { return typeof v === "string" && (DUNGEON_ACTS as readonly string[]).includes(v); }

export type CaptiveDisposition = "defiant" | "submissive" | "broken" | "numb" | "dead";
export const DISPOSITION_LABELS: Record<CaptiveDisposition, string> = { defiant: "反抗", submissive: "顺从", broken: "崩溃", numb: "麻木", dead: "已死" };
export interface DungeonRecord {
  name: string; intakeAt: string; intakeRound: number;
  binding: "none" | "bound";
  status: "alive" | "dead" | "released" | "escaped" | "rescued";
  lastAt?: string; lastAct?: DungeonAct; lastLine?: string; executionAt?: string; releasedAt?: string;
}
export interface DungeonState { records: DungeonRecord[]; }
export function emptyDungeonState(): DungeonState { return { records: [] }; }
export function normalizeDungeonState(raw: unknown): DungeonState {
  if (!raw || typeof raw !== "object") return emptyDungeonState();
  const records: DungeonRecord[] = []; const seen = new Set<string>();
  for (const x of Array.isArray((raw as Record<string, unknown>).records) ? ((raw as Record<string, unknown>).records as unknown[]).slice(-80) : []) {
    if (!x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>; const name = String(r.name ?? "").trim().slice(0, 60);
    if (!name || seen.has(name)) continue; seen.add(name);
    records.push({ name, intakeAt: String(r.intakeAt ?? "").slice(0, 40), intakeRound: Math.max(0, Math.round(Number(r.intakeRound) || 0)), binding: r.binding === "bound" ? "bound" : "none", status: r.status === "dead" ? "dead" : r.status === "released" ? "released" : r.status === "escaped" ? "escaped" : r.status === "rescued" ? "rescued" : "alive", ...(r.lastAt ? { lastAt: String(r.lastAt).slice(0, 40) } : {}), ...(isDungeonAct(r.lastAct) ? { lastAct: r.lastAct } : {}), ...(r.lastLine ? { lastLine: String(r.lastLine).slice(0, 240) } : {}), ...(r.executionAt ? { executionAt: String(r.executionAt).slice(0, 40) } : {}), ...(r.releasedAt ? { releasedAt: String(r.releasedAt).slice(0, 40) } : {}) });
  }
  return { records };
}
type AnySheet = Record<string, unknown>;
function rsOf(raw: unknown): RelationState | null {
  if (!raw || typeof raw !== "object") return null;
  const rs = (raw as AnySheet).relationState as RelationState | undefined;
  return rs && typeof rs === "object" && rs.axes ? rs : null;
}
export function extractAffiliations(sheet: unknown): string[] {
  if (!sheet || typeof sheet !== "object") return [];
  const s = sheet as AnySheet; const out: string[] = [];
  for (const key of ["faction", "sect", "affiliation", "organization", "clan", "camp", "school"]) {
    const v = s[key];
    if (typeof v === "string") { const t = v.trim().slice(0, 40); if (t) out.push(t); }
    if (v && typeof v === "object" && !Array.isArray(v)) { const n = (v as AnySheet).name; if (typeof n === "string" && n.trim()) out.push(n.trim().slice(0, 40)); }
  }
  return Array.from(new Set(out));
}
export function dispositionOf(state: RelationState): CaptiveDisposition {
  if (state.dead) return "dead";
  const a = state.axes;
  if (a.fear >= 70) return "broken";
  if (a.trust >= 50 || (a.fear <= 30 && a.affection >= 55)) return "submissive";
  if (a.fear < 18 && a.affection <= 16 && a.trust <= 22) return "numb";
  return "defiant";
}
export interface SearchState { level: "quiet" | "asking" | "searching" | "closing"; label: string; note: string; searching: boolean; by: string[]; }
export function searchStateOf(pressure: number, affiliations: string[] = []): SearchState {
  const p = Math.max(0, Math.min(100, Math.round(Number(pressure) || 0)));
  const who = affiliations.length ? affiliations.join("、") + "的人" : "外面的人";
  if (p >= 70) return { level: "closing", label: "即将找来", note: who + "已经摸到附近，再拖下去这里就要藏不住。", searching: true, by: affiliations };
  if (p >= 40) return { level: "searching", label: "正在追查", note: who + "已经起疑，正沿着她的行踪一路打听。", searching: true, by: affiliations };
  if (p >= 15) return { level: "asking", label: "有人打听", note: who + "在问她的下落，暂时还没问到这里。", searching: true, by: affiliations };
  return { level: "quiet", label: "风平浪静", note: "暂时没人找她，但安静不会永远持续。", searching: false, by: affiliations };
}
export interface DungeonPrisonerView {
  name: string; disposition: CaptiveDisposition; dispositionLabel: string; binding: "none" | "bound"; pressure: number;
  search: SearchState; affiliations: string[]; axes: { affection: number; trust: number; desire: number; fear: number };
  intakeRound: number; intakeAt: string; lastAt?: string; lastAct?: string; lastLine?: string;
  /** 每个完整主回合需付的看守开销；由主回合规则层真实结算（v3.83.0 起）。 */
  upkeep: { food: number; coins: number };
}
export function listPrisoners(dungeon: DungeonState | undefined, sheets: Record<string, unknown> | null | undefined): DungeonPrisonerView[] {
  const d = normalizeDungeonState(dungeon);
  const out: DungeonPrisonerView[] = [];
  if (!sheets || typeof sheets !== "object") return out;
  for (const [name, raw] of Object.entries(sheets)) {
    const rs = rsOf(raw); if (!rs || !rs.imprisoned || rs.dead) continue;
    const rec = d.records.find((r) => r.name === name);
    const disposition = dispositionOf(rs); const affiliations = extractAffiliations(raw);
    out.push({ name, disposition, dispositionLabel: DISPOSITION_LABELS[disposition], binding: rec?.binding === "bound" ? "bound" : "none", pressure: rs.pressure, search: searchStateOf(rs.pressure, affiliations), affiliations, axes: { ...rs.axes }, intakeRound: rec?.intakeRound ?? 0, intakeAt: rec?.intakeAt || rs.imprisonedAt || "", ...(rec?.lastAt ? { lastAt: rec.lastAt } : {}), ...(rec?.lastAct ? { lastAct: rec.lastAct } : {}), ...(rec?.lastLine ? { lastLine: rec.lastLine } : {}), upkeep: { food: 1, coins: 5 } });
  }
  return out;
}
/** 入牢时登记：与 relationState.imprisoned 同时发生。 */
export function registerImprisonment(dungeon: DungeonState | undefined, name: string, intakeRound: number, at: string): DungeonState {
  const d = normalizeDungeonState(dungeon); const n = String(name).trim();
  if (!n) return d;
  const existing = d.records.find((r) => r.name === n);
  if (existing) return { records: d.records.map((r) => r.name === n ? { ...r, status: "alive", releasedAt: undefined, executionAt: undefined } : r) };
  return { records: [...d.records, { name: n, intakeAt: at, intakeRound: Math.max(0, Math.round(Number(intakeRound) || 0)), binding: "none" as const, status: "alive" as const }].slice(-80) };
}
/** 从外部关系台放走时同步地牢账：记录解除，不再是活着的在押者。 */
export function markDungeonReleased(dungeon: DungeonState | undefined, name: string, at: string, line = "她被你放出了暗牢。"): DungeonState {
  const d = normalizeDungeonState(dungeon);
  if (!d.records.some((r) => r.name === name)) return d;
  return updateRec(d, name, { binding: "none", status: "released", lastAt: at, lastAct: "release", lastLine: line.slice(0, 240), releasedAt: at });
}
function updateRec(d: DungeonState, name: string, patch: Partial<DungeonRecord>): DungeonState {
  return { records: d.records.map((r) => r.name === name ? { ...r, ...patch } : r) };
}

export interface DungeonActionInput { actor: string; name: string; act: DungeonAct; round: number; at: string; text?: string; confirm?: boolean; }
export interface DungeonActionResult {
  ok: boolean; error?: string; consequences: ConsequenceState; sheets: Record<string, unknown>;
  relation?: RelationState; disposition?: CaptiveDisposition; changed: RelationDelta; deltaWords: string[]; note: string; stockLine: string;
  eventLine?: string; incident?: TransgressionIncident; newlyKnown?: BeliefRecord[]; transgressionAdded?: boolean; released?: boolean; dead?: boolean;
}
export function applyDungeonAction(consequences: ConsequenceState, sheets: Record<string, unknown>, input: DungeonActionInput): DungeonActionResult {
  const cons: ConsequenceState = { ...consequences, dungeon: normalizeDungeonState(consequences.dungeon) };
  const fail = (error: string): DungeonActionResult => ({ ok: false, error, consequences: cons, sheets, changed: {}, deltaWords: [], note: "", stockLine: "" });
  const name = String(input.name || "").trim(); const actor = String(input.actor || "").trim() || "主角";
  const raw = sheets[name]; const rs = rsOf(raw);
  if (!isDungeonAct(input.act)) return fail("不认识的处置。");
  if (!raw || !rs) return fail("人物卡里没有她。");
  if (rs.dead) return fail(name + "已经死了。");
  if (!rs.imprisoned) return fail(name + "不在暗牢里。");
  const act = input.act; const at = input.at || new Date().toISOString(); const round = Math.max(0, Math.round(Number(input.round) || 0));
  const rec = cons.dungeon.records.find((r) => r.name === name);
  const binding = rec?.binding === "bound" ? "bound" : "none";
  const text = String(input.text || "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (act === "bind" && binding === "bound") return fail(name + "已经被绑住了，不必再捆一道。");
  if (act === "dual" && binding !== "bound") return fail(name + "还没被制住——先把她绑起来，再谈别的。");
  if (act === "kill" && input.confirm !== true) return fail("取她性命不可回头，需要明确确认。");

  let nextRs: RelationState = rs; let delta: RelationDelta = {}; let note = ""; let stockLine = "";
  let kind: "bind" | "dual" | "humiliate" | "demand" | "talk" | "release" | "kill" = act;
  let bindingNext: "none" | "bound" = binding; let statusNext: DungeonRecord["status"] = "alive";
  let tgKind: "violence" | "sexual" | "captivity" | null = null; let tgSeverity: 1 | 2 | 3 = 1; let tgLabel = ""; let eventLine = "";
  let released = false; let dead = false;

  if (act === "bind") {
    delta = { fear: 2, trust: -1 }; note = "你收紧绳索，把她的手腕牢牢缚住——她挣了一下，绳结纹丝不动，手背绷出青筋。"; stockLine = note; bindingNext = "bound";
    nextRs = tickPressure(applyRelationDelta(rs, delta, note, { at, kind: "dungeon" }).next, "deed");
    tgKind = "violence"; tgSeverity = 1; tgLabel = "在暗牢里遭捆绑压制"; eventLine = actor + "在暗牢里把" + name + "绑了起来。";
  } else if (act === "dual") {
    delta = { fear: 3, desire: 2, trust: -2, affection: -1 }; note = "你强行与她双修——她人被缚着，躲不开这份逼迫；身子先有了反应，眼圈却红了，咬紧的唇缝里漏出一声压不住的颤。"; stockLine = note;
    nextRs = tickPressure(applyRelationDelta(rs, delta, note, { at, kind: "dungeon" }).next, "deed");
    tgKind = "sexual"; tgSeverity = 3; tgLabel = "在暗牢里被强行双修取乐"; eventLine = actor + "在暗牢里强迫" + name + "双修。";
  } else if (act === "humiliate") {
    delta = { fear: 2, affection: -2, trust: -1, desire: 1 }; note = "你逼她跪在脚边，一句句羞辱落在她头上——她垂着眼，耳根烧红，指尖却把衣角攥得发白，没有求饶。"; stockLine = note;
    nextRs = tickPressure(applyRelationDelta(rs, delta, note, { at, kind: "dungeon" }).next, "deed");
    tgKind = "sexual"; tgSeverity = 2; tgLabel = "在暗牢里遭羞辱玩弄"; eventLine = actor + "在暗牢里羞辱了" + name + "。";
  } else if (act === "demand") {
    const complies = rs.axes.fear >= 45 || rs.axes.trust >= 55;
    if (complies) { delta = { fear: 1, trust: -1 }; note = "你开口索要，她沉默了一阵，终于照你说的低下头去——不是心甘，只是明白不依的后果更难挨。"; stockLine = "她指尖颤了颤，还是照做了。垂下的眼里没有情愿，只有把牙咬碎了的忍。"; }
    else { delta = { affection: -1, trust: -1 }; note = "你开口索要，她别过脸去，牙关咬得很紧，没有照做。"; stockLine = "她盯着你，眼里还燃着不肯熄的东西：「有本事，就一直这么关着我。」"; }
    nextRs = applyRelationDelta(rs, delta, note, { at, kind: "dungeon" }).next;
  } else if (act === "talk") {
    const said = text || "你坐下来，看着她的眼睛，慢慢开口。";
    const c = chatRelationDelta(rs, said); delta = c.delta; note = c.note + "（你说：" + said + "）";
    stockLine = c.note;
    nextRs = applyRelationDelta(rs, delta, note, { at, kind: "dungeon" }).next;
    nextRs = pushChat(nextRs, { at, role: "you", text: said });
  } else if (act === "release") {
    nextRs = releaseRelation(rs, at); released = true; statusNext = "released"; delta = { fear: -6 }; note = "你解开绳索，把她放出了暗牢。她扶着门框站稳，回头看了你一眼，才一步步走进外面的光里。"; stockLine = "她回头看你，神色复杂得说不清；门外有风，她终究没有留下。"; eventLine = actor + "把" + name + "放出暗牢，重获自由。";
  } else if (act === "kill") {
    dead = true; statusNext = "dead"; kind = "kill"; delta = {}; note = "你动了杀手。她的身子慢慢软下去，牢里再没有一点声音——这一次，没有回头路。"; stockLine = "她最后看了你一眼，眼里的光一点点暗下去。暗牢里从此只剩你一个人的呼吸。";
    const entry = { at, kind: "death", text: "你杀了" + name + "。这件事无法撤回。", deltas: {} };
    nextRs = { ...rs, dead: true, imprisoned: false, persuaded: false, history: [...rs.history, entry].slice(-8), updatedAt: at };
    tgKind = "violence"; tgSeverity = 3; tgLabel = "在暗牢里被杀死"; eventLine = actor + "在暗牢里杀了" + name + "。";
  }

  const nextSheets: Record<string, unknown> = { ...sheets, [name]: { ...(raw as AnySheet), relationState: nextRs, updatedAt: at } };
  let nextDungeon = registerImprisonment(cons.dungeon, name, rec?.intakeRound ?? round, at);
  nextDungeon = updateRec(nextDungeon, name, { binding: released || dead ? "none" : bindingNext, status: statusNext, lastAt: at, lastAct: act, lastLine: stockLine || note, ...(released && !dead ? { releasedAt: at } : {}), ...(dead ? { executionAt: at } : {}) });
  let nextTransgression: TransgressionState = cons.transgression; let nextBeliefs: BeliefState = cons.beliefs;
  let incident: TransgressionIncident | undefined; let newlyKnown: BeliefRecord[] = []; let transgressionAdded = false;
  if (tgKind && eventLine) {
    const affiliations = extractAffiliations(raw);
    const r = recordTransgression(nextTransgression, { kind: tgKind, severity: tgSeverity, actor, target: name, label: tgLabel, at, round, affiliations, id: "dungeon_" + act + "_" + name + "_r" + round + "_" + nextTransgression.incidents.length });
    nextTransgression = r.next; incident = r.incident; transgressionAdded = !r.duplicate;
    const seeded = seedBeliefs(nextBeliefs, { eventId: incident.id, actor, target: name, kind: tgKind, severity: tgSeverity, label: tgLabel, round }, { sheets: nextSheets, witnesses: [], relayOrigins: released ? [name] : [] });
    nextBeliefs = seeded.next; newlyKnown = seeded.newlyKnown;
  }
  if (released) {
    const event = { eventId: "release_" + name + "_r" + round + "_" + nextTransgression.incidents.length, actor, target: name, kind: "captivity" as const, severity: 2 as const, label: "被囚禁在暗牢后又遭放出", round };
    const seeded = seedBeliefs(nextBeliefs, event, { sheets: nextSheets, witnesses: [], relayOrigins: [name] });
    nextBeliefs = seeded.next; newlyKnown = [...newlyKnown, ...seeded.newlyKnown];
  }
  const dw: string[] = [];
  const labels: Record<string, string> = { affection: "好感", trust: "信任", desire: "情动", fear: "畏惧" };
  for (const k of ["affection", "trust", "desire", "fear"]) { const d = Number(delta[k as keyof RelationDelta] || 0); if (d) dw.push(labels[k] + (d > 0 ? " +" : " -") + Math.abs(d)); }
  return { ok: true, consequences: { ...cons, transgression: nextTransgression, beliefs: nextBeliefs, dungeon: nextDungeon }, sheets: nextSheets, relation: nextRs, disposition: dispositionOf(nextRs), changed: delta, deltaWords: dw, note, stockLine: stockLine || note, ...(eventLine ? { eventLine } : {}), ...(incident ? { incident } : {}), newlyKnown, transgressionAdded, released, dead };
}

/** 地牢内反应提示词：同一套结算之后只负责演，不准改结果。 */
export function buildDungeonReactionPrompt(input: { actor: string; name: string; act: DungeonAct; relation: RelationState; lastLine: string }): { system: string; user: string } {
  const def = DUNGEON_ACTION_DEFS.find((d) => d.id === input.act); const a = input.relation.axes; const disp = dispositionOf(input.relation);
  const system = "你是互动小说里的人物反应叙述者。只写被关在暗牢里的女子此刻的表情、身体细节、话语或沉默，80–130字；必须服从已结算的关系状态与动作结果，不能改写成败、不能让她突然心甘情愿或挣脱逃走。暗黑、压迫、官能均可，但不要替玩家做决定，不要输出数值、标题或解释。所有涉性人物均为成年人。";
  const user = ["暗牢之内。施动者：" + input.actor + "；被囚者：" + input.name, "动作：" + (def?.label || input.act) + "——" + input.lastLine, "她此刻的状态：" + DISPOSITION_LABELS[disp] + "；好感" + a.affection + " 信任" + a.trust + " 情动" + a.desire + " 畏惧" + a.fear + "；外界压力" + input.relation.pressure + "/100。", "只写她此刻的第一反应。"].join("\n");
  return { system, user };
}
export function cleanDungeonReaction(raw: string, fallback: string): string {
  const s = String(raw || "").replace(/```[\s\S]*?```/g, " ").replace(/^["「『]|["」』]$/g, "").replace(/\s+/g, " ").trim().slice(0, 220);
  return s || fallback;
}
