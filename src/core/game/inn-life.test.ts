import { it, expect } from "vitest";
import { visitAction, visitView, visitTime, visitPrompt } from "./town-visit";
import { mergeExtensions, parseExtensions } from "./session-extensions";
function setup(day = 3, amount = 800, extra = {}) {
  let ext: Record<string, any> = {
    clock: { day, period: 1 },
    townVisit: { venue: "inn" },
    economy: { wallet: { currency: "灵石", amount } },
  };
  const sheets = { 我: {}, ...extra };
  const view = () => visitView(ext, "我", sheets);
  const act = (op: string, target = "", args = {}, roll = 0.9) => {
    const a = visitAction(ext, "我", sheets, { op, target, ...args }, 1, roll);
    ext = parseExtensions(mergeExtensions(ext, a.patch));
    return a.msg;
  };
  const enter = (room = "") => act("enter", "", { venue: "inn", room });
  return {
    view,
    act,
    enter,
    money: () => ext.economy.wallet.amount,
    ext: () => ext,
    sheets,
  };
}
it("拒酒不扣款，改请茶，同行与约会分开", () => {
  const g = setup();
  expect(g.view().people).toContain("闻澜");
  expect(g.act("toast", "闻澜")).toContain("茶");
  expect(g.money()).toBe(800);
  g.act("hostTea", "闻澜");
  expect(g.money()).toBe(794);
  g.act("assist", "闻澜");
  expect(g.view().v.inn.people.闻澜.work).toBe("help");
  expect(g.view().v.inn.people.闻澜.date).toBe(0);
  expect(visitPrompt(g.ext(), "我", g.sheets)).toContain("请茶");
});
it("越权、缺钱与缺席者不能结账", () => {
  const g = setup(3, 1, { 闻澜: { dead: true } });
  expect(g.view().people).not.toContain("闻澜");
  for (const op of ["drink", "hostTea", "toast", "assist"])
    expect(() => g.act(op, "闻澜")).toThrow();
  expect(g.money()).toBe(1);
});
it("夜访人房一致，醒来后不能继续按熟睡处理", () => {
  const g = setup(1);
  g.act("night");
  g.enter("plum");
  expect(g.view().people).not.toContain("杜闻舟");
  g.act("sneak");
  expect(g.view().sleeping).toContain("杜闻舟");
  g.act("rouse", "杜闻舟");
  expect(g.view().sleeping).not.toContain("杜闻舟");
  expect(() => g.act("steal", "杜闻舟")).toThrow();
  expect(g.view().v.inn.people.杜闻舟.trust).toBeLessThan(0);
});
it("醉意影响潜入，次晨消退", () => {
  const g = setup();
  g.act("drink");
  g.act("drink");
  expect(g.view().v.inn.wine).toBeGreaterThan(1);
  g.act("night");
  g.enter("plum");
  expect(g.view().entry.dc).toBeGreaterThan(12);
  g.act("dawn");
  expect(g.view().v.inn.wine).toBe(0);
});
it("民居换皮不换人；一夜可租多间且只付一次", () => {
  const g = setup(1);
  g.act("night");
  g.enter("plum");
  const n = g.view().entry.guest.name;
  g.act("enter", "", { venue: "homes" }, 0.95);
  g.enter("plum");
  expect(g.view().entry.guest.name).toBe(n);
  g.act("rent");
  g.enter("bamboo");
  g.act("rent");
  g.enter("plum");
  expect(g.view().entry.paid).toBe(true);
  expect(() => g.act("rent")).toThrow();
  expect(g.money()).toBe(740);
  g.act("dawn");
  expect(g.view().entry.paid).toBe(false);
});
it("约定清除之后人不消失，失约只扣一次", () => {
  const g = setup();
  g.act("hostTea", "闻澜");
  g.act("meet", "闻澜");
  g.act("dawn");
  g.act("keepDate", "闻澜");
  expect(g.view().people).toContain("闻澜");
  expect(() => g.act("keepDate", "闻澜")).toThrow();
  g.act("meet", "闻澜");
  g.act("dawn");
  g.act("dawn");
  const r = g.view().v.inn.people.闻澜;
  expect(r.date).toBe(0);
  expect(r.memory.join("")).toContain("等到散席");
  g.act("dawn");
  expect(g.view().v.inn.people.闻澜.trust).toBe(r.trust);
});
it("同一起点选代办、亲查或退出得到不同经历", () => {
  for (const op of ["delegateInn", "inspectSeal", "quitHelp"]) {
    const g = setup();
    g.act("assist", "闻澜");
    g.act(op, "闻澜");
    const r = g.view().v.inn.people.闻澜;
    if (op === "inspectSeal") {
      expect(r.practice).toBe(1);
      expect(r.work).toBe("sample");
      g.act("repay", "闻澜");
      expect(() => g.act("repay", "闻澜")).toThrow();
    } else {
      expect(r.practice).toBe(0);
      expect(r.work).toBe(op === "quitHelp" ? "quit" : "delegated");
    }
  }
});
it("连续走过120天，换房不串人，轮回之后仍有新进展，记忆有上限", () => {
  const g = setup(1, 5000);
  let total = 0,
    visits = 0;
  const names = new Set<string>(),
    goals = new Set<string>();
  for (let i = 0; i < 120; i++) {
    const t = g.view().tavern!;
    const a = t.cards.find((c) => c.room)!;
    expect(a).toBeTruthy();
    expect(t.cards.filter((c) => c.room)).toHaveLength(3);
    const name = a.name;
    names.add(name);
    goals.add(a.goal);
    g.act("hostTea", name);
    total += 6;
    g.act("assist", name);
    g.act("inspectSeal", name);
    if (g.view().v.inn.people[name].work === "sample")
      g.act("inspectSeal", name);
    g.act("repay", name);
    g.act("night");
    g.enter(a.room);
    expect(g.view().entry.guest.name).toBe(name);
    g.act("returnVisit");
    expect(g.view().people).toEqual([name]);
    const r = g.view().v.inn.people[name];
    expect(r.work).toBe("done");
    visits++;
    g.act("dawn");
    g.enter();
  }
  expect(names.size).toBe(6);
  expect(goals.size).toBeGreaterThan(6);
  expect(visits).toBe(120);
  expect(g.money()).toBe(5000 - total);
  const v = g.view().v;
  expect(v.inn.people.闻澜.jobs).toBe(20);
  expect(v.inn.people.闻澜.memory.length).toBe(8);
  expect(v.revision).toBeGreaterThan(1000);
  console.log(
    "持续测试",
    v.revision,
    "操作",
    v.day,
    "日",
    names.size,
    "人",
    goals.size,
    "目标",
    g.money(),
    "余额",
    JSON.stringify(v).length,
    "字符",
  );
}, 20000);
