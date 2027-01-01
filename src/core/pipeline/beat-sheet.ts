/**
 * 起承转合 · 章纲 → 四拍节拍表 → 扩写（2027-01-01 用户令）
 *
 * 用户口径：「1、章纲 2、起承转合（知识库方法，自编写）完成后再扩写，这么个流程」
 *
 * 流程里的第二棒：
 *   章纲（这一章要发生什么）
 *     → 起承转合（把章纲拆成 起/承/转/合 四拍节拍表：每拍写清「发生什么」）
 *       → 扩写正文（写作指令里带上节拍表，按节奏写）
 *
 * 判据（知识库方法，自编写）：
 *   - 起（约 20%）：开场立场景/人物/一个钩子，直接进事，不铺背景；
 *   - 承（约 35%）：承接上文推进冲突，露信息、堆压力，步步紧逼；
 *   - 转（约 30%）：突发转折/反转/代价抬高——全章爆点，打破读者预期；
 *   - 合（约 15%）：给出这一章的小结果（赢/输/付代价），并留一个钩子。
 *
 * 容错：LLM 失败/无配置/null 返回 —— 不阻断正文生成（节拍表是锦上添花，和 plan-chapter 同一底线）。
 */

import { getSettings, recordLlmCall } from "@/lib/llm";
import { safeParseAIJson } from "@/lib/json-parser";

export interface BeatSheet {
  /** 起 */
  qi: string;
  /** 承 */
  cheng: string;
  /** 转 */
  zhuan: string;
  /** 合 */
  he: string;
}

export const BEAT_SHEET_RATIOS = {
  qi: 0.2,
  cheng: 0.35,
  zhuan: 0.3,
  he: 0.15,
} as const;

/** 四拍的写作指引（注入 prompt 的知识库方法正本） */
export const BEAT_SHEET_GUIDE = [
  { key: "qi", label: "起", ratio: 0.2, how: "开场立场景/人物/钩子，直接进事，不铺背景" },
  { key: "cheng", label: "承", ratio: 0.35, how: "承接上文推进冲突：露信息、堆压力、步步紧逼" },
  { key: "zhuan", label: "转", ratio: 0.3, how: "突发转折/反转/代价抬高——全章爆点，打破预期" },
  { key: "he", label: "合", ratio: 0.15, how: "给出这一章的小结果（赢/输/付代价），并留一个钩子" },
] as const;

/** 只接受非空字符串（段落太长也截一下，防撑爆 prompt） */
function beatStr(v: unknown, max = 300): string {
  if (typeof v !== "string") return "";
  return v.trim().replace(/\s+/g, " ").slice(0, max);
}

/**
 * 从 LLM 输出里解析四拍节拍表。
 * 模型可能用 {qi,cheng,zhuan,he} 或 {起,承,转,合} 或 {起,承,转,合} 的子集，
 * 缺拍也收（有任意一拍即算成，避免全废）。
 */
export function parseBeatSheet(raw: string): BeatSheet | null {
  if (!raw || !raw.trim()) return null;
  const p = safeParseAIJson(raw) as Record<string, unknown> | null;
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const pick = (...keys: string[]): string => {
    for (const k of keys) {
      const v = beatStr(p[k]);
      if (v) return v;
    }
    return "";
  };
  const beats: BeatSheet = {
    qi: pick("qi", "起", "beat1"),
    cheng: pick("cheng", "承", "beat2"),
    zhuan: pick("zhuan", "转", "beat3"),
    he: pick("he", "合", "beat4"),
  };
  if (!beats.qi && !beats.cheng && !beats.zhuan && !beats.he) return null;
  return beats;
}

/** 节拍表 → 注入写作指令的文本块 */
export function formatBeatSheet(beats: BeatSheet): string {
  const rows = BEAT_SHEET_GUIDE.map((g) => {
    const text = beats[g.key];
    if (!text) return "";
    return `- **${g.label}**（约 ${Math.round(g.ratio * 100)}%，${g.how}）：${text}`;
  }).filter(Boolean);
  if (!rows.length) return "";
  return [
    "【本章起承转合·四拍节拍表（已由章纲展开——请按这四拍的顺序与比例扩写正文，不得偏离节拍）】",
    ...rows,
  ].join("\n");
}

/** 构造给 LLM 的 system / user 提示词（纯函数，可单测） */
export function buildBeatSheetPrompts(input: {
  outline: string;
  authorNote?: string;
  prevTail?: string;
}): { system: string; user: string } {
  const system = [
    "你是小说章节的起承转合节拍师。给你一段【章纲】，你要把它展开成四拍节拍表，供正文扩写时照着写。",
    "四拍的定义与篇幅比例（必须遵守）：",
    "1. 起（约20%）：开场立场景/人物/钩子，直接进事，不铺背景；",
    "2. 承（约35%）：承接上文推进冲突——露信息、堆压力、步步紧逼；",
    "3. 转（约30%）：突发转折/反转/代价抬高——全章爆点，打破读者预期；",
    "4. 合（约15%）：给出这一章的小结果（赢/输/付代价），并留一个钩子。",
    "规则：",
    "- 每拍写「发生什么」（具体动作/信息/结果），不要写抽象形容或空话；",
    "- 只基于章纲与给出的上下文展开，不新造设定、不引入没出现过的重要人物；",
    "- 输出严格 JSON（不要 Markdown、不要解释）：{\"qi\":\"起的内容\",\"cheng\":\"承的内容\",\"zhuan\":\"转的内容\",\"he\":\"合的内容\"}",
    "- 每拍 1-2 句，控制在 80 字内。",
  ].join("\n");

  const user = [
    `【本节章纲】${input.outline || "（无）"}`,
    input.authorNote ? `【作者指令（最高优先级）】${input.authorNote}` : "",
    input.prevTail ? `【上一章结尾片段（承接用）】……${input.prevTail}` : "",
    "",
    "请把以上章纲展开成 起/承/转/合 四拍节拍表，输出 JSON。",
  ].filter(Boolean).join("\n");

  return { system, user };
}

export interface BeatPlanResult {
  beats: BeatSheet;
  /** 可直接 append 到 writingInstruction 的文本块 */
  text: string;
}

/**
 * 调一次轻量 LLM 把章纲展开成起承转合节拍表。
 * 无配置 / 无章纲 / 调用失败 → null（不阻断正文生成）。
 */
export async function planBeatSheet(input: {
  projectId: string;
  outline?: string;
  authorNote?: string;
  prevTail?: string;
}): Promise<BeatPlanResult | null> {
  const outline = (input.outline || "").trim();
  if (!outline) return null;

  let settings;
  try {
    settings = await getSettings();
  } catch {
    return null;
  }
  if (!settings?.apiKey) return null;

  const { system, user } = buildBeatSheetPrompts({
    outline,
    authorNote: input.authorNote,
    prevTail: input.prevTail,
  });

  const url = settings.baseUrl?.endsWith("/v1")
    ? `${settings.baseUrl}/chat/completions`
    : `${settings.baseUrl}/v1/chat/completions`;

  const llmT0 = Date.now();
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiKey}`,
      },
      signal: AbortSignal.timeout(60000),
      body: JSON.stringify({
        model: settings.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature: 0.7,
        max_tokens: 700,
        response_format: { type: "json_object" },
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const usage = (data as any)?.usage;
    recordLlmCall({
      model: settings.model,
      role: "assistant",
      promptTokens: usage?.prompt_tokens ?? usage?.promptTokens ?? 0,
      completionTokens: usage?.completion_tokens ?? usage?.completionTokens ?? 0,
      totalTokens: usage?.total_tokens ?? usage?.totalTokens ?? 0,
      baseURL: settings.baseUrl,
      durationMs: Date.now() - llmT0,
      projectId: input.projectId,
    });
    const raw = data?.choices?.[0]?.message?.content?.trim() || "";
    const beats = parseBeatSheet(raw);
    if (!beats) return null;
    const text = formatBeatSheet(beats);
    if (!text) return null;
    return { beats, text };
  } catch {
    return null;
  }
}
