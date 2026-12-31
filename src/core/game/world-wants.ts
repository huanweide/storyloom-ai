/**
 * 诉求网络（2026-12-31）——「地方、人物、物品各带诉求，撞到一起自己出戏」
 *
 * 用户原话（拆解）：
 *  - 「不需要写抉择与结局，只要一个框架：地方、物品、每个人要干什么，堆到一起自己就会出戏」；
 *  - 「让地点、人物、物品各带诉求相互触发剧情，不写死抉择」。
 *
 * 所以这里只做三件事：
 *   1. 把一条弧里的三类实体摊平成一串「诉求」：地点＝它那层的用途，人物＝他要什么，物品＝它要什么；
 *   2. 找「撞点」——两个人盯上同一样东西（争）、一个人想从另一个人手里拿东西（取）、
 *      一个人去找一件有主之物（寻）；
 *   3. 给撞点一句**只写到碰面为止**的触发句：不写结局、不写谁赢、不替玩家做选择。
 *
 * 纯函数、确定性（FNV 哈希做 id），不碰 IO / 模型 / 时钟。
 */

import { factHash } from "./world-facts";
import type { WorldArc } from "./world-arcs";

export type WantKind = "place" | "person" | "thing";

export interface WantNode {
  id: string;
  kind: WantKind;
  name: string;
  /** 这诉求挂在哪个地方 */
  place: string;
  want: string;
  /** 攥着/守着什么（人物手里有物，或物品在谁手里） */
  holds?: string;
  arcId: string;
  hidden: boolean;
}

export type ClashKind = "contest" | "take" | "hunt";

export interface WantClash {
  id: string;
  kind: ClashKind;
  place: string;
  arcId: string;
  hidden: boolean;
  /** 撞上的人 */
  who: string[];
  /** 被争、被取、被寻的那一样 */
  about: string;
  /** 触发句：只写到碰面为止 */
  text: string;
}

export const WANT_KIND_LABEL: Record<WantKind, string> = { place: "地", person: "人", thing: "物" };
export const CLASH_KIND_LABEL: Record<ClashKind, string> = { contest: "争", take: "取", hunt: "寻" };

const CLASH_ORDER: Record<ClashKind, number> = { contest: 0, take: 1, hunt: 2 };

function nodeId(arcId: string, kind: WantKind, name: string): string {
  return `w_${factHash(`${arcId}|${kind}|${name}`).toString(36)}`;
}

/** 一条弧里所有带诉求的实体（地 / 人 / 物）。空话/缺诉求的直接不给节点。 */
export function arcWants(arc: WorldArc): WantNode[] {
  const out: WantNode[] = [];
  const base = { place: arc.place, arcId: arc.id, hidden: arc.hidden };
  for (const s of arc.sites) {
    const want = (s.purpose || "").trim();
    if (!s.name.trim() || want.length < 2) continue;
    out.push({ id: nodeId(arc.id, "place", s.name), kind: "place", name: s.name.trim(), want, ...base });
  }
  for (const a of arc.actors) {
    const want = a.want.trim();
    if (!a.name.trim() || want.length < 2) continue;
    out.push({ id: nodeId(arc.id, "person", a.name), kind: "person", name: a.name.trim(), want, ...base });
  }
  for (const t of arc.things) {
    const want = t.want.trim();
    if (!t.name.trim() || want.length < 2) continue;
    out.push({
      id: nodeId(arc.id, "thing", t.name),
      kind: "thing",
      name: t.name.trim(),
      want,
      ...(t.holder ? { holds: t.holder.trim() } : {}),
      ...base,
    });
  }
  return out;
}

/** 所有弧的诉求节点（给 UI / 调试 / 测试） */
export function allWants(arcs: WorldArc[]): WantNode[] {
  return arcs.flatMap(arcWants);
}

/** 一条弧里自己撞得起来的点。确定性：同弧同结果。 */
export function arcClashes(arc: WorldArc): WantClash[] {
  const nodes = arcWants(arc);
  const byName = new Map<string, WantNode>();
  for (const n of nodes) if (!byName.has(n.name)) byName.set(n.name, n);
  // 长名优先匹配：「旧主私藏」不该被「旧主」抢先认走
  const targets = [...nodes].sort((a, b) => b.name.length - a.name.length);
  const persons = nodes.filter((n) => n.kind === "person");

  /** 目标名 → 盯着它的诉求人 */
  const seekers = new Map<string, WantNode[]>();
  for (const p of persons) {
    const hit = targets.find((t) => t.id !== p.id && p.want.includes(t.name));
    if (!hit) continue;
    const list = seekers.get(hit.name) || [];
    if (!list.some((x) => x.id === p.id)) list.push(p);
    seekers.set(hit.name, list);
  }

  const clashes: WantClash[] = [];
  const seen = new Set<string>();
  const push = (c: Omit<WantClash, "id">) => {
    const id = `wc_${factHash(`${arc.id}|${c.kind}|${c.about}|${c.who.join(",")}`).toString(36)}`;
    if (seen.has(id)) return;
    seen.add(id);
    clashes.push({ ...c, id });
  };

  for (const [name, who] of seekers) {
    const target = byName.get(name);
    if (!target) continue;
    if (who.length >= 2) {
      push({
        kind: "contest",
        place: arc.place,
        arcId: arc.id,
        hidden: arc.hidden,
        who: who.map((w) => w.name),
        about: name,
        text: `${who.map((w) => w.name).join("、")}都盯上了「${name}」——在「${arc.place}」迟早撞上`,
      });
      continue;
    }
    if (target.kind !== "thing") continue;
    const seeker = who[0];
    const holder = (target.holds || "").trim();
    if (holder && holder !== seeker.name) {
      push({
        kind: "take",
        place: arc.place,
        arcId: arc.id,
        hidden: arc.hidden,
        who: [seeker.name, holder],
        about: name,
        text: `${seeker.name}想从${holder}手里取「${name}」——东西在谁手里，谁就不肯松`,
      });
    } else {
      push({
        kind: "hunt",
        place: arc.place,
        arcId: arc.id,
        hidden: arc.hidden,
        who: [seeker.name],
        about: name,
        text: `${seeker.name}在寻「${name}」；而「${name}」${target.want}`,
      });
    }
  }

  return clashes.sort((a, b) => CLASH_ORDER[a.kind] - CLASH_ORDER[b.kind] || a.id.localeCompare(b.id));
}

/** 所有弧的撞点（按弧顺序，弧内按 争→取→寻 排）。 */
export function collideWants(arcs: WorldArc[]): WantClash[] {
  return arcs.flatMap(arcClashes);
}
