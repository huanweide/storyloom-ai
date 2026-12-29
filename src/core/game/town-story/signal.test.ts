/**
 * C · 求救、告别与传音送达 —— 判别测试
 *
 * 判据：
 *   ① 无证据不补告白、允许沉默；危险求救 / 保护示警或告别
 *   ② 发前死亡或被打断 → failed，绝不死后补发；发后死亡不撤销已发原文
 *   ③ 到达前断联继续 sent、恢复后投递；到期多次轮询只投递一次；终态不回拨
 */
import { describe, it, expect } from "vitest";
import { chooseSignal, stepSignal, type Circumstance, type Signal } from "./signal";

const circ = (over: Partial<Circumstance> = {}): Circumstance => ({
  tick: 1,
  alive: true,
  canSpeak: true,
  channel: true,
  interrupted: false,
  recipientReachable: true,
  inDanger: false,
  wantsHelp: false,
  protectOther: false,
  trustsOther: true,
  canLeaveMessage: true,
  ...over,
});

const sig = (over: Partial<Signal> = {}): Signal => ({
  id: "s1",
  eventId: "ev1",
  from: "白蘅",
  to: "樊斯瑞",
  mode: "farewell",
  created: 1,
  due: 5,
  state: "queued",
  text: "我今晚不能去了",
  ...over,
});

describe("chooseSignal · 意图与沉默", () => {
  it("普通关系、无爱意证据、无接触渠道 → 沉默，绝不补告白", () => {
    expect(chooseSignal(circ({ trustsOther: false }))).toBeNull();
    expect(chooseSignal(circ({ channel: false }))).toBeNull();
    expect(chooseSignal(circ())).toBeNull();
  });

  it("危险中想求救 → help；保护对方时按危险程度给 warning 或 farewell", () => {
    expect(chooseSignal(circ({ inDanger: true, wantsHelp: true, trustsOther: false }))).toBe("help");
    expect(chooseSignal(circ({ protectOther: true, inDanger: true }))).toBe("warning");
    expect(chooseSignal(circ({ protectOther: true, inDanger: false }))).toBe("farewell");
  });

  it("不在生、不能表达、被打断、不能留话 → 沉默", () => {
    expect(chooseSignal(circ({ alive: false, inDanger: true, wantsHelp: true }))).toBeNull();
    expect(chooseSignal(circ({ canSpeak: false, protectOther: true }))).toBeNull();
    expect(chooseSignal(circ({ interrupted: true, protectOther: true }))).toBeNull();
    expect(chooseSignal(circ({ canLeaveMessage: false, protectOther: true }))).toBeNull();
  });
});

describe("stepSignal · 发送复核", () => {
  it("发前死亡或被打断 → failed，原文冻结且不改为 sent", () => {
    const s = sig();
    const dead = stepSignal(s, circ({ tick: 2, alive: false }));
    expect(dead.state).toBe("failed");
    expect(dead.sentAt).toBeUndefined();
    expect(dead.text).toBe(s.text);
    expect(stepSignal(s, circ({ tick: 2, interrupted: true })).state).toBe("failed");
    expect(stepSignal(s, circ({ tick: 2, channel: false })).state).toBe("failed");
    expect(stepSignal(s, circ({ tick: 2, canLeaveMessage: false })).state).toBe("failed");
    expect(stepSignal(sig({ text: "   " }), circ({ tick: 2 })).state).toBe("failed");
  });

  it("同刻重放幂等，不产生两个 sentAt", () => {
    const a = stepSignal(sig(), circ({ tick: 2 }));
    const b = stepSignal(sig(), circ({ tick: 2 }));
    expect(a).toEqual(b);
    expect(a.state).toBe("sent");
    expect(a.sentAt).toBe(2);
  });

  it("禁止回拨时钟：早于 created 的 step 不改变状态", () => {
    const s = sig({ created: 5, due: 9 });
    expect(stepSignal(s, circ({ tick: 2 }))).toEqual({ ...s });
  });
});

describe("stepSignal · 投递与终态", () => {
  it("未到期不投递，到期且收件人可达才 delivered", () => {
    let s = stepSignal(sig(), circ({ tick: 2 }));
    expect(s.state).toBe("sent");
    s = stepSignal(s, circ({ tick: 4 }));
    expect(s.state).toBe("sent");
    s = stepSignal(s, circ({ tick: 5 }));
    expect(s.state).toBe("delivered");
    expect(s.deliveredAt).toBe(5);
  });

  it("发后死亡不撤销已发原文；到达前断联继续等待、恢复后投递", () => {
    let s = stepSignal(sig(), circ({ tick: 2 }));
    expect(s.state).toBe("sent");
    // 发后发送人死亡
    s = stepSignal(s, circ({ tick: 3, alive: false, recipientReachable: false }));
    expect(s.state).toBe("sent");
    expect(s.text).toBe("我今晚不能去了");
    // 收件人恢复可达
    s = stepSignal(s, circ({ tick: 6, alive: false, recipientReachable: true }));
    expect(s.state).toBe("delivered");
    expect(s.deliveredAt).toBe(6);
  });

  it("到期后多次轮询只投递一次；终态不改时间与内容", () => {
    const first = stepSignal(sig(), circ({ tick: 2 }));
    const delivered = stepSignal(first, circ({ tick: 8 }));
    expect(delivered.state).toBe("delivered");
    expect(stepSignal(delivered, circ({ tick: 20 }))).toEqual(delivered);
    expect(stepSignal(delivered, circ({ tick: 1 }))).toEqual(delivered);
    const failed = stepSignal(sig(), circ({ tick: 2, alive: false }));
    expect(stepSignal(failed, circ({ tick: 9, alive: true }))).toEqual(failed);
  });

  it("告别不等于死亡确认：投递结果不含死因、位置或身份结论", () => {
    const s = stepSignal(stepSignal(sig({ mode: "farewell" }), circ({ tick: 2 })), circ({ tick: 5 }));
    expect(s.state).toBe("delivered");
    const keys = Object.keys(s);
    for (const forbidden of ["death", "dead", "killer", "location", "identity", "read"]) {
      expect(keys.some((k) => k.toLowerCase().includes(forbidden))).toBe(false);
    }
  });

  it("输入只读，不原地修改旧 Signal", () => {
    const s = sig();
    const next = stepSignal(s, circ({ tick: 2 }));
    expect(s.state).toBe("queued");
    expect(next).not.toBe(s);
  });
});
