import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { PINK_LAYER_OPTIONS, pinkLayersFromAttire } from "@/core/game/pink-layers";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const worn = (name: string, state = "worn") => ({ name, state });

describe("v3.79.1 · 粉偶分层脱衣与妆阁衣装系统联动", () => {
  it("没有衣装数据时默认穿好（不是一打开就裸体）；展位配饰默认在", () => {
    const l = pinkLayersFromAttire(undefined);
    expect(l).toMatchObject({ puffer: true, cardigan: true, skirt: true, shoes: true, hosiery: false, accessory: true, nude: false, onCount: 4, total: 5 });
  });

  it("试玩本苏娘子当前这身：外袍→外披、上衣+里衣→上衣、下裳+亵裤→下裳、鞋→鞋；无腿袜", () => {
    const l = pinkLayersFromAttire({
      worn: { outer: worn("月白罗衫"), top: worn("水色小衫"), bottom: worn("同色下裙"), intimate: worn("素纱抹胸"), underwear: worn("素白亵裤"), shoes: worn("绣鞋") },
    });
    expect(l).toMatchObject({ puffer: true, cardigan: true, skirt: true, shoes: true, hosiery: false, accessory: true, nude: false, onCount: 4 });
  });

  it("穿着 / 松了松 / 半褪都还挂在身上；脱掉（槽位消失）或 off 才藏对应层", () => {
    for (const state of ["worn", "loose", "half"]) {
      expect(pinkLayersFromAttire({ worn: { outer: worn("外氅", state) } }).puffer).toBe(true);
    }
    expect(pinkLayersFromAttire({ worn: { outer: worn("外氅", "off"), top: worn("衫") } }).puffer).toBe(false);
    expect(pinkLayersFromAttire({ worn: { top: worn("衫") } }).puffer).toBe(false);
    // 里衣还在，上衣层就还穿着；上衣与里衣都脱了才消失
    expect(pinkLayersFromAttire({ worn: { top: worn("衫"), intimate: worn("抹胸") } }).cardigan).toBe(true);
    expect(pinkLayersFromAttire({ worn: { intimate: worn("抹胸") } }).cardigan).toBe(true);
    expect(pinkLayersFromAttire({ worn: {}, off: { top: "衫", bottom: "裙" } }).cardigan).toBe(false);
    // 下裳层：下装或内裤任一件还在就遮着
    expect(pinkLayersFromAttire({ worn: { bottom: worn("裙"), underwear: worn("亵裤") } }).skirt).toBe(true);
    expect(pinkLayersFromAttire({ worn: { underwear: worn("亵裤") } }).skirt).toBe(true);
    expect(pinkLayersFromAttire({ worn: {}, off: { top: "衫", bottom: "裙" } }).skirt).toBe(false);
  });

  it("一层层脱光才裸：差一层就不算；腿袜/鞋也算衣服；全脱才 nude=true", () => {
    const almost = pinkLayersFromAttire({ worn: { hosiery: worn("白丝") } });
    expect(almost).toMatchObject({ puffer: false, cardigan: false, skirt: false, shoes: false, hosiery: true, nude: false, onCount: 1 });
    const lastShoe = pinkLayersFromAttire({ worn: { shoes: worn("绣鞋") } });
    expect(lastShoe).toMatchObject({ nude: false, onCount: 1 });
    const bare = pinkLayersFromAttire({ worn: {}, off: { top: "衫", bottom: "裙" } });
    expect(bare).toMatchObject({ puffer: false, cardigan: false, skirt: false, shoes: false, hosiery: false, nude: true, onCount: 0 });
    // 裸体时展位配饰仍可当头饰/首饰（配饰不算遮体衣层）
    expect(bare.accessory).toBe(true);
  });

  it("配饰槽：挂着→显示；脱掉→颈饰与展位饰套一起收走；再穿回→恢复", () => {
    expect(pinkLayersFromAttire({ worn: { accessory: worn("珍珠坠", "loose") } }).accessory).toBe(true);
    const removed = pinkLayersFromAttire({ worn: { top: worn("衫") }, off: { accessory: "珍珠坠" } });
    expect(removed).toMatchObject({ accessory: false, choker: false });
    expect(pinkLayersFromAttire({ worn: { accessory: worn("珍珠坠") }, off: { accessory: "珍珠坠" } }).accessory).toBe(true);
  });

  it("接线：AttirePanel 把真实 attire 传给 Doll3D；组件订阅 layersKey 更新并绘制展位/配饰", () => {
    const ui = read("src/components/game/saga/AttirePanel.tsx");
    expect(ui).toContain("<Doll3D gender={gender} pose={attire.pose} side={side} attire={attire}");
    const src = read("src/components/game/saga/Doll3D.tsx");
    const core = read("src/core/game/pink-layers.ts");
    expect(src).toContain('from "@/core/game/pink-layers"');
    expect(core).toContain("export function pinkLayersFromAttire");
    expect(src).toContain("const layers = pinkLayersFromAttire(attire,!fitting)");
    expect(src).toContain("apiRef.current?.applyPinkLayers(layersRef.current)");
    expect(src).toContain("applyNudeSkin(!next.hosiery)");
    expect(src).toContain("if (jewelry) jewelry.visible = next.accessory");
    expect(src).toContain('jewelry.name = "pink.jewelry"');
    expect(src).toContain("const applyPinkLayers = (next: PinkShowcaseLayers)");
    expect(src).toContain("const isPink = gender === \"female\"");
    expect(PINK_LAYER_OPTIONS.map((l) => l.label)).toEqual(["外披", "上衣", "下裳", "配饰", "鞋", "腿袜"]);
    expect(PINK_LAYER_OPTIONS.filter((l) => l.cover).length).toBe(5);
    expect(src).not.toMatch(/https?:\/\//);
  });

  it("样式：展位牌、衣层胶囊与联动说明都在暖纸妆阁体系内", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain("v3.79 · 粉偶展位");
    expect(css).toContain(".at-panel.at-wide .at-d3-badge{position:absolute;left:10px;top:10px");
    expect(css).toContain(".at-panel.at-wide .at-d3-layers{position:absolute;left:8px;right:8px;bottom:8px");
    expect(css).toContain(".at-panel.at-wide .at-d3-layer.is-on{");
    expect(css).toContain(".at-panel.at-wide .at-d3-linked-note{");
  });
});
