import {cardRealm} from "./combat";
/**
 * battle-profile.ts —— 主链路战斗的入场战力与数值硬闸（2026-12-31 用户令）
 *
 * 四件事，全部对着 route.ts 的实锚点：
 *   ① 本事/武器效果真实体现 —— gearBonuses/effectOf 的数值进入场档案，prompt 带战力卡；
 *      兵刃/本事的加成不再只是名字出现在战录里，而是真的改 maxHp / 伤害上限。
 *   ② 气血分级无反杀 —— maxHp 按境界梯度（battleStats → realmVitalsBonus：
 *      神君 +120 / 合体 +80 / 金丹 +48 / 筑基 +24 / 炼气 +0）；
 *      伤害乘区走 combat.ts 的 crush/edge/even 档差——**贵的那层不当裁判**：
 *      模型给多少 damage 都先乘档差再收上限，境界压制是数值闸不是文字请求。
 *   ③ 状态变化 —— 重伤入场血量一折（×0.1）、带伤 ×0.7；中毒 = 每轮 dot，
 *      每轮结算前扣血并在战录 events 记「毒发」；战斗中命中带 毒/蛊/瘴 的招也会挂 dot。
 *   ④ 装备兼容 —— 未装备（equipped=false）/损坏（damaged）/耐久归零的装备一律不生效
 *      （gearBonuses 已实现过滤，此处统一入口）；入场穿着与数值写进战力卡给推演器。
 *
 * 纪律（沿 combat.ts）：境界名是作者起的名，**判不出体系就不约束**（mul=1 原样放行），
 * 宁可自由演，也不拿一张错误的表锁死叙事。
 */
import { bodyState } from "./body-state";
import { battleStats, gearBonuses, effectOf } from "./study-loadout";
import { combatConstraint, parseRealm } from "./combat";
import { artTierOf, restRecovery } from "./artifact-tier";

/** 入场持续状态：挂进 BattleRecord.ailments，每轮结算前 tick */
export interface BattleAilment {
  kind: "poison" | "bleed" | "curse";
  label: string;
  /** 每轮扣的气血（入场时按 maxHp 比例折算成固定值） */
  perRound: number;
  source?: string;
}

type Sheet = Record<string, any>;

/* ── 伤势折损（③a：重伤=一折）──
   先剥否定/痊愈子句再判——「并无负伤」「伤势已愈」不该触发折损（第六批盲审 F1）。 */
function stripNegations(raw: string): string {
  return raw
    .replace(/[^。；;！!]*并无[^。；;！!]*[伤损][^。；;！!]*/g, "。")
    .replace(/[^。；;！!]*(没有|不曾|未曾|并无|并无大碍)[^。；;！!]*[伤损毒蛊瘴][^。；;！!]*/g, "。")
    .replace(/[^。；;！!]*伤势已愈[^。；;！!]*/g, "。")
    .replace(/[^。；;！!]*已解[^。；;！!]*/g, "。")
    .replace(/[^。；;！!]*痊愈[^。；;！!]*/g, "。");
}

export function injuryFactorOf(sheet: Sheet | undefined | null): number {
  const raw = stripNegations([
    String(sheet?.status?.injury || ""),
    String(sheet?.injury || ""),
    Array.isArray(sheet?.statusList) ? sheet.statusList.map(String).join("；") : "",
  ].join("；"));
  if (!raw) return 1;
  if (/重伤|濒死|命悬|奄奄|残血|气若游丝/.test(raw)) return 0.1;
  if (/轻伤|擦伤|带伤|伤势|负伤|受伤|内伤|外伤|余伤/.test(raw)) return 0.7;
  return 1;
}

/* ── 入场 maxHp：境界梯度 + 装备 + 伤势折损（②③）──
   battleStats 的 hp = 100 + armor + gear.hp + realm.hp + supreme；
   认不出的境界 realmVitalsBonus 给 0 → 回 100 基线，所有世界观不崩。 */
export function battleMaxHp(sheet: Sheet | undefined | null, bag: unknown[] = []): number {
  const base = battleStats(sheet || {}, bag as any).hp;
  const hp = Math.round(base * injuryFactorOf(sheet));
  return Math.max(12, hp);
}

/** 跨境压制在最终伤害生效，同境优势最多两成。 */
export interface BattleDamageRule {
  mul: number;
  /** 这一招的伤害上限（档差越大上限差越远） */
  cap: number;
  /** 命名档位（写进战力卡给推演器看） */
  band: "crush" | "edge" | "even";
  /** true = 我方被压制 */
  suppressed: boolean;
  /** false = 任一边境界认不出，不约束 */
  bounded: boolean;
}

export function battleDamageRule(
  mineRealm?: string | null,
  theirsRealm?: string | null,
): BattleDamageRule {
  const c = combatConstraint({ mine: mineRealm || null, theirs: theirsRealm || null });
  if (!c) return { mul: 1, cap: 35, band: "even", suppressed: false, bounded: false };
  const a = parseRealm(mineRealm);
  const b = parseRealm(theirsRealm);
  const iLose = (a.rank ?? 0) < (b.rank ?? 0) || (a.rank === b.rank && a.level < b.level);
  if (c.band === "crush") {
    return iLose
      ? { mul: 0.22, cap: 6, band: "crush", suppressed: true, bounded: true }
      : { mul: 2.2, cap: 80, band: "crush", suppressed: false, bounded: true };
  }
  const delta=Math.min(0.2,Math.abs(a.level-b.level)*0.04);
  return {mul:1+(iLose?-delta:delta),cap:35,band:c.band,suppressed:iLose,bounded:true};
}

/**
 * 逐招交手的境界威压修正（取消写死的 6/58/80 硬封顶，回归真实攻防、装备、免伤道具、反伤技能的自然博弈）：
 * - 平时跨大境界只做温和威压（弱打强 0.65 / 强打弱 1.35），不锁死上限；
 * - 绝招（ultimate=true）无视境界威压折损，全额释放真实威力。
 */
export function realmHit(raw:number, mine:string, theirs:string, opts?: { ultimate?: boolean }) {
  if(raw<=0)return 0;
  const rule=battleDamageRule(mine,theirs);
  if (!rule.bounded) return Math.max(1, Math.round(raw));
  if (opts?.ultimate) {
    const mul = rule.suppressed ? 1 : Math.min(1.5, rule.mul);
    return Math.max(1, Math.round(raw * mul));
  }
  const mul = rule.band === "crush" ? (rule.suppressed ? 0.65 : 1.35) : rule.mul;
  return Math.max(1, Math.round(raw * mul));
}

/* ── 入场持续状态（③a：毒/蛊/瘴 = 每轮 dot）──
   来源：角色卡 status / statusList 的文字（作者写的），不编造。 */
export function ailmentsOf(sheet: Sheet | undefined | null, maxHp: number): BattleAilment[] {
  const s = sheet || {};
  const raw = stripNegations([
    String(s.status?.poison || ""),
    String(s.poison || ""),
    Array.isArray(s.statusList) ? s.statusList.map(String).join("；") : "",
    String(s.status?.note || ""),
  ].join("；"));
  const out: BattleAilment[] = [];
  if (bodyState(s).poisoned || /蛊|瘴/.test(raw)) {
    out.push({
      kind: "poison",
      label: "毒缠身",
      perRound: Math.max(1, Math.round(maxHp * 0.08)),
      source: "入场状态",
    });
  }
  if (/流血不止|血流|创口不敛/.test(raw)) {
    out.push({
      kind: "bleed",
      label: "血流不止",
      perRound: Math.max(1, Math.round(maxHp * 0.05)),
      source: "入场状态",
    });
  }
  return out;
}

/* ── 战斗中挂状态：命中带 毒/蛊/瘴 的招 → 目标每轮掉血（①本事效果真实体现）──
   同样剥否定子句：「以毒攻毒，毒已解」不挂 dot（第六批盲审 F1）。 */
export function ailmentFromMove(moveText: string, moveName: string, targetMaxHp: number): BattleAilment | null {
  const s = stripNegations(`${moveText}${moveName}`);
  if (!/毒|蛊|瘴/.test(s)) return null;
  return {
    kind: "poison",
    label: `${moveName.slice(0, 14)}之毒`,
    perRound: Math.max(1, Math.round(targetMaxHp * 0.06)),
    source: "战斗命中",
  };
}

/* ── 每轮结算前 tick：毒发/血流扣血，战录 events 记账 ── */
export function applyAilmentTick(
  battle: { hp: Record<string, number>; maxHp: Record<string, number>; ailments?: Record<string, BattleAilment[]>; left: string[]; right: string[] },
): string[] {
  const events: string[] = [];
  const book = battle.ailments || {};
  for (const name of [...battle.left, ...battle.right]) {
    const list = book[name];
    if (!Array.isArray(list) || !list.length) continue;
    if ((battle.hp[name] ?? 0) <= 0) continue;
    const total = list.reduce((sum, a) => sum + Math.max(0, Math.round(Number(a.perRound) || 0)), 0);
    if (total <= 0) continue;
    const max = battle.maxHp[name] ?? 100;
    const next = Math.max(1, (battle.hp[name] ?? max) - total);
    battle.hp[name] = next;
    const labels = list.map((a) => a.label).join("、");
    const verb = list.some((a) => a.kind === "poison") ? "毒发" : list.some((a) => a.kind === "bleed") ? "血流不止" : "旧伤发作";
    events.push(`${name}${verb}（${labels}），气血 -${total}`);
  }
  return events;
}

/* ── 战后调息（2026-12-31 用户令：修炼休息增加效果）──
   战斗收束时活着的人按境界与功法品级回一部分血——境界越高、功法越好，
   调息恢复越多。倒下的人不回（死活是事实，不由调息改写）。 */
export function applyPostBattleRecovery(
  battle: {
    hp: Record<string, number>; maxHp: Record<string, number>;
    left: string[]; right: string[];
    rounds?: Array<{ events?: string[] }>;
  },
  sheets: Record<string, any>,
  realmOfFn: (name: string, sheets: Record<string, any>) => string,
): string[] {
  const events: string[] = [];
  for (const n of [...battle.left, ...battle.right]) {
    if ((battle.hp[n] ?? 0) <= 0) continue;
    const sheet = sheets?.[n] || null;
    const { rate, label } = restRecovery(realmOfFn(n, sheets), sheet);
    const max = battle.maxHp[n] ?? 100;
    const cur = battle.hp[n] ?? max;
    const heal = Math.round((max - cur) * rate);
    if (heal <= 0) continue;
    battle.hp[n] = Math.min(max, cur + heal);
    events.push(`${n}战后调息（${label}），气血 +${heal}`);
  }
  if (battle.rounds && battle.rounds.length && events.length) {
    const last = battle.rounds[battle.rounds.length - 1];
    last.events = [...(last.events || []), ...events];
  }
  return events;
}

/* ── 功法品级行：珍品及以上才上战力卡（推演器看到金品绝学才按排面写打戏）── */
function artTierLines(sheet: Sheet | undefined | null): string {
  const arts = sheet?.powerPanel?.arts;
  if (!Array.isArray(arts)) return "";
  const parts: string[] = [];
  for (const a of arts.slice(0, 14)) {
    const name = String(a?.name || "").trim();
    if (!name) continue;
    const base = effectOf(name, sheet as any);
    const t = artTierOf(name, sheet, base);
    if (t.glow >= 2) parts.push(`${t.label}·${name}`);
  }
  return parts.length ? `功法品级：${parts.join("、")}` : "";
}

/* ── 战力卡：进 prompt 的入场档案（①④：穿着与数值给推演器看）── */
export function battleEntryBrief(
  name: string,
  sheet: Sheet | undefined | null,
  bag: unknown[] = [],
): string {
  const s = sheet || {};
  const vitals = battleStats(s, bag as any);
  const gear = gearBonuses(s, bag as any);
  const factor = injuryFactorOf(s);
  const maxHp = battleMaxHp(s, bag);
  const realm = cardRealm(s) || "（未记境界）";
  const tier = parseRealm(realm);
  const wornNames = Array.isArray(s.items)
    ? s.items
        .filter((it: any) => it && typeof it === "object" && it.equipped !== false && !it.damaged)
        .map((it: any) => String(it.name || "").trim())
        .filter(Boolean)
    : [];
  const ailments = ailmentsOf(s, maxHp);
  const bits: string[] = [
    `境界：${realm}${tier.rank ? `（战力档位 ${tier.rank}${tier.level > 1 ? `·${tier.level}层` : ""}${tier.peak ? "·巅峰" : ""}）` : ""}`,
    `气血上限：${maxHp}${factor < 1 ? `（带伤入场，折损后只剩 ${Math.round(factor * 100)}%）` : ""}`,
    vitals.atkBonus ? `兵刃加成：+${vitals.atkBonus}` : "",
    vitals.guard ? `护体：+${vitals.guard}` : "",
    wornNames.length ? `身上穿着/拿着：${wornNames.slice(0, 8).join("、")}` : "",
    ailments.length ? `入场状态：${ailments.map((a) => `${a.label}（每轮 -${a.perRound}）`).join("、")}` : "",
    artTierLines(s),
  ].filter(Boolean);
  return `《${name}》${bits.join("；")}`;
}

/* ── 一站式入场档案（start 接线用）── */
export interface BattleEntry {
  maxHp: number;
  ailments: BattleAilment[];
}

export function battleEntryFor(name: string, sheet: Sheet | undefined | null, bag: unknown[] = []): BattleEntry {
  const maxHp = battleMaxHp(sheet, bag);
  return { maxHp, ailments: ailmentsOf(sheet, maxHp) };
}
