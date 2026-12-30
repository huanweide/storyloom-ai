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
    chunks: [] as string[],
    offline:false,
    llm: {
      getEffectiveConfig: config,
      getLLMConfigForProject: config,
      createLLMClient: () => ({
        chatStream: async function* () {
          if (h.offline) throw Error("本地断流");
          for (const content of h.chunks) yield { content };
        },
        chat: async () => ({ content: "" }),
      }),
      completeText: vi.fn(async () => ({ content: "" })),
    },
  };
});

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
  h.file = join(tmpdir(), "storyloom-study-" + randomUUID() + ".db");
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
import { processGameTurn } from "./game-engine";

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


describe("正文自由输入与修习共用同一存档", () => {
  it("实库重读、拒绝、重练、掌握和事件回声", async () => {
    const sagaId = "test-study", sessionId = "study-session";
    await prisma.gameSaga.create({ data: {
      id: sagaId, playAsName: "陆云", title: "习剑",
      characterSheets: {
        陆云: { name: "陆云", avatarVersion: 1, abilities: [], status: { spirit: 50 }, trainingState: { stamina: 80 } },
        青竹: { name: "青竹", avatarVersion: 1, abilities: ["回浪剑"], status: { location: "前院" } },
      },
      worldSettings: {autoTick:false},
    } });
    await prisma.gameSagaChapter.create({ data: { id:"chapter", sagaId, index:1, title:"前院", status:"active" } });
    await prisma.gameSession.create({ data: {
      id:sessionId, sagaId, sagaChapterId:"chapter", status:"active", currentRound:1,
      extensions: {places:{current:"前院", known:["前院"]}, clock:{day:1,period:"morning"}},
    } });
    await prisma.gameState.create({data:{
      sessionId, round:1, playerAction:"开场", narrative:"青竹立在院中。",
      items:[{name:"飞花剑谱",quantity:1,owner:"主角",category:"manual",source:"藏书",acquiredRound:1}],
      entities:[{name:"青竹",type:"character",firstSeenRound:1}], options:[], plotProgress:5, wordCount:8,
    }});
    async function play(text:string, prose:string, d100?:number) {
      h.chunks = [prose, "\nRESULT|得手|练剑\n\n1. 回房\n2. 散步\n3. 再练"];
      const log = [];
      for await (const ev of processGameTurn({sessionId, actionText:text, actionType:"custom",skipRoll:!d100,preRolled:d100?{d100,successRate:55}:undefined})) {
        if (ev.type === "error") throw Error(JSON.stringify(ev));
        log.push(ev.type);
      }
      expect(log).toContain("game_done");
      const row = await prisma.gameSession.findUniqueOrThrow({where:{id:sessionId},include:{saga:true}});
      const state=await prisma.gameState.findFirstOrThrow({where:{sessionId},orderBy:{round:"desc"}});
      return { card:(row.saga!.characterSheets as any).陆云, ext:row.extensions as any,
        items:state.items as any[],narrative:state.narrative,round:row.currentRound };
    }
    const ask = "向青竹请教「回浪剑」并跟练";
    const prose = "青竹亲自示范回浪剑，你跟着练了一遍。";
    const claim = await play("我已学会回浪剑", "你学会回浪剑，已经精通。");
    expect(claim.card.abilities).toEqual([]);
    expect(claim.card.powerPending).toBeUndefined();
    expect(claim.card.trainingState.stamina).toBe(80);
    const refusal = await play(ask, "青竹拒绝传授，转身坐下。");
    expect(refusal.card.study).toBeUndefined();
    // 即使模型回传“得手”，掷骰明确失败也不能凭空入门。
    const missed = await play(ask, prose, 98);
    expect(missed.card.study).toBeUndefined();
    expect(missed.card.abilities).toEqual([]);
    const first = await play(ask, prose);
    expect(first.card.study?.lessons[0]?.name).toBe("回浪剑");
    expect(first.card.abilities).toEqual([]);
    expect(first.card.trainingState.stamina).toBeLessThan(80);
    expect(first.ext.clock).not.toEqual(refusal.ext.clock);
    expect(first.ext.npcEvents.some((e:any)=>e.line.includes("回浪剑") && e.who.includes("青竹"))).toBe(true);
    await play(ask, prose);
    const learned = await play(ask, prose);
    expect(learned.card.abilities).toEqual(["回浪剑"]);
    const book = await play("参悟《飞花剑谱》", "你照着飞花剑谱反复演练。");
    expect(book.card.study.lessons.some((x:any)=>x.name==="飞花剑谱")).toBe(true);
    expect(book.card.abilities).toEqual(["回浪剑"]);
    const pending=book.ext.npcEvents.find((e:any)=>e.source==="study" && e.turnId===null);
    expect(pending).toMatchObject({target:"飞花剑谱",action:"learn"});
    h.offline=true;
    const rain=await play("我在雨里自悟","");
    expect(rain.ext.npcEvents.find((e:any)=>e.id===pending.id)?.turnId).toBe(rain.round);
    expect(rain.ext.npcEvents.some((e:any)=>e.action==="insight" && e.turnId===null)).toBe(true);
    expect(rain.narrative).toContain("飞花剑谱");
    const ext=rain.ext;
    ext.places.current="布庄";
    await prisma.gameSession.update({where:{id:sessionId},data:{extensions:ext}});
    await prisma.gameState.update({where:{sessionId_round:{sessionId,round:rain.round}},data:{
      items:[...rain.items,{name:"绸布",quantity:2,owner:"主角",category:"other",source:"市集",acquiredRound:1}],
    }});
    const made=await play("给她裁件肚兜","");
    expect(made.items.filter(i=>i.craft?.slot==="intimate")).toHaveLength(1);
    expect(made.items.find(i=>i.name==="绸布").quantity).toBe(1);
    expect(made.ext.npcEvents.some((e:any)=>e.source==="craft"&&e.turnId===null)).toBe(true);
    h.offline=false;
    const again=await play("给她裁件肚兜","你拿起绸布。\nCI|获得|肚兜|1|主角");
    expect(again.items.filter(i=>i.name.includes("肚兜"))).toHaveLength(2);
    expect(again.items.some(i=>i.name==="绸布")).toBe(false);
    h.offline=true;
    const failed=await play("参悟《飞花剑谱》","",99);
    expect(failed.card.study.lessons.find((l:any)=>l.name==="飞花剑谱").xp).toBe(1);
    const success=await play("参悟《飞花剑谱》","",1);
    expect(success.card.study.lessons.find((l:any)=>l.name==="飞花剑谱").xp).toBe(2);
  }, 30000);
});
