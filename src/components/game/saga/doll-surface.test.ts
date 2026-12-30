import {createExpressionDriver,createGesture} from "./doll-expressions";
import {Group,Mesh,Vector3} from "three";
import {surfaceSpot} from "@/components/game/saga/doll-surface";
import {impactMark} from "@/components/game/saga/use-doll-marks";
import {describe,it,expect} from "vitest";
import {addAttireMark} from "@/core/game/mark-heal";
import {defaultAttire,normalizeAttire} from "@/core/game/attire";

describe("自由命中、存档与重载",()=>{
  it("两侧各自记录，大腿、小腿、前后和左右胸互不覆盖",()=>{
    const coords:[string,number,number,number][]=[
      ["左胸",.054,1.215,.135],["右胸",-.054,1.215,.135],["外阴",0,.864,.059],["肛周",0,.899,-.071],
      ["左臀",.073,.88,-.11],["右臀",-.073,.88,-.11],["左腿",.091,.70,.052],["右腿",-.091,.70,.052],
      ["左小腿",.1,.35,-.06],["右小腿",-.1,.35,-.06],
    ];
    let a=defaultAttire();
    for(const [part,x,y,z] of coords){
      const spot=surfaceSpot(new Vector3(x,y,z));
      const hit=impactMark("whip",{spot,count:1,point:[x,y,z]});
      expect(hit.part).toBe(part);
      for(let i=0;i<3;i++)a=addAttireMark(a,hit).attire;
    }
    const marks=normalizeAttire(JSON.parse(JSON.stringify(a))).marks!;
    expect(marks.map(m=>m.part)).toEqual(coords.map(p=>p[0]));
    expect(marks.every(m=>m.grade==="heavy"&&m.traces?.length===3)).toBe(true);
  });
});

describe("表情与姿态过渡",()=>{
  it("眨眼只闭单侧，微嗔和低头可平滑复位",()=>{
    const face=new Mesh();
    face.morphTargetDictionary={Fcl_EYE_Close_L:0,Fcl_EYE_Close:1,Fcl_BRW_Angry:2};
    const weights=face.morphTargetInfluences=[0,0,0];
    const driver=createExpressionDriver(face),gesture=createGesture();
    for(let i=0;i<30;i++)driver.update(1/60,i/60,"wink");
    expect(weights[0]).toBeGreaterThan(.75);
    expect(weights[1]).toBe(0);
    for(let i=30;i<60;i++)driver.update(1/60,i/60,"pout");
    expect(weights[2]).toBeGreaterThan(.6);
    expect(weights[0]).toBeLessThan(.05);
    expect(gesture("shy",1,.1).x).toBeGreaterThan(2);
    for(let i=60;i<120;i++){driver.update(1/60,i/60,"calm");gesture("auto",i/60,1/60)}
    expect(weights[2]).toBeLessThan(.01);
    expect(Math.abs(gesture("auto",2,.01).x)).toBeLessThan(.01);
    expect(createExpressionDriver(new Group()).hasFace).toBe(false);
  });
});
