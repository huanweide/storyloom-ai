import { describe, expect, it } from "vitest";
import {
  doorsFor,
  visitAction,
  visitState,
  visitView,
  eligibleResident,
} from "./town-visit";
import { mergeExtensions, parseExtensions } from "./session-extensions";
import { acceptHandover, emptyCourtyardState } from "./courtyard";
const home = acceptHandover(emptyCourtyardState(), 1, "我");
function fixture() {
  const courtyard = structuredClone(home);
  courtyard.rooms[1].residents = ["甲", "乙"];
  return {
    clock: { day: 7, period: 5, clockVersion: 2 as const },
    courtyard,
    partyMembers: ["甲"],
    links: [{ a: "我", b: "乙", bond: "spouse" }],
  };
}
const sheets = { 我: {}, 甲: {}, 乙: {}, 丙: { dead: true } };
describe("坊市同一个世界", () => {
  it("夜里进满员东厢能看住客，重读不消耗时间", () => {
    const ext = fixture();
    const patch = visitAction(
      ext,
      "我",
      sheets,
      { op: "enter", venue: "courtyard", room: "east" },
      1,
    ).patch;
    const saved = parseExtensions(mergeExtensions(ext, patch));
    const view = visitView(saved, "我", sheets);
    expect(view.place).toContain("东厢");
    expect(view.clock).toEqual({ ...ext.clock, clockVersion: 2 });
    expect(view.people).toEqual(expect.arrayContaining(["甲", "乙"]));
    expect(eligibleResident("我", "我", sheets, ext)).toBeTruthy();
    expect(eligibleResident("乙", "我", sheets, ext)).toBeTruthy();
    expect(eligibleResident("丙", "我", sheets, ext)).toBeFalsy();
  });
  it("每处有具名入口，关门后可等到次晨", () => {
    const ext = fixture();
    for (const id of [
      "market",
      "merchant-street",
      "blackmarket",
      "erotic-shop",
      "arena",
      "courtyard",
      "brothel",
      "dungeon",
      "workshop",
    ])
      expect(doorsFor(id).length).toBeGreaterThan(0);
    const a = {
      ...ext,
      ...visitAction(
        ext,
        "我",
        sheets,
        { op: "enter", venue: "merchant-street", room: "shop" },
        1,
      ).patch,
    };
    expect(visitView(a, "我", sheets).closed).toBe(true);
    const b = {
      ...a,
      ...visitAction(a, "我", sheets, { op: "dawn" }, 1).patch,
    };
    expect(visitView(b, "我", sheets).closed).toBe(false);
    expect(b.clock).toEqual({ day: 8, period: 0, clockVersion: 2 });
    expect(visitState(b.townVisit).room).toBe("shop");
  });
  it("老 4 段存档读入 parseExtensions 平滑升为 6 段且不倒退", () => {
    const legacy = parseExtensions({ clock: { day: 7, period: 3 } });
    expect(legacy.clock).toEqual({ day: 7, period: 5, clockVersion: 2 });
    expect(visitView(legacy, "我", sheets).time).toContain("夜");
  });
});

describe("跨地点后果", () => {
  function start() {
    let ext: Record<string, any> = fixture();
    function act(op: string, args: Record<string, unknown> = {}, roll = 0.8) {
      const { patch } = visitAction(
        ext,
        "我",
        sheets,
        { op, ...args },
        1,
        roll,
      );
      ext = parseExtensions(mergeExtensions(ext, patch));
      return ext;
    }
    return {
      act,
      enter: (venue: string, room: string) => act("enter", { venue, room }),
      state: () => ext,
    };
  }
  it("房间里只能拿一次同一个钱袋，醒来只能归还", () => {
    const { act, enter } = start();
    enter("courtyard", "east");
    expect(act("steal", { target: "甲" }).townBag["甲的随身钱袋"]).toBe(1);
    expect(() => act("steal", { target: "甲" })).toThrow();
    act("wake", { target: "甲" });
    act("return", { target: "甲" });
    expect(() => act("steal", { target: "甲" })).toThrow();
  });
  it("惊醒住客不会获得物品，记入警觉", () => {
    const { act, enter } = start();
    enter("courtyard", "east");
    const ext = act("steal", { target: "乙" }, 0.1);
    expect(ext.townVisit.hot).toBe(2);
    expect(ext.townVisit.stolen).toEqual([]);
    expect(visitView(ext, "我", sheets).sleeping).not.toContain("乙");
  });
  it("查账没有拓片不放款，结清后不能重复交证", () => {
    const { act, enter } = start();
    enter("market", "tea");
    act("dawn");
    expect(() => act("verify")).toThrow();
    enter("courtyard", "west");
    act("copy");
    enter("market", "tea");
    act("verify");
    expect(() => act("verify")).toThrow();
  });
  it("全城接力至少走两圈，每次办完有下一处", () => {
    const { act, enter, state } = start();
    for (let i = 0; i < 28; i++) {
      const { goal } = visitView(state(), "我", sheets);
      enter(goal.venue, goal.room);
      if (visitView(state(), "我", sheets).closed) act("wait");
      expect(act("relay").townVisit.serial).toBe(i + 1);
    }
  });
  it("不同地点的三种见闻交一次，非见闻物件不计入", () => {
    const { act, enter } = start();
    enter("market", "board");
    act("inspect");
    enter("market", "watch");
    act("inspect");
    expect(() => act("report")).toThrow();
    enter("courtyard", "main");
    act("inspect");
    enter("market", "watch");
    act("report");
    expect(() => act("report")).toThrow();
  });
});

it("转托会改变下个地点，核验后才回主线", () => {
  const ext = fixture();
  const a = visitAction(
    ext,
    "我",
    sheets,
    { op: "enter", venue: "market", room: "board" },
    1,
  ).patch;
  const b = visitAction(
    { ...ext, ...a },
    "我",
    sheets,
    { op: "delegate" },
    1,
  ).patch;
  const view = visitView({ ...ext, ...a, ...b }, "我", sheets);
  expect(view.goal.room).toBe("watch");
  expect(view.v.serial).toBe(1);
  const c = visitAction(
    { ...ext, ...a, ...b },
    "我",
    sheets,
    { op: "enter", venue: "market", room: "watch" },
    1,
  ).patch;
  const d = visitAction(
    { ...ext, ...a, ...b, ...c },
    "我",
    sheets,
    { op: "rejoin" },
    1,
  ).patch;
  expect(
    visitView({ ...ext, ...a, ...b, ...c, ...d }, "我", sheets).goal.room,
  ).toBe("shop");
});
