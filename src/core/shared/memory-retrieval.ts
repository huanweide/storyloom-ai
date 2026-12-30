/**
 * memory-retrieval.ts —— 检索投影（W5，吸收 InkOS retrieval/local-search.ts：FTS5 + BM25）
 *
 * 权威数据永远是调用方传进来的 documents（故事记忆/章节摘要 JSON）；
 * `data/game-memory.db`（或任何路径）只是**可重建投影**：删掉索引文件后
 * `rebuildMemoryIndex` 能从同一份 documents 重建出一致结果。
 *
 * 召回：BM25 词法召回 top-K（中文按 FTS5 trigram/unicode61 分词由内核处理），
 * trace 给出召回 id 与分数，供上层做可选的语义选择（本模块不做 LLM 调用）。
 */

import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { LocalSearchIndex, type SearchDocument, type SearchHit } from "../vendor/inkos/local-search";

export interface MemoryRetrievalDocument {
  readonly id: string;
  readonly kind: string;
  readonly source: string;
  readonly title: string;
  readonly body: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface MemoryRetrievalTrace {
  readonly query: string;
  readonly scope: string;
  readonly topK: number;
  readonly corpusSize: number;
  readonly hitIds: readonly string[];
  readonly scores: Readonly<Record<string, number>>;
}

export interface MemoryRetrievalResult {
  readonly hits: readonly SearchHit[];
  readonly trace: MemoryRetrievalTrace;
}

function toSearchDocs(scope: string, docs: readonly MemoryRetrievalDocument[]): SearchDocument[] {
  return docs
    .filter((d) => d && typeof d.id === "string" && d.id.length > 0)
    .map((d) => ({
      id: d.id,
      scope,
      kind: d.kind || "memory",
      source: d.source || "",
      title: d.title || "",
      body: d.body || "",
      ...(d.metadata ? { metadata: d.metadata } : {}),
    }));
}

function removeIndexFiles(dbPath: string): void {
  for (const p of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
    if (existsSync(p)) rmSync(p, { force: true });
  }
}

/**
 * 删除旧索引文件并从权威 documents 重建当前作用域。
 * @returns 写入的文档数
 */
export function rebuildMemoryIndex(dbPath: string, scope: string, docs: readonly MemoryRetrievalDocument[]): number {
  if (dbPath !== ":memory:") {
    removeIndexFiles(dbPath);
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const idx = new LocalSearchIndex(dbPath);
  try {
    const sdocs = toSearchDocs(scope, docs);
    idx.replaceScope(scope, sdocs);
    return sdocs.length;
  } finally {
    idx.close();
  }
}

/** 从索引召回（索引不存在时返回空，不抛错） */
export function retrieveMemoryFromIndex(
  dbPath: string,
  scope: string,
  query: string,
  opts?: { topK?: number; kinds?: readonly string[]; corpusSize?: number },
): MemoryRetrievalResult {
  const topK = Math.max(1, Math.min(200, Math.floor(opts?.topK ?? 8)));
  if (!query || !query.trim() || !existsSync(dbPath)) {
    return { hits: [], trace: { query, scope, topK, corpusSize: opts?.corpusSize ?? 0, hitIds: [], scores: {} } };
  }
  const idx = new LocalSearchIndex(dbPath);
  try {
    const hits = idx.search(query, { scope, limit: topK, ...(opts?.kinds && opts.kinds.length ? { kinds: [...opts.kinds] } : {}) });
    const scores: Record<string, number> = {};
    for (const h of hits) scores[h.id] = h.score;
    return {
      hits,
      trace: { query, scope, topK, corpusSize: opts?.corpusSize ?? hits.length, hitIds: hits.map((h) => h.id), scores },
    };
  } finally {
    idx.close();
  }
}

/** 一次性检索（临时内存库）：适合小规模、无需持久化索引的场景与单测 */
export function retrieveMemory(
  docs: readonly MemoryRetrievalDocument[],
  query: string,
  opts: { scope: string; topK?: number; kinds?: readonly string[] },
): MemoryRetrievalResult {
  const topK = Math.max(1, Math.min(200, Math.floor(opts.topK ?? 8)));
  const idx = new LocalSearchIndex(":memory:");
  try {
    idx.replaceScope(opts.scope, toSearchDocs(opts.scope, docs));
    const hits = query && query.trim() ? idx.search(query, { scope: opts.scope, limit: topK, ...(opts.kinds && opts.kinds.length ? { kinds: [...opts.kinds] } : {}) }) : [];
    const scores: Record<string, number> = {};
    for (const h of hits) scores[h.id] = h.score;
    return {
      hits,
      trace: { query, scope: opts.scope, topK, corpusSize: docs.length, hitIds: hits.map((h) => h.id), scores },
    };
  } finally {
    idx.close();
  }
}
