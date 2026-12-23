import { describe, expect, it } from "vitest";
import {
  acceptTrade,
  applyTransferToItems,
  breachContract,
  BREACH_REPUTATION_DELTA,
  clampReputation,
  createTrade,
  DEFAULT_REPUTATION,
  describeTradeState,
  normOath,
  oathLabel,
  proposeCounter,
  rejectTrade,
  reputationTier,
  sealContract,
  SEAL_REPUTATION_REWARD,
  TradeError,
  tradeStatusLabel,
} from "./trade";
import type { TradeOffer, TradeState } from "./trade";

/** 造一手报价；at 缺省按手数递增 */
function mkOffer(from: string, patch: Partial<TradeOffer> = {}, at = 1000): TradeOffer {
  return { id: `o-${from}-${at}`, from, give: [], want: [], at, ...patch };
}

/** 直接拼一个 accepted 的 state（用于单独测 seal / breach 的方向与誓约分支） */
function acceptedState(a: string, b: string, last: Partial<TradeOffer>, acceptBy: string): TradeState {
  const base = createTrade({
    id: "t-base",
    a,
    b,
    offer: mkOffer(a, { give: ["甲礼"], want: ["乙礼"], at: 100 }),
  });
  const countered = proposeCounter(base, mkOffer(b, { ...last, at: 200 }));
  return acceptTrade(countered, acceptBy, 3);
}

describe("trade 内核：讨价还价 → 同意 → 封契", () => {
  const opening = mkOffer(
    "阮白",
    {
      id: "o1",
      give: ["神剑「斩月」"],
      want: ["九转还魂丹"],
      terms: ["我欠你人情，替你杀一个人"],
      oath: "heavenly",
      at: 1000,
    },
    1000
  );

  it("createTrade 开局：校验双方、报价人；状态 open；轮次 1；不可变", () => {
    const base = createTrade({ id: "trade-1", a: "阮白", b: "墨渊", offer: opening, round: 1 });
    expect(base.status).toBe("open");
    expect(base.oath).toBe("heavenly");
    expect(base.round).toBe(1);
    expect(base.rounds).toHaveLength(1);
    expect(base.rounds[0].give).toEqual(["神剑「斩月」"]);
    expect(base.rounds[0].terms).toEqual(["我欠你人情，替你杀一个人"]);
    expect(base.contract).toBeUndefined();
    // 不可变：改返回的数组不影响入参
    base.rounds[0].give.push("被污染");
    expect(opening.give).toEqual(["神剑「斩月」"]);

    // 缺省 round → 1
    const noRound = createTrade({ id: "trade-2", a: "甲", b: "乙", offer: mkOffer("甲", { give: ["礼"] }) });
    expect(noRound.round).toBe(1);

    // 校验
    expect(() => createTrade({ id: "x", a: "甲", b: "甲", offer: mkOffer("甲") })).toThrow(TradeError);
    expect(() => createTrade({ id: "x", a: "甲", b: "", offer: mkOffer("甲") })).toThrow(/交易双方/);
    expect(() => createTrade({ id: "", a: "甲", b: "乙", offer: mkOffer("甲") })).toThrow(TradeError);
    expect(() => createTrade({ id: "x", a: "甲", b: "乙", offer: mkOffer("丙") })).toThrow(/不是这笔交易/);
    expect(() => createTrade({ id: "x", a: "甲", b: "乙", offer: { ...mkOffer("甲"), give: undefined as unknown as string[] } })).not.toThrow();
  });

  it("开局 → 还价两次 → 接受 → 封契：contract 内容、transfers、log、守约奖励全部正确", () => {
    const base = createTrade({ id: "trade-1", a: "阮白", b: "墨渊", offer: opening, round: 1 });

    // 第 2 手：墨渊还价
    const c1 = proposeCounter(
      base,
      mkOffer("墨渊", {
        id: "o2",
        give: ["九转还魂丹"],
        want: ["神剑「斩月」", "座上宾身份"],
        terms: ["不够，再加上你的座上宾身份"],
        oath: "heavenly",
        at: 2000,
      }, 2000)
    );
    expect(c1.status).toBe("countered");
    expect(c1.round).toBe(2);
    expect(c1.rounds).toHaveLength(2);

    // 第 3 手：阮白再加码
    const c2 = proposeCounter(
      c1,
      mkOffer("阮白", {
        id: "o3",
        give: ["神剑「斩月」", "千年灵芝"],
        want: ["九转还魂丹"],
        terms: ["替你杀一个人", "再护你三年"],
        at: 3000,
      }, 3000)
    );
    expect(c2.status).toBe("countered");
    expect(c2.round).toBe(3);
    expect(c2.rounds).toHaveLength(3);
    expect(c2.oath).toBe("heavenly"); // 未写 oath → 沿用 state.oath
    // 不可变：前面几步都还在
    expect(base.rounds).toHaveLength(1);
    expect(c1.rounds).toHaveLength(2);

    // 还没同意不能封契
    expect(() => sealContract(c2)).toThrow(/只有对方已同意/);

    // 第 4 轮：墨渊同意
    const accepted = acceptTrade(c2, "墨渊", 4);
    expect(accepted.status).toBe("accepted");
    expect(accepted.acceptedBy).toBe("墨渊");
    expect(accepted.round).toBe(4);
    expect(accepted.contract).toBeUndefined();
    // 不可变：c2 仍是 countered
    expect(c2.status).toBe("countered");
    expect(c2.acceptedBy).toBeUndefined();

    // 封契
    const sealed = sealContract(accepted, 5000);
    expect(sealed.state.status).toBe("sealed");
    expect(sealed.state.contract).toBe(sealed.contract);
    const { contract, transfers } = sealed;

    expect(contract.id).toBe("trade-1");
    expect(contract.a).toBe("阮白");
    expect(contract.b).toBe("墨渊");
    expect(contract.oath).toBe("heavenly");
    expect(contract.status).toBe("sealed");
    expect(contract.round).toBe(4);
    expect(contract.at).toBe(5000);
    expect(contract.acceptedBy).toBe("墨渊");

    // 最后一手来自阮白（a）：aGives = 她的 give；bGives = 她想要的（墨渊给）
    expect(contract.aGives).toEqual(["神剑「斩月」", "千年灵芝"]);
    expect(contract.bGives).toEqual(["九转还魂丹"]);
    // 条件按各自最近一版
    expect(contract.aTerms).toEqual(["替你杀一个人", "再护你三年"]);
    expect(contract.bTerms).toEqual(["不够，再加上你的座上宾身份"]);

    expect(transfers).toEqual([
      { item: "神剑「斩月」", from: "阮白", to: "墨渊" },
      { item: "千年灵芝", from: "阮白", to: "墨渊" },
      { item: "九转还魂丹", from: "墨渊", to: "阮白" },
    ]);
    expect(transfers).toHaveLength(3);

    // 日志：3 手报价 + accept + seal
    expect(contract.log.map((e) => e.kind)).toEqual(["propose", "counter", "counter", "accept", "seal"]);
    expect(contract.log[0].by).toBe("阮白");
    expect(contract.log[1].by).toBe("墨渊");
    expect(contract.log[2].by).toBe("阮白");
    expect(contract.log[3].by).toBe("墨渊");
    expect(contract.log[3].text).toContain("同意");
    expect(contract.log[4].text).toContain("天道誓言");
    expect(contract.log[4].at).toBe(5000);

    // 守约奖励（信义/天道誓约双方 +3）
    expect(sealed.reputationDelta).toEqual({ 阮白: SEAL_REPUTATION_REWARD, 墨渊: SEAL_REPUTATION_REWARD });
    expect(SEAL_REPUTATION_REWARD).toBeGreaterThan(0);

    // 原 accepted state 不变
    expect(accepted.status).toBe("accepted");
    expect(accepted.contract).toBeUndefined();
    expect(accepted.rounds).toHaveLength(3);
  });

  it("最后一手来自 b 时方向不反：aGives / bGives / transfers 都对", () => {
    const base = createTrade({ id: "t-dir", a: "甲", b: "乙", offer: mkOffer("甲", { give: ["金"], want: ["银"] }) });
    const c = proposeCounter(base, mkOffer("乙", { give: ["银"], want: ["金", "玉"], terms: ["外加一块玉"] }));
    const accepted = acceptTrade(c, "甲", 3);
    expect(accepted.acceptedBy).toBe("甲");

    const sealed = sealContract(accepted, 50);
    expect(sealed.contract.aGives).toEqual(["金", "玉"]); // 乙想要的（甲给）
    expect(sealed.contract.bGives).toEqual(["银"]); // 乙拿出来的
    expect(sealed.contract.aTerms).toEqual([]); // 甲没写 terms
    expect(sealed.contract.bTerms).toEqual(["外加一块玉"]);
    expect(sealed.transfers).toEqual([
      { item: "金", from: "甲", to: "乙" },
      { item: "玉", from: "甲", to: "乙" },
      { item: "银", from: "乙", to: "甲" },
    ]);
    // 最后一手来自 b：log 里 counter 的 by = 乙
    expect(sealed.contract.log.map((e) => [e.kind, e.by])).toEqual([
      ["propose", "甲"],
      ["counter", "乙"],
      ["accept", "甲"],
      ["seal", "契印"],
    ]);
  });

  it("seal 去重：同一物品重复出现只产出一份合约与一条 transfer；无誓约无守约奖励", () => {
    const base = createTrade({
      id: "t-dup",
      a: "甲",
      b: "乙",
      offer: mkOffer("甲", { give: ["剑", "剑", "剑", "盾"], want: ["丹", "丹"] }),
    });
    const sealed = sealContract(acceptTrade(base, "乙", 2), 90);
    expect(sealed.contract.aGives).toEqual(["剑", "盾"]);
    expect(sealed.contract.bGives).toEqual(["丹"]);
    expect(sealed.transfers).toEqual([
      { item: "剑", from: "甲", to: "乙" },
      { item: "盾", from: "甲", to: "乙" },
      { item: "丹", from: "乙", to: "甲" },
    ]);
    expect(new Set(sealed.transfers.map((t) => `${t.from}>${t.to}>${t.item}`)).size).toBe(sealed.transfers.length);
    expect(sealed.contract.oath).toBe("none");
    expect(sealed.reputationDelta).toBeUndefined();
  });

  it("即使绕过 createTrade 直接塞进重复项，seal 仍然去重（防御性）", () => {
    const base = createTrade({ id: "t-dup2", a: "甲", b: "乙", offer: mkOffer("甲", { give: ["剑"], want: ["丹"] }) });
    const raw: TradeState = {
      ...base,
      status: "accepted",
      acceptedBy: "乙",
      rounds: [{ ...base.rounds[0], give: ["剑", "剑", " 剑 "], want: ["丹", "丹"] }],
    };
    const sealed = sealContract(raw, 1);
    expect(sealed.contract.aGives).toEqual(["剑"]);
    expect(sealed.contract.bGives).toEqual(["丹"]);
    expect(sealed.transfers).toHaveLength(2);
    expect(raw.rounds[0].give).toEqual(["剑", "剑", " 剑 "]); // 入参不变
  });

  it("还价必须轮换：同方连发两次报价被拒；未知人物被拒；接受自己的报价被拒", () => {
    const base = createTrade({ id: "t-turn", a: "甲", b: "乙", offer: mkOffer("甲", { give: ["礼"] }) });
    // 同方连发
    expect(() => proposeCounter(base, mkOffer("甲", { give: ["礼2"] }))).toThrow(TradeError);
    try {
      proposeCounter(base, mkOffer("甲", { give: ["礼2"] }));
    } catch (e) {
      expect((e as TradeError).code).toBe("NOT_YOUR_TURN");
    }
    // 未知人物
    try {
      proposeCounter(base, mkOffer("丙", { give: ["礼2"] }));
      expect.unreachable("应该抛错");
    } catch (e) {
      expect((e as TradeError).code).toBe("UNKNOWN_PARTY");
    }
    // 正常还价后被轮到 a
    const c1 = proposeCounter(base, mkOffer("乙", { give: ["银"] }));
    expect(() => proposeCounter(c1, mkOffer("乙", { give: ["银2"] }))).toThrow(/不能连续出价/);
    expect(() => proposeCounter(c1, mkOffer("甲", { give: ["礼3"] }))).not.toThrow();
    // 接受：不能接受自己刚提的报价
    try {
      acceptTrade(base, "甲", 2);
      expect.unreachable("应该抛错");
    } catch (e) {
      expect((e as TradeError).code).toBe("NOT_YOUR_TURN");
    }
    expect(() => acceptTrade(base, "丙", 2)).toThrow(TradeError);
    expect(() => proposeCounter(base, mkOffer("乙", { from: "丙" }))).toThrow(TradeError);
  });

  it("oath 变更：还价写了 oath 就改；没写沿用 state.oath；显式 none 也可改回无誓约", () => {
    const base = createTrade({ id: "t-oath", a: "甲", b: "乙", offer: mkOffer("甲", { give: ["礼"], oath: "reputation" }) });
    expect(base.oath).toBe("reputation");
    const c1 = proposeCounter(base, mkOffer("乙", { want: ["礼"] })); // 没写 oath
    expect(c1.oath).toBe("reputation");
    const c2 = proposeCounter(c1, mkOffer("甲", { give: ["礼"], oath: "none" }));
    expect(c2.oath).toBe("none");
    const c3 = proposeCounter(c2, mkOffer("乙", { want: ["礼"], oath: "heavenly" }));
    expect(c3.oath).toBe("heavenly");
    expect(normOath("胡说")).toBe("none");
    expect(normOath(undefined, "reputation")).toBe("reputation");
  });
});

describe("trade 内核：拒绝与状态机非法迁移", () => {
  const makeOpen = () =>
    createTrade({ id: "t-rej", a: "阮白", b: "墨渊", offer: mkOffer("阮白", { give: ["神剑「斩月」"], want: ["九转还魂丹"], at: 10 }) });

  it("rejectTrade：状态 → rejected，记录谁拒绝与理由；之后一切议价/同意/封契都被拒", () => {
    const open = makeOpen();
    const rej = rejectTrade(open, "墨渊", "条件太苛刻");
    expect(rej.status).toBe("rejected");
    expect(rej.rejectedBy).toBe("墨渊");
    expect(rej.rejectText).toBe("条件太苛刻");
    expect(open.status).toBe("open"); // 入参不变
    expect(() => proposeCounter(rej, mkOffer("墨渊", { give: ["丹"] }))).toThrow(TradeError);
    expect(() => acceptTrade(rej, "墨渊", 2)).toThrow(TradeError);
    expect(() => rejectTrade(rej, "阮白", "再拒一次")).toThrow(TradeError);
    expect(() => sealContract(rej)).toThrow(/只有对方已同意/);
    // 未知人物不能拒绝
    expect(() => rejectTrade(open, "路人", "？")).toThrow(/不是这笔交易/);
    try {
      rejectTrade(rej, "阮白", "x");
    } catch (e) {
      expect((e as TradeError).code).toBe("ILLEGAL_TRANSITION");
    }
    // 还价后仍可拒绝（countered 状态）
    const c1 = proposeCounter(open, mkOffer("墨渊", { want: ["神剑「斩月」"] }));
    const rej2 = rejectTrade(c1, "阮白");
    expect(rej2.status).toBe("rejected");
    expect(rej2.rejectedBy).toBe("阮白");
    expect(rej2.rejectText).toBeUndefined();
  });

  it("非法迁移：accepted 不可再还价/同意/拒绝；sealed 不可再议价；重复封契抛错", () => {
    const open = makeOpen();
    const accepted = acceptTrade(open, "墨渊", 2);
    expect(() => proposeCounter(accepted, mkOffer("墨渊", { want: ["神剑「斩月」"] }))).toThrow(TradeError);
    expect(() => acceptTrade(accepted, "墨渊", 3)).toThrow(/不能同意/);
    expect(() => rejectTrade(accepted, "墨渊", "反悔")).toThrow(TradeError);

    const sealed = sealContract(accepted, 3);
    expect(() => proposeCounter(sealed.state, mkOffer("墨渊", { want: ["神剑「斩月」"] }))).toThrow(TradeError);
    expect(() => acceptTrade(sealed.state, "墨渊", 4)).toThrow(TradeError);
    expect(() => rejectTrade(sealed.state, "墨渊", "反悔")).toThrow(TradeError);
    expect(() => sealContract(sealed.state, 4)).toThrow(/只有对方已同意/);
  });

  it("accepted 但缺少 acceptedBy 的脏 state 不能封契", () => {
    const open = makeOpen();
    const dirty: TradeState = { ...open, status: "accepted" };
    expect(() => sealContract(dirty)).toThrow(/acceptedBy/);
  });
});

describe("trade 内核：毁约 breachContract 三档誓约", () => {
  function sealedWith(oath: "none" | "reputation" | "heavenly") {
    const base = createTrade({
      id: `t-${oath}`,
      a: "阮白",
      b: "墨渊",
      offer: mkOffer("阮白", { id: "o1", give: ["神剑「斩月」"], want: ["九转还魂丹"], terms: ["替你杀一个人"], oath, at: 100 }),
      round: 1,
    });
    return sealContract(acceptTrade(base, "墨渊", 2), 200);
  }

  it("无誓约毁约：punishment none、deathByOath false、信誉略损（-5）", () => {
    const sealed = sealedWith("none");
    const res = breachContract(sealed.contract, "阮白", { reputation: 60, at: 300 });
    expect(res.status).toBe("broken");
    expect(res.punishment).toBe("none");
    expect(res.deathByOath).toBe(false);
    expect(res.effects.death).toBe(false);
    expect(res.reputationDelta).toBe(-5);
    expect(res.reputationDelta).toBe(BREACH_REPUTATION_DELTA.none);
    expect(res.reputationDelta).toBeLessThan(0);
    expect(res.reputationAfter).toBe(55);
    expect(res.effects.reputationDelta).toBe(-5);
    expect(res.effects.reputationAfter).toBe(55);
    expect(res.by).toBe("阮白");
    expect(res.against).toBe("墨渊");
    expect(res.oath).toBe("none");
    expect(res.narrativeSeed).toContain("阮白");
    expect(res.narrativeSeed).toContain("墨渊");
    expect(res.narrativeSeed).toContain("毁约");
    expect(res.narrativeSeed).not.toContain("雷劫");
    expect(res.at).toBe(300);
  });

  it("信誉型毁约：punishment reputation_loss、扣 30 分、mid → low；高信誉 90 → 60 → mid", () => {
    const sealed = sealedWith("reputation");
    const res = breachContract(sealed.contract, "阮白", { reputation: 60, at: 300 });
    expect(res.punishment).toBe("reputation_loss");
    expect(res.deathByOath).toBe(false);
    expect(res.reputationDelta).toBe(-30);
    expect(res.reputationDelta).toBe(BREACH_REPUTATION_DELTA.reputation);
    expect(res.reputationAfter).toBe(30);
    expect(res.effects.reputationTierBefore).toBe("mid");
    expect(res.effects.reputationTierAfter).toBe("low");
    expect(reputationTier(res.reputationAfter)).toBe("low");
    expect(res.narrativeSeed).toContain("背誓");
    expect(res.narrativeSeed).toContain("毁约");
    expect(res.narrativeSeed).toContain("信誉");

    // 高信誉 90 → 60：high → mid
    const hi = breachContract(sealed.contract, "墨渊", { reputation: 90, at: 300 });
    expect(hi.reputationAfter).toBe(60);
    expect(hi.effects.reputationTierBefore).toBe("high");
    expect(hi.effects.reputationTierAfter).toBe("mid");
    expect(hi.by).toBe("墨渊");
    expect(hi.against).toBe("阮白");

    // 不给 reputation → 用默认 60
    const dflt = breachContract(sealed.contract, "阮白");
    expect(dflt.reputationAfter).toBe(DEFAULT_REPUTATION - 30);

    // clamp：20 - 30 → 0
    expect(breachContract(sealed.contract, "阮白", { reputation: 20 }).reputationAfter).toBe(0);
    // clamp：5 + (-30) → 0 且不会变负数
    expect(breachContract(sealed.contract, "阮白", { reputation: 5 }).reputationAfter).toBe(0);
  });

  it("天道誓言毁约：deathByOath true、punishment heavenly_tribulation、narrativeSeed 含 背誓/天谴/雷劫", () => {
    const sealed = sealedWith("heavenly");
    const res = breachContract(sealed.contract, "阮白", { reputation: 100, at: 300 });
    expect(res.status).toBe("broken");
    expect(res.punishment).toBe("heavenly_tribulation");
    expect(res.deathByOath).toBe(true);
    expect(res.effects.death).toBe(true);
    expect(res.reputationDelta).toBe(-100);
    expect(res.reputationAfter).toBe(0);
    expect(res.effects.reputationTierBefore).toBe("high");
    expect(res.effects.reputationTierAfter).toBe("low");
    expect(res.narrativeSeed).toContain("背誓");
    expect(res.narrativeSeed).toContain("天谴");
    expect(res.narrativeSeed).toContain("雷劫");
    expect(res.narrativeSeed).toContain("阮白");
    expect(res.narrativeSeed).toContain("墨渊");
    expect(res.narrativeSeed).toContain("天道誓言");
    // 另一边毁约同样成立
    const other = breachContract(sealed.contract, "墨渊", { reputation: 50 });
    expect(other.deathByOath).toBe(true);
    expect(other.against).toBe("阮白");
    expect(other.reputationAfter).toBe(0);
    expect(other.narrativeSeed).toContain("墨渊");
  });

  it("契约状态：原 contract 不变；返回的新 contract 为 broken 且末尾追加 breach 日志", () => {
    const sealed = sealedWith("heavenly");
    const originalLogLen = sealed.contract.log.length;
    const res = breachContract(sealed.contract, "阮白", { reputation: 80, at: 999 });
    expect(res.contract.status).toBe("broken");
    expect(res.contract.log).toHaveLength(originalLogLen + 1);
    const last = res.contract.log[res.contract.log.length - 1];
    expect(last.kind).toBe("breach");
    expect(last.by).toBe("阮白");
    expect(last.at).toBe(999);
    expect(last.text).toBe(res.narrativeSeed);
    // 原契约仍是 sealed、日志没变
    expect(sealed.contract.status).toBe("sealed");
    expect(sealed.contract.log).toHaveLength(originalLogLen);
    // 已毁约的不能再毁一次
    expect(() => breachContract(res.contract, "阮白")).toThrow(/只有已封存的契约/);
  });

  it("breachContract 参数校验：未知人物/未封存契约抛 TradeError", () => {
    const sealed = sealedWith("reputation");
    try {
      breachContract(sealed.contract, "路人");
      expect.unreachable("应该抛错");
    } catch (e) {
      expect(e).toBeInstanceOf(TradeError);
      expect((e as TradeError).code).toBe("UNKNOWN_PARTY");
    }
    expect(() => breachContract({ ...sealed.contract, status: "accepted" }, "阮白")).toThrow(/只有已封存/);
    expect(() => breachContract({ ...sealed.contract, status: "broken" }, "阮白")).toThrow(/只有已封存/);
  });
});

describe("trade 内核：信誉档位 / 标签 / 描述 / 物品清单", () => {
  it("reputationTier 阈值与 clampReputation", () => {
    expect(reputationTier(100)).toBe("high");
    expect(reputationTier(80)).toBe("high");
    expect(reputationTier(79)).toBe("mid");
    expect(reputationTier(40)).toBe("mid");
    expect(reputationTier(39)).toBe("low");
    expect(reputationTier(0)).toBe("low");
    expect(reputationTier(999)).toBe("high");
    expect(reputationTier(-5)).toBe("low");
    expect(clampReputation(-10)).toBe(0);
    expect(clampReputation(150)).toBe(100);
    expect(clampReputation(59.6)).toBe(60);
    expect(DEFAULT_REPUTATION).toBe(60);
  });

  it("oathLabel / tradeStatusLabel", () => {
    expect(oathLabel("none")).toBe("无誓约");
    expect(oathLabel("reputation")).toBe("信义之约");
    expect(oathLabel("heavenly")).toBe("天道誓言");
    expect(tradeStatusLabel("open")).toBe("待回应");
    expect(tradeStatusLabel("countered")).toBe("还价中");
    expect(tradeStatusLabel("accepted")).toBe("已同意（待封契）");
    expect(tradeStatusLabel("sealed")).toBe("已成交（封契）");
    expect(tradeStatusLabel("rejected")).toBe("已拒绝");
    expect(tradeStatusLabel("broken")).toBe("已毁约");
  });

  it("describeTradeState：给 LLM/正文的摘要含双方、物品、条件、誓约、状态、经过要点", () => {
    const base = createTrade({
      id: "trade-desc",
      a: "阮白",
      b: "墨渊",
      offer: mkOffer("阮白", {
        give: ["神剑「斩月」"],
        want: ["九转还魂丹"],
        terms: ["我欠你人情，替你杀一个人"],
        oath: "heavenly",
        at: 100,
      }),
    });
    const d0 = describeTradeState(base);
    expect(d0).toContain("trade-desc");
    expect(d0).toContain("阮白");
    expect(d0).toContain("墨渊");
    expect(d0).toContain("待回应");
    expect(d0).toContain("天道誓言");
    expect(d0).toContain("神剑「斩月」");
    expect(d0).toContain("九转还魂丹");
    expect(d0).toContain("我欠你人情，替你杀一个人");
    expect(d0).toContain("经过（1 手）");

    const c1 = proposeCounter(
      base,
      mkOffer("墨渊", {
        give: ["九转还魂丹"],
        want: ["神剑「斩月」", "座上宾身份"],
        terms: ["不够，再加上你的座上宾身份"],
        at: 200,
      })
    );
    const d1 = describeTradeState(c1);
    expect(d1).toContain("还价中");
    expect(d1).toContain("座上宾身份");
    expect(d1).toContain("不够，再加上你的座上宾身份");
    expect(d1).toContain("经过（2 手）");

    const accepted = acceptTrade(c1, "阮白", 3);
    const d2 = describeTradeState(accepted);
    expect(d2).toContain("已同意");
    expect(d2).toContain("阮白");

    const sealed = sealContract(accepted, 300);
    const d3 = describeTradeState(sealed.state);
    expect(d3).toContain("已成交（封契）");
    expect(d3).toContain("契约");
    expect(d3).toContain("阮白 给 墨渊");
    expect(d3).toContain("墨渊 给 阮白");

    const rejected = rejectTrade(base, "墨渊", "条件太苛刻");
    const d4 = describeTradeState(rejected);
    expect(d4).toContain("已拒绝");
    expect(d4).toContain("墨渊");
    expect(d4).toContain("条件太苛刻");
  });

  it("applyTransferToItems：纯函数；from 的移除、to 的追加；缺少物品时跳过不报错", () => {
    const base = createTrade({
      id: "t-items",
      a: "阮白",
      b: "墨渊",
      offer: mkOffer("阮白", { give: ["神剑「斩月」", "千年灵芝"], want: ["九转还魂丹"], at: 1 }),
    });
    const sealed = sealContract(acceptTrade(base, "墨渊", 2), 3);

    const itemsA = ["神剑「斩月」", "千年灵芝", "普通丹药"];
    const afterA = applyTransferToItems(itemsA, sealed.transfers, "阮白");
    expect(afterA).toEqual(["普通丹药", "九转还魂丹"]);
    expect(itemsA).toEqual(["神剑「斩月」", "千年灵芝", "普通丹药"]); // 入参不变

    const itemsB = ["九转还魂丹", "旧符"];
    const afterB = applyTransferToItems(itemsB, sealed.transfers, "墨渊");
    expect(afterB).toEqual(["旧符", "神剑「斩月」", "千年灵芝"]);
    expect(itemsB).toEqual(["九转还魂丹", "旧符"]);

    // 缺物品：跳过移除，只加收到的
    expect(applyTransferToItems(["旧符"], sealed.transfers, "阮白")).toEqual(["旧符", "九转还魂丹"]);
    // 无关的人：不变（新数组）
    const bystander = applyTransferToItems(["自己的东西"], sealed.transfers, "路人");
    expect(bystander).toEqual(["自己的东西"]);
    expect(() => applyTransferToItems([], sealed.transfers, "")).toThrow(TradeError);
  });
});
