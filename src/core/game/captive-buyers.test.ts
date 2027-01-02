import { describe, expect, it } from "vitest";
import { captiveQuotes, captiveOffers, settleCaptiveSale } from "./captive-market";
import { brothelSheetsSeed, emptyBrothelState } from "./brothel";
import { visitState } from "./town-visit";
import { towerView } from "./rain-tower";
import { worldStep } from "./rain-world";

function game(room="slave"){
  const venue=room==="hall"?"brothel":"blackmarket";
  return {
    me:"阿飞",session:"s",round:4,
    sheets:{...brothelSheetsSeed(),阿飞:{name:"阿飞",age:26,status:{stamina:80}},陆九爷:{},
      徐凤年:{role:"北凉世子",realm:"金丹中期",faction:"北凉",battleCaptive:{id:"cap",holder:"阿飞",alias:"徐凤年"}}
    } as Record<string,any>,
    items:[{name:"龟甲缚 · 徐凤年",captiveId:"cap",owner:"阿飞",bound:"阿飞",source:"战后擒获",quantity:1,category:"quest",acquiredRound:1}],
    ext:{clock:{day:3,period:2,clockVersion:2},places:{current:"落石镇"},economy:{wallet:{currency:"银两",amount:100}},
      townVisit:visitState({venue,room}),...(venue==="brothel"?{brothel:{...emptyBrothelState(),entered:true}}:{})} as Record<string,any>
  };
}
type C=ReturnType<typeof game>;
const at=(c:C,venue:string)=>captiveQuotes(c,"cap").find(q=>q.venue===venue)!;
function upstairs(){
 const c=game("hall");
 const go=(act:string,id=towerView(c)?.group?.token,text="")=>worldStep(c,{op:"tower_"+act,id,text});
 go("hide");go("listen");go("stairs");go("answer","word",towerView(c)?.phrase);
 c.ext.tasks={history:[{id:"j",offerId:"bounty:001",kind:"bounty",title:"寻物",location:"城外",giver:"掌柜",summary:"寻回",pay:120,currency:"银两",acceptedRound:1,stage:"done",outcome:"paid"}]};
 go("report","j","已经送到");go("audience","j");
 return c;
}
describe("在押者当面询价",()=>{
 it("远处只显示去处，不泄露掌柜姓名，不认自报的场所",()=>{
   const c=game();delete c.ext.townVisit;
   const rows=captiveQuotes(c,"cap");
   expect(rows.map(q=>q.venue).sort()).toEqual(["blackmarket","brothel","rain"]);
   expect(rows.every(q=>!q.buyer&&!q.available&&!q.price&&q.reason)).toBe(true);
   expect(JSON.stringify(rows)).not.toMatch(/九娘|陆九爷|沈照微/);
   expect(()=>settleCaptiveSale(c,{venue:"rain",id:"cap",buyer:"沈照微",price:1660},4,"")).toThrow();
 });
 it("黑市按胆量、势力和知情程度定夺，询价人自己知情不改变出价",()=>{
   const c=game();
   const offer=at(c,"blackmarket");
   expect(offer).toMatchObject({available:true,buyer:"陆九爷",price:1660});
   c.sheets.徐凤年.battleCaptive.witnesses=["阿飞","徐凤年","陆九爷"];
   expect(at(c,"blackmarket")).toEqual(offer);
   c.sheets.陆九爷.personality="胆小谨慎，怕惹祸";
   expect(at(c,"blackmarket")).toMatchObject({available:false,buyer:"陆九爷",price:0});
   expect(captiveOffers(c)).toEqual([]);
   expect(()=>settleCaptiveSale(c,{id:"cap",...offer},4,"")).toThrow();
   c.sheets.陆九爷.personality="胆大逐利";
   expect(at(c,"blackmarket").available).toBe(true);
   c.sheets.徐凤年.battleCaptive.witnesses.push("甲","乙","丙","丁","戊");
   expect(at(c,"blackmarket")).not.toEqual(offer);
   c.sheets.陆九爷.faction="北凉";
   expect(at(c,"blackmarket").available).toBe(false);
 });
 it("旧档出示给徐骁，黑市仍愿意担风险接手，但会压价",()=>{
   const c=game();
   c.ext.npcEvents=[
    {kind:"deed",who:["阿飞","徐凤年"],knownBy:["阿飞","徐凤年"],line:"阿飞以龟甲缚擒住徐凤年，带在身边。"},
    {kind:"witness",who:["阿飞","徐骁"],knownBy:["阿飞","徐骁"],line:"阿飞向徐骁出示「龟甲缚 · 徐凤年」，徐骁看过后把它还给了你。"}
   ];
   expect(at(c,"blackmarket")).toMatchObject({available:true,buyer:"陆九爷",price:1577});
 });
 it("掌柜不在本城或只剩同名角色，不认先前报价",()=>{
   const c=game();
   const q=at(c,"blackmarket");
   c.sheets.陆九爷.location="外地";
   expect(at(c,"blackmarket").buyer).toBe("");
   expect(()=>settleCaptiveSale(c,{...q,id:"cap"},4,"")).toThrow();
   const b=game("hall");
   b.sheets.九娘={name:"九娘",role:"客栈伙计",townVenue:"brothel",city:"落石镇"};
   expect(at(b,"brothel").buyer).toBe("");
 });
 it("花厅掌事可拒高风险者，也能接押普通人。转手、钱款、记忆和旧报价同步清理",()=>{
   const c=game("hall");
   const high=at(c,"brothel");
   expect(high).toMatchObject({buyer:"九娘",available:false,price:0});
   expect(high.reason).toBeTruthy();
   expect(at(c,"rain").buyer).toBe("");
   const card=c.sheets.徐凤年;
   card.role="小贼";card.realm="";
   const offer=at(c,"brothel");
   expect(offer.available).toBe(true);
   expect(()=>settleCaptiveSale(c,{...offer,id:"cap",venue:"rain"},4,"")).toThrow();
   expect(()=>settleCaptiveSale({...c,session:""},{...offer,id:"cap"},4,"")).toThrow();
   card.battleCaptive.quote=offer;
   const receipt=settleCaptiveSale(c,{...offer,id:"cap"},4,"");
   expect(receipt.patch.economy.wallet.amount).toBe(100+offer.price);
   expect(receipt.items.find(x=>x.captiveId)?.owner).toBe("九娘");
   expect(card.battleCaptive.holder).toBe("九娘");
   expect(card.battleCaptive.quote).toBeUndefined();
   expect(card.captiveHistory.at(-1).line).toContain("青楼");
   expect(()=>settleCaptiveSale(c,{...offer,id:"cap"},4,"")).toThrow();
 });
 it("听雨楼真实入内并获准会面才能问楼主。离开本次会面后报价失效",()=>{
   const c=upstairs();
   const q=at(c,"rain");
   expect(q.buyer).toBe("沈照微");
   expect(q.available).toBe(true);
   expect(at(c,"brothel").buyer).toBe("");
   const moved=structuredClone(c);
   moved.sheets.沈照微.city="外地"; expect(at(moved,"rain").buyer).toBe("");
   expect(()=>settleCaptiveSale({...c,session:"其他章节"},{...q,id:"cap"},4,"")).toThrow();
   expect(settleCaptiveSale(c,{...q,id:"cap"},4,"").patch.npcEvents.at(-1)?.line).toContain("听雨楼");
 });
});
