import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * v3.76.0 → 后续：妆阁「肢体」界面的小人。
 * 最初是 CC0 素体六张透明 PNG 拼图；用户确认「肢体换成男/女偶，玩偶，其他默认」后，
 * LimbFigure 改为与互动抽屉同款的 3D 男/女裸体玩偶（WebGL + GLTF）。
 * 旧的六张 PNG 仍保留在 public/dolls/limbs，仅作 WebGL 不可用时的静态兜底素材。
 */
const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
// 2026-12-25 脱敏：人偶资产本地自备（docs/LOCAL_ASSETS.md），CI 无资产时跳过真文件用例
const hasDollAssets =
  fs.existsSync(path.join(ROOT, "public/dolls/doll-female.glb")) &&
  fs.existsSync(path.join(ROOT, "public/dolls/limbs"));

const GENDERS = ["female", "male"] as const;
const SIDES = ["front", "back"] as const;
const PARTS = ["head", "torso", "arm_l", "arm_r", "leg_l", "leg_r"] as const;

describe("妆阁「肢体」界面：3D 男/女玩偶", () => {
  it.skipIf(!hasDollAssets)("3D 玩偶资产：女偶 + 裸体贴图、男偶 + 裸体贴图都在本地 public/dolls；旧六张 PNG 仍保留作兜底", () => {
    for (const f of ["doll-female.glb", "doll-female-opt.glb", "doll-female-nude.png", "doll-female-nude-v2.png", "doll-male.glb", "doll-male-nude.png"]) {
      const p = path.join(ROOT, "public/dolls", f);
      expect(fs.existsSync(p), p).toBe(true);
      expect(fs.statSync(p).size).toBeGreaterThan(100_000);
    }
    for (const g of GENDERS) {
      for (const s of SIDES) {
        const full = path.join(ROOT, "public/dolls/limbs", `${g}-${s}-full.png`);
        expect(fs.existsSync(full), full).toBe(true);
        for (const part of PARTS) {
          const file = path.join(ROOT, "public/dolls/limbs", `${g}-${s}-${part}.png`);
          expect(fs.existsSync(file), file).toBe(true);
        }
      }
    }
  });

  it("LimbFigure：Three.js 加载男/女玩偶（裸体），女偶走 doll-assets 回退链，不再渲染六张平面小人，也不调用任何接口", () => {
    const src = read("src/components/game/saga/LimbFigure.tsx");
    const assets = read("src/components/game/saga/doll-assets.ts");
    expect(src).toContain('"use client"');
    expect(src).toContain("export function LimbFigure");
    expect(src).toContain("import(");
    expect(src).toContain('import("three/examples/jsm/loaders/GLTFLoader.js")');
    expect(src).toContain("loadRig(loader,texLoader,gender)");
    const rig=read("src/components/game/saga/yunxi-rig.ts");
    expect(rig).toContain("loadFemaleDoll(loader,textures,femaleDollOrder(pref))");
    expect(assets).toContain("/dolls/doll-female-nude.png");
    expect(assets).toContain("/dolls/doll-female-nude-v2.png");
    expect(assets).toContain("/dolls/doll-female-nude-v3.png");
    expect(assets).toContain("/dolls/doll-female-opt.glb");
    expect(assets).toContain("/dolls/doll-female-v3.glb");
    expect(assets).toContain("/dolls/doll-female.glb");
    expect(rig).toContain("/dolls/doll-male-nude.png");
    expect(src).toContain('String(mat.name || "").includes("Superhero_Male")');
    expect(src).toContain('["Puffer", "Cardigan", "Skirt", "Choker"]');
    expect(src).toContain("ALL_OUTFIT");
    expect(src).toContain("atl-frame3d");
    expect(src).toContain("atl3d-mount");
    expect(src).not.toContain("src={`/dolls/limbs/${gender}-${side}-${id}.png`}");
    expect(src).not.toContain("atl-toggle");
    expect(src).not.toContain("/api/");
    expect(src).not.toMatch(/https?:\/\//);
  });

  it("妆阁接线：默认仍显示「肢体」分支（3D 玩偶）；顶栏保留「肢体 / 布偶」，布偶分支仍在", () => {
    const ui = read("src/components/game/saga/AttirePanel.tsx");
    expect(ui).toContain('import { LimbFigure } from "./LimbFigure"');
    expect(ui).toContain("const [limbMode, setLimbMode] = useState(true)");
    expect(ui).toContain("<LimbFigure");
    expect(ui).toContain(">肢体</button>");
    expect(ui).toContain(">布偶</button>");
    // 2026-12-26：v3.104 起攻击合并进互动页「恶意」并与部位联动；妆阁肢体区只展示衣装/伤势与迁移说明
    expect(ui).toContain("攻击功能已统一合并至互动页「恶意」中，与人偶部位选择联动");
    expect(ui).not.toContain("可互动 · 点手脚、胳膊或腿这里就能砍下 / 废掉 / 折断 / 贯穿");
    expect(ui).toContain("at-limb-figure");
    expect(ui).not.toContain(">平面</button>");
    expect(ui).toContain("<Doll3D gender={gender} pose={attire.pose} side={side} attire={attire}");
    expect(ui).toContain('const [dollMode, setDollMode] = useState(false)');
    expect(ui).toContain('localStorage.getItem("storyloom_attire_doll3d") === "1"');
  });

  it("样式：3D 舞台透明融入妆阁宣纸底（无违和框）；加载中、伤口小标、移动端尺寸都有；保留 reduced-motion", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain(".at-limbs .atl-frame{position:relative;flex:none;max-width:100%}");
    expect(css).toContain(".at-limbs .atl-atk{flex:none;align-self:stretch;");
    expect(css).toContain(".atl-frame3d");
    expect(css).toContain("background: transparent;");
    expect(css).toContain(".atl3d-mount");
    expect(css).toContain(".atl3d-canvas");
    expect(css).toContain(".atl3d-loading");
    expect(css).toContain(".atl-wound-badge");
    expect(css).toContain("@media (max-width: 640px)");
    expect(css).toContain("prefers-reduced-motion:reduce");
  });
});
