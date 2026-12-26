/**
 * intimacy-ledger.ts —— 交合账本（v3.105.0）
 *
 * 斯瑞要的是「堕落度能显示交合次数与具体人物记录（npc 都记录好）」：
 *   - 既有的 worldStats 只有总「性爱人数 / 露出次数」，坏处是只知道有几个，不知道是谁、几次。
 *   - 既有的 intimacy 记录本来就是每轮一条 { partners, acts, … }；
 *     这里只做汇总：把同一个人每次的记录累计成「与某人交合 N 次 + 最近一次轮次/摘要」。
 *
 * 口径：
 *   - 「交合」= 该条记录里出现 vaginal / anal / group / dual 之一（插入性行为）。
 *   - 「亲密」= 该条记录只要存在（口交、前戏、亲吻也算），用于给"亲密度"作旁证。
 *   - 一次记录里出现多人（群交）→ 名单里每个人都 +1 次；不重复计同一条。
 *
 * 纯函数，零 IO、零 LLM；供角色卡接口 / 城镇只读面板取用。
 */
import type { IntimacyAct, IntimacyExposure, IntimacyRecord } from "./intimacy-memory";

export interface IntimacyLedgerEntry {
  /** 对方名字（记录里的 partners 之一） */
  partner: string;
  /** 交合次数（插入性行为的轮次计数） */
  encounters: number;
  /** 亲密总次数（含前戏/口交/亲吻等一切有回执的轮次） */
  intimateTimes: number;
  /** 做过的动作（去重，按首次出现顺序） */
  acts: IntimacyAct[];
  /** 最近一次交合/亲密的轮次 */
  lastRound: number;
  /** 最近一次摘要 */
  lastSummary: string;
  /** 最近一次时间戳 */
  lastAt: number;
  /** 最近一次的曝光程度 */
  lastExposure?: IntimacyExposure;
  /** 记录到的次数（高潮次数） */
  climaxCount: number;
}

export type IntimacyLedger = Record<string, IntimacyLedgerEntry>;

const INTERCOURSE_ACTS: ReadonlyArray<IntimacyAct> = ["vaginal", "anal", "group", "dual"];

/** 这条亲密记录算不算「交合」。 */
export function recordHasIntercourse(record: Pick<IntimacyRecord, "acts"> | null | undefined): boolean {
  const acts = record?.acts;
  if (!Array.isArray(acts) || acts.length === 0) return false;
  return acts.some((a) => INTERCOURSE_ACTS.includes(a));
}

/** 汇总交合账本：partner → 交合次数 + 最近一次记录。 */
export function buildIntimacyLedger(records: unknown): IntimacyLedger {
  const ledger: IntimacyLedger = {};
  if (!Array.isArray(records)) return ledger;
  for (const raw of records) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Partial<IntimacyRecord>;
    const partners = Array.isArray(r.partners)
      ? [...new Set(r.partners.map((p) => String(p ?? "").trim()).filter(Boolean))]
      : [];
    if (partners.length === 0) continue;
    const acts = Array.isArray(r.acts) ? r.acts : [];
    const intercourse = recordHasIntercourse(r as IntimacyRecord);
    const round = Number.isFinite(Number(r.round)) ? Number(r.round) : 0;
    const at = Number.isFinite(Number(r.at)) ? Number(r.at) : 0;
    const summary = String(r.summary || "").trim().slice(0, 120);
    const climax = Boolean(r.climax);
    for (const partner of partners) {
      const prev = ledger[partner];
      const entry: IntimacyLedgerEntry = prev
        ? { ...prev, acts: [...prev.acts] }
        : {
            partner,
            encounters: 0,
            intimateTimes: 0,
            acts: [],
            lastRound: round,
            lastSummary: summary,
            lastAt: at,
            climaxCount: 0,
          };
      entry.intimateTimes += 1;
      if (intercourse) entry.encounters += 1;
      if (climax) entry.climaxCount += 1;
      for (const a of acts) if (!entry.acts.includes(a)) entry.acts.push(a);
      // 最近一次：按轮次优先，轮次相同看时间戳
      if (round > entry.lastRound || (round === entry.lastRound && at >= entry.lastAt)) {
        entry.lastRound = round;
        entry.lastSummary = summary || entry.lastSummary;
        entry.lastAt = at;
        if (r.exposure) entry.lastExposure = r.exposure;
      }
      ledger[partner] = entry;
    }
  }
  return ledger;
}

/** 给界面的紧凑文案：`柳眠×3（最近第12轮：…）`。没有交合就返回空串。 */
export function ledgerLine(entry: IntimacyLedgerEntry | null | undefined): string {
  if (!entry) return "";
  const head = entry.encounters > 0 ? `${entry.partner}×${entry.encounters}次交合` : `${entry.partner}·亲密${entry.intimateTimes}次`;
  const tail = entry.lastSummary ? `（最近第${entry.lastRound}轮：${entry.lastSummary}）` : entry.lastRound ? `（最近第${entry.lastRound}轮）` : "";
  return `${head}${tail}`;
}

/** 一排名字的简报：`柳眠×3、白蘅×1`。 */
export function ledgerSummary(ledger: IntimacyLedger | null | undefined, limit = 6): string {
  if (!ledger) return "";
  const entries = Object.values(ledger)
    .filter((e) => e.encounters > 0)
    .sort((a, b) => b.encounters - a.encounters || b.lastRound - a.lastRound);
  if (entries.length === 0) return "";
  const shown = entries.slice(0, limit).map((e) => `${e.partner}×${e.encounters}`);
  return entries.length > limit ? `${shown.join("、")}…` : shown.join("、");
}

/** 某一个人的交合账（没有记录返回 null）。 */
export function ledgerOf(ledger: IntimacyLedger | null | undefined, name: string): IntimacyLedgerEntry | null {
  const key = String(name || "").trim();
  if (!key || !ledger) return null;
  return ledger[key] || null;
}

/** 总计：账本里所有交合次数的和（用于核对 worldStats）。 */
export function totalEncounters(ledger: IntimacyLedger | null | undefined): number {
  if (!ledger) return 0;
  return Object.values(ledger).reduce((sum, e) => sum + e.encounters, 0);
}
