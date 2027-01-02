import { it, expect, describe } from "vitest";
import { formationSlots, reactions } from "./battle-formation";
import { begin, step, view, ambush, resolveExchange, type Context } from "./battle-exchange";

const names = ["沈青", "陆云", "韩七", "王六", "李三", "周二", "林九", "燕五", "莫四"];
function sample(): Context {
  const sheets = Object.fromEntries(
    names.map((n, i) => [
      n,
      { speed: 20 - i, abilities: ["穿云掌", "凌波微步"], place: "市集", faction: i % 2 ? "赤" : "青" },
    ]),
  );
  return {
    me: names[0],
    sheets,
    items: [{ name: "金疮药", quantity: 3, owner: "主角" }],
    ext: { places: { current: "市集" }, partyMembers: names.slice(2) },
    sagaId: "s",
    sessionId: "a",
    round: 1,
  };
}
const open = (c: Context, n = 2) => begin(c, { left: [c.me], right: names.slice(1, n), mode: "battle" });
function play(c: Context, b: ReturnType<typeof open>, cmd: Record<string, unknown>) {
  return step(c, b, { battleId: b.id, revision: b.revision, ...cmd });
}
it("暗中行刺离线自动回到规则战斗，保留蒙面和队列，过期手令照常拒收",async()=>{
 const c=sample(); c.ext.townBag={面具:1};c.ext.justice={masked:true};
 const b=open(c);
 Object.assign(b,{shadow:true});
 b.fighters[0].name="蒙面刺客";
 b.fighters[0].masked=true;
 const after=play(c,b,{kind:"defend"});
 const cmd={kind:"advance",battleId:b.id,revision:1};
 const next=await resolveExchange(c,after,cmd,async()=>{throw Error("offline")});
 expect(view(c,next).stock).toBe(true);
 expect(next.pending).toMatchObject({actor:"p1",target:"p0"});
 expect(next.revision).toBe(2);
 expect(next.rounds.at(-1)?.narration).not.toContain("沈青");
 let calls=0;
 await expect(resolveExchange(c,next,cmd,async()=>{calls++;return "{}"})).rejects.toThrow();
 expect(calls).toBe(0);
 const blocked=play(c,next,{kind:"respond",choice:"block"});
 const hit=await resolveExchange(c,blocked,{kind:"attack",target:"p1",revision:blocked.revision,battleId:b.id},async()=>"格式损坏");
 expect(hit.stock).toBe(true);
 expect(hit.revision).toBe(blocked.revision+1);
 const other=sample(),first=open(other);
 Object.assign(first,{shadow:true});
 const ok=await resolveExchange(other,first,{kind:"attack",target:"p1",revision:0,battleId:first.id},async()=>JSON.stringify({action:"block"}));
 expect(ok.stock).toBeFalsy();
 expect(ok.rounds.at(-1)?.moves[0].effect).toBe("招架");
});
describe("八方阵", () => {
  for (const n of [2, 3, 6, 7, 8])
    it(n + "人位置和拍序", () => {
      const c = sample(),
        b = open(c, n);
      expect(new Set(formationSlots(n)).size).toBe(n);
      expect(b.queue[0]).toBe("p0");
      expect(new Set(b.queue).size).toBe(n);
      expect(view(c, b).fighters).toHaveLength(n);
      expect(play(c, b, { kind: "attack", target: "p1" }).queue[0]).toBe("p1");
    });
  it("第九人和重复身份拒绝", () => {
    expect(() => open(sample(), 9)).toThrow();
    expect(() => formationSlots(9)).toThrow();
    expect(() => begin(sample(), { left: ["沈青"], right: ["沈青"] })).toThrow();
  });
  it("连续护卫，跳过已倒地的原行动者，读档保留待应对", () => {
    const c = sample();
    for (const i of [3, 5]) Object.assign(c.sheets[names[i]], { guardFor: "陆云", speed: 55 });
    let b = play(c, open(c), { kind: "attack", target: "p1", note: "下死手" });
    expect(b.queue.slice(0, 3)).toEqual(["p2", "p3", "p1"]);
    b = play(c, b, { kind: "advance" });
    expect(b.pending?.actor).toBe("p2");
    b = play(c, JSON.parse(JSON.stringify(b)), { kind: "respond", choice: "block" });
    expect(b.queue[0]).toBe("p3");
    b.fighters[1].hp = 0;
    b = play(c, b, { kind: "advance" });
    b = play(c, b, { kind: "respond", choice: "block" });
    expect(b.queue[0]).toBe("p0");
  });
  it("同窗三槽只付一次，攻防另开窗", () => {
    const c = sample();
    let b = open(c);
    const cmd = { kind: "bag", op: "eat", item: "金疮药" };
    expect(() => play(c, b, { ...cmd, item: "仙丹" })).toThrow();
    b = play(c, b, cmd);
    expect(c.items[0].quantity).toBe(2);
    expect(() => play(c, b, cmd)).toThrow();
    expect(() => play(c, b, { kind: "attack", actor: "p1" })).toThrow();
    expect(() => play(c, b, { ...cmd, revision: 0 })).toThrow();
    b = play(c, b, { kind: "say", text: "当心" });
    expect(() => play(c, b, { kind: "say", text: "再来" })).toThrow();
    b = play(c, b, { kind: "attack", target: "p1" });
    b = play(c, b, { kind: "advance" });
    expect(b.pending).toBeTruthy();
    b = play(c, b, { ...cmd, op: "eatAll" });
    expect(c.items.filter((i) => i.quantity)).toHaveLength(0);
  });
  it("六应对与绝技压制", () => {
    expect(Object.keys(reactions)).toHaveLength(6);
    expect(Object.keys(reactions)).toContain("dodge");
    for (const choice of ["run", "block"]) {
      const c = sample();
      c.sheets.陆云.traits = ["绝世掌法"];
      let b = play(c, open(c), { kind: "defend" });
      b = play(c, b, { kind: "advance" });
      b = play(c, b, { kind: "respond", choice });
      expect(b.rounds.at(-1)?.narration).toMatch(/破防|逃不/);
    }
  });
  it("改名仍须有原招，蒙面试探不可揭开", () => {
    const c = sample();
    c.sheets.陆云.marketMask = {source:'黑市',paid:16,worn:true,round:1};
    c.sheets.陆云.background = "密信";
    let b = open(c);
    expect(() => play(c, b, { kind: "rename", skill: "假招", alias: "拳" })).toThrow();
    b = play(c, b, { kind: "rename", skill: "穿云掌", alias: "落日" });
    b = play(c, b, { kind: "say", text: "你是陆云吗？", target: "p1" });
    expect(JSON.stringify(view(c, b))).not.toMatch(/陆云|密信/);
    b = play(c, b, { kind: "unmask", target: "p1", method: "pull" });
    expect(JSON.stringify(view(c, b))).toContain("陆云摘下面具");
  });
  it("截杀拒绝无凭据与伪造挂钩", () => {
    expect(ambush(sample())).toBeUndefined();
    expect(() => begin(sample(), { left: ["沈青"], right: ["陆云"], pack4Hook: {} })).toThrow();
  });
});

it("步法不能充作拳法，空手禁剑诀，空物件不得充药", () => {
  const c = sample();
  c.sheets.沈青.abilities.push("流云剑诀");
  for (const skill of ["流云剑诀", "凌波微步"])
    expect(() =>
      play(c, open({ ...c, ext: { ...c.ext } }), { kind: "attack", skill, target: "p1" }),
    ).toThrow();
  c.sheets.陆云.abilities = ["凌波微步", "长剑诀"];
  const b = play(c, play(c, open(c), { kind: "defend" }), { kind: "advance" });
  expect(b.pending?.move).toBe("直拳");
  expect(() => play(c, b, { kind: "respond", choice: "counter", skill: "流云剑诀" })).toThrow();
});
it("原定行动者退场、满员与低速护卫", () => {
  const c = sample();
  Object.assign(c.sheets.王六, { guardFor: "陆云", speed: 5 });
  const b = play(c, open(c), { kind: "attack", note: "下死手", target: "p1" });
  expect(b.fighters).toHaveLength(2);
  expect(b.rounds.at(-1)?.events?.join("")).toMatch(/小心/);
  const d = sample();
  Object.assign(d.sheets.莫四, { guardFor: "陆云", speed: 55, faction: "赤" });
  const full = play(d, open(d, 8), { kind: "attack", note: "下死手", target: "p1" });
  expect(full.fighters).toHaveLength(8);
  full.fighters[1].out = true;
  expect(play(d, full, { kind: "advance" }).queue).not.toContain("p1");
});
it("同伴可代挡，未点保护不得自行挪伤", () => {
  for (const choice of ["pass", "protect"]) {
    const c = sample();
    let b = begin(c, { left: ["沈青", "韩七"], right: ["陆云"] });
    b.fighters[1].hp = 35;
    b = play(c, b, { kind: "attack", target: "p2" });
    b = play(c, b, { kind: "advance" });
    expect(b.pending?.target).toBe("p1");
    b = play(c, b, { kind: "respond", choice });
    expect(b.fighters[1].hp === 35).toBe(choice === "protect");
    expect(b.fighters[0].hp === 100).toBe(choice === "pass");
  }
});
it("先生效的真实传播链不可由空目击、死亡、伪造阵营替代", () => {
  const c = sample();
  const ev = {
    id: "e",
    status: "claimed",
    treasure: { holder: c.me, name: "玉" },
    witnesses: ["王六"],
    alertedFactions: ["赤"],
    propagationQueue: [{ witness: "王六", seenDay: 1, dueDay: 3, delivered: true, faction: "赤" }],
  };
  c.ext.worldAutoEvents = { events: [ev] };
  c.ext.clock = { day: 6, period: 2 };
  expect(ambush(c)?.names).toEqual(["王六"]);
  c.sheets.陆云.dead = true;
  expect(ambush(c)?.names).toEqual(["王六"]);
  c.sheets.王六.place="";
  expect(ambush(c)).toBeUndefined();
  c.sheets.王六.place="市集";
  c.sheets.王六.faction = "蓝";
  expect(ambush(c)).toBeUndefined();
  c.sheets.王六.faction = "赤";
  ev.witnesses = [];
  expect(ambush(c)).toBeUndefined();
});
it("侧翼薄弱同伴上场，先后两次入阵均只抢一拍", () => {
  const c = sample();
  Object.assign(c.sheets.王六, { guardFor: "陆云", speed: 55 });
  let b = play(c, open(c), { kind: "attack", note: "下死手", target: "p1" });
  expect(b.queue).toEqual(["p2", "p1"]);
  b = play(c, b, { kind: "advance" });
  b = play(c, b, { kind: "respond", choice: "block" });
  expect(b.queue[0]).toBe("p1");
  b = play(c, b, { kind: "advance" });
  b = play(c, b, { kind: "respond", choice: "block" });
  Object.assign(c.sheets.周二, { guardFor: "陆云", speed: 55 });
  b = play(c, b, { kind: "attack", note: "下死手", target: "p1" });
  expect(b.queue).toEqual(["p3", "p2", "p1"]);
});

it("离线拟招只接合法意图，伪造数值、空物与蒙面姓名不入战报", async () => {
  for (const valid of [true, false]) {
    const c = sample(),
      b = play(c, open(c), { kind: "defend" });
    const proposal = resolveExchange(
      c,
      b,
      { kind: "advance", battleId: b.id, revision: b.revision, infer: true },
      async (_s, p) => {
        expect(p).toContain("穿云掌");
        return JSON.stringify({
          target: "p0",
          intent: "虚晃",
          move: valid ? "穿云掌" : "无中生有",
          words: "试你一试。",
          damage: 999,
          actor: "p7",
        });
      },
    );
    const next=await proposal;
    expect(next.fighters[0].hp).toBe(100);
    expect(next.pending?.move).toBe("穿云掌");
    expect(next.rounds.some(r=>r.narration.includes("试你一试"))).toBe(valid);
    expect(JSON.stringify(next)).not.toContain("无中生有");
    expect(!!next.stock).toBe(!valid);
  }
});
it("救命抢拍回来仍扣着说话和物品槽，保留一招", () => {
  const c = sample();
  Object.assign(c.sheets.韩七, { guardFor: "沈青", speed: 60 });
  let b = play(c, open(c), { kind: "bag", op: "show", item: "金疮药" });
  b = play(c, b, { kind: "say", text: "救命" });
  expect(b.queue[0]).toBe("p2");
  b = play(c, b, { kind: "advance" });
  expect(b.queue[0]).toBe("p0");
  expect(b.spent).toEqual({ say: true, bag: true });
  expect(play(c, b, { kind: "attack", target: "p1" }).queue[0]).toBe("p1");
});
it("只能拾取真实在场兵器，全卸持久且不可连用", () => {
  const c = sample();
  c.items.push(
    { name: "铁剑", quantity: 1, owner: "场景", place: "市集" },
    { name: "长刀", quantity: 1, owner: "场景", place: "渡口" },
  );
  const b = open(c);
  expect(view(c, b).ground).toEqual(["铁剑"]);
  expect(() => play(c, b, { kind: "bag", op: "pick", item: "长刀" })).toThrow();
  const got = play(c, b, { kind: "bag", op: "pick", item: "铁剑" });
  expect(c.items[1].owner).toBe("主角");
  expect(() => play(c, got, { kind: "bag", op: "strip" })).toThrow();
  const d = sample();
  d.items.push({ name: "剑", quantity: 1, owner: "主角", equipped: true });
  const after = play(d, open(d), { kind: "bag", op: "strip" });
  expect(d.items[1].equipped).toBe(false);
  expect(d.sheets.沈青.attire.worn).toEqual({});
  expect(view(d, after).bag.every((i) => !i.equipped)).toBe(true);
});
it("不因试探、口令猜错或读档揭面，离开后再次开战也保留亲手揭面", () => {
  const c = sample();
  c.sheets.陆云.marketMask = {source:'黑市',paid:16,worn:true,round:1};
  c.sheets.陆云.passphrase = "问雪";
  const b = open(c);
  expect(() => play(c, b, { kind: "unmask", method: "code", code: "错", target: "p1" })).toThrow();
  const d = play(c, b, { kind: "unmask", method: "code", code: "问雪", target: "p1" });
  play(c, d, { kind: "stop" });
  expect(view(c, open(c)).fighters[1].name).toBe("陆云");
});

it("同行者不占对峙位，站位变换不改身份队列", () => {
  const c = sample();
  const b = begin(c, { left: ["沈青", "韩七"], right: ["陆云"] });
  expect(formationSlots(3, b.fighters)).toEqual(["s", "w1", "n"]);
  expect(b.queue).toEqual(["p0", "p2", "p1"]);
});

it("交谈由对手决定，拒绝后可继续交手，同一拍不能重复问话",async()=>{
 const c=sample(), b=open(c)
 const cmd={kind:"say",target:"p1",text:"住手，听我解释",battleId:b.id,revision:0}
 const next=await resolveExchange(c,b,cmd,async(_,prompt)=>{
   expect(prompt).toContain("住手，听我解释")
   return JSON.stringify({action:"reply",words:"先把刀放下！"})
 })
 expect(next.result).toBeUndefined()
 expect(next.queue[0]).toBe("p0")
 expect(next.rounds.map(r=>r.narration).join("")).toContain("陆云道：「先把刀放下！」")
 let calls=0
 await expect(resolveExchange(c,next,{...cmd,revision:1},async()=>{calls++;return "{}"})).rejects.toThrow()
 expect(calls).toBe(0)
 const hit=await resolveExchange(c,next,{kind:"attack",target:"p1",battleId:b.id,revision:1,note:"试探虚实"},async(_,p)=>{
   expect(p).toContain("先把刀放下");expect(p).toContain("试探虚实")
   return JSON.stringify({action:"block",words:"好掌！"})
 })
 expect(hit.rounds.at(-1)?.moves[0].effect).toBe("招架")
})
it("对手可受降或抢先守势，模型失败不得冒充推演",async()=>{
 const c=sample(), b=open(c)
 const idx={battleId:b.id,revision:0}
 const peace=await resolveExchange(c,b,{...idx,kind:"say",target:"p1",text:"议和吧"},async()=>JSON.stringify({action:"accept",words:"依你。"}))
 expect(peace.result).toContain("罢手")
 const d=sample(), q=play(d,open(d),{kind:"defend"})
 const cmd={battleId:q.id,revision:q.revision,kind:"advance",infer:false}
 const fallback=await resolveExchange(d,q,cmd,async()=>{throw Error("offline")});
 expect(fallback.stock).toBe(true);
 expect(fallback.pending).toMatchObject({actor:"p1",target:"p0"});
 expect(fallback.revision).toBe(2);
 expect(q.revision).toBe(1);
 const other=sample(), ready=play(other,open(other),{kind:"defend"});
 const guard=await resolveExchange(other,ready,{...cmd,battleId:ready.id},async()=>JSON.stringify({action:"defend",words:"静待破绽。"}))
 expect(guard.fighters[1].guard).toBe(true)
 expect(guard.pending).toBeUndefined()
})
it("对手吃自己的药、护住同伴，不得动用玩家行囊",async()=>{
 const c=sample(), b=open(c,3)
 b.fighters[2].hp=48
 c.items.push({name:"金疮药",owner:"韩七",quantity:2})
 const cmd={kind:"attack",target:"p1",battleId:b.id,revision:0}
 const next=await resolveExchange(c,b,cmd,async(_,p)=>{
   expect(p).toContain("protect")
   return JSON.stringify({action:"protect",actor:"p2",words:"我来挡！",bag:{op:"eatAll",item:"金疮药"}})
 })
 expect(next.fighters[1].hp).toBe(100)
 expect(next.fighters[2].hp).toBeGreaterThan(48)
 expect(c.items.map(i=>i.quantity)).toEqual([3,0])
})

it("对手主动求和要玩家点头，不能自己判停",async()=>{
 const c=sample(), b=play(c,open(c),{kind:"defend"})
 const q=await resolveExchange(c,b,{battleId:b.id,revision:1,kind:"advance"},async()=>JSON.stringify({action:"propose",words:"各退一步，如何？"}))
 expect(q.result).toBeUndefined()
 expect(q.offer).toBe("p1")
 expect(play(c,q,{kind:"agree"}).outcome).toBe("draw")
 expect(play(c,q,{kind:"attack",target:"p1"}).offer).toBeUndefined()
})
it("玩家不代挡时，遭袭同伴自行选择应对",async()=>{
 const c=sample(), b=begin(c,{left:["沈青","韩七"],right:["陆云"]})
 b.fighters[1].hp=50
 const pending=play(c,play(c,b,{kind:"defend"}),{kind:"advance"})
 const q=await resolveExchange(c,pending,{kind:"respond",choice:"pass",revision:2,battleId:b.id},async(_,p)=>{
  expect(JSON.parse(p).本人.称呼).toBe("韩七")
  return JSON.stringify({action:"block",words:"我来接。"})
 })
 expect(q.rounds.at(-1)?.moves[0].effect).toContain("招架")
 expect(q.dialogue?.at(-1)?.name).toBe("韩七")
})
it("作势抢攻不得用越权物品，假回答不会落档",async()=>{
 const c=sample(),b=play(c,open(c),{kind:"defend"})
 const next=await resolveExchange(c,b,{kind:"advance",revision:1,battleId:b.id},async()=>JSON.stringify({action:"attack",target:"p0",move:"穿云掌",bag:{op:"eatAll",item:"金疮药"}}));
 expect(c.items[0].quantity).toBe(3);
 expect(next.stock).toBe(true);
 expect(next.pending).toMatchObject({actor:"p1",target:"p0"});
 expect(c.ext.battleMemory.current.revision).toBe(2);
 expect(JSON.stringify(next.rounds)).not.toContain("金疮药");
})
it("对手逐项选应对、调用身法和真招，玩家既不能指定代打也不能夹带第二句话", async () => {
  for(const action of ["pass","block","run","counter"]) {
    const c=sample(),b=open(c);
    const cmd={kind:"attack",target:"p1",battleId:b.id,revision:0,speech:"请赐教。"};
    const q=await resolveExchange(c,b,cmd,async(_,p)=>{
      const envelope=JSON.parse(p);
      expect(envelope.眼前.喊话).toBe("请赐教。");
      expect(envelope.可选).toContain(action);
      return JSON.stringify({action,move:action==="run"?"凌波微步":"穿云掌",words:"当心。"});
    });
    expect(q.dialogue?.map(d=>d.name)).toEqual(["沈青","陆云"]);
    if(action==="pass")expect(q.fighters[1].hp).toBeLessThan(100);
    if(action==="block")expect(q.rounds.at(-1)?.moves[0].effect).toBe("招架");
    if(action==="counter")expect(q.fighters[0].hp).toBeLessThan(100);
    if(action==="run")expect(q.fighters[1].out).toBe(true);
  }
  const c=sample(),b=play(c,open(c),{kind:"say",text:"一句",target:"p1"});
  let calls=0;
  await expect(resolveExchange(c,b,{kind:"attack",battleId:b.id,revision:1,target:"p1",speech:"二句"},async()=>{calls++;return "{}"})).rejects.toThrow();
  expect(calls).toBe(0);
});
it("同伴先攻，另一方独立应对，两次推演均不能决定伤害值", async () => {
  const c=sample(), b=begin(c,{left:["沈青","韩七"],right:["陆云"]});
  b.queue=["p1","p2","p0"];
  const actors:string[]=[];
  const next=await resolveExchange(c,b,{kind:"advance",battleId:b.id,revision:0},async(_,p)=>{
    const data=JSON.parse(p);
    actors.push(data.本人.称呼);
    return JSON.stringify(data.阶段==="出招"
      ?{action:"attack",target:"p2",move:"穿云掌",words:"请。",damage:999}
      :{action:"block",words:"好！",hp:999});
  });
  expect(actors).toEqual(["韩七","陆云"]);
  expect(next.fighters[2].hp).toBeLessThan(100);
  expect(next.fighters[2].hp).toBeGreaterThan(0);
  expect(next.queue[0]).toBe("p2");
});

it("防御后主动对轰仍然反击，放弃应对也不套用守势",()=>{
 for(const choice of ["counter","pass"]){
  const c=sample(), b=play(c,play(c,open(c),{kind:"defend"}),{kind:"advance"});
  const q=play(c,b,{kind:"respond",choice});
  expect(q.rounds.at(-1)?.moves[0].effect).not.toBe("招架");
  if(choice==="counter")expect(q.fighters[1].hp).toBeLessThan(100);
 }
});
it("同伴遭袭可各自防御或逃跑，不点保护不转移伤害",async()=>{
 for(const choice of ["block","run"]){
  const c=sample(),b=begin(c,{left:["沈青","韩七"],right:["陆云"]});
  b.fighters[1].hp=55;
  const pending=play(c,play(c,b,{kind:"defend"}),{kind:"advance"});
  const next=await resolveExchange(c,pending,{battleId:b.id,revision:2,kind:"respond",choice},async()=>JSON.stringify({action:"block"}));
  expect(next.fighters[1].hp).toBeLessThan(55);
  expect(next.fighters[0].hp).toBe(100);
  if(choice==="run")expect(next.fighters[0].out).toBe(true);
  else expect(next.fighters[0].guard).toBe(true);
 }
});

it("选飞刀点人，自动取本人完好飞刀，失败回包只扣一次耐久", async () => {
  const c=sample();
  c.sheets.沈青.abilities.push("追风飞刀");
  c.items.push(
    {name:"废刀",owner:"沈青",quantity:1,durability:0},
    {name:"陌刀",owner:"陆云",quantity:1,durability:5},
    {name:"袖中飞刀",owner:"沈青",quantity:1,durability:4,category:"equipment",slot:"weapon"},
  );
  const b=open(c,3);
  const cmd={kind:"attack",target:"p2",skill:"追风飞刀",battleId:b.id,revision:0};
  const next=await resolveExchange(c,b,cmd,async()=>JSON.stringify({action:"counter",move:"未学过的招"}));
  expect(next.rounds.at(-1)?.moves[0]).toMatchObject({target:"韩七",move:"追风飞刀"});
  expect(next.stock).toBe(true);
  expect(c.items[3]).toMatchObject({equipped:true,durability:3});
  expect(c.items[2].durability).toBe(5);
  await expect(resolveExchange(c,next,cmd,async()=>"{}")).rejects.toThrow();
  expect(c.items[3].durability).toBe(3);
});

it("旧战局回包异常，保留喊话和已选招式，不替对手同意停战", async () => {
  const c=sample(),b=open(c);
  const said=await resolveExchange(c,b,{kind:"say",text:"不如停手？",target:"p1",battleId:b.id,revision:0},async()=>"不是 JSON");
  expect(said.dialogue?.at(-1)?.words).toBe("不如停手？");
  expect(said.result).toBeUndefined();
  const next=await resolveExchange(c,said,{kind:"attack",target:"p1",skill:"穿云掌",battleId:b.id,revision:1},async()=>"{}");
  expect(next.rounds.at(-1)?.moves[0].move).toBe("穿云掌");
  expect(next.stock).toBe(true);
});
it("对手虚构随身物也不能截断合法攻击", async () => {
  const c=sample(),b=open(c);
  const next=await resolveExchange(c,b,{kind:"attack",skill:"穿云掌",target:"p1",battleId:b.id,revision:0},
    async()=>JSON.stringify({action:"block",bag:{op:"eatAll",item:"金疮药"}}));
  expect(next.rounds.at(-1)?.moves[0].actor).toBe("沈青");
  expect(c.items[0].quantity).toBe(3);
});
it("点不到的目标不改变装备，锁定或异主兵器不可取用",async()=>{
  const c=sample();
  c.sheets.沈青.abilities.push("霜华剑诀");
  c.items.push({name:"佩剑",owner:"沈青",quantity:1},{name:"青锋剑",owner:"陆云",quantity:1});
  const b=open(c);
  const cmd={kind:"attack",skill:"霜华剑诀",target:"p9",battleId:b.id,revision:0};
  await expect(resolveExchange(c,b,cmd,async()=>"{}")).rejects.toThrow();
  expect(c.items[1].equipped).toBeFalsy();
  c.items[1].locked=true;
  await expect(resolveExchange(c,b,{...cmd,target:"p1"},async()=>"{}")).rejects.toThrow();
});
