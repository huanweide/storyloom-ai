import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  applyTrainingButton, normalizeTrainingState, TRAINING_BUTTONS,
} from "./training-buttons";
import { trainingButtonLock } from "./training-gender";
import { actionReadiness } from "./dungeon-coach";
import {
  EDGE_THRESHOLDS, eroticGaugeLabel, normalizeEdgeChallenge,
} from "./training-erotic";

const male = (over: Record<string, unknown> = {}) => normalizeTrainingState({
  stamina: 80, health: 100, climaxGauge: 0, climaxCount: 0, fainted: false,
  rules: ["hygiene"], ...over,
});
const female = (over: Record<string, unknown> = {}) => normalizeTrainingState({
  stamina: 80, health: 100, climaxGauge: 0, climaxCount: 0, fainted: false,
  rules: ["hygiene"], ...over,
});

describe("v3.93 · 情欲计量：男女双方高潮/射精值、体力、寸止挑战、休息/强行唤醒/抚慰记录", () => {
  it("男女称呼与锁：足交/寸止/骑乘/素股只对女施主×男体开放", () => {
    expect(eroticGaugeLabel("male")).toBe("射精值");
    expect(eroticGaugeLabel("female")).toBe("高潮值");
    expect(eroticGaugeLabel("女")).toBe("高潮值");
    for (const id of ["footjob", "cowgirl", "intercrural", "edge_start", "edge_stroke", "edge_hold"]) {
      // 女性施加者 × 男体：开放（足交仍走通用锁）
      expect(trainingButtonLock({ buttonId: id, isSelf: false, actorGender: "female", targetGender: "male" })).toBeNull();
    }
    for (const id of ["cowgirl", "intercrural", "edge_start", "edge_stroke", "edge_hold"]) {
      expect(trainingButtonLock({ buttonId: id, isSelf: true, actorGender: "female", targetGender: "male" })).not.toBeNull();
      expect(trainingButtonLock({ buttonId: id, isSelf: false, actorGender: "female", targetGender: "female" })).not.toBeNull();
      expect(trainingButtonLock({ buttonId: id, isSelf: false, actorGender: "male", targetGender: "male" })).not.toBeNull();
    }
    // 足交自调仍然锁定；男施主对女体仍可旧流程
    expect(trainingButtonLock({ buttonId: "footjob", isSelf: true, actorGender: "male", targetGender: "male" })).not.toBeNull();
    expect(trainingButtonLock({ buttonId: "footjob", isSelf: false, actorGender: "male", targetGender: "female" })).toBeNull();
  });

  it("新按钮齐全：骑乘位 / 素股 / 寸止三键 / 抚慰 / 休息 / 强行唤醒", () => {
    const ids = new Set(TRAINING_BUTTONS.map((b) => b.id));
    for (const id of ["cowgirl", "intercrural", "edge_start", "edge_stroke", "edge_hold", "soothe", "rest", "force_wake"]) {
      expect(ids.has(id)).toBe(true);
    }
    const byId = new Map(TRAINING_BUTTONS.map((b) => [b.id, b]));
    expect(byId.get("edge_start")?.tab).toBe("sex");
    expect(byId.get("soothe")?.tab).toBe("reward");
    expect(byId.get("rest")?.tab).toBe("reward");
    expect(byId.get("force_wake")?.tab).toBe("spec");
    expect(byId.get("force_wake")?.danger).toBe(true);
    // 新键无重复
    expect(ids.size).toBe(TRAINING_BUTTONS.length);
  });

  it("女施主给男体足交：目标射精值↑，女性的自己的高潮值/体力也同步变化，文案按男性改称他", () => {
    const target = male({ climaxGauge: 40 });
    const actor = female({ climaxGauge: 30 });
    const r = applyTrainingButton({
      state: target, actorState: actor, buttonId: "footjob", actor: "阮白", target: "顾砚",
      actorGender: "female", targetGender: "male", round: 3, isSelf: false,
    });
    expect(r.ok).toBe(true);
    expect(r.state.climaxGauge).toBe(64); // 40 + 24
    expect(r.state.stamina).toBe(76); // 80 - 4
    expect(r.actorState?.climaxGauge).toBe(38); // 30 + 8
    expect(r.actorState?.stamina).toBe(75); // 80 - 5
    expect(r.fixedReply).toContain("足弓");
    expect(r.fixedReply).toContain("顾砚");
    expect(r.fixedReply).not.toContain("她");
    expect(r.deltas).toContain("射精值+24");
    expect(r.actorDeltas).toContain("你的高潮值+8");
  });

  it("连续刺激到 100：男体射了出来（射精次数+1、值清零、再扣体力并触发禁止高潮违约）", () => {
    const actor = female();
    let st = male({ climaxGauge: 88, rules: ["no_orgasm"] });
    let r = applyTrainingButton({
      state: st, actorState: actor, buttonId: "footjob", actor: "阮白", target: "顾砚",
      actorGender: "female", targetGender: "male", round: 4, isSelf: false,
    });
    expect(r.ok).toBe(true);
    expect(r.climax).toBe(true);
    expect(r.state.climaxGauge).toBe(0);
    expect(r.state.climaxCount).toBe(1);
    expect(r.state.stamina).toBe(68); // 80 - 4 - 8
    expect(r.fixedReply).toContain("射了出来");
    expect(r.ruleBreach).toContain("禁止高潮");
    expect(st.climaxGauge).toBe(88); // 纯函数不改原对象
  });

  it("女施主高潮值到 100：actorClimax + actorState 清零并扣体力；骑乘位双方值一起涨", () => {
    const target = male({ climaxGauge: 10 });
    const actor = female({ climaxGauge: 80 });
    const r = applyTrainingButton({
      state: target, actorState: actor, buttonId: "cowgirl", actor: "阮白", target: "顾砚",
      actorGender: "female", targetGender: "male", round: 5, isSelf: false,
    });
    expect(r.ok).toBe(true);
    expect(r.state.climaxGauge).toBe(44); // 10 + 34
    expect(r.actorState?.climaxGauge).toBe(0); // 80 + 34 = 114 -> 到顶清零
    expect(r.actorClimax).toBe(true);
    expect(r.actorState?.climaxCount).toBe(1);
    expect(r.actorState?.stamina).toBe(62); // 80 - 8（骑乘消耗） - 10（自己高潮再扣）
    expect(r.fixedReply).toContain("骑乘");
    expect(r.fixedReply).not.toContain("她");
    expect(r.deltas).toContain("射精值+34");
    expect(r.actorDeltas?.some((x) => x.startsWith("你的高潮值+"))).toBe(true);
    expect(r.actorDeltas?.some((x) => x.includes("你高潮了"))).toBe(true);
  });

  it("素股：不插入，男体射精值↑且不触发内射/受孕", () => {
    const target = male({ climaxGauge: 60 });
    const actor = female();
    const r = applyTrainingButton({
      state: target, actorState: actor, buttonId: "intercrural", actor: "阮白", target: "顾砚",
      actorGender: "female", targetGender: "male", round: 6, isSelf: false,
    });
    expect(r.ok).toBe(true);
    expect(r.state.climaxGauge).toBe(90); // 60 + 30
    expect(r.creampie).toBe(false);
    expect(r.state.pregnancy).toBeUndefined();
    expect(r.actorState?.climaxGauge).toBe(14);
    expect(r.fixedReply).toContain("素股");
  });

  it("寸止挑战：未开始拦截；开始四阶阈值；撸动到线有临界提示；到线喊停成功进下一阶", () => {
    expect(EDGE_THRESHOLDS).toEqual([70, 80, 88, 93]);
    const target = male({ climaxGauge: 0 });
    const actor = female();
    const idle = applyTrainingButton({
      state: target, actorState: actor, buttonId: "edge_stroke", actor: "阮白", target: "顾砚",
      actorGender: "female", targetGender: "male", round: 1, isSelf: false,
    });
    expect(idle.ok).toBe(false);
    expect(idle.error).toContain("还没有开始");

    const start = applyTrainingButton({
      state: target, actorState: actor, buttonId: "edge_start", actor: "阮白", target: "顾砚",
      actorGender: "female", targetGender: "male", round: 1, isSelf: false,
    });
    expect(start.ok).toBe(true);
    expect(start.state.edge.active).toBe(true);
    expect(start.state.edge.stage).toBe(1);
    expect(start.state.edge.threshold).toBe(70);
    expect(start.fixedReply).toContain("寸止挑战开始");

    const once = applyTrainingButton({
      state: male({ climaxGauge: 60, edge: start.state.edge }), actorState: actor, buttonId: "edge_stroke",
      actor: "阮白", target: "顾砚", actorGender: "female", targetGender: "male", round: 0, isSelf: false,
    });
    expect(once.ok).toBe(true);
    expect(once.state.climaxGauge).toBe(80); // 60 + 20
    expect(once.state.edge.active).toBe(true);
    expect(once.state.edge.strokes).toBe(1);
    expect(once.fixedReply).toContain("寸止线");
    expect(once.fixedReply).toContain("喊停寸止");

    const held = applyTrainingButton({
      state: once.state, actorState: once.actorState, buttonId: "edge_hold", actor: "阮白", target: "顾砚",
      actorGender: "female", targetGender: "male", round: 2, isSelf: false,
    });
    expect(held.ok).toBe(true);
    expect(held.state.edge.active).toBe(true);
    expect(held.state.edge.stage).toBe(2);
    expect(held.state.edge.threshold).toBe(80);
    expect(held.state.edge.lastOutcome).toBe("held");
    expect(held.state.edge.successes).toBe(1);
    expect(held.state.climaxGauge).toBe(68); // 80 - 12 回落
    expect(held.climax).toBe(false);
    expect(held.fixedReply).toContain("寸止成功");
    expect(held.fixedReply).toContain("第 2/4 阶");
  });

  it("寸止挑战：停太早不算成功；冲到 100 直接射出来算失败；守完四阶算完成", () => {
    const actor = female();
    const start = applyTrainingButton({
      state: male({ climaxGauge: 10, edge: { active: true, stage: 1, threshold: 70, strokes: 0, successes: 0, failures: 0, completions: 0, lastOutcome: "none" } }),
      actorState: actor, buttonId: "edge_hold", actor: "阮白", target: "顾砚", actorGender: "female", targetGender: "male", round: 1, isSelf: false,
    });
    expect(start.ok).toBe(true);
    expect(start.state.edge.lastOutcome).toBe("early");
    expect(start.state.edge.stage).toBe(1);
    expect(start.state.edge.successes).toBe(0);
    expect(start.climax).toBe(false);
    expect(start.fixedReply).toContain("停得太早");

    const near = male({ climaxGauge: 90, edge: { active: true, stage: 1, threshold: 70, strokes: 2, successes: 0, failures: 0, completions: 0, lastOutcome: "none" } });
    const failed = applyTrainingButton({
      state: near, actorState: actor, buttonId: "edge_stroke", actor: "阮白", target: "顾砚",
      actorGender: "female", targetGender: "male", round: 1, isSelf: false,
    });
    expect(failed.ok).toBe(true);
    expect(failed.climax).toBe(true);
    expect(failed.state.edge.active).toBe(false);
    expect(failed.state.edge.lastOutcome).toBe("failed");
    expect(failed.state.edge.failures).toBe(1);
    expect(failed.state.edge.strokes).toBe(3);
    expect(failed.state.climaxCount).toBe(1);
    expect(failed.state.climaxGauge).toBe(0);
    expect(failed.fixedReply).toContain("寸止失败");
    expect(failed.fixedReply).toContain("射了出来");

    const finalStage = male({ climaxGauge: 95, edge: { active: true, stage: 4, threshold: 93, strokes: 9, successes: 3, failures: 0, completions: 0, lastOutcome: "none" } });
    const done = applyTrainingButton({
      state: finalStage, actorState: actor, buttonId: "edge_hold", actor: "阮白", target: "顾砚",
      actorGender: "female", targetGender: "male", round: 3, isSelf: false,
    });
    expect(done.ok).toBe(true);
    expect(done.climax).toBe(false);
    expect(done.state.edge.active).toBe(false);
    expect(done.state.edge.lastOutcome).toBe("completed");
    expect(done.state.edge.successes).toBe(4);
    expect(done.state.edge.completions).toBe(1);
    expect(done.state.edge.stage).toBe(4);
    expect(done.state.climaxGauge).toBe(77); // 95 - 18
    expect(done.fixedReply).toContain("寸止挑战完成");
    expect(done.fixedReply).toContain("累计成功 4 次");
  });

  it("体力见底：可休息让双方自然醒转并回体力/生命值；也可强行唤醒花 12 生命值立刻再续；生命值太低禁止强行唤醒", () => {
    const actorFainted = female({ stamina: 4, fainted: true, health: 90 });
    const fainted = male({ stamina: 3, fainted: true, health: 80 });
    const blocked = applyTrainingButton({
      state: fainted, actorState: actorFainted, buttonId: "footjob", actor: "阮白", target: "顾砚",
      actorGender: "female", targetGender: "male", round: 7, isSelf: false,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toContain("昏倒");

    const rest = applyTrainingButton({
      state: fainted, actorState: actorFainted, buttonId: "rest", actor: "阮白", target: "顾砚",
      actorGender: "female", targetGender: "male", round: 7, isSelf: false,
    });
    expect(rest.ok).toBe(true);
    expect(rest.state.fainted).toBe(false);
    expect(rest.state.stamina).toBe(37); // 3 + 34
    expect(rest.state.health).toBe(84); // 80 + 4
    expect(rest.actorState?.fainted).toBe(false);
    expect(rest.actorState?.stamina).toBe(34); // 4 + 30
    expect(rest.actorState?.health).toBe(94);
    expect(rest.fainted).toBe(false);

    const awake = male({ stamina: 80, fainted: false, health: 80 });
    const notNeeded = applyTrainingButton({
      state: awake, actorState: female(), buttonId: "force_wake", actor: "阮白", target: "顾砚",
      actorGender: "female", targetGender: "male", round: 8, isSelf: false,
    });
    expect(notNeeded.ok).toBe(false);
    expect(notNeeded.error).toContain("不需要强行唤醒");

    const wake = applyTrainingButton({
      state: fainted, actorState: female(), buttonId: "force_wake", actor: "阮白", target: "顾砚",
      actorGender: "female", targetGender: "male", round: 8, isSelf: false,
    });
    expect(wake.ok).toBe(true);
    expect(wake.state.fainted).toBe(false);
    expect(wake.state.stamina).toBe(26);
    expect(wake.state.health).toBe(68); // 80 - 12
    expect(wake.state.forceWakeCount).toBe(1);
    expect(wake.state.mood).toBe(44); // 50 - 6
    expect(wake.fixedReply).toContain("强行唤醒");
    expect(wake.fixedReply).toContain("生命值-12");
    expect(wake.deltas).toContain("生命值-12");

    const low = male({ stamina: 3, fainted: true, health: 12 });
    const cannot = applyTrainingButton({
      state: low, actorState: female(), buttonId: "force_wake", actor: "阮白", target: "顾砚",
      actorGender: "female", targetGender: "male", round: 9, isSelf: false,
    });
    expect(cannot.ok).toBe(false);
    expect(cannot.error).toContain("不能再强行唤醒");
  });

  it("抚慰：双方高潮值下降、体力心境小回，并且留痕进入 sootheLog；同时算进状态副本不改原对象", () => {
    const target = male({ climaxGauge: 82, stamina: 70, mood: 50 });
    const actor = female({ climaxGauge: 60, stamina: 70, mood: 50 });
    const r = applyTrainingButton({
      state: target, actorState: actor, buttonId: "soothe", actor: "阮白", target: "顾砚",
      actorGender: "female", targetGender: "male", round: 11, isSelf: false,
    });
    expect(r.ok).toBe(true);
    expect(r.state.climaxGauge).toBe(58); // 82 - 24
    expect(r.state.mood).toBe(54);
    expect(r.state.stamina).toBe(72);
    expect(r.actorState?.climaxGauge).toBe(44); // 60 - 16
    expect(r.actorState?.mood).toBe(52);
    expect(r.actorState?.stamina).toBe(72);
    expect(r.state.sootheLog).toHaveLength(1);
    expect(r.state.sootheLog[0]).toMatchObject({ round: 11, actor: "阮白", target: "顾砚", before: 82, after: 58 });
    expect(r.state.sootheLog[0].note).toContain("抚慰");
    expect(r.fixedReply).toContain("抚慰");
    expect(r.fixedReply).toContain("82→58");
    expect(r.deltas).toContain("射精值-24");
    expect(r.actorDeltas).toContain("你的高潮值-16");
    expect(target.sootheLog).toHaveLength(0);
  });

  it("自调男体也走同一高潮值：男体自慰到顶按「射精」结算，不会内射自己；自调女体仍按高潮结算", () => {
    const r = applyTrainingButton({
      state: male({ climaxGauge: 70 }), buttonId: "self_masturbation", actor: "顾砚", target: "顾砚",
      actorGender: "male", targetGender: "male", round: 2, isSelf: true,
    });
    expect(r.ok).toBe(true);
    expect(r.climax).toBe(true);
    expect(r.state.climaxGauge).toBe(0);
    expect(r.state.climaxCount).toBe(1);
    expect(r.state.stamina).toBe(68);
    expect(r.actorState).toBeUndefined();
    expect(r.creampie).toBe(false);
    expect(r.state.pregnancy).toBeUndefined();
    expect(r.fixedReply).toContain("射了出来");

    const f = applyTrainingButton({
      state: female({ climaxGauge: 70 }), buttonId: "self_masturbation", actor: "阮白", target: "阮白",
      actorGender: "female", targetGender: "female", round: 2, isSelf: true,
    });
    expect(f.ok).toBe(true);
    expect(f.climax).toBe(true);
    expect(f.state.climaxCount).toBe(1);
    expect(f.fixedReply).toContain("高潮了");
  });

  it("旧边界保持：normalize 给老存档补默认值；非自调没传 actorState 也不崩；女性施加者 × 女性目标照常算双方高潮值", () => {
    const legacy = normalizeTrainingState({ stamina: 60 });
    expect(legacy.health).toBe(100);
    expect(legacy.climaxGauge).toBe(0);
    expect(legacy.climaxCount).toBe(0);
    expect(legacy.forceWakeCount).toBe(0);
    expect(legacy.edge).toMatchObject({ active: false, stage: 1, threshold: 70 });
    expect(normalizeEdgeChallenge({ stage: 99 })).toMatchObject({ stage: 4, threshold: 93 });
    const r = applyTrainingButton({
      state: female(), buttonId: "cunnilingus", actor: "阮白", target: "青鸾",
      actorGender: "female", targetGender: "female", round: 1, isSelf: false,
    });
    expect(r.ok).toBe(true);
    expect(r.climax).toBe(true);
    expect(r.state.climaxCount).toBe(1);
    expect(r.actorState).toBeUndefined();
    expect(r.creampie).toBe(false);
  });

  it("前端与路由接线：面板展示双方计量/寸止/抚慰记录，CSS 有样式，路由把 actorState 写回施加者人物卡", () => {
    const panel = readFileSync(join(process.cwd(), "src/components/game/saga/DungeonPanel.tsx"), "utf8");
    const css = readFileSync(join(process.cwd(), "src/styles/dungeon-hardcore.css"), "utf8");
    const route = readFileSync(join(process.cwd(), "src/app/api/game/world/dungeon/route.ts"), "utf8");
    expect(panel).toContain("data-erotic-meters");
    expect(panel).toContain("data-actor-meters");
    expect(panel).toContain("data-edge-status");
    expect(panel).toContain("data-soothe-log");
    expect(panel).toContain("射精值");
    expect(panel).toContain("高潮值");
    expect(panel).toContain("强行唤醒");
    expect(css).toContain(".dg-erotic");
    expect(css).toContain(".dg-soothe-log");
    expect(route).toContain("const actorTraining = normalizeTrainingState(actorSheet.trainingState, asRecord(actorSheet.relationState).axes);");
    expect(route).toContain("actorState: isSelf ? curTraining : actorTraining,");
    expect(route).toContain("if (!isSelf && res.actorState && (sheets as AnyRec)[c.me])");
    expect(route).toContain("trainingState: res.actorState");
    expect(route).toContain("actorClimax: Boolean(res.actorClimax)");
    expect(route).toContain("actorDeltas: Array.isArray(res.actorDeltas)");
    // 抚慰按钮的预估文案跟随性别：女施主 × 男体时目标显示「射精值」
    expect(actionReadiness("soothe", male(), { targetGender: "male", actorGender: "female" }).label).toBe("对方射精值-24 · 你的高潮值-16 · 留记录");
    expect(actionReadiness("soothe", female(), { targetGender: "female", actorGender: "female" }).label).toBe("对方高潮值-24 · 你的高潮值-16 · 留记录");
  });
});
