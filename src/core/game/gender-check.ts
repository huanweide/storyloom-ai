/**
 * gender-check.ts — 性别核对收成一条判断（v3.70.0 · 候选 4）。
 *
 * 以前「取哪张底稿、摘句算不算数、谁记问过了」散在两处页面、一个接口和两个纯函数里。
 * 现在只有这一个判断模块：
 *   1. 底稿只取一张：已建档的优先；没有建档时按名录同一顺序回补（项目角色卡 → 前传快照）；
 *   2. 档案里已经写了 男/女/其他 → 直接认，不打扰模型；
 *   3. 没写 → 问一次模型；摘句必须真的能在 buildGenderEvidence(底稿) 的原文里找到；
 *   4. 高/中置信 + 男/女 + 原文可查 → 才够格落账；
 *   5. 没问成（模型失败/回话读不懂/摘句对不上原文）标 retryable，下次还能再问。
 */
import {
  buildGenderEvidence,
  parseGenderInference,
  acceptedGender,
  normalizeGender,
  type GenderConfidence,
} from "./character-gender";

/** 模型调用由外面传进来（便于单测；路由传真正的 LLM 调用）。返回原始回话文本，失败就抛。 */
export type GenderAsk = (sheet: Record<string, any>) => Promise<string>;

export interface GenderVerdict {
  ok: boolean;
  /** 可直接显示/落账的性别：男 / 女 / 其他；没有结论时为空串 */
  gender: string;
  /** 档案里本来就写好了 */
  explicit: boolean;
  /** 这次核对刚得出、且过了门槛 */
  inferred: boolean;
  confidence?: GenderConfidence;
  evidence?: string;
  reason?: string;
  /** 用来判断的那张底稿（与界面显示的是同一张） */
  sheet: Record<string, any> | null;
  /** 没问成（失败/读不懂/依据对不上）→ 下次还能再问；问到了但不写，则不再自动重问 */
  retryable: boolean;
}

/** 从名录回补的候选（{name, role, background|brief}）——与角色列表 GET 的候选同一形状、同一顺序。 */
export type GenderFallback = Record<string, any> | null | undefined;

export function pickGenderBaseSheet(
  saved: Record<string, any>,
  name: string,
  fallbacks: GenderFallback[] = [],
): Record<string, any> | null {
  const own = saved?.[name];
  if (own && typeof own === "object") return { ...own, name };
  for (const f of fallbacks) {
    if (!f || typeof f !== "object" || f.name !== name) continue;
    const brief = String(f.brief ?? f.background ?? "").slice(0, 120);
    return { name, ...(f.role ? { role: f.role } : {}), ...(brief ? { background: brief } : {}) };
  }
  return null;
}

const RETRY_REASONS = new Set(["llm_error", "unparsed", "empty", "evidence_not_in_source"]);

export async function judgeCharacterGender(opts: {
  saved: Record<string, any>;
  name: string;
  fallbacks?: GenderFallback[];
  ask: GenderAsk;
}): Promise<GenderVerdict> {
  const name = String(opts.name || "").trim();
  const base = pickGenderBaseSheet(opts.saved || {}, name, opts.fallbacks || []);
  if (!base) {
    return { ok: false, gender: "", explicit: false, inferred: false, reason: "no_sheet", sheet: null, retryable: false };
  }
  const explicit = normalizeGender(base.gender);
  if (explicit) {
    return { ok: true, gender: explicit, explicit: true, inferred: false, sheet: base, retryable: false };
  }
  const source = buildGenderEvidence(base);
  let raw = "";
  try {
    raw = await opts.ask(base);
  } catch (e: any) {
    const msg = e instanceof Error ? e.message.slice(0, 80) : "unknown";
    return { ok: false, gender: "", explicit: false, inferred: false, reason: `llm_error:${msg}`, sheet: base, retryable: true };
  }
  const inf = parseGenderInference(String(raw || ""), source);
  const g = acceptedGender(inf, source);
  if (!g) {
    const reason = inf.reason || "undetermined";
    return {
      ok: true, gender: "", explicit: false, inferred: false,
      confidence: inf.confidence, ...(inf.evidence ? { evidence: inf.evidence } : {}),
      reason, sheet: base, retryable: RETRY_REASONS.has(reason),
    };
  }
  return {
    ok: true, gender: g, explicit: false, inferred: true,
    confidence: inf.confidence, evidence: inf.evidence, sheet: base, retryable: false,
  };
}
