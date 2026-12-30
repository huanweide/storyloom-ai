import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, unlinkSync } from "node:fs";

// 路由、事务和 Prisma 查询都走实装。替换唯一的数据库入口，不载入项目连接配置。
const sandbox=vi.hoisted(()=>{
  const blocked=vi.fn(()=>{ throw Error("本用例禁止外联或访问模型"); });
  vi.stubGlobal("fetch",blocked);
  return {blocked,file:"",output:"",prompts:[] as string[]};
});
vi.mock("@/core/llm/game-client",()=>({
  getEffectiveConfig:sandbox.blocked, completeText:async (_role:string,prompt:string)=>{sandbox.prompts.push(prompt);return sandbox.output}, createLLMClient:sandbox.blocked,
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
const enter=(id:string)=>act(id,0,"create",{text:"去芦滩吹吹风"});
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
    await denied(id,scene.rev,"add",{text:"前往芦滩"});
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
