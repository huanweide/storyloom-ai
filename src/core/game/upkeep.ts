/**
 * upkeep.ts —— 暗牢看守开销的真实结算（v3.83.0 · P0 收口）
 *
 * 每个在押者每过一个完整主回合，要吃掉 1 份主角可动用的口粮、花掉 5 单位钱包主币。
 * 两样必须同时够；不够就整笔不扣、记一次缺供。连续两次缺供，她会趁看守松懈逃走。
 * 主币只经 applyMoneyChanges；口粮只从 GameState.items 主角可动用的食物里扣，不碰药草、
 * 不碰别人的寄存物。没有各角色独立仓库，所以钱包是主角的钱包（与行商/地牢界面一致）。
 */
import { applyMoneyChanges, type MoneyState } from "./currency";
import type { EconomyState } from "./economy";
import { applyRelationDelta, type RelationState } from "./relation-state";
import { markDungeonReleased, normalizeDungeonState, type DungeonState } from "./dungeon";
import { seedBeliefs, type BeliefState } from "./belief-propagation";
import { normalizeTransgressionState, type TransgressionState } from "./transgression";
import type { EncounterState } from "./encounter";
import type { ConsequenceState } from "./consequence-state";

export const UPKEEP_RULES = Object.freeze({ food: 1, coins: 5, missLimit: 2 });
export const UPKEEP_OUTCOME_LABELS = { fed: "已供养", missing: "缺供", escaped: "已逃走" } as const;
export type UpkeepOutcome = keyof typeof UPKEEP_OUTCOME_LABELS;
export interface UpkeepLedgerEntry { name: string; round: number; at: string; outcome: UpkeepOutcome; foodPaid: boolean; coinsPaid: number; missStreak: number; line: string; }
export interface UpkeepRecord { name: string; missStreak: number; lastRound: number; lastOutcome: UpkeepOutcome; lastLine: string; }
export interface UpkeepState { records: UpkeepRecord[]; ledger: UpkeepLedgerEntry[]; }
export function emptyUpkeepState(): UpkeepState { return { records: [], ledger: [] }; }
const OUTCOMES = ["fed", "missing", "escaped"] as const;
function int(v: unknown, min: number, max: number): number { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : min; }
function txt(v: unknown, max: number): string { return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max); }
function outcome(v: unknown): UpkeepOutcome { return (OUTCOMES as readonly string[]).includes(String(v)) ? v as UpkeepOutcome : "fed"; }
export function normalizeUpkeepState(raw: unknown): UpkeepState {
  if (!raw || typeof raw !== "object") return emptyUpkeepState();
  const o = raw as Record<string, unknown>;
  const byName = new Map<string, UpkeepRecord>();
  for (const x of Array.isArray(o.records) ? o.records.slice(-80) : []) {
    if (!x || typeof x !== "object") continue; const r = x as Record<string, unknown>; const name = txt(r.name, 60); if (!name) continue;
    byName.set(name, { name, missStreak: int(r.missStreak, 0, 9), lastRound: int(r.lastRound, 0, 1e8), lastOutcome: outcome(r.lastOutcome), lastLine: txt(r.lastLine, 240) });
  }
  const ledger: UpkeepLedgerEntry[] = [];
  for (const x of Array.isArray(o.ledger) ? o.ledger.slice(-30) : []) {
    if (!x || typeof x !== "object") continue; const r = x as Record<string, unknown>; const name = txt(r.name, 60); if (!name) continue;
    ledger.push({ name, round: int(r.round, 0, 1e8), at: txt(r.at, 40), outcome: outcome(r.outcome), foodPaid: r.foodPaid === true, coinsPaid: int(r.coinsPaid, 0, 1e8), missStreak: int(r.missStreak, 0, 9), line: txt(r.line, 240) });
  }
  return { records: Array.from(byName.values()), ledger: ledger.slice(-30) };
}

/** 只认可当口粮的普通食物；名字须明确像吃食，丹药/药草/材料/任务品不算。允许「干粮×N」这类带数量的堆叠名。 */
const RATION_NAME = /干粮|口粮|军粮|行粮|肉干|干肉|腊肉|腌肉|鱼干|炊饼|烧饼|大饼|煎饼|麦饼|面饼|锅盔|馒头|窝头|包子|米饭|米粥|灵米|稻米|粟米|小米|干果|野果|灵果|蜜饯|糕点|(?:^|[^的])粮(?:食|袋|包|饼)?(?:$|[×xX*（(\s])/;
export function isRationName(name: unknown): boolean { const s = txt(name, 80); return !!s && !/丹药|灵丹|毒|药草|草药|种子|钥匙|图纸|令|丹方|苗|植/.test(s) && RATION_NAME.test(s); }
function ownedByPlayer(owner: unknown, actor: string): boolean { return !owner || owner === actor || owner === "主角"; }
function itemName(x: unknown): string { return x && typeof x === "object" ? txt((x as Record<string, unknown>).name, 80) : ""; }
/** 找到主角可动用的第一份口粮（按背包顺序，确定性）。 */
export function findRationIndex(items: unknown[], actor: string): number {
  if (!Array.isArray(items)) return -1;
  return items.findIndex((x) => { if (!x || typeof x !== "object") return false; const o = x as Record<string, unknown>; return typeof o.quantity === "number" && o.quantity > 0 && ownedByPlayer(o.owner, actor) && o.hidden !== true && isRationName(o.name); });
}

export interface UpkeepEvent { line: string; who: string[]; kind: "witness" | "move" | "help"; }
export interface UpkeepSettlement {
  consequences: ConsequenceState; sheets: Record<string, unknown>; items: unknown[]; economy: EconomyState;
  changedSheets: boolean; changedItems: boolean; changedEconomy: boolean; chargedPeople: number;
  entries: UpkeepLedgerEntry[]; lines: string[]; events: UpkeepEvent[];
}
export function settleDungeonUpkeep(input: {
  consequences: ConsequenceState; sheets: Record<string, unknown> | null | undefined; items: unknown[] | null | undefined; economy: EconomyState;
  actor: string; round: number; at?: string;
}): UpkeepSettlement {
  const at = String(input.at || new Date().toISOString()).slice(0, 40);
  const round = Math.max(0, Math.round(Number(input.round) || 0));
  const actor = txt(input.actor, 40) || "主角";
  const base = input.consequences;
  const transgression: TransgressionState = normalizeTransgressionState(base.transgression);
  const beliefs: BeliefState = base.beliefs; // 由调用方传入已归一账；本函数只在其上追加。
  const enc: EncounterState | undefined = base.encounters;
  let dungeon: DungeonState = normalizeDungeonState(base.dungeon);
  const upkeep = normalizeUpkeepState(base.upkeep);
  const sheetsIn = input.sheets && typeof input.sheets === "object" ? input.sheets : {};
  let sheets = sheetsIn;
  let items = Array.isArray(input.items) ? [...input.items] : [];
  let economy = input.economy;
  let changedSheets = false, changedItems = false, changedEconomy = false;
  let nextBeliefs = beliefs;
  const entries: UpkeepLedgerEntry[] = []; const lines: string[] = []; const events: UpkeepEvent[] = [];
  const records = [...upkeep.records];
  const writable = (name: string): { raw: Record<string, unknown>; rs: RelationState } | null => {
    const raw = sheets[name]; if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>; const rs = r.relationState as RelationState | undefined;
    return rs && typeof rs === "object" && rs.axes ? { raw: r, rs } : null;
  };
  const dueNames = Object.keys(sheets).filter((name) => {
    const w = writable(name); if (!w || !w.rs.imprisoned || w.rs.dead) return false;
    const rec = dungeon.records.find((r) => r.name === name); const intake = rec?.intakeRound ?? (Number(w.rs.imprisonedAt) || 0);
    return intake < round; // 入牢当轮不收；从下一个完整主回合开始收。
  }).sort();
  let chargedPeople = 0;
  for (const name of dueNames) {
    const w = writable(name); if (!w || !w.rs.imprisoned || w.rs.dead) continue;
    const old = records.find((r) => r.name === name);
    if (old && old.lastRound === round) continue; // 同一主回合重放不重复扣款。
    const consecutive = !!old && old.lastRound === round - 1 && old.lastOutcome !== "escaped";
    let streak = consecutive && old ? old.missStreak : 0;
    const rationAt = findRationIndex(items, actor);
    const coin = UPKEEP_RULES.coins;
    const canPayCoin = Math.max(0, Math.trunc(Number(economy.wallet?.amount) || 0)) >= coin;
    const canPayFood = rationAt >= 0;
    if (canPayFood && canPayCoin) {
      const got = applyMoneyChanges(economy.wallet, [{ who: actor, delta: -coin, reason: "暗牢看守开销" }], actor);
      if (got.accepted.length === 1) {
        economy = { ...economy, wallet: got.next }; changedEconomy = true;
        const it = items[rationAt] && typeof items[rationAt] === "object" ? items[rationAt] as Record<string, unknown> : null;
        if (it) { const q = Math.max(1, Math.trunc(Number(it.quantity) || 1)); if (q <= 1) items.splice(rationAt, 1); else items[rationAt] = { ...it, quantity: q - 1 }; changedItems = true; }
        streak = 0; chargedPeople += 1;
        const line = "第" + round + "轮：" + name + "的看守开销已付——1 份口粮、" + coin + " " + economy.wallet.currency + "。";
        entries.push({ name, round, at, outcome: "fed", foodPaid: true, coinsPaid: coin, missStreak: 0, line });
        const idx = records.findIndex((r) => r.name === name); const rec: UpkeepRecord = { name, missStreak: 0, lastRound: round, lastOutcome: "fed", lastLine: line };
        if (idx >= 0) records[idx] = rec; else records.push(rec);
        continue;
      }
    }
    streak += 1;
    if (streak < UPKEEP_RULES.missLimit) {
      const missing = [canPayFood ? "" : "1 份口粮", canPayCoin ? "" : coin + " " + economy.wallet.currency].filter(Boolean).join("与");
      const line = "第" + round + "轮：" + name + "的看守开销没凑齐（缺" + missing + "），本轮未扣任何物资；再缺一轮，她会趁看守松懈逃走。";
      entries.push({ name, round, at, outcome: "missing", foodPaid: false, coinsPaid: 0, missStreak: streak, line });
      const idx = records.findIndex((r) => r.name === name); const rec: UpkeepRecord = { name, missStreak: streak, lastRound: round, lastOutcome: "missing", lastLine: line };
      if (idx >= 0) records[idx] = rec; else records.push(rec);
      continue;
    }
    // 连续两轮没凑齐：她趁夜逃了。不伪造「你放走」，不改关系史的 release 文案。
    const note = "连着两轮缺粮少钱，看守松懈下来；她挣开松动的束缚，趁夜逃出了暗牢。";
    const applied = applyRelationDelta(w.rs, { fear: -5, trust: -4 }, note, { at, kind: "escape" });
    const nextRs: RelationState = { ...applied.next, imprisoned: false, pressure: 0, updatedAt: at };
    sheets = { ...sheets, [name]: { ...w.raw, relationState: nextRs, updatedAt: at } }; changedSheets = true;
    dungeon = markDungeonReleased(dungeon, name, at, note);
    dungeon = { records: dungeon.records.map((r) => r.name === name ? { ...r, status: "escaped" as const, lastAct: undefined, binding: "none" as const, releasedAt: at } : r) };
    const eventId = "upkeep_escape_" + name + "_r" + round;
    const seeded = seedBeliefs(nextBeliefs, { eventId, actor: txt(actor, 60) || "主角", kind: "captivity", severity: 2, label: "被关在暗牢，后趁看守松懈逃了出去", target: name, round }, { sheets, witnesses: [], relayOrigins: [name] });
    nextBeliefs = seeded.next;
    const line = "第" + round + "轮：" + name + "因连续缺供，趁看守松懈逃出了暗牢；搜索压力归零，她重新获得了自由。";
    entries.push({ name, round, at, outcome: "escaped", foodPaid: false, coinsPaid: 0, missStreak: streak, line });
    const idx = records.findIndex((r) => r.name === name); if (idx >= 0) records.splice(idx, 1);
    lines.push(line); events.push({ line: name + "趁看守松懈逃出了暗牢。", who: [name, actor], kind: "move" });
  }
  const stillIn = new Set<string>();
  for (const [name, raw] of Object.entries(sheets)) { const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>).relationState as RelationState | undefined : undefined; if (r?.imprisoned && !r.dead) stillIn.add(name); }
  const nextUpkeep: UpkeepState = { records: records.filter((r) => stillIn.has(r.name)).slice(-80), ledger: [...upkeep.ledger, ...entries].slice(-30) };
  const nextCons: ConsequenceState = { transgression, beliefs: nextBeliefs, dungeon, encounters: enc || base.encounters, upkeep: nextUpkeep };
  return { consequences: nextCons, sheets, items, economy, changedSheets, changedItems, changedEconomy, chargedPeople, entries, lines, events };
}

/** 主叙事用：缺供正在发生的事实 + 最近一次结算，不泄露未发生的结局。 */
export function buildUpkeepBoard(state: UpkeepState | undefined): string {
  const s = normalizeUpkeepState(state); const active = s.records.filter((r) => r.missStreak > 0);
  if (!active.length) return "";
  return ["===暗牢看守（规则层已结算）===", ...active.map((r) => "- " + r.lastLine), "只可按已发生的事实叙述：缺供一轮者仍被关着；已逃走者不在牢中、搜索压力归零。不得把逃走写成放走或再次抓回。"].join("\n");
}
