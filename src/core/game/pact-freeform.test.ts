import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { pactAction, pactContext, publicBountyContext, readPacts, type PactTerms } from "./pact-ledger";
import { pactPin, recordPactDeeds, targetText } from "./pact-news";
import { conflictingReply } from "./pact-dialogue";
import { applyPact } from "./pact-service";
import { pactTurn } from "./pact-turn";
import type { Scene } from "./commission-actions";

function makeWorld(): Scene {
  return {
    me: "阿飞",
    round: 3,
    currency: "灵石",
    narrative: "两人立在桥头说话。",
    entities: ["沈问"],
    items: [],
    relations: {},
    sheets: {
      阿飞: { name: "阿飞", status: { location: "集市" }, money: 500 },
      沈问: { name: "沈问", status: { location: "集市" }, money: 100 },
    },
    book: { jobs: [], seals: [], history: [], lastListen: "", sequence: 0 },
    ext: {
      places: { current: "集市", known: ["集市"], parents: {} },
      economy: { wallet: { currency: "灵石", amount: 500 }, shops: [] } as never,
      partyMembers: [],
      npcEvents: [],
      promises: [],
    },
  } as unknown as Scene;
}

describe("自由模式约定与悬赏", () => {
  it("自由模式提出约定：只需对方与原话，不扣钱、不写地图、可立约并标记办成", () => {
    const w = makeWorld();
    const terms: PactTerms = {
      freeform: true,
      issuer: "沈问",
      holder: "阿飞",
      title: "今晚三更茶铺见",
      text: "今晚三更茶铺见，聊一聊徐风年的去向。",
      name: "",
      parent: "",
      subject: "",
      kind: "deed",
      mode: "credit",
      reward: { kind: "promise", text: "依原话约定" },
    };
    const drafted = applyPact(w, {
      sessionId: "s1",
      action: "draft",
      terms,
      requestId: "r1",
    }, {});
    expect(drafted.terms.freeform).toBe(true);
    expect(drafted.terms.name).toBe("");
    expect(drafted.stage).toBe("draft");

    const agreed = pactAction(w, { action: "agree", actor: "阿飞", id: drafted.id, version: drafted.version });
    expect(agreed.stage).toBe("draft");
    const sealed = pactAction(w, { action: "agree", actor: "沈问", id: drafted.id, version: drafted.version });
    expect(sealed.stage).toBe("active");
    expect(sealed.payment).toBe("none");
    expect(pactPin(sealed, "阿飞")).toBeNull();
    expect(targetText(sealed.terms)).toBe("自由约定");
    expect(w.ext.places?.known).toEqual(["集市"]);
    expect(w.ext.economy?.wallet.amount).toBe(500);
    expect(pactContext(w.ext.pacts, "阿飞")).toContain("今晚三更茶铺见");

    const done = pactAction(w, { action: "perform", actor: "阿飞", id: drafted.id, version: drafted.version });
    expect(done.stage).toBe("done");
    expect(done.payment).toBe("none");
    expect(w.ext.promises).toEqual([]);
  });

  it("自由模式发悬赏：只写悬赏什么事，可挂榜接榜且不从正文提取公共证据", () => {
    const w = makeWorld();
    const terms: PactTerms = {
      freeform: true,
      issuer: "阿飞",
      holder: "",
      title: "抓走徐风年者可联系我",
      text: "不要去打扰我，我名阿飞，底价10000灵石或者等价的宝贝。",
      name: "",
      parent: "",
      subject: "",
      kind: "deed",
      mode: "credit",
      reward: { kind: "promise", text: "依原话约定" },
    };
    const drafted = applyPact(w, {
      sessionId: "s1",
      action: "draft",
      terms,
      requestId: "r2",
    }, {});
    const posted = pactAction(w, { action: "post", actor: "阿飞", id: drafted.id, version: drafted.version });
    expect(posted.stage).toBe("open");
    const taken = pactAction(w, { action: "take", actor: "沈问", id: drafted.id, version: drafted.version });
    expect(taken.stage).toBe("active");
    expect(taken.payment).toBe("none");
    expect(pactPin(taken, "沈问")).toBeNull();
    expect(readPacts(w.ext.pacts).jobs.length).toBe(1);

    const news = recordPactDeeds(
      [taken],
      undefined,
      "沈问",
      "集市",
      "沈问在集市找到了徐风年。",
      "找到徐风年",
      "gained",
    );
    expect(news.evidence).toEqual({});
  });

  it("兼容性：非自由模式仍严格要求地点与目标；自由模式放行自然对话金额词", () => {
    const w = makeWorld();
    expect(() =>
      pactAction(w, {
        action: "draft",
        actor: "阿飞",
        terms: {
          issuer: "阿飞",
          holder: "沈问",
          title: "缺字段",
          text: "去办事",
          name: "",
          parent: "",
          subject: "",
          kind: "deed",
          mode: "escrow",
          reward: { kind: "money", amount: 10 },
        },
      }),
    ).toThrow("请补齐双方、地点、目标、凭据和报酬");

    const freeTerms: PactTerms = {
      freeform: true,
      issuer: "阿飞",
      holder: "沈问",
      title: "面谈",
      text: "一万灵石或者宝贝",
      name: "",
      parent: "",
      subject: "",
      kind: "deed",
      mode: "credit",
      reward: { kind: "promise", text: "依原话约定" },
    };
    expect(conflictingReply(freeTerms, { decision: "agree", say: "行，一万灵石先付一半我干" })).toBe(false);
    expect(
      conflictingReply(
        { ...freeTerms, freeform: undefined, name: "集市", subject: "徐风年", mode: "escrow", reward: { kind: "money", amount: 10 } },
        { decision: "agree", say: "行，一万灵石先付一半我干" },
      ),
    ).toBe(true);
  });

  it("自由模式发悬赏支持 publish:true 一步挂榜，所有 NPC 可读而私下约定保持信息差", () => {
    const w = makeWorld();
    const drafted = applyPact(w, {
      sessionId: "s1",
      action: "draft",
      publish: true,
      terms: {
        freeform: true,
        issuer: "阿飞",
        holder: "",
        title: "抓走徐风年者可联系我",
        text: "不要去打扰我，底价一万灵石或者等价宝贝。",
        name: "",
        parent: "",
        subject: "",
        kind: "deed",
        mode: "credit",
        reward: { kind: "promise", text: "依原话约定" },
      },
      requestId: "r-pub",
    }, {});
    expect(drafted.stage).toBe("open");
    expect(publicBountyContext(w.ext.pacts)).toContain("底价一万灵石或者等价宝贝");
    expect(pactContext(w.ext.pacts, "沈问")).toContain("抓走徐风年者可联系我");

    // 私下自由约定对第三方不可见
    const priv = applyPact(w, {
      sessionId: "s1",
      action: "draft",
      terms: {
        freeform: true,
        issuer: "阿飞",
        holder: "沈问",
        title: "私下密谈",
        text: "今晚子时西巷口见面。",
        name: "",
        parent: "",
        subject: "",
        kind: "deed",
        mode: "credit",
        reward: { kind: "promise", text: "依原话约定" },
      },
      requestId: "r-priv",
    }, {});
    expect(priv.stage).toBe("draft");
    expect(pactContext(w.ext.pacts, "路人甲")).not.toContain("私下密谈");
    expect(pactContext(w.ext.pacts, "路人甲")).toContain("抓走徐风年者可联系我");

    // 正文 pactTurn：公开悬赏会注入，且自由约定不拦截 MONEY
    const guard = pactTurn(w.ext.pacts, "阿飞", "", 3);
    expect(guard.note).toContain("任务栏公开悬赏");
    const rawMoney = JSON.stringify({ changes: [{ who: "阿飞", delta: 100, reason: "打赏" }] });
    expect(guard.money(rawMoney)).toBe(rawMoney);
  });

  it("PactDesk 与传音接口接线：贴上悬赏榜 / 发出约定 / my-posted-bounties / pactContext", () => {
    const desk = readFileSync(resolve(process.cwd(), "src/components/game/saga/PactDesk.tsx"), "utf8");
    const chat = readFileSync(resolve(process.cwd(), "src/app/api/game/world/chat/route.ts"), "utf8");
    expect(desk).toContain("自由模式");
    expect(desk).toContain("详细模式");
    expect(desk).toContain("和谁约定");
    expect(desk).toContain("约定什么");
    expect(desk).toContain("悬赏什么事");
    expect(desk).toContain("贴上悬赏榜");
    expect(desk).toContain("发出约定");
    expect(desk).toContain('data-testid="my-posted-bounties"');
    expect(desk).toContain("看看谁来问榜");
    expect(desk).toContain("publish:true");
    expect(desk).toContain("标记办成");
    expect(chat).toContain("pactContext(ext.pacts, speaker)");
  });
});
