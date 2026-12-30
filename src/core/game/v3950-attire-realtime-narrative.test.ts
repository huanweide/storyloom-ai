import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { applyAttirePatch, hasRestraintReleaseCue, inferNarrativeAttirePatch } from "./world-status";
import { defaultAttire, type AttireRestraint } from "./attire";

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");
const bound = (...rs: AttireRestraint[]) => ({ ...defaultAttire(), restraints: rs });

describe("v3.95.0 · 此刻状态实时跟随正文（解除束缚的叙述对账）", () => {
  it("真机原句：口球早已取下、分腿器也卸了 → 只解除说出来的那几样；没提到的眼罩/项圈保留，痕迹不动", () => {
    const line =
      "暗牢里的灯焰矮了一截，厉七娘把灯盏往石壁的凹处一搁，光就斜斜地扫过阮白半张脸。她口里那枚口球早已取下，分腿器也卸了，腿根还留着两道被铁箍勒出的红痕，人却坐得直，只把下颌微微收着。";
    const a = { ...bound("gag", "blindfold", "collar", "spreader"), marks: [{ label: "勒痕", at: 1 }] };
    const p = inferNarrativeAttirePatch(line, a);
    expect(p).toEqual({ removeRestraint: ["gag", "spreader"] });
    const next = applyAttirePatch(a, p);
    expect(next.restraints).toEqual(["blindfold", "collar"]);
    expect((next.marks || []).map((m) => m.label)).toEqual(["勒痕"]);
  });

  it("否定句 / 劝哄假设未然 / 别人解自己的东西 一律不误删；原样含着也不算解除", () => {
    const a = bound("gag", "blindfold");
    for (const s of [
      "她仍含着一枚口球，没有取下。",
      "他劝她解开口球，她不肯。",
      "要是她取下口球就好了。",
      "青鸾取下自己的眼罩，看了她一眼。",
      "阮白乖乖含着口球，一动不动。",
    ]) {
      expect(inferNarrativeAttirePatch(s, a), s).toBeNull();
    }
  });

  it("别的束缚被解也不牵连：只写了取下口球 → 眼罩项圈保留；没束缚或空文返回 null；戴上不归它管", () => {
    const a = bound("gag", "blindfold", "collar");
    expect(inferNarrativeAttirePatch("她终于把口球取了下来，长出一口气。", a)).toEqual({ removeRestraint: ["gag"] });
    expect(inferNarrativeAttirePatch("他伸手替她解开了项圈，却仍蒙着她的眼。", a)).toEqual({ removeRestraint: ["collar"] });
    expect(inferNarrativeAttirePatch("", a)).toBeNull();
    expect(inferNarrativeAttirePatch("取下了口球", defaultAttire())).toBeNull();
    expect(inferNarrativeAttirePatch("她给他戴上口球，蒙住眼。", a)).toBeNull();
    expect(hasRestraintReleaseCue("她口里那枚口球早已取下")).toBe(true);
    expect(hasRestraintReleaseCue("她乖乖含着口球")).toBe(false);
  });

  it("动宾句要看是谁的动作：旁人「青鸾取下项圈」不算主角的；主角自己取的、物件在前的主题句照常算", () => {
    expect(inferNarrativeAttirePatch("青鸾取下项圈，看了她一眼。", bound("collar"), "阮白")).toBeNull();
    expect(inferNarrativeAttirePatch("阮白取下项圈，放到桌上。", bound("collar"), "阮白")).toEqual({ removeRestraint: ["collar"] });
    expect(inferNarrativeAttirePatch("她取下项圈放到桌上。", bound("collar"), "阮白")).toEqual({ removeRestraint: ["collar"] });
    expect(inferNarrativeAttirePatch("口球早已取下，分腿器也卸了。", bound("gag", "spreader"), "阮白")).toEqual({
      removeRestraint: ["gag", "spreader"],
    });
  });

  it("接线：推演与开篇两条路都会剥 <world_patch>、用叙述兜底写回主角人物卡；无变化不写库", () => {
    const eng = read("src/core/game/game-engine.ts");
    expect(eng).toContain("hasRestraintReleaseCue(parsed.narrative)");
    expect(eng).toContain("inferNarrativeAttirePatch(narrative, nextMe.attire ?? base.attire, actorName)");
    // 2026-12-26：v3.95.0+P2 起写回统一经 commitWorldOutcomePatch（内部对主角调 applyWorldPatchToSheet，另结算世界后果），
    // 引擎不再原地调 applyWorldPatchToSheet(latestSheets[meForPatch], …)。
    expect(eng).toContain("await commitWorldOutcomePatch({");
    expect(eng).toContain("patch: mainWorldPatch,");
    expect(eng).toContain("patch: openingWorldPatch,");
    expect(eng.indexOf("const { cleanText: rawWithoutWorldPatch, patch: mainWorldPatch } = extractWorldPatch(fullResponse);"))
      .toBeLessThan(eng.indexOf("patch: mainWorldPatch,"));
    expect(eng.indexOf("const { cleanText: openingCleanText, patch: openingWorldPatch } = extractWorldPatch(fullResponse);"))
      .toBeLessThan(eng.indexOf("patch: openingWorldPatch,"));
    expect(eng).toContain("const selfRes = applyWorldPatchToSheet(nextSheets[playerName], patch, narrative, playerName);");
    expect(eng).toContain("if (selfRes.changed) {");
    expect(eng).toContain("extractWorldPatch(fullResponse)");
    expect(eng).toContain("openingWorldPatch");
    // 2026-12-26：无变化不写库现在在 commitWorldOutcomePatch 里用 anyChanged 汇总判定（selfRes.changed 才替换人物卡；都没变就直接返回 nextSheets，不写 sheets）
    expect(eng).toContain("if (!anyChanged) return { result: nextSheets };");
    expect(eng).not.toContain("if (!res.changed) return { result: false };");
    // 兜底只补 removeRestraint，绝不通过叙述兜底加束缚/写痕迹
    const ws = read("src/core/game/world-status.ts");
    const fn = ws.slice(ws.indexOf("export function inferNarrativeAttirePatch"), ws.indexOf("const VALID_SLOTS"));
    expect(fn).toContain("return { removeRestraint: Array.from(drop) }");
    expect(fn).not.toContain("addRestraint");
    expect(fn).not.toContain("clearAllRestraints");
  });
});
