import type {Object3D,Intersection,SkinnedMesh} from "three";
import type {SleepActorSlot} from "@/core/game/sleep-scene";
import {sleepAppearance} from "@/core/game/sleep-appearance";

export type SleepPick={name:string;part:"person"|"head"|"hand"|"foot"|"torso"|"clothes"|"bed"|"chest"|"table";slot?:string};
export function outerLayers(a:SleepActorSlot){
  const layers=sleepAppearance(a).layers;
  const first=(...slots:string[])=>slots.map(s=>layers.find(l=>l.slot===s)).find(Boolean);
  const coat=first("armor","outer","外袍");
  return {upper:coat??first("top","上衫"),lower:coat?undefined:first("bottom","下裳"),shoes:first("shoes")};
}
export function furnishings(guard:boolean, prop:string):SleepPick["part"][]{
  if(guard)return [];
  if(prop==="tea_table"||prop==="manor_vanity")return ["bed","table"];
  return prop==="inn_chest"?["bed","chest"]:["bed"];
}
export function meshLabel(o:Object3D){
  let label="";
  for(let node:Object3D|null=o;node;node=node.parent){
    label+=" "+node.name;
    if(node.userData.sleeper)break;
  }
  return label;
}
function bodyPart(hit:Intersection):SleepPick["part"]{
  const mesh=hit.object as SkinnedMesh;
  const {skinIndex,skinWeight}=mesh.geometry.attributes;
  if(!mesh.skeleton||!skinIndex||!skinWeight||!hit.face)return "person";
  const weights=new Map<string,number>();
  for(const index of [hit.face.a,hit.face.b,hit.face.c]){
    for(let i=0;i<4;i++){
      const bone=mesh.skeleton.bones[skinIndex.getComponent(index,i)]?.name;
      if(bone)weights.set(bone,(weights.get(bone)??0)+skinWeight.getComponent(index,i));
    }
  }
  const joint=[...weights].sort((a,b)=>b[1]-a[1])[0]?.[0]??"";
  return /head|neck|hair|face/i.test(joint)?"head":/hand|finger|index|middle|ring|little|thumb|pinky/i.test(joint)?"hand":
    /foot|toe|ball/i.test(joint)?"foot":/spine|pelvis|hips|chest|clavicle/i.test(joint)?"torso":"person";
}
export function sleepHit(hit:Intersection):SleepPick|undefined{
  const o=hit.object;
  for(let p:Object3D|null=o;p;p=p.parent){
    if(p.userData.furnishing)return {part:p.userData.furnishing,name:""};
    const a=p.userData.sleeper as SleepActorSlot|undefined;
    if(!a)continue;
    const label=meshLabel(o),name=a.name;
    if(/head|face|hair|eye|brow/i.test(label))return {part:"head",name};
    const {upper,lower,shoes}=outerLayers(a);
    const slot=/skirt|outfitlegs/i.test(label)?lower?.slot:/boots|shoes/i.test(label)?shoes?.slot:
      /cardigan|puffer|outfit(torso|arms|pauldrons|hood)/i.test(label)?upper?.slot:undefined;
    if(slot)return {part:"clothes",name,slot};
    if(/foot|feet|boots|shoes/i.test(label))return {part:"foot",name};
    return {part:bodyPart(hit),name};
  }
}

export function bindSleepPointer(canvas:HTMLCanvasElement,rotate:(dx:number)=>void,pick:(x:number,y:number)=>void){
  let start:PointerEvent|undefined,last=0,moved=false;
  function down(e:PointerEvent){
    if(e.button!==0||!e.isPrimary)return;
    canvas.setPointerCapture(e.pointerId);
    start=e;last=e.clientX;moved=false;
  }
  function move(e:PointerEvent){
    if(!start||e.pointerId!==start.pointerId)return;
    moved ||= Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)>5;
    if(moved)rotate(e.clientX-last);
    last=e.clientX;
  }
  function up(e:PointerEvent){
    if(!start||e.pointerId!==start.pointerId)return;
    move(e);start=undefined;
    if(!moved)pick(e.clientX,e.clientY);
  }
  function cancel(){start=undefined;}
  const handlers={pointerdown:down,pointermove:move,pointerup:up,pointercancel:cancel,lostpointercapture:cancel};
  for(const [name,fn] of Object.entries(handlers))canvas.addEventListener(name,fn as EventListener);
  return ()=>{for(const [name,fn] of Object.entries(handlers))canvas.removeEventListener(name,fn as EventListener);};
}
