import { describe, it, expect } from "vitest";
import { brothelSheetsSeed, emptyBrothelState } from "./brothel";
import { visitState } from "./town-visit";
import { towerStep, towerView } from "./rain-tower";
import { worldStep, worldView } from "./rain-world";
import type { RainState } from "./rain-house";
const start = (i = 0): RainState => ({
  session: "tower" + i + "session",
  round: 2,
  me: "阿青",
  sheets: { ...brothelSheetsSeed(), 阿青: { age: 27, status: { stamina: 80 } } },
  ext: {
    clock: { day: 3, period: 2 },
    brothel: { ...emptyBrothelState(), entered: true },
    townVisit: visitState({ venue: "brothel", room: "hall" }),
  },
});
const read = (s: RainState) => towerView(s)!;
const play = (s: RainState, act: string, id = read(s)?.group?.token, text = "") =>
  worldStep(s, { op: "tower_" + act, id, text });
const quiet = () => {
  const s = start();
  expect(read(s).group?.mark).toBe("?");
  return s;
};
const up = () => {
  const s = quiet();
  play(s, "hide");
  play(s, "listen");
  play(s, "stairs");
  play(s, "answer", "word", read(s).phrase);
  return s;
};
describe("花厅和风雨楼", () => {
  it("陌生人不露身份，已分组的人从旁栏退出，打开不扣体力也不换人", () => {
    const s = quiet();
    const before = structuredClone(s);
    const t = read(s);
    expect(t).toEqual(read(s));
    expect(t.roster).toEqual(["柳眠"]);
    expect(t.group!.members).toHaveLength(2);
    expect(JSON.stringify(t.group)).not.toMatch(/九娘|小满|引荐|风雨楼/);
    expect(s).toEqual(before);
  });
  it("无掩护偷听会暴露且收场，不能再用旧按钮", () => {
    const s = quiet(),
      id = read(s).group!.token;
    expect(play(s, "listen")).toContain("察觉");
    expect(read(s).group).toBeUndefined();
    expect(read(s).roster.sort()).toEqual(["九娘","小满","柳眠"].sort());
    expect(read(s).access).toBe(false);
    expect(() => play(s, "join", id)).toThrow();
    expect(s.ext.worldIntel).toBeUndefined();
    expect(s.sheets.九娘.relationState.history.length).toBeGreaterThan(0);
  });
  it("潜伏和偷听分别只结算一次，口信入原情报簿，旁人不知道", () => {
    const s = quiet(),
      id = read(s).group!.token;
    play(s, "hide");
    expect(() => play(s, "hide", id)).toThrow();
    expect(worldView(s).actor.stamina).toBe(79);
    const hidden = read(s).group!.token;
    play(s, "listen");
    expect(() => play(s, "listen", hidden)).toThrow();
    expect(s.ext.worldIntel).toHaveLength(1);
    expect(s.ext.worldIntel[0].verdict).toBe("unverified");
    expect(s.ext.npcEvents.at(-1).knownBy).toEqual([s.me]);
    expect(s.ext.npcEvents.at(-1).turnId).toBeNull();
  });
  it("打断不会把私语升级成引荐", () => {
    const s = quiet();
    play(s, "break");
    expect(read(s).access).toBe(false);
    expect(read(s).group).toBeUndefined();
  });
  it("已见冲突才用叹号，解围接到引荐，从暗巷过守卫", () => {
    const s = start(2);
    expect(read(s).group!.mark).toBe("!");
    expect(() => play(s, "hide")).toThrow();
    play(s, "break");
    expect(read(s).sponsor).toBeTruthy();
    s.ext.townVisit.room = "alley";
    play(s, "stairs");
    play(s, "answer", "sponsor");
    expect(read(s).place).toBe("upper");
  });
  it("加入不自动获得凭证，接话才记关系；蒙面者不因加入而露名", () => {
    const s = quiet();
    s.sheets.九娘.masked = true;
    play(s, "join");
    expect(JSON.stringify(read(s).group)).not.toContain("九娘");
    expect(read(s).access).toBe(false);
    play(s, "reply", undefined, "还有什么内情？");
    expect(read(s).access).toBe(true);
    expect(() => play(s, "reply", undefined, "再说一遍")).toThrow();
    expect(s.ext.worldIntel).toHaveLength(1);
  });
  it.each(["dead", "left", "fainted"])("中途%s，旧现场不可操作", (mode) => {
    const s = quiet();
    play(s, "join");
    const id = read(s).group!.token;
    if (mode === "dead") s.sheets.九娘.dead = true;
    if (mode === "left") s.ext.townVisit.room = "alley";
    if (mode === "fainted") s.sheets.九娘.trainingState = { fainted: true };
    expect(read(s).group).toBeUndefined();
    expect(() => play(s, "reply", id, "旧对话")).toThrow();
  });
  it("跨时段失效，守卫入口不能跳过，错误口信不能上楼", () => {
    const s = quiet();
    expect(() => play(s, "answer", "word", "猜的")).toThrow();
    play(s, "stairs");
    expect(read(s).place).toBe("floor");
    play(s, "hide");
    play(s, "listen");
    play(s, "stairs");
    play(s, "answer", "word", "猜的");
    expect(read(s).place).toBe("gate");
    expect(read(s).upper).toBeUndefined();
    play(s, "answer", "word", read(s).phrase);
    expect(read(s).place).toBe("upper");
    s.ext.clock.period = 3;
    expect(read(s)?.upper).toBeUndefined();
  });
  it("撤退和下楼均回原处，收回顶层写入权限", () => {
    const s = up();
    play(s, "back");
    expect(read(s).place).toBe("floor");
    expect(() => play(s, "plan", "x", "安排")).toThrow();
    play(s, "stairs");
    play(s, "back");
    expect(read(s).place).toBe("floor");
  });
  it("无悬赏不可写行前簿，不凭空发钱或发印", () => {
    const s = up();
    for (const a of ["plan", "report", "audience"]) expect(() => play(s, a, "fake", "伪单")).toThrow();
    expect(s.ext.economy).toBeUndefined();
    expect(read(s).seal).toBe(false);
  });
  it("旧存档与无关城镇入口不受影响", () => {
    const s = quiet();
    delete s.ext.townVisit;
    expect(towerView(s)).toBeUndefined();
    expect(() => towerStep(s, { op: "tower_stairs" })).toThrow();
  });

  const job = {
    id: "j",
    offerId: "bounty:bandit",
    kind: "bounty",
    title: "追缉药贼",
    location: "城外",
    giver: "掌柜",
    summary: "查访",
    pay: 120,
    currency: "灵石",
    acceptedRound: 1,
  };
  it("正在聊的事不随任务列表变化", () => {
    const s = quiet();
    play(s, "join");
    s.ext.tasks = { active: [{ ...job, stage: "accepted" }] };
    play(s, "reply", undefined, "后来呢？");
    expect(s.ext.worldIntel[0].claim).not.toContain(job.title);
  });
  it("弃单不能归档，已付账同一笔只能归档一次，见楼主不另结赏", () => {
    const s = up();
    s.ext.tasks = { history: [{ ...job, stage: "done", outcome: "abandoned" }] };
    expect(() => play(s, "report", "j", "任意")).toThrow();
    s.ext.tasks.history[0].outcome = "paid";
    play(s, "report", "j", "交回");
    expect(() => play(s, "report", "j", "重交")).toThrow();
    play(s, "audience", "j");
    expect(read(s).seal).toBe(true);
    expect(() => play(s, "audience", "j")).toThrow();
    expect(s.ext.economy).toBeUndefined();
  });

  it("敷衍不能换凭证，追问后再引荐，失言散场", () => {
    const s = quiet();
    play(s, "join");
    play(s, "reply", undefined, "嗯");
    expect(read(s).access).toBe(false);
    play(s, "reply", undefined, "买主有什么线索？");
    expect(read(s).sponsor).toBeTruthy();
    const other = quiet();
    play(other, "join");
    play(other, "reply", undefined, "滚开");
    expect(read(other).group).toBeUndefined();
    expect(read(other).access).toBe(false);
  });
});
