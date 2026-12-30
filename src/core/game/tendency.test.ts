import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  TENDENCY_FACETS,
  TENDENCY_LABEL,
  applyTendencyReceipt,
  buildTendencyContext,
  clampTendencyDelta,
  emptyTendency,
  hasTendency,
  inferInitialTendency,
  normalizeTendency,
  parseMarksReceipt,
  parseTendencyReceipt,
  seedTendencyBook,
  tendencyFullLine,
  tendencyOfEntry,
  tendencyPromptLine,
  tendencyWords,
} from "./tendency";
import {
  adjustRepute,
  applyIntimacyToRepute,
  buildReputeContext,
  describeReputeChanges,
  emptyReputeBook,
  normalizeReputeBook,
  reputeLine,
  reputeOf,
} from "./reputation";
import { parseGameOutput } from "./game-prompts";

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");
const female = (n: string) => n === "阮白";

describe("v3.46.0 P4 · 本性四刻面（淫荡 / 纯净 / 邪恶 / 善良）", () => {
  it("四刻面齐全，默认全 0；normalize 夹 0–100、非数字归 0", () => {
    expect(TENDENCY_FACETS).toEqual(["lust", "pure", "evil", "kind"]);
    expect(TENDENCY_LABEL).toEqual({ lust: "淫荡", pure: "纯净", evil: "邪恶", kind: "善良" });
    expect(emptyTendency()).toEqual({ lust: 0, pure: 0, evil: 0, kind: 0 });
    expect(normalizeTendency({ lust: 120, pure: -4, evil: "33.6", kind: "abc" })).toEqual({ lust: 100, pure: 0, evil: 34, kind: 0 });
    expect(normalizeTendency(null)).toEqual(emptyTendency());
    expect(normalizeTendency("oops")).toEqual(emptyTendency());
  });

  it("单次涨跌夹在 ±5；互不抵消（淫荡涨了纯净不掉，可又纯又淫）", () => {
    expect(clampTendencyDelta(12)).toBe(5);
    expect(clampTendencyDelta(-99)).toBe(-5);
    expect(clampTendencyDelta("2.6")).toBe(3);
    expect(clampTendencyDelta("x")).toBe(0);
    const r = applyTendencyReceipt({ chars: { 阮白: { name: "阮白", fame: 0, tend: { lust: 30, pure: 40, evil: 0, kind: 0 } } } }, {
      tendency: JSON.stringify({ 阮白: { lust: 99, pure: -2 } }),
      round: 3,
    });
    expect(r.book.chars["阮白"].tend).toEqual({ lust: 35, pure: 38, evil: 0, kind: 0 });
    expect(r.changes).toEqual([
      { name: "阮白", facet: "lust", delta: 5, from: 30, to: 35 },
      { name: "阮白", facet: "pure", delta: -2, from: 40, to: 38 },
    ]);
  });

  it("界面只露最突出的 1–2 个词、不露裸数；都不到门槛 → 未显", () => {
    expect(tendencyWords({ lust: 72, pure: 10, evil: 33, kind: 0 })).toBe("淫荡 · 略邪");
    expect(tendencyWords({ lust: 0, pure: 60, evil: 0, kind: 0 })).toBe("纯净");
    expect(tendencyWords({ lust: 4, pure: 0, evil: 0, kind: 0 })).toBe("未显");
    expect(tendencyWords({ lust: 70, pure: 0, evil: 50, kind: 0 })).toBe("淫荡 · 亦邪");
    expect(tendencyWords({ lust: 0, pure: 10, evil: 40, kind: 30 })).toBe("邪恶 · 略善");
    expect(hasTendency({ lust: 5, pure: 0, evil: 0, kind: 0 })).toBe(true);
    expect(hasTendency(emptyTendency())).toBe(false);
  });

  it("提示词里写全值（四刻面数值）", () => {
    expect(tendencyFullLine({ lust: 72, pure: 10, evil: 33, kind: 0 })).toBe("淫荡 72｜纯净 10｜邪恶 33｜善良 0");
    expect(tendencyPromptLine("阮白", { lust: 72, pure: 10, evil: 33, kind: 0 })).toBe("阮白：淫荡 72｜纯净 10｜邪恶 33｜善良 0（淫荡 · 略邪）");
  });

  it("老存档迁移：corruption → 淫荡（tend.lust）；tend 原样保留；corruption 恒等于 tend.lust", () => {
    const b = normalizeReputeBook({
      chars: {
        阮白: { name: "阮白", fame: 5, corruption: 12 },
        顾砚: { name: "顾砚", fame: 8, tend: { lust: 4, pure: 30, evil: 2, kind: 55 }, marks: ["侠名远播", "侠名远播", "  一个超过十二个字很多很多很多很多很多很多字的评价词  "] },
      },
    });
    expect(b.chars["阮白"].corruption).toBe(12);
    expect(b.chars["阮白"].tend).toEqual({ lust: 12, pure: 0, evil: 0, kind: 0 });
    expect(tendencyOfEntry(b.chars["阮白"])).toEqual({ lust: 12, pure: 0, evil: 0, kind: 0 });
    expect(b.chars["顾砚"].tend).toEqual({ lust: 4, pure: 30, evil: 2, kind: 55 });
    expect(b.chars["顾砚"].corruption).toBe(4);
    expect(b.chars["顾砚"].marks).toHaveLength(2);
    expect(b.chars["顾砚"].marks![1].length).toBe(12);
    // 没写 tend 也没有 corruption 的人：没有 tend（零值）
    const b2 = normalizeReputeBook({ chars: { 空: { name: "空", fame: 1 } } });
    expect(b2.chars["空"].corruption).toBeUndefined();
    expect(tendencyOfEntry(b2.chars["空"])).toEqual(emptyTendency());
  });

  it("TEND 回执解析：只留非零、夹 ±5、忽略坏项、最多 12 人", () => {
    const d = parseTendencyReceipt('{"阮白":{"lust":+2,"pure":0,"evil":9,"kind":"x"},"顾砚":{"kind":-3},"坏":[1,2],"空":{}}');
    expect(d).toEqual({ 阮白: { lust: 2, evil: 5 }, 顾砚: { kind: -3 } });
    expect(parseTendencyReceipt(null)).toEqual({});
    expect(parseTendencyReceipt("not json")).toEqual({});
    const many: Record<string, { lust: number }> = {};
    for (let i = 0; i < 20; i++) many["人" + i] = { lust: 1 };
    expect(Object.keys(parseTendencyReceipt(JSON.stringify(many)))).toHaveLength(12);
  });

  it("MARKS 回执解析：每人 ≤6 条、每条 ≤12 字、去重；apply 整组替换并记 marksChanged", () => {
    const marks = parseMarksReceipt(JSON.stringify({ 阮白: ["侠名远播", "侠名远播", "", "善良守序", "a", "b", "c", "d", "e", "f"] }));
    expect(marks["阮白"]).toEqual(["侠名远播", "善良守序", "a", "b", "c", "d"]);
    const r = applyTendencyReceipt(emptyReputeBook(), {
      tendency: JSON.stringify({ 阮白: { evil: 3 } }),
      marks: JSON.stringify({ 阮白: ["恶贯满盈", "人厌狗嫌"] }),
      round: 9,
    });
    expect(r.book.chars["阮白"].tend).toEqual({ lust: 0, pure: 0, evil: 3, kind: 0 });
    expect(r.book.chars["阮白"].marks).toEqual(["恶贯满盈", "人厌狗嫌"]);
    expect(r.book.chars["阮白"].lastRound).toBe(9);
    expect(r.marksChanged).toEqual([{ name: "阮白", marks: ["恶贯满盈", "人厌狗嫌"] }]);
    // 再一轮没写 TEND/MARKS：原值原样保留
    const keep = applyTendencyReceipt(r.book, {});
    expect(keep.book.chars["阮白"].tend).toEqual({ lust: 0, pure: 0, evil: 3, kind: 0 });
    expect(keep.book.chars["阮白"].marks).toEqual(["恶贯满盈", "人厌狗嫌"]);
    // 新的整组替换旧的
    const changed = applyTendencyReceipt(r.book, { marks: JSON.stringify({ 阮白: ["善良守序"] }) });
    expect(changed.book.chars["阮白"].marks).toEqual(["善良守序"]);
  });

  it("人物卡初判：圣女→纯净、妖女/炉鼎→淫荡、魔尊→邪恶、剑尊/医→善良；常人全 0", () => {
    expect(inferInitialTendency({ background: "太阴炉鼎之体，宗门侍妾" }).lust).toBeGreaterThan(0);
    expect(inferInitialTendency({ title: "圣女", background: "冰清玉洁，守身如玉" }).pure).toBeGreaterThan(0);
    expect(inferInitialTendency({ title: "魔尊", role: "魔域之主，心狠手辣" }).evil).toBeGreaterThan(0);
    expect(inferInitialTendency({ title: "剑尊", background: "正道剑修第一人，侠义为怀" }).kind).toBeGreaterThan(0);
    expect(inferInitialTendency({ name: "路人甲", role: "过客" })).toEqual(emptyTendency());
    expect(inferInitialTendency(null)).toEqual(emptyTendency());
  });

  it("seedTendencyBook：没有回执的人从人物卡补底；已有本性的条目不覆盖、不回写", () => {
    const book = { chars: { 墨渊: { name: "墨渊", fame: 30, tend: { lust: 0, pure: 60, evil: 0, kind: 0 } } } };
    const seeded = seedTendencyBook(book, {
      墨渊: { title: "魔尊", background: "心狠手辣" },
      青鸾: { title: "大侍女", background: "妖女" },
      路人: { role: "过客" },
    });
    expect(seeded.chars["墨渊"].tend).toEqual({ lust: 0, pure: 60, evil: 0, kind: 0 });
    expect(seeded.chars["青鸾"].tend!.lust).toBeGreaterThan(0);
    expect(seeded.chars["青鸾"].fame).toBe(0);
    expect(seeded.chars["路人"]).toBeUndefined();
    expect((book.chars as Record<string, unknown>)["青鸾"]).toBeUndefined();
  });

  it("亲密回执 → 淫荡刻面对所有性别生效（男性也记），旧 corruption 镜像同步", () => {
    const res = applyIntimacyToRepute(emptyReputeBook(), {
      me: "阮白", partners: ["顾砚"], acts: ["kiss"], exposure: "secret", climax: false, round: 3, isFemale: female,
    });
    expect(reputeOf(res.book, "阮白").tend).toEqual({ lust: 1, pure: 0, evil: 0, kind: 0 });
    expect(reputeOf(res.book, "顾砚").tend).toEqual({ lust: 1, pure: 0, evil: 0, kind: 0 });
    expect(reputeOf(res.book, "顾砚").corruption).toBe(1);
    expect(res.changes).toEqual([
      { name: "阮白", field: "corruption", delta: 1, from: 0, to: 1 },
      { name: "顾砚", field: "corruption", delta: 1, from: 0, to: 1 },
    ]);
    const up = adjustRepute(res.book, { name: "顾砚", corruption: 4 });
    expect(reputeOf(up.book, "顾砚").tend!.lust).toBe(5);
    expect(up.book.chars["顾砚"].corruption).toBe(5);
  });
});

describe("v3.46.0 P4 · 公域与私域的展示、提示词与接线", () => {
  it("reputeLine：声望 + 世人称（公域）+ 本性（私域，只露词不露数）；不再出现「堕落」", () => {
    const male = { name: "顾砚", fame: 4, tend: { lust: 12, pure: 30, evil: 0, kind: 60 }, marks: ["侠名远播", "善良守序"], dualPartners: [{ name: "阮白", count: 1 }] };
    const line = reputeLine(male, { isFemale: female });
    expect(line).toBe("声望 4（无名之辈）｜世人称：侠名远播、善良守序｜本性：善良 · 略纯｜双修人物：阮白×1");
    expect(line).not.toContain("堕落");
    expect(line).not.toContain("60");
    expect(reputeLine({ name: "青鸾", fame: 0 }, { isFemale: female })).toBe("声望 0（无名之辈）");
  });

  it("describeReputeChanges：淫荡一行改叫「本性·淫荡」", () => {
    const res = applyIntimacyToRepute(emptyReputeBook(), {
      me: "阮白", partners: ["顾砚"], acts: ["dual"], exposure: "secret", climax: true, round: 6, isFemale: female,
    });
    const lines = describeReputeChanges(res.changes);
    expect(lines).toContain("阮白 本性·淫荡 +5 → 5（冰清玉洁）");
    expect(lines).toContain("顾砚 本性·淫荡 +5 → 5（冰清玉洁）");
    expect(lines.some((l) => l.includes("堕落"))).toBe(false);
  });

  it("buildReputeContext / buildTendencyContext：写全值 + 纯净高 NPC 不接受轻薄 + 回执要求（TEND / MARKS）", () => {
    expect(buildTendencyContext(emptyReputeBook(), { viewer: "" })).toBe("");
    const res = applyTendencyReceipt(emptyReputeBook(), {
      tendency: JSON.stringify({ 阮白: { lust: 5, evil: 2 }, 顾砚: { pure: 4 } }),
      marks: JSON.stringify({ 阮白: ["淫名远播"] }),
    });
    const ctx = buildReputeContext(res.book, { viewer: "阮白", isFemale: female, present: ["顾砚"], known: ["青鸾"], maxNpc: 5 });
    expect(ctx).toContain("阮白（你）：淫荡 5｜纯净 0｜邪恶 2｜善良 0（淫荡）");
    expect(ctx).toContain("顾砚（在场）：淫荡 0｜纯净 4｜邪恶 0｜善良 0（未显）");
    expect(ctx).toContain("声望是知名度");
    expect(ctx).toContain("世人称：是公域的评价词");
    expect(ctx).toContain("没被外人看见、传开的事不进公域");
    expect(ctx).toContain("纯净高的 NPC 不会接受你的轻薄");
    expect(ctx).toContain("===本性回执===");
    expect(ctx).toContain("TEND|");
    expect(ctx).toContain("MARKS|");
    expect(ctx).toContain("【自我驱动力 · NPC 不是等主角开口的背景板】");
    expect(ctx).toContain("淫名远播");
    expect(ctx).not.toContain("堕落只记女子");
    const brief = reputeLine(res.book.chars["阮白"], { isFemale: female });
    expect(brief).toContain("世人称：淫名远播");
    expect(brief).not.toContain("淫荡 5");
  });

  it("解析：parseGameOutput 抽出 ===本性回执=== 的 TEND / MARKS 并从正文剥离；没写就是 null", () => {
    const raw = "她一剑斩落，救了满城百姓。\n【情节进度：40%】\nRESULT|得手\nBEAT|救人\n1. 继续\n2. 休息\n===本性回执===\nTEND|{\"阮白\":{\"kind\":2}}\nMARKS|{\"阮白\":[\"侠名远播\"]}\n";
    const out = parseGameOutput(raw);
    expect(out.tendencyRaw).toBe('{"阮白":{"kind":2}}');
    expect(out.marksRaw).toBe('{"阮白":["侠名远播"]}');
    expect(out.narrative).not.toContain("本性回执");
    expect(out.narrative).not.toContain("TEND|");
    expect(out.narrative).not.toContain("MARKS|");
    expect(out.narrative).toContain("救了满城百姓");
    const none = parseGameOutput("普通的正文。\nRESULT|未成\nBEAT|无事\n1. 走");
    expect(none.tendencyRaw).toBeNull();
    expect(none.marksRaw).toBeNull();
    // 段头不写、直接内联一行也认，且不进正文
    const inline = parseGameOutput("他偷偷杀了那人，无人看见。\nTEND|{\"阮白\":{\"evil\":3}}\nRESULT|得手\nBEAT|动手\n1. 走");
    expect(inline.tendencyRaw).toBe('{"阮白":{"evil":3}}');
    expect(inline.marksRaw).toBeNull();
    expect(inline.narrative).not.toContain("TEND|");
  });

  it("接线：提示词有第 22 条与用户消息尾钉；引擎调 applyTendencyReceipt / seedTendencyBook 并把结果写进 repute", () => {
    const prompts = read("src/core/game/game-prompts.ts");
    expect(prompts).toContain("22. **本性回执");
    expect(prompts).toContain("===本性回执===");
    expect(prompts).toContain('TEND|{"阮白":{"lust":2},"顾砚":{"pure":3}}');
    expect(prompts).toContain("MARKS|");
    expect(prompts).toContain("规则见第 22 条");
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain('import { applyTendencyReceipt, seedTendencyBook } from "./tendency";');
    expect(engine).toContain("const reputeFinal = applyTendencyReceipt(reputeStep.book, {");
    expect(engine).toContain("tendency: parsed.tendencyRaw,");
    expect(engine).toContain("marks: parsed.marksRaw,");
    expect(engine).toContain("repute: reputeFinal.book,");
    expect(engine).toContain("seedTendencyBook(extParsed.repute,");
    expect(engine).toContain("repute: extForWrite.repute,");
  });
});
