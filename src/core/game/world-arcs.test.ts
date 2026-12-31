import { describe, expect, it } from "vitest";
import {
  arcHasConsciousness,
  arcView,
  appendArc,
  enterArc,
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

  it("脏存档归一：缺 title/place 的丢弃，其余尽量保字段", () => {
    const list = readArcs([
      null,
      { kind: "spark", title: "", place: "某地", premise: "一二三四" },
      { kind: "long", title: "某台", place: "泰山", premise: "有一场比试", sites: [{ name: "台", purpose: "比武" }], actors: [{ name: "甲", want: "赢" }], rewards: ["名头"], stakes: "输了没脸", agenda: [{ stage: "seed", text: "开了" }] },
    ]);
    expect(list).toHaveLength(1);
    expect(list[0].kind).toBe("long");
  });
});
