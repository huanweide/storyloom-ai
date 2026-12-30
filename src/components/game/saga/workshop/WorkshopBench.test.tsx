// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { transact, workshopView, type CraftContext } from "@/core/game/workshop";
import { advanceWorkshops } from "@/core/game/workshop-story";
import { visitView } from "@/core/game/town-visit";
import { WorkshopBench } from "./WorkshopBench";
import { TownSandbox } from "../TownSandbox";

const idea = "请替我锻一枚玄铁令，背面刻山纹";
const issued = { name:"玄铁令", method:"可作信物，不能号令官军", needs:["玄铁","黄铜"], fee:35, labor:12, days:3, maker:"陆青砚", id:"12" };
const ext = {clock:{day:1,period:0},places:{current:"落石镇"},townVisit:{venue:"merchant-street",room:"sword",zone:"forge"}};
const sheets = {阿青:{name:"阿青"},陆青砚:{name:"陆青砚"}};
function market(){
  return {...workshopView({ext,items:[],sheets,me:"阿青",round:3}),amount:40, currency:"文", news:"刚卖出一把短刀"};
}
beforeEach(()=>{
  Object.defineProperty(HTMLDialogElement.prototype,"showModal",{configurable:true,value(){this.open=true}});
  Object.defineProperty(HTMLDialogElement.prototype,"close",{configurable:true,value(){this.open=false}});
});
afterEach(()=>vi.unstubAllGlobals());

async function openBench(data:object={},restricted="",busy=false,afterPurchase?:object){
  const send=vi.fn(()=>true), carry=vi.fn(), draft=vi.fn(), wait=vi.fn(async()=>{});
  const read=vi.fn(async(_url:string,init?:RequestInit)=>({
    ok:true,json:async()=>({...market(),...(init?.method==="POST"&&afterPurchase ? afterPurchase : data)})
  }));
  vi.stubGlobal("fetch",read);
  render(<WorkshopBench sessionId="test" seed="" onClose={()=>{}} onWait={wait}
    busy={busy} onStory={carry} onSend={send} restricted={restricted} onDraft={draft} />);
  const input=await screen.findByRole("textbox",{name:"委托想法"});
  const issue=screen.getByRole("button",{name:"交给师傅"});
  return {send,carry,draft,read,input,issue,wait};
}

const innovation={
  maker:"陆青砚",knowledge:14,skill:23,insight:"舟行颠簸，须单手佩取。",
  stage:"试制中",client:"秋渡",need:"雾天收缆不伤手",progress:3,goal:8,news:"渡口捎来了试用回话。",
  works:[{id:"rd:9",name:"引缆钩",purpose:"雨中牵缆",day:4,sold:2}],
  shelf:[{id:"wf:91",name:"引缆钩",price:35,purpose:"雨中牵缆"},{id:"wf:96",name:"引缆钩",price:36,purpose:"雨中牵缆"}]
};
function openResearch(){
  fireEvent.click(screen.getByRole("button",{name:/匠人新作/}));
}
it("匠人新作展示本店公开巧思、所求与进度，过往作品不进可学图样",async()=>{
  await openBench({innovation,news:"陆青砚制好「不公开的私样」，留待交付。",quote:issued});
  openResearch();
  expect(screen.queryByText(/不公开的私样|玄铁令/)).not.toBeInTheDocument();
  const plan=screen.getByRole("region",{name:"匠人手记"});
  for(const text of ["陆青砚","学识 14","手艺 23","试制中","秋渡","雾天收缆不伤手","舟行颠簸","渡口捎来"])
    expect(plan).toHaveTextContent(text);
  const progress=screen.getByRole("progressbar",{name:"研制进度"});
  expect(progress).toHaveAttribute("value","3");
  expect(progress).toHaveAttribute("max","8");
  const works=screen.getByRole("region",{name:"往日新作"});
  expect(works).toHaveTextContent(/第 1 年 · 1 月 4 日.*引缆钩.*雨中牵缆.*售出 2 件/);
  expect(screen.queryByRole("textbox",{name:"按现成图样办理"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"图样"}));
  expect(screen.queryByText(/引缆钩/)).not.toBeInTheDocument();
});

it("匠人新作按编号买同名第二件，收到实物后可穿戴转手且不展示未学图样",async()=>{
  const received={name:"引缆钩",effect:{atk:4},price:36,description:"不可见的锻造细节",forShop:true,
    craft:{id:"wf:96",recipe:"rd:9",slot:"held",maker:"陆青砚",history:["陆青砚制于第4日"],work:1,durability:100}};
  const other={...received,name:"别店的雨披",forShop:false,craft:{...received.craft,id:"wf:10",recipe:"rd:2"}};
  const {read,send}=await openBench({innovation},"",false,{amount:4,gear:[received,other],companions:["阿碧"],
    innovation:{...innovation,shelf:innovation.shelf.slice(0,1)},message:"已购入引缆钩"});
  openResearch();
  const purchase=screen.getByRole("button",{name:/买下.*引缆钩.*96.*36 文/});
  fireEvent.click(purchase);
  fireEvent.click(purchase);
  await waitFor(()=>expect(screen.getByRole("button",{name:/随身实物/})).toHaveAttribute("aria-pressed","true"));
  expect(screen.getByText(/第 96 号/)).toBeInTheDocument();
  expect(screen.getByText(/攻 \+4/)).toBeInTheDocument();
  expect(screen.queryByText(/别店的雨披|不可见的锻造细节|研讨图样|不增加攻防/)).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:/转卖/})).toBeEnabled();
  expect(screen.getByRole("combobox",{name:"选择同行人"})).toBeEnabled();
  expect(read).toHaveBeenCalledTimes(2);
  const [url,request]=read.mock.calls[1];
  expect([url,request?.method]).toEqual(["/api/game/world/workshop","POST"]);
  expect(JSON.parse(String(request?.body))).toEqual({op:"buyNovel",id:"wf:96",sessionId:"test",address:market().address,revision:market().revision});
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"穿戴"}));
  await waitFor(()=>expect(screen.getByRole("button",{name:"穿戴"})).toBeEnabled());
  expect(JSON.parse(String(read.mock.calls[2][1]?.body))).toMatchObject({op:"equip",id:"wf:96"});
});

it("匠人新作隔日重读手记，未上架的成品只可查阅",async()=>{
  const data={innovation:{...innovation,shelf:[],works:[] as typeof innovation.works}};
  const {wait,read,send}=await openBench(data);
  openResearch();
  wait.mockImplementationOnce(async()=>{
    data.innovation={...innovation,stage:"掌握",goal:0,progress:0,shelf:[]};
  });
  fireEvent.click(screen.getByRole("button",{name:"等到明早"}));
  expect(await screen.findByText("掌握")).toBeInTheDocument();
  expect(screen.getByRole("region",{name:"往日新作"})).toHaveTextContent("引缆钩");
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:/买下/})).not.toBeInTheDocument();
  expect(wait).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledTimes(2);
  expect(send).not.toHaveBeenCalled();
});

it.each([{stopped:true},{period:3},{restricted:"正在盘查"},{busy:true}])("匠人新作在受限时只读，不能交易或追问 %o",async state=>{
  const {read,send}=await openBench({...state,innovation},state.restricted,state.busy);
  openResearch();
  expect(screen.getByRole("button",{name:"问师傅新作"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"请教灵感"})).toBeDisabled();
  for(const item of screen.getAllByRole("button",{name:/买下/}))expect(item).toBeDisabled();
  expect(read).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
});
it("匠人新作缺钱显示差额，另一件钱数正好仍可购买",async()=>{
  await openBench({innovation,amount:35});
  openResearch();
  expect(screen.getByRole("button",{name:/买下.*96/})).toBeDisabled();
  expect(screen.getByText(/还差 1 文/)).toBeInTheDocument();
  expect(screen.getByRole("button",{name:/买下.*91/})).toBeEnabled();
});
it("匠人新作被抢先买走，重读后不再出售，不自动改买同名新作",async()=>{
  const {read}=await openBench({innovation});
  openResearch();
  read.mockImplementationOnce(async()=>({ok:false,json:async()=>({...market(),error:"这件新作已不在架上"})}));
  read.mockImplementationOnce(async()=>({ok:true,json:async()=>({...market(),innovation:{...innovation,shelf:innovation.shelf.slice(0,1)}})}));
  fireEvent.click(screen.getByRole("button",{name:/买下.*96/}));
  expect(await screen.findByRole("alert")).toHaveTextContent("这件新作已不在架上");
  await waitFor(()=>expect(screen.queryByRole("button",{name:/买下.*96/})).not.toBeInTheDocument());
  expect(screen.getByRole("button",{name:/买下.*91/})).toBeEnabled();
  expect(read.mock.calls.filter(([,request])=>request?.method==="POST")).toHaveLength(1);
});

it("制衣坊从真实研制记录上架，柜台付款购得原物，再穿到身上",async()=>{
  let c:CraftContext={
    me:"阿青",round:1,items:[],
    ext:{clock:{day:1,period:0},places:{current:"落石镇"},economy:{wallet:{amount:400,currency:"文"}},
      townVisit:{venue:"merchant-street",room:"cloth",zone:"pattern",city:{people:{江叶:{needs:{fatigue:88}}}}}},
    sheets:{阿青:{name:"阿青"},江叶:{name:"江叶",role:"脚夫",money:0,location:"落石镇"},
      锦娘:{name:"锦娘",role:"制衣师",knowledge:["裁剪","绗缝","纳底"],skills:["刺绣","织锦"],craftSkill:89,money:50,location:"落石镇"}}
  };
  advanceWorkshops(c,true);
  for(let day=2;day<=10&&!workshopView(c).innovation?.shelf.length;day++){
    c.ext.clock.day=day;
    advanceWorkshops(c,true);
  }
  const shelf=workshopView(c).innovation!.shelf;
  expect(shelf.length).toBeGreaterThan(0);
  const first=shelf[0];
  vi.stubGlobal("fetch",async(_url:string,init?:RequestInit)=>{
    if(init?.method==="POST")c=transact(c,JSON.parse(String(init.body)));
    return {ok:true,json:async()=>workshopView(c)};
  });
  render(<WorkshopBench sessionId="test" seed="" onDraft={()=>{}} onClose={()=>{}} onStory={()=>{}}
    onSend={()=>false} onWait={async()=>{}}/>);
  await screen.findByRole("dialog",{name:"制衣坊"});
  openResearch();
  expect(screen.getByRole("region",{name:"匠人手记"})).toHaveTextContent("锦娘");
  fireEvent.click(screen.getAllByRole("button",{name:/买下/})[0]);
  const wear=await screen.findByRole("button",{name:"穿戴"});
  const owned=workshopView(c).gear.find(item=>item.craft.id===first.id)!;
  expect(owned).toMatchObject({owner:"阿青",forShop:true,name:first.name});
  expect(workshopView(c).amount).toBe(400-first.price);
  expect(screen.getByText(/图样未传授/)).toBeInTheDocument();
  expect(screen.queryByRole("button",{name:/密绗|加固/})).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:/改制/})).toBeEnabled();
  fireEvent.click(wear);
  expect(await screen.findByRole("button",{name:"收起"})).toBeEnabled();
  expect(c.sheets.阿青.attire.worn[owned.craft.slot].itemId).toBe(first.id);
  openResearch();
  expect(screen.getByRole("region",{name:"往日新作"})).toHaveTextContent("售出 1 件");
});

it("任意委托原句直接提交，来历未指明的材料不要求先凑齐",async()=>{
  const {input,send,carry,draft,read,issue}=await openBench();
  expect(issue).toBeDisabled();
  expect(screen.queryByText(/铺中来往/)).not.toBeInTheDocument();
  fireEvent.change(input,{target:{value:idea}});
  expect(draft).toHaveBeenCalledWith(idea);
  fireEvent.click(screen.getByRole("button",{name:"带回推演"}));
  expect(carry).toHaveBeenCalledWith(idea);
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(issue);
  fireEvent.click(issue);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith(idea);
  expect(read).toHaveBeenCalledTimes(1);
});
it.each(["照这个价，托你包办","这单先不做了"])("报价逐项可读，%s 交回正文并带原工单号",async phrase=>{
  const {send,read}=await openBench({quote:issued});
  const panel=screen.getByLabelText("师傅报价");
  for(const text of ["玄铁令","35 文","工钱 12 文","3 日","玄铁、黄铜",issued.method,"陆青砚","工单12"])expect(panel).toHaveTextContent(text);
  fireEvent.click(screen.getByRole("button",{name:phrase}));
  expect(send).toHaveBeenCalledWith(phrase+"（工单12）");
  expect(read).toHaveBeenCalledTimes(1);
});
it.each([{stopped:true},{period:3},{blocked:"先回应盘查"}])("夜间、停工或盘查不发送，也不清空草稿 %o",async ctx=>{
  const {input,send,issue}=await openBench({quote:issued,...ctx},ctx.blocked);
  fireEvent.change(input,{target:{value:idea}});
  expect(issue).toBeDisabled();
  expect(screen.getByRole("button",{name:"照这个价，托你包办"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"这单先不做了"})).toBeDisabled();
  expect(input).toHaveValue(idea);
  expect(send).not.toHaveBeenCalled();
});
it("繁忙时不能发起或确认委托，也不能走旧式等待", async()=>{
  const {input,send,issue}=await openBench({quote:issued,orders:[{id:"order:1",due:2}]}, "", true);
  expect(input).toBeDisabled();
  expect(issue).toBeDisabled();
  expect(screen.getByRole("button",{name:"照这个价，托你包办"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"等到明早"})).toBeDisabled();
  expect(send).not.toHaveBeenCalled();
});
it("制衣坊接收自由裁衣，用原话重试被拒的正文请求", async()=>{
  const {input,send,issue}=await openBench({kind:"cloth",keeper:"云娘"});
  const text="请裁一件暗藏三只内袋的窄袖雨披";
  expect(input).toHaveAttribute("placeholder",expect.stringContaining("斗篷"));
  fireEvent.change(input,{target:{value:text}});
  send.mockReturnValueOnce(false);
  fireEvent.click(issue);
  expect(await screen.findByRole("alert")).toHaveTextContent("委托已留在此处");
  expect(input).toHaveValue(text);
  fireEvent.click(issue);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenLastCalledWith(text);
});
it("停工退款按工单提交，包办单不领取额外原料", async()=>{
  const order={id:"order:3",name:"玄铁令",maker:"陆青砚",used:[],fee:27,due:4,managed:true};
  const {read,send}=await openBench({stopped:true,orders:[order]});
  fireEvent.click(screen.getByRole("button",{name:/委托簿/}));
  const refund=screen.getByRole("button",{name:"退回工料费"});
  expect(refund).toBeEnabled();
  expect(screen.queryByRole("button",{name:"取回原料与工钱"})).not.toBeInTheDocument();
  fireEvent.click(refund);
  await waitFor(()=>expect(refund).toBeEnabled());
  const [url,request]=read.mock.calls.at(-1)!;
  expect([url,request?.method]).toEqual(["/api/game/world/workshop","POST"]);
  expect(JSON.parse(String(request?.body))).toMatchObject({op:"refund",id:order.id,sessionId:"test"});
  expect(send).not.toHaveBeenCalled();
});
it("公开交易按最近在前折叠展示，币种和价格沿用成交记录", async()=>{
  await openBench({trades:[
    {id:"a",buyer:"阿宁",day:2,currency:"银两",price:10,name:"佩剑"},
    {id:"b",buyer:"小云",day:5,currency:"文",price:17,name:"弯刀"}
  ]});
  const heading=screen.getByText(/铺中来往/);
  const panel=heading.closest("details");
  expect(panel).not.toHaveAttribute("open");
  fireEvent.click(heading);
  expect(panel).toHaveAttribute("open");
  expect(panel).toHaveTextContent(/第 1 年 · 1 月 5 日.*小云.*弯刀.*17 文.*第 1 年 · 1 月 2 日.*阿宁.*佩剑.*10 银两/);
  fireEvent.click(screen.getByRole("button",{name:"图样"}));
  expect(screen.getByRole("button",{name:"问价与工序"})).toBeInTheDocument();
});
it("铺内缺料只拦确认，不吞掉已有的图样",async()=>{
  await openBench({quote:issued,stock:market().stock.map(m=>({...m,count:0}))});
  expect(screen.getByText(/铺里暂缺/)).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"照这个价，托你包办"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"这单先不做了"})).toBeEnabled();
});
it("钱不够仍可放弃，包办单到期自动交付，旧委托保留手领",async()=>{
  const order={id:"order:3",name:"玄铁令",maker:"陆青砚",used:[],fee:27,due:4};
  await openBench({amount:1,quote:issued,orders:[{...order,managed:true},{...order,id:"order:4",name:"寒泉剑",due:1}]});
  expect(screen.getByRole("button",{name:"照这个价，托你包办"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"这单先不做了"})).toBeEnabled();
  fireEvent.click(screen.getByRole("button",{name:/委托簿/}));
  expect(screen.getByText(/包办.*自动交付/)).toBeInTheDocument();
  expect(screen.getAllByRole("button",{name:"领取成品"})).toHaveLength(1);
  expect(screen.getByText(/刚卖出一把短刀/)).toBeInTheDocument();
});
it.each(["工坊","现场"])("城镇%s到 ScenePlayBar 只送一次正式 actionText，失败后原话留在输入框",async entry=>{
  const base=visitView(ext,"阿青",sheets);
  const v={...base,manuscripts:{records:[]},residents:[],relics:[],opening:""};
  const posts=vi.fn();
  vi.stubGlobal("fetch",async (url:string,init?:RequestInit)=>{
    if(url.startsWith("/api/game/world/town?"))return {ok:true,json:async()=>({ok:true,visit:v,cards:[],capsules:[],wallet:{amount:40,currency:"文"},attitude:{}})};
    if(url.startsWith("/api/game/world/workshop?"))return {ok:true,json:async()=>market()};
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      // 进铺和返回现场会读取同柜访客。只有空白名单查询不属于这次正文提交。
      if (url === "/api/game/world/encounter" && body.op === "read" &&
          body.sessionId === "test" && body.counter === "sword" && body.rev === 0 &&
          Object.keys(body).every(k => ["op", "sessionId", "counter", "rev"].includes(k))) {
        return {ok:true,json:async()=>({visitors:[],region:"落石镇",rev:0})};
      }
      posts(url,body);
    }
    return {ok:false,json:async()=>({error:"测试断线"})};
  });
  render(<TownSandbox sessionId="test" onClose={()=>{}} />);
  const shop=await screen.findByRole("button",{name:/锻造坊/});
  if(entry==="工坊"){
    fireEvent.click(shop);
    const field=await screen.findByRole("textbox",{name:"委托想法"});
    fireEvent.change(field,{target:{value:idea}});
    fireEvent.click(screen.getByRole("button",{name:"交给师傅"}));
  }else{
    // 画面载入失败也能从场内实物开口，不会被旧配方栏截走。
    fireEvent.error(document.querySelector(".ts-bg-img")!);
    fireEvent.click(await screen.findByRole("button",{name:/查看现场行动/}));
    const field=await screen.findByRole("textbox",{name:"现场自由推演"});
    fireEvent.change(field,{target:{value:idea}});
    fireEvent.click(screen.getByRole("button",{name:"发送推演"}));
  }
  await waitFor(()=>expect(posts).toHaveBeenCalledWith("/api/game/action",expect.objectContaining({actionText:idea,townScene:true,actionType:"custom",sessionId:"test"})));
  expect(posts).toHaveBeenCalledTimes(1);
  expect(await screen.findByDisplayValue(idea)).toBeInTheDocument();
});

async function enterWorkshop(retry=false,research=false){
  const base=visitView(ext,"阿青",sheets);
  const visit={...base,manuscripts:{records:[]},residents:[],relics:[],opening:""};
  const actions:string[]=[];
  let offline=retry;
  vi.stubGlobal("fetch",async (url:string,init?:RequestInit)=>{
    if(url.startsWith("/api/game/world/town?"))return {ok:true,json:async()=>({ok:true,visit,cards:[],capsules:[],wallet:{amount:40,currency:"文"},attitude:{}})};
    if(url.startsWith("/api/game/world/workshop?"))return {ok:true,json:async()=>({...market(),innovation:research?innovation:undefined,quote:!research&&actions.length===1?issued:undefined})};
    if(url==="/api/game/action" && init?.method==="POST"){
      if(offline){offline=false;return {ok:false,json:async()=>({error:"测试断线"})}}
      actions.push(JSON.parse(String(init.body)).actionText);
      const event={type:"game_done",currentRound:actions.length,narrative:research?"师傅提起了渡口的来客。":actions.length===1?"师傅报了价。":"这单接下了。",options:[]};
      return new Response("data: "+JSON.stringify(event)+"\n\n");
    }
    return {ok:false,json:async()=>({error:"测试未匹配"})};
  });
  render(<TownSandbox sessionId="test" onClose={()=>{}} />);
  fireEvent.click(await screen.findByTestId("town-play"));
  const previous="先问问隔壁的摊贩";
  fireEvent.change(screen.getByPlaceholderText(/你打算做什么/),{target:{value:previous}});
  fireEvent.click(screen.getByRole("button",{name:"回锻造坊看报价"}));
  const field=await screen.findByRole("textbox",{name:"委托想法"});
  fireEvent.change(field,{target:{value:idea}});
  return {actions,previous};
}

it.each([
  ["问师傅新作","师傅，铺中最近出了什么新作？能讲讲它的用处吗？"],
  ["请教灵感","师傅，近来谁给了你灵感？眼下琢磨到哪一步了？"]
])("匠人新作点「%s」在正文发问一次，保留工坊和正文两份草稿",async(label,phrase)=>{
  const {actions,previous}=await enterWorkshop(false,true);
  openResearch();
  fireEvent.click(screen.getByRole("button",{name:label}));
  expect(await screen.findByText(/师傅提起了渡口/)).toBeInTheDocument();
  expect(actions).toEqual([phrase]);
  expect(await screen.findByDisplayValue(previous)).toBeInTheDocument();
  const back=screen.getByRole("button",{name:"回锻造坊看报价"});
  await waitFor(()=>expect(back).toBeEnabled());
  fireEvent.click(back);
  expect(await screen.findByRole("textbox",{name:"委托想法"})).toHaveValue(idea);
});

it.each([false,true])("正文先谈再付，旧草稿保留，工坊想法收到回执后清除（断线重试 %s）",async retry=>{
  const {actions,previous}=await enterWorkshop(retry);
  fireEvent.click(screen.getByRole("button",{name:"交给师傅"}));
  if(retry){
    await screen.findByText(/测试断线/);
    // 错误先显示，父组件在下一次 effect 中解除忙碌。等到按钮可用再模拟重试。
    const retryButton=screen.getByRole("button",{name:"回锻造坊看报价"});
    await waitFor(()=>expect(retryButton).toBeEnabled());
    fireEvent.click(retryButton);
    expect(await screen.findByRole("textbox",{name:"委托想法"})).toHaveValue(idea);
    fireEvent.click(screen.getByRole("button",{name:"交给师傅"}));
  }
  expect(await screen.findByText(/师傅报了价/)).toBeInTheDocument();
  expect(await screen.findByDisplayValue(previous)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"回锻造坊看报价"}));
  expect(await screen.findByRole("textbox",{name:"委托想法"})).toHaveValue("");
  fireEvent.click(screen.getByRole("button",{name:"照这个价，托你包办"}));
  expect(await screen.findByText(/这单接下了/)).toBeInTheDocument();
  expect(actions).toEqual([idea,"照这个价，托你包办（工单12）"]);
  expect(await screen.findByDisplayValue(previous)).toBeInTheDocument();
});
