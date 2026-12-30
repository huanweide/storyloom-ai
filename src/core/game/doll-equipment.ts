import type { DollAttireLike } from "./pink-layers";

type GearState=DollAttireLike & {insertables?: ReadonlyArray<{name:string;where:string}>};
const layers=["armor","outer","top","bottom","intimate","underwear","shoes","hosiery"];

// 旧空档与模型一致，按穿好处理。各层分别检查，不能用最松的一层替代另一层。
export function lowerClear(a?:DollAttireLike|null):boolean {
  if(!a || !layers.some(k=>a.worn?.[k]?.name || a.off?.[k])) return false;
  return ["bottom","underwear"].every(k=>{
    const piece=a.worn?.[k];
    return !piece?.name || piece.state==="half" || piece.state==="off";
  });
}

export function insertionBlock(a:GearState|null|undefined,where:string,advance=false):string|null {
  if(where!=="mouth" && !lowerClear(a)) return "请先将下装和贴身下装都调至半脱或脱下。";
  if(a?.insertables?.some(i=>i.where===where && !(advance && /珠|bead/i.test(i.name))))
    return "该位置已有器具，请先取出。";
  return null;
}

const rear=new Set(["insert_plug","insert_beads","bead_push","anal","anal_fisting","rape_anal","prostate_massage"]);
const front=new Set(["insert_dildo","vaginal","rape","voluntary_sex","cowgirl"]);
export function trainingAccess(a:GearState|null|undefined,id:string):string|null {
  if(rear.has(id)) return insertionBlock(a,"rear",id==="bead_push"||id==="insert_beads");
  if(front.has(id)) return insertionBlock(a,"front");
  return null;
}
