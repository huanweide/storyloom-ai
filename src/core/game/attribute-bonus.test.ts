/**
 * 五层属性接判定自测（2026-12-16）
 *
 * 关键底线：只在档案真写了对应内容时才给加成——不凭空造能力；
 * 而且封顶 +6，免得角色卡写满就无敌。survival 等层不参与判定。
 */
import { describe, it, expect } from "vitest";
import { attributeAdjustment } from "./attribute-bonus";

type Line = { label: string; value: string };
const layer = (key: string, lines: Line[]) => ({ key, lines });

describe("attributeAdjustment —— 把真实档案条目转成判定加成", () => {
  it("空档案、无层、无关行动 → 一律不加成", () => {
    expect(attributeAdjustment([], "拔剑迎敌")).toEqual([]);
    expect(attributeAdjustment([
      layer("agency", []), layer("craft", []),
    ], "拔剑迎敌")).toEqual([]);
    expect(attributeAdjustment([
      layer("craft", [{ label: "本事", value: "炼丹" }]),
    ], "拔剑迎敌")).toEqual([]);
  });

  it("只有 agency / craft 参与，survival 写满也不加成", () => {
    const adj = attributeAdjustment([
      layer("survival", [{ label: "体力", value: "100" }, { label: "精神", value: "100" }]),
      layer("stance", [{ label: "", value: "性情：胆大" }]),
    ], "拔剑迎敌");
    expect(adj).toEqual([]);
  });

  it("craft 命中行动关键词才 +4（剑法对战斗、轻功对潜行）", () => {
    const fight = attributeAdjustment([
      layer("craft", [{ label: "本事", value: "剑法：流云十三式" }]),
    ], "拔剑与黑衣人缠斗");
    expect(fight).toHaveLength(1);
    expect(fight[0].value).toBe(4);
    expect(fight[0].reason).toContain("剑法");

    const sneak = attributeAdjustment([
      layer("craft", [{ label: "本事", value: "轻功：踏雪无痕" }]),
    ], "悄悄摸近敌营，翻墙潜入");
    expect(sneak[0].value).toBe(4);
  });

  it("craft 有多条命中也不叠成碾压：本层封顶 +4", () => {
    const adj = attributeAdjustment([
      layer("craft", [
        { label: "本事", value: "剑法" },
        { label: "本事", value: "刀法" },
        { label: "本事", value: "暗器" },
      ]),
    ], "拔剑挥刀与敌人搏杀");
    expect(adj.reduce((s, x) => s + x.value, 0)).toBe(4);
  });

  it("agency 有身法/位置且行动用得上 → +2", () => {
    const mobility = attributeAdjustment([
      layer("agency", [{ label: "身法", value: "轻功：踏雪无痕" }]),
    ], "追着那道影子飞跃屋脊");
    expect(mobility).toHaveLength(1);
    expect(mobility[0].value).toBe(2);
    expect(mobility[0].reason).toContain("身法");

    const place = attributeAdjustment([
      layer("agency", [{ label: "", value: "此刻在：旧渡口" }]),
    ], "借着熟悉地形抄近路赶过去");
    expect(place).toHaveLength(1);
    expect(place[0].value).toBe(2);
    expect(place[0].reason).toContain("旧渡口");
  });

  it("身法/位置与行动无关时不加成（不白送）", () => {
    expect(attributeAdjustment([
      layer("agency", [{ label: "身法", value: "轻功" }]),
    ], "坐下来与人论道半日")).toEqual([]);
  });

  it("两册齐全最多 +6，条目再多也封顶", () => {
    const adj = attributeAdjustment([
      layer("craft", [{ label: "本事", value: "剑法" }, { label: "本事", value: "轻功" }]),
      layer("agency", [
        { label: "身法", value: "轻功" },
        { label: "", value: "此刻在：旧渡口" },
      ]),
    ], "在旧渡口借轻功翻墙潜入，拔剑迎敌");
    const total = adj.reduce((s, x) => s + x.value, 0);
    expect(total).toBe(6);
    expect(adj.some((x) => x.value === 4)).toBe(true);
    expect(adj.some((x) => x.value === 2)).toBe(true);
  });

  it("容错：层缺 lines、空 label/value、非字符串都不抛错且不加成", () => {
    expect(attributeAdjustment([{ key: "craft" } as any], "战斗")).toEqual([]);
    expect(attributeAdjustment([
      layer("craft", [{ label: "本事", value: "   " }, { label: "", value: "" }]),
    ], "战斗")).toEqual([]);
    expect(attributeAdjustment([
      { key: "craft", lines: [{ label: "本事", value: undefined }] } as any,
    ], "战斗")).toEqual([]);
  });

  it("reason 点明是哪条档案，便于裁定解释给玩家看", () => {
    const adj = attributeAdjustment([
      layer("craft", [{ label: "本事", value: "医术：金创药" }]),
    ], "替伤者疗伤解毒");
    expect(adj[0].reason).toContain("医术");
    expect(adj[0].reason.length).toBeGreaterThan(6);
  });
});
