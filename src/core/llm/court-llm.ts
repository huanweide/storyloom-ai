/**
 * court-llm.ts —— 公堂自由堂审 / 衙门问话专用 LLM 通道
 *
 * 背景（2026-12-28 实测）：
 *   - game-client.ts 强制优先 Gemini：本机 GEMINI 项目月度额度封顶 429；
 *   - 数据库 AppSettings 的 DeepSeek 官方 key 与 .env 硅基流动 key 均余额不足 402；
 *   - 本机可用的真实模型是百炼 Token Plan（~/.bailian/config.json → token-plan，
 *     base_url + "/compatible-mode/v1/chat/completions"，默认模型 qwen4-max，实测 3s 出完整 JSON）。
 *
 * 因此这里独立走 OpenAI 兼容 HTTP（enable_thinking:false，避免推理 token 吃满 max_tokens 截断 JSON），
 * 密钥只在运行时从环境变量或本机配置读取，绝不硬编码入库。
 * 失败返回 null，由调用方走有据可查的确定性回退（不伪造“已调 LLM”）。
 */
import { tokenUsage } from "@/core/llm/usage";
import { recordLlmCall } from "@/lib/llm";
import { readFile } from "fs/promises";
import os from "os";
import path from "path";

type CourtLlmConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
  label: string;
};

let cachedConfig: CourtLlmConfig | null | undefined;

export async function getCourtLlmConfig(forceReload = false): Promise<CourtLlmConfig | null> {
  if (process.env.JUSTICE_OFFLINE==="1") return null;
  if (!forceReload && cachedConfig !== undefined) return cachedConfig;
  const envKey = process.env.JUSTICE_LLM_API_KEY || process.env.BAILIAN_TOKEN_PLAN_KEY || "";
  if (envKey.trim()) {
    cachedConfig = {
      apiKey: envKey.trim(),
      baseUrl: (process.env.JUSTICE_LLM_BASE_URL || "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1").replace(/\/+$/, ""),
      model: process.env.JUSTICE_LLM_MODEL || "qwen4-max",
      label: `百炼 Token Plan · ${process.env.JUSTICE_LLM_MODEL || "qwen4-max"}`,
    };
    return cachedConfig;
  }
  try {
    const raw = await readFile(path.join(os.homedir(), ".bailian", "config.json"), "utf8");
    const parsed = JSON.parse(raw);
    const tp = parsed?.["token-plan"] || {};
    if (!tp.api_key) {
      cachedConfig = null;
      return null;
    }
    const model = process.env.JUSTICE_LLM_MODEL || tp.default_text_model || "qwen4-max";
    cachedConfig = {
      apiKey: String(tp.api_key),
      baseUrl: String(tp.base_url || "https://token-plan.cn-beijing.maas.aliyuncs.com").replace(/\/+$/, "") + "/compatible-mode/v1",
      model,
      label: `百炼 Token Plan · ${model}`,
    };
    return cachedConfig;
  } catch {
    cachedConfig = null;
    return null;
  }
}

/** 从模型输出中稳健抽取首个完整 JSON 对象（容忍围栏或前后赘言） */
export function parseLlmJson(raw: string): Record<string, any> | null {
  const cleaned = String(raw || "").replace(/```(?:json)?/gi, "").trim();
  try {
    const direct = JSON.parse(cleaned);
    if (direct && typeof direct === "object") return direct;
  } catch { /* 继续括号扫描 */ }
  const start = cleaned.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let escape = false;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inStr) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          const obj = JSON.parse(cleaned.slice(start, i + 1));
          return obj && typeof obj === "object" ? obj : null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export type CourtLlmResult = {
  text: string;
  json: Record<string, any> | null;
  model: string;
  label: string;
  ms: number;
};

export async function courtLlmComplete(
  system: string,
  user: string,
  opts?: { json?: boolean; maxTokens?: number; temperature?: number; timeoutMs?: number },
): Promise<CourtLlmResult | null> {
  const cfg = await getCourtLlmConfig();
  if (!cfg) return null;
  const t0 = Date.now();
  const isJson = opts?.json !== false;
  try {
    const body: Record<string, unknown> = {
      model: cfg.model,
      enable_thinking: false,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: opts?.temperature ?? 0.75,
      max_tokens: Math.max(400, Math.min(3000, opts?.maxTokens || (isJson ? 1300 : 900))),
    };
    if (isJson) body.response_format = { type: "json_object" };
    const r = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts?.timeoutMs || 60000),
    });
    if (!r.ok) {
      console.error("[court-llm] HTTP", r.status, (await r.text()).slice(0, 240));
      return null;
    }
    const data: any = await r.json();
    recordLlmCall({ model: String(data?.model || cfg.model), role: "court", ...tokenUsage(data?.usage), durationMs: Date.now() - t0 });
    const text = String(data?.choices?.[0]?.message?.content || "").trim();
    if (!text) return null;
    return {
      text,
      json: isJson ? parseLlmJson(text) : null,
      model: String(data?.model || cfg.model),
      label: cfg.label,
      ms: Date.now() - t0,
    };
  } catch (e: any) {
    console.error("[court-llm] request failed:", e?.message || e);
    return null;
  }
}
