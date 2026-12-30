import { describe, it, expect } from "vitest";
import {
  narratedDoor,
  visitAction,
  visitView,
  walkTo,
  townDestination,
  doorsFor,
  visitTime,
} from "./town-visit";
import { parseExtensions, mergeExtensions } from "./session-extensions";
import { MANOR_RESIDENTS } from "./manor-estate";
import { nightRoll } from "./town-night";
const residents = (sh: object) =>
  Object.fromEntries(MANOR_RESIDENTS.map((c) => [c.name, { ...sh }]));
function game(extra: Record<string, any> = {}, money = 5500) {
  let ext: Record<string, any> = {
    clock: { day: 1, period: 5, clockVersion: 2 },
    economy: { wallet: { amount: money, currency: "灵石" } },
  };
  const sheets = {
    主角: { skills: ["飞檐步法"], luck: 20 },
    同伴: {},
    ...extra,
  };
  const view = () => visitView(ext, "主角", sheets);
  const go = (op: string, args: object = {}, roll = 0.999) => {
    const { patch } = visitAction(
      ext,
      "主角",
      sheets,
      { op, ...args },
      1,
      roll,
    );
    ext = parseExtensions(mergeExtensions(ext, patch));
    return view();
  };
  return {
    ext: () => ext,
    view,
    go,
    enter: (venue: string, room = "") => go("enter", { venue, room }),
  };
}
describe("实际门牌与场景", () => {
  it("随机挑一家店也有实际门牌，普通散步不强制换景", () => {
    expect(
      townDestination("我沿街走走，随意挑一家打烊的店铺，在门前停下。", {}),
    ).toMatchObject({ venue: "merchant-street", outside: true });
    expect(townDestination("我沿街走走", {})).toBeUndefined();
  });
  it("明确走到门口才切换，问路、转述和否定不换", () => {
    for (const s of [
      "我不去回春堂",
      "我说“我去回春堂”",
      "我向他打听回春堂怎么去",
      "我留意四周",
    ])
      expect(townDestination(s, {})).toBeUndefined();
    const dest = townDestination("我沿着大街走到回春堂门前，看看门。", {});
    const base = { clock: { period: 5, day: 2, clockVersion: 2 } };
    const next = visitTime(walkTo(base, dest), 1, 18);
    const x = visitView(next, "主角", {});
    expect(x.place).toBe("商业街 · 回春堂 · 门前");
    expect(x.roomRounds).toEqual([18]);
    expect(x.v.step).toBe(1);
  });
  it("沿街漫步时只认本人已抵达的门牌", () => {
    const prose = "街上有风。你停在回春堂门前。";
    expect(narratedDoor("沿街走走", prose, {}, "方云")?.room).toBe("shop");
    expect(narratedDoor("我等一等", prose, {}, "方云")).toBeUndefined();
    expect(
      narratedDoor("散步", "他停在回春堂门前。", {}, "方云"),
    ).toBeUndefined();
  });
  it("不允许直达锁门后的柜台、书房或钱庄内部", () => {
    const g = game();
    const x = g.enter("merchant-street", "shop");
    expect(x.zones).toHaveLength(0);
    expect(x.choices).toHaveLength(0);
    expect(() =>
      g.go("enter", {
        venue: "merchant-street",
        room: "shop",
        zone: doorsFor("merchant-street", "shop")[0].id,
      }),
    ).toThrow();
    expect(() => g.enter("manor", "library")).toThrow();
    // 原独立钱庄已并入栖云酒楼一楼柜房：入夜落闩，没有可取行动，金库也不是门
    const coffer = g.enter("inn", "coffer");
    expect(coffer.closed).toBe(true);
    expect(coffer.choices).toEqual([]);
    expect(coffer.vault?.closed).toBe(true);
    g.enter("merchant-street", "shop");
    expect(() => g.go("cross")).toThrow();
    expect(g.go("sneak").entry.infiltrated).toBe(true);
    expect(g.go("steal", { target: "shop" }).v.stolen).toEqual(["店/shop"]);
    expect(g.go("withdraw").entry.outside).toBe(true);
  });
  it("潜入宅内后可换房，退出清权限", () => {
    const g = game();
    expect(g.enter("manor").doors).toEqual([]);
    g.go("sneak");
    expect(g.enter("manor", "garden").entry.infiltrated).toBe(true);
    expect(g.enter("manor", "wing").people).toContain("陆青");
    g.go("withdraw");
    expect(() => g.enter("manor", "hall")).toThrow();
  });
  it("功夫、运气、工具和失败即时生效", () => {
    const g = game();
    g.enter("inn");
    g.go("buyKit");
    const x = g.enter("homes", "mill");
    expect(nightRoll(x.entry, false, 0.2).total).toBe(10);
    expect(nightRoll(x.entry, true, 0.2).total).toBe(14);
    const bad = g.go("sneakKit", {}, 0);
    expect(bad.entry.outside).toBe(true);
    expect(bad.v.hot).toBe(2);
    expect(bad.v.night.kit).toBe(0);
    expect(() => g.go("sneakKit")).toThrow();
  });
  it("客房住客分开，租住清场，翌日退房", () => {
    const g = game();
    const name = g.enter("inn", "plum").entry.guest.name;
    expect(g.enter("inn", "rain").entry.guest.name).not.toEqual(name);
    expect(g.go("rent").people).toEqual([]);
    expect(g.ext().economy.wallet.amount).toBe(5470);
    expect(g.go("sleepInn").clock).toMatchObject({ day: 2, period: 0 });
    expect(g.enter("inn", "rain").entry.outside).toBe(true);
  });
  it("摸走住客钱袋后不可重拿，能交还", () => {
    const g = game();
    g.enter("inn", "plum");
    const x = g.go("sneak");
    const target = x.entry.guest.name;
    expect(g.go("steal", { target }).v.stolen).toContain("客房/" + target);
    expect(() => g.go("steal", { target })).toThrow();
    g.enter("market", "watch");
    expect(g.go("surrender").v.stolen).toEqual([]);
  });
  it("迁走保留原主，新租客暂住", () => {
    const g = game(residents({ manorDeparted: true }));
    const x = g.enter("manor");
    expect(x.entry.estate.owner).toBe("裴砚庭");
    expect(x.entry.lodgers.length).toBe(2);
    expect(() => g.go("deedBuy")).toThrow();
    expect(g.go("sneak").people).toContain("秦砚秋");
  });
  it("财产不足不买，足额购买一次，赠与后失去出入权", () => {
    const dead = residents({ dead: true });
    const poor = game(dead, 4999);
    poor.enter("manor");
    expect(() => poor.go("deedBuy")).toThrow();
    const g = game(dead);
    g.enter("manor");
    expect(g.go("deedBuy").entry.mine).toBe(true);
    expect(g.ext().economy.wallet.amount).toBe(500);
    const x = g.go("deedGift", { target: "同伴" });
    expect(x.entry.outside).toBe(true);
    expect(x.entry.estate.deed?.owner).toBe("同伴");
    expect(() => g.go("deedGift", { target: "主角" })).toThrow();
  });
  it("三日后原户全部身故的空宅换人且不能再购买", () => {
    const g = game(residents({ dead: true }));
    g.enter("manor");
    g.go("dawn");
    g.go("dawn");
    const x = g.go("dawn");
    expect(g.ext().townVisit.estate.generation).toBe(2);
    expect(x.entry.estate.generation).toBe(2);
    expect(x.entry.estate.canBuy).toBe(false);
  });
});
