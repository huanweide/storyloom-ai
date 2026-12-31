import { describe, expect, it } from "vitest";
import { renderArcsBoard, renderFateBoard, renderHeavenSecret } from "./world-arcs-prompt";
import { seedArcs, tickArcs, type HeavenSecret, type WorldArc } from "./world-arcs";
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

  it("玩家踏进过某一层：天下事里认这条长账，没走到的那层写明不能写成去过", () => {
    const arcs = tickArcs(seedArcs(base), base.round + 1);
    const long = arcs.find((a) => a.kind === "long")!;
    const [first, second, third] = long.sites.map((s) => s.name);
    const board = renderArcsBoard(arcs, collideWants(arcs), {
      visited: { [long.place]: { [first]: 2 } },
    });
    expect(board).toContain(`玩家已踏进过「${long.place}」的：${first}`);
    expect(board).toContain(`${second}、${third}还没走到`);
    expect(board).toContain("不能写成去过");
    // 没踏进过任何一层：不出现这句（不无中生有）
    const cold = renderArcsBoard(arcs, collideWants(arcs), { visited: { [long.place]: {} } });
    expect(cold).not.toContain("玩家已踏进过");
    // 不是这处地方的层名不算数
    const wrong = renderArcsBoard(arcs, collideWants(arcs), { visited: { 别处: { [first]: 1 } } });
    expect(wrong).not.toContain("玩家已踏进过");
  });

  it("没有隐藏弧时天机为空；一切了结后两块都不再出现", () => {
    const arcs = seedArcs(base).filter((a) => a.kind !== "spark");
    expect(renderFateBoard(tickArcs(arcs, base.round + 1), [])).toBe("");
    const dead = seedArcs(base).map((a) => ({ ...a, stage: "resolved" as const }));
    expect(renderArcsBoard(dead, [])).toBe("");
    expect(renderFateBoard(dead, [])).toBe("");
  });

  it("智展开口径：口子/不等玩家的 autoBeat/观摩/神人/记得玩家/玩家锚点，且硬规矩写明不等按钮", () => {
    const rich: WorldArc = {
      ...seedArcs(base).find((a) => a.kind === "long")!,
      stage: "open",
      opening: "擂台的生死牌还空着一行，玩家可替任何一方递话，也可不去",
      autoBeat: "玩家按兵不动，当夜主事人便带人封山，第二日直接开死斗",
      spectacle: "玩家第一次在坡口撞见老顽童赤手震退三名高手，来去全无章法",
      playerAnchor: "上届魁首临死把半截旧约塞进玩家手里，两派都认定他是经手人",
      actors: [
        {
          name: "周伯通",
          role: "老顽童",
          want: "看热闹、顺手搅局",
          stance: "wildcard",
          power: 99,
          peerless: true,
          remembersPlayer: "记得玩家曾在山脚替他挡过一记暗算，见了他便要拉着手比武",
        },
      ],
    };
    const board = renderArcsBoard([rich], []);
    expect(board).toContain("故事自带展开的口子，不依赖玩家点任何按钮");
    expect(board).toContain("别把世界写成停下来等玩家");
    expect(board).toContain(rich.opening!);
    expect(board).toContain("玩家可以选择不去，不去则由旁人按各自心思推进");
    expect(board).toContain(rich.autoBeat!);
    expect(board).toContain("不等玩家、世界自己会走的一步");
    expect(board).toContain(rich.spectacle!);
    expect(board).toContain("玩家可旁观，但不主导");
    expect(board).toContain(rich.playerAnchor!);
    expect(board).toContain("玩家已被此事定住");
    expect(board).toContain("神人，不按常理、不可拿捏");
    expect(board).toContain("他记得玩家：记得玩家曾在山脚替他挡过一记暗算");
    // 铁律仍在
    expect(board).not.toMatch(/结局是|一定会|必然/);
    expect(board).toContain("不要替玩家做选择");
  });

  it("剧情考据载体进正文口径：碑文/规矩榜照给玩家看，NPC 拒答须给明确反馈、不许装没听见", () => {
    const rich: WorldArc = {
      ...seedArcs(base).find((a) => a.kind === "long")!,
      stage: "open",
      lore: [
        { carrier: "规矩榜", title: "论剑旧例", text: "签生死状并押一件镇派之物为注", source: "贺守拙" },
        { carrier: "口述", title: "守关人", text: "", source: "贺守拙", refusal: "你还不配问二十年前那一战" },
      ],
    };
    const board = renderArcsBoard([rich], []);
    expect(board).toContain("可考据的剧情载体");
    expect(board).toContain("别让他一脸懵逼");
    expect(board).toContain("〔规矩榜·论剑旧例〕");
    expect(board).toContain("押一件镇派之物为注");
    expect(board).toContain("不愿解释");
    expect(board).toContain("你还不配问二十年前那一战");
    expect(board).toContain("不许装没听见");
    // 拒答条目走「不愿解释」分支，不把空 text 当剧情塞进去
    expect(board).toContain("〔口述·守关人〕玩家来问时，贺守拙不愿解释");
    expect(board).toContain("不要让他凭空知情");
  });

  it("renderHeavenSecret：只给推演者看端倪侧写，真相与不可改写只作内部依据不泄漏，无 secret 返回空", () => {
    expect(renderHeavenSecret(undefined)).toBe("");
    expect(renderHeavenSecret(null)).toBe("");
    const secret: HeavenSecret = {
      id: "hs-1",
      title: "五绝齐聚的真正由头",
      truth: "幕后的老皇帝为榨出长生药方，暗中放出了华山旧约，逼五绝自相残杀",
      omens: ["华山脚下多了三匹无字的驿马", "看台最后一排总坐着一个不喝茶的灰衣人"],
      inexorable: "无论玩家如何改换门庭，旧约最终都会归到那张龙椅之下",
      round: 3,
    };
    const out = renderHeavenSecret(secret);
    expect(out).toContain("底层天机");
    expect(out).toContain("压在所有大事底下的定数");
    expect(out).toContain("不受玩家任何操作改写");
    expect(out).toContain("只能陪某段命运走到结尾，顶多窥见端倪");
    expect(out).toContain("禁止任何人物说出");
    expect(out).toContain("绝不点破");
    for (const omen of secret.omens) expect(out).toContain(omen);
    // 真相 / 不可改写 / 内部称谓都不泄漏给玩家字段
    expect(out).not.toContain(secret.truth);
    expect(out).not.toContain(secret.inexorable);
    expect(out).not.toContain(secret.title);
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
