import { describe, it, expect } from "vitest";
import {
  ultimateEligibility,
  buildUltimateDraftPrompt,
  parseUltimateDraft,
  shouldSwapUltimate,
  bestUltimateArt,
  nextUltimateSwap,
} from "./ultimate-persona";

describe("必杀资格：红标 / 分水岭 / 登堂 占一才行", () => {
  it("普通路人没有任何资格", () => {
    expect(ultimateEligibility({ name: "路人甲", role: "路人", personality: "怯懦" })).toEqual({
      eligible: false,
      reasons: [],
    });
  });
  it("红标：角色卡打红标，或对玩家敌意（好感 ≤ -20）", () => {
    expect(ultimateEligibility({ mark: "red" }).reasons).toContain("红标");
    expect(ultimateEligibility({ name: "陆云" }, { affection: -30 }).reasons).toContain("红标");
    expect(ultimateEligibility({ name: "陆云" }, { level: "敌意" }).eligible).toBe(true);
  });
  it("分水岭：剧情转折位 / 高境界强者", () => {
    expect(ultimateEligibility({ watershed: true }).reasons).toContain("分水岭");
    expect(ultimateEligibility({ realm: "元婴" }).eligible).toBe(true);
  });
  it("登堂：任一门武学练到登堂（xp ≥ need）", () => {
    const sheet = { study: { lessons: [{ name: "追风剑", source: "teach", xp: 3, need: 3 }] } };
    expect(ultimateEligibility(sheet).reasons).toContain("登堂");
    const half = { study: { lessons: [{ name: "追风剑", source: "teach", xp: 2, need: 4 }] } };
    expect(ultimateEligibility(half).eligible).toBe(false);
  });
  it("powerPanel.arts 到了登堂档也算", () => {
    expect(ultimateEligibility({ powerPanel: { arts: [{ name: "一阳指", mastery: "登堂" }] } }).eligible).toBe(true);
  });
});

describe("自我介绍式提示词（大模型以本人身份写）", () => {
  it("含 名号/性情/执念 与规矩：第一人称、第一句、不写系统词", () => {
    const { system, prompt } = buildUltimateDraftPrompt({
      name: "沈青",
      sheet: { role: "剑客", personality: "孤傲", desire: "胜过一次那个人", abilities: ["追风剑"] },
    });
    expect(system).toContain("你就是沈青");
    expect(system).toContain("第一人称");
    expect(system).toContain("只回这一句");
    expect(prompt).toContain("胜过一次那个人");
    expect(prompt).toContain("第一次亮出真本事");
  });
  it("换招：带上新招名与旧宣言，让模型换一句", () => {
    const { prompt } = buildUltimateDraftPrompt({
      name: "沈青",
      sheet: {},
      occasion: "换招",
      previous: "我有一剑，可斩天下人。",
      newArt: "一阳指",
    });
    expect(prompt).toContain("换招");
    expect(prompt).toContain("一阳指");
    expect(prompt).toContain("我有一剑，可斩天下人。");
  });
});

describe("输出清洗", () => {
  it("去引号、去角色名前缀、取第一行、限 30 字", () => {
    expect(parseUltimateDraft("沈青：「我有一剑，可斩天下人。」")).toBe("我有一剑，可斩天下人");
    expect(parseUltimateDraft("\n\n“这一刀，只问生死。”\n解释：……")).toBe("这一刀，只问生死");
    expect(parseUltimateDraft("一".repeat(60)).length).toBe(30);
    expect(parseUltimateDraft("")).toBe("");
  });
});

describe("换招：找到更好的必杀才换", () => {
  const old = { art: "追风剑", line: "追风一剑，问过天下。", force: 6 };
  it("手上没有必杀 → 换上", () => {
    expect(shouldSwapUltimate(undefined, { name: "追风剑", force: 6 })).toBe(true);
  });
  it("同一个招 → 不换", () => {
    expect(shouldSwapUltimate(old, { name: "追风剑", force: 9, mastery: "登堂" })).toBe(false);
  });
  it("新招登堂且劲道不低 → 换；没登堂或更弱 → 不换", () => {
    expect(shouldSwapUltimate(old, { name: "一阳指", force: 8, mastery: "登堂" })).toBe(true);
    expect(shouldSwapUltimate(old, { name: "一阳指", force: 8, mastery: "渐熟" })).toBe(false);
    expect(shouldSwapUltimate(old, { name: "一阳指", force: 3, mastery: "登堂" })).toBe(false);
  });
});

describe("自动换招：读完角色卡就能定「该不该换、换成哪门」", () => {
  const sheetWith = (arts: Array<{ name: string; mastery: string }>, ultimate?: Record<string, unknown>) => ({
    realm: "后天",
    powerPanel: { arts },
    ...(ultimate ? { ultimate } : {}),
  });

  it("没有登堂的招就不是必杀人选（被动心法也不算）", () => {
    expect(bestUltimateArt(sheetWith([{ name: "一阳指", mastery: "熟习" }]))).toBeNull();
    expect(bestUltimateArt(sheetWith([{ name: "九阳真经", mastery: "登堂" }]))).toBeNull();
    expect(nextUltimateSwap(sheetWith([{ name: "追风刺", mastery: "渐熟" }]))).toBeNull();
  });

  it("登堂的几门里挑劲道最高的", () => {
    const s = sheetWith([
      { name: "追风刺", mastery: "登堂" },
      { name: "断念拳", mastery: "登堂" },
      { name: "一阳指", mastery: "熟习" },
    ]);
    const best = bestUltimateArt(s);
    expect(best?.name).toBe("断念拳");
    expect(best!.force).toBeGreaterThan(0);
  });

  it("还没定过必杀但有登堂的招 → 给出该选的招（prevArt 为空）", () => {
    const s = sheetWith([{ name: "断念拳", mastery: "登堂" }]);
    const swap = nextUltimateSwap(s);
    expect(swap).toMatchObject({ art: "断念拳" });
    expect(swap?.prevArt).toBeUndefined();
  });

  it("手上那门已是最强的 → 不换", () => {
    const s = sheetWith([{ name: "断念拳", mastery: "登堂" }], { art: "断念拳", force: 20, line: "一拳断念。" });
    expect(nextUltimateSwap(s)).toBeNull();
  });

  it("学成了更厉害的新招（登堂且劲道更高）→ 自动换到新招，带着旧必杀名", () => {
    const s = sheetWith(
      [
        { name: "追风刺", mastery: "登堂" },
        { name: "断念拳", mastery: "登堂" },
      ],
      { art: "追风刺", force: 13, line: "追风一刺。" },
    );
    const swap = nextUltimateSwap(s);
    expect(swap).toMatchObject({ art: "断念拳", prevArt: "追风刺" });
  });

  it("新招还没登堂或劲道不如旧的 → 不换", () => {
    const notMastered = sheetWith(
      [
        { name: "追风刺", mastery: "登堂" },
        { name: "断念拳", mastery: "初学" },
      ],
      { art: "追风刺", force: 13 },
    );
    expect(nextUltimateSwap(notMastered)).toBeNull();
    const weaker = sheetWith(
      [
        { name: "断念拳", mastery: "登堂" },
        { name: "一阳指", mastery: "登堂" },
      ],
      { art: "断念拳", force: 20 },
    );
    expect(nextUltimateSwap(weaker)).toBeNull();
  });
});
