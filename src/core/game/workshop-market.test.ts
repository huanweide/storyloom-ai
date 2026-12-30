import { describe, expect, it } from "vitest";
import { buyNovel, novelShelf, tickMarket } from "./workshop-market";
import type { Discovery } from "./workshop-research";
import { stockList } from "./workshop-patterns";
import { settleDays } from "./workshop-daily";
import { advanceWorkshops } from "./workshop-story";
import type { CraftContext, Shop, WorkshopBook } from "./workshop";
import { readCurrencyAmount, migrateLegacyEconomyToItems } from "./unified-inventory";
import type { GameItem } from "./types";

const money=(owner:string,quantity:number):GameItem=>({name:"银两",category:"currency",owner,quantity,source:"原有",acquiredRound:0});
function sample(kind:"cloth"|"sword"="sword") {
  const shop:Shop={kind,city:"落石镇",keeper:"李师傅",day:1,stock:{断刃:3,净布:3,泉水:3},ready:1,news:"",
    orders:[{id:"order:1",name:"寒泉剑",recipe:"spring",maker:"李师傅",fee:22,due:4,used:["泉水","断刃"]}]};
  const book:WorkshopBook={revision:3,city:"帝都",shops:[shop],skill:{},serial:1};
  const c:CraftContext={
    me:"玩家",items:[money("玩家",55),money("李师傅",3),money("小武",23)],round:3,
    ext:{workshops:book,economy:{wallet:{currency:"银两",amount:55}},places:{current:"帝都",parents:{"北巷":"落石镇"}}},
    sheets:{
      玩家:{name:"玩家",location:"落石镇",money:55},
      李师傅:{name:"李师傅",craftPost:"落石镇/"+kind,location:"落石镇",money:3},
      小武:{name:"小武",origin:"town-resident",money:188,spiritStones:188,status:{location:"北巷"}},
    },
  };
  return {c,book,shop,tick:(from:number,to:number)=>tickMarket(c,book,shop,from,to)};
}
describe("工坊离场经营",()=>{
  it.each([["sword","断刃","雁翎刀","held"],["cloth","净布","听雪斗篷","outer"]] as const)(
    "同城生产、隔日交割，%s 材料与银两都只动一笔",
    (kind,material,product,slot)=>{
      const {c,book,shop,tick}=sample(kind);
      const orders=structuredClone(shop.orders);
      const made=tick(1,2);
      const item=c.items.find(i=>i.craft)!;
      expect(item).toMatchObject({name:product,owner:"李师傅",quantity:1,craft:{city:"落石镇",maker:"李师傅",slot,day:2,id:"wf:2"}});
      expect(shop.market?.onShelf).toEqual(["wf:2"]);
      expect(made.join("")).toContain(product);
      expect(shop.stock[material]).toBe(2);
      expect(shop.ready).toBe(1);
      expect(shop.orders).toEqual(orders);
      const news=tick(2,3);
      const sold=c.items.find(i=>i.craft?.id==="wf:2")!;
      expect(news.join("")).toContain("小武");
      expect(sold).toMatchObject({name:product,owner:"小武",from:"李师傅",quantity:1,fromRound:3,equipped:true});
      expect(sold.craft?.history.join("")).toContain("小武");
      expect(sold.craft?.resale).toBeUndefined();
      expect(c.sheets.小武.attire.worn[slot].itemId).toBe("wf:2");
      expect(c.items.filter(x=>x.craft)).toHaveLength(1);
      expect(shop.market).toMatchObject({throughDay:3,onShelf:[],receipts:[{buyer:"小武",day:3,id:"wf:2",name:product,currency:"银两",price:sold.price}]});
      expect(readCurrencyAmount(c.items,"小武","银两")).toBe(23-sold.price!);
      expect(c.sheets.小武.money).toBe(23-sold.price!);
      expect(c.sheets.小武.spiritStones).toBe(c.sheets.小武.money);
      expect(readCurrencyAmount(c.items,"李师傅","银两")).toBe(3+sold.price!);
      expect(c.sheets.李师傅.money+c.sheets.小武.money).toBe(26);
      expect(c.sheets.玩家.money).toBe(55);
      expect(c.items[0]).toEqual(money("玩家",55));
      expect(c.ext.economy.wallet.amount).toBe(55);
      expect(book).toMatchObject({city:"帝都",revision:3,serial:2});
      expect(shop.day).toBe(1);
      const before=structuredClone(c);
      expect(tick(1,3)).toEqual([]);
      expect(c).toEqual(before);
    });
  it("离场跨日经统一时钟落账，读档再过同一天不重卖",()=>{
    const {c}=sample();
    c.ext.clock={day:3,period:0};
    expect(advanceWorkshops(c,false).changed).toBe(true);
    const loaded:CraftContext=JSON.parse(JSON.stringify(c));
    const shop=loaded.ext.workshops.shops[0];
    expect(shop.market.receipts[0]).toMatchObject({buyer:"小武",id:"wf:2",day:3});
    expect(shop.news).toContain("小武");
    expect(shop.day).toBe(3);
    expect(loaded.items.find(i=>i.craft?.id==="wf:2")?.owner).toBe("小武");
    const before=structuredClone(loaded);
    expect(advanceWorkshops(loaded,false).changed).toBe(false);
    expect(loaded).toEqual(before);
  });
  it("同名玩家赎回物不进现货，私授图样不外传，现货编号避开遗留实物",()=>{
    const {c,shop,book,tick}=sample();
    c.items.push({name:"雁翎刀",quantity:1,category:"weapon",owner:"李师傅",source:"典回",acquiredRound:1,
      craft:{id:"wf:2",slot:"held",maker:"阿青",day:1,recipe:"saber",work:2,durability:91,history:["旧件"],city:"落石镇",resale:"落石镇/sword"}});
    const reserved=structuredClone(c.items.at(-1));
    book.designs=[{kind:"sword",id:"secret",name:"家传",needs:["断刃"],days:1,fee:1,slot:"held",atk:999,def:0,method:"私传"}];
    tick(1,3);
    expect(c.items.find(x=>x.craft?.id==="wf:2")).toEqual(reserved);
    expect(c.items.find(x=>x.owner==="小武"&&x.craft)?.craft).toMatchObject({id:"wf:3",recipe:"saber"});
    expect(JSON.stringify(shop.market)).not.toContain("家传");
  });
  it("缺料或师傅离场不扣料，不造物，不动私单",()=>{
    for (const patch of [{dead:true},{status:{location:"帝都"}},{relationState:{imprisoned:true}},{missing:true},{craftPost:"清河城/sword"}]) {
      const {c,shop,tick}=sample();
      Object.assign(c.sheets.李师傅,patch);
      tick(1,90);
      expect(c.items.some(i=>i.craft)).toBe(false);
      expect(shop.stock.断刃).toBe(3);
    }
    const {c,shop,tick}=sample();
    shop.stock.断刃=0;
    c.ext.townBag={断刃:3};
    tick(1,7);
    expect(c.items.some(i=>i.craft)).toBe(false);
    expect(c.ext.townBag.断刃).toBe(3);
  });
  it("不从异城、失踪、已故、囚禁、在途、随行、缺席者或玩家扣钱，无人购买就留在货架",()=>{
    const {c,shop,tick}=sample();
    delete c.sheets.小武;
    Object.assign(c.sheets,{
      主角:{location:"落石镇"},外客:{location:"帝都",origin:"town-resident"},路人:{},已故:{location:"落石镇",relationState:{dead:true}},
      失踪:{location:"落石镇",missing:true},囚徒:{location:"落石镇"},旅客:{origin:"town-resident",arrival:100},
      戴铐:{location:"落石镇",imprisoned:true},同伴:{location:"落石镇"},病逝:{location:"落石镇",status:{dead:true}},
      远行:{location:"落石镇",away:true},缺席:{location:"落石镇",absent:true},
    });
    c.ext.partyMembers=["同伴"];
    c.ext.justice={prison:{cells:[{name:"囚徒",until:10}]}};
    tick(1,6);
    expect(c.items.filter(i=>i.craft)).toHaveLength(1);
    expect(shop.market?.onShelf).toHaveLength(1);
    expect(c.sheets.李师傅.money).toBe(3);
    tick(6,10);
    expect(shop.market?.receipts[0].buyer).toBe("囚徒");
  });
  it("赴约途中角色卡仍在出发地，走完余程并落位后才能在当地成交",()=>{
    const {c,tick,shop}=sample();
    c.ext.pacts={jobs:[{id:"pact-7",stage:"active",terms:{holder:"小武"}}]};
    c.ext.pactNews={roads:{"pact-7":{from:"北巷",target:"落石镇",left:1}}};
    tick(1,4);
    expect(shop.market?.receipts).toHaveLength(0);
    delete c.ext.pactNews.roads["pact-7"];
    c.sheets.小武.status.location="落石镇";
    tick(4,5);
    expect(shop.market?.receipts[0]).toMatchObject({day:5,buyer:"小武"});
  });
  it("异城不能借用初始城无地址常住民，确认迁入后才能下单",()=>{
    const {c,tick,shop}=sample();
    shop.city="春水城";
    c.sheets.李师傅={name:"李师傅",location:"春水城",craftPost:"春水城/sword"};
    delete c.sheets.小武.status;
    tick(1,3);
    expect(shop.market?.receipts).toHaveLength(0);
    c.sheets.小武.location="春水城 · 长街";
    tick(3,4);
    expect(shop.market?.receipts).toHaveLength(1);
    expect(c.items.find(x=>x.craft)?.craft?.city).toBe("春水城");
  });
  it("库存编号已被玩家买走或成为赎回物，次日不能再成交",()=>{
    for (const p of ["resale","owner","damaged","hidden","bound","equipped"] as const) {
      const {c,shop,tick}=sample();
      tick(1,2);
      const item=c.items.find(i=>i.craft)!;
      if(p==="resale")item.craft!.resale="落石镇/sword";
      else if(p==="owner")item.owner="玩家";
      else if(p==="bound")item.bound="不可交易";
      else item[p]=true;
      tick(2,3);
      expect(shop.market?.receipts).toEqual([]);
      expect(item.owner).not.toBe("小武");
    }
  });
  it("零额保留；即使清除了旧零钱行，经济迁移也不会再发本钱",()=>{
    const {c,tick}=sample();
    tick(1,2);
    c.items[2].quantity=c.items.find(i=>i.craft)!.price!;
    tick(2,3);
    expect(c.items.find(i=>i.name==="银两"&&i.owner==="小武")?.quantity).toBe(0);
    expect(c.sheets.小武.money).toBe(0);
    expect(c.sheets.小武.spiritStones).toBe(0);
    const cleaned=c.items.filter(i=>i.quantity>0);
    const migrated=migrateLegacyEconomyToItems({items:cleaned,meName:"玩家",currencyName:"银两",sheets:c.sheets,seedMissingNpc:true});
    expect(readCurrencyAmount(migrated.items,"小武","银两")).toBe(0);
  });
  it("余钱不足或被锁，不能靠卡上旧余额垫付；不重复佩戴，也不替换原有部位",()=>{
    const {c,tick,shop}=sample();
    const original={name:"旧刀",slot:"held",state:"worn"};
    c.sheets.小武.attire={worn:{held:original}};
    c.items[2].quantity=1;
    tick(1,3);
    expect(shop.market?.receipts).toHaveLength(0);
    c.items[2].quantity=100;
    c.items[2].bound="押金";
    tick(3,4);
    expect(shop.market?.receipts).toHaveLength(0);
    delete c.items[2].bound;
    tick(4,20);
    expect(shop.market?.receipts).toHaveLength(1);
    expect(c.sheets.小武.attire.worn.held).toEqual(original);
    expect(c.items.find(i=>i.craft&&i.owner==="小武")?.equipped).toBe(false);
  });
  it("按真实日序处理重叠区间，大跨度有界，无负库存、重复编号或重放",()=>{
    const {c,tick,shop}=sample();
    shop.stock.断刃=10000;
    for(let n=0;n<100;n++)c.sheets["居民"+n]={name:"居民"+n,origin:"town-resident",money:15};
    expect(tick(4,4)).toEqual([]);
    expect(tick(4,2)).toEqual([]);
    expect(tick(1,Number.NaN)).toEqual([]);
    expect(tick(1,1_000_000).length).toBeLessThanOrEqual(12);
    const ids=c.items.flatMap(i=>i.craft?[i.craft.id]:[]);
    expect(ids.length).toBeLessThanOrEqual(32);
    expect(new Set(ids).size).toBe(ids.length);
    expect(shop.stock.断刃+ids.length).toBe(10000);
    expect(shop.market?.receipts).toHaveLength(12);
    expect(tick(1,1_000_000)).toEqual([]);
  });
});

function innovation(patch:Partial<Discovery>={}):Discovery {
  return {kind:"sword",id:"rd:1",name:"驿卒护臂",needs:["净布","泉水"],days:1,fee:15,slot:"armor",
    atk:0,def:4,method:"密缝边口防止绳磨",purpose:"驿卒牵绳磨腕",client:"柳驿卒",day:2,sold:0,author:"李师傅",...patch};
}
function atelier(...recipes:Discovery[]) {
  const x=sample(recipes[0]?.kind);
  x.shop.research={recipes};
  x.c.ext.clock={day:2,period:0};
  x.c.ext.places.current=x.shop.city;
  return x;
}
describe("师傅自研成品上市",()=>{
  it("真实日结从遇险护卫的需求出发，跨读档完成研究、销售和装备",()=>{
    const {c,shop,book}=sample();
    shop.stock=Object.fromEntries(stockList.sword.map(([key])=>[key,3]));
    Object.assign(c.sheets.李师傅,{role:"铸剑师",knowledge:["淬火","叠锻","铰接"],skills:["铸甲"],craftSkill:88});
    Object.assign(c.sheets.小武,{role:"巡街护卫",needs:{risk:98,fatigue:1}});
    c.items[2].quantity=200;
    settleDays(c,book,shop,2);
    const saved:CraftContext=JSON.parse(JSON.stringify(c));
    const ledger:WorkshopBook=saved.ext.workshops, store=ledger.shops[0];
    settleDays(saved,ledger,store,9);
    const recipe=store.research!.recipes[0];
    expect(recipe).toMatchObject({client:"小武",author:"李师傅",sold:1,slot:"armor"});
    const item=saved.items.find(i=>i.owner==="小武"&&i.craft?.recipe===recipe.id)!;
    expect(saved.sheets.小武.attire.worn.armor.itemId).toBe(item.craft!.id);
    expect(store.market?.receipts.filter(r=>r.id===item.craft!.id)).toHaveLength(1);
    expect(readCurrencyAmount(saved.items,"小武","银两")+readCurrencyAmount(saved.items,"李师傅","银两")).toBe(203);
    const before=structuredClone(saved);
    expect(settleDays(saved,ledger,store,9)).toBe(false);
    expect(saved).toEqual(before);
  });
  it("前任师傅的研究档不能被新掌柜直接量产",()=>{
    const {c,shop,tick}=atelier(innovation());
    shop.research!.maker="前任师傅";
    tick(1,2);
    expect(novelShelf(c,shop)).toEqual([]);
    expect(c.items.find(i=>i.craft)?.craft?.recipe).toBe("saber");
  });
  it("旧币别名与本名合并后只记实际余款，不替玩家穿上",()=>{
    const {c,shop,tick}=atelier(innovation());
    c.items[0].owner="主角";
    c.items[0].quantity=45;
    c.items.push(money(c.me,10));
    c.sheets[c.me].spiritStones=55;
    tick(1,2);
    buyNovel(c,shop,novelShelf(c,shop)[0].id);
    expect(c.sheets[c.me]).toMatchObject({money:38,spiritStones:38});
    expect(readCurrencyAmount(c.items,"主角","银两")).toBe(0);
    expect(readCurrencyAmount(c.items,c.me,"银两")).toBe(38);
    expect(c.sheets[c.me].attire).toBeUndefined();
  });
  it("旧货留架，两款新作按新图优先各制一件，滞销不重铺、不再耗料",()=>{
    const {c,shop,tick}=sample();
    delete c.sheets.小武;
    tick(1,2);
    const old=c.items.find(i=>i.craft)!;
    const before=structuredClone(old);
    shop.research={recipes:[innovation(),innovation({id:"rd:2",name:"行商护肩",needs:["断刃","净布","泉水"]})]};
    tick(2,8);
    expect(shop.market?.onShelf).toEqual(["wf:2","wf:3","wf:4"]);
    expect(c.items).toContain(old);
    expect(old).toEqual(before);
    expect(c.items.filter(i=>i.craft).map(i=>i.craft?.recipe)).toEqual(["saber","rd:2","rd:1"]);
    expect(shop.stock).toEqual({断刃:1,净布:1,泉水:1});
    const saved=structuredClone(c);
    expect(novelShelf(c,shop)).toEqual([
      {id:"wf:3",name:"行商护肩",price:17,purpose:"驿卒牵绳磨腕"},
      {id:"wf:4",name:"驿卒护臂",price:17,purpose:"驿卒牵绳磨腕"},
    ]);
    expect(c).toEqual(saved);
    expect(()=>buyNovel(c,shop,"wf:2")).toThrow();
    expect(c).toEqual(saved);
  });
  it.each(["sword","cloth"] as const)("新品先卖给提出需求的本人，%s 原物实穿并结清账款",kind=>{
    const recipe=innovation(kind==="cloth"?{kind,slot:"accessory",name:"驿卒腕带"}:{});
    const {c,shop,tick}=atelier(recipe);
    c.sheets.柳驿卒={name:"柳驿卒",location:"落石镇",money:17};
    const made=tick(1,2);
    expect(made.join("")).toContain(recipe.purpose);
    const item=c.items.find(i=>i.craft)!;
    expect(item).toMatchObject({name:recipe.name,owner:shop.keeper,craft:{recipe:recipe.id,day:2}});
    expect(recipe.sold).toBe(0);
    const news=tick(2,3).join("");
    expect(news).toContain("柳驿卒");
    expect(news).toContain(recipe.name);
    expect(item.owner).toBe("柳驿卒");
    expect(c.sheets.柳驿卒.attire.worn[recipe.slot].itemId).toBe(item.craft!.id);
    expect(c.sheets.柳驿卒.money).toBe(0);
    expect(readCurrencyAmount(c.items,"李师傅","银两")).toBe(20);
    expect(readCurrencyAmount(c.items,"小武","银两")).toBe(23);
    expect(recipe.sold).toBe(1);
    expect(shop.market?.receipts[0]).toMatchObject({buyer:"柳驿卒",id:item.craft!.id,price:17});
    expect(novelShelf(c,shop)).toEqual([]);
    expect(tick(1,3)).toEqual([]);
    expect(recipe.sold).toBe(1);
  });
  it.each([{location:"帝都"},{absent:true},{dead:true},{money:1},{imprisoned:true}])("指定买家不适合交易 %j，其他在场买家仍可购买",fields=>{
    const recipe=innovation();
    const {c,shop,tick}=atelier(recipe);
    c.sheets.柳驿卒={location:"落石镇",money:100,...fields};
    tick(1,3);
    expect(shop.market?.receipts[0]).toMatchObject({name:recipe.name,buyer:"小武"});
    expect(c.items.some(i=>i.owner==="柳驿卒")).toBe(false);
    expect(recipe.sold).toBe(1);
  });
  it("未到研发日、异店署名、异行、私单和缺料不会冒充本店量产图样",()=>{
    const {c,shop,tick}=atelier(
      innovation({day:3}),innovation({id:"rd:2",author:"别家"}),
      innovation({id:"rd:3",privateTo:{city:"落石镇",maker:"李师傅"}}),
      innovation({id:"rd:4",kind:"cloth"}),innovation({id:"rd:5",needs:["泉水","泉水","净布"]}),
    );
    shop.stock.泉水=1;
    tick(1,2);
    expect(c.items.find(i=>i.craft)?.craft?.recipe).toBe("saber");
    expect(shop.stock).toEqual({断刃:2,净布:3,泉水:1});
    expect(novelShelf(c,shop)).toEqual([]);
  });
  it("玩家按号买原件，面额、角色卡、行囊、收据、履历和销量一致，重复领货无效",()=>{
    const recipe=innovation();
    const {c,shop,tick}=atelier(recipe);
    tick(1,2);
    const original=c.items.find(i=>i.craft)!;
    const id=original.craft!.id;
    const line=buyNovel(c,shop,id);
    expect(line).toContain("玩家");
    expect(line).toContain(recipe.name);
    expect(c.items).toContain(original);
    expect(original).toMatchObject({owner:c.me,from:shop.keeper,fromRound:c.round,equipped:false});
    expect(original.craft?.history.at(-1)).toBe(line);
    expect(c.ext.economy.wallet.amount).toBe(38);
    expect(readCurrencyAmount(c.items,c.me,"银两")).toBe(38);
    expect(readCurrencyAmount(c.items,shop.keeper,"银两")).toBe(20);
    expect(c.sheets.李师傅.money).toBe(20);
    expect(shop.market?.receipts).toEqual([{day:2,buyer:c.me,id,name:recipe.name,price:17,currency:"银两"}]);
    expect(recipe.sold).toBe(1);
    expect(novelShelf(c,shop)).toEqual([]);
    const before=structuredClone(c);
    expect(()=>buyNovel(c,shop,id)).toThrow();
    expect(c).toEqual(before);
  });
  it.each(["已下架","归属变更","赎回","编号冲突","玩家缺钱","师傅坏账","重复收据","私单","绑定","已经穿戴"])("%s 则拒绝购买，钱物原样保留",condition=>{
    const recipe=innovation();
    const {c,shop,tick}=atelier(recipe);
    tick(1,2);
    const item=c.items.find(i=>i.craft)!;
    const id=item.craft!.id;
    if(condition==="已下架")shop.market!.onShelf=[];
    if(condition==="归属变更")item.owner="小武";
    if(condition==="赎回")item.craft!.resale="落石镇/sword";
    if(condition==="编号冲突")c.items.push(structuredClone(item));
    if(condition==="玩家缺钱")c.ext.economy.wallet.amount=2;
    if(condition==="师傅坏账")c.items[1].bound="押金";
    if(condition==="重复收据")shop.market!.receipts.push({id,buyer:c.me,name:item.name,day:1,currency:"银两",price:17});
    if(condition==="私单")recipe.privateTo={city:shop.city,maker:shop.keeper};
    if(condition==="绑定")item.bound="押金";
    if(condition==="已经穿戴")item.equipped=true;
    const before=structuredClone(c);
    expect(()=>buyNovel(c,shop,id)).toThrow();
    expect(c).toEqual(before);
  });
});
