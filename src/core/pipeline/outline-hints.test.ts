/**
 * 章纲提示卡（起承转合 / 线A / 线B / 章末钩子）单测
 *
 * 钉三件事：
 *  ① 界面多彩按钮显示的四个提示，与章纲提示词是同一份 chips（同源）；
 *  ② 有剧情线时 线A=主线标题、线B=副线标题；没线时退回默认名；
 *  ③ 提示词块包含四拍比例与书写的格式约定。
 */
import { describe, it, expect } from "vitest";
import { buildOutlineHintChips, formatOutlineHintBlock } from "./outline-hints";

describe("章纲提示卡（起承转合 / 线A / 线B / 章末钩子）", () => {
  it("固定给出 4 张提示卡，顺序与标签固定", () => {
    const chips = buildOutlineHintChips();
    expect(chips.map((c) => c.key)).toEqual(["beats", "lineA", "lineB", "hook"]);
    expect(chips.map((c) => c.label)).toEqual(["起承转合", "线A", "线B", "章末钩子"]);
  });

  it("有主线/副线标题时，线A/线B 用真名（提示词与界面同源）", () => {
    const chips = buildOutlineHintChips({ mainTitle: "青岚复仇线", subTitle: "药铺身世线" });
    const lineA = chips.find((c) => c.key === "lineA")!;
    const lineB = chips.find((c) => c.key === "lineB")!;
    expect(lineA.hint).toContain("青岚复仇线");
    expect(lineB.hint).toContain("药铺身世线");
  });

  it("没给线名时退回「主线 / 副线」默认名", () => {
    const chips = buildOutlineHintChips();
    expect(chips.find((c) => c.key === "lineA")!.hint).toContain("主线");
    expect(chips.find((c) => c.key === "lineB")!.hint).toContain("副线");
  });

  it("提示词块含四拍比例、四张提示卡标签和格式约定", () => {
    const chips = buildOutlineHintChips({ mainTitle: "甲线", subTitle: "乙线" });
    const block = formatOutlineHintBlock(chips);
    expect(block).toContain("起承转合");
    expect(block).toContain("20%");
    expect(block).toContain("35%");
    expect(block).toContain("30%");
    expect(block).toContain("15%");
    expect(block).toContain("线A");
    expect(block).toContain("线B");
    expect(block).toContain("章末钩子");
    expect(block).toContain("【起】【承】【转】【合】");
  });
});
