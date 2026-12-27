import * as T from "three";
import {buckle,cordSolver,cuffFitter,axialClearance} from "../../components/game/saga/doll-gear-fit";
import { describe, it, expect } from "vitest";
import { insertionBlock, trainingAccess, lowerClear } from "./doll-equipment";
const item=(state:string)=>({name:"衣物",state});
describe("右侧器具准入",()=>{
  it("没有衣着记录按默认穿好，口部不受下装限制",()=>{
    expect(lowerClear({worn:{}})).toBe(false);
    expect(insertionBlock(undefined,"mouth")).toBeNull();
    expect(lowerClear({off:{bottom:"裙"}})).toBe(true);
  });
  it("下装与内层各自半脱或全脱才放行",()=>{
    for(const a of ["worn","loose","half","off"]) for(const b of ["worn","loose","half","off"]) {
      const ok=[a,b].every(s=>s==="half"||s==="off");
      const state={worn:{bottom:item(a),underwear:item(b)}};
      expect(lowerClear(state)).toBe(ok);
      for(const id of ["insert_plug","insert_dildo","bead_push","insert_beads","anal","vaginal"])
        expect(trainingAccess(state,id)===null).toBe(ok);
      expect(trainingAccess(state,"bead_pull")).toBeNull();
      expect(trainingAccess(state,"remove_insertable")).toBeNull();
    }
  });
  it("同位置须先取出，拉珠可连续推进",()=>{
    const state={worn:{bottom:item("half")},insertables:[{name:"拉珠",where:"rear"}]};
    expect(trainingAccess(state,"insert_plug")).toBeTruthy();
    expect(trainingAccess(state,"bead_push")).toBeNull();
    expect(trainingAccess(state,"insert_dildo")).toBeNull();
  });
});

describe("器具逐帧贴合",()=>{
  it("抬腿转向后连接点仍落在环上",()=>{
    const fit=cuffFitter(T),ankle=new T.Group(),knee=new T.Group();
    const cuff=new T.Mesh(new T.TorusGeometry(.042,.009));
    ankle.position.set(.1,.1,-.04);
    for(let i=0;i<60;i++){
      knee.position.set(.1,.1+.39*Math.cos(i/10),.39*Math.sin(i/10)-.04);
      fit(cuff,ankle,knee,.058,.038);
      const point=buckle(T,cuff,new T.Vector3(-.1,.1,.1),new T.Vector3());
      expect(point.distanceTo(cuff.position)).toBeCloseTo(.038,6);
      expect(cuff.position.distanceTo(ankle.position)).toBeCloseTo(.058,6);
      expect(point.sub(cuff.position).dot(knee.position.clone().sub(ankle.position))).toBeCloseTo(0,6);
    }
  });
  it("绳子绕开障碍且端点不滑动",()=>{
    const mesh=new T.Mesh(),solve=cordSolver(T,mesh,.007);
    const a=new T.Vector3(-.34,.48,0),b=new T.Vector3(.34,.48,0);
    const center=new T.Vector3(0,.48,0);
    solve(a,b,[{center,radius:.15}],new T.Vector3(0,0,1));
    const p=mesh.geometry.attributes.position,v=new T.Vector3();
    for(let i=0;i<p.count;i++){
      v.fromBufferAttribute(p,i);
      expect(v.distanceTo(center)).toBeGreaterThanOrEqual(.149);
      if(i<11||i>=p.count-11) expect(v.distanceTo(i<11?a:b)).toBeCloseTo(.007,5);
    }
    solve(a,a,[],new T.Vector3(0,0,1));
    expect(mesh.visible).toBe(false);
  });
  it("外露件按半径退到皮肤外，离开障碍即复位",()=>{
    const mesh=new T.Mesh(new T.BufferGeometry().setFromPoints([new T.Vector3(0,.9,.07)]));
    const solve=axialClearance(T,mesh),dir=new T.Vector3(0,0,1);
    expect(solve(new T.Vector3(0,.9,.06),dir,.018,.02)).toBeCloseTo(.03,5);
    expect(solve(new T.Vector3(.1,.9,.06),dir,.018,.02)).toBe(.02);
  });
});
