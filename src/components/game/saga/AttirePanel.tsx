"use client";
/**
 * 衣装 · 纸娃娃面板（v3.45.0 P3 → v3.47.0 衣柜换装 + LLM 结算）
 *
 * 斯瑞：「装备界面像网游纸娃娃」「可以逐件扒她的装备衣服」「点衣服塞入肛塞」。
 * 人形复用互动坞同款开源人体模特数据（body-model-data.ts，react-native-body-highlighter），
 * 按衣装层级分层渲染：外层脱了才看得见里层，全脱才是肤色；
 * v3.47.0：衣柜库（多款常服/礼服/劲装/寝衣/甲胄/兵刃）可换装；攒一批操作后点「结算」→ 一次 LLM 结算
 * （主角自己也有心声与身体反应：会害羞、会觉得不知廉耻……）。
 */
import { formatCalendarDay } from "@/core/game/world-clock";
import { wearableTools, type WardrobeTool, type ToolSlot } from "@/core/game/wardrobe-tools";
import { insertionBlock } from "@/core/game/doll-equipment";
import { useCallback, useEffect, useRef, useState } from "react";
import { BODY_MODELS } from "./body-model-data";
import { ATTIRE_POSE_LABEL, ATTIRE_RESTRAINT_LABEL, attireExposureOf, type AttirePose, type AttireRestraint, type AttireState } from "@/core/game/attire";
import { FULLBODY_ACTIONS, FULLBODY_GROUP_LABEL, applyFullbody, type FullbodyGroup } from "@/core/game/fullbody";
import { optimisticAttire, suggestFullbody } from "@/core/game/attire-live";
import { addAttireMark } from "@/core/game/mark-heal";
import { EXPLICIT_LEVELS, EXPLICIT_LEVEL_LABEL, OUTFIT_STYLES, OUTFIT_STYLE_LABEL, type ExplicitLevel, type OutfitStyle } from "@/core/game/outfit-shot";
import { ATTACK_METHODS, BODY_PARTS, normalizeCustomMethods, type AttackMethod } from "@/core/game/body-attack";
import { garmentPaths } from "@/core/game/attire-visual";
import {actualItems} from "@/core/game/wear-memory";
import {fittedLook,fittingAttire,type FashionStates,type Fitting} from "@/core/game/yunxi-fittings";
import {useRoster3D} from "./YunxiCast";
import {canRehearse} from "@/core/game/yunxi";
import {YunxiWardrobe} from "./YunxiWardrobe";
import { wardrobeLookName } from "@/core/game/wardrobe-look";
import { garmentMatch, isWorkshopId } from "@/core/game/wardrobe-physical";
import type { GameItem } from "@/core/game/types";
import { useWorkshopWardrobe } from "./useWorkshopWardrobe";
import { WardrobeLooks } from "./WardrobeLooks";
import { impactMark, useDollMarks, type Impact } from "./use-doll-marks";
import { Doll3D } from "./Doll3D";
import { LimbFigure } from "./LimbFigure";
import { RelationDesk } from "./RelationDesk";
import { AttireStatusBar } from "./AttireStatusBar";
import { ImageLightbox, type LightboxPayload } from "./ImageLightbox";
import { ScenePlayBar } from "./ScenePlayBar";
import fittingRoom from "./PersonalActions.module.css";
import {PersonalActions,type PersonalView} from "./PersonalActions";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import type { RelationView } from "@/core/game/relation-state";
import { sceneKindLabel } from "@/core/game/relation-scene";

type SlotId = "armor" | "outer" | "top" | "bottom" | "intimate" | "underwear" | "hosiery" | "shoes" | "accessory" | "held";
type StateV = "worn" | "loose" | "half" | "off";

interface Worn { slot: SlotId; name: string; state: StateV; itemId?:string }
interface Insert { name: string; where: "rear" | "front" | "mouth"; at: number }
interface Attire {
  memory?:AttireState["memory"];
  toolNames?:AttireState["toolNames"];
  offIds?:AttireState["offIds"];
  worn: Partial<Record<SlotId, Worn>>;
  off: Partial<Record<SlotId, string>>;
  insertables: Insert[];
  /** v3.48.0：全身姿态 / 束缚 / 痕迹（与衣装同一份，存在人物卡上） */
  pose?: AttirePose;
  restraints?: AttireRestraint[];
  marks?: Array<{ label: string; at: number }>;
  /** v3.54.0：攻击模式落下的伤 */
  wounds?: Array<{ id: string; part: string; partLabel: string; method: string; kind: "cripple" | "sever" | "break" | "pierce" | "other"; at: number }>;
}
interface WardrobeItem { id: string; name: string; slot: SlotId; kind: string; note: string; custom?: boolean }
interface Exposure { naked: boolean; topFree: boolean; bottomFree: boolean; offCount: number; looseCount: number }
/** v3.48.0：衣橱 · 藏衣阁里的一件（服务端 buildWardrobeView 的条目） */
interface ClosetItem {
  id: string; name: string; slot: SlotId; slotLabel: string; kind: string; kindLabel: string;
  rarity: string; rarityLabel: string; note: string; lore?: string; owned: boolean; source: string; sourceNote?: string;
  worn: boolean; everWorn: boolean;
  custom?: boolean; imageVersion?: number; imageUrl?: string;
  physical?:GameItem;
}
interface SetStatus {
  id: string; name: string; title: string; line: string;
  items: Array<{ name: string; owned: boolean }>; owned: number; total: number; complete: boolean;
}
interface Collection {
  total: number; ownedCount: number; wornCount: number; everWornCount: number; pct: number;
  rarity: Record<string, { total: number; owned: number }>;
  items: ClosetItem[];
  sets?: SetStatus[];
  summaryLine: string;
}

interface Reaction { npcSay: string; npcBody: string; mood: string; scene?: string; beats?: string[]; cause?: string; effect?: string; more?: boolean }
interface HistEntry {
  id: string; at: number; kind: "settle" | "now" | "act" | "chat"; title: string; reaction: Reaction;
  prompt?: string; outcome?: string; exported?: boolean;
}

const SLOT_DEFS: Array<{ id: SlotId; label: string }> = [
  { id: "armor", label: "甲胄" },
  { id: "outer", label: "外袍" },
  { id: "top", label: "上衫" },
  { id: "bottom", label: "下裳" },
  { id: "intimate", label: "里衣" },
  { id: "underwear", label: "内裤" },
  { id: "hosiery", label: "腿袜" },
  { id: "shoes", label: "鞋袜" },
  { id: "accessory", label: "配饰" },
  { id: "held", label: "手持" },
];

const STATE_LABEL: Record<StateV, string> = { worn: "穿着", loose: "松了松", half: "半褪", off: "已脱" };
/** v3.71.0：包围在人物两侧的槽位分组（仍是同一份 SLOT_DEFS，只决定摆在哪边） */
const RAIL_TOP: SlotId[] = ["armor", "outer", "top", "intimate", "accessory"];
const RAIL_BOTTOM: SlotId[] = ["bottom", "underwear", "hosiery", "shoes", "held"];
/** v3.104.0：一键全脱 / 重穿可按组执行（全脱全穿分开做，不再只能一身全切） */
type QuickGroup = "all" | "outer" | "top" | "bottom" | "shoes" | "acc";
const QUICK_GROUPS: Array<{ id: QuickGroup; label: string }> = [
  { id: "all", label: "全身" },
  { id: "outer", label: "外披" },
  { id: "top", label: "上装" },
  { id: "bottom", label: "下装" },
  { id: "shoes", label: "袜鞋" },
  { id: "acc", label: "配饰" },
];
const QUICK_GROUP_SLOTS: Record<Exclude<QuickGroup, "all">, { strip: SlotId[]; dress: SlotId[] }> = {
  outer: { strip: ["armor", "outer"], dress: ["armor", "outer"] },
  top: { strip: ["top", "intimate"], dress: ["top", "intimate"] },
  bottom: { strip: ["bottom", "underwear"], dress: ["bottom", "underwear"] },
  shoes: { strip: ["hosiery", "shoes"], dress: ["hosiery", "shoes"] },
  acc: { strip: ["accessory", "held"], dress: ["accessory"] },
};
type ConsoleTab = "wardrobe" | "look" | "body" | "log";
const CARE_TABS: Array<{ g: FullbodyGroup; label: string }> = [
  { g: "deed", label: "调教" },
  { g: "pose", label: "姿态" },
  { g: "bind", label: "束缚" },
];
const CONSOLE_TABS: Array<{ id: ConsoleTab; label: string }> = [
  { id: "wardrobe", label: "衣袍" },
  { id: "look", label: "画像" },
  { id: "body", label: "体内" },
    { id: "log", label: "推演" },
];
const WHERE_LABEL: Record<Insert["where"], string> = { rear: "后穴", front: "前穴", mouth: "口中" };
const KIND_LABEL: Record<string, string> = {
  cloth: "常服", formal: "礼服", martial: "劲装", nightwear: "寝衣", armor: "甲胄",
  underwear: "里衣亵裤", hosiery: "袜", shoes: "鞋靴", accessory: "配饰", weapon: "兵刃",
};

/** 肌肉 slug → 覆盖链（外→里）。链上第一条还有衣服的槽位决定这块皮肤的颜色；全脱=肤色 */
const SLUG_CHAIN: Record<string, SlotId[]> = {
  hair: [], head: [],
  neck: ["accessory"],
  trapezius: ["outer"], deltoids: ["outer", "top"], chest: ["outer", "top", "intimate"],
  biceps: ["outer", "top"], triceps: ["outer", "top"], forearm: ["outer", "top"], hands: ["outer"],
  obliques: ["outer", "bottom"], abs: ["outer", "top", "intimate"],
  adductors: ["outer", "bottom", "underwear"], quadriceps: ["outer", "bottom"], knees: ["outer", "bottom"],
  tibialis: ["outer", "bottom", "hosiery"], calves: ["outer", "bottom", "hosiery"], ankles: ["outer", "bottom", "hosiery"],
  feet: ["outer", "bottom", "shoes"], gluteal: ["outer", "bottom", "underwear"],
  "upper-back": ["outer", "top"], "lower-back": ["outer", "bottom"], hamstring: ["outer", "bottom"],
};

/** 点这块分区时选中哪个槽位 */
const SLUG_PRIMARY: Partial<Record<string, SlotId>> = {
  neck: "accessory", trapezius: "outer", deltoids: "outer", chest: "top", biceps: "outer",
  triceps: "outer", forearm: "outer", hands: "held", obliques: "bottom", abs: "intimate",
  adductors: "underwear", quadriceps: "bottom", knees: "bottom", tibialis: "hosiery",
  calves: "hosiery", ankles: "hosiery", feet: "shoes", gluteal: "underwear",
  "upper-back": "top", "lower-back": "bottom", hamstring: "bottom",
};

/** 一块分区当前的视觉态：worn/loose/half 或 skin（露出皮肤）。甲胄是最外层（v3.47.0） */
function zoneVisual(slug: string, worn: Partial<Record<SlotId, Worn>>): "worn" | "loose" | "half" | "skin" {
  const chain = SLUG_CHAIN[slug];
  if (!chain || chain.length === 0) return "skin";
  const armor = worn["armor"];
  if (armor) {
    if (armor.state !== "off") return armor.state;
  }
  for (const slot of chain) {
    const w = worn[slot];
    if (w) return w.state === "off" ? "skin" : w.state;
  }
  return "skin";
}

export function AttirePanel({
  sessionId,
  sagaId,
  targetName,
  gender = "female",
  isSelf,
  onAct,
  onClose,
}: {
  sessionId: string;
  sagaId: string;
  targetName: string;
  gender?: "female" | "male";
  isSelf: boolean;
  /** v3.83：把待消费事件或换装确定态直接交回正文入口推演（返回 false 表示当前被拦住） */
  onAct?: (text: string) => void | boolean | Promise<boolean>;
  onClose: () => void;
}) {
  const workshop=useWorkshopWardrobe(sessionId,isSelf);
  const roster=useRoster3D();
  const [data, setData] = useState<{
    attire: Attire;
    battleFashion?:unknown;
    personal?:PersonalView;
    permission?: "look" | "adjust" | "full";
    permissionLabel?: string;
    lookOnly?: boolean;
    /** v3.59.0：她此刻的意愿——抗拒 / 半推半就 / 主动（情分 × 本性 × 场合） */
    willingness?: {
      level: "resist" | "hesitant" | "eager";
      label: string;
      value: number;
      reason: string;
      line: string;
  allowPrivate?: boolean;
  restrained?: boolean;
  occasion?: string;
  firstMeet?: boolean;
};
    gag?: { level: string; talk: string; chatBlocked: string | null };
    tools:WardrobeTool[];
    wearable?: Array<{ name: string; category: string; quantity: number }>;
    wardrobe?: WardrobeItem[];
    garmentImages?: Record<string, string>;
    autoOutfitImage?: boolean;
    exposure?: Exposure;
    collection?: Collection | null;
    /** v3.82：世界内前提（与正文同一判定） */
    near?: boolean;
    presenceReason?: string;
    preconditions?: {
      attack?: { allowed: boolean; code?: string; reason: string };
      train?: { allowed: boolean; code?: string; reason: string };
      attire?: { allowed: boolean; code?: string; reason: string };
    };
  } | null>(null);
  const [reaction, setReaction] = useState<{ npcSay: string; npcBody: string; mood: string; scene?: string } | null>(null);
  /** v3.74.0：她此刻的关系状态（好感/信任/情动/畏惧、说服或囚禁、下一步、外界压力） */
  const [relView, setRelView] = useState<RelationView | null>(null);
  /** v3.74.0：最近一次衣装/调教/结算的当场回应，直接落进右下角的对话流 */
  const [liveLine, setLiveLine] = useState<{ id: string; text: string } | null>(null);
  const [isSettled, setIsSettled] = useState(false);
  /** v3.48.0：反应卡是哪一种 —— settle 结算 / now 全身玩法当场 / 空 单笔衣装操作 */
  const [reactTag, setReactTag] = useState<"" | "settle" | "now">("");
  const [err, setErr] = useState("");
  const [sel, setSel] = useState<SlotId>("outer");
  const [viewKey,changeView]=useState(0);
  const [side, setSide] = useState<"front" | "back">("front");
  const [insName, setInsName] = useState("");
  const [insWhere, setInsWhere] = useState<Insert["where"]>("rear");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  /** v3.47.0：这一批操作攒下的改动，点「结算」一次性交给 LLM 推演 */
  const [pending, setPending] = useState<string[]>([]);
  /** v3.48.0：衣橱图鉴折叠态 / 画像与外化描述 / 全身玩法 */
  const [showCloset, setShowCloset] = useState(false);
  /** v3.54.0：衣装面板做大 —— 主界面 / 衣柜（房间）；攻击模式 */
  const [room, setRoom] = useState<"main" | "wardrobe">("main");
  /** v3.72.0：平面纸娃娃 / 3D 布偶（CC0 合成模型） */
  const [dollMode, setDollMode] = useState(false);
  const [targetArousal, setTargetArousal] = useState(0);
  const [quickBusy, setQuickBusy] = useState(false);
  const [preview,setPreview]=useState<Fitting>();
  const [fashion,setFashion]=useState<FashionStates>();
  const [hint,setHint]=useState("");
  function tryOn(next?:Fitting) {
    setHint("");
    setFashion(undefined);
    setPreview(next);
  }
  useEffect(()=>tryOn(),[sessionId,targetName,gender,room,dollMode]);
  function changeFashion(slots:SlotId[],state:StateV) {
    if (!preview) return;
    if (!fashion) {setHint("先换为时装，再脱穿。");return;}
    setFashion(prev=>{
      const result={...prev};
      for (const slot of slots) if (preview.pieces[slot]) result[slot]=state;
      return result;
    });
  }

  /** v3.76.0：默认先看无衣肢体结构图（六张独立 PNG 拼成素体）；布偶 3D 与旧平面 SVG 都还在。 */
  const [limbMode, setLimbMode] = useState(true);
  const toggleDollMode = useCallback((on: boolean) => {
    setDollMode(on);
    setLimbMode(!on);
    try { localStorage.setItem("storyloom_attire_doll3d", on ? "1" : "0"); } catch { /* 无存储 */ }
  }, []);
  useEffect(() => {
    try {
    if (localStorage.getItem("storyloom_attire_doll3d") === "1") { setDollMode(true); setLimbMode(false); }
    } catch { /* 无存储 */ }
  }, []);
  const [roomQuery,searchRoom]=useState("");
  const [ownedOnly,filterOwned]=useState(false);
  useEffect(()=>{searchRoom("");filterOwned(false);setRoomTab("全部")},[targetName,sessionId]);
  const [roomTab, setRoomTab] = useState("全部");
  const [atkWay, setAtkWay] = useState(false);
  const [atkPart, setAtkPart] = useState("leftHand");
  const [atkMethod, setAtkMethod] = useState("cripple");
  const [customMethods, setCustomMethods] = useState<AttackMethod[]>([]);
  const [atkCustomLabel, setAtkCustomLabel] = useState("");
  const [atkBusy, setAtkBusy] = useState(false);
  const [atkWound, setAtkWound] = useState<{ partLabel: string; method: string; kind: string } | null>(null);
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem("storyloom_attack_methods") || "[]");
      setCustomMethods(normalizeCustomMethods(raw));
    } catch { /* 本地手法读不到就算了 */ }
  }, []);
  const [shot, setShot] = useState<{ busy: boolean; url?: string; look?: string; err?: string; key?: string }>({ busy: false });
  const [lightbox, setLightbox] = useState<LightboxPayload | null>(null);
  const [commitNote, setCommitNote] = useState("");
  const [commitBusy, setCommitBusy] = useState(false);
  /** 2026-12-24：衣服与换装立绘自动绘制开关（默认关，与设置页 AppSettings.autoOutfitImage 同步） */
  const [autoOutfitImage, setAutoOutfitImage] = useState(false);
  const autoOutfitRef = useRef(false);
  const autoShotTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 2026-12-24：新增自定义衣服 + 单件衣服绘图 */
  const [addGarmentOpen, setAddGarmentOpen] = useState(false);
  const [newGarmentName, setNewGarmentName] = useState("");
  const [newGarmentKind, setNewGarmentKind] = useState("cloth");
  const [newGarmentNote, setNewGarmentNote] = useState("");
  const [newGarmentAutoDraw, setNewGarmentAutoDraw] = useState(false);
  const [addingGarment, setAddingGarment] = useState(false);
  const [garmentBusy, setGarmentBusy] = useState<string | null>(null);
  const [garmentImgs, setGarmentImgs] = useState<Record<string, string>>({});
  /** v3.49.0：外化描述露骨度 —— 含蓄 / 撩人 / 直白（只管文字观感，不改生图） */
  const [level, setLevel] = useState<ExplicitLevel>("soft");
  const levelRef = useRef<ExplicitLevel>("soft");
  /** v3.55.0 · 画风（古风立绘 / 写实真人） */
  const [shotStyle, setShotStyle] = useState<OutfitStyle>("art");
  const shotStyleRef = useRef<OutfitStyle>("art");
  useEffect(() => {
    try {
      const sv = localStorage.getItem("storyloom_shot_style");
      if (sv === "real" || sv === "art") { setShotStyle(sv); shotStyleRef.current = sv; }
    } catch { /* 无存储 */ }
  }, []);
  const [fbBusy, setFbBusy] = useState<string | null>(null);
  const [fbText, setFbText] = useState("");
  /** v3.48.1：正在做什么（换装中/结算中/推演中…）——不让慢请求静默吞操作 */
  const [busyLabel, setBusyLabel] = useState("");
  /** v3.48.1 / v3.82：当场回放 —— 反应由世界事件层记住，刷新后从 /api/game/world/attire 的 panelEvents 恢复。 */
  const [history, setHistory] = useState<HistEntry[]>([]);
  /** v3.71.0：中央「调教」坞可收起；右栏四签（衣袍 / 画像 / 体内 / 回放） */
  const [careOpen, setCareOpen] = useState(false);
  const [careTab, setCareTab] = useState<FullbodyGroup>("deed");
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>("wardrobe");
  const reactRef = useRef<HTMLDivElement | null>(null);

  const aliveRef=useRef(true);
  useEffect(()=>{aliveRef.current=true;return ()=>{aliveRef.current=false;};},[]);
  const latestAttire=useRef(data?.attire);
  latestAttire.current=data?.attire;
  /** v3.74.0：把这一场她的原话放进右下角对话流；没有话就不占地方。 */
  const rememberLine = useCallback((r?: { npcSay?: string; npcBody?: string } | null) => {
    const line = [r?.npcSay, r?.npcBody].filter((x) => typeof x === "string" && x.trim()).join(" ");
    if (!line) return;
    setLiveLine({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text: line });
  }, []);

  /** v3.48.1 · 画像状态（不触发付费生图）：刷新后能直接恢复已画好的那张；衣装一动 key 变了，旧图就不再显示 */
  const refreshShot = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/attire/shot?sessionId=${encodeURIComponent(sessionId)}&with=${encodeURIComponent(targetName)}&level=${levelRef.current}&style=${shotStyleRef.current}`).then((res) => res.json());
      if (!r?.ok) return;
      setShot((prev) => (prev.busy ? prev : { busy: false, look: r.look, key: r.key, ...(r.url ? { url: r.url } : {}) }));
    } catch { /* 状态查询失败不打扰 */ }
  }, [sessionId, targetName]);

  /** v3.82：面板不再有自己的记忆——当场显示靠即时状态，刷新后由 GET 从世界事件层恢复。 */
  const pushHistory = useCallback((kind: HistEntry["kind"], title: string, r: Reaction, extra?: { prompt?: string; outcome?: string }) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setHistory((prev) => {
      const next = [...prev, { id, at: Date.now(), kind, title, reaction: r, ...(extra?.prompt ? { prompt: extra.prompt } : {}), ...(extra?.outcome ? { outcome: extra.outcome } : {}) }].slice(-20);
      return next;
    });
    return id;
  }, []);

  /** v3.109.2：衣柜卡片上的「此刻穿着 / 已上身」跟着 attire 走 —— 换上一件立刻亮起，脱下的立刻熄灭 */
  const syncCollectionWorn = useCallback((col: Collection | null | undefined, attire: { worn?: Partial<Record<SlotId, Worn>> } | null | undefined): Collection | null | undefined => {
    if (!col || !attire) return col;
    const w = attire.worn || {};
    return {
      ...col,
      items: (col.items || []).map((it) => {
        const on = w[it.slot]?.name === it.name && !isWorkshopId(w[it.slot]?.itemId);
        return on === it.worn && (!on || it.everWorn) ? it : { ...it, worn: on, everWorn: it.everWorn || on };
      }),
    };
  }, []);

  /** v3.71.0：手里的动作先落到眼前。本地写 attire + 重算遮挡；服务端回包再覆盖成权威值。 */
  const applyAttireLocal = useCallback((next: AttireState | Attire | null) => {
    if (!next) return;
    setData((prev) => (prev ? {
      ...prev,
      attire: next as unknown as Attire,
      exposure: attireExposureOf(next as AttireState) as Exposure,
      collection: syncCollectionWorn(prev.collection, next as unknown as { worn?: Partial<Record<SlotId, Worn>> }) ?? prev.collection,
    } : prev));
  }, [syncCollectionWorn]);

  const batchChanging=useRef(false);
  const mergeAuthority = useCallback((res: {
    target?: { attire?: Attire };
    tools?:WardrobeTool[];
    willingness?: NonNullable<NonNullable<typeof data>["willingness"]>;
    gag?: NonNullable<NonNullable<typeof data>["gag"]>;
  }) => {
    setData((prev) => {
      if (!prev) return prev;
      const nextAttire = res.target?.attire;
      return {
        ...prev,
        ...(nextAttire ? {
          attire: nextAttire,
          exposure: attireExposureOf(nextAttire as unknown as AttireState) as Exposure,
          collection: syncCollectionWorn(prev.collection, nextAttire) ?? prev.collection,
        } : {}),
        ...(res.tools ? {tools:res.tools} : {}),
        ...(res.willingness ? { willingness: res.willingness } : {}),
        ...(res.gag ? { gag: res.gag } : {}),
      };
    });
    if (!batchChanging.current) notifyLedgerChanged("attire");
  }, [syncCollectionWorn]);

  const saveImpact=useDollMarks(sessionId,targetName,setErr);
  const handleDollImpact = useCallback((tool:"hand"|"whip",info?:Impact)=>{
    const entry=impactMark(tool,info);
    const now=Date.now();
    setData(prev=>prev ? {...prev,attire:addAttireMark(prev.attire,entry,now).attire} : prev);
    saveImpact(entry);
  },[saveImpact]);

  /** v3.74.0：她此刻的关系台（读不到不影响衣装，关系台自己显示加载/重试态）。 */
  const loadRelation = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/relation?sessionId=${encodeURIComponent(sessionId)}&with=${encodeURIComponent(targetName)}`).then((res) => res.json());
      if (r?.ok && r.view) setRelView(r.view as RelationView);
    } catch { /* 关系台读不到时保持空态，不打断衣装 */ }
  }, [sessionId, targetName]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/game/world/attire?sessionId=${encodeURIComponent(sessionId)}&with=${encodeURIComponent(targetName)}`).then((r) => r.json());
      if (!res?.ok) { setErr(res?.error || "读不到衣装。"); return; }
      if (Number.isFinite(Number(res.target?.arousal))) {
        setTargetArousal(Math.max(0, Math.min(100, Math.round(Number(res.target.arousal)))));
      }
      setData({
        attire: res.target?.attire || { worn: {}, off: {}, insertables: [] },
        battleFashion:res.target?.battleFashion,
        personal:res.personal,
        permission: res.permission,
        permissionLabel: res.permissionLabel,
        lookOnly: res.lookOnly,
        willingness: res.willingness,
        gag: res.gag,
        tools: res.tools || [],
        wearable: res.wearable || [],
        wardrobe: res.wardrobe || [],
        garmentImages: res.garmentImages || {},
        autoOutfitImage: res.autoOutfitImage === true,
        exposure: res.exposure,
        collection: res.collection || null,
        near: res.near !== false,
        presenceReason: res.presenceReason || "",
        ...(res.preconditions ? { preconditions: res.preconditions } : {}),
      });
      // v3.82：历史从世界事件层恢复（数据库），刷新不丢；不需要玩家手点「记忆」。
      try {
        const evs = Array.isArray(res.panelEvents) ? res.panelEvents : [];
        setHistory(evs.map((e: any): HistEntry => {
          const act = String(e.action || "panel");
          const kind: HistEntry["kind"] = act === "attack" ? "act" : act === "attire" ? "settle" : "now";
          return {
            id: String(e.id || `${e.at || Date.now()}`), at: Number(e.at) || Date.now(), kind,
            title: `${act}${e.outcome ? ` · ${e.outcome}` : ""}`,
            reaction: e.reaction || { npcSay: "", npcBody: "", mood: "" },
            prompt: String(e.line || ""), outcome: String(e.line || ""),
            exported: e.consumed === true,
          };
        }).slice(-20));
      } catch { setHistory([]); }
      setErr("");
      const nextAuto = res.autoOutfitImage === true;
      setAutoOutfitImage(nextAuto);
      setNewGarmentAutoDraw(nextAuto);
      autoOutfitRef.current = nextAuto;
      if (res.garmentImages && typeof res.garmentImages === "object") {
        setGarmentImgs(res.garmentImages as Record<string, string>);
      }
    } catch { setErr("网络不稳。"); }
  }, [sessionId, targetName]);

  useEffect(() => {
    setData(null); setErr(""); setSel("outer"); setInsName(""); setMsg(""); setPending([]); setReaction(null); setIsSettled(false); setReactTag("");
    setRelView(null); setLiveLine(null);
    setShowCloset(false); setShot({ busy: false }); setFbBusy(null); setFbText(""); setBusyLabel("");
    setCareTab("deed"); setConsoleTab("wardrobe");
    setAddGarmentOpen(false); setNewGarmentName(""); setNewGarmentNote(""); setGarmentBusy(null);
    try { setCareOpen(localStorage.getItem("storyloom_care_open") === "1"); } catch { setCareOpen(false); }
    setHistory([]);
    void load();
    void loadRelation();
    return () => {
      if (autoShotTimerRef.current) {
        clearTimeout(autoShotTimerRef.current);
        autoShotTimerRef.current = null;
      }
    };
  }, [load, loadRelation, sessionId, targetName]);

  // 只在画像页查询已画好的图，换装连点期间不竞争请求。
  useEffect(()=>{
    if (consoleTab!=="look" || busy || quickBusy || fbBusy || atkBusy) return;
    const timer=setTimeout(()=>void refreshShot(),80);
    return ()=>clearTimeout(timer);
  },[consoleTab,busy,quickBusy,fbBusy,atkBusy,refreshShot]);

  /** 新反应来了：只在气泡被挤出视野时才滚动，平时安静地出现在人物下方。 */
  useEffect(() => {
    if (!reaction || !reactRef.current) return;
    const t = setTimeout(() => {
      const el = reactRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 80);
    return () => clearTimeout(t);
  }, [reaction]);

  async function act(payload: Record<string, unknown>): Promise<boolean> {
    if (preview && ["wear","remove","state","cloud_set","use_look","wash_piece","wet","insert","restraint","pullout"].includes(String(payload.action))) {
      setHint("请先回实穿。");
      return false;
    }
    if (busy || !!fbBusy || atkBusy || workshop.busy) { setMsg("稍等。"); return false; }
    if (isSelf && isWorkshopId(String(payload.itemId)) && (payload.action==="wear" || payload.action==="remove")) {
      setErr(""); setMsg("");
      const ok=await workshop.change(String(payload.itemId),payload.action==="wear");
      await load();
      if (ok) setMsg(payload.action==="wear"?"工坊装备已换上。":"工坊装备已收起。");
      return ok;
    }
    const actWord = payload.action === "wear" ? "换装中…" : payload.action === "remove" ? "脱下中…" : payload.action === "state" ? "整理中…" : payload.action === "insert" ? "塞入中…" : payload.action === "pullout" ? "取出中…" : "换装中…";
    const before=(latestAttire.current??null) as AttireState|null;
    const optimistic = before
      ? optimisticAttire(before, {
        action: String(payload.action || ""),
        slot: payload.slot != null ? String(payload.slot) : void 0,
        name: payload.name != null ? String(payload.name) : void 0,
        state: payload.state != null ? String(payload.state) : void 0,
        where: payload.where != null ? String(payload.where) : void 0,
      })
      : null;
    if (optimistic) applyAttireLocal(optimistic);
    setBusy(true); setBusyLabel(actWord); setMsg(""); setErr("");
    try {
      const res = await fetch("/api/game/world/attire", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, with: targetName, ...payload }),
      }).then((r) => r.json());
      if (!res?.ok) {
        if (optimistic) applyAttireLocal(before);
        setErr(res?.error || "操作失败。");
        return false;
      }
      if (res.refused) {
        // v3.59.0：她不肯——不是系统报错，是她这个人当面回绝；不改动、不进待结算，只把她的反应摆出来
        if (optimistic) applyAttireLocal(before);
        mergeAuthority(res);
        setMsg(String(res.note || "她没肯。"));
        if (res.reaction) { setReaction(res.reaction); rememberLine(res.reaction); pushHistory("act", String(res.note || "她没肯"), res.reaction, { prompt: `你伸手动她的衣装：${String(payload.action || "")} ${String(payload.slot || "")}`.trim(), outcome: String(res.note || "她没肯。") }); }
        return false;
      }
      setMsg(res.change || "");
      if(payload.action==="battle_fashion"){tryOn();await load();setMsg(payload.look?"时装已穿戴。":"已卸下时装。");return true;}
      if (res.change && payload.action!=="save_look" && payload.action!=="forget_look") { setPending((p) => [...p, String(res.change)].slice(-20)); setIsSettled(false); setReactTag(""); }
      if (res.reaction) pushHistory("act", String(res.change || actWord), res.reaction, { prompt: `你伸手动她的衣装：${String(payload.action || "")} ${String(payload.slot || "")}`.trim(), outcome: String(res.change || actWord) });
      if (res.target?.attire) latestAttire.current=res.target.attire;
      mergeAuthority(res);
      if (["cloud_set","wash_piece","wet","use_look"].includes(String(payload.action))) await load();
      const changedCraft=isWorkshopId(before?.worn[String(payload.slot) as SlotId]?.itemId);
      if (workshop.gear.length && (changedCraft || payload.action==="cloud_set" || payload.action==="use_look")) await workshop.refresh();
      if (res.relation) setRelView(res.relation);
      if (res.gag && res.gag.level !== "none") {
        setErr(res.gag.talk || "");
      }
      // 换装/脱穿后：若「自动绘制」开启，防抖 1.5s 触发全身立绘（命中缓存零成本，失败静默不打扰换装）
      const actType = String(payload.action || "");
      const allowAuto = res.autoOutfitImage === true && autoOutfitRef.current;
      if (allowAuto && (actType === "wear" || actType === "remove" || actType === "state")) {
        if (autoShotTimerRef.current) clearTimeout(autoShotTimerRef.current);
        autoShotTimerRef.current = setTimeout(() => {
          if (autoOutfitRef.current) void drawShotSilent();
        }, 1500);
      }
      return true;
    } catch {
      if (optimistic) applyAttireLocal(before);
      setErr("网络不稳，操作失败。");
      return false;
    }
    finally { if (aliveRef.current) { setBusy(false); setBusyLabel(""); } }
  }

  /** v3.47.0：把这一批操作（脱光再结算 / 只脱内裤就结算）交给 LLM 做一次综合结算 */
  async function settle() {
    if (busy || pending.length === 0 || !!fbBusy || atkBusy || shot.busy) return;
    const batch = pending.length;
    setBusy(true); setBusyLabel("结算中…"); setMsg(""); setErr("");
    try {
      const res = await fetch("/api/game/world/attire", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, with: targetName, action: "settle", changes: pending }),
      }).then((r) => r.json());
      if (!res?.ok) { setErr(res?.error || "结算失败。"); return; }
      const r = res.settlement?.reaction || res.reaction;
    if (r) { setReaction(r); rememberLine(r); setIsSettled(true); setReactTag("settle"); pushHistory("settle", `结算 · ${batch} 笔改动`, r, { prompt: `你让她把这一场落定：${pending.join("、") || "此刻这一身"}`, outcome: "这一场攒下的改动全部落定，她整场回应的样子留在回放里。" }); }
      setPending([]);
      setMsg(res.settlement?.exposed?.naked ? "结算完成 · 此刻衣不蔽体" : "结算完成");
      await load();
    } catch { setErr("网络不稳，结算失败。"); }
    finally { if (aliveRef.current) { setBusy(false); setBusyLabel(""); } }
  }

  /** v3.48.0：衣橱里得手的一件 → 直接换上身（按它自己的槽位） */
  async function wearFromCloset(it: ClosetItem) {
    if (!it.owned) return;
    setSel(it.slot);
    await act({ action: it.physical && it.worn ? "remove" : "wear", slot: it.slot, name: it.name, itemId:it.physical?.craft?.id });
  }

  /** v3.109.2：顺着换 —— 按衣柜里的顺序，每点一下把「下一件已得」的衣服换上身（跨槽位轮着切，一圈轮完重头来） */
  const closetCycleRef = useRef<string>("");
  async function wearNextInOrder() {
    if (busy || !!fbBusy || atkBusy) return;
    const owned = (room==="wardrobe" ? roomItems : catalog).filter(it=>it.owned && !it.physical?.damaged && (it.physical?.craft?.durability??1)>0);
    if (!owned.length) { setMsg("衣柜里还没有能换上的衣裳。"); return; }
    // 上一件是顺着换出去的 → 接着它往后走；否则从此刻穿着那件之后开始；都没穿就从第一件起
    let idx = owned.findIndex((it) => it.id === closetCycleRef.current);
    if (idx < 0) idx = owned.findIndex((it) => it.worn);
    let step = 1;
    let next = owned[(idx + step) % owned.length];
    while (next.worn && step < owned.length) { step += 1; next = owned[(idx + step) % owned.length]; }
    closetCycleRef.current = next.id;
    if (!next.worn) await wearFromCloset(next);
  }

  /** v3.103.0：一键换装 —— 逐槽串行脱 / 穿，配 3D 布偶淡入淡出动画看效果 */
  const [quickGroup, setQuickGroup] = useState<QuickGroup>("all");
  const quickGroupRef = useRef<QuickGroup>("all");
  quickGroupRef.current = quickGroup;
  async function quickStrip(all: boolean) {
    if (quickBusy || busy || !!fbBusy || atkBusy) return;
    const worn = data?.attire?.worn || {};
    const off = data?.attire?.off || {};
    const group = quickGroupRef.current;
    const gLabel = QUICK_GROUPS.find((g) => g.id === group)?.label || "全身";
    const stripSlots: SlotId[] = group === "all"
      ? ["armor", "outer", "top", "bottom", "intimate", "underwear", "hosiery", "shoes", "accessory", "held"]
      : QUICK_GROUP_SLOTS[group].strip;
    const dressSlots: SlotId[] = group === "all"
      ? ["armor", "outer", "top", "bottom", "intimate", "underwear", "hosiery", "shoes", "accessory"]
      : QUICK_GROUP_SLOTS[group].dress;
    const slots: SlotId[] = all ? stripSlots : dressSlots;
    if (preview) {changeFashion(slots,all?"off":"worn");return;}
    const jobs: Array<Record<string, unknown>> = [];
    for (const s of slots) {
      if (all) {
        if (worn[s]?.name) jobs.push({ action: "remove", slot: s, expectedName: worn[s]!.name, itemId:worn[s]!.itemId });
      } else {
        const name = off[s];
        if (name && !worn[s]?.name) jobs.push({ action: "wear", slot: s, name, itemId:data?.attire.offIds?.[s] });
      }
    }
    if (!jobs.length) { setMsg(all ? `「${gLabel}」已经一件不剩了。` : `没有可重穿的「${gLabel}」衣裳。`); return; }
    toggleDollMode(true);
    setQuickBusy(true);
    batchChanging.current=true;
    let done = 0;
    try {
      for (const job of jobs) {
        const ok = await act(job);
        if (!ok) break;
        done++;
      }
      if (done===jobs.length) setMsg(all ? `已逐件褪去 ${done} 处衣装（${gLabel}）。` : `已逐件穿回 ${done} 处衣装（${gLabel}）。`);
    } finally {
      batchChanging.current=false;
      if (done) notifyLedgerChanged("attire", targetName);
      setQuickBusy(false);
    }
  }

  /** v3.48.0：画像 · 以她的头像为参考图，按此刻真实衣着与姿态画一张全身立绘；同时得到外化描述 */
  async function drawShot() {
    if (shot.busy) return;
    setShot((s) => ({ ...s, busy: true, err: "" }));
    try {
      const res = await fetch("/api/game/world/attire/shot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, with: targetName, level: levelRef.current, style: shotStyleRef.current }),
      }).then((r) => r.json());
      if (!res?.ok) {
        setShot((s) => ({ busy: false, err: res?.error || "画像没画成。", look: res?.look || s.look }));
        return;
      }
      setShot({ busy: false, url: res.url, look: res.look, key: res.key });
      notifyLedgerChanged("attire", targetName);
    } catch {
      setShot((s) => ({ ...s, busy: false, err: "网络不稳，画像没画成。" }));
    }
  }

  /** 确认换装（落定）→ 形成确定态后关闭衣柜与互动抽屉，并立刻发起正文情景推演 */
  async function commitOutfitToStory() {
    if (commitBusy) return;
    if (!onAct) {
      setErr("当前视图未连接正文推演入口，请从右侧「互动」进入衣柜。");
      return;
    }
    setCommitBusy(true);
    setErr("");
    try {
      const wornDesc = SLOT_DEFS
        .map((s) => {
          const w = worn[s.id];
          if (!w || w.state === "off") return "";
          return `${s.label}「${w.name}」（${STATE_LABEL[w.state]}）`;
        })
        .filter(Boolean);
      const offDesc = SLOT_DEFS
        .map((s) => {
          if (worn[s.id] && worn[s.id]!.state !== "off") return "";
          return attire.off?.[s.id] ? `${s.label}「${attire.off[s.id]}」已脱` : "";
        })
        .filter(Boolean);
      const insDesc = insertables.map((i) => `${WHERE_LABEL[i.where]}佩戴「${i.name}」`);
      const summaryParts = [
        wornDesc.length ? `穿着：${wornDesc.join("、")}` : "全身衣物尽除",
        offDesc.length ? `脱下：${offDesc.join("、")}` : "",
        insDesc.length ? `随身器具：${insDesc.join("、")}` : "",
        pending.length ? `本轮改动：${pending.join("；")}` : "",
      ].filter(Boolean);
      const extra = commitNote.trim();
      const whoText = isSelf ? "我当场整理确认了这一身换装" : `我对${targetName}确认了这一身换装`;
      const prompt = `${whoText}（${summaryParts.join("；")}）${extra ? `，并顺带：${extra}` : ""}。请严格结合当前所在地点、在场人物与彼此关系自然演绎这次换装发生时的反应（独处时顺畅换好；有人在场时按场合、关系和露骨程度表现震惊、打趣、羞怯或拦阻），不要写生硬系统播报。`;
      notifyLedgerChanged("attire", targetName);
      setPending([]);
      setCommitNote("");
      setMsg("已确认换装，正在返回正文开始推演…");
      const accepted = await Promise.resolve(onAct(prompt));
      if (accepted === false) {
        setErr("当前无法立即开始正文推演（可能上一轮还在生成或有未结束战斗），请稍后再点。");
        return;
      }
      onClose();
    } catch {
      setErr("换装推演启动失败，请重试。");
    } finally {
      setCommitBusy(false);
    }
  }

  /** 自动绘制开关（与设置页 AppSettings.autoOutfitImage 同步） */
  async function toggleAutoOutfitImage() {
    const next = !autoOutfitImage;
    if (!next && autoShotTimerRef.current) {
      clearTimeout(autoShotTimerRef.current);
      autoShotTimerRef.current=null;
    }
    setAutoOutfitImage(next);
    autoOutfitRef.current = next;
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoOutfitImage: next }),
      }).then((r) => r.json());
      if (!res?.ok) {
        setAutoOutfitImage(!next);
        autoOutfitRef.current = !next;
        setErr(res?.error || "保存自动绘制设置失败");
        return;
      }
      setNewGarmentAutoDraw(next);
      setMsg(next ? "已开启自动绘制（新增衣服/换装时默认绘图）" : "已关闭自动绘制（仅手动点击时绘图）");
    } catch {
      setAutoOutfitImage(!next);
      autoOutfitRef.current = !next;
      setErr("网络不稳，自动绘制设置未保存");
    }
  }

  /** 静默自动触发全身立绘（失败不弹红框打断换装体验） */
  async function drawShotSilent() {
    if (shot.busy) return;
    setShot((s) => ({ ...s, busy: true }));
    try {
      const res = await fetch("/api/game/world/attire/shot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, with: targetName, level: levelRef.current, style: shotStyleRef.current }),
      }).then((r) => r.json());
      if (res?.ok) {
        setShot({ busy: false, url: res.url, look: res.look, key: res.key });
        notifyLedgerChanged("attire", targetName);
      } else {
        setShot((s) => ({ ...s, busy: false }));
      }
    } catch {
      setShot((s) => ({ ...s, busy: false }));
    }
  }

  /** 单件衣服静物绘图（支持所有衣柜衣物与自定义新增衣服） */
  async function drawGarmentImage(item: { name: string; slot?: string; kind?: string; note?: string; lore?: string }, force = false) {
    if (garmentBusy) return;
    setGarmentBusy(item.name);
    setErr("");
    try {
      const res = await fetch("/api/game/world/attire/garment-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          with: targetName,
          name: item.name,
          slot: item.slot,
          kind: item.kind,
          note: item.note,
          lore: item.lore,
          force,
        }),
      }).then((r) => r.json());
      if (!res?.ok) {
        setErr(res?.error || `「${item.name}」绘图失败`);
        return;
      }
      if (res.url) {
        setGarmentImgs((prev) => ({ ...prev, [item.name]: `${res.url}` }));
        if (res.referenceUsed) {
          setMsg(res.cached ? `已载入「${targetName}」本人试穿「${item.name}」` : `已按「${targetName}」角色卡照片绘好「${item.name}」`);
        } else {
          setMsg(res.referenceHint || (res.cached ? `已载入「${item.name}」图` : `已画好「${item.name}」图`));
        }
      }
    } catch {
      setErr(`网络不稳，「${item.name}」绘图失败`);
    } finally {
      setGarmentBusy(null);
    }
  }

  /** 新增自定义衣服（入柜后若自动绘图开启，立即开始绘单件衣服图） */
  async function submitNewGarment() {
    const name = newGarmentName.trim();
    if (!name || addingGarment) return;
    setAddingGarment(true);
    setErr("");
    setMsg("");
    try {
      const res = await fetch("/api/game/world/attire", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          with: targetName,
          action: "add_garment",
          name,
          slot: sel,
          kind: newGarmentKind,
          note: newGarmentNote.trim(),
          autoDraw: false,
        }),
      }).then((r) => r.json());
      if (!res?.ok) {
        setErr(res?.error || "新增衣服失败");
        return;
      }
      const created = (res.garment || null) as WardrobeItem | null;
      setNewGarmentName("");
      setNewGarmentNote("");
      setAddGarmentOpen(false);
      setMsg(`已添置「${name}」到衣柜`);
      notifyLedgerChanged("attire",targetName);
      await load();
      if (newGarmentAutoDraw && autoOutfitRef.current && created) {
        void drawGarmentImage({ name: created.name, slot: created.slot, kind: created.kind, note: created.note });
      }
    } catch {
      setErr("网络不稳，新增衣服失败");
    } finally {
      setAddingGarment(false);
    }
  }

  /** v3.48.0：全身玩法 —— 摆姿态 / 绳缚开关 / 调教动作；真落状态，真调 LLM 给反应 */
  async function runFullbody(def: (typeof FULLBODY_ACTIONS)[number]) {
    if (fbBusy || busy || atkBusy || shot.busy) return;
    if (preview && (def.group==="bind" || def.release || def.alsoRestraint)) {
      setHint("请先回实穿。");
      return;
    }
    if (data?.near === false) { setErr(data.presenceReason || `${targetName}此刻不在你身边。`); return; }
    // v3.74.0：调教组要过关系门槛（已被说服并记住，或囚禁中）；姿态与束缚不走这道门。后端同样把关。
    const relationGateBlocked = def.group === "deed" && relView && !relView.gate.allowed;
    if (!isSelf && (relationGateBlocked || (data?.preconditions?.train && !data.preconditions.train.allowed))) {
      setMsg(""); setErr(data?.preconditions?.train?.reason || relView?.gate.reason || "她不会让你这样做。");
      return;
    }
    const before = data?.attire ? (data.attire as unknown as AttireState) : null;
    const optimistic = before ? applyFullbody(before, def.id, fbText.trim()) : null;
    if (optimistic && !optimistic.ok) { setErr(optimistic.error || "这一手没使出来。"); return; }
    if (optimistic?.ok) applyAttireLocal(optimistic.attire);
    setFbBusy(def.id); setMsg(""); setErr("");
    try {
      const res = await fetch("/api/game/world/fullbody", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, with: targetName, act: def.id, text: fbText.trim() }),
      }).then((r) => r.json());
      if (!res?.ok) {
        if (optimistic?.ok) applyAttireLocal(before);
        setErr(res?.error || "这一手没使出来。");
        return;
      }
      if (res.refused) {
        // v3.59.0：她此刻不肯（或只肯到整理外衣那一档）——全身这一手没得逞，只听她回绝
        if (optimistic?.ok) applyAttireLocal(before);
        mergeAuthority(res);
        if (res.relation) setRelView(res.relation as RelationView);
        setMsg(String(res.note || "她没肯。"));
        if (res.reaction) { setReaction(res.reaction); rememberLine(res.reaction); setIsSettled(false); setReactTag("now"); pushHistory("now", String(res.note || "她没肯"), res.reaction, { prompt: `你：${def.label}${fbText.trim() ? ` · ${fbText.trim()}` : ""}`, outcome: String(res.note || "她没肯。") }); }
        return;
      }
      if (res.reaction) { setReaction(res.reaction); rememberLine(res.reaction); setIsSettled(false); setReactTag("now"); pushHistory("now", String(res.change || def.label), res.reaction, { prompt: `你：${def.label}${fbText.trim() ? ` · ${fbText.trim()}` : ""}`, outcome: String(res.relationNote || res.change || def.label) }); }
      if (res.change) setMsg(String(res.change));
      mergeAuthority(res);
      if (res.relation) setRelView(res.relation as RelationView);
    } catch {
      if (optimistic?.ok) applyAttireLocal(before);
      setErr("网络不稳，这一手没使出来。");
    }
    finally { setFbBusy(null); }
  }

  /** v3.54.0：攻击模式 —— 对左右手脚/臂腿下手，门槛由后端判定（被制住 或 战力差≥2.5倍） */
  function addCustomMethod() {
    const label = atkCustomLabel.trim().slice(0, 10);
    if (!label) return;
    const m: AttackMethod = { id: `c_${Date.now().toString(36)}`, label, kind: "other", desc: `用「${label}」这一手落在对方身上` };
    const next = [...customMethods, m].slice(-12);
    setCustomMethods(next);
    try { localStorage.setItem("storyloom_attack_methods", JSON.stringify(next)); } catch { /* 存不下就只在本页生效 */ }
    setAtkMethod(m.id);
    setAtkCustomLabel("");
  }
  async function runAttack() {
    if (atkBusy || busy || fbBusy || shot.busy) return;
    if (data?.near === false) { setErr(data.presenceReason || `${targetName}此刻不在你身边。`); return; }
    if (!isSelf && data?.preconditions?.attack && !data.preconditions.attack.allowed) { setErr(data.preconditions.attack.reason || "这一手没有前提，落不下去。"); return; }
    const m = [...ATTACK_METHODS, ...customMethods].find((x) => x.id === atkMethod);
    if (!m) { setErr("先选一种手法。"); return; }
    setAtkBusy(true); setMsg(""); setErr("");
    try {
      const res = await fetch("/api/game/world/attack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, with: targetName, partId: atkPart, methodId: m.id, ...(customMethods.some((c) => c.id === m.id) ? { method: m } : {}) }),
      }).then((r) => r.json());
      if (!res?.ok) { setErr(res?.error || "这一手落不实。"); return; }
      if (res.reaction) {
        setReaction(res.reaction); setIsSettled(false); setReactTag("now");
        pushHistory("now", String(res.change || "攻击"), res.reaction, { prompt: `你：${m.label}（${m.desc}）`, outcome: String(res.change || "这一手落在她身上。") });
      }
      setAtkWound(res.wound || null);
      if (res.change) setMsg(String(res.change));
      await load();
    } catch { setErr("网络不稳，这一手没落下去。"); }
    finally { setAtkBusy(false); }
  }

  const attire: Attire = data?.attire || { worn: {}, off: {}, insertables: [] };
  const worn = (attire.worn || {}) as Partial<Record<SlotId, Worn>>;
  const insertables = attire.insertables || [];
  const tools=data?.tools||[];
  const looseTools=tools.filter(t=>!t.slot);
  const selectedTool=looseTools.find(t=>t.name===insName) || looseTools[0];
  const model = BODY_MODELS[gender || "female"][side];
  // v3.59.0 · 意愿层次：不再拿「只能看」把整面板按钮锁死——谁都可以伸手去试，肯不肯由后端按她的意愿当场回（refused 或放行）。
  const nearBlocked = data?.near === false;
  const attackBlocked = nearBlocked || (!isSelf && !!data?.preconditions?.attack && !data.preconditions.attack.allowed);
  const attackGateReason = data?.preconditions?.attack?.reason || (nearBlocked ? data?.presenceReason : "") || "";
  const deedServerLocked = careTab === "deed" && !isSelf && !!data?.preconditions?.train && !data.preconditions.train.allowed;
  const touchingLocked = nearBlocked;
  const will = data?.willingness;
  const willHint = !will
    ? ""
    : will.level === "resist"
      ? (will.restrained ? "——已被制住：挣不动，心里却仍不甘。" : will.firstMeet ? "——素未谋面：先惊后怒、护住衣襟；先报上名号、处好情分，或另想办法。" : "——还不肯；先处好情分，或另想办法制住她。")
      : will.level === "hesitant"
        ? (will.restrained ? "——已被制住，嘴上推拒也拦不住你了。" : "——嘴上推拒，手却没真拦：只肯理到外衣这一档。")
        : "——她心里正情愿，会自己迎上来、搭手配合。";
  const blockedOnes = data?.gag && data.gag.level !== "none" && data.gag.level !== "soft" ? (data.gag.chatBlocked || "") : "";
  const selLabel = SLOT_DEFS.find((s) => s.id === sel)?.label || sel;
  const quickGroupLabel = QUICK_GROUPS.find((g) => g.id === quickGroup)?.label || "全身";
  const wardrobe = data?.wardrobe || [];
  const wornNow=actualItems(attire as AttireState);
  const crafted:ClosetItem[]=workshop.gear.flatMap(item=>{
    const c=item.craft;
    if (!c) return [];
    const wearing=worn[c.slot]?.itemId===c.id;
    const note=[c.city,c.maker,formatCalendarDay(c.day,{compact:true}),c.id].join(" · ");
    return [{id:c.id,name:item.name,slot:c.slot,slotLabel:SLOT_DEFS.find(s=>s.id===c.slot)?.label||c.slot,
      kind:"craft",kindLabel:c.maker,source:"craft",physical:item,owned:true,worn:wearing,everWorn:wearing,
      rarity:"craft",rarityLabel:"工坊",note,lore:note}];
  });
  const catalog = [...crafted,...(data?.collection?.items ?? [])];
  // 旧档里的自定义衣物和叠穿的同名袜子不一定有独立图鉴条目。穿戴页按实例展示。
  const roomSource = roomTab === "穿戴中" ? wornNow.map((w, index): ClosetItem => {
    const entry = catalog.find(it => isWorkshopId(w.itemId) ? it.id===w.itemId : !it.physical && it.slot === w.slot && it.name === w.name);
    const id = "worn:" + w.itemId + ":" + index;
    if (entry) return { ...entry, id, worn: true, owned: true };
    return {
      id, slot: w.slot, name: w.name, slotLabel: SLOT_DEFS.find(s => s.id === w.slot)?.label ?? w.slot,
      kind: "", kindLabel: "", rarity: "common", rarityLabel: "随身", note: "随角色保存的衣物",
      source: "attire", owned: true, worn: true, everWorn: false,
    };
  }) : catalog;
  const roomItems=room!=="wardrobe" ? [] : roomSource.filter(it=>
    (!ownedOnly||it.owned)&&(roomTab==="全部"||roomTab==="工坊"&&it.physical||roomTab==="穿戴中"&&it.worn||roomTab==="已得"&&it.owned||roomTab==="未得"&&!it.owned||roomTab===it.slotLabel)
    &&garmentMatch(roomQuery,[it.name,wardrobeLookName(it.name,it.slot),it.slotLabel,it.kindLabel,it.note,it.sourceNote,it.lore,it.physical?.craft?.id]));
  const unwashed=Array.from(new Map(data?.attire?.memory?.events.filter(t=>!t.cleaned).map(t=>[t.itemId,t])).values());
  const slotWardrobe = wardrobe.filter((w) => w.slot === sel);
  const collection = data?.collection || null;
  // v3.48.0：衣橱收藏要有分量——没得手的衣裳只摆橱窗、不能凭空取来穿（去故事里寻，或从别人身上扒）
  const ownedNames = new Set((collection?.items || []).filter((i) => i.owned).map((i) => i.name));
  const loreByName = new Map((collection?.items || []).map((i) => [i.name, i.lore || ""]));
  const wearables = (data?.wearable || []).filter((w) => w && w.name);
  const poseLabel = attire.pose && attire.pose !== "stand" ? (ATTIRE_POSE_LABEL as Record<string, string>)[attire.pose] || "" : "";
  const restraintList = Array.isArray(attire.restraints) ? attire.restraints : [];
  const restLabels = restraintList.map((r) => (ATTIRE_RESTRAINT_LABEL as Record<string, string>)[r] || r);
  const marksList = Array.isArray(attire.marks) ? attire.marks : [];
  /** v3.71.0：顺手的下一步 / 调教坞摘要 / 两侧槽位 */
  const suggestions = suggestFullbody(attire as unknown as AttireState);
  /** v3.74.0：调教要过关系门槛；门没到时只给原因与两条路，不摆一屏点不动的按钮。 */
  const deedGate = isSelf ? null : relView?.gate || null;
  const deedLocked = (careTab === "deed" && !!deedGate && !deedGate.allowed) || deedServerLocked;
  const careSummary = [`姿态 · ${poseLabel || "站好"}`, ...restLabels, marksList.length ? `痕 ×${marksList.length}` : ""].filter(Boolean).join(" · ");
  const slotDef = (id: SlotId) => SLOT_DEFS.find((s) => s.id === id)!;
  const toggleCare = () => {
    setCareOpen((v) => {
      const next = !v;
      try { localStorage.setItem("storyloom_care_open", next ? "1" : "0"); } catch { /* 无存储 */ }
      return next;
    });
  };
  const working = busy || !!fbBusy || shot.busy || atkBusy || workshop.busy || quickBusy;
  const cloudButton = gender === "female" && <button type="button" className="at-chip"
    disabled={working||touchingLocked} data-cloud-set title="穿上云汐八件，单件保留在衣柜中"
    onClick={()=>void act({action:"cloud_set"})}>云汐 · 一键换装</button>;
  const waitLine = atkBusy ? "下手…" : busyLabel || (fbBusy ? "调教中…" : shot.busy ? "作画中…" : "");

  const zoneClass = (slug: string) => `at-z-${zoneVisual(slug, worn)}`;
  const slotOfSlug = (slug: string): SlotId | null => SLUG_PRIMARY[slug] ?? null;
  const wornLook=fittedLook(data?.battleFashion);
  const tryLook=preview&&fashion?fittedLook({gender,name:preview.name,states:fashion}):undefined;
  const displayed=preview?fittingAttire(preview,fashion):attire;
  function changeSlot(id:SlotId,state:StateV) {
    if (preview) {changeFashion([id],state);return;}
    const piece=worn[id];
    if (state==="off" && piece) void act({action:"remove",slot:id,expectedName:piece.name,itemId:piece.itemId});
    else if (!piece && attire.off[id]) void act({action:"wear",slot:id,name:attire.off[id],itemId:attire.offIds?.[id]});
    else if (piece) void act({action:"state",slot:id,state});
  }
  const renderSlot = (id: SlotId) => {
    const s = slotDef(id);
    const w = displayed.worn[s.id];
    const offName=displayed.off[s.id];
    return (
      <div key={s.id} className={`at-slot-row${sel === s.id ? " is-sel" : ""}`} data-slot={s.id} data-state={w?.state || "off"}>
        <button type="button" className="at-slot-main" onClick={() => setSel(s.id)} aria-pressed={sel === s.id}>
          <span className="at-slot-label">{s.label}</span>
          <span className={`at-slot-state at-st-${w?.state || "off"}`}>{w ? STATE_LABEL[w.state] : "空"}</span>
          <span className="at-slot-item">{w ? (preview ? w.name : wardrobeLookName(w.name, s.id)) : (offName ? `已脱 · ${preview ? offName : wardrobeLookName(offName, s.id)}` : "—")}</span>
        </button>
        {w && (
          <div className="at-slot-acts">
            {w.state !== "worn" && <button type="button" disabled={working || touchingLocked} onClick={() => changeSlot(id,"worn")}>穿好</button>}
            {w.state === "worn" && <button type="button" disabled={working || touchingLocked} onClick={() => changeSlot(id,"loose")}>松</button>}
            {(w.state === "worn" || w.state === "loose") && <button type="button" disabled={working || touchingLocked} onClick={() => changeSlot(id,"half")}>半褪</button>}
            <button type="button" disabled={working || touchingLocked} onClick={() => changeSlot(id,"off")}>脱</button>
          </div>
        )}
        {!w && offName && (
          <div className="at-slot-acts">
            <button type="button" disabled={working || touchingLocked} onClick={() => changeSlot(id,"worn")}>穿上</button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="di-panel at-panel at-wide" data-target={targetName} role="dialog" aria-label={`衣装 ${targetName}`} aria-busy={working}>
      <header className="di-top at-top">
        <button type="button" className="di-back" onClick={onClose}>‹ 互动</button>
        <span className="at-top-kicker">妆阁</span>
        <span className="di-title">衣装 · {targetName}{isSelf ? "（我）" : ""}</span>
        <div className="at-top-ops">
          {data?.personal&&<PersonalActions key={targetName} sessionId={sessionId} sagaId={sagaId}
            actor={{name:targetName,gender,attire}} view={data.personal} disabled={working||nearBlocked}
            refresh={load} onAct={onAct} close={onClose}/>}
          <button type="button" className={`at-mode-btn${room === "wardrobe" ? " is-on" : ""}`} data-mode="wardrobe" onClick={() => setRoom((r) => (r === "wardrobe" ? "main" : "wardrobe"))}>
            {room === "wardrobe" ? "回妆阁" : "衣柜"}
          </button>
          {/* 攻击入口已统一迁移至互动页「恶意」中，与人偶部位选择联动 */}
          <button type="button" className="di-x" onClick={onClose} aria-label="收起衣装面板">✕</button>
        </div>
      </header>
      {err && <p className="di-err at-err" role="alert">{err}</p>}
      {workshop.error&&<p className="di-err at-err" role="alert">{workshop.error} <button type="button" onClick={()=>void workshop.refresh()}>刷新工坊</button></p>}
      {data && nearBlocked && (
        <p className="di-err at-err at-presence-gate" role="status">⛔ {data.presenceReason || `${targetName}此刻不在你身边。`}（只能远观，伸手的动作都已关闭；用正文追过去或先移动场景。）</p>
      )}
      {data && !isSelf && data.preconditions?.attack && data.preconditions.attack.allowed === false && atkWay && (
        <p className="at-note at-gate-reason" role="note">{data.preconditions.attack.reason}</p>
      )}
      {!data && !err && <p className="di-loading">正在看看 {targetName} 穿着什么…</p>}
      {data && (
        <div className="at-main">
          <div className={`at-body${room === "wardrobe" ? " at-body-wardrobe" : ""}`}>
      {room === "wardrobe" && (
        <div className={fittingRoom.wardrobe} data-room="wardrobe">
          <div className={fittingRoom.model} aria-label={targetName+"的实穿"}>
            <Doll3D actorName={targetName} gender={gender} attire={attire} pose="stand" hideControls
              wardrobeBody={canRehearse(roster.sheets[targetName])} allowTouch={false}/>
          </div>
          <div className="at-room custom-scrollbar">
          <div className="at-room-head">
            <h4 className="at-room-title">衣柜 · {targetName}的藏衣间</h4>
            {cloudButton}
            <span className="at-room-sum">{collection ? `图鉴已收 ${collection.ownedCount} / ${collection.total} 件` : "——"}</span>
            <button
              type="button"
              className="at-room-next"
              data-closet-next="1"
              disabled={busy || !!fbBusy || atkBusy}
              title="按衣柜顺序，每点一下换上下一件已得的衣裳（一件接一件顺着换）"
              onClick={() => void wearNextInOrder()}
            >
              顺着换 ▸
            </button>
          </div>
          {isSelf&&<WardrobeLooks attire={attire as AttireState} gear={workshop.gear} active={roomTab} disabled={working||touchingLocked}
            focus={slot=>{setRoomTab(slot===roomTab?"全部":slot);searchRoom("");filterOwned(true)}}
            onAction={(action,preset)=>act({action,preset})}/>}
          {msg&&<div role="status">{msg}</div>}
          <div style={{display:"grid",gap:6,paddingBlock:8,fontSize:13}}>
            <div data-worn-summary>穿戴中 {wornNow.length} 件 · {wornNow.map(w=>isWorkshopId(w.itemId)?w.name:wardrobeLookName(w.name,w.slot)).join("、")||"暂无"}</div>
            {!!unwashed.length&&<div>{unwashed.map((t,i)=><button className="at-room-tab" key={t.itemId??"skin"} type="button"
              data-wash-piece={t.itemId??"skin"} disabled={working||touchingLocked} onClick={()=>void act({action:"wash_piece",itemId:t.itemId})}>
              {t.garment||"身体"}{unwashed.filter(x=>x.garment===t.garment).length>1?" · "+(i+1):""} · 第{t.round}轮 · 清洗</button>)}</div>}
            <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:10}}>
              <input type="search" aria-label="搜索藏衣间" placeholder="查衣名、部位、匠人、城名或编号，空格组合" value={roomQuery} onChange={e=>searchRoom(e.target.value)}
                style={{minWidth:90,flex:1,padding:"6px 10px",border:"1px solid #aa8b5b66",borderRadius:6,background:"#98826012",color:"inherit"}}/>
              <label><input type="checkbox" checked={ownedOnly} onChange={e=>{filterOwned(e.target.checked);if(roomTab==="未得")setRoomTab("全部")}}/> 仅已得</label>
              {(roomQuery||ownedOnly||roomTab!=="全部")&&<button type="button" data-reset-filter className="at-room-tab" onClick={()=>{setRoomTab("全部");filterOwned(false);searchRoom("")}}>重置筛选</button>}
              <span aria-live="polite">{roomItems.length} 件</span>
            </div>
          </div>
          <div className="at-room-tabs" role="tablist" aria-label="衣柜分类">
            {["全部", "穿戴中", ...(isSelf?["工坊"]:[]), "已得", "未得", "甲胄", "外袍", "上衫", "下裳", "里衣", "内裤", "腿袜", "鞋袜", "配饰", "手持"].map((t) => (
              <button key={t} type="button" role="tab" aria-selected={roomTab === t} className={`at-room-tab${roomTab === t ? " is-on" : ""}`} data-room-tab={t} onClick={() => {setRoomTab(t);if(t==="未得")filterOwned(false)}}>{t}</button>
            ))}
          </div>
          <div className="at-room-grid">
            {!roomItems.length&&<button type="button" className="at-room-tab" onClick={()=>{setRoomTab("全部");filterOwned(false);searchRoom("")}}>当前无匹配衣物 · 清除筛选</button>}
            {roomItems
              .map((it) => (
                <article key={it.id} className={`at-room-card at-rar-${it.rarity}${it.owned ? " is-owned" : " is-locked"}${it.worn ? " is-worn" : ""}`} data-closet-item={it.id} data-owned={it.owned ? "1" : "0"} data-worn={it.worn ? "1" : "0"}>
                  <header className="at-room-card-top">
                    <strong className="at-room-name">{it.physical?it.name:wardrobeLookName(it.name, it.slot)}</strong>
                    <span className="at-room-rar">{it.rarityLabel}</span>
                  </header>
                  {!it.physical&&wardrobeLookName(it.name,it.slot)!==it.name&&<p className="at-room-orig">原名 · {it.name}</p>}
                  <p className="at-room-meta">{[it.slotLabel, it.kindLabel && it.kindLabel !== it.slotLabel ? it.kindLabel : "", it.everWorn ? "已上身" : "", it.worn ? "此刻穿着" : ""].filter(Boolean).join(" · ")}</p>
                  <p className="at-room-lore" style={{overflowWrap:"anywhere"}}>{it.lore || it.note || "——"}</p>
                  {it.physical&&<p className="at-room-meta">耐久 {it.physical.craft?.durability} · 攻 +{it.physical.effect?.atk||0} / 防 +{it.physical.effect?.def||0}</p>}
                  {it.owned
                    ? <button type="button" className="at-room-wear" disabled={working || touchingLocked || (it.worn ? !it.physical : it.physical?.damaged || (it.physical?.craft?.durability??1)<=0)}
                      onClick={() => void wearFromCloset(it)}>{it.worn ? it.physical?"收起":"正穿着" : it.physical?.damaged || (it.physical?.craft?.durability??1)<=0 ? "需回坊修整" : "换上"}</button>
                    : <span className="at-room-lock">未得</span>}
                </article>
              ))}
          </div>
          <button type="button" className="at-room-back" onClick={() => setRoom("main")}>‹ 回妆阁</button>
          </div>
        </div>
      )}
      {room === "main" && (
        <>
            {/* 上身槽位：贴在人物左侧 */}
            <aside className="at-rail at-rail-top" aria-label="上身衣装">
              <p className="at-rail-head">上身</p>
              {RAIL_TOP.map((id) => renderSlot(id))}
            </aside>

            {/* 中央：人物 + 反应气泡 + 调教坞 */}
            <section className="at-dollcol" aria-label={`${targetName}此刻模样`}>
              <div className="at-stage" data-side={side}>
                <div className="at-stage-top">
                  <div className="at-stage-who"><b>{targetName}</b><span>{isSelf ? "你自己" : "此刻"}</span></div>
                  <div className="at-stage-tools">
                    <div className="bm-seg at-side" role="group" aria-label="衣装视图">
                      <button type="button" aria-pressed={limbMode && !dollMode} className={limbMode && !dollMode ? "is-on" : ""} onClick={() => toggleDollMode(false)}>肢体</button>
                      <button type="button" aria-pressed={dollMode} className={dollMode ? "is-on" : ""} onClick={() => toggleDollMode(true)}>布偶</button>
                    </div>
                    <div className="bm-seg at-side" role="group" aria-label="模特朝向">
                      <button type="button" aria-pressed={side === "front"} className={side === "front" ? "is-on" : ""} onClick={()=>{setSide("front");changeView(v=>v+1)}}>正面</button>
                      <button type="button" aria-pressed={side === "back"} className={side === "back" ? "is-on" : ""} onClick={()=>{setSide("back");changeView(v=>v+1)}}>背面</button>
                    </div>
                    <div className="bm-seg at-side" role="group" aria-label="全脱全穿范围">
                      {QUICK_GROUPS.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          data-quick-group={g.id}
                          aria-pressed={quickGroup === g.id}
                          className={quickGroup === g.id ? "is-on" : ""}
                          title={`全脱 / 重穿只作用于「${g.label}」`}
                          onClick={() => setQuickGroup(g.id)}
                        >
                          {g.label}
                        </button>
                      ))}
                    </div>
                    <div className="bm-seg at-side" role="group" aria-label="一键换装">
                      <button type="button" data-quick-strip="1" disabled={working || touchingLocked} title={`逐件褪去「${quickGroupLabel}」衣装，配合 3D 淡出动画`} onClick={() => void quickStrip(true)}>{quickGroup === "all" ? "一键全脱" : `脱·${quickGroupLabel}`}</button>
                      <button type="button" data-quick-dress="1" disabled={working || touchingLocked} title={`把脱下的「${quickGroupLabel}」衣裳逐件穿回，配合 3D 淡入动画`} onClick={() => void quickStrip(false)}>{quickGroup === "all" ? "一键重穿" : `穿·${quickGroupLabel}`}</button>
                    </div>
                  </div>
                </div>

                {dollMode&&<YunxiWardrobe name={targetName} gender={gender} preview={preview} tryOn={tryOn}
                  active={!!fashion} hint={hint} disabled={working}
                  activate={()=>{setFashion({});setHint("");}}/>}
                {dollMode && (wornLook||tryLook) && <div className="at-posebar">
                  {wornLook&&<span>出战 · {wornLook.preset.name}</span>}
                  {isSelf && tryLook&&<button type="button" className="at-chip" disabled={working}
                    onClick={()=>void act({action:"battle_fashion",sagaId,look:tryLook.saved})}>穿戴时装</button>}
                  {isSelf && wornLook&&<button type="button" className="at-chip" disabled={working}
                    onClick={()=>void act({action:"battle_fashion",sagaId,look:null})}>卸下时装</button>}
                  {isSelf&&<small>{(tryLook||wornLook)!.preset.name} · 气血 +{(tryLook||wornLook)!.hp}　护体 +{(tryLook||wornLook)!.guard}　身法 +{(tryLook||wornLook)!.speed}</small>}
                </div>}
                <p className="at-posebar" data-pose={attire.pose || "stand"}>
                  {preview?<span className="at-pose-tag">{fashion?"时装":"试衣"} · {Object.values(displayed.worn).map(w=>w.name).join(" · ")||"已全部脱下"}</span>:
                    <span className="at-pose-tag">姿态 · {poseLabel || "站好"}</span>}
                  {restLabels.map((r) => <span key={r} className="at-restraint-tag">⛓ {r}</span>)}
                  {marksList.map((m, i) => <span key={`${m.label}-${i}`} className="at-mark-tag">痕 · {m.label}</span>)}
                  {(attire.wounds || []).map((w) => <span key={w.id} className="at-wound-tag" data-wound-part={w.part}>伤 · {w.method}{w.partLabel}</span>)}
                </p>

                <div className={`at-figure${!dollMode ? " at-limb-figure" : ""}`}>
                  {dollMode ? (
              <Doll3D gender={gender} pose={attire.pose} side={side} attire={attire} actorName={targetName} fitting={preview??wornLook?.preset} fashion={preview?fashion:wornLook?.saved.states} wardrobeBody={canRehearse(roster.sheets[targetName])} viewKey={viewKey} allowTouch={!preview} onWet={(point,itemId)=>void act({action:"wet",point,itemId})} key={targetName} restraints={attire.restraints || []} insertables={attire.insertables || []} arousal={targetArousal} onImpact={handleDollImpact} />
                  ) : (
                    <LimbFigure actorName={targetName}
                      gender={gender}
                      side={side}
                      wounds={attire.wounds || []}
                      attackMode={false}
                      attackPart={atkPart}
                      methods={[...ATTACK_METHODS, ...customMethods]}
                      methodId={atkMethod}
                      busy={busy}
                      onPickPart={() => {}}
                      onPickMethod={() => {}}
                      onAttack={() => {}}
                    />
                  )}
                </div>

                <p className="at-doll-cap">{dollMode ? "拖动转身" : "衣装示意"}</p>
                {!dollMode && <p className="at-limb-cap">攻击功能已统一合并至互动页「恶意」中，与人偶部位选择联动</p>}
              </div>

              {reaction ? (
                <div ref={reactRef} className={`at-reaction at-live-bubble${isSettled ? " at-settle-card" : ""}`} data-mood={reaction.mood} data-settled={isSettled ? "1" : "0"} role="status" aria-live="polite">
                  {isSettled && <p className="at-settle-tag">— 结算 —</p>}
                {!isSettled && reactTag === "now" && <p className="at-settle-tag">— 推演 —</p>}
                  {reaction.scene && <p className="at-reaction-scene">{reaction.scene}</p>}
                  <p className="at-reaction-head"><b>{targetName}</b>{reaction.mood ? `（${reaction.mood}）` : ""}：</p>
                  <p className="at-reaction-say">{reaction.npcSay}</p>
                  {reaction.npcBody && <p className="at-reaction-body">{reaction.npcBody}</p>}
                </div>
              ) : waitLine ? (
                <div className="at-reaction at-live-bubble at-typing" role="status" aria-live="polite">
                  <span className="at-typing-dots" aria-hidden="true"><i /><i /><i /></span>
                  <span>{waitLine}</span>
                </div>
              ) : null}

              {/* 衣柜职责纯净：只负责穿脱、器具佩戴、生图与换装推演，不设任何跨场景暗牢直达入口 */}
            </section>

            {/* 下身槽位：贴在人物右侧 */}
            <aside className="at-rail at-rail-bottom" aria-label="下身衣装">
              <p className="at-rail-head">下身</p>
              {RAIL_BOTTOM.map((id) => renderSlot(id))}
            </aside>
        </>
      )}

            {/* 右栏：她的状态 + 衣袍 / 画像 / 体内 / 回放 + 结算 */}
            <aside className="at-console" aria-label="衣装侧栏">
              <div className="at-console-status">
                {will && !isSelf && (
                  <p className={`at-perm at-will at-will-${will.level}`} data-perm={will.label} data-will={will.level} title={`${will.reason} ${willHint}`}>
                    <b>意愿 · {will.label}</b><span className="at-will-reason">{will.reason}</span>
                    <span className="at-will-hint">{willHint}</span>
                  </p>
                )}
                {data?.gag && data.gag.level !== "none" && (
                  <p className="at-gag" data-gag={data.gag.level}>口中 · {data.gag.talk}{blockedOnes ? `（${blockedOnes}）` : ""}</p>
                )}
                {data?.exposure?.naked && <p className="at-naked" data-naked="1">一览无余。</p>}
                <AttireStatusBar attire={data?.attire} />
              </div>

              <div className="at-console-tabs" role="tablist" aria-label="衣装侧栏">
                {CONSOLE_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={consoleTab === t.id}
                    className={`at-console-tab${consoleTab === t.id ? " is-on" : ""}`}
                    data-console-tab={t.id}
                    onClick={() => setConsoleTab(t.id)}
                  >
                    {t.label}{t.id === "log" && history.length > 0 ? <span className="at-console-count">{history.length}</span> : null}
                  </button>
                ))}
              </div>

              <div className="at-console-body custom-scrollbar">
                {msg && <p className="ft-delta at-msg" role="status">{msg}</p>}

                {/* 攻击面板已迁至互动页「恶意」中，与人偶部位选择统一联动 */}

                {consoleTab === "wardrobe" && (
                  <>
                    <section className="at-wardrobe" aria-label="衣柜换装">
                      <div className="at-wardrobe-head">
                        <p className="ft-sec-h">衣柜 · 给「{selLabel}」换一件</p>
                        {cloudButton}
                        <button
                          type="button"
                          className="at-add-garment-btn at-next-garment-btn"
                          data-closet-next-main="1"
                          disabled={busy || !!fbBusy || atkBusy}
                          title="按衣柜顺序，每点一下换上下一件已得的衣裳（一件接一件顺着换）"
                          onClick={() => void wearNextInOrder()}
                        >
                          顺着换 ▸
                        </button>
                        <button
                          type="button"
                          className={`at-add-garment-btn${addGarmentOpen ? " is-on" : ""}`}
                          onClick={() => setAddGarmentOpen((v) => !v)}
                        >
                          {addGarmentOpen ? "收起" : "＋ 新增衣服"}
                        </button>
                      </div>
                      {addGarmentOpen && (
                        <div className="at-add-garment-form" aria-label="新增自定义衣服">
                          <div className="at-ag-row">
                            <input
                              className="ft-input at-ag-input"
                              placeholder={`衣服名称（将加入「${selLabel}」）`}
                              maxLength={24}
                              value={newGarmentName}
                              onChange={(e) => setNewGarmentName(e.target.value)}
                            />
                            <select
                              className="at-ag-select"
                              aria-label="衣服分类"
                              value={newGarmentKind}
                              onChange={(e) => setNewGarmentKind(e.target.value)}
                            >
                              {Object.entries(KIND_LABEL).map(([k, v]) => (
                                <option key={k} value={k}>{v}</option>
                              ))}
                            </select>
                          </div>
                          <input
                            className="ft-input at-ag-input"
                            placeholder="形制/材质/颜色描述（用于绘图与叙事，如：靛青织金广袖长袍）"
                            maxLength={120}
                            value={newGarmentNote}
                            onChange={(e) => setNewGarmentNote(e.target.value)}
                          />
                          <div className="at-ag-foot">
                            {autoOutfitImage && <label className="at-ag-check">
                              <input
                                type="checkbox"
                                checked={newGarmentAutoDraw}
                                onChange={(e) => setNewGarmentAutoDraw(e.target.checked)}
                              />
                              <span>新增后自动画图</span>
                            </label>}
                            <button
                              type="button"
                              className="ft-send at-ag-submit"
                              disabled={addingGarment || !newGarmentName.trim()}
                              onClick={() => void submitNewGarment()}
                            >
                              {addingGarment ? "添置中…" : "添置入柜"}
                            </button>
                          </div>
                        </div>
                      )}
                      {crafted.some(it=>it.slot===sel)&&<button type="button" className="at-room-tab" onClick={()=>{setRoom("wardrobe");setRoomTab("工坊");searchRoom(selLabel)}}>查看工坊实物 · {selLabel} {crafted.filter(it=>it.slot===sel).length} 件</button>}
                      {slotWardrobe.length === 0 && wearables.length === 0 && !crafted.some(it=>it.slot===sel) && <p className="pb-empty">这个槽位还没有衣裳。</p>}
                      <div className="at-wardrobe-list">
                        {slotWardrobe.map((it) => {
                          const on = worn[sel]?.name === it.name && !isWorkshopId(worn[sel]?.itemId);
                          const owned = ownedNames.has(it.name) || !!it.custom;
                          const gImg = garmentImgs[it.name];
                          const isDrawing = garmentBusy === it.name;
                          return (
                            <div key={it.id} className={`at-wk-wrap${gImg ? " has-img" : ""}`}>
                              <button
                                type="button"
                                className={`at-wardrobe-item at-kind-${it.kind}${on ? " is-on" : ""}${owned ? "" : " is-locked"}`}
                                data-slot={it.slot}
                                data-kind={it.kind}
                                data-owned={owned ? "1" : "0"}
                                title={owned ? `${it.note}${loreByName.get(it.name) ? `　—— ${loreByName.get(it.name)}` : ""}` : `「${it.name}」还没有——去故事里寻一件，或看谁身上穿着：扒下来就是你的。`}
                                disabled={working || touchingLocked || !owned}
                                onClick={() => void act({ action: "wear", slot: sel, name: it.name })}
                              >
                                {gImg && (
                                  /* eslint-disable-next-line @next/next/no-img-element */
                                  <img
                                    src={gImg}
                                    alt={it.name}
                                    className="at-wk-thumb cursor-zoom-in"
                                    title="点击放大查看细节"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setLightbox({
                                        url: gImg,
                                        title: it.name,
                                        subtitle: `${SLOT_DEFS.find((s) => s.id === it.slot)?.label || it.slot} · ${KIND_LABEL[it.kind] || it.kind}`,
                                        description: it.note || loreByName.get(it.name) || undefined,
                                      });
                                    }}
                                  />
                                )}
                                <span className="at-wk-kind">{it.custom ? "自制" : owned ? (KIND_LABEL[it.kind] || it.kind) : "未得"}</span>
                                <span className="at-wk-name" title={it.name}>{wardrobeLookName(it.name, it.slot)}</span>
                                {wardrobeLookName(it.name, it.slot) !== it.name && <span className="at-wk-orig">{it.name}</span>}
                              </button>
                              <button
                                type="button"
                                className="at-wk-draw"
                                disabled={!!garmentBusy}
                                title={gImg ? `按「${targetName}」角色卡照片重新绘制「${it.name}」` : `优先按「${targetName}」角色卡照片绘制「${it.name}」上身效果`}
                                onClick={() => void drawGarmentImage({ name: it.name, slot: it.slot, kind: it.kind, note: it.note, lore: loreByName.get(it.name) }, !!gImg)}
                              >
                                {isDrawing ? "绘…" : gImg ? "重绘" : "画图"}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                      {wearables.length > 0 && (
                        <>
                          <p className="ft-sec-h at-wearbag-h">行囊</p>
                          <div className="at-wardrobe-list">
                            {wearables.map((it, i) => (
                              <button
                                key={`${it.name}-${i}`}
                                type="button"
                                className={`at-wardrobe-item at-wk-bag at-kind-${it.category === "armor" ? "armor" : "cloth"}`}
                                title={`行囊中的${it.name}`}
                                disabled={working || touchingLocked}
                                onClick={() => void act({ action: "wear", slot: sel, name: it.name })}
                              >
                                <span className="at-wk-kind">行囊</span>
                                <span className="at-wk-name">{it.name}{it.quantity > 1 ? ` ×${it.quantity}` : ""}</span>
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                    </section>

                    {/* v3.48.0：衣橱 · 藏衣阁 */}
                    {data?.attire?.memory?.events.some(x=>!x.cleaned)&&<div className="at-wardrobe-list">
                      {[...new Map(data.attire.memory.events.filter(x=>!x.cleaned).map(x=>[x.itemId,x])).values()].map(x=>
                        <button type="button" className="at-wardrobe-item" key={x.itemId??"skin"} onClick={()=>void act({action:"wash_piece",itemId:x.itemId})}>{x.garment||"身体"} · 有残留 · 清洗</button>)}
                    </div>}
                    <section className="at-closet" aria-label="藏衣阁">
                      <button type="button" className="at-closet-toggle" aria-expanded={showCloset} onClick={() => setShowCloset((v) => !v)}>
                        <span className="ft-sec-h">衣橱 · 藏衣阁</span>
                        <span className="at-closet-sum">{collection ? collection.summaryLine : "——"}</span>
                        <span className="at-closet-arrow">{showCloset ? "收起" : "图鉴"}</span>
                      </button>
                      {collection && (
                        <>
                          <div className="at-closet-bar" aria-hidden="true"><span style={{ width: `${collection.pct}%` }} /></div>
                          <p className="at-closet-sub">
                            图鉴 {collection.pct}% · 凡 {collection.rarity.common?.owned ?? 0}/{collection.rarity.common?.total ?? 0} · 良 {collection.rarity.fine?.owned ?? 0}/{collection.rarity.fine?.total ?? 0} · 珍 {collection.rarity.rare?.owned ?? 0}/{collection.rarity.rare?.total ?? 0} · 绝 {collection.rarity.legend?.owned ?? 0}/{collection.rarity.legend?.total ?? 0}
                          </p>
                          {showCloset && (
                            <div className="at-closet-grid" role="list">
                              {collection.items.map((it) => (
                                <button
                                  key={it.id}
                                  type="button"
                                  role="listitem"
                                  className={`at-closet-item at-rar-${it.rarity}${it.owned ? " is-owned" : " is-locked"}${it.worn ? " is-worn" : ""}${it.everWorn ? " is-ever" : ""}`}
                                  data-closet={it.name}
                                  data-slot={it.slot}
                                  data-rarity={it.rarity}
                                  data-owned={it.owned ? "1" : "0"}
                                  disabled={!it.owned || working || touchingLocked}
                                  title={it.owned ? `${it.rarityLabel} · ${it.kindLabel} · ${it.note}${it.lore ? `　—— ${it.lore}` : ""}${it.source === "bag" && it.sourceNote ? `（${it.sourceNote}）` : ""}` : `「${it.name}」还没有——去故事里寻一件，或看谁身上穿着：扒下来就是你的。`}
                                  onClick={() => void wearFromCloset(it)}
                                >
                                  <span className="at-ci-rar">{it.rarityLabel}</span>
                                  <span className="at-ci-name">{it.name}</span>
                                  <span className="at-ci-meta">{it.slotLabel}{it.worn ? " · 穿着" : it.owned ? (it.everWorn ? " · 已上身" : " · 已得") : " · 未得"}</span>
                                </button>
                              ))}
                            </div>
                          )}
                          {showCloset && (collection.sets?.length ?? 0) > 0 && (
                            <div className="at-sets" aria-label="套集收集">
                              <p className="at-sets-h">套集 · 集齐一套得称号</p>
                              {(collection.sets || []).map((s) => (
                                <div key={s.id} className={`at-set${s.complete ? " is-complete" : ""}`} data-set={s.id} data-complete={s.complete ? "1" : "0"}>
                                  <div className="at-set-head">
                                    <span className="at-set-name">{s.name}</span>
                                    <span className="at-set-title">{s.complete ? `已集齐 · 称号「${s.title}」` : `称号「${s.title}」`}</span>
                                    <span className="at-set-prog">{s.owned}/{s.total}</span>
                                  </div>
                                  <p className="at-set-line">{s.line}</p>
                                  <p className="at-set-items">
                                    {s.items.map((x) => <span key={x.name} className={`at-set-item${x.owned ? " is-on" : ""}`}>{x.name}</span>)}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </section>
                  </>
                )}

                {consoleTab === "look" && (
                  <section className="at-shot" aria-label="画像与外化描述">
                    <div className="at-shot-head">
                      <p className="ft-sec-h">画像 · 外化描述</p>
                      <button
                        type="button"
                        className={`at-auto-draw-btn${autoOutfitImage ? " is-on" : ""}`}
                        aria-pressed={autoOutfitImage}
                        onClick={() => void toggleAutoOutfitImage()}
                        title="与「设置 → 自动 · 衣装」同步：开启后，新增衣服或换装会自动绘制"
                      >
                        {autoOutfitImage ? "自动绘制 · 开" : "自动绘制 · 关"}
                      </button>
                    </div>
                    <p className="at-note">严格依据「{targetName}」角色卡本人照片生成（不换脸、保持身段）；同一身穿戴只画一次。</p>
                    <div className="at-look-levels" role="group" aria-label="外化描述露骨度">
                      <span className="at-look-levels-k">露骨度</span>
                      {EXPLICIT_LEVELS.map((lv) => (
                        <button
                          key={lv}
                          type="button"
                          className={`at-look-level${level === lv ? " is-on" : ""}`}
                          aria-pressed={level === lv}
                          data-level={lv}
                          onClick={() => {
                            setLevel(lv);
                            levelRef.current = lv;
                            void fetch(`/api/game/world/attire/shot?sessionId=${encodeURIComponent(sessionId)}&with=${encodeURIComponent(targetName)}&level=${lv}`)
                              .then((r) => r.json())
                              .then((r) => { if (r?.ok) setShot((prev) => ({ ...prev, busy: false, look: r.look, key: r.key, ...(r.url ? { url: r.url } : {}) })); })
                              .catch(() => {});
                          }}
                          title={lv === "soft" ? "含蓄：只写衣着与露了什么" : lv === "sensual" ? "撩人：添贴身、勾勒身段的观感" : "直白：直写衣料下的身体轮廓与招人看的部位"}
                        >
                          {EXPLICIT_LEVEL_LABEL[lv]}
                        </button>
                      ))}
                    </div>
                    <div className="at-look-levels at-style-row" role="group" aria-label="画像风格">
                      <span className="at-look-levels-k">画风</span>
                      {OUTFIT_STYLES.map((sv) => (
                        <button
                          key={sv}
                          type="button"
                          className={`at-look-level at-style-btn${shotStyle === sv ? " is-on" : ""}`}
                          aria-pressed={shotStyle === sv}
                          data-style={sv}
                          title={sv === "real" ? "写实真人：真实摄影质感、真实皮肤与自然光、镜头景深" : "古风立绘：工笔/插画质感（默认）"}
                          onClick={() => {
                            setShotStyle(sv);
                            shotStyleRef.current = sv;
                            try { localStorage.setItem("storyloom_shot_style", sv); } catch { /* 无存储 */ }
                            void fetch(`/api/game/world/attire/shot?sessionId=${encodeURIComponent(sessionId)}&with=${encodeURIComponent(targetName)}&level=${levelRef.current}&style=${sv}`)
                              .then((r) => r.json())
                              .then((r) => { if (r?.ok) setShot((prev) => ({ ...prev, busy: false, look: r.look, key: r.key, ...(r.url ? { url: r.url } : {}) })); })
                              .catch(() => {});
                          }}
                        >
                          {OUTFIT_STYLE_LABEL[sv]}
                        </button>
                      ))}
                    </div>
                    <button type="button" className="at-shot-btn" disabled={shot.busy || !!preview} title={preview?"回实穿后再画":undefined} onClick={() => void drawShot()}>
                      {shot.busy ? "正在作画…" : "🖼 依此刻衣着画一张"}
                    </button>
                    {shot.err && <p className="di-err at-shot-err" role="alert">{shot.err}</p>}
                    <div className="at-look">
                      <p className="at-look-h">外化描述</p>
                      <p className="at-look-text" data-look={shot.look ? "1" : "0"}>
                        {shot.look || `点「依此刻衣着画一张」，看看旁人眼里的${targetName}。`}
                      </p>
                    </div>
                    {shot.url && (
                      <figure className="at-shot-fig">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          className="at-shot-img cursor-zoom-in"
                          src={shot.url}
                          alt={`${targetName}此刻衣着的全身立绘`}
                          title="点击放大查看全身立绘"
                          onClick={() => setLightbox({ url: shot.url!, title: `${targetName} · 整体穿搭立绘`, description: shot.look })}
                        />
                        <figcaption>此刻衣着画像 · 已自动同步至角色卡「全身」模式</figcaption>
                      </figure>
                    )}
                  </section>
                )}

                {consoleTab === "body" && (
                  <section className="at-insert">
                    <p className="ft-sec-h">体内与随身器具</p>
                    {tools.length===0 && <p className="pb-empty">行囊里暂无可用器具。</p>}
                    <div className="at-tool-list" aria-label="随身器具">
                      {(Object.keys(wearableTools) as ToolSlot[]).map(slot=>
                        attire.restraints?.includes(slot) && <button key={slot} type="button" className="at-chip is-on"
                          disabled={working || touchingLocked} onClick={()=>void act({action:"restraint",restraint:slot,on:false})}>
                          摘下 · {attire.toolNames?.[slot]||wearableTools[slot]}
                        </button>)}
                      {tools.filter(t=>t.slot).map(t=>{
                        const blocked=t.slot==="gag" ? insertionBlock(attire,"mouth") : null;
                        return <button type="button" key={t.name} className="at-chip" title={blocked||undefined}
                          disabled={working || touchingLocked || !!blocked || attire.restraints?.includes(t.slot!)}
                          onClick={()=>void act({action:"restraint",restraint:t.slot,name:t.name,on:true})}>
                          佩戴 · {t.name} ×{t.quantity}
                        </button>;
                      })}
                    </div>
                    {insertables.map((i, idx) => (
                      <div key={idx} className="at-ins-row" data-where={i.where}>
                        <span className="at-ins-where">{WHERE_LABEL[i.where]}</span>
                        <span className="at-ins-name">{i.name}</span>
                        <button type="button" disabled={working || touchingLocked} onClick={() => void act({ action: "pullout", where: i.where, name: i.name })}>取出</button>
                      </div>
                    ))}
                    {selectedTool && <div className="at-ins-form">
                      <select className="ft-input at-ins-input" aria-label="行囊器具" value={selectedTool.name}
                        onChange={e=>setInsName(e.target.value)} disabled={working || touchingLocked}>
                        {looseTools.map(t=><option key={t.name} value={t.name}>{t.name} ×{t.quantity}</option>)}
                      </select>
                      <div className="at-ins-where-pick">
                        {(["rear", "front", "mouth"] as const).map((w) => (
                          <button key={w} type="button" className={`ft-bond-opt at-ins-opt${insWhere === w ? " is-on" : ""}`} disabled={working || touchingLocked} onClick={() => setInsWhere(w)}>
                            <b>{WHERE_LABEL[w]}</b>
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="ft-send at-ins-btn"
                        disabled={working || touchingLocked || !!insertionBlock(attire,insWhere)}
                        title={insertionBlock(attire,insWhere) || undefined}
                        onClick={() => { void act({ action: "insert", name: selectedTool.name, where: insWhere }).then((ok) => { if (ok) setInsName(""); }); }}
                      >
                        塞入
                      </button>
                      {insertionBlock(attire,insWhere) && <p className="at-note">{insertionBlock(attire,insWhere)}</p>}
                    </div>}
                  </section>
                )}

                {consoleTab === "log" && (
                  <section className="at-hist at-replay" aria-label="推演">
                    <p className="ft-sec-h">推演 <span className="at-hist-sum">共 {history.length} 条 · 聊天也在这里</span></p>
                    {history.length === 0 ? (
                      <p className="pb-empty">还没有推演。说句话，或在她身上做些什么。</p>
                    ) : (
                      <ul className="at-hist-list">
                        {history.slice().reverse().map((h) => (
                          <li key={h.id} className="at-hist-item" data-kind={h.kind}>
                            <div className="at-hist-top">
                              <p className="at-hist-head">{sceneKindLabel(h.kind)} · {h.title}</p>
                              <span className={`at-hist-mem${h.exported ? " is-on" : ""}`} title="已写入世界事件层：下一主回合自动注入正文并标为已消费，不再需要手点「记忆」">
                                {h.exported ? "已自然进正文" : "待下一回合入正文"}
                              </span>
                            </div>
                            <p className="at-hist-cause"><span>前因</span>{h.prompt || `${targetName}就在你面前。`}</p>
                            {h.reaction.scene && <p className="at-hist-scene">{h.reaction.scene}</p>}
                            {h.reaction.beats && h.reaction.beats.length > 0 && (
                              <div className="at-hist-beats" data-beats={h.reaction.beats.length}>
                                {h.reaction.beats.map((b, bi) => (
                                  <p key={bi} className="at-hist-beat"><span>续 {bi + 1}</span>{b}</p>
                                ))}
                              </div>
                            )}
                            <p className="at-hist-say"><b>{targetName}</b>{h.reaction.mood ? `（${h.reaction.mood}）` : ""}：{h.reaction.npcSay}</p>
                            {h.reaction.npcBody && <p className="at-hist-body">{h.reaction.npcBody}</p>}
                            {h.reaction.cause && <p className="at-hist-cause2"><span>前因</span>{h.reaction.cause}</p>}
                            {h.reaction.effect && <p className="at-hist-effect"><span>后果</span>{h.reaction.effect}</p>}
                            <p className="at-hist-outcome"><span>结果</span>{h.outcome || "这一下已经落定，留在她身上。"}</p>
                            {!h.exported && onAct && (
                              <button
                                type="button"
                                className="at-hist-trigger"
                                data-trigger-deduce={h.id}
                                onClick={() => onAct(`（妆阁推演）接着刚才发生在${targetName}身上的事往下演：${h.prompt || h.title}。按此刻真实的状态、伤势与关系自然推进，写清前因、经过与后果。`)}
                                title="把这件已发生的世界事实交给下一回合正文直接推演（不会丢失或重复记忆）"
                              >
                                ▶ 让正文接着推演
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                )}
              </div>

              {/* v3.74.0：关系台 + 实时对话——固定在右下角，和人偶只隔一条衣袍栏 */}
              {!isSelf && (
                <RelationDesk
                  sessionId={sessionId}
                  targetName={targetName}
                  view={relView}
                  liveLine={liveLine}
                  onView={(v) => setRelView(v)}
                  onScene={(s) => { pushHistory("chat", s.title, s.reaction, { prompt: s.prompt, outcome: s.outcome }); }}
                />
              )}

              {/* v3.47.0：这一批改动 → 点结算，LLM 做一次综合推演；另提供「确认换装（落定）」直回正文演绎 */}
              <section className="at-settlebar" aria-label="衣装结算">
                {pending.length > 0 && (
                  <ul className="at-pending">
                    {pending.map((p, i) => <li key={i}>{p}</li>)}
                  </ul>
                )}
                <input
                  type="text"
                  className="ft-input mb-1.5 w-full text-[12px]"
                  aria-label="换装附言（可选）"
                  placeholder="可选附言：例如「故意慢条斯理理好衣襟」（达上限也照常提交）"
                  value={commitNote}
                  onChange={(e) => setCommitNote(e.target.value)}
                />
                <div className="flex gap-1.5">
                  <button type="button" className="ft-send at-settle-btn flex-1" disabled={working || !!preview || pending.length === 0} onClick={() => void settle()}>
                    {busy ? (busyLabel || "处理中…") : pending.length > 1 ? `结算 · ${pending.length} 笔` : "结算"}
                  </button>
                  {onAct && (
                    <button
                      type="button"
                      className="ft-send flex-1 whitespace-nowrap px-2 text-[12px]"
                      style={{ background: "#6e2f24", color: "#fff8ee" }}
                      data-testid="attire-commit-btn"
                      disabled={working || !!preview || commitBusy} title={preview?"回实穿后再确认":undefined}
                      onClick={() => void commitOutfitToStory()}
                    >
                      {commitBusy ? "正在推演…" : "确认换装（落定）"}
                    </button>
                  )}
                </div>
                <p className="at-note" aria-hidden="true">
                  {isSelf ? "确认换装后将返回正文，结合地点与在场人物演绎这次换装。" : `确认换装后将返回正文，结合地点、在场者与关系演绎。`}
                </p>
              </section>
              {/* P1 全端一体化：衣柜内直接发起推演，原文同步写入主正文河 */}
              <ScenePlayBar
                sessionId={sessionId}
                tone="paper"
                target={targetName}
                sceneLabel={isSelf ? "衣柜换装" : `为${targetName}更衣`}
                quickPrompts={
                  isSelf
                    ? ["细细打量此刻镜中模样", "顺势穿戴完毕起身出门", "保持这副模样走到众人面前"]
                    : [`观察${targetName}换装后的神情`, `逼${targetName}保持这个姿势别动`, `拉着${targetName}站起身来`]
                }
                placeholder="直接在衣柜里输入提示词推演（原文同步写入主正文）…"
                defaultDraft={commitNote}
                onTurnDone={() => { notifyLedgerChanged("attire"); }}
              />
            </aside>
          </div>
        </div>
      )}
      <ImageLightbox item={lightbox} onClose={() => setLightbox(null)} />
    </div>
  );
}
