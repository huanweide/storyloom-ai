// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TowerView } from "@/core/game/rain-tower";
import { onLedgerChanged } from "@/core/game/ledger-bus";
import { Gathering, UpperFloor } from "./RainTower";
import { RainDesk } from "./RainDesk";

const response = (mode:string|null) => ({
  ok:true, status:200, json:async()=>({ok:true,offers:[],view:{
    rev:"current",place:"听雨楼",currency:"文",balance:30,goods:[],
    people:mode==="book"?[]:[{id:"speaker",name:"灯下客",role:"客人",offers:[{key:"offer",price:8,lead:"船迟了一日"}]}],
    notes:[{key:"note",claim:"书生已过河",source:"船家",via:[],place:"渡口"}],
  }})
});
const request=vi.fn(async(url:string,init?:RequestInit)=>
  response(init?.body?JSON.parse(String(init.body)).mode:new URL(url,"http://localhost").searchParams.get("mode")));
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype,"showModal",{configurable:true,value(){this.open=true}});
  Object.defineProperty(HTMLDialogElement.prototype,"close",{configurable:true,value(){this.open=false}});
  request.mockClear();
  vi.stubGlobal("fetch",request);
});
afterEach(()=>vi.unstubAllGlobals());

const scene:NonNullable<TowerView["group"]> = {
  token:"table.2",members:[],label:"茶客",mark:"?",urgent:false,hidden:false,
  heard:false,overheard:false,joined:false,word:undefined,quotedBy:undefined,response:undefined,
  said:undefined,prompted:undefined,
};

it("花厅有旁听和藏帘两种动作，口信只按原话出现",()=>{
  const run=vi.fn(async()=>{});
  const props={run,focus:vi.fn(),stamina:3};
  const {rerender}=render(<Gathering g={scene} {...props}/>);
  fireEvent.click(screen.getByRole("button",{name:"旁听"}));
  expect(run).toHaveBeenCalledWith("overhear","table.2",undefined);
  rerender(<Gathering {...props} g={{...scene,overheard:true,quotedBy:"船夫",response:"船要开了。"}}/>);
  expect(screen.queryByRole("button",{name:"旁听"})).not.toBeInTheDocument();
  expect(screen.getByText(/船夫/)).toBeInTheDocument();
  expect(screen.getByText(/船要开了/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:/藏帘/}));
  expect(run).toHaveBeenLastCalledWith("hide","table.2",undefined);
  rerender(<Gathering {...props} g={{...scene,hidden:true,heard:true,word:"明月照归舟"}}/>);
  expect(screen.getByText(/明月照归舟/)).toBeInTheDocument();
  expect(screen.queryByText(/已记|去屏风后|潜伏|此刻可以/)).not.toBeInTheDocument();
});

const floor:TowerView = {
  room:"hall",place:"upper",seal:false,access:true,roster:[],group:undefined,
  phrase:undefined,sponsor:"船家",warning:undefined,last:undefined,
  guard:{label:"覆面守卫",mood:"已验过凭据"},upper:{active:[],done:[],audience:false},
};
const oldBook=[
  {id:"legacy",claim:"淮水边有一座茶棚。",source:"故交",value:9,verdict:"confirmed"},
  {id:"current",claim:"新链原话",source:"船夫",thread:"thread/7",value:88,verdict:"unverified"},
];

it("守卫盘问前不得接触掮客，准入后仍要获印才可私会",async()=>{
  const props={book:oldBook,locked:false,session:"save",run:vi.fn(),open:vi.fn(),intel:vi.fn(),error:""};
  const {rerender}=render(<UpperFloor {...props} t={{...floor,place:"gate",upper:undefined}}/>);
  expect(screen.queryByRole("button",{name:"听闻与打听"})).not.toBeInTheDocument();
  rerender(<UpperFloor {...props} t={floor}/>);
  fireEvent.click(screen.getByRole("button",{name:/情报阁/}));
  const changed=vi.fn();
  const stop=onLedgerChanged(changed);
  try{
    fireEvent.click(screen.getByRole("button",{name:"听闻与打听"}));
    fireEvent.click(await screen.findByRole("button",{name:/买下.*8 文/}));
    await waitFor(()=>expect(changed).toHaveBeenCalledTimes(1));
    const post=request.mock.calls.find(([,opts])=>opts?.method==="POST");
    expect(post?.[0]).toBe("/api/game/world/tidings");
    expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({mode:"broker",op:"buy",key:"offer",sessionId:"save"});
  }finally{stop()}
  expect(screen.queryByText("新链原话")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:/情报簿/}));
  expect(props.intel).toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"楼主内室"}));
  expect(screen.queryByRole("button",{name:"听闻与打听"})).not.toBeInTheDocument();
  expect(screen.getByText(/先拿一份办结/)).toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"抓获 · 问价"})).toBeNull();
  rerender(<UpperFloor {...props} t={{...floor,seal:true,upper:{...floor.upper!,audience:true}}}/>);
  expect(screen.getByRole("button",{name:"抓获 · 问价"})).toBeEnabled();
  fireEvent.click(screen.getByRole("button",{name:"听闻与打听"}));
  const words=await screen.findByRole("textbox",{name:"要说的话"});
  expect(request.mock.calls.at(-1)?.[0]).toBe("/api/game/world/tidings?sessionId=save&mode=host");
  fireEvent.change(words,{target:{value:"那张船票是谁付的？"}});
  fireEvent.click(screen.getByRole("button",{name:"问一句"}));
  await waitFor(()=>expect(words).toHaveValue(""));
  expect(JSON.parse(String(request.mock.calls.at(-1)?.[1]?.body))).toMatchObject({
    mode:"host",op:"ask",sessionId:"save",text:"那张船票是谁付的？"
  });
  rerender(<UpperFloor {...props} t={{...floor,place:"gate",upper:undefined}}/>);
  expect(screen.queryByRole("button",{name:"收起听闻"})).not.toBeInTheDocument();
});

it("情报簿刷新新链和钱袋，旧簿保留操作，不出售新链、不贴真假标签",async()=>{
  let count=0;
  const read=vi.fn(async()=>({ok:true,json:async()=>({
    party:[],here:"临川",clock:{day:2},people:[],balance:++count===1?30:17,currency:"文",book:oldBook,
  })}));
  vi.stubGlobal("fetch",(url:string,init?:RequestInit)=>
    url.startsWith("/api/game/world/rain?")?read():request(url,init));
  render(<RainDesk initialSection="intel" sessionId="save"/>);
  fireEvent.click(await screen.findByRole("button",{name:"听闻与打听"}));
  fireEvent.click(await screen.findByRole("button",{name:"实地查看"}));
  expect(JSON.parse(String(request.mock.calls.at(-1)?.[1]?.body))).toMatchObject({mode:"book",op:"investigate",key:"note"});
  await waitFor(()=>expect(screen.getByText("17 文")).toBeInTheDocument());
  expect(read).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByText(/旧簿/));
  expect(screen.getByText(oldBook[0].claim)).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"出售 27 文"})).toBeEnabled();
  expect(screen.queryByText(/新链原话|属实|不实|圈套|待查|出售 88/)).not.toBeInTheDocument();
});
