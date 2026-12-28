/**
 * v3.103.0 地牢审讯（LLM 驱动）· 节奏层 · 男女分立按钮 —— 核心逻辑单测
 */
import { describe, it, expect } from "vitest";
import {
  normalizeInterrogationState, parseInterrogationReply, applyInterrogation, buildInterrogationPrompt,
  parsePursueReply, buildPursuePrompt, settleClue, interrogationSummary, extractJsonObject,
  INTERROGATION_METHODS, type IntelClue,
} from "./dungeon-interrogation";
import {
  planPacing, normalizePacing, isPacedStimulus, defaultPacing, MALE_PACE_SCALE, FEMALE_PACE_SCALE,
  REPEAT_DECAY, FRESH_SWITCH_BONUS,
} from "./training-pacing";
import { normalizeTrainingState, applyTrainingButton, TRAINING_BUTTONS } from "./training-buttons";
import { EROTIC_METER_META } from "./training-erotic";
import { trainingButtonAudience, partitionTrainingButtons } from "./training-gender";
import { readFileSync } from "node:fs";

const NO_RULES = { rules: [], customRules: [] };

describe("口供簿归一化 normalizeInterrogationState", () => {
  it("脏存档不炸：丢弃未知手段 / 未知裁定 / 空口供，保留合法项", () => {
    const st = normalizeInterrogationState({
      asked: 3, lastRound: 2,
      clues: [
        { id: "a", topic: "钥匙", claim: "后厨梁上有把铜钥匙", from: "阿芷", method: "press", round: 1, at: "t", verdict: "unverified", reality: "真的，但被挪到灶台下了" },
        { id: "b", claim: "假手段", method: "hypnosis", verdict: "unverified" },
        { id: "c", claim: "假裁定", method: "press", verdict: "maybe" },
        { id: "d", claim: "   ", method: "press", verdict: "unverified" },
        { id: "e", topic: "人", claim: "她哥在城外接应", from: "阿芷", method: "bribe", round: 2, at: "t2", verdict: "false", reality: "编的" },
      ],
    });
    expect(st.clues.map((c) => c.id)).toEqual(["a", "e"]);
    expect(st.clues[0].reality).toBe("真的，但被挪到灶台下了");
    expect(st.asked).toBe(3);
    expect(st.lastRound).toBe(2);
  });
  it("空值 / 非对象 → 默认空簿", () => {
    expect(normalizeInterrogationState(null)).toEqual({ clues: [], asked: 0, lastRound: 0 });
    expect(normalizeInterrogationState("x").clues).toEqual([]);
  });
});

describe("审讯回复解析 parseInterrogationReply（LLM 自由文本 JSON，无固定模板）", () => {
  it("容忍 ```json 围栏与前后废话", () => {
    const raw = "好的，以下是结果：\n```json\n{\"reply\":\"她把脸偏向一边。\",\"speaks\":true,\"topic\":\"暗号\",\"claim\":\"进城门要对暗号「落雁」\",\"about\":\"城门守卫\",\"reality\":\"真的，但下个月换暗号\"}\n```";
    const u = parseInterrogationReply(raw);
    expect(u?.speaks).toBe(true);
    expect(u?.topic).toBe("暗号");
    expect(u?.claim).toBe("进城门要对暗号「落雁」");
    expect(u?.reality).toContain("下个月换");
    expect(u?.reply).toBe("她把脸偏向一边。");
  });
  it("沉默：speaks=false 即使模型附带了 claim 也不算吐供", () => {
    const u = parseInterrogationReply(JSON.stringify({ reply: "她咬紧牙关，半个字都不肯说。", speaks: false, claim: "不该出现的口供" }));
    expect(u?.speaks).toBe(false);
    expect(u?.claim).toBeUndefined();
    expect(u?.reality).toBe("未开口");
  });
  it("没有合法 JSON / 没有 reply → null（绝不假造口供）", () => {
    expect(parseInterrogationReply("她只是沉默。")).toBeNull();
    expect(parseInterrogationReply(JSON.stringify({ speaks: true, claim: "x" }))).toBeNull();
    expect(parseInterrogationReply("")).toBeNull();
  });
  it("extractJsonObject 能从前置废话里抠出对象", () => {
    const j = extractJsonObject("推理如下…{\"verdict\":\"confirmed\",\"narration\":\"你找到了。\"} 完");
    expect(j?.verdict).toBe("confirmed");
  });
});

describe("审讯结算 applyInterrogation：手段代价 + 口供入册", () => {
  const fresh = () => normalizeTrainingState({ ...NO_RULES });

  it("拷打：生命-6、体力-8、畏惧+5，口供记为未查证，pulse=whip", () => {
    const st = fresh();
    const res = applyInterrogation({
      state: st, target: "阿芷", round: 4, method: "torture",
      utterance: { speaks: true, reply: "她说出了藏银处的方位。", topic: "藏银", claim: "银匣埋在废井东侧第三块青砖下", about: "废井", reality: "真的，但井口有兽夹" },
    });
    expect(res.ok).toBe(true);
    expect(res.state.health).toBe(st.health - 6);
    expect(res.state.stamina).toBe(st.stamina - 8);
    expect(res.state.fear).toBe(Math.min(100, st.fear + 5));
    expect(res.pulse).toBe("whip");
    expect(res.clue?.verdict).toBe("unverified");
    expect(res.clue?.topic).toBe("藏银");
    expect(res.clue?.reality).toBe("真的，但井口有兽夹");
    expect(res.state.interrogation?.clues).toHaveLength(1);
    expect(res.state.interrogation?.asked).toBe(1);
    expect(res.deltas.join(" ")).toContain("生命");
  });

  it("沉默（speaks=false）：不入册口供；施压手段下抵抗+2", () => {
    const st = fresh();
    const res = applyInterrogation({ state: st, target: "阿芷", round: 1, method: "press", utterance: { speaks: false, reply: "她别开脸。", reality: "未开口" } });
    expect(res.clue).toBeUndefined();
    expect(res.state.interrogation?.clues).toHaveLength(0);
    expect(res.state.resistance).toBe(Math.min(100, st.resistance + 2));
    expect(res.speaks).toBe(false);
  });

  it("昏倒 / 生命≤30 时拷打被拒", () => {
    const st = { ...fresh(), fainted: true };
    const a = applyInterrogation({ state: st, target: "阿芷", round: 1, method: "press", utterance: { speaks: false, reply: "…", reality: "未开口" } });
    expect(a.ok).toBe(false);
    const low = { ...fresh(), health: 30 };
    const b = applyInterrogation({ state: low, target: "阿芷", round: 1, method: "torture", utterance: { speaks: false, reply: "…", reality: "未开口" } });
    expect(b.ok).toBe(false);
    const c = applyInterrogation({ state: { ...fresh(), health: 31 }, target: "阿芷", round: 1, method: "press", utterance: { speaks: false, reply: "…", reality: "未开口" } });
    expect(c.ok).toBe(true);
  });

  it("同一句口供重复逼问不重复入册，但审问次数照记", () => {
    const u = { speaks: true, reply: "她又说了一遍。", topic: "藏银", claim: "银匣在井边", reality: "真的" };
    const r1 = applyInterrogation({ state: fresh(), target: "阿芷", round: 1, method: "press", utterance: u });
    const r2 = applyInterrogation({ state: r1.state, target: "阿芷", round: 1, method: "torture", utterance: u });
    expect(r2.state.interrogation?.clues).toHaveLength(1);
    expect(r2.state.interrogation?.asked).toBe(2);
    expect(r2.clue?.id).toBe(r1.clue?.id);
  });

  it("利诱手段涨依赖与娇惯；诈供不涨畏惧", () => {
    const st = fresh();
    const bribe = applyInterrogation({ state: st, target: "阿芷", round: 1, method: "bribe", utterance: { speaks: false, reply: "…", reality: "未开口" } });
    expect(bribe.state.dependency).toBeGreaterThan(st.dependency);
    const trick = applyInterrogation({ state: st, target: "阿芷", round: 1, method: "trick", utterance: { speaks: false, reply: "…", reality: "未开口" } });
    expect(trick.state.fear).toBe(st.fear);
  });
});

describe("审问提示词：把人物档案 / 已知剧情 / 已出口供喂给模型，不枚举情报种类", () => {
  it("prompt 里带角色档案、问句、手段，并要求 JSON 回复", () => {
    const st = normalizeTrainingState({ ...NO_RULES });
    const p = buildInterrogationPrompt({
      actor: "沈砚", target: "阿芷", targetGender: "female", round: 3, method: "trick", question: "你哥哥现在在哪",
      state: st, profile: { name: "阿芷", identity: "药铺学徒", brief: "口硬心软，护着弟弟", recent: ["上月药铺失火"] },
    });
    expect(p.system).toContain("你正在扮演阿芷");
    expect(p.system).toContain("speaks");
    expect(p.system).toContain("不限于物品或宝藏");
    expect(p.user).toContain("药铺学徒");
    expect(p.user).toContain("上月药铺失火");
    expect(p.user).toContain("你哥哥现在在哪");
    expect(p.user).toContain("诈供套话");
    expect(INTERROGATION_METHODS.map((m) => m.id)).toEqual(["press", "torture", "trick", "bribe"]);
  });
});

describe("查证裁定 parsePursueReply / settleClue", () => {
  it("confirmed：收益按上限钳制（物品≤2、钱≤800、地点≤2）", () => {
    const raw = JSON.stringify({
      verdict: "confirmed", narration: "你按口供摸到废井边，掀开青砖，果然露出半截铁匣。",
      gains: { items: ["玄铁护腕", "碎银袋", "多出来的第三件"], money: 99999, places: ["废井", "枯藤山道", "第三处"] },
    });
    const o = parsePursueReply(raw);
    expect(o?.verdict).toBe("confirmed");
    expect(o?.gains.items).toEqual(["玄铁护腕", "碎银袋"]);
    expect(o?.gains.money).toBe(800);
    expect(o?.gains.places).toEqual(["废井", "枯藤山道"]);
  });
  it("false / trap：即使模型写了收益也一律清零", () => {
    for (const v of ["false", "trap"]) {
      const o = parsePursueReply(JSON.stringify({ verdict: v, narration: "你推开门，里面只有一床冷透的草席。", gains: { items: ["金条"], money: 500, places: ["某处"] } }));
      expect(o?.verdict).toBe(v);
      expect(o?.gains).toEqual({ items: [], money: 0, places: [] });
    }
  });
  it("非法裁定 / 空叙事 → null", () => {
    expect(parsePursueReply(JSON.stringify({ verdict: "maybe", narration: "x" }))).toBeNull();
    expect(parsePursueReply(JSON.stringify({ verdict: "confirmed", narration: "  " }))).toBeNull();
    expect(parsePursueReply("没有 JSON")).toBeNull();
  });
  it("confirmed 但没有实物收益（情报本身就是收益）也合法", () => {
    const o = parsePursueReply(JSON.stringify({ verdict: "confirmed", narration: "你照口供去问，守门人听见暗号便让开了路。" }));
    expect(o?.verdict).toBe("confirmed");
    expect(o?.gains).toEqual({ items: [], money: 0, places: [] });
  });
  it("settleClue：未查证 → 已证实；查证两次被拒；不存在的口供报错", () => {
    const st0 = normalizeTrainingState({ ...NO_RULES });
    const r = applyInterrogation({ state: st0, target: "阿芷", round: 2, method: "press", utterance: { speaks: true, reply: "…", topic: "暗渠", claim: "暗渠通着后山", reality: "真的，但积水齐腰" } });
    const clueId = r.clue!.id;
    const out = parsePursueReply(JSON.stringify({ verdict: "confirmed", narration: "你掀开石板，暗渠果然通向后山。", gains: { items: [], money: 120, places: ["后山暗渠"] } }))!;
    const s1 = settleClue(r.state, clueId, out);
    expect(s1.ok).toBe(true);
    expect(s1.clue?.verdict).toBe("confirmed");
    expect(s1.clue?.gains?.money).toBe(120);
    expect(interrogationSummary(s1.state)).toEqual({ total: 1, pending: 0, confirmed: 1, failed: 0 });
    const again = settleClue(s1.state, clueId, out);
    expect(again.ok).toBe(false);
    expect(again.error).toContain("已经查证");
    const missing = settleClue(r.state, "nope", out);
    expect(missing.ok).toBe(false);
  });
  it("查证提示词带口供 + 内情 + 世界；不泄露给玩家由路由剥字段", () => {
    const clue: IntelClue = {
      id: "ic-1", topic: "账册", claim: "账册在掌柜床下暗格里", about: "福来客栈", from: "阿芷", method: "bribe", round: 2, at: "t",
      verdict: "unverified", reality: "真的，但暗格上了毒针",
    };
    const p = buildPursuePrompt({
      actor: "沈砚", target: "阿芷", clue, round: 2, profile: { name: "阿芷", identity: "药铺学徒" },
      world: { place: "临江渡", knownPlaces: ["临江渡", "福来客栈"], items: ["短刀×1"], townProps: [], wallet: "500 灵石" },
    });
    expect(p.system).toContain("裁定者");
    expect(p.system).toContain("confirmed");
    expect(p.user).toContain("账册在掌柜床下暗格里");
    expect(p.user).toContain("毒针");
    expect(p.user).toContain("福来客栈");
  });
});

describe("节奏层 training-pacing：不再太快射精", () => {
  const fresh = () => normalizeTrainingState({ ...NO_RULES });

  it("只对刺激类按钮生效：寸止 / 休息 / 抚慰 / 道具安放不吃系数", () => {
    expect(isPacedStimulus("handjob")).toBe(true);
    expect(isPacedStimulus("cunnilingus")).toBe(true);
    expect(isPacedStimulus("edge_stroke")).toBe(false);
    expect(isPacedStimulus("rest")).toBe(false);
    expect(isPacedStimulus("soothe")).toBe(false);
    expect(isPacedStimulus("insert_plug")).toBe(false);
    for (const id of ["rest", "soothe", "aftercare", "edge_stroke", "edge_hold", "insert_plug"]) {
      const p = planPacing({ pacing: defaultPacing(), buttonId: id, targetGender: "male", round: 1 });
      expect(p.gainScale).toBe(1);
      expect(p.note).toBe("");
    }
  });

  it("首招：男体 ×0.62、女体 ×0.80，且压住「必高潮」", () => {
    const m = planPacing({ pacing: defaultPacing(), buttonId: "handjob", targetGender: "male", round: 1 });
    expect(m.gainScale).toBe(MALE_PACE_SCALE);
    expect(m.suppressBaseClimax).toBe(true);
    expect(m.streak).toBe(1);
    expect(m.note).toContain("男体耐性");
    const f = planPacing({ pacing: defaultPacing(), buttonId: "cunnilingus", targetGender: "female", round: 1 });
    expect(f.gainScale).toBe(FEMALE_PACE_SCALE);
    expect(f.note).toContain("女体节奏");
  });

  it("同一轮内连用同一招：1 → 0.72 → 0.52 → 0.38 递减；换轮重置", () => {
    let cur = defaultPacing();
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      const p = planPacing({ pacing: cur, buttonId: "handjob", targetGender: "male", round: 5 });
      seen.push(Math.round(p.gainScale * 1000) / 1000);
      cur = p.next;
    }
    const expected = REPEAT_DECAY.map((d) => Math.round(MALE_PACE_SCALE * d * 1000) / 1000);
    expect(seen).toEqual(expected);
    expect(seen[0]).toBeGreaterThan(seen[1]);
    expect(seen[1]).toBeGreaterThan(seen[2]);
    expect(cur.streak).toBe(4);
    const nextRound = planPacing({ pacing: cur, buttonId: "handjob", targetGender: "male", round: 6 });
    expect(nextRound.streak).toBe(1);
    expect(nextRound.gainScale).toBe(MALE_PACE_SCALE);
  });

  it("同轮换招：重置连击并带新鲜感加成（封顶 1）", () => {
    const first = planPacing({ pacing: defaultPacing(), buttonId: "handjob", targetGender: "male", round: 2 });
    const sw = planPacing({ pacing: first.next, buttonId: "titjob", targetGender: "male", round: 2 });
    expect(sw.fresh).toBe(true);
    expect(sw.streak).toBe(1);
    expect(sw.gainScale).toBe(Math.round((MALE_PACE_SCALE + FRESH_SWITCH_BONUS) * 1000) / 1000);
    expect(sw.note).toContain("换招");
    const fs = planPacing({ pacing: defaultPacing(), buttonId: "footjob", targetGender: "female", round: 2 });
    const fsw = planPacing({ pacing: fs.next, buttonId: "handjob", targetGender: "female", round: 2 });
    expect(fsw.gainScale).toBeLessThanOrEqual(1);
    expect(fsw.gainScale).toBeCloseTo(FEMALE_PACE_SCALE + FRESH_SWITCH_BONUS, 3);
  });

  it("normalizePacing 容错并夹紧", () => {
    expect(normalizePacing({ lastId: 123, streak: 999, lastRound: -3 })).toEqual({ lastId: "123", streak: 99, lastRound: 0 });
    expect(normalizePacing(null)).toEqual({ lastId: "", streak: 0, lastRound: 0 });
  });
});

describe("applyTrainingButton 接入节奏层（paceMode）", () => {
  const base = () => normalizeTrainingState({ ...NO_RULES });
  const male = () => normalizeTrainingState({ ...NO_RULES, gender: "male" } as Record<string, unknown>);

  it("不传 paceMode：旧行为原样（舔阴仍是一次必高潮）", () => {
    const st = base();
    const res = applyTrainingButton({ state: st, buttonId: "cunnilingus", actor: "沈砚", target: "阿芷", round: 1, targetGender: "female", actorGender: "male" });
    if (!res.ok) throw new Error(res.error);
    expect(res.climax).toBe(true);
    expect(res.state.climaxCount).toBe(1);
  });

  it("paceMode：舔阴不再一次就高潮，只按女体系数推高高潮值", () => {
    const st = base();
    const res = applyTrainingButton({ state: st, buttonId: "cunnilingus", actor: "沈砚", target: "阿芷", round: 1, targetGender: "female", actorGender: "male", paceMode: true });
    if (!res.ok) throw new Error(res.error);
    expect(res.climax).toBe(false);
    expect(res.state.climaxCount).toBe(0);
    // 36 × 0.80 = 28.8 → 29
    expect(res.state.climaxGauge).toBe(29);
    expect(res.deltas.some((d) => d.includes("节奏"))).toBe(true);
    expect(res.state.pacing).toEqual({ lastId: "cunnilingus", streak: 1, lastRound: 1 });
  });

  it("paceMode：男体手交（补充按钮）按 0.62 慢下来；同轮连用第二下更少", () => {
    const st = male();
    const a = applyTrainingButton({ state: st, buttonId: "handjob", actor: "苏棠", target: "谢无咎", round: 1, targetGender: "male", actorGender: "female", paceMode: true });
    if (!a.ok) throw new Error(a.error);
    // 28 × 0.62 = 17.36 → 17
    expect(a.state.climaxGauge).toBe(17);
    expect(a.climax).toBe(false);
    expect(a.state.pacing?.streak).toBe(1);
    const b = applyTrainingButton({ state: a.state, buttonId: "handjob", actor: "苏棠", target: "谢无咎", round: 1, targetGender: "male", actorGender: "female", paceMode: true });
    if (!b.ok) throw new Error(b.error);
    // 28 × (0.62×0.72=0.4464) = 12.4992 → 12（四舍五入）
    expect(b.state.climaxGauge).toBe(17 + Math.round(28 * 0.62 * 0.72));
    expect(b.state.climaxGauge).toBe(29);
    expect(b.state.pacing?.streak).toBe(2);
    expect(a.deltas.join(" ")).not.toBe(b.deltas.join(" "));
  });

  it("paceMode：同轮换招新鲜感让增益回升（男体手交→口交）", () => {
    const st = male();
    const a = applyTrainingButton({ state: st, buttonId: "handjob", actor: "苏棠", target: "谢无咎", round: 1, targetGender: "male", actorGender: "female", paceMode: true });
    if (!a.ok) throw new Error(a.error);
    const b = applyTrainingButton({ state: a.state, buttonId: "oral", actor: "苏棠", target: "谢无咎", round: 1, targetGender: "male", actorGender: "female", paceMode: true });
    if (!b.ok) throw new Error(b.error);
    // oral 的目标增益 × (0.62 + 0.08 = 0.70)
    const expectedGain = Math.max(1, Math.round(EROTIC_METER_META.oral.targetGain * (MALE_PACE_SCALE + FRESH_SWITCH_BONUS)));
    expect(b.state.climaxGauge - a.state.climaxGauge).toBe(expectedGain);
    expect(expectedGain).toBeGreaterThan(Math.round(28 * 0.62 * 0.72));
    expect(b.state.pacing?.lastId).toBe("oral");
    expect(b.deltas.some((d) => d.includes("换招"))).toBe(true);
  });
});

describe("男女分立按钮 trainingButtonAudience / partitionTrainingButtons", () => {
  it("女体专属：舔阴、性交、强迫、自愿、乳交、前穴假阳具；男体专属：骑乘/素股/寸止/乳首/囊袋/前列腺", () => {
    expect(trainingButtonAudience("cunnilingus")).toBe("female");
    expect(trainingButtonAudience("vaginal")).toBe("female");
    expect(trainingButtonAudience("rape")).toBe("female");
    expect(trainingButtonAudience("voluntary_sex")).toBe("female");
    expect(trainingButtonAudience("titjob")).toBe("female");
    expect(trainingButtonAudience("insert_dildo")).toBe("female");
    expect(trainingButtonAudience("cowgirl")).toBe("male");
    expect(trainingButtonAudience("intercrural")).toBe("male");
    expect(trainingButtonAudience("prostate_massage")).toBe("male");
    expect(trainingButtonAudience("edge_hold")).toBe("male");
    expect(trainingButtonAudience("footjob")).toBe("any");
    expect(trainingButtonAudience("flog")).toBe("any");
  });
  it("女体对象：sex 页不出男体专属按钮；男体对象：不出女体专属按钮；组间无交叉", () => {
    const sexButtons = TRAINING_BUTTONS.filter((b) => b.tab === "sex");
    const f = partitionTrainingButtons(sexButtons, "female");
    expect(f.audience).toBe("female");
    expect(f.exclusiveLabel).toContain("女体专属");
    expect(f.exclusive.map((b) => b.id)).toEqual(expect.arrayContaining(["cunnilingus", "vaginal", "voluntary_sex"]));
    expect(f.exclusive.some((b) => ["cowgirl", "intercrural", "edge_start", "prostate_massage"].includes(b.id))).toBe(false);
    expect(f.shared.map((b) => b.id)).toEqual(expect.arrayContaining(["footjob", "oral", "anal"]));
    const m = partitionTrainingButtons(sexButtons, "male");
    expect(m.exclusiveLabel).toContain("男体专属");
    expect(m.exclusive.map((b) => b.id)).toEqual(expect.arrayContaining(["cowgirl", "edge_stroke", "nipple_play"]));
    expect(m.exclusive.some((b) => b.id === "cunnilingus" || b.id === "titjob")).toBe(false);
    const overlap = f.exclusive.filter((b) => m.exclusive.some((x) => x.id === b.id));
    expect(overlap).toEqual([]);
    // 另一性别的专属按钮直接不出现；本性别专属 + 通用 = 全部 - 对方专属
    const sexIds = sexButtons.map((b) => b.id);
    const maleOnly = ["cowgirl", "intercrural", "edge_start", "edge_stroke", "edge_hold", "edge_abort", "nipple_play", "ball_massage", "prostate_massage"];
    const femaleOnly = ["cunnilingus", "vaginal", "rape", "voluntary_sex", "titjob", "insert_dildo"];
    expect(new Set([...f.exclusive, ...f.shared].map((b) => b.id))).toEqual(new Set(sexIds.filter((id) => !maleOnly.includes(id))));
    expect(new Set([...m.exclusive, ...m.shared].map((b) => b.id))).toEqual(new Set(sexIds.filter((id) => !femaleOnly.includes(id))));
    expect(f.exclusive.length + f.shared.length).toBe(sexButtons.length - maleOnly.length);
    expect(m.exclusive.length + m.shared.length).toBe(sexButtons.length - sexIds.filter((id) => femaleOnly.includes(id)).length);
  });
});

describe("v3.103 真实前往 + 严格过滤（斯瑞纠正）", () => {
  it("parsePursueReply 解析模型给出的目的地 place", () => {
    const raw = JSON.stringify({ place: "城西废宅", verdict: "confirmed", narration: "你离开地牢，走到城西废宅。", gains: { items: [], money: 0, places: [] } });
    const out = parsePursueReply(raw);
    expect(out?.place).toBe("城西废宅");
  });
  it("parsePursueReply：没给 place 时降级为空串，由路由回退到口供牵涉地", () => {
    const raw = JSON.stringify({ verdict: "false", narration: "你动身去查，什么也没有找到，空手回来。", gains: {} });
    const out = parsePursueReply(raw);
    expect(out?.place).toBe("");
  });
  it("buildPursuePrompt 只裁定已抵达的现场，不重复移动", () => {
    const p = buildPursuePrompt({
      actor: "阮白", target: "苏婉", round: 3,
      clue: { id: "c1", topic: "藏着什么", claim: "城西有一座废宅，宅里藏着东西。", about: "城西废宅", reality: "verified", from: "苏婉", method: "press", round: 3, at: "2026-12-25T00:00:00.000Z", verdict: "unverified" },
      world: { place: "地牢", knownPlaces: ["地牢", "黑市"], items: [], townProps: [], wallet: "100 灵石" },
      profile: { name: "苏婉", identity: "落难世家女", brief: "识字", recent: [] },
    });
    expect(p.system).toContain("不再次移动");
    expect(p.system).toContain("\"place\"");
    expect(p.user).toContain("已抵达「地牢」");
  });
  it("路线：无论裁定如何都真实走过去（places 总是写回、current 改变）", () => {
    const src = readFileSync(new URL("../../app/api/game/world/dungeon/route.ts", import.meta.url), "utf8");
    expect(src).toContain("const walked = travelTo(places, destination, round);");
    expect(src).toContain("places: nextPlaces");
    expect(src).toContain("place: walked.to, placeFrom: walked.from");
    expect(src).toContain("const patch: Record<string, unknown> = { npcEvents: nextEvents, places: nextPlaces };");
  });
  it("面板：不能用的按钮直接不渲染（lockOf / 状态锁都过滤），而不是显示灰按钮", () => {
    const src = readFileSync(new URL("../../components/game/saga/DungeonPanel.tsx", import.meta.url), "utf8");
    expect(src).toContain("if (lockOf(b.id)) return false;");
    expect(src).toContain("return actionReadiness(b.id, st, coachOpts).status !== \"locked\";");
    expect(src).toContain("visible.map((b) => {");
    expect(src).not.toContain("g.buttons.map((b) => {");
    expect(src).toContain("独自前往");
    expect(src).toContain("结伴前往");
    expect(src).toContain("寻找");
  });
});
