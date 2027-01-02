/**
 * relation-narrative.ts — v3.77.0 · 关系状态贯穿主叙事。
 *
 * 妆阁里的关系台（v3.74/75）已经有了：说服、囚禁、四条关系轴、变化日志、聊天。
 * 但主叙事以前读不到也写不回它：出了妆阁再写正文，她像失忆；正文里相处了一场，
 * 回妆阁数值也没动。这里补两件事：
 *
 *   1. buildRelationBoard：把在场者的关系状态写成一小段给正文看的板（只读派生，不改档）。
 *   2. parseRelationReceipt / applyRelationReceipts：正文后附的 ===关系回执=== RELATION|{JSON}
 *      按人物名把真实相处落到同一条关系轴上（走 normalizeRelationState + applyRelationDelta），
 *      但绝不动 persuaded / imprisoned / pressure 等门槛字段——只有妆阁里的亲口说服、
 *      留在身边、放她走能改门槛；回执只是「相处被记住了」。
 */
import {
  applyRelationDelta,
  axisWords,
  moodOf,
  nextStepOf,
  normalizeRelationState,
  pressureOf,
  relationActingLine,
  seedRelationState,
  type RelationAxisId,
  type RelationDelta,
} from "./relation-state";
import { pronounOfSheet } from "./world-action";

const AXES: RelationAxisId[] = ["affection", "trust", "desire", "fear"];
export const RELATION_RECEIPT_PER_AXIS = 5;
export const RELATION_RECEIPT_MAX_PEOPLE = 3;
export const RELATION_RECEIPT_MAX_TOTAL = 6;

export interface RelationReceipt {
  name: string;
  delta: RelationDelta;
  note: string;
}

export interface RelationReceiptApplied {
  name: string;
  changed: RelationDelta;
  note: string;
}

function oneLine(raw: unknown, cap: number): string {
  return String(raw ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, cap);
}

/**
 * 解析 ===关系回执=== 里的 RELATION|{JSON}。raw 可以是单行 JSON，也可以是多行。
 * 只收已知人物的条目、每条只改 affective 四轴且整数夹在 ±5、没变的轴丢掉；写坏或空则整条不用。
 */
export function parseRelationReceipt(raw: string | null | undefined, knownNames: Iterable<string>): RelationReceipt[] {
  if (!raw || typeof raw !== "string") return [];
  const allowed = new Set<string>();
  for (const n of knownNames) if (typeof n === "string" && n.trim()) allowed.add(n.trim());
  const out: RelationReceipt[] = [];
  const perPerson = new Map<string, number>();
  for (const rawLine of raw.split(/\r?\n/)) {
    if (out.length >= RELATION_RECEIPT_MAX_TOTAL) break;
    const line = rawLine.trim().replace(/^RELATION\s*\|\s*/i, "").trim();
    if (!line) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    const changes: unknown[] = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as { changes?: unknown }).changes)
        ? ((parsed as { changes: unknown[] }).changes)
        : [];
    for (const rawChange of changes) {
      if (out.length >= RELATION_RECEIPT_MAX_TOTAL) break;
      if (!rawChange || typeof rawChange !== "object") continue;
      const c = rawChange as Record<string, unknown>;
      const name = String(c.name ?? "").trim();
      if (!name || !allowed.has(name)) continue;
      const used = perPerson.get(name) ?? 0;
      if (used >= RELATION_RECEIPT_MAX_PEOPLE) continue;
      const delta: RelationDelta = {};
      for (const axis of AXES) {
        const n = Number(c[axis]);
        if (!Number.isFinite(n) || n === 0) continue;
        const v = Math.max(-RELATION_RECEIPT_PER_AXIS, Math.min(RELATION_RECEIPT_PER_AXIS, Math.round(n)));
        if (v) delta[axis] = v;
      }
      if (!Object.keys(delta).length) continue;
      out.push({ name, delta, note: oneLine(c.note ?? c.why, 120) || "相处之后，她心里起了一点变化。" });
      perPerson.set(name, used + 1);
    }
  }
  return out;
}

/**
 * 给主叙事的「关系此刻」板：只列在场、且真的建立过关系状态（relationState）的人。
 * 没有就是空串，不给提示词添负担。数值给模型用来拿捏程度；正文里不许念出来。
 */
export function buildRelationBoard(input: {
  sheets: Record<string, unknown> | null | undefined;
  present: string[];
  me?: string;
  limit?: number;
}): string {
  const sheets = input.sheets && typeof input.sheets === "object" && !Array.isArray(input.sheets) ? input.sheets : {};
  const me = String(input.me || "").trim();
  const limit = Math.max(1, Math.min(8, input.limit ?? 6));
  const seen = new Set<string>();
  const rows: string[] = [];
  for (const rawName of input.present || []) {
    const name = String(rawName || "").trim();
    if (!name || name === me || seen.has(name)) continue;
    seen.add(name);
    const sheet = sheets[name] as Record<string, unknown> | undefined;
    const rawState = sheet && typeof sheet === "object" ? (sheet as Record<string, unknown>).relationState : undefined;
    if (!rawState || typeof rawState !== "object" || Array.isArray(rawState)) continue;
    const state = normalizeRelationState(rawState);
    const a = state.axes;
    const she = pronounOfSheet(sheet as Record<string, any>);
    const parts: string[] = [];
    parts.push(`心境「${moodOf(state).label}」`);
    parts.push(`好感 ${a.affection} / 信任 ${a.trust} / 情动 ${a.desire} / 畏惧 ${a.fear}`);
    const senses = axisWords(state).map((w) => w.word).join("；");
    if (senses) parts.push(senses);
    if (state.persuaded) parts.push(`已亲口答应并记得${state.persuasionNote ? `：「${oneLine(state.persuasionNote, 120)}」` : `（${she}点过头了）`}`);
    else if (!state.imprisoned) parts.push("还没亲口答应交付自己");
    if (state.imprisoned) parts.push(`人身被留在${oneLine(state.imprisonPlace, 40) || "你身边"}（被囚禁）`);
    if (state.imprisoned || state.pressure > 0) parts.push(`外界：${pressureOf(state)}`);
    parts.push(relationActingLine(state, name).replace(/她/g, she));
    const lines: string[] = [`${name}：${parts.join("；")}。`.replace(/她/g, she)];
    const lastStory = oneLine((rawState as Record<string, unknown>).lastScene, 100);
    if (lastStory) lines.push(`  上次相处：${lastStory}`);
    const recent = state.history.slice(-2).map((h) => oneLine(h.text, 70)).filter(Boolean);
    if (recent.length) lines.push(`  最近的变化：${recent.join(" / ")}`.replace(/她/g, she));
    lines.push(`  ${she}下一步大概会：${nextStepOf(state).replace(/她/g, she)}`);
    rows.push(lines.join("\n"));
    if (rows.length >= limit) break;
  }
  if (!rows.length) return "";
  return [
    "【关系此刻 · 正文要接住（这些是正文里已经发生过的事，不是刚认识；数值仅供你拿捏分寸，正文里绝不许念出数字）】",
    ...rows,
    "写正文时：对方的神色、称呼、距离、肯与不肯，都要按上面接着演；对方说过的答应或受过的委屈不能当作没发生。被囚禁或还没答应时，绝不写成欣然迎上来。",
    '本拍若真有相处让对方的心绪变了，在选项之后另起一段写 ===关系回执===，下一行写 RELATION|{"changes":[{"name":"人物名","affection":1,"trust":1,"desire":0,"fear":0,"note":"为何变"}]}（只写在场者、每项整数 −5..+5、没变的项省略、没变就整段省略；正文里不写回执）。回执只把相处记进好感/信任/情动/畏惧，不会替你解锁说服、囚禁或调教门槛。',
  ].join("\n");
}

/**
 * 把关系回执落到 characterSheets：只动四轴、history、updatedAt 与 lastScene。
 * v3.82：懒初始化 upsert——人物卡还没有 relationState 的 NPC，第一次收到正文回执就按默认轴 seed 一条再记变化；
 * 已经有轴的保留原门槛字段（persuaded / imprisoned / pressure 不可由回执改）与额外字段。
 */
export function applyRelationReceipts(
  sheets: Record<string, unknown>,
  receipts: RelationReceipt[],
  opts?: { at?: string; kind?: string; seed?: (name:string) => ReturnType<typeof seedRelationState> },
): { sheets: Record<string, unknown>; applied: RelationReceiptApplied[] } {
  const at = opts?.at || new Date().toISOString();
  const base = sheets && typeof sheets === "object" && !Array.isArray(sheets) ? sheets : {};
  let nextSheets: Record<string, unknown> = base;
  let cloned = false;
  const applied: RelationReceiptApplied[] = [];
  for (const r of receipts || []) {
    const existing = nextSheets[r.name] as Record<string, unknown> | undefined;
    // v3.82：人物卡存在但没种过关系轴的，懒初始化后 upsert；不认识的（模型虚构）名字不新建人物卡。
    if (!Object.hasOwn(nextSheets, r.name) || existing === undefined) continue;
    if (!existing || typeof existing !== "object" || Array.isArray(existing)) continue;
    const sheet: Record<string, unknown> = existing as Record<string, unknown>;
    const rawState = sheet.relationState;
    const hasState = !!rawState && typeof rawState === "object" && !Array.isArray(rawState);
    const cur = hasState ? normalizeRelationState(rawState) : opts?.seed?.(r.name) ?? seedRelationState({ existing: undefined });
    const step = applyRelationDelta(cur, r.delta, r.note, { at, kind: opts?.kind || "narrative" });
    if (!Object.keys(step.changed).length) continue;
    if (!cloned) {
      nextSheets = { ...nextSheets };
      cloned = true;
    }
    const nextState = {
      ...(hasState ? (rawState as Record<string, unknown>) : {}),
      ...step.next,
      lastScene: oneLine(r.note, 120),
      updatedAt: at,
    };
    nextSheets[r.name] = { ...sheet, relationState: nextState, updatedAt: at };
    applied.push({ name: r.name, changed: step.changed, note: r.note });
  }
  return { sheets: nextSheets, applied };
}
