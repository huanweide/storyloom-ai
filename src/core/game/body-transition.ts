import { ATTIRE_POSES, ATTIRE_RESTRAINTS, type AttireState } from "./attire";
import type { AttirePatch, WorldOutcomePatch } from "./world-status";

const bodyKeys = ["unconscious", "poisoned", "immobilized"] as const;
export type BodyConditions = Partial<Record<typeof bodyKeys[number],boolean>>;

export function readBodyConditions(raw:unknown): BodyConditions | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const source = raw as Record<string,unknown>;
  const out: BodyConditions = {};
  for (const key of bodyKeys) {
    const value = source[key];
    if (Object.hasOwn(source,key) && typeof value === "boolean") out[key] = value;
  }
  return Object.keys(out).length ? out : undefined;
}

/** 只更新本域布尔标志。训练昏迷、旧伤描述和药物记录由各自的结算入口负责。 */
export function applyBodyTransition(
  sheet: Record<string,any>,
  conditions: WorldOutcomePatch["conditions"],
  initial?: Record<string,any>,
): Record<string,any> {
  const patch = readBodyConditions(conditions);
  if (!patch) return sheet;
  const status = sheet.status ?? {};
  if (typeof status !== "object" || Array.isArray(status)) return sheet;
  const updates: BodyConditions = {};
  for (const key of bodyKeys) {
    const next = patch[key];
    if (next === undefined || next === (status[key] === true)) continue;
    if (initial && initial.status?.[key] !== status[key]) continue;
    if (status[key] !== undefined && typeof status[key] !== "boolean") continue;
    updates[key] = next;
  }
  return Object.keys(updates).length ? {...sheet,status:{...status,...updates}} : sheet;
}

/** 生成期间变化的每个束缚或姿势各自锁定。全解只作用于原本存在且仍未变化的束缚。 */
export function protectBodyPatch(
  current: AttireState,
  initial: AttireState,
  patch: AttirePatch | null | undefined,
): AttirePatch | undefined {
  if (!patch) return;
  const {pose,clearAllRestraints,addRestraint,removeRestraint,...rest} = patch;
  const next: AttirePatch = { ...rest };
  // 衣装结算会补两个空数组，不能仅凭它们触发人物存档写入。
  for (const key of ["wear", "remove", "addMark"] as const) {
    if (!Array.isArray(next[key]) || !next[key]?.length) delete next[key];
  }
  if (pose && ATTIRE_POSES.includes(pose) && (current.pose ?? "stand") === (initial.pose ?? "stand") && current.pose !== pose) {
    next.pose = pose;
  }
  const mouth = (state:AttireState) => JSON.stringify(state.insertables?.filter(i=>i.where==="mouth") ?? []);
  for (const key of ATTIRE_RESTRAINTS) {
    const before = initial.restraints?.includes(key) ?? false;
    const now = current.restraints?.includes(key) ?? false;
    if (before !== now || (key==="gag" && mouth(current)!==mouth(initial))) continue;
    const add = Array.isArray(addRestraint) && addRestraint.includes(key);
    const remove = (Array.isArray(removeRestraint) && removeRestraint.includes(key)) || clearAllRestraints === true;
    if (add) {
      if (!now) (next.addRestraint ??= []).push(key);
    } else if (remove && (now || key==="gag" && hasMouthGag(current))) {
      (next.removeRestraint ??= []).push(key);
    }
  }
  return Object.keys(next).length ? next : undefined;
}

export function isMouthGag(item:AttireState["insertables"][number]) {
  return item.where==="mouth" && /口球|口塞|口枷/.test(item.name);
}
export function hasMouthGag(state:AttireState) {
  return state.insertables?.some(isMouthGag) ?? false;
}
