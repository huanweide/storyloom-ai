import { describe, it, expect } from "vitest";
import {
  adaptBodyTextForGender,
  adaptZoneLabelForGender,
  bodyGenderLabel,
  bodyIntentHeadline,
  buildBodyIntent,
  buildSpeechIntent,
  normalizeBodyGender,
} from "./body-intent";

describe("body-intent：性别归一（角色卡辨男女 → 分配素材）", () => {
  it("认得男女的中英文写法；读不出来就返回 null（未确认 → 不显示素材）", () => {
    expect(normalizeBodyGender("女")).toBe("female");
    expect(normalizeBodyGender("女性")).toBe("female");
    expect(normalizeBodyGender("Female")).toBe("female");
    expect(normalizeBodyGender("男")).toBe("male");
    expect(normalizeBodyGender("男性")).toBe("male");
    expect(normalizeBodyGender("M")).toBe("male");
    expect(normalizeBodyGender("")).toBeNull();
    expect(normalizeBodyGender("未知")).toBeNull();
    expect(normalizeBodyGender(null)).toBeNull();
    expect(normalizeBodyGender(undefined)).toBeNull();
  });

  it("标签：女 / 男 / 性别待确认", () => {
    expect(bodyGenderLabel("female")).toBe("女");
    expect(bodyGenderLabel("male")).toBe("男");
    expect(bodyGenderLabel(null)).toBe("性别待确认");
  });
});

describe("男角色逻辑修正：写成女性雅称/直白的自动改指后庭；女角色不动", () => {
  it("男：小穴/玉门/阴道/花珠 → 后庭", () => {
    expect(adaptBodyTextForGender("用大肉棒塞入小穴", "male")).toBe("用大肉棒塞入后庭");
    expect(adaptBodyTextForGender("舔花珠、揉玉门", "male")).not.toMatch(/玉门|花珠/);
    expect(adaptBodyTextForGender("亲他的小穴", "male")).toContain("后庭");
  });
  it("女 / 未确认：原样不动", () => {
    expect(adaptBodyTextForGender("塞入小穴", "female")).toBe("塞入小穴");
    expect(adaptBodyTextForGender("塞入小穴", null)).toBe("塞入小穴");
    expect(adaptBodyTextForGender("塞入小穴", undefined)).toBe("塞入小穴");
  });
  it("部位标签：男角色的「小穴/玉门」显示成「后庭」", () => {
    expect(adaptZoneLabelForGender("小穴", "male")).toBe("后庭");
    expect(adaptZoneLabelForGender("玉门", "male")).toBe("后庭");
    expect(adaptZoneLabelForGender("小穴", "female")).toBe("小穴");
    expect(adaptZoneLabelForGender("腿", "male")).toBe("腿");
  });
});

describe("buildBodyIntent：点身体 + 提示词 + 物品 → 一段「推演意图」", () => {
  const male = { actorName: "阮白", targetName: "墨渊", gender: "male" as const };

  it("什么都没选、没写 → null（按钮不可用）", () => {
    expect(buildBodyIntent(male)).toBeNull();
    expect(buildBodyIntent({ ...male, targetName: "" })).toBeNull();
  });

  it("部位 + 提示词 + 背包物品 → 三样都进意图，男角色的小穴被改指后庭", () => {
    const t = buildBodyIntent({
      ...male,
      zoneLabel: "腿",
      zoneText: "手掌贴着墨渊的腿线慢慢往上抚",
      customText: "拿大肉棒塞入小穴",
      itemName: "大肉棒",
      placeLabel: "藏经阁",
      timeLabel: "第3日·午",
    })!;
    expect(t).toContain("只是意图与推演建议，不是既定事实");
    expect(t).toContain("阮白想对墨渊做：拿大肉棒塞入后庭");
    expect(t).toContain("部位：腿");
    expect(t).toContain("借助物品：大肉棒");
    expect(t).toContain("我写的提示词（只是意图，不是已经发生的事）：拿大肉棒塞入后庭");
    expect(t).toContain("此刻在：藏经阁（第3日·午）");
    // 短提示词可扩写，但不得改意图；失败只算这一步
    expect(t).toContain("不要轻易违背我的提示词");
    expect(t).toContain("不要改变我的对象与意图");
    expect(t).toContain("这是「尝试」，不是已经发生的事实");
    expect(t).toContain("我的意图仍然保留");
    expect(t).not.toContain("塞入小穴");
  });

  it("只有部位：用部位给出的那一句当动作", () => {
    const t = buildBodyIntent({ ...male, zoneLabel: "腿", zoneText: "手掌贴着墨渊的腿线慢慢往上抚" })!;
    expect(t).toContain("阮白想对墨渊做：手掌贴着墨渊的腿线慢慢往上抚");
    expect(t).not.toContain("借助物品");
  });

  it("只有物品：用物品对 TA 做", () => {
    const t = buildBodyIntent({ ...male, itemName: "大肉棒" })!;
    expect(t).toContain("阮白想对墨渊做：用大肉棒对墨渊做");
    expect(t).toContain("借助物品：大肉棒");
  });

  it("只有提示词：直接用（可扩写，不得改）", () => {
    const t = buildBodyIntent({ ...male, customText: "扯开他的衣襟" })!;
    expect(t).toContain("阮白想对墨渊做：扯开他的衣襟");
    expect(t).toContain("请结合当前处境、在场的人、我们的关系与对方一贯的立场");
  });

  it("自慰：主角对自己（isSelf）→ 写明是自慰、取悦自己，不走「对别人」的措辞", () => {
    const t = buildBodyIntent({
      actorName: "阮白",
      targetName: "阮白",
      isSelf: true,
      gender: "female",
      zoneLabel: "腿",
      zoneText: "指尖顺着阮白的大腿内侧滑上去",
      customText: "用手指揉弄小穴",
      itemName: "大肉棒",
      placeLabel: "揽月殿",
    })!;
    expect(t).toContain("阮白想对自己的身体做（自慰、取悦自己）：用手指揉弄小穴");
    expect(t).not.toContain("想对阮白做");
    expect(t).toContain("此刻在：揽月殿");
    expect(t).toContain("请顺着这条意图推演");
    expect(t).toContain("不要改变我在对谁做、做什么");
  });

  it("位置没传时不硬塞一句「所在未详」（实时位置只写真的知道的）", () => {
    const t = buildBodyIntent({ ...male, customText: "抱住他" })!;
    expect(t).not.toContain("此刻在");
  });

  it("摘要句给界面预览用", () => {
    const h = bodyIntentHeadline({ ...male, zoneLabel: "小穴", customText: "用大肉棒塞入小穴", itemName: "大肉棒" });
    expect(h).toContain("对墨渊");
    expect(h).toContain("部位 后庭");
    expect(h).toContain("用 大肉棒");
    expect(h).not.toContain("小穴");
    expect(bodyIntentHeadline({ actorName: "阮白", targetName: "阮白", isSelf: true })).toContain("对自己");
  });
});

describe("buildSpeechIntent · 面对面说话意图（v3.32.0）", () => {
  it("没有对象或没有想说的话 → null", () => {
    expect(buildSpeechIntent({ actorName: "阮白", targetName: "墨渊", text: "   " })).toBeNull();
    expect(buildSpeechIntent({ actorName: "阮白", targetName: "", text: "神君安好" })).toBeNull();
  });

  it("合成「面对面 · 说话推演意图」：带说话人/对象/语气/原话/此刻所在，并声明只是意图不是事实", () => {
    const s = buildSpeechIntent({
      actorName: "阮白",
      targetName: "墨渊",
      text: "神君今日可还顺心？",
      tone: "轻声",
      placeLabel: "揽月殿",
      timeLabel: "第3日·午",
    })!;
    expect(s).toContain("【面对面 · 说话推演意图");
    expect(s).toContain("阮白当面对墨渊开口（轻声），想说的是：「神君今日可还顺心？」");
    expect(s).toContain("此刻在：揽月殿（第3日·午）。");
    expect(s).toContain("不是既定事实");
    expect(s).toContain("不要原文照抄成固定台词");
    expect(s).toContain("对方怎么接，由处境与判定决定");
    expect(s).toContain("玩家想说的意思仍然保留");
  });

  it("没给语气/地点/时间时也成句；没语气就不写括号", () => {
    const s = buildSpeechIntent({ actorName: "阮白", targetName: "青鸾", text: "汤先放着吧。" })!;
    expect(s).toContain("阮白当面对青鸾开口，想说的是：「汤先放着吧。」");
    expect(s).not.toContain("开口（");
    expect(s).not.toContain("此刻在");
  });

  it("超长的话最多留 400 字", () => {
    const long = "话".repeat(500);
    const s = buildSpeechIntent({ actorName: "阮白", targetName: "青鸾", text: long })!;
    expect(s).toContain(`「${"话".repeat(400)}」`);
    expect(s).not.toContain(`「${"话".repeat(401)}`);
  });
});
