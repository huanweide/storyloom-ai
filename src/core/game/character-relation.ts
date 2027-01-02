import { classifyActionFamily } from "./action-family";
import { playerRelationships } from "./bond-stage";
import { resolveTies } from "./interaction-context";
import { levelOf, type RelationChange, type RelationInput, type RelationMap } from "./relation-ledger";
import { applyRelationReceipts, RELATION_RECEIPT_PER_AXIS, type RelationReceipt } from "./relation-narrative";
import { giftRelationDelta, seedRelationState, type RelationDelta, type RelationState } from "./relation-state";
import { THREAT_OUTCOME } from "./verb-core";
import { verbRelationShift } from "./verb-relation";
import { findLink } from "./world-contacts";

type RecordMap = Record<string, unknown>;
export interface RelationContext {
  me: string;
  sheets: RecordMap;
  links?: unknown;
  events?: unknown;
  sagaRelations?: unknown;
}

function objectMap(value: unknown): RecordMap {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordMap : {};
}

/** 一次读档只汇总一次来往。首笔变化从人物栏变化前的值起算。 */
export function createRelationReader(input: RelationContext) {
  const { me, sheets } = input;
  const links = Array.isArray(input.links) ? input.links : [];
  const events = Array.isArray(input.events) ? input.events : [];
  const rows = new Map(playerRelationships({ playerName: me, links, events }).map(r => [r.name, r]));
  return (target: string) => {
    const sheet = objectMap(Object.hasOwn(sheets, target) ? sheets[target] : undefined);
    const ties = target === me
      ? { affinity: 0, score: 0, stage: null, bondKind: null, label: "你自己" }
      : resolveTies({
        me, target, link: { ...findLink(links, me, target) }, row: rows.get(target), events, targetSheet: sheet,
        sagaRelations: objectMap(input.sagaRelations),
      });
    const state = seedRelationState({ ...ties, existing: sheet.relationState });
    return { state, ties };
  };
}

type Reader = ReturnType<typeof createRelationReader>;

function turnDelta(action: RelationInput, change: RelationChange, state: RelationState): RelationDelta {
  const { verb, outcome } = action;
  const family = verb === "describe" ? classifyActionFamily(action.actionText || "", action.actionType) : verb;
  const won = outcome === "success";
  // 地图好感是 ±100 的长期账，人物轴是 0–100，单次正文补值沿用回执上限。
  const delta: RelationDelta = {
    affection: Math.min(RELATION_RECEIPT_PER_AXIS, Math.max(-RELATION_RECEIPT_PER_AXIS, change.delta)),
  };
  if (change.name !== action.target) return delta;
  if (family === "gift" || family === "give") {
    delta.trust = giftRelationDelta(state, outcome !== "fail", change.delta).delta.trust;
  } else if (family === "talk" && won) {
    delta.trust = verbRelationShift("talk", { status: "continued", trustDelta: 1, fearDelta: 0 }).delta.trust;
  } else if (family === "steal" && outcome === "fail") {
    delta.trust = verbRelationShift("steal", { status: "caught", trustDelta: 0, fearDelta: 0 }).delta.trust;
  } else if (family === "coercion" && outcome !== "cost") {
    const shift = verbRelationShift("threaten", won ? THREAT_OUTCOME.done : THREAT_OUTCOME.refused);
    delta.trust = shift.delta.trust;
    delta.fear = shift.delta.fear;
  } else if ((family === "dual" || family === "intimate") && won) {
    delta.desire = verbRelationShift("touch", { status: "done", trustDelta: 0, fearDelta: 0 }).delta.desire;
  }
  return delta;
}

/** 明确的回执优先，按人按轴补缺。未判定的行动不推断，自己不写入对自己的关系。 */
export function fillTurnRelations(
  changes: RelationChange[], action: RelationInput | undefined, receipts: RelationReceipt[], read: Reader, me: string,
) {
  const result = receipts.filter(r => r.name !== me).map(r => ({ ...r, delta: { ...r.delta } }));
  if (!action) return result;
  for (const change of changes) {
    if (change.name === me || !change.delta) continue;
    const state = read(change.name).state;
    if (state.dead) continue;
    const delta = turnDelta(action, change, state);
    const existing = result.filter(r => r.name === change.name);
    if (!existing.length) result.push({ name: change.name, delta, note: change.reason });
    else {
      for (const key of Object.keys(delta) as (keyof RelationDelta)[]) {
        if (delta[key] && !existing.some(r => r.delta[key])) existing[0].delta[key] = delta[key];
      }
    }
  }
  return result;
}

/** 传音只结算实际好感，不从话术推测其余三轴。 */
export function bumpSagaRelations(input: RelationContext, deltas: Record<string, number>) {
  const read = createRelationReader(input);
  const next = { ...objectMap(input.sagaRelations) } as RelationMap;
  const receipts: RelationReceipt[] = [];
  for (const [name, delta] of Object.entries(deltas)) {
    if (!name || name === input.me || ["__proto__", "constructor", "prototype"].includes(name) || !Number.isFinite(delta)) continue;
    const before = levelOf(next, name);
    const level = Math.min(100, Math.max(-100, Math.trunc(before + delta)));
    if (before === level) continue;
    const reason = delta > 0 ? "话说到了心里" : "话说得不投机";
    next[name] = { level, reason };
    receipts.push({ name, delta: { affection: level - before }, note: reason });
  }
  const result = applyRelationReceipts(input.sheets, receipts, { kind: "chat", seed: name => read(name).state });
  return { ...result, next, changed: !!receipts.length };
}
