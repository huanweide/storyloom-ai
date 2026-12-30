import { describe, expect, it } from "vitest";
import type { CraftContext } from "./workshop";
import { deliverGift, listGifts } from "./gift-transfer";
import { purse } from "./trade-wallet";
import { splitTradeUnit } from "./trade-unit";

const demo=():CraftContext=>({
  me:"许七",round:4,ext:{economy:{wallet:{amount:18,currency:"文"}}},
  sheets:{许七:{money:18},周掌柜:{money:7}},
  items:[{owner:"主角",name:"青玉",category:"material",source:"旧藏",quantity:2,acquiredRound:1,tradeLot:"lot:1"}],
});

describe("赠礼与行囊",()=>{
  it("同一份钱物送抵对方，原货号留在原包",()=>{
    const c=demo();
    deliverGift(c,"周掌柜","青玉",6);
    expect(c.items.filter(x=>x.name==="青玉")).toMatchObject([
      {owner:"主角",quantity:1,tradeLot:"lot:1"},{owner:"周掌柜",quantity:1,from:"许七",tradeLot:"lot:2"}]);
    expect(purse(c,"许七")).toBe(12);
    expect(purse(c,"周掌柜")).toBe(13);
    expect(c.sheets.周掌柜.money).toBe(13);
    const left=c.items.find(i=>i.owner==="主角")!;
    deliverGift(c,"周掌柜","青玉",0);
    expect(left.tradeLot).toBe("lot:1");
    expect(listGifts(c.items,c.me,"文")).toEqual([]);
    const old=structuredClone(c);
    expect(()=>deliverGift(c,"周掌柜","青玉",2)).toThrow();
    expect(c).toEqual(old);
  });
  it("不许拿藏物、地契、稿件、穿戴物或货币绕过各自的交割",()=>{
    const c=demo();
    const special=[{hidden:true},{bound:"本人"},{category:"currency"},{name:"文"},{equipped:true},
      {category:"quest"},{manuscript:{}},{cityRelic:{}},{sceneKey:"x"},{manorTitle:"家"},{damaged:true}];
    const restricted=special.map((m,i)=>({...c.items[0],tradeLot:"lot:"+(i+2),...m}));
    expect(listGifts(restricted,c.me,"文")).toEqual([]);
    c.items.unshift({...c.items[0],hidden:true,tradeLot:"lot:2"});
    c.ext.justice={masked:true};
    deliverGift(c,"周掌柜","青玉",0);
    expect(c.items[0]).toMatchObject({owner:"主角",quantity:2});
    expect(c.items.find(i=>i.owner==="周掌柜")).toMatchObject({from:"蒙面人",quantity:1,tradeLot:"lot:3"});
  });
  it("不同接收人、欠款、重复编号或物品缺失均整单作废",()=>{
    for(const [to,name,amount] of [["许七","青玉",2],["死者","青玉",1],["周掌柜","青玉",20],
      ["周掌柜","玉佩",6],["周掌柜","青玉",-1]] as const) {
      const c=demo(),old=structuredClone(c);
      expect(()=>deliverGift(c,to,name,amount)).toThrow();
      expect(c).toEqual(old);
    }
    const c=demo();
    c.items.push({...c.items[0],owner:"周掌柜"});
    expect(listGifts(c.items,c.me,"文")).toEqual([]);
    expect(()=>deliverGift(c,"周掌柜","青玉",2)).toThrow();
    expect(purse(c,"许七")).toBe(18);
  });
  it("只送零钱及旧档别名，钱袋与单件货号一致",()=>{
    const c=demo();
    deliverGift(c,"周掌柜","",5);
    expect(purse(c,"周掌柜")).toBe(12);
    const r=Object.assign(c.items[0],{owner:"你",qty:2});
    deliverGift(c,"周掌柜","青玉",0);
    expect(r.qty).toBe(1);
    expect(c.items.find(i=>i.name==="青玉" && i.owner==="周掌柜")).toMatchObject({quantity:1,qty:1});
    expect(()=>splitTradeUnit(c.items,{...r},"lot",1)).toThrow();
  });
});

