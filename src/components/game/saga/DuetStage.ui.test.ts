// @vitest-environment jsdom
import { createElement } from "react";
import { afterEach,beforeEach,expect,it,vi } from "vitest";
import { cleanup,fireEvent,render,act } from "@testing-library/react";
import { DuetStage, type DuetStageProps } from "./DuetStage";
import { RainTableActions } from "./RainTableActions";
import { ActionStage3D } from "./ActionStage3D";
const first={name:"青禾",age:26,gender:"female" as const};
const second={name:"松柏",age:28,gender:"male" as const};
const props:DuetStageProps={first,second,agreed:true,action:"anal"};
const head={ok:true,headers:new Headers({"content-type":"text/html"}),json:async()=>({})};
beforeEach(()=>{
 HTMLDialogElement.prototype.showModal=function(){this.open=true};
 HTMLDialogElement.prototype.close=function(){this.open=false};
 vi.stubGlobal("fetch",vi.fn(async()=>head));
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.useRealTimers()});
it("只响应当前沙盒的请求，首帧才结束加载，退出还焦点，换人销毁",async()=>{
 const ui=render(createElement(DuetStage,props));
 const enter=()=>fireEvent.click(ui.getByTestId("duet-open"));
 expect(fetch).not.toHaveBeenCalled();
 enter();
 const frame=await ui.findByTitle("双人演出舞台") as HTMLIFrameElement;
 expect(frame.src).toContain("shot=2");
 expect(frame.src).toContain("action=anal");
 const send=vi.spyOn(frame.contentWindow!,"postMessage");
 const message=(name:string,source:Window=frame.contentWindow!,origin="null")=>fireEvent(window,new MessageEvent("message",{source,origin,data:"duet-v47:"+name}));
 message("request",window);message("request",frame.contentWindow!,"http://wrong.example");
 expect(send).toHaveBeenCalledTimes(0);
 message("request");message("request");
 expect(send).toHaveBeenCalledTimes(1);
 expect(send.mock.calls[0][0]).toEqual({type:"duet-v47:init",action:"anal",first:{gender:"female"},second:{gender:"male"}});
 message("ready",window);
 expect(ui.getByRole("status")).toBeTruthy();
 message("ready");
 expect(ui.queryByRole("status")).toBeNull();
 message("close");
 expect(send).toHaveBeenLastCalledWith("duet-v47:dispose","*");
 message("disposed",window);
 expect(ui.container.querySelector("iframe")).toBeTruthy();
 message("disposed");
 expect(ui.container.querySelector("iframe")).toBeNull();
 expect(document.activeElement).toBe(ui.getByTestId("duet-open"));
 enter();await ui.findByTitle("双人演出舞台");
 ui.rerender(createElement(DuetStage,{...props,second:{...second,name:"甲"}}));
 expect(ui.container.querySelector("iframe")).toBeNull();
 enter();await ui.findByTitle("双人演出舞台");
 ui.rerender(createElement(DuetStage,{...props,agreed:false}));
 expect(ui.queryByTestId("duet-controls")).toBeNull();
 expect(ui.container.querySelector("iframe")).toBeNull();
});
it("资源缺失可以重试，加载途中退出不会因迟到响应重新打开",async()=>{
 const network=vi.fn().mockResolvedValueOnce({ok:false}).mockResolvedValueOnce(head);
 vi.stubGlobal("fetch",network);
 const ui=render(createElement(DuetStage,props));
 fireEvent.click(ui.getByTestId("duet-open"));
 expect(await ui.findByRole("alert")).toBeTruthy();
 expect(ui.container.querySelector("iframe")).toBeNull();
 fireEvent.click(ui.getByText("重新载入"));
 const frame=await ui.findByTitle("双人演出舞台") as HTMLIFrameElement;
 fireEvent(window,new MessageEvent("message",{origin:"null",source:frame.contentWindow,data:"duet-v47:error"}));
 expect(ui.getByRole("alert")).toBeTruthy();
 let finish!:(v:unknown)=>void;
 network.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
 fireEvent.click(ui.getByText("重新载入"));
 fireEvent.click(ui.getByTestId("duet-close"));
 await act(async()=>finish(head));
 expect(ui.container.querySelector("iframe")).toBeNull();
 expect(ui.container.querySelector("dialog[open]")).toBeNull();
});
it("默认演出视窗不推断资格，仅显式提供两人条件后才有选择器",()=>{
 const ui=render(createElement(ActionStage3D,{actionSlot:"titjob"}));
 expect(ui.queryByTestId("duet-open")).toBeNull();
 ui.rerender(createElement(ActionStage3D,{actionSlot:"titjob",duetPair:{first,second,agreed:true}}));
 expect((ui.getByLabelText("选择双人演出") as HTMLSelectElement).value).toBe("5");
});
it.each([[true,false,true,19,true,false],[false,true,true,22,true,false],[false,false,false,20,true,false],
 [false,false,true,17,true,false],[false,false,true,22,false,false],[false,false,true,18,true,true]])
 ("正式青楼入口按席位与角色判定 %s/%s/%s/%i/%s",async(only,art,canClose,age,agreed,allow)=>{
 const ui=render(createElement(RainTableActions,{busy:false,button:()=>null,v:{
   actor:first,moves:[],seat:{...second,age,only,art,canClose,agreed,last:"deepthroat",lines:[],seen:[],ends:[],closeness:75},
 }}));
 const show=ui.queryByText("演出视窗");if(show)fireEvent.click(show);
 expect(Boolean(ui.queryByTestId("duet-open"))).toBe(allow);
 if(allow){
  const picker=ui.getByLabelText("选择双人演出") as HTMLSelectElement;
  expect(picker.value).toBe("6");expect(picker.length).toBe(12);
  fireEvent.click(ui.getByTestId("duet-open"));
  expect((await ui.findByTitle("双人演出舞台") as HTMLIFrameElement).src).toContain("action=deepthroat");
 }
});
it("体验台只在雅间私席和地牢双人演出显示入口，切到清席卸载",async()=>{
 const {default:Page}=await import("@/app/_action-studio/page");
 const ui=render(createElement(Page));
 const click=(s:string)=>fireEvent.click(ui.container.querySelector(s)!);
 expect(ui.getByTestId("duet-open")).toBeTruthy();
 fireEvent.click(ui.getByText("席间行令"));
 expect(ui.queryByTestId("duet-open")).toBeNull();
 for(const id of ["shen","baiheng"]){
  click('[data-guest-btn="'+id+'"]');expect(ui.queryByTestId("duet-open")).toBeNull();
 }
 click('[data-guest-btn=xie]');expect(ui.getByTestId("duet-open")).toBeTruthy();
 click('[data-tab-btn=dungeon]');expect(ui.getByTestId("duet-open")).toBeTruthy();
});

vi.mock("./Doll3D",()=>({Doll3D:()=>createElement("span",{"data-testid":"legacy-doll"}),STRIKE_SPOT_OPTIONS:[]}));
it.each([[true,19,false,true],[false,19,false,true],[true,17,false,false],[true,28,true,false]])("地牢真人物条件 %s/%i/%s 控制两个视窗，原人偶可恢复",async(willing,age,fainted,allowed)=>{
 const {DungeonPanel}=await import("./DungeonPanel");
 const {normalizeTrainingState}=await import("@/core/game/training-buttons");
 const common={age:29,axes:{affection:40,trust:38,desire:0,fear:0},training:normalizeTrainingState({health:90,stamina:90}),search:{level:"none",by:[]},binding:"none",upkeep:{food:1,coins:1},pressure:0};
 const entry={ok:true,me:first.name,self:{...common,...first,isSelf:true},prisoners:[{...common,...second,age,training:{...common.training,fainted},recordedWillingness:willing}],round:1,attitude:{enforcementAttention:0},upkeep:{records:[]},wallet:{amount:10,currency:"钱"},enforcement:{}};
 const requests=vi.fn(async(url:string,options:RequestInit={})=>({...head,json:async()=>url.startsWith("/api/game/world/dungeon?")?entry:{}}));
 vi.stubGlobal("fetch",requests);
 const ui=render(createElement(DungeonPanel,{sessionId:"test-only",initialTarget:second.name,onClose:()=>{}}));
 await ui.findByTestId("legacy-doll");
 const toggle=ui.container.querySelector<HTMLButtonElement>("[data-stage-mode=theater]")!;
 fireEvent.click(toggle);
 expect(Boolean(ui.queryByTestId("duet-open"))).toBe(allowed);
 expect(Boolean(ui.queryByTestId("mirror-open"))).toBe(allowed);
 if(allowed){
   const menu=ui.getByLabelText("选择双人演出") as HTMLSelectElement;
   expect(menu.value).toBe("8");
   for(let i=1;i<=12;i++){
     fireEvent.change(menu,{target:{value:String(i)}});
     fireEvent.click(ui.getByTestId("duet-open"));
     const el=await ui.findByTitle("双人演出舞台") as HTMLIFrameElement;
     expect(new URL(el.src).searchParams.get("shot")).toBe(String(i));
     fireEvent.click(ui.getByTestId("duet-close"));
   }
 }
 fireEvent.click(toggle);
 expect(ui.queryByTestId("duet-open")).toBeNull();
 expect(ui.getByTestId("legacy-doll")).toBeTruthy();
 expect(requests.mock.calls.filter(c=>c[1]?.method==="POST")).toEqual([]);
});
it("装载超时可退回，重试不复用上一帧",async()=>{
 vi.useFakeTimers();
 const ui=render(createElement(DuetStage,props));
 await act(async()=>{fireEvent.click(ui.getByTestId("duet-open"))});
 expect(ui.queryByTitle("双人演出舞台")).toBeTruthy();
 act(()=>vi.advanceTimersByTime(65001));
 expect(ui.getByRole("alert")).toBeTruthy();
 expect(ui.queryByTitle("双人演出舞台")).toBeNull();
 fireEvent.click(ui.getByTestId("duet-close"));
 expect(ui.container.querySelector("dialog[open]")).toBeNull();
});

import { MirrorScene,mirrorSource } from "./MirrorScene";
it("全衣日常按指定新动作加载，V4.7 缺包自动回旧镜室，保留房间和两人",async()=>{
 const pair={first,second,shot:"lantern" as const,skinId:"palace_jade" as const};
 const curr=mirrorSource(pair,47),old=mirrorSource(pair,46);
 expect(curr).toMatch(/mirror-v47\.html.*shot=16&room=2/);
 expect(old).toMatch(/mirror-v46\.html.*shot=8&room=2/);
 const calls:string[]=[];
 vi.stubGlobal("fetch",vi.fn(async(url:string)=>{
   calls.push(url);
   return url===curr ? {...head,ok:false}:head;
 }));
 const ui=render(createElement(MirrorScene,pair));
 expect(calls).toHaveLength(0);
 fireEvent.click(ui.getByTestId("mirror-open"));
 const frame=await ui.findByTitle("镜室 · 双人演出") as HTMLIFrameElement;
 expect(frame.getAttribute("src")).toBe(old);
 expect(calls).toEqual([curr,old]);
 expect(ui.getByText(/旧版镜室/)).toBeTruthy();
});
it("日常新版有资源就不读取旧版，按房间顺序发送第 18 场",async()=>{
 const ui=render(createElement(MirrorScene,{first,second,shot:"plum"}));
 fireEvent.click(ui.getByTestId("mirror-open"));
 const frame=await ui.findByTitle("镜室 · 双人演出") as HTMLIFrameElement;
 expect(frame.src).toMatch(/mirror-v47\.html.*shot=18/);
 expect(fetch).toHaveBeenCalledTimes(1);
 fireEvent(window,new MessageEvent("message",{source:frame.contentWindow,origin:"null",data:"mirror-v46:close"}));
 expect(ui.container.querySelector("iframe")).toBeNull();
 expect(document.activeElement).toBe(ui.getByTestId("mirror-open"));
});

it("正式面板切场后可改节拍和房间，进场仍用选中的场次；换搭档重置", async()=>{
 const opts={actionSlot:"wall_press" as const,phase:"slow" as const,duetPair:{first,second,agreed:true},showSkinPicker:true};
 const ui=render(createElement(ActionStage3D,opts));
 const cue=()=>ui.getByLabelText("选择双人演出") as HTMLSelectElement;
 fireEvent.change(cue(),{target:{value:"3"}});
 const fast=ui.container.querySelector("[data-phase-btn=fast]")!;
 fireEvent.click(fast);
 expect(fast.getAttribute("aria-pressed")).toBe("true");
 const room=ui.getByLabelText("切换房间皮肤") as HTMLSelectElement;
 fireEvent.change(room,{target:{value:room.options[8].value}});
 expect(cue().value).toBe("3");
 fireEvent.click(ui.getByTestId("duet-open"));
 const frame=await ui.findByTitle("双人演出舞台") as HTMLIFrameElement;
 const q=new URL(frame.src).searchParams;
 expect([q.get("shot"),q.get("room"),q.get("phase")]).toEqual(["3","9","fast"]);
 ui.rerender(createElement(ActionStage3D,{...opts,duetPair:{...opts.duetPair,second:{...second,name:"换人"}}}));
 expect(ui.container.querySelector("iframe")).toBeNull();
 expect(cue().value).toBe("8");
});
it("镜头和服装只改一处也会关旧沙盒，重新打开取新穿搭", async()=>{
 const ui=render(createElement(DuetStage,props));
 const open=async()=>{fireEvent.click(ui.getByTestId("duet-open"));return await ui.findByTitle("双人演出舞台")};
 await open();
 ui.rerender(createElement(DuetStage,{...props,phase:"fast"}));
 expect(ui.container.querySelector("dialog[open]")).toBeNull();
 await open();
 ui.rerender(createElement(DuetStage,{...props,phase:"fast",first:{...first,attire:{worn:{top:{name:"月白圆领衫",state:"worn"}}}}}));
 expect(ui.container.querySelector("iframe")).toBeNull();
});

it("未请求实穿便报告已就绪时直接回退，禁止以默认着装误报成功",async()=>{
 const ui=render(createElement(DuetStage,{...props,first:{...first,attire:{worn:{top:{name:"青衫",state:"worn"}}}}}));
 fireEvent.click(ui.getByTestId("duet-open"));
 const frame=await ui.findByTitle("双人演出舞台") as HTMLIFrameElement;
 fireEvent(window,new MessageEvent("message",{source:frame.contentWindow,origin:"null",data:"duet-v47:ready"}));
 expect(ui.queryByRole("alert")).toBeTruthy();
 expect(ui.container.querySelector("iframe")).toBeNull();
});

it("私席忙碌、角色已离席或新的演出资格不符都关闭先前沙盒",async()=>{
 const seat={...second,only:false,art:false,canClose:true,agreed:true,last:"mirror",lines:[],seen:[],ends:[],closeness:75};
 const show=(busy=false,bits={})=>createElement(RainTableActions,{busy,button:()=>null,v:{actor:first,moves:[],seat:{...seat,...bits}}});
 const ui=render(show());
 if(ui.queryByText("演出视窗"))fireEvent.click(ui.getByText("演出视窗"));
 fireEvent.click(ui.getByTestId("duet-open"));
 await ui.findByTitle("双人演出舞台");
 ui.rerender(show(true));
 expect(ui.container.querySelector("iframe")).toBeNull();
 expect(ui.queryByTestId("duet-open")).toBeNull();
 for(const x of [{canStage:false},{away:true},{consent:false},{relationState:{consent:false}},{canParticipate:false}]){
  ui.rerender(show(false,x));
  expect(ui.queryByTestId("duet-open")).toBeNull();
 }
});
it("地牢旧同意不能覆盖显式拒绝，结算后读失败暂停两入口，重读成功再恢复", async()=>{
 const {DungeonPanel}=await import("./DungeonPanel");
 const {normalizeTrainingState}=await import("@/core/game/training-buttons");
 const common={axes:{affection:40,trust:38,desire:0,fear:0},training:normalizeTrainingState({health:90,stamina:90}),search:{level:"none",by:[]},binding:"none",upkeep:{food:1,coins:1},pressure:0};
 const guest={...common,...second,recordedWillingness:true};
 const entry={ok:true,me:first.name,self:{...common,...first,isSelf:true},prisoners:[guest],round:1,attitude:{enforcementAttention:0},upkeep:{records:[]},wallet:{amount:10,currency:"钱"},enforcement:{}};
 let fail=false,posts=0;
 const network=vi.fn(async(url:string,options:RequestInit={})=>{
  if(!url.startsWith("/api/game/world/dungeon"))return head;
  if(options.method==="POST"){
   posts++;fail=true;
   return {...head,json:async()=>({...entry,fainted:true,prisoners:[{...guest,canStage:false,training:{...guest.training,fainted:true}}]})};
  }
  if(fail)return {ok:false,json:async()=>({ok:false,error:"状态刷新失败"})};
  return {...head,json:async()=>entry};
 });
 vi.stubGlobal("fetch",network);
 const open=async()=>{
  const ui=render(createElement(DungeonPanel,{sessionId:"stage-only",initialTarget:second.name,onClose:()=>{}}));
  await ui.findByTestId("legacy-doll");
  fireEvent.click(ui.container.querySelector("[data-stage-mode=theater]")!);
  return ui;
 };
 entry.prisoners=[Object.assign({},guest,{canStage:false})];
 let ui=await open();
 expect(ui.queryByTestId("duet-open")).toBeNull();
 ui.unmount();entry.prisoners=[guest];
 ui=await open();
 expect(ui.queryByTestId("duet-open")).toBeTruthy();
 const click=ui.container.querySelector<HTMLButtonElement>("button[data-act]:not(:disabled)");
 expect(click).toBeTruthy();
 fireEvent.click(click!);
 await ui.findByText("状态刷新失败");
 expect(posts).toBe(1);
 expect(ui.queryByTestId("duet-open")).toBeNull();
 expect(ui.queryByTestId("mirror-open")).toBeNull();
 fail=false;
 fireEvent.click(ui.getByTestId("stage-refresh"));
 await ui.findByTestId("duet-open");
 expect(posts).toBe(1);
});

it("收到穿搭请求后显示实际装配阶段，较慢首帧保留等待，最终可超时重试",async()=>{
 vi.useFakeTimers();
 const ui=render(createElement(DuetStage,props));
 await act(async()=>{fireEvent.click(ui.getByTestId("duet-open"))});
 const frame=ui.getByTitle("双人演出舞台") as HTMLIFrameElement;
 expect(ui.getByRole("status").textContent).toContain("读取角色");
 fireEvent(window,new MessageEvent("message",{source:frame.contentWindow,origin:"null",data:"duet-v47:request"}));
 fireEvent.load(frame);
 expect(ui.getByRole("status").textContent).toContain("装配场景");
 act(()=>vi.advanceTimersByTime(66000));
 expect(ui.getByTitle("双人演出舞台")).toBeTruthy();
 act(()=>vi.advanceTimersByTime(24001));
 expect(ui.getByRole("alert")).toBeTruthy();
 await act(async()=>{fireEvent.click(ui.getByText("重新载入"))});
 expect(ui.getByTitle("双人演出舞台")).not.toBe(frame);
 fireEvent.click(ui.getByTestId("duet-close"));
 expect(ui.container.querySelector("iframe")).toBeNull();
});

it("已播舞台退出只发一次清理请求，旧包不回执也可返回",async()=>{
 vi.useFakeTimers();
 const ui=render(createElement(DuetStage,props));
 await act(async()=>{fireEvent.click(ui.getByTestId("duet-open"))});
 const frame=ui.getByTitle("双人演出舞台") as HTMLIFrameElement;
 const send=vi.spyOn(frame.contentWindow!,"postMessage");
 const msg=(s:string)=>fireEvent(window,new MessageEvent("message",{source:frame.contentWindow,origin:"null",data:"duet-v47:"+s}));
 msg("request");msg("ready");
 fireEvent.click(ui.getByTestId("duet-close"));msg("close");msg("ready");msg("error");
 expect(send.mock.calls.filter(q=>q[0]==="duet-v47:dispose")).toHaveLength(1);
 expect(ui.container.querySelector("iframe")).toBeTruthy();
 act(()=>vi.advanceTimersByTime(1801));
 expect(ui.container.querySelector("iframe")).toBeNull();
 expect(document.activeElement).toBe(ui.getByTestId("duet-open"));
});
it("新版日常镜室释放完再关闭，旧镜室不要求收到新增回执",async()=>{
 const ui=render(createElement(MirrorScene,{first,second}));
 fireEvent.click(ui.getByTestId("mirror-open"));
 const frame=await ui.findByTitle("镜室 · 双人演出") as HTMLIFrameElement;
 const send=vi.spyOn(frame.contentWindow!,"postMessage");
 const msg=(s:string)=>fireEvent(window,new MessageEvent("message",{source:frame.contentWindow,origin:"null",data:s}));
 msg("mirror-v46:ready");
 fireEvent.click(ui.getByTestId("mirror-close"));
 expect(send).toHaveBeenCalledWith("mirror-v47:dispose","*");
 msg("mirror-v47:disposed");
 expect(ui.container.querySelector("iframe")).toBeNull();
});

it.each(["mirror","duet"])("%s 关闭后同批迟到的首帧、清理回执和请求均不能复活旧沙盒",async kind=>{
 vi.useFakeTimers();
 const ui=render(kind==="duet"?createElement(DuetStage,props):createElement(MirrorScene,{first,second}));
 for(const step of ["early","loading","disposed"]){
  await act(async()=>{fireEvent.click(ui.getByTestId(kind+"-open"))});
  const source=ui.container.querySelector("iframe")!.contentWindow!;
  const send=vi.spyOn(source,"postMessage");
  const prefix=kind==="duet"?"duet-v47:":"mirror-v46:";
  const emit=(data:string)=>window.dispatchEvent(new MessageEvent("message",{source,origin:"null",data}));
  if(step!=="early"&&kind==="duet")act(()=>{emit("duet-v47:request")});
  if(step==="disposed")act(()=>{emit(prefix+"ready")});
  act(()=>{
   emit(prefix+"close");
   if(step==="disposed")emit(kind+"-v47:disposed");
   if(step==="early"&&kind==="duet")emit("duet-v47:request");
   emit(prefix+"ready");
  });
  await act(async()=>{await vi.advanceTimersByTimeAsync(91000)});
  if(step==="early")expect(send).not.toHaveBeenCalled();
  expect(ui.container.querySelector("dialog")?.open).toBe(false);
  expect(ui.container.querySelector("iframe")).toBeNull();
  expect(document.activeElement).toBe(ui.getByTestId(kind+"-open"));
 }
});
it.each(["timeout","error"])("镜室文件类型正确但首帧失败 %s 后仅回退一次，下一轮仍先读新版",async mode=>{
 vi.useFakeTimers();
 const ui=render(createElement(MirrorScene,{first,second,shot:"plum"}));
 const enter=()=>act(async()=>{fireEvent.click(ui.getByTestId("mirror-open"))});
 await enter();
 const current=()=>ui.container.querySelector("iframe");
 const newer=current()!,source=newer.contentWindow!;
 expect(newer.src).toContain("mirror-v47.html");
 await act(async()=>{
  if(mode==="timeout")await vi.advanceTimersByTimeAsync(60001);
  else fireEvent.error(newer);
 });
 expect(current()?.src).toContain("mirror-v46.html");
 expect(current()?.src).toContain("shot=8");
 expect(current()?.contentWindow).not.toBe(source);
 fireEvent(window,new MessageEvent("message",{source,origin:"null",data:"mirror-v46:ready"}));
 expect(ui.getByRole("status")).toBeTruthy();
 await act(async()=>{await vi.advanceTimersByTimeAsync(60001)});
 expect(ui.getByRole("alert")).toBeTruthy();
 expect(current()).toBeNull();
 expect(fetch).toHaveBeenCalledTimes(2);
 fireEvent.click(ui.getByTestId("mirror-close"));await enter();
 expect(current()?.src).toContain("mirror-v47.html");
 expect(fetch).toHaveBeenCalledTimes(3);
});
it("文件类型以 text/html 开头但并非 HTML 的坏包不能通过预检",async()=>{
 vi.stubGlobal("fetch",vi.fn(async()=>({ok:true,headers:new Headers({"content-type":"text/html-invalid"})})));
 const ui=render(createElement(DuetStage,props));
 await act(async()=>{fireEvent.click(ui.getByTestId("duet-open"))});
 expect(ui.queryByRole("alert")).toBeTruthy();
 expect(ui.container.querySelector("iframe")).toBeNull();
});

it("双人内页加载报错可以直接重试，坏帧的迟到消息不能触达新窗口",async()=>{
 const ui=render(createElement(DuetStage,props));
 await act(async()=>{fireEvent.click(ui.getByTestId("duet-open"))});
 const broken=ui.container.querySelector("iframe")!,source=broken.contentWindow;
 fireEvent.error(broken);
 expect(ui.queryByRole("alert")).toBeTruthy();
 expect(ui.container.querySelector("iframe")).toBeNull();
 await act(async()=>{fireEvent.click(ui.getByText("重新载入"))});
 const current=ui.container.querySelector("iframe")!;
 expect(current.contentWindow).not.toBe(source);
 fireEvent(window,new MessageEvent("message",{source,origin:"null",data:"duet-v47:ready"}));
 expect(ui.getByRole("status")).toBeTruthy();
});
