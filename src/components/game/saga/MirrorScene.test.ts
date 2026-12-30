// @vitest-environment jsdom
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { MirrorScene, mirrorSource } from "./MirrorScene";
import { normalizeTrainingState } from "@/core/game/training-buttons";
import { DungeonPanel } from "./DungeonPanel";
import { RainTableActions } from "./RainTableActions";
import { ActionStage3D } from "./ActionStage3D";
import { ROOM_SKIN_PRESETS } from "@/core/game/room-skin-kit";

const first = {name:"访客甲",gender:"female" as const};
const second = {name:"访客乙",gender:"male" as const};
beforeEach(()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>({ok:true,headers:new Headers({"content-type":"text/html"}),json:async()=>({})})));
  HTMLDialogElement.prototype.showModal=function(){this.open=true};
  HTMLDialogElement.prototype.close=function(){this.open=false};
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.useRealTimers()});
it("房间、搭档与着装只传白名单序号，不泄露角色名或任意装备文字",()=>{
  for(const [i,s] of ROOM_SKIN_PRESETS.entries()){
    const url=mirrorSource({first:{...first,attire:{worn:{top:{name:"炭灰高领衫",state:"worn"},shoes:{name:"禁用",state:"off"}}}},second,skinId:s.id,shot:"tea"});
    expect(url).not.toMatch(/访客|禁用|炭灰|aS=/);
    const q=new URL(url,"https://localhost").searchParams;
    expect([q.get("room"),q.get("shot"),q.get("cast"),q.get("aT")]).toEqual([String(i+1),"12","fm","2"]);
  }
});
it("未显式授权的演出视窗没有镜室入口",()=>{
  const ui=render(createElement(ActionStage3D,{actionSlot:"brothel_qin"}));
  expect(ui.queryByTestId("mirror-open")).toBeNull();
});
it.each([[true,false,true,19,22],[false,true,true,22,22],[false,false,false,19,22],[false,false,true,17,21],[false,false,true,19,17],[false,false,true,18,18]])("席位隔离 %s/%s/%s/%i/%i",(only,art,canClose,age,guestAge)=>{
  const ui=render(createElement(RainTableActions,{busy:false,button:()=>null,
    v:{balance:500,actor:{...first,age,stamina:80},moves:[],seat:{...second,age:guestAge,agreed:true,only,art,canClose,lines:[],seen:[],ends:[],closeness:60,beat:{level:10}}}}));
  const b=ui.queryByText("演出视窗"); if(b)fireEvent.click(b);
  expect(Boolean(ui.queryByTestId("mirror-open"))).toBe(!only&&!art&&canClose&&age>=18&&guestAge>=18);
  expect(ui.container.querySelector("iframe")).toBeNull();
});
it("只在点击后加载，换人关闭旧帧，超时保留返回按钮",async()=>{
  vi.useFakeTimers();
  const ui=render(createElement(MirrorScene,{first,second}));
  const open=()=>fireEvent.click(ui.getByTestId("mirror-open"));
  await act(async()=>{open()});expect(ui.getByTitle("镜室 · 双人演出")).toBeTruthy();
  fireEvent(window,new MessageEvent("message",{data:"mirror-v46:close",source:window}));
  expect(ui.container.querySelector("iframe")).toBeTruthy();
  ui.rerender(createElement(MirrorScene,{first,second:{...second,name:"换人"}}));
  expect(ui.container.querySelector("iframe")).toBeNull();
  await act(async()=>{open()});act(()=>{vi.advanceTimersByTime(60001)});
  expect(ui.getByRole("alert")).toBeTruthy();
  fireEvent.click(ui.getByTestId("mirror-close"));
  expect(ui.container.querySelector("iframe")).toBeNull();
});
vi.mock("./Doll3D",()=>({Doll3D:()=>createElement("span",{"data-testid":"old-doll"}),STRIKE_SPOT_OPTIONS:[]}));
it.each([[true,20,false,true],[false,20,false,false],[true,17,false,false],[true,26,true,false]])("正式调教视窗遵循参与条件并可切回原人偶 %s/%i/%s",async(willing,age,fainted,allow)=>{
  const common={age:25,axes:{affection:36,trust:30,desire:0,fear:0},training:normalizeTrainingState({health:90,stamina:90}),search:{level:"none",by:[]},binding:"none",upkeep:{food:1,coins:1},pressure:0};
  const data={ok:true,me:first.name,self:{...common,...first,isSelf:true},prisoners:[{...common,...second,age,training:{...common.training,fainted},canParticipate:willing,recordedWillingness:willing}],round:1,attitude:{enforcementAttention:0},upkeep:{records:[]},wallet:{amount:10,currency:"钱"},enforcement:{}};
  vi.stubGlobal("fetch",vi.fn(async(url:string)=>({ok:true,json:async()=>url.startsWith("/api/game/world/dungeon?")?data:{}})));
  const ui=render(createElement(DungeonPanel,{sessionId:"mirror-local-test",initialTarget:second.name,onClose:()=>{}}));
  expect(await ui.findByTestId("old-doll")).toBeTruthy();
  const toggle=ui.container.querySelector<HTMLButtonElement>("[data-stage-mode=theater]")!;
  fireEvent.click(toggle);
  expect(Boolean(ui.queryByTestId("mirror-open"))).toBe(allow);
  fireEvent.click(toggle);
  expect(ui.queryByTestId("mirror-open")).toBeNull();
  expect(ui.getByTestId("old-doll")).toBeTruthy();
});

it("资源缺失后不挂空的 3D 框，关闭后还可重试",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>({ok:false,status:404})));
  const ui=render(createElement(MirrorScene,{first,second}));
  fireEvent.click(ui.getByTestId("mirror-open"));
  expect(await ui.findByRole("alert")).toBeTruthy();
  expect(ui.container.querySelector("iframe")).toBeNull();
  fireEvent.click(ui.getByTestId("mirror-close"));
  expect(document.activeElement).toBe(ui.getByTestId("mirror-open"));
});
it("演示切入清席清理旧动作、回声和仪表；只卖艺跨房间和跨标签不继承私席动作",async()=>{
  const {default:Page}=await import("@/app/_action-studio/page");
  const ui=render(createElement(Page));
  const click=(selector:string)=>fireEvent.click(ui.container.querySelector(selector)!);
  const current=()=>ui.container.querySelector("[data-action-slot]")?.getAttribute("data-action-slot");
  const previous=ui.container.querySelector(".ui-echo-item b")!.textContent!;
  fireEvent.click(ui.getByText("席间行令"));
  expect(ui.queryByTestId("studio-climax-dual")).toBeNull();
  expect(ui.container.querySelector(".ui-echo-feed")?.textContent).not.toContain(previous);
  expect(current()).toBe("brothel_qin");
  fireEvent.click(ui.getByText("煮茶相叙"));
  expect(current()).toBe("brothel_tea");
  click('[data-guest-btn="shen"]');
  click('[data-studio-zone="hall"]');
  click('[data-studio-zone="chamber"]');
  expect(current()).toBe("brothel_qin");
  click('[data-tab-btn="dungeon"]');
  click('[data-tab-btn="brothel"]');
  expect(current()).toBe("brothel_qin");
  expect(ui.queryByTestId("mirror-open")).toBeNull();
});
