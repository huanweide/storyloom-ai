import { visibleFighterCard } from "./battle-formation";
import { describe, expect, it } from "vitest";
import { begin, ledger, resolveExchange, step, view, type Context } from "./battle-exchange";
import { collide, interpret, motionOf, provoke, type DuelMemory, type ForceInput } from "./battle-duel";
import { normalizeBattleRecord } from "./battle-ledger";
import { planContact } from "./battle-choreography";

const setup = () => {
  const c: Context = {
    me: "沈青", sessionId: "sess", sagaId: "test", round: 4, items: [],
    sheets: {
      沈青: { place: "渡口", abilities: ["穿云掌"], speed: 20, ultimateLine: "自己的宣言" },
      陆云: { place: "渡口", abilities: ["断念拳"], speed: 24, ultimate: { line: "藏锋不露", art: "密招" } },
    },
    ext: { places: { current: "渡口" }, partyMembers: [] },
  };
  const b = begin(c, { left: ["沈青"], right: ["陆云"], mode: "spar" });
  b.id="seed"; // 固定同一抽样位置，比较封路前后。
  b.queue = ["p0","p1"];
  return { c, b };
};
const cmd = (b: ReturnType<typeof begin>, args: Record<string, unknown> = {}) => ({
  kind:"attack", target:"p1", skill:"穿云掌", battleId:b.id, revision:b.revision, ...args,
});
const strike = async (args: Record<string, unknown>, output: Record<string, unknown> = { action:"pass" }) => {
  const { c, b } = setup();
  const next = await resolveExchange(c,b,cmd(b,args),async()=>JSON.stringify(output));
  const move = next.rounds.at(-1)!.moves[0];
  return { next, move };
};
describe("知情边界", () => {
  it("对面和旧战录不能预告必杀，见过的当招仍可回放", () => {
    const {c,b} = setup();
    const field = view(c,b);
    const privateCard = { name:"陆云", ultimate:{ art:"密招" }, ultimateLine:"秘密" };
    expect(visibleFighterCard(privateCard,"陆云","沈青")).toEqual({ name:"陆云" });
    expect(visibleFighterCard(privateCard,"陆云","陆云")).toEqual(privateCard);
    expect(Object.keys(field.ultimates!)).toEqual(["沈青"]);
    const saved = ledger(c,b);
    saved.formation!.ultimates = { ...field.ultimates, 陆云: { art:"密招", line:"藏锋不露" } };
    const safe = normalizeBattleRecord(saved);
    expect(JSON.stringify(safe)).not.toMatch(/藏锋不露|密招/);
    expect(saved.formation!.ultimates.陆云).toBeDefined();
    expect(JSON.stringify(field)).toContain("自己的宣言");
    expect(c.sheets.陆云.ultimate.art).toBe("密招");
  });
  it("蓄势应对只看得到动作，招名和宣言留到交手", async () => {
    const { c,b }=setup();
    b.queue=["p1","p0"];
    b.fighters[1].momentum=3;
    c.sheets.陆云.ultimate = {art:"断念拳",title:"密招",line:"藏锋不露"};
    const next=await resolveExchange(c,b,{kind:"advance",battleId:b.id,revision:b.revision},
      async()=>JSON.stringify({action:"attack",target:"p0",move:"断念拳",stance:"heavy",words:"藏锋不露",intent:"密招"}));
    expect(next.pending?.original).toBe("断念拳");
    expect(JSON.stringify(view(c,next))).not.toMatch(/断念拳|藏锋不露|密招/);
    expect(view(c,next).pending?.move).toBe("沉肩蓄力");
    const done=step(c,next,{kind:"respond",battleId:b.id,revision:next.revision,choice:"pass"});
    expect(done.rounds.at(-1)?.moves[0]).toMatchObject({move:"密招",ultimate:true});
  });
});
describe("言语、附言和对策", () => {
  it("对方出言诱攻，接与不接由玩家决定",async()=>{
    const {c,b}=setup();
    b.queue=["p1","p0"];
    const p=await resolveExchange(c,b,{kind:"advance",battleId:b.id,revision:b.revision},
      async()=>JSON.stringify({action:"attack",target:"p0",move:"断念拳",words:"有种就来！",stance:"heavy"}));
    const react=(choice:string)=>step(structuredClone(c),p,{kind:"respond",choice,battleId:p.id,revision:p.revision});
    expect(react("counter").rounds.at(-1)!.moves[0].text).toContain("正中诱招");
    expect(react("block").rounds.at(-1)!.moves[0].text).toContain("激将落空");
    expect(react("block").incomingCall).toBeUndefined();
  });
  it("同一招，抢进更重；撞守势会露破绽", async () => {
    const plain = await strike({});
    const drive = await strike({note:"踏步撞入中门"});
    const blocked = await strike({note:"踏步撞入中门"},{action:"block"});
    expect(drive.move.damage!).toBeGreaterThan(plain.move.damage!);
    expect(blocked.next.fighters[0].exposed).toBe(1);
    expect(blocked.move.text).toContain("重心被带偏");
    expect(motionOf("不要前冲，先封退路")).toBe("seal");
  });
  it("中性发言不重抽发挥，话里有激将也不得替模型改招", async () => {
    const a = await strike({});
    const b = await strike({ speech:"请赐教。" });
    expect(b.move.damage).toBe(a.move.damage);
    expect(b.move.effect).toBe(a.move.effect);
    const {c,b:initial} = setup();
    c.sheets.陆云.abilities.push("凌波微步");
    const trick = await resolveExchange(c, initial, cmd(initial,{speech:"你敢不敢来？"}),
      async()=>JSON.stringify({action:"dodge",move:"凌波微步",words:"我躲！"}));
    const moves=trick.rounds.at(-1)!.moves;
    expect(moves).toHaveLength(1);
    expect(moves[0].effect).toContain("闪避");
    expect(moves[0].effects?.byFootwork).toBe(true);
    expect(JSON.stringify(trick.rounds)).toContain("我躲！");
  });
  it("侧闪能躲直击，封退路能把干净闪避变成擦伤", async () => {
    const escaped = await strike({}, {action:"dodge"});
    const clipped = await strike({note:"横步封住退路"}, {action:"dodge"});
    expect(escaped.move.damage).toBe(0);
    expect(clipped.move.damage).toBeGreaterThan(0);
    expect(clipped.move.effect).toContain("擦中");
  });
  it("多次诱导可被识破，针对另一人重新判断", () => {
    const m:DuelMemory={};
    provoke(m,"p0","p1","你敢不敢接？","好斗");
    expect(m.cue?.reading).toBe("bite");
    provoke(m,"p0","p1","再接我一掌！","好斗");
    expect(m.cue?.reading).toBe("see");
    provoke(m,"p0","p1","再接我一掌！","好斗",{reading:"bite"});
    expect(m.cue?.reading).toBe("bite");
    provoke(m,"p0","p2","再接我一掌！","好斗");
    expect(m.cue?.reading).toBe("bite");
  });
  it("先开口与随招开口都有效，喊话不白送胜利", async () => {
    const { c,b }=setup();
    const before=await resolveExchange(c,b,{kind:"say",target:"p1",text:"有种就来",battleId:b.id,revision:0},
      async()=>JSON.stringify({action:"reply",words:"来！",reading:"bite"}));
    expect(JSON.stringify(view(c,before))).not.toContain("reading");
    const after=await resolveExchange(c,before,cmd(before,{stance:"heavy"}),async()=>JSON.stringify({action:"counter"}));
    const direct = await strike({stance:"heavy",speech:"有种就来"},{action:"counter"});
    for (const turn of [after,direct.next]) {
      expect(turn.rounds.at(-1)?.moves[0].text).toContain("抢进");
      expect(turn.rounds.at(-1)?.moves[1].phase).toBe("counter");
      expect(turn.duel?.cue).toBeUndefined();
      expect(turn.fighters[0].hp).toBeLessThan(turn.fighters[0].max);
    }
  });
  it("识破会反制，临场发话不能覆盖第三者的接招",async()=>{
    const caught=await strike({speech:"看左边！"},{action:"pass",reading:"see"});
    expect(caught.next.fighters[0].exposed).toBe(1);
    expect(caught.move.text).toContain("识破");
    const { c,b }=setup();
    b.duel={cue:{from:"p0",to:"p2",call:"challenge",reading:"bite"}};
    const other=await resolveExchange(c,b,cmd(b),async()=>JSON.stringify({action:"block"}));
    expect(other.rounds.at(-1)?.moves[0].effect).toContain("招架");
  });
  it("自由句可由模型判读，模型和玩家均不能送进数值", async () => {
    const result=await strike({note:"在他落脚之前占住那一寸",speech:"头顶那只雀儿呢？"},
      {action:"pass",motion:"seal",call:"bluff",reading:"bite",damage:9999,hp:0});
    expect(result.move.text).toContain("横步封路");
    expect(result.move.effect).toContain("受击");
    expect(result.move.text).toContain("虚声引开");
    expect(result.next.fighters[1].hp).toBeGreaterThan(0);
    expect(interpret({call:"win",motion:"kill",reading:888})).toEqual({});
    const {c,b}=setup();
    expect(()=>step(c,b,cmd(b,{impulse:999}))).toThrow();
  });
  it("掉线仍有封路和试探，零输入不凭空获得模型效果", async () => {
    const {c,b}=setup();
    const r=await resolveExchange(c,b,cmd(b,{note:"封退路",speech:"你左手怎么了？"}),async()=>{throw Error("offline")});
    expect(r.stock).toBe(true);
    expect(r.rounds.at(-1)?.moves[0].text).toMatch(/看清了重心.*横步封路/);
    const untouched=await strike({},{action:"pass",motion:"drive",reading:"bite",call:"challenge"});
    expect(untouched.move.effects?.feedback).toBeUndefined();
  });
});
describe("碰撞与回放", () => {
  const force:ForceInput={attack:25,defense:16,speed:20,stance:"steady",attackMotion:"plain",defenseMotion:"plain",
    guarded:false,glance:false,missed:false,ultimate:false,edge:0,strain:0};
  it("冲量、速度、滑移距离符合动量关系，卸力能减少位移", () => {
    const a=collide(force);
    expect(a.speed*68).toBeCloseTo(a.impulse,1);
    expect(a.distance).toBeCloseTo(a.speed**2/(2*9.81*0.7),2);
    expect(collide({...force,defenseMotion:"yield"}).distance).toBeLessThan(a.distance);
    expect(collide({...force,missed:true}).impulse).toBe(0);
    expect(collide({...force,strain:0.24}).result).toBe("stagger");
  });
  it("相同现场改变发力，站位和光效均收到同一份物理结果", async () => {
    const box=(x:number)=>({x,y:200,width:100,height:100,left:x-50,right:x+50,top:150,bottom:278});
    const solve=async(note:string)=>{
      const {move}=await strike({note});
      const plan=planContact({from:box(150),to:box(650),width:1000,height:500,move,visual:"attack"});
      expect(plan.collision).toEqual(move.effects?.collision);
      return plan.poses.at(-2)!.defender.x;
    };
    expect(await solve("踏步强撞")).toBeGreaterThan(await solve(""));
  });
});
