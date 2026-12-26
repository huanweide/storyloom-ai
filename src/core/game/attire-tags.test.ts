import { describe, it, expect } from "vitest";
import { attireAdjustments, attireCheckModifier, attireTagsOf, classifyAttireVisibility, tagsOfGarment } from "./attire-tags";

describe("attire-tags · 外显与贴身可见性判定（v3.94）", () => {
  it("认得的名字读得出标签；空名不乱贴", () => {
    expect(tagsOfGarment("")).toEqual([]);
    expect(tagsOfGarment(null)).toEqual([]);
    expect(tagsOfGarment("月白道袍")).toEqual(["端庄"]);
    expect(tagsOfGarment("玄金云纹帝袍")).toEqual(["端庄", "华贵"]);
  });

  it("严实外袍下穿抹胸与亵裤：外人可见层不含贴身衣物，也不贴暴露/羞耻", () => {
    const vis = classifyAttireVisibility({
      worn: {
        outer: { name: "月白罗衫", state: "worn" },
        top: { name: "水色小袄", state: "worn" },
        bottom: { name: "同色下裙", state: "worn" },
        intimate: { name: "素绢抹胸", state: "worn" },
        underwear: { name: "素白亵裤", state: "worn" },
        shoes: { name: "绣鞋", state: "worn" },
      },
    });
    expect(vis.visible.map((g) => g.slot)).toEqual(["outer", "top", "bottom", "shoes"]);
    expect(vis.hidden.map((g) => g.slot)).toEqual(["intimate", "underwear"]);
    const read = attireTagsOf({
      worn: {
        outer: { name: "月白罗衫", state: "worn" },
        intimate: { name: "素绢抹胸", state: "worn" },
        underwear: { name: "素白亵裤", state: "worn" },
      },
    });
    expect(read.tags).not.toContain("暴露");
    expect(read.tags).not.toContain("羞耻");
  });

  it("外袍脱掉或薄纱透体时才显露内层并给出自然提示", () => {
    const vis = classifyAttireVisibility({
      worn: {
        outer: { name: "薄纱罩衫", state: "worn" },
        bottom: { name: "同色下裙", state: "half" },
        underwear: { name: "素白亵裤", state: "worn" },
      },
    });
    expect(vis.visible.map((g) => g.slot)).toContain("underwear");
    expect(vis.visibleNotices.join(" ")).toContain("薄纱罩衫");
  });

  it("已取消伪交涉数字扣分：attireAdjustments 为空，attireCheckModifier 恒为 0", () => {
    expect(attireAdjustments(["暴露", "羞耻", "华贵"])).toEqual([]);
    expect(attireCheckModifier(["暴露", "羞耻"])).toBe(0);
    expect(attireCheckModifier(["华贵", "端庄"])).toBe(0);
  });
});
