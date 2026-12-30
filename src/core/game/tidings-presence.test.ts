import {describe,it,expect} from "vitest";
import { brothelSheetsSeed, emptyBrothelState } from "./brothel";
import { visitState } from "./town-visit";
import { towerView } from "./rain-tower";
import { worldStep } from "./rain-world";
import { deal,projectNews,type NewsContext } from "./tidings-trade";
import { heard,originate } from "./tidings-network";
import { advanceTidings,sendOn } from "./tidings-moves";
function hall(){
 const c:NewsContext={session:"tower0session",round:6,items:[],me:"游商",sheets:{...brothelSheetsSeed(),游商:{name:"游商",age:27,status:{stamina:80}}},
  ext:{economy:{wallet:{currency:"银两",amount:130}},places:{current:"落石镇"},clock:{day:3,period:2},
   townVisit:visitState({venue:"brothel",room:"hall"}),brothel:{...emptyBrothelState(),entered:true}}};
 function go(act:string,id=towerView(c)?.group?.token,text=""){worldStep(c,{op:"tower_"+act,id,text});}
 go("hide");go("listen");go("stairs");go("answer","word",towerView(c)?.phrase);
 c.ext.tasks={history:[{id:"j",offerId:"bounty:001",kind:"bounty",title:"寻物",location:"城外",giver:"掌柜",summary:"寻回",pay:120,currency:"银两",acceptedRound:1,stage:"done",outcome:"paid"}]};
 go("report","j","已经送到");go("audience","j");
 c.sheets.沈照微??={name:"沈照微",origin:"rain-inner",rainIdentity:"shenzhaowei",role:"听雨楼楼主",townVenue:"brothel",city:"落石镇",status:{location:"听雨楼·楼主内室"}};
 c.sheets.沈照微.money=80;
 originate(c,{actor:"沈照微",claim:"西边的码头缺上好的药材。",city:"落石镇",place:"花厅",open:true});
 return c;
}
describe("准入、在岗、同城分别核实",()=>{
 it("初始城有本地楼主与账房，已见价签也不能异地交款",()=>{
  const c=hall(),q=projectNews(c,"host").people.find(x=>x.name==="沈照微")!;
  expect(projectNews(c,"host").people.map(x=>x.name)).not.toContain("九娘");
  const fake=structuredClone(c);
  fake.sheets.九娘.role="楼主";
  expect(projectNews(fake,"host").people.map(x=>x.name)).toEqual(["沈照微"]);
  expect(projectNews(c,"broker").people.map(x=>x.name)).toContain("钱算子");
  const b={op:"buy",person:q.id,key:q.offers[0].key};
  const here=structuredClone(c);
  expect(deal(here,b,"host")).toContain("药材");
  expect(here.ext.economy.wallet.amount).toBe(116);
  for(const away of [{location:"松月镇"},{city:"松月镇"},{status:{location:"异城"}},{location:"松月镇",city:"松月镇",status:{location:"松月镇"}},{status:{dead:true}},{unavailable:true},{townVenue:"inn"}]){
    const moved=structuredClone(c);
    Object.assign(moved.sheets.沈照微,away);
    expect(projectNews(moved,"host").people).toEqual([]);
    expect(()=>deal(moved,b,"host")).toThrow();
    expect(moved.ext.economy.wallet.amount).toBe(130);
  }
 });
 it.each(["落石镇","松月镇"])("来过楼里的%s客栈账房和商行副楼主无权接洽",city=>{
  const c=hall();
  for(const [mode,role] of [["broker","客栈账房"],["host","商会副楼主"]] as const) {
    c.sheets.张三={name:"张三",townVenue:"inn",role,rain:{visits:8},location:city,city};
    expect(projectNews(c,mode).people.map(x=>x.name)).not.toContain("张三");
  }
 });
 it("搬运人有此人脉才能把消息送进听雨楼，初始门牌不用手填映射；明确异地后阻断",()=>{
   for(const city of ["落石镇","松月镇"]){
    const c=hall();
    c.sheets.方舟={role:"搬运人",location:"落石镇渡口",relations:{九娘:{level:1}}};
    c.ext.places.parents={"落石镇渡口":"落石镇"};
    c.sheets.九娘.city=city;
    const r=originate(c,{actor:"方舟",claim:"渡口箱子很轻。",city:"落石镇",place:"落石镇渡口",open:true});
    sendOn(c,r,"方舟","九娘");
    expect(heard(r,"九娘")).toBe(false);
    c.ext.clock={day:4,period:0}; advanceTidings(c);
    expect(heard(r,"九娘")).toBe(city==="落石镇");
    expect(heard(r,c.me)).toBe(false);
   }
 });
});
