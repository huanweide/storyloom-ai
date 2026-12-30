// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TidingsDesk } from "./TidingsDesk";

const view = {
  rev: "r-hidden", place:"北岸渡口", currency:"银两", balance:36,
  people:[{
    id:"npc-hidden", name:"林舟", role:"舟子", hirePrice:9,
    bids:[{key:"note-hidden",price:5}],
    offers:[{ key:"offer-hidden",lead:"有人见过那艘船",price:12,body:"未付款的正文",truth:"未经披露的标签" }],
  }],
  notes:[{ key:"note-hidden",claim:"桥下有人藏了一把刀",source:"小九",via:["阿叶","许二"],place:"灯市"}],
  goods:[{key:"goods-hidden",name:"断刀"}],
};
const send=vi.fn();
const result=(data:unknown,status=200)=>({ok:status<400,status,json:async()=>data});
const ok=(v:unknown=view,message?:string)=>result({ok:true,view:v,message});
const button=(name:string|RegExp)=>screen.getByRole("button",{name});
const click=(name:string|RegExp)=>fireEvent.click(button(name));
const posted=()=>JSON.parse(send.mock.calls[1][1].body);
const change=vi.fn();
function open(mode:"room"|"broker"|"host"|"book"="room") {
  const desk=render(<TidingsDesk sessionId="a&b" mode={mode} onChanged={change}/>);
  click("听闻与打听");
  return desk;
}
beforeEach(()=>{
  change.mockReset();
  send.mockReset().mockResolvedValueOnce(ok()).mockResolvedValue(ok(view,"我是在桥头听说的。"));
  vi.stubGlobal("fetch",send);
});
afterEach(()=>{ cleanup(); vi.unstubAllGlobals(); });

describe("听闻与打听",()=>{
  it("折起不读，展开只取当前场，未付款的正文、后台编号和标签不进页面",async()=>{
    const desk=render(<TidingsDesk sessionId="a&b" mode="broker"/>);
    expect(send).not.toHaveBeenCalled();
    click("听闻与打听");
    await screen.findByText("有人见过那艘船");
    expect(send.mock.calls[0][0]).toBe("/api/game/world/tidings?sessionId=a%26b&mode=broker");
    const person=view.people[0], offer=person.offers[0];
    for(const secret of [view.rev,person.id,offer.key,offer.body,offer.truth,view.notes[0].key,view.goods[0].key]){
      expect(desk.container.innerHTML).not.toContain(secret);
    }
    expect(button(/买下.*12.*银两/)).toBeEnabled();
    click("收起听闻");
    expect(screen.queryByText("有人见过那艘船")).toBeNull();
    click("听闻与打听");
    await screen.findByText("有人见过那艘船");
    expect(send).toHaveBeenCalledTimes(2);
  });
  it.each([
    ["问一句","ask",{text:"船到哪了？"}],
    ["放出风声","tell",{text:"船到哪了？"}],
    ["亮给对方看","show",{key:"goods-hidden"}],
    ["买下","buy",{key:"offer-hidden"}],
    ["换这条","exchange",{key:"note-hidden",text:"offer-hidden"}],
    ["卖出","sell",{key:"note-hidden"}],
    ["透露这条","share",{key:"note-hidden"}],
    ["追问来路","trace",{key:"note-hidden"}],
    ["托人打听","hire",{key:"note-hidden"}],
    ["实地查看","investigate",{key:"note-hidden"}],
  ] as const)("%s 只传所选内容，成功后给出回话并通知外层",async(label,op,payload)=>{
    open();
    await screen.findByLabelText("交谈对象");
    if(op==="ask"||op==="tell") {
      const box=screen.getByRole("textbox",{name:"要说的话"});
      expect(box).toHaveAttribute("maxlength","160");
      expect(button(label)).toBeDisabled();
      fireEvent.change(box,{target:{value:"  船到哪了？ "}});
    } else if(["buy","sell","exchange"].includes(op)) click("买卖");
    else if(op!=="show")click("听闻");
    if(op==="sell")expect(button(/卖出.*5.*银两/)).toBeEnabled();
    if(op==="hire")expect(button(/托人打听.*9.*银两/)).toBeEnabled();
    click(new RegExp(label));
    await screen.findByText("我是在桥头听说的。");
    expect(send.mock.calls[1][0]).toBe("/api/game/world/tidings");
    expect(send.mock.calls[1][1].method).toBe("POST");
    expect(posted()).toEqual({sessionId:"a&b",mode:"room",rev:view.rev,op,...payload,...op==="investigate"?{}:{person:"npc-hidden"}});
    expect(change).toHaveBeenCalledTimes(1);
  });
  it("书页没有在场人也可独自实地调查，看得见传话路径",async()=>{
    send.mockReset().mockResolvedValueOnce(ok({...view,people:[],goods:[]})).mockResolvedValue(ok());
    open("book");
    await screen.findByText("桥下有人藏了一把刀");
    expect(document.body.textContent).toMatch(/小九.*阿叶.*许二/);
    expect(screen.queryByLabelText("交谈对象")).toBeNull();
    expect(screen.queryByRole("button",{name:"追问来路"})).toBeNull();
    click("实地查看");
    await waitFor(()=>expect(change).toHaveBeenCalledTimes(1));
    expect(posted()).toEqual({sessionId:"a&b",mode:"book",rev:view.rev,op:"investigate",key:"note-hidden"});
  });
  it("无人无货无听闻时不虚构线索，不主动写入，仍能离开",async()=>{
    send.mockReset().mockResolvedValue(ok({...view,people:[],notes:[],goods:[]}));
    open();
    await screen.findByText("眼下没有记下的听闻。");
    expect(screen.queryByRole("textbox")).toBeNull();
    click("收起听闻");
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("余额不足、不报价均不代扣钱。选择其他人不带过去先前的话或价签",async()=>{
    const second={id:"p2",name:"阿锦",role:"绣娘",offers:[]};
    send.mockReset().mockResolvedValue(ok({...view,balance:2,people:[...view.people,second]}));
    open("host");
    const who=await screen.findByLabelText("交谈对象");
    fireEvent.change(screen.getByRole("textbox"),{target:{value:"别跟旁人说。"}});
    click("买卖");
    expect(button(/买下.*12/)).toBeDisabled();
    click("听闻");
    expect(button(/托人打听.*9/)).toBeDisabled();
    fireEvent.change(who,{target:{value:"1"}});
    expect(screen.queryByRole("button",{name:/托人打听/})).toBeNull();
    click("买卖");
    expect(screen.queryByRole("button",{name:/卖出|买下|换这条/})).toBeNull();
    click("交谈");
    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("连点和收起重开均不能重发交易，完成后显示新余额",async()=>{
    let done!:(value:ReturnType<typeof ok>)=>void;
    send.mockImplementationOnce(()=>new Promise(resolve=>{ done=resolve; }));
    open("broker");
    const buy=await screen.findByRole("button",{name:/买下/});
    act(()=>{buy.click();buy.click();});
    click("收起听闻");
    click("听闻与打听");
    expect(send).toHaveBeenCalledTimes(2);
    await act(async()=>done(ok({...view,balance:24,rev:"r2"},"收到一封短笺。")));
    await screen.findByText("收到一封短笺。");
    expect(document.body.textContent).toContain("24 银两");
    expect(change).toHaveBeenCalledTimes(1);
  });
  it("旧报价失效仅重读，不重试买入，不残留旧消息",async()=>{
    send.mockResolvedValueOnce(result({ok:false,error:"报价变了"},409))
      .mockResolvedValueOnce(ok({...view,rev:"r2",people:[]}));
    open("broker");
    fireEvent.click(await screen.findByRole("button",{name:/买下/}));
    await waitFor(()=>expect(send).toHaveBeenCalledTimes(3));
    expect(send.mock.calls[2][0]).toContain("?sessionId=");
    expect(screen.queryByText("有人见过那艘船")).toBeNull();
    expect(change).not.toHaveBeenCalled();
  });
  it("切换场次，不渲染上一场迟回的内容",async()=>{
    let done!:(value:ReturnType<typeof ok>)=>void;
    send.mockReset().mockImplementationOnce(()=>new Promise(resolve=>{done=resolve;}))
      .mockResolvedValueOnce(ok({...view,people:[],place:"新城"}));
    const desk=open("broker");
    desk.rerender(<TidingsDesk sessionId="b" mode="book"/>);
    click("听闻与打听");
    await screen.findByText("新城");
    await act(async()=>done(ok()));
    expect(screen.queryByText("北岸渡口")).toBeNull();
  });
  it("网络错误不原样泄露异常，重试只读资料",async()=>{
    send.mockReset().mockRejectedValueOnce(Error("SQL backend xyz")).mockResolvedValueOnce(ok());
    open();
    await screen.findByRole("alert");
    expect(document.body.textContent).not.toContain("SQL");
    click("再听一回");
    await screen.findByLabelText("交谈对象");
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("跨人换消息按双方当前选项提交，报价和原话随之切换",async()=>{
    const second={id:"other",name:"大明",role:"更夫",offers:[
      {key:"a",lead:"后半夜的动静",price:13},{key:"b",lead:"院中的脚印",price:4}],
      bids:[{key:"n2",price:3}]};
    const note={key:"n2",claim:"夜里有人过桥",source:"小顾",place:"集市",via:[]};
    send.mockReset().mockResolvedValueOnce(ok({...view,people:[...view.people,second],notes:[...view.notes,note]}))
      .mockResolvedValueOnce(ok(view,"我拿脚印的事跟你换。"));
    open("broker");
    fireEvent.change(await screen.findByLabelText("交谈对象"),{target:{value:"1"}});
    fireEvent.change(screen.getByLabelText("对方的消息"),{target:{value:"1"}});
    fireEvent.change(screen.getByLabelText("我的听闻"),{target:{value:"1"}});
    expect(button(/买下.*4 银两/)).toBeEnabled();
    expect(button(/卖出.*3 银两/)).toBeEnabled();
    click("换这条");
    await screen.findByText("我拿脚印的事跟你换。");
    expect(posted()).toEqual({sessionId:"a&b",mode:"broker",rev:view.rev,op:"exchange",person:"other",key:"n2",text:"b"});
  });
  it("遇到残缺价签拒绝交易，只能重新读取",async()=>{
    send.mockReset().mockResolvedValueOnce(ok({...view,rev:undefined})).mockResolvedValueOnce(ok());
    open("broker");
    await screen.findByRole("alert");
    expect(screen.queryByRole("button",{name:/买下/})).toBeNull();
    click("再听一回");
    await screen.findByText("有人见过那艘船");
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("写入后断网先核对场内变化，不能用旧价签再买一次",async()=>{
    send.mockRejectedValueOnce(Error("NetworkError")).mockResolvedValueOnce(ok({...view,balance:24,people:[]}));
    open("broker");
    fireEvent.click(await screen.findByRole("button",{name:/买下/}));
    await screen.findByRole("alert");
    expect(screen.queryByRole("button",{name:/买下/})).toBeNull();
    click("再听一回");
    await screen.findByText("24 银两");
    expect(send.mock.calls.map(([,init])=>init.method??"GET")).toEqual(["GET","POST","GET"]);
  });
});
