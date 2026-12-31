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
      // 2026-12-31 二轮：现场的三处地点若正是一处地方的内部层级，归到那处地方名下（地图上「里面」见）
      const host = field.w.title;
      const hostSites = new Set((places.sites?.[host] || []).map((s) => s.name));
      for (const [i, p] of field.w.places.entries()) {
        if (!knowsFieldSite(field, i)) continue;
        regions[p.name] = area.key;
        const parent = hostSites.has(p.name) && host !== p.name ? host : area.key;
        if (parent !== p.name && !parents[p.name]) parents[p.name] = parent;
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
    let site = field.w.places.findIndex(p => p.name === name);
    // 2026-12-31 二轮：从地图「进入」一处地方时，这处现场的三处地点就是它的内部三层，
    // 现场标题才是那处地方的名字——按标题也要认得出「已经来过」，不能当成新地方重开一场。
    if (site < 0 && field.w.title === name) {
      site = /^p[012]$/.test(field.site) ? Number(field.site.slice(1)) : 0;
    }
    if (site < 0) continue;
    if (!advance && area.active === index && field.site === "p" + site) return area;
    area.active = index;
    if (site === 1) field.nearbyKnown = true;
    if (site === 2) field.discovered = true;
    arrive(field, c, "p" + site, advance);
    return area;
  }
}
