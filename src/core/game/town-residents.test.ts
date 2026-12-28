import { it, expect } from "vitest";
import { streetCast, streetSpot, streetAlive, streetCharm } from "./town-residents";
import { visitAction, visitView, visitPrompt } from "./town-visit";
import { mergeExtensions, parseExtensions } from "./session-extensions";
const me = "云游客";
function start() {
  const sheets: Record<string, any> = { [me]: { name: me }, ...streetCast("test-saga", { [me]: {} }) };
  const ext: any = { clock: { day: 1, period: 0 }, townVisit: { venue: "market" } };
  return { sheets, ext };
}
it("身份固定，逐日换站，不重造已存在、在押或死亡人物", () => {
  const { sheets, ext } = start();
  const first = visitView(ext, me, sheets);
  const name = first.street.locals[0].name;
  expect(first.people).toContain(name);
  expect(streetSpot(sheets[name], 1, 0)).not.toEqual(streetSpot(sheets[name], 2, 0));
  expect(streetCast("test-saga", sheets)).toEqual({});
  for (const flag of [{ dead: true }, { alive: false }, { relationState: { imprisoned: true } }]) {
    expect(visitView(ext, me, { ...sheets, [name]: { ...sheets[name], ...flag } }).people).not.toContain(
      name,
    );
  }
  expect(visitPrompt(ext, me, sheets)).toContain(name);
  expect(
    visitView({ ...ext, townVisit: { venue: "manor", room: "library" } }, me, sheets).street.locals,
  ).toHaveLength(0);
});
it("只有穿着改变魅力", () => {
  expect(
    streetCharm({
      charm: 72,
      attire: { worn: { top: { name: "上衣", charm: 3 }, boots: { name: "靴子", charm: 5 } } },
    }),
  ).toBe(80);
  expect(streetCharm({ charm: 72 })).toBe(72);
  expect(streetAlive({ dead: true })).toBe(false);
});

import { applyItemChanges } from "./game-engine";
import { applyFrontendItemChanges } from "./reconcile";
import { markDead } from "./character-admission";
import { classifyActionFamily } from "./action-family";
function game() {
  const { sheets, ext } = start();
  const state = {
    ext,
    sheets,
    view: () => visitView(state.ext, me, sheets),
    act: (op: string, args: Record<string, any> = {}) => {
      const out = visitAction(state.ext, me, sheets, { op, ...args }, 2);
      state.ext = parseExtensions(JSON.parse(JSON.stringify(mergeExtensions(state.ext, out.patch))));
      return out;
    },
  };
  return state;
}
it("同一任务，进队、换地、完成、存取、再独立行动", () => {
  const g = game();
  for (let n = 1; n <= 2; n++) {
    const r = g.view().street.locals.find((x) => x.kind === "invite")!;
    expect(r).toBeDefined();
    const target = r.name;
    g.act("streetJoin", { target });
    expect(g.ext.partyMembers).toContain(target);
    expect(() => g.act("streetFinish", { target })).toThrow();
    const { venue, room } = g.view().street.goal!;
    g.act("enter", { venue, room });
    expect(g.view().people).toContain(target);
    expect(() => g.act("streetFinish", { target })).toThrow(/出力/);
    g.act("streetWork", { target });
    expect(() => g.act("streetWork", { target })).toThrow();
    g.act("streetFinish", { target });
    expect(g.ext.partyMembers || []).not.toContain(target);
    expect(g.view().street.xp).toBe(n);
    expect(g.view().street.state.xp[target]).toBe(1);
    expect(() => g.act("streetFinish", { target })).toThrow();
  }
  expect(g.view().street.rank).toBe("入门");
  g.act("streetSolo");
  expect(g.view().street.xp).toBe(3);
  expect(() => g.act("streetSolo")).toThrow();
});
it("不过问时居民能另组队，换地点后如期办完", () => {
  const g = game();
  const [a, b] = g.view().street.locals;
  g.act("streetPass", { target: a.name });
  const s = g.view().street.state;
  expect(s.partners).toEqual(expect.arrayContaining([a.name, b.name]));
  expect(g.view().people).not.toContain(a.name);
  g.act("wait");
  expect(g.view().street.state.xp[a.name]).toBe(1);
  expect(g.view().street.xp).toBe(0);
});
it("过客不接触不建卡，结识才长留，死亡与在押不会复活", () => {
  const g = game(),
    guest = g.view().street.guest!;
  expect(g.sheets[guest.name]).toBeUndefined();
  expect(
    visitView({ ...g.ext, clock: { day: 2, period: 0 } }, me, g.sheets).street.guest?.name,
  ).not.toBe(guest.name);
  g.sheets[guest.name] = guest;
  expect(g.view().people).toContain(guest.name);
  expect(g.view().street.guest).toBeNull();
  const who = g.view().street.locals[0].name;
  g.sheets[who] = markDead(g.sheets[who], 3);
  for (let day = 1; day <= 10; day++) {
    g.ext.clock = { day, period: 0 };
    expect(g.view().people).not.toContain(who);
  }
});
it("无效目标、满队、离开原地都不能远程招人", () => {
  const g = game(),
    target = g.view().street.locals.find((x) => x.kind === "invite")!.name;
  expect(() => g.act("streetJoin", { target: "陌生假名" })).toThrow();
  g.ext.partyMembers = ["赵一", "钱二", "孙三", "李四"];
  expect(() => g.act("streetJoin", { target })).toThrow();
  g.ext.partyMembers = [];
  g.act("enter", { venue: "market", room: "watch" });
  expect(() => g.act("streetJoin", { target })).toThrow();
});
it("抢夺同名钱袋，前后端都核对物主与存量", () => {
  expect(classifyActionFamily("我抢劫那个货郎", "custom")).toBe("violence");
  const inv = ["甲", "乙"].map((owner) => ({
    name: "钱袋",
    owner,
    quantity: 1,
    category: "other",
    acquiredRound: 1,
  })) as any[];
  const tx = { operation: "transfer", name: "钱袋", quantity: 1, owner: "主角", fromOwner: "乙" };
  for (const run of [applyItemChanges, applyFrontendItemChanges]) {
    for (const items of [inv, [...inv].reverse()]) {
      expect(run(items, [tx], 1).map((x) => x.owner)).toEqual(["甲", "主角"]);
      expect(run(items, [{ ...tx, quantity: 2 }], 1)).toEqual(items);
      expect(run(items, [{ ...tx, fromOwner: undefined }], 1)).toEqual(items);
    }
    expect(run([], [tx], 1)).toEqual([]);
  }
});

const stops = [
  ["market", ""],
  ["market", "tea"],
  ["market", "board"],
  ["merchant-street", ""],
  ["market", "watch"],
];
function meet(slot: number, day: number) {
  const g = game();
  g.sheets[me].age = 26;
  const person = Object.values(g.sheets).find((p) => p.streetSlot === slot);
  const [venue, room] = stops[streetSpot(person, day, 0)];
  g.ext = { clock: { day, period: 0 }, townVisit: { venue, room } };
  return { g, target: person.name };
}
it("弱者钱袋有唯一去向，失败不生财，成功后能在巡街处交还", () => {
  const { g, target } = meet(8, 1);
  const body = { op: "streetSnatch", target };
  const fail = visitAction(g.ext, me, g.sheets, body, 1, 0);
  expect(fail.patch.townVisit.hot).toBe(2);
  expect(fail.patch).not.toHaveProperty("townBag");
  const win = visitAction(g.ext, me, g.sheets, body, 1, 0.99);
  g.ext = parseExtensions(mergeExtensions(g.ext, win.patch));
  expect(g.ext.townBag[target + "的随身钱袋"]).toBe(1);
  expect(() => g.act("streetSnatch", { target })).toThrow();
  g.act("enter", { venue: "market", room: "watch" });
  g.act("surrender");
  expect(g.view().v.stolen).toHaveLength(0);
  expect(g.ext.townBag?.[target + "的随身钱袋"]).toBeUndefined();
});
it("约茶跨日不失约，同行喝茶不能刷历练", () => {
  const { g, target } = meet(4, 1);
  g.act("streetDate", { target });
  g.ext.clock = { day: 2, period: 0 };
  expect(g.view().people).toContain(target);
  g.act("enter", { venue: "market", room: "tea" });
  g.act("streetFinish", { target });
  expect(g.view().street.xp).toBe(0);
  expect(g.view().street.goal).toBeNull();
});
it("拦路索财只扣一次，非在场者不能冒领", () => {
  const { g, target } = meet(6, 3);
  expect(() => g.act("streetPay", { target: "陌生人" })).toThrow();
  g.act("streetPay", { target });
  expect(g.ext.economy.wallet.amount).toBe(498);
  expect(() => g.act("streetPay", { target })).toThrow();
});
it("月度排班无分身，剧情指令只带本地居民，四个时段复查不重掷", () => {
  const { sheets } = start();
  for (let day = 1; day <= 30; day++)
    for (let period = 0; period < 4; period++) {
      const positions = Object.values(sheets)
        .filter((p) => p.streetId)
        .map((p) => streetSpot(p, day, period));
      for (let spot = 0; spot < 5; spot++) expect(positions.filter((n) => n === spot)).toHaveLength(2);
      const ext = { clock: { day, period }, townVisit: { venue: "market" } };
      const view = visitView(ext, me, sheets);
      const prompt = visitPrompt(ext, me, sheets);
      const other = Object.values(sheets).find((p) => p.streetId && !view.people.includes(p.name));
      expect(prompt).not.toContain(other.name);
      expect(visitView(ext, me, sheets).street).toEqual(view.street);
    }
});
import { streetAct, streetIntent } from "./town-residents";
it("邀请按明确语义接队，句中谈报酬不接队，按固定约定只分一份", () => {
  const g = game(),
    x = g.view().street;
  const n = x.locals.find((l) => l.kind === "invite")!.name;
  expect(streetIntent(x, "先问问多少钱", n)).toBeUndefined();
  expect(streetIntent(x, "我不去", n)?.op).toBe("streetPass");
  const phrase = "我陪你去，但只负责护货，只拿六";
  const action = streetIntent(x, phrase, n)!;
  const result = streetAct(x, action.op, n, me, [], g.sheets, phrase);
  expect(result.state.job).toMatchObject({ lead: n, duty: "护送", fixed: true });
  g.ext.partyMembers = result.team;
  g.ext.townVisit.street = result.state;
  const { venue, room } = g.view().street.goal!;
  g.act("enter", { venue, room });
  const now = g.view().street;
  expect(streetIntent(now, "先保货")?.op).toBe("streetCargo");
  expect(() => streetAct(now, "streetCargo", n, me, result.team, g.sheets, "", "blocked")).toThrow();
  const done = streetAct(now, "streetCargo", n, me, result.team, g.sheets, "", "costly");
  expect(done.state.job?.hurt).toBe(n);
  g.ext.townVisit.street = done.state;
  const prev = g.ext.economy?.wallet.amount;
  g.act("streetFinish", { target: n });
  const b = g.view().street.state.book;
  expect(b.balances[n]).toBe(24);
  expect(b.fund + b.balances[n] + b.records[0].share).toBe(3000);
  if (prev != null) expect(g.ext.economy.wallet.amount - prev).toBe(6);
  expect(() => g.act("streetFinish", { target: n })).toThrow();
});
it("保人丢货或误期，不能领钱； NPC 同样结算并且只结一次", () => {
  for (const late of [false, true]) {
    const g = game(),
      n = g.view().street.locals.find((l) => l.kind === "invite")!.name;
    g.act("streetJoin", { target: n });
    const { venue, room } = g.view().street.goal!;
    g.act("enter", { venue, room });
    g.ext.townVisit.street = streetAct(
      g.view().street,
      "streetGuard",
      n,
      me,
      [n],
      g.sheets,
      "",
      late ? "gained" : "costly",
    ).state;
    if (late) g.ext.clock = { day: 4, period: 0 };
    g.act("streetFinish", { target: n });
    const b = g.view().street.state.book;
    expect(b.fund).toBe(3000);
    expect(b.records.at(-1)?.report).toContain(late ? "误期" : "遗失");
  }
  const g = game(),
    [a, b] = g.view().street.locals;
  g.act("streetPass", { target: a.name });
  g.act("wait");
  const book = g.view().street.state.book;
  expect(book.balances[a.name] + book.balances[b.name]).toBe(30);
  expect(g.view().street.state.book.fund).toBe(book.fund);
});
import { adventureItems, recordAdventure } from "./adventure-items";
import { readCurrencyAmount } from "./unified-inventory";
it("按货签交付，不能用同名私物顶替，伤势、角色钱袋与双方物品同步", () => {
  const g = game(),
    before = g.view().street.state;
  const target = g.view().street.locals.find((p) => p.kind === "invite")!.name;
  g.sheets[target].money = 20;
  g.act("streetJoin", { target });
  const start = g.view().street.state,
    wallet = { amount: 112, currency: "银钱" };
  const personal = {
    owner: target,
    source: "私物",
    name: "托运货匣",
    category: "quest",
    acquiredRound: 0,
    quantity: 1,
  };
  const packed = adventureItems(before, start, [personal], g.sheets, me, wallet, 1);
  expect(packed.items).toHaveLength(2);
  const { venue, room } = g.view().street.goal!;
  g.act("enter", { venue, room });
  const done = streetAct(
    g.view().street,
    "streetCargo",
    target,
    me,
    [target],
    g.sheets,
    "",
    "costly",
  ).state;
  const work = adventureItems(start, done, packed.items, g.sheets, me, wallet, 2);
  recordAdventure(g.sheets, work);
  expect(g.sheets[target].status.injury).toContain("负伤");
  g.ext.townVisit.street = done;
  g.act("streetFinish", { target });
  const final = g.view().street.state;
  expect(() => adventureItems(done, final, [personal], g.sheets, me, wallet, 3)).toThrow(/原货/);
  const delivered = adventureItems(done, final, work.items, g.sheets, me, wallet, 3);
  expect(delivered.items.filter((i) => i.category === "quest")).toEqual([personal]);
  expect(readCurrencyAmount(delivered.items, target, "银钱")).toBe(38);
  expect(readCurrencyAmount(delivered.items, me, "银钱")).toBe(112);
  expect(recordAdventure(g.sheets, delivered)).toBe(true);
  expect(recordAdventure(g.sheets, delivered)).toBe(false);
  expect(g.sheets[target]).toMatchObject({ money: 38, adventureLast: { partner: me } });
  expect(adventureItems(final, final, delivered.items, g.sheets, me, wallet, 4).items).toEqual(
    delivered.items,
  );
});
