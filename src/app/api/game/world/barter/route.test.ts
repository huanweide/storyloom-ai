import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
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
  sandbox.file=join(tmpdir(),"storyloom-barter-"+randomUUID()+".db");
  const url="file:"+sandbox.file.replaceAll("\\","/");
  const ddl=execFileSync(process.execPath,[
    "node_modules/prisma/build/index.js","migrate","diff","--from-empty","--to-schema","prisma/schema.prisma","--script",
  ],{encoding:"utf8",env:{...process.env,DATABASE_URL:url,CHECKPOINT_DISABLE:"1",PRISMA_HIDE_UPDATE_MESSAGE:"1"}});
  const db=new DatabaseSync(sandbox.file);
  try { db.exec(ddl); } finally { db.close(); }
  return {prisma:new PrismaClient({adapter:new PrismaBetterSqlite3({url})})};
});

import { prisma } from "@/lib/prisma";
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
// 内存造场，不发起内容生成。
const district=JSON.stringify({
  title:"芦滩野渡",
  places:["渡口","茶棚","荒井暗窖"].map((name,i)=>({name,art:["river","house","ruins"][i],intro:"芦花开了。"})),
  people:["清和","寻芳","曾显"].map((name,i)=>({
    name,role:"商人",age:27,gender:"男",voice:"说话很慢",look:"衣角有水渍",
    want:"不愿提起的青瓦债",at:i?1:0,goal:i?1:0,plan:"study",peer:(i+1)%3,pace:4,after:"stay",
  })),
  things:["苇叶哨","山雀铜灯"].map((name,i)=>({
    name,look:"柄上有道磨痕",at:i?2:0,work:1,method:"拭净",skill:"辨声",effect:"trace",change:"水痕已干",
  })),
});

import { addField, type Book } from "@/core/game/field-district";
import { ensureLives } from "@/core/game/field-life";
import type { Context } from "@/core/game/field-story";
import { parseExtensions } from "@/core/game/session-extensions";
import { readCurrencyAmount } from "@/core/game/unified-inventory";
import { visitState, visitTime } from "@/core/game/town-visit";
let GET:typeof import("./route").GET, POST:typeof import("./route").POST;
beforeAll(async()=>{({GET,POST}=await import("./route"));});

type Spot="town"|"field";
const present=(id:string)=>prisma.$queryRaw<{content:string}[]>`SELECT content FROM FieldStory WHERE sessionId=${id}`;
const scene=async (id:string):Promise<Book>=>JSON.parse((await present(id))[0].content);
const table=()=>prisma.$queryRaw<{name:string}[]>`SELECT name FROM sqlite_master WHERE type='table' AND name='FieldStory'`;

// 角色名与游历人同名，交易不能因此串账。
async function seed(id:string,field=false){
  expect(sandbox.file).toMatch(/storyloom-barter-[\da-f-]+\.db$/);
  const sheets={
    阿青:{name:"阿青",age:26,money:120,location:region},
    清和:{name:"清和",role:"商人",age:31,money:97,location:region,isTownNpc:true},
    潘长庚:{name:"潘长庚",role:"商人",money:360,location:"帝都"},
  };
  const c:Context={me:"阿青",round:3,sheets:toJson(sheets),items:[],ext:parseExtensions({
    places:{current:region,known:[region,"帝都"]},
    economy:{wallet:{currency:"银两",amount:120}},clock:{day:2,period:0,clockVersion:2},
    townVisit:visitState({venue:"merchant-street",room:"sword",bond:["清和"]}),
  })};
  const book:Book={rev:4,areas:[]};
  if(field){
    addField(book,c,district,"wild-"+id);
    ensureLives(book,c);
    book.areas[0].fields[0].actors[0].life!.cash=110;
  }
  const resident=field?book.areas[0].fields[0].actors[0].life!.id:"清和";
  c.items.push(
    {name:"雁翎刀",category:"equipment",owner:resident,quantity:1,price:16,source:"匠人相赠",acquiredRound:1,
      ...(field?{residentId:resident}:{}),craft:{id:"wf:81",maker:"洪师傅",recipe:"saber",city:region,day:1,history:["不公开的过往"],slot:"held",work:2,durability:95}},
    {name:"青布袍",category:"equipment",owner:c.me,quantity:1,price:14,source:"匠人相赠",acquiredRound:2,
      craft:{id:"wf:82",maker:"沈裁缝",recipe:"coat",city:region,day:1,history:[],slot:"outer",work:2,durability:96}},
    {name:"暗藏的剑",category:"equipment",owner:resident,quantity:1,price:30,source:"私藏",acquiredRound:1,hidden:true,
      ...(field?{residentId:resident}:{}),craft:{id:"wf:83",maker:"洪师傅",recipe:"sword",city:region,day:1,history:[],slot:"held",work:2,durability:99}},
  );
  await prisma.gameSaga.create({data:{id,title:"一笔买卖",playAsName:c.me,characterSheets:toJson(c.sheets)}});
  await prisma.gameSagaChapter.create({data:{id,sagaId:id,index:1,title:"出行"}});
  await prisma.gameSession.create({data:{id,sagaId:id,sagaChapterId:id,currentRound:c.round,extensions:toJson(c.ext),
    states:{create:{round:c.round,playerAction:"赶集",narrative:"渡口有人在等船。",items:toJson(c.items)}}}});
  if(field){
    await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS FieldStory(sessionId TEXT PRIMARY KEY REFERENCES GameSession(id) ON DELETE CASCADE,content TEXT NOT NULL)`;
    await prisma.$executeRaw`INSERT INTO FieldStory(sessionId,content) VALUES (${id},${JSON.stringify(book)})`;
  }
  return resident;
}
const endpoint="http://localhost/api/game/world/barter";
const params=(sessionId:string,spot:Spot)=>({sessionId,spot,...(spot==="field"?{sceneRev:4,region}:{})});
function read(id:string,spot:Spot,overrides:Record<string,unknown>={}){
  const url=new URL(endpoint);
  for(const [key,value] of Object.entries({...params(id,spot),...overrides}))if(value!==undefined)url.searchParams.set(key,String(value));
  return GET(new Request(url));
}
function submit(id:string,spot:Spot,cmd:Record<string,unknown>,headers:Record<string,string>={}){
  return POST(new Request(endpoint,{method:"POST",headers:{"Content-Type":"application/json",...headers},
    body:JSON.stringify({...params(id,spot),...cmd})}));
}
const privateData=/青瓦债|荒井暗窖|山雀铜灯|暗藏的剑|不公开的过往|wf:|field:|潘长庚|"(?:items|tidings|caravan|jobs|records|edges|want|plan|life|characterSheets|sheets|areas|history|cash|maker)"/;
async function result(res:Response){
  const body=await res.json();
  expect(JSON.stringify(body)).not.toMatch(privateData);
  expect(res.status,body.error).toBe(200);
  expect(body.ok).toBe(true);
  const view=body.view;
  expect(view.rev).toEqual(expect.any(String));
  const person=view.people.find((p:{name:string})=>p.name==="清和");
  return {view,person};
}
async function snapshot(id:string){
  return {row:await state(id),field:(await table()).length?await present(id):null};
}

describe("面对面交易 · 临时 SQLite",()=>{
  it("未建游历表的旧档照常买货，重复按下只付一次，不建空表",async()=>{
    const id="before-table";
    await seed(id);
    expect(await table()).toEqual([]);
    const before=await snapshot(id);
    const {person,view}=await result(await read(id,"town"));
    expect(await snapshot(id)).toEqual(before);
    const offer=person.sells.find((o:{name:string})=>o.name==="雁翎刀");
    expect(offer.price).toBeGreaterThan(0);
    const body={op:"buy",rev:view.rev,person:person.key,key:offer.key};
    const calls=await Promise.all([submit(id,"town",body),submit(id,"town",body)]);
    expect(calls.map(c=>c.status).sort()).toEqual([200,409]);
    const after=await result(calls.find(r=>r.status===200)!);
    expect(after.view.balance).toBe(120-offer.price);
    const row=await state(id);
    expect(toJson(row.saga!.characterSheets).清和.money).toBe(97+offer.price);
    expect(readCurrencyAmount(toJson(row.states[0].items),"阿青","银两")).toBe(120-offer.price);
    expect(readCurrencyAmount(toJson(row.states[0].items),"清和","银两")).toBe(97+offer.price);
    const original=toJson(row.states[0].items).filter((x:any)=>x.craft?.id==="wf:81");
    expect(original).toMatchObject([{owner:"阿青"}]);
    expect(await table()).toEqual([]);
    expect((await read(id,"field")).status).toBe(409);
  });
  it.each(["buy","sell"] as const)("游历 %s 只认眼前人的编号，转移一件原物并同时推进版本",async op=>{
    const id="field-"+op;
    const who=await seed(id,true);
    const before=await snapshot(id);
    const {view,person}=await result(await read(id,"field"));
    expect(await snapshot(id)).toEqual(before);
    const trade=op==="buy"?person.sells.find((o:any)=>o.name==="雁翎刀"):person.buys.find((o:any)=>o.name==="青布袍");
    expect(trade.price).toBeGreaterThan(0);
    const cmd={op,person:person.key,key:trade.key,rev:view.rev};
    const calls=await Promise.all([submit(id,"field",cmd),submit(id,"field",cmd)]);
    expect(calls.map(c=>c.status).sort()).toEqual([200,409]);
    const after=await result(calls.find(r=>r.status===200)!);
    const diff=op==="buy"?trade.price:-trade.price;
    expect(after.view.balance).toBe(120-diff);
    const book=await scene(id);
    expect(book.rev).toBe(5);
    expect(book.areas[0].fields[0].actors[0].life).toMatchObject({id:who,cash:110+diff});
    const row=await state(id);
    expect(toJson(row.saga!.characterSheets).清和.money).toBe(97);
    const ext=toJson(row.extensions);
    expect(ext.economy.wallet.amount).toBe(120-diff);
    expect(readCurrencyAmount(toJson(row.states[0].items),"阿青","银两")).toBe(120-diff);
    expect(ext.caravan.trades).toMatchObject([{price:trade.price,item:op==="buy"?"wf:81":"wf:82"}]);
    expect(ext.tidings.records.some((x:any)=>x.event==="barter/1")).toBe(true);
    expect(ext.worldIntel.some((x:any)=>x.thread)).toBe(true);
    expect(ext.townVisit.step).toBe(1);
    const item=toJson(row.states[0].items).filter((x:any)=>x.craft?.id===(op==="buy"?"wf:81":"wf:82"));
    expect(item).toMatchObject([{owner:op==="buy"?"阿青":who}]);
    const fresh=await result(await read(id,"field",{sceneRev:5}));
    expect(fresh.view.rev).toBe(after.view.rev);
    expect((await read(id,"field")).status).toBe(409);
    expect((await submit(id,"field",cmd)).status).toBe(409);
  });
  it("假冒异地、伪造身份价格、跨场报价和失效的场景不能改存档",async()=>{
    const id="invalid";
    await seed(id,true);
    const before=await snapshot(id);
    const {view,person}=await result(await read(id,"field"));
    const body={op:"buy",key:person.sells[0].key,person:person.key,rev:view.rev};
    for(const response of [
      await read(id,"field",{region:undefined}),await read(id,"field",{sceneRev:"4.1"}),
      await read(id,"field",{region:"帝都"}),await submit(id,"field",{...body,sceneRev:3}),
      await submit(id,"field",{...body,person:"field:wild-invalid:n0"}),
      await submit(id,"field",{...body,key:"wf:81"}),await submit(id,"field",{...body,price:1}),
      await submit(id,"field",{...body,region:"帝都"}),await submit(id,"town",body),
      await submit(id,"field",body,{origin:"https://invalid.example"}),
    ]){
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).toBeLessThan(500);
      expect(await response.text()).not.toMatch(privateData);
    }
    expect(await snapshot(id)).toEqual(before);
  });
  it("同库不同档，城镇交易不借用别处游历人的名字和现金，也不写入空场",async()=>{
    const other="other";
    await seed(other,true);
    const before=await snapshot(other);
    const id="town-only";
    await seed(id);
    const {view,person}=await result(await read(id,"town"));
    expect((await read(id,"field",{sceneRev:0})).status).toBe(409);
    const cmd={op:"say",person:person.key,text:"我向清和买下雁翎刀",rev:view.rev};
    expect((await submit(id,"town",{...cmd,text:"甲".repeat(161)})).status).toBe(400);
    await result(await submit(id,"town",cmd));
    expect(toJson((await state(id)).saga!.characterSheets).清和.money).toBeGreaterThan(97);
    expect(await present(id)).toEqual([]);
    expect(await snapshot(other)).toEqual(before);
  });
  it("赠予不收费，已有游历档的城镇成交同样推进场景版本",async()=>{
    const id="gift";
    await seed(id,true);
    const {view,person}=await result(await read(id,"town"));
    const gift=person.gifts.find((x:any)=>x.name==="青布袍");
    const next=await result(await submit(id,"town",{op:"give",person:person.key,key:gift.key,rev:view.rev}));
    expect(next.view.balance).toBe(view.balance);
    const row=await state(id);
    expect(toJson(row.states[0].items).find((x:any)=>x.craft?.id==="wf:82").owner).toBe("清和");
    expect(toJson(row.saga!.characterSheets).清和.money).toBe(97);
    const book=await scene(id);
    expect(book.rev).toBe(5);
    expect(book.areas[0].fields[0].actors[0].life!.cash).toBe(110);
  });
  it("角色卡变化、正文换轮、章节已关都不能沿旧报价扣款",async()=>{
    const id="old-quote";
    await seed(id,true);
    const {view,person}=await result(await read(id,"field"));
    const cmd={op:"buy",person:person.key,key:person.sells[0].key,rev:view.rev};
    const sheets=toJson((await state(id)).saga!.characterSheets);
    sheets.清和.money=75;
    await prisma.gameSaga.update({where:{id},data:{characterSheets:sheets}});
    const before=await snapshot(id);
    expect((await submit(id,"field",cmd)).status).toBe(409);
    expect(await snapshot(id)).toEqual(before);
    const fresh=await result(await read(id,"field"));
    await prisma.gameSession.update({where:{id},data:{currentRound:4}});
    expect((await submit(id,"field",{...cmd,rev:fresh.view.rev})).status).toBe(409);
    await prisma.gameSession.update({where:{id},data:{status:"archived"}});
    expect((await read(id,"field")).status).toBe(409);
    expect((await submit(id,"field",cmd)).status).toBe(409);
    expect((await scene(id)).rev).toBe(4);
  });
  it("报价绑定原场景与实物，改了人物钱袋或货物编号，即使场景序号不变也要重读",async()=>{
    const id="drift";
    await seed(id,true);
    const {view,person}=await result(await read(id,"field"));
    const buy={op:"buy",person:person.key,key:person.sells[0].key,rev:view.rev};
    const b=await scene(id);
    b.areas[0].fields[0].actors[0].life!.cash++;
    await prisma.$executeRaw`UPDATE FieldStory SET content=${JSON.stringify(b)} WHERE sessionId=${id}`;
    expect((await submit(id,"field",buy)).status).toBe(409);
    const fresh=await result(await read(id,"field"));
    const latest=(await state(id)).states[0];
    const items=toJson(latest.items);
    items[0].craft.id="wf:101";
    await prisma.gameState.update({where:{id:latest.id},data:{items}});
    const before=await snapshot(id);
    expect((await submit(id,"field",{...buy,rev:fresh.view.rev})).status).toBe(409);
    expect(await snapshot(id)).toEqual(before);
  });
  it("游历和背包已经写入后，最后一步失败会整笔回滚",async()=>{
    const id="rollback";
    await seed(id,true);
    const {view,person}=await result(await read(id,"town"));
    const offer=person.buys.find((x:any)=>x.name==="青布袍");
    const before=await snapshot(id);
    await prisma.$executeRaw`CREATE TRIGGER block_barter_commit BEFORE UPDATE ON GameSession
      WHEN OLD.id='rollback' BEGIN SELECT RAISE(ABORT, 'test rollback'); END`;
    const res=await submit(id,"town",{op:"sell",person:person.key,key:offer.key,rev:view.rev});
    expect(res.status).toBe(500);
    expect(await res.text()).not.toMatch(/test rollback|GameSession|Prisma/);
    expect(await snapshot(id)).toEqual(before);
  });
  it.each(["我向潘长庚买下雁翎刀","我买下潘长庚的雁翎刀","我没打算买下雁翎刀","我把青布袍送给潘长庚"])("口头指令指向异地人或明确否定不得误扣 · %s",async text=>{
    const id="words-"+text;
    await seed(id);
    const {view,person}=await result(await read(id,"town"));
    const before=await snapshot(id);
    const res=await submit(id,"town",{op:"say",rev:view.rev,person:person.key,text});
    expect(res.status).toBe(400);
    expect(await snapshot(id)).toEqual(before);
  });
  it("异主重号与缺少原件编号的装备均不可当作普通商品卖出",async()=>{
    const id="equipment";
    await seed(id);
    const latest=(await state(id)).states[0];
    const items=toJson(latest.items);
    items.push({...items[0],owner:"潘长庚"},{...items[0],craft:undefined,name:"无号长剑",source:"锻造坊"});
    await prisma.gameState.update({where:{id:latest.id},data:{items:toJson(items)}});
    const {person}=await result(await read(id,"town"));
    expect(person.sells.map((x:any)=>x.name)).toEqual([]);
  });
  it("无号同名刀排在真刀前面也不能冒认原件，交割后不能再用同名买走无号刀",async()=>{
    const id="same-name";
    await seed(id);
    const latest=(await state(id)).states[0];
    const items=toJson(latest.items);
    const copy={...items[0],source:"无号旧货",price:1};
    delete copy.craft;
    items.unshift(copy);
    await prisma.gameState.update({where:{id:latest.id},data:{items}});
    const {view,person}=await result(await read(id,"town"));
    const swords=person.sells.filter((x:any)=>x.name==="雁翎刀");
    expect(swords).toHaveLength(1);
    const cmd={op:"buy",person:person.key,key:swords[0].key,rev:view.rev};
    const after=await result(await submit(id,"town",cmd));
    expect(after.view.balance).toBe(120-swords[0].price);
    const settled=await snapshot(id);
    const bag=toJson(settled.row.states[0].items);
    expect(bag.filter((x:any)=>x.craft?.id==="wf:81")).toMatchObject([{owner:"阿青",name:"雁翎刀"}]);
    expect(bag.filter((x:any)=>x.name==="雁翎刀"&&!x.craft)).toEqual([copy]);
    expect(after.person.sells.some((x:any)=>x.name==="雁翎刀")).toBe(false);
    const rejected=await submit(id,"town",{op:"say",person:after.person.key,rev:after.view.rev,text:"我买下雁翎刀"});
    expect(rejected.status).toBe(400);
    expect(await snapshot(id)).toEqual(settled);
  });
  it("游历原物过户后位置、场景物主、背包和时辰同时保存，读旧档不提前写回身份",async()=>{
    const id="found-item";
    const owner=await seed(id,true);
    const before=await state(id);
    const b=await scene(id);
    const field=b.areas[0].fields[0];
    delete field.actors[1].life;
    Object.assign(field.objects[0],{price:13,owner});
    await prisma.$executeRaw`UPDATE FieldStory SET content=${JSON.stringify(b)} WHERE sessionId=${id}`;
    const sceneKey=field.id+".0";
    const items=toJson(before.states[0].items);
    items.push({name:"苇叶哨",sceneKey,owner,category:"equipment",quantity:1,source:"渡口",acquiredRound:2});
    await prisma.gameState.update({where:{id:before.states[0].id},data:{items}});
    const ext=toJson(before.extensions);
    Object.assign(ext,visitTime(ext,2));
    await prisma.gameSession.update({where:{id},data:{extensions:ext}});
    const {view,person}=await result(await read(id,"field"));
    expect((await scene(id)).areas[0].fields[0].actors[1].life).toBeUndefined();
    const quote=person.sells.find((x:any)=>x.name==="苇叶哨");
    expect(quote.price).toBe(13);
    const res=await submit(id,"field",{op:"buy",rev:view.rev,person:person.key,key:quote.key});
    expect((await result(res)).view.balance).toBe(107);
    const saved=(await scene(id)).areas[0].fields[0];
    expect(saved.actors[1].life?.id).toBe("field:"+field.id+":n1");
    expect(saved.objects[0]).toMatchObject({owner:"阿青",at:0,hidden:false,price:0});
    const next=await state(id);
    expect(toJson(next.states[0].items).filter((x:any)=>x.sceneKey===sceneKey)).toMatchObject([{owner:"阿青",quantity:1}]);
    expect(toJson(next.extensions)).toMatchObject({clock:{day:2,period:1},townVisit:{step:0}});
  });
});
