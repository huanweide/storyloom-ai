import { acceptPlaceName } from "./map-place-admission";
import { knownSitesForPlayer } from "./orders";
import { PLACE_KIND_LABEL } from "./world-places";
import { workshopCity } from "./workshop-site";
import { parseGeoChain } from "./geo-chain";
import { detectTravelIntent, normalizePlaces } from "./place-ledger";
import type { GameExtensions } from "./session-extensions";
import { actionable, arrival } from "./tidings-network";
import { intelDestination } from "./world-intelligence";
import { clockIndex, normalizeClock } from "./world-clock";
import { normalizeWorldAutoState } from "./world-auto-events";
import { TOWN_DESTINATION, type TownTravelRequest } from "./town-travel";

// 早期存档把整个地名链预填进 known。首次写入个人地名账前，剔除这些无来源的名字。
export function personalPlaces(ext: Pick<GameExtensions, "places">, snapshot?: string | null) {
  const places = normalizePlaces(ext.places);
  if (places.personalKnown) return places;
  const geo = snapshot ? snapshotChain(snapshot) : [];
  const seeds = new Set(geo);
  places.known = places.known.filter(name =>
    !seeds.has(name) || name === places.current || places.visits[name] > 0 || places.landmarks?.includes(name)
  );
  places.personalKnown = true;
  return places;
}

function snapshotChain(snapshot: string) {
  try {
    return parseGeoChain(JSON.parse(snapshot)?.geoChain).names;
  } catch {
    return [];
  }
}

export interface KnownDestination {
  name: string;
  source: string;
  region?: string;
  eventId?: string;
}

export function knownDestinations(ext: GameExtensions, me: string, snapshot?: string | null) {
  const places = personalPlaces(ext, snapshot);
  const list = new Map<string, KnownDestination>();
  function add(raw: string, source: string, eventId?: string) {
    const name = raw.trim();
    if (name && !(name in Object.prototype) && (!list.has(name) || eventId)) {
      list.set(name, { name, source, ...(eventId ? { eventId } : {}) });
    }
  }
  add(places.current, "此地");
  const legacy = ext.exploreMap;
  if (!places.current && legacy?.hereNodeId) {
    const here = legacy.nodes[legacy.hereNodeId]?.name;
    if (here) add(here, "此地");
  }
  for (const name of Object.keys(places.visits)) if (places.visits[name] > 0) add(name, "到过");
  for (const [name, region] of Object.entries(places.fieldRegions ?? {})) {
    add(region, "游历");
    add(name, "探得");
  }
  for (const order of ext.orders ?? []) {
    const inside = order.members.some(member => member.name === me) || !!ext.factions?.some(f => f.name === order.name);
    for (const site of knownSitesForPlayer(order, me, inside)) add(site.name, "据点");
  }
  for (const name of places.landmarks ?? []) add(name, "约定");
  for (const name of places.known) add(name, "舆图");
  for (const clue of ext.worldIntel ?? []) add(intelDestination(clue), "情报");
  const now = clockIndex(normalizeClock(ext.clock));
  for (const word of ext.tidings?.records ?? []) {
    if (word.target?.kind !== "site" || word.actor === me || !actionable(word, me, now)) continue;
    const delivered = arrival(word, me, now);
    if (delivered?.said.includes(word.target.name)) add(word.target.name, "听闻");
  }
  for (const event of normalizeWorldAutoState(ext.worldAutoEvents).events) {
    if (event.knownByPlayer) add(event.place, event.status === "aftermath" ? "余波" : "秘境", event.id);
  }
  // 世界卡父级可用于算路，未知父级不能随子地点展示。
  const parents = Object.fromEntries(Object.entries(places.parents ?? {}).filter(([child, parent]) =>
    list.has(child) && list.has(parent)
  ));
  for (const entry of list.values()) {
    const host = places.fieldRegions?.[entry.name] || parents[entry.name];
    if (host) entry.region = host;
    else {
      const city = workshopCity({ places: { current: entry.name } });
      if (city === entry.name) entry.region = city;
    }
  }
  // 资产只细化已闻地点，不能靠后台批量建点解锁。近邻也必须已知。
  for (const asset of ext.placeAssets ?? []) {
    const entry = list.get(asset.name);
    if (!entry) continue;
    if (entry.source === "舆图") entry.source = PLACE_KIND_LABEL[asset.kind];
    const near = asset.near && list.get(asset.near);
    if (near && !entry.region) entry.region = near.region || near.name;
  }
  return list;
}

export function askingDirections(text: string) {
  return /(?:怎么|如何|怎样)(?:走|去|到|前往)|(?:问路|打听|询问|问问|请问)[^，。！？]{0,20}(?:怎么走|去|前往|方向|路线|去路)/u.test(text);
}

// 世界书只帮助识别玩家提到的完整地名，不能授予通行权。
export function spokenTravel(text: string, known: ReadonlyMap<string, unknown>, world: string[], current = "") {
  if (askingDirections(text)) return "";
  const direct = text.trim().match(/^(?:我)?(?:动身|立即|直接)?(前往|去往|赶往|去|走进|进入|返回|回到|奔赴|赴|到)[「“《\s]*([\p{Script=Han}]{2,40})(?:[」”》\s，。！？、,.!?(（]|$)/u);
  if (direct) {
    const [, verb, name] = direct;
    if (name === current) return "";
    if (known.has(name)) return name;
    const destination = /^(前往|去往|赶往|奔赴)$/.test(verb) || acceptPlaceName(name);
    const onward = [...known.keys()].some(place =>
      name.startsWith(place) && /^(找|拜访|探望|打听|询问|看看|调查|办事|见|等|买|卖|去)/.test(name.slice(place.length))
    );
    if (destination && !onward) return name;
  }
  const hit = detectTravelIntent(text, [...known.keys(), ...world], current);
  if (hit && !known.has(hit)) {
    // 打听、否定或假设中的地名不算动身。
    const prefix = text.slice(0, text.indexOf(hit));
    return /(?:前往|去往|赶往|去|进入|走进|回到|返回|抵达|动身去|奔赴|赴|到|进|往|回)[「“《\s]*$/u.test(prefix) ? hit : "";
  }
  return hit;
}

export function permitsTravel(known: ReadonlyMap<string, unknown>, target?: string, town?: TownTravelRequest) {
  if (target !== undefined) return !town && known.has(target.trim());
  if (town?.kind === "depart") return (town.destination || TOWN_DESTINATION) === TOWN_DESTINATION;
  return !town?.returnTo || known.has(town.returnTo);
}
