import { describe, expect, it, vi, beforeEach } from "vitest";
import { palaceCast } from "./palace";
import { makeHousehold, royalSeats } from "./royal-house";
import { parseExtensions } from "./session-extensions";
import { visitAction, visitView } from "./town-visit";
import { settleCourtAction } from "./palace-service-server";
import { consultCourt } from "./palace-dialogue";
import { selectionRuling } from "./palace-decision";
import { parseSelectionDecision, selectionSchedule, generateSelectionBatch } from "./palace-selection";
import { inspectUniform } from "./palace-uniform";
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

function makeWorld(day = 1, period = 1) {
  let ext: any = { clock: { day, period }, economy: { wallet: { amount: 200, currency: "银两" } } };
  let items: GameItem[] = [];
  const sheets: Record<string, any> = { ...palaceCast({}, me), [me]: { name: me, age: 25, gender: "男", skills: ["刀法"] } };
  Object.assign(sheets, makeHousehold(rows, sheets, me));
  const view = () => visitView(ext, me, sheets, items);
  function go(op: string, extra: Record<string, unknown> = {}, rulingVal?: unknown) {
    const body: Record<string, unknown> = { op, revision: view().v.revision, ...extra };
    if (rulingVal) Object.defineProperty(body, selectionRuling, { value: rulingVal });
    const ctx = { ext, round: 2, stateId: "state", items };
    const out = op === "enter" ? visitAction(ext, me, sheets, body, 2, 0.9, items) : settleCourtAction(ctx, me, sheets, body, 0.9);
    ext = parseExtensions(JSON.parse(JSON.stringify({ ...ext, ...out.patch })));
    if ("items" in out && out.items) items = JSON.parse(JSON.stringify(out.items));
    return out.msg;
  }
  go("enter", { venue: "palace" });
  return { get: () => ext, bag: () => items, view, go, sheets };
}

describe("集体选拔 · 侍卫 6 进 2 / 内侍 6 进 4", () => {
  beforeEach(() => chatMock.mockReset());

  it("特定开放时间准确判定：侍卫每 3 日白日，内侍每 2 日白日，入夜关闭", () => {
    expect(selectionSchedule("guard", { day: 1, period: 0 }).open).toBe(true);
    expect(selectionSchedule("guard", { day: 1, period: 5 }).open).toBe(false);
    expect(selectionSchedule("guard", { day: 2, period: 0 }).open).toBe(false);
    expect(selectionSchedule("guard", { day: 2, period: 0 }).nextDay).toBe(4);
    expect(selectionSchedule("guard", { day: 4, period: 1 }).open).toBe(true);

    expect(selectionSchedule("eunuch", { day: 1, period: 1 }).open).toBe(true);
    expect(selectionSchedule("eunuch", { day: 2, period: 1 }).open).toBe(false);
    expect(selectionSchedule("eunuch", { day: 2, period: 1 }).nextDay).toBe(3);
    expect(selectionSchedule("eunuch", { day: 3, period: 0 }).open).toBe(true);

    const closed = makeWorld(2, 1);
    expect(() => closed.go("palaceSelectBatch", { track: "guard" })).toThrow(/下次在第 4 日/);
    expect(() => closed.go("palaceSelectBatch", { track: "eunuch" })).toThrow(/下次在第 3 日/);
  });

  it("同批生成 6 名候选（玩家 + 5 名随机 NPC），无重名且同日刷新不跳人", () => {
    const w = makeWorld(4, 1);
    w.go("palaceSelectBatch", { track: "guard" });
    const first = w.view().v.palace.service.selection!;
    expect(first.candidates).toHaveLength(6);
    expect(first.quota).toBe(2);
    expect(new Set(first.candidates.map((c) => c.name)).size).toBe(6);
    expect(first.candidates.filter((c) => c.isPlayer)).toHaveLength(1);
    // 再次调用锁定不变
    w.go("palaceSelectBatch", { track: "guard" });
    expect(w.view().v.palace.service.selection!.candidates.map((c) => c.name)).toEqual(first.candidates.map((c) => c.name));
    // 避开已有角色卡姓名
    for (const c of first.candidates.filter((x) => !x.isPlayer)) {
      expect(Object.hasOwn(w.sheets, c.name)).toBe(false);
    }
    // 内侍批次 6 进 4 更宽松
    expect(generateSelectionBatch("eunuch", 3, me, w.sheets)).toHaveLength(6);
  });

  it("parseSelectionDecision 严格拦截缺人、编造人名、重复人名与超额录取", () => {
    const names = ["陆岑", "甲", "乙", "丙", "丁", "戊"];
    const makeRow = (name: string, status: string) => ({ name, status, post: "宫门亲卫", comment: "评语" });
    expect(() => parseSelectionDecision(JSON.stringify({ summary: "总评", results: names.slice(0, 5).map((n) => makeRow(n, "rejected")) }), names, 2)).toThrow(/未分派完/);
    expect(() => parseSelectionDecision(JSON.stringify({ summary: "总评", results: [...names.slice(0, 5).map((n) => makeRow(n, "rejected")), makeRow("假人", "admitted")] }), names, 2)).toThrow(/编造|不符/);
    expect(() => parseSelectionDecision(JSON.stringify({ summary: "总评", results: names.map((n, i) => makeRow(n, i < 3 ? "admitted" : "rejected")) }), names, 2)).toThrow(/超出名额/);
    const ok = parseSelectionDecision(JSON.stringify({ summary: "择优录取二人。", results: names.map((n, i) => makeRow(n, i < 2 ? "admitted" : i === 2 ? "waitlist" : "rejected")) }), names, 2);
    expect(ok.results.filter((r) => r.status === "admitted")).toHaveLength(2);
  });

  it("侍卫 6 进 2 一次 LLM 集体考核：拒绝夹带银封；完整分派后录取发全套 7 件亲卫服上班，落选者不发衣不入籍", async () => {
    const w = makeWorld(4, 1);
    w.go("palaceSelectBatch", { track: "guard" });
    const sel = w.view().v.palace.service.selection!;
    const abort = new AbortController().signal;

    // 禁止银封
    await expect(consultCourt({ op: "palaceSelection", track: "guard", text: "我会刀法", amount: 50 }, w.view(), w.sheets, me, abort)).rejects.toThrow(/不收银封/);
    expect(chatMock).not.toHaveBeenCalled();

    // 一次 LLM 集体裁决（录取玩家和第 2 名 NPC）
    const results = sel.candidates.map((c, i) => ({
      name: c.name,
      status: i < 2 ? "admitted" : i === 2 ? "waitlist" : "rejected",
      post: "宫门亲卫",
      comment: i < 2 ? "身手利落，言辞有章法。" : "火候尚浅。",
    }));
    chatMock.mockResolvedValueOnce({ content: JSON.stringify({ summary: "六人同考，录取二人。", results }) });
    const body: Record<string, unknown> = { op: "palaceSelection", track: "guard", text: "演练一套刀法并说明验牒原则。" };
    await consultCourt(body, w.view(), w.sheets, me, abort);
    expect(chatMock).toHaveBeenCalledTimes(1);

    const msg = w.go("palaceSelection", { track: "guard", text: "演练一套刀法并说明验牒原则。" }, Reflect.get(body, selectionRuling));
    expect(msg).toContain("录取");
    expect(w.view().v.palace.service.role).toBe("guard");
    expect(w.view().v.palace.service.selection!.status).toBe("done");
    expect(inspectUniform("guard", me, w.sheets[me], w.bag()).active).toBe(true);
    expect(w.view().v.room).toBe("garden");
    // 同批录取的 NPC 也入籍角色卡，落选者不入籍
    expect(w.sheets[sel.candidates[1].name]?.courtUniform).toBe("guard");
    expect(w.sheets[sel.candidates[3].name]).toBeUndefined();

    // 夜间进入练武场/侍卫营房：沈执衡值守清醒，其余卸甲侍卫（含录取 NPC）进入熟睡名单
    const nightView = visitView({ ...w.get(), clock: { day: 4, period: 5, clockVersion: 2 }, townVisit: { ...w.view().v, venue: "palace", room: "training" } }, me, w.sheets, w.bag());
    expect(nightView.palace?.awake).toContain("沈执衡");
    expect(nightView.sleeping).toContain(sel.candidates[1].name);
    expect(nightView.sleepScene.active).toBe(true);
    expect(nightView.sleepScene.backdrop).toBe("/weaver/ward/night/guest.webp");
  });

  it("侍卫选拔落选时不发衣不入籍；内侍 6 进 4 录取入候验簿并明示第 3 日验身到期", () => {
    const lose = makeWorld(4, 1);
    lose.go("palaceSelectBatch", { track: "guard" });
    const cands = lose.view().v.palace.service.selection!.candidates;
    const lostResults = cands.map((c, i) => ({
      name: c.name,
      status: i === 1 || i === 2 ? "admitted" : "rejected",
      post: "宫门亲卫",
      comment: i === 0 ? "临场露怯。" : "合格。",
    }));
    lose.go("palaceSelection", { track: "guard", text: "胡乱挥两刀" }, { summary: "另择二人。", results: lostResults, target: lose.view().palace!.service.officer });
    expect(lose.view().v.palace.service.role).toBe("");
    expect(lose.bag()).toHaveLength(0);
    expect(lose.view().v.palace.service.selection!.status).toBe("done");

    const eun = makeWorld(3, 1);
    eun.go("palaceSelectBatch", { track: "eunuch" });
    const ec = eun.view().v.palace.service.selection!.candidates;
    expect(eun.view().v.palace.service.selection!.quota).toBe(4);
    const eRes = ec.map((c, i) => ({
      name: c.name,
      status: i < 4 ? "admitted" : "rejected",
      post: "内侍随侍",
      comment: i < 4 ? "守规矩，可入候验簿。" : "口无遮拦。",
    }));
    const msg = eun.go("palaceSelection", { track: "eunuch", text: "为人踏实，听凭差遣。" }, { summary: "内廷从宽录取四人。", results: eRes, target: eun.view().palace!.service.clerk });
    expect(eun.view().v.palace.service.role).toBe("pending");
    expect(eun.view().v.palace.service.due).toBe(6);
    expect(msg).toContain("第 6 日");
    expect(inspectUniform("eunuch", me, eun.sheets[me], eun.bag()).active).toBe(true);
  });
});
