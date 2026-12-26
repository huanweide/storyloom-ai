/**
 * W5 检索投影测试：重建 / 删除索引后重建一致 / 空库 / 过滤 / 更新
 */
import { describe, it, expect } from "vitest";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  rebuildMemoryIndex,
  retrieveMemoryFromIndex,
  retrieveMemory,
  type MemoryRetrievalDocument,
} from "./memory-retrieval";

const docs: MemoryRetrievalDocument[] = [
  { id: "summary-1", kind: "summary", source: "第一章", title: "临江渡", body: "主角在临江渡的酒馆里遇到苏绾，得知城南旧案。" },
  { id: "hook-1", kind: "hook", source: "第二章", title: "生锈的铁剑", body: "铁剑的剑格上刻着一个沈字，苏绾看了一眼就变了脸色。" },
  { id: "fact-1", kind: "fact", source: "第三章", title: "佩剑", body: "主角的佩剑是龙渊，轻易不出鞘。" },
  { id: "summary-2", kind: "summary", source: "第四章", title: "雨夜", body: "雨夜有人敲响了酒馆的门。" },
];

describe("W5 · 持久化 FTS5 索引：重建与删除后重建一致", () => {
  it("rebuild 后能召回；删除索引文件后召回为空，再 rebuild 结果一致", () => {
    const dir = mkdtempSync(join(tmpdir(), "storyloom-mem-"));
    const db = join(dir, "game-memory.db");
    try {
      expect(rebuildMemoryIndex(db, "bookA", docs)).toBe(4);
      expect(existsSync(db)).toBe(true);
      const first = retrieveMemoryFromIndex(db, "bookA", "铁剑", { topK: 5, corpusSize: docs.length });
      expect(first.hits.length).toBeGreaterThan(0);
      expect(first.hits[0].id).toBe("hook-1");
      expect(first.trace.hitIds).toEqual(first.hits.map((h) => h.id));
      expect(first.trace.corpusSize).toBe(4);

      // 删除索引文件 → 召回为空（索引只是投影）
      rmSync(db, { force: true });
      const gone = retrieveMemoryFromIndex(db, "bookA", "铁剑", { topK: 5 });
      expect(gone.hits).toEqual([]);

      // 从同一份权威数据重建 → 结果一致
      expect(rebuildMemoryIndex(db, "bookA", docs)).toBe(4);
      const second = retrieveMemoryFromIndex(db, "bookA", "铁剑", { topK: 5, corpusSize: docs.length });
      expect(second.trace.hitIds).toEqual(first.trace.hitIds);
      expect(second.hits.map((h) => h.body)).toEqual(first.hits.map((h) => h.body));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("kinds 过滤只返回对应种类；作用域隔离", () => {
    const dir = mkdtempSync(join(tmpdir(), "storyloom-mem-"));
    const db = join(dir, "game-memory.db");
    try {
      rebuildMemoryIndex(db, "bookA", docs);
      rebuildMemoryIndex(db, "bookB", []); // 重建会删文件，所以这里 bookB 为空库
      rebuildMemoryIndex(db, "bookA", docs);
      const onlyHook = retrieveMemoryFromIndex(db, "bookA", "苏绾", { topK: 10, kinds: ["hook"] });
      expect(onlyHook.hits.every((h) => h.kind === "hook")).toBe(true);
      expect(onlyHook.hits.some((h) => h.id === "hook-1")).toBe(true);
      const otherScope = retrieveMemoryFromIndex(db, "bookB", "铁剑", { topK: 5 });
      expect(otherScope.hits).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("数据变化后重建：被删除的文档不再召回，新文档能召回", () => {
    const dir = mkdtempSync(join(tmpdir(), "storyloom-mem-"));
    const db = join(dir, "game-memory.db");
    try {
      rebuildMemoryIndex(db, "s", docs);
      const next = [...docs.filter((d) => d.id !== "hook-1"), { id: "hook-9", kind: "hook", source: "第九章", title: "铁剑易主", body: "铁剑落入了别人手里。" }];
      rebuildMemoryIndex(db, "s", next);
      const r = retrieveMemoryFromIndex(db, "s", "铁剑", { topK: 5 });
      expect(r.hits.some((h) => h.id === "hook-1")).toBe(false);
      expect(r.hits.some((h) => h.id === "hook-9")).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("W5 · 内存一次性检索边界", () => {
  it("有效查询返回命中与 trace", () => {
    const r = retrieveMemory(docs, "龙渊", { scope: "s", topK: 3 });
    expect(r.hits.length).toBeGreaterThan(0);
    expect(r.hits[0].id).toBe("fact-1");
    expect(r.trace.topK).toBe(3);
    expect(r.trace.hitIds).toEqual(["fact-1"]);
    expect(typeof r.trace.scores["fact-1"]).toBe("number");
  });

  it("空查询 / 空库 / 无命中 → 空数组不抛错", () => {
    expect(retrieveMemory(docs, "   ", { scope: "s" }).hits).toEqual([]);
    expect(retrieveMemory([], "铁剑", { scope: "s" }).hits).toEqual([]);
    expect(retrieveMemory(docs, "zzzzzz", { scope: "s" }).hits).toEqual([]);
  });
});