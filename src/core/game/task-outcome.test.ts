import { describe, expect, it } from "vitest";
import { inheritCrossChapterMemory, mergeExtensions, parseExtensions, serializeExtensions } from "./session-extensions";
import { buildTaskBoard, completeTask, normalizeTaskState, type ActiveTask } from "./task-core";

const job: ActiveTask = {
  id: "work01", offerId: "offer01", kind: "work", title: "送信", giver: "驿丞", location: "渡口",
  summary: "把信带到渡口", pay: 50, currency: "文", details: [], stage: "active", acceptedRound: 1,
};

describe("悬赏榜与正文共用结算结果", () => {
  it("交差的报酬经过存档清洗后仍可核实", () => {
    const result = completeTask({ active: [job], history: [], negotiations: {} }, job.id, 2);
    if (!result.ok) throw Error(result.error);
    const state = normalizeTaskState(result.state);
    expect(state.history[0].outcome).toBe("paid");
    expect(buildTaskBoard(state)).toContain("实得 50 文");
    expect(completeTask(state, job.id, 3).ok).toBe(false);
  });
  it("弃单不能在正文里再算成办完或领钱", () => {
    const state = normalizeTaskState({history:[{...job, stage:"done", outcome:"abandoned"}]});
    expect(state.history[0].outcome).toBe("abandoned");
    expect(buildTaskBoard(state)).toContain("弃单");
    expect(buildTaskBoard(state)).not.toMatch(/已办完|已交差|实得/);
  });
  it("无结算凭证的旧档保留委托信息，不能宣称钱已入账", () => {
    const state = normalizeTaskState({history:[{...job, stage:"done"}]});
    expect(buildTaskBoard(state)).toContain(job.title);
    expect(buildTaskBoard(state)).not.toMatch(/已办完|已交差|实得|已弃单/);
  });
});

describe("换榜计数", () => {
  it("写入、合并其他操作、再读取，保留轮次、计数和告示批次", () => {
    const taskRefresh = {round: 2, count: 3, seed: 9};
    const saved = serializeExtensions(parseExtensions({taskRefresh}));
    expect(mergeExtensions(saved, {}).taskRefresh).toEqual(taskRefresh);
    expect(inheritCrossChapterMemory(saved).taskRefresh).toBeUndefined();
  });
  it("缺失和坏数据不占用次数", () => {
    expect(parseExtensions({}).taskRefresh).toBeUndefined();
    expect(parseExtensions({taskRefresh:{round:-1, count:Infinity, seed:"x"}}).taskRefresh).toBeUndefined();
  });
});
