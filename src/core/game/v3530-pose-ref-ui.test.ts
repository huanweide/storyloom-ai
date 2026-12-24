import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("v3.55.0 · 姿势假人降级为可开关的参考图（默认关、不再可点）", () => {
  it("九个姿态的假人参考图都在 public/pose-ref 与 data/pose-ref，且两边一致", () => {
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

  it("面板：默认关闭的「姿势参考（供作图）」开关，打开才显示假人图，随 attire.pose 切换", () => {
    const src = read("src/components/game/saga/AttirePanel.tsx");
    expect(src).toContain("OUTFIT_STYLES, OUTFIT_STYLE_LABEL, poseRefFileName");
    expect(src).toContain("const [showPoseRef, setShowPoseRef] = useState(false)");
    expect(src).toContain("at-poseref-toggle");
    expect(src).toContain("姿势参考 · {showPoseRef ? \"开\" : \"关\"}");
    expect(src).toContain("showPoseRef && (");
    expect(src).toContain('className="at-poseref-box"');
    expect(src).toContain('data-pose={attire.pose || "stand"}');
    expect(src).toContain('src={`/pose-ref/${poseRefFileName(attire.pose || "stand") || "stand.png"}`}');
    expect(src).toContain("at-poseref-img");
    expect(src).toContain("仅供作图参考");
    expect(src).toContain("衣装示意");
  });

  it("假人不再可点：不调全身玩法；姿态统一由下方「摆弄姿态」chips 调 runFullbody；开关状态存本地", () => {
    const src = read("src/components/game/saga/AttirePanel.tsx");
    expect(src).not.toContain('className="at-pose-ref-btn"');
    expect(src).not.toContain("void runFullbody(next)");
    expect(src).not.toContain('className="at-pose-ref"');
    expect(src).not.toContain("at-pose-ref-quick");
    expect(src).not.toContain("at-pose-quick");
    expect(src).toContain('localStorage.setItem("storyloom_poseref_on"');
    expect(src).toContain('localStorage.getItem("storyloom_poseref_on") === "1"');
    // runFullbody 仍由 chips 统一调用
    expect(src).toContain("onClick={() => void runFullbody(d)}");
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
