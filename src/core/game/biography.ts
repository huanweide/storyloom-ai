/**
 * 个人记忆 · 传记（v3.38.0）
 *
 * 用户定调（2026-12-20）：
 *   「比如三章内传音都记住，然后每三章，总结一次，有价值的传音、交互都记住，
 *    没价值的视情况总结，作为个人长期记忆，可以说一个类似传记的地方查看，
 *    角色卡自述的地方查看；传记可以设置收录 20 个，那就是 20×3 = 60 章内容，
 *    每几个月总结也可以设置。」
 *
 * 三层记忆：
 *   ① 传音短期记忆（world-chat-memory）：每个周期内的传音逐句记着——默认 3 章内一句不落；
 *   ② 事件（NpcEvent）：谈长了（同线累计权重 ≥ 12）或谈成了要紧事，才落成一条 notable 经历；
 *   ③ 传记（本文件）：每 `every` 章（或每 `every` 个故事月，30 日算一月）让模型替每个人
 *      回望这段时间，把**有价值的**传音、交互、经历压成一段第一人称自述，按时间顺序存进
 *      `characterSheets[name].biography`。最多留 `maxEntries` 条（默认 20）——
 *      20 条 × 每 3 章 = 约 60 章的个人史；再久远的条目被新总结挤出（仍可从章节原文回看）。
 *
 * 全部是纯函数与提示词拼装，不碰数据库、不调模型（调用点在 writeChapterExperiences）。
 */

import { formatCalendarDay } from "./world-clock";

export type BiographyUnit = "chapters" | "months" | "words";

export interface BiographySettings {
  /** 每几个单位总结一次（默认 3） */
  every: number;
  /** 按章（默认）还是按故事内月份（30 日为一月） */
  unit: BiographyUnit;
  /** 传记最多保留几条（默认 20）；条数 × every = 大致覆盖的章数（20×3=60） */
  maxEntries: number;
}

export const DEFAULT_BIOGRAPHY_SETTINGS: BiographySettings = {
  every: 3,
  unit: "chapters",
  maxEntries: 20,
};

export const BIOGRAPHY_EVERY_MIN = 1;
export const BIOGRAPHY_EVERY_MAX = 24;
export const BIOGRAPHY_MAX_ENTRIES_MIN = 1;
export const BIOGRAPHY_MAX_ENTRIES_MAX = 80;
/** 故事内一个月按 30 日计（引擎不自带历法，这是「按月」口径的唯一约定） */
export const BIOGRAPHY_DAYS_PER_MONTH = 30;

export function normalizeBiographySettings(raw: unknown): BiographySettings {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const everyN = Math.floor(Number(o.every));
  const maxN = Math.floor(Number(o.maxEntries));
  return {
    every: Number.isFinite(everyN)
      ? Math.min(BIOGRAPHY_EVERY_MAX, Math.max(BIOGRAPHY_EVERY_MIN, everyN))
      : DEFAULT_BIOGRAPHY_SETTINGS.every,
    unit: o.unit === "months" ? "months" : o.unit === "words" ? "words" : "chapters",
    maxEntries: Number.isFinite(maxN)
      ? Math.min(BIOGRAPHY_MAX_ENTRIES_MAX, Math.max(BIOGRAPHY_MAX_ENTRIES_MIN, maxN))
      : DEFAULT_BIOGRAPHY_SETTINGS.maxEntries,
  };
}

export interface BiographyEntry {
  id: string;
  /** 这段自述覆盖的章节范围（含两端） */
  fromChapter: number;
  toChapter: number;
  /** 按月总结时覆盖的故事日范围（含两端） */
  fromDay?: number;
  toDay?: number;
  /** 第一人称自述，紧凑一段 */
  text: string;
  /** 写入时采纳的「有价值材料」条数（传音/事件/经历） */
  sources: number;
  /** 写下的时间（ISO） */
  at: string;
}

export interface BiographyMeta {
  /** 上次写入传记时的章/节 */
  lastChapter: number;
  /** 上次写入时的故事日（按月口径用） */
  lastDay?: number;
  /** 上次写入时所在的故事月（按月口径用） */
  lastMonth?: number;
  /** 上次写入时的累计字数（按万字口径用，兼容单节无上限模式） */
  lastWords?: number;
}

export function normalizeBiography(raw: unknown): BiographyEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: BiographyEntry[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const text = String(o.text ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
    if (!text) continue;
    const fromChapter = Math.max(0, Math.trunc(Number(o.fromChapter) || 0));
    const toChapter = Math.max(fromChapter, Math.trunc(Number(o.toChapter) || fromChapter));
    const entry: BiographyEntry = {
      id: String(o.id ?? "").trim().slice(0, 80) || `bio-${fromChapter}-${toChapter}-${out.length}`,
      fromChapter,
      toChapter,
      text,
      sources: Math.max(0, Math.trunc(Number(o.sources) || 0)),
      at: typeof o.at === "string" ? o.at.slice(0, 40) : "",
    };
    const fd = Number(o.fromDay);
    const td = Number(o.toDay);
    if (Number.isFinite(fd) && fd > 0) entry.fromDay = Math.trunc(fd);
    if (Number.isFinite(td) && td > 0) entry.toDay = Math.trunc(td);
    out.push(entry);
  }
  return out.slice(-BIOGRAPHY_MAX_ENTRIES_MAX);
}

export function biographyMetaOf(sheet: unknown): BiographyMeta {
  const s = sheet && typeof sheet === "object" ? (sheet as Record<string, any>) : {};
  const m = s.biographyMeta && typeof s.biographyMeta === "object" ? s.biographyMeta : {};
  return {
    lastChapter: Math.max(0, Math.trunc(Number(m.lastChapter) || 0)),
    ...(Number.isFinite(Number(m.lastDay)) && Number(m.lastDay) > 0 ? { lastDay: Math.trunc(Number(m.lastDay)) } : {}),
    ...(Number.isFinite(Number(m.lastMonth)) && Number(m.lastMonth) > 0 ? { lastMonth: Math.trunc(Number(m.lastMonth)) } : {}),
    ...(Number.isFinite(Number(m.lastWords)) && Number(m.lastWords) >= 0 ? { lastWords: Math.trunc(Number(m.lastWords)) } : {}),
  };
}

export function monthOfDay(day: number): number {
  const d = Math.max(1, Math.trunc(Number(day) || 1));
  return Math.floor((d - 1) / BIOGRAPHY_DAYS_PER_MONTH) + 1;
}

export interface BiographyPeriod {
  due: boolean;
  fromChapter: number;
  toChapter: number;
  fromDay?: number;
  toDay?: number;
  /** 按期总结后写回 sheet.biographyMeta 的新水位 */
  nextMeta: BiographyMeta;
}

/**
 * 到没到写传记的时候？
 *  · 按节/章：chapterIndex − lastChapter ≥ every → 到期（默认每 3 节/章）
 *  · 按万字（无界单节兼容）：totalWords − lastWords ≥ every × 10000 → 到期
 *  · 按月：故事月（30 日/月）− lastMonth ≥ every → 到期
 */
export function biographyPeriod(input: {
  settings?: unknown;
  chapterIndex: number;
  day?: number;
  totalWords?: number;
  meta?: BiographyMeta | null;
}): BiographyPeriod {
  const settings = normalizeBiographySettings(input.settings);
  const chapter = Math.max(0, Math.trunc(Number(input.chapterIndex) || 0));
  const day = Math.max(1, Math.trunc(Number(input.day) || 1));
  const totalWords = Math.max(0, Math.trunc(Number(input.totalWords) || 0));
  const meta = input.meta || { lastChapter: 0 };
  const lastChapter = Math.max(0, Math.trunc(Number(meta.lastChapter) || 0));
  const lastWords = Math.max(0, Math.trunc(Number(meta.lastWords) || 0));
  const month = monthOfDay(day);
  const fromChapter = Math.min(chapter || 1, lastChapter + 1);
  const toChapter = chapter;
  if (settings.unit === "words") {
    const step = settings.every * 10000;
    const due = totalWords - lastWords >= step && totalWords > 0;
    const lastDay = Number(meta.lastDay);
    const lastMonth = Number(meta.lastMonth);
    return {
      due,
      fromChapter: Math.max(1, lastChapter || chapter || 1),
      toChapter: Math.max(1, chapter || 1),
      ...(due && Number.isFinite(lastDay) && lastDay > 0 ? { fromDay: lastDay + 1, toDay: day } : due ? { fromDay: 1, toDay: day } : {}),
      nextMeta: {
        lastChapter: chapter,
        lastDay: day,
        ...(Number.isFinite(lastMonth) && lastMonth > 0 ? { lastMonth } : {}),
        lastWords: due ? totalWords : lastWords,
      },
    };
  }
  if (settings.unit === "months") {
    const lastMonth = Math.max(0, Math.trunc(Number(meta.lastMonth) || 0));
    const due = month - lastMonth >= settings.every && chapter > 0;
    return {
      due,
      fromChapter: lastChapter + 1,
      toChapter,
      ...(due ? { fromDay: (Number.isFinite(Number(meta.lastDay)) && Number(meta.lastDay) > 0 ? Math.trunc(Number(meta.lastDay)) + 1 : 1), toDay: day } : {}),
      nextMeta: { lastChapter: chapter, lastDay: day, lastMonth: due ? month : (lastMonth || undefined) as unknown as number, ...(lastWords > 0 ? { lastWords } : {}) },
    };
  }
  // 按节/章
  const lastDay = Number(meta.lastDay);
  const lastMonth = Number(meta.lastMonth);
  const due = chapter - lastChapter >= settings.every && chapter > 0;
  return {
    due,
    fromChapter: lastChapter + 1,
    toChapter,
    ...(due && Number.isFinite(lastDay) && lastDay > 0 ? { fromDay: lastDay + 1, toDay: day } : due ? { fromDay: 1, toDay: day } : {}),
    nextMeta: {
      lastChapter: chapter,
      ...(Number.isFinite(lastMonth) && lastMonth > 0 ? { lastMonth } : {}),
      lastDay: day,
      ...(totalWords > 0 ? { lastWords: due ? totalWords : lastWords } : {}),
    },
  };
}

/** 把一条新的自述接到传记末尾；超出 maxEntries 丢最老的（只留最近的一段人生）。 */
export function appendBiographyEntry(
  sheet: Record<string, any> | null | undefined,
  entry: BiographyEntry,
  maxEntries: number,
  nextMeta?: BiographyMeta
): Record<string, any> {
  const base: Record<string, any> = sheet && typeof sheet === "object" ? { ...sheet } : {};
  const cap = Math.min(BIOGRAPHY_MAX_ENTRIES_MAX, Math.max(BIOGRAPHY_MAX_ENTRIES_MIN, Math.trunc(Number(maxEntries) || DEFAULT_BIOGRAPHY_SETTINGS.maxEntries)));
  const list = [...normalizeBiography(base.biography), entry].slice(-cap);
  return {
    ...base,
    biography: list,
    // 旧字段 memory = 最近一段自传（聊天提示词 / 人物卡「他自己说的」继续读它）
    memory: entry.text,
    ...(nextMeta ? { biographyMeta: nextMeta } : {}),
  };
}

/** 没材料可写（或模型这次没写出来）时只推进水位，不编造条目。 */
export function advanceBiographyMeta(sheet: Record<string, any> | null | undefined, nextMeta: BiographyMeta): Record<string, any> {
  const base: Record<string, any> = sheet && typeof sheet === "object" ? { ...sheet } : {};
  return { ...base, biographyMeta: nextMeta };
}

/** 给聊天 / 正文提示词用：最近几段人生自述拼起来（没有就空串）。 */
export function biographyToPromptText(biography: unknown, limit = 3): string {
  const list = normalizeBiography(biography).slice(-Math.max(1, Math.trunc(limit)));
  return list.map((e) => e.text).join("；");
}

function clip(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** 总结提示词：只让他记住有价值的传音与交互；寒暄客套不写。 */
export function buildBiographyPrompt(input: {
  name: string;
  persona?: string;
  fromChapter: number;
  toChapter: number;
  fromDay?: number;
  toDay?: number;
  materials: string[];
  /** 低分量的零碎话数量（只做背景，不要求写） */
  lowValueCount?: number;
}): string {
  const dayRange = input.fromDay && input.toDay ? `（${formatCalendarDay(input.fromDay)}–${formatCalendarDay(input.toDay)}）` : "";
  const spanLabel = input.fromChapter === input.toChapter
    ? `第 ${input.toChapter} 节/章${dayRange}`
    : `第 ${input.fromChapter}–${input.toChapter} 章${dayRange}`;
  const lines = [
    `你是「${clip(input.name, 30)}」。请用你自己的口吻，把最近这段日子（${spanLabel}）写进你的「传记」——像过了些年回头看，只记你真正会记住的事。`,
    input.persona ? `你的身份与性子：${clip(input.persona, 200)}` : "",
    "写法：",
    "1. 第一人称，一段话，80–180 字；不要标题、编号、列表、JSON、引号包裹；只输出这一段自述。",
    "2. 只写有价值的：重要的人对你说过的话（承诺、交易、警告、求助、表白、翻脸、托付、生死相关）、你自己做成或失掉的事、关系变化、心里的起伏。",
    "3. 寒暄、客套、天气、重复的关心、说了跟没说一样的——不写；零碎的话只当背景。",
    `4. 不许编造材料里没有的事；用你当时的立场与感受去写（你可以误解、可以偏心），别写成全知旁白。`,
    input.lowValueCount && input.lowValueCount > 0 ? `（这段时间另有约 ${input.lowValueCount} 句零碎的寒暄应答，不必提。）` : "",
    "【这段时间里留下的材料（按时间先后；不一定都值得写）】",
    ...(input.materials.length ? input.materials : ["（这段日子平平淡淡，没有什么值得记的。）"]),
  ];
  return lines.filter(Boolean).join("\n");
}

/** 洗掉模型爱加的围栏/标签/引号，只留一段自述。 */
export function cleanBiographyText(raw: unknown, max = 220): string {
  let t = String(raw ?? "").trim();
  if (!t) return "";
  t = t.replace(/^```[a-zA-Z]*\s*/m, "").replace(/```\s*$/m, "").trim();
  t = t.replace(/^(传记|自述|我的传记|个人传记)\s*[:：]\s*/i, "");
  if ((t.startsWith("“") && t.endsWith("”")) || (t.startsWith("\"") && t.endsWith("\""))) {
    if (t.length > 2) t = t.slice(1, -1);
  }
  t = t.replace(/[#*_`]/g, "").replace(/\s+/g, " ").trim();
  return t.slice(0, Math.max(40, max));
}
