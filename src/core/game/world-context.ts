/**
 * 统一世界上下文快照（2026-12-24 · v3.82）
 *
 * 主正文、面板、3D 伤势渲染、人物档案、动词生成器都该读同一份「此刻世界是什么样」。
 * 这里不写库、不调模型：只把同一时刻的
 *   场景成员 / 玩家 / 每个人的性别·伤·衣着·姿态·束缚·痕迹·关系轴 / 待消费面板事件 / 最近事件 / 时钟
 * 规整成一份可序列化快照。
 */
import { attireExposureOf, attireOfSheetGendered, genderOfSheet, type AttireState } from "./attire";
import { pendingEventsOf, type NpcEvent } from "./world-memory";
import { normalizeRelationState, type RelationState } from "./relation-state";
import { resolvePresentNames, resolveTargetPresence, pronounOfSheet } from "./world-action";
import type { GameExtensions } from "./session-extensions";

export interface SnapshotPerson {
  name: string;
  gender: "female" | "male" | "unknown";
  pronoun: "他" | "她" | "TA";
  title: string;
  role: string;
  location: string;
  present: boolean;
  isPlayer: boolean;
  attire: {
    worn: Record<string, string>;
    off: Record<string, string>;
    pose: string;
    restraints: string[];
    marks: string[];
    insertables: number;
    wounds: Array<{ partLabel: string; method: string; kind: string }>;
    exposures: ReturnType<typeof attireExposureOf>;
  };
  relationState: RelationState | null;
  recentEvents: NpcEvent[];
}

export interface WorldContextSnapshot {
  me: string;
  round: number;
  place: string;
  present: string[];
  clock: unknown;
  player: SnapshotPerson | null;
  people: SnapshotPerson[];
  pendingEvents: NpcEvent[];
  recentEvents: NpcEvent[];
}

function strOf(v: unknown, n = 80): string {
  return typeof v === "string" ? v.trim().slice(0, n) : "";
}

function wornSummary(a: AttireState): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [slot, w] of Object.entries(a.worn || {})) {
    if (w && (w as any).name) out[slot] = `${(w as any).name}${(w as any).state && (w as any).state !== "worn" ? `（${(w as any).state}）` : ""}`;
  }
  return out;
}

export function buildContextSnapshot(input: {
  me: string;
  round?: number;
  sheets: Record<string, any> | null | undefined;
  ext?: Partial<GameExtensions> | null;
  scenePresent?: unknown;
  scenePlace?: string;
}): WorldContextSnapshot {
  const me = String(input.me || "").trim();
  const sheets = input.sheets && typeof input.sheets === "object" ? input.sheets : {};
  const ext = input.ext || {};
  const round = Number.isFinite(Number(input.round)) ? Number(input.round) : 0;
  const place = String(input.scenePlace || (ext as any)?.places?.current || "").trim();
  const events = Array.isArray(ext.npcEvents) ? (ext.npcEvents as NpcEvent[]) : [];
  const candidateNames = Array.from(new Set([me, ...Object.keys(sheets)]));
  const present = resolvePresentNames({ me, candidateNames, sheets, ext, scenePresent: input.scenePresent, scenePlace: place });
  const presentSet = new Set(present);
  const people: SnapshotPerson[] = [];
  for (const name of Object.keys(sheets)) {
    const sheet = sheets[name];
    if (!sheet || typeof sheet !== "object") continue;
    const attire = attireOfSheetGendered(sheet);
    const g = String(genderOfSheet(sheet) || "").toLowerCase();
    const gender: SnapshotPerson["gender"] = g === "male" || g === "男" ? "male" : g === "female" || g === "女" ? "female" : "unknown";
    const presence = resolveTargetPresence({ me, target: name, sheets, ext, scenePresent: input.scenePresent, scenePlace: place });
    const recentEvents = events.filter((e) => e && (e.who || []).includes(name)).slice(-5);
    let relationState: RelationState | null = null;
    if (sheet.relationState && typeof sheet.relationState === "object" && !Array.isArray(sheet.relationState)) {
      relationState = normalizeRelationState(sheet.relationState);
    }
    people.push({
      name,
      gender,
      pronoun: pronounOfSheet(sheet),
      title: strOf(sheet.title, 40),
      role: strOf(sheet.role, 40),
      location: presence.place || presence.currentPlace,
      present: name === me || presentSet.has(name),
      isPlayer: name === me,
      attire: {
        worn: wornSummary(attire as AttireState),
        off: Object.fromEntries(Object.entries(attire.off || {}).map(([k, v]) => [k, String(v || "")]).filter(([, v]) => !!v)),
        pose: String((attire as any).pose || "stand"),
        restraints: Array.isArray((attire as any).restraints) ? (attire as any).restraints.map((x: unknown) => String(x)) : [],
        marks: Array.isArray((attire as any).marks) ? (attire as any).marks.map((x: unknown) => String(x)) : [],
        insertables: Array.isArray((attire as any).insertables) ? (attire as any).insertables.length : 0,
        wounds: Array.isArray((attire as any).wounds)
          ? (attire as any).wounds.map((w: any) => ({ partLabel: String(w?.partLabel || ""), method: String(w?.method || ""), kind: String(w?.kind || "") }))
          : [],
        exposures: attireExposureOf(attire as AttireState),
      },
      relationState,
      recentEvents,
    });
  }
  return {
    me,
    round,
    place,
    present,
    clock: (ext as any).clock || null,
    player: people.find((p) => p.name === me) || null,
    people,
    pendingEvents: pendingEventsOf(events),
    recentEvents: events.slice(-12),
  };
}

/** 供 API / UI 用的轻量摘要：避免把整份人物卡或长事件流发给前端。 */
export function snapshotPublicView(snapshot: WorldContextSnapshot) {
  return {
    me: snapshot.me,
    round: snapshot.round,
    place: snapshot.place,
    present: snapshot.present,
    pendingCount: snapshot.pendingEvents.length,
    people: snapshot.people.map((p) => ({
      name: p.name, gender: p.gender, pronoun: p.pronoun, title: p.title, role: p.role,
      location: p.location, present: p.present, isPlayer: p.isPlayer,
      wounds: p.attire.wounds, pose: p.attire.pose, restraints: p.attire.restraints, marks: p.attire.marks,
      worn: p.attire.worn, relationAxes: p.relationState?.axes || null,
      recentEventLines: p.recentEvents.slice(-3).map((e) => e.line),
    })),
  };
}
