import { describe, it, expect } from "vitest";
import { arraign, reportCourtGear, shouldReportCourtGear } from "./palace-law";
import { emptyJusticeState, openCase, judgeCase, setCaseStatus, evidenceWeight, CRIME_DEFS } from "./justice";
import {
  emptyLitigation,
  seatGallery,
  ensurePlayerCriminalTrial,
  applyCourtTurn,
  appendCourtSpeeches,
  buildCourtTurnPrompt,
  litigationView,
  normalizeLitigation,
  rollDailyNpcCases,
  type TrialCase,
} from "./justice-trial";
import type { Visit } from "./palace";
const makeVisit = (): Visit => ({
  venue: "palace",
  room: "court",
  zone: "",
  last: "",
  night: { scene: null, access: "", patrol: null },
  palace: {
    grants: [],
    covert: [],
    allowed: [],
    vouched: false,
    service: { shift: null },
  },
} as unknown as Visit);

function makeCast(me = "陆岑") {
  return {
    [me]: { name: me, age: 24, gender: "男", title: "旅人" },
    沈知微: { name: "沈知微", age: 26, title: "茶坊掌柜", personality: "冷静" },
    林长风: { name: "林长风", age: 30, title: "布庄伙计", personality: "热心" },
    周明远: { name: "周明远", age: 40, title: "药铺郎中", personality: "稳重" },
    韩铁柱: { name: "韩铁柱", age: 28, title: "铁匠", personality: "耿直" },
    顾清荷: { name: "顾清荷", age: 22, title: "绣娘", personality: "细心" },
    陈老三: { name: "陈老三", age: 52, title: "更夫", personality: "警觉" },
  };
}

describe("04 · 被捕转庭审（arraign）与重复押解幂等", () => {
  it("实名通缉、擅闯、私通被抓均先收押再进庭审；重复押解或重载不重开新案且不回退 trial 状态", () => {
    // 1. 实名通缉：无新 charge 重复押解，复用原案编号
    const base = openCase(emptyJusticeState(), {
      crime: "theft",
      round: 2,
      identityConfirmed: true,
      evidence: [{ kind: "witness", witnessName: "陈老三", text: "亲见夜盗钱袋", weight: 3 }],
    }).state;
    const origId = base.cases[0].id;
    const v = makeVisit();
    const law1 = arraign(v, { justice: base }, "陆岑", 3, 2);
    expect(v.venue).toBe("justice");
    expect(v.room).toBe("court");
    expect(law1.cases).toHaveLength(1);
    expect(law1.cases[0].id).toBe(origId);
    expect(law1.cases[0].status).toBe("custody");
    const trial1 = law1.litigation!.trials.find((t) => t.caseRef === origId)!;
    expect(trial1).toBeTruthy();

    // 重复押解（此时原案已是 custody，绝不另开 defiance 案）
    const v2 = makeVisit();
    const law2 = arraign(v2, { justice: law1 }, "陆岑", 4, 2);
    expect(law2.cases).toHaveLength(1);
    expect(law2.cases[0].id).toBe(origId);
    expect(law2.litigation!.trials).toHaveLength(1);
    expect(law2.litigation!.trials[0].id).toBe(trial1.id);

    // 进入 trial 后再次押解，状态保持 trial 不回退 custody
    const lawInTrial = setCaseStatus(law2, origId, "trial", 5);
    const v3 = makeVisit();
    const law3 = arraign(v3, { justice: lawInTrial }, "陆岑", 6, 2);
    expect(law3.cases).toHaveLength(1);
    expect(law3.cases[0].id).toBe(origId);
    expect(law3.cases[0].status).toBe("trial");
    expect(law3.litigation!.trials[0].id).toBe(trial1.id);

    // 2. 宫禁重罪（擅闯/私通）被抓：重罪证据 >= 4 仍先押解提堂，不直接写死
    for (const crime of ["palace_intrusion", "palace_affair"] as const) {
      const vp = makeVisit();
      const j = arraign(vp, { justice: emptyJusticeState() }, "陆岑", 7, 3, {
        crime,
        witness: "陈老三",
        line: `陈老三亲见${crime}`,
      });
      expect(vp.venue).toBe("justice");
      expect(vp.room).toBe("court");
      const c = j.cases[0];
      expect(c.crime).toBe(crime);
      expect(c.status).toBe("custody");
      expect(c.verdict).toBeUndefined();
      expect(evidenceWeight(c)).toBeGreaterThanOrEqual(4);
      // 走既有判决链：无反证时判死刑并进入三日复核期，绝不直接 executed
      const judged = judgeCase(j, c.id, { defenseScore: 0, counterEvidence: 0, roll: 50, round: 7 });
      expect(judged.verdict).toBe("death");
      const after = judged.state.cases[0];
      expect(after.status).toBe("trial");
      expect(after.reviewUntil).toBe(10);
      // 有力反证可免死或开释
      const freed = judgeCase(j, c.id, { defenseScore: 6, counterEvidence: 4, roll: 80, round: 7 });
      expect(["acquitted", "reduced"]).toContain(freed.verdict);
    }
  });

  it("arraign 在 witness 为空时不写入空 witnessName", () => {
    const v = makeVisit();
    const j = arraign(v, { justice: emptyJusticeState() }, "陆岑", 3, 2, {
      crime: "palace_intrusion",
      witness: "",
      line: "守门值卒拿获",
    });
    const ev = j.cases[0].evidence[0];
    expect(ev.witnessName).toBeUndefined();
  });

  it("palace_tailoring 升格为重罪并对齐 02 v2 reportCourtGear 去重举报进庭审链", () => {
    expect(CRIME_DEFS.palace_tailoring).toMatchObject({
      severity: 3,
      capital: true,
      baseDays: 30,
      baseFine: 300,
      baseBounty: 160,
    });
    expect(shouldReportCourtGear({ title: "金吾卫校尉" })).toBe(true);
    expect(shouldReportCourtGear({ relationState: { axes: { trust: 60 } } })).toBe(false);
    expect(shouldReportCourtGear({ title: "金吾卫校尉" }, false)).toBe(false);

    const law1 = reportCourtGear(emptyJusticeState(), {
      me: "陆岑",
      witness: "陈老三",
      itemName: "内侍常服",
      itemId: "u1",
      action: "私售",
      round: 5,
    });
    expect(law1.cases).toHaveLength(1);
    expect(law1.cases[0].crime).toBe("palace_tailoring");
    expect(evidenceWeight(law1.cases[0])).toBeGreaterThanOrEqual(4);
    // 同罪名+同证人+同物去重
    const lawDup = reportCourtGear(law1, {
      me: "陆岑",
      witness: "陈老三",
      itemName: "内侍常服",
      itemId: "u1",
      action: "私售",
      round: 6,
    });
    expect(lawDup.cases).toHaveLength(1);

    // 举报立案后押解进庭审并判重罪三日复核，绝不直接写死
    const v = makeVisit();
    const arraigned = arraign(v, { justice: lawDup }, "陆岑", 7, 3);
    expect(v.venue).toBe("justice");
    expect(arraigned.cases[0].id).toBe(law1.cases[0].id);
    const judged = judgeCase(arraigned, law1.cases[0].id, { defenseScore: 0, counterEvidence: 0, roll: 50, round: 7 });
    expect(judged.verdict).toBe("death");
    expect(judged.state.cases[0].status).toBe("trial");
    expect(judged.state.cases[0].reviewUntil).toBe(10);
  });
});

describe("04 · 旁听席生成、排除、稳定与防杜撰", () => {
  it("本人案 1-3 人、他案 0-3 人，排除当事人、证人（含 evidence.witnessName）与玩家本人，读档不重抽", () => {
    const c = openCase(emptyJusticeState(), {
      crime: "palace_intrusion",
      round: 2,
      evidence: [
        { kind: "witness", witnessName: "陈老三", text: "亲见翻墙", weight: 3 },
        { kind: "witness", witnessName: "顾清荷", text: "听见动静", weight: 1 },
      ],
    }).state.cases[0];
    const lit0 = ensurePlayerCriminalTrial(emptyLitigation(), c, { round: 2, day: 1, me: "陆岑" }).litigation;
    // 故意把 witness 列表删掉一个，验证 evidence.witnessName（顾清荷）仍被排除
    lit0.trials[0].witnesses = lit0.trials[0].witnesses.filter((w) => w.name !== "顾清荷");
    const pool = ["陆岑", "陈老三", "顾清荷", "沈知微", "林长风", "周明远", "韩铁柱"];
    const seated = seatGallery(lit0, pool, () => 0.99);
    const g1 = [...seated.trials[0].gallery!];
    expect(g1.length).toBeGreaterThanOrEqual(1);
    expect(g1.length).toBeLessThanOrEqual(3);
    expect(g1).not.toContain("陆岑");
    expect(g1).not.toContain("陈老三");
    expect(g1).not.toContain("顾清荷");
    expect(g1).not.toContain("巡守卫所控方");

    // 读档/刷新稳定：换 rng 绝不重抽
    const reloaded = normalizeLitigation(JSON.parse(JSON.stringify(seated)));
    const reseated = seatGallery(reloaded, pool, () => 0.01);
    expect(reseated.trials[0].gallery).toEqual(g1);

    // 有人后来离场/死亡：仅移除该人，不补新随机人
    const pruned = seatGallery(reseated, pool.filter((n) => n !== g1[0]), () => 0.5);
    expect(pruned.trials[0].gallery).toEqual(g1.slice(1));

    // 无人可选：按实际人数处理（[]），且保持 [] 不重抽
    const emptyPoolLit = ensurePlayerCriminalTrial(emptyLitigation(), c, { round: 2, day: 1, me: "陆岑" }).litigation;
    const noneSeated = seatGallery(emptyPoolLit, ["陆岑", "陈老三"], () => 0.99);
    expect(noneSeated.trials[0].gallery).toEqual([]);
    const again = seatGallery(noneSeated, pool, () => 0.99);
    expect(again.trials[0].gallery).toEqual([]);
  });

  it("伪造旁听者姓名绝不写入堂录 transcript", () => {
    const t: TrialCase = {
      id: "tr_g",
      title: "测试案",
      origin: "player_criminal",
      crime: "palace_intrusion",
      plaintiff: { name: "巡守卫所控方", title: "控方", isPlayer: false, demand: "依律惩治", statement: "指控" },
      defendant: { name: "陆岑", title: "被告", isPlayer: true, demand: "申辩", statement: "申辩" },
      status: "hearing",
      phase: "cross_examination",
      createdRound: 1,
      courtDay: 1,
      summary: "测试",
      evidence: [],
      defenseScore: 0,
      counterCount: 0,
      witnesses: [],
      playerRole: "defendant",
      playerTestified: false,
      cryCount: 0,
      lastCryRound: -99,
      gallery: ["沈知微"],
      transcript: [],
    };
    const lit = { ...emptyLitigation(), trials: [t] };
    const r = applyCourtTurn(lit, t.id, {
      round: 2,
      playerName: "陆岑",
      playerInput: "请问诸位怎么看",
      speeches: [
        { speaker: "沈知微", role: "spectator", text: "这证词前后对不上。" },
        { speaker: "凭空杜撰的路人甲", role: "spectator", text: "我亲眼看见他偷的！" },
      ],
    });
    expect(r.trial!.transcript.some((m) => m.speaker === "沈知微")).toBe(true);
    expect(r.trial!.transcript.some((m) => m.speaker === "凭空杜撰的路人甲")).toBe(false);

    const lit2 = appendCourtSpeeches(r.litigation, t.id, [
      { speaker: "杜撰路人乙", role: "spectator", text: "假话" },
    ], 3);
    expect(lit2.trials[0].transcript.some((m) => m.speaker === "杜撰路人乙")).toBe(false);

    const pr = buildCourtTurnPrompt(t, {
      judge: { name: "裴肃", title: "推官", leaningLabel: "据证慎刑" },
      advisor: null,
      clerkName: "谢玄度",
      partyPersonas: {},
      recentTranscript: [],
      playerInput: "测试",
    });
    expect(pr.user).toContain("沈知微");
  });

  it("他案（npc_daily）允许 0-3 名旁听者", () => {
    const rolled = rollDailyNpcCases(emptyLitigation(), {
      day: 2,
      round: 4,
      me: "陆岑",
      candidates: Object.entries(makeCast()).filter(([n]) => n !== "陆岑").map(([name, s]) => ({
        name,
        title: s.title,
        role: s.title,
        personality: s.personality || "",
        speech: "",
        background: "",
      })),
      rng: () => 0.05,
    });
    expect(rolled.created.length).toBeGreaterThanOrEqual(1);
    const seated0 = seatGallery(structuredClone(rolled.litigation), Object.keys(makeCast()).filter((n) => n !== "陆岑"), () => 0.0);
    expect(seated0.trials[0].gallery!.length).toBe(0);
    const seated3 = seatGallery(structuredClone(rolled.litigation), Object.keys(makeCast()).filter((n) => n !== "陆岑"), () => 0.99);
    expect(seated3.trials[0].gallery!.length).toBeLessThanOrEqual(3);
  });
});
