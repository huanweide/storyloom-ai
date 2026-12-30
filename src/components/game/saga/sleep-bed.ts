import * as T from "three";
import type { SleepActorSlot } from "@/core/game/sleep-scene";
import { meshLabel, outerLayers } from "./sleep-picking";

export type Bed = {y:number; length:number; width:number; z:number};
export type Posture = "back" | "side" | "chair";
export function bedPlaces(bed:Bed,actors:SleepActorSlot[]) {
  // 依肩宽分配横向空间，保留褥边。姿态的局部原点在褥面。
  const widths=actors.map(a=>a.gender==="female"?.42:.5);
  const total=widths.reduce((x,y)=>x+y,0);
  const usable=bed.width-.024;
  let edge=bed.z-usable/2;
  return actors.map((a,i)=>{
    const lane=usable*widths[i]/total;
    const z=edge+lane/2;
    edge+=lane;
    return {y:bed.y,z,lane,pillow:a.gender==="female"?.084:.105};
  });
}
type Place=ReturnType<typeof bedPlaces>[number];

export function releaseSleepTree(root:T.Object3D) {
  const resources=new Set<{dispose:()=>void}>();
  const images=new Set<ImageBitmap>();
  root.traverse(o=>{
    const mesh=o as T.SkinnedMesh;
    if(mesh.geometry) resources.add(mesh.geometry);
    if(mesh.skeleton) resources.add(mesh.skeleton);
    for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
      if(!m)continue;
      resources.add(m);
      for(const tex of Object.values(m)) if(tex instanceof T.Texture){
        resources.add(tex);
        if(tex.image?.close)images.add(tex.image);
      }
    }
  });
  resources.forEach(r=>r.dispose());
  images.forEach(i=>i.close());
}

export async function trySleepModels(urls:string[],signal:AbortSignal,load:(url:string)=>Promise<T.Group>){
  for(const url of new Set(urls)){
    if(signal.aborted)break;
    try{
      const root=await load(url);
      if(!signal.aborted)return root;
      releaseSleepTree(root);
    }catch{ /* 本席继续尝试同一人的其他资源 */ }
  }
}

// 用已穿外显层驱动现有模型分件。没有相应网格的物品只读名称，不创建装备。
export function dressSleeper(root:T.Group,actor:SleepActorSlot){
  // 与 Doll3D 的完整着装模式保持一致。底模与独立头部、整套衣片不能同时显示。
  const required=actor.gender==="male"
    ? ["dollhead","outfittorso","outfitarms","outfitlegs","outfitboots"]
    : ["Cardigan","Skirt"];
  for(const name of required){
    const node=root.getObjectByName(name);
    if(!node)throw Error("模型缺少着装分件");
    node.visible=true;
  }
  const {upper,lower,shoes}=outerLayers(actor);
  const armor=upper?.slot==="armor"&&upper.state==="worn";
  const originals=new Set<T.Material>();
  const active=new Set<T.Material>();
  const dyes:[RegExp,number][]=[[/青|碧|翠/,0x56938b],[/蓝|靛/,0x476591],[/红|绯|朱|赤/,0xb84a47],
    [/白|素/,0xf6edda],[/紫/,0x825895],[/黑|玄|墨/,0x343743],[/金|黄/,0xe1af62]];
  root.traverse(o=>{
    if(/^(dollbody|dollvulva|Anus|Jade(?!Feet)|BellAnklet|Nails|Choker|ClawClip|outfithood)/i.test(o.name))o.visible=false;
    if(/^(Puffer|outfitpauldrons|outfitbracers|outfitkneepads)/i.test(o.name))o.visible=armor;
    const mesh=o as T.Mesh;
    if(!mesh.isMesh)return;
    const label=meshLabel(o);
    const item=/Skirt|outfitlegs/i.test(label)?lower:/boots|shoes/i.test(label)?shoes:
      /Cardigan|Puffer|outfit(arms|torso|pauldrons|hood)/i.test(label)?upper:undefined;
    const dye=item&&dyes.find(([re])=>re.test(item.name));
    if(!dye)return;
    const tint=(m:T.Material)=>{
      originals.add(m);
      const copy=m.clone() as T.MeshStandardMaterial;
      copy.color?.setHex(dye[1]);
      if(copy.emissive){
        copy.emissive.setHex(dye[1]);
        copy.emissiveIntensity=.26;
      }
      return copy;
    };
    mesh.material=Array.isArray(mesh.material)?mesh.material.map(tint):tint(mesh.material);
  });
  // 男模多件衣服共享材质，保留仍在场的原件，避免上衣染色串到裤子和靴子。
  root.traverse(o=>{
    const mat=(o as T.Mesh).material;
    if(mat)for(const m of Array.isArray(mat)?mat:[mat])active.add(m);
  });
  originals.forEach(m=>{if(!active.has(m))m.dispose();});
}

// 源自云汐 V4.6 工程/src/dance.ts 的 bed、sideBed、nap。先在原始站姿坐标瞄准关节，
// 再把原工程脚向 +Z 转为游戏的 +X。禁止用缩小模型消除越界。
export type BedResponse = {kind:string;elapsed:number};
export function poseSleeper(root:T.Group, actor:SleepActorSlot, pose:Posture, place:Place, bed:Bed) {
  const female=actor.gender==="female",side=pose==="side",chair=pose==="chair";
  const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
  const q=()=>new T.Quaternion(), X=v(1),Y=v(0,1),Z=v(0,0,1);
  const pos=(b:T.Object3D)=>b.getWorldPosition(v());
  const get=(f:string,m:string)=>{
    const bone=root.getObjectByName(female?"J_Bip_"+f:m);
    if(!bone)throw Error("缺少睡姿骨骼 "+(female?f:m));
    return bone;
  };
  const hip=get("C_Hips","pelvis"), spine=get("C_Spine","spine_01"), chest=get("C_Chest","spine_02");
  const head=get("C_Head","Head"),neck=get("C_Neck","neck_01");
  const turn=(bone:T.Object3D,axis:T.Vector3,angle:number)=>{
    const parent=bone.parent!.getWorldQuaternion(q());
    bone.quaternion.premultiply(parent.clone().invert().multiply(q().setFromAxisAngle(axis,angle)).multiply(parent));
  };
  const aim=(b:T.Object3D,end:T.Object3D,d:T.Vector3)=>{
    const from=pos(end).sub(pos(b)).normalize();
    const parent=b.parent!.getWorldQuaternion(q());
    b.quaternion.premultiply(parent.clone().invert().multiply(q().setFromUnitVectors(from,d.normalize())).multiply(parent));
  };
  const legs=[1,-1].map(k=>{
    const id=k>0?"L":"R";
    const joint=(f:string,m:string)=>get(id+"_"+f,m+"_"+id.toLowerCase());
    return {k,a:joint("UpperLeg","thigh"),b:joint("LowerLeg","calf"),foot:joint("Foot","foot"),
      toe:joint("ToeBase","ball"),u:joint("UpperArm","upperarm"),l:joint("LowerArm","lowerarm"),hand:joint("Hand","hand")};
  });
  const facing=place.z>bed.z?-1:1;
  if(chair){
    if(actor.awake){turn(spine,X,.045);turn(chest,X,-.015);turn(head,X,.02);}
    else{turn(spine,X,-.22);turn(chest,X,.12);turn(neck,X,.23);turn(head,X,.185);turn(head,Z,.252);}
    for(const {k,a,b,foot,toe,u,l,hand} of legs){
      aim(a,b,v(.13*k,-.06,1));aim(b,foot,v(.02*k,-1,.31));aim(foot,toe,v(k*.13,-.48,1));
      aim(u,l,v(.15*k,-1,.16));aim(l,hand,v(-k*.35,-.4,1));turn(hand,X,.2);
    }
    const bedside=actor.pose==="bed_sleep";
    root.position.add(v(bedside?place.z:0,(bedside?bed.y:.485)+(female?.112:.095),bedside?bed.z+bed.width/2-.22:-.05).sub(pos(hip)));
  }else{
    turn(chest,X,.095);turn(head,X,.065);turn(head,Y,(side?.04:-.21)*facing);
    for(const {k,a,b,foot,toe,u,l,hand} of legs){
      aim(a,b,v((side?.07:.05)*k,-1,side?.47+k*.13:.05));
      aim(b,foot,v(.021*k,-1,side?-.53:-.118));aim(foot,toe,v(.15*k,-.88,.75));
      aim(u,l,side?v(-.14*k,-.25,1):v(.10*k,-1,female?.12:.036));
      aim(l,hand,side?v(-k*.17,1,.26):v(-.45*k,-.43,.78));
    }
    if(side)root.rotateY(-facing*Math.PI/2);
    root.quaternion.premultiply(q().setFromAxisAngle(X,-Math.PI/2));
    const size=female?1:1.15;
    const hipY=(female?(side?.161:.113):(side?.19:.134))*size;
    root.position.add(v(0,hipY,-.123*size).sub(pos(hip)));
    const restY=place.pillow+(female?(side?.096:.086):(side?.117:.13));
    for(let i=0;i<2;i++){
      const h=pos(head),s=pos(spine);
      turn(spine,X,T.MathUtils.clamp((restY-h.y)/(s.z-h.z||1),-.113,.113));
    }
    const feet=Math.max(...legs.map(l=>pos(l.foot).z));
    const shift=T.MathUtils.clamp(0,-bed.length/2+.205-pos(head).z,bed.length/2-.103-feet);
    root.position.z+=shift;
    root.applyQuaternion(q().setFromAxisAngle(Y,Math.PI/2));
    root.position.applyAxisAngle(Y,Math.PI/2).add(v(0,place.y,place.z));
  }
  root.updateMatrixWorld(true);
  if(!actor.awake)closeSleepEyes(root);
  const base=chest.quaternion.clone(),baseHead=head.quaternion.clone();
  const baseSpine=spine.quaternion.clone(),baseNeck=neck.quaternion.clone();
  // 视角为玩家在床侧。只响应服务器已确认的当前对象，空闲姿态每帧从基准姿态恢复。
  const arms=legs.map(({k,u,l,hand})=>({k,u,l,hand,upper:u.quaternion.clone(),lower:l.quaternion.clone()}));
  const eyes:{m:number[],idx:number,base:number}[]=[];
  if(actor.awake)root.traverse(node=>{
    const mesh=node as T.Mesh,idx=mesh.morphTargetDictionary?.Fcl_EYE_Close,m=mesh.morphTargetInfluences;
    if(m && idx!==undefined)eyes.push({m,idx,base:m[idx]||0});
  });
  return {head:pos(head), tick(t:number,action?:BedResponse){
    const breath=.010*Math.sin(t*1.54)+.0021*Math.sin(t*3.08-.93);
    chest.quaternion.copy(base);chest.rotateX(breath);
    head.quaternion.copy(baseHead);head.rotateX(chair&&!actor.awake?.04*Math.sin(t*.75):breath*.25);
    if(!actor.awake||!chair)return;
    spine.quaternion.copy(baseSpine);
    neck.quaternion.copy(baseNeck);
    for(const arm of arms){
      arm.u.quaternion.copy(arm.upper);
      arm.l.quaternion.copy(arm.lower);
    }
    for(const eye of eyes)eye.m[eye.idx]=eye.base;
    if(!action||action.elapsed<0)return;
    const {kind,elapsed}=action;
    const span=kind==="talk"?.92:kind==="wake"?1.45:1.85;
    if(elapsed>=span)return;
    const ratio=elapsed/span;
    const a=T.MathUtils.smoothstep(ratio,0,.39)*(1-T.MathUtils.smoothstep(ratio,.61,1));
    if(kind==="talk"||kind==="wake"){
      turn(head,Y, (kind==="wake"?.32:.14)*a*facing);
      turn(head,X, a*(kind==="wake"?.09:.14*Math.sin(ratio*8)));
      turn(chest,X,.065*a);
      return;
    }
    if((actor.age??0)<18||!["hug","kiss"].includes(kind))return;
    const hug=kind==="hug";
    turn(spine,X,(hug?.20:.25)*a);
    turn(chest,X,(hug?.05:.13)*a);
    turn(neck,X,-.13*a);
    turn(head,X,-.18*a);
    turn(head,Z,(hug?.09:.21)*a*facing);
    if(!hug)for(const eye of eyes)eye.m[eye.idx]=Math.max(eye.base,a);
    if(hug)for(const {k,u,l,hand,upper,lower} of arms){
      aim(u,l,v(.72*k,.05,1));u.quaternion.slerp(upper,1-a);
      aim(l,hand,v(-.63*k,.16,1));l.quaternion.slerp(lower,1-a);
    }
  }};
}

export function closeSleepEyes(root:T.Group){
  root.traverse(o=>{
    const obj=o as T.Mesh;
    const idx=obj.morphTargetDictionary?.Fcl_EYE_Close;
    if(idx!==undefined && obj.morphTargetInfluences)obj.morphTargetInfluences[idx]=1;
    if(/^dolleye$/i.test(o.name))o.visible=false;
  });
  // V4.6 gentleman.ts 的眼睑与睫线，共用头发绑定的局部坐标。
  const hair=root.getObjectByName("dollhair");
  if(!hair?.parent||!root.getObjectByName("dolleye"))return;
  const lids=new T.Group();
  lids.name="SleepEyelids";hair.updateMatrix();lids.applyMatrix4(hair.matrix);hair.parent.add(lids);
  const skin=new T.MeshStandardMaterial({color:new T.Color(.34,.157,.085),roughness:.91});
  const lash=new T.MeshBasicMaterial({color:0x352726});
  for(const d of [-1,1]){
    const line=[[.013*d,1.696,.078],[.023*d,1.694,.0812],[.034*d,1.693,.081],[.044*d,1.695,.074],[.050*d,1.697,.067]];
    const curve=new T.CatmullRomCurve3(line.map(x=>new T.Vector3(...x)));
    lids.add(new T.Mesh(new T.TubeGeometry(curve,18,.00117,7,false),lash));
    const lid=new T.Mesh(new T.SphereGeometry(1,20,12),skin);
    lid.scale.set(.019,.0083,.0067);lid.position.set(.032*d,1.697,.0731);lid.rotation.y=.19*d;
    lids.add(lid);
  }
}
