import { expect, it } from "vitest";
import { originate, tell } from "./tidings-network";
import { identity } from "./field-life";
import { promotableRumors, normalizeRumors } from "./world-rumor";
import { start, conversation, reply, act, view, catchUp, type Context } from "./field-story";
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
it("地点、人物和计划来自新稿，公开视图不含意图与未到场的物品", () => {
  const { s, c } = scenario();
  const v = JSON.stringify(view(s, c));
  expect(v).not.toMatch(/不肯告人|流云香囊|废井|树屋|peer|goal|plan|rumor/);
  expect(() => act(s, c, "p1")).toThrow();
  expect(c.items).toHaveLength(0);
  expect(c.sheets).toEqual({});
});
it("不插手照样有归属，同一轮重读不推进", () => {
  const { s, c } = scenario();
  c.round = 7;
  catchUp(s, c);
  expect(c.items.filter((x) => x.name === "鱼纹玉笛")).toHaveLength(1);
  const before = JSON.stringify(s);
  catchUp(s, c);
  expect(JSON.stringify(s)).toBe(before);
});
it("玩家先拿到时对手不会复制，失去实物后不能继续操作", () => {
  const { s, c } = scenario();
  act(s, c, "take0");
  expect(c.items.find((x) => x.name === "鱼纹玉笛")?.owner).toBe(c.me);
  c.round = 6;
  catchUp(s, c);
  expect(c.items.filter((x) => x.name === "鱼纹玉笛")).toHaveLength(1);
  c.items = [];
  catchUp(s, c);
  expect(view(s, c).actions.some((x) => x.id === "study0")).toBe(false);
});
// 到花阁只见到白蘅。先有到她手里的公开口信，才有可转述的内容。
function passToLoft(s:ReturnType<typeof start>, c:Context, claim=s.w.things[0].clue!) {
  const actor=identity(s,0);
  const word=originate(c,{actor,voice:s.w.people[0].name,claim,open:true,city:s.region,place:s.w.places[0].name,
    target:{kind:"goods",id:s.id+".0",name:s.w.things[0].name}});
  tell(c,word,actor,"白蘅",{kind:"relay"});
}
it("听雨楼按楼层隔开情报，重复的传言不发实物", () => {
  const { s, c } = scenario();
  expect(() => act(s, c, "loft")).toThrow();
  act(s, c, "hall");
  expect(c.ext.brothel?.room).toBe("hall");
  act(s, c, "loft");
  expect(view(s,c).actions.some(a=>a.id==="hear")).toBe(false);
  passToLoft(s,c);
  act(s, c, "hear");
  expect(c.ext.worldIntel?.[0]).toMatchObject({ source: "白蘅", verdict: "unverified" });
  expect(c.ext.itemRumors?.[0]?.stage).toBe("whisper");
  expect(c.items.every((x) => x.owner !== c.me)).toBe(true);
  expect(view(s, c).sites.some((x) => x.id === "p2")).toBe(false);
  expect(c.ext.itemRumors![0].sceneLinked).toBe(true);
});
it("允许同名旅人，拒绝冒用玩家、重复物件、伪造动作与越区取物", () => {
  const { s, c, w } = scenario();
  expect(() => act(s, c, "take1")).toThrow();
  expect(() => act(s, c, "bogus")).toThrow();
  w.people[0].name = w.people[1].name;
  expect(start(JSON.stringify(w), c, "test").actors).toHaveLength(3);
  w.people[0].name = c.me;
  expect(() => start(JSON.stringify(w), c, "test")).toThrow();
  w.people[0].name = "长歌";
  w.things[0].name = w.things[1].name;
  expect(() => start(JSON.stringify(w), c, "test")).toThrow();
});
it("多人转述也不会从旧传闻机制多发一件", () => {
  const { s, c } = scenario();
  act(s, c, "hall");
  act(s, c, "loft");
  passToLoft(s,c);
  act(s, c, "hear");
  const list = normalizeRumors([{ ...c.ext.itemRumors![0], mentions: 5, saidBy: ["白蘅", "九娘"] }]);
  expect(promotableRumors(list)).toEqual([]);
});
it("外部听雨楼的花阁和离楼状态同步，不能在厅里冒领楼上消息", () => {
  const { s, c } = scenario();
  act(s, c, "hall");
  expect(() => act(s, c, "hear")).toThrow();
  c.ext.brothel!.room = "loft";
  catchUp(s, c);
  expect(view(s, c).site).toBe("loft");
  passToLoft(s,c);
  act(s, c, "hear", "r0");
  c.ext.brothel!.entered = false;
  catchUp(s, c);
  expect(view(s, c).site).toBe("p0");
});
it("对话能劝退争夺者，也不能凭空赠出一件别人的东西", () => {
  const { s, c } = scenario();
  reply(s, c, "n0", "别去", '{"reply":"好。","intent":"stop"}');
  expect(s.actors[0].done).toBe(true);
  reply(s, c, "n0", "东西呢", JSON.stringify({ reply: "嗯。", intent: "offer1" }));
  expect(c.items.some((x) => x.owner === c.me)).toBe(false);
  expect(view(s, c).log.some((x) => x.line === "别去")).toBe(true);
});
it("加工必须先研究并身在工序地点，装备生效，转交后卸下", () => {
  const { c, w } = scenario();
  w.things[0].effect = "guard";
  w.things[0].work = 0;
  const s = start(JSON.stringify(w), c, "study");
  act(s, c, "take0");
  expect(() => act(s, c, "work0")).toThrow();
  act(s, c, "study0");
  act(s, c, "work0");
  act(s, c, "use0");
  expect(c.items[0]).toMatchObject({ equipped: true, effect: { def: 1 } });
  act(s, c, "give0", "n0");
  expect(c.items[0]).toMatchObject({ owner: "field:study:n0", equipped: false });
});

it("出售按真实钱包结算，重复购买不能扣两笔", () => {
  const { c, w } = scenario();
  w.people[0].plan = "sell";
  w.people[0].at = 0;
  w.people[1].goal = 1;
  const s = start(JSON.stringify(w), c, "trade");
  c.items.push({
    owner: c.me,
    name: "银两",
    quantity: 20,
    category: "currency",
    source: "盘缠",
    acquiredRound: 1,
  });
  c.round = 6;
  catchUp(s, c);
  act(s, c, "buy0", "n0");
  expect(c.items.find((x) => x.name === "银两")?.quantity).toBe(12);
  expect(() => act(s, c, "buy0", "n0")).toThrow();
  expect(c.items.filter((x) => x.name === w.things[0].name)).toHaveLength(1);
});
it("持有人能主动交给别人，转述来自已经发生的事", () => {
  const { c, w } = scenario();
  w.people[0].plan = "give";
  w.people[1].goal = 1;
  const s = start(JSON.stringify(w), c, "gift");
  c.round = 8;
  catchUp(s, c);
  // 收件人途中去了另一处。两人会合前，归属不可提前转移。
  expect(c.items.find((x) => x.name === "鱼纹玉笛")?.owner).toBe("field:gift:n0");
  c.round = 9;
  catchUp(s, c);
  expect(c.items.filter((x) => x.name === "鱼纹玉笛").map((x) => x.owner)).toEqual(["field:gift:n1"]);
  act(s, c, "hall");
  act(s, c, "loft");
  expect(()=>act(s,c,"hear")).toThrow();
  passToLoft(s,c,s.objects[0].trail.at(-1)!);
  act(s, c, "hear");
  expect(()=>act(s,c,"hear")).toThrow();
  expect(view(s, c).intel[0].claim).toContain("交给了兰若");
});
import { addField, project, travel, local, advanceOthers, type Book, divideSites } from "./field-district";
it("满五个后只在周边出现，回访、读档、异地行动独立，隐藏地点不能猜", () => {
  const { c, w } = scenario(),
    b: Book = { rev: 0, areas: [] };
  for (const prefix of ["东", "南", "西", "北", "中"]) {
    const d = structuredClone(w);
    for (const x of [...d.people, ...d.places, ...d.things]) x.name = prefix + x.name;
    addField(b, c, JSON.stringify(d), prefix);
  }
  const a = local(b, c)!;
  expect(project(b, c)!.sites).toHaveLength(5);
  expect(() => travel(a, c, "s0p1")).toThrow();
  c.ext.places = { current: "", known: a.fields.map(f => f.w.places[1].name), visits: {} };
  const v = project(b, c)!;
  const { main, near } = divideSites(v.sites);
  expect(main).toHaveLength(5);
  expect(near).toHaveLength(5);
  expect(main.some((x) => x.id === v.site)).toBe(true);
  expect(JSON.stringify(v)).not.toContain("废井");
  expect(() => travel(a, c, "s0p2")).toThrow();
  expect(() => travel(a, c, "p1")).toThrow();
  const tick = a.fields[0].tick;
  advanceOthers(a, c);
  expect(a.fields[0].tick).toBe(tick + 1);
  travel(a, c, "s0p1");
  expect(project(b, c)?.location.name).toBe("东树屋");
  travel(a, c, v.site);
  expect(project(JSON.parse(JSON.stringify(b)), c)?.site).toBe(v.site);
  c.ext.places = { current: "青州城" } as typeof c.ext.places;
  expect(project(b, c)).toBeNull();
  delete c.ext.places;
  expect(project(b, c)?.site).toBe(v.site);
  expect(() => addField(b, c, JSON.stringify(a.fields[0].w), "再来")).toThrow();
});
it("五个刚好，第六个进入周边，按先后保留", () => {
  expect(divideSites([1, 2, 3, 4, 5]).near).toEqual([]);
  expect(divideSites([1, 2, 3, 4, 5, 6])).toEqual({ main: [1, 2, 3, 4, 5], near: [6] });
});
import { visibleFieldItems } from "./field-inventory";
import { witness } from "./field-story";
it("目击与异地分开，不能因名称、同位置编号或同名双坊物品猜出异地物件", () => {
  const { s, c } = scenario();
  const book: Book = { rev: 1, areas: [{ key: "落石镇", fields: [s], active: 0, order: [] }] };
  const held = {
    sceneKey: s.id + ".1",
    name: "流云香囊",
    category: "equipment",
    owner: "field:test:n1",
    quantity: 1,
    source: "废井",
    acquiredRound: 1,
  };
  const workshop = {
    ...held,
    sceneKey: undefined,
    source: "绣坊",
    craft: { id: "wf:3" },
  } as unknown as Context["items"][number];
  const o = s.objects[1];
  o.owner = "field:test:n1";
  o.at = 1;
  const raw = [held, workshop];
  expect(visibleFieldItems(raw, c.me, book)).toEqual([workshop]);
  expect(visibleFieldItems([{ ...held, owner: c.me }], c.me, null)).toMatchObject([
    { name: "流云香囊", source: "" },
  ]);
  s.site = "p1";
  witness(s, c);
  s.site = "p0";
  expect(visibleFieldItems(raw, c.me, book)[0].source).toBe("");
  expect(held.source).toBe("废井");
  expect(visibleFieldItems([{ ...held, owner: "闻水" }], c.me, book)).toEqual([]);
  s.discovered = true;
  expect(visibleFieldItems(raw, c.me, book)[0].source).toBe("废井");
  expect(visibleFieldItems([{ ...held, hidden: true }], c.me, book)).toEqual([]);
  expect(visibleFieldItems(raw, c.me, book, "外城")).toHaveLength(2);
  delete s.witnessed[1];
  s.site = "p1";
  expect(visibleFieldItems(raw, c.me, book, "外城")).toEqual([workshop]);
});
it("游历人物只认来源编号，不承接同名正式卡的死亡和装备", () => {
  const { c, s, w } = scenario();
  const id = view(s, c).actorList[0].actorId;
  const second = start(JSON.stringify(w), c, "next");
  expect(id).toBeTruthy();
  expect(view(second, c).actorList[0].actorId).not.toBe(id);
  c.sheets.清和 = { dead: true };
  expect(view(s, c).actorList[0].actorId).toBe(id);
  expect(view(JSON.parse(JSON.stringify(s)), c).actorList[0].actorId).toBe(id);
});
it("模糊的楼中口信不补出暗处地址", () => {
  const { s, c } = scenario();
  s.w.things[0].at = 2;
  act(s, c, "hall");
  act(s, c, "loft");
  passToLoft(s,c);
  act(s, c, "hear");
  expect(JSON.stringify(view(s, c))).not.toContain("废井");
});

function dressed() {
  const { s, c } = scenario();
  const item: Context["items"][number] = {
    name: "听雪斗篷",
    owner: c.me,
    quantity: 1,
    category: "clothing",
    acquiredRound: 1,
    source: "旧主人",
    description: "内袋藏信",
    equipped: true,
    craft: {
      id: "wf:73",
      slot: "outer",
      maker: "锦娘",
      recipe: "rd:9",
      city: "落石镇",
      day: 2,
      durability: 87,
      work: 3,
      history: ["背面刻纹"],
    },
  };
  c.items.push(item);
  Object.assign(c.sheets, {
    [c.me]: {
      attire: {
        worn: {
          outer: { name: item.name, slot: "outer", state: "worn", itemId: "wf:73" },
        },
      },
    },
  });
  return { s, c, item, prompt: () => conversation(s, c, "n0", "你看见了什么") };
}

it("现场只读在身公开穿戴，不带底账，也不向异地角色交付对话", () => {
  const { s, c, prompt } = dressed();
  const before = JSON.stringify({ s, c });
  const line = prompt();
  expect(line).toContain(JSON.stringify([{ name: "听雪斗篷", slot: "outer" }]));
  expect(line).not.toMatch(/wf:73|内袋藏信|锦娘|落石镇|背面刻纹|durability|旧主人|rd:9/);
  expect(() => conversation(s, c, "n1", "在吗")).toThrow();
  expect(JSON.stringify({ s, c })).toBe(before);
});

it.each(["同名换件", "转手旧槽残留", "隐物", "收进包里", "无衣装档"])("现场对话不承认%s", (kind) => {
  const { c, item, prompt } = dressed();
  expect(prompt()).toContain("听雪斗篷");
  if (kind === "同名换件") item.craft!.id = "wf:74";
  if (kind === "转手旧槽残留") item.owner = "清和";
  if (kind === "隐物") item.hidden = true;
  if (kind === "收进包里") item.equipped = false;
  if (kind === "无衣装档") c.sheets = {};
  expect(prompt()).not.toMatch(/听雪斗篷|眼前穿戴/);
});

it("现场只知亲见和自己研究过的物件，藏匿与远处未知物不进提示", () => {
  const { s, prompt } = dressed();
  expect(prompt()).toContain("鱼纹玉笛");
  expect(prompt()).not.toContain("流云香囊");
  s.objects[0].hidden = true;
  expect(prompt()).not.toMatch(/鱼纹玉笛|流云香囊/);
  s.objects[1].studied.push("field:test:n0");
  expect(prompt()).toContain("流云香囊");
  expect(prompt()).not.toContain("鱼纹玉笛");
});

it("猜中未知物编号也不能改追，亲自研究过则可以", () => {
  for (const known of [false, true]) {
    const { s, c } = scenario();
    if (known) s.objects[1].studied.push("field:test:n0");
    reply(s, c, "n0", "另寻一件", JSON.stringify({ reply: "容我想想。", intent: "seek1" }));
    expect(s.w.people[0].goal).toBe(known ? 1 : 0);
  }
});
