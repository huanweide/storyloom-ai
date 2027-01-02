export const MASK_PRICE=16;
export type MarketMask={source:"黑市";paid:number;worn:boolean;round:number;quantity?:number};
export function marketMaskOf(card:unknown):MarketMask|undefined{
  const item=(card as {marketMask?:MarketMask}|undefined)?.marketMask;
  return item?.source==="黑市" && item.paid===MASK_PRICE && Number.isSafeInteger(item.round) && item.round>=0 && (item.quantity===undefined || Number.isSafeInteger(item.quantity) && item.quantity>0)?item:undefined;
}
export const MASK_OFFER_LABEL="买一张覆面面具";
export const MASK_CHANNEL="黑市巷口出售覆面面具，这条门路人人知道。知道门路不代表买过，不知道其他人是否去过。只有确实买下且戴着，才能以面具遮脸。摘下或被扯下仍可再戴，击碎后只剩备用品可用。";
