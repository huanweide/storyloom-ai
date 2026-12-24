/**
 * v3.97.0 · 女偶 v3 细腻表情驱动（复用 VRoid/ARKit 自带 115 个 Face morph targets）
 * 自动驱动：自然随机眨眼、灵动眼球微扫视、以及多档细腻表情混合（calm / shy / aroused / fear / climax / happy / sad）。
 * 无 morph targets 的网格（男偶 / 旧版无形态键模型）自动安全空操作。
 */
export type DollMood = "calm" | "shy" | "aroused" | "fear" | "climax" | "happy" | "sad";

type MorphMesh = import("three").Object3D & {
  isMesh?: boolean;
  morphTargetDictionary?: Record<string, number>;
  morphTargetInfluences?: number[];
};

const MOOD_PRESETS: Record<DollMood, Record<string, number>> = {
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
  update: (dt: number, elapsed: number, mood?: DollMood) => void;
  hasFace: boolean;
}

export function createExpressionDriver(root: import("three").Object3D): ExpressionDriver {
  const targets: Array<{ dict: Record<string, number>; inf: number[] }> = [];
  root.traverse((o) => {
    const m = o as MorphMesh;
    if (m.isMesh && m.morphTargetDictionary && Array.isArray(m.morphTargetInfluences) && m.morphTargetInfluences.length > 0) {
      if ("Fcl_EYE_Close" in m.morphTargetDictionary || "eyeBlinkLeft" in m.morphTargetDictionary || "Blush" in m.morphTargetDictionary) {
        targets.push({ dict: m.morphTargetDictionary, inf: m.morphTargetInfluences });
      }
    }
  });

  if (!targets.length) {
    return { hasFace: false, update: () => {} };
  }

  // 所有受控通道集合，做平滑插值避免切表情僵硬跳变
  const allKeys = new Set<string>([
    "Fcl_EYE_Close", "eyeBlinkLeft", "eyeBlinkRight",
    "eyeLookLeft", "eyeLookRight", "eyeLookUp", "eyeLookDown",
  ]);
  for (const preset of Object.values(MOOD_PRESETS)) {
    for (const k of Object.keys(preset)) allKeys.add(k);
  }
  const current = new Map<string, number>();
  for (const k of allKeys) current.set(k, 0);

  // 自然眨眼状态机（每隔 2.6–5.2s 眨一次，约 20% 概率连眨两次）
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
    update: (dt: number, elapsed: number, mood: DollMood = "calm") => {
      const preset = MOOD_PRESETS[mood] || MOOD_PRESETS.calm;
      const lerpK = Math.min(1, dt * 6.5);

      // 1. 情绪表情通道平滑过渡
      for (const k of allKeys) {
        if (k.startsWith("eyeBlink") || k === "Fcl_EYE_Close" || k.startsWith("eyeLook")) continue;
        let goal = preset[k] ?? 0;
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
      const nextClose = prevClose + (blinkVal - prevClose) * Math.min(1, dt * 18);
      current.set("Fcl_EYE_Close", nextClose);
      setKey("Fcl_EYE_Close", nextClose);
      setKey("eyeBlinkLeft", 0);
      setKey("eyeBlinkRight", 0);

      // 3. 灵动眼神微扫视（仅睁眼时自然飘移）
      const lookScale = mood === "shy" ? 0.35 : mood === "fear" ? 0.55 : 0.24;
      const lx = Math.sin(elapsed * 0.41) * Math.cos(elapsed * 0.19) * lookScale;
      const ly = Math.sin(elapsed * 0.29 + 1.1) * (lookScale * 0.55);
      // 害羞时眼神微微低垂
      const shyBias = mood === "shy" ? -0.22 : 0;
      setKey("eyeLookLeft", lx > 0 ? lx : 0);
      setKey("eyeLookRight", lx < 0 ? -lx : 0);
      setKey("eyeLookUp", ly + shyBias > 0 ? ly + shyBias : 0);
      setKey("eyeLookDown", ly + shyBias < 0 ? -(ly + shyBias) : 0);
    },
  };
}
