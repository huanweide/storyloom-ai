import { describe, it, expect } from "vitest";
import { practiceTogether, tier, resolvedSkills, techniquesOf, pointsOfCard } from "./practice";
import { parseIntimacyDraft, buildIntimacyRecord } from "./intimacy-memory";
import { composePortraitPrompt } from "./avatar";
function pair(): Record<string, any> {
  return {
    甲: {
      name: "甲",
      age: 23,
      cultivation: { points: 119 },
      abilities: ["剑术"],
      cityMemory: ["赴约"],
      avatarVersion: 3,
    },
    乙: { name: "乙", age: "二十", ageYears: 24, realm: "筑基" },
  };
}
const record = buildIntimacyRecord({
  round: 1,
  at: 0,
  ...parseIntimacyDraft(JSON.stringify({ partners: ["乙"], acts: ["足交", "oral", "kiss", "kiss"] }))!,
})!;
describe("共用本事与角色卡", () => {
  it("双方每项只练一次，多个技法共用一笔修为，破境保留原字段", () => {
    const sheets = pair(),
      skills = resolvedSkills(record, "", "双方同意", "gained", false);
    expect(skills).toEqual(["foot", "oral", "kiss"]);
    const results = practiceTogether(sheets, ["甲", "乙", "乙"], skills, "s/1", 4)!;
    expect(results.map((r) => r.growth.points)).toEqual([123, 124]);
    expect(sheets.甲).toMatchObject({
      realm: "筑基",
      avatarVersion: 3,
      abilities: ["剑术"],
      cityMemory: ["赴约"],
    });
    expect(techniquesOf(sheets.乙)).toHaveLength(3);
    expect(practiceTogether(sheets, ["甲", "乙"], skills, "s/1", 4)).toBeNull();
    expect(pointsOfCard(sheets.甲)).toBe(123);
  });
  it("下次同技法加成取最高一项，不重复叠加，旧档数值不归零", () => {
    const sheets = pair();
    sheets.甲.cultivation = 100;
    for (let i = 0; i < 3; i++) practiceTogether(sheets, ["甲", "乙"], ["oral", "dual"], String(i), 10);
    expect(pointsOfCard(sheets.甲)).toBe(132);
    expect(tier(3)).toMatchObject({ label: "入门", bonus: 2, next: 5 });
    expect(tier(5).bonus).toBe(4);
    expect(tier(10).next).toBeNull();
  });
  it("意图、失败、推断、强迫和无回执都不教会技法", () => {
    for (const out of ["fatal", "blocked", "unknown"])
      expect(resolvedSkills(record, "", "", out, true)).toEqual([]);
    expect(resolvedSkills(record, "强迫", "", "gained", true)).toEqual([]);
    expect(resolvedSkills({ ...record, inferred: true }, "", "", "gained", false)).toEqual([]);
    expect(resolvedSkills(null, "邀请双修", "对方应下明日邀约", "gained", true)).toEqual([]);
    expect(resolvedSkills(null, "邀请", "", "gained", false)).toEqual([]);
  });
  it("明确未成年、在押、死亡整组不写；未填年龄默认视为成年", () => {
    for (const flag of [
      { ageYears: 17 },
      { dead: true },
      { minor: true },
      { relationState: { imprisoned: true } },
      { family: { age: 12, stage: "child", childId: "a" } },
    ]) {
      const sheets = pair();
      Object.assign(sheets.乙, flag);
      expect(practiceTogether(sheets, ["甲", "乙"], ["dual"], "s/2", 18)).toBeNull();
      expect(sheets.甲.practice).toBeUndefined();
    }
    const sheets = pair();
    delete sheets.乙.age;
    delete sheets.乙.ageYears;
    expect(practiceTogether(sheets, ["甲", "乙"], ["dual"], "s/3", 18)).toHaveLength(2);
  });
  it("数字年龄的居民可生成档案提示词", () => expect(composePortraitPrompt(pair().甲)).toContain("23"));
});
