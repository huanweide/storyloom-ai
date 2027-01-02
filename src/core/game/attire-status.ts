import {
  ATTIRE_SLOTS,
  ATTIRE_STATE_LABEL,
  ATTIRE_POSE_LABEL,
  ATTIRE_RESTRAINT_LABEL,
  INSERT_WHERE_LABEL,
  fadeAttireMarks,
  normalizeAttire,
  type AttireInsertable,
  type AttireRestraint,
  type AttireWound,
  type MarkGrade,
} from "./attire";
import { markDetails } from "./mark-heal";
import { isEroticTool } from "./erotic-tool";

export type AttireStatusKind = "clothing" | "pose" | "restraint" | "insertable" | "mark" | "wound";

export interface AttireStatusChip {
  key: string;
  kind: AttireStatusKind;
  tag: string;
  pieces?: Array<{slot:string;label:string;name:string}>;
  label: string;
  /** v3.110.0：悬浮态看的详细（痕迹的等级 / 已过几节 / 还剩几节 / 本人感受 / 旁人能否看见） */
  detail?: string;
  /** v3.110.0：痕迹等级（轻 / 中 / 重），其余 chip 无 */
  grade?: MarkGrade;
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
 * v3.110.0：痕迹按「种类 + 部位」合并成单独几条（带最高等级），不再一条一掌印地堆满状态栏。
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
      const layers=id==="hosiery" ? [w,...a.sockLayers??[]] : [w];
      return layers.map((piece,index)=>{
        const st=piece.state && piece.state!=="worn" ? `（${ATTIRE_STATE_LABEL[piece.state] || piece.state}）` : "";
        return {slot:index ? id+"-"+index : id,label,name:piece.name+st};
      });
    });
    push("clothing", "outfit", pieces.length ? pieces.map(p=>p.label+"·"+p.name).join("、") : "未着寸缕");
    chips[0].pieces = pieces;
  }

  if (a.pose && a.pose !== "stand") {
    push("pose", a.pose, (ATTIRE_POSE_LABEL as Record<string, string>)[a.pose] || a.pose);
  }
  for (const r of a.restraints || []) {
    push("restraint", String(r), (ATTIRE_RESTRAINT_LABEL as Record<string, string>)[r as AttireRestraint] || String(r));
  }
  for (const [i, ins] of (a.insertables || []).entries()) {
    const it = ins as AttireInsertable;
    // 情趣器具不直接挂状态栏标签：需前往黑市小概率刷出，此处隐去，正文/事实层照旧
    if (isEroticTool(it.name)) continue;
    const where = (INSERT_WHERE_LABEL as Record<string, string>)[it.where] || String(it.where || "");
    push("insertable", `${i}:${it.where}:${it.name}`, `${where}${where ? " · " : ""}${it.name}`);
  }
  // v3.110.0：痕迹合并——同部位同种类只占一条，带最高等级；详细在悬浮（title）里看
  for (const g of markDetails(normalizeAttire(a))) {
    const text = g.text.trim();
    if (!text) continue;
    chips.push({
      key: `mark:${g.key}`,
      kind: "mark",
      tag: KIND_TAG.mark,
      label: text,
      detail: g.detail,
      grade: g.grade,
    });
  }
  for (const [i, w] of (a.wounds || []).entries()) {
    const it = w as AttireWound;
    push("wound", `${i}:${it.id || it.part}`, `${it.method || "伤"} · ${it.partLabel || it.part || ""}`);
  }
  return chips;
}

/**
 * 正文状态行：痕迹类单独合并成带编号的一串（1. 屁股掌印（重） 2. 胸部鞭痕（轻）），
 * 其余仍是「标签：内容」用 · 相连。
 */
export function attireStatusSummary(raw: unknown): string {
  const chips = attireStatusChips(raw);
  const marks = chips.filter((c) => c.kind === "mark");
  const rest = chips.filter((c) => c.kind !== "mark");
  const parts = rest.map((c) => `${c.tag}：${c.label}`);
  if (marks.length) parts.push(`痕迹：${marks.map((c, i) => `${i + 1}. ${c.label}`).join(" ")}`);
  return parts.join(" · ");
}
