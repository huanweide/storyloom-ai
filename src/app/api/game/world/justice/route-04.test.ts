import { describe, it, expect, vi, beforeEach } from "vitest";
import { arraign } from "@/core/game/palace-law";
import { emptyJusticeState } from "@/core/game/justice";
import { litigationView } from "@/core/game/justice-trial";
import type { Visit } from "@/core/game/palace";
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

// 路由级内存 mock（不触碰真实 SQLite 与真实 LLM）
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
        stateId: "st_1",
      });
      if (out?.patch) {
        const nextExt = { ...ext, ...out.patch };
        dbState.session.extensions = JSON.stringify(nextExt);
      }
      return { result: out?.result };
    }),
  },
}));

import { GET as justiceGET, POST as justicePOST } from "./route";

function seedSession(ext: Record<string, any>, sheets: Record<string, any>, me = "陆岑", round = 4) {
  dbState.sheets = structuredClone(sheets);
  dbState.session = {
    id: "sess_04",
    currentRound: round,
    extensions: JSON.stringify(ext),
    saga: {
      id: "saga_04",
      playAsName: me,
      sourceSnapshot: "",
      characterSheets: dbState.sheets,
    },
  };
}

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

function makeReq(url: string, body?: any) {
  if (!body) return new Request(url, { method: "GET" });
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId: "sess_04", ...body }),
  });
}

describe("04 · /api/game/world/justice GET/POST 一致性、权限与恢复回归", () => {
  beforeEach(() => {
    courtLlmMock.mockReset();
    courtLlmMock.mockResolvedValue({ text: "听着有点门道。", json: null });
  });

  it("arraign 后直接 POST court_say 与随后 GET 重载旁听席完全一致；合法旁听发言成功，伪造/离场/死亡/羁押均 409 拦截", async () => {
    const v = makeVisit();
    const law = arraign(v, { justice: emptyJusticeState() }, "陆岑", 4, 2, {
      crime: "palace_intrusion",
      witness: "陈老三",
      line: "陈老三亲见陆岑翻过西廊",
    });
    const sheets = makeCast("陆岑");
    seedSession({ clock: { day: 2, period: 1 }, justice: law }, sheets, "陆岑", 4);
    const tid = law.litigation!.trials[0].id;

    // 1. 直接 POST court_say（尚未 GET 过），应同步幂等落座旁听席并过滤模型伪造旁听发言
    courtLlmMock.mockResolvedValueOnce({
      json: {
        speeches: [
          { speaker: "裴肃", role: "judge", text: "细说缘由。" },
          { speaker: "假冒旁听人", role: "spectator", text: "我来胡说八道" },
        ],
      },
    });
    const sayRes = await justicePOST(makeReq("http://127.0.0.1/api/game/world/justice", {
      action: "court_say",
      trialId: tid,
      text: "昨夜我并非闯入禁宫，请传证人对质。",
    }));
    const sayJson = await sayRes.json();
    expect(sayJson.ok).toBe(true);
    const postGallery: string[] = sayJson.view.litigation.trial.gallery;
    expect(postGallery.length).toBeGreaterThanOrEqual(1);
    expect(postGallery).not.toContain("陆岑");
    expect(postGallery).not.toContain("陈老三");
    expect(sayJson.view.litigation.trial.transcript.some((m: any) => m.speaker === "假冒旁听人")).toBe(false);

    // 2. 重复调用 trial_open 不重开一案（409 保护）
    const dupOpen = await justicePOST(makeReq("http://127.0.0.1/api/game/world/justice", {
      action: "trial_open",
      caseId: law.cases[0].id,
      kind: "player_case",
    }));
    expect(dupOpen.status).toBe(409);

    // 3. 随后 GET（模拟刷新/重载），旁听席完全一致
    const getRes = await justiceGET(makeReq("http://127.0.0.1/api/game/world/justice?sessionId=sess_04"));
    const getJson = await getRes.json();
    expect(getJson.ok).toBe(true);
    expect(getJson.view.litigation.trial.gallery).toEqual(postGallery);
    expect(getJson.view.litigation.trial.id).toBe(tid);

    // 4. 合法旁听发言成功并落盘
    const legit = postGallery[0];
    courtLlmMock.mockResolvedValueOnce({ text: "我看这事还得多查查。" });
    const chatOk = await justicePOST(makeReq("http://127.0.0.1/api/game/world/justice", {
      action: "court_chat",
      trialId: tid,
      target: "spectator",
      targetName: legit,
      message: "你怎么看这案子？",
    }));
    const chatOkJson = await chatOk.json();
    expect(chatOkJson.ok).toBe(true);
    expect(chatOkJson.targetName).toBe(legit);

    // 5. 伪造旁听者（不在席 / 空名 / 伪造证人 / 不存在 trialId）均 409 拒绝，绝不 fallback 杜撰路人
    const badCases = [
      { action: "court_chat", trialId: tid, target: "spectator", targetName: "假冒旁听甲", message: "喂" },
      { action: "court_chat", trialId: tid, target: "spectator", targetName: "", message: "喂" },
      { action: "court_chat", trialId: tid, target: "spectator", targetName: "陈老三", message: "证人冒充旁听" },
      { action: "court_chat", trialId: tid, target: "witness", targetName: "假冒证人乙", message: "喂" },
      { action: "court_chat", trialId: "no_such_trial", target: "spectator", targetName: legit, message: "喂" },
    ];
    for (const payload of badCases) {
      const r = await justicePOST(makeReq("http://127.0.0.1/api/game/world/justice", payload));
      expect(r.status, JSON.stringify(payload)).toBe(409);
      const j = await r.json();
      expect(j.ok).toBe(false);
    }

    // 6. 合法旁听者中途晕倒（trainingState.fainted），POST 应拦截并 GET 后将其移出旁听席
    dbState.sheets[legit].trainingState = { fainted: true };
    dbState.session.saga.characterSheets = dbState.sheets;
    const faintRes = await justicePOST(makeReq("http://127.0.0.1/api/game/world/justice", {
      action: "court_chat",
      trialId: tid,
      target: "spectator",
      targetName: legit,
      message: "醒醒",
    }));
    expect(faintRes.status).toBe(409);

    const getAfterFaint = await (await justiceGET(makeReq("http://127.0.0.1/api/game/world/justice?sessionId=sess_04"))).json();
    expect(getAfterFaint.view.litigation.trial.gallery).not.toContain(legit);
  });

  it("无人可选时 GET/POST 均返回空旁听席，不编造身份；判决后重载保留判词与堂录", async () => {
    const v = makeVisit();
    const law = arraign(v, { justice: emptyJusticeState() }, "陆岑", 4, 2, {
      crime: "palace_intrusion",
      witness: "陈老三",
      line: "陈老三亲见陆岑翻墙",
    });
    // 只有主角与证人，且先跑一次 syncCareer 后把其余候补卡标为离场（away:true）模拟全场无人可选
    const minimal = {
      陆岑: { name: "陆岑", age: 24, title: "旅人" },
      陈老三: { name: "陈老三", age: 52, title: "更夫" },
    };
    seedSession({ clock: { day: 2, period: 1 }, justice: law }, minimal, "陆岑", 4);
    const tid = law.litigation!.trials[0].id;
    // 首次 GET 触发官卡池初始化，再将所有非主角/非证人/非在任卡标为外出离场，验证后续 GET/POST 返回 [] 且不杜撰
    await justiceGET(makeReq("http://127.0.0.1/api/game/world/justice?sessionId=sess_04"));
    const curExt = JSON.parse(dbState.session.extensions);
    const curTrial = curExt.justice.litigation.trials.find((t: any) => t.id === tid);
    curTrial.gallery = undefined;
    dbState.session.extensions = JSON.stringify(curExt);
    for (const [n, sh] of Object.entries(dbState.sheets)) {
      if (n !== "陆岑" && n !== "陈老三") sh.away = true;
    }
    dbState.session.saga.characterSheets = dbState.sheets;

    const getRes = await (await justiceGET(makeReq("http://127.0.0.1/api/game/world/justice?sessionId=sess_04"))).json();
    expect(getRes.ok).toBe(true);
    expect(getRes.view.litigation.trial.gallery).toEqual([]);

    // 推进到宣判（open_court -> ... -> verdict）
    for (let i = 0; i < 6; i++) {
      courtLlmMock.mockResolvedValueOnce({ json: { speeches: [], verdictNote: "依律复核。", reactions: [] } });
      const adv = await justicePOST(makeReq("http://127.0.0.1/api/game/world/justice", {
        action: "court_advance",
        trialId: tid,
      }));
      const advJson = await adv.json();
      expect(advJson.ok).toBe(true);
    }

    // 判决后重载 GET（带 focusTrialId 或从 docket 查看）：状态 closed、判词为 death（三日复核，非 executed）、不重开新案
    const afterRes = await (await justiceGET(makeReq(`http://127.0.0.1/api/game/world/justice?sessionId=sess_04&focusTrialId=${encodeURIComponent(tid)}`))).json();
    expect(afterRes.ok).toBe(true);
    expect(afterRes.view.litigation.trial.id).toBe(tid);
    expect(afterRes.view.litigation.trial.status).toBe("closed");
    expect(afterRes.view.litigation.trial.verdict).toBe("death");
    expect(afterRes.view.litigation.docket.some((d: any) => d.id === tid && d.status === "closed")).toBe(true);
    expect(afterRes.state.cases).toHaveLength(1);
    expect(afterRes.state.cases[0].status).toBe("trial");
    expect(afterRes.state.cases[0].reviewUntil).toBeGreaterThan(4);
    expect(litigationView(afterRes.state.litigation, 2, tid).trial?.id).toBe(tid);
  });
});
