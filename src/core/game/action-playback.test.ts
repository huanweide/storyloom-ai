import {it,expect} from "vitest";
import {ACTION_SLOTS, actionProjection} from "./action-model-registry";
import {readFileSync} from "node:fs";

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
