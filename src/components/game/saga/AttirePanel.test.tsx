// @vitest-environment jsdom
import React from "react";
import {afterEach,expect,it,vi} from "vitest";
import {fireEvent,render,screen,within} from "@testing-library/react";
import {AttirePanel} from "./AttirePanel";
import {fittingAttire,fittings} from "@/core/game/yunxi-fittings";
import {pinkLayersFromAttire} from "@/core/game/pink-layers";

vi.mock("./Doll3D",()=>({Doll3D:()=>null}));
vi.mock("./ScenePlayBar",()=>({ScenePlayBar:()=>null}));
vi.mock("./RelationDesk",()=>({RelationDesk:()=>null}));
afterEach(()=>{vi.unstubAllGlobals();localStorage.clear();});

async function openPanel(){
  localStorage.setItem("storyloom_attire_doll3d","1");
  const calls:string[]=[];
  vi.stubGlobal("fetch",async (url:string,init:RequestInit={})=>{
    if (init.method==="POST") calls.push(url);
    return Response.json({ok:true,permission:"full",near:true,revision:1,gear:[],tools:[],
      target:{attire:{worn:{top:{slot:"top",name:"青衫",state:"worn"}},off:{},insertables:[]}}});
  });
  render(<AttirePanel sessionId="test" sagaId="s" targetName="阿竹" isSelf onClose={()=>{}}/>);
  const dropdown=await screen.findByLabelText("工坊试衣");
  return {calls,dropdown};
}
it("试衣拦住脱穿，换为时装后可单件或整套操作，回实穿保留原衣且不写入",async()=>{
  const {calls,dropdown}=await openPanel();
  fireEvent.change(dropdown,{target:{value:"嫩竹"}});
  const row=document.querySelector<HTMLElement>('.at-slot-row[data-slot="top"]')!;
  const click=(name:string)=>fireEvent.click(within(row).getByRole("button",{name}));
  expect(row).toHaveTextContent("炭灰高领衫");
  click("脱");
  expect(screen.getByText("先换为时装，再脱穿。")).toBeVisible();
  expect(row.dataset.state).toBe("worn");
  fireEvent.click(screen.getByText("换为时装"));
  click("半褪");expect(row.dataset.state).toBe("half");
  click("脱");expect(row.dataset.state).toBe("off");
  click("穿上");expect(row.dataset.state).toBe("worn");
  fireEvent.click(screen.getByText("一键全脱"));
  expect(row.dataset.state).toBe("off");
  fireEvent.click(screen.getByText("一键重穿"));
  expect(row.dataset.state).toBe("worn");
  fireEvent.click(screen.getByText("回实穿"));
  expect(row).toHaveTextContent("青衫");
  expect(calls).toEqual([]);
});
it("空行囊不提供物品输入或凭空佩戴，旧设置缺省时可手动画图",async()=>{
  const {calls}=await openPanel();
  fireEvent.click(screen.getByText("体内"));
  expect(screen.getByText("行囊里暂无可用器具。")).toBeVisible();
  expect(document.querySelector(".at-ins-form")).toBeNull();
  expect(document.querySelector(".at-tool-list button")).toBeNull();
  fireEvent.click(screen.getByText("画像"));
  expect(screen.getByText("自动绘制 · 关")).toHaveAttribute("aria-pressed","false");
  expect(screen.getByText(/依此刻衣着画一张/,{selector:"button"})).toBeEnabled();
  expect(calls).toEqual([]);
});
it("男女全部试衣预设脱下后不回退为默认全套",()=>{
  for(const preset of [...fittings.female,...fittings.male]){
    const original=fittingAttire(preset);
    const off=fittingAttire(preset,Object.fromEntries(Object.keys(preset.pieces).map(slot=>[slot,"off"])));
    expect(off.off).toEqual(preset.pieces);
    expect(pinkLayersFromAttire(off,false)).toMatchObject({onCount:0,topOn:false,bottomOn:false,accessory:false});
    expect(fittingAttire(preset)).toEqual(original);
  }
});

it("仅显式穿戴时装才请求保存",async()=>{
  const {calls,dropdown}=await openPanel();
  fireEvent.change(dropdown,{target:{value:fittings.female[0].name}});
  fireEvent.click(screen.getByText("换为时装"));
  expect(calls).toEqual([]);
  fireEvent.click(screen.getByRole("button",{name:"穿戴时装"}));
  expect(await screen.findByText("时装已穿戴。")).toBeVisible();
  expect(calls).toEqual(["/api/game/world/attire"]);
});
