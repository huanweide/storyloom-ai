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
  it("五应对与绝技压制", () => {
    expect(Object.keys(reactions)).toHaveLength(5);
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
    c.sheets.陆云.masked = true;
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
  expect(ambush(c)?.names).toEqual(["陆云", "周二", "燕五"]);
  c.sheets.陆云.dead = true;
  expect(ambush(c)?.names).not.toContain("陆云");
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
    const next = await resolveExchange(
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
    expect(next.fighters[0].hp).toBe(100);
    expect(next.pending?.move).toBe("穿云掌");
    expect(next.rounds.at(-1)?.narration.includes("试你一试")).toBe(valid);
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
  c.sheets.陆云.masked = true;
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
