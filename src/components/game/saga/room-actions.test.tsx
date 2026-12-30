// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { visitAction, visitView } from "@/core/game/town-visit";
import { parseExtensions, mergeExtensions } from "@/core/game/session-extensions";
import type { ComponentProps } from "react";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { RoomActions, type RoomStageProps } from "./RoomActions";
import { roomScene } from "./room-actions";
import { TownSandbox } from "./TownSandbox";

vi.mock("@/core/game/character-card-bus", () => ({ requestCharacterCard: vi.fn() }));
// 用按钮模拟射线拾取，角色、动作、输入及反馈走真实组件。
vi.mock("./SleepRoomStage", () => ({
  SleepRoomStage: ({activeName,onSelectActor,onScenePick,scene,lastCue}: RoomStageProps) =>
    <div data-testid="canvas" data-active={activeName} data-acting={lastCue?.id}>
      {scene.actors.map(a => <button key={a.name} onClick={()=>{
        onSelectActor?.(a.name);
        onScenePick?.({name:a.name,part:"hand"});
      }}>点{a.name}的手</button>)}
      <button onClick={()=>onScenePick?.({name:"",part:"table"})}>点桌案</button>
    </div>
}));
afterEach(()=>{cleanup();vi.clearAllMocks();vi.unstubAllGlobals()});
type X = ComponentProps<typeof RoomActions>["x"];
function room(roomKey = "homes/mill"){
  let ext = parseExtensions({clock:{day:3,period:3}});
  const sheets = {主角:{skills:["飞檐步法"],luck:20,age:25}};
  for (const action of [{op:"enter",venue:"homes",room:"mill"},{op:"sneak"}]) {
    const {patch} = visitAction(ext,"主角",sheets,action,1,.999);
    ext = parseExtensions(mergeExtensions(ext,patch));
  }
  const x = visitView(ext,"主角",sheets);
  const people=["甲","乙"];
  const actors=people.map(name=>({...x.sleepScene.actors[0],name,age:26,sleepDepth:"light",awake:false}));
  const targets=people.map(name=>({...x.crime.target,name,adult:true,sleeping:true,sedated:false,
    visibleClothes:[{name:name+"的披风",slot:"cloak"}],canHug:false,canKiss:false}));
  return {...x,people,sleeping:people,residents:[],sleepScene:{...x.sleepScene,active:true,mode:"room_bed",actors},
    crime:{...x.crime,roomKey,targets,target:targets[0],hasMask:true,hasSedative:true,
      dialogue:people.map(target=>({speaker:target,target,line:target+"的话"}))}} as unknown as X;
}
const props = (x=room()) => ({x,busy:false,error:"",notice:"",act:vi.fn().mockResolvedValue(true),onInteract:vi.fn(),onOpenChat:vi.fn()});
it("动作只播给当事人一次，切人后返回和重新读档不重播",()=>{
  const p=props(), ui=render(<RoomActions {...p}/>);
  const cue={id:"step-1",target:"甲",kind:"hug" as const};
  const x={...p.x,crime:{...p.x.crime,lastCue:cue}};
  ui.rerender(<RoomActions {...p} x={x}/>);
  expect(ui.getByTestId("canvas")).toHaveAttribute("data-acting","step-1");
  fireEvent.click(ui.getByText("乙"));
  fireEvent.click(ui.getByText("甲"));
  expect(ui.getByTestId("canvas")).not.toHaveAttribute("data-acting");
  ui.unmount();
  expect(render(<RoomActions {...p} x={x}/>).getByTestId("canvas")).not.toHaveAttribute("data-acting");
});
it("门外、空房、琴席、大厅和未完的故事保留原场面",()=>{
  const x=room();
  expect(roomScene(x)).toBe(x.sleepScene);
  expect(roomScene({...x,entry:{...x.entry,outside:true}})).toBeNull();
  expect(roomScene({...x,sleepScene:{...x.sleepScene,actors:[]}})).toBeNull();
  for (const [venue,id,show] of [["brothel","chamber",false],["brothel","room",true],["inn","lobby",false],["inn","plum",true]] as const) {
    expect(!!roomScene({...x,v:{...x.v,venue,room:id}})).toBe(show);
  }
  expect(roomScene({...x,v:{...x.v,night:{...x.v.night,scene:{} as NonNullable<X["v"]["night"]["scene"]>}}})).toBeNull();
});
it("按第二名的手、外衣、桌案、角色卡和叫醒都不借第一名",async()=>{
  const p=props();
  const ui=render(<RoomActions {...p}/>);
  const click=async(text:string)=>{fireEvent.click(ui.getByText(text)); await waitFor(()=>expect(ui.getByText(text).closest("button")).not.toBeDisabled())};
  await click("点乙的手");
  expect(ui.getByTestId("canvas").dataset.active).toBe("乙");
  expect(p.act).toHaveBeenLastCalledWith("roomAction",expect.objectContaining({kind:"inspect",target:"乙",part:"hand",roomKey:"homes/mill"}));
  expect(ui.queryByText("甲的话")).toBeNull();
  expect(ui.getByText("乙的话")).toBeTruthy();
  await click("乙的披风");
  expect(p.act).toHaveBeenLastCalledWith("roomAction",expect.objectContaining({kind:"inspect",target:"乙",part:"clothes",slot:"cloak"}));
  await click("点桌案");
  expect(p.act).toHaveBeenLastCalledWith("roomAction",expect.objectContaining({part:"table",target:"乙"}));
  await click("角色卡"); expect(vi.mocked(requestCharacterCard).mock.calls.at(-1)?.[0]).toBe("乙");
  await click("交互"); expect(p.onInteract).toHaveBeenCalledWith("乙");
  await click("传音"); expect(p.onOpenChat).toHaveBeenCalledWith("乙");
  await click("唤醒"); expect(p.act).toHaveBeenLastCalledWith("roomAction",expect.objectContaining({kind:"wake",target:"乙"}));
  expect(ui.queryByText("亲吻")).toBeNull();
  const x=room();
  Object.assign(x.sleepScene.actors[1],{awake:true,sleepDepth:"awake"});
  Object.assign(x.crime.targets![1],{sleeping:false,canHug:true});
  x.sleeping=["甲"];
  ui.rerender(<RoomActions {...p} x={x}/>);
  expect(ui.getByTestId("canvas").dataset.active).toBe("乙");
  expect(ui.queryByText("亲吻")).toBeNull();
  await click("拥抱"); expect(p.act).toHaveBeenLastCalledWith("roomAction",expect.objectContaining({kind:"hug",target:"乙"}));
});
it("失败时保留原话，原请求重试，切人和换房均不串输入",async()=>{
  const p=props();p.act.mockResolvedValueOnce(false);
  const ui=render(<RoomActions {...p}/>);
  const input=()=>ui.getByRole("textbox",{name:"对甲说"});
  fireEvent.change(input(),{target:{value:"你能醒一醒吗？"}});
  fireEvent.click(ui.getByText("送出"));
  await ui.findByRole("alert");
  const first=p.act.mock.calls[0][1];
  expect(first).toMatchObject({kind:"chat",target:"甲",text:"你能醒一醒吗？",requestId:expect.any(String)});
  expect(input()).toHaveValue(first.text);
  fireEvent.click(ui.getByText("重试"));
  await waitFor(()=>expect(input()).toHaveValue(""));
  expect(p.act.mock.calls[1][1]).toEqual(first);
  fireEvent.change(input(),{target:{value:"未寄"}});
  fireEvent.click(ui.getByText("乙"));
  expect(ui.getByRole("textbox",{name:"对乙说"})).toHaveValue("");
  ui.rerender(<RoomActions {...p} x={room("homes/willow")}/>);
  expect(input()).toHaveValue("");
});
it("访客动作锁定第二人，自有与已租房不开放潜入操作",async()=>{
  const p=props();const ui=render(<RoomActions {...p}/>);
  fireEvent.click(ui.getByText("乙"));
  for (const op of ["nightSteal","nightSedate","nightRummage","nightMask"]) {
    const btn=ui.container.querySelector('[data-night="'+op+'"]')!;
    await waitFor(()=>expect(btn).not.toBeDisabled());
    fireEvent.click(btn);
    expect(p.act).toHaveBeenLastCalledWith(op,expect.objectContaining({target:"乙",roomKey:"homes/mill"}));
  }
  for (const access of [{mine:true},{paid:true}]) {
    ui.rerender(<RoomActions {...p} x={{...p.x,entry:{...p.x.entry,infiltrated:false,...access}}}/>);
    expect(ui.container.querySelector('[data-night="nightSteal"]')).toBeNull();
    expect(ui.queryByText("退出")).toBeNull();
  }
});

it.each([["homes","mill"],["inn","plum"],["brothel","room"]])("城镇 %s/%s 只挂一次寝房，叫醒后原地交谈",async(venue,id)=>{
  const visit=room(venue+"/"+id);
  Object.assign(visit.v,{venue,room:id});
  Object.assign(visit.entry,{infiltrated:false,outside:false,privateDoor:true});
  Object.assign(visit,{closed:false,manuscripts:{records:[]},relics:[],opening:""});
  const posts=vi.fn();
  vi.stubGlobal("fetch",async(url:string,init?:RequestInit)=>{
    if(url.startsWith("/api/game/world/town?"))
      return {ok:true,json:async()=>({ok:true,visit,cards:[],capsules:[],wallet:{amount:30,currency:"文"},attitude:{}})};
    if(url==="/api/game/world/visit"){
      const body=JSON.parse(String(init?.body));
      posts(body);
      if(body.kind==="wake"){
        Object.assign(visit.sleepScene.actors[1],{awake:true,sleepDepth:"awake"});
        Object.assign(visit.crime.targets[1],{sleeping:false});
        visit.sleeping=["甲"];
      }
      return {ok:true,json:async()=>({ok:true,visit,msg:body.kind==="wake"?"乙醒了":"乙抬眼看你"})};
    }
    return {ok:false,json:async()=>({error:"未调用"})};
  });
  const ui=render(<TownSandbox sessionId="preview" onClose={()=>{}}/>);
  const canvas=await ui.findByTestId("canvas");
  expect(ui.getAllByTestId("canvas")).toHaveLength(1);
  fireEvent.click(ui.getByRole("button",{name:"乙"}));
  fireEvent.click(ui.getByRole("button",{name:"唤醒"}));
  const button=await ui.findByRole("button",{name:"交谈"});
  await waitFor(()=>expect(button).toBeEnabled());
  expect(ui.getByTestId("canvas")).toBe(canvas);
  expect(ui.getByTestId("canvas").dataset.active).toBe("乙");
  fireEvent.click(button);
  await ui.findByText("乙抬眼看你");
  expect(posts.mock.calls.map(([body])=>[body.op,body.kind,body.target,body.roomKey])).toEqual([
    ["roomAction","wake","乙",visit.crime.roomKey],["roomAction","talk","乙",visit.crime.roomKey]]);
});

