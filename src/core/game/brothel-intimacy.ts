/**
 * brothel-intimacy.ts —— 听雨楼并账接口：交合/亲密双向记账（v3.105.0）
 *
 * 按协作台「千惠·听雨楼」并账分工（批注 m_qmwith）：
 *   「堕落·交合账本：recordIntimacy(sheets, { player, npc, round, day, period, summary })
 *     双向写每人 intimacyLog/totals，落进现有 NPC 卡与 worldStats，不复制人物卡。」
 *
 * 口径：
 *   - 每张人物卡上挂 `intimacyLog: Array<{ partner, count, lastRound, lastDay, lastPeriod, lastSummary }>`
 *     （双向：她记你一次，你记她一次）。
 *   - `totals: { intimacy, encounters, lastPartner, lastRound }`：亲密总次 / 交合总次。
 *   - `worldStats`（若该卡已有或需要）：sexPartners 只在「首次与这个对象交合」时 +1；
 *     corruption / exposureCount 由调用方按场景传 delta（不传不动）。
 *   - 纯函数：不改原 sheets，返回新 sheets + 本次两条条目；不写库。
 */

export interface IntimacyLogEntry {
  partner: string;
  /** 交合次数 */
  count: number;
  /** 与该对象的亲密总次数（含前戏/口交） */
  intimate?: number;
  lastRound?: number;
  lastDay?: number;
  lastPeriod?: string;
  lastSummary?: string;
}

export interface IntimacyTotals {
  /** 亲密总次数（含非插入） */
  intimacy: number;
  /** 交合总次数（插入性行为） */
  encounters: number;
  lastPartner?: string;
  lastRound?: number;
}

export interface RecordIntimacyInput {
  /** 玩家（当前扮演者）名 */
  player: string;
  /** 对方名（NPC / 倌 / 客人） */
  npc: string;
  round: number;
  day?: number;
  period?: string;
  summary?: string;
  /** 本次是不是交合（默认 true）；false＝只记亲密不出交合次数 */
  intercourse?: boolean;
  /** 堕落值增量（0–30，负值最多 -20） */
  corruptionDelta?: number;
  /** 露出次数增量 */
  exposureDelta?: number;
}

type Rec = Record<string, any>;

function asRec(v: unknown): Rec {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {};
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(n)));
}

function normLog(raw: unknown): IntimacyLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: IntimacyLogEntry[] = [];
  for (const r of raw) {
    const o = asRec(r);
    const partner = String(o.partner || "").trim();
    if (!partner) continue;
    out.push({
      partner,
      count: Math.max(0, Math.round(Number(o.count) || 0)),
      ...(Number.isFinite(Number(o.intimate)) ? { intimate: Math.max(0, Math.round(Number(o.intimate))) } : {}),
      ...(Number.isFinite(Number(o.lastRound)) ? { lastRound: Math.round(Number(o.lastRound)) } : {}),
      ...(Number.isFinite(Number(o.lastDay)) ? { lastDay: Math.round(Number(o.lastDay)) } : {}),
      ...(o.lastPeriod ? { lastPeriod: String(o.lastPeriod).slice(0, 16) } : {}),
      ...(o.lastSummary ? { lastSummary: String(o.lastSummary).slice(0, 120) } : {}),
    });
  }
  return out.slice(-24);
}

function normTotals(raw: unknown): IntimacyTotals {
  const o = asRec(raw);
  return {
    intimacy: Math.max(0, Math.round(Number(o.intimacy) || 0)),
    encounters: Math.max(0, Math.round(Number(o.encounters) || 0)),
    ...(o.lastPartner ? { lastPartner: String(o.lastPartner).slice(0, 40) } : {}),
    ...(Number.isFinite(Number(o.lastRound)) ? { lastRound: Math.round(Number(o.lastRound)) } : {}),
  };
}

function upsertLog(log: IntimacyLogEntry[], entry: IntimacyLogEntry): { log: IntimacyLogEntry[]; firstEncounter: boolean } {
  const idx = log.findIndex((e) => e.partner === entry.partner);
  if (idx < 0) return { log: [...log, entry], firstEncounter: (entry.count || 0) > 0 };
  const prev = log[idx];
  const next = [...log];
  next[idx] = {
    ...prev,
    count: (prev.count || 0) + (entry.count || 0),
    ...(entry.intimate !== undefined ? { intimate: (prev.intimate || 0) + entry.intimate } : {}),
    ...(entry.lastRound !== undefined ? { lastRound: entry.lastRound } : prev.lastRound !== undefined ? { lastRound: prev.lastRound } : {}),
    ...(entry.lastDay !== undefined ? { lastDay: entry.lastDay } : prev.lastDay !== undefined ? { lastDay: prev.lastDay } : {}),
    ...(entry.lastPeriod !== undefined ? { lastPeriod: entry.lastPeriod } : prev.lastPeriod !== undefined ? { lastPeriod: prev.lastPeriod } : {}),
    ...(entry.lastSummary !== undefined ? { lastSummary: entry.lastSummary } : prev.lastSummary !== undefined ? { lastSummary: prev.lastSummary } : {}),
  };
  const firstEncounter = (prev.count || 0) === 0 && (entry.count || 0) > 0;
  return { log: next, firstEncounter };
}

export interface RecordIntimacyResult {
  /** 新 sheets（浅拷贝；未涉及的卡原样引用） */
  sheets: Record<string, any>;
  /** 本次写入的两条日志（player 卡上关于 npc 的 / npc 卡上关于 player 的） */
  entries: { playerLog: IntimacyLogEntry; npcLog: IntimacyLogEntry };
  /** 是否首次与该 NPC 交合（决定 sexPartners 是否 +1） */
  firstEncounter: boolean;
  /** 写后的玩家卡 total（方便调用方回执） */
  playerTotals: IntimacyTotals;
  npcTotals: IntimacyTotals;
}

/**
 * 双向记一次亲密。返回新 sheets；不修改入参、不写库。
 * 找不到某张卡时仍会为它在结果里生成条目，但不会凭空造卡（sheets 里没有就不写入）。
 */
export function recordIntimacy(sheets: unknown, input: RecordIntimacyInput): RecordIntimacyResult {
  const base = asRec(sheets);
  const player = String(input.player || "").trim();
  const npc = String(input.npc || "").trim();
  if (!player || !npc || player === npc) {
    throw new Error("recordIntimacy：需要 player 与 npc 两个不同的人名");
  }
  const intercourse = input.intercourse !== false;
  const round = Math.max(0, Math.round(Number(input.round) || 0));
  const day = Number.isFinite(Number(input.day)) ? Math.round(Number(input.day)) : undefined;
  const period = input.period ? String(input.period).slice(0, 16) : undefined;
  const summary = input.summary ? String(input.summary).slice(0, 120) : undefined;
  const corrDelta = clamp(Number(input.corruptionDelta) || 0, -20, 30);
  const expDelta = clamp(Number(input.exposureDelta) || 0, 0, 5);

  const pCard = asRec(base[player]);
  const nCard = asRec(base[npc]);

  // 玩家卡：记对方
  const pLogPrev = normLog(pCard.intimacyLog);
  const pTotalsPrev = normTotals(pCard.totals);
  const pEntry: IntimacyLogEntry = {
    partner: npc,
    count: intercourse ? 1 : 0,
    intimate: 1,
    ...(round ? { lastRound: round } : {}),
    ...(day !== undefined ? { lastDay: day } : {}),
    ...(period ? { lastPeriod: period } : {}),
    ...(summary ? { lastSummary: summary } : {}),
  };
  const pUp = upsertLog(pLogPrev, pEntry);
  const pTotals: IntimacyTotals = {
    intimacy: pTotalsPrev.intimacy + 1,
    encounters: pTotalsPrev.encounters + (intercourse ? 1 : 0),
    lastPartner: npc,
    ...(round ? { lastRound: round } : {}),
  };

  // NPC 卡：记玩家（双向）
  const nLogPrev = normLog(nCard.intimacyLog);
  const nTotalsPrev = normTotals(nCard.totals);
  const nEntry: IntimacyLogEntry = {
    partner: player,
    count: intercourse ? 1 : 0,
    intimate: 1,
    ...(round ? { lastRound: round } : {}),
    ...(day !== undefined ? { lastDay: day } : {}),
    ...(period ? { lastPeriod: period } : {}),
    ...(summary ? { lastSummary: summary } : {}),
  };
  const nUp = upsertLog(nLogPrev, nEntry);
  const nTotals: IntimacyTotals = {
    intimacy: nTotalsPrev.intimacy + 1,
    encounters: nTotalsPrev.encounters + (intercourse ? 1 : 0),
    lastPartner: player,
    ...(round ? { lastRound: round } : {}),
  };

  const next: Record<string, any> = { ...base };
  const firstEncounter = pUp.firstEncounter || nUp.firstEncounter;

  if (Object.keys(pCard).length > 0) {
    next[player] = {
      ...pCard,
      intimacyLog: pUp.log,
      totals: pTotals,
    };
  }
  if (Object.keys(nCard).length > 0) {
    const ws = asRec(nCard.worldStats);
    const nextWs = {
      ...ws,
      ...(intercourse && firstEncounter ? { sexPartners: Math.max(0, Math.round(Number(ws.sexPartners) || 0) + 1) } : {}),
      ...(corrDelta ? { corruption: clamp((Number(ws.corruption) || 0) + corrDelta, 0, 100) } : {}),
      ...(expDelta ? { exposureCount: Math.max(0, Math.round(Number(ws.exposureCount) || 0) + expDelta) } : {}),
      ...(summary ? { lastNote: summary.slice(0, 80) } : {}),
    };
    next[npc] = {
      ...nCard,
      intimacyLog: nUp.log,
      totals: nTotals,
      ...(Object.keys(nextWs).length ? { worldStats: nextWs } : {}),
    };
  }

  return { sheets: next, entries: { playerLog: pEntry, npcLog: nEntry }, firstEncounter, playerTotals: pTotals, npcTotals: nTotals };
}
