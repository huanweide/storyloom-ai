import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { OUTFIT_STYLES, OUTFIT_STYLE_LABEL, OUTFIT_REAL_STYLE_HINT, normalizeOutfitStyle } from "./outfit-shot";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("v3.55.0 · 画像画风（古风立绘 / 写实真人）", () => {
  it("normalizeOutfitStyle：缺省与未知回 art；real/写实/真人/photo/realistic → real；大小写与空白容错", () => {
    expect(normalizeOutfitStyle(undefined)).toBe("art");
    expect(normalizeOutfitStyle("")).toBe("art");
    expect(normalizeOutfitStyle("古风立绘")).toBe("art");
    expect(normalizeOutfitStyle("whatever")).toBe("art");
    expect(normalizeOutfitStyle("real")).toBe("real");
    expect(normalizeOutfitStyle(" REAL ")).toBe("real");
    expect(normalizeOutfitStyle("写实")).toBe("real");
    expect(normalizeOutfitStyle("真人")).toBe("real");
    expect(normalizeOutfitStyle("写实真人")).toBe("real");
    expect(normalizeOutfitStyle("photo")).toBe("real");
    expect(normalizeOutfitStyle("realistic")).toBe("real");
    expect(OUTFIT_STYLES).toEqual(["art", "real"]);
    expect(OUTFIT_STYLE_LABEL.art).toBe("古风立绘");
    expect(OUTFIT_STYLE_LABEL.real).toBe("写实真人");
  });

  it("写实画风提示词：要求真实摄影质感、真实皮肤纹理、自然光影、镜头景深，并禁止插画/二次元", () => {
    for (const k of ["写实真人", "摄影", "真实皮肤纹理", "自然光影", "镜头景深", "不要插画", "二次元"]) expect(OUTFIT_REAL_STYLE_HINT).toContain(k);
    expect(OUTFIT_REAL_STYLE_HINT.length).toBeLessThan(140);
  });

  it("路由：读 body.style / 状态查询 style、进缓存盐与 key、写实档在两条通路前都拼上画风提示词", () => {
    const route = read("src/app/api/game/world/attire/shot/route.ts") + read("src/core/game/current-outfit.ts");
    for (const k of ["normalizeOutfitStyle", "OUTFIT_REAL_STYLE_HINT", "type OutfitStyle", "const style = normalizeOutfitStyle(body?.style);", "normalizeOutfitStyle(url.searchParams.get(\"style\"))", "|style:${style}", "shotSalt(sheet, promptOverrideHash(ovs, \"outfit_edit\"), style)", "async function currentShotState(sessionId: string, name: string, level: ExplicitLevel = \"soft\", style: OutfitStyle = \"art\")", "style, key, url", "(style === \"real\" ? OUTFIT_REAL_STYLE_HINT + \"\\n\" : \"\") + composeOutfitEditPrompt", "(style === \"real\" ? OUTFIT_REAL_STYLE_HINT + \"\\n\" : \"\") + composeOutfitPoseEditPrompt"]) expect(route).toContain(k);
    expect(route).toContain('const SHOT_PROMPT_REV = "v6"');
  });

  it("AttirePanel：画风两钮（art/real）高亮可切换、存本地、状态查询与生图请求都带 style；写实默认不选", () => {
    const src = read("src/components/game/saga/AttirePanel.tsx");
    for (const k of ["OUTFIT_STYLES", "OUTFIT_STYLE_LABEL", "type OutfitStyle", 'const [shotStyle, setShotStyle] = useState<OutfitStyle>("art")', "shotStyleRef", 'localStorage.getItem("storyloom_shot_style")', 'localStorage.setItem("storyloom_shot_style", sv)', "data-style={sv}", "画像风格", "&style=${shotStyleRef.current}", "level: levelRef.current, style: shotStyleRef.current", "&style=${sv}"]) expect(src).toContain(k);
    // 露骨度三档仍在
    expect(src).toContain("EXPLICIT_LEVELS.map");
  });

  it("样式：写实档深蓝高亮，立绘档沿用纸红；开关/参考图样式在 globals.css", () => {
    const css = read("src/app/globals.css");
    for (const k of ["v3.55.0", ".at-style-btn.is-on", '.at-style-btn[data-style="real"].is-on', ".at-poseref-toggle.is-on", ".at-doll-cap"]) expect(css).toContain(k);
  });

  it("v3.56.0 · 互动「快捷部位」下面附带她的头像（自己与他人面板都显示，用自己的头像接口），大头像有样式", () => {
    const hub = read("src/components/game/saga/InteractionHub.tsx");
    expect(hub).toContain("ih-quick-ava");
    expect(hub).toContain('data-quick-avatar={activeName}');
    expect(hub).toContain("<HubAvatar name={activeName} sagaId={sagaId} size={112} />");
    expect(hub).toContain("{activeName && (");
    expect(hub).toContain("此刻的模样");
    const css = read("src/app/globals.css");
    for (const k of [".ih-quick-ava{", ".ih-quick-ava .ih-ava{width:96px!important;height:96px!important", ".ih-quick-ava .ih-ava img", ".ih-quick-ava-cap"]) expect(css).toContain(k);
  });
});
