import { describe, expect, it, vi, afterEach } from "vitest";
import { gameLimits, reserveGameCall } from "./game-budget";
import { getEffectiveConfig } from "./game-client";
import { GEMINI_TOWN_MODEL } from "./town-gemini";

vi.mock("./client", async (importOriginal) => {
  const real = await importOriginal<typeof import("./client")>();
  return {
    ...real,
    getEffectiveConfig: vi.fn(async () => ({
      defaultTemperature: 0.7,
      defaultTopP: 0.9,
      maxTokensPerRequest: 4096,
      contextWindowSize: 65536,
      apiKey: "k",
      baseURL: "https://example.com/v1",
      writerModel: "regular",
      architectModel: "regular",
      reviewerModel: "regular",
      summarizeModel: "regular",
      extractorModel: "regular",
      disableThinking: false,
      fallbackModels: [],
    })),
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("游戏本无全局硬限额且默认尊重设置页模型", () => {
  it("已取消全局每分钟/每日/字符硬限额，reserveGameCall 放行不拦人", () => {
    expect(gameLimits.minute).toBe(0);
    expect(gameLimits.day).toBe(0);
    expect(gameLimits.chars).toBe(0);
    for (let i = 0; i < 60; i++) expect(() => reserveGameCall(i)).not.toThrow();
  });

  it("默认走设置页保存的全局模型，仅显式 STORYLOOM_TOWN_MODEL=gemini 切 Gemini", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubEnv("STORYLOOM_TOWN_MODEL", "");
    expect((await getEffectiveConfig()).writerModel).toBe("regular");

    vi.stubEnv("STORYLOOM_TOWN_MODEL", "gemini");
    expect((await getEffectiveConfig()).writerModel).toBe(GEMINI_TOWN_MODEL);
  });
});
