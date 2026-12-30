import { describe, expect, it, vi, beforeEach } from "vitest";
import { palaceCast } from "./palace";
import { makeHousehold, royalSeats } from "./royal-house";
import { guardRanks, guardPosts } from "./palace-access";
import { parseExtensions } from "./session-extensions";
import { visitAction, visitView } from "./town-visit";
import { settleCourtAction } from "./palace-service-server";
import { ruling, parseDecision, needsDecision, type Decision } from "./palace-decision";
import { consultCourt } from "./palace-dialogue";
import { dueForInspection, inspectDue } from "./palace-inspection";
import { inspectUniform, issueUniform } from "./palace-uniform";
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

function decide(body: Record<string, unknown>, d: Partial<Decision> & { target?: string }) {
  Object.defineProperty(body, ruling, {
    value: { outcome: "accept", line: "当事人点了点头。", take: false, invite: false, promote: false, ...d },
  });
  return body;
}

function makeWorld(amount = 500, day = 2, period = 1) {
  let ext: any = { clock: { day, period }, economy: { wallet: { amount, currency: "银两" } } };
  let items: GameItem[] = [];
  const sheets: Record<string, any> = { ...palaceCast({}, me), [me]: { name: me, age: 25, gender: "男", hp: 80, status: { hp: 80 } } };
  Object.assign(sheets, makeHousehold(rows, sheets, me));
  const view = () => visitView(ext, me, sheets, items);
  function go(op: string, extra: Record<string, unknown> = {}, d?: Partial<Decision> & { target?: string }) {
    const body: Record<string, unknown> = { op, revision: view().v.revision, ...extra };
    if (d) decide(body, d);
    const ctx = { ext, round: 2, stateId: "state", items };
    const out =
      op === "enter" || op === "night" || op === "dawn" || op === "wait"
        ? visitAction(ext, me, sheets, body, 2, 0.9, items)
        : settleCourtAction(ctx, me, sheets, body, 0.9);
    ext = parseExtensions(JSON.parse(JSON.stringify({ ...ext, ...out.patch })));
    if ("items" in out && out.items) items = JSON.parse(JSON.stringify(out.items));
    return out.msg;
  }
  go("enter", { venue: "palace" });
  return {
    get: () => ext,
    setExt: (next: any) => { ext = next; },
    bag: () => items,
    setBag: (next: GameItem[]) => { items = next; },
    view,
    go,
    sheets,
  };
}

describe("03 · 招聘、侍卫晋升与验身到期结算", () => {
  beforeEach(() => {
    chatMock.mockReset();
  });

  it("侍卫应募：拒绝/还价不入籍不发衣，接受后官阶统一为宫门亲卫、穿齐制服且不收银封", async () => {
    const w = makeWorld(200);
    const abort = new AbortController().signal;

    // 传入非零银封直接拦截，不调模型
    await expect(consultCourt({ op: "palaceGuard", text: "我有钱让我进", amount: 50 }, w.view(), w.sheets, me, abort)).rejects.toThrow(/银|封|本事|口才/);
    expect(chatMock).not.toHaveBeenCalled();

    // 拒绝
    w.go("palaceGuard", { text: "我想来混口饭吃" }, { outcome: "refuse", take: true, line: "本营不留闲人。" });
    expect(w.view().v.palace.service.role).toBe("");
    expect(w.bag()).toHaveLength(0);
    expect(w.get().economy.wallet.amount).toBe(200);

    // 还价
    w.go("palaceGuard", { text: "我能看门" }, { outcome: "counter", take: true, line: "露两手再谈。" });
    expect(w.view().v.palace.service.role).toBe("");
    expect(w.bag()).toHaveLength(0);
    expect(w.get().economy.wallet.amount).toBe(200);

    // 接受
    w.go("palaceGuard", { text: "曾守北关，愿演一套枪法" }, { outcome: "accept", line: "下盘很稳，准你入籍。" });
    expect(w.view().v.palace.service.role).toBe("guard");
    expect(w.view().v.palace.service.rank).toBe(0);
    expect(w.sheets[me].courtPost).toBe(guardRanks[0]);
    expect(w.view().palace?.access.uniform).toBe("guard");
    expect(w.view().v.room).toBe("garden");
    expect(w.bag().filter((i) => i.craft)).toHaveLength(7);
    expect(w.get().economy.wallet.amount).toBe(200);
  });

  it("侍卫应募：若已提前取得全套亲卫制服，不重复发衣", () => {
    const w = makeWorld(200);
    w.setBag(issueUniform("guard", me, [], 2, 1, 1));
    w.go("palaceGuard", { text: "我自带刀甲前来效力" }, { outcome: "accept", line: "准你入籍。" });
    expect(w.bag().filter((i) => i.craft)).toHaveLength(7);
    expect(w.view().palace?.access.uniform).toBe("guard");
  });

  it("内侍报名：禁止带银封，接受后设第3日到期，不提前扣血，零银说服免验不重复发衣", async () => {
    const w = makeWorld(200, 2, 1);
    const abort = new AbortController().signal;

    // 报名不收银封
    await expect(consultCourt({ op: "palaceApply", text: "想进来当差", amount: 30 }, w.view(), w.sheets, me, abort)).rejects.toThrow(/银|封|不收/);
    expect(chatMock).not.toHaveBeenCalled();

    w.go("palaceApply", { text: "家境贫寒，愿进宫谨守本分" }, { outcome: "accept", line: "先登记候验。" });
    expect(w.view().v.palace.service.role).toBe("pending");
    expect(w.view().v.palace.service.due).toBe(5);
    expect(w.sheets[me].eunuch).not.toBe(true);
    expect(w.sheets[me].hp).toBe(80);
    expect(w.bag().filter((i) => i.craft)).toHaveLength(5);

    // pending 不能无代价取消
    expect(() => w.go("palaceInspection", { choice: "cancel" })).toThrow();

    // 回外朝用零银说服免验（哪怕模型误标 take=true 也不扣款），且不重复发内侍服
    w.go("enter", { venue: "palace", room: "court" });
    w.go("palaceInspection", { choice: "bargain", amount: 0, text: "旧时曾救过掌事亲眷" }, { outcome: "accept", take: true, line: "罢了，替你盖一道假印。" });
    expect(w.view().v.palace.service.role).toBe("false");
    expect(w.view().v.palace.service.due).toBe(0);
    expect(w.get().economy.wallet.amount).toBe(200);
    expect(w.sheets[me].eunuch).not.toBe(true);
    expect(w.bag().filter((i) => i.craft)).toHaveLength(5);
  });

  it("内侍验身商谈：还价与拒绝均不扣款，accept+take 才扣实际提议额，翻脸被抓押公堂", () => {
    const w = makeWorld(200, 2, 1);
    w.go("palaceApply", { text: "来报名" }, { outcome: "accept", line: "登记在册。" });
    w.go("enter", { venue: "palace", room: "court" });

    w.go("palaceInspection", { choice: "bargain", amount: 60, text: "请掌事通融" }, { outcome: "refuse", take: true, line: "少拿银子糊弄我。" });
    expect(w.get().economy.wallet.amount).toBe(200);
    expect(w.view().v.palace.service.role).toBe("pending");

    w.go("palaceInspection", { choice: "bargain", amount: 60, text: "再请掌事高抬贵手" }, { outcome: "counter", take: true, line: "这点诚意不够看。" });
    expect(w.get().economy.wallet.amount).toBe(200);
    expect(w.view().v.palace.service.role).toBe("pending");

    w.go("palaceInspection", { choice: "bargain", amount: 75, text: "愿倾囊报答" }, { outcome: "accept", take: true, line: "收下了，仅此一次。" });
    expect(w.get().economy.wallet.amount).toBe(125);
    expect(w.view().v.palace.service.role).toBe("false");

    // 翻脸被抓
    const w2 = makeWorld(200, 2, 1);
    w2.go("palaceApply", { text: "来报名" }, { outcome: "accept", line: "登记。" });
    w2.go("enter", { venue: "palace", room: "court" });
    w2.go("palaceInspection", { choice: "bargain", amount: 10, text: "威胁掌事" }, { outcome: "caught", line: "竟敢胁迫本官，拿下！" });
    expect(w2.view().v.venue).toBe("justice");
    expect(w2.view().v.palace.service.role).toBe("");
  });

  it("模型超时、中止、空回包、坏 JSON 均不结算且可重试", async () => {
    const w = makeWorld(200);
    const ac = new AbortController();

    // 坏 JSON / 缺字段
    expect(() => parseDecision("{}")).toThrow();
    expect(() => parseDecision('{"outcome":"accept","line":"  "}')).toThrow();
    expect(() => parseDecision('{"outcome":"magic","line":"好"}')).toThrow();

    // 超时抛错
    chatMock.mockRejectedValueOnce(new Error("timeout"));
    await expect(consultCourt({ op: "palaceGuard", text: "展示剑法" }, w.view(), w.sheets, me, ac.signal)).rejects.toThrow(/timeout/);
    expect(w.view().v.palace.service.role).toBe("");

    // 重试成功并绑定目标
    chatMock.mockResolvedValueOnce({ content: JSON.stringify({ outcome: "accept", line: "剑势凌厉，准入。", take: false, invite: false, promote: false }) });
    const retryBody: Record<string, unknown> = { op: "palaceGuard", text: "展示剑法" };
    await consultCourt(retryBody, w.view(), w.sheets, me, ac.signal);
    const d = Reflect.get(retryBody, ruling) as Decision & { target?: string };
    expect(d.outcome).toBe("accept");
    expect(d.target).toBeTruthy();

    // 把已通过 consultCourt 的 body 真正结算
    w.go("palaceGuard", { text: "展示剑法" }, d);
    expect(w.view().v.palace.service.role).toBe("guard");
  });

  it("防冒充上官、防假目标、防 HTTP 伪造 ruling 与问甲记乙", async () => {
    const w = makeWorld(200);
    const abort = new AbortController().signal;

    // 冒充上官（崔奉不是侍卫将领）
    await expect(consultCourt({ op: "palaceGuard", target: "崔奉", text: "我要应募" }, w.view(), w.sheets, me, abort)).rejects.toThrow(/当值|冒名|上官/);
    expect(chatMock).not.toHaveBeenCalled();

    // 冒充内侍掌事（裴鹤年不是内侍掌事）
    await expect(consultCourt({ op: "palaceApply", target: "裴鹤年", text: "我要报名" }, w.view(), w.sheets, me, abort)).rejects.toThrow(/掌事|当值|冒名/);
    expect(chatMock).not.toHaveBeenCalled();

    // HTTP 请求体带普通字符串/对象字段 "ruling" 无裁决权
    expect(() => w.go("palaceGuard", { text: "白混", ruling: { outcome: "accept", line: "假" } })).toThrow(/答复/);

    // 服务端 Symbol ruling 的 target 与实际办理人不符则拒绝（问甲记乙）
    expect(() => w.go("palaceGuard", { text: "冒名" }, { outcome: "accept", target: "路人甲", line: "好" })).toThrow(/一致/);
  });

  it("侍卫营当值、履历、晋升上限、满级、脱装禁差与同日防重", async () => {
    const w = makeWorld(200, 2, 1);
    w.go("palaceGuard", { text: "演练刀阵" }, { outcome: "accept", line: "准为宫门亲卫。" });
    expect(w.view().v.room).toBe("garden");

    // 核对可达房间
    expect(w.view().palace?.allowed).toEqual(expect.arrayContaining(["court", "archive", "garden", "throne"]));
    expect(guardPosts.every((p) => w.view().palace?.allowed.includes(p.room))).toBe(true);

    // rank 0 不能接 rank 1 护送密奏
    w.go("enter", { venue: "palace", room: "throne" });
    expect(() => w.go("palacePost", { task: "escort", text: "我来护奏" }, { outcome: "accept", line: "好" })).toThrow();

    // 脱装后不能当值
    w.go("enter", { venue: "palace", room: "garden" });
    w.go("palaceUniform", { action: "restore" });
    expect(() => w.go("palacePost", { task: "watch", text: "巡查夹道" }, { outcome: "accept", line: "好" })).toThrow(/值服|亲卫/);

    // 重穿并确认 garden 与 throne 的 consultCourt target 与 palacePost 记账人一致
    w.go("palaceUniform", { kind: "guard", action: "wear" });
    const abort = new AbortController().signal;
    chatMock.mockResolvedValueOnce({ content: JSON.stringify({ outcome: "accept", line: "巡查细致，升一级。", take: false, invite: false, promote: true }) });
    const postBody: Record<string, unknown> = { op: "palacePost", task: "watch", text: "逐门核对交班名册并查明漏登者。" };
    await consultCourt(postBody, w.view(), w.sheets, me, abort);
    const pd = Reflect.get(postBody, ruling) as Decision & { target?: string };
    expect(pd.target).toBe(w.view().palace?.service.officer);

    w.go("palacePost", { task: "watch", text: "逐门核对交班名册并查明漏登者。" }, pd);
    expect(w.get().economy.wallet.amount).toBe(216); // 16 + 0*6
    expect(w.view().v.palace.service.rank).toBe(1);
    expect(w.sheets[me].courtPost).toBe(guardRanks[1]);
    expect(w.view().v.palace.service.reports[0]).toContain(pd.target!);

    // 同日重复提交被拒
    expect(() => w.go("palacePost", { task: "watch", text: "再领一次" }, { outcome: "accept", line: "好" })).toThrow(/每日一差|当值/);

    // 逐日升至满级禁军都督（rank 3），满级再 promote 不越界且照发 34
    w.go("dawn");
    w.go("enter", { venue: "palace", room: "throne" });
    w.go("palacePost", { task: "escort", text: "封存证物请核查封泥" }, { outcome: "accept", promote: true, line: "处变不惊，晋为御前统领。" });
    expect(w.view().v.palace.service.rank).toBe(2);
    expect(w.get().economy.wallet.amount).toBe(238); // +22

    w.go("dawn");
    w.go("enter", { venue: "palace", room: "garden" });
    w.go("palacePost", { task: "muster", text: "先救东廊火势，再分兵西廊设卡" }, { outcome: "accept", promote: true, line: "晋禁军都督。" });
    expect(w.view().v.palace.service.rank).toBe(3);
    expect(w.sheets[me].courtPost).toBe(guardRanks[3]);
    expect(w.get().economy.wallet.amount).toBe(266); // +28

    w.go("dawn");
    w.go("enter", { venue: "palace", room: "garden" });
    w.go("palacePost", { task: "muster", text: "再守宫门" }, { outcome: "accept", promote: true, line: "已至顶品，照例赏俸。" });
    expect(w.view().v.palace.service.rank).toBe(3);
    expect(w.sheets[me].courtPost).toBe(guardRanks[3]);
    expect(w.get().economy.wallet.amount).toBe(300); // +34
  });

  it("内侍到期不可逆结算：离宫、跳多日、换装、重载均只结算一次，低血下限0，已有身份不重复扣血", () => {
    const w = makeWorld(200, 2, 1);
    w.go("palaceApply", { text: "自愿报名候验" }, { outcome: "accept", line: "三日后验身。" });
    expect(w.view().v.palace.service.due).toBe(5);

    // 换回常服并离宫到集市，跳多日至第 8 日并深拷贝模拟重载
    w.go("palaceUniform", { action: "restore" });
    w.go("enter", { venue: "market" });
    const reloaded = parseExtensions(JSON.parse(JSON.stringify({ ...w.get(), clock: { day: 8, period: 0 } }))) as any;
    expect(dueForInspection(reloaded)).toBe(true);

    // 首次结算
    const note1 = inspectDue(reloaded, w.sheets);
    expect(note1).toContain("阉人");
    expect(w.sheets[me].eunuch).toBe(true);
    expect(w.sheets[me].hp).toBe(70);
    expect(w.sheets[me].status.hp).toBe(70);
    expect(reloaded.repute.chars[me].marks.filter((m: string) => m === "阉人")).toHaveLength(1);
    expect(reloaded.townVisit.palace.service.role).toBe("sworn");
    expect(reloaded.townVisit.palace.service.due).toBe(0);

    // 重复调用无二次副作用
    expect(dueForInspection(reloaded)).toBe(false);
    expect(inspectDue(reloaded, w.sheets)).toBe("");
    expect(w.sheets[me].hp).toBe(70);
    expect(reloaded.repute.chars[me].marks.filter((m: string) => m === "阉人")).toHaveLength(1);

    // 到期当日严拒 bargain
    const wDue = makeWorld(200, 2, 1);
    wDue.go("palaceApply", { text: "报名" }, { outcome: "accept", line: "登记。" });
    wDue.go("enter", { venue: "palace", room: "court" });
    wDue.setExt({ ...wDue.get(), clock: { day: 5, period: 1 } });
    expect(() => wDue.go("palaceInspection", { choice: "bargain", amount: 50, text: "现在还来得及吗" }, { outcome: "accept", take: true, line: "晚了。" })).toThrow(/验身日|商量/);

    // 生命值下限 0
    const wLow = makeWorld(200, 2, 1);
    wLow.sheets[me].hp = 4;
    wLow.sheets[me].status = { hp: 4 };
    wLow.go("palaceApply", { text: "报名" }, { outcome: "accept", line: "登记。" });
    const extLow = { ...wLow.get(), clock: { day: 6, period: 0 } };
    inspectDue(extLow, wLow.sheets);
    expect(wLow.sheets[me].hp).toBe(0);
    expect(wLow.sheets[me].status.hp).toBe(0);

    // 已有内侍身份报名不重复扣血，直接 sworn
    const wSworn = makeWorld(200, 2, 1);
    wSworn.sheets[me].eunuch = true;
    wSworn.go("palaceApply", { text: "本就是净身之人，前来挂名" }, { outcome: "accept", line: "验明正身，照实入籍。" });
    expect(wSworn.view().v.palace.service.role).toBe("sworn");
    expect(wSworn.view().v.palace.service.due).toBe(0);
    expect(wSworn.sheets[me].hp).toBe(80);
  });

  it("旧 applicant 可确定性取消（不调模型、不扣钱）", () => {
    const w = makeWorld(200, 2, 1);
    const ext = w.get();
    ext.townVisit.palace.service.role = "applicant";
    w.setExt(ext);
    expect(needsDecision({ op: "palaceInspection", choice: "cancel" })).toBe(false);
    w.go("palaceInspection", { choice: "cancel" });
    expect(w.view().v.palace.service.role).toBe("");
    expect(w.get().economy.wallet.amount).toBe(200);
  });
});
