import {describe,it,expect} from "vitest";
import {pinkLayersFromAttire} from "./pink-layers";
import {createMotion, impactDepth} from "./doll-motion";
import {DOLL_TWEAK_DEFAULT as zero} from "./doll-poses";
describe("动作连续性",()=>{
  it("切姿和中途改选都从上帧接续，掉帧也不跳过中间动作",()=>{
    const m=createMotion();
    expect(m.step("lie_side",zero,.05).mix).toBe(1);
    expect(m.step("side_legs",zero,.5).mix).toBeLessThan(.1);
    expect(m.step("kneel_forward",zero,.05).changed).toBe(true);
    for(let i=0;i<24;i++)m.step("kneel_forward",zero,1/30);
    expect(m.step("kneel_forward",zero,.02).mix).toBe(1);
  });
  it("拉满后反向有速度上限，非数值回零",()=>{
    const m=createMotion();
    m.step("none",{...zero,legs:1},.05);
    expect(m.step("none",{...zero,legs:-1},.033).tweak.legs).toBeGreaterThan(.5);
    for(let i=0;i<10;i++)m.step("none",{...zero,legs:Number.NaN},.05);
    expect(m.step("none",zero,.05).tweak.legs).toBe(0);
  });
  it("按压从接触帧开始，随后回弹并消退",()=>{
    expect(impactDepth(0,"hand")).toBeGreaterThan(.006);
    expect(impactDepth(.13,"hand")).toBeLessThan(0);
    expect(impactDepth(1,"whip")).toBe(0);
  });
});

describe("外套与穿戴记录",()=>{
  it("轻甲优先，脱去轻甲后回到棉外套，脱完不回填",()=>{
    const outer={name:"粉色棉外套"};
    expect(pinkLayersFromAttire({worn:{outer,armor:{name:"青色轻甲"}}})).toMatchObject({puffer:true,outerStyle:"armor"});
    expect(pinkLayersFromAttire({worn:{outer,armor:{name:"青色轻甲",state:"off"}}})).toMatchObject({puffer:true,outerStyle:"quilt"});
    expect(pinkLayersFromAttire({worn:{},off:{outer:"外套"}})).toMatchObject({puffer:false,nude:true});
  });
});
