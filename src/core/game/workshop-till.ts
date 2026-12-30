import { normalizeEconomy } from "./economy";
import { streetAlive } from "./town-residents";
import { isSelfOwner } from "./trade-bag";
import { balance, transferBalance } from "./workshop-market";
import type { CraftContext } from "./workshop";

// 地点、行程与交付日由交易入口判定。收款只认原掌柜，不替旧单另找收款人。
function till(c:CraftContext,keeper:string) {
  if (!Object.hasOwn(c.sheets,keeper) || isSelfOwner(keeper,[c.me]) || keeper!==keeper.trim()) return null;
  const s=c.sheets[keeper];
  if (!streetAlive(s) || typeof s!=="object" || s.isSelf || s.isPlayer || s.status?.dead ||
      s.status?.alive===false || s.status?.imprisoned) return null;
  const currency=normalizeEconomy(c.ext.economy).wallet.currency;
  // 行囊合并按去空格后的物主名，市集读账按原名。两者不一致时不得覆盖原行。
  if (c.items.some(i=>i.name===currency && String(i.owner??"").trim()===keeper &&
      (i.owner!==keeper || i.equipped || i.manorTitle || i.category==="equipment" || i.category==="quest"))) return null;
  const amount=balance(c,keeper,currency);
  return amount===null ? null : {currency,amount};
}

/** 查看钱袋不建账，主币缺行的旧存档按市集同一规则读取角色卡。 */
export function tillBalance(c:CraftContext,keeper:string):number {
  return till(c,keeper)?.amount??0;
}

/** 只记掌柜实收。寄存的工钱在交货时入账，退款不经过掌柜。 */
export function settleTill(c:CraftContext,keeper:string,delta:number):void {
  if (!Number.isSafeInteger(delta)) throw Error("掌柜收付款金额无效");
  if (!delta) return;
  const current=till(c,keeper);
  if (!current) throw Error("掌柜不在或钱袋记录异常，无法结账");
  const next=current.amount+delta;
  if (next<0) throw Error("掌柜钱袋不足，只余 "+current.amount+" "+current.currency);
  if (!Number.isSafeInteger(next)) throw Error("掌柜钱袋余额超出可结算范围");
  transferBalance(c,keeper,current.currency,next);
}
