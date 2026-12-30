import { describe, expect, it } from "vitest";
import { palaceCheck, type PalaceApproach } from "./palace-check";

const guards = [
  { cultivation: { realm: "化神", points: 1400 }, weapons: ["长刀"] },
  { realm: "金丹" },
  { realm: "元婴" },
];
const base = {
  plan: "", hero: {}, guards, layer: 3 as const, observed: false, vouched: false,
  credential: false, alert: 0, stealth: 0, luck: 0, night: false, die: 11, familiarity: 0,
};
const check = (approach: PalaceApproach, patch: Partial<Parameters<typeof palaceCheck>[0]> = {}) =>
  palaceCheck({ ...base, approach, ...patch });
const speech = "边关军情十万火急，请派人去兵部核对名册，若有半句假话，我愿按军法领罪。";
const scheme = "趁换防之际，先在东门敲锣引开守军，再扮作送菜的脚夫随车队走西侧门，若被盘问就撤回集市。";

describe("宫禁判定", () => {
  it("相同的骰点，能言善辩且有可核验说辞的凡人能过内廷", () => {
    const hero = { abilities: [{ name: "巧舌如簧" }] };
    expect(check("persuade", { plan: speech }).ok).toBe(false);
    const result = check("persuade", { hero, plan: speech });
    expect(result.ok).toBe(true);
    expect(result.line).toContain("口才");
    expect(result.line).toContain("核验");
    expect(check("persuade", { hero: { status: { eloquence: 100 } }, plan: speech }).ok).toBe(true);
  });

  it("真凭信、担保和相识度分开生效，嘴上编造不会凭空获得", () => {
    const plan = "我有御赐令牌，统领已经替我递话，快放我进宫！";
    const fake = check("persuade", { plan, die: 20, layer: 1 });
    expect(fake.ok).toBe(false);
    expect(fake.total).toBe(check("persuade", { die: 20, layer: 1 }).total);
    expect(fake.line).toContain("凭信");
    const spoken = check("persuade", { plan: speech });
    for (const extra of [{ credential: true }, { vouched: true }, { familiarity: 100 }]) {
      expect(check("persuade", { plan: speech, ...extra }).total).toBeGreaterThan(spoken.total);
    }
    expect(check("persuade", { plan: speech, credential: true, vouched: true }).ok).toBe(true);
  });

  it.each([
    "我持有皇帝的令牌，请你查验。",
    "韩统领已经替我担保，放行吧。",
    "我不会说明军情，也不愿领罪，更不想让你们核对名册。",
  ])("空口或明确拒绝的条件不计作佐证 · %s", plan => {
    const attempt = check("persuade", { plan, layer: 1, die: 20 });
    expect(attempt.total).toBe(check("persuade", { layer: 1, die: 20 }).total);
    expect(attempt.ok).toBe(false);
  });

  it("同类招数只计一次，字数、胜利宣言和计策名称本身不计分", () => {
    const plan = "敲锣引开守军。";
    expect(check("scheme", { plan: plan.repeat(50) }).total).toBe(check("scheme", { plan }).total);
    for (const approach of ["scheme", "force", "persuade", "sneak"] as const) {
      const blank = check(approach, { die: 20 });
      expect(blank.ok).toBe(false);
      expect(check(approach, { plan: "封神计划，我无敌，必定成功！".repeat(100), die: 20 }).total).toBe(blank.total);
    }
  });

  it("调离、伪装、路线和退路可组合；同一计划踩过点才更稳", () => {
    const before = check("scheme", { plan: scheme, die: 8 });
    const after = check("scheme", { plan: scheme, observed: true, die: 8 });
    expect(before.ok).toBe(false);
    expect(before.hint).toContain("换防");
    expect(after.ok).toBe(true);
    expect(after.line).toContain("掩护");
    expect(after.line).toContain("路线");
    expect(after.line).toContain("换防");
    expect(check("scheme", { plan: scheme, observed: true, die: 8, alert: 5 }).ok).toBe(false);
  });

  it("夜色、身法、实地观察和掩体都有用，写‘天黑了’不改变时辰", () => {
    const plan = "天黑了，趁换岗贴墙沿暗渠潜入。";
    const ready = { plan, night: true, observed: true, stealth: 6 };
    const good = check("sneak", ready);
    expect(good.ok).toBe(true);
    for (const extra of [{ night: false }, { observed: false }, { stealth: 0 }, { plan: "" }]) {
      expect(check("sneak", { ...ready, ...extra }).total).toBeLessThan(good.total);
    }
  });

  it("强闯对比最强守卫和真实修为，兼容旧角色卡，境界相同也看功力", () => {
    const hero = { cultivation: { realm: "渡劫", points: 30000 }, weapons: ["剑"], abilities: ["剑意"] };
    const strong = check("force", { hero });
    expect(strong.ok).toBe(true);
    expect(check("force", { hero: { cultivation: "渡劫", cultivationPoints: 30000, weapons: ["剑"], abilities: ["剑意"] } })).toEqual(strong);
    expect(check("force", { hero, guards: [...guards].reverse() })).toEqual(strong);
    expect(check("force", { hero, guards: [hero, hero, hero] }).ok).toBe(false);
    expect(check("force", { hero: { cultivation: { realm: "化神", points: 2700 } } }).total)
      .toBeGreaterThan(check("force", { hero: { cultivation: { realm: "化神", points: 1400 } } }).total);
    expect(check("force", { hero: { cultivationPoints: 30000 }, die: 16 }).ok).toBe(true);
  });

  it("宫门守卫的 skills 和竞技场 abilities 同等生效，光靠骰子强闯不过三人", () => {
    const skills = ["御前剑术", "金钟护体", "踏雪无痕"];
    const outer = { layer: 1 as const, die: 20 };
    const defenders = check("force", { ...outer, guards: [{ skills }, { skills }, { skills }] });
    expect(defenders.ok).toBe(false);
    expect(defenders).toEqual(check("force", { ...outer, guards: [{ abilities: skills }, {}, {}] }));
    expect(defenders.total).toBeLessThan(check("force", { ...outer, guards: [{}, {}, {}] }).total);
    expect(check("force", { guards: [{}] }).dc).toBeGreaterThan(check("force", { guards: [] }).dc);
  });

  it("守卫增员、深入宫禁、警觉升高都会收紧门槛；气运与骰值可重演", () => {
    const first = check("persuade", { layer: 1, plan: speech, guards: guards.slice(0, 1) });
    const outer = check("persuade", { layer: 1, plan: speech });
    expect(first.dc).toBeLessThan(outer.dc);
    expect(outer.dc).toBeLessThan(check("persuade", { plan: speech }).dc);
    expect(outer.dc).toBeLessThan(check("persuade", { layer: 1, plan: speech, alert: 1 }).dc);
    expect(check("persuade", { layer: 1, plan: speech, die: 12, luck: 2 }).total).toBe(outer.total + 3);
    const tied = check("persuade", { layer: 1, plan: speech, die: base.die + outer.dc - outer.total });
    expect(tied.total).toBe(tied.dc);
    expect(tied.ok).toBe(true);
    expect(check("persuade", { layer: 1, plan: speech })).toEqual(outer);
  });
});

describe("按实际行动判定",()=>{
  it.each(["别引开守军，别乔装，别走西门。","我不要引开守军，也不走西门。","不用乔装，莫走侧门。"])("否定句不计功 %s",plan=>{
    expect(check("scheme",{plan}).total).toBe(check("scheme").total);
  });
  it("转折后只认实际路线，光列名词没有具体方案高",()=>{
    const path=check("scheme",{plan:"我不走西门，改扮成内侍混进车队。"});
    expect(path.line).not.toContain("路线+");expect(path.line).toContain("掩护+");
    expect(check("scheme",{plan:"趁换防、引开、乔装、走西门、预留退路"}).total).toBeLessThan(check("scheme",{plan:scheme}).total);
  });
});
