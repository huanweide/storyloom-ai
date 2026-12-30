// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { expect, it, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { visitAction, visitView } from "@/core/game/town-visit";
import { parseExtensions, mergeExtensions } from "@/core/game/session-extensions";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { NightActions, NightSequence, nightPicture } from "./NightPanel";

vi.mock("@/core/game/character-card-bus",()=>({requestCharacterCard:vi.fn()}));
vi.mock("./CityPactButton",()=>({CityPactButton:()=>null}));

type Visit = ComponentProps<typeof NightActions>["x"];

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// 构造内存会话，走真实的进门、掷骰及跨时辰逻辑，不创建游戏存档。
function game(skilled = true, residents: Record<string,unknown> = {}) {
  let ext = parseExtensions({ clock: {day: 3, period: 3} });
  const sheets = { 主角: skilled ? {skills:["飞檐步法"],luck:20} : {}, 同伴: {}, 掌柜:{}, ...residents };
  return (op:string,args:Record<string,unknown>={},roll=.999):Visit => {
    const {patch} = visitAction(ext,"主角",sheets,{op,...args},1,roll);
    ext = parseExtensions(mergeExtensions(ext,patch));
    const x = visitView(ext,"主角",sheets);
    return { ...x, v: {...x.v,night:{...x.v.night,seen:[]}},
      entry: {...x.entry,n:{...x.entry.n,seen:[]}},
      residents:[],relics:[],manuscripts:{records:[]},opening:"" } satisfies Visit;
  };
}
const btn = (op:string) => document.querySelector<HTMLButtonElement>('[data-night="' + op + '"]');

it("门外不展示整户名册，能力不足仍可敲门，未发起推演", () => {
  const x=game(false)("enter",{venue:"manor"});
  const name=x.entry.occupants[0];
  x.residents.push({name,age:33,role:"宅主",bio:"不公开的宅籍",voice:"",portrait:"",status:"在住"});
  const act=vi.fn();
  const ui=render(<NightActions x={x} act={act} busy={false}/>);
  expect(nightPicture(x)).toMatch(/manor.webp$/);
  expect(ui.container.textContent).not.toContain(name);
  expect(ui.container.textContent).not.toContain("不公开的宅籍");
  expect(btn("sneak")).toBeDisabled();
  expect(ui.container.textContent).toContain(x.watch.doorReason);
  fireEvent.click(btn("knock")!);
  expect(act.mock.calls).toEqual([["knock"]]);
});

it("门锁用后台记录的技能和剩余次数，一次失败后实际减少，耗尽拒绝再试", () => {
  const go=game();
  const first=go("enter",{venue:"homes",room:"willow"});
  const act=vi.fn();
  const ui=render(<NightActions x={first} act={act} busy={false}/>);
  expect(first.entry.remaining).toBe(2);
  expect(btn("sneak")).not.toBeDisabled();
  expect(ui.container.textContent).not.toContain("二十面骰");
  expect(ui.container.textContent).not.toContain("难度");
  expect(ui.container.textContent).not.toContain("消耗 1 行动");
  const failed=go("sneak",{},0);
  expect(failed.entry.remaining).toBe(1);
  ui.rerender(<NightActions x={failed} act={act} busy={false}/>);
  const receipt=ui.getByRole("status",{name:"上次掷骰结果"});
  expect(receipt.textContent).toContain("骰点 1");
  if(failed.watch.guard) expect(btn("sneak")).toBeNull();
  const exhausted={...failed,watch:{...failed.watch,guard:"",doorReason:"今日机会已尽"},entry:{...failed.entry,remaining:0}};
  exhausted.v.night.kit=2;
  ui.rerender(<NightActions x={exhausted} act={act} busy={false}/>);
  expect(btn("sneak")).toBeDisabled();
  expect(btn("sneakKit")).toBeDisabled();
  fireEvent.click(btn("sneak")!);
  expect(act).not.toHaveBeenCalled();
});

it("进屋后展示现场住户、实龄和角色卡，潜入或睡眠时不能交谈", () => {
  const go=game(true,{花棠:{gender:"女",age:41,title:"住户"}});
  const outside=go("enter",{venue:"homes",room:"mill"});
  const x=go("sneak");
  const name=x.entry.guest.name;
  expect(x.people).toContain(name);
  expect(nightPicture(outside)).not.toBe(nightPicture(x));
  Object.assign(x.watch,{ages:{[name]:41}});
  const act=vi.fn();
  const ui=render(<NightActions x={x} act={act} busy={false} avatars={{[name]:"/face.webp"}}/>);
  const card=ui.getByRole("button",{name:new RegExp(name)});
  expect(card.textContent).toContain("41岁");
  expect(card.querySelector("img")?.getAttribute("src")).toBe("/face.webp");
  fireEvent.click(card);
  expect(requestCharacterCard).toHaveBeenCalledWith(name,expect.objectContaining({age:41}));
  expect(btn("cityTalk")).toBeNull();
  fireEvent.click(btn("withdraw")!);
  expect(act).toHaveBeenCalledWith("withdraw");
  const invited={...x,entry:{...x.entry,infiltrated:false,access:"应邀入内"},sleeping:[name]};
  ui.rerender(<NightActions x={invited} act={act} busy={false}/>);
  expect(btn("cityTalk")).toBeNull();
  ui.rerender(<NightActions x={{...invited,sleeping:[]}} act={act} busy={false}/>);
  fireEvent.click(btn("cityTalk")!);
  expect(act).toHaveBeenCalledWith("cityTalk",{target:name});
});

it("换户、装备、访客和拦查随最新响应切换，收押后不显示门口操作", () => {
  const x=game()("enter",{venue:"homes",room:"bridge"});
  const act=vi.fn();
  const ui=render(<NightActions x={x} act={act} busy={false}/>);
  expect(btn("sneakKit")).toBeNull();
  fireEvent.click(btn("findHome")!);
  expect(act).toHaveBeenCalledWith("findHome");
  x.v.night.kit=1;
  x.roomItems=["夜路图","撬锁工具"];
  ui.rerender(<NightActions x={x} act={act} busy={false}/>);
  expect(btn("sneakKit")).not.toBeNull();
  fireEvent.click(btn("sneakKit")!);
  expect(act).toHaveBeenCalledWith("sneakKit");
  x.watch.guard="巡卫";
  ui.rerender(<NightActions x={x} act={act} busy={false}/>);
  expect(btn("knock")).toBeNull();
  x.watch.held=true;
  ui.rerender(<NightActions x={x} act={act} busy={false}/>);
  expect(ui.container.textContent).toBe("");
});

it("转交宅契须核对收件人，临时改人不会误交", () => {
  const x=game()("enter",{venue:"manor"});
  Object.assign(x.entry,{mine:true,outside:false,giftCandidates:["同伴","掌柜"]});
  const act=vi.fn();
  const ui=render(<NightActions x={x} act={act} busy={false}/>);
  const select=ui.getByLabelText("受赠人");
  fireEvent.change(select,{target:{value:"同伴"}});
  fireEvent.click(ui.getByText("赠送地契"));
  expect(ui.getByText("交契给同伴")).toBeTruthy();
  fireEvent.change(select,{target:{value:"掌柜"}});
  expect(btn("deedGift")).toBeNull();
  expect(act).not.toHaveBeenCalled();
  fireEvent.click(ui.getByText("赠送地契"));
  fireEvent.click(btn("deedGift")!);
  expect(act.mock.calls).toEqual([["deedGift",{target:"掌柜"}]]);
});

it("现场见闻从选项或输入继续，离席的谈话对象只能结束，不能重复推进", () => {
  const x=game()("enter",{venue:"homes",room:"bridge"});
  const act=vi.fn();
  x.v.night.scene={text:"有人说话。",choices:["等一等"],title:"隔窗",step:1,guest:"",seed:"",proposal:"",history:[],clue:"旧账"};
  const ui=render(<><NightActions x={x} act={act} busy={false}/><NightSequence x={x} act={act} busy={false}/></>);
  expect(btn("observe")).toBeNull();
  fireEvent.click(document.querySelector("[data-branch]")!);
  const input=ui.getByLabelText("自定行动");
  fireEvent.change(input,{target:{value:"  问问来意  "}});
  fireEvent.submit(input.closest("form")!);
  fireEvent.click(btn("listen")!);
  expect(act.mock.calls).toEqual([["followScene",{index:0}],["improvise",{custom:"问问来意"}],["listen"]]);
  x.v.night.scene.seed="cityTalk";
  x.v.night.scene.guest="已离场的人";
  ui.rerender(<NightSequence x={x} act={act} busy={false}/>);
  expect(document.querySelector("[data-branch]")).toBeNull();
  expect(ui.queryByLabelText("自定行动")).toBeNull();
  fireEvent.click(btn("endScene")!);
  expect(act).toHaveBeenLastCalledWith("endScene");
});

it("裴宅门环与巡卫实现在中央站位，现场不重复出键，换场卸载干净", () => {
  const x = game()("enter",{venue:"manor"});
  const act = vi.fn();
  const who = "林巡卫";
  x.people = [who];
  x.watch.patrol = [who];
  x.watch.ages[who] = 37;
  const scene = (busy:boolean) => <div className="town-stage">
    <div className="stage-space" />
    <div className="stage-actions"><NightActions x={x} act={act} busy={busy}/></div>
  </div>;
  const ui=render(scene(true));
  expect(btn("knock")).toBeDisabled();
  expect(ui.container.querySelectorAll("[data-night=knock]")).toHaveLength(1);
  expect(btn("knock")?.closest(".stage-space")).not.toBeNull();
  expect(ui.container.querySelector(".stage-space")?.textContent).toContain("37岁");
  expect(ui.container.querySelector(".stage-space")?.textContent).toContain("巡夜");
  ui.rerender(scene(false));
  fireEvent.click(btn("knock")!);
  expect(act.mock.calls).toEqual([["knock"]]);
  ui.rerender(<div className="town-stage"><div className="stage-space" /></div>);
  expect(btn("knock")).toBeNull();
  expect(ui.container.querySelector(".nv-cast")).toBeNull();
});

it("行囊清单截断时不误报必败，完整清单才展示确切门槛", () => {
  const x=game()("enter",{venue:"homes",room:"bridge"});
  Object.assign(x.entry,{skill:2,luck:0,dc:23});
  const act=vi.fn();
  const ui=render(<NightActions x={x} act={act} busy={false}/>);
  expect(btn("sneak")).toBeDisabled();
  x.roomItems=Array.from({length:50},(_,i)=>"物品"+i);
  ui.rerender(<NightActions x={x} act={act} busy={false}/>);
  expect(btn("sneak")).not.toBeDisabled();
  expect(ui.container.textContent).not.toContain("难度");
});

it("客房房钱不足与大堂背囊已满时不下单，已租住才给安寝入口", () => {
  const go=game();
  const act=vi.fn();
  const lobby=go("enter",{venue:"inn",room:"lobby"});
  lobby.v.night.kit=5;
  const ui=render(<NightActions x={lobby} act={act} busy={false}/>);
  expect(btn("buyKit")).toBeDisabled();
  const x=go("enter",{venue:"inn",room:"plum"});
  ui.rerender(<NightActions x={x} act={act} busy={false} wallet={29}/>);
  expect(btn("rent")).toBeDisabled();
  expect(btn("sleepInn")).toBeNull();
  ui.rerender(<NightActions x={x} act={act} busy={false} wallet={30} currency="银钱"/>);
  expect(btn("rent")?.textContent).toContain("30 银钱");
  fireEvent.click(btn("rent")!);
  expect(act.mock.calls).toEqual([["rent"]]);
  x.entry.paid=true;
  x.entry.outside=false;
  ui.rerender(<NightActions x={x} act={act} busy={false}/>);
  expect(btn("rent")).toBeNull();
  fireEvent.click(btn("sleepInn")!);
  expect(act).toHaveBeenLastCalledWith("sleepInn");
});

it("场内谈话只走交谈动作，提交后按最新回应禁用已完结的分支", () => {
  const x=game()("enter",{venue:"homes",room:"mill"});
  const actor=x.entry.guest.name;
  x.entry.outside=false;
  x.people=[actor];
  x.sleeping=[];
  x.v.night.scene={text:"来访何事？",choices:["道明来由"],title:"门前客",step:1,
    guest:actor,seed:"cityTalk",proposal:"",history:[],clue:""};
  const act=vi.fn();
  const ui=render(<NightSequence x={x} act={act} busy={false}/>);
  fireEvent.click(document.querySelector("[data-branch]")!);
  const input=ui.getByLabelText("自定行动");
  fireEvent.change(input,{target:{value:"问起旧账"}});
  fireEvent.submit(input.closest("form")!);
  expect(act.mock.calls).toEqual([["cityNext",{index:0}],["cityImprovise",{custom:"问起旧账"}]]);
  expect(btn("listen")).toBeNull();
  x.v.night.scene.choices=[];
  ui.rerender(<NightSequence x={x} act={act} busy={false}/>);
  expect(ui.queryByLabelText("自定行动")).toBeNull();
  expect(btn("endScene")).not.toBeNull();
});

it("见闻反复加载及换回合都只展示一份正文，输入区在换回合后清空",()=>{
  const x=game()("enter",{venue:"market",room:"board"});
  const act=vi.fn();
  const turn=(step:number,busy:boolean)=>{
    x.v.night.scene={text:"堂中见闻"+step,choices:["留意"],title:"茶棚",step,
      guest:"",seed:"",proposal:"",history:[],clue:""};
    return <NightSequence x={x} act={act} busy={busy}/>;
  };
  const ui=render(turn(1,false));
  fireEvent.change(ui.getByLabelText("自定行动"),{target:{value:"请教一事"}});
  ui.rerender(turn(1,true));
  ui.rerender(turn(1,false));
  expect(ui.container.querySelectorAll(".nv-lines")).toHaveLength(1);
  expect((ui.getByLabelText("自定行动") as HTMLInputElement).value).toBe("请教一事");
  ui.rerender(turn(2,false));
  expect(ui.container.querySelectorAll(".nv-lines")).toHaveLength(1);
  expect(ui.container.textContent).not.toContain("堂中见闻1");
  expect((ui.getByLabelText("自定行动") as HTMLInputElement).value).toBe("");
});
