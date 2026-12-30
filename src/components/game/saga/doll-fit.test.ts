import {it, expect} from "vitest";
import * as T from "three";
import {wearFeet,footLayers} from "./doll-footwear";
import {gripCenter,strokeMotion} from "./doll-limbs";
import {profileRadius} from "./doll-fittings";

it("有玉足时鞋袜不再切换 FootFill，旧资源仍可回退",()=>{
 const jade=new T.Group(),fill=new T.Group(),shoe=new T.Group(),cap=new T.Group();
 for(const boots of [true,false,true,false])for(const sock of [false,true]){
   wearFeet(jade,[fill],[shoe],cap,boots,sock);
   expect([jade.visible,fill.visible,shoe.visible,cap.visible]).toEqual([true,false,boots,sock&&!boots]);
 }
 wearFeet(undefined,[fill],[shoe],undefined,true,false);
 expect(fill.visible).toBe(true);
});
it("黑丝白丝共用正常赤足和甲面，不套厚袜尖、不切旧足贴图",()=>{
 const jade=new T.Group(),fill=new T.Group(),shoe=new T.Group(),cap=new T.Group();
 for(const name of ["黑色丝袜","白色丝袜","过膝白丝","罗袜"]){
  const layer=footLayers("stockings",name);
  for(const worn of [true,false]){
   wearFeet(jade,[fill],[shoe],cap,worn,layer.thick);
   expect(jade.visible).toBe(true);
   expect(fill.visible||cap.visible).toBe(false);
   expect(layer.nails).toBe(true);
  }
 }
 expect(footLayers("stockings","白丝袜").weave).not.toBe(footLayers("stockings","黑丝").weave);
 expect(footLayers("socks","白棉袜").thick).toBe(true);
 expect(footLayers("socks","白棉袜").nails).toBe(false);
 expect(footLayers("none","白袜").weave).toBe(0);
});
it("握心在弯向掌心的一侧，沿掌宽方向居中",()=>{
 const center=new T.Vector3(),across=new T.Vector3(),forward=new T.Vector3(),palm=new T.Vector3();
 gripCenter(center,across,forward,palm,new T.Vector3(0,0,-.023),new T.Vector3(0,0,.023),new T.Vector3(0,-.06,0),new T.Vector3(-.04,0,0));
 expect(center.x).toBeLessThan(-.019);
 expect(Math.abs(center.z)).toBeLessThan(.0001);
 expect(Math.abs(across.dot(palm))).toBeLessThan(.0001);
});
it("新动作平滑起步，重复响应不造成位移跳变",()=>{
 expect(strokeMotion(0)).toBe(0);
 const seq=Array.from({length:240},(_,i)=>strokeMotion(i/60));
 expect(Math.max(...seq)-Math.min(...seq)).toBeGreaterThan(1.8);
 expect(seq.every((x,i)=>!i||Math.abs(x-seq[i-1])<.13)).toBe(true);
});
it("接触剖面与实际模型首尾及中段一致",()=>{
 expect(profileRadius(0)).toBeCloseTo(0,3);
 expect(profileRadius(.098)).toBeCloseTo(.0156,5);
 expect(profileRadius(.15)).toBeCloseTo(0,3);
 expect(profileRadius(.18)).toBe(0);
});
