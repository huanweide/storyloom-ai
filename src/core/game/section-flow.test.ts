import { describe, expect, it } from "vitest";
import { clampChapterWords, DEFAULT_CHAPTER_WORDS, normalizeSectionMode } from "./chapter-words";
import { DEFAULT_WORLD_SETTINGS, normalizeWorldSettings } from "./npc-line";
import {
  buildContextWindow,
  mergeCrossSectionRounds,
  shouldAutoRollSection,
  shouldPromptNewSection,
  shouldRunRollingSummary,
  toContextOnlyTurns,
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

  it("无感续节：旧节轮次改列为只读上文（负序号、contextOnly、剔除空快照）", () => {
    const out = toContextOnlyTurns(
      [
        { round: 1, playerAction: "推门", narrative: "门开了。" },
        { round: 2, playerAction: "（空过）", narrative: "" },
        { round: 3, playerAction: "坐下", narrative: "她递来一盏茶。" },
      ],
      { index: 20, title: "第20节" },
    );
    expect(out).toHaveLength(2);
    expect(out.map((t) => t.round)).toEqual([-2, -1]);
    expect(out.every((t) => t.contextOnly === true)).toBe(true);
    expect(out.every((t) => t.sectionIndex === 20 && t.sectionTitle === "第20节")).toBe(true);
    expect(out.map((t) => t.narrative)).toEqual(["门开了。", "她递来一盏茶。"]);
    expect(Math.max(...out.map((t) => t.round))).toBeLessThan(1);
  });

  it("上下文滑窗：只保留最新 maxSections 节（默认 5），更早自动清理，顺序不乱", () => {
    const sections = Array.from({ length: 7 }, (_, i) => ({
      index: i + 1,
      title: `第${i + 1}节`,
      turns: [
        { round: 1, playerAction: `a${i + 1}-1`, narrative: `n${i + 1}-1` },
        { round: 2, playerAction: `a${i + 1}-2`, narrative: `n${i + 1}-2` },
      ],
    }));
    const win = buildContextWindow(sections);
    // 7 节只留最新 5 节（3..7）
    expect(win).toHaveLength(10);
    expect(win[0].narrative).toBe("n3-1");
    expect(win[0].sectionIndex).toBe(3);
    expect(win[0].sectionTitle).toBe("第3节");
    expect(win[win.length - 1].narrative).toBe("n7-2");
    expect(win.map((t) => t.round)).toEqual(Array.from({ length: 10 }, (_, i) => i - 10));
    expect(win.every((t) => t.contextOnly === true)).toBe(true);
    expect(win.some((t) => t.narrative.startsWith("n1-") || t.narrative.startsWith("n2-"))).toBe(false);

    // 店里内置只要最近一节：maxSections=1 → 仅第 7 节
    const one = buildContextWindow(sections, 1);
    expect(one).toHaveLength(2);
    expect(one.every((t) => t.sectionIndex === 7)).toBe(true);
    expect(one.map((t) => t.round)).toEqual([-2, -1]);
  });
});
