import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * 互动抽屉（操作假人的地方）的 3D 裸体假人：
 * 女保持粉发 3D 粉偶（优化版：丰胸/柔嫩外阴/玉足 v2，原版保留并可自动兜底），男保持旧写实男偶但换成裸体贴（去掉贴在贴图上的黑内裤）；
 * 纯裸体不能有覆盖，去掉红点/圆点标识，只用纯悬浮（指针变手型）与直接点身体就近选部位。
 */
const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

describe("互动抽屉 3D 假人（无红点 · 纯悬浮 · 纯裸体）", () => {
  const src = read("src/components/game/saga/BodyMannequin3D.tsx");

  it("男女贴图：女方重绘裸体贴；男方换掉 Superhero 贴图上的黑内裤，身体无任何衣物覆盖", () => {
    expect(src).toContain('gender === "female" ? "/dolls/doll-female-nude-v2.png" : "/dolls/doll-male-nude.png"');
    expect(src).toContain('loader.loadAsync("/dolls/doll-female-opt.glb").catch(() => loader.loadAsync("/dolls/doll-female.glb"))');
    expect(src).toContain('new THREE.TextureLoader().loadAsync("/dolls/doll-female-nude.png").catch(() => null)');
    expect(src).toContain('if (nm.includes("Body_00_SKIN") && nudeTex)');
    expect(src).toContain('String(mat.name || "").includes("Superhero_Male")');
    expect(src).toContain('["Puffer", "Cardigan", "Skirt", "Choker"]');
    expect(src).toContain('["doll.body", true], ["doll.head", false], ["doll.hair", true], ["doll.vulva", true]');
    expect(src).toContain("ALL_OUTFIT");
    expect(src).toContain("Shoes_01_CLOTH");
    for (const g of ["doll-female.glb", "doll-female-opt.glb", "doll-female-nude.png", "doll-female-nude-v2.png", "doll-male-nude.png"]) {
      const p = path.join(ROOT, "public/dolls", g);
      expect(fs.existsSync(p), p).toBe(true);
    }
  });

  it("去掉红点标识：不渲染任何 bm3-pin / bm3-markers / 圆点；正常裸体上 0 个覆盖元素", () => {
    expect(src).not.toContain('className="bm3-markers"');
    expect(src).not.toContain('className={`bm3-pin');
    expect(src).not.toContain("bm3-draft-pin");
    expect(src).not.toContain('<button\n                key={pin.key}');
  });

  it("纯悬浮 + 直接点那里：hover 只改手型与内部标记，指针抬起/轻点调最近部位", () => {
    expect(src).toContain("const zoneAt = (clientX: number, clientY: number): string | null");
    expect(src).toContain("const allowed = sideRef.current === \"back\" ? BACK_KEYS : FRONT_KEYS");
    expect(src).toContain('dom.style.cursor = hoverHit ? "pointer" : "grab"');
    expect(src).toContain("if (moved < 6) pickAt(e.clientX, e.clientY);");
    expect(src).toContain("if (hit) pickRef.current(hit);");
    expect(src).toContain("dom.addEventListener(\"pointerleave\", onLeave)");
  });

  it("页面接线：女性/男性都走 3D 假人，另有平面兜底；不再依赖 pin 点击", () => {
    const ui = read("src/components/game/saga/InteractionHub.tsx");
    expect(ui).toContain("<BodyMannequin3D");
    expect(ui).toContain("gender={gender}");
    expect(ui).toContain("onPickKey={pickZone}");
    expect(ui).toContain("setBody3dFailed");
    expect(ui).toContain("body3d");
  });
});
