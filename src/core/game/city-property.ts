import type { GameItem } from "./types";
import { syncWalletToCurrencyItem } from "./unified-inventory";

type Title = { id: string; owner: string; day: number };
export const manorScroll = "裴宅地契";
// 宅务决定产权。地契随同钱包、城镇进度一起写回，不能靠口述增发或易主。
export function townPossessions(
  raw: unknown[],
  me: string,
  round: number,
  deed?: Title,
  wallet?: { amount: number; currency: string },
) {
  const before = raw as GameItem[];
  const items = wallet
    ? syncWalletToCurrencyItem(
        before,
        me,
        wallet.currency,
        wallet.amount,
        round,
      )
    : before;
  const registered = (i: GameItem) =>
    !!i.manorTitle ||
    (i.name === manorScroll &&
      !!deed &&
      i.owner === deed.owner &&
      i.category === "quest");
  const found = items.filter(registered);
  if (!deed && found.length === 0) return items;
  const keep = items.filter((i) => !registered(i));
  if (!deed) return keep;
  const old =
    found.find((i) => i.manorTitle === deed.id) ||
    found.find((i) => !i.manorTitle);
  if (
    old &&
    old.manorTitle === deed.id &&
    old.owner === deed.owner &&
    old.quantity === 1 &&
    found.length === 1
  )
    return items;
  const moved = old?.owner && old.owner !== deed.owner;
  return [
    ...keep,
    {
      name: manorScroll,
      category: "quest",
      manorTitle: deed.id,
      quantity: 1,
      owner: deed.owner,
      acquiredRound: round,
      source: "裴宅 · 第" + deed.day + "日立契",
      bound: "须在裴宅办理过户",
      description:
        "裴宅的产权凭据，现归" + deed.owner + "。赠宅后随新主人保管。",
      ...(moved ? { from: old?.owner, fromRound: round } : {}),
    } satisfies GameItem,
  ];
}
