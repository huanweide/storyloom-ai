import { describe, expect, it } from "vitest";
import {
  attemptEscape,
  createCustody,
  custodyView,
  defaultModeFor,
  detectCustodyEntry,
  escapeChance,
  feedCustody,
  guardStrengthOf,
  hireGuards,
  normalizeCustody,
  normalizeCustodyMap,
  tickCustody,
} from "./custody";

describe("custody · 关押与逃跑", () => {
  it("心服口服不用打晕：自愿进来的默认不锁；其余先锁住", () => {
    expect(defaultModeFor("willing")).toBe("willing");
    expect(defaultModeFor("tricked")).toBe("locked");
    expect(createCustody({ entry: "willing", round: 3 }).mode).toBe("willing");
    expect(createCustody({ entry: "knockout", round: 3 }).mode).toBe("locked");
    // 打晕的人进来时饱食/身体是满的（刚被抓），要玩家维持
    const c = createCustody({ entry: "knockout" });
    expect(c.satiety).toBe(80);
    expect(c.health).toBe(100);
  });

  it("维持生命：每轮掉饱食，饿到 0 掉身体底子；喂一顿能补回来", () => {
    let c = createCustody({ entry: "knockout", round: 1 });
    let s = c;
    for (let i = 0; i < 4; i += 1) s = tickCustody(s).state; // 80 -> 32
    expect(s.satiety).toBe(32);
    expect(s.health).toBe(100);
    for (let i = 0; i < 3; i += 1) s = tickCustody(s).state; // 32 -> 0（最后两轮低于 20 掉血）
    expect(s.satiety).toBe(0);
    expect(s.health).toBeLessThan(100);
    s = feedCustody(s, "full");
    expect(s.satiety).toBe(55);
    expect(s.health).toBeGreaterThan(80);
    s = feedCustody(s, "light");
    expect(s.satiety).toBe(85);
  });

  it("雇人看守：人数换算强度与工钱，雇了变 guarded，辞光回 locked", () => {
    let c = createCustody({ entry: "tricked", round: 2 });
    expect(guardStrengthOf(0)).toBe(0);
    expect(guardStrengthOf(2)).toBe(36);
    expect(guardStrengthOf(9)).toBe(100);
    c = hireGuards(c, 2);
    expect(c.guards).toEqual({ count: 2, strength: 36, wagePerRound: 4 });
    expect(c.mode).toBe("guarded");
    c = hireGuards(c, 0);
    expect(c.mode).toBe("locked");
  });

  it("逃跑率：状态与背景都算数（畏惧/信任/情动/体力/受伤/束缚/背景/看守）", () => {
    const locked = createCustody({ entry: "knockout" });
    // 25（底子）+5（体力足，health 100）−8（上锁）= 22
    const base = escapeChance(locked, {}).chance;
    expect(base).toBe(22);
    const scared = escapeChance(locked, { axes: { fear: 100, trust: 100, desire: 90 } });
    expect(scared.chance).toBeLessThan(base);
    expect(scared.reasons.map((r) => r.label)).toEqual(expect.arrayContaining(["畏惧", "信任", "情动不舍"]));
    // 有修为 + 有靠山 + 出身不凡，比孤女容易逃
    const nobody = escapeChance(locked, { background: "流浪孤女" });
    const noble = escapeChance(locked, { faction: "青云宗", realm: "筑基", role: "掌门亲传" });
    expect(noble.chance).toBeGreaterThan(nobody.chance);
    // 受伤 + 被绑更难
    expect(escapeChance(locked, { injured: true, restrained: true }).chance).toBeLessThan(base);
    // 看守越严密越难逃
    const guarded = hireGuards(locked, 4);
    expect(escapeChance(guarded, {}).chance).toBeLessThan(escapeChance(locked, {}).chance);
    // 前科越多越难逃
    const repeat = { ...locked, escapeAttempts: 2 };
    expect(escapeChance(repeat, {}).chance).toBeLessThan(escapeChance(locked, {}).chance);
  });

  it("心服口服者不逃（chance 0）；已逃脱者不再算", () => {
    const willing = createCustody({ entry: "willing" });
    expect(escapeChance(willing, { hp: 100, faction: "宗门" }).chance).toBe(0);
    const outcome = attemptEscape(willing, {}, 0, 5);
    expect(outcome.success).toBe(false);
    expect(outcome.state.escaped).toBe(false);
    const gone = { ...createCustody({ entry: "knockout" }), escaped: true };
    expect(escapeChance(gone, {}).chance).toBe(0);
  });

  it("掷骰逃跑：小于成功率成功，否则失败并加一次前科", () => {
    const c = createCustody({ entry: "knockout" });
    const assess = escapeChance(c, {});
    expect(assess.chance).toBeGreaterThan(0);
    const win = attemptEscape(c, {}, 0, 8);
    expect(win.success).toBe(true);
    expect(win.state.escaped).toBe(true);
    expect(win.state.lastEscapeRound).toBe(8);
    const lose = attemptEscape(c, {}, 99, 8);
    expect(lose.success).toBe(false);
    expect(lose.state.escaped).toBe(false);
    expect(lose.state.escapeAttempts).toBe(1);
    expect(lose.state.lastEscapeRound).toBe(8);
  });

  it("只读视图给界面要的标签，不泄露内部对象", () => {
    const c = tickCustody(createCustody({ entry: "tricked", round: 4 }), {}).state;
    const v = custodyView(c, {});
    expect(v.entryLabel).toBe("骗进来");
    expect(v.modeLabel).toBe("锁住");
    expect(v.guardLabel).toBe("无人看守");
    expect(v.satietyLabel).toBe("吃得饱");
    expect(v.healthLabel).toBe("康健");
    expect(v.escapeChance).toBeGreaterThan(0);
    expect(v.escaped).toBe(false);
  });

  it("语义识别入押方式：打晕/迷晕/骗入/心服口服/买入/自卖/抵债", () => {
    const entryOf = detectCustodyEntry;
    expect(entryOf("我一记手刀打晕她，扛进听雨楼后门")).toBe("knockout");
    expect(entryOf("偷偷在她茶里下了迷药")).toBe("drugged");
    expect(entryOf("哄她说去看花灯，骗进了听雨楼后院")).toBe("tricked");
    expect(entryOf("她甘愿留下，说就喜欢被人这样调教")).toBe("willing");
    expect(entryOf("在黑市花九百五十灵石买下苏婉")).toBe("bought");
    expect(entryOf("她自卖自身葬父")).toBe("sold");
    expect(entryOf("夫家拿她抵债")).toBe("debt");
    expect(entryOf("今天天气不错，出门走走")).toBeNull();
    expect(entryOf("")).toBeNull();
  });

  it("旧存档/脏数据归一化不炸", () => {
    expect(normalizeCustody(null)).toBeNull();
    expect(normalizeCustody({ entry: "unknown", satiety: 999 })!.satiety).toBe(100);
    expect(normalizeCustody({ entry: "willing" })!.mode).toBe("willing");
    const map = normalizeCustodyMap({ 柳眠: { entry: "bought" }, 坏: 1, 白蘅: { entry: "willing" } });
    expect(Object.keys(map)).toEqual(["柳眠", "白蘅"]);
    expect(map["柳眠"].entry).toBe("bought");
  });
});
