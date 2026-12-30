import { describe, it, expect } from "vitest";
import { wardrobeLookName } from "./wardrobe-look";

describe("v3.109.2 衣柜外观名（UI 展示层，不改内部名）", () => {
  it("甲胄 / 外袍按 3D 里那件毛领短羽绒袄命名，颜色取名字里的颜色词", () => {
    expect(wardrobeLookName("玄铁软甲", "armor")).toBe("玄黑毛领短羽绒袄");
    expect(wardrobeLookName("月白罗衫", "outer")).toBe("月白毛领短羽绒袄");
    expect(wardrobeLookName("烈焰绯袍", "outer")).toBe("绯红毛领短羽绒袄");
  });
  it("上衣是针织开衫、下裳是百褶短裙", () => {
    expect(wardrobeLookName("水色小袄", "top")).toBe("青碧长袖针织开衫");
    expect(wardrobeLookName("同色下裙", "bottom")).toBe("百褶短裙");
  });
  it("腿袜按造型：丝袜一律黑色过膝丝袜（含原名赤红罗袜），白绫袜是白色短袜", () => {
    expect(wardrobeLookName("赤红罗袜", "hosiery")).toBe("黑色过膝丝袜");
    expect(wardrobeLookName("黑丝长袜", "hosiery")).toBe("黑色过膝丝袜");
    expect(wardrobeLookName("白绫袜", "hosiery")).toBe("白色短袜");
  });
  it("里衣 / 内裤按 3D 款式，手持与自制 / 不认识的衣物保持原名", () => {
    expect(wardrobeLookName("红绫肚兜", "intimate")).toBe("红绫肚兜");
    expect(wardrobeLookName("墨黑渔网连体衣", "intimate")).toBe("墨黑渔网连体衣");
    expect(wardrobeLookName("墨黑蕾丝丁字裤", "underwear")).toBe("黑色蕾丝丁字裤");
    expect(wardrobeLookName("铁剑", "held")).toBe("铁剑");
    expect(wardrobeLookName("自制小裙子", "skirt")).toBe("自制小裙子");
    expect(wardrobeLookName("", "top")).toBe("");
  });
});
