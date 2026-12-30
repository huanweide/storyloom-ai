import type { AdoptedItem } from "./types";

// 新书确认前统一角色身份。世界设定沿用原注入方式和深度。
export function novelCards(items: AdoptedItem[], lead: string): AdoptedItem[] {
  return items.map(item => {
    if (item.kind !== "character") return item;
    const name = item.name?.trim() || item.title.trim();
    const role = name === lead.trim() ? "protagonist" : item.role === "protagonist" ? "supporting" : item.role;
    return { ...item, name, role, injectMode: undefined };
  });
}
