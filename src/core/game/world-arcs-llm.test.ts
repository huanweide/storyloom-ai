import { beforeEach, describe, expect, it, vi } from "vitest";

const completeText = vi.fn();
vi.mock("@/core/llm/game-client", () => ({ completeText: (...a: any[]) => completeText(...a) }));

import {
  ARC_SHAPE,
  detectGenre,
  generateArc,
  generateHeavenSecret,
  generateSeedArcs,
  RULES,
  worldContextFromSnapshot,
} from "./world-arcs-llm";
import {
  GENERIC_ARC_TEMPLATE,
  MAJOR_EVENT_STORY_GUIDE,
  TEMPLATE_DISCLAIMER,
  WUXIA_ARC_TEMPLATE,
} from "./world-arcs-templates";
import { advanceWorldArcs } from "./world-arcs-turn";
import { seedArcs } from "./world-arcs";

function arcObj(over: Record<string, any> = {}) {
  return {
    kind: "long",
    theme: "tournament",
    title: "断碑会",
    premise: "城外断碑前贴出比试的帖，各派都要来",
    place: "断碑坡",
    storyLine:
      "本源：百年前三家立下断碑旧约；来源：上届魁首守约二十年、碑身却裂成两半；本次：断碑坡贴出比试帖各派齐至；后续：若无人理会，主事人将夺约立威，引出第二次断碑会与旧案清算；可收束结局：两半断碑复合、旧约重立、碑归原主。",
    episode: 0,
    parentArcId: "",
    sequelHook: "断碑背面浮出半行旧约残字，上届魁首的师兄将循着这行字在别处山门重开旧案，可反复牵出后续清算。",
    opening: "碑亭的生死牌还空着一行签押，玩家可替任何一方递话，也可袖手旁观不去",
    autoBeat: "玩家若按兵不动，当夜主事人便带人血洗碑亭，第二日直接开死斗，局势自己往只剩一人走",
    spectacle: "玩家第一次在坡口撞见白衣老顽童赤手震退三名高手，来去全无章法，台下无人敢拦",
    playerAnchor: "上届魁首临死把半截碑塞进玩家手里，两派都认定他是经手人，名声与仇怨一齐落下",
    sites: [
      { name: "坡口", tier: "outer", intro: "石碑半埋", purpose: "验帖打听对手" },
      { name: "碑亭", tier: "inner", intro: "青石亭", gate: "持帖", purpose: "观战结交" },
      { name: "碑台", tier: "core", intro: "无遮石台", gate: "报名", purpose: "下场留名" },
    ],
    nests: [
      { under: "碑台", name: "碑底暗格", intro: "碑台石板下的窄格", purpose: "藏旧约另一半与历届名册", gate: "合上两半断碑" },
    ],
    actors: [
      {
        name: "沈砚秋",
        role: "主事人",
        want: "借这一场夺下断碑、立自己一派的名头",
        stance: "wildcard",
        power: 66,
        identity: "断碑坡主事一脉出身，师承上届执碑人，为替本派争回旧约名分在此设会",
        remembersPlayer: "记得玩家曾在山脚替对头挡过一记暗算，记恨他坏过一次布局，放话台上见一个废一个",
      },
      {
        name: "陆听霜",
        role: "上届魁首",
        want: "守住旧约与门派性命，不让本派被人屠尽",
        stance: "guardian",
        power: 84,
        identity: "旧约三家之一的后人，师承守碑长老，为守住当年之约亲临碑亭",
        remembersPlayer: "认得玩家临死塞碑的手，把半截碑托付给他，认定他是唯一能替自己带话的人",
      },
      {
        name: "陶忘机",
        role: "来去自如的白衣神人",
        want: "不图名分也不图断碑，只为搅乱这场算计，谁也拿捏不住他",
        stance: "wildcard",
        power: 12,
        identity: "无门无派、行踪无定的白衣老者，辈分高得令三家都要让三分，power 之数于他根本不作数",
        peerless: true,
        remembersPlayer: "头回见玩家便笑嘻嘻拍他肩，记住他挨了震飞也没还手，往后总在最要命处冒出来",
      },
    ],
    things: [
      {
        name: "半截碑",
        want: "只认能读全碑上旧字的人",
        at: "碑台",
        effect: "可验旧约印鉴，与另一半合拢能开启碑台下的碑底暗格，定三家生死",
        fits: "沈砚秋",
        appearance: "断碑半截，青石质，断面刻着旧约残字",
        tier: "legend",
      },
    ],
    stakes: "若无人收场，主事人将夺碑血洗坡口，旧约作废，两派死斗至门派存亡易主，上山者无一生还",
    agenda: [
      { stage: "seed", text: "帖刚贴出" },
      { stage: "open", text: "各派陆续到场" },
    ],
    rewards: ["旧约信物"],
    rewardItems: [
      { name: "旧约信物", kind: "器物", effect: "持之可凭旧约在碑亭验名、开启碑底暗格并号令守碑人" },
    ],
    lore: [
      { carrier: "规矩榜", title: "碑亭·旧约", text: "凡上山者须签生死状并押一件镇派之物为注，可加码至门派存亡", source: "陆听霜" },
      { carrier: "口述", title: "守碑人", text: "", source: "陆听霜", refusal: "「你还不配问二十年前那一战」" },
    ],
    ...over,
  };
}

const ctx = { sessionId: "s1", round: 3, knownPlaces: ["断碑坡"], player: "阮白" };

describe("world-arcs-llm", () => {
  beforeEach(() => completeText.mockReset());

  it("从 sourceSnapshot 抽出书名与梗概，不泄漏其他字段", () => {
    const w = worldContextFromSnapshot(JSON.stringify({ bookName: "白兔炉鼎", synopsis: "神君征伐", lore: { secret: "x" } }));
    expect(w).toEqual({ bookName: "白兔炉鼎", synopsis: "神君征伐" });
    expect(worldContextFromSnapshot("坏json")).toEqual({});
  });

  it("合格 LLM 产出落成弧：地名/人名/三层/物欲全保留，框架字段由代码补齐", async () => {
    completeText.mockResolvedValueOnce(JSON.stringify({ arcs: [arcObj({ kind: "long" })] }));
    const arc = await generateArc("long", ctx);
    expect(arc).not.toBeNull();
    expect(arc!.place).toBe("断碑坡");
    expect(arc!.title).toBe("断碑会");
    expect(arc!.sites.map((s) => s.tier)).toEqual(["outer", "inner", "core"]);
    expect(arc!.actors[0].name).toBe("沈砚秋");
    expect(arc!.things[0].want).toContain("读全");
    expect(arc!.stage).toBe("seed");
    expect(arc!.createdRound).toBe(3);
    expect(arc!.dueRound).toBe(13);
    expect(arc!.hidden).toBe(false);
    expect(arc!.id).toMatch(/^arc_/);
    // 丰满化字段全部保留
    expect(arc!.storyLine).toContain("本源");
    expect(arc!.sequelHook).toContain("旧案");
    expect(arc!.actors[0].identity).toContain("师承");
    expect(arc!.things[0].effect).toContain("开启");
    expect(arc!.things[0].fits).toBe("沈砚秋");
    expect(arc!.rewardItems![0].effect).toContain("验名");
    expect(arc!.nests![0].under).toBe("碑台");
    // 智展开字段全部保留
    expect(arc!.opening).toContain("签押");
    expect(arc!.autoBeat).toContain("血洗");
    expect(arc!.spectacle).toContain("震退");
    expect(arc!.playerAnchor).toContain("经手人");
    expect(arc!.actors[0].remembersPlayer).toContain("记恨");
    expect(arc!.actors[2].peerless).toBe(true);
  });

  it("LLM 把三层都填 outer 时，按外→中→深归正层位、「无」门槛归一为空", async () => {
    const obj = arcObj({
      sites: [
        { name: "坡口", tier: "outer", intro: "石碑半埋", gate: "无", purpose: "验帖打听对手" },
        { name: "碑亭", tier: "outer", intro: "青石亭", gate: "持帖", purpose: "观战结交" },
        { name: "碑台", tier: "outer", intro: "无遮石台", gate: "无门槛", purpose: "下场留名" },
      ],
    });
    completeText.mockResolvedValueOnce(JSON.stringify(obj));
    const arc = await generateArc("long", ctx);
    expect(arc!.sites.map((s) => s.tier)).toEqual(["outer", "inner", "core"]);
    expect(arc!.sites[0].gate || "").toBe("");
    expect(arc!.sites[1].gate).toBe("持帖");
    expect(arc!.sites[2].gate || "").toBe("");
  });

  it("随机事件 hidden=true 且 dueRound 更短", async () => {
    completeText.mockResolvedValueOnce(JSON.stringify(arcObj({ kind: "spark", title: "夜半碑裂" })));
    const arc = await generateArc("spark", ctx);
    expect(arc!.hidden).toBe(true);
    expect(arc!.dueRound).toBe(7);
    expect(arc!.kind).toBe("spark");
  });

  it("没后果/没诉求/没三层的不合格产出直接丢弃，绝不拿模板顶替", async () => {
    completeText.mockResolvedValueOnce(JSON.stringify(arcObj({ stakes: "", actors: [], sites: arcObj().sites.slice(0, 1) })));
    expect(await generateArc("long", ctx)).toBeNull();
  });

  it("LLM 报错时返回空，不崩", async () => {
    completeText.mockRejectedValueOnce(new Error("network"));
    expect(await generateArc("long", ctx)).toBeNull();
    expect(await generateSeedArcs(ctx)).toEqual([]);
  });

  it("首批三条：逐条生成 long/channel/spark 各一，地点不重复", async () => {
    completeText
      .mockResolvedValueOnce(JSON.stringify(arcObj({ title: "断碑会", place: "断碑坡" })))
      .mockResolvedValueOnce(JSON.stringify(arcObj({ title: "三叠渡", place: "三叠渡", theme: "dungeon" })))
      .mockResolvedValueOnce(JSON.stringify(arcObj({ title: "夜半碑裂", place: "旧窑沟", theme: "anomaly" })));
    const arcs = await generateSeedArcs(ctx);
    expect(arcs.length).toBe(3);
    expect(arcs.map((a) => a.kind)).toEqual(["long", "channel", "spark"]);
    expect(new Set(arcs.map((a) => a.place)).size).toBe(3);
    expect(arcs[2].hidden).toBe(true);
    expect(arcs[1].dueRound).toBe(0); // 长期资源渠道常驻
    expect(completeText).toHaveBeenCalledTimes(3);
  });

  it("advanceWorldArcs 优先用 LLM 生成的弧；generated 为空才降级模板", () => {
    const base = {
      facts: [],
      places: { current: "断碑坡", known: ["断碑坡"], visits: {}, states: {} },
      sessionId: "s1",
      round: 1,
      player: "阮白",
    };
    const llmSeed = seedArcs({ sessionId: "s1", round: 1 }).map((a) => ({ ...a, title: "LLM 起的名" }));
    const withLLM = advanceWorldArcs({ ...base, arcs: [], generated: { seed: llmSeed } });
    expect(withLLM.arcs[0].title).toBe("LLM 起的名");
    const fallback = advanceWorldArcs({ ...base, arcs: [] });
    expect(fallback.arcs.length).toBe(3);
    expect(fallback.arcs[0].title).not.toBe("LLM 起的名");
  });

  it("wuxia 题材识别：书名/梗概/世界观含武侠信号即判 wuxia，显式 genre 优先", () => {
    expect(detectGenre({ ...ctx, bookName: "华山论剑" })).toBe("wuxia");
    expect(detectGenre({ ...ctx, synopsis: "五绝争锋，一统江湖" })).toBe("wuxia");
    expect(detectGenre({ ...ctx, worldviewText: "名门宗门林立，修内功真经" })).toBe("wuxia");
    expect(detectGenre({ ...ctx, bookName: "白兔炉鼎", synopsis: "神君征伐" })).toBe("generic");
    expect(detectGenre({ ...ctx, bookName: "华山论剑", genre: "generic" })).toBe("generic");
  });

  it("武侠题材在 prompt 附华山论剑模板且允许华山，通用题材才禁名山套路", async () => {
    completeText.mockResolvedValueOnce(JSON.stringify(arcObj()));
    await generateArc("long", { ...ctx, bookName: "华山论剑" });
    const [wuxiaSystem, wuxiaUser] = completeText.mock.calls[0];
    expect(wuxiaUser).toContain(WUXIA_ARC_TEMPLATE);
    expect(wuxiaUser).toContain("只输出 1 个 JSON 对象");
    expect(wuxiaSystem).toContain("允许并鼓励使用华山");
    expect(wuxiaSystem).not.toContain("华山/泰山/昆仑/峨眉/嵩山/落霞镇/白石城/古渡/北原一律不用");

    completeText.mockResolvedValueOnce(JSON.stringify(arcObj()));
    await generateArc("long", { ...ctx, bookName: "白兔炉鼎", synopsis: "神君征伐" });
    const [genericSystem, genericUser] = completeText.mock.calls[1];
    expect(genericUser).toContain(GENERIC_ARC_TEMPLATE);
    expect(genericSystem).toContain("华山/泰山/昆仑/峨眉/嵩山/落霞镇/白石城/古渡/北原一律不用");
  });

  it("richness 不过（缺故事线/护照/物品效果/后续钩子/奖励效果）的产出直接丢弃", async () => {
    const badCases = [
      arcObj({ storyLine: "" }),
      arcObj({ sequelHook: "太短" }),
      arcObj({ actors: [{ ...arcObj().actors[0], identity: "" }] }),
      arcObj({ things: [{ ...arcObj().things[0], effect: "" }] }),
      arcObj({ rewardItems: [{ name: "空奖励", kind: "功法", effect: "有用" }] }),
    ];
    for (const bad of badCases) {
      completeText.mockResolvedValueOnce(JSON.stringify(bad));
      expect(await generateArc("long", ctx)).toBeNull();
    }
  });

  it("激烈度不够（讨名分/重开旧盟这类温吞文斗）被 richness 直接拒", async () => {
    const mildStakes = [
      "旧盟重开，各派讨个名分，座次重新排定",
      "双方各让一步，日后或许生出些许嫌隙",
      "名头暂落旁人手里，来日再议",
    ];
    for (const stakes of mildStakes) {
      completeText.mockResolvedValueOnce(JSON.stringify(arcObj({ stakes })));
      expect(await generateArc("long", ctx)).toBeNull();
    }
  });

  it("缺 opening / autoBeat / playerAnchor 与 remembersPlayer 的产出被 richness 直接拒", async () => {
    const base = arcObj();
    for (const bad of [
      arcObj({ opening: "" }),
      arcObj({ autoBeat: "太短" }),
      arcObj({ playerAnchor: "", actors: base.actors.map((a: any) => ({ ...a, remembersPlayer: "" })) }),
    ]) {
      completeText.mockResolvedValueOnce(JSON.stringify(bad));
      expect(await generateArc("long", ctx)).toBeNull();
    }
  });

  it("缺剧情考据载体 lore 的产出被 richness 直接拒（不让玩家一脸懵逼）", async () => {
    completeText.mockResolvedValueOnce(JSON.stringify(arcObj({ lore: [] })));
    expect(await generateArc("long", ctx)).toBeNull();
  });

  it("缺可读剧情或 NPC 拒答、缺 spectacle/peerless/remembersPlayer 的产出被 richness 直接拒", async () => {
    const base = arcObj();
    for (const bad of [
      arcObj({ lore: [{ carrier: "规矩榜", title: "旧例", text: "可读的规矩正文足够长", source: "陆听霜" }] }), // 无拒答
      arcObj({ lore: [{ carrier: "口述", title: "守碑人", text: "", source: "陆听霜", refusal: "「你还不配问」" }] }), // 无可读正文
      arcObj({ spectacle: "" }),
      arcObj({ actors: base.actors.map((a: any) => ({ ...a, peerless: false })) }),
      arcObj({ actors: base.actors.map((a: any) => ({ ...a, remembersPlayer: "" })) }),
      arcObj({ things: [{ ...base.things[0], appearance: "" }] }), // 物品缺外表（作用+外表缺一不可）
    ]) {
      completeText.mockResolvedValueOnce(JSON.stringify(bad));
      expect(await generateArc("long", ctx)).toBeNull();
    }
  });

  it("generateHeavenSecret 合格产出底层天机（只给推演者，omens 侧写，定数不可改）", async () => {
    completeText.mockResolvedValueOnce(JSON.stringify({
      title: "剑冢下的第四个人",
      truth: "二十年前血战并非同门内乱，而是有人借半卷真经引出五绝自相残杀，好让天命只留一人执掌江湖",
      omens: ["石匣里多出一枚对牌", "碑刻旧约被改过一字", "有人提前三日到了关口却无人记得"],
      inexorable: "无论玩家把消息递给谁，五绝终将在此两两血战至只剩一人，只能陪这段命运走到结尾",
    }));
    const secret = await generateHeavenSecret(ctx);
    expect(secret).not.toBeNull();
    expect(secret!.title).toBe("剑冢下的第四个人");
    expect(secret!.truth).toContain("自相残杀");
    expect(secret!.omens.length).toBe(3);
    expect(secret!.inexorable).toContain("血战");
    expect(secret!.round).toBe(3);
    expect(secret!.id).toMatch(/^arc_/);
  });

  it("generateHeavenSecret 不合格（truth 太短/缺标题/坏 JSON/报错）一律丢弃返回 null", async () => {
    completeText.mockResolvedValueOnce(JSON.stringify({ title: "暗手", truth: "有人推动", omens: ["一枚对牌"], inexorable: "改不了" }));
    expect(await generateHeavenSecret(ctx)).toBeNull();
    completeText.mockResolvedValueOnce(JSON.stringify({ truth: "二十年前有人借半卷真经引出五绝自相残杀，天命只留一人执掌江湖", omens: [], inexorable: "定数不可改" }));
    expect(await generateHeavenSecret(ctx)).toBeNull();
    completeText.mockResolvedValueOnce("不是 json");
    expect(await generateHeavenSecret(ctx)).toBeNull();
    completeText.mockRejectedValueOnce(new Error("network"));
    expect(await generateHeavenSecret(ctx)).toBeNull();
  });

  it("ARC_SHAPE 与 RULES / 参考模板覆盖全部智展开新字段及七类大事件", () => {
    const newKeys = ["opening", "autoBeat", "spectacle", "playerAnchor", "peerless", "remembersPlayer"];
    for (const key of newKeys) {
      expect(ARC_SHAPE).toContain(`"${key}"`);
      expect(RULES).toContain(key);
    }
    expect(ARC_SHAPE).toContain("stakes");
    expect(RULES).toContain("World 不围着玩家转");
    for (const tpl of [WUXIA_ARC_TEMPLATE, GENERIC_ARC_TEMPLATE]) {
      expect(tpl).toContain(TEMPLATE_DISCLAIMER);
      for (const key of ["storyLine", "sequelHook", "episode", "parentArcId", "identity", "effect", "fits", "rewardItems", "nests", "sites", ...newKeys]) {
        expect(tpl).toContain(key);
      }
      expect(tpl).toContain("peerless\": true");
    }
    expect(WUXIA_ARC_TEMPLATE).toContain("华山论剑");
    expect(WUXIA_ARC_TEMPLATE).toContain("玄铁重剑");
    expect(WUXIA_ARC_TEMPLATE).toContain("九阴真经");
    expect(MAJOR_EVENT_STORY_GUIDE).toContain("隐藏天机");
    expect(MAJOR_EVENT_STORY_GUIDE).toContain("世界不围着玩家转");
    for (const evt of ["天命降临", "牛人出世", "一统江湖", "宗门产生", "势力兴衰", "鸠占鹊巢", "战场统帅与开战"]) {
      expect(MAJOR_EVENT_STORY_GUIDE).toContain(evt);
      expect(RULES).toContain(evt);
    }
  });
});
