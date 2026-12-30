import { describe, it, expect, vi, afterEach } from "vitest";
import { evidenceFromSource, parseGenderInference, acceptedGender, buildGenderEvidence } from "./character-gender";
import { judgeCharacterGender, pickGenderBaseSheet } from "./gender-check";
import { ensureCharacterGender, genderProbeRetryable, type EnsureGenderResult } from "./character-gender-client";

const SHEET = { name: "青鸾", gender: "", background: "青鸾是青丘的女修，她惯用一柄青锋剑。" };
const GOOD = JSON.stringify({ gender: "女", confidence: "high", evidence: "她惯用一柄青锋剑" });
const FABRICATED = JSON.stringify({ gender: "女", confidence: "high", evidence: "她使一柄紫电锤" });

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("v3.70.0 候选4：摘句须真出自原文", () => {
  it("逐字照抄的摘句（忽略空白与标点）算数", () => {
    const src = buildGenderEvidence(SHEET);
    expect(evidenceFromSource("她惯用一柄青锋剑", src)).toBe(true);
    expect(evidenceFromSource("「她惯用一柄青锋剑。」", src)).toBe(true);
  });
  it("原文里没有的句子不算数（哪怕含「她」字）", () => {
    expect(evidenceFromSource("她使一柄紫电锤", buildGenderEvidence(SHEET))).toBe(false);
    expect(evidenceFromSource("她", buildGenderEvidence(SHEET))).toBe(false);
  });
  it("多段摘句每一段都要在原文里找得到", () => {
    const src = buildGenderEvidence(SHEET);
    expect(evidenceFromSource("青鸾是青丘的女修……她惯用一柄青锋剑", src)).toBe(true);
    expect(evidenceFromSource("青鸾是青丘的女修……她使紫电锤", src)).toBe(false);
  });
  it("parseGenderInference 给了原文时：编造的摘句 accepted=false，原因 evidence_not_in_source", () => {
    const src = buildGenderEvidence(SHEET);
    const inf = parseGenderInference(FABRICATED, src);
    expect(inf.accepted).toBe(false);
    expect(inf.reason).toBe("evidence_not_in_source");
    expect(acceptedGender(inf, src)).toBe("");
    const honest = parseGenderInference(GOOD, src);
    expect(honest.accepted).toBe(true);
    expect(acceptedGender(honest, src)).toBe("女");
  });
  it("旧调用不传原文时保持原门槛；accepted=false 的结果一律不落账", () => {
    expect(acceptedGender({ gender: "女", confidence: "high", evidence: "她惯用一柄青锋剑" })).toBe("女");
    expect(acceptedGender({ gender: "女", confidence: "high", evidence: "她惯用一柄青锋剑", accepted: false })).toBe("");
  });
});

describe("v3.70.0 候选4：judgeCharacterGender 一条判断", () => {
  it("档案已写 男/女/其他：直接认，不问模型", async () => {
    const ask = vi.fn(async () => GOOD);
    const v = await judgeCharacterGender({ saved: { 周伯: { name: "周伯", gender: "男" } }, name: "周伯", ask });
    expect(v.explicit).toBe(true);
    expect(v.gender).toBe("男");
    expect(ask).not.toHaveBeenCalled();
  });
  it("够格：摘句出自原文、高置信 → inferred 女", async () => {
    const seen: any[] = [];
    const v = await judgeCharacterGender({ saved: { 青鸾: SHEET }, name: "青鸾", ask: async (s) => { seen.push(s); return GOOD; } });
    expect(v.ok).toBe(true);
    expect(v.inferred).toBe(true);
    expect(v.gender).toBe("女");
    expect(v.evidence).toBe("她惯用一柄青锋剑");
    expect(v.retryable).toBe(false);
    expect(seen[0].name).toBe("青鸾");
  });
  it("编造摘句：不落账，且标 retryable（下次还能再问）", async () => {
    const v = await judgeCharacterGender({ saved: { 青鸾: SHEET }, name: "青鸾", ask: async () => FABRICATED });
    expect(v.inferred).toBe(false);
    expect(v.gender).toBe("");
    expect(v.reason).toBe("evidence_not_in_source");
    expect(v.retryable).toBe(true);
  });
  it("模型调用抛错：ok=false、retryable=true，不会记成问过了", async () => {
    const v = await judgeCharacterGender({ saved: { 青鸾: SHEET }, name: "青鸾", ask: async () => { throw new Error("timeout 504"); } });
    expect(v.ok).toBe(false);
    expect(v.retryable).toBe(true);
    expect(v.reason).toContain("llm_error");
  });
  it("模型说未知/低置信：不写，但这是问到的结论，不反复自动重问", async () => {
    const v = await judgeCharacterGender({ saved: { 青鸾: SHEET }, name: "青鸾", ask: async () => JSON.stringify({ gender: "未知", confidence: "low", evidence: "" }) });
    expect(v.ok).toBe(true);
    expect(v.inferred).toBe(false);
    expect(v.retryable).toBe(false);
  });
  it("没建档：按名录回补顺序取同一张底稿（项目角色卡 → 前传快照）", async () => {
    const fallbacks = [
      { name: "周伯", role: "老管家", background: "周伯在府里做了三十年管家，他总拎着一盏旧灯笼。" },
      { name: "周伯", role: "别的来源", background: "不该被取到" },
    ];
    expect(pickGenderBaseSheet({}, "周伯", fallbacks)).toEqual({ name: "周伯", role: "老管家", background: "周伯在府里做了三十年管家，他总拎着一盏旧灯笼。" });
    const v = await judgeCharacterGender({
      saved: {}, name: "周伯", fallbacks,
      ask: async (s) => JSON.stringify({ gender: "男", confidence: "high", evidence: "他总拎着一盏旧灯笼" }),
    });
    expect(v.inferred).toBe(true);
    expect(v.sheet?.role).toBe("老管家");
  });
  it("查无此人：ok=false、no_sheet，不问模型", async () => {
    const ask = vi.fn(async () => GOOD);
    const v = await judgeCharacterGender({ saved: {}, name: "路人甲", ask });
    expect(v.ok).toBe(false);
    expect(v.reason).toBe("no_sheet");
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("v3.70.0 候选4：客户端同一角色只问一次，失败不记死", () => {
  it("两个入口同时问同一角色 → 只发一次请求，拿到同一份结果", async () => {
    let release: (v: any) => void = () => {};
    const fetchMock = vi.fn(() => new Promise((r) => { release = r; }));
    vi.stubGlobal("fetch", fetchMock);
    const p1 = ensureCharacterGender("saga-dedupe", "青鸾");
    const p2 = ensureCharacterGender("saga-dedupe", "青鸾");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    release({ ok: true, json: async () => ({ ok: true, inferred: true, gender: "女", sheet: { name: "青鸾", gender: "女" } }) });
    const [a, b] = await Promise.all([p1, p2]);
    expect(a).toEqual(b);
    expect(a.gender).toBe("女");
  });
  it("失败（retryable）后再问：重新发请求，不沿用残结果", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, json: async () => null })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, inferred: true, gender: "女" }) });
    vi.stubGlobal("fetch", fetchMock);
    const first = await ensureCharacterGender("saga-retry", "青鸾");
    expect(first.ok).toBe(false);
    expect(genderProbeRetryable(first)).toBe(true);
    const second = await ensureCharacterGender("saga-retry", "青鸾");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(second.gender).toBe("女");
    expect(genderProbeRetryable(second)).toBe(false);
  });
  it("后端说 retryable=true → 客户端也认；正常结论不重问", () => {
    expect(genderProbeRetryable({ ok: true, retryable: true } as EnsureGenderResult)).toBe(true);
    expect(genderProbeRetryable({ ok: true, retryable: false } as EnsureGenderResult)).toBe(false);
    expect(genderProbeRetryable({ ok: true, gender: "男" } as EnsureGenderResult)).toBe(false);
  });
});
