import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, unlinkSync } from "node:fs";

// 路由、事务和 Prisma 查询都走实装。替换唯一的数据库入口，不载入项目连接配置。
const sandbox=vi.hoisted(()=>{
  const blocked=vi.fn(()=>{ throw Error("本用例禁止外联或访问模型"); });
  vi.stubGlobal("fetch",blocked);
  return {blocked,file:"",output:"",prompts:[] as string[]};
});
vi.mock("@/core/llm/game-client",()=>({
  getEffectiveConfig:async()=>({baseURL:"http://127.0.0.1:3323"}), completeText:async (_role:string,prompt:string)=>{
    sandbox.prompts.push(prompt);
    if (prompt.includes('"阶段"') && prompt.includes('"可选"')) {
      const step=JSON.parse(prompt);
      if(step.阶段==="出招" && step.本人.称呼!=="梁英")
        return JSON.stringify({action:"attack",target:step.对手[0].id,move:"直拳"});
      return JSON.stringify({action:"pass"});
    }
    return sandbox.output;
  }, createLLMClient:sandbox.blocked,
}));
vi.mock("@/lib/prisma",async()=>{
  const {PrismaClient}=await import("@/generated/prisma/client");
  const {PrismaBetterSqlite3}=await import("@prisma/adapter-better-sqlite3");
  const {tmpdir}=await import("node:os"),{join}=await import("node:path");
  const {randomUUID}=await import("node:crypto");
  const {execFileSync}=await import("node:child_process");
  const {DatabaseSync}=await import("node:sqlite");
  sandbox.file=join(tmpdir(),"storyloom-encounter-clock-"+randomUUID()+".db");
  const url="file:"+sandbox.file.replaceAll("\\","/");
  const ddl=execFileSync(process.execPath,[
    "node_modules/prisma/build/index.js","migrate","diff","--from-empty","--to-schema","prisma/schema.prisma","--script",
  ],{encoding:"utf8",env:{...process.env,DATABASE_URL:url,CHECKPOINT_DISABLE:"1",PRISMA_HIDE_UPDATE_MESSAGE:"1"}});
  const db=new DatabaseSync(sandbox.file);
  try { db.exec(ddl); } finally { db.close(); }
  return {prisma:new PrismaClient({adapter:new PrismaBetterSqlite3({url})})};
});

import { prisma } from "@/lib/prisma";
import type { CraftContext, Shop, WorkshopBook } from "@/core/game/workshop";
import type { DistrictView } from "@/core/game/field-district";
import type { GameItem } from "@/core/game/types";
import { tickMarket } from "@/core/game/workshop-market";
import { ledger, tell, hearsay, type Word } from "@/core/game/tidings-network";
import { captureShelf, sendOn, actOnNews } from "@/core/game/tidings-moves";
import { readCurrencyAmount } from "@/core/game/unified-inventory";
import { POST } from "./route";

afterEach(()=>{expect(sandbox.blocked).not.toHaveBeenCalled()});
afterAll(async()=>{
  try { await prisma.$disconnect(); }
  finally {
    if (sandbox.file) for(const suffix of ["","-shm","-wal","-journal"]){
      const file=sandbox.file+suffix;
      if(existsSync(file)) unlinkSync(file);
    }
    vi.unstubAllGlobals();
  }
});

const toJson=(v:unknown)=>JSON.parse(JSON.stringify(v));
const state=(id:string)=>prisma.gameSession.findUniqueOrThrow({where:{id},include:{saga:true,states:{orderBy:{round:"desc"}}}});
const region="落石镇";
// 这几个游人都不曾听过铺里的消息。场景本身不需要传闻。
const district=JSON.stringify({
  title:"芦滩野渡",
  places:["渡口","茶棚","荒井暗窖"].map((name,i)=>({name,art:["river","house","ruins"][i],intro:"芦花开了。"})),
  people:["清和","寻芳","曾显"].map((name,i)=>({
    name,role:"乐师",age:27,gender:"男",voice:"说话很慢",look:"衣角有水渍",
    want:"不愿提起的青瓦债",at:i?1:0,goal:i?1:0,plan:"study",peer:(i+1)%3,pace:4,after:"stay",
  })),
  things:["苇叶哨","山雀铜灯"].map((name,i)=>({
    name,look:"柄上有道磨痕",at:i?2:0,work:1,method:"拭净",skill:"辨声",effect:"trace",change:"水痕已干",
  })),
});
async function seed(id:string){
  expect(sandbox.file).toMatch(/storyloom-encounter-clock-[\da-f-]+\.db$/);
  sandbox.output=district;
  sandbox.prompts.length=0;
  const shop:Shop={kind:"sword",keeper:"洪师傅",city:region,day:2,orders:[],ready:1,stock:{断刃:3,净布:3,泉水:3},news:""};
  const book:WorkshopBook={city:region,shops:[shop],revision:1,skill:{},serial:0};
  const c:CraftContext={me:"阿青",round:3,items:[],sheets:{
    阿青:{name:"阿青",location:region,age:24,money:90},
    洪师傅:{name:"洪师傅",craftPost:region+"/sword",role:"铸剑师",location:region,money:7},
    卢三:{name:"卢三",role:"镖师",location:region,money:120},
    姚五:{name:"姚五",role:"商人",location:region,money:96},
  },ext:{places:{current:region,known:[region,"帝都","芦滩"]},workshops:book,clock:{day:2,period:0,clockVersion:2},economy:{wallet:{amount:90,currency:"银两"}}}};
  tickMarket(c,book,shop,1,2);
  captureShelf(c,shop,2);
  const item=c.items.find(i=>i.craft)!;
  const net=ledger(c),word=net.records.find(r=>r.target?.id===item.craft!.id)!;
  tell(c,word,shop.keeper,"卢三",{kind:"talk"});
  expect(actOnNews(c,word,"卢三","seek")).toBe(true);
  expect(sendOn(c,word,shop.keeper,"姚五")).toBe(true);
  expect(net.jobs.map(j=>[j.kind,j.due-j.at])).toEqual([["seek",2],["carry",2]]);
  await prisma.gameSaga.create({data:{id,title:"野渡小憩",playAsName:c.me,characterSheets:toJson(c.sheets)}});
  await prisma.gameSagaChapter.create({data:{id,sagaId:id,index:1,title:"出行"}});
  await prisma.gameSession.create({data:{id,sagaId:id,sagaChapterId:id,currentRound:3,extensions:toJson(c.ext),
    states:{create:{round:3,playerAction:"进城",narrative:"城门开了。",items:toJson(c.items)}}}});
  return {stockId:item.craft!.id,price:item.price!,wordKey:word.key};
}
function call(id:string,rev:number,op:string,extra:Record<string,unknown>={}){
  return POST(new Request("http://localhost/api/game/world/encounter",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({sessionId:id,rev,op,region,...extra}),
  }));
}
const secret=/雁翎刀|青瓦债|荒井暗窖|山雀铜灯|wf:|made:|洪师傅|卢三|姚五|"jobs"|"records"|"edges"/;
async function act(id:string,rev:number,op:string,extra:Record<string,unknown>={}):Promise<DistrictView>{
  const res=await call(id,rev,op,extra);
  const body=await res.json();
  expect(res.status,body.error).toBe(200);
  expect(JSON.stringify(body)).not.toMatch(secret);
  expect(body.scene?.region).toBe(region);
  return body.scene;
}
const enter=(id:string)=>act(id,0,"create",{text:"芦滩"});
async function denied(id:string,rev:number,op:string,extra:Record<string,unknown>={}){
  const res=await call(id,rev,op,extra);
  expect(res.status).toBeGreaterThanOrEqual(400);
  expect(res.status).toBeLessThan(500);
  expect(await res.text()).not.toMatch(secret);
}
async function saved(id:string){
  const row=await state(id),ext=toJson(row.extensions);
  const bag=row.states[0].items as unknown as GameItem[];
  return {clock:ext.clock,ext,bag,sheets:toJson(row.saga!.characterSheets),shop:ext.workshops.shops[0] as Shop};
}

async function fight(sessionId:string,scene:DistrictView){
  const {POST:battle}=await import("../../battle/route");
  async function send(data:Record<string,unknown>){
    const res=await battle(new Request("http://localhost/api/game/battle",{method:"POST",
      headers:{"content-type":"application/json"},body:JSON.stringify({sagaId:sessionId,sessionId,...data})}));
    const output=await res.json();
    expect(res.ok,JSON.stringify(output.error)).toBe(true);
    return output;
  }
  const help=scene.cooperation!;
  const details={left:["阿青"],right:[help.enemies[0]],site:{id:help.id,rev:scene.rev},mode:"battle",triggerRound:3};
  const preview=await send({...details,action:"preview"});
  let turn=await send({...details,action:"start",confirmation:preview.preview.confirmation});
  for(let i=0;i<75&&!turn.battle.result;i++){
    const f=turn.field;
    const victim=f.fighters.find((n:{side:string;hp:number;out?:boolean})=>n.side==="right"&&n.hp>0&&!n.out);
    const act=f.pending?.target===f.me?{kind:"respond",choice:"counter"}:
      f.queue[0]===f.me?{kind:"attack",target:victim.id}:{kind:"advance"};
    turn=await send({action:"exchange",battleId:f.id,revision:f.revision,...act});
  }
  return turn.battle;
}
describe("人物故事从听闻到再会",()=>{
  const person=(name:string,role:string,skill:string,object:string)=>({
    name,role,age:33,gender:"女",look:"眉骨有一道浅痕",personality:"寡言谨慎",
    background:"封航后靠替船主递送物品谋生",memory:"上月在南岸参加过冬汛救援",
    goal:"要讨回失踪同伴的欠薪",skill,limit:"依赖随身工具，强光下失效",item:object,use:"核实船只归属",
    realm:"练气",wear:"灰布外衫",
  });
  const world={bookName:"潮线",synopsis:"港城实行汛期封航，船只凭印过闸。",lore:[{category:"faction",title:"巡港局",content:"扣住了欠薪名册"}]};
  const captain=person("程望","引水员","辨潮","木尺");
  const foe=person("梁英","巡河人","掌击","号旗");
  const rescue=person("顾苓","测绘员","辨星","铜星盘");
  const quote="顾苓跟我跑了十年船，辨星的手艺最好，身边总有个铜星盘。";
  const first={
    title:"失踪的工钱",focus:"程望",line:"程望带伤跑到芦滩。梁英提棍追来。"+quote,
    people:[captain,foe],cast:["程望","梁英"],hook:"被扣下的账在哪里？",follow:"寻账",
    mentions:[{name:"顾苓",from:"程望",quote,relation:"同船旧友",skill:"辨星",item:"铜星盘"}],
    allies:["程望"],enemies:["梁英"],ongoing:true,
  };
  async function prepare(id:string){
    await seed(id);
    await prisma.gameSaga.update({where:{id},data:{sourceSnapshot:JSON.stringify(world)}});
    return enter(id);
  }
  async function attempt(id:string,rev:number,op:string,data:unknown,extra:Record<string,unknown>={}){
    sandbox.output=JSON.stringify(data);
    const res=await call(id,rev,op,extra);
    const body=await res.json();
    expect(res.status,JSON.stringify(body.error)).toBe(200);
    return body.scene as DistrictView;
  }
  it("人物与事件都从模型来，初始地点、时钟、版本和失败均由服务器核验",async()=>{
    const id="life-origin";
    await seed(id);
    const before=await state(id);
    sandbox.output="{}";
    await denied(id,0,"wait");
    expect(await state(id)).toEqual(before);
    const ground={intro:"仓门前排着车",art:"town",near:"南街口",hidden:"废闸"};
    const scene=await attempt(id,0,"wait",{...first,ground});
    expect(scene.location.name).toBe(region);
    expect(scene.clockLabel).toContain("上午");
    expect(JSON.stringify(scene)).not.toContain("废闸");
    const stored=await state(id);
    await denied(id,0,"wait");
    expect(await state(id)).toEqual(stored);
  });
  it("正式卡与物品、口述旧人、临时并肩、分别、离场行动、补卡救援、工作台与跨章",async()=>{
    const id="life-cycle";
    const s=await prepare(id);
    const scene=await attempt(id,s.rev,"wait",first);
    const {readNarrative}=await import("@/core/game/narrative/ledger");
    const {inheritCrossChapterMemory}=await import("@/core/game/session-extensions");
    expect(sandbox.prompts.at(-1)).toContain("汛期封航");
    expect(sandbox.prompts.at(-1)).toContain("芦滩");
    const one=await saved(id);
    expect(one.sheets.程望.experiences[0].chapter).toBe(1);
    expect(one.sheets.程望.abilities).toContain("辨潮");
    expect(one.sheets.顾苓).toBeUndefined();
    expect(one.ext.heard.some((r:{name:string})=>r.name==="顾苓")).toBe(true);
    expect(one.bag.filter(i=>i.owner==="程望"&&i.name==="木尺")).toHaveLength(1);
    expect(scene.cooperation?.allies).toEqual(["程望"]);
    expect(JSON.stringify(scene)).not.toContain("依赖随身工具");
    const ally=scene.actorList.find(a=>a.name==="程望")!;
    await denied(id,scene.rev,"say",{target:ally.key,actorId:"life:impostor",text:"走吧"});
    const battle=await fight(id,scene);
    expect(battle.left).toEqual(["阿青","程望"]);
    expect(battle.outcome).toBe("left");
    const post=await attempt(id,scene.rev,"read",{});
    const win=await state(id);
    expect(toJson(win.saga!.relations).程望.level).toBeGreaterThan(0);
    expect(readNarrative(win.saga!.causality).storylines[0].events.some(e=>e.content.includes("胜"))).toBe(true);
    const away=await attempt(id,post.rev,"say",{
      title:first.title,focus:"程望",cast:["程望"],line:"程望说她去帝都递送欠薪名册，托人给顾苓带信。",
      orders:[{who:"程望",to:"帝都",purpose:"向巡港局追讨欠薪"}],ongoing:true,hook:first.hook,
    },{target:ally.key,actorId:ally.actorId,text:"你去递送名册，我守在这里。"});
    expect(away.actorList.some(a=>a.name==="程望")).toBe(false);
    expect(away.log.at(-1)?.line).toContain("帝都");
    const later=await attempt(id,away.rev,"wait",{
      title:first.title,focus:"梁英",cast:["梁英"],line:"梁英的同伙封了出口。",ongoing:true,hook:first.hook,
    });
    const ret=await attempt(id,later.rev,"wait",{
      title:first.title,focus:"顾苓",cast:["顾苓","梁英"],line:"顾苓收到程望托人送的信，从南岸赶到了芦滩。梁英拦路。",
      people:[{...rescue,memory:"与程望同船十年，在雾中用铜星盘辨星领航",background:"程望的同船旧友，分开后住在南岸",arrival:"程望的信由船夫送到，循约赶来"}],
      allies:["顾苓"],enemies:["梁英"],ongoing:true,hook:first.hook,
    });
    expect(sandbox.prompts.at(-1)).toContain(quote);
    const two=await saved(id);
    expect(two.sheets.程望.location).toBe("帝都");
    expect(two.sheets.顾苓.abilities).toContain("辨星");
    expect(two.sheets.顾苓.background).toContain("程望");
    expect(two.bag.filter(i=>i.owner==="顾苓"&&i.name==="铜星盘")).toHaveLength(1);
    expect(ret.cooperation?.allies).toEqual(["顾苓"]);
    expect(ret.actorList.some(a=>a.name==="程望")).toBe(false);
    const ledger=readNarrative((await state(id)).saga!.causality);
    expect(ledger.storylines).toHaveLength(1);
    expect(ledger.storylines[0].events.length).toBeGreaterThanOrEqual(5);
    expect(inheritCrossChapterMemory(two.ext).fieldStories?.leads[0].quote).toBe(quote);
    const full=await state(id);
    console.info("人生轨迹",JSON.stringify({地点:two.sheets.程望.location,身份:two.sheets.顾苓.role,物品:two.bag.filter(i=>i.owner==="顾苓").map(i=>i.name),事件:ledger.storylines[0].events.map(e=>e.content)}));
    await denied(id,later.rev,"wait");
    expect(await state(id)).toEqual(full);
  },90000);
  it("已在当地的原有人物续用原卡，重读不丢失目标与演员",async()=>{
    const id="life-existing";
    const s=await prepare(id);
    const one=await saved(id);
    const before={...one.sheets.卢三,location:"芦滩",background:"从前做过镖师。"};
    await prisma.gameSaga.update({where:{id},data:{characterSheets:{...one.sheets,卢三:before}}});
    const scene=await attempt(id,s.rev,"wait",{title:"旧镖",focus:"卢三",cast:["卢三"],line:"卢三在芦滩找那口旧箱。",ongoing:true});
    const reread=await attempt(id,scene.rev,"read",{});
    expect(reread.actorList.filter(a=>a.name==="卢三")).toHaveLength(1);
    expect((await saved(id)).sheets.卢三).toEqual(before);
  });
  it("普通旅人口述也能在未来接续，未说出口的本事不入档",async()=>{
    const id="life-ambient";
    const s=await prepare(id);
    const speaker=s.actorList[0];
    const heard={from:speaker.name,quote,name:"顾苓",relation:"旧友",skill:"辨星",item:"铜星盘"};
    const scene=await attempt(id,s.rev,"say",{reply:quote,mentions:[heard]},{target:speaker.key,actorId:speaker.actorId,text:"你还认识谁？"});
    const one=await saved(id);
    expect(one.ext.fieldStories.leads[0].from).toBe(speaker.name);
    expect(one.sheets.顾苓).toBeUndefined();
    await attempt(id,scene.rev,"wait",first);
    expect(sandbox.prompts.at(-1)).toContain(quote);
  });
  it.each([true,false])("致命交锋后可用随身药救急或见证后果，救治=%s",async (rescueNow)=>{
    const id="life-critical-"+rescueNow;
    const s=await prepare(id);
    const row=await state(id);
    const drug={name:"金创药",category:"consumable",source:"药铺",owner:"阿青",quantity:1,acquiredRound:2};
    await prisma.gameState.update({where:{id:row.states[0].id},data:{items:toJson([...(await saved(id)).bag,drug])}});
    const scene=await attempt(id,s.rev,"wait",{...first,mortal:["梁英"],line:first.line+"梁英已经失血过多，随时有性命之忧。"});
    const battle=await fight(id,scene);
    expect(battle.hp.梁英).toBe(0);
    const post=await attempt(id,scene.rev,"read",{});
    expect(post.emergency).toBe("梁英");
    const after=rescueNow?await attempt(id,post.rev,"tend",{}):post;
    if(rescueNow) await denied(id,after.rev,"tend");
    const end=await attempt(id,after.rev,"wait",{title:first.title,focus:"程望",cast:["程望"],line:"程望蹲在岸边收拾散落的行囊。",ongoing:true});
    const result=await saved(id);
    expect(!!result.sheets.梁英.dead).toBe(!rescueNow);
    expect(end.actorList.some(a=>a.name==="梁英")).toBe(rescueNow);
    expect(result.bag.some(i=>i.name==="金创药"&&i.quantity>0)).toBe(!rescueNow);
    if(!rescueNow) {
      expect(result.sheets.梁英.exitRound).toBe(3);
      expect(end.log.some(l=>l.line.includes("离世"))).toBe(true);
      const take=await attempt(id,end.rev,"recover",{});
      await denied(id,take.rev,"recover");
      expect((await saved(id)).bag.filter(i=>i.owner==="阿青"&&i.name==="号旗")).toHaveLength(1);
    }
  });
  it("离开现场后远方伤者照常结算，旁观者与玩家的记忆分开",async()=>{
    const id="life-away";
    const s=await prepare(id);
    const n=await attempt(id,s.rev,"search",{});
    const scene=await attempt(id,n.rev,"wait",{...first,mortal:["梁英"],line:first.line+"梁英失血过多，危在旦夕。"});
    await fight(id,scene);
    const post=await attempt(id,scene.rev,"read",{});
    expect(post.emergency).toBe("梁英");
    const away=await attempt(id,post.rev,"s0p1",{});
    const next=await attempt(id,away.rev,"rest",{});
    const {sheets,ext}=await saved(id);
    expect(sheets.梁英.dead).toBe(true);
    const event=ext.npcEvents.find((e:{line:string})=>e.line.includes("离世"));
    expect(event.knownBy).toContain("程望");
    expect(event.knownBy).not.toContain("阿青");
    expect(JSON.stringify(next)).not.toContain("离世");
    await denied(id,next.rev,"recover");
  });
  it("冲突的旧闻、伪造身份及死者重返都不会写入或扣时",async()=>{
    const id="life-dead";
    const start=await prepare(id);
    const scene=await attempt(id,start.rev,"wait",first);
    sandbox.output=JSON.stringify({...first,people:[{...rescue,skill:"火术",memory:"从未出海"}],focus:"顾苓",cast:["顾苓"],allies:[],enemies:[],mentions:[]});
    const before=await state(id);
    await denied(id,scene.rev,"wait");
    expect(await state(id)).toEqual(before);
    const sheets=toJson(before.saga!.characterSheets);
    sheets.程望.dead=true;
    await prisma.gameSaga.update({where:{id},data:{characterSheets:sheets}});
    const read=await attempt(id,scene.rev,"read",{});
    expect(read.actorList.some(p=>p.name==="程望")).toBe(false);
    expect(read.cooperation).toBeFalsy();
    sandbox.output=JSON.stringify({...first,people:[]});
    await denied(id,read.rev,"wait");
  });
});

describe("跨入口与跨地区游历",()=>{
  it("在铺里打听到渡口，游历立即可选，去过后同步主角、地图与现场",async()=>{
    const id="dock-rumor";
    await seed(id);
    const {ext}=await saved(id);
    const {visitState}=await import("@/core/game/town-visit");
    ext.townVisit=visitState({venue:"merchant-street",room:"sword"});
    ext.tidings.records.push({key:"w"+ ++ext.tidings.serial,actor:"洪师傅",voice:"洪师傅",at:0,
      city:region,place:"铺后院",open:true,claim:"青石渡明日有集。",target:{kind:"site",name:"青石渡",id:"dock"},edges:[]});
    await prisma.gameSession.update({where:{id},data:{extensions:ext}});
    const news=await import("../tidings/route");
    const url="http://localhost/api/game/world/tidings?mode=room&sessionId="+id;
    const before=await (await news.GET(new Request(url))).json();
    const speaker=before.view.people.find((p:{name:string})=>p.name==="洪师傅");
    expect((await call(id,0,"create",{text:"青石渡"})).status).toBe(403);
    const answer=await news.POST(new Request(url,{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({sessionId:id,mode:"room",op:"ask",rev:before.view.rev,person:speaker.id,text:"青石渡有什么消息？"})}));
    expect((await answer.json()).message).toContain("青石渡");
    const heard=await (await call(id,0,"read")).json();
    expect(heard.unlockedDestinations).toContainEqual(expect.objectContaining({name:"青石渡",source:"听闻"}));
    expect(JSON.stringify(heard)).not.toContain("铺后院");
    const there=await act(id,0,"create",{text:"青石渡"});
    const after=await saved(id);
    expect(after.ext.places.current).toBe(there.location.name);
    expect(after.sheets.阿青.location).toBe("青石渡");
    expect(after.ext.places.visits.青石渡).toBe(1);
    expect(after.ext.townVisit.room).not.toBe("sword");
    const {GET}=await import("../../map/route");
    const {NextRequest}=await import("next/server");
    const map=await (await GET(new NextRequest("http://localhost/api/game/map?sessionId="+id))).json();
    expect(map.current).toBe("青石渡");
    expect(map.nodes.青石渡.parent).toBe(region);
  },20000);

  it("初到帝都前先赶路，保留芦滩已探明的茶棚，跨区回访不重建",async()=>{
    const id="two-regions";
    await seed(id);
    const first=await enter(id);
    const read=async(rev:number,op:string,params:Record<string,unknown>={})=>{
      const response=await call(id,rev,op,params);
      const body=await response.json();
      expect(response.status,body.error).toBe(200);
      return body;
    };
    const searched=await read(first.rev,"search");
    const prev=searched.scene.rev;
    const trip=await read(prev,"add",{text:"帝都"});
    expect(trip.journey.to).toBe("帝都");
    expect(trip.scene).toBeNull();
    expect(sandbox.prompts).toHaveLength(1);
    expect((await saved(id)).ext.places.current).toBe(trip.journey.waypoint || "芦滩");
    await denied(id,prev,"add",{text:"帝都"});
    await denied(id,trip.rev,"s0p1");
    async function finish(body:typeof trip){
      for(let n=0;n<6&&body.journey;n++) {
        body=await read(body.rev,"continue",{region:body.region,text:body.journey.interruption?"问路绕行":""});
      }
      return body;
    }
    sandbox.output=district.replace("茶棚","南亭").replace("荒井暗窖","北苑")
      .replace("苇叶哨","黄铜笛").replace("山雀铜灯","白瓷盏");
    const arrived=await finish(trip);
    expect(arrived.scene.region).toBe("帝都");
    expect(arrived.scene.location.name).toBe("帝都");
    expect(arrived.unlockedDestinations).toContainEqual(expect.objectContaining({name:"茶棚",region}));
    expect(arrived.scene.sites.map((s:{name:string})=>s.name)).toEqual(["帝都"]);
    expect(JSON.stringify(arrived)).not.toContain("北苑");
    const reread=await read(0,"read");
    expect(reread.scene.region).toBe("帝都");
    const back=await finish(await read(reread.scene.rev,"add",{region:"帝都",text:"茶棚"}));
    expect(back.scene.location.name).toBe("茶棚");
    expect(back.scene.region).toBe(region);
    expect((await saved(id)).ext.places.current).toBe("茶棚");
    expect(sandbox.prompts).toHaveLength(2);
  });

  it("其他地区已闻的秘境保留原地区，不公开同批生成的未知邻点",async()=>{
    const {knownDestinations}=await import("@/core/game/travel-knowledge");
    const {parseExtensions}=await import("@/core/game/session-extensions");
    const {makeSecretPlace}=await import("@/core/game/world-places");
    const seen=makeSecretPlace({seed:1,round:3,near:"茶棚"});
    const hidden=makeSecretPlace({seed:2,round:3,near:"茶棚",taken:[seen.name]});
    const ext=parseExtensions({
      places:{current:"帝都",known:["帝都",seen.name],fieldRegions:{茶棚:"落石镇"}},
      placeAssets:[seen,hidden],
    });
    const known=knownDestinations(ext,"阿青");
    expect(known.get(seen.name)).toMatchObject({region:"落石镇",source:"秘境"});
    expect(known.has(hidden.name)).toBe(false);
  });
  it("已发现的据点和门内本人获知的据点可见，排除规划、撤销、他人私知",async()=>{
    const {knownDestinations}=await import("@/core/game/travel-knowledge");
    const {parseExtensions}=await import("@/core/game/session-extensions");
    const ext=parseExtensions(null);
    const sites=["北城别院","西岭","幽谷","未建阁","旧祠"].map((name,i)=>({
      name,status:i===3?"planned":i===4?"abandoned":"active",
      knownBy:i===1?["阿青"]:["路人"],discoveredBy:i===0||i>=3?["阿青"]:[],
    }));
    ext.orders=[{name:"云宗",members:[{name:"阿青"}],sites}] as typeof ext.orders;
    expect([...knownDestinations(ext,"阿青").keys()].sort()).toEqual(["北城别院","西岭"].sort());
    expect([...knownDestinations(ext,"访客").keys()]).toEqual([]);
  });
});

describe("游历只通往已闻地点",()=>{
  it("地图和文字行动共用玩家的地点账，屏蔽伪造显式目标、返程和仅世界卡所知的地点",async()=>{
    const id="travel-map";
    await seed(id);
    const sourceSnapshot=JSON.stringify({geoChain:["北域","月宫"],lore:[{category:"geography",title:"月宫",keys:["月宫"],content:"月宫高悬。"}]});
    await prisma.gameSaga.update({where:{id},data:{sourceSnapshot}});
    const {GET}=await import("../../map/route");
    const {NextRequest}=await import("next/server");
    const map=await (await GET(new NextRequest("http://localhost/api/game/map?sessionId="+id))).json();
    expect(Object.keys(map.nodes)).toContain("芦滩");
    expect(Object.keys(map.nodes)).not.toContain("月宫");
    const {POST:action}=await import("../../action/route");
    const before=await state(id);
    for(const body of [
      {travelTo:"月宫"}, {travelTo:"芦滩禁地",actionType:"pass"},
      {townTravel:{kind:"return",returnTo:"月宫"}}, {townTravel:{kind:"depart",destination:"月宫"}},
      {actionText:"前往无名石窟"}, {actionText:"去芦滩禁地"}, {actionText:"前往月宫"}, {actionText:"我去月宫",actionType:"declare"},
    ]) {
      const res=await action(new Request("http://localhost/api/game/action",{
        method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({sessionId:id,actionType:"custom",actionText:"走",scene:{reachable:[{name:"月宫"}]},...body}),
      }));
      expect(res.status,JSON.stringify(body)).toBe(403);
    }
    expect(await state(id)).toEqual(before);
    expect(sandbox.prompts).toHaveLength(0);
  },20000);
  it.each(["芦", "芦滩禁地", "去芦滩吹吹风"])("拒绝拼接或截断的地名 %s",async text=>{
    const id="bad-"+text;
    await seed(id);
    expect((await call(id,0,"create",{text})).status).toBe(403);
    expect(sandbox.prompts).toHaveLength(0);
  });
  it("旧地名链不算听闻，保留现址、亲历、任务与明确获知",async()=>{
    const id="old-places";
    await seed(id);
    const {ext}=await saved(id);
    Object.assign(ext.places,{known:["帝都","芦滩"],visits:{古桥:2},landmarks:["断崖"]});
    await prisma.gameSaga.update({where:{id},data:{sourceSnapshot:JSON.stringify({geoChain:["帝都","古桥"]})}});
    await prisma.gameSession.update({where:{id},data:{extensions:ext}});
    const body=await (await call(id,0,"read")).json();
    expect(body.unlockedDestinations.map((d:{name:string})=>d.name).sort()).toEqual([region,"古桥","断崖","芦滩"].sort());
    expect((await call(id,0,"create",{text:"帝都"})).status).toBe(403);
  });
  it("只认已到本人的完整地点口信，不取消息发生地、他人私信、残句和未来投递",async()=>{
    const id="site-message";
    await seed(id);
    const {ext}=await saved(id);
    ext.worldIntel=[
      {id:"self",claim:"我猜山后有一座密庙",destination:"密庙",source:"自述",verdict:"unverified"},
      {id:"guide",claim:"老渔人说船停在南渡",destination:"南渡",source:"老渔人",verdict:"unverified"},
    ];
    const names=["红桥","白桥","黑桥","黄桥","青桥"];
    ext.tidings={serial:5,jobs:[],records:names.map((name,i)=>({
      key:"w"+(i+1),actor:"张三",voice:"张三",city:region,place:"后院",at:0,open:true,claim:name+"有船",
      target:{kind:"site",id:name,name},
      edges:[{from:"张三",voice:"张三",to:i===1?"李四":"阿青",kind:"talk",said:i===4?"有船":name+"有船",at:i===3?999:0,open:false,partial:i===2}],
    }))};
    await prisma.gameSession.update({where:{id},data:{extensions:ext}});
    const body=await (await call(id,0,"read")).json();
    expect(body.unlockedDestinations.map((d:{name:string})=>d.name).sort()).toEqual([region,"帝都","芦滩","红桥","南渡"].sort());
    const scene=await act(id,0,"create",{text:"红桥"});
    expect(scene.location.name).toBe("红桥");
  });
  it("情报簿不能凭自述跳转，允许原地查证和独立口信印证",async()=>{
    const {intelAction,noteIntel}=await import("@/core/game/world-intelligence");
    const self=noteIntel([],{claim:"听说山后有一座密庙",source:"自述",destination:"密庙"});
    const ctx={session:"travel",party:[],available:[],current:region,round:1};
    expect(()=>intelAction(self,self[0].id,"depart",ctx)).toThrow();
    expect(intelAction(self,self[0].id,"depart",{...ctx,current:"密庙"}).destination).toBe("密庙");
    const verified=noteIntel(self,{claim:"密庙里点着灯火",source:"行人",destination:"密庙"});
    expect(intelAction(verified,self[0].id,"depart",ctx).destination).toBe("密庙");
  });
  it("已入场可按完整地名另行前往，重名时回访旧场景",async()=>{
    const id="known-add";
    await seed(id);
    const first=await enter(id);
    sandbox.output=district.replace("茶棚","南亭").replace("荒井暗窖","北苑")
      .replace("苇叶哨","黄铜笛").replace("山雀铜灯","白瓷盏");
    const {ext}=await saved(id);
    ext.places.known.push("柳亭");
    await prisma.gameSession.update({where:{id},data:{extensions:ext}});
    const next=await act(id,first.rev,"add",{text:"柳亭"});
    expect(next.location.name).toBe("柳亭");
    await denied(id,next.rev,"add",{text:"芦滩"});
    expect(sandbox.prompts).toHaveLength(2);
    expect((await act(id,next.rev,"s0p0")).location.name).toBe("芦滩");
  });
  it("猜编号和套用旧顺序都无效，察看后可走可回",async()=>{
    const id="discovery";
    await seed(id);
    const scene=await enter(id);
    expect(scene.location.name).toBe("芦滩");
    expect(scene.sites.map(site=>site.id)).toEqual(["s0p0"]);
    const [row]=await prisma.$queryRaw<{content:string}[]>`SELECT content FROM FieldStory WHERE sessionId=${id}`;
    const book=JSON.parse(row.content);
    book.areas[0].order.push("s0p1","s0p2","hall");
    await prisma.$executeRaw`UPDATE FieldStory SET content=${JSON.stringify(book)} WHERE sessionId=${id}`;
    const before=await state(id);
    for(const op of ["s0p1","p1","s0p2","hall","loft","add"])await denied(id,scene.rev,op,{text:"芦滩禁地"});
    expect(await state(id)).toEqual(before);
    expect(sandbox.prompts).toHaveLength(1);
    const discovered=await (await call(id,scene.rev,"search")).json();
    expect(discovered.scene.sites.map((site:{name:string})=>site.name)).toEqual(expect.arrayContaining(["茶棚","荒井暗窖"]));
    const next=await (await call(id,discovered.scene.rev,"s0p1")).json();
    expect(next.scene.location.name).toBe("茶棚");
    const back=await (await call(id,next.scene.rev,"s0p0")).json();
    expect(back.scene.location.name).toBe("芦滩");
    const {ext}=await saved(id);
    ext.places.current="茶棚";
    await prisma.gameSession.update({where:{id},data:{extensions:ext}});
    const resumed=await (await call(id,back.scene.rev,"read")).json();
    expect(resumed.scene.location.name).toBe("茶棚");
    expect((await saved(id)).ext.clock).toEqual(ext.clock);
    expect(sandbox.prompts).toHaveLength(1);
  });
});

describe("游历与城镇共用时辰",()=>{
  it.each(["卖给","送给"])("游历原话把西渡实物%s本人，存档只有一份原件和收据，不调用模型判账",async verb=>{
    const id="field-spoken-"+verb;
    await seed(id);
    let scene=await enter(id);
    scene=await act(id,scene.rev,"take0");
    const actor=scene.actorList.find(p=>p.name==="清和")!;
    const who={target:actor.key,actorId:actor.actorId};
    const sceneBook=async()=>{
      const [book]=await prisma.$queryRaw<{content:string}[]>`SELECT content FROM FieldStory WHERE sessionId=${id}`;
      return JSON.parse(book.content).areas[0].fields[0];
    };
    const original=await sceneBook(), item=original.id+".0";
    const before=await saved(id);
    const op={...who,text:"我把苇叶哨"+verb+"你"};
    const prompts=sandbox.prompts.length;
    const next=await act(id,scene.rev,"say",op);
    const after=await saved(id), field=await sceneBook();
    const price=verb==="卖给"?6:0;
    expect(after.ext.caravan.trades).toMatchObject([{item,price,from:"阿青",to:actor.actorId}]);
    expect(after.ext.economy.wallet.amount).toBe(before.ext.economy.wallet.amount+price);
    expect(field.actors[0].life.cash).toBe(original.actors[0].life.cash-price);
    expect(field.objects[0]).toMatchObject({owner:actor.actorId,lost:false,price:0});
    expect(field.tick).toBe(original.tick+1);
    expect(after.bag.filter(i=>(i as GameItem & {sceneKey?:string}).sceneKey===item)).toMatchObject([{owner:actor.actorId,quantity:1}]);
    expect(next.log.some(row=>row.line.includes("苇叶哨")&&row.line.includes("清和"))).toBe(true);
    expect(next.log.map(row=>row.line).join("")).not.toMatch(/field:|wf:|rd:/);
    await denied(id,scene.rev,"say",op);
    await act(id,next.rev,"read");
    expect(await saved(id)).toEqual(after);
    expect(sandbox.prompts).toHaveLength(prompts);
  });
  it("禁绝无依据许愿入境与造景（403），未打听地点不可直达",async()=>{
    const id="field-forbid-wish";
    await seed(id);
    const wish=await call(id,0,"create",{text:"天外浮空仙宫"});
    expect(wish.status).toBe(403);
    const wishJson=await wish.json();
    expect(wishJson.error).toContain("无此去路");
    expect(sandbox.prompts).toHaveLength(0);
  });
  it("首次造场算一次，读场、旧版本、失败行动均不凑足第三步",async()=>{
    const id="field-clock";
    await seed(id);
    const empty=await call(id,0,"read");
    expect(await empty.json()).toMatchObject({scene:null,region,rev:0});
    let scene=await enter(id);
    const old=scene.rev;
    scene=await act(id,scene.rev,"rest");
    for(let i=0;i<3;i++)scene=await act(id,scene.rev,"read");
    await denied(id,old,"rest");
    await denied(id,scene.rev,"s0p2");
    // 已经调用到造场环节，模型却只回半份资料。此时也不能先把第三步记掉。
    const unchanged=await state(id);
    sandbox.output="{}";
    await denied(id,scene.rev,"add",{text:region});
    expect(await state(id)).toEqual(unchanged);
    const before=await saved(id);
    expect(before.clock).toMatchObject({day:2,period:0});
    expect(before.ext.tidings.jobs).toHaveLength(2);
    scene=await act(id,scene.rev,"rest");
    expect((await saved(id)).clock).toMatchObject({day:2,period:1});
    await act(id,scene.rev,"read");
    expect((await saved(id)).clock).toMatchObject({day:2,period:1});
    expect(sandbox.prompts).toHaveLength(2);
  });
  it("第六步买家赶到并带走原件，另一人收到转述，双方钱袋和穿戴随档落账",async()=>{
    const id="field-seek";
    const {stockId,price,wordKey}=await seed(id);
    let scene=await enter(id);
    for(let n=2;n<=5;n++)scene=await act(id,scene.rev,"rest");
    const before=await saved(id);
    expect(before.bag.find(i=>i.craft?.id===stockId)?.owner).toBe("洪师傅");
    expect(hearsay(before.ext,"姚五")).toHaveLength(0);
    scene=await act(id,scene.rev,"rest");
    const after=await saved(id);
    expect(after.bag.filter(i=>i.craft?.id===stockId)).toMatchObject([{owner:"卢三",equipped:true}]);
    expect(after.sheets.卢三.attire.worn.held.itemId).toBe(stockId);
    expect(after.sheets.卢三.money).toBe(120-price);
    expect(after.sheets.洪师傅.money).toBe(7+price);
    expect(readCurrencyAmount(after.bag,"洪师傅","银两")).toBe(7+price);
    expect(readCurrencyAmount(after.bag,"卢三","银两")).toBe(120-price);
    expect(after.ext.economy.wallet.amount).toBe(90);
    expect(after.clock).toMatchObject({day:2,period:2});
    expect(after.shop.market?.receipts.filter(t=>t.id===stockId)).toMatchObject([{buyer:"卢三",price}]);
    const r=after.ext.tidings.records.find((w:Word)=>w.key===wordKey) as Word;
    expect(r.edges.filter(e=>e.to==="姚五")).toMatchObject([{kind:"relay",from:"洪师傅"}]);
    expect(after.ext.tidings.jobs).toHaveLength(0);
    await act(id,scene.rev,"read");
    expect(await saved(id)).toEqual(after);
  });
  it("异地读不到先前的场，旧场指令和旧版本均无权走时",async()=>{
    const id="field-region";
    await seed(id);
    const scene=await enter(id);
    const now=await state(id),ext=toJson(now.extensions);
    ext.places.current="帝都";
    await prisma.gameSession.update({where:{id},data:{extensions:ext}});
    const before=await state(id);
    const remote=await call(id,scene.rev,"read");
    expect(await remote.json()).toMatchObject({region:"帝都",scene:null,rev:scene.rev});
    await denied(id,scene.rev,"rest");
    await denied(id,0,"create",{region:"帝都",text:"到城外走走"});
    expect(await state(id)).toEqual(before);
    expect(sandbox.prompts).toHaveLength(1);
  });
  it("无消息来源的游人不能借用城镇私下口信，模型答不出也不补造传闻",async()=>{
    const id="field-quiet";
    await seed(id);
    const scene=await enter(id);
    const actor=scene.actorList.find(p=>p.name==="清和")!;
    expect(scene.intel).toEqual([]);
    sandbox.output=JSON.stringify({reply:"这件事我说不准。",intent:"hear"});
    const answer=await act(id,scene.rev,"say",{target:actor.key,actorId:actor.actorId,text:"可听过铺里的消息？"});
    expect(sandbox.prompts.at(-1)).not.toMatch(secret);
    expect(answer.intel).toEqual([]);
    expect(answer.log.some(row=>row.line.includes("我说不准"))).toBe(true);
    const stored=await saved(id);
    expect(hearsay(stored.ext,"阿青").map(w=>w.claim).join("")).not.toContain("雁翎刀");
    expect(stored.clock).toMatchObject({day:2,period:0});
  });
});
