import { describe, expect, it, vi } from "vitest";
import { acceptHandover, emptyCourtyardState } from "./courtyard";
import { companionAct, marketPartyAct } from "./town-companion";

const me = "方云",
  who = "闻澜";
type Row = Record<string, any>;

// 路由测试只用本文件的虚构存档，不接入数据库。
const db = vi.hoisted(() => ({
  ext: {} as Row,
  sheets: {} as Row,
  failSheet: false,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    gameSession: { findUnique: async () => ({ sagaId: "fake", currentRound: 11 }) },
    gameSaga: { findUnique: async () => ({ playAsName: "方云", characterSheets: db.sheets }) },
  },
}));
vi.mock("@/core/game/state-write", () => ({
  StateWriteError: class extends Error {},
  stateWriter: {
    async updateSession(_id: string, fn: (arg: Row) => Promise<Row>) {
      const out = await fn({ ext: db.ext, round: 11 });
      Object.assign(db.ext, out.patch);
      return out;
    },
    async updateSheets(_id: string, fn: (arg: Row) => Row) {
      if (db.failSheet) throw Error("模拟人物卡保存失败");
      const out = await fn({ sheets: db.sheets });
      if (out.sheets) db.sheets = out.sheets;
      return { sheets: db.sheets, result: out.result };
    },
  },
}));

async function submit(route: "market" | "home", op: string, name: string) {
  const { POST } =
    route === "home"
      ? await import("@/app/api/game/world/courtyard/route")
      : await import("@/app/api/game/world/town-market/route");
  const response = await POST(
    new Request("http://localhost/mock", {
      method: "POST",
      body: JSON.stringify({ op, name, roomId: "east", sessionId: "fake" }),
    }),
  );
  return response.json();
}
function setup() {
  const ext: Row = { courtyard: acceptHandover(emptyCourtyardState(), 2, me) };
  const sheets: Row = {
    [who]: { relationState: { following: me, privateFlag: 17 } },
    唐薇: { origin: "town-resident", streetSlot: -2 },
    周伯: {},
    沈老三: {},
  };
  const view: Row = {
    round: 11,
    people: [who, "唐薇"],
    sleeping: [],
    entry: {},
    v: {
      venue: "inn",
      inn: { people: { [who]: { trust: 2 } } },
      city: { people: { 唐薇: { trust: 3 } } },
    },
  };
  const act = (op: string, name = who, room = "east") => companionAct(ext, me, sheets, view, op, name, room);
  const old = (name: string, op: "invite_party" | "leave_party" = "invite_party") =>
    marketPartyAct(ext, me, sheets, view, op, name);
  return { ext, sheets, view, act, old };
}

describe("酒楼同行与庭院", () => {
  it("旧邀请接口拒绝伪造名字和新来客，坚持保留老掌柜进退队", async () => {
    const { ext, sheets } = setup();
    Object.assign(db, { ext, sheets, failSheet: false });
    for (const n of ["不存在", "唐薇", who]) {
      expect((await submit("market", "invite_party", n)).ok).toBe(false);
    }
    expect(ext.partyMembers).toBeUndefined();
    expect((await submit("market", "invite_party", "周伯")).ok).toBe(true);
    expect(ext.partyMembers).toEqual(["周伯"]);
    expect((await submit("market", "leave_party", "周伯")).ok).toBe(true);
    expect(ext.partyMembers).toEqual([]);
  });
  it("旧庭院接口不接临时队友，保存异常不改床位，重新操作能正常入住和搬离", async () => {
    const { ext, sheets } = setup();
    ext.partyMembers = ["唐薇"];
    ext.townVisit = { street: { job: { lead: "唐薇", added: true } } };
    Object.assign(db, { ext, sheets, failSheet: false });
    expect((await submit("home", "move_in", "唐薇")).error).toContain("临时同行");
    ext.townVisit.street.job = null;
    db.failSheet = true;
    expect((await submit("home", "move_in", "唐薇")).ok).toBe(false);
    expect(ext.courtyard.rooms[1].residents).toEqual([]);
    db.failSheet = false;
    expect((await submit("home", "move_in", "唐薇")).ok).toBe(true);
    expect(db.sheets.唐薇.relationState.courtyardRoom).toBe("east");
    db.failSheet = true;
    expect((await submit("home", "move_out", "唐薇")).ok).toBe(false);
    expect(ext.courtyard.rooms[1].residents).toEqual(["唐薇"]);
    db.failSheet = false;
    expect((await submit("home", "move_out", "唐薇")).ok).toBe(true);
    expect(db.sheets.唐薇.relationState.courtyardRoom).toBeUndefined();
    expect(ext.courtyard.rooms[1].residents).toEqual([]);
  });
  it("从相识入队到换房、离队和搬出，只改真实队伍、房间与人物卡", () => {
    const { ext, sheets, view, act } = setup();
    expect(act("recruit")).toContain(who);
    expect(ext.partyMembers).toEqual([who]);
    expect(() => act("recruit")).toThrow("已在队伍");
    expect(() => act("settle")).toThrow("庭院");
    view.v.venue = "courtyard";
    act("settle");
    expect(ext.partyMembers).toEqual([who]);
    expect(ext.courtyard.rooms[1].residents).toEqual([who]);
    expect(sheets[who].relationState).toMatchObject({
      courtyardRoom: "east",
      courtyardAtRound: 11,
      privateFlag: 17,
    });
    expect(() => act("settle")).toThrow("已经住");
    act("settle", who, "west");
    expect(ext.courtyard.rooms[1].residents).toEqual([]);
    expect(ext.courtyard.rooms[2].residents).toEqual([who]);
    act("depart");
    expect(ext.partyMembers).toEqual([]);
    expect(sheets[who].relationState.courtyardRoom).toBe("west");
    act("moveOut");
    expect(sheets[who].relationState.courtyardRoom).toBeUndefined();
    expect(sheets[who].relationState.courtyardAtRound).toBeUndefined();
    expect(sheets[who].relationState.privateFlag).toBe(17);
    expect(ext.courtyard.rooms.flatMap((r: Row) => r.residents)).toEqual([]);
    expect(() => act("moveOut")).toThrow("没住");
  });
  it("未交契、未入队、目标房满或不存在时，不能占床或丢掉原房", () => {
    const { ext, sheets, view, act } = setup();
    act("recruit");
    view.v.venue = "courtyard";
    expect(() => act("settle", "唐薇")).toThrow("入队");
    ext.courtyard.stage = "unowned";
    expect(() => act("settle")).toThrow("接契");
    ext.courtyard.stage = "settled";
    act("settle");
    ext.courtyard.rooms[2].residents = ["唐薇"];
    const before = JSON.stringify({ ext, sheets });
    expect(() => act("settle", who, "west")).toThrow("住满");
    expect(() => act("settle", who, "unknown")).toThrow("没有这间房");
    expect(JSON.stringify({ ext, sheets })).toBe(before);
  });
  it("街面新来客借同一队伍同行，过路向导须先结束临时任务", () => {
    const { ext, view, act, old } = setup();
    view.v.venue = "merchant-street";
    act("recruit", "唐薇");
    expect(ext.partyMembers).toEqual(["唐薇"]);
    view.v.street = { job: { lead: "唐薇", added: true } };
    expect(() => old("唐薇", "leave_party")).toThrow("临时同行");
    view.v.venue = "courtyard";
    expect(() => act("settle", "唐薇")).toThrow("临时同行");
    view.v.street.job = null;
    view.people = [];
    expect(() => act("depart", "唐薇")).toThrow("不在场");
    expect(ext.partyMembers).toEqual(["唐薇"]);
  });
  it("店铺抽屉仍兼容老掌柜，陌生人、酒客和新任街坊掌柜不可绕过交情", () => {
    const { ext, view, old } = setup();
    expect(old("周伯")).toContain("同行");
    expect(old("周伯", "leave_party")).toContain("离队");
    expect(() => old("周伯", "leave_party")).toThrow("没有随队");
    expect(old("沈老三")).toContain("同行");
    view.v.inn.people[who].trust = 1;
    view.v.city.people.唐薇.trust = 1;
    ext.shopRegistry = { shop: { managerName: "唐薇" } };
    for (const name of [who, "唐薇"]) expect(() => old(name)).toThrow("交情");
    expect(() => old("假名")).toThrow("找不到");
    expect(ext.partyMembers).toEqual(["沈老三"]);
  });
  it("防止凭空拉人、越狱、死者复活和私闯招募", () => {
    const { ext, sheets, view, act } = setup();
    for (const name of [me, "", "__proto__", "假名"]) expect(() => act("recruit", name)).toThrow();
    for (const invalid of [
      { dead: true },
      { alive: false },
      { relationState: { dead: true } },
      { relationState: { imprisoned: true } },
    ]) {
      sheets[who] = invalid;
      expect(() => act("recruit")).toThrow();
    }
    sheets[who] = {};
    view.people = [];
    expect(() => act("recruit")).toThrow("不在场");
    view.people = [who];
    view.sleeping = [who];
    expect(() => act("recruit")).toThrow("睡着");
    view.sleeping = [];
    view.entry.infiltrated = true;
    expect(() => act("recruit")).toThrow("潜入");
    view.entry.infiltrated = false;
    for (const venue of ["manor", "dungeon", "courtyard"]) {
      view.v.venue = venue;
      expect(() => act("recruit")).toThrow("碰面");
    }
    expect(ext.partyMembers).toBeUndefined();
  });
  it("没有交情记录或队伍满员，不会静默淘汰旧队友", () => {
    const { ext, view, act } = setup();
    delete view.v.inn.people[who];
    expect(() => act("recruit")).toThrow("交情");
    view.v.inn.people[who] = { trust: 2 };
    ext.partyMembers = ["甲", "乙", "丙", "丁"];
    expect(() => act("recruit")).toThrow("已满");
    expect(ext.partyMembers).toEqual(["甲", "乙", "丙", "丁"]);
  });
});
