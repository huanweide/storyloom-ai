import { isLocalPlayerItem } from "./reconcile";
import type { GameActionInput } from "./types";

type PackEntry = { captiveId?: string; name: string; owner?: string; quantity: number; equipped?: boolean; category?: string; bound?: string };

export function packVerb(item: Pick<PackEntry, "category" | "equipped" | "captiveId">) {
  if(item.captiveId)return "传音";
  return item.category === "equipment" ? item.equipped ? "卸下" : "装备" : "使用";
}

// 客户端只能请求使用或丢弃。实际扣减和装备状态以当前存档为准。
export function resolvePackOperation(items: PackEntry[], me: string | undefined | null, op: GameActionInput["worldOp"]) {
  if (!op) return;
  const item = items.find(i => i.name === op.item && i.quantity > 0 && isLocalPlayerItem(i, me)
    && (!op.owner || (i.owner || "主角") === op.owner));
  if (!item || (op.kind !== "use" && op.kind !== "discard")) throw new Error("行囊中找不到可操作的这件物品。");
  if (item.captiveId) throw new Error("请从在押人物卡与此人交谈。");
  if ("craft" in item && item.craft) throw new Error("请在人物卡或双坊选中这件实物，再穿戴或转手。");
  if (op.kind === "discard" && (item.bound || item.category === "currency")) throw new Error("绑定物与钱币不能直接丢弃。");
  const operation = op.kind === "discard" ? "discard" : item.category === "consumable" ? "consume"
    : item.category === "equipment" ? item.equipped ? "unequip" : "equip" : "use";
  return { name: item.name, owner: item.owner || "主角", operation, quantity: 1,
    verb: op.kind === "discard" ? "丢掉" : packVerb(item),
    spends: operation === "discard" || operation === "consume" } as const;
}
export type PackOperation = ReturnType<typeof resolvePackOperation>;

