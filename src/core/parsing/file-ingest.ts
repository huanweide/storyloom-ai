/**
 * 文件与文件夹导入的统一纯函数层（探讨模式 & 同人小说共用）
 *
 * 职责：
 * - 过滤掉系统/依赖/二进制/超大文件，按相对路径自然排序合并；
 * - 对 txt/md/json/纯文本走 decodeBuffer（自动识别 UTF-8 / GB18030 / GBK / Big5）；
 * - 对 docx/epub 复用 lib/import/buffer-text 的既有解析器；
 * - 返回结构化结果与跳过原因，绝不静默丢文件。
 */

import { decodeBuffer } from "@/lib/import/encoding";
import { parseDocxBuffer, parseEpubChapters } from "@/lib/import/buffer-text";

export const MAX_SINGLE_FILE_BYTES = 8 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 30 * 1024 * 1024;
export const MAX_FILE_COUNT = 200;

export const ALLOWED_EXTENSIONS = [
  ".txt",
  ".md",
  ".markdown",
  ".json",
  ".csv",
  ".yaml",
  ".yml",
  ".log",
  ".docx",
  ".epub",
] as const;

/** HTML file input accept 字符串（探讨模式 & 同人小说共用） */
export const INGEST_ACCEPT_ATTR = ".txt,.md,.markdown,.docx,.epub,.json,.csv,.yaml,.yml,text/plain,text/markdown,application/json";

const IGNORED_PATH_SEGMENTS = new Set([
  "node_modules",
  ".git",
  ".next",
  "__pycache__",
  ".DS_Store",
]);

export interface IncomingFile {
  name: string;
  relativePath?: string;
  bytes: Uint8Array;
  size: number;
}

export interface IngestedFileSummary {
  name: string;
  relativePath: string;
  format: string;
  encoding: string | null;
  chars: number;
  size: number;
}

export interface SkippedFile {
  name: string;
  reason: string;
}

export interface IngestResult {
  files: IngestedFileSummary[];
  combinedText: string;
  totalChars: number;
  skipped: SkippedFile[];
  warnings: string[];
  /** 若用户只导入了 1 个 json 文件，附带其原始文本，便于前端识别探讨快照 */
  singleJsonText: string | null;
}

function getExt(name: string): string {
  const clean = name.trim().toLowerCase();
  const idx = clean.lastIndexOf(".");
  return idx >= 0 ? clean.slice(idx) : "";
}

function hasIgnoredSegment(relPath: string): boolean {
  const parts = relPath.split(/[\\/]+/).filter(Boolean);
  return parts.some((p) => IGNORED_PATH_SEGMENTS.has(p));
}

function isSupportedExt(ext: string): boolean {
  return (ALLOWED_EXTENSIONS as readonly string[]).includes(ext);
}

/** 自然排序：保证 01_世界.md / 2_人物.md / 10_事件.md 按数字顺序合并 */
const collator = new Intl.Collator("zh-Hans-CN", { numeric: true, sensitivity: "base" });

export function sortIncomingFiles<T extends { name: string; relativePath?: string }>(files: T[]): T[] {
  return [...files].sort((a, b) =>
    collator.compare(a.relativePath || a.name, b.relativePath || b.name),
  );
}

/**
 * 批量读取并合并文件/文件夹内容。
 * 单文件解析失败会记入 skipped，不影响其余文件继续导入。
 */
export async function ingestFiles(incoming: IncomingFile[]): Promise<IngestResult> {
  const sorted = sortIncomingFiles(incoming);
  const files: IngestedFileSummary[] = [];
  const skipped: SkippedFile[] = [];
  const warnings: string[] = [];
  const chunks: Array<{ label: string; text: string }> = [];

  let totalBytes = 0;
  let processed = 0;
  let singleJsonText: string | null = null;

  for (const item of sorted) {
    const rel = (item.relativePath || item.name).replace(/\\/g, "/");
    const displayName = rel || item.name;

    if (processed >= MAX_FILE_COUNT) {
      skipped.push({ name: displayName, reason: `超过单次上限（最多 ${MAX_FILE_COUNT} 个文件）` });
      continue;
    }

    if (hasIgnoredSegment(rel)) {
      skipped.push({ name: displayName, reason: "已忽略系统/依赖目录" });
      continue;
    }

    const ext = getExt(item.name);
    if (!isSupportedExt(ext)) {
      skipped.push({ name: displayName, reason: `不支持的格式（${ext || "无扩展名"}）` });
      continue;
    }

    if (item.size > MAX_SINGLE_FILE_BYTES) {
      skipped.push({ name: displayName, reason: `单文件超过 8MB（${(item.size / 1024 / 1024).toFixed(1)}MB）` });
      continue;
    }

    if (totalBytes + item.size > MAX_TOTAL_BYTES) {
      skipped.push({ name: displayName, reason: "总大小超过 30MB 上限" });
      continue;
    }

    processed += 1;
    totalBytes += item.size;

    const buf = Buffer.from(item.bytes);
    let text = "";
    let encoding: string | null = null;
    let format = ext.slice(1) || "txt";

    try {
      if (ext === ".docx") {
        text = await parseDocxBuffer(buf);
      } else if (ext === ".epub") {
        const chapters = await parseEpubChapters(buf);
        text = chapters
          .map((ch) => (ch.title ? `${ch.title}\n${ch.content}` : ch.content))
          .join("\n\n");
      } else {
        const dec = decodeBuffer(buf);
        text = dec.text;
        encoding = dec.encoding;
        if (dec.confidence < 0.5 && dec.warnings.length) {
          warnings.push(`${displayName}：${dec.warnings[0]}`);
        }
      }
    } catch (err) {
      skipped.push({
        name: displayName,
        reason: `读取失败：${err instanceof Error ? err.message : "未知错误"}`,
      });
      continue;
    }

    const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
    if (!normalized) {
      skipped.push({ name: displayName, reason: "文件内容为空" });
      continue;
    }

    if (ext === ".json") {
      format = "json";
      singleJsonText = normalized;
    }

    files.push({
      name: item.name,
      relativePath: rel,
      format,
      encoding,
      chars: normalized.length,
      size: item.size,
    });
    chunks.push({ label: rel, text: normalized });
  }

  // 多个文件合并时附文件名分隔标题，便于解析与直接注入保留来源层级
  const combinedText =
    chunks.length === 1
      ? chunks[0]!.text
      : chunks.map((c) => `【文件：${c.label}】\n${c.text}`).join("\n\n");

  // 只有当确实只成功读入 1 个 json 文件时，才将其标为 singleJsonText
  if (files.length !== 1 || files[0]?.format !== "json") {
    singleJsonText = null;
  }

  return {
    files,
    combinedText,
    totalChars: combinedText.length,
    skipped,
    warnings,
    singleJsonText,
  };
}
