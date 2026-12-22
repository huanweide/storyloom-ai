import { describe, expect, it } from "vitest";
import { buildFallbackOptions, buildPostBattleOptions, fillFallbackOptions } from "./fallback-options";

describe("场景化兜底选项", () => {
  it("优先使用正文里出现的人物、地点和物品，而不是万能探索", () => {
    const opts = buildFallbackOptions({
      narrative: "灰狼在溪边停下，周恒的声音从远处传来。你握紧断匕。",
      entities: [
        { name: "灰狼", type: "character" },
        { name: "周恒", type: "character" },
        { name: "断匕", type: "item" },
      ],
      place: "溪涧",
    });
    expect(opts.length).toBeGreaterThanOrEqual(2);
    expect(opts.some(o => o.text.includes("灰狼"))).toBe(true);
    expect(opts.some(o => o.text.includes("溪涧"))).toBe(true);
    expect(opts.some(o => /继续向前探索|与身边的人交谈/.test(o.text))).toBe(false);
  });

  it("没有实体时仍给可用的通用选项", () => {
    const opts = buildFallbackOptions({ narrative: "四周一片漆黑。", entities: [] });
    expect(opts.length).toBeGreaterThanOrEqual(2);
    expect(opts.every(o => o.text.length > 4)).toBe(true);
  });

  it("亲近戏里不再冒出「找隐蔽处」「离开是非之地」——给关系向的动作（v3.27.0）", () => {
    const opts = buildFallbackOptions({
      narrative: "你跨坐到墨渊腿上，手臂环住他的颈，仰起脸把唇贴上去。墨渊的掌心覆上你的后腰，力道不轻。",
      entities: [{ name: "墨渊", type: "character" }],
      place: "揽月殿",
    });
    expect(opts[0].text).toContain("墨渊");
    expect(opts[0].text).toMatch(/迎着.*目光/);
    const all = opts.map(o => o.text).join("|");
    expect(all).toMatch(/靠得更近|退开半步/);
    expect(all).not.toMatch(/隐蔽处|离开这片是非之地|屏住呼吸/);
  });

  it("纯对话戏给「把话挑明」；不再用「留意…周旋」「屏住呼吸」这类万能句", () => {
    const opts = buildFallbackOptions({
      narrative: "「你要怎么罚，我都认。」墨渊没有应声，只把玉简搁在案上。",
      entities: [{ name: "墨渊", type: "character" }],
      place: "揽月殿",
    });
    const all = opts.map(o => o.text).join("|");
    expect(all).toMatch(/把话挑明|把听到的话.*掂量/);
    expect(all).not.toMatch(/留意.*的动向|屏住呼吸|是非之地/);
  });

  it("模型只给了 1 个有效选项：保留它并补齐到 4 条，序号重排、文本去重（v3.27.0）", () => {
    const fallback = buildFallbackOptions({
      narrative: "「你要怎么罚，我都认。」墨渊没有应声。",
      entities: [{ name: "墨渊", type: "character" }],
      place: "揽月殿",
    });
    const keep = { index: 1, text: fallback[0].text }; // 与兜底第一条同文，测试去重
    const merged = fillFallbackOptions([{ index: 1, text: "你抬头看着墨渊，等他开口" }, keep], fallback);
    expect(merged.length).toBeLessThanOrEqual(4);
    expect(merged[0].text).toBe("你抬头看着墨渊，等他开口");
    expect(merged[1].text).toBe(keep.text);
    expect(new Set(merged.map((o) => o.text)).size).toBe(merged.length);
    expect(merged.map((o) => o.index)).toEqual(merged.map((_, i) => i + 1));
    // 空数组 → 直接就是兜底四条
    const fromZero = fillFallbackOptions<{ index: number; text: string }>([], fallback);
    expect(fromZero.length).toBe(4);
    expect(fallback.length).toBe(4);
    expect(fromZero[0].index).toBe(1);
  });
});

describe("战后选项", () => {
  it("左方获胜后不再让玩家继续已经结束的攻击", () => {
    const opts = buildPostBattleOptions({ left: ["沈砚"], right: ["周恒"], outcome: "left" });
    expect(opts).toHaveLength(4);
    expect(opts[0].text).toContain("周恒");
    expect(opts.join("")).not.toMatch(/抢先出手|接他三招|继续攻击/);
  });

  it("右方优势与言和给不同的善后行动", () => {
    const lose = buildPostBattleOptions({ left: ["沈砚"], right: ["周恒"], outcome: "right" });
    const draw = buildPostBattleOptions({ left: ["沈砚"], right: ["周恒"], outcome: "draw" });
    expect(lose[0].text).toContain("观察周恒");
    expect(draw[0].text).toContain("把话说明");
  });
});
