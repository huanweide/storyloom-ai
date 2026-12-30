import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { pinkLayersFromAttire } from "./pink-layers";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const worn = (name: string, state = "worn") => ({ name, state });

describe("v3.104.0 · 半脱效果（松/半褪入 3D）+ 全脱全穿分组", () => {
  it("逐层状态推导：默认全穿好；松/半褪/脱都能单独读出", () => {
    const base = pinkLayersFromAttire(undefined);
    expect(base.layerStates).toEqual({ puffer: "worn", cardigan: "worn", skirt: "worn", shoes: "worn", hosiery: "off", accessory: "worn" });

    const l = pinkLayersFromAttire({
      worn: {
        outer: worn("月白外氅", "loose"),
        top: worn("水色小衫", "half"),
        bottom: worn("同色下裙", "worn"),
        shoes: worn("绣鞋", "worn"),
        accessory: worn("珍珠坠", "loose"),
      },
    });
    expect(l.layerStates).toEqual({ puffer: "loose", cardigan: "half", skirt: "worn", shoes: "worn", hosiery: "off", accessory: "loose" });
    // 状态只改视觉，不改变「还在身上」的布尔层（既有契约保持）
    expect(l).toMatchObject({ puffer: true, cardigan: true, skirt: true, shoes: true, nude: false });
  });

  it("同层两件合并取最「褪」的那件；全脱后状态归 off", () => {
    const both = pinkLayersFromAttire({ worn: { armor: worn("护甲", "worn"), outer: worn("外氅", "half") } });
    expect(both.layerStates.puffer).toBe("half");
    const inner = pinkLayersFromAttire({ worn: { top: worn("上衫", "loose"), intimate: worn("抹胸", "half") } });
    expect(inner.layerStates.cardigan).toBe("half");
    const off = pinkLayersFromAttire({ worn: { outer: worn("外氅", "off") } });
    expect(off.layerStates.puffer).toBe("off");
    const removedAcc = pinkLayersFromAttire({ worn: { top: worn("衫") }, off: { accessory: "珍珠坠" } });
    expect(removedAcc.layerStates.accessory).toBe("off");
  });

  it("Doll3D：worn/loose/half 三档衣层视觉（不透明裁剪 + 轻滑，不再整层半透）与层标签状态", () => {
    const src = read("src/components/game/saga/Doll3D.tsx");
    expect(src).toContain("const LAYER_OPACITY");
    expect(src).toContain("const LAYER_SLIDE");
    expect(src).toContain("const LAYER_CUT");
    expect(src).toContain("const LAYER_NO_CUT");
    // 半褪不再整层变透：透明度保持 1，改为裁掉褪下去的一截（其余不透明）
    expect(src).toContain("{ worn: 1, loose: 1, half: 1, off: 0 }");
    expect(src).not.toContain("half: 0.42");
    expect(src).toContain("Puffer: { loose: [0, 1, -1.34], half: [-0.18, 1, -1.09] }");
    expect(src).toContain("Cardigan: { loose: [0, 1, -1.312], half: [0.62, 1, -1.155] }");
    expect(src).toContain("Skirt: { half: [0.62, -1, 0.925] }");
    expect(src).toContain("uDollCut");
    expect(src).toContain("vDollRest");
    expect(src).toContain("vDollRest = position");
    expect(src).toContain("discard");
    expect(src).toContain("st.cutCur.lerpVectors(st.cutFrom, st.cutTarget, e)");
    expect(src).toContain("uDollSlide");
    expect(src).toContain("project_vertex");
    expect(src).toContain("const setLayerVisual");
    expect(src).toContain("setLayerVisual(\"Puffer\", next.layerStates?.puffer");
    expect(src).toContain("setLayerVisual(\"Cardigan\", next.topState");
    expect(src).toContain("setLayerVisual(\"Skirt\", next.bottomState");
    expect(src).toContain("data-pink-layer-states");
    expect(src).toContain("data-layer-state={lstate}");
    expect(src).toContain("is-half");
    expect(src).toContain("is-loose");
    expect(src).toContain("${halfCount} 层松褪");
  });

  it("AttirePanel：全脱 / 重穿按组执行（全身 / 外披 / 上装 / 下装 / 袜鞋 / 配饰）", () => {
    const panel = read("src/components/game/saga/AttirePanel.tsx");
    expect(panel).toContain("type QuickGroup");
    expect(panel).toContain("const QUICK_GROUPS");
    expect(panel).toContain("const QUICK_GROUP_SLOTS");
    expect(panel).toContain("data-quick-group={g.id}");
    expect(panel).toContain("quickGroupRef.current = quickGroup");
    expect(panel).toContain("已逐件褪去 ${done} 处衣装（${gLabel}）");
    expect(panel).toContain("已逐件穿回 ${done} 处衣装（${gLabel}）");
    // 仍保留原有守卫契约
    expect(panel).toContain("async function quickStrip(all: boolean)");
    expect(panel).toContain('data-quick-strip="1"');
    expect(panel).toContain('data-quick-dress="1"');
  });

  it("CSS：松 / 半褪的层标签有区分色", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain(".at-panel.at-wide .at-d3-layer.is-half{");
    expect(css).toContain(".at-panel.at-wide .at-d3-layer.is-loose{");
  });
});
