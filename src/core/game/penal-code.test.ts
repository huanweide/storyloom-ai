import { describe, it, expect } from "vitest";
import {
  PENAL_VOLUMES,
  PENAL_CODE,
  CRIME_TO_ARTICLE_ID,
  articleForCrime,
  getArticleById,
  listArticlesByVolume,
  searchPenalCode,
  isPocketCrime,
  VERNACULAR_STREET_PROMPT_RULE,
} from "./penal-code";
import { CRIME_KINDS, CRIME_DEFS } from "./justice";
import { CRIME_NAME, buildCourtChatPrompt } from "./justice-trial";

describe("包 2 · 公共《罪名书》全典", () => {
  it("收录 40–60 条分卷古代律典，每条字段完整且 ID 唯一", () => {
    expect(PENAL_CODE.length).toBeGreaterThanOrEqual(40);
    expect(PENAL_CODE.length).toBeLessThanOrEqual(60);
    expect(PENAL_VOLUMES.length).toBeGreaterThanOrEqual(6);

    const ids = new Set<string>();
    const volIds = new Set(PENAL_VOLUMES.map((v) => v.id));
    for (const a of PENAL_CODE) {
      expect(a.id).toBeTruthy();
      expect(ids.has(a.id)).toBe(false);
      ids.add(a.id);
      expect(volIds.has(a.volume)).toBe(true);
      expect(a.volumeName.length).toBeGreaterThan(0);
      expect(a.name.length).toBeGreaterThan(0);
      expect(a.clause.length).toBeGreaterThan(6);
      expect(a.penaltyRange.length).toBeGreaterThan(2);
      expect([1, 2, 3]).toContain(a.severity);
      expect(typeof a.capital).toBe("boolean");
      expect(typeof a.vague).toBe("boolean");
    }
  });

  it("同时包含明确罪名与模糊口袋重罪（如谋逆罪、大不敬、妖言惑众）", () => {
    const names = PENAL_CODE.map((a) => a.name);
    expect(names).toContain("谋逆罪");
    expect(names).toContain("大不敬");
    expect(names).toContain("妖言惑众");

    const pockets = PENAL_CODE.filter((a) => a.vague);
    const clearOnes = PENAL_CODE.filter((a) => !a.vague);
    expect(pockets.length).toBeGreaterThanOrEqual(4);
    expect(clearOnes.length).toBeGreaterThanOrEqual(30);
    expect(isPocketCrime("谋逆罪")).toBe(true);
    expect(isPocketCrime("rumor_panic")).toBe(true);
    expect(isPocketCrime("盗窃罪")).toBe(false);
  });

  it("无缝兼容 justice.ts CrimeKind 与 justice-trial.ts CRIME_NAME", () => {
    for (const kind of CRIME_KINDS) {
      const id = CRIME_TO_ARTICLE_ID[kind];
      expect(id, `缺少映射: ${kind}`).toBeTruthy();
      const art = articleForCrime(kind);
      expect(art.id).toBe(id);
      expect(art.legacyCrime).toBe(kind);
      expect(art.capital).toBe(CRIME_DEFS[kind].capital);
      expect(CRIME_NAME[kind]).toBeTruthy();
      expect(getArticleById(id)?.id).toBe(id);
    }
  });

  it("支持按卷列出与关键字检索", () => {
    const treason = listArticlesByVolume("treason");
    expect(treason.length).toBeGreaterThanOrEqual(6);
    expect(treason.every((a) => a.volume === "treason")).toBe(true);

    const hits = searchPenalCode("受贿");
    expect(hits.some((a) => a.name.includes("受贿"))).toBe(true);

    const scoped = searchPenalCode("谋", "treason");
    expect(scoped.length).toBeGreaterThanOrEqual(1);
    expect(scoped.every((a) => a.volume === "treason")).toBe(true);

    expect(searchPenalCode("绝对不存在的词xyz").length).toBe(0);
  });

  it("街面普通百姓对话提示词约束只讲土话、不背法条", () => {
    expect(VERNACULAR_STREET_PROMPT_RULE).toContain("土话");
    expect(VERNACULAR_STREET_PROMPT_RULE).toContain("不背法条");
    const pr = buildCourtChatPrompt({
      targetName: "周伯",
      targetRoleLabel: "旁听百姓",
      trial: null,
      message: "这犯了哪条律法？",
      chatHistory: [],
      judgeName: "裴肃",
    });
    expect(pr.system).toContain("不背法条");
  });
});
