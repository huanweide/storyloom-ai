import { expect, it } from "vitest";
import { bindWound, roomBook } from "./town-rooms";
import { doorsFor, visitAction, visitPrompt, visitView } from "./town-visit";
import { parseExtensions, mergeExtensions } from "./session-extensions";

const me = "我";
const sheets = {
  我: { status: { hp: 66, mood: "戒备" } },
  甲: { status: { hp: 75 } },
  乙: { dead: true, status: { hp: 8 } },
  丙: {},
};
function fixture(period = 1, amount = 100) {
  let ext: any = {
    clock: { day: 1, period, clockVersion: 2 },
    economy: { wallet: { currency: "银钱", amount } },
    partyMembers: ["甲", "乙", "丙"],
  };
  const view = () => visitView(ext, me, sheets);
  function act(op: string, fields: any = {}, roll = 0.9) {
    const { patch, msg } = visitAction(ext, me, sheets, { op, ...fields }, 1, roll);
    ext = parseExtensions(mergeExtensions(ext, patch));
    return msg;
  }
  function enter(venue: string, room: string, zone = "") {
    act("enter", { venue, room, zone });
    return view();
  }
  function doIt(label: string, roll = 0.9) {
    const choice = view().choices.find((a) => a.label === label);
    if (!choice) throw Error(view().place + " 缺少 " + label);
    return act(choice.id, { target: choice.target }, roll);
  }
  return {
    enter,
    act,
    doIt,
    view,
    get ext() {
      return ext;
    },
  };
}
it("全部普通门牌逐个从实际入口进入，行动、图名、现场稿、上下家与存档一致", () => {
  const seen = new Set<string>(),
    drafts = new Set<string>();
  for (const venue of [
    "market",
    "merchant-street",
    "blackmarket",
    "erotic-shop",
    "arena",
    "workshop",
    "inn",
    "justice",
  ]) {
    // 酒楼只有柜房挂了 roomBook（原钱庄两间并进来）；客房/大堂不走 roomBook
    for (const d of venue === "inn" ? doorsFor(venue).filter((x) => x.id === "coffer") : doorsFor(venue)) {
      const zones = doorsFor(venue, d.id);
      for (const z of zones === doorsFor(venue) ? [""] : zones.map((x) => x.id)) {
        const g = fixture();
        const v = g.enter(venue, d.id, z);
        expect(v.site, v.place).toBeTruthy();
        for (const deal of roomBook[v.site!.code].deals) {
          const sample = fixture();
          sample.enter(venue, d.id, z);
          if (deal.take) sample.ext.townBag = { [deal.take]: 1 };
          sample.doIt(deal.label);
          if (deal.give) expect(sample.ext.townBag[deal.give], deal.label).toBe(1);
          if (deal.take) expect(sample.ext.townBag[deal.take], deal.label).toBeUndefined();
          expect(sample.ext.economy.wallet.amount, deal.label).toBe(100 + (deal.cash || 0));
          expect(sample.view().v.step).toBe(deal.cost || 1);
        }
        seen.add(v.site!.code);
        drafts.add(v.site!.ask);
        expect(
          v.choices.some((x) => x.id.startsWith("local-")),
          v.place,
        ).toBe(true);
        expect(visitPrompt(g.ext, me, sheets)).toContain(v.site!.scene);
        for (const l of v.site!.links) expect(g.enter(l.venue, l.room, l.zone).site?.code).toBe(l.code);
      }
    }
  }
  expect([...seen].sort()).toEqual(Object.keys(roomBook).sort());
  expect(seen.size).toBe(40);
  expect(drafts.size).toBe(seen.size);
});
it("受保护建筑沿用原场景", () => {
  for (const venue of ["brothel", "courtyard", "dungeon", "inn", "homes", "manor"]) {
    expect(visitView({ townVisit: { venue, room: doorsFor(venue)[0].id } }, me, sheets).site).toBeNull();
  }
});
it("药铺到医棚：材料流转、消耗后不可重复交货、正文带入结算", () => {
  const g = fixture(0);
  g.enter("merchant-street", "shop", "yard");
  g.doIt("翻晒挑出可用药材");
  expect(() => g.act("local-0")).toThrow();
  g.enter("merchant-street", "shop", "cabinet");
  g.doIt("按药性配伍");
  g.enter("merchant-street", "shop", "still");
  g.doIt("收汁封盒");
  expect(g.ext.townBag).toEqual({ 止血膏: 1 });
  const next = g.view().site?.links.find((l) => l.code === "arena/clinic")!;
  g.enter(next.venue, next.room, next.zone);
  g.doIt("替伤员敷药");
  expect(g.ext.economy.wallet.amount).toBe(118);
  expect(g.ext.townBag["止血膏"]).toBeUndefined();
  expect(() => g.act("local-0")).toThrow();
  expect(visitPrompt(g.ext, me, sheets)).toContain("替伤员敷药");
});
it("包扎只给受伤的在队活人，满血不收费，不修改其他状态", () => {
  const g = fixture();
  const v = g.enter("arena", "clinic");
  expect(
    v.choices
      .filter((c) => c.id === "dress")
      .map((c) => c.target)
      .sort(),
  ).toEqual(["甲", "我"].sort());
  expect(() => g.act("dress", { target: "丙" })).toThrow();
  expect(() => g.act("dress", { target: "乙" })).toThrow();
  expect(bindWound(sheets.我, 1)?.status).toEqual({ hp: 91, mood: "戒备" });
  expect(bindWound(sheets.丙, 1)).toBeUndefined();
  g.act("dress", { target: me });
  expect(g.ext.economy.wallet.amount).toBe(94);
});
it("快攻失败不发印，收集情报与护腕可抵风险，花红仅兑一次", () => {
  const g = fixture(0);
  g.enter("arena", "wall");
  g.doIt("揭下守擂花红");
  g.enter("arena", "ring");
  expect(g.doIt("应花红，撑过一轮快攻", 0)).toContain("出界");
  g.enter("arena", "box");
  expect(() => g.act("local-0")).toThrow();
  g.enter("arena", "wall");
  g.doIt("揭下守擂花红");
  g.enter("arena", "stand");
  g.doIt("盯住下盘，记惯用脚");
  g.enter("arena", "backstage");
  g.doIt("跟教头借一副护腕");
  g.enter("arena", "ring");
  g.doIt("应花红，撑过一轮快攻", 0);
  expect(g.ext.townBag).toEqual({ 守擂印: 1 });
  g.enter("arena", "box");
  g.doIt("交印领花红");
  expect(g.ext.economy.wallet.amount).toBe(118);
  expect(() => g.act("local-0")).toThrow();
});
it("打烊、余额不足、错地点与伪造的奖励均不能穿过服务端", () => {
  const g = fixture(5);
  expect(g.enter("arena", "clinic").site).toBeNull();
  expect(() => g.act("local-2")).toThrow();
  const poor = fixture(1, 1);
  poor.enter("arena", "backstage");
  expect(() => poor.act("local-1", { cash: 10 })).toThrow();
  expect(poor.ext.townBag?.["护腕"]).toBeUndefined();
  poor.enter("arena", "wall");
  expect(() => poor.act("local-5")).toThrow();
  poor.act("local-0", { cash: 99, give: "守擂印" });
  expect(poor.ext.townBag).toEqual({ 守擂帖: 1 });
  expect(poor.ext.economy.wallet.amount).toBe(1);
});
