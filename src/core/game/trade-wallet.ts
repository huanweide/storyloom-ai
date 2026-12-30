import { normalizeEconomy, applyMoneyChanges } from "./economy";
import { balance, transferBalance } from "./workshop-market";
import { isSelfOwner } from "./trade-bag";
import { syncWalletToCurrencyItem } from "./unified-inventory";
import type { CraftContext } from "./workshop";
export function purse(c:CraftContext,n:string){
  const wallet=normalizeEconomy(c.ext.economy).wallet;
  if(n===c.me)return wallet.amount;
  if(isSelfOwner(n,[c.me]))return null;
  return balance(c,n,wallet.currency);
}
export function setPurse(c:CraftContext,n:string,value:number,reason:string){
  if(!Number.isSafeInteger(value)||value<0)throw Error("钱袋不对，没成交。");
  const e=normalizeEconomy(c.ext.economy),cur=e.wallet.currency;
  if(n!==c.me){transferBalance(c,n,cur,value);return}
  const used=applyMoneyChanges(e.wallet,[{who:"主角",delta:value-e.wallet.amount,reason}]);
  if(used.rejected.length||used.next.amount!==value)throw Error("这笔钱没付清。");
  const rows=c.items.map(i=>{
    if(i.name!==cur||!isSelfOwner(i.owner,[c.me]))return i;
    if(i.craft||i.hidden||i.bound||i.equipped||i.manorTitle||["quest","equipment"].includes(i.category))throw Error("钱袋记录有出入。");
    return {...i,owner:c.me};
  });
  c.ext.economy={...e,wallet:used.next};
  c.items=syncWalletToCurrencyItem(rows,n,cur,value,c.round);
  if(c.sheets[n]?.money!=null)c.sheets[n].money=value;
  if(c.sheets[n]?.spiritStones!=null)c.sheets[n].spiritStones=value;
}
export function pay(c:CraftContext,from:string,to:string,cost:number,reason:string){
  const cash=purse(c,from),received=purse(c,to);
  if(from===to||cash===null||received===null||!Number.isSafeInteger(cost)||cost<=0||
    cash<cost||!Number.isSafeInteger(received+cost))throw Error("这笔钱凑不齐。");
  // 先写玩家，再写已核对的钱袋。路由在同一笔事务下保存三份状态。
  if(to===c.me){setPurse(c,to,received+cost,reason);setPurse(c,from,cash-cost,reason)}
  else {setPurse(c,from,cash-cost,reason);setPurse(c,to,received+cost,reason)}
}
