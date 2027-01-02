import { describe, expect, it } from "vitest";
import { normalizeOffscreenConfig, normalizeOffscreenScenes, parseOffscreenSceneAnswer, shouldTriggerOffscreenScene } from "./offscreen-scene";
import { inheritCrossChapterMemory, serializeExtensions } from "./session-extensions";

const body = "小青把两只鞋并得齐齐整整，端出去半步，又折回来。她拎起左脚那只，凑到鼻尖底下。“怪了。”她把鞋调了个个儿，又闻一回。“一块儿走的路，你怎么就比它多走了二里地？”";
describe("幕后景趣", () => {
  it("旧频率也转成仅大事，保留关闭、倾向和引子", () => {
    expect(normalizeOffscreenConfig(undefined).everyRounds).toBe(0);
    expect(normalizeOffscreenConfig({ enabled: false, everyRounds: 2, autoFocus: "self", autoHint: "洗衣" }))
      .toEqual({ enabled: false, everyRounds: 0, autoFocus: "self", autoHint: "洗衣" });
  });
  it("到轮、旧传闻、称谓、一般得失都不自动开幕", () => {
    const turn = { round: 6, lastSceneRound: 1 };
    for (const extra of [{}, { hasNewWorldRumor: true }, { narrative: "宗主回王府，笑死我了。" }, { attemptOutcome: "gained" }, { attemptOutcome: "costly" }]) {
      expect(shouldTriggerOffscreenScene({ ...turn, ...extra })).toBe(false);
    }
    expect(shouldTriggerOffscreenScene({ ...turn, hasMajorEvent: true })).toBe(true);
    expect(shouldTriggerOffscreenScene({ ...turn, attemptOutcome: "fatal" })).toBe(true);
  });
  it("一个人也能写完整一幕、保存并带到下章", () => {
    const scene = parseOffscreenSceneAnswer(JSON.stringify({ title: "多走二里", medium: "景趣", cast: ["青鸾"], body, outcome: "左鞋多挨了两刷。" }),
      { round: 1, seq: 1, allowedNames: ["青鸾"] });
    expect(scene).toMatchObject({ medium: "景趣", cast: ["青鸾"], body });
    const raw = serializeExtensions({ causality: [], declaredFacts: [], goals: [], offscreenScenes: normalizeOffscreenScenes([scene]) });
    expect(inheritCrossChapterMemory(raw).offscreenScenes?.[0]).toEqual(scene);
  });
});
