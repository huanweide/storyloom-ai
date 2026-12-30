// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { normalizeTrainingState } from "@/core/game/training-buttons";
import { DungeonPanel } from "./DungeonPanel";

vi.mock("./Doll3D",()=>({
  STRIKE_SPOT_OPTIONS:[{id:"auto",label:"自由"},{id:"back",label:"背"}],
  Doll3D:({freeHand,onImpact,reactionPulse,pose,attire}:React.ComponentProps<typeof import("./Doll3D").Doll3D>)=>
    <div data-testid="model" data-pulse={reactionPulse} data-pose={pose} data-marks={(attire?.marks?.[0] as {count?:number}|undefined)?.count??0}>
      {freeHand && ["head","back","chest"].map((spot,i)=><button key={spot} data-hit={spot}
        onClick={()=>onImpact?.("hand",{spot,count:i+9,point:[0,1,.1]})}>{spot}</button>)}
    </div>
}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.useRealTimers()});
const tick=async(ms=400)=>{await act(async()=>{await vi.advanceTimersByTimeAsync(ms)})};
type Post={name:string;act:string;buttonId?:string;text?:string;revision:number;requestId:string;impacts?:{spot:string}[]};
async function setup(opts:{lostReply?:boolean;staged?:boolean;age?:number;away?:boolean;pending?:boolean;road?:boolean;willing?:boolean;fainted?:boolean;delay?:Promise<void>;fail?:boolean}={}){
  const common={age:31,gender:"female",axes:{affection:40,trust:38,desire:0,fear:0},training:normalizeTrainingState({health:90,stamina:90}),
    search:{level:"none",by:[]},binding:"none",upkeep:{food:1,coins:1},pressure:0,attire:{pose:"stand",marks:[],restraints:[]}};
  const self={...common,name:"甲",isSelf:true},prisoners=["乙","丙"].map(name=>({...structuredClone(common),name,age:opts.age??common.age,canStage:!opts.away,pending:opts.pending?{id:"waiting"}:null,recordedWillingness:opts.willing??true,
    training:{...common.training,fainted:!!opts.fainted}}));
  const people=prisoners.map(({name})=>({name,phase:"cell",revision:5,turns:[],clues:[],seen:[],standing:0}));
  const entry={ok:true,me:self.name,self,prisoners,world:{people,standing:0,onRoad:opts.road},round:1,attitude:{enforcementAttention:0},
    upkeep:{records:[]},wallet:{amount:10,currency:"钱"},enforcement:{}};
  const posts:Post[]=[];
  const settled:Record<string,number>={乙:0,丙:0};
  vi.stubGlobal("fetch",vi.fn(async (_url:string,init?:RequestInit)=>{
    if(!init?.body)return {ok:true,json:async()=>structuredClone(entry)};
    const body:Post=JSON.parse(String(init.body));
    posts.push(body);
    await opts.delay;
    if(opts.fail)throw Error("断线");
    const who=people.find(p=>p.name===body.name)!;
    if(body.revision!==who.revision)return {ok:false,status:409,json:async()=>({ok:false,error:"现场已变化"})};
    if(body.impacts){
      settled[body.name]+=body.impacts.length;
      const prisoner=prisoners.find(p=>p.name===body.name)!;
      Object.assign(prisoner.attire,{marks:[{kind:"掌印",part:"背",label:"掌印·背",at:1,count:settled[body.name]}]});
    }
    const actions=body.impacts?.map(i=>i.spot==="head"?"slap":"spank")??(body.buttonId?[body.buttonId]:body.text==="跪下"?["kneel"]:[]);
    const last=actions.at(-1);
    if(last==="stand"||last==="kneel")prisoners.find(p=>p.name===body.name)!.attire={...common.attire,pose:last};
    const revision=++who.revision;
    if(opts.lostReply&&posts.length===1)throw Error("回包断线");
    const reply=opts.staged?["第一段","第二段","第三段"].slice(settled[body.name]-actions.length,settled[body.name]).join("\n"):last?"应答·"+body.name:"交谈";
    return {ok:true,json:async()=>({ok:true,prisoners,self,revision,reply,
      pulse:last==="slap"?"hit":last==="spank"?"spank":"none",discipline:last?{actions,replies:reply.split("\n")}:undefined})};
  }));
  const ui=render(<DungeonPanel sessionId="test-only" initialTarget="乙" onClose={()=>{}}/>);
  const model=await ui.findByTestId("model");
  HTMLElement.prototype.scrollTo=vi.fn();
  vi.useFakeTimers();
  const el=(sel:string)=>ui.container.querySelector<HTMLButtonElement>(sel)!;
  const click=(sel:string)=>fireEvent.click(el(sel));
  const hand=()=>click("[data-free-hand]");
  const hit=(spot="head")=>click("[data-hit="+spot+"]");
  const change=()=>fireEvent.change(ui.getByLabelText("切换当前角色"),{target:{value:"丙"}});
  const chat=(text:string)=>{
    fireEvent.change(el(".dg-chat-input textarea"),{target:{value:text}});
    click(".dg-chat-send");
  };
  return {ui,posts,model,el,click,hand,hit,change,chat,settled};
}
it("首击即发，后续连点合并回应，忽略模型累计次数，回包不再播放第二次",async()=>{
  const {hand,hit,posts,model,el}=await setup();
  hand();hit();hit("back");hit("chest");
  await tick();
  expect(posts.map(p=>[p.act,p.name,p.revision])).toEqual([["discipline","乙",5],["discipline","乙",6]]);
  expect(posts.flatMap(p=>p.impacts)).toEqual([{spot:"head",point:[0,1,.1]},{spot:"back",point:[0,1,.1]}]);
  expect(model.dataset.pulse).toBe("none");
  expect(el(".dg-feedback")?.textContent).toContain("应答·乙");
  expect(el("[data-discipline-echo]")?.textContent).toContain("应答·乙");
});
it.each(["切人","卸载"])("%s保留已播放的每一击",async(mode)=>{
  const {hand,hit,posts,change,ui}=await setup();
  hand();hit();
  expect(posts.map(p=>p.name)).toEqual(["乙"]);
  hit("back");hit();
  if(mode==="切人")change();else ui.unmount();
  await tick();expect(posts.flatMap(p=>p.impacts?.map(i=>[p.name,i.spot]))).toEqual([["乙","head"],["乙","back"],["乙","head"]]);
});
it("在途请求属于原人，不把旧回应写到新角色",async()=>{
  let release!:()=>void;
  const {hand,hit,posts,change,ui}=await setup({delay:new Promise(r=>release=r)});
  hand();hit();await tick();expect(posts).toHaveLength(1);
  hit();change();release();await tick();
  expect(posts.map(p=>p.name)).toEqual(["乙","乙"]);
  expect(ui.container.textContent).not.toContain("应答·乙");
});
it("失败不补发、不留下虚假人物卡反馈",async()=>{
  const {hand,hit,posts,ui}=await setup({fail:true});
  hand();hit();await tick(1500);
  expect(posts.map(p=>p.act)).toEqual(["discipline"]);
  expect(ui.container.textContent).not.toContain("掌印·头面");
  expect(ui.container.textContent).toContain("落掌未能确认");
});
it("每批至多 12 下，按返回版本串行发送",async()=>{
  const {hand,hit,posts}=await setup();
  hand();for(let i=0;i<13;i++)hit();await tick(1000);
  expect(posts.map(p=>[p.impacts?.length,p.revision])).toEqual([[1,5],[12,6]]);
  expect(new Set(posts.map(p=>p.requestId)).size).toBe(2);
});
it("手动操作接文字，顺序结算，一句命令只发 chat 一次",async()=>{
  const {hand,hit,posts,chat,model,el}=await setup();
  hand();hit();chat("跪下");await tick();
  expect(posts.map(p=>[p.act,p.revision])).toEqual([["discipline",5],["chat",6]]);
  expect(model.dataset.pose).toBe("kneel");
  expect(el(".dg-feedback").textContent).toContain("罚跪");
});
it.each(["别打耳光","要跪下吗？","她说：站好"])("保留普通对话 %s",async text=>{
  const {chat,posts,model}=await setup();
  chat(text);await tick();
  expect(posts.map(p=>[p.act,p.text])).toEqual([["chat",text]]);
  expect(model.dataset.pulse).toBe("none");
});
it("昏迷无法动手，且不再显示成人确认勾选框",async()=>{
  const {el,ui}=await setup({fainted:true});
  expect(el("[data-free-hand]")?.disabled??true).toBe(true);
  expect(ui.container.querySelector("[data-adult-consent]")).toBeNull();
});
it.each([["slap","hit","stand"],["spank","spank","stand"],["kneel","none","kneel"],["stand","none","stand"]])("惩罚按钮 %s 只走一次 train，显示对应动作",async(id,pulse,pose)=>{
  const {click,posts,model,el}=await setup();
  click("[data-qtab=punish]");
  const select=el("select:has(option[value=kneel_forward])");
  if(select)fireEvent.change(select,{target:{value:"kneel_forward"}});
  click("[data-act="+id+"]");await tick();
  expect(posts.map(p=>[p.act,p.buttonId])).toEqual([["train",id]]);
  expect([model.dataset.pulse,model.dataset.pose]).toEqual([pulse,pose]);
  if(select)expect(select.value).toBe("");
});
it("场景输入框的明确命令不再走剧情或掷骰",async()=>{
  const {ui,posts}=await setup();
  const input=ui.getByPlaceholderText("对乙承接上文直接推演…");
  fireEvent.change(input,{target:{value:"跪下"}});
  fireEvent.submit(input.closest("form")!);await tick();
  expect(posts.map(p=>[p.act,p.text])).toEqual([["chat","跪下"]]);
  expect(vi.mocked(fetch).mock.calls.filter(([url])=>/game\/(action|roll)/.test(String(url)))).toHaveLength(0);
});
it("不同部位分别偏头和收肩，未开放部位不播放",async()=>{
  const {disciplineImpact,disciplineRecoil}=await import("./use-doll-marks");
  expect(disciplineImpact("head")).toBe("hit");
  expect(disciplineImpact("back")).toBe("spank");
  expect(disciplineImpact("chest")).toBeNull();
  expect(disciplineRecoil("hit",.08).yaw).toBeGreaterThan(10);
  expect(disciplineRecoil("spank",.08).yaw).toBe(0);
  expect(disciplineRecoil("spank",.08).lean).toBeGreaterThan(4);
  expect(disciplineRecoil("hit",.9)).toEqual({yaw:0,lean:0});
});
it("纪律按钮不附带也不清空未提交的提问",async()=>{
  const {ui,click,posts}=await setup();
  click("[data-qtab=punish]");
  const input=ui.getByLabelText("随动作提问") as HTMLTextAreaElement;
  fireEvent.change(input,{target:{value:"证人是谁？"}});
  click("[data-act=stand]");await tick();
  expect(posts[0]).not.toHaveProperty("question");
  expect(input.value).toBe("证人是谁？");
});
it("同名目标切换存档后，未提交的落点和文字不串档",async()=>{
  const {ui,el,hand,hit,posts}=await setup();
  hand();hit();
  fireEvent.change(el(".dg-chat-input textarea"),{target:{value:"不要动"}});
  ui.rerender(<DungeonPanel sessionId="new-session" initialTarget="乙" onClose={()=>{}}/>);
  await tick();
  expect(posts).toMatchObject([{name:"乙",sessionId:"test-only"}]);
  expect(el(".dg-chat-input textarea").value).toBe("");
});
it("手动操作与对话连续完成后，保留模型节点，未确认的动作不重发",async()=>{
  const {ui,hand,hit,posts,model,chat}=await setup();
  hand();hit("back");await tick();hit();await tick();chat("不要打");await tick();
  expect(ui.getByTestId("model")).toBe(model);
  expect(posts.map(p=>[p.act,p.revision])).toEqual([["discipline",5],["discipline",6],["chat",7]]);
});
it("离开又回原角色，不显示离开前的延迟反馈",async()=>{
  let release!:()=>void;
  const {ui,hand,hit,change,posts}=await setup({delay:new Promise(r=>release=r)});
  hand();hit();await tick();change();
  fireEvent.change(ui.getByLabelText("切换当前角色"),{target:{value:"乙"}});
  release();await tick();
  expect(posts).toHaveLength(1);
  expect(ui.container.textContent).not.toContain("应答·乙");
});
it("快速切人，回到原目标后继续点，不复用过期版本",async()=>{
  let release!:()=>void;
  const {ui,hand,hit,change,posts,settled}=await setup({delay:new Promise(r=>release=r)});
  hand();hit();hit("back");change();hand();hit();hit();
  fireEvent.change(ui.getByLabelText("切换当前角色"),{target:{value:"乙"}});
  hand();hit();release();await tick(800);
  expect(settled).toEqual({乙:3,丙:2});
  expect(ui.container.textContent).not.toContain("应答·丙");
  hit();await tick();
  expect(settled).toEqual({乙:4,丙:2});
  expect(posts.map(p=>p.requestId)).toEqual([...new Set(posts.map(p=>p.requestId))]);
  expect(posts.at(-1)?.revision).toBe(5+posts.slice(0,-1).filter(p=>p.name==="乙").length);
});
it("关闭再开时旧回包未到，仍按原对象串行完成，刷新状态后可以继续点",async()=>{
  let release!:()=>void;
  const {ui,hand,hit,posts,settled}=await setup({delay:new Promise(r=>release=r)});
  hand();hit();hit("back");ui.unmount();
  const other=render(<DungeonPanel sessionId="test-only" initialTarget="乙" onClose={()=>{}}/>);
  await tick(0);
  const click=(selector:string)=>fireEvent.click(other.container.querySelector(selector)!);
  click("[data-free-hand]");click("[data-hit=back]");
  release();await tick(1000);
  expect(settled.乙).toBe(3);
  expect(other.getByTestId("model").dataset.marks).toBe("3");
  click("[data-hit=head]");await tick();
  expect(settled.乙).toBe(4);
  expect(posts.map(p=>p.revision)).toEqual(posts.map((_,i)=>5+i));
});
it("先切人再收到旧回包，选回后看到实际痕迹并按最新版本提交",async()=>{
  let release!:()=>void;
  const {ui,hand,hit,posts,change,settled}=await setup({delay:new Promise(r=>release=r)});
  hand();hit();change();release();await tick();
  expect(ui.getByTestId("model").dataset.marks).toBe("0");
  expect(ui.container.textContent).not.toContain("应答·乙");
  fireEvent.change(ui.getByLabelText("切换当前角色"),{target:{value:"乙"}});
  expect(ui.getByTestId("model").dataset.marks).toBe("1");
  hand();hit();await tick();
  expect(posts.map(p=>p.revision)).toEqual([5,6]);
  expect(settled.乙).toBe(2);
});
it("首击已确认、合并回应前切人，原目标下次打开仍有实际痕迹",async()=>{
  const {ui,hand,hit,change,posts}=await setup();
  hand();hit();await tick(50);change();await tick();
  fireEvent.change(ui.getByLabelText("切换当前角色"),{target:{value:"乙"}});
  expect(ui.getByTestId("model").dataset.marks).toBe("1");
  hand();hit();await tick();
  expect(posts.map(p=>p.revision)).toEqual([5,6]);
});
it("首击立即生效，后续两击共用一个回应，保留三段递进",async()=>{
  const {hand,hit,el,posts,settled}=await setup({staged:true});
  hand();hit();await tick(50);
  expect(settled.乙).toBe(1);
  hit();hit();await tick(60);
  expect(el("[data-discipline-echo]")).toBeNull();
  await tick(300);
  expect(posts.map(p=>p.impacts?.length)).toEqual([1,2]);
  expect(el("[data-discipline-echo]").textContent).toMatch(/第一段\s*第二段\s*第三段/);
});
it("服务端已落库但回包断线，重读实际结果并提示，不能自动再次扣账",async()=>{
  const {hand,hit,ui,posts,settled,model}=await setup({lostReply:true});
  hand();hit();await tick(600);
  expect(settled.乙).toBe(1);
  expect(ui.container.textContent).toContain("落掌未能确认");
  expect(model.dataset.marks).toBe("1");
  hand();hit();await tick();
  expect(posts.map(p=>p.revision)).toEqual([5,6]);
  expect(settled.乙).toBe(2);
});
it("文字提交受输入法和重复回车保护",async()=>{
  const {el,posts}=await setup();
  const field=el(".dg-chat-input textarea");
  fireEvent.change(field,{target:{value:"跪下"}});
  fireEvent.keyDown(field,{key:"Enter",isComposing:true});fireEvent.keyDown(field,{key:"Enter",repeat:true});
  await tick();expect(posts).toEqual([]);
  fireEvent.keyDown(field,{key:"Enter"});await tick();expect(posts).toHaveLength(1);
});
it.each([{age:17},{away:true},{pending:true},{road:true}])("状态限制在手动、按钮和文字入口一致 %o",async opts=>{
  const {el,posts,click,chat}=await setup(opts);
  expect(el("[data-free-hand]").disabled).toBe(true);
  chat("跪下");await tick();
  expect(posts).toEqual([]);
  click("[data-qtab=punish]");
  expect(el("[data-act=kneel]")).toBeNull();
});
it("头面锁定只属于手掌工具，切换工具后失效",async()=>{
  const {ui,hand,click}=await setup();
  const select=ui.getByLabelText("命中部位") as HTMLSelectElement;
  hand();
  expect(select.querySelector("[value=head]")).toBeTruthy();
  fireEvent.change(select,{target:{value:"head"}});
  click("[data-free-whip]");
  expect(select.querySelector("[value=head]")).toBeNull();
  expect(select.value).toBe("auto");
});
