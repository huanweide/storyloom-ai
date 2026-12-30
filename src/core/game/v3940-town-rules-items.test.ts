import { describe, expect, it } from "vitest";
import { applyFreeChat, buildDungeonChatPrompt } from "./dungeon-chat";
import { normalizeTrainingState } from "./training-buttons";
import { applyCustomRulePenalty, detectCustomRuleViolation, parseCustomRuleRequirement } from "./training-rules";
import {
  buildWorldPatchInstruction,
  extractWorldPatch,
  inferTownNarrativePatch,
  normalizeWorldItemGrants,
} from "./world-status";
import { defaultAttire, type AttireState } from "./attire";

describe("v3.94 · 自定规矩的自我意识与确定性结算", () => {
  it("解析「对任何人说话首先自称母狗」：识别自称词与开头要求", () => {
    const req = parseCustomRuleRequirement("对任何人说话首先自称母狗");
    expect(req).toMatchObject({ token: "母狗", selfAddress: true, mustLead: true });
    const req2 = parseCustomRuleRequirement("每句回答前先叫主人");
    expect(req2).toMatchObject({ token: "主人", selfAddress: false, mustLead: true });
    expect(parseCustomRuleRequirement("不许对别人笑")).toBeNull();
  });

  it("守规/忘词/顺序不对/害羞说不出口 各有判定", () => {
    const rules = ["对任何人说话首先自称母狗"];
    expect(detectCustomRuleViolation("母狗给周伯请安。", rules)).toBeNull();
    expect(detectCustomRuleViolation("今天就到这里吧。", rules)).toMatchObject({ kind: "omitted", token: "母狗" });
    expect(detectCustomRuleViolation("周伯，母狗给你请安。", rules)).toMatchObject({ kind: "order" });
    expect(detectCustomRuleViolation("好害羞，不想自称母狗。", rules)).toMatchObject({ kind: "refusal" });
    expect(detectCustomRuleViolation("母狗……才叫不出口。", rules)).toMatchObject({ kind: "refusal" });
    // 只查显式拒绝时，漏词不算违约（用于非自调目标回应/正文兜底）
    expect(detectCustomRuleViolation("今天就到这里吧。", rules, { checkOmission: false })).toBeNull();
    expect(detectCustomRuleViolation("好害羞，不想自称母狗。", rules, { checkOmission: false })).toMatchObject({ kind: "refusal" });
  });

  it("固定代价：驯服-3、自尊+2、抵抗+2、心境-2（下限 0 不越界）", () => {
    const base = normalizeTrainingState({ taming: 53, pride: 12, resistance: 31, mood: 66, customRules: ["对任何人说话首先自称母狗"] });
    const v = detectCustomRuleViolation("好害羞，不想自称母狗。", base.customRules);
    expect(v).toBeTruthy();
    const pen = applyCustomRulePenalty(base, v!);
    expect(pen.state).toMatchObject({ taming: 50, pride: 14, resistance: 33, mood: 64 });
    expect(pen.deltas).toEqual(["驯服-3", "自尊+2", "抵抗+2", "心境-2"]);
    expect(pen.ruleBreach).toContain("违约「对任何人说话首先自称母狗」");
    expect(pen.selfAwareness).toContain("自我认知");
    expect(pen.selfAwareness).toContain("母狗");
  });

  it("自调自由聊天：因害羞拒绝自称 → 回复带上自我认知、ruleBreach 与数值差", () => {
    const base = normalizeTrainingState({
      taming: 53, pride: 12, resistance: 31, mood: 66, dependency: 13,
      rules: ["no_orgasm", "humility"], customRules: ["对任何人说话首先自称母狗"], chatRound: 12, chatSpent: 0,
    });
    const r = applyFreeChat({
      state: base, text: "好害羞，不想自称母狗。", actor: "阮白", target: "阮白", round: 13,
      replyOverride: "（低着头，耳根发红）……", isSelf: true,
    });
    expect(r.ok).toBe(true);
    expect(r.ruleBreach).toContain("违约「对任何人说话首先自称母狗」");
    expect(r.ruleBreach).toContain("因害羞没照做");
    expect(r.fixedReply).toContain("自我认知");
    expect(r.fixedReply).toContain("母狗");
    expect(r.fixedReply).toContain("低着头");
    expect(r.deltas).toEqual(expect.arrayContaining(["驯服-3", "自尊+2", "抵抗+2", "心境-2"]));
    // 与同文本但无自定规矩的基准相比，恰好差出固定代价（其他语气/生理结算两边一致）
    const baseline = applyFreeChat({
      state: { ...base, customRules: [] }, text: "好害羞，不想自称母狗。", actor: "阮白", target: "阮白", round: 13,
      replyOverride: "（低着头，耳根发红）……", isSelf: true,
    });
    expect(r.state.taming - baseline.state.taming).toBe(-3);
    expect(r.state.pride - baseline.state.pride).toBe(2);
    expect(r.state.resistance - baseline.state.resistance).toBe(2);
    expect(r.state.mood - baseline.state.mood).toBe(-2);
    expect(r.state.chatLog?.at(-1)?.text).toContain("自我认知");

    const prompt = buildDungeonChatPrompt({ actor: "阮白", target: "阮白", text: "好害羞，不想自称母狗。", state: base, round: 13, isSelf: true });
    expect(prompt.system).toContain("有意识");
    expect(prompt.system).toContain("自我认知");
    expect(prompt.user).toContain("对任何人说话首先自称母狗");
    expect(prompt.user).toContain("有意识守规");
  });

  it("自调：忘了自称也违约；守规矩时不误罚", () => {
    const base = normalizeTrainingState({
      taming: 53, pride: 12, resistance: 31, mood: 66, dependency: 13,
      rules: ["no_orgasm", "humility"], customRules: ["对任何人说话首先自称母狗"], chatRound: 12, chatSpent: 0,
    });
    const omitted = applyFreeChat({
      state: base, text: "今天就到这里吧。", actor: "阮白", target: "阮白", round: 13, isSelf: true,
    });
    expect(omitted.ok).toBe(true);
    expect(omitted.ruleBreach).toContain("忘了照规矩自称");
    expect(omitted.fixedReply).toContain("自我认知");
    expect(omitted.deltas).toEqual(expect.arrayContaining(["驯服-3", "自尊+2", "抵抗+2", "心境-2"]));

    const ok = applyFreeChat({
      state: base, text: "母狗今天很乖，想好好听自己的话。", actor: "阮白", target: "阮白", round: 13,
      replyOverride: "母狗会乖乖的。", isSelf: true,
    });
    expect(ok.ok).toBe(true);
    expect(ok.ruleBreach || "").not.toContain("对任何人说话首先自称母狗");
    expect(ok.fixedReply).not.toContain("自我认知");
  });

  it("非自调旧路径不因系统兜底台词「……」误罚（防回归）", () => {
    const base = normalizeTrainingState({
      taming: 40, pride: 30, resistance: 40, mood: 50,
      rules: ["no_orgasm", "hygiene", "no_masturbation"], customRules: ["每句回答前先叫主人"],
    });
    const r = applyFreeChat({
      state: base, text: "你还好吗？", actor: "阮白", target: "青鸾", round: 2,
      replyOverride: "……", isSelf: false,
    });
    expect(r.ok).toBe(true);
    expect(r.ruleBreach || "").not.toContain("每句回答前先叫主人");
  });
});

describe("v3.94 · 城镇物品/外衣回写", () => {
  const nudeWithGag = (): AttireState => {
    const a = defaultAttire();
    return { ...a, restraints: ["gag"] } as AttireState;
  };

  it("取下口球 → removeRestraint gag + 口球 ×1；披外衣 → wear outer；挡住不算披衣", () => {
    const attire = nudeWithGag();
    const removed = inferTownNarrativePatch("周伯伸手替她解开口球，又拿帕子擦了擦她的嘴角。", attire);
    expect(removed?.attire?.removeRestraint).toEqual(["gag"]);
    expect(removed?.items?.[0]).toMatchObject({ name: "口球", quantity: 1 });

    const worn = inferTownNarrativePatch("周伯把粗布短褂披到她肩上，掩住了那片雪白。", attire);
    expect(worn?.attire?.wear).toEqual([{ slot: "outer", name: "粗布短褂" }]);
    expect(worn?.items || []).toHaveLength(0);

    const guard = inferTownNarrativePatch("周伯把短褂往身前一挡，声音沉了下来。", attire);
    expect(guard).toBeNull();
    const neg = inferTownNarrativePatch("周伯没有取下口球，也没有披外衣。", attire);
    expect(neg).toBeNull();
    // 没有口球在身时不会凭空生成口球
    const noGag = inferTownNarrativePatch("她替周伯解开口球。", defaultAttire());
    expect(noGag?.items || []).toHaveLength(0);
  });

  it("world_patch 支持 items；指示与解析含口球/外衣要求", () => {
    const ins = buildWorldPatchInstruction();
    expect(ins).toContain("items");
    expect(ins).toContain("口球");
    expect(ins).toContain("removeRestraint");
    expect(ins).toContain("outer");
    const raw = '周伯把口球还给你。<world_patch>{"attire":{"removeRestraint":["gag"],"wear":[{"slot":"outer","name":"外衣"}]},"items":[{"name":"口球","quantity":1,"category":"other","source":"对方取下后交还"}]}</world_patch>';
    const { cleanText, patch } = extractWorldPatch(raw);
    expect(cleanText).not.toContain("world_patch");
    expect(patch?.attire?.removeRestraint).toContain("gag");
    expect(patch?.items?.[0]?.name).toBe("口球");
    const grants = normalizeWorldItemGrants(patch?.items);
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({ name: "口球", quantity: 1, custom: true });
    expect(normalizeWorldItemGrants([{ name: "口球", quantity: 2 }, { name: "口球", quantity: 3 }])[0].quantity).toBe(5);
  });
});
