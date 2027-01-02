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
import { makeDrape } from "./doll-drape";
import { bindSurface, closestSurface, CONTACT_LIMIT, followSurface, restHit, surfaceSpot } from "./doll-surface";
import { dollWearFromLayers, PINK_LAYER_OPTIONS, pinkLayersFromAttire, type DollAttireLike, type HosieryStyle, type PinkShowcaseLayers } from "@/core/game/pink-layers";
import { lingeriePlanKey, type DollLingeriePlan } from "@/core/game/doll-lingerie";
import {
  FOOT_POSE_ANGLES,
  FOOT_POSE_OPTIONS,
  M_SPREAD_HIP_DROP,
  M_SPREAD_ROTATIONS,
  easeStepRealtime,
  type DollFootPose,
} from "@/core/game/doll-foot-pose";
import { guideTool } from "./doll-gear-fit";
import { makeXianxiaSkirt } from "./xianxia-skirt";
import { makeXianxiaRobe } from "./xianxia-robe";
import { makeXianxiaJewels, xianxiaSoleY } from "./xianxia-jewels";
import { fittings, sockets } from "./doll-fittings";
import { fibre, finishCuff, harness, makeWhip, tether } from "./doll-cord";
import { createContactTrack, traceInk, traceWeight, type CycleInput, type CycleStage } from "@/core/game/doll-contact";
import { motionTool, contactDetail, profileRadius } from "./doll-fittings";
import { axialClearance, buckle, cordSolver, cuffFitter, fitBand, skinCuff } from "./doll-gear-fit";
import { bindPoseFloor } from "./doll-pose-floor";
import { disciplineImpact, disciplineRecoil } from "./use-doll-marks";
import { createMotion, impactDepth } from "@/core/game/doll-motion";
import { FOOT_SHAPES, FREE_POSES, FREE_POSE_OPTIONS, DOLL_TWEAK_AXES, DOLL_TWEAK_DEFAULT, tweakRotations, type DollTweak, type FreePoseId } from "@/core/game/doll-poses";
import type {FemaleDollVer} from "./doll-assets";
import {fittingAttire,type FashionStates} from "@/core/game/yunxi-fittings";
import {bindBoxers,loadRig,maleWardrobeLayers,styleRig} from "./yunxi-rig";
import {useCast3D} from "./YunxiCast";
import { applyAnimeLook } from "./doll-anime-look";
import {limbSolver,limbContact,gripCenter,strokeMotion} from "./doll-limbs";
import {actualItems,activeTraces} from "@/core/game/wear-memory";
import type {AttireState as WearState} from "@/core/game/attire";
import {FOOT_SHELLS,bindPolishFeet,footLayers,wearFeet,tailorShoes,knitToeBox} from "./doll-footwear";
import {createAttention} from "./doll-attention";
import {outerSock} from "@/core/game/pink-layers";
export type PartnerState="loading"|"aligning"|"linked"|"failed";
import {bindDollView} from "./doll-view";
import { buttons as voiceButtons } from "@/core/game/doll-voice";
import { DOLL_GESTURES, createExpressionDriver, createGesture, type DollGesture, type DollMood } from "./doll-expressions";
import { playActionVoice, stopDollVoice, warmDollSfx, isDollSfxEnabled, setDollSfxEnabled, playSlap, playVoice, playStrikeSfx, type VoiceMood } from "@/core/game/doll-sfx";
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
export type StrikeSpot = import("./doll-surface").SurfaceSpot;
export type StrikeSpotChoice = StrikeSpot | "auto";
export const STRIKE_SPOT_OPTIONS: ReadonlyArray<{ id: StrikeSpotChoice; label: string; hint: string }> = [
  { id: "auto", label: "自由", hint: "点哪打哪：射线打到身上哪个部位就落在哪" },
  { id:"chestL",label:"左胸",hint:"角色左侧" },
  { id:"chestR",label:"右胸",hint:"角色右侧" },
  { id:"chest",label:"胸前中央",hint:"锁定胸前中线" },
  { id:"rear",label:"肛周",hint:"锁定后侧局部落点" },
  { id:"calfL",label:"左小腿",hint:"锁定左小腿" },
  { id:"calfR",label:"右小腿",hint:"锁定右小腿" },
  { id:"pelvic",label:"外阴",hint:"锁定前侧局部落点" },
  { id: "buttL", label: "左臀", hint: "锁定左臀瓣：点画布任意处都打在左臀（不用瞄准）" },
  { id: "buttR", label: "右臀", hint: "锁定右臀瓣：点画布任意处都打在右臀" },
  { id: "butt", label: "臀中", hint: "锁定臀心（臀缝上方）" },
  { id: "back", label: "背", hint: "锁定后背（肩胛一带）" },
  { id: "thighL", label: "左大腿", hint: "锁定左大腿后侧" },
  { id: "thighR", label: "右大腿", hint: "锁定右大腿后侧" },
];

const ANIM_OPTIONS: Array<{ id: DollAnim; label: string; hint: string }> = [
  { id: "Idle_Loop", label: "摆动", hint: "原地待机，重心轻轻摆动" },
  { id: "Idle_Talking_Loop", label: "说话", hint: "一边比划一边说话" },
  { id: "Walk_Loop", label: "走走", hint: "原地迈步走" },
  { id: "Dance_Loop", label: "起舞", hint: "跳一段舞" },
  { id: "Sitting_Idle_Loop", label: "坐下", hint: "坐下歇着" },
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

const HOSIERY_TEX_VER = "?v=polish_c3d9bd7ba50f";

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
  attire: equippedAttire,
  showcase = true,
  stage = "ward",
  restraints = [],
  insertables = [],
  wounds = [],
  fearLevel = 0,
  arousal = 0,
  hideControls = false,
  actorName, actorSheet, actorHair, fitting, fashion, wardrobeBody=false, kissGlow=false, portrait=false,
  freeWhip = false,
  squat = false,
  reactionPulse = "none",
  disciplinePulse=false,
  pulseKey = 0,
  rainTempo,
  contactMove = "none",
  contactKey = 0, footStyle="classic",
  penetrateMove = "none",
  allowTouch=true,compareMode=false,onWet,viewKey=0,freeLick=false,spreadPose="none",penetrateKey = 0, skirtLift=false, gesture:externalGesture,
  pairPartner,pairPaused=false,pairHold=false,onPairState,cycle, onCycleStage, freeHand=false, hitRegion="auto",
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
  actorName?:string;
  wardrobeBody?:boolean;
  fashion?:FashionStates;
  fitting?:import("@/core/game/yunxi-fittings").Fitting;
  actorSheet?:import("@/core/game/yunxi").Sheet3D;
  actorHair?: string;
  kissGlow?: boolean;
  portrait?:boolean;
  freeWhip?: boolean;
  squat?: boolean;
  /** v3.89：瞬时反应动画信号（climax 高潮弓背微颤 / hit 受击回弹 / shiver 惊颤 / spank 掌责 / whip 鞭打） */
  reactionPulse?: "none" | "climax" | "hit" | "shiver" | "spank" | "whip";
  pulseKey?: number;
  disciplinePulse?: boolean;
  rainTempo?:"slow"|"even"|"fast";
  /** v3.103：女施主手 / 足的虚空接触动画（foot=足交丝足虚踏 / hand=手交·撸动套弄；男偶下身无遮挡时可见） */
  contactMove?: "none" | "foot" | "hand";
  contactKey?: number;
  footStyle?:"classic"|"clasp";
  /** v3.103.3：被插入的独立肉棒模块（女偶下身无遮挡时可见；vagina=前穴 / anus=后穴） */
  penetrateMove?: "none" | "vagina" | "anus";
  allowTouch?:boolean;
  compareMode?:boolean;
  onWet?:(point:[number,number,number],itemId?:string)=>void;
  viewKey?:number;
  freeLick?:boolean;
  spreadPose?:"none"|"front"|"rear";
  penetrateKey?: number;
  skirtLift?: boolean;
  gesture?: DollGesture;
  cycle?: CycleInput;
  pairPartner?:{attire?:WearState};
  pairPaused?:boolean;
  pairHold?:boolean;
  onPairState?:(state:PartnerState)=>void;
  onCycleStage?: (stage:CycleStage,key:number)=>void;
  freeHand?:boolean;
  hitRegion?:StrikeSpotChoice;
  /** 打屁股/鞭打落痕回调（供衣柜把掌印/鞭痕写回人物卡） */
  onImpact?: (tool: "hand" | "whip", info?: import("./use-doll-marks").Impact) => void;
  /** v3.103.0：自由姿态库（高收益曲线姿态 / 男偶惩罚态） */
  freePose?: FreePoseId;
  /** v3.103.0：足部形态键（叠加在任意姿态上） */
  footShape?: keyof typeof FOOT_SHAPES;
  /** v3.103.0：女偶足部三档姿态（默认 flat 零回归；不传时读本地偏好并允许控制条切换） */
  footPose?: DollFootPose;
  /** v3.105.0：姿态微调（7 轴 -1..1；不传时用控制条里的本地滑杆） */
  tweak?: Partial<DollTweak>;
}) {
  // 试衣搭配仅影响本次渲染，物品操作始终取宿主传入的实穿状态。
  const attire:DollAttireLike|null|undefined=fitting
    ? {...fittingAttire(fitting,fashion),marks:equippedAttire?.marks} : equippedAttire;
  const baseCast=useCast3D(actorName,gender,actorSheet);
  const cast=baseCast&&fitting?{
    ...baseCast,suite:fitting.name,
    dyes:fitting.colors.coat?fitting.colors:null,
    look:{...baseCast.look,...fitting.colors},
  }:baseCast;
  const mountRef = useRef<HTMLDivElement | null>(null);
  // 换配色只更新原材质。保留相机、动作进度和已加载的骨架。
  const castRef=useRef(cast);
  castRef.current=cast;
  const restyle=useRef<ReturnType<typeof styleRig>>(undefined);
  const styleKey=JSON.stringify([cast?.suite,cast?.look]);
  useEffect(()=>{
    const current=castRef.current;
    if (!current) return;
    if (mountRef.current) mountRef.current.dataset.suite=current.suite;
    restyle.current?.(current);
  },[styleKey]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [anim, setAnim] = useState<DollAnim>(() => animForPose(pose));
  const [nudeReady, setNudeReady] = useState(false);
  // 快捷预览覆盖。穿戴变动后回到实际袜型。
  const [hosieryOverride, setHosieryOverride] = useState<HosieryStyle | null>(null);
  const sockIdentity=outerSock(attire);
  // 听雨楼使用普通房间背景，双人动作由实际在场的搭档开启。
  const sceneActions=stage==="dungeon"||compareMode||!!pairPartner;
  // 衣柜只装配随骨盆运动的身体部件。动作、搭档和粒子仍由演出场景控制。
  const maleBody=gender==="male" && (sceneActions || wardrobeBody);
  const motionRef=useRef({pairPartner,pairPaused,pairHold,onPairState,viewKey});
  motionRef.current={pairPartner,pairPaused,pairHold,onPairState,viewKey};

  useEffect(()=>setHosieryOverride(null),[sockIdentity?.itemId,sockIdentity?.name,sockIdentity?.state]);
  // v3.103.0：玉足三档姿态 + M 字开腿预览（仅女偶，默认 flat / 关，零回归）
  const [localFootPose, setLocalFootPose] = useState<DollFootPose>(() => readFootPosePref());
  const [mSpread, setMSpread] = useState(false);
  const activeFootPose: DollFootPose = footPose ?? localFootPose;
  const footPoseRef = useRef<DollFootPose>(activeFootPose);
  footPoseRef.current = activeFootPose;
  const mSpreadRef = useRef(false);
  mSpreadRef.current = mSpread || squat;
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
  const [localStrikeTool, setStrikeTool] = useState<"hand" | "whip" | null>(null);
  const strikeTool=freeWhip ? "whip" : freeHand ? "hand":localStrikeTool;
  const strikeToolRef = useRef<"hand" | "whip" | null>(null);
  strikeToolRef.current = strikeTool;
  // v3.107.0：落点部位（auto=点哪打哪；其余=锁定骨架上的固定落点）
  const [strikeSpot, setStrikeSpot] = useState<StrikeSpotChoice>("auto");
  const strikeSpotRef = useRef<StrikeSpotChoice>("auto");
  strikeSpotRef.current = freeWhip || freeHand ? hitRegion : strikeSpot;
  const [strikeCount, setStrikeCount] = useState(0);
  // v3.107.0：音效开关（实录拍击 + 男女声短音效；偏好写 localStorage）
  const [sfxOn, setSfxOn] = useState(true);
  const [localGesture,setLocalGesture]=useState<DollGesture>("auto");
  const gesture=externalGesture??localGesture;
  useEffect(()=>{
    setLocalGesture("auto");
    if (portrait) return;
    return ()=>stopDollVoice(gender);
  },[gender,actorName,portrait]);
  useEffect(() => { setSfxOn(isDollSfxEnabled()); }, []);
  useEffect(()=>{
    if (!sfxOn || hideControls) return;
    const id=setTimeout(()=>warmDollSfx(gender),100);
    return ()=>clearTimeout(id);
  },[sfxOn,hideControls,gender]);
  const toggleSfx = () => {
    const next = !sfxOn;
    setSfxOn(next);
    setDollSfxEnabled(next);
    // v3.109.2：声音跟人偶性别走 —— 女偶只有女声，男偶只有男声
    if (next) playVoice(gender,"hum");
  };
  const onImpactRef = useRef(onImpact);
  onImpactRef.current = onImpact;
  const wetCallback=useRef(onWet);wetCallback.current=onWet;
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
  const [globalHairTint, setLocalHairTint] = useState<string>(() => readHairTintPref());
  const localHairTint=cast?cast.tint:globalHairTint;
  const hairTintRef = useRef<string>(localHairTint);
  hairTintRef.current = cast?"":actorHair && /^#[0-9a-f]{6}$/i.test(actorHair)?actorHair:localHairTint;
  const portraitRef=useRef(portrait);portraitRef.current=portrait;
  const kissRef=useRef(kissGlow);
  kissRef.current=kissGlow;
  const layers = pinkLayersFromAttire(attire,!fitting);
  if(cast?.dyes){
    const {coat,lining,trousers}=cast.dyes;
    layers.tints={puffer:coat,cardigan:lining,skirt:trousers};
  }
  const wear = dollWearFromLayers(layers);
  const effectiveHosiery: HosieryStyle = layers.xianxia?.hosiery&&!sockIdentity ? "none" : hosieryOverride ?? layers.hosieryStyle;
  const fabricName=hosieryOverride===null?sockIdentity?.name||"":"";
  const legFabric=footLayers(effectiveHosiery,fabricName);
  const legFabricRef=useRef(legFabric);legFabricRef.current=legFabric;
  const layerStates = layers.layerStates;
  const lingerieSig = lingeriePlanKey(layers.lingerie);
  const layersKey = `${legFabric.shell}|${legFabric.weave}|${JSON.stringify(layers.xianxia)}|${layers.outerStyle}|${+!!layers.lowerOpen}|${+layers.puffer}${+layers.cardigan}${+layers.skirt}${+layers.shoes}${+layers.hosiery}${effectiveHosiery}${+layers.accessory}${layers.heldWeapon}|${layerStates.puffer}${layerStates.cardigan}${layerStates.skirt}${layerStates.shoes}${layerStates.hosiery}${layerStates.accessory}|${+layers.topOn}${+layers.bottomOn}${layers.topState}${layers.bottomState}|${lingerieSig}|${layers.tints.puffer || ""},${layers.tints.cardigan || ""},${layers.tints.skirt || ""}`;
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
  const tempoRef=useRef(rainTempo);
  tempoRef.current=rainTempo;
  // 节拍仅作用于动作时间，不加速场景、语音或镜头。
  const tempoRate=()=>tempoRef.current==="slow"?.68:tempoRef.current==="fast"?1.42:1;
  const arousalRef = useRef<number>(arousal);
  arousalRef.current = arousal;
  const pulseRef = useRef<{ kind: "none" | "climax" | "hit" | "shiver" | "spank" | "whip"; discipline?:boolean; startAt: number; key: number }>({ kind: "none", startAt: -999, key: -1 });
  const impactKeyRef = useRef(-1);
  const externalPulseKey=useRef(-1);
  useEffect(() => {
    if (pulseKey===externalPulseKey.current)return;
    externalPulseKey.current=pulseKey;
    if(disciplinePulse){
      // 回包只驱动动作。声音由面板负责，印迹以刷新后的人物卡为准。
      pulseRef.current={kind:reactionPulse,discipline:true,startAt:-1,key:pulseKey};
      return;
    }
    if (reactionPulse && reactionPulse !== "none") {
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
  }, [reactionPulse, pulseKey, gender, disciplinePulse]);
  useEffect(() => {
    if (demoKind !== "none" && demoSeq > 0) {
      pulseRef.current = { kind: demoKind, startAt: -1, key: 100000 + demoSeq };
      if (demoKind === "spank" || demoKind === "whip") impactKeyRef.current = 100000 + demoSeq;
    }
  }, [demoKind, demoSeq]);
  const stageRef = useRef<"ward" | "dungeon">(stage);
  stageRef.current = stage;

  const touchRef=useRef(allowTouch);touchRef.current=allowTouch;
  const [followEyes,setFollowEyes]=useState(true);
  const [lickMode,setLickMode]=useState(false);
  const lickRef=useRef(false),eyesRef=useRef(true),spreadRef=useRef(spreadPose);
  eyesRef.current=followEyes;lickRef.current=freeLick||lickMode;spreadRef.current=spreadPose;
  const gestureRef=useRef(gesture),liftRef=useRef(skirtLift);
  gestureRef.current=gesture;liftRef.current=skirtLift;
  const footStyleRef=useRef(footStyle);footStyleRef.current=footStyle;
  const contactRef = useRef<{ kind: "none" | "foot" | "hand"; key: number }>({ kind: "none", key: -1 });
  useEffect(() => {
    contactRef.current = { kind: contactMove && contactMove !== "none" ? contactMove : "none", key: contactKey };
  }, [contactMove, contactKey]);
  const cycleRef=useRef<CycleInput>({});
  cycleRef.current=cycle??{};
  const stageCallback=useRef(onCycleStage);
  stageCallback.current=onCycleStage;
  const penetrateRef = useRef<{ kind: "none" | "vagina" | "anus"; key: number }>({ kind: "none", key: -1 });
  useEffect(() => {
    penetrateRef.current = { kind: penetrateMove && penetrateMove !== "none" ? penetrateMove : "none", key: penetrateKey };
  }, [penetrateMove, penetrateKey]);
  const apiRef = useRef<{
    play: (name: DollAnim) => void;
    applyWear: () => void;
    applyPinkLayers: (next: PinkShowcaseLayers) => void;
    setYaw: (yaw: number) => void;
    zoomFoot: () => void;
    lickPit:(sign:number)=>void;
    resetView: () => void;
    clearStrikes: () => void;
    syncScars: (marks: Array<{ label?: string; at?: number }>) => void;
  } | null>(null);
  const animRef = useRef<DollAnim>(anim);
  const sideRef = useRef<"front" | "back">(side);
  animRef.current = anim;
  sideRef.current = side;

  useEffect(() => {
    setAnim(animForPose(pose));
  }, [pose]);

  useEffect(() => {
    let disposed = false;
    let cleanup: () => void = () => {};
    setLoading(true);
    setFailed(false);
    setNudeReady(false);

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
        renderer.toneMappingExposure = 1.20;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        const dom = renderer.domElement;
        dom.className = "at-d3-canvas";
        dom.setAttribute("aria-label", "3D 模型，左拖环绕，右拖平移，滚轮缩放");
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
        const isDungeon = stageRef.current === "dungeon";
        let dungeonTorch: { intensity: number } | null = null;
        if (isDungeon) {
          scene.add(new THREE.HemisphereLight(0x9aacc4, 0x392925, 1.18));
          const torchLight = new THREE.PointLight(0xff8c42, 4.2, 7.5, 1.4);
          torchLight.position.set(-1.35, 2.15, 2.35);
          torchLight.castShadow = true;
          torchLight.shadow.mapSize.set(1024, 1024);
          scene.add(torchLight);
          dungeonTorch = torchLight;
          const coldRim = new THREE.DirectionalLight(0x8eaed6, 1.65);
          coldRim.position.set(1.6, 2.2, -2.5);
          scene.add(coldRim);
          const underFill = new THREE.DirectionalLight(0x8c5a3c, 0.65);
          underFill.position.set(0.3, 0.4, 2.4);
          scene.add(underFill);
        } else {
          scene.add(new THREE.HemisphereLight(0xfff8ef, 0x888195, 1.26));
          const keyLight = new THREE.DirectionalLight(0xfff1e3, 2.95);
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
          keyLight.shadow.normalBias = 0.009;
          scene.add(keyLight);
          const fillLight = new THREE.DirectionalLight(0xdceaff, 0.82);
          fillLight.position.set(2.5, 2, 2);
          scene.add(fillLight);
          const rimLight = new THREE.DirectionalLight(0xffeadf, 1.85);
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
        let sckBodyTex: import("three").Texture | null = null;
        let sckFeetTex: import("three").Texture | null = null;
        const textureSamples=Math.min(12,renderer.capabilities.getMaxAnisotropy());
        const sharpen=(tex:import("three").Texture)=>{
          if(tex.anisotropy>=textureSamples) return;
          tex.anisotropy=textureSamples;
          tex.needsUpdate=true;
        };
        const prepTex = (tex: import("three").Texture | null) => {
          if (!tex) return null;
          sharpen(tex);
          tex.flipY = false;
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.needsUpdate = true;
          return tex;
        };
        const rig=await loadRig(loader,textureLoader,gender);
        gltf=rig.gltf;
        nudeLoad=rig.nudeTex;
        femVer=rig.ver;
        if(disposed)return;
        mount.dataset.rig=rig.url;
        mount.dataset.suite=castRef.current?.suite||"";
        mount.dataset.recipe=cast?.recipeId??"";
        mount.dataset.hair=cast?.hair??"";
        if (isPink && femVer==="v3" && !gltf.scene.getObjectByName("JadeSilk")) {
          [sckBodyTex, sckFeetTex] = await Promise.all([
            textureLoader.loadAsync(`/dolls/doll-female-socks-v3.png${HOSIERY_TEX_VER}`).then(prepTex).catch(() => null),
            textureLoader.loadAsync(`/dolls/doll-female-feet-socks-v3.png${HOSIERY_TEX_VER}`).then(prepTex).catch(() => null),
          ]);
        }
        if (disposed) return;
        const nudeTex = prepTex(nudeLoad);

        const root = gltf.scene;
        root.traverse(node=>{
          const mesh=node as import("three").Mesh;
          if(!mesh.isMesh) return;
          for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
            const m=mat as import("three").MeshStandardMaterial;
            for(const tex of [m.map,m.normalMap,m.roughnessMap]) if(tex) sharpen(tex);
          }
        });
        if (isPink && femVer === "v3") {
          animeLook = applyAnimeLook(root, THREE, { bodyToon: true });
        }
        if(rig.url.startsWith("/dolls/yunxi/")) {
          restyle.current=styleRig(THREE,root,castRef.current);
          mount.dataset.suite=castRef.current?.suite||"";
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
              // 只给女偶肤色贴图加暖灰基色，保留原脚和甲面纹理、眼白与睫毛。
              if(isPink && femVer==="v3" && /Body_00_SKIN|Face_00_SKIN|JadeFeet_SKIN|FootFill_SKIN/.test(mm.name||"")){
                (m as import("three").MeshToonMaterial).color.setRGB(.973,.874,.838);
              }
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
          Cardigan: [0, 1, -1.42],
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
              const draped = o.name === "Drape";
              const c = draped ? orig : orig.clone();
              c.onBeforeCompile = (shader: any) => {
                shader.uniforms.uDollSlide = slideU;
                shader.uniforms.uDollCut = cutU;
                shader.vertexShader = (draped ? "attribute vec3 drapeBind;\n" : "") + `uniform float uDollSlide;\nvarying vec3 vDollRest;\n${shader.vertexShader}`
                  .replace(
                    "#include <begin_vertex>",
                    "#include <begin_vertex>\n  vDollRest = " + (draped ? "drapeBind;" : "position;"),
                  )
                  .replace(
                    "#include <project_vertex>",
                    "#include <project_vertex>\n  mvPosition.xyz += (viewMatrix * vec4(0.0, -uDollSlide, 0.0, 0.0)).xyz;\n  gl_Position = projectionMatrix * mvPosition;",
                  );
                shader.fragmentShader = `varying vec3 vDollRest;\nuniform vec3 uDollCut;\n${shader.fragmentShader}`.replace(
                  "void main() {",
                  "void main() {\n  if (vDollRest.x * uDollCut.x + vDollRest.y * uDollCut.y + uDollCut.z > 0.0) discard;",
                );
                if(draped)shader.fragmentShader=shader.fragmentShader.replace("#include <color_fragment>",`#include <color_fragment>
                  float border=vDollRest.y-.798;
                  float band=min(abs(border-.009),abs(border-.016));
                  float hem=1.-smoothstep(.0011,.0019,band);
                  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.94,.826,.669),hem*.94);
                  if(border>.212)diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.039,.036,.086),.84);
                  if(abs(border-.214)<.0013)diffuseColor.rgb=vec3(.81,.555,.273);
                `);
              };
              c.customProgramCacheKey = () => draped ? "doll-drape-v1" : "doll-layer-cut-v3";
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
        const knitNode = isPink && femVer === "v3" && root.getObjectByName("Body_(merged)") ? findNode(root,"Cardigan") : undefined;
        // v3 开衫在身体网格上增加织物厚度，消除独立袖子穿过手臂的可能。
        const coatNode = knitNode ? findNode(root,"Puffer") : undefined;
        for (const layer of [knitNode,coatNode]) {
          layer?.traverse(o => { if ((o as import("three").Mesh).isMesh) o.visible=false; });
        }
        const cloth = isPink && femVer === "v3" ? makeDrape(THREE,root,findNode(root,"Skirt")) : null;
        for (const nm of ["Puffer", "Cardigan", "Skirt", "Choker", "ClawClip"]) registerFade(nm);

        // ═══ v3.106.0：情趣内衣 3D ═══
        // 参考款：墨黑渔网连体（挂脖 + 胸腰渔网 + 高开叉）+ 蕾丝胸罩（细肩带蝴蝶结）+ 蕾丝宽腰丁字裤。
        // 里衣跟随上胸骨骼，贴身下装则与皮肤共用蒙皮，由裙子自然遮挡。
        const lingerieRoot = new THREE.Group();
        lingerieRoot.name = "pink.lingerie";
        root.add(lingerieRoot);
        const lingerieBraSets: Record<string, any> = {};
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
            t.anisotropy = textureSamples;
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

        // 贴身下装由 doll-surface 在身体网格上直接裁出。这里仅管理上身套件。
        let lastLingerieSig = "";
        /** v3.106.0：应用内衣计划（显隐 / 款式 / 配色 / 半脱） */
        const applyLingerie = (plan: DollLingeriePlan) => {
          const sig = lingeriePlanKey(plan);
          if (sig === lastLingerieSig) return;
          lastLingerieSig = sig;
          for (const k of Object.keys(lingerieBraSets)) lingerieBraSets[k].visible = false;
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
              if (mat && (String(mat.name || "").includes("_HAIR") || (!isPink && /hair/i.test(mat.name||m.name)))) {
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


        let lastImpactKey = -1;

        const layerAlpha = (on: boolean, state: string) => (on ? (LAYER_OPACITY[state] ?? 1) : 0);
        /** v3.105：给衣层换目标值——透明与下滑都走时间缓动，方向决定是「穿上来」还是「脱下去」 */
        const retargetLayer = (st: NonNullable<ReturnType<typeof fadeLayers.get>>, nextOpacity: number, state: string) => {
          const goalSlide = LAYER_SLIDE[state] ?? 0;
          const prevTarget = st.target;
          if (Math.abs(nextOpacity - prevTarget) > 0.001) {
            st.from = st.cur;
            st.target = nextOpacity;
            st.tCur = 0;
            st.tDur = 0.22;
            if (nextOpacity > prevTarget) {
              // 穿衣：从肩上方（负位移）垂落归位；半褪补穿则从当前位滑回
              st.slideFrom = prevTarget < 0.01 ? -0.16 : st.slideCur;
              st.slideCur = st.slideFrom;
              st.slideTarget = goalSlide;
              st.slideT = 0;
              st.slideDur = 0.28;
            } else {
              // 脱衣：整件向下滑脱（off → 0.26）或褪到半褪位
              st.slideFrom = st.slideCur;
              st.slideTarget = goalSlide;
              st.slideT = 0;
              st.slideDur = 0.24;
            }
          } else if (Math.abs(goalSlide - st.slideTarget) > 0.0005) {
            st.slideFrom = st.slideCur;
            st.slideTarget = goalSlide;
            st.slideT = 0;
            st.slideDur = 0.23;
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
          // 半脱转全脱时保持开口直到衣层淡出，避免布料先复位、器具中途闪退。
          const cutState=name==="Skirt" && state==="off" ? "half" : state;
          const cut = LAYER_CUT[name]?.[cutState] ?? LAYER_NO_CUT[name] ?? NO_CUT_PLANE;
          st.cutFrom.copy(st.cutCur);
          st.cutTarget.set(cut[0], cut[1], cut[2]);
          st.cutT = 0;
          st.cutDur = 0.23;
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
            st.slideU.value = cloth?.mesh.parent===node ? 0 : st.slideCur;
            node.visible = st.cur > 0.01;
            for (const { mat, baseOpacity } of st.mats) {
              mat.opacity = baseOpacity * st.cur;
              mat.transparent = st.cur < 0.995;
              mat.depthWrite = st.cur >= 0.995;
              mat.needsUpdate = true;
            }
          }
        };

        // 表面坐标在姿势变化前记录，片元着色与原网格共用深度、遮挡和蒙皮。
        const surface = bindSurface(THREE, root, isPink, !!knitNode);
        for(const set of Object.values(lingerieBraSets))set.traverse((m:import("three").Mesh)=>{if(m.isMesh)surface.attachFabric(m)});
        // 从嘴部表情形变找唇心，使用同一网格的静止坐标，随头部运动。效果随本次动作清除。
        const lipPoint=()=>{
          for(const m of surface.bodies){
            const index=m.morphTargetDictionary?.Fcl_MTH_A ?? m.morphTargetDictionary?.mouthPucker;
            const g=m.geometry, attr=index==null?null:g.morphAttributes?.position?.[index];
            if(!attr)continue;
            const base=g.getAttribute("position"),total=new THREE.Vector3(),pos=new THREE.Vector3(),delta=new THREE.Vector3();
            let w=0;
            for(let i=0;i<attr.count;i++){
              pos.fromBufferAttribute(base,i);delta.fromBufferAttribute(attr,i);
              if(!g.morphTargetsRelative)delta.sub(pos);
              const weight=delta.lengthSq();
              if(weight<1e-8)continue;
              total.addScaledVector(pos,weight);w+=weight;
            }
            if(w>0){total.divideScalar(w);total.y-=.008;return total}
          }
          return new THREE.Vector3(0,isPink?1.404:1.59,isPink?.083:.09);
        };
        let mouth:import("three").Vector3|undefined;
        let prevKiss=false;
        let wetKey="",wetShoes=0,wetSocks=0;
        let cachedWear:WearState|undefined;
        const syncWet=(dt:number)=>{
          const a=attireRef.current as WearState|undefined;
          const layers=layersRef.current;
          const exposed=isPink&&!layers.topOn&&!layers.puffer&&!layers.lingerie.bra?.visible;
          const response=exposed?.36+.64*THREE.MathUtils.smoothstep(arousalRef.current||0,20,90):0;
          surface.tone.value+=(response-surface.tone.value)*(1-Math.exp(-dt*6));
          surface.shoeWet.value+=(wetShoes-surface.shoeWet.value)*(1-Math.exp(-dt*5));
          surface.sockWet.value+=(wetSocks-surface.sockWet.value)*(1-Math.exp(-dt*5));
          if(a?.worn&&(cachedWear!==a||prevKiss!==kissRef.current)){
            prevKiss=kissRef.current;
            cachedWear=a;
            const events=a.memory?.events;
            const key=[+prevKiss,events?.length??0,events?.filter(t=>t.cleaned).length,events?.at(-1)?.round,layers.lowerOpen,layers.topOn,layers.puffer,actualItems(a).map(x=>x.itemId).join(",")].join("|");
            if(key!==wetKey){
              wetKey=key;wetShoes=wetSocks=0;surface.targetFilm.set(0,0,0);
              for(const h of surface.wet)h.w=0;
              for(const t of activeTraces(a)){
                if(t.targetRegion==="shoes")wetShoes=1;
                if(t.targetRegion==="hosiery"&&t.itemId===actualItems(a,"hosiery").filter(w=>w.name===outerSock(a)?.name).at(-1)?.itemId)wetSocks=1;
                if(t.targetRegion==="body"&&!layers.topOn&&!layers.puffer)surface.targetFilm.y=1;
                if(t.targetRegion==="inside"&&layers.lowerOpen)surface.targetFilm.z=1;
                if(t.targetRegion==="face")surface.targetFilm.x=1;
                if(t.point)surface.lick(new THREE.Vector3(...t.point));
              }
              if(prevKiss)surface.lick(mouth??=lipPoint());
            }
          }
          surface.advance(dt);
        };
        surface.fit(layersRef.current);
        const strikeRay = new THREE.Raycaster();
        const strikeNdc = new THREE.Vector2();
        interface StrikeMark { hits?:number; strength?:number; tool: "hand" | "whip"; spot: StrikeSpot; point: Vector3; at: number; own: boolean }
        const strikeMarks: StrikeMark[] = [];
        let buttJiggleP = 0, buttJiggleV = 0, strikeCountLocal = 0;
        let lastRegion: StrikeSpot = "butt";
        let lastVoiceTime=-1;
        const spawnStrikeMark = (tool: StrikeMark["tool"], spot: StrikeSpot, point: Vector3, at: number, own: boolean) => {
          let hits=1;
          {
            for(let i=strikeMarks.length-1;i>=0;i--){
              const m=strikeMarks[i];
              if(m.tool!==tool || m.spot!==spot)continue;
              const dist=m.point.distanceTo(point);
              hits=Math.max(hits,1+(m.hits??1)*traceWeight(dist));
              if(dist<.008)strikeMarks.splice(i,1);
            }
          }
          if (strikeMarks.length >= CONTACT_LIMIT) strikeMarks.shift();
          strikeMarks.push({tool,spot,point,at,own,hits:Math.min(6,hits)});
        };
        const whipRig=makeWhip(THREE,scene);
        const lashes:Array<{spot:StrikeSpot;point:Vector3;at:number}>=[];
        const performStrike = (tool:"hand"|"whip",spot:StrikeSpot,point:Vector3,mesh=surface.bodies[0])=>{
          if(tool==="hand"||!mesh) { landStrike(tool,spot,point);return; }
          whipRig.swing(poseTime,followSurface(THREE,mesh,point));
          lashes.push({spot,point,at:poseTime+.134});
        };
        const landStrike = (tool: "hand" | "whip", spot: StrikeSpot, point: Vector3) => {
          if(isDungeon&&tool==="hand"){
            const kind=disciplineImpact(spot);
            if(!kind||!touchRef.current||strikeToolRef.current!=="hand")return;
            // 手动落点即刻响应一次，不预写掌印。与道具预览共用的累计次数不参与结算。
            pulseRef.current={kind,discipline:true,startAt:poseTime,key:pulseRef.current.key+1};
            onImpactRef.current?.("hand",{spot,count:1,point:[point.x,point.y,point.z]});
            try{playSlap("hand")}catch{/* 无声音设备仍可操作 */}
            return;
          }
          const combo = strikeMarks.filter(m=>m.tool===tool && m.spot===spot && m.point.distanceTo(point)<.043).reduce((n,m)=>Math.max(n,Math.round(m.hits??1)),0);
          lastRegion = spot;
          if (spot.startsWith("butt")) buttJiggleV = Math.min(36, buttJiggleV + (tool === "whip" ? 28 : 19));
          pulseRef.current = { kind: tool === "whip" ? "whip" : "spank", startAt: poseTime, key: (pulseRef.current.key | 0) + 1 };
          spawnStrikeMark(tool, spot, point, poseTime, true);
          strikeCountLocal += 1;
          try { setStrikeCount(strikeCountLocal); } catch { /* ignore */ }
          // 同一落点逐步加重，快速连续落点限制人声叠加。
          try {
            const strength = 1 + Math.min(0.62, combo * 0.103) * (tool === "whip" ? 0.9 : 1);
            playSlap(tool, { strength });
            const rest = poseTime-lastVoiceTime < .24;
            if (!rest) {
              lastVoiceTime=poseTime;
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
          onImpactRef.current?.(tool, { spot, count: strikeCountLocal, point:[point.x,point.y,point.z] });
        };
        let pitSign=0,pitAge=10,pitLeft=0,pitRight=0;
        const leaveWet=(point:Vector3)=>{
          if(eyesRef.current&&touchRef.current)attention.touch(.86);
          const a=attireRef.current as WearState|undefined;
          const slot=point.y>1.10&&point.y<1.26&&Math.abs(point.x)<.11&&point.z>.034?"intimate":
            point.y>.78&&point.y<.955&&Math.abs(point.x)<.16?"underwear":undefined;
          const item=slot&&a?.worn?actualItems(a,slot)[0]:undefined;
          if(wetCallback.current)wetCallback.current([point.x,point.y,point.z],item?.itemId);
          else surface.lick(point);
          mount.dataset.wetHit=point.toArray().map(n=>n.toFixed(3)).join(",");
        };
        const lickPit=(sign:number)=>{
          if(!lickRef.current||!isPink||!surface.bodies[0])return;
          pitSign=sign;pitAge=0;
          const point=closestSurface(THREE,surface.bodies[0],new THREE.Vector3(sign*.131,1.235,.024));
          leaveWet(point);
        };
        const attention=createAttention();
        const samplePoint=(clientX:number,clientY:number)=>{
          const rect = dom.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          strikeNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
          camera.updateMatrixWorld();
          root.updateMatrixWorld(true);
          strikeRay.setFromCamera(strikeNdc, camera);
          // 只查询实际皮肤，跳过发丝、辅助挂件、已隐藏的衣层和舞台。
          for (const mesh of surface.bodies) {
            if ("isSkinnedMesh" in mesh) (mesh as import("three").SkinnedMesh).computeBoundingSphere();
          }
          const hit = strikeRay.intersectObjects(surface.bodies, false).find(h=>h.object.visible);
          if (!hit) return;
          const point = restHit(THREE, hit);
          if (!point || !Number.isFinite(point.lengthSq())) return;
          return {point,hit};
        };
        const stroke=(x:number,y:number)=>{
          if(!eyesRef.current||!touchRef.current||!isPink||strikeToolRef.current||lickRef.current)return false;
          const sample=samplePoint(x,y);
          if(!sample)return false;
          const p=sample.point;
          const chest=p.y>1.11&&p.y<1.28&&Math.abs(p.x)<.155&&p.z>.028;
          attention.touch(chest?1:p.y>1.32?.78:.64);
          return true;
        };
        const hitFromPointer = (clientX: number, clientY: number) => {
          const tool = strikeToolRef.current;
          if (!tool && !lickRef.current) return;
          // v3.107.0：选了锁定部位 → 点画布任意处都落在锁定的部位（不用瞄准，坐/跪/趴也能打准）
          const locked = strikeSpotRef.current;
          if (tool && !lickRef.current && locked !== "auto") {
            performStrike(tool, locked, surface.anchor(locked));
            return;
          }
          const sampled=samplePoint(clientX,clientY);
          if(!sampled)return;
          const {point,hit}=sampled;
          if(lickRef.current){
            leaveWet(point);
          }else if(tool)performStrike(tool,surfaceSpot(point),point,hit.object as import("three").Mesh);
        };
        const clearStrikes = () => {
          lashes.length=0;whipRig.reset();
          for (let i=strikeMarks.length-1;i>=0;i--) if (strikeMarks[i].own) strikeMarks.splice(i,1);
          buttJiggleP = buttJiggleV = strikeCountLocal = 0;
          for(const hit of surface.impulses) hit.w=0;
          setStrikeCount(0);
        };
        const updateStrikeMarks = (dt: number, t: number) => {
          while(lashes.length && lashes[0].at<=t){
            const hit=lashes.shift()!;
            landStrike("whip",hit.spot,hit.point);
          }
          buttJiggleV += (-50 * buttJiggleP - 5.6 * buttJiggleV) * dt;
          buttJiggleP += buttJiggleV * dt;
          surface.count.value = strikeMarks.length;
          for(const hit of surface.impulses) hit.w=0;
          strikeMarks.forEach(({tool,point,at,own,strength,hits}, i) => {
            const age = Math.max(0,t-at);
            const fade = !own ? (strength??.38) : traceInk(hits??1,age);
            surface.marks[i].set(point.x,point.y,point.z,tool === "whip" ? -fade : fade);
            const slot=strikeMarks.length-1-i;
            if (own && slot<surface.impulses.length) {
              surface.impulses[slot].set(point.x,point.y,point.z,impactDepth(age,tool));
            }
          });
        };
        const syncScars = (saved: Array<{label?: string; part?: string; at?: number; point?: number[];traces?:number[][];grade?:string}>) => {
          for (let i=strikeMarks.length-1;i>=0;i--) if (!strikeMarks[i].own) strikeMarks.splice(i,1);
          if (!isPink || !saved?.length) return;
          const live = new Set(strikeMarks.map(m => m.tool + m.spot));
          // 每个部位先恢复一个主落点。剩余名额给邻近落点，避免一个部位挤掉整组历史。
          const ordered=[...saved].sort((a,b)=>(b.at||0)-(a.at||0)).slice(0,CONTACT_LIMIT);
          for (const primary of [true,false]) for (const mk of ordered) {
            const label = String(mk?.label || "");
            if (!/鞭|笞|抽|掌|红臀/.test(label)) continue;
            const tool = /鞭|笞|抽/.test(label) ? "whip" : "hand";
            const part = mk.part || label;
            const spot: StrikeSpot = /肛周|肛门/.test(part)?"rear":/左胸/.test(part)?"chestL":/右胸/.test(part)?"chestR":/外阴/.test(part)?"pelvic":/头面/.test(part)?"head":/颈/.test(part)?"neck"
              : /左足/.test(part)?"footL":/右足/.test(part)?"footR":/左手/.test(part)?"handL":/右手/.test(part)?"handR"
              : /左臂/.test(part) ? "armL" : /右臂/.test(part) ? "armR"
              : /左小腿/.test(part) ? "calfL" : /右小腿/.test(part) ? "calfR"
              : /胸/.test(part) ? "chest" : /腹/.test(part) ? "belly"
              : /左腿/.test(part) ? "thighL" : /右腿/.test(part) ? "thighR"
              : /背/.test(part) ? "back" : /左臀/.test(part) ? "buttL" : /右臀/.test(part) ? "buttR" : "butt";
            if (strikeMarks.length >= CONTACT_LIMIT) continue;
            if(mk.traces?.length){
              const history=mk.traces.slice(-8);
              const cap=mk.grade==="heavy"?6:mk.grade==="mid"?2:1;
              for(let i=history.length-1;i>=0 && strikeMarks.length<CONTACT_LIMIT;i--){
                if(primary !== (i===history.length-1))continue;
                const pos=new THREE.Vector3().fromArray(history[i]);
                if(strikeMarks.some(m=>m.tool===tool && m.spot===spot && m.point.distanceTo(pos)<.008))continue;
                const hits=Math.min(cap,history.reduce((a,b)=>a+traceWeight(pos.distanceTo(new THREE.Vector3().fromArray(b))),0));
                strikeMarks.unshift({tool,spot,point:pos,at:poseTime-60,own:false,hits,strength:traceInk(hits,12)});
              }
              continue;
            }
            if(!primary||live.has(tool+spot))continue;
            const point=mk.point?.length===3 && mk.point.every(Number.isFinite) ? new THREE.Vector3().fromArray(mk.point) : surface.anchor(spot);
            strikeMarks.unshift({tool,spot,point,at:poseTime-60,own:false,strength:mk.grade==="heavy" ? .89:mk.grade==="mid" ? .64:.43});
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
          if (!pulseRef.current.discipline && prKind !== "none" && (prKind !== jiggle.prevPulse || prKey !== jiggle.prevKey)) {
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
        // 在肩关节坐标系内求出肘和腕的最小外展角，手臂内收时沿衣服外缘停下。
        const armGuards = (["L","R"] as const).map(side=>{
          const bone=(part:string)=>femBones.get("J_Bip_"+side+"_"+part)?.node;
          const arm=bone("UpperArm"), elbow=bone("LowerArm"), hand=bone("Hand");
          if(!arm?.parent || !elbow || !hand) return ()=>{};
          const other=femBones.get("J_Bip_"+(side==="L"?"R":"L")+"_UpperArm")?.node;
          if(!other) return ()=>{};
          const parent=arm.parent, q=new THREE.Quaternion();
          const axis=new THREE.Vector3(), delta=new THREE.Vector3(), origin=new THREE.Vector3();
          return ()=>{
            arm.getWorldPosition(origin);
            axis.subVectors(origin,other.getWorldPosition(delta)).normalize();
            // 腕部外移后再测肘部，避免屈肘把上臂压回胸侧。
            for(const joint of [hand,elbow]){
              joint.getWorldPosition(delta).sub(origin);
              const length=Math.max(delta.length(),.001);
              const projected=Math.max(-1,Math.min(1,delta.dot(axis)/length));
              const wrapped=restraintsRef.current?.some(s=>s==="rope"||s==="bound");
              const margin=joint===hand ? .157 : wrapped ? .144 : .122;
              const angle=Math.asin(Math.min(.9,margin/length))-Math.asin(projected);
              if(angle>0 && Math.abs(projected)<.99999){
                delta.cross(axis).normalize().applyQuaternion(parent.getWorldQuaternion(q).invert());
                arm.quaternion.premultiply(q.setFromAxisAngle(delta,angle));
              }
            }
          };
        });
        // 从脚部网格分区抽样。脚背着地和脚掌着地时不能沿用相同的踝关节高度。
        const sockSupport=FOOT_SHELLS.flatMap(name=>{
          const m=root.getObjectByName(name) as import("three").SkinnedMesh|undefined;
          return m?.isSkinnedMesh?[m]:[];
        });
        const feetSupport=surface.bodies.filter(m=>/^(JadeFeet|FootFill|Body_\(merged\)_1)$/.test(m.name)).concat(sockSupport).map(mesh=>{
          const attr=mesh.geometry.attributes.position;
          const cells=new Map<string,number>();
          for(let i=0;i<attr.count;i++){
            const key=[attr.getX(i),attr.getY(i),attr.getZ(i)].map(x=>Math.round(x*115)).join("/");
            const id=cells.get(key);
            if(id===undefined||attr.getY(i)<attr.getY(id))cells.set(key,i);
          }
          return {mesh,indices:Array.from(cells.values())};
        });
        const footSample=new THREE.Vector3();
        const skinFloor=bindPoseFloor(root,new THREE.Vector3());
        const solveLimbs=limbSolver(THREE,root);
        let lastOpening:"front"|"rear"="rear";
        const gestureStep=createGesture();
        const motion = createMotion();
        const transition = Array.from(femBones.values(),({node})=>({
          node, start:node.quaternion.clone(), origin:node.position.clone(),
        }));
        let groundFrom=0, groundLast=0, tiltFrom=0, liftFrom=0, liftLast=0;
        const footEase = { relaxed: 0, pointed: 0, mSpread: 0, free: 0, lastT: -1 };
        // v3.109.1：easeDt = 真实经过时间（秒，上限 0.5）——低帧率下 M 字/足态/自由姿的缓动也不再拖成几秒
        const applyFemalePose = (t: number, clip: string, easeDt = 0.05) => {
          if (!femBones.size) return;
          const drive=driveContact(easeDt);
          const target=femVer==="v3" && poseRef.current==="prostrate" && freePoseRef.current==="none" &&
            !restraintsRef.current?.includes("suspension") ? "kneel_forward" : freePoseRef.current;
          const frame=motion.step(mSpreadRef.current ? "spreadM" : target==="none" ? "base/"+poseRef.current+"/"+clip : target,tweakRef.current,easeDt);
          if(frame.changed) {
            for(const b of transition) { b.start.copy(b.node.quaternion); b.origin.copy(b.node.position); }
            groundFrom=groundLast; tiltFrom=root.rotation.x; liftFrom=liftLast;
          }
          resetFemPose();
          const footDt = footEase.lastT < 0 ? 1 : Math.max(0, Math.min(easeDt, 0.5));
          footEase.lastT = t;
          const fk = easeStepRealtime(footDt);
          const cloudShoes=!!layersRef.current.xianxia?.shoes || layersRef.current.shoes;
          const fp = cloudShoes ? "flat" : footPoseRef.current;
          footEase.relaxed += ((fp === "relaxed" ? 1 : 0) - footEase.relaxed) * fk;
          footEase.pointed += ((fp === "pointed" ? 1 : 0) - footEase.pointed) * fk;
          footEase.mSpread += ((mSpreadRef.current ? 1 : 0) - footEase.mSpread) * fk;
          footEase.free = target!=="none" && FREE_POSES[target]?.gender!=="male" ? 1 : 0;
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
          const lowPose=isV3 && !restSet.has("suspension") &&
            (target==="kneel_forward" || target==="kneel_seiza" || (target==="none" && curPose==="kneel"));

          const supporting=isV3 && !restSet.has("suspension") && (lowPose || ms>.01 ||
            target==="butt_up" || (target==="none" && ["stand","bend","spread"].includes(curPose)));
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
          let regionImpulse = 0;
          const pr = pulseRef.current;
          if (pr.kind !== "none") {
            if (pr.startAt < 0) pr.startAt = t;
            const age = t - pr.startAt;
            if(pr.discipline){
              const {yaw,lean}=disciplineRecoil(pr.kind,age);
              headYaw+=yaw;spineLeanX+=lean;chestLeanX+=lean*.45;
              if(age>=.8)pr.kind="none";
            } else if (pr.kind === "climax" && age < 3.6) {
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
              const kick = (pr.kind === "whip" ? 1.24 : 1) * Math.exp(-age * 4.6) * Math.sin(age * 24);
              regionImpulse = kick;
              if (lastRegion === "back" || lastRegion === "belly" || lastRegion.startsWith("chest")) {
                const direction = lastRegion.startsWith("chest") ? -1 : 1;
                spineLeanX += 9*kick*direction; chestLeanX += 6*kick*direction; headNod += 4*kick;
              } else if (lastRegion === "armL" || lastRegion === "armR") {
                if (lastRegion === "armL") elbowL += 14*kick;
                else elbowR += 14*kick;
              } else if (lastRegion.startsWith("thigh") || lastRegion.startsWith("calf")) {
                if(supporting)spineLeanX+=kick*2.6;
                else if (lastRegion.endsWith("L")) { kneeL += 8*kick; legSpreadL += 3*kick; }
                else { kneeR += 8*kick; legSpreadR -= 3*kick; }
              } else {
                spineLeanX += 6*kick;
                if(!supporting)hipSway += (lastRegion === "buttL" ? 5 : lastRegion === "buttR" ? -5 : 0)*kick;
                if(!supporting){ buttKickX += 9*kick;clampZ += 3*kick; }
                else chestLeanX+=3*kick;
              }
            } else if (age >= (pr.kind === "climax" ? 3.6 : pr.kind === "spank" || pr.kind === "whip" ? 1.6 : pr.kind === "shiver" ? 2.0 : 0.8)) {
              pr.kind = "none";
            }
          }

          // M 字开腿激活时，基础站姿角随 (1-ms) 淡出，避免与大角度复合姿态冲突
          const baseW = 1 - Math.max(ms, freeBlend);
          const baseRot = (name: string, axis: Vector3, deg: number) => poseRot(name, axis, deg * baseW);

          if(isV3 && root.rotation.order!=="YXZ")root.rotation.order="YXZ";
          root.rotation.x=tiltFrom+(rootTiltX*DEG*baseW-tiltFrom)*frame.mix;
          liftLast=liftFrom+(rootLiftY*baseW-liftFrom)*frame.mix;
          root.position.y=liftLast;
          // 仰卧按骨盆转身，避免以脚底为中心把整个人拖离画面。
          if(isV3){
            const offset=-.94*Math.sin(root.rotation.x);
            root.position.x=Math.sin(root.rotation.y)*offset;
            root.position.z=Math.cos(root.rotation.y)*offset;
          }
          if(!ms) hipDrop*=baseW;

          if (hipDrop) poseMove("J_Bip_C_Hips", Y_AXIS, hipDrop);
          if (bounce) poseMove("J_Bip_C_Hips", Y_AXIS, bounce * baseW);
          baseRot("J_Bip_C_Hips", Z_AXIS, -hipSway * 0.35 + tremble * 0.3);
          baseRot("J_Bip_C_Hips", X_AXIS, hipTilt + buttKickX + (supporting?0:buttJiggleP*1.4));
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
          const plantedKnee=isV3 && curPose==="kneel" && !restSet.has("suspension");
          const lifted=isV3 && curPose==="legsUp" && !restSet.has("suspension");
          if(plantedKnee){
            legSwingL=legSwingR=-5;
            kneeL=kneeR=95;
          }
          if(lifted){
            legSwingL=-105;legSwingR=-101;
            kneeL=61;kneeR=55;
            legSpreadL=Math.max(24,legSpreadL);legSpreadR=Math.min(-24,legSpreadR);
          }
          baseRot("J_Bip_L_UpperLeg", Z_AXIS, legSpreadL - clampZ - (supporting?0:buttJiggleP*1.1));
          baseRot("J_Bip_R_UpperLeg", Z_AXIS, legSpreadR + clampZ + (supporting?0:buttJiggleP*1.1));
          baseRot("J_Bip_L_UpperLeg", X_AXIS, legSwingL - 3);
          baseRot("J_Bip_R_UpperLeg", X_AXIS, legSwingR - 3);
          baseRot("J_Bip_L_LowerLeg", X_AXIS, kneeL);
          baseRot("J_Bip_R_LowerLeg", X_AXIS, kneeR);
          baseRot("J_Bip_L_Foot", X_AXIS, plantedKnee?51:lifted?12:-(legSwingL - 3 + kneeL));
          baseRot("J_Bip_R_Foot", X_AXIS, plantedKnee?51:lifted?15:-(legSwingR - 3 + kneeR));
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
              if(isV3 && /Leg|Foot/.test(r.bone))continue;
              poseRotWorld(r.bone, axis, r.deg * ms);
            }
            // 先屈髋再外展，膝关节只沿大腿自身的横轴弯曲，脚尖随膝朝向。
            if(isV3)for(const side of ["L","R"]){
              const prefix="J_Bip_"+side+"_",sign=side==="L"?1:-1;
              poseRot(prefix+"UpperLeg",X_AXIS,-83*ms);
              poseRot(prefix+"UpperLeg",Z_AXIS,sign*19*ms);
              poseRot(prefix+"UpperLeg",Y_AXIS,sign*29*ms);
              poseRot(prefix+"LowerLeg",X_AXIS,123*ms);
              poseRot(prefix+"Foot",X_AXIS,-22*ms);
            }
          }
          // v3.103.0：自由姿态库（高收益曲线姿态，按 freeBlend 平滑切入）
          if (freeBlend > 0.001) {
            const def = FREE_POSES[target];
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
                // 侧卧时绕角色自身轴弯膝和抬腿，避免绕场景横轴把双腿剪在一起。
                if(isV3 && (def.id==="kneel_forward"||def.id==="butt_up"||def.id==="kneel_seiza") && /Leg|Foot|ToeBase/.test(r.bone))continue;
                if (def.id === "lie_side" || def.id === "side_legs") poseRot(r.bone, axis, r.deg * freeBlend);
                else poseRotWorld(r.bone, axis, r.deg * freeBlend);
              }
            }
            if(isV3 && (def?.id==="kneel_forward"||def?.id==="butt_up"||def?.id==="kneel_seiza")){
              const lean=def.id==="butt_up", low=def.id==="kneel_seiza";
              if(!lean&&!low)poseRot("J_Bip_C_Spine",X_AXIS,9*freeBlend);
              for(const side of ["L","R"]){
                const k="J_Bip_"+side+"_",sign=side==="L"?1:-1;
                // 大腿角度已扣除骨盆前倾。膝和脚踝按上一级骨骼的局部轴转动。
                poseRot(k+"UpperLeg",X_AXIS,(lean?-68:low?-57:-66)*freeBlend);
                poseRot(k+"UpperLeg",Z_AXIS,sign*(lean?10:low?5:13)*freeBlend);
                poseRot(k+"LowerLeg",X_AXIS,(lean?34:low?144:93)*freeBlend);
                poseRot(k+"Foot",X_AXIS,(lean ? -16 : low ? 49 : 47)*freeBlend);
              }
            }
            // v3.105.0：自由姿态也「活着」——呼吸、微摆、手臂轻晃（随 freeBlend），不再是一尊定格塑像
            const fm = freeBlend;
            if (def?.id === "lie_side" || def?.id === "side_legs") {
              // 侧转途中先略微抬肘，在身体自身轴上绕过前胸。
              const arc = 21 * Math.sin(Math.PI * fm);
              poseRot("J_Bip_L_UpperArm", Z_AXIS, arc);
              poseRot("J_Bip_R_UpperArm", Z_AXIS, -arc);
            }
            if (def?.id === "kneel_forward") {
              // 手掌先绕开裙摆，再向前撑地。两端位移为零，反向起身沿原路径返回。
              const arc = 16 * Math.sin(Math.PI * fm);
              poseRotWorld("J_Bip_L_UpperArm", Z_AXIS, arc);
              poseRotWorld("J_Bip_R_UpperArm", Z_AXIS, -arc);
            }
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
            if (!pr.discipline && (pr.kind === "spank" || pr.kind === "whip")) {
              const k = regionImpulse*fm;
              const sideBone = lastRegion.endsWith("L") ? "L" : "R";
              if (lastRegion.startsWith("arm")) poseRotWorld('J_Bip_'+sideBone+'_LowerArm', X_AXIS, 14*k);
              else if (lastRegion.startsWith("thigh") || lastRegion.startsWith("calf")){
                if(supporting)poseRot("J_Bip_C_Chest",Z_AXIS,(sideBone==="L"?-2.4:2.4)*k);
                else poseRot('J_Bip_'+sideBone+'_LowerLeg', X_AXIS, 8*k);
              }else if(supporting && lastRegion.startsWith("butt"))poseRot("J_Bip_C_Spine",X_AXIS,3.8*k);
              else if (!lastRegion.startsWith("butt")) poseRotWorld("J_Bip_C_Chest", X_AXIS, (lastRegion.startsWith("chest") ? -8 : 8)*k);
            }
            if (!supporting && (Math.abs(buttKickX) > 0.005 || Math.abs(buttJiggleP) > 0.02)) {
              root.updateMatrixWorld(true);
              poseRotWorld("J_Bip_C_Hips", X_AXIS, (buttKickX + buttJiggleP * 1.5) * fm);
              poseRotWorld("J_Bip_C_Spine", X_AXIS, -buttKickX * 0.32 * fm);
              const legQuake = (clampZ + buttJiggleP * 1.5) * fm;
              poseRotWorld("J_Bip_L_UpperLeg", Z_AXIS, -legQuake);
              poseRotWorld("J_Bip_R_UpperLeg", Z_AXIS, legQuake);
            }
          }
          // v3.105.0：姿态微调（7 轴滑杆 -1..1，零值不着墨）—— 叠加在自由姿态 / 基础站姿之上
          // 腰与大腿同时向内折叠时共享余量，保留两根滑杆的相对贡献。
          const folded=ms>.001 || (target==="none" && ["sit","legsUp","prostrate"].includes(curPose)) || target==="sit_lounge" || target==="bow_low" || target==="foot_present" || target==="foot_play" || target==="sit_side" ||
            target==="kneel_seiza" || target==="kneel_forward" || target==="butt_up";
          const tw={...frame.tweak};
          if(supporting && !lowPose){
            tw.feet*=cloudShoes ? .25 : .55;
            // 屈髋产生的角度在膝、踝之间分摊，避免支撑脚随大腿整段翻转。
            const bend=Math.max(0,tw.legs)*(ms>.01?9:16);
            for(const side of ["L","R"]){
              const key="J_Bip_"+side;
              poseRot(key+"_LowerLeg",X_AXIS,bend);
              poseRot(key+"_Foot",X_AXIS,tw.legs*22-bend);
            }
          }
          if(lowPose){
            // 跪姿改变大腿角度时同步回收膝角，保持小腿贴地。
            tw.legs*=.42;tw.feet*=.22;tw.hips*=.32;
            for(const side of ["L","R"])poseRot("J_Bip_"+side+"_LowerLeg",X_AXIS,tw.legs*22);
          }
          const demand=Math.max(0,tw.waist)*16+Math.max(0,tw.legs)*22+Math.max(0,tw.chest)*7;
          if(folded && demand>11) {
            const scale=11/demand;
            if(tw.waist>0) tw.waist*=scale;
            if(tw.legs>0) tw.legs*=scale;
            if(tw.chest>0) tw.chest*=scale;
          }
          // 内收的最后一段改由屈肘完成，避免肩部挤进胸侧。
          const curl=Math.max(0,-tw.arms-.37);
          tw.arms+=curl;
          poseRot("J_Bip_L_LowerArm",Y_AXIS,-curl*26);
          poseRot("J_Bip_R_LowerArm",Y_AXIS,curl*26);
          const twRots = tweakRotations(tw);
          if (twRots.length) {
            root.updateMatrixWorld(true);
            for (const r of twRots) {
              const axis = r.axis === "X" ? X_AXIS : r.axis === "Y" ? Y_AXIS : Z_AXIS;
              if (target==="lie_side" || target==="side_legs") poseRot(r.bone,axis,r.deg);
              else poseRotWorld(r.bone, axis, r.deg);
            }
          }
          const head=gestureStep(gestureRef.current,t,easeDt);
          poseRotWorld("J_Bip_C_Head",X_AXIS,head.x);
          poseRotWorld("J_Bip_C_Head",Y_AXIS,head.y);
          poseRotWorld("J_Bip_C_Head",Z_AXIS,head.z);
          if(drive.active){
            // 动作振幅由当前进度与独立的目标事件决定，支撑腿不受高频颤动影响。
            const q=drive.tremor, peak=drive.response;
            const squeeze=drive.contraction;
            // 胸椎和骨盆分摊位移，脚掌支撑与膝盖朝向交还后面的约束求解。
            const tilt=(target==="none"?1:.55)*(drive.amount*3.6+squeeze*1.1);
            poseRot("J_Bip_C_Hips",X_AXIS,tilt);
            for(const s of ["L","R"])poseRot("J_Bip_"+s+"_UpperLeg",X_AXIS,-tilt);
            poseRot("J_Bip_C_Chest",X_AXIS,-tilt*.52);
            poseRot("J_Bip_C_Chest",X_AXIS,peak*3.2+squeeze*2.7+drive.actorResponse*1.1);
            poseRot("J_Bip_C_Neck",X_AXIS,-peak*2.8+squeeze*1.4);
            poseRot("J_Bip_C_Spine",X_AXIS,-peak*5.5+q*1.45+drive.amount*1.45);
            poseRot("J_Bip_C_Chest",Z_AXIS,q*1.7);
            poseRot("J_Bip_C_Head",X_AXIS,-peak*4+q*1.8);
            for(const side of ["L","R"]){
              const sign=side==="L"?1:-1;
              const gain=restSet.has("ankle")||restSet.has("spreader")?0:lowPose ? .22 : supporting ? .34:1;
              poseRot("J_Bip_"+side+"_UpperLeg",Z_AXIS,sign*drive.spread*gain);
              poseRot("J_Bip_"+side+"_LowerArm",X_AXIS,q*1.6);
              poseRot("J_Bip_"+side+"_Shoulder",Z_AXIS,sign*(squeeze*2.8+peak*1.7));
              poseRot("J_Bip_"+side+"_Hand",X_AXIS,(peak+squeeze)*3.3);
            }
          }
          // 四元数按最短弧插值。侧卧抬腿只改变腿，躯干不会经过站姿。
          if(frame.mix<1) for(const b of transition) {
            b.node.quaternion.slerp(b.start,1-frame.mix);
            b.node.position.lerp(b.origin,1-frame.mix);
          }
          if(isV3){
            for(const avoid of armGuards) avoid();
            const handsReady=!["wrist","bound","suspension","rope"].some(k=>restSet.has(k));
            grip+=((handsReady&&contactRef.current.kind==="hand"?1:0)-grip)*(1-Math.exp(-easeDt*10));
            for(const {finger,base,curl,thumb,bend} of handCurl)if(finger&&base){
              finger.quaternion.copy(base);
              if(grip>.001){
                if(thumb){finger.rotateY(-grip*curl);finger.rotateX(grip*bend)}
                else finger.rotateZ(grip*curl);
              }
            }
            const armsFree=handsReady;
            pitAge+=easeDt;
            const liftPit=armsFree&&lickRef.current&&pitAge<2.7;
            const k=1-Math.exp(-easeDt*7);
            pitLeft+=((liftPit&&pitSign>0?1:0)-pitLeft)*k;
            pitRight+=((liftPit&&pitSign<0?1:0)-pitRight)*k;
            const canPart=gearOpen()&&!insertablesRef.current.some(i=>i.where==="front"||i.where==="rear");
            if(canPart&&spreadRef.current!=="none")lastOpening=spreadRef.current;
            surface.parting.value=solveLimbs(target,canPart?spreadRef.current:"none",armsFree,
              contactRef.current.kind==="foot"&&!layersRef.current.shoes&&!restSet.has("ankle")&&!restSet.has("suspension"),frame.mix,easeDt,t,
              !layersRef.current.lowerOpen||!!layersRef.current.xianxia?.outer,footStyleRef.current==="clasp",contactRef.current.kind==="hand",strokeBeat);
            if(pitLeft>.001)poseRotWorld("J_Bip_L_UpperArm",Z_AXIS,88*pitLeft);
            if(pitRight>.001)poseRotWorld("J_Bip_R_UpperArm",Z_AXIS,-88*pitRight);
          }
          // v3.103.0：足部形态键叠加（绷足弓 / 蜷趾 / 张趾 / 抬跟，与姿态无关）
          const shape = !cloudShoes && footShapeRef.current ? FOOT_SHAPES[footShapeRef.current] : undefined;
          if (shape) {
            root.updateMatrixWorld(true);
            for (const r of shape.rots) {
              const axis = r.axis === "X" ? X_AXIS : r.axis === "Y" ? Y_AXIS : Z_AXIS;
              poseRotWorld(r.bone, axis, r.deg);
            }
          }
          // 先算足型再贴地。腿部自由调节和跨姿势混合都可能改变最低点。
          const groundTarget=isV3 && !restSet.has("suspension") && (supporting||plantedKnee||lifted||ms>.001) ? 1 : freeBlend;
          groundLast=groundFrom+(groundTarget-groundFrom)*frame.mix;
          const trackSole=isV3 && !restSet.has("suspension") && feetSupport.length>0;
          if (groundLast > 0.001 || trackSole) {
            root.updateMatrixWorld(true);
            const gv = new THREE.Vector3();
            let lowest = Infinity;
            for (const [bn, off] of GROUND_BONES) {
              if(trackSole && /_Foot|_ToeBase/.test(bn))continue;
              const fb = femBones.get(bn);
              if (!fb) continue;
              fb.node.getWorldPosition(gv);
              const d = gv.y - off;
              if (d < lowest) lowest = d;
            }
            const shoeY=layersRef.current.xianxia?.shoes && trackSole ? xianxiaSoleY(root) : Infinity;
            if(Number.isFinite(shoeY)) lowest=Math.min(lowest,shoeY-.001);
            else if(trackSole){
              for(const {mesh,indices} of feetSupport){
                if(mesh.name==="JadeFeet" && sockSupport.some(m=>m.visible))continue;
                if(!mesh.visible || !mesh.parent?.visible)continue;
                for(const id of indices){
                  mesh.getVertexPosition(id,footSample).applyMatrix4(mesh.matrixWorld);
                  lowest=Math.min(lowest,footSample.y-.004);
                }
              }
            }
            // 掌骨中心不足以表示指尖、侧肩与膝盖的外轮廓，在贴地姿势补查皮肤。
            if(trackSole&&(freeBlend>.001||groundLast>.001||lifted)){
              lowest=Math.min(lowest,skinFloor()-.006);
              if(grip>.1&&ownHand&&(target==="lie_side"||target==="side_legs"||target==="kneel_forward")){
                ownHand.getWorldPosition(gv);
                lowest=Math.min(lowest,gv.y-.103);
              }
            }
            // 下跪过渡中即刻阻止穿地；回站的末段再交还给站姿。
            if(Number.isFinite(lowest))root.position.y-=lowest*(trackSole && lowest<0 ? 1:groundLast);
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
// 男模预览使用同一组平滑参数。转体绕骨盆进行，镜头不参与。
const maleTransition=Array.from(maleBones.values(),({node})=>({
  node,start:node.quaternion.clone(),origin:node.position.clone()
}));
let maleRoll=0,maleTilt=0,footRoom=0;
const applyMalePose = (t: number, clip: string, seconds:number) => {
 if (!maleBones.size) return;
 const restSet = new Set(restraintsRef.current || []);
 const target=restSet.has("suspension")?"none":freePoseRef.current;
 const side=target==="lie_side"||target==="side_legs";
 const curPose = target==="kneel_forward"?"prostrate":poseRef.current || "stand";
 const frame=motion.step(target+"/"+curPose+"/"+clip,tweakRef.current,seconds);
 const pairedFeet = sceneActions && contactRef.current.kind==="foot" && !restSet.has("ankle") && !restSet.has("suspension");
 footRoom += ((pairedFeet ? 1 : 0) - footRoom) * (1 - Math.exp(-seconds * 12));
 if(frame.changed){
   maleRoll=root.rotation.z;maleTilt=root.rotation.x;
   for(const j of maleTransition){j.start.copy(j.node.quaternion);j.origin.copy(j.node.position)}
 }
 const tw=frame.tweak;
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

 if (special || proceduralBase || side) {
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
 } else if(side){
   // 下侧手臂向前伸出，肩部接地。上侧腿沿自身髋轴抬起。
   const up=target==="side_legs";
   legSwingL=up?-24:-33;legSwingR=-9;kneeL=up?21:53;kneeR=21;
   legSpreadL=up?39:4;legSpreadR=-2;
   armL=52;armR=91;armSwingL=-40;armSwingR=-76;elbowL=38;elbowR=16;
   headTilt=-10;headNod=5;
 } else if (curPose === "kneel") {
 hipDrop = -0.34; legSwingL = -6; legSwingR = -6; kneeL = 112; kneeR = 112; spineLeanX = 8; headNod = 14 + tremble;
 armL = 76; armR = 76; elbowL = 28; elbowR = 28;
 } else if (curPose === "prostrate") {
 hipDrop=-.46;spineLeanX=59;chestLeanX=9;
 legSwingL=legSwingR=-13;kneeL=kneeR=101;legSpreadL=10;legSpreadR=-10;
 armL=armR=82;armSwingL=armSwingR=-106;elbowL=elbowR=14;headNod=-39+tremble;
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
 // 侧卧保留下侧腿的支撑，跪趴时给两侧脚跟各留出空间。
 if (side || curPose==="prostrate") {
   legSpreadL += Math.max(0, (side ? 18 : 32) - legSpreadL) * footRoom;
   if (!side) legSpreadR -= Math.max(0, 32 + legSpreadR) * footRoom;
 }
 if (restSet.has("spreader")) { legSpreadL = Math.max(legSpreadL, 28); legSpreadR = Math.min(legSpreadR, -28); }
 if ((restSet.has("bound") || restSet.has("wrist")) && !restSet.has("suspension")) {
 armL = 78; armR = 78; armSwingL = 24; armSwingR = 24; elbowL = 76; elbowR = 76;
 }
 if (fear >= 65) headNod += 6 + tremble * 0.8;
 if(pr.discipline){
 const {yaw,lean}=disciplineRecoil(pr.kind,prAge);
 headYaw+=yaw; spineLeanX+=lean; chestLeanX+=lean*.45;
 if(prAge>=.8)pr.kind="none";
 } else if (pr.kind === "climax" && prAge < 2.8) {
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
 const kneeling=curPose==="prostrate"||curPose==="kneel";
 const raised=curPose==="legsUp";
 if(!restSet.has("suspension")){
   const constrained=kneeling||raised;
   spineLeanX+=tw.waist*(constrained?6:16);
   chestLeanX+=tw.chest*(constrained?6:14);
   headNod+=tw.head*18;
   hipSway-=tw.hips*(side||constrained?7:12);
   if(!restSet.has("wrist")&&!restSet.has("bound")){
     const reach=Math.max(-.32,tw.arms)*(kneeling?9:24);
     armL-=reach;armR-=side?reach*.26:reach;
   }
   const flex=tw.legs*(kneeling?7:raised?12:22);
   legSwingL-=flex;legSwingR-=flex;
   if(kneeling){kneeL+=flex;kneeR+=flex}
   else if(!side&&!raised&&flex>0){kneeL+=flex*.85;kneeR+=flex*.85}
 }
 root.rotation.x=THREE.MathUtils.lerp(maleTilt,rootTiltX*DEG,frame.mix);
 root.rotation.z=THREE.MathUtils.lerp(maleRoll,side?87*DEG:0,frame.mix);
 root.position.x=.949*Math.sin(root.rotation.z);
 root.position.y = rootLiftY;
 if (hipDrop) mMove("pelvis", Y_AXIS, hipDrop);
 if(curPose==="prostrate"&&!restSet.has("suspension")){
   // 前倾从髋部开始，大腿抵消前倾角，避免双臂够不到地面。
   mRot("pelvis",X_AXIS,40);
   legSwingL-=40;legSwingR-=40;
 }
 // 与女偶共用表情的头颈曲线，躯干按当前席间节奏呼吸。
 const look=gestureStep(gestureRef.current,t,seconds);
 headNod+=look.x;headYaw+=look.y;headTilt+=look.z;
 if(tempoRef.current){
   const breath=Math.sin(t*({slow:2,even:3.4,fast:5.2})[tempoRef.current]);
   chestLeanX+=breath*1.8;headNod+=breath*1.1;
   if(curPose!=="lie"&&!side)hipSway+=breath*1.6;
 }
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
 const ankle=tw.feet*(kneeling?7:side||raised?26:12);
 const point=curPose==="prostrate"?150-40:kneeling?88:0;
 mRot("foot_l",X_AXIS,point+ankle-(legSwingL-3+kneeL));
 mRot("foot_r",X_AXIS,point+ankle-(legSwingR-3+kneeR));
 if(frame.mix<1)for(const j of maleTransition){
   j.node.quaternion.slerp(j.start,1-frame.mix);
   j.node.position.lerp(j.origin,1-frame.mix);
 }
 return;
 }

 // 日常站姿 / 行走 / 舞蹈：保留 Idle_Loop 等自带动画作底，只在它上面叠加呼吸、重心、微表情与反应脉冲
 root.rotation.x = root.rotation.z = root.position.x = 0;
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
 if(pr.discipline){
 const {yaw,lean}=disciplineRecoil(pr.kind,prAge);
 mRot("head",Y_AXIS,yaw);mRot("spine_01",X_AXIS,lean);mRot("spine_02",X_AXIS,lean*.45);
 if(prAge>=.8)pr.kind="none";
 } else if (pr.kind === "climax" && prAge < 2.8) {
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
        const ropeMat=fibre(THREE,0x9b3926);
        const leatherMat = new THREE.MeshStandardMaterial({ color: 0x1a1615, roughness: 0.36, metalness: 0.18 });
        const steelMat = new THREE.MeshStandardMaterial({ color: 0xc4c8d8, roughness: 0.24, metalness: 0.64 });
        const gagMat = new THREE.MeshStandardMaterial({ color: 0x17171a, roughness: 0.32, metalness: 0.12 });
        const holeMat = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.95, metalness: 0.0 });
        const plugMat = new THREE.MeshStandardMaterial({ color: 0x141219, roughness: 0.15, metalness: 0.26 });
        const beadMat = new THREE.MeshStandardMaterial({ color: 0x4f3156, roughness: 0.21, metalness: 0.22 });
        const gemMat = new THREE.MeshStandardMaterial({ color: 0x6b2c5c, roughness: 0.16, metalness: 0.55 });

        const gearGroup = new THREE.Group();
        gearGroup.name = "restraint.gear";
        scene.add(gearGroup);

        const mkTorus = (r: number, tube: number, mat: import("three").Material) => {
          const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 14, 56), mat);
          m.rotation.x = Math.PI / 2;
          return m;
        };
        const mkBridge = (mat: import("three").Material, radius = 0.012) => {
          const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, 10), mat);
          return m;
        };
        // 按局部椭圆轮廓弯曲一条细扁带（用于眼罩细头带 / 口球水平皮带）
        const mkHeadStrap = (rx: number, rz: number, height: number, thick: number, startA: number, endA: number, mat: import("three").Material) => {
          const segs = 72;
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
        const leashLine = mkBridge(fibre(THREE,0x473131),.006);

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
            const bend = -x * x * (isPink ? 4.9 : 6.2);
            posAttr.setZ(i,z+bend+(isPink ? .104 : .094));
          }
          padGeom.computeVertexNormals();
          const padMesh = new THREE.Mesh(padGeom, blindfoldMat);
          blindfoldBand.add(padMesh);
          // 细松紧头带（紧贴太阳穴绕到脑后，起点 0.56 与软垫两翼无缝连接不悬空）
          const headStrap = mkHeadStrap(isPink ? .092 : .088, isPink ? .104 : .095, 0.010, 0.004, 0.56, Math.PI * 2 - 0.56, blindfoldEdgeMat);
          headStrap.position.set(0, 0.003, -0.002);
          blindfoldBand.add(headStrap);
          // 脑后小日字扣
          const bfBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.014, 0.006), steelMat);
          bfBuckle.position.set(0,.003,isPink ? -.107 : -.098);
          blindfoldBand.add(bfBuckle);
        }

        // v3.96：多孔黑球口球 + 水平黑皮带 + 两侧金属环扣（严格位于眼罩下方，净空≥1.0cm / 鼻梁≥3.0cm，绝不互相遮挡）
        const gagGroup = new THREE.Group();
        gagGroup.name = "restraint.gag";
        {
          // 局部原点放在头骨水平带中心 (0, gagY, 0)，球心贴嘴唇 z = 0.090
          const gagZ = isPink ? .111 : .090;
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
          const gagStrap = mkHeadStrap(0.095, isPink ? .112 : .098, 0.013, 0.004, 0.34, Math.PI * 2 - 0.34, leatherMat);
          gagStrap.position.set(0, 0, -0.002);
          gagGroup.add(gagStrap);
          // 侧面皮带银色调节孔眼
          for (const s of [-1, 1]) {
            for (const ang of [1.2, 1.45, 1.7]) {
              const eyelet = new THREE.Mesh(new THREE.TorusGeometry(0.0023, 0.0006, 6, 10), steelMat);
              eyelet.position.set(s * Math.sin(ang) * 0.097, 0, Math.cos(ang) * (isPink ? .114 : .100) - .002);
              eyelet.rotation.y = s * (Math.PI / 2 - ang);
              gagGroup.add(eyelet);
            }
          }
          // 脑后金属扣
          const gagBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.016, 0.006), steelMat);
          gagBuckle.position.set(0,0,isPink ? -.115 : -.101);
          gagGroup.add(gagBuckle);
        }

        // v3.96/v3.97：臀后肛塞（适配 v3 水蜜桃臀：加长锥身稳入后庭、细颈不撑裂、尾端蝶翼底座清晰露在臀缝外绝不埋没）
        const ivory=new THREE.MeshStandardMaterial({color:0xf5e9ca,roughness:.29,metalness:.08});
        const amethyst=new THREE.MeshStandardMaterial({color:0x81429c,roughness:.19,metalness:.29});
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
          const bulbGeo = new THREE.LatheGeometry(lathePts, 48);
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
        const beadLead=mkBridge(plugMat,.0036);
        gearGroup.add(beadLead);
        const beadMeshes: Array<import("three").Mesh> = [];
        const beadStems: Array<import("three").Mesh> = [];
        {
          const radii = [0.012, 0.015, 0.018, 0.014, 0.010];
          let cy=0,cz=0;
          for (let i = 0; i < radii.length; i++) {
            const r = radii[i];
            if (i > 0) {
              const spacing=r+radii[i-1]+.004;
              const stem = new THREE.Mesh(new THREE.CylinderGeometry(.0036,.0036,spacing,16),plugMat);
              stem.position.set(0,cy-.225*spacing,cz-.4465*spacing);
              stem.rotation.x=Math.atan2(.893,.45);
              beadsSwing.add(stem);
              beadStems.push(stem);
              cy-=.45*spacing;
              cz-=.893*spacing;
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
        if(maleBody){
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
          if (!track.state.active && pr.kind === "climax" && pr.key !== lastFluidPulseKey) {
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
        if(maleBody) gearGroup.add(maleOrganGroup);
        if(sceneActions) gearGroup.add(fluidGroup);

        // v3.103.2：女施主的手 / 足「虚空接触」动画 —— 不用任何手搓几何体，直接取项目自有 3D 女偶模型
        // （public/dolls/doll-female-v3.glb）的真实部件：右脚 JadeFeet 足部（独立甲面）+ 右手小臂连五指（Body 皮肤）。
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
        // v3.103.3：被插入时的「独立肉棒模块」——一枚自带根囊的直立肉棒，只在动作脉冲期间显示
        const insertRig = new THREE.Group();
        insertRig.name = "fx.insertPenetrate";
        insertRig.visible = false;
        const insPivot = new THREE.Group();
        if(sceneActions)motionTool(THREE,insPivot);
        insertRig.add(insPivot);
        // 前侧器件采用独立材质和限位底座。与动作共用表面挂点，局部 +Z 指向模型内侧。
        const frontProp = new THREE.Group();
        frontProp.name = "insertable.front";
        const jade = new THREE.MeshStandardMaterial({color:0x498981, metalness:0.14, roughness:0.32});
        const stem = new THREE.Mesh(new THREE.CapsuleGeometry(0.012,0.072,8,20),jade);
        stem.rotation.x = Math.PI/2;
        stem.position.z = -0.012;
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.018,0.003,10,32),steelMat);
        rim.position.z = -0.049;
        frontProp.add(stem,rim);
        frontProp.visible = false;
        gearGroup.add(insertRig,frontProp);
        const accessoryFit=fittings(THREE,analPlug,frontProp);
        const ports=isPink && femVer==="v3" && surface.bodies.length ? sockets(THREE,root,surface.bodies[0]) : null;
        const frontPin = isPink && surface.bodies.length
          ? followSurface(THREE,surface.bodies[0],new THREE.Vector3(0,0.872,0.056)) : null;
        const rearPin=isPink && femVer==="v3" && surface.bodies.length
          ? followSurface(THREE,surface.bodies[0],new THREE.Vector3(0,.899,-.0711)):null;
        const frontAxis = new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0,0,1), new THREE.Vector3(0,0.52,-0.85).normalize());
        const rearAxis = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.24,0,0));
        gearGroup.add(
          chestRope1, chestRope2, hipRope, collarRing, leashLine, blindfoldBand, gagGroup,
          analPlug, analBeads,
          contactRig,
          wristCuffL, wristCuffR, wristLink, ankleCuffL, ankleCuffR, spreaderBar, ankleRope,
          suspLineL, suspLineR,
        );

        let limbStarted = false;
        let limbBuilt = false;
        let applyPartnerFeet:(a?:WearState)=>void=()=>{};
        let contactShowKey = -1;
        let contactAge=0,strokeBeat=0,clasp=0;
        const tipMiddle=root.getObjectByName("J_Bip_R_Middle3");
        // 用两脚或手掌确定横轴，消除朝向恰好经过负 Z 时的轴向翻转。
        const partnerAxes=new THREE.Matrix4(),partnerX=new THREE.Vector3(),partnerY=new THREE.Vector3();
        const orientPartner=(axis:import("three").Vector3,right:import("three").Vector3)=>{
          partnerX.copy(right).addScaledVector(axis,-right.dot(axis));
          if(partnerX.lengthSq()<1e-7)return;
          partnerX.normalize();partnerY.crossVectors(axis,partnerX);
          partner.quaternion.setFromRotationMatrix(partnerAxes.makeBasis(partnerX,partnerY,axis));
        };
        const gripPos=new THREE.Vector3(),palmSide=new THREE.Vector3(),distal=new THREE.Vector3();
        const soleA=new THREE.Vector3(),soleB=new THREE.Vector3(),soleC=new THREE.Vector3();
        // 女偶动作直接取当前模型上的脚弓和指根，男偶动作跟随实际轴向。
        const touching=limbContact(THREE);
        if(isPink)for(const m of surface.bodies){
          if(!["Body_(merged)","JadeFeet"].includes(m.name))continue;
          for(const material of Array.isArray(m.material)?m.material:[m.material])touching.bind(material,m.name==="JadeFeet"?"foot":"hand");
        }
        const partner=new THREE.Group();
        partner.name="fx.limbPartner";partner.visible=false;
        if(sceneActions){motionTool(THREE,partner);gearGroup.add(partner)}
        const linkA=new THREE.Vector3(),linkB=new THREE.Vector3(),linkC=new THREE.Vector3(),linkDir=new THREE.Vector3();
        const ownHand=root.getObjectByName("J_Bip_R_Hand"),first=root.getObjectByName("J_Bip_R_Index1"),last=root.getObjectByName("J_Bip_R_Little1");
        const ownFeet=root.getObjectByName("JadeFeet") as import("three").Mesh|undefined;
        const archL=ownFeet?.isMesh?followSurface(THREE,ownFeet,new THREE.Vector3(.046,.025,.055)):null;
        const archR=ownFeet?.isMesh?followSurface(THREE,ownFeet,new THREE.Vector3(-.046,.025,.055)):null;
        const heel=(side:number)=>ownFeet?.isMesh?followSurface(THREE,ownFeet,new THREE.Vector3(side*.047,.031,-.025)):null;
        const heelL=heel(1),heelR=heel(-1);
        const toeL=root.getObjectByName("J_Bip_L_ToeBase"),toeR=root.getObjectByName("J_Bip_R_ToeBase");
        const handCurl=["Index","Middle","Ring","Little","Thumb"].flatMap(key=>[1,2,3].map(n=>{
          const finger=root.getObjectByName("J_Bip_R_"+key+n);
          return {finger,base:finger?.quaternion.clone(),thumb:key==="Thumb",bend:n===1?-.1:.15,curl:key==="Thumb"?(n===1?.63:n===2?.60:.46):n===1?.78:n===2?.92:.62};
        }));
        let grip=0;
        const track=createContactTrack();
        const detail=sceneActions?contactDetail(THREE,gearGroup):null;
        let reportKey=-1,reported:CycleStage="idle",reacting=false;
        const driveContact=(dt:number)=>{
          const cmd=penetrateRef.current;
          const kind=cmd.kind!=="none" && (isPink?gearOpen():layersRef.current.lowerOpen)?cmd.kind:"none";
          const state=track.step(kind,cmd.key,cycleRef.current,dt*tempoRate());
          if(state.response>.16 && !reacting && dt>0) playVoice(gender==="female"?"female":"male","climax");
          reacting=state.response>.16;
          // 半脱动画尚未移动到开口时等待，真正穿回后立即收起。
          if(cmd.kind!=="none" && kind==="none" && layersRef.current.lowerOpen)return state;
          if(reported!==state.stage || reportKey!==cmd.key){
            reported=state.stage;reportKey=cmd.key;
            stageCallback.current?.(reported,reportKey);
          }
          return state;
        };
        const startLimbAssets = () => {
          if (limbStarted) return;
          limbStarted = true;
          void (async () => {
            try {
              const loadedF = await loadRig(loader,textureLoader,"female");
              if (disposed) return;
              const fRoot = loadedF.gltf.scene;
              const nudeF = prepTex(loadedF.nudeTex);
              if (disposed) return;
              fRoot.updateMatrixWorld(true);

              // 把女偶某个 SkinnedMesh 里「指定骨骼主导」的三角面烘焙成世界坐标下的静态网格（保留原 UV / 贴图材质）。
              const bakeLimb = (matPart: string, boneRe: RegExp, tex: import("three").Texture | null, exactName?:string): import("three").Mesh | null => {
                let src: any = null;
                fRoot.traverse((o: any) => {
                  if (src || !o.isSkinnedMesh) return;
                  if(exactName){if(o.name===exactName)src=o;return}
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
                const nails:number[]=[],skinColors:number[]=[];
                const addV = (i: number) => {
                  const had = remap.get(i);
                  if (had !== undefined) return had;
                  v.fromBufferAttribute(pos, i);
                  nails.push(v.x,v.y,v.z);
                  const col=geo.attributes.color;
                  if(col)skinColors.push(col.getX(i),col.getY(i),col.getZ(i));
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
                if(skinColors.length){g.setAttribute("color",new THREE.Float32BufferAttribute(skinColors,3));mat.vertexColors=true;}
                if(nails.length && (matPart.includes("Body_00_SKIN") || (matPart==="JadeFeet_SKIN"&&!fRoot.getObjectByName("Nails_L")))){
                  g.setAttribute("jadePoint",new THREE.Float32BufferAttribute(nails,3));
                  mat.onBeforeCompile=(shader:import("three").WebGLProgramParametersWithUniforms)=>{
                    shader.vertexShader="attribute vec3 jadePoint;varying vec3 vJade;\n"+shader.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nvJade=jadePoint;");
                    shader.fragmentShader="varying vec3 vJade;\n"+shader.fragmentShader.replace("void main() {",surface.nailShader+"\nvoid main() {")
                      .replace("#include <color_fragment>","#include <color_fragment>\ndiffuseColor.rgb="+(matPart==="JadeFeet_SKIN"?"jadeNails":"fingerNails")+"(diffuseColor.rgb,vJade);");
                  };
                }
                if(!matPart.startsWith("Nails_"))mat.color?.set?.(0xffffff);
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
              const socks:import("three").Mesh[]=[];
              const nails:import("three").Mesh[]=[];
              const bells:import("three").Mesh[]=[];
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
                const nailMesh=bakeLimb(`Nails_${sd}_Material`,new RegExp(`^J_Bip_${sd}_(Foot|ToeBase)$`),null);
                if(nailMesh){
                  nailMesh.geometry.applyMatrix4(Rm);
                  (nailMesh.material as import("three").MeshStandardMaterial).roughness=.09;
                  nailMesh.name="Nails_"+sd;
                  nails.push(nailMesh);
                  footMesh.add(nailMesh);
                }
                const fg: any = footMesh.geometry;
                fg.applyMatrix4(Rm);
                fg.computeBoundingBox();
                const fb = fg.boundingBox;
                if (fb) {
                  const size = new THREE.Vector3();
                  fb.getSize(size);
                  const dx = sd === "R" ? 0.020 - fb.min.x : -0.020 - fb.max.x;
                  const dy=-(fb.min.y+fb.max.y)/2-size.y*.05,dz=-(fb.min.z+fb.max.z)/2;
                  fg.translate(dx,dy,dz);
                  nailMesh?.geometry.translate(dx,dy,dz);
                  footMesh.name="JadeFeet_"+sd;
                  // 把独立袜面与脚一同变换，避免另建鞋楦或把丝袜画在脚上。
                  for(const name of [...FOOT_SHELLS,"BellAnklet_"+sd]){
                    const bell=name.startsWith("Bell");
                    const shell=bakeLimb(name,new RegExp("^J_Bip_"+sd+"_(Foot|ToeBase"+(bell?"|LowerLeg":"")+")$"),null,name);
                    if(!shell)continue;
                    shell.name=name;
                    shell.geometry.applyMatrix4(Rm);
                    shell.geometry.translate(dx,dy,dz);
                    shell.visible=false;
                    (bell?bells:socks).push(shell);
                    footMesh.add(shell);
                  }
                  fg.computeBoundingBox();
                }
                touching.bind(footMesh.material as import("three").Material,"foot",true);
                (sd === "R" ? cxFootR : cxFootL).add(footMesh);
              }

              let lastWear:WearState|undefined,applied=false;
              applyPartnerFeet=a=>{
                if(applied&&a===lastWear)return;
                applied=true;lastWear=a;
                const sock=outerSock(a);
                const layers=a?pinkLayersFromAttire(a):undefined;
                const fabric=footLayers(layers?.hosieryStyle??"none",sock?.name??"");
                const wet=a&&sock&&activeTraces(a).some(t=>t.targetRegion==="hosiery"&&t.itemId===actualItems(a,"hosiery").filter(w=>w.name===sock.name).at(-1)?.itemId);
                for(const m of nails)m.visible=fabric.nails;
                for(const m of bells)m.visible=!!layers?.xianxia?.hosiery||!!fabric.shell;
                for(const m of socks){
                  m.visible=m.name===fabric.shell;
                  if(!m.visible)continue;
                  const mat=m.material as import("three").MeshStandardMaterial;
                  if(fabric.white)mat.color.setRGB(.95,.94,.92);
                  else mat.color.setRGB(.03,.03,.035);
                  mat.side=THREE.FrontSide;mat.opacity=fabric.opacity;
                  mat.transparent=!fabric.thick;mat.depthWrite=true;
                  mat.roughness=wet?.24:fabric.roughness;
                  mat.emissiveIntensity=0;
                  mat.needsUpdate=true;
                }
              };
              // —— 手：Body 皮肤网格里的右前臂 + 右手五指；先把手指弯成环握，再烘焙 ——
              const curl = (name: string, rz: number) => {
                const b: any = findNode(fRoot, name);
                if (b) b.rotation.z += rz;
              };
              for (const fn of ["Index", "Middle", "Ring", "Little"]) {
                curl(`J_Bip_R_${fn}1`, 0.78);
                curl(`J_Bip_R_${fn}2`, 0.92);
                curl(`J_Bip_R_${fn}3`, 0.62);
              }
              for(const i of [1,2,3]){
                const finger=fRoot.getObjectByName("J_Bip_R_Thumb"+i);
                finger?.rotateY(-[0,.63,.60,.46][i]);finger?.rotateX(i===1?-.1:.15);
              }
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
                const gripWorld=new THREE.Vector3();
                gripCenter(gripWorld,new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3(),kn[0],kn[3],wristW,tipMean);
                const hg: any = handMesh.geometry;
                hg.applyMatrix4(Rm);
                const gripRot = gripWorld.clone().applyMatrix4(Rm);
                hg.translate(-gripRot.x, -gripRot.y, -gripRot.z);
                touching.bind(handMesh.material as import("three").Material,"hand",true);
                realHand.add(handMesh);
              }
              if(!realHand.children.length||!cxFootL.children.length||!cxFootR.children.length)throw Error("缺少手足网格");
              limbBuilt = true;
            } catch {
              if(!disposed)mount.dataset.contactError="asset";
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
        const skirtNode = isPink ? findNode(root, "Skirt") : null;
        let cloudClear=false;
        const gearOpen=()=>{
          const layer=layersRef.current;
          if(!layer.lowerOpen || (bodyV3 && layer.xianxia?.bottom && !cloudClear)) return false;
          if(!skirtNode?.visible) return true;
          const st=fadeLayers.get(skirtNode);
          return !!st && st.cutCur.z>=.919 && (layer.bottomState==="half" || !layer.bottomOn);
        };
        const foreL=findNode(root,isPink?"J_Bip_L_LowerArm":"lowerarm_l");
        const foreR=findNode(root,isPink?"J_Bip_R_LowerArm":"lowerarm_r");
        const shinL=findNode(root,isPink?"J_Bip_L_LowerLeg":"calf_l");
        const shinR=findNode(root,isPink?"J_Bip_R_LowerLeg":"calf_r");
        const fitCuff=cuffFitter(THREE);

        for(const m of [wristCuffL,wristCuffR]) finishCuff(THREE,m,ropeMat,.036);
        for(const m of [ankleCuffL,ankleCuffR]) finishCuff(THREE,m,ropeMat,.042);
        const hardware=tether(THREE,gearGroup,collarRing,steelMat,leatherMat);
        const wristCord=cordSolver(THREE,wristLink,.007);
        const legCord=cordSolver(THREE,ankleRope,.006);
        const leadCord=cordSolver(THREE,leashLine,.006);
        const hangL=cordSolver(THREE,suspLineL,.006),hangR=cordSolver(THREE,suspLineR,.006);
        const bodyV3=isPink && femVer==="v3" && surface.bodies[0];
        const bareFit=bodyV3 ? [skinCuff(THREE,bodyV3,1,true),skinCuff(THREE,bodyV3,-1,true),
          skinCuff(THREE,bodyV3,1,false),skinCuff(THREE,bodyV3,-1,false)] : null;
        let woven:ReturnType<typeof harness>|undefined;
        const avoidThighs=bodyV3 ? guideTool(THREE,bodyV3) : null;
        const clearance=bodyV3 ? axialClearance(THREE,bodyV3) : null;
        const contactOrigin=new THREE.Vector3(), contactDir=new THREE.Vector3();
        const rearCorrection=rearAxis.clone().invert();
        const bands=bodyV3 ? [
          fitBand(THREE,bodyV3,chestRope1,1.168),fitBand(THREE,bodyV3,chestRope2,1.05),
          fitBand(THREE,bodyV3,hipRope,.917)
        ] : null;
        const frontDir=new THREE.Vector3(), endL=new THREE.Vector3(), endR=new THREE.Vector3();
        const obstacles=[boneHips,boneChest,boneNeck,boneHead].map((bone,i)=>({
          bone,center:new THREE.Vector3(),radius:[.174,.152,.068,.119][i]
        })).filter(o=>o.bone);
        const thighGuards=([["L","l"],["R","r"]] as const).map(([side,key])=>({
          hip:findNode(root,isPink?"J_Bip_"+side+"_UpperLeg":"thigh_"+key),
          knee:side==="L"?shinL:shinR,center:new THREE.Vector3(),radius:.108
        })).filter(o=>o.hip && o.knee);
        const kneeGuards=thighGuards.flatMap(o=>[.84,1].map(f=>({...o,f,center:new THREE.Vector3(),radius:f===1 ? .082 : .098})));
        const wristObstacles=[...obstacles,...thighGuards,...kneeGuards];
        const garmentReady=()=>cloth?.mesh.parent?.visible && layersRef.current.bottomState!=="half";
        // 复用一套服饰网格。角色换装后立即停算已隐藏的部件。
        let cloud: { group:import("three").Group; skirt:ReturnType<typeof makeXianxiaSkirt>; updates:ReturnType<typeof makeXianxiaRobe>[] } | undefined;
        const updateCloud=(time:number,dt:number)=>{
          const outfit=layersRef.current.xianxia;
          if (!bodyV3 || !outfit) {
            if(cloud) cloud.group.visible=false;
            return;
          }
          if(!cloud){
            const group=new THREE.Group();
            group.name="云汐";scene.add(group);
            const skirt=makeXianxiaSkirt(THREE,group,root,bodyV3);
            const updates=[makeXianxiaRobe,makeXianxiaJewels].map(make=>make(THREE,group,root,bodyV3));
            group.traverse(o=>{if(o.name==="冰绡绣履")lineShoe(o,true)});
            cloud={group,skirt,updates};
          }
          cloud.group.visible=true;
          cloudClear=cloud.skirt(time,dt,outfit,liftRef.current?1:0);
          for(const update of cloud.updates) update(time,dt,outfit);
        };
        const updateRestraintGear = (timeNow = 0, dt = 0.016) => {
          updateCloud(timeNow,dt);
          const rs = new Set(restraintsRef.current || []);
          const ins = insertablesRef.current || [];
          if(rs.size) {
            for(const o of obstacles) {
              o.bone!.getWorldPosition(o.center);
              if(o.bone===boneHips) o.radius=garmentReady() ? .212 : .17;
              if(o.bone===boneChest) o.radius=layersRef.current.puffer ? .168 : .148;
            }
            if(boneHips) frontDir.set(0,0,1).applyQuaternion(boneHips.getWorldQuaternion(qProp).multiply(hipsBindCorr));
            else frontDir.set(0,0,1);
          }
          ports?.reset();
          const exposed=gearOpen();
          const rearIns=ins.filter(i=>i.where==="rear").at(-1);
          const beadItem=rearIns && /珠|bead/i.test(rearIns.name) ? rearIns : undefined;
          const hasPlug=exposed && !!boneHips && !!rearIns && !beadItem;
          const hasBeads=exposed && !!boneHips && !!beadItem;
          if(hasPlug && rearIns) {
            const crystal=/紫晶|水滴/.test(rearIns.name);
            const bodyMat=crystal ? amethyst : /玉/.test(rearIns.name) ? ivory : plugMat;
            (analPlug.children[0] as import("three").Mesh).material=bodyMat;
            (analPlug.children[1] as import("three").Mesh).material=bodyMat;
            analPlug.children[3].scale.set(crystal?1:0.72,crystal?1.32:.72,.58);
          }
          frontProp.visible=!!frontPin && !!boneHips && exposed && ins.some(i=>i.where==="front");
          if(frontProp.visible && frontPin && boneHips){
            boneHips.getWorldQuaternion(frontProp.quaternion).multiply(hipsBindCorr).multiply(frontAxis);
            frontPin(frontProp.position,frontProp.quaternion);
            const fit=avoidThighs?.(frontProp,.0135,.094)??1;
            frontProp.scale.set(fit,fit,1);
            contactDir.set(0,0,-1).applyQuaternion(frontProp.quaternion);
            const length=clearance?.(frontProp.position,contactDir,.021,.049) ?? .049;
            rim.position.z=-length;
            stem.position.z=(.025-length)/2;
            stem.scale.y=(length+.047)/.096;
            const item=ins.find(i=>i.where==="front");
            ports?.set(false,frontProp,fit*accessoryFit.wand(item?.name||""));
          }
          const hasMouthBall = ins.some((i) => i.where === "mouth");

          const hasRope = rs.has("rope") || rs.has("bound");
          if(hasRope && bodyV3 && !woven) woven=harness(THREE,gearGroup,bodyV3,ropeMat);
          woven?.(!hasRope?"off":rs.has("bound")?"cross":"net",layersRef.current.puffer,layersRef.current.topOn);
          chestRope1.visible = chestRope2.visible = hasRope && !woven;
          hipRope.visible = hasRope;
          if (hasRope) {
            // 根据衣层截面增加余量，避免沿用贴身尺寸穿入厚外套。
            const coat = isPink && layersRef.current.puffer;
            const shirt = isPink && layersRef.current.topOn;
            const skirt = isPink && layersRef.current.bottomOn;
            if (isPink) chestRope1.scale.set(coat ? 1.74 : shirt ? 1.23 : 1.15,1,coat ? 1.42 : 1.21);
            if (isPink) chestRope2.scale.set(coat ? 1.90 : 1.10,1,coat ? 1.68 : 1.08);
            if (isPink) hipRope.scale.set(coat ? 1.31 : skirt ? 1.14 : 1.04,1,coat || skirt ? 1.43 : 1.12);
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
              if(bands && boneChest) {

                bands[2](skirt ? .010:.0088,garmentReady() ? cloth?.mesh : undefined);
              }
            }
          }
          const hasCollar = rs.has("collar") || rs.has("leash");
          collarRing.visible = hasCollar;
          if (hasCollar && boneNeck && getBonePos(boneNeck, vA)) {
            boneNeck.getWorldQuaternion(qProp);
            qProp.multiply(neckBindCorr);
            if(isPink) {
              if(bodyV3 && !layersRef.current.topOn && !layersRef.current.puffer)collarRing.scale.set(.774,1,.65);
              else collarRing.scale.set(.71,1,.72);
            }
            vOff.set(0,isPink ? .022 : .01,isPink ? .007 : 0).applyQuaternion(qProp);
            collarRing.position.copy(vA).add(vOff);
            collarRing.quaternion.copy(qProp);
          }
          hardware(rs.has("leash") && !!boneNeck,rs.has("suspension"),endL,vB);
          if (rs.has("leash") && boneNeck) {
            leadCord(endL,vB,obstacles,frontDir);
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
          beadLead.visible=false;
          if ((hasPlug || hasBeads) && boneHips && getBonePos(boneHips, vA)) {
            boneHips.getWorldQuaternion(qHips);
            qHips.multiply(hipsBindCorr);
            const prKind = pulseRef.current.kind;
            const swingAmp = prKind === "climax" ? 0.22 : prKind === "shiver" ? 0.14 : fearRef.current >= 55 ? 0.08 : 0.025;
            // v3.99：女偶肛塞/拉珠直接锚定到 GLB 里的 AnalAnchor（新三维肛门正中心，随 Hips 骨骼运动）
            let anchored = false;
            if(rearPin){
              qProp.copy(qHips).multiply(rearAxis);
              rearPin(vB,qProp);
              anchored=true;
            }else if (isPink && analAnchor) {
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
              if(rearPin) analPlug.quaternion.copy(qProp);
              else analPlug.quaternion.copy(qHips).multiply(rearAxis);
              ports?.set(true,analPlug,accessoryFit.plug(rearIns?.name||""));
            }
            if (hasBeads) {
              // 按 depth(1..5) 控制有几节埋在体内、几节露在外面（depth=1 露 5 颗，depth=5 仅露末端 1 颗与拉环）
              const rawDepth = Number(beadItem?.depth);
              const depth = Number.isFinite(rawDepth) ? Math.max(1, Math.min(5, Math.round(rawDepth))) : 1;
              const startVisibleIdx = Math.max(0, Math.min(beadMeshes.length - 1, depth - 1));
              for (let i = 0; i < beadMeshes.length; i++) {
                beadMeshes[i].visible = i >= startVisibleIdx;
                if (i > 0) beadStems[i - 1].visible = i > startVisibleIdx;
              }
              // 先随骨骼和摆动旋转，再抵消隐藏珠子的长度。第一颗可见珠的表面始终经过挂点。
              analBeads.quaternion.copy(rearPin ? qProp : qHips);
              if(rearPin) analBeads.quaternion.multiply(rearCorrection);
              beadsSwing.rotation.z = Math.sin(timeNow * 14) * swingAmp;
              beadsSwing.rotation.x = Math.cos(timeNow * 9) * swingAmp * 0.45;
              if (anchored) analBeads.position.copy(vB);
              else {
                vOff.set(0,isPink ? -0.068 : -0.086,isPink ? -0.080 : -0.090).applyQuaternion(qHips);
                analBeads.position.copy(vA).add(vOff);
              }
              const first = beadMeshes[startVisibleIdx];
              const radius = (first.geometry as import("three").SphereGeometry).parameters.radius;
              contactOrigin.copy(analBeads.position);
              contactDir.set(0,-.45,-.893).normalize().applyQuaternion(beadsSwing.quaternion).applyQuaternion(analBeads.quaternion);
              const offset=clearance?.(contactOrigin,contactDir,radius,radius+.003) ?? radius+.003;
              endL.copy(contactOrigin).addScaledVector(contactDir,offset);
              placeBridge(beadLead,contactOrigin,endL);
              vOff.copy(first.position).applyQuaternion(beadsSwing.quaternion).applyQuaternion(analBeads.quaternion).negate()
                .addScaledVector(contactDir,offset);
              analBeads.position.add(vOff);
            }
          }

          // v3.96：男偶生殖器随性欲 arousal 平滑垂软/半勃/挺起增大一档（下身无遮挡时可见）
          const showMaleOrgan = maleBody && !!layersRef.current.lowerOpen;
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
            // 局部动作沿骨盆前方接近，避免静息角度把手腕和脚踝带入大腿。
            const paired = contactRef.current.kind !== "none";
            const pitch = (paired ? -.32 : track.state.active ? .14-track.state.amount*.36 : 1.32 - t * 1.70) + (pulseRef.current.kind === "climax" ? Math.sin(timeNow * 22) * 0.14 : 0);
            const lenScale = 0.62 + t * 0.68;
            const girthScale = 0.90 + t * 0.30;
            const cadence=tempoRef.current;
            const beat=cadence&&!paired&&!track.state.active?Math.sin(timeNow*({slow:2,even:3.4,fast:5.2})[cadence])*.08*t:0;
            shaftPivot.rotation.set(pitch+beat, 0, 0);
            shaftPivot.scale.set(girthScale, girthScale, lenScale);
          }
          // 高潮射精 / 女性喷水粒子
          updateFluidFx(dt, timeNow);

          const suspended=rs.has("suspension");
          const linked=rs.has("wrist") || rs.has("bound");
          const wristOn=linked || suspended;
          wristCuffL.visible=wristOn && !!boneHandL && !!foreL;
          wristCuffR.visible=wristOn && !!boneHandR && !!foreR;
          const wr=isPink ? layersRef.current.puffer ? .047 : layersRef.current.topOn ? .035 : .031 : .04;
          if(wristCuffL.visible) fitCuff(wristCuffL,boneHandL!,foreL!,.026,wr);
          if(wristCuffR.visible) fitCuff(wristCuffR,boneHandR!,foreR!,.026,wr);
          if(bareFit && !layersRef.current.puffer && !layersRef.current.topOn){
            if(wristCuffL.visible)bareFit[0](wristCuffL);
            if(wristCuffR.visible)bareFit[1](wristCuffR);
          }
          if(linked && wristCuffL.visible && wristCuffR.visible) {
            buckle(THREE,wristCuffL,wristCuffR.position,endL);
            buckle(THREE,wristCuffR,wristCuffL.position,endR);
            for(const o of thighGuards) o.hip!.getWorldPosition(o.center).lerp(o.knee!.getWorldPosition(vMid),.61);
            for(const o of kneeGuards) o.hip!.getWorldPosition(o.center).lerp(o.knee!.getWorldPosition(vMid),o.f);
            if(rs.has("bound"))frontDir.negate();
            wristCord(endL,endR,wristObstacles,frontDir);
            if(rs.has("bound"))frontDir.negate();
          } else wristLink.visible=false;

          const ankleOn=rs.has("ankle") || rs.has("spreader");
          ankleCuffL.visible=ankleOn && !!boneFootL && !!shinL;
          ankleCuffR.visible=ankleOn && !!boneFootR && !!shinR;
          const ar=isPink ? layersRef.current.shoes ? .044 : .038 : .047;
          if(ankleCuffL.visible) fitCuff(ankleCuffL,boneFootL!,shinL!,.058,ar);
          if(ankleCuffR.visible) fitCuff(ankleCuffR,boneFootR!,shinR!,.058,ar);
          if(bareFit && !layersRef.current.shoes && rs.has("ankle")){
            if(ankleCuffL.visible)bareFit[2](ankleCuffL);
            if(ankleCuffR.visible)bareFit[3](ankleCuffR);
          }
          ankleRope.visible=spreaderBar.visible=false;
          if(ankleCuffL.visible && ankleCuffR.visible){
            buckle(THREE,ankleCuffL,ankleCuffR.position,endL);
            buckle(THREE,ankleCuffR,ankleCuffL.position,endR);
            if(rs.has("spreader")) placeBridge(spreaderBar,endL,endR);
            else legCord(endL,endR,obstacles,frontDir);
          }

          if(suspended && wristCuffL.visible && wristCuffR.visible) {
            vA.set(.34,2.028,.04);vB.set(-.34,2.028,.04);
            buckle(THREE,wristCuffL,vA,endL);
            buckle(THREE,wristCuffR,vB,endR);
            hangL(endL,vA,obstacles,frontDir);
            hangR(endR,vB,obstacles,frontDir);
          } else suspLineL.visible=suspLineR.visible=false;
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
              // 旧版脚踝填充只供缺少玉足的资源回退。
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
        const lineShoe=(obj:import("three").Object3D,embroidered=false)=>{
          const mesh=obj as import("three").Mesh;
          if(!mesh.isMesh)return;
          const material=(Array.isArray(mesh.material)?mesh.material[0]:mesh.material).clone();
          mesh.material=material;
          material.customProgramCacheKey=()=>"lining-"+Number(embroidered);
          material.onBeforeCompile=s=>{
            s.uniforms.uLining=surface.shoeWet;
            s.vertexShader="varying vec3 vShoe;\n"+s.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nvShoe=position;");
            const local=embroidered?"vShoe*.001":"vec3(abs(vShoe.x)-.075,vShoe.y,vShoe.z+.033)";
            if(!embroidered)s.fragmentShader=s.fragmentShader.replace("#include <color_fragment>",`#include <color_fragment>
              vec3 q=vec3(abs(vShoe.x)-.075,vShoe.y,vShoe.z);
              vec3 leather=mix(vec3(.064,.026,.043),vec3(.215,.067,.073),smoothstep(.01,.089,q.y));
              float band=abs(q.z-.044+.26*q.x);
              float rim=abs(q.y-.014);
              if(q.y<.014)leather=vec3(.038,.022,.028);
              if(band<.012 && q.y>.041)leather*=.56;
              if(rim<.0011 || (abs(band-.011)<.001 && q.y>.048))leather=vec3(.795,.485,.224);
              vec2 clasp=abs(vec2(q.x-.017,q.z-.039));
              if(max(clasp.x,clasp.y*.84)<.011 && max(clasp.x,clasp.y*.84)>.0075 && q.y>.045)leather=vec3(1.,.694,.304);
              diffuseColor.rgb=leather*(.68+.37*diffuseColor.rgb);
            `);
            s.fragmentShader="uniform float uLining; varying vec3 vShoe;\n"+s.fragmentShader.replace("#include <opaque_fragment>",`
              vec3 shoe=${local};
              float lining=1.-smoothstep(.6,1.08,length((shoe-vec3(0.,.043,.057))*vec3(26.,28.,14.)));
              float drip=smoothstep(.4,.92,lining+.05*sin(487.*shoe.x+201.*shoe.z));
              float gloss=pow(max(0.,dot(normal,normalize(vViewPosition+vec3(.5,.5,.14)))),28.);
              outgoingLight=mix(outgoingLight,vec3(.92,.87,.76)+gloss*.65,uLining*drip*.75);
              #include <opaque_fragment>`);
          };
        };
        const polish=bindPolishFeet(root,surface.sockWet);
        const knitCap=!polish&&ownFeet?.isMesh?knitToeBox(THREE,ownFeet as import("three").SkinnedMesh):undefined;
        if(ownFeet)tailorShoes(THREE,shoeMeshes);
        for(const o of shoeMeshes)lineShoe(o);
        const applyHosierySkin = (style: HosieryStyle) => {
          const fabric=legFabricRef.current;
          surface.sock.value=polish?0:fabric.weave;
          surface.showNails.value=!polish&&fabric.nails?1:0;
          // 上一次穿着厚袜时也要把足背和小腿一起恢复到同一份赤足底图。
          const bodyNext = !polish&&style==="socks"?sckBodyTex:nudeTex;
          const feetNext = !polish&&style==="socks"?sckFeetTex:null;
          for (const { mat, orig } of skinMats) {
            const next = bodyNext || orig;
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
          if(bodyV3 && next.xianxia) {
            const x=next.xianxia;
            next={...next,puffer:next.puffer && (!x.outer || next.outerStyle==="armor"),
              topOn:next.topOn&&!x.top,bottomOn:next.bottomOn&&!x.bottom,shoes:next.shoes&&!x.shoes,
              choker:next.choker&&!x.accessory,accessory:next.accessory&&!x.accessory,
              lingerie:{...next.lingerie,bra:x.intimate?null:next.lingerie.bra,panty:x.underwear?null:next.lingerie.panty}};
          }
          surface.fit(next);
          setLayerTarget("Puffer", next.puffer);
          setLayerVisual("Puffer", next.layerStates?.puffer || "worn");
          // v3.106.0：3D 的 Cardigan/Skirt 只画真正的上衫(top)/下裳(bottom)；里衣/内裤交给 lingerie 3D，
          // 否则只穿抹胸/肚兜时也会套一件长袖毛衣；状态也取 top/bottom 各自的，避免内衣半脱把毛衣一起裁了。
          setLayerTarget("Cardigan", next.topOn);
          setLayerVisual("Cardigan", next.topState || "worn");
          setLayerTarget("Skirt", next.bottomOn);
          setLayerVisual("Skirt", next.bottomState || "worn");
          setLayerTarget("Choker", next.choker);
          setLayerTarget("ClawClip", !next.xianxia?.accessory);
          applyLingerie(next.lingerie);
          // v3.105.0：衣层染色 —— 按衣物名里的颜色词（玄青 / 绯红 / 月白…）给该层材质乘色
          paintLayerTint("Puffer", next.tints?.puffer);
          paintLayerTint("Cardigan", next.tints?.cardigan);
          paintLayerTint("Skirt", next.tints?.skirt || (knitNode?"#414765":undefined));
          const fabric=legFabricRef.current;
          wearFeet(ownFeet,footFillMeshes,shoeMeshes,knitCap,next.shoes,fabric.thick&&!next.xianxia?.shoes);
          polish?.(fabric,next.shoes||!!next.xianxia?.shoes,!!next.xianxia?.hosiery||!!fabric.shell);
          toggle("JadeFeetNails",!polish&&fabric.nails&&!next.shoes&&!next.xianxia?.shoes);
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

        const boxers=maleBody ? bindBoxers(THREE,findNode(root,"doll.body")) : undefined;
        const applyWear = () => {
          if (isPink) {
            // 粉色女偶不再用本组件的三档开关：衣层由妆阁 attire.worn 逐槽推导（见 pinkLayersFromAttire）
            applyPinkLayers(layersRef.current);
            return;
          }
          const clothes = layersRef.current;
          const body = findNode(root, "doll.body");
          const head = findNode(root, "doll.head");
          const hair = findNode(root, "doll.hair");
          const vulva = findNode(root, "doll.vulva");
          const layer=maleWardrobeLayers(clothes);
          if(boxers) boxers.visible=layer==="boxers";
          const lower=boxers ? layer==="trousers" : clothes.skirt && !clothes.lowerOpen;
          // 只有长裤需要隐藏整段腿部。贴身短裤沿皮肤法线外扩，保留下面的腿部网格。
          surface.fit({...clothes,skirt:lower});
          applyNudeSkin(!lower || !clothes.cardigan);
          const upper = clothes.puffer || clothes.cardigan;
          const hood = clothes.puffer && clothes.accessory;
          const showBody = !upper || !lower || !clothes.shoes;
          if (body) body.visible = showBody;
          if (head) head.visible = !showBody;
          if (hair) hair.visible = !hood;
          if (vulva) vulva.visible = !lower && !boxers?.visible;
          for (const n of ALL_OUTFIT) {
            const node = findNode(root, n);
            if (!node) continue;
            node.visible = n === "outfit.hood" ? hood : n === "outfit.boots" ? clothes.shoes
              : n === "outfit.legs" ? lower : n === "outfit.kneepads" ? lower && clothes.puffer
              : n === "outfit.belt" ? upper && lower && clothes.puffer
              : ACCESSORY.has(n) ? clothes.puffer : upper;
          }
        };
        if (isPink) {
          applyPinkLayers(layersRef.current);
          // 首帧瞬时对齐，避免裸体入场时衣层先亮一下再淡出
          for (const [node, st] of fadeLayers) {
            st.cur = st.target;
            st.slideCur = st.slideTarget;
            st.slideU.value = cloth?.mesh.parent===node ? 0 : st.slideCur;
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
        else applyWear();

        const iris=root.getObjectByName("Face_(merged)_1") as import("three").SkinnedMesh|undefined;
        const irisCenter=()=>{
          if(!iris?.isSkinnedMesh)return;
          const attr=iris.geometry.attributes.position;
          eyeCenter.set(0,0,0);
          let count=0;
          for(let i=0;i<attr.count;i+=4){
            iris.applyBoneTransform(i,eyeTemp.fromBufferAttribute(attr,i));
            eyeCenter.add(eyeTemp);count++;
          }
          return eyeCenter.divideScalar(count).applyMatrix4(iris.matrixWorld);
        };
        const eyesL=root.getObjectByName("J_Adj_L_FaceEye"),eyesR=root.getObjectByName("J_Adj_R_FaceEye");
        const eyeCenter=new THREE.Vector3(),eyeTemp=new THREE.Vector3();
        const view=bindDollView(THREE,camera,dom,mount,isPink,sideRef.current==="back",()=>!!strikeToolRef.current||lickRef.current,hitFromPointer,
          ()=>[boneFootL,boneFootR].flatMap(b=>b?[b.getWorldPosition(new THREE.Vector3())]:[]),isPink?stroke:undefined);
        const {setYaw,resetView,zoomFoot}=view;
        let framed=false;
        let pairFrame="";
        function frameCompanion(){
          if(stage!=="ward"||!motionRef.current.pairPartner||lastState!=="linked")return;
          const nextFrame=lastMove+":"+poseRef.current+":"+sideRef.current+":"+motionRef.current.viewKey;
          if(pairFrame===nextFrame)return;
          // 听雨楼横向视窗优先显示接触点。只在换动作、转面或按复位后重新取景。
          const tool=contactRef.current.kind==="none"?insertRig:partner;
          const center=tool.localToWorld(new THREE.Vector3(0,0,.06));
          const height=contactRef.current.kind==="foot"?.58:.72;
          const yaw=poseRef.current==="legsUp"?2.47:.61;
          setYaw(yaw+(sideRef.current==="back"?Math.PI:0));
          view.portrait(center,height/Math.min(1,camera.aspect),.58);
          pairFrame=nextFrame;
        }
        let lastState:PartnerState|undefined,lastMove="";
        const report=(state:PartnerState)=>{
          if(disposed||state===lastState)return;
          lastState=state;motionRef.current.onPairState?.(state);
        };
        const reportContact=()=>{
          if(!motionRef.current.pairPartner){lastState=undefined;return}
          const kind=contactRef.current.kind;
          const move=kind+":"+penetrateRef.current.kind;
          if(lastMove!==move){lastState=undefined;lastMove=move}
          if(kind!=="none"){
            if(!isPink&&(!limbBuilt||mount.dataset.contactError)){
              report(mount.dataset.contactError?"failed":"loading");
              return;
            }
            const valid=isPink?partner.visible:contactRig.visible&&(kind==="foot"?realFoot.visible:realHand.visible);
            report(valid?"linked":"aligning");
          }else report((isPink?insertRig.visible:maleOrganGroup.visible&&track.state.active)?"linked":"aligning");
        };

        const resize = () => {
          const w = mount.clientWidth;
          const h = mount.clientHeight;
          if (!w || !h) return;
          // 小窗口保留发丝和金属边缘，放大窗口按总像素限制显存占用。
          const ratio=Math.min(Math.max(1.65,window.devicePixelRatio||1),2.35,Math.max(1,Math.sqrt(3200000/(w*h))));
          if(renderer.getPixelRatio()!==ratio) renderer.setPixelRatio(ratio);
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
          const elapsed=clock.getDelta();
          const {pairPaused,pairHold}=motionRef.current;
          const holding=pairHold&&lastState==="linked"&&(contactRef.current.kind==="none"?track.state.stage==="loop":contactAge>1.32);
          const rawDt=pairPaused||holding||document.hidden?0:elapsed;
          const dt = Math.min(rawDt, 0.05);
          // v3.109.1：真实经过时间（上限 0.5s）。衣层淡入淡出 / 足态缓动用它——旧代码吃的是夹到 0.05s 的 dt，
          // 帧率一低（软件渲染一帧 0.2–0.4s）0.45s 的淡出会拖成 3–8s，进场时就会看到半透明旧衣残影。
          const easeDt = Math.min(rawDt, 0.5);
          if (!onScreen||document.hidden){
            if(motionRef.current.pairPartner&&lastState==="linked")report("aligning");
            return;
          }
          if((pairPaused||holding)&&lastState==="linked"){
            frameCompanion();
            renderer.render(scene,camera);
            return;
          }
          poseTime += dt;
          if(contactRef.current.key!==contactShowKey){contactShowKey=contactRef.current.key;contactAge=0}
          if(contactRef.current.kind!=="none"&&(isPink||limbBuilt))contactAge+=Math.min(.12,easeDt)*tempoRate();
          strokeBeat=strokeMotion(contactAge);
          clasp+=((footStyleRef.current==="clasp"?1:0)-clasp)*(1-Math.exp(-easeDt*8));
          syncWet(easeDt);
          if(portraitRef.current&&!framed){
            const eyes=irisCenter();
            const center=eyes??boneHead?.getWorldPosition(eyeCenter);
            if(center&&center.y>.3){
              center.y+=eyes?-.045:.06;
              view.portrait(center);
              framed=true;
            }
          }else if(!portraitRef.current&&framed){
            resetView();setYaw(sideRef.current==="back"?Math.PI:0);framed=false;
          }
          if (!isPink && actorHair && lastHairTint!==hairTintRef.current){lastHairTint=hairTintRef.current;paintHairTint(lastHairTint)}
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
          mixer.update(dt);
          if (isPink) {
            updateLayerFade(easeDt);
            const knitState = knitNode && fadeLayers.get(knitNode);
            if (knitState) surface.dress(knitState.cur,knitState.cutCur);
            const coatState=coatNode && fadeLayers.get(coatNode);
            if (coatState) surface.outer(coatState.cur,coatState.cutCur);
            updateStrikeMarks(dt, poseTime);
            // v3.106.0：头部染发（按发丝贴图明度重染，切色即刷）
            if (lastHairTint !== hairTintRef.current) {
              lastHairTint = hairTintRef.current;
              paintHairTint(lastHairTint);
            }
            // 命中只处理局部效果，视角由玩家掌控。
            if (impactKeyRef.current !== lastImpactKey) {
              lastImpactKey = impactKeyRef.current;
              const demoKindNow = pulseRef.current.kind;
              const tool = demoKindNow === "whip" ? "whip" : "hand";
              for (const spot of ["buttL","buttR"] as const) {
                spawnStrikeMark(tool,spot,surface.anchor(spot),poseTime,true);
              }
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
            const selected=gestureRef.current;
            const enabled=eyesRef.current&&!rsNow.includes("blindfold")&&track.state.response<=.18;
            const eyes=enabled&&view.looking?irisCenter()??(eyesL&&eyesR?eyesL.getWorldPosition(eyeCenter).lerp(eyesR.getWorldPosition(eyeTemp),.5):undefined):undefined;
            const pointer=view.gaze(easeDt,enabled,eyes);
            const response=attention.frame(easeDt,pointer,enabled,view.revision);
            const gain=selected==="auto"?1:.32;
            // 叠在当前姿态上，低头主要由头骨承担。侧卧和俯身时仍沿人物自己的轴转。
            const amount=gain*(freePoseRef.current==="none"?1:.66);
            poseRot("J_Bip_C_Head",X_AXIS,response.nod*amount*.74);
            poseRot("J_Bip_C_Neck",X_AXIS,response.nod*amount*.26);
            poseRot("J_Bip_C_Head",Y_AXIS,response.turn*amount);
            poseRot("J_Bip_C_Head",Z_AXIS,response.tilt*amount);
            if(mount.dataset.attention!==response.phase)mount.dataset.attention=response.phase;
            exprDriver?.update(dt,poseTime,track.state.response>.18?"climax":selected==="auto"?moodNow:selected,response);
            applyWoundBones();
            root.updateMatrixWorld(true);
            cloth?.update();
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
 const pairedDrive=driveContact(easeDt);
 applyMalePose(poseTime, currentClip, easeDt);
 if(pairedDrive.active){
   const rock=pairedDrive.depth-.025*pairedDrive.amount;
   mMove("pelvis",Z_AXIS,rock*.52);
   mRot("pelvis",X_AXIS,-pairedDrive.amount*5);
   mRot("spine_01",X_AXIS,pairedDrive.amount*3+pairedDrive.tremor);
 }
 applyWoundBones();
 root.updateMatrixWorld(true);
 if(!restraintsRef.current?.includes("suspension")&&(sceneActions||freePoseRef.current!=="none")){
   const bottom=skinFloor();
   if(Number.isFinite(bottom)){
     root.position.y+=((poseRef.current==="legsUp"||freePoseRef.current==="lie_side")?.016:.006)-bottom;
     root.updateMatrixWorld(true);
   }
 }
 updateRestraintGear(poseTime, dt);
}
          // 启动后连续播放，交还控制或切换动作时清空。
          {
            const cm = sceneActions?contactRef.current.kind:"none";
            const organUp=!isPink&&maleOrganGroup.visible;
            if(organUp&&cm!=="none")startLimbAssets();
            if(organUp&&cm==="foot"&&limbBuilt)applyPartnerFeet(motionRef.current.pairPartner?.attire);
            const beat=strokeBeat;
            partner.visible=false;
            if(isPink&&cm==="foot"&&archL&&archR&&toeL&&toeR&&boneFootL&&boneFootR&&!layersRef.current.shoes){
              archL(linkA);archR(linkB);
              const gap=linkA.distanceTo(linkB);
              soleC.subVectors(linkB,linkA);
              linkA.lerp(linkB,.5);
              if(heelL&&heelR){
                heelL(soleA);heelR(soleB);
                linkDir.copy(soleA).lerp(soleB,.5).sub(linkA).normalize();
              }else{
                toeL.getWorldPosition(linkC).lerp(toeR.getWorldPosition(linkB),.5);
                boneFootL.getWorldPosition(linkDir).lerp(boneFootR.getWorldPosition(linkB),.5).sub(linkC).normalize();
              }
              const advance=.084-(.022-.012*clasp)*beat;
              const size=THREE.MathUtils.clamp(gap/.032,.97,1.06);
              // 贴地时用实际脚弓定高度。两端都留出半径，避免把另一端压入地面。
              linkA.y=Math.max(linkA.y,.036*size);
              const low=(.018*size-linkA.y)/(.15-advance),high=(linkA.y-.042*size)/advance;
              const y=Math.min(high,Math.max(low,linkDir.y));
              if(Math.abs(y-linkDir.y)>1e-6){
                linkDir.y=0;
                if(linkDir.lengthSq()<1e-6)linkDir.z=-1;
                linkDir.setLength(Math.sqrt(Math.max(0,1-y*y)));linkDir.y=y;
              }
              partner.visible=gap<.082&&linkDir.lengthSq()>.9;
              orientPartner(linkDir,soleC);
              partner.scale.set(size,size,1);
              partner.position.copy(linkA).addScaledVector(linkDir,-advance);
            }else if(isPink&&cm==="hand"&&ownHand&&first&&last&&tipMiddle&&grip>.55){
              gripCenter(gripPos,linkDir,linkC,palmSide,first.getWorldPosition(linkA),last.getWorldPosition(linkB),ownHand.getWorldPosition(soleC),tipMiddle.getWorldPosition(distal));
              partner.visible=true;
              orientPartner(linkDir,palmSide);
              partner.scale.set(1,1,1.04);
              partner.position.copy(gripPos).addScaledVector(linkDir,-.083+.029*beat);
            }
            contactRig.visible=organUp&&cm!=="none"&&limbBuilt;
            if(contactRig.visible){
              contactRig.position.copy(maleOrganGroup.position);
              contactRig.quaternion.copy(maleOrganGroup.quaternion).multiply(shaftPivot.quaternion);
              realFoot.visible = cm === "foot" && realFoot.children.length > 0;
              realHand.visible = cm === "hand" && realHand.children.length > 0;
              const lenNow = Math.max(0.5, Math.min(1.5, shaftPivot.scale.z || 1));
              const zGrip = (cm === "foot" ? .086 : .068) * lenNow;
              if (cm === "foot") {
                realFoot.position.set(0,.003*beat,zGrip+(.026+.011*clasp)*beat*lenNow);
                realFoot.rotation.x=-.36 * footRoom;
                for(const sign of [1,-1]){
                  const pad=sign===1?cxFootR:cxFootL;
                  pad.rotation.set(.06*beat,(.12-.094*clasp)*sign+.032*beat,sign*(.022*beat-.06*clasp));
                  pad.position.set(sign*((.0132+.0015*clasp)*shaftPivot.scale.x-.020),sign*(.008-.006*clasp)*beat,sign*(.006-.005*clasp)*beat);
                }
              }else{
                realHand.position.set(0,.0015*beat,zGrip+.032*beat*lenNow);
                // 绕握点向上转出前臂，给侧卧抬起的腿留出空间。
                realHand.rotation.set(.035*beat,0,1.20+.088*beat);
                realHand.scale.set(shaftPivot.scale.x,shaftPivot.scale.x,1);
              }
            }
          }
          if(contactRig.visible)touching.update(shaftPivot,.0156*shaftPivot.scale.x,.134*shaftPivot.scale.z);
          else if(partner.visible)touching.update(partner,.0176*partner.scale.x,.15*partner.scale.z);
          else touching.update(null,0,0);
          // 地牢动作与穿戴器具共用表面与方向。只移动内部轴，不移动接触中心。
          {
            const pk = penetrateRef.current.kind;
            const contact=track.state;
            const showIns = isPink && pk!=="none" && contact.active && gearOpen() && !!boneHips && getBonePos(boneHips,vA);
            insertRig.visible=!!showIns && contact.tool;
            const manual=!showIns&&isPink&&surface.parting.value>.015&&gearOpen()&&boneHips&&
              !insertablesRef.current.some(i=>i.where==="front"||i.where==="rear");
            if(manual){
              const rear=lastOpening==="rear";
              boneHips!.getWorldQuaternion(qHips).multiply(hipsBindCorr);
              insertRig.quaternion.copy(qHips).multiply(rear?rearAxis:frontAxis);
              (rear?rearPin:frontPin)?.(insertRig.position,insertRig.quaternion);
              const width=(rear?.0078:.011)*surface.parting.value;
              ports?.set(rear,insertRig,width,true);
              detail?.update(insertRig,{...contact,width,dripAge:-1},rear);
            }else if(!showIns)detail?.hide();
            if(showIns){
              boneHips!.getWorldQuaternion(qHips);
              qHips.multiply(hipsBindCorr);
              if (pk === "anus") {
                analPlug.visible = analBeads.visible = beadLead.visible = false;
                insertRig.quaternion.copy(qHips).multiply(rearAxis);
                if(rearPin) rearPin(vB,insertRig.quaternion);
                else if (analAnchor) analAnchor.getWorldPosition(vB);
                else vB.set(0,-0.043,-0.071).applyQuaternion(qHips).add(vA);
              } else {
                frontProp.visible = false;
                insertRig.quaternion.copy(qHips).multiply(frontAxis);
                if (frontPin) frontPin(vB,insertRig.quaternion);
                else vB.set(0,-0.070,0.056).applyQuaternion(qHips).add(vA);
              }
              insertRig.position.copy(vB);
              // 两膝中点约束深屈髋时的轴向，实际贴合点始终由皮肤三角面提供。
              if(thighGuards.length===2){
                thighGuards[0].knee!.getWorldPosition(endL);
                thighGuards[1].knee!.getWorldPosition(endR);
                endL.lerp(endR,.5).sub(vB).normalize();
                endR.set(0,0,1).applyQuaternion(insertRig.quaternion);
                const flex=Math.max(0,1-Math.abs(endR.dot(endL)));
                if(pk==="anus"){
                  // 骨盆前倾时朝膝间的反向修正，避免轴线跟着臀部向上翘。
                  endL.copy(endR);
                  endL.y+=Math.max(0,-.26-endR.y)*.72;
                  endL.normalize();
                }else endL.multiplyScalar(-.31*flex).add(endR).normalize();
                insertRig.quaternion.premultiply(qProp.setFromUnitVectors(endR,endL));
              }
              const fit=avoidThighs?.(insertRig,contact.radius,.15*contact.length-contact.depth)??1;
              const scale=fit*contact.radius/.017;
              insertRig.scale.set(scale,scale,contact.length);
              insPivot.position.set(0,0,(contact.depth-contact.retreat)/contact.length-.15);
              const alpha=1-THREE.MathUtils.smoothstep(contact.retreat,0,.056);
              for(const obj of insPivot.children){
                const mat=(obj as import("three").Mesh).material as import("three").MeshStandardMaterial;
                mat.transparent=alpha<1;mat.depthWrite=alpha>=1;mat.opacity=alpha;
              }
              const rear=pk==="anus";
              const atSkin=profileRadius(.15-(contact.depth-contact.retreat)/contact.length)*scale;
              const width=Math.max(contact.stage==="recover"||contact.stage==="withdraw"?contact.width*fit:atSkin,(rear?.0078:.011)*surface.parting.value);
              detail?.update(insertRig,width===contact.width?contact:{...contact,width},rear);
              ports?.set(rear,insertRig,width,true);
            }
          }
          reportContact();
          frameCompanion();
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
          whipRig.update(poseTime,camera);
          renderer.render(scene, camera);
        };
        // v3.107.0：默认站立姿态下记一次部位锚点（之后随骨骼跟随姿态/转身）

        tick();

        // v3.105.0：把人物卡上已有的掌印/鞭痕同步成 3D 臀上的淡疤（刷新 / 重进仍在）
        try { syncScars(((attireRef.current as { marks?: Array<{ label?: string; at?: number }> } | null)?.marks) || []); } catch { /* 旧痕显影失败不阻断 */ }
        apiRef.current = { play, applyWear, applyPinkLayers, setYaw, zoomFoot, resetView, clearStrikes, syncScars,lickPit };
        if (!disposed) {
          setNudeReady(Boolean(nudeTex));
          setLoading(false);
        }

        cleanup = () => {
          cancelAnimationFrame(raf);
          ro.disconnect();
          io.disconnect();
          view.dispose();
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
          sckBodyTex?.dispose();
          sckFeetTex?.dispose();
          animeLook?.dispose();
          renderer.dispose();
          dom.remove();
          apiRef.current = null;
          restyle.current=undefined;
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
  }, [gender, retry, showcase, stage,sceneActions,maleBody,cast?.recipeId,cast?.hair,actorName]);

  useEffect(() => {
    apiRef.current?.play(anim);
  }, [anim]);

  useEffect(() => {
    if (gender === "male") apiRef.current?.applyWear();
  }, [wear, layersKey, gender]);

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
  }, [side,viewKey]);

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
      data-m-spread={isFemale ? (mSpread || squat ? "1" : "0") : undefined}
      data-free-pose={isFemale ? activeFreePose : undefined}
      data-foot-shape={isFemale ? activeFootShape : undefined}
      data-strike-tool={isFemale ? (strikeTool || "none") : undefined}
      data-strike-spot={isFemale ? strikeSpotRef.current : undefined}
      data-sfx={sfxOn ? "on" : "off"}
      data-gesture={gesture}
      data-strike-count={isFemale ? strikeCount : undefined}
      data-tweak={isFemale || stage==="dungeon" ? JSON.stringify(activeTweak) : undefined}
      data-hair-tint={isFemale ? (cast?.hair || hairTintRef.current || "base") : (cast?.hair || actorHair || undefined)}
      data-kiss-glow={kissGlow?"on":undefined}
      data-lingerie-bra={isFemale ? (layers.lingerie.bra ? `${layers.lingerie.bra.kind}:${layers.lingerie.bra.visible ? "show" : "hide"}${layers.lingerie.bra.slip ? ":slip" : ""}` : "none") : undefined}
      data-lingerie-panty={isFemale ? (layers.lingerie.panty ? `${layers.lingerie.panty.kind}:${layers.lingerie.panty.visible ? "show" : "hide"}${layers.lingerie.panty.slip ? ":slip" : ""}` : "none") : undefined}
    >
      <div
        className={`at-d3-stage${strikeTool ? " is-striking" : ""}`}
        ref={mountRef}
        title={strikeTool ? "拖动转身 · 点她身上落手（掌/鞭）· 滚轮放大" : "左拖环绕 · 右拖或 Shift 拖动平移 · 滚轮缩放 · 点击整体复位按钮还原视角"}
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
            <div className="at-d3-zoomtip" aria-hidden="true">左拖环绕 · 右拖平移 · 滚轮缩放{isFemale&&followEyes&&allowTouch?" · 按住后轻抚":""}</div>
            <div className="at-d3-viewbtns" style={{flexWrap:"wrap",maxWidth:"94%",pointerEvents:"auto"}} role="group" aria-label="布偶视角">
              {isFemale&&(freeLick||lickMode)&&[1,-1].map(sign=><button type="button" key={sign} className="at-d3-viewbtn" data-lick-pit={sign}
                onClick={()=>apiRef.current?.lickPit(sign)}>{sign>0?"左腋下":"右腋下"}</button>)}
              {isFemale&&<button type="button" className="at-d3-viewbtn" data-doll-view="gaze" aria-pressed={followEyes} onClick={()=>setFollowEyes(v=>!v)} title="经过时短看，轻点或按住片刻再抚摸可触发回应。关闭后保留自然眨眼。">视线跟随 · {followEyes?"开":"关"}</button>}
              {stage!=="dungeon"&&<button type="button" className="at-d3-viewbtn" data-doll-view="lick" aria-pressed={lickMode} onClick={()=>{setStrikeTool(null);setLickMode(v=>!v)}}>👅 {lickMode?"舔舐中":"舔舐"}</button>}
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
                <button key={a.id} type="button" data-doll-action={a.id} title={a.hint} aria-pressed={anim === a.id} className={anim === a.id ? "is-on" : ""} onClick={() => {playActionVoice(gender,anim,a.id);setAnim(a.id);}}>
                  {a.label}
                </button>
              ))}
            </div>
            {isFemale && (
              <div className="bm-seg at-side at-d3-seg" role="group" aria-label="腿袜款式切换" style={{ marginLeft: 8 }}>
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
                <button type="button" data-strike-mode="hand" title="手动落手 · 掌：点她身上（臀/背/腿）即落一掌——红臀累积 + 掌印留疤 + 颤动 + 乳摇" aria-pressed={strikeTool === "hand"} className={strikeTool === "hand" ? "is-on" : ""} onClick={() => {setLickMode(false);setStrikeTool((cur) => (cur === "hand" ? null : "hand"))}}>掌责·手</button>
                <button type="button" data-strike-mode="whip" title="手动落手 · 鞭：点她身上即落一鞭——鞭痕留疤 + 红臀 + 颤动 + 乳摇" aria-pressed={strikeTool === "whip"} className={strikeTool === "whip" ? "is-on" : ""} onClick={() => {setLickMode(false);setStrikeSpot("auto");setStrikeTool((cur) => (cur === "whip" ? null : "whip"));}}>自由鞭打</button>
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
            {externalGesture===undefined && (
              <label className="bm-seg at-side at-d3-seg at-expression">
                <span>表情</span>
                <select aria-label="表情动作" value={gesture} onChange={event=>{
                  const next=event.target.value as DollGesture;
                  playActionVoice(gender,gesture,next);
                  setLocalGesture(next);
                }}>
                  {(["auto","happy","wink","curious","pout","shy","glance"] as const).map(id=>
                    <option key={id} value={id}>{!isFemale && id==="wink"?"偏头":DOLL_GESTURES[id]}</option>)}
                </select>
              </label>
            )}
            <div className="bm-seg at-side at-d3-seg" role="group" aria-label="音效">
              <button type="button" data-sfx-toggle="1" title="本地实录音效" aria-pressed={sfxOn} className={sfxOn ? "is-on" : ""} onClick={toggleSfx}>音效{sfxOn ? "·开" : "·关"}</button>
              {isFemale ? (
                <button type="button" data-sfx-demo="female" disabled={!sfxOn} title="试听女声" onClick={()=>playVoice("female","wink")}>女声</button>
              ) : (
                <button type="button" data-sfx-demo="male" disabled={!sfxOn} title="试听男声" onClick={()=>playVoice("male","greeting")}>男声</button>
              )}
              {voiceButtons.map(({label,mood})=>
                <button type="button" key={mood} data-voice={mood} disabled={!sfxOn}
                  title={`${isFemale?"女声":"男声"} · ${label}`} onClick={()=>playVoice(gender,mood)}>{label}</button>)}
              <button type="button" data-sfx-demo="slap" disabled={!sfxOn} title="试听拍击声（巴掌）" onClick={() => playSlap("hand")}>拍击</button>
            </div>
          </div>
          {isFemale && (
            <div className="bm-seg at-side at-d3-seg" role="group" aria-label="自由姿态" style={{ marginTop: 6, marginLeft: 0 }}>
              <button type="button" data-free-pose="none" aria-pressed={activeFreePose === "none"} className={activeFreePose === "none" ? "is-on" : ""} onClick={() => setLocalFreePose("none")}>默认姿</button>
              {FREE_POSE_OPTIONS.filter((o) => o.gender === "female").map((o) => (
                <button key={o.id} type="button" data-free-pose={o.id} title={FREE_POSES[o.id].hint} aria-pressed={activeFreePose === o.id} className={activeFreePose === o.id ? "is-on" : ""} onClick={() => {playActionVoice(gender,activeFreePose,o.id);setLocalFreePose(o.id);}}>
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
                    if(cast){
                      try{
                        if(h.hex)localStorage.setItem(cast.tintKey,h.hex);
                        else localStorage.removeItem(cast.tintKey);
                        window.dispatchEvent(new Event("yunxi-hair"));
                      }catch{}
                    }else{
                      setLocalHairTint(h.hex);
                      writeHairTintPref(h.hex);
                    }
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
          {isFemale && !fitting && <p className="at-d3-linked-note">穿搭随人物卡保存。</p>}
        </>
      )}
    </div>
  );
}
