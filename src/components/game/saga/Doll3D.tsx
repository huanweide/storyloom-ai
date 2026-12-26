"use client";
/**
 * 布偶 · 3D 小人（v3.72.0）
 * 资源：Quaternius CC0 —— Universal Base Characters + Modular Fantasy Outfits (Ranger) + Universal Animation Library。
 * 合成在 storyloom-upgrade/asset-pipeline/build_dolls.py：一套 65 骨布偶，8 段动作，可整件穿脱。
 * v3.79 起女偶换成 pink-vtuber（CC0，511 骨 VRoid 骨架）：自带开衫/羽绒服/短裙/鞋袜与素体；
 * 脱衣时隐藏 Puffer/Cardigan/Skirt/Choker 与鞋，Body 肤色贴图换成重绘的 /dolls/doll-female-nude.png
 * （乳晕/乳头、外阴、肛门），动作在 JS 里按 VRoid 骨骼程序化驱动；男偶仍走 Quaternius 65 骨 GLB。
 * 全部资源在 /public/dolls，本地无外链。three 已在 Storyloom 依赖里，动态载入，不增包。
 */
import { useEffect, useRef, useState } from "react";
import type { AnimationAction, AnimationMixer, Object3D, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer } from "three";
import { PINK_LAYER_OPTIONS, pinkLayersFromAttire, type DollAttireLike, type HosieryStyle, type PinkShowcaseLayers } from "@/core/game/pink-layers";
import { lingeriePlanKey, type DollLingeriePlan } from "@/core/game/doll-lingerie";
import {
  FOOT_POSE_ANGLES,
  FOOT_POSE_OPTIONS,
  M_SPREAD_HIP_DROP,
  M_SPREAD_ROTATIONS,
  easeStepRealtime,
  type DollFootPose,
} from "@/core/game/doll-foot-pose";
import { FOOT_SHAPES, FREE_POSES, FREE_POSE_OPTIONS, DOLL_TWEAK_AXES, DOLL_TWEAK_DEFAULT, tweakRotations, type DollTweak, type FreePoseId } from "@/core/game/doll-poses";
import { femaleDollOrder, loadFemaleDoll, readFemaleDollPref, type FemaleDollVer } from "./doll-assets";
import { applyAnimeLook } from "./doll-anime-look";
import { createExpressionDriver, type DollMood } from "./doll-expressions";
import { isDollSfxEnabled, setDollSfxEnabled, playSlap, playVoice, playStrikeSfx, type VoiceMood } from "@/core/game/doll-sfx";
export type { DollAttireLike, PinkShowcaseLayers } from "@/core/game/pink-layers";

export type DollAnim = "Idle_Loop" | "Walk_Loop" | "Idle_Talking_Loop" | "Dance_Loop" | "Sitting_Idle_Loop";

/** v3.106.0：头部染发色板（"" = 原色；写 localStorage 记住，按发丝贴图明度重染） */
export const HAIR_TINT_OPTIONS: Array<{ id: string; label: string; hex: string }> = [
  { id: "base", label: "原色", hex: "" },
  { id: "ink", label: "墨黑", hex: "#26242b" },
  { id: "chestnut", label: "栗棕", hex: "#7b4a33" },
  { id: "crimson", label: "绯红", hex: "#b23a48" },
  { id: "sakura", label: "樱粉", hex: "#e8a0b4" },
  { id: "silver", label: "银白", hex: "#d9dde3" },
  { id: "moon", label: "月金", hex: "#d9b56b" },
  { id: "wisteria", label: "紫藤", hex: "#8a6cc0" },
  { id: "mist", label: "雾蓝", hex: "#5f7fa8" },
];
const HAIR_TINT_KEY = "doll.hairTint";
const readHairTintPref = (): string => {
  try {
    const v = localStorage.getItem(HAIR_TINT_KEY);
    return v && /^#[0-9a-fA-F]{6}$/.test(v) ? v : "";
  } catch {
    return "";
  }
};
const writeHairTintPref = (hex: string) => {
  try {
    if (hex) localStorage.setItem(HAIR_TINT_KEY, hex);
    else localStorage.removeItem(HAIR_TINT_KEY);
  } catch {
    /* 忽略隐私模式 */
  }
};

/** v3.107.0：手动落手可自定义的拍打部位（auto = 点哪打哪；其余 = 锁定骨面落点） */
export type StrikeSpot = "buttL" | "buttR" | "butt" | "back" | "thighL" | "thighR";
export type StrikeSpotChoice = StrikeSpot | "auto";
export const STRIKE_SPOT_OPTIONS: ReadonlyArray<{ id: StrikeSpotChoice; label: string; hint: string }> = [
  { id: "auto", label: "自由", hint: "点哪打哪：射线打到身上哪个部位就落在哪" },
  { id: "buttL", label: "左臀", hint: "锁定左臀瓣：点画布任意处都打在左臀（不用瞄准）" },
  { id: "buttR", label: "右臀", hint: "锁定右臀瓣：点画布任意处都打在右臀" },
  { id: "butt", label: "臀中", hint: "锁定臀心（臀缝上方）" },
  { id: "back", label: "背", hint: "锁定后背（肩胛一带）" },
  { id: "thighL", label: "左腿", hint: "锁定左大腿后侧" },
  { id: "thighR", label: "右腿", hint: "锁定右大腿后侧" },
];

const ANIM_OPTIONS: Array<{ id: DollAnim; label: string; hint: string }> = [
  { id: "Idle_Loop", label: "摆动", hint: "原地待机，重心轻轻摆动" },
  { id: "Idle_Talking_Loop", label: "说话", hint: "一边比划一边说话" },
  { id: "Walk_Loop", label: "走走", hint: "原地迈步走" },
  { id: "Dance_Loop", label: "起舞", hint: "跳一段舞" },
  { id: "Sitting_Idle_Loop", label: "坐下", hint: "坐下歇着" },
];
type WearState = "full" | "unstrapped" | "undressed";
const WEAR_OPTIONS: Array<{ id: WearState; label: string; hint: string }> = [
  { id: "full", label: "穿好", hint: "整套穿好" },
  { id: "unstrapped", label: "卸护具", hint: "卸下兜帽、护肩、护臂、腰带与护膝" },
  { id: "undressed", label: "裸体", hint: "去掉全部衣装，全裸素体" },
];
const ALL_OUTFIT = ["outfit.hood", "outfit.pauldrons", "outfit.bracers", "outfit.belt", "outfit.kneepads", "outfit.boots", "outfit.torso", "outfit.legs", "outfit.arms"];
const ACCESSORY = new Set(["outfit.hood", "outfit.pauldrons", "outfit.bracers", "outfit.belt", "outfit.kneepads"]);

function animForPose(pose?: string): DollAnim {
  return pose === "sit" ? "Sitting_Idle_Loop" : "Idle_Loop";
}

const FOOT_POSE_PREF_KEY = "storyloom_foot_pose";
function readFootPosePref(): DollFootPose {
  if (typeof window === "undefined") return "flat";
  try {
    const v = window.localStorage.getItem(FOOT_POSE_PREF_KEY);
    if (v === "flat" || v === "relaxed" || v === "pointed") return v;
  } catch {
    /* ignore */
  }
  return "flat";
}
function writeFootPosePref(v: DollFootPose) {
  try {
    window.localStorage.setItem(FOOT_POSE_PREF_KEY, v);
  } catch {
    /* ignore */
  }
}

const HOSIERY_TEX_VER = "?v=peach_g2_feetproto";

function findNode(root: Object3D, name: string): Object3D | undefined {
  // GLTFLoader 会把节点名里的 . 和空格 sanitize 掉（doll.body → dollbody），这里统一去掉分隔符比对
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const target = norm(name);
  let found: Object3D | undefined;
  root.traverse((o) => {
    if (found) return;
    if (o.name === name || norm(o.name) === target) found = o;
  });
  return found;
}

export function Doll3D({
  gender,
  pose,
  side = "front",
  attire,
  showcase = true,
  stage = "ward",
  restraints = [],
  insertables = [],
  wounds = [],
  fearLevel = 0,
  arousal = 0,
  hideControls = false,
  reactionPulse = "none",
  pulseKey = 0,
  contactMove = "none",
  contactKey = 0,
  penetrateMove = "none",
  penetrateKey = 0,
  footPose,
  onImpact,
  freePose,
  footShape,
  tweak,
}: {
  gender: "female" | "male";
  pose?: string;
  side?: "front" | "back";
  attire?: DollAttireLike | null;
  showcase?: boolean;
  /** ward=梳妆阁暖瓷展台（默认）；dungeon=暗牢冷石火光地牢 */
  stage?: "ward" | "dungeon";
  /** 实时束缚列表：rope/bound/wrist/ankle/blindfold/collar/leash/suspension/spreader/gag */
  restraints?: string[];
  /** 实时体内物列表：rear 玉塞/肛塞/拉珠等（depth=1..5 表示拉珠塞入节数） */
  insertables?: Array<{ where: string; name: string; depth?: number }>;
  /** 伤残/断肢列表（同 LimbFigure 语义） */
  wounds?: Array<{ part: string; kind: string }>;
  /** 恐惧值 0–100：≥55 轻颤、≥75 急促发抖低头 */
  fearLevel?: number;
  /** 性欲 / 高潮值 0–100：男偶驱动生殖器软硬与尺寸平滑变化 */
  arousal?: number;
  /** 暗牢模式下隐藏日常「起舞/走走」控制条，保留纯净画面 */
  hideControls?: boolean;
  /** v3.89：瞬时反应动画信号（climax 高潮弓背微颤 / hit 受击回弹 / shiver 惊颤 / spank 掌责 / whip 鞭打） */
  reactionPulse?: "none" | "climax" | "hit" | "shiver" | "spank" | "whip";
  pulseKey?: number;
  /** v3.103：女施主手 / 足的虚空接触动画（foot=足交丝足虚踏 / hand=手交·撸动套弄；仅男偶裸体时可见） */
  contactMove?: "none" | "foot" | "hand";
  contactKey?: number;
  /** v3.103.3：被插入的独立肉棒模块（仅女偶裸体时可见；vagina=前穴 / anus=后穴） */
  penetrateMove?: "none" | "vagina" | "anus";
  penetrateKey?: number;
  /** 打屁股/鞭打落痕回调（供衣柜把掌印/鞭痕写回人物卡） */
  onImpact?: (tool: "hand" | "whip", info?: { spot: string; count: number }) => void;
  /** v3.103.0：自由姿态库（高收益曲线姿态 / 男偶惩罚态） */
  freePose?: FreePoseId;
  /** v3.103.0：足部形态键（叠加在任意姿态上） */
  footShape?: keyof typeof FOOT_SHAPES;
  /** v3.103.0：女偶足部三档姿态（默认 flat 零回归；不传时读本地偏好并允许控制条切换） */
  footPose?: DollFootPose;
  /** v3.105.0：姿态微调（7 轴 -1..1；不传时用控制条里的本地滑杆） */
  tweak?: Partial<DollTweak>;
}) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [anim, setAnim] = useState<DollAnim>(() => animForPose(pose));
  // v3.75.0：布偶只是素体人台，不穿任何衣装；衣装由妆阁的衣装槽位单独展示。
  const [wear, setWear] = useState<WearState>("undressed");
  const [nudeReady, setNudeReady] = useState(false);
  // 知识库占位腿袜快捷预览覆盖（null = 跟随 attire.worn.hosiery 自动识别）
  const [hosieryOverride, setHosieryOverride] = useState<HosieryStyle | null>(null);
  // v3.103.0：玉足三档姿态 + M 字开腿预览（仅女偶，默认 flat / 关，零回归）
  const [localFootPose, setLocalFootPose] = useState<DollFootPose>(() => readFootPosePref());
  const [mSpread, setMSpread] = useState(false);
  const activeFootPose: DollFootPose = footPose ?? localFootPose;
  const footPoseRef = useRef<DollFootPose>(activeFootPose);
  footPoseRef.current = activeFootPose;
  const mSpreadRef = useRef(false);
  mSpreadRef.current = mSpread;
  const [localFreePose, setLocalFreePose] = useState<FreePoseId>("none");
  const [localFootShape, setLocalFootShape] = useState<keyof typeof FOOT_SHAPES | "">("");
  const activeFreePose: FreePoseId = freePose ?? localFreePose;
  const activeFootShape = footShape ?? localFootShape;
  const freePoseRef = useRef<FreePoseId>(activeFreePose);
  freePoseRef.current = activeFreePose;
  const footShapeRef = useRef<keyof typeof FOOT_SHAPES | "">(activeFootShape);
  footShapeRef.current = activeFootShape;
  // v3.105.0：姿态微调（7 轴滑杆） + 手动责罚（手/鞭点选落手） + 痕记计数
  const [localTweak, setLocalTweak] = useState<DollTweak>({ ...DOLL_TWEAK_DEFAULT });
  const activeTweak: DollTweak = tweak ? { ...DOLL_TWEAK_DEFAULT, ...tweak } : localTweak;
  const tweakRef = useRef<DollTweak>(activeTweak);
  tweakRef.current = activeTweak;
  const [strikeTool, setStrikeTool] = useState<"hand" | "whip" | null>(null);
  const strikeToolRef = useRef<"hand" | "whip" | null>(null);
  strikeToolRef.current = strikeTool;
  // v3.107.0：落点部位（auto=点哪打哪；其余=锁定骨架上的固定落点）
  const [strikeSpot, setStrikeSpot] = useState<StrikeSpotChoice>("auto");
  const strikeSpotRef = useRef<StrikeSpotChoice>("auto");
  strikeSpotRef.current = strikeSpot;
  const [strikeCount, setStrikeCount] = useState(0);
  // v3.107.0：音效开关（Web Audio 合成拍击 + 男女声短音效；偏好写 localStorage）
  const [sfxOn, setSfxOn] = useState(true);
  useEffect(() => { setSfxOn(isDollSfxEnabled()); }, []);
  const toggleSfx = () => {
    const next = !sfxOn;
    setSfxOn(next);
    setDollSfxEnabled(next);
    // v3.109.2：声音跟人偶性别走 —— 女偶只有女声，男偶只有男声
    if (next) playVoice(gender === "female" ? "female" : "male", "soft");
  };
  const onImpactRef = useRef(onImpact);
  onImpactRef.current = onImpact;
  const attireRef = useRef(attire);
  attireRef.current = attire;
  // v3.103.0：衣柜效果演示（掌责/鞭打/高潮/惊颤），本地实时触发 3D 动画
  const [demoSeq, setDemoSeq] = useState(0);
  const [demoKind, setDemoKind] = useState<"none" | "spank" | "whip" | "climax" | "shiver">("none");
  const fireDemo = (k: "spank" | "whip" | "climax" | "shiver") => {
    setDemoKind(k);
    setDemoSeq((n) => n + 1);
    if (k === "spank" || k === "whip") onImpact?.(k === "spank" ? "hand" : "whip", { spot: "butt", count: 0 });
    // v3.107.0：演示也带音效（拍击声 + 人声反应）；v3.109.2 声音按人偶性别走（女偶女声、男偶男声）
    const vg: "female" | "male" = gender === "female" ? "female" : "male";
    if (k === "spank") playStrikeSfx("hand", vg, vg === "female" ? "gasp" : "soft", 1.25);
    else if (k === "whip") playStrikeSfx("whip", vg, "gasp", 1.4);
    else if (k === "climax") playVoice(vg, "climax");
    else if (k === "shiver") playVoice(vg, "soft");
  };
  // v3.106.0：头部染发
  const [localHairTint, setLocalHairTint] = useState<string>(() => readHairTintPref());
  const hairTintRef = useRef<string>(localHairTint);
  hairTintRef.current = localHairTint;
  const layers = pinkLayersFromAttire(attire);
  const effectiveHosiery: HosieryStyle = hosieryOverride ?? layers.hosieryStyle;
  const layerStates = layers.layerStates;
  const lingerieSig = lingeriePlanKey(layers.lingerie);
  const layersKey = `${+layers.puffer}${+layers.cardigan}${+layers.skirt}${+layers.shoes}${+layers.hosiery}${effectiveHosiery}${+layers.accessory}${layers.heldWeapon}|${layerStates.puffer}${layerStates.cardigan}${layerStates.skirt}${layerStates.shoes}${layerStates.hosiery}${layerStates.accessory}|${+layers.topOn}${+layers.bottomOn}${layers.topState}${layers.bottomState}|${lingerieSig}|${layers.tints.puffer || ""},${layers.tints.cardigan || ""},${layers.tints.skirt || ""}`;
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const effectiveHosieryRef = useRef<HosieryStyle>(effectiveHosiery);
  effectiveHosieryRef.current = effectiveHosiery;
  const poseRef = useRef<string>(pose || "stand");
  poseRef.current = pose || "stand";
  const restraintsRef = useRef<string[]>(restraints);
  restraintsRef.current = restraints;
  const insertablesRef = useRef<Array<{ where: string; name: string; depth?: number }>>(insertables);
  insertablesRef.current = insertables;
  const woundsRef = useRef<Array<{ part: string; kind: string }>>(wounds);
  woundsRef.current = wounds;
  const fearRef = useRef<number>(fearLevel);
  fearRef.current = fearLevel;
  const arousalRef = useRef<number>(arousal);
  arousalRef.current = arousal;
  const pulseRef = useRef<{ kind: "none" | "climax" | "hit" | "shiver" | "spank" | "whip"; startAt: number; key: number }>({ kind: "none", startAt: -999, key: -1 });
  const impactKeyRef = useRef(-1);
  useEffect(() => {
    if (reactionPulse && reactionPulse !== "none" && pulseKey !== pulseRef.current.key) {
      pulseRef.current = { kind: reactionPulse, startAt: -1, key: pulseKey };
      if (reactionPulse === "spank" || reactionPulse === "whip") impactKeyRef.current = pulseKey;
      // v3.107.0：剧情驱动的受击/高潮也带音效（女偶用女声、男偶用男声）
      if (gender === "female") {
        if (reactionPulse === "spank") playStrikeSfx("hand", "female", "gasp");
        else if (reactionPulse === "whip") playStrikeSfx("whip", "female", "gasp", 1.25);
        else if (reactionPulse === "climax") playVoice("female", "climax");
        else if (reactionPulse === "hit" || reactionPulse === "shiver") playVoice("female", "soft");
      } else {
        if (reactionPulse === "spank") playStrikeSfx("hand", "male", "soft");
        else if (reactionPulse === "whip") playStrikeSfx("whip", "male", "gasp");
        else if (reactionPulse === "climax") playVoice("male", "climax");
        else if (reactionPulse === "hit" || reactionPulse === "shiver") playVoice("male", "soft");
      }
    }
  }, [reactionPulse, pulseKey, gender]);
  useEffect(() => {
    if (demoKind !== "none" && demoSeq > 0) {
      pulseRef.current = { kind: demoKind, startAt: -1, key: 100000 + demoSeq };
      if (demoKind === "spank" || demoKind === "whip") impactKeyRef.current = 100000 + demoSeq;
    }
  }, [demoKind, demoSeq]);
  const stageRef = useRef<"ward" | "dungeon">(stage);
  stageRef.current = stage;

  const contactRef = useRef<{ kind: "none" | "foot" | "hand"; key: number }>({ kind: "none", key: -1 });
  useEffect(() => {
    contactRef.current = { kind: contactMove && contactMove !== "none" ? contactMove : "none", key: contactKey };
  }, [contactMove, contactKey]);
  const penetrateRef = useRef<{ kind: "none" | "vagina" | "anus"; key: number }>({ kind: "none", key: -1 });
  useEffect(() => {
    penetrateRef.current = { kind: penetrateMove && penetrateMove !== "none" ? penetrateMove : "none", key: penetrateKey };
  }, [penetrateMove, penetrateKey]);
  const apiRef = useRef<{
    play: (name: DollAnim) => void;
    applyWear: (next: WearState) => void;
    applyPinkLayers: (next: PinkShowcaseLayers) => void;
    setYaw: (yaw: number) => void;
    zoomFoot: () => void;
    resetView: () => void;
    clearStrikes: () => void;
    syncScars: (marks: Array<{ label?: string; at?: number }>) => void;
  } | null>(null);
  const animRef = useRef<DollAnim>(anim);
  const wearRef = useRef<WearState>(wear);
  const sideRef = useRef<"front" | "back">(side);
  animRef.current = anim;
  wearRef.current = wear;
  sideRef.current = side;

  useEffect(() => {
    setAnim(animForPose(pose));
  }, [pose]);

  useEffect(() => {
    let disposed = false;
    let cleanup: () => void = () => {};
    setLoading(true);
    setFailed(false);
    setWear("undressed");
    setNudeReady(false);
    wearRef.current = "undressed";

    (async () => {
      const mount = mountRef.current;
      if (!mount) return;
      try {
        const [THREE, { GLTFLoader }] = await Promise.all([
          import("three"),
          import("three/examples/jsm/loaders/GLTFLoader.js"),
        ]);
        if (disposed) return;

        const renderer: WebGLRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.AgXToneMapping;
        renderer.toneMappingExposure = 1.32;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        const dom = renderer.domElement;
        dom.className = "at-d3-canvas";
        dom.setAttribute("aria-label", "3D 布偶，可拖动转身");
        dom.style.display = "block";
        mount.appendChild(dom);

        const scene: Scene = new THREE.Scene();
        const isPink = gender === "female";
        const camera: PerspectiveCamera = new THREE.PerspectiveCamera(26, 1, 0.1, 20);
        if (isPink) {
          camera.position.set(0, 0.84, 4.78);
          camera.lookAt(0, 0.80, 0);
        } else {
          camera.position.set(0, 1.0, 4.65);
          camera.lookAt(0, 0.93, 0);
        }
        // v3.99：裸模/布偶全界面滚轮缩放（双击复位）；沿相机视轴围绕当前注视点推拉
        const camBasePos = camera.position.clone();
        const camBaseTarget = isPink ? new THREE.Vector3(0, 0.80, 0) : new THREE.Vector3(0, 0.93, 0);
        let camZoom = 1;
        // v23: 可移动的注视点 —— 滚轮以光标所指的 3D 点为中心等比放大（足部/胸部/头部任意一处），不再只绕模型中心
        const camDir = camBasePos.clone().sub(camBaseTarget);
        const camTarget = camBaseTarget.clone();
        const applyCamZoom = () => {
          camera.position.copy(camTarget).addScaledVector(camDir, 1 / camZoom);
          camera.lookAt(camTarget);
          camera.updateProjectionMatrix();
          mount.dataset.dollZoom = camZoom.toFixed(2);
        };

        const isDungeon = stageRef.current === "dungeon";
        let dungeonTorch: { intensity: number } | null = null;
        if (isDungeon) {
          scene.add(new THREE.HemisphereLight(0x8896a8, 0x2a1f18, 0.95));
          const torchLight = new THREE.PointLight(0xff8c42, 4.2, 7.5, 1.4);
          torchLight.position.set(-1.35, 2.15, 2.35);
          torchLight.castShadow = true;
          torchLight.shadow.mapSize.set(1024, 1024);
          scene.add(torchLight);
          dungeonTorch = torchLight;
          const coldRim = new THREE.DirectionalLight(0x6d8aa8, 1.25);
          coldRim.position.set(1.6, 2.2, -2.5);
          scene.add(coldRim);
          const underFill = new THREE.DirectionalLight(0x8c5a3c, 0.65);
          underFill.position.set(0.3, 0.4, 2.4);
          scene.add(underFill);
        } else {
          scene.add(new THREE.HemisphereLight(0xfff4e2, 0x6b5848, 1.75));
          const keyLight = new THREE.DirectionalLight(0xffe8cc, 2.55);
          keyLight.position.set(-2.2, 3.4, 3.2);
          keyLight.castShadow = true;
          keyLight.shadow.mapSize.set(2048, 2048);
          keyLight.shadow.camera.near = 0.5;
          keyLight.shadow.camera.far = 10;
          keyLight.shadow.camera.left = -1.3;
          keyLight.shadow.camera.right = 1.3;
          keyLight.shadow.camera.top = 2.2;
          keyLight.shadow.camera.bottom = -0.2;
          keyLight.shadow.bias = -0.0002;
          keyLight.shadow.normalBias = 0.025;
          scene.add(keyLight);
          const fillLight = new THREE.DirectionalLight(0xd8e4ff, 0.95);
          fillLight.position.set(2.5, 2, 2);
          scene.add(fillLight);
          const rimLight = new THREE.DirectionalLight(0xffd7ad, 1.3);
          rimLight.position.set(0.6, 2.6, -2.6);
          scene.add(rimLight);
        }

        // 暗牢石阶冷地台 + 顶部铁梁（只在 stage="dungeon" 显示）
        const dungeonStage = new THREE.Group();
        dungeonStage.name = "dungeon.stage";
        dungeonStage.visible = isDungeon;
        if (isDungeon) {
          const stoneBase = new THREE.Mesh(
            new THREE.CylinderGeometry(0.95, 1.05, 0.08, 32),
            new THREE.MeshStandardMaterial({ color: 0x2a2926, roughness: 0.92, metalness: 0.08 }),
          );
          stoneBase.position.y = -0.04;
          stoneBase.receiveShadow = true;
          dungeonStage.add(stoneBase);
          const ironBeam = new THREE.Mesh(
            new THREE.BoxGeometry(1.75, 0.07, 0.07),
            new THREE.MeshStandardMaterial({ color: 0x3b3532, roughness: 0.55, metalness: 0.72 }),
          );
          ironBeam.position.set(0, 2.02, -0.02);
          dungeonStage.add(ironBeam);
          for (const bx of [-0.82, 0.82]) {
            const chainRing = new THREE.Mesh(
              new THREE.TorusGeometry(0.055, 0.012, 8, 16),
              new THREE.MeshStandardMaterial({ color: 0x4f4842, roughness: 0.48, metalness: 0.82 }),
            );
            chainRing.position.set(bx, 1.96, -0.02);
            dungeonStage.add(chainRing);
          }
        }
        scene.add(dungeonStage);

        const shadow = new THREE.Mesh(
          new THREE.CircleGeometry(0.52, 48),
          new THREE.ShadowMaterial({ opacity: 0.16 }),
        );
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = 0.002;
        shadow.receiveShadow = true;
        scene.add(shadow);

        const loader = new GLTFLoader();
        const textureLoader = new THREE.TextureLoader();
        let femVer: FemaleDollVer = "v1";
        let animeLook: { dispose: () => void } | null = null;
        let gltf: import("three/examples/jsm/loaders/GLTFLoader.js").GLTF;
        let nudeLoad: import("three").Texture | null;
        let stkBodyTex: import("three").Texture | null = null;
        let stkFeetTex: import("three").Texture | null = null;
        let sckBodyTex: import("three").Texture | null = null;
        let sckFeetTex: import("three").Texture | null = null;
        const prepTex = (tex: import("three").Texture | null) => {
          if (!tex) return null;
          tex.flipY = false;
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.needsUpdate = true;
          return tex;
        };
        if (isPink) {
          const loaded = await loadFemaleDoll(loader, textureLoader, femaleDollOrder(readFemaleDollPref()));
          gltf = loaded.gltf;
          nudeLoad = loaded.nudeTex;
          femVer = loaded.ver;
          if (femVer === "v3") {
            [stkBodyTex, stkFeetTex, sckBodyTex, sckFeetTex] = await Promise.all([
              textureLoader.loadAsync(`/dolls/doll-female-stockings-v3.png${HOSIERY_TEX_VER}`).then(prepTex).catch(() => null),
              textureLoader.loadAsync(`/dolls/doll-female-feet-stockings-v3.png${HOSIERY_TEX_VER}`).then(prepTex).catch(() => null),
              textureLoader.loadAsync(`/dolls/doll-female-socks-v3.png${HOSIERY_TEX_VER}`).then(prepTex).catch(() => null),
              textureLoader.loadAsync(`/dolls/doll-female-feet-socks-v3.png${HOSIERY_TEX_VER}`).then(prepTex).catch(() => null),
            ]);
          }
        } else {
          [gltf, nudeLoad] = await Promise.all([
            loader.loadAsync(`/dolls/doll-${gender}.glb`),
            textureLoader.loadAsync(`/dolls/doll-${gender}-nude.png`).catch(() => null),
          ]);
        }
        if (disposed) return;
        const nudeTex = prepTex(nudeLoad);

        const root = gltf.scene;
        if (isPink && femVer === "v3") {
          animeLook = applyAnimeLook(root, THREE, { bodyToon: true });
        }
        const exprDriver = isPink ? createExpressionDriver(root) : null;
        // v3.90：初始化时缓存皮肤/身体材质，避免在 tick() 里每帧 traverse
        const skinMaterials: Array<{ emissive?: { setRGB: (r: number, g: number, b: number) => void }; roughness?: number }> = [];
        root.traverse((o) => {
          const mesh = o as Object3D & { isMesh?: boolean; castShadow: boolean; receiveShadow: boolean; frustumCulled: boolean; material?: unknown };
          if (mesh.isMesh) {
            mesh.castShadow = true;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              const mm = m as { type?: string; name?: string; emissive?: { setRGB: (r: number, g: number, b: number) => void }; roughness?: number } | undefined;
              if (!mm || (mm.type !== "MeshStandardMaterial" && mm.type !== "MeshToonMaterial")) continue;
              const n = String((o as any).name || mm.name || "").toLowerCase();
              if (n.includes("skin") || n.includes("body") || n.includes("face")) skinMaterials.push(mm);
            }
            // 玉足/身体皮肤/后庭浮雕关闭易造成体素等高条纹与脚踝黑线的自阴影 receiveShadow，
            // 保留 castShadow=true（地面瓷盘投影）与光照层次，彻底消除摩尔纹。
            const isSmoothSkinMesh = /JadeFeet|FootFill|AnusRosette|Body/i.test(String(o.name || ""));
            mesh.receiveShadow = !isSmoothSkinMesh;
            mesh.frustumCulled = false;
          }
        });
        scene.add(root);
        // v3.79 展位：粉偶专属的瓷台 + 玫瑰金描边 + 背光光环 + 浮星；配饰用 Three 原生几何体挂骨，跟呼吸/动作一起动。
        let jewelry: Object3D | null = null;
        let sparkle: Object3D | null = null;
        const jewelryFns: Array<() => void> = [];
        const boothPulse: Object3D[] = [];
        if (isPink && showcase && !isDungeon) {
          const booth = new THREE.Group();
          booth.name = "pink.booth";
          const porcelain = new THREE.MeshStandardMaterial({ color: 0xf6ece2, roughness: 0.42, metalness: 0.08 });
          const roseGold = new THREE.MeshStandardMaterial({ color: 0xdfa568, roughness: 0.28, metalness: 0.8, emissive: 0x3b1f0b, emissiveIntensity: 0.4 });
          const stepMat = new THREE.MeshStandardMaterial({ color: 0xead8c8, roughness: 0.62, metalness: 0.05 });
          const baseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 0.07, 56), porcelain);
          baseMesh.position.y = -0.035;
          baseMesh.receiveShadow = true;
          baseMesh.castShadow = true;
          booth.add(baseMesh);
          const stepMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.58, 0.032, 56), stepMat);
          stepMesh.position.y = -0.086;
          stepMesh.receiveShadow = true;
          booth.add(stepMesh);
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.462, 0.011, 10, 72), roseGold);
          ring.rotation.x = Math.PI / 2;
          ring.position.y = 0.004;
          booth.add(ring);
          const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.548, 0.008, 10, 72), roseGold);
          ring2.rotation.x = Math.PI / 2;
          ring2.position.y = -0.068;
          booth.add(ring2);
          const disc = new THREE.Mesh(
            new THREE.CircleGeometry(0.45, 56),
            new THREE.MeshStandardMaterial({ color: 0xfff6f0, roughness: 0.32, metalness: 0.06, emissive: 0xffe4ec, emissiveIntensity: 0.22 }),
          );
          disc.rotation.x = -Math.PI / 2;
          disc.position.y = 0.001;
          disc.receiveShadow = true;
          booth.add(disc);
          const cv = document.createElement("canvas");
          cv.width = 256;
          cv.height = 256;
          const ctx = cv.getContext("2d");
          if (ctx) {
            const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 128);
            grad.addColorStop(0, "rgba(255,226,236,0.85)");
            grad.addColorStop(0.45, "rgba(255,226,208,0.35)");
            grad.addColorStop(1, "rgba(255,240,230,0)");
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, 256, 256);
          }
          const glowTex = new THREE.CanvasTexture(cv);
          const glow = new THREE.Mesh(
            new THREE.PlaneGeometry(2.2, 2.4),
            new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.34, depthWrite: false }),
          );
          glow.position.set(0, 0.95, -0.72);
          booth.add(glow);
          const halo = new THREE.Mesh(
            new THREE.RingGeometry(0.9, 0.922, 96),
            new THREE.MeshBasicMaterial({ color: 0xf0c88f, transparent: true, opacity: 0.75 }),
          );
          halo.position.set(0, 0.98, -0.6);
          booth.add(halo);
          const halo2 = new THREE.Mesh(
            new THREE.RingGeometry(1.0, 1.012, 96),
            new THREE.MeshBasicMaterial({ color: 0xffc6d8, transparent: true, opacity: 0.6 }),
          );
          halo2.position.set(0, 0.98, -0.62);
          booth.add(halo2);
          boothPulse.push(halo, halo2);
          const sparkGeo = new THREE.BufferGeometry();
          const sparkPos = new Float32Array(42 * 3);
          for (let i = 0; i < 42; i++) {
            const a = i * 2.399;
            const r = 0.58 + 0.52 * (((i * 37) % 23) / 23);
            sparkPos[i * 3] = Math.cos(a) * r;
            sparkPos[i * 3 + 1] = 0.2 + 1.75 * (((i * 53) % 31) / 31);
            sparkPos[i * 3 + 2] = -0.35 + Math.sin(a) * 0.35;
          }
          sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3));
          sparkle = new THREE.Points(
            sparkGeo,
            new THREE.PointsMaterial({ color: 0xffe2b8, size: 0.022, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }),
          );
          booth.add(sparkle);
          scene.add(booth);

          jewelry = new THREE.Group();
          jewelry.name = "pink.jewelry";
          root.add(jewelry);
          const pearlMat = new THREE.MeshStandardMaterial({ color: 0xfff4e6, roughness: 0.18, metalness: 0.2, emissive: 0x5a3d33, emissiveIntensity: 0.25 });
          const gemMat = new THREE.MeshStandardMaterial({ color: 0xff8fb3, roughness: 0.16, metalness: 0.25, emissive: 0x8a2c54, emissiveIntensity: 0.7 });
          const gold = roseGold;
          const neckNode = findNode(root, "J_Bip_C_Neck");
          const headNode = findNode(root, "J_Bip_C_Head");
          const handL = findNode(root, "J_Bip_L_Hand");
          const handR = findNode(root, "J_Bip_R_Hand");
          const hipsNode = findNode(root, "J_Bip_C_Hips");
          const localPos = new THREE.Vector3();
          const placeOn = (obj: Object3D, bone: Object3D | undefined, dx: number, dy: number, dz: number) => {
            if (!bone) return;
            jewelryFns.push(() => {
              bone.getWorldPosition(localPos);
              root.worldToLocal(localPos);
              localPos.x += dx;
              localPos.y += dy;
              localPos.z += dz;
              obj.position.copy(localPos);
            });
          };
          // 项链：细链 + 粉宝石吊坠 + 小珍珠滴
          const neckG = new THREE.Group();
          const chain = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.0032, 8, 48), gold);
          chain.rotation.x = Math.PI / 2;
          chain.scale.set(1.08, 1, 0.86);
          neckG.add(chain);
          const pendant = new THREE.Mesh(new THREE.OctahedronGeometry(0.016, 0), gemMat);
          pendant.position.set(0, -0.058, 0.072);
          pendant.scale.set(1, 1.35, 0.55);
          neckG.add(pendant);
          const pendantFrame = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.0025, 8, 24), gold);
          pendantFrame.position.copy(pendant.position);
          neckG.add(pendantFrame);
          const drop = new THREE.Mesh(new THREE.SphereGeometry(0.006, 10, 10), pearlMat);
          drop.position.set(0, -0.078, 0.072);
          neckG.add(drop);
          jewelry.add(neckG);
          placeOn(neckG, neckNode, 0, -0.02, 0);
          // 发饰：侧面珠花
          const starG = new THREE.Group();
          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2;
            const petal = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 10), pearlMat);
            petal.position.set(Math.cos(a) * 0.015, Math.sin(a) * 0.015, 0);
            starG.add(petal);
          }
          const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.011, 0), gemMat);
          starG.add(core);
          jewelry.add(starG);
          placeOn(starG, headNode, 0.082, 0.07, 0.055);
          // 耳坠：一对珍珠 + 粉坠
          for (const sideX of [-0.082, 0.082]) {
            const earG = new THREE.Group();
            const stud = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 10), pearlMat);
            earG.add(stud);
            const gemDrop = new THREE.Mesh(new THREE.OctahedronGeometry(0.011, 0), gemMat);
            gemDrop.position.set(0, -0.027, 0);
            gemDrop.scale.set(1, 1.5, 0.8);
            earG.add(gemDrop);
            jewelry.add(earG);
            placeOn(earG, headNode, sideX, 0.01, 0.01);
          }
          // 腕链：左右各一环 + 正面小星
          for (const [bone, dx] of [[handL, 0.018], [handR, -0.018]] as Array<[Object3D | undefined, number]>) {
            const wristG = new THREE.Group();
            const band = new THREE.Mesh(new THREE.TorusGeometry(0.029, 0.004, 8, 32), gold);
            band.rotation.x = Math.PI / 2;
            wristG.add(band);
            const charm = new THREE.Mesh(new THREE.OctahedronGeometry(0.008, 0), gemMat);
            charm.position.set(dx, 0, 0.026);
            wristG.add(charm);
            jewelry.add(wristG);
            placeOn(wristG, bone, 0, 0.036, 0);
          }
          // 腰链：椭圆细环 + 粉坠
          const waistG = new THREE.Group();
          const waistBand = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.0045, 8, 64), gold);
          waistBand.rotation.x = Math.PI / 2;
          waistBand.scale.set(1.04, 1, 0.78);
          waistG.add(waistBand);
          const waistGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.014, 0), gemMat);
          waistGem.position.set(0, -0.02, 0.115);
          waistGem.scale.set(1, 1.4, 0.6);
          waistG.add(waistGem);
          jewelry.add(waistG);
          placeOn(waistG, hipsNode, 0, 0.09, 0);
        }

        // v3.103.0 → v3.105.0：穿衣 / 脱衣过渡动画
        //   · 用时间缓动（smoothstep，0.45s）替代帧率相关的指数逼近，真正看得出「穿上去 / 脱下来」；
        //   · 衣层是蒙皮网格（SkinnedMesh），改节点位移无效，故在顶点着色器 project_vertex 后加世界向下的位移：
        //       穿衣 = 从肩上方（uDollSlide 负值）垂落归位；脱衣 = 整件向下滑脱（uDollSlide 0.26）+ 淡出；
        //   · v3.104.0 → v3.104.1 半脱视觉：不整层变透（会像透明人）——worn 原样；loose 领口回落一截 + 下滑 ~1cm；
        //       half 在绑定姿态坐标里裁掉褪下去的那一截（外披/上衣上部、下裳斜撩一侧）+ 轻微下滑，其余衣料始终不透明；
        //   · v3.105.0 染色：按衣物名里的颜色词（玄青 / 绯红 / 月白…）给衣层材质乘色，换一件就看得出换了颜色。
        const fadeLayers = new Map<Object3D, {
          cur: number; from: number; target: number; tCur: number; tDur: number; on: boolean; state: string;
          slideCur: number; slideFrom: number; slideTarget: number; slideT: number; slideDur: number;
          slideU: { value: number };
          cutCur: Vector3; cutFrom: Vector3; cutTarget: Vector3; cutT: number; cutDur: number;
          cutU: { value: Vector3 };
          mats: Array<{ mat: any; baseOpacity: number; baseColor: any | null }>;
        }>();
        // v3.104.1：半脱不再「整层半透」（那会把整个人变成透明人），改为「不透明裁剪 + 轻微下坠」：
        // 顶点着色器取绑定姿态坐标 vDollRest = position（蒙皮前、不随姿势漂移），片段着色器按裁剪面
        // a*x + b*y + c > 0 丢弃已褪下去的那一截；其余衣料保持 100% 不透明，裁剪面 0.45s 平滑扫过（像滑落）。
        const LAYER_OPACITY: Record<string, number> = { worn: 1, loose: 1, half: 1, off: 0 };
        const LAYER_SLIDE: Record<string, number> = { worn: 0, loose: 0.012, half: 0.02, off: 0.26 };
        /** 裁剪面 [a, b, c]（绑定姿态模型坐标，米，y 向上）；a*x + b*y + c > 0 的顶点丢弃 */
        // v3.106.0：色气半脱 —— 不透明衣料「挂着没穿好」：
        //   Cardigan 半褪 = 上衣滑到胸下（抹胸式）+ 单肩斜滑：左侧裁到 y≈1.11（露乳尖）、右侧留到上胸 → 露胸露点；
        //   Puffer 半褪 = 外披褪到腰际挂臂弯（只留腰间一圈 + 袖口垂在臂弯）；
        //   Skirt 半褪 = 裙摆从前面撩到髋上/腰下（x=0 处只剩腰头），露腿根与内裤前片。
        //   loose 只是领口/腰头松一截，仍遮着。
        const LAYER_CUT: Record<string, Record<string, [number, number, number] | undefined>> = {
          Puffer: { loose: [0, 1, -1.34], half: [-0.18, 1, -1.09] },
          Cardigan: { loose: [0, 1, -1.312], half: [0.62, 1, -1.155] },
          Skirt: { half: [0.62, -1, 0.925] },
        };
        /** 各层「未裁剪」的平面（阈值高于网格顶或低于网格底，等于不裁） */
        const LAYER_NO_CUT: Record<string, [number, number, number]> = {
          Puffer: [-0.18, 1, -1.44],
          Cardigan: [0.62, 1, -1.42],
          Skirt: [0.62, -1, 0.72],
        };
        const NO_CUT_PLANE: [number, number, number] = [0, 1, -10];
        const registerFade = (name: string) => {
          const node = findNode(root, name);
          if (!node) return;
          const mats: Array<{ mat: any; baseOpacity: number; baseColor: any | null }> = [];
          const slideU = { value: 0 };
          const cutU = { value: new THREE.Vector3(0, 1, -10) };
          node.traverse((o) => {
            const m = o as Object3D & { isMesh?: boolean; material?: any | any[] };
            if (!m.isMesh || !m.material) return;
            const list = Array.isArray(m.material) ? m.material : [m.material];
            const cloned = list.map((orig) => {
              const c = orig.clone();
              c.onBeforeCompile = (shader: any) => {
                shader.uniforms.uDollSlide = slideU;
                shader.uniforms.uDollCut = cutU;
                shader.vertexShader = `uniform float uDollSlide;\nvarying vec3 vDollRest;\n${shader.vertexShader}`
                  .replace(
                    "#include <begin_vertex>",
                    "#include <begin_vertex>\n  vDollRest = position;",
                  )
                  .replace(
                    "#include <project_vertex>",
                    "#include <project_vertex>\n  mvPosition.xyz += (viewMatrix * vec4(0.0, -uDollSlide, 0.0, 0.0)).xyz;\n  gl_Position = projectionMatrix * mvPosition;",
                  );
                shader.fragmentShader = `varying vec3 vDollRest;\nuniform vec3 uDollCut;\n${shader.fragmentShader}`.replace(
                  "void main() {",
                  "void main() {\n  if (vDollRest.x * uDollCut.x + vDollRest.y * uDollCut.y + uDollCut.z > 0.0) discard;",
                );
              };
              c.customProgramCacheKey = () => "doll-layer-cut-v3";
              mats.push({ mat: c, baseOpacity: typeof c.opacity === "number" ? c.opacity : 1, baseColor: c.color ? c.color.clone() : null });
              return c;
            });
            m.material = Array.isArray(m.material) ? cloned : cloned[0];
          });
          if (mats.length) {
            const noCut = LAYER_NO_CUT[name] ?? NO_CUT_PLANE;
            fadeLayers.set(node, {
              cur: 1, from: 1, target: 1, tCur: 1, tDur: 0.45, on: true, state: "worn",
              slideCur: 0, slideFrom: 0, slideTarget: 0, slideT: 1, slideDur: 0.55, slideU,
              cutCur: new THREE.Vector3(noCut[0], noCut[1], noCut[2]),
              cutFrom: new THREE.Vector3(noCut[0], noCut[1], noCut[2]),
              cutTarget: new THREE.Vector3(noCut[0], noCut[1], noCut[2]),
              cutT: 1, cutDur: 0.45, cutU, mats,
            });
            cutU.value.set(noCut[0], noCut[1], noCut[2]);
          }
        };
        for (const nm of ["Puffer", "Cardigan", "Skirt", "Choker", "ClawClip"]) registerFade(nm);

        // ═══ v3.106.0：情趣内衣 3D ═══
        // 参考款：墨黑渔网连体（挂脖 + 胸腰渔网 + 高开叉）+ 蕾丝胸罩（细肩带蝴蝶结）+ 蕾丝宽腰丁字裤。
        // 全部以绑定姿态世界坐标建模（胸 y≈1.07~1.25 / 髋 y≈0.80~0.93），锚到 UpperChest / Hips 骨随骨架动；
        // 显隐由 pink-layers.lingerie 计划决定：外层上衣/下裳穿好遮住时整组不画（防穿模），
        // 外层半褪/脱掉或未穿才露出；自身 half 时罩杯/前片隐去，只留胸下细带或侧带后绳（露点/露私处）。
        const lingerieRoot = new THREE.Group();
        lingerieRoot.name = "pink.lingerie";
        root.add(lingerieRoot);
        const lingerieBraSets: Record<string, any> = {};
        const lingeriePantySets: Record<string, any> = {};
        const makeLingerieSet = (): any => {
          const g = new THREE.Group();
          g.visible = false;
          const solid = new THREE.MeshStandardMaterial({ color: 0x1f1e24, roughness: 0.72, metalness: 0.04, side: THREE.DoubleSide });
          const sheer = new THREE.MeshStandardMaterial({ color: 0x1f1e24, roughness: 0.82, metalness: 0.02, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false });
          const trim = new THREE.MeshStandardMaterial({ color: 0x1f1e24, roughness: 0.58, metalness: 0.1, side: THREE.DoubleSide });
          const accent = new THREE.MeshStandardMaterial({ color: 0xd8c19a, roughness: 0.28, metalness: 0.82 });
          g.userData.mats = { solid, sheer, trim, accent };
          g.userData.netMats = [] as any[];
          return g;
        };
        const lPart = (m: any, part: string, side?: "L" | "R") => {
          m.userData.part = part;
          if (side) m.userData.lside = side;
          return m;
        };
        const lMesh = (g: any, geo: any, mat: any, pos: [number, number, number], part: string, side?: "L" | "R") => {
          const m = new THREE.Mesh(geo, mat);
          m.position.set(pos[0], pos[1], pos[2]);
          lPart(m, part, side);
          g.add(m);
          return m;
        };
        const lTube = (g: any, a: [number, number, number], b: [number, number, number], r: number, mat: any, part: string, side?: "L" | "R") => {
          const va = new THREE.Vector3(a[0], a[1], a[2]);
          const vb = new THREE.Vector3(b[0], b[1], b[2]);
          const d = new THREE.Vector3().subVectors(vb, va);
          const len = Math.max(0.001, d.length());
          const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 6, 1), mat);
          m.position.copy(va).addScaledVector(d, 0.5);
          m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
          lPart(m, part, side);
          g.add(m);
          return m;
        };
        /** 按三角面直接建贴体布片（法线自动） */
        const lSurf = (g: any, tris: Array<[number[], number[], number[]]>, mat: any, part: string) => {
          const verts: number[] = [];
          for (const t of tris) for (const p of t) verts.push(p[0], p[1], p[2]);
          const geo = new THREE.BufferGeometry();
          geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
          geo.computeVertexNormals();
          const m = new THREE.Mesh(geo, mat);
          lPart(m, part);
          g.add(m);
          return m;
        };
        /** 世界坐标建模的组锚到骨骼：静止姿态贴合，骨骼转动时绕该骨原点一起转 */
        const anchorLingerie = (g: any, boneName: string) => {
          root.updateMatrixWorld(true);
          const bone = findNode(root, boneName);
          if (!bone) {
            lingerieRoot.add(g);
            return;
          }
          const wp = new THREE.Vector3();
          const wq = new THREE.Quaternion();
          bone.getWorldPosition(wp);
          bone.getWorldQuaternion(wq);
          const rq = new THREE.Quaternion();
          root.getWorldQuaternion(rq).invert();
          root.worldToLocal(wp);
          g.quaternion.copy(rq.multiply(wq)).invert();
          g.position.copy(wp).negate().applyQuaternion(g.quaternion);
          bone.add(g);
        };
        // 渔网贴图：透明底 + 白色菱形网格线（材质 color 染色后呈墨黑/绯红渔网）
        const netTex = (() => {
          try {
            if (typeof document === "undefined") return null;
            const c = document.createElement("canvas");
            c.width = 128;
            c.height = 128;
            const ctx = c.getContext("2d");
            if (!ctx) return null;
            ctx.clearRect(0, 0, 128, 128);
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 9;
            ctx.beginPath();
            for (let i = -128; i <= 256; i += 32) {
              ctx.moveTo(i, 0);
              ctx.lineTo(i + 128, 128);
              ctx.moveTo(i, 128);
              ctx.lineTo(i + 128, 0);
            }
            ctx.stroke();
            const t = new THREE.CanvasTexture(c);
            t.wrapS = THREE.RepeatWrapping;
            t.wrapT = THREE.RepeatWrapping;
            t.repeat.set(5, 6);
            t.anisotropy = 4;
            t.needsUpdate = true;
            return t;
          } catch {
            return null;
          }
        })();

        // ── 胸罩 1：抹胸胸罩（band）──
        {
          const g = makeLingerieSet();
          const { solid, trim, accent } = g.userData.mats;
          const tube = lMesh(g, new THREE.CylinderGeometry(0.108, 0.096, 0.145, 28, 1, true), solid, [0, 1.155, 0.044], "cup");
          tube.scale.set(1.02, 1, 1.12);
          const topTrim = lMesh(g, new THREE.TorusGeometry(0.105, 0.0045, 6, 32), trim, [0, 1.226, 0.044], "trim");
          topTrim.rotation.x = Math.PI / 2;
          topTrim.scale.set(1.02, 1.12, 1);
          for (const sx of [-1, 1]) {
            const side = sx < 0 ? "L" : "R";
            lTube(g, [sx * 0.052, 1.222, 0.122], [sx * 0.056, 1.298, -0.012], 0.0036, trim, "strap", side);
            const bow = lMesh(g, new THREE.SphereGeometry(0.01, 8, 6), accent, [sx * 0.055, 1.276, 0.014], "trim", side);
            bow.scale.set(1.7, 0.75, 0.45);
          }
          const fallen = lMesh(g, new THREE.TorusGeometry(0.092, 0.007, 6, 32), trim, [0, 1.086, 0.04], "fallen");
          fallen.rotation.x = Math.PI / 2;
          fallen.scale.set(1.0, 1.1, 1);
          lingerieBraSets.band = g;
          anchorLingerie(g, "J_Bip_C_UpperChest");
        }
        // ── 胸罩 2：蕾丝胸罩（lace：双罩杯 + 细肩带 + 蝴蝶结，参考图二）──
        {
          const g = makeLingerieSet();
          const { solid, trim, accent } = g.userData.mats;
          for (const sx of [-1, 1]) {
            const side = sx < 0 ? "L" : "R";
            const cup = lMesh(g, new THREE.SphereGeometry(0.058, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), solid, [sx * 0.05, 1.168, 0.12], "cup", side);
            cup.rotation.x = Math.PI / 2;
            cup.scale.set(1.02, 0.7, 1.0);
            const laceEdge = lMesh(g, new THREE.TorusGeometry(0.061, 0.0042, 6, 20, Math.PI), trim, [sx * 0.05, 1.16, 0.158], "cup", side);
            laceEdge.rotation.z = Math.PI;
            laceEdge.scale.set(1.0, 0.55, 1.0);
            lTube(g, [sx * 0.05, 1.22, 0.12], [sx * 0.055, 1.298, -0.012], 0.0032, trim, "strap", side);
            const bow = lMesh(g, new THREE.SphereGeometry(0.009, 8, 6), accent, [sx * 0.055, 1.28, 0.004], "trim", side);
            bow.scale.set(1.8, 0.72, 0.42);
            // 肩带上的小蝴蝶结（参考图：细带上方一个黑色蝴蝶结）
            const bow2 = lMesh(g, new THREE.SphereGeometry(0.007, 8, 6), trim, [sx * 0.055, 1.283, 0.004], "trim", side);
            bow2.scale.set(2.0, 0.55, 0.5);
          }
          const under = lMesh(g, new THREE.CylinderGeometry(0.094, 0.096, 0.02, 28, 1, true), trim, [0, 1.102, 0.038], "band");
          under.scale.set(1.0, 1, 1.06);
          lMesh(g, new THREE.BoxGeometry(0.026, 0.01, 0.004), trim, [0, 1.172, 0.166], "cup");
          const fallen = lMesh(g, new THREE.TorusGeometry(0.093, 0.0065, 6, 32), trim, [0, 1.088, 0.04], "fallen");
          fallen.rotation.x = Math.PI / 2;
          fallen.scale.set(1.0, 1.08, 1);
          lingerieBraSets.lace = g;
          anchorLingerie(g, "J_Bip_C_UpperChest");
        }
        // ── 胸罩 3：肚兜（dudou：菱形前片 + 颈带 + 侧系带）──
        {
          const g = makeLingerieSet();
          const { solid, trim } = g.userData.mats;
          const top = [0, 1.245, 0.142];
          const right = [0.088, 1.155, 0.098];
          const bottom = [0, 1.06, 0.148];
          const left = [-0.088, 1.155, 0.098];
          const mid = [0, 1.155, 0.172];
          lSurf(g, [[top, right, mid], [right, bottom, mid], [bottom, left, mid], [left, top, mid]], solid, "cup");
          lTube(g, [0.012, 1.243, 0.146], [0.034, 1.304, -0.012], 0.0032, trim, "strap", "L");
          lTube(g, [-0.012, 1.243, 0.146], [-0.034, 1.304, -0.012], 0.0032, trim, "strap", "R");
          lTube(g, [0.086, 1.155, 0.1], [0.02, 1.12, -0.062], 0.0028, trim, "strap", "L");
          lTube(g, [-0.086, 1.155, 0.1], [-0.02, 1.12, -0.062], 0.0028, trim, "strap", "R");
          lSurf(g, [[[-0.032, 1.072, 0.132], [0.032, 1.072, 0.132], [0, 1.018, 0.138]]], trim, "fallen");
          lingerieBraSets.dudou = g;
          anchorLingerie(g, "J_Bip_C_UpperChest");
        }
        // ── 胸罩 4：束胸绷带（wrap：四道斜缠白布）──
        {
          const g = makeLingerieSet();
          const { solid, trim } = g.userData.mats;
          const bands: Array<[number, number, number]> = [
            [1.208, 0.101, 0.1],
            [1.176, 0.103, -0.11],
            [1.144, 0.101, 0.11],
            [1.112, 0.098, -0.1],
          ];
          for (const [y, r, rz] of bands) {
            const b = lMesh(g, new THREE.CylinderGeometry(r, r, 0.026, 28, 1, true), solid, [0, y, 0.044], "cup");
            b.scale.set(1.02, 1, 1.13);
            b.rotation.z = rz;
          }
          const fallen = lMesh(g, new THREE.TorusGeometry(0.093, 0.008, 6, 32), trim, [0, 1.09, 0.04], "fallen");
          fallen.rotation.x = Math.PI / 2;
          fallen.scale.set(1.0, 1.1, 1);
          lingerieBraSets.wrap = g;
          anchorLingerie(g, "J_Bip_C_UpperChest");
        }
        // ── 胸罩 5：渔网连体衣（net：挂脖 + 胸腰渔网筒 + 胸前镂空金属环，参考图一）──
        {
          const g = makeLingerieSet();
          const { trim, accent } = g.userData.mats;
          const netMat = new THREE.MeshBasicMaterial({ map: netTex || null, color: 0x1c1b21, transparent: true, alphaTest: netTex ? 0.22 : 0, side: THREE.DoubleSide, depthWrite: false });
          g.userData.netMats.push(netMat);
          // 胸段网筒（覆盖胸到腰）
          const chestNet = lMesh(g, new THREE.CylinderGeometry(0.107, 0.1, 0.17, 24, 1, true), netMat, [0, 1.14, 0.042], "cup");
          chestNet.scale.set(1.02, 1, 1.14);
          // 腰髋段网筒（高开叉露髋）
          const hipNet = lMesh(g, new THREE.CylinderGeometry(0.1, 0.152, 0.2, 24, 1, true), netMat, [0, 0.96, 0.012], "band");
          hipNet.scale.set(1.0, 1, 0.86);
          // 挂脖带（网带从胸上沿两侧绕到颈后）
          lTube(g, [0.05, 1.222, 0.142], [0.02, 1.304, -0.02], 0.004, trim, "strap", "L");
          lTube(g, [-0.05, 1.222, 0.142], [-0.02, 1.304, -0.02], 0.004, trim, "strap", "R");
          // 胸前镂空横带 + 中心金属环扣（三点式）
          for (const [y, z] of [[1.17, 0.166], [1.095, 0.158], [1.03, 0.155]] as Array<[number, number]>) {
            const bar = lMesh(g, new THREE.TorusGeometry(0.012, 0.0035, 6, 16), accent, [0, y, z], "trim");
            bar.rotation.y = Math.PI / 2;
            const band = lMesh(g, new THREE.CylinderGeometry(0.094, 0.104, 0.012, 24, 1, true), trim, [0, y, 0.042], "trim");
            band.scale.set(1.0, 1, 1.14);
          }
          // 滑落：腰间堆着的一圈网
          const fallen = lMesh(g, new THREE.CylinderGeometry(0.118, 0.126, 0.06, 24, 1, true), netMat, [0, 0.995, 0.022], "fallen");
          fallen.scale.set(1.0, 1, 0.84);
          lingerieBraSets.net = g;
          anchorLingerie(g, "J_Bip_C_UpperChest");
        }

        // ── 内裤 1：三角亵裤（brief）──
        {
          const g = makeLingerieSet();
          const { solid, trim } = g.userData.mats;
          const waist = lMesh(g, new THREE.TorusGeometry(0.15, 0.006, 6, 36), trim, [0, 0.905, 0.002], "band");
          waist.rotation.x = Math.PI / 2;
          waist.scale.set(1.0, 0.66, 1);
          const body = lMesh(g, new THREE.CylinderGeometry(0.152, 0.128, 0.09, 24, 1, true), solid, [0, 0.862, 0.004], "front");
          body.scale.set(1.0, 1, 0.68);
          const fall1 = lTube(g, [0.098, 0.9, 0.04], [0.072, 0.795, 0.06], 0.0042, trim, "fallen");
          void fall1;
          const flap = lMesh(g, new THREE.BoxGeometry(0.05, 0.07, 0.0025), solid, [0.082, 0.8, 0.075], "fallen");
          flap.rotation.z = 0.24;
          lingeriePantySets.brief = g;
          anchorLingerie(g, "J_Bip_C_Hips");
        }
        // ── 内裤 2：丁字裤（thong：小三角前片 + 细侧带 + 后绳）──
        const buildThong = (kind: "thong" | "string" | "lace") => {
          const g = makeLingerieSet();
          const { solid, sheer, trim, accent } = g.userData.mats;
          const wide = kind === "string" ? 0.056 : kind === "lace" ? 0.05 : 0.046;
          const front = lSurf(
            g,
            [
              [[-wide, 0.925, 0.085], [wide, 0.925, 0.085], [0, 0.872, 0.12]],
              [[wide, 0.925, 0.085], [0, 0.802, 0.082], [0, 0.872, 0.12]],
              [[0, 0.802, 0.082], [-wide, 0.925, 0.085], [0, 0.872, 0.12]],
            ],
            kind === "lace" ? sheer : solid,
            "front",
          );
          void front;
          if (kind === "lace") {
            // 蕾丝前片上再叠一片小实布，下缘圆润一点
            lSurf(g, [[[-0.032, 0.922, 0.089], [0.032, 0.922, 0.089], [0, 0.872, 0.123]], [[0.032, 0.922, 0.089], [0, 0.835, 0.09], [0, 0.872, 0.123]], [[0, 0.835, 0.09], [-0.032, 0.922, 0.089], [0, 0.872, 0.123]]], solid, "front");
          }
          if (kind === "lace") {
            const laceBand = lMesh(g, new THREE.TorusGeometry(0.151, 0.013, 8, 40), trim, [0, 0.906, 0.0], "band");
            laceBand.rotation.x = Math.PI / 2;
            laceBand.scale.set(1.0, 0.67, 1.0);
            const laceBand2 = lMesh(g, new THREE.TorusGeometry(0.157, 0.006, 6, 40), accent, [0, 0.899, 0.0], "trim");
            laceBand2.rotation.x = Math.PI / 2;
            laceBand2.scale.set(1.0, 0.67, 1.0);
          } else if (kind === "thong") {
            const waist = lMesh(g, new THREE.TorusGeometry(0.149, 0.005, 6, 36), trim, [0, 0.914, 0.0], "band");
            waist.rotation.x = Math.PI / 2;
            waist.scale.set(1.0, 0.66, 1);
          }
          for (const sx of [-1, 1]) {
            const side = sx < 0 ? "L" : "R";
            lTube(g, [sx * wide, 0.923, 0.087], [sx * 0.147, 0.912, 0.0], 0.0042, trim, "side", side);
            lTube(g, [sx * 0.147, 0.912, 0.0], [0, 0.912, -0.098], 0.0042, trim, "side", side);
            const bow = lMesh(g, new THREE.SphereGeometry(0.011, 8, 6), accent, [sx * 0.146, 0.912, 0.004], "trim", side);
            bow.scale.set(0.7, 0.9, 1.5);
          }
          // 后细绳（T 字后带）
          lTube(g, [0, 0.912, -0.098], [0, 0.822, -0.072], 0.004, trim, "back");
          // 前片顶蝴蝶结
          const bowF = lMesh(g, new THREE.SphereGeometry(0.009, 8, 6), accent, [0, 0.924, 0.094], "trim");
          bowF.scale.set(1.8, 0.7, 0.4);
          // 滑落：只有一根细带挂在腿根 + 前片小布垂着
          lTube(g, [0.1, 0.9, 0.04], [0.075, 0.792, 0.062], 0.0042, trim, "fallen");
          const flap = lMesh(g, new THREE.BoxGeometry(kind === "lace" ? 0.078 : 0.05, kind === "lace" ? 0.085 : 0.065, 0.0025), kind === "lace" ? sheer : solid, [0.084, 0.8, 0.078], "fallen");
          flap.rotation.z = 0.26;
          lingeriePantySets[kind] = g;
          anchorLingerie(g, "J_Bip_C_Hips");
        };
        buildThong("thong");
        buildThong("string");
        buildThong("lace");
        // 系带亵裤：腰侧只留两条细带 + 蝴蝶结（把环带收成细绳）
        // ── 内裤 4：薄纱三角裤（gauze）──
        {
          const g = makeLingerieSet();
          const { sheer, trim } = g.userData.mats;
          const waist = lMesh(g, new THREE.TorusGeometry(0.15, 0.005, 6, 36), trim, [0, 0.905, 0.002], "band");
          waist.rotation.x = Math.PI / 2;
          waist.scale.set(1.0, 0.66, 1);
          const body = lMesh(g, new THREE.CylinderGeometry(0.152, 0.128, 0.09, 24, 1, true), sheer, [0, 0.862, 0.004], "front");
          body.scale.set(1.0, 1, 0.68);
          lTube(g, [0.1, 0.9, 0.04], [0.075, 0.795, 0.06], 0.004, trim, "fallen");
          const flap = lMesh(g, new THREE.BoxGeometry(0.055, 0.06, 0.0025), sheer, [0.083, 0.8, 0.076], "fallen");
          flap.rotation.z = 0.24;
          lingeriePantySets.gauze = g;
          anchorLingerie(g, "J_Bip_C_Hips");
        }

        let lastLingerieSig = "";
        /** v3.106.0：应用内衣计划（显隐 / 款式 / 配色 / 半脱） */
        const applyLingerie = (plan: DollLingeriePlan) => {
          const sig = lingeriePlanKey(plan);
          if (sig === lastLingerieSig) return;
          lastLingerieSig = sig;
          for (const k of Object.keys(lingerieBraSets)) lingerieBraSets[k].visible = false;
          for (const k of Object.keys(lingeriePantySets)) lingeriePantySets[k].visible = false;
          const paintSet = (g: any, p: NonNullable<DollLingeriePlan["bra"]>) => {
            g.visible = true;
            const mats = g.userData.mats as { solid: any; sheer: any; trim: any };
            const c = new THREE.Color(p.tint);
            mats.solid.color.copy(c);
            mats.sheer.color.copy(c);
            mats.trim.color.copy(c);
            for (const m of (g.userData.netMats || []) as any[]) m.color.copy(c);
            g.traverse((o: any) => {
              const mesh = o as any;
              if (!mesh.isMesh) return;
              const part = String(mesh.userData.part || "");
              const lside = String(mesh.userData.lside || "");
              let vis = true;
              if (part === "fallen") vis = Boolean(p.slip || p.loose);
              if (p.slip && (part === "cup" || part === "band" || part === "front")) vis = false;
              if (p.loose && !p.slip && lside === "R" && (part === "cup" || part === "strap" || part === "front" || part === "side")) vis = false;
              mesh.visible = vis;
            });
          };
          if (plan.bra && plan.bra.visible) {
            const g = lingerieBraSets[plan.bra.kind];
            if (g) paintSet(g, plan.bra);
          }
          if (plan.panty && plan.panty.visible) {
            const g = lingeriePantySets[plan.panty.kind];
            if (g) paintSet(g, plan.panty);
          }
        };

        // ═══ v3.106.0：头部染发 ═══
        // 对头发材质（贴图含 _HAIR 或网格名 Hair）做「亮度保留 + 按色板重染」：
        // 用 canvas 重绘贴图 RGB（alpha 发丝镂空保留），无 canvas 时退化为材质 color 染色。
        const hairMats: any[] = [];
        const hairTexCache = new Map<string, any>();
        let hairHarvested = false;
        const harvestHair = () => {
          if (hairHarvested) return;
          hairHarvested = true;
          root.traverse((o) => {
            const m = o as any & { material?: any | any[] };
            if (!m.isMesh || !m.material) return;
            const list = Array.isArray(m.material) ? m.material : [m.material];
            for (const mat of list) {
              if (mat && String(mat.name || "").includes("_HAIR")) {
                mat.userData = mat.userData || {};
                if (mat.userData.dollHairBase === undefined) mat.userData.dollHairBase = mat.map || null;
                if (!mat.userData.dollHairBaseColor) mat.userData.dollHairBaseColor = mat.color ? mat.color.clone() : null;
                hairMats.push(mat);
              }
            }
          });
        };
        const recolorHairTex = (base: any, hex: string): any => {
          try {
            const key = `${base.uuid}:${hex}`;
            const hit = hairTexCache.get(key);
            if (hit) return hit;
            const img = base.image;
            if (!img || typeof document === "undefined") return null;
            const w = img.width || img.videoWidth || 512;
            const h = img.height || img.videoHeight || 512;
            const c = document.createElement("canvas");
            c.width = w;
            c.height = h;
            const ctx = c.getContext("2d");
            if (!ctx) return null;
            ctx.drawImage(img, 0, 0, w, h);
            const data = ctx.getImageData(0, 0, w, h);
            const d = data.data;
            const s = hex.replace("#", "");
            const tr = parseInt(s.slice(0, 2), 16);
            const tg = parseInt(s.slice(2, 4), 16);
            const tb = parseInt(s.slice(4, 6), 16);
            for (let i = 0; i < d.length; i += 4) {
              const a = d[i + 3];
              if (!a) continue;
              const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
              const k = 0.3 + 0.9 * lum;
              d[i] = Math.min(255, Math.round(tr * k));
              d[i + 1] = Math.min(255, Math.round(tg * k));
              d[i + 2] = Math.min(255, Math.round(tb * k));
            }
            ctx.putImageData(data, 0, 0);
            const tex = new THREE.CanvasTexture(c);
            tex.flipY = base.flipY;
            tex.wrapS = base.wrapS;
            tex.wrapT = base.wrapT;
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.needsUpdate = true;
            hairTexCache.set(key, tex);
            return tex;
          } catch {
            return null;
          }
        };
        const paintHairTint = (hex: string) => {
          harvestHair();
          for (const mat of hairMats) {
            const base = mat.userData.dollHairBase;
            const baseColor = mat.userData.dollHairBaseColor;
            if (!hex) {
              if (base) mat.map = base;
              if (baseColor && mat.color) mat.color.copy(baseColor);
              mat.needsUpdate = true;
              continue;
            }
            const tex = base ? recolorHairTex(base, hex) : null;
            if (tex) {
              mat.map = tex;
              if (mat.color) mat.color.set(0xffffff);
            } else if (mat.color) {
              mat.color.set(hex);
            }
            mat.needsUpdate = true;
          }
        };
        let lastHairTint = "__init__";

        // v3.103.0：红通通打屁股 —— 贴合臀部的半透明红晕贴片，随 J_Bip_C_Hips 动，
        // spank（掌责，双掌红印）与 whip（鞭打，细长鞭痕）触发后 1.6s 渐隐，接疤痕消退。
        const buttBlush = new THREE.Group();
        buttBlush.name = "pink.buttBlush";
        buttBlush.visible = false;
        const blushMat = new THREE.MeshBasicMaterial({ color: 0xe5484a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
        const markMat = new THREE.MeshBasicMaterial({ color: 0xc83236, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
        for (const sx of [-1, 1]) {
          // Hips 局部 +Z 朝镜头正面，臀部在 -Z、髋骨下方
          const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.056, 14, 12), blushMat);
          cheek.scale.set(1.05, 0.92, 0.42);
          cheek.position.set(sx * 0.048, -0.085, -0.088);
          buttBlush.add(cheek);
          // 掌印：三道细指痕
          for (let k = -1; k <= 1; k++) {
            const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.032, 0.002), markMat);
            stripe.position.set(sx * 0.048 + k * 0.012, -0.081, -0.112);
            stripe.rotation.z = k * 0.12;
            buttBlush.add(stripe);
          }
        }
        root.add(buttBlush);
        const hipsNodeForBlush = findNode(root, "J_Bip_C_Hips");
        const blushFns: Array<() => void> = [];
        if (hipsNodeForBlush) {
          const vB = new THREE.Vector3();
          const qB = new THREE.Quaternion();
          const qRI = new THREE.Quaternion();
          blushFns.push(() => {
            root.updateMatrixWorld(true);
            hipsNodeForBlush.getWorldPosition(vB);
            root.worldToLocal(vB);
            hipsNodeForBlush.getWorldQuaternion(qB);
            root.getWorldQuaternion(qRI).invert();
            buttBlush.quaternion.copy(qRI.multiply(qB));
            buttBlush.position.copy(vB);
          });
        }
        let blushStrength = 0;
        let lastImpactKey = -1;
        let demoYawHold = false;
        const layerAlpha = (on: boolean, state: string) => (on ? (LAYER_OPACITY[state] ?? 1) : 0);
        /** v3.105：给衣层换目标值——透明与下滑都走时间缓动，方向决定是「穿上来」还是「脱下去」 */
        const retargetLayer = (st: NonNullable<ReturnType<typeof fadeLayers.get>>, nextOpacity: number, state: string) => {
          const goalSlide = LAYER_SLIDE[state] ?? 0;
          const prevTarget = st.target;
          if (Math.abs(nextOpacity - prevTarget) > 0.001) {
            st.from = st.cur;
            st.target = nextOpacity;
            st.tCur = 0;
            st.tDur = 0.45;
            if (nextOpacity > prevTarget) {
              // 穿衣：从肩上方（负位移）垂落归位；半褪补穿则从当前位滑回
              st.slideFrom = prevTarget < 0.01 ? -0.16 : st.slideCur;
              st.slideCur = st.slideFrom;
              st.slideTarget = goalSlide;
              st.slideT = 0;
              st.slideDur = 0.55;
            } else {
              // 脱衣：整件向下滑脱（off → 0.26）或褪到半褪位
              st.slideFrom = st.slideCur;
              st.slideTarget = goalSlide;
              st.slideT = 0;
              st.slideDur = 0.5;
            }
          } else if (Math.abs(goalSlide - st.slideTarget) > 0.0005) {
            st.slideFrom = st.slideCur;
            st.slideTarget = goalSlide;
            st.slideT = 0;
            st.slideDur = 0.45;
          }
        };
        const setLayerTarget = (name: string, on: boolean) => {
          const node = findNode(root, name);
          const st = node ? fadeLayers.get(node) : undefined;
          if (st) {
            st.on = on;
            retargetLayer(st, layerAlpha(on, st.state), st.state);
          } else if (node) node.visible = on;
        };
        /** v3.104.1：按褪衣态驱动 3D 衣层（worn/loose/half/off）——松则领口落一截 + 下滑，半褪则裁掉褪下去的一截 + 下滑，全程不透明 */
        const setLayerVisual = (name: string, state: string) => {
          const node = findNode(root, name);
          const st = node ? fadeLayers.get(node) : undefined;
          if (!st) return;
          st.state = state;
          retargetLayer(st, layerAlpha(st.on, state), state);
          const cut = LAYER_CUT[name]?.[state] ?? LAYER_NO_CUT[name] ?? NO_CUT_PLANE;
          st.cutFrom.copy(st.cutCur);
          st.cutTarget.set(cut[0], cut[1], cut[2]);
          st.cutT = 0;
          st.cutDur = 0.45;
        };
        /** v3.105.0：衣层染色——按名字推来的色值给衣层材质乘色（保留原贴图明暗），无染色则还原底色 */
        const paintLayerTint = (name: string, hex: string | null | undefined) => {
          const node = findNode(root, name);
          const st = node ? fadeLayers.get(node) : undefined;
          if (!st) return;
          const tint = hex ? new THREE.Color(hex) : null;
          for (const { mat, baseColor } of st.mats) {
            if (!baseColor || !mat.color) continue;
            if (tint) mat.color.copy(baseColor).lerp(tint, 0.88);
            else mat.color.copy(baseColor);
          }
        };
        const updateLayerFade = (dt: number) => {
          for (const [node, st] of fadeLayers) {
            if (st.tCur < 1) {
              st.tCur = Math.min(1, st.tCur + dt / st.tDur);
              const e = st.tCur * st.tCur * (3 - 2 * st.tCur);
              st.cur = st.from + (st.target - st.from) * e;
            } else {
              st.cur = st.target;
            }
            if (st.slideT < 1) {
              st.slideT = Math.min(1, st.slideT + dt / st.slideDur);
              const e = st.slideT * st.slideT * (3 - 2 * st.slideT);
              st.slideCur = st.slideFrom + (st.slideTarget - st.slideFrom) * e;
            } else {
              st.slideCur = st.slideTarget;
            }
            if (st.cutT < 1) {
              st.cutT = Math.min(1, st.cutT + dt / st.cutDur);
              const e = st.cutT * st.cutT * (3 - 2 * st.cutT);
              st.cutCur.lerpVectors(st.cutFrom, st.cutTarget, e);
            } else {
              st.cutCur.copy(st.cutTarget);
            }
            st.cutU.value.copy(st.cutCur);
            st.slideU.value = st.slideCur;
            node.visible = st.cur > 0.01;
            for (const { mat, baseOpacity } of st.mats) {
              mat.opacity = baseOpacity * st.cur;
              mat.transparent = st.cur < 0.995;
              mat.depthWrite = st.cur >= 0.995;
              mat.needsUpdate = true;
            }
          }
        };

        // ── v3.105.0：手动落手（掌印 / 鞭痕 / 红臀累积 / 臀肉余弹 / 留疤）──────────
        // 开「掌责·手 / 鞭责·鞭」后点 3D 画布：射线打到哪就落在哪，按最近骨骼判部位（左臀 / 右臀 / 臀中 / 背 / 左腿 / 右腿）。
        // v3.107.0：也能在控制条选「锁定部位」（左臀 / 右臀 / 臀中 / 背 / 左腿 / 右腿），锁定后点画布任意处都落在该部位。
        // 每一次落手：红臀累积（26s 慢退）+ 臀肉 Q 弹 + 姿态受击脉冲（spank/whip）+ 落点生成印痕 + 同步拍击/人声音效；
        // 印痕 22s 内由鲜红退成淡疤，淡疤一直留在身上（净痕按钮 / 刷新才清），并由 onImpact 写回人物卡。
        interface StrikeMark { tool: "hand" | "whip"; at: number; mat: any; blushMat: any; group: any; own: boolean }
        const strikeMarks: StrikeMark[] = [];
        let blushLevel = 0;
        let buttJiggleP = 0;
        let buttJiggleV = 0;
        let strikeCountLocal = 0;
        const markRed = new THREE.Color(0xc02730);
        const markScar = new THREE.Color(0xc79a9a);
        const strikeRay = new THREE.Raycaster();
        const strikeNdc = new THREE.Vector2();
        // 落点红晕贴片：径向渐变（中心浓、边沿化开），隔着衣裳也看得见「打红了」
        const blushTex = (() => {
          try {
            const cv = document.createElement("canvas");
            cv.width = 64; cv.height = 64;
            const g2 = cv.getContext("2d");
            if (!g2) return null;
            const grad = g2.createRadialGradient(32, 32, 2, 32, 32, 31);
            grad.addColorStop(0, "rgba(226,52,58,0.95)");
            grad.addColorStop(0.55, "rgba(222,66,70,0.55)");
            grad.addColorStop(1, "rgba(222,66,70,0)");
            g2.fillStyle = grad;
            g2.fillRect(0, 0, 64, 64);
            const tx = new THREE.CanvasTexture(cv);
            tx.colorSpace = THREE.SRGBColorSpace;
            tx.needsUpdate = true;
            return tx;
          } catch { return null; }
        })();
        const markBoneCache = new Map<string, Object3D | null>();
        const boneOf = (name: string) => {
          if (!markBoneCache.has(name)) markBoneCache.set(name, findNode(root, name) || null);
          return markBoneCache.get(name) || null;
        };
        const removeStrikeMark = (m: StrikeMark) => {
          m.group?.parent?.remove(m.group);
          m.group?.traverse?.((o: any) => { o.geometry?.dispose?.(); });
          m.mat.dispose?.();
          m.blushMat?.dispose?.();
        };
        // v3.107.0：锁定部位锚点 —— A-pose 下 root 局部坐标（+x 左 / +y 上 / +z 前），初始化时换算成骨局部
        const SPOT_REST: Record<StrikeSpot, { bone: string; p: [number, number, number] }> = {
          buttL: { bone: "J_Bip_C_Hips", p: [-0.072, 0.878, -0.158] },
          buttR: { bone: "J_Bip_C_Hips", p: [0.072, 0.878, -0.158] },
          butt: { bone: "J_Bip_C_Hips", p: [0, 0.892, -0.168] },
          back: { bone: "J_Bip_C_Chest", p: [0.018, 1.165, -0.122] },
          thighL: { bone: "J_Bip_L_UpperLeg", p: [-0.086, 0.64, -0.038] },
          thighR: { bone: "J_Bip_R_UpperLeg", p: [0.086, 0.64, -0.038] },
        };
        const spotAnchors = new Map<StrikeSpot, { bone: Object3D; local: Vector3 }>();
        /** 初始化（默认站立姿态）算一次：把各部位锚点记到对应骨骼的局部空间，之后随骨跟着姿态与转身走 */
        const ensureSpotAnchors = () => {
          if (spotAnchors.size) return;
          for (const key of Object.keys(SPOT_REST) as StrikeSpot[]) {
            const spec = SPOT_REST[key];
            const bone = boneOf(spec.bone);
            if (!bone) continue;
            root.updateMatrixWorld(true);
            bone.updateWorldMatrix(true, false);
            const world = new THREE.Vector3(spec.p[0], spec.p[1], spec.p[2]);
            root.localToWorld(world);
            spotAnchors.set(key, { bone, local: bone.worldToLocal(world) });
          }
        };
        const spotWorldPos = (spot: StrikeSpot): Vector3 | null => {
          ensureSpotAnchors();
          const a = spotAnchors.get(spot);
          if (!a) return null;
          a.bone.updateWorldMatrix(true, false);
          return a.bone.localToWorld(a.local.clone());
        };
        /** 射线命中点 → 落点部位：按命中点到各骨骼的距离判区（跪/趴/坐都不受身高坐标影响），左右按身体局部 x */
        const spotFromHit = (world: Vector3, local: Vector3): StrikeSpot => {
          const tmp = new THREE.Vector3();
          const distTo = (bn: string) => {
            const b = boneOf(bn);
            if (!b) return Infinity;
            b.getWorldPosition(tmp);
            return world.distanceTo(tmp.clone());
          };
          const dSpine = distTo("J_Bip_C_Spine");
          const dChest = distTo("J_Bip_C_Chest");
          const dHead = distTo("J_Bip_C_Head");
          const dHips = distTo("J_Bip_C_Hips");
          const dLegL = Math.min(distTo("J_Bip_L_UpperLeg"), distTo("J_Bip_L_LowerLeg"));
          const dLegR = Math.min(distTo("J_Bip_R_UpperLeg"), distTo("J_Bip_R_LowerLeg"));
          const left = local.x >= 0; // +x 为角色左侧（与 L 骨骼同侧）
          // 上身：离胸/肩比离臀近（且不是头顶）→ 背
          if ((dChest < dHips && dChest <= dSpine) || (dHead < dChest && dHead < dHips)) return "back";
          // 腿：最近骨是腿且比臀近得多 → 左/右腿
          const dLeg = Math.min(dLegL, dLegR);
          if (dLeg < dHips * 0.86 && dLeg < 0.36) return dLegL <= dLegR ? "thighL" : "thighR";
          // 臀区：靠中间（臀缝附近）算臀中，其余按左右臀瓣
          if (Math.abs(local.x) < 0.03) return "butt";
          return left ? "buttL" : "buttR";
        };
        /** 在骨面落点处贴一枚掌印 / 鞭痕 + 一团红晕：位置走骨局部，朝向按「背面朝外（-Z）」并随骨转动 */
        const spawnStrikeMark = (tool: "hand" | "whip", spot: StrikeSpot, worldHit: Vector3, atSec: number, own: boolean) => {
          const rootLocal = root.worldToLocal(worldHit.clone());
          // v3.107.0：部位 → 挂骨（左右臀 / 臀中挂 Hips，背挂胸，左右腿挂对应大腿骨）
          const boneName = spot === "back" ? "J_Bip_C_Chest"
            : spot === "thighL" ? "J_Bip_L_UpperLeg"
              : spot === "thighR" ? "J_Bip_R_UpperLeg"
                : "J_Bip_C_Hips";
          const bone = boneOf(boneName);
          if (!bone) return null;
          root.updateMatrixWorld(true);
          bone.updateWorldMatrix(true, false);
          const local = bone.worldToLocal(worldHit.clone());
          const frontSide = rootLocal.z > 0.02;
          const mat = new THREE.MeshBasicMaterial({ name: "pink.strikeMark", color: markRed.getHex(), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
          const blushMat = new THREE.MeshBasicMaterial({ name: "pink.strikeMark", map: blushTex || null, color: blushTex ? 0xffffff : 0xe05258, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
          const g = new THREE.Group();
          g.name = "pink.strikeMarkGroup";
          const seed = strikeMarks.length + 1;
          // 红晕底：落在哪就在哪晕开（隔着衣裙也看得见红）
          const hz = new THREE.Mesh(new THREE.PlaneGeometry(tool === "whip" ? 0.07 : 0.105, tool === "whip" ? 0.25 : 0.095), blushMat);
          hz.position.z = 0.0005;
          g.add(hz);
          if (tool === "hand") {
            // 掌印：掌丘 + 五指（按 1.3× 放大，全身镜头里也看得清）
            const palm = new THREE.Mesh(new THREE.CircleGeometry(0.031, 16), mat);
            palm.scale.set(0.88, 1.06, 1);
            palm.position.z = 0.0018;
            g.add(palm);
            for (let i = 0; i < 5; i++) {
              const a = -0.82 + i * 0.41;
              const finger = new THREE.Mesh(new THREE.PlaneGeometry(0.0098, 0.029 + (i === 2 ? 0.008 : i === 1 || i === 3 ? 0.004 : 0)), mat);
              finger.position.set(Math.sin(a) * 0.034, Math.cos(a) * 0.041, 0.0018);
              finger.rotation.z = -a;
              g.add(finger);
            }
          } else {
            // 鞭痕：细长抽痕 + 一道并行的浅痕
            const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.0115, 0.205), mat);
            stripe.position.z = 0.0018;
            stripe.rotation.z = (seed % 2 ? 1 : -1) * (0.26 + (seed % 5) * 0.045);
            g.add(stripe);
            const flank = new THREE.Mesh(new THREE.PlaneGeometry(0.0045, 0.165), mat);
            flank.position.set(0.0085, 0.004, 0.0018);
            flank.rotation.z = stripe.rotation.z - 0.06;
            g.add(flank);
          }
          // 压到骨面外侧 4mm 避开 z-fighting；位置跟骨，朝向固定为「面向外侧」
          const wiggle = (((seed * 37) % 11) - 5) * 0.004;
          g.position.copy(local);
          g.position.z += frontSide ? 0.004 : -0.004;
          g.position.x += spot === "thighL" || spot === "thighR" ? 0 : wiggle;
          const qBone = new THREE.Quaternion();
          bone.getWorldQuaternion(qBone);
          const qFace = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, frontSide ? 0 : Math.PI, 0));
          g.quaternion.copy(qBone.invert()).multiply(qFace);
          g.traverse((o: any) => { o.userData.isStrikeMark = true; });
          bone.add(g);
          const rec: StrikeMark = { tool, at: atSec, mat, blushMat, group: g, own };
          strikeMarks.push(rec);
          return rec;
        };
        const performStrike = (tool: "hand" | "whip", spot: StrikeSpot, worldHit: Vector3) => {
          const combo = strikeCountLocal;
          blushLevel = Math.min(1, blushLevel + (tool === "whip" ? 0.28 : 0.2));
          // v3.107.0：臀部晃动初速加大（鞭 > 掌），弹簧更软 → 余震更明显
          buttJiggleV += tool === "whip" ? 31 : 22;
          pulseRef.current = { kind: tool === "whip" ? "whip" : "spank", startAt: poseTime, key: (pulseRef.current.key | 0) + 1 };
          spawnStrikeMark(tool, spot, worldHit, poseTime, true);
          while (strikeMarks.length > 60) {
            const old = strikeMarks.shift();
            if (old) removeStrikeMark(old);
          }
          strikeCountLocal += 1;
          try { setStrikeCount(strikeCountLocal); } catch { /* ignore */ }
          // v3.107.0：音效同步 —— 拍击声随连击逐下加重；女声按工具/部位/连击选档，每 4 击歇一口气（不机械连叫）
          try {
            const strength = 1 + Math.min(0.62, combo * 0.035) * (tool === "whip" ? 0.9 : 1);
            playSlap(tool, { strength });
            const rest = combo >= 3 && combo % 4 === 3;
            if (!rest) {
              let mood: VoiceMood;
              if (tool === "whip") mood = spot === "back" || spot === "thighL" || spot === "thighR" ? "gasp" : combo % 2 ? "gasp" : "moan";
              else if (combo < 2) mood = "soft";
              else if (combo % 4 === 2) mood = "moan";
              else if (combo % 4 === 0) mood = combo >= 4 ? "gasp" : "soft";
              else mood = "soft";
              // v3.109.2：落手的人声也跟人偶性别走（旧版无论男女都叫女声）
              playVoice(gender === "female" ? "female" : "male", mood);
            }
          } catch { /* 没有 Web Audio 时静默 */ }
          onImpactRef.current?.(tool, { spot, count: strikeCountLocal });
        };
        const hitFromPointer = (clientX: number, clientY: number) => {
          const tool = strikeToolRef.current;
          if (!tool) return;
          // v3.107.0：选了锁定部位 → 点画布任意处都落在锁定的部位（不用瞄准，坐/跪/趴也能打准）
          const locked = strikeSpotRef.current;
          if (locked !== "auto") {
            const w = spotWorldPos(locked);
            if (w) { performStrike(tool, locked, w); return; }
          }
          const rect = dom.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          strikeNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
          camera.updateMatrixWorld();
          strikeRay.setFromCamera(strikeNdc, camera);
          const hits = strikeRay.intersectObject(root, true);
          const hit = hits.find((h) => {
            const o = h.object as Object3D & { visible?: boolean; material?: any };
            if (!o.visible) return false;
            const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
            return !mats.some((m) => m && m.name === "pink.strikeMark");
          });
          if (!hit) return;
          const world = hit.point.clone();
          const local = root.worldToLocal(world.clone());
          const spot = spotFromHit(world, local);
          performStrike(tool, spot, world);
        };
        const clearStrikes = () => {
          for (const m of [...strikeMarks]) {
            if (!m.own) continue;
            const i = strikeMarks.indexOf(m);
            if (i >= 0) strikeMarks.splice(i, 1);
            removeStrikeMark(m);
          }
          blushLevel = 0;
          buttJiggleP = 0;
          buttJiggleV = 0;
          strikeCountLocal = 0;
          try { setStrikeCount(0); } catch { /* ignore */ }
        };
        const updateStrikeMarks = (dt: number, t: number) => {
          blushLevel = Math.max(0, blushLevel - dt / 26);
          // 臀肉余弹：欠阻尼弹簧（v3.107 调软：k 70→50、c 8.5→5.6 → 打下去能晃 3–4 下才停）
          buttJiggleV += (-50 * buttJiggleP - 5.6 * buttJiggleV) * dt;
          buttJiggleP += buttJiggleV * dt;
          for (const m of strikeMarks) {
            const age = Math.max(0, t - m.at);
            const fresh = Math.max(0, 1 - age / 22);
            const fadeIn = Math.min(1, age / 0.08 + 0.15);
            m.mat.color.copy(markScar).lerp(markRed, fresh);
            m.mat.opacity = (0.2 + 0.62 * fresh) * fadeIn;
            // 落点红晕：鲜红时浓（隔着衣服也红通通），退成疤后只剩极淡一层
            if (m.blushMat) m.blushMat.opacity = (0.06 + 0.58 * Math.max(0, 1 - age / 30)) * fadeIn;
          }
        };
        /** 人物卡上的旧痕（掌印 / 鞭痕）→ 3D 臀上的淡疤（刷新 / 重进后仍看得到） */
        const syncScars = (marks: Array<{ label?: string; at?: number }>) => {
          for (const m of [...strikeMarks]) {
            if (m.own) continue;
            const i = strikeMarks.indexOf(m);
            if (i >= 0) strikeMarks.splice(i, 1);
            removeStrikeMark(m);
          }
          if (!Array.isArray(marks) || !marks.length) return;
          root.updateMatrixWorld(true);
          if (!boneOf("J_Bip_C_Hips")) return;
          const plans: Array<{ tool: "hand" | "whip"; x: number; y: number }> = [];
          for (const mk of marks.slice(-10)) {
            const label = String(mk?.label || "");
            if (/鞭|笞|抽/.test(label)) {
              plans.push({ tool: "whip", x: -0.085, y: 0.88 }, { tool: "whip", x: 0.075, y: 0.855 });
            } else if (/掌|臀|红|印|烙/.test(label)) {
              plans.push({ tool: "hand", x: 0.055, y: 0.875 });
            }
          }
          for (let i = 0; i < Math.min(plans.length, 10); i++) {
            const p = plans[i];
            const world = root.localToWorld(new THREE.Vector3(p.x, p.y, -0.152));
            const rec = spawnStrikeMark(p.tool, p.x >= 0 ? "buttL" : "buttR", world, poseTime - 60, false);
            if (rec) rec.mat.opacity = 0.2;
          }
        };

        // v3.103.0：手持兵刃（衣柜 held 槽 → 3D 右手挂件，与 jewelry 独立显隐）
        // 数据层已有 铁剑/折扇/拂尘/匕首/长枪/灯笼 六款，此处按名用原生几何体拼出并随手骨动。
        const heldWeapon = new THREE.Group();
        heldWeapon.name = "pink.heldWeapon";
        heldWeapon.visible = false;
        root.add(heldWeapon);
        const bladeMat = new THREE.MeshStandardMaterial({ color: 0xd8dde6, roughness: 0.24, metalness: 0.82 });
        const hiltMat = new THREE.MeshStandardMaterial({ color: 0x6b4328, roughness: 0.72, metalness: 0.06 });
        const silverMat = new THREE.MeshStandardMaterial({ color: 0xf2eee6, roughness: 0.35, metalness: 0.3 });
        const paperMat = new THREE.MeshStandardMaterial({ color: 0xf6dfae, roughness: 0.62, metalness: 0.0, emissive: 0x6b4a1c, emissiveIntensity: 0.35 });
        const weaponGold = new THREE.MeshStandardMaterial({ color: 0xdfa568, roughness: 0.28, metalness: 0.8 });
        const weaponHandR = findNode(root, "J_Bip_R_Hand");
        const setHeldWeapon = (name: string) => {
          for (const c of [...heldWeapon.children]) {
            c.traverse((o) => {
              const m = o as Object3D & { geometry?: { dispose: () => void } };
              m.geometry?.dispose();
            });
            heldWeapon.remove(c);
          }
          heldWeapon.visible = false;
          if (!name) return;
          heldWeapon.visible = true;
          const g = new THREE.Group();
          if (/剑|枪|匕首|刀/.test(name)) {
            const spear = /枪/.test(name);
            const dagger = /匕首/.test(name);
            const len = spear ? 0.92 : dagger ? 0.20 : 0.62;
            const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.004, len, 8), bladeMat);
            shaft.position.y = len / 2;
            g.add(shaft);
            const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.10, 8), hiltMat);
            grip.position.y = -0.05;
            g.add(grip);
            if (!spear) {
              const guard = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.010, 0.020), weaponGold);
              guard.position.y = 0.012;
              g.add(guard);
            }
            const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 10), weaponGold);
            pommel.position.y = -0.105;
            g.add(pommel);
          } else if (/扇/.test(name)) {
            for (let i = 0; i < 9; i++) {
              const a = -0.95 + (i / 8) * 1.9;
              const rib = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.17, 0.003), i === 0 || i === 8 ? hiltMat : paperMat);
              rib.position.set(Math.sin(a) * 0.085, Math.cos(a) * 0.085, 0);
              rib.rotation.z = -a;
              g.add(rib);
            }
            const pivot = new THREE.Mesh(new THREE.SphereGeometry(0.010, 10, 10), weaponGold);
            g.add(pivot);
          } else if (/拂尘/.test(name)) {
            const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.009, 0.20, 8), hiltMat);
            handle.position.y = 0.08;
            g.add(handle);
            for (let i = 0; i < 12; i++) {
              const a = (i / 12) * Math.PI * 2;
              const strand = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0008, 0.24, 5), silverMat);
              strand.position.set(Math.cos(a) * 0.028, 0.28, Math.sin(a) * 0.028);
              strand.rotation.z = Math.cos(a) * 0.28;
              strand.rotation.x = -Math.sin(a) * 0.28;
              g.add(strand);
            }
          } else if (/灯笼/.test(name)) {
            const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.42, 8), hiltMat);
            pole.position.y = 0.10;
            g.add(pole);
            const body = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 12), paperMat);
            body.scale.set(1, 1.2, 1);
            body.position.y = 0.34;
            g.add(body);
          }
          heldWeapon.add(g);
        };
        const heldWeaponFns: Array<() => void> = [];
        if (weaponHandR) {
          const qHand = new THREE.Quaternion();
          const qRootInvLocal = new THREE.Quaternion();
          const vHand = new THREE.Vector3();
          heldWeaponFns.push(() => {
            root.updateMatrixWorld(true);
            weaponHandR.getWorldPosition(vHand);
            root.worldToLocal(vHand);
            heldWeapon.position.copy(vHand);
            weaponHandR.getWorldQuaternion(qHand);
            root.getWorldQuaternion(qRootInvLocal).invert();
            qRootInvLocal.multiply(qHand);
            heldWeapon.quaternion.copy(qRootInvLocal);
          });
        }

        // 坐下时在身下垫一张素木圆凳（只作场景支撑，坐下才出现）；位置跟着骨盆世界坐标走，正背面都居中
        const woodMat = new THREE.MeshStandardMaterial({ color: 0x9a6b46, roughness: 0.78, metalness: 0.02 });
        const stool = new THREE.Group();
        stool.name = "doll.stool";
        stool.visible = false;
        const seatGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.05, 32);
        const seat = new THREE.Mesh(seatGeo, woodMat);
        seat.position.y = -0.025;
        seat.castShadow = true;
        seat.receiveShadow = true;
        stool.add(seat);
        const legGeo = new THREE.CylinderGeometry(0.018, 0.024, 1, 10);
        const stoolLegs: Array<{ position: { y: number }; scale: { y: number } }> = [];
        for (const [lx, lz] of [[0.13, 0.1], [-0.13, 0.1], [0.13, -0.1], [-0.13, -0.1]]) {
          const leg = new THREE.Mesh(legGeo, woodMat);
          leg.position.x = lx;
          leg.position.z = lz;
          leg.castShadow = true;
          leg.receiveShadow = true;
          stool.add(leg);
          stoolLegs.push(leg);
        }
        scene.add(stool);
        // v3.79 粉色女偶：511 骨 VRoid 骨架，GLB 不带片段，按 clip 程序化摆姿态
        const femBoneNames = [
          "J_Bip_C_Hips", "J_Bip_C_Spine", "J_Bip_C_Chest", "J_Bip_C_UpperChest", "J_Bip_C_Neck", "J_Bip_C_Head",
          "J_Bip_L_Shoulder", "J_Bip_R_Shoulder", "J_Bip_L_UpperArm", "J_Bip_R_UpperArm", "J_Bip_L_LowerArm", "J_Bip_R_LowerArm", "J_Bip_L_Hand", "J_Bip_R_Hand",
          "J_Bip_L_UpperLeg", "J_Bip_R_UpperLeg", "J_Bip_L_LowerLeg", "J_Bip_R_LowerLeg", "J_Bip_L_Foot", "J_Bip_R_Foot",
          "J_Bip_L_ToeBase", "J_Bip_R_ToeBase",
          "J_Sec_L_Bust1", "J_Sec_L_Bust2", "J_Sec_R_Bust1", "J_Sec_R_Bust2",
        ];
        type FemBone = { node: Object3D; rest: Quaternion; parentInv: Quaternion; restPos: Vector3 };
        const femBones = new Map<string, FemBone>();
if (isPink) {
root.updateMatrixWorld(true);
for (const name of femBoneNames) {
const node = findNode(root, name);
            if (!node || !node.parent) continue;
            const pq = new THREE.Quaternion();
            node.parent.getWorldQuaternion(pq);
femBones.set(name, { node, rest: node.quaternion.clone(), parentInv: pq.invert(), restPos: node.position.clone() });
}
}
// v3.97：男偶也缓存程序化骨骼（与粉偶同一套世界轴姿态算法）；站立时叠在自带 Idle 上，特殊姿势才从静息态驱动
const maleBoneNames = [
 "pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head",
 "clavicle_l", "clavicle_r", "upperarm_l", "upperarm_r", "lowerarm_l", "lowerarm_r", "hand_l", "hand_r",
 "thigh_l", "thigh_r", "calf_l", "calf_r", "foot_l", "foot_r",
];
type MaleBone = { node: Object3D; rest: Quaternion; parentInv: Quaternion; restPos: Vector3 };
const maleBones = new Map<string, MaleBone>();
if (!isPink) {
 root.updateMatrixWorld(true);
 for (const name of maleBoneNames) {
 const node = findNode(root, name);
 if (!node || !node.parent) continue;
 const pq = new THREE.Quaternion();
 node.parent.getWorldQuaternion(pq);
 maleBones.set(name, { node, rest: node.quaternion.clone(), parentInv: pq.invert(), restPos: node.position.clone() });
 }
}
const X_AXIS = new THREE.Vector3(1, 0, 0);
        const Y_AXIS = new THREE.Vector3(0, 1, 0);
        const Z_AXIS = new THREE.Vector3(0, 0, 1);
        const DEG = Math.PI / 180;
        const poseRot = (name: string, axis: Vector3, deg: number) => {
          const fb = femBones.get(name);
          if (!fb || !deg) return;
          const localAxis = axis.clone().applyQuaternion(fb.parentInv).normalize();
          const dq = new THREE.Quaternion().setFromAxisAngle(localAxis, deg * DEG);
          fb.node.quaternion.premultiply(dq);
        };
        // v3.103.0：精确复刻 Blender rot_world —— 每步取当前帧父世界四元数，
        // 世界轴左乘 dq_world * B；父骨骼大角度旋转后 rest parentInv 会过期，
        // 故 M 字开腿这类复合姿态必须用本函数而非 poseRot。
        const poseRotWorld = (name: string, axis: Vector3, deg: number) => {
          const fb = femBones.get(name);
          if (!fb || !deg || !fb.node.parent) return;
          const pw = new THREE.Quaternion();
          fb.node.parent.getWorldQuaternion(pw);
          // v3.107.0：轴先随 root 转身 —— 姿态相对角色自身；否则切到背面（root 转 180°）或拖动转体后
          // 左右/前后全反（撅臀会变成双臂上举），自由姿态/微调/M 字开腿在背面视角都不对
          const ax = axis.clone().applyQuaternion(root.quaternion);
          const localAxis = ax.applyQuaternion(pw.invert()).normalize();
          fb.node.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(localAxis, deg * DEG));
        };
        const poseMove = (name: string, axis: Vector3, dist: number) => {
          const fb = femBones.get(name);
          if (!fb) return;
          fb.node.position.addScaledVector(axis.clone().applyQuaternion(fb.parentInv).normalize(), dist);
        };
        const resetFemPose = () => {
          for (const fb of femBones.values()) { fb.node.quaternion.copy(fb.rest); fb.node.position.copy(fb.restPos); }
        };
        // 软肉二阶弹簧阻尼乳摇（跟随呼吸、摆动、走走、起舞、受击/高潮脉冲及鼠标转身角速度惯性）
        const jiggle = {
          pyL: 0, vyL: 0, pyR: 0, vyR: 0,
          pxL: 0, vxL: 0, pxR: 0, vxR: 0,
          prevYaw: 0,
          yawInit: false,
          prevYawVel: 0,
          prevBounce: 0,
          prevSway: 0,
          prevPulse: "none" as string,
          prevKey: -1,
        };
        const updateBreastJiggle = (dt: number, t: number, clip: string, curYaw: number) => {
          if (!femBones.has("J_Sec_L_Bust1") && !femBones.has("J_Sec_R_Bust1")) return;
          const step = Math.min(Math.max(dt, 0.001), 0.033);
          const restSet = new Set(restraintsRef.current || []);
          const fear = Math.max(0, Math.min(100, Number(fearRef.current) || 0));
          const prKind = pulseRef.current.kind;

          // 激励来源：转身角加速度 + 动作上下弹性 + 左右摆臀 + 呼吸微颤
          if (!jiggle.yawInit) {
            jiggle.prevYaw = curYaw;
            jiggle.yawInit = true;
          }
          const yawVel = (curYaw - jiggle.prevYaw) / step;
          const yawAcc = Math.max(-40, Math.min(40, (yawVel - jiggle.prevYawVel) / step));
          jiggle.prevYaw = curYaw;
          jiggle.prevYawVel = yawVel;

          const activeWalk = clip === "Walk_Loop" || clip === "Walk_Formal_Loop";
          const activeDance = clip === "Dance_Loop";
          const activeTalk = clip === "Idle_Talking_Loop";
          const breatheRate = prKind === "climax" ? 5.6 : (fear >= 65 || restSet.has("gag") || restSet.has("spreader")) ? 3.8 : 2.0;

          // 连续自然的软晃底波（静止待机也能感受到饱满水蜜桃呼吸与微妙软颤）
          const breatheLift = Math.sin(t * breatheRate);
          const idleSway = Math.sin(t * 1.45) * 0.55 + Math.sin(t * 2.35) * 0.28;
          const motionBounce = activeDance
            ? Math.sin(t * 4.8) * 1.85
            : activeWalk
              ? Math.sin(t * 8.4) * 1.35
              : activeTalk
                ? Math.sin(t * 3.4) * 0.55
                : breatheLift * 0.95;
          const motionSway = activeDance
            ? Math.cos(t * 2.4) * 1.45
            : activeWalk
              ? Math.cos(t * 4.2) * 0.85
              : idleSway * 0.85;

          // 瞬时动作冲击（切换进 climax/hit/shiver/spank/whip 时给一记饱满 Q 弹初速；
          // v3.105.0：同一类落手连点也要每一下都有冲量——按 pulse.key 判新，不只看 kind 变化）
          const prKey = pulseRef.current.key;
          if (prKind !== "none" && (prKind !== jiggle.prevPulse || prKey !== jiggle.prevKey)) {
            if (prKind === "climax") { jiggle.vyL += 84; jiggle.vyR += 94; jiggle.vxL += 36; jiggle.vxR -= 42; }
            else if (prKind === "hit") { jiggle.vyL -= 72; jiggle.vyR -= 66; jiggle.vxL += 32; jiggle.vxR += 24; }
            else if (prKind === "shiver") { jiggle.vyL += 30; jiggle.vyR -= 26; }
            else if (prKind === "spank") { jiggle.vyL += 66; jiggle.vyR += 60; jiggle.vxL += 34; jiggle.vxR -= 30; }
            else if (prKind === "whip") { jiggle.vyL += 88; jiggle.vyR += 94; jiggle.vxL += 44; jiggle.vxR -= 44; }
            jiggle.prevPulse = prKind;
            jiggle.prevKey = prKey;
          }
          const climaxTremor = prKind === "climax" ? Math.sin(t * 18.0) * 1.9 : 0;
          const shiverTremor = (prKind === "shiver" || fear >= 70) ? Math.sin(t * 22.0) * 0.95 : 0;

          // 欠阻尼弹簧（k=58 肉感偏软，c=5.2 余震 2-3 下温柔停稳），左右轻微异步更真实性感
          const k = 58, c = 5.2;
          const forceYL = (motionBounce + climaxTremor + shiverTremor) * 34 + (motionSway * 6.5);
          const forceYR = (motionBounce - climaxTremor * 0.25 + shiverTremor * 0.8) * 34 - (motionSway * 6.5) + 4.5 * Math.sin(t * 1.9 + 0.55);
          const forceXL = -yawAcc * 1.4 + motionSway * 16 + 3.2 * Math.sin(t * 1.55);
          const forceXR = -yawAcc * 1.4 + motionSway * 16 - 3.2 * Math.sin(t * 1.75 + 0.4);

          const integrate = (pos: number, vel: number, force: number, maxAmp: number) => {
            const acc = force - k * pos - c * vel;
            let nv = vel + acc * step;
            let np = pos + nv * step;
            if (np > maxAmp) { np = maxAmp; nv *= -0.35; }
            if (np < -maxAmp) { np = -maxAmp; nv *= -0.35; }
            return [np, nv] as const;
          };
          [jiggle.pyL, jiggle.vyL] = integrate(jiggle.pyL, jiggle.vyL, forceYL, 15.5);
          [jiggle.pyR, jiggle.vyR] = integrate(jiggle.pyR, jiggle.vyR, forceYR, 15.5);
          [jiggle.pxL, jiggle.vxL] = integrate(jiggle.pxL, jiggle.vxL, forceXL, 10.5);
          [jiggle.pxR, jiggle.vxR] = integrate(jiggle.pxR, jiggle.vxR, forceXR, 10.5);

          // 若穿了硬厚羽绒服/外套，收敛到温和自然（0.48）；裸体或薄衣时全量柔弹（1.0）
          const cladScale = layersRef.current.puffer ? 0.46 : layersRef.current.cardigan ? 0.68 : 1.0;
          const pL = jiggle.pyL * cladScale;
          const pR = jiggle.pyR * cladScale;
          const sL = jiggle.pxL * cladScale;
          const sR = jiggle.pxR * cladScale;

          // 二级滞后传递：Bust1 根部吃 0.42，Bust2 外侧饱满乳球吃 0.78 + 轻柔微侧倾
          poseRot("J_Sec_L_Bust1", X_AXIS, pL * 0.42);
          poseRot("J_Sec_L_Bust2", X_AXIS, pL * 0.78);
          poseRot("J_Sec_L_Bust1", Y_AXIS, sL * 0.45);
          poseRot("J_Sec_L_Bust2", Y_AXIS, sL * 0.72);
          poseRot("J_Sec_L_Bust1", Z_AXIS, -pL * 0.16);

          poseRot("J_Sec_R_Bust1", X_AXIS, pR * 0.42);
          poseRot("J_Sec_R_Bust2", X_AXIS, pR * 0.78);
          poseRot("J_Sec_R_Bust1", Y_AXIS, sR * 0.45);
          poseRot("J_Sec_R_Bust2", Y_AXIS, sR * 0.72);
          poseRot("J_Sec_R_Bust1", Z_AXIS, pR * 0.16);
        };
        // v3.105.0：姿态时间轴提前声明 —— 衣层穿脱触发的人偶配合动作、落手脉冲、印痕计时都以它为准
        let poseTime = 0;
        // v3.105.0：穿脱衣动作信号（dir: 1 = 穿衣 / -1 = 脱衣；start 为触发时刻的 poseTime）
        const dressFx = { start: -99, dir: 0 };
        // v3.105.0：自由姿态自动贴地 —— 各骨骼的「离地间隙」估计（骨节点到肢体外表面下缘），
        // 取最低接触点落到展台面（y=0），跪/坐/躺/趴不再陷进台面或悬在半空
        const GROUND_BONES: Array<[string, number]> = [
          ["J_Bip_L_Foot", 0.075], ["J_Bip_R_Foot", 0.075],
          ["J_Bip_L_ToeBase", 0.03], ["J_Bip_R_ToeBase", 0.03],
          ["J_Bip_L_LowerLeg", 0.052], ["J_Bip_R_LowerLeg", 0.052],
          ["J_Bip_L_UpperLeg", 0.082], ["J_Bip_R_UpperLeg", 0.082],
          ["J_Bip_C_Hips", 0.105], ["J_Bip_C_Spine", 0.085], ["J_Bip_C_Chest", 0.085],
          ["J_Bip_L_LowerArm", 0.032], ["J_Bip_R_LowerArm", 0.032],
          ["J_Bip_L_Hand", 0.02], ["J_Bip_R_Hand", 0.02],
          ["J_Bip_C_Head", 0.105],
        ];
        // v3.103.0：足部三档 + M 字开腿的 0.25s 平滑插值状态（flat / 关 → 0，零回归）
        const footEase = { relaxed: 0, pointed: 0, mSpread: 0, free: 0, lastT: -1 };
        // v3.109.1：easeDt = 真实经过时间（秒，上限 0.5）——低帧率下 M 字/足态/自由姿的缓动也不再拖成几秒
        const applyFemalePose = (t: number, clip: string, easeDt = 0.05) => {
          if (!femBones.size) return;
          resetFemPose();
          const footDt = footEase.lastT < 0 ? 1 : Math.max(0, Math.min(easeDt, 0.5));
          footEase.lastT = t;
          const fk = easeStepRealtime(footDt);
          const fp = footPoseRef.current;
          footEase.relaxed += ((fp === "relaxed" ? 1 : 0) - footEase.relaxed) * fk;
          footEase.pointed += ((fp === "pointed" ? 1 : 0) - footEase.pointed) * fk;
          footEase.mSpread += ((mSpreadRef.current ? 1 : 0) - footEase.mSpread) * fk;
          footEase.free += ((freePoseRef.current !== "none" && FREE_POSES[freePoseRef.current]?.gender !== "male" ? 1 : 0) - footEase.free) * fk;
          const ms = footEase.mSpread;
          const freeBlend = footEase.free * (1 - ms);
          const curPose = poseRef.current || "stand";
          const restSet = new Set(restraintsRef.current || []);
          const fear = Math.max(0, Math.min(100, Number(fearRef.current) || 0));
          const trembleAmp = fear >= 75 ? 1 : fear >= 55 ? 0.45 : 0;
          const tremble = trembleAmp ? Math.sin(t * 28.0) * 1.4 * trembleAmp : 0;
          // v3.90：呼吸节奏随高潮脉冲 / 惊颤 / 束缚（口球/分腿器）/ 恐惧动态变快
          const breatheRate = pulseRef.current.kind === "climax"
            ? 5.6
            : (fear >= 65 || restSet.has("gag") || restSet.has("spreader"))
              ? 3.8
              : 2.0;
          const breathe = Math.sin(t * breatheRate);
          const sway = Math.sin(t * 0.8);
          const slow = Math.sin(t * 0.5);
          // 默认：T-pose 双臂绕 Z 降到身侧、肘略弯；呼吸/重心轻微摆动
          const isV3 = femVer === "v3";
          let armL = isV3 ? 76 : 72, armR = isV3 ? 76 : 72, elbowL = isV3 ? 18 : 12, elbowR = isV3 ? 18 : 12;
          let armSwingL = isV3 ? -5 : 0, armSwingR = isV3 ? -5 : 0, armRaiseR = 0;
          let legSwingL = 0, legSwingR = 0, kneeL = 5, kneeR = 5;
          let legSpreadL = isV3 ? 1.4 : 2.5, legSpreadR = isV3 ? -1.4 : -2.5;
          let hipDrop = 0, bounce = 0;
          let rootTiltX = 0, rootLiftY = 0;
          let spineLeanX = 0, chestLeanX = 0;
          // v3.107.0：受击时的「翘臀 + 臀浪」—— buttKickX 骨盆前倾（臀往后上翘），clampZ 腿根夹紧-松开
          let buttKickX = 0, clampZ = 0;
          // v3.105.0：待机动作幅度加大 —— 重心摆动、抬头低头、肩胯微转都做出「活人」的量
          let hipSway = 2.6 * sway;
          let headYaw = 5.2 * slow, headNod = 2.6 * Math.sin(t * 0.7), headTilt = -2.6 * sway;
          let hipTilt = 1.8 * Math.sin(t * 0.8 + 0.5);

          // ── 9 种真实程序化骨骼姿态（优先于日常待机）──
          if (restSet.has("suspension")) {
            // 悬吊：双臂高举拉向顶部横梁、脚尖绷直微离地
            armL = -108; armR = -108; elbowL = 14; elbowR = 14;
            armSwingL = -10; armSwingR = -10;
            rootLiftY = 0.14 + 0.01 * Math.sin(t * 1.4);
            legSwingL = 4; legSwingR = 6; kneeL = 12; kneeR = 14;
            headNod = 22 + tremble; spineLeanX = -4;
            hipSway = 2.0 * Math.sin(t * 1.1);
          } else if (curPose === "kneel") {
            hipDrop = -0.34;
            legSwingL = -6; legSwingR = -6;
            kneeL = 112; kneeR = 112;
            spineLeanX = 8; headNod = 14 + tremble;
            armL = 76; armR = 76; elbowL = 28; elbowR = 28;
          } else if (curPose === "prostrate") {
            hipDrop = -0.46;
            spineLeanX = 48; chestLeanX = 32;
            legSwingL = -10; legSwingR = -10;
            kneeL = 116; kneeR = 116;
            armL = 26; armR = 26; armSwingL = -68; armSwingR = -68; elbowL = 20; elbowR = 20;
            headNod = -18 + tremble;
          } else if (curPose === "bend") {
            hipDrop = -0.06;
            spineLeanX = 52; chestLeanX = 24;
            legSpreadL = 12; legSpreadR = -12;
            legSwingL = -14; legSwingR = -14; kneeL = 10; kneeR = 10;
            armL = 54; armR = 54; armSwingL = -36; armSwingR = -36; elbowL = 32; elbowR = 32;
            headNod = -20 + tremble;
          } else if (curPose === "lie") {
            rootTiltX = -86; rootLiftY = 0.14;
            legSpreadL = 8; legSpreadR = -8;
            armL = 42; armR = 42; elbowL = 18; elbowR = 18;
            headNod = -10 + tremble;
          } else if (curPose === "spread") {
            hipDrop = -0.06;
            legSpreadL = 30; legSpreadR = -30;
            kneeL = 16; kneeR = 16;
            armL = 62; armR = 62; elbowL = 26; elbowR = 26;
            headNod = 10 + tremble;
          } else if (curPose === "legsUp") {
            rootTiltX = -86; rootLiftY = 0.16;
            legSwingL = -92; legSwingR = -92;
            legSpreadL = 20; legSpreadR = -20;
            kneeL = 24; kneeR = 24;
            armL = 34; armR = 34; elbowL = 22; elbowR = 22;
            headNod = 12 + tremble;
          } else if (curPose === "armsBack") {
            armL = 78; armR = 78; armSwingL = 28; armSwingR = 28;
            elbowL = 88; elbowR = 88; chestLeanX = -8;
            legSpreadL = 6; legSpreadR = -6;
            headNod = 8 + tremble;
          } else if (curPose === "sit" || clip === "Sitting_Idle_Loop") {
            hipDrop = -0.42; legSwingL = -84; legSwingR = -84; kneeL = 84; kneeR = 84; bounce = 0;
            armL = 70; armR = 70; elbowL = 22; elbowR = 22;
          } else if (clip === "Idle_Talking_Loop") {
            armR = 46; elbowR = 78 + 12 * Math.sin(t * 2.6); armRaiseR = 18 * Math.sin(t * 1.7);
            headYaw = 8 * Math.sin(t * 1.3); headNod = 4 * Math.sin(t * 2.4) + 2;
          } else if (clip === "Walk_Loop" || clip === "Walk_Formal_Loop") {
            const formal = clip === "Walk_Formal_Loop" ? 0.55 : 1;
            const ph = t * 4.2;
            legSwingL = -24 * Math.sin(ph) * formal; legSwingR = 24 * Math.sin(ph) * formal;
            kneeL = 6 + 26 * Math.max(0, Math.sin(ph + 0.9)) * formal; kneeR = 6 + 26 * Math.max(0, -Math.sin(ph + 0.9)) * formal;
            armSwingL = 16 * Math.sin(ph) * formal; armSwingR = -16 * Math.sin(ph) * formal;
            elbowL = 16; elbowR = 16; bounce = Math.abs(Math.cos(ph)) * 0.012 * formal;
            hipSway = 2.2 * Math.sin(ph); headYaw = 2 * Math.sin(ph);
          } else if (clip === "Dance_Loop") {
            const ph = t * 2.4;
            hipSway = 5 * Math.sin(ph);
            armL = 52 + 22 * Math.sin(ph); armR = 52 - 22 * Math.sin(ph);
            armSwingL = -20 + 18 * Math.cos(ph); armSwingR = -20 - 18 * Math.cos(ph);
            elbowL = 34 + 18 * Math.sin(ph + 0.7); elbowR = 34 - 18 * Math.sin(ph + 0.7);
            bounce = Math.abs(Math.sin(ph)) * 0.025; kneeL = 10; kneeR = 10; headTilt = 4 * Math.sin(ph);
          } else if (clip === "Interact") {
            armR = 50; elbowR = 60 + 15 * Math.sin(t * 2.2); headNod = 3 * Math.sin(t * 1.6);
          } else if (clip === "Sword_Idle") {
            armR = 48; armSwingR = -26; elbowR = 52; armL = 68; elbowL = 22;
          }

          // 若绑了分腿器，强制把双腿撑开到足够宽
          if (restSet.has("spreader")) {
            legSpreadL = Math.max(legSpreadL, 28);
            legSpreadR = Math.min(legSpreadR, -28);
          }
          // 若绑了五花大绑 / 缚住手腕，且未悬吊，则双臂收拢或反剪
          if ((restSet.has("bound") || restSet.has("wrist")) && !restSet.has("suspension")) {
            armL = 78; armR = 78; armSwingL = 24; armSwingR = 24; elbowL = 76; elbowR = 76;
          }
          // 恐惧高时低头微颤
          if (fear >= 65) headNod += 6 + tremble * 0.8;

          // v3.105.0：穿脱衣配合动作 —— 穿衣（dir=1）两臂上抬落肩、胸腰微展；脱衣（dir=-1）扭肩抖落、胯部左右晃
          const dressAge = t - dressFx.start;
          const dressEnv = dressAge >= 0 && dressAge < 0.9 ? Math.sin((dressAge / 0.9) * Math.PI) : 0;
          if (dressEnv > 0.001) {
            if (dressFx.dir > 0) {
              armL -= 30 * dressEnv;
              armR -= 30 * dressEnv;
              armSwingL -= 14 * dressEnv;
              armSwingR -= 14 * dressEnv;
              elbowL -= 14 * dressEnv;
              elbowR -= 14 * dressEnv;
              spineLeanX -= 5 * dressEnv;
              chestLeanX -= 4 * dressEnv;
              bounce += 0.016 * dressEnv;
            } else {
              armL += 8 * dressEnv;
              armR += 8 * dressEnv;
              elbowL += 16 * dressEnv;
              elbowR += 16 * dressEnv;
              hipSway += Math.sin(dressAge * 24) * 4.6 * dressEnv;
              spineLeanX += 5 * dressEnv;
              headTilt += Math.sin(dressAge * 18) * 3.2 * dressEnv;
              bounce += 0.01 * dressEnv;
            }
          }

          // v3.103.0：M 字开腿 —— 抹平站姿腿/臂标量，改由下方 M_SPREAD_ROTATIONS 按 ms 叠加
          if (ms > 0.001) {
            hipDrop = M_SPREAD_HIP_DROP * ms;
            rootTiltX = 0;
            rootLiftY = 0;
            legSwingL = 0; legSwingR = 0; kneeL = 0; kneeR = 0;
            legSpreadL = 0; legSpreadR = 0;
            armL = 0; armR = 0; elbowL = 0; elbowR = 0;
            armSwingL = 0; armSwingR = 0; armRaiseR = 0;
            hipSway *= 1 - ms;
          }

          // v3.89 → v3.105：瞬时反应动画外显 —— 全部加长、加大：
          // 高潮（3.6s 三阶段：起势弓背 → 峰值战栗仰头腿软 → 余韵回落）
          // 掌责/鞭打（受击前倾 + 臀腿收紧 + 高频余震，鞭打 ×1.55）
          // 受击 hit（0.8s 回弹）/ 惊颤 shiver（2.0s 瑟缩）
          const pr = pulseRef.current;
          if (pr.kind !== "none") {
            if (pr.startAt < 0) pr.startAt = t;
            const age = t - pr.startAt;
            if (pr.kind === "climax" && age < 3.6) {
              const full = Math.min(1, age / 3.6);
              const env = Math.sin(full * Math.PI);
              const peak = Math.min(1, age / 0.5) * Math.max(0, 1 - Math.max(0, age - 2.5) / 1.1);
              const quake = Math.sin(age * 34) * 1.9 * peak;
              spineLeanX -= 21 * env;                 // 弓背
              chestLeanX -= 15 * env;                 // 挺胸
              headNod -= 19 * peak;                   // 仰头
              hipSway += Math.sin(age * 24) * 4.6 * env + quake;
              headYaw += Math.sin(age * 27) * 2.6 * peak;
              armL -= 15 * env; armR -= 15 * env;     // 双臂绷开
              armSwingL -= 12 * env; armSwingR -= 12 * env;
              elbowL += 20 * env; elbowR += 20 * env;
              kneeL += 11 * peak; kneeR += 11 * peak; // 腿一软
              legSpreadL += 4 * peak; legSpreadR -= 4 * peak;
            } else if (pr.kind === "hit" && age < 0.8) {
              const env = Math.exp(-age * 4.6);
              spineLeanX += 20 * env;
              chestLeanX += 6 * env;
              headNod += 13 * env;
              hipSway += Math.sin(age * 42) * 4.4 * env;
              kneeL += 7 * env; kneeR += 7 * env;
            } else if (pr.kind === "shiver" && age < 2.0) {
              const env = Math.max(0, 1 - age / 2.0);
              const osc = Math.sin(age * 36) * env;
              hipSway += osc * 2.8;
              headYaw += Math.sin(age * 31) * 3.4 * env;
              headNod += 11 * env;
              armL -= 6 * env; armR -= 6 * env;
              elbowL += 14 * env; elbowR += 14 * env;
              kneeL += 5 * env; kneeR += 5 * env;
            } else if ((pr.kind === "spank" || pr.kind === "whip") && age < 1.6) {
              // 打屁股 / 鞭打：受击一记前倾弹动 + 高频颤动 + 臀腿收紧，鞭打幅度更大、余震更久
              const strong = pr.kind === "whip" ? 1.55 : 1;
              const env = Math.exp(-age * 3.4);
              const wobble = Math.sin(age * 33) * Math.exp(-age * 2.6);
              spineLeanX += 21 * strong * env;
              chestLeanX += 9 * strong * env;
              headNod += 13 * strong * env;
              hipSway += Math.sin(age * 46) * 4.6 * strong * env + wobble * 2.6 * strong;
              kneeL += 7 * strong * env; kneeR += 7 * strong * env;
              armL -= 6 * strong * env; armR -= 6 * strong * env;
              legSpreadL += 3 * strong * env; legSpreadR -= 3 * strong * env;
              // v3.107.0：臀被拍得一翘（骨盆前倾）= 撅起来；腿根一夹一放 + 余震，配 buttJiggleP 出「臀浪」
              buttKickX += 16 * strong * env + 6.5 * strong * wobble;
              clampZ += 5.5 * strong * env * Math.cos(age * 27) + 3.2 * strong * wobble;
            } else if (age >= (pr.kind === "climax" ? 3.6 : pr.kind === "spank" || pr.kind === "whip" ? 1.6 : pr.kind === "shiver" ? 2.0 : 0.8)) {
              pr.kind = "none";
            }
          }

          // M 字开腿激活时，基础站姿角随 (1-ms) 淡出，避免与大角度复合姿态冲突
          const baseW = 1 - Math.max(ms, freeBlend);
          const baseRot = (name: string, axis: Vector3, deg: number) => poseRot(name, axis, deg * baseW);

          root.rotation.x = rootTiltX * DEG;
          root.position.y = rootLiftY;

          if (hipDrop) poseMove("J_Bip_C_Hips", Y_AXIS, hipDrop);
          if (bounce) poseMove("J_Bip_C_Hips", Y_AXIS, bounce * baseW);
          baseRot("J_Bip_C_Hips", Z_AXIS, -hipSway * 0.35 + tremble * 0.3);
          baseRot("J_Bip_C_Hips", X_AXIS, hipTilt + buttKickX + buttJiggleP * 1.4);
          baseRot("J_Bip_C_Spine", Z_AXIS, hipSway * 0.8);
          baseRot("J_Bip_C_Spine", X_AXIS, spineLeanX + 0.8 * breathe);
          baseRot("J_Bip_C_Chest", X_AXIS, chestLeanX - 1.3 * breathe);
          baseRot("J_Bip_C_Chest", Z_AXIS, -hipSway * 0.5);
          baseRot("J_Bip_C_Neck", Z_AXIS, -headTilt * 0.35);
          baseRot("J_Bip_C_Head", X_AXIS, headNod);
          baseRot("J_Bip_C_Head", Y_AXIS, headYaw + tremble * 0.5);
          baseRot("J_Bip_C_Head", Z_AXIS, headTilt);
          baseRot("J_Bip_L_Shoulder", Z_AXIS, -4);
          baseRot("J_Bip_R_Shoulder", Z_AXIS, 4);
          baseRot("J_Bip_L_UpperArm", Z_AXIS, -armL - 1.2 * breathe);
          baseRot("J_Bip_R_UpperArm", Z_AXIS, armR + 1.2 * breathe);
          if (armSwingL) baseRot("J_Bip_L_UpperArm", X_AXIS, armSwingL);
          if (armSwingR) baseRot("J_Bip_R_UpperArm", X_AXIS, armSwingR);
          if (armRaiseR) baseRot("J_Bip_R_UpperArm", X_AXIS, -armRaiseR - 25);
          baseRot("J_Bip_L_LowerArm", Y_AXIS, -elbowL);
          baseRot("J_Bip_R_LowerArm", Y_AXIS, elbowR);
          baseRot("J_Bip_L_Hand", Z_AXIS, 4);
          baseRot("J_Bip_R_Hand", Z_AXIS, -4);
          baseRot("J_Bip_L_UpperLeg", Z_AXIS, legSpreadL - clampZ - buttJiggleP * 1.1);
          baseRot("J_Bip_R_UpperLeg", Z_AXIS, legSpreadR + clampZ + buttJiggleP * 1.1);
          baseRot("J_Bip_L_UpperLeg", X_AXIS, legSwingL - 3);
          baseRot("J_Bip_R_UpperLeg", X_AXIS, legSwingR - 3);
          baseRot("J_Bip_L_LowerLeg", X_AXIS, kneeL);
          baseRot("J_Bip_R_LowerLeg", X_AXIS, kneeR);
          baseRot("J_Bip_L_Foot", X_AXIS, -(legSwingL - 3 + kneeL));
          baseRot("J_Bip_R_Foot", X_AXIS, -(legSwingR - 3 + kneeR));
          // v3.103.0：足部三档姿态（在脚踝抵消角之后叠加，0.25s 平滑插值，flat 增益为 0）
          const relaxW = footEase.relaxed * baseW;
          const pointW = footEase.pointed * baseW;
          const footExtraX = relaxW * FOOT_POSE_ANGLES.relaxed.footXDeg + pointW * FOOT_POSE_ANGLES.pointed.footXDeg;
          const toeExtraX = relaxW * FOOT_POSE_ANGLES.relaxed.toeXDeg + pointW * FOOT_POSE_ANGLES.pointed.toeXDeg;
          if (footExtraX) {
            poseRot("J_Bip_L_Foot", X_AXIS, footExtraX);
            poseRot("J_Bip_R_Foot", X_AXIS, footExtraX);
          }
          if (toeExtraX) {
            poseRot("J_Bip_L_ToeBase", X_AXIS, toeExtraX);
            poseRot("J_Bip_R_ToeBase", X_AXIS, toeExtraX);
          }
          // v3.103.0：M 字开腿精确骨骼角（Blender→glTF 轴映射 + 世界轴左乘，与 Blender 实测 2mm 吻合）
          if (ms > 0.001) {
            root.updateMatrixWorld(true);
            for (const r of M_SPREAD_ROTATIONS) {
              const axis = r.axis === "X" ? X_AXIS : r.axis === "Y" ? Y_AXIS : Z_AXIS;
              poseRotWorld(r.bone, axis, r.deg * ms);
            }
          }
          // v3.103.0：自由姿态库（高收益曲线姿态，按 freeBlend 平滑切入）
          if (freeBlend > 0.001) {
            const def = FREE_POSES[freePoseRef.current];
            if (def && def.rots.length) {
              root.updateMatrixWorld(true);
              if (def.hipsDrop) poseMove("J_Bip_C_Hips", Y_AXIS, def.hipsDrop * freeBlend);
              if (def.hipsShift) {
                poseMove("J_Bip_C_Hips", X_AXIS, def.hipsShift[0] * freeBlend);
                poseMove("J_Bip_C_Hips", Y_AXIS, def.hipsShift[1] * freeBlend);
                poseMove("J_Bip_C_Hips", Z_AXIS, def.hipsShift[2] * freeBlend);
              }
              for (const r of def.rots) {
                const axis = r.axis === "X" ? X_AXIS : r.axis === "Y" ? Y_AXIS : Z_AXIS;
                poseRotWorld(r.bone, axis, r.deg * freeBlend);
              }
            }
            // v3.105.0：自由姿态也「活着」——呼吸、微摆、手臂轻晃（随 freeBlend），不再是一尊定格塑像
            const fm = freeBlend;
            root.updateMatrixWorld(true);
            poseRotWorld("J_Bip_C_Spine", X_AXIS, Math.sin(t * 1.15) * 1.8 * fm);
            poseRotWorld("J_Bip_C_Chest", Z_AXIS, Math.sin(t * 0.85 + 0.6) * 1.5 * fm);
            poseRotWorld("J_Bip_C_Chest", X_AXIS, -1.4 * breathe * fm);
            poseRotWorld("J_Bip_C_Head", Y_AXIS, Math.sin(t * 0.6) * 3.4 * fm);
            poseRotWorld("J_Bip_C_Head", X_AXIS, Math.sin(t * 0.9 + 1.1) * 1.5 * fm);
            poseRotWorld("J_Bip_L_UpperArm", Z_AXIS, Math.sin(t * 1.05) * 3.0 * fm);
            poseRotWorld("J_Bip_R_UpperArm", Z_AXIS, -Math.sin(t * 1.05 + 0.4) * 3.0 * fm);
            if (dressEnv > 0.001) {
              // 自由姿态 / M 字开腿下衣层切换也抬臂配合
              const gd = dressEnv * fm;
              poseRotWorld("J_Bip_L_UpperArm", Z_AXIS, 20 * gd);
              poseRotWorld("J_Bip_R_UpperArm", Z_AXIS, -20 * gd);
              poseRotWorld("J_Bip_C_Spine", X_AXIS, -4 * gd);
            }
            // v3.107.0：自由姿态（撅臀 / 跪趴 / 俯身…）下受击同样「翘臀 + 臀浪 + 腿根夹放」——打屁股的主场景
            if (Math.abs(buttKickX) > 0.005 || Math.abs(buttJiggleP) > 0.02) {
              root.updateMatrixWorld(true);
              poseRotWorld("J_Bip_C_Hips", X_AXIS, (buttKickX + buttJiggleP * 1.5) * fm);
              poseRotWorld("J_Bip_C_Spine", X_AXIS, -buttKickX * 0.32 * fm);
              const legQuake = (clampZ + buttJiggleP * 1.5) * fm;
              poseRotWorld("J_Bip_L_UpperLeg", Z_AXIS, -legQuake);
              poseRotWorld("J_Bip_R_UpperLeg", Z_AXIS, legQuake);
            }
          }
          // v3.105.0：姿态微调（7 轴滑杆 -1..1，零值不着墨）—— 叠加在自由姿态 / 基础站姿之上
          const twRots = tweakRotations(tweakRef.current);
          if (twRots.length) {
            root.updateMatrixWorld(true);
            for (const r of twRots) {
              const axis = r.axis === "X" ? X_AXIS : r.axis === "Y" ? Y_AXIS : Z_AXIS;
              poseRotWorld(r.bone, axis, r.deg);
            }
          }
          // v3.105.0：自由姿态自动贴地 —— 最低接触点落到台面，随 freeBlend 渐入
          if (freeBlend > 0.001) {
            root.updateMatrixWorld(true);
            const gv = new THREE.Vector3();
            let lowest = Infinity;
            for (const [bn, off] of GROUND_BONES) {
              const fb = femBones.get(bn);
              if (!fb) continue;
              fb.node.getWorldPosition(gv);
              const d = gv.y - off;
              if (d < lowest) lowest = d;
            }
            if (Number.isFinite(lowest)) root.position.y -= lowest * freeBlend;
          }
          // v3.103.0：足部形态键叠加（绷足弓 / 蜷趾 / 张趾 / 抬跟，与姿态无关）
          const shape = footShapeRef.current ? FOOT_SHAPES[footShapeRef.current] : undefined;
          if (shape) {
            root.updateMatrixWorld(true);
            for (const r of shape.rots) {
              const axis = r.axis === "X" ? X_AXIS : r.axis === "Y" ? Y_AXIS : Z_AXIS;
              poseRotWorld(r.bone, axis, r.deg);
            }
          }
        };

// ── v3.97：男偶程序化动画（参考粉偶的三条主线：呼吸/重心/九种真实姿势 + 高潮弓背/受击/惊颤）──
const mRot = (name: string, axis: Vector3, deg: number) => {
 const mb = maleBones.get(name);
 if (!mb || !deg) return;
 const localAxis = axis.clone().applyQuaternion(mb.parentInv).normalize();
 mb.node.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(localAxis, deg * DEG));
};
const mMove = (name: string, axis: Vector3, dist: number) => {
 const mb = maleBones.get(name);
 if (!mb || !dist) return;
 mb.node.position.addScaledVector(axis.clone().applyQuaternion(mb.parentInv).normalize(), dist);
};
const resetMaleRest = () => {
 for (const mb of maleBones.values()) { mb.node.quaternion.copy(mb.rest); mb.node.position.copy(mb.restPos); }
};
const applyMalePose = (t: number, clip: string) => {
 if (!maleBones.size) return;
 const curPose = poseRef.current || "stand";
 const restSet = new Set(restraintsRef.current || []);
 const fear = Math.max(0, Math.min(100, Number(fearRef.current) || 0));
 const trembleAmp = fear >= 75 ? 1 : fear >= 55 ? 0.45 : 0;
 const tremble = trembleAmp ? Math.sin(t * 28.0) * 1.4 * trembleAmp : 0;
 const breatheRate = pulseRef.current.kind === "climax"
 ? 5.6
 : (fear >= 65 || restSet.has("gag") || restSet.has("spreader"))
 ? 3.8
 : 2.0;
 const breathe = Math.sin(t * breatheRate);
 const sway = Math.sin(t * 0.8);
 const slow = Math.sin(t * 0.5);
 const pr = pulseRef.current;
 if (pr.kind !== "none" && pr.startAt < 0) pr.startAt = t;
 const prAge = pr.startAt >= 0 ? t - pr.startAt : 0;
 // 日常站姿叠加也要用的重心/头部变量（特殊姿势分支会按 curPose 重算并覆盖）
 let spineLeanX = 0, chestLeanX = 0, hipSway = 1.2 * sway;
 let headYaw = 3.5 * slow, headNod = 1.5 * Math.sin(t * 0.7), headTilt = -1.5 * sway;
 const proceduralBase = clip === "Idle_Loop" || !clip;
 const special = restSet.has("suspension") || restSet.has("spreader")
 || (restSet.has("bound") || restSet.has("wrist"))
 || curPose === "kneel" || curPose === "prostrate" || curPose === "bend" || curPose === "lie"
 || curPose === "spread" || curPose === "legsUp" || curPose === "armsBack" || curPose === "sit"
 || clip === "Sitting_Idle_Loop";

 if (special || proceduralBase) {
 // 站姿与特殊姿势：从静息 T-pose 程序化计算（自带的 Idle_Loop 原姿偏耸肩歪头，不再作为站姿底）
 resetMaleRest();
 let armL = 72, armR = 72, elbowL = 12, elbowR = 12;
 let armSwingL = 0, armSwingR = 0, armRaiseR = 0, legSwingL = 0, legSwingR = 0, kneeL = 5, kneeR = 5;
 let legSpreadL = 2.5, legSpreadR = -2.5, hipDrop = 0, bounce = 0, rootTiltX = 0, rootLiftY = 0;
 spineLeanX = 0; chestLeanX = 0; hipSway = 1.2 * sway;
 headYaw = 3.5 * slow; headNod = 1.5 * Math.sin(t * 0.7); headTilt = -1.5 * sway;
 if (restSet.has("suspension")) {
 armL = -108; armR = -108; elbowL = 14; elbowR = 14; armSwingL = -10; armSwingR = -10;
 rootLiftY = 0.14 + 0.01 * Math.sin(t * 1.4); legSwingL = 4; legSwingR = 6; kneeL = 12; kneeR = 14;
 headNod = 22 + tremble; spineLeanX = -4; hipSway = 2.0 * Math.sin(t * 1.1);
 } else if (curPose === "kneel") {
 hipDrop = -0.34; legSwingL = -6; legSwingR = -6; kneeL = 112; kneeR = 112; spineLeanX = 8; headNod = 14 + tremble;
 armL = 76; armR = 76; elbowL = 28; elbowR = 28;
 } else if (curPose === "prostrate") {
 hipDrop = -0.46; spineLeanX = 48; chestLeanX = 32; legSwingL = -10; legSwingR = -10; kneeL = 116; kneeR = 116;
 armL = 26; armR = 26; armSwingL = -68; armSwingR = -68; elbowL = 20; elbowR = 20; headNod = -18 + tremble;
 } else if (curPose === "bend") {
 hipDrop = -0.06; spineLeanX = 52; chestLeanX = 24; legSpreadL = 12; legSpreadR = -12;
 legSwingL = -14; legSwingR = -14; kneeL = 10; kneeR = 10; armL = 54; armR = 54;
 armSwingL = -36; armSwingR = -36; elbowL = 32; elbowR = 32; headNod = -20 + tremble;
 } else if (curPose === "lie") {
 rootTiltX = -86; rootLiftY = 0.14; legSpreadL = 8; legSpreadR = -8; armL = 42; armR = 42; elbowL = 18; elbowR = 18; headNod = -10 + tremble;
 } else if (curPose === "spread") {
 hipDrop = -0.06; legSpreadL = 30; legSpreadR = -30; kneeL = 16; kneeR = 16; armL = 62; armR = 62; elbowL = 26; elbowR = 26; headNod = 10 + tremble;
 } else if (curPose === "legsUp") {
 rootTiltX = -86; rootLiftY = 0.16; legSwingL = -92; legSwingR = -92; legSpreadL = 20; legSpreadR = -20;
 kneeL = 24; kneeR = 24; armL = 34; armR = 34; elbowL = 22; elbowR = 22; headNod = 12 + tremble;
 } else if (curPose === "armsBack") {
 armL = 78; armR = 78; armSwingL = 28; armSwingR = 28; elbowL = 88; elbowR = 88; chestLeanX = -8;
 legSpreadL = 6; legSpreadR = -6; headNod = 8 + tremble;
 } else if (curPose === "sit" || clip === "Sitting_Idle_Loop") {
 hipDrop = -0.42; legSwingL = -84; legSwingR = -84; kneeL = 84; kneeR = 84; armL = 70; armR = 70; elbowL = 22; elbowR = 22;
 }
 if (restSet.has("spreader")) { legSpreadL = Math.max(legSpreadL, 28); legSpreadR = Math.min(legSpreadR, -28); }
 if ((restSet.has("bound") || restSet.has("wrist")) && !restSet.has("suspension")) {
 armL = 78; armR = 78; armSwingL = 24; armSwingR = 24; elbowL = 76; elbowR = 76;
 }
 if (fear >= 65) headNod += 6 + tremble * 0.8;
 if (pr.kind === "climax" && prAge < 2.8) {
 const env = Math.sin((prAge / 2.8) * Math.PI);
 spineLeanX -= 4.2 * env; chestLeanX -= 3.4 * env; headNod -= 4.5 * env;
 hipSway += Math.sin(prAge * 22.0) * 1.4 * env; armL -= 3.0 * env; armR -= 3.0 * env; kneeL += 2.4 * env; kneeR += 2.4 * env;
 } else if (pr.kind === "hit" && prAge < 0.6) {
 const env = Math.exp(-prAge * 5.2);
 spineLeanX += 14 * env; headNod += 10 * env; hipSway += Math.sin(prAge * 38) * 3.2 * env;
 } else if (pr.kind === "shiver" && prAge < 1.5) {
 const env = Math.max(0, 1 - prAge / 1.5);
 hipSway += Math.sin(prAge * 34) * 1.8 * env; headYaw += Math.sin(prAge * 29) * 2.4 * env; headNod += 8 * env;
 } else if (prAge >= 2.8) {
 pr.kind = "none";
 }
 root.rotation.x = rootTiltX * DEG;
 root.position.y = rootLiftY;
 if (hipDrop) mMove("pelvis", Y_AXIS, hipDrop);
 if (bounce) mMove("pelvis", Y_AXIS, bounce);
 mRot("pelvis", Z_AXIS, -hipSway * 0.35 + tremble * 0.3);
 mRot("spine_01", Z_AXIS, hipSway * 0.45);
 mRot("spine_01", X_AXIS, spineLeanX * 0.55 + 0.6 * breathe);
 mRot("spine_02", X_AXIS, spineLeanX * 0.45 + 0.8 * breathe);
 mRot("spine_02", Z_AXIS, hipSway * 0.35);
 mRot("spine_03", X_AXIS, chestLeanX - 1.2 * breathe);
 mRot("spine_03", Z_AXIS, -hipSway * 0.5);
 mRot("neck_01", Z_AXIS, -headTilt * 0.35);
 mRot("neck_01", X_AXIS, headNod * 0.4);
 mRot("neck_01", Y_AXIS, headYaw * 0.4);
 mRot("head", X_AXIS, headNod * 0.6);
 mRot("head", Y_AXIS, headYaw * 0.6 + tremble * 0.3);
 mRot("head", Z_AXIS, headTilt);
 mRot("clavicle_l", Z_AXIS, -4);
 mRot("clavicle_r", Z_AXIS, 4);
 mRot("upperarm_l", Z_AXIS, -armL - 1.2 * breathe);
 mRot("upperarm_r", Z_AXIS, armR + 1.2 * breathe);
 if (armSwingL) mRot("upperarm_l", X_AXIS, armSwingL);
 if (armSwingR) mRot("upperarm_r", X_AXIS, armSwingR);
 if (armRaiseR) mRot("upperarm_r", X_AXIS, -armRaiseR - 25);
 mRot("lowerarm_l", Y_AXIS, -elbowL);
 mRot("lowerarm_r", Y_AXIS, elbowR);
 mRot("hand_l", Z_AXIS, 4);
 mRot("hand_r", Z_AXIS, -4);
 mRot("thigh_l", Z_AXIS, legSpreadL);
 mRot("thigh_r", Z_AXIS, legSpreadR);
 mRot("thigh_l", X_AXIS, legSwingL - 3);
 mRot("thigh_r", X_AXIS, legSwingR - 3);
 mRot("calf_l", X_AXIS, kneeL);
 mRot("calf_r", X_AXIS, kneeR);
 mRot("foot_l", X_AXIS, -(legSwingL - 3 + kneeL));
 mRot("foot_r", X_AXIS, -(legSwingR - 3 + kneeR));
 return;
 }

 // 日常站姿 / 行走 / 舞蹈：保留 Idle_Loop 等自带动画作底，只在它上面叠加呼吸、重心、微表情与反应脉冲
 root.rotation.x = 0;
 root.position.y = 0;
 const subtle = clip === "Idle_Loop" || clip === "Sitting_Idle_Loop" || !clip;
 mRot("pelvis", Z_AXIS, -hipSway * 0.28 + tremble * 0.3);
 mMove("pelvis", Y_AXIS, 0.0025 * breathe);
 mRot("spine_01", Z_AXIS, hipSway * 0.4);
 mRot("spine_01", X_AXIS, 0.65 * breathe);
 mRot("spine_02", X_AXIS, 0.95 * breathe);
 mRot("spine_02", Z_AXIS, hipSway * 0.25);
 mRot("spine_03", X_AXIS, -1.35 * breathe);
 mRot("spine_03", Z_AXIS, -hipSway * 0.45);
 mRot("neck_01", Z_AXIS, -headTilt * 0.3);
 mRot("neck_01", X_AXIS, headNod * 0.35);
 mRot("neck_01", Y_AXIS, headYaw * 0.35);
 mRot("head", X_AXIS, headNod * 0.65);
 mRot("head", Y_AXIS, headYaw * 0.65 + tremble * 0.35);
 mRot("head", Z_AXIS, headTilt);
 mRot("clavicle_l", Z_AXIS, -0.9 * breathe);
 mRot("clavicle_r", Z_AXIS, 0.9 * breathe);
 mRot("upperarm_l", Z_AXIS, -0.95 * breathe);
 mRot("upperarm_r", Z_AXIS, 0.95 * breathe);
 mRot("lowerarm_l", Y_AXIS, -0.6 * breathe);
 mRot("lowerarm_r", Y_AXIS, 0.6 * breathe);
 if (subtle) {
 mRot("upperarm_l", X_AXIS, 0.7 * slow);
 mRot("upperarm_r", X_AXIS, -0.7 * slow);
 mRot("thigh_l", Z_AXIS, 0.8 * sway);
 mRot("thigh_r", Z_AXIS, -0.8 * sway);
 }
 if (pr.kind === "climax" && prAge < 2.8) {
 const env = Math.sin((prAge / 2.8) * Math.PI);
 mRot("spine_01", X_AXIS, -1.8 * env);
 mRot("spine_02", X_AXIS, -1.6 * env);
 mRot("spine_03", X_AXIS, -1.8 * env);
 mRot("neck_01", X_AXIS, -1.5 * env);
 mRot("head", X_AXIS, -3.0 * env);
 mRot("pelvis", Z_AXIS, Math.sin(prAge * 22.0) * 1.2 * env);
 mRot("upperarm_l", Z_AXIS, -2.2 * env);
 mRot("upperarm_r", Z_AXIS, 2.2 * env);
 mRot("calf_l", X_AXIS, 2.0 * env);
 mRot("calf_r", X_AXIS, 2.0 * env);
 } else if (pr.kind === "hit" && prAge < 0.6) {
 const env = Math.exp(-prAge * 5.2);
 mRot("spine_01", X_AXIS, 7 * env);
 mRot("spine_02", X_AXIS, 7 * env);
 mRot("head", X_AXIS, 9 * env);
 mRot("pelvis", Z_AXIS, Math.sin(prAge * 38) * 3.0 * env);
 } else if (pr.kind === "shiver" && prAge < 1.5) {
 const env = Math.max(0, 1 - prAge / 1.5);
 mRot("pelvis", Z_AXIS, Math.sin(prAge * 34) * 1.8 * env);
 mRot("head", Y_AXIS, Math.sin(prAge * 29) * 2.4 * env);
 mRot("head", X_AXIS, 6 * env);
 mRot("spine_02", Z_AXIS, Math.sin(prAge * 27) * 1.2 * env);
 mRot("upperarm_l", Z_AXIS, -1.6 * env);
 mRot("upperarm_r", Z_AXIS, 1.6 * env);
 } else if (prAge >= 2.8) {
 pr.kind = "none";
 }
};

// ── 轻几何束缚与体内道具组（实时挂接骨骼世界坐标与旋转，随动作与姿势走；v3.96 精修眼罩/口球分离 + 肛塞/拉珠）──
        const ropeMat = new THREE.MeshStandardMaterial({ color: 0x9b2c24, roughness: 0.72, metalness: 0.08 });
        const leatherMat = new THREE.MeshStandardMaterial({ color: 0x1a1615, roughness: 0.36, metalness: 0.18 });
        const steelMat = new THREE.MeshStandardMaterial({ color: 0xb7b2aa, roughness: 0.2, metalness: 0.92 });
        const gagMat = new THREE.MeshStandardMaterial({ color: 0x17171a, roughness: 0.32, metalness: 0.12 });
        const holeMat = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.95, metalness: 0.0 });
        const plugMat = new THREE.MeshStandardMaterial({ color: 0x141219, roughness: 0.15, metalness: 0.26 });
        const beadMat = new THREE.MeshStandardMaterial({ color: 0x191522, roughness: 0.18, metalness: 0.22 });
        const gemMat = new THREE.MeshStandardMaterial({ color: 0x6b2c5c, roughness: 0.16, metalness: 0.55 });

        const gearGroup = new THREE.Group();
        gearGroup.name = "restraint.gear";
        scene.add(gearGroup);

        const mkTorus = (r: number, tube: number, mat: import("three").Material) => {
          const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 10, 28), mat);
          m.rotation.x = Math.PI / 2;
          return m;
        };
        const mkBridge = (mat: import("three").Material, radius = 0.012) => {
          const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, 10), mat);
          return m;
        };
        // 按局部椭圆轮廓弯曲一条细扁带（用于眼罩细头带 / 口球水平皮带）
        const mkHeadStrap = (rx: number, rz: number, height: number, thick: number, startA: number, endA: number, mat: import("three").Material) => {
          const segs = 36;
          const pts: Array<import("three").Vector3> = [];
          for (let i = 0; i <= segs; i++) {
            const a = startA + (endA - startA) * (i / segs);
            pts.push(new THREE.Vector3(Math.sin(a) * rx, 0, Math.cos(a) * rz));
          }
          const geom = new THREE.BufferGeometry();
          const verts: number[] = [];
          const indices: number[] = [];
          const hh = height * 0.5;
          const ht = thick * 0.5;
          for (let i = 0; i <= segs; i++) {
            const p = pts[i];
            const nLen = Math.hypot(p.x / (rx * rx), p.z / (rz * rz)) || 1;
            const nx = (p.x / (rx * rx)) / nLen;
            const nz = (p.z / (rz * rz)) / nLen;
            // 外上、外下、内上、内下
            verts.push(
              p.x + nx * ht, hh, p.z + nz * ht,
              p.x + nx * ht, -hh, p.z + nz * ht,
              p.x - nx * ht, hh, p.z - nz * ht,
              p.x - nx * ht, -hh, p.z - nz * ht,
            );
            if (i < segs) {
              const b = i * 4;
              const n = (i + 1) * 4;
              indices.push(b, b + 1, n, b + 1, n + 1, n); // 外
              indices.push(b + 2, n + 2, b + 3, b + 3, n + 2, n + 3); // 内
              indices.push(b, n, b + 2, b + 2, n, n + 2); // 上
              indices.push(b + 1, b + 3, n + 1, b + 3, n + 3, n + 1); // 下
            }
          }
          geom.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
          geom.setIndex(indices);
          geom.computeVertexNormals();
          return new THREE.Mesh(geom, mat);
        };

        // 胸绳/髋绳采用椭圆比例并包裹在 Group 内，完整跟随胸/髋骨四元数（适配 v3 丰满胸型与水蜜桃臀，全姿势零穿模零悬空）
        const chestRope1 = new THREE.Group();
        const chestRope2 = new THREE.Group();
        const hipRope = new THREE.Group();
        const collarRing = new THREE.Group();
        {
          // 实测 Body 在 y=1.168/1.050/0.917 的半宽×半厚 = 0.106×0.106 / 0.095×0.072 / 0.151×0.096
          // 取「皮肤半轴 + 绳管外裕」确保 360° 完整环抱零穿肉、零大幅悬空
          const cr1 = mkTorus(0.114, 0.008, ropeMat);
          cr1.scale.set(isPink ? 1.00 : 1.25, isPink ? 1.00 : 1.08, 1);
          chestRope1.add(cr1);
          const cr2 = mkTorus(0.103, 0.008, ropeMat);
          cr2.scale.set(isPink ? 1.00 : 1.30, isPink ? 0.80 : 1.04, 1);
          chestRope2.add(cr2);
          const hr = mkTorus(isPink ? 0.156 : 0.165, 0.008, ropeMat);
          hr.scale.set(1.00, isPink ? 0.69 : 0.88, 1);
          hipRope.add(hr);
          collarRing.add(mkTorus(isPink ? 0.064 : 0.072, 0.010, leatherMat));
        }
        const leashLine = mkBridge(ropeMat, 0.008);

        // v3.96：黑色宽弧形软垫眼罩（参考经典毛绒/皮具套件：双弧形眼眶全覆、中央鼻梁凹口避让、细松紧带绕脑后）
        const blindfoldMat = new THREE.MeshStandardMaterial({ color: 0x161414, roughness: 0.78, metalness: 0.04, side: THREE.DoubleSide });
        const blindfoldEdgeMat = new THREE.MeshStandardMaterial({ color: 0x262222, roughness: 0.62, metalness: 0.08 });
        const blindfoldBand = new THREE.Group();
        blindfoldBand.name = "restraint.blindfold";
        {
          // 前片双弧形软垫：x ∈ [-0.070, +0.070]，眼眶处低到 -0.021，中央鼻梁凹起到 -0.002，顶部微弧 +0.020
          const shape = new THREE.Shape();
          shape.moveTo(-0.070, 0.005);
          shape.bezierCurveTo(-0.068, 0.019, -0.038, 0.022, 0, 0.017);
          shape.bezierCurveTo(0.038, 0.022, 0.068, 0.019, 0.070, 0.005);
          shape.bezierCurveTo(0.068, -0.016, 0.040, -0.023, 0.016, -0.016);
          shape.quadraticCurveTo(0, -0.001, -0.016, -0.016);
          shape.bezierCurveTo(-0.040, -0.023, -0.068, -0.016, -0.070, 0.005);
          const padGeom = new THREE.ExtrudeGeometry(shape, {
            depth: 0.010,
            bevelEnabled: true,
            bevelThickness: 0.004,
            bevelSize: 0.003,
            bevelSegments: 3,
            curveSegments: 22,
          });
          // 沿 X 轴微弯贴合前脸曲率（覆盖脸面 z≈0.076..0.088，两翼向太阳穴收）
          const posAttr = padGeom.attributes.position as import("three").BufferAttribute;
          for (let i = 0; i < posAttr.count; i++) {
            const x = posAttr.getX(i);
            const z = posAttr.getZ(i);
            const bend = -x * x * 6.2;
            posAttr.setZ(i, z + bend + 0.094);
          }
          padGeom.computeVertexNormals();
          const padMesh = new THREE.Mesh(padGeom, blindfoldMat);
          blindfoldBand.add(padMesh);
          // 细松紧头带（紧贴太阳穴绕到脑后，起点 0.56 与软垫两翼无缝连接不悬空）
          const headStrap = mkHeadStrap(0.088, 0.095, 0.010, 0.004, 0.56, Math.PI * 2 - 0.56, blindfoldEdgeMat);
          headStrap.position.set(0, 0.003, -0.002);
          blindfoldBand.add(headStrap);
          // 脑后小日字扣
          const bfBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.014, 0.006), steelMat);
          bfBuckle.position.set(0, 0.003, -0.098);
          blindfoldBand.add(bfBuckle);
        }

        // v3.96：多孔黑球口球 + 水平黑皮带 + 两侧金属环扣（严格位于眼罩下方，净空≥1.0cm / 鼻梁≥3.0cm，绝不互相遮挡）
        const gagGroup = new THREE.Group();
        gagGroup.name = "restraint.gag";
        {
          // 局部原点放在头骨水平带中心 (0, gagY, 0)，球心贴嘴唇 z = 0.090
          const gagZ = 0.090;
          const ball = new THREE.Mesh(new THREE.SphereGeometry(0.021, 24, 18), gagMat);
          ball.position.set(0, 0, gagZ);
          gagGroup.add(ball);
          // 5 个黑色透气圆孔（中心 1 + 四角对称 4），带细微孔圈立体感
          const holeDirs: Array<[number, number, number]> = [
            [0, 0, 1],
            [-0.58, 0.42, 0.69],
            [0.58, 0.42, 0.69],
            [-0.58, -0.42, 0.69],
            [0.58, -0.42, 0.69],
          ];
          const holeGeo = new THREE.CylinderGeometry(0.0040, 0.0040, 0.003, 14);
          holeGeo.rotateX(Math.PI / 2);
          const rimGeo = new THREE.TorusGeometry(0.0043, 0.0009, 8, 16);
          for (const [dx, dy, dz] of holeDirs) {
            const dir = new THREE.Vector3(dx, dy, dz).normalize();
            const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
            const hole = new THREE.Mesh(holeGeo, holeMat);
            hole.position.copy(dir).multiplyScalar(0.0206).add(new THREE.Vector3(0, 0, gagZ));
            hole.quaternion.copy(q);
            gagGroup.add(hole);
            const rim = new THREE.Mesh(rimGeo, leatherMat);
            rim.position.copy(dir).multiplyScalar(0.0211).add(new THREE.Vector3(0, 0, gagZ));
            rim.quaternion.copy(q);
            gagGroup.add(rim);
          }
          // 穿过口球两侧的短皮耳与银色 D 环金属扣（外扩贴合脸颊外缘，绝不穿脸）
          for (const s of [-1, 1]) {
            const lug = new THREE.Mesh(new THREE.CylinderGeometry(0.0044, 0.0044, 0.011, 10), steelMat);
            lug.rotation.z = Math.PI / 2;
            lug.position.set(s * 0.022, 0, gagZ);
            gagGroup.add(lug);
            const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0076, 0.0018, 10, 20), steelMat);
            ring.rotation.y = Math.PI / 2;
            ring.position.set(s * 0.029, 0, gagZ + 0.001);
            gagGroup.add(ring);
            const tab = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.013, 0.004), leatherMat);
            tab.position.set(s * 0.036, 0, gagZ - 0.004);
            tab.rotation.y = -s * 0.42;
            gagGroup.add(tab);
            const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.0021, 8, 8), steelMat);
            rivet.position.set(s * 0.038, 0, gagZ - 0.002);
            gagGroup.add(rivet);
          }
          // 水平黑皮带（微外扩至 rx=0.095/rz=0.098、起点 0.34，完整环抱脸颊不穿模）
          const gagStrap = mkHeadStrap(0.095, 0.098, 0.013, 0.004, 0.34, Math.PI * 2 - 0.34, leatherMat);
          gagStrap.position.set(0, 0, -0.002);
          gagGroup.add(gagStrap);
          // 侧面皮带银色调节孔眼
          for (const s of [-1, 1]) {
            for (const ang of [1.2, 1.45, 1.7]) {
              const eyelet = new THREE.Mesh(new THREE.TorusGeometry(0.0023, 0.0006, 6, 10), steelMat);
              eyelet.position.set(s * Math.sin(ang) * 0.097, 0, Math.cos(ang) * 0.100 - 0.002);
              eyelet.rotation.y = s * (Math.PI / 2 - ang);
              gagGroup.add(eyelet);
            }
          }
          // 脑后金属扣
          const gagBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.016, 0.006), steelMat);
          gagBuckle.position.set(0, 0, -0.101);
          gagGroup.add(gagBuckle);
        }

        // v3.96/v3.97：臀后肛塞（适配 v3 水蜜桃臀：加长锥身稳入后庭、细颈不撑裂、尾端蝶翼底座清晰露在臀缝外绝不埋没）
        const analPlug = new THREE.Group();
        analPlug.name = "insertable.analPlug";
        {
          // 沿 +Z 指向身体内部插入，-Z 为露在臀缝外的底座尾端
          const lathePts = [
            new THREE.Vector2(0.001, 0.072),
            new THREE.Vector2(0.008, 0.060),
            new THREE.Vector2(0.016, 0.044),
            new THREE.Vector2(0.019, 0.030),
            new THREE.Vector2(0.013, 0.017),
            new THREE.Vector2(0.0075, 0.006),
            new THREE.Vector2(0.0075, -0.010),
          ];
          const bulbGeo = new THREE.LatheGeometry(lathePts, 24);
          bulbGeo.rotateX(Math.PI / 2); // 轴向转到 +Z
          const bulb = new THREE.Mesh(bulbGeo, plugMat);
          analPlug.add(bulb);
          // 精致椭圆/蝶翼防滑底座（贴合新水蜜桃臀缝外侧，清晰可见）
          const base = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.023, 0.008, 24), plugMat);
          base.rotation.x = Math.PI / 2;
          base.scale.set(0.92, 0.64, 1);
          base.position.set(0, 0, -0.013);
          analPlug.add(base);
          // 底座中心金属托与深紫晶饰
          const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.0105, 0.0020, 10, 20), steelMat);
          bezel.position.set(0, 0, -0.018);
          analPlug.add(bezel);
          const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.0095, 1), gemMat);
          gem.scale.set(1, 1, 0.55);
          gem.position.set(0, 0, -0.0195);
          analPlug.add(gem);
        }

        // v3.96：臀后拉珠（5 颗渐大渐小黑亮圆珠 + 细轴 + 末端银色拉环，支持按 depth 逐节显隐）
        const analBeads = new THREE.Group();
        analBeads.name = "insertable.analBeads";
        const beadsSwing = new THREE.Group();
        analBeads.add(beadsSwing);
        const beadMeshes: Array<import("three").Mesh> = [];
        const beadStems: Array<import("three").Mesh> = [];
        {
          const radii = [0.012, 0.015, 0.018, 0.014, 0.010];
          let cy = 0;
          let cz = 0;
          for (let i = 0; i < radii.length; i++) {
            const r = radii[i];
            if (i > 0) {
              const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.028, 10), plugMat);
              stem.position.set(0, cy - 0.011, cz - 0.006);
              stem.rotation.x = 0.52;
              beadsSwing.add(stem);
              beadStems.push(stem);
              cy -= 0.023;
              cz -= 0.012;
            }
            const bead = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), beadMat);
            bead.position.set(0, cy, cz);
            beadsSwing.add(bead);
            beadMeshes.push(bead);
          }
          // 末端银色金属拉环
          const pullStem = new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0034, 0.016, 8), plugMat);
          pullStem.position.set(0, cy - 0.014, cz - 0.005);
          pullStem.rotation.x = 0.35;
          beadsSwing.add(pullStem);
          const pullRing = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0025, 10, 24), steelMat);
          pullRing.position.set(0, cy - 0.032, cz - 0.009);
          beadsSwing.add(pullRing);
        }

        // v3.96：男偶轻几何生殖器组（随 arousal 0–100 从垂软平滑过渡到挺起增大一档）
        const maleOrganGroup = new THREE.Group();
        maleOrganGroup.name = "body.maleOrgan";
        const maleSkinMat = new THREE.MeshStandardMaterial({ color: 0x9a5c40, roughness: 0.48, metalness: 0.02 });
        const maleHeadMat = new THREE.MeshStandardMaterial({ color: 0x874741, roughness: 0.40, metalness: 0.03 });
        const shaftPivot = new THREE.Group();
        const shaftTip = new THREE.Object3D();
        maleOrganGroup.add(shaftPivot);
        {
          // 阴囊
          for (const s of [-1, 1]) {
            const test = new THREE.Mesh(new THREE.SphereGeometry(0.019, 14, 12), maleSkinMat);
            test.scale.set(0.92, 1.12, 0.96);
            test.position.set(s * 0.016, -0.026, -0.002);
            maleOrganGroup.add(test);
          }
          // 茎身与龟头沿 +Z 伸出，由 shaftPivot.rotation.x 控制俯仰角度
          const shaftGeo = new THREE.CylinderGeometry(0.013, 0.0155, 0.115, 18);
          shaftGeo.rotateX(Math.PI / 2);
          shaftGeo.translate(0, 0, 0.056);
          const shaft = new THREE.Mesh(shaftGeo, maleSkinMat);
          shaftPivot.add(shaft);
          const glansGeo = new THREE.SphereGeometry(0.0165, 18, 14);
          glansGeo.scale(0.98, 0.94, 1.24);
          const glans = new THREE.Mesh(glansGeo, maleHeadMat);
          glans.position.set(0, 0, 0.114);
          shaftPivot.add(glans);
          shaftTip.position.set(0, 0, 0.134);
          shaftPivot.add(shaftTip);
        }
        maleOrganGroup.visible = false;

        // v3.96：高潮射精 / 女性喷水轻粒子系统（预分配 24 颗，零运行时 GC）
        const fluidGroup = new THREE.Group();
        fluidGroup.name = "fx.fluidBurst";
        const fluidMat = new THREE.MeshStandardMaterial({
          color: isPink ? 0xdcf0f8 : 0xf6f3ea,
          roughness: 0.12,
          metalness: 0.06,
          transparent: true,
          opacity: isPink ? 0.72 : 0.92,
        });
        const DROP_COUNT = 24;
        const fluidDrops: Array<{
          mesh: import("three").Mesh;
          pos: import("three").Vector3;
          vel: import("three").Vector3;
          life: number;
          maxLife: number;
          active: boolean;
        }> = [];
        const dropGeo = new THREE.SphereGeometry(isPink ? 0.009 : 0.010, 8, 8);
        for (let i = 0; i < DROP_COUNT; i++) {
          const m = new THREE.Mesh(dropGeo, fluidMat);
          m.visible = false;
          fluidGroup.add(m);
          fluidDrops.push({
            mesh: m,
            pos: new THREE.Vector3(),
            vel: new THREE.Vector3(),
            life: 0,
            maxLife: 1,
            active: false,
          });
        }
        let lastFluidPulseKey = -1;
        let fluidWavesLeft = 0;
        let fluidNextWaveAt = 0;
        const vEmitOrigin = new THREE.Vector3();
        const vEmitFwd = new THREE.Vector3();
        const emitFluidWave = (isFem: boolean) => {
          if (isFem) {
            if (!boneHips) return;
            boneHips.getWorldPosition(vEmitOrigin);
            boneHips.getWorldQuaternion(qHips);
            qHips.multiply(hipsBindCorr);
            // v3 实测女偶外阴中心 (0, 0.855, 0.028) - Hips (0, 0.9422, 0.0041) = (0, -0.087, 0.024)
            vEmitOrigin.add(new THREE.Vector3(0, -0.086, 0.028).applyQuaternion(qHips));
            vEmitFwd.set(0, -0.22, 0.96).applyQuaternion(qHips).normalize();
          } else {
            shaftTip.getWorldPosition(vEmitOrigin);
            shaftTip.getWorldQuaternion(qHips);
            vEmitFwd.set(0, 0.34, 0.94).applyQuaternion(qHips).normalize();
          }
          let spawned = 0;
          for (const d of fluidDrops) {
            if (d.active) continue;
            d.active = true;
            d.life = 0;
            d.maxLife = isFem ? 0.65 + (spawned % 4) * 0.1 : 0.85 + (spawned % 4) * 0.12;
            d.pos.copy(vEmitOrigin);
            const spreadX = ((spawned % 5) - 2) * (isFem ? 0.11 : 0.06);
            const spreadY = ((spawned % 3) - 1) * (isFem ? 0.09 : 0.07);
            const speed = isFem ? 0.95 + (spawned % 4) * 0.22 : 1.15 + (spawned % 4) * 0.24;
            d.vel.copy(vEmitFwd).multiplyScalar(speed);
            d.vel.x += spreadX;
            d.vel.y += spreadY;
            d.mesh.position.copy(d.pos);
            d.mesh.visible = true;
            spawned += 1;
            if (spawned >= 8) break;
          }
        };
        const updateFluidFx = (dt: number, timeNow: number) => {
          const pr = pulseRef.current;
          if (pr.kind === "climax" && pr.key !== lastFluidPulseKey) {
            lastFluidPulseKey = pr.key;
            fluidWavesLeft = 3;
            fluidNextWaveAt = timeNow;
          }
          if (fluidWavesLeft > 0 && timeNow >= fluidNextWaveAt) {
            emitFluidWave(isPink);
            fluidWavesLeft -= 1;
            fluidNextWaveAt = timeNow + 0.34;
          }
          for (const d of fluidDrops) {
            if (!d.active) continue;
            d.life += dt;
            if (d.life >= d.maxLife) {
              d.active = false;
              d.mesh.visible = false;
              continue;
            }
            d.vel.y -= 2.4 * dt;
            d.pos.addScaledVector(d.vel, dt);
            const k = 1 - d.life / d.maxLife;
            d.mesh.position.copy(d.pos);
            d.mesh.scale.set(0.6 + 0.6 * k, 0.6 + 0.6 * k, 1.0 + 0.9 * k);
          }
        };
        let smoothArousal = 0;

        const wristCuffL = mkTorus(0.036, 0.008, ropeMat);
        const wristCuffR = mkTorus(0.036, 0.008, ropeMat);
        const wristLink = mkBridge(ropeMat, 0.009);
        const ankleCuffL = mkTorus(0.042, 0.009, steelMat);
        const ankleCuffR = mkTorus(0.042, 0.009, steelMat);
        const spreaderBar = mkBridge(steelMat, 0.012);
        const ankleRope = mkBridge(ropeMat, 0.009);
        const suspLineL = mkBridge(ropeMat, 0.009);
        const suspLineR = mkBridge(ropeMat, 0.009);
        gearGroup.add(
          chestRope1, chestRope2, hipRope, collarRing, leashLine, blindfoldBand, gagGroup,
          analPlug, analBeads, maleOrganGroup, fluidGroup,
          wristCuffL, wristCuffR, wristLink, ankleCuffL, ankleCuffR, spreaderBar, ankleRope,
          suspLineL, suspLineR,
        );

        // v3.103.2：女施主的手 / 足「虚空接触」动画 —— 不用任何手搓几何体，直接取项目自有 3D 女偶模型
        // （public/dolls/doll-female-v3.glb）的真实部件：右脚 JadeFeet 玉足（叠丝足贴图）+ 右手小臂连五指（Body 皮肤）。
        // 女偶资源懒加载（只有男偶第一次用到接触动画时才拉 16MB），运行时把 SkinnedMesh 目标骨骼烘焙成静态网格，
        // 再转到 maleOrganGroup 局部空间（茎身沿 +Z）做虚踏 / 套弄；contactRig 每帧跟随男偶下体位姿。
        const contactRig = new THREE.Group();
        contactRig.name = "fx.contactRig";
        contactRig.visible = false;
        const realFoot = new THREE.Group();
        realFoot.name = "fx.footModel";
        realFoot.visible = false;
        const realHand = new THREE.Group();
        realHand.name = "fx.handModel";
        realHand.visible = false;
        const cxFootR = new THREE.Group();
        const cxFootL = new THREE.Group();
        cxFootR.name = "fx.cxFootR";
        cxFootL.name = "fx.cxFootL";
        realFoot.add(cxFootR, cxFootL);
        contactRig.add(realFoot, realHand);
        // 接触肢体专用的小补光：让玉足的足弓 / 趾缝 / 掌纹有明暗，而不是靠自发光糊成一片
        const contactLight = new THREE.PointLight(0xffd9c4, 0.55, 0.9, 2);
        contactLight.position.set(0.18, 0.12, 0.2);
        contactRig.add(contactLight);
        // v3.103.3：被插入时的「独立肉棒模块」——一枚自带根囊的直立肉棒，只在动作脉冲期间挂在穴口 / 后门
        const insertRig = new THREE.Group();
        insertRig.name = "fx.insertPenetrate";
        insertRig.visible = false;
        const insPivot = new THREE.Group();
        {
          const insMat = new THREE.MeshStandardMaterial({ color: 0xd8917e, roughness: 0.55, metalness: 0.02, emissive: 0x2a1210, emissiveIntensity: 0.2 });
          const insShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0165, 0.0185, 0.130, 18), insMat);
          insShaft.rotation.x = Math.PI / 2;
          insShaft.position.z = 0.064;
          const insGlans = new THREE.Mesh(new THREE.SphereGeometry(0.0195, 18, 14), insMat);
          insGlans.scale.set(0.98, 0.94, 1.24);
          insGlans.position.z = 0.130;
          const insBallL = new THREE.Mesh(new THREE.SphereGeometry(0.021, 14, 12), insMat);
          insBallL.position.set(-0.018, -0.028, -0.002);
          const insBallR = new THREE.Mesh(new THREE.SphereGeometry(0.021, 14, 12), insMat);
          insBallR.position.set(0.018, -0.028, -0.002);
          insPivot.add(insShaft, insGlans, insBallL, insBallR);
          insertRig.add(insPivot);
        }
        gearGroup.add(insertRig);
        gearGroup.add(
          chestRope1, chestRope2, hipRope, collarRing, leashLine, blindfoldBand, gagGroup,
          analPlug, analBeads, maleOrganGroup, fluidGroup,
          contactRig,
          wristCuffL, wristCuffR, wristLink, ankleCuffL, ankleCuffR, spreaderBar, ankleRope,
          suspLineL, suspLineR,
        );

        let limbStarted = false;
        let limbBuilt = false;
        let contactShowKey = -1;
        let contactShownAt = 0;
        let penShowKey = -1;
        let penShownAt = 0;
        const startLimbAssets = () => {
          if (limbStarted) return;
          limbStarted = true;
          void (async () => {
            try {
              const loadedF = await loadFemaleDoll(loader, textureLoader, ["v3"]);
              if (disposed) return;
              const fRoot = loadedF.gltf.scene;
              const nudeF = prepTex(loadedF.nudeTex);
              if (disposed) return;
              fRoot.updateMatrixWorld(true);

              // 把女偶某个 SkinnedMesh 里「指定骨骼主导」的三角面烘焙成世界坐标下的静态网格（保留原 UV / 贴图材质）。
              const bakeLimb = (matPart: string, boneRe: RegExp, tex: import("three").Texture | null): import("three").Mesh | null => {
                let src: any = null;
                fRoot.traverse((o: any) => {
                  if (src || !o.isSkinnedMesh) return;
                  const mats = Array.isArray(o.material) ? o.material : [o.material];
                  if (mats.some((mm: any) => String(mm?.name || "").includes(matPart))) src = o;
                });
                if (!src || !src.geometry || !src.skeleton || !src.applyBoneTransform) return null;
                const geo = src.geometry;
                const pos = geo.getAttribute("position");
                const si = geo.getAttribute("skinIndex");
                const sw = geo.getAttribute("skinWeight");
                const uvA = geo.getAttribute("uv");
                const idx = geo.getIndex();
                if (!pos || !si || !sw) return null;
                const bonesArr: any[] = src.skeleton.bones || [];
                const keepBone = bonesArr.map((b: any) => boneRe.test(String(b?.name || "")));
                const n = pos.count;
                const keepV = new Uint8Array(n);
                const swArr = sw.array as ArrayLike<number>;
                const siArr = si.array as ArrayLike<number>;
                for (let i = 0; i < n; i++) {
                  let best = 0;
                  let bw = -1;
                  for (let k = 0; k < 4; k++) {
                    const w = swArr[i * 4 + k] || 0;
                    if (w > bw) { bw = w; best = siArr[i * 4 + k] || 0; }
                  }
                  if (keepBone[best]) keepV[i] = 1;
                }
                const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(n / 3);
                const outIdx: number[] = [];
                const remap = new Map<number, number>();
                const positions: number[] = [];
                const uvs: number[] = [];
                const v = new THREE.Vector3();
                const addV = (i: number) => {
                  const had = remap.get(i);
                  if (had !== undefined) return had;
                  v.fromBufferAttribute(pos, i);
                  src.applyBoneTransform(i, v);
                  v.applyMatrix4(src.matrixWorld);
                  const ni = positions.length / 3;
                  positions.push(v.x, v.y, v.z);
                  if (uvA) uvs.push(uvA.getX(i), uvA.getY(i));
                  remap.set(i, ni);
                  return ni;
                };
                for (let t = 0; t < triCount; t++) {
                  const a = idx ? idx.getX(t * 3) : t * 3;
                  const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
                  const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
                  if (!keepV[a] || !keepV[b] || !keepV[c]) continue;
                  outIdx.push(addV(a), addV(b), addV(c));
                }
                if (!outIdx.length) return null;
                const g = new THREE.BufferGeometry();
                g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
                if (uvs.length) g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
                g.setIndex(outIdx);
                g.computeVertexNormals();
                const mats = Array.isArray(src.material) ? src.material : [src.material];
                const srcMat: any = mats.find((mm: any) => String(mm?.name || "").includes(matPart)) || mats[0] || {};
                const mat: any = srcMat && srcMat.isMeshStandardMaterial
                  ? srcMat.clone()
                  : new THREE.MeshStandardMaterial({ map: srcMat?.map || null, roughness: 0.5, metalness: 0.02 });
                if (tex) mat.map = tex;
                mat.color?.set?.(0xffffff);
                mat.roughness = 0.5;
                mat.metalness = 0.02;
                mat.emissive?.set?.(0x33201c);
                mat.emissiveIntensity = 0.13;
                mat.side = THREE.DoubleSide;
                if (mat.map) { mat.map.colorSpace = THREE.SRGBColorSpace; mat.map.needsUpdate = true; }
                mat.needsUpdate = true;
                const mesh = new THREE.Mesh(g, mat);
                mesh.frustumCulled = false;
                mesh.castShadow = false;
                mesh.receiveShadow = false;
                return mesh;
              };

              // —— 双足：女偶 v3 的 JadeFeet 玉足，左右脚各取一只（Foot/ToeBase 主导顶点，保留原皮贴图）；两脚分列茎身左右虚夹 ——
              for (const sd of ["R", "L"] as const) {
                const footMesh = bakeLimb("JadeFeet_SKIN", new RegExp(`^J_Bip_${sd}_(Foot|ToeBase)$`), null);
                if (!footMesh) continue;
                const ankleW = new THREE.Vector3();
                const toeW = new THREE.Vector3();
                (findNode(fRoot, `J_Bip_${sd}_Foot`) as any)?.getWorldPosition(ankleW);
                (findNode(fRoot, `J_Bip_${sd}_ToeBase`) as any)?.getWorldPosition(toeW);
                const fwd = toeW.clone().sub(ankleW);
                fwd.y = 0; // 只取水平朝向：脚的长轴（脚跟→趾尖）在站姿里指向 +Z
                if (fwd.lengthSq() < 1e-10) fwd.set(0, 0, 1);
                fwd.normalize();
                const up0 = new THREE.Vector3(0, 1, 0);
                const up = up0.clone().addScaledVector(fwd, -up0.dot(fwd)).normalize();
                const sideV = new THREE.Vector3().crossVectors(fwd, up).normalize();
                const S = new THREE.Matrix4().makeBasis(fwd, up, sideV);
                const tf = new THREE.Vector3(0, 1, 0);                                   // 趾尖朝上
                const tu = new THREE.Vector3(sd === "R" ? 1 : -1, 0, 0);                 // 脚背朝外 → 脚底朝内（对向茎身）
                const T = new THREE.Matrix4().makeBasis(tf, tu, new THREE.Vector3().crossVectors(tf, tu).normalize());
                const Rm = T.clone().multiply(S.clone().transpose());
                const fg: any = footMesh.geometry;
                fg.applyMatrix4(Rm);
                fg.computeBoundingBox();
                const fb = fg.boundingBox;
                if (fb) {
                  const size = new THREE.Vector3();
                  fb.getSize(size);
                  const dx = sd === "R" ? 0.020 - fb.min.x : -0.020 - fb.max.x;
                  fg.translate(dx, -((fb.min.y + fb.max.y) / 2) - size.y * 0.05, -((fb.min.z + fb.max.z) / 2));
                  fg.computeBoundingBox();
                }
                (sd === "R" ? cxFootR : cxFootL).add(footMesh);
              }

              // —— 手：Body 皮肤网格里的右前臂 + 右手五指；先把手指弯成环握，再烘焙 ——
              const curl = (name: string, rz: number) => {
                const b: any = findNode(fRoot, name);
                if (b) b.rotation.z += rz;
              };
              for (const fn of ["Index", "Middle", "Ring", "Little"]) {
                curl(`J_Bip_R_${fn}1`, -1.05);
                curl(`J_Bip_R_${fn}2`, -1.0);
                curl(`J_Bip_R_${fn}3`, -0.55);
              }
              curl("J_Bip_R_Thumb1", -0.3);
              curl("J_Bip_R_Thumb2", -0.4);
              curl("J_Bip_R_Thumb3", -0.4);
              fRoot.updateMatrixWorld(true);
              const handMesh = bakeLimb(
                "Body_00_SKIN",
                /^J_Bip_R_(LowerArm|Hand|Index[123]|Middle[123]|Ring[123]|Little[123]|Thumb[123])$/,
                nudeF,
              );
              if (handMesh) {
                const hp = (nm: string) => {
                  const v = new THREE.Vector3();
                  (findNode(fRoot, nm) as any)?.getWorldPosition(v);
                  return v;
                };
                const elbowW = hp("J_Bip_R_LowerArm");
                const wristW = hp("J_Bip_R_Hand");
                const kn = ["Index1", "Middle1", "Ring1", "Little1"].map((s) => hp(`J_Bip_R_${s}`));
                const tips = ["Index3", "Middle3", "Ring3", "Little3"].map((s) => hp(`J_Bip_R_${s}`));
                const meanOf = (arr: import("three").Vector3[]) => arr.reduce((acc, p) => acc.add(p), new THREE.Vector3()).multiplyScalar(1 / arr.length);
                const knMean = meanOf(kn);
                const tipMean = meanOf(tips);
                const armDir = wristW.clone().sub(elbowW).normalize();
                const gRaw = kn[3].clone().sub(kn[0]).normalize();
                const gAxis = gRaw.clone().addScaledVector(armDir, -gRaw.dot(armDir)).normalize();
                const aAxis = armDir.clone().addScaledVector(gAxis, -armDir.dot(gAxis)).normalize();
                const S = new THREE.Matrix4().makeBasis(gAxis, aAxis, new THREE.Vector3().crossVectors(gAxis, aAxis).normalize());
                const G = new THREE.Vector3(0, 0, 1);                         // 握持轴沿茎身 +Z
                const A = new THREE.Vector3(-1, 0.14, 0.06).normalize();      // 小臂从画右探入、指向茎身
                const N = new THREE.Vector3().crossVectors(G, A).normalize();
                const T = new THREE.Matrix4().makeBasis(G, A, N);
                const Rm = T.clone().multiply(S.clone().transpose());
                const palmDir = tipMean.clone().sub(knMean).normalize();
                const gripWorld = knMean.clone().addScaledVector(palmDir, 0.022);
                const hg: any = handMesh.geometry;
                hg.applyMatrix4(Rm);
                const gripRot = gripWorld.clone().applyMatrix4(Rm);
                hg.translate(-gripRot.x, -gripRot.y, -gripRot.z);
                realHand.add(handMesh);
              }
              limbBuilt = true;
            } catch {
              /* 女偶资源缺失时仅不显示接触肢体，不影响主场景 */
            }
          })();
        };

        // 缓存关键骨骼引用，避免每帧 traverse 全树
        const boneChest = findNode(root, isPink ? "J_Bip_C_Chest" : "spine_02");
        const boneHips = findNode(root, isPink ? "J_Bip_C_Hips" : "pelvis");
        const analAnchor = isPink ? findNode(root, "AnalAnchor") : undefined;
        const boneNeck = findNode(root, isPink ? "J_Bip_C_Neck" : "neck_01");
        const boneHead = findNode(root, isPink ? "J_Bip_C_Head" : "head");
        const boneHandL = findNode(root, isPink ? "J_Bip_L_Hand" : "hand_l");
        const boneHandR = findNode(root, isPink ? "J_Bip_R_Hand" : "hand_r");
        const boneFootL = findNode(root, isPink ? "J_Bip_L_Foot" : "foot_l");
        const boneFootR = findNode(root, isPink ? "J_Bip_R_Foot" : "foot_r");

        // 计算骨骼在静息态下相对于 root 的反向校正四元数：
        // 女偶 VRoid 的 J_Bip_C_Head 静息态绕 X 轴旋转 -89.4°（localY 指向脑后、localZ 指向头顶）；
        // 乘以 headBindCorr 后，道具始终处于标准「+X右 / +Y上 / +Z前」坐标系且 100% 跟随真实头部转动。
        root.updateMatrixWorld(true);
        const qRootInv = new THREE.Quaternion();
        const qBindTmp = new THREE.Quaternion();
        root.getWorldQuaternion(qRootInv);
        qRootInv.invert();
        const headBindCorr = new THREE.Quaternion();
        if (boneHead) {
          boneHead.getWorldQuaternion(qBindTmp);
          headBindCorr.copy(qRootInv).multiply(qBindTmp).invert();
        }
        const hipsBindCorr = new THREE.Quaternion();
        if (boneHips) {
          boneHips.getWorldQuaternion(qBindTmp);
          hipsBindCorr.copy(qRootInv).multiply(qBindTmp).invert();
        }
        const chestBindCorr = new THREE.Quaternion();
        if (boneChest) {
          boneChest.getWorldQuaternion(qBindTmp);
          chestBindCorr.copy(qRootInv).multiply(qBindTmp).invert();
        }
        const neckBindCorr = new THREE.Quaternion();
        if (boneNeck) {
          boneNeck.getWorldQuaternion(qBindTmp);
          neckBindCorr.copy(qRootInv).multiply(qBindTmp).invert();
        }
        const handLBindCorr = new THREE.Quaternion();
        const handRBindCorr = new THREE.Quaternion();
        if (boneHandL) { boneHandL.getWorldQuaternion(qBindTmp); handLBindCorr.copy(qRootInv).multiply(qBindTmp).invert(); }
        if (boneHandR) { boneHandR.getWorldQuaternion(qBindTmp); handRBindCorr.copy(qRootInv).multiply(qBindTmp).invert(); }
        const footLBindCorr = new THREE.Quaternion();
        const footRBindCorr = new THREE.Quaternion();
        if (boneFootL) { boneFootL.getWorldQuaternion(qBindTmp); footLBindCorr.copy(qRootInv).multiply(qBindTmp).invert(); }
        if (boneFootR) { boneFootR.getWorldQuaternion(qBindTmp); footRBindCorr.copy(qRootInv).multiply(qBindTmp).invert(); }

        const vA = new THREE.Vector3();
        const vB = new THREE.Vector3();
        const vMid = new THREE.Vector3();
        const vDir = new THREE.Vector3();
        const vOff = new THREE.Vector3();
        const qHead = new THREE.Quaternion();
        const qHips = new THREE.Quaternion();
        const qChest = new THREE.Quaternion();
        const qProp = new THREE.Quaternion();
        const qFix = new THREE.Quaternion();
        const eFix = new THREE.Euler();
        const UP_AXIS = new THREE.Vector3(0, 1, 0);
        const placeBridge = (mesh: import("three").Mesh, a: Vector3, b: Vector3) => {
          vMid.addVectors(a, b).multiplyScalar(0.5);
          vDir.subVectors(b, a);
          const len = vDir.length();
          if (len < 0.01) { mesh.visible = false; return; }
          mesh.visible = true;
          mesh.position.copy(vMid);
          mesh.scale.set(1, len, 1);
          mesh.quaternion.setFromUnitVectors(UP_AXIS, vDir.normalize());
        };
        const getBonePos = (bone: Object3D | undefined, out: Vector3): boolean => {
          if (!bone) return false;
          bone.getWorldPosition(out);
          return true;
        };
        const updateRestraintGear = (timeNow = 0, dt = 0.016) => {
          const rs = new Set(restraintsRef.current || []);
          const ins = insertablesRef.current || [];
          const rearIns = ins.filter((i) => i.where === "rear");
          const hasPlug = rearIns.some((i) => /塞|plug/i.test(String(i.name || "")));
          const beadItem = rearIns.find((i) => /珠|bead/i.test(String(i.name || "")));
          const hasBeads = Boolean(beadItem);
          const hasMouthBall = ins.some((i) => i.where === "mouth" && /球|gag/i.test(String(i.name || "")));

          const hasRope = rs.has("rope") || rs.has("bound");
          chestRope1.visible = hasRope;
          chestRope2.visible = hasRope;
          hipRope.visible = hasRope;
          if (hasRope) {
            if (boneChest && getBonePos(boneChest, vA)) {
              boneChest.getWorldQuaternion(qChest);
              qChest.multiply(chestBindCorr);
              vOff.set(0, isPink ? 0.068 : 0.04, isPink ? 0.037 : 0.0).applyQuaternion(qChest);
              chestRope1.position.copy(vA).add(vOff);
              chestRope1.quaternion.copy(qChest);
              vOff.set(0, isPink ? -0.050 : -0.05, isPink ? 0.018 : 0.0).applyQuaternion(qChest);
              chestRope2.position.copy(vA).add(vOff);
              chestRope2.quaternion.copy(qChest);
            }
            if (boneHips && getBonePos(boneHips, vA)) {
              boneHips.getWorldQuaternion(qHips);
              qHips.multiply(hipsBindCorr);
              vOff.set(0, isPink ? -0.025 : 0, isPink ? -0.014 : 0).applyQuaternion(qHips);
              hipRope.position.copy(vA).add(vOff);
              hipRope.quaternion.copy(qHips);
            }
          }
          const hasCollar = rs.has("collar") || rs.has("leash");
          collarRing.visible = hasCollar;
          if (hasCollar && boneNeck && getBonePos(boneNeck, vA)) {
            boneNeck.getWorldQuaternion(qProp);
            qProp.multiply(neckBindCorr);
            vOff.set(0, 0.01, isPink ? 0.004 : 0).applyQuaternion(qProp);
            collarRing.position.copy(vA).add(vOff);
            collarRing.quaternion.copy(qProp);
          }
          if (rs.has("leash") && getBonePos(boneNeck, vA)) {
            vB.set(vA.x + 0.28, 0.04, vA.z + 0.36);
            placeBridge(leashLine, vA, vB);
          } else leashLine.visible = false;

          // v3.96：眼罩 & 口球统一跟随「校正后的头骨世界四元数」，Y 偏移严格错开（净空≥1.0cm / 鼻梁≥3.0cm），互不遮挡
          blindfoldBand.visible = rs.has("blindfold");
          gagGroup.visible = rs.has("gag") || hasMouthBall;
          if ((blindfoldBand.visible || gagGroup.visible) && boneHead && getBonePos(boneHead, vA)) {
            boneHead.getWorldQuaternion(qHead);
            qHead.multiply(headBindCorr);
            if (blindfoldBand.visible) {
              // 女偶 J_Adj_FaceEye 位于 dy=+0.0595；男偶 Face 位于 dy=+0.110
              const bfY = isPink ? 0.062 : 0.110;
              const bfZ = isPink ? 0.002 : 0.006;
              const bfScale = isPink ? 1 : 1.08;
              vOff.set(0, bfY, bfZ).applyQuaternion(qHead);
              blindfoldBand.position.copy(vA).add(vOff);
              blindfoldBand.quaternion.copy(qHead);
              blindfoldBand.scale.setScalar(bfScale);
            }
            if (gagGroup.visible) {
              // 女偶嘴唇位于 dy=+0.004（球半径 0.020 → 上缘 +0.024），与眼罩下缘(+0.039)净空 1.5cm
              const gagY = isPink ? 0.005 : 0.032;
              const gagZ = isPink ? 0.000 : 0.006;
              const gagScale = isPink ? 1 : 1.06;
              vOff.set(0, gagY, gagZ).applyQuaternion(qHead);
              gagGroup.position.copy(vA).add(vOff);
              gagGroup.quaternion.copy(qHead);
              gagGroup.scale.setScalar(gagScale);
            }
          }

          // v3.96：臀后肛塞与拉珠随「校正后的臀骨世界旋转」与高潮脉冲微微跟随
          analPlug.visible = hasPlug;
          analBeads.visible = hasBeads;
          if ((hasPlug || hasBeads) && boneHips && getBonePos(boneHips, vA)) {
            boneHips.getWorldQuaternion(qHips);
            qHips.multiply(hipsBindCorr);
            const prKind = pulseRef.current.kind;
            const swingAmp = prKind === "climax" ? 0.22 : prKind === "shiver" ? 0.14 : fearRef.current >= 55 ? 0.08 : 0.025;
            // v3.99：女偶肛塞/拉珠直接锚定到 GLB 里的 AnalAnchor（新三维肛门正中心，随 Hips 骨骼运动）
            let anchored = false;
            if (isPink && analAnchor) {
              analAnchor.getWorldPosition(vB);
              anchored = true;
            }
            if (hasPlug) {
              // 老模型无 AnalAnchor 时退回相对 Hips 偏移；女偶新模型以肛门浮雕中心为插入点
              if (anchored) {
                analPlug.position.copy(vB);
              } else {
                vOff.set(0, isPink ? -0.068 : -0.092, isPink ? -0.078 : -0.092).applyQuaternion(qHips);
                analPlug.position.copy(vA).add(vOff);
              }
              eFix.set(-0.24, 0, 0);
              qFix.setFromEuler(eFix);
              analPlug.quaternion.copy(qHips).multiply(qFix);
            }
            if (hasBeads) {
              // 按 depth(1..5) 控制有几节埋在体内、几节露在外面（depth=1 露 5 颗，depth=5 仅露末端 1 颗与拉环）
              const rawDepth = Number(beadItem?.depth);
              const depth = Number.isFinite(rawDepth) ? Math.max(1, Math.min(5, Math.round(rawDepth))) : 1;
              const startVisibleIdx = Math.max(0, Math.min(beadMeshes.length - 1, depth - 1));
              for (let i = 0; i < beadMeshes.length; i++) {
                beadMeshes[i].visible = i >= startVisibleIdx;
                if (i > 0) beadStems[i - 1].visible = i >= startVisibleIdx;
              }
              if (anchored) {
                // 拉珠自肛口垂出；同时塞了肛塞时整体下移外移，错开尾饰底座
                vOff.set(0, hasPlug ? -0.026 : -0.004, hasPlug ? -0.014 : -0.006).applyQuaternion(qHips);
                analBeads.position.copy(vB).add(vOff);
              } else {
                // 同时塞了肛塞时微微错开高度与后移，避免新水蜜桃臀肉吞没底座
                const offsetY = (hasPlug ? (isPink ? -0.088 : -0.102) : (isPink ? -0.068 : -0.086)) + startVisibleIdx * 0.018;
                const offsetZ = (hasPlug ? (isPink ? -0.094 : -0.106) : (isPink ? -0.080 : -0.090)) + startVisibleIdx * 0.008;
                vOff.set(0, offsetY, offsetZ).applyQuaternion(qHips);
                analBeads.position.copy(vA).add(vOff);
              }
              analBeads.quaternion.copy(qHips);
              beadsSwing.rotation.z = Math.sin(timeNow * 14) * swingAmp;
              beadsSwing.rotation.x = Math.cos(timeNow * 9) * swingAmp * 0.45;
            }
          }

          // v3.96：男偶生殖器随性欲 arousal 平滑垂软/半勃/挺起增大一档（仅裸体可见）
          const showMaleOrgan = !isPink && wearRef.current === "undressed";
          maleOrganGroup.visible = showMaleOrgan;
          if (showMaleOrgan && boneHips && getBonePos(boneHips, vA)) {
            boneHips.getWorldQuaternion(qHips);
            qHips.multiply(hipsBindCorr);
            vOff.set(0, -0.024, 0.116).applyQuaternion(qHips);
            maleOrganGroup.position.copy(vA).add(vOff);
            maleOrganGroup.quaternion.copy(qHips);
            const targetArousal = Math.max(0, Math.min(100, Number(arousalRef.current) || 0));
            smoothArousal += (targetArousal - smoothArousal) * Math.min(1, dt * 6);
            const t = smoothArousal / 100;
            // 0→垂软(+76°、缩 0.62×)，0.5→半勃(+20°、0.96×)，1→挺起(-22°、增 1.30×)
            const pitch = 1.32 - t * 1.70 + (pulseRef.current.kind === "climax" ? Math.sin(timeNow * 22) * 0.14 : 0);
            const lenScale = 0.62 + t * 0.68;
            const girthScale = 0.90 + t * 0.30;
            shaftPivot.rotation.set(pitch, 0, 0);
            shaftPivot.scale.set(girthScale, girthScale, lenScale);
          }
          // 高潮射精 / 女性喷水粒子
          updateFluidFx(dt, timeNow);

          const hasWrist = rs.has("wrist") || rs.has("bound");
          const okWL = getBonePos(boneHandL, vA);
          const okWR = getBonePos(boneHandR, vB);
          wristCuffL.visible = hasWrist && okWL;
          wristCuffR.visible = hasWrist && okWR;
          if (hasWrist && okWL && boneHandL) {
            wristCuffL.position.copy(vA);
            boneHandL.getWorldQuaternion(qProp);
            qProp.multiply(handLBindCorr);
            wristCuffL.quaternion.copy(qProp);
          }
          if (hasWrist && okWR && boneHandR) {
            wristCuffR.position.copy(vB);
            boneHandR.getWorldQuaternion(qProp);
            qProp.multiply(handRBindCorr);
            wristCuffR.quaternion.copy(qProp);
          }
          if (hasWrist && okWL && okWR) placeBridge(wristLink, vA, vB);
          else wristLink.visible = false;

          const hasAnkle = rs.has("ankle") || rs.has("spreader");
          const okAL = getBonePos(boneFootL, vA);
          const okAR = getBonePos(boneFootR, vB);
          ankleCuffL.visible = hasAnkle && okAL;
          ankleCuffR.visible = hasAnkle && okAR;
          if (hasAnkle && okAL && boneFootL) {
            boneFootL.getWorldQuaternion(qProp);
            qProp.multiply(footLBindCorr);
            vOff.set(0, 0.055, isPink ? 0.014 : 0).applyQuaternion(qProp);
            ankleCuffL.position.copy(vA).add(vOff);
            ankleCuffL.quaternion.copy(qProp);
          }
          if (hasAnkle && okAR && boneFootR) {
            boneFootR.getWorldQuaternion(qProp);
            qProp.multiply(footRBindCorr);
            vOff.set(0, 0.055, isPink ? 0.014 : 0).applyQuaternion(qProp);
            ankleCuffR.position.copy(vB).add(vOff);
            ankleCuffR.quaternion.copy(qProp);
          }
          if (rs.has("spreader") && okAL && okAR) {
            placeBridge(spreaderBar, new THREE.Vector3(vA.x, vA.y + 0.06, vA.z), new THREE.Vector3(vB.x, vB.y + 0.06, vB.z));
            ankleRope.visible = false;
          } else if (rs.has("ankle") && okAL && okAR) {
            placeBridge(ankleRope, new THREE.Vector3(vA.x, vA.y + 0.06, vA.z), new THREE.Vector3(vB.x, vB.y + 0.06, vB.z));
            spreaderBar.visible = false;
          } else {
            spreaderBar.visible = false;
            ankleRope.visible = false;
          }

          if (rs.has("suspension") && okWL && okWR) {
            const topY = 2.02;
            getBonePos(boneHandL, vA);
            getBonePos(boneHandR, vB);
            placeBridge(suspLineL, vA, new THREE.Vector3(vA.x, topY, vA.z));
            placeBridge(suspLineR, vB, new THREE.Vector3(vB.x, topY, vB.z));
          } else {
            suspLineL.visible = false;
            suspLineR.visible = false;
          }
        };

        // ── 伤残/断肢骨骼缩放（合入 LimbFigure 语义）──
        const applyWoundBones = () => {
          const map = new Map((woundsRef.current || []).map((w) => [w.part, w]));
          const scaleBone = (name: string, s: number) => {
            const b = findNode(root, name);
            if (b) b.scale.setScalar(s);
          };
          const joint = (prefix: "L" | "R", arm: boolean, part: string, distalPart: string) => {
            const main = map.get(part);
            const distal = map.get(distalPart);
            const upper = isPink ? `J_Bip_${prefix}_${arm ? "UpperArm" : "UpperLeg"}` : `${arm ? "upperarm" : "thigh"}_${prefix.toLowerCase()}`;
            const lower = isPink ? `J_Bip_${prefix}_${arm ? "LowerArm" : "LowerLeg"}` : `${arm ? "lowerarm" : "calf"}_${prefix.toLowerCase()}`;
            const handOrFoot = isPink ? `J_Bip_${prefix}_${arm ? "Hand" : "Foot"}` : `${arm ? "hand" : "foot"}_${prefix.toLowerCase()}`;
            scaleBone(upper, 1);
            scaleBone(lower, 1);
            scaleBone(handOrFoot, 1);
            if (main?.kind === "sever") scaleBone(upper, 0.001);
            else if (distal?.kind === "sever") scaleBone(handOrFoot, 0.001);
            else if (main?.kind === "cripple" || distal?.kind === "cripple") scaleBone(lower, 0.74);
          };
          joint("L", true, "leftArm", "leftHand");
          joint("R", true, "rightArm", "rightHand");
          joint("L", false, "leftLeg", "leftFoot");
          joint("R", false, "rightLeg", "rightFoot");
        };
        const pelvisNode = findNode(root, isPink ? "J_Bip_C_Hips" : "pelvis");
        const pelvisPos = new THREE.Vector3();

        const mixer: AnimationMixer = new THREE.AnimationMixer(root);
        const actions = new Map<string, AnimationAction>();
        for (const clip of gltf.animations) {
          // 男偶剥离 .scale 轨道，避免 Idle_Loop 等动作每帧把伤残/断肢骨骼缩放拉回 1
          const safeClip = !isPink
            ? (() => {
                const tracks = clip.tracks.filter((t) => !t.name.endsWith(".scale"));
                return tracks.length === clip.tracks.length ? clip : new THREE.AnimationClip(clip.name, clip.duration, tracks);
              })()
            : clip;
          const action = mixer.clipAction(safeClip);
          action.setLoop(THREE.LoopRepeat, Infinity);
          actions.set(clip.name, action);
        }
        let current: AnimationAction | null = null;
        let currentClip = "Idle_Loop";
        const play = (name: DollAnim) => {
          if (isPink) {
            currentClip = name;
            return;
          }
          const next = actions.get(name);
          if (!next || next === current) return;
          next.reset();
          next.setEffectiveTimeScale(1);
          next.setEffectiveWeight(1);
          next.fadeIn(0.22).play();
          if (current) current.fadeOut(0.22);
          current = next;
          currentClip = name;
        };
        const initial = actions.get(animRef.current) || actions.get("Idle_Loop");
        if (initial) {
          initial.reset().setEffectiveWeight(1).play();
          current = initial;
          currentClip = initial.getClip().name;
        } else if (isPink) {
          currentClip = animRef.current;
        }

        type SkinMat = { map?: unknown; needsUpdate?: boolean };
        const skinMats: Array<{ mat: SkinMat; orig: unknown }> = [];
        const jadeFeetMats: Array<{ mat: SkinMat; orig: unknown }> = [];
        const shoeMeshes: Object3D[] = [];
        const footFillMeshes: Object3D[] = [];
        if (isPink) {
          // 新粉偶：GLTFLoader 把多材质网格拆成子 Mesh，按材质名收集皮肤 / 玉足 / 鞋
          root.traverse((o) => {
            const mm = o as Object3D & { material?: unknown };
            const mats = Array.isArray(mm.material) ? mm.material : mm.material ? [mm.material] : [];
            for (const raw of mats) {
              const mat = raw as SkinMat & { name?: string };
              const nm = mat.name || "";
              if (nm.includes("Body_00_SKIN") && !skinMats.some((x) => x.mat === mat)) skinMats.push({ mat, orig: mat.map });
              if (nm.includes("JadeFeet_SKIN") && !jadeFeetMats.some((x) => x.mat === mat)) jadeFeetMats.push({ mat, orig: mat.map });
              if (nm.includes("Shoes_01_CLOTH") && !shoeMeshes.includes(o)) shoeMeshes.push(o);
              // v23: 穿鞋时的原脚/脚踝填充（原 VRoid 脚，与鞋 100% 适配）；裸足时隐藏，改显 JadeFeet
              if (nm.includes("FootFill_SKIN")) {
                if (!footFillMeshes.includes(o)) footFillMeshes.push(o);
                if (!skinMats.some((x) => x.mat === mat)) skinMats.push({ mat, orig: mat.map });
              }
            }
          });
        } else {
          for (const nodeName of ["doll.body", "doll.head"]) {
            const node = findNode(root, nodeName) as (Object3D & { material?: unknown }) | undefined;
            const mats = node && Array.isArray(node.material) ? node.material : node && node.material ? [node.material] : [];
            for (const m of mats) {
              if (!skinMats.some((x) => x.mat === m)) skinMats.push({ mat: m as SkinMat, orig: (m as SkinMat).map });
            }
          }
        }
        const applyNudeSkin = (on: boolean) => {
          for (const { mat, orig } of skinMats) {
            const next = on && nudeTex ? nudeTex : orig;
            if (mat.map !== next) {
              mat.map = next;
              mat.needsUpdate = true;
            }
          }
        };
        const applyHosierySkin = (style: HosieryStyle) => {
          // v3：小腿(Body_00_SKIN) 与玉足(JadeFeet_SKIN) 同步切换知识库黑丝 / 白短袜 / 赤足贴图，绝不露馅光脚
          const bodyNext = style === "stockings" && stkBodyTex
            ? stkBodyTex
            : style === "socks" && sckBodyTex
              ? sckBodyTex
              : nudeTex;
          const feetNext = style === "stockings" && stkFeetTex
            ? stkFeetTex
            : style === "socks" && sckFeetTex
              ? sckFeetTex
              : null;
          for (const { mat, orig } of skinMats) {
            const next = style === "none" ? (nudeTex || orig) : (bodyNext || orig);
            if (mat.map !== next) { mat.map = next; mat.needsUpdate = true; }
          }
          for (const { mat, orig } of jadeFeetMats) {
            const next = feetNext || orig;
            if (mat.map !== next) { mat.map = next; mat.needsUpdate = true; }
          }
        };

        // v3.105.0：记录衣层上一次的开合态，用于触发「穿衣抬手落肩 / 脱衣扭肩抖落」的人偶配合动作
        const prevLayerOn: Record<string, boolean | null> = { puffer: null, cardigan: null, skirt: null, shoes: null, hosiery: null };
        let firstLayerApply = true;
        const applyPinkLayers = (next: PinkShowcaseLayers) => {
          const toggle = (name: string, on: boolean) => {
            const node = findNode(root, name);
            if (node) node.visible = on;
          };
          setLayerTarget("Puffer", next.puffer);
          setLayerVisual("Puffer", next.layerStates?.puffer || "worn");
          // v3.106.0：3D 的 Cardigan/Skirt 只画真正的上衫(top)/下裳(bottom)；里衣/内裤交给 lingerie 3D，
          // 否则只穿抹胸/肚兜时也会套一件长袖毛衣；状态也取 top/bottom 各自的，避免内衣半脱把毛衣一起裁了。
          setLayerTarget("Cardigan", next.topOn);
          setLayerVisual("Cardigan", next.topState || "worn");
          setLayerTarget("Skirt", next.bottomOn);
          setLayerVisual("Skirt", next.bottomState || "worn");
          setLayerTarget("Choker", next.choker);
          setLayerTarget("ClawClip", true);
          applyLingerie(next.lingerie);
          // v3.105.0：衣层染色 —— 按衣物名里的颜色词（玄青 / 绯红 / 月白…）给该层材质乘色
          paintLayerTint("Puffer", next.tints?.puffer);
          paintLayerTint("Cardigan", next.tints?.cardigan);
          paintLayerTint("Skirt", next.tints?.skirt);
          for (const o of shoeMeshes) o.visible = next.shoes;
          for (const o of footFillMeshes) o.visible = next.shoes;
          toggle("JadeFeet", !next.shoes);
          toggle("JadeFeetNails", !next.shoes);
          if (jewelry) jewelry.visible = next.accessory;
          setHeldWeapon(next.heldWeapon);
          // v3.105.0：衣层开合变化 → 人偶配合做穿衣 / 脱衣动作
          const nowOn: Array<[string, boolean]> = [["puffer", next.puffer], ["cardigan", next.cardigan], ["skirt", next.skirt], ["shoes", next.shoes], ["hosiery", next.hosiery]];
          let dressDir = 0;
          for (const [k, v] of nowOn) {
            const prev = prevLayerOn[k];
            if (prev !== null && prev !== v) dressDir = v ? 1 : -1;
            prevLayerOn[k] = v;
          }
          if (!firstLayerApply && dressDir !== 0) {
            dressFx.start = poseTime;
            dressFx.dir = dressDir;
          }
          firstLayerApply = false;
          if (femVer === "v3") applyHosierySkin(effectiveHosieryRef.current);
          else applyNudeSkin(!next.hosiery);
        };

        const applyWear = (state: WearState) => {
          if (isPink) {
            // 粉色女偶不再用本组件的三档开关：衣层由妆阁 attire.worn 逐槽推导（见 pinkLayersFromAttire）
            applyPinkLayers(layersRef.current);
            return;
          }
          const body = findNode(root, "doll.body");
          const head = findNode(root, "doll.head");
          const hair = findNode(root, "doll.hair");
          const vulva = findNode(root, "doll.vulva");
          applyNudeSkin(state === "undressed");
          if (state === "undressed") {
            if (body) body.visible = true;
            if (head) head.visible = false;
            if (hair) hair.visible = true;
            if (vulva) vulva.visible = true;
            for (const n of ALL_OUTFIT) {
              const node = findNode(root, n);
              if (node) node.visible = false;
            }
            return;
          }
          if (body) body.visible = false;
          if (head) head.visible = true;
          if (hair) hair.visible = state === "unstrapped";
          if (vulva) vulva.visible = false;
          const unstrapped = state === "unstrapped";
          for (const n of ALL_OUTFIT) {
            const node = findNode(root, n);
            if (node) node.visible = !(unstrapped && ACCESSORY.has(n));
          }
        };
        if (isPink) {
          applyPinkLayers(layersRef.current);
          // 首帧瞬时对齐，避免裸体入场时衣层先亮一下再淡出
          for (const [node, st] of fadeLayers) {
            st.cur = st.target;
            st.slideCur = st.slideTarget;
            st.slideU.value = st.slideCur;
            st.cutCur.copy(st.cutTarget);
            st.cutFrom.copy(st.cutTarget);
            st.cutT = 1;
            st.cutU.value.copy(st.cutCur);
            node.visible = st.cur > 0.01;
            for (const { mat, baseOpacity } of st.mats) {
              mat.opacity = baseOpacity * st.cur;
              mat.transparent = st.cur < 0.995;
              mat.depthWrite = st.cur >= 0.995;
            }
          }
        }
        else applyWear(wearRef.current);

        let targetYaw = sideRef.current === "back" ? Math.PI : 0;
        const setYaw = (yaw: number) => { targetYaw = yaw; };
        if (sideRef.current === "back") root.rotation.y = Math.PI;

        let dragging = false;
        let lastX = 0;
        let downY = 0;
        let dragDist = 0;
        const onDown = (e: PointerEvent) => {
          dragging = true;
          lastX = e.clientX;
          downY = e.clientY;
          dragDist = 0;
          dom.style.cursor = strikeToolRef.current ? "crosshair" : "grabbing";
          try { dom.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
        };
        const onMove = (e: PointerEvent) => {
          if (!dragging) return;
          dragDist += Math.abs(e.clientX - lastX);
          targetYaw += (e.clientX - lastX) * 0.012;
          lastX = e.clientX;
        };
        const onUp = (e: PointerEvent) => {
          if (!dragging) return;
          dragging = false;
          dom.style.cursor = strikeToolRef.current ? "crosshair" : "grab";
          try { dom.releasePointerCapture(e.pointerId); } catch { /* 忽略 */ }
          // v3.105.0：没拖动（点一下）且开着掌责/鞭责 → 就在这一下位置落手
          if (strikeToolRef.current && dragDist < 6 && Math.abs(e.clientY - downY) < 8) hitFromPointer(e.clientX, e.clientY);
        };
        dom.style.cursor = "grab";
        dom.style.touchAction = "pan-y";
        const resetView = () => {
          camZoom = 1;
          camTarget.copy(camBaseTarget);
          applyCamZoom();
        };
        const zoomFoot = () => {
          // M 字开腿时双脚抬起前伸且宽张（Blender 实测 Foot x=±0.377, z≈0.391），
          // 注视点随姿态前移抬高并降低倍率，才能同时框住双脚足底与腿根
          if (mSpreadRef.current) {
            camTarget.set(0, 0.06, 0.20);
            camZoom = 2.15;
          } else {
            // 足部特写：注视点移到脚踝/脚背（x=0,y≈0.105），放大到看清鞋袜与脚踝衔接
            camTarget.set(0, 0.105, 0.02);
            camZoom = 5.2;
          }
          applyCamZoom();
        };
        const onWheel = (e: WheelEvent) => {
          e.preventDefault();
          e.stopPropagation();
          const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1;
          const next = Math.max(0.55, Math.min(6.5, camZoom * Math.exp(-e.deltaY * unit * 0.0014)));
          if (next === camZoom) return;
          const rect = dom.getBoundingClientRect();
          const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
          const ny = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
          // 光标射线与"过注视点、垂直视轴"的平面求交；放大时注视点向该点移动，使光标下的部位留在光标下
          camera.updateMatrixWorld();
          const dir = camTarget.clone().sub(camera.position);
          const dist = dir.length();
          if (dist > 1e-4) {
            const n = dir.clone().normalize();
            const ray = new THREE.Vector3(nx, ny, 0.5).unproject(camera).sub(camera.position).normalize();
            const denom = ray.dot(n);
            if (Math.abs(denom) > 1e-5) {
              const hit = camera.position.clone().addScaledVector(ray, dist / denom);
              const f = next / camZoom;
              if (f > 1) {
                camTarget.addScaledVector(hit.clone().sub(camTarget), 1 - 1 / f);
                camTarget.x = Math.max(-0.55, Math.min(0.55, camTarget.x));
                camTarget.y = Math.max(0.02, Math.min(1.6, camTarget.y));
                camTarget.z = Math.max(-0.2, Math.min(0.3, camTarget.z));
              } else if (next <= 1.0001) {
                camTarget.lerp(camBaseTarget, 0.35);
              }
            }
          }
          camZoom = next;
          applyCamZoom();
        };
        const onDblClick = (e: MouseEvent) => {
          e.preventDefault();
          resetView();
        };
        applyCamZoom();
        dom.addEventListener("pointerdown", onDown);
        dom.addEventListener("pointermove", onMove);
        dom.addEventListener("pointerup", onUp);
        dom.addEventListener("pointercancel", onUp);
        dom.addEventListener("wheel", onWheel, { passive: false });
        dom.addEventListener("dblclick", onDblClick);

        const resize = () => {
          const w = mount.clientWidth;
          const h = mount.clientHeight;
          if (!w || !h) return;
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        };
        const ro = new ResizeObserver(resize);
        ro.observe(mount);
        resize();

        let onScreen = true;
        const io = new IntersectionObserver((entries) => {
          onScreen = entries[0] ? entries[0].isIntersecting : true;
        }, { threshold: 0.02 });
        io.observe(mount);

        const clock = new THREE.Clock();
        let raf = 0;
        const tick = () => {
          raf = requestAnimationFrame(tick);
          const rawDt = clock.getDelta();
          const dt = Math.min(rawDt, 0.05);
          // v3.109.1：真实经过时间（上限 0.5s）。衣层淡入淡出 / 足态缓动用它——旧代码吃的是夹到 0.05s 的 dt，
          // 帧率一低（软件渲染一帧 0.2–0.4s）0.45s 的淡出会拖成 3–8s，进场时就会看到半透明旧衣残影。
          const easeDt = Math.min(rawDt, 0.5);
          if (!onScreen) return;
          poseTime += dt;
          // v3.90：暗牢火把自然微闪（增强冷石光影呼吸感）
          if (dungeonTorch) {
            dungeonTorch.intensity = 4.05 + 0.36 * Math.sin(poseTime * 6.3) + 0.18 * Math.sin(poseTime * 11.7);
          }
          // v3.90：肤色潮红 + 汗光反光（直接操作缓存数组，零每帧遍历）；v3.105 高潮潮红加重
          const flushBoost = pulseRef.current.kind === "climax" ? 0.22 : pulseRef.current.kind === "shiver" ? 0.09 : fearRef.current >= 55 ? 0.05 : 0;
          const sweatActive = flushBoost > 0 || (restraintsRef.current || []).length >= 2;
          for (const m of skinMaterials) {
            if (m.emissive) {
              if (flushBoost > 0) m.emissive.setRGB(flushBoost, flushBoost * 0.28, flushBoost * 0.26);
              else m.emissive.setRGB(0, 0, 0);
            }
            if (typeof m.roughness === "number") m.roughness = sweatActive ? 0.42 : 0.62;
          }
          const diff = targetYaw - root.rotation.y;
          root.rotation.y += diff * Math.min(1, dt * 10);
          mixer.update(dt);
          if (isPink) {
            updateLayerFade(easeDt);
            updateStrikeMarks(dt, poseTime);
            // v3.106.0：头部染发（按发丝贴图明度重染，切色即刷）
            if (lastHairTint !== hairTintRef.current) {
              lastHairTint = hairTintRef.current;
              paintHairTint(lastHairTint);
            }
            // 红臀：spank/whip 触发一次灌红，1.6s 渐隐；随臀部骨骼定位
            if (impactKeyRef.current !== lastImpactKey) {
              lastImpactKey = impactKeyRef.current;
              const demoKindNow = pulseRef.current.kind;
              blushStrength = demoKindNow === "whip" ? 1.0 : 0.82;
              targetYaw = Math.PI; // 自动转到背面，让红臀掌印/鞭痕可见
              demoYawHold = true;
              // v3.105.0：演示脉冲也在臀上留痕（隔着衣裙可见）：掌责两枚掌印，鞭打三道鞭痕
              try {
                root.updateMatrixWorld(true);
                if (demoKindNow === "whip") {
                  for (const [px, py] of [[-0.06, 0.875], [0.055, 0.86], [-0.012, 0.842]] as Array<[number, number]>) {
                    spawnStrikeMark("whip", "butt", root.localToWorld(new THREE.Vector3(px, py, -0.17)), poseTime, true);
                  }
                } else if (demoKindNow === "spank") {
                  for (const [px, py] of [[-0.06, 0.87], [0.06, 0.862]] as Array<[number, number]>) {
                    spawnStrikeMark("hand", "butt", root.localToWorld(new THREE.Vector3(px, py, -0.17)), poseTime, true);
                  }
                }
                while (strikeMarks.length > 60) { const old = strikeMarks.shift(); if (old) removeStrikeMark(old); }
              } catch { /* 演示留痕失败不影响动画 */ }
            }
            if (blushStrength > 0.005) blushStrength = Math.max(0, blushStrength - dt / 1.6);
            // v3.105.0：手动落手累积的红晕（blushLevel，26s 慢退）与演示脉冲（blushStrength，1.6s）取大者
            const blushNow = Math.max(blushStrength, blushLevel);
            // 赤裸（下裳已脱 / 半褪到无）才显示贴肤的臀红；穿着下裳时红晕由落点红晕贴片显示，避免红球从裙摆下露出来
            const skinBlushOn = blushNow > 0.005 && !layersRef.current.skirt;
            if (skinBlushOn) {
              buttBlush.visible = true;
              blushMat.opacity = Math.max(0.34 * blushStrength, 0.52 * blushLevel);
              markMat.opacity = 0.55 * blushStrength;
              // 臀肉被拍后的 Q 弹：被打到微鼓 + 余震（buttJiggleP / V 由落手与弹簧驱动）
              const buttPulse = 1 + Math.max(-0.07, Math.min(0.15, buttJiggleP * 0.052 + Math.abs(buttJiggleV) * 0.0013));
              buttBlush.scale.set(buttPulse, buttPulse, 1);
              for (const fn of blushFns) fn();
            } else if (buttBlush.visible) {
              buttBlush.visible = false;
            }
            if (demoYawHold && blushNow <= 0.005) {
              demoYawHold = false;
              targetYaw = sideRef.current === "back" ? Math.PI : 0; // 演示红痕褪去后恢复原视角
            }
            applyFemalePose(poseTime, currentClip, easeDt);
            updateBreastJiggle(dt, poseTime, currentClip, root.rotation.y);
            const prKind = pulseRef.current.kind;
            const rsNow = restraintsRef.current || [];
            const fearNow = Number(fearRef.current) || 0;
            const moodNow: DollMood =
              prKind === "climax" ? "climax"
                : prKind === "hit" ? "fear"
                  : fearNow >= 55 ? "fear"
                    : prKind === "shiver" || rsNow.length >= 2 || (insertablesRef.current || []).length > 0 ? "aroused"
                      : layersRef.current.nude ? "shy"
                        : "calm";
            exprDriver?.update(dt, poseTime, moodNow);
            applyWoundBones();
            root.updateMatrixWorld(true);
            updateRestraintGear(poseTime, dt);
            if (jewelry?.visible && !isDungeon) for (const fn of jewelryFns) fn();
            if (heldWeapon.visible) for (const fn of heldWeaponFns) fn();
            if (boothPulse.length) {
              const pulse = 1 + 0.012 * Math.sin(poseTime * 1.6);
              for (const halo of boothPulse) halo.scale.set(pulse, pulse, 1);
            }
            if (sparkle && !isDungeon) {
              sparkle.rotation.y = poseTime * 0.14;
              sparkle.position.y = 0.03 * Math.sin(poseTime * 0.7);
            }
} else {
 applyMalePose(poseTime, currentClip);
 applyWoundBones();
 root.updateMatrixWorld(true);
 updateRestraintGear(poseTime, dt);
}
          // v3.103.3：女施主手 / 足 → 短时脉冲（每次动作只出现 ~1.6s 就收，不常驻）；足交改为双足左右虚夹、上下交错搓动
          {
            const cm = contactRef.current.kind;
            const ckey = contactRef.current.key;
            if (ckey !== contactShowKey) { contactShowKey = ckey; contactShownAt = poseTime; }
            const cAge = poseTime - contactShownAt;
            const organUp = !isPink && maleOrganGroup.visible && wearRef.current === "undressed";
            if (organUp) startLimbAssets(); // 男偶裸体一出现就在后台预载女偶手/足部件，避免第一次动作的脉冲被加载耗时吃掉
            const wantContact = organUp && cm !== "none" && cAge < 1.6;
            contactRig.visible = wantContact && limbBuilt;
            if (wantContact && limbBuilt) {
              contactRig.position.copy(maleOrganGroup.position);
              contactRig.quaternion.copy(maleOrganGroup.quaternion);
              realFoot.visible = cm === "foot" && realFoot.children.length > 0;
              realHand.visible = cm === "hand" && realHand.children.length > 0;
              const lenNow = Math.max(0.5, Math.min(1.5, shaftPivot.scale.z || 1));
              const zGrip = 0.068 * lenNow;
              if (cm === "foot") {
                const beat = Math.sin(cAge * 11.0);
                const beat2 = Math.sin(cAge * 11.0 + 0.9);
                realFoot.position.set(0, 0.004 * beat, zGrip + 0.012 + 0.040 * Math.sin(cAge * 6.6) * lenNow);
                // 双足绕茎轴各转向镜头 ~29°，脚底相对虚夹；左右轻微交错搓动
                cxFootR.rotation.set(0.05 * beat, 0.50 + 0.05 * Math.sin(cAge * 4.2), 0.05 + 0.06 * beat);
                cxFootL.rotation.set(0.05 * beat2, -(0.50 + 0.05 * Math.sin(cAge * 4.2 + 0.8)), -(0.05 + 0.06 * beat2));
                cxFootR.position.set(0, 0.008 * Math.sin(cAge * 11.0), 0.010 * beat);
                cxFootL.position.set(0, -0.008 * Math.sin(cAge * 11.0), -0.010 * beat);
              } else {
                const beat = Math.sin(cAge * 11.0);
                realHand.position.set(0.004 + 0.006 * Math.sin(cAge * 11.0 + 1), 0.002, zGrip + 0.048 * beat * lenNow);
                realHand.rotation.set(0.10 * beat, 0.0, 0.10 + 0.05 * Math.sin(cAge * 11.0));
              }
            }
          }
          // v3.103.3：被插入（仅女偶裸体）→ 穴口 / 后门挂一枚独立的肉棒模块，脉冲期间 ~1.9s 短促抽插
          {
            const pk = penetrateRef.current.kind;
            const pkey = penetrateRef.current.key;
            if (pkey !== penShowKey) { penShowKey = pkey; penShownAt = poseTime; }
            const pAge = poseTime - penShownAt;
            const showIns = isPink && pk !== "none" && wearRef.current === "undressed" && pAge < 1.9 && !!boneHips && getBonePos(boneHips, vA);
            insertRig.visible = showIns;
            if (showIns) {
              boneHips!.getWorldQuaternion(qHips);
              qHips.multiply(hipsBindCorr);
              const thrust = Math.sin(pAge * 17.0);
              // 真实插入体位：肉棒「根与阴囊」留在体外，茎身沿穴道口斜着没入体内，只在穴口进出——不再把整根贴在耻骨表面或穿出别的皮肤
              if (pk === "anus" && analAnchor) {
                // 后穴：用 GLB 的 AnalAnchor 作肛口；肉棒从身后沿「向前微上」的方向插进去（背面视角可见）。根囊在肛口外 1.6cm
                analAnchor.getWorldPosition(vB);
                qProp.setFromEuler(new THREE.Euler(-0.30, 0, 0));
                const qTip = qHips.clone().multiply(qProp);
                const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(qTip);
                insertRig.position.copy(vB).addScaledVector(dir, -0.016);
                insertRig.quaternion.copy(qTip);
              } else if (pk === "anus") {
                vOff.set(0, -0.043, -0.091).applyQuaternion(qHips);
                insertRig.position.copy(vA).add(vOff);
                qProp.setFromEuler(new THREE.Euler(-0.30, 0, 0));
                insertRig.quaternion.copy(qHips).multiply(qProp);
              } else {
                // 前穴：女偶髋骨实测 hips=(0,0.942,±0.004)、AnalAnchor=(0,0.899,∓0.071)；
                // 穴口取髋下 0.070 / 向前 0.056，根囊点再沿外法线退 1.6cm → 髋系偏移 (0,-0.078,+0.070)
                vOff.set(0, -0.078, 0.070).applyQuaternion(qHips);
                insertRig.position.copy(vA).add(vOff);
                // 茎尖朝「向上、向后（体内）」：Euler(-0.55, π, 0) → 局部 +Z 指向 (0, +0.52, -0.85)
                qProp.setFromEuler(new THREE.Euler(-0.55, Math.PI, 0));
                insertRig.quaternion.copy(qHips).multiply(qProp);
              }
              // 茎身 + 龟头沿插入轴小幅抽送（±0.6cm）：整根都在轴线上，龟头留在体内由身体表面遮挡，抽送时才露出多一点
              insPivot.position.set(0, 0, -0.040 + 0.006 * thrust);
            }
          }
          const sitting = currentClip === "Sitting_Idle_Loop" || poseRef.current === "sit";
          stool.visible = sitting;
          if (sitting && pelvisNode) {
            pelvisNode.getWorldPosition(pelvisPos);
            const topY = Math.max(0.2, pelvisPos.y - 0.065);
            stool.position.set(pelvisPos.x, topY, pelvisPos.z);
            const legH = Math.max(0.08, topY - 0.05);
            for (const leg of stoolLegs) {
              leg.scale.y = legH;
              leg.position.y = -0.05 - legH / 2;
            }
          }
          renderer.render(scene, camera);
        };
        // v3.107.0：默认站立姿态下记一次部位锚点（之后随骨骼跟随姿态/转身）
        try { ensureSpotAnchors(); } catch { /* 锚点失败时锁定部位会回退到自由射线 */ }
        tick();

        // v3.105.0：把人物卡上已有的掌印/鞭痕同步成 3D 臀上的淡疤（刷新 / 重进仍在）
        try { syncScars(((attireRef.current as { marks?: Array<{ label?: string; at?: number }> } | null)?.marks) || []); } catch { /* 旧痕显影失败不阻断 */ }
        apiRef.current = { play, applyWear, applyPinkLayers, setYaw, zoomFoot, resetView, clearStrikes, syncScars };
        if (!disposed) {
          setNudeReady(Boolean(nudeTex));
          setLoading(false);
        }

        cleanup = () => {
          cancelAnimationFrame(raf);
          ro.disconnect();
          io.disconnect();
          dom.removeEventListener("pointerdown", onDown);
          dom.removeEventListener("pointermove", onMove);
          dom.removeEventListener("pointerup", onUp);
          dom.removeEventListener("pointercancel", onUp);
          dom.removeEventListener("wheel", onWheel);
          dom.removeEventListener("dblclick", onDblClick);
          mixer.stopAllAction();
          scene.traverse((o) => {
            const mesh = o as Object3D & { geometry?: { dispose: () => void }; material?: unknown };
            if (mesh.geometry) mesh.geometry.dispose();
            const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
            for (const m of mats) {
              const mat = m as { dispose?: () => void; [k: string]: unknown };
              for (const v of Object.values(mat)) {
                if (v && typeof v === "object" && (v as { isTexture?: boolean }).isTexture) {
                  (v as { dispose: () => void }).dispose();
                }
              }
              if (mat.dispose) mat.dispose();
            }
          });
          shadow.geometry.dispose();
          (shadow.material as { dispose?: () => void }).dispose?.();
          nudeTex?.dispose();
          stkBodyTex?.dispose();
          stkFeetTex?.dispose();
          sckBodyTex?.dispose();
          sckFeetTex?.dispose();
          animeLook?.dispose();
          renderer.dispose();
          dom.remove();
          apiRef.current = null;
        };
      } catch (e) {
        console.warn("[Doll3D] 布偶载入失败", e);
        if (!disposed) {
          setLoading(false);
          setFailed(true);
        }
      }
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, [gender, retry, showcase, stage]);

  useEffect(() => {
    apiRef.current?.play(anim);
  }, [anim]);

  useEffect(() => {
    apiRef.current?.applyWear(wear);
  }, [wear]);

  useEffect(() => {
    if (gender === "female") apiRef.current?.applyPinkLayers(layersRef.current);
  }, [gender, layersKey]);

  // v3.105.0：人物卡痕迹变了 → 3D 臀上的旧疤跟着重画
  const marksKey = JSON.stringify(((attire as { marks?: Array<{ label?: string; at?: number }> } | null)?.marks) || []);
  useEffect(() => {
    if (gender !== "female") return;
    let parsed: Array<{ label?: string; at?: number }> = [];
    try { parsed = JSON.parse(marksKey) as Array<{ label?: string; at?: number }>; } catch { parsed = []; }
    apiRef.current?.syncScars(Array.isArray(parsed) ? parsed : []);
  }, [gender, marksKey]);

  useEffect(() => {
    apiRef.current?.setYaw(side === "back" ? Math.PI : 0);
  }, [side]);

  const isFemale = gender === "female";
  const pinkWorn = PINK_LAYER_OPTIONS.filter((l) => layers[l.id]).map((l) => l.id).join(",");
  const halfCount = PINK_LAYER_OPTIONS.filter((l) => layers[l.id] && (layerStates[l.id] === "half" || layerStates[l.id] === "loose")).length;
  const layerStateAttr = PINK_LAYER_OPTIONS.map((l) => `${l.id}:${layerStates[l.id]}`).join(",");

  return (
    <div
      className={`at-d3${stage === "dungeon" ? " is-dungeon" : ""}`}
      data-gender={gender}
      data-stage={stage}
      data-pose={pose || "stand"}
      data-restraints={(restraints || []).join(",")}
      data-insertables={(insertables || []).map((i) => `${i.where}:${i.name}${i.depth ? `#${i.depth}` : ""}`).join(",")}
      data-arousal={Math.max(0, Math.min(100, Math.round(Number(arousal) || 0)))}
      data-doll-ready={!loading && !failed ? "1" : "0"}
      data-nude-ready={nudeReady ? "1" : "0"}
      data-showcase={isFemale && showcase && stage !== "dungeon" ? "1" : "0"}
      data-pink-nude={isFemale ? (layers.nude ? "1" : "0") : undefined}
      data-pink-worn={isFemale ? pinkWorn : undefined}
      data-pink-layer-states={isFemale ? layerStateAttr : undefined}
      data-pink-hosiery={isFemale ? effectiveHosiery : undefined}
      data-pink-accessory={isFemale ? (layers.accessory ? "1" : "0") : undefined}
      data-held-weapon={isFemale ? layers.heldWeapon : undefined}
      data-foot-pose={isFemale ? activeFootPose : undefined}
      data-m-spread={isFemale ? (mSpread ? "1" : "0") : undefined}
      data-free-pose={isFemale ? activeFreePose : undefined}
      data-foot-shape={isFemale ? activeFootShape : undefined}
      data-strike-tool={isFemale ? (strikeTool || "none") : undefined}
      data-strike-spot={isFemale ? strikeSpot : undefined}
      data-sfx={isFemale ? (sfxOn ? "on" : "off") : undefined}
      data-strike-count={isFemale ? strikeCount : undefined}
      data-tweak={isFemale ? JSON.stringify(activeTweak) : undefined}
      data-hair-tint={isFemale ? (localHairTint || "base") : undefined}
      data-lingerie-bra={isFemale ? (layers.lingerie.bra ? `${layers.lingerie.bra.kind}:${layers.lingerie.bra.visible ? "show" : "hide"}${layers.lingerie.bra.slip ? ":slip" : ""}` : "none") : undefined}
      data-lingerie-panty={isFemale ? (layers.lingerie.panty ? `${layers.lingerie.panty.kind}:${layers.lingerie.panty.visible ? "show" : "hide"}${layers.lingerie.panty.slip ? ":slip" : ""}` : "none") : undefined}
    >
      <div
        className={`at-d3-stage${strikeTool ? " is-striking" : ""}`}
        ref={mountRef}
        title={strikeTool ? "拖动转身 · 点她身上落手（掌/鞭）· 滚轮放大" : "拖动转身 · 滚轮放大缩小 · 双击复位"}
        data-action={anim}
        data-wear={isFemale ? (layers.nude ? "undressed" : "dressed") : wear}
        data-side={side}
        data-prop={anim === "Sitting_Idle_Loop" || pose === "sit" ? "stool" : "none"}
        data-nude-ready={nudeReady ? "1" : "0"}
        data-ready={!loading && !failed ? "1" : "0"}
      >
        {loading && !failed && <div className="at-d3-hint" role="status">{stage === "dungeon" ? "火光渐明…" : "正在更衣…"}</div>}
        {failed && (
          <button type="button" className="at-d3-retry" onClick={() => setRetry((n) => n + 1)}>
            布偶没载入 · 重试
          </button>
        )}
        {!failed && (
          <>
            <div className="at-d3-zoomtip" aria-hidden="true">滚轮按光标放大 · 双击复位</div>
            <div className="at-d3-viewbtns" role="group" aria-label="布偶视角">
              <button type="button" className="at-d3-viewbtn" data-doll-view="foot" onClick={() => apiRef.current?.zoomFoot()}>足部放大</button>
              <button type="button" className="at-d3-viewbtn" data-doll-view="reset" onClick={() => apiRef.current?.resetView()}>整体复位</button>
            </div>
          </>
        )}
        {isFemale && !loading && !failed && stage !== "dungeon" && (
          <>
            <div className="at-d3-badge" aria-hidden="true">
              <b>PINK CLAW</b>
              <span>{layers.nude ? "展位 · 素体" : `展位 · 还穿 ${layers.onCount}/5 层${halfCount > 0 ? ` · ${halfCount} 层松褪` : ""}`}</span>
            </div>
            <div className="at-d3-layers" role="status" aria-label="粉偶衣层联动">
              {PINK_LAYER_OPTIONS.map((l) => {
                const lstate = layerStates[l.id];
                const tag = lstate === "half" ? "半褪" : lstate === "loose" ? "松" : "";
                const on = !!layers[l.id];
                return (
                  <span
                    key={l.id}
                    className={`at-d3-layer${on ? " is-on" : ""}${on && lstate === "half" ? " is-half" : ""}${on && lstate === "loose" ? " is-loose" : ""}`}
                    data-pink-layer={l.id}
                    data-on={on ? "1" : "0"}
                    data-layer-state={lstate}
                  >
                    {l.label}{on && tag ? `·${tag}` : ""}
                  </span>
                );
              })}
            </div>
          </>
        )}
      </div>
      {!hideControls && (
        <>
          <div className="at-d3-bar">
            <div className="bm-seg at-side at-d3-seg" role="group" aria-label="布偶动作">
              {ANIM_OPTIONS.map((a) => (
                <button key={a.id} type="button" data-doll-action={a.id} title={a.hint} aria-pressed={anim === a.id} className={anim === a.id ? "is-on" : ""} onClick={() => setAnim(a.id)}>
                  {a.label}
                </button>
              ))}
            </div>
            {isFemale && (
              <div className="bm-seg at-side at-d3-seg" role="group" aria-label="占位腿袜切换" style={{ marginLeft: 8 }}>
                {([["none", "赤足"], ["stockings", "黑丝"], ["socks", "白短袜"]] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    data-hosiery-opt={id}
                    aria-pressed={effectiveHosiery === id}
                    className={effectiveHosiery === id ? "is-on" : ""}
                    onClick={() => setHosieryOverride((cur) => (cur === id ? null : id))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {isFemale && (
              <div className="bm-seg at-side at-d3-seg" role="group" aria-label="足部姿态" style={{ marginLeft: 8 }}>
                {FOOT_POSE_OPTIONS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    data-foot-pose={o.id}
                    title={o.hint}
                    aria-pressed={activeFootPose === o.id}
                    className={activeFootPose === o.id ? "is-on" : ""}
                    onClick={() => {
                      setLocalFootPose(o.id);
                      writeFootPosePref(o.id);
                    }}
                  >
                    {o.label}
                  </button>
                ))}
                <button
                  type="button"
                  data-foot-pose="mSpread"
                  title="M 字开腿：双腿高抬屈膝外张、足底朝镜头"
                  aria-pressed={mSpread}
                  className={mSpread ? "is-on" : ""}
                  onClick={() => setMSpread((v) => !v)}
                >
                  M 字开腿
                </button>
              </div>
            )}
            {isFemale && (
              <div className="bm-seg at-side at-d3-seg" role="group" aria-label="效果演示" style={{ marginLeft: 8 }}>
                {([
                  ["spank", "掌责", "手动打屁股：红臀掌印 + 颤动 + 乳摇"],
                  ["whip", "鞭打", "手动鞭打：鞭痕泛红 + 颤动 + 乳摇"],
                  ["climax", "高潮", "高潮演示：弓背轻颤 + 潮红 + 乳摇"],
                  ["shiver", "惊颤", "惊颤演示：瑟缩发抖"],
                ] as const).map(([k, label, title]) => (
                  <button key={k} type="button" data-demo-pulse={k} title={title} onClick={() => fireDemo(k)}>
                    {label}
                  </button>
                ))}
              </div>
            )}
            {isFemale && (
              <div className="bm-seg at-side at-d3-seg" role="group" aria-label="手动责罚" style={{ marginLeft: 8 }}>
                <button type="button" data-strike-mode="hand" title="手动落手 · 掌：点她身上（臀/背/腿）即落一掌——红臀累积 + 掌印留疤 + 颤动 + 乳摇" aria-pressed={strikeTool === "hand"} className={strikeTool === "hand" ? "is-on" : ""} onClick={() => setStrikeTool((cur) => (cur === "hand" ? null : "hand"))}>掌责·手</button>
                <button type="button" data-strike-mode="whip" title="手动落手 · 鞭：点她身上即落一鞭——鞭痕留疤 + 红臀 + 颤动 + 乳摇" aria-pressed={strikeTool === "whip"} className={strikeTool === "whip" ? "is-on" : ""} onClick={() => setStrikeTool((cur) => (cur === "whip" ? null : "whip"))}>鞭责·鞭</button>
                <button type="button" data-strike-clear="1" title="抹去本次手动落下的掌印 / 鞭痕与红臀（已写回人物卡的痕记不动）" onClick={() => apiRef.current?.clearStrikes()}>净痕{strikeCount > 0 ? `×${strikeCount}` : ""}</button>
              </div>
            )}
            {isFemale && (
              <div className="bm-seg at-side at-d3-seg" role="group" aria-label="落点部位" style={{ marginLeft: 8 }}>
                <span style={{ opacity: 0.55, padding: "0 3px", fontSize: 10.5 }}>落点</span>
                {STRIKE_SPOT_OPTIONS.map((o) => (
                  <button key={o.id} type="button" data-strike-spot={o.id} title={o.hint} aria-pressed={strikeSpot === o.id} className={strikeSpot === o.id ? "is-on" : ""} onClick={() => setStrikeSpot(o.id)}>
                    {o.label}
                  </button>
                ))}
              </div>
            )}
            {/* v3.109.2：音效块男女偶都显示；人声试听键只留与当前性别一致的那一个（女偶→女声，男偶→男声），拍击共用 */}
            {(
              <div className="bm-seg at-side at-d3-seg" role="group" aria-label="音效" style={{ marginLeft: 8 }}>
                <button type="button" data-sfx-toggle="1" title="拍击声 + 人声短音效总开关（Web Audio 实时合成，不加载音频文件）" aria-pressed={sfxOn} className={sfxOn ? "is-on" : ""} onClick={toggleSfx}>音效{sfxOn ? "·开" : "·关"}</button>
                {/* v3.109.2：只保留与当前人偶性别一致的那一个试听键（女偶→女声；男偶→男声） */}
                {isFemale ? (
                  <button type="button" data-sfx-demo="female" title="试听女声短音效：低吟（连击还会出轻哼 / 惊呼 / 长吟）" onClick={() => playVoice("female", "moan")}>女声</button>
                ) : (
                  <button type="button" data-sfx-demo="male" title="试听男声短音效：低沉闷哼" onClick={() => playVoice("male", "moan")}>男声</button>
                )}
                <button type="button" data-sfx-demo="slap" title="试听拍击声（巴掌）" onClick={() => playSlap("hand")}>拍击</button>
              </div>
            )}
          </div>
          {isFemale && (
            <div className="bm-seg at-side at-d3-seg" role="group" aria-label="自由姿态" style={{ marginTop: 6, marginLeft: 0 }}>
              <button type="button" data-free-pose="none" aria-pressed={activeFreePose === "none"} className={activeFreePose === "none" ? "is-on" : ""} onClick={() => setLocalFreePose("none")}>默认姿</button>
              {FREE_POSE_OPTIONS.filter((o) => o.gender === "female").map((o) => (
                <button key={o.id} type="button" data-free-pose={o.id} title={FREE_POSES[o.id].hint} aria-pressed={activeFreePose === o.id} className={activeFreePose === o.id ? "is-on" : ""} onClick={() => setLocalFreePose(o.id)}>
                  {o.label}
                </button>
              ))}
              <span style={{ opacity: 0.5, padding: "0 4px" }}>|</span>
              {Object.values(FOOT_SHAPES).map((s) => (
                <button key={s.id} type="button" data-foot-shape={s.id} title={s.hint} aria-pressed={activeFootShape === s.id} className={activeFootShape === s.id ? "is-on" : ""} onClick={() => setLocalFootShape((cur) => (cur === s.id ? "" : s.id))}>
                  {s.label}
                </button>
              ))}
            </div>
          )}
          {isFemale && (
            <div className="at-d3-tweak" role="group" aria-label="姿态微调">
              <span className="at-d3-tweak-head">微调</span>
              {DOLL_TWEAK_AXES.map((ax) => (
                <label key={ax.id} className="at-d3-tweak-item" title={ax.hint}>
                  <span>{ax.label}</span>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    step={5}
                    value={Math.round((activeTweak[ax.id] || 0) * 100)}
                    data-tweak={ax.id}
                    aria-label={`${ax.label}：${ax.hint}`}
                    onChange={(e) => {
                      const v = Number(e.target.value) / 100;
                      setLocalTweak((cur) => ({ ...cur, [ax.id]: v }));
                    }}
                  />
                </label>
              ))}
              <button type="button" data-tweak-reset="1" onClick={() => setLocalTweak({ ...DOLL_TWEAK_DEFAULT })}>归零</button>
            </div>
          )}
          {isFemale && (
            <div className="bm-seg at-side at-d3-seg" role="group" aria-label="头发染色" style={{ marginTop: 6, marginLeft: 0 }}>
              <span style={{ opacity: 0.55, padding: "0 4px" }}>发色</span>
              {HAIR_TINT_OPTIONS.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  data-hair-tint={h.id}
                  title={h.id === "base" ? "恢复头发原色" : `染成${h.label}`}
                  aria-pressed={localHairTint === h.hex}
                  className={localHairTint === h.hex ? "is-on" : ""}
                  onClick={() => {
                    setLocalHairTint(h.hex);
                    writeHairTintPref(h.hex);
                  }}
                >
                  <span
                    style={{
                      display: "inline-block",
                      width: 9,
                      height: 9,
                      borderRadius: "50%",
                      marginRight: 4,
                      verticalAlign: "middle",
                      border: "1px solid rgba(0,0,0,.28)",
                      background: h.hex || "linear-gradient(135deg,#6b4a3a,#e8d6c8)",
                    }}
                  />
                  {h.label}
                </button>
              ))}
            </div>
          )}
          {isFemale && <p className="at-d3-linked-note">和衣装槽位联动：在左右栏逐件「松 / 半褪 / 脱」，外披→上衣→下裳→鞋袜一层层脱到一件不剩，才是素体（穿脱时衣层会从肩头滑落/垂落并带淡入淡出，人偶也会抬手、扭肩配合）。右侧可切腿袜、玉足、自由姿态与「微调」细调；「撅臀 / 跪趴 / 俯身」最适合挨打。开「掌责·手 / 鞭责·鞭」后在她身上落手：落点可选「自由（点哪打哪）或左臀 / 右臀 / 臀中 / 背 / 左腿 / 右腿」锁定——红臀、掌印鞭痕留疤、臀浪颤动、乳摇一起上，并同步拍击声与女声短音效（可开关、可试听女声 / 男声 / 拍击）。</p>}
        </>
      )}
    </div>
  );
}
