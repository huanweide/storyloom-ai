/**
 * 预算编译器的硬不变量与相关度排序
 *
 * 这些用例锁的是两类真实故障（都不是假设）：
 *   ① 预算形同虚设：旧实现 B 级用 `slice(0, bBudget * 4)` 按「4 字符 = 1 token」粗截断，
 *      实测 maxTokens=120 时产出 154 token（128%）—— 预算说 120，实际塞了 154。
 *   ② 同样预算先装谁：层内按原顺序装填，被丢掉的永远是「排在后面」的，
 *      而不是「和本章无关」的。作者在写第 80 章收第 12 章的伏笔时，
 *      预算先给了第 78 章「某人去了趟集市」。
 */

import { describe, it, expect } from "vitest";
import {
  analyzeMemoryInjection,
  injectOptimizedMemory,
  DEFAULT_BUDGET,
  type InjectionBudget,
} from "./memory-injector";
import { rankMemoryEvents, buildMemoryKeywords, scoreMemoryEvent } from "./memory-relevance";
import { countTokens as realCountTokens } from "@/core/assembly/tokenizer";
import type { TieredMemory, TieredEvent } from "./memory-classifier";

/** 与 audit 测试同口径：中文按字符数，稳定可复现 */
const charTokens = (s: string) => Array.from(s).length;

const ev = (
  content: string,
  importance: TieredEvent["importance"] = "medium",
  ch?: number,
  source: TieredEvent["source"] = "chapter_summary",
): TieredEvent => ({ content, importance, source, chapterNumber: ch });

const tm = (over: Partial<TieredMemory> = {}): TieredMemory => ({
  sTier: [], aTier: [], bTier: [], ...over,
});

const budgetOf = (maxTokens: number): InjectionBudget => ({ ...DEFAULT_BUDGET, maxTokens });

describe("预算编译器 · 硬不变量：注入文本的 token 数恒不超过预算", () => {
  const heavy = tm({
    sTier: [ev("【核心角色·甲】第一章关键转折", "critical", 1), ev("【核心角色·乙】第二章关键转折", "critical", 2)],
    aTier: [ev("第10章 赵六交出钥匙", "high", 10), ev("第11章 王五离城", "high", 11), ev("第12章 李四闭关", "high", 12)],
    bTier: Array.from({ length: 24 }, (_, i) => ev(`第${i + 20}章 秘境试炼中夺得上古残卷${i}`, "medium", i + 20)),
  });

  for (const max of [0, 1, 7, 20, 40, 60, 120, 300, 800]) {
    it(`charTokens · 预算 ${max}`, () => {
      const out = injectOptimizedMemory(heavy, "", budgetOf(max), charTokens);
      expect(charTokens(out)).toBeLessThanOrEqual(max);
    });

    it(`真实 tokenizer · 预算 ${max}`, () => {
      const out = injectOptimizedMemory(heavy, "", budgetOf(max), realCountTokens);
      expect(realCountTokens(out)).toBeLessThanOrEqual(max);
    });
  }

  it("回归：预算 120 不再溢出（旧实现在同一输入下产出 154 token）", () => {
    const out = injectOptimizedMemory(heavy, "", budgetOf(120), charTokens);
    const used = charTokens(out);
    expect(used).toBeGreaterThan(0);
    expect(used).toBeLessThanOrEqual(120);
  });

  it("预算小到只够标题时，返回空串而不是光秃秃的标题行", () => {
    // 标题本身约 24 字符；预算 20 时任何一层都装不进一条，旧实现会留下只有标题的块
    const memory = tm({ sTier: [ev("【核心角色·甲】第一章的转折事件", "critical", 1)] });
    const out = injectOptimizedMemory(memory, "", budgetOf(20), charTokens);
    expect(out).toBe("");
  });

  it("诊断与注入同口径：analyzeMemoryInjection 的 usedTokens 也守预算", () => {
    const d = analyzeMemoryInjection(heavy, "", budgetOf(120), charTokens);
    expect(d.usedTokens).toBeLessThanOrEqual(120);
    expect(d.injectedText).toBe(injectOptimizedMemory(heavy, "", budgetOf(120), charTokens));
  });
});

describe("预算编译器 · B 级整条取舍（不切半个词）", () => {
  it("B 级输出由完整 snippet 组成，每段都以 ChN: 开头", () => {
    const memory = tm({
      bTier: Array.from({ length: 12 }, (_, i) => ev(`第${i + 1}章 玉佩伏笔的下落需要交代`, "medium", i + 1)),
    });
    const out = injectOptimizedMemory(memory, "", budgetOf(160), charTokens);
    const bLine = out.split("\n").find((l) => l.includes("Ch1:")) || "";
    expect(bLine.length).toBeGreaterThan(0);
    for (const seg of bLine.split(" | ")) {
      expect(seg).toMatch(/^Ch\d+:/);
      // snippet 上限是 15 字关键词 + "ChN:" 前缀，被切过半截就会明显短于这个形态
      expect(Array.from(seg).length).toBeLessThanOrEqual(20);
    }
  });

  /**
   * 单调性回归：预算变大，绝不能丢掉任何一层。
   *
   * 锁的是一个真实踩过的坑：兜底逻辑如果「整层丢弃」，
   * 预算 240 时三层齐全、抬到 300 与 400 反而 B 层整层消失——
   * 典型非单调，作者只会觉得「加了预算反而更傻」。
   */
  it("预算从 200 加到 640，三层只增不减", () => {
    const memory = tm({
      sTier: [
        ev("【核心角色·沈砚】第1章 立下宗门的血誓", "critical", 1),
        ev("【核心角色·苏见月】第40章 承认放走沈砚", "critical", 40),
      ],
      aTier: Array.from({ length: 14 }, (_, i) => ev(`第${60 + i}章 沈砚处理日常事务第${i}件`, "high", 60 + i)),
      bTier: [
        ev("第12章 玉佩被交给城西当铺的老掌柜保管", "medium", 12, "foreshadowing"),
        ...Array.from({ length: 12 }, (_, i) => ev(`第${i + 2}章 早年往事第${i}条`, "medium", i + 2)),
      ],
    });

    // 计数必须分层，否则 A 行（"- Ch60: …"）会被 Ch 正则重复计一次，得到假的非单调。
    const shape = (out: string) => {
      const a = (out.match(/^- Ch/gm) || []).length; // A 级每条一行
      const s = (out.match(/\{"ch"/g) || []).length; // S 级紧凑 JSON 每条一行
      const b = (out.match(/Ch\d+:/g) || []).length - a; // B 级 snippet 各带一个 ChN:
      return { S: out.includes("S级记忆"), A: out.includes("A级记忆"), B: out.includes("B级记忆"), count: s + a + b };
    };

    let prev = { S: false, A: false, B: false, count: 0 };
    for (const max of [200, 240, 280, 300, 340, 400, 480, 640]) {
      const out = injectOptimizedMemory(memory, "", budgetOf(max), charTokens);
      const cur = shape(out);
      expect(charTokens(out)).toBeLessThanOrEqual(max);
      if (prev.S) expect(cur.S).toBe(true);
      if (prev.A) expect(cur.A).toBe(true);
      if (prev.B) expect(cur.B).toBe(true);
      expect(cur.count).toBeGreaterThanOrEqual(prev.count);
      prev = cur;
    }
  });
});

describe("预算编译器 · 空闲预算下放", () => {
  it("S 级用不满时，剩余额度转给 A（不是白白浪费）", () => {
    // 用极短条目把 token 账算清楚：S 一条约 34 字符，A 一条约 11 字符
    const aTier = Array.from({ length: 30 }, (_, i) => ev(`甲${i}`, "high", i + 1));
    const sItem = (i: number) => ev(`【核心角色·甲】甲${i}`, "critical", i + 1);

    // 情形①：S 级塞满自己的份额（sCap = 600×0.4 = 240）
    const sFull = tm({ sTier: Array.from({ length: 10 }, (_, i) => sItem(i)), aTier });
    // 情形②：S 级只有一条 → 余量应下放给 A
    const sLight = tm({ sTier: [sItem(0)], aTier });

    const aLines = (memory: TieredMemory) =>
      injectOptimizedMemory(memory, "", budgetOf(600), charTokens)
        .split("\n")
        .filter((l) => l.startsWith("- Ch")).length;

    const light = aLines(sLight);
    const full = aLines(sFull);
    expect(light).toBeGreaterThan(full);
    expect(light).toBeGreaterThan(25); // 30 条短 A 级全装得下
    expect(charTokens(injectOptimizedMemory(sLight, "", budgetOf(600), charTokens))).toBeLessThanOrEqual(600);
  });

  it("A 级吃完后余量归 B，让远期索引仍能进来", () => {
    const memory = tm({
      aTier: [ev("第9章 一件事", "high", 9)],
      bTier: Array.from({ length: 30 }, (_, i) => ev(`第${i + 1}章 旧事${i}`, "medium", i + 1)),
    });
    const out = injectOptimizedMemory(memory, "", budgetOf(200), charTokens);
    expect(out).toContain("B级记忆");
    expect(charTokens(out)).toBeLessThanOrEqual(200);
  });
});

describe("记忆相关度 · 层内重排", () => {
  it("实体命中的记忆优先于纯时间顺序", () => {
    const events = [
      ev("第78章 主角在集市买了些日用品", "high", 78),
      ev("第12章 玉佩被交给了城西的当铺", "high", 12),
    ];
    const ranked = rankMemoryEvents(events, { keywords: ["玉佩"], currentChapter: 80 });
    expect(ranked[0].chapterNumber).toBe(12);
  });

  it("未收伏笔在同重要度下加一分", () => {
    const base = ev("第30章 一件普通事", "high", 30);
    const fore = ev("第30章 一件普通事", "high", 30, "foreshadowing");
    expect(scoreMemoryEvent(fore, { keywords: [] })).toBeGreaterThan(scoreMemoryEvent(base, { keywords: [] }));
  });

  it("未来章降权（防御：正常应在加载期已被过滤）", () => {
    const future = ev("第90章 未来的事", "high", 90);
    const past = ev("第20章 过去的事", "high", 20);
    expect(scoreMemoryEvent(past, { keywords: [], currentChapter: 50 })).toBeGreaterThan(
      scoreMemoryEvent(future, { keywords: [], currentChapter: 50 }),
    );
  });

  it("没有任何信号时保持原顺序（稳定，不制造无依据的排序）", () => {
    const events = [ev("A", "medium", 3), ev("B", "medium", 1), ev("C", "critical", 9)];
    const ranked = rankMemoryEvents(events, { keywords: [] });
    expect(ranked.map((e) => e.content)).toEqual(["A", "B", "C"]);
  });

  it("同分时保持原顺序（稳定排序）", () => {
    const events = [ev("同分一", "high", 10), ev("同分二", "high", 10), ev("同分三", "high", 10)];
    const ranked = rankMemoryEvents(events, { keywords: ["不存在"], currentChapter: 10 });
    expect(ranked.map((e) => e.content)).toEqual(["同分一", "同分二", "同分三"]);
  });
});

describe("记忆相关度 · 接入注入预算", () => {
  it("预算只够两条时，命中关键词的那条先被装进去", () => {
    // 账：A 标题 24 字符，每条约 31 字符 → 预算 120 时 aBudget=96，正好装 2 条
    const memory = tm({
      aTier: [
        ev("第70章 主角在集市买了些日用品，顺手把旧斗笠换了", "high", 70),
        ev("第71章 主角在镇上打听消息，顺道吃了碗面", "high", 71),
        ev("第12章 玉佩被交给了城西的当铺掌柜保管", "high", 12),
      ],
    });
    const budget = budgetOf(120);
    const plain = injectOptimizedMemory(memory, "", budget, charTokens);
    const ranked = injectOptimizedMemory(memory, "", budget, charTokens, { keywords: ["玉佩"], currentChapter: 80 });

    expect(plain).not.toContain("玉佩");
    expect(ranked).toContain("玉佩");
    expect(charTokens(ranked)).toBeLessThanOrEqual(budget.maxTokens);
  });

  it("关键词表构建：角色名优先，重复出现的实体靠前，短词剔除", () => {
    const keys = buildMemoryKeywords({
      names: ["李富贵", "甲", null],
      texts: ["李富贵去了青龙镇。青龙镇的当铺在西街。当铺门口有棵槐树。"],
      limit: 6,
    });
    expect(keys[0]).toBe("李富贵");
    expect(keys).not.toContain("甲");
    expect(keys.length).toBeLessThanOrEqual(6);
  });
});
