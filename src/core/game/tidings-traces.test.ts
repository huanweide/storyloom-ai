import {describe,expect,it} from "vitest";
import {visitState} from "./town-visit";
import {deal,projectNews,type NewsContext} from "./tidings-trade";
import {credibility,watchAt,captureTraces} from "./tidings-traces";
import {advanceWorkshops} from "./workshop-story";
import {advanceTidings,actOnNews} from "./tidings-moves";
import {knownWords,originate,tell,hearsay,ledger,readTidings} from "./tidings-network";
import {readCurrencyAmount} from "./unified-inventory";
const city="落石镇";
const game=():NewsContext=>({
  session:"河湾",me:"阿澈",round:8,sheets:{
    阿澈:{name:"阿澈",age:25,money:80},药婆:{role:"药商",location:city,money:14},
    沈禾:{role:"行商",location:city,money:70,relations:{关五:{level:2}}},
    关五:{role:"护卫",location:city,money:13},姜安:{role:"山民",location:city,money:4},
    杨七:{role:"客商",location:city,money:8,relations:{姜安:{level:1}}},
    林先生:{role:"山中大能",level:9999,location:city}
  },ext:{clock:{day:2,period:0},places:{current:city,parents:{北坡:city,西渡口:city}},townVisit:visitState({venue:"merchant-street",room:"sword",bond:["沈禾","药婆","杨七"]}),economy:{wallet:{currency:"银两",amount:80}}},items:[]
});
function mine(c:NewsContext,status="发现铜矿",knownBy=["药婆"]){
  (c.ext.worldEvents??=[]).push({tick:1,scope:"local",round:8,importance:"notable",id:"矿石"+status,place:"北坡",knownBy,text:"某人打算独吞宝藏。密室有玉简。",source:"npc",
    effects:[{path:"place.北坡.status",value:status}]});
}
describe("从真实行为取可见痕迹",()=>{
 it("一批药材的交割只落给经手者，不窥探买家隐私，藏物、无经手人和钱袋不产生线索",()=>{
   const c=game();
   for(const name of ["川贝","禁匣","银两","吴萸"])c.items.push({name,quantity:3,from:name==="吴萸"?undefined:"药婆",owner:"杨七",category:name==="银两"?"currency":"consumable",fromRound:8,acquiredRound:8,source:"密令不可外传",hidden:name==="禁匣"});
   advanceWorkshops(c,false);
   const seen=knownWords(c,"药婆").join("");
   expect(seen).toContain("川贝");expect(seen).not.toMatch(/密令|禁匣|吴萸|银两/);
   expect(knownWords(c,"林先生")).toEqual([]);
   expect(projectNews(c,"book").notes).toEqual([]);
   const count=ledger(c).serial;advanceWorkshops(c,false);
   expect(ledger(c).serial).toBe(count);
 });
 it("失踪者只有同城熟人最先察觉，回来后不会把旧说法当作眼下状态",()=>{
   const c=game();c.sheets.姜安.missing=true;
   c.sheets.林先生.location="长安城";c.sheets.林先生.relations={姜安:{level:9}};
   captureTraces(c);
   const r=hearsay(c.ext,"杨七").find(row=>row.target?.kind==="person")!;
   expect(r.claim).toContain("姜安");
   expect(knownWords(c,"林先生")).toEqual([]);
   tell(c,r,"杨七",c.me,{kind:"talk"});
   c.sheets.姜安.missing=false;
   expect(deal(c,{op:"investigate",key:"n0"},"room")).toContain("见过姜安");
 });
 it("真实矿脉的见证人在场才能带话；买家查过、付工钱、派认识的护卫，原地可见，离地不泄露",()=>{
   const c=game();mine(c);
   captureTraces(c);
   expect(knownWords(c,"药婆")[0]).toContain("北坡");
   expect(knownWords(c,"药婆")[0]).not.toMatch(/独吞|密室|玉简/);
   const r=hearsay(c.ext,"药婆")[0];
   tell(c,r,"药婆",c.me,{kind:"talk"});
   const v=projectNews(c,"room");
   const buyer=v.people.find(x=>x.name==="沈禾")!;
   const bid=buyer.bids[0];
   deal(c,{op:"sell",person:buyer.id,key:bid.key},"room");
   expect(watchAt(c,"北坡")).toBe("");
   c.ext.clock.period=2;advanceTidings(c);
   expect(watchAt(c,"北坡")).toContain("关五");expect(watchAt(c,"别处")).toBe("");
   expect(c.sheets.关五.money).toBeGreaterThan(13);
   expect(c.sheets.沈禾.money+c.sheets.关五.money+c.ext.economy.wallet.amount).toBe(163);
   expect(readCurrencyAmount(c.items,"关五","银两")).toBe(c.sheets.关五.money);
   expect(knownWords(c,c.me).join("")).not.toContain("守");
   c.ext.tidings=readTidings(JSON.parse(JSON.stringify(c.ext.tidings)));
   advanceTidings(c);expect(watchAt(c,"北坡")).toContain("关五");
   c.sheets.关五.dead=true;expect(watchAt(c,"北坡")).toBe("");
 });
 it.each(["已采尽","无人知道","没有护卫","囊中羞涩","口述矿脉"])("不会凭空派兵、造矿、加钱，%s",kind=>{
   const c=game();mine(c,"发现铜矿",kind==="无人知道"?[]:["药婆"]);captureTraces(c);
   if(kind==="无人知道"){expect(knownWords(c,"药婆")).toEqual([]);return}
   const r=kind==="口述矿脉"?originate(c,{actor:c.me,claim:"北坡发现了铜矿。",place:"北坡",city,open:true}):hearsay(c.ext,"药婆")[0];
   tell(c,r,r.actor,"沈禾",{kind:"talk"});
   actOnNews(c,r,"沈禾","seek");
   if(kind==="已采尽")mine(c,"已采尽");
   if(kind==="没有护卫")c.sheets.关五.away=true;
   if(kind==="囊中羞涩")c.sheets.沈禾.money=0;
   c.ext.clock.period=2;advanceTidings(c);
   expect(c.items).toEqual([]);expect(watchAt(c,"北坡")).toBe("");
 });
 it("同一人转述十遍不会提高可信度，熟识的直接来源更受信；不论信不信物品都不出现",()=>{
   const c=game(),r=originate(c,{actor:c.me,claim:"北坡有宝箱。",place:"北坡",city,open:true});
   const before=credibility(c,r,"沈禾",c.me);
   for(let i=0;i<10;i++)tell(c,r,c.me,"客"+i,{kind:"talk"});
   expect(credibility(c,r,"沈禾",c.me)).toBe(before);
   c.sheets.沈禾.relations.阿澈={level:4};
   expect(credibility(c,r,"沈禾",c.me)).toBeGreaterThan(before);
   expect(c.items).toEqual([]);
 });
});
