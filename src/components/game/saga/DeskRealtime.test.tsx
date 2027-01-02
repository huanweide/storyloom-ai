// @vitest-environment jsdom
import React from "react";
import {bodyState} from "@/core/game/body-state";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DeskNpcCard, DeskAttirePanel } from "./DeskPanels";
import { AttireStatusBar } from "./AttireStatusBar";

afterEach(()=>{ cleanup(); vi.unstubAllGlobals(); });
const top = {slot:"top",name:"短衫",state:"worn"} as const;
const base = { name:"小雨",gender:"女",avatarVersion:2,attire:{worn:{top}},
  axes:{affection:43,trust:51,desire:9,fear:0},mood:"相识",imprisoned:false,persuaded:true,pressure:0 };
const props={sessionId:"session",sagaId:"saga123",focusName:"小雨",present:["小雨","青竹"],
  people:{小雨:base,青竹:{...base,name:"青竹"}},onFocus:vi.fn(),onOpenCard:vi.fn(),onFill:vi.fn()};
it("即使关系已应下，仍显示所有四轴，点头像选人，刷新后同步",()=>{
  const {rerender}=render(<DeskNpcCard {...props}/>);
  for(const label of ["好感","信任","对你的欲望","畏惧"]) expect(screen.getByRole("meter",{name:label})).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"青竹"}));
  expect(props.onFocus).toHaveBeenCalledWith("青竹");
  expect(screen.getByRole("meter",{name:"好感"})).toHaveAttribute("aria-valuenow","43");
  rerender(<DeskNpcCard {...props} people={{...props.people,小雨:{...base,axes:{...base.axes,affection:65}}}}/>);
  expect(screen.getByRole("meter",{name:"好感"})).toHaveAttribute("aria-valuenow","65");
});
it("多人物能按名查找中途建卡者，选中后回到人物栏",()=>{
  const onFocus=vi.fn();
  render(<DeskNpcCard {...props} onFocus={onFocus} allNames={["小雨","青竹","云山"]}
    people={{...props.people,云山:{...base,name:"云山"}}}/>);
  fireEvent.click(screen.getByRole("button",{name:"查找人物"}));
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"云山"}});
  fireEvent.click(screen.getByRole("button",{name:"云山"}));
  expect(onFocus).toHaveBeenCalledWith("云山");
  expect(screen.queryByRole("searchbox")).toBeNull();
});
it("快捷行动明确写入选中的人，不把同一条泛称交给回合猜测",()=>{
  render(<DeskNpcCard {...props}/>);
  fireEvent.click(screen.getByText("行动"));
  fireEvent.click(screen.getByText(/今天遇到的事/));
  expect(props.onFill).toHaveBeenLastCalledWith(expect.stringContaining("小雨"),"小雨");
});
it("只有快照尚无存档的角色不会发起无效绘制",()=>{
  render(<DeskAttirePanel {...props} people={{...props.people,小雨:{...base,saved:false}}}/>);
  expect(screen.queryByRole("button",{name:"绘制当前衣装"})).toBeNull();
});
it("衣装只在明确点击时请求绘制，换人途中不把旧结果贴到新人",async()=>{
  const fetcher=vi.fn().mockResolvedValue({ok:true,json:async()=>({ok:true,url:"/old"})});
  vi.stubGlobal("fetch",fetcher);
  const {rerender}=render(<DeskAttirePanel {...props}/>);
  expect(screen.queryByText(/去互动页/)).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"绘制当前衣装"}));
  rerender(<DeskAttirePanel {...props} focusName="青竹"/>);
  await waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(1));
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({sessionId:"session",with:"小雨"});
  expect(document.querySelector("img[src='/old']")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"角色卡"}));
  expect(props.onOpenCard).toHaveBeenCalledWith("青竹");
});
it("状态常驻，冲突姿态从悬吊，展示与解除动态同步",()=>{
  const sheet={status:{poisoned:true},attire:{pose:"sit",restraints:["gag","suspension","blindfold"]}};
  const {rerender}=render(<AttireStatusBar showClothing attire={sheet.attire} body={bodyState(sheet)}/>);
  expect(screen.getByText("状态")).toBeTruthy();
  expect(screen.getByText("中毒")).toBeTruthy();
  expect(screen.getByText(/双脚离地/)).toBeTruthy();
  expect(screen.queryByText(/坐着/)).toBeNull();
  rerender(<AttireStatusBar showClothing attire={{worn:{top}}} body={bodyState({})}/>);
  expect(screen.getByText("状态")).toBeTruthy();
  expect(screen.getByText("无异常")).toBeTruthy();
  expect(screen.queryByText("中毒")).toBeNull();
});
it("穿戴和身上状态分开计，脱下不残留",()=>{
  const {rerender}=render(<AttireStatusBar showClothing attire={{worn:{top},restraints:["suspension"]}}/>);
  expect(screen.getByText("短衫")).toBeTruthy();
  expect(screen.getByText("穿戴 1 件")).toBeTruthy();
  rerender(<AttireStatusBar showClothing attire={{worn:{},off:{top:"短衫"}}}/>);
  expect(screen.queryByText("短衫")).toBeNull();
  expect(screen.queryByText(/吊起来/)).toBeNull();
  expect(screen.getByText("穿戴 0 件")).toBeTruthy();
});
