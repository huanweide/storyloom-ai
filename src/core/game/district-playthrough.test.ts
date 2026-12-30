import { describe, expect, it } from "vitest";
import { acceptHandover, emptyCourtyardState } from "./courtyard";
import { listDistrictBuildings } from "./district";
import {palaceCast} from "./palace";
import { MANOR_RESIDENTS } from "./manor-estate";
import { emptyJusticeState,normalizeJustice,openCase } from "./justice";
import { parseExtensions, mergeExtensions } from "./session-extensions";
import { roomBook } from "./town-rooms";
import { doorsFor, townDestination, visitAction, visitView, walkTo } from "./town-visit";

const me = "程照";
const open = listDistrictBuildings().filter(b => b.status === "open");
const routes = Object.entries(roomBook).flatMap(([code, room]) =>
  room.deals.map((deal, i) => ({ code, id: "local-" + i, deal, label: deal.label })),
);
type Route = (typeof routes)[number];

// 只取现有玩家能点到的门，物资从空背包开始逐站获得。每次操作都走存档编码再重读。
function play(period = 1, amount = 200, extra = {}, justice?: unknown) {
  const sheets = { [me]: { age: 30 }, ...extra };
  let ext = parseExtensions({
    clock: { day: 7, period, clockVersion: 2 },
    economy: { wallet: { amount, currency: "灵石" } },
    courtyard: acceptHandover(emptyCourtyardState(), 1, me),
    ...(justice ? { justice: normalizeJustice(justice) } : {}),
  });
  const view = () => visitView(ext, me, sheets);
  const money = () => ext.economy!.wallet.amount;
  const bag = (): Record<string, number> => ext.townBag || {};
  function act(op: string, args = {}, roll = .99) {
    const result = visitAction(ext, me, sheets, { op, ...args }, 1, roll);
    ext = parseExtensions(JSON.parse(JSON.stringify(mergeExtensions(ext, result.patch))));
    return result.msg;
  }
  function move(sentence: string) {
    const dest = townDestination(sentence, ext.townVisit);
    if (!dest) throw Error("无法识别路径 " + sentence);
    ext = parseExtensions(JSON.parse(JSON.stringify(walkTo(ext, dest))));
    return view();
  }
  function enter(venue: string, room = "", zone = "") {
    const before = view();
    act("enter", { venue, room, zone });
    const after = view();
    expect([after.clock, after.v.step]).toEqual([before.clock, before.v.step]);
    // 此处从街上进入，样本均为便衣。返回承明门与首次入城分开断言。
    const outer = venue === "palace" && before.v.venue !== "palace" && !room && !justice;
    const landing = venue === "justice" && !room ? "duty" : outer ? "court" : room;
    expect([after.v.venue, after.v.room, after.v.zone]).toEqual([venue, landing, zone]);
    return after;
  }
  function travel(code: string) {
    const [group, door] = code.split("/");
    if (open.some(b => b.id === group)) return enter(group, door);
    const parent = open.find(b => doorsFor(b.id).some(d => d.id === group));
    if (!parent) throw Error("未找到门牌所属街道 " + code);
    return enter(parent.id, group, door);
  }
  function prepare(item: string, previous: string[] = []) {
    if (bag()[item]) return;
    if (previous.includes(item)) throw Error("材料循环依赖 " + [...previous, item].join(" → "));
    const producers = routes.filter(r => r.deal.give === item);
    const source = producers.find(r => !r.deal.take && !r.deal.cash) || producers.find(r => !r.deal.take) || producers[0];
    if (!source) throw Error("缺少材料来源 " + item);
    if (source.deal.take) prepare(source.deal.take, [...previous, item]);
    const v = travel(source.code);
    const choice = v.choices.find(c => c.label === source.label);
    if (!choice) throw Error(v.place + " 无法取到 " + item);
    act(choice.id, { target: choice.target });
    expect(bag()[item], source.label).toBe(1);
  }
  function check(route: Route, miss = false) {
    const { code, deal, label } = route;
    if (deal.take) prepare(deal.take);
    const start = travel(code);
    expect(start.site?.code).toBe(code);
    const choice = start.choices.find(c => c.label === label);
    if (!choice) throw Error(start.place + " 缺少 " + label);
    const coins = money(), items = { ...bag() };
    if (deal.take) delete items[deal.take];
    if (deal.give && !miss) items[deal.give] = 1;
    const msg = act(choice.id, { target: choice.target }, miss ? 0 : .99);
    const end = view();
    const stamp = code + ":" + choice.id;
    expect(end.site?.progress.total).toBe(roomBook[code].deals.length);
    expect(end.site?.progress.done).toBe(start.site!.progress.done + (miss ? 0 : 1));
    expect(end.v.practiced.filter(id => id === stamp)).toHaveLength(miss ? 0 : 1);
    const ticks = start.v.step + (deal.cost || 1);
    expect([end.clock.period, end.v.step]).toEqual([start.clock.period + Math.floor(ticks / 3), ticks % 3]);
    expect(end.v.revision).toBe(start.v.revision + 1);
    expect(end.v.last).toBe(msg);
    expect(msg).toContain(miss ? deal.miss! : label);
    expect(end.v.trail.at(-1)).toContain(start.place);
    expect(end.v.hot).toBe(Math.max(0, start.v.hot + (miss ? 0 : deal.heat || 0)));
    expect(money()).toBe(coins + (miss ? 0 : deal.cash || 0));
    expect(bag()).toEqual(items);
    if (deal.take || deal.give && !miss) {
      expect(() => act(choice.id, { target: choice.target })).toThrow();
      expect(bag()).toEqual(items);
      expect(view().v.revision).toBe(end.v.revision);
    } else {
      // 彩棋这类可重试的差事，输了先不记，随后取胜才算首次完成。
      act(choice.id, { target: choice.target });
      expect(view().site?.progress.done).toBe(start.site!.progress.done + 1);
      expect(view().v.practiced.filter(id => id === stamp)).toHaveLength(1);
    }
  }
  return { act, move, enter, travel, view, check, prepare, money, bag, cases: () => normalizeJustice(ext.justice).cases };
}

// 以正文和场景共同调用的落点为准。玩家可说出地点，也可从营业中的店里走到另一个柜台。
const publicDoors = open.filter(b => !["courtyard", "manor", "palace"].includes(b.id)).flatMap(b =>
  doorsFor(b.id).map(d => ({ venue: b.id, room: d.id, building: b.name, door: d.name })),
);
const interiorDoors = publicDoors.flatMap(d =>
  doorsFor(d.venue, d.room)
    .filter(z => Object.hasOwn(roomBook, d.room + "/" + z.id))
    .map(z => {
      const [name, detail] = z.name.split(" · ");
      return { ...d, zone: z.id, section: name === d.door ? detail : name };
    }),
);
function walk(sentence: string, period = 1, from = { venue: "market", room: "board", zone: "" }) {
  const dest = townDestination(sentence, from);
  const next = walkTo({ clock: { day: 7, period, clockVersion: 2 }, townVisit: from }, dest);
  const saved = parseExtensions(JSON.parse(JSON.stringify(next)));
  return visitView(saved, me, { [me]: { age: 30 } });
}

describe("正文自由行走与门牌落点", () => {
  it.each(publicDoors)("$building · $door 直达具体门牌，客房和民居停在门外", ({ venue, room, building, door }) => {
    for (const join of ["", "的"]) {
      const input = "我走到" + building + join + door;
      const x = walk(input, 1, venue === "market" ? { venue: "workshop", room: "bench", zone: "" } : undefined);
      expect([x.v.venue, x.v.room, x.v.zone], input).toEqual([venue, room, ""]);
      if (venue === "homes" || venue === "inn" && ["plum", "bamboo", "rain"].includes(room))
        expect(x.entry.outside, input).toBe(true);
    }
  });
  it.each(interiorDoors)("$door · $section 门牌、入店换区、打烊后只到门口", ({ building, door, section, venue, room, zone }) => {
    const short = "我走到" + door + "的" + section;
    const full = "我走到" + building + door + section;
    for (const input of [short, full]) {
      const x = walk(input);
      expect([x.v.venue, x.v.room, x.v.zone], input).toEqual([venue, room, zone]);
      expect(x.site?.code, input).toBe(room + "/" + zone);
    }
    const other = interiorDoors.find(d => d.room === room && d.zone !== zone)!;
    const inside = walk(short, 1, { venue, room, zone: other.zone });
    expect(inside.site?.code, short).toBe(room + "/" + zone);
    const local = walk("我走到" + section, 1, { venue, room, zone: other.zone });
    expect(local.site?.code, section).toBe(room + "/" + zone);
    const closed = walk(short, venue === "blackmarket" ? 0 : 5);
    expect([closed.v.venue, closed.v.room, closed.v.zone]).toEqual([venue, room, ""]);
    expect(closed.entry.outside).toBe(true);
    expect(closed.site).toBeNull();
    expect(closed.choices).toHaveLength(0);
  });
  it("说到门前不入内，问路、转述、否定均不移动，裴宅书房不能从街头直达", () => {
    const door = walk("我走到回春堂百子柜门前");
    expect([door.v.venue, door.v.room, door.v.zone]).toEqual(["merchant-street", "shop", ""]);
    expect(door.entry.outside).toBe(true);
    for (const input of ["我听他说“我去巡守卫所公堂”", "我不去栖云酒楼柜房", "我去商业街回春堂百子柜怎么走？"])
      expect(townDestination(input, {}), input).toBeUndefined();
    const manor = walk("我走到裴宅的书房");
    expect(manor.v.room).toBe("");
    expect(manor.entry.outside).toBe(true);
  });
});

describe("夜行物资与巡守", () => {
  it("无本事不能赌重锁，实购工具后可试两次，换街回来不重置，次日再开", () => {
    const g = play();
    g.enter("manor");
    expect(() => g.act("sneak", {}, .99)).toThrow("重锁");
    expect(g.view().entry.remaining).toBe(2);
    g.prepare("撬锁工具");
    g.prepare("夜路图");
    g.act("night");
    g.enter("manor");
    for (const remaining of [1, 0]) {
      const msg = g.act("sneak", {}, 0);
      expect(msg).toContain("道具 3");
      expect(g.view().entry.remaining).toBe(remaining);
      expect(g.view().entry.outside).toBe(true);
      g.enter("market");
      g.enter("manor");
      expect(g.view().entry.remaining).toBe(remaining);
    }
    const before = g.view();
    expect(() => g.act("sneak", {}, .99)).toThrow();
    expect(g.view().v).toEqual(before.v);
    g.act("dawn");
    expect(g.view().entry.remaining).toBe(2);
    expect(g.view().watch.noise).toBe(0);
    g.act("sneak", {}, .99);
    expect(g.view().entry.infiltrated).toBe(true);
    expect(g.enter("manor", "hall").entry.infiltrated).toBe(true);
  });
  it.each(["showPapers", "runWatch", "giveUp"])("当班人拦路 · %s 结果随存档保留，蒙面与目击时间一致", op => {
    const g = play(1, 200, { 沈巡使: { age: 32 } }, { career: { seats: { patrol_runner: "沈巡使" } } });
    g.prepare("面具");
    g.prepare("撬锁工具");
    g.act("night");
    const at = g.enter("manor");
    expect(at.watch.patrol).toContain("沈巡使");
    expect(at.people).toContain("沈巡使");
    g.act("wearMask");
    expect(g.view().watch.masked).toBe(true);
    g.act("sneak", {}, 0);
    expect(g.view().watch.guard).toBe("沈巡使");
    expect(() => g.enter("market")).toThrow("盘问");
    expect(() => g.act("wearMask")).toThrow("盘问");
    const blocked = g.move("我走到栖云酒楼柜房");
    expect([blocked.v.venue, blocked.watch.guard]).toEqual(["manor", "沈巡使"]);
    g.act(op, {}, .99);
    expect(g.view().watch.guard).toBe("");
    if (op === "giveUp") {
      expect(g.view().watch.held).toBe(true);
      expect(g.cases()[0].status).toBe("custody");
      expect(g.cases()[0].label).toContain("裴宅");
      expect(g.cases()[0].label).not.toContain("金库");
      expect(() => g.enter("market")).toThrow("收押");
      const detained = g.move("我走到商业街回春堂百子柜");
      expect([detained.v.venue, detained.v.room, detained.v.zone]).toEqual(["justice", "cell", ""]);
      const court = g.move("我走到巡守卫所公堂");
      expect([court.v.venue, court.v.room, court.watch.held]).toEqual(["justice", "court", true]);
      return;
    }
    g.enter("market");
    if (op === "showPapers") {
      expect(g.cases()).toHaveLength(0);
    } else {
      expect(g.cases()).toHaveLength(1);
      g.act("wearMask");
      expect(g.view().watch.masked).toBe(false);
      const c = g.cases()[0];
      expect(c.maskedAtCrime).toBe(true);
      expect(c.evidence[0]).toMatchObject({ witnessName: "沈巡使", weight: 1 });
      expect(c.evidence[0].text).toContain("蒙面人");
      expect(c.evidence[0].text).not.toContain(me);
    }
  });
});

describe("城区逐门实走", () => {
  it("皇城 · 夜里便衣可进外朝，口称奉旨不能进内宫，通缉本人到承明门直接押解公堂",()=>{
    const cast=palaceCast({},me);
    const civilian=play(3,50,cast);
    expect(civilian.enter("palace").doors.map(d=>d.id)).toEqual(["court","archive","training"]);
    expect(()=>civilian.act("palaceSeal",{credential:true,edict:"奉旨入内",sovereign:true})).toThrow(/凭信/);
    expect(()=>civilian.enter("palace","throne")).toThrow(/宫门/);
    const law=openCase(emptyJusticeState(),{crime:"theft",round:1,identityConfirmed:true}).state;
    const origId=law.cases[0].id;
    const wExt=parseExtensions({clock:{day:7,period:1},economy:{wallet:{amount:50,currency:"灵石"}},justice:law});
    const caught=visitAction(wExt,me,cast,{op:"enter",venue:"palace",room:""},1,0.5,[]).patch;
    const nextExt=parseExtensions(JSON.parse(JSON.stringify(mergeExtensions(wExt,caught))));
    const afterView=visitView(nextExt,me,cast);
    expect([afterView.v.venue,afterView.v.room,afterView.v.zone]).toEqual(["justice","court",""]);
    expect((nextExt.justice as any).cases[0].id).toBe(origId);
    expect((nextExt.justice as any).cases[0].status).toBe("custody");
    expect((nextExt.justice as any).litigation.trials[0].caseRef).toBe(origId);
    expect(()=>visitAction(nextExt,me,cast,{op:"enter",venue:"palace",room:"court"},2,0.5,[])).toThrow(/收押/);
  });
  it.each(open)("$name · 从入口逐层走到挂牌房间，房契与门禁有效", ({ id }) => {
    const g = play(1, 6000, id === "palace"?{...palaceCast({[me]:{title:"天子"}},me),[me]:{title:"天子",age:38}}:id === "manor"
      ? Object.fromEntries(MANOR_RESIDENTS.map(n => [n.name, { dead: true }])) : {});
    g.enter(id);
    if(id==="palace"){
      expect(g.view().doors.map(d=>d.id)).toEqual(["court","archive","training"]);
      expect(()=>g.enter(id,"garden")).toThrow(/宫门/);
      expect(()=>g.enter(id,"throne")).toThrow(/宫门/);
      g.act("palaceSeal");
    }
    if (id === "manor") {
      expect(g.view().doors).toHaveLength(0);
      expect(() => g.enter(id, "library")).toThrow();
      g.act("deedBuy");
    }
    const doors = g.view().doors;
    expect(doors.map(d => d.id).sort()).toEqual(doorsFor(id).map(d => d.id).sort());
    for (const door of doors) {
      const room = g.enter(id, door.id);
      expect(room.place).toContain(door.name);
      for (const zone of room.zones) {
        const inside = g.enter(id, door.id, zone.id);
        expect(inside.place).toContain(zone.name);
        expect(inside.site?.code).toBe(door.id + "/" + zone.id);
      }
    }
  });
  it.each(routes)("$code · $label · 取料、结算、读档、防重复交付", route => {
    play().check(route);
  });
  it.each(routes.filter(r => r.deal.risk))("$code · $label · 落败仍记时，物资不返还且没有收入", route => {
    play().check(route, true);
  });
  it.each(routes.filter(r => r.deal.take))("$code · $label · 空背包既不显示交付也无法强行结算", route => {
    const g = play();
    const at = g.travel(route.code);
    expect(at.choices.some(c => c.id === route.id)).toBe(false);
    expect(() => g.act(route.id)).toThrow();
    expect([g.bag(), g.money(), g.view().v]).toEqual([{}, 200, at.v]);
  });
  it.each(routes.filter(r => (r.deal.cash || 0) < 0))("$code · $label · 钱不够不会扣物、扣时或改警觉", route => {
    const g = play(1, 0);
    const before = g.travel(route.code);
    expect(() => g.act(route.id)).toThrow();
    expect(g.money()).toBe(0);
    expect(g.bag()).toEqual({});
    expect(g.view().v).toEqual(before.v);
  });
  it("夜里柜房落闩，手里的失物只能按已打烊指路，不能误导去领赏", () => {
    const g = play(2);
    g.prepare("未开密匣");
    if (g.view().clock.period !== 5) g.act("night");
    const at = g.travel("black/door");
    const link = at.site?.links.find(l => l.code === "inn/coffer" && l.item === "未开密匣");
    expect(link).toBeDefined();
    const dest = g.enter(link!.venue, link!.room, link!.zone);
    expect(dest.closed).toBe(true);
    expect(link!.shut).toBe(dest.closed);
  });
});


// 跟随屏幕上的指路，检查背包前后两个状态。指路上标明缺料的，只能到门，暂时不能交货。
describe("指路与房间行动一致", () => {
  it.each([0, 5])("第 %i 时段 · 逐门检查营业、闭店禁办与跨店指路", period => {
    const g = play(period);
    const shuts = (code: string) => {
      const group = code.split("/")[0];
      return period === 0
        ? ["black", "slave", "blackmarket", "erotic-shop"].includes(group)
        : ["shop", "sword", "merchant", "cloth", "tea", "workshop", "arena"].includes(group) || code === "inn/coffer";
    };
    for (const code of Object.keys(roomBook)) {
      const [group, door] = code.split("/");
      const parent = open.find(b => doorsFor(b.id).some(d => d.id === group));
      if (parent && shuts(code)) {
        const outside = g.enter(parent.id, group);
        expect(outside.closed, code).toBe(true);
        expect(() => g.enter(parent.id, group, door), code).toThrow("门已落锁");
      } else {
        const room = g.travel(code);
        expect(room.closed, code).toBe(shuts(code));
        for (const link of room.site?.links || [])
          expect(link.shut, code + " → " + link.code).toBe(shuts(link.code));
      }
      if (shuts(code)) {
        expect(g.view().site, code).toBeNull();
        expect(() => g.act("local-0"), code).toThrow();
      } else {
        expect(g.view().site?.code, code).toBe(code);
      }
    }
    expect([g.money(), g.bag(), g.view().v.step]).toEqual([200, {}, 0]);
  });
  it.each(Object.keys(roomBook))("%s · 空手与取物后都能抵达所指地点", code => {
    const g = play();
    const visitLinks = () => {
      const origin = g.travel(code);
      const links = origin.site!.links;
      for (const link of links) {
        const context = [code, link.item, link.code, link.label].join(" → ");
        expect(link.held, context).toBe((g.bag()[link.item] || 0) > 0);
        const next = g.enter(link.venue, link.room, link.zone);
        expect(link.shut, context).toBe(next.closed);
        expect(next.site?.code, context).toBe(link.code);
        const ready = next.choices.some(c =>
          link.label === "带上它去守擂" ? c.id === "local-0" : c.label === link.label);
        expect(ready, context).toBe(!link.need);
      }
    };
    visitLinks();
    // 每种产物各走一次，跨房间走完后保留结果，重新回到起点查看交货提示。
    for (const deal of roomBook[code].deals) {
      if (!deal.give || g.bag()[deal.give]) continue;
      if (deal.take) g.prepare(deal.take);
      const at = g.travel(code);
      const action = at.choices.find(c => c.label === deal.label);
      if (!action) throw Error(at.place + " 无法执行 " + deal.label);
      g.act(action.id);
      visitLinks();
    }
  });
});

describe("跨区差事和长期结果", () => {
  it("柜房存款不占行动，包房过夜后房权清空，次晨仍能照账取款", () => {
    const g = play(2);
    g.enter("inn", "coffer");
    g.act("bankPut", { amount: 30 });
    expect([g.money(), g.view().vault?.demand, g.view().v.step]).toEqual([170, 30, 0]);
    g.enter("inn", "lobby");
    g.act("buyKit");
    g.act("night");
    g.enter("inn", "coffer");
    expect(() => g.act("bankTake", { amount: 30 })).toThrow();
    g.enter("inn", "rain");
    expect(() => g.act("sleepInn")).toThrow();
    g.act("rent");
    expect(g.money()).toBe(128);
    expect(g.view().entry.paid).toBe(true);
    expect(() => g.act("rent")).toThrow();
    g.act("sleepInn");
    expect([g.view().v.room, g.view().clock.day, g.view().clock.period]).toEqual(["lobby", 8, 0]);
    expect(g.enter("inn", "rain").entry.paid).toBe(false);
    g.enter("inn", "coffer");
    g.act("bankTake", { amount: 30 });
    expect(g.money()).toBe(158);
    expect(g.view().v.night.kit).toBe(1);
    expect(() => g.act("bankTake", { amount: 30 })).toThrow();
  });
  it.each(["止血膏", "净布", ""])("真实备药包扎（%s）按药材算差价，不占门牌差事进度", medicine => {
    const g = play(1, 200, { [me]: { age: 30, status: { hp: 73 } } });
    if (medicine) g.prepare(medicine);
    const before = g.money();
    const start = g.travel("arena/clinic");
    const treatment = start.choices.find(c => c.id === "dress" && c.target === me);
    expect(treatment).toBeDefined();
    expect(() => g.act("dress", { target: "外人" })).toThrow();
    g.act("dress", { target: me });
    expect(g.money()).toBe(before - (medicine === "止血膏" ? 0 : medicine === "净布" ? 3 : 6));
    expect(g.bag()).toEqual({});
    expect(g.view().site?.progress.done).toBe(start.site?.progress.done);
    expect(g.view().v.practiced).toEqual(start.v.practiced);
  });
  it("同一份空包存档跨日办完全部门牌差事，重读后每处都满进度", () => {
    const g = play();
    const done = new Set<string>();
    const key = (route: Route) => route.code + ":" + route.id;
    let balance = g.money();
    const run = (route: Route, previous: string[] = []) => {
      if (previous.includes(key(route))) throw Error("差事无法衔接 " + previous.join(" → "));
      const { code, deal, label, id } = route;
      const chain = [...previous, key(route)];
      // 同一物件有多个来源。先到下家交掉手里的，空出位置再取下一件。
      if (deal.give && g.bag()[deal.give]) {
        const handoff = routes.find(r => r.deal.take === deal.give && !r.deal.give)
          || routes.find(r => r.deal.take === deal.give)
          || (deal.give === "护腕" && routes.find(r => r.deal.give === "守擂印"));
        if (!handoff) throw Error(deal.give + " 无法腾出行囊");
        run(handoff, chain);
      }
      if (deal.give === "守擂帖" && g.bag()["守擂印"])
        run(routes.find(r => r.deal.take === "守擂印")!, chain);
      if (deal.take && !g.bag()[deal.take]) {
        const source = routes.find(r => r.deal.give === deal.take && !r.deal.take)
          || routes.find(r => r.deal.give === deal.take);
        if (!source) throw Error(deal.take + " 无处可取");
        run(source, chain);
      }
      const now = g.view().clock.period;
      if (now === 3) g.act("dawn");
      if (g.view().clock.period === 0) g.act("wait");
      const at = g.travel(code);
      const action = at.choices.find(c => c.label === label);
      if (!action) throw Error(at.place + " 无法执行 " + label);
      expect(action.id).toBe(id);
      g.act(action.id);
      done.add(key(route));
      balance += deal.cash || 0;
      expect(g.money(), label).toBe(balance);
      expect(g.view().v.practiced.length, label).toBe(done.size);
    };
    for (const route of routes) if (!done.has(key(route))) run(route);
    expect(g.view().clock.day).toBeGreaterThan(7);
    g.act("dawn");
    g.act("wait");
    expect([...g.view().v.practiced].sort()).toEqual(routes.map(key).sort());
    for (const [code, room] of Object.entries(roomBook)) {
      const progress = g.travel(code).site!.progress;
      expect(progress.done, code).toBe(room.deals.length);
      expect(progress.caption, code).toContain("都办过了");
    }
  });
  it("值房揭榜、茶客传话、交回口信，另一处不能再领，隔日重复只算初次进度", () => {
    const g = play();
    for (const lap of [1, 2]) {
      g.prepare("茶客口信");
      const at = g.travel("justice/duty");
      const deliver = at.choices.find(c => c.label === "悄悄递给书吏，请他留意");
      expect(deliver).toBeDefined();
      g.act(deliver!.id);
      expect(g.money()).toBe(200 + 6 * lap);
      expect(g.bag()).toEqual({});
      expect(g.view().site?.progress.done).toBe(2);
      expect(g.view().v.practiced).toHaveLength(3);
      expect(g.travel("market/watch").choices.some(c => c.label.includes("报上茶客口信"))).toBe(false);
      g.act("dawn");
    }
  });
  it("公堂领供状、集市对巡更簿、值房核销，一路读档仍能交付", () => {
    const g = play();
    g.prepare("巡更校记");
    expect(g.bag()).toEqual({ 巡更校记: 1 });
    const receipt = g.enter("justice").choices.find(c => c.label === "交回校记，领勘误钱");
    expect(receipt).toBeDefined();
    g.act(receipt!.id);
    expect(g.money()).toBe(214);
    expect(g.bag()).toEqual({});
    g.act("dawn");
    for (const code of ["justice/court", "market/watch", "justice/duty"])
      expect(g.travel(code).site?.progress.done).toBe(1);
  });
  it.each(["copy", "letter"])("庭院西厢 · %s 查账与留信两条线均能修好屋顶，木料不重复扣", path => {
    const g = play(0);
    g.enter("courtyard", "west");
    g.act(path);
    expect(() => g.act(path === "copy" ? "letter" : "copy")).toThrow();
    if (path === "copy") {
      g.enter("market", "tea");
      g.act("verify");
      expect(() => g.act("verify")).toThrow();
      g.enter("merchant-street", "merchant");
      g.act("freight");
      expect(() => g.act("freight")).toThrow();
    } else {
      g.enter("courtyard", "east");
      g.act("reply");
      g.enter("workshop", "bench");
      expect(() => g.act("fix")).toThrow();
      g.enter("merchant-street", "merchant");
      g.act("wood");
    }
    const wood = path === "copy" ? 2 : 1;
    expect(g.money()).toBe(path === "copy" ? 255 : 188);
    expect(g.bag()["木料"]).toBe(wood);
    const before = g.enter("workshop", "bench");
    g.act("fix");
    expect(g.view().clock.period).toBe(before.clock.period + 1);
    expect(g.view().v.step).toBe(before.v.step);
    expect(g.bag()["木料"] || 0).toBe(wood - 1);
    expect(g.view().v.supply).toBe(wood - 1);
    expect(() => g.act("fix")).toThrow();
    g.act("dawn");
    g.enter("courtyard", "west");
    expect(g.view().v.caseId).toBe("fixed");
    g.act("tea");
    expect(g.view().v.tokens).toContain("见闻·旧主手札");
  });
  it("同一见闻当天不能重复领，跨区集齐三条后只可收一次赏", () => {
    const g = play();
    for (const code of ["market/board", "tea/stall", "market/watch"]) {
      g.travel(code);
      expect(() => g.act("report")).toThrow();
      g.act("inspect");
      expect(() => g.act("inspect")).toThrow();
    }
    g.act("report");
    expect(g.money()).toBe(215);
    expect(g.view().v.tokens).toHaveLength(0);
    expect(() => g.act("report")).toThrow();
    g.act("dawn");
    expect(g.view().v.marks).toHaveLength(0);
    g.act("inspect");
    expect(g.view().v.tokens).toHaveLength(1);
  });
  it("议价不扣钱，可撤回，过时失效，成交后才能试戴与改好铜扣", () => {
    const g = play();
    g.enter("erotic-shop", "shopfront");
    g.act("offer");
    expect(g.view().v.quote).toBe(24);
    g.act("cancel");
    expect(g.view().v.step).toBe(0);
    expect(() => g.act("buy")).toThrow();
    g.act("offer");
    g.act("wait");
    expect(g.view().v.quote).toBe(0);
    expect(() => g.act("buy")).toThrow();
    expect(g.money()).toBe(200);
    g.act("offer");
    g.act("buy");
    expect(g.bag()).toEqual({ 铜扣: 1 });
    expect(g.money()).toBe(176);
    expect(() => g.act("buy")).toThrow();
    g.enter("erotic-shop", "tailor");
    expect(() => g.act("fit")).toThrow();
    g.enter("erotic-shop", "backroom");
    g.act("try");
    g.enter("erotic-shop", "tailor");
    g.act("fit");
    expect(g.bag()).toEqual({ 合身铜扣: 1 });
    expect(() => g.act("fit")).toThrow();
  });
  it("两份准备能抵消守擂风险，领取花红消耗守擂印", () => {
    const g = play(0);
    for (const item of ["护腕", "步法笔记", "守擂帖"]) g.prepare(item);
    const before = g.money();
    const arena = g.travel("arena/ring");
    expect(arena.choices.find(c => c.id === "local-0")?.hint).toContain("稳胜");
    g.act("local-0", {}, 0);
    expect(g.bag()).toEqual({ 守擂印: 1 });
    expect(g.travel("arena/wall").choices.some(c => c.id === "local-0")).toBe(false);
    g.travel("arena/box");
    g.act("local-0");
    expect(g.money()).toBe(before + 24);
    expect(g.bag()).toEqual({});
    expect(() => g.act("local-0")).toThrow();
  });
});

