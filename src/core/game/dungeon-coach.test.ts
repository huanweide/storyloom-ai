import { describe, expect, it } from "vitest";
import { normalizeTrainingState, type RuleId, type TrainingState } from "./training-buttons";
import {
  actionReadiness, dungeonMilestones, dungeonWarnings, skillsWithGrades, suggestNextAction, watchLevel,
} from "./dungeon-coach";

const base = (): TrainingState => normalizeTrainingState(undefined, { fear: 20, affection: 20, trust: 20 });
const calm = (): TrainingState => ({
  ...base(), hygiene: 80, stamina: 80, mood: 70,
  rules: ["ask_permission", "use_honorific", "face_corner"] as unknown as RuleId[],
});

describe("dungeon-coach · 按钮可执行性", () => {
  it("道具门槛与必中判定", () => {
    const st = calm();
    expect(actionReadiness("heavy_flog", { ...st }).status).toBe("locked");
    expect(actionReadiness("heavy_flog", { ...st }, { ownedProps: ["皮鞭"] }).status).toBe("ready");
    const flog = actionReadiness("flog", { ...st });
    expect(flog.status).toBe("ready");
    expect(flog.label).toContain("必中");
  });

  it("惩罚按敏感阈值提示无效 / 有效", () => {
    const st = { ...calm(), fear: 20, pride: 20 };
    // punishThresholdOf = max(15, round(fear*0.65 + pride*0.25)) = 18
    const scoldLow = actionReadiness("scold", st);
    expect(scoldLow.status).toBe("warn");
    expect(scoldLow.label).toContain("会无效");
    const scoldHigh = actionReadiness("scold", { ...st, fear: 10, pride: 10 });
    expect(scoldHigh.status).toBe("ready");
    expect(scoldHigh.label).toContain("有效");
  });

  it("自愿性交、肛拳交、鼓励与训诫的硬门槛", () => {
    const st = { ...calm(), dependency: 10, taming: 10, skills: { anal: 0 }, lastEncourageRound: 3, chastiseLeft: 0, spoiling: 5 };
    expect(actionReadiness("voluntary_sex", st).status).toBe("locked");
    expect(actionReadiness("voluntary_sex", { ...st, dependency: 30 }).status).toBe("ready");
    expect(actionReadiness("anal_fisting", st).status).toBe("locked");
    expect(actionReadiness("anal_fisting", { ...st, taming: 40, skills: { anal: 15 } }).status).toBe("ready");
    expect(actionReadiness("encourage", st, { round: 3 }).status).toBe("done");
    expect(actionReadiness("encourage", st, { round: 4 }).status).toBe("ready");
    expect(actionReadiness("chastise", st).status).toBe("locked");
    expect(actionReadiness("chastise", { ...st, spoiling: 30, chastiseLeft: 2 }).status).toBe("ready");
  });

  it("露出质变进度、规则违约与体内物状态", () => {
    const st = { ...calm(), exhibitionism: "budding" as const, pride: 30, dependency: 25, skills: { humiliation: 30, exhibitionism: 70 } };
    const rd = actionReadiness("exh_train", st);
    expect(rd.status).toBe("ready");
    expect(rd.label).toContain("质变");
    expect(actionReadiness("exh_train", { ...st, exhibitionism: "active" }).status).toBe("done");
    const lowHum = actionReadiness("exh_train", { ...st, pride: 50, skills: { humiliation: 5, exhibitionism: 40 }, exhibitionism: "none" as const });
    expect(lowHum.status).toBe("warn");
    expect(lowHum.label).toContain("羞辱<25");
    expect(actionReadiness("self_masturbation", st).status).toBe("ready");
    expect(actionReadiness("self_masturbation", { ...st, rules: ["no_masturbation"] }).status).toBe("warn");
    expect(actionReadiness("remove_insertable", st).status).toBe("locked");
    expect(actionReadiness("insert_plug", st, { insertables: [{ name: "玉塞", where: "rear" }] }).status).toBe("done");
    expect(actionReadiness("remove_insertable", st, { insertables: [{ name: "玉塞", where: "rear" }] }).status).toBe("ready");
  });
});

describe("dungeon-coach · 提醒、建议与阶段目标", () => {
  it("状态提醒与关注等级", () => {
    const st = { ...calm(), hygiene: 20, despair: 70, mood: 20 };
    const w = dungeonWarnings(st);
    expect(w.some((x) => x.tone === "danger" && x.text.includes("绝望"))).toBe(true);
    expect(w.some((x) => x.tone === "warn" && x.text.includes("卫生"))).toBe(true);
    expect(watchLevel(st)).toBe("danger");
    expect(watchLevel(calm())).toBe("calm");
    const noRules = dungeonWarnings({ ...calm(), rules: [] });
    expect(noRules.some((x) => x.text.includes("规则不足 3 条"))).toBe(true);
  });

  it("下一步建议随状态变化且动作可执行", () => {
    expect(suggestNextAction({ ...calm(), hygiene: 20 }).actionId).toBe("bath");
    expect(suggestNextAction({ ...calm(), despair: 70, dependency: 10 }).actionId).toBe("gift_sweet");
    expect(suggestNextAction({ ...calm(), despair: 70, dependency: 30 }).actionId).toBe("voluntary_sex");
    expect(suggestNextAction({ ...calm(), rules: ["ask_permission"] as unknown as RuleId[] }).tab).toBe("rules");
    const budding = suggestNextAction({ ...calm(), exhibitionism: "budding", skills: { humiliation: 30, exhibitionism: 30 } });
    expect(budding.actionId).toBe("exh_train");
    const readyExh = suggestNextAction({ ...calm(), exhibitionism: "budding", pride: 30, dependency: 25, skills: { humiliation: 30, exhibitionism: 70 } });
    expect(readyExh.actionId).toBe("exh_train");
    expect(readyExh.detail).toContain("质变");
    for (const s of [budding, readyExh]) {
      expect(actionReadiness(s.actionId!, { ...calm(), exhibitionism: "budding", pride: 30, dependency: 25, skills: { humiliation: 30, exhibitionism: 70 } }).status).not.toBe("locked");
    }
  });

  it("阶段目标与技能等级显示", () => {
    const st = { ...calm(), taming: 40, rules: ["ask_permission", "use_honorific"] as unknown as RuleId[], skills: { anal: 20 } };
    const ms = dungeonMilestones(st);
    expect(ms.find((m) => m.id === "anal_unlock")?.done).toBe(true);
    expect(ms.find((m) => m.id === "rule_balance")?.done).toBe(false);
      expect(dungeonMilestones({ ...st, rules: ["ask_permission", "use_honorific", "face_corner"] as unknown as RuleId[] }).find((m) => m.id === "rule_balance")?.done).toBe(true);
    expect(ms.find((m) => m.id === "branded")?.done).toBe(false);
    const grades = skillsWithGrades(st);
    expect(grades.find((g) => g.key === "anal")?.grade).toBe("D-");
  });
});
