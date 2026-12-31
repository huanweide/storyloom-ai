import { waitingView } from "./field-wait";
import { BROTHEL_NAME } from "./brothel";
import { knownDestinations } from "./travel-knowledge";
import { visitActors } from "./field-life";
import { start, view, act, arrive, knowsFieldSite, tickAway, type Context, type Field, type PlaceDraft } from "./field-story";
import { workshopCity } from "./workshop-site";
export { divideSites } from "./field-sites";
type Area = { key: string; fields: Field[]; active: number; order: string[] };
export type Book = { rev: number; areas: Area[] };
export const region = (c: Context) => workshopCity(c.ext);
export const local = (b: Book, c: Context) => b.areas.find((x) => x.key === region(c));
const names = (s: Field) => [...s.w.people, ...s.w.things, ...s.w.places].map((x) => x.name);
export const used = (b: Book) => b.areas.flatMap((a) => a.fields.flatMap(names));
export function addField(b: Book, c: Context, raw: string, id: string, destination?: string, sites?: PlaceDraft[]) {
  const s = start(raw, c, id, destination, sites);
  const taken = new Set(used(b));
  if ([...s.w.places, ...s.w.things].some((x) => taken.has(x.name)))
    throw Error("已有同名人物、物品或地点，请换个去处。");
  return installField(b,c,s);
}
export function installField(b:Book,c:Context,s:Field) {
  let a = local(b, c);
  if (!a) {
    a = { key: region(c), fields: [], active: 0, order: [] };
    b.areas.push(a);
  }
  a.active = a.fields.push(s) - 1;
  arrive(s, c, "p0", false);
  remember(a);
  return a;
}
// 旧档 order 含自动生成的邻点，只保留它的排序作用。开场点是每次建场实际到达的位置。
function visibleIds(a: Area, c?: Context) {
  const known = c && knownDestinations(c.ext, c.me, c.snapshot);
  const ids = new Set<string>();
  for (const [i, field] of a.fields.entries()) {
    const visited = new Set([field.site, ...field.log.map(entry => entry.site)]);
    for (const [j, place] of field.w.places.entries()) {
      if (knowsFieldSite(field, j) || known?.has(place.name)) {
        ids.add("s" + i + "p" + j);
      }
    }
    if (visited.has("hall") || visited.has("loft") || c?.ext.brothel?.entered || known?.has(BROTHEL_NAME)) {
      ids.add("hall");
    }
    if (visited.has("loft")) ids.add("loft");
  }
  return ids;
}

export function remember(a: Area) {
  const seen = new Set(a.order);
  for (const id of visibleIds(a)) if (!seen.has(id)) a.order.push(id);
}

export function project(b: Book, c: Context) {
  const a = local(b, c);
  if (!a) return null;
  const f = a.fields[a.active],
    v = view(f, c);
  const visible = visibleIds(a, c);
  const sites = [];
  // 2026-12-31 二轮：脚下这一场（当前现场）的地方排最前，同地区别处的排后面——
  // 从地图走进来时，「本地」先看到的就是这一处的三层（外层/中层/深层），不被旧现场的层挤掉。
  const ordered = [...new Set([...a.order, ...visible])].filter((id) => visible.has(id));
  const herePrefix = "s" + a.active + "p";
  ordered.sort((x, y) => Number(y.startsWith(herePrefix)) - Number(x.startsWith(herePrefix)));
  for (const id of ordered) {
    if (id === "hall" || id === "loft") {
      const room = v.sites.find(x => x.id === id);
      if (room) sites.push(room);
      continue;
    }
    const [i, j] = id.slice(1).split("p").map(Number);
    const { art, name, gate, purpose, tier } = a.fields[i].w.places[j];
    // 2026-12-31 二轮：层级信息跟着站点走（这一层什么门槛、能做什么），现场面板要显示
    sites.push({
      id,
      name,
      art,
      ...(gate ? { gate } : {}),
      ...(purpose ? { purpose } : {}),
      ...(tier ? { tier } : {}),
    });
  }
  const notes = new Set(a.fields.flatMap((f) => f.notes));
  const intel = (c.ext.worldIntel || [])
    .filter((x) => notes.has(x.id))
    .map(({ source, claim, destination }) => ({ source, claim, destination }))
    .reverse();
  const { actors, ...waiting } = waitingView(f,c);
  return {
    ...v,
    ...waiting,
    actorList: [
      ...actors,
      ...v.actorList,
      ...visitActors(b, c, { city: a.key, field: f.id, at: Number(f.site.slice(1)) }),
    ],
    sites,
    intel,
    rev: b.rev,
    region: a.key,
    site: f.site.startsWith("p") ? "s" + a.active + f.site : f.site,
  };
}
export type DistrictView = NonNullable<ReturnType<typeof project>>;
export function travel(a: Area, c: Context, op: string, target?: string) {
  const f = a.fields[a.active];
  const dest = /^s(\d+)(p[012])$/.exec(op);
  if (!dest) {
    if (/^p\d/.test(op) || ((op === "hall" || op === "loft") && !visibleIds(a, c).has(op))) {
      throw Error("不知去路。");
    }
    act(f, c, op, target);
  } else {
    const i = Number(dest[1]);
    if (!visibleIds(a, c).has(op)) throw Error("不知去路。");
    if (dest[2] === "p2") a.fields[i].discovered = true;
    if (dest[2] === "p1") a.fields[i].nearbyKnown = true;
    if (i === a.active) act(f, c, dest[2]);
    else {
      arrive(a.fields[i], c, dest[2], true);
      a.active = i;
    }
  }
  remember(a);
}
export function advanceOthers(a: Area, c: Context) {
  a.fields.forEach((s, i) => {
    if (i !== a.active) tickAway(s, c);
  });
}
