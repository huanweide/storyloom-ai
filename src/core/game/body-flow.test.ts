/**
 * 身体流：双修结算与欲念轴
 *
 * 锁的真实需求（用户 2026-12-19 点名"增加身体流"）：
 *   双修不该只是换个说法的聊天——灵肉交融要有实体后果：
 *   灵力互惠 / 气血消耗 / 欲念得泄或反涨；
 *   欲念见底要给人话警示，供面板与提示词消费。
 */

import { describe, it, expect } from "vitest";
import {
  applyDualRound,
  applyStirring,
  normalizeDesire,
  desireWarning,
  bodyStateLine,
  type BodyFlowStatus,
} from "./body-flow";

const st = (over: Partial<BodyFlowStatus> = {}): BodyFlowStatus => ({
  hp: 100, spirit: 100, ...over,
});

describe("applyDualRound · 双修身体结算", () => {
  it("成功：灵力大增、气血小耗、欲念得泄", () => {
    const r = applyDualRound(st({ desire: 80 }), "success");
    expect(r.status.spirit!).toBe(108);
    expect(r.status.hp!).toBe(95);
    expect(r.status.desire!).toBe(40);
    expect(r.lines.some((l) => l.includes("灵力"))).toBe(true);
    expect(r.lines).toContain("欲念得泄");
  });

  it("代价档：小有裨益但气血耗得更多", () => {
    const r = applyDualRound(st({ desire: 60 }), "cost");
    expect(r.status.spirit!).toBe(103);
    expect(r.status.hp!).toBe(92);
    expect(r.status.desire!).toBe(45);
  });

  it("失败：徒耗气血、欲念反涨（越不成越躁）", () => {
    const r = applyDualRound(st({ desire: 30 }), "fail");
    expect(r.status.hp!).toBe(90);
    expect(r.status.spirit!).toBe(98);
    expect(r.status.desire!).toBe(40);
    expect(r.lines).toContain("欲念反涨");
  });

  it("缺省状态当满值 100/100、欲念 0，不炸不编", () => {
    const r = applyDualRound(undefined, "success");
    expect(r.status.hp).toBe(95);
    expect(r.status.spirit).toBe(108);
    expect(r.status.desire).toBe(0);
  });

  it("纯函数：不 mutate 传入对象", () => {
    const prev = st({ desire: 50 });
    applyDualRound(prev, "success");
    expect(prev.hp).toBe(100);
    expect(prev.desire).toBe(50);
  });

  it("欲念下限 0：已经很平静时不会变成负数或离谱回涨", () => {
    const r = applyDualRound(st({ desire: 5 }), "success");
    expect(r.status.desire).toBe(0);
  });
});

describe("normalizeDesire · 兜底", () => {
  it("未记录 / 非 finite / 超界 都给安全值", () => {
    expect(normalizeDesire(undefined)).toBe(0);
    expect(normalizeDesire({})).toBe(0);
    expect(normalizeDesire({ desire: Number.NaN })).toBe(0);
    expect(normalizeDesire({ desire: 120 })).toBe(100);
    expect(normalizeDesire({ desire: -5 })).toBe(0);
  });
});

describe("desireWarning · 阈值警示", () => {
  it("≥70 焚身、≥40 心猿未定、低值平静", () => {
    expect(desireWarning(80)).toContain("焚身");
    expect(desireWarning(45)).toContain("心猿未定");
    expect(desireWarning(20)).toBeUndefined();
  });
});

describe("applyStirring · 日常情动累计", () => {
  it("累计并夹在 0~100", () => {
    expect(applyStirring(st({ desire: 30 }), 10).status.desire).toBe(40);
    expect(applyStirring(st({ desire: 95 }), 30).status.desire).toBe(100);
    expect(applyStirring(st({ desire: 5 }), -20).status.desire).toBe(0);
  });
});

describe("bodyStateLine · 提示词一行", () => {
  it("拼出身体状态行；无数字时不输出", () => {
    expect(bodyStateLine(st({ desire: 55 }))).toBe("【身体状态】气血100 / 灵力100 / 欲念55");
    expect(bodyStateLine(undefined)).toBe("");
    expect(bodyStateLine({})).toBe("");
  });
});
