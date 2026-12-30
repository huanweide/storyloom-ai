import {describe,expect,it,vi} from "vitest";
import {ACTION_SLOTS, actionProjection} from "@/core/game/action-model-registry";
import {bindPerformers} from "./stage-rig";
import {castFor} from "@/core/game/yunxi";
import {existsSync,readFileSync} from "node:fs";
import * as THREE from "three";
import {AnimationMixer,Line3,SkinnedMesh,Vector3} from "three";
import {bodyTarget,bindStageContact} from "./action-targets";
import {GLTFLoader} from "three/examples/jsm/loaders/GLTFLoader.js";

// 公开版不带本地模型。放回动作清单后整组验证，缺片或损坏照常报错。
describe.skipIf(!existsSync("public/dolls/actions/manifest.json"))("本地动作包",()=>{
async function loadAction(name:string,folder="actions") {
  const bytes=readFileSync("public/dolls/"+folder+"/"+name+".glb");
  // 只读实际骨架和蒙皮。移除图片引用，保持原 GLB 二进制区偏移。
  const end=20+bytes.readUInt32LE(12);
  const doc=JSON.parse(bytes.toString("utf8",20,end));
  delete doc.images;
  delete doc.textures;
  doc.materials=doc.materials.map(({name}:{name:string})=>({name}));
  bytes.fill(32,20,end);
  bytes.write(JSON.stringify(doc),20);
  return new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,"");
}

it.each(["missionary_bed","doggy_rear","cowgirl","wall_press","anal"])("%s 的三段动作持续穿过对应蒙皮落点",async name=>{
  const {scene,animations}=await loadAction(name);
  const stage=scene.getObjectByName("Pose")!;
  const rear=name==="anal";
  expect(stage.userData.contact).toBe(rear?"rear":"front");
  const mixer=new AnimationMixer(scene);
  for(const clip of animations)mixer.clipAction(clip);
  const loader=new GLTFLoader();
  vi.spyOn(loader,"loadAsync").mockImplementation(url=>loadAction(url.split("/").at(-1)!.replace(".glb",""),"yunxi"));
  const texture=vi.spyOn(THREE.TextureLoader.prototype,"loadAsync").mockResolvedValue(new THREE.Texture());
  const players=await bindPerformers(THREE,loader,stage,[
    {name:"甲",cast:castFor("甲","female"),attire:{off:{bottom:"裙"}}},
    {name:"乙",cast:castFor("乙","male"),attire:{worn:{underwear:{name:"平角裤"}}}},
  ],new AbortController().signal).finally(()=>texture.mockRestore());
  expect(players.body?.visible).toBe(true);
  expect(stage.getObjectByName("V44_Boxers")?.visible).toBe(true);
  const marker=bodyTarget(THREE,players.body!,rear);
  const sync=bindStageContact(THREE,stage,players.body)!;
  const tip=scene.getObjectByName("轴端")!;
  const line=new Line3(),target=new Vector3(),near=new Vector3();
  scene.position.y=.44;
  for(const clip of animations){
    mixer.stopAllAction();
    mixer.clipAction(clip).play();
    const depths=[];
    for(let i=0;i<24;i++){
      mixer.setTime(clip.duration*i/24);
      players.update();
      sync();
      marker(target);
      tip.parent!.getWorldPosition(line.start);
      tip.getWorldPosition(line.end);
      line.closestPointToPoint(target,true,near);
      expect(near.distanceTo(target),clip.name).toBeLessThan(.003);
      depths.push(near.distanceTo(line.end));
    }
    expect(Math.min(...depths)).toBeGreaterThan(.015);
    expect(Math.max(...depths)-Math.min(...depths)).toBeGreaterThan(.027);
  }
});

it.each(["oral_deepthroat","deepthroat"])("%s 保留口型动画",async name=>{
  const {scene,animations}=await loadAction(name);
  const face=scene.getObjectByName("Face_(merged)_3") as SkinnedMesh;
  expect(face.morphTargetDictionary).toMatchObject({Fcl_MTH_A:0,Fcl_MTH_O:1});
  for(const clip of animations) {
    expect(clip.tracks.some(track=>track.name===face.name+".morphTargetInfluences")).toBe(true);
  }
});

it("足交的足底网格停在接触轴两侧",async()=>{
  const {scene,animations}=await loadAction("hand_foot_edge");
  const feet=scene.getObjectByName("JadeFeet") as SkinnedMesh;
  const pos=feet.geometry.attributes.position;
  const tip=scene.getObjectByName("轴端")!;
  const mixer=new AnimationMixer(scene);
  const axis=new Line3(),point=new Vector3(),near=new Vector3();
  for(const clip of animations){
    mixer.stopAllAction();
    mixer.clipAction(clip).play();
    for(const phase of [0,.25,.5,.75]){
      mixer.setTime(clip.duration*phase);
      scene.updateMatrixWorld(true);
      tip.parent!.getWorldPosition(axis.start);
      tip.getWorldPosition(axis.end);
      const gap=[Infinity,Infinity];
      for(let i=0;i<pos.count;i++){
        feet.getVertexPosition(i,point).applyMatrix4(feet.matrixWorld);
        axis.closestPointToPoint(point,true,near);
        const side=Number(pos.getX(i)>0);
        gap[side]=Math.min(gap[side],point.distanceTo(near));
      }
      expect(Math.min(...gap)).toBeGreaterThan(.012);
      expect(Math.max(...gap)).toBeLessThan(.021);
    }
  }
});

it.each(["brothel_tea","brothel_dance","brothel_qin","brothel_games","embrace_kiss","sleep_tease_wake"])("%s 腕部无反折",async name=>{
  const {scene,animations}=await loadAction(name);
  const mixer=new AnimationMixer(scene);
  const pos=(key:string)=>scene.getObjectByName(key)!.getWorldPosition(new Vector3());
  const wrists=["L","R"].flatMap(side=>{
    const prefix="J_Bip_"+side+"_";
    const chains=[[prefix+"LowerArm",prefix+"Hand",prefix+"Middle1"]];
    const suffix="_"+side.toLowerCase();
    if(scene.getObjectByName("hand"+suffix)) chains.push(["lowerarm"+suffix,"hand"+suffix,"middle_01"+suffix]);
    return chains;
  });
  for(const clip of animations){
    mixer.stopAllAction();
    mixer.clipAction(clip).play();
    for(let i=0;i<24;i++){
      mixer.setTime(clip.duration*i/24);
      for(const chain of wrists){
        const [elbow,wrist,finger]=chain.map(pos);
        const angle=wrist.clone().sub(elbow).angleTo(finger.sub(wrist));
        expect(THREE.MathUtils.radToDeg(angle),clip.name).toBeLessThan(70);
      }
    }
  }
});

it("乳交三段都穿过两侧胸部之间，轴端有往返行程",async()=>{
  const {scene,animations}=await loadAction("titjob");
  const body=scene.getObjectByName("Body_(merged)") as SkinnedMesh;
  const tip=scene.getObjectByName("轴端")!;
  const base=tip.parent!.parent!;
  const position=body.geometry.attributes.position;
  const samples:number[]=[];
  for(let i=0;i<position.count;i++){
    const y=position.getY(i);
    if(y>1.08 && y<1.25 && Math.abs(position.getX(i))<.12 && position.getZ(i)>.075) samples.push(i);
  }
  const mixer=new AnimationMixer(scene);
  const axis=new Line3(),point=new Vector3(),closest=new Vector3();
  for(const clip of animations){
    mixer.stopAllAction();
    mixer.clipAction(clip).play();
    const depths:number[]=[];
    for(let step=0;step<=20;step++){
      mixer.setTime(clip.duration*step/20);
      scene.updateMatrixWorld(true);
      base.getWorldPosition(axis.start);
      tip.getWorldPosition(axis.end);
      const min=[Infinity,Infinity];
      let depth=0;
      for(const i of samples){
        body.getVertexPosition(i,point).applyMatrix4(body.matrixWorld);
        axis.closestPointToPoint(point,true,closest);
        const side=Number(position.getX(i)>0);
        const gap=point.distanceTo(closest);
        if(gap<min[side]){
          min[side]=gap;
          if(side===0) depth=axis.end.distanceTo(closest);
        }
      }
      // 原装圆柱半径 16–19 mm，给网格采样留少量公差。
      expect(Math.max(...min),clip.name).toBeLessThan(.021);
      expect(Math.min(...min),clip.name).toBeGreaterThan(.011);
      depths.push(depth);
    }
    expect(Math.max(...depths)-Math.min(...depths),clip.name).toBeGreaterThan(.028);
  }
});

it("22 个主动作、5 个分支各有实际动画和骨架，同组分支也独立选片",()=>{
 const manifest=JSON.parse(readFileSync("public/dolls/actions/manifest.json","utf8"));
 const urls=new Set<string>();
 const frames=new Set<string>();
 for(const item of ACTION_SLOTS){
  const entry=manifest.slots[item.slot];
  expect(entry.ready).toBe(true);
  for(const action of ["",...Object.keys(entry.variants||{})]){
   const spec=actionProjection(item.slot,manifest,action);
   expect(urls.has(spec.url)).toBe(false);
   urls.add(spec.url);
   const bytes=readFileSync("public"+spec.url);
   const gltf=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
   const pose=gltf.nodes.find((node:{name:string})=>node.name==="Pose");
   expect(pose.extras.camera).toHaveLength(6);
   const camera=JSON.stringify(pose.extras.camera);
   expect(frames.has(camera),action||item.slot).toBe(false);
   frames.add(camera);
   expect(gltf.skins.length).toBeGreaterThan(0);
   expect(gltf.animations.map((a:{name:string})=>a.name)).toEqual(Object.values(entry.clips));
   expect(gltf.animations.every((a:{channels:unknown[]})=>a.channels.length>20)).toBe(true);
  }
 }
 expect(urls.size).toBe(27);
 expect(actionProjection("self_masturbation",manifest,"male_solo").url).toMatch(/male_solo\.glb$/);
 expect(actionProjection("hand_foot_edge",manifest,"footjob").url).not.toEqual(actionProjection("hand_foot_edge",manifest,"handjob").url);
});
});
