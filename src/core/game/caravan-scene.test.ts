import { expect, it } from "vitest";
import { addField, type Book } from "./field-district";
import { act, catchUp, type Context } from "./field-story";
import { ensureLives,visitActors,visitConversation } from "./field-life";
import { marketAlongRoad } from "./caravan-road";
import { barterView, barterDeal } from "./caravan-trade";
import { purse } from "./trade-wallet";

const story=(prefix="")=>JSON.stringify({
  title:prefix+"野渡",
  places:["渡口","茶棚","枯井"].map((name,i)=>({name:prefix+name,art:["river","house","ruins"][i],intro:"芦花开了。"})),
  people:["清和","寻芳","曾显"].map((name,i)=>({
    name,role:i?"乐师":prefix==="西"?"镖师":"行商",age:27,gender:"男",voice:"说话很慢",look:"衣角有水渍",
    want:"不愿提起的青瓦债",at:i?1:0,goal:i?1:0,plan:"study",peer:(i+1)%3,pace:4,
  })),
  things:["苇叶哨","山雀灯"].map((name,i)=>({
    name:prefix+name,look:"柄上有道磨痕",at:i?2:0,work:1,method:"拭净",skill:"辨声",
    effect:"trace",change:"水痕已干",
  })),
});
const fresh=():Context=>({
  me:"行客",round:1,sheets:{},items:[],ext:{causality:[],goals:[],declaredFacts:[]}
});

function road(){
  const c=fresh();
  Object.assign(c.ext,{clock:{day:2,period:0},economy:{wallet:{currency:"银两",amount:99}}});
  const b:Book={rev:0,areas:[]};
  const a=addField(b,c,story("东"),"east");
  addField(b,c,story("西"),"west");
  ensureLives(b,c);
  for(const f of a.fields)for(const actor of f.actors){
    actor.done=true;actor.life!.plan="stay";
  }
  const [east,west]=a.fields;
  const visitor=east.actors[0],trader=visitor.life!;
  visitor.at=-1;
  Object.assign(trader,{stop:{city:a.key,field:west.id,at:0},next:30,haltAt:0,cash:80,triedAt:0});
  act(west,c,"take0");
  const offer=()=>barterView(b,c,"field").people.find(p=>p.role==="行商")!;
  const give=()=>barterDeal(b,c,"field",{op:"give",person:offer().key,key:offer().gifts[0].key});
  return {b,c,a,east,west,trader,offer,give};
}

it("原场实物随外来行商走，读档仍能买回同一号，旧报价不会扣两次",()=>{
  const {b,c,east,west,trader,give}=road();
  const before=[east.tick,west.tick];
  give();
  const saved=JSON.parse(JSON.stringify({b,c})) as {b:Book;c:Context};
  ensureLives(saved.b,saved.c);
  const [home,site]=saved.b.areas[0].fields;
  catchUp(site,saved.c);
  expect.soft([home.tick,site.tick]).toEqual(before.map(t=>t+1));
  expect(site.objects[0]).toMatchObject({owner:trader.id,at:-1,lost:false});
  const merchant=barterView(saved.b,saved.c,"field").people.find(p=>p.role==="行商")!;
  expect(merchant.sells).toMatchObject([{name:"西苇叶哨"}]);
  const cmd={op:"buy",person:merchant.key,key:merchant.sells[0].key};
  barterDeal(saved.b,saved.c,"field",cmd);
  catchUp(site,saved.c);
  expect(site.objects[0]).toMatchObject({owner:c.me,at:0,lost:false});
  expect(saved.c.items.filter(x=>x.sceneKey==="west.0")).toMatchObject([{owner:c.me,quantity:1}]);
  expect(purse(saved.c,c.me)).toBe(99-merchant.sells[0].price);
  expect(home.actors[0].life!.cash).toBe(80+merchant.sells[0].price);
  const now=JSON.stringify(saved);
  expect(()=>barterDeal(saved.b,saved.c,"field",cmd)).toThrow();
  expect(JSON.stringify(saved)).toBe(now);
});

it.each(["伪造归属","实物重号","行商身份消失"])("外来持有人%s，不能凭原场记录复活货物",bad=>{
  const {b,c,east,west,give,offer}=road();
  give();
  const item=c.items.find(i=>i.sceneKey==="west.0")!;
  if(bad==="伪造归属")item.owner="未露面的人";
  if(bad==="实物重号")c.items.push({...item});
  if(bad==="行商身份消失"){east.actors.splice(0);east.w.people.splice(0)}
  ensureLives(b,c);
  catchUp(west,c);
  expect(west.objects[0].lost).toBe(true);
  expect(offer()?.sells??[]).toEqual([]);
});

it.each(["落石镇·制衣坊","落石镇·锻造坊"])("带原物回锻造坊，只能卖给同柜台的买家 · %s",place=>{
  const {b,c,west,trader,give}=road();
  give();
  Object.assign(trader,{stop:{city:"落石镇",shop:"sword"},visits:1,waited:false,next:30});
  const buyer={name:"石平",role:"行商",money:60,location:place};
  Object.assign(c.sheets,{石平:buyer});
  const paid=place.endsWith("锻造坊")?10:0;
  marketAlongRoad(b,c);
  marketAlongRoad(b,c);
  expect(purse(c,"石平")).toBe(60-paid);
  expect(trader.cash).toBe(80+paid);
  catchUp(west,c);
  const owner=paid?"石平":trader.id;
  expect(west.objects[0]).toMatchObject({lost:false,owner,at:-1});
  expect(c.items.filter(i=>i.sceneKey==="west.0")).toMatchObject([{owner}]);
  expect(c.ext.caravan?.trades).toHaveLength(paid?2:1);
});

it("异地成交不进玩家未在场的亲历记录",()=>{
  const {b,c,a,east,west,trader,give}=road();
  give();
  a.active=0;
  east.tick=4;
  delete trader.triedAt;
  const seen=JSON.stringify(west.log);
  marketAlongRoad(b,c);
  expect(c.ext.caravan?.trades.at(-1)?.to).toBe(west.actors[0].life!.id);
  expect(JSON.stringify(west.log)).toBe(seen);
  expect(trader.memory.at(-1)?.said).toContain("西苇叶哨");
});

it.each(["币种不符","原件重号","藏物","货主不同","余额异常","确实成交"])("游历旧买入按钮同样核验原件与收款人 · %s",kind=>{
  const {c,west}=road();
  const life=west.actors[0].life!;
  life.cash=60;
  act(west,c,"give0","n0");
  west.objects[0].price=8;
  if(kind==="币种不符")life.currency="灵石";
  if(kind==="原件重号")c.items.push({...c.items[0]});
  if(kind==="藏物")c.items[0].hidden=true;
  if(kind==="货主不同")c.items[0].owner="异地持有人";
  if(kind==="余额异常")life.cash=-2;
  if(kind!=="确实成交"){
    const before=JSON.stringify([c,west]);
    expect(()=>act(west,c,"buy0","n0")).toThrow();
    expect(JSON.stringify([c,west])).toBe(before);
  }else{
    act(west,c,"buy0","n0");
    expect(purse(c,c.me)).toBe(91);
    expect(life.cash).toBe(68);
    expect(c.items[0].owner).toBe(c.me);
  }
});
it("同一名蒙面货郎，交易对象、柜台来客和当面对话均不报本名",()=>{
  const {b,c,a,east,trader}=road();
  east.w.people[0].role="蒙面行商";
  east.w.people[0].name="岳川";
  trader.sheet.marketMask={source:"黑市",paid:16,worn:true,round:1};
  trader.stop={city:a.key,shop:"sword"};
  Object.assign(c.ext,{townVisit:{venue:"merchant-street",room:"sword",bond:[]}});
  const actor=visitActors(b,c,trader.stop).find(p=>p.actorId===trader.id);
  const listing=barterView(b,c,"town").people.find(p=>p.name==="蒙面客");
  expect(listing).toMatchObject({name:"蒙面客",role:"过客"});
  expect.soft(actor).toMatchObject({name:"蒙面客",role:"过客"});
  expect(visitConversation(b,c,trader.id,"这件卖吗？","sword")).not.toMatch(/岳川|蒙面行商/);
  delete trader.sheet.marketMask;
  expect(visitActors(b,c,trader.stop).find(p=>p.actorId===trader.id)).toMatchObject({name:"岳川",role:"行商"});
  expect(barterView(b,c,"town").people.some(p=>p.name==="岳川")).toBe(true);
});
