/**
 * 因果账（v3.39.0）——把散在 ext 里「谁欠谁、谁记恨谁、谁应下了什么」汇成玩家能翻、叙事者会读的一本账。
 *
 * 不另建数据库、不让模型再抄一遍：全部从已有的确定账目派生——
 *   promises（约定）· npcEvents（经历里的 help/gift/betray/fight/promise_*）· socialLog（交互流水）· links（断交/仇敌）。
 * 每笔账带一条 stable id；玩家可以在面板上把某笔标记成「已清 / 已还 / 已赖」（ext.karmaSettled 里存覆盖值），
 * 其余状态照旧由原账决定。提示词里写的是「他们记得」：欠人情的会还、被赖账的会讨、被背叛的会记恨。
 *
 * 纯函数、零依赖、可单测。
 */

import type { ChatPromise } from "./world-promise";
import type { NpcEvent } from "./world-memory";
import type { SocialLogEntry } from "./world-social";
import type { ContactLink } from "./world-contacts";

export type KarmaKind = "promise" | "debt" | "favor" | "grudge" | "betrayal";
export type KarmaStatus = "open" | "settled" | "broken" | "festering";

export interface KarmaEntry {
  id: string;
  kind: KarmaKind;
  /** 欠账方 / 动的一方（谁欠、谁记恨、谁应下的） */
  from: string;
  /** 债主 / 受方（谁被欠、谁被记恨、谁被应下） */
  to: string;
  /** 一句话：欠了什么、记恨什么 */
  what: string;
  round: number;
  dueRound?: number;
  status: KarmaStatus;
  /** 1 普通 · 2 重 · 3 生死/背叛 */
  weight: 1 | 2 | 3;
  /** 出处：promise / event / social / link */
  source: string;
}

export const KARMA_KIND_LABEL: Record<KarmaKind, string> = {
  promise: "约定",
  debt: "欠债",
  favor: "人情",
  grudge: "仇怨",
  betrayal: "背叛",
};

export const KARMA_STATUS_LABEL: Record<KarmaStatus, string> = {
  open: "未了",
  settled: "已清",
  broken: "失信",
  festering: "结怨",
};

const OVERRIDE_STATUSES: KarmaStatus[] = ["open", "settled", "broken", "festering"];

function clean(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function normalizeKarmaSettled(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(-200)) {
    const key = clean(k, 80);
    const val = String(v ?? "").trim();
    if (key && (OVERRIDE_STATUSES as string[]).includes(val)) out[key] = val;
  }
  return out;
}

export interface KarmaInput {
  promises?: ChatPromise[];
  events?: NpcEvent[];
  socialLog?: SocialLogEntry[];
  links?: ContactLink[];
}

const EVENT_KIND_MAP: Partial<Record<NpcEvent["kind"], { kind: KarmaKind; weight: 1 | 2 | 3; status: KarmaStatus }>> = {
  help: { kind: "favor", weight: 2, status: "open" },
  gift: { kind: "favor", weight: 1, status: "open" },
  betray: { kind: "betrayal", weight: 3, status: "festering" },
  fight: { kind: "grudge", weight: 2, status: "festering" },
  promise_kept: { kind: "favor", weight: 2, status: "settled" },
  promise_broken: { kind: "betrayal", weight: 3, status: "broken" },
};

const SOCIAL_FAVOR_VERBS = new Set(["gift", "help", "heal", "escort", "teach", "dual", "trade", "spar", "ally"]);
const SOCIAL_GRUDGE_VERBS = new Set(["sever", "kill", "attack", "fight", "threaten", "steal", "rob"]);

/** 从已有的账派生因果账（不改原数据）。 */
export function deriveKarmaLedger(input: KarmaInput): KarmaEntry[] {
  const out: KarmaEntry[] = [];
  const seen = new Set<string>();

  for (const p of input.promises || []) {
    if (!p || !p.id) continue;
    const by = clean(p.by, 30);
    const to = clean(p.to, 30);
    const what = clean(p.what, 90);
    if (!by || !to || !what) continue;
    const status: KarmaStatus =
      p.status === "kept" ? "settled" : p.status === "broken" ? "broken" : "open";
    const id = `promise:${p.id}`;
    seen.add(id);
    out.push({
      id, kind: "promise", from: by, to, what, round: Math.max(0, Math.trunc(p.madeRound || 0)),
      ...(p.dueRound ? { dueRound: p.dueRound } : {}), status, weight: status === "broken" ? 3 : 2, source: `promise:${p.id}`,
    });
  }

  for (const e of input.events || []) {
    if (!e || !e.id || !Array.isArray(e.who)) continue;
    const mapped = EVENT_KIND_MAP[e.kind];
    if (!mapped) continue;
    const who = e.who.map((w) => clean(w, 30)).filter(Boolean);
    if (who.length < 2) continue;
    if (e.kind === "promise_kept" || e.kind === "promise_broken") {
      // 约定类已有 promise 账（若有），就不重复记
      continue;
    }
    const id = `event:${e.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id, kind: mapped.kind, from: who[0], to: who[1], what: clean(e.line, 100), round: Math.max(0, Math.trunc(e.round || 0)),
      status: mapped.status, weight: mapped.weight, source: `event:${e.id}`,
    });
  }

  for (const l of input.socialLog || []) {
    if (!l || !l.id || l.outcome !== "ok") continue;
    const actor = clean(l.actor, 30);
    const target = clean(l.target, 30);
    if (!actor || !target || actor === target) continue;
    let kind: KarmaKind | null = null;
    let weight: 1 | 2 | 3 = 1;
    if (SOCIAL_GRUDGE_VERBS.has(l.verb)) { kind = "grudge"; weight = l.verb === "kill" || l.verb === "sever" ? 3 : 2; }
    else if (SOCIAL_FAVOR_VERBS.has(l.verb)) { kind = "favor"; weight = l.verb === "trade" ? 1 : 2; }
    if (!kind) continue;
    const id = `social:${l.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id, kind, from: actor, to: target, what: clean(l.text, 100), round: Math.max(0, Math.trunc(l.round || 0)),
      status: kind === "grudge" ? "festering" : "open", weight, source: `social:${l.id}`,
    });
  }

  for (const k of input.links || []) {
    if (!k || !k.id) continue;
    const bad = k.status === "severed" || k.bond === "enemy" || k.bond === "rival";
    if (!bad) continue;
    const id = `link:${k.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const from = clean(k.severedBy || k.a, 30);
    const to = clean(k.a === from ? k.b : k.a, 30);
    out.push({
      id, kind: k.bond === "enemy" ? "grudge" : "betrayal", from, to,
      what: clean(k.severReason || (k.bond === "enemy" ? "与你结仇" : k.bond === "rival" ? "与你为敌" : "断交"), 100),
      round: Math.max(0, Math.trunc(k.round || 0)),
      status: "festering", weight: k.bond === "enemy" ? 3 : 2, source: `link:${k.id}`,
    });
  }

  return out.sort((a, b) => b.round - a.round || b.weight - a.weight).slice(0, 60);
}

/** 玩家手标的覆盖状态（已还 / 已清 / 又赖了…）。 */
export function applyKarmaOverrides(ledger: KarmaEntry[], settled: Record<string, string> | undefined): KarmaEntry[] {
  const map = normalizeKarmaSettled(settled);
  return ledger.map((e) => {
    const ov = map[e.id] as KarmaStatus | undefined;
    return ov ? { ...e, status: ov } : e;
  });
}

/** 到期的约定（或过了期限还没清的账）。 */
export function karmaDue(ledger: KarmaEntry[], round: number): KarmaEntry[] {
  return ledger.filter((e) => e.status === "open" && e.dueRound !== undefined && round >= e.dueRound);
}

/**
 * 因果账提示词段：谁欠你、你欠谁、谁记恨你。
 * 写正文时「记得」这些人情与旧账，但不要机械地每轮都来讨——
 * 只在碰面、落难、抉择、有求于人时自然发作。
 */
export function buildKarmaContext(ledger: KarmaEntry[], playerName: string, round?: number): string {
  const me = clean(playerName, 30);
  const live = ledger.filter((e) => e.status !== "settled");
  if (!live.length) return "";
  const lines: string[] = ["## 因果账（旧账不会自己消失——到时机，他们会来还、来讨、来记恨）"];
  const mineDue: string[] = [];
  for (const e of live.slice(0, 14)) {
    const isMineFrom = e.from === me;
    const isMineTo = e.to === me;
    const who = isMineFrom ? `${e.to}` : isMineTo ? `${e.from}` : `${e.from} → ${e.to}`;
    const dir = isMineFrom
      ? (e.kind === "promise" ? `你应下要替${e.to}做「${e.what}」` : e.kind === "favor" ? `你曾对${e.to}有恩：${e.what}` : e.kind === "grudge" || e.kind === "betrayal" ? `你与${e.to}结了梁子：${e.what}` : `你欠${e.to}：${e.what}`)
      : isMineTo
        ? (e.kind === "promise" ? `${e.from}应下要替你「${e.what}」` : e.kind === "grudge" || e.kind === "betrayal" ? `${e.from}记恨你：${e.what}` : `${e.from}对你有恩 / 你欠 TA 一份人情：${e.what}`)
        : `${e.from}与${e.to}：${e.what}`;
    const when = e.dueRound ? `第${e.dueRound}轮到期` : e.round ? `第${e.round}轮` : "";
    const late = e.status === "open" && e.dueRound !== undefined && round !== undefined && round >= e.dueRound;
    lines.push(`- [${KARMA_STATUS_LABEL[e.status]}${e.weight >= 3 ? "·重" : ""}] ${who}：${dir}${when ? `（${when}${late ? "，已到期" : ""}）` : ""}`);
    if (late && (isMineFrom || isMineTo)) mineDue.push(`${isMineFrom ? "你欠" : "欠你"}：${e.what}`);
  }
  if (mineDue.length) lines.push("", `到期的账：${mineDue.join("；")}——该还的会被来讨，该兑现的对方会盼着你兑现；别当作没发生过。`);
  lines.push("（账清没清，不由你嘴上说了算，也不由玩家点一下按钮：要由真实的作为——把欠的还上、把应下的做到、把结怨解开——来算；没做到之前，别人心里的账不会清。）");
  lines.push("（这些只是旧账，不是命令：写正文时按人物性格与当下场合让它们自然发作或不发作；但别集体失忆。）");
  return lines.join("\n");
}
