import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { TRAINING_BUTTONS, applyTrainingButton, normalizeTrainingState } from "./training-buttons";
import { EXTRA_TRAINING_BUTTONS, applyExtraTrainingButton } from "./training-fixed-extra";
import { normalizeAttire } from "./attire";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("v3.90.0 · 确定性调教补充：肛交变体/自慰/体内物与记忆", () => {
  it("补充按钮已并入统一按钮表，且全部为固定声明（含肛交变体与体内物）", () => {
    const ids = TRAINING_BUTTONS.map((b) => b.id);
    for (const id of ["anal", "handjob", "titjob", "rimming", "anal_fisting", "rape_anal", "self_masturbation", "insert_plug", "insert_dildo", "remove_insertable"]) {
      expect(ids).toContain(id);
    }
    expect(EXTRA_TRAINING_BUTTONS.every((b) => b.tab === "sex" || b.tab === "spec")).toBe(true);
    expect(read("src/core/game/training-fixed-extra.ts")).not.toContain("completeText");
    expect(read("src/core/game/training-fixed-extra.ts")).not.toContain("fetch(");
  });

  it("肛拳交有硬前提：驯服/肛交熟练不够时拒绝且不改状态；够了才固定结算", () => {
    const low = normalizeTrainingState({ taming: 10, skills: { anal: 5 } });
    const refused = applyExtraTrainingButton({ state: low, buttonId: "anal_fisting", actor: "阮白", target: "青鸾", round: 3 });
    expect(refused.ok).toBe(false);
    expect(refused.error).toContain("前提不足");
    expect(refused.state).toBe(low);

    const high = normalizeTrainingState({ taming: 40, skills: { anal: 30 }, pride: 60, stamina: 80 });
    const done = applyTrainingButton({ state: high, buttonId: "anal_fisting", actor: "阮白", target: "青鸾", round: 3 });
    expect(done.ok).toBe(true);
    expect(done.climax).toBe(true);
    expect(done.fixedReply.length).toBeGreaterThan(10);
    expect(done.deltas.join("|")).toContain("肛交");
    expect(done.state.skills.anal).toBeGreaterThan(30);
  });

  it("肛交、舔肛、强迫肛交直接确定性结算，不依赖 LLM", () => {
    const base = normalizeTrainingState({ taming: 25, skills: { anal: 20 } });
    for (const id of ["anal", "rimming", "rape_anal", "handjob", "titjob"]) {
      const r = applyTrainingButton({ state: base, buttonId: id, actor: "阮白", target: "青鸾", round: 4 });
      expect(r.ok, id).toBe(true);
      expect(r.fixedReply.length, id).toBeGreaterThan(4);
    }
  });

  it("塞入/取出返回可落库的 attire 变更：玉塞后穴、假阳具前穴，取出清空", () => {
    const base = normalizeTrainingState({ taming: 30 });
    const rear = applyTrainingButton({ state: base, buttonId: "insert_plug", actor: "阮白", target: "青鸾", round: 5 });
    expect(rear.ok).toBe(true);
    expect(rear.insertablePatch).toEqual([{ name: "玉塞", where: "rear" }]);
    const front = applyTrainingButton({ state: base, buttonId: "insert_dildo", actor: "阮白", target: "青鸾", round: 5 });
    expect(front.insertablePatch).toEqual([{ name: "假阳具", where: "front" }]);
    const out = applyTrainingButton({ state: base, buttonId: "remove_insertable", actor: "阮白", target: "青鸾", round: 5 });
    expect(out.removeInsertables).toBe(true);
    // 同一张人物卡的 attire 结构能接收并持续保存
    const att = normalizeAttire({ worn: {}, off: {}, insertables: [{ name: "玉塞", where: "rear", at: 1 }] });
    expect(att.insertables[0]).toMatchObject({ name: "玉塞", where: "rear" });
  });

  it("自慰会对照「不许自慰」规则当场判定违约；规则关闭时走正向结算", () => {
    const withRule = normalizeTrainingState({ rules: ["no_masturbation"], taming: 30, skills: {} });
    const breach = applyExtraTrainingButton({ state: withRule, buttonId: "self_masturbation", actor: "阮白", target: "青鸾", round: 6 });
    expect(breach.ok).toBe(true);
    expect(breach.ruleBreach).toContain("不许自慰");
    expect(breach.state.taming).toBeLessThan(30);

    const noRule = normalizeTrainingState({ rules: ["hygiene"], taming: 30, mood: 50, skills: {} });
    const ok = applyExtraTrainingButton({ state: noRule, buttonId: "self_masturbation", actor: "阮白", target: "青鸾", round: 6 });
    expect(ok.ok).toBe(true);
    expect(ok.ruleBreach).toBeUndefined();
    expect(ok.state.mood).toBeGreaterThan(50);
  });

  it("路由把 insertablePatch/removeInsertables 写回同一份 attire.insertables（跨此身/正文/推演）", () => {
    const route = read("src/app/api/game/world/dungeon/route.ts");
    expect(route).toContain("res.insertablePatch");
    expect(route).toContain("res.removeInsertables");
    expect(route).toContain("nextAttire = { ...nextAttire, insertables");
  });
});
