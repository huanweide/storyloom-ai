import { DOLL_TWEAK_AXES, DOLL_TWEAK_DEFAULT, clampTweak, type DollTweak } from "./doll-poses";

// 中断动作时调用者截取正在显示的骨骼。限制单帧跨度，低帧率下仍经过中间姿态。
export function createMotion() {
  let previous: string | undefined, phase = 1;
  const tweak = {...DOLL_TWEAK_DEFAULT};
  return {step(id: string, raw: DollTweak, seconds: number) {
    const dt = Math.max(0,Math.min(.05,seconds));
    const changed = previous !== undefined && id !== previous;
    phase = Math.min(1,(changed ? 0 : phase) + dt/.52);
    const limit = previous === undefined ? 2 : dt*7;
    for (const {id:key} of DOLL_TWEAK_AXES) {
      const target=clampTweak(raw[key]);
      tweak[key]+=Math.max(-limit,Math.min(limit,target-tweak[key]));
    }
    previous=id;
    return {changed, mix:phase*phase*(3-2*phase),tweak};
  }};
}

export function impactDepth(age: number, tool: "hand"|"whip") {
  if(age<0 || age>=.62) return 0;
  return (tool==="hand" ? .012 : .009)*Math.exp(-age*7.2)*Math.cos(25*age);
}
