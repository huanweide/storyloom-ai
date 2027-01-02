import { it, expect } from "vitest";
import { buildGameSystemPrompt } from "./game-prompts";
import { parseExtensions, mergeExtensions } from "./session-extensions";
import { performShadow, shadowView, type ShadowContext } from "./shadow-actions";
import { resolveShadowPlan, stockShadowPlan } from "./shadow-intent";
import { maskAt, stolenRisk } from "./shadow-policy";
import { eventsOf, pendingEventsOf, markEventsConsumed, renderPendingEventsBoard } from "./world-memory";

function market():ShadowContext {
  return {me:"陆遥",place:"西市",sessionId:"test",sagaId:"book",day:1,round:3,skill:1,luck:1,
    sheets:{陆遥:{},宋七:{money:5},方九:{}},present:["宋七","方九"],
    ext:{townBag:{面具:1}},items:["茶饼","玉佩"].map(name=>({name,owner:"宋七",quantity:2,source:"旧物",category:"other",acquiredRound:1}))};
}
function move(c:ShadowContext,op:string,name="",die=20,maskFirst=false){
  return performShadow(c,"宋七",op,shadowView(c,"宋七").token,()=>die,()=>1,{maskFirst,targetItem:name});
}
it("离线自由声明与模型解析只输出选择，其他意图留给原入口",async()=>{
  for(const [text,op] of [["我蒙上面摸他钱袋","cash"],["我拔刀刺他","strike"],["我当众喝他阵","challenge"],["摘下面具","unmask"],["蒙面","mask"],["偷他腰间玉佩","item"]]){
    expect(stockShadowPlan(text,"宋七")?.op).toBe(op);
  }
  expect(stockShadowPlan("我蒙上面摸他钱袋","宋七")?.maskFirst).toBe(true);
  expect(stockShadowPlan("我偷他腰间玉佩","宋七")?.targetItem).toBe("玉佩");
  for (const text of ["我往他酒里下药","我挑拨他去对家","我接悬赏做局","我不偷他的钱袋","我拔刀吓唬他","看看他有没有蒙面"]) {
    expect(stockShadowPlan(text,"宋七")).toBeNull();
  }
  const a=await resolveShadowPlan("取走宋七的玉佩","宋七",async()=>({op:"item",targetItem:"玉佩",money:100}));
  expect(a).toMatchObject({stock:false,plan:{op:"item",targetItem:"玉佩"}});
  expect(a.plan).not.toHaveProperty("money");
  const b=await resolveShadowPlan("我拔刀刺他","宋七",async()=>{throw Error("offline")});
  expect(b).toMatchObject({stock:true,plan:{op:"strike"}});
});
it("蒙面加偷佩，按指定物取一件，记失物与赃物，归还才清标记",()=>{
  const c=market();
  move(c,"item","玉佩",20,true);
  const item=c.items.find(i=>i.owner==="陆遥")!;
  expect(item).toMatchObject({name:"玉佩",source:"stolen",origin:{owner:"宋七",kind:"stolen"}});
  expect(c.items[0].quantity).toBe(2);
  expect(stolenRisk(item,"pawn").risk).toBeGreaterThan(stolenRisk(item,"blackmarket").risk);
  expect(stolenRisk(item,"auction").priceRate).toBeLessThan(1);
  expect(stolenRisk({source:"窃自宋七"},"auction").risk).toBeGreaterThan(0);
  expect(c.ext.justice.masked).toBe(true);
  move(c,"return");
  expect(stolenRisk(item,"pawn").risk).toBe(0);
});
it("不可取的指定物不换货，提示可及物，今日次数已用",()=>{
  const c=market();
  c.items[1].bound="宋七";
  const result=move(c,"item","玉佩");
  expect(result.line).toMatch(/玉佩.*茶饼/);
  expect(c.items).toHaveLength(2);
  expect(c.ext.justice.cases).toHaveLength(0);
  expect(()=>move(c,"cash")).toThrow(/警觉|提防/);
});
it("统一事件经真实序列化进入主提示词，消费后消失，旁观者无失物信息",()=>{
  const c=market();
  move(c,"cash","",20,true);
  move(c,"unmask");
  const events=parseExtensions(mergeExtensions({},c.ext)).npcEvents!;
  expect(eventsOf(events,"方九")).toEqual([]);
  expect(eventsOf(events,"宋七")[0].line).not.toContain("陆遥");
  expect(events.map(e=>e.action)).toEqual(["蒙面","偷窃","摘面"]);
  for(const e of events) {
    expect(e).toMatchObject({source:"shadow",turnId:null,target:expect.any(String),outcome:expect.any(String),
      effects:{stateNote:expect.any(String)},reaction:{npcBody:expect.any(String)}});
  }
  const pendingEventsBoard=renderPendingEventsBoard(events);
  const prompt=buildGameSystemPrompt({bookName:"市集",chapterTitle:"旧街",outline:null,existingContent:null,
    characters:[],worldLore:[],previousTurns:[],entities:[],items:[],currentRound:3,totalWords:0,maxWords:4000,plotProgress:0,pendingEventsBoard});
  expect(prompt).toContain("蒙面");
  expect(prompt).toContain("少了5灵石");
  expect(prompt).toContain("摘面");
  const consumed=markEventsConsumed(events,pendingEventsOf(events).map(e=>e.id),4);
  expect(renderPendingEventsBoard(consumed.events)).toBe("");
});
it("失手掉面具和行刺喝阵分别留下可消费的证词",()=>{
  const c=market();
  move(c,"mask");
  move(c,"cash","",1);
  expect(pendingEventsOf(c.ext.npcEvents).map(e=>e.action)).toContain("掉面具");
  for(const op of ["strike","challenge"]){
    const a=market();
    move(a,op);
    const testimony=eventsOf(a.ext.npcEvents,"宋七").filter(e=>e.source==="shadow"&&e.target==="宋七");
    expect(testimony).toHaveLength(1);
    expect(testimony[0]).toMatchObject({turnId:null,action:op==="strike"?"行刺":"喝阵"});
  }
});
it("花厅可进，暗巷更警惕，私室和顶层需摘面",()=>{
  expect(maskAt("花厅",true).blocked).toBe(false);
  expect(maskAt("后门暗巷",true).alert).toBeGreaterThan(0);
  for(const site of ["雅间","浴房","花阁","顶层"]) {
    expect(maskAt(site,true).blocked).toBe(true);
    expect(maskAt(site,false).blocked).toBe(false);
  }
});
