import { describe, expect, it, vi } from "vitest";
import { EMPTY_PLACES } from "./place-ledger";
import { advanceWorldArcs, advanceWorldArcsLLM, enteredArcBeat } from "./world-arcs-turn";
import { seedArcs, type HeavenSecret, type WorldArc } from "./world-arcs";

const mockGenerateArc = vi.fn();
const mockGenerateSeedArcs = vi.fn();
const mockGenerateHeavenSecret = vi.fn();
vi.mock("./world-arcs-llm", () => ({
  generateArc: (...a: any[]) => mockGenerateArc(...a),
  generateSeedArcs: (...a: any[]) => mockGenerateSeedArcs(...a),
  generateHeavenSecret: (...a: any[]) => mockGenerateHeavenSecret(...a),
}));

const baseInput = {
  arcs: undefined,
  facts: undefined,
  places: EMPTY_PLACES,
  sessionId: "sess-turn",
  round: 3,
  day: 10,
  player: "阿青",
  people: ["阿青", "顾长庚"],
};

function firstTurn() {
  return advanceWorldArcs(baseInput);
}

describe("故事弧推一拍（引擎与面板共用）", () => {
  it("首拍播三条弧并推阶段；下一步风声落地：地方层级进地点账、玩家得到「听说」", () => {
    const t0 = firstTurn();
    expect(t0.arcs.map((a) => a.kind).sort()).toEqual(["channel", "long", "spark"]);
    const t1 = advanceWorldArcs({ ...baseInput, arcs: t0.arcs, facts: t0.facts, places: t0.places, round: 4, day: 11 });
    const long = t1.arcs.find((a) => a.kind === "long")!;
    expect(long.stage).toBe("rumor");
    expect(t1.places.known).toContain(long.place);
    expect(t1.places.sites?.[long.place]?.length).toBe(3);
    const main = t1.facts.find((f) => f.arcId === long.id && f.kind === "world")!;
    expect(main.knows.find((k) => k.name === "阿青")).toMatchObject({ via: "heard", confidence: "rumor" });
    // 隐藏随机事件：照样落事实，但没有任何知情者
    const spark = t1.arcs.find((a) => a.kind === "spark")!;
    const sparkFact = t1.facts.find((f) => f.arcId === spark.id && f.kind === "event")!;
    expect(sparkFact.knows).toEqual([]);
    // 隐藏弧的地方不进地点账
    expect(t1.places.known).not.toContain(spark.place);
  });

  it("玩家自己走到弧里写的地方＝入局：从听说升为亲历", () => {
    const t0 = firstTurn();
    const t1 = advanceWorldArcs({ ...baseInput, arcs: t0.arcs, facts: t0.facts, places: t0.places, round: 4, day: 11 });
    const long = t1.arcs.find((a) => a.kind === "long")!;
    const here = { ...t1.places, current: long.place };
    const t2 = advanceWorldArcs({ ...baseInput, arcs: t1.arcs, facts: t1.facts, places: here, round: 5, day: 12, currentPlace: long.place });
    const after = t2.arcs.find((a) => a.id === long.id)!;
    expect(after.stage).toBe("active");
    expect(t2.entered).toContain(long.title);
    const main = t2.facts.find((f) => f.arcId === long.id && f.kind === "world")!;
    expect(main.knows.find((k) => k.name === "阿青")).toMatchObject({ via: "witness", confidence: "certain" });
  });

  it("入局也可由面板指定（enterId）；隐藏弧只能标 active", () => {
    const t0 = firstTurn();
    const t1 = advanceWorldArcs({ ...baseInput, arcs: t0.arcs, facts: t0.facts, places: t0.places, round: 4, day: 11 });
    const channel = t1.arcs.find((a) => a.kind === "channel")!;
    const t2 = advanceWorldArcs({ ...baseInput, arcs: t1.arcs, facts: t1.facts, places: t1.places, round: 5, day: 12, enterId: channel.id });
    expect(t2.arcs.find((a) => a.id === channel.id)!.stage).toBe("active");
  });

  it("推演一步新起随机事件（隐藏），不会与在场弧撞名；同一轮重复推结果一致（幂等）", () => {
    const t1 = advanceWorldArcs({ ...baseInput, arcs: firstTurn().arcs, facts: firstTurn().facts, places: firstTurn().places, round: 4, day: 11, spawnSpark: true });
    expect(t1.arcs).toHaveLength(4);
    const born = t1.arcs[t1.arcs.length - 1];
    expect(born.kind).toBe("spark");
    expect(born.hidden).toBe(true);
    expect(t1.clashes.some((c) => c.arcId === born.id)).toBe(true);

    const again = advanceWorldArcs({ ...baseInput, arcs: t1.arcs, facts: t1.facts, places: t1.places, round: 4, day: 11 });
    expect(again.arcs.map((a: WorldArc) => a.id)).toEqual(t1.arcs.map((a: WorldArc) => a.id));
    expect(again.facts.map((f) => f.id)).toEqual(t1.facts.map((f) => f.id));
  });

  it("洞穴样板：两位守关人各怀心思、一道机关、五绝只来一人、有谈/分/打与偷袭致死的余地", () => {
    const t0 = firstTurn();
    const t1 = advanceWorldArcs({ ...baseInput, arcs: t0.arcs, facts: t0.facts, places: t0.places, round: 4, day: 11, spawnCave: true });
    const cave = t1.arcs.find((a) => a.title.endsWith("秘宝洞穴"))!;
    expect(cave).toBeTruthy();
    expect(cave.kind).toBe("long");
    expect(cave.actors.filter((a) => a.role.startsWith("守关人"))).toHaveLength(2);
    expect(cave.actors.filter((a) => a.role.startsWith("五绝之一"))).toHaveLength(1);
    expect(cave.sites.map((s) => s.tier)).toEqual(["outer", "inner", "core"]);
    expect(cave.sites[1].purpose).toContain("陷阱");
    expect(cave.sites[2].purpose).toMatch(/谈条件|动手|偷袭/);
    expect(cave.stakes).toContain("偷袭致死");
    // 两位守关人与五绝都盯上「洞中秘宝」→ 撞点
    expect(t1.clashes.some((c) => c.arcId === cave.id && c.kind === "contest" && c.about === "洞中秘宝")).toBe(true);
    // 已有在走的洞穴弧不再重复起
    const t2 = advanceWorldArcs({ ...baseInput, arcs: t1.arcs, facts: t1.facts, places: t1.places, round: 5, day: 12, spawnCave: true });
    expect(t2.arcs.filter((a) => a.title.endsWith("秘宝洞穴"))).toHaveLength(1);
  });

  it("站在弧地的某一层里（山门/看台/擂台）也算走到那处地方＝入局", () => {
    const t0 = firstTurn();
    const t1 = advanceWorldArcs({ ...baseInput, arcs: t0.arcs, facts: t0.facts, places: t0.places, round: 4, day: 11 });
    const long = t1.arcs.find((a) => a.kind === "long")!;
    const siteName = long.sites[0].name;
    // 玩家此刻登记在「山门」——不是弧写的地点名本身，而是这处的第一层
    const inside = { ...t1.places, current: siteName };
    const t2 = advanceWorldArcs({ ...baseInput, arcs: t1.arcs, facts: t1.facts, places: inside, round: 5, day: 12, currentPlace: siteName });
    const after = t2.arcs.find((a) => a.id === long.id)!;
    expect(after.stage).toBe("active");
    expect(t2.entered).toContain(long.title);
  });

  it("入局回执：玩家走到的弧给一句话（最多一条），没入局就不说话", () => {
    expect(enteredArcBeat(["嵩山·论剑"])).toEqual(["你已踏进「嵩山·论剑」的局里。"]);
    expect(enteredArcBeat([])).toEqual([]);
    expect(enteredArcBeat(["", "  "])).toEqual([]);
    expect(enteredArcBeat(["甲", "乙"]).length).toBe(1);
  });

  it("势力传播：同势力的人当轮就知道（faction 事实）", () => {
    const t0 = firstTurn();
    const t1 = advanceWorldArcs({ ...baseInput, arcs: t0.arcs, facts: t0.facts, places: t0.places, round: 4, day: 11 });
    const seeded: WorldArc[] = t1.arcs;
    const withFaction = advanceWorldArcs({
      ...baseInput,
      arcs: seeded,
      facts: [...t1.facts, { id: "wf_fac", round: 1, kind: "event", weight: "major", scope: "faction", factions: ["青云宗"], text: "青云宗后山起了火", truth: "true", knows: [], source: "test" }],
      places: t1.places,
      round: 4,
      day: 11,
      factionOf: { 顾长庚: "青云宗" },
    });
    const fac = withFaction.facts.find((f) => f.id === "wf_fac")!;
    expect(fac.knows.find((k) => k.name === "顾长庚")).toMatchObject({ via: "faction", confidence: "certain" });
    expect(fac.knows.some((k) => k.name === "阿青")).toBe(false);
  });

  it("heavenSecret 透出：纯函数原样带出入参，没有就不带，且自身不调 LLM", () => {
    const secret: HeavenSecret = {
      id: "hs-turn",
      title: "旧约背后的定数",
      truth: "幕后人借论剑把五绝聚齐，只为取出山腹中的那件东西",
      omens: ["驿马无字", "灰衣人不饮茶"],
      inexorable: "无论玩家怎么做，旧约终将归位",
      round: 3,
    };
    const t0 = firstTurn();
    expect(t0.heavenSecret).toBeUndefined();
    const t1 = advanceWorldArcs({ ...baseInput, arcs: t0.arcs, facts: t0.facts, places: t0.places, round: 4, heavenSecret: secret });
    expect(t1.heavenSecret).toBe(secret);
    // 纯函数无状态：不传就不带；调用方把 t1.heavenSecret 传回即可一路保留
    const t2 = advanceWorldArcs({ ...baseInput, arcs: t1.arcs, facts: t1.facts, places: t1.places, round: 5 });
    expect(t2.heavenSecret).toBeUndefined();
    const t3 = advanceWorldArcs({ ...baseInput, arcs: t2.arcs, facts: t2.facts, places: t2.places, round: 6, heavenSecret: t1.heavenSecret });
    expect(t3.heavenSecret).toBe(secret);
    expect(mockGenerateHeavenSecret).not.toHaveBeenCalled();
  });

  it("advanceWorldArcsLLM：spawnHeavenSecret 且尚无时生成天机并透出；失败不崩", async () => {
    const t0 = firstTurn();
    const secret: HeavenSecret = {
      id: "hs-llm",
      title: "论剑的真正由头",
      truth: "有人在暗中催着五绝齐聚，借这一场把旧账一次算清",
      omens: ["山门外多了无字驿马"],
      inexorable: "玩家只能陪这段命运走到结尾",
      round: 4,
    };
    mockGenerateHeavenSecret.mockReset().mockResolvedValueOnce(secret);
    mockGenerateArc.mockReset();
    const out = await advanceWorldArcsLLM({
      ...baseInput,
      arcs: t0.arcs,
      facts: t0.facts,
      places: t0.places,
      round: 4,
      spawnHeavenSecret: true,
    });
    expect(out.heavenSecret).toEqual(secret);
    expect(mockGenerateHeavenSecret).toHaveBeenCalledTimes(1);

    // 已有天机时不再重复生成
    const again = await advanceWorldArcsLLM({
      ...baseInput,
      arcs: out.arcs,
      facts: out.facts,
      places: out.places,
      round: 5,
      heavenSecret: secret,
      spawnHeavenSecret: true,
    });
    expect(again.heavenSecret).toEqual(secret);
    expect(mockGenerateHeavenSecret).toHaveBeenCalledTimes(1);

    // 生成失败不崩、不带天机
    mockGenerateHeavenSecret.mockRejectedValueOnce(new Error("llm down"));
    const failed = await advanceWorldArcsLLM({
      ...baseInput,
      arcs: t0.arcs,
      facts: t0.facts,
      places: t0.places,
      round: 4,
      spawnHeavenSecret: true,
    });
    expect(failed.heavenSecret).toBeUndefined();
    expect(failed.arcs.length).toBeGreaterThan(0);
  });

  it("默认自动续接：不传 spawnSequel，advanceWorldArcsLLM 也沿 opening/sequelHook 往下长一条后续", async () => {
    const t0 = firstTurn();
    const root = t0.arcs.find((a) => a.kind === "long")!;
    root.stage = "active";
    root.sequelHook = "旧约重提，牵出擂台下的暗室";
    root.opening = "生死牌还空着一行，玩家可递话也可不去";
    const template = seedArcs({ sessionId: "sess-turn", round: 4 }).find((a) => a.kind === "spark")!;
    const sequel: WorldArc = {
      ...template,
      id: "seq-auto-1",
      title: "旧约重提·暗室",
      place: root.place,
      stage: "rumor",
      createdRound: 4,
      dueRound: 14,
      hidden: false,
      parentArcId: root.id,
      episode: 1,
    };
    mockGenerateArc.mockReset().mockResolvedValueOnce(sequel);
    mockGenerateHeavenSecret.mockReset();
    const out = await advanceWorldArcsLLM({
      ...baseInput,
      arcs: t0.arcs,
      facts: t0.facts,
      places: t0.places,
      round: 4,
    });
    const joined = out.arcs.find((a) => a.id === "seq-auto-1");
    expect(joined).toBeTruthy();
    expect(joined!.parentArcId).toBe(root.id);
    expect(joined!.episode).toBe(1);
    expect(joined!.storyLine?.startsWith("旧约重提，牵出擂台下的暗室")).toBe(true);
    // 提示词里带着后续钩子与天然口子
    const clue = String(mockGenerateArc.mock.calls[0]?.[1]?.synopsis || "");
    expect(clue).toContain(root.sequelHook!);
    expect(clue).toContain(root.opening!);
  });
});
