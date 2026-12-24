import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { applyTrainingButton, calcWorkOutput, normalizeTrainingState, punishThresholdOf } from "./training-buttons";
import { DEFAULT_TOWN_NPCS } from "./town-npc";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("v3.89.0 · 确定性调教层、商店重构与 3D 反应同步", () => {
  it("惩罚敏感阈值：强度 < 阈值无效反降 Fear 且娇惯+2；鞭刑阈值 0 必有效；重鞭连 3 次触发麻木", () => {
    const base = normalizeTrainingState({ fear: 50, pride: 60, spoiling: 5 });
    expect(punishThresholdOf(base)).toBeGreaterThan(15);

    const low = applyTrainingButton({ state: base, buttonId: "scold", actor: "阮白", target: "青鸾", round: 1 });
    expect(low.ok).toBe(true);
    expect(low.state.fear).toBe(48);
    expect(low.state.spoiling).toBe(7);

    const flog = applyTrainingButton({ state: base, buttonId: "flog", actor: "阮白", target: "青鸾", round: 1 });
    expect(flog.ok).toBe(true);
    expect(flog.state.fear).toBeGreaterThan(50);
    expect(flog.markLabel).toBe("鞭痕");

    // 缺少黑市皮鞭时拦截重鞭
    const needWhip = applyTrainingButton({ state: base, buttonId: "heavy_flog", actor: "阮白", target: "青鸾", round: 1, ownedItems: [] });
    expect(needWhip.ok).toBe(false);

    // 有皮鞭连续 3 次重鞭触发麻木
    let s = base;
    for (let i = 0; i < 3; i++) {
      const r = applyTrainingButton({ state: s, buttonId: "heavy_flog", actor: "阮白", target: "青鸾", round: 1 + i, ownedItems: ["皮鞭"] });
      expect(r.ok).toBe(true);
      s = r.state;
    }
    expect(s.numb).toBe(true);
    expect(calcWorkOutput(s).amount).toBe(0);
  });

  it("情境违约与质变：高潮瞬间触发「禁止高潮」；前置羞辱链推动露出癖质变 active；烙印解锁出售", () => {
    const st = normalizeTrainingState({ rules: ["no_orgasm", "hygiene", "no_masturbation"], pride: 30, dependency: 30, skills: { humiliation: 40, exhibitionism: 50 } });
    const sex = applyTrainingButton({ state: st, buttonId: "cunnilingus", actor: "阮白", target: "青鸾", round: 2 });
    expect(sex.ok).toBe(true);
    expect(sex.climax).toBe(true);
    expect(sex.pulse).toBe("climax");
    expect(sex.ruleBreach).toContain("禁止高潮");

    const exh = applyTrainingButton({ state: st, buttonId: "exh_train", actor: "阮白", target: "青鸾", round: 3 });
    expect(exh.ok).toBe(true);
    expect(exh.state.exhibitionism).toBe("active");
    expect(exh.publicEvent).toBeTruthy();

    const br = applyTrainingButton({ state: exh.state, buttonId: "brand", actor: "阮白", target: "青鸾", round: 4 });
    expect(br.ok).toBe(true);
    expect(br.state.branded).toBe(true);
    expect(br.markLabel).toBe("烙印");
  });

  it("陆九爷替换无面郎；沙盒商店已接入 TownSandbox；Doll3D 支持高潮/受击/惊颤同步", () => {
    expect(DEFAULT_TOWN_NPCS.some((n) => n.name === "陆九爷")).toBe(true);
    expect(DEFAULT_TOWN_NPCS.some((n) => n.name === "无面郎")).toBe(false);

    const ts = read("src/components/game/saga/TownSandbox.tsx");
    expect(ts).toContain("<TownMarketDrawer");
    expect(ts).not.toContain("<MerchantPanel");
    expect(ts).not.toContain("无面郎");

    const d3 = read("src/components/game/saga/Doll3D.tsx");
    expect(d3).toContain("reactionPulse");
    expect(d3).toContain('pr.kind === "climax"');
    expect(d3).toContain('pr.kind === "hit"');

    const mk = read("src/app/api/game/world/town-market/route.ts");
    expect(mk).toContain("shop_sell");
    expect(mk).toContain("st.branded");
  });
});
