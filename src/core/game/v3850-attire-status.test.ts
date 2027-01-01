import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { attireStatusChips, attireStatusSummary } from "./attire-status";

describe("v3.85.0 右侧状态栏 · 此刻状态统一读世界 attire", () => {
  it("姿态 / 分腿器 / 绳索 / 塞入物 / 痕迹 / 伤 全部实时成条", () => {
    const chips = attireStatusChips({
      worn: {}, off: {},       insertables: [
        { name: "小珠", where: "rear", at: 1 },
        { name: "香囊", where: "front", at: 2 },
      ],
      pose: "spread",
      restraints: ["spreader", "rope", "gag"],
      marks: [{ label: "掌印", at: 3 }],
      wounds: [{ id: "w1", part: "rightHand", partLabel: "右手", method: "砍下", kind: "sever", at: 4 }],
    });
    const texts = chips.map((c) => `${c.tag}·${c.label}`);
    expect(texts).toEqual([
      "姿态·双腿大张",
      "束缚·架着分腿器",
      "束缚·龟甲缚",
      "束缚·口里含着口球",
      "体内·后穴 · 小珠",
      "体内·前穴 · 香囊",
      "痕迹·屁股掌印（轻）",
      "伤·砍下 · 右手",
    ]);
    expect(chips.map((c) => c.kind)).toEqual(["pose", "restraint", "restraint", "restraint", "insertable", "insertable", "mark", "wound"]);
    expect(attireStatusSummary({ worn: {}, off: {}, insertables: [], restraints: ["spreader"] })).toBe("束缚：架着分腿器");
  });

  it("空状态不占条；站好（默认姿态）不显示；残缺/外来值不崩", () => {
    expect(attireStatusChips(null)).toEqual([]);
    expect(attireStatusChips({ worn: {}, off: {}, insertables: [], pose: "stand" })).toEqual([]);
    expect(attireStatusChips({ restraints: ["unknownThing"], insertables: [{ name: "", where: "rear" }] })).toEqual([]);
  });

  it("妆阁右栏与互动右栏都挂同一状态条；动作后广播账本变更，互动重读人物卡刷新", () => {
    const root = process.cwd();
    const attire = readFileSync(join(root, "src/components/game/saga/AttirePanel.tsx"), "utf8");
    const hub = readFileSync(join(root, "src/components/game/saga/InteractionHub.tsx"), "utf8");
    const css = readFileSync(join(root, "src/app/globals.css"), "utf8");
    expect(attire).toContain("<AttireStatusBar attire={data?.attire} />");
    expect(attire).toContain('notifyLedgerChanged("attire")');
    expect(attire).toContain('notifyLedgerChanged("attire", targetName)');
    expect(hub).toContain("onLedgerChanged(bump)");
    expect(hub).toContain("statusRev");
    expect(hub).toContain("attire={sheets[activeName]?.attire}");
    expect(hub).toContain("<AttireStatusBar");
    expect(css).toContain(".asb-restraint");
    expect(css).toContain(".asb-insertable");
    expect(css).toContain(".asb-wound");
  });
});
