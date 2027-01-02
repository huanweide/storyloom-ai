import { describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { originate, tell, heard, knownWords, witnesses, type Conversation } from "@/core/game/tidings-network";
import { beginTidingsChat, finishTidingsChat } from "@/core/game/tidings-chat";
import { readIntel } from "@/core/game/world-intelligence";

// 真实路由与存档合并，模型、现场和数据库由内存替身接管。
const local = vi.hoisted(() => ({
  session: {} as Record<string, any>, present: [] as string[], calls: [] as string[],
  output: "", interrupt: () => {}, extra: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  gameSession: {
    findUnique: async () => structuredClone(local.session),
    update: async ({ data }: { data: Record<string, unknown> }) => Object.assign(local.session, structuredClone(data)),
  },
  gameSaga: { findUnique: async () => structuredClone(local.session.saga), update: vi.fn() },
  gameState: { findMany: async () => [{ narrative: "别人的私房话", round: 7, items: [] }] },
  $transaction: (ops: unknown[]) => Promise.all(ops),
} }));
vi.mock("@/lib/game-scene", () => ({ loadScene: async () => ({ scene: { present: [...local.present] } }) }));
vi.mock("@/core/llm/game-client", () => ({
  getEffectiveConfig: async () => ({ writerModel: "fixture" }),
  completeText: local.extra,
  createLLMClient: () => ({
    async *chatStream({ messages }: { messages: unknown[] }) {
      local.calls.push(JSON.stringify(messages));
      local.interrupt();
      yield { content: local.output };
    },
  }),
}));

const scene = (): Conversation => ({
  me: "江秋", round: 8, sheets: { 江秋: {}, 张三: {}, 王二: {}, 陈海: {} },
  ext: { places: { current: "北渡口" }, clock: { day: 2, period: 0 } },
});
const fact = (s: Conversation, actor = "张三", open = true) => originate(s, {
  actor, open, claim: "北渡口的药材已运走。", place: "北渡口", city: "石城", event: "order:wf:51",
  target: { kind: "goods", id: "rd:34", name: "秘药" },
});
const ask = (s: Conversation, target = "张三", present = [target], line = "打听一下北渡口的药材。") =>
  beginTidingsChat(s, target, present, line);

describe("当面问话与传闻", () => {
  it("玩家转述原话沿旧来路走，限制外传的消息不能由询问重新洗成公开说法", () => {
    const s = scene(), r = fact(s);
    tell(s, r, "张三", s.me, { kind: "talk", open: false });
    const t = ask(s, "王二", ["王二"], "你听说北渡口的药材已运走了吗？")!;
    expect(t.prompt).not.toContain("已运走");
    expect(heard(r, "王二")).toBe(true);
    expect(s.ext.tidings.records).toHaveLength(1);
    expect(ask(s, "王二")!.prompt).not.toContain("已运走");
    expect(readIntel(s.ext.worldIntel)).toHaveLength(1);
  });
  it("只给对方已知且肯说的版本，完整说出才写一条传闻", () => {
    const s = scene(), r = fact(s);
    originate(s, { actor: "王二", open: true, claim: "古井下有金矿。", city: "石城", place: "井底" });
    const t = ask(s)!;
    expect(t.prompt).toContain(r.claim);
    expect(t.prompt).not.toMatch(/金矿|秘药|rd:|wf:|order:|w1/);
    expect(heard(r, s.me)).toBe(false);
    finishTidingsChat(s, t, "不清楚。");
    expect(readIntel(s.ext.worldIntel)).toHaveLength(0);
    finishTidingsChat(s, t, "我听说，" + r.claim);
    finishTidingsChat(s, t, r.claim);
    expect(readIntel(s.ext.worldIntel)).toMatchObject([{ thread: r.key, claim: r.claim, source: "张三" }]);
    expect(witnesses(s.ext, s.me, r.event!)).toBe(1);
  });
  it("问话会泄露玩家透露的线索，不能伪造在场身份或署名，蒙面不留真名", () => {
    const s = scene();
    s.ext.townBag = {面具:1};
    s.ext.justice = { masked: true };
    const t = ask(s, "张三", ["张三"], "你知道陆掌柜昨晚失踪的事吗？")!;
    expect(t.prompt).not.toContain("失踪");
    expect(knownWords(s, "张三")[0]).toContain("陆掌柜");
    expect(knownWords(s, "王二")).toEqual([]);
    const r = s.ext.tidings.records[0];
    expect(r.event).toBeUndefined();
    expect(r.voice).toBe("蒙面人");
    expect(r.edges[0].voice).toBe("蒙面人");
    expect(readIntel(s.ext.worldIntel)).toEqual([]);
    expect(ask(s, "field:码头:n0", ["field:码头:n0"])).toBeUndefined();
  });
  it("同源转述只算一位见证人，独立亲见者另算", () => {
    const s = scene(), r = fact(s);
    tell(s, r, "张三", "王二", { kind: "relay", said: "北渡口的药材不在了。" });
    const via = ask(s, "王二")!;
    expect(via.prompt).toContain("不在了");
    expect(via.prompt).not.toContain("已运走");
    finishTidingsChat(s, via, "北渡口的药材不在了。");
    finishTidingsChat(s, ask(s)!, r.claim);
    expect(witnesses(s.ext, s.me, r.event!)).toBe(1);
    expect(readIntel(s.ext.worldIntel)).toHaveLength(1);
    const b = fact(s, "陈海");
    finishTidingsChat(s, ask(s, "陈海")!, b.claim);
    expect(witnesses(s.ext, s.me, r.event!)).toBe(2);
    expect(readIntel(s.ext.worldIntel)).toHaveLength(2);
  });
  it("闲聊、无人应答、无此人、未到场、已故均不得凭空添线索", () => {
    const s = scene();
    expect(ask(s, "张三", [])).toBeUndefined();
    expect(ask(s, "不在册")).toBeUndefined();
    expect(ask(s, "江秋")).toBeUndefined();
    s.sheets.陈海.dead = true;
    expect(ask(s, "陈海")).toBeUndefined();
    expect(ask(s, "张三", ["张三"], "吃过饭了吗？")).toBeUndefined();
    const t = ask(s, "张三", ["张三"], "最近有什么消息？")!;
    expect(ask(s, "张三", ["张三"], "你最近有没有听说什么传闻？")?.prompt).toContain("没有可透露");
    finishTidingsChat(s, t, "听说这里藏着一整座宝库。");
    expect(readIntel(s.ext.worldIntel)).toHaveLength(0);
    expect(s.ext.tidings?.records || []).toEqual([]);
  });
  it("私话、半句话和未抵达的消息不入提示，换场后不补记，蒙面讲述人只留化名", () => {
    const s = scene(), r = fact(s, "陈海", false);
    tell(s, r, "陈海", "张三", { kind: "relay", open: false });
    expect(ask(s)!.prompt).not.toContain("已运走");
    const next = fact(s, "王二");
    tell(s, next, "王二", "张三", { kind: "relay", partial: true, said: "北渡口的药材" });
    expect(ask(s)!.prompt).not.toContain("已运走");
    tell(s, next, "王二", "张三", { kind: "relay", at: 999, open: true });
    expect(ask(s)!.prompt).not.toContain("已运走");
    next.voice = "蒙面客";
    const t = ask(s, "王二")!;
    s.ext.places.current = "南城";
    finishTidingsChat(s, t, next.claim);
    expect(heard(next, s.me)).toBe(false);
    s.ext.places.current = "北渡口";
    finishTidingsChat(s, t, next.claim);
    expect(readIntel(s.ext.worldIntel)[0]?.source).toBe("蒙面客");
  });
  it("聊天期间新增的其他人的见闻保留，撤回公开许可后不再传达", () => {
    const s = scene(), r = fact(s);
    const t = ask(s)!;
    const next = structuredClone(s);
    const other = fact(next, "王二");
    const old = next.ext.tidings.records.find((row: { key: string }) => row.key === r.key);
    old.open = false;
    finishTidingsChat(next, t, r.claim);
    expect(knownWords(next, "王二")).toContain(other.claim);
    expect(heard(old, s.me)).toBe(false);
  });
  it("先收到私话，随后另一人公开转述，不能挪用第一次私下说的版本", () => {
    const s = scene(), r = fact(s, "陈海");
    tell(s, r, "陈海", "张三", { kind: "talk", open: false, said: "北渡口的药材藏在井底。" });
    tell(s, r, "陈海", "王二", { kind: "talk", open: true });
    tell(s, r, "王二", "张三", { kind: "relay", open: true });
    expect(ask(s)!.prompt).not.toMatch(/井底|已运走/);
  });
});

function prepareChat() {
  const s = scene(), r = fact(s);
  fact(s, "陈海", false).claim = "北渡口有私藏的玉佩。";
  s.ext.acquaintances = [{ a: "江秋", b: "张三", from: "talk", round: 3 }];
  local.session = {
    id: "session", sagaId: "saga", currentRound: s.round, extensions: s.ext, states: [],
    saga: { playAsName: s.me, characterSheets: s.sheets, relations: {} },
  };
  local.present = ["张三"];
  local.calls = [];
  local.extra.mockClear();
  local.output = r.claim;
  local.interrupt = () => {};
  return r;
}

async function chat(withName = "张三", text = "打听一下北渡口的药材。") {
  const res = await POST({ json: async () => ({
    sessionId: "session", with: withName, text, actor: "陈海", present: ["陈海", "张三"], event: "order:wf:51",
  }) } as Parameters<typeof POST>[0]);
  return { status: res.status, body: await res.text() };
}

describe("现场聊天接口", () => {
  it("传音只带发言人自己的幕后私事，不把别人的心事当作谈资", async () => {
    prepareChat();
    local.session.extensions.offscreenScenes = [{
      id:"private", round:7, cast:["张三","王二"], title:"旧伞", outcome:"雨停",
      body:"两个老友在渡口等了半天，雨总算停了。各自带着一把旧伞回了家，谁也没再开口说一句话。",
      memories:[{who:"张三", fact:"我认得旧伞柄", thought:"其实想留下来"}, {who:"王二", thought:"我怕他认出那道划痕"}],
    }];
    local.output = "记得。<<DELTA>>{}";
    expect((await chat("张三","还记得那把伞吗？")).status).toBe(200);
    expect(local.calls[0]).toContain("我认得旧伞柄");
    expect(local.calls[0]).toContain("其实想留下来");
    expect(local.calls[0]).not.toContain("那道划痕");
  });
  it("只注入本人知情版本，当前回复只落一条带来路的线索，并保留等待期间的并发写入", async () => {
    const r = prepareChat();
    local.interrupt = () => {
      const ext = local.session.extensions;
      originate({ ...scene(), ext }, { actor: "王二", open: true, claim: "后巷新起酒楼。", city: "石城", place: "后巷" });
      ext.threads.push({ id: "else", kind: "dm", with: "陈海", members: ["江秋", "陈海"], messages: [] });
    };
    const result = await chat();
    expect(result.status).toBe(200);
    expect(local.calls).toHaveLength(1);
    expect(local.calls[0]).toContain(r.claim);
    expect(local.calls[0]).not.toMatch(/私藏的玉佩|秘药|order:wf|rd:34|别人的私房话/);
    expect(local.extra).not.toHaveBeenCalled();
    expect(result.body).toContain('"persisted":true');
    expect(result.body).not.toMatch(/私藏的玉佩|后巷新起|order:wf|rd:34|tidings|societies/);
    const ext = local.session.extensions;
    expect(ext.tidings.records).toHaveLength(3);
    expect(ext.threads).toHaveLength(2);
    expect(readIntel(ext.worldIntel)).toMatchObject([{ thread: r.key, claim: r.claim }]);
  });
  it("拒答不能从流式回复、沉默理由或模型附注走旁路泄漏", async () => {
    const r = prepareChat();
    local.output = r.claim + "<<DELTA>>" + JSON.stringify({
      silent: r.claim, confide: { to: "陈海", what: r.claim }, rumor: { item: "东珠", where: "北渡口" },
    });
    const result = await chat();
    expect(result.body).toContain('"type":"silent"');
    expect(result.body).not.toContain(r.claim);
    const ext = local.session.extensions;
    expect(ext.tidings.records[0].edges).toEqual([]);
    expect(readIntel(ext.worldIntel)).toEqual([]);
    expect(ext.itemRumors || []).toEqual([]);
  });
  it("远程传音、伪造在场名单、问完离场均不得取得现场线索", async () => {
    const r = prepareChat();
    local.present = [];
    local.output = "不知。<<DELTA>>{}";
    expect((await chat()).status).toBe(200);
    expect(local.calls[0]).not.toContain(r.claim);
    expect((await chat("陈海")).status).toBe(403);
    expect((await chat("field:码头:n0")).status).toBe(403);
    prepareChat();
    local.interrupt = () => { local.present = []; };
    await chat();
    expect(readIntel(local.session.extensions.worldIntel)).toEqual([]);
    prepareChat();
    local.interrupt = () => { local.session.saga.characterSheets.张三.away = true; };
    await chat();
    expect(readIntel(local.session.extensions.worldIntel)).toEqual([]);
  });
  it("闲聊不触发见闻，群里不广播私聊消息", async () => {
    const r = prepareChat();
    local.output = "今儿吃了面。<<DELTA>>{}";
    await chat("张三", "吃过饭了吗？");
    const ext = local.session.extensions;
    ext.threads.push({ id: "friends", kind: "group", with: "老友", members: ["江秋", "张三", "王二"], messages: [] });
    ext.links = [{ a: "江秋", b: "张三", status: "accepted" }];
    expect((await chat("老友")).status).toBe(200);
    expect(local.calls.length).toBeGreaterThan(1);
    expect(local.calls.join("")).not.toContain(r.claim);
    expect(local.session.extensions.tidings.records).toHaveLength(2);
    expect(readIntel(local.session.extensions.worldIntel)).toEqual([]);
  });
  it("蒙面问话时，对方和模型只见代称", async () => {
    prepareChat();
    local.session.extensions.townBag = {面具:1};
    local.session.extensions.justice = { masked: true };
    local.output = "我不清楚这件事。";
    await chat("张三", "你知道陆掌柜昨晚失踪的事吗？");
    expect(local.session.extensions.tidings.records.at(-1).voice).toBe("蒙面人");
    expect(local.calls[0]).toContain("蒙面人");
    expect(local.calls[0]).not.toContain("江秋");
  });
});
