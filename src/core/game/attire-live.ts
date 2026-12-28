/**
 * v3.71.0 · 妆阁即时反馈的纯逻辑
 *
 * 只做两件事：
 * 1. optimisticAttire —— 手一落下，先在本地把衣装状态改掉（等服务端确认再用权威快照覆盖）。
 * 2. suggestFullbody —— 顺着她此刻的姿态 / 束缚 / 痕迹，给 3 个「顺手」的下一步。
 */
import { insertionBlock } from "@/core/game/doll-equipment";
import {
  ATTIRE_SLOT_IDS,
  insertItem,
  pulloutItem,
  removeSlot,
  setSlotState,
  wearItem,
  type AttireInsertable,
  type AttireSlot,
  type AttireState,
  type AttireStateV,
} from "./attire";
import { FULLBODY_ACTIONS } from "./fullbody";

export interface AttireCommand {
  action: string;
  slot?: string;
  name?: string;
  state?: string;
  where?: string;
}

const STATES: AttireStateV[] = ["worn", "loose", "half", "off"];
const WHERES: Array<AttireInsertable["where"]> = ["rear", "front", "mouth"];

function asSlot(v: string | undefined): AttireSlot | null {
  return v && (ATTIRE_SLOT_IDS as string[]).includes(v) ? (v as AttireSlot) : null;
}

function asWhere(v: string | undefined): AttireInsertable["where"] | null {
  return v && (WHERES as string[]).includes(v) ? (v as AttireInsertable["where"]) : null;
}

/**
 * 本地预演一次衣装操作。参数不合法返回 null（调用方就不做乐观更新）。
 * 不修改传入的 attire —— 底层纯函数都会先副本。
 */
export function optimisticAttire(attire: AttireState, cmd: AttireCommand): AttireState | null {
  switch (cmd.action) {
    case "wear": {
      const slot = asSlot(cmd.slot);
      if (!slot) return null;
      if (!String(cmd.name ?? "").trim() && !attire.off?.[slot]) return null;
      return wearItem(attire, slot, String(cmd.name ?? ""));
    }
    case "remove": {
      const slot = asSlot(cmd.slot);
      return slot ? removeSlot(attire, slot) : null;
    }
    case "state": {
      const slot = asSlot(cmd.slot);
      const state = STATES.find((s) => s === cmd.state);
      return slot && state ? setSlotState(attire, slot, state) : null;
    }
    case "insert": {
      const where = asWhere(cmd.where);
      const name = String(cmd.name ?? "").trim();
      return where && name && !insertionBlock(attire,where) ? insertItem(attire, name, where) : null;
    }
    case "pullout": {
      const where = asWhere(cmd.where) ?? undefined;
      const name = cmd.name ? String(cmd.name) : undefined;
      return pulloutItem(attire, where, name);
    }
    default:
      return null;
  }
}

export interface FullbodySuggestion {
  id: string;
  icon: string;
  label: string;
  why: string;
}

/** 顺着此刻状态挑 3 个能马上做的下一步；不重复推已经做过的痕迹。 */
export function suggestFullbody(attire: AttireState): FullbodySuggestion[] {
  const restraints = new Set((attire.restraints || []).map(String));
  const marks = new Set((attire.marks || []).map((m) => m.label));
  const pose = attire.pose || "stand";
  const rules: Array<[string, boolean, string]> = [
    ["pose-kneel", pose === "stand", "先跪到身前"],
    ["bind-wrist", !restraints.has("wrist") && !restraints.has("rope") && !restraints.has("bound"), "双手缚住"],
    ["spank", !marks.has("掌印"), "落一掌"],
    ["bind-blindfold", !restraints.has("blindfold"), "蒙上眼"],
    ["wax", !marks.has("蜡痕"), "滴一次蜡"],
    ["whip", !marks.has("鞭痕"), "抽一记藤条"],
    ["pose-spread", pose !== "spread" && !restraints.has("spreader"), "把腿分开"],
    ["bite", !marks.has("齿印"), "咬一口"],
    ["stroke", restraints.size > 0 || pose !== "stand", "从头抚到脚"],
    ["mirror", pose !== "stand", "押到镜前"],
    ["measure", true, "量三围"],
    ["oil", true, "抹遍香油"],
  ];
  const out: FullbodySuggestion[] = [];
  for (const [id, ok, why] of rules) {
    if (!ok) continue;
    const def = FULLBODY_ACTIONS.find((d) => d.id === id);
    if (!def) continue;
    out.push({ id: def.id, icon: def.icon, label: def.label, why });
    if (out.length >= 3) break;
  }
  return out;
}
