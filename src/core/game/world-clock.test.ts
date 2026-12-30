import { describe, it, expect } from "vitest";
import {
  CLOCK_VERSION,
  DAYS_PER_MONTH,
  DAYS_PER_YEAR,
  INITIAL_CLOCK,
  MONTHS_PER_YEAR,
  PERIOD_NAMES,
  PERIODS_PER_DAY,
  advanceClock,
  calendarOfDay,
  clockIndex,
  clockLine,
  cnNumber,
  describeClock,
  describeCost,
  extractNarrativeTimeShift,
  formatCalendarClock,
  formatCalendarDay,
  formatDurationDays,
  applyNarrativeTimeShift,
  inferOpeningClock,
  isNightPeriod,
  migrateLegacyClock,
  migrateLegacyPeriod,
  resolveOpeningClock,
  normalizeClock,
} from "./world-clock";

/** 旧实现：把轮次取模当十二时辰 */
const SHICHEN = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];
function legacyShichen(round: number): string {
  return `${SHICHEN[Math.max(0, round) % 12]}时`;
}

describe("世界时钟 · 判别测试（为什么必须换掉 round % 12）", () => {
  it("旧实现：同一轮里花一刻和花两天，显示的时辰一模一样", () => {
    expect(legacyShichen(3)).toBe(legacyShichen(3));
    expect(legacyShichen(15)).toBe(legacyShichen(3));
  });

  it("新实现：同一轮、不同代价，时间真的不一样，且不会倒流", () => {
    const a = advanceClock(INITIAL_CLOCK, 1);
    const b = advanceClock(INITIAL_CLOCK, 12);
    expect(describeClock(a)).not.toBe(describeClock(b));
    expect(clockIndex(b)).toBeGreaterThan(clockIndex(a));
  });
});

describe("六段时钟与老存档平滑兼容", () => {
  it("六段一日：凌晨→上午→中午→下午→傍晚→夜→次日凌晨", () => {
    expect(PERIODS_PER_DAY).toBe(6);
    expect(PERIOD_NAMES).toEqual(["凌晨", "上午", "中午", "下午", "傍晚", "夜"]);
    let c = INITIAL_CLOCK;
    const seen: string[] = [describeClock(c)];
    for (let i = 0; i < 6; i += 1) {
      c = advanceClock(c, 1);
      seen.push(describeClock(c));
    }
    expect(seen).toEqual([
      "第 1 年 · 1 月 1 日 · 凌晨",
      "第 1 年 · 1 月 1 日 · 上午",
      "第 1 年 · 1 月 1 日 · 中午",
      "第 1 年 · 1 月 1 日 · 下午",
      "第 1 年 · 1 月 1 日 · 傍晚",
      "第 1 年 · 1 月 1 日 · 夜",
      "第 1 年 · 1 月 2 日 · 凌晨",
    ]);
  });

  it("老存档 4 段（0–3）平滑映射到 6 段，不崩不倒退且幂等", () => {
    expect(migrateLegacyPeriod(0)).toBe(1); // 晨 → 上午
    expect(migrateLegacyPeriod(1)).toBe(2); // 午 → 中午
    expect(migrateLegacyPeriod(2)).toBe(4); // 暮 → 傍晚
    expect(migrateLegacyPeriod(3)).toBe(5); // 夜 → 夜

    const migrated = migrateLegacyClock({ day: 3, period: 2 });
    expect(migrated).toEqual({ day: 3, period: 4, clockVersion: CLOCK_VERSION });
    // 再次迁移幂等，不二次偏移
    expect(migrateLegacyClock(migrated)).toEqual(migrated);
    // 显式 clockVersion: 1 传入 normalizeClock 也会平滑升级
    expect(normalizeClock({ day: 2, period: 3, clockVersion: 1 })).toEqual({ day: 2, period: 5, clockVersion: 2 });
    // 夜间判据
    expect(isNightPeriod(0)).toBe(true);
    expect(isNightPeriod(1)).toBe(false);
    expect(isNightPeriod(3)).toBe(false);
    expect(isNightPeriod(4)).toBe(true);
    expect(isNightPeriod(5)).toBe(true);
  });

  it("任何行动至少推进一段：站着不动时间也往前", () => {
    expect(advanceClock(INITIAL_CLOCK, 0)).toEqual({ day: 1, period: 1, clockVersion: 2 });
    expect(advanceClock(INITIAL_CLOCK, -5)).toEqual({ day: 1, period: 1, clockVersion: 2 });
  });

  it("单轮上限两天（12 段），不会一跳半年", () => {
    const c = advanceClock(INITIAL_CLOCK, 999);
    expect(clockIndex(c) - clockIndex(INITIAL_CLOCK)).toBe(12);
    expect(describeClock(c)).toBe("第 1 年 · 1 月 3 日 · 凌晨");
  });

  it("代价是数据不是规则：3 段＝半日，6 段＝一日", () => {
    expect(describeCost(3)).toBe("半日");
    expect(describeCost(6)).toBe("一日");
    expect(describeClock(advanceClock(INITIAL_CLOCK, 3))).toBe("第 1 年 · 1 月 1 日 · 下午");
    expect(describeClock(advanceClock(INITIAL_CLOCK, 6))).toBe("第 1 年 · 1 月 2 日 · 凌晨");
  });
});

describe("跨章开场时间", () => {
  it("深夜后写天亮醒来 → 次日上午", () => {
    expect(inferOpeningClock("天光从云缝里漏下来时，你醒了。昨夜的血迹已经干了。", { day: 1, period: 5, clockVersion: 2 }))
      .toEqual({ day: 2, period: 1, clockVersion: 2 });
  });

  it("明确写三日后 → 日期推进；普通对话里的明天不改变时间", () => {
    expect(inferOpeningClock("三日后，你来到山脚药庐。", { day: 2, period: 2, clockVersion: 2 }))
      .toEqual({ day: 5, period: 1, clockVersion: 2 });
    expect(inferOpeningClock("她说明天再去药庐，此刻先休息。", { day: 2, period: 2, clockVersion: 2 }))
      .toEqual({ day: 2, period: 2, clockVersion: 2 });
  });

  it("对话里的“改日再战/次日他会来”不跳天", () => {
    const text = "“改日再战。”他收剑退后，“次日我会派人送来解药。”\n你站在原地没有动。";
    expect(inferOpeningClock(text, { day: 2, period: 2, clockVersion: 2 })).toEqual({ day: 2, period: 2, clockVersion: 2 });
  });

  it("只是从下午继续行动，不凭“醒来/天亮”以外的词跳天", () => {
    expect(inferOpeningClock("你沿着山路继续走，风从林间穿过。", { day: 2, period: 3, clockVersion: 2 }))
      .toEqual({ day: 2, period: 3, clockVersion: 2 });
  });
});

describe("容错与文案", () => {
  it("脏存档不炸：null / 字符串 / 越界都归一到合法值", () => {
    expect(normalizeClock(null)).toEqual(INITIAL_CLOCK);
    expect(normalizeClock("第一日")).toEqual(INITIAL_CLOCK);
    expect(normalizeClock({ day: -3, period: 99, clockVersion: 2 })).toEqual({ day: 1, period: 5, clockVersion: 2 });
    expect(normalizeClock({ day: 2.9, period: 1.8, clockVersion: 2 })).toEqual({ day: 2, period: 1, clockVersion: 2 });
  });

  it("时行必定存在，跨日会点明", () => {
    const line = clockLine(INITIAL_CLOCK, advanceClock(INITIAL_CLOCK, 3), 3);
    expect(line).toContain("时　");
    expect(line).toContain("半日");
    expect(line).toContain("第 1 年 · 1 月 1 日 · 下午");
    expect(clockLine(INITIAL_CLOCK, advanceClock(INITIAL_CLOCK, 6), 6)).toContain("日子往前翻了一页");
  });

  it("中文数字与六段名", () => {
    expect(cnNumber(1)).toBe("一");
    expect(cnNumber(10)).toBe("十");
    expect(cnNumber(23)).toBe("二十三");
    expect(cnNumber(105)).toBe("一百零五");
    expect(PERIOD_NAMES).toHaveLength(6);
  });
});

describe("正文明确时间跳跃", () => {
  it("识别三年后/三日后与数年，不把一章或年龄当时间跨度", () => {
    expect(extractNarrativeTimeShift("三年后，春草又长满了山门。").years).toBe(3);
    expect(extractNarrativeTimeShift("三年之后，他再次回到这里。").years).toBe(3);
    expect(extractNarrativeTimeShift("三年时间过去，孩子已经长高。").years).toBe(3);
    expect(extractNarrativeTimeShift("百年后，山门依旧。").years).toBe(100);
    expect(extractNarrativeTimeShift("三日后，雪停了。").days).toBe(3);
    expect(extractNarrativeTimeShift("数年过去，孩子已经长高。").vagueYears).toBe(true);
    expect(extractNarrativeTimeShift("第三章里，他十八岁。").years).toBeNull();
  });

  it("排除对话里的未来约定与三年前回忆", () => {
    const dialogue = "“三年后再战，我会在山顶等你。”";
    expect(extractNarrativeTimeShift(dialogue).years).toBeNull();
    expect(extractNarrativeTimeShift("三年前，他曾来过这座城。").years).toBeNull();
    expect(extractNarrativeTimeShift("他在心里说：三年后再说吧。").years).toBeNull();
  });

  it("开章任意日数只结算一次，次日与深夜天亮仍走专用推断", () => {
    expect(resolveOpeningClock("三日后，他醒来。", { day: 1, period: 5, clockVersion: 2 })).toEqual({ day: 4, period: 1, clockVersion: 2 });
    expect(resolveOpeningClock("五日后，他抵达山门。", { day: 1, period: 0, clockVersion: 2 }).day).toBe(6);
    expect(resolveOpeningClock("次日清晨，他醒来。", { day: 1, period: 5, clockVersion: 2 }).day).toBe(2);
    expect(resolveOpeningClock("天光漏下，他醒了，昨夜的火已经熄了。", { day: 1, period: 5, clockVersion: 2 }).day).toBe(2);
  });

  it("明确跨年落到时钟，只增不减；数年不擅自换算天数", () => {
    const shift = extractNarrativeTimeShift("三年后，春风再起。");
    expect(applyNarrativeTimeShift({ day: 10, period: 2, clockVersion: 2 }, shift).day).toBe(1090);
    const vague = extractNarrativeTimeShift("数年过去，山门依旧。");
    expect(applyNarrativeTimeShift({ day: 10, period: 2, clockVersion: 2 }, vague).day).toBe(10);
  });
});

describe("年份历法换算与格式化（1 年 = 12 月 × 30 日 = 360 日）", () => {
  it("历法常量与 seclusion.ts 一致", () => {
    expect(DAYS_PER_MONTH).toBe(30);
    expect(MONTHS_PER_YEAR).toBe(12);
    expect(DAYS_PER_YEAR).toBe(360);
  });

  it("关键边界日准确换算：1 / 30 / 31 / 360 / 361 / 3000 / 3607", () => {
    expect(calendarOfDay(1)).toEqual({ year: 1, month: 1, dayOfMonth: 1, season: "春" });
    expect(calendarOfDay(30)).toEqual({ year: 1, month: 1, dayOfMonth: 30, season: "春" });
    expect(calendarOfDay(31)).toEqual({ year: 1, month: 2, dayOfMonth: 1, season: "春" });
    expect(calendarOfDay(90)).toEqual({ year: 1, month: 3, dayOfMonth: 30, season: "春" });
    expect(calendarOfDay(91)).toEqual({ year: 1, month: 4, dayOfMonth: 1, season: "夏" });
    expect(calendarOfDay(181)).toEqual({ year: 1, month: 7, dayOfMonth: 1, season: "秋" });
    expect(calendarOfDay(271)).toEqual({ year: 1, month: 10, dayOfMonth: 1, season: "冬" });
    expect(calendarOfDay(360)).toEqual({ year: 1, month: 12, dayOfMonth: 30, season: "冬" });
    expect(calendarOfDay(361)).toEqual({ year: 2, month: 1, dayOfMonth: 1, season: "春" });
    // 2880 (8年) + 120 (4个月×30日) = 3000 → 第 9 年 4 月 30 日（夏）
    expect(calendarOfDay(3000)).toEqual({ year: 9, month: 4, dayOfMonth: 30, season: "夏" });
    // 3600 (10年) + 7 = 3607 → 第 11 年 1 月 7 日（春）
    expect(calendarOfDay(3607)).toEqual({ year: 11, month: 1, dayOfMonth: 7, season: "春" });
  });

  it("非法 / 0 / 负数 / 小数容错到第 1 年 1 月 1 日", () => {
    expect(calendarOfDay(0)).toEqual({ year: 1, month: 1, dayOfMonth: 1, season: "春" });
    expect(calendarOfDay(-10)).toEqual({ year: 1, month: 1, dayOfMonth: 1, season: "春" });
    expect(calendarOfDay(Number.NaN)).toEqual({ year: 1, month: 1, dayOfMonth: 1, season: "春" });
    expect(calendarOfDay(Number.POSITIVE_INFINITY)).toEqual({ year: 1, month: 1, dayOfMonth: 1, season: "春" });
    expect(calendarOfDay(3607.9)).toEqual({ year: 11, month: 1, dayOfMonth: 7, season: "春" });
  });

  it("formatCalendarDay / formatCalendarClock / describeClock 输出年份历法", () => {
    expect(formatCalendarDay(3607)).toBe("第 11 年 · 1 月 7 日");
    expect(formatCalendarDay(3607, { compact: true })).toBe("第11年1月7日");
    expect(formatCalendarDay(3607, { withSeason: true })).toBe("第 11 年 · 1 月 7 日 · 春");
    expect(formatCalendarDay(3607, { compact: true, withSeason: true })).toBe("第11年1月7日·春");
    expect(formatCalendarClock({ day: 3607, period: 1, clockVersion: 2 })).toBe("第 11 年 · 1 月 7 日 · 上午");
    expect(formatCalendarClock({ day: 3607, period: 1, clockVersion: 2 }, { compact: true })).toBe("第11年1月7日·上午");
    expect(describeClock({ day: 3607, period: 1, clockVersion: 2 })).toBe("第 11 年 · 1 月 7 日 · 上午");
    // 老存档 4 段（period=0 晨 → 上午）经 describeClock 自动升级且按年份展示
    expect(describeClock({ day: 3607, period: 0, clockVersion: 1 })).toBe("第 11 年 · 1 月 7 日 · 上午");
  });

  it("formatDurationDays 正确转换历时与剩余时长", () => {
    expect(formatDurationDays(0)).toBe("0日");
    expect(formatDurationDays(-7)).toBe("0日");
    expect(formatDurationDays(Number.NaN)).toBe("0日");
    expect(formatDurationDays(12)).toBe("12日");
    expect(formatDurationDays(30)).toBe("1个月");
    expect(formatDurationDays(45)).toBe("1个月又15日");
    expect(formatDurationDays(360)).toBe("1年");
    expect(formatDurationDays(370)).toBe("1年又10日");
    expect(formatDurationDays(390)).toBe("1年又1个月");
    expect(formatDurationDays(395)).toBe("1年1个月又5日");
  });
});
