import { CULTIVATION_REALMS, cultivationRealmOf } from "./seclusion";
import type { IntimacyRecord } from "./intimacy-memory";

// 分开存熟练度，不把亲密技法算进竞技场的攻击招式。
export const techniques = {
  dual: "双修心法",
  kiss: "亲吻",
  foreplay: "爱抚",
  oral: "口技",
  foot: "足技",
  vaginal: "房中术",
  anal: "后庭技法",
} as const;
export type Technique = keyof typeof techniques;
type Row = Record<string, any>;
export type Training = { xp?: Partial<Record<Technique, number>>; recent?: string[] };
export type PracticeCard = {
  age?: string | number;
  ageYears?: number;
  practice?: Training;
  streetXp?: number;
  cultivation?: unknown;
  realm?: string;
};
export function tier(value: number) {
  const xp = Number.isSafeInteger(value) && value > 0 ? value : 0;
  const index = xp >= 10 ? 3 : xp >= 5 ? 2 : xp >= 2 ? 1 : 0;
  return {
    xp,
    index,
    label: ["初学", "入门", "熟练", "精通"][index],
    next: [2, 5, 10, null][index],
    bonus: index * 2,
  };
}
export function techniquesOf(card: PracticeCard) {
  return (Object.keys(techniques) as Technique[])
    .map((key) => ({ key, name: techniques[key], ...tier(Number(card.practice?.xp?.[key])) }))
    .filter((x) => x.xp > 0);
}
export function pointsOfCard(card: Row) {
  const n = Number(typeof card?.cultivation === "number" ? card.cultivation : card?.cultivation?.points);
  if (Number.isFinite(n) && n >= 0) return Math.trunc(n);
  const old = String(card?.cultivation?.realm || card?.realm || card?.cultivation || "");
  return CULTIVATION_REALMS.find((r) => old.startsWith(r.name))?.min ?? 0;
}
export function adultCard(p: Row | undefined) {
  const age = Number(
    String(p?.family?.age ?? p?.ageYears ?? p?.age ?? "")
      .trim()
      .match(/^([0-9]+)(?:岁|歲)?$/)?.[1],
  );
  return (
    !!p &&
    age >= 18 &&
    (!p.family?.childId || p.family.stage === "adult") &&
    !p.dead &&
    !p.relationState?.dead &&
    p.alive !== false &&
    !p.relationState?.imprisoned &&
    !p.imprisoned
  );
}
export function resolvedSkills(
  record: IntimacyRecord | null,
  action: string,
  narrative: string,
  outcome: string,
  dual: boolean,
) {
  if (outcome !== "gained" && outcome !== "costly") return [];
  if (/强迫|强制|不情愿|拒绝|昏迷|失去意识|采补|胁迫|未遂|没有发生/.test(action + narrative)) return [];
  const skills = new Set<Technique>();
  if (
    dual &&
    !record &&
    /邀请|询问|愿意吗|是否愿意|答应.*邀/.test(action) &&
    !/完成|行功|周天运转|气机相融|双修大成/.test(narrative)
  )
    return [];
  if (dual) skills.add("dual");
  if (record && !record.inferred) {
    for (const act of record.acts) if (Object.hasOwn(techniques, act)) skills.add(act as Technique);
    if (record.acts.includes("other") && /足交|足技/.test(record.summary)) skills.add("foot");
  }
  return [...skills];
}
export function addPoints(card: Row, amount: number) {
  const before = pointsOfCard(card);
  const points = before + amount;
  const after = cultivationRealmOf(points);
  const old = card.cultivation;
  // 旧修炼存档沿用原结算。无此世界设定的角色不自动获得修仙境界。
  if(old==null&&!CULTIVATION_REALMS.some(r=>String(card.realm||"").startsWith(r.name)))return {...after,points:before,realm:card.realm||"",breakthrough:false,gain:0};
  card.cultivation = {
    ...(old && typeof old === "object" ? old : typeof old === "string" ? { description: old } : {}),
    points,
    realm: after.realm,
  };
  const breakthrough = after.realm !== cultivationRealmOf(before).realm;
  if (
    breakthrough &&
    (!card.realm || CULTIVATION_REALMS.some((r) => String(card.realm).startsWith(r.name)))
  )
    card.realm = after.realm;
  return { ...after, points, breakthrough, gain: amount };
}
// 在同一个角色卡写入锁里结算。单次互动含多种技法仍只发一份修为。
export function practiceTogether(
  sheets: Row,
  who: string[],
  keys: Technique[],
  receipt: string,
  base: number,
) {
  const names = [...new Set(who.filter(Boolean))];
  const skills = [...new Set(keys)];
  if (
    !Number.isSafeInteger(base) ||
    base <= 0 ||
    !receipt ||
    !skills.length ||
    names.length < 2 ||
    names.some((n) => !Object.hasOwn(sheets, n) || !adultCard(sheets[n]))
  )
    return null;
  if (
    names.some(
      (n) => Array.isArray(sheets[n].practice?.recent) && sheets[n].practice.recent.includes(receipt),
    )
  )
    return null;
  return names.map((name) => {
    const p = sheets[name];
    const xp = { ...p.practice?.xp };
    const logs: string[] = [];
    let bonus = 0;
    for (const k of skills) {
      const old = tier(xp[k]);
      bonus = Math.max(bonus, old.bonus);
      xp[k] = Math.min(9999, old.xp + 1);
      logs.push(techniques[k]);
    }
    const last = Array.isArray(p.practice?.recent) ? p.practice.recent : [];
    p.practice = { xp,evidence:"自愿共习 · "+logs.join("、"), recent: [...last.slice(-7), receipt] };
    const growth = addPoints(p, base + bonus);
    return {
      name,
      growth,
      line:name+" · 共同实践已记入经历",
    };
  });
}
