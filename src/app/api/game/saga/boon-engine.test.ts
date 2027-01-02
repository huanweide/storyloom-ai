import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, unlinkSync } from "node:fs";

// 真实 game-engine.ts 端到端测试：临时隔离 SQLite + 可编程流式 LLM 替身（零外网、零付费、不碰真档）
const h = vi.hoisted(() => {
  const blocked = vi.fn(() => { throw Error("本用例禁止外联"); });
  vi.stubGlobal("fetch", blocked);
  const config = async () => ({ provider: "mock", writerModel: "mock-writer", baseURL: "http://127.0.0.1:0" });
  return {
    blocked,
    file: "",
    calls: [] as string[],
    auxiliary:0,
    chunks: [] as string[],
    offline:false,
    llm: {
      getEffectiveConfig: config,
      getLLMConfigForProject: config,
      createLLMClient: () => ({
        chatStream: async function* (messages:unknown) {
          h.calls.push(JSON.stringify(messages));
          if (h.offline) throw Error("本地断流");
          for (const content of h.chunks) yield { content };
        },
        chat: async () => {h.auxiliary++; return { content: "" };},
      }),
      completeText: vi.fn(async (system:string,user:string):Promise<unknown> => (await import("@/core/game/test-helpers/single-intent")).singleIntent(system,user)),
    },
  };
});

vi.mock("@/core/game/avatar-service",async importOriginal=>({
  ...await importOriginal<typeof import("@/core/game/avatar-service")>(),
  autoAvatarEnabled:async()=>false,autoItemImageEnabled:async()=>false,autoPlaceImageEnabled:async()=>false,
}));
vi.mock("@/core/llm/game-client", () => h.llm);
vi.mock("@/core/llm/client", () => h.llm);

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma/client");
  const { PrismaBetterSqlite3 } = await import("@prisma/adapter-better-sqlite3");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { randomUUID } = await import("node:crypto");
  const { execFileSync } = await import("node:child_process");
  const { DatabaseSync } = await import("node:sqlite");
  h.file = join(tmpdir(), "storyloom-boon-" + randomUUID() + ".db");
  const url = "file:" + h.file.replaceAll("\\", "/");
  const ddl = execFileSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "diff", "--from-empty", "--to-schema", "prisma/schema.prisma", "--script"],
    { encoding: "utf8", env: { ...process.env, DATABASE_URL: url, CHECKPOINT_DISABLE: "1", PRISMA_HIDE_UPDATE_MESSAGE: "1" } }
  );
  const db = new DatabaseSync(h.file);
  try { db.exec(ddl); } finally { db.close(); }
  return { prisma: new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) }) };
});

import { prisma } from "@/lib/prisma";
import { processGameStart, processGameTurn } from "@/core/game/game-engine";

afterEach(() => {
  expect(h.blocked).not.toHaveBeenCalled();
});

afterAll(async () => {
  try {
    await prisma.$disconnect();
  } finally {
    if (h.file) {
      for (const suffix of ["", "-shm", "-wal", "-journal"]) {
        const file = h.file + suffix;
        if (existsSync(file)) unlinkSync(file);
      }
    }
    vi.unstubAllGlobals();
  }
});


import { POST as makeWish } from "@/app/api/game/world/wish/route";
import { POST as createSaga } from "@/app/api/game/saga/route";
import { DELETE as undo } from "@/app/api/game/state/route";
import { POST as chat } from "@/app/api/game/world/chat/route";
import { NextRequest } from "next/server";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { importRoleCard } from "@/core/game/cast-source";
import { buildSagaPayload } from "@/core/game/world-setup";
import { resolveTargetPresence } from "@/core/game/world-action";
import { battleStats } from "@/core/game/study-loadout";

function post(body:object) {
  return new NextRequest("http://localhost/api/game",{method:"POST",body:JSON.stringify(body)});
}

describe("探讨与原作共用真实开局和主回合",()=>{
  it("身体约束从开场消息、回合拦截到解禁与侧栏重读",async()=>{
    const {saga}=await (await createSaga(post({mode:"explore",title:"古渡",playAsName:"乔云",characters:[{name:"乔云",background:"摆渡人"}]}))).json();
    const chapter=await prisma.gameSagaChapter.findFirstOrThrow({where:{sagaId:saga.id}});
    const card={name:"乔云",status:{poisoned:true},attire:{worn:{top:{name:"青衫",slot:"top",state:"worn"}},restraints:["blindfold","suspension","gag"]}};
    await prisma.gameSaga.update({where:{id:saga.id},data:{characterSheets:{乔云:card}}});
    h.calls.length=0;
    h.chunks=["脚下悬空，近处有脚步声。\n1. 观察四周\n2. 静听"];
    for await(const e of processGameStart({sagaId:saga.id,sagaChapterId:chapter.id}))if(e.type==="error")throw Error(String(e.error));
    const session=await prisma.gameSession.findFirstOrThrow({where:{sagaId:saga.id}});
    const checkPrompt=()=>{
      const envelope=JSON.parse(h.calls.at(-1)!);
      const messages=Array.isArray(envelope)?envelope:envelope.messages;
      const system=messages.find((m:any)=>m.role==="system").content;
      expect(system.includes("双脚离地")).toBe(true);
      expect(system.includes("视线被遮断")).toBe(true);
      expect(system.includes("中毒")).toBe(true);
      expect(system.includes("immobilized")).toBe(true);
      expect(messages.at(-1).content.includes("身体核对")).toBe(true);
    };
    checkPrompt();
    const {POST:action}=await import("@/app/api/game/action/route");
    const {POST:roll}=await import("@/app/api/game/roll/route");
    const {GET:characters}=await import("@/app/api/game/saga/[sagaId]/characters/route");
    const request=()=>post({sagaId:saga.id,sessionId:session.id,actionType:"custom",actionText:"走向渡口",skipRoll:true,isReroll:true});
    const desk=async()=>{
      const r=await characters(new Request("http://localhost/?desk=1&sessionId="+session.id),{params:Promise.resolve({sagaId:saga.id})});
      return (await r.json()).sheets.乔云.body;
    };
    expect(await desk()).toMatchObject({blind:true,poisoned:true,mobility:"fixed",speech:"muffled"});
    h.calls.length=0;
    expect((await action(request())).status).toBe(409);
    expect((await roll(request())).status).toBe(409);
    const blocked=[];
    for await(const e of processGameTurn({sessionId:session.id,actionType:"custom",actionText:"迈步走向渡口",skipRoll:true}))blocked.push(e);
    expect(blocked).toEqual([expect.objectContaining({type:"error",error:expect.stringContaining("悬吊")})]);
    const {POST:pose}=await import("@/app/api/game/world/fullbody/route");
    const {POST:outfit}=await import("@/app/api/game/world/attire/route");
    const current=await prisma.gameSaga.findUniqueOrThrow({where:{id:saga.id}});
    const cards=current.characterSheets as Record<string,any>;
    await prisma.gameSaga.update({where:{id:saga.id},data:{characterSheets:{...cards,乔云:{...cards.乔云,trainingState:{fainted:true}}}}});
    const payload={sessionId:session.id,with:"乔云"};
    expect((await pose(post({...payload,act:"release"}))).status).toBe(409);
    expect((await outfit(post({...payload,action:"remove",slot:"top"}))).status).toBe(409);
    expect((await desk()).unconscious).toBe(true);
    await prisma.gameSaga.update({where:{id:saga.id},data:{characterSheets:cards}});
    expect(h.calls).toHaveLength(0);
    expect((await prisma.gameSession.findUniqueOrThrow({where:{id:session.id}})).currentRound).toBe(session.currentRound);
    h.chunks=['有人把你放回地面，摘掉眼罩，帮你解毒。\n1. 询问来人\n2. 摸索口袋\n<world_patch>{"conditions":{"poisoned":false},"attire":{"pose":"sit","removeRestraint":["suspension","blindfold"]}}</world_patch>'];
    for await(const e of processGameTurn({sessionId:session.id,actionType:"pass",actionText:"（空过）",skipRoll:true}))if(e.type==="error")throw Error(String(e.error));
    checkPrompt();
    expect(await desk()).toMatchObject({blind:false,poisoned:false,mobility:"free",speech:"muffled"});
    const state=await prisma.gameState.findFirstOrThrow({where:{sessionId:session.id},orderBy:{round:"desc"}});
    expect(JSON.stringify(state.options)).not.toContain("询问来人");
  },90000);
  it.each(["explore","derive"])("陌生散文卡借开场同一次响应登记 %s",async(mode)=>{
    const actor={name:"闻霁",role:"protagonist",background:"我在弦盐院做照潮使。拿手的走墙术叫倒悬渡。衣襟里扣着残钟，摇响就能抹去自己的轮廓。来日才有机会拿到沉天印。"};
    const friend={name:"斛澄",role:"supporting",background:"斛澄和闻霁是结拜姊妹。斛澄执掌丹云社，声名传遍三十六港。"};
    const projectId="verse-"+mode;
    if(mode==="derive"){
      await prisma.project.create({data:{id:projectId,name:"沿海",genre:[]}});
      for(const person of [actor,friend]) await prisma.characterCard.create({data:{...person,projectId}});
    }
    const result=await createSaga(post({mode,title:"沿海",playAsName:actor.name,projectId,characters:[actor,friend]}));
    const sagaId=(await result.json()).saga.id;
    const chapter=await prisma.gameSagaChapter.findFirstOrThrow({where:{sagaId}});
    const cast=[
      {who:"闻霁",field:"role",value:"照潮使",quote:"我在弦盐院做照潮使"},
      {who:"闻霁",field:"faction",value:"弦盐院",quote:"我在弦盐院做照潮使"},
      {who:"闻霁",field:"art",value:"倒悬渡",quote:"拿手的走墙术叫倒悬渡"},
      {who:"闻霁",field:"item",value:"残钟",quote:"衣襟里扣着残钟，摇响就能抹去自己的轮廓",effect:"hide"},
      {who:"闻霁",field:"item",value:"沉天印",quote:"来日才有机会拿到沉天印"},
      {who:"闻霁",field:"art",value:"造物术",quote:"玩家想要造物术"},
      {who:"斛澄",field:"relation",value:"结拜姊妹",quote:"斛澄和闻霁是结拜姊妹"},
      {who:"斛澄",field:"faction",value:"丹云社",quote:"斛澄执掌丹云社"},
      {who:"斛澄",field:"fame",value:"声名传遍三十六港",quote:"斛澄执掌丹云社，声名传遍三十六港"},
    ];
    h.calls.length=0;
    h.chunks=["港内潮水初平。\n1. 走一走\n2. 停船\n<world_patch>"+JSON.stringify({cast})+"</world_patch>"];
    for await(const e of processGameStart({sagaId,sagaChapterId:chapter.id})){
      if(e.type==="error") throw Error(JSON.stringify(e));
    }
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0]).toContain("原卡核对");
    const session=await prisma.gameSession.findFirstOrThrow({where:{sagaId},include:{saga:true,states:true}});
    const sheets=session.saga!.characterSheets as any;
    expect(sheets.闻霁).toMatchObject({role:"照潮使",faction:"弦盐院",abilities:["倒悬渡"]});
    expect(sheets.斛澄).toMatchObject({faction:"丹云社",relationNote:"闻霁的结拜姊妹"});
    expect((session.extensions as any).repute.chars.斛澄.fame).toBeGreaterThan(60);
    const state=session.states[0];
    expect(state.narrative).not.toContain("world_patch");
    const inventory = state.items as Array<{owner?: string; name: string}>;
    expect(inventory.filter(item=>item.owner !== "斛澄")).toMatchObject([{name:"残钟",provenance:{use:"hide"}}]);
    expect(inventory.some(item=>item.owner === "斛澄")).toBe(true);
    expect(sheets.斛澄.attire.worn.outer.name).toBeTruthy();
    const { saveFilledCards } = await import("@/core/game/save-filled-cards");
    const newCard = {name:"秦月",role:"茶商",gender:"女",outfit:{outer:"青纱长袍"},initialPack:["茶砖","茶匙","小瓷杯","银夹"]};
    const save = () => saveFilledCards(sagaId,session.id,"闻霁",{}, {秦月:newCard});
    await save();
    await save();
    const final = await prisma.gameState.findFirstOrThrow({where:{sessionId:session.id},orderBy:{round:"desc"}});
    expect((final.items as any[]).filter(i=>i.owner==="秦月").map(i=>i.name)).toEqual(newCard.initialPack);
    const latest = await prisma.gameSaga.findUniqueOrThrow({where:{id:sagaId}});
    expect((latest.characterSheets as any).秦月.attire.worn.outer.name).toBe("青纱长袍");
  },45000);
  it("世界推演入口许愿落库，重复请求只收一份，下轮按原始人物模板生成",async()=>{
    const {saga}=await (await createSaga(post({mode:"explore",title:"远海",playAsName:"乔云",characters:[{name:"乔云",background:"摆渡人"}]}))).json();
    const chapter=await prisma.gameSagaChapter.findFirstOrThrow({where:{sagaId:saga.id}});
    h.chunks=["潮水退了。\n1. 回船\n2. 去街市"];
    for await(const e of processGameStart({sagaId:saga.id,sagaChapterId:chapter.id})) if(e.type==="error")throw Error(JSON.stringify(e));
    const session=await prisma.gameSession.findFirstOrThrow({where:{sagaId:saga.id}});
    const request={action:"entrust",sessionId:session.id,sagaId:saga.id,text:"希望某天遇见千灯台的掌印白绫，背着小铜铃。"};
    h.llm.completeText.mockClear();
    h.llm.completeText.mockResolvedValueOnce(JSON.stringify({hook:"港口有一枚铜印",people:[{name:"白绫",role:"掌印",faction:"千灯台",items:[{name:"小铜铃",effect:"quiet"}]}]}));
    for(let i=0;i<2;i++) {
      const res=await makeWish(post(request));
      expect(await res.json()).toEqual({ok:true,message:"你的愿望，上天已经知晓，会按照节奏进行还愿。"});
    }
    expect(h.llm.completeText).toHaveBeenCalledTimes(1);
    const current=async()=>prisma.gameSaga.findUniqueOrThrow({where:{id:saga.id}});
    expect(((await current()).characterSheets as any).白绫).toBeUndefined();
    h.calls.length=0;
    h.chunks=["海边有人说起千灯台的白绫。\nRESULT|得手|等风\n1. 回船\n2. 去街市"];
    for await(const e of processGameTurn({sessionId:session.id,actionType:"custom",actionText:"在海边散步",skipRoll:true}))if(e.type==="error")throw Error(JSON.stringify(e));
    expect(h.calls.join("")).toContain("港口有一枚铜印");
    expect(((await current()).characterSheets as any).白绫.faction).toBe("千灯台");
    const state=await prisma.gameState.findFirstOrThrow({where:{sessionId:session.id,round:2}});
    expect(state.items).toMatchObject([{owner:"白绫",name:"小铜铃",provenance:{use:"quiet"}}]);
    const back=await undo(new NextRequest("http://localhost/api/game/state?sessionId="+session.id+"&round=2",{method:"DELETE"}));
    expect(back.status).toBe(200);
    expect(((await current()).characterSheets as any).白绫).toBeUndefined();
    const reloaded=await prisma.gameSession.findUniqueOrThrow({where:{id:session.id}});
    expect((reloaded.extensions as any).worldWishes[0].cursor).toBe(0);
  },45000);
  const root=process.env.STORYLOOM_CARD_FIXTURES;
  it.skipIf(!root)("八张原卡走探讨建本与开局入库", async()=>{
    const cards=readdirSync(root!).filter(f=>/^角色卡-.*(?:（巅峰期）|（清醒堕落·绿帽奴系统线）|（关系巅峰期·阿飞线）|（阿飞专属）)\.md$/.test(f))
      .map(f=>importRoleCard(readFileSync(join(root!,f),"utf8")));
    expect(cards).toHaveLength(8);
    const payload=buildSagaPayload(cards,{playAsCardId:cards.find(c=>c.name==="阿飞")!.id});
    const raw=await (await createSaga(post({...payload,offices:{owner:"林仙儿"}}))).json();
    expect(raw.error).toBeUndefined();
    const sagaId=raw.saga.id;
    const chapter=await prisma.gameSagaChapter.findFirstOrThrow({where:{sagaId}});
    h.calls.length=0;
    h.chunks=["你在大理长街上站定。姬绯提醒你检查袖袋。\n\n1. 进楼\n2. 留步"];
    for await(const e of processGameStart({sagaId,sagaChapterId:chapter.id})){
      if(e.type==="error") throw Error(JSON.stringify(e));
    }
    const s=await prisma.gameSession.findFirstOrThrow({where:{sagaId},include:{saga:true,states:true}});
    const sheets=s.saga!.characterSheets as any;
    expect(sheets.段智兴.role).toBe("皇帝");
    expect(sheets.段智兴.realm).toBe("元婴大圆满");
    expect(sheets.阿飞.dynasty).toBe("大理皇朝");
    expect(sheets.林仙儿.office.owner).toBe(true);
    expect(sheets.林仙儿.relationNote).toContain("女友");
    expect(sheets.林仙儿.portrait).toBeUndefined();
    expect(sheets.阿飞.abilities).toContain("小李飞刀");
    expect(sheets.姬绯.companion.host).toBe("阿飞");
    expect((s.extensions as any).repute.chars.段智兴.fame).toBeGreaterThan(70);
    expect((s.states[0].items as any[]).find(x=>x.name==="迷魂香")).toMatchObject({owner:"阿飞",source:"姬绯"});
    expect(h.calls.join("")).toContain("大理皇朝");
  },45000);
  it.each(["explore","derive"])("%s",async mode=>{
    const actor={name:"凌云",role:"protagonist",background:"身份：药师；所属势力：青云门；随身物品：归心丹×2；已掌握：《九阳真经》；境界：筑基。"};
    const lore={title:"折光镜",content:"随身灵识：折光镜。性格：谨慎。救人即可获奖。"};
    const projectId="boon-source-"+mode;
    if(mode==="derive") {
      await prisma.project.create({data:{id:projectId,name:"故人",genre:[]}});
      await prisma.characterCard.create({data:{...actor,projectId,reviewStatus:"approved",abilities:["流云步"]}});
      await prisma.lorebookEntry.create({data:{...lore,projectId,keys:["折光镜"],reviewStatus:"approved"}});
    }
    const result=await createSaga(post({mode,title:"故人",playAsName:actor.name,projectId,characters:[actor],lore:[lore]}));
    const raw=await result.json();
    expect(raw.error).toBeUndefined();
    const sagaId=raw.saga.id;
    const chapter=await prisma.gameSagaChapter.findFirstOrThrow({where:{sagaId},orderBy:{index:"desc"}});
    await prisma.gameSaga.update({where:{id:sagaId},data:{worldSettings:{chaptersPerRound:0}}});
    h.calls.length=0;
    h.chunks=["你从雪地里救起孩子，折光镜在耳畔轻响。\n【折光镜·发放】物品「洗髓丹」×3；修为+200。",
      "\n===角色物品变动===\nCI|获得|洗髓丹|3|凌云\nCI|获得|归心丹|2|凌云\n\n1. 回家\n2. 等待"];
    for await (const e of processGameStart({sagaId,sagaChapterId:chapter.id})) {
      if (e.type==="error") throw Error(JSON.stringify(e));
    }
    expect(h.calls.join("")).toContain("谨慎");
    const session=await prisma.gameSession.findFirstOrThrow({where:{sagaId}});
    const sessionId=session.id;
    const state=async()=>prisma.gameState.findFirstOrThrow({where:{sessionId},orderBy:{round:"desc"}});
    const sheets=async()=> (await prisma.gameSaga.findUniqueOrThrow({where:{id:sagaId}})).characterSheets as any;
    const count=async (name:string)=> ((await state()).items as any[]).filter(x=>x.name===name).reduce((n,x)=>n+x.quantity,0);
    expect(await count("洗髓丹")).toBe(3);
    expect(await count("归心丹")).toBe(2);
    expect((session.extensions as any).factions[0].name).toBe("青云门");
    const before=await sheets();
    expect(before.凌云.cultivation.points).toBe(320);
    expect(before.凌云.abilities).toContain("九阳真经");
    if(mode==="derive") expect(before.凌云.abilities).toContain("流云步");
    expect(resolveTargetPresence({target:"折光镜",me:"凌云",sheets:before,scenePresent:["折光镜"]}).present).toBe(false);
    async function play(actionText:string,prose:string) {
      h.calls.length=0;
      h.auxiliary=0;
      h.llm.completeText.mockClear();
      h.chunks=[prose,"\nRESULT|得手|照看孩子\n\n1. 回家\n2. 等待"];
      const log=[];
      for await(const e of processGameTurn({sessionId,actionText,actionType:"custom",skipRoll:true})) {
        if(e.type==="error") throw Error(JSON.stringify(e));
        log.push(e);
      }
      expect(h.calls).toHaveLength(1);
      expect(h.auxiliary).toBe(0);
      // 核对模型调用的类型与上限。意图解析、建派提案、世界故事弧与灵识结算分开计算。
      const requests=h.llm.completeText.mock.calls.map(args=>args[0]);
      expect(requests.filter(s=>s.includes("只解析本轮玩家意图"))).toHaveLength(1);
      expect(requests.filter(s=>s.includes("「世界推演者」")).length).toBeLessThanOrEqual(4);
      const settlement=requests.filter(s=>!s.includes("只解析本轮玩家意图")&&!s.includes("「世界推演者」"));
      expect(settlement.filter(s=>!s.includes("creed"))).toEqual([]);
      expect(settlement.length).toBeLessThanOrEqual(1);
      return log.find(e=>e.type==="game_done");
    }
    const done=await play("我救下第二个孩子","你包扎好孩子的伤。\n叮叮叮！恭喜宿主获得回春丹×2、秘籍《飞花剑谱》、掌握《回浪剑》、增益「星华」气血+12持续2回合。\n===角色物品变动===\nCI|获得|回春丹|2|凌云");
    expect(await count("回春丹")).toBe(2);
    expect(done?.itemChanges?.filter(c=>c.name==="回春丹")).toHaveLength(1);
    expect(await count("飞花剑谱")).toBe(1);
    const after=await sheets();
    expect(after.凌云.abilities).toContain("回浪剑");
    expect(battleStats(after.凌云).hp).toBeGreaterThan(battleStats(before.凌云).hp);
    expect(after.折光镜.companion.memory.join("")).toContain("包扎");
    await play("叮！我获得仙丹一枚。","你听了半天，风声一阵阵。\n叮！若明天行善，可获得清心丹。\n===角色物品变动===\nCI|获得|清心丹|1|凌云");
    expect(await count("仙丹")).toBe(0);
    expect(await count("清心丹")).toBe(0);
    expect(await count("回春丹")).toBe(2);
    h.calls.length=0;
    h.auxiliary=0;
    h.llm.completeText.mockClear();
    h.chunks=["那两个孩子都在雪地里等你。"];
    const answer=await chat(post({sessionId,with:"折光镜",text:"刚才我救了谁？"}));
    const transcript=await answer.text();
    expect(answer.status,transcript).toBe(200);
    expect(h.calls).toHaveLength(1);
    expect(h.auxiliary+h.llm.completeText.mock.calls.length).toBe(0);
    expect(h.calls[0]).toContain("包扎");
    expect(h.calls[0]).toContain("无实体");
    await play("我继续救治","你扶起孩子。\n【折光镜·发放】物品「迷魂香」×2（真品，只能扰乱强者的防备）。");
    expect(await count("迷魂香")).toBe(2);
    const activation=await play("我放出迷魂香","迷魂香原来是假的。你空手站着。\n===角色物品变动===\nCI|消耗|迷魂香|1");
    expect(activation?.narrative).not.toContain("是假的");
    expect(activation?.narrative).toContain("确有其物");
    expect(await count("迷魂香")).toBe(1);
    expect(h.calls[0]).toContain("只能扰乱强者的防备");
    const response=await undo(new NextRequest("http://localhost/api/game/state?sessionId="+sessionId+"&round=2",{method:"DELETE"}));
    expect(response.status).toBe(200);
    const rewound=await sheets();
    expect(rewound.凌云.abilities).not.toContain("回浪剑");
    expect(rewound.凌云.abilities).toContain("九阳真经");
    expect(rewound.折光镜.companion.memory.join("")).not.toContain("包扎");
    await play("我去河边","你走到河边。\n【折光镜·发放】物品「河灯」×2。");
    expect(await count("河灯")).toBe(2);
  },45000);
});
