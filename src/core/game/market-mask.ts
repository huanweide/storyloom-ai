import {normalizeJustice,setMask} from "./justice";

type RecordLike=Record<string,any>;
import {marketMaskOf} from "./mask-catalog";
export {MASK_PRICE,MASK_CHANNEL} from "./mask-catalog";

export function hasMarketMask(ext:RecordLike,sheets:RecordLike,me:string,who:string) {
  if(!who || !me)return false;
  if(who===me){
    const n=ext.townBag?.面具;
    return Number.isSafeInteger(n) && n>0;
  }
  return !!marketMaskOf(sheets[who]);
}

export function wearingMarketMask(ext:RecordLike,sheets:RecordLike,me:string,who:string) {
  return hasMarketMask(ext,sheets,me,who) && (who===me?ext.justice?.masked===true:sheets[who].marketMask.worn===true);
}

// 战斗统一修改传入的结算快照。实际持有和旁人能否认出是两回事。
export function changeMarketMask(ext:RecordLike,sheets:RecordLike,me:string,who:string,
  op:"wear"|"remove"|"break",round=0){
  if(!who || !me || !["wear","remove","break"].includes(op))throw Error("面具操作无效。");
  const has=hasMarketMask(ext,sheets,me,who);
  if(!has && op!=="remove")throw Error("没有完好的面具，须到黑市巷口购买。");
  if(op==="break" && !wearingMarketMask(ext,sheets,me,who))throw Error("当前未戴面具。");
  if(who===me){
    if(op==="break"){
      const bag={...ext.townBag};
      if(--bag.面具===0)delete bag.面具;
      ext.townBag=bag;
    }
    ext.justice=setMask(normalizeJustice(ext.justice),op==="wear",round);
    if(op==="break")ext.justice.lastNote="面具被击碎，已露出真容。";
    if(op!=="wear" && ext.rainAuction?.masked)ext.rainAuction={...ext.rainAuction,masked:false};
  }else if(has){
    const actor=sheets[who];
    if(op==="break" && actor.marketMask.quantity>1)
      actor.marketMask={...actor.marketMask,quantity:actor.marketMask.quantity-1,worn:false};
    else if(op==="break")delete actor.marketMask;
    else actor.marketMask={...actor.marketMask,worn:op==="wear"};
  }
}
