import { describe, expect, it } from "vitest";
import {
  COURTYARD_AGENT_CANDIDATES,
  acceptHandover,
  activeQuests,
  advanceQuest,
  appendCustomQuest,
  emptyCourtyardState,
  type CourtyardState,
  generateQuest,
  handoverOpening,
  moveResidentIn,
  moveResidentOut,
  normalizeCourtyardState,
  restInCourtyard,
} from "./courtyard";

describe("庭院核心状态 · 首次交接与主事 NPC", () => {
  it("默认未接过房契：三间房都空着、没有支线；主事 NPC 优先复用已有角色卡", () => {
    const s = normalizeCourtyardState(undefined, { 柳姨: { role: "黑市女店长" } });
    expect(s.stage).toBe("unowned");
    expect(s.rooms.map((r) => r.id)).toEqual(["main", "east", "west"]);
    expect(s.rooms.every((r) => r.residents.length === 0)).toBe(true);
    expect(s.agentName).toBe("柳姨");
    expect(COURTYARD_AGENT_CANDIDATES.some((c) => c.name === s.agentName)).toBe(true);
    expect(s.quests).toEqual([]);
  });

  it("固定开场只写一次：首次交接改 stage=settled、记 handoverRound、埋下第一条支线", () => {
    const base = emptyCourtyardState({ name: "周伯", role: "街口茶摊老翁 · 受托转交钥匙的人" });
    const opening = handoverOpening("周伯", "阮白", base.propertyName);
    expect(opening).toContain("周伯");
    expect(opening).toContain("阮白");
    expect(opening).toContain("房契");
    expect(opening.length).toBeGreaterThan(120);

    const settled = acceptHandover(base, 3, "阮白", "saga-1");
    expect(settled.stage).toBe("settled");
    expect(settled.handoverRound).toBe(3);
    expect(settled.quests).toHaveLength(1);
    expect(activeQuests(settled)).toHaveLength(1);
    expect(settled.log.some((l) => l.kind === "handover")).toBe(true);
    // 幂等：再点一次不会重复交接/重复发支线
    const again = acceptHandover(settled, 4, "阮白", "saga-1");
    expect(again.quests).toHaveLength(1);
    expect(again.log.length).toBe(settled.log.length);
  });

  it("归一化旧/脏数据：房间超员会被裁到容量、重复住客去重、坏支线丢弃", () => {
    const raw = {
      stage: "settled",
      rooms: [{ id: "main", name: "正屋", capacity: 1, residents: ["甲", "甲", "乙"] }],
      quests: [{ id: "q1", title: "漏雨", stages: ["一", "二"], stage: 1 }, { nope: true }],
      log: [{ text: "交接完成", kind: "handover", round: 1, at: 1 }],
    };
    const s = normalizeCourtyardState(raw, {});
    expect(s.rooms).toHaveLength(1);
    expect(s.rooms[0].residents).toEqual(["甲"]);
    expect(s.quests).toHaveLength(1);
    expect(s.quests[0].stage).toBe(1);
    expect(s.log[0].text).toBe("交接完成");
  });
});

describe("庭院支线 · 随机生成与强延展", () => {
  it("生成支线不重复进行中的模板；推进到最后一阶给了结并返还赏钱", () => {
    const base: CourtyardState = { ...emptyCourtyardState({ name: "周伯", role: "受托人" }), stage: "settled" };
    const activeTemplates = new Set<string>();
    let cur = base;
    for (let i = 0; i < 4; i += 1) {
      const gen = generateQuest(cur, { round: i + 1, seed: 100 + i, me: "阮白" });
      expect(gen.quest).not.toBeNull();
      expect(gen.quest!.kind).toBe("side");
      expect(activeTemplates.has(gen.quest!.template)).toBe(false);
      activeTemplates.add(gen.quest!.template);
      cur = { ...cur, quests: [...cur.quests, gen.quest!] };
    }
    expect(activeQuests(cur)).toHaveLength(4);

    const q = cur.quests[0];
    expect(q.stages.length).toBeGreaterThanOrEqual(2);
    let state = cur;
    let reward = 0;
    for (let i = 0; i < q.stages.length; i += 1) {
      const res = advanceQuest(state, q.id, { round: 5 + i, choice: q.choices[0] });
      state = res.state;
      reward += res.rewardMoney;
      if (i < q.stages.length - 1) expect(res.quest!.status).toBe("active");
    }
    const done = state.quests.find((x) => x.id === q.id)!;
    expect(done.status).toBe("done");
    expect(done.stage).toBe(q.stages.length);
    expect(reward).toBe(q.reward.money || 0);
    // 已了结的不能再推进
    const again = advanceQuest(state, q.id, { round: 9 });
    expect(again.error).toBeTruthy();
  });

  it("自述一句话直接变成一条开放支线（source=custom），可继续推进", () => {
    const base: CourtyardState = { ...emptyCourtyardState(), stage: "settled" };
    const res = appendCustomQuest(base, "我想在院里挖一口新井", 6);
    expect(res.quest.source).toBe("custom");
    expect(res.quest.title).toContain("挖一口新井");
    expect(res.quest.summary).toContain("挖一口新井");
    expect(res.state.quests).toHaveLength(1);
    const adv = advanceQuest(res.state, res.quest.id, { round: 7, choice: "亲自去办" });
    expect(adv.quest!.stage).toBe(1);
  });
});

describe("庭院住客与歇息", () => {
  const settled = acceptHandover(emptyCourtyardState({ name: "周伯", role: "受托人" }), 2, "阮白", "s");

  it("把暗牢里的人带进房间同住：容量满了/重复/没接房契都给明确错误", () => {
    const unowned = emptyCourtyardState();
    expect(moveResidentIn(unowned, "苏婉", "main", 1).error).toBeTruthy();

    const a = moveResidentIn(settled, "苏婉", "west", 3);
    expect(a.ok).toBe(true);
    expect(a.state.rooms.find((r) => r.id === "west")!.residents).toEqual(["苏婉"]);
    // 换房：从西厢搬到正屋
    const b = moveResidentIn(a.state, "苏婉", "main", 4);
    expect(b.state.rooms.find((r) => r.id === "west")!.residents).toEqual([]);
    expect(b.state.rooms.find((r) => r.id === "main")!.residents).toEqual(["苏婉"]);
    // 西厢容量 1：再塞一个不行
    const c1 = moveResidentIn(b.state, "柳姨", "west", 4);
    const c2 = moveResidentIn(c1.state, "周伯", "west", 4);
    expect(c2.error).toContain("住满");
    // 同一间重复
    expect(moveResidentIn(b.state, "苏婉", "main", 4).error).toBeTruthy();
    // 搬出
    const out = moveResidentOut(b.state, "苏婉", 5);
    expect(out.ok).toBe(true);
    expect(out.state.rooms.flatMap((r) => r.residents)).toEqual([]);
  });

  it("歇息：每轮只许一次，回气血与心境；有人同住回得更多", () => {
    const empty = restInCourtyard(settled, { round: 5 });
    expect(empty.hpGain).toBeGreaterThan(0);
    expect(empty.spiritGain).toBeGreaterThan(0);
    expect(empty.error).toBeFalsy();
    // 同一轮再歇被挡
    expect(restInCourtyard(empty.state, { round: 5 }).error).toBeTruthy();
    // 下一轮可歇
    expect(restInCourtyard(empty.state, { round: 6 }).error).toBeFalsy();
    // 有人同住
    const withRes = moveResidentIn(settled, "苏婉", "main", 5).state;
    const warm = restInCourtyard(withRes, { round: 5 });
    expect(warm.hpGain).toBeGreaterThan(empty.hpGain);
    expect(warm.spiritGain).toBeGreaterThan(empty.spiritGain);
    // 没接房契不能歇
    expect(restInCourtyard(emptyCourtyardState(), { round: 1 }).error).toBeTruthy();
  });
});
