import { describe, expect, it } from "vitest";
import {
  advanceFamilyTime,
  ageOnDay,
  gateDualCultivation,
  inheritTalents,
  markChildNamed,
  mergeFamilyLedgers,
  normalizeFamily,
  nurtureChild,
  parentTalentSigns,
  parseAge,
  parentRelationFor,
  recordDualAttempt,
  resolveConceptions,
  pregnancyProgress,
  stageForAge,
} from "./family-life";
import { emptyLedger, normalizeLedger } from "./narrative/ledger";
import type { FamilyLedger } from "./narrative/types";

function withPregnancy(dueDay = 280): FamilyLedger {
  const family = normalizeFamily(null);
  family.pregnancies.push({
    id: "p1",
    mother: "苏晚晴",
    parents: ["沈砚", "苏晚晴"],
    conceivedDay: 1,
    dueDay,
    status: "active",
  });
  return family;
}

describe("双修资格", () => {
  it("允许成年男女与女女，拒绝男男", () => {
    expect(gateDualCultivation({ name: "沈", age: 20, gender: "男" }, { name: "苏", age: 19, gender: "女" }).ok).toBe(true);
    expect(gateDualCultivation({ name: "苏", age: 19, gender: "女" }, { name: "柳", age: 20, gender: "女" }).ok).toBe(true);
    const male = gateDualCultivation({ name: "沈", age: 20, gender: "男" }, { name: "周", age: 22, gender: "男" });
    expect(male.ok).toBe(false);
    expect(male.reason).toContain("组合限制");
  });

  it("明确未成年一律拒绝，未填或未知年龄默认按成年处理", () => {
    expect(gateDualCultivation({ name: "甲", age: "未知", gender: "女" }, { name: "乙", age: 20, gender: "男" }).ok).toBe(true);
    expect(gateDualCultivation({ name: "甲", age: 17, gender: "女" }, { name: "乙", age: 20, gender: "男" }).reason).toContain("未成年");
    expect(parseAge("一百二十岁")).toBeNull();
    expect(parseAge("年方十八")).toBeNull();
    expect(parseAge("未满18岁")).toBeNull();
    expect(parseAge("不足十八")).toBeNull();
    expect(parseAge("18个月")).toBeNull();
    expect(parseAge("外观18岁")).toBeNull();
    expect(parseAge("18岁")).toBe(18);
    expect(parseAge("十八")).toBe(18);
  });

  it("性别缺失时拒绝并指路角色卡", () => {
    const g = gateDualCultivation({ name: "甲", age: 20, gender: "未知" }, { name: "乙", age: 20, gender: "女" });
    expect(g.ok).toBe(false);
    expect(g.reason).toContain("角色卡");
  });
});

describe("年龄与称谓", () => {
  it("1/8/18 岁对应三阶段，年龄只随游戏日增长", () => {
    expect(stageForAge(0)).toBe("child");
    expect(stageForAge(1)).toBe("child");
    expect(stageForAge(7)).toBe("child");
    expect(stageForAge(8)).toBe("youth");
    expect(stageForAge(18)).toBe("adult");
    expect(ageOnDay(10, 369)).toBe(0);
    expect(ageOnDay(10, 370)).toBe(1);
    expect(parentRelationFor({ sex: "男", mother: "苏" } as any, "苏", "女")).toBe("母子");
    expect(parentRelationFor({ sex: "女", mother: "苏" } as any, "沈", "男")).toBe("父女");
  });
});

describe("双修后的怀孕判定", () => {
  it("同轮不提前判定，到指定回合才判定；重复记录同一轮幂等", () => {
    const initial = normalizeFamily(null);
    initial.settings.conceptionChance = 1;
    const recorded = recordDualAttempt(initial, { parents: ["沈", "苏"], mother: "苏", round: 4, day: 10 });
    expect(recorded.created).toBe(true);
    expect(recorded.attempt?.status).toBe("pending");
    const duplicate = recordDualAttempt(recorded.family, { parents: ["沈", "苏"], mother: "苏", round: 4, day: 10 });
    expect(duplicate.created).toBe(false);
    const early = resolveConceptions(recorded.family, { round: 5, day: 11, chapter: 1, random: () => 0 });
    expect(early.conceived).toHaveLength(0);
    expect(early.family.pregnancies).toHaveLength(0);
    const due = resolveConceptions(early.family, { round: 6, day: 12, chapter: 1, random: () => 0 });
    expect(due.conceived).toHaveLength(1);
    expect(due.family.pregnancies[0].mother).toBe("苏");
    const again = resolveConceptions(due.family, { round: 7, day: 13, chapter: 1, random: () => 0 });
    expect(again.conceived).toHaveLength(0);
    expect(again.family.pregnancies).toHaveLength(1);
  });

  it("概率为 0 或母亲已有孕期时不会重复怀孕", () => {
    const initial = normalizeFamily(null);
    initial.settings.conceptionChance = 0;
    const recorded = recordDualAttempt(initial, { parents: ["沈", "苏"], mother: "苏", round: 1, day: 1 });
    const none = resolveConceptions(recorded.family, { round: 3, day: 2, chapter: 1, random: () => 0.99 });
    expect(none.conceived).toHaveLength(0);
    expect(none.family.attempts[0].status).toBe("none");

    const withPreg = withPregnancy(100);
    withPreg.settings.conceptionChance = 1;
    withPreg.attempts.push({ id: "a2", parents: ["沈砚", "苏晚晴"], mother: "苏晚晴", round: 1, day: 1, checkAfterRound: 1, status: "pending" });
    const busy = resolveConceptions(withPreg, { round: 3, day: 2, chapter: 1, random: () => 0 });
    expect(busy.family.pregnancies[0].status).toBe("active");
    expect(busy.conceived).toHaveLength(0);
    expect(busy.family.pregnancies.filter((p) => p.status === "active")).toHaveLength(1);
  });
});

describe("怀孕与出生", () => {
  it("到预产期出生一次，重复推进不重复生孩子", () => {
    const first = advanceFamilyTime({ ledger: withPregnancy(100), day: 100, chapter: 2, round: 4 });
    expect(first.births).toHaveLength(1);
    expect(first.family.children[0].name).toBeNull();
    expect(first.family.pregnancies[0].status).toBe("born");
    const again = advanceFamilyTime({ ledger: first.family, day: 101, chapter: 2, round: 5 });
    expect(again.births).toHaveLength(0);
    expect(again.family.children).toHaveLength(1);
  });

  it("关闭自动出生后，手动记录出生仍然有效；重复记录不重复生孩子", () => {
    const ledger = withPregnancy(100);
    ledger.settings.autoBirthEnabled = false;
    const automatic = advanceFamilyTime({ ledger, day: 100, chapter: 2, round: 1 });
    expect(automatic.births).toHaveLength(0);
    const manual = advanceFamilyTime({ ledger, day: 100, chapter: 2, round: 1, allowBirth: true });
    expect(manual.births).toHaveLength(1);
    expect(manual.family.pregnancies[0].status).toBe("born");
    const replay = advanceFamilyTime({ ledger: manual.family, day: 100, chapter: 2, round: 1, allowBirth: true });
    expect(replay.births).toHaveLength(0);
    expect(replay.family.children).toHaveLength(1);
  });

  it("跳年后补记 1/8/18 岁事件，但只保留一个当前阶段", () => {
    let result = advanceFamilyTime({ ledger: withPregnancy(10), day: 10, chapter: 1, round: 1 });
    result = advanceFamilyTime({ ledger: result.family, day: 10 + 360 * 20, chapter: 4, round: 2 });
    expect(result.family.children[0].age).toBe(20);
    expect(result.family.children[0].stage).toBe("adult");
    const stages = result.family.events.filter((e) => e.type === "stage" && /已满/.test(e.text));
    expect(stages.map((e) => e.text)).toHaveLength(3);
    const again = advanceFamilyTime({ ledger: result.family, day: 10 + 360 * 21, chapter: 4, round: 3 });
    expect(again.stageChanges).toHaveLength(0);
    expect(again.family.events.filter((e) => /已满 18 岁/.test(e.text))).toHaveLength(1);
  });

  it("起名后标记 named/cardCreated，重复确认不重复追加事件", () => {
    const born = advanceFamilyTime({ ledger: withPregnancy(10), day: 10, chapter: 1, round: 1 }).family;
    const id = born.children[0].id;
    const named = markChildNamed(born, id, "沈念苏", true);
    expect(named.children[0]).toMatchObject({ name: "沈念苏", named: true, cardCreated: true });
    const again = markChildNamed(named, id, "沈念苏", true);
    expect(again.events.filter((e) => e.type === "naming")).toHaveLength(1);
  });

  it("孕期进度有上限，超过预产期仍显示剩余 0", () => {
    const p = withPregnancy(100).pregnancies[0];
    expect(pregnancyProgress(p, 50, 100).percent).toBe(49);
    expect(pregnancyProgress(p, 500, 100).remaining).toBe(0);
  });
});

describe("账本兼容", () => {
  it("旧账本没有 family 也能归一化；家庭字段经 narrative 读写不丢", () => {
    const old = normalizeLedger(emptyLedger());
    expect(old.family).toBeUndefined();
    const family = withPregnancy(100);
    const next = normalizeLedger({ ...old, family });
    expect(next.family?.pregnancies).toHaveLength(1);
    expect(next.family?.settings.pregnancyDays).toBe(280);
    const bad = normalizeFamily({ children: [{ id: "x" }], settings: { pregnancyDays: 1 } });
    expect(bad.children).toHaveLength(0);
    expect(bad.settings.pregnancyDays).toBe(30);
  });

  it("上限不裁活跃孕期、未取名孩子和未成年子女", () => {
    const activePreg = { id: "active", mother: "苏", parents: ["沈", "苏"], conceivedDay: 1, dueDay: 9999, status: "active" };
    const children = [
      ...Array.from({ length: 120 }, (_, i) => ({
        id: `adult${i}`, name: `成人${i}`, parents: ["沈", "苏"], mother: "苏", sex: "男",
        birthDay: 1, birthChapter: 1, birthRound: 1, age: 30, named: true, cardCreated: true,
      })),
      { id: "minor", name: "孩子", parents: ["沈", "苏"], mother: "苏", sex: "女", birthDay: 1, birthChapter: 1, birthRound: 1, age: 8, named: true, cardCreated: true },
    ];
    const normalized = normalizeFamily({ pregnancies: [activePreg], children });
    expect(normalized.pregnancies.some((p) => p.id === "active")).toBe(true);
    expect(normalized.children.some((c) => c.id === "minor")).toBe(true);
    expect(normalized.children.filter((c) => c.id.startsWith("adult"))).toHaveLength(100);
  });

  it("连续三章无日期变化，第三章收束保底长一岁；重复收束不叠加", () => {
    let family = normalizeFamily(null);
    family.children.push({
      id: "fc1", name: "沈念", parents: ["沈砚", "苏晚晴"], mother: "苏晚晴", sex: "女",
      birthDay: 1, birthChapter: 1, birthRound: 1, age: 0, stage: "child", named: true, cardCreated: true,
    });
    for (const chapter of [1, 2]) {
      const result = advanceFamilyTime({ ledger: family, day: 2, chapter, round: 2, chapterClosed: true });
      family = result.family;
      expect(result.fallbackGrowth).toBe(false);
    }
    const third = advanceFamilyTime({ ledger: family, day: 2, chapter: 3, round: 2, chapterClosed: true });
    expect(third.fallbackGrowth).toBe(true);
    expect(third.family.children[0].age).toBe(1);
    expect(third.family.children[0].bonusYears).toBe(1);
    const replay = advanceFamilyTime({ ledger: third.family, day: 2, chapter: 3, round: 2, chapterClosed: true });
    expect(replay.fallbackGrowth).toBe(false);
    expect(replay.family.children[0].age).toBe(1);
    const fourth = advanceFamilyTime({ ledger: replay.family, day: 2, chapter: 4, round: 2, chapterClosed: true });
    expect(fourth.family.children[0].age).toBe(1);
  });

  it("明确三年跳跃优先，重放同一轮不重复加岁，真实跨日会重置停滞计数", () => {
    let family = normalizeFamily(null);
    family.children.push({
      id: "fc1", name: "沈念", parents: ["沈砚", "苏晚晴"], mother: "苏晚晴", sex: "女",
      birthDay: 1, birthChapter: 1, birthRound: 1, age: 0, stage: "child", named: true, cardCreated: true,
    });
    const first = advanceFamilyTime({
      ledger: family, day: 2 + 3 * 360, chapter: 1, round: 8, elapsedYears: 3, timeKey: "turn:1:8",
    });
    expect(first.family.children[0].age).toBe(3);
    expect(first.family.time.elapsedYears).toBe(3);
    const replay = advanceFamilyTime({
      ledger: first.family, day: 2 + 3 * 360, chapter: 1, round: 8, elapsedYears: 3, timeKey: "turn:1:8",
    });
    expect(replay.family.children[0].age).toBe(3);
    expect(replay.family.time.elapsedYears).toBe(3);
    // 第 2 章又翻一日，继续算有变化；随后第 3、4、5 章停在同一日，第 5 章才保底。
    const second = advanceFamilyTime({ ledger: replay.family, day: 3 + 3 * 360, chapter: 2, round: 2, chapterClosed: true });
    expect(second.family.children[0].age).toBe(3);
    const third = advanceFamilyTime({ ledger: second.family, day: 3 + 3 * 360, chapter: 3, round: 2, chapterClosed: true });
    expect(third.family.children[0].age).toBe(3);
    const fourth = advanceFamilyTime({ ledger: third.family, day: 3 + 3 * 360, chapter: 4, round: 2, chapterClosed: true });
    expect(fourth.family.children[0].age).toBe(3);
    const fifth = advanceFamilyTime({ ledger: fourth.family, day: 3 + 3 * 360, chapter: 5, round: 2, chapterClosed: true });
    expect(fifth.family.children[0].age).toBe(4);
  });

  it("回看旧章不会把已观察章号拉回，也不会重复触发保底", () => {
    let family = normalizeFamily(null);
    for (const chapter of [1, 2]) {
      family = advanceFamilyTime({ ledger: family, day: 2, chapter, round: 2, chapterClosed: true }).family;
    }
    const third = advanceFamilyTime({ ledger: family, day: 2, chapter: 3, round: 2, chapterClosed: true });
    expect(third.fallbackGrowth).toBe(true);
    const back = advanceFamilyTime({ ledger: third.family, day: 2, chapter: 2, round: 1, chapterClosed: true });
    expect(back.family.time.lastObservedChapter).toBe(3);
    expect(back.fallbackGrowth).toBe(false);
  });

  it("保底不加给尚未出生的孩子；旧档首次接入不追溯补岁", () => {
    const old = normalizeFamily({ children: [{
      id: "old", name: "旧孩", parents: ["沈", "苏"], mother: "苏", sex: "男",
      birthDay: 1, birthChapter: 1, birthRound: 1, age: 0, named: true, cardCreated: true,
    }] });
    const first = advanceFamilyTime({ ledger: old, day: 2, chapter: 8, round: 2, chapterClosed: true });
    expect(first.fallbackGrowth).toBe(false);
    expect(first.family.children[0].age).toBe(0);
  });

  it("合并新旧账本时保留已取名和入卡状态，不被回合旧快照退回", () => {
    const old = withPregnancy(100);
    const latest = structuredClone(old);
    latest.children.push({
      id: "fc1", name: "沈念", parents: ["沈砚", "苏晚晴"], mother: "苏晚晴", sex: "女",
      birthDay: 1, birthChapter: 1, birthRound: 1, age: 0, stage: "child", named: true, cardCreated: true,
    });
    const merged = mergeFamilyLedgers(latest, old);
    expect(merged.children[0]).toMatchObject({ id: "fc1", name: "沈念", named: true, cardCreated: true });
  });
});

describe("家事玩法 v3.37.0：怀孕概率 · 血脉存疑 · 魔丸 · 天资继承 · 教养", () => {
  it("recordDualAttempt 的 chance 覆盖默认概率：chance=1 必怀、chance=0 永不怀", () => {
    const base = normalizeFamily(null);
    const sure = recordDualAttempt(base, { parents: ["沈", "苏"], mother: "苏", round: 2, day: 5, chance: 1 });
    const yes = resolveConceptions(sure.family, { round: 6, day: 6, chapter: 1, random: () => 0.99 });
    expect(yes.conceived).toHaveLength(1);
    const never = recordDualAttempt(base, { parents: ["沈", "苏"], mother: "苏", round: 2, day: 5, chance: 0 });
    const no = resolveConceptions(never.family, { round: 6, day: 6, chapter: 1, random: () => 0 });
    expect(no.conceived).toHaveLength(0);
  });

  it("生父存疑（unknownFather）：孕期记 fatherKnown=false 并列出可能的生父", () => {
    const base = normalizeFamily(null);
    const a = recordDualAttempt(base, { parents: ["苏", "沈"], mother: "苏", round: 2, day: 5, chance: 1, unknownFather: true });
    const b = recordDualAttempt(a.family, { parents: ["苏", "顾"], mother: "苏", round: 3, day: 6, chance: 1, unknownFather: true });
    const res = resolveConceptions(b.family, { round: 6, day: 7, chapter: 1, random: () => 0 });
    expect(res.conceived).toHaveLength(1);
    const p = res.family.pregnancies.find((x) => x.status === "active")!;
    expect(p.fatherKnown).toBe(false);
    expect(p.fatherCandidates).toEqual(expect.arrayContaining(["沈", "顾"]));
  });

  it("单一生父且无多人：fatherKnown=true", () => {
    const base = normalizeFamily(null);
    const a = recordDualAttempt(base, { parents: ["沈", "苏"], mother: "苏", round: 2, day: 5, chance: 1 });
    const res = resolveConceptions(a.family, { round: 6, day: 6, chapter: 1, random: () => 0 });
    const p = res.family.pregnancies.find((x) => x.status === "active")!;
    expect(p.fatherKnown).not.toBe(false);
    expect(p.fatherCandidates).toBeUndefined();
  });

  it("parentTalentSigns：从本事/称号里取短而具体的两条；空则给「根骨清奇」", () => {
    expect(parentTalentSigns({ abilities: ["太虚剑诀：已至第七重", "炼丹"], title: "清虚真人" })).toEqual(["太虚剑诀", "炼丹"]);
    expect(parentTalentSigns({ role: "普通人" })).toEqual(["根骨清奇"]);
    expect(parentTalentSigns(null)).toEqual(["根骨清奇"]);
  });

  it("inheritTalents：父母各取一份，偶有重复只留一份；魔丸降世另加「魔丸」", () => {
    const father = { abilities: ["剑术"] };
    const mother = { abilities: ["医术"] };
    expect(inheritTalents(father, mother, () => 0)).toEqual(["剑术", "医术"]);
    expect(inheritTalents(father, mother, () => 0, true)).toEqual(["剑术", "医术", "魔丸"]);
    expect(inheritTalents({ abilities: ["剑术"] }, { abilities: ["剑术"] }, () => 0)).toEqual(["剑术"]);
  });

  it("出生：omenForBirth 命中 → omen/fate=魔丸降世 并发 omen 事件；talentsForChild 写入孩子天资", () => {
    const preg = withPregnancy(10);
    preg.settings.autoAvatarEnabled = false;
    const res = advanceFamilyTime({
      ledger: preg, day: 10, chapter: 1, round: 1, allowBirth: true,
      sexForChild: () => "男",
      omenForBirth: () => true,
      talentsForChild: () => ["剑术", "魔丸"],
    });
    expect(res.births).toHaveLength(1);
    const child = res.births[0];
    expect(child.omen).toBe(true);
    expect(child.fate).toBe("魔丸降世");
    expect(child.talents).toEqual(["剑术", "魔丸"]);
    expect(res.family.events.some((e) => e.type === "birth" && e.text.includes("魔丸降世"))).toBe(true);
    expect(res.discoveries.some((d) => d.includes("魔丸降世"))).toBe(true);
  });

  it("出生未命中 omen 时不带异象；默认天资为空", () => {
    const preg = withPregnancy(10);
    preg.settings.autoAvatarEnabled = false;
    const res = advanceFamilyTime({ ledger: preg, day: 10, chapter: 1, round: 1, allowBirth: true, omenForBirth: () => false });
    expect(res.births[0].omen).toBeUndefined();
    expect(res.births[0].fate).toBeUndefined();
  });

  it("nurtureChild：未取名拒绝；每个方向累计；满 3 次化为「X·小成」且只给一次；满 9 次不再长", () => {
    const preg = withPregnancy(10);
    preg.settings.autoAvatarEnabled = false;
    const born = advanceFamilyTime({ ledger: preg, day: 10, chapter: 1, round: 1, allowBirth: true });
    const childId = born.births[0].id;
    let family = born.family;

    const unnamed = nurtureChild(family, { childId, track: "武艺", day: 11, chapter: 1, round: 2 });
    expect(unnamed.reason).toContain("先给孩子取名");
    expect(unnamed.family.children[0].nurture).toBeUndefined();

    family = markChildNamed(family, childId, "阿团", true);
    const bad = nurtureChild(family, { childId, track: "绣花", day: 11, chapter: 1, round: 2 });
    expect(bad.reason).toContain("没有这个教养方向");

    let gainedAt = 0;
    for (let i = 1; i <= 3; i++) {
      const r = nurtureChild(family, { childId, track: "武艺", day: 11 + i, chapter: 1, round: 2 + i });
      family = r.family;
      if (r.gained) gainedAt = i;
      if (i === 2) expect(r.gained).toBeUndefined();
    }
    expect(gainedAt).toBe(3);
    const child = family.children.find((c) => c.id === childId)!;
    expect(child.nurture?.["武艺"]).toBe(3);
    expect(child.talents).toContain("武艺·小成");
    expect(family.events.some((e) => e.type === "nurture" && e.text.includes("习得「武艺·小成」"))).toBe(true);

    let last = family;
    for (let i = 4; i <= 9; i++) last = nurtureChild(last, { childId, track: "武艺", day: 20 + i, chapter: 2, round: 3 + i }).family;
    const capped = nurtureChild(last, { childId, track: "武艺", day: 40, chapter: 2, round: 20 });
    expect(capped.reason).toContain("不必再催");
    expect(capped.family.children.find((c) => c.id === childId)?.nurture?.["武艺"]).toBe(9);
    expect(capped.family.children.find((c) => c.id === childId)?.talents?.filter((t) => t === "武艺·小成")).toHaveLength(1);
  });

  it("normalizeFamily 读得回 omenChance / 孩子天资 / 教养账 / 血脉存疑", () => {
    const raw = {
      settings: { omenChance: 0.12 },
      children: [{ id: "c1", name: "阿团", mother: "苏", parents: ["苏", "沈"], sex: "男", age: 1, stage: "infant", bornDay: 1, bornChapter: 1, named: true, fatherKnown: false, fatherCandidates: ["沈", "顾"], talents: ["剑术", "魔丸"], omen: true, fate: "魔丸降世", nurture: { 武艺: 2 } }],
    };
    const f = normalizeFamily(raw);
    expect(f.settings.omenChance).toBe(0.12);
    expect(f.children[0].talents).toEqual(["剑术", "魔丸"]);
    expect(f.children[0].nurture?.["武艺"]).toBe(2);
    expect(f.children[0].fatherKnown).toBe(false);
    expect(f.children[0].fatherCandidates).toEqual(["沈", "顾"]);
    expect(f.settings.omenChance).toBeLessThanOrEqual(0.5);
    expect(normalizeFamily({ settings: { omenChance: 9 } }).settings.omenChance).toBe(0.5);
  });
});