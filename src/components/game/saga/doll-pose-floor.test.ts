import {describe,it,expect} from "vitest";
import * as T from "three";
import {supportIndices, bindPoseFloor} from "./doll-pose-floor";

describe("模型贴地采样",()=>{
 it("每个关节保留自己的极值，移动手腕后不用重新绑定",()=>{
   const mesh=new T.Mesh(new T.BufferGeometry());
   mesh.geometry.setAttribute("position",new T.Float32BufferAttribute([-1,2,0,1,2,0,0,1,0,0,0,0],3));
   mesh.geometry.setAttribute("skinIndex",new T.Uint16BufferAttribute([0,1,0,0,0,1,0,0,0,1,0,0,0,1,0,0],4));
   mesh.geometry.setAttribute("skinWeight",new T.Float32BufferAttribute([1,0,0,0,1,0,0,0,0,1,0,0,1,0,0,0],4));
   expect(supportIndices(mesh)).toContain(2);
   mesh.name="dollbody";
   const floor=bindPoseFloor(mesh,new T.Vector3());
   expect(floor()).toBe(0);
   mesh.position.y=-.045;mesh.updateMatrixWorld(true);
   expect(floor()).toBeCloseTo(-.045,6);
 });
 it("排除已隐藏的身体、鞋和交互辅助模型",()=>{
   const root=new T.Group();
   const m=new T.Mesh(new T.BoxGeometry(1,1,1));
   m.name="dollbody";root.add(m);
   const fx=m.clone();fx.name="fx.limbPartner";fx.position.y=-1;root.add(fx);
   const shoe=m.clone();shoe.name="outfitboots";shoe.position.y=-.05;root.add(shoe);
   root.updateMatrixWorld(true);
   const floor=bindPoseFloor(root,new T.Vector3());
   expect(floor()).toBeCloseTo(-.55);
   shoe.visible=false;expect(floor()).toBeCloseTo(-.5);
   m.visible=false;expect(floor()).toBe(Infinity);
 });
});
