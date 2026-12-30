import { mutualInvitation, speakInside } from "./rain-test-seat";
import { describe, it, expect } from "vitest";
import { drawVisitor, arrivalOdds } from "./rain-visitors";
import { streetSpot, streetCharm } from "./town-residents";
describe("来客入世", () => {
  it("衣装与晋升分别抬高三种机会，普通人与特殊来客始终有机会", () => {
    const charm = streetCharm({ charm: 50, attire: { worn: { top: { name: "锦衣", charm: 40 } } } });
    for (const key of ["wealth", "strength", "eccentric"] as const) {
      expect(arrivalOdds(charm, 0)[key]).toBeGreaterThan(arrivalOdds(50, 0)[key]);
      expect(arrivalOdds(90, 4)[key]).toBeGreaterThan(arrivalOdds(90, 0)[key]);
      expect(arrivalOdds(0, 0)[key]).toBeGreaterThan(0);
      expect(arrivalOdds(100, 4)[key]).toBeLessThan(0.8);
    }
  });
  it("同一随机源不覆盖旧人，身份可由世界生成，离楼仍有日程", () => {
    const first = drawVisitor({}, 90, 4, () => 0.01);
    const next = drawVisitor({ [first.name]: first }, 90, 4, () => 0.01, {
      role: "渡口修碑人",
      personality: "外冷内热",
      background: "为还师债游历江湖",
    });
    expect(next.name).not.toBe(first.name);
    expect(next.role).toBe("渡口修碑人");
    expect(next.live).toBe(true);
    expect(next.age).toBeGreaterThanOrEqual(18);
    expect(streetSpot(next, 12, 2)).toBeGreaterThanOrEqual(0);
    expect(next.rain.wealth && next.rain.strength && next.rain.eccentric).toBe(true);
  });
});
import { noteIntel, intelAction } from "./world-intelligence";
import { resent, hatredOf } from "./world-hatred";
import { parseExtensions, mergeExtensions, inheritCrossChapterMemory } from "./session-extensions";
it("风声不会因重复记录增值，出发、到场、查证、出售各自独立", () => {
  const clue = { claim: "廖生在青石渡藏有密信", about: "廖生", destination: "青石渡", source: "白蘅" };
  const book = noteIntel(noteIntel([], clue), clue);
  expect(book).toHaveLength(1);
  const ctx = { session: "a", party: [], available: [], current: "茶馆", round: 7 };
  expect(() => intelAction(book, book[0].id, "search", ctx)).toThrow();
  const left = intelAction(book, book[0].id, "depart", ctx);
  expect(left.destination).toBe("青石渡");
  const verified = intelAction(left.book, book[0].id, "search", {
    ...ctx,
    current: "青石渡",
    verdict: "confirmed",
  });
  const sold = intelAction(verified.book, book[0].id, "sell", ctx);
  expect(sold.money).toBeGreaterThan(0);
  expect(() => intelAction(sold.book, book[0].id, "sell", ctx)).toThrow();
});
it("跨章保留仇恨与情报，仇恨不动好感，旧档无数据可打开", () => {
  const sheet = { relationState: { axes: { affection: 88 } } };
  const next = resent(sheet, 40, "失信", 2);
  expect(hatredOf(next)).toBe(40);
  expect(next.relationState.axes.affection).toBe(88);
  expect(hatredOf({})).toBe(0);
  const book = noteIntel([], { claim: "夜里换了守卫", source: "路人" });
  expect(inheritCrossChapterMemory(mergeExtensions({}, { worldIntel: book })).worldIntel).toHaveLength(1);
  expect(parseExtensions({}).worldIntel ?? []).toHaveLength(0);
});

import { rainStep, rainView } from "./rain-house";
import { emptyBrothelState, brothelSheetsSeed } from "./brothel";
const start = () => ({
  session: "s",
  me: "阿青",
  round: 3,
  sheets: {
    ...brothelSheetsSeed(),
    阿青: { age: 25, gender: "女", charm: 90, status: { stamina: 20 } },
  } as Record<string, any>,
  ext: {
    brothel: { ...emptyBrothelState(), entered: true },
    economy: { wallet: { amount: 500, currency: "灵石" } },
  } as Record<string, any>,
});
it("入楼挂牌，来客进入原人物名册，结算一次且保留分账", () => {
  let s = start();
  rainStep(s, { op: "join" });
  rainStep(s, { op: "host" });
  const who = rainView(s).seat!.name;
  expect(s.sheets[who].origin).toBe("town-resident");
  rainStep(s, { op: "talk", text: "陪你喝一杯茶" });
  rainStep(s, { op: "attend", id: "listen" }, { delta: 12, fulfilled: true });
  rainStep(s, { op: "attend", id: "tea" }, { delta: 12 });
  const left = s.sheets.阿青.status.stamina;
  rainStep(s, { op: "finish" });
  expect(s.ext.brothel.shifts).toHaveLength(1);
  expect(s.sheets.阿青.status.stamina).toBe(left);
  expect(s.sheets.阿青.trainingState.stamina).toBe(left);
  expect(s.ext.economy.wallet.amount).toBeGreaterThan(500);
  expect(s.sheets[who].rain.visits).toBe(1);
  expect(s.ext.factions[0].name).toBe("青楼");
  expect(() => rainStep(s, { op: "finish" })).toThrow();
});
it("只卖艺不开放亲密，余额不足不扣款，未成年不可开席", () => {
  const s = start();
  rainStep(s, { op: "book", name: "白蘅" });
  expect(rainView(s).moves).toHaveLength(0);
  expect(() => rainStep(s, { op: "move", id: "footjob" })).toThrow();
  const t = start();
  t.ext.economy.wallet.amount = 0;
  expect(() => rainStep(t, { op: "book", name: "柳眠" })).toThrow();
  const v = start();
  v.sheets.阿青.age = 16;
  expect(() => rainStep(v, { op: "host" })).toThrow();
  expect(() => rainStep(v, { op: "book", name: "柳眠" })).toThrow();
});

import { worldStep, worldView } from "./rain-world";

it("女女同席，选择双方同意的项目并结账，双方留档", () => {
  const s = start();
  rainStep(s, { op: "book", name: "柳眠" });
  mutualInvitation(s);
  const options = rainView(s).moves.map((x) => x.id);
  expect(options).toContain("cunnilingus");
  expect(options).not.toContain("vaginal");
  rainStep(s, { op: "move", id: "cunnilingus" }, { reply: "好", delta: 14 });
  rainStep(s, { op: "stop" });
  expect(rainView(s).moves).toHaveLength(0);
  rainStep(s, { op: "finish" });
  expect(s.sheets.阿青.intimacyLog).toHaveLength(1);
  expect(s.sheets.柳眠.intimacyLog).toHaveLength(1);
  expect(s.sheets.阿青.status.stamina).toBe(100);
  expect(s.ext.clock.period).toBe(1);
});
it("八件谈资不靠重复刷取，花魁仍能拒绝", () => {
  const s = start();
  rainStep(s, { op: "book", name: "白蘅" });
  for (let i = 0; i < 8; i++) rainStep(s, { op: "talk", text: "相同见闻" }, { topic: "同一个秘密", delta: 24 });
  expect(rainView(s).topics).toBe(1);
  expect(() => rainStep(s, { op: "invite" }, { consent: true })).toThrow();
  for (let i = 0; i < 8; i++)
    rainStep(s, { op: "talk", text: "我带来第" + i + "件见闻" }, { topic: "见闻" + i, delta: 24 });
  const refused = structuredClone(s);
  rainStep(refused, { op: "invite", name: speakInside(refused) }, { consent: false });
  expect(rainView(refused).moves).toHaveLength(0);
  expect(() => rainStep(refused, { op: "invite", name: "白蘅" }, { consent: true })).toThrow();
  mutualInvitation(s);
  expect(rainView(s).moves.length).toBeGreaterThan(0);
});
it("三天才可再领，伪证交易失败，求和不重置其他关系", () => {
  const s = start();
  s.ext.clock = { day: 1, period: 0 };
  worldStep(s, { op: "note", name: "白蘅", text: "听说白蘅有一段旧事" });
  const id = worldView(s).book[0].id;
  worldStep(s, { op: "leverage", id }, { result: "供养", reply: "到时候再来" });
  expect(() => worldStep(s, { op: "collect", id })).toThrow();
  s.ext.clock.day = 4;
  worldStep(s, { op: "collect", id });
  expect(() => worldStep(s, { op: "collect", id })).toThrow();
  worldStep(s, { op: "reconcile", name: "白蘅" }, { forgive: true, reply: "我愿意听听" });
  expect(hatredOf(s.sheets.白蘅)).toBe(18);
  worldStep(s, { op: "note", name: "白蘅", text: "她还有一笔假账" });
  const wrong = worldView(s).book[0].id;
  worldStep(s, { op: "verify", id: wrong }, { verdict: "false" });
  expect(() => worldStep(s, { op: "sell", id: wrong })).toThrow();
});
it("同一批随机数对比一千次，晋升与魅力增加特殊来客，仍能遇到普通人", () => {
  const results = [
    [35, 0],
    [90, 0],
    [90, 4],
  ].map(([charm, tier]) => {
    let seed = 435;
    const rng = () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
    const count = [0, 0, 0, 0];
    for (let i = 0; i < 1000; i++) {
      const x = drawVisitor({}, charm, tier, rng).rain;
      count[0] += Number(x.wealth);
      count[1] += Number(x.strength);
      count[2] += Number(x.eccentric);
      count[3] += Number(!(x.wealth || x.strength || x.eccentric));
    }
    return count;
  });
  console.log("visitor count", JSON.stringify(results));
  for (let i = 0; i < 3; i++) {
    expect(results[1][i]).toBeGreaterThan(results[0][i]);
    expect(results[2][i]).toBeGreaterThan(results[1][i]);
  }
  expect(results[2][3]).toBeGreaterThan(0);
});

it("重复向一人透露不反复降价，散席解除占用，晋升后读档仍能接客", () => {
  const s = start();
  const claim = "青石渡有一批旧信";
  s.ext.worldIntel = noteIntel([], { claim, source: "白蘅", value: 60 });
  rainStep(s, { op: "join" });
  rainStep(s, { op: "host" });
  const guest = rainView(s).seat!.name;
  rainStep(s, { op: "talk", text: claim }, { delta: 23 });
  const value = s.ext.worldIntel[0].value;
  expect(value).toBeLessThan(60);
  rainStep(s, { op: "talk", text: claim }, { delta: 23 });
  expect(s.ext.worldIntel[0].value).toBe(value);
  rainStep(s, { op: "talk", text: "为你弹一曲" }, { delta: 24 });
  rainStep(s, { op: "attend", id: "listen" }, { delta: 8, fulfilled: true });
  rainStep(s, { op: "finish" });
  s.ext = parseExtensions(mergeExtensions({}, s.ext));
  expect(s.ext.factions[0].rank).toBe("清倌");
  expect(s.sheets[guest].streetSlot).toBe(-1);
  rainStep(s, { op: "rest" });
  rainStep(s, { op: "host" });
  const n = rainView(s).seat!.name;
  rainStep(s, { op: "cancel" });
  expect(s.sheets[n].streetSlot).toBe(-1);
});
it("席间切换到别人的情报，交涉对象不串人", async () => {
  const { inference } = await import("./rain-world");
  const s = start();
  rainStep(s, { op: "book", name: "柳眠" });
  worldStep(s, { op: "note", text: "白蘅手里有一册旧事", name: "白蘅" });
  const data = inference(s, { op: "leverage", id: s.ext.worldIntel[0].id })!.context;
  expect(data.npc).toBe("白蘅");
  expect(data.history).toBeUndefined();
});

it("迎客与交谈花本人体力，先交谈再按账单收钱", () => {
  const s = start();
  rainStep(s, { op: "join" });
  rainStep(s, { op: "host" });
  const n = rainView(s).seat!.name;
  const before = s.sheets[n].status.stamina;
  rainStep(s, { op: "talk", text: "您一路辛苦了，请坐。" });
  expect(rainView(s).seat?.progress.ready).toBe(true);
  expect(s.sheets.阿青.status.stamina).toBeLessThan(20);
  expect(s.sheets[n].status.stamina).toBe(before);
  expect(s.ext.economy.wallet.amount).toBe(500);
  const due=rainView(s).seat!.pay.income;
  rainStep(s,{op:"finish"});
  expect(s.ext.economy.wallet.amount).toBe(500+due);
});
it("没有体力不能刷客，歇息才推进时钟恢复体力", () => {
  const s = start();
  s.sheets.阿青.status.stamina = 0;
  rainStep(s, { op: "join" });
  expect(() => rainStep(s, { op: "host" })).toThrow();
  rainStep(s, { op: "rest" });
  expect(s.sheets.阿青.status.stamina).toBeGreaterThan(0);
  expect(s.ext.clock.period).toBe(1);
});

function playing() {
  const s = start();
  s.sheets.阿青.status.stamina = 80;
  rainStep(s, { op: "join" });
  rainStep(s, { op: "art" });
  rainStep(s, { op: "host" }, {}, () => 0.51);
  const guest = s.sheets[rainView(s).seat!.name];
  Object.assign(guest.rain, { budget: 300, want: "想被夸赞", preference: "听曲", aversion: "怠慢" });
  guest.personality = "好面子";
  return s;
}
it("同一张卡同预算，顺着喜好说好话和献曲实收更多，重复敷衍不计轮次", () => {
  const a = playing(),
    b = structuredClone(a);
  for (const s of [a, b]) rainStep(s, { op: "attend", id: "listen" });
  rainStep(a, { op: "attend", id: "praise" });
  rainStep(a, { op: "attend", id: "music" });
  rainStep(b, { op: "attend", id: "listen" });
  expect(rainView(b).seat!.progress.turns).toBe(1);
  rainStep(b, { op: "attend", id: "praise" });
  rainStep(b, { op: "talk", text: "快滚开吧" });
  for (const s of [a, b]) rainStep(s, { op: "finish" });
  expect(rainView(a).receipt.tip).toBeGreaterThan(rainView(b).receipt.tip);
  expect(a.ext.economy.wallet.amount).toBeGreaterThan(b.ext.economy.wallet.amount);
});
it("本人接客获得私邀同意后方可选项目，每次耗体力，撤回即停，结账不恢复", () => {
  const s = playing();
  const id = rainView(s).choices[0].id;
  expect(() => rainStep(s, { op: "move", id })).toThrow();
  rainStep(s, { op: "talk", text: "先听听你的心事" }, { delta: 17 });
  mutualInvitation(s);
  const before = rainView(s).actor.stamina;
  rainStep(s, { op: "move", id }, { delta: 15, reply: "合意" });
  expect(rainView(s).actor.stamina).toBeLessThan(before);
  rainStep(s, { op: "move", id }, { consent: false });
  expect(rainView(s).moves.length).toBe(0);
  expect(() => rainStep(s, { op: "invite", id }, { consent: true })).toThrow();
  rainStep(s, { op: "attend", id: "comfort" });
  const remaining = rainView(s).actor.stamina;
  rainStep(s, { op: "finish" });
  expect(rainView(s).actor.stamina).toBe(remaining);
  expect(s.sheets.阿青.intimacyLog.length).toBe(1);
});
it("训练体力优先，耗尽不能继续，取消也不返还，客人回到城镇", () => {
  const s = playing(),
    n = rainView(s).seat!.name;
  s.sheets.阿青.trainingState.stamina = 2;
  rainStep(s, { op: "talk", text: "我是阿青，您怎么称呼？" });
  expect(() => rainStep(s, { op: "attend", id: "tea" })).toThrow();
  rainStep(s, { op: "cancel" });
  expect(s.sheets[n].streetSlot).toBe(-1);
  expect(s.sheets.阿青.status.stamina).toBe(0);
  expect(s.ext.economy.wallet.amount).toBe(500);
});

it("角色偏好、满意度和离线回退都不能代替本次应允", () => {
  for (const privateWish of [true, false]) {
    const s = playing();
    const name = rainView(s).seat!.name;
    Object.assign(s.sheets[name].rain, { privateWish, favorite: 1 });
    rainStep(s, { op: "talk", text: "一路上辛苦了，先坐坐吧。" }, { delta: 20 });
    speakInside(s);
    const before = rainView(s).actor.stamina;
    const [one, two] = rainView(s).choices;
    expect(() => rainStep(s, { op: "invite", name }, { fallback: true })).toThrow();
    expect(() => rainStep(s, { op: "invite", name, id: one.id }, { consent: true })).toThrow();
    expect(rainView(s).moves).toEqual([]);
    expect(rainView(s).actor.stamina).toBe(before);
    rainStep(s, { op: "invite", name }, { consent: true, requested: two.id });
    expect(rainView(s).seat?.requested).toBe(two.id);
    expect(rainView(s).moves.length).toBeGreaterThan(0);
    rainStep(s, { op: "move", id: two.id }, { consent: false });
    expect(() => rainStep(s, { op: "invite", name }, { consent: true })).toThrow();
  }
});

