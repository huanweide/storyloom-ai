/**
 * seclusion-cultivation.ts —— 洞府每月 1 次硬锁 · 秘籍参悟 · 虚空悟道 · 本事升阶（包 3）
 *
 * 规则（纯函数、确定性、可单测）：
 *   1. 每 30 个游戏日为 1 个游戏月（兼容包 1 六段时钟 clockVersion: 2）。
 *   2. 修炼 / 虚空领悟 / 秘籍参悟 / 功法升阶 / 闭关 全项共用「每月最多 1 次」硬锁。
 *   3. 携秘籍等物品可参悟：
 *        - 成功 → 写入「本事」（初学）；
 *        - 失败 → 该秘籍进入 1–3 个游戏月冷却；期间游历/实战攒感悟提升下次成率。
 *   4. 无秘籍可虚空修炼/领悟，概率严格钳制在 1%–5%。
 *   5. 悟成本事后，靠真实战斗/切磋积累，按月逐阶升：初学 → 小成 → 大成 → 化境（禁跳阶）。
 */

import { normalizeClock, type WorldClock } from "./world-clock";
import type { GameItem } from "./types";

export const DAYS_PER_GAME_MONTH = 30;
export const VOID_CHANCE_MIN = 0.01;
export const VOID_CHANCE_MAX = 0.05;
export const MANUAL_COOLDOWN_MIN_MONTHS = 1;
export const MANUAL_COOLDOWN_MAX_MONTHS = 3;
export const ART_MASTERY_LADDER = ["初学", "小成", "大成", "化境"] as const;
export type ArtMastery = (typeof ART_MASTERY_LADDER)[number];

const MASTERY_RANK: Record<ArtMastery, number> = {
  初学: 0,
  小成: 1,
  大成: 2,
  化境: 3,
};

/** 升级到下一阶所需的最低实战/切磋累计场次 */
export const COMBAT_REQUIRED_FOR_NEXT: Record<ArtMastery, number> = {
  初学: 2,
  小成: 5,
  大成: 9,
  化境: 9999,
};

export interface LearnedArt {
  name: string;
  mastery: ArtMastery;
  source: string;
  grade?: string;
  desc?: string;
  learnedMonth: number;
  lastUpgradedMonth?: number;
  combatsUsed: number;
}

export interface CultivationHistoryEntry {
  month: number;
  day: number;
  kind: "manual" | "void" | "upgrade" | "seclude";
  target: string;
  succeeded: boolean;
  note: string;
}

export interface CultivationState {
  /** 上一次占用当月修炼硬锁的游戏月索引；null 表示尚未占用过 */
  lastActionMonth: number | null;
  /** 游历 / 实战攒下的感悟点（用于提高秘籍参悟与虚空悟道成率，绝不突破上限） */
  insights: number;
  /** 累计真实战斗 / 切磋场次 */
  combatCount: number;
  /** 秘籍冷却：{ [manualName]: 解锁的游戏月索引 } */
  manualCooldowns: Record<string, number>;
  /** 洞府悟成的本事（与角色卡 powerPanel.arts 同源同步） */
  arts: LearnedArt[];
  /** 最近操作记录 */
  history: CultivationHistoryEntry[];
}

export const EMPTY_CULTIVATION_STATE: CultivationState = {
  lastActionMonth: null,
  insights: 0,
  combatCount: 0,
  manualCooldowns: {},
  arts: [],
  history: [],
};

const MANUAL_NAME_RE = /真经|秘籍|残篇|功法|心法|剑谱|刀谱|拳谱|枪谱|身法|真解|残页|残卷|古卷|玉简|谱录|经书|宝典|秘录|法诀|口诀|诀/;

function cleanText(v: unknown, max = 60): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function isMastery(v: unknown): v is ArtMastery {
  return (ART_MASTERY_LADDER as readonly string[]).includes(String(v));
}

export function normalizeCultivationState(raw: unknown): CultivationState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      lastActionMonth: null,
      insights: 0,
      combatCount: 0,
      manualCooldowns: {},
      arts: [],
      history: [],
    };
  }
  const o = raw as Record<string, unknown>;
  const lastActionMonth =
    typeof o.lastActionMonth === "number" && Number.isFinite(o.lastActionMonth) && o.lastActionMonth >= 0
      ? Math.trunc(o.lastActionMonth)
      : null;
  const insights = Math.max(0, Math.min(999, Math.trunc(Number(o.insights) || 0)));
  const combatCount = Math.max(0, Math.min(99999, Math.trunc(Number(o.combatCount) || 0)));

  const manualCooldowns: Record<string, number> = {};
  if (o.manualCooldowns && typeof o.manualCooldowns === "object" && !Array.isArray(o.manualCooldowns)) {
    for (const [k, v] of Object.entries(o.manualCooldowns as Record<string, unknown>).slice(0, 60)) {
      const name = cleanText(k, 40);
      const month = Number(v);
      if (name && Number.isFinite(month) && month >= 0) {
        manualCooldowns[name] = Math.trunc(month);
      }
    }
  }

  const arts: LearnedArt[] = [];
  const seenArts = new Set<string>();
  for (const x of Array.isArray(o.arts) ? o.arts.slice(0, 40) : []) {
    if (!x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>;
    const name = cleanText(r.name, 32);
    if (!name || seenArts.has(name)) continue;
    seenArts.add(name);
    arts.push({
      name,
      mastery: isMastery(r.mastery) ? r.mastery : "初学",
      source: cleanText(r.source, 40) || "洞府参悟",
      ...(cleanText(r.grade, 16) ? { grade: cleanText(r.grade, 16) } : {}),
      ...(cleanText(r.desc, 100) ? { desc: cleanText(r.desc, 100) } : {}),
      learnedMonth: Math.max(0, Math.trunc(Number(r.learnedMonth) || 0)),
      ...(typeof r.lastUpgradedMonth === "number" && Number.isFinite(r.lastUpgradedMonth)
        ? { lastUpgradedMonth: Math.max(0, Math.trunc(r.lastUpgradedMonth)) }
        : {}),
      combatsUsed: Math.max(0, Math.trunc(Number(r.combatsUsed) || 0)),
    });
  }

  const history: CultivationHistoryEntry[] = [];
  for (const x of Array.isArray(o.history) ? o.history.slice(-40) : []) {
    if (!x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>;
    const kind =
      r.kind === "manual" || r.kind === "void" || r.kind === "upgrade" || r.kind === "seclude"
        ? r.kind
        : null;
    if (!kind) continue;
    history.push({
      month: Math.max(0, Math.trunc(Number(r.month) || 0)),
      day: Math.max(1, Math.trunc(Number(r.day) || 1)),
      kind,
      target: cleanText(r.target, 40),
      succeeded: Boolean(r.succeeded),
      note: cleanText(r.note, 100),
    });
  }

  return { lastActionMonth, insights, combatCount, manualCooldowns, arts, history };
}

/** 根据世界时钟计算游戏月索引（0 起算，每 30 日 1 月） */
export function gameMonthOfClock(clock: unknown): number {
  const c: WorldClock = normalizeClock(clock);
  return Math.floor((Math.max(1, c.day) - 1) / DAYS_PER_GAME_MONTH);
}

/** 检查当月修炼硬锁（全项共用：闭关/参悟/虚空/升阶） */
export function canUseMonthlyCultivation(
  state: CultivationState | undefined,
  clock: unknown,
): { ok: boolean; month: number; reason?: string } {
  const st = normalizeCultivationState(state);
  const month = gameMonthOfClock(clock);
  if (st.lastActionMonth !== null && st.lastActionMonth >= month) {
    return { ok: false, month, reason: "本月已在洞府静修过，待下月再来。" };
  }
  return { ok: true, month };
}

/** 标记本月修炼次数已使用 */
export function markMonthlyCultivationUsed(state: CultivationState, clock: unknown): CultivationState {
  const month = gameMonthOfClock(clock);
  return {
    ...normalizeCultivationState(state),
    lastActionMonth: month,
  };
}

/** 计算虚空悟道成功率（严格钳制在 1%–5%） */
export function voidChanceOf(insights: number): number {
  const safe = Math.max(0, Number(insights) || 0);
  const bonus = Math.min(VOID_CHANCE_MAX - VOID_CHANCE_MIN, safe * 0.0005);
  return Math.max(VOID_CHANCE_MIN, Math.min(VOID_CHANCE_MAX, VOID_CHANCE_MIN + bonus));
}

/** 计算秘籍参悟成功率（基础 35% + 感悟加成，封顶 90%） */
export function manualChanceOf(insights: number): number {
  const safe = Math.max(0, Number(insights) || 0);
  return Math.max(0.25, Math.min(0.9, 0.35 + safe * 0.01));
}

/** 游历或真实战斗/切磋后累计感悟与场次 */
export function addCombatInsight(
  state: CultivationState | undefined,
  insightDelta: number,
  note = "",
  combatDelta = 0,
): CultivationState {
  const st = normalizeCultivationState(state);
  const addI = Math.max(0, Math.trunc(Number(insightDelta) || 0));
  const addC = Math.max(0, Math.trunc(Number(combatDelta) || 0));
  const next: CultivationState = {
    ...st,
    insights: Math.min(999, st.insights + addI),
    combatCount: st.combatCount + addC,
  };
  if (note) {
    next.history = [
      ...st.history,
      { month: st.lastActionMonth ?? 0, day: 1, kind: "seclude" as const, target: cleanText(note, 32), succeeded: true, note: cleanText(note, 80) },
    ].slice(-40);
  }
  return next;
}

/** 识别背包里归属于主角且可参悟的秘籍/功法/残页物品 */
export function extractManualItems(items: unknown, playerName: string): Array<{ name: string; description: string; quantity: number; artName?: string; artGrade?: string; artLimit?: string }> {
  if (!Array.isArray(items)) return [];
  const me = cleanText(playerName, 40);
  const out: Array<{ name: string; description: string; quantity: number; artName?: string; artGrade?: string; artLimit?: string }> = [];
  const seen = new Set<string>();
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const it = raw as GameItem & { owner?: unknown; holder?: unknown; category?: unknown };
    const name = cleanText(it.name, 40);
    if (!name || seen.has(name)) continue;
    const qty = Number(it.quantity ?? 1);
    if (!Number.isFinite(qty) || qty < 1 || it.damaged || it.residentId) continue;
    const owner = cleanText(it.owner ?? it.holder ?? "", 40);
    const ownedByMe = !owner || !me || owner === me || owner === "主角" || owner === "你" || owner === "player" || owner === "玩家";
    if (!ownedByMe) continue;
    const desc = cleanText(it.description, 120);
    const cat = cleanText(it.category, 24);
    const isUsableManual = it.usable?.kind === "manual";
    if (isUsableManual || cat === "manual" || MANUAL_NAME_RE.test(name) || /秘籍|心法|功法|招式/.test(desc)) {
      seen.add(name);
      out.push({
        name,
        description: desc,
        quantity: Math.trunc(qty),
        ...(it.usable?.artName ? { artName: it.usable.artName } : {}),
        ...(it.usable?.artGrade ? { artGrade: it.usable.artGrade } : {}),
        ...(it.usable?.artLimit ? { artLimit: it.usable.artLimit } : {}),
      });
    }
  }
  return out;
}

export function defaultArtNameFromManual(manualName: string, item?: { artName?: string; usable?: { artName?: string } }): string {
  const explicit = cleanText(item?.artName || item?.usable?.artName || "", 26);
  if (explicit) return explicit;
  const cleaned = cleanText(manualName, 26).replace(/(?:残页|残卷|古卷|玉简|副本)$/, "").trim();
  return cleaned || cleanText(manualName, 26) || "无名法诀";
}

const VOID_DISCOVERY_NAMES = ["枯坐生息术", "听风辨影诀", "归元吐纳法", "静水照心诀", "无相步"] as const;

export interface ComprehensionResult {
  ok: boolean;
  succeeded: boolean;
  state: CultivationState;
  reason?: string;
  cooldownMonths?: number;
  cooldownUntilMonth?: number;
  art?: LearnedArt;
  chanceUsed?: number;
}

/** 秘籍参悟（消耗当月 1 次硬锁；失败进入 1–3 月冷却） */
export function attemptManualComprehension(
  rawState: CultivationState | undefined,
  input: {
    manualName: string;
    clock: unknown;
    rng?: () => number;
    cooldownRng?: () => number;
    desc?: string;
  },
): ComprehensionResult {
  const st = normalizeCultivationState(rawState);
  const manualName = cleanText(input.manualName, 40);
  if (!manualName) return { ok: false, succeeded: false, state: st, reason: "未选定秘籍。" };

  const lock = canUseMonthlyCultivation(st, input.clock);
  if (!lock.ok) return { ok: false, succeeded: false, state: st, reason: lock.reason };

  const cdUntil = st.manualCooldowns[manualName];
  if (typeof cdUntil === "number" && lock.month < cdUntil) {
    return {
      ok: false,
      succeeded: false,
      state: st,
      cooldownUntilMonth: cdUntil,
      reason: `此卷尚在冷却中，需待第 ${cdUntil + 1} 月再参。`,
    };
  }

  const artName = defaultArtNameFromManual(manualName);
  if (st.arts.some((a) => a.name === artName)) {
    return { ok: false, succeeded: false, state: st, reason: "已悟得此门本事，可直接实战精进。" };
  }

  const clock = normalizeClock(input.clock);
  const rng = input.rng ?? Math.random;
  const cdRng = input.cooldownRng ?? Math.random;
  const chance = manualChanceOf(st.insights);
  const succeeded = rng() < chance;

  if (succeeded) {
    const art: LearnedArt = {
      name: artName,
      mastery: "初学",
      source: manualName,
      desc: cleanText(input.desc, 80) || `由《${manualName}》参悟所得`,
      learnedMonth: lock.month,
      combatsUsed: st.combatCount,
    };
    const nextCd = { ...st.manualCooldowns };
    delete nextCd[manualName];
    const next: CultivationState = {
      ...st,
      lastActionMonth: lock.month,
      insights: Math.max(0, st.insights - Math.min(st.insights, 10)),
      manualCooldowns: nextCd,
      arts: [...st.arts, art],
      history: [
        ...st.history,
        { month: lock.month, day: clock.day, kind: "manual" as const, target: manualName, succeeded: true, note: `悟得「${artName} · 初学」` },
      ].slice(-40),
    };
    return { ok: true, succeeded: true, state: next, art, chanceUsed: chance };
  }

  const cooldownMonths =
    MANUAL_COOLDOWN_MIN_MONTHS +
    Math.min(
      MANUAL_COOLDOWN_MAX_MONTHS - MANUAL_COOLDOWN_MIN_MONTHS,
      Math.floor(Math.max(0, Math.min(0.9999, cdRng())) * (MANUAL_COOLDOWN_MAX_MONTHS - MANUAL_COOLDOWN_MIN_MONTHS + 1)),
    );
  const cooldownUntilMonth = lock.month + cooldownMonths;
  const next: CultivationState = {
    ...st,
    lastActionMonth: lock.month,
    manualCooldowns: { ...st.manualCooldowns, [manualName]: cooldownUntilMonth },
    history: [
      ...st.history,
      { month: lock.month, day: clock.day, kind: "manual" as const, target: manualName, succeeded: false, note: `参悟未果，冷却 ${cooldownMonths} 月` },
    ].slice(-40),
  };
  return {
    ok: true,
    succeeded: false,
    state: next,
    cooldownMonths,
    cooldownUntilMonth,
    chanceUsed: chance,
    reason: `此番参悟未成，心神未契，须缓 ${cooldownMonths} 个月再试。`,
  };
}

/** 虚空修炼 / 领悟（1%–5% 极低概率，同样占用本月 1 次硬锁） */
export function attemptVoidEnlightenment(
  rawState: CultivationState | undefined,
  input: { clock: unknown; rng?: () => number; preferredName?: string },
): ComprehensionResult {
  const st = normalizeCultivationState(rawState);
  const lock = canUseMonthlyCultivation(st, input.clock);
  if (!lock.ok) return { ok: false, succeeded: false, state: st, reason: lock.reason };

  const clock = normalizeClock(input.clock);
  const rng = input.rng ?? Math.random;
  const chance = voidChanceOf(st.insights);
  const succeeded = rng() < chance;

  if (!succeeded) {
    const next: CultivationState = {
      ...st,
      lastActionMonth: lock.month,
      insights: Math.min(999, st.insights + 1),
      history: [
        ...st.history,
        { month: lock.month, day: clock.day, kind: "void" as const, target: "虚空静悟", succeeded: false, note: "枯坐无所得，略添一点感悟" },
      ].slice(-40),
    };
    return {
      ok: true,
      succeeded: false,
      state: next,
      chanceUsed: chance,
      reason: "静坐良久，未触灵机。",
    };
  }

  const unused = VOID_DISCOVERY_NAMES.find((n) => !st.arts.some((a) => a.name === n));
  const artName = cleanText(input.preferredName, 26) || unused || `自悟诀·${st.arts.length + 1}`;
  const art: LearnedArt = {
    name: artName,
    mastery: "初学",
    source: "虚空静悟",
    desc: "洞府枯坐间忽有所得",
    learnedMonth: lock.month,
    combatsUsed: st.combatCount,
  };
  const next: CultivationState = {
    ...st,
    lastActionMonth: lock.month,
    arts: [...st.arts, art],
    history: [
      ...st.history,
      { month: lock.month, day: clock.day, kind: "void" as const, target: artName, succeeded: true, note: `虚空悟得「${artName} · 初学」` },
    ].slice(-40),
  };
  return { ok: true, succeeded: true, state: next, art, chanceUsed: chance };
}

export interface MasteryUpgradeResult {
  ok: boolean;
  state: CultivationState;
  newMastery?: ArtMastery;
  previousMastery?: ArtMastery;
  reason?: string;
}

/** 靠真实战斗/切磋逐阶升阶：初学 → 小成 → 大成 → 化境（禁跳阶，占用当月 1 次硬锁） */
export function advanceArtMastery(
  rawState: CultivationState | undefined,
  input: { artName: string; clock: unknown },
): MasteryUpgradeResult {
  const st = normalizeCultivationState(rawState);
  const lock = canUseMonthlyCultivation(st, input.clock);
  if (!lock.ok) return { ok: false, state: st, reason: lock.reason };

  const artName = cleanText(input.artName, 32);
  const idx = st.arts.findIndex((a) => a.name === artName);
  if (idx < 0) return { ok: false, state: st, reason: "未习得此门本事。" };

  const cur = st.arts[idx];
  const rank = MASTERY_RANK[cur.mastery];
  if (rank >= ART_MASTERY_LADDER.length - 1) {
    return { ok: false, state: st, reason: "此术已至化境。" };
  }

  const needed = COMBAT_REQUIRED_FOR_NEXT[cur.mastery];
  const practiced = st.combatCount - cur.combatsUsed;
  if (practiced < needed && st.combatCount < needed) {
    return { ok: false, state: st, reason: "火候未足，尚须多经切磋实战。" };
  }

  const nextMastery = ART_MASTERY_LADDER[rank + 1];
  const clock = normalizeClock(input.clock);
  const updated: LearnedArt = {
    ...cur,
    mastery: nextMastery,
    lastUpgradedMonth: lock.month,
    combatsUsed: st.combatCount,
  };
  const nextArts = st.arts.map((a, i) => (i === idx ? updated : a));
  const next: CultivationState = {
    ...st,
    lastActionMonth: lock.month,
    arts: nextArts,
    history: [
      ...st.history,
      { month: lock.month, day: clock.day, kind: "upgrade" as const, target: artName, succeeded: true, note: `${cur.mastery} → ${nextMastery}` },
    ].slice(-40),
  };
  return { ok: true, state: next, previousMastery: cur.mastery, newMastery: nextMastery };
}

/** 将洞府已悟本事幂等同步进角色卡 powerPanel.arts（供「本事」面板直接读取） */
export function syncArtsToCharacterSheet(
  sheet: Record<string, unknown> | undefined,
  arts: LearnedArt[],
): Record<string, unknown> {
  const base = sheet && typeof sheet === "object" ? { ...sheet } : {};
  const pp = base.powerPanel && typeof base.powerPanel === "object"
    ? { ...(base.powerPanel as Record<string, unknown>) }
    : {
        name: cleanText(base.name, 40) || "主角",
        title: cleanText(base.title || base.role, 40),
        realm: cleanText(base.realm, 40),
        styleTags: [],
        overview: "",
        traits: [],
        arts: [] as Array<Record<string, unknown>>,
        ultimate: null,
        equipment: [],
        currentState: "",
        growth: { trend: "稳步精进", nextHint: "", pendingUpgrade: null },
        unknowns: [],
        history: [],
      };
  const existing = Array.isArray(pp.arts) ? (pp.arts as Array<Record<string, unknown>>) : [];
  const merged = [...existing];
  for (const art of arts) {
    const idx = merged.findIndex((x) => cleanText(x?.name, 32) === art.name);
    // 初悟提供日常练习的来处。未掌握的招式不能直接参加护送等检定。
    if (art.mastery === "初学") continue;
    const entry = {
      name: art.name,
      grade: art.grade || "秘传",
      mastery: art.mastery,
      desc: art.desc || `由${art.source}悟得`,
      source: art.source,
    };
    if (idx >= 0) merged[idx] = { ...merged[idx], ...entry };
    else merged.push(entry);
  }
  pp.arts = merged;
  base.powerPanel = pp;
  return base;
}
