// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { BarterDesk } from "./BarterDesk";
import { LivingScene } from "./LivingScene";

vi.mock("@/core/game/ledger-bus",async(importOriginal)=>({
  ...await importOriginal<typeof import("@/core/game/ledger-bus")>(),notifyLedgerChanged:vi.fn(),
}));
const api="/api/game/world/barter";
const sessionId="江湖&1";
const person={
  key:"traveller-first",name:"清和",role:"行商",
  sells:[{key:"offer-first",name:"回风甲",price:12},{key:"offer-second",name:"回风甲",price:15}],
  buys:[{key:"basket-own",name:"夜行衣",price:6}],
  gifts:[{key:"gift-one",name:"青铜锁"},{key:"gift-two",name:"青铜锁"}],
};
const other={...person,key:"traveller-other",sells:[{key:"only",name:"玉扣",price:90}],buys:[],gifts:[]};
const view={rev:"private-revision",place:"野渡",currency:"银两",balance:40,people:[person,other]};
const receipt="清和接下十二两，递过回风甲。";
const after={...view,rev:"updated",balance:28,people:[{...person,sells:[]},other]};
const ok=(v=view,message="")=>Response.json({ok:true,view:v,message});
const no=(error:string,status:number)=>Response.json({ok:false,error},{status});
const request=vi.fn(),changed=vi.fn();
const button=(name:string|RegExp)=>screen.getByRole("button",{name});
const click=(name:string|RegExp)=>fireEvent.click(button(name));
const choose=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
const payload=(i=1)=>JSON.parse(request.mock.calls[i][1].body);
const town={sessionId,spot:"town" as const,onChanged:changed};
const here={sessionId,spot:"field" as const,region:"落石镇",sceneRev:4,onChanged:changed};
async function openTown(){
  const desk=render(<BarterDesk {...town}/>);
  click("当面交易");
  await screen.findByLabelText("交易对象");
  return desk;
}
beforeEach(()=>{
  changed.mockReset();
  request.mockReset().mockImplementation(async(_:string,options:RequestInit)=>
    options.method==="POST"?ok(after,receipt):ok());
  vi.stubGlobal("fetch",request);
});
afterEach(()=>{cleanup();vi.unstubAllGlobals()});

describe("当面交易",()=>{
  it("默认收拢，城内展开只取城内报价，不公开身份键和库存编号",async()=>{
    const desk=render(<BarterDesk {...town}/>);
    expect(request).not.toHaveBeenCalled();
    click("当面交易");
    await screen.findByText("野渡");
    const url=new URL(request.mock.calls[0][0],"http://localhost");
    expect(url.pathname).toBe(api);
    expect(Object.fromEntries(url.searchParams)).toEqual({sessionId,spot:"town"});
    expect(screen.getByText("40 银两")).toBeVisible();
    for(const key of [view.rev,person.key,person.sells[0].key])expect(desk.container.innerHTML).not.toContain(key);
    click("收起交易");
    expect(screen.queryByLabelText("交易对象")).toBeNull();
  });
  it("同名货物和同名人物各按独立身份买一件，不把客户端价格传给后端",async()=>{
    const paid="清和接下十五两，递过回风甲。";
    request.mockResolvedValueOnce(ok()).mockResolvedValueOnce(ok({...after,balance:25},paid));
    await openTown();
    const offers=screen.getAllByRole("button",{name:/买下.*回风甲/});
    expect(offers).toHaveLength(2);
    expect(offers[1]).toHaveAccessibleName(/15 银两/);
    fireEvent.click(offers[1]);
    await screen.findByText(paid);
    expect(request.mock.calls[1][0]).toBe(api);
    expect(payload()).toEqual({sessionId,spot:"town",rev:view.rev,person:person.key,op:"buy",key:"offer-second"});
    expect(screen.getByText("25 银两")).toBeVisible();
    expect(changed).toHaveBeenCalledTimes(1);
  });
  it("卖出只认对方收货清单",async()=>{
    await openTown();
    click("卖出");
    expect(screen.queryByRole("button",{name:/买下.*回风甲/})).toBeNull();
    click(/卖出.*夜行衣.*6 银两/);
    await waitFor(()=>expect(changed).toHaveBeenCalledTimes(1));
    expect(payload()).toEqual({sessionId,spot:"town",rev:view.rev,person:person.key,op:"sell",key:"basket-own"});
  });
  it("相赠必须亲自选物再确认，切人或换页都撤销之前的选择",async()=>{
    await openTown();
    click("赠予");
    expect(button(/确认赠予/)).toBeDisabled();
    const choices=screen.getByLabelText("相赠的物件") as HTMLSelectElement;
    expect(choices.value).toBe("");
    expect(choices.options[1].text).not.toBe(choices.options[2].text);
    choose("相赠的物件","1");
    expect(request).toHaveBeenCalledTimes(1);
    click("买入");click("赠予");
    expect(button(/确认赠予/)).toBeDisabled();
    choose("相赠的物件","0");
    choose("交易对象","1");choose("交易对象","0");click("赠予");
    expect(button(/确认赠予/)).toBeDisabled();
    choose("相赠的物件","1");
    click(/确认赠予/);
    await waitFor(()=>expect(changed).toHaveBeenCalledTimes(1));
    expect(payload()).toEqual({sessionId,spot:"town",rev:view.rev,person:person.key,op:"give",key:"gift-two"});
  });
  it("换到同名第二人清空旧价和输入，不能透支，原话只给当前人",async()=>{
    await openTown();
    const people=screen.getByLabelText("交易对象") as HTMLSelectElement;
    expect(people.options[0].text).not.toBe(people.options[1].text);
    const box=screen.getByLabelText("当面对话");
    expect(box).toHaveAttribute("maxlength","160");
    expect(button("照原话说")).toBeDisabled();
    choose("当面对话","我买下回风甲");
    choose("交易对象","1");
    expect(screen.getByLabelText("当面对话")).toHaveValue("");
    expect(screen.queryByText(/回风甲/)).toBeNull();
    expect(button(/买下.*玉扣/)).toBeDisabled();
    choose("当面对话","  这枚玉扣能便宜些吗？ ");
    click("照原话说");
    await waitFor(()=>expect(changed).toHaveBeenCalledTimes(1));
    expect(payload()).toEqual({sessionId,spot:"town",rev:view.rev,person:other.key,op:"say",text:"这枚玉扣能便宜些吗？"});
  });
  it("本人拒绝时保留未说定的话，不改余额，不虚构收据",async()=>{
    request.mockResolvedValueOnce(ok()).mockResolvedValueOnce(no("这把锁我不收。",400));
    await openTown();
    choose("当面对话","我把青铜锁送给你");
    click("照原话说");
    await screen.findByText("这把锁我不收。");
    expect(screen.getByLabelText("当面对话")).toHaveValue("我把青铜锁送给你");
    expect(screen.getByText("40 银两")).toBeVisible();
    expect(changed).not.toHaveBeenCalled();
  });
  it("连点并收起重开不重复提交，回执保留",async()=>{
    let done!:(r:Response)=>void;
    request.mockResolvedValueOnce(ok()).mockImplementationOnce(()=>new Promise(resolve=>{done=resolve}));
    await openTown();
    const buy=button(/买下.*回风甲.*12 银两/);
    act(()=>{buy.click();buy.click()});
    click("收起交易");click("当面交易");
    expect(request).toHaveBeenCalledTimes(2);
    await act(async()=>done(ok(after,receipt)));
    await screen.findByText(receipt);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("旧价只重读，不自动按新价买",async()=>{
    request.mockResolvedValueOnce(ok()).mockResolvedValueOnce(no("旧价失效。",409))
      .mockResolvedValueOnce(ok({...view,people:[other]}));
    await openTown();
    click(/买下.*回风甲.*12 银两/);
    await screen.findByRole("button",{name:/买下.*玉扣/});
    expect(screen.getByRole("alert")).toHaveTextContent("旧价失效。");
    expect(screen.queryByText(/回风甲/)).toBeNull();
    expect(request.mock.calls.map(([,opts])=>opts.method||"GET")).toEqual(["GET","POST","GET"]);
  });
  it("写入回音中断只重看报价，保留核账提醒，绝不自动重买",async()=>{
    request.mockResolvedValueOnce(ok()).mockRejectedValueOnce(new Error("database stack"))
      .mockResolvedValueOnce(ok(after));
    await openTown();
    click(/买下.*回风甲.*12 银两/);
    await screen.findByText("28 银两");
    expect(screen.getByRole("alert")).toHaveTextContent("核对钱物");
    expect(screen.queryByText(/database stack/)).toBeNull();
    expect(request.mock.calls.filter(([,opts])=>opts.method==="POST")).toHaveLength(1);
  });
  it("交易选项的身份键重号时不凭名称猜测，重新问价后才允许买入",async()=>{
    const broken={...person,sells:[person.sells[0],{...person.sells[0],name:"别的东西"}]};
    request.mockResolvedValueOnce(ok({...view,people:[broken]}));
    render(<BarterDesk {...town}/>);
    click("当面交易");
    await screen.findByRole("alert");
    expect(screen.queryByRole("button",{name:/买下/})).toBeNull();
    click("重看报价");
    await screen.findByRole("button",{name:/买下.*12 银两/});
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("现场版本失效要刷新外场，保留新场景报价",async()=>{
    request.mockResolvedValueOnce(ok()).mockResolvedValueOnce(no("有人已经走了。",409))
      .mockResolvedValueOnce(ok({...view,people:[other]}));
    function Field(){
      const [rev,set]=useState(4);
      return <BarterDesk {...here} sceneRev={rev} onChanged={()=>set(5)}/>;
    }
    render(<Field/>);
    click("当面交易");
    fireEvent.click(await screen.findByRole("button",{name:/买下.*回风甲.*12 银两/}));
    await screen.findByRole("button",{name:/买下.*玉扣/});
    expect(request.mock.calls.at(-1)![0]).toContain("sceneRev=5");
    expect(request.mock.calls.filter(([,opts])=>opts.method==="POST")).toHaveLength(1);
  });
  it("无人可交易或现场缺地址时不得越界开单",async()=>{
    request.mockResolvedValueOnce(ok({...view,people:[]}));
    const desk=render(<BarterDesk sessionId={sessionId} spot="field"/>);
    click("当面交易");
    expect(request).not.toHaveBeenCalled();
    desk.rerender(<BarterDesk {...town}/>);
    click("当面交易");
    await screen.findByText("眼下无人同你交易。");
    expect(screen.queryByLabelText("交易对象")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
  it("切换存档后忽略前一场迟回的报价",async()=>{
    let done!:(r:Response)=>void;
    request.mockImplementationOnce(()=>new Promise(resolve=>{done=resolve})).mockResolvedValueOnce(ok({...view,place:"北城",people:[]}));
    const desk=render(<BarterDesk {...town}/>);
    click("当面交易");
    desk.rerender(<BarterDesk {...town} sessionId="新章"/>);
    click("当面交易");
    await screen.findByText("北城");
    await act(async()=>done(ok()));
    expect(screen.queryByText("野渡")).toBeNull();
  });
});

it("现场行动内成交后由游历重读，翻新版本不丢成交回话，关掉还能退出游历",async()=>{
  const exit=vi.fn();
  let rev=4;
  request.mockImplementation(async(url:string,options:RequestInit)=>{
    if(url==="/api/game/world/encounter"){
      expect(JSON.parse(String(options.body)).op).toBe("read");
      return Response.json({scene:{rev,region:here.region,field:true,art:"forest",site:"s0p0",title:"野渡",
        location:{name:"芦滩",intro:"苇叶翻白。"},actorList:[],log:[],sites:[],intel:[],actions:[]}});
    }
    if(options.method==="POST"){rev=5;return ok(after,receipt)}
    return ok(rev===5?after:view);
  });
  render(<LivingScene sessionId={sessionId} onClose={exit}/>);
  fireEvent.click(await screen.findByRole("button",{name:"选择行动"}));
  click("当面交易");
  fireEvent.click(await screen.findByRole("button",{name:/买下.*回风甲.*12 银两/}));
  await waitFor(()=>expect(request.mock.calls.some(([url])=>url.includes("sceneRev=5"))).toBe(true));
  const body=JSON.parse(request.mock.calls.find(([url,o])=>url===api&&o.method==="POST")![1].body);
  expect(body).toEqual({sessionId,spot:"field",sceneRev:4,region:here.region,rev:view.rev,person:person.key,op:"buy",key:"offer-first"});
  expect(await screen.findByText(receipt)).toBeVisible();
  expect(request.mock.calls.filter(([url])=>url==="/api/game/world/encounter")).toHaveLength(2);
  click("关闭");click("返回游戏本");
  expect(exit).toHaveBeenCalledOnce();
});
