import { describe, it, expect } from "vitest";
import { fadeAttireMarks, MARK_FADE_MS, type AttireState } from "./attire";
import { applyFullbody } from "./fullbody";
import { attireStatusChips } from "./attire-status";

const NOW = Date.UTC(2026, 11, 25, 12, 0, 0);
const mk = (at: number): AttireState => ({
  worn: {}, off: {}, insertables: [],
  marks: [{ label: "掌印", at }, { label: "墨字「奴」", at }],
  wounds: [
    { id: "w1", part: "leftArm", partLabel: "左臂", method: "折", kind: "break", at },
    { id: "w2", part: "rightHand", partLabel: "右手", method: "砍下", kind: "sever", at },
  ],
});

describe("疤痕可消失：时间自然淡去 + 沐浴净身洗净", () => {
  it("浅痕与可愈合伤随时间淡去；断肢 sever 永久保留", () => {
    const old = fadeAttireMarks(mk(NOW - MARK_FADE_MS - 1000), NOW);
    expect(old.marks).toBeUndefined();
    expect(old.wounds?.map((w) => w.kind)).toEqual(["sever"]);
  });

  it("时限内的痕迹仍在；老档/测试哨兵 at:1、at:3 不被误删", () => {
    expect(fadeAttireMarks(mk(NOW - 1000), NOW).marks).toHaveLength(2);
    expect(fadeAttireMarks(mk(1), NOW).marks).toHaveLength(2);
    expect(fadeAttireMarks(mk(3), NOW).marks).toHaveLength(2);
  });

  it("沐浴净身主动洗净所有痕迹，松绑仍保留痕迹", () => {
    const base = mk(NOW);
    const bath = applyFullbody(base, "bath", undefined, NOW);
    expect(bath.ok).toBe(true);
    expect(bath.attire.marks).toBeUndefined();
    expect(bath.line).toContain("洗净");
    const released = applyFullbody(base, "release", undefined, NOW);
    expect(released.attire.marks?.map((m) => m.label)).toContain("掌印");
  });

  it("正文/提示词与状态栏所见的痕迹都按淡去后的算", () => {
    const old = mk(NOW - MARK_FADE_MS - 1000);
    expect(attireStatusChips(old).some((c) => c.kind === "mark")).toBe(false);
    expect(attireStatusChips(old).some((c) => c.kind === "wound" && c.key.includes("w2"))).toBe(true);
  });
});
