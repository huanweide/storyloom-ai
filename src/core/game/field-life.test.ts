import { expect, it } from "vitest";
import { addField, project, type Book } from "./field-district";
import { start, view, reply, act, conversation, type Context } from "./field-story";
import { visitActors, advanceLives, ensureLives, visitConversation, visitReply } from "./field-life";
import { visibleFieldItems } from "./field-inventory";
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
function world(wear?: Record<string, string>) {
  const { c, w } = scenario();
  if (wear) Object.assign(w.people[0], { wear, look: "束发，眉梢有痣" });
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
  expect(current[0].loadout.bag).toEqual([{ name: first.name }]);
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

it("亲手看过再转交，对方可以撒谎。异地重逢仍保留两种来源且不出底账", () => {
  const { book, c, f, l, step } = world();
  const actor = () => view(f, c).actorList.find((a) => a.actorId === l.id)!;
  f.actors[0].done = false;
  f.actors[0].next = 30;
  act(f, c, "take0");
  act(f, c, "study0");
  act(f, c, "give0", "n0");
  const it = c.items.find((x) => x.sceneKey === "east.0")!;
  it.description = "暗中夹了银票";
  it.price = 782;
  expect(actor().loadout?.bag).toEqual([{ name: "鱼纹玉笛", seen: "背面一枚旧印" }]);
  reply(f, c, "n0", "鱼纹玉笛是什么来历？", JSON.stringify({ intent: "none", reply: "祖传的，从未刻字。" }));
  const facts = actor().loadout!;
  expect(facts.bag[0]).toMatchObject({ name: "鱼纹玉笛", seen: "背面一枚旧印", claim: "祖传的，从未刻字。" });
  expect(JSON.stringify(facts)).not.toMatch(/暗中夹了银票|782|wf:|east|情报|effect/);
  f.actors[0].done = true;
  step();
  step();
  step();
  step();
  step();
  const guest = project(book, c)!.actorList.find((p) => p.actorId === l.id)!;
  expect(guest.loadout?.bag).toEqual(facts.bag);
  expect(guest.loadout?.gear).toContainEqual({ slot: "outer", name: "听雪斗篷" });
  expect(guest.loadout?.bag.map((x) => x.name)).not.toContain("听雪斗篷");
  it.hidden = true;
  expect(JSON.stringify(project(book, c)!.actorList.map((p) => p.loadout))).not.toContain("鱼纹玉笛");
});
it("未经细看的行囊只给名称，离题回复不能冒充证据", () => {
  const { f, c, l } = world();
  f.actors[0].done = false;
  f.actors[0].next = 30;
  act(f, c, "take0");
  act(f, c, "give0", "n0");
  reply(f, c, "n0", "在吗", JSON.stringify({ reply: "在看渡口。", intent: "none" }));
  expect(view(f, c).actorList.find((a) => a.actorId === l.id)?.loadout?.bag).toEqual([{ name: "鱼纹玉笛" }]);
});

it("打听得到的是对方说法，通用物品接口也不附带他人实物介绍", () => {
  const { book, c, f, l, a } = world();
  a.active = a.fields.indexOf(f);
  f.actors[0].done = false;
  f.actors[0].next = 30;
  act(f, c, "take0");
  act(f, c, "give0", "n0");
  const it = c.items.find((x) => x.sceneKey === "east.0")!;
  Object.assign(it, { description: "底有夹层", price: 789, effect: { atk: 99 } });
  act(f, c, "ask0", "n0");
  const bag = view(f, c).actorList.find((x) => x.actorId === l.id)?.loadout?.bag;
  expect(bag).toEqual([{ name: it.name, claim: f.objects[0].trail.at(-1) || f.w.things[0].look }]);
  const visible = visibleFieldItems(c.items, c.me, book).find((x) => x.name === it.name);
  expect(visible).toBeDefined();
  expect(JSON.stringify(visible)).not.toMatch(/底有夹层|price|description|effect|sceneKey/);
  expect(it.description).toBe("底有夹层");
});
it("同名两件实物不会互借口述，异主重号也不能在背包露出", () => {
  const { c, f, l } = world();
  f.actors[0].done = false;
  f.actors[0].next = 30;
  act(f, c, "take0");
  act(f, c, "give0", "n0");
  const it = c.items.find((x) => x.sceneKey === "east.0")!;
  const get = () => view(f, c).actorList.find((x) => x.actorId === l.id)?.loadout?.bag;
  c.items.push({ ...it, sceneKey: undefined, residentId: l.id });
  reply(f, c, "n0", "这件「鱼纹玉笛」有什么来历？", JSON.stringify({ reply: "白捡的。" }));
  expect(get()).toEqual([{ name: it.name }, { name: it.name }]);
  c.items.pop();
  c.items.push({ ...it, owner: "异主" });
  expect(get()).toEqual([]);
});

it("新人物初见有真实衣装槽，换装后遮住原上衣，手持仍在，旧档不凭外貌猜装备", () => {
  const { book, c, f, l, step } = world({
    top: "竹青衫",
    held: "乌木刀",
    accessory: "鱼纹玉笛",
    bottom: "wf:伪造",
    underwear: "里衣",
  });
  const pack = view(f, c).actorList.find((x) => x.actorId === l.id)?.loadout;
  expect(pack?.gear).toEqual(
    expect.arrayContaining([
      { name: "竹青衫", slot: "top" },
      { name: "乌木刀", slot: "held" },
    ]),
  );
  expect(pack?.gear).toHaveLength(2);
  expect(l.sheet.attire?.worn.held?.name).toBe("乌木刀");
  expect(c.items.some((x) => x.name === "乌木刀")).toBe(false);
  step();
  step();
  const guest = visitActors(book, c, { shop: "cloth", city: "落石镇" })[0];
  expect(guest.loadout.gear.map((x) => x.name).sort()).toEqual(["乌木刀", "听雪斗篷"].sort());
  expect(guest.look).not.toContain("竹青衫");
  expect(guest.loadout.bag).toEqual([]);
  const old = world();
  expect(view(old.f, old.c).actorList[0].loadout?.gear).toEqual([]);
});

import {originate as startReport, heard as heardFromSource, knownWords} from "./tidings-network";
for (const setting of ["初见", "进店重逢"] as const) {
  it(setting+"问随身物时保留说法，不能替他说出未开口的事情，单独打听可得公开消息", () => {
    const {book,c,f,l,step}=world();
    f.actors[0].done=false;f.actors[0].next=30;
    act(f,c,"take0");act(f,c,"study0");act(f,c,"give0","n0");
    const ticker=()=>f.actors[0].life!.memory;
    if(setting==="进店重逢"){
      f.actors[0].done=true;
      for(let i=0;i<6&&!visitActors(book,c,{city:"落石镇",shop:"cloth"}).some(x=>x.actorId===l.id);i++)step();
      c.ext.townVisit={...c.ext.townVisit,venue:"merchant-street",room:"cloth"} as typeof c.ext.townVisit;
    }
    const news=startReport(c,{actor:l.id,claim:"西桥茶铺正缺新茶。",city:"落石镇",place:"渡口",open:true});
    const own=c.items.find(v=>v.sceneKey==="east.0")!;
    const where=own.owner;
    const ask=(q:string,a:string) => {
      const data=JSON.stringify({reply:a,intent:"none"});
      if(setting==="初见")reply(f,c,"n0",q,data);
      else visitReply(book,c,l.id,q,data,"cloth");
    };
    const question="我想知道「鱼纹玉笛」的来历。";
    const response="没什么来历，刚在街上捡的。";
    const before=ticker().length;
    ask(question,response);
    expect(ticker().length).toBe(Math.min(8,before+1));
    expect(ticker().at(-1)).toEqual({you:question,said:response});
    expect(l.claims?.find(x=>x.key==="scene:east.0")?.quote).toBe(response);
    expect(heardFromSource(news,c.me)).toBe(false);
    expect(knownWords(c,c.me)).not.toContain(news.claim);
    expect(own.owner).toBe(where);
    ask("还有什么见闻？","另有一件事。");
    expect(ticker().at(-1)?.said).toContain(news.claim);
    expect(heardFromSource(news,c.me)).toBe(true);
    expect(l.claims?.find(x=>x.key==="scene:east.0")?.quote).toBe(response);
    expect(own.owner).toBe(where);
  });
}


