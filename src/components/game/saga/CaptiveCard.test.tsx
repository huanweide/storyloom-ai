// @vitest-environment jsdom
import {render,screen,fireEvent,cleanup,waitFor} from "@testing-library/react";
import {it,expect,vi,afterEach} from "vitest";
import {CaptiveCard} from "./CaptiveCard";
vi.mock("./WorldCommissions",()=>({ShowPossession:()=>null}));
vi.mock("@/core/game/ledger-bus",()=>({notifyLedgerChanged:vi.fn(),onLedgerChanged:()=>()=>{}}));
vi.mock("@/components/ui/toast",()=>({toastSuccess:vi.fn()}));
const card={name:"徐凤年",me:"阿飞",revision:"before",avatarUrl:"/api/avatar",role:"世子",price:1660,currency:"灵石",
 messages:[],history:[],abilities:[],shown:[],promises:[],fear:12,
 markets:[{venue:"blackmarket",buyer:"陆九爷",here:true},{venue:"rain",here:false,reason:"请先上楼。"}]};
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
it("点头像入口可见问价，先询问再确认，成交用最新版本",async()=>{
 const close=vi.fn();
 const post:any[]=[];
 vi.stubGlobal("fetch",vi.fn(async (_:string,opt:any)=>({json:async()=>{
   if(!opt.body)return {ok:true,card};
   const ask=JSON.parse(opt.body);post.push(ask);
   if(ask.mode==="quote")return {ok:true,card:{...card,revision:"after"},quote:{buyer:"陆九爷",price:1600,available:true,venue:"blackmarket",reason:"我接了。"}};
   return {ok:true,sold:true,message:"已成交"};
 }})));
 render(<CaptiveCard sessionId="s" id="k" startOpen={false} close={close}/>);
 expect(await screen.findByAltText("徐凤年头像")).toHaveAttribute("src","/api/avatar");
 fireEvent.click(screen.getByRole("button",{name:"问价"}));
 expect(post).toHaveLength(0);
 fireEvent.click(screen.getByRole("button",{name:"向陆九爷问价"}));
 expect(await screen.findByText("我接了。")).toBeVisible();
 expect(post).toHaveLength(1);
 fireEvent.click(screen.getByRole("button",{name:"确认交人"}));
 await waitFor(()=>expect(close).toHaveBeenCalledOnce());
 expect(post[1]).toMatchObject({mode:"sell",venue:"blackmarket",buyer:"陆九爷",price:1600,revision:"after"});
});
it("从店里打开可直接询价，拒绝无成交按钮",async()=>{
 vi.stubGlobal("fetch",vi.fn(async (_:string,opt:any)=>({json:async()=>({ok:true,card,...(opt.body?{quote:{buyer:"陆九爷",price:0,venue:"blackmarket",reason:"怕北凉找上门。",available:false}}:{})})})));
 render(<CaptiveCard sessionId="s" id="k" startOpen={false} startTrade close={()=>{}}/>);
 fireEvent.click(await screen.findByRole("button",{name:"向陆九爷问价"}));
 expect(await screen.findByText("怕北凉找上门。")).toBeVisible();
 expect(screen.queryByText("确认交人")).toBeNull();
});

it("直接对话用同一输入框，输入法回车不误发，按回车发送",async()=>{
 const writes:any[]=[];
 vi.stubGlobal("fetch",vi.fn(async (_:string,opt:any)=>({json:async()=>{
   if(opt?.body)writes.push(JSON.parse(opt.body));
   return {ok:true,card};
 }})));
 render(<CaptiveCard sessionId="s" id="k" startOpen={false} close={()=>{}}/>);
 const box=await screen.findByRole("textbox",{name:"对话内容"});
 expect(screen.queryByRole("button",{name:"威胁"})).toBeNull();
 fireEvent.change(box,{target:{value:"你平时喜欢吃什么？"}});
 fireEvent.compositionStart(box);fireEvent.keyDown(box,{key:"Enter"});fireEvent.compositionEnd(box);
 fireEvent.keyDown(box,{key:"Enter",shiftKey:true});
 expect(writes).toHaveLength(0);
 fireEvent.keyDown(box,{key:"Enter"});
 await waitFor(()=>expect(writes).toHaveLength(1));
 expect(writes[0]).toMatchObject({mode:"talk",text:"你平时喜欢吃什么？"});
});
it("处置有独立确认，取消不写入，确认后只交割一次",async()=>{
 const writes:any[]=[];
 vi.stubGlobal("fetch",vi.fn(async (_:string,opt:any)=>({json:async()=>{
   if(!opt.body)return {ok:true,card:{...card,actions:["castrate","kill"]}};
   writes.push(JSON.parse(opt.body));
   return {ok:true,killed:true,loot:[{name:"佩刀",quantity:1}],message:"已击杀"};
 }})));
 const close=vi.fn();
 render(<CaptiveCard sessionId="s" id="k" startOpen={false} close={close}/>);
 fireEvent.click(await screen.findByRole("button",{name:"处置"}));
 fireEvent.click(screen.getByRole("button",{name:"阉割"}));
 fireEvent.click(screen.getByRole("button",{name:"取消"}));
 fireEvent.click(screen.getByRole("button",{name:"击杀"}));
 expect(writes).toHaveLength(0);
 fireEvent.click(screen.getByRole("button",{name:"确认击杀"}));
 await waitFor(()=>expect(close).toHaveBeenCalledOnce());
 expect(writes).toEqual([{sessionId:"s",id:"k",mode:"kill",confirm:true}]);
});
it("拜师对方认可后再签，提交的是原约编号",async()=>{
 const writes:any[]=[];
 vi.stubGlobal("fetch",vi.fn(async (_:string,opt:any)=>({json:async()=>{
   if(!opt.body)return {ok:true,card};
   const payload=JSON.parse(opt.body);writes.push(payload);
   return {ok:true,card:{...card,revision:"v2",draft:payload.mode==="propose"?{id:"x",kind:"disciple",terms:"徐凤年拜阿飞为师。",decision:"accept",reply:"我愿意。"}:undefined}};
 }})));
 render(<CaptiveCard sessionId="s" id="k" startOpen={false} close={()=>{}}/>);
 fireEvent.click(await screen.findByRole("button",{name:"立约"}));
 expect(screen.queryByText("签定")).toBeNull();
 fireEvent.click(screen.getByText("递约"));
 fireEvent.click(await screen.findByText("签定"));
 await waitFor(()=>expect(writes[1]).toMatchObject({mode:"sign",draftId:"x",revision:"v2"}));
});
