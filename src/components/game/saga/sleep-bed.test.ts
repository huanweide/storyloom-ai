import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { buildSleepScene } from "@/core/game/sleep-scene";
import { resolveSleepModelSpec, validSleepClip } from "@/core/game/sleep-model-registry";
import {styleRig} from "./yunxi-rig";
import {castFor} from "@/core/game/yunxi";
import { bedPlaces, poseSleeper, releaseSleepTree, trySleepModels } from "./sleep-bed";
import { sleepAppearance } from "@/core/game/sleep-appearance";

const source = {
  venue: "inn", room: "plum", night: true, outside: false, infiltrated: true, noise: 0,
  guardAlerted: false, people: ["甲","乙"], sleeping: ["甲","乙"], sedated: [], awake: [], patrol: [],
  sheets: {甲: {characterId:"one",gender:"女", recipeId:"moon", attire:{worn:{
    outer:{itemId:"j",name:"青袍"},intimate:{name:"里衣"},top:{name:"旧衣",state:"off"},
  },insertables:[{name:"隐私"}]}, preview:{worn:{top:{name:"试穿"}}}},乙:{id:"two",gender:"男"}},
  me:"丙",place:"梅间",
};
const actors = buildSleepScene(source).actors;
const bed = {y:.44, width:1.06, length:2.02, z:0};
it("按卡片独立取已穿外显层，排除试穿、脱下、隐藏、旁人及外门泄漏",()=>{
  expect(actors.map(a=>a.characterId)).toEqual(["one","two"]);
  expect(sleepAppearance(actors[0]).layers).toEqual([{slot:"outer",name:"青袍",state:"worn",itemId:"j"}]);
  expect(sleepAppearance(actors[1]).layers).toEqual([]);
  expect(JSON.stringify(actors)).not.toMatch(/试穿|里衣|旧衣|隐私/);
  const door=buildSleepScene({...source,outside:true,patrol:["乙"]});
  expect(JSON.stringify(door)).not.toMatch(/青袍|one/);
  expect(buildSleepScene({...source,sheets:{甲:{...source.sheets.甲,characterId:"other"}}}).actors[0].characterId).toBe("other");
});

it("换边时保持两人的枕高，按褥宽分位，床面只抬一次",()=>{
  const [left,right]=bedPlaces(bed,actors), [right2,left2]=bedPlaces(bed,[...actors].reverse());
  expect(left.z).toBeLessThan(0);
  expect(right.z).toBeGreaterThan(0);
  expect(left2.pillow).toBeCloseTo(left.pillow);
  expect(right2.pillow).toBeCloseTo(right.pillow);
  expect(right.z).toBeLessThan(bedPlaces({...bed,width:1.24},actors)[1].z);
  expect(left.y).toBe(.44);
  expect(resolveSleepModelSpec("bed_male",{slots:{bed_male:{mount:{position:[0,.44,0],rotation:[0,0,0],scale:1}}}}).mount.position[1]).toBe(0);
});

// 仅读正式 GLB 的骨骼和网格，剥离图片，Node 测试不依赖浏览器纹理解码。
const noRigs=!existsSync("public/dolls/yunxi/female-rig.glb")&&!existsSync("public/dolls/yunxi/male-rig.glb");
const withRig=it.skipIf(noRigs);
async function realRig(gender:string){
  const buf=readFileSync("public/dolls/yunxi/"+gender+"-rig.glb");
  const end=20+buf.readUInt32LE(12);
  const json=JSON.parse(buf.toString("utf8",20,end));
  delete json.textures;delete json.images;
  json.materials=json.materials.map(({name}:{name:string})=>({name}));
  const header=Buffer.from(JSON.stringify(json)+" ".repeat((4-Buffer.byteLength(JSON.stringify(json))%4)%4));
  const glb=Buffer.concat([buf.subarray(0,20),header,buf.subarray(end)]);
  glb.writeUInt32LE(glb.length,8); glb.writeUInt32LE(header.length,12);
  return (await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset,glb.byteOffset+glb.length) as ArrayBuffer,"")).scene;
}
for(const actor of actors) describe.skipIf(noRigs)(actor.gender,()=>{
  it("六套配方均装配成功，保留姿势骨架和足部",async()=>{
    const root=await realRig(actor.gender);
    for(let i=1;i<=6;i++){
      const profile=castFor("甲",actor.gender,{recipeId:actor.gender+"-0"+i});
      styleRig(T,root,profile);
      expect(root.userData.recipe).toBe(profile.recipeId);
      expect(root.getObjectByName(actor.gender==="male"?"V43_MensCut":"V43_Coiffure")).toBeTruthy();
      expect(root.getObjectByName(actor.gender==="male"?"outfitboots":"JadeFeet")).toBeTruthy();
    }
    releaseSleepTree(root);
  });
  for(const pose of ["back","side","chair"] as const) it("实模 "+pose,async()=>{
    const root=await realRig(actor.gender);
    const place=bedPlaces(bed,[actor])[0];
    const result=poseSleeper(root,actor,pose,place,bed);
    root.updateMatrixWorld(true);
    const point=(f:string,m:string)=>root.getObjectByName(actor.gender==="female"?f:m)!.getWorldPosition(new T.Vector3());
    const head=point("J_Bip_C_Head","Head"), hip=point("J_Bip_C_Hips","pelvis");
    const knee=point("J_Bip_L_LowerLeg","calf_l");

    expect(root.scale.toArray()).toEqual([1,1,1]);
    if(pose==="chair"){
      expect(knee.z-hip.z).toBeGreaterThan(.23);
      expect(head.y-hip.y).toBeGreaterThan(.37);
    }else{
      expect(head.x).toBeLessThan(-.45);
      expect(head.y-bed.y).toBeGreaterThan(place.pillow);
      expect(head.y-bed.y).toBeLessThan(.30);
      expect(hip.y-bed.y).toBeLessThan(.27);
    }
    result.tick(1); releaseSleepTree(root);
  });
});
withRig("文件名或空闲动作不能证明专用模型可用", async()=>{
  const root=await realRig("male");
  const clip=new T.AnimationClip("Sleep_Bed",1,[new T.NumberKeyframeTrack("Head.rotation[x]",[0,1],[0,.1])]);
  const spec=resolveSleepModelSpec("bed_male");
  expect(validSleepClip(new T.Group(),[clip],spec)).toBeUndefined();
  expect(validSleepClip(root,[clip],spec)).toBe(clip);
  clip.name="Idle_Loop";
  expect(validSleepClip(root,[clip],spec)).toBeUndefined();
});
it("两人独立回退，过期解析对象释放，取消后不再重试", async()=>{
  const ac=new AbortController();
  const load=vi.fn(async(url:string)=>{if(url==="bad")throw Error();return new T.Group()});
  const [a,b]=await Promise.all([["bad","ok"],["ok"]].map(urls=>trySleepModels(urls,ac.signal,load)));
  expect(a).toBeTruthy();expect(b).toBeTruthy();
  const geo=new T.BoxGeometry(),map=new T.Texture(),dispose=vi.spyOn(map,"dispose");
  const stale=vi.fn(async()=>{ac.abort();return new T.Group().add(new T.Mesh(geo,new T.MeshBasicMaterial({map})))});
  expect(await trySleepModels(["old","again"],ac.signal,stale)).toBeUndefined();
  expect(stale).toHaveBeenCalledTimes(1);
  expect(dispose).toHaveBeenCalledOnce();
});

it("单击一次，跨阈值拖动和取消均不触发选中，卸载后解绑",async()=>{
  const {bindSleepPointer}=await import("./sleep-picking");
  const target=new EventTarget() as HTMLCanvasElement;
  target.setPointerCapture=vi.fn();
  const rotate=vi.fn(),pick=vi.fn();
  const detach=bindSleepPointer(target,rotate,pick);
  const fire=(type:string,x:number)=>target.dispatchEvent(Object.assign(new Event(type),{pointerId:1,isPrimary:true,button:0,clientX:x,clientY:1}));
  fire("pointerdown",5);fire("pointerup",6);
  fire("pointerdown",5);fire("pointermove",40);fire("pointerup",5);
  fire("pointerdown",5);fire("pointercancel",5);fire("pointerup",5);
  detach();fire("pointerdown",5);fire("pointerup",5);
  expect(pick).toHaveBeenCalledTimes(1);expect(rotate).toHaveBeenCalled();
});
withRig("真实蒙皮三角面、外衣与家具分别回传，醒来还原眼睛",async()=>{
  const {sleepHit}=await import("./sleep-picking");
  const {dressSleeper}=await import("./sleep-bed");
  for(const a of actors){
    const root=await realRig(a.gender);
    const actor={...a,awake:true};
    root.userData.sleeper=actor;dressSleeper(root,actor);
    const place=bedPlaces(bed,[actor])[0];
    const {head}=poseSleeper(root,actor,"chair",place,bed);
    expect(head.y).toBeGreaterThan(1);
    const hits=new Set<string>();
    root.traverseVisible(o=>{
      const mesh=o as T.SkinnedMesh;
      if(!mesh.isSkinnedMesh)return;
      const i=mesh.geometry.index;
      if(!i)return;
      for(let k=0;k<i.count;k+=69){
        const part=sleepHit({object:o,face:{a:i.getX(k),b:i.getX(k+1),c:i.getX(k+2)}} as T.Intersection);
        if(part)hits.add(part.part);
      }
      const ix=mesh.morphTargetDictionary?.Fcl_EYE_Close;
      if(ix!==undefined)expect(mesh.morphTargetInfluences?.[ix]).toBe(0);
    });
    if(actor.gender==="female")expect(hits.has("clothes")).toBe(true);
    else expect(root.getObjectByName("dolleye")?.visible).toBe(true);
    for(const part of ["head","hand","foot"])expect(hits.has(part),actor.gender+part).toBe(true);
    releaseSleepTree(root);
  }
  const box=new T.Mesh();
  expect(sleepHit({object:box,point:new T.Vector3(),distance:1})).toBeUndefined();
  box.userData.furnishing="chest";
  expect(sleepHit({object:box,point:new T.Vector3(),distance:1})).toEqual({name:"",part:"chest"});
});

withRig("实模双人被面覆盖，交换顺序后也不穿出",async()=>{
  const {createQuilt}=await import("./sleep-quilt");
  const {dressSleeper}=await import("./sleep-bed");
  vi.stubGlobal("document",{createElement:()=>({getContext:()=>({beginPath(){},moveTo(){},lineTo(){},fillRect(){},stroke(){}})})});
  try{
    for(const pair of [actors,[...actors].reverse()]){
      const group=new T.Group();
      const quilt=createQuilt(group,bed,new T.MeshStandardMaterial());
      const roots=await Promise.all(pair.map(async(a,i)=>{
        const root=await realRig(a.gender);
        dressSleeper(root,a);
        poseSleeper(root,a,i===0?"side":"back",bedPlaces(bed,pair)[i],bed);
        quilt.add(root);
        return root;
      }));
      quilt.tick(0);
      const surface=(group.children[0] as T.Mesh).geometry.attributes.position;
      const point=new T.Vector3();
      let peak=-Infinity;
      let offender="";
      for(const root of roots)root.traverseVisible(o=>{
        const mesh=o as T.Mesh;
        if(!mesh.isMesh)return;
        for(let k=0;k<mesh.geometry.attributes.position.count;k++){
          mesh.getVertexPosition(k,point).applyMatrix4(mesh.matrixWorld);
          const {x,y,z}=point;
          if(x<-.37||x>bed.length/2-.025||Math.abs(z)>bed.width/2-.01)continue;
          const row=(x+.389)/(bed.length/2-.02+.389)*68;
          const col=(z/(bed.width-.008)+.5)*54;
          const ix=Math.floor(row)*55+Math.floor(col);
          const blend=(a:number,b:number,t:number)=>a+(b-a)*(t%1);
          const h=blend(blend(surface.getY(ix),surface.getY(ix+1),col),blend(surface.getY(ix+55),surface.getY(ix+56),col),row);
          if(y-h>peak){peak=y-h;offender=mesh.name+" "+point.toArray().map(t=>t.toFixed(3)).join(",");}
        }
      });
      expect(peak,offender).toBeLessThanOrEqual(0);
      for(const root of roots)releaseSleepTree(root);
      releaseSleepTree(group);
    }
  }finally{vi.unstubAllGlobals();}
});
withRig("男模始终只渲染着装分件，完整人物底层不得穿出衣物",async()=>{
  const {dressSleeper}=await import("./sleep-bed");
  const root=await realRig("male");
  dressSleeper(root,{...actors[1],age:15,attire:undefined});
  expect(root.getObjectByName("dollbody")?.visible).toBe(false);
  for(const name of ["dollhead","outfittorso","outfitarms","outfitlegs","outfitboots"])
    expect(root.getObjectByName(name)?.visible,name).toBe(true);
  releaseSleepTree(root);
});

for(const original of actors) withRig("清醒动作有真实骨骼变化且结束后完全恢复 "+original.gender,async()=>{
  const actor={...original,age:26,awake:true,sleepDepth:"awake" as const};
  const root=await realRig(actor.gender),place=bedPlaces(bed,[actor])[0];
  const body=poseSleeper(root,actor,"chair",place,bed);
  const get=(f:string,m:string)=>root.getObjectByName(actor.gender==="female"?f:m)!.getWorldPosition(new T.Vector3());
  const head=()=>get("J_Bip_C_Head","Head");
  const hand=()=>get("J_Bip_L_Hand","hand_l");
  body.tick(1); const normal=head(),base=hand();
  body.tick(1,{kind:"kiss",elapsed:.62});
  expect(head().distanceTo(normal)).toBeGreaterThan(.044);
  body.tick(1,{kind:"hug",elapsed:.64});
  expect(hand().distanceTo(base)).toBeGreaterThan(.135);
  body.tick(1,{kind:"hug",elapsed:4});
  expect(head().distanceTo(normal)).toBeLessThan(.001);
  expect(hand().distanceTo(base)).toBeLessThan(.001);
  releaseSleepTree(root);
});
