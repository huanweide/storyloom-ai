import type { KnownDestination } from "./travel-knowledge";

const sections = ["事件", "到过", "探得", "线索", "舆图"] as const;
type Label = (typeof sections)[number];
export type DestinationGroup = { label: Label; rows: KnownDestination[] };

function category(d: KnownDestination): Label {
  if (d.eventId || d.source === "余波") return "事件";
  if (d.source === "到过" || d.source === "游历") return "到过";
  if (d.source === "探得" || d.source === "据点") return "探得";
  if (["听闻", "情报", "约定"].includes(d.source)) return "线索";
  return "舆图";
}

/** 只分组已解锁的目的地，不从区域名反推新地名，也不改写导航参数。 */
export function groupDestinations(list: readonly KnownDestination[], hidden: ReadonlySet<string> = new Set()) {
  const unique = new Map<string, KnownDestination>();
  let here: KnownDestination | undefined;
  for (const entry of list) {
    const name = typeof entry?.name === "string" ? entry.name.trim() : "";
    if (!name || hidden.has(name) || /^(?:未知(?:地点)?|未详|无|未命名(?:地点|区域)?|不详|null|undefined|[-—?？]+)$/i.test(name)) continue;
    const row = { ...entry, name };
    if (row.source === "此地") {
      here ??= row;
      unique.delete(name);
      continue;
    }
    if (name === here?.name) continue;
    const old = unique.get(name);
    if (!old || (row.eventId && !old.eventId) || sections.indexOf(category(row)) < sections.indexOf(category(old))) {
      unique.set(name, row);
    }
  }
  const groups: DestinationGroup[] = sections.map(label => ({
    label, rows: Array.from(unique.values()).filter(row => category(row) === label),
  })).filter(group => group.rows.length > 0);
  return { here, groups, count: unique.size };
}

export function searchDestinations(groups: DestinationGroup[], query: string) {
  const q = query.trim().toLocaleLowerCase();
  return groups.flatMap(g => g.rows.filter(row =>
    row.name.toLocaleLowerCase().includes(q) || row.region?.toLocaleLowerCase().includes(q)));
}
