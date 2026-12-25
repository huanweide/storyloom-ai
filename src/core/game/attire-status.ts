import {
  ATTIRE_SLOTS,
  ATTIRE_STATE_LABEL,
  ATTIRE_POSE_LABEL,
  ATTIRE_RESTRAINT_LABEL,
  INSERT_WHERE_LABEL,
  fadeAttireMarks,
  type AttireInsertable,
  type AttireMark,
  type AttirePose,
  type AttireRestraint,
  type AttireWound,
} from "./attire";

export type AttireStatusKind = "clothing" | "pose" | "restraint" | "insertable" | "mark" | "wound";

export interface AttireStatusChip {
  key: string;
  kind: AttireStatusKind;
  tag: string;
  label: string;
}

const KIND_TAG: Record<AttireStatusKind, string> = {
  clothing: "衣",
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
export function attireStatusChips(raw: unknown, opts?: { clothing?: boolean }): AttireStatusChip[] {
  if (!raw || typeof raw !== "object") return [];
  const a = fadeAttireMarks(raw);
  const chips: AttireStatusChip[] = [];
  const push = (kind: AttireStatusKind, key: string, label: string) => {
    const text = (label || "").trim();
    if (!text) return;
    chips.push({ key: `${kind}:${key}`, kind, tag: KIND_TAG[kind], label: text });
  };

  // v3.86.0：外侧「此身」栏要看穿着如何——把身上实穿的衣裳合成一条「衣」；全裸则明确写未着寸缕。
  if (opts?.clothing) {
    const pieces = ATTIRE_SLOTS.flatMap(({ id, label }) => {
      const w = a.worn[id];
      if (!w) return [];
      const st = w.state && w.state !== "worn" ? `（${(ATTIRE_STATE_LABEL as Record<string, string>)[w.state] || w.state}）` : "";
      return [`${label}·${w.name}${st}`];
    });
    push("clothing", "outfit", pieces.length ? pieces.join("、") : "未着寸缕");
  }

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
