import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
// 2026-12-25 脱敏：人偶模型本地自备（docs/LOCAL_ASSETS.md），CI 无资产时只跳过读 GLB 真文件的用例
const hasDollAssets =
  fs.existsSync(path.join(ROOT, "public/dolls/doll-female.glb")) &&
  fs.existsSync(path.join(ROOT, "public/dolls/doll-male.glb"));
const CLIPS = ["Idle_Loop", "Idle_Talking_Loop", "Walk_Loop", "Walk_Formal_Loop", "Sitting_Idle_Loop", "Dance_Loop", "Interact", "Sword_Idle"];

function readGlb(rel: string) {
  const buf = fs.readFileSync(path.join(ROOT, rel));
  expect(buf.toString("utf8", 0, 4)).toBe("glTF");
  const version = buf.readUInt32LE(4);
  const declared = buf.readUInt32LE(8);
  expect(version).toBe(2);
  expect(declared).toBe(buf.length);
  const jsonLen = buf.readUInt32LE(12);
  expect(buf.toString("utf8", 16, 20)).toBe("JSON");
  return { buf, json: JSON.parse(buf.toString("utf8", 20, 20 + jsonLen)) as {
    nodes: Array<{ name?: string; mesh?: number }>;
    animations: Array<{ name?: string; channels: unknown[] }>;
    images: Array<{ uri?: string; mimeType?: string }>;
    buffers: Array<{ uri?: string }>;
    skins: Array<{ joints: number[] }>;
    meshes: Array<{ name?: string }>;
  } };
}

describe("v3.72.0 / v3.79.0 · 布偶（CC0 3D 小人：动作可摆动 + 衣服可脱）", () => {
  it.skipIf(!hasDollAssets)("真资源：本地 GLB 全内嵌。女偶=CC0 pink_vtuber（VRoid 511 骨，无内置动作→程序化摆动，脱光换重绘素体贴图）；男偶=CC0 Quaternius（65 骨 + 8 段动作）", () => {
    const female = readGlb("public/dolls/doll-female.glb");
    expect(female.buf.length).toBeGreaterThan(8_000_000);
    expect(female.buf.length).toBeLessThan(20_000_000);
    expect(female.json.skins.length).toBe(1);
    expect(female.json.skins[0].joints.length).toBe(511);
    const fn = female.json.nodes.map((n) => (n.name || "").toLowerCase().replace(/[^a-z0-9]/g, ""));
    for (const need of ["body", "face", "hair", "cardigan", "puffer", "skirt", "choker", "clawclip"]) expect(fn).toContain(need);
    // 女偶 .blend 原工程只有 T-Pose，没有可播的动作片段；Doll3D 对它是程序化摆动（见下一用例）
    expect((female.json.animations || []).length).toBe(0);
    expect(female.json.buffers.every((b) => !b.uri)).toBe(true);
    expect(female.json.images.length).toBeGreaterThanOrEqual(20);
    expect(female.json.images.every((im) => !im.uri && !!im.mimeType)).toBe(true);

    const male = readGlb("public/dolls/doll-male.glb");
    expect(male.buf.length).toBeGreaterThan(8_000_000);
    expect(male.buf.length).toBeLessThan(20_000_000);
    expect(male.json.skins.length).toBe(1);
    expect(male.json.skins[0].joints.length).toBe(65);
    const names = male.json.nodes.map((n) => (n.name || "").toLowerCase().replace(/[^a-z0-9]/g, ""));
    for (const need of ["dollbody", "dollhead", "dollhair", "outfithood", "outfitpauldrons", "outfitbracers", "outfitbelt", "outfitkneepads", "outfitboots", "outfittorso", "outfitlegs", "outfitarms"]) {
      expect(names).toContain(need);
    }
    const anims = male.json.animations.map((a) => a.name);
    for (const clip of CLIPS) expect(anims).toContain(clip);
    expect(anims.length).toBe(8);
    for (const a of male.json.animations) expect(a.channels.length).toBe(195);
    expect(male.json.buffers.every((b) => !b.uri)).toBe(true);
    expect(male.json.images.length).toBeGreaterThanOrEqual(10);
    expect(male.json.images.every((im) => !im.uri && !!im.mimeType)).toBe(true);
  });

  it("布偶组件：本地 three 动态载入、GLB 按性别选、可切动作/穿脱/拖动转身、卸载会释放", () => {
    const src = read("src/components/game/saga/Doll3D.tsx");
    expect(src).toContain('import("three")');
    expect(src).toContain("await Promise.all([");
    expect(src).toContain('import("three/examples/jsm/loaders/GLTFLoader.js")');
    expect(src).toContain("loadRig(loader,textureLoader,gender)");
    expect(src).toContain("new THREE.AnimationMixer(root)");
    expect(src).toContain("new THREE.WebGLRenderer");
    expect(src).toContain('actions.set(clip.name, action)');
    for (const label of ["摆动", "说话", "走走", "起舞", "坐下"]) expect(src).toContain(label);
    for (const label of ["外披", "上衣", "下裳", "配饰", "鞋", "腿袜", "素体", "PINK CLAW"]) expect(src).toContain(label);
    for (const clip of ['"Idle_Loop"', '"Dance_Loop"', '"Walk_Loop"', '"Idle_Talking_Loop"', '"Sitting_Idle_Loop"']) expect(src).toContain(clip);
    // 节点名被 GLTFLoader sanitize（doll.body → dollbody），必须归一化后查找，否则脱衣/换装全失效
    expect(src).toContain("const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, \"\")");
    expect(src).toContain('findNode(root, "doll.body")');
    expect(src).toContain('const isPink = gender === "female"');
    expect(src).toContain('findNode(root, isPink ? "J_Bip_C_Hips" : "pelvis")');
    expect(src).toContain('setLayerTarget("Puffer", next.puffer)');
    expect(src).toContain('setLayerTarget("Cardigan", next.topOn)');
    expect(src).toContain('setLayerTarget("Skirt", next.bottomOn)');
    expect(src).toContain('setLayerTarget("Choker", next.choker)');
    expect(src).toContain('from "@/core/game/pink-layers"');
    expect(src).toContain("jewelry = new THREE.Group()");
    expect(src).toContain('booth.name = "pink.booth"');
    expect(src).toContain('data-pink-nude=');
    expect(src).toContain('nm.includes("Body_00_SKIN")');
    expect(read("src/components/game/saga/yunxi-rig.ts")).toContain("/dolls/doll-male-nude.png");
    expect(src).toContain('"outfit.torso"');
    expect(src).toContain("const node = findNode(root, n)");
    expect(src).toContain("const showBody = !upper || !lower || !clothes.shoes");
    expect(src).toContain("ACCESSORY.has(n)");
    const view = read("src/components/game/saga/doll-view.ts");
    expect(src).toContain("bindDollView(THREE,camera,dom,mount");
    expect(view).toContain('dom.addEventListener("pointerdown",down,opts)');
    expect(src).toContain("view.dispose()");
    expect(view).toContain("listeners.abort()");
    expect(src).toContain("new ResizeObserver(resize)");
    expect(src).toContain("new IntersectionObserver");
    expect(src).toContain("raf = requestAnimationFrame(tick)");
    expect(src).toContain("cancelAnimationFrame(raf)");
    expect(src).toContain("renderer.dispose()");
    expect(src).toContain("dom.remove()");
    // 无外链资源
    expect(src).not.toMatch(/https?:\/\//);
    // v3.96：眼罩/口球跟随头骨四元数且垂直分离不互遮，臀后肛塞/拉珠随 insertables 实时显隐
    expect(src).toContain('analPlug.name = "insertable.analPlug"');
    expect(src).toContain('analBeads.name = "insertable.analBeads"');
    expect(src).toContain('maleOrganGroup.name = "body.maleOrgan"');
    expect(src).toContain('fluidGroup.name = "fx.fluidBurst"');
    expect(src).toContain('gagGroup.name = "restraint.gag"');
    expect(src).toContain("boneHead.getWorldQuaternion(qHead)");
    expect(src).toContain("data-insertables=");
    const bfY = Number(src.match(/const bfY = isPink \? ([\d.]+)/)?.[1]);
    const gagY = Number(src.match(/const gagY = isPink \? ([\d.]+)/)?.[1]);
    expect(bfY - 0.026).toBeGreaterThan(gagY + 0.023);
  });

  it("妆阁接线：默认无衣肢体图，顶部可切「布偶」并记住；旧穿衣平面图已撤下；不碰衣装接口/存档", () => {
    const ui = read("src/components/game/saga/AttirePanel.tsx");
    expect(ui).toContain('import { Doll3D } from "./Doll3D"');
    expect(ui).toContain("const [dollMode, setDollMode] = useState(false)");
    expect(ui).toContain('localStorage.getItem("storyloom_attire_doll3d") === "1"');
    expect(ui).toContain("const toggleDollMode = useCallback((on: boolean) => {");
    expect(ui).toContain('aria-label="衣装视图"');
    expect(ui).not.toContain(">平面</button>");
    expect(ui).toContain(">肢体</button>");
    expect(ui).toContain(">布偶</button>");
    const models=ui.match(/<Doll3D\b[\s\S]*?\/>/g)??[];
    const binding=models.find(node=>node.includes("onImpact="))??"";
    const wardrobe=models.find(node=>node.includes("allowTouch={false}"))??"";
    for(const prop of ["actorName={targetName}","attire={attire}","gender={gender}","wardrobeBody="]){
      expect(wardrobe).toContain(prop);
      expect(binding).toContain(prop);
    }
    for(const prop of ["gender={gender}","pose={attire.pose}","side={side}","attire={attire}","viewKey={viewKey}","key={targetName}","restraints={attire.restraints || []}","insertables={attire.insertables || []}","arousal={targetArousal}","onImpact={handleDollImpact}","onWet="])expect(binding).toContain(prop);
    expect(ui).toContain('{dollMode ? "拖动转身" : "衣装示意"}');
    // 旧穿衣平面 SVG 不再出现（v3.76 斯瑞确认：要的就是那张旧图不穿衣服；改由无衣素体呈现）
    expect(ui).not.toContain('<svg className="at-doll" viewBox={model.viewBox}');
    expect(ui).not.toContain("garmentPaths(attire, model.viewBox)");
    expect(ui).toContain("<LimbFigure");
    expect(ui).toContain("wounds={attire.wounds || []}");
    // 3D 只读展示态，不新增存档字段、不改衣装 API 调用
    expect(ui).not.toMatch(/attireDoll|dollState/i);
    expect(read("src/components/game/saga/Doll3D.tsx")).not.toContain("/api/");
  });

  it("样式：与暖纸妆阁同一套色，极简两行小按钮；画布不撑破妆阁", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain("v3.72.0 · 布偶");
    expect(css).toContain(".at-panel.at-wide .at-d3{width:100%;height:100%;min-height:0");
    // 展位改版后舞台透明、沿用妆阁暖纸底；只保留独立的舞台容器
    expect(css).toContain(".at-panel.at-wide .at-d3-stage{position:relative;flex:1 1 auto;min-height:0;width:100%;overflow:hidden;border-radius:0;background:transparent}");
    expect(css).toContain(".at-panel.at-wide .at-d3-bar{width:100%;flex:none;display:flex;flex-wrap:wrap");
    expect(css).toContain(".at-panel.at-wide .at-d3-canvas{width:100%!important;height:100%!important;display:block");
    // 减少动效偏好下不播 shimmer
    expect(css).toContain(".at-panel.at-wide .at-d3-hint{animation:none}");
  });

  it("依赖与素材来源：three 已安装；管线与许可文件可追溯", () => {
    const pkg = JSON.parse(read("package.json")) as { dependencies: Record<string, string> };
    expect(pkg.dependencies.three).toBeTruthy();
    expect(pkg.dependencies["@types/three"]).toBeTruthy();
    const pipeline = path.resolve(ROOT, "../storyloom-upgrade/asset-pipeline/build_dolls.py");
    // 资产管线是仓库外的本地工具目录（storyloom-upgrade 不入公开仓库），存在时才校验
    if (fs.existsSync(pipeline)) {
      const py = fs.readFileSync(pipeline, "utf8");
      expect(py).toContain("Universal Base Characters");
      expect(py).toContain("Modular Character Outfits - Fantasy");
      expect(py).toContain("Universal Animation Library");
      expect(py).toContain("export_animation_mode=\"NLA_TRACKS\"");
      expect(py).toContain("CLIPS = [\"Idle_Loop\"");
      expect(py).toContain("doll.head");
      expect(py).toContain("doll.hair");
    }
  });
});
