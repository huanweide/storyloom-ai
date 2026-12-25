import { describe, expect, it } from "vitest";
import { clampChapterWords, DEFAULT_CHAPTER_WORDS, normalizeSectionMode } from "./chapter-words";
import { DEFAULT_WORLD_SETTINGS, normalizeWorldSettings } from "./npc-line";
import {
  mergeCrossSectionRounds,
  shouldAutoRollSection,
  shouldPromptNewSection,
  shouldRunRollingSummary,
} from "./section-flow";

describe("P0 · 无界分节配置与纯函数", () => {
  it("支持 0（无上限）与大上限；默认值 5000 + auto 模式", () => {
    expect(DEFAULT_CHAPTER_WORDS).toBe(5000);
    expect(clampChapterWords(0)).toBe(0);
    expect(clampChapterWords("0")).toBe(0);
    expect(clampChapterWords(80000)).toBe(80000);
    expect(clampChapterWords(100)).toBe(1500);
    expect(clampChapterWords(-1)).toBe(5000);
    expect(clampChapterWords(undefined)).toBe(5000);

    expect(normalizeSectionMode("auto")).toBe("auto");
    expect(normalizeSectionMode("prompt")).toBe("prompt");
    expect(normalizeSectionMode("unlimited")).toBe("unlimited");
    expect(normalizeSectionMode("bad")).toBe("auto");

    expect(DEFAULT_WORLD_SETTINGS.sectionMode).toBe("auto");
    expect(DEFAULT_WORLD_SETTINGS.sectionWords).toBe(5000);
    expect(normalizeWorldSettings({ sectionWords: 0, sectionMode: "unlimited" })).toMatchObject({
      sectionWords: 0,
      sectionMode: "unlimited",
    });
  });

  it("自动分节 / 满字先问我 / 无上限阶段总结 互不干扰", () => {
    expect(shouldAutoRollSection({ mode: "auto", targetWords: 5000, currentWords: 5100 })).toBe(true);
    expect(shouldAutoRollSection({ mode: "auto", targetWords: 5000, currentWords: 4999 })).toBe(false);
    expect(shouldAutoRollSection({ mode: "auto", targetWords: 0, currentWords: 99999 })).toBe(false);
    expect(shouldAutoRollSection({ mode: "prompt", targetWords: 5000, currentWords: 6000 })).toBe(false);

    expect(shouldPromptNewSection({ mode: "prompt", targetWords: 5000, currentWords: 5000 })).toBe(true);
    expect(shouldPromptNewSection({ mode: "auto", targetWords: 5000, currentWords: 5000 })).toBe(false);

    expect(shouldRunRollingSummary({ mode: "unlimited", targetWords: 0, currentWords: 4999, lastSummaryWords: 0 })).toBe(false);
    expect(shouldRunRollingSummary({ mode: "unlimited", targetWords: 0, currentWords: 5000, lastSummaryWords: 0 })).toBe(true);
    expect(shouldRunRollingSummary({ mode: "unlimited", targetWords: 0, currentWords: 6500, lastSummaryWords: 5000 })).toBe(false);
    expect(shouldRunRollingSummary({ mode: "auto", targetWords: 0, currentWords: 5000, lastSummaryWords: 0 })).toBe(true);
  });

  it("跨节连续读取最近轮次：新节不足 4 轮时自动从上一节末尾补足", () => {
    const prev = [
      { round: 8, playerAction: "a8", narrative: "n8" },
      { round: 9, playerAction: "a9", narrative: "n9" },
      { round: 10, playerAction: "a10", narrative: "n10" },
    ];
    const cur = [{ round: 1, playerAction: "a1", narrative: "n1" }];
    const merged = mergeCrossSectionRounds({ currentRounds: cur, previousRounds: prev, minCount: 4 });
    expect(merged.map((t) => t.narrative)).toEqual(["n8", "n9", "n10", "n1"]);

    const full = [
      { round: 1, playerAction: "a1", narrative: "n1" },
      { round: 2, playerAction: "a2", narrative: "n2" },
      { round: 3, playerAction: "a3", narrative: "n3" },
      { round: 4, playerAction: "a4", narrative: "n4" },
    ];
    expect(mergeCrossSectionRounds({ currentRounds: full, previousRounds: prev, minCount: 4 })).toHaveLength(4);
  });
});
