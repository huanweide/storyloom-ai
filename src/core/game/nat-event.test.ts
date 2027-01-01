/**
 * nat20 / nat1 意外钩子自测（2026-12-16）
 *
 * 钩子只产「附加提示词」交给正文生成，不宣布结果——
 * 所以测试专门钉住：非天生面返回 null、题材各异、确定性可复现、文案不含成败宣判。
 */
import { describe, it, expect } from "vitest";
import { natEvent } from "./nat-event";

describe("natEvent —— 天生大成功/大失败的事件钩子", () => {
  it("d20 必须是 1 或 20，否则返回 null", () => {
    for (const face of [0, 2, 10, 19, 21, -1, NaN, undefined]) {
      expect(natEvent(face as number, "xianxia")).toBeNull();
    }
  });

  it("20 给大成功钩子，1 给大失败钩子", () => {
    expect(natEvent(20, "xianxia")?.tier).toBe("critical_success");
    expect(natEvent(1, "xianxia")?.tier).toBe("critical_fail");
  });

  it("四题材各有具体意外，同题材两档文案不同", () => {
    for (const genre of ["xianxia", "urban", "mystery", "general"]) {
      const good = natEvent(20, genre);
      const bad = natEvent(1, genre);
      expect(good?.hint).toBeTruthy();
      expect(bad?.hint).toBeTruthy();
      expect(good!.hint).not.toBe(bad!.hint);
      expect(good!.hint.length).toBeGreaterThan(6);
    }
    expect(natEvent(1, "xianxia")!.hint).toContain("旧伤");
    expect(natEvent(1, "urban")!.hint).not.toBe(natEvent(1, "mystery")!.hint);
  });

  it("确定性选择：同 seed 复现，不同 seed 能换条目", () => {
    expect(natEvent(20, "xianxia", 3)).toEqual(natEvent(20, "xianxia", 3));
    const variants = new Set([0, 1, 2].map((s) => natEvent(20, "xianxia", s)!.hint));
    expect(variants.size).toBeGreaterThan(1);
    // 小数、负数也按 round + 取模落点，不抛错
    expect(natEvent(1, "general", -1.2)).toEqual(natEvent(1, "general", 2));
  });

  it("未知题材回落到 general，不抛错", () => {
    expect(natEvent(20, "unknown-genre")).toEqual(natEvent(20, "general"));
    expect(natEvent(1, "")).toEqual(natEvent(1, "general"));
  });

  it("只是提示 AI 演一笔，不直接宣判结果", () => {
    const hints = ["xianxia", "urban", "mystery", "general"].flatMap((g) => [
      natEvent(20, g, 0)!.hint, natEvent(20, g, 1)!.hint,
      natEvent(1, g, 0)!.hint, natEvent(1, g, 1)!.hint,
    ]);
    for (const hint of hints) {
      expect(hint).not.toMatch(/判定成功|判定失败|你成功了|你失败了|因此获胜|因此落败/);
    }
  });
});
