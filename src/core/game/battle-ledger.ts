import { ownUltimate } from "./battle-formation";
/**
 * battle-ledger.ts —— 战录（战斗记录）纯函数层（v3.92 · 战录升级）
 *
 * 战录不再只是「一场打架的推演回放」，它是城镇里所有交手事的统一记录：
 *   street（街头打起来）/ spar（人物卡切磋）/ arena（地下擂台）/ dungeon（暗牢调教）。
 * 一场一档，落在 data/battles/<sagaId>.json；本文件只做判断与派生，不读盘、不调 LLM。
 *
 * 知晓范围（信息差）是这里的第一等公民（斯瑞 2026-12-24）：
 *   「声望大的天崩地裂的战斗可能人人都知道；流浪汉打的一场比赛，正文问谁也不知道，
 *     只有亲身看的人才认识。」
 * 所以 exposure 由「名望 + 这一场的分量」确定性推出，knownBy 随之而定：
 *   - 无名小场 → witnessed：只有在场亲见者（+ 当事人）知道
 *   - 暗牢调教 → secret：只有当事人
 *   - 名人出手 / 有名局 / 擂台打出门道 → rumor：流言传开
 *   - 名动一方/天下闻名的人出手，或天崩地裂的大战 → public：人人皆知（knownBy = ["众人"]）
 */

import type { BattleExposure, BattleRecord, BattleVenue } from "./battle-types";

/** 公开知晓的哨兵：knownBy 含它即「人人皆知」，world-memory.eventsOf 认它。 */
export const BATTLE_PUBLIC = "众人";

export const BATTLE_VENUE_LABEL: Record<BattleVenue, string> = {
  street: "街头交手",
  spar: "切磋",
  arena: "地下擂台",
  dungeon: "暗牢调教",
};

export const BATTLE_EXPOSURE_LABEL: Record<BattleExposure, string> = {
  secret: "仅有当事人知晓",
  witnessed: "只有亲眼看见的人知道",
  rumor: "流言传开",
  public: "人人皆知",
};

export interface BattleExposureInput {
  venue: BattleVenue;
  /** 参与者的名望（repute fame 0–100）；缺省 0（无名之辈） */
  fames?: number[];
  /** 交锋/调教轮数 */
  rounds?: number;
  /** 全场累计伤害（调教无伤害 = 0） */
  totalDamage?: number;
}

/** 这一场在世人眼里的分量：无名小场 / 有名局 / 天崩地裂。 */
export function battleScale(rounds = 0, totalDamage = 0): "small" | "notable" | "cataclysm" {
  if (rounds >= 12 || totalDamage >= 400) return "cataclysm";
  if (rounds >= 6 || totalDamage >= 180) return "notable";
  return "small";
}

export function decideBattleExposure(input: BattleExposureInput): BattleExposure {
  // 暗牢调教是私密事：名望再大也不外传，只有当事人知道（公开示众由写入方显式改 public）。
  if (input.venue === "dungeon") return "secret";
  const fames = (input.fames || []).map((f) => Math.max(0, Math.min(100, Number(f) || 0)));
  const peakFame = fames.length ? Math.max(...fames) : 0;
  const scale = battleScale(input.rounds || 0, input.totalDamage || 0);
  // 天下闻名（≥85）的人出手，或者天崩地裂的一场——人人皆知。
  if (peakFame >= 85 || scale === "cataclysm") return "public";
  // 名动一方（≥45）、擂台打出门道、或名动一方以下但有声响的场——流言传开。
  if (peakFame >= 45 || (input.venue === "arena" && (scale === "notable" || peakFame >= 25))) return "rumor";
  // 无名小场、擂台初场：只有在场亲见者知道。
  return "witnessed";
}

/** 旧记录兼容：没写 venue 的，按标题/id/mode 推断。 */
export function inferBattleVenue(rec: { mode?: BattleRecord["mode"]; title?: string; venue?: BattleRecord["venue"]; id?: string }): BattleVenue {
  if (rec.venue === "street" || rec.venue === "spar" || rec.venue === "arena" || rec.venue === "dungeon") return rec.venue;
  const id = String(rec.id || "");
  if (id.startsWith("dun_")) return "dungeon";
  if (id.startsWith("arena_")) return "arena";
  const title = String(rec.title || "");
  if (/地下擂台|擂台|竞技场/.test(title)) return "arena";
  if (rec.mode === "spar") return "spar";
  return "street";
}

/** 全场累计伤害：move.damage 之和（无 moves 的老记录 = 0）。 */
/** 山门共用野外交锋规则。首批门庭旧档只留过议事堂背景。 */
export function battleVenueLabel(battle: BattleRecord) {
  const venue = inferBattleVenue(battle);
  const field = battle.formation;
  if (venue === "street" && (field?.gate || field?.backdrop === "/weaver/sect/hall.webp")) return "山门交锋";
  return BATTLE_VENUE_LABEL[venue];
}

export function battleTotalDamage(rec: Pick<BattleRecord, "rounds">): number {
  let sum = 0;
  for (const r of rec.rounds || []) {
    for (const m of r.moves || []) sum += Math.max(0, Number(m.damage) || 0);
  }
  return sum;
}

export function battleKnownBy(input: {
  exposure: BattleExposure;
  participants: string[];
  witnesses?: string[];
}): string[] {
  const participants = Array.from(new Set((input.participants || []).map((n) => String(n || "").trim()).filter(Boolean)));
  if (input.exposure === "public") return [BATTLE_PUBLIC];
  if (input.exposure === "secret") return participants;
  return Array.from(new Set([...participants, ...(input.witnesses || []).map((n) => String(n || "").trim()).filter(Boolean)]));
}

export function normalizeFame(raw: unknown): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;
}

/**
 * 把一场战录的场面/曝光/知晓者补齐。
 * 已落定的记录（factsSettledAt 存在）不再重算，防止事后改口。
 */
export function stampBattleExposure(
  rec: BattleRecord,
  opts?: { fames?: number[]; witnesses?: string[] },
): BattleRecord {
  const venue = inferBattleVenue(rec);
  const participants = [...(rec.left || []), ...(rec.right || [])];
  const exposure = rec.exposure || decideBattleExposure({
    venue,
    fames: opts?.fames,
    rounds: (rec.rounds || []).length,
    totalDamage: battleTotalDamage(rec),
  });
  const knownBy = rec.knownBy?.length
    ? Array.from(new Set(rec.knownBy))
    : battleKnownBy({ exposure, participants, witnesses: opts?.witnesses });
  return { ...rec, venue, exposure, knownBy };
}

/** 读旧档时的最小归一：补 venue，knownBy 去重，缺 exposure 时不编造（UI 按「在场者」展示）。 */
export function normalizeBattleRecord(raw: BattleRecord): BattleRecord {
  const venue = inferBattleVenue(raw);
  const knownBy = Array.isArray(raw.knownBy)
    ? Array.from(new Set(raw.knownBy.map((s) => String(s || "").trim()).filter(Boolean)))
    : raw.knownBy;
  const formation = raw.formation;
  return { ...raw, venue, ...(knownBy ? { knownBy } : {}),
    ...(formation?.ultimates ? { formation: { ...formation, ultimates: ownUltimate(formation) } } : {}),
  };
}

/** 一行摘要（右栏 / 战录台 / 胶囊共用）：双方 + 结局。 */
export function battleSummaryLine(rec: Pick<BattleRecord, "left" | "right" | "result" | "status">): string {
  const left = (rec.left || []).join("、");
  const right = (rec.right || []).join("、");
  const who = right ? `${left} 对 ${right}` : left;
  const state = String(rec.result || "").trim()
    || (rec.status === "active" ? "正在进行" : rec.status === "exited" ? "双方停手，未分胜负" : "未记结局");
  return `${who} · ${state}`;
}

export interface BattleFactDraft {
  line: string;
  kind: "fight" | "spar" | "deed" | "rumor";
  who: string[];
  knownBy: string[];
  round: number;
  weight: "notable";
}

/**
 * 一场战录收束后的「事实草稿」——给胶囊与当事人认知用，调用方负责落盘。
 * 只为已收束的场次产出；active 不落事实（还没发生完的事不算数）。
 */
export function battleFactsOf(
  rec: BattleRecord,
  opts?: { witnesses?: string[] },
): BattleFactDraft[] {
  if (rec.status === "active") return [];
  const venue = inferBattleVenue(rec);
  const participants = Array.from(new Set([...(rec.left || []), ...(rec.right || [])].map((n) => String(n || "").trim()).filter(Boolean)));
  if (!participants.length) return [];
  const exposure = rec.exposure || decideBattleExposure({
    venue,
    rounds: (rec.rounds || []).length,
    totalDamage: battleTotalDamage(rec),
  });
  const knownBy = rec.knownBy?.length
    ? rec.knownBy
    : battleKnownBy({ exposure, participants, witnesses: opts?.witnesses });
  const kind: BattleFactDraft["kind"] = venue === "dungeon" ? "deed" : venue === "spar" ? "spar" : "fight";
  const line = `${battleVenueLabel(rec)}：${battleSummaryLine(rec)}`;
  return [{ line, kind, who: participants, knownBy, round: Math.max(0, Math.round(Number(rec.triggerRound) || 0)), weight: "notable" }];
}

/** 给战录台用：按场面/对手筛选（venue 缺省按推断）。 */
export function filterBattles(
  list: BattleRecord[],
  opts?: { venue?: BattleVenue | "all"; with?: string },
): BattleRecord[] {
  const venue = opts?.venue && opts.venue !== "all" ? opts.venue : null;
  const withName = String(opts?.with || "").trim();
  return (list || []).filter((b) => {
    if (venue && inferBattleVenue(b) !== venue) return false;
    if (withName && ![...(b.left || []), ...(b.right || [])].some((n) => n === withName)) return false;
    return true;
  });
}

/** 战录台统计（四个场面 + 全部）。 */
export function countBattles(list: BattleRecord[]): { all: number; street: number; spar: number; arena: number; dungeon: number } {
  const out = { all: 0, street: 0, spar: 0, arena: 0, dungeon: 0 };
  for (const b of list || []) {
    out.all += 1;
    out[inferBattleVenue(b)] += 1;
  }
  return out;
}
