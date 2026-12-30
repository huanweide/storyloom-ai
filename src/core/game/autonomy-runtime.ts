/**
 * v3.99.0 · 涌现层的异步运行器（语义解析 + 自主行为生成）
 *
 * 只有这里碰 LLM：失败一律退回纯函数兜底，绝不空回执、绝不拖垮主回合。
 */
import { completeText } from "@/core/llm/game-client";
import {
  buildAutonomyPrompt,
  autonomyTendencyFor,
  parseAutonomyLine,
  stockAutonomyLine,
  type AutonomySignal,
} from "./autonomy";
import {
  buildSemanticParsePrompt,
  classifySemanticsByRule,
  normalizeGender,
  parseSemanticTags,
  type ActionSemantic,
  type ReactionMode,
  type SemanticParseResult,
} from "./semantic-react";

const EMPTY_ACTION = /^[（(]?\s*空过\s*[）)]?$/;

/** 模型是否给出了一个合法但为空的 tags 数组（中性动作，不该强行套标签）。 */
function llmExplicitEmpty(raw: unknown): boolean {
  const text = String(raw ?? "");
  return /"tags"\s*:\s*\[\s*\]/.test(text) || /^\s*\[\s*\]\s*$/.test(text);
}

/**
 * 自由输入 → 语义标签。先请 LLM 按语义标签解析；失败才退回字面规则。
 * 只解析“这是什么性质的施加”，不判成败、不查动词表。
 */
export async function resolveActionSemantics(text: string): Promise<SemanticParseResult> {
  const t = String(text ?? "").trim();
  if (!t || EMPTY_ACTION.test(t)) return { tags: [], source: "rule" };
  const rule = classifySemanticsByRule(t);
  try {
    const pr = buildSemanticParsePrompt(t);
    const raw = await completeText(pr.system, pr.user, { temperature: 0, maxTokens: 80, json: true });
    const tags: ActionSemantic[] = parseSemanticTags(raw);
    if (tags.length) return { tags, source: "llm" };
    if (llmExplicitEmpty(raw)) return { tags: [], source: "llm" };
  } catch { /* 退回规则 */ }
  return { tags: rule, source: "rule" };
}

export interface AutonomyPersonInput {
  name: string;
  /** 人物卡（读 relationState；可含 attire）/ 或直接传 state */
  state?: unknown;
  tendency?: unknown;
  /** v3.99.0：男角色用「他」，别让模型/保底句把在场男性写成她 */
  gender?: unknown;
  recentMode?: ReactionMode | null;
  recentNote?: string;
  recentEvents?: string;
  restrained?: boolean;
}

export interface AutonomyRunInput {
  people: AutonomyPersonInput[];
  place?: string;
  /** 每回合最多渲染几个在场者（默认 3），控成本不控自由度 */
  limit?: number;
}

/**
 * tick：按她此刻的轴、本性、束缚与上一步余波，决定她正在做什么，
 * 由 LLM 渲染成一句叙事信号；模型失败用保底句（仍是她在自己做事，不是待机）。
 */
export async function generateAutonomySignals(input: AutonomyRunInput): Promise<AutonomySignal[]> {
  const limit = Math.max(1, Math.min(4, Math.trunc(Number(input.limit) || 3)));
  const list = (input.people || [])
    .filter((p) => p && String(p.name || "").trim())
    .slice(0, limit);

  const results = await Promise.all(list.map(async (p): Promise<AutonomySignal> => {
    const name = String(p.name).trim();
    const tendencyDef = autonomyTendencyFor({
      state: p.state,
      tendency: p.tendency,
      recentMode: p.recentMode || null,
      restrained: p.restrained === true,
    });
    const gender = normalizeGender(p.gender);
    let line = stockAutonomyLine(name, tendencyDef);
    let source: "llm" | "stock" = "stock";
    try {
      const pr = buildAutonomyPrompt({
        name,
        state: p.state,
        tendency: p.tendency,
        gender: p.gender,
        tendencyDef,
        recentNote: p.recentNote,
        recentEvents: p.recentEvents,
        place: input.place,
      });
      const raw = await completeText(pr.system, pr.user, { temperature: 0.85, maxTokens: 110, json: true });
      const parsed = parseAutonomyLine(raw);
      if (parsed) {
        line = parsed;
        source = "llm";
      }
    } catch { /* 用保底句 */ }
    // 男角色：模型偶尔仍写「她」，按性别纠正（保留台词里的其他指代不动，只替换她→他）
    if (gender === "male") line = line.replace(/她/g, "他");
    return {
      name,
      line,
      tendencyId: tendencyDef.id,
      tendencyLabel: tendencyDef.label,
      source,
      recentMode: p.recentMode || null,
      recentNote: p.recentNote,
    };
  }));
  return results;
}
