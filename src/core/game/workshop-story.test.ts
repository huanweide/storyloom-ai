import {describe, expect, it} from "vitest";
import {workshopView, transact, workshopPrompt, type CraftContext} from "./workshop";
import {craftScene, readDraft, craftReply, advanceWorkshops, craftSettlement} from "./workshop-story";
import {normalizeEconomy} from "./economy";
import {mergeExtensions, parseExtensions} from "./session-extensions";
import {createNarrativeStreamFilter,stripProtocolBlocks} from "./narrative-stream-filter";

const ask="请铁匠锻一枚玄铁令，背面刻三道山纹";
const plan={name:"玄铁令",slot:"accessory",needs:["玄铁"],method:"凿出三道山纹，边缘锉圆。",atk:999,fee:0};
const wire=(d:unknown)=>"他在铁砧上摊开草图。\nCRAFT|"+JSON.stringify(d)+"\n";
function start(room="sword"):CraftContext{
 return {me:"秦安",items:[],round:2,ext:{places:{current:"落石镇"},clock:{day:1,period:0},
  townVisit:{venue:"merchant-street",room,zone:"",revision:1}},sheets:{秦安:{name:"秦安"},陆青砚:{name:"陆青砚"},锦娘:{name:"锦娘"}}};
}
const funds=(c:CraftContext)=>normalizeEconomy(c.ext.economy).wallet.amount;
function say(c:CraftContext,text:string,d?:unknown){
 const scene=craftScene(c,text)!;
 expect(scene).toBeTruthy();
 const reply=craftReply(scene,readDraft(d?wire(d):"好").draft);
 const result=craftSettlement(c,reply);
 c.ext=parseExtensions(mergeExtensions({},result.ext)); c.items=result.items;c.sheets=result.sheets;
 return result;
}
describe("正文里的造物",()=>{
 it("听完意图才报价，隔轮承诺只扣一次，回铺交付，私铸物不冒充官牒",()=>{
  const c=start(),before=funds(c);
  expect(craftScene(c,ask)?.prompt).toContain("CRAFT|");
  say(c,ask,plan);const q=workshopView(c).quote!;
  expect(q.name).toBe(plan.name); expect(q.fee).toBeGreaterThan(0);expect(funds(c)).toBe(before);expect(c.items).toEqual([]);
  say(c,"我再想想，不要开工");expect(funds(c)).toBe(before);
  say(c,"照这个价，托你包办（工单999）");expect(funds(c)).toBe(before);
  const yes="照这个价，托你包办（工单"+q.id+"）";
  say(c,yes);say(c,yes);expect(funds(c)).toBe(before-q.fee);
  expect(workshopView(c).orders).toHaveLength(1);
  expect(workshopView(c).quote).toBeUndefined();
  c.ext.clock.day+=q.days; c.ext.townVisit.room="cloth";
  advanceWorkshops(c,true);
  expect(workshopView(c).gear).toHaveLength(0);
  c.ext.townVisit.room="sword"; advanceWorkshops(c,true);advanceWorkshops(c,true);
  const view=workshopView(c);expect(view.orders).toHaveLength(0);
  expect(view.gear).toHaveLength(1);
  expect(view.gear[0]).toMatchObject({owner:"秦安",name:plan.name,effect:{atk:0,def:0},craft:{maker:"陆青砚",slot:"accessory"}});
  expect(view.gear[0].description).toContain("山纹");
  expect(workshopPrompt(c.items,c.ext.workshops)).toContain("私铸");
  expect(view.recipes.find(r=>r.name===plan.name)?.skill).toBe(0);
  for(const op of ["temper","refit"])expect(()=>transact(c,{op,id:view.gear[0].craft.id,revision:view.revision,address:view.address})).toThrow(/信物/);
  const sold=transact(c,{op:"sell",id:view.gear[0].craft.id,revision:view.revision,address:view.address});
  expect(sold.items.find(i=>i.name===plan.name)?.owner).toBe("陆青砚");
 });
 it("可只说用途，缝衣师拟名、布样和工序，改样后旧价失效",()=>{
  const c=start("cloth");
  const idea="夜里赶路，我想要件能把火折子藏在领口的披肩";
  const d={name:"藏火披肩",slot:"outer",needs:["净布","丝线"],method:"领内缝暗袋，开口偏左。"};
  say(c,idea,d);const q=workshopView(c).quote!;
  expect(q).toMatchObject({maker:"锦娘",name:d.name,needs:d.needs});
  say(c,"暗袋改到右边，沿边绣一圈小鱼",{...d,method:"右边暗袋挑绣鱼纹。"});
  expect(workshopView(c).quote!.id).not.toBe(q.id);
  say(c,"照这个价，托你包办（工单"+q.id+"）"); expect(funds(c)).toBe(500);
  say(c,"这单先不做了");expect(workshopView(c).quote).toBeUndefined();
 });
 it("打烊、跨店、缺钱和师傅失踪不能成交，停工退款不多送代购材料",()=>{
   const c=start();say(c,ask,plan);c.ext.clock.period=3;
   expect(craftScene(c,"开工")?.prompt).toContain("停工");c.ext.clock.period=0;
   c.ext.townVisit.room="cloth"; say(c,"照这个价，托你包办");expect(funds(c)).toBe(500);
   c.ext.townVisit.room="sword";c.ext.economy=normalizeEconomy({wallet:{amount:1}});
   say(c,"照这个价，托你包办");expect(funds(c)).toBe(1);expect(workshopView(c).orders).toHaveLength(0);
   c.ext.economy=normalizeEconomy({});say(c,"好，就按这个价开工");
   c.sheets.陆青砚.dead=true;c.ext.clock.day=12;advanceWorkshops(c,true);
   const v=workshopView(c);expect(v.gear).toHaveLength(0);
   const refunded=transact(c,{op:"refund",address:v.address,revision:v.revision,id:v.orders[0].id});
   expect(funds(refunded)).toBe(500); expect(refunded.ext.townBag?.玄铁).toBeFalsy();
 });
 it("模型不能凭空同意、臆造材料、覆盖工种或声明通行权",()=>{
  for (const d of [{...plan,needs:["九天神铁"]},{...plan,slot:"outer"},{...plan,method:"佩戴即可免死通行"},{...plan,name:"__proto__"}]){
    const c=start();say(c,ask,d);expect(workshopView(c).quote).toBeUndefined();expect(funds(c)).toBe(500);
  }
  const c=start();say(c,ask,plan);say(c,"天气如何？",{...plan,op:"accept"});
  expect(workshopView(c).orders).toHaveLength(0);
  expect(readDraft(wire(plan)+wire(plan)).draft).toBeUndefined();
 });
 it("私样只在原铺流转，寄存成品有独立编号，交货不换号",()=>{
   const c=start();say(c,ask,plan);say(c,"照这个价，托你包办");
   const order=workshopView(c).orders[0];c.ext.places.current="帝都";c.ext.clock.day=order.due;
   advanceWorkshops(c,true);
   const v=workshopView(c);
   expect(v.recipes.some(x=>x.name===plan.name)).toBe(false);
   expect(()=>transact(c,{op:"study",recipe:order.recipe,revision:v.revision,address:v.address})).toThrow();
   const saved=c.ext.workshops.shops.find((x:any)=>x.city==="落石镇"&&x.kind==="sword").orders[0].finished;
   expect(saved?.owner).toBe("陆青砚");expect(v.gear).toHaveLength(0);
   c.ext.places.current="落石镇";advanceWorkshops(c,true);
   expect(workshopView(c).gear[0].craft.id).toBe(saved.craft.id);
 });
 it("赴约、被关、异城的师傅既不接单也不能交货",()=>{
  for(const mode of ["away","road","prison"]){
    const c=start();say(c,ask,plan);
    if(mode==="away")c.sheets.陆青砚.status={location:"帝都"};
    if(mode==="road"){
      c.ext.pacts={jobs:[{id:"p",stage:"active",terms:{holder:"陆青砚"}}]};
      c.ext.pactNews={roads:{p:{left:2}}};
    }
    if(mode==="prison")c.ext.justice={prison:{cells:[{name:"陆青砚",until:9}]}};
    expect(workshopView(c).stopped).toBe(true);
    expect(craftScene(c,"照这个价，托你包办")?.decision).toBe("closed");
  }
 });
 it("跨日归来先问价也不能跳过之前的买卖",()=>{
   const c=start();c.sheets.顾客={name:"顾客",location:"落石镇",money:33};
   say(c,ask,plan);c.ext.clock.day=3;
   say(c,ask,plan);advanceWorkshops(c,true);
   expect(workshopView(c).trades).toHaveLength(1);
 });
 it("模型拒绝、草图损坏和闲聊不能偷偷覆盖原报价",()=>{
   const c=start();say(c,ask,plan);const q=workshopView(c).quote;
   const scene=craftScene(c,ask)!;
   expect(craftReply(scene,readDraft("恕我做不了。\nCRAFT|null").draft).offer).toBeUndefined();
   expect(readDraft("未定。\nCRAFT|{").malformed).toBe(true);
   say(c,"天气如何？",plan);
   expect(workshopView(c).quote).toEqual(q);
 });
 it("钱袋受限，未交付的原件留在铺内，解锁后只交一次",()=>{
   const c=start();say(c,ask,plan);say(c,"照这个价，托你包办");
   c.ext.clock.day=workshopView(c).orders[0].due;
   const currency=workshopView(c).currency;
   c.items.push({owner:"陆青砚",name:currency,category:"currency",quantity:5,hidden:true,source:"旧账",acquiredRound:1});
   expect(()=>advanceWorkshops(c,true)).toThrow(/钱袋/);
   const pending=workshopView(c).orders[0].finished!;
   expect(pending.owner).toBe("陆青砚");expect(workshopView(c).gear).toHaveLength(0);
   c.items.find(i=>i.owner==="陆青砚"&&i.name===currency)!.hidden=false;advanceWorkshops(c,true);advanceWorkshops(c,true);
   expect(workshopView(c).gear.map(i=>i.craft.id)).toEqual([pending.craft.id]);
 });
 it("逐字流式输出与静态回放都不会泄露草图协议",()=>{
  const raw=wire(plan),f=createNarrativeStreamFilter();
  expect([...raw].map(k=>f.push(k).text).join("")+f.flush().text).toBe("他在铁砧上摊开草图。\n");
  expect(stripProtocolBlocks(raw)).toBe("他在铁砧上摊开草图。");
  expect(readDraft(raw).text.trim()).toBe("他在铁砧上摊开草图。");
 });
});
