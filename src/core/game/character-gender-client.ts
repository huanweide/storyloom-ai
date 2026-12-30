/**
 * 前端 → 后端的性别核对入口（v3.69.0，v3.70.0 候选 4 收口）
 *
 * 角色卡 / 互动抽屉打开一张没有写清性别的卡时调用一次：
 * 后端只依据已有档案核对，高/中置信且有原文依据才写回，前端拿回同一份档案。
 * - 两个入口同时问同一个角色：共用同一个进行中的请求，只问一次模型；
 * - 失败 / 没问成（retryable）不记成「问过了」：下次打开还能再问；
 * - 绝不覆盖玩家已选。
 */
export interface EnsureGenderResult {
  ok: boolean;
  gender?: string;
  inferred?: boolean;
  already?: boolean;
  confidence?: string;
  evidence?: string;
  reason?: string;
  retryable?: boolean;
  sheet?: Record<string, unknown> | null;
  error?: string;
}

const inflight = new Map<string, Promise<EnsureGenderResult>>();

/** 没问成（需要下次再问）：失败、网络错、或后端明确说 retryable。 */
export function genderProbeRetryable(result: EnsureGenderResult | null | undefined): boolean {
  if (!result) return true;
  if (!result.ok) return true;
  return result.retryable === true;
}

export function ensureCharacterGender(sagaId: string, name: string): Promise<EnsureGenderResult> {
  const sid = String(sagaId || "").trim();
  const who = String(name || "").trim();
  if (!sid || !who) return Promise.resolve({ ok: false, error: "missing sagaId or name", retryable: false });
  const key = `${sid}\u0000${who}`;
  const running = inflight.get(key);
  if (running) return running;
  let task: Promise<EnsureGenderResult>;
  task = (async (): Promise<EnsureGenderResult> => {
    try {
      const res = await fetch(`/api/game/saga/${encodeURIComponent(sid)}/characters/gender`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: who }),
      });
      const data = (await res.json().catch(() => null)) as EnsureGenderResult | null;
      if (!res.ok || !data) return { ok: false, error: "request failed", retryable: true };
      return data;
    } catch {
      return { ok: false, error: "network", retryable: true };
    }
  })().finally(() => { if (inflight.get(key) === task) inflight.delete(key); });
  inflight.set(key, task);
  return task;
}
