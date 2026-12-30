import { expect,it } from "vitest";
import { citizen,exchange,tag } from "./caravan-exchange";
import { buildUnifiedInventory,readCurrencyAmount } from "./unified-inventory";
import { parseExtensions,mergeExtensions } from "./session-extensions";
import type { NewsContext } from "./tidings-trade";
import { deal,projectNews } from "./tidings-trade";
import { originate } from "./tidings-network";
import { visitState } from "./town-visit";

function world():NewsContext{
 return {me:"陆遥",round:2,session:"stage",sheets:{"陆遥":{money:500},"周掌柜":{role:"商人",money:120},"顾师傅":{role:"铁匠",money:200,craftPost:"落石镇/sword",location:"落石镇"}},
 items:[{name:"赤铁矿",owner:"周掌柜",price:20,quantity:3,category:"material",acquiredRound:1,source:"山中"}],
 ext:{townVisit:visitState({venue:"merchant-street",room:"sword"}),clock:{day:3,period:1},economy:{wallet:{amount:500,currency:"文"}},places:{current:"落石镇"},workshops:{city:"落石镇",serial:0,revision:1,shops:[{city:"落石镇",kind:"sword",keeper:"顾师傅",day:3,ready:1,orders:[],stock:{},news:""}],skill:{}}}};
}
it("连买两份同名矿料，同回合拆单可区分，转卖后存档保留物主、账款和单件来路",()=>{
 const c=world(),b={rev:0,areas:[]},s={city:"落石镇",place:"集市"};
 const npc=citizen(c,"周掌柜"),hero=citizen(c,c.me),smith=citizen(c,"顾师傅");
 for(let i=0;i<2;i++) exchange(b,c,s,npc,hero,c.items[0],24);
 const mine=c.items.filter(i=>i.name==="赤铁矿"&&i.owner===c.me);
 expect(mine).toHaveLength(2);
 expect(new Set(mine.map(tag)).size).toBe(2);
 const visible=buildUnifiedInventory({items:c.items,owner:c.me}).filter(r=>r.name==="赤铁矿");
 expect(new Set(visible.map(r=>r.id)).size).toBe(2);
 const serial=tag(mine[0]);
 exchange(b,c,s,hero,smith,mine[0],16);
 const loaded=parseExtensions(mergeExtensions({},c.ext));
 expect(loaded.caravan?.trades.filter(t=>t.item===serial).map(t=>[t.from,t.to])).toEqual([["周掌柜",c.me],[c.me,"顾师傅"]]);
 expect(tag(mine[0])).toBe(serial);
 expect(c.items.filter(i=>i.name==="赤铁矿").map(i=>i.quantity)).toEqual([1,1,1]);
 expect(c.items.filter(i=>i.name==="赤铁矿").map(i=>i.owner).sort()).toEqual(["周掌柜","陆遥","顾师傅"].sort());
 expect(loaded.economy?.wallet.amount).toBe(468);
 expect(readCurrencyAmount(c.items,c.me,"文")).toBe(468);
 expect(c.sheets.周掌柜.money+c.sheets.顾师傅.money+c.sheets.陆遥.money).toBe(820);
});
it("同一地点的普通传闻不能充当密信；问话不进入自己的情报簿",()=>{
 const c=world();
 for(const claim of ["青石渡明日有集。","青石渡的密信藏在桥下。"])
  originate(c,{actor:"顾师傅",claim,city:"落石镇",place:"锻造坊",open:true,target:{kind:"site",name:"青石渡",id:"dock"}});
 const person=projectNews(c,"room").people.find(x=>x.name==="顾师傅")!;
 const reply=deal(c,{op:"ask",person:person.id,text:"青石渡的密信藏在哪？"},"room",false);
 expect(reply).not.toMatch(/明日有集|桥下/);
 expect(projectNews(c,"room").notes).toHaveLength(0);
 expect(c.ext.npcEvents?.length).toBeGreaterThan(0);
});
