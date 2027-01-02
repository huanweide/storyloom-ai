import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * v3.98.0 · 互动抽屉（操作假人的地方）的 3D 裸体假人：
 * 不再维护第二套 Three.js 场景 —— 直接挂载妆阁 / 暗牢同一尊 <Doll3D>。
 * 女偶 = pink-vtuber + 裸体贴图（外披/上衣/下裳/鞋袜/配饰全空 → nude），
 * 男偶 = 带 maleOrganGroup 与暗棕肤色的男偶；无红点、无覆盖元素，点身体就近选部位。
 */
const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

describe("互动抽屉 3D 假人（挂载 Doll3D · 无红点 · 纯悬浮 · 与衣柜同步）", () => {
  const src = read("src/components/game/saga/BodyMannequin3D.tsx");

  it("直接挂载妆阁 / 暗牢同一尊 Doll3D，不再自建 Three.js 或加载旧女偶 v3/v2 资源", () => {
    expect(src).toContain('import { Doll3D } from "./Doll3D";');
    expect(src).toContain("<Doll3D actorName={props.actorName} wardrobeBody={props.wardrobeBody} gender={gender} pose=\"stand\" side={side} attire={props.attire} showcase={false} hideControls />");
    expect(src).not.toContain("new THREE.WebGLRenderer");
    expect(src).not.toContain("loadFemaleDoll(");
    expect(src).not.toContain("doll-assets");
    expect(src).not.toContain("ALL_OUTFIT");
    expect(src).not.toContain("Superhero_Male");
  });

  it("互动跟随当前角色的衣装和已脱记录", () => {
    expect(src).not.toContain("NUDE_ATTIRE");
    expect(read("src/components/game/saga/InteractionHub.tsx")).toContain("attire={sheets[activeName]?.attire}");
    const pink = read("src/core/game/pink-layers.ts");
    expect(pink).toContain('const accessory = attire.worn?.accessory ? active("accessory") : defaultAccessory && !attire.off?.accessory;');
    expect(pink).toContain("nude: onCount === 0");
  });

  it("去掉红点标识：不渲染任何 bm3-pin / bm3-markers / 圆点；模型上 0 个覆盖元素", () => {
    expect(src).not.toContain('className="bm3-markers"');
    expect(src).not.toContain('className={`bm3-pin');
    expect(src).not.toContain("bm3-draft-pin");
    expect(src).not.toContain("customMarkers.map(");
  });

  it("纯悬浮 + 直接点那里：点模特就近取部位；WebGL / Doll3D 载入失败回调兜底", () => {
    expect(src).toContain("const handleClick = (e: ReactMouseEvent<HTMLDivElement>) =>");
    expect(src).toContain("if (best && bestD <= 26) onPickKey(best.key);");
    expect(src).toContain("const spots = useMemo<Spot[]>(() =>");
    expect(src).toContain('if (el.querySelector(".at-d3-retry")) { fired = true; failRef.current?.(); }');
    expect(src).toContain("data-bm3-engine=\"doll3d\"");
  });

  it("页面接线：女性 / 男性都走 3D 假人，另有平面兜底；舞台容器给 Doll3D 铺满", () => {
    const ui = read("src/components/game/saga/InteractionHub.tsx");
    expect(ui).toContain("<BodyMannequin3D");
    expect(ui).toContain("gender={gender}");
    expect(ui).toContain("onPickKey={pickZone}");
    expect(ui).toContain("setBody3dFailed");
    expect(ui).toContain("body3d");
    const css = read("src/app/globals.css");
    expect(css).toContain(".bm3-doll > .at-d3 {");
    expect(css).toContain(".bm3-doll .at-d3-canvas {");
    expect(css).toContain(".bm3-doll .at-d3-badge");
  });
});
