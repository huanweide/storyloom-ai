import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { stateWriter } from "@/core/game/state-write";
import { POST as explore } from "./game/world/place/route";
import { POST as face } from "./game/world/face/route";
import { POST as advance } from "./game/world/tick/route";
import { POST as treasure } from "./game/world/events/route";
import { POST as wish } from "./game/world/wish/route";
import { POST as relay } from "./game/world/relay-ask/route";
import { DELETE as rewind } from "./game/state/route";
import { NextRequest } from "next/server";
import { POST as updateSettings } from "./game/extensions/route";
import { POST as gift } from "./game/world/gift/route";
import { GET as wallet } from "./game/world/economy/route";
import { GET as market } from "./game/world/market/route";
import { POST as shop } from "./game/world/shop/route";
import { POST as merchant, GET as street } from "./game/world/merchant/route";
import { PATCH as edit } from "./game/saga/[sagaId]/characters/route";
import { POST as batch } from "./story/nodes/batch-confirm/route";
import { PATCH as manual } from "./story/nodes/[id]/route";

const fixture = vi.hoisted(() => ({
  dir: "",
  reply: vi.fn(async () => ""),
  fill: vi.fn(async (_args: { isLatestChapter: boolean }) => ({ok:true, applied:0})),
}));
vi.mock("@/core/llm/game-client", () => ({completeText: fixture.reply}));
vi.mock("@/core/babylore/loop", () => ({safeFillAfterWriting: fixture.fill}));
vi.mock("@/core/consistency/extractFacts", () => ({extractConsistencyFacts: async () => {}}));
vi.mock("@/core/foreshadowing", () => ({detectPayoffs: async () => []}));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma/client");
  const { PrismaBetterSqlite3 } = await import("@prisma/adapter-better-sqlite3");
  const { DatabaseSync } = await import("node:sqlite");
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  fixture.dir = mkdtempSync(tmpdir() + "/storyloom-settle-");
  const path = fixture.dir + "/test.db";
  const url = "file:" + path.replaceAll("\\", "/");
  const sql = execFileSync(process.execPath, ["node_modules/prisma/build/index.js","migrate","diff",
    "--from-empty","--to-schema","prisma/schema.prisma","--script"],
    {encoding:"utf8",env:{...process.env,DATABASE_URL:url,CHECKPOINT_DISABLE:"1"}});
  const db = new DatabaseSync(path);
  try { db.exec(sql); } finally { db.close(); }
  return {prisma: new PrismaClient({adapter:new PrismaBetterSqlite3({url})})};
});

const sessionId = "isolated";
const sagaId = "saga";
const req = (data:object) => new Request("http://127.0.0.1/api/test", {
  method:"POST",body:JSON.stringify({sessionId,...data}),
});
const read = () => prisma.gameSession.findUniqueOrThrow({where:{id:sessionId},include:{states:true}});
beforeEach(async () => {
  vi.stubGlobal("fetch",vi.fn(async () => new Response("{}")));
  vi.clearAllMocks();
  await prisma.gameSession.deleteMany();
  await prisma.gameSaga.deleteMany();
  await prisma.gameSaga.create({data:{id:sagaId,title:"测试",playAsName:"秦梨",characterSheets:{
    秦梨:{name:"秦梨"},梁掌柜:{name:"梁掌柜",role:"商人"},
  }}});
  await prisma.gameSession.create({data:{
    id:sessionId,sagaId,currentRound:4,extensions:{economy:{wallet:{currency:"两",amount:100}}},
    states:{create:{round:4,playerAction:"进城"}},
  }});
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await prisma.$disconnect();
  const {rmSync} = await import("node:fs");
  if (fixture.dir) rmSync(fixture.dir,{recursive:true,force:true});
});

async function openShop() {
  const opened = await (await shop(req({action:"openShop"}))).json();
  return {shopId:opened.shops[0].id,action:"buyIncoming",incoming:{name:"青布",kind:"布",cost:30}};
}

it("等掌柜回话时进货，保留货品、扣款和对话",async()=>{
  const purchase = await openShop();
  const waiting = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<string>();
  fixture.reply.mockImplementationOnce(()=>{waiting.resolve();return resume.promise;});
  const talk = merchant(req({action:"talk",keeper:"梁掌柜"}));
  await waiting.promise;
  try {
    expect((await (await shop(req(purchase))).json()).wallet.amount).toBe(70);
  } finally { resume.resolve(""); }
  expect((await (await talk).json()).wallet.amount).toBe(70);
  const session = await read();
  expect(session.extensions).toMatchObject({economy:{wallet:{amount:70}},npcEvents:[{kind:"talk"}]});
  expect(JSON.stringify(session.extensions)).toContain("青布");
  expect(session.states[0].items).toContainEqual(expect.objectContaining({name:"两",quantity:70}));
});

it("两笔同时进货按次扣款，重发同一张单不重复扣款，超额整笔拒绝",async()=>{
  const data = await openShop();
  const buy = (requestId:string,qty=1)=>shop(req({...data,requestId,qty}));
  const first = await Promise.all([buy("a"),buy("b")]);
  expect(first.map(r=>r.status)).toEqual([200,200]);
  await buy("b");
  expect((await buy("zero",0)).status).toBe(400);
  expect((await buy("a",2)).status).toBe(409);
  expect((await buy("c",2)).status).toBe(400);
  expect((await read()).extensions).toMatchObject({economy:{wallet:{amount:40}}});
});

it("行商买入实物并保留背包里的余额，同一请求只交割一次",async()=>{
  await prisma.gameState.updateMany({data:{items:[{name:"两",category:"currency",quantity:500,owner:"秦梨"}]}});
  const list = await (await street(new Request("http://127.0.0.1/?sessionId="+sessionId))).json();
  const good = list.shops[0].goods[0];
  const data = {action:"buy",name:good.name,keeper:"梁掌柜",requestId:"receipt"};
  const first = await (await merchant(req(data))).json();
  expect(first.wallet.amount).toBe(500-good.price);
  expect((await (await merchant(req(data))).json()).receipt).toEqual(first.receipt);
  const reloaded = await wallet(new Request("http://127.0.0.1/?sessionId="+sessionId));
  expect((await reloaded.json()).wallet.amount).toBe(500-good.price);
  const stored = await read();
  expect(stored.states[0].items).toContainEqual(expect.objectContaining({name:good.name,quantity:1,owner:"秦梨"}));
  expect(stored.extensions).toMatchObject({npcEvents:[{kind:"trade"}]});
  expect(fixture.reply).toHaveBeenCalledTimes(1);
});

it("编辑与学习排在同一条人物队列，改名不能覆盖已有角色",async()=>{
  const editing = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const learning = stateWriter.updateSheets(sagaId,async({sheets})=>{
    editing.resolve();
    await resume.promise;
    sheets.秦梨.study={lessons:["轻功"]};
    return {sheets};
  });
  await editing.promise;
  const params = Promise.resolve({sagaId});
  const save = edit(req({name:"秦梨",patch:{title:"掌柜"}}),{params});
  await new Promise(resolve=>setTimeout(resolve,40));
  resume.resolve();
  await learning;
  expect((await save).status).toBe(200);
  const row=await prisma.gameSaga.findUniqueOrThrow({where:{id:sagaId}});
  expect(row.characterSheets).toMatchObject({秦梨:{title:"掌柜",study:{lessons:["轻功"]}}});
  expect((await edit(req({name:"秦梨",renameTo:"梁掌柜"}),{params})).status).toBe(409);
});

it("删除末章后批量确认跳过当前末章，手动和批量争抢一章只回填一次",async()=>{
  const project = await prisma.project.create({data:{name:"临时书",genre:[]}});
  const data = {projectId:project.id,type:"chapter",title:"夜雨",status:"pending_confirm",content:"夜雨落在石阶上。".repeat(40)};
  const live = await prisma.storyNode.create({data:{...data,order:2}});
  await prisma.storyNode.create({data:{...data,order:3,deletedAt:new Date()}});
  const confirm = (id:string)=>batch(req({nodeIds:[id],requirePassed:false}));
  expect((await confirm(live.id)).status).toBe(200);
  expect(fixture.fill).toHaveBeenCalledWith(expect.objectContaining({isLatestChapter:true,source:"batch"}));
  const {id} = await prisma.storyNode.create({data:{...data,order:4}});
  fixture.fill.mockClear();
  fixture.fill.mockImplementation(async()=>{await new Promise(resolve=>setTimeout(resolve,50));return {ok:true,applied:0};});
  await Promise.all([manual(req({action:"confirm"}),{params:Promise.resolve({id})}),confirm(id)]);
  expect(fixture.fill).toHaveBeenCalledTimes(1);
  const chapter = await prisma.storyNode.findUniqueOrThrow({where:{id}});
  expect(chapter.revisionCount).toBe(1);
  expect(chapter.reviewLogs).toHaveLength(1);
  expect(JSON.stringify(chapter.reviewLogs)).not.toContain("待回填");
});


it("赠银等待答复时先花掉一笔，余额不足就拒绝赠银，市集刷新保留这笔进货",async()=>{
  const purchase = await openShop();
  const waiting = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<string>();
  fixture.reply.mockImplementationOnce(()=>{waiting.resolve();return resume.promise;});
  const giving = gift(req({to:"梁掌柜",amount:90,requestId:"gift"}));
  await waiting.promise;
  try {
    expect((await shop(req(purchase))).status).toBe(200);
    expect((await market(new Request("http://127.0.0.1/?sessionId="+sessionId))).status).toBe(200);
  } finally {resume.resolve("");}
  expect((await giving).status).toBe(400);
  expect((await read()).extensions).toMatchObject({economy:{wallet:{amount:70}}});
  const payload={to:"梁掌柜",amount:20,requestId:"gift-small"};
  expect((await gift(req(payload))).status).toBe(200);
  expect((await gift(req(payload))).status).toBe(200);
  const final=await read();
  expect(final.extensions).toMatchObject({economy:{wallet:{amount:50}},npcEvents:[{kind:"gift"}]});
  expect(final.states[0].items).toContainEqual(expect.objectContaining({name:"两",quantity:50,owner:"秦梨"}));
  expect(final.states[0].items).toContainEqual(expect.objectContaining({name:"两",quantity:20,owner:"梁掌柜"}));
});

it("并发添加两条目标，保留交易凭据但通用设置接口不回传",async()=>{
  const purchase = await openShop();
  await shop(req({...purchase,requestId:"stock"}));
  const add = (text:string)=>updateSettings(new NextRequest(req({op:"addGoal",text})));
  const results = await Promise.all([add("走遍江南"),add("寻访故友")]);
  for (const response of results) {
    expect(response.status).toBe(200);
    expect((await response.json()).extensions).not.toHaveProperty("tradeReceipts");
  }
  const session = await read();
  expect(session.extensions).toMatchObject({tradeReceipts:[{id:"stock"}]});
  expect((session.extensions as {goals:unknown[]}).goals).toHaveLength(2);
});

it("回填期间删除或重开不被旧确认结果盖回，多本批量各取自己的最新章",async()=>{
  const a = await prisma.project.create({data:{name:"甲",genre:[]}});
  const b = await prisma.project.create({data:{name:"乙",genre:[]}});
  const data = {type:"chapter",title:"夜雨",status:"pending_confirm",content:"夜雨落在石阶上。".repeat(40)};
  const first = await prisma.storyNode.create({data:{...data,projectId:a.id,order:1}});
  const second = await prisma.storyNode.create({data:{...data,projectId:b.id,order:8}});
  fixture.fill.mockImplementationOnce(async()=>{
    await prisma.storyNode.update({where:{id:first.id},data:{status:"completed",confirmedAt:null,reviewLogs:[{action:"reopen"}]}});
    return {ok:true,applied:1};
  });
  await batch(req({nodeIds:[first.id,second.id],requirePassed:false}));
  expect(fixture.fill.mock.calls.map(([arg])=>arg.isLatestChapter)).toEqual([true,true]);
  expect(await prisma.storyNode.findUniqueOrThrow({where:{id:first.id}})).toMatchObject({
    status:"completed",confirmedAt:null,reviewLogs:[{action:"reopen"}],
  });
});

const event = {
  id:"cave", status:"active", place:"江畔", knownByPlayer:true, propagationQueue:[],
  treasure:{id:"jade",name:"碧玉",kind:"relic",value:100,desc:"江畔所得"},
};

it("没有背包不能标记已领取，领取后转手也不能再从同一奇遇领一次",async()=>{
  await prisma.gameSession.update({where:{id:sessionId},data:{extensions:{worldAutoEvents:{events:[event]}}}});
  await prisma.gameState.deleteMany({where:{sessionId}});
  const claim = ()=>treasure(req({action:"claim_treasure",eventId:"cave"}));
  expect((await claim()).status).toBe(409);
  expect((await read()).extensions).toMatchObject({worldAutoEvents:{events:[{status:"active"}]}});
  await prisma.gameState.create({data:{sessionId,round:4,playerAction:"拾玉"}});
  expect((await claim()).status).toBe(200);
  expect((await read()).states[0].items).toMatchObject([{name:"碧玉",quantity:1,owner:"秦梨"}]);
  await prisma.gameState.updateMany({where:{sessionId},data:{items:[]}});
  await claim();
  expect((await read()).states[0].items).toEqual([]);
  await rewind(new NextRequest("http://127.0.0.1/api/game/state?sessionId=isolated&round=4"));
  expect((await read()).extensions).toMatchObject({worldAutoEvents:{events:[{status:"active"}]}});
});

it("同时添愿，等传音的空隙进货，愿望、掌柜和最新余额都留下",async()=>{
  const purchase=await openShop();
  const waiting=Promise.withResolvers<void>();
  const resume=Promise.withResolvers<string>();
  fixture.reply.mockImplementationOnce(()=>{waiting.resolve();return resume.promise;});
  const ask=relay(req({via:"梁掌柜",to:"江寒",question:"何时归来"}));
  await waiting.promise;
  try {
    const results=await Promise.all(["寻师","买船"].map(text=>wish(req({action:"add",text}))));
    expect(results.map(r=>r.status)).toEqual([200,200]);
    expect((await shop(req(purchase))).status).toBe(200);
  } finally { resume.resolve(""); }
  expect((await ask).status).toBe(200);
  const ext=(await read()).extensions as Record<string,unknown>;
  expect(ext.wishes).toHaveLength(2);
  expect(ext).toMatchObject({economy:{wallet:{amount:70}}});
});

it("回退还原前轮钱包、库存和交易单号，能在保留轮重新下单",async()=>{
  await prisma.gameState.create({data:{sessionId,round:3,playerAction:"昨日"}});
  const order={action:"openShop",name:"药铺",requestId:"order"};
  await shop(req(order));
  const response=await rewind(new NextRequest("http://127.0.0.1/api/game/state?sessionId=isolated&round=4"));
  expect(response.status).toBe(200);
  const session=await read();
  expect(session.currentRound).toBe(3);
  expect(session.extensions).toMatchObject({economy:{wallet:{amount:100}}});
  expect(JSON.stringify(session.extensions)).not.toContain("药铺");
  expect((await (await shop(req(order))).json()).replayed).not.toBe(true);
});

it("探到的物品有数量和归属，收到同名礼物不覆盖已有物品",async()=>{
  const place = "江畔石窟";
  const extensions = {
    places:{current:place,known:[place]},
    placeAssets:[{name:place,kind:"wild",progress:2,danger:0,yield:{kind:"item",name:"碧玉",desc:"古物"}}],
    faceTalk:[{id:"b",target:"梁掌柜",round:4,status:"open",soften:95,beats:[],startedAt:1,at:1}],
  };
  await prisma.gameSession.update({where:{id:sessionId},data:{extensions}});
  const found=await explore(req({action:"explore",name:place}));
  expect((await found.json()).loot?.carried).toBe(true);
  fixture.reply.mockResolvedValueOnce(JSON.stringify({
    spoken:"能再赠两枚玉吗？",heard:"能再赠两枚玉吗？",understood:true,npcSay:"这两枚也给你。",agree:true,grants:[{name:"碧玉",quantity:2}],
  }));
  const receive=await face(req({with:"梁掌柜",move:"ask",say:"能再赠两枚玉吗？"}));
  expect((await receive.json()).settle?.items).toEqual([{name:"碧玉",quantity:2}]);
  const saved=await read();
  expect(saved.states[0].items).toMatchObject([
    {name:"碧玉",quantity:1,owner:"秦梨"}, {name:"碧玉",quantity:2,owner:"秦梨"},
  ]);
  expect(saved.extensions).toMatchObject({faceTalk:[{status:"agreed"}]});
});

it("传音等待期间修改推演节奏，并发两次传音仍只用一次名额",async()=>{
  const wait=Promise.withResolvers<string>();
  const both=Promise.withResolvers<void>();
  let entered=0;
  fixture.reply.mockImplementation(async()=>{
    if (++entered===2) both.resolve();
    return wait.promise;
  });
  const talk=()=>relay(req({via:"梁掌柜",to:"江寒",question:"何日回来"}));
  const pending=Promise.all([talk(),talk()]);
  await both.promise;
  try {
    const tick = await advance(new NextRequest(req({action:"setEvery",every:7})));
    expect(tick.status).toBe(200);
  } finally {wait.resolve("");}
  expect((await pending).map(r=>r.status).sort()).toEqual([200,429]);
  expect((await read()).extensions).toMatchObject({tickEveryRounds:7,npcEvents:[{kind:"talk"}]});
});
