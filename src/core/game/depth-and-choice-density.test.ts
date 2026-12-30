import { describe, expect, it } from "vitest";
import { cardsFromMaterials } from "./materials";
import { buildGameSystemPrompt, splitGameWorldLoreByDepth } from "./game-prompts";
import { choiceDensityDirective, normalizeGameStyle } from "./style-channels";
import type { GameSessionContext } from "./types";

function makeCtx(overrides: Partial<GameSessionContext> = {}): GameSessionContext {
  return {
    bookName: "测试书",
    chapterTitle: "第一章",
    outline: null,
    existingContent: null,
    characters: [],
    worldLore: [],
    previousTurns: [],
    entities: [],
    items: [],
    currentRound: 1,
    totalWords: 0,
    maxWords: 4000,
    plotProgress: 0,
    ...overrides,
  };
}

describe("游戏模式：0-4 层级真注入 + 取消 150 字/8 条硬截断 + 选项密度三档", () => {
  it("materials.ts 尊重显式 depth 0/1/2/4，且不再截断到 500 字", () => {
    const longRule = "铁律：不得违背因果。".repeat(80); // 800 字
    const res = cardsFromMaterials({
      lore: [
        { title: "零层铁律", category: "custom", depth: 0, content: longRule },
        { title: "一层前置", category: "custom", depth: 1, content: "保持冷峻短句。" },
        { title: "二层常驻", category: "custom", depth: 2, content: "世界常驻设定。" },
        { title: "四层背景", category: "law", depth: 4, content: "远古旧史。" },
      ],
    });
    const byTitle = Object.fromEntries(res.cards.map((c) => [c.title, c]));
    expect(byTitle["零层铁律"]?.depth).toBe(0);
    expect(byTitle["零层铁律"]?.content.length).toBe(longRule.length);
    expect(byTitle["一层前置"]?.depth).toBe(1);
    expect(byTitle["二层常驻"]?.depth).toBe(2);
    expect(byTitle["四层背景"]?.depth).toBe(4);
  });

  it("buildGameSystemPrompt 完整保留超过 150 字的禁令与超过 8 条设定，并按层级分放", () => {
    const puzzleRule =
      "全书叙事铁律：阿飞永远只能拿到事件的一部分——声音、影子、气味、物证、旁人半句话——剩下部分由他的信任和想象自动补完。读者通过阿飞的视角获取信息，但每章末尾或关键节点，叙事会短暂滑向阿飞不在场的视角，展示他错过的那部分真相，形成读者大于阿飞的信息差。拼图不打碎他的忠诚，而是让忠诚本身成为遮眼布——他越信任林仙儿，越会为每个可疑痕迹找到合理解释。爽感来自读者比主角多知道一块拼图时的焦灼与背德快感。禁止阿飞在前期任何场景中亲眼目击完整画面。";

    const lore = [
      { title: "第0层强效禁令", content: "最高优先级：绝不剧透真凶。", depth: 0 },
      { title: "第1层指令前规则", content: "叙事节奏慢半拍。", depth: 1 },
      { title: "限知叙事·拼图结构", content: puzzleRule, depth: 2 },
      ...Array.from({ length: 10 }, (_, i) => ({
        title: `背景设定${i + 1}`,
        content: `这是第 ${i + 1} 条背景内容。`,
        depth: 3,
      })),
    ];

    const buckets = splitGameWorldLoreByDepth(lore);
    expect(buckets.depth0Block).toContain("绝不剧透真凶");
    expect(buckets.depth1Block).toContain("叙事节奏慢半拍");
    expect(buckets.depth2Block).toContain("禁止阿飞在前期任何场景中亲眼目击完整画面");

    const prompt = buildGameSystemPrompt(makeCtx({ worldLore: lore }));
    expect(prompt).toContain("禁止阿飞在前期任何场景中亲眼目击完整画面");
    expect(prompt).toContain("背景设定10"); // 突破旧 slice(0, 8)
    expect(prompt).toContain("指令上方强效规则");
    // 第 0 层留给 userPrompt 末尾，不混进 system 中间
    expect(prompt).not.toContain("第0层强效禁令");
  });

  it("选项密度三档：多选择 / 平衡 / 少选择，normalizeGameStyle 正常保留", () => {
    expect(normalizeGameStyle({ choiceDensity: "many" }).choiceDensity).toBe("many");
    expect(normalizeGameStyle({ choiceDensity: "few" }).choiceDensity).toBe("few");
    expect(normalizeGameStyle({ choiceDensity: "invalid" }).choiceDensity).toBe("balanced");

    expect(choiceDensityDirective("many")).toContain("4-6");
    expect(choiceDensityDirective("balanced")).toContain("3-4");
    expect(choiceDensityDirective("few")).toContain("1-2");

    expect(buildGameSystemPrompt(makeCtx({ choiceDensity: "many" }))).toContain("4-6 个编号选项");
    expect(buildGameSystemPrompt(makeCtx({ choiceDensity: "few" }))).toContain("1-2 个高张力的关键抉择");
  });
});
