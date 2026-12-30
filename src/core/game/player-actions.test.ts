import { describe, it, expect } from "vitest";
import {
  BODY_REGIONS,
  bodyPlayHints,
  isDrugItem,
  coerciveHints,
  buildPlayerFreedomGuide,
} from "./player-actions";
import { buildGameSystemPrompt } from "./game-prompts";

const base = {
  bookName: "测试书", chapterTitle: "第一章", outline: null, existingContent: null,
  characters: [], worldLore: [], previousTurns: [], entities: [], items: [],
  currentRound: 1, totalWords: 0, maxWords: 3000, plotProgress: 0,
};

describe("玩家能做什么（v3.25.0）：身体玩法 / 喂药硬前提 / 活的沙盒世界", () => {
  it("身体部位覆盖 唇颈耳胸腰臀腿足，候选动作都带目标名字", () => {
    expect([...BODY_REGIONS]).toEqual(expect.arrayContaining(["足", "胸", "腿"]));
    const hints = bodyPlayHints("柳如烟");
    expect(hints.length).toBe(BODY_REGIONS.length);
    for (const h of hints) expect(h.text).toContain("柳如烟");
    expect(hints.find((h) => h.region === "足")?.text).toContain("足踝");
    expect(hints.find((h) => h.region === "胸")?.text).toContain("胸口");
    expect(hints.find((h) => h.region === "腿")?.text).toContain("腿线");
  });

  it("目标名为空时用「对方」兜底，不出现空名字", () => {
    const hints = bodyPlayHints("");
    for (const h of hints) {
      expect(h.text).toContain("对方");
      expect(h.text).not.toContain("的唇".repeat(0) + "{n}");
    }
  });

  it("认得药物类物品，不把普通器物当药", () => {
    for (const d of ["媚药", "蒙汗药", "合欢散", "迷魂香", "丹药", "春药"]) expect(isDrugItem(d)).toBe(true);
    for (const x of ["铁剑", "绳索", "干粮", "碎银", "玉佩", "旧地图"]) expect(isDrugItem(x)).toBe(false);
  });

  it("没有药时不生成喂药选项：不能凭空给玩家道具", () => {
    const hints = coerciveHints({ targetName: "柳如烟", inventory: ["铁剑", "绳索"], restrained: false });
    expect(hints.some((h) => h.id.startsWith("feed:"))).toBe(false);
    expect(hints.find((h) => h.id === "restrain")?.available).toBe(true);
  });

  it("有药但没制住：喂药选项不可用，并写明得先制住/禁锢", () => {
    const hints = coerciveHints({ targetName: "柳如烟", inventory: ["媚药"], restrained: false });
    const feed = hints.find((h) => h.id === "feed:媚药");
    expect(feed).toBeTruthy();
    expect(feed?.available).toBe(false);
    expect(feed?.reason).toContain("制住");
    expect(hints.some((h) => h.id === "restrain" && h.available)).toBe(true);
  });

  it("有药且已制住：喂药可用，不再出现「先制住」的前置选项", () => {
    const hints = coerciveHints({ targetName: "柳如烟", inventory: ["媚药", "铁剑"], restrained: true });
    const feed = hints.find((h) => h.id === "feed:媚药");
    expect(feed?.available).toBe(true);
    expect(feed?.reason).toBeUndefined();
    expect(feed?.text).toContain("柳如烟");
    expect(hints.some((h) => h.id === "restrain")).toBe(false);
    expect(hints.some((h) => h.id === "feed:铁剑")).toBe(false);
    // 同一种药重复出现在背包里只生成一条
    const dedup = coerciveHints({ targetName: "x", inventory: ["媚药", "媚药"], restrained: true });
    expect(dedup.filter((h) => h.id.startsWith("feed:")).length).toBe(1);
  });

  it("玩家手册写清：成年角色、露骨可写、后宫多伴侣、喂药硬前提、可杀人毁物、探索新世界", () => {
    const g = buildPlayerFreedomGuide();
    expect(g).toContain("18 岁以上");
    expect(g).toContain("不要求含蓄留白");
    expect(g).toContain("露骨");
    for (const region of ["唇", "颈", "耳", "胸", "腰", "臀", "腿", "足", "小穴", "屁眼"]) expect(g).toContain(region);
    expect(g).toContain("肛交");
    expect(g).toContain("群交");
    expect(g).toContain("体位");
    expect(g).toContain("后宫");
    expect(g).toContain("多伴侣");
    expect(g).toContain("真的有对应药物");
    expect(g).toContain("已经把对方制住");
    expect(g).toContain("不能凭空给玩家道具");
    expect(g).toContain("活的沙盒世界");
    expect(g).toContain("探索新地点");
    expect(g).toContain("新故事线");
    expect(g).toContain("杀人");
    expect(g).toContain("真实后果");
  });

  it("系统提示真的拼进了玩家手册（占位符被替换），旧的「含蓄留白」边界不再出现", () => {
    const prompt = buildGameSystemPrompt({ ...base } as any);
    expect(prompt).toContain("活的沙盒世界");
    expect(prompt).toContain("不要求含蓄留白");
    expect(prompt).toContain("后宫");
    expect(prompt).not.toContain("{playerFreedomGuide}");
    expect(prompt).not.toContain("含蓄留白，不写露骨");
    expect(prompt).not.toContain("亲密边界高于剧情");
  });
});
