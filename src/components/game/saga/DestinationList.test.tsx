// @vitest-environment jsdom
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe,it,expect,vi } from "vitest";
import { DestinationList } from "./DestinationList";
import { groupDestinations } from "@/core/game/destination-groups";
import type { WorldAutoEvent } from "@/core/game/world-auto-events";

const trips=[
  {name:"青石广场",source:"此地"},
  {name:"茶楼",source:"到过"},
  {name:"山门",source:"探得"},
  ...Array.from({length:12},(_,i)=>({name:"桥头"+i,source:"舆图"}))
];
const props={frozen:false,events:[],onGo:vi.fn(),onGuard:vi.fn()};
const button=(name:string)=>screen.getByRole("button",{name});
describe("游历去处",()=>{
  it("只显示有内容的分组，搜索能跨组，清空恢复选中的组",()=>{
    const onGo=vi.fn();
    render(<DestinationList {...props} places={groupDestinations(trips)} onGo={onGo}/>);
    expect(screen.getByText("青石广场")).toBeVisible();
    expect(screen.queryByText("桥头1")).toBeNull();
    expect(screen.queryByText("事件")).toBeNull();
    expect(button("前往茶楼")).toBeEnabled();
    expect(screen.queryByText("山门")).toBeNull();
    fireEvent.click(button("探得"));
    expect(button("前往山门")).toBeEnabled();
    const input=screen.getByRole("textbox");
    fireEvent.change(input,{target:{value:"桥头11"}});
    expect(onGo).not.toHaveBeenCalled();
    fireEvent.click(button("前往桥头11"));
    expect(onGo).toHaveBeenCalledWith("桥头11");
    fireEvent.keyDown(input,{key:"Escape"});
    expect(button("前往山门")).toBeVisible();
  });
  it("只有此地时只留进入，空列表不显示多余分类",()=>{
    const onGo=vi.fn();
    const {rerender}=render(<DestinationList {...props} places={groupDestinations([trips[0]])} onGo={onGo}/>);
    fireEvent.click(button("进入"));
    expect(onGo).toHaveBeenCalledWith("青石广场");
    expect(screen.queryByText("尚无去路")).toBeNull();
    rerender(<DestinationList {...props} places={groupDestinations([])}/>);
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("尚无去路")).toBeVisible();
  });
  it("仍在拦路的人可交涉，已离去后不留空的按钮",()=>{
    const places=groupDestinations([{name:"山口",source:"秘境",eventId:"e"}]);
    const onGuard=vi.fn();
    const ev={id:"e",status:"active",guardian:{state:"guarding",name:"守门人",role:"护卫"}} as WorldAutoEvent;
    const {rerender}=render(<DestinationList {...props} places={places} events={[ev]} onGuard={onGuard}/>);
    fireEvent.click(button("说服"));expect(onGuard).toHaveBeenCalledWith("e","persuade");
    rerender(<DestinationList {...props} places={places} events={[]} frozen/>);
    expect(screen.queryByText("迎战")).toBeNull();
    expect(button("前往山口")).toBeDisabled();
  });
});
