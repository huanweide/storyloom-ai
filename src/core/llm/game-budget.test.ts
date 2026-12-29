import { describe, it, vi, expect, afterEach } from "vitest";
import { mkdtempSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gameLimits, reserveGameCall } from "./game-budget";
import {
  getEffectiveConfig,
  completeText,
  createLLMClient,
} from "./game-client";
import { GEMINI_TOWN_MODEL } from "./town-gemini";
vi.mock("@/lib/llm", () => ({
  getSettings: async () => ({
    model: "regular",
    baseUrl: "https://example.invalid",
    apiKey: "test-only",
  }),
  recordLlmCall: vi.fn(),
  assertValidApiKey: vi.fn(),
  mapLLMError: () => "请求失败",
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe("游戏本推演费用控制", () => {
  it("同一个账本限制短时并发，并沿用过去 24 小时的请求数", () => {
    const dir = mkdtempSync(join(tmpdir(), "storyloom-budget-"));
    const file = join(dir, "budget.db");
    try {
      for (let i = 0; i < 6; i++) reserveGameCall(0, file);
      expect(() => reserveGameCall(59999, file)).toThrow("一分钟");
      for (let i = 6; i < 40; i++) reserveGameCall(i * 60000, file);
      expect(() => reserveGameCall(86399999, file)).toThrow("24 小时");
      expect(() => reserveGameCall(86400000, file)).not.toThrow();
    } finally {
      rmSync(file, { force: true });
      rmdirSync(dir);
    }
  });
  it("游戏本与普通项目隔离，超长不出站，失败不切备用", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-only");
    vi.stubEnv("STORYLOOM_GEMINI_PROXY", "");
    vi.stubEnv("STORYLOOM_TOWN_MODEL", "");
    const cfg = await getEffectiveConfig();
    expect(cfg.writerModel).toBe(GEMINI_TOWN_MODEL);
    const normal = await import("./client");
    expect((await normal.getEffectiveConfig()).writerModel).toBe("regular");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const send = vi.fn(
      async (_url: string, _opts: RequestInit) =>
        new Response("{}", { status: 429 }),
    );
    vi.stubGlobal("fetch", send);
    await expect(
      completeText("x", "人".repeat(gameLimits.chars)),
    ).rejects.toThrow("48000");
    expect(send).not.toHaveBeenCalled();
    await expect(
      completeText("x", "好", { json: true, maxTokens: 99999 }),
    ).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(send.mock.calls[0][1].body))).toMatchObject({
      max_tokens: 4096,
      reasoning_effort: "low",
      model: GEMINI_TOWN_MODEL,
    });
    send.mockImplementation(async () => new Response("{}", { status: 400 }));
    await expect(completeText("x", "好", { json: true })).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(2);
    const stream = createLLMClient(cfg).chatStream({
      model: cfg.writerModel,
      messages: [{ role: "user", content: "测试" }],
    });
    await expect(stream.next()).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(3);
    vi.stubEnv("GEMINI_API_KEY", "");
    await expect(getEffectiveConfig()).rejects.toThrow("未读取");
    vi.stubEnv("STORYLOOM_TOWN_MODEL", "default");
    expect((await getEffectiveConfig()).writerModel).toBe("regular");
  });
});
