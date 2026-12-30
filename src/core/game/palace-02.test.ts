import { describe, expect, it, vi, beforeEach } from "vitest";
import { palaceCast } from "./palace";
import { makeHousehold, royalSeats } from "./royal-house";
import { emptyJusticeState, openCase, normalizeJustice } from "./justice";
import { parseExtensions } from "./session-extensions";
import { visitAction, visitView, walkTo, townDestination } from "./town-visit";
import { settleCourtAction } from "./palace-service-server";
import { ruling, type Decision } from "./palace-decision";
import { consultCourt } from "./palace-dialogue";
import { inspectUniform, issueUniform, wearUniform } from "./palace-uniform";
import { craftScene, craftReply, craftSettlement } from "./workshop-story";
import { transact, workshopView } from "./workshop";
import type { GameItem } from "./types";

const chatMock = vi.fn();
vi.mock("@/core/llm/game-client", () => ({
  createLLMClient: () => ({ chat: chatMock }),
  getEffectiveConfig: vi.fn().mockResolvedValue({ writerModel: "mock-model" }),
}));
vi.mock("@/core/llm/town-gemini", () => ({
  townWriter: () => ({ writerModel: "mock-model" }),
}));

const me = "陆岑";
const rows = royalSeats.map((s, i) => ({
  seat: s.id,
  name: "秦" + "一二三四五六七八九十甲乙丙丁戊己庚辛壬癸天地玄黄"[i],
  age: 25,
  price: 8,
  profile: "旧时曾得过公主照应。",
  goal: "打听西殿的动静。",
  disposition: "open",
}));

function decide(body: Record<string, unknown>, d: Partial<Decision>) {
  Object.defineProperty(body, ruling, {
    value: { outcome: "accept", line: "当事人点了点头。", take: false, invite: false, promote: false, ...d } satisfies Decision,
  });
  return body;
}

function makeWorld(amount = 500) {
  let ext: any = { clock: { day: 2, period: 1 }, economy: { wallet: { amount, currency: "银两" } } };
  let items: GameItem[] = [];
  const sheets: Record<string, any> = { ...palaceCast({}, me), [me]: { name: me, age: 25, gender: "男" } };
  Object.assign(sheets, makeHousehold(rows, sheets, me));
  const view = () => visitView(ext, me, sheets, items);
  function go(op: string, extra: Record<string, unknown> = {}, d?: Partial<Decision>) {
    const body: Record<string, unknown> = { op, revision: view().v.revision, ...extra };
    if (d) decide(body, d);
    const ctx = { ext, round: 2, stateId: "state", items };
    const out =
      op === "enter" || op === "night" || op === "dawn" || op === "palaceRoster" || op === "palaceDuty" || op === "palaceTry"
        ? visitAction(ext, me, sheets, body, 2, 0.9, items)
        : settleCourtAction(ctx, me, sheets, body, 0.9);
    ext = parseExtensions(JSON.parse(JSON.stringify({ ...ext, ...out.patch })));
    if ("items" in out && out.items) items = JSON.parse(JSON.stringify(out.items));
    return out.msg;
  }
  go("enter", { venue: "palace" });
  return { get: () => ext, setExt: (next: any) => { ext = next; }, bag: () => items, setBag: (next: GameItem[]) => { items = next; }, view, go, sheets };
}

describe("02 · 宫禁与制服", () => {
  beforeEach(() => {
    chatMock.mockReset();
  });

  it("取消直购与免费巡签，inspectUniform 不再暴露直购价，统一称尚衣局并兼容尚艺局旧件", () => {
    const w = makeWorld();
    expect(() => w.go("palaceUniform", { kind: "guard", action: "buy", amount: 58 })).toThrow(/禁|购买|不卖/);
    expect(() => w.go("palaceDuty")).toThrow(/差遣|凭|资格/);
    expect(w.get().economy.wallet.amount).toBe(500);
    expect(w.bag()).toHaveLength(0);

    const fresh = issueUniform("eunuch", me, [], 2, 1, 1);
    expect(fresh[0].craft?.maker).toBe("尚衣局");
    const info = inspectUniform("eunuch", me, w.sheets[me], fresh) as Record<string, any>;
    expect(info.price).toBeUndefined();
    expect(info.complete).toBe(true);

    // 兼容上一版暂用 maker="尚艺局" 的件
    const legacy = fresh.map((it) => ({ ...it, craft: { ...it.craft!, maker: "尚艺局" } }));
    expect(inspectUniform("eunuch", me, w.sheets[me], legacy).complete).toBe(true);
  });

  it("托内侍潜取：拒绝/还价/失败/过期版本均不扣款，accept+take 才扣，caught 转庭审", () => {
    const w = makeWorld(200);
    const rev = w.view().v.revision;

    // 拒绝不扣款不发衣
    w.go("palaceFetch", { target: "崔奉", kind: "eunuch", amount: 80, text: "帮我取一套内侍服" }, { outcome: "refuse", take: true, line: "休想，我还要保命。" });
    expect(w.get().economy.wallet.amount).toBe(200);
    expect(w.bag()).toHaveLength(0);

    // 还价不扣款不发衣
    w.go("palaceFetch", { target: "崔奉", kind: "eunuch", amount: 80, text: "再加些诚意" }, { outcome: "counter", take: true, line: "这点银子不够冒险。" });
    expect(w.get().economy.wallet.amount).toBe(200);
    expect(w.bag()).toHaveLength(0);

    // 版本过期拒绝
    expect(() => w.go("palaceFetch", { target: "崔奉", kind: "eunuch", amount: 20, text: "快点", revision: rev }, { outcome: "accept", take: true, line: "好。" })).toThrow(/更新/);
    expect(w.get().economy.wallet.amount).toBe(200);

    // 零银说服成功不扣款但发衣
    w.go("palaceFetch", { target: "崔奉", kind: "eunuch", amount: 0, text: "昔年旧情" }, { outcome: "accept", take: false, line: "看在旧情份上给你弄来了。" });
    expect(w.get().economy.wallet.amount).toBe(200);
    expect(inspectUniform("eunuch", me, w.sheets[me], w.bag()).complete).toBe(true);

    // 高价 accept 但 take=false 不扣款
    w.go("palaceFetch", { target: "崔奉", kind: "guard", amount: 90, text: "这套亲卫甲也弄来" }, { outcome: "accept", take: false, line: "银子你留着，算我还你人情。" });
    expect(w.get().economy.wallet.amount).toBe(200);
    expect(inspectUniform("guard", me, w.sheets[me], w.bag()).complete).toBe(true);

    // caught 转庭审
    const caught = makeWorld(200);
    caught.go("palaceFetch", { target: "崔奉", kind: "eunuch", amount: 50, text: "替我偷衣服" }, { outcome: "caught", take: false, line: "来人，有贼！" });
    expect(caught.view().v.venue).toBe("justice");
    expect(caught.get().justice.cases[0].crime).toBe("theft");
    expect(caught.get().justice.cases[0].status).toBe("custody");
    expect(caught.get().economy.wallet.amount).toBe(200);

    // accept + take 扣真实提议额
    const paid = makeWorld(200);
    paid.go("palaceFetch", { target: "崔奉", kind: "eunuch", amount: 35, text: "事成奉上" }, { outcome: "accept", take: true, line: "拿去，别说是我给的。" });
    expect(paid.get().economy.wallet.amount).toBe(165);
    expect(inspectUniform("eunuch", me, paid.sheets[me], paid.bag()).complete).toBe(true);
  });

  it("亲自潜入尚衣局：空手脱身不发衣，被抓转庭审 palace_intrusion，得手发衣", () => {
    const w = makeWorld();
    w.go("palaceRaid", { kind: "eunuch", text: "趁人换班摸进去" }, { outcome: "escape", line: "外头灯亮了，你空手撤回。" });
    expect(w.bag()).toHaveLength(0);

    w.go("palaceRaid", { kind: "eunuch", text: "再摸进尚衣局" }, { outcome: "accept", line: "你卷走了一整套内侍值服。" });
    expect(inspectUniform("eunuch", me, w.sheets[me], w.bag()).complete).toBe(true);

    const w2 = makeWorld();
    w2.go("palaceRaid", { kind: "guard", text: "直撞库房" }, { outcome: "caught", line: "巡卫围了上来！" });
    expect(w2.view().v.venue).toBe("justice");
    expect(w2.get().justice.cases[0].crime).toBe("palace_intrusion");
    expect(w2.get().justice.cases[0].status).toBe("custody");
  });

  it("现场制伏与搜取：处理暴露被捕、昏迷/俘虏/死亡、失衣失效、重复搜取、转赠", () => {
    const w = makeWorld();
    // 目标必须在场且穿值服
    expect(() => w.go("palaceOverpower", { target: "不存在", approach: "stun", text: "偷袭" }, { outcome: "accept" })).toThrow();

    // 制伏失败被抓转庭审
    const caught = makeWorld();
    caught.go("palaceOverpower", { target: "崔奉", approach: "stun", text: "背后敲晕" }, { outcome: "caught", line: "你扑空了，惊动了侍卫！" });
    expect(caught.view().v.venue).toBe("justice");
    expect(caught.get().justice.cases[0].crime).toBe("assault");

    // 击昏后现场搜取，不可重复搜取
    w.go("palaceOverpower", { target: "崔奉", approach: "stun", text: "捂住口鼻放倒" }, { outcome: "accept", line: "崔奉软倒在地。" });
    expect(w.view().palace?.searchable).toContain("崔奉");
    w.go("palaceSearch", { target: "崔奉" });
    expect(w.sheets["崔奉"].courtUniform).toBe("");
    expect(w.view().palace?.searchable).not.toContain("崔奉");
    expect(inspectUniform("eunuch", me, w.sheets[me], w.bag()).complete).toBe(true);
    expect(() => w.go("palaceSearch", { target: "崔奉" })).toThrow(/无可取|只能搜查/);

    // 合法穿戴通行
    w.go("palaceUniform", { kind: "eunuch", action: "wear" });
    expect(w.view().v.room).toBe("garden");
    expect(w.view().palace?.access.uniform).toBe("eunuch");

    // 换回常服收回内苑资格（回到外朝）
    w.go("palaceUniform", { action: "restore" });
    expect(w.view().v.room).toBe("court");
    expect(w.view().palace?.access.uniform).toBe("");

    // 重穿后再通过双坊转赠一件出去，失衣立即失效
    w.go("palaceUniform", { kind: "eunuch", action: "wear" });
    expect(w.view().palace?.access.uniform).toBe("eunuch");
    const hat = w.bag().find((i) => i.craft?.slot === "accessory")!;
    w.sheets["阿七"] = { name: "阿七", age: 22, gender: "男" };
    const extWithParty = { ...w.get(), partyMembers: ["阿七"], townVisit: { ...w.view().v, venue: "merchant-street", room: "cloth" } };
    const gave = transact({ ext: extWithParty, me, sheets: w.sheets, items: w.bag(), round: 2 }, {
      op: "give",
      id: hat.craft!.id,
      target: "阿七",
      address: workshopView({ ext: extWithParty, me, sheets: w.sheets, items: w.bag(), round: 2 }).address,
      revision: workshopView({ ext: extWithParty, me, sheets: w.sheets, items: w.bag(), round: 2 }).revision,
    });
    expect(inspectUniform("eunuch", me, gave.sheets[me], gave.items).complete).toBe(false);
    expect(inspectUniform("eunuch", me, gave.sheets[me], gave.items).active).toBe(false);
  });

  it("被实名通缉者穿戴制服也不能进内苑，直接押往公堂；传闻/未确认悬赏不当通缉", () => {
    const w = makeWorld();
    const unconfirmed = openCase(emptyJusticeState(), { crime: "theft", round: 1, masked: true, identityConfirmed: false, suspectAlias: "影盗" }).state;
    w.setExt({ ...w.get(), justice: unconfirmed });
    expect(w.view().palace?.access.wanted).toBe(false);
    expect(w.view().v.room).toBe("court");

    // 穿好全套但突然实名通缉
    const items = issueUniform("guard", me, [], 2, 1, 1);
    w.setBag(items);
    const confirmed = openCase(emptyJusticeState(), { crime: "theft", round: 1, identityConfirmed: true }).state;
    w.setExt({ ...w.get(), justice: confirmed });
    // walkTo 必须把 justice 一起带回
    const walked = walkTo({ ...w.get(), townVisit: { venue: "market", room: "" } }, townDestination("我走进皇宫", undefined), me, w.sheets, items);
    expect(walked.townVisit.venue).toBe("justice");
    expect(walked.justice.cases[0].status).toBe("custody");
    expect(walked.justice.litigation.trials[0].caseRef).toBe(confirmed.cases[0].id);

    // 即使已在门外，尝试穿衣也不能绕过通缉进内苑
    w.go("palaceUniform", { kind: "guard", action: "wear" });
    expect(w.view().v.venue).toBe("justice");
    expect(w.get().justice.cases[0].status).toBe("custody");
  });

  it("私订宫服属重罪而非硬禁：选错人会被举报立案不扣款，选对合作之人可接单报价", () => {
    const sheets: Record<string, any> = { [me]: { name: me, age: 25, gender: "男" }, 锦娘: { name: "锦娘", age: 36, gender: "女", location: "落石镇", relationState: { axes: { trust: 10, fear: 20 } } } };
    const ext: any = { clock: { day: 2, period: 1 }, economy: { wallet: { amount: 200, currency: "银两" } }, townVisit: { venue: "merchant-street", room: "cloth", revision: 1 } };
    const baseCtx = { ext, me, sheets, round: 2, items: [] as GameItem[] };

    // 询问不立案
    const askScene = craftScene(baseCtx, "你这能不能做内侍袍？")!;
    const askReply = craftReply(askScene, undefined, "官府禁止，不敢做。");
    const afterAsk = craftSettlement(structuredClone(baseCtx), askReply);
    expect(afterAsk.ext.justice?.cases?.length || 0).toBe(0);
    expect(afterAsk.ext.economy.wallet.amount).toBe(200);

    // 选错人（低信任）私订宫服 -> 拒接并举报立重罪案（severity=3）、不扣款、不生成订单
    const orderScene = craftScene(baseCtx, "给我订做一件绛色团花束带袍")!;
    const orderReply = craftReply(orderScene, { name: "绛色团花束带袍", slot: "outer", needs: ["净布", "丝线"], method: "照着内侍样式裁制" });
    const afterOrder = craftSettlement(structuredClone(baseCtx), orderReply);
    expect(afterOrder.ext.justice.cases).toHaveLength(1);
    expect(afterOrder.ext.justice.cases[0].crime).toBe("palace_tailoring");
    expect(afterOrder.ext.justice.cases[0].severity).toBe(3);
    expect(afterOrder.ext.justice.cases[0].evidence[0].witnessName).toBe(orderScene.maker);
    expect(afterOrder.ext.economy.wallet.amount).toBe(200);
    expect(afterOrder.ext.workshops?.shops?.[0]?.orders?.length || 0).toBe(0);
    expect(afterOrder.ext.workshops?.shops?.[0]?.quote).toBeUndefined();

    // 再次重复私订不重复开案
    const again = craftSettlement(structuredClone(afterOrder), craftReply(craftScene(afterOrder, "给我订做一件绛色团花束带袍")!, { name: "绛色团花束带袍", slot: "outer", needs: ["净布", "丝线"], method: "照着内侍样式裁制" }));
    expect(normalizeJustice(again.ext.justice).cases).toHaveLength(1);

    // 选对合作之人（高信任/已说服）私订宫服 -> 允许接单报价，提示重罪风险
    const allySheets = { [me]: { name: me, age: 25, gender: "男" }, 锦娘: { name: "锦娘", age: 36, gender: "女", location: "落石镇", relationState: { axes: { trust: 80, fear: 0 }, persuaded: true } } };
    const allyCtx = { ext: structuredClone(ext), me, sheets: allySheets, round: 2, items: [] as GameItem[] };
    const allyScene = craftScene(allyCtx, "给我订做一件绛色团花束带袍")!;
    const allyReply = craftReply(allyScene, { name: "绛色团花束带袍", slot: "outer", needs: ["净布", "丝线"], method: "照着内侍样式裁制" });
    const afterAlly = craftSettlement(allyCtx, allyReply);
    expect(afterAlly.ext.justice?.cases?.length || 0).toBe(0);
    expect(afterAlly.ext.workshops?.shops?.[0]?.quote?.name).toBe("绛色团花束带袍");
  });

  it("制式宫服允许赠送与售卖，但遇错对象会收下后举报立重罪案，选对人则保密", () => {
    const sheets: Record<string, any> = {
      [me]: { name: me, age: 25, gender: "男" },
      阿七: { name: "阿七", age: 22, gender: "男", relationState: { axes: { trust: 5, fear: 10 } } },
      锦娘: { name: "锦娘", age: 36, gender: "女", relationState: { axes: { trust: 80, fear: 0 }, persuaded: true } },
    };
    const items = issueUniform("eunuch", me, [], 2, 1, 1);
    const dressed = wearUniform("eunuch", me, sheets[me], items);
    sheets[me] = dressed.sheet;
    const ext: any = {
      clock: { day: 2, period: 1 },
      economy: { wallet: { amount: 200, currency: "银两" } },
      partyMembers: ["阿七"],
      townVisit: { venue: "merchant-street", room: "cloth", revision: 1 },
    };
    // 赠给低信任对象：对方收下（你失衣失效）后反手举报重罪
    const c1 = { ext: structuredClone(ext), me, sheets: structuredClone(sheets), items: structuredClone(dressed.items), round: 2 };
    const v1 = workshopView(c1);
    const gave = transact(c1, { op: "give", id: dressed.items[0].craft!.id, target: "阿七", address: v1.address, revision: v1.revision });
    expect(inspectUniform("eunuch", me, gave.sheets[me], gave.items).complete).toBe(false);
    expect(gave.ext.justice.cases).toHaveLength(1);
    expect(gave.ext.justice.cases[0].crime).toBe("palace_tailoring");
    expect(gave.ext.justice.cases[0].severity).toBe(3);
    expect(gave.ext.justice.cases[0].evidence[0].witnessName).toBe("阿七");

    // 卖给可合作掌柜：交割成功、失衣失效、不报官
    const c2 = { ext: structuredClone(ext), me, sheets: structuredClone(sheets), items: structuredClone(dressed.items), round: 2 };
    const v2 = workshopView(c2);
    const sold = transact(c2, { op: "sell", id: dressed.items[1].craft!.id, address: v2.address, revision: v2.revision });
    expect(sold.items.find((i) => i.craft?.id === dressed.items[1].craft!.id)?.owner).toBe("锦娘");
    expect(inspectUniform("eunuch", me, sold.sheets[me], sold.items).complete).toBe(false);
    expect(sold.ext.justice?.cases?.length || 0).toBe(0);
    expect(sold.message).toMatch(/保密/);

    // 卖给低信任掌柜：照样成交但对方收下后举报你
    const c3 = structuredClone(c2);
    c3.sheets["锦娘"].relationState = { axes: { trust: 5, fear: 30 }, persuaded: false };
    c3.ext.workshops = undefined;
    const v3 = workshopView(c3);
    const soldTrap = transact(c3, { op: "sell", id: dressed.items[1].craft!.id, address: v3.address, revision: v3.revision });
    expect(soldTrap.ext.justice.cases[0].crime).toBe("palace_tailoring");
    expect(soldTrap.ext.justice.cases[0].evidence[0].witnessName).toBe("锦娘");
  });

  it("consultCourt 前置拦截假目标与非内侍目标，不浪费模型调用", async () => {
    const w = makeWorld();
    const abort = new AbortController().signal;
    await expect(consultCourt({ op: "palaceFetch", target: "裴鹤年", kind: "eunuch", text: "去偷衣服", amount: 10 }, w.view(), w.sheets, me, abort)).rejects.toThrow(/内侍/);
    expect(chatMock).not.toHaveBeenCalled();

    // 正常目标走模型，高价仍可被拒绝
    chatMock.mockResolvedValueOnce({ content: JSON.stringify({ outcome: "refuse", line: "给再多也不干。", take: false, invite: false, promote: false }) });
    const body: Record<string, unknown> = { op: "palaceFetch", target: "崔奉", kind: "eunuch", text: "我出重金", amount: 200 };
    await consultCourt(body, w.view(), w.sheets, me, abort);
    expect(chatMock).toHaveBeenCalledTimes(1);
    expect(Reflect.get(body, ruling).outcome).toBe("refuse");
  });

  it("旧档重载：缺少 courtUniform 时仍按真实持有与穿戴判定", () => {
    const w = makeWorld();
    const savedItems = issueUniform("eunuch", me, [], 1, 1, 1);
    const worn = wearUniform("eunuch", me, w.sheets[me], savedItems);
    w.sheets[me] = worn.sheet;
    const rawExt = JSON.parse(JSON.stringify({ clock: { day: 3, period: 0 }, townVisit: { venue: "palace", room: "garden", palace: { day: 1, holder: me, allowed: ["court", "garden"] } } }));
    const reloaded = parseExtensions(rawExt);
    expect(visitView(reloaded, me, w.sheets, worn.items).palace?.access.uniform).toBe("eunuch");
    // 旧档若无衣物，哪怕旧 allowed 里写着 garden/throne 也必须重算收回
    expect(visitView(reloaded, me, w.sheets, []).palace?.allowed).toEqual(["court", "archive", "training"]);
  });
});
