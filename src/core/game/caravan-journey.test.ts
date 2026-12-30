import { expect, it } from "vitest";
import { barterView, barterDeal } from "./caravan-trade";
import { addField, project, type Book } from "./field-district";
import { advanceLives, ensureLives, visitActors } from "./field-life";
import { act, view, type Context } from "./field-story";
import { mergeExtensions, parseExtensions } from "./session-extensions";
import { readCurrencyAmount, syncWalletToCurrencyItem } from "./unified-inventory";
import { balance, sellToResident } from "./workshop-market";
import { workshopLocal } from "./workshop-presence";
import { visibleWorkshopOutfit } from "./workshop-visible";
import { launchMerchants } from "./caravan-road";
import { advanceWorkshops } from "./workshop-story";

const currency = "银两";
const keeper = "陆青砚";

function landscape(side: "东" | "西", trader: boolean) {
  const east = side === "东";
  return JSON.stringify({
    title: side + "岸",
    places: ["渡口", "茶棚", "石窟"].map((n, i) => ({
      name: side + n, art: ["river", "house", "ruins"][i], intro: "水面有风。"
    })),
    people: ["清和", "兰若", "闻水"].map((name, i) => ({
      name, age: 31, gender: "男", look: "靴上沾着碎石。", voice: "说话细声细气。",
      role: i ? "乐师" : east ? trader ? "行商" : "书生" : "镖师",
      want: i ? "等人回来" : !east ? "想买一副铠甲护身" : trader ? "贩运铠甲到西渡口出售" : "为自己置办一件护甲",
      at: i ? 1 : 0, goal: i ? 1 : 0, plan: "study", after: east && !i ? "sword" : "stay",
      peer: (i + 1) % 3, pace: 4,
    })),
    things: ["苇叶哨", "竹枝灯"].map((n, i) => ({
      name: side + n, look: "柄上有细纹", at: i, work: 1, method: "抹去尘土",
      skill: "辨声", effect: i ? "guard" : "trace", change: "纹路可辨",
    })),
  });
}

// 第四天取真实在架的自研原件。测试不指定配方、编号、售价或穿戴记录。
function begin(trader = true) {
  const c: Context = {
    me: "行客", round: 3, sheets: {}, items: [],
    ext: { causality: [], goals: [], declaredFacts: [] },
  };
  Object.assign(c.ext, {
    places: { current: "落石镇" }, clock: { day: 1, period: 0 },
    economy: { wallet: { currency, amount: 420 } },
    townVisit: { venue: "merchant-street", room: "sword", city: {
      people: { 裴九: { needs: { risk: 89, fatigue: 5 }, stage: 2 } },
    } },
  });
  Object.assign(c.sheets, {
    [c.me]: { name: c.me, money: 420 },
    [keeper]: {
      name: keeper, role: "铸剑师", location: "落石镇", money: 50,
      knowledge: ["淬火", "叠锻", "铰接"], skills: ["千锤百炼", "铸甲"], craftSkill: 88,
    },
    裴九: { name: "裴九", role: "巡街护卫", location: "落石镇", money: 120 },
    清和: { name: "清和", role: "掌柜", location: "西陵城", money: 777 },
  });
  c.items = syncWalletToCurrencyItem(c.items, c.me, currency, 420, c.round);
  advanceWorkshops(c, true);
  c.ext.clock!.day = 4;
  advanceWorkshops(c, false);
  delete c.ext.townVisit;
  const shop = c.ext.workshops!.shops.find(s => s.kind === "sword")!;
  const recipe = shop.research!.recipes.find(r => r.slot === "armor")!;
  expect(recipe).toMatchObject({ author: keeper, origin: "artisan", client: "裴九" });
  const original = c.items.find(i => i.craft?.recipe === recipe.id)!;
  const id = original.craft!.id;
  expect(shop.market!.onShelf).toContain(id);
  expect(original).toMatchObject({ owner: keeper, quantity: 1, craft: { slot: "armor", maker: keeper } });

  const b: Book = { rev: 0, areas: [] };
  addField(b, c, landscape("东", trader), "east");
  const area = addField(b, c, landscape("西", trader), "west");
  ensureLives(b, c);
  for (const f of area.fields) for (const actor of f.actors) actor.done = true;
  const seller = area.fields[0].actors[0].life!, buyer = area.fields[1].actors[0].life!;
  seller.cash = 240;
  buyer.cash = 300;
  expect(seller.id).not.toBe(buyer.id);
  return { b, c, id, name: original.name, recipe: recipe.id, price: original.price! };
}

type Journey = ReturnType<typeof begin>;
function tick({ b, c }: Journey, steps: number) {
  for (let n = 0; n < steps; n++) {
    for (const f of b.areas[0].fields) f.tick++;
    advanceLives(b, c);
  }
}
function inspect({ b, c, id, name, recipe }: Journey) {
  const [east, west] = b.areas[0].fields;
  const seller = east.actors[0].life!, buyer = west.actors[0].life!;
  const items = c.items.filter(i => i.craft?.id === id || i.name === name);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ name, quantity: 1, craft: { id, recipe, maker: keeper } });
  const coins = readCurrencyAmount(c.items, c.me, currency);
  expect(c.ext.economy!.wallet.amount).toBe(coins);
  const smith = balance(c, keeper, currency)!;
  expect(balance(c, "清和", currency)).toBe(777);
  expect(c.sheets).not.toHaveProperty(seller.id);
  expect(c.sheets).not.toHaveProperty(buyer.id);
  const total = coins + smith + seller.cash + buyer.cash;
  return { east, west, seller, buyer, item: items[0], smith, coins, total };
}
function arrive(x: Journey) {
  const before = inspect(x);
  tick(x, 2);
  const inShop = inspect(x);
  expect(inShop.seller.cash).toBe(240 - x.price);
  expect(inShop.smith).toBe(before.smith + x.price);
  expect(inShop.total).toBe(before.total);
  const shop = x.c.ext.workshops!.shops.find(s => s.kind === "sword")!;
  expect(shop.market!.receipts.filter(r => r.id === x.id)).toEqual([
    expect.objectContaining({ buyerId: inShop.seller.id, price: x.price }),
  ]);
  expect(shop.market!.onShelf).not.toContain(x.id);
  tick(x, 3);
  const visit = inspect(x);
  expect(visit.seller.stop).toEqual({ city: "落石镇", field: "west", at: 0 });
  expect(visit.item).toMatchObject({ owner: visit.seller.id, residentId: visit.seller.id, equipped: true });
  expect(visit.seller.sheet.attire?.worn.armor?.itemId).toBe(x.id);
  expect(visit.buyer.cash).toBe(300);
  expect(visit.total).toBe(before.total);
  return visit;
}
function reload(x: Journey) {
  const next: Journey = JSON.parse(JSON.stringify(x));
  delete next.c.paidKeepers;
  next.c.ext = parseExtensions(mergeExtensions({}, next.c.ext));
  ensureLives(next.b, next.c);
  advanceLives(next.b, next.c);
  return next;
}

function expectReleased(seller: ReturnType<typeof inspect>["seller"], id: string) {
  const outfit = seller.sheet.attire;
  expect(outfit?.worn.armor).toBeUndefined();
  expect(outfit?.offIds?.armor).not.toBe(id);
  expect(outfit?.pieces?.some(p => p.itemId === id) ?? false).toBe(false);
}

it("行商自主携甲过渡，西岸同名镖师接手换穿，商人返乡后读档不再交割", () => {
  const x = begin();
  x.b.areas[0].active = 0;
  const atPier = arrive(x);
  const stop = { city: "落石镇", field: "west", at: 0 };
  expect(visitActors(x.b, x.c, stop).find(a => a.actorId === atPier.seller.id)?.look).toContain(x.name);
  const cashBefore = atPier.seller.cash;
  const sameTick = inspect(reload(x));
  expect(sameTick.item.owner).toBe(atPier.seller.id);
  expect(sameTick.seller.cash).toBe(cashBefore);
  tick(x, 2);
  const sold = inspect(x);
  expect(sold.item).toMatchObject({ owner: sold.buyer.id, residentId: sold.buyer.id, equipped: true });
  expect(sold.buyer.cash).toBeGreaterThanOrEqual(0);
  expect(sold.buyer.cash).toBeLessThan(300);
  expect(sold.seller.cash - cashBefore).toBe(300 - sold.buyer.cash);
  expect(sold.smith).toBe(atPier.smith);
  expect(sold.coins).toBe(atPier.coins);
  expect(sold.total).toBe(atPier.total);
  expectReleased(sold.seller, x.id);
  expect(sold.buyer.sheet.attire?.worn.armor?.itemId).toBe(x.id);
  const visitor = visitActors(x.b, x.c, stop).find(a => a.actorId === sold.seller.id);
  expect(visitor).toBeDefined();
  expect(visitor!.look).not.toContain(x.name);
  expect(view(sold.west, x.c).actorList.find(a => a.actorId === sold.buyer.id)?.look).toContain(x.name);
  const settled = [sold.seller.cash, sold.buyer.cash, sold.item.craft!.history.length];
  const saved = reload(x);
  tick(saved, 3);
  const home = reload(saved);
  const back = inspect(home);
  expect(back.seller.stop).toBeUndefined();
  expect(back.seller.visits).toBe(1);
  const returned = view(back.east, home.c).actorList.find(a => a.actorId === back.seller.id);
  expect(returned).toBeDefined();
  expect(returned!.look).not.toContain(x.name);
  expect(back.item.owner).toBe(back.buyer.id);
  expect([back.seller.cash, back.buyer.cash, back.item.craft!.history.length]).toEqual(settled);
  expect(back.total).toBe(atPier.total);
});

it("书生自用的甲衣随本人返乡，路过有买主也不自动脱卖", () => {
  const x = begin(false);
  const atPier = arrive(x);
  tick(x, 5);
  const back = inspect(x);
  expect(back.item.owner).toBe(back.seller.id);
  expect(back.seller.sheet.attire?.worn.armor?.itemId).toBe(x.id);
  expect(back.buyer.cash).toBe(300);
  expect(back.seller.cash).toBe(240 - x.price);
  expect(back.total).toBe(atPier.total);
});

it("玩家按身份向来访的清和买同号实甲，再卖给落脚处另一位清和", () => {
  const x = begin();
  const { c, b, id, name } = x;
  const { seller, buyer, coins, total } = arrive(x);
  expect(project(b, c)!.actorList.filter(a => a.name === "清和")).toHaveLength(2);
  const counter = () => barterView(b, c, "field");
  const list = counter().people.filter(p => p.name === "清和");
  const visitor = list.find(p => p.role === "行商")!;
  const guard = list.find(p => p.role === "镖师")!;
  expect(list).toHaveLength(2);
  expect(guard.key).not.toBe(visitor.key);
  const offer = visitor.sells.find(i => i.name === name)!;
  expect(offer.price).toBeGreaterThan(0);
  const start = seller.cash;
  barterDeal(b, c, "field", { op: "buy", person: visitor.key, key: offer.key });
  const bought = inspect(x);
  expect(bought.item.owner).toBe(c.me);
  expect(bought.item.residentId).toBeUndefined();
  expectReleased(bought.seller, id);
  expect(bought.seller.cash).toBe(start + offer.price);
  expect(bought.buyer.cash).toBe(300);
  expect(bought.coins).toBe(coins - offer.price);
  expect(bought.total).toBe(total);
  expect(counter().people.find(p => p.key === visitor.key)!.sells.some(i => i.name === name)).toBe(false);
  const request = counter().people.find(p => p.key === guard.key)!.buys.find(i => i.name === name)!;
  expect(request.price).toBeGreaterThan(0);
  barterDeal(b, c, "field", { op: "sell", person: guard.key, key: request.key });
  const resold = inspect(x);
  expect(resold.item).toMatchObject({ owner: buyer.id, residentId: buyer.id, craft: { id } });
  expect(resold.seller.cash).toBe(start + offer.price);
  expect(resold.buyer.cash).toBe(300 - request.price);
  expect(resold.coins).toBe(coins - offer.price + request.price);
  expect(resold.total).toBe(total);
  tick(x, 5);
  const back = inspect(reload(x));
  expect(back.seller.stop).toBeUndefined();
  expect(back.total).toBe(total);
  expect(back.item.owner).toBe(buyer.id);
  expect(back.buyer.cash).toBe(300 - request.price);
});

it.each(["重号", "隐藏"])("渡口原件%s后，双方不能凭旧报价转手，也不能自动成交", mode => {
  const x = begin();
  const { b, c, id, name } = x;
  const { seller, buyer, item, coins } = arrive(x);
  const quote = () => barterView(b, c, "field").people.find(p => p.role === "行商")!;
  const person = quote().key;
  const key = quote().sells.find(i => i.name === name)!.key;
  if (mode === "隐藏") item.hidden = true;
  else c.items.push({ ...structuredClone(item), owner: "清和", residentId: undefined, equipped: false });
  const cash = [seller.cash, buyer.cash, coins];
  expect(quote().sells.some(i => i.name === name)).toBe(false);
  expect(() => barterDeal(b, c, "field", { op: "buy", person, key })).toThrow();
  tick(x, 2);
  expect([seller.cash, buyer.cash, readCurrencyAmount(c.items, c.me, currency)]).toEqual(cash);
  expect(c.items.filter(i => i.craft?.id === id).map(i => i.owner))
    .toEqual(mode === "隐藏" ? [seller.id] : [seller.id, "清和"]);
  expect(buyer.sheet.attire?.worn.armor).toBeUndefined();
  expect(balance(c, "清和", currency)).toBe(777);
});

it("藏起护甲后，旧收购价不能自动换成第二件实物", () => {
  const x = begin();
  const { b, c, name } = x;
  const { west, buyer } = arrive(x);
  const people = () => barterView(b, c, "field").people;
  const visitor = people().find(p => p.role === "行商")!;
  const offer = visitor.sells.find(i => i.name === name)!;
  barterDeal(b, c, "field", { op: "buy", person: visitor.key, key: offer.key });
  act(west, c, "take0");
  const other = c.items.find(i => i.sceneKey === "west.0")!;
  const old = people().find(p => p.role === "镖师")!;
  const request = old.buys.find(i => i.name === name)!;
  expect(old.buys.some(i => i.name === other.name)).toBe(true);
  const { item, coins } = inspect(x);
  item.hidden = true;
  const active = people().find(p => p.role === "镖师")!;
  expect(active.buys.map(i => i.name)).toEqual([other.name]);
  expect.soft(() => barterDeal(b, c, "field", { op: "sell", person: old.key, key: request.key })).toThrow();
  expect.soft(other.owner).toBe(c.me);
  expect.soft(west.objects[0].owner).toBe(c.me);
  expect([buyer.cash, inspect(x).coins]).toEqual([300, coins]);
});

it("行商离场后，他给出的收购价不能扣同名镖师的钱", () => {
  const x = begin();
  const { b, c, name } = x;
  const { seller, buyer } = arrive(x);
  const people = () => barterView(b, c, "field").people;
  const visitor = people().find(p => p.role === "行商")!;
  const original = visitor.sells.find(i => i.name === name)!;
  barterDeal(b, c, "field", { op: "buy", person: visitor.key, key: original.key });
  const old = people().find(p => p.role === "行商")!;
  const request = old.buys.find(i => i.name === name)!;
  expect(request.price).toBeGreaterThan(0);
  tick(x, 5);
  expect(seller.stop).toBeUndefined();
  expect(people().map(p => p.role)).toEqual(["镖师"]);
  const before = [seller.cash, buyer.cash, inspect(x).coins];
  expect.soft(() => barterDeal(b, c, "field", { op: "sell", person: old.key, key: request.key })).toThrow();
  expect.soft(inspect(x).item.owner).toBe(c.me);
  expect([seller.cash, buyer.cash, inspect(x).coins]).toEqual(before);
});

const merchant = "宋鸣";
function launch() {
  const x = begin(false);
  const { b, c, id, price } = x;
  const { seller, smith } = inspect(x);
  seller.plan = "stay";
  Object.assign(c.sheets, {
    [merchant]: { name: merchant, role: "行商", location: "落石镇", money: 200 },
  });
  const shop = c.ext.workshops!.shops.find(s => s.kind === "sword")!;
  // 走居民柜台正式交割，出发时只持有陆青砚这一件新甲。
  expect(sellToResident(c, shop, id, merchant, 4)).toBeTruthy();
  expect(shop.market!.receipts.filter(r => r.id === id)).toEqual([
    expect.objectContaining({ buyer: merchant, price }),
  ]);
  expect(inspect(x).smith).toBe(smith + price);
  expect(balance(c, merchant, currency)).toBe(200 - price);
  expect(c.items.filter(i => i.owner === merchant && i.craft)).toEqual([
    expect.objectContaining({ craft: expect.objectContaining({ id }), equipped: true }),
  ]);
  expect(workshopLocal(c, shop, merchant, 4)).toBe(true);
  tick(x, 1);
  launchMerchants(b, c);
  expect(c.ext.caravan!.roads).toEqual([
    expect.objectContaining({ who: merchant, city: "落石镇", field: "west", item: id }),
  ]);
  expect(c.sheets[merchant]).toMatchObject({ away: "走商", caravanTrip: "west" });
  expect(workshopLocal(c, shop, merchant, 4)).toBe(false);
  expect(barterView(b, c, "field").people.some(p => p.name === merchant)).toBe(false);
  tick(x, 1);
  const stall = barterView(b, c, "field");
  expect(stall.place).toBe("西渡口");
  expect(stall.people.find(p => p.name === merchant)?.sells.map(i => i.name)).toEqual([x.name]);
  expect(inspect(x).buyer.cash).toBe(300);
  return x;
}

it.each([true, false])("城镇行商实购自研新甲出城，西渡口买主在场为 %s，返城读档不重复收钱", available => {
  const x = launch();
  const before = inspect(x);
  // 行商已到，买主可能恰好进了茶棚。茶棚看不见渡口的货。
  if (!available) before.west.actors[0].at = 1;
  tick(x, 1);
  const after = inspect(x);
  const receipts = x.c.ext.caravan!.trades.filter(t => t.item === x.id);
  expect(receipts).toHaveLength(available ? 1 : 0);
  const paid = available ? receipts[0].price : 0;
  if (available) {
    expect(paid).toBeGreaterThan(0);
    expect(receipts[0]).toMatchObject({ from: merchant, to: after.buyer.id, place: "西渡口", currency });
    expect(after.item).toMatchObject({ owner: after.buyer.id, residentId: after.buyer.id, equipped: true });
    expect(after.buyer.sheet.attire?.worn.armor?.itemId).toBe(x.id);
    expect(visibleWorkshopOutfit({ ...x.c, me: merchant })).toEqual([]);
  } else {
    expect(after.item).toMatchObject({ owner: merchant, equipped: true });
    expect(after.buyer.sheet.attire?.worn.armor).toBeUndefined();
  }
  const expected = 200 - x.price + paid;
  expect(balance(x.c, merchant, currency)).toBe(expected);
  expect(after.buyer.cash).toBe(300 - paid);
  expect(after.total + expected).toBe(before.total + 200 - x.price);
  const resumed = reload(x);
  tick(resumed, 3);
  const home = reload(resumed);
  const { b, c } = home;
  const back = inspect(home);
  expect(c.ext.caravan!.roads).toHaveLength(0);
  expect(c.sheets[merchant]).not.toHaveProperty("away");
  expect(c.sheets[merchant]).not.toHaveProperty("caravanTrip");
  expect(workshopLocal(c, c.ext.workshops!.shops.find(s => s.kind === "sword")!, merchant, 4)).toBe(true);
  expect(barterView(b, c, "field").people.some(p => p.name === merchant)).toBe(false);
  expect(c.ext.caravan!.trades.filter(t => t.item === x.id)).toEqual(receipts);
  expect(back.item.owner).toBe(available ? back.buyer.id : merchant);
  expect(visibleWorkshopOutfit({ ...c, me: merchant }).map(i => i.name)).toEqual(available ? [] : [x.name]);
  expect(balance(c, merchant, currency)).toBe(expected);
  expect(back.buyer.cash).toBe(300 - paid);
  expect(back.total).toBe(after.total);
});
