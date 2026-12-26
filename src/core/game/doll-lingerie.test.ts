import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  braKindFromName,
  lingeriePlanFromAttire,
  lingeriePlanKey,
  lingerieTintFor,
  pantyKindFromName,
} from "./doll-lingerie";
import { pinkLayersFromAttire } from "./pink-layers";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("v3.106.0 · 情趣内衣 3D（钓网连体 / 蕾丝胸罩 / 丁字裤）与色气半脱 + 头部染发", () => {
  it("款式解析：渔网连体 / 蕾丝胸罩 / 肚兜 / 束胸 / 抹胸；丁字裤 / 蕾丝丁字裤 / 系带 / 薄纱 / 三角亵裤", () => {
    expect(braKindFromName("墨黑渔网连体衣")).toBe("net");
    expect(braKindFromName("玄青蕾丝胸罩")).toBe("lace");
    expect(braKindFromName("绯红蕾丝胸罩")).toBe("lace");
    expect(braKindFromName("红绫肚兜")).toBe("dudou");
    expect(braKindFromName("束胸绷带")).toBe("wrap");
    expect(braKindFromName("素绢抹胸")).toBe("band");
    expect(braKindFromName("薄纱里衣")).toBe("lace");

    expect(pantyKindFromName("墨黑蕾丝丁字裤")).toBe("lace");
    expect(pantyKindFromName("绯红丁字裤")).toBe("thong");
    expect(pantyKindFromName("玄青丁字裤")).toBe("thong");
    expect(pantyKindFromName("系带亵衣")).toBe("string");
    expect(pantyKindFromName("薄纱三角裤")).toBe("gauze");
    expect(pantyKindFromName("素白亵裤")).toBe("brief");
  });

  it("配色：蕾丝/渔网没写色默认墨黑；红/白/粉等按名字色词", () => {
    expect(lingerieTintFor("墨黑渔网连体衣", "net")).toBe("#1f1e24");
    expect(lingerieTintFor("玄青蕾丝胸罩", "lace")).toBe("#1f1e24");
    expect(lingerieTintFor("绯红蕾丝胸罩", "lace")).toBe("#b93a4a");
    expect(lingerieTintFor("绯红丁字裤", "thong")).toBe("#b93a4a");
    expect(lingerieTintFor("素白亵裤", "brief")).toBe("#f3ece2");
    expect(lingerieTintFor("蕾丝胸衣", "lace")).toBe("#1f1e24");
  });

  it("外层遮住时不画：上衫/下裳穿好或只松了松 → visible=false；上衫/下裳半褪或没穿 → 露出", () => {
    const covered = lingeriePlanFromAttire({
      worn: {
        top: { name: "月白束袖上衣", state: "worn" },
        intimate: { name: "玄青蕾丝胸罩", state: "worn" },
        bottom: { name: "同色下裙", state: "loose" },
        underwear: { name: "墨黑蕾丝丁字裤", state: "worn" },
      },
    });
    expect(covered.bra).toMatchObject({ kind: "lace", tint: "#1f1e24", visible: false, slip: false });
    expect(covered.panty).toMatchObject({ kind: "lace", visible: false, slip: false });

    const revealed = lingeriePlanFromAttire({
      worn: {
        top: { name: "月白束袖上衣", state: "half" },
        intimate: { name: "墨黑渔网连体衣", state: "worn" },
        bottom: { name: "同色下裙", state: "half" },
        underwear: { name: "绯红丁字裤", state: "worn" },
      },
    });
    expect(revealed.bra).toMatchObject({ kind: "net", visible: true, slip: false });
    expect(revealed.panty).toMatchObject({ kind: "thong", tint: "#b93a4a", visible: true, slip: false });

    const noOuter = lingeriePlanFromAttire({
      worn: { intimate: { name: "红绫肚兜", state: "half" }, underwear: { name: "系带亵衣", state: "half" } },
    });
    expect(noOuter.bra).toMatchObject({ kind: "dudou", visible: true, slip: true });
    expect(noOuter.panty).toMatchObject({ kind: "string", visible: true, slip: true });
  });

  it("自身半脱：罩杯/前片滑落只留细带；只松了松则露一边", () => {
    const slip = lingeriePlanFromAttire({ worn: { intimate: { name: "玄青蕾丝胸罩", state: "half" }, underwear: { name: "墨黑蕾丝丁字裤", state: "half" } } });
    expect(slip.bra).toMatchObject({ slip: true, loose: false });
    expect(slip.panty).toMatchObject({ slip: true, loose: false });
    const loose = lingeriePlanFromAttire({ worn: { intimate: { name: "素绢抹胸", state: "loose" } } });
    expect(loose.bra).toMatchObject({ slip: false, loose: true });
    // 半脱/脱掉(off) → 无内衣（直接露）
    expect(lingeriePlanFromAttire({ worn: { intimate: { name: "素绢抹胸", state: "off" } } }).bra).toBeNull();
    expect(lingeriePlanFromAttire({ worn: {} }).bra).toBeNull();
  });

  it("pinkLayersFromAttire 接入内衣计划与上衫/下裳独立状态（只穿内衣不再套毛衣）", () => {
    const onlyBra = pinkLayersFromAttire({ worn: { intimate: { name: "玄青蕾丝胸罩", state: "worn" }, underwear: { name: "墨黑蕾丝丁字裤", state: "worn" } } });
    expect(onlyBra.topOn).toBe(false);
    expect(onlyBra.bottomOn).toBe(false);
    expect(onlyBra.cardigan).toBe(true); // 旧覆盖布尔契约保持
    expect(onlyBra.lingerie.bra).toMatchObject({ kind: "lace", visible: true });
    expect(onlyBra.lingerie.panty).toMatchObject({ kind: "lace", visible: true });

    const withTopHalf = pinkLayersFromAttire({ worn: { top: { name: "水色小袄", state: "half" }, intimate: { name: "红绫肚兜", state: "worn" } } });
    expect(withTopHalf.topOn).toBe(true);
    expect(withTopHalf.topState).toBe("half");
    expect(withTopHalf.lingerie.bra).toMatchObject({ kind: "dudou", visible: true });
    // 旧 layerStates.cardigan 合并语义保持不动（3D 改为用 topState 独立驱动，不受内衣状态污染）
    expect(withTopHalf.layerStates.cardigan).toBe("half");
    expect(withTopHalf.topState).toBe("half");
    expect(lingeriePlanKey(onlyBra.lingerie)).toContain("lace:#1f1e24:1");
  });

  it("衣柜已上架情趣款：渔网连体 / 蕾丝胸罩 / 丁字裤 / 系带 / 薄纱", () => {
    const src = read("src/core/game/attire.ts");
    for (const name of ["墨黑渔网连体衣", "玄青蕾丝胸罩", "绯红蕾丝胸罩", "墨黑蕾丝丁字裤", "绯红丁字裤", "玄青丁字裤", "薄纱三角裤"]) {
      expect(src).toContain(name);
    }
  });

  it("Doll3D：色气半脱裁剪面 + 内衣 3D 建模挂骨 + 半脱露点/拨开 + 头发染发", () => {
    const src = read("src/components/game/saga/Doll3D.tsx");
    // 半脱 = 不透明衣料挂着没穿好：上衣滑到胸下（单侧更低露乳尖）、外披褪到腰际、下裳撩到髋上
    expect(src).toContain("Puffer: { loose: [0, 1, -1.34], half: [-0.18, 1, -1.09] }");
    expect(src).toContain("Cardigan: { loose: [0, 1, -1.312], half: [0.62, 1, -1.155] }");
    expect(src).toContain("Skirt: { half: [0.62, -1, 0.925] }");
    // 内衣 3D：网袜/蕾丝/肚兜/束胸/抹胸 + 丁字裤/系带/薄纱/三角裤，挂 UpperChest / Hips
    expect(src).toContain("pink.lingerie");
    expect(src).toContain("const applyLingerie");
    expect(src).toContain("applyLingerie(next.lingerie)");
    expect(src).toContain("buildThong(\"thong\")");
    expect(src).toContain("buildThong(\"string\")");
    expect(src).toContain("buildThong(\"lace\")");
    expect(src).toContain("lingerieBraSets.net");
    expect(src).toContain("lingerieBraSets.lace");
    expect(src).toContain("lingerieBraSets.dudou");
    expect(src).toContain("lingerieBraSets.wrap");
    expect(src).toContain("lingeriePantySets.gauze");
    expect(src).toContain("new THREE.CanvasTexture(c)");
    expect(src).toContain("anchorLingerie(g, \"J_Bip_C_UpperChest\")");
    expect(src).toContain("anchorLingerie(g, \"J_Bip_C_Hips\")");
    expect(src).toContain("if (p.slip && (part === \"cup\" || part === \"band\" || part === \"front\")) vis = false;");
    expect(src).toContain("const lingerieSig = lingeriePlanKey(layers.lingerie)");
    expect(src).toContain("data-lingerie-bra={isFemale");
    expect(src).toContain("data-lingerie-panty={isFemale");
    // 头发染发：色板 + 灰度重染 + 持久化
    expect(src).toContain("export const HAIR_TINT_OPTIONS");
    expect(src).toContain("const paintHairTint");
    expect(src).toContain("const recolorHairTex");
    expect(src).toContain("doll.hairTint");
    expect(src).toContain("data-hair-tint={isFemale");
    expect(src).toContain('aria-label="头发染色"');
    for (const hex of ["#26242b", "#7b4a33", "#b23a48", "#e8a0b4", "#d9dde3", "#d9b56b", "#8a6cc0", "#5f7fa8"]) {
      expect(src).toContain(hex);
    }
  });
});
