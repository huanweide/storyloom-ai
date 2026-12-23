/**
 * 剧情推演服务层（W14）：把正典上下文喂给模型 → 解析分支 → 只写进推演表 → 读时标过期。
 *
 * 只碰 `narrativeForecast` 一张表；**不写** StoryNode / ConsistencyFact / PendingCommitment /
 * StoryBeat / ChapterSummary —— 推演永远不是正史。
 */
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { completeText, getEffectiveConfig } from "@/core/llm/client";
import { safeJoin, asArray } from "@/lib/utils";
import {
  assignBranchIds,
  buildForecastSystemPrompt,
  buildForecastUserPrompt,
  clampBranchCount,
  clampHorizon,
  computeForecastFingerprint,
  isForecastStale,
  parseForecastResponse,
  type NarrativeForecastData,
} from "./narrative-forecast";

export class ForecastInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ForecastInputError";
  }
}

export class ForecastOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ForecastOutputError";
  }
}

const CANON_EXCERPT_CHAPTERS = 6;
const CANON_EXCERPT_CHARS = 1200;

export interface ForecastCanonResult {
  project: { id: string; name: string; synopsis: string; genre: unknown; toneKeywords: unknown };
  baseChapter: number;
  fingerprint: string;
  contextMarkdown: string;
}

/** 读正典：已写成的章节（content 非空）+ 书名/总纲/题材/基调 → 上下文与指纹。 */
export async function loadForecastCanon(projectId: string): Promise<ForecastCanonResult | null> {
  const [project, nodes] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, name: true, synopsis: true, genre: true, toneKeywords: true },
    }),
    prisma.storyNode.findMany({
      where: { projectId, deletedAt: null, type: "chapter" },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      select: { id: true, title: true, order: true, content: true, wordCount: true, updatedAt: true },
    }),
  ]);
  if (!project) return null;

  const written = nodes.filter((n) => (n.content || "").trim().length > 0);
  const snapshot = {
    baseChapter: written.length,
    chapters: written.map((n) => ({ id: n.id, updatedAt: n.updatedAt, wordCount: n.wordCount })),
  };
  const fingerprint = computeForecastFingerprint(snapshot);

  const lines: string[] = [];
  lines.push(`# 正典上下文（《${project.name}》，已写成至第 ${written.length} 章）`);
  lines.push("");
  if (project.synopsis?.trim()) {
    lines.push(`主线总纲：${project.synopsis.trim()}`);
    lines.push("");
  }
  const genre = asArray(project.genre as any);
  if (genre.length) lines.push(`题材：${safeJoin(genre as any)}`);
  const tone = asArray(project.toneKeywords as any);
  if (tone.length) lines.push(`基调：${safeJoin(tone as any)}`);
  lines.push("");
  lines.push("以下是正典（已发生的事，不可改写）：");

  if (written.length === 0) {
    lines.push("（还没有写成任何一章——这是从大纲起步的推演，一切以设定为准。）");
  } else {
    const tail = written.slice(-CANON_EXCERPT_CHAPTERS);
    const startIdx = written.length - tail.length;
    tail.forEach((n, i) => {
      const content = (n.content || "").trim();
      lines.push("");
      lines.push(`## 第 ${startIdx + i + 1} 章 · ${n.title}`);
      lines.push(content.slice(0, CANON_EXCERPT_CHARS) + (content.length > CANON_EXCERPT_CHARS ? "…" : ""));
    });
  }

  return {
    project: { id: project.id, name: project.name, synopsis: project.synopsis, genre: project.genre, toneKeywords: project.toneKeywords },
    baseChapter: written.length,
    fingerprint,
    contextMarkdown: lines.join("\n"),
  };
}

export interface GenerateForecastInput {
  projectId: string;
  nodeId?: string | null;
  divergence: string;
  branchCount?: number;
  horizon?: number;
}

/** 生成一份非正史推演并落库（只写 narrativeForecast 表）。 */
export async function generateNarrativeForecast(input: GenerateForecastInput): Promise<NarrativeForecastData> {
  if (!input.projectId || typeof input.projectId !== "string") {
    throw new ForecastInputError("缺少 projectId");
  }
  const divergence = typeof input.divergence === "string" ? input.divergence.trim().slice(0, 500) : "";
  if (!divergence) throw new ForecastInputError("需要给出分歧点：此刻换一个选择，会怎样？");

  const canon = await loadForecastCanon(input.projectId);
  if (!canon) throw new ForecastInputError("没有找到这本书（projectId 不存在）");

  const branchCount = clampBranchCount(input.branchCount);
  const horizon = clampHorizon(input.horizon);
  const system = buildForecastSystemPrompt();
  const user = buildForecastUserPrompt({
    contextMarkdown: canon.contextMarkdown,
    divergence,
    branchCount,
    horizon,
    baseChapter: canon.baseChapter,
  });

  const config = await getEffectiveConfig();
  const raw = await completeText(system, user, {
    config,
    model: config.summarizeModel,
    role: "forecast",
    temperature: 0.75,
    maxTokens: Math.min(4096, 900 + branchCount * horizon * 240),
    json: true,
  });

  const parsed = parseForecastResponse(raw);
  if (!parsed || parsed.length === 0) {
    throw new ForecastOutputError("模型这次没有给出可用的推演（返回不是约定的分支结构），可以换个说法再试一次。");
  }

  const nodeId = input.nodeId ?? null;
  const forecast: NarrativeForecastData = {
    version: 1,
    forecastId: `fc-${randomUUID()}`,
    projectId: input.projectId,
    nodeId,
    createdAt: new Date().toISOString(),
    divergence,
    horizon,
    baseChapter: canon.baseChapter,
    contextFingerprint: canon.fingerprint,
    status: "active",
    branches: assignBranchIds(parsed.slice(0, branchCount)),
  };

  await prisma.narrativeForecast.create({
    data: {
      forecastId: forecast.forecastId,
      projectId: forecast.projectId,
      nodeId,
      baseChapter: forecast.baseChapter,
      horizon: forecast.horizon,
      divergence: forecast.divergence,
      contextFingerprint: forecast.contextFingerprint,
      status: forecast.status,
      payload: forecast as unknown as object,
    },
  });

  return forecast;
}

/** 列出推演；顺带用当前正典指纹比对，过期就标 stale 并落库。 */
export async function listNarrativeForecasts(filter: {
  projectId: string;
  nodeId?: string | null;
}): Promise<NarrativeForecastData[]> {
  const rows = await prisma.narrativeForecast.findMany({
    where: { projectId: filter.projectId, ...(filter.nodeId ? { nodeId: filter.nodeId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  if (rows.length === 0) return [];

  const canon = await loadForecastCanon(filter.projectId);
  const current = canon?.fingerprint ?? "";
  const out: NarrativeForecastData[] = [];

  for (const row of rows) {
    const payload = row.payload as unknown as NarrativeForecastData;
    const data: NarrativeForecastData = { ...payload, forecastId: row.forecastId, status: row.status === "stale" ? "stale" : payload.status };
    const stale = isForecastStale(data, current);
    if (stale && data.status !== "stale") {
      data.status = "stale";
      try {
        await prisma.narrativeForecast.update({
          where: { forecastId: data.forecastId },
          data: { status: "stale", payload: data as unknown as object },
        });
      } catch {
        /* 读时标过期失败不挡列表 */
      }
    }
    out.push(data);
  }
  return out;
}
