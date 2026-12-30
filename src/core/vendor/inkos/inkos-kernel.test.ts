/**
 * vendored InkOS 内核测试（W1 验收）：context-compiler / state-reducer / hook-arbiter / truth-authority / local-search
 */
import { describe, it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  compileContext,
  ContextCompilationRequiredError,
  ContextSourceRegistry,
  ProtectedContextOverflowError,
  type ContextFragment,
  type ContextLoadRequest,
  type ContextSourceProvider,
} from "./context-compiler";
import {
  applyRuntimeStateDelta,
  type RuntimeStateSnapshot,
} from "./state-reducer";
import { arbitrateRuntimeStateDeltaHooks } from "./hook-arbiter";
import { classifyTruthAuthority } from "./truth-authority";
import { LocalSearchIndex } from "./local-search";

// ─── context-compiler ────────────────────────────────────────

const request = (): ContextLoadRequest => ({
  projectRoot: "/tmp/x",
  work: null,
  profile: { id: "novel" },
  actionId: "write",
  intent: "写下一章",
});

function providerOf(id: string, fragments: ContextFragment[]): ContextSourceProvider {
  return { id, load: async () => fragments };
}

describe("context-compiler · 预算、保护层、压缩与 trace", () => {
  it("总量不超预算：不调用压缩器，trace 给出 finalTokens 且 compressionTriggered=false", async () => {
    const sources = new ContextSourceRegistry();
    sources.register(providerOf("a", [{ id: "f1", source: "s1", content: "短设定", protection: "protected", priority: 10 }]));
    sources.register(providerOf("b", [{ id: "f2", source: "s2", content: "可压缩的资料", protection: "compressible", priority: 5 }]));
    let called = 0;
    const compiled = await compileContext({
      recipe: { id: "r", sourceIds: ["a", "b"] },
      sources,
      request: request(),
      budgetTokens: 100000,
      compiler: async () => {
        called += 1;
        return { content: "x", sourceIds: [] };
      },
    });
    expect(called).toBe(0);
    expect(compiled.trace.compressionTriggered).toBe(false);
    expect(compiled.trace.finalTokens).toBeLessThanOrEqual(100000);
    expect(compiled.fragments.map((f) => f.id)).toEqual(["f1", "f2"]);
    expect(compiled.markdown).toContain("## s1");
  });

  it("protected 片段超过预算 → ProtectedContextOverflowError", async () => {
    const sources = new ContextSourceRegistry();
    sources.register(
      providerOf("a", [{ id: "f1", source: "s1", content: "保".repeat(400), protection: "protected", priority: 10 }]),
    );
    await expect(
      compileContext({
        recipe: { id: "r", sourceIds: ["a"] },
        sources,
        request: request(),
        budgetTokens: 5,
      }),
    ).rejects.toBeInstanceOf(ProtectedContextOverflowError);
  });

  it("超预算但没有压缩器 → ContextCompilationRequiredError", async () => {
    const sources = new ContextSourceRegistry();
    sources.register(
      providerOf("a", [{ id: "f1", source: "s1", content: "可".repeat(200), protection: "compressible", priority: 1 }]),
    );
    await expect(
      compileContext({ recipe: { id: "r", sourceIds: ["a"] }, sources, request: request(), budgetTokens: 10 }),
    ).rejects.toBeInstanceOf(ContextCompilationRequiredError);
  });

  it("超预算：只把 compressible 交给压缩器，availableTokens = budget - protectedTokens，trace 记录来源", async () => {
    const sources = new ContextSourceRegistry();
    sources.register(providerOf("a", [{ id: "keep", source: "s1", content: "保护内容", protection: "protected", priority: 10 }]));
    sources.register(
      providerOf("b", [
        { id: "c1", source: "s2", content: "可".repeat(300), protection: "compressible", priority: 5 },
        { id: "c2", source: "s3", content: "压".repeat(300), protection: "compressible", priority: 3 },
      ]),
    );
    let seenFragments: string[] = [];
    let seenBudget = -1;
    const compiled = await compileContext({
      recipe: { id: "r", sourceIds: ["a", "b"] },
      sources,
      request: request(),
      budgetTokens: 40,
      compiler: async (req) => {
        seenFragments = req.fragments.map((f) => f.id);
        seenBudget = req.maxTokens;
        return { content: "压缩后的一句话", sourceIds: ["c1"] };
      },
    });
    expect(seenFragments).toEqual(["c1", "c2"]);
    expect(seenBudget).toBeGreaterThan(0);
    expect(seenBudget).toBeLessThan(40);
    expect(compiled.trace.compressionTriggered).toBe(true);
    expect(compiled.trace.compiledSourceIds).toEqual(["c1"]);
    expect(compiled.trace.finalTokens).toBeLessThanOrEqual(40);
    expect(compiled.fragments.some((f) => f.id === "compiled-r")).toBe(true);
    expect(compiled.markdown).toContain("压缩后的一句话");
  });

  it("压缩器返回未知 sourceId → 抛错（防幻觉来源）", async () => {
    const sources = new ContextSourceRegistry();
    sources.register(
      providerOf("a", [{ id: "c1", source: "s1", content: "可".repeat(200), protection: "compressible", priority: 1 }]),
    );
    await expect(
      compileContext({
        recipe: { id: "r", sourceIds: ["a"] },
        sources,
        request: request(),
        budgetTokens: 10,
        compiler: async () => ({ content: "x", sourceIds: ["不存在的"] }),
      }),
    ).rejects.toThrow(/unknown source id/);
  });

  it("压缩后仍超预算 → 抛错；空压缩结果 → 抛错", async () => {
    const sources = new ContextSourceRegistry();
    sources.register(
      providerOf("a", [{ id: "c1", source: "s1", content: "可".repeat(200), protection: "compressible", priority: 1 }]),
    );
    await expect(
      compileContext({
        recipe: { id: "r", sourceIds: ["a"] },
        sources,
        request: request(),
        budgetTokens: 10,
        compiler: async () => ({ content: "超".repeat(400), sourceIds: ["c1"] }),
      }),
    ).rejects.toThrow(/still exceeds budget/);
    await expect(
      compileContext({
        recipe: { id: "r", sourceIds: ["a"] },
        sources,
        request: request(),
        budgetTokens: 10,
        compiler: async () => ({ content: "   ", sourceIds: ["c1"] }),
      }),
    ).rejects.toThrow(/empty/);
  });
});

// ─── state-reducer + hook-arbiter ────────────────────────────

function emptySnapshot(): RuntimeStateSnapshot {
  return {
    manifest: { schemaVersion: 2, language: "zh", lastAppliedChapter: 0, projectionVersion: 1 },
    currentState: { chapter: 0, facts: [] },
    hooks: { hooks: [] },
    chapterSummaries: { rows: [] },
  };
}

function delta(chapter: number, extra: Record<string, unknown> = {}) {
  return {
    chapter,
    factOps: { upsert: [], expire: [] },
    hookOps: { upsert: [], mention: [], resolve: [], defer: [] },
    newHookCandidates: [],
    ...extra,
  } as any;
}

const summary = (chapter: number) => ({
  chapter,
  title: `第${chapter}章`,
  characters: "主角",
  events: "发生了事",
  stateChanges: "",
  hookActivity: "",
  mood: "",
  chapterType: "",
});

describe("state-reducer · 不可变 delta 应用", () => {
  it("先 expire 再 upsert：同主谓旧事实封口到 chapter-1，summary 与 lastAppliedChapter 更新", () => {
    const snap = emptySnapshot();
    const d1 = delta(1, {
      factOps: { upsert: [{ subject: "主角", predicate: "佩剑", object: "铁剑" }], expire: [] },
      chapterSummary: summary(1),
    });
    const s1 = applyRuntimeStateDelta({ snapshot: snap, delta: d1 });
    expect(s1.manifest.lastAppliedChapter).toBe(1);
    expect(s1.currentState.facts).toHaveLength(1);
    expect(s1.chapterSummaries.rows).toHaveLength(1);

    const d2 = delta(2, {
      factOps: { upsert: [{ subject: "主角", predicate: "佩剑", object: "龙渊" }], expire: [] },
      chapterSummary: summary(2),
    });
    const s2 = applyRuntimeStateDelta({ snapshot: s1, delta: d2 });
    const old = s2.currentState.facts.find((f) => f.object === "铁剑")!;
    const neu = s2.currentState.facts.find((f) => f.object === "龙渊")!;
    expect(old.validUntilChapter).toBe(1);
    expect(neu.validFromChapter).toBe(2);
    expect(neu.validUntilChapter).toBeNull();
    // 原快照不被修改
    expect(snap.currentState.facts).toHaveLength(0);
  });

  it("章节跳跃（缺口）→ STATE_PROJECTION_GAP；倒退抛错；同章重放仅 allowReapply", () => {
    const s1 = applyRuntimeStateDelta({ snapshot: emptySnapshot(), delta: delta(1) });
    try {
      applyRuntimeStateDelta({ snapshot: s1, delta: delta(3) });
      throw new Error("应该抛错");
    } catch (e: any) {
      expect(e.code).toBe("STATE_PROJECTION_GAP");
      expect(e.firstPendingChapter).toBe(2);
    }
    expect(() => applyRuntimeStateDelta({ snapshot: s1, delta: delta(1) })).toThrow(/backwards/);
    const again = applyRuntimeStateDelta({ snapshot: s1, delta: delta(1, { chapterSummary: summary(1) }), allowReapply: true });
    expect(again.chapterSummaries.rows).toHaveLength(1);
  });
});

describe("hook-arbiter · 宿主给新伏笔命名并收束操作", () => {
  it("新候选由宿主生成 canonical id（hook / hook-2），状态 open", () => {
    const d = delta(3, { newHookCandidates: [{ type: "伏笔", expectedPayoff: "剑的下落", notes: "" }] });
    const out = arbitrateRuntimeStateDeltaHooks({ hooks: [], delta: d });
    expect(out.decisions).toHaveLength(1);
    expect(out.decisions[0].hookId).toBe("hook");
    expect(out.resolvedDelta.hookOps.upsert[0].status).toBe("open");
    expect(out.resolvedDelta.newHookCandidates).toEqual([]);
  });

  it("upsert 引用未知 hookId → 抛错；allowNewHooks=false 却给候选 → 抛错", () => {
    expect(() =>
      arbitrateRuntimeStateDeltaHooks({
        hooks: [],
        delta: delta(1, {
          hookOps: {
            upsert: [{ hookId: "ghost", startChapter: 1, type: "伏笔", status: "open", lastAdvancedChapter: 1, expectedPayoff: "剑", notes: "" }],
            mention: [],
            resolve: [],
            defer: [],
          },
        }),
      }),
    ).toThrow(/unknown hook id/);
    expect(() =>
      arbitrateRuntimeStateDeltaHooks({
        hooks: [],
        delta: delta(1, { newHookCandidates: [{ type: "a", expectedPayoff: "b", notes: "" }] }),
        allowNewHooks: false,
      }),
    ).toThrow(/forbids new hooks/);
  });
});

// ─── truth-authority ─────────────────────────────────────────

describe("truth-authority · 五类权威", () => {
  it("按文件名归类", () => {
    expect(classifyTruthAuthority("author_intent.md")).toBe("direction");
    expect(classifyTruthAuthority("outline/story_frame.md")).toBe("foundation");
    expect(classifyTruthAuthority("book_rules.md")).toBe("rules");
    expect(classifyTruthAuthority("current_state.md")).toBe("runtime-truth");
    expect(classifyTruthAuthority("pending_hooks.md")).toBe("runtime-truth");
    expect(classifyTruthAuthority("chapter_summaries.md")).toBe("memory");
    expect(classifyTruthAuthority("随便什么.md")).toBe("memory");
  });
});

// ─── local-search ────────────────────────────────────────────

describe("local-search · FTS5/BM25 索引（node:sqlite）", () => {
  it("写入作用域后可检索；替换作用域是幂等的；关闭后可重开", () => {
    const dir = mkdtempSync(join(tmpdir(), "inkos-search-"));
    const dbPath = join(dir, "mem.db");
    try {
      const idx = new LocalSearchIndex(dbPath);
      idx.replaceScope("book1", [
        { id: "d1", scope: "book1", kind: "summary", source: "ch1", title: "临江渡", body: "主角在临江渡的酒馆里遇到苏绾，得知了城南旧案。" },
        { id: "d2", scope: "book1", kind: "hook", source: "ch2", title: "生锈的铁剑", body: "铁剑的剑格上刻着一个沈字。" },
      ]);
      const hits = idx.search("铁剑", { scope: "book1", limit: 5 });
      expect(hits.length).toBeGreaterThan(0);
      expect(hits[0].id).toBe("d2");
      // 再写一次同作用域不重复
      idx.replaceScope("book1", [
        { id: "d1", scope: "book1", kind: "summary", source: "ch1", title: "临江渡", body: "主角在临江渡的酒馆里遇到苏绾，得知了城南旧案。" },
      ]);
      expect(idx.search("铁剑", { scope: "book1" })).toHaveLength(0);
      idx.close();
      const again = new LocalSearchIndex(dbPath);
      expect(again.search("临江渡", { scope: "book1" }).length).toBeGreaterThan(0);
      again.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
