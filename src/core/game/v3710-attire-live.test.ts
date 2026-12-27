import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { defaultAttire, wearItem, type AttireState } from "./attire";
import { optimisticAttire, suggestFullbody } from "./attire-live";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("v3.71.0 · 妆阁即时反馈（本地先动，回包再校准）", () => {
  it("换装乐观预演：第一次穿白袍就落到身上，不等服务端；不改原对象", () => {
    const before = defaultAttire();
    const snapshot = JSON.stringify(before);
    const next = optimisticAttire(before, { action: "wear", slot: "armor", name: "玄铁软甲" });
    expect(next).not.toBeNull();
    expect(next?.worn.armor?.name).toBe("玄铁软甲");
    expect(next?.worn.armor?.state).toBe("worn");
    expect(JSON.stringify(before)).toBe(snapshot);
    expect(before.worn.armor).toBeFalsy();
  });

  it("松/半褪/脱下与错参数", () => {
    const worn = wearItem(defaultAttire(), "outer", "素色外袍");
    const loose = optimisticAttire(worn, { action: "state", slot: "outer", state: "loose" });
    expect(loose?.worn.outer?.state).toBe("loose");
    const half = optimisticAttire(loose!, { action: "state", slot: "outer", state: "half" });
    expect(half?.worn.outer?.state).toBe("half");
    const off = optimisticAttire(half!, { action: "remove", slot: "outer" });
    expect(off?.worn.outer).toBeFalsy();
    expect(optimisticAttire(worn, { action: "state", slot: "outer", state: "torn" })).toBeNull();
    expect(optimisticAttire(worn, { action: "wear", slot: "not-a-slot", name: "x" })).toBeNull();
    expect(optimisticAttire(worn, { action: "settle" })).toBeNull();
  });

  it("体内物预演：塞入 / 取出", () => {
    const before = defaultAttire();
    expect(optimisticAttire(before,{action:"insert",name:"玉塞",where:"rear"})).toBeNull();
    for(const slot of ["bottom","underwear"] as const) if(before.worn[slot]) before.worn[slot]!.state="half";
    const in1 = optimisticAttire(before, { action: "insert", name: "玉塞", where: "rear" });
    expect(in1?.insertables.some((i) => i.name === "玉塞" && i.where === "rear")).toBe(true);
    const back = optimisticAttire(in1!, { action: "pullout", where: "rear", name: "玉塞" });
    expect(back?.insertables.some((i) => i.name === "玉塞")).toBe(false);
    expect(optimisticAttire(before, { action: "insert", name: "", where: "rear" })).toBeNull();
  });

  it("顺手建议：默认给三步；已有的不再推；最多三条", () => {
    const base = defaultAttire();
    const three = suggestFullbody(base);
    expect(three.length).toBe(3);
    expect(three[0].id).toBe("pose-kneel");
    expect(three[1].id).toBe("bind-wrist");
    const bound = { ...base, pose: "kneel", restraints: ["wrist"], marks: [{ label: "掌印" }] } as AttireState;
    const more = suggestFullbody(bound);
    expect(more.length).toBe(3);
    expect(more.map((s) => s.id)).not.toContain("pose-kneel");
    expect(more.map((s) => s.id)).not.toContain("bind-wrist");
    expect(more.map((s) => s.id)).not.toContain("spank");
  });

  it("面板接线：先乐观改本地、错/拒回滚、成功用权威值覆盖且不再整包重载", () => {
    const ui = read("src/components/game/saga/AttirePanel.tsx");
    expect(ui).toContain("const optimistic = before");
    expect(ui).toContain("applyAttireLocal(optimistic)");
    expect(ui).toContain("applyAttireLocal(before)");
    expect(ui).toContain("mergeAuthority(res)");
    expect(ui).toContain("const optimistic = before ? applyFullbody(before, def.id, fbText.trim()) : null");
    expect(ui).toContain("setData(null)");
    expect(ui).toContain("at-main");
    expect(ui).toContain("at-rail at-rail-top");
    expect(ui).toContain("at-rail at-rail-bottom");
    expect(ui).toContain("at-dollcol");
    expect(ui).toContain("at-console");
    // 2026-12-26：v3.104 互动页重构后妆阁职责收窄（只穿脱/器具/生图/换装推演），
    // 全身调教坞与暗牢直达入口已删——这两条改作封条，防止旧入口回流
    expect(ui).not.toContain("at-fullbody at-care");
    expect(ui).not.toContain("at-dungeon-link");
    expect(ui).toContain("衣柜职责纯净：只负责穿脱、器具佩戴、生图与换装推演，不设任何跨场景暗牢直达入口");
    expect(ui).toContain('data-console-tab={t.id}');
    // 2026-12-26：源码允许类型标注里出现 undefined；这里只钉「不把 undefined 当文本渲染进界面」
    expect(ui).not.toMatch(/>\s*undefined\s*</);
    expect(ui).not.toContain('"undefined"');
  });

  it("样式：全屏四列包围 + 窄槽位 + 动效克制", () => {
    const css = read("src/app/globals.css").replace(/\r\n/g, "\n");
    for (const k of [
      "v3.71.0 · 妆阁",
      ".di-panel.at-panel.at-wide{\n  --at-bg:#f5eee2",
      "position:fixed!important; inset:0!important; width:100vw!important; height:100vh!important",
      "grid-template-columns:184px minmax(0,1fr) 184px 308px",
      ".at-panel.at-wide .at-doll{",
      "max-height:min(31vh,252px)",
      "@media (prefers-reduced-motion:reduce)",
      "@keyframes at-bubble-in{from{opacity:0;transform:translateY(4px)}",
    ]) expect(css).toContain(k);
  });
});
