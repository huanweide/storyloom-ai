import { visitActors } from "./field-life";
import { start, view, act, arrive, tickAway, type Context, type Field } from "./field-story";
import { workshopCity } from "./workshop-site";
export { divideSites } from "./field-sites";
type Area = { key: string; fields: Field[]; active: number; order: string[] };
export type Book = { rev: number; areas: Area[] };
export const region = (c: Context) => workshopCity(c.ext);
export const local = (b: Book, c: Context) => b.areas.find((x) => x.key === region(c));
const names = (s: Field) => [...s.w.people, ...s.w.things, ...s.w.places].map((x) => x.name);
export const used = (b: Book) => b.areas.flatMap((a) => a.fields.flatMap(names));
export function addField(b: Book, c: Context, raw: string, id: string) {
  const s = start(raw, c, id);
  const taken = new Set(used(b));
  if ([...s.w.places, ...s.w.things].some((x) => taken.has(x.name)))
    throw Error("已有同名人物、物品或地点，请换个去处。");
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
// 只登记已发现的地点。之后发现的秘境排在末尾，不挤走原有去向。
export function remember(a: Area) {
  const seen = new Set(a.order);
  for (const [i, f] of a.fields.entries()) {
    for (let k = 0; k < (f.discovered ? 3 : 2); k++) {
      const id = "s" + i + "p" + k;
      if (!seen.has(id)) a.order.push(id);
    }
    if (i === 0 && !seen.has("hall")) a.order.push("hall");
  }
}
export function project(b: Book, c: Context) {
  const a = local(b, c);
  if (!a) return null;
  const f = a.fields[a.active],
    v = view(f, c);
  const sites = a.order.map((id) => {
    if (id === "hall") return v.sites.find((x) => x.id === "hall")!;
    const [i, j] = id.slice(1).split("p").map(Number);
    const { art, name } = a.fields[i].w.places[j];
    return { id, name, art };
  });
  const loft = v.sites.find((x) => x.id === "loft");
  if (loft) sites.push(loft);
  const notes = new Set(a.fields.flatMap((f) => f.notes));
  const intel = (c.ext.worldIntel || [])
    .filter((x) => notes.has(x.id))
    .map(({ source, claim, destination }) => ({ source, claim, destination }))
    .reverse();
  return {
    ...v,
    actorList: [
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
    if (/^p\d/.test(op)) throw Error("不知去路。");
    act(f, c, op, target);
  } else {
    const i = Number(dest[1]);
    if (!a.order.includes(op)) throw Error("不知去路。");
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
