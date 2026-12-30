import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyTrainingButton, normalizeTrainingState, TRAINING_BUTTONS } from "./training-buttons";
import { trainingButtonLock } from "./training-gender";
import { actionReadiness } from "./dungeon-coach";
import { MALE_REFRACTORY_GAIN_FACTOR, MALE_REFRACTORY_ROUNDS, normalizeEdgeChallenge } from "./training-erotic";

const male = (over: Record<string, unknown> = {}) => normalizeTrainingState({
  stamina: 80, health: 100, climaxGauge: 0, climaxCount: 0, fainted: false,
  rules: ["hygiene"], ...over,
});
const female = (over: Record<string, unknown> = {}) => normalizeTrainingState({
  stamina: 80, health: 100, climaxGauge: 0, climaxCount: 0, fainted: false,
  rules: ["hygiene"], ...over,
});
const call = (buttonId: string, state: ReturnType<typeof male>, actorState: ReturnType<typeof female> | undefined, round = 0) => applyTrainingButton({
  state, actorState, buttonId, actor: "阮白", target: "顾砚",
  actorGender: "female", targetGender: "male", round, isSelf: false,
});

describe("v3.97 · 男性调教增强：乳首责 / 囊袋抚弄 / 前列腺按摩 / 寸止阶段事件 / 不应期 / 事后安抚", () => {
  it("新按钮齐全且女施主×男体专属：新增项目对自调 / 女体 / 男施主锁定", () => {
    const ids = new Set(TRAINING_BUTTONS.map((b) => b.id));
    for (const id of ["nipple_play", "ball_massage", "prostate_massage", "edge_abort", "aftercare"]) expect(ids.has(id)).toBe(true);
    for (const id of ["nipple_play", "ball_massage", "prostate_massage", "edge_abort"]) {
      expect(trainingButtonLock({ buttonId: id, isSelf: false, actorGender: "female", targetGender: "male" })).toBeNull();
      expect(trainingButtonLock({ buttonId: id, isSelf: true, actorGender: "female", targetGender: "male" })).not.toBeNull();
      expect(trainingButtonLock({ buttonId: id, isSelf: false, actorGender: "female", targetGender: "female" })).not.toBeNull();
      expect(trainingButtonLock({ buttonId: id, isSelf: false, actorGender: "male", targetGender: "male" })).not.toBeNull();
    }
    expect(trainingButtonLock({ buttonId: "aftercare", isSelf: false, actorGender: "female", targetGender: "male" })).toBeNull();
  });

  it("乳首责：射精值 +16、双方轻耗体力，女施主也会被带起一点", () => {
    const r = call("nipple_play", male({ climaxGauge: 40 }), female({ climaxGauge: 30 }));
    expect(r.ok).toBe(true);
    expect(r.state.climaxGauge).toBe(56);
    expect(r.state.stamina).toBe(78);
    expect(r.actorState?.climaxGauge).toBe(35);
    expect(r.actorState?.stamina).toBe(78);
    expect(r.state.skills.handjob || 0).toBeGreaterThan(0);
    expect(r.fixedReply).toContain("乳首");
    expect(r.fixedReply).toContain("顾砚");
    expect(r.fixedReply).not.toContain("她");
    expect(r.deltas).toContain("射精值+16");
    expect(r.actorDeltas?.some((x) => x.startsWith("你的高潮值+"))).toBe(true);
  });

  it("囊袋抚弄：射精值 +22、体力 -3；不提前高潮", () => {
    const r = call("ball_massage", male({ climaxGauge: 40 }), female({ climaxGauge: 30 }));
    expect(r.ok).toBe(true);
    expect(r.state.climaxGauge).toBe(62);
    expect(r.state.stamina).toBe(77);
    expect(r.state.climaxCount).toBe(0);
    expect(r.actorState?.climaxGauge).toBe(36);
    expect(r.fixedReply).toContain("囊袋");
    expect(r.fixedReply).toContain("揉捻");
    expect(r.deltas).toContain("射精值+22");
  });

  it("前列腺按摩：射精值 +30、双方高消耗，肛交熟练度增加", () => {
    const r = call("prostate_massage", male({ climaxGauge: 40 }), female({ climaxGauge: 30 }));
    expect(r.ok).toBe(true);
    expect(r.state.climaxGauge).toBe(70);
    expect(r.state.stamina).toBe(73);
    expect(r.actorState?.stamina).toBe(74);
    expect(r.state.skills.anal || 0).toBeGreaterThan(0);
    expect(r.fixedReply).toContain("前列腺");
    expect(r.fixedReply).toContain("前液");
    expect(r.fixedReply).not.toContain("她");
    expect(r.deltas).toContain("射精值+30");
  });

  it("男性不应期：高潮后 2 次刺激收益×0.55，逐次递减，之后恢复原值", () => {
    expect(MALE_REFRACTORY_ROUNDS).toBe(2);
    expect(MALE_REFRACTORY_GAIN_FACTOR).toBe(0.55);
    const actor = female({ climaxGauge: 0 });
    const start = male({ climaxGauge: 0, refractoryRounds: 2 });
    const r1 = call("nipple_play", start, actor);
    expect(r1.state.climaxGauge).toBe(9); // round(16 * 0.55)
    expect(r1.state.stamina).toBe(78);
    expect(r1.state.refractoryRounds).toBe(1);
    expect(r1.fixedReply).toContain("不应期");
    expect(r1.deltas).toContain("射精值+9");
    const r2 = call("nipple_play", r1.state, actor);
    expect(r2.state.climaxGauge).toBe(18);
    expect(r2.state.stamina).toBe(76);
    expect(r2.state.refractoryRounds).toBe(0);
    expect(r2.fixedReply).toContain("不应期");
    const r3 = call("nipple_play", r2.state, actor);
    expect(r3.state.climaxGauge).toBe(34); // 18 + 16，不再打折
    expect(r3.state.stamina).toBe(74);
    expect(r3.state.refractoryRounds).toBe(0);
    expect(r3.fixedReply).not.toContain("不应期");
  });

  it("高潮后进入不应期；休息与洗浴都能清零", () => {
    const r = call("ball_massage", male({ climaxGauge: 88, stamina: 80 }), female());
    expect(r.climax).toBe(true);
    expect(r.state.climaxGauge).toBe(0);
    expect(r.state.climaxCount).toBe(1);
    expect(r.state.stamina).toBe(69); // 80 - 3 - 8
    expect(r.state.refractoryRounds).toBe(2);
    expect(r.deltas).toContain("进入不应期（2 次刺激）");
    const rest = call("rest", male({ stamina: 3, health: 80, fainted: true, refractoryRounds: 2 }), undefined);
    expect(rest.state.fainted).toBe(false);
    expect(rest.state.stamina).toBe(37);
    expect(rest.state.health).toBe(84);
    expect(rest.state.refractoryRounds).toBe(0);
    expect(rest.deltas).toContain("不应期解除");
    const bath = call("bath", male({ refractoryRounds: 2 }), undefined);
    expect(bath.state.refractoryRounds).toBe(0);
  });

  it("事后安抚：双方体力/生命/心境/卫生回升、不应期清零、双份照护记录", () => {
    const target = male({ climaxGauge: 70, stamina: 50, health: 80, mood: 50, hygiene: 60, refractoryRounds: 2 });
    const actor = female({ climaxGauge: 30, stamina: 55, health: 85, mood: 50, hygiene: 60, refractoryRounds: 1 });
    const r = call("aftercare", target, actor, 7);
    expect(r.ok).toBe(true);
    expect(r.state.stamina).toBe(64);
    expect(r.state.health).toBe(86);
    expect(r.state.mood).toBe(56);
    expect(r.state.hygiene).toBe(66);
    expect(r.state.refractoryRounds).toBe(0);
    expect(r.state.climaxGauge).toBe(70);
    expect(r.state.sootheLog).toHaveLength(1);
    expect(r.state.sootheLog[0].round).toBe(7);
    expect(r.state.sootheLog[0].note).toContain("事后照护");
    expect(r.actorState?.stamina).toBe(67);
    expect(r.actorState?.health).toBe(89);
    expect(r.actorState?.mood).toBe(54);
    expect(r.actorState?.hygiene).toBe(66);
    expect(r.actorState?.refractoryRounds).toBe(0);
    expect(r.actorState?.sootheLog).toHaveLength(1);
    expect(r.fixedReply).toContain("事后照护");
    expect(r.fixedReply).toContain("记入记录");
    expect(r.fixedReply).not.toContain("她");
    expect(r.deltas).toContain("不应期解除");
    expect(r.deltas).toContain("生命值+6");
    expect(r.actorDeltas).toContain("你的不应期解除");
  });

  it("抚慰：对方与施予者都降值并分别留记录（施予者记录不再缺失）", () => {
    const r = call("soothe", male({ climaxGauge: 80 }), female({ climaxGauge: 40 }), 4);
    expect(r.state.climaxGauge).toBe(56);
    expect(r.actorState?.climaxGauge).toBe(24);
    expect(r.state.sootheLog).toHaveLength(1);
    expect(r.actorState?.sootheLog).toHaveLength(1);
    expect(r.actorState?.sootheLog[0].note).toContain("抚慰顾砚后");
    expect(r.actorState?.sootheLog[0].before).toBe(40);
    expect(r.actorState?.sootheLog[0].after).toBe(24);
    expect(r.actorDeltas).toContain("你的高潮值-16");
  });

  it("寸止开始 → 撸到线 → 主动中止：不算失败、不掉阶、保留进度；重开后立即能继续守阶", () => {
    const start = call("edge_start", male({ climaxGauge: 60 }), female({ climaxGauge: 20 }), 0);
    expect(start.state.edge.active).toBe(true);
    expect(start.state.edge.stage).toBe(1);
    expect(start.state.edge.totalStrokes).toBe(0);
    expect(start.state.edge.lastEvent).toBe("started");
    const stroke = call("edge_stroke", start.state, start.actorState, 0);
    expect(stroke.state.climaxGauge).toBe(80); // 60 + 20 + jitter 0（“阮白”长度 2）
    expect(stroke.state.edge.lastEvent).toBe("edge");
    expect(stroke.state.edge.totalStrokes).toBe(1);
    const abort = call("edge_abort", stroke.state, stroke.actorState, 0);
    expect(abort.ok).toBe(true);
    expect(abort.state.edge.active).toBe(false);
    expect(abort.state.edge.lastOutcome).toBe("aborted");
    expect(abort.state.edge.lastEvent).toBe("aborted");
    expect(abort.state.edge.failures).toBe(0);
    expect(abort.state.edge.stage).toBe(1);
    expect(abort.state.edge.totalStrokes).toBe(1);
    expect(abort.state.climaxGauge).toBe(80);
    expect(abort.fixedReply).toContain("中止");
    expect(abort.fixedReply).toContain("没有记作失败");
    expect(abort.deltas).toContain("寸止挑战中止（不算失败）");
    const restart = call("edge_start", abort.state, abort.actorState, 0);
    expect(restart.state.edge.active).toBe(true);
    expect(restart.state.edge.totalStrokes).toBe(1);
    const hold = call("edge_hold", restart.state, restart.actorState, 0);
    expect(hold.state.edge.lastOutcome).toBe("held");
    expect(hold.state.edge.stage).toBe(2);
    expect(hold.state.edge.bestStage).toBe(2);
    expect(hold.state.edge.threshold).toBe(80);
    const holdAbort = call("edge_abort", hold.state, hold.actorState, 0);
    expect(holdAbort.state.edge.stage).toBe(2);
    expect(holdAbort.state.edge.bestStage).toBe(2);
    expect(holdAbort.state.edge.lastOutcome).toBe("aborted");
  });

  it("寸止撸动有阶段反应：累计次数轮换事件文案、近线提示、未 active 不能中止", () => {
    const start = call("edge_start", male({ climaxGauge: 0 }), female(), 0);
    const r1 = call("edge_stroke", start.state, start.actorState, 0);
    expect(r1.state.climaxGauge).toBe(20);
    expect(r1.state.edge.lastEvent).toBe("abs_tight");
    expect(r1.state.edge.totalStrokes).toBe(1);
    expect(r1.fixedReply).toContain("腰腹一下子绷得像弓弦");
    const r2 = call("edge_stroke", r1.state, r1.actorState, 0);
    expect(r2.state.climaxGauge).toBe(43);
    expect(r2.state.edge.lastEvent).toBe("leak");
    expect(r2.state.edge.totalStrokes).toBe(2);
    expect(r2.fixedReply).toContain("前端渗出一小股清亮湿润");
    const r3 = call("edge_stroke", r2.state, r2.actorState, 0);
    expect(r3.state.climaxGauge).toBe(64);
    expect(r3.state.edge.lastEvent).toBe("almost");
    expect(r3.fixedReply).toContain("快到寸止线");
    expect(r3.state.edge.totalStrokes).toBe(3);
    const inactive = call("edge_abort", male(), female(), 0);
    expect(inactive.ok).toBe(false);
    expect(inactive.error || "").toContain("没有进行中的寸止挑战");
  });

  it("寸止冲到 100：判失败、直接射精并进入男性不应期", () => {
    const start = call("edge_start", male({ climaxGauge: 90 }), female(), 0);
    const r = call("edge_stroke", start.state, start.actorState, 0);
    expect(r.climax).toBe(true);
    expect(r.state.edge.active).toBe(false);
    expect(r.state.edge.lastOutcome).toBe("failed");
    expect(r.state.edge.lastEvent).toBe("failed");
    expect(r.state.edge.failures).toBe(1);
    expect(r.state.edge.totalStrokes).toBe(1);
    expect(r.state.climaxGauge).toBe(0);
    expect(r.state.climaxCount).toBe(1);
    expect(r.state.stamina).toBe(68); // 80 - 4 - 8
    expect(r.state.refractoryRounds).toBe(2);
    expect(r.deltas).toContain("进入不应期（2 次刺激）");
    expect(r.fixedReply).toContain("寸止失败");
  });

  it("旧存档兼容：缺失的总撸动/最高阶/最近事件自动补齐；aborted 结果可保存", () => {
    const legacy = normalizeEdgeChallenge({ active: false, stage: 3, threshold: 88, strokes: 4, successes: 2, failures: 0, completions: 0, lastOutcome: "held" });
    expect(legacy.totalStrokes).toBe(4);
    expect(legacy.bestStage).toBe(3);
    expect(legacy.lastEvent).toBe("none");
    expect(legacy.threshold).toBe(88);
    const aborted = normalizeEdgeChallenge({ active: false, stage: 2, lastOutcome: "aborted", lastEvent: "aborted", totalStrokes: 5, bestStage: 2 });
    expect(aborted.lastOutcome).toBe("aborted");
    expect(aborted.bestStage).toBe(2);
    expect(aborted.totalStrokes).toBe(5);
    const st = normalizeTrainingState({ rules: ["hygiene"] });
    expect(st.refractoryRounds).toBe(0);
    const saved = normalizeTrainingState({ rules: ["hygiene"], refractoryRounds: 9 });
    expect(saved.refractoryRounds).toBe(5); // 上限 5
  });

  it("教练可执行性：新按钮就绪说明、中止锁定、不应期清零提示", () => {
    const idle = male({ climaxGauge: 10 });
    expect(actionReadiness("nipple_play", idle).status).toBe("ready");
    expect(actionReadiness("ball_massage", idle).label).toContain("男体射精值+22");
    expect(actionReadiness("prostate_massage", idle).label).toContain("男体射精值+30");
    expect(actionReadiness("aftercare", idle).label).toContain("不应期清零");
    expect(actionReadiness("edge_abort", idle).status).toBe("locked");
    const active = male({ edge: { active: true, stage: 2, threshold: 80, strokes: 2, successes: 1, failures: 0, completions: 0, lastOutcome: "none" } });
    expect(actionReadiness("edge_abort", active).status).toBe("ready");
    expect(actionReadiness("edge_abort", active).label).toContain("保留第 2/4 阶进度");
    const faint = male({ fainted: true });
    expect(actionReadiness("aftercare", faint).status).toBe("locked");
  });

  it("UI / 样式接线：寸止四阶进度、阶段事件、不应期、新按钮提示都在真组件与 CSS 里", () => {
    const root = process.cwd();
    const panel = readFileSync(join(root, "src/components/game/saga/DungeonPanel.tsx"), "utf8");
    expect(panel).toContain("EDGE_STAGE_NAMES, EDGE_THRESHOLDS, edgeEventLine");
    expect(panel).toContain("data-edge-stage={st.edge.stage}");
    expect(panel).toContain("data-edge-best={st.edge.bestStage ?? 1}");
    expect(panel).toContain("data-edge-total={st.edge.totalStrokes ?? st.edge.strokes}");
    expect(panel).toContain("data-edge-refractory={st.refractoryRounds ?? 0}");
    expect(panel).toContain("className=\"dg-edge-steps\"");
    expect(panel).toContain("dg-edge-step");
    expect(panel).toContain("dg-edge-now");
    expect(panel).toContain("dg-edge-event");
    expect(panel).toContain("不应期剩 ${st.refractoryRounds} 次刺激");
    expect(panel).toContain("下一手约 +");
    expect(panel).toContain("已主动中止（不算失败、不掉阶");
    expect(panel).toContain("乳首责、囊袋抚弄、前列腺按摩与四阶寸止挑战");
    const css = readFileSync(join(root, "src/styles/dungeon-hardcore.css"), "utf8");
    expect(css).toContain(".dg-hardcore .dg-edge-steps");
    expect(css).toContain(".dg-hardcore .dg-edge-step.is-cur");
    expect(css).toContain(".dg-hardcore .dg-edge-step.is-best");
    expect(css).toContain(".dg-hardcore .dg-edge-now");
    expect(css).toContain(".dg-hardcore .dg-edge-event");
    const meta = readFileSync(join(root, "src/core/game/training-erotic.ts"), "utf8");
    expect(meta).toContain("MALE_REFRACTORY_ROUNDS = 2");
    expect(meta).toContain("MALE_REFRACTORY_GAIN_FACTOR = 0.55");
    expect(meta).toContain("EDGE_STAGE_NAMES");
    expect(meta).toContain("EDGE_STROKE_EVENTS");
    expect(meta).toContain("id === \"aftercare\"");
    expect(meta).toContain("id === \"edge_abort\"");
  });

  it("v3.96 同步：新动作推高的仍是目标 climaxGauge，暗牢 3D 用它驱动男偶挺起并读取同一份拉珠状态", () => {
    let s = normalizeTrainingState({ stamina: 90, climaxGauge: 5 });
    const r = applyTrainingButton({ state: s, buttonId: "prostate_massage", actor: "阮白", target: "顾砚", round: 1, actorGender: "female", targetGender: "male", isSelf: false, actorState: normalizeTrainingState({ stamina: 90, climaxGauge: 0 }) });
    expect(r.ok).toBe(true);
    // 面板里 arousal={st?.climaxGauge ?? cur.axes.desire ?? 0}：射精值越高，3D 男偶越挺、越容易触发高潮喷射
    expect(r.state.climaxGauge).toBeGreaterThan(5);
    expect(r.actorState?.climaxGauge ?? 0).toBeGreaterThan(0);
    const root = process.cwd();
    const panel = readFileSync(join(root, "src/components/game/saga/DungeonPanel.tsx"), "utf8");
    expect(panel).toContain("arousal={st?.climaxGauge ?? cur.axes.desire ?? 0}");
    expect(panel).toContain("insertables={cur.attire?.insertables || []}");
    expect(panel).toContain("bead_push");
    expect(panel).toContain("bead_pull");
    const route = readFileSync(join(root, "src/app/api/game/world/dungeon/route.ts"), "utf8");
    expect(route).toContain("actorState: isSelf ? curTraining : actorTraining");
    const fixed = readFileSync(join(root, "src/core/game/training-fixed-extra.ts"), "utf8");
    expect(fixed).toContain("computeBeadStep");
    // 男偶不应期只压男性单次刺激增幅，不拦寸止挑战或照护按钮
    const ref = normalizeTrainingState({ stamina: 80, climaxGauge: 10, refractoryRounds: 2 });
    expect(trainingButtonLock({ buttonId: "nipple_play", isSelf: false, actorGender: "female", targetGender: "male" })).toBeNull();
    const refResp = applyTrainingButton({ state: ref, buttonId: "nipple_play", actor: "阮白", target: "顾砚", round: 1, actorGender: "female", targetGender: "male", isSelf: false, actorState: female({}) });
    expect(refResp.ok).toBe(true);
    expect(refResp.state.climaxGauge).toBeLessThan(26); // +16 被不应期系数 0.55 衰减（约 +8）
  });

  it("v3.97.1 男偶也站在暗牢右侧：按真实性别渲染男体，站姿/呼吸/重心/高潮微颤走程序化骨骼", () => {
    const root = process.cwd();
    const panel = readFileSync(join(root, "src/components/game/saga/DungeonPanel.tsx"), "utf8");
    expect(panel).toContain('gender={cur.gender === "male" ? "male" : "female"}');
    expect(panel).toContain("reactionPulse={pulse.kind}");
    const doll = readFileSync(join(root, "src/components/game/saga/Doll3D.tsx"), "utf8");
    // 男偶骨骼缓存与每帧驱动
    expect(doll).toContain("const maleBoneNames = [");
    expect(doll).toContain("const maleBones = new Map<string, MaleBone>();");
    expect(doll).toContain("applyMalePose(poseTime, currentClip, easeDt);");
    // Idle_Loop 不再直接拿歪头耸肩原姿硬叠：站姿改由静息骨架程序化生成
    expect(doll).toContain('const proceduralBase = clip === "Idle_Loop" || !clip;');
    expect(doll).toContain("if (special || proceduralBase || side) {");
    expect(doll).toContain("resetMaleRest();");
    // 呼吸、重心、头部微动与高潮弓背/受击/惊颤
    expect(doll).toContain('let spineLeanX = 0, chestLeanX = 0, hipSway = 1.2 * sway;');
    expect(doll).toContain('mRot("spine_02", X_AXIS, 0.95 * breathe);');
    expect(doll).toContain('mRot("head", Z_AXIS, headTilt);');
    expect(doll).toContain('mRot("spine_01", X_AXIS, -1.8 * env);');
    expect(doll).toContain('mRot("pelvis", Z_AXIS, Math.sin(prAge * 22.0) * 1.2 * env);');
    expect(doll).toContain('mRot("head", X_AXIS, -3.0 * env);');
  });
});
