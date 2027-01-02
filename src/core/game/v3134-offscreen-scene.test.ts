import { describe, it, expect } from "vitest";
import {
  buildOffscreenScenePrompt,
  normalizeOffscreenConfig,
  normalizeOffscreenScenes,
  parseOffscreenSceneAnswer,
  shouldTriggerOffscreenScene,
} from "./offscreen-scene";
import { inheritCrossChapterMemory, parseExtensions, serializeExtensions } from "./session-extensions";

describe("v3.135 幕后暗线小说", () => {
  it("shouldTriggerOffscreenScene：关闭优先，旧按轮配置也只认大事", () => {
    expect(shouldTriggerOffscreenScene({ round: 4, lastSceneRound: 0, hasMajorEvent: true, config: { enabled: false, everyRounds: 1, autoFocus: "auto" } })).toBe(false);
    expect(shouldTriggerOffscreenScene({ round: 2, lastSceneRound: 0, config: { enabled: true, everyRounds: 0, autoFocus: "auto" } })).toBe(false);
    expect(shouldTriggerOffscreenScene({ round: 2, lastSceneRound: 0, hasMajorEvent: true, config: { enabled: true, everyRounds: 0, autoFocus: "auto" } })).toBe(true);
    expect(shouldTriggerOffscreenScene({ round: 3, lastSceneRound: 1, config: { enabled: true, everyRounds: 3, autoFocus: "auto" } })).toBe(false);
    expect(shouldTriggerOffscreenScene({ round: 4, lastSceneRound: 1, config: { enabled: true, everyRounds: 3, autoFocus: "auto" } })).toBe(false);
  });

  it("buildOffscreenScenePrompt：区分 涉己 / 江湖 倾向、注入 hint 权重与续写模式", () => {
    const pSelf = buildOffscreenScenePrompt({
      round: 5,
      playerName: "阿飞",
      focus: "self",
      hint: "天下五绝怎么议论阿飞揍了徐凤年",
      recentDeeds: ["第4章纪要：阿飞当众亮刀抵住徐凤年"],
      cast: [{ name: "洪七公", role: "北丐" }, { name: "黄药师", role: "东邪" }],
    });
    expect(pSelf.system).toContain("与主角有关（涉己）");
    expect(pSelf.system).toContain("最高权重引导提示词");
    expect(pSelf.user).toContain("阿飞当众亮刀抵住徐凤年");

    const pWorld = buildOffscreenScenePrompt({
      round: 5,
      playerName: "阿飞",
      focus: "world",
      cast: [{ name: "欧阳锋", role: "西毒" }, { name: "林仙儿", role: "听雨楼楼主" }],
    });
    expect(pWorld.system).toContain("严禁提主角「阿飞」一个字");
    expect(pWorld.user).toContain("禁提主角");

    const pCont = buildOffscreenScenePrompt({
      round: 5,
      playerName: "阿飞",
      focus: "self",
      cast: [{ name: "洪七公" }, { name: "黄药师" }],
      continueFrom: {
        id: "sc1",
        seq: 1,
        round: 4,
        createdAt: 1,
        title: "茶寮夜话",
        medium: "密谈",
        cast: ["洪七公", "黄药师"],
        body: "黄药师搁下酒杯，脸色沉了一分。洪七公啃着鸡腿，嘿嘿笑了两声。",
        turns: [],
        outcome: "两人还未说完。",
      },
    });
    expect(pCont.system).toContain("续写模式");
    expect(pCont.user).toContain("茶寮夜话");
  });

  it("parseOffscreenSceneAnswer：优先解析小说正文 body，剔除主角并校验最短长度", () => {
    const body = "茶寮里灯火昏黄，雨点打在窗纸上噼啪作响。洪七公撕下一块鸡腿肉，笑着斜睨了对面的黄药师一眼：“东邪兄，北凉世子那小子这回可栽得不轻，竟被一个籍籍无名的小子当众抵住咽喉。”黄药师指尖转着碧玉箫，冷哼一声：“那小子出刀倒快，可惜不知天高地厚。徐骁护短，此事怕没那么容易揭过。”";
    const raw = JSON.stringify({
      title: "五绝茶寮议刀",
      medium: "茶叙",
      place: "大理城南茶寮",
      hook: "阿飞逼得徐凤年难堪",
      cast: ["洪七公", "黄药师", "阿飞"],
      body,
      outcome: "黄药师与洪七公各自打定主意，暗中留意北凉动向。",
    });
    const scene = parseOffscreenSceneAnswer(raw, {
      round: 5,
      allowedNames: ["洪七公", "黄药师"],
      playerName: "阿飞",
      focus: "self",
      hint: "五绝议论",
      seq: 2,
    });
    expect(scene).not.toBeNull();
    expect(scene!.seq).toBe(2);
    expect(scene!.cast).toEqual(["洪七公", "黄药师"]);
    expect(scene!.body).toContain("洪七公撕下一块鸡腿肉");
    expect(scene!.focus).toBe("self");
    expect(scene!.hint).toBe("五绝议论");

    // 正文太短且无 turns 应拒绝
    expect(parseOffscreenSceneAnswer(JSON.stringify({ title: "短", cast: ["洪七公", "黄药师"], body: "太短了。", outcome: "无" }), { round: 5 })).toBeNull();
  });

  it("session-extensions 正确读写与跨章继承 offscreenConfig 和带编号 seq 的 offscreenScenes", () => {
    const cfg = normalizeOffscreenConfig({ enabled: true, everyRounds: 3, autoFocus: "world", autoHint: "多聊江湖大事" });
    const scenes = normalizeOffscreenScenes([{
      id: "scene_1",
      round: 1,
      createdAt: 1000,
      title: "古窑暗仓分利",
      medium: "密谈",
      cast: ["欧阳锋", "林仙儿"],
      body: "窑火将熄，欧阳锋指尖碾碎枯叶，盯着暗仓门上松动的旧符，冷声道出六四分利的条件。林仙儿拨弄银铃，笑吟吟要下白驼山庄江南货路三年。",
      turns: [],
      outcome: "两人约定正月十七动手。",
    }]);
    expect(scenes[0].seq).toBe(1);
    const serialized = serializeExtensions({ causality: [], declaredFacts: [], goals: [], offscreenScenes: scenes, offscreenConfig: cfg });
    const parsed = parseExtensions(serialized);
    expect(parsed.offscreenConfig).toEqual(cfg);
    expect(parsed.offscreenScenes![0].seq).toBe(1);
    const inherited = inheritCrossChapterMemory(serialized);
    expect(inherited.offscreenConfig).toEqual(cfg);
    expect(inherited.offscreenScenes).toHaveLength(1);
  });
});
