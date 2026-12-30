/**
 * 故事线 LLM 深度编审、全书总览总结与自然语言建改核心（2026-12-25）
 *
 * 定位：真正让故事线工作台承担三大作用：
 *   1. 「总结这本书到底发生了什么故事」—— 输出连贯的 storyOverview（全书梗概 + 此刻局势 + 核心议题），
 *      并给每条故事线补齐从真实章节提炼的已发生节点链（events）。
 *   2. 「AI 自动生成 & 推进 Agent」—— 无需玩家手动点，发现有新章节/空表时后台自动深度梳理：
 *      建多条有张力的明/暗线、刷新预测走向（beats）、把未归线伏笔与大事真正挂进 lineId。
 *   3. 「完全自定义 & 针对性 AI 丰满（可附加提示词）」—— 玩家可手写一切字段，
 *      也可对单条线附加提示词让 AI 针对性深化（不篡改已发生事实，不强加敷衍线名）。
 */

import { completeText } from "@/core/llm/game-client";
import { parseAIJson } from "@/lib/json-parser";
import { isBannedLineTitle, nextPosition } from "./storyline";
import { envelopeSeeds, readNarrative, writeEnvelope } from "./ledger";
import type {
  NarrativeLedger,
  SagaCommitment,
  SagaHistoryEvent,
  SagaLineArcStage,
  SagaLineBeat,
  SagaLineEvent,
  SagaLinePriority,
  SagaLineStatus,
  SagaLineType,
  SagaLineVisibility,
  SagaStoryline,
  SagaStoryOverview,
} from "./types";

// ── 工具函数 ──────────────────────────────────────────────────────

function parseBeats(raw: unknown): SagaLineBeat[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((b) => {
      if (typeof b === "string") {
        const title = b.trim().slice(0, 80);
        return title ? { title } : null;
      }
      if (!b || typeof b !== "object") return null;
      const rec = b as Record<string, unknown>;
      const title = String(rec.title || "").trim().slice(0, 80);
      const content = String(rec.content || "").trim().slice(0, 260);
      return title ? { title, ...(content ? { content } : {}) } : null;
    })
    .filter((x): x is SagaLineBeat => Boolean(x))
    .slice(0, 6);
}

function parsePastEvents(raw: unknown, startPos: number, roundFallback: number): SagaLineEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: SagaLineEvent[] = [];
  let pos = startPos;
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const title = String(rec.title || "").trim().slice(0, 80);
    const content = String(rec.content || "").trim().slice(0, 300);
    if (!title && !content) continue;
    const chapNum = Number(rec.chapter);
    const tag = Number.isFinite(chapNum) && chapNum > 0
      ? `第${Math.trunc(chapNum)}章`
      : String(rec.tag || "回顾").trim().slice(0, 24);
    const rNum = Number(rec.round);
    const round = Number.isFinite(rNum) && rNum > 0 ? Math.trunc(rNum) : roundFallback;
    out.push({
      id: `ev_sum_${round}_${pos}_${out.length}`,
      kind: "EVENT",
      tag,
      title: title || content.slice(0, 24),
      content: content || title,
      position: pos++,
      role: "advance",
      round,
      sourceRefs: [{ type: "summary", ref: tag }],
    });
    if (out.length >= 10) break;
  }
  return out;
}

function strArr(raw: unknown, max = 40): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(new Set(raw.map((x) => String(x || "").trim()).filter(Boolean))).slice(0, max);
}

/** 构造尽量完整的章节原料摘要：全书 ≤ 24 章时全给；超出则早章精压 + 近 16 章详给 */
export function formatChaptersForOrchestrate(
  chapters: Array<{ index: number; title: string; summary: string }>,
): string {
  const valid = (chapters || []).filter((c) => c.summary && c.summary.trim().length > 0);
  if (valid.length === 0) return "（暂无有内容的章节）";
  if (valid.length <= 24) {
    return valid
      .map((c) => `- 第${c.index + 1}章《${c.title}》：${c.summary.slice(0, 380)}`)
      .join("\n");
  }
  const early = valid.slice(0, -16);
  const recent = valid.slice(-16);
  return [
    ...early.map((c) => `- 第${c.index + 1}章《${c.title}》：${c.summary.slice(0, 120)}`),
    ...recent.map((c) => `- 第${c.index + 1}章《${c.title}》：${c.summary.slice(0, 360)}`),
  ].join("\n");
}

// ── 1. 自然语言修改 / 针对性 AI 丰满单条故事线 ────────────────────

export interface LineRevisionPatch {
  title?: string;
  description?: string;
  hook?: string;
  type?: SagaLineType;
  visibility?: SagaLineVisibility;
  status?: SagaLineStatus;
  priority?: SagaLinePriority;
  arcStage?: SagaLineArcStage;
  cast?: string[];
  addEvents?: Array<{ title: string; content: string; chapter?: number; tag?: string }>;
  beats?: SagaLineBeat[];
  linkCommitmentIds?: string[];
  linkHistoryIds?: string[];
  targetEnding?: string;
  /** 一句大白话说明 AI 改了或丰满了什么 */
  summary: string;
}

const REVISE_SYSTEM = `你是互动小说的深度故事线编审。你要么按玩家附加提示词**针对性修改**一条故事线，要么在未给出特定改动方向时，**结合全书章节把这条线深度丰满清楚**。

【硬规矩】
- **绝不删除或篡改已经记录在案的 events**；但如果玩家要求补全/总结，或者这条线 pastEvents 为空，你可以在 addEvents 里从真实章节提炼并补充已发生的关键节点（每条含 title/content/chapter）。
- 线名必须是 3–10 个字的戏剧化短标题（事件/矛盾/局势），严禁「XX那条路」「XX之路」「· 暗涌」或纯人名/纯地名。
- **把线写深写实**：description 写清 2–4 句来龙去脉与各方赌注；hook 写清当下最抓人的未解矛盾；beats 写 3–5 步有张力的「还没发生的可能走向」（绝不锁死结局）。
- 顺便把下方「未归线伏笔 / 大事」里确实属于这条线的 ID 放进 linkCommitmentIds / linkHistoryIds。
- 只有玩家明确要求结局方向时才填写 targetEnding。
- 用简洁大白话写一句 summary 说明做了什么。

【输出纯 JSON】
{
  "summary": "一句话说明修改或丰满了什么",
  "title": "可选",
  "description": "2-4句完整来龙去脉（可选）",
  "hook": "眼下最抓人的核心矛盾（可选）",
  "type": "main | side（可选）",
  "visibility": "open | hidden（可选）",
  "status": "active | completed | abandoned（可选）",
  "priority": "pinned | normal | dormant（可选）",
  "arcStage": "seed | rising | climax | resolved（可选）",
  "cast": ["具体人物专名"],
  "addEvents": [{"chapter": 14, "title": "节点短标题", "content": "具体发生了什么、牵扯谁"}],
  "beats": [{"title": "下一步走向", "content": "人物动机与可能冲突"}],
  "linkCommitmentIds": ["可选"],
  "linkHistoryIds": ["可选"],
  "targetEnding": "仅玩家明确提到结局方向时填写"
}`;

export function buildLineRevisionPrompt(input: {
  line: SagaStoryline;
  instruction: string;
  sagaTitle?: string;
  playerName?: string;
  chapters?: Array<{ index: number; title: string; summary: string }>;
  unlinedCommitments?: SagaCommitment[];
  unlinedHistory?: SagaHistoryEvent[];
}): { system: string; prompt: string } {
  const { line } = input;
  const past = (line.events || [])
    .filter((e) => e.kind !== "CLUE")
    .slice(-12)
    .map((e) => `- ${e.tag ? `[${e.tag}] ` : ""}${e.title || e.content}`)
    .join("\n");
  const curBeats = (line.beats || []).map((b) => `- ${b.title}${b.content ? `：${b.content}` : ""}`).join("\n");
  const commitsText = (input.unlinedCommitments || [])
    .slice(0, 24)
    .map((c) => `- id=${c.id} | ${c.description.slice(0, 90)}`)
    .join("\n");
  const histText = (input.unlinedHistory || [])
    .slice(-16)
    .map((h) => `- id=${h.id} | ${h.title}${h.detail ? `：${h.detail.slice(0, 60)}` : ""}`)
    .join("\n");
  const reqText = input.instruction.trim()
    || "请结合全书真实章节，深度丰满这条故事线：补齐完整的来龙去脉、提炼已发生的关键转折节点（addEvents）、深化核心矛盾与涉事人物动机、给出 3–5 步有张力的后续走向，并归拢确实相关的未归线伏笔与大事。";

  const prompt = `【作品】${input.sagaTitle || "互动小说"}｜主角：${input.playerName || "未定"}

【全书章节摘要】
${formatChaptersForOrchestrate(input.chapters || [])}

【当前故事线】
标题：${line.title}
类型：${line.type === "main" ? "主线" : "旁线"}｜明暗：${line.visibility === "hidden" ? "暗线" : "明线"}｜状态：${line.status}
简述：${line.description || "（空）"}
核心矛盾：${line.hook || "（空）"}
涉事人物：${(line.cast || []).join("、") || "（空）"}
已有已发生节点（${line.events.filter((e) => e.kind !== "CLUE").length} 条，不可篡改）：
${past || "（暂无，请从章节摘要中补提关键节点到 addEvents）"}
当前走向预测：
${curBeats || "（空）"}

【可供归拢的未归线伏笔】
${commitsText || "（无）"}

【可供归拢的未归线大事】
${histText || "（无）"}

【玩家本次要求 / 附加提示词】
${reqText}

请只输出 JSON。`;
  return { system: REVISE_SYSTEM, prompt };
}

export function parseLineRevision(raw: string): LineRevisionPatch | null {
  let obj: Record<string, unknown>;
  try {
    obj = parseAIJson(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;
  const out: LineRevisionPatch = {
    summary: typeof obj.summary === "string" && obj.summary.trim()
      ? obj.summary.trim().slice(0, 180)
      : "已按你的想法深化这条故事线",
  };
  if (typeof obj.title === "string") {
    const t = obj.title.trim().replace(/[「」『』《》"'。，、]/g, "").slice(0, 20);
    if (t && !isBannedLineTitle(t)) out.title = t;
  }
  if (typeof obj.description === "string" && obj.description.trim()) out.description = obj.description.trim().slice(0, 800);
  if (typeof obj.hook === "string" && obj.hook.trim()) out.hook = obj.hook.trim().slice(0, 260);
  if (obj.type === "main" || obj.type === "side") out.type = obj.type;
  if (obj.visibility === "open" || obj.visibility === "hidden") out.visibility = obj.visibility;
  if (obj.status === "active" || obj.status === "completed" || obj.status === "abandoned") out.status = obj.status;
  if (obj.priority === "pinned" || obj.priority === "normal" || obj.priority === "dormant") out.priority = obj.priority;
  if (obj.arcStage === "seed" || obj.arcStage === "rising" || obj.arcStage === "climax" || obj.arcStage === "resolved") {
    out.arcStage = obj.arcStage;
  }
  const cast = strArr(obj.cast, 10);
  if (cast.length) out.cast = cast;
  if (Array.isArray(obj.addEvents)) {
    const addEvents = obj.addEvents
      .map((it) => {
        if (!it || typeof it !== "object") return null;
        const r = it as Record<string, unknown>;
        const title = String(r.title || "").trim().slice(0, 80);
        const content = String(r.content || "").trim().slice(0, 300);
        if (!title && !content) return null;
        const ch = Number(r.chapter);
        return {
          title: title || content.slice(0, 24),
          content: content || title,
          ...(Number.isFinite(ch) && ch > 0 ? { chapter: Math.trunc(ch) } : {}),
          ...(typeof r.tag === "string" && r.tag.trim() ? { tag: r.tag.trim().slice(0, 24) } : {}),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .slice(0, 10);
    if (addEvents.length) out.addEvents = addEvents;
  }
  const beats = parseBeats(obj.beats);
  if (beats.length) out.beats = beats;
  const linkCommitmentIds = strArr(obj.linkCommitmentIds, 24);
  if (linkCommitmentIds.length) out.linkCommitmentIds = linkCommitmentIds;
  const linkHistoryIds = strArr(obj.linkHistoryIds, 24);
  if (linkHistoryIds.length) out.linkHistoryIds = linkHistoryIds;
  if (typeof obj.targetEnding === "string") out.targetEnding = obj.targetEnding.trim().slice(0, 200);
  return out;
}

export function applyLineRevision(
  storylines: SagaStoryline[],
  lineId: string,
  patch: LineRevisionPatch,
  round: number,
): { storylines: SagaStoryline[]; updated: SagaStoryline | null; addedEventCount: number } {
  let updated: SagaStoryline | null = null;
  let addedEventCount = 0;
  const next = (storylines || []).map((s) => {
    if (s.id !== lineId) return s;
    let events = s.events;
    if (patch.addEvents?.length) {
      const seenTitles = new Set(events.map((e) => e.title));
      let pos = nextPosition(events);
      const fresh: SagaLineEvent[] = [];
      for (const ae of patch.addEvents) {
        if (seenTitles.has(ae.title)) continue;
        seenTitles.add(ae.title);
        const tag = ae.chapter ? `第${ae.chapter}章` : (ae.tag || "回顾");
        fresh.push({
          id: `ev_rev_${round}_${pos}_${fresh.length}`,
          kind: "EVENT",
          tag,
          title: ae.title,
          content: ae.content,
          position: pos++,
          role: "advance",
          round,
          sourceRefs: [{ type: "summary", ref: tag }],
        });
      }
      if (fresh.length) {
        events = [...events, ...fresh];
        addedEventCount = fresh.length;
      }
    }
    updated = {
      ...s,
      ...(patch.title ? { title: patch.title } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.hook !== undefined ? { hook: patch.hook } : {}),
      ...(patch.type ? { type: patch.type, parentId: patch.type === "main" ? null : s.parentId ?? null } : {}),
      ...(patch.visibility ? { visibility: patch.visibility } : {}),
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.priority ? { priority: patch.priority } : {}),
      ...(patch.arcStage ? { arcStage: patch.arcStage } : {}),
      ...(patch.cast ? { cast: Array.from(new Set([...(s.cast || []), ...patch.cast])).slice(0, 10) } : {}),
      ...(patch.beats ? { beats: patch.beats } : {}),
      ...(patch.targetEnding !== undefined ? { targetEnding: patch.targetEnding } : {}),
      events,
      updatedRound: Math.max(s.updatedRound, round),
    };
    return updated;
  });
  return { storylines: next, updated, addedEventCount };
}

export async function reviseLineWithLLM(input: {
  line: SagaStoryline;
  instruction: string;
  sagaTitle?: string;
  playerName?: string;
  chapters?: Array<{ index: number; title: string; summary: string }>;
  unlinedCommitments?: SagaCommitment[];
  unlinedHistory?: SagaHistoryEvent[];
}): Promise<{ patch: LineRevisionPatch | null; error?: string }> {
  const { system, prompt } = buildLineRevisionPrompt(input);
  try {
    const raw = await completeText(system, prompt, { maxTokens: 3200, temperature: 0.55, json: true });
    const patch = parseLineRevision(raw);
    if (!patch) {
      return { patch: null, error: "AI 返回内容未能解析为有效修改方案，请重试" };
    }
    return { patch };
  } catch (e: unknown) {
    return { patch: null, error: e instanceof Error ? e.message : "调用 AI 失败" };
  }
}

// ── 2. LLM 深度全书故事总览 + 自动多线编审 + 推进 Agent ──────────

export interface OrchestratePlan {
  summary: string;
  storyOverview?: {
    summary: string;
    currentSituation: string;
    themes: string[];
  };
  newLines: Array<{
    title: string;
    type: SagaLineType;
    visibility: SagaLineVisibility;
    arcStage?: SagaLineArcStage;
    description: string;
    hook: string;
    cast: string[];
    pastEvents: Array<{ chapter?: number; title: string; content: string; tag?: string }>;
    beats: SagaLineBeat[];
    linkCommitmentIds: string[];
    linkHistoryIds: string[];
  }>;
  updates: Array<{
    lineId: string;
    arcStage?: SagaLineArcStage;
    description?: string;
    hook?: string;
    addEvents: Array<{ chapter?: number; title: string; content: string; tag?: string }>;
    beats?: SagaLineBeat[];
    linkCommitmentIds: string[];
    linkHistoryIds: string[];
  }>;
}

const ORCHESTRATE_SYSTEM = `你是这部互动小说的总编审与故事梳理 Agent。你的核心职责有两个：
1. **讲清「这本书至今到底发生了什么故事」**（storyOverview）——把散落在各章的经历、转折、人物关系与悬念串成一份连贯、好读、有前因后果的全书梗概。
2. **自动构建并维护多条有深度、有张力的故事线**——让每条线都既有真实发生过的转折节点链（pastEvents / addEvents），也有后续可能走向（beats），并把散落的伏笔与大事准确挂进对应的 lineId。

【一条合格的故事线必须同时满足三问】
1. 有未解冲突或悬念（有想要却受阻的事、压着未爆的秘密、待清算的旧账）
2. 有明确涉事方与赌注
3. 能跨多拍推进（一次买药、赶路、闲聊、纯地点、路人琐事绝不开线）

【命名硬规矩】
- title 必须是 3 到 8 个汉字的戏剧化短标题，像小说卷章里的核心线索名。
- **严禁**出现「XX那条路」「XX之路」「眼前」「路人」「暗涌」等敷衍词，**严禁**只写纯人名或纯地名。
- 严格贴合本作自身的世界观与题材，绝不跨题材乱用词。

【输出深度要求（非常重要）】
- **storyOverview.summary**：2–4 段连贯叙事梗概（约 250–650 字），按真实章节从头到尾讲清主角经历过什么、关键局势如何一步步演变成今天的样子、各条明暗线如何彼此牵连。
- **storyOverview.currentSituation**：2–3 句话点明主角此刻身处什么境地、眼前最紧迫的矛盾是什么。
- **newLines**（每条都要写深！）：
  - 若当前没有活跃线，请规划 1 条核心主线 + 3–4 条有分量的并行明线/暗线（暗线=主角暂不知情但各方已在暗中推进的局）。
  - 若已有活跃线，宁缺毋滥（0–2 条确实值得新开的新线）。
  - **每条新线必须给出 pastEvents**（从全书章节摘要中提炼 2–6 条确实发生过的关键转折，标明 chapter 章号），不要交出空壳线！
  - description 写 2–4 句完整来龙去脉；hook 写眼下核心未解问题；beats 写 3–4 步有张力的「还没发生的可能走向」（不锁死结局）。
- **updates**：对已有活跃线，补上遗漏的已发生节点（addEvents）、深化 description/hook、刷新 arcStage 与 beats，不要篡改或删除已有节点。
- **整理归拢**：认真检查下方**每一条未归线伏笔与大事**，凡与某条线有关联的，务必把它的 id 填进对应线的 linkCommitmentIds / linkHistoryIds（尽量别让明显有关联的伏笔继续成为孤儿！）。

【输出纯 JSON】
{
  "summary": "一句话概括本次全书总结与编排结果",
  "storyOverview": {
    "summary": "2-4段连贯全书故事梗概",
    "currentSituation": "主角此刻处境与各方态势",
    "themes": ["核心矛盾1", "核心矛盾2", "核心矛盾3"]
  },
  "newLines": [
    {
      "title": "3-8字戏剧化线名",
      "type": "main | side",
      "visibility": "open | hidden",
      "arcStage": "seed | rising | climax",
      "description": "2-4句完整来龙去脉与赌注",
      "hook": "眼下最抓人的未解问题",
      "cast": ["具体人物专名"],
      "pastEvents": [{"chapter": 1, "title": "关键节点短标题", "content": "具体发生了什么与后果"}],
      "beats": [{"title": "下一步走向", "content": "人物动机与可能变局"}],
      "linkCommitmentIds": ["关联伏笔id"],
      "linkHistoryIds": ["关联历史id"]
    }
  ],
  "updates": [
    {
      "lineId": "现有线 id",
      "arcStage": "seed | rising | climax | resolved",
      "description": "可选：更完整的来龙去脉",
      "hook": "可选",
      "addEvents": [{"chapter": 17, "title": "补充节点标题", "content": "一句事实"}],
      "beats": [{"title": "下一步走向", "content": "一句简述"}],
      "linkCommitmentIds": ["关联伏笔id"],
      "linkHistoryIds": ["关联历史id"]
    }
  ]
}`;

export function buildOrchestratePrompt(input: {
  sagaTitle: string;
  synopsis?: string;
  playerName?: string;
  round: number;
  ledger: NarrativeLedger;
  recentChapters: Array<{ index: number; title: string; summary: string }>;
  coreCharacters: Array<{ name: string; role?: string }>;
  brief?: string;
}): { system: string; prompt: string } {
  const existingLines = (input.ledger.storylines || []).map((s) => {
    const tail = s.events.filter((e) => e.kind !== "CLUE").slice(-4).map((e) => e.title || e.content.slice(0, 24)).join(" → ");
    return `- id=${s.id} | [${s.type === "main" ? "主线" : "旁线"}${s.visibility === "hidden" ? "·暗" : ""}|${s.status}|${s.arcStage || "seed"}] ${s.title}${s.hook ? `｜悬念：${s.hook}` : ""}${s.events.length === 0 ? "｜（目前缺少历史节点，请务必从章节中补 addEvents）" : `｜已有${s.events.length}节点：${tail}`}`;
  }).join("\n");

  const unlinedCommits = (input.ledger.commitments || [])
    .filter((c) => !c.lineId && c.status !== "fulfilled" && c.status !== "voided")
    .slice(0, 40)
    .map((c) => `- id=${c.id} | ${c.description.slice(0, 90)}`)
    .join("\n");

  const unlinedHistory = (input.ledger.history || [])
    .filter((h) => !h.lineId)
    .slice(-24)
    .map((h) => `- id=${h.id} | ${h.title}${h.detail ? `：${h.detail.slice(0, 70)}` : ""}`)
    .join("\n");

  const charsText = input.coreCharacters
    .slice(0, 20)
    .map((c) => `${c.name}${c.role ? `（${c.role}）` : ""}`)
    .join("、");

  const prompt = `【作品信息】
名称：${input.sagaTitle || "未命名"}
简介：${(input.synopsis || "").slice(0, 600) || "（未提供）"}
主角：${input.playerName || "未定"}
当前轮次：第 ${input.round} 轮
主要人物：${charsText || "（暂未登记）"}

【全书章节摘要（共 ${input.recentChapters.length} 章有内容）】
${formatChaptersForOrchestrate(input.recentChapters)}

【当前已有故事线】
${existingLines || "（目前为空，请先完整总结全书，并构建 1 条核心主线与 3–4 条精彩的并行明/暗线）"}

【未归线伏笔（请尽量按相关性归进对应线的 linkCommitmentIds）】
${unlinedCommits || "（无）"}

【未归线大事（请尽量按相关性归进对应线的 linkHistoryIds）】
${unlinedHistory || "（无）"}

${input.brief?.trim() ? `【作者附加提示词 / 重点关注】\n${input.brief.trim()}\n` : ""}
请给出完整的 storyOverview 与编审整理方案，只输出 JSON。`;

  return { system: ORCHESTRATE_SYSTEM, prompt };
}

export function parseOrchestratePlan(raw: string): OrchestratePlan | null {
  let obj: Record<string, unknown>;
  try {
    obj = parseAIJson(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;

  let storyOverview: OrchestratePlan["storyOverview"];
  if (obj.storyOverview && typeof obj.storyOverview === "object") {
    const ov = obj.storyOverview as Record<string, unknown>;
    const summary = String(ov.summary || "").trim().slice(0, 2400);
    if (summary) {
      storyOverview = {
        summary,
        currentSituation: String(ov.currentSituation || "").trim().slice(0, 800),
        themes: strArr(ov.themes, 6).map((x) => x.slice(0, 24)),
      };
    }
  }

  const rawNew = Array.isArray(obj.newLines) ? obj.newLines : [];
  const rawUpd = Array.isArray(obj.updates) ? obj.updates : [];
  const seenTitles = new Set<string>();
  const newLines = rawNew
    .map((it) => {
      if (!it || typeof it !== "object") return null;
      const rec = it as Record<string, unknown>;
      const title = String(rec.title || "").trim().replace(/[「」『』《》"'。，、]/g, "").slice(0, 20);
      if (!title || isBannedLineTitle(title) || seenTitles.has(title)) return null;
      seenTitles.add(title);
      const stageRaw = String(rec.arcStage || "");
      const arcStage = (["seed", "rising", "climax", "resolved"].includes(stageRaw) ? stageRaw : "seed") as SagaLineArcStage;
      const rawPast = Array.isArray(rec.pastEvents) ? rec.pastEvents : [];
      const pastEvents = rawPast
        .map((p) => {
          if (!p || typeof p !== "object") return null;
          const pr = p as Record<string, unknown>;
          const pTitle = String(pr.title || "").trim().slice(0, 80);
          const pContent = String(pr.content || "").trim().slice(0, 300);
          if (!pTitle && !pContent) return null;
          const ch = Number(pr.chapter);
          return {
            title: pTitle || pContent.slice(0, 24),
            content: pContent || pTitle,
            ...(Number.isFinite(ch) && ch > 0 ? { chapter: Math.trunc(ch) } : {}),
            ...(typeof pr.tag === "string" && pr.tag.trim() ? { tag: pr.tag.trim().slice(0, 24) } : {}),
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .slice(0, 10);
      return {
        title,
        type: (rec.type === "main" ? "main" : "side") as SagaLineType,
        visibility: (rec.visibility === "hidden" ? "hidden" : "open") as SagaLineVisibility,
        arcStage,
        description: String(rec.description || "").trim().slice(0, 800),
        hook: String(rec.hook || "").trim().slice(0, 260),
        cast: strArr(rec.cast, 10),
        pastEvents,
        beats: parseBeats(rec.beats),
        linkCommitmentIds: strArr(rec.linkCommitmentIds, 40),
        linkHistoryIds: strArr(rec.linkHistoryIds, 30),
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .slice(0, 6);

  const updates = rawUpd
    .map((it) => {
      if (!it || typeof it !== "object") return null;
      const rec = it as Record<string, unknown>;
      const lineId = String(rec.lineId || "").trim();
      if (!lineId) return null;
      const rawAdd = Array.isArray(rec.addEvents)
        ? rec.addEvents
        : rec.addEvent && typeof rec.addEvent === "object"
          ? [rec.addEvent]
          : [];
      const addEvents = rawAdd
        .map((ae) => {
          if (!ae || typeof ae !== "object") return null;
          const ar = ae as Record<string, unknown>;
          const evTitle = String(ar.title || "").trim().slice(0, 80);
          const evContent = String(ar.content || "").trim().slice(0, 300);
          if (!evTitle && !evContent) return null;
          const ch = Number(ar.chapter);
          return {
            title: evTitle || evContent.slice(0, 24),
            content: evContent || evTitle,
            ...(Number.isFinite(ch) && ch > 0 ? { chapter: Math.trunc(ch) } : {}),
            ...(typeof ar.tag === "string" && ar.tag.trim() ? { tag: ar.tag.trim().slice(0, 24) } : {}),
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .slice(0, 10);
      const stageRaw = String(rec.arcStage || "");
      const arcStage = (["seed", "rising", "climax", "resolved"].includes(stageRaw) ? stageRaw : undefined) as SagaLineArcStage | undefined;
      const beats = parseBeats(rec.beats);
      return {
        lineId,
        ...(arcStage ? { arcStage } : {}),
        ...(typeof rec.description === "string" && rec.description.trim() ? { description: rec.description.trim().slice(0, 800) } : {}),
        ...(typeof rec.hook === "string" && rec.hook.trim() ? { hook: rec.hook.trim().slice(0, 260) } : {}),
        addEvents,
        ...(beats.length ? { beats } : {}),
        linkCommitmentIds: strArr(rec.linkCommitmentIds, 40),
        linkHistoryIds: strArr(rec.linkHistoryIds, 30),
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .slice(0, 16);

  return {
    summary: typeof obj.summary === "string" && obj.summary.trim()
      ? obj.summary.trim().slice(0, 200)
      : `已总结全书并新建 ${newLines.length} 条线、更新 ${updates.length} 条线`,
    ...(storyOverview ? { storyOverview } : {}),
    newLines,
    updates,
  };
}

export function applyOrchestratePlan(
  ledger: NarrativeLedger,
  plan: OrchestratePlan,
  round: number,
  coveredChapterCount = 0,
): {
  ledger: NarrativeLedger;
  createdCount: number;
  updatedCount: number;
  linkedCommitments: number;
  linkedHistory: number;
  overviewUpdated: boolean;
} {
  let storylines = [...(ledger.storylines || [])];
  let commitments: SagaCommitment[] = [...(ledger.commitments || [])];
  let history: SagaHistoryEvent[] = [...(ledger.history || [])];
  let createdCount = 0;
  let updatedCount = 0;
  let linkedCommitments = 0;
  let linkedHistory = 0;

  const linkRefs = (lineId: string, cIds: string[], hIds: string[]) => {
    const cSet = new Set(cIds);
    const hSet = new Set(hIds);
    if (cSet.size) {
      commitments = commitments.map((c) => {
        if (!cSet.has(c.id) || c.lineId) return c;
        linkedCommitments += 1;
        return { ...c, lineId };
      });
    }
    if (hSet.size) {
      history = history.map((h) => {
        if (!hSet.has(h.id) || h.lineId) return h;
        linkedHistory += 1;
        return { ...h, lineId };
      });
    }
  };

  // 先更新已有线
  for (const upd of plan.updates) {
    const idx = storylines.findIndex((s) => s.id === upd.lineId);
    if (idx < 0) continue;
    const cur = storylines[idx];
    let events = cur.events;
    if (upd.addEvents.length) {
      const seen = new Set(events.map((e) => e.title));
      const fresh = parsePastEvents(upd.addEvents, nextPosition(events), round).filter((e) => !seen.has(e.title));
      if (fresh.length) events = [...events, ...fresh];
    }
    storylines[idx] = {
      ...cur,
      ...(upd.arcStage ? { arcStage: upd.arcStage } : {}),
      ...(upd.description ? { description: upd.description } : {}),
      ...(upd.hook ? { hook: upd.hook } : {}),
      ...(upd.beats ? { beats: upd.beats } : {}),
      events,
      updatedRound: Math.max(cur.updatedRound, round),
    };
    updatedCount += 1;
    linkRefs(cur.id, upd.linkCommitmentIds, upd.linkHistoryIds);
  }

  // 再创建新线
  const existingTitles = new Set(storylines.map((s) => s.title));
  for (const nl of plan.newLines) {
    if (existingTitles.has(nl.title) || isBannedLineTitle(nl.title)) continue;
    const res = createLineWithoutPlaceholder(storylines, {
      title: nl.title,
      type: nl.type,
      description: nl.description,
      hook: nl.hook,
      visibility: nl.visibility,
      origin: "ai",
      cast: nl.cast,
      beats: nl.beats,
      arcStage: nl.arcStage,
      events: parsePastEvents(nl.pastEvents, 1, round),
    }, round);
    if (!res.line) continue;
    storylines = res.storylines;
    existingTitles.add(nl.title);
    createdCount += 1;
    linkRefs(res.line.id, nl.linkCommitmentIds, nl.linkHistoryIds);
  }

  const nextOverview: SagaStoryOverview | undefined = plan.storyOverview
    ? {
        summary: plan.storyOverview.summary,
        currentSituation: plan.storyOverview.currentSituation,
        themes: plan.storyOverview.themes,
        coveredChapterCount: Math.max(coveredChapterCount, ledger.storyOverview?.coveredChapterCount || 0),
        coveredRound: Math.max(round, ledger.storyOverview?.coveredRound || 0),
        updatedAt: Date.now(),
      }
    : ledger.storyOverview;

  return {
    ledger: {
      ...ledger,
      storylines,
      commitments,
      ...(history.length || ledger.history ? { history } : {}),
      ...(nextOverview ? { storyOverview: nextOverview } : {}),
      updatedRound: Math.max(ledger.updatedRound, round),
    },
    createdCount,
    updatedCount,
    linkedCommitments,
    linkedHistory,
    overviewUpdated: Boolean(plan.storyOverview),
  };
}

/** 建线但不强制生成空占位主线 */
export function createLineWithoutPlaceholder(
  storylines: SagaStoryline[],
  input: {
    title: string;
    type: SagaLineType;
    description?: string;
    hook?: string;
    visibility?: SagaLineVisibility;
    origin?: "player" | "ai" | "auto" | "npc";
    arcStage?: SagaLineArcStage;
    cast?: string[];
    beats?: SagaLineBeat[];
    events?: SagaLineEvent[];
    targetEnding?: string;
  },
  round: number,
): { storylines: SagaStoryline[]; line: SagaStoryline | null } {
  const title = String(input.title || "").trim().slice(0, 40);
  if (!title) return { storylines, line: null };
  const list = storylines || [];
  const mainId = list.find((s) => s.type === "main" && s.status === "active")?.id ?? null;
  const type: SagaLineType = input.type === "main" ? "main" : "side";
  const id = `sl_${input.origin || "player"}_${round}_${Date.now().toString(36).slice(-4)}_${list.length}`;
  const line: SagaStoryline = {
    id,
    type,
    parentId: type === "main" ? null : mainId,
    title,
    description: String(input.description || "").trim().slice(0, 800),
    ...(input.hook ? { hook: input.hook.trim().slice(0, 260) } : {}),
    ...(input.targetEnding ? { targetEnding: input.targetEnding.trim().slice(0, 200) } : {}),
    arcStage: input.arcStage || "seed",
    status: "active",
    order: type === "main" ? 0 : list.length + 1,
    sevenElements: {},
    events: input.events || [],
    createdRound: round,
    updatedRound: round,
    visibility: input.visibility === "hidden" ? "hidden" : "open",
    origin: input.origin || "player",
    ...(input.cast?.length ? { cast: Array.from(new Set(input.cast)).slice(0, 10) } : {}),
    ...(input.beats?.length ? { beats: input.beats.slice(0, 6) } : {}),
  };
  return { storylines: type === "main" ? [line, ...list] : [...list, line], line };
}

const OVERVIEW_SYSTEM = `你是这部互动小说的资深文学编辑。请通读全部章节摘要与已有线索，用连贯好读的中文回答：**「这本书至今到底发生了什么故事？」**

严格按以下三个标记段输出（不要输出 JSON，不要加 Markdown 代码块）：
【全书梗概】
用 2–4 段连贯叙事（约 300–650 字），按真实章节发展脉络讲清主角经历过什么、关键局势如何一步步演变成今天的样子、各条明暗线与主要人物如何彼此牵连。不要写干巴巴的编号流水账。
【此刻局势】
用 2–3 句话点明主角此刻身处什么境地、眼前最紧迫的矛盾与各方正在酝酿什么。
【核心议题】
用顿号分隔 3–5 个简短核心议题词（贴合本作题材，不套模板）。`;

export function parseOverviewText(raw: string): OrchestratePlan["storyOverview"] | null {
  const text = String(raw || "").trim();
  if (!text) return null;
  const sMatch = text.match(/【全书梗概】\s*([\s\S]*?)(?=【此刻局势】|【核心议题】|$)/);
  const cMatch = text.match(/【此刻局势】\s*([\s\S]*?)(?=【核心议题】|$)/);
  const tMatch = text.match(/【核心议题】\s*([\s\S]*)$/);
  const summary = (sMatch ? sMatch[1] : text).trim().slice(0, 2400);
  if (!summary) return null;
  const currentSituation = (cMatch ? cMatch[1] : "").trim().slice(0, 800);
  const themes = (tMatch ? tMatch[1] : "")
    .split(/[、,，;；\n]+/)
    .map((x) => x.replace(/^[-*·•\d.\s]+/, "").trim().slice(0, 24))
    .filter(Boolean)
    .slice(0, 6);
  return { summary, currentSituation, themes };
}

export async function summarizeBookOverviewWithLLM(input: {
  sagaTitle: string;
  synopsis?: string;
  playerName?: string;
  chapters: Array<{ index: number; title: string; summary: string }>;
  existingLineTitles?: string[];
  brief?: string;
}): Promise<OrchestratePlan["storyOverview"] | null> {
  const prompt = `【作品】${input.sagaTitle || "未命名"}｜主角：${input.playerName || "未定"}
简介：${(input.synopsis || "").slice(0, 500) || "（未提供）"}
${input.existingLineTitles?.length ? `当前活跃线索：${input.existingLineTitles.join("、")}` : ""}

【全书章节摘要（共 ${input.chapters.length} 章）】
${formatChaptersForOrchestrate(input.chapters)}
${input.brief?.trim() ? `\n【作者重点关注】\n${input.brief.trim()}` : ""}`;
  try {
    const raw = await completeText(OVERVIEW_SYSTEM, prompt, { maxTokens: 2000, temperature: 0.5 });
    return parseOverviewText(raw);
  } catch {
    return null;
  }
}

export async function orchestrateStorylinesWithLLM(
  input: Parameters<typeof buildOrchestratePrompt>[0],
): Promise<{ plan: OrchestratePlan | null; error?: string }> {
  const linesTask = (async () => {
    const { system, prompt } = buildOrchestratePrompt(input);
    const leanPrompt = `${prompt}\n\n【输出精简约束】\n1. 若未归线伏笔/大事与某条线相关，只需填对应 id；不必重复抄写原文字。\n2. pastEvents/addEvents 每条线精选 3–5 个最关键节点，每条 content 控制在 1–2 句（≤60字）。\n3. beats 每条线给 3 步，简明有力（≤50字）。\n4. storyOverview 字段留空（由另一路并行生成），请把全部输出预算用于高质量的故事线、节点与伏笔归拢！`;
    const raw = await completeText(system, leanPrompt, { maxTokens: 4200, temperature: 0.5, json: true });
    return parseOrchestratePlan(raw);
  })();

  const overviewTask = summarizeBookOverviewWithLLM({
    sagaTitle: input.sagaTitle,
    synopsis: input.synopsis,
    playerName: input.playerName,
    chapters: input.recentChapters,
    existingLineTitles: (input.ledger.storylines || []).map((s) => s.title),
    brief: input.brief,
  });

  const [linesRes, ovRes] = await Promise.allSettled([linesTask, overviewTask]);
  const parsedLines = linesRes.status === "fulfilled" ? linesRes.value : null;
  const overview = ovRes.status === "fulfilled" ? ovRes.value : null;

  if (parsedLines) {
    return {
      plan: {
        ...parsedLines,
        ...(overview ? { storyOverview: overview } : parsedLines.storyOverview ? { storyOverview: parsedLines.storyOverview } : {}),
      },
    };
  }
  if (overview) {
    return {
      plan: {
        summary: "已更新全书故事总览（故事线明细本轮未完成，可点「AI 丰满本线」或稍后重试）",
        storyOverview: overview,
        newLines: [],
        updates: [],
      },
    };
  }
  const errMsg = linesRes.status === "rejected"
    ? (linesRes.reason instanceof Error ? linesRes.reason.message : "调用 AI 失败")
    : "AI 返回内容未能解析为有效的故事线 JSON，请重试";
  return { plan: null, error: errMsg };
}

/** 供「章末收束」后台异步调用与 API 共用的数据库编审入口 */
export async function runStorylineOrchestrator(
  sagaId: string,
  opts?: { brief?: string },
): Promise<{
  summary: string;
  createdCount: number;
  updatedCount: number;
  linkedCommitments: number;
  linkedHistory: number;
  overviewUpdated: boolean;
} | null> {
  const { prisma } = await import("@/lib/prisma");
  const saga = await prisma.gameSaga.findUnique({
    where: { id: sagaId },
    select: {
      causality: true,
      title: true,
      playAsName: true,
      sourceSnapshot: true,
      characterSheets: true,
      chapters: {
        orderBy: { index: "asc" },
        select: { index: true, title: true, digest: true, content: true },
      },
    },
  });
  if (!saga) return null;

  let synopsis = "";
  try {
    synopsis = String(JSON.parse(saga.sourceSnapshot || "{}")?.synopsis || "");
  } catch {
    synopsis = "";
  }
  const sheetObj = (saga.characterSheets && typeof saga.characterSheets === "object"
    ? saga.characterSheets
    : {}) as Record<string, Record<string, unknown>>;
  const coreCharacters = Object.entries(sheetObj)
    .filter(([, v]) => {
      const mp = v?.memoryPolicy as Record<string, unknown> | undefined;
      return mp?.tier === "core" || v?.importance === "core" || Boolean(v?.isMainCast);
    })
    .map(([name, v]) => ({ name, role: typeof v?.role === "string" ? v.role : undefined }));

  const ledger = readNarrative(saga.causality);
  const round = Math.max(1, ledger.updatedRound || 1);
  const chaptersWithContent = saga.chapters
    .map((c) => ({
      index: Math.max(0, c.index - 1),
      title: c.title,
      summary: (c.digest || c.content.replace(/\s+/g, " ").slice(-420)).trim().slice(0, 420),
    }))
    .filter((c) => c.summary.length > 0);

  if (chaptersWithContent.length === 0 && (ledger.commitments || []).length === 0 && !opts?.brief?.trim()) {
    return null;
  }

  const { plan } = await orchestrateStorylinesWithLLM({
    sagaTitle: saga.title,
    synopsis,
    playerName: saga.playAsName || "",
    round,
    ledger,
    recentChapters: chaptersWithContent,
    coreCharacters,
    brief: opts?.brief,
  });
  if (!plan) return null;

  const fresh = await prisma.gameSaga.findUnique({
    where: { id: sagaId },
    select: { causality: true },
  });
  const freshLedger = readNarrative(fresh?.causality ?? saga.causality);
  const freshSeeds = envelopeSeeds(fresh?.causality ?? saga.causality);
  const applied = applyOrchestratePlan(freshLedger, plan, round, chaptersWithContent.length);

  if (
    applied.overviewUpdated ||
    applied.createdCount > 0 ||
    applied.updatedCount > 0 ||
    applied.linkedCommitments > 0 ||
    applied.linkedHistory > 0
  ) {
    await prisma.gameSaga.update({
      where: { id: sagaId },
      data: { causality: writeEnvelope(fresh?.causality ?? saga.causality, freshSeeds, applied.ledger) as any },
    });
  }

  return {
    summary: plan.summary,
    createdCount: applied.createdCount,
    updatedCount: applied.updatedCount,
    linkedCommitments: applied.linkedCommitments,
    linkedHistory: applied.linkedHistory,
    overviewUpdated: applied.overviewUpdated,
  };
}
