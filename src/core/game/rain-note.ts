import {marketMaskOf} from "./mask-catalog";
import { advanceClock, normalizeClock } from "./world-clock";
import { canAttend } from "./rain-presence";
import { hatredOf } from "./world-hatred";
import { isShut } from "./town-visit";
import type { RainState } from "./rain-house";

type Row = Record<string, any>;

/**
 * 一封花笺，三条路（v3.124.0）
 *
 * 三条路走不同的代价，但落回同一张笺、同一个雅间：
 *   公开夹花 —— 要先赠花；厅里有人看见，目击者都写进知情范围
 *   托小满   —— 不花钱，欠小满一个人情；小满知道你在找谁
 *   等散场   —— 没人经手；多等一个时段（闭馆就等到开厅），人若已不在厅里，笺就留在手里
 *
 * 知情范围 = 事件 knownBy：谁亲眼看见（目击者 / 小满）谁才在名单里，
 * 玩家与收笺人一直在。没在名单里的人，后面的推演不给他这些信息。
 */
export type NoteVia = "flower" | "xiaoman" | "wait";

export const NOTE_VIAS: ReadonlyArray<{
  id: NoteVia;
  label: string;
  cost: string;
  risk: string;
}> = [
  { id: "flower", label: "夹在花里", cost: "先赠花", risk: "厅里有人看见" },
  { id: "xiaoman", label: "托小满转交", cost: "欠一个人情", risk: "小满知道你在找谁" },
  { id: "wait", label: "等散场再递", cost: "等一个时段", risk: "夜里闭馆要等到开厅" },
];

/** 旧请求不带路数时，沿用原来「托人递笺」那条路。 */
export function noteVia(id: unknown): NoteVia {
  return id === "flower" || id === "wait" ? id : "xiaoman";
}

export function noteReply(hatred: number, text: string, only: boolean) {
  return hatred >= 35
    ? "笺我退回去了，今夜不见。"
    : /小心|留神|有人|危险/.test(text)
      ? "知道了。你别往这边看，散场再说。"
      : /曲|琴|弹/.test(text)
        ? "下半阕我留给你，别急着走。"
        : only
          ? "我只赴清席。要谈的事，留到席上说。"
          : "我收到了，待会儿席上说。";
}

/** 公开夹花时，厅里除当事双方与执事之外、能看见的人（蒙面蒙名的不算）。 */
export function noteWitnesses(
  allowed: string[] | undefined,
  me: string,
  name: string,
  sheets: Row,
): string[] {
  const seen: string[] = [];
  for (const n of allowed || []) {
    if (!n || n === me || n === name || n === "九娘" || n === "小满") continue;
    if (marketMaskOf(sheets[n])?.worn || sheets[n]?.disguised) continue;
    if (!seen.includes(n)) seen.push(n);
  }
  return seen;
}

export type NoteResult = {
  sent: boolean;
  witnesses: string[];
  message: string;
};

export function hallNote(
  s: RainState,
  h: Row,
  name: string,
  text: string,
  via: NoteVia,
  allowed: string[] | undefined,
  only: boolean,
  ai?: Row,
): NoteResult {
  const who = s.sheets[name] || {};
  // 回笺由模型按人物说；模型没给（失败兜底）才退回本地规则套话。
  const spoken = typeof ai?.reply === "string" ? ai.reply.trim().slice(0, 120) : "";
  const reply = spoken || noteReply(hatredOf(who), text, only);
  const now = normalizeClock(s.ext.clock);
  if (via === "flower" && !h.tips?.[name]) throw Error("先给" + name + "赠一朵花，才夹得住这张笺");
  const witnesses = via === "flower" ? noteWitnesses(allowed, s.me, name, s.sheets) : via === "xiaoman" ? ["小满"] : [];
  const note = { text, reply, via, witnesses, day: now.day, period: now.period };
  if (via === "wait") {
    // 和「约下一时段」一条口径：撞上闭馆就顺到下一次开厅，免得把回执送进关着的门。
    const next = advanceClock(now, 1);
    const due = isShut("brothel", next.period) ? advanceClock(next, 1) : next;
    const gone = !canAttend(who);
    s.ext.clock = due;
    // 换班后旧班的登台、候客和赠花随散场清掉，只带走这张笺（或没送出的线索）。
    const carry: Row = { key: due.day + "/" + due.period };
    if (gone) {
      carry.unsent = [
        ...(h.unsent || []),
        { ...note, name, day: due.day, period: due.period, reason: name + "已不在厅里" },
      ].slice(-5);
      for (const k of Object.keys(h)) delete h[k];
      Object.assign(h, carry);
      return {
        sent: false,
        witnesses: [],
        message: name + "已经不在厅里，这张笺「" + text + "」留在了手里。",
      };
    }
    carry.messages = { [name]: { ...note, day: due.day, period: due.period } };
    for (const k of Object.keys(h)) delete h[k];
    Object.assign(h, carry);
    return {
      sent: true,
      witnesses: [],
      message: "你等到散场，把笺递给了" + name + "「" + text + "」。回笺「" + reply + "」",
    };
  }
  if (via === "xiaoman") {
    const career = s.sheets[s.me].rainCareer || {};
    career.favors = { ...(career.favors || {}), 小满: (Number(career.favors?.小满) || 0) + 1 };
    s.sheets[s.me].rainCareer = career;
  }
  h.messages = { ...(h.messages || {}), [name]: note };
  const seen =
    via === "flower"
      ? witnesses.length
        ? witnesses.join("、") + "看见了。"
        : ""
      : "";
  return {
    sent: true,
    witnesses,
    message:
      via === "flower"
        ? "你把花笺夹在花里递给了" + name + "「" + text + "」。" + seen + "回笺「" + reply + "」"
        : "你托小满把笺转交给" + name + "「" + text + "」，欠小满一个人情。回笺「" + reply + "」",
  };
}

/** 这一班尚未送出的线索（等散场时人已经走了）。 */
export function unsentOf(h: Row | undefined) {
  return Array.isArray(h?.unsent) ? h.unsent : [];
}

/** 这一班递出去、还带着来路的笺。 */
export function notesOf(h: Row | undefined): Record<string, Row> {
  const m = h?.messages;
  return m && typeof m === "object" ? m : {};
}

/** 玩家欠小满的人情数。 */
export function favorsOf(career: Row | undefined, who = "小满") {
  return Number(career?.favors?.[who]) || 0;
}
