/**
 * chapter-records.ts —— W6 小说章节流水线「五份记录」的数据形状与落库（intent / contextTrace / observation / revision / settledDelta）
 *
 * 一章一行（ChapterPipelineRecord，唯一键 projectId + chapter）。设计原则：
 *   · intent、contextTrace、observation、revision、settledDelta 各自独立保存；观察（审稿意见）只写 observation，
 *     绝不改正文完成态；
 *   · 修订是一个显式决定：decideRevision() 只在「审校未通过」且「尚未修订过」时返回 shouldRevise=true（至多一轮）；
 *   · 每次保存只更新对应的那一列（upsert），不覆盖其它记录；
 *   · 其它模块（生成路由 / 审校端点 / 结算）可以按列写入，不需要一次性凑齐五份。
 */

import { prisma } from "@/lib/prisma";

export interface ChapterIntent {
  chapter: number;
  title: string;
  mustKeep: string[];
  mustAvoid: string[];
  goals: string[];
  targetWords?: number;
}

export type ObservationSeverity = "info" | "warn" | "error";

export interface ObservationIssue {
  type: string; // ooc | logic | lore | continuity | style | ...
  severity: ObservationSeverity;
  message: string;
  /** 证据化审稿（W13）：问题必须挂一句原文引文；无引文/引文对不上正文的，不据此修订 */
  quote?: string;
  evidenceVerified?: boolean;
  /** verified=引文在正文里；missing=没给引文；stale=引文已不在正文（可能已改好/过期） */
  evidenceState?: "verified" | "missing" | "stale";
  suggestion?: string;
}

export interface ChapterObservation {
  passed: boolean;
  issues: ObservationIssue[];
  /** 证据统计（verified / missing / stale） */
  evidenceStats?: { verified: number; missing: number; stale: number };
  /** 字数治理账（W13）：目标/下限/上限 + 写手/修订后/终稿三数 + 判定 */
  length?: import("./length-governance").LengthReport;
}

export interface ChapterRevision {
  attempted: boolean;
  /** 为什么要修订（未通过时取自 observation 的 error/warn 摘要） */
  reason?: string;
  /** 给写手的修订指令 */
  instruction?: string;
  applied?: boolean;
  revisedWordCount?: number;
  /** 是否曾决定要修订（未修订为 false；记录「为什么没修」） */
  shouldRevise?: boolean;
  /** 字数治理账（W13）：写手/修订后/终稿三数 + 判定 */
  length?: import("./length-governance").LengthReport;
}

export interface ChapterSettledDelta {
  facts?: unknown[];
  hooks?: unknown[];
  skipped?: string[];
}

function cleanList(v: unknown): string[] {
  const arr = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\n；;]+/) : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of arr) {
    const s = String(raw ?? "").trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

/** 本章意图：mustKeep / mustAvoid / goals（去空、去重、保持顺序） */
export function buildChapterIntent(input: {
  chapter: number;
  title?: string | null;
  mustKeep?: unknown;
  mustAvoid?: unknown;
  goals?: unknown;
  targetWords?: number;
}): ChapterIntent {
  const chapter = Math.max(1, Math.trunc(Number.isFinite(input.chapter) ? input.chapter : 1));
  const intent: ChapterIntent = {
    chapter,
    title: (input.title || "").trim() || `第${chapter}章`,
    mustKeep: cleanList(input.mustKeep),
    mustAvoid: cleanList(input.mustAvoid),
    goals: cleanList(input.goals),
  };
  if (typeof input.targetWords === "number" && Number.isFinite(input.targetWords) && input.targetWords > 0) {
    intent.targetWords = Math.trunc(input.targetWords);
  }
  return intent;
}

/** 审校观察：passed 未给时按「没有 error 级问题」判定；issues 去重 */
export function buildChapterObservation(input: {
  issues?: Array<Partial<ObservationIssue>>;
  passed?: boolean;
}): ChapterObservation {
  const issues: ObservationIssue[] = [];
  const seen = new Set<string>();
  for (const raw of input.issues || []) {
    const message = String(raw?.message ?? "").trim();
    if (!message) continue;
    const type = String(raw?.type ?? "logic").trim() || "logic";
    const severity: ObservationSeverity = raw?.severity === "info" || raw?.severity === "warn" || raw?.severity === "error" ? raw.severity : "warn";
    const key = `${type}|${severity}|${message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    issues.push({ type, severity, message });
  }
  const passed = typeof input.passed === "boolean" ? input.passed : !issues.some((i) => i.severity === "error");
  return { passed, issues };
}

/**
 * 修订决定：只有「审校未通过」且「还没修订过」（attempts < maxRounds，默认 1 轮）才修订。
 * 指令取自 error 优先、其次 warn 的问题列表；若无问题文本则给通用指令。
 */
export function decideRevision(
  observation: ChapterObservation,
  opts?: { alreadyAttempted?: number; maxRounds?: number },
): { shouldRevise: boolean; reason: string; instruction: string } {
  const maxRounds = Math.max(0, Math.trunc(opts?.maxRounds ?? 1));
  const attempted = Math.max(0, Math.trunc(opts?.alreadyAttempted ?? 0));
  if (observation.passed) {
    return { shouldRevise: false, reason: "审校已通过，无需修订", instruction: "" };
  }
  if (attempted >= maxRounds) {
    return { shouldRevise: false, reason: "已达到最大修订轮数", instruction: "" };
  }
  // W13 证据化审稿：只有引文核实过的（或老调用方没带 evidenceVerified 的）问题才驱动修订；
  // 引文对不上正文的（stale）或压根没引文的（missing）只陈列、不据此返工。
  const actionable = observation.issues.filter((i) => i.evidenceVerified !== false);
  if (observation.issues.length > 0 && actionable.length === 0) {
    return { shouldRevise: false, reason: "审校意见都缺少可核实的原文引文，本轮不据此修订", instruction: "" };
  }
  const errors = actionable.filter((i) => i.severity === "error");
  const warns = actionable.filter((i) => i.severity === "warn");
  const chosen = [...errors, ...warns].slice(0, 6);
  const reason = errors.length > 0 ? `审校发现 ${errors.length} 个错误` : "审校未通过";
  const instruction = chosen.length > 0
    ? `请在不改变剧情走向的前提下修订以下问题：\n` + chosen.map((i, n) => `${n + 1}. [${i.type}] ${i.message}`).join("\n")
    : "请按审校意见修订本章，保持剧情走向与人物设定不变。";
  return { shouldRevise: true, reason, instruction };
}

export interface ChapterRecordPatch {
  traceId?: string | null;
  intent?: unknown;
  contextTrace?: unknown;
  observation?: unknown;
  revision?: unknown;
  settledDelta?: unknown;
}

const FIELD_BY_KIND = {
  intent: "intent",
  contextTrace: "contextTrace",
  observation: "observation",
  revision: "revision",
  settledDelta: "settledDelta",
} as const;

/** 保存五份记录之一（upsert；只更新对应列，不覆盖其它列）。列名不在白名单时抛错。 */
export async function saveChapterRecordPart(
  key: { projectId: string; chapter: number; nodeId?: string | null; traceId?: string | null },
  part: keyof typeof FIELD_BY_KIND,
  value: unknown,
): Promise<{ id: string; chapter: number }> {
  const field = FIELD_BY_KIND[part];
  if (!field) throw new Error(`未知的章节记录种类：${String(part)}`);
  const chapter = Math.max(1, Math.trunc(key.chapter));
  const where = { projectId_chapter: { projectId: key.projectId, chapter } };
  const createData: Record<string, unknown> = {
    projectId: key.projectId,
    chapter,
    ...(key.nodeId !== undefined ? { nodeId: key.nodeId } : {}),
    ...(key.traceId !== undefined ? { traceId: key.traceId } : {}),
    [field]: value as any,
  };
  const updateData: Record<string, unknown> = {
    [field]: value as any,
    ...(key.nodeId !== undefined ? { nodeId: key.nodeId } : {}),
    ...(key.traceId !== undefined ? { traceId: key.traceId } : {}),
  };
  const row = await prisma.chapterPipelineRecord.upsert({
    where: where as any,
    create: createData as any,
    update: updateData as any,
  });
  return { id: (row as any).id, chapter };
}

export async function getChapterPipelineRecord(projectId: string, chapter: number) {
  return prisma.chapterPipelineRecord.findUnique({
    where: { projectId_chapter: { projectId, chapter: Math.max(1, Math.trunc(chapter)) } },
  });
}
