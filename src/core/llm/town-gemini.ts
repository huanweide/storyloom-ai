import type { LLMConfig } from "@/core/types";

export const GEMINI_TOWN_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai";
export const GEMINI_TOWN_MODEL = "gemini-3.1-flash-lite";

// 仅在显式指定 STORYLOOM_TOWN_MODEL=gemini 时接管；默认尊重用户在设置页保存的全局模型。
export function townWriter(enabled: boolean): LLMConfig | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!enabled || !apiKey || process.env.STORYLOOM_TOWN_MODEL !== "gemini")
    return null;
  return {
    defaultTemperature: 0.85,
    defaultTopP: 0.95,
    maxTokensPerRequest: 8192,
    contextWindowSize: 65536,
    apiKey,
    baseURL: GEMINI_TOWN_URL,
    writerModel: GEMINI_TOWN_MODEL,
    architectModel: GEMINI_TOWN_MODEL,
    reviewerModel: GEMINI_TOWN_MODEL,
    summarizeModel: GEMINI_TOWN_MODEL,
    extractorModel: GEMINI_TOWN_MODEL,
    disableThinking: false,
    fallbackModels: [],
    townGemini: true,
  };
}

// 只在指定的 Google 请求上使用本机代理。普通写作、其他提供方、浏览器均不受影响。
let channel: import("undici").ProxyAgent | undefined;
export async function geminiRequest(url: string, init: RequestInit) {
  if (url !== GEMINI_TOWN_URL + "/chat/completions")
    throw Error("城镇推演服务地址不匹配");
  const body = JSON.parse(String(init.body));
  if (body.model !== GEMINI_TOWN_MODEL) throw Error("城镇推演模型不匹配");
  delete body.thinking;
  body.reasoning_effort = "low";
  const options = {
    ...init,
    redirect: "error" as const,
    body: JSON.stringify(body),
  };
  const proxy = process.env.STORYLOOM_GEMINI_PROXY;
  if (init.signal?.aborted) throw Error("已取消推演");
  if (!proxy) {
    return fetch(url, options);
  }
  if (!/^http:\/\/(?:127\.0\.0\.1|localhost):[0-9]{1,5}\/?$/.test(proxy))
    throw Error("仅支持本机 Gemini 代理");
  const transport = await import("undici");
  channel ??= new transport.ProxyAgent(proxy);
  return transport.fetch(url, {
    method: "POST",
    headers: init.headers as Record<string, string>,
    body: options.body,
    signal: init.signal,
    redirect: "error",
    dispatcher: channel,
  }) as unknown as Response;
}
