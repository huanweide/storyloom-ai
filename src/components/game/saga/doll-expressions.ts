/**
 * v3.97.0 · 女偶 v3 细腻表情驱动（复用 VRoid/ARKit 自带 115 个 Face morph targets）
 * 自动驱动：自然随机眨眼、灵动眼球微扫视、以及多档细腻表情混合（calm / shy / aroused / fear / climax / happy / sad）。
 * 无 morph targets 的网格（男偶 / 旧版无形态键模型）自动安全空操作。
 */
export type DollMood = "calm" | "shy" | "aroused" | "fear" | "climax" | "happy" | "sad" | "wink" | "pout" | "glance" | "curious";

export const DOLL_GESTURES={auto:"随状态",happy:"笑意",wink:"俏皮眨眼",curious:"歪头",pout:"微嗔",shy:"害羞",glance:"回眸",aroused:"妩媚"} as const;
export type DollGesture=keyof typeof DOLL_GESTURES;
export function createGesture(){
  let x=0,y=0,z=0;
  return (m:DollGesture,t:number,dt:number)=>{
    const a=1-Math.exp(-Math.min(.15,dt)*7),s=Math.sin(t*2.2);
    const nod=m==="shy"?8+2*s:m==="happy"?-3+2*s:m==="pout"?-4:m==="glance"?4:m==="aroused"?-5+s:0;
    const turn=m==="glance"?21+6*s:m==="pout"?-12-3*s:m==="shy"?9:m==="curious"?-6:m==="aroused"?11+4*s:0;
    const tilt=m==="curious"?13+3*s:m==="wink"?-9+2*s:m==="shy"?-7:m==="glance"?-5:m==="aroused"?6:0;
    x+=(nod-x)*a;y+=(turn-y)*a;z+=(tilt-z)*a;
    return {x,y,z};
  };
}

type MorphMesh = import("three").Object3D & {
  isMesh?: boolean;
  morphTargetDictionary?: Record<string, number>;
  morphTargetInfluences?: number[];
};

const MOOD_PRESETS: Record<DollMood, Record<string, number>> = {
  wink: {Fcl_EYE_Close_L:1,Fcl_BRW_Fun:.52,Fcl_MTH_Joy:.68,Blush:.45},
  curious: {Fcl_BRW_Surprised:.54,Fcl_EYE_Surprised:.28,Fcl_MTH_O:.26,Blush:.21},
  pout: {Fcl_BRW_Angry:.68,Fcl_EYE_Angry:.34,Fcl_MTH_Down:.29,Fcl_MTH_U:.38,Blush:.46},
  glance: {Fcl_EYE_Fun:.33,Fcl_MTH_Up:.4,Fcl_BRW_Fun:.35,Blush:.43},
  calm: {
    Fcl_MTH_Joy: 0.16,
    mouthSmileLeft: 0.12,
    mouthSmileRight: 0.12,
    Blush: 0.12,
    Fcl_BRW_Fun: 0.08,
  },
  happy: {
    Fcl_EYE_Joy: 0.55,
    Fcl_MTH_Joy: 0.65,
    Fcl_BRW_Joy: 0.45,
    Blush: 0.35,
    cheekSquintLeft: 0.4,
    cheekSquintRight: 0.4,
  },
  shy: {
    Blush: 0.72,
    Fcl_BRW_Sorrow: 0.32,
    Fcl_MTH_Small: 0.25,
    Fcl_EYE_Fun: 0.18,
    eyeSquintLeft: 0.22,
    eyeSquintRight: 0.22,
    mouthPressLeft: 0.18,
    mouthPressRight: 0.18,
  },
  aroused: {
    Blush: 0.85,
    Mark_Sweat: 0.35,
    Fcl_BRW_Sorrow: 0.42,
    Fcl_EYE_Sorrow: 0.26,
    Fcl_MTH_A: 0.22,
    jawOpen: 0.16,
    mouthPucker: 0.18,
    eyeSquintLeft: 0.3,
    eyeSquintRight: 0.3,
  },
  fear: {
    Fcl_BRW_Sorrow: 0.62,
    Fcl_BRW_Surprised: 0.25,
    Fcl_EYE_Surprised: 0.45,
    eyeWideLeft: 0.4,
    eyeWideRight: 0.4,
    Mark_Sweat: 0.55,
    Fcl_MTH_Sorrow: 0.38,
    jawOpen: 0.15,
  },
  climax: {
    Blush: 1.0,
    Mark_Sweat: 0.7,
    Mark_Tears: 0.45,
    Fcl_EYE_Close: 0.88,
    Fcl_BRW_Sorrow: 0.72,
    Fcl_MTH_O: 0.35,
    jawOpen: 0.46,
    mouthFrownLeft: 0.12,
    mouthFrownRight: 0.12,
  },
  sad: {
    Fcl_BRW_Sorrow: 0.65,
    Fcl_EYE_Sorrow: 0.5,
    Fcl_MTH_Sorrow: 0.42,
    Mark_Tears: 0.35,
    Blush: 0.2,
  },
};

export interface ExpressionDriver {
  update: (dt: number, elapsed: number, mood?: DollMood,gaze?:{x:number;y:number;blink?:number;shy?:number}) => void;
  hasFace: boolean;
}

export function createExpressionDriver(root: import("three").Object3D): ExpressionDriver {
  const targets: Array<{ dict: Record<string, number>; inf: number[] }> = [];
  root.traverse((o) => {
    const m = o as MorphMesh;
    if (m.isMesh && m.morphTargetDictionary && Array.isArray(m.morphTargetInfluences) && m.morphTargetInfluences.length > 0) {
      if ("eyeLookOutLeft" in m.morphTargetDictionary || "Fcl_EYE_Close" in m.morphTargetDictionary || "eyeBlinkLeft" in m.morphTargetDictionary || "Blush" in m.morphTargetDictionary) {
        targets.push({ dict: m.morphTargetDictionary, inf: m.morphTargetInfluences });
      }
    }
  });

  if (!targets.length) {
    return { hasFace: false, update: () => {} };
  }

  // 所有受控通道集合，做平滑插值避免切表情僵硬跳变
  const allKeys = new Set<string>([
    "Fcl_BRW_Sorrow","Fcl_MTH_Up","Fcl_EYE_Fun", "Fcl_EYE_Close", "eyeBlinkLeft", "eyeBlinkRight",
    "eyeLookLeft", "eyeLookRight", "eyeLookUp", "eyeLookDown",
  ]);
  for (const preset of Object.values(MOOD_PRESETS)) {
    for (const k of Object.keys(preset)) allKeys.add(k);
  }
  const current = new Map<string, number>();
  for (const k of allKeys) current.set(k, 0);

  // 自然眨眼状态机（每隔 2.6–5.2s 眨一次，约 20% 概率连眨两次）
  let since=0,lastMood:DollMood="calm";
  let nextBlinkAt = 2.4;
  let blinkStart = -1;
  let blinkDur = 0.16;
  let doubleQueued = false;

  const setKey = (k: string, v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    for (const t of targets) {
      const idx = t.dict[k];
      if (idx !== undefined && idx >= 0 && idx < t.inf.length) {
        t.inf[idx] = clamped;
      }
    }
  };

  return {
    hasFace: true,
    update: (dt: number, elapsed: number, mood: DollMood = "calm",gaze) => {
      if(mood!==lastMood){lastMood=mood;since=0}
      since+=dt;
      const preset = MOOD_PRESETS[mood] || MOOD_PRESETS.calm;
      const lerpK = Math.min(1, dt * 6.5);

      // 1. 情绪表情通道平滑过渡
      for (const k of allKeys) {
        if (k.startsWith("eyeBlink") || k === "Fcl_EYE_Close" || k.startsWith("eyeLook")) continue;
        let goal = preset[k] ?? 0;
        if(gaze?.shy&&mood!=="climax"&&mood!=="fear"){
          const level=gaze.shy;
          if(k==="Blush")goal=Math.max(goal,level*.73);
          if(k==="Fcl_BRW_Sorrow")goal+=level*.34;
          if(k==="Fcl_MTH_Up")goal+=level*.16;
          if(k==="Fcl_EYE_Fun")goal+=level*.19;
        }
        if(k==="Fcl_EYE_Close_L" && mood==="wink"){
          const u=since%2.64;
          goal=Math.min(1,Math.max(0,Math.min((u-.11)*11,(.78-u)*7)));
        }
        // 呼吸微动：轻微唇部开合 & 腮红呼吸感
        if (mood === "aroused" && k === "jawOpen") goal += 0.08 * Math.max(0, Math.sin(elapsed * 3.4));
        if (mood === "climax" && k === "jawOpen") goal += 0.14 * Math.max(0, Math.sin(elapsed * 5.2));
        if (mood === "calm" && k === "mouthSmileLeft") goal += 0.03 * Math.sin(elapsed * 0.65);
        if (mood === "calm" && k === "mouthSmileRight") goal += 0.03 * Math.sin(elapsed * 0.65);
        const prev = current.get(k) ?? 0;
        const next = prev + (goal - prev) * lerpK;
        current.set(k, next);
        setKey(k, next);
      }

      // 2. 自然眨眼（高潮时常闭）
      let blinkVal = preset.Fcl_EYE_Close ?? 0;
      if (blinkVal < 0.5) {
        if (blinkStart < 0 && elapsed >= nextBlinkAt) {
          blinkStart = elapsed;
          blinkDur = 0.14 + ((Math.sin(elapsed * 13.7) * 0.5 + 0.5) * 0.06);
        }
        if (blinkStart >= 0) {
          const u = (elapsed - blinkStart) / blinkDur;
          if (u >= 1) {
            blinkStart = -1;
            if (doubleQueued) {
              doubleQueued = false;
              nextBlinkAt = elapsed + 0.12;
            } else {
              const r = Math.sin(elapsed * 7.13) * 0.5 + 0.5;
              doubleQueued = r > 0.78;
              nextBlinkAt = elapsed + 2.6 + r * 2.6;
            }
          } else {
            // 快闭慢开，像真人眨眼
            const w = u < 0.4 ? u / 0.4 : 1 - (u - 0.4) / 0.6;
            blinkVal = Math.max(blinkVal, w * w * (3 - 2 * w));
          }
        }
      }
      const prevClose = current.get("Fcl_EYE_Close") ?? 0;
      const nextClose = Math.max(gaze?.blink??0,prevClose + (blinkVal - prevClose) * Math.min(1, dt * 18));
      current.set("Fcl_EYE_Close", nextClose);
      setKey("Fcl_EYE_Close", nextClose);
      setKey("Fcl_EYE_Close_L",(current.get("Fcl_EYE_Close_L")||0)*(1-nextClose));
      setKey("eyeBlinkLeft", 0);
      setKey("eyeBlinkRight", 0);

      // 3. 灵动眼神微扫视（仅睁眼时自然飘移）
      const lookScale = mood === "shy" ? 0.35 : mood === "fear" ? 0.55 : 0.24;
      const lx = Math.sin(elapsed * 0.41) * Math.cos(elapsed * 0.19) * lookScale;
      const ly = Math.sin(elapsed * 0.29 + 1.1) * (lookScale * 0.55);
      // 害羞时眼神微微低垂
      const shyBias = mood === "shy" ? -0.22 : 0;
      // v3 的双眼分别绑定内收、外展和上下转动，不依赖通用眼球通道。
      const open=1-nextClose;
      const weight=1-Math.min(1,Math.hypot(gaze?.x||0,gaze?.y||0)*4);
      const h=Math.max(-1,Math.min(1,lx*.35*weight+(gaze?.x||0)*1.08))*open;
      const v=Math.max(-.94,Math.min(.94,(ly+shyBias)*weight+(gaze?.y||0)*1.04))*open;
      for(const side of ["Left","Right"]){
        const outward=side==="Left"?h:-h;
        setKey("eyeLookOut"+side,Math.max(0,outward));
        setKey("eyeLookIn"+side,Math.max(0,-outward));
        setKey("eyeLookUp"+side,Math.max(0,v));
        setKey("eyeLookDown"+side,Math.max(0,-v));
      }
      setKey("eyeLookLeft", lx > 0 ? lx : 0);
      setKey("eyeLookRight", lx < 0 ? -lx : 0);
      setKey("eyeLookUp", ly + shyBias > 0 ? ly + shyBias : 0);
      setKey("eyeLookDown", ly + shyBias < 0 ? -(ly + shyBias) : 0);
    },
  };
}
