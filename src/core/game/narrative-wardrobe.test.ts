import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { applyWorldPatchToSheet } from "./game-engine";
import { actualItems } from "./wear-memory";
import { normalizeAttire, removeSlot } from "./attire";

const before = () => normalizeAttire({
  worn: {
    outer: { name: "苍云斗篷", itemId: "piece:1" },
    top: { name: "白衫", itemId: "piece:2" },
    shoes: { name: "绣鞋", itemId: "piece:3" },
    hosiery: { name: "罗袜", itemId: "piece:4" },
  },
  sockLayers: [{ slot: "hosiery", name: "长袜", itemId: "piece:5", state: "worn" }],
  restraints: ["collar"],
});
const settle = (text: string, attire = before(), patch: Parameters<typeof applyWorldPatchToSheet>[1] = null) =>
  applyWorldPatchToSheet({ attire }, patch, text, "沈青");

describe("正文结算真实衣物", () => {
  it("回忆和未实现的意图不结算，重穿保持原状",()=>{
    for(const line of ["沈青脱下苍云斗篷的念头一闪而过。","沈青想起往事，沈青脱下苍云斗篷。","沈青说：你脱下苍云斗篷。","沈青脱下苍云斗篷，然后又穿上了它。","你脱下绣鞋，放在地上，又穿回绣鞋。","你赤足走路的想法被否定了。"]){
      expect(settle(line).changed,line).toBe(false);
    }
  });
  it("连续动作按句末状态结算",()=>{
    const changed=settle("你脱下绣鞋后，赤足走到床边。");
    expect(changed.sheet.attire.off).toMatchObject({shoes:"绣鞋",hosiery:"罗袜"});
  });
  it("缺少结构化衣装结果也可脱下，保留实物编号，重放不重复结算", () => {
    const original = before();
    const out = settle("沈青脱下了苍云斗篷，搁在桌边。", original);
    expect(out.changed).toBe(true);
    expect(out.sheet.attire.worn.outer).toBeUndefined();
    expect(out.sheet.attire.off.outer).toBe("苍云斗篷");
    expect(out.sheet.attire.offIds.outer).toBe("piece:1");
    expect(out.sheet.attire.restraints).toEqual(["collar"]);
    expect(original).toEqual(before());
    expect(settle("沈青脱下了苍云斗篷。", out.sheet.attire).changed).toBe(false);
    const back = settle("沈青又穿回了苍云斗篷。", out.sheet.attire);
    expect(back.sheet.attire.worn.outer).toEqual(original.worn.outer);
    expect(back.sheet.attire.off.outer).toBeUndefined();
  });

  it("明确赤足影响鞋和袜，不卸上衣；脱鞋不会连带脱袜", () => {
    for (const line of ["沈青赤足立在那儿。", "你光着脚踩过石阶。", "沈青脱下鞋袜。"]) {
      const out = settle(line);
      expect(actualItems(out.sheet.attire).map(i => i.name), line).toEqual(["苍云斗篷", "白衫"]);
      expect(out.sheet.attire.offIds).toMatchObject({ shoes: "piece:3", hosiery: "piece:4" });
    }
    const out = settle("沈青把脚上的绣鞋脱了下来。");
    expect(out.sheet.attire.worn.shoes).toBeUndefined();
    expect(actualItems(out.sheet.attire, "hosiery")).toHaveLength(2);
  });

  it("有本人明确落地证据才撤销悬吊，保留其他状态和新加的约束", () => {
    const a = before();
    a.restraints!.push("suspension");
    for (const text of ["沈青赤足踩着青石。", "沈青赤足立在那儿。", "沈青双脚落地。"]) {
      expect(settle(text, a).sheet.attire.restraints, text).toEqual(["collar"]);
    }
    for (const text of ["青鸾赤足踩着青石。", "沈青赤足悬在半空。", "沈青想要双脚落地。", "沈青赤足立在那儿，又被吊了起来。"]) {
      expect(settle(text, a).sheet.attire.restraints, text).toEqual(a.restraints);
    }
    const text = "沈青赤足踩着青石。";
    expect(settle(text, a, { initialAttire: before() }).sheet.attire.restraints).toEqual(a.restraints);
    expect(settle(text, a, { attire: { addRestraint: ["suspension"] } }).sheet.attire.restraints).toEqual(a.restraints);
  });

  it("同一段按最终穿着结算，不凭空换上未拥有的物件", () => {
    for (const line of ["沈青脱下外袍，又重新穿上。", "沈青脱下斗篷。沈青又披上了苍云斗篷。", "沈青脱下外袍后又穿回外袍。"]) {
      expect(settle(line).changed, line).toBe(false);
    }
    const noOuter = removeSlot(before(), "outer");
    expect(settle("沈青披上了金丝斗篷。", noOuter).changed).toBe(false);
    expect(settle("沈青重新披上斗篷。", noOuter).sheet.attire.worn.outer.itemId).toBe("piece:1");
    expect(settle("沈青穿上外袍，又脱下了斗篷。").sheet.attire.worn.outer).toBeUndefined();
  });

  it("只处理主体明确且已完成的动作", () => {
    for (const line of [
      "她脱下了外袍。", "青鸾脱下外袍，沈青看着。", "沈青替妹妹脱下绣鞋。", "沈青脱下青鸾的外袍。",
      "沈青见他脱下了外袍。", "沈青没有脱下外袍。", "沈青还未赤足。", "沈青正要脱下绣鞋。", "沈青准备脱下斗篷。",
      "如果沈青脱下斗篷，就会着凉。", "若要过河，沈青脱下外袍便是。", "沈青脱下外袍了吗？",
      "“沈青脱下斗篷。”她念道。", "「你脱下外袍。」", "沈青脱下外袍的念头被打消了。",
      "沈青脱下了旧灰布袍。", "沈青把绣鞋放在地上。", "沈青的赤足画像。", "沈青看了看脚上的绣鞋。",
    ]) expect(settle(line).changed, line).toBe(false);
  });

  it("结构化变更按槽优先；同回合手动换装即使同名也不覆盖", () => {
    const out = settle("沈青脱下外袍，赤足走出门。", before(), { attire: { wear: [{ slot: "outer", name: "雪裘" }] } });
    expect(out.sheet.attire.worn.outer.name).toBe("雪裘");
    expect(out.sheet.attire.worn.shoes).toBeUndefined();
    const current = before();
    current.worn.outer!.itemId = "piece:new";
    for (const attire of [undefined, { remove: ["outer"] }, { wear: [{ slot: "outer", name: "旧袍" }] }]) {
      const next = settle("沈青脱下外袍，赤足走出门。", current, { attire, initialAttire: before() });
      expect(next.sheet.attire.worn.outer.itemId).toBe("piece:new");
      expect(next.sheet.attire.worn.shoes).toBeUndefined();
    }
  });
});
