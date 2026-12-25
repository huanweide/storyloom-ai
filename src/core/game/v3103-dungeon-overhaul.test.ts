/**
 * v3.103.0 · 调教地牢界面重做 + 逼问拷打情报层 + 分室性别过滤 + 足/手接触动画 回归
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  INTERROGATION_METHODS, INTEL_KINDS, INTEL_TEMPLATES,
  applyInterrogation, defaultInterrogationState, interrogationSummary, interrogationWill,
  normalizeInterrogationState, verifyInterrogationClue,
} from "./dungeon-interrogation";
import { normalizeTrainingState, type TrainingState } from "./training-buttons";

const fresh = (over: Record<string, unknown> = {}): TrainingState => normalizeTrainingState({
  resistance: 55, pride: 58, fear: 25, taming: 8, dependency: 20, mood: 50, stamina: 80, hygiene: 65, ...over,
});

describe("v3.103 逼问 · 拷打情报层（纯函数）", () => {
  it("normalize 缺省即空线索簿，坏数据被清洗", () => {
    expect(fresh().interrogation).toEqual(defaultInterrogationState());
    const dirty = normalizeInterrogationState({ clues: [{ id: "x", kind: "nope", label: "a", detail: "b", truth: "true", method: "press" }], asked: -3 });
    expect(dirty.clues).toEqual([]);
    expect(dirty.asked).toBeGreaterThanOrEqual(0);
  });

  it("施压逼问初始撬不开嘴；拷打逼供一定开口但有生命体力代价", () => {
    const st = fresh();
    expect(interrogationWill(st, "press")).toBeLessThan(10);
    const refused = applyInterrogation({ state: st, target: "阿青", round: 3, seq: 1, method: "press", at: "2026-12-25T00:00:00.000Z" });
    expect(refused.ok).toBe(true);
    expect(refused.refused).toBe(true);
    expect(refused.clue).toBeUndefined();
    expect(refused.deltas.join("|")).toContain("畏惧 +3");
    expect(refused.state.interrogation?.asked).toBe(1);
    expect(refused.state.interrogation?.clues.length).toBe(0);

    const tortured = applyInterrogation({ state: st, target: "阿青", round: 3, seq: 1, method: "torture", at: "2026-12-25T00:00:00.000Z" });
    expect(tortured.ok).toBe(true);
    expect(tortured.refused).toBe(false);
    expect(tortured.clue).toBeDefined();
    expect(tortured.state.health).toBe(st.health - 6);
    expect(tortured.state.stamina).toBe(st.stamina - 8);
    expect(tortured.pulse).toBe("hit");
    expect(tortured.deltas.join("|")).toContain("生命 -6");
    expect(tortured.deltas.join("|")).toContain("痛感 +8");
  });

  it("昏倒或生命见底时不能拷打；自己逼问自己的拦截在路由层", () => {
    const st = fresh();
    expect(applyInterrogation({ state: { ...st, fainted: true }, target: "阿青", round: 1, seq: 1, method: "press" }).ok).toBe(false);
    const low = fresh({ health: 22 });
    expect(applyInterrogation({ state: low, target: "阿青", round: 1, seq: 1, method: "torture" }).ok).toBe(false);
    expect(applyInterrogation({ state: low, target: "阿青", round: 1, seq: 1, method: "press" }).ok).toBe(true);
  });

  it("同一输入结果可复现；连续逼问线索累积、计数递增", () => {
    const st = fresh({ fear: 60, taming: 40, resistance: 25, pride: 30, health: 95 });
    const a = applyInterrogation({ state: st, target: "阿青", round: 5, seq: 2, method: "press" });
    const b = applyInterrogation({ state: st, target: "阿青", round: 5, seq: 2, method: "press" });
    expect(a.clue?.id).toBe(b.clue?.id);
    expect(a.clue?.truth).toBe(b.clue?.truth);
    expect(a.clue?.detail).toBe(b.clue?.detail);
    const c = applyInterrogation({ state: a.state, target: "阿青", round: 5, seq: 3, method: "trick" });
    expect(c.ok).toBe(true);
    expect(c.state.interrogation?.asked).toBe(2);
    expect(c.state.interrogation?.clues.length).toBeGreaterThanOrEqual(1);
  });

  it("多种子下真话 / 假话 / 埋伏都会出现，秘闻不设伏", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 80; i++) {
      const st = fresh({ fear: 25 + (i % 5) * 10, taming: 8 + (i % 4) * 12, resistance: 55 - (i % 6) * 6, health: 100 });
      const method = INTERROGATION_METHODS[i % INTERROGATION_METHODS.length]!.id;
      const r = applyInterrogation({ state: st, target: `囚${i % 7}`, round: 1 + (i % 3), seq: 1 + Math.floor(i / 9), method });
      if (r.clue) {
        seen.add(r.clue.truth);
        expect(INTEL_KINDS).toContain(r.clue.kind);
        expect(r.clue.verified).toBe(false);
        expect(INTEL_TEMPLATES[r.clue.kind]).toContainEqual({ label: r.clue.label, detail: r.clue.detail });
      }
    }
    expect(seen.has("true")).toBe(true);
    expect(seen.has("false")).toBe(true);
    expect(seen.has("trap")).toBe(true);
    // 秘闻指定种类：永不埋伏
    for (let i = 0; i < 30; i++) {
      const r = applyInterrogation({ state: fresh({ fear: 90, taming: 90, resistance: 5, pride: 10 }), target: `密${i}`, round: 2, seq: 1, method: "trick", kindHint: "secret" });
      if (r.clue) {
        expect(r.clue.kind).toBe("secret");
        expect(r.clue.truth).not.toBe("trap");
      }
    }
  });

  it("查证：属实得线索、空穴来风白跑、埋伏扣查探者生命体力且不可重复查", () => {
    const base = fresh();
    const mk = (truth: "true" | "false" | "trap") => ({
      ...base,
      interrogation: {
        clues: [{ id: "c1", kind: "location" as const, label: "废宅地窖暗门", detail: "西市废宅灶台后。", truth, verified: false, round: 1, at: "t", from: "阿青", method: "press" as const }],
        asked: 1, lastRound: 1,
      },
    });
    const t = verifyInterrogationClue(mk("true"), "c1");
    expect(t.ok).toBe(true);
    expect(t.outcome).toBe("true");
    expect(t.actorDamage).toBeUndefined();
    expect(t.clue?.verified).toBe(true);
    expect(t.state.interrogation?.clues[0]?.verified).toBe(true);
    expect(interrogationSummary(t.state)).toEqual({ total: 1, pending: 0, verified: 1, traps: 0 });
    expect(verifyInterrogationClue(t.state, "c1").ok).toBe(false);

    const f = verifyInterrogationClue(mk("false"), "c1");
    expect(f.ok).toBe(true);
    expect(f.actorDamage).toBeUndefined();
    expect(f.reply).toContain("空穴来风");

    const tr = verifyInterrogationClue(mk("trap"), "c1");
    expect(tr.ok).toBe(true);
    expect(tr.outcome).toBe("trap");
    expect(tr.actorDamage).toEqual({ health: 6, stamina: 6 });
    expect(tr.pulse).toBe("hit");
    expect(tr.reply).toContain("中了埋伏");
    expect(interrogationSummary(tr.state).traps).toBe(1);
    expect(verifyInterrogationClue(mk("true"), "missing").ok).toBe(false);
  });
});

describe("v3.103 接线：路由 / 面板 / 3D / 样式", () => {
  const root = process.cwd();
  const read = (p: string) => readFileSync(join(root, p), "utf8");
  const route = read("src/app/api/game/world/dungeon/route.ts");
  const panel = read("src/components/game/saga/DungeonPanel.tsx");
  const doll = read("src/components/game/saga/Doll3D.tsx");
  const css = read("src/styles/dungeon-redesign.css");

  it("路由接上 interrogate / verify_intel，且把目标 trainingState 落盘", () => {
    expect(route).toContain('action === "interrogate"');
    expect(route).toContain('action === "verify_intel"');
    expect(route).toContain("applyInterrogation({ state: curTraining, target: name");
    expect(route).toContain("verifyInterrogationClue(curTraining, clueId)");
    expect(route).toContain("自己逼问不了自己");
  });

  it("面板：重做类、分室性别过滤、审讯页、动作到接触动画的映射", () => {
    expect(panel).toContain("dg-panel dg-hardcore dg-redesign");
    expect(panel).toContain('aria-label="调教地牢"');
    expect(panel).toContain("genderFilter");
    expect(panel).toContain('data-gender={id}');
    expect(panel).toContain("女性只显示女性 · 男性只显示男性 · 自己只显示本人");
    expect(panel).toContain('["interrogate", "审讯 · 逼问"]');
    expect(panel).toContain("data-interrogate={m.id}");
    expect(panel).toContain("data-verify-clue={c.id}");
    expect(panel).toContain("payload.act === \"interrogate\"");
    expect(panel).not.toContain("暗牢");
    expect(panel).toContain('bid === "footjob" ? "foot"');
    expect(panel).toContain("contactMove={contact.kind}");
    expect(panel).toContain("penetrateMove={penetrate.kind}");
    expect(panel).toContain("penetrateKey={penetrate.key}");
  });

  it("Doll3D 用女偶 v3 真实玉足 / 右手部件做短时脉冲接触，并挂独立肉棒模块", () => {
    expect(doll).toContain("contactRig");
    expect(doll).toContain("realFoot");
    expect(doll).toContain("realHand");
    expect(doll).toContain("JadeFeet_SKIN");
    expect(doll).toContain("startLimbAssets");
    expect(doll).toContain("fx.insertPenetrate");
    expect(doll).not.toContain("contactFoot");
    expect(doll).not.toContain("contactHand");
    expect(doll).toContain("contactMove?:");
    expect(doll).toContain("penetrateMove?:");
    // 短时脉冲：超过时限即收起（不常驻）
    expect(doll).toContain('cm !== "none" && cAge < 1.6');
    expect(doll).toContain("pAge < 1.9");
    expect(doll).toContain("contactRig.position.copy(maleOrganGroup.position)");
    expect(doll).toContain("gearGroup.add(");
    expect(doll.slice(doll.indexOf("gearGroup.add("), doll.indexOf("gearGroup.add(") + 2500)).toContain("contactRig");
  });

  it("样式覆盖层含分室筛选 / 线索卡 / 接触提示", () => {
    expect(css).toContain(".dg-redesign .dg-gender-filter");
    expect(css).toContain(".dg-redesign .dg-intel-card");
    expect(css).toContain(".dg-redesign .dg-contact-pill");
    expect(css).not.toContain("a0c9a3a");
  });
});
