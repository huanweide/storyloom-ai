import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { existsSync, unlinkSync } from "node:fs";

// 真实 game-engine.ts 端到端测试：临时隔离 SQLite + 可编程流式 LLM 替身（零外网、零付费、不碰真档）
const h = vi.hoisted(() => {
  const blocked = vi.fn(() => { throw Error("本用例禁止外联"); });
  vi.stubGlobal("fetch", blocked);
  return {
    blocked,
    file: "",
    chunks: [] as string[],
    onBeforeChunk: undefined as ((idx: number) => Promise<void> | void) | undefined,
    completeText: vi.fn(async (system:string,user:string) => (await import("./test-helpers/single-intent")).singleIntent(system,user)),
  };
});

vi.mock("@/core/llm/game-client", () => ({
  getEffectiveConfig: vi.fn(async () => ({
    provider: "mock",
    apiKey: "offline",
    baseUrl: "http://127.0.0.1:0",
    writerModel: "mock-writer",
  })),
  createLLMClient: vi.fn(() => ({
    chatStream: async function* () {
      for (let i = 0; i < h.chunks.length; i++) {
        if (h.onBeforeChunk) await h.onBeforeChunk(i);
        yield { content: h.chunks[i] };
      }
    },
    chat: async () => ({ content: "" }),
  })),
  completeText: h.completeText,
}));

vi.mock("@/core/llm/client", () => ({
  completeText: h.completeText,
  createLLMClient: vi.fn(() => ({
    chatStream: async function* () {
      for (let i = 0; i < h.chunks.length; i++) {
        if (h.onBeforeChunk) await h.onBeforeChunk(i);
        yield { content: h.chunks[i] };
      }
    },
    chat: async () => ({ content: "" }),
  })),
  getLLMConfigForProject: vi.fn(async () => ({
    provider: "mock",
    apiKey: "offline",
    baseUrl: "http://127.0.0.1:0",
    writerModel: "mock-writer",
  })),
}));

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma/client");
  const { PrismaBetterSqlite3 } = await import("@prisma/adapter-better-sqlite3");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { randomUUID } = await import("node:crypto");
  const { execFileSync } = await import("node:child_process");
  const { DatabaseSync } = await import("node:sqlite");
  h.file = join(tmpdir(), "storyloom-guard06-" + randomUUID() + ".db");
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
import { processGameStart, processGameTurn } from "./game-engine";
import { inheritCrossChapterMemory, parseExtensions } from "./session-extensions";
import type { GameItem } from "./types";

afterEach(() => {
  h.onBeforeChunk = undefined;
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

let seq = 0;
async function seedSaga(opts?: {
  meRealm?: string;
  arts?: Array<{ name: string }>;
  items?: GameItem[];
  ext?: Record<string, unknown>;
  round?: number;
  withChapter?: boolean;
}) {
  seq += 1;
  const tag = `g06-${seq}`;
  const sagaId = `saga-${tag}`;
  const chapterId = `chap-${tag}`;
  const sessionId = `sess-${tag}`;
  const round = opts?.round ?? 1;
  const sheets = {
    主角: { name: "主角", realm: opts?.meRealm || "凡人", location: "黑石崖", powerPanel: { realm: opts?.meRealm || "凡人", arts: opts?.arts || [] } },
    沈狂: { name: "沈狂", realm: "金丹", role: "宗主", location: "黑石崖", orderId: "ord-1", orderLeader: true, pactIdentity: "id-shen" },
    郑七: { name: "郑七", realm: "练气", role: "护卫", location: "黑石崖", orderId: "ord-1", onGuard: true },
  };
  await prisma.gameSaga.create({
    data: {
      id: sagaId,
      title: `测试本-${tag}`,
      playAsName: "主角",
      characterSheets: sheets as any,
      worldSettings: { autoTick: false, narrativeMode: "first" } as any,
    },
  });
  await prisma.gameSagaChapter.create({
    data: { id: chapterId, sagaId, index: 1, title: "第一章", status: "active" },
  });
  const baseExt = {
    causality: [],
    declaredFacts: [],
    goals: [],
    places: { current: "黑石崖", known: ["黑石崖"], visits: { 黑石崖: 1 } },
    clock: { day: 1, period: "morning" },
    ...(opts?.ext || {}),
  };
  await prisma.gameSession.create({
    data: {
      id: sessionId,
      sagaId,
      sagaChapterId: chapterId,
      status: "active",
      currentRound: opts?.withChapter ? 0 : round,
      totalWords: opts?.withChapter ? 0 : 10,
      plotProgress: 5,
      extensions: baseExt as any,
    },
  });
  if (!opts?.withChapter) {
    await prisma.gameState.create({
      data: {
        sessionId,
        round,
        playerAction: "开场",
        narrative: "你站在黑石崖前。",
        options: [],
        entities: [{ name: "沈狂", type: "character", firstSeenRound: 1 }] as any,
        items: (opts?.items || []) as any,
        plotProgress: 5,
        wordCount: 10,
      },
    });
  }
  return { sagaId, chapterId, sessionId };
}

const readSession = (sessionId: string) =>
  prisma.gameSession.findUniqueOrThrow({
    where: { id: sessionId },
    include: { saga: true, states: { orderBy: { round: "asc" } } },
  });

async function drainTurn(
  sessionId: string,
  actionText: string,
  target?: string,
  actionType: "custom" | "combat" | "dialogue" = "custom",
  signal?: AbortSignal
) {
  const events: Array<{ type: string; content?: string; error?: string; atChunk?: number }> = [];
  for await (const ev of processGameTurn({ sessionId, actionText, target, actionType }, signal)) {
    events.push({ type: ev.type, content: (ev as any).content, error: (ev as any).error });
  }
  return events;
}

describe("06 真实 game-engine 端到端验收（临时 SQLite）", () => {
  it("1. 受保护宗主在场但日常对话：流式 token 逐句实时到达（不再整段延迟）", async () => {
    const { sessionId } = await seedSaga();
    const seenDuringStream: string[] = [];
    h.chunks = [
      "山风掠过黑石崖的石阶。",
      "沈狂抬眼看你一眼，淡淡道：今日无事。",
      "\n\n1. 告退\n2. 再问一句\n3. 四处看看",
    ];
    let emittedBeforeFinalChunk = 0;
    const events: Array<{ type: string; content?: string }> = [];
    for await (const ev of processGameTurn({ sessionId, actionText: "跟沈狂问个好", target: "沈狂", actionType: "dialogue" })) {
      events.push({ type: ev.type, content: (ev as any).content });
      if (ev.type === "token" && ev.content) {
        seenDuringStream.push(ev.content);
        if (seenDuringStream.length === 1) emittedBeforeFinalChunk += 1;
      }
    }
    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(events.some((e) => e.type === "game_done")).toBe(true);
    // 流式输出阶段至少分批吐出 ≥2 个 token 事件（非流结束一口气倾倒）
    expect(seenDuringStream.length).toBeGreaterThanOrEqual(2);
    expect(emittedBeforeFinalChunk).toBe(1);
    expect(seenDuringStream.join("")).toContain("沈狂抬眼看你一眼");
  });

  it("2. 凡人未准备毒杀宗主：拦截整轮、零违规文本泄露、world_patch 不落盘、毒药不扣", async () => {
    const poison: GameItem = { name: "断肠散", owner: "主角", quantity: 1, category: "consumable", source: "购入", acquiredRound: 1 };
    const { sessionId } = await seedSaga({ items: [poison] });
    h.chunks = [
      "你趁人不备倒出毒粉。",
      "沈狂当场暴毙，气绝身亡。",
      '\nRESULT|fatal|沈狂死了\n<world_patch>{"dead":["沈狂"],"bias":[{"who":"沈狂","tone":"negative","strength":3,"summary":"下毒"}],"alertDelta":2}</world_patch>',
    ];
    const events = await drainTurn(sessionId, "用断肠散毒死沈狂", "沈狂");
    const err = events.find((e) => e.type === "error");
    expect(err?.error).toMatch(/死亡名单与在场、实物或本事不符|缺少同场、准备或实力依据/);
    expect(events.filter((e) => e.type === "token").map((e) => e.content).join("")).not.toContain("暴毙");

    const after = await readSession(sessionId);
    const sheets = after.saga!.characterSheets as Record<string, any>;
    expect(sheets["沈狂"].dead).toBeFalsy();
    expect(after.currentRound).toBe(1);
    expect(after.states).toHaveLength(1);
    expect((after.states[0].items as any[])[0].quantity).toBe(1);
    const ext = parseExtensions(after.extensions);
    expect(ext.npcBiases || []).toHaveLength(0);
    expect(ext.consequences?.transgression?.incidents?.length || 0).toBe(0);
  });

  it("3. 备毒 → undecided 不扣 → 同场充分准备执行成功：毒药只扣 1 次（防重复扣除）且死亡双口径落库", async () => {
    const poison: GameItem = { name: "断肠散", owner: "主角", quantity: 2, category: "consumable", source: "黑市", acquiredRound: 1 };
    const { sessionId } = await seedSaga({
      meRealm: "元婴",
      arts: [{ name: "百毒真经" }],
      items: [poison],
    });

    // 第一回合：备毒（不扣毒药，写入 orderPrep）
    h.chunks = ["你暗中备好断肠散，盯紧了沈狂的茶壶。", "\nRESULT|gained|备好毒物\n1. 伺机下毒\n2. 放弃"];
    const prepEvents = await drainTurn(sessionId, "对沈狂备毒", "沈狂");
    expect(prepEvents.some((e) => e.type === "error")).toBe(false);
    const afterPrep = await readSession(sessionId);
    const prepExt = parseExtensions(afterPrep.extensions);
    expect(prepExt.orderPrep?.target).toBe("沈狂");
    expect(prepExt.orderPrep?.drug).toBe("断肠散");
    expect((afterPrep.states.at(-1)!.items as any[])[0].quantity).toBe(2);

    // 第二回合：施毒但结果 undecided → 不扣毒药、不误删 orderPrep
    h.chunks = ["你还没找到下手的空隙，茶壶一直被人看着。", "\nRESULT|undecided|未落定\n1. 再等\n2. 撤"];
    const waitEvents = await drainTurn(sessionId, "给沈狂下毒", "沈狂");
    expect(waitEvents.some((e) => e.type === "error")).toBe(false);
    const afterWait = await readSession(sessionId);
    expect(parseExtensions(afterWait.extensions).orderPrep?.target).toBe("沈狂");
    expect((afterWait.states.at(-1)!.items as any[])[0].quantity).toBe(2);

    // 第三回合：同场充分准备执行成功，且模型同时发了规范 CI|消耗|断肠散 和 RESULT|fatal（验证即使 RESULT 写英文不命中 attempt 枚举，也不分裂成"人死了但毒药和 orderPrep 都在"！）
    h.chunks = [
      "沈狂喝下毒茶，毒发身死，倒地不起。",
      '\nRESULT|fatal|沈狂毒发身亡\n===角色物品变动===\nCI|消耗|断肠散|1|主角\n<world_patch>{"dead":["沈狂"]}</world_patch>',
    ];
    const killEvents = await drainTurn(sessionId, "给沈狂下毒", "沈狂");
    expect(killEvents.some((e) => e.type === "error")).toBe(false);
    const afterKill = await readSession(sessionId);
    const killItems = afterKill.states.at(-1)!.items as any[];
    const poisonLeft = killItems.find((i) => i.name === "断肠散")?.quantity ?? 0;
    expect(poisonLeft).toBe(1); // 绝对不能 2→0 双扣，也不能 2→2 漏扣！
    expect(parseExtensions(afterKill.extensions).orderPrep).toBeUndefined();
    const sheets = afterKill.saga!.characterSheets as Record<string, any>;
    expect(sheets["沈狂"].dead).toBe(true);
    expect(sheets["沈狂"].relationState?.dead).toBe(true);
  });

  it("4. 并发冲突（推演期间 orderPrep/orders 被修改）：主事务报错回滚，world_patch 绝不提前落盘", async () => {
    const poison: GameItem = { name: "断肠散", owner: "主角", quantity: 1, category: "consumable", source: "黑市", acquiredRound: 1 };
    const { sessionId } = await seedSaga({
      meRealm: "元婴",
      arts: [{ name: "百毒真经" }],
      items: [poison],
      ext: { orderPrep: { target: "沈狂", me: "主角", place: "黑石崖", round: 1, drug: "断肠散", mode: "poison" } },
      round: 2,
    });
    h.chunks = [
      "沈狂喝下茶水，毒发身死。",
      '\nRESULT|fatal|沈狂死了\n<world_patch>{"dead":["沈狂"],"bias":[{"who":"郑七","tone":"negative","strength":3,"summary":"惊怒"}],"alertDelta":3}</world_patch>',
    ];
    // 在流式第 1 块到达时并发改掉 DB 里的 orderPrep，制造真实竞态冲突
    h.onBeforeChunk = async (idx) => {
      if (idx === 1) {
        const cur = await prisma.gameSession.findUniqueOrThrow({ where: { id: sessionId } });
        const ext = parseExtensions(cur.extensions);
        await prisma.gameSession.update({
          where: { id: sessionId },
          data: { extensions: { ...ext, orderPrep: { target: "郑七", me: "主角", place: "黑石崖", round: 2, drug: "断肠散", mode: "poison" } } as any },
        });
      }
    };
    await expect(drainTurn(sessionId, "给沈狂下毒", "沈狂")).rejects.toThrow("准备状态有更新");
    const after = await readSession(sessionId);
    const sheets = after.saga!.characterSheets as Record<string, any>;
    // 关键铁证：world_patch 没先落盘，沈狂仍活着、郑七无偏见、round 未进、毒药未扣！
    expect(sheets["沈狂"].dead).toBeFalsy();
    expect(after.currentRound).toBe(2);
    expect((after.states.at(-1)!.items as any[])[0].quantity).toBe(1);
    const ext = parseExtensions(after.extensions);
    expect(ext.npcBiases || []).toHaveLength(0);
    expect(ext.consequences?.transgression?.incidents?.length || 0).toBe(0);
  });

  it("5. 否定句、旁人转述与无关消耗品购买：正常放行，不误判 kill、不误拦包子", async () => {
    const poison: GameItem = { name: "断肠散", owner: "主角", quantity: 1, category: "consumable", source: "黑市", acquiredRound: 1 };
    const { sessionId } = await seedSaga({ items: [poison] });
    h.chunks = [
      "你跟掌柜打听：听说沈狂前年差点被人毒死，但我可不打算对他下毒。",
      "掌柜笑着递给你一盒桂花糕，沈狂安然无恙地坐在堂上。",
      "\n===角色物品变动===\nCI|获得|桂花糕|1|主角\nRESULT|gained|买下桂花糕\n1. 继续闲聊\n2. 离开",
    ];
    const events = await drainTurn(sessionId, "打听听说沈狂前年差点被人毒死，我不打算下毒，买桂花糕", "沈狂");
    expect(events.some((e) => e.type === "error")).toBe(false);
    const after = await readSession(sessionId);
    const items = after.states.at(-1)!.items as any[];
    expect(items.find((i) => i.name === "断肠散")?.quantity).toBe(1);
    expect(items.find((i) => i.name === "桂花糕")?.quantity).toBe(1);
  });

  it("6. 有效司法判决（含未来 palace_tailoring 重罪）不被强者防护拦截，口头伪造仍被拦", async () => {
    // 6a. 无案卷但嘴上喊“官府判他死刑” → 必须拦
    const fake = await seedSaga();
    h.chunks = ["官府判他死刑，沈狂当场伏诛。", '\nRESULT|fatal|伏诛\n<world_patch>{"dead":["沈狂"]}</world_patch>'];
    const fakeEvents = await drainTurn(fake.sessionId, "依官府判决处决沈狂", "沈狂");
    expect(fakeEvents.some((e) => e.type === "error")).toBe(true);
    expect(((await readSession(fake.sessionId)).saga!.characterSheets as Record<string, any>)["沈狂"].dead).toBeFalsy();

    // 6b. 真实 justice 案卷（crime=palace_tailoring，verdict=death，reviewUntil<=round）→ 放行！
    const valid = await seedSaga({
      round: 4,
      ext: {
        justice: {
          version: 1,
          wanted: "clear",
          attention: 0,
          masked: false,
          bounty: 0,
          cases: [
            {
              id: "palace-case-1",
              crime: "palace_tailoring",
              label: "沈狂私制宫服重罪",
              severity: 3,
              since: 1,
              status: "custody",
              evidence: [{ kind: "physical", text: "违制龙袍", weight: 5 }],
              defense: [],
              sentenceDays: 0,
              daysServed: 0,
              fine: 0,
              bail: 0,
              bounty: 0,
              clearCost: 0,
              verdict: "death",
              reviewUntil: 4,
              identityConfirmed: true,
            },
          ],
        },
      },
    });
    h.chunks = ["依巡守卫所复核死刑判词，沈狂伏诛。", '\nRESULT|fatal|依法处决\n<world_patch>{"dead":["沈狂"]}</world_patch>'];
    const okEvents = await drainTurn(valid.sessionId, "依复核判决处决沈狂", "沈狂");
    expect(okEvents.some((e) => e.type === "error")).toBe(false);
    const afterValid = await readSession(valid.sessionId);
    expect((afterValid.saga!.characterSheets as Record<string, any>)["沈狂"].dead).toBe(true);
  });

  it("7. 开篇路径：普通开篇实时流式吐出不整段缓冲；抽风写死强者时拦截且 world_patch 零落盘", async () => {
    const ok = await seedSaga({ withChapter: true });
    h.chunks = ["晨雾笼罩黑石崖。", "沈狂站在廊下远眺山门。", "\n1. 上前行礼\n2. 转身离去"];
    const okTokens: string[] = [];
    const okEvents: Array<{ type: string }> = [];
    for await (const ev of processGameStart({ sagaId: ok.sagaId, sagaChapterId: ok.chapterId })) {
      okEvents.push({ type: ev.type });
      if (ev.type === "token" && (ev as any).content) okTokens.push((ev as any).content);
    }
    expect(okEvents.some((e) => e.type === "error")).toBe(false);
    expect(okTokens.length).toBeGreaterThanOrEqual(2);

    const bad = await seedSaga({ withChapter: true });
    h.chunks = ["开场刚落。", "沈狂突然暴毙身亡。", '\nRESULT|fatal|死了\n<world_patch>{"dead":["沈狂"]}</world_patch>'];
    const badEvents: Array<{ type: string; content?: string; error?: string }> = [];
    for await (const ev of processGameStart({ sagaId: bad.sagaId, sagaChapterId: bad.chapterId })) {
      badEvents.push({ type: ev.type, content: (ev as any).content, error: (ev as any).error });
    }
    expect(badEvents.some((e) => e.type === "error")).toBe(true);
    expect(badEvents.filter((e) => e.type === "token").map((e) => e.content).join("")).not.toContain("暴毙");
    const badSaga = await prisma.gameSaga.findUniqueOrThrow({ where: { id: bad.sagaId } });
    expect((badSaga.characterSheets as Record<string, any>)["沈狂"].dead).toBeFalsy();
    const badStates = await prisma.gameState.findMany({ where: { session: { sagaId: bad.sagaId } } });
    expect(badStates).toHaveLength(0);
  });

  it("8. 读档恢复与跨章继承：orders 保留、绑旧 round 的 orderPrep 自动清除，追缉目标被防护拦截", async () => {
    const hunt = await seedSaga({
      ext: {
        orderPrep: { target: "沈狂", me: "主角", place: "黑石崖", round: 1, drug: "断肠散", mode: "poison" },
        pacts: {
          sequence: 1,
          jobs: [
            {
              id: "job-1",
              version: 1,
              stage: "active",
              agreed: ["主角"],
              payment: "none",
              origin: "黑石崖",
              currency: "灵石",
              round: 1,
              terms: {
                issuer: "主角",
                holder: "主角",
                title: "追杀沈狂",
                text: "在黑石崖寻到并击杀沈狂",
                name: "黑石崖",
                parent: "",
                reward: { kind: "money", amount: 10 },
                mode: "escrow",
                kind: "deed",
                subject: "沈狂",
                onsite: true,
                hunt: { aim: "kill", source: "card", together: false },
              },
              trail: { lead: "黑石崖", key: "id-shen", identified: "黑石崖", description: "沈狂 · 宗主" },
              log: [],
            },
          ],
        },
      },
    });
    // 自由描述攻击（不命中旧 verbs 狭窄词表）仍应被 guard 拦截，悬赏不得完成
    h.chunks = ["你一掌拍向沈狂天灵盖，他当场丧命。", '\nRESULT|fatal|死了\n<world_patch>{"dead":["沈狂"]}</world_patch>'];
    const huntEvents = await drainTurn(hunt.sessionId, "一掌拍碎沈狂的天灵盖", "沈狂");
    expect(huntEvents.some((e) => e.type === "error")).toBe(true);
    const afterHunt = await readSession(hunt.sessionId);
    expect(parseExtensions(afterHunt.extensions).pacts?.jobs[0].trail?.result).toBeFalsy();

    // 跨章继承验证：orders 保留，orderPrep 清除
    const carried = inheritCrossChapterMemory({
      ...parseExtensions(afterHunt.extensions),
      declaredFacts: [{ id: "df1", text: "山风凛冽", declaredRound: 1 }],
    });
    expect(carried.orderPrep).toBeUndefined();
    expect(carried.declaredFacts).toHaveLength(1);
  });

  it("9. AbortController 中途中止与标准中文 RESULT|丧命 无 world_patch 两条路径均保持原子一致", async () => {
    // 9a. 流式期触发 abort：绝不提前写入 world_patch（dead/bias/alertDelta）
    const poison: GameItem = { name: "断肠散", owner: "主角", quantity: 1, category: "consumable", source: "黑市", acquiredRound: 1 };
    const abortedCase = await seedSaga({
      meRealm: "元婴",
      arts: [{ name: "百毒真经" }],
      items: [poison],
      ext: { orderPrep: { target: "沈狂", me: "主角", place: "黑石崖", round: 1, drug: "断肠散", mode: "poison" } },
      round: 2,
    });
    const ac = new AbortController();
    h.chunks = [
      "沈狂饮下茶盏。",
      '毒发身死。\nRESULT|丧命|沈狂身亡\n<world_patch>{"dead":["沈狂"],"bias":[{"who":"郑七","tone":"negative","strength":3,"summary":"惊变"}],"alertDelta":2}</world_patch>',
    ];
    h.onBeforeChunk = async (idx) => {
      if (idx === 1) ac.abort();
    };
    const abortEvents = await drainTurn(abortedCase.sessionId, "给沈狂下毒", "沈狂", "custom", ac.signal);
    expect(abortEvents.some((e) => e.type === "game_done")).toBe(false);
    const afterAbort = await readSession(abortedCase.sessionId);
    expect((afterAbort.saga!.characterSheets as Record<string, any>)["沈狂"].dead).toBeFalsy();
    expect(afterAbort.currentRound).toBe(2);
    expect((afterAbort.states.at(-1)!.items as any[])[0].quantity).toBe(1);
    expect(parseExtensions(afterAbort.extensions).npcBiases || []).toHaveLength(0);

    // 9b. 标准中文 RESULT|丧命 且不带 world_patch.dead：仍走 stateWriter.updateSheets 标死并扣 1 次毒药 + 清理 orderPrep
    h.onBeforeChunk = undefined;
    const chineseCase = await seedSaga({
      meRealm: "元婴",
      arts: [{ name: "百毒真经" }],
      items: [{ ...poison, quantity: 2 }],
      ext: { orderPrep: { target: "沈狂", me: "主角", place: "黑石崖", round: 1, drug: "断肠散", mode: "poison" } },
      round: 2,
    });
    h.chunks = [
      "沈狂仰面倒下，毒发断气。",
      "\nRESULT|丧命|沈狂身亡\n1. 离开现场\n2. 搜身",
    ];
    const cnEvents = await drainTurn(chineseCase.sessionId, "给沈狂下毒", "沈狂", "combat");
    expect(cnEvents.some((e) => e.type === "error")).toBe(false);
    const afterCn = await readSession(chineseCase.sessionId);
    expect((afterCn.saga!.characterSheets as Record<string, any>)["沈狂"].dead).toBe(true);
    expect((afterCn.states.at(-1)!.items as any[]).find((i) => i.name === "断肠散")?.quantity).toBe(1);
    expect(parseExtensions(afterCn.extensions).orderPrep).toBeUndefined();
  });
});
