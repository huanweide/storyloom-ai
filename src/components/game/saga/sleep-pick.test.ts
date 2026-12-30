// @vitest-environment jsdom
import {createElement} from "react";
import {render,fireEvent,cleanup} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {buildSleepScene} from "@/core/game/sleep-scene";
import {SleepRoomStage} from "./SleepRoomStage";

afterEach(cleanup);
const input={
  venue:"courtyard",room:"main",night:true,outside:false,infiltrated:false,noise:0,guardAlerted:false,
  people:["林清","周明"],sleeping:["林清"],sedated:[],awake:["周明"],patrol:[],me:"客",place:"庭院",
  sheets:{
    林清:{characterId:"ID1",gender:"女",age:24,attire:{worn:{outer:{name:"青衫"},intimate:{name:"私衣"}}}},
    周明:{characterId:"ID2",gender:"男",age:26,attire:{worn:{top:{name:"赤衣"}}}},
  },
};
function setup(){
  const select=vi.fn(),pick=vi.fn();
  const props={scene:buildSleepScene(input),onSelectActor:select,onScenePick:pick,activeName:"周明",
    skinOverrides:{propSet:"inn_chest" as const}};
  const ui=render(createElement(SleepRoomStage,props));
  const button=(part:string)=>ui.container.querySelector<HTMLButtonElement>('[data-sleep-pick="'+part+'"]')!;
  return {ui,button,props,select,pick};
}
it("受控标签只选人，醒者仍显示且可选，点衣物带真实槽位",()=>{
  const {ui,button,props,select,pick}=setup();
  const tab=ui.getByRole("button",{name:"林清"});
  fireEvent.click(tab);
  expect(select).toHaveBeenCalledWith("林清");
  expect(pick).not.toHaveBeenCalled();
  expect(tab.getAttribute("aria-pressed")).toBe("false");
  expect(ui.container.textContent).toContain("赤衣");
  fireEvent.click(button("person"));
  expect(pick).toHaveBeenCalledWith({name:"周明",part:"person"});
  ui.rerender(createElement(SleepRoomStage,{...props,activeName:"林清"}));
  expect(ui.container.textContent).not.toMatch(/赤衣|私衣|插槽|GLB|预留/);
  for(const part of ["head","torso","hand","foot","clothes"]){
    fireEvent.click(button(part));
    expect(select).toHaveBeenLastCalledWith("林清");
    expect(pick).toHaveBeenLastCalledWith({name:"林清",part,...(part==="clothes"?{slot:"outer"}:{})});
  }
});
it("物件不触发选人，换房和忙碌时不串人",()=>{
  const {ui,button,props,select,pick}=setup();
  expect(button("table")).toBeNull();
  for(const part of ["bed","chest"]){
    fireEvent.click(button(part));expect(pick).toHaveBeenLastCalledWith({name:"",part});
  }
  expect(select).not.toHaveBeenCalled();
  ui.rerender(createElement(SleepRoomStage,{...props,busy:true}));
  fireEvent.click(button("head"));expect(select).not.toHaveBeenCalled();
  ui.rerender(createElement(SleepRoomStage,{...props,scene:buildSleepScene({...input,venue:"manor",outside:true,patrol:["守门人"],sheets:{...input.sheets,守门人:{age:36,gender:"男"}}})}));
  expect(ui.container.textContent).not.toMatch(/林清|周明|青衫|赤衣/);
  expect(button("bed")).toBeNull();expect(button("chest")).toBeNull();expect(button("clothes")).toBeNull();
  fireEvent.click(button("head"));expect(pick).toHaveBeenLastCalledWith({name:"守门人",part:"head"});
  ui.rerender(createElement(SleepRoomStage,{...props,scene:buildSleepScene({...input,people:[]})}));
  expect(ui.container.childElementCount).toBe(0);
});
it("同名新卡不会沿用旧衣物，旧调用方可切焦点",()=>{
  const {ui,props,button,pick}=setup();
  const scene=buildSleepScene({...input,sheets:{...input.sheets,周明:{characterId:"ID3",gender:"男",attire:{worn:{armor:{name:"铁甲"}}}}}});
  ui.rerender(createElement(SleepRoomStage,{...props,scene}));
  expect(ui.container.textContent).not.toContain("赤衣");
  fireEvent.click(button("clothes"));expect(pick).toHaveBeenCalledWith({name:"周明",part:"clothes",slot:"armor"});
  ui.rerender(createElement(SleepRoomStage,{scene}));
  fireEvent.click(ui.getByRole("button",{name:"林清"}));
  expect(ui.getByRole("button",{name:"林清"}).getAttribute("aria-pressed")).toBe("true");
});
