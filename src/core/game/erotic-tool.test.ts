import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  isEroticTool,
  EROTIC_DROP_CHANCE,
  EROTIC_DROP_POOL,
  blackMarketEroticDrop,
} from "./erotic-tool";
import { attireStatusChips } from "./attire-status";

describe("情趣器具收口 · 单一真源", () => {
  it("认定的情趣器具名命中，普通衣着与物件不误伤", () => {
    for (const name of ["假阳具", "自慰棒", "紫晶水滴肛塞", "黑钻金属肛塞", "羊脂玉塞", "黑曜渐变拉珠", "温润玉雕假阳具", "玉塞"]) {
      expect(isEroticTool(name), name).toBe(true);
    }
    for (const name of ["玄青劲装", "聚气丹", "羊脂玉簪", "小珠", "软皮口球", "朱红缚绳", ""]) {
      expect(isEroticTool(name), name).toBe(false);
    }
  });

  it("黑市刷新池非空且每件都是情趣器具，默认小概率", () => {
    expect(EROTIC_DROP_POOL.length).toBeGreaterThan(0);
    for (const g of EROTIC_DROP_POOL) expect(isEroticTool(g.name)).toBe(true);
    expect(EROTIC_DROP_CHANCE).toBeGreaterThan(0);
    expect(EROTIC_DROP_CHANCE).toBeLessThanOrEqual(0.25);
  });

  it("刷新确定性：同一 session+round 结果稳定", () => {
    const a = blackMarketEroticDrop({ sessionId: "s1", round: 7 });
    const b = blackMarketEroticDrop({ sessionId: "s1", round: 7 });
    expect(a).toEqual(b);
  });

  it("小概率可控：chance=0 永不刷出，chance=1 必刷出且来自池子", () => {
    expect(blackMarketEroticDrop({ sessionId: "s1", round: 1, chance: 0 })).toBeNull();
    const hit = blackMarketEroticDrop({ sessionId: "s1", round: 1, chance: 1 });
    expect(hit).not.toBeNull();
    expect(EROTIC_DROP_POOL.some((g) => g.name === hit!.name)).toBe(true);
  });

  it("跨多轮抽样：默认概率下刷出比例明显低于一半（真·小概率）", () => {
    let hits = 0;
    for (let round = 1; round <= 400; round++) {
      if (blackMarketEroticDrop({ sessionId: "sample", round })) hits++;
    }
    expect(hits).toBeGreaterThan(0);
    expect(hits / 400).toBeLessThan(0.3);
  });
});

describe("此刻状态栏 · 情趣器具不直接挂标签", () => {
  it("情趣插入器具不出现在状态栏 chip，其余衣着/束缚/痕迹/伤照常", () => {
    const chips = attireStatusChips({
      worn: {}, off: {},
      insertables: [
        { name: "紫晶水滴肛塞", where: "rear", at: 1 },
        { name: "假阳具", where: "front", at: 2 },
      ],
      pose: "spread",
      restraints: ["suspension"],
      marks: [{ label: "掌印", at: 3 }],
      wounds: [{ id: "w1", part: "rightHand", partLabel: "右手", method: "砍下", kind: "sever", at: 4 }],
    });
    const texts = chips.map((c) => `${c.tag}·${c.label}`);
    expect(texts.some((t) => /紫晶水滴肛塞|假阳具/.test(t))).toBe(false);
    expect(chips.some((c) => c.kind === "insertable")).toBe(false);
    expect(texts).toContain("姿态·双腿大张");
    expect(texts).toContain("束缚·悬吊起来");
    expect(texts).toContain("痕迹·屁股掌印（轻）");
    expect(texts).toContain("伤·砍下 · 右手");
  });

  it("非情趣的体内物仍照常显示（不误伤正常状态）", () => {
    const chips = attireStatusChips({
      worn: {}, off: {}, insertables: [{ name: "小珠", where: "front", at: 1 }],
    });
    expect(chips.map((c) => `${c.tag}·${c.label}`)).toEqual(["体内·前穴 · 小珠"]);
  });
});

describe("情趣器具收口 · 接入守卫", () => {
  it("幽阁/黑市常驻货架不含情趣器具；黑市下发与小概率刷新已接入；快捷佩戴按钮已移除", () => {
    const root = process.cwd();
    const route = readFileSync(join(root, "src/app/api/game/world/town-market/route.ts"), "utf8");
    const drawer = readFileSync(join(root, "src/components/game/saga/TownMarketDrawer.tsx"), "utf8");
    const panel = readFileSync(join(root, "src/components/game/saga/AttirePanel.tsx"), "utf8");

    // 常量表段：EROTIC_GOODS / BLACK_GOODS 内不得出现情趣器具名
    const shelfSection = route.slice(route.indexOf("export const EROTIC_GOODS"), route.indexOf("function readBag"));
    for (const g of EROTIC_DROP_POOL) {
      expect(shelfSection.includes(`name: "${g.name}"`), `常驻货架仍含 ${g.name}`).toBe(false);
    }
    expect(route).toContain("blackMarketEroticDrop");
    expect(route).toContain("eroticDrop:");
    expect(drawer).toContain("eroticDrop:");
    expect(drawer).toContain("本轮偶得");
    expect(panel).toContain('aria-label="行囊器具"');
    expect(panel).not.toContain('aria-label="塞入体内的物品名"');
    expect(panel.includes('name: "紫晶水滴肛塞"')).toBe(false);
    expect(panel.includes('name: "假阳具"')).toBe(false);
  });
});
