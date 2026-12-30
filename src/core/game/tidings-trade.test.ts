import { describe, expect, it } from "vitest";
import type { CraftContext, Shop, WorkshopBook } from "./workshop";
import { tickMarket } from "./workshop-market";
import { originate, tell, heard, knownWords, ledger, reach } from "./tidings-network";
import { actOnNews, advanceTidings, captureShelf, sendOn } from "./tidings-moves";
import { fieldHearing, fieldKnowledge } from "./tidings-field";
import { deal, projectNews } from "./tidings-trade";
import { parseExtensions,serializeExtensions } from "./session-extensions";
import { visitState } from "./town-visit";
import { advanceWorkshops } from "./workshop-story";
import { workshopView } from "./workshop";
import { advanceClock } from "./world-clock";

function start(){
  const shop:Shop={kind:"sword",keeper:"洪师傅",day:2,ready:1,city:"落石镇",orders:[],stock:{断刃:3,净布:3,泉水:3},news:""};
  const book:WorkshopBook={city:shop.city,serial:0,revision:1,shops:[shop],skill:{}};
  const c:CraftContext & {session:string}={session:"game",round:3,me:"阿青",sheets:{
    阿青:{name:"阿青",location:"落石镇",money:100},洪师傅:{name:"洪师傅",craftPost:"落石镇/sword",location:"落石镇",role:"铸剑师",money:7},
    卢三:{name:"卢三",role:"镖师",money:120,location:"落石镇",isTownNpc:true},姚五:{name:"姚五",role:"商人",money:96,location:"落石镇",isTownNpc:true},
    柳伯:{name:"柳伯",role:"隐居高手",money:2,location:"帝都",level:999},
  },items:[],ext:{workshops:book,economy:{wallet:{currency:"银两",amount:100}},places:{current:"落石镇"},
    townVisit:visitState({venue:"merchant-street",room:"sword"}),clock:{day:2,period:0}}};
  tickMarket(c,book,shop,1,2);
  captureShelf(c,shop,2);
  return {c,shop,book,item:c.items.find(x=>x.craft)!,r:ledger(c).records.find(x=>x.target?.kind==="shelf")!};
}
const click=(c:ReturnType<typeof start>["c"],op:string,who:string,claim?:string,text?:string)=>{
  const view=projectNews(c,"room");
  const person=view.people.find(x=>x.name===who);
  const key=claim&&view.notes.find(x=>x.claim.includes(claim))?.key;
  return deal(c,{op,person:person?.id,key,text},"room");
};
describe("真实货、闲话与买家",()=>{
  it("上架不等于全城皆知，异地高手不能偷看，更不能替玩家查价",()=>{
    const {c,item}=start(),before=JSON.stringify(c);
    const v=projectNews(c,"room");
    expect(JSON.stringify(c)).toBe(before);
    expect(v.people.some(p=>p.name==="洪师傅")).toBe(true);
    expect(v.people.some(p=>p.name==="柳伯")).toBe(false);
    expect(v.notes).toEqual([]);
    expect(knownWords(c,"柳伯")).toEqual([]);
    expect(JSON.stringify(v)).not.toMatch(/wf:|event|sources|verdict|target|records|下一步|任务|进度/);
    expect(()=>deal(c,{op:"show",person:"p0",key:item.craft!.id},"room")).toThrow();
    expect(()=>deal(c,{op:"ask",person:"柳伯",text:"你听说了什么"},"room")).toThrow();
    expect(()=>projectNews(c,"host")).toThrow();
    expect(()=>projectNews(c,"broker")).toThrow();
    expect(JSON.stringify(c)).toBe(before);
  });
  it("同档三路，卖给两位有意者只交一次货，晚到者空手，换章重读不再扣钱",()=>{
    const {c,shop,r,item}=start();
    tell(c,r,"洪师傅",c.me,{kind:"talk"});
    const third=structuredClone(c);
    const quiet=structuredClone(c);
    tell(c,r,"洪师傅","卢三",{kind:"talk"});actOnNews(c,r,"卢三","seek");
    tell(c,r,"洪师傅","姚五",{kind:"talk"});actOnNews(c,r,"姚五","seek");
    expect(item.owner).toBe("洪师傅");
    expect(advanceTidings(c)).toBe(false);
    expect(c.sheets.卢三.money).toBe(120);
    c.ext.clock={day:2,period:3};quiet.ext.clock=c.ext.clock;
    advanceTidings(quiet);
    expect(quiet.items.find(x=>x.craft)?.owner).toBe("洪师傅");
    advanceTidings(c);
    expect(item.owner).toBe("卢三");
    expect(shop.market!.receipts.filter(x=>x.id===item.craft!.id)).toHaveLength(1);
    expect(c.sheets.卢三.money+c.sheets.洪师傅.money).toBe(127);
    expect(c.sheets.姚五.money).toBe(96);
    expect(c.sheets.卢三.attire.worn.held.itemId).toBe(item.craft!.id);
    expect(knownWords(c,"姚五").join("")).toMatch(/没赶上|空|已被|不在/);
    c.ext=parseExtensions(JSON.parse(JSON.stringify(serializeExtensions(c.ext as never))));
    const before=JSON.stringify(c);
    advanceTidings(c);advanceTidings(c);
    expect(JSON.stringify(c)).toBe(before);
    const answer=click(third,"investigate","","雁翎刀");
    expect(answer).toContain("雁翎刀");
    expect(third.items.find(x=>x.craft)?.owner).toBe("洪师傅");
  });
  it("玩家从匠人口中打听，另售给两名真实买家，不可重复兜售或让客户端自定价",()=>{
    const {c,item}=start();
    c.ext.townVisit.bond=["卢三","姚五"];
    const said=click(c,"ask","洪师傅",undefined,"最近有什么新货？");
    expect(said).toContain(item.name);
    expect(knownWords(c,"洪师傅").join("")).toContain("有什么新货");
    const before=c.ext.economy.wallet.amount;
    click(c,"sell","卢三",item.name);
    expect(c.ext.economy.wallet.amount).toBeGreaterThan(before);
    const money=c.ext.economy.wallet.amount;
    expect(c.sheets.卢三.money).toBe(120-(money-before));
    expect(()=>click(c,"sell","卢三",item.name)).toThrow();
    expect(c.ext.economy.wallet.amount).toBe(money);
    click(c,"sell","姚五",item.name);
    expect(c.ext.economy.wallet.amount).toBeGreaterThan(money);
    c.ext.clock=advanceClock(c.ext.clock,3);
    advanceWorkshops(c,false);
    expect(c.items.filter(x=>x.craft?.id===item.craft!.id)).toHaveLength(1);
    expect(c.items.find(x=>x.craft?.id===item.craft!.id)?.owner).toBe("卢三");
  });
  it("已藏、易主、无钱、被关押和远城都不能提前拿货，过时线索仍可追问",()=>{
    for(const fail of ["hidden","sold","poor","jail","away"]){
      const {c,item,r}=start();
      tell(c,r,"洪师傅","卢三",{kind:"talk"});actOnNews(c,r,"卢三","seek");
      if(fail==="poor")c.sheets.卢三.money=1;
      if(fail==="hidden")item.hidden=true;
      if(fail==="sold")item.owner="新主人";
      if(fail==="jail")c.sheets.卢三.relationState={imprisoned:true};
      if(fail==="away")c.sheets.卢三.location="帝都";
      c.ext.clock={day:2,period:3};advanceTidings(c);
      expect(item.owner).not.toBe("卢三");
      expect(c.sheets.洪师傅.money).toBe(7);
    }
  });
  it.each(["止血草涨价了","齐家二郎失踪了","东山露出了铜脉","西岸那个蓝布棚子昨天拆了"])("渡口转述也适用其他题材，%s",claim=>{
    const {c}=start();
    const id="field:domain:n1";
    fieldHearing(c,{id,name:"船家",city:"落石镇",place:"青石渡",role:"船工",heard:"打听消息，"+claim,said:"只听你提过。"});
    expect(fieldKnowledge(c,id).join("")).toContain(claim);
    expect(fieldKnowledge(c,"field:domain:n2")).toEqual([]);
    const w=ledger(c).records.at(-1)!;
    sendOn(c,w,id,"卢三");
    expect(heard(w,"卢三")).toBe(false);
    c.ext.clock={day:2,period:3};advanceTidings(c);
    expect(heard(w,"卢三")).toBe(true);
    expect(reach(w)).toBe(3);
    expect(c.items.some(x=>claim.includes(x.name))).toBe(false);
  });
});
