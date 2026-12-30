import type { GameItem } from "./types";

// 行商、拍卖、赠送与失物共用同一种单件身份，整件保留原号，拆出部分另编号。
export function validTradeLot(items:GameItem[], item:GameItem) {
  return !item.tradeLot || /^(lot|auction):[1-9]\d*$/.test(item.tradeLot) &&
    !items.some(other=>other!==item && other.tradeLot===item.tradeLot);
}

export function splitTradeUnit<T extends GameItem>(items:GameItem[],item:T,kind:"lot"|"auction",serial:number):T {
  const legacy=item as T & {qty?:number;count?:number};
  const amount=Number(item.quantity ?? legacy.qty ?? legacy.count ?? 1);
  if (!items.includes(item) || !Number.isSafeInteger(amount) || amount<1 || !validTradeLot(items,item))
    throw Error("这件货已换了地方。");
  const single=!!item.craft || "sceneKey" in item || "cityRelic" in item;
  if (single && amount!==1) throw Error("独件物品不能拆分。");
  const row=amount===1 ? legacy : {...legacy};
  if(!single && (!row.tradeLot || amount>1)) {
    if(!Number.isSafeInteger(serial) || serial<1) throw Error("货号有误。");
    const taken=new Set(items.map(other=>other.tradeLot));
    while(taken.has(kind+":"+serial)){
      if(!Number.isSafeInteger(++serial)) throw Error("货号已满。");
    }
    row.tradeLot=kind+":"+serial;
  }
  const set=(r:typeof legacy,n:number)=>{
    r.quantity=n;
    if("qty" in r) r.qty=n;
    if("count" in r) r.count=n;
  };
  set(row,1);
  if (row!==item) { set(legacy,amount-1); items.push(row); }
  return row;
}

