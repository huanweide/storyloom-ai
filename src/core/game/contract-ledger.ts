/**
 * contract-ledger.ts —— 契约违约入账（v3.83.0 · P0 收口）
 *
 * checkPromises 只判「有没有做到」；这里负责把玩家亲口应下却没做到的事，
 * 作为 contract 越界记进同一本账，并只先让当事人知道——不广播、不自动通缉。
 * NPC 失信仍然照旧掉好感，但不是玩家的越界。幂等键 contract:<promise.id>。
 */
import { normalizeConsequenceState, type ConsequenceState } from "./consequence-state";
import { extractAffiliations } from "./dungeon";
import { seedBeliefs, type BeliefDelivery, type BeliefRecord } from "./belief-propagation";
import { recordTransgression, type TransgressionIncident } from "./transgression";
import type { ChatPromise } from "./world-promise";

export const PLAYER_CONTRACT_BREACH_SEVERITY = 2 as const;
export function contractBreachLabel(what: string): string {
  const w = String(what || "").replace(/\s+/g, " ").trim().slice(0, 40) || "未说清的事";
  return ("应下「" + w + "」却没有做到").slice(0, 120);
}
export interface PromiseBreachResult {
  consequences: ConsequenceState;
  added: boolean;
  incident?: TransgressionIncident;
  newlyKnown: BeliefRecord[];
  scheduled: BeliefDelivery[];
}
/** 只收已经由 checkPromises 判为 broken、且 by === actor 的约定；重复调用不重复计数。 */
export function recordPromiseBreach(
  raw: unknown,
  input: { actor: string; promise: ChatPromise; sheets?: Record<string, unknown> | null; round: number; at?: string },
): PromiseBreachResult {
  const base = normalizeConsequenceState(raw);
  const actor = String(input.actor || "").trim();
  const p = input.promise;
  if (!p || p.status !== "broken" || !actor || p.by !== actor) return { consequences: base, added: false, newlyKnown: [], scheduled: [] };
  const id = ("contract:" + p.id).slice(0, 100);
  if (base.transgression.incidents.some((x) => x.id === id)) return { consequences: base, added: false, newlyKnown: [], scheduled: [] };
  const at = String(input.at || new Date().toISOString()).slice(0, 40);
  const round = Math.max(0, Math.round(Number(input.round) || 0));
  const target = String(p.to || "对方").trim() || "对方";
  const label = contractBreachLabel(p.what);
  const rec = recordTransgression(base.transgression, {
    id, kind: "contract", severity: PLAYER_CONTRACT_BREACH_SEVERITY, actor, target, label, at, round,
    affiliations: extractAffiliations(input.sheets?.[target]),
  });
  if (rec.duplicate) return { consequences: base, added: false, incident: rec.incident, newlyKnown: [], scheduled: [] };
  const seeded = seedBeliefs(base.beliefs, {
    eventId: id, actor, target, kind: "contract", severity: PLAYER_CONTRACT_BREACH_SEVERITY, label, round,
  }, { sheets: input.sheets, witnesses: [], relayOrigins: [target] });
  return {
    consequences: { ...base, transgression: rec.next, beliefs: seeded.next },
    added: true, incident: rec.incident, newlyKnown: seeded.newlyKnown, scheduled: seeded.scheduled,
  };
}
