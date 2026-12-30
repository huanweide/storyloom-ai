/**
 * 心愿板（v3.39.0）
 *
 * 玩家立下的「我想做成的事」：一句话本愿 + 2–4 个能看见的里程碑 + 可选期限（第几个故事日）。
 * 与旧的 goals 列表分开存（ext.wishes），免得动到老存档与老测试。
 *
 * 它做三件事：
 *  ① 立愿：玩家自己写（或写一句由系统拆成里程碑）；过了期限仍没做成 → 标成 overdue，不自动判失败；
 *  ② 计量：勾掉一个里程碑 → 进度推进；全部勾完 → 心愿了结（done）；
 *  ③ 进提示词：叙事者看得见「她此刻想要什么、做到哪一步了、还剩几日」，
 *     会在行文与选项中自然朝它推进（但不强迫）。
 *
 * 纯函数、零依赖、可单测。
 */

import { formatCalendarDay } from "./world-clock";

export type WishStatus = "active" | "done" | "paused";

export interface WishMilestone {
  id: string;
  text: string;
  done: boolean;
  /** 勾掉时的轮次 */
  doneRound?: number;
}

export interface Wish {
  id: string;
  text: string;
  milestones: WishMilestone[];
  createdRound: number;
  createdDay?: number;
  /** 期限：第几个故事日之前（缺省 = 无期限） */
  dueDay?: number;
  status: WishStatus;
  /** 说书人/玩家留的一句近况 */
  note?: string;
  updatedRound?: number;
}

export const WISH_MAX = 8;
export const WISH_TEXT_MAX = 60;
export const WISH_MILESTONE_MAX = 6;
export const WISH_MILESTONE_TEXT_MAX = 40;

function clean(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function wishHash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function normalizeWishes(raw: unknown): Wish[] {
  if (!Array.isArray(raw)) return [];
  const out: Wish[] = [];
  for (const x of raw.slice(-WISH_MAX * 2)) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const text = clean(o.text, WISH_TEXT_MAX);
    if (!text) continue;
    const milestonesRaw = Array.isArray(o.milestones) ? o.milestones : [];
    const milestones: WishMilestone[] = [];
    for (const m of milestonesRaw.slice(0, WISH_MILESTONE_MAX)) {
      if (!m || typeof m !== "object") continue;
      const mo = m as Record<string, unknown>;
      const mt = clean(mo.text, WISH_MILESTONE_TEXT_MAX);
      if (!mt) continue;
      milestones.push({
        id: clean(mo.id, 32) || `m-${wishHash(`${text}|${mt}|${milestones.length}`)}`,
        text: mt,
        done: mo.done === true,
        ...(mo.doneRound !== undefined ? { doneRound: Math.max(0, Math.trunc(Number(mo.doneRound) || 0)) } : {}),
      });
    }
    const status: WishStatus = o.status === "done" || o.status === "paused" ? o.status : "active";
    const dueRaw = Number(o.dueDay);
    out.push({
      id: clean(o.id, 40) || `w-${wishHash(`${text}|${o.createdRound ?? 0}`)}`,
      text,
      milestones,
      createdRound: Math.max(0, Math.trunc(Number(o.createdRound) || 0)),
      ...(Number.isFinite(Number(o.createdDay)) && Number(o.createdDay) > 0 ? { createdDay: Math.trunc(Number(o.createdDay)) } : {}),
      ...(Number.isFinite(dueRaw) && dueRaw > 0 ? { dueDay: Math.max(1, Math.trunc(dueRaw)) } : {}),
      status,
      ...(clean(o.note, 120) ? { note: clean(o.note, 120) } : {}),
      ...(o.updatedRound !== undefined ? { updatedRound: Math.max(0, Math.trunc(Number(o.updatedRound) || 0)) } : {}),
    });
  }
  return out.slice(-WISH_MAX);
}

/** 把一句话拆成 2–4 个可做的里程碑（没给出里程碑时用）。拆不开就整句当一个里程碑。 */
export function splitMilestones(text: string): string[] {
  const s = clean(text, WISH_TEXT_MAX);
  if (!s) return [];
  const parts = s
    .split(/[；;→\n]|[，,]\s*(?=先|再|然后|接着|最后|并|再让|再找|再查)/)
    .map((p) => clean(p, WISH_MILESTONE_TEXT_MAX))
    .filter(Boolean);
  const uniq = Array.from(new Set(parts));
  if (uniq.length >= 2) return uniq.slice(0, 4);
  return [s.slice(0, WISH_MILESTONE_TEXT_MAX)];
}

export interface AddWishInput {
  text: string;
  milestones?: string[];
  dueDay?: number;
  round: number;
  day?: number;
}

/** 立一个愿。重名（与未了结的心愿同文）不收；满 8 条不收。 */
export function addWish(wishes: Wish[] | undefined, input: AddWishInput): { wishes: Wish[]; wish?: Wish; error?: string } {
  const list = normalizeWishes(wishes);
  const text = clean(input.text, WISH_TEXT_MAX);
  if (!text) return { wishes: list, error: "心愿不能为空" };
  if (list.some((w) => w.text === text && w.status === "active")) return { wishes: list, error: "这个心愿已经在了" };
  if (list.length >= WISH_MAX) return { wishes: list, error: `最多同时挂着 ${WISH_MAX} 个心愿` };
  const round = Math.max(0, Math.trunc(input.round) || 0);
  const texts = (input.milestones && input.milestones.length ? input.milestones : splitMilestones(text))
    .map((m) => clean(m, WISH_MILESTONE_TEXT_MAX))
    .filter(Boolean)
    .slice(0, WISH_MILESTONE_MAX);
  const wish: Wish = {
    id: `w-${wishHash(`${text}|${round}|${list.length}`)}`,
    text,
    milestones: texts.map((t, i) => ({ id: `m-${i + 1}`, text: t, done: false })),
    createdRound: round,
    ...(input.day && input.day > 0 ? { createdDay: Math.trunc(input.day) } : {}),
    ...(input.dueDay && input.dueDay > 0 ? { dueDay: Math.trunc(input.dueDay) } : {}),
    status: "active",
    updatedRound: round,
  };
  return { wishes: [...list, wish], wish };
}

/** 勾/取消一个里程碑；全勾完 → 心愿自动了结；全不勾 → 回到 active。 */
export function toggleMilestone(wishes: Wish[], wishId: string, milestoneId: string, round?: number): Wish[] {
  return normalizeWishes(wishes).map((w) => {
    if (w.id !== wishId) return w;
    const milestones = w.milestones.map((m) =>
      m.id === milestoneId
        ? { ...m, done: !m.done, ...( !m.done && round !== undefined ? { doneRound: Math.trunc(round) } : {}) }
        : m
    );
    const allDone = milestones.length > 0 && milestones.every((m) => m.done);
    const anyDone = milestones.some((m) => m.done);
    const status: WishStatus = allDone ? "done" : w.status === "done" && !allDone ? (anyDone ? "active" : "active") : w.status;
    return {
      ...w,
      milestones,
      status,
      ...(round !== undefined ? { updatedRound: Math.trunc(round) } : {}),
    };
  });
}

export function setWishStatus(wishes: Wish[], wishId: string, status: WishStatus, round?: number): Wish[] {
  return normalizeWishes(wishes).map((w) =>
    w.id === wishId
      ? { ...w, status, ...(status === "done" ? { milestones: w.milestones.map((m) => ({ ...m, done: true })) } : {}), ...(round !== undefined ? { updatedRound: Math.trunc(round) } : {}) }
      : w
  );
}

export function setWishNote(wishes: Wish[], wishId: string, note: string, round?: number): Wish[] {
  return normalizeWishes(wishes).map((w) =>
    w.id === wishId ? { ...w, note: clean(note, 120) || undefined, ...(round !== undefined ? { updatedRound: Math.trunc(round) } : {}) } : w
  );
}

export function removeWish(wishes: Wish[], wishId: string): Wish[] {
  return normalizeWishes(wishes).filter((w) => w.id !== wishId);
}

/** 0–100：已完成里程碑占比（没有里程碑的心愿：未了结 0，了结 100）。 */
export function wishProgress(w: Wish): number {
  if (!w.milestones.length) return w.status === "done" ? 100 : 0;
  const done = w.milestones.filter((m) => m.done).length;
  return Math.round((done / w.milestones.length) * 100);
}

export function isOverdue(w: Wish, day: number | undefined): boolean {
  if (!w || w.status !== "active" || !w.dueDay) return false;
  if (!day || day <= 0) return false;
  return day > w.dueDay;
}

/** 到期没做成 / 快到期了：提示词里点出来，让它成为故事里的压力，而不是不吭声地消失。 */
export function buildWishBoardContext(wishes: Wish[] | undefined, opts?: { round?: number; day?: number }): string {
  const list = normalizeWishes(wishes).filter((w) => w.status !== "done" || (w.updatedRound ?? 0) >= (opts?.round ?? 0) - 3);
  if (!list.length) return "";
  const day = opts?.day;
  const lines: string[] = ["## 玩家的心愿（她自己想做成的事——写正文与选项时顺着它们给路，不要替她宣布已经做成）"];
  for (const w of list) {
    const prog = wishProgress(w);
    const overdue = isOverdue(w, day);
    const late = !overdue && w.status === "active" && w.dueDay && day && day > w.dueDay - 3;
    const due = w.dueDay ? `期限：${formatCalendarDay(w.dueDay)}${overdue ? "（已过期仍未做成——写成变数或需另想办法，不必立刻失败）" : late ? "（快到了）" : ""}` : "无期限";
    lines.push(`- ${w.status === "done" ? "✓ 已了结" : w.status === "paused" ? "（暂歇）" : "〔进行中〕"} ${w.text}｜进度 ${prog}%｜${due}${w.note ? `｜近况：${w.note}` : ""}`);
    for (const m of w.milestones) lines.push(`    ${m.done ? "✓" : "○"} ${m.text}${m.done ? "（已做到）" : ""}`);
  }
  lines.push("（这些是她的心愿，不是任务清单：世界不会为她让路，她也可能改主意、放弃或换一条路。正文只在自然的时候推进它们；她若做了与心愿无关的事，照样往下写。）");
  return lines.join("\n");
}
