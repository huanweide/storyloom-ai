import {it,expect} from "vitest";
import {ACTION_SLOTS, actionProjection} from "./action-model-registry";
import {readFileSync} from "node:fs";
import {AnimationMixer,Line3,SkinnedMesh,Vector3} from "three";
import {GLTFLoader} from "three/examples/jsm/loaders/GLTFLoader.js";

it("乳交三段都穿过两侧胸部之间，轴端有往返行程",async()=>{
  const bytes=readFileSync("public/dolls/actions/titjob.glb");
  // 只读实际骨架和蒙皮。移除图片引用，保持原 GLB 二进制区偏移。
  const end=20+bytes.readUInt32LE(12);
  const doc=JSON.parse(bytes.toString("utf8",20,end));
  delete doc.images;
  delete doc.textures;
  doc.materials=doc.materials.map(({name}:{name:string})=>({name}));
  bytes.fill(32,20,end);
  bytes.write(JSON.stringify(doc),20);
  const {scene,animations}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,"");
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
