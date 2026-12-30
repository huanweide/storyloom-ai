import { describe, it, expect } from "vitest";
import {
  SOCIAL_KINDS,
  SOCIAL_KIND_LABEL,
  buildSocialIntent,
  describeSocialKind,
  isSocialKind,
  type SocialIntentInput,
  type SocialKind,
} from "./social-intent";

const ATTEMPT =
  "这只是一次尝试：若被拒绝、被挡下、被打断或失败，只写这一步没成与原因；意图保留——不换对象、不改立场、不改写成别的走向。";

function header(label: string): string {
  return `【${label} · 推演意图（只是意图与推演建议，不是既定事实，也不是必须逐字照抄的台词）】`;
}

/** 阮白 → 墨渊 的默认输入；各用例只补自己关心的字段 */
function mk(kind: SocialKind, extra: Partial<SocialIntentInput> = {}): SocialIntentInput {
  return { kind, actorName: "阮白", targetName: "墨渊", ...extra };
}

describe("常量与 describeSocialKind", () => {
  it("五种 kind 与标签：说话 / 切磋 / 杀死 / 赠送 / 交易", () => {
    expect(SOCIAL_KINDS).toEqual(["speak", "spar", "kill", "gift", "trade"]);
    expect(SOCIAL_KIND_LABEL).toEqual({
      speak: "说话",
      spar: "切磋",
      kill: "杀死",
      gift: "赠送",
      trade: "交易",
    });
    for (const k of SOCIAL_KINDS) expect(isSocialKind(k)).toBe(true);
    expect(isSocialKind("dance")).toBe(false);
    expect(isSocialKind(null)).toBe(false);
  });

  it("describeSocialKind 给每种一句话说明；非法值不抛错、返回兜底文案", () => {
    expect(describeSocialKind("speak")).toContain("说话");
    expect(describeSocialKind("speak")).toContain("当面对话");
    expect(describeSocialKind("spar")).toContain("不是杀人");
    expect(describeSocialKind("kill")).toContain("不是既定死亡");
    expect(describeSocialKind("gift")).toContain("回礼");
    expect(describeSocialKind("gift")).toContain("未收下不算已给");
    expect(describeSocialKind("trade")).toContain("还价");
    expect(describeSocialKind("trade")).toContain("未成交前物品不转移");
    for (const k of SOCIAL_KINDS) expect(describeSocialKind(k)).toContain(SOCIAL_KIND_LABEL[k]);

    expect(() => describeSocialKind("dance" as unknown as SocialKind)).not.toThrow();
    expect(describeSocialKind("dance" as unknown as SocialKind)).toBe("未知的互动类型。");
  });
});

describe("五种 kind：各自的意图头、对象、要素与关键约束", () => {
  it("speak：当面对墨渊开口，想说的话只是意图，不是既定台词", () => {
    const t = buildSocialIntent(mk("speak", { text: "今晚月色不错，要不要一起走走？" }));
    expect(t.startsWith(header("说话"))).toBe(true);
    expect(t).toContain("阮白当面对墨渊开口，想说的是：「今晚月色不错，要不要一起走走？」");
    expect(t).toContain("不是已经说出口的既定事实");
    expect(t).toContain("不要原文照抄成固定台词");
    expect(t).toContain("写出对方的回应");
    expect(t).toContain(ATTEMPT);
  });

  it("spar：当面的武艺 / 法术比试；胜负未定、不是杀人", () => {
    const t = buildSocialIntent(mk("spar"));
    expect(t.startsWith(header("切磋"))).toBe(true);
    expect(t).toContain("阮白想与墨渊当面切磋武艺 / 法术");
    expect(t).toContain("这是当面的武艺 / 法术比试意图");
    expect(t).toContain("由正文按双方实力、状态与处境推演——胜负未定");
    expect(t).toContain("只是比试，不是杀人");
    expect(t).toContain("不要写成取对方性命、致残或死亡");
    expect(t).toContain(ATTEMPT);
  });

  it("kill：动了杀意、想动手；成败与后果由正文推演，不是既定死亡", () => {
    const t = buildSocialIntent(mk("kill"));
    expect(t.startsWith(header("杀死"))).toBe(true);
    expect(t).toContain("阮白对墨渊动了杀意，想动手杀了墨渊");
    expect(t).toContain("这是杀意与动手的意图");
    expect(t).toContain("不是既定死亡");
    expect(t).toContain("不要预设已经得手或对方已死");
    expect(t).toContain("由正文按处境、双方实力与判定推演");
    expect(t).toContain(ATTEMPT);
  });

  it("gift：递出礼物；对方可收 / 不收 / 回礼，未收下不算已给", () => {
    const t = buildSocialIntent(mk("gift", { items: ["玉佩"] }));
    expect(t.startsWith(header("赠送"))).toBe(true);
    expect(t).toContain("阮白想把玉佩当面送给墨渊");
    expect(t).toContain("这是递出某物的意图");
    expect(t).toContain("墨渊可以收下、不收、推辞或回礼");
    expect(t).toContain("未收下之前不算已给，物品不转移");
    expect(t).toContain(ATTEMPT);
  });

  it("trade：讨价还价的开局 / 报价；可还价、拒绝或接受；未成交前物品不转移", () => {
    const t = buildSocialIntent(
      mk("trade", { items: ["三枚灵石"], terms: ["换你那柄青锋剑"] }),
    );
    expect(t.startsWith(header("交易"))).toBe(true);
    expect(t).toContain("阮白想与墨渊做一笔交易——这是讨价还价的开局 / 报价");
    expect(t).toContain("- 阮白这边拿出的东西 / 报价：三枚灵石");
    expect(t).toContain("- 附带条件 / 想要的回报 / 承诺：换你那柄青锋剑");
    expect(t).toContain("对方可以还价、拒绝或接受");
    expect(t).toContain("未明确成交之前不得视为已成交，物品不转移，承诺也不作数");
    expect(t).toContain(ATTEMPT);
  });
});

describe("text：空 / 超长 / 只当意图", () => {
  it("speak 没写话 → 不生成（空字符串）", () => {
    expect(buildSocialIntent(mk("speak"))).toBe("");
    expect(buildSocialIntent(mk("speak", { text: "" }))).toBe("");
    expect(buildSocialIntent(mk("speak", { text: "  \n\t " }))).toBe("");
  });

  it("spar / kill 没写提示词也能生成最小意图（没有「玩家写的提示词」那一行）", () => {
    const spar = buildSocialIntent(mk("spar"));
    expect(spar.length).toBeGreaterThan(0);
    expect(spar).not.toContain("玩家写的提示词");
    const kill = buildSocialIntent(mk("kill", { text: "   " }));
    expect(kill.length).toBeGreaterThan(0);
    expect(kill).not.toContain("玩家写的提示词");
  });

  it("非 speak 的 text 写进提示词一行；空 text 不写", () => {
    const t = buildSocialIntent(mk("kill", { text: "趁他转身时动手，别惊动旁人" }));
    expect(t).toContain("- 玩家写的提示词（只是意图，不是已经发生的事）：趁他转身时动手，别惊动旁人");
    expect(buildSocialIntent(mk("kill", { text: "" }))).not.toContain("玩家写的提示词");
  });

  it("text 超过 400 字被截断为 399 字 + 省略号（总长 400）", () => {
    const long = "a".repeat(500);
    const t = buildSocialIntent(mk("speak", { text: long }));
    expect(t).toContain("「" + "a".repeat(399) + "…」");
    expect(t).not.toContain("a".repeat(400));
  });

  it("text 里的换行 / 多余空白被压成单个空格，不改动文字本身", () => {
    const t = buildSocialIntent(mk("speak", { text: "  今日\n\n风  大\t，别走远  " }));
    expect(t).toContain("「今日 风 大 ，别走远」");
  });
});

describe("items / terms：拼接、去重、截断、上限", () => {
  it("trade 的 items 与 terms 按「；」拼接，都写进意图", () => {
    const t = buildSocialIntent(
      mk("trade", {
        items: ["三枚灵石", "一柄旧剑"],
        terms: ["我欠你人情，替你杀一个人", "加上你的座上宾身份"],
      }),
    );
    expect(t).toContain("- 阮白这边拿出的东西 / 报价：三枚灵石；一柄旧剑");
    expect(t).toContain("- 附带条件 / 想要的回报 / 承诺：我欠你人情，替你杀一个人；加上你的座上宾身份");
  });

  it("非 trade 的 terms 写成附带条件 / 承诺（只是意图，尚未成立）", () => {
    const t = buildSocialIntent(mk("gift", { items: ["玉佩"], terms: ["下次陪我去藏经阁"] }));
    expect(t).toContain("- 附带条件 / 承诺（只是意图，尚未成立）：下次陪我去藏经阁");
  });

  it("items / terms 最多取前 6 项，第 7 项不进意图", () => {
    const items = Array.from({ length: 8 }, (_, i) => `物${i + 1}`);
    const terms = Array.from({ length: 8 }, (_, i) => `条${i + 1}`);
    const t = buildSocialIntent(mk("trade", { items, terms }));
    expect(t).toContain("物1；物2；物3；物4；物5；物6");
    expect(t).not.toContain("物7");
    expect(t).toContain("条1；条2；条3；条4；条5；条6");
    expect(t).not.toContain("条7");
  });

  it("每一项超过 60 字被截成 59 字 + 省略号", () => {
    const t = buildSocialIntent(mk("gift", { items: ["甲".repeat(80)] }));
    expect(t).toContain("甲".repeat(59) + "…");
    expect(t).not.toContain("甲".repeat(60));
  });

  it("重复项去重（含首尾空白）；空项 / 非数组安全忽略", () => {
    const t = buildSocialIntent(
      mk("trade", { items: ["灵石", "灵石", "  灵石  "], terms: ["", "  ", "条件"] }),
    );
    expect(t).toContain("- 阮白这边拿出的东西 / 报价：灵石\n");
    expect(t.match(/灵石/g)?.length).toBe(1);
    expect(t).toContain("- 附带条件 / 想要的回报 / 承诺：条件");

    const junk = mk("trade", { items: undefined, terms: undefined, text: "空手谈" });
    expect(() => buildSocialIntent(junk)).not.toThrow();
  });
});

describe("地点：place（玩家选择）/ currentPlace（此刻所在）/ 都没有", () => {
  it("选了 place：安排在这一幕，可从当前处前往；currentPlace + timeLabel 写成「此刻在」", () => {
    const t = buildSocialIntent(
      mk("kill", { place: "神君门外", currentPlace: "藏经阁", timeLabel: "第3日·午" }),
    );
    expect(t).toContain(
      "- 地点（玩家选择）：神君门外——正文要把这一幕安排在神君门外（可从当前处前往）；",
    );
    expect(t).toContain("- 此刻在：藏经阁（第3日·午）。");
    expect(t).not.toContain("玩家没有指定");
  });

  it("没选 place：不写「地点（玩家选择）」，写明由正文按当前处境决定", () => {
    const t = buildSocialIntent(mk("spar", { currentPlace: "藏经阁" }));
    expect(t).not.toContain("地点（玩家选择）");
    expect(t).toContain("- 地点：玩家没有指定——由正文按当前处境决定这一幕发生在哪里。");
    expect(t).toContain("- 此刻在：藏经阁。");
    expect(t).not.toContain("（第3日");
  });

  it("没有 place、没有 currentPlace、没有 timeLabel：不写「此刻在」那一行", () => {
    const t = buildSocialIntent(mk("speak", { text: "你好" }));
    expect(t).not.toContain("此刻在");
    expect(t).not.toContain("地点（玩家选择）");
    expect(t).toContain("由正文按当前处境决定");
  });

  it("只有 timeLabel：此刻在 = 所在未详（时间）", () => {
    const t = buildSocialIntent(mk("gift", { items: ["玉佩"], timeLabel: "第3日·酉" }));
    expect(t).toContain("- 此刻在：所在未详（第3日·酉）。");
  });

  it("地点选择对每种 kind 都生效（例：说话、赠送）；place 为空串等于没选", () => {
    const speak = buildSocialIntent(mk("speak", { text: "过来", place: "神君门外" }));
    expect(speak).toContain("正文要把这一幕安排在神君门外");
    const gift = buildSocialIntent(mk("gift", { items: ["玉佩"], place: "揽月殿" }));
    expect(gift).toContain("- 地点（玩家选择）：揽月殿——正文要把这一幕安排在揽月殿");
    const blank = buildSocialIntent(mk("speak", { text: "过来", place: "   " }));
    expect(blank).not.toContain("地点（玩家选择）");
    expect(blank).toContain("由正文按当前处境决定");
  });

  it("setting（环境 / 氛围）写进意图；空则没有这一行", () => {
    const t = buildSocialIntent(mk("spar", { setting: "月黑风高，演武场只剩两人" }));
    expect(t).toContain("- 环境 / 氛围补充：月黑风高，演武场只剩两人");
    expect(buildSocialIntent(mk("spar"))).not.toContain("环境 / 氛围补充");
  });
});

describe("isSelf：自言自语 / 对自己；缺对象；非法 kind 兜底", () => {
  it("isSelf 的自言自语：不写「当面对……开口」", () => {
    const t = buildSocialIntent(mk("speak", { targetName: "阮白", text: "再忍一忍。", isSelf: true }));
    expect(t.startsWith(header("说话"))).toBe(true);
    expect(t).toContain("阮白想自言自语，想说的是：「再忍一忍。」");
    expect(t).not.toContain("当面对阮白开口");
    expect(t).toContain(ATTEMPT);
  });

  it("isSelf 时 targetName 可留空（默认就是自己）", () => {
    const t = buildSocialIntent(mk("speak", { targetName: "", text: "没人听见也罢。", isSelf: true }));
    expect(t).toContain("阮白想自言自语，想说的是：「没人听见也罢。」");
  });

  it("isSelf 的赠送 / 切磋：写成对自己的意图", () => {
    const gift = buildSocialIntent(mk("gift", { targetName: "阮白", isSelf: true, items: ["玉佩"] }));
    expect(gift).toContain("阮白想留给自己一件东西：玉佩");
    const spar = buildSocialIntent(mk("spar", { targetName: "阮白", isSelf: true }));
    expect(spar).toContain("阮白想独自演练、与自己对招（自我切磋）");
  });

  it("targetName 为空且不是 isSelf → 不生成", () => {
    expect(buildSocialIntent(mk("speak", { targetName: "", text: "你好" }))).toBe("");
    expect(buildSocialIntent(mk("kill", { targetName: "   " }))).toBe("");
  });

  it("actorName 留空时用「我」", () => {
    const t = buildSocialIntent({ kind: "spar", actorName: "", targetName: "墨渊" });
    expect(t).toContain("我想与墨渊当面切磋武艺 / 法术");
  });

  it("非法 kind 一律返回空字符串（不抛错、不误发别的意图）", () => {
    expect(buildSocialIntent({ ...mk("speak", { text: "你好" }), kind: "dance" as unknown as SocialKind })).toBe("");
    expect(buildSocialIntent({ ...mk("kill"), kind: undefined as unknown as SocialKind })).toBe("");
    expect(buildSocialIntent(null as unknown as SocialIntentInput)).toBe("");
    expect(buildSocialIntent({} as unknown as SocialIntentInput)).toBe("");
  });

  it("gift / trade 的最小门槛：没内容不生成；有 text 也能单独成立", () => {
    expect(buildSocialIntent(mk("gift"))).toBe("");
    expect(buildSocialIntent(mk("gift", { terms: ["口头承诺"] }))).toBe("");
    expect(buildSocialIntent(mk("trade"))).toBe("");
    expect(buildSocialIntent(mk("trade", { terms: ["事成之后我替你杀一个人"] }))).not.toBe("");

    const giftByText = buildSocialIntent(mk("gift", { text: "把娘留下的玉佩送你" }));
    expect(giftByText).toContain("阮白想把一件东西当面送给墨渊");
    expect(giftByText).toContain("- 玩家写的提示词（只是意图，不是已经发生的事）：把娘留下的玉佩送你");

    const tradeByText = buildSocialIntent(mk("trade", { text: "三枚灵石换你的剑，成不成？" }));
    expect(tradeByText).toContain("这是讨价还价的开局 / 报价");
    expect(tradeByText).toContain("- 玩家写的提示词（只是意图，不是已经发生的事）：三枚灵石换你的剑，成不成？");
  });
});
