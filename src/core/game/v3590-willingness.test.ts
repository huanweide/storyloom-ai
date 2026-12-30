import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  WILLINGNESS_LABEL,
  buildWillingnessBoard,
  effectiveAttirePermission,
  occasionFromPresent,
  willingnessFor,
  willingnessSnapshot,
  withWillingnessTarget,
} from "./willingness";

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

describe("v3.59.0 · 意愿层次（抗拒 / 半推半就 / 主动）", () => {
  it("三档标签是玩家看得懂的话", () => {
    expect(WILLINGNESS_LABEL.resist).toBe("抗拒");
    expect(WILLINGNESS_LABEL.hesitant).toBe("半推半就");
    expect(WILLINGNESS_LABEL.eager).toBe("主动");
  });

  it("陌生人：人前抗拒、独处半推半就、自己永远主动", () => {
    const pub = willingnessFor({ occasion: "public" });
    expect(pub.level).toBe("resist");
    expect(pub.allowPrivate).toBe(false);
    expect(pub.reason).toContain("众目睽睽");

    const alone = willingnessFor({ occasion: "private" });
    expect(alone.level).toBe("hesitant");
    expect(alone.allowPrivate).toBe(false);

    const self = willingnessFor({ isSelf: true });
    expect(self.level).toBe("eager");
    expect(self.value).toBe(100);
    expect(self.allowPrivate).toBe(true);
  });

  it("名分与情分：夫妻独处主动、人前半推半就；夫妻分高独处更主动", () => {
    const home = willingnessFor({ bondKind: "spouse", occasion: "private" });
    expect(home.level).toBe("eager");
    expect(home.reason).toContain("夫妻名分");
    expect(home.allowPrivate).toBe(true);

    const out = willingnessFor({ bondKind: "spouse", occasion: "public" });
    expect(out.level).toBe("hesitant");
    expect(out.reason).toContain("众目睽睽");

    const warm = willingnessFor({ bondKind: "lover", stage: "vow", score: 60, occasion: "public" });
    expect(warm.level).toBe("eager");
    expect(warm.value).toBeGreaterThanOrEqual(62);
  });

  it("情分不够 + 前嫌：仍是抗拒", () => {
    const r = willingnessFor({ bondKind: "acquaintance", stage: "cold", score: -5, tendency: { pure: 40 } });
    expect(r.level).toBe("resist");
    expect(r.allowPrivate).toBe(false);
  });

  it("本性：淫荡加、纯净减；邪恶不在乎礼教略加，善良略加", () => {
    const base = willingnessFor({ occasion: "unknown" });
    const lust = willingnessFor({ occasion: "unknown", tendency: { lust: 60 } });
    expect(lust.value).toBeGreaterThan(base.value);
    expect(lust.level).toBe("hesitant");
    expect(lust.reason).toContain("本性多情");

    const pure = willingnessFor({ occasion: "unknown", tendency: { pure: 60 } });
    expect(pure.value).toBeLessThan(base.value);
    expect(pure.value).toBe(0);

    const evil = willingnessFor({ occasion: "unknown", tendency: { evil: 80 } });
    const kind = willingnessFor({ occasion: "unknown", tendency: { kind: 80 } });
    expect(evil.value).toBeGreaterThan(base.value);
    expect(kind.value).toBeGreaterThan(base.value);
  });

  it("被制住：意愿仍可抗拒，但物理上拦不住——allowPrivate 与权限都是 full", () => {
    const bound = willingnessFor({ restrained: true, occasion: "public" });
    expect(bound.level).toBe("resist");
    expect(bound.label).toBe("抗拒");
    expect(bound.restrained).toBe(true);
    expect(bound.allowPrivate).toBe(true);
    expect(bound.line).toContain("不是肯了");
    expect(effectiveAttirePermission("look", bound)).toBe("full");
  });

  it("effectiveAttirePermission：半推半就只有整理档，主动/被制住全档，抗拒只留原本关系档", () => {
    expect(effectiveAttirePermission("look", { level: "resist", restrained: false })).toBe("look");
    expect(effectiveAttirePermission("look", { level: "hesitant", restrained: false })).toBe("adjust");
    expect(effectiveAttirePermission("adjust", { level: "resist", restrained: false })).toBe("adjust");
    expect(effectiveAttirePermission("look", { level: "eager", restrained: false })).toBe("full");
    expect(effectiveAttirePermission("adjust", { level: "eager", restrained: false })).toBe("full");
    expect(effectiveAttirePermission("full", { level: "resist", restrained: false })).toBe("full");
    expect(effectiveAttirePermission("look", { level: "hesitant", restrained: true })).toBe("full");
  });

  it("场合从在场名单推：有第三人在就是人前，只有两人是独处，缺席/空名单不辨", () => {
    expect(occasionFromPresent(["阮白", "青鸾", "顾砚"], "阮白", "青鸾")).toBe("public");
    expect(occasionFromPresent(["阮白", "青鸾"], "阮白", "青鸾")).toBe("private");
    expect(occasionFromPresent(["顾砚"], "阮白", "青鸾")).toBe("unknown");
    expect(occasionFromPresent([], "阮白", "青鸾")).toBe("unknown");
    expect(occasionFromPresent(null, "阮白", "青鸾")).toBe("unknown");
  });

  it("意愿行可把人名补到主语上；快照字段齐全", () => {
    const v = willingnessFor({ bondKind: "spouse", occasion: "private" });
    expect(withWillingnessTarget(v, "顾砚")).toMatch(/^顾砚此刻是主动的/);
    const snap = willingnessSnapshot(v);
    expect(snap).toMatchObject({ level: "eager", label: "主动", allowPrivate: true, restrained: false, occasion: "private" });
    expect(typeof snap.line).toBe("string");
    expect(snap.value).toBeGreaterThanOrEqual(62);
  });
});

describe("v3.59.0 · 接线：衣装 / 全身 / 面板都按意愿层次走", () => {
  it("衣装路由：算意愿、按有效权限放行或回绝、回执带 willingness、提示词带意愿行", () => {
    const route = read("src/app/api/game/world/attire/route.ts");
    for (const k of [
      "willingnessFor(",
      "effectiveAttirePermission(",
      "occasionFromPresent(",
      "seedTendencyBook(",
      "willingnessSnapshot(",
      "buildAttireRefusalPrompt(",
      "refused: true",
      "willingnessLine",
      "loadScene(",
    ]) expect(route).toContain(k);
  });

  it("衣装提示词：肯与不肯各有自己的说法，拒绝必须写「没得逞」", () => {
    const attire = read("src/core/game/attire.ts");
    expect(attire).toContain("export function buildAttireRefusalPrompt(");
    expect(attire).toContain("willingnessLine?: string");
    expect(attire).toContain("stockAttireReaction(");
    expect(attire).toContain("will?: WillingnessLevel");
  });

  it("全身路由：不再用 403 硬锁，改成意愿回绝；提示词带意愿行且已吃透制服判定", () => {
    const route = read("src/app/api/game/world/fullbody/route.ts");
    for (const k of ["willingnessFor(", "effectiveAttirePermission(", "occasionFromPresent(", "buildAttireRefusalPrompt(", "willingnessLine", "refused: true"]) {
      expect(route).toContain(k);
    }
    expect(route).not.toContain("只能看着");
    expect(route).not.toContain("status: 403");
    const fb = read("src/core/game/fullbody.ts");
    expect(fb).toContain("willingnessLine?: string");
  });

  it("面板：展示她的意愿（三档）与因果，按钮不再按「只能看」锁死", () => {
    const panel = read("src/components/game/saga/AttirePanel.tsx");
    expect(panel).toContain("willingness?:");
    expect(panel).toContain("at-will");
    expect(panel).toContain("data-will=");
    expect(panel).toContain("res.refused");
    expect(panel).toContain("她的意愿");
    expect(panel).not.toContain("return !isSelf && data?.permission === \"look\";");
  });

  it("主叙事意愿板：在场每个人一行，人前抗拒、独处松口、被制住仍可抗拒；正文提示词已接线", () => {
    const people = [
      { name: "阮白" },
      { name: "青鸾", bondKind: null, stage: null, score: 0, tendency: {} },
      { name: "顾砚", link: { bond: "spouse" }, stage: "vow", score: 60, tendency: {} },
    ];
    // 人前：青鸾抗拒、顾砚（夫妻情厚）主动
    const pub = buildWillingnessBoard({ me: "阮白", present: ["阮白", "青鸾", "顾砚"], people: people as never });
    expect(pub).toContain("此刻她们的心意");
    expect(pub).toContain("众目睽睽");
    expect(pub).toMatch(/青鸾此刻心里是抗拒的（众目睽睽）/);
    expect(pub).toMatch(/顾砚此刻是主动的/);
    expect(pub).not.toContain("- 阮白"); // 主角自己不成一行

    // 独处：青鸾半推半就
    const alone = buildWillingnessBoard({ me: "阮白", present: ["阮白", "青鸾"], people: people.slice(0, 2) as never });
    expect(alone).toMatch(/青鸾此刻半推半就（四下无人）/);
    expect(alone).not.toContain("众目睽睽");

    // 被制住：仍是抗拒，但写明「不是肯了」
    const bound = buildWillingnessBoard({
      me: "阮白",
      present: ["阮白", "青鸾", "顾砚"],
      people: [{ name: "青鸾", tendency: {}, restrained: true }],
    } as never);
    expect(bound).toMatch(/青鸾此刻心里是抗拒的/);
    expect(bound).toContain("不是肯了");
    expect(bound).toContain("绝不许写成欣然顺从");

    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("buildWillingnessBoard({");
    expect(engine).toContain("seedTendencyBook(normalizeReputeBook(extParsed.repute), attireSheets)");
    expect(engine).toContain("playerRelationships({ playerName: who, links: extParsed.links, events: extParsed.npcEvents })");
    expect(engine).toContain("tendencyOfEntry(reputeOf(willBook, n))");
    expect(engine).toContain("ctx.attireBoard = `${ctx.attireBoard || \"\"}");
  });
});
