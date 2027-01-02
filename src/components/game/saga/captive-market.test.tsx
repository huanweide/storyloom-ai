// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TownMarketDrawer } from "./TownMarketDrawer";

vi.mock("./ScenePlayBar", () => ({ ScenePlayBar: () => null }));
vi.mock("./BlackMarketStoreView", () => ({ BlackMarketStoreView: () => null }));
vi.mock("./WorldCommissions",()=>({ShowPossession:()=>null}));
vi.mock("@/components/ui/toast",()=>({toastSuccess:vi.fn()}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const button=(name:string)=>screen.getByRole("button",{name});
it.each(["black","slave"] as const)("黑市 %s 未问价不暴露，拒收或成交均在同一张卡处理",async tab=>{
  const data = {
    ok:true, me:"阿飞", wallet:{amount:35,currency:"银两"}, attitude:{enforcementAttention:0},
    shops:[], meTags:[], partyMembers:[], partyBuffs:[], blackGoods:[], forSaleSlaves:[], sellablePrisoners:[], captiveOffers:[],
  };
  const captives=[{name:"徐凤年",id:"a",avatarUrl:"/avatar.jpg",role:"世子"},{name:"陆云",id:"b",avatarUrl:"",role:"护卫"}];
  const card={...captives[0],me:"阿飞",revision:"before",fear:12,price:1660,currency:"银两",
    messages:[],history:[],abilities:[],shown:[],promises:[],
    markets:[{venue:"blackmarket",buyer:"陆九爷",here:true}]};
  const willing=tab==="black";
  const reason=willing?"我接了。":"这桩生意得罪不起北凉。";
  const posts:Record<string,string>[]=[];
  const f=vi.fn(async(url:string,opts?:RequestInit)=>{
    if(url.includes("town-market"))return Response.json(data);
    if(!opts?.body)return Response.json(url.includes("id=a")?{ok:true,card}:{ok:true,captives});
    const body=JSON.parse(String(opts.body));
    posts.push(body);
    if(body.mode==="quote")return Response.json({ok:true,card:{...card,revision:"after"},
      quote:{buyer:"陆九爷",price:1600,available:willing,venue:"blackmarket",reason}});
    captives.shift();
    return Response.json({ok:true,sold:true,message:"已成交"});
  });
  vi.stubGlobal("fetch",f);
  render(<TownMarketDrawer light="day" sessionId="s" initialTab={tab} townPlace="牙行" onClose={()=>{}} onChanged={()=>{}}/>);
  const open=await screen.findByRole("button",{name:"抓获 · 问价"});
  expect(f).toHaveBeenCalledTimes(1);
  fireEvent.click(open);
  const choose=await screen.findByRole("button",{name:"向掌柜询价 · 徐凤年"});
  expect(choose.querySelector("img")).toHaveAttribute("src","/avatar.jpg");
  expect(button("向掌柜询价 · 陆云")).toBeVisible();
  fireEvent.click(choose);
  const ask=await screen.findByRole("button",{name:"向陆九爷问价"});
  expect(posts).toHaveLength(0);
  fireEvent.click(ask);
  expect(await screen.findByText(reason)).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({sessionId:"s",mode:"quote",id:"a",venue:"blackmarket"});
  expect(f.mock.calls.filter(([u])=>u.includes("town-market"))).toHaveLength(2);
  if(!willing){
    expect(screen.queryByText("确认交人")).toBeNull();
    return;
  }
  fireEvent.click(button("确认交人"));
  await waitFor(()=>expect(posts).toHaveLength(2));
  expect(posts[1]).toMatchObject({sessionId:"s",mode:"sell",id:"a",price:1600,buyer:"陆九爷",revision:"after"});
  await waitFor(()=>expect(screen.queryByText("确认交人")).toBeNull());
  fireEvent.click(open);
  expect(await screen.findByRole("button",{name:"向掌柜询价 · 陆云"})).toBeVisible();
  expect(screen.queryByText("徐凤年")).toBeNull();
});
