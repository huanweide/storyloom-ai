import { describe, expect, it } from "vitest";
import { brothelSheetsSeed, emptyBrothelState } from "./brothel";
import type { RainState } from "./rain-house";
import { visitState } from "./town-visit";
import { inference, worldStep, worldView } from "./rain-world";

function seat(name = "柳眠", only = true) {
  const s: RainState = {
    session: "西窗", round: 3, me: "阿青",
    sheets: { ...brothelSheetsSeed(), 阿青: { name: "阿青", age: 25, gender: "女" } },
    ext: {
      brothel: { ...emptyBrothelState(), entered: true },
      townVisit: visitState({ venue: "brothel", room: "hall" }),
      clock: { day: 1, period: 2 }, economy: { wallet: { amount: 500, currency: "文" } },
    },
  };
  if (only) s.sheets[name].artOnly = true;
  worldStep(s, { op: "hall_book", name, id: "arts" });
  s.ext.townVisit.room = "chamber";
  return s;
}
const show = (s: RainState) => worldStep(s, { op: "parlor", id: "show", name: s.sheets.阿青.rainCareer.seat.name });
const ask = { op: "confide", name: "柳眠" };
const listing = { op: "listing", name: "柳眠" };
const talk = { op: "talk", name: "柳眠", text: "只说给你听的归乡旧事" };
const closer = { op: "invite", name: "柳眠" };
const yes = { consent: true, reply: "好，随我来。" };
function inside() {
  const s = seat();
  show(s);
  worldStep(s, ask, yes);
  return s;
}

describe("琴席与内房", () => {
  it("枕边消息只摘对方说过的原句，保留说话人", () => {
    const s = inside();
    const reply = "听说渡口昨夜收到一封密信";
    worldStep(s,talk,{reply,clue:"这句并未说出口"});
    expect(worldView(s).book).toMatchObject([{claim:reply,source:"柳眠",channel:"枕边"}]);
  });
  it("明码琴席不再问好感，重放、重复点席与散席都不重扣", () => {
    const s = seat();
    s.sheets.阿青.rainCareer.seat.score = 0;
    show(s);
    expect(() => show(s)).toThrow();
    expect(() => worldStep(s, { op: "book", name: "柳眠" })).toThrow();
    worldStep(s, { op: "finish" });
    expect(worldView(s).balance).toBe(440);
    expect(s.ext.brothel.ledger.filter((r: any) => r.amount === 60)).toHaveLength(1);
  });
  it("点席即入楼账，提前散席也不漏记或重复入账", () => {
    const s = seat();
    const income = () => s.ext.brothel.ledger.filter((row: any) => row.amount === 60 && row.note.includes("柳眠"));
    expect(income()).toHaveLength(1);
    worldStep(s, { op: "cancel" });
    expect(income()).toHaveLength(1);
    expect(worldView(s).balance).toBe(440);
  });
  it("琴席先行，赴约只同意内房谈心，后续亲近另问，回席不换牌", () => {
    const s = seat();
    expect(() => worldStep(s, ask, yes)).toThrow();
    show(s);
    expect(inference(s, ask)?.context.npc).toBe("柳眠");
    worldStep(s, ask, yes);
    expect(worldView(s).seat).toMatchObject({ inner: true, agreed: false, only: true });
    expect(worldView(s).moves).toEqual([]);
    expect(() => worldStep(s, closer, yes)).toThrow();
    expect(() => worldStep(s, { op: "parlor", id: "tea", name: "柳眠" })).toThrow();
    worldStep(s, talk, { reply: "我记住了。" });
    expect(inference(s, closer)?.context.npc).toBe("柳眠");
    worldStep(s, closer, yes);
    expect(worldView(s).seat?.agreed).toBe(true);
    expect(s.sheets.柳眠.artOnly).toBe(true);
    worldStep(s, { op: "stop" });
    expect(worldView(s).seat).toMatchObject({ inner: false, only: true, agreed: false });
    expect(worldView(s).seat?.lines.some(l => l.text === talk.text)).toBe(false);
    expect(worldView(s).balance).toBe(440);
    expect(s.ext.npcEvents.some((e: any) => e.line.includes("内房") && e.knownBy.length === 2)).toBe(true);
  });
  it("角色另行表示换牌才更改下次挂牌，当前清席照旧", () => {
    const s = inside();
    expect(() => worldStep(s, listing, { listing: "open" })).toThrow();
    worldStep(s, talk, { listing: "open", reply: "我听见了。" });
    expect(s.sheets.柳眠.artOnly).toBe(true);
    expect(inference(s, listing)?.context.npc).toBe("柳眠");
    const forged = structuredClone(s);
    worldStep(forged, { ...listing, listing: "open", consent: true, text: "改挂牌" });
    expect(forged.sheets.柳眠.artOnly).toBe(true);
    worldStep(s, listing, { listing: "open", reply: "从明日起，我也接雅席。" });
    expect(worldView(s).seat?.only).toBe(true);
    expect(s.sheets.柳眠.artOnly).toBe(false);
    expect(() => worldStep(s, listing, { listing: "arts", reply: "只接清席。" })).toThrow();
    worldStep(s, { op: "finish" });
    expect(worldView(s).performers.find(p => p.name === "柳眠")?.only).toBe(false);
    expect(worldView(s).balance).toBe(440);
  });
  it("拒邀或中途叫停均能回到琴席，不能重提", () => {
    const s = seat();
    show(s);
    worldStep(s, ask, { consent: false });
    expect(() => worldStep(s, ask, yes)).toThrow();
    const t = inside();
    worldStep(t, talk, { consent: false });
    expect(worldView(t).seat).toMatchObject({ inner: false, agreed: false });
    expect(() => worldStep(t, ask, yes)).toThrow();
    worldStep(t, { op: "parlor", name: "柳眠", id: "tea" });
  });
  it("白蘅的旧约照旧，不能从邀谈绕开", () => {
    const s = seat("白蘅", false);
    show(s);
    expect(() => worldStep(s, { op: "confide", name: "白蘅" }, yes)).toThrow(/白蘅/);
    expect(worldView(s).balance).toBe(320);
  });
  it("八件不同见闻和旧交情达到白蘅原有要求以后才可应邀", () => {
    const s = seat("白蘅", false);
    show(s);
    const invite = { op: "confide", name: "白蘅" };
    for (let i = 0; i < 8; i++) {
      expect(() => inference(s, invite)).toThrow(/白蘅/);
      worldStep(s, { op: "talk", name: "白蘅", text: "城西听来的第" + i + "件事" },
        { topic: "见闻" + i, delta: 24, reply: "再讲一件。" });
    }
    expect(worldView(s).topics).toBe(8);
    expect(inference(s, invite)?.context.npc).toBe("白蘅");
    worldStep(s, invite, yes);
    expect(worldView(s).seat).toMatchObject({ name: "白蘅", inner: true, agreed: false });
    expect(worldView(s).balance).toBe(320);
  });
  it("再见时轮值客座保留本人换过的牌，仍须重新问约", () => {
    const s = seat();
    worldStep(s, { op: "cancel" });
    s.ext.townVisit.room = "hall";
    let name = "";
    for (let d = 1; d <= 4 && !name; d++) {
      s.ext.clock.day = d;
      name = worldView(s).performers.find(x => x.guest && x.only)?.name ?? "";
    }
    expect(name).not.toBe("");
    worldStep(s, { op: "hall_book", id: "arts", name });
    s.ext.townVisit.room = "chamber";
    show(s);
    worldStep(s, { ...ask, name }, yes);
    worldStep(s, { ...talk, name }, yes);
    worldStep(s, { ...listing, name }, { listing: "open", reply: "我往后也接雅席。" });
    worldStep(s, { ...closer, name }, yes);
    worldStep(s, { op: "finish" });
    s.ext.townVisit.room = "hall";
    expect(worldView(s).performers.find(x => x.name === name)?.only).toBe(false);
    worldStep(s, { op: "hall_book", id: "open", name });
    expect(worldView(s).seat).toMatchObject({ name, inner: false, agreed: false, only: false });
    expect(worldView(s).moves).toEqual([]);
  });
  it("正式花厅的琴席不能跳过琴曲，不能用提早私邀替代履约", () => {
    const s = seat("柳眠", false);
    worldStep(s, { op: "cancel" });
    s.ext.townVisit.room = "hall";
    worldStep(s, { op: "hall_book", id: "open", name: "柳眠" });
    s.ext.townVisit.room = "chamber";
    expect(() => inference(s, closer)).toThrow();
    expect(() => worldStep(s, closer, yes)).toThrow();
    show(s);
    expect(worldView(s).balance).toBe(380);
  });
  it.each([{ age: 17 } , { sleeping: true }, { drunk: true }, { fainted: true }, { sedated: true }, { imprisoned: true }])(
    "双方当前都须成年、清醒、自主 %j", state => {
      for (const person of ["柳眠", "阿青"]) {
        const s = seat();
        show(s);
        Object.assign(s.sheets[person], state);
        expect(worldView(s).seat?.canClose).toBe(false);
        expect(() => inference(s, ask)).toThrow();
        expect(() => worldStep(s, ask, yes)).toThrow();
      }
    });
  it("入房后变为昏睡，旧按钮和模型请求都失效", () => {
    const s = inside();
    worldStep(s, talk, { reply: "我听着。" });
    s.ext.townVisit.night.sedated = ["柳眠"];
    expect(worldView(s).seat?.inner).toBe(false);
    expect(() => inference(s, closer)).toThrow();
    expect(() => worldStep(s, closer, yes)).toThrow();
  });
});
