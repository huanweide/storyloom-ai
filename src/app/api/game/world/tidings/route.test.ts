import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { existsSync, unlinkSync } from "node:fs";

// 路由、事务和 Prisma 查询都走实装。替换唯一的数据库入口，不载入项目连接配置。
const sandbox=vi.hoisted(()=>{
  const blocked=vi.fn(()=>{ throw Error("本用例禁止外联或访问模型"); });
  vi.stubGlobal("fetch",blocked);
  return {blocked,file:""};
});
vi.mock("@/core/llm/game-client",()=>({
  getEffectiveConfig:sandbox.blocked, completeText:sandbox.blocked, createLLMClient:sandbox.blocked,
}));
vi.mock("@/lib/prisma",async()=>{
  const {PrismaClient}=await import("@/generated/prisma/client");
  const {PrismaBetterSqlite3}=await import("@prisma/adapter-better-sqlite3");
  const {tmpdir}=await import("node:os"),{join}=await import("node:path");
  const {randomUUID}=await import("node:crypto");
  const {execFileSync}=await import("node:child_process");
  const {DatabaseSync}=await import("node:sqlite");
  sandbox.file=join(tmpdir(),"storyloom-tidings-"+randomUUID()+".db");
  const url="file:"+sandbox.file.replaceAll("\\","/");
  const ddl=execFileSync(process.execPath,[
    "node_modules/prisma/build/index.js","migrate","diff","--from-empty","--to-schema","prisma/schema.prisma","--script",
  ],{encoding:"utf8",env:{...process.env,DATABASE_URL:url,CHECKPOINT_DISABLE:"1",PRISMA_HIDE_UPDATE_MESSAGE:"1"}});
  const db=new DatabaseSync(sandbox.file);
  try { db.exec(ddl); } finally { db.close(); }
  return {prisma:new PrismaClient({adapter:new PrismaBetterSqlite3({url})})};
});

import { prisma } from "@/lib/prisma";
import { captureShelf } from "@/core/game/tidings-moves";
import { ledger } from "@/core/game/tidings-network";
import type { NewsContext, projectNews } from "@/core/game/tidings-trade";
import { visitState, visitView } from "@/core/game/town-visit";
import { noteIntel } from "@/core/game/world-intelligence";
import { tickMarket } from "@/core/game/workshop-market";
import { patterns, produce } from "@/core/game/workshop-patterns";
import type { Shop, WorkshopBook } from "@/core/game/workshop";
import { readCurrencyAmount } from "@/core/game/unified-inventory";
import type { GameItem } from "@/core/game/types";
import { GET as readExtensions } from "../../extensions/route";
import { POST as visit } from "../visit/route";
import { GET, POST } from "./route";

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

type View=ReturnType<typeof projectNews> & {rev:string};
const endpoint="http://localhost/api/game/world/tidings";
const request=(body:unknown,url=endpoint)=>new NextRequest(url,{
  method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
});
const get=(sessionId:string,mode="room")=>GET(new NextRequest(endpoint+"?"+new URLSearchParams({sessionId,mode})));
const post=(sessionId:string,v:View,action:Record<string,unknown>,mode="room")=>
  POST(request({sessionId,mode,rev:v.rev,...action}));
async function success(response:Response):Promise<{ok:true;view:View;message?:string}>{
  const data=await response.json();
  expect(response.status,JSON.stringify(data).slice(0,220)).toBe(200);
  expect(data.ok).toBe(true);
  expect(data.view.rev).toEqual(expect.any(String));
  expect(data.view.rev).not.toBe("");
  expect(JSON.stringify(data)).not.toMatch(/wf:|made:|"target"|"event"|"jobs"|"records"|"edges"|"verdict"|"thread"|柳伯|密室朱印/);
  return data;
}
async function denied(response:Response){
  expect(response.status).toBeGreaterThanOrEqual(400);
  expect(response.status).toBeLessThan(500);
  const data=await response.json();
  expect(data.ok).toBe(false);
  expect(data.view).toBeUndefined();
  expect(JSON.stringify(data)).not.toMatch(/wf:|密室朱印|雁翎刀/);
}
const room=async(id:string)=>(await success(await get(id))).view;
const state=(id:string)=>prisma.gameSession.findUniqueOrThrow({
  where:{id},include:{saga:true,states:{orderBy:{round:"desc"}}},
});
const json=(value:unknown)=>JSON.parse(JSON.stringify(value));
const oldItems=[{name:"旧账上的草鞋",owner:"阿青",category:"other",quantity:1,source:"家中",acquiredRound:1}];
async function seed(id:string,amount=100,withSword=false){
  expect(sandbox.file).toMatch(/storyloom-tidings-[\da-f-]+\.db$/);
  const shop:Shop={kind:"sword",keeper:"洪师傅",day:2,ready:1,city:"落石镇",orders:[],stock:{断刃:3,净布:3,泉水:3},news:""};
  const book:WorkshopBook={city:shop.city,serial:0,revision:1,shops:[shop],skill:{}};
  const c:NewsContext={session:id,round:3,me:"阿青",sheets:{
    阿青:{name:"阿青",age:27,location:"落石镇",money:amount},
    洪师傅:{name:"洪师傅",craftPost:"落石镇/sword",location:"落石镇",role:"铸剑师",money:7},
    卢三:{name:"卢三",role:"镖师",money:120,location:"落石镇",isTownNpc:true},
    姚五:{name:"姚五",role:"商人",money:96,location:"落石镇",isTownNpc:true},
    柳伯:{name:"柳伯",role:"隐居高手",money:2,location:"帝都",level:999},
  },items:[],ext:{workshops:book,economy:{wallet:{currency:"银两",amount}},places:{current:"落石镇"},
    worldIntel:noteIntel([],{claim:"东市今天照常开门",source:"门口的告示"}),
    townVisit:visitState({venue:"merchant-street",room:"sword"}),clock:{day:2,period:0,clockVersion:2}}};
  c.ext.townVisit.bond=["卢三","姚五"];
  tickMarket(c,book,shop,1,2);
  captureShelf(c,shop,2);
  const net=ledger(c);
  const article=c.items.find(i=>i.craft)!;
  expect(article.name).toBe("雁翎刀");
  if(withSword)c.items.push(produce(c,book,patterns.find(p=>p.id==="spring")!,shop.keeper,1,1));
  net.records.push({key:"w"+ ++net.serial,claim:"密室朱印",actor:"柳伯",voice:"柳伯",at:4,open:false,place:"书房",city:"帝都",edges:[]});
  await prisma.gameSaga.create({data:{id,title:"隔离听闻",playAsName:c.me,characterSheets:json(c.sheets)}});
  await prisma.gameSagaChapter.create({data:{id,sagaId:id,index:1,title:"锻造坊"}});
  await prisma.gameSession.create({data:{
    id,sagaId:id,sagaChapterId:id,currentRound:3,extensions:json(c.ext),states:{create:[
      {round:2,playerAction:"上街",narrative:"看了看告示。",items:oldItems},
      {round:3,playerAction:"进铺",narrative:"听见锻铁声。",items:json(c.items)},
    ]},
  }});
  return {itemId:article.craft!.id,itemPrice:article.price!};
}
async function talk(id:string){
  const start=await room(id);
  const teacher=start.people.find(p=>p.name==="洪师傅")!;
  const answer=await success(await post(id,start,{op:"ask",person:teacher.id,text:"最近有什么新货？"}));
  expect(answer.message).toContain("雁翎刀");
  const v=answer.view;
  expect(v.rev).not.toBe(start.rev);
  const key=v.notes.find(n=>n.claim.includes("雁翎刀"))!.key;
  const buyer=v.people.find(p=>p.name==="卢三")!;
  const bid=buyer.bids.find(b=>b.key===key)!.price;
  expect(bid).toBeGreaterThan(0);
  return {v,bid,offer:{op:"sell",person:buyer.id,key}};
}

describe("真实数据库中的听闻往来",()=>{
  it("看价不改状态，未付款不透正文，公开扩展不泄露私网但保留旧簿",async()=>{
    const id="tidings-read";
    await seed(id);
    const before=await state(id);
    const v=await room(id);
    expect(v.notes).toEqual([]);
    expect(v.people.find(p=>p.name==="洪师傅")!.offers[0].price).toBeGreaterThan(0);
    expect(JSON.stringify(v)).not.toContain("雁翎刀");
    expect(await room(id)).toEqual(v);
    expect(await state(id)).toEqual(before);
    await talk(id);
    const after=await state(id);
    const ext=json(after.extensions);
    expect(ext.tidings.records.some((r:{claim:string})=>r.claim==="密室朱印")).toBe(true);
    expect(ext.worldIntel.some((r:{thread?:string})=>!!r.thread)).toBe(true);
    expect(ext.clock).toMatchObject({day:2,period:1});
    const exposed=await readExtensions(new NextRequest("http://localhost/api/game/extensions?sessionId="+id));
    const data=await exposed.json();
    expect(data.ok).toBe(true);
    expect(data.extensions.tidings).toBeUndefined();
    expect(JSON.stringify(data.extensions)).not.toContain("密室朱印");
    expect(data.extensions.worldIntel).toEqual([expect.objectContaining({claim:"东市今天照常开门"})]);
    expect(await state(id)).toEqual(after);
  });
  it("在铺中问师傅、卖情报、返场，买家赶到才交割唯一实物",async()=>{
    const id="tidings-return";
    const {itemId,itemPrice}=await seed(id);
    const {v,bid,offer}=await talk(id);
    const sold=await success(await post(id,v,offer));
    expect(sold.view.balance).toBe(100+bid);
    const saved=await state(id);
    const ext=json(saved.extensions), sheets=json(saved.saga!.characterSheets);
    const items=saved.states[0].items as unknown as GameItem[];
    expect(saved.states[1].items).toEqual(oldItems);
    expect(ext.clock).toMatchObject({day:2,period:2});
    expect(ext.economy.wallet.amount).toBe(100+bid);
    expect(sheets.卢三.money).toBe(120-bid);
    expect(readCurrencyAmount(items,"阿青","银两")).toBe(100+bid);
    expect(readCurrencyAmount(items,"卢三","银两")).toBe(120-bid);
    expect(items.find(i=>i.craft?.id===itemId)?.owner).toBe("洪师傅");
    expect(ext.tidings.jobs).toContainEqual(expect.objectContaining({who:"卢三",kind:"seek"}));
    const visitNow=visitView(ext,"阿青",sheets);
    const dawn=await visit(request({sessionId:id,op:"dawn",revision:visitNow.v.revision},"http://localhost/api/game/world/visit"));
    expect(dawn.status,(await dawn.text()).slice(0,200)).toBe(200);
    const returned=await room(id);
    expect(returned.balance).toBe(100+bid);
    const final=await state(id), again=json(final.saga!.characterSheets);
    const bag=final.states[0].items as unknown as GameItem[];
    expect(bag.filter(i=>i.craft?.id===itemId)).toMatchObject([{owner:"卢三",equipped:true}]);
    expect(again.卢三.attire.worn.held.itemId).toBe(itemId);
    expect(again.卢三.money).toBe(120-bid-itemPrice);
    expect(again.洪师傅.money).toBe(7+itemPrice);
    const store=json(final.extensions).workshops.shops[0];
    expect(store.market.receipts.filter((x:{id:string})=>x.id===itemId)).toHaveLength(1);
    expect(final.states[1].items).toEqual(oldItems);
  });
  it("并发出售只有一笔成交，另一笔和重放都返回 409",async()=>{
    const id="tidings-race";
    await seed(id);
    const {v,bid,offer}=await talk(id);
    const pair=await Promise.all([post(id,v,offer),post(id,v,offer)]);
    expect(pair.map(x=>x.status).sort()).toEqual([200,409]);
    await success(pair.find(x=>x.status===200)!);
    await denied(pair.find(x=>x.status===409)!);
    const saved=await state(id);
    const ext=json(saved.extensions);
    expect(ext.economy.wallet.amount).toBe(100+bid);
    expect(ext.clock).toMatchObject({day:2,period:2});
    expect(json(saved.saga!.characterSheets).卢三.money).toBe(120-bid);
    expect(ext.tidings.jobs.filter((j:{who:string})=>j.who==="卢三")).toHaveLength(1);
    const replay=await post(id,v,offer);
    expect(replay.status).toBe(409);
    const fresh=await room(id);
    const key=fresh.notes.find(n=>n.claim.includes("雁翎刀"))!.key;
    const buyer=fresh.people.find(p=>p.name==="卢三")!;
    expect(buyer.bids.some(b=>b.key===key)).toBe(false);
    await denied(await post(id,fresh,{op:"sell",person:buyer.id,key}));
    expect(await state(id)).toEqual(saved);
  });
  it("买消息按公开价收付，只有知情的人可以重读，实物仍留在原铺",async()=>{
    const id="tidings-paid";
    const {itemId}=await seed(id);
    const v=await room(id), teacher=v.people.find(p=>p.name==="洪师傅")!;
    const {price,key}=teacher.offers[0];
    const purchase={op:"buy",person:teacher.id,key};
    const before=await state(id);
    await denied(await post(id,v,{...purchase,price:0}));
    await denied(await post(id,v,{op:"show",person:teacher.id,key:itemId}));
    expect(await state(id)).toEqual(before);
    const bought=await success(await post(id,v,purchase));
    expect(bought.message).toContain("雁翎刀");
    expect(bought.view.balance).toBe(100-price);
    expect((await room(id)).notes.some(n=>n.claim.includes("雁翎刀"))).toBe(true);
    const saved=await state(id);
    const bag=saved.states[0].items as unknown as GameItem[];
    expect(readCurrencyAmount(bag,"阿青","银两")).toBe(100-price);
    expect(readCurrencyAmount(bag,"洪师傅","银两")).toBe(7+price);
    expect(json(saved.saga!.characterSheets).洪师傅.money).toBe(7+price);
    expect(bag.filter(i=>i.craft?.id===itemId)).toMatchObject([{owner:"洪师傅"}]);
    expect(json(saved.extensions).clock).toMatchObject({day:2,period:1});
    await prisma.gameSaga.update({where:{id},data:{playAsName:"姚五"}});
    const other=await room(id);
    expect(other.notes.some(n=>n.claim.includes("雁翎刀"))).toBe(false);
    const switched=await state(id);
    const oldNote=bought.view.notes.find(n=>n.claim.includes("雁翎刀"))!;
    const stale=await post(id,bought.view,{op:"investigate",key:oldNote.key});
    expect(stale.status).toBe(409);
    expect(await state(id)).toEqual(switched);
  });
  it("没钱买不了原话，货物、时间、双方余额和听闻都原样保留",async()=>{
    const id="tidings-broke";
    await seed(id,0);
    const view=await room(id);
    const p=view.people.find(x=>x.name==="洪师傅")!;
    const before=await state(id);
    await denied(await post(id,view,{op:"buy",person:p.id,key:p.offers[0].key}));
    expect(await state(id)).toEqual(before);
  });
  it("只公开自己能亮出的物件，用临时选项展示，拒绝直接拿原件编号代交",async()=>{
    const id="tidings-show";
    await seed(id,100,true);
    const v=await room(id);
    expect(v.goods).toEqual([{key:expect.any(String),name:"寒泉剑"}]);
    const me=v.people.find(p=>p.name==="洪师傅")!;
    const before=await state(id);
    const bag=before.states[0].items as unknown as GameItem[];
    const sword=bag.find(i=>i.name==="寒泉剑")!;
    expect(v.goods[0].key).not.toBe(sword.craft!.id);
    await denied(await post(id,v,{op:"show",person:me.id,key:sword.craft!.id}));
    expect(await state(id)).toEqual(before);
    const shown=await success(await post(id,v,{op:"show",person:me.id,key:v.goods[0].key}));
    expect(shown.message).toContain("我做的");
    const after=await state(id);
    expect(after.states[0].items).toEqual(before.states[0].items);
    expect(json(after.extensions).tidings.records).toContainEqual(expect.objectContaining({
      target:expect.objectContaining({kind:"held",id:sword.craft!.id}),
    }));
  });
  it("锻造坊不能越权见楼主或掮客，另一场、另一身份和已完成章节都不能沿用原报价",async()=>{
    const id="tidings-active",other="tidings-other";
    await seed(id);await seed(other);
    const v=await room(id);
    const op={op:"ask",person:v.people.find(p=>p.name==="洪师傅")!.id,text:"有新货吗？"};
    const before=await state(id),otherBefore=await state(other);
    for (const mode of ["host","broker"]){
      await denied(await get(id,mode));
      await denied(await post(id,v,op,mode));
    }
    await denied(await post(id,v,op,"book"));
    await denied(await post(other,v,op));
    expect(await state(id)).toEqual(before);
    expect(await state(other)).toEqual(otherBefore);
    await prisma.gameSaga.update({where:{id},data:{playAsName:"姚五"}});
    const switched=await state(id);
    await denied(await post(id,v,op));
    expect(await state(id)).toEqual(switched);
    const current=await room(id);
    await prisma.gameSession.update({where:{id},data:{status:"completed"}});
    const finished=await state(id);
    await denied(await get(id));
    await denied(await post(id,current,op));
    expect(await state(id)).toEqual(finished);
  });
});
