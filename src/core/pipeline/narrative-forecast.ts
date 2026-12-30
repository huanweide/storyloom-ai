/**
 * 剧情推演（Narrative Forecast）—— 借鉴 InkOS `forecast/` 的「非正史多分支推演」。
 *
 * 铁律：推演**永远不是正史**。它只写进独立的推演表，绝不改动正文、章节大纲、
 * 伏笔、一致性事实或任何权威状态。作者把某条分支变成计划，是另一件需要确认的事。
 *
 * 纯函数模块：解析 / 编号 / 指纹 / 过期判定 / 渲染都在这里，方便单测。
 */
import { createHash } from "node:crypto";

export const FORECAST_DEFAULT_BRANCHES = 3;
export const FORECAST_DEFAULT_HORIZON = 5;
export const FORECAST_MAX_BRANCHES = 5;
export const FORECAST_MAX_HORIZON = 12;

export type ForecastStatus = "active" | "stale";

export interface ForecastRisk {
  kind: string;
  description: string;
}

export interface ForecastBeat {
  /** 绝对章号（基准章 + 偏移）。 */
  chapter: number;
  summary: string;
}

export interface ForecastCharacterDecision {
  character: string;
  decision: string;
}

export interface ForecastProjectedChanges {
  characters: string[];
  relationships: string[];
  world: string[];
  hooks: string[];
}

export interface ForecastBranch {
  /** 由系统确定性编号：branch-1..branch-N（模型不能自己起名/撞名）。 */
  branchId: string;
  title: string;
  premise: string;
  beats: ForecastBeat[];
  characterDecisions: ForecastCharacterDecision[];
  projectedChanges: ForecastProjectedChanges;
  risks: ForecastRisk[];
  uncertainties: string[];
  intentRationale: string;
}

export type ForecastModelBranch = Omit<ForecastBranch, "branchId">;

export interface NarrativeForecastData {
  version: 1;
  forecastId: string;
  projectId: string;
  nodeId: string | null;
  createdAt: string;
  /** 推演所围绕的分歧点：此刻做一个不同的选择，会怎样。 */
  divergence: string;
  horizon: number;
  /** 推演基于的正典进度（已写成的章节数）。 */
  baseChapter: number;
  contextFingerprint: string;
  status: ForecastStatus;
  branches: ForecastBranch[];
}

export interface ForecastCanonSnapshot {
  baseChapter: number;
  chapters: Array<{ id: string; updatedAt: string | Date; wordCount: number }>;
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

export function clampBranchCount(n: unknown): number {
  return clampInt(n, FORECAST_DEFAULT_BRANCHES, 1, FORECAST_MAX_BRANCHES);
}

export function clampHorizon(n: unknown): number {
  return clampInt(n, FORECAST_DEFAULT_HORIZON, 1, FORECAST_MAX_HORIZON);
}

function str(v: unknown, max = 600): string {
  if (typeof v !== "string") return "";
  return v.trim().slice(0, max);
}

function strList(v: unknown, maxItems = 12, maxLen = 240): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => str(x, maxLen))
    .filter((x) => x.length > 0)
    .slice(0, maxItems);
}

function normalizeRisks(v: unknown): ForecastRisk[] {
  if (!Array.isArray(v)) return [];
  const out: ForecastRisk[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const description = str(r.description, 300);
    if (!description) continue;
    out.push({ kind: str(r.kind, 40) || "general", description });
    if (out.length >= 10) break;
  }
  return out;
}

function normalizeBeats(v: unknown): ForecastBeat[] {
  if (!Array.isArray(v)) return [];
  const out: ForecastBeat[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== "object") continue;
    const b = raw as Record<string, unknown>;
    const summary = str(b.summary, 400);
    const chapter = Math.trunc(Number(b.chapter));
    if (!summary || !Number.isFinite(chapter) || chapter < 1) continue;
    out.push({ chapter, summary });
    if (out.length >= 16) break;
  }
  return out;
}

function normalizeDecisions(v: unknown): ForecastCharacterDecision[] {
  if (!Array.isArray(v)) return [];
  const out: ForecastCharacterDecision[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== "object") continue;
    const d = raw as Record<string, unknown>;
    const character = str(d.character, 60);
    const decision = str(d.decision, 300);
    if (!character || !decision) continue;
    out.push({ character, decision });
    if (out.length >= 12) break;
  }
  return out;
}

function normalizeProjectedChanges(v: unknown): ForecastProjectedChanges {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  return {
    characters: strList(o.characters),
    relationships: strList(o.relationships),
    world: strList(o.world),
    hooks: strList(o.hooks),
  };
}

/** 归一化一个模型返回的分支；缺标题/前提/至少一条节拍的分支视为无效（返回 null）。 */
export function normalizeModelBranch(raw: unknown): ForecastModelBranch | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const title = str(r.title, 80);
  const premise = str(r.premise, 400);
  const beats = normalizeBeats(r.beats);
  if (!title || !premise || beats.length === 0) return null;
  return {
    title,
    premise,
    beats,
    characterDecisions: normalizeDecisions(r.characterDecisions),
    projectedChanges: normalizeProjectedChanges(r.projectedChanges),
    risks: normalizeRisks(r.risks),
    uncertainties: strList(r.uncertainties),
    intentRationale: str(r.intentRationale, 400),
  };
}

/**
 * 从模型输出文本里解析分支列表。容忍 ```json 围栏、前后废话；失败返回 null（不抛）。
 */
export function parseForecastResponse(text: string): ForecastModelBranch[] | null {
  if (typeof text !== "string" || !text.trim()) return null;
  let body = text.trim();
  const fence = body.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) body = fence[1].trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    const first = body.indexOf("{");
    const last = body.lastIndexOf("}");
    if (first < 0 || last <= first) return null;
    try {
      parsed = JSON.parse(body.slice(first, last + 1));
    } catch {
      return null;
    }
  }
  const arr: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as Record<string, unknown>).branches)
      ? ((parsed as Record<string, unknown>).branches as unknown[])
      : [];
  const branches = arr
    .map(normalizeModelBranch)
    .filter((b): b is ForecastModelBranch => b !== null);
  if (branches.length === 0) return null;
  return branches;
}

/** 确定性编号：branch-1..branch-N（模型给的任何 id 一律忽略）。 */
export function assignBranchIds(branches: ForecastModelBranch[]): ForecastBranch[] {
  return branches.map((b, i) => ({ branchId: `branch-${i + 1}`, ...b }));
}

/**
 * 正典上下文指纹：基准章数 + 每章 id / 更新时间 / 字数。
 * 只要正典多写了一章、改了一章，指纹就变——旧推演随之过期（stale），要重推。
 */
export function computeForecastFingerprint(snapshot: ForecastCanonSnapshot): string {
  const chapters = snapshot.chapters
    .map((c) => ({
      id: String(c.id),
      updatedAt: c.updatedAt instanceof Date ? c.updatedAt.toISOString() : String(c.updatedAt),
      wordCount: Number(c.wordCount) || 0,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const canonical = JSON.stringify({ baseChapter: snapshot.baseChapter, chapters });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function isForecastStale(
  forecast: Pick<NarrativeForecastData, "status" | "contextFingerprint">,
  currentFingerprint: string,
): boolean {
  if (forecast.status === "stale") return true;
  return forecast.contextFingerprint !== currentFingerprint;
}

/** 推演对比文档（Markdown）：给作者并排比较几条互不相干的可能未来。 */
export function renderForecastComparisonMarkdown(forecast: NarrativeForecastData): string {
  const lines: string[] = [];
  lines.push(`# 剧情推演（非正史）：${forecast.divergence.slice(0, 40)}`);
  lines.push("");
  lines.push("> 本文件是非正史规划材料，不会改动正文或权威状态。");
  lines.push("");
  lines.push(`- 分歧点：${forecast.divergence}`);
  lines.push(`- 推演起点：第 ${forecast.baseChapter} 章之后 · 展望 ${forecast.horizon} 章`);
  lines.push(`- 状态：${forecast.status === "stale" ? "已过期（正典有变，需要重推）" : "有效"}`);
  lines.push("");
  for (const b of forecast.branches) {
    lines.push(`## ${b.branchId} · ${b.title}`);
    lines.push("");
    lines.push(`**前提**：${b.premise}`);
    lines.push("");
    if (b.beats.length) {
      lines.push("**可能发生**：");
      for (const beat of b.beats) lines.push(`- 第 ${beat.chapter} 章：${beat.summary}`);
      lines.push("");
    }
    if (b.characterDecisions.length) {
      lines.push("**角色抉择**：");
      for (const d of b.characterDecisions) lines.push(`- ${d.character}：${d.decision}`);
      lines.push("");
    }
    const pc = b.projectedChanges;
    if (pc.characters.length || pc.relationships.length || pc.world.length || pc.hooks.length) {
      lines.push("**预计变化**：");
      if (pc.characters.length) lines.push(`- 人物：${pc.characters.join("；")}`);
      if (pc.relationships.length) lines.push(`- 关系：${pc.relationships.join("；")}`);
      if (pc.world.length) lines.push(`- 世界：${pc.world.join("；")}`);
      if (pc.hooks.length) lines.push(`- 伏笔：${pc.hooks.join("；")}`);
      lines.push("");
    }
    if (b.risks.length) {
      lines.push("**风险**：");
      for (const r of b.risks) lines.push(`- [${r.kind}] ${r.description}`);
      lines.push("");
    }
    if (b.uncertainties.length) {
      lines.push("**不确定**：");
      for (const u of b.uncertainties) lines.push(`- ${u}`);
      lines.push("");
    }
    if (b.intentRationale) {
      lines.push(`**为什么值得一看**：${b.intentRationale}`);
      lines.push("");
    }
  }
  return lines.join("\n").trimEnd() + "\n";
}

/** 选中一条分支后的计划文档；过期时顶部带醒目警告。找不到分支返回 null。 */
export function renderForecastBranchPlanMarkdown(
  forecast: NarrativeForecastData,
  branchId: string,
  opts?: { stale?: boolean },
): string | null {
  const branch = forecast.branches.find((b) => b.branchId === branchId);
  if (!branch) return null;
  const stale = opts?.stale ?? forecast.status === "stale";
  const lines: string[] = [];
  lines.push(`# 分支计划：${branch.title}（${branch.branchId}）`);
  lines.push("");
  lines.push("> 本文件是非正史规划材料，不会改动正文或权威状态。");
  lines.push("");
  if (stale) {
    lines.push("> ⚠️ 这份推演已过期：正典章节或状态在它生成之后有变，下面的计划基于旧上下文。");
    lines.push("");
  }
  lines.push(`- 分歧点：${forecast.divergence}`);
  lines.push(`- 前提：${branch.premise}`);
  lines.push("");
  if (branch.beats.length) {
    lines.push("## 可能发生");
    for (const beat of branch.beats) lines.push(`- 第 ${beat.chapter} 章：${beat.summary}`);
    lines.push("");
  }
  if (branch.characterDecisions.length) {
    lines.push("## 角色抉择");
    for (const d of branch.characterDecisions) lines.push(`- ${d.character}：${d.decision}`);
    lines.push("");
  }
  if (branch.risks.length) {
    lines.push("## 风险");
    for (const r of branch.risks) lines.push(`- [${r.kind}] ${r.description}`);
    lines.push("");
  }
  lines.push("> 本计划不改变正典。要把它变成大纲、章节意图或权威状态，是另一件需要你确认的事。");
  return lines.join("\n").trimEnd() + "\n";
}

// ─── 提示词 ───────────────────────────────────────────────

export function buildForecastSystemPrompt(): string {
  return [
    "你是小说剧情参谋，负责推演相互隔离的「非正史」候选未来。",
    "正典（已写成的章节与既定事实）不可改写；如果某个走向需要与正典冲突，把它写成风险，不要假装冲突不存在。",
    "只做规划推演，不写正式正文。每条分支要彼此真正不同（不同抉择、不同代价、不同风险），不要同一走向换三个名字。",
    "只输出一个 JSON 对象，不要解释、不要 Markdown 围栏。",
  ].join("\n");
}

export interface ForecastPromptInput {
  contextMarkdown: string;
  divergence: string;
  branchCount: number;
  horizon: number;
  baseChapter: number;
}

export function buildForecastUserPrompt(input: ForecastPromptInput): string {
  const first = input.baseChapter + 1;
  const last = input.baseChapter + input.horizon;
  return [
    input.contextMarkdown,
    "",
    "## 分歧点",
    "",
    input.divergence,
    "",
    "## 输出要求",
    "",
    `生成恰好 ${input.branchCount} 个候选分支。每个分支覆盖从第 ${first} 章到第 ${last} 章（约 ${input.horizon} 章）的未来走向。`,
    "只输出 JSON，结构如下（不要多余字段）：",
    "{",
    '  "branches": [',
    "    {",
    '      "title": "分支短标题（≤20字）",',
    '      "premise": "这条分支成立的前提（一句）",',
    '      "beats": [{ "chapter": ' + first + ', "summary": "这一章可能发生什么（一句）" }],',
    '      "characterDecisions": [{ "character": "角色名", "decision": "他在此处的关键抉择" }],',
    '      "projectedChanges": { "characters": [], "relationships": [], "world": [], "hooks": [] },',
    '      "risks": [{ "kind": "canon_conflict|ooc|pacing|logic|other", "description": "风险" }],',
    '      "uncertainties": ["不确定的地方"],',
    '      "intentRationale": "为什么这条走向值得写"',
    "    }",
    "  ]",
    "}",
    `beats 里的 chapter 用绝对章号，必须在 ${first}–${last} 之间；每个分支至少 1 条节拍、至多 ${input.horizon} 条。`,
  ].join("\n");
}
