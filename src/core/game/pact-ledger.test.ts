import { describe, expect, it } from "vitest";
import { parseExtensions, serializeExtensions } from "./session-extensions";
import { readBook } from "./commission-book";
import { pactTurn } from "./pact-turn";
import { type Scene, present } from "./commission-actions";
import { purse } from "./commission-sources";
import { readCurrencyAmount } from "./unified-inventory";
import { type Pact, type PactCommand, type PactTerms, pactAction, pactContext, readPacts } from "./pact-ledger";

function game(): Scene {
  return {
    sessionId: "s", chapter: 7, stateId: "st", me: "陆遥", narrative: "", entities: [], round: 3,
    currency: "灵石", snapshot: "{}", causality: {}, relations: {}, book: readBook(),
    items: [
      { name: "封匣", quantity: 1, category: "quest", owner: "闻澜", source: "家传", acquiredRound: 2 },
      { name: "纸灯", quantity: 1, category: "other", owner: "陆遥", source: "街市", acquiredRound: 1 },
    ],
    sheets: {
      陆遥: { isPlayer: true }, 闻澜: { location: "酒楼", role: "掌门", faction: "碧霞宫", money: 100 },
      沈掌事: { status: { location: "照水阁" }, faction: "碧霞宫" }, 镖师: { location: "酒楼", money: 5 },
      掌柜: { location: "酒楼" }, 小二: { location: "客房" }, 远客: { location: "鬼城" },
      亡者: { status: { dead: true } },
    },
    ext: parseExtensions({ places: { current: "酒楼" }, clock: { day: 12, period: 1 },
      economy: { wallet: { currency: "灵石", amount: 80 } } }),
  };
}
function move(w: Scene, next: string) { w.ext.places!.current = next; w.round++; }
function reset(w: Scene) { w.ext = parseExtensions(serializeExtensions(w.ext)); }
function terms(extra: Partial<PactTerms> = {}): PactTerms {
  return { issuer: "闻澜", holder: "陆遥", title: "问路", text: "去照水阁见沈掌事", kind: "visit",
    name: "照水阁", parent: "桃花宗", mode: "escrow", subject: "沈掌事", witnesses: ["掌柜", "小二"],
    reward: { kind: "money", amount: 30 }, ...extra };
}
function step(w: Scene, j: Pact, action: PactCommand["action"], actor = w.me, extra: Partial<PactCommand> = {}) {
  return pactAction(w, { action, actor, id: j.id, version: j.version, ...extra });
}
function sign(w: Scene, extra: Partial<PactTerms> = {}) {
  const t = terms(extra);
  const j = pactAction(w, { action: "draft", actor: t.issuer, terms: t });
  return step(w, j, "agree", t.holder);
}
function amount(w: Scene, n: string) {
  return n === w.me ? w.ext.economy!.wallet.amount : purse(w, n, w.sheets[n]).balance;
}
const dispatch = { kind: "delivery", subject: "封匣", recipient: "沈掌事", returnProof: true } as const;
const reverse = { issuer: "陆遥", holder: "镖师" };

describe("约定草案与付款责任", () => {
  it("途中不得用正文转移签收凭据、复制普通收条或给付旧价，沿途买卖仍入账", () => {
    const w=game(), j=sign(w,{...dispatch,mode:"credit",reward:{kind:"money",amount:20}});
    step(w,j,"pickup");move(w,"照水阁");
    const proof=step(w,j,"perform");
    const guard=pactTurn(w.ext.pacts,w.me,"酒楼",w.round);
    expect(guard.note).toContain("20 灵石");
    expect(guard.allows({name:proof.proof!,operation:"transfer"})).toBe(false);
    expect(guard.allows({name:"盖印收条",operation:"gain"})).toBe(false);
    expect(guard.allows({name:"封匣",operation:"gain"})).toBe(false);
    expect(guard.allows({name:"药草",operation:"gain"})).toBe(true);
    const changes=[{who:w.me,delta:30,reason:"贺九结算送匣酬劳"},{who:w.me,delta:20,reason:"交差"},{who:w.me,delta:-2,reason:"船钱"},{who:w.me,delta:4,reason:"卖药草"}];
    const raw=JSON.stringify({changes});
    expect(JSON.parse(guard.money(raw)!).changes).toEqual(changes.slice(2));
    expect(pactTurn(undefined,w.me,"酒楼",0).money(raw)).toBe(raw);
  });
  it("还价后即使旧话仍说 30，行程和结算提示仍认已签的 20", () => {
    const w = game();
    const t = terms({ ...dispatch, text:"送到照水阁，先谈30灵石" });
    const first = pactAction(w, { action:"draft", actor:w.me, terms:t });
    const counter = step(w, first, "revise", "闻澜", { terms: { ...t, mode:"credit", reward:{ kind:"money",amount:20 } } });
    const signed = step(w, counter, "agree");
    step(w, signed, "pickup");
    const info = pactContext(w.ext.pacts, w.me);
    expect(info).toContain("第2版 · 20 灵石 · 信用担保");
    expect(info).not.toContain("先谈30灵石");
    expect(signed.history?.[0].text).toBe(t.text);
  });
  it("同意仅对当版有效，双方确认前不扣款，原约生效后不再改写", () => {
    const w = game();
    const d = pactAction(w, { action: "draft", actor: "闻澜", terms: terms(), requestId: "草拟" });
    expect(pactAction(w, { action: "draft", actor: "闻澜", terms: terms(), requestId: "草拟" }).id).toBe(d.id);
    const changed = step(w, d, "revise", "陆遥", { terms: terms({ reward: { kind: "money", amount: 40 } }), pending: true });
    expect(changed.agreed).toEqual([]);
    expect(() => step(w, d, "agree", "闻澜")).toThrow(/版本/);
    expect(step(w, changed, "agree", "闻澜").stage).toBe("draft");
    expect(amount(w, "闻澜")).toBe(100);
    const signed = step(w, changed, "agree");
    expect(signed).toMatchObject({ stage: "active", payment: "held", version: 2 });
    expect(amount(w, "闻澜")).toBe(60);
    expect(() => step(w, signed, "revise", "陆遥", { terms: terms() })).toThrow(/封存/);
    expect(() => step(w, signed, "agree")).toThrow();
    expect(amount(w, "闻澜")).toBe(60);
  });

  it("缺钱、死人、私改当事人都不能成约，原账不动", () => {
    const w = game();
    const d = pactAction(w, { action: "draft", actor: "闻澜", terms: terms({ reward: { kind: "money", amount: 101 } }) });
    const before = structuredClone(w);
    expect(() => step(w, d, "agree")).toThrow(/余额/);
    expect(() => step(w, d, "revise", w.me, { terms: terms({ issuer: "镖师" }) })).toThrow(/当事人/);
    expect(() => sign(w, { issuer: "亡者" })).toThrow();
    expect(w).toEqual(before);
  });

  it("同一张榜只有一人能揭，另一个人的另一单可同时在办", () => {
    const w = game();
    const d = pactAction(w, { action: "draft", actor: w.me, terms: terms({ issuer: w.me, holder: "" }) });
    const open = step(w, d, "post");
    expect(amount(w, w.me)).toBe(80);
    expect(step(w, open, "take", "镖师").terms.holder).toBe("镖师");
    expect(() => step(w, open, "take", "掌柜")).toThrow();
    expect(amount(w, w.me)).toBe(50);
    sign(w); sign(w, { name: "鬼城", subject: "鬼城" });
    reset(w);
    expect(w.ext.pacts?.jobs.filter(j => j.stage === "active")).toHaveLength(3);
  });

  it("先付后卷款留下毁约与追债原因，不自动追回，知情范围按实际在场与传话扩散", () => {
    const w = game();
    const j = sign(w, { ...reverse, mode: "advance" });
    expect([amount(w, w.me), amount(w, "镖师")]).toEqual([50, 35]);
    expect(pactContext(w.ext.pacts, "掌柜")).toContain("签下");
    w.sheets.镖师.location = "村口";
    const broken = step(w, j, "breach", "镖师", { reason: "携赏逃走" });
    expect(broken).toMatchObject({ stage: "broken", breacher: "镖师", payment: "paid" });
    expect(pactContext(w.ext.pacts, "掌柜")).not.toContain("毁约");
    expect(pactContext(w.ext.pacts, "小二")).toBe("");
    expect(() => step(w, broken, "tell", w.me, { to: "远客" })).toThrow();
    step(w, broken, "tell", w.me, { to: "掌柜" });
    expect(pactContext(w.ext.pacts, "掌柜")).toContain("携赏逃走");
    expect(pactContext(w.ext.pacts, "远客")).toBe("");
    expect([amount(w, w.me), amount(w, "镖师")]).toEqual([50, 35]);
  });
});

describe("实物、凭据与结账", () => {
  it("送匣后仍须实际返回，凭据不能伪造，重试不会重复加钱或历练", () => {
    const w = game(), j = sign(w, dispatch);
    expect(amount(w, "闻澜")).toBe(70);
    expect(step(w, j, "pickup").picked).toBe(true);
    expect(() => step(w, j, "pickup")).toThrow();
    expect(() => step(w, j, "perform")).toThrow(/抵达/);
    move(w, "照水阁");
    const item = w.items.find(i => i.name === "封匣")!;
    expect(item.owner).toBe(w.me);
    const source = item.source;
    item.source = "同名赝品";
    expect(() => step(w, j, "perform")).toThrow(/原约/);
    item.source = source;
    // 实际推演可能把随身的匣子、收条标记为装备中。
    item.equipped = true;
    w.sheets.沈掌事.status.location = "山门";
    expect(() => step(w, j, "perform")).toThrow(/不在/);
    w.sheets.沈掌事.status.location = "照水阁";
    const proof = step(w, j, "perform");
    expect(proof.stage).toBe("proved");
    expect(w.items.find(i => i.name === "封匣")?.owner).toBe("沈掌事");
    expect(w.items.find(i => i.name === "封匣")?.equipped).toBeFalsy();
    expect(() => step(w, j, "deliver")).toThrow(/当面/);
    reset(w); move(w, "酒楼");
    const receipt = w.items.find(i => i.name === proof.proof)!;
    const mark = receipt.source;
    receipt.source = "伪印";
    expect(() => step(w, j, "deliver")).toThrow(/印记/);
    expect(amount(w, w.me)).toBe(80);
    receipt.source = mark;
    receipt.equipped = true;
    const done = step(w, j, "deliver", w.me, { requestId: "收款" });
    expect(done).toMatchObject({ stage: "done", payment: "paid", xp: 1 });
    expect(w.items.find(i => i.name === proof.proof)?.equipped).toBeFalsy();
    reset(w);
    expect(step(w, j, "deliver", w.me, { requestId: "收款" })).toEqual(done);
    expect(() => step(w, j, "deliver")).toThrow();
    expect(w.ext.townVisit?.street.xp[w.me]).toBe(1);
    expect(readCurrencyAmount(w.items, w.me, w.currency)).toBe(110);
    expect(amount(w, "闻澜")).toBe(70);
    expect(w.items.find(i => i.name === proof.proof)?.owner).toBe("闻澜");
  });

  it("NPC 替玩家送件并返回，信用可以拒付留下债务，事后还债不抹去毁约记录", () => {
    const w = game();
    const j = sign(w, { ...dispatch, ...reverse, mode: "credit", subject: "纸灯" });
    step(w, j, "pickup", "镖师");
    w.sheets.镖师.location = "照水阁";
    step(w, j, "perform", "镖师");
    w.sheets.镖师.location = "酒楼";
    expect(step(w, j, "deliver", "镖师")).toMatchObject({ stage: "due", payment: "owed" });
    const debt = step(w, j, "breach", w.me);
    expect(debt).toMatchObject({ stage: "broken", payment: "owed", breacher: w.me });
    expect(amount(w, w.me)).toBe(80);
    expect(step(w, debt, "pay", w.me)).toMatchObject({ stage: "broken", payment: "paid" });
    expect(() => step(w, debt, "pay", w.me)).toThrow();
    expect([amount(w, w.me), amount(w, "镖师")]).toEqual([50, 35]);
    expect(w.ext.townVisit?.street.xp.镖师).toBe(1);
  });

  it("发榜方不可撤回押赏，受托人仍能办成领赏", () => {
    const w = game(), j = sign(w);
    step(w, j, "breach", "闻澜");
    expect(amount(w, "闻澜")).toBe(70);
    move(w, "照水阁");
    expect(step(w, j, "perform")).toMatchObject({ payment: "paid", breacher: "闻澜" });
    expect(amount(w, w.me)).toBe(110);
  });

  it("押物与货物严格分离，接单人弃单或逾期都只退原件一次", () => {
    const w = game(), j = sign(w, { ...reverse, reward: { kind: "item", item: "纸灯" }, until: 12 });
    expect(w.items.some(i => i.name === "纸灯")).toBe(false);
    reset(w);
    w.ext.clock!.day++;
    expect(() => step(w, j, "perform", "镖师")).toThrow(/期限/);
    expect(step(w, j, "expire").payment).toBe("refunded");
    expect(() => step(w, j, "expire")).toThrow();
    expect(w.items.filter(i => i.name === "纸灯")).toMatchObject([{ owner: w.me, source: "街市", quantity: 1 }]);
    const k = sign(w);
    step(w, k, "breach");
    expect(amount(w, "闻澜")).toBe(100);
  });

  it("采集实物须到点并带回，按原物给付", () => {
    const w = game(), j = sign(w, { kind: "collect", subject: "纸灯", returnProof: true,
      reward: { kind: "item", item: "封匣" } });
    move(w, "照水阁");
    step(w, j, "perform");
    move(w, "酒楼");
    step(w, j, "deliver");
    expect(w.items.find(i => i.name === "纸灯")?.owner).toBe("闻澜");
    expect(w.items.find(i => i.name === "封匣")?.owner).toBe(w.me);
  });

  it("委托人正在赶路时，镖师不能从原址隔空取件", () => {
    const w = game();
    const j = sign(w, { ...reverse, ...dispatch, subject: "纸灯" });
    w.ext.journey = { to: "山门" } as NonNullable<typeof w.ext.journey>;
    expect(() => step(w, j, "pickup", "镖师")).toThrow(/当面/);
    expect(w.items.find(i => i.name === "纸灯")?.owner).toBe(w.me);
    delete w.ext.journey;
    expect(step(w, j, "pickup", "镖师").picked).toBe(true);
  });
  it("缺旧字段的押物仍可读档，交付后只在新物主名下", () => {
    const w = game();
    Reflect.deleteProperty(w.items[0], "source");
    Reflect.deleteProperty(w.items[0], "acquiredRound");
    const j = sign(w, { reward: { kind: "item", item: "封匣" } });
    reset(w);
    expect(w.ext.pacts?.jobs[0].payment).toBe("held");
    move(w, "照水阁");
    step(w, j, "perform");
    expect(w.items.filter(i => i.name === "封匣")).toMatchObject([{ owner: w.me, quantity: 1 }]);
  });

  it("信用承诺入账，客卿身份需授予权，战果不能仅凭玩家声称完成", () => {
    const w = game();
    const promise = sign(w, { kind: "deed", subject: "铜钟", mode: "credit", reward: { kind: "promise", text: "借你一匹快马" } });
    move(w, "照水阁");
    expect(() => step(w, promise, "perform")).toThrow(/战果/);
    step(w, promise, "perform", w.me, { event: "守山人见证铜钟已修好" });
    step(w, promise, "pay", "闻澜");
    expect(w.ext.promises?.at(-1)).toMatchObject({ by: "闻澜", to: w.me, what: "借你一匹快马" });
    const guest = terms({ faction: "碧霞宫", reward: { kind: "guest", forged: false }, mode: "credit" });
    expect(() => sign(w, { ...guest, issuer: "沈掌事" })).toThrow(/授予权/);
    const j = sign(w, guest);
    step(w, j, "perform");
    step(w, j, "pay", "闻澜");
    expect(w.ext.factions?.[0].rank).toBe("永久客卿");
    expect(present(w, w.book.seals[0].item, "沈掌事")).toContain("认下");
  });

  it("老存档无约定，损坏条目不拖垮正常条目", () => {
    const w = game();
    expect(readPacts(null)).toEqual({ jobs: [], sequence: 0 });
    const j = sign(w);
    expect(readPacts({ jobs: [{ title: "少字段" }, j, j] }).jobs).toHaveLength(1);
  });
});

