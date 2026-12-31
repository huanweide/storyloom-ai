import { describe, expect, it } from "vitest";
import { EMPTY_PLACES, type SiteEntry } from "./place-ledger";
import { MAX_ARCS, type ArcNest, type WorldArc } from "./world-arcs";
import { arcsWithSequel, chainOf, nestsToSiteEntries, sequelCandidates, worldAutoSteps } from "./world-arcs-chain";
import { advanceWorldArcs } from "./world-arcs-turn";

function makeArc(over: Partial<WorldArc> & { id: string }): WorldArc {
  return {
    kind: "long",
    theme: "tournament",
    title: `弧·${over.id}`,
    premise: "一场牵动一方的论剑旧约，正沿着旧人旧物往下长。",
    place: "华山",
    truth: "true",
    stage: "active",
    createdRound: 1,
    dueRound: 12,
    sites: [
      { name: "山门", tier: "outer", intro: "石坊", purpose: "验名" },
      { name: "看台", tier: "inner", intro: "青石", purpose: "观战" },
      { name: "擂台", tier: "core", intro: "石台", purpose: "比武" },
    ],
    actors: [],
    things: [],
    stakes: "旧约作废，名头旁落",
    agenda: [{ stage: "seed", text: "帖子已发" }],
    rewards: ["名头"],
    hidden: false,
    ...over,
  };
}

describe("sequelCandidates（回响链，不无限分叉、最多 4 拍）", () => {
  it("只认已入局/了结/落幕或带 sequelHook 的弧，且 episode < 4", () => {
    const arcs = [
      makeArc({ id: "seed", stage: "seed" }),
      makeArc({ id: "seed-hook", stage: "seed", sequelHook: "起念就埋了钩子" }),
      makeArc({ id: "active", stage: "active", sequelHook: "旧约牵出另一座山门" }),
      makeArc({ id: "resolved", stage: "resolved" }),
      makeArc({ id: "expired", stage: "expired" }),
      makeArc({ id: "ep3", stage: "active", episode: 3, sequelHook: "第四次后续" }),
      makeArc({ id: "ep4", stage: "resolved", episode: 4, sequelHook: "到此收束" }),
    ];
    const got = sequelCandidates(arcs, 10).map((c) => c.parent.id);
    expect(got).toContain("active");
    expect(got).toContain("resolved");
    expect(got).toContain("expired");
    expect(got).toContain("ep3");
    expect(got).toContain("seed-hook");
    expect(got).not.toContain("seed");
    expect(got).not.toContain("ep4");
  });

  it("有后续弧在走时不重复分叉；后续了结后才允许再续", () => {
    const parent = makeArc({ id: "root", stage: "active", sequelHook: "失物牵出旧案" });
    const live = makeArc({ id: "seq1", parentArcId: "root", episode: 1, stage: "rumor" });
    expect(sequelCandidates([parent, live], 5).map((c) => c.parent.id)).not.toContain("root");
    const ended = { ...live, stage: "resolved" as const };
    expect(sequelCandidates([parent, ended], 5).map((c) => c.parent.id)).toContain("root");
  });

  it("parentArcId 用标题指认同样算占用；候选沿最新一拍优先，返回 hook/place/episode", () => {
    const root = makeArc({ id: "root", title: "华山·论剑", stage: "resolved", sequelHook: "旧约重提" });
    const seq = makeArc({ id: "seq", title: "旧约重提·山门", parentArcId: "华山·论剑", episode: 1, stage: "open", sequelHook: "再牵出石室" });
    // seq 还在走，按标题占住了 root，root 不再分叉
    const cands = sequelCandidates([root, seq], 6);
    expect(cands.map((c) => c.parent.id)).toEqual(["seq"]);
    expect(cands[0]).toMatchObject({ episode: 1, hook: "再牵出石室", place: "华山" });
    // seq 了结后，两条都可往下长，且最新一拍（episode 1）排在前
    expect(sequelCandidates([root, { ...seq, stage: "resolved" }], 6).map((c) => c.parent.id)).toEqual(["seq", "root"]);
  });
});

describe("arcsWithSequel（接入后续弧、留回响、控上限）", () => {
  it("补 parentArcId / episode，并把父弧 sequelHook 记进无 storyLine 的后续弧前缀", () => {
    const root = makeArc({ id: "root", stage: "resolved", episode: 0, sequelHook: "失落的旧约被人重提" });
    const sequel = makeArc({ id: "seq1", title: "旧约重提", stage: "seed", parentArcId: "root" });
    const out = arcsWithSequel([root], sequel);
    const got = out.find((a) => a.id === "seq1")!;
    expect(got.parentArcId).toBe("root");
    expect(got.episode).toBe(1);
    expect(got.storyLine?.startsWith("失落的旧约被人重提")).toBe(true);
  });

  it("父弧按标题指认时归正为 id；后续弧自带 storyLine/episode 则保留", () => {
    const root = makeArc({ id: "root", title: "华山·论剑", sequelHook: "钩子" });
    const sequel = makeArc({
      id: "seq2",
      parentArcId: "华山·论剑",
      episode: 2,
      storyLine: "自有的一条完整故事线：本源到结局。",
    });
    const got = arcsWithSequel([root], sequel).find((a) => a.id === "seq2")!;
    expect(got.parentArcId).toBe("root");
    expect(got.episode).toBe(2);
    expect(got.storyLine).toBe("自有的一条完整故事线：本源到结局。");
  });

  it("未填 parentArcId 时按第一条候选自动认亲；重复 id 不叠加", () => {
    const root = makeArc({ id: "root", sequelHook: "钩子" });
    const orphan = makeArc({ id: "seq1", parentArcId: undefined });
    const once = arcsWithSequel([root], orphan);
    expect(once.find((a) => a.id === "seq1")!.parentArcId).toBe("root");
    expect(arcsWithSequel(once, orphan)).toHaveLength(once.length);
  });

  it("超过 MAX_ARCS 时优先挤掉 expired/resolved 最旧的，新的后续弧留下", () => {
    const olds = Array.from({ length: MAX_ARCS }, (_, i) =>
      makeArc({
        id: `old${i}`,
        stage: i < 3 ? ("expired" as const) : ("active" as const),
        createdRound: i + 1,
        revRound: i + 1,
      }),
    );
    olds[0].sequelHook = "旧约";
    const sequel = makeArc({ id: "new", parentArcId: "old0", stage: "seed" });
    const out = arcsWithSequel(olds, sequel);
    expect(out).toHaveLength(MAX_ARCS);
    expect(out.some((a) => a.id === "new")).toBe(true);
    expect(out.some((a) => a.id === "old0")).toBe(false);
    expect(out.some((a) => a.id === "old1")).toBe(true);
  });
});

describe("nestsToSiteEntries（多层嵌套地图）", () => {
  const sites: SiteEntry[] = [
    { name: "洞口", tier: "outer", intro: "石隙", purpose: "辨入口" },
    { name: "石廊", tier: "inner", gate: "破机关", purpose: "过陷阱" },
    { name: "石室", tier: "core", purpose: "取物" },
  ];

  it("只对 under 命中已有 site 名的 nest 生效，tier 继承宿主", () => {
    const nests: ArcNest[] = [
      { under: "石廊", name: "廊下暗道", intro: "石板下有空腔", purpose: "绕开机关", gate: "撬开石板" },
      { under: "不存在的层", name: "凭空层", intro: "无宿主", purpose: "不该出现" },
      { under: "石室", name: "石台暗格", intro: "更深处的一格", purpose: "取夹层里的旧约" },
    ];
    const out = nestsToSiteEntries(nests, sites);
    expect(out.map((s) => s.name)).toEqual(["洞口", "石廊", "廊下暗道", "石室", "石台暗格"]);
    expect(out.find((s) => s.name === "廊下暗道")).toMatchObject({
      tier: "inner",
      gate: "撬开石板",
      purpose: "绕开机关",
    });
    // 宿主已是 core，嵌套仍是 core，用 intro/purpose 表达「更深处」
    expect(out.find((s) => s.name === "石台暗格")).toMatchObject({ tier: "core", intro: "更深处的一格" });
    expect(out.map((s) => s.tier)).toEqual(["outer", "inner", "inner", "core", "core"]);
  });

  it("去重（同名只留先出现的）并按 outer/inner/core 排序、最多 6 条", () => {
    const extra: ArcNest[] = [
      { under: "洞口", name: "洞口", intro: "重名", purpose: "重复" },
      { under: "洞口", name: "藤后小洞", intro: "更外", purpose: "探路" },
      { under: "石室", name: "石台暗格", intro: "更深", purpose: "取物" },
      { under: "石室", name: "暗格夹层", intro: "再深", purpose: "验明" },
    ];
    const out = nestsToSiteEntries(extra, sites);
    expect(out).toHaveLength(6);
    expect(new Set(out.map((s) => s.name)).size).toBe(6);
    expect(out.map((s) => s.tier)).toEqual(["outer", "outer", "inner", "core", "core", "core"]);
  });
});

describe("chainOf（来源链）", () => {
  it("从本源顺着 parentArcId 排到该弧本身", () => {
    const root = makeArc({ id: "root", stage: "resolved", sequelHook: "钩子" });
    const s1 = makeArc({ id: "s1", parentArcId: "root", episode: 1, sequelHook: "钩子2" });
    const s2 = makeArc({ id: "s2", parentArcId: "s1", episode: 2 });
    expect(chainOf([s2, root, s1], "s2").map((a) => a.id)).toEqual(["root", "s1", "s2"]);
    expect(chainOf([s2, root, s1], "root").map((a) => a.id)).toEqual(["root"]);
    expect(chainOf([s2, root, s1], "不存在")).toEqual([]);
  });

  it("环与标题指认不会死循环", () => {
    const a = makeArc({ id: "a", title: "甲", parentArcId: "乙" });
    const b = makeArc({ id: "b", title: "乙", parentArcId: "甲" });
    expect(chainOf([a, b], "a").length).toBeLessThanOrEqual(2);
  });
});

describe("worldAutoSteps（玩家不动时，世界自己会走的那一步）", () => {
  it("只取未了结、已出风声的可见弧；autoBeat 优先，缺省退回 stakes / 第一条未发生的 agenda，并标出 opening", () => {
    const arcs = [
      makeArc({
        id: "with-beat",
        stage: "open",
        autoBeat: "玩家不动，主事人当夜便封山开死斗",
        opening: "生死牌还空着一行签押，玩家可递话也可不去",
      }),
      makeArc({ id: "fallback-stakes", stage: "rumor", stakes: "旧约作废，名头落到旁人手里" }),
      makeArc({
        id: "fallback-agenda",
        stage: "rumor",
        stakes: "",
        agenda: [
          { stage: "seed", text: "已发生的起念" },
          { stage: "open", text: "山门将开，各派陆续到场" },
        ],
      }),
      makeArc({ id: "seed", stage: "seed", autoBeat: "还没人知道" }),
      makeArc({ id: "active", stage: "active", autoBeat: "局中照走一步" }),
      makeArc({ id: "resolved", stage: "resolved", autoBeat: "不该出现" }),
      makeArc({ id: "hidden", stage: "open", hidden: true, autoBeat: "无人知晓" }),
      makeArc({ id: "future", stage: "open", createdRound: 20, autoBeat: "尚未起" }),
    ];
    const got = worldAutoSteps(arcs, 10);
    expect(got.map((s) => s.arcId)).toEqual(["with-beat", "fallback-stakes", "fallback-agenda", "active"]);
    expect(got[0].beat).toBe("玩家不动，主事人当夜便封山开死斗");
    expect(got[0].opening).toContain("玩家可递话也可不去");
    expect(got[1].beat).toBe("旧约作废，名头落到旁人手里");
    expect(got[1].opening).toBeUndefined();
    expect(got[2].beat).toBe("山门将开，各派陆续到场");
    expect(got[3].beat).toBe("局中照走一步");
    // 不写结局、不替玩家决定，只写世界自己的力
    expect(got.map((s) => s.beat).join("\n")).not.toMatch(/结局是|一定会|必然/);
  });

  it("空列表返回空数组，不崩", () => {
    expect(worldAutoSteps([], 3)).toEqual([]);
    expect(worldAutoSteps(undefined as any, 3)).toEqual([]);
  });
});

describe("advanceWorldArcs 集成：generated.sequels 与 nests 落进地点账", () => {
  it("后续弧并入弧列表、带上 parent/episode/回响故事线，nests 多层嵌套写进 places.sites", () => {
    const t0 = advanceWorldArcs({
      arcs: undefined,
      facts: undefined,
      places: EMPTY_PLACES,
      sessionId: "sess-chain",
      round: 3,
      player: "阿青",
    });
    const root = t0.arcs.find((a) => a.kind === "long")!;
    root.sequelHook = "旧约被人重提，牵出擂台下的暗室";
    root.stage = "active";

    const sequel = makeArc({
      id: "seq-root-1",
      title: "旧约重提·擂台暗室",
      place: root.place,
      stage: "rumor",
      createdRound: 4,
      dueRound: 14,
      parentArcId: root.id,
      sites: [
        { name: "山门", tier: "outer", intro: "石坊", purpose: "验名" },
        { name: "看台", tier: "inner", intro: "青石", purpose: "观战" },
        { name: "擂台", tier: "core", intro: "石台", purpose: "比武" },
      ],
      nests: [
        { under: "擂台", name: "台下暗室", intro: "擂台石阶下的暗格", purpose: "验旧约真伪" },
        { under: "不存在的层", name: "不该出现", intro: "", purpose: "无宿主" },
      ],
    });

    const t1 = advanceWorldArcs({
      arcs: t0.arcs,
      facts: t0.facts,
      places: t0.places,
      sessionId: "sess-chain",
      round: 4,
      player: "阿青",
      generated: { sequels: [sequel] },
    });
    const joined = t1.arcs.find((a) => a.id === "seq-root-1")!;
    expect(joined).toBeTruthy();
    expect(joined.parentArcId).toBe(root.id);
    expect(joined.episode).toBe(1);
    expect(joined.storyLine?.startsWith("旧约被人重提")).toBe(true);
    expect(chainOf(t1.arcs, joined.id).map((a) => a.id)).toEqual([root.id, joined.id]);

    const siteNames = (t1.places.sites?.[root.place] || []).map((s) => s.name);
    expect(siteNames).toContain("台下暗室");
    expect(siteNames).not.toContain("不该出现");
    expect(t1.places.sites?.[root.place]?.find((s) => s.name === "台下暗室")?.tier).toBe("core");
    expect(siteNames).toHaveLength(4);
  });
});
