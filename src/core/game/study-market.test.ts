import {it,expect} from "vitest";
import {workStep} from "./study-craft";
import {auctionStep,auctionView,type AuctionContext} from "./rain-auction-game";
import {parseExtensions,mergeExtensions} from "./session-extensions";
import {visitState} from "./town-visit";
import {towerStep} from "./rain-tower";
import {brothelSheetsSeed,emptyBrothelState} from "./brothel";
import {purse} from "./trade-wallet";
import {routeDeclaration} from "./world-command";
import {transferable,citizen} from "./caravan-exchange";

function prepared(){
 const c:AuctionContext={
  me:"陆云",session:"s01",round:4,sheets:{...brothelSheetsSeed(),
    陆云:{isPlayer:true,age:25,name:"陆云",abilities:["锻造","裁衣"],status:{stamina:90},rainCareer:{tower:{sponsor:"九娘"}}},
    陆掌柜:{name:"陆掌柜",role:"掌柜",city:"落石镇",money:500}},
  ext:{clock:{day:3,period:2,clockVersion:2},townVisit:visitState({venue:"brothel",room:"hall"}),
    brothel:{...emptyBrothelState(),entered:true},economy:{wallet:{currency:"文",amount:400}}},
  items:[{name:"铁料",category:"material",owner:"主角",source:"市集",quantity:1,acquiredRound:1}]};
 towerStep(c,{op:"tower_stairs"});
 towerStep(c,{op:"tower_answer",id:"sponsor"});
 workStep({...c,place:"铁匠铺"},{name:"柳叶飞刀",action:"make",kind:"metal"},"",[]);
 return c;
}
function send(c:AuctionContext,text:string){auctionStep(c,{op:"declare",text})}
it("自制兵刃可以入当、赎回原件、竞价交割，双方钱物守恒",()=>{
 const c=prepared();
 const weapon=c.items.find(x=>x.craft)!;
 expect(weapon.craft?.id).toMatch(/^wf:study:/);
 expect(auctionView(c).goods.some(i=>i.name===weapon.name)).toBe(true);
 expect(routeDeclaration("拍卖「柳叶飞刀」",c.me,[])?.type).toBe("market");
 const before=Object.keys(c.sheets).reduce((s,n)=>s+(purse(c,n)||0),0);
 send(c,"把柳叶飞刀押在柜上，活当三天");
 expect(auctionView(c).quote).toBeTruthy();
 expect(purse(c,c.me)).toBe(400);
 send(c,"成交");
 expect(weapon.owner).toMatch(/^柜存#/);
 c.ext=parseExtensions(JSON.parse(JSON.stringify(mergeExtensions({},c.ext)))) as typeof c.ext;
 send(c,"赎回柳叶飞刀");
 expect(weapon.owner).toBe("陆云");
 const v=auctionView(c);
 auctionStep(c,{op:"consign",key:v.goods.find(i=>i.name===weapon.name)!.key,reserve:12});
 auctionStep(c,{op:"call"});
 const receipt=auctionView(c).ledger[0];
 expect(receipt.price).toBeGreaterThanOrEqual(12);
 expect(weapon.owner).not.toBe(c.me);
 expect(c.items.filter(x=>x.craft?.id===weapon.craft!.id)).toHaveLength(1);
 expect(c.items.some(x=>x.name==="铁料")).toBe(false);
 expect(Object.keys(c.sheets).reduce((s,n)=>s+(purse(c,n)||0),0)).toBe(before);
});
it("同名成品不可代选，伪造工件编号不能出售",()=>{
 const c=prepared();
 const row=c.items.find(x=>x.craft)!;
 const copy=structuredClone(row);
 copy.craft!.id="wf:study:s01:3";
 expect(transferable({rev:0,areas:[]},{...c,items:[copy]},citizen(c,c.me),copy)).toBe(false);
 Object.assign(copy,{studyPiece:{id:"wf:study:s01:3",kind:"metal",grade:"精制",detail:"薄刃"}});
 c.items.push(copy);
 send(c,"抵押柳叶飞刀");
 expect(auctionView(c).quote).toBeFalsy();
 expect(auctionView(c).lines.at(-1)).toContain("同名");
 send(c,"抵押柳叶飞刀〔wf:study:s01:3〕");
 send(c,"成交");
 expect(copy.owner).toMatch(/^柜存/);
 expect(row.owner).toBe("陆云");
});
it("没有实际柜台时不能用一句话结出拍款",()=>{
 const c=prepared();
 const round={...c,place:"荒山"};
 const item=c.items[0];
 const balance=purse(c,c.me);
 expect(workStep(round,{name:item.name,action:"auction"},"已经拍掉",[]).outcome).not.toBe("sold");
 expect(c.items.includes(item)).toBe(true);
 expect(purse(c,c.me)).toBe(balance);
});
it("同名当票要明确哪一张，选第二张只交还第二把刀，过期序号不能回退到第一张",()=>{
 const c=prepared();
 const first=c.items.find(x=>x.craft)!;
 const second=structuredClone(first);
 second.craft!.id=second.studyPiece!.id="wf:study:s01:5";
 c.items.push(second);
 send(c,"抵押柳叶飞刀〔第1件〕");send(c,"成交");
 send(c,"抵押柳叶飞刀");send(c,"成交");
 expect(auctionView(c).pawns).toHaveLength(2);
 const before=purse(c,c.me);
 send(c,"赎回柳叶飞刀");
 expect(auctionView(c).pawns).toHaveLength(2);
 expect(purse(c,c.me)).toBe(before);
 send(c,"赎回柳叶飞刀〔第2张〕");
 expect(first.owner).toMatch(/^柜存/);
 expect(second.owner).toBe(c.me);
 const balance=purse(c,c.me);
 send(c,"赎回柳叶飞刀〔第2张〕");
 expect(auctionView(c).pawns).toHaveLength(1);
 expect(purse(c,c.me)).toBe(balance);
 send(c,"赎回柳叶飞刀");
 expect(auctionView(c).pawns).toHaveLength(0);
});
it("手作序号只在本人同名手作中数，不能把同名外购的刀押掉",()=>{
 const c=prepared();
 const first=c.items.find(x=>x.craft)!;
 const bought={name:first.name,category:"equipment" as const,quantity:1,source:"自购",owner:c.me,acquiredRound:1};
 const second=structuredClone(first);
 second.craft!.id=second.studyPiece!.id="wf:study:s01:5";
 c.items.unshift(bought); c.items.push(second);
 send(c,"抵押「柳叶飞刀」〔手作第2件〕");
 expect(auctionView(c).quote).toBeTruthy();
 send(c,"成交");
 expect([bought.owner,first.owner]).toEqual([c.me,c.me]);
 expect(second.owner).toMatch(/^柜存/);
});
