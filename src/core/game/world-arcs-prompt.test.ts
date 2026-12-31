import { describe, expect, it } from "vitest";
import { renderArcsBoard, renderFateBoard } from "./world-arcs-prompt";
import { seedArcs, tickArcs } from "./world-arcs";
import { collideWants } from "./world-wants";
import { buildGameSystemPrompt } from "./game-prompts";

const base = { sessionId: "sess-prompt", round: 3, knownPlaces: ["落石镇"] };

describe("故事弧 → 提示词（天下事 / 天机）", () => {
  it("可见弧进「天下正在走的事」：有诉求、有撞点、不写死结局；隐藏随机事件一个字都不进", () => {
    const arcs = tickArcs(seedArcs(base), base.round + 1);
    const clashes = collideWants(arcs);
    const board = renderArcsBoard(arcs, clashes);
    expect(board).toContain("天下正在走的事");
    expect(board).toContain("不是给玩家的任务清单");
    expect(board).toContain("将要撞上");
    expect(board).toContain("「旧约」");
    // 没有写死结果
    expect(board).not.toMatch(/结局是|一定会|必然/);
    // 隐藏的随机事件不进可见板
    const spark = arcs.find((a) => a.kind === "spark")!;
    expect(board).not.toContain(spark.title);
    // 还没出风声的不进
    const fresh = renderArcsBoard(seedArcs(base), []);
    expect(fresh).toBe("");
  });

  it("隐藏随机事件只进「天机」：明说没有任何人知道，堵死人物知情与旁白点破", () => {
    const arcs = tickArcs(seedArcs(base), base.round + 1);
    const fate = renderFateBoard(arcs, collideWants(arcs));
    const spark = arcs.find((a) => a.kind === "spark")!;
    expect(fate).toContain("天机");
    expect(fate).toContain("没有任何人知道");
    expect(fate).toContain(spark.title);
    expect(fate).toContain("不许任何人物说出");
    // 隐藏弧也能看到物与撞点
    expect(fate).toContain("物：");
    expect(fate).not.toContain("不是给玩家的任务清单");
  });

  it("没有隐藏弧时天机为空；一切了结后两块都不再出现", () => {
    const arcs = seedArcs(base).filter((a) => a.kind !== "spark");
    expect(renderFateBoard(tickArcs(arcs, base.round + 1), [])).toBe("");
    const dead = seedArcs(base).map((a) => ({ ...a, stage: "resolved" as const }));
    expect(renderArcsBoard(dead, [])).toBe("");
    expect(renderFateBoard(dead, [])).toBe("");
  });

  it("整段进系统提示词：世界事实簿后面紧接天下事与天机；没有时不留空标题", () => {
    const arcs = tickArcs(seedArcs(base), base.round + 1);
    const clashes = collideWants(arcs);
    const fateBoard = [renderArcsBoard(arcs, clashes), renderFateBoard(arcs, clashes)].join("\n\n");
    const ctx: any = {
      bookName: "测试书",
      chapterTitle: "第一章",
      currentRound: 3,
      totalWords: 100,
      maxWords: 3000,
      plotProgress: "中段",
      narrativeMode: "first",
      playAsName: "沈观澜",
      memorySection: "",
      playerExpSection: "",
      previousTurns: [],
      entities: [],
      items: [],
      characters: [],
      worldLore: [],
      cardNames: [],
      worldFacts: "### 世界事实簿（历史记下的既成事实；按知情口径标注）\n### 听说（…）\n- 〔嵩山〕有人在山上发帖",
      fateBoard,
      causalitySeeds: [],
      declaredFacts: [],
      goals: [],
    };
    const out = buildGameSystemPrompt(ctx);
    expect(out).toContain("天下正在走的事");
    expect(out).toContain("天机");
    expect(out).toContain("〔嵩山〕有人在山上发帖");
    expect(out.indexOf("世界事实簿")).toBeLessThan(out.indexOf("天下正在走的事"));
    // 没有天下事时，不出现天机/天下事标题
    const plain = buildGameSystemPrompt({ ...ctx, fateBoard: "" });
    expect(plain).not.toContain("## 天机");
    expect(plain).not.toContain("天下正在走的事");
  });
});
