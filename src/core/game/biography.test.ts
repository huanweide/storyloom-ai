import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  BIOGRAPHY_DAYS_PER_MONTH,
  BIOGRAPHY_EVERY_MAX,
  BIOGRAPHY_MAX_ENTRIES_MAX,
  DEFAULT_BIOGRAPHY_SETTINGS,
  advanceBiographyMeta,
  appendBiographyEntry,
  biographyMetaOf,
  biographyPeriod,
  biographyToPromptText,
  buildBiographyPrompt,
  cleanBiographyText,
  monthOfDay,
  normalizeBiography,
  normalizeBiographySettings,
  type BiographyEntry,
} from "./biography";
import { DEFAULT_WORLD_SETTINGS, normalizeWorldSettings } from "./npc-line";

const root = path.join(__dirname, "..", "..", "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
const entry = (over: Partial<BiographyEntry> = {}): BiographyEntry => ({
  id: "bio-3",
  fromChapter: 1,
  toChapter: 3,
  text: "这三个月我替人看炉子，把药钱还了一半。有人答应我事成之后放我走。",
  sources: 4,
  at: "2026-12-20T00:00:00.000Z",
  ...over,
});

describe("传记设置：默认 每 3 章总结 · 最多 20 条（≈60 章）", () => {
  it("没设置过 → 默认值；坏值夹回边界；单位只认 chapters/months", () => {
    expect(DEFAULT_BIOGRAPHY_SETTINGS).toEqual({ every: 3, unit: "chapters", maxEntries: 20 });
    expect(normalizeBiographySettings(undefined)).toEqual(DEFAULT_BIOGRAPHY_SETTINGS);
    expect(normalizeBiographySettings("坏")).toEqual(DEFAULT_BIOGRAPHY_SETTINGS);
    expect(normalizeBiographySettings({ every: 0, unit: "years", maxEntries: 999 })).toEqual({
      every: 1, unit: "chapters", maxEntries: BIOGRAPHY_MAX_ENTRIES_MAX,
    });
    expect(normalizeBiographySettings({ every: 99, unit: "months", maxEntries: 0 })).toEqual({
      every: BIOGRAPHY_EVERY_MAX, unit: "months", maxEntries: 1,
    });
    expect(normalizeBiographySettings({ every: 2, unit: "words", maxEntries: 10 })).toEqual({
      every: 2, unit: "words", maxEntries: 10,
    });
    expect(normalizeBiographySettings({ every: "6", maxEntries: "8" })).toEqual({ every: 6, unit: "chapters", maxEntries: 8 });
  });

  it("按万字（无界单节模式）：章号不变也能在累计字数达标时触发传记，未达标不触发", () => {
    const s = { every: 2, unit: "words" as const, maxEntries: 20 };
    const p1 = biographyPeriod({ settings: s, chapterIndex: 18, day: 1, totalWords: 15000, meta: { lastChapter: 18, lastWords: 0 } });
    expect(p1.due).toBe(false);
    const p2 = biographyPeriod({ settings: s, chapterIndex: 18, day: 2, totalWords: 21000, meta: p1.nextMeta });
    expect(p2.due).toBe(true);
    expect(p2.nextMeta.lastWords).toBe(21000);
    const p3 = biographyPeriod({ settings: s, chapterIndex: 18, day: 2, totalWords: 35000, meta: p2.nextMeta });
    expect(p3.due).toBe(false);
  });

  it("进 WorldSettings：默认就带传记设置；老档没有 biography 也补默认；改了不被冲掉", () => {
    expect(DEFAULT_WORLD_SETTINGS.biography).toEqual(DEFAULT_BIOGRAPHY_SETTINGS);
    expect(normalizeWorldSettings(undefined).biography).toEqual(DEFAULT_BIOGRAPHY_SETTINGS);
    expect(normalizeWorldSettings({ allLive: false, biography: { every: 5, unit: "months", maxEntries: 12 } }).biography)
      .toEqual({ every: 5, unit: "months", maxEntries: 12 });
    // 其它字段没丢
    expect(normalizeWorldSettings({ allLive: false, biography: { every: 5 } }).allLive).toBe(false);
  });
});

describe("传记 · 到期判定", () => {
  it("按章（默认每 3 章）：第 1、2 章不写；第 3 章写第 1–3 章；之后 4、5 不写，第 6 章写第 4–6 章", () => {
    const s = DEFAULT_BIOGRAPHY_SETTINGS;
    expect(biographyPeriod({ settings: s, chapterIndex: 1 }).due).toBe(false);
    expect(biographyPeriod({ settings: s, chapterIndex: 2 }).due).toBe(false);
    const c3 = biographyPeriod({ settings: s, chapterIndex: 3, day: 12 });
    expect(c3).toMatchObject({ due: true, fromChapter: 1, toChapter: 3 });
    expect(c3.nextMeta).toMatchObject({ lastChapter: 3 });
    const meta = c3.nextMeta;
    expect(biographyPeriod({ settings: s, chapterIndex: 4, meta }).due).toBe(false);
    expect(biographyPeriod({ settings: s, chapterIndex: 5, meta }).due).toBe(false);
    const c6 = biographyPeriod({ settings: s, chapterIndex: 6, day: 30, meta });
    expect(c6).toMatchObject({ due: true, fromChapter: 4, toChapter: 6, fromDay: 13, toDay: 30 });
    expect(c6.nextMeta.lastChapter).toBe(6);
  });

  it("每 1 章就写：每章都到期；每 5 章：第 5、10 章到期；第 0 章永不写", () => {
    const every1 = normalizeBiographySettings({ every: 1 });
    expect(biographyPeriod({ settings: every1, chapterIndex: 1 }).due).toBe(true);
    expect(biographyPeriod({ settings: every1, chapterIndex: 1, meta: { lastChapter: 1 } }).due).toBe(false);
    const every5 = normalizeBiographySettings({ every: 5 });
    expect(biographyPeriod({ settings: every5, chapterIndex: 4 }).due).toBe(false);
    expect(biographyPeriod({ settings: every5, chapterIndex: 5 }).due).toBe(true);
    expect(biographyPeriod({ settings: every5, chapterIndex: 10, meta: { lastChapter: 5 } })).toMatchObject({ due: true, fromChapter: 6, toChapter: 10 });
    expect(biographyPeriod({ settings: every1, chapterIndex: 0 }).due).toBe(false);
  });

  it("按月：30 日算 1 月；每 3 个故事月到期一次；一个月内多章只写一次；范围接着上次的故事日", () => {
    expect(BIOGRAPHY_DAYS_PER_MONTH).toBe(30);
    expect(monthOfDay(1)).toBe(1);
    expect(monthOfDay(30)).toBe(1);
    expect(monthOfDay(31)).toBe(2);
    expect(monthOfDay(90)).toBe(3);
    expect(monthOfDay(91)).toBe(4);
    const s = normalizeBiographySettings({ every: 3, unit: "months" });
    expect(biographyPeriod({ settings: s, chapterIndex: 2, day: 59 }).due).toBe(false);
    const m3 = biographyPeriod({ settings: s, chapterIndex: 4, day: 90 });
    expect(m3).toMatchObject({ due: true, fromChapter: 1, toChapter: 4, fromDay: 1, toDay: 90 });
    expect(m3.nextMeta.lastMonth).toBe(3);
    expect(biographyPeriod({ settings: s, chapterIndex: 5, day: 95, meta: m3.nextMeta }).due).toBe(false);
    expect(biographyPeriod({ settings: s, chapterIndex: 6, day: 120, meta: m3.nextMeta }).due).toBe(false);
    const m6 = biographyPeriod({ settings: s, chapterIndex: 7, day: 175, meta: m3.nextMeta });
    expect(m6).toMatchObject({ due: true, fromDay: 91, toDay: 175 });
    expect(m6.nextMeta.lastMonth).toBe(6);
  });
});

describe("传记 · 写入、封顶与读档", () => {
  it("追加一条：接在末尾，memory 变最新自传，旧字段/其它内容不丢，水位写回", () => {
    const sheet: any = { name: "墨渊", role: "神君", memory: "旧的自述", biography: [entry({ id: "bio-0", fromChapter: 0, toChapter: 0, text: "旧的一段。" })] };
    const next = appendBiographyEntry(sheet, entry(), 20, { lastChapter: 3, lastDay: 12 });
    expect(next.name).toBe("墨渊");
    expect(next.role).toBe("神君");
    expect(next.memory).toBe(entry().text);
    expect(next.biography.map((b: BiographyEntry) => b.id)).toEqual(["bio-0", "bio-3"]);
    expect(next.biographyMeta).toEqual({ lastChapter: 3, lastDay: 12 });
    // 不改原对象
    expect(sheet.biography).toHaveLength(1);
    expect(sheet.memory).toBe("旧的自述");
  });

  it("超过 maxEntries 丢最旧的：20 条 × 每 3 章 = 只留最近 60 章（第 1–3 章的被第 61–63 章挤出）", () => {
    let sh: any = { name: "青鸾" };
    for (let n = 0; n < 21; n++) {
      sh = appendBiographyEntry(
        sh,
        entry({ id: `bio-${n}`, fromChapter: n * 3 + 1, toChapter: n * 3 + 3, text: `第 ${n} 段人生。` }),
        20
      );
    }
    expect(sh.biography).toHaveLength(20);
    expect(sh.biography[0].fromChapter).toBe(4); // 第 1–3 章那段被挤掉
    expect(sh.biography[19].toChapter).toBe(63);
    // 上限可改小
    const cap3 = appendBiographyEntry({ biography: sh.biography }, entry({ id: "new" }), 3);
    expect(cap3.biography.map((b: BiographyEntry) => b.id)).toEqual(["bio-19", "bio-20", "new"]);
  });

  it("没材料/没写成：只推水位，不编造条目", () => {
    const sh: any = advanceBiographyMeta({ name: "周伯", biography: [entry()] }, { lastChapter: 6, lastDay: 30 });
    expect(sh.biography).toHaveLength(1);
    expect(sh.biographyMeta).toEqual({ lastChapter: 6, lastDay: 30 });
    expect(sh.memory).toBeUndefined();
    expect(biographyMetaOf(null)).toEqual({ lastChapter: 0 });
    expect(biographyMetaOf({ biographyMeta: { lastChapter: "bad", lastDay: -2 } })).toEqual({ lastChapter: 0 });
  });

  it("normalize：脏条目丢弃、空 text 丢弃、章节顺序修正、超上限截尾", () => {
    const raw: any[] = [null, { text: "" }, { text: "  " }, { text: "好的一段。", fromChapter: 5, toChapter: 2, sources: "3", at: 12 }];
    const good = normalizeBiography(raw);
    expect(good).toHaveLength(1);
    expect(good[0]).toMatchObject({ text: "好的一段。", fromChapter: 5, toChapter: 5, sources: 3, at: "" });
    for (let i = 0; i < 100; i++) raw.push({ id: `b${i}`, fromChapter: i, toChapter: i, text: `第${i}段。` });
    const out = normalizeBiography(raw);
    expect(out).toHaveLength(BIOGRAPHY_MAX_ENTRIES_MAX);
    expect(out[0].text).toBe("第20段。");
    expect(out[out.length - 1].text).toBe("第99段。");
    expect(normalizeBiography("坏")).toEqual([]);
  });

  it("提示词摘要：取最近几段；空就空串", () => {
    const list = [1, 2, 3, 4].map((n) => entry({ id: `b${n}`, text: `自述${n}` }));
    expect(biographyToPromptText(list, 2)).toBe("自述3；自述4");
    expect(biographyToPromptText([], 3)).toBe("");
    expect(biographyToPromptText(undefined)).toBe("");
  });
});

describe("传记 · 给模型的话与清洗", () => {
  it("提示词：第一人称自述、只写有价值的、寒暄客套不写、不许编造；材料原样列入；零碎话只提数量", () => {
    const p = buildBiographyPrompt({
      name: "墨渊",
      persona: "玄天神宫神君；寡言务实",
      fromChapter: 4,
      toChapter: 6,
      fromDay: 13,
      toDay: 30,
      materials: ["- 第5轮 阮白对我说：「药钱我放你桌上了，别又忘了收。」", "- 第6章我自己记下的：「我答应她三日后放人。」"],
      lowValueCount: 7,
    });
    expect(p).toContain("你是「墨渊」");
    expect(p).toContain("第 4–6 章");
    expect(p).toContain("第 1 年 · 1 月 13 日–第 1 年 · 1 月 30 日");
    expect(p).toContain("玄天神宫神君；寡言务实");
    expect(p).toContain("第一人称");
    expect(p).toContain("80–180 字");
    expect(p).toContain("只写有价值的");
    expect(p).toContain("寒暄、客套、天气");
    expect(p).toContain("不许编造");
    expect(p).toContain("约 7 句零碎的寒暄");
    expect(p).toContain("药钱我放你桌上了");
    expect(p).toContain("我答应她三日后放人");
    expect(p).not.toContain("```");
  });

  it("没有材料也给得成提示词（平淡的一段）；没 persona 不出空行", () => {
    const p = buildBiographyPrompt({ name: "周伯", fromChapter: 1, toChapter: 3, materials: [] });
    expect(p).toContain("平平淡淡");
    expect(p).not.toContain("你的身份与性子");
    expect(p).not.toContain("零碎的寒暄");
  });

  it("清洗：去围栏/标题前缀/包裹引号/星号，压空白，截到上限", () => {
    expect(cleanBiographyText("```markdown\n传记：**那一夜**我把药钱还了一半，\n没求任何人。```")).toBe("那一夜我把药钱还了一半， 没求任何人。");
    expect(cleanBiographyText("“我记下了。”")).toBe("我记下了。");
    expect(cleanBiographyText("自述: 好。")).toBe("好。");
    expect(cleanBiographyText("   ")).toBe("");
    expect(cleanBiographyText("长".repeat(500)).length).toBe(220);
  });
});

describe("传记 · 接线（纯源码断言）", () => {
  const engine = read("src/core/game/game-engine.ts");
  const ext = read("src/core/game/session-extensions.ts");
  const memoryRoute = read("src/app/api/game/world/memory/route.ts");
  const person = read("src/components/game/saga/PersonPanel.tsx");
  const sheet = read("src/components/game/saga/CharacterSheetPanel.tsx");
  const route = read("src/app/api/game/saga/[sagaId]/characters/route.ts");

  it("过章后按周期替有来往的人写传记：材料来自他自己的传音/经历/事件，写到 sheet.biography 并清掉已回望的传音", () => {
    expect(engine).toContain('from "./biography"');
    expect(engine).toContain("const bioSettings = normalizeWorldSettings(saga?.worldSettings).biography;");
    expect(engine).toContain("biographyPeriod({ settings: bioSettings, chapterIndex: chapter.index, day: storyDay, totalWords: totalSagaWords, meta: biographyMetaOf(baseSheet) })");
    expect(engine).toContain("buildBiographyPrompt({");
    expect(engine).toContain("target[item.npcName] = appendBiographyEntry(cur, item.entry, bioSettings.maxEntries, item.nextMeta);");
    expect(engine).toContain("stateWriter.updateSession");
    expect(engine).toContain("chatMemory: remainMemory");
    // 旧的「每章都把 notable 传音并进前 3 位 NPC 的 memory」已退役
    expect(engine).not.toContain("buildMemorySummaryPrompt(");
    expect(engine).not.toContain("第 1 期过章提炼");
  });

  it("世界设置带 biography；跨章携带整份传音短期记忆（默认 3 章内的都留着）", () => {
    expect(read("src/core/game/npc-line.ts")).toContain("biography: BiographySettings;");
    expect(ext).toContain("{ chatMemory: normalizeChatMemory(ext.chatMemory) }");
    expect(ext).not.toContain("normalizeChatMemory(ext.chatMemory).slice(-80)");
  });

  it("记忆接口回传记；人物卡「记忆」里能看传记；角色面板能改周期与条数（PATCH 走 world.biography）", () => {
    expect(memoryRoute).toContain('import { biographyToPromptText, normalizeBiography } from "@/core/game/biography";');
    expect(memoryRoute).toContain("const biography = normalizeBiography(sheets[name]?.biography);");
    expect(memoryRoute).toContain("biography,");
    expect(person).toContain("biography?: Array<{ id: string; fromChapter: number; toChapter: number;");
    expect(person).toContain("memory.biography.slice().reverse().map((b) => (");
    expect(person).toContain("个人长期记忆 · 他自己回望写下的");
    expect(person).toContain("memory?.longTerm && !(memory.biography?.length)");
    expect(sheet).toContain("const saveBiography = async () => {");
    expect(sheet).toContain("biography: { every, unit: bioUnit, maxEntries }");
    expect(sheet).toContain("个人传记");
    expect(sheet).toContain("个故事月");
    expect(sheet).toContain("传记最多");
    expect(route).toContain("data: { worldSettings: next as any }");
  });

  it("聊天提示词读到最近几段传记（没有就退回旧的 memory 字段）", () => {
    const chat = read("src/app/api/game/world/chat/route.ts");
    expect(chat).toContain('import { biographyToPromptText } from "@/core/game/biography";');
    expect(chat).toContain("longTerm: biographyToPromptText((sheets[speaker] as { biography?: unknown } | undefined)?.biography, 3) || sheets[speaker]?.memory,");
  });
});
