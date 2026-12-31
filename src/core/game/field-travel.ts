import { local, region, type Book } from "./field-district";
import { arrive, knowsFieldSite, type Context } from "./field-story";
import { cleanPlaceName, travelTo } from "./place-ledger";
import { buildPlaceTree } from "./place-tree";
import { advanceJourney } from "./scene-coherence";
import { estimateTravel } from "./travel";
import { knownDestinations, personalPlaces } from "./travel-knowledge";
import { workshopCity } from "./workshop-site";

// 场景档的顺序含旧版默认邻点。只把确实到过或已发现的位置带回大地图。
export function collectFieldPlaces(book: Book, c: Context) {
  if (!book.areas.length) return;
  const places = personalPlaces(c.ext, c.snapshot);
  const regions = { ...places.fieldRegions };
  const parents = { ...places.parents };
  // 2026-12-31：游历里走到的地点，回地图时不只是一个名字——
  // 来源（field）、三态里的「见过」（seen）、第一眼的那句画面（states）一起落账。
  const sources = { ...places.sources };
  const seen = { ...places.seen };
  const states = { ...places.states };
  const stamp = c.round > 0 ? c.round : 1;
  for (const area of book.areas) {
    for (const field of area.fields) {
      for (const [i, p] of field.w.places.entries()) {
        if (!knowsFieldSite(field, i)) continue;
        regions[p.name] = area.key;
        if (area.key !== p.name && !parents[p.name]) parents[p.name] = area.key;
        if (!sources[p.name]) sources[p.name] = "field";
        if (!seen[p.name]) seen[p.name] = stamp;
        const intro = String(p.intro || "").trim().slice(0, 120);
        if (!states[p.name] && intro) states[p.name] = { brief: intro, round: stamp };
      }
    }
  }
  c.ext.places = { ...places, fieldRegions: regions, parents, sources, seen, states };
}

export function setFieldLocation(c: Context, name: string) {
  const places = personalPlaces(c.ext, c.snapshot);
  if (!name || cleanPlaceName(name) !== name) throw Error("地名不完整，无法落脚。");
  if (name !== places.current) {
    // 目的地已经过完整地名校验，避免简称被旧账中同尾词的长名替换。
    places.known = [name, ...places.known.filter(n => n !== name)];
    c.ext.places = travelTo(places, name, c.round).next;
  }
  for (const who of [c.me, ...(c.ext.partyMembers ?? [])]) {
    const card = c.sheets[who] as { dead?: boolean; location?: string; status?: { location?: string } } | undefined;
    if (!card || card.dead) continue;
    const at = card.status?.location || card.location;
    if (who !== c.me && (!at || at !== places.current)) continue;
    card.location = name;
    card.status = { ...card.status, location: name };
  }
}

export function beginFieldLeg(c: Context, session: string, name: string, action: string) {
  const places = personalPlaces(c.ext, c.snapshot);
  const known = knownDestinations(c.ext, c.me, c.snapshot);
  const destination = known.get(name);
  if (!destination) throw Error("无此去路，须先打听");
  const here = region(c);
  // 未标上级的普通野外去处沿用当前地区。跨城、带门关的目的地沿用地图分段。
  const parents = { ...places.parents };
  const host = destination.region || here;
  if (!parents[name] && name !== host) parents[name] = host;
  const tree = buildPlaceTree([...known.keys()], parents);
  const estimate = estimateTravel(tree, places.current, name);
  const existing = c.ext.journey;
  const targetRegion = workshopCity({ ...c.ext, places: { current: name, parents } });
  const depart = existing || (places.current && (targetRegion !== here || estimate.entry || estimate.far));
  const trip = depart ? advanceJourney({
    estimate, existing: existing ?? null, round: c.round, seed: session, action,
  }) : null;
  if (existing?.interruption && trip?.nextJourney?.legIndex === existing.legIndex && !trip.arrived) {
    throw Error(existing.interruption);
  }
  if (c.ext.townVisit) {
    const town = c.ext.townVisit;
    c.ext.townVisit = { ...town, venue: "market", room: "", zone: "", revision: town.revision + 1 };
  }
  if (trip?.nextJourney) {
    c.ext.journey = trip.nextJourney;
    if (trip.waypoint) setFieldLocation(c, trip.waypoint);
    return false;
  }
  delete c.ext.journey;
  c.ext.places = { ...places, parents };
  setFieldLocation(c, name);
  return true;
}

export function returnToField(book: Book, c: Context, name: string, advance = true) {
  const area = local(book, c);
  if (!area) return;
  for (const [index, field] of area.fields.entries()) {
    const site = field.w.places.findIndex(p => p.name === name);
    if (site < 0) continue;
    if (!advance && area.active === index && field.site === "p" + site) return area;
    area.active = index;
    if (site === 1) field.nearbyKnown = true;
    if (site === 2) field.discovered = true;
    arrive(field, c, "p" + site, advance);
    return area;
  }
}
