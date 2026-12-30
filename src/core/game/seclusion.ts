/**
 * 闭关 · 跳转岁月（v3.41.0：可闭几个月；真实成长、真实消耗、外界也要跟着过）
 *
 * 用户定调（2026-12-20）：
 *  · v3.39：「允许直接闭关 300 年，当然如果有人打扰会打断——如果真的你准备万全，你真能闭关 300 年，当然 100 年你就死了」
 *  · v3.41：「我直接闭关11年结果真的11年，而且外界也不知道11年过去了，我也没成长，闭关几个月也可以啊」
 *
 * 规则（纯函数、确定性、可单测）：
 *  · 可闭 1 个月 – 300 年（3600 个月）；一年 12 个月、360 个故事日，一月 30 日。
 *  · 寿元：人物卡上写了寿元（lifespan / 寿元 / maxAge）照它，没写按常人 100 岁；岁数过了寿元 → 坐化。
 *  · 打扰：护法、禁制阵法、辟谷丹药三样齐备（且必须是真的有）→ 破不了门；缺一样最早的打扰会提前破关（以月计）。
 *  · 所得：cultivationGain 是实打实的修为点（按月计息：万全 15 点/年、否则 12 点/年，带辟谷丹药 ×1.2；被打断 9 点/年；
 *    坐化前仍修了 4 点/年（有丹）/ 3 点/年）。修为累计够门槛就破境——门槛见 CULTIVATION_REALMS。
 *    真正把修为点写进人物卡、年龄往前推、外界过岁月并在出关后听说世事，是路由（seclusion/route.ts）做的。
 */

export const SECLUSION_MAX_YEARS = 300;
export const MONTHS_PER_YEAR = 12;
export const DAYS_PER_YEAR = 360;
export const DAYS_PER_MONTH = 30;
export const SECLUSION_MAX_MONTHS = SECLUSION_MAX_YEARS * MONTHS_PER_YEAR;
/** 常人寿元（人物卡没写时） */
export const DEFAULT_LIFESPAN_YEARS = 100;

export interface SeclusionPrep {
  /** 护法（在场且关系够近、真心肯守关的人） */
  guards: boolean;
  /** 禁制阵法（身上带着阵盘/阵旗/禁制符，或自己就懂） */
  wards: boolean;
  /** 辟谷丹 / 灵果（背包里真有，闭关时吃掉） */
  pills: boolean;
}

export interface SeclusionThreat {
  /** 谁 */
  label: string;
  /** 1 轻（盯梢/试探） · 2 重（会来破关） · 3 死仇 */
  weight?: 1 | 2 | 3;
}

export interface SeclusionInput {
  /** 年（可只给月：years 缺省 0） */
  years?: number;
  /** 月（0–11；也可以给超过 11 的月数，会折算成年） */
  months?: number;
  /** 直接给总月数（优先于 years/months） */
  totalMonths?: number;
  ageYears: number;
  lifespanYears: number;
  prep: SeclusionPrep;
  threats?: SeclusionThreat[];
  focus?: string;
  seed: number;
  day: number;
}

export type SeclusionKind = "completed" | "interrupted" | "died";

export interface SeclusionOutcome {
  kind: SeclusionKind;
  requestedYears: number;
  requestedMonths: number;
  yearsElapsed: number;
  monthsElapsed: number;
  /** 总月数里零出的月（0–11） */
  extraMonths: number;
  daysElapsed: number;
  newDay: number;
  ageAfter: number;
  /** 修为进境点（整数） */
  cultivationGain: number;
  gainPct: number;
  /** 被打断时是谁 */
  interruptedBy?: string;
  /** 坐化时坐化在第几年 */
  deathYear?: number;
  /** 坐化时坐化在第几月（总月数） */
  deathMonth?: number;
  reason: string;
  /** 闭关纪事（给玩家看的「归来清单」） */
  diary: string[];
  /** 是否准备万全（三样齐） */
  fullyPrepared: boolean;
}

/** 修为门槛：累计修为点 → 境界 */
export const CULTIVATION_REALMS: Array<{ name: string; min: number }> = [
  { name: "炼气", min: 0 },
  { name: "筑基", min: 120 },
  { name: "金丹", min: 320 },
  { name: "元婴", min: 700 },
  { name: "化神", min: 1400 },
  { name: "炼虚", min: 2800 },
  { name: "合体", min: 5600 },
  { name: "大乘", min: 11000 },
  { name: "渡劫", min: 22000 },
];

export function cultivationRealmOf(points: number): { realm: string; index: number; min: number; nextAt: number | null; nextName: string | null; progressPct: number } {
  const p = Math.max(0, Math.floor(Number(points) || 0));
  let idx = 0;
  for (let i = 0; i < CULTIVATION_REALMS.length; i++) {
    if (p >= CULTIVATION_REALMS[i].min) idx = i;
  }
  const cur = CULTIVATION_REALMS[idx];
  const next = CULTIVATION_REALMS[idx + 1] || null;
  return {
    realm: cur.name,
    index: idx,
    min: cur.min,
    nextAt: next ? next.min : null,
    nextName: next ? next.name : null,
    progressPct: next ? Math.max(0, Math.min(100, Math.round(((p - cur.min) / (next.min - cur.min)) * 100))) : 100,
  };
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 总月数：年×12 + 月；夹在 1 月 – 300 年（3600 月）之间。 */
export function totalMonthsOf(years?: number, months?: number, totalMonths?: number): number {
  let total: number;
  if (typeof totalMonths === "number" && Number.isFinite(totalMonths)) total = Math.trunc(totalMonths);
  else total = Math.trunc(Number(years) || 0) * MONTHS_PER_YEAR + Math.trunc(Number(months) || 0);
  return Math.max(1, Math.min(SECLUSION_MAX_MONTHS, total));
}

/** 把月数说成人话：3 个月 / 2 年 3 个月 / 11 年。 */
export function formatDuration(months: number): string {
  const m = Math.max(0, Math.trunc(Number(months) || 0));
  const y = Math.floor(m / MONTHS_PER_YEAR);
  const r = m % MONTHS_PER_YEAR;
  if (y && r) return `${y} 年 ${r} 个月`;
  if (y) return `${y} 年`;
  return `${r} 个月`;
}

/** 从人物卡读寿元与年龄（读不到给常人：100 岁寿元、20 岁）。 */
export function lifespanOfSheet(sheet: unknown): { ageYears: number; lifespanYears: number } {
  const s = (sheet && typeof sheet === "object" ? sheet : {}) as Record<string, unknown>;
  const num = (v: unknown): number | undefined => {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string") {
      const m = v.match(/\d+/);
      if (m) return Number(m[0]);
    }
    return undefined;
  };
  const lifespanRaw = num(s.lifespan) ?? num(s.寿元) ?? num(s.maxAge) ?? num(s.maxAgeYears);
  const ageRaw = num(s.ageYears) ?? num(s.age) ?? num(s.年龄);
  const lifespanYears = Math.max(1, Math.min(100000, Math.trunc(lifespanRaw ?? DEFAULT_LIFESPAN_YEARS)));
  const ageYears = Math.max(0, Math.min(lifespanYears + 100000, Math.trunc(ageRaw ?? 20)));
  return { ageYears, lifespanYears };
}

export function isFullyPrepared(prep: SeclusionPrep | undefined): boolean {
  return !!(prep && prep.guards && prep.wards && prep.pills);
}

export interface SeclusionInterruption {
  /** 总月数（第几个月被打断） */
  month: number;
  /** 向上取整到年（旧字段，兼容界面与测试） */
  year: number;
  by: string;
}

/** 这次闭关会被谁、在第几月打断（没人能打断 → null）。 */
export function interruptionOf(input: Pick<SeclusionInput, "years" | "months" | "totalMonths" | "prep" | "threats" | "seed">): SeclusionInterruption | null {
  const totalMonths = totalMonthsOf(input.years, input.months, input.totalMonths);
  const prep = input.prep || { guards: false, wards: false, pills: false };
  if (isFullyPrepared(prep)) return null;
  const threats = (input.threats || []).filter((t) => t && t.label);
  if (!threats.length) return null;
  let best: { month: number; by: string } | null = null;
  for (const t of threats) {
    const w = t.weight ?? 1;
    // 只有护法挡得住重的；只有阵法护法挡住轻的；什么都没有则很快被打断
    if (prep.guards && prep.wards && w < 2) continue;
    if (prep.guards && !prep.wards && w >= 3) continue;
    if (prep.wards && !prep.guards && w >= 3) continue;
    const h = hashStr(`${t.label}|${input.seed}|${w}`);
    const capMonths = prep.guards ? 40 * MONTHS_PER_YEAR : prep.wards ? 24 * MONTHS_PER_YEAR : 10 * MONTHS_PER_YEAR;
    const month = (h % Math.max(1, Math.min(totalMonths, capMonths))) + 1;
    if (!best || month < best.month) best = { month, by: t.label };
  }
  if (!best || best.month > totalMonths) return null;
  return { month: best.month, year: Math.ceil(best.month / MONTHS_PER_YEAR), by: best.by };
}

export function resolveSeclusion(input: SeclusionInput): SeclusionOutcome {
  const reqMonths = totalMonthsOf(input.years, input.months, input.totalMonths);
  const reqYears = Math.round((reqMonths / MONTHS_PER_YEAR) * 100) / 100;
  const age = Math.max(0, Number(input.ageYears) || 0);
  const lifespan = Math.max(1, Math.max(age, Math.trunc(Number(input.lifespanYears) || DEFAULT_LIFESPAN_YEARS)));
  const prep = input.prep || { guards: false, wards: false, pills: false };
  const fully = isFullyPrepared(prep);
  const remainingMonths = Math.max(0, Math.round((lifespan - age) * MONTHS_PER_YEAR));
  const day = Math.max(1, Math.trunc(Number(input.day) || 1));
  const diary: string[] = [];
  const focus = String(input.focus || "").trim();

  const base = {
    requestedYears: reqYears,
    requestedMonths: reqMonths,
    fullyPrepared: fully,
  };

  if (remainingMonths <= 0) {
    return {
      ...base, kind: "died", yearsElapsed: 0, monthsElapsed: 0, extraMonths: 0, daysElapsed: 0, newDay: day, ageAfter: age,
      cultivationGain: 0, gainPct: 0, deathYear: 0, deathMonth: 0,
      reason: `寿元已尽（${age} 岁 / 寿元 ${lifespan} 岁），入定便再没醒来。`, diary: ["入定即坐化。"],
    };
  }

  const intr = interruptionOf({ totalMonths: reqMonths, prep, threats: input.threats, seed: input.seed });
  const deathMonth = remainingMonths < reqMonths ? remainingMonths : null;

  // 坐化优先于被打断（同一个月也是先坐化）
  if (deathMonth !== null && (!intr || deathMonth <= intr.month)) {
    const spent = Math.max(0, deathMonth);
    const ageAfter = Math.round((age + spent / MONTHS_PER_YEAR) * 10) / 10;
    if (focus) diary.push(`${spent <= 1 ? "第 1 个月" : "第 1 个月"}：入洞府，${focus}。`);
    if (spent >= 120) diary.push(`第 ${Math.floor(spent / 24)} 年：鬓角生霜，灵力却比从前更沉。`);
    if (!fully) diary.push("护法、阵法、辟谷之物未备齐，洞府里一年比一年冷。");
    diary.push(spent >= MONTHS_PER_YEAR ? `第 ${Math.floor(spent / MONTHS_PER_YEAR)} 年：寿元耗尽，坐化于洞府（龄 ${lifespan} 岁）。` : `第 ${spent || 1} 个月：寿元耗尽，坐化于洞府（龄 ${Math.round((age + spent / MONTHS_PER_YEAR) * 10) / 10} 岁）。`);
    const perYear = prep.pills ? 4 : 3;
    return {
      ...base, kind: "died", yearsElapsed: Math.floor(spent / MONTHS_PER_YEAR), monthsElapsed: spent, extraMonths: spent % MONTHS_PER_YEAR,
      daysElapsed: spent * DAYS_PER_MONTH, newDay: day + spent * DAYS_PER_MONTH,
      ageAfter, cultivationGain: Math.round((spent / MONTHS_PER_YEAR) * perYear), gainPct: Math.min(100, Math.round((spent / reqMonths) * 100)),
      deathYear: Math.ceil(spent / MONTHS_PER_YEAR), deathMonth: spent,
      reason: `寿元只余 ${formatDuration(remainingMonths)}，闭不满 ${formatDuration(reqMonths)}——${spent >= MONTHS_PER_YEAR ? `第 ${Math.floor(spent / MONTHS_PER_YEAR)} 年` : `第 ${spent || 1} 个月`}坐化。`,
      diary,
    };
  }

  if (intr) {
    const spent = Math.min(reqMonths, Math.max(0, intr.month - 1));
    const when = intr.month <= MONTHS_PER_YEAR ? "第 1 年" : `第 ${Math.ceil(intr.month / MONTHS_PER_YEAR)} 年`;
    diary.push(`第 1 个月：入洞府${focus ? `，${focus}` : "闭关"}。`);
    if (!prep.guards) diary.push("洞外无人护法。");
    if (!prep.wards) diary.push("洞府没有阵法禁制。");
    if (!prep.pills) diary.push("身边没带辟谷丹药。");
    diary.push(`${when}（第 ${intr.month} 个月）：${intr.by}破关而来——闭关中断。`);
    const ageAfter = Math.round((age + spent / MONTHS_PER_YEAR) * 10) / 10;
    return {
      ...base, kind: "interrupted", yearsElapsed: Math.floor(spent / MONTHS_PER_YEAR), monthsElapsed: spent, extraMonths: spent % MONTHS_PER_YEAR,
      daysElapsed: spent * DAYS_PER_MONTH, newDay: day + spent * DAYS_PER_MONTH,
      ageAfter, cultivationGain: Math.round((spent / MONTHS_PER_YEAR) * 9), gainPct: reqMonths ? Math.round((spent / reqMonths) * 100) : 0,
      interruptedBy: intr.by, reason: `第 ${intr.month} 个月被${intr.by}打断，只闭了 ${formatDuration(spent)}。`, diary,
    };
  }

  // 完整闭完
  const perYear = (fully ? 15 : 12) * (prep.pills ? 1.2 : 1);
  const gain = Math.round((reqMonths / MONTHS_PER_YEAR) * perYear);
  if (focus) diary.push(`第 1 个月：入洞府，${focus}。`);
  const marks = [120, 600, 1200, 2400, 3600].filter((m) => m < reqMonths);
  for (const m of marks) {
    diary.push(m === 120 ? "第 10 年：气息沉入丹田，外头的事渐渐听不见了。" : `第 ${m / MONTHS_PER_YEAR} 年：${m >= 1200 ? "人间换了几茬人，你的名字成了传闻。" : "山中无甲子，洞外草木青了又黄。"}`);
  }
  diary.push(reqMonths >= MONTHS_PER_YEAR ? `第 ${formatDuration(reqMonths)}：收功出关。` : `第 ${reqMonths} 个月：收功出关。`);
  const ageAfter = Math.round((age + reqMonths / MONTHS_PER_YEAR) * 10) / 10;
  return {
    ...base, kind: "completed", yearsElapsed: Math.floor(reqMonths / MONTHS_PER_YEAR), monthsElapsed: reqMonths, extraMonths: reqMonths % MONTHS_PER_YEAR,
    daysElapsed: reqMonths * DAYS_PER_MONTH, newDay: day + reqMonths * DAYS_PER_MONTH,
    ageAfter, cultivationGain: gain, gainPct: 100,
    reason: fully ? `准备万全，闭满 ${formatDuration(reqMonths)} 出关。` : `无人打搅，闭满 ${formatDuration(reqMonths)} 出关。`,
    diary,
  };
}
