import { describe, it, expect } from "vitest";
import { transact, workshopView, workshopPrompt, parseWorkshopIntent, type CraftContext } from "./workshop";
import { parseExtensions, mergeExtensions, inheritCrossChapterMemory } from "./session-extensions";
import { projectWorkshopGear, wearAfterBout } from "./workshop-gear";
import { buildFighterProfile } from "./arena";

function create():CraftContext {
  return {ext:{clock:{day:1,period:0},places:{current:"落石镇"},townVisit:{venue:"merchant-street",room:"sword",zone:"forge"},townBag:{断刃:2,泉水:2,净布:3}},
    items:[],sheets:{阿青:{name:"阿青"},锦娘:{name:"锦娘"},陆青砚:{name:"陆青砚"},阿七:{name:"阿七"}},me:"阿青",round:3};
}
function run(c:CraftContext,op:string,params:Record<string,unknown>={}){
 const {revision,address}=workshopView(c);
 const next=transact(c,{op,revision,address,...params});
 Object.assign(c,JSON.parse(JSON.stringify(next)));
 return next;
}
const wait=(c:CraftContext,day:number)=>{c.ext.clock={day,period:0}};
describe("双坊实物",()=>{
 it("同一图样两种改样，按真实上擂损耗。售出赎回同一件，不回滚损耗",()=>{
   const c=create();
   run(c,"ready",{recipe:"spring"});
   const id=workshopView(c).gear[0].craft.id;
   expect(()=>run(c,"temper",{id})).toThrow(/研讨/);
   run(c,"study",{recipe:"spring"});
   run(c,"temper",{id});run(c,"equip",{id});
   expect(workshopView(c).gear[0].effect?.atk).toBe(9);
   c.items=wearAfterBout(c.items,c.sheets,["阿青","阿七"]);
   expect(workshopView(c).gear[0].craft.durability).toBe(85);
   run(c,"sell",{id});expect(workshopView(c).returns[0].craft.id).toBe(id);
   run(c,"redeem",{id});expect(workshopView(c).gear[0].craft.durability).toBe(85);
   expect(()=>run(c,"redeem",{id})).toThrow();
   expect(c.sheets.陆青砚.attire.worn.held).toBeUndefined();
   run(c,"buy",{name:"净布"});run(c,"reinforce",{id});run(c,"equip",{id});
   c.items=wearAfterBout(c.items,c.sheets,["阿青","阿七"]);
   expect(workshopView(c).gear[0].craft.durability).toBe(80);
   expect(workshopView(c).gear[0].effect?.atk).toBe(7);
 });
 it("正文带来的原料不冒充城镇赠品，破损不加成仍可卸下",()=>{
   const c=create();c.ext.townBag={断刃:1};
   c.items=[{name:"泉水",quantity:1,category:"other",owner:"阿青",source:"寒泉",acquiredRound:1}];
   run(c,"order",{recipe:"spring"});expect(c.items).toHaveLength(0);
   wait(c,4);run(c,"claim",{id:workshopView(c).orders[0].id});
   const id=workshopView(c).gear[0].craft.id;run(c,"equip",{id});
   for(let i=0;i<10;i++)c.items=wearAfterBout(c.items,c.sheets,["阿青","阿七"]);
   expect(workshopView(c).gear[0].equipped).toBe(false);
   run(c,"unequip",{id});run(c,"repair",{id});run(c,"equip",{id});
   expect(workshopView(c).gear[0].equipped).toBe(true);
 });
 it("甲城买空，乙城同名铺库存、掌柜独立。跨章穿过五十地仍识原单",()=>{
  const c=create();
  const original=workshopView(c);
  run(c,"order",{recipe:"spring"});
  const id=workshopView(c).orders[0].id;
  const n=original.stock.find(x=>x.name==="断刃")!.count;
  for(let i=0;i<n;i++)run(c,"buy",{name:"断刃"});
  expect(()=>run(c,"buy",{name:"断刃"})).toThrow(/售罄/);
  for(let i=0;i<51;i++)c.ext.places={current:i+"城"};
  c.ext.places={current:"帝都"};
  const b=workshopView(c);
  expect(b.keeper).not.toBe(original.keeper);
  expect(b.stock.find(x=>x.name==="断刃")!.count).toBeGreaterThan(0);
  expect(b.orders).toHaveLength(0);
  expect(()=>run(c,"claim",{id})).toThrow();
  run(c,"buy",{name:"断刃"});
  c.ext=inheritCrossChapterMemory(mergeExtensions({},c.ext));
  c.ext.places={current:"落石镇"};
  expect(workshopView(c).orders[0].id).toBe(id);
  expect(workshopView(c).stock.find(x=>x.name==="断刃")!.count).toBe(0);
 });
 it("重发、缺料、提前领取均不多扣，死亡返料仅一次",()=>{
  const c=create(); const view=workshopView(c);
  const cmd={op:"order",recipe:"spring",revision:view.revision,address:view.address};
  run(c,"order",cmd);
  expect(()=>transact(c,cmd)).toThrow(/更新|重复/);
  expect(c.ext.townBag.断刃).toBe(1);
  const id=workshopView(c).orders[0].id;
  expect(()=>run(c,"claim",{id})).toThrow(/日/);
  c.sheets.陆青砚.dead=true;wait(c,4);
  expect(()=>run(c,"claim",{id})).toThrow(/停|匠|师/);
  run(c,"refund",{id});
  expect(c.ext.townBag.断刃).toBe(2);
  expect(()=>run(c,"refund",{id})).toThrow();
  c.sheets.陆青砚.dead=false;c.ext.townBag={断刃:1};
  expect(()=>run(c,"order",{recipe:"spring"})).toThrow(/泉水/);
  expect(c.ext.townBag.断刃).toBe(1);
 });
 it("研讨后才会做，衣裳同名不同件，转手后新主有实效，原主清空",()=>{
  const c=create(); c.ext.townVisit.room="cloth"; c.ext.townVisit.zone="pattern";
  expect(()=>run(c,"make",{recipe:"coat"})).toThrow(/研讨/);
  run(c,"study",{recipe:"coat"});
  run(c,"make",{recipe:"coat"});wait(c,2);
  run(c,"make",{recipe:"coat"});wait(c,3);
  const [one,two]=workshopView(c).gear;
  expect(one.name).toBe(two.name);expect(one.craft!.id).not.toBe(two.craft!.id);
  const id=one.craft!.id;
  run(c,"equip",{id});run(c,"equip",{id:two.craft!.id});
  expect(workshopView(c).gear.filter(g=>g.equipped)).toHaveLength(1);
  run(c,"equip",{id});
  c.ext.partyMembers=["阿七"];
  run(c,"give",{id,target:"阿七"});
  expect(c.sheets.阿青.attire.worn.outer?.itemId).toBeUndefined();
  expect(workshopView(c).gear).toHaveLength(1);
  const sheets=projectWorkshopGear(c.sheets,c.items);
  expect(buildFighterProfile("阿七",sheets.阿七).equipment).toContain(one.name);
  expect(buildFighterProfile("阿青",sheets.阿青).equipment).not.toContain(one.name);
  expect(workshopPrompt(c.items,c.ext.workshops)).toContain("阿七");
 });
 it("掌柜没钱拒收，入账与赎回都走同一笔钱；定制费交付前不入掌柜账",()=>{
   const c=create();c.sheets.陆青砚.money=0;
   run(c,"order",{recipe:"saber"});expect(c.sheets.陆青砚.money).toBe(0);
   wait(c,2);run(c,"claim",{id:workshopView(c).orders[0].id});expect(c.sheets.陆青砚.money).toBe(9);
   const gear=workshopView(c).gear[0],id=gear.craft.id;
   expect(()=>run(c,"sell",{id})).toThrow();
   expect(workshopView(c).gear[0].craft.id).toBe(id);
   run(c,"buy",{name:"断刃"});expect(c.sheets.陆青砚.money).toBe(12);
   run(c,"sell",{id});expect(c.sheets.陆青砚.money).toBe(1);
   run(c,"redeem",{id});expect(c.sheets.陆青砚.money).toBe(17);
   expect(workshopView(c).gear[0].craft.id).toBe(id);
 });
 it("措辞能辨认但不从愿望造属性，未知门牌、跨城旧请求不结算",()=>{
  const c=create();
  expect(parseWorkshopIntent("请师傅用断刃和泉水锻一把寒泉剑",workshopView(c))).toMatchObject({op:"order",recipe:"spring"});
  const before=workshopView(c);
  c.ext.places.current="帝都";
  expect(()=>run(c,"buy",{name:"断刃",address:before.address})).toThrow();
  c.ext.townVisit.room="bad";
  expect(()=>run(c,"buy",{name:"断刃"})).toThrow();
  expect(parseExtensions(null).workshops).toBeUndefined();
 });
 it("三日委托、结算不复制，转卖异地，只读预览不会捏造散客成交",()=>{
  const c=create();run(c,"order",{recipe:"spring"});wait(c,4);
  const id=workshopView(c).orders[0].id;
  run(c,"claim",{id});expect(()=>run(c,"claim",{id})).toThrow();
  const gear=workshopView(c).gear[0];run(c,"equip",{id:gear.craft!.id});
  expect(c.sheets.阿青.attire.worn.held.itemId).toBe(gear.craft!.id);
  c.ext.places.current="帝都";const buyer=workshopView(c).keeper;
  run(c,"sell",{id:gear.craft!.id});
  expect(c.items.find(i=>i.craft?.id===gear.craft.id)?.owner).toBe(buyer);
  expect(c.sheets.阿青.attire.worn.held).toBeUndefined();
  c.ext.places.current="落石镇";expect(workshopView(c).ready).toBe(3);expect(workshopView(c).news).not.toContain("散客买走");
 });
});
