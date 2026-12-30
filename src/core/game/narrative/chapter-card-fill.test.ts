import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  CHAPTER_FILL_CATEGORIES,
  CHAPTER_FILL_SAMPLE_MAX,
  applyChapterCardDrafts,
  buildChapterCardFillPrompt,
  hasEvidenceInChapter,
  parseChapterCardFill,
  sampleChapterForCardFill,
  shouldRunChapterCardFill,
} from "./chapter-card-fill";

describe("chapter-card-fill 每章世界认知增量填表", () => {
  const sampleChapter = [
    "夜雨倾盆，青玄宗禁地裂开一道石门。执事沉声警告：“凡强闯九幽阵者，必折三年寿元，且灵力逆流半个时辰。”",
    "沈砚抬起手中的镇岳印，印背古纹骤然发烫，竟能短暂镇压阵眼暴动。众人这才明白，此印原是上古北境守山之宝。",
    "与此同时，黑风寨残部暗中投靠了天机阁，北境三座关卡一夜易主，从此过关须持天机阁铜牌。",
    "城中传出新规：修道者私斗损毁民宅者，一律由巡夜司剥夺灵石配额并关入静思牢。",
  ].join("\n");

  it("覆盖 12 类硬世界认知，显式排除 character_relationship 与 currency", () => {
    expect(CHAPTER_FILL_CATEGORIES.length).toBe(12);
    expect(CHAPTER_FILL_CATEGORIES).not.toContain("character_relationship");
    expect(CHAPTER_FILL_CATEGORIES).not.toContain("currency");
  });

  it("短章跳过、长章采样控制在预算上限内", () => {
    expect(shouldRunChapterCardFill("太短了").yes).toBe(false);
    expect(shouldRunChapterCardFill(sampleChapter + sampleChapter).yes).toBe(true);
    const huge = "甲".repeat(12000);
    const sampled = sampleChapterForCardFill(huge);
    expect(sampled.length).toBeLessThanOrEqual(CHAPTER_FILL_SAMPLE_MAX + 40);
    expect(sampled).toContain("中略");
  });

  it("解析器：放行有原句凭据的硬认知，拦截关系/货币/废话/无凭据脑补", () => {
    const raw = [
      "CARD|law|九幽阵禁制|强闯九幽阵会折损三年寿元并导致灵力逆流半个时辰|凡强闯九幽阵者，必折三年寿元",
      "CARD|item|镇岳印|上古北境守山之宝，可短暂镇压阵眼暴动|此印原是上古北境守山之宝",
      "CARD|faction|黑风寨|残部已暗中投靠天机阁，北境三座关卡易主，过关须持铜牌|黑风寨残部暗中投靠了天机阁",
      "CARD|character_relationship|沈砚与执事|执事对沈砚产生忌惮|执事沉声警告",
      "CARD|currency|灵石|主角现在还有五百灵石|剥夺灵石配额",
      "CARD|item|一把剑|主角拿着一把普通的剑|沈砚抬起手中的",
      "CARD|history|灭世真神|完全编造的远古神明设定|远古神明降临人间毁灭万界",
    ].join("\n");

    const res = parseChapterCardFill(raw, sampleChapter);
    expect(res.drafts.map((d) => d.title)).toEqual(["九幽阵禁制", "镇岳印", "黑风寨"]);
    expect(res.rejected.some((r) => r.reason === "excluded_cat")).toBe(true);
    expect(res.rejected.some((r) => r.reason === "bad_title")).toBe(true);
    expect(res.rejected.some((r) => r.reason === "no_evidence")).toBe(true);
    expect(hasEvidenceInChapter("强闯九幽阵者必折三年寿元", sampleChapter)).toBe(true);
    expect(hasEvidenceInChapter("完全不存在的虚构句子啊", sampleChapter)).toBe(false);
  });

  it("幂等合并：新卡直接 approved 且法则类自动常驻(depth=2)；同名卡新认知置顶", () => {
    const { drafts } = parseChapterCardFill(
      [
        "CARD|law|九幽阵禁制|强闯折损三年寿元且灵力逆流半个时辰|凡强闯九幽阵者，必折三年寿元",
        "CARD|faction|黑风寨|残部投靠天机阁并接管北境三关|黑风寨残部暗中投靠了天机阁",
      ].join("\n"),
      sampleChapter,
    );
    const first = applyChapterCardDrafts(
      [{ id: "wc_f1", title: "黑风寨", category: "faction", keys: ["黑风寨"], content: "山贼旧部", depth: 3, enabled: true, reviewStatus: "approved", createdRound: 1, source: "entity" }],
      drafts,
      12,
      3,
    );
    expect(first.added).toBe(1);
    expect(first.updated).toBe(1);
    const lawCard = first.cards.find((c) => c.title === "九幽阵禁制")!;
    expect(lawCard.reviewStatus).toBe("approved");
    expect(lawCard.depth).toBe(2); // law 默认常驻
    const facCard = first.cards.find((c) => c.title === "黑风寨")!;
    expect(facCard.content.startsWith("[第3章]")).toBe(true);

    // 同内容再跑一次幂等不重复追加
    const second = applyChapterCardDrafts(first.cards, drafts, 12, 3);
    expect(second.added).toBe(0);
    expect(second.updated).toBe(0);
  });

  it("提示词极简约束 + game-engine 接线顺序（先填表 → 后写章纲）且默认关每轮语义", () => {
    const prompt = buildChapterCardFillPrompt({
      chapterIndex: 3,
      chapterTitle: "禁地风波",
      content: sampleChapter,
      existingCards: [{ title: "黑风寨", category: "faction" }],
    });
    expect(prompt).toContain("只提取「会改变后续写作判断的硬世界认知」");
    expect(prompt).toContain("势力:黑风寨");

    const engine = fs.readFileSync(path.join(process.cwd(), "src/core/game/game-engine.ts"), "utf8");
    expect(engine).toContain('process.env.STORYLOOM_REALTIME_SEMANTIC === "1"');
    const fillIdx = engine.indexOf("await writeChapterWorldCards(endedChapterId)");
    const digestIdx = engine.indexOf("await writeChapterDigest(endedChapterId)", fillIdx);
    expect(fillIdx).toBeGreaterThan(0);
    expect(digestIdx).toBeGreaterThan(fillIdx);
  });
});
