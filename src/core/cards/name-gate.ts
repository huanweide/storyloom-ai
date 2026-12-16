/**
 * 人名闸门（2026-12-16 用户令）
 *
 * 用户原话：「设置一个逻辑闸门，统一去掉非角色卡索引进入角色卡……
 * 轻量级LLM迅速判断一层，类似JEV模型思想，只输出json yes / no，
 * 只给个名字，比如书门肯定不是人名（所有三卡系统都可加一层轻量级模型判定闸门思想——拆书/导入）」。
 *
 * JEV 的四段在这里原样落地：
 *   ① State  ：只给名字（不给上下文、不给简介），压到最小；
 *   ② Question：封闭问题——「这是不是一个人的名字」；
 *   ③ 一次判定：temperature 0、只回 strict JSON `{"r":[{"n":..,"y":bool}]}`；
 *   ④ Harness：解析失败/超时/模型不通 → 退回静态地板 `isClearlyNotName`，绝不为空、绝不抛错。
 *
 * 一条底线：这层永远不是必需的。静态地板先判死明显的碎片（书门/终前/从那封信），
 * 只有「像名字」的才送模型复核。判定层不能成为导入/建卡的新故障点。
 */
import { safeParseAIJson } from "@/lib/json-parser";
import { createLLMClient, getEffectiveConfig } from "@/core/llm/client";
import { isClearlyNotName } from "./name-admission";

export { isClearlyNotName } from "./name-admission";

/** 与快判同档：900ms。名字判定不该比骰子判定还慢。 */
export const NAME_GATE_TIMEOUT_MS = 900;

/** 判定结果：每个候选名字一条，source 标明结论来自模型还是本地地板 */
export interface NameVerdict {
  name: string;
  yes: boolean;
  source: "model" | "local";
}

/** State 只给名字；要求 strict JSON，禁止解释（JEV 的封闭输出） */
export function buildNameGatePrompt(names: string[]): string {
  const list = names.map((n, i) => `${i + 1}. ${n}`).join("\n");
  return [
    "你是角色名判定器。判断每个字符串是不是「一个人的名字」（真实姓名、角色名、昵称、复姓都算）。",
    "门派、组织、地点、功法、概念、动作碎片、应答词都不是人名。只看名字本身，不要脑补上下文。",
    "严格输出一行 JSON，禁止解释、禁止 Markdown：",
    '{"r":[{"n":"原名字","y":true或false}]}',
    "待判：",
    list,
  ].join("\n");
}

/** 从模型回复里取某个名字的 yes/no；取不到返回 null 交给本地兜底 */
export function parseNameGateReply(raw: string, name: string): boolean | null {
  const text = String(raw || "").trim();
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  const obj = safeParseAIJson(m[0]);
  if (!obj || !Array.isArray(obj.r)) return null;
  const hit = (obj.r as any[]).find((x) => x && (x.n === name || x.name === name));
  if (!hit) return null;
  if (typeof hit.y === "boolean") return hit.y;
  if (typeof hit.yes === "boolean") return hit.yes;
  return null;
}

/** 注入式判定器签名：便于逻辑自测（不烧模型），真实实现走 fastModel */
export type NameJudge = (names: string[], signal: AbortSignal) => Promise<Record<string, string>>;

export interface GateOptions {
  /** 覆盖判定器（自测用）；缺省用 fastModel 真判 */
  judge?: NameJudge;
  timeoutMs?: number;
}

/** 默认判定器：一次请求批量判完，整段回复按名字分发（parse 时各取各的） */
const defaultJudge: NameJudge = async (names, signal) => {
  const config = await getEffectiveConfig();
  const client = createLLMClient(config);
  const raw = await client.chat({
    model: config.fastModel || config.extractorModel,
    messages: [
      { role: "system", content: "你是人名判定器，只输出严格 JSON，不解释。" },
      { role: "user", content: buildNameGatePrompt(names) },
    ],
    temperature: 0,
    maxTokens: Math.min(800, 80 * names.length + 120),
    json: true,
    thinking: { type: "disabled" },
    role: "judge",
    signal,
  } as any);
  const text = String((raw as any)?.content || "");
  const out: Record<string, string> = {};
  for (const n of names) out[n] = text;
  return out;
};

/**
 * 批量人名闸门。静态地板先筛，只有「像名字」的才送模型；
 * 超时/异常/解析失败一律保留本地结论。绝不抛错、绝不返回空。
 */
export async function gateNames(names: string[], opts: GateOptions = {}): Promise<NameVerdict[]> {
  const uniq = Array.from(new Set((names || []).map((n) => String(n || "").trim()).filter(Boolean)));
  const verdicts: NameVerdict[] = uniq.map((name) => {
    const no = isClearlyNotName(name);
    return { name, yes: !no, source: "local" };
  });
  const needJudge = verdicts.filter((v) => v.yes);
  if (needJudge.length === 0) return verdicts;

  const judge = opts.judge || defaultJudge;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? NAME_GATE_TIMEOUT_MS);
  try {
    const replies = await judge(needJudge.map((v) => v.name), ctrl.signal);
    for (const v of needJudge) {
      const raw = replies?.[v.name];
      if (raw === undefined) continue; // 模型没提这个名字 → 保留本地判定
      const yes = parseNameGateReply(raw, v.name);
      if (yes === null) continue; // 解析失败 → 保留本地判定
      v.yes = yes;
      v.source = "model";
    }
  } catch {
    // 判定层不是故障点：任何异常都保留本地地板结论。
  } finally {
    clearTimeout(timer);
  }
  return verdicts;
}
