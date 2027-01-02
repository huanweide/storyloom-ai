import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { ATTIRE_POSES, normalizeAttire } from "./attire";
import { composeOutfitEditPrompt, composeOutfitPoseEditPrompt, composeOutwardLook, poseRefFileName } from "./outfit-shot";

const ROOT = process.cwd();
// 2026-12-25 脱敏：姿势参考图是本地自备资产（docs/LOCAL_ASSETS.md），CI 无图时只跳过读真文件的用例
const hasPoseRef = fs.existsSync(path.join(ROOT, "data", "pose-ref", "stand.png"));

describe("v3.52.0 · 姿态参考接进画像（Xbot 假人 + 头像拼图）", () => {
  it.skipIf(!hasPoseRef)("九个姿态都有对应的开源假人姿势参考 PNG（真文件、是 PNG、不是空图）", () => {
    expect(ATTIRE_POSES).toEqual(expect.arrayContaining(["stand", "kneel", "prostrate", "bend", "sit", "lie", "spread", "legsUp", "armsBack"]));
    for (const p of ATTIRE_POSES) {
      const f = path.join(ROOT, "data", "pose-ref", `${p}.png`);
      expect(fs.existsSync(f), p + ".png 应在 data/pose-ref").toBe(true);
      const buf = fs.readFileSync(f);
      expect(buf.length).toBeGreaterThan(10_000);
      expect(buf.subarray(0, 4).toString("hex")).toBe("89504e47");
    }
  });

  it("poseRefFileName：认识的姿态给文件名，不认识给 null，缺省当站姿", () => {
    expect(poseRefFileName("spread")).toBe("spread.png");
    expect(poseRefFileName("armsBack")).toBe("armsBack.png");
    expect(poseRefFileName(undefined)).toBe("stand.png");
    expect(poseRefFileName(null)).toBe("stand.png");
    expect(poseRefFileName("dance")).toBeNull();
    expect(poseRefFileName("../evil")).toBeNull();
  });

  it("外化描述里姿态用中文写全（新补的五种都能读出来）", () => {
    const base = normalizeAttire({});
    expect(composeOutwardLook({ name: "阮白", gender: "female", attire: { ...base, pose: "spread" } })).toContain("双腿大张");
    expect(composeOutwardLook({ name: "阮白", gender: "female", attire: { ...base, pose: "legsUp" } })).toContain("抬起双腿");
    expect(composeOutwardLook({ name: "阮白", gender: "female", attire: { ...base, pose: "armsBack" } })).toContain("反剪");
    expect(composeOutwardLook({ name: "阮白", gender: "female", attire: { ...base, pose: "lie" } })).toContain("仰躺");
    expect(composeOutwardLook({ name: "阮白", gender: "female", attire: { ...base, pose: "prostrate" } })).toContain("跪伏");
  });

  it("composeOutfitEditPrompt：不附姿势参考时不多嘴；附了才追加左右对照说明", () => {
    const plain = composeOutfitEditPrompt({ name: "阮白", gender: "female", look: "阮白此刻双腿大张。" });
    expect(plain).not.toContain("左右对照");
    const withRef = composeOutfitEditPrompt({ name: "阮白", gender: "female", look: "阮白此刻双腿大张。", poseRef: true });
    expect(withRef.startsWith(plain)).toBe(true);
    expect(withRef).toContain("左右对照");
    expect(withRef).toContain("左半是阮白");
    expect(withRef).toContain("右半");
    expect(withRef).toContain("假人");
    expect(withRef).toContain("不要把假人");
  });

  it("玩家自定义模板仍生效，姿势参考说明是加在模板输出之后的技术附注", () => {
    const tpl = "自定模板：{{name}}／{{gender}}／{{look}}";
    expect(composeOutfitEditPrompt({ name: "阮白", gender: "female", look: "L", overrideTemplate: tpl })).toBe("自定模板：阮白／女子／L");
    const withRef = composeOutfitEditPrompt({ name: "阮白", gender: "female", look: "L", overrideTemplate: tpl, poseRef: true });
    expect(withRef.startsWith("自定模板：阮白／女子／L\n")).toBe(true);
    expect(withRef).toContain("左右对照");
  });

  it.skipIf(!hasPoseRef)("sharp 拼图链路可用：两张 512×768 参考拼成一张 1024×768 PNG", async () => {
    const a = fs.readFileSync(path.join(ROOT, "data", "pose-ref", "stand.png"));
    const b = fs.readFileSync(path.join(ROOT, "data", "pose-ref", "spread.png"));
    const left = await sharp(a).resize(512, 768, { fit: "cover" }).png().toBuffer();
    const right = await sharp(b).resize(512, 768, { fit: "contain", background: "#d9d4c9" }).png().toBuffer();
    const out = await sharp({ create: { width: 1024, height: 768, channels: 3, background: "#d9d4c9" } })
      .composite([{ input: left, left: 0, top: 0 }, { input: right, left: 512, top: 0 }])
      .png()
      .toBuffer();
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBe(1024);
    expect(meta.height).toBe(768);
  });

  it("多图提示词：图一人物设定、图二假人只借姿势；直白衣着词做温和替换", () => {
    const p = composeOutfitPoseEditPrompt({ name: "阮白", gender: "female", look: "阮白此刻双腿大张。里衣「素绢抹胸」、内裤「素白亵裤」。", poseLabel: "双腿大张" });
    expect(p).toContain("图一是古风人物「阮白」");
    expect(p).toContain("年轻女子");
    expect(p).toContain("图二只是一个假人模型");
    expect(p).toContain("绝不要把假人画进成品");
    expect(p).toContain("仰躺着，双膝弯起、两膝分开");
    expect(p).not.toContain("亵裤");
    expect(p).not.toContain("抹胸");
    expect(p).toContain("内衫");
    const noPose = composeOutfitPoseEditPrompt({ name: "顾砚", gender: "male", look: "站好", poseLabel: "站好", poseRef: false });
    expect(noPose).toContain("男子");
    expect(noPose).not.toContain("图二");
  });

  it("路由接线：非站姿经百炼多图通路（头像 + 假人两张各自独立），失败才落回硅基流动单图；不拼图", () => {
    const src = fs.readFileSync(path.join(ROOT, "src/app/api/game/world/attire/shot/route.ts"), "utf8");
    expect(fs.readFileSync(path.join(ROOT, "src/core/game/current-outfit.ts"), "utf8")).toContain('const SHOT_PROMPT_REV = "v6"');
    expect(src).toContain("bailianImageEdit");
    expect(src).toContain("composeOutfitPoseEditPrompt");
    expect(src).toContain("poseName !== \"stand\"");
    expect(src).toContain("pose-ref");
    expect(src).toContain("avatarPath");
    expect(src).toContain("provider: \"bailian\"");
    expect(src).toContain("poseRef: true");
    expect(src).not.toContain(".composite(");
    const helper = fs.readFileSync(path.join(ROOT, "src/core/llm/bailian-cli.ts"), "utf8");
    expect(helper).toContain('"image", "edit"');
    expect(helper).toContain('"--image", input.avatarPath, "--image", input.posePath');
    expect(helper).toContain("wan2.7-image");
    expect(helper).toContain("BAILIAN_CALLER_NAME");
    // 硅基流动单图通路仍保留作兜底：只用头像 ref
    const idx = src.indexOf("const result = await generateImageWithReference(");
    expect(src.slice(idx, idx + 360)).toContain("      ref,");
  });

  it("姿态渲染脚本：新增五种姿态、躺姿用抬高的俯视角（不是正面透视缩短）", () => {
    const py = fs.readFileSync(path.join(ROOT, "scripts/pose-ref/render_poses.py"), "utf8");
    for (const k of ['"prostrate"', '"lie"', '"spread"', '"legsUp"', '"armsBack"']) expect(py).toContain(k);
    expect(py).toContain("POSE_YAW");
    expect(py).toContain("POSE_TOPVIEW");
    expect(py).toContain("to_track_quat");
    expect(py).toContain("cam.data.ortho_scale = max(2.2, dx * 1.72, dz * 1.25)");
  });
});
