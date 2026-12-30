import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildPersonalRulesBlock } from "./personal-rules";
import { buildGameSystemPrompt } from "./game-prompts";

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

/** 2026-12-24 真实存档快照（inspect-training-rules.mjs 只读取出）：阮白在暗牢第 17 章 */
const REAL_SHEET = {
  name: "阮白",
  gender: "女",
  attire: {
    restraints: ["gag", "blindfold", "collar"],
    marks: Array.from({ length: 8 }, (_, i) => ({ id: `m${i}`, text: "鞭痕" })),
  },
  relationState: { axes: { affection: 37, trust: 78, desire: 46, fear: 100 } },
  worldStats: { corruption: 6, sexPartners: 0, exposureCount: 1, lastNote: "周伯递来粗布短褂，遮住侧目视线" },
  trainingState: {
    taming: 78, pride: 2, resistance: 6, mood: 75, fear: 100, dependency: 30, spoiling: 16,
    rules: ["no_orgasm", "humility"],
    customRules: ["对任何人说话首先自称母狗"],
  },
};

describe("v3.96.0 · 主角个人规矩与状态块（送进正文推演）", () => {
  it("真实存档：自定规矩 + 调教规矩 + 调教状态 + 身体限制全进同一块，口径是必须遵守", () => {
    const block = buildPersonalRulesBlock("阮白", REAL_SHEET);
    // 自定规矩
    expect(block).toContain("最高优先级，高于文风与场景氛围");
    expect(block).toContain("「对任何人说话首先自称母狗」");
    expect(block).toContain("每一句由阮白说出口的话");
    expect(block).toContain("不许只写过一次就改回原样");
    expect(block).toContain("不许装忘");
    // 不再给「害羞忘了」的示范出口
    expect(block).not.toContain("好害羞，不想自称");
    // 内置调教规矩（真实数据里生效的两条）
    expect(block).toContain("「禁止高潮」");
    expect(block).toContain("不得写到高潮/泄身");
    expect(block).toContain("「必须谦卑」");
    expect(block).toContain("低眉顺眼");
    expect(block).not.toContain("不许自慰"); // 没开这条就不许凭空多出来
    // 调教状态
    expect(block).toContain("驯服 78/100");
    expect(block).toContain("自尊 2/100");
    expect(block).toContain("抵抗 6/100");
    expect(block).toContain("畏惧 100/100");
    expect(block).toContain("依赖 30/100");
    expect(block).toContain("这些数值绝不写进正文");
    // 身体限制（沿用 buildSelfAwarenessContext）
    expect(block).toContain("此刻身体与限制");
    expect(block).toContain("口中堵着口球");
    expect(block).toContain("无法清晰吐字");
    expect(block).toContain("双眼被蒙住");
    expect(block).toContain("堕落值 6/100");
    expect(block).toContain("性欲 25/100"); // axes.desire 46 * 0.55 = 25.3 → 25（旧代码只读顶层 desire → 恒 0）
  });

  it("没有规矩也没有状态：返回空串，绝不污染普通 prompt", () => {
    expect(buildPersonalRulesBlock("路人甲", {})).toBe("");
    expect(buildPersonalRulesBlock("路人甲", { name: "路人甲" })).toBe("");
    expect(buildPersonalRulesBlock("", REAL_SHEET)).toBe("");
  });

  it("只有调教状态、没有规矩：仍列状态与身体，但不编造自定规矩", () => {
    const block = buildPersonalRulesBlock("青鸾", {
      trainingState: { taming: 10, pride: 80, resistance: 90, rules: [], customRules: [] },
    });
    expect(block).toContain("尚未驯服");
    expect(block).toContain("抵抗强烈");
    expect(block).not.toContain("自定规矩");
    expect(block).not.toContain("正在生效的调教规矩");
  });

  it("昏倒 / 麻木 / 露出癖成型 / 高性欲都化成正文口径", () => {
    const block = buildPersonalRulesBlock("阮白", {
      ...REAL_SHEET,
      trainingState: { ...REAL_SHEET.trainingState, fainted: true, numb: true, exhibitionism: "active", climaxGauge: 82, stamina: 8 },
    });
    expect(block).toContain("此刻昏迷：不能行动、不能说话");
    expect(block).toContain("已陷入麻木");
    expect(block).toContain("露出癖已成型");
    expect(block).toContain("高潮值 82/100");
    expect(block).toContain("濒临高潮");
    expect(block).toContain("体力 8/100（见底");
  });

  it("接线：主线把块钉在用户消息最末尾；开篇也合并主角卡并注入同一块", () => {
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain('import { buildPersonalRulesBlock } from "./personal-rules";');
    // 主线：ctx 构建 + 末尾追加
    expect(engine).toContain("if (personalBlock) ctx.personalRulesBlock = personalBlock;");
    expect(engine).toContain("(ctx.personalRulesBlock ? `\\n\\n${ctx.personalRulesBlock}` : \"\")");
    // 角色卡合并：主线与开篇共用
    expect(engine).toContain("const charsWithSheets = mergeCharactersWithSheets(characters, sagaSheets, saga.playAsName);");
    expect(engine).toContain("mergeCharactersWithSheets(characters, openingSheets, sagaPlayAs?.playAsName ?? null)");
    // 开篇：个人块在文风注入之后钉到 user 末尾
    expect(engine).toContain("content: `${openingUserFinal}${openingPersonalBlock ? `\\n\\n${openingPersonalBlock}` : \"\"}`");
    expect(engine).toContain("...(openingAwareBlock ? { attireBoard:");
    // 旧的「害羞忘了」示范从正文角色列表口头禅里拿掉
    const prompts = read("src/core/game/game-prompts.ts");
    expect(prompts).toContain("自定规矩（必须遵守，不是可选表演）");
    expect(prompts).not.toContain("例如心里想“好害羞，不想自称……”");
    expect(prompts).not.toContain("若因为害羞、抗拒、忘记而违反");
    expect(read("src/core/game/types.ts")).toContain("personalRulesBlock?: string;");
  });

  it("真实 system prompt：角色列表里主角的自定规矩改成「必须遵守」口径，诱导违规的示范已消失", () => {
    const prompt = buildGameSystemPrompt({
      bookName: "白兔炉鼎：神君们为我征伐", chapterTitle: "第17章 骨灯问夜",
      outline: null, existingContent: null, worldLore: [], previousTurns: [], entities: [], items: [],
      currentRound: 7, totalWords: 4653, maxWords: 3000, plotProgress: 0,
      narrativeMode: "god", playAsName: "阮白",
      characters: [{ name: "阮白", role: "炉鼎", currentStatus: "alive", briefDescription: "", customRules: ["对任何人说话首先自称母狗"] }],
    } as any);
    expect(prompt).toContain("自定规矩（必须遵守，不是可选表演）");
    expect(prompt).toContain("「对任何人说话首先自称母狗」");
    expect(prompt).toContain("不许只写过一次就改回原样");
    expect(prompt).toContain("不许装忘");
    expect(prompt).not.toContain("例如心里想“好害羞，不想自称……”");
    expect(prompt).not.toContain("若因为害羞、抗拒、忘记而违反");
  });
});
