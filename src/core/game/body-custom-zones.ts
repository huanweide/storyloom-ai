/**
 * 自定义身体部位（v3.30.0）—— 玩家可以在模特身上自选一个落点，起个名字、写一句话，
 * 存进本地 localStorage（全局，不分存档；最多 30 个）。纯函数 + 可注入 storage，便于测试。
 */

export const BODY_CUSTOM_ZONES_KEY = "novel-smith:body-custom-zones:v1";
export const BODY_CUSTOM_ZONES_MAX = 30;

export interface BodyCustomZone {
  id: string;
  name: string;
  /** 文案模板；{n} 会替换成当前对象名 */
  text: string;
  gender: "female" | "male";
  side: "front" | "back";
  /** viewBox 用户坐标 */
  x: number;
  y: number;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/** 容忍坏数据：丢掉没有名字或没有合法位置的项，补齐 id/性别/朝向。 */
export function normalizeCustomZones(raw: unknown): BodyCustomZone[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  const out: BodyCustomZone[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < list.length && out.length < BODY_CUSTOM_ZONES_MAX; i++) {
    const r = list[i];
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const name = text(o.name, 12);
    const x = Number(o.x);
    const y = Number(o.y);
    if (!name || !Number.isFinite(x) || !Number.isFinite(y) || x < -2000 || x > 4000 || y < -2000 || y > 4000) continue;
    const id = text(o.id, 60) || `cz-${i}-${name}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const gender: BodyCustomZone["gender"] = o.gender === "male" ? "male" : "female";
    const side: BodyCustomZone["side"] = o.side === "back" ? "back" : "front";
    out.push({ id, name, text: text(o.text, 160), gender, side, x: Math.round(x), y: Math.round(y) });
  }
  return out;
}

export function loadCustomZones(storage: StorageLike | null | undefined): BodyCustomZone[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(BODY_CUSTOM_ZONES_KEY);
    return raw ? normalizeCustomZones(raw) : [];
  } catch {
    return [];
  }
}

export function saveCustomZones(storage: StorageLike | null | undefined, zones: BodyCustomZone[]): void {
  if (!storage) return;
  try {
    const clean = normalizeCustomZones(zones);
    if (clean.length) storage.setItem(BODY_CUSTOM_ZONES_KEY, JSON.stringify(clean));
    else storage.removeItem(BODY_CUSTOM_ZONES_KEY);
  } catch {
    /* ignore */
  }
}

export function addCustomZone(
  zones: BodyCustomZone[],
  input: { name: string; text?: string; gender: "female" | "male"; side: "front" | "back"; x: number; y: number },
): { zones: BodyCustomZone[]; added: BodyCustomZone | null } {
  const name = text(input.name, 12);
  const x = Number(input.x);
  const y = Number(input.y);
  if (!name || !Number.isFinite(x) || !Number.isFinite(y)) return { zones, added: null };
  const base = normalizeCustomZones(zones);
  const added: BodyCustomZone = {
    id: `cz-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    text: text(input.text, 160),
    gender: input.gender === "male" ? "male" : "female",
    side: input.side === "back" ? "back" : "front",
    x: Math.round(x),
    y: Math.round(y),
  };
  return { zones: [...base, added].slice(-BODY_CUSTOM_ZONES_MAX), added };
}

export function removeCustomZone(zones: BodyCustomZone[], id: string): BodyCustomZone[] {
  return normalizeCustomZones(zones).filter((z) => z.id !== id);
}

/** 自定义部位的最后文案：没写文案就用默认一句；{n} 换成对象名。 */
export function customZoneText(zone: Pick<BodyCustomZone, "name" | "text">, targetName: string): string {
  const n = String(targetName || "").trim() || "对方";
  const template = zone.text.trim() || `指尖落在{n}的${zone.name}上，轻轻碰了碰`;
  return template.replace(/\{n\}/g, n);
}
