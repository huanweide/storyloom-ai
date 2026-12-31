import { describe, expect, it } from "vitest";
import {
  arcHasConsciousness,
  arcProgress,
  arcView,
  appendArc,
  canEnterArc,
  enterArc,
  makeCave,
  mergeArcFacts,
  nextArc,
  readArcs,
  seedArcs,
  tickArcs,
  type WorldArc,
} from "./world-arcs";
import { factsKnownBy } from "./world-facts";

const base = { sessionId: "sess-test", round: 3, knownPlaces: ["落石镇", "坊市", "坊市后山"] };

function allArcs(): WorldArc[] {
  return seedArcs(base);
}

describe("故事弧 · 有意识的随机事件", () => {
  it("首批三弧：长期事件 + 长期资源渠道 + 随机事件各一，确定性可复现", () => {
    const a = allArcs();
    expect(a.map((x) => x.kind).sort()).toEqual(["channel", "long", "spark"]);
    const b = allArcs();
    expect(b.map((x) => x.title + x.place)).toEqual(a.map((x) => x.title + x.place));
    expect(a[0].id).toBe(b[0].id);
  });

  it("每一步都有意识：每个生成弧都有后果、诉求、场地用途、下一步（拒绝喝酒摆烂）", () => {
    const arcs = [...allArcs(), nextArc(allArcs(), base, 1), nextArc(allArcs(), base, 2), nextArc(allArcs(), base, 3)];
    for (const arc of arcs) {
      const check = arcHasConsciousness(arc);
      expect({ title: arc.title, missing: check.missing }).toEqual({ title: arc.title, missing: [] });
      expect(check.ok).toBe(true);
      expect(arc.stakes.length).toBeGreaterThan(3);
      expect(arc.actors.every((a) => a.want.trim().length >= 3)).toBe(true);
      expect(arc.sites.every((s) => s.purpose.trim().length > 0)).toBe(true);
      expect(arc.agenda.length).toBeGreaterThan(0);
      expect(arc.rewards.length).toBeGreaterThan(0);
    }
  });

  it("长期资源渠道有外城 / 内城 / 里城三层，后两层带门禁；且永不自然过期", () => {
    const channel = allArcs().find((a) => a.kind === "channel")!;
    expect(channel.sites.map((s) => s.tier)).toEqual(["outer", "inner", "core"]);
    expect(channel.sites[0].gate).toBeUndefined();
    expect(channel.sites[1].gate).toBeTruthy();
    expect(channel.sites[2].gate).toBeTruthy();
    expect(channel.dueRound).toBe(0);
    const late = tickArcs([channel], 1000);
    expect(late[0].stage).not.toBe("expired");
    expect(late[0].stage).not.toBe("resolved");
  });

  it("随机事件（spark）是隐藏的：没人知道，只提醒推演者", () => {
    const spark = allArcs().find((a) => a.kind === "spark")!;
    expect(spark.hidden).toBe(true);
    expect(spark.truth).toBe("unknown");
    const facts = mergeArcFacts([], [tickArcs([spark], 4)[0]], { round: 4, player: "玩家" });
    // seed 阶段不落；推到 rumor 之后落成事实，但 knows 必须为空
    expect(facts.length).toBeGreaterThan(0);
    const main = facts.find((f) => f.arcId === spark.id && f.kind === "event")!;
    expect(main.knows).toEqual([]);
    expect(factsKnownBy(facts, "玩家")).toHaveLength(0);
    // 不导出到前端视图：hidden 标记还在，但 source 不在 ArcView 里
    const v = arcView(spark);
    expect(v.hidden).toBe(true);
    expect("source" in v).toBe(false);
  });

  it("长期事件会走 seed → rumor → open → resolved；玩家入局升 active", () => {
    const long = allArcs().find((a) => a.kind === "long")!;
    const created = long.createdRound;
    const r1 = tickArcs([long], created + 1)[0];
    expect(r1.stage).toBe("rumor");
    const r2 = tickArcs([r1], created + 4)[0];
    expect(r2.stage).toBe("open");
    const active = enterArc([r2], r2.id, created + 4)[0];
    expect(active.stage).toBe("active");
    const done = tickArcs([r2], created + 20)[0];
    expect(done.stage).toBe("resolved");
  });

  it("长期事件在 rumor 阶段会落事实，玩家是「听说」不是亲见；open 后才有其他人传开", () => {
    const long = allArcs().find((a) => a.kind === "long")!;
    const atSeed = mergeArcFacts([], [long], { round: long.createdRound, day: 10, player: "玩家" });
    expect(atSeed).toHaveLength(0);
    const rumor = tickArcs([long], long.createdRound + 1)[0];
    const facts = mergeArcFacts([], [rumor], { round: long.createdRound + 1, day: 11, player: "玩家" });
    const main = facts.find((f) => f.arcId === long.id && f.kind === "world")!;
    expect(main).toBeTruthy();
    const playerKnow = main.knows.find((k) => k.name === "玩家")!;
    expect(playerKnow.via).toBe("heard");
    expect(playerKnow.confidence).toBe("rumor");
    expect(main.scope).toBe("global");
  });

  it("再次触发随机事件不会给出同一条；归档上限 12", () => {
    const arcs = allArcs();
    const n1 = nextArc(arcs, base, 1);
    const n2 = nextArc([...arcs, n1], base, 2);
    expect(n1.id).not.toBe(n2.id);
    let acc: WorldArc[] = [];
    for (let i = 0; i < 20; i++) acc = appendArc(acc, nextArc(acc, base, i));
    expect(acc.length).toBeLessThanOrEqual(12);
  });

  it("阶段轨：四步（已起念→初闻风声→正当时→已入局），当前步唯一；了结/落幕后不再有当前步", () => {
    const long = allArcs().find((a) => a.kind === "long")!;
    const labels = (a: WorldArc) => arcProgress(a).map((s) => `${s.label}${s.reached ? "✓" : ""}${s.current ? "●" : ""}`);
    expect(labels(long)).toEqual(["已起念✓●", "初闻风声", "正当时", "已入局"]);
    const rumor = tickArcs([long], long.createdRound + 1)[0];
    expect(arcProgress(rumor).map((s) => s.current)).toEqual([false, true, false, false]);
    expect(arcProgress(rumor).filter((s) => s.reached)).toHaveLength(2);
    const done = { ...long, stage: "resolved" as const };
    expect(arcProgress(done).every((s) => s.reached)).toBe(true);
    expect(arcProgress(done).some((s) => s.current)).toBe(false);
  });

  it("能不能入局：只有「已出风声」（初闻风声/正当时）的可见弧才给入局；种子/隐藏/已入局/已了结都不行", () => {
    const long = allArcs().find((a) => a.kind === "long")!;
    const spark = allArcs().find((a) => a.kind === "spark")!;
    expect(canEnterArc(long)).toBe(false); // seed
    const rumor = { ...long, stage: "rumor" as const };
    expect(canEnterArc(rumor)).toBe(true);
    expect(canEnterArc({ ...long, stage: "open" as const })).toBe(true);
    expect(canEnterArc({ ...long, stage: "active" as const })).toBe(false);
    expect(canEnterArc({ ...long, stage: "resolved" as const })).toBe(false);
    expect(canEnterArc({ ...long, stage: "expired" as const })).toBe(false);
    // 隐藏随机事件：无人知晓，无从入局
    expect(canEnterArc({ ...spark, stage: "open" })).toBe(false);
  });

  it("脏存档归一：缺 title/place 的丢弃，其余尽量保字段", () => {
    const list = readArcs([
      null,
      { kind: "spark", title: "", place: "某地", premise: "一二三四" },
      { kind: "long", title: "某台", place: "泰山", premise: "有一场比试", sites: [{ name: "台", purpose: "比武" }], actors: [{ name: "甲", want: "赢" }], rewards: ["名头"], stakes: "输了没脸", agenda: [{ stage: "seed", text: "开了" }] },
    ]);
    expect(list).toHaveLength(1);
    expect(list[0].kind).toBe("long");
  });

  it("剧情考据载体（lore）：碑文/规矩榜与 NPC 拒答都归一并透出到玩家视图，缺 text 但有 refusal 的也留", () => {
    const long = allArcs().find((a) => a.kind === "long")!;
    const withLore = readArcs([
      {
        ...long,
        lore: [
          { carrier: "规矩榜", title: "论剑旧例", text: "签生死状并押一件镇派之物为注", source: "贺守拙" },
          { carrier: "口述", title: "守关人", text: "", source: "贺守拙", refusal: "你还不配问这个" },
          { carrier: "碑文", title: "空条目", text: "" },
        ],
      },
    ])[0];
    expect(withLore.lore).toHaveLength(2);
    expect(withLore.lore![0].text).toContain("押一件镇派之物");
    expect(withLore.lore![1].refusal).toContain("不配问");
    const view = arcView(withLore);
    expect(view.lore?.length).toBe(2);
    expect(view.lore![1].refusal).toContain("不配问");
  });

  it("降级模板弧确定性补齐：LLM 不可用时每条弧也有剧情考据载体/NPC 拒答/角色护照/神人/展开口子", () => {
    for (const arc of allArcs()) {
      const view = arcView(arc);
      // 剧情可了解途径 + NPC 拒答
      expect(view.lore?.length, `${arc.title} 缺 lore`).toBeGreaterThanOrEqual(1);
      expect(view.lore!.some((l) => (l.text || "").length >= 8), `${arc.title} 无可读正文`).toBe(true);
      expect(view.lore!.some((l) => (l.refusal || "").length >= 6), `${arc.title} 无 NPC 拒答`).toBe(true);
      // 角色卡护照 + 记得玩家 + 至少一位神人
      expect(view.actors.every((a) => (a.identity || "").length >= 6), `${arc.title} 有白板人`).toBe(true);
      expect(view.actors.every((a) => (a.remembersPlayer || "").length >= 6), `${arc.title} 有角色不记得玩家`).toBe(true);
      expect(view.actors.some((a) => a.peerless), `${arc.title} 无神人`).toBe(true);
      // 物品有作用 + 外表 + 品质（物品卡自动生图有据）
      expect(view.things.every((t) => (t.appearance || "").length >= 4), `${arc.title} 物品缺外表`).toBe(true);
      expect(view.things.every((t) => !!t.tier), `${arc.title} 物品缺品质`).toBe(true);
      // 场景铺垫与展开口子
      expect((view.opening || "").length, `${arc.title} 缺 opening`).toBeGreaterThanOrEqual(6);
      expect((view.autoBeat || "").length, `${arc.title} 缺 autoBeat`).toBeGreaterThanOrEqual(6);
      expect((view.spectacle || "").length, `${arc.title} 缺 spectacle`).toBeGreaterThanOrEqual(6);
      expect((view.playerAnchor || "").length, `${arc.title} 缺 playerAnchor`).toBeGreaterThanOrEqual(6);
    }
    // makeCave 降级弧同样补齐
    const cave = arcView(makeCave("seed-r3", 3));
    expect(cave.lore?.some((l) => l.refusal)).toBe(true);
    expect(cave.actors.some((a) => a.peerless)).toBe(true);
  });
});
