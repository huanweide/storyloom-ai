/**
 * encounter.ts —— 越界档位驱动的真实来袭（v3.83.0 · P0 收口）
 *
 * 不掷骰、不算概率：执法关注度跨进新档 → 排定下一主回合的来袭预警（存档可见）→
 * 到点由规则层确定性结算财物罚没 / 搜索压力上升 / 在押者被救走，写进同一本世界账。
 * 越界计数只增不减，因此每档只正式来一次；同档不刷无限追兵，升档才升级来袭。
 */
import { applyRelationDelta, type RelationState } from "./relation-state";
import { applyMoneyChanges } from "./currency";
import type { EconomyState } from "./economy";
import { markDungeonReleased, normalizeDungeonState, type DungeonState } from "./dungeon";
import { seedBeliefs, type BeliefState } from "./belief-propagation";
import { deriveWorldAttitude, type EncounterPressure, type TransgressionState } from "./transgression";

export type RaidTier = Exclude<EncounterPressure, "none">;
export const RAID_TIERS: readonly RaidTier[] = ["scouts", "trackers", "enforcers", "manhunt"];
export interface EncounterTierInfo {
  tier: RaidTier; label: string; title: string; lead: number; warning: string; arrival: string;
  effectHint: string; fineCap: number; pressureBonus: number; rescue: "none" | "one" | "all";
}
export const ENCOUNTER_INFO: Record<RaidTier, EncounterTierInfo> = {
  scouts: { tier: "scouts", label: "探子盯梢", title: "暗处的眼睛", lead: 1,
    warning: "已经有人缀上你的行踪。下一主回合会来盯梢。",
    arrival: "盯梢的探子缀上了你：你停，他也停；你走，他隔街跟着。",
    effectHint: "不拿人、不罚钱；在押者的搜索压力上升。", fineCap: 0, pressureBonus: 10, rescue: "none" },
  trackers: { tier: "trackers", label: "追查者登门", title: "叩门问话", lead: 1,
    warning: "追查者已经摸到附近。下一主回合会登门盘查。",
    arrival: "追查者登门盘查，问遍了你的去处与近来见过的人。",
    effectHint: "不拿人、不罚钱；在押者的搜索压力明显上升。", fineCap: 0, pressureBonus: 18, rescue: "none" },
  enforcers: { tier: "enforcers", label: "拿人者破门", title: "破门拿人", lead: 1,
    warning: "拿人者已锁定这处藏身地。下一主回合会破门拿人。",
    arrival: "拿人者破门而入：他们搜走能带走的钱财，又径直走向暗门后面。",
    effectHint: "从你的钱包罚没至多 30 主币（余额不足则取现有余额），并救走一名在押者（搜索压力最高者优先）。", fineCap: 30, pressureBonus: 22, rescue: "one" },
  manhunt: { tier: "manhunt", label: "围捕收网", title: "围捕收网", lead: 1,
    warning: "围捕队已经封锁坊市。下一主回合会挨户搜到这里。",
    arrival: "围捕队封了街巷，一路搜到藏着暗门的这处地方。",
    effectHint: "从你的钱包罚没至多 60 主币（余额不足则取现有余额），并救走全部在押者。", fineCap: 60, pressureBonus: 30, rescue: "all" },
};
export const ENCOUNTER_HISTORY_CAP = 40;
export interface PendingEncounter { tier: RaidTier; announcedRound: number; arrivesRound: number; }
export interface EncounterEffects { coinsTaken: number; currency: string; rescued: string[]; pressureRaised: string[]; }
export interface EncounterRecord {
  id: string; tier: RaidTier; arrivedRound: number; title: string; lines: string[]; effects: EncounterEffects;
}
export interface EncounterState { highestTier: EncounterPressure; pending?: PendingEncounter; history: EncounterRecord[]; }
export function emptyEncounterState(): EncounterState { return { highestTier: "none", history: [] }; }
export function raidRank(tier: unknown): number { return (RAID_TIERS as readonly string[]).indexOf(String(tier)) + 1; }
export function isRaidTier(v: unknown): v is RaidTier { return (RAID_TIERS as readonly string[]).includes(String(v)); }
function int(v: unknown, min: number, max: number): number { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : min; }
function txt(v: unknown, max: number): string { return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max); }
function tierName(rank: number): EncounterPressure { return rank <= 0 ? "none" : RAID_TIERS[Math.min(rank, RAID_TIERS.length) - 1]; }
export function normalizeEncounterState(raw: unknown): EncounterState {
  if (!raw || typeof raw !== "object") return emptyEncounterState();
  const o = raw as Record<string, unknown>;
  const history: EncounterRecord[] = [];
  for (const x of Array.isArray(o.history) ? o.history.slice(-ENCOUNTER_HISTORY_CAP * 2) : []) {
    if (!x || typeof x !== "object") continue; const r = x as Record<string, unknown>; if (!isRaidTier(r.tier)) continue;
    const lines = Array.isArray(r.lines) ? r.lines.map((z) => txt(z, 260)).filter(Boolean).slice(0, 8) : []; if (!lines.length) continue;
    const fx = (r.effects && typeof r.effects === "object" ? r.effects : {}) as Record<string, unknown>;
    const strList = (v: unknown) => Array.from(new Set((Array.isArray(v) ? v : []).map((z) => txt(z, 60)).filter(Boolean))).slice(0, 30);
    history.push({ id: txt(r.id, 100) || "enc_" + r.tier + "_r" + int(r.arrivedRound, 0, 1e8), tier: r.tier, arrivedRound: int(r.arrivedRound, 0, 1e8), title: txt(r.title, 60) || ENCOUNTER_INFO[r.tier].title, lines,
      effects: { coinsTaken: int(fx.coinsTaken, 0, 1e8), currency: txt(fx.currency, 20) || "灵石", rescued: strList(fx.rescued), pressureRaised: strList(fx.pressureRaised) } });
  }
  const trimmed = history.slice(-ENCOUNTER_HISTORY_CAP);
  let highestRank = Math.max(0, raidRank(o.highestTier), ...trimmed.map((r) => raidRank(r.tier)));
  let pending: PendingEncounter | undefined;
  if (o.pending && typeof o.pending === "object") {
    const p = o.pending as Record<string, unknown>;
    if (isRaidTier(p.tier)) {
      const arrivesRound = int(p.arrivesRound, 0, 1e8); const announcedRound = int(p.announcedRound, 0, arrivesRound);
      pending = { tier: p.tier, announcedRound, arrivesRound }; highestRank = Math.max(highestRank, raidRank(p.tier));
    }
  }
  return { highestTier: tierName(highestRank), ...(pending ? { pending } : {}), history: trimmed };
}

export interface EncounterEvent { line: string; who: string[]; kind: "witness" | "help"; }
export interface EncounterSettlement {
  state: EncounterState; beliefs: BeliefState; sheets: Record<string, unknown>; economy: EconomyState;
  changedSheets: boolean; changedEconomy: boolean; changedBeliefs: boolean;
  /** 本次调用新排定的预警（或升级后的预警） */ announced?: PendingEncounter;
  /** 本次调用真正到点执行的来袭 */ arrived?: EncounterRecord;
  lines: string[]; events: EncounterEvent[];
}
type AnySheet = Record<string, unknown>;
function relationOf(raw: unknown): RelationState | null { if (!raw || typeof raw !== "object") return null; const rs = (raw as AnySheet).relationState as RelationState | undefined; return rs && typeof rs === "object" && rs.axes ? rs : null; }
function clampP(n: unknown): number { const x = Number(n); return Number.isFinite(x) ? Math.max(0, Math.min(100, Math.round(x))) : 0; }

export function advanceEncounters(input: { state: EncounterState | undefined; transgression: TransgressionState; beliefs: BeliefState; round: number; actor: string; economy: EconomyState; sheets: Record<string, unknown> | null | undefined; at?: string; }): EncounterSettlement {
  const at = String(input.at || new Date().toISOString()).slice(0, 40);
  const round = Math.max(0, Math.round(Number(input.round) || 0));
  const actor = txt(input.actor, 40) || "主角";
  const base = normalizeEncounterState(input.state);
  let sheetsOut: Record<string, unknown> = input.sheets && typeof input.sheets === "object" ? input.sheets : {};
  let economy = input.economy; let beliefs = input.beliefs;
  let changedSheets = false, changedEconomy = false, changedBeliefs = false;
  const no = (): EncounterSettlement => ({ state: base, beliefs, sheets: sheetsOut, economy, changedSheets: false, changedEconomy: false, changedBeliefs: false, lines: [], events: [] });
  const attitude = deriveWorldAttitude(input.transgression);
  const desired = attitude.encounter; if (desired === "none") return no();
  let highestRank = raidRank(base.highestTier);
  let pending: PendingEncounter | undefined = base.pending ? { ...base.pending } : undefined;
  let announced: PendingEncounter | undefined;
  const desiredRank = raidRank(desired);
  // 跨进未安排过的新档：安排下一主回合。只升不降；相同档不重复排。
  if (desiredRank > highestRank) {
    highestRank = desiredRank;
    const info = ENCOUNTER_INFO[desired];
    const upgraded = !!pending && desiredRank > raidRank(pending.tier);
    if (!pending || upgraded) {
      pending = { tier: desired, announcedRound: round, arrivesRound: round + info.lead }; announced = { ...pending };
    }
  }
  const state: EncounterState = { highestTier: tierName(highestRank), ...(pending ? { pending } : {}), history: [...base.history] };
  if (!pending || round < pending.arrivesRound) {
    const out = no(); out.state = state; return { ...out, ...(announced ? { announced: { ...announced } } : {}), lines: announced ? [ENCOUNTER_INFO[announced.tier].warning] : [] };
  }
  // 到点了：真实来袭，立即结算。
  const info = ENCOUNTER_INFO[pending.tier];
  const lines: string[] = [info.arrival]; const events: EncounterEvent[] = [{ line: info.arrival, who: [actor], kind: "witness" }];
  const raised: string[] = [];
  // 找出所有在押者，按搜索压力从高到低（并列按姓名稳定排序）确定救援优先级。
  const captives = Object.keys(sheetsOut).map((name) => { const rs = relationOf(sheetsOut[name]); return rs && rs.imprisoned && !rs.dead ? { name, rs } : null; }).filter((x): x is { name: string; rs: RelationState } => !!x);
  // 搜索压力：除被救走者外，余下在押者的压力都因这次到来而上升。
  for (const c of captives) {
    const raw = sheetsOut[c.name] as AnySheet; const nextPressure = clampP(c.rs.pressure + info.pressureBonus);
    if (nextPressure === c.rs.pressure) continue;
    const entry = { at, kind: "search", text: info.arrival.slice(0, 120), deltas: {} };
    const nextRs: RelationState = { ...c.rs, pressure: nextPressure, history: [...c.rs.history, entry].slice(-8), updatedAt: at };
    sheetsOut = { ...sheetsOut, [c.name]: { ...raw, relationState: nextRs, updatedAt: at } }; changedSheets = true; raised.push(c.name);
  }
  // 财物罚没：不足额时只取现有余额，绝不透支。
  let coinsTaken = 0; const currency = economy.wallet.currency || "灵石";
  if (info.fineCap > 0) {
    const balance = Math.max(0, Math.trunc(Number(economy.wallet?.amount) || 0)); const take = Math.min(balance, info.fineCap);
    if (take > 0) {
      const got = applyMoneyChanges(economy.wallet, [{ who: actor, delta: -take, reason: info.tier === "manhunt" ? "围捕队罚没的钱财" : "拿人者抄走的罚金" }], actor);
      if (got.accepted.length === 1) { economy = { ...economy, wallet: got.next }; changedEconomy = true; coinsTaken = take; lines.push("他们抄走了 " + take + " " + currency + "。"); }
    }
  }
  // 拿人：enforcers 带走搜索压力最高的一人；manhunt 带走全部。
  const ranked = [...captives].sort((a, b) => b.rs.pressure - a.rs.pressure || a.name.localeCompare(b.name, "zh-CN"));
  const targets = info.rescue === "all" ? ranked.map((c) => c.name) : info.rescue === "one" ? ranked.slice(0, 1).map((c) => c.name) : [];
  const rescued: string[] = []; const raider = info.tier === "manhunt" ? "围捕队" : "拿人者";
  for (const name of targets) {
    const raw = sheetsOut[name]; if (!raw || typeof raw !== "object") continue; const rs = relationOf(raw); if (!rs || !rs.imprisoned || rs.dead) continue;
    const note = info.tier === "manhunt" ? "围捕队搜到这里，把牢门撬开，将她带了出去。" : "拿人者破门而入，循着暗门将她从牢里带了出去。";
    const applied = applyRelationDelta(rs, { fear: -8 }, note, { at, kind: "rescue" });
    const nextRs: RelationState = { ...applied.next, imprisoned: false, pressure: 0, updatedAt: at };
    sheetsOut = { ...sheetsOut, [name]: { ...(raw as AnySheet), relationState: nextRs, updatedAt: at } }; changedSheets = true;
    const ev = { eventId: "raid_rescue_" + name + "_r" + round + "_" + info.tier, actor: raider, target: name, kind: "captivity" as const, severity: 2 as const, label: "被" + raider + "从暗牢里救出，重获自由", round };
    const seeded = seedBeliefs(beliefs, ev, { sheets: sheetsOut, witnesses: [], relayOrigins: [name] });
    if (seeded.newlyKnown.length || seeded.scheduled.length) { beliefs = seeded.next; changedBeliefs = true; }
    rescued.push(name); lines.push(name + "被" + raider + "从暗牢里带了出去，重获自由。"); events.push({ line: raider + "从暗牢里救出了" + name + "。", who: [name, actor], kind: "help" });
  }
  const arrived: EncounterRecord = { id: "enc_" + info.tier + "_r" + round, tier: info.tier, arrivedRound: round, title: info.title, lines, effects: { coinsTaken, currency, rescued, pressureRaised: raised } };
  delete state.pending; state.history = [...state.history, arrived].slice(-ENCOUNTER_HISTORY_CAP);
  return { state, beliefs, sheets: sheetsOut, economy, changedSheets, changedEconomy, changedBeliefs, arrived, lines, events };
}

/** 把已被来袭救走的人同步进地牢附属账（sheets 是唯一在押事实，记录只跟随）。 */
export function markRaidRescued(dungeon: DungeonState | undefined, names: string[], at: string): DungeonState {
  if (!names.length) return normalizeDungeonState(dungeon); let d = normalizeDungeonState(dungeon);
  for (const name of names) { const text = "牢门被外来的人打开了；她离开了暗牢。"; d = markDungeonReleased(d, name, at, text); d = { records: d.records.map((r) => r.name === name ? { ...r, status: "rescued" as const, lastAct: undefined, binding: "none" as const, releasedAt: at, lastLine: text } : r) }; }
  return d;
}

export function buildEncounterBoard(state: EncounterState | undefined): string {
  const s = normalizeEncounterState(state); if (!s.pending && !s.history.length) return "";
  const lines: string[] = ["===已排定的来袭（规则层事实，不是概率提示）==="];
  if (s.pending) { const i = ENCOUNTER_INFO[s.pending.tier]; lines.push("- 已逼近：" + i.label + "。预警于第 " + s.pending.announcedRound + " 轮发出，第 " + s.pending.arrivesRound + " 轮主回合结算到来。" + i.warning); }
  for (const r of s.history.slice(-3)) { lines.push("- 已发生 · 第 " + r.arrivedRound + " 轮 · " + r.title + "：" + r.lines.join(" ") + (r.effects.rescued.length ? " 被救走：" + r.effects.rescued.join("、") + "。" : "")); }
  lines.push("硬约束：已排定的来袭必须按轮次兑现，已发生的结果不得撤回；正文只演后果，不临时另编追兵、不替玩家支付罚没、不把被救走的人写回牢里。");
  return lines.join("\n");
}
