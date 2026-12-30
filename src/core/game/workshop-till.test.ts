import { describe, expect, it } from "vitest";
import type { GameItem } from "./types";
import { transact, workshopView, type CraftContext } from "./workshop";
import { settleTill, tillBalance } from "./workshop-till";
import { readCurrencyAmount, migrateLegacyEconomyToItems } from "./unified-inventory";

const keeper="李掌柜";
const coins=(owner:string,quantity:number,name="银两"):GameItem=>({
  name,quantity,owner,category:"currency",source:"原有",acquiredRound:1,
});
function sample():CraftContext {
  const saber:GameItem={name:"雁翎刀",owner:keeper,quantity:1,category:"weapon",source:"锻造",acquiredRound:2,
    craft:{id:"wf:1",recipe:"saber",city:"落石镇",maker:keeper,day:2,durability:95,slot:"held",history:[],work:1}};
  return {
    me:"李小虎",round:7,ext:{economy:{wallet:{currency:"银两",amount:93}}},
    sheets:{李小虎:{money:93},[keeper]:{money:99,spiritStones:108}},
    items:[saber,coins("李小虎",93),coins("邻居",0),coins(keeper,2,"灵石"),coins(keeper,4),coins(keeper,6)],
  };
}
describe("双坊固定交易的钱袋",()=>{
  it("向掌柜付款、掌柜收货找钱，共用行囊实数，原件和旁人的钱不动",()=>{
    const c=sample();
    const before=structuredClone(c);
    const original=c.items.slice(0,4);
    expect(tillBalance(c,keeper)).toBe(10);
    expect(c).toEqual(before);
    settleTill(c,keeper,5);
    expect(readCurrencyAmount(c.items,keeper,"银两")).toBe(15);
    expect(c.sheets[keeper]).toMatchObject({money:15,spiritStones:15});
    settleTill(c,keeper,-12);
    expect(tillBalance(c,keeper)).toBe(3);
    expect(c.items.filter(i=>i.owner===keeper && i.name==="银两")).toHaveLength(1);
    expect(c.sheets[keeper]).toMatchObject({money:3,spiritStones:3});
    expect(c.ext).toEqual(before.ext);
    expect(c.sheets[c.me]).toEqual(before.sheets[c.me]);
    for(const i of original)expect(c.items).toContain(i);
  });
  it("付空后保留零额，迁移不再发钱，随后允许重新进账",()=>{
    const c=sample();
    settleTill(c,keeper,-10);
    expect(c.sheets[keeper]).toEqual({money:0,spiritStones:0});
    expect(c.items).toContainEqual(expect.objectContaining({name:"银两",owner:keeper,quantity:0}));
    c.sheets[keeper].money=c.sheets[keeper].spiritStones=100;
    c.items=migrateLegacyEconomyToItems({items:c.items,meName:c.me,sheets:c.sheets,currencyName:"银两",seedMissingNpc:true}).items;
    expect(tillBalance(c,keeper)).toBe(0);
    expect(()=>settleTill(c,keeper,-1)).toThrow();
    settleTill(c,keeper,8);
    expect(tillBalance(c,keeper)).toBe(8);
  });
  it("旧账只读沿用角色余额，首次结算再落行囊",()=>{
    const c=sample();
    c.items=[];
    c.sheets[keeper]={money:21};
    expect(tillBalance(c,keeper)).toBe(21);
    expect(c.items).toHaveLength(0);
    settleTill(c,keeper,0);
    expect(c.items).toHaveLength(0);
    settleTill(c,keeper,6);
    expect(c.items[0]).toMatchObject({name:"银两",owner:keeper,quantity:27,acquiredRound:7});
    expect(c.sheets[keeper].money).toBe(27);
  });
  it.each([-11,0.1,NaN,Infinity,Number.MAX_SAFE_INTEGER])("拒绝不足或无法精确结算的金额 %s，整笔不动",delta=>{
    const c=sample(),before=structuredClone(c);
    expect(()=>settleTill(c,keeper,delta)).toThrow();
    expect(c).toEqual(before);
  });
  it.each(["李小虎","主角","自己","未到的人","__proto__",""])("不得代 %s 收钱",name=>{
    const c=sample();
    if(name==="主角" || name==="自己")c.sheets[name]={money:5};
    const before=structuredClone(c);
    expect(tillBalance(c,name)).toBe(0);
    expect(()=>settleTill(c,name,5)).toThrow();
    expect(c).toEqual(before);
  });
  it.each([{dead:true},{alive:false},{relationState:{dead:true}},{status:{dead:true}},
    {status:{alive:false}},{isPlayer:true},{isSelf:true},{imprisoned:true}])("不能给停工或玩家角色结账 %j",fields=>{
    const c=sample();
    Object.assign(c.sheets[keeper],fields);
    const before=structuredClone(c);
    expect(tillBalance(c,keeper)).toBe(0);
    expect(()=>settleTill(c,keeper,5)).toThrow();
    expect(c).toEqual(before);
  });
  it.each([{bound:true},{hidden:true},{quantity:-1},{quantity:0.5},{quantity:NaN},{owner:" 李掌柜 "},
    {category:"equipment"},{manorTitle:"旧宅"},{equipped:true}])("异常货币行 %j 不可覆盖",fields=>{
    const c=sample();
    Object.assign(c.items[4],fields);
    const before=structuredClone(c);
    expect(tillBalance(c,keeper)).toBe(0);
    expect(()=>settleTill(c,keeper,7)).toThrow();
    expect(c).toEqual(before);
  });
  it("与主币同名的工坊实物不能被并账吞掉",()=>{
    const c=sample();
    c.items[0].name="银两";
    const before=structuredClone(c);
    expect(()=>settleTill(c,keeper,7)).toThrow();
    expect(c).toEqual(before);
  });
});

function openForge() {
  const maker="陆青砚";
  const c:CraftContext={me:"阿青",round:2,items:[],sheets:{阿青:{name:"阿青"},[maker]:{name:maker,money:50}},
    ext:{places:{current:"落石镇"},townVisit:{venue:"merchant-street",room:"sword",zone:"forge"},clock:{day:1,period:0},
      economy:{wallet:{currency:"银两",amount:200}},townBag:{断刃:1,泉水:1}}};
  const run=(op:string,params:{recipe?:string;id?:string;name?:string}={})=>{
    const {revision,address}=workshopView(c);
    Object.assign(c,JSON.parse(JSON.stringify(transact(c,{op,revision,address,...params}))));
  };
  return {c,maker,run};
}

describe("固定交易双边记账",()=>{
  it("买料、研讨、现货、改制、修整、转卖和赎回均对账，原物只一件",()=>{
    const {c,maker,run}=openForge();
    const check=(amount:number)=>{
      expect(tillBalance(c,maker)).toBe(amount);
      expect(c.sheets[maker].money).toBe(amount);
      expect(workshopView(c).amount).toBe(250-amount);
    };
    run("buy",{name:"断刃"});check(53);
    run("study",{recipe:"spring"});check(59);
    run("ready",{recipe:"spring"});check(103);
    const id=workshopView(c).gear[0].craft.id;
    run("refit",{id});check(110);
    c.items.find(i=>i.craft?.id===id)!.craft!.durability=63;
    run("repair",{id});check(114);
    const price=workshopView(c).gear[0].price!;
    expect(price).toBeGreaterThan(0);
    run("sell",{id});check(114-price);
    expect(workshopView(c).returns[0].craft.id).toBe(id);
    run("redeem",{id});check(119);
    expect(workshopView(c).gear[0].craft).toMatchObject({id,durability:100,work:2});
    expect(c.items.filter(i=>i.craft?.id===id)).toHaveLength(1);
  });
  it("掌柜付不起收购价，玩家留原物，钱和账不变",()=>{
    const {c,maker,run}=openForge();
    run("ready",{recipe:"spring"});
    const id=workshopView(c).gear[0].craft.id;
    settleTill(c,maker,-tillBalance(c,maker));
    const before=structuredClone(c);
    expect(()=>run("sell",{id})).toThrow(/掌柜|钱袋/);
    expect(c).toEqual(before);
  });
  it.each(["claim","refund"])("自备料旧单只在交货日入账一次，走 %s",op=>{
    const {c,maker,run}=openForge();
    run("order",{recipe:"spring"});
    const id=workshopView(c).orders[0].id;
    expect(c.items).toHaveLength(0);
    expect(workshopView(c).amount).toBe(178);
    expect(c.sheets[maker].money).toBe(50);
    if(op==="refund")c.sheets[maker].dead=true;
    c.ext.clock={day:4,period:0};
    run(op,{id});
    expect(c.sheets[maker].money).toBe(op==="refund"?50:72);
    expect(workshopView(c).amount).toBe(op==="refund"?200:178);
    expect(readCurrencyAmount(c.items,maker,"银两")).toBe(op==="refund"?0:72);
    const before=structuredClone(c);
    expect(()=>run(op,{id})).toThrow();
    expect(c).toEqual(before);
  });
});
