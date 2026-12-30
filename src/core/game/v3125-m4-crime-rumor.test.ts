import { describe, expect, it } from "vitest";
import {
  emptyJusticeState,
  openCase,
  removeDeadWitnesses,
  unmaskCases,
} from "./justice";
import {
  advanceReports,
  computeDisputeOutcome,
  emptyLitigation,
  fileReport,
  pruneLitigationDeadWitnesses,
  requestDossier,
  type TrialCase,
} from "./justice-trial";
import {
  buildRumorBoard,
  emptyRumorMill,
  exposeRumorAlias,
  nightAlertBonusFromRumors,
  persuadeOfficialCampaign,
  recordCrimeRumor,
  spreadStreetRumor,
  tickRumorMill,
} from "./rumor-engine";
import {
  createNightMark,
  nightTargetProfile,
  rollMaskExposure,
  rollNightPluck,
  rollNightRummage,
  rollNightSedate,
  rollNightSteal,
} from "./crime-engine";
import { visitAction, visitView } from "./town-visit";
import {
  inheritCrossChapterMemory,
  parseExtensions,
  serializeExtensions,
} from "./session-extensions";

const BASE_SHEETS: Record<string, any> = {
  主角: { skills: ["飞檐步法", "妙手"], luck: 20, age: 22 },
  花棠: { title: "磨坊少妇", gender: "女", age: 26, bio: "守磨坊的年轻少妇" },
  裴肃: { title: "主审推官", leaning: "strict", age: 52, personality: "冷峻严苛" },
  谢玄度: { title: "经历主簿", leaning: "evidence", age: 44, personality: "谨慎细密" },
  周伯: { title: "茶摊掌柜", age: 58, personality: "胆小热心爱打听" },
  石蛋儿: { title: "巡夜弓手", age: 19, personality: "老实淳朴" },
  厉行云: { title: "绸缎庄掌柜", age: 38, personality: "精明谨慎" },
};

describe("M4 司法自由度（无被告报事、同源去重、生前书证、防误判诬告、分权调卷）", () => {
  it("无被告失踪报事不暗换被告也不默认盗窃，真匿名签发凭条，同源转述合并计 1 源", () => {
    let lit = emptyLitigation();
    const r1 = fileReport(lit, {
      kind: "missing",
      anonymous: true,
      statement: "昨晚东市沈师傅出门未归",
      sourceOrigin: "脚夫甲所见",
      originPlace: "帝都值房",
      targetPlace: "云梦泽",
      day: 2,
      round: 5,
    });
    expect(r1.report.accusedName).toBe("");
    expect(r1.report.crime).toBe("");
    expect(r1.report.anonymousToken).toBe("凭条-1");
    expect(r1.report.status).toBe("open");
    expect(r1.report.arrivesDay).toBe(4);

    // 同一脚夫被另外两人转述，自动合并，不凑成三个独立目击
    const r2 = fileReport(r1.litigation, {
      kind: "tip",
      reporterName: "周伯",
      statement: "听说脚夫甲看到沈师傅没回",
      sourceOrigin: "脚夫甲所见",
      day: 2,
      round: 6,
    });
    expect(r2.merged).toBe(true);
    expect(r2.litigation.reports).toHaveLength(1);
    expect(r2.report.corroboratedBy).toContain("周伯");

    // 推进到送达日与超期悬案
    const delivered = advanceReports(r2.litigation, 4);
    expect(delivered.delivered).toHaveLength(1);
    expect(delivered.litigation.reports![0].status).toBe("investigating");
    const stalled = advanceReports(delivered.litigation, 8);
    expect(stalled.stalled).toHaveLength(1);
    expect(stalled.litigation.reports![0].status).toBe("stalled");
  });

  it("证人死后：生前签押笔录保留为书证（减权），口头人证撤除，活人证人席移除", () => {
    let j = openCase(emptyJusticeState(), {
      crime: "burglary",
      round: 3,
      evidence: [
        { kind: "witness", text: "亲笔签押笔录：见人翻窗", weight: 3, witnessName: "周伯", documentaryRecord: true },
        { kind: "witness", text: "口头指认", weight: 2, witnessName: "石蛋儿" },
      ],
    }).state;
    const pruned = removeDeadWitnesses(j, ["周伯", "石蛋儿"], 4);
    expect(pruned.fallen).toEqual(["石蛋儿"]);
    expect(pruned.preservedPapers).toEqual(["周伯"]);
    const evs = pruned.state.cases[0].evidence;
    expect(evs).toHaveLength(1);
    expect(evs[0].kind).toBe("paper");
    expect(evs[0].witnessDeceased).toBe(true);
    expect(evs[0].weight).toBe(2);

    const t: TrialCase = {
      id: "t1", title: "测试案", origin: "npc_daily", crime: "theft",
      plaintiff: { name: "甲", title: "", isPlayer: false, demand: "", statement: "" },
      defendant: { name: "乙", title: "", isPlayer: false, demand: "", statement: "" },
      status: "hearing", phase: "witness_testimony", createdRound: 1, courtDay: 1, summary: "",
      evidence: [
        { kind: "witness", text: "签押供词", weight: 3, side: "plaintiff", witnessName: "周伯", documentaryRecord: true },
      ],
      defenseScore: 0, counterCount: 0,
      witnesses: [{ name: "周伯", title: "茶摊", side: "plaintiff", testimony: "见了", weight: 3, called: true }],
      playerRole: "none", playerTestified: false, cryCount: 0, lastCryRound: -99, transcript: [],
    };
    const lp = pruneLitigationDeadWitnesses({ ...emptyLitigation(), trials: [t] }, ["周伯"]);
    expect(lp.litigation.trials[0].witnesses).toHaveLength(0);
    expect(lp.litigation.trials[0].evidence[0].kind).toBe("paper");
    expect(lp.preservedPapers).toEqual(["周伯"]);
  });

  it("同源证据去重且好心报错不误判诬告反坐，仅恶意构陷实证判 false_accusation", () => {
    const base: TrialCase = {
      id: "t2", title: "同源案", origin: "player_report", crime: "theft",
      plaintiff: { name: "阿青", title: "", isPlayer: true, demand: "", statement: "" },
      defendant: { name: "乙", title: "", isPlayer: false, demand: "", statement: "" },
      status: "scheduled", phase: "open_court", createdRound: 1, courtDay: 1, summary: "",
      evidence: [
        { kind: "witness", text: "转述1", weight: 1, side: "plaintiff", sourceOrigin: "脚夫" },
        { kind: "witness", text: "转述2", weight: 1, side: "plaintiff", sourceOrigin: "脚夫" },
        { kind: "witness", text: "转述3", weight: 1, side: "plaintiff", sourceOrigin: "脚夫" },
        { kind: "paper", text: "当晚不在场账条", weight: 2, side: "defendant" },
      ],
      defenseScore: 4, counterCount: 0, witnesses: [], playerRole: "plaintiff",
      playerTestified: false, cryCount: 0, lastCryRound: -99, transcript: [],
    };
    const innocent = computeDisputeOutcome(base);
    expect(innocent.plaintiffWeight).toBe(1);
    expect(innocent.verdict).toBe("acquitted");
    expect(innocent.fineAmount).toBe(0);

    const malicious = computeDisputeOutcome({
      ...base,
      evidence: [
        ...base.evidence,
        { kind: "paper", text: "查实伪造契条", weight: 3, side: "defendant", maliciousProof: true },
      ],
    });
    expect(malicious.verdict).toBe("false_accusation");
    expect(malicious.fineAmount).toBeGreaterThan(0);
  });

  it("分权调卷覆盖全部真实结果，且绝不自动重开庭审", () => {
    let lit = emptyLitigation();
    const ask = requestDossier(lit, { caseRef: "旧案1", op: "ask", officerName: "谢玄度", officerPost: "penal_registrar", leaning: "evidence", relationTrust: 10, round: 1 });
    expect(ask.entry.outcome).toBe("granted");
    const refuse = requestDossier(ask.litigation, { caseRef: "旧案1", op: "borrow", officerName: "谢玄度", officerPost: "judge", leaning: "evidence", relationTrust: 50, round: 2 });
    expect(refuse.entry.outcome).toBe("refused_order");
    const greedy = requestDossier(refuse.litigation, { caseRef: "旧案1", op: "excerpt", officerName: "闻人策", officerPost: "penal_registrar", leaning: "greedy", relationTrust: 10, hasBribe: false, round: 3 });
    expect(greedy.entry.outcome).toBe("ignored_indifferent");
    const copy = requestDossier(greedy.litigation, { caseRef: "旧案1", op: "excerpt", officerName: "谢玄度", officerPost: "penal_registrar", leaning: "evidence", relationTrust: 60, missingOriginal: true, hasRemoteCopy: true, round: 4 });
    expect(copy.entry.outcome).toBe("copy_only");
    const lost = requestDossier(copy.litigation, { caseRef: "旧案1", op: "excerpt", officerName: "谢玄度", officerPost: "penal_registrar", leaning: "evidence", relationTrust: 60, missingOriginal: true, hasRemoteCopy: false, round: 5 });
    expect(lost.entry.outcome).toBe("lost");
    expect(lost.litigation.trials).toHaveLength(0);
  });
});

describe("高自由度犯罪、面具隐匿、夜潜采花与舆论自运行", () => {
  it("戴面具作案立案只挂神秘名号不直接通缉真名；面具扯落时并案坐实", () => {
    const masked = openCase(emptyJusticeState(), {
      crime: "stalking", round: 2, masked: true, suspectAlias: "采花大盗", identityConfirmed: false,
      evidence: [{ kind: "witness", text: "夜见蒙面黑影", weight: 2 }],
    }).state;
    expect(masked.wanted).toBe("clear");
    expect(masked.bounty).toBeGreaterThan(0);
    expect(masked.cases[0].suspectAlias).toBe("采花大盗");

    const exp = rollMaskExposure({ masked: true, isAcquaintance: true, heardVoice: true, criticalFail: false, die: 3 });
    expect(exp.exposed).toBe(true);
    const unmasked = unmaskCases(masked, "采花大盗", "熟人认出身形", 3);
    expect(unmasked.unmaskedCount).toBe(1);
    expect(unmasked.state.wanted).not.toBe("clear");
  });

  it("偷窃、迷香、采花三结局、翻查与留字均可正确结算", () => {
    const target = nightTargetProfile("花棠", "磨坊少妇", BASE_SHEETS.花棠);
    const steal = rollNightSteal({ skill: 4, luck: 2, noise: 0, bag: {}, awake: false, sedated: false, masked: true, die: 15, target });
    expect(steal.ok).toBe(true);
    expect(steal.item).toBeTruthy();

    const sed = rollNightSedate({ skill: 3, luck: 1, bag: { 迷香: 1 }, die: 14, target });
    expect(sed.ok).toBe(true);
    expect(sed.consumeItem).toBe("迷香");

    const stealth = rollNightPluck({ mode: "tease", skill: 4, luck: 2, noise: 0, sedated: true, masked: true, affection: 10, desire: 0, die: 14, target });
    expect(stealth.outcome).toBe("stealth_success");
    expect(stealth.rumorAlias).toBe("采花大盗");

    const romance = rollNightPluck({ mode: "tease", skill: 0, luck: 0, noise: 5, sedated: false, masked: false, affection: 60, desire: 35, die: 4, target });
    expect(romance.outcome).toBe("romance");
    expect(romance.relationDelta?.affection).toBeGreaterThan(0);

    const caught = rollNightPluck({ mode: "bold", skill: 0, luck: 0, noise: 5, sedated: false, masked: true, affection: 0, desire: 0, die: 1, target });
    expect(caught.outcome).toBe("caught");
    expect(caught.criticalFail).toBe(true);

    const rum = rollNightRummage({ skill: 3, luck: 2, noise: 0, die: 15, target, place: "磨坊" });
    expect(rum.ok).toBe(true);
    expect(rum.item).toBe("私密书信");

    const mk = createNightMark({ alias: "采花大盗", message: "今夜借香一缕", place: "栖云酒楼", day: 3 });
    expect(mk.alias).toBe("采花大盗");
  });

  it("采花传闻累积抬高夜锁警觉，且游说官府传播炸天帮会产出真实相信者并写入正文看板", () => {
    let mill = emptyRumorMill();
    mill = recordCrimeRumor(mill, { alias: "采花大盗", crimeLabel: "夜扰", place: "栖云酒楼", detail: "丢了绣帕", linkedToPlayer: false, day: 1, heatGain: 22 }).mill;
    mill = recordCrimeRumor(mill, { alias: "采花大盗", crimeLabel: "夜扰", place: "柳巷", detail: "留字挑衅", linkedToPlayer: false, day: 2, heatGain: 30 }).mill;
    expect(nightAlertBonusFromRumors(mill)).toBe(2);

    const boardBefore = buildRumorBoard(mill, ["周伯"]);
    expect(boardBefore).toContain("采花大盗");
    expect(boardBefore).toContain("禁止无据直接认定主角");

    // 游说官府联合宣讲「炸天帮即将毁灭世界」
    const pitched = persuadeOfficialCampaign(mill, {
      headline: "炸天帮即将毁灭世界",
      detail: "已有暗桩传来毁城密报",
      personaTag: "炸天帮",
      officialName: "裴肃",
      officialPost: "judge",
      leaning: "strict",
      playerFame: 40,
      trust: 40,
      hasEvidence: true,
      bribe: 30,
      die: 18,
      day: 3,
      me: "主角",
    });
    expect(pitched.ok).toBe(true);
    expect(pitched.topic?.endorsedBy).toContain("巡守卫所");

    const ticked = tickRumorMill(pitched.mill, { day: 5, sheets: BASE_SHEETS, me: "主角" });
    const zt = ticked.topics.find((t) => t.headline.includes("炸天帮"))!;
    expect(Object.values(zt.believers).some((r) => r.stance === "believes")).toBe(true);
    expect(buildRumorBoard(ticked, ["周伯", "石蛋儿"])).toContain("炸天帮即将毁灭世界");

    // 揭面具暴露后绑定真名
    const exposed = exposeRumorAlias(ticked, "采花大盗", "主角", 5);
    expect(exposed.topics.find((t) => t.personaTag === "采花大盗")?.linkedToPlayer).toBe(true);

    // 扩展态序列化与跨章继承完整保留 rumorMill
    const sp = spreadStreetRumor(exposed, { headline: "茶摊新风声", detail: "有人夜见黑影", place: "茶摊", day: 5 });
    const parsed = parseExtensions(serializeExtensions({ ...parseExtensions(null), rumorMill: sp.mill }));
    expect(parsed.rumorMill?.topics.length).toBeGreaterThanOrEqual(3);
    const inherited = inheritCrossChapterMemory(parsed);
    expect(inherited.rumorMill?.topics.length).toBe(parsed.rumorMill?.topics.length);
  });

  it("visitAction 端到端闭环：戴面具 → 潜入民居 → 偷窃 → 留字 → 换日传闻扩散", () => {
    let ext: any = parseExtensions({ clock: { day: 3, period: 3 }, townBag: { 面具: 1, 撬锁工具: 1 } });
    const run = (op: string, extra: Record<string, any> = {}, roll = 0.99) => {
      const r = visitAction(ext, "主角", BASE_SHEETS, { op, ...extra }, 1, roll);
      ext = parseExtensions({ ...ext, ...r.patch });
      return r;
    };
    run("enter", { venue: "homes", room: "mill" });
    run("nightMask", { masked: true });
    expect(ext.justice.masked).toBe(true);
    run("sneak", {}, 0.95);
    const vIn = visitView(ext, "主角", BASE_SHEETS);
    expect(vIn.entry.infiltrated).toBe(true);
    const st = run("nightSteal", {}, 0.95);
    expect(st.msg).toContain("暗中得手");
    const mk = run("nightMark", { alias: "采花大盗", message: "明夜再来" });
    expect(mk.msg).toContain("采花大盗");
    expect(ext.rumorMill.topics.some((t: any) => t.personaTag === "采花大盗" && !t.linkedToPlayer)).toBe(true);
    // 过夜换日自动触发传闻自运行并清空本夜 acted
    run("dawn");
    expect(ext.townVisit.night.acted).toEqual([]);
    expect(ext.rumorMill.lastTickDay).toBeGreaterThanOrEqual(4);
  });
});
