import {readFileSync,existsSync} from "node:fs";
import {createHash} from "node:crypto";
import {expect,it} from "vitest";
import {FEMALE_DOLL_ASSETS} from "./doll-assets";
import {footLayers} from "./doll-footwear";

it.skipIf(!existsSync("public/dolls/doll-female-v3.glb"))("游戏包有可追溯的新版足型、两侧独立甲面、袜壳和银铃",()=>{
 const b=readFileSync("public/dolls/doll-female-v3.glb");
 const doc=JSON.parse(b.toString("utf8",20,20+b.readUInt32LE(12)));
 const node=(name:string)=>doc.nodes.find((o:{name:string})=>o.name===name);
 const foot=node("JadeFeet");
 expect(foot.extras?.footSource).toBe("polish-weld-1226");
 expect(node("FootFill")).toBeUndefined();
 expect(FEMALE_DOLL_ASSETS.v3.glb).toContain(createHash("sha256").update(b).digest("hex").slice(0,12));
 for(const key of ["JadeFeet","Nails_L","Nails_R","BellAnklet_L","BellAnklet_R","JadeSilk","JadeSheer","JadeWool","JadeTights"]){
  const n=node(key);
  expect(n.skin).toBe(0);
  const attr=doc.meshes[n.mesh].primitives[0].attributes;
  expect(doc.accessors[attr.POSITION].count).toBeGreaterThan(key==="JadeFeet"?40000:1000);
  expect(doc.accessors[attr.WEIGHTS_0].count).toBe(doc.accessors[attr.POSITION].count);
 }
});

it("衣物名称驱动袜壳和透明度，切回赤足卸下全部袜壳",()=>{
 expect(footLayers("none","黑丝").shell).toBeNull();
 expect(footLayers("stockings","黑色丝袜")).toMatchObject({shell:"JadeSilk",opacity:.5,nails:true});
 expect(footLayers("stockings","白色丝袜")).toMatchObject({shell:"JadeSilk",opacity:.24,nails:true});
 expect(footLayers("stockings","透明白丝短袜")).toMatchObject({shell:"JadeSheer",opacity:.62});
 expect(footLayers("stockings","白色连裤袜")).toMatchObject({shell:"JadeTights",opacity:.46});
 expect(footLayers("socks","白针织短袜")).toMatchObject({shell:"JadeWool",opacity:1,nails:false});
});