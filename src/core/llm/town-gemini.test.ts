import { afterEach, expect, it, vi } from "vitest";
import { GEMINI_TOWN_MODEL, GEMINI_TOWN_URL, geminiRequest, townWriter } from "./town-gemini";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("默认不劫持到 Gemini；仅显式 STORYLOOM_TOWN_MODEL=gemini 且配置了密钥时接管", () => {
  vi.stubEnv("GEMINI_API_KEY", "k");
  vi.stubEnv("STORYLOOM_TOWN_MODEL", "");
  expect(townWriter(false)).toBeNull();
  expect(townWriter(true)).toBeNull();

  vi.stubEnv("STORYLOOM_TOWN_MODEL", "gemini");
  expect(townWriter(true)).toMatchObject({
    writerModel: GEMINI_TOWN_MODEL,
    baseURL: GEMINI_TOWN_URL,
    fallbackModels: [],
    townGemini: true,
  });

  vi.stubEnv("STORYLOOM_TOWN_MODEL", "default");
  expect(townWriter(true)).toBeNull();
});

it("只用 Google 官方入口、low 和禁止重定向，保留流式请求且不设字符硬上限", async () => {
  const fetchMock = vi.fn(async () => new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("STORYLOOM_GEMINI_PROXY", "");
  const payload = {
    model: GEMINI_TOWN_MODEL,
    stream: true,
    thinking: { type: "disabled" },
    messages: [{ role: "user", content: "测试".repeat(100) }],
  };
  await geminiRequest(GEMINI_TOWN_URL + "/chat/completions", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(init.redirect).toBe("error");
  const sent = JSON.parse(String(init.body));
  expect(sent.reasoning_effort).toBe("low");
  expect(sent.thinking).toBeUndefined();
  expect(sent.stream).toBe(true);
});
