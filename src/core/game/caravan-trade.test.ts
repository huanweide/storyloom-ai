import {describe,it,expect} from "vitest";
import type {Book} from "./field-district";
import type {Context} from "./field-story";
import {setCraftWorn} from "./workshop-gear";
import {visitState} from "./town-visit";
import {barterView,barterDeal,previewBarter,settleBarter} from "./caravan-trade";
import type {GameItem} from "./types";
import {visibleWorkshopOutfit} from "./workshop-visible";
import {purse} from "./trade-wallet";
function fresh(){
 const b:Book={rev:0,areas:[]};
 const i:GameItem={name:"压风匕",category:"equipment",quantity:1,source:"锻造坊",owner:"张行商",price:15,acquiredRound:1,
  craft:{id:"wf:23",maker:"陆青砚",city:"落石镇",recipe:"rd:21",history:["试成"],slot:"held",day:1,work:3,durability:99}};
 const sheets:Record<string,any>={阿青:{name:"阿青",money:100},张行商:{name:"张行商",role:"行商",location:"落石镇",money:47},
  陆青砚:{name:"陆青砚",role:"铸剑师",location:"落石镇",money:30},吕五:{role:"护卫",money:64,location:"落石镇"}};
 const c:Context={me:"阿青",items:[i],sheets,ext:{causality:[],declaredFacts:[],goals:[]},round:6};
 Object.assign(c.ext,{places:{current:"落石镇"},townVisit:visitState({venue:"merchant-street",room:"sword",bond:["张行商","吕五"]}),
    clock:{day:3,period:0},economy:{wallet:{currency:"银两",amount:100}}});
 sheets.张行商=setCraftWorn(sheets.张行商,i,true);i.equipped=true;
 return {b,c,i,sheets};
}
const actor=(c:Context,b:Book,n:string)=>barterView(b,c,"town").people.find(p=>p.name===n)!;
const amount=(c:Context,n:string)=>purse(c,n)!;
describe("只交割真实同一件货",()=>{
 it("买入清旧穿戴、转卖后现主可见，三人钱袋守恒，不重复结算",()=>{
   const {b,c}=fresh();
   const before=JSON.stringify([c,b]);
   const seller=actor(c,b,"张行商");
   expect(JSON.stringify([c,b])).toBe(before);
   expect(seller.sells).toHaveLength(1);
   expect(JSON.stringify(seller)).not.toMatch(/wf:|field:|rd:|亲历|顾虑|durability/);
   const key=seller.sells[0].key;
   expect(barterDeal(b,c,"town",{op:"buy",person:seller.key,key})).toContain("压风匕");
   expect(visibleWorkshopOutfit({...c,me:"张行商"})).toEqual([]);
   expect(c.items.filter(i=>i.craft)).toMatchObject([{owner:"阿青",equipped:false,craft:{id:"wf:23"}}]);
   expect(amount(c,c.me)).toBe(100-seller.sells[0].price);
   const snapshot=JSON.stringify([c,b]);
   expect(()=>barterDeal(b,c,"town",{op:"buy",person:seller.key,key})).toThrow();
   expect(JSON.stringify([c,b])).toBe(snapshot);
   const next=actor(c,b,"吕五");
   const money=amount(c,c.me);
   expect(next.buys).toHaveLength(1);
   barterDeal(b,c,"town",{op:"say",person:next.key,text:"我把压风匕卖给你"});
   expect(amount(c,c.me)).toBe(money+next.buys[0].price);
   expect(amount(c,c.me)+amount(c,"张行商")+amount(c,"吕五")).toBe(211);
   expect(visibleWorkshopOutfit({...c,me:"吕五"})).toEqual([{name:"压风匕",slot:"held"}]);
   expect(c.items.filter(i=>i.craft)).toMatchObject([{owner:"吕五",equipped:true,craft:{id:"wf:23"}}]);
 });
 it("正文点名，没说成交、同名、指错人、拒绝或者讨价还价不自动扣款",()=>{
   const {c,b}=fresh();
   const ctx={...c,session:"same"};
   for(const line of ["向张行商问压风匕多少钱","我想买压风匕吗？","我不买压风匕","我给你一两就买压风匕","把压风匕送我","我找李行商买压风匕","我让吕五去买张行商的压风匕"]){
      expect(previewBarter(ctx,line)?.accepted).not.toBe(true);
   }
   const t=previewBarter(ctx,"我向张行商买下压风匕","张行商")!;
   expect(t.accepted).toBe(true);
   expect(t.prompt).not.toMatch(/wf:|rd:|field:|花名册|亲历/);
   const moved=structuredClone(ctx);(moved.sheets.张行商 as any).location="帝都";
   expect(()=>settleBarter(moved,t)).toThrow();
   expect(amount(moved,"张行商")).toBe(47);
   settleBarter(ctx,t);
   expect(ctx.items[0].owner).toBe(ctx.me);
   expect(()=>settleBarter(ctx,t)).toThrow();
   expect(actor(ctx,b,"吕五").gifts).toHaveLength(1);
   const cash=amount(ctx,ctx.me);
   barterDeal(b,ctx,"town",{op:"say",person:actor(ctx,b,"吕五").key,text:"我把压风匕送给你"});
   expect(amount(ctx,ctx.me)).toBe(cash);
   expect(ctx.items.find(x=>x.craft)?.owner).toBe("吕五");
 });
 it.each(["同号异主","异城","关押","坏钱袋","私衣","暗藏","破损","绑定","内部编号","寄存货","行商不肯卖"])("%s的货不得强买",bad=>{
   const {b,c,i,sheets}=fresh();
   if(bad==="同号异主")c.items.push({...i,owner:"吕五"});
   if(bad==="异城")sheets.张行商.location="别城";
   if(bad==="关押")sheets.张行商.imprisoned=true;
   if(bad==="坏钱袋")sheets.张行商.money=-2;
   if(bad==="私衣")i.craft!.slot="underwear" as any;
   if(bad==="暗藏")i.hidden=true;
   if(bad==="破损")i.craft!.durability=0;
   if(bad==="绑定")i.bound="宗门";
   if(bad==="内部编号")i.name="玉匕wf:414";
   if(bad==="寄存货")i.craft!.resale="落石镇/sword";
   if(bad==="行商不肯卖")sheets.张行商.role="护卫";
   const before=JSON.stringify([b,c]);
   expect(actor(c,b,"张行商")?.sells??[]).toEqual([]);
   expect(()=>barterDeal(b,c,"town",{op:"buy",person:"p0",key:"wf:23"})).toThrow();
   expect(JSON.stringify([b,c])).toBe(before);
 });
 it("两批同名同价药材换位，旧报价和旧正文都不能改卖另一批",()=>{
   const {b,c}=fresh();
   const first:GameItem={name:"青藤",source:"采集",category:"consumable",acquiredRound:1,quantity:1,owner:c.me,price:5};
   const last={...first,source:"家传遗物",hidden:true};
   c.items.push(first,last);
   const seller=actor(c,b,"张行商"),offer=seller.buys[0];
   const t=previewBarter(c,"我把青藤卖给张行商","张行商")!;
   expect(t.accepted).toBe(true);
   first.hidden=true;last.hidden=false;
   const now=JSON.stringify(c);
   expect(()=>settleBarter(c,t)).toThrow();
   expect(()=>barterDeal(b,c,"town",{op:"sell",person:seller.key,key:offer.key})).toThrow();
   expect(JSON.stringify(c)).toBe(now);
 });
 it.each(["我决定买压风匕","我就买压风匕","我直接买压风匕","买压风匕"])("已选对方面前的单笔口述 · %s",words=>{
   const {c}=fresh();
   expect(previewBarter(c,words,"张行商")?.accepted).toBe(true);
 });
 it("材料按一件转手，钱包、绑定品和物资不混，重名重叠不擅自选择",()=>{
   const {b,c}=fresh();
   c.items.push({name:"青藤",source:"采集",category:"consumable",acquiredRound:1,quantity:3,owner:c.me,price:5});
   const x=actor(c,b,"张行商"),row=x.buys.find(x=>x.name==="青藤")!;
   barterDeal(b,c,"town",{op:"sell",person:x.key,key:row.key});
   const after=c.items.filter(i=>i.name==="青藤");
   expect(after.map(i=>[i.owner,i.quantity])).toEqual([["阿青",2],["张行商",1]]);
   expect(after.reduce((n,x)=>n+x.quantity,0)).toBe(3);
   const read=actor(c,b,"张行商");expect(JSON.stringify(read)).not.toContain("银两");
   c.items.push({...after[0],source:"赠礼"});
   expect(()=>barterDeal(b,c,"town",{op:"say",person:read.key,text:"我把青藤卖给你"})).toThrow();
 });
});
