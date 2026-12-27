import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  FOOT_POSE_ANGLES,
  FOOT_POSE_OPTIONS,
  M_SPREAD_HIP_DROP,
  M_SPREAD_ROTATIONS,
  easeStep,
  easeStepRealtime,
} from "./doll-foot-pose";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("v3.103.0 · 女偶玉足三档姿态与 M 字开腿（flat 零回归 + 轴映射 + 材质分裂修复）", () => {
  it("flat 零回归：foot / toe 增益恒为 0，默认三档齐全", () => {
    expect(FOOT_POSE_ANGLES.flat).toEqual({ footXDeg: 0, toeXDeg: 0 });
    expect(FOOT_POSE_OPTIONS.map((o) => o.id)).toEqual(["flat", "relaxed", "pointed"]);
    expect(FOOT_POSE_OPTIONS.map((o) => o.label)).toEqual(["平踩", "放松", "绷脚"]);
    expect(FOOT_POSE_ANGLES.relaxed).toEqual({ footXDeg: 12, toeXDeg: 8 });
    expect(FOOT_POSE_ANGLES.pointed).toEqual({ footXDeg: 32, toeXDeg: -6 });
  });

  it("M 字开腿轴映射：Blender→glTF 的 Y→-Z / Z→Y 与实测骨骼角一致", () => {
    const rot = (bone: string, axis: string) =>
      M_SPREAD_ROTATIONS.find((r) => r.bone === bone && r.axis === axis)?.deg;
    // 骨盆后仰 + 上身微后仰（Blender X 轴不变）
    expect(rot("J_Bip_C_Hips", "X")).toBe(-18);
    expect(rot("J_Bip_C_Spine", "X")).toBe(-8);
    // 双臂外展：Blender L/R UpperArm Y=±66 → glTF Z=∓66
    expect(rot("J_Bip_L_UpperArm", "Z")).toBe(-66);
    expect(rot("J_Bip_R_UpperArm", "Z")).toBe(66);
    // 大腿抬向前上 + 外张（L 外展 Z=-38，R 外展 Z=+38）
    expect(rot("J_Bip_L_UpperLeg", "X")).toBe(-112);
    expect(rot("J_Bip_R_UpperLeg", "X")).toBe(-112);
    expect(rot("J_Bip_L_UpperLeg", "Z")).toBe(-38);
    expect(rot("J_Bip_R_UpperLeg", "Z")).toBe(38);
    // 屈膝收折
    expect(rot("J_Bip_L_LowerLeg", "X")).toBe(108);
    expect(rot("J_Bip_R_LowerLeg", "X")).toBe(108);
    // 勾脚足底朝镜头 + 脚尖微外八（Blender Z=∓22 → glTF Y=∓22）
    expect(rot("J_Bip_L_Foot", "X")).toBe(-42);
    expect(rot("J_Bip_R_Foot", "X")).toBe(-42);
    expect(rot("J_Bip_L_Foot", "Y")).toBe(-22);
    expect(rot("J_Bip_R_Foot", "Y")).toBe(22);
    expect(M_SPREAD_HIP_DROP).toBe(-0.58);
    // 共 18 条精确骨骼角，完整覆盖骨盆/脊柱/双臂/双腿/双脚
    expect(M_SPREAD_ROTATIONS.length).toBe(18);
  });

  it("0.25s 平滑插值：tau=1/12 → 0.25s 到达约 95%，dt 钳制在 0.05s 防跳变", () => {
    let v = 0;
    for (let i = 0; i < 15; i++) v += (1 - v) * easeStep(0.25 / 15);
    expect(v).toBeGreaterThan(0.93);
    expect(v).toBeLessThan(0.98);
    expect(easeStep(10)).toBe(easeStep(0.05));
    expect(easeStep(0)).toBe(0);
  });

  it("v3.109.1 真实时间缓动：低帧率下一帧 0.25s 也到位（≥95%），上限 0.5s 防跳变", () => {
    // 旧 easeStep 会把 0.25s 夹成 0.05s → 只剩 45%，低帧率时要连吃多帧才收敛（真机实测 3–6s 才恢复）
    expect(easeStepRealtime(0.25)).toBeGreaterThan(0.94);
    expect(easeStep(0.25)).toBeLessThan(0.5);
    expect(easeStepRealtime(0.5)).toBeGreaterThan(0.995);
    expect(easeStepRealtime(10)).toBe(easeStepRealtime(0.5));
    expect(easeStepRealtime(0)).toBe(0);
  });

  it("Doll3D.tsx 接线：ToeBase 入骨架、footPose prop、三档+M 字 UI、偏好持久化、贴图指纹", () => {
    const src = read("src/components/game/saga/Doll3D.tsx");
    expect(src).toContain('"J_Bip_L_ToeBase", "J_Bip_R_ToeBase"');
    expect(src).toContain("footPose?: DollFootPose");
    expect(src).toContain('from "@/core/game/doll-foot-pose"');
    expect(src).toContain("M_SPREAD_ROTATIONS");
    expect(src).toContain("const poseRotWorld =");
    expect(src).toContain("poseRotWorld(r.bone, axis, r.deg * ms)");
    expect(src).toContain("FOOT_POSE_ANGLES");
    expect(src).toContain('data-foot-pose={o.id}');
    expect(src).toContain('data-foot-pose="mSpread"');
    expect(src).toContain('window.localStorage.setItem(FOOT_POSE_PREF_KEY, v)');
    expect(src).toContain("HOSIERY_TEX_VER");
    expect(src).toContain("poseRot(\"J_Bip_L_ToeBase\", X_AXIS, toeExtraX)");
    // 男偶与默认站姿不受影响：所有新增旋转以增益 / ms 为门控
    expect(src).toContain("if (ms > 0.001)");
    expect(src).toContain("if (footExtraX)");
  });

  it("材质分裂修复：FootFill_SKIN 入 Toon 且清 MASK、JadeFeet_SKIN 单面、AnusRosette 线性色对齐 Body", () => {
    const look = read("src/components/game/saga/doll-anime-look.ts");
    expect(look).toContain('const isFootFill = nm.includes("FootFill_SKIN")');
    expect(look).toContain('const isJadeFeet = nm.includes("JadeFeet_SKIN")');
    expect(look).toContain("isJadeFeet || isFootFill");
    expect(look).toContain("alphaTest: isFootFill ? 0 :");
    expect(look).toContain("side: isJadeFeet || isFootFill ? THREE.FrontSide :");
    expect(look).toContain("const skinR = 0.979;");
    expect(look).toContain("const skinG = 0.757;");
    expect(look).toContain("const skinB = 0.742;");
    // 缓存指纹已递增，防浏览器吃旧 GLB/贴图
    const assets = read("src/components/game/saga/doll-assets.ts");
    expect(assets).toContain("?v=polish_c3d9bd7ba50f");
    expect(assets).not.toContain("?v=peach_g1\"");
  });
});
