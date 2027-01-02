import { beforeEach, describe, it, expect, vi } from "vitest";
import { brothelSheetsSeed, emptyBrothelState } from "./brothel";
import { visitState } from "./town-visit";
import { towerStep, towerView } from "./rain-tower";
import { worldStep, worldView } from "./rain-world";
import type { RainState } from "./rain-house";
import { originate, speech } from "./tidings-network";
const talk = vi.hoisted(() => ({
  tableTalk: vi.fn<typeof import("./tidings-talk").tableTalk>(),
  recordTableTalk: vi.fn<typeof import("./tidings-talk").recordTableTalk>(),
}));
vi.mock("./tidings-talk", () => talk);
beforeEach(() => { vi.resetAllMocks(); });
const sample = {
  first: "舟行方才来人。",
  second: "他们在寻一名熟水性的药工。",
  speaker: "九娘",
  key: "river:4",
};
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
  it("只听本桌公开谈资，旁听半句，坐定接话才得下文", () => {
    const s = quiet();
    talk.tableTalk.mockReturnValue(sample);
    const old = read(s).group!.token;
    expect(talk.tableTalk).not.toHaveBeenCalled();
    play(s, "overhear");
    expect(read(s).group?.response).toContain(sample.first);
    expect(JSON.stringify(read(s))).not.toMatch(/药工|river:4|九娘/);
    expect(read(s).access).toBe(false);
    expect(talk.recordTableTalk).toHaveBeenCalledWith(s, expect.arrayContaining(["九娘","小满"]),sample.key,"overhear");
    expect(talk.tableTalk.mock.calls[0]).toEqual([s, expect.arrayContaining(["九娘","小满"])]);
    expect(talk.recordTableTalk.mock.calls[0][1]).toHaveLength(2);
    expect(()=>play(s, "overhear",old)).toThrow();
    expect(()=>play(s, "overhear")).toThrow();
    play(s, "join");
    expect(JSON.stringify(read(s))).not.toContain("药工");
    play(s, "reply",undefined,"后来呢？");
    expect(read(s).group?.response).toContain(sample.second);
    expect(talk.recordTableTalk.mock.calls.map(call=>call.slice(2))).toEqual([
      [sample.key,"overhear"],[sample.key,"join"],[sample.key,"reply","后来呢？"]
    ]);
    expect(read(s).sponsor).toBe(sample.speaker);
    expect(s.ext.worldIntel).toBeUndefined();
  });
  it("真实传闻簿从半句话补全同一条，旁人私话与登楼口信都不混入", async () => {
    const actual = await vi.importActual<typeof import("./tidings-talk")>("./tidings-talk");
    talk.tableTalk.mockImplementation(actual.tableTalk);
    talk.recordTableTalk.mockImplementation(actual.recordTableTalk);
    const s = quiet();
    const fromTable = originate(s, { actor:"九娘", claim:"铺子刚换了招牌。旧掌柜回了乡。", place:"药铺", city:"落石镇", open:true });
    originate(s, { actor:"九娘", claim:"暗柜里有一张借条。", place:"药铺", city:"落石镇", open:false });
    originate(s, { actor:"柳眠", claim:"大夫今晚才回来。", place:"药铺", city:"落石镇", open:true });
    play(s,"overhear");
    expect(speech(fromTable,s.me)).toBe("铺子刚换了招牌。");
    expect(s.ext.worldIntel).toHaveLength(1);
    expect(s.ext.worldIntel[0].claim).toBe("铺子刚换了招牌。");
    expect(read(s).phrase).toBeUndefined();
    play(s,"hide");
    play(s,"listen");
    expect(speech(fromTable,s.me)).toBe(fromTable.claim);
    expect(s.ext.worldIntel).toHaveLength(1);
    expect(s.ext.worldIntel[0]).toMatchObject({thread:fromTable.key,claim:fromTable.claim});
    expect(read(s).phrase).toBeTruthy();
    expect(JSON.stringify(s.ext.worldIntel)).not.toContain(read(s).phrase);
    expect(JSON.stringify(read(s))).not.toMatch(/借条|大夫|speakerId|talkKey/);
    play(s,"join");
    play(s,"reply",undefined,"我今早看见渡船收帆了，谁来接人？");
    expect(s.ext.worldIntel).toHaveLength(2);
    const said = s.ext.tidings.records.find((row:{actor:string})=>row.actor===s.me);
    expect(said.edges.map((e:{to:string})=>e.to).sort()).toEqual(["九娘","小满"].sort());
  });
  it("旧档途中遇到一条新线索，不能把它接到旧席面的下半句",()=>{
    const s=quiet();
    play(s,"join");
    const g=s.sheets[s.me].rainCareer.tower.group;
    delete g.talkKey;
    g.topic=["过期的旧台词。","凭空捏造的后半句。"];
    g.response=g.topic[0];
    talk.tableTalk.mockReturnValue(sample);
    expect(read(s).group?.response).toBeUndefined();
    play(s,"reply",undefined,"后来呢？");
    expect(talk.recordTableTalk.mock.calls.at(-1)?.slice(2)).toEqual(["","reply","后来呢？"]);
    expect(read(s).group?.response).not.toMatch(/药工|旧台词|凭空捏造/);
  });
  it("蒙面者接话后仍不暴露身份，原簿和花厅称呼一致", async () => {
    const actual = await vi.importActual<typeof import("./tidings-talk")>("./tidings-talk");
    talk.tableTalk.mockImplementation(actual.tableTalk);
    talk.recordTableTalk.mockImplementation(actual.recordTableTalk);
    const s=quiet();
    s.sheets.九娘.marketMask={source:"黑市",paid:16,worn:true,round:1};
    originate(s,{actor:"九娘",claim:"远处有艘小船，天明前离了港。",place:"渡口",city:"落石镇",open:true});
    play(s,"join");
    play(s,"reply",undefined,"后来呢？");
    expect(read(s).group?.quotedBy).toBe("蒙面客");
    expect(read(s).sponsor).toBe("蒙面客");
    expect(s.ext.worldIntel[0].source).toBe("蒙面客");
    expect(JSON.stringify(read(s))).not.toContain("九娘");
  });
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
  it("潜伏和偷听只结算一次，口信与消息各走各的，旁人不知道", () => {
    talk.tableTalk.mockReturnValue(sample);
    const s = quiet(),
      id = read(s).group!.token;
    play(s, "hide");
    expect(() => play(s, "hide", id)).toThrow();
    expect(worldView(s).actor.stamina).toBe(79);
    const hidden = read(s).group!.token;
    play(s, "listen");
    expect(() => play(s, "listen", hidden)).toThrow();
    expect(read(s).group?.response).toContain(sample.first);
    expect(read(s).group?.response).toContain(sample.second);
    expect(read(s).group?.word).toBe(read(s).phrase);
    expect(read(s).group?.response).not.toContain(read(s).phrase);
    expect(talk.recordTableTalk.mock.calls.map(call => call.slice(2))).toEqual([[sample.key,"listen"]]);
    expect(s.ext.worldIntel).toBeUndefined();
    expect(s.ext.npcEvents.at(-1).knownBy).toEqual([s.me]);
    expect(s.ext.npcEvents.at(-1).turnId).toBeNull();
  });
  it("没话可听仍能听见真人递的口信，不借悬赏或凭空造出秘闻", () => {
    const s = quiet();
    s.ext.tasks = {active:[{...job,stage:"accepted"}]};
    play(s,"hide");
    play(s,"listen");
    expect(read(s).group?.response).toMatch(/茶/);
    expect(read(s).group?.response).not.toContain(job.title);
    expect(read(s).phrase).toBeTruthy();
    expect(talk.recordTableTalk).not.toHaveBeenCalled();
    expect(s.ext.worldIntel).toBeUndefined();
    expect(JSON.stringify(read(s))).not.toMatch(/已记|入簿|去屏风|来历不明/);
  });
  it("同处花厅的别桌人不能替这桌透露消息", () => {
    const s=quiet();
    talk.tableTalk.mockReturnValue({...sample,speaker:"柳眠"});
    play(s,"join");
    expect(read(s).group?.response).not.toContain(sample.first);
    expect(talk.recordTableTalk).not.toHaveBeenCalled();
    play(s,"reply",undefined,"我在渡口见过何郎，他还好吗？");
    expect(talk.recordTableTalk.mock.calls[0].slice(2)).toEqual(["","reply","我在渡口见过何郎，他还好吗？"]);
    expect(read(s).group?.response).not.toContain(sample.second);
  });
  it("只复核先前说出的那件事，不能中途拼接别人的下半句", () => {
    const s=quiet();
    talk.tableTalk.mockReturnValue(sample);
    play(s,"join");
    talk.tableTalk.mockReturnValue({...sample,key:"other",second:"另一个人的私话。"});
    play(s,"reply",undefined,"后来呢？");
    expect(talk.tableTalk.mock.calls[1]).toEqual([s,expect.any(Array),sample.key]);
    expect(JSON.stringify(read(s))).not.toMatch(/私话|药工|river:4/);
    expect(talk.recordTableTalk.mock.calls.at(-1)?.slice(2)).toEqual(["","reply","后来呢？"]);
  });
  it("蒙面客开口不露真名，失言和敷衍只回传玩家的话", () => {
    const s = quiet();
    s.sheets.九娘.marketMask = {source:"黑市",paid:16,worn:true,round:1};
    talk.tableTalk.mockReturnValue(sample);
    play(s,"join");
    expect(read(s).group?.quotedBy).toBe("蒙面客");
    expect(JSON.stringify(read(s))).not.toMatch(/九娘|river:4/);
    play(s,"reply",undefined,"嗯");
    play(s,"reply",undefined,"闭嘴");
    expect(talk.recordTableTalk.mock.calls.map(call=>call.slice(2))).toEqual([
      [sample.key,"join"],["","reply","嗯"],["","reply","闭嘴"]
    ]);
    expect(read(s).access).toBe(false);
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
    s.sheets.九娘.marketMask = {source:"黑市",paid:16,worn:true,round:1};
    play(s, "join");
    expect(JSON.stringify(read(s).group)).not.toContain("九娘");
    expect(read(s).access).toBe(false);
    play(s, "reply", undefined, "还有什么内情？");
    expect(read(s).access).toBe(true);
    expect(() => play(s, "reply", undefined, "再说一遍")).toThrow();
    expect(s.ext.worldIntel).toBeUndefined();
    expect(talk.recordTableTalk.mock.calls.map(call=>call.slice(2))).toEqual([["","reply","还有什么内情？"]]);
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
    expect(read(s).group?.response).not.toContain(job.title);
    expect(talk.recordTableTalk.mock.calls.map(call=>call.slice(2))).toEqual([["","reply","后来呢？"]]);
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
