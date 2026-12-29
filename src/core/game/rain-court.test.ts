import { expect, it } from "vitest";
import { worldStep, worldView } from "./rain-world";
import { rainStep, rainView } from "./rain-house";
import { brothelSheetsSeed, emptyBrothelState } from "./brothel";
import { visitState } from "./town-visit";
const start = (room = "room") => ({
  me: "阿青",
  session: "test",
  round: 2,
  sheets: { ...brothelSheetsSeed(), 阿青: { age: 24, status: { stamina: 81 } } } as Record<string, any>,
  ext: {
    brothel: { ...emptyBrothelState(), entered: true },
    townVisit: visitState({ venue: "brothel", room }),
    clock: { day: 3, period: 1 },
    economy: { wallet: { amount: 500, currency: "灵石" } },
  } as Record<string, any>,
});
it("未到浴房不可试妆，选择有效配饰后写入角色", () => {
  const s = start(),
    op = { op: "adorn", id: "簪" };
  expect(() => worldStep(s, op)).toThrow();
  s.ext.townVisit.room = "bath";
  expect(() => worldStep(s, { ...op, id: "异常" })).toThrow();
  worldStep(s, op);
  expect(worldView(s).accessory).toBe("白玉素簪");
  expect(s.ext.npcEvents.at(-1).turnId).toBeNull();
});
it("信件隔时段取回执，只记一次送达", () => {
  const s = start(),
    op = { op: "postLetter", name: "柳眠", text: "明晚听曲" },
    check = { op: "checkLetter" };
  expect(() => worldStep(s, { ...op, name: "陌生人" })).toThrow();
  worldStep(s, op);
  expect(worldView(s).letter.status).toBe("sent");
  expect(() => worldStep(s, op)).toThrow();
  expect(() => worldStep(s, check)).toThrow();
  worldStep(s, { op: "rest" });
  expect(worldView(s).actor.stamina).toBe(100);
  worldStep(s, check);
  expect(worldView(s).letter.status).toBe("delivered");
  expect(() => worldStep(s, check)).toThrow();
});
it("回应来意可提前结账，游客不能迎客，领赏不能重复", () => {
  const s = start("hall");
  expect(() => rainStep(s, { op: "host" })).toThrow();
  rainStep(s, { op: "join" });
  rainStep(s, { op: "host" }, {}, () => 0.4);
  rainStep(s, { op: "talk", text: "你想听什么？我陪你坐一会。" }, { delta: 12, fulfilled: true });
  expect(rainView(s).seat?.progress.ready).toBe(true);
  rainStep(s, { op: "finish" });
  expect(() => rainStep(s, { op: "finish" })).toThrow();
});
it("同预算同客人，契书改变自留金额，教习加成不会超过总价", () => {
  const s = start("hall");
  rainStep(s, { op: "join" });
  rainStep(s, { op: "host" }, {}, () => 0.45);
  const card = s.sheets[rainView(s).seat!.name];
  card.rain.budget = 500;
  card.rain.aversion = "争吵";
  rainStep(s, { op: "attend", id: "music" }, { delta: 24, fulfilled: true });
  const other = structuredClone(s);
  other.ext.brothel.members[0].contract.shareSelf = 0.4;
  other.ext.brothel.members[0].contract.shareHouse = 0.6;
  const trained = structuredClone(other);
  trained.sheets.阿青.rainCareer.skills = { service: { lv: 2 }, song: { lv: 2 } };
  const base = rainView(s).seat!.pay,
    better = rainView(other).seat!.pay,
    bonus = rainView(trained).seat!.pay;
  expect(better.gross).toEqual(base.gross);
  expect(better.income).toBeGreaterThan(base.income);
  expect(bonus.income).toBeGreaterThan(better.income);
  expect(bonus.income).toBeLessThanOrEqual(bonus.gross);
  for (const state of [s, other, trained]) {
    const expected = rainView(state).seat!.pay;
    rainStep(state, { op: "finish" });
    expect(rainView(state).receipt.income).toBe(expected.income);
    expect(state.ext.economy.wallet.amount).toBe(500 + expected.income);
  }
});
it("暗巷不承认虚构访客或别处人物", () => {
  const s = start("alley");
  for (const name of ["灰衣客", "白蘅"])
    expect(() => worldStep(s, { op: "qinglou_together", name, id: name })).toThrow();
  expect(worldStep(s, { op: "qinglou_visitors" })).toContain("铁牛");
});
it("退信不会把内容透露给无法收信的人", () => {
  const s = start();
  worldStep(s, { op: "postLetter", name: "柳眠", text: "旧事" });
  s.sheets.柳眠.dead = true;
  worldStep(s, { op: "rest" });
  worldStep(s, { op: "checkLetter" });
  expect(worldView(s).letter.status).toBe("returned");
  expect(s.ext.npcEvents.at(-1).knownBy).not.toContain("柳眠");
});
it("日常接待自由交谈即可收席，空席与重复结账均不发钱",()=>{
  const s=start("hall");
  rainStep(s,{op:"join"});
  rainStep(s,{op:"host"},{},()=>0.41);
  expect(()=>rainStep(s,{op:"finish"})).toThrow();
  expect(s.ext.economy.wallet.amount).toBe(500);
  rainStep(s,{op:"talk",text:"今夜雨声正好，坐下来听一会儿。"}, {delta:0,fulfilled:false});
  const {seat}=rainView(s);
  expect(seat?.progress.ready).toBe(true);
  const expected=seat!.pay.income;
  rainStep(s,{op:"finish"});
  expect(s.ext.economy.wallet.amount).toBe(500+expected);
  expect(()=>rainStep(s,{op:"finish"})).toThrow();
  expect(s.ext.economy.wallet.amount).toBe(500+expected);
});
