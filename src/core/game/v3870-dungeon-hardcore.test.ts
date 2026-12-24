import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { applyDungeonAction, buildSelfDungeonView } from "./dungeon";
import { emptyConsequenceState } from "./consequence-state";
import { sanitizeGameNarrative } from "./game-prompts";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("v3.87.0 · 硬核暗牢、妆阁瘦身与旁白泄露清洗", () => {
  it("本人自调教：无需先囚禁，可摆姿/上束缚/留痕/亲密，禁对己强制双修与杀死，且不记越界风声", () => {
    const me = "阮白";
    const sheets: Record<string, any> = {
      [me]: {
        name: me,
        gender: "female",
        attire: { worn: {}, off: {}, insertables: [], pose: "stand", restraints: [], marks: [] },
      },
    };
    const cons = emptyConsequenceState();
    const selfView = buildSelfDungeonView(me, sheets[me], cons.dungeon);
    expect(selfView).not.toBeNull();
    expect(selfView?.isSelf).toBe(true);
    expect(selfView?.name).toBe(me);

    const rPose = applyDungeonAction(cons, sheets, {
      actor: me,
      name: me,
      act: "pose",
      pose: "kneel",
      round: 3,
      at: "2026-12-24T12:00:00Z",
    });
    expect(rPose.ok).toBe(true);
    expect(rPose.attire?.pose).toBe("kneel");

    const rRest = applyDungeonAction(rPose.consequences, rPose.sheets, {
      actor: me,
      name: me,
      act: "restraint",
      restraint: "spreader",
      round: 3,
      at: "2026-12-24T12:01:00Z",
    });
    expect(rRest.ok).toBe(true);
    expect(rRest.attire?.restraints).toContain("spreader");

    const rWhip = applyDungeonAction(rRest.consequences, rRest.sheets, {
      actor: me,
      name: me,
      act: "whip",
      round: 3,
      at: "2026-12-24T12:02:00Z",
    });
    expect(rWhip.ok).toBe(true);
    expect(rWhip.transgressionAdded).toBe(false);
    expect((rWhip.attire?.marks || []).some((m) => m.label.includes("鞭"))).toBe(true);

    const rKill = applyDungeonAction(rWhip.consequences, rWhip.sheets, {
      actor: me,
      name: me,
      act: "kill",
      confirm: true,
      round: 3,
      at: "2026-12-24T12:03:00Z",
    });
    expect(rKill.ok).toBe(false);

    const rDual = applyDungeonAction(rWhip.consequences, rWhip.sheets, {
      actor: me,
      name: me,
      act: "dual",
      round: 3,
      at: "2026-12-24T12:04:00Z",
    });
    expect(rDual.ok).toBe(false);
  });

  it("他人未囚禁被拒且给出语义门槛提示；受囚者支持硬核留痕（鞭打/滴蜡/掌责）与亲密欢好", () => {
    const me = "阮白";
    const her = "青鸾";
    const sheets: Record<string, any> = {
      [her]: {
        name: her,
        gender: "female",
        relationState: {
          axes: { affection: 20, trust: 10, desire: 30, fear: 50 },
          imprisoned: false,
          persuaded: false,
          pressure: 0,
          dead: false,
          history: [],
          chat: [],
          updatedAt: "2026-12-24T12:00:00Z",
        },
        attire: { worn: {}, off: {}, insertables: [], pose: "stand", restraints: [], marks: [] },
      },
    };
    const rRefuse = applyDungeonAction(emptyConsequenceState(), sheets, {
      actor: me,
      name: her,
      act: "whip",
      round: 3,
      at: "2026-12-24T12:00:00Z",
    });
    expect(rRefuse.ok).toBe(false);
    expect(rRefuse.error).toContain("战胜");
    expect(rRefuse.error).toContain("诱骗");

    sheets[her].relationState.imprisoned = true;
    const rWax = applyDungeonAction(emptyConsequenceState(), sheets, {
      actor: me,
      name: her,
      act: "wax",
      round: 3,
      at: "2026-12-24T12:05:00Z",
    });
    expect(rWax.ok).toBe(true);
    expect(rWax.transgressionAdded).toBe(true);
    expect((rWax.attire?.marks || []).some((m) => m.label.includes("蜡"))).toBe(true);

    const rIntimate = applyDungeonAction(rWax.consequences, rWax.sheets, {
      actor: me,
      name: her,
      act: "intimate",
      round: 3,
      at: "2026-12-24T12:06:00Z",
    });
    expect(rIntimate.ok).toBe(true);
    expect(rIntimate.transgressionAdded).toBe(true);
  });

  it("前端接线与样式隔离：v3.89 确定性调教台与右侧 3D；CSS 隔离 .dg-hardcore；3D 隐藏展位并剥离男偶 scale 轨", () => {
    const dg = read("src/components/game/saga/DungeonPanel.tsx");
    expect(dg).toContain("dg-panel dg-hardcore");
    expect(dg).toContain('stage="dungeon"');
    expect(dg).toContain("hideControls");
    expect(dg).toContain("TRAINING_BUTTONS");
    expect(dg).toContain("战胜她掳走");
    expect(dg).toContain("诱骗入局并关押");

    const css = read("src/styles/dungeon-hardcore.css");
    expect(css).toContain(".dg-panel.dg-hardcore");
    expect(css).toContain("z-index: 1850;");

    const d3 = read("src/components/game/saga/Doll3D.tsx");
    expect(d3).toContain("if (isPink && showcase && !isDungeon)");
    expect(d3).toContain("restraint.gear");
    expect(d3).toContain('!t.name.endsWith(".scale")');

    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).toContain("<TownSandbox");
    expect(page).toContain("<DungeonPanel");
    // v3.96 起右侧书口与正文统一改称「坊市」；暗牢入口经坊市面板打开
    expect(page).toContain("<small>坊市</small>");
  });

  it("sanitizeGameNarrative：彻底剔除误漏入正文的回执/未在场自检旁白", () => {
    const leaked = "（说明：青鸾 本轮未在场，不写关系回执。删去上段，保持省略。） 柴房后头没有路，只有一条窄径。";
    expect(sanitizeGameNarrative(leaked)).toBe("柴房后头没有路，只有一条窄径。");

    const leakedLine = "说明：本拍无人变化，不写关系回执，整段省略。\n她推开门走了出去。";
    expect(sanitizeGameNarrative(leakedLine)).toBe("她推开门走了出去。");

    // 正常人物对话或括号描写不应被误删
    const normal = "（她低头整理袖口，半晌没说话。）柴房后头没有路。";
    expect(sanitizeGameNarrative(normal)).toBe(normal);
  });
});
