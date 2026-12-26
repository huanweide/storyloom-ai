import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  buildTaskOffers, ensureNegotiation, normalizeTaskState, sanitizeNegotiationReply, applyNegotiationTurn,
  acceptNegotiation, startTask, completeTask, buildTaskBoard, buildNegotiationPrompt, parseNegotiationReply, stockNegotiationReply,
} from "./task-core";
import { buildPresentPrompt, parseGiftReaction, stockPresentReaction, giftTier } from "./gift";
import { buildVerbReactionPrompt, parseVerbReaction } from "./verb-react";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

describe("v3.67.0 · 任务区纯逻辑（悬赏与短工）", () => {
  it("告示：三份短工 + 三桩悬赏，工钱区间合理且随行市工钱指数浮动", () => {
    const offs = buildTaskOffers(1);
    expect(offs).toHaveLength(6);
    expect(offs.filter((o) => o.kind === "work")).toHaveLength(3);
    expect(offs.filter((o) => o.kind === "bounty")).toHaveLength(3);
    expect(new Set(offs.map((o) => o.id)).size).toBe(6);
    for (const o of offs) {
      expect(o.minPay).toBeLessThanOrEqual(o.basePay);
      expect(o.maxPay).toBeGreaterThanOrEqual(o.basePay);
      expect(o.info.length).toBeGreaterThanOrEqual(3);
      expect(o.greeting.length).toBeGreaterThan(8);
    }
    const up = buildTaskOffers(1.2);
    expect(up.find((o) => o.id === "work:apothecary")!.basePay).toBeGreaterThan(offs.find((o) => o.id === "work:apothecary")!.basePay);
    expect(buildTaskOffers(0).find((o) => o.id === "work:dock")!.basePay).toBe(4); // 非法工钱指数回到 1
  });

  it("搭话：首次生成开场白与草稿，再次点不重置（不丢谈过的价）", () => {
    const offer = buildTaskOffers(1)[0];
    const a = ensureNegotiation(normalizeTaskState(null), offer, 3);
    expect(a.created).toBe(true);
    expect(a.negotiation.currentPay).toBe(offer.basePay);
    expect(a.negotiation.messages).toEqual([{ role: "contact", text: offer.greeting }]);
    expect(a.negotiation.updatedRound).toBe(3);
    const changed = { ...a.state, negotiations: { [offer.id]: { ...a.negotiation, currentPay: offer.basePay + 1 } } };
    const b = ensureNegotiation(changed, offer, 4);
    expect(b.created).toBe(false);
    expect(b.negotiation.currentPay).toBe(offer.basePay + 1);
  });

  it("谈价：模型给的价被夹回底价..上限，底细只认这桩事真有的且不重复", () => {
    const offer = buildTaskOffers(1).find((o) => o.id === "bounty:bandit")!;
    const n0 = ensureNegotiation(normalizeTaskState(null), offer, 1).negotiation;
    expect(sanitizeNegotiationReply(offer, n0, { say: "行", payOffer: 99999, reveal: ["camp", "fake"] }).payOffer).toBe(offer.maxPay);
    expect(sanitizeNegotiationReply(offer, n0, { say: "行", payOffer: -5 }).payOffer).toBe(offer.minPay);
    expect(sanitizeNegotiationReply(offer, n0, { say: "行", reveal: ["camp", "camp", "fake"] }).reveal).toEqual(["camp"]);
    const n1 = { ...n0, revealed: ["camp"] };
    expect(sanitizeNegotiationReply(offer, n1, { say: "行", reveal: ["camp", "proof"] }).reveal).toEqual(["proof"]);
    expect(sanitizeNegotiationReply(offer, n1, { say: "行" }).payOffer).toBeUndefined();
  });

  it("谈回合成交前：记录玩家与对接人的话，更新报价与已知底细；空话拒收", () => {
    const offer = buildTaskOffers(1).find((o) => o.id === "work:apothecary")!;
    const s0 = ensureNegotiation(normalizeTaskState(null), offer, 1).state;
    expect(applyNegotiationTurn(s0, offer, "   ", { say: "嗯" }).ok).toBe(false);
    const r = applyNegotiationTurn(s0, offer, "酬劳能不能再商量？", { say: "那加到这个数。", mood: "松了口", payOffer: offer.basePay + 2, reveal: ["duty"] }, 2);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.negotiation.currentPay).toBe(offer.basePay + 2);
      expect(r.negotiation.revealed).toEqual(["duty"]);
      expect(r.negotiation.messages.map((m) => m.role)).toEqual(["contact", "player", "contact"]);
      expect(r.negotiation.updatedRound).toBe(2);
    }
  });

  it("接下：按此刻谈定的价立契，带上已打听到的底细；草稿删除，同一桩不可接两次", () => {
    const offer = buildTaskOffers(1).find((o) => o.id === "bounty:formula")!;
    let s = ensureNegotiation(normalizeTaskState(null), offer, 1).state;
    const talked = applyNegotiationTurn(s, offer, "说说这丹方的事？", { say: "丹方是抄本……", payOffer: offer.maxPay, reveal: ["book", "thief"] }, 2);
    if (!talked.ok) throw new Error("unexpected");
    s = talked.state;
    const acc = acceptNegotiation(s, offer, { currency: "灵石", round: 5 });
    expect(acc.ok).toBe(true);
    if (!acc.ok) return;
    expect(acc.task.stage).toBe("accepted");
    expect(acc.task.pay).toBe(offer.maxPay);
    expect(acc.task.acceptedRound).toBe(5);
    expect(acc.task.details).toHaveLength(2);
    expect(acc.task.details[0]).toContain("丹方什么样");
    expect(acc.state.negotiations[offer.id]).toBeUndefined();
    expect(acc.state.active).toHaveLength(1);
    expect(acceptNegotiation(acc.state, offer).ok).toBe(false);
  });

  it("动身与交差：accepted → active → done，结束的进 history；错序操作被拒", () => {
    const offer = buildTaskOffers(1)[0];
    const s0 = acceptNegotiation(ensureNegotiation(normalizeTaskState(null), offer).state, offer, { round: 1 });
    if (!s0.ok) throw new Error("unexpected");
    expect(completeTask(s0.state, offer.id).ok).toBe(false); // 还没开始不能交差
    const st = startTask(s0.state, offer.id, 2);
    expect(st.ok).toBe(true);
    if (!st.ok) return;
    expect(st.task.stage).toBe("active");
    expect(st.task.startedRound).toBe(2);
    const done = completeTask(st.state, offer.id, 4);
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    expect(done.task.stage).toBe("done");
    expect(done.task.completedRound).toBe(4);
    expect(done.state.active).toHaveLength(0);
    expect(done.state.history).toHaveLength(1);
    expect(startTask(done.state, offer.id).ok).toBe(false);
  });

  it("正文必须认得：任务板写清接了谁的事、价码、底细、动身与否、已办完；没谈拢的草稿不算事实", () => {
    const offer = buildTaskOffers(1).find((o) => o.id === "bounty:bandit")!;
    let s = normalizeTaskState(null);
    expect(buildTaskBoard(s, { who: "阮白" })).toBe("");
    s = ensureNegotiation(s, offer, 1).state;
    expect(buildTaskBoard(s, { who: "阮白" })).toBe(""); // 只是在谈，没接
    const t = applyNegotiationTurn(s, offer, "说说落脚处。", { say: "庙里。", reveal: ["camp"], payOffer: 80 }, 1);
    if (!t.ok) throw new Error("unexpected");
    const acc = acceptNegotiation(t.state, offer, { round: 2 });
    if (!acc.ok) throw new Error("unexpected");
    const board1 = buildTaskBoard(acc.state, { who: "阮白" });
    expect(board1).toContain("阮白");
    expect(board1).toContain("悬赏");
    expect(board1).toContain(offer.title);
    expect(board1).toContain("周捕头");
    expect(board1).toContain("80 灵石");
    expect(board1).toContain("落脚处");
    expect(board1).toContain("尚未动身");
    const st = startTask(acc.state, offer.id, 3);
    if (!st.ok) throw new Error("unexpected");
    const board2 = buildTaskBoard(st.state, {});
    expect(board2).toContain("正在办");
    expect(board2).not.toContain("尚未动身");
    const done = completeTask(st.state, offer.id, 5);
    if (!done.ok) throw new Error("unexpected");
    const board3 = buildTaskBoard(done.state, { who: "阮白" });
    expect(board3).toContain("已办完");
    expect(board3).toContain("实得 80 灵石");
    expect(board3).not.toContain("手上的事");
  });

  it("对接人的提示词：明明白白给底价/上限/可透露底细，却要求不替玩家拍板；解析与保底都能兜住", () => {
    const offer = buildTaskOffers(1).find((o) => o.id === "bounty:escort")!;
    const n = ensureNegotiation(normalizeTaskState(null), offer, 1).negotiation;
    const p = buildNegotiationPrompt({ offer, negotiation: n, playerLine: "路上凶险，酬劳能再加点吗？", me: "阮白", round: 2 });
    expect(p.system).toContain(offer.giver);
    expect(p.system).toContain(`底价 ${offer.minPay}`);
    expect(p.system).toContain(`上限 ${offer.maxPay}`);
    expect(p.system).toContain("不要擅自说「成交」");
    expect(p.system).toContain(offer.info[0].text);
    expect(p.system).toContain('"payOffer"');
    expect(p.user).toContain("阮白");
    expect(p.user).toContain("路上凶险，酬劳能再加点吗？");
    const parsed = parseNegotiationReply('```json\n{"say":"路上不太平，给你加五个。","mood":"盘算着","payOffer":95,"reveal":["risk","fake"]}\n```');
    expect(parsed?.payOffer).toBe(95);
    expect(parsed?.reveal).toEqual(["risk", "fake"]);
    expect(parseNegotiationReply("没有 JSON")).toBeNull();
    expect(parseNegotiationReply('{"say":""}')).toBeNull();
    const askMoney = stockNegotiationReply(offer, n, "酬劳再加点吧");
    expect(askMoney.payOffer!).toBeGreaterThan(offer.basePay);
    expect(askMoney.payOffer!).toBeLessThanOrEqual(offer.maxPay);
    const askInfo = stockNegotiationReply(offer, n, "这活计有什么底细？");
    expect(askInfo.reveal!.length).toBe(1);
    expect(offer.info.some((i) => i.key === askInfo.reveal![0])).toBe(true);
  });

  it("存档清洗：坏数据不炸、active 里 done 归 history、旧字段补齐", () => {
    const s = normalizeTaskState({
      negotiations: { "x": { taskId: "x", currentPay: 5, messages: [{ role: "hacker", text: "hi" }, { role: "player", text: "" }] } },
      active: [{ id: "a", offerId: "o", kind: "work", title: "活", giver: "甲", location: "街", summary: "略", pay: 7, details: [], stage: "done", acceptedRound: 1 }],
      history: [{ id: "b", offerId: "o2", kind: "weird", title: "旧活", pay: 9, stage: "accepted" }],
      junk: 123,
    });
    expect(s.active).toHaveLength(0);
    expect(s.history).toHaveLength(2);
    expect(s.history.every((t) => t.stage === "done")).toBe(true);
    expect(s.negotiations.x.messages).toEqual([{ role: "contact", text: "hi" }]);
    expect(s.negotiations.x.currentPay).toBe(5);
  });
});

describe("v3.67.0 · 赠送统一：物件 + 灵石 + 附言，同一套后端", () => {
  it("提示词：物件、灵石、附言三者都写进此刻，收不收仍是她的选择", () => {
    const p = buildPresentPrompt({ me: "阮白", target: "顾砚", amount: 12, itemName: "半包药材", currency: "灵石", note: "补补身子", persona: "剑修，面冷心热", round: 3 });
    expect(p.user).toContain("阮白");
    expect(p.user).toContain("「半包药材」");
    expect(p.user).toContain("12 灵石");
    expect(p.user).toContain("顾砚");
    expect(p.user).toContain("补补身子");
    expect(p.user).toContain("第 3 轮");
    expect(p.system).toContain("顾砚");
    expect(p.system).toContain("这一份怎么算");
    expect(p.user).toContain("递过去时说的话");
  });

  it("只送物件不垫灵石也走同一份模板；解析接受/拒绝，保底不让东西落空", () => {
    const itemOnly = buildPresentPrompt({ me: "阮白", target: "墨渊", itemName: "缺页簿子", currency: "灵石", amount: 0 });
    expect(itemOnly.user).toContain("「缺页簿子」");
    expect(itemOnly.user).not.toContain("灵石");
    expect(itemOnly.user).toContain("什么也没说");
    expect(itemOnly.system).not.toContain("这一份怎么算");
    const no = parseGiftReaction('{"npcSay":"不必了。","npcBody":"她把手按回去。","mood":"淡淡地","accepted":false,"warmth":1}');
    expect(no?.accepted).toBe(false);
    const yes = parseGiftReaction('```json\n{"npcSay":"难为你想着。","npcBody":"她收下了。","accepted":true,"warmth":99}\n```');
    expect(yes?.accepted).toBe(true);
    expect(yes?.warmth).toBe(8);
    const fallback = stockPresentReaction(giftTier(0, 1), "墨渊", "缺页簿子");
    expect(fallback.accepted).toBe(true);
    expect(fallback.npcSay.length).toBeGreaterThan(4);
  });
});

describe("v3.67.0 · 后端 LLM 瞬时反应（通用动词）", () => {
  it("提示词带上了她说的话、人设、关系与规则结论；解析宽容围栏，缺 say 不认", () => {
    const p = buildVerbReactionPrompt({
      verb: "gift", actor: "阮白", target: "顾砚", persona: "清冷的剑修", relation: "夫妻", words: "拿着，别总熬着。",
      outcome: { status: "done", line: "她收下了这份心意。" } as any, round: 2, place: "揽月殿",
    });
    expect(p.system).toContain("顾砚");
    expect(p.system).toContain("只输出 JSON");
    expect(p.user).toContain("清冷的剑修");
    expect(p.user).toContain("夫妻");
    expect(p.user).toContain("拿着，别总熬着。");
    expect(p.user).toContain("她收下了这份心意。");
    const r = parseVerbReaction('```json\n{"say":"谁要你操心。","body":"指尖却把东西收进袖里。","mood":"嘴硬心软"}\n```');
    expect(r).toEqual({ say: "谁要你操心。", body: "指尖却把东西收进袖里。", mood: "嘴硬心软" });
    expect(parseVerbReaction('{"body":"无话"}')).toBeNull();
    expect(parseVerbReaction("not json")).toBeNull();
  });
});

describe("v3.67.0 · 接线（前后端 + 正文）", () => {
  it("通用动词路由：赠送走 LLM 反应并只在她收下后扣钱物；其它动词也回一句反应；掷骰在服务端", () => {
    const s = read("src/app/api/game/world/verbs/route.ts");
    // v3.80.0 并轨：掷骰改用主线同一颗 pickD100（d100 → resolveVerb 的 [0,1) 区间），不再自己 Math.random
    for (const k of ["buildPresentPrompt", "stockPresentReaction", "parseGiftReaction", "buildVerbReactionPrompt", "parseVerbReaction", "const d100 = pickD100();", "const roll = (d100 - 1 + 0.5) / 100;", "if (accepted)", "completeText"]) expect(s).toContain(k);
    expect(s).not.toContain("const roll = Math.random();");
    expect(s).not.toContain("body?.roll");
    expect(s).not.toContain("body.roll");
    // 递给主叙事的 intent 就是玩家在正文页看到的那句行动，不能夹带提示词口吻
    expect(s).not.toContain("请让正文");
    expect(s).not.toContain("玩家刚才说");
    expect(s).toContain("对${data.target}说：「${words}」");
    const core = read("src/core/game/verb-core.ts");
    for (const leak of ["按她的性子演", "由你按她的性子", "fearful", "不许写成勉强"]) expect(core).not.toContain(leak);
  });

  it("任务路由：五个动作齐全，模型只负责说，价码夹取/入账/写 npcEvents 全在规则层", () => {
    const s = read("src/app/api/game/world/tasks/route.ts");
    for (const k of ['"approach"', '"talk"', '"accept"', '"start"', '"complete"', "buildNegotiationPrompt", "parseNegotiationReply", "stockNegotiationReply", "applyNegotiationTurn", "acceptNegotiation", "startTask", "completeTask", "appendEvent", "applyMoneyChanges", "stateWriter.updateSession"]) expect(s).toContain(k);
    // 不把底价/上限写进前端视图
    expect(s).not.toContain("minPay: o.minPay");
    expect(s).not.toContain("请让正文");
    expect(s).not.toContain("告示是：");
    expect(s).toContain("动身去${t.location}");
  });

  it("正文接得住：taskBoard 进 GamePromptContext 与系统提示；tasks 进扩展白名单、序列化与跨章继承", () => {
    const t = read("src/core/game/types.ts");
    expect(t).toContain("taskBoard?: string");
    const e = read("src/core/game/game-engine.ts");
    expect(e).toContain("buildTaskBoard");
    expect(e).toContain("ctx.taskBoard = buildTaskBoard(");
    const p = read("src/core/game/game-prompts.ts");
    expect(p).toContain("(ctx.taskBoard ? `\\n\\n${ctx.taskBoard}` : \"\")");
    const x = read("src/core/game/session-extensions.ts");
    expect(x).toContain("tasks?: TaskState");
    expect(x).toContain("out.tasks = normalizeTaskState(obj.tasks)");
    expect(x).toContain("out.tasks = normalizeTaskState(ext.tasks)");
    expect(x).toContain("tasks: normalizeTaskState(ext.tasks)");
  });

  it("角色卡补充动作面板：内嵌不传送、只点开分类；不再另设赠送入口；结果显示她的话", () => {
    const s = read("src/components/game/saga/MarketVerbPanel.tsx");
    for (const k of ["点一下，对方当场回应", "mvi-say", "mvi-body", "mvi-catbar", "FALLBACK_EXTREME", 'v.id !== "gift"']) expect(s).toContain(k);
    for (const gone of ["mvi-picks", "赠送时说的话", "添些灵石", "递过去时想说点什么", "GIFT_OPT", '"赠送": "赠送"']) expect(s).not.toContain(gone);
    expect(s).not.toContain("createPortal");
    expect(s).not.toContain("提示词");
    expect(s).toContain("顺着这一步往下");
    // 赠送全部合并成「赠送」交互行为，放在当面互动的交互按钮行里与说话 / 切磋 / 杀死 / 交易并行
    const talk = read("src/components/game/saga/InteractionTalk.tsx");
    expect(talk).not.toContain('k !== "gift"');
    expect(talk).toContain("SOCIAL_KINDS.map((k) => (");
    for (const k of ["要送的礼", "送出 · 交给正文", "礼在下面勾选物品"]) expect(talk).toContain(k);
    const social = read("src/core/game/social-intent.ts");
    expect(social).toContain("gift: \"递出某物送人；对方可以收、不收或回礼，未收下不算已给。\"");
  });

  it("钱囊去赠银、赠送回到当面交互按钮；坊市短笺点去打工 → 任务区；页面有任务入口与任务弹层", () => {
    const money = read("src/components/game/saga/MoneyPanel.tsx");
    expect(money).not.toContain("ec-gift");
    const talk = read("src/components/game/saga/InteractionTalk.tsx");
    expect(talk).not.toContain('SOCIAL_KINDS.filter((k) => k !== "gift")');
    expect(talk).toContain("SOCIAL_KINDS.map");
    const market = read("src/components/game/saga/MarketPanel.tsx");
    for (const k of ["onGoTasks", "去打工", "去任务区看看悬赏", "onGoTasks(`work:${j.id}`)"]) expect(market).toContain(k);
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    for (const k of ["import { TaskPanel }", "<TaskPanel", "onGoTasks={openTaskDesk}", "zm-edge-btn-tasks", 'aria-label="打开任务区"', "<small>任务</small>", "nv-task-modal"]) expect(page).toContain(k);
  });

  it("任务区面板：谈价、底细、接下、开始行动、交差五个动作都有可点入口", () => {
    const s = read("src/components/game/saga/TaskPanel.tsx");
    for (const k of ["data-testid=\"task-panel\"", "去打工", "接悬赏", "问底细", "还个价", "问时候", "对方开的价", "已经打听到", "对对接人说什么", "就按 ${nego.currentPay} ${cur} 接下", "开始行动", "已办完 · 交差", "onAct(r.intent)", "正在揭榜", "正琢磨着", "{!openOffer && ("]) expect(s).toContain(k);
    const css = read("src/app/globals.css");
    for (const k of [".tk-root{", ".tk-nego{", ".tk-msg.is-player p{", ".tk-offers{", ".mvi-act{", ".mvi-pick.is-on{", ".it-preview{display:none!important}"]) expect(css).toContain(k);
  });
});
