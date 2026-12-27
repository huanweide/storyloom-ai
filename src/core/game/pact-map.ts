import { cleanPlaceName, MAX_KNOWN_PLACES, normalizePlaces, type PlaceState } from "./place-ledger";
import { advanceClock, type WorldClock } from "./world-clock";

/** 仅含玩家已知的约定信息。地图不接触人物私密见闻或未公开的目标。 */
export interface PactPin {
  id: string;
  title: string;
  name: string;
  parent: string;
  until?: number | null;
}

function safePlace(raw: string) {
  const name = cleanPlaceName(raw);
  return name && !(name in Object.prototype) && !/[，。、！？<>\n]/.test(name) ? name : "";
}

/** 地图仍以地名为键。山门、正殿等常见名字要连上所属势力，避免与别处串门。 */
export function venueStops(parent: string): string[] {
  if (/(宗|派|圣地|山庄|神宫|仙门|宗门)$/.test(parent)) return [parent + "山门", parent + "前殿"];
  if (/(城|镇)$/.test(parent)) return [parent + "北门", parent === "鬼城" ? "鬼市" : parent + "街市", parent + "渡口"];
  if (/(府|宅|庄园|人家|大院)$/.test(parent)) return [parent + "大门", parent + "前院"];
  if (/(遗迹|秘境|洞府|禁地|地宫)$/.test(parent)) return [parent + "入口", parent + "石室"];
  if (/(林|森林|山谷)$/.test(parent)) return [parent + "入口", parent + "深处"];
  return [];
}

export function registerPactPlaces(places: PlaceState | undefined, pins: readonly PactPin[]): PlaceState {
  const next = normalizePlaces(places);
  const parents = { ...next.parents };
  const required = new Set<string>();
  const extras = new Set<string>();
  const attach = (name: string, host: string) => {
    if (!name || !host || host === name || parents[name]) return;
    const seen = new Set([name]);
    for (let n = host; n; n = parents[n]) {
      if (seen.has(n)) return;
      seen.add(n);
    }
    parents[name] = host;
  };
  for (const pin of pins) {
    const name = safePlace(pin.name);
    if (!name) continue;
    const parent = parents[name] || safePlace(pin.parent);
    if (parent) required.add(parent);
    required.add(name);
    attach(name, parent);
    for (const host of new Set([parent, name])) {
      if (!host) continue;
      for (const [index, place] of venueStops(host).entries()) {
        if (place.length > 24) continue;
        const suffix = place.slice(host.length);
        const existing = suffix && Object.keys(parents).find(child => parents[child] === host && child.endsWith(suffix));
        const child = existing || place;
        if (parents[child] && parents[child] !== host) continue;
        (index === 0 ? required : extras).add(child);
        attach(child, host);
      }
    }
  }
  // 最近听闻的列表有容量限制。先保障玩家和每处终点，再补附属地点；既有顺序不因翻图而改变。
  const priority = new Set([...(next.current ? [next.current] : []), ...required, ...next.known.slice().reverse(), ...extras].slice(0, MAX_KNOWN_PLACES));
  const known = [...new Set([...next.known, ...required, ...extras])].filter(name => priority.has(name));
  const landmarks = [...new Set([...(next.landmarks || []), ...required, ...extras])].slice(-240);
  return { ...next, known, parents, ...(landmarks.length ? { landmarks } : {}) };
}

/** 同地多单聚合。上层格子也带数量，查图不需要先知道任务藏在哪一层。 */
export function indexPactPins(pins: readonly PactPin[], nodes: Record<string, { parent: string }>) {
  const groups = new Map<string, PactPin[]>();
  for (const pin of pins) {
    const seen = new Set<string>();
    for (let at = pin.name; at && nodes[at] && !seen.has(at); at = nodes[at].parent) {
      seen.add(at);
      const group = groups.get(at) || [];
      if (!group.some(item => item.id === pin.id)) group.push(pin);
      groups.set(at, group);
    }
  }
  return groups;
}

/** 一程至少消耗一个时段。天气和途中耽搁可能再加时，提示只给下界。 */
export function journeyDeadline(clock: WorldClock, legs: number, pins: readonly PactPin[]) {
  const earliest = legs > 0 ? advanceClock(clock, legs) : clock;
  return { earliest, late: pins.filter(pin => typeof pin.until === "number" && pin.until < earliest.day) };
}

