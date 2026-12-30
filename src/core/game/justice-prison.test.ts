import { settlePending } from "./justice-prison";
import {visitView,visitAction} from "./town-visit";
import {mergeExtensions,parseExtensions} from "./session-extensions";
import { describe, it, expect } from "vitest";
import { emptyJusticeState, normalizeJustice, openCase, judgeCase } from "./justice";
import { prisonView, commitSentence, visitPrisoner, tickPrison, planEscape, checkDoor, patrolFor } from "./justice-prison";
import { applyCourtTurn, emptyLitigation } from "./justice-trial";
const sheets={甲:{},乙:{},丁:{},沈捕头:{},吴弓手:{}};
const trial:any={id:"a",origin:"npc_daily",crime:"burglary",plaintiff:{name:"乙"},defendant:{name:"甲"},status:"closed",verdict:"guilty",title:"金库案",evidence:[{kind:"physical",side:"plaintiff",weight:3,text:"失物",source:"差役勘查"}],transcript:[],witnesses:[],defenseScore:0,phase:"open_court"};
const today={day:3,period:5,clockVersion:2 as const};
function demo(){const j=emptyJusticeState();j.litigation!.trials=[structuredClone(trial)];commitSentence(j,trial,3);return normalizeJustice(j)}
describe("卫所与夜巡",()=>{
 it("实判入狱，民事与无罪不入狱；跨日刑满",()=>{
  const j=demo();commitSentence(j,trial,3);
  for(const diff of [{crime:"contract"},{verdict:"acquitted"}])commitSentence(j,{...trial,id:"b",...diff},3);
  expect(prisonView(j,sheets,today).cells.map(c=>c.name)).toEqual(["甲"]);
  expect(prisonView(j,{甲:{dead:true}},today).cells).toHaveLength(0);
  tickPrison(j,300);expect(prisonView(j,sheets,{...today,day:300}).cells).toHaveLength(0)
 });
 it("探望留痕，重复送饭无效，同案提审不能串案",()=>{
  const j=demo();visitPrisoner(j,sheets,today,"a","food","");expect(()=>visitPrisoner(j,sheets,today,"a","food","")).toThrow();
  expect(()=>visitPrisoner(j,sheets,today,"b","talk","说吧")).toThrow();
  expect(normalizeJustice(j).prison?.cells[0].visits.length).toBe(1)
 });
 it("同日同案脱身不可重投，死亡差役不能值班",()=>{
  let j=openCase(emptyJusticeState(),{crime:"burglary",round:1,evidence:[{kind:"physical",weight:4,text:"印"}]}).state;
  j=judgeCase(j,j.cases[0].id,{round:2,defenseScore:0,counterEvidence:0,roll:30}).state;
  planEscape(j,j.cases[0].id,today,"watch",0,0,1);
  expect(()=>planEscape(j,j.cases[0].id,today,"watch",0,0,1)).toThrow();
  expect(patrolFor({patrol_runner:"吴弓手",patrol_captain:"沈捕头"},{...sheets,沈捕头:{dead:true}},today)).toEqual(["吴弓手"])
 });
 it("技巧不足有硬门槛，普通门留险胜机会，失手不能无限摇",()=>{
  expect(()=>checkDoor(0,0,19,20)).toThrow();
  expect(checkDoor(0,0,13,20)).toBe(true);
  expect(()=>checkDoor(8,2,13,20)).toThrow()
 });
 it("不凭发言次数或模型虚构物证翻案",()=>{
  let lit={...emptyLitigation(),trials:[{...trial,status:"hearing",playerRole:"defendant"}]};
  for(let k=0;k<6;k++)lit=applyCourtTurn(lit,"a",{round:1,playerName:"甲",playerInput:"我有一张收条",speeches:[],defenseDelta:3,newEvidence:[{kind:"physical",weight:3,side:"defendant",text:"凭空收条"}]}).litigation;
  expect(lit.trials[0].defenseScore).toBeLessThanOrEqual(1);expect(lit.trials[0].evidence.length).toBe(1)
 })
})
it("未介入的民间案隔日依卷判决，介入过的保留；不重复关押",()=>{
 const j=emptyJusticeState(),sheets={甲:{age:34},乙:{}};
 const pending={...trial,courtDay:2,playerRole:"none",status:"scheduled",verdict:undefined};
 j.litigation!.trials=[pending,{...pending,id:"b",playerRole:"spectator"}];
 settlePending(j,2,1,sheets);expect(j.prison?.cells||[]).toHaveLength(0);
 settlePending(j,3,1,sheets);settlePending(j,4,2,sheets);
 expect(j.litigation!.trials.map(t=>t.status)).toEqual(["closed","scheduled"]);
 expect(prisonView(j,sheets,{day:4,period:1}).cells.map(c=>c.age)).toEqual([34]);
 settlePending(j,30,10,sheets);expect(j.prison!.cells).toHaveLength(0);
});
it("夜访失手被有名有姓的当班人拦下，不能换街消除盘问，投案后只可回卫所",()=>{
 const j=normalizeJustice({career:{seats:{patrol_runner:"巡甲"}}});
 const sheets={我:{skills:["飞檐步法"]},巡甲:{age:32}};
 let ext:any={justice:j,clock:{day:1,period:5,clockVersion:2}};
 const go=(op:string,rest={})=>{const res=visitAction(ext,"我",sheets,{op,...rest},1,0);ext=parseExtensions(mergeExtensions(ext,res.patch));return visitView(ext,"我",sheets)};
 go("enter",{venue:"manor"});const hit=go("sneak");
 expect(hit.watch.guard).toBe("巡甲");
 expect(()=>go("enter",{venue:"market"})).toThrow(/盘问/);
 const held=go("giveUp");expect(held.watch.held).toBe(true);expect(held.v.room).toBe("cell");
 expect(()=>go("enter",{venue:"market"})).toThrow(/收押/);
});
