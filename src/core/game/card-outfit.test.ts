import { expect, it } from "vitest";
import { hydrateNpcProfile } from "./npc-profile-seed";
import { emptyFields, mergeFilled, pickFilled } from "./sheet-autofill";
import { materializeCharacterPower } from "./world-substance";
import { seedBoons } from "./boon";

const blank = { worn: {}, off: {}, insertables: [] };
it("功法不写空衣柜，旧开局填实衣装并采纳档案性别", () => {
  const base: Record<string, any> = { name: "岑晚", castOrigin: true, background: "身穿青羽外袍的女侠，随身物品：乌木权杖。" };
  materializeCharacterPower(base, { arts: [{ name: "寒山剑" }] });
  expect(base.attire).toBeUndefined();
  const { sheet } = hydrateNpcProfile({ ...base, attire: blank });
  expect(sheet.gender).toBe("女");
  expect(sheet.attire.worn).toMatchObject({ outer: { name: "青羽外袍" }, held: { name: "乌木权杖" }, shoes: { state: "worn" } });
  expect(hydrateNpcProfile(sheet).changed).toBe(false);
});

it("角色卡写手的衣饰一次入账，旧模型与文字统一", () => {
  const card = { name: "贺城", sex: "male", role: "将军" };
  const filled = pickFilled({ gender: "女", outfit: { outer: "烟灰斗篷", shoes: "赤纹靴", gold: "银子" } }, emptyFields(card));
  const merged = mergeFilled(card, filled);
  expect(merged.gender).toBe("男");
  expect(merged.attire).toMatchObject({ worn: { outer: { name: "烟灰斗篷" }, shoes: { name: "赤纹靴" } } });
  expect((merged.attire as any).worn.gold).toBeUndefined();
  expect(hydrateNpcProfile({ name: "再遇", appearance3D: {gender:"female"} }).sheet.gender).toBe("女");
});

it("脱下、剧情失衣和无实体的角色不被自动穿回", () => {
  for (const extra of [{ background: "此刻全身赤裸" }, { attire: { ...blank, off: { outer: "白袍" } } }, { companion: { host: "江舟", embodied: false } }]) {
    const { sheet } = hydrateNpcProfile({ name: "无名", castMember: true, attire: blank, ...extra });
    expect(sheet.attire.worn).toEqual({});
  }
});

it("新建名册直接有着装，不依赖逐人打开", () => {
  const cards = seedBoons({characters:[{name:"江舟",role:"玩家扮演",background:"身份：镖师。"}, {name:"柳青",role:"侍女",background:"一位侍女。"}]}, "江舟");
  expect(cards.柳青.attire.worn.outer).toBeTruthy();
  expect(cards.柳青.gender).toBe("女");
});

it("普通物品稳定抽三件，已了解的另计，装备和藏品不抢位", async () => {
  const { glimpseBag } = await import("./card-loadout");
  const bag = ["银簪","方巾","短笛","铜铃","木牌","手札"].map(name=>({name}));
  const preview = glimpseBag(bag, "世界", "岑晚", []);
  expect(preview).toHaveLength(3);
  expect(glimpseBag([...bag].reverse(), "世界", "岑晚", [])).toEqual(preview);
  const extra = bag.find(r=>!preview.includes(r))!;
  expect(glimpseBag(bag,"世界","岑晚",[extra.name])).toEqual([...preview, extra]);
});

it("别人的描述不写成本人性别，剧情赤脚只裹外衣不补鞋", () => {
  const { sheet } = hydrateNpcProfile({name:"店客", background:"此刻裹着旧袍赤脚站在门边，担心被女人盯上。"});
  expect(sheet.gender).toBeUndefined();
  expect(Object.keys(sheet.attire.worn)).toEqual(["outer"]);
  expect(sheet.attire.worn.outer.name).toBe("旧袍");
});
