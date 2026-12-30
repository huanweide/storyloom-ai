import type { Book } from "./field-district";
import type { Field } from "./field-story";
import { workshopCity } from "./workshop-site";
import type { GameItem } from "./types";

type LinkedItem = GameItem & { sceneKey?: string };
const linked = (item: LinkedItem) => !item.craft && typeof item.sceneKey === "string" && !!item.sceneKey;

/** 只用于下发。不能把返回数组当作持久化底账。旧档没有目击记录时，只采用可核实的现场与持有证据。 */
export function visibleFieldItems<T extends LinkedItem>(
  items: T[],
  me: string,
  book: Book | null,
  area?: string,
): T[] {
  const index = new Map<string, { field: Field; j: number; present: boolean }>();
  for (const a of book?.areas ?? [])
    a.fields.forEach((field, i) => {
      field.objects.forEach((_, j) =>
        index.set(field.id + "." + j, {
          field,
          j,
          present: (!area || a.key === area) && i === a.active && field.site === "p" + field.objects[j].at,
        }),
      );
    });
  return items.flatMap((item) => {
    if (item.residentId && item.owner === item.residentId) return [];
    if (!linked(item)) return [item];
    const found = index.get(item.sceneKey!);
    const mine = !item.owner || item.owner === me || item.owner === "主角";
    if (!found && !mine) return [];
    const f = found?.field;
    const o = found && found.field.objects[found.j];
    const seen = found?.field.witnessed?.[found.j];
    const local = found?.present && o?.owner === item.owner && !o?.lost;
    if (
      !mine &&
      (!o || o.hidden || item.hidden || o.lost || (!local && (!seen || seen.owner !== item.owner)))
    )
      return [];
    // 得到实物、看见持有人和知道原产地是三件事。未证实的来路和上家不出现在物品卡。
    const origin = f?.w.places.findIndex((p) => p.name === item.source) ?? -1;
    const reveal = origin >= 0 && (origin !== 2 || f?.discovered);
    const copy = { ...item };
    if (!reveal) copy.source = "";
    if (!mine && f && item.owner?.startsWith("field:")) {
      const i = f.actors.findIndex((a, k) => (a.life?.id ?? "field:" + f.id + ":n" + k) === item.owner);
      if (i < 0) return [];
      // 已见过的物名可在物品索引出现。实物说明和数值留在底账，亲历与口述由现场卡另取。
      return [
        {
          name: item.name,
          owner: "游历 · " + f.w.people[i].name,
          source: copy.source,
          quantity: 1,
          category: "other",
          acquiredRound: 0,
        } as T,
      ];
    }
    if (copy.from && !mine && copy.from !== me) delete copy.from;
    return [copy];
  });
}

/** 读取同一会话的私有目击记录；普通物品请求不会访问游历表。 */
export async function playerItems<T extends LinkedItem>(sessionId: string, items: T[]): Promise<T[]> {
  if (!items.some((item) => linked(item) || item.residentId)) return items;
  const { prisma } = await import("@/lib/prisma");
  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: { extensions: true, saga: { select: { playAsName: true } } },
  });
  const me = session?.saga?.playAsName || "主角";
  const area = workshopCity((session?.extensions ?? {}) as Parameters<typeof workshopCity>[0]);
  const table = await prisma.$queryRaw<
    { name: string }[]
  >`SELECT name FROM sqlite_master WHERE type='table' AND name='FieldStory'`;
  if (!table.length) return visibleFieldItems(items, me, null);
  const [saved] = await prisma.$queryRaw<
    { content: string }[]
  >`SELECT content FROM FieldStory WHERE sessionId=${sessionId}`;
  return visibleFieldItems(items, me, saved ? JSON.parse(saved.content) : null, area);
}
