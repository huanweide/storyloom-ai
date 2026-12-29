import { expect, it } from "vitest";
import { addField, project, type Book } from "./field-district";
import { start, view, reply, act, conversation, type Context } from "./field-story";
import { visitActors, advanceLives, ensureLives, visitConversation, visitReply } from "./field-life";
import { tickMarket } from "./workshop-market";
import type { Shop } from "./workshop";

function scenario() {
  const c: Context = {
    me: "行客",
    round: 1,
    items: [],
    ext: { causality: [], goals: [], declaredFacts: [] },
    sheets: {},
  };
  const w = {
    title: "野渡",
    places: ["长汀", "树屋", "废井"].map((name, i) => ({
      name,
      art: ["river", "house", "ruins"][i],
      intro: "远山罩着薄雾。",
    })),
    people: ["清和", "兰若", "闻水"].map((name, i) => ({
      name,
      role: "乐师",
      voice: "带着北方口音",
      look: "穿一袭青衫",
      want: "不肯告人的旧债",
      age: 28,
      gender: "男",
      at: i === 0 ? 0 : 1,
      goal: i === 2 ? 1 : 0,
      plan: i === 1 ? "hide" : "study",
      peer: (i + 1) % 3,
      rumor: "有人说" + name + "在捞旧物。",
    })),
    things: ["鱼纹玉笛", "流云香囊"].map((name, i) => ({
      name,
      look: "背面一枚旧印",
      at: i,
      work: 1,
      method: "拂去灰尘",
      skill: "听风",
      effect: "trace",
      change: "玉面泛光",
      clue: "船工说在水中看见了" + name + "。",
    })),
  };
  const s = start(JSON.stringify(w), c, "test");
  return { s, c, w };
}
function world() {
  const { c, w } = scenario();
  const book: Book = { rev: 0, areas: [] };
  Object.assign(c.sheets, {
    清和: { name: "清和", money: 777, dead: true },
    锦娘: { name: "锦娘", location: "落石镇", money: 3 },
  });
  const shop: Shop = {
    city: "落石镇",
    kind: "cloth",
    keeper: "锦娘",
    day: 1,
    stock: { 净布: 3, 泉水: 3 },
    orders: [],
    ready: 1,
    news: "",
  };
  const wb = (c.ext.workshops = { revision: 1, shops: [shop], skill: {}, city: "落石镇", serial: 0 });
  Object.assign(c.ext, {
    clock: { day: 2, period: 0 },
    economy: { wallet: { currency: "银两", amount: 99 } },
  });
  tickMarket(c, wb, shop, 1, 2);
  const a = addField(book, c, JSON.stringify(w), "east");
  const t = structuredClone(w);
  for (const x of [...t.places, ...t.things]) x.name = "西" + x.name;
  addField(book, c, JSON.stringify(t), "west");
  ensureLives(book, c);
  const f = a.fields[0],
    l = f.actors[0].life!;
  for (const b of a.fields)
    for (const actor of b.actors) {
      actor.done = true;
      actor.life!.plan = "stay";
    }
  l.plan = "cloth";
  l.next = 1;
  const step = () => {
    for (const b of a.fields) b.tick++;
    advanceLives(book, c);
  };
  return { book, c, a, f, l, step, shop };
}
it("同名正式卡、异地同名和本人分开，真实货架、实付和穿戴，离店后再会", () => {
  const { book, c, a, f, l, step, shop } = world();
  const id = l.id;
  expect(new Set(a.fields.map((f) => f.actors[0].life!.id)).size).toBe(2);
  expect(view(f, c).actorList[0].actorId).toBe(id);
  step();
  expect(view(f, c).actorList.some((p) => p.actorId === id)).toBe(false);
  expect(visitActors(book, c, { city: "落石镇", shop: "cloth" })[0].actorId).toBe(id);
  expect(visitActors(book, c, { city: "外城", shop: "cloth" })).toHaveLength(0);
  const balance = l.cash;
  step();
  const receipt = shop.market!.receipts[0];
  expect(receipt.buyerId).toBe(id);
  expect(l.cash).toBe(balance - receipt.price);
  expect(c.items.find((x) => x.owner === "锦娘" && x.category === "currency")?.quantity).toBe(
    3 + receipt.price,
  );
  expect(c.items.filter((x) => x.craft?.id === receipt.id)).toMatchObject([{ owner: id, equipped: true }]);
  expect(shop.market!.onShelf).toEqual([]);
  expect(c.sheets.清和).toEqual({ name: "清和", money: 777, dead: true });
  expect(Object.keys(c.sheets)).not.toContain(id);
  for (let n = 0; n < 6 && !project(book, c)!.actorList.some((p) => p.actorId === id); n++) step();
  const b: Book = JSON.parse(JSON.stringify(book));
  ensureLives(b, c);
  advanceLives(b, c);
  const v = project(b, c)!;
  expect(v.actorList.filter((x) => x.name === "清和")).toHaveLength(2);
  const visitor = v.actorList.find((x) => x.actorId === id)!;
  expect(visitor.look).toContain("听雪斗篷");
  expect(v.actorList.find((x) => x.actorId !== id && x.name === "清和")!.look).not.toContain("听雪斗篷");
  expect(shop.market!.receipts).toHaveLength(1);
  expect(visitConversation(b, c, id, "你是谁")).toContain("听雪斗篷");
  visitReply(b, c, id, "还记得柳叶吗", JSON.stringify({ reply: "记得。", intent: "none" }));
  expect(visitConversation(b, c, id, "再问")).toContain("柳叶");
  expect(() => visitConversation(b, c, "field:fake:n0", "问话")).toThrow();
});
it.each(["穷", "缺货", "停业", "异地"])("不凭空成交 %s", (mode) => {
  const { c, l, step, shop } = world();
  if (mode === "穷") l.cash = 0;
  if (mode === "缺货") shop.market!.onShelf = [];
  if (mode === "停业") c.sheets.锦娘.dead = true;
  if (mode === "异地") shop.city = "北州城";
  step();
  step();
  expect(shop.market!.receipts).toHaveLength(0);
  expect(c.items.some((x) => x.owner === l.id)).toBe(false);
});
it("旧档首次迁移不认同名档案，读档不重置盘缠，重复时钟不推进", () => {
  const { book, c, f } = world();
  delete f.actors[0].life;
  ensureLives(book, c);
  expect(f.actors[0].life!.id).toBe("field:east:n0");
  f.actors[0].life!.cash = 0;
  const before = JSON.stringify(book);
  ensureLives(book, c);
  advanceLives(book, c);
  expect(JSON.stringify(book)).toBe(before);
});

it.each(["异主重号", "错误归属", "损坏", "已转手", "未穿"])("异地名牒与对话同样拒绝%s", (mode) => {
  const { book, c, l, step } = world();
  step();
  step();
  const item = c.items.find((x) => x.owner === l.id && x.craft)!;
  expect(item.equipped).toBe(true);
  if (mode === "异主重号")
    c.items.push({ ...structuredClone(item), owner: "另一个人", residentId: "field:west:n0" });
  if (mode === "错误归属") item.residentId = "field:west:n0";
  if (mode === "损坏") item.damaged = true;
  if (mode === "已转手") item.owner = "清和";
  if (mode === "未穿") item.equipped = false;
  step();
  step();
  step();
  expect(project(book, c)!.actorList.find((x) => x.actorId === l.id)!.look).not.toContain(item.name);
  expect(visitConversation(book, c, l.id, "有什么衣裳")).not.toContain(item.name);
});
it("同一货架只有一次交割，重回店里也不会再买同款", () => {
  const { c, l, a, shop, step } = world();
  const competitor = a.fields[1].actors[0].life!;
  competitor.plan = "cloth";
  competitor.next = 1;
  const funds = competitor.cash;
  step();
  step();
  expect(shop.market!.receipts.map((r) => r.buyerId)).toEqual([l.id]);
  expect(competitor.cash).toBe(funds);
  const item = c.items.find((x) => x.owner === l.id && x.craft)!;
  const clone = structuredClone(item);
  clone.craft!.id = "wf:90";
  clone.owner = shop.keeper;
  clone.equipped = false;
  delete clone.residentId;
  c.items.push(clone);
  shop.market!.onShelf.push(clone.craft!.id);
  competitor.stop = undefined;
  competitor.plan = "stay";
  for (let i = 0; i < 26; i++) step();
  expect(shop.market!.receipts.map((r) => r.buyerId)).toEqual([l.id]);
});

it("换穿新作保留旧实物，重新打开仍只看得到在身一件", () => {
  const { book, c, l, shop, step } = world();
  step();
  step();
  const first = c.items.find((x) => x.craft && x.owner === l.id)!;
  const item = structuredClone(first);
  item.craft!.recipe = "rd:2";
  item.craft!.id = "wf:2";
  item.name = "藏青短袍";
  item.owner = shop.keeper;
  item.equipped = false;
  delete item.residentId;
  shop.research = {
    recipes: [
      {
        kind: "cloth",
        id: "rd:2",
        name: item.name,
        needs: ["净布", "泉水"],
        days: 1,
        fee: 15,
        slot: "outer",
        atk: 0,
        def: 4,
        method: "袖口收窄",
        purpose: "便于渡河",
        client: "渡工",
        day: 2,
        sold: 0,
        author: shop.keeper,
      },
    ],
  };
  c.items.push(item);
  shop.market!.onShelf.push(item.craft!.id);
  for (let i = 0; i < 22 && shop.market!.receipts.length === 1; i++) step();
  expect(shop.market!.receipts).toHaveLength(2);
  expect(c.items.filter((x) => x.owner === l.id && x.craft).map((x) => [x.name, x.equipped])).toEqual([
    ["听雪斗篷", false],
    ["藏青短袍", true],
  ]);
  const current = visitActors(JSON.parse(JSON.stringify(book)), c, { city: "落石镇", shop: "cloth" });
  expect(current[0].look).toContain(item.name);
  expect(current[0].look).not.toContain(first.name);
});
it("跨城前往有货的店，原城不可见，离开再回同一人", () => {
  const { book, c, f, l, step, shop } = world();
  const a = book.areas[0];
  const west = a.fields.pop()!;
  a.active = 0;
  book.areas.push({ active: 0, key: "西陵城", fields: [west], order: ["s0p0"] });
  shop.city = "西陵城";
  c.items.find((x) => x.craft)!.craft!.city = "西陵城";
  Object.assign(c.sheets.锦娘, { location: "西陵城" });
  step();
  step();
  expect(l.stop).toEqual({ city: "西陵城", shop: "cloth" });
  expect(shop.market!.receipts[0].buyerId).toBe(l.id);
  expect(visitActors(book, c, l.stop!)).toEqual([]);
  expect(view(f, c).actorList.some((p) => p.actorId === l.id)).toBe(false);
  c.ext.places = { current: "西陵城" } as typeof c.ext.places;
  expect(visitActors(book, c, l.stop!)[0].actorId).toBe(l.id);
  step();
  step();
  step();
  expect(project(book, c)!.actorList.some((x) => x.actorId === l.id)).toBe(true);
  for (let n = 0; n < 5; n++) step();
  expect(project(book, c)!.actorList.some((x) => x.actorId === l.id)).toBe(false);
  c.ext.places = { current: "落石镇" } as typeof c.ext.places;
  expect(view(f, c).actorList.find((x) => x.actorId === l.id)?.look).toContain("听雪斗篷");
});

it("同场同名只把礼物和谈话交给所选人物", () => {
  const { w, c } = scenario();
  w.people[1].name = w.people[0].name;
  w.people[1].at = 0;
  for (const p of w.people) Object.assign(p, { pace: 4 });
  const f = start(JSON.stringify(w), c, "twins");
  const b: Book = { rev: 0, areas: [{ active: 0, fields: [f], key: "落石镇", order: [] }] };
  ensureLives(b, c);
  act(f, c, "take0");
  act(f, c, "give0", "n1");
  expect(c.items[0].owner).toBe("field:twins:n1");
  reply(f, c, "n1", "告知竹筏暗号", JSON.stringify({ reply: "我记下了。", intent: "none" }));
  expect(conversation(f, c, "n1", "再说")).toContain("竹筏暗号");
  expect(conversation(f, c, "n0", "再说")).not.toContain("竹筏暗号");
});
