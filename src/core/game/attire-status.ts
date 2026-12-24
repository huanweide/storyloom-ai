import {
  ATTIRE_POSE_LABEL,
  ATTIRE_RESTRAINT_LABEL,
  INSERT_WHERE_LABEL,
  normalizeAttire,
  type AttireInsertable,
  type AttireMark,
  type AttirePose,
  type AttireRestraint,
  type AttireWound,
} from "./attire";

export type AttireStatusKind = "pose" | "restraint" | "insertable" | "mark" | "wound";

export interface AttireStatusChip {
  key: string;
  kind: AttireStatusKind;
  tag: string;
  label: string;
}

const KIND_TAG: Record<AttireStatusKind, string> = {
  pose: "姿态",
  restraint: "束缚",
  insertable: "体内",
  mark: "痕迹",
  wound: "伤",
};

/**
 * 世界状态栏的统一数据源：面板/互动右侧状态条只读这一份，不各自猜字段。
 * 输入可以是人物卡上 attire 原始值（未经 normalize 也可以）。
 */
export function attireStatusChips(raw: unknown): AttireStatusChip[] {
  if (!raw || typeof raw !== "object") return [];
  const a = normalizeAttire(raw);
  const chips: AttireStatusChip[] = [];
  const push = (kind: AttireStatusKind, key: string, label: string) => {
    const text = (label || "").trim();
    if (!text) return;
    chips.push({ key: `${kind}:${key}`, kind, tag: KIND_TAG[kind], label: text });
  };

  if (a.pose && a.pose !== "stand") {
    push("pose", a.pose, (ATTIRE_POSE_LABEL as Record<string, string>)[a.pose] || a.pose);
  }
  for (const r of a.restraints || []) {
    push("restraint", String(r), (ATTIRE_RESTRAINT_LABEL as Record<string, string>)[r as AttireRestraint] || String(r));
  }
  for (const [i, ins] of (a.insertables || []).entries()) {
    const it = ins as AttireInsertable;
    const where = (INSERT_WHERE_LABEL as Record<string, string>)[it.where] || String(it.where || "");
    push("insertable", `${i}:${it.where}:${it.name}`, `${where}${where ? " · " : ""}${it.name}`);
  }
  for (const [i, m] of (a.marks || []).entries()) {
    const it = m as AttireMark;
    push("mark", `${i}:${it.label}`, it.label);
  }
  for (const [i, w] of (a.wounds || []).entries()) {
    const it = w as AttireWound;
    push("wound", `${i}:${it.id || it.part}`, `${it.method || "伤"} · ${it.partLabel || it.part || ""}`);
  }
  return chips;
}

export function attireStatusSummary(raw: unknown): string {
  return attireStatusChips(raw).map((c) => `${c.tag}：${c.label}`).join(" · ");
}
