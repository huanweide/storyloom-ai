import { describe, it, expect, vi, beforeEach } from "vitest";
import { emptyJusticeState } from "@/core/game/justice";
import { emptyLitigation, type TrialCase } from "@/core/game/justice-trial";

const dbState: { session: any; sheets: Record<string, any> } = { session: null, sheets: {} };
const courtLlmMock = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    gameSession: {
      findUnique: vi.fn(async () => dbState.session),
    },
  },
}));

vi.mock("@/core/llm/court-llm", () => ({
  courtLlmComplete: (...args: any[]) => courtLlmMock(...args),
  getCourtLlmConfig: vi.fn(async () => ({ label: "mock-court-llm" })),
}));

vi.mock("@/core/game/state-write", () => ({
  stateWriter: {
    updateSheets: vi.fn(async (_sagaId: string, fn: any) => {
      const out = await fn({ sheets: structuredClone(dbState.sheets) });
      if (out?.sheets) dbState.sheets = structuredClone(out.sheets);
      return { sheets: structuredClone(dbState.sheets), result: out?.result };
    }),
    updateSession: vi.fn(async (_sessionId: string, fn: any) => {
      const ext = JSON.parse(dbState.session.extensions || "{}");
      const out = await fn({
        ext,
        round: dbState.session.currentRound || 1,
        items: [],
        stateId: "st_p2",
      });
      if (out?.patch) {
        const nextExt = { ...ext, ...out.patch };
        dbState.session.extensions = JSON.stringify(nextExt);
      }
      return { result: out?.result };
    }),
  },
}));

import { POST as justicePOST } from "./route";

function makeReq(body: any) {
  return new Request("http://127.0.0.1/api/game/world/justice", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId: "sess_p2", ...body }),
  });
}

function seedTrial(trial: TrialCase, walletAmount = 1200) {
  const sheets: Record<string, any> = {
    陆岑: { name: "陆岑", age: 24, gender: "男", title: "旅人" },
    林掌柜: { name: "林掌柜", age: 40, gender: "男", title: "布庄掌柜" },
    周二: { name: "周二", age: 29, gender: "男", title: "脚夫" },
    沈知微: { name: "沈知微", age: 26, gender: "女", title: "茶坊掌柜" },
    闻人策: { name: "闻人策", age: 46, gender: "男", title: "主审推官", leaning: "greedy" },
    顾文秉: { name: "顾文秉", age: 36, gender: "男", title: "刑名幕友", leaning: "evidence" },
    谢玄度: { name: "谢玄度", age: 44, gender: "男", title: "经历主簿", leaning: "evidence" },
  };
  const j = {
    ...emptyJusticeState(),
    career: {
      version: 1,
      initialized: true,
      seats: { judge: "闻人策", advisor: "顾文秉", penal_registrar: "谢玄度" },
      applicants: [],
      appointedAt: {},
      logs: [],
      fallen: [],
    },
    litigation: { ...emptyLitigation(), trials: [trial] },
  };
  dbState.sheets = structuredClone(sheets);
  dbState.session = {
    id: "sess_p2",
    currentRound: 6,
    extensions: JSON.stringify({
      clock: { day: 2, period: 1, clockVersion: 2 },
      economy: { version: 1, wallet: { amount: walletAmount, currency: "灵石", ledger: [] }, accounts: [] },
      justice: j,
    }),
    saga: {
      id: "saga_p2",
      playAsName: "陆岑",
      sourceSnapshot: "",
      characterSheets: dbState.sheets,
    },
  };
}

function baseTrial(overrides: Partial<TrialCase> = {}): TrialCase {
  return {
    id: "tr_r2",
    title: "林掌柜诉周二·盗窃案",
    origin: "npc_daily",
    crime: "theft",
    plaintiff: { name: "林掌柜", title: "布庄掌柜", isPlayer: false, demand: "追银", statement: "昨晚二更失窃" },
    defendant: { name: "周二", title: "脚夫", isPlayer: false, demand: "清白", statement: "我没有", plea: "你血口喷人" },
    status: "hearing",
    phase: "cross_examination",
    createdRound: 2,
    courtDay: 2,
    summary: "失窃案",
    evidence: [{ kind: "witness", text: "风闻有人影", weight: 1, side: "plaintiff" }],
    defenseScore: 0,
    counterCount: 0,
    witnesses: [{ name: "林掌柜", title: "苦主", side: "plaintiff", testimony: "听人说的", weight: 1, called: false }],
    playerRole: "spectator",
    playerTestified: false,
    cryCount: 0,
    lastCryRound: -99,
    gallery: ["沈知微"],
    transcript: [],
    ...overrides,
  };
}

describe("包 2 · /api/game/world/justice 路由集成测试", () => {
  beforeEach(() => {
    courtLlmMock.mockReset();
    courtLlmMock.mockResolvedValue({
      json: {
        speeches: [
          { speaker: "闻人策", role: "judge", text: "逐一核对。" },
          { speaker: "林掌柜", role: "plaintiff", text: "就是他！" },
          { speaker: "周二", role: "defendant", text: "狗贼胡说！" },
          { speaker: "沈知微", role: "spectator", text: "啧啧啧" },
        ],
      },
    });
  });

  it("court_say 严控秩序节拍：单轮最多 2 位接话，不刷屏", async () => {
    seedTrial(baseTrial());
    const r = await justicePOST(makeReq({ action: "court_say", trialId: "tr_r2", text: "这案子证据太薄了吧？" }));
    const d = await r.json();
    expect(d.ok).toBe(true);
    const transcript = d.view.litigation.trial.transcript;
    // 玩家 1 条 + 堂上回应最多 2 条
    const nonPlayer = transcript.filter((m: any) => m.role !== "player" && m.kind !== "stage");
    expect(nonPlayer.length).toBeLessThanOrEqual(2);
  });

  it("防草草结案拦截与疑罪从无：未查透推进宣判被拦下并追问，达上限按疑罪从无宣判", async () => {
    seedTrial(baseTrial({ phase: "deliberation" }));
    const blocked = await justicePOST(makeReq({ action: "court_advance", trialId: "tr_r2" }));
    const bJson = await blocked.json();
    expect(bJson.ok).toBe(true);
    expect(bJson.auditHeld).toBe(true);
    expect(bJson.view.litigation.trial.status).toBe("hearing");
    expect(bJson.view.litigation.trial.phase).toBe("deliberation");

    // 连续推进达软上限后，裁定「疑罪从无」
    let finalJson = bJson;
    for (let i = 0; i < 6; i++) {
      const adv = await justicePOST(makeReq({ action: "court_advance", trialId: "tr_r2" }));
      finalJson = await adv.json();
      if (finalJson.view.litigation.trial.status === "closed") break;
    }
    expect(finalJson.view.litigation.trial.status).toBe("closed");
    expect(finalJson.view.litigation.trial.verdictLabel).toContain("疑罪从无");
  });

  it("贿赂法官真扣灵石并偏判；检举黑幕掀翻偏判发回重审", async () => {
    seedTrial(baseTrial({ phase: "deliberation", evidence: [] }), 1000);
    const bribed = await justicePOST(makeReq({
      action: "judge_bribe",
      trialId: "tr_r2",
      side: "plaintiff",
      amount: 450,
      detail: "私送银票求定周二盗窃",
    }));
    const brJson = await bribed.json();
    expect(brJson.ok).toBe(true);
    expect(brJson.accepted).toBe(true);
    expect(brJson.wallet).toBe(550);

    // 推进宣判 → 原告无证仍偏判罪成
    courtLlmMock.mockResolvedValueOnce({ json: { verdictNote: "本官断其有罪。", reactions: [] } });
    const adv = await justicePOST(makeReq({ action: "court_advance", trialId: "tr_r2" }));
    const aJson = await adv.json();
    expect(aJson.ok).toBe(true);
    expect(aJson.view.litigation.trial.verdict).toBe("guilty");
    expect(aJson.view.litigation.trial.biased).toBe(true);

    // 检举黑幕 → 掀翻偏判重开
    const exp = await justicePOST(makeReq({ action: "judge_expose", trialId: "tr_r2" }));
    const eJson = await exp.json();
    expect(eJson.ok).toBe(true);
    expect(eJson.view.litigation.trial.status).toBe("hearing");
    expect(eJson.view.litigation.trial.judgeInfluence.exposed).toBe(true);
  });

  it("威胁法官可屈服留痕；旁听举手点破谋逆提格重审，无据胡闹警告/逐出", async () => {
    seedTrial(baseTrial({ phase: "witness_testimony" }), 500);
    const th = await justicePOST(makeReq({
      action: "judge_threaten",
      trialId: "tr_r2",
      side: "defendant",
      leverage: 5,
      detail: "手握其暗账抄本",
    }));
    const thJson = await th.json();
    expect(thJson.ok).toBe(true);
    expect(thJson.accepted).toBe(true);

    // 举手点破谋逆
    const rh = await justicePOST(makeReq({
      action: "raise_hand",
      trialId: "tr_r2",
      statement: "禀大人！周二银袋里藏着暗通外藩的谋逆密信，另有主谋同伙！",
      evidenceText: "半枚外藩铜符",
    }));
    const rhJson = await rh.json();
    expect(rhJson.ok).toBe(true);
    expect(rhJson.outcome).toBe("escalate");
    expect(rhJson.view.litigation.trial.escalated).toBe(true);
    expect(rhJson.view.litigation.trial.articleId).toBe("pc_101");

    // 另开胡闹用例测警告/逐出
    seedTrial(baseTrial({ id: "tr_r3", phase: "witness_testimony" }), 500);
    const w1 = await (await justicePOST(makeReq({ action: "raise_hand", trialId: "tr_r3", statement: "哈哈哈好玩" }))).json();
    expect(w1.outcome).toBe("warn");
    const w2 = await (await justicePOST(makeReq({ action: "raise_hand", trialId: "tr_r3", statement: "嘻嘻闹着玩" }))).json();
    expect(w2.outcome).toBe("eject");
    expect(w2.view.litigation.trial.galleryEjected).toBe(true);
  });
});
