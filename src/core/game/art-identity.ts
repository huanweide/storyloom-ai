import {effectOf,shortArt,visualFor,type ArtTone} from "./study-loadout";
import {isMovementArt,utilityArt,type Signature} from "./battle-signature";
import {categoryOf,schools} from "./study-catalog";
export type ArtPurpose="近战"|"远攻"|"暗器"|"身法"|"护体"|"内功"|"技艺";
export type Motif="palm"|"blade"|"ray"|"darts"|"step"|"ward"|"lotus"|"scroll"|"hammer"|"fan"|"moon";
export function artIdentity(raw:string,signature?:Signature) {
  const base=shortArt(signature?.art||raw||"直拳");
  const e=effectOf(base);
  const school=categoryOf(base);
  const visual=visualFor(base,"hit",undefined,()=>0);
  const purpose:ArtPurpose=e.passive?(/护|金钟|铁布|罡|罩|甲/.test(base)?"护体":"内功"):isMovementArt(base)?"身法":
    utilityArt.test(base)||(!e.force&&school!=="martial")?"技艺":visual==="ranged"?"远攻":visual==="hidden"?"暗器":"近战";
  const tone:ArtTone=signature?.tone||e.tone;
  const motif:Motif=purpose==="身法"?"step":purpose==="护体"?"ward":purpose==="内功"?"lotus":
    purpose==="技艺"?(school==="craft"?"hammer":school==="sensual"?"fan":school==="shadow"?"moon":"scroll"):
    purpose==="暗器"?"darts":purpose==="远攻"?"ray":/剑|刀|枪|戟|斩|棍/.test(base)?"blade":"palm";
  const use=purpose==="技艺"?schools[school]:purpose;
  return {base,purpose,motif,tone,use,tag:signature?signature.form:use};
}
