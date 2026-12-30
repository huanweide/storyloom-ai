import {canRehearse,sexOf,type Sheet3D} from "./yunxi";
import {lowerClear} from "./doll-equipment";
import {adjustRepute,type ReputeBook} from "./reputation";
import {appendEvent,type NpcEvent} from "./world-memory";

export const personalMoves = {
  shy_undress:"整衣", brothel_dance:"扇舞", brothel_qin:"抚琴", self_masturbation:"自慰",
};
export type PersonalMove = keyof typeof personalMoves;
export type PersonalState = {
  solo:number; title:string; last:string; round:number;
  receipts:{id:string; line:string; change:number}[];
};
export function personalBlock(actor:Sheet3D,action:PersonalMove,present:boolean,allowed:boolean){
  if(!present) return "此人不在眼前。";
  if(!allowed || !canRehearse(actor) || !sexOf(actor)) return "此刻不便。";
  if(action==="self_masturbation" && !lowerClear(actor.attire)){
    const pieces=["bottom","underwear"].map(slot=>actor.attire?.worn?.[slot])
      .filter(piece=>piece?.name && piece.state!=="off" && piece.state!=="half");
    return "请先褪下"+(pieces.map(p=>p?.name).join("、")||"下装")+"。";
  }
  return "";
}

type Context={
  player:string; name:string; gender:"male"|"female"; action:PersonalMove;
  id:string; place:string; publicPlace:boolean; round:number; present:string[];
  repute?:ReputeBook; events?:NpcEvent[]; state?:PersonalState;
};
export function personalAction(input:Context){
  const {id,player,name,action,round,gender,place}=input;
  const previous=input.state?.receipts?.find(receipt=>receipt.id===id);
  const witnesses=[...new Set(input.present)].filter(person=>person!==name);
  const intimate=action==="self_masturbation";
  const seen=input.publicPlace && witnesses.length>0;
  const solo=(input.state?.solo??0)+Number(intimate);
  const title=solo>=3 ? (gender==="male"?"撸管仙人":"抚玉仙子") : "";
  const label=personalMoves[action];
  const line=name+"在"+place+label+"。"+(witnesses.length?witnesses.join("、")+"亲眼看见了。":"");
  const update=adjustRepute(input.repute,{name,round,fame:intimate&&seen&&!previous?-2:0});
  const receipt=previous??{id,line,change:update.changes[0]?.delta??0};
  const state=previous && input.state ? input.state : {
    solo,title,last:label,round,receipts:[receipt,...input.state?.receipts??[]].slice(0,64),
  };
  const events=previous?input.events??[]:appendEvent(input.events,{
    action:"personal",source:"panel",target:name,turnId:null,kind:seen?"witness":"deed",who:[name],round,line,
    knownBy:[...new Set([player,name,...witnesses])],weight:intimate?"notable":"minor",
    seed:id.split("").reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0),
  });
  return {duplicate:!!previous,receipt,state,events,repute:update.book};
}
