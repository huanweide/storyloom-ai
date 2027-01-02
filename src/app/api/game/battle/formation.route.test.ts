import {dispatch} from "@/core/game/battle-presence";
import { beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { POST as arena } from "../world/arena/route";
import { POST as events } from "../world/events/route";

const db = vi.hoisted(() => ({
  saved: [] as string[],
  nearby: ["陆云","燕五"],
  prompt: "",
  answer: "accept",
  recent: "沈青与陆云刚在渡口说起旧案。",
  raw: {} as any,
  items: [] as any[],
  rows: [] as any[],
  round: 2,
  saga: { id: "s", playAsName: "沈青", characterSheets: {} as any },
}));
vi.mock("@/lib/game-scene", () => ({loadScene: async () => ({scene:{place:"渡口",present:db.nearby}})}));
vi.mock("@/core/game/capsule-memory", async importOriginal => ({
  ...await importOriginal<typeof import("@/core/game/capsule-memory")>(), saveCapsule: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    gameState: {
      findMany: async () => [{round:db.round, narrative:db.recent}],
      findFirst: async () => {db.saved.push("narrative");return null},
    },
    gameSaga: { findUnique: async () => structuredClone(db.saga) },
    gameSession: {
      findUnique: async () => ({
        sagaId: "s",
        status: "active",
        currentRound: db.round,
        saga: structuredClone(db.saga),
        extensions: structuredClone(db.raw),
      }),
    },
  },
}));
vi.mock("@/core/game/state-write", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/core/game/state-write")>();
  const stateWriter = actual.createStateWriter({
    readSession: async () => ({
      raw: structuredClone(db.raw),
      updatedAt: new Date(0),
      round: db.round,
      stateId: "row",
      stateItems: structuredClone(db.items),
    }),
    commitSession: async (_, raw, writes, sheet) => {
      await new Promise((r) => setTimeout(r, 4));
      db.saved.push("commit");
      db.raw = structuredClone(raw);
      if (writes.length) db.items = structuredClone(writes[0].items);
      if (sheet) db.saga.characterSheets = sheet.sheets;
    },
    readSheets: async () => ({sheets: structuredClone(db.saga.characterSheets), updatedAt: new Date(0)}),
    commitSheets: async () => {},
  });
  return { ...actual, stateWriter };
});
vi.mock("@/core/game/battle-store", () => ({
  saveBattle: async (_: string, b: any) => {
    db.saved.push("record");
    db.rows = [structuredClone(b)];
  },
  readBattles: async () => structuredClone(db.rows),
  readBattleArchive: async () => [],
  getBattle: async (_: string, id: string) => db.rows.find((b) => b.id === id),
}));
vi.mock("@/core/llm/game-client", () => ({
  completeText: async (_:string,p:string) => {
    const data=JSON.parse(p);
    if (data.阶段 === "见物") return JSON.stringify({action:"reply",words:"我看到了。"});
    if (data.阶段 === "应对" && db.answer === "decline") return JSON.stringify({action:"decline",words:"我不打。"});
    if (data.阶段 === "应对" && db.answer === "run") {
      db.prompt = p;
      return JSON.stringify({ action:"run", words:"不陪你了！" });
    }
    if (data.阶段 === "约战") {
      db.prompt = p;
      if (db.answer === "nextRound") {
        db.round++;
        return JSON.stringify({decision:"accept",words:"来吧。"});
      }
      return JSON.stringify({decision:db.answer, words:db.answer === "accept" ? "旧案先搁下，来吧。" : "没心情。"});
    }
    return JSON.stringify(data.阶段==="应对"?{action:"block",words:"且慢！"}:data.阶段==="回话"?{action:"reply",words:"我在听。"}:{action:"attack",move:data.本人.可用招式[0],target:data.对手[0].id,words:"接招！"});
  },
}));
beforeEach(() => {
  db.nearby = ["陆云","燕五"];
  db.answer = "accept";
  db.prompt = "";
  db.saga.playAsName = "沈青";
  db.round = 2;
  db.raw = { places: { current: "渡口", known: ["渡口"] }, clock: { day: 6, period: 2, clockVersion: 2 } };
  db.saga.characterSheets = {
    沈青: { location: "渡口" },
    陆云: { location: "渡口", faction: "灯会" },
    燕五: { location: "渡口", faction: "灯会", background: "鹤岭暗信" },
  };
  db.items = [{ name: "金疮药", owner: "主角", quantity: 2 }];
  db.rows = [];
});
const req = (body: Record<string, unknown>) =>
  new Request("http://127.0.0.1:3294/api/game/battle", {
    method: "POST",
    body: JSON.stringify({ sessionId: "a", sagaId: "s", ...body }),
  });
const post = async (body: Record<string, unknown>) => POST(req(body));
const start = async () => {
  const body={left:["沈青"],right:["陆云"]};
  const {preview}=await (await post({...body,action:"preview"})).json();
  return post({...body,action:"start",confirmation:preview.confirmation});
};
const snap = async () => (await start()).json();
const list = () => GET(new Request("http://127.0.0.1:3294/api/game/battle?sagaId=s&includeArchive=1"));
it("入场真面具与战中戴面同步夜行账，拒绝重放",async()=>{
 db.raw.townBag={面具:1};
 const {field}=await snap();
 expect(field.hasMask).toBe(true);
 const data={action:"exchange",kind:"mask",op:"wear",battleId:field.id,revision:0};
 expect((await post(data)).status).toBe(200);
 expect(db.raw.justice.masked).toBe(true);
 expect(db.raw.townBag.面具).toBe(1);
 expect((await post(data)).status).toBe(409);
 expect((await (await post({...data,kind:"read"})).json()).field.fighters[0]).toMatchObject({covered:true,masked:false});
});
it("双击、重放、旧回合、错档、越权与缺药不能多扣", async () => {
  const { field } = await snap();
  const b = { action: "exchange", kind: "bag", op: "eat", item: "金疮药", battleId: field.id, revision: 0 };
  expect((await post({ ...b, sagaId: "x" })).status).toBe(403);
  expect((await post({ ...b, actor: "p1" })).ok).toBe(false);
  expect((await post({ ...b, item: "仙丹" })).ok).toBe(false);
  expect((await Promise.all([post(b), post(b)])).map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await post(b)).ok).toBe(false);
  expect((await post({ ...b, revision: 1 })).ok).toBe(false);
  expect((await post({ ...b, action: "resolve" })).ok).toBe(false);
  db.round++;
  expect((await post({ ...b, revision: 1, kind: "defend" })).ok).toBe(false);
  expect(db.items[0].quantity).toBe(1);
});
it("重击破面同时落库，重放不复生，读档继续实名",async()=>{
 db.saga.characterSheets.陆云.marketMask={source:'黑市',paid:16,worn:true,round:1};
 const {field}=await snap();
 const current=db.raw.battleMemory.current;
 const {battleKey}=await import("@/core/game/captive-news-key");
 const [a,d]=current.fighters;
 const ids=Array.from({length:80},(_,i)=>"r"+i);
 const battleId=ids.find(id=>parseInt(battleKey("mask-break",id,"1",a.ref,d.ref).slice(0,8),16)/4294967296<1/3)!;
 current.id=battleId;
 const data={action:"exchange",kind:"attack",stance:"heavy",target:d.id,battleId,revision:field.revision};
 const response=await post(data);
 expect(response.ok).toBe(true);
 const {field:after}=await response.json();
 expect(after.rounds.at(-1).narration).toContain("面具碎裂");
 expect(db.saga.characterSheets.陆云.marketMask).toBeUndefined();
 expect((await post(data)).status).toBe(409);
 const restored=await(await post({...data,kind:"read"})).json();
 expect(restored.field.fighters[1]).toMatchObject({name:"陆云",masked:false,covered:false});
});
it("擂台戴面不得报名，摘下后可报名，持有未戴不影响实名",async()=>{
 db.raw.townBag={面具:1};db.raw.justice={masked:true};
 const sign=()=>arena(req({op:"setup",leftName:"沈青",rightName:"陆云"}));
 expect((await (await sign()).json()).error).toContain("摘下");
 expect(db.raw.arena).toBeUndefined();
 db.raw.justice.masked=false;
 expect((await sign()).ok).toBe(true);
});
it("竞技场共享窗口，不能绕到旧速战、重置或野战代打", async () => {
  const call = (body: any) => arena(req(body));
  const setup = await call({ op: "setup", leftName: "沈青", rightName: "陆云" });
  expect(setup.ok).toBe(true);
  const { field } = await (await call({ op: "exchange", kind: "start", confirmed:true,matchId: db.raw.arena.id })).json();
  const b = { op: "exchange", kind: "attack", battleId: field.id, revision: 0, target: "p1" };
  for (const op of ["auto", "reset", "round"]) expect((await call({ op })).ok).toBe(false);
  expect((await post({ ...b, action: "exchange" })).ok).toBe(false);
  expect((await Promise.all([call(b), call(b)])).filter((r) => r.ok)).toHaveLength(1);
  expect((await call({ ...b, kind: "advance", revision: 1 })).ok).toBe(false);
  const { field: react } = await (
    await call({ op: "exchange", battleId: field.id, kind: "advance", revision: 1 })
  ).json();
  expect(react.pending.target).toBe("p0");
  expect((await call({ ...b, kind: "respond", revision: 2, choice: "block" })).ok).toBe(true);
});
it("伪造链拒绝，真实链只挑存活角色，匿名战报先锁后开", async () => {
  const ev = {
    id: "e",
    place: "渡口",
    status: "claimed",
    treasure: { name: "玉", holder: "沈青" },
    witnesses: ["陆云"],
    alertedFactions: ["灯会"],
    propagationQueue: [{ seenDay: 1, dueDay: 3, delivered: true, witness: "陆云", faction: "灯会" }],
  };
  db.raw.links=[{id:["陆云","燕五"].sort().join("|"),a:"陆云",b:"燕五",status:"accepted",ticket:"传音符",round:1,requestedBy:"陆云"}];
  const order=dispatch({ext:db.raw,me:"沈青",sheets:db.saga.characterSheets,items:[],session:"a",round:1},"陆云","燕五","请拦住沈青，取回玉。",true);
  Object.assign(ev,{interception:{...order,target:"沈青"}});
  db.raw.worldAutoEvents = { events: [ev] };
  expect((await events(req({ action: "claim_treasure", eventId: "e", witnesses: ["假人"] }))).ok).toBe(false);
  expect((await post({ action: "start", left: ["沈青"], right: ["陆云"], pack4Hook: {} })).ok).toBe(false);
  const plain=await (await post({action:"preview",incomingOnly:true})).json();
  expect(plain.preview).toMatchObject({incoming:true,name:"燕五"});
  db.saga.characterSheets.燕五.marketMask={source:'黑市',paid:16,worn:true,round:1};
  const warning=await (await post({action:"preview",incomingOnly:true})).json();
  expect(warning.preview).toMatchObject({incoming:true,name:"蒙面客·乙"});
  expect(JSON.stringify(warning)).not.toMatch(/燕五|灯会/);
  expect(db.raw.battleMemory).toBeUndefined();
  const { field } = await snap();
  expect(field.queue[0]).toBe("p1");
  const b = { action: "exchange", battleId: field.id };
  await post({ ...b, kind: "advance", revision: 0 });
  await post({ ...b, kind: "respond", revision: 1, choice: "pass" });
  expect(await (await list()).text()).not.toMatch(/燕五|鹤岭暗信|灯会/);
  expect(await (await post({ ...b, kind: "read" })).text()).not.toMatch(/燕五|鹤岭暗信|灯会/);
  const shown = await post({ ...b, kind: "unmask", revision: 2, method: "pull", target: "p1" });
  expect(await shown.text()).toContain("燕五摘下面具");
  expect(db.saga.characterSheets.燕五.marketMask.worn).toBe(false);
  expect(await (await post({ ...b, kind: "read" })).text()).toContain("燕五");
  db.saga.playAsName = "陆云";
  expect((await post({ ...b, kind: "read" })).ok).toBe(false);
  expect(await (await list()).text()).not.toContain("燕五");
});
it("旧档摘要兼容，私密战录不可旁观", async () => {
  db.rows = [
    { id: "old", title: "旧事", left: ["沈青"], right: ["陆云"], rounds: [], status: "finished" },
    { id: "other", title: "秘密", left: ["旁人"], right: ["另一人"], exposure: "secret", knownBy: ["旁人"] },
  ];
  const j = await (await list()).json();
  expect(j.battles.map((b: any) => b.id)).toEqual(["old"]);
});

it("开战提示不写存档，不认过期确认，突袭保留来袭者先手",async()=>{
 const body={left:["陆云"],right:["沈青"],openingNarrative:"陆云突然向你发动攻击。"}
 const ask=async()=> (await post({...body,action:"preview"})).json()
 const first=await ask()
 expect(first.preview).toMatchObject({incoming:true,name:"陆云"})
 expect(db.raw.battleMemory).toBeUndefined()
 expect(db.rows).toHaveLength(0)
 expect((await post({...body,action:"start"})).ok).toBe(false)
 db.round++
 expect((await post({...body,action:"start",confirmation:first.preview.confirmation})).ok).toBe(false)
 const {preview}=await ask()
 const {field}=await (await post({...body,action:"start",confirmation:preview.confirmation})).json()
 expect(field.queue[0]).not.toBe(field.me)
})


it("无截杀时不提示，未确认不得开擂，玩家与对手在擂台能说话并用行囊", async()=>{
 const quiet=await (await post({action:"preview",incomingOnly:true})).json();
 expect(quiet.preview).toBeNull();
 const call=(body:any)=>arena(req({op:"exchange",...body}));
 await call({op:"setup",leftName:"沈青",rightName:"陆云"});
 const ready={kind:"start",matchId:db.raw.arena.id};
 expect((await call(ready)).ok).toBe(false);
 const {field}=await (await call({...ready,confirmed:true})).json();
 const battleId=field.id;
 const reply=await (await call({battleId,kind:"say",target:"p1",text:"你听我说",revision:0})).json();
 expect(reply.field.dialogue.map((l:any)=>l.name)).toEqual(["沈青","陆云"]);
 expect((await call({battleId,revision:1,kind:"bag",bagOp:"eat",item:"金疮药"})).ok).toBe(true);
 expect(db.items[0].quantity).toBe(1);
})

it("队友代打阵亡只落队友卡，多人擂积分与名次归实际仍在场的胜者",async()=>{
 for(const blood of [true,false]){
  db.raw={...db.raw,partyMembers:["韩七"],arena:undefined,battleMemory:undefined};
  db.saga.characterSheets.韩七={name:"韩七",location:"渡口"};
  const call=(body:any)=>arena(req({op:"exchange",...body}));
  const j=await (await call({op:"setup",leftName:blood?"韩七":"沈青",rightName:"陆云",rules:blood?"blood":"spar"})).json();
  expect(j.ok).toBe(true);
  const ready=await (await call({kind:"start",matchId:j.arena.id,confirmed:true,challengers:blood?[]:["燕五"]})).json();
  expect(ready.ok).toBe(true);
  const state=db.raw.battleMemory.current;
  state.fighters[0].hp=1;
  if(!blood)state.fighters[1].hp=0;
  state.queue=[blood?"p1":"p2","p0"];
  const next=async(kind:string,revision:number,extra:any={})=>(await call({kind,revision,battleId:state.id,...extra})).json();
  db.saved=[];
  const result=blood?await next("advance",0):(await next("advance",0),await next("respond",1,{choice:"pass"}));
  expect(result.finished).toBe(true);
  expect(db.saved.slice(-3)).toEqual(["commit","record","narrative"]);
  expect(result.settlement.playerDead).toBe(false);
  expect(db.saga.characterSheets.沈青.relationState?.dead).toBeFalsy();
  if(blood){
   expect(result.settlement.deadNames).toEqual(["韩七"]);
   expect(db.saga.characterSheets.韩七.relationState.dead).toBe(true);
  }else{
   expect(result.arena.rightName).toBe("燕五");
   expect(result.settlement.leaderboardDelta.find((v:any)=>v.delta>0).name).toBe("燕五");
   expect(db.rows[0].stakes.rank.winner).toBe("燕五");
   expect(db.rows[0].right).toEqual(["陆云","燕五"]);
  }
 }
});
it("批量角色按观察者过滤，不能从他人卡反查蒙面者",async()=>{
 const {GET:bulk}=await import("../saga/[sagaId]/characters/bulk/route");
 Object.assign(db.saga.characterSheets.燕五,{name:"燕五",marketMask:{source:'黑市',paid:16,worn:true,round:1}});
 Object.assign(db.saga.characterSheets.陆云,{name:"陆云",background:"与燕五同行"});
 const response=await bulk(req({}),{params:Promise.resolve({sagaId:"s"})});
 const text=await response.text();
 expect(text).toContain("陆云");
 expect(text).not.toMatch(/燕五|鹤岭暗信/);
});

it("旧战录正文和关系键不能旁路身份锁",async()=>{
 Object.assign(db.saga.characterSheets.燕五,{marketMask:{source:'黑市',paid:16,worn:true,round:1}});
 db.rows=[{id:"r",title:"燕五与沈青",knownBy:["沈青"],left:["沈青"],right:["燕五"],hp:{燕五:20},rounds:[{index:1,narration:"燕五掌风凌厉。"}]}];
 const text=await (await list()).text();
 expect(text).not.toContain("燕五");
 expect(text).toContain("掌风凌厉");
});

const engage = (kind:string) => post({action:"engage",kind,with:"陆云",triggerRound:2,words:"再走三招？"});

it("面对面约战读取最新正文，接受即入场，重复请求不能再开",async()=>{
  const first=await (await engage("spar")).json();
  expect(first.battle).toMatchObject({mode:"spar",status:"active"});
  expect(db.prompt).toContain(db.recent);
  expect(db.prompt).toContain("再走三招");
  expect(JSON.stringify(first.field.rounds)).toContain("旧案先搁下");
  expect((await engage("spar")).ok).toBe(false);
  expect(db.raw.battleMemory.current.id).toBe(first.battle.id);
});

it("对方拒绝约战，双方记得对话，没有战斗",async()=>{
  db.answer="decline";
  const data=await (await engage("spar")).json();
  expect(data).toMatchObject({ok:true,declined:true});
  expect(db.raw.battleMemory?.current).toBeUndefined();
  expect(db.raw.npcEvents.at(-1).line).toContain("没心情");
  expect(db.rows).toHaveLength(0);
});

it.each(["attack","continue"])("%s 直接进入战斗，不能拒绝，逃跑后立刻有战忆", async kind=>{
  db.answer="decline";
  const {battle,field}=await (await engage(kind)).json();
  expect(battle).toMatchObject({mode:"battle",status:"active"});
  expect(db.prompt).toBe("");
  expect(field.queue[0]).toBe(field.me);
  const stop=await post({action:"exchange",kind:"stop",battleId:field.id,revision:field.revision});
  expect(stop.ok).toBe(false);
  db.answer = "run";
  const hit = await post({action:"exchange",kind:"attack",target:"p1",battleId:field.id,revision:field.revision});
  const result = await hit.json();
  expect(result).toMatchObject({ok:true,battle:{status:"finished"}});
  expect(db.prompt).toContain(db.recent);
  expect(db.raw.npcEvents.some((e:any)=>e.knownBy.includes("陆云") && e.line.includes("脱战"))).toBe(true);
  expect(db.raw.npcEvents.some((e:any)=>e.knownBy.includes("沈青") && e.line.includes("脱战"))).toBe(true);
});

it.each(["attack","continue","spar"])("不在附近或回合过期不能%s",async kind=>{
  db.nearby=[];
  expect((await engage(kind)).ok).toBe(false);
  db.nearby=["陆云"];
  db.round++;
  expect((await engage(kind)).ok).toBe(false);
  expect(db.prompt).toBe("");
  expect(db.rows).toHaveLength(0);
});

it("对手不能拒绝来招，连续无效的判断不代打，重试同一拍只落一次",async()=>{
  db.answer = "decline";
  const {field}=await (await engage("attack")).json();
  const cmd={action:"exchange",kind:"attack",target:"p1",battleId:field.id,revision:field.revision};
  expect((await post(cmd)).status).toBe(409);
  expect(db.raw.battleMemory.current.revision).toBe(field.revision);
  db.answer="accept";
  const response=await post(cmd);
  const result=await response.json();
  expect(result.ok).toBe(true);
  expect(result.field.revision).toBe(field.revision+1);
  expect(result.field.rounds.at(-1).moves[0]).toMatchObject({actor:"沈青",target:"陆云"});
});

it("不接触无实体、离开现场和已经倒下的人",async()=>{
  for(const patch of [{companion:{host:"沈青",embodied:false}}, {status:{location:"山外"}}, {dead:true}]) {
    db.saga.characterSheets.陆云 = {name:"陆云",...patch};
    expect((await engage("attack")).ok).toBe(false);
    expect(db.rows).toHaveLength(0);
  }
});

it("约战等答复期间场景推进，过期答复不启动旧战斗",async()=>{
  db.answer = "nextRound";
  expect((await engage("spar")).ok).toBe(false);
  expect(db.rows).toHaveLength(0);
  expect(db.raw.battleMemory?.current).toBeUndefined();
});

it("非玩家自动代打也不得指派在押者",async()=>{
  db.saga.characterSheets["陆云"].battleCaptive={id:"c",holder:"沈青",alias:"陆云"};
  const response=await post({action:"start",resolveNow:true,left:["陆云"],right:["燕五"]});
  expect(response.status).toBe(409);
  expect((await response.json()).error).toContain("在押");
});
