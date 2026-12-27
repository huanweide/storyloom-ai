import {lowerClear,trainingAccess} from "./doll-equipment";
import {pinkLayersFromAttire,type DollAttireLike} from "./pink-layers";
type Look=Parameters<typeof trainingAccess>[0];
export function pairMotion(id:string){
  switch(id){
    case "handjob":case "edge_stroke": return "hand";
    case "footjob":return "foot";
    case "vaginal":case "voluntary_sex":case "cowgirl":return "vagina";
    case "anal":return "anus";
    default:return "none";
  }
}
export function pairBlock(id:string,female:Look,male?:DollAttireLike|null){
  const kind=pairMotion(id);
  if(kind==="none")return null;
  if(kind==="foot"&&pinkLayersFromAttire(female).shoes)return "请先在女方衣柜脱鞋。";
  if(!lowerClear(male))return "请先在男方衣柜调整下装和贴身下装。";
  return trainingAccess(female,id);
}
export function nextSegment(id:string,stage:string){
  switch(pairMotion(id)){
    case "foot":case "hand":return true;
    case "vagina":case "anus":return stage==="loop";
    default:return false;
  }
}
