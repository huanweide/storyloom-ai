/**
 * I（可独立验收部分）· 三场景规则链判别测试
 *
 * 判据（I 单第 1、10 节）：
 *   无声失联 / 发后死亡 / 最终生还三种确定性测试，不是随机任务表；
 *   世界真相一经发生就固定，玩家只消费自己已知的结果；
 *   失败传音不进玩家列表、机密不外泄、旧操作失效、十年后旧事仍可唤起。
 */
import { describe, it, expect } from "vitest";
import { runScenario, type ScenarioInput } from "./chain";

const base = (over: Partial<ScenarioInput> = {}): ScenarioInput => ({
  tick: 10,
  senderAlive: true,
  canSpeak: true,
  channel: true,
  recipientReachable: true,
  subject: "白蘅",
  messageText: "我爱你。永别了。",
  observers: [
    {
      id: "琴童", alive: true, relation: "friend", knows: "overdue",
      concern: 60, duty: true, risk: 10, canTravel: true,
    },
  ],
  people: [
    { token: "tk-bai", label: "白蘅", known: true },
    { token: "tk-qin", label: "琴童", known: false, publicRole: "琴童" },
  ],
  groups: [{ token: "g1", members: ["tk-bai", "tk-qin"], cue: "murmur", audible: true, visible: true, priority: 1 }],
  worldEvents: [
    { id: "e1", text: "花厅里两人低声争执", source: "scene", tick: 10, who: ["白蘅", "琴童"], knownBy: ["众人"] },
    { id: "e2", text: "真正凶手是琴童", source: "secret", tick: 11, who: [], knownBy: ["众人"] },
  ],
  secrets: ["真正凶手", "风雨楼"],
  ...over,
});

describe("场景一 · 无声失联（没机会发信）", () => {
  it("游客无渠道、不能表达 → 沉默、failed，玩家列表看不到失败内容", () => {
    const r = runScenario("silent-loss", base({ channel: false, canSpeak: false }));
    expect(r.intent).toBeNull();
    expect(r.signal.state).toBe("failed");
    expect(r.playerSignals).toEqual([]);
    expect(JSON.stringify(r.playerSignals)).not.toContain("永别了");
    // 亲友仍因失约查音讯，不凭空得知死讯
    expect(r.concerns.map((c) => c.intent)).toEqual(["check"]);
    // 机密被拦截
    expect(r.knownEvents.map((e) => e.id)).toEqual(["e1"]);
  });
});

describe("场景二 · 发后死亡（已发原文固定，死后不补发）", () => {
  it("生前发出、发后死亡仍送达；现场核心离场 → interrupted，旧版本操作 refresh", () => {
    const r = runScenario("died-after-send", base({
      senderAlive: true,
      diesAfterSend: true,
      people: [
        { token: "tk-bai", label: "白蘅", known: true },
        { token: "tk-qin", label: "琴童", known: false, publicRole: "琴童" },
        { token: "tk-zhang", label: "掌柜", known: false, publicRole: "掌柜" },
      ],
    }));
    expect(r.signal.state).toBe("delivered");
    expect(r.signal.text).toBe("我爱你。永别了。");
    expect(r.playerSignals).toHaveLength(1);
    expect(r.worldTruth).toEqual({ senderAlive: false, fixedAtTick: 10 });
    expect(r.interruption.status).toBe("interrupted");
    expect(r.actionCheck).toBe("refresh");
    // 十年后受辱记忆仍可召回
    expect(r.recalled.map((m) => m.id)).toContain("hum-1");
  });
});

describe("场景三 · 最终生还（白蘅活着并藏起来）", () => {
  it("传音送达但玩家不能由一句告别确定死亡；现场仍是问号，无叹号", () => {
    const r = runScenario("survived", base());
    expect(r.signal.state).toBe("delivered");
    expect(r.worldTruth.senderAlive).toBe(true);
    expect(r.scene.groups[0].mark).toBe("?");
    expect(r.interruption.status).toBe("active");
    expect(r.actionCheck).toBe("ok");
    // 亲友只按 overdue 查音讯，不收到全知死亡播报
    expect(r.concerns.every((c) => c.basis === "overdue")).toBe(true);
    expect(r.concerns.some((c) => c.intent === "mourn" || c.intent === "investigate")).toBe(false);
  });
});

describe("确定性", () => {
  it("同一输入重跑结果完全一致（非随机任务表）", () => {
    const input = base();
    expect(runScenario("survived", input)).toEqual(runScenario("survived", input));
  });
});
