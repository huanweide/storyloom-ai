import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { existsSync, unlinkSync } from "node:fs";

// 路由、事务和 Prisma 查询都走实装。替换唯一的数据库入口，不载入项目连接配置。
const sandbox = vi.hoisted(() => {
  const blocked = vi.fn(() => { throw Error("本用例禁止外联或访问模型"); });
  vi.stubGlobal("fetch", blocked);
  return { blocked, file: "", model: vi.fn() };
});
vi.mock("@/core/llm/game-client", () => ({
  getEffectiveConfig: sandbox.blocked,
  completeText: sandbox.model,
  createLLMClient: sandbox.blocked,
}));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma/client");
  const { PrismaBetterSqlite3 } = await import("@prisma/adapter-better-sqlite3");
  const { tmpdir } = await import("node:os"), { join } = await import("node:path");
  const { randomUUID } = await import("node:crypto");
  const { execFileSync } = await import("node:child_process");
  const { DatabaseSync } = await import("node:sqlite");
  sandbox.file = join(tmpdir(), "storyloom-orders-" + randomUUID() + ".db");
  const url = "file:" + sandbox.file.replaceAll("\\", "/");
  const ddl = execFileSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "diff", "--from-empty", "--to-schema", "prisma/schema.prisma", "--script"],
    { encoding: "utf8", env: { ...process.env, DATABASE_URL: url, CHECKPOINT_DISABLE: "1", PRISMA_HIDE_UPDATE_MESSAGE: "1" } }
  );
  const db = new DatabaseSync(sandbox.file);
  try { db.exec(ddl); } finally { db.close(); }
  return { prisma: new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) }) };
});

import { prisma } from "@/lib/prisma";
import { GET, POST } from "./route";
import { parseExtensions } from "@/core/game/session-extensions";
import { advance } from "@/core/game/orders";
import { autonomousPlan, createSect, type SectWorld } from "@/core/game/sect-life";
import type { GameItem } from "@/core/game/types";

afterEach(() => { expect(sandbox.blocked).not.toHaveBeenCalled(); });
afterAll(async () => {
  try { await prisma.$disconnect(); }
  finally {
    if (sandbox.file) {
      for (const suffix of ["", "-shm", "-wal", "-journal"]) {
        const file = sandbox.file + suffix;
        if (existsSync(file)) unlinkSync(file);
      }
    }
    vi.unstubAllGlobals();
  }
});

const plan = {
  name: "玄天宗",
  base: "黑石崖",
  creed: "只收敢提刀拼命的狠人",
  style: "砍完就跑，不恋战",
  ambition: "夺下芦花渡盐道",
  ranks: ["外刃", "执刃", "宗主"],
  rankThresholds: [0, 3, 10],
  mission: "夜袭渡口",
  destination: "芦花渡",
  risk: 3,
  kit: [
    { name: "玄天宗令牌", slot: "accessory" as const, kind: "token" as const, materials: { 铜料: 1 }, labor: 1, work: 1 },
    { name: "开山刀", slot: "held" as const, kind: "weapon" as const, materials: { 玄铁: 1 }, labor: 2, work: 1 },
  ],
  recruitPolicy: { minRealm: "练气", requiredSkill: "刀|斩|斧|武", maxMembers: 16 },
  treasury: { silver: 50, materials: { 铜料: 9, 玄铁: 9 }, source: "旧寨积蓄" },
  members: [
    { name: "沈狂", realm: "金丹", skill: "裂山刀法", motive: "称霸渡口", role: "leader" as const },
    { name: "赵狠", realm: "筑基", skill: "断魂斩", motive: "赎出家人", role: "field" as const },
    { name: "孙豹", realm: "筑基", skill: "伏击刀", motive: "替兄报仇", role: "field" as const },
    { name: "钱鬼", realm: "练气", skill: "夜袭斩", motive: "贪图盐利", role: "field" as const },
    { name: "周铁", realm: "练气", skill: "锻刀淬刃", motive: "打遍名刃", role: "artisan" as const },
    { name: "吴六", realm: "练气", skill: "操舟截船", motive: "躲避官府", role: "field" as const },
    { name: "郑七", realm: "练气", skill: "哨探护门", motive: "求口饱饭", role: "guard" as const },
    { name: "冯八", realm: "练气", skill: "重刀守寨", motive: "效忠沈狂", role: "guard" as const },
  ].map(member => ({ ...member, consent: true })),
  candidate: { name: "快刀七", realm: "练气", skill: "快刀", motive: "混江湖" },
};

const url = "http://localhost/api/game/world/faction";
const id = "org-local";
const send = (body: Record<string, unknown>) =>
  POST(new Request(url, { method: "POST", body: JSON.stringify({ sessionId: id, ...body }) }));
async function arrive(room:string){
 const response=await send({action:"enterRoom",name:"玄天宗",room});
 const data=await response.json();
 expect(data.ok,JSON.stringify(data.error)).toBe(true);
 return {room,entry:data.entry};
}
const read = () => prisma.gameSession.findUniqueOrThrow({ where: { id }, include: { saga: true, states: { orderBy: { round: "desc" }, take: 1 } } });

beforeAll(async () => {
  await prisma.gameSaga.create({ data: { id, title: "名册", playAsName: "小明", characterSheets: { 小明: { name: "小明", realm: "练气", location: "黑石崖" } } } });
  await prisma.gameSagaChapter.create({ data: { id, sagaId: id, index: 1, title: "初会" } });
  await prisma.gameSession.create({
    data: {
      id,
      sagaId: id,
      sagaChapterId: id,
      currentRound: 1,
      extensions: {places:{current:"黑石崖",known:["黑石崖"]},economy: { wallet: { currency: "两", amount: 10 }, priceScale: 1 } },
      states: { create: { round: 1, playerAction: "初来", narrative: "抵达山脚", items: [{ name: "铜料", owner: "小明", quantity: 1, category: "other", source: "集市", acquiredRound: 1 }] } },
    },
  });
});

it("无模型和伪造方案都不写入，陌生人无权派人/招新/造物", async () => {
  sandbox.model.mockRejectedValueOnce(Error("离线")).mockResolvedValueOnce("{}");
  expect((await send({ action: "organize", place:"黑石崖", name: "聚集刀客夺渡口" })).status).toBe(503);
  expect((await send({ action: "organize", place:"黑石崖", name: "聚集刀客夺渡口" })).status).toBe(422);
  expect((await send({ action: "dispatch", name: "玄天宗", note: "去" })).status).toBe(409);
  expect((await send({ action: "recruit", name: "玄天宗" })).status).toBe(409);
  expect((await send({ action: "craft", name: "玄天宗", member: "小明", slot: "accessory" })).status).toBe(409);
});

it("建派、视角隔离、造物入库、投帖入门、玩家领装幂等、自由选队与提前撤回全链路", async () => {
  // 1. 建派
  sandbox.model.mockResolvedValueOnce(JSON.stringify(plan));
  const result = await (await send({ action: "organize", place:"黑石崖", name: "疯子刀客宗门玄天宗" })).json();
  expect(result).toMatchObject({ ok: true, name: "玄天宗" });
  let row = await read();
  let sheets = row.saga!.characterSheets as Record<string, any>;
  expect(Object.keys(sheets)).toHaveLength(9);

  // 2. 门外视角不泄露首领暗谋与账本
  const outsiderView = await (await GET(new Request(url + "?sessionId=" + id))).json();
  expect(outsiderView.factions.some((f: any) => f.name === "玄天宗")).toBe(true);
  expect(outsiderView.orders[0].news).toBe("");
  expect(JSON.stringify(outsiderView.orders)).not.toContain("夺下芦花渡盐道");
  expect(outsiderView.orders[0].treasury).toBeUndefined();

  // 3. 推进多拍完成原成员造物与录用
  const ext = parseExtensions(row.extensions);
  const state = { sheets, orders: ext.orders!, items: (row.states[0].items as unknown as GameItem[]) };
  for (let round = 2; round <= 19; round++) advance(state, round);
  await prisma.gameSaga.update({ where: { id }, data: { characterSheets: JSON.parse(JSON.stringify(sheets)) } });
  await prisma.gameState.update({ where: { id: row.states[0].id }, data: { items: JSON.parse(JSON.stringify(state.items)) } });
  await prisma.gameSession.update({ where: { id }, data: { extensions: JSON.parse(JSON.stringify(ext)) } });

  await prisma.gameSession.update({where:{id},data:{extensions:JSON.parse(JSON.stringify({...ext,places:{current:"南津镇",known:["南津镇"]},townVisit:{venue:"inn",room:"lobby"}}))}});
  // 4. 无线索时打听毫无用处（不调模型、不白送规模/门人/据点）；隔空投帖 409 拦截；发现真实据点并亲赴现场后才能当面商议入门
  const callsBeforeScout = sandbox.model.mock.calls.length;
  const emptyScout = await (await send({ action: "scout", name: "玄天宗" })).json();
  expect(emptyScout).toMatchObject({ ok: true, facts: [], reason: "无线索" });
  expect(sandbox.model.mock.calls.length).toBe(callsBeforeScout);
  expect(parseExtensions((await read()).extensions).places?.landmarks || []).not.toContain("黑石崖");

  const remoteBlocked = await send({ action: "apply", name: "玄天宗", note: "隔空投帖" });
  expect(remoteBlocked.status).toBe(409);

  const disc = await (await send({ action: "discoverSite", name: "玄天宗", site: "黑石崖", source: "酒楼打听" })).json();
  expect(disc.ok).toBe(true);
  // 还没站到黑石崖仍拒绝
  expect((await send({ action: "apply", name: "玄天宗", note: "人还在外面" })).status).toBe(409);

  // 抵达黑石崖现场，且同步 places.landmarks
  const afterDisc = parseExtensions((await read()).extensions);
  expect(afterDisc.places?.landmarks).toContain("黑石崖");
  await prisma.gameSession.update({
    where: { id },
    data: { extensions: JSON.parse(JSON.stringify({ ...afterDisc, places: { ...afterDisc.places, current: "黑石崖", known: ["黑石崖"], visits: { 黑石崖: 1 } } })) },
  });

  sandbox.model.mockResolvedValueOnce(JSON.stringify({ decision: "accepted", reason: "有胆气", rank: "宗主" }));
  const gate=await arrive("山门");
  const apply = await (await send({ ...gate,action: "apply", name: "玄天宗", note: "我敢提刀" })).json();
  expect(apply).toMatchObject({ ok: true, decision: { rank: "外刃" } });

  // 5. 门内视角可见成员表、库房、凭证核对
  const insiderView = await (await GET(new Request(url + "?sessionId=" + id))).json();
  expect(insiderView.orders[0].inside).toBe(true);
  expect(JSON.stringify(insiderView)).not.toMatch(/memberCount|guardCount|lorePct|夺下芦花渡盐道|孙豹|冯八/);
  expect(insiderView.orders[0].members.map((m: any) => m.name)).toEqual(["小明"]);
  expect(insiderView.orders[0].treasury).toBeDefined();
  expect(insiderView.orders[0].ledgerSummary.balanced).toBe(true);

  // 6. 玩家先尝试造领玄天宗令牌（缺铜料 409，绝不造物！）
  expect((await send({...gate,action:"deposit",name:"玄天宗",silver:1})).status).toBe(409);
  const lack = await send({ ...await arrive("锻造坊"),action: "craft", name: "玄天宗", member: "小明", slot: "accessory", requestId: "r-lack" });
  expect(lack.status).toBe(409);
  expect((await lack.json()).shortage?.reason).toContain("缺铜料");

  // 7. 超额注资被拒（不透支），再把行囊里真实的铜料和钱囊银子交入库房，造领令牌（含幂等重放）
  const store=await arrive("账房与仓廪");
  const overDep = await send({ ...store, action: "deposit", name: "玄天宗", silver: 50, requestId: "dep-over" });
  expect(overDep.status).toBe(409);
  const dep = await send({ ...store, action: "deposit", name: "玄天宗", silver: 5, materials: { 铜料: 1 }, requestId: "dep-1" });
  expect(dep.status).toBe(200);
  expect((parseExtensions((await read()).extensions).economy as any).wallet.amount).toBe(5);
  const forge=await arrive("锻造坊");
  expect((await send({...store,action:"deposit",name:"玄天宗",silver:1})).status).toBe(409);
  const c1 = await (await send({ ...forge,action: "craft", name: "玄天宗", member: "小明", slot: "accessory", requestId: "craft-tok-1" })).json();
  expect(c1.ok).toBe(true);
  const c1Dup = await (await send({ ...forge,action: "craft", name: "玄天宗", member: "小明", slot: "accessory", requestId: "craft-tok-1" })).json();
  expect(c1Dup).toMatchObject({ ok: true, idempotent: true });

  // 挂失撤销不自动补发
  const rev = await (await send({ ...await arrive("账房与仓廪"),action: "revoke", name: "玄天宗", voucherId: c1.voucher.id, reason: "丢失" })).json();
  expect(rev.ok).toBe(true);

  // 8. 自由选队出勤（选已齐装的赵狠与孙豹）→ 提前撤回
  sandbox.model.mockResolvedValueOnce(JSON.stringify({ accept: true, mission: "劫盐船", destination: "芦花渡" }));
  const hall=await arrive("议事堂");
  const disp = await (await send({ ...hall, action: "dispatch", name: "玄天宗", note: "带赵狠孙豹去劫船", members: ["赵狠", "孙豹"] })).json();
  expect(disp.ok).toBe(true);
  expect(disp.expedition.team).toEqual(["赵狠", "孙豹"]);

  const rec = await (await send({ ...hall, action: "recall", name: "玄天宗", note: "风紧先扯" })).json();
  expect(rec.ok).toBe(true);
  row = await read();
  expect(parseExtensions(row.extensions).orders?.[0].phase).toBe("归驻");
});

it("正文、相识和旧见闻合并收录。门内外都不返回整份世界档案、暗谋或人数", async () => {
  const sid = "faction-notes";
  const sheets = {
    小明: { name: "小明" },
    阿青: { name: "阿青", faction: "青山派", title: "执事", background: "暗谋夺权" },
    陆沉: { name: "陆沉", faction: "青山派", title: "掌门" },
    影客: { name: "影客", faction: "夜楼", title: "楼主" },
  };
  await prisma.gameSaga.create({ data: { id: sid, title: "见闻", playAsName: "小明", characterSheets: sheets,
    sourceSnapshot: JSON.stringify({ characters: [{ name: "陆沉", background: "青山派掌门" }] }) } });
  await prisma.gameSagaChapter.create({ data: { id: sid, sagaId: sid, index: 1, title: "初见" } });
  await prisma.gameSession.create({ data: {
    id: sid, sagaId: sid, sagaChapterId: sid, currentRound: 3,
    extensions: {
      places:{current:"南津镇",known:["南津镇"]},townVisit:{venue:"inn",room:"lobby"},
      acquaintances: [{ a: "小明", b: "阿青", round: 1, via: "seen" }],
      factions: [{ name: "青山派", rank: "外门弟子" }],
      npcEvents: [{ line: "影客在夜楼密谋。", who: ["影客"], knownBy: ["影客"], round: 2 }],
      factionLore: [
        { name: "青山派", leader: "陆沉", facts: [{ text: "山门日落即闭。", kind: "outsider" }] },
        { name: "青山派", facts: [{ text: "山门日落即闭" }, { text: "逢五开集。" }] },
      ],
    },
    states: { create: { round: 3, playerAction: "问路", narrative: "听说了白鹭社。", entities: [
      { type: "faction", name: "白鹭社", description: "暗谋夺权" },
    ] } },
  } });
  const get = async () => (await GET(new Request(url + "?sessionId=" + sid))).json();
  const first = await get();
  expect(first.factions.map((f: any) => f.name).sort()).toEqual(["白鹭社", "青山派"].sort());
  expect(JSON.stringify(first)).not.toMatch(/陆沉|影客|暗谋|memberCount|lorePct/);
  const card = first.factions.find((f: any) => f.name === "青山派");
  expect(card.memberCards).toMatchObject([{ name: "阿青", title: "执事" }]);
  expect(card.facts.map((f: any) => f.text)).toEqual(["山门日落即闭。", "逢五开集。"]);
  const scout = () => send({ sessionId: sid, action: "scout", name: "青山派" });
  sandbox.model.mockResolvedValueOnce(JSON.stringify({ facts: [
    { text: "陆沉正暗谋夺权，门下共32人。", kind: "self" },
    { text: "春分开仓施粥。", kind: "outsider" },
  ] }));
  // 老存档可能使用 SQLite 的 CURRENT_TIMESTAMP，序列化后与 Prisma 的 ISO 时间文本不同。
  await prisma.$executeRaw`UPDATE GameSession SET updatedAt = CURRENT_TIMESTAMP WHERE id = ${sid}`;
  const result = await (await scout()).json();
  expect(result.facts).toEqual([{ text: "春分开仓施粥。", kind: "outsider" }]);
  expect(JSON.stringify(result)).not.toMatch(/陆沉|影客|暗谋|memberCount|lorePct/);
  expect(sandbox.model.mock.calls.at(-1)?.[1]).not.toContain("陆沉");
  expect((await scout()).status).toBe(429);
  await prisma.gameSaga.update({ where: { id: sid }, data: {
    characterSheets: { ...sheets, 阿青: { ...sheets.阿青, title: "长老" } },
  } });
  const updated = (await get()).factions.find((f: any) => f.name === "青山派");
  expect(updated.memberCards).toMatchObject([{ name: "阿青", title: "长老" }]);
  expect(JSON.stringify(updated).match(/春分开仓施粥/g)).toHaveLength(1);

  await prisma.gameSession.update({ where: { id: sid }, data: { currentRound: 4 } });
  sandbox.model.mockRejectedValueOnce(Error("离线失败"));
  expect((await scout()).status).toBe(503);
  sandbox.model.mockResolvedValueOnce(JSON.stringify({ facts: ["春分开仓施粥", "春分开仓施粥。"] }));
  expect((await (await scout()).json()).facts).toEqual([]);
  await prisma.gameSession.update({ where: { id: sid }, data: { currentRound: 5 } });
  sandbox.model.mockImplementationOnce(async () => {
    await prisma.gameSession.update({ where: { id: sid }, data: { extensions: { factionLore: [{ name: "新消息", facts: [] }] } } });
    return JSON.stringify({ facts: ["不应覆盖新存档。"] });
  });
  expect((await scout()).status).toBe(409);
  expect((await get()).factions.some((f: any) => f.name === "新消息")).toBe(true);
});

it("亲署七人、保留原卡、禁客户端伪造同意，堂会和返城校验位置",async()=>{
  const sid="joint-founders";
  const rules="不得盗窃；违者逐出追杀";
  const sheets={陆云:{name:"陆云",age:26,location:"北渡",memory:"旧约仍在"},沈林:{name:"沈林",location:"北渡",age:37,preference:"靛青"}};
  await prisma.gameSaga.create({data:{id:sid,title:"北渡",playAsName:"陆云",characterSheets:sheets}});
  await prisma.gameSagaChapter.create({data:{id:sid,sagaId:sid,index:1,title:"创派"}});
  await prisma.gameSession.create({data:{id:sid,sagaId:sid,sagaChapterId:sid,currentRound:4,
    extensions:{places:{current:"北渡",known:["南津镇","北渡"],visits:{}},acquaintances:[{a:"陆云",b:"沈林",from:"seen",round:1}]},
    states:{create:{round:4,playerAction:"会面",narrative:"相约北渡"}}}});
  const draft={...plan,name:"剑鸣门",creed:rules,base:"北渡",town:"南津镇",
    members:[{...plan.members[0],name:"陆云"},{...plan.members[1],name:"沈林"}]};
  const sign=()=>send({sessionId:sid,name:"剑鸣门",action:"organize",place:"北渡",invite:"沈林",rules,sign:true,consent:true});
  sandbox.model.mockResolvedValueOnce(JSON.stringify({...draft,members:[draft.members[0],{...draft.members[1],consent:false}]}));
  expect((await sign()).status).toBe(422);
  const before=await prisma.gameSaga.findUniqueOrThrow({where:{id:sid}});
  expect(before.characterSheets).toEqual(sheets);
  sandbox.model.mockResolvedValueOnce(JSON.stringify(draft));
  expect((await sign()).status).toBe(200);
  const row=await prisma.gameSession.findUniqueOrThrow({where:{id:sid},include:{saga:true}});
  const roster=row.saga!.characterSheets as Record<string,any>;
  expect(Object.keys(roster)).toHaveLength(7);
  expect(roster.陆云.memory).toBe("旧约仍在");
  expect(roster.沈林.preference).toBe("靛青");
  expect(Object.values(roster).every(v=>v.foundingOath.creed===rules)).toBe(true);
  let room="议事堂";
  const arrive=async()=> (await send({sessionId:sid,name:"剑鸣门",action:"enterRoom",room})).json();
  let entry=(await arrive()).entry;
  const act=(action:string)=>send({sessionId:sid,name:"剑鸣门",action,room,entry,note:"修建试剑台"});
  expect((await act("return")).status).toBe(409);
  expect((await act("motion")).status).toBe(200);
  room="驿站";
  entry=(await arrive()).entry;
  expect((await act("motion")).status).toBe(409);
  expect((await act("return")).status).toBe(200);
  expect((await act("return")).status).toBe(409);
  expect((await act("motion")).status).toBe(409);
  const next=await prisma.gameSession.findUniqueOrThrow({where:{id:sid}});
  expect(parseExtensions(next.extensions).places?.current).toBe("南津镇");
});
it("山门招人断线时沿用本地来投规则，避开已有、拒绝和候审同名者，仍需门内审核", async () => {
  const sessionId = "recruit-local";
  const me = "陆青", base = "平湖渡";
  const w: SectWorld = {
    session:sessionId, me, round:1, day:1, items:[],
    sheets:{[me]:{name:me,age:31,location:base}},
    ext:parseExtensions({places:{current:base,known:[base]}}),
  };
  const spec=autonomousPlan(w,"问潮门",{base});
  spec.members[0].name=me;
  const o=createSect(w,spec,[me]);
  const dbJson=(v:unknown)=>JSON.parse(JSON.stringify(v));
  await prisma.gameSaga.create({data:{id:sessionId,title:"问潮门",playAsName:me,characterSheets:dbJson(w.sheets)}});
  await prisma.gameSagaChapter.create({data:{id:sessionId,sagaId:sessionId,index:1,title:base}});
  await prisma.gameSession.create({data:{
    id:sessionId,sagaId:sessionId,sagaChapterId:sessionId,currentRound:1,extensions:dbJson(w.ext),
    states:{create:{id:sessionId,round:1,playerAction:"创派",narrative:"今日开山。",entities:[],items:[]}},
  }});
  const names = new Set([...Object.keys(w.sheets), ...o.candidates.map(c=>c.name)]);
  const room="山门";
  const {entry}=await (await send({sessionId,action:"enterRoom",name:o.name,room})).json();
  for (let i=0;i<2;i++){
    sandbox.model.mockRejectedValueOnce(Error("offline"));
    const res=await send({sessionId,room,entry,action:"recruit",name:o.name});
    const data=await res.json();
    expect(res.status).toBe(200);
    expect(data.candidate.consent).toBe(true);
    expect(names.has(data.candidate.name)).toBe(false);
    names.add(data.candidate.name);
  }
  const persisted=await prisma.gameSession.findUniqueOrThrow({where:{id:sessionId},include:{saga:true}});
  const current=parseExtensions(persisted.extensions).orders![0];
  expect(current.candidates).toHaveLength(o.candidates.length+2);
  expect(persisted.saga!.characterSheets).toEqual(dbJson(w.sheets));
});
