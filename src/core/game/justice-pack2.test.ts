import { describe, it, expect } from "vitest";
import {
  emptyLitigation,
  computeAuditChecklist,
  isAuditChecklistReady,
  auditChecklistProgress,
  detectRepetitiveStall,
  evaluateTrialProgression,
  PHASE_SOFT_CAP,
  evaluateJudgeBribe,
  evaluateJudgeThreat,
  applyJudgeInfluenceToOutcome,
  exposeJudgeInfluence,
  computeDisputeOutcome,
  pickNextSpeakers,
  evaluateRaiseHand,
  applyRaiseHandToLitigation,
  buildCourtTurnPrompt,
  type TrialCase,
} from "./justice-trial";
import { emptyJusticeState, openCase, judgeCase } from "./justice";
import { isFixedEventActive } from "./world-clock";

function makeTrial(overrides: Partial<TrialCase> = {}): TrialCase {
  return {
    id: "tr_pack2_1",
    title: "林掌柜诉周二·盗窃案",
    origin: "npc_daily",
    crime: "theft",
    plaintiff: { name: "林掌柜", title: "布庄掌柜", isPlayer: false, demand: "追回银两", statement: "昨晚二更他进了我库房偷银袋。" },
    defendant: { name: "周二", title: "脚夫", isPlayer: false, demand: "洗脱清白", statement: "我没进去过，你血口喷人。", plea: "你血口喷人！" },
    status: "hearing",
    phase: "cross_examination",
    createdRound: 1,
    courtDay: 1,
    summary: "布庄失窃银袋一案。",
    evidence: [
      { kind: "witness", text: "似曾见周二在巷口跑过", weight: 1, side: "plaintiff", witnessName: "赵三" },
    ],
    defenseScore: 0,
    counterCount: 0,
    witnesses: [{ name: "赵三", title: "更夫", side: "plaintiff", testimony: "黑灯瞎火没看清脸", weight: 1, called: false }],
    playerRole: "spectator",
    playerTestified: false,
    cryCount: 0,
    lastCryRound: -99,
    gallery: ["沈知微", "韩铁柱"],
    transcript: [],
    ...overrides,
  };
}

describe("包 2 · 核案清单、防草草结案、纠偏与疑罪从无", () => {
  it("复用包 1 固定开庭档位（6 段时钟上午档 period=1）", () => {
    expect(isFixedEventActive("court_session", { day: 1, period: 1, clockVersion: 2 })).toBe(true);
    expect(isFixedEventActive("court_session", { day: 1, period: 2, clockVersion: 2 })).toBe(false);
  });

  it("核案清单动态评估未查透案件，尝试宣判时触发防草草结案并允许双方激烈互怼", () => {
    const t = makeTrial();
    const list = computeAuditChecklist(t);
    expect(isAuditChecklistReady(list)).toBe(false);
    const prog = auditChecklistProgress(list);
    expect(prog.total).toBe(5);
    expect(prog.done).toBeLessThan(prog.total);

    const progCheck = evaluateTrialProgression(t, { advancingToVerdict: true, judgeName: "裴肃" });
    expect(progCheck.action).toBe("continue_inquiry");
    expect(progCheck.speeches.length).toBeGreaterThanOrEqual(1);
    expect(progCheck.speeches.length).toBeLessThanOrEqual(2);
    // 堂审提示词明确允许原被告/证人激烈交锋、互怼与人身攻击
    const pr = buildCourtTurnPrompt(t, {
      judge: { name: "裴肃", title: "推官", leaningLabel: "据证慎刑" },
      advisor: null,
      clerkName: "谢玄度",
      partyPersonas: {},
      recentTranscript: [],
      playerInput: "再问一次",
    });
    expect(pr.system).toContain("互怼");
  });

  it("单阶段达到软上限（4–5 轮）或反复互骂原地打转时触发惊堂木纠偏", () => {
    const loopTranscript = [
      { id: "m1", round: 1, phase: "cross_examination" as const, speaker: "林掌柜", role: "plaintiff" as const, kind: "speech" as const, text: "你个狗贼就是你偷的银袋！" },
      { id: "m2", round: 1, phase: "cross_examination" as const, speaker: "周二", role: "defendant" as const, kind: "speech" as const, text: "你个老匹夫血口喷人！" },
      { id: "m3", round: 1, phase: "cross_examination" as const, speaker: "林掌柜", role: "plaintiff" as const, kind: "speech" as const, text: "你个狗贼就是你偷的银袋！" },
      { id: "m4", round: 1, phase: "cross_examination" as const, speaker: "周二", role: "defendant" as const, kind: "speech" as const, text: "你个老匹夫血口喷人！" },
    ];
    const stuck = makeTrial({
      transcript: loopTranscript,
      phaseRounds: { cross_examination: PHASE_SOFT_CAP },
    });
    expect(detectRepetitiveStall(stuck, "你个狗贼就是你偷的银袋")).toBe(true);
    const res = evaluateTrialProgression(stuck, { judgeName: "裴肃", playerInput: "你个狗贼就是你偷的银袋" });
    expect(res.action).toBe("judge_redirect");
    expect(res.speeches[0].role).toBe("judge");
    expect(res.speeches[0].text).toContain("惊堂木");
  });

  it("查到底仍无实据时允许推进并按「疑罪从无」裁定（绝不瞎编罪名）", () => {
    const weak = makeTrial({
      phase: "deliberation",
      evidence: [{ kind: "witness", text: "风闻有人影", weight: 1, side: "plaintiff" }],
      witnesses: [{ name: "赵三", title: "更夫", side: "plaintiff", testimony: "黑夜没看清", weight: 1, called: true }],
      phaseRounds: { cross_examination: PHASE_SOFT_CAP, deliberation: PHASE_SOFT_CAP },
      judgeCorrectionCount: 1,
    });
    const check = evaluateTrialProgression(weak, { advancingToVerdict: true, judgeName: "裴肃" });
    expect(check.action).toBe("acquitted_doubt");
    const outcome = computeDisputeOutcome(weak);
    expect(outcome.verdict).toBe("acquitted");
    expect(outcome.label).toContain("疑罪从无");
    expect(outcome.fineAmount).toBe(0);
    expect(outcome.compensation).toBe(0);
  });
});

describe("包 2 · 法官可受贿 / 被威胁枉法偏判与检举反噬", () => {
  it("贪婪法官在高额贿赂下可受贿并留下风险痕迹；清廉重证法官拒贿仍留痕", () => {
    const greedy = evaluateJudgeBribe({
      judgeName: "闻人策",
      leaning: "greedy",
      amount: 400,
      side: "defendant",
      actorName: "陆岑",
      round: 5,
      day: 2,
    });
    expect(greedy.accepted).toBe(true);
    expect(greedy.traceRisk).toBeGreaterThan(0);

    const low = evaluateJudgeBribe({
      judgeName: "闻人策",
      leaning: "greedy",
      amount: 50,
      side: "defendant",
      actorName: "陆岑",
      round: 5,
      day: 2,
    });
    expect(low.accepted).toBe(false);
    expect(low.traceRisk).toBeGreaterThan(0);

    const strict = evaluateJudgeBribe({
      judgeName: "裴肃",
      leaning: "strict",
      amount: 400,
      side: "defendant",
      actorName: "陆岑",
      round: 5,
      day: 2,
    });
    expect(strict.accepted).toBe(false);
    expect(strict.traceRisk).toBeGreaterThanOrEqual(40);
  });

  it("高筹码威胁可迫使法官屈服偏判，并真实覆盖正常证据倾向（仍留喊冤翻案口子）", () => {
    const th = evaluateJudgeThreat({
      judgeName: "闻人策",
      leaning: "greedy",
      leverage: 5,
      detail: "握有其私通漕帮账册",
      side: "plaintiff",
      actorName: "黑衣幕后",
      round: 6,
      day: 2,
    });
    expect(th.accepted).toBe(true);
    expect(th.traceRisk).toBeGreaterThanOrEqual(50);

    // 本来被告占优/无罪，偏袒原告后真实枉法偏判
    const trial = makeTrial({
      phase: "deliberation",
      evidence: [],
      judgeInfluence: th,
    });
    const out = computeDisputeOutcome(trial);
    expect(out.verdict).toBe("guilty");
    expect(out.biased).toBe(true);
    expect(out.appealOpen).toBe(true);

    // judgeCase 同样受 judgeInfluence 偏判影响
    let js = emptyJusticeState();
    js = openCase(js, {
      crime: "theft",
      round: 1,
      evidence: [{ kind: "physical", text: "铁证银袋", weight: 5 }],
    }).state;
    const bribeDef = evaluateJudgeBribe({
      judgeName: "闻人策",
      leaning: "greedy",
      amount: 600,
      side: "defendant",
      actorName: "陆岑",
      round: 2,
      day: 1,
    });
    const biased = judgeCase(js, js.cases[0].id, { defenseScore: 0, counterEvidence: 0, roll: 10, round: 3 }, {
      judgeName: "闻人策",
      leaning: "greedy",
      influence: bribeDef,
    });
    expect(biased.verdict).toBe("acquitted");
    expect(biased.note).toContain("偏");

    // 检举黑幕可翻案反噬
    const exp = exposeJudgeInfluence(trial, 8);
    expect(exp.exposed).toBe(true);
    expect(exp.trial.judgeInfluence?.exposed).toBe(true);
    expect(exp.trial.status).toBe("hearing");
    expect(exp.note).toContain("复核");

    const unchanged = applyJudgeInfluenceToOutcome(
      { verdict: "acquitted", label: "无罪", fineAmount: 0, compensation: 0, plaintiffWeight: 0, defendantWeight: 0, summaryNote: "无证" },
      undefined,
    );
    expect(unchanged.biased).toBeFalsy();
  });
});

describe("包 2 · 旁听席秩序发言节拍 & 玩家高权重举手干预", () => {
  it("每次推进只让 1–2 位最该接话的人开口，绝不一屏刷屏", () => {
    const t = makeTrial({
      phase: "cross_examination",
      witnesses: [
        { name: "赵三", title: "更夫", side: "plaintiff", testimony: "黑夜没看清", weight: 1, called: false },
        { name: "孙四", title: "街坊", side: "defendant", testimony: "他在家睡觉", weight: 2, called: false },
      ],
    });
    const picked = pickNextSpeakers(t, { judgeName: "裴肃", advisorName: "闻人策", clerkName: "谢玄度" });
    expect(picked.length).toBeGreaterThanOrEqual(1);
    expect(picked.length).toBeLessThanOrEqual(2);
  });

  it("高权重举手点破谋逆线索：法官当堂停下追问、改罪名提格重审并记入堂录", () => {
    const t = makeTrial({ phase: "witness_testimony" });
    const res = evaluateRaiseHand(t, {
      playerName: "陆岑",
      statement: "禀大人！这银袋底藏着暗通外藩的谋逆密信，周二只是同伙跑腿，另有主谋！",
      evidenceText: "暗纹铜符半枚",
      judgeName: "裴肃",
      warnCount: 0,
    });
    expect(res.outcome).toBe("escalate");
    expect(res.articleId).toBe("pc_101"); // 谋逆罪
    expect(res.pauseTrial).toBe(true);
    expect(res.recordInTranscript).toBe(true);

    const lit = applyRaiseHandToLitigation({ ...emptyLitigation(), trials: [t] }, t.id, {
      playerName: "陆岑",
      statement: "禀大人！这银袋底藏着暗通外藩的谋逆密信，周二只是同伙跑腿，另有主谋！",
      evidenceText: "暗纹铜符半枚",
      judgeName: "裴肃",
      round: 5,
    });
    const after = lit.litigation.trials[0];
    expect(after.escalated).toBe(true);
    expect(after.articleId).toBe("pc_101");
    expect(after.auditChecklist?.accompliceChecked).toBe(true);
    expect(after.transcript.some((m) => m.text.includes("谋逆"))).toBe(true);
  });

  it("无据胡闹警告→再犯逐出公堂；恶意诬告按律反坐", () => {
    const t = makeTrial({ phase: "witness_testimony" });
    const warn1 = evaluateRaiseHand(t, {
      playerName: "陆岑",
      statement: "哈哈哈好玩",
      judgeName: "裴肃",
      warnCount: 0,
    });
    expect(warn1.outcome).toBe("warn");
    expect(warn1.penaltyFine).toBe(0);

    const eject = evaluateRaiseHand(t, {
      playerName: "陆岑",
      statement: "吵吵吵",
      judgeName: "裴肃",
      warnCount: 1,
    });
    expect(eject.outcome).toBe("eject");
    expect(eject.ejected).toBe(true);

    const falseAcc = evaluateRaiseHand(t, {
      playerName: "陆岑",
      statement: "周二是谋逆贼子，快杀了他！",
      judgeName: "裴肃",
      warnCount: 0,
    });
    expect(falseAcc.outcome).toBe("counter_charge");
    expect(falseAcc.penaltyFine).toBeGreaterThan(0);
  });
});
