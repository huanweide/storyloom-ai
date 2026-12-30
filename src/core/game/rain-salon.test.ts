import { mutualInvitation } from "./rain-test-seat";
import { describe, it, expect } from "vitest";
import { brothelSheetsSeed, emptyBrothelState, ensureBrothelCast } from "./brothel";
import { visitState } from "./town-visit";
import { rainView, rainStep, type RainState } from "./rain-house";
import { worldStep, worldView } from "./rain-world";
import { drawVisitor } from "./rain-visitors";
const start = (): RainState => ({
  session: "西窗",
  me: "阿青",
  round: 2,
  sheets: { ...brothelSheetsSeed(), 阿青: { name: "阿青", gender: "女", age: 27, status: { stamina: 80 } } },
  ext: {
    brothel: { ...emptyBrothelState(), entered: true },
    townVisit: visitState({ venue: "brothel", room: "hall" }),
    clock: { day: 1, period: 2 },
    economy: { wallet: { amount: 500, currency: "灵石" } },
  },
});
function ready() {
  const s = start();
  rainStep(s, { op: "book", name: "柳眠" });
  mutualInvitation(s);
  return s;
}
const tender = (s: RainState, id: string) => worldStep(s, { op: "tender", name: "柳眠", id });
describe("花牌、曲台和席间互动", () => {
  it("八位驻场只补底稿，保留玩家修改", () => {
    const sheets = brothelSheetsSeed();
    expect(Object.keys(sheets).length).toBe(8);
    for (const x of Object.values(sheets)) {
      expect(x.age).toBeGreaterThanOrEqual(18);
      expect(x.role && x.background && x.appearance && x.attire).toBeTruthy();
    }
    const x = ensureBrothelCast({ 白蘅: { origin: "brothel-seed", role: "另有新职", age: 29 } });
    expect(x.sheets.白蘅.background).toBeTruthy();
    expect(x.sheets.白蘅.role).toBe("另有新职");
    expect(x.sheets.白蘅.age).toBe(29);
    expect(ensureBrothelCast(x.sheets).upgraded).toHaveLength(0);
  });
  it("轮值客座点席后只留一张卡，不覆盖同名旧人，不点已死人员", () => {
    const s = start(),
      list = rainView(s).performers;
    expect(list).toHaveLength(5);
    const touring = list.find((x) => x.guest)!;
    const other = structuredClone(s);
    other.sheets[touring.name] = { role: "路人" };
    expect(() => rainStep(other, { op: "book", name: touring.name })).toThrow();
    rainStep(s, { op: "book", name: touring.name });
    expect(s.sheets[touring.name].origin).toBe("rain-tour");
    rainStep(s, { op: "cancel" });
    s.sheets[touring.name].dead = true;
    expect(() => rainStep(s, { op: "book", name: touring.name })).toThrow();
  });
  it("纯才艺客座不能用私邀越过意愿", () => {
    const s = start();
    let artist;
    for (let i = 1; i < 6 && !artist; i++) {
      s.ext.clock.day = i;
      artist = rainView(s).performers.find((x) => x.only);
    }
    rainStep(s, { op: "book", name: artist!.name });
    expect(() => rainStep(s, { op: "invite" }, { consent: true })).toThrow();
  });
  it("二次点曲不会重复扣钱，按日更新，余额不足不入账", () => {
    const s = start(),
      b = { op: "recital", name: "白蘅" };
    worldStep(s, b);
    expect(worldView(s).balance).toBe(492);
    expect(() => worldStep(s, b)).toThrow();
    expect(worldView(s).balance).toBe(492);
    s.ext.clock.day++;
    s.ext.economy.wallet.amount = 7;
    expect(() => worldStep(s, b)).toThrow();
    expect(worldView(s).balance).toBe(7);
  });
  it.each(["qin", "qi", "shu", "hua"])("教习 %s 入席生效，体力与同一席防重", (id) => {
    const s = start();
    worldStep(s, { op: "join" });
    for (const key of ["a", "b"]) worldStep(s, { op: "qinglou_practice", name: id, id: key });
    expect(worldView(s).qinglou.skills[id as "qin"].lv).toBe(2);
    rainStep(s, { op: "host" }, {}, () => 0.45);
    const n = rainView(s).seat!.name;
    const old = structuredClone(s);
    old.sheets.阿青.rainCareer.skills[id].lv = 1;
    const b = { op: "perform", name: n, id };
    worldStep(old, b);
    worldStep(s, b);
    expect((rainView(s).seat as any).score).toBe((rainView(old).seat as any).score + 3);
    expect(rainView(s).actor.stamina).toBe(61);
    expect(() => worldStep(s, b)).toThrow();
    expect(rainView(s).actor.stamina).toBe(61);
  });
  it("低亲密拒绝且不改衣，不可换种问法反复试探", () => {
    const s = ready();
    s.sheets.阿青.rainCareer.seat.score = 1;
    const before = structuredClone(s.sheets.柳眠.attire);
    tender(s, "help");
    expect(s.sheets.阿青.rainCareer.seat.coatDeclined).toBe(true);
    expect(() => tender(s, "ask")).toThrow();
    expect(s.sheets.柳眠.attire).toEqual(before);
  });
  it("自愿收起外衣，撤回后恢复，亲吻不写错痕迹", () => {
    const s = ready();
    s.sheets.阿青.rainCareer.seat.score = 99;
    const before = structuredClone(s.sheets.柳眠.attire);
    tender(s, "ask");
    expect(rainView(s).seat!.attire.worn.outer).toBeUndefined();
    tender(s, "kiss");
    expect(s.sheets.阿青.rainCareer.seat.gesture).toBe("kiss");
    rainStep(s, { op: "stop" });
    expect(rainView(s).seat!.attire).toEqual(before);
    expect(() => tender(s, "kiss")).toThrow();
  });
  it("旧人离场、年龄不明或仅卖艺均不能跳过意愿", () => {
    const s = ready();
    delete s.sheets.阿青.age;
    expect(() => tender(s, "kiss")).toThrow();
    s.sheets.阿青.age = 26;
    s.sheets.柳眠.dead = true;
    expect(() => tender(s, "touch")).toThrow();
  });
  it("生成资料分字段保底，保留独特职业和有效人物背景", () => {
    const npc = drawVisitor({}, 61, 3, () => 0.41, {
      role: "古渡守灯人",
      personality: "暂无",
      background: "  ",
      appearance: "未知",
      want: "N/A",
    });
    expect(npc.role).toBe("古渡守灯人");
    expect(npc.experienceHint).toBe(npc.background);
    expect(npc.background.length).toBeGreaterThan(3);
    expect([npc.personality, npc.rain.want, npc.appearance].join("")).not.toMatch(/暂无|未知|N\/A/);
  });
  it("随机人有稳定姓名、来意、外观和衣装", () => {
    const npc = drawVisitor({}, 60, 2, () => 0.41);
    expect(npc.rainHair).toMatch(/^#/);
    expect(npc.attire.worn.outer).toBeTruthy();
    expect(npc.background && npc.rain.want && npc.role).toBeTruthy();
  });
});
