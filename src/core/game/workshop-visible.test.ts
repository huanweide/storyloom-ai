import { describe, expect, it } from "vitest";
import type { AttireSlot } from "./attire";
import type { GameItem } from "./types";
import { releaseCraft, setCraftWorn, syncCraftEquipment } from "./workshop-gear";
import { visibleWorkshopOutfit } from "./workshop-visible";

const me = "阿青";
type Gear = GameItem & { craft: NonNullable<GameItem["craft"]> };

function piece(slot: AttireSlot, name: string, serial = 1): Gear {
  return {
    name, owner: me, quantity: 1, category: "clothing", acquiredRound: 1,
    source: "原铺", description: "内袋藏信", from: "旧主人", equipped: true,
    craft: {
      id: "wf:" + serial, slot, maker: "锦娘", recipe: "rd:9", city: "落石镇",
      day: 2, durability: 87, work: 3, history: ["背面刻纹"]
    },
  };
}

function scene(...items: Gear[]) {
  const worn = Object.fromEntries(items.map(({ name, craft }) =>
    [craft.slot, { name, slot: craft.slot, state: "worn", itemId: craft.id }]));
  return { me, items, sheets: { [me]: { attire: { worn } } } };
}

describe("游历现场只看玩家身上的双坊原件", () => {
  it("真实穿脱和转手后重新读取，不回显来历、图号、工序和耐久", () => {
    const item = piece("outer", "听雪斗篷");
    const sheet = setCraftWorn({ name: me }, item, true);
    const sheets = { [me]: sheet };
    const items = syncCraftEquipment([item], sheets, me);
    expect(visibleWorkshopOutfit({ me, items, sheets })).toEqual([{ name: "听雪斗篷", slot: "outer" }]);
    expect(visibleWorkshopOutfit({ me, items, sheets: { [me]: setCraftWorn(sheet, item, false) } })).toEqual([]);
    const given = { ...item, owner: "同行人" };
    const next = { [me]: releaseCraft(sheet, item), 同行人: setCraftWorn({}, given, true) };
    expect(visibleWorkshopOutfit({ me, items: [given], sheets: next })).toEqual([]);
    expect(visibleWorkshopOutfit({ me, items: [given], sheets })).toEqual([]);
  });

  it("交叉核对编号与归属，不认同名替身、别人的衣装和行囊标记", () => {
    const item = piece("outer", "白狐裘");
    const c = scene(item);
    c.items = [piece("outer", item.name, 2)];
    expect(visibleWorkshopOutfit(c)).toEqual([]);
    c.items.push({ ...item, owner: "路人" });
    expect(visibleWorkshopOutfit(c)).toEqual([]);
    expect(visibleWorkshopOutfit({ ...c, sheets: { 路人: c.sheets[me] } })).toEqual([]);
    expect(visibleWorkshopOutfit({ me, items: [item], sheets: { [me]: { dead: false } } })).toEqual([]);
  });

  it.each(["intimate", "underwear", "hosiery"] as const)("私密部位 %s 无外层也不公开", slot => {
    expect(visibleWorkshopOutfit(scene(piece(slot, "云锦")))).toEqual([]);
  });

  it.each(["loose", "half", "off", "", "unknown"])("衣装状态 %s 不算穿好", state => {
    const c = scene(piece("outer", "白狐裘"));
    c.sheets[me].attire.worn.outer.state = state;
    expect(visibleWorkshopOutfit(c)).toEqual([]);
  });

  it("遮挡按玩家身上全部衣物计算，普通外袍也能挡住双坊内层", () => {
    const c = scene(piece("top", "绗棉短褂"), piece("bottom", "百褶行裙", 2), piece("shoes", "踏云靴", 3));
    const worn = c.sheets[me].attire.worn;
    const shoes = { name: "踏云靴", slot: "shoes" };
    expect(visibleWorkshopOutfit(c)).toEqual([
      { name: "绗棉短褂", slot: "top" }, { name: "百褶行裙", slot: "bottom" }, shoes,
    ]);
    worn.outer = { slot: "outer", name: "日常外袍", itemId: "old:outer:日常外袍", state: "worn" };
    expect(visibleWorkshopOutfit(c)).toEqual([shoes]);
    worn.outer.state = "off";
    expect(visibleWorkshopOutfit(c)).toHaveLength(3);
  });

  it("甲胄遮挡躯干下层，不遮手持、鞋与公开配饰。输出不随行囊顺序改变", () => {
    const c = scene(piece("outer", "听雪斗篷"), piece("held", "寒泉剑", 2), piece("armor", "叠鳞护甲", 3),
      piece("accessory", "织锦护腕", 4), piece("top", "短褂", 5), piece("bottom", "行裙", 6), piece("shoes", "踏云靴", 7));
    const expected = [
      { name: "叠鳞护甲", slot: "armor" }, { name: "踏云靴", slot: "shoes" },
      { name: "织锦护腕", slot: "accessory" }, { name: "寒泉剑", slot: "held" },
    ];
    expect(visibleWorkshopOutfit(c)).toEqual(expected);
    expect(visibleWorkshopOutfit({ ...c, items: c.items.slice().reverse() })).toEqual(expected);
  });

  it.each([
    ["隐藏", { hidden: true }], ["损坏", { damaged: true }],
    ["缺货", { quantity: 0 }], ["同号叠件", { quantity: 2 }],
    ["无归属", { owner: "" }], ["异主", { owner: "锦娘" }],
  ] as const)("%s 的原件不能出现在对话里", (_, patch) => {
    const c = scene(piece("outer", "听雪斗篷"));
    Object.assign(c.items[0], patch);
    expect(visibleWorkshopOutfit(c)).toEqual([]);
  });

  it("编号重复、部位冲突、耐久耗尽均排除，其他部位照常可见", () => {
    const coat = piece("outer", "听雪斗篷");
    const c = scene(coat, piece("held", "寒泉剑", 2));
    const sword = [{ name: "寒泉剑", slot: "held" }];
    expect(visibleWorkshopOutfit({ ...c, items: [...c.items, { ...coat, owner: "旁人" }] })).toEqual(sword);
    c.sheets[me].attire.worn.outer.slot = "top";
    expect(visibleWorkshopOutfit(c)).toEqual(sword);
    c.sheets[me].attire.worn.outer.slot = "outer";
    coat.craft.durability = 0;
    expect(visibleWorkshopOutfit(c)).toEqual(sword);
  });

  it("同号同时挂在私密和公开部位，或物品明确已收起，都不应公开", () => {
    const c = scene(piece("accessory", "织锦护腕"));
    c.sheets[me].attire.worn.intimate = { ...c.sheets[me].attire.worn.accessory, slot: "intimate" };
    expect(visibleWorkshopOutfit(c)).toEqual([]);
    delete c.sheets[me].attire.worn.intimate;
    c.items[0].equipped = false;
    expect(visibleWorkshopOutfit(c)).toEqual([]);
  });

  it.each(["手札wf:7", "A-wf:3", "Awf:99", "wf:court:eunuch", "亵裤", "贴身内衣", "衣带\n私记", "短刀|CI|私密", "  "])(
    "名称不能夹带内部编号、私密衣物或协议 %s", name => {
      expect(visibleWorkshopOutfit(scene(piece("accessory", name)))).toEqual([]);
    },
  );

  it("旧档主角别名可用，但仅有一条衣柜记录不足以证明身体穿戴", () => {
    const c = scene(piece("outer", "流云氅"));
    c.items[0].owner = "主角";
    delete c.items[0].equipped;
    const old = { me, items: c.items, sheets: { [me]: { attire: {
      worn: { outer: { itemId: "wf:1", state: "worn" } }
    } } } };
    expect(visibleWorkshopOutfit(old)).toEqual([{ name: "流云氅", slot: "outer" }]);
    expect(visibleWorkshopOutfit({ ...old, items: [] })).toEqual([]);
    expect(visibleWorkshopOutfit({ ...old, sheets: { [me]: { attire: { pieces: [c.items[0]] } } } })).toEqual([]);
  });

  it("非工坊物品、未知层和未明确穿好的物件都不进入可见列表", () => {
    const c = scene(piece("outer", "听雪斗篷"));
    c.items[0].craft.id = "field:1";
    c.sheets[me].attire.worn.outer.itemId = "field:1";
    expect(visibleWorkshopOutfit(c)).toEqual([]);
    const z = scene(piece("outer", "听雪斗篷"));
    const hidden = { itemId: "wf:1", state: "worn" };
    expect(visibleWorkshopOutfit({ ...z, sheets: { [me]: { attire: { worn: { mystery: hidden } } } } })).toEqual([]);
    expect(visibleWorkshopOutfit({ ...z, sheets: { [me]: { attire: { worn: { outer: { itemId: "wf:1" } } } } } })).toEqual([]);
  });

  it("尚衣局分段编号沿用同一份穿戴证据，露出冠帽与靴子，不公布整套制服", () => {
    const outfit = [
      piece("accessory", "亲卫缨盔"), piece("outer", "玄青束带战袍"), piece("top", "亲卫窄袖衫"),
      piece("bottom", "亲卫绀青裤"), piece("shoes", "亲卫快靴"), piece("armor", "金吾鱼鳞甲"),
      piece("held", "金吾雁翎刀"),
    ];
    for (const { craft } of outfit) craft.id = "wf:court:guard:" + craft.slot + ":2-3-4";
    const c = scene(...outfit);
    const visible = visibleWorkshopOutfit(c);
    expect(visible).toEqual([
      { name: "金吾鱼鳞甲", slot: "armor" }, { name: "亲卫快靴", slot: "shoes" },
      { name: "亲卫缨盔", slot: "accessory" }, { name: "金吾雁翎刀", slot: "held" },
    ]);
    expect(JSON.stringify(visible)).not.toContain("wf:");
    outfit[0].owner = "旁人";
    expect(visibleWorkshopOutfit(c)).toEqual(visible.filter(w => w.slot !== "accessory"));
  });

  it("同一件制服的物品记录明确收起，旧穿戴引用不足以对外展示", () => {
    const hat = piece("accessory", "内侍乌纱折角帽");
    hat.craft.id = "wf:court:eunuch:accessory:2-3-4";
    const c = scene(hat);
    expect(visibleWorkshopOutfit(c)).toHaveLength(1);
    hat.equipped = false;
    expect(visibleWorkshopOutfit(c)).toEqual([]);
  });

  it("只按当前实物取名字，字段与输入不互相污染", () => {
    const c = scene(piece("held", "松纹刀"));
    c.sheets[me].attire.worn.held.name = "原主私记";
    const before = structuredClone(c);
    const out = visibleWorkshopOutfit(c);
    expect(out).toEqual([{ name: "松纹刀", slot: "held" }]);
    out[0].name = "改名";
    expect(visibleWorkshopOutfit(c)).toEqual([{ name: "松纹刀", slot: "held" }]);
    expect(c).toEqual(before);
  });
});
