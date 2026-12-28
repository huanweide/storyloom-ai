import { describe, expect, it } from "vitest";
import * as T from "three";
import { makeDrape, skirtEnvelope } from "../../components/game/saga/doll-drape";
import { lingeriePlanFromAttire } from "./doll-lingerie";

describe("裙摆与贴身衣料", () => {
  it("左腿顶起只改变接触侧，收腿后不会保留上一帧的形状", () => {
    const rows = Float32Array.from({length:21},(_,i)=>.096-.012*i);
    const planes=new Float32Array(21*32);
    const p=new Float32Array([.16,-.048,0,-.14,-.048,0]);
    skirtEnvelope(p,rows,planes);
    expect(planes[12*32]).toBeCloseTo(.16);
    expect(planes[12*32+16]).toBeCloseTo(.14);
    p[0]=.09;
    skirtEnvelope(p,rows,planes);
    expect(planes[12*32]).toBeCloseTo(.09);
    expect(planes[12*32+16]).toBeCloseTo(.14);
    expect(planes[0]).toBe(0);
  });
  it("旧模型缺少骨骼时保留原裙子",()=>{
    const skirt=new T.Group(), original=new T.Mesh();
    skirt.add(original);
    expect(makeDrape(T,new T.Group(),skirt)).toBeNull();
    expect(original.visible).toBe(true);
  });
  it("薄纱裙穿好、半褪、脱下均保留贴身层，单独脱下贴身层才消失",()=>{
    for (const state of ["worn","loose","half","off"]) {
      const bottom={name:"纱裙",state};
      const plan=lingeriePlanFromAttire({worn:{bottom,underwear:{name:"粉色三角亵裤"}}});
      expect(plan.panty).toMatchObject({kind:"brief",visible:true,tint:"#e79cb0"});
      expect(lingeriePlanFromAttire({worn:{bottom,underwear:{name:"亵裤",state:"off"}}}).panty).toBeNull();
    }
  });
});
