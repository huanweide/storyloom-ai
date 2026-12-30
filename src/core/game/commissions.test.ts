import { describe, it, expect } from "vitest";
import { applyChatDelta } from "./chat-delta";
import { readBook, commissionContext, recordReports } from "./commission-book";
import { readNarrative, seedLedgerFromCards, normalizeWorldCard } from "./narrative/ledger";
import { candidates, parseLetters, postLetters, keepOrRemove, purse, settleBoard, sources } from "./commission-sources";
import { actOnJob, boardView, present, type Scene } from "./commission-actions";
import { parseExtensions, serializeExtensions, inheritCrossChapterMemory } from "./session-extensions";
import { readCurrencyAmount } from "./unified-inventory";

const card = (title = "真龙出山") => normalizeWorldCard({
  id: "dragon", title, content: "云岫宫山口出现龙鳞，沈砚正派人寻访。", reviewStatus: "approved",
})!;
function game(): Scene {
  return {
    sessionId: "s", chapter: 20, stateId: "state", me: "岚", narrative: "", entities: [], round: 1,
    currency: "灵石", snapshot: "{}", relations: {}, items: [], book: readBook(),
    sheets: { 岚: { isPlayer: true }, 沈砚: { faction: "云岫宫", role: "宫主", money: 800 },
      柳桐: { faction: "云岫宫", status: { location: "山门" }, relationState: { axes: { trust: 10 } } },
      已故: { dead: true }, 远客: { status: { location: "海角" } } },
    causality: seedLedgerFromCards([card(), normalizeWorldCard({ id: "sect", title: "水月楼", category: "faction", reviewStatus: "approved" })!]),
    ext: parseExtensions({ clock: { day: 12, period: 1 }, places: { current: "山门" },
      economy: { wallet: { currency: "灵石", amount: 80 } } }),
  };
}
const guest = (forged: boolean) => ({ kind: "guest", forged });
const newFace = { issuer: "童和", newcomer: { role: "内侍", nature: "说话滴水不漏", faction: "水月楼" },
  source: "personal", title: "巷中一盏灯", letter: "替我点亮巷中的灯笼。", days: 2, proof: "deed", verb: "点亮", subject: "灯笼",
  reward: { kind: "money", amount: 12 } };
const request = { issuer: "沈砚", title: "山门寻龙", letter: "报我真龙行踪。", days: 0, source: "card/dragon", proof: "report",
  subject: "真龙", reward: guest(false) };
function start(w: Scene, extra: object = {}) {
  postLetters(w, [newFace, { ...request, ...extra }]);
  const j = w.book.jobs.find(x => x.issuer === "沈砚")!;
  actOnJob(w, j.id, "take");
  return j;
}
function deliver(w: Scene, reward: object) {
  const j = start(w, { reward });
  recordReports(w.book, w.me, "渡口渔户指认真龙刚刚越过东山。");
  actOnJob(w, j.id, "deliver");
  return j;
}
describe("随世界变化的人物来信", () => {
  it("筛选已审世界卡、现存门派、陌生人和有需求的活人", () => {
    const w = game();
    w.causality = seedLedgerFromCards([...readNarrative(w.causality).worldCards, { ...card("未到之事"), id: "later", enabled: false },
      { ...card("暗线"), id: "hidden", reviewStatus: "pending" }]);
    w.ext.worldEvents = [{ id: "secret", round: 1, tick: 1, scope: "local", place: "海角", knownBy: [], text: "密谋", importance: "major", source: "n" }];
    const list = candidates(w);
    expect(list.people.map(x => x.name)).not.toContain("已故");
    expect(list.people.map(x => x.name)).not.toContain("岚");
    expect(list.people[0].name).toBe("沈砚");
    expect(list.world.map(x => x.title)).toEqual(["水月楼", "真龙出山"]);
    expect(list.houses).toContainEqual({ name: "水月楼", vacant: true });
    expect(w.sheets.童和).toBeUndefined();
    postLetters(w, [request, newFace]);
    expect(w.sheets.童和).toMatchObject({ faction: "水月楼", role: "内侍" });
    expect(w.sheets.童和.background).toBeUndefined();
    expect(sources(w).known.has("童和")).toBe(false);
    actOnJob(w, w.book.jobs.find(j => j.issuer === "童和")!.id, "take");
    expect(sources(w).known.has("童和")).toBe(true);
    expect(() => postLetters(w, [])).toThrow(/时段/);
  });
  it("空榜可以留空，换时段重听，模型乱码与只有熟人的回信不建卡", () => {
    const w = game();
    expect(() => parseLetters("错误")).toThrow();
    expect(() => postLetters(w, [request])).toThrow();
    expect(postLetters(w, parseLetters('{"jobs":[]}'))).toBe(0);
    w.ext.clock!.period++;
    expect(postLetters(w, [newFace])).toBe(1);
    expect(boardView(w).heard).toBe(true);
  });
  it("假名冒用、未知门派、虚构财物、超支和越权授衔均拒绝", () => {
    for (const bad of [{ issuer: "岚" }, { issuer: "constructor" }, { issuer: "远客" }, { reward: guest(false) },
      { reward: { kind: "money", amount: 31 } }, { reward: { kind: "item", item: "长剑" } },
      { newcomer: { ...newFace.newcomer, faction: "空气楼" } }, { source: "card/no" }]) {
      const w = game();
      expect(() => postLetters(w, [{ ...newFace, ...bad }])).toThrow();
      expect(w.sheets.童和).toBeUndefined();
      expect(w.book.jobs).toHaveLength(0);
    }
  });
  it("同一时段留帖、删除后换一批，角色独立保留，不会用旧标题换皮", () => {
    const w = game();
    postLetters(w, [newFace, request]);
    const first = w.book.jobs.find(j => j.issuer === "沈砚")!;
    keepOrRemove(w, first.id, "keep");
    keepOrRemove(w, w.book.jobs.find(j => j.issuer === "童和")!.id, "remove");
    expect(w.sheets.童和).toBeDefined();
    expect(() => postLetters(w, [{ ...newFace, title: "又是灯笼" }], true)).toThrow();
    expect(postLetters(w, [{ ...newFace, issuer: "青舟", title: "救急", subject: "药铺", verb: "修补", letter: "修补药铺漏雨的屋顶。" }], true)).toBe(1);
    expect(readBook(w.book).jobs[0]).toMatchObject({ id: first.id, kept: true });
    actOnJob(w, first.id, "take");
    expect(() => keepOrRemove(w, first.id, "remove")).toThrow();
  });
  it("世界卡同名同编号但内容改变，留帖到此为止，已接的照旧", () => {
    const w = game(); postLetters(w, [newFace, request]);
    const j = w.book.jobs.find(x => x.issuer === "沈砚")!;
    keepOrRemove(w, j.id, "keep");
    w.causality = seedLedgerFromCards([{ ...card(), content: "已议和，真龙归山。" }]);
    settleBoard(w); expect(w.book.jobs.some(x => x.id === j.id)).toBe(false);
    expect(w.book.history[0].note).toContain("事由已变");
  });
  it("模型多套一层也能收信，拒绝把收金雨的容器当作交差物", () => {
    const [job] = parseLetters(JSON.stringify([{ jobs: [{ ...newFace, proof: { deed: { verb: "点亮", subject: "灯笼" } } }] }]));
    expect(postLetters(game(), [job])).toBe(1);
    expect(() => postLetters(game(), [{ ...newFace, proof: "item", subject: "青陶瓮", letter: "速带青陶瓮去接，装满三瓮。" }])).toThrow();
    expect(() => postLetters(game(), [{ ...newFace, proof: "report" }])).toThrow();
  });
  it("寻回和代送按信中的动作核验，不会从玩家身上划走目标", () => {
    for (const [subject, letter] of [["仿声金鱼", "请帮我寻回仿声金鱼，那是我的念想。"], ["渡江券", "这枚渡江券你帮我送到渡口的老陈手里。"]]) {
      const w = game();
      postLetters(w, [{ ...newFace, proof: "item", subject, letter }]);
      expect(w.book.jobs[0].proof).toBe("deed");
    }
  });
  it("旧卡的空白建卡占位不吞信，也不能改写身份", () => {
    const w = game(), original = { ...w.sheets.沈砚 };
    const mirrored = { ...request, newcomer: { role: "", nature: "", faction: "云岫宫" },
      proof: "deed", verb: "捕捉", subject: "会说谎的金鱼", letter: "快帮我捕捉这些金鱼。" };
    postLetters(w, [mirrored, newFace]);
    expect(w.sheets.沈砚).toEqual(original);
    expect(w.book.jobs.find(j => j.issuer === "沈砚")?.subject).toBe("金鱼");
    expect(() => postLetters(game(), [{ ...mirrored, newcomer: { faction: "水月楼" } }])).toThrow();
  });
  it("实物只按账面件数答谢，去掉矛盾的额外开价", () => {
    const w = game();
    w.items.push({ owner: "沈砚", name: "渡江券", category: "other", quantity: 4, source: "船行", acquiredRound: 0 });
    postLetters(w, [newFace, { ...request, letter: "请报我真龙行踪。事成后，赏你几张渡江券。", reward: { kind: "item", item: "渡江券" } }]);
    const job = boardView(w).jobs.find(j => j.issuer === "沈砚");
    expect(job?.letter).toBe("请报我真龙行踪。");
    expect(job?.pay).toBe("渡江券 × 1");
  });
  it("保留捕获金鱼后，刷新不以同义目标和同义动作重新挂榜", () => {
    const w = game();
    postLetters(w, [{ ...newFace, subject: "说谎的金鱼", verb: "捕获", letter: "捕获街上的金鱼。" }]);
    const j = w.book.jobs[0]; keepOrRemove(w, j.id, "keep");
    expect(() => postLetters(w, [{ ...newFace, issuer: "灯娘", title: "街上怪事",
      subject: "会说话的金鱼", verb: "捉住", letter: "请帮我捉住金鱼。" }], true)).toThrow();
    expect(w.book.jobs).toEqual([j]); expect(w.sheets.灯娘).toBeUndefined();
  });
  it("夜里不再要求赶今天日落，明日仍能接单", () => {
    const w = game(); w.ext.clock = { ...w.ext.clock!, period: 5, clockVersion: 2 };
    expect(candidates(w).timeNow).toBe("夜");
    expect(() => postLetters(w, [{ ...newFace, letter: "请在日落前点亮灯笼。" }])).toThrow();
    expect(postLetters(w, [{ ...newFace, letter: "请在明日日落前点亮灯笼。" }])).toBe(1);
  });
  it("同一封信里写一箱灯笼或灯笼箱都能挂榜，带回原物依旧精确核对", () => {
    const w = game();
    postLetters(w, [
      { ...newFace, subject: "混入活字的灯笼箱", verb: "护送", letter: "这箱灯笼里混了活字，帮我护送过桥。" },
      { ...request, proof: "item", subject: "悬金司账簿", verb: "带回", letter: "悬金司账簿被拖进镜子里，天亮前请将账簿带回。" },
    ]);
    expect(w.book.jobs.map(j => j.subject).sort()).toEqual(["灯笼箱","悬金司账簿"].sort());
  });
  it("短帖过期，长期帖跨节，撤销世界卡后撤榜，已揭的委托仍保留", () => {
    const w = game(); postLetters(w, [newFace, request]);
    w.book = inheritCrossChapterMemory(serializeExtensions({ ...w.ext, commissions: w.book })).commissions!;
    w.ext.clock!.day += 40;
    settleBoard(w);
    expect(w.book.jobs.map(x => x.issuer)).toEqual(["沈砚"]);
    w.causality = null; settleBoard(w); expect(w.book.jobs).toHaveLength(0);
    const x = game(); start(x); x.causality = null; settleBoard(x);
    expect(x.book.jobs.some(j => j.stage === "taken")).toBe(true);
    expect(sources(x).leads.some(l => l.title === "真龙出山")).toBe(false);
  });
  it("按财力和性情出价，交差前重验钱包，不能重复领酬", () => {
    const w = game();
    expect(purse(w,"沈砚",{ money: 100, personality: "豪爽" }).budget).toBeGreaterThan(purse(w,"沈砚",{ money: 100, personality: "吝啬" }).budget);
    const j = start(w, { reward: { kind: "money", amount: 100 } });
    expect(() => actOnJob(w, j.id, "deliver")).toThrow(/正文/);
    recordReports(w.book, "岚", "他没有线索，依然没找到真龙。");
    expect(j.evidence).toBeUndefined();
    recordReports(w.book, "岚", "真龙自在渡口离去。");
    w.sheets.沈砚.money = 50;
    expect(() => actOnJob(w, j.id, "deliver")).toThrow(/付不起/);
    w.sheets.沈砚.money = 800;
    actOnJob(w, j.id, "deliver");
    expect(readCurrencyAmount(w.items, "沈砚", "灵石")).toBe(700);
    expect(w.ext.economy?.wallet.amount).toBe(180);
    expect(readCurrencyAmount(w.items, "岚", "灵石")).toBe(180);
    expect(() => actOnJob(w, j.id, "deliver")).toThrow();
    expect(w.ext.economy?.wallet.amount).toBe(180);
  });
  it("百字长信与正文凭据跨读档不会被短字段规则丢弃", () => {
    const w = game(); const letter = "我在山门外等候。".repeat(15);
    const job = start(w, { letter });
    recordReports(w.book, w.me, "真龙" + "曾在北方留下足迹，".repeat(14));
    const saved = parseExtensions(serializeExtensions({ ...w.ext, commissions: w.book })).commissions!;
    expect(saved.jobs.find(x => x.id === job.id)).toMatchObject({ letter, evidence: job.evidence });
    expect(job.evidence!.length).toBeGreaterThan(80);
  });
  it("实物双向交接，缺货不能空手交差", () => {
    const w = game();
    const item = { name: "玉杯", owner: "沈砚", source: "库房", acquiredRound: 0, quantity: 1, category: "other" };
    w.items = [item];
    const j = start(w, { proof: "item", subject: "龙鳞", letter: "请带来一枚龙鳞。", reward: { kind: "item", item: "玉杯" } });
    expect(() => actOnJob(w, j.id, "deliver")).toThrow(/缺少/);
    w.items.push({ ...item, name: "龙鳞", owner: w.me });
    actOnJob(w, j.id, "deliver");
    expect(w.items.map(x => [x.name, x.owner])).toEqual([["龙鳞","沈砚"],["玉杯","岚"]]);
  });
  it("同行与办事要有对应意图和成果，提到目标与失败都不算完成", () => {
    const w = game();
    const j = start(w, { proof: "deed", subject: "商队", verb: "护送", letter: "请护送商队到山门。" });
    const story = "商队已经安稳抵达渡口。";
    recordReports(w.book, "岚", story, { intent: "去找商队", outcome: "gained" });
    recordReports(w.book, "岚", story, { intent: "护送商队", outcome: "blocked" });
    expect(j.evidence).toBeUndefined();
    recordReports(w.book, "岚", story, { intent: "护送商队", outcome: "gained" });
    expect(j.evidence).toContain("抵达");
    expect(actOnJob(w, j.id, "deliver")).toContain("客卿令");
  });
  it("一诺进入原有约定账本，跨节仍可追索", () => {
    const w = game(); deliver(w, { kind: "promise", text: "引荐给山主" });
    expect(inheritCrossChapterMemory(w.ext).promises?.[0]).toMatchObject({ by: "沈砚", to: "岚", what: "引荐给山主", status: "open" });
  });
  it("同一句承诺只核对传音双方，不代替别人销账", () => {
    const w = game(); deliver(w, { kind: "promise", text: "引荐给山主" });
    const p = w.ext.promises![0];
    const out = applyChatDelta({ speaker: "沈砚", viewer: "岚", round: 4, seed: 1,
      promises: [{ ...p, id: "other", by: "远客" }, p], delta: { resolve_promise: { what: "引荐", status: "kept" } } });
    expect(out.promises.map(p => p.status)).toEqual(["open","kept"]);
  });
  it.each([true, false])("凭信核验不泄底、不消耗、不刷好感，伪造=%s", forged => {
    const w = game();
    deliver(w, guest(forged));
    expect(JSON.stringify(boardView(w))).not.toMatch(/forged|伪造|假令/);
    const ext = inheritCrossChapterMemory(serializeExtensions({ ...w.ext, commissions: w.book }));
    w.book = ext.commissions!;
    expect(ext.factions?.[0]?.rank).toBe(forged ? undefined : "永久客卿");
    const name = w.book.seals[0].item;
    expect(() => present(w, name, "远客")).toThrow();
    expect(() => present(w, name + "仿", "柳桐")).toThrow();
    const copy = JSON.stringify(w.items);
    expect(present(w, name, "柳桐")).toContain(forged ? "假令" : "认下");
    present(w, name, "柳桐");
    expect(w.relations.柳桐.level).toBe(forged ? -6 : 5);
    expect(JSON.stringify(w.items)).toBe(copy);
    expect(commissionContext(w.book, w.me)).toContain("柳桐");
  });
  it("普通物品也可出示，同名无出处的仿品不冒认", () => {
    const w = game(); deliver(w, guest(false));
    const item = w.items[0]; item.source = "仿制";
    present(w, item.name, "柳桐");
    expect(w.relations.柳桐).toBeUndefined();
  });
});


describe("听榜中的地点", () => {
  const target = { ...newFace, destination: "照水阁", parent: "桃花宗", letter: "请去桃花宗的照水阁点亮灯笼。" };
  it("揭榜才标图，读档后保留地址，异地不记办事凭据，也不能在别处遥领赏钱", () => {
    const w = game();
    postLetters(w, [target]);
    const j = w.book.jobs[0];
    expect(w.ext.places?.known).not.toContain("照水阁");
    expect(boardView(w).jobs[0]).toMatchObject({ destination: "照水阁", parent: "桃花宗", here: false });
    actOnJob(w, j.id, "take");
    const saved = parseExtensions(serializeExtensions({ ...w.ext, commissions: w.book }));
    expect(saved.places?.parents?.照水阁).toBe("桃花宗");
    expect(saved.commissions?.jobs[0].destination).toBe("照水阁");
    expect(saved.places?.current).toBe("山门");
    const words = "一阵风吹过，廊下的灯笼终于亮了。";
    const turn = { intent: "点亮灯笼", outcome: "gained" } as const;
    recordReports(w.book, w.me, words, { ...turn, place: "山门" });
    expect(j.evidence).toBeUndefined();
    recordReports(w.book, w.me, words, { ...turn, place: "照水阁" });
    expect(j.evidence).toContain("灯笼");
    expect(() => actOnJob(w, j.id, "deliver")).toThrow(/抵达/);
    w.ext.places!.current = "照水阁";
    expect(boardView(w).jobs[0].here).toBe(true);
    expect(actOnJob(w, j.id, "deliver")).toContain("交差");
  });

  it("原有地名不乱改上级，拒绝动作碎片和无依据的地址", () => {
    const w = game();
    w.ext.places!.known.push("照水阁", "桃花宗");
    w.ext.places!.parents = { 照水阁: "桃花宗" };
    expect(candidates(w).destinations).toContainEqual({ name: "照水阁", parent: "桃花宗" });
    for (const destination of ["未知", "不相干的远方", "constructor", "沈砚", "照水阁。"]) {
      expect(() => postLetters(w, [{ ...target, destination }])).toThrow();
    }
    postLetters(w, [{ ...target, parent: "山门" }]);
    expect(w.book.jobs[0].parent).toBe("桃花宗");
  });
  it("来信漏填地址时，只有唯一明确的已知去处可补进地图", () => {
    const w = game();
    w.ext.places!.known.push("照水阁", "桃花宗", "古桥");
    w.ext.places!.parents = { 照水阁: "桃花宗" };
    postLetters(w, [{ ...newFace, letter: "请去照水阁点亮灯笼。" }]);
    expect(w.book.jobs[0]).toMatchObject({ destination: "照水阁", parent: "桃花宗" });
    const y = game();
    y.ext.places!.known.push("照水阁", "古桥");
    postLetters(y, [{ ...newFace, letter: "请去照水阁，再前往古桥，点亮灯笼。" }]);
    expect(y.book.jobs[0].destination).toBeUndefined();
  });
});

