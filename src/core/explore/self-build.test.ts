import { describe, expect, it } from "vitest";
import {
  getInjectDepthOption,
  INJECT_DEPTH_OPTIONS,
  normalizeInjectDepth,
  type AdoptedItem,
} from "./types";
import { buildExploreSystemPrompt } from "./prompt";

describe("探讨模式：自我构筑设定与分层直接注入", () => {
  it("提供 0-4 五档层级，越界输入安全回退默认值", () => {
    expect(INJECT_DEPTH_OPTIONS.map((o) => o.depth)).toEqual([0, 1, 2, 3, 4]);
    expect(normalizeInjectDepth(0)).toBe(0);
    expect(normalizeInjectDepth(4)).toBe(4);
    expect(normalizeInjectDepth(9, 2)).toBe(2);
    expect(normalizeInjectDepth(-1, 3)).toBe(3);
    expect(normalizeInjectDepth("abc", 2)).toBe(2);
    expect(getInjectDepthOption(2)?.alwaysOn).toBe(true);
    expect(getInjectDepthOption(3)?.alwaysOn).toBe(false);
    expect(getInjectDepthOption(99)).toBeUndefined();
  });

  it("直注设定按第 2 层 → 第 1 层 → 第 0 层顺序注入，且不截断到 150 字", () => {
    const longRule = "铁律：城内禁止私斗，违者由巡夜司当场押入黑牢。".repeat(12); // >260 字
    const adopted: AdoptedItem[] = [
      {
        id: "d0",
        step: "worldview",
        title: "零层最高铁律",
        content: "任何角色不得违背时空因果。",
        timestamp: 1,
        kind: "world",
        depth: 0,
        injectMode: "direct",
      },
      {
        id: "d1",
        step: "worldview",
        title: "一层指令前置",
        content: "输出时保持冷峻克制笔触。",
        timestamp: 2,
        kind: "world",
        depth: 1,
        injectMode: "direct",
      },
      {
        id: "d2",
        step: "worldview",
        title: "二层常驻规则",
        content: longRule,
        timestamp: 3,
        kind: "world",
        depth: 2,
        injectMode: "direct",
      },
      {
        id: "d3",
        step: "worldview",
        title: "三层背景参考",
        content: "北境常年落雪。",
        timestamp: 4,
        kind: "world",
        depth: 3,
        injectMode: "direct",
      },
    ];

    const prompt = buildExploreSystemPrompt(undefined, adopted, "free_talk");
    const i2 = prompt.indexOf("第 2 层 · 系统上下文");
    const i3 = prompt.indexOf("第 3-4 层 · 背景参考");
    const i1 = prompt.indexOf("第 1 层 · 指令上方");
    const i0 = prompt.indexOf("第 0 层 · 强效优先");

    expect(i2).toBeGreaterThan(-1);
    expect(i3).toBeGreaterThan(i2);
    expect(i1).toBeGreaterThan(i3);
    expect(i0).toBeGreaterThan(i1);
    expect(prompt).toContain(longRule);
  });
});
