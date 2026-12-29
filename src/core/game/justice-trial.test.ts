import { describe, expect, it } from "vitest";
import {
  COURT_PHASE_FLOW, PHASE_LABEL,
  emptyLitigation, normalizeLitigation,
  startIntake, replyIntake, intakeSufficiencyFloor,
  npcIncidentProbability, rollDailyNpcCases,
  joinGallery, beginTrialHearing, applyCourtTurn, advancePhasePure,
  testifyAsPlayer, cryInjusticeInLitigation,
  computeDisputeOutcome, closeTrialWithVerdict,
  pruneLitigationDeadWitnesses, litigationView, appendGalleryChat,
  ensurePlayerCriminalTrial,
  buildCourtTurnPrompt, buildIntakeClerkPrompt,
  type TrialCase, type NpcCandidate,
} from "./justice-trial";
import { emptyJusticeState } from "./justice";
import type { JusticeCase } from "./justice";

const NPCS: NpcCandidate[] = [
  { name: "裴肃", title: "刑房推官", role: "judge", personality: "冷峻严苛", speech: "律法如山", background: "执掌刑名" },
  { name: "闻人策", title: "卫所幕友", role: "advisor", personality: "谨慎多思", speech: "且慢", background: "刑名幕僚" },
  { name: "厉行云", title: "绸缎庄掌柜", role: "merchant", personality: "精明强横好赌", speech: "银子说话", background: "经商绸缎" },
  { name: "温敬亭", title: "米行账房", role: "clerk", personality: "贪婪计较", speech: "算盘不能错", background: "米铺管账" },
  { name: "顾昭华", title: "女医", role: "healer", personality: "仁厚温静", speech: "救人要紧", background: "药铺坐诊" },
  { name: "段铁锋", title: "码头脚夫头", role: "porter", personality: "暴躁好酒勇悍", speech: "谁不服", background: "渡口扛包" },
  { name: "桑砚舟", title: "私塾先生", role: "scholar", personality: "迂阔易怒", speech: "之乎者也", background: "教书先生" },
];

function fixedRng() {
  // mulberry32 固定种子伪随机，分布均匀可复现
  let s = 20261228;
  return () => {
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeTrial(overrides: Partial<TrialCase> = {}): TrialCase {
  return {
    id: "npc_test_1",
    title: "厉行云诉段铁锋·盗窃案",
    origin: "npc_daily",
    crime: "theft",
    plaintiff: { name: "厉行云", title: "绸缎庄掌柜", isPlayer: false, demand: "追回货款", statement: "二更天段铁锋在东巷茶摊偷了我绣金线钱袋。" },
    defendant: { name: "段铁锋", title: "码头脚夫头", isPlayer: false, demand: "洗清嫌疑", statement: "那晚我在渡口扛包，绝没偷钱袋。", plea: "那晚我在渡口扛包。" },
    status: "scheduled",
    phase: "open_court",
    createdRound: 12,
    courtDay: 3,
    summary: "厉行云控告段铁锋盗窃钱袋，人证物证当堂对质。",
    evidence: [
      { kind: "physical", text: "东巷茶摊查见的绣金线钱袋", weight: 3, side: "plaintiff" },
      { kind: "paper", text: "出入凭条", weight: 1, side: "defendant" },
    ],
    defenseScore: 2,
    counterCount: 1,
    witnesses: [{ name: "温敬亭", title: "米行账房", side: "plaintiff", testimony: "听见茶摊那边有争执声", weight: 2, called: false }],
    playerRole: "none",
    playerTestified: false,
    cryCount: 0,
    lastCryRound: -99,
    transcript: [],
    ...overrides,
  };
}

describe("古制七堂程与状态机", () => {
  it("七堂程顺序为升堂→原告陈词→被告答辩→人证传问→当堂对质→退堂合议→宣判画押", () => {
    expect(COURT_PHASE_FLOW).toEqual(["open_court", "plaintiff_statement", "defendant_plea", "witness_testimony", "cross_examination", "deliberation", "verdict"]);
    expect(COURT_PHASE_FLOW.every((p) => Boolean(PHASE_LABEL[p]))).toBe(true);
    expect(Object.keys(PHASE_LABEL)).toHaveLength(8); // 7 阶段 + closed 终态标签
  });

  it("LLM 提议跳阶只许前进最多 2 步且禁止直跳宣判，结案后拒绝继续争辩", () => {
    const t = makeTrial({ status: "hearing", phase: "open_court" });
    const lit = { ...emptyLitigation(), trials: [t] };
    // 企图从第 1 步直跳 verdict：拒绝
    const r1 = applyCourtTurn(lit, t.id, {
      round: 12, playerName: "阿青", playerInput: "直接判吧",
      speeches: [{ speaker: "裴肃", role: "judge", text: "按规矩来。" }], advanceTo: "verdict",
    });
    expect(r1.trial!.phase).toBe("open_court");
    expect(r1.trial!.status).toBe("hearing");
    expect(r1.trial!.transcript.some((m) => m.role === "judge" && m.text === "按规矩来。")).toBe(true);

    // 走 advancePhasePure 逐段推进到 verdict，closeTrialWithVerdict 归档
    let cur = r1.litigation;
    for (let i = 0; i < 6; i++) cur = advancePhasePure(cur, t.id, 13 + i).litigation;
    expect(cur.trials[0].phase).toBe("verdict");
    const closed = closeTrialWithVerdict(cur, t.id, { round: 20, verdict: "acquitted", verdictLabel: "当堂开释", verdictNote: "查无实据，当堂释回。", compensation: 0 });
    expect(closed.trials[0].status).toBe("closed");
    expect(closed.trials[0].verdictNote).toContain("查无实据");
    const after = applyCourtTurn(closed, t.id, { round: 21, playerName: "阿青", playerInput: "我不服", speeches: [{ speaker: "裴肃", role: "judge", text: "退堂" }] });
    expect(after.litigation.trials[0].transcript.some((m) => m.text === "我不服")).toBe(false);
  });
});

describe("功能 5：值房陈述冤情 / 上报案件 → 书吏问话录证 → 核准对簿", () => {
  it("立状有硬底线：空泛两字不予核准，给出时地实据后盖印准状并排入正式对簿案卷", () => {
    let lit = startIntake(emptyLitigation(), {
      mode: "report", crime: "theft", statement: "昨晚二更我在西街绸缎庄后巷看见他偷了绣金线钱袋",
      accusedName: "厉行云", accusedTitle: "绸缎庄掌柜", clerkName: "谢玄度", clerkTitle: "刑名主簿", round: 10,
    });
    expect(lit.intake?.questions.length).toBeGreaterThanOrEqual(3);
    // 只答两个字，即便 LLM 说够也不够（底线拦截）
    const weak = replyIntake(lit, { answer: "是他", round: 11, day: 3, me: "阿青", llm: { sufficient: true, clerkReply: "行吧" } });
    expect(weak.approvedNow).toBe(false);
    expect(weak.litigation.intake?.approved).toBe(false);

    // 补足时地细节 + 呈物证，立状核准
    const ok = replyIntake(weak.litigation, {
      answer: "二更三刻在西街茶摊对面，我亲眼见他揣着绣金线钱袋翻墙出来，茶摊掌柜也看见了",
      evidence: [{ kind: "physical", text: "绣金线钱袋一只", weight: 2, side: "plaintiff" }],
      round: 12, day: 3, me: "阿青", llm: { sufficient: true, clerkReply: "人证物证俱有，准予立案！" },
    });
    expect(ok.approvedNow).toBe(true);
    expect(ok.litigation.intake?.approved).toBe(true);
    const trial = ok.litigation.trials.find((t) => t.id === ok.trialId)!;
    expect(trial).toBeTruthy();
    expect(trial.status).toBe("scheduled");
    expect(trial.playerRole).toBe("plaintiff");
    expect(trial.plaintiff.isPlayer).toBe(true);
    expect(trial.defendant.name).toBe("厉行云");
    expect(trial.evidence.some((e) => e.text === "绣金线钱袋一只")).toBe(true);
  });

  it("申冤模式（appeal）立状后玩家位于被告席并携带 caseRef 关联原刑案", () => {
    let lit = startIntake(emptyLitigation(), {
      mode: "appeal", crime: "burglary", statement: "那晚二更我根本没去金库，我一直在东巷茶摊吃茶",
      accusedName: "原控方苦主", caseRef: "case_player_1", clerkName: "谢玄度", round: 10,
    });
    const rep = replyIntake(lit, {
      answer: "茶摊掌柜整晚都看见我坐靠墙第二张桌，我还给了他十文茶钱",
      round: 11, day: 3, me: "阿青", llm: { sufficient: true },
    });
    expect(rep.approvedNow).toBe(true);
    const tr = rep.litigation.trials.find((t) => t.id === rep.trialId)!;
    expect(tr.origin).toBe("player_appeal");
    expect(tr.defendant.isPlayer).toBe(true);
    expect(tr.playerRole).toBe("defendant");
    expect(tr.caseRef).toBe("case_player_1");
    expect(tr.defenseScore).toBeGreaterThan(0);
    expect(intakeSufficiencyFloor(lit.intake!)).toBe(false);
  });
});

describe("功能 3：真实案件每天由真人角色卡按概率发生 + 旁听席", () => {
  it("概率受性格行当影响，堂上官/玩家/死者回避，每日只结算一次（除 force）", () => {
    expect(npcIncidentProbability(NPCS[2])).toBeGreaterThan(npcIncidentProbability(NPCS[4]));
    const r1 = rollDailyNpcCases(emptyLitigation(), {
      day: 5, round: 20, me: "阿青", candidates: NPCS, excludeNames: new Set(["段铁锋"]), rng: fixedRng(),
    });
    expect(r1.created.length).toBeGreaterThanOrEqual(1);
    expect(r1.created.length).toBeLessThanOrEqual(3);
    for (const t of r1.created) {
      expect(t.origin).toBe("npc_daily");
      for (const n of [t.plaintiff.name, t.defendant.name]) {
        expect(n).not.toBe("阿青");
        expect(n).not.toBe("裴肃");
        expect(n).not.toBe("闻人策");
        expect(n).not.toBe("段铁锋");
      }
      expect(t.witnesses.every((w) => w.name !== "阿青")).toBe(true);
    }
    // 同日不重复发案
    const r2 = rollDailyNpcCases(r1.litigation, { day: 5, round: 22, me: "阿青", candidates: NPCS, rng: () => 0.001 });
    expect(r2.created).toHaveLength(0);
    // 次日正常重新掷
    const r3 = rollDailyNpcCases(r1.litigation, { day: 6, round: 26, me: "阿青", candidates: NPCS, rng: fixedRng() });
    expect(r3.litigation.lastDailyDay).toBe(6);
  });

  it("玩家入旁听席身份为 spectator，与当事人案自动识别原告/被告", () => {
    const t = makeTrial();
    const g = joinGallery({ ...emptyLitigation(), trials: [t] }, t.id, "阿青", 12);
    expect(g.litigation.trials[0].playerRole).toBe("spectator");
    expect(g.litigation.trials[0].transcript.some((m) => m.text.includes("旁听席"))).toBe(true);
    const opened = beginTrialHearing(g.litigation, t.id, "阿青", 12);
    expect(opened.trials[0].status).toBe("hearing");
  });
});

describe("功能 4：玩家出列担当证人", () => {
  it("具体时地人证词录为有效人证并提为证人席；空泛发誓与翻供改口判伪证罚银 20", () => {
    const t = makeTrial({ status: "hearing", phase: "open_court" });
    const lit = { ...emptyLitigation(), trials: [t] };
    const good = testifyAsPlayer(lit, t.id, {
      playerName: "阿青",
      text: `那晚二更我在东巷茶摊亲眼看见${t.defendant.name}从巷口跑过去，手里攥着绸缎庄的绣金线钱袋，灯笼照得很清楚`,
      stance: "accuse", round: 15,
    });
    expect(good.contradicted).toBe(false);
    expect(good.penalty).toBe(0);
    expect(good.weight).toBeGreaterThanOrEqual(1);
    const gt = good.litigation.trials[0];
    expect(gt.playerRole).toBe("witness");
    expect(gt.phase).toBe("witness_testimony");
    expect(gt.witnesses.some((w) => w.name === "阿青" && w.called)).toBe(true);

    // 随后改口翻供 -> 自相矛盾伪证
    const flip = testifyAsPlayer(good.litigation, t.id, {
      playerName: "阿青", text: "我收回刚才的话，那晚我根本没看见他，之前全是瞎说的，绝不反悔！", stance: "accuse", round: 16,
    });
    expect(flip.contradicted).toBe(true);
    expect(flip.penalty).toBe(20);
    expect(flip.weight).toBe(0);

    // 空口发誓 -> 伪证罚 20
    const oath = testifyAsPlayer(lit, t.id, { playerName: "阿青", text: "我发誓绝对是真的！", stance: "accuse", round: 15 });
    expect(oath.contradicted).toBe(true);
    expect(oath.penalty).toBe(20);

    // 退堂合议后不再收新证
    const delib = { ...emptyLitigation(), trials: [{ ...t, phase: "deliberation" as const, status: "hearing" as const }] };
    const late = testifyAsPlayer(delib, t.id, { playerName: "阿青", text: "补充证言二十字以上详述时地人物情节经过", stance: "accuse", round: 17 });
    expect(late.weight).toBe(0);
    expect(late.note).toContain("不再收新证");
  });
});

describe("功能 1：真实喊冤（空喊斥退、新证重审、咆哮公堂）", () => {
  it("第一次干喊免罚驳回，第二次干喊罚银，呈新物证发回重审并恢复 hearing 清掉旧判词", () => {
    const t = makeTrial({ status: "hearing", phase: "cross_examination", verdict: "guilty", verdictLabel: "罪名成立", verdictNote: "判监三日" });
    const lit = { ...emptyLitigation(), trials: [t] };
    const c1 = cryInjusticeInLitigation(lit, t.id, { playerName: "阿青", ground: "no_evidence", statement: "我冤枉啊", round: 20 });
    expect(c1.outcome).toBe("rejected");
    expect(c1.penaltyFine).toBe(0);

    // 第一次只凭堂录间隔：若在堂上做了新申述（推进堂审）再喊，不算咆哮
    const argued = applyCourtTurn(c1.litigation, t.id, {
      round: 20, playerName: "阿青", playerInput: "那晚二更我在东巷茶摊吃茶，掌柜周伯亲眼见我坐到天亮，绝非在作案现场！",
      speeches: [{ speaker: "裴肃", role: "judge", text: "周伯何在？传周伯上堂对质！" }, { speaker: "厉行云", role: "plaintiff", text: "他胡说！" }],
    });
    expect(argued.litigation.trials[0].transcript.length - (c1.litigation.trials[0].lastCrySeq ?? 0)).toBeGreaterThanOrEqual(4);
    const c1b = cryInjusticeInLitigation(argued.litigation, t.id, { playerName: "阿青", ground: "no_evidence", statement: "我冤枉啊，根本就没有人证", round: 20 });
    // 有具体陈述不落入空喊，且不触发咆哮
    expect(c1b.outcome).not.toBe("admonished");

    // 场景 A：紧跟着连点干喊，中间没有任何堂审动作 -> 按咆哮公堂罚 20
    const freshT = makeTrial({ id: "npc_test_vague2", status: "hearing", phase: "cross_examination" });
    const f1 = cryInjusticeInLitigation({ ...emptyLitigation(), trials: [freshT] }, freshT.id, { playerName: "阿青", ground: "no_evidence", statement: "我冤枉啊", round: 20 });
    const spamClick = cryInjusticeInLitigation(f1.litigation, freshT.id, { playerName: "阿青", ground: "no_evidence", statement: "冤枉冤枉", round: 20 });
    expect(spamClick.outcome).toBe("admonished");
    expect(spamClick.penaltyFine).toBe(20);

    // 场景 B：两次干喊之间隔着真实的堂审陈词争辩 -> 第二次落入「空喊再犯」罚 15
    const midArgue = applyCourtTurn(f1.litigation, freshT.id, {
      round: 20, playerName: "阿青", playerInput: "就算人有相似，那晚二更我也绝不曾在金库附近出现，请大人明查！",
      speeches: [{ speaker: "裴肃", role: "judge", text: "休得只是喊冤，拿出实证来！" }, { speaker: "厉行云", role: "plaintiff", text: "大人莫听他狡辩。" }],
    }).litigation;
    const c2 = cryInjusticeInLitigation(midArgue, freshT.id, { playerName: "阿青", ground: "no_evidence", statement: "冤枉冤枉", round: 20 });
    expect(c2.outcome).toBe("admonished");
    expect(c2.penaltyFine).toBe(15);

    // 呈新物证喊冤（独立已判旧案卷）
    const t3 = makeTrial({ id: "npc_test_vague3", status: "closed", phase: "verdict", verdict: "guilty", verdictLabel: "罪名成立", verdictNote: "判监三日" });
    const c3 = cryInjusticeInLitigation({ ...emptyLitigation(), trials: [t3] }, t3.id, {
      playerName: "阿青", ground: "new_evidence", statement: "我有药铺当晚开的诊金收条为证，二更天正在治伤根本不在金库",
      evidenceText: "百草堂药铺诊金收条一张（掌柜画押）", round: 26,
    });
    expect(c3.outcome).toBe("reopen");
    expect(c3.penaltyFine).toBe(0);
    const rt = c3.litigation.trials[0];
    expect(rt.status).toBe("hearing");
    expect(rt.verdict).toBeUndefined();
    expect(rt.verdictNote).toBeUndefined();
    expect(rt.evidence.some((e) => e.side === "defendant" && e.text.includes("诊金收条") && e.weight === 3)).toBe(true);
  });

  it("紧挨着上一轮连喊（round 差 < 2）判咆哮公堂罚银 20", () => {
    const t = makeTrial({ status: "hearing", phase: "cross_examination" });
    const lit = { ...emptyLitigation(), trials: [t] };
    const c1 = cryInjusticeInLitigation(lit, t.id, { playerName: "阿青", ground: "alibi", statement: "那晚我在东巷茶摊吃茶，掌柜可以作证，不在案发现场", round: 30 });
    const spam = cryInjusticeInLitigation(c1.litigation, t.id, { playerName: "阿青", ground: "alibi", statement: "我真的冤枉，放我出去", round: 31 });
    expect(spam.outcome).toBe("admonished");
    expect(spam.penaltyFine).toBe(20);
  });
});

describe("证人死了就没了 / 民事判词与视图契约", () => {
  it("证人死亡同步剔除其证人席位与证人证据", () => {
    const t = makeTrial({
      evidence: [
        { kind: "witness", text: "某某亲眼所见", weight: 3, side: "plaintiff", witnessName: "证人甲" },
        { kind: "physical", text: "一把匕首", weight: 2, side: "plaintiff" },
      ],
      witnesses: [{ name: "证人甲", title: "茶客", side: "plaintiff", testimony: "我看见", weight: 3, called: true }],
    });
    const r = pruneLitigationDeadWitnesses({ ...emptyLitigation(), trials: [t] }, ["证人甲"]);
    expect(r.removed).toContain("证人甲");
    expect(r.litigation.trials[0].witnesses).toHaveLength(0);
    expect(r.litigation.trials[0].evidence.every((e) => e.witnessName !== "证人甲")).toBe(true);
    expect(r.litigation.trials[0].evidence).toHaveLength(1);
  });

  it("民事纠纷胜诉赔偿与诬告反坐罚金分离计算", () => {
    const strong = makeTrial({
      plaintiff: { name: "阿青", title: "报案人", isPlayer: true, demand: "还我货款", statement: "还我货款" },
      evidence: [
        { kind: "paper", text: "画押借据", weight: 4, side: "plaintiff" },
        { kind: "witness", text: "中人作证", weight: 3, side: "plaintiff" },
      ],
      defenseScore: 0,
    });
    const out = computeDisputeOutcome(strong);
    expect(["guilty", "reduced"]).toContain(out.verdict);
    expect(out.compensation).toBeGreaterThan(0);
    expect(out.fineAmount).toBe(out.compensation); // 罪成赔付与罚金合并裁断

    const weak = makeTrial({
      plaintiff: { name: "阿青", title: "报案人", isPlayer: true, demand: "赔偿", statement: "我以为是他拿的" },
      evidence: [],
      defenseScore: 5,
    });
    const out2 = computeDisputeOutcome(weak);
    expect(out2.verdict).toBe("acquitted");
    expect(out2.fineAmount).toBe(0);
    expect(out2.compensation).toBe(0);

    const malicious = makeTrial({
      plaintiff: { name: "阿青", title: "报案人", isPlayer: true, demand: "赔偿", statement: "故意栽赃" },
      evidence: [{ kind: "paper", text: "查实伪证与指使栽赃契条", weight: 4, side: "defendant", maliciousProof: true }],
      defenseScore: 5,
    });
    const out3 = computeDisputeOutcome(malicious);
    expect(out3.verdict).toBe("false_accusation");
    expect(out3.fineAmount).toBeGreaterThan(0);
    expect(out3.compensation).toBe(0);
  });

  it("视图投影 docket 与详情都带 caseRef，normalizeLitigation 容错旧档", () => {
    const j = emptyJusticeState();
    const c: JusticeCase = {
      id: "jc_1", crime: "theft", label: "盗窃案", status: "trial", createdRound: 1, bounty: 10, fine: 20,
      evidence: [], witnesses: [], defense: [], note: "",
    } as unknown as JusticeCase;
    const ens = ensurePlayerCriminalTrial(emptyLitigation(), c, { round: 5, day: 2, me: "阿青" });
    const view = litigationView(ens.litigation, 2, ens.trial.id);
    expect(view.docket[0].caseRef).toBe("jc_1");
    expect(view.trial?.caseRef).toBe("jc_1");
    expect(normalizeLitigation(undefined)).toEqual(emptyLitigation());
    expect(j.litigation).toBeTruthy();
    void j;
  });

  it("堂审与书吏提示词包含古代世界观铁律与角色姓名，攀谈记录可写可读", () => {
    const t = makeTrial();
    const cp = buildCourtTurnPrompt(t, {
      judge: { name: "裴肃", title: "刑房推官", personality: "冷峻", speechStyle: "简短" },
      advisor: { name: "闻人策", title: "幕友", personality: "谨慎", speechStyle: "持重" },
      clerkName: "谢玄度",
      playerInput: "昨夜我在茶摊", isAction: false,
      partyPersonas: {},
    } as never);
    expect(cp.system).toContain("古代");
    expect(cp.user).toContain("裴肃");
    let lit = appendGalleryChat(emptyLitigation(), { round: 1, trialId: t.id, target: "九娘", speaker: "我", role: "旁听", fromPlayer: true, text: "你怎么看" });
    lit = appendGalleryChat(lit, { round: 1, trialId: t.id, target: "九娘", speaker: "九娘", role: "茶客", fromPlayer: false, text: "我只信证据" });
    expect(lit.chatLog).toHaveLength(2);
  });
});
