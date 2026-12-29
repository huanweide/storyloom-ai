import { describe, expect, it } from "vitest";
import type { GameItem } from "./types";
import { buildUnifiedInventory } from "./unified-inventory";
import { cardBag, dossierMatch, visiblePack, effectText } from "./character-dossier";

const person = {
  name: "江绣", title: "主事", role: "裁缝", aliases: ["绣娘", "Xiu"], faction: "青衣坊",
  status: {location: "西市"}, relationNote: "旧识", marked: true,
};
const item = (id:string, partial:Partial<GameItem> = {}):GameItem => ({
  name: "照水", owner: "江绣", source: "渡口", category: "weapon", quantity: 1, acquiredRound: 7,
  effect: { atk: 5 }, craft: {id,slot:"held",maker:"阿宁",city:"西市",recipe:"剑",day:3,durability:90,work:2,history:["出炉"]},
  ...partial,
});
const attire = { worn:{ held: {name:"照水", state:"worn",itemId:"forge-b"} } };

describe("名录检索与角色行装",() => {
  it("别名、职衔、地点、势力和关系可组合查询，不从记忆搜索",()=>{
    expect(dossierMatch(person," XIU　西市  旧识 ")).toBe(true);
    expect(dossierMatch(person,"绣娘 主事 青衣 裁缝")).toBe(true);
    expect(dossierMatch(person,"绣娘 东市")).toBe(false);
    expect(dossierMatch({...person,craftPost:"东城/cloth"},"东城 制衣坊 西市")).toBe(true);
    expect(dossierMatch({...person,notes:"旧案"},"旧案")).toBe(false);
  });
  it("同名剑按实物编号定位，过期的 equipped 标记不算数",()=>{
    const rows = buildUnifiedInventory({items:[item("forge-a",{equipped:true}),item("forge-b")],attire,owner:"江绣"});
    expect(rows.map(row=>[row.id,row.worn,row.equipped])).toEqual([["forge-b",true,true],["forge-a",false,false]]);
    expect(rows[0]).toMatchObject({slotLabel:"手持",craft:{maker:"阿宁",city:"西市"},effect:{atk:5}});
  });
  it("松动、破损或耐久归零不计收益，穿戴记录仍能查看",()=>{
    for (const [gear, state] of [[item("forge-b"), "loose"], [item("forge-b",{damaged:true}),"worn"],
      [item("forge-b",{craft:{...item("forge-b").craft!,durability:0}}),"worn"]] as const){
      const [row] = cardBag([gear],"江绣",{worn:{held:{...attire.worn.held,state}}});
      expect(row).toMatchObject({worn:true,equipped:false});
    }
  });
  it("只有同名或部位不符不能冒认，旧档的普通衣装仍然可见",()=>{
    const rows = cardBag([item("forge-a",{equipped:true})], "江绣", {worn:{
      top:{name:"照水",state:"worn",itemId:"forge-a"},outer:{name:"旧衫",state:"worn"},
    }});
    expect(rows.find(r=>r.id==="forge-a")?.equipped).toBe(false);
    expect(rows.find(r=>r.name==="旧衫")?.worn).toBe(true);
  });
  it("易主后旧持有人失去装备，同数量换装也能刷新",()=>{
    const first = cardBag([item("forge-b")],"江绣",attire);
    expect(first[0].worn).toBe(true);
    const next = cardBag([item("forge-b",{source:"重铸",effect:{atk:8}})],"江绣",{});
    expect(next[0]).toMatchObject({source:"重铸",effect:{atk:8},worn:false});
    const sold=visiblePack([item("forge-b",{owner:"阿宁"})],"江绣","江绣");
    expect(cardBag(sold.items,"江绣",attire,sold.concealed)).toEqual([]);
  });
  it("未探明物品不能由穿戴记录反推；已知的同名物不受牵连",()=>{
    const pack = [item("forge-b",{hidden:true}),item("forge-a")];
    const npc=visiblePack(pack,"江绣","阿宁");
    expect(cardBag(npc.items,"江绣",attire,npc.concealed).map(r=>[r.id,r.worn])).toEqual([["forge-a",false]]);
    expect(visiblePack(pack,"江绣","阿宁",["照水"]).items).toHaveLength(2);
    expect(visiblePack(pack,"江绣","江绣").items).toHaveLength(2);
  });
  it("缺扮演人时不把其他人物当玩家，旧存档的玩家别称仍可用",()=>{
    const pack = [item("forge-a",{owner:"主角"}),item("forge-b",{hidden:true})];
    expect(visiblePack(pack,"江绣",null).items).toEqual([]);
    expect(visiblePack(pack,"江绣","江绣").items).toHaveLength(2);
  });
  it("工坊物不在背包时，遗失的穿戴引用不会凭空生出同名装备",()=>{
    expect(cardBag([], "江绣", {worn:{held:{itemId:"wf:12",name:"松纹刀",state:"worn"}}})).toEqual([]);
  });
  it("保留老版来源、破损和数量，攻防不拼成对象字样",()=>{
    const [old]=cardBag([{name:"铜簪",effect:"旧铺",broken:true}],"江绣",null);
    expect(old).toMatchObject({source:"旧铺",damaged:true,quantity:1});
    expect(effectText({atk:5,def:-1})).toBe("攻击 +5 · 防御 -1");
    expect(effectText({atk:0,def:NaN})).toBe("");
  });
});
