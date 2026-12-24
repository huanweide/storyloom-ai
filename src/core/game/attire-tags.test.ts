import { describe, it, expect } from "vitest";
import { attireAdjustments, attireCheckModifier, attireTagsOf, ATTIRE_TAGS, tagsOfGarment } from "./attire-tags";

describe("attire-tags · 从衣裳名字读标签", () => {
  it("认得的名字读得出标签；空名、不认识的名字不乱贴", () => {
    expect(tagsOfGarment("")).toEqual([]);
    expect(tagsOfGarment(null)).toEqual([]);
    expect(tagsOfGarment("一件没见过的外套")).toEqual([]);
    expect(tagsOfGarment("月白道袍")).toEqual(["端庄"]);
    expect(tagsOfGarment("织金华服")).toEqual(["华贵"]);
    expect(tagsOfGarment("薄纱抹胸")).toEqual(["暴露"]);
  });
  it("一件衣裳可以同时有几个标签（按固定顺序）", () => {
    expect(tagsOfGarment("肚兜")).toEqual(["暴露", "羞耻"]);
    expect(tagsOfGarment("囚衣")).toEqual(["羞耻"]);
    expect(tagsOfGarment("牵绳项圈")).toEqual(["顺从"]);
  });
});

describe("attire-tags · 只读此刻穿在身上的", () => {
  it("state=off 的不计；没标签的衣裳仍列出（标签为空）", () => {
    const read = attireTagsOf({
      worn: {
        外袍: { name: "月白道袍", state: "worn" },
        里衣: { name: "薄纱抹胸", state: "off" },
        配饰: { name: "金丝璎珞" },
        鞋袜: { name: "一件没见过的外套" },
      },
    });
    expect(read.garments.map((g) => g.slot)).toEqual(["外袍", "配饰", "鞋袜"]);
    expect(read.garments[2].tags).toEqual([]);
    expect(read.tags).toEqual(["端庄", "华贵"]);
  });
  it("空 / 坏数据不炸", () => {
    expect(attireTagsOf(null)).toEqual({ tags: [], garments: [] });
    expect(attireTagsOf({} as never)).toEqual({ tags: [], garments: [] });
    expect(attireTagsOf({ worn: { x: { name: "" } } })).toEqual({ tags: [], garments: [] });
  });
  it("汇总标签按固定顺序排列并去重", () => {
    const read = attireTagsOf({
      worn: {
        a: { name: "金丝璎珞" },
        b: { name: "织锦长袍" },
      },
    });
    expect(read.tags).toEqual(ATTIRE_TAGS.filter((t) => read.tags.includes(t)));
    expect(read.tags).toEqual(["端庄", "华贵"]);
  });
});

describe("attire-tags · 标签折成检定修正（与检定官同一份）", () => {
  it("每条修正写明理由与数值", () => {
    const m = Object.fromEntries(attireAdjustments(["华贵", "端庄", "挑衅", "顺从", "暴露", "羞耻"]).map((a) => [a.value, a.reason]));
    expect(m[6]).toContain("华贵");
    expect(m[4]).toBeDefined();
    expect(m[3]).toContain("驯顺");
    expect(m[-4]).toContain("太露");
    expect(m[-3]).toContain("单薄");
    expect(attireAdjustments(["华贵"]).length).toBe(1);
    expect(attireAdjustments(["华贵", "华贵"]).length).toBe(1);
    expect(attireAdjustments([])).toEqual([]);
  });
  it("合计封顶 ±10", () => {
    expect(attireCheckModifier([])).toBe(0);
    expect(attireCheckModifier(["华贵"])).toBe(6);
    expect(attireCheckModifier(["华贵", "端庄"])).toBe(10);
    expect(attireCheckModifier(["华贵", "端庄", "挑衅"])).toBe(10);
    expect(attireCheckModifier(["暴露", "羞耻"])).toBe(-7);
    expect(attireCheckModifier(["华贵", "暴露", "羞耻"])).toBe(-1);
  });
});
