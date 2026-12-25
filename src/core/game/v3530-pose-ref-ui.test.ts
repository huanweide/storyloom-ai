import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
// 2026-12-25 脱敏：姿势参考图本地自备，CI 无资产时跳过读真文件的用例（其余静态断言照跑）
const hasPoseRefs = ["public/pose-ref/stand.png", "data/pose-ref/stand.png"].every((p) => fs.existsSync(path.join(ROOT, p)));

describe("v3.55.0 · 姿势假人降级为可开关的参考图（默认关、不再可点）", () => {
  it.skipIf(!hasPoseRefs)("九个姿态的假人参考图都在 public/pose-ref 与 data/pose-ref，且两边一致", () => {
    const poses = ["stand", "kneel", "prostrate", "bend", "sit", "lie", "spread", "legsUp", "armsBack"];
    for (const p of poses) {
      const a = path.join(ROOT, "public/pose-ref", `${p}.png`);
      const b = path.join(ROOT, "data/pose-ref", `${p}.png`);
      expect(fs.existsSync(a), a).toBe(true);
      expect(fs.existsSync(b), b).toBe(true);
      expect(fs.statSync(a).size).toBeGreaterThan(10000);
      expect(fs.readFileSync(a).equals(fs.readFileSync(b))).toBe(true);
    }
  });

  it("v3.87 面板瘦身：移除顶栏冗余「姿势参考」静态 PNG 开关，保留画像风格与衣装示意", () => {
    const src = read("src/components/game/saga/AttirePanel.tsx");
    expect(src).toContain("OUTFIT_STYLES, OUTFIT_STYLE_LABEL");
    expect(src).not.toContain("at-poseref-toggle");
    expect(src).not.toContain("at-poseref-box");
    expect(src).toContain("衣装示意");
  });

  it("假人不再可点；v3.87 姿态统一在暗牢 3D 素体中驱动", () => {
    const src = read("src/components/game/saga/AttirePanel.tsx");
    expect(src).not.toContain('className="at-pose-ref-btn"');
    expect(src).not.toContain("void runFullbody(next)");
    expect(src).not.toContain('className="at-pose-ref"');
    expect(src).not.toContain("at-pose-ref-quick");
    expect(src).not.toContain("at-pose-quick");
    const dg = read("src/components/game/saga/DungeonPanel.tsx");
    expect(dg).toContain('stage="dungeon"');
    expect(dg).toContain('data-pose-act={pid}');
  });

  it("样式：参考图 96×144、不接收点击（pointer-events:none）、纸色虚线框", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain(".at-poseref-img{width:96px;height:144px");
    expect(css).toContain("pointer-events:none");
    expect(css).toContain(".at-poseref-toggle");
    expect(css).toContain(".at-poseref-box");
    expect(css).toContain(".at-poseref-toggle.is-on");
  });
});
