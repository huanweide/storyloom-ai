import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  ACT_CORRUPTION_WEIGHT,
  CORRUPTION_TIERS,
  DUAL_FAME_BASE,
  DUAL_FAME_PARTNER_STEP,
  DUAL_FAME_REPEAT,
  EXPOSURE_CORRUPTION,
  EXPOSURE_FAME,
  FAME_TIERS,
  adjustRepute,
  applyDualRepute,
  applyIntimacyToRepute,
  buildReputeBrief,
  buildReputeContext,
  clampRepute,
  corruptionTier,
  describeReputeChanges,
  emptyReputeBook,
  fameTier,
  femaleResolverFromSheets,
  normalizeReputeBook,
  normalizeReputeExposure,
  reputeLine,
  reputeOf,
} from "./reputation";
import { buildIntimacyRecord, normalizeExposure, parseIntimacyDraft } from "./intimacy-memory";
import { mergeExtensions, parseExtensions, inheritCrossChapterMemory } from "./session-extensions";

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");
const female = (n: string) => n === "阮白" || n === "青鸾" || n === "花无瑕";

describe("v3.44.0 · 声望 / 堕落 / 双修人物统计 的档位与归一", () => {
  it("声望档位：无名 → 略有耳闻 → 小有名气 → 声名鹊起 → 名动一方 → 天下闻名", () => {
    expect(FAME_TIERS.map((t) => t.label)).toEqual(["无名之辈", "略有耳闻", "小有名气", "声名鹊起", "名动一方", "天下闻名"]);
    expect(fameTier(0)).toBe("无名之辈");
    expect(fameTier(9)).toBe("无名之辈");
    expect(fameTier(10)).toBe("略有耳闻");
    expect(fameTier(25)).toBe("小有名气");
    expect(fameTier(45)).toBe("声名鹊起");
    expect(fameTier(65)).toBe("名动一方");
    expect(fameTier(85)).toBe("天下闻名");
    expect(fameTier(999)).toBe("天下闻名");
  });

  it("堕落档位：冰清玉洁 → 春心微澜 → 情窦已开 → 纵情声色 → 放浪形骸 → 沉溺欲海", () => {
    expect(CORRUPTION_TIERS.map((t) => t.label)).toEqual(["冰清玉洁", "春心微澜", "情窦已开", "纵情声色", "放浪形骸", "沉溺欲海"]);
    expect(corruptionTier(0)).toBe("冰清玉洁");
    expect(corruptionTier(10)).toBe("春心微澜");
    expect(corruptionTier(25)).toBe("情窦已开");
    expect(corruptionTier(45)).toBe("纵情声色");
    expect(corruptionTier(65)).toBe("放浪形骸");
    expect(corruptionTier(85)).toBe("沉溺欲海");
  });

  it("数值一律夹在 0–100，非数字按 0", () => {
    expect(clampRepute(-5)).toBe(0);
    expect(clampRepute(150)).toBe(100);
    expect(clampRepute("33.6")).toBe(34);
    expect(clampRepute("abc")).toBe(0);
    expect(clampRepute(undefined)).toBe(0);
  });

  it("normalizeReputeBook 容错：坏数据丢掉、数值夹取、双修名单去重去自己", () => {
    expect(normalizeReputeBook(null)).toEqual(emptyReputeBook());
    expect(normalizeReputeBook({ chars: "oops" })).toEqual(emptyReputeBook());
    const raw = {
      chars: {
        阮白: {
          name: "阮白",
          fame: 140,
          corruption: -3,
          dualPartners: [
            { name: "顾砚", count: 2, lastRound: 5 },
            { name: "顾砚", count: 9 },
            { name: "阮白", count: 3 },
            { name: "", count: 1 },
            { name: "墨渊", count: 0 },
          ],
          lastRound: 7.9,
        },
        顾砚: { fame: "12", corruption: null, dualPartners: "bad" },
        空: null,
      },
    };
    const b = normalizeReputeBook(raw);
    expect(b.chars["阮白"].fame).toBe(100);
    expect(b.chars["阮白"].corruption).toBe(0);
    expect(b.chars["阮白"].dualPartners).toEqual([
      { name: "顾砚", count: 2, lastRound: 5 },
      { name: "墨渊", count: 1 },
    ]);
    expect(b.chars["阮白"].lastRound).toBe(7);
    expect(b.chars["顾砚"].fame).toBe(12);
    expect(b.chars["顾砚"].corruption).toBeUndefined();
    expect(b.chars["空"]).toBeUndefined();
    expect(reputeOf(b, "无名氏")).toEqual({ name: "无名氏", fame: 0, dualPartners: [] });
  });

  it("曝光词归一：secret 默认，witnessed / rumor / public 及中文别名", () => {
    expect(normalizeReputeExposure(undefined)).toBe("secret");
    expect(normalizeReputeExposure("被人撞见")).toBe("witnessed");
    expect(normalizeReputeExposure("rumor")).toBe("rumor");
    expect(normalizeReputeExposure("当众")).toBe("public");
    expect(normalizeExposure("流传")).toBe("rumor");
  });
});

describe("v3.44.0 · 亲密回执 → 淫荡刻面（v3.46.0 起所有性别）与声望", () => {
  it("私下亲吻：双方淫荡刻面各 +1；声望不变（没人知道）", () => {
    const res = applyIntimacyToRepute(emptyReputeBook(), {
      me: "阮白", partners: ["顾砚"], acts: ["kiss"], exposure: "secret", climax: false, round: 3, isFemale: female,
    });
    expect(reputeOf(res.book, "阮白").corruption).toBe(ACT_CORRUPTION_WEIGHT.kiss);
    expect(reputeOf(res.book, "阮白").tend!.lust).toBe(ACT_CORRUPTION_WEIGHT.kiss);
    expect(reputeOf(res.book, "顾砚").corruption).toBe(ACT_CORRUPTION_WEIGHT.kiss);
    expect(reputeOf(res.book, "顾砚").tend!.lust).toBe(ACT_CORRUPTION_WEIGHT.kiss);
    expect(reputeOf(res.book, "阮白").fame).toBe(0);
    expect(reputeOf(res.book, "顾砚").fame).toBe(0);
    expect(res.book.chars["阮白"].lastRound).toBe(3);
    expect(res.changes).toEqual([
      { name: "阮白", field: "corruption", delta: 1, from: 0, to: 1 },
      { name: "顾砚", field: "corruption", delta: 1, from: 0, to: 1 },
    ]);
  });

  it("私下云雨（vaginal + 尽兴）：女性堕落 +5+1=6，仍不上声望", () => {
    const res = applyIntimacyToRepute(emptyReputeBook(), {
      me: "阮白", partners: ["顾砚"], acts: ["foreplay", "vaginal"], exposure: "secret", climax: true, round: 4, isFemale: female,
    });
    expect(reputeOf(res.book, "阮白").corruption).toBe(2 + 5 + 1);
    expect(reputeOf(res.book, "阮白").fame).toBe(0);
  });

  it("被撞见 / 传成流言 / 当众：所有参与者按曝光涨声望，双方淫荡刻面另加曝光分", () => {
    for (const exp of ["witnessed", "rumor", "public"] as const) {
      const res = applyIntimacyToRepute(emptyReputeBook(), {
        me: "阮白", partners: ["顾砚"], acts: ["kiss"], exposure: exp, climax: false, round: 5, isFemale: female,
      });
      expect(reputeOf(res.book, "阮白").fame).toBe(EXPOSURE_FAME[exp]);
      expect(reputeOf(res.book, "顾砚").fame).toBe(EXPOSURE_FAME[exp]);
      expect(reputeOf(res.book, "阮白").corruption).toBe(ACT_CORRUPTION_WEIGHT.kiss + EXPOSURE_CORRUPTION[exp]);
      expect(reputeOf(res.book, "顾砚").corruption).toBe(ACT_CORRUPTION_WEIGHT.kiss + EXPOSURE_CORRUPTION[exp]);
    }
    expect(EXPOSURE_FAME).toEqual({ secret: 0, witnessed: 2, rumor: 4, public: 7 });
  });

  it("双修（dual）→ 双修人物统计：双方互记 ×1，各涨声望；双方淫荡刻面 +4+1", () => {
    const res = applyIntimacyToRepute(emptyReputeBook(), {
      me: "阮白", partners: ["顾砚"], acts: ["dual"], exposure: "secret", climax: true, round: 6, isFemale: female,
    });
    expect(reputeOf(res.book, "阮白").dualPartners).toEqual([{ name: "顾砚", count: 1, lastRound: 6 }]);
    expect(reputeOf(res.book, "顾砚").dualPartners).toEqual([{ name: "阮白", count: 1, lastRound: 6 }]);
    expect(reputeOf(res.book, "阮白").fame).toBe(DUAL_FAME_BASE);
    expect(reputeOf(res.book, "顾砚").fame).toBe(DUAL_FAME_BASE);
    expect(reputeOf(res.book, "阮白").corruption).toBe(ACT_CORRUPTION_WEIGHT.dual + 1);
    expect(reputeOf(res.book, "顾砚").corruption).toBe(ACT_CORRUPTION_WEIGHT.dual + 1);
    expect(res.changes.filter((c) => c.field === "dual")).toHaveLength(2);
  });

  it("新双修对象越有名，声望加得越多；旧对象再双修只 +1", () => {
    let book = adjustRepute(emptyReputeBook(), { name: "墨渊", fame: 50 }).book;
    const first = applyIntimacyToRepute(book, {
      me: "阮白", partners: ["墨渊"], acts: ["dual"], exposure: "secret", climax: false, round: 7, isFemale: female,
    });
    expect(reputeOf(first.book, "阮白").fame).toBe(DUAL_FAME_BASE + Math.floor(50 / DUAL_FAME_PARTNER_STEP));
    book = first.book;
    const again = applyIntimacyToRepute(book, {
      me: "阮白", partners: ["墨渊"], acts: ["dual"], exposure: "secret", climax: false, round: 8, isFemale: female,
    });
    expect(reputeOf(again.book, "阮白").dualPartners).toEqual([{ name: "墨渊", count: 2, lastRound: 8 }]);
    const fameBefore = reputeOf(book, "阮白").fame;
    expect(reputeOf(again.book, "阮白").fame).toBe(fameBefore + DUAL_FAME_REPEAT);
    // 另一位新对象：再 +2 起
    const third = applyIntimacyToRepute(again.book, {
      me: "阮白", partners: ["青鸾"], acts: ["dual"], exposure: "secret", climax: false, round: 9, isFemale: female,
    });
    expect(reputeOf(third.book, "阮白").dualPartners!.map((p) => p.name)).toEqual(["墨渊", "青鸾"]);
  });

  it("群交（多人）：每位参与者都记淫荡刻面/声望，双修统计两两互记", () => {
    const res = applyIntimacyToRepute(emptyReputeBook(), {
      me: "阮白", partners: ["顾砚", "青鸾", "阮白"], acts: ["group", "dual"], exposure: "rumor", climax: true, round: 10, isFemale: female,
    });
    for (const n of ["阮白", "顾砚", "青鸾"]) {
      expect(reputeOf(res.book, n).dualPartners).toHaveLength(2);
      expect(reputeOf(res.book, n).fame).toBe(EXPOSURE_FAME.rumor + 2 * DUAL_FAME_BASE);
      expect(reputeOf(res.book, n).corruption).toBe(7 + 4 + 1 + EXPOSURE_CORRUPTION.rumor);
    }
  });

  it("亲密回执没有 exposure 就按 secret；buildIntimacyRecord 带上 exposure 并随 parseIntimacyDraft 解析", () => {
    const old = parseIntimacyDraft('{"partners":["顾砚"],"acts":["kiss"],"positions":[],"protection":"unknown","climax":false,"summary":"轻轻一吻"}');
    expect(old?.exposure).toBe("secret");
    const d = parseIntimacyDraft('{"partners":["顾砚"],"acts":["dual"],"exposure":"被撞见","climax":true,"summary":"双修"}');
    expect(d?.exposure).toBe("witnessed");
    const rec = buildIntimacyRecord({ round: 2, ...(d as any) });
    expect(rec?.exposure).toBe("witnessed");
  });

  it("没有主角名或没有变化时不乱写", () => {
    const empty = applyIntimacyToRepute(emptyReputeBook(), { me: "", partners: ["顾砚"], acts: ["dual"], round: 1, isFemale: female });
    expect(empty.book).toEqual(emptyReputeBook());
    expect(empty.changes).toEqual([]);
    const bare = applyIntimacyToRepute(emptyReputeBook(), { me: "顾砚", partners: ["墨渊"], acts: ["dual"], exposure: "secret", climax: false, round: 2, isFemale: () => false });
    expect(bare.book.chars["顾砚"].corruption).toBe(ACT_CORRUPTION_WEIGHT.dual);
    expect(reputeOf(bare.book, "顾砚").tend!.lust).toBe(ACT_CORRUPTION_WEIGHT.dual);
    expect(reputeOf(bare.book, "顾砚").fame).toBe(DUAL_FAME_BASE);
  });

  it("applyDualRepute：详细互动点双修，直接记一次尽兴双修（无曝光声望）", () => {
    const res = applyDualRepute(emptyReputeBook(), { a: "阮白", b: "顾砚", round: 12, isFemale: female });
    expect(reputeOf(res.book, "阮白").dualPartners).toEqual([{ name: "顾砚", count: 1, lastRound: 12 }]);
    expect(reputeOf(res.book, "顾砚").dualPartners).toEqual([{ name: "阮白", count: 1, lastRound: 12 }]);
    expect(reputeOf(res.book, "阮白").fame).toBe(DUAL_FAME_BASE);
    expect(reputeOf(res.book, "阮白").corruption).toBe(ACT_CORRUPTION_WEIGHT.dual + 1);
    expect(reputeOf(res.book, "顾砚").corruption).toBe(ACT_CORRUPTION_WEIGHT.dual + 1);
    const lines = describeReputeChanges(res.changes);
    expect(lines.some((l) => l.includes("阮白 双修人物 +1：顾砚"))).toBe(true);
    expect(lines.some((l) => l.includes("阮白 本性·淫荡 +5 → 5（冰清玉洁）"))).toBe(true);
    expect(lines.some((l) => l.includes("顾砚 本性·淫荡 +5 → 5（冰清玉洁）"))).toBe(true);
    expect(lines.some((l) => l.includes("声望 +2 → 2（无名之辈）"))).toBe(true);
  });

  it("adjustRepute 可正可负、仍夹 0–100", () => {
    const up = adjustRepute(emptyReputeBook(), { name: "阮白", fame: 30, corruption: 20, round: 3 });
    expect(reputeOf(up.book, "阮白")).toMatchObject({ fame: 30, corruption: 20, lastRound: 3 });
    const down = adjustRepute(up.book, { name: "阮白", fame: -100, corruption: -5 });
    expect(reputeOf(down.book, "阮白")).toMatchObject({ fame: 0, corruption: 15 });
  });
});

describe("v3.44.0 · 展示文本与提示词（自我驱动力）", () => {
  it("reputeLine（v3.46.0）：声望 + 世人称 + 本性（只露词不露数）；没双修过不显示双修人物；不再叫堕落", () => {
    const male = { name: "顾砚", fame: 4, dualPartners: [{ name: "阮白", count: 1 }] };
    expect(reputeLine(male, { isFemale: female })).toBe("声望 4（无名之辈）｜双修人物：阮白×1");
    const woman = { name: "阮白", fame: 30, corruption: 12, dualPartners: [{ name: "顾砚", count: 2 }] };
    expect(reputeLine(woman, { isFemale: female })).toBe("声望 30（小有名气）｜本性：淫荡｜双修人物：顾砚×2");
    expect(reputeLine({ name: "青鸾", fame: 0 }, { isFemale: female })).toBe("声望 0（无名之辈）");
    expect(reputeLine({ name: "阮白", fame: 30, corruption: 12, tend: { lust: 72, pure: 10, evil: 33, kind: 0 }, marks: ["淫名", "恶名"] }, { isFemale: female })).toBe("声望 30（小有名气）｜世人称：淫名、恶名｜本性：淫荡 · 略邪");
  });

  it("buildReputeBrief：去重、缺档按零值", () => {
    const b = applyDualRepute(emptyReputeBook(), { a: "阮白", b: "顾砚", round: 1, isFemale: female }).book;
    const brief = buildReputeBrief(b, ["顾砚", "顾砚", "阮白", "青鸾", ""], { isFemale: female });
    expect(brief).toBe("顾砚：声望 2（无名之辈）｜本性：淫荡｜双修人物：阮白×1；阮白：声望 2（无名之辈）｜本性：淫荡｜双修人物：顾砚×1；青鸾：声望 0（无名之辈）");
  });

  it("buildReputeContext：主角 + 在场/相识者的公域/私域 + 这些数值怎么用（NPC 自我驱动力、曝光回执、本性全值与回执）", () => {
    expect(buildReputeContext(emptyReputeBook(), { viewer: "", isFemale: female })).toBe("");
    const b = applyIntimacyToRepute(emptyReputeBook(), {
      me: "阮白", partners: ["顾砚"], acts: ["dual"], exposure: "rumor", climax: true, round: 5, isFemale: female,
    }).book;
    const text = buildReputeContext(b, { viewer: "阮白", isFemale: female, present: ["顾砚"], known: ["青鸾", "墨渊"], maxNpc: 5 });
    expect(text).toContain("- 阮白（你）：声望 6（无名之辈）｜本性：淫荡｜双修人物：顾砚×1");
    expect(text).toContain("- 顾砚（在场）：声望 6（无名之辈）｜本性：淫荡｜双修人物：阮白×1");
    expect(text).toContain("- 青鸾（相识）：声望 0（无名之辈）");
    expect(text).toContain("- 墨渊（相识）：声望 0（无名之辈）");
    expect(text).toContain("声望是知名度");
    expect(text).toContain("世人称：是公域的评价词");
    expect(text).toContain("纯净高的 NPC 不会接受你的轻薄");
    expect(text).toContain("阮白（你）：淫荡 7｜纯净 0｜邪恶 0｜善良 0");
    expect(text).toContain("双修人物统计会推高声望");
    expect(text).toContain("【自我驱动力 · NPC 不是等主角开口的背景板】");
    expect(text).toContain("邀约双修");
    expect(text).toContain("exposure 里写明有没有被人撞见");
    expect(text).toContain("===本性回执===");
    expect(text).not.toContain("堕落只记女子");
  });

  it("femaleResolverFromSheets：看 gender；缺省时按称号/身份/外貌里的字眼保守判断", () => {
    const isF = femaleResolverFromSheets({
      阮白: { gender: "女" },
      顾砚: { gender: "男" },
      墨渊: { gender: "其他" },
      青鸾: { title: "大侍女", role: "神宫侍女" },
      花无瑕: { role: "妖王" },
      矮胖少年: { role: "天山剑阁外门弟子" },
    });
    expect(isF("阮白")).toBe(true);
    expect(isF("顾砚")).toBe(false);
    expect(isF("墨渊")).toBe(false);
    expect(isF("青鸾")).toBe(true);
    expect(isF("花无瑕")).toBe(false);
    expect(isF("矮胖少年")).toBe(false);
    expect(isF("查无此人")).toBe(false);
    expect(femaleResolverFromSheets(null)("阮白")).toBe(false);
  });
});

describe("v3.44.0 · 存档往返与接线", () => {
  it("扩展态 parse / serialize / merge 保留 repute；跨章继承也带着走", () => {
    const book = applyDualRepute(emptyReputeBook(), { a: "阮白", b: "顾砚", round: 2, isFemale: female }).book;
    const parsed = parseExtensions(JSON.stringify({ repute: book }));
    expect(parsed.repute?.chars["阮白"].dualPartners).toEqual([{ name: "顾砚", count: 1, lastRound: 2 }]);
    expect(parsed.repute?.chars["顾砚"].fame).toBe(2);
    const merged = mergeExtensions(null, { repute: book });
    expect(merged.repute?.chars["顾砚"].fame).toBe(2);
    expect(mergeExtensions(null, {}).repute).toBeUndefined();
    expect((inheritCrossChapterMemory(JSON.stringify({ repute: book })) as any).repute?.chars["阮白"].corruption).toBe(5);
  });

  it("接线：引擎按回执更新并进落库白名单；提示词带 reputeBoard；亲密回执要求写 exposure；详细互动结算带声望/堕落行", () => {
    const engine = read("src/core/game/game-engine.ts").replace(/\r\n/g, "\n");
    expect(engine).toContain("ctx.reputeBoard = buildReputeContext(\n          seedTendencyBook(extParsed.repute, (sagaRepute?.characterSheets as Record<string, unknown> | null) || null),");
    expect(engine).toContain("const reputeStep = intimacyRecord");
    expect(engine).toContain("applyIntimacyToRepute(normalizeReputeBook(rawExt.repute), {");
    expect(engine).toContain("const reputeFinal = applyTendencyReceipt(reputeStep.book, {");
    expect(engine).toContain("repute: reputeFinal.book,");
    expect(engine).toContain("repute: extForWrite.repute,");
    const prompts = read("src/core/game/game-prompts.ts");
    expect(prompts).toContain("ctx.reputeBoard");
    expect(prompts).toContain('"exposure":"secret"');
    expect(prompts).toContain("exposure（v3.44.0，必写）");
    expect(read("src/core/game/types.ts")).toContain("reputeBoard?: string;");
    const route = read("src/app/api/game/world/bond/route.ts");
    expect(route).toContain("applyDualRepute(normalizeReputeBook(ext.repute), {");
    expect(route).toContain("patch.repute = rep.book;");
    expect(route).toContain("}).concat(reputeLines),");
    expect(route).toContain("repute: {");
    const ui = read("src/components/game/saga/DetailedInteraction.tsx");
    expect(ui).toContain('data-repute="target"');
    expect(ui).toContain('data-repute="me"');
  });
});
