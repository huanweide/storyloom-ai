import { describe, expect, it } from "vitest";
import { isBannedLineTitle } from "./storyline";
import { emptyLedger } from "./ledger";
import {
  applyLineRevision,
  applyOrchestratePlan,
  parseLineRevision,
  parseOrchestratePlan,
  parseOverviewText,
} from "./orchestrate";

describe("storyline · 命名门禁与 LLM 编审", () => {
  it("禁用「那条路 / 之路 / 暗涌 / 泛称」等敷衍线名", () => {
    expect(isBannedLineTitle("墨渊那条路")).toBe(true);
    expect(isBannedLineTitle("修仙之路")).toBe(true);
    expect(isBannedLineTitle("陆青砚 · 暗涌")).toBe(true);
    expect(isBannedLineTitle("眼前")).toBe(true);
    expect(isBannedLineTitle("路人")).toBe(true);
    expect(isBannedLineTitle("残卷旧约")).toBe(false);
    expect(isBannedLineTitle("暗阁追查")).toBe(false);
  });

  it("reviseLine 解析过滤禁用标题，且应用时不篡改已发生事件", () => {
    const patch = parseLineRevision(JSON.stringify({
      summary: "转为暗线并更新后续走向",
      title: "某某那条路",
      visibility: "hidden",
      beats: [{ title: "幕后试探", content: "借第三方探口风" }],
    }))!;
    expect(patch.title).toBeUndefined();
    expect(patch.visibility).toBe("hidden");

    const base = {
      id: "sl_1",
      type: "side" as const,
      parentId: null,
      title: "旧约追查",
      description: "追查一桩旧事",
      status: "active" as const,
      order: 1,
      sevenElements: {},
      events: [{ id: "e1", kind: "EVENT" as const, tag: "", title: "收到匿名信", content: "信封无印", position: 1, round: 1, sourceRefs: [] }],
      createdRound: 1,
      updatedRound: 1,
      visibility: "open" as const,
      origin: "ai" as const,
    };
    const r = applyLineRevision([base], "sl_1", patch, 2);
    expect(r.updated?.visibility).toBe("hidden");
    expect(r.updated?.events).toHaveLength(1);
    expect(r.updated?.events[0].title).toBe("收到匿名信");
    expect(r.updated?.beats?.map((b) => b.title)).toEqual(["幕后试探"]);
  });

  it("orchestrate 解析过滤禁用名，生成 storyOverview + pastEvents 并把未归线伏笔/历史挂进 lineId", () => {
    const plan = parseOrchestratePlan(JSON.stringify({
      summary: "新建主线与暗线并归拢伏笔",
      storyOverview: {
        summary: "全书从一次失窃拉开序幕，牵出幕后权力更迭。",
        currentSituation: "主角被卷入双方试探，暂未看清全局。",
        themes: ["失窃追查", "幕后换权"],
      },
      newLines: [
        {
          title: "假名之路",
          type: "side",
          visibility: "open",
          description: "应被拦截",
          hook: "",
          cast: [],
          pastEvents: [],
          beats: [],
          linkCommitmentIds: [],
          linkHistoryIds: [],
        },
        {
          title: "账册失窃案",
          type: "main",
          visibility: "open",
          description: "核心账册丢失引发各方连锁追查",
          hook: "谁在昨夜带走了账册",
          cast: ["甲", "乙"],
          pastEvents: [{ chapter: 2, title: "库房被撬", content: "账册夜里遗失" }],
          beats: [{ title: "查封出入记录" }, { title: "暗中试探知情人" }],
          linkCommitmentIds: ["cm_1"],
          linkHistoryIds: ["h_1"],
        },
        {
          title: "幕后易主局",
          type: "side",
          visibility: "hidden",
          description: "高层借此事悄悄置换实权",
          hook: "新任管事究竟替谁办事",
          cast: ["丙"],
          pastEvents: [{ chapter: 3, title: "悄然换防", content: "旧部被调离" }],
          beats: [{ title: "调走旧部" }],
          linkCommitmentIds: [],
          linkHistoryIds: [],
        },
      ],
      updates: [],
    }))!;
    expect(plan.newLines).toHaveLength(2);
    expect(plan.storyOverview?.themes).toEqual(["失窃追查", "幕后换权"]);

    const ledger = {
      ...emptyLedger(),
      commitments: [
        {
          id: "cm_1",
          description: "账房门口残留的陌生印记",
          source: "player" as const,
          priority: "high" as const,
          status: "pending" as const,
          ratio: 0,
          closureConditions: [],
          entityIds: [],
          statusHistory: [],
          plantedRound: 1,
        },
      ],
      history: [
        {
          id: "h_1",
          title: "账册失窃",
          detail: "夜里库房被打开",
          agoYears: 0,
          category: "main" as const,
          importance: "major" as const,
          participants: ["甲"],
          source: "player" as const,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    };

    const applied = applyOrchestratePlan(ledger, plan, 3, 5);
    expect(applied.createdCount).toBe(2);
    expect(applied.linkedCommitments).toBe(1);
    expect(applied.linkedHistory).toBe(1);
    expect(applied.overviewUpdated).toBe(true);
    expect(applied.ledger.storyOverview?.coveredChapterCount).toBe(5);
    const mainLine = applied.ledger.storylines.find((s) => s.title === "账册失窃案")!;
    expect(mainLine).toBeDefined();
    expect(mainLine.events).toHaveLength(1);
    expect(mainLine.events[0].tag).toBe("第2章");
    expect(applied.ledger.commitments[0].lineId).toBe(mainLine.id);
    expect(applied.ledger.history?.[0].lineId).toBe(mainLine.id);
    expect(applied.ledger.storylines.some((s) => s.id === "sl_auto_main")).toBe(false);
  });

  it("parseOverviewText 稳定解析三段式全书总览，不被正文引号截断", () => {
    const parsed = parseOverviewText(`【全书梗概】
主角因一场变故被卷入纷争，在“旧约”与“新局”之间周旋。

多方势力暗中角力，局势逐步升温。
【此刻局势】
主角暂获三天喘息之机，但多方视线已汇聚此地。
【核心议题】
生存博弈、旧案追查、暗中站队`);
    expect(parsed?.summary).toContain("“旧约”");
    expect(parsed?.summary).toContain("多方势力暗中角力");
    expect(parsed?.currentSituation).toContain("三天喘息");
    expect(parsed?.themes).toEqual(["生存博弈", "旧案追查", "暗中站队"]);
  });
});
