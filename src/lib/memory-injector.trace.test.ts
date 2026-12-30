/**
 * W2 · 记忆注入 trace 测试（吸收 InkOS CompiledContextTrace）
 */
import { describe, it, expect } from "vitest";
import {
  injectOptimizedMemory,
  traceMemoryInjection,
  DEFAULT_BUDGET,
  type InjectionBudget,
} from "./memory-injector";
import type { TieredMemory, TieredEvent } from "./memory-classifier";

const charTokens = (s: string) => Array.from(s).length;

const ev = (content: string, importance: TieredEvent["importance"] = "medium", ch?: number): TieredEvent => ({
  content,
  importance,
  source: "chapter_summary",
  chapterNumber: ch,
});

const tm = (over: Partial<TieredMemory> = {}): TieredMemory => ({
  sTier: [],
  aTier: [],
  bTier: [],
  ...over,
});

const heavy = tm({
  sTier: [ev("【核心角色·甲】第一章关键转折", "critical", 1), ev("【核心角色·乙】第二章关键转折", "critical", 2)],
  aTier: [ev("第10章 赵六交出钥匙", "high", 10), ev("第11章 王五离城", "high", 11), ev("第12章 李四闭关", "high", 12)],
  bTier: Array.from({ length: 24 }, (_, i) => ev(`第${i + 20}章 秘境试炼中夺得上古残卷${i}`, "medium", i + 20)),
});

const budgetOf = (maxTokens: number): InjectionBudget => ({ ...DEFAULT_BUDGET, maxTokens });

describe("traceMemoryInjection · 轨迹与注入文本同源", () => {
  it("finalTokens 等于实际注入文本的 token 数，且不超过预算", () => {
    for (const max of [0, 20, 120, 300, 800]) {
      const text = injectOptimizedMemory(heavy, "", budgetOf(max), charTokens);
      const trace = traceMemoryInjection(heavy, "", budgetOf(max), charTokens);
      expect(trace.finalTokens).toBe(charTokens(text));
      expect(trace.finalTokens).toBeLessThanOrEqual(max);
      expect(trace.protectedTokens + trace.compressibleTokens).toBe(trace.finalTokens);
    }
  });

  it("protected = S 层；compressible = 其余；sourceIds 与 taken 条数一致", () => {
    const trace = traceMemoryInjection(heavy, "", budgetOf(800), charTokens);
    const s = trace.tiers.find((t) => t.tier === "S")!;
    const a = trace.tiers.find((t) => t.tier === "A")!;
    const b = trace.tiers.find((t) => t.tier === "B")!;
    expect(trace.protectedTokens).toBe(s.usedTokens);
    expect(trace.protectedSourceIds).toHaveLength(s.taken);
    expect(trace.compressibleSourceIds).toHaveLength(a.taken + b.taken);
    expect(trace.compiledSourceIds).toEqual([]);
    expect(trace.compressionTriggered).toBe(false);
    expect(trace.recipeId).toBe("memory-tiered");
    expect(trace.budgetTokens).toBe(800);
  });

  it("小预算：有些条目被预算丢弃，droppedByBudget > 0，且总数守恒", () => {
    const trace = traceMemoryInjection(heavy, "", budgetOf(120), charTokens);
    expect(trace.droppedByBudget).toBeGreaterThan(0);
    const sumTotal = trace.tiers.reduce((n, t) => n + t.total, 0);
    const sumTaken = trace.tiers.reduce((n, t) => n + t.taken, 0);
    expect(trace.droppedByBudget).toBe(sumTotal - sumTaken);
    expect(trace.dedupDropped).toBe(0);
  });

  it("与 recentContext 重复的条目计入 dedupDropped", () => {
    const text = "第10章 赵六交出钥匙——这是近期大纲里已经写过的同一句话，足够长足够命中三十字窗口测试去重逻辑";
    const mt = tm({
      sTier: [ev("【核心角色·甲】第一章关键转折", "critical", 1)],
      aTier: [ev(text, "high", 10)],
    });
    const trace = traceMemoryInjection(mt, text, budgetOf(300), charTokens);
    expect(trace.dedupDropped).toBeGreaterThanOrEqual(1);
  });

  it("默认行为不变：injectOptimizedMemory 产出与 trace 之前的文本一致（非空且稳定）", () => {
    const a = injectOptimizedMemory(heavy, "", budgetOf(120), charTokens);
    const b = injectOptimizedMemory(heavy, "", budgetOf(120), charTokens);
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThan(0);
  });
});