/**
 * 世界时钟 —— 纯函数，零依赖（v2 · 六段时钟与固定事件档位）
 *
 * 2026-12-30（包 1 · 全局底座）：
 *   从 4 段（晨 / 午 / 暮 / 夜）升级为 6 段（凌晨 / 上午 / 中午 / 下午 / 傍晚 / 夜），
 *   并支持关键事件固定档位（如每日固定上午档 period=1 开庭）。
 *   老存档兼容：4 段旧档（无 clockVersion 或 clockVersion === 1）经 migrateLegacyClock
 *   平滑映射（0晨→1上午、1午→2中午、2暮→4傍晚、3夜→5夜），不崩不倒退。
 */

/** 一年十二月、一月三十日、一年三百六十日（与 seclusion.ts 保持一致） */
export const DAYS_PER_MONTH = 30;
export const MONTHS_PER_YEAR = 12;
export const DAYS_PER_YEAR = DAYS_PER_MONTH * MONTHS_PER_YEAR;
export type SeasonName = "春" | "夏" | "秋" | "冬";

export interface CalendarDate {
  /** 第几年，从 1 开始 */
  year: number;
  /** 第几月，1..12 */
  month: number;
  /** 当月第几日，1..30 */
  dayOfMonth: number;
  /** 季节：1-3 春，4-6 夏，7-9 秋，10-12 冬 */
  season: SeasonName;
}

/** 一天六段 */
export const PERIOD_NAMES = ["凌晨", "上午", "中午", "下午", "傍晚", "夜"] as const;
export const PERIODS_PER_DAY = PERIOD_NAMES.length;
/** 老 4 段存档 → 新 6 段索引映射表：晨→上午、午→中午、暮→傍晚、夜→夜 */
export const LEGACY_PERIOD_MAP: readonly number[] = [1, 2, 4, 5];
export const CLOCK_VERSION = 2 as const;
/** 单轮最多推进两天（6×2 = 12 段） */
export const MAX_PERIODS_PER_TURN = PERIODS_PER_DAY * 2;

export interface WorldClock {
  /** 第几日，从 1 开始 */
  day: number;
  /** 0=凌晨 1=上午 2=中午 3=下午 4=傍晚 5=夜（旧档 clockVersion=1 时为 0..3） */
  period: number;
  /** 2=六段时钟；缺失或 1 表示旧 4 段时钟 */
  clockVersion?: 1 | 2;
}

export const INITIAL_CLOCK: WorldClock = { day: 1, period: 0, clockVersion: CLOCK_VERSION };

/** 中文数字（1-999 够用；更大的数直接写阿拉伯数字，不硬凑） */
export function cnNumber(n: number): string {
  const d = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
  const x = Math.max(0, Math.trunc(n));
  if (x === 0) return "零";
  if (x < 10) return d[x];
  if (x < 20) return `十${x % 10 ? d[x % 10] : ""}`;
  if (x < 100) return `${d[Math.floor(x / 10)]}十${x % 10 ? d[x % 10] : ""}`;
  if (x < 1000) {
    const rest = x % 100;
    const tail = rest === 0 ? "" : rest < 10 ? `零${d[rest]}` : cnNumber(rest);
    return `${d[Math.floor(x / 100)]}百${tail}`;
  }
  return String(x);
}

/** 将旧 4 段 period（0–3）平滑映射到 6 段 period（0–5） */
export function migrateLegacyPeriod(legacyPeriod: number): number {
  const p = Number.isFinite(legacyPeriod) ? Math.max(0, Math.min(3, Math.trunc(legacyPeriod))) : 0;
  return LEGACY_PERIOD_MAP[p] ?? 1;
}

/**
 * 老存档时钟迁移入口（幂等）：
 *   - 已经是 clockVersion === 2 → 只做安全 clamp，不二次映射；
 *   - 缺失 clockVersion 或 clockVersion === 1 → 将 0..3 映射为 6 段并打标 clockVersion: 2。
 */
export function migrateLegacyClock(raw: unknown): WorldClock {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...INITIAL_CLOCK };
  const o = raw as Record<string, unknown>;
  const dayRaw = Number(o.day);
  const periodRaw = Number(o.period);
  const day = Number.isFinite(dayRaw) ? Math.max(1, Math.min(3_600_000, Math.trunc(dayRaw))) : 1;
  if (o.clockVersion === CLOCK_VERSION) {
    return {
      day,
      period: Number.isFinite(periodRaw) ? Math.max(0, Math.min(PERIODS_PER_DAY - 1, Math.trunc(periodRaw))) : 0,
      clockVersion: CLOCK_VERSION,
    };
  }
  const safePeriod = Number.isFinite(periodRaw) ? Math.trunc(periodRaw) : 0;
  // 若旧值已经在 4..5（异常或已写过新段位），只 clamp 不映射；0..3 按老 4 段平滑映射
  const mapped = safePeriod >= 0 && safePeriod <= 3
    ? migrateLegacyPeriod(safePeriod)
    : Math.max(0, Math.min(PERIODS_PER_DAY - 1, safePeriod));
  return { day, period: mapped, clockVersion: CLOCK_VERSION };
}

/** 容错归一化：数据库 Json 可能是旧档、字符串、缺字段、被手工改坏 */
export function normalizeClock(raw: unknown): WorldClock {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...INITIAL_CLOCK };
  const o = raw as Record<string, unknown>;
  if (o.clockVersion === 1) return migrateLegacyClock(o);
  const day = Number(o.day);
  const period = Number(o.period);
  return {
    day: Number.isFinite(day) ? Math.max(1, Math.min(3_600_000, Math.trunc(day))) : 1,
    period: Number.isFinite(period) ? Math.max(0, Math.min(PERIODS_PER_DAY - 1, Math.trunc(period))) : 0,
    clockVersion: CLOCK_VERSION,
  };
}

/** 时段名称（6 段安全取值） */
export function describePeriod(period: number): string {
  const idx = Number.isFinite(period) ? Math.max(0, Math.min(PERIODS_PER_DAY - 1, Math.trunc(period))) : 0;
  return PERIOD_NAMES[idx];
}

/** 是否夜间/微明暗景（凌晨=0、傍晚=4、夜=5） */
export function isNightPeriod(period: number): boolean {
  const idx = Number.isFinite(period) ? Math.max(0, Math.min(PERIODS_PER_DAY - 1, Math.trunc(period))) : 0;
  return idx === 0 || idx >= 4;
}

/** 是否深夜（夜=5，兼容巡夜/面具等夜间规则） */
export function isDeepNight(period: number): boolean {
  const idx = Number.isFinite(period) ? Math.max(0, Math.min(PERIODS_PER_DAY - 1, Math.trunc(period))) : 0;
  return idx === 5;
}

/** 从开局到现在的总段数，用来算跨了几日、有没有倒退 */
export function clockIndex(c: WorldClock): number {
  const n = normalizeClock(c);
  return (n.day - 1) * PERIODS_PER_DAY + n.period;
}

/**
 * 推进时间。任何行动至少推进 1 段。
 * 额外的段数来自动作代价（verbs.ts 的 costPeriods / 意图牌的 cost）。
 */
export function advanceClock(prev: WorldClock, periods: number): WorldClock {
  const p = normalizeClock(prev);
  const raw = Number(periods);
  const steps = Math.max(1, Math.min(MAX_PERIODS_PER_TURN, Number.isFinite(raw) ? Math.trunc(raw) : 1));
  const total = clockIndex(p) + steps;
  return {
    day: Math.floor(total / PERIODS_PER_DAY) + 1,
    period: total % PERIODS_PER_DAY,
    clockVersion: CLOCK_VERSION,
  };
}

/** 关键事件固定档位定义（供包 1 解离态与包 2 公堂等消费） */
export type FixedEventId = "court_session" | "morning_roll" | "night_patrol";

export interface FixedEventSlot {
  id: FixedEventId;
  label: string;
  /** 每天固定开始的时段索引（0–5） */
  startPeriod: number;
  /** 持续几段 */
  durationPeriods: number;
  /** 所属场景 */
  scene: "court" | "town" | "sect";
}

export const FIXED_EVENT_SLOTS: readonly FixedEventSlot[] = [
  { id: "court_session", label: "开庭", startPeriod: 1, durationPeriods: 1, scene: "court" },
  { id: "night_patrol", label: "当值", startPeriod: 5, durationPeriods: 1, scene: "town" },
];

/** 判断指定时刻是否处于某固定事件档位内 */
export function isFixedEventActive(eventId: FixedEventId, clock: unknown): boolean {
  const slot = FIXED_EVENT_SLOTS.find((s) => s.id === eventId);
  if (!slot) return false;
  const c = normalizeClock(clock);
  return c.period >= slot.startPeriod && c.period < slot.startPeriod + slot.durationPeriods;
}

/** 返回该时刻正在进行的全部固定事件档位 */
export function fixedEventsAt(clock: unknown): FixedEventSlot[] {
  const c = normalizeClock(clock);
  return FIXED_EVENT_SLOTS.filter((s) => c.period >= s.startPeriod && c.period < s.startPeriod + s.durationPeriods);
}

/** 返回下一场（含当前正在进行）该固定事件的时钟 */
export function nextFixedEventClock(eventId: FixedEventId, clock: unknown): WorldClock {
  const slot = FIXED_EVENT_SLOTS.find((s) => s.id === eventId);
  const c = normalizeClock(clock);
  if (!slot) return c;
  if (c.period <= slot.startPeriod) {
    return { day: c.day, period: slot.startPeriod, clockVersion: CLOCK_VERSION };
  }
  return { day: c.day + 1, period: slot.startPeriod, clockVersion: CLOCK_VERSION };
}

/**
 * 跨章开场时间校准。
 * 只认正文里的明确时间跳跃证据，不凭“醒了”擅自加天。
 */
export function inferOpeningClock(narrative: string, previous: unknown): WorldClock {
  const prev = normalizeClock(previous);
  const text = String(narrative || "");
  if (!text) return prev;

  const narration = text
    .split(/\n+/)
    .filter((line) => !/^\s*[“"「『]/.test(line))
    .join("\n");
  const laterDays = /(?:三日|3日|三天|3天)后/.test(narration) ? 3
    : /(?:两日|二日|2日|两天|2天)后/.test(narration) ? 2
      : /(?:数日|几日|数天|几天)后/.test(narration) ? 3
        : /(?:次日|翌日|第二天|第二日)(?:清晨|早晨|一早|天明|天亮|醒来|抵达|来到|动身)/.test(narration) ? 1
          : 0;
  if (laterDays > 0) {
    const nextPeriod = /(?:入夜|夜里|深夜)/.test(text) ? 5
      : /(?:黄昏|日暮|傍晚)/.test(text) ? 4
        : /(?:午后|下午)/.test(text) ? 3
          : /(?:中午|正午|午间)/.test(text) ? 2
            : 1; // 次日清晨默认上午档
    return { day: prev.day + laterDays, period: nextPeriod, clockVersion: CLOCK_VERSION };
  }

  const looksDawn = /(?:天光|天亮|天明|晨光|清晨|拂晓|破晓|日头要出来)/.test(text);
  const mentionsSleepOrLastNight = /(?:昨夜|昨晚|一夜|睡|醒)/.test(text);
  if (prev.period >= 4 && looksDawn && mentionsSleepOrLastNight) {
    return { day: prev.day + 1, period: 1, clockVersion: CLOCK_VERSION };
  }
  return prev;
}

export interface NarrativeTimeShift {
  years: number | null;
  days: number;
  vagueYears: boolean;
  evidence: string;
}

const CN_DIGITS: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5,
  六: 6, 七: 7, 八: 8, 九: 9,
};

export function parseDurationNumber(raw: string): number | null {
  const text = String(raw || "").trim();
  if (!text) return null;
  if (/^\d{1,4}$/.test(text)) return Number(text);
  if (/^十[一二三四五六七八九]?$/.test(text)) return text === "十" ? 10 : 10 + CN_DIGITS[text.slice(1)];
  if (/^[一二两三四五六七八九]$/.test(text)) return CN_DIGITS[text];
  if (/^二十[一二三四五六七八九]?$/.test(text)) return 20 + (text.length > 2 ? CN_DIGITS[text.slice(2)] : 0);
  if (/^三十[一二三四五六七八九]?$/.test(text)) return 30 + (text.length > 2 ? CN_DIGITS[text.slice(2)] : 0);
  if (/^[四五六七八九]十[一二三四五六七八九]?$/.test(text)) {
    return CN_DIGITS[text[0]] * 10 + (text.length > 2 ? CN_DIGITS[text.slice(2)] : 0);
  }
  if (/^[一二三四五六七八九]?百(?:零[一二三四五六七八九]|[一二三四五六七八九]?十[一二三四五六七八九]?)?$/.test(text)) {
    const hundred = CN_DIGITS[text[0]] || 1;
    const rest = text.slice(text.indexOf("百") + 1).replace(/^零/, "");
    return hundred * 100 + (rest ? parseDurationNumber(rest) || 0 : 0);
  }
  if (/^[一二三四五六七八九]?千(?:零[一二三四五六七八九]|[一二三四五六七八九]?百[零一二三四五六七八九]*|[一二三四五六七八九]?十[一二三四五六七八九]?)?$/.test(text)) {
    const thousand = CN_DIGITS[text[0]] || 1;
    const rest = text.slice(text.indexOf("千") + 1).replace(/^零/, "");
    return thousand * 1000 + (rest ? parseDurationNumber(rest) || 0 : 0);
  }
  return null;
}

export function extractNarrativeTimeShift(narrative: string): NarrativeTimeShift {
  const lines = String(narrative || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line && !/^\s*[“"「『]/.test(line));
  let years: number | null = null;
  let days = 0;
  let vagueYears = false;
  let evidence = "";

  for (const line of lines) {
    if (/三年前|五年前|多年前|数年前|当年|回想|回忆|记忆中/.test(line)) continue;
    const yearPattern = /([一二两三四五六七八九十百零\d]{1,6})\s*(?:年|载|春秋)(?:的)?(?:时间|光阴|岁月)?(?:之后|以后|后|过去|转瞬即逝|匆匆而过|一晃而过|弹指而过)/g;
    let match: RegExpExecArray | null;
    while ((match = yearPattern.exec(line))) {
      const value = parseDurationNumber(match[1]);
      if (value === null || value <= 0 || value > 10000) continue;
      if (/(?:再说|再议|再来|报仇|复仇|登门|挑战|约定|相约)/.test(line.slice(Math.max(0, match.index - 8), match.index + match[0].length + 10))) continue;
      if (!evidence) evidence = line.slice(0, 160);
      years = Math.max(years || 0, value);
    }
    if (/(?:数年|数年之后|几年后|数年以后|数载之后|几载之后|多年以后|多年之后|不知过了多少年|岁月匆匆)/.test(line)
      && !/(?:再说|再议|约定|相约)/.test(line)) {
      vagueYears = true;
      if (!evidence) evidence = line.slice(0, 160);
    }
    const dayPattern = /([一二两三四五六七八九十百零\d]{1,6})\s*(?:日|天)(?:之后|以后|后|过去)/g;
    while ((match = dayPattern.exec(line))) {
      const value = parseDurationNumber(match[1]);
      if (value === null || value <= 0 || value > 3650) continue;
      days = Math.max(days, value);
      if (!evidence) evidence = line.slice(0, 160);
    }
    if (/(?:次日|翌日|第二天|第二日)/.test(line) && !/(?:再说|再议|约定|相约)/.test(line)) {
      days = Math.max(days, 1);
      if (!evidence) evidence = line.slice(0, 160);
    }
  }
  return { years, days, vagueYears, evidence };
}

export function applyNarrativeTimeShift(previous: WorldClock, shift: NarrativeTimeShift): WorldClock {
  const prev = normalizeClock(previous);
  const extraDays = shift.days + (shift.years || 0) * DAYS_PER_YEAR;
  if (extraDays <= 0) return prev;
  return { ...prev, day: Math.max(prev.day, prev.day + extraDays), clockVersion: CLOCK_VERSION };
}

export function resolveOpeningClock(narrative: string, previous: unknown): WorldClock {
  const prev = normalizeClock(previous);
  const shift = extractNarrativeTimeShift(narrative);
  const inferred = inferOpeningClock(narrative, prev);
  const base = shift.days > 0 ? { ...prev, period: inferred.period, clockVersion: CLOCK_VERSION } : inferred;
  return applyNarrativeTimeShift(base, shift);
}

/** 连续整日（day ≥ 1）换算为年份历法（1 年 = 12 月 × 30 日 = 360 日） */
export function calendarOfDay(day: number): CalendarDate {
  const safeDay = Number.isFinite(day) && day >= 1 ? Math.trunc(day) : 1;
  const zero = safeDay - 1;
  const year = Math.floor(zero / DAYS_PER_YEAR) + 1;
  const dayOfYear = zero % DAYS_PER_YEAR;
  const month = Math.floor(dayOfYear / DAYS_PER_MONTH) + 1;
  const dayOfMonth = (dayOfYear % DAYS_PER_MONTH) + 1;
  const season: SeasonName = month <= 3 ? "春" : month <= 6 ? "夏" : month <= 9 ? "秋" : "冬";
  return { year, month, dayOfMonth, season };
}

/** 格式化故事日：默认「第 11 年 · 1 月 7 日」，compact 为「第11年1月7日」 */
export function formatCalendarDay(
  day: number,
  opts?: { compact?: boolean; withSeason?: boolean },
): string {
  const cal = calendarOfDay(day);
  if (opts?.compact) {
    return `第${cal.year}年${cal.month}月${cal.dayOfMonth}日${opts.withSeason ? `·${cal.season}` : ""}`;
  }
  return `第 ${cal.year} 年 · ${cal.month} 月 ${cal.dayOfMonth} 日${opts?.withSeason ? ` · ${cal.season}` : ""}`;
}

/** 格式化世界时钟：默认「第 11 年 · 1 月 7 日 · 上午」 */
export function formatCalendarClock(
  clock: WorldClock,
  opts?: { compact?: boolean; withSeason?: boolean },
): string {
  const p = normalizeClock(clock);
  const datePart = formatCalendarDay(p.day, opts);
  const periodPart = PERIOD_NAMES[p.period] || PERIOD_NAMES[0];
  return opts?.compact ? `${datePart}·${periodPart}` : `${datePart} · ${periodPart}`;
}

/** 历时 / 剩余时长格式化：370 → 1年又10日、45 → 1个月又15日、12 → 12日 */
export function formatDurationDays(days: number): string {
  const d = Number.isFinite(days) && days > 0 ? Math.trunc(days) : 0;
  if (d <= 0) return "0日";
  const years = Math.floor(d / DAYS_PER_YEAR);
  const rem = d % DAYS_PER_YEAR;
  const months = Math.floor(rem / DAYS_PER_MONTH);
  const restDays = rem % DAYS_PER_MONTH;
  const parts: string[] = [];
  if (years > 0) parts.push(`${years}年`);
  if (months > 0) parts.push(`${months}个月`);
  if (restDays > 0) parts.push(`${restDays}日`);
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]}又${parts[1]}`;
  return `${parts[0]}${parts[1]}又${parts[2]}`;
}

/** 玩家读的那一行：第 11 年 · 1 月 7 日 · 上午 */
export function describeClock(c: WorldClock): string {
  return formatCalendarClock(c);
}

/** 「时」行左半截：这一趟花了多久 */
export function describeCost(periods: number): string {
  const p = Math.max(1, Math.min(MAX_PERIODS_PER_TURN, Math.trunc(Number(periods) || 1)));
  if (p === 1) return "一刻";
  if (p === 3) return "半日";
  if (p === PERIODS_PER_DAY) return "一日";
  if (p < PERIODS_PER_DAY) return `${cnNumber(p)}刻`;
  const days = Math.floor(p / PERIODS_PER_DAY);
  const rest = p % PERIODS_PER_DAY;
  return rest ? `${cnNumber(days)}日又${cnNumber(rest)}刻` : `${cnNumber(days)}日`;
}

/** 「时」行：必定存在的一行 */
export function clockLine(prev: WorldClock, next: WorldClock, periods: number): string {
  const cost = describeCost(periods);
  const crossed = normalizeClock(next).day > normalizeClock(prev).day;
  return `时　${cost}　${describeClock(next)}${crossed ? "　（日子往前翻了一页）" : ""}`;
}
