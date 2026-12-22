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
import { useCallback, useEffect, useRef, useState } from "react";
import { BODY_MODELS } from "./body-model-data";
import { ATTIRE_POSE_LABEL, ATTIRE_RESTRAINT_LABEL, type AttirePose, type AttireRestraint } from "@/core/game/attire";
import { FULLBODY_ACTIONS, FULLBODY_GROUP_LABEL, type FullbodyGroup } from "@/core/game/fullbody";
import { EXPLICIT_LEVELS, EXPLICIT_LEVEL_LABEL, OUTFIT_STYLES, OUTFIT_STYLE_LABEL, poseRefFileName, type ExplicitLevel, type OutfitStyle } from "@/core/game/outfit-shot";
import { ATTACK_METHODS, BODY_PARTS, normalizeCustomMethods, type AttackMethod } from "@/core/game/body-attack";
import { garmentPaths } from "@/core/game/attire-visual";

type SlotId = "armor" | "outer" | "top" | "bottom" | "intimate" | "underwear" | "hosiery" | "shoes" | "accessory" | "held";
type StateV = "worn" | "loose" | "half" | "off";

interface Worn { slot: SlotId; name: string; state: StateV }
interface Insert { name: string; where: "rear" | "front" | "mouth"; at: number }
interface Attire {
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
interface WardrobeItem { id: string; name: string; slot: SlotId; kind: string; note: string }
interface Exposure { naked: boolean; topFree: boolean; bottomFree: boolean; offCount: number; looseCount: number }
/** v3.48.0：衣橱 · 藏衣阁里的一件（服务端 buildWardrobeView 的条目） */
interface ClosetItem {
  id: string; name: string; slot: SlotId; slotLabel: string; kind: string; kindLabel: string;
  rarity: string; rarityLabel: string; note: string; lore?: string; owned: boolean; source: string; sourceNote?: string;
  worn: boolean; everWorn: boolean;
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

interface Reaction { npcSay: string; npcBody: string; mood: string; scene?: string }
interface HistEntry { id: string; at: number; kind: "settle" | "now" | "act"; title: string; reaction: Reaction }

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
  onClose,
}: {
  sessionId: string;
  sagaId: string;
  targetName: string;
  gender?: "female" | "male";
  isSelf: boolean;
  onClose: () => void;
}) {
  const [data, setData] = useState<{
    attire: Attire;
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
    wearable?: Array<{ name: string; category: string; quantity: number }>;
    wardrobe?: WardrobeItem[];
    exposure?: Exposure;
    collection?: Collection | null;
  } | null>(null);
  const [reaction, setReaction] = useState<{ npcSay: string; npcBody: string; mood: string; scene?: string } | null>(null);
  const [isSettled, setIsSettled] = useState(false);
  /** v3.48.0：反应卡是哪一种 —— settle 结算 / now 全身玩法当场 / 空 单笔衣装操作 */
  const [reactTag, setReactTag] = useState<"" | "settle" | "now">("");
  const [err, setErr] = useState("");
  const [sel, setSel] = useState<SlotId>("outer");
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
  /** v3.49.0：外化描述露骨度 —— 含蓄 / 撩人 / 直白（只管文字观感，不改生图） */
  const [level, setLevel] = useState<ExplicitLevel>("soft");
  const levelRef = useRef<ExplicitLevel>("soft");
  /** v3.55.0 · 画风（古风立绘 / 写实真人）+ 姿势参考假人开关（默认关，只作图参考，不再可点击） */
  const [shotStyle, setShotStyle] = useState<OutfitStyle>("art");
  const shotStyleRef = useRef<OutfitStyle>("art");
  const [showPoseRef, setShowPoseRef] = useState(false);
  useEffect(() => {
    try {
      const sv = localStorage.getItem("storyloom_shot_style");
      if (sv === "real" || sv === "art") { setShotStyle(sv); shotStyleRef.current = sv; }
      if (localStorage.getItem("storyloom_poseref_on") === "1") setShowPoseRef(true);
    } catch { /* 无存储 */ }
  }, []);
  const [fbBusy, setFbBusy] = useState<string | null>(null);
  const [fbText, setFbText] = useState("");
  /** v3.48.1：正在做什么（换装中/结算中/推演中…）——不让慢请求静默吞操作 */
  const [busyLabel, setBusyLabel] = useState("");
  /** v3.48.1：当场回放 —— 每次结算/全身动作的反应都留一条（最多 20 条，按会话+角色存 sessionStorage） */
  const [history, setHistory] = useState<HistEntry[]>([]);
  const [histOpen, setHistOpen] = useState(false);
  const reactRef = useRef<HTMLDivElement | null>(null);

  const aliveRef = { current: true } as { current: boolean };

  /** v3.48.1 · 画像状态（不触发付费生图）：刷新后能直接恢复已画好的那张；衣装一动 key 变了，旧图就不再显示 */
  const refreshShot = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/attire/shot?sessionId=${encodeURIComponent(sessionId)}&with=${encodeURIComponent(targetName)}&level=${levelRef.current}&style=${shotStyleRef.current}`).then((res) => res.json());
      if (!r?.ok) return;
      setShot((prev) => (prev.busy ? prev : { busy: false, look: r.look, key: r.key, ...(r.url ? { url: r.url } : {}) }));
    } catch { /* 状态查询失败不打扰 */ }
  }, [sessionId, targetName]);

  const pushHistory = useCallback((kind: HistEntry["kind"], title: string, r: Reaction) => {
    setHistory((prev) => {
      const next = [...prev, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), kind, title, reaction: r }].slice(-20);
      try { sessionStorage.setItem(`at-history:${sessionId}:${targetName}`, JSON.stringify(next)); } catch { /* 无存储 */ }
      return next;
    });
  }, [sessionId, targetName]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/game/world/attire?sessionId=${encodeURIComponent(sessionId)}&with=${encodeURIComponent(targetName)}`).then((r) => r.json());
      if (!res?.ok) { setErr(res?.error || "读不到衣装。"); return; }
      setData({
        attire: res.target?.attire || { worn: {}, off: {}, insertables: [] },
        permission: res.permission,
        permissionLabel: res.permissionLabel,
        lookOnly: res.lookOnly,
        willingness: res.willingness,
        gag: res.gag,
        wearable: res.wearable || [],
        wardrobe: res.wardrobe || [],
        exposure: res.exposure,
        collection: res.collection || null,
      });
      setErr("");
    } catch { setErr("网络不稳。"); }
  }, [sessionId, targetName]);

  useEffect(() => {
    setData(null); setErr(""); setSel("outer"); setInsName(""); setMsg(""); setPending([]); setReaction(null); setIsSettled(false); setReactTag("");
    setShowCloset(false); setShot({ busy: false }); setFbBusy(null); setFbText(""); setBusyLabel(""); setHistOpen(false);
    try {
      const raw = sessionStorage.getItem(`at-history:${sessionId}:${targetName}`);
      const arr = raw ? JSON.parse(raw) : [];
      setHistory(Array.isArray(arr) ? arr.slice(-20) : []);
    } catch { setHistory([]); }
    void load();
    void refreshShot();
  }, [load, refreshShot, sessionId, targetName]);

  /** 新反应来了就滚到看得见——别让反应卡藏在面板底下 */
  useEffect(() => {
    if (!reaction || !reactRef.current) return;
    const t = setTimeout(() => reactRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 80);
    return () => clearTimeout(t);
  }, [reaction]);

  async function act(payload: Record<string, unknown>): Promise<boolean> {
    if (busy) { setMsg("上一手还在路上，稍等片刻……"); return false; }
    const actWord = payload.action === "wear" ? "换装中…" : payload.action === "remove" ? "脱下中…" : payload.action === "state" ? "整理中…" : payload.action === "insert" ? "塞入中…" : payload.action === "pullout" ? "取出中…" : "换装中…";
    setBusy(true); setBusyLabel(actWord); setMsg(""); setErr("");
    try {
      const res = await fetch("/api/game/world/attire", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, with: targetName, ...payload }),
      }).then((r) => r.json());
      if (!res?.ok) { setErr(res?.error || "操作失败。"); return false; }
      if (res.refused) {
        // v3.59.0：她不肯——不是系统报错，是她这个人当面回绝；不改动、不进待结算，只把她的反应摆出来
        setMsg(String(res.note || "她没肯。"));
        if (res.reaction) { setReaction(res.reaction); pushHistory("act", String(res.note || "她没肯"), res.reaction); }
        await load();
        return false;
      }
      setMsg(res.change || "");
    if (res.change) { setPending((p) => [...p, String(res.change)].slice(-20)); setIsSettled(false); setReactTag(""); }
      if (res.reaction) { setReaction(res.reaction); pushHistory("act", String(res.change || actWord), res.reaction); }
      if (res.gag && res.gag.level !== "none") {
        setErr(res.gag.talk || "");
      }
      await load();
      return true;
    } catch { setErr("网络不稳，操作失败。"); return false; }
    finally { if (aliveRef.current) { setBusy(false); setBusyLabel(""); } void refreshShot(); }
  }

  /** v3.47.0：把这一批操作（脱光再结算 / 只脱内裤就结算）交给 LLM 做一次综合结算 */
  async function settle() {
    if (busy || pending.length === 0) return;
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
      if (r) { setReaction(r); setIsSettled(true); setReactTag("settle"); pushHistory("settle", `结算 · ${batch} 笔改动`, r); }
      setPending([]);
      setMsg(res.settlement?.exposed?.naked ? "结算完成 · 此刻衣不蔽体" : "结算完成");
      await load();
    } catch { setErr("网络不稳，结算失败。"); }
    finally { if (aliveRef.current) { setBusy(false); setBusyLabel(""); } void refreshShot(); }
  }

  /** v3.48.0：衣橱里得手的一件 → 直接换上身（按它自己的槽位） */
  async function wearFromCloset(it: ClosetItem) {
    if (!it.owned) return;
    setSel(it.slot);
    await act({ action: "wear", slot: it.slot, name: it.name });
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
    } catch {
      setShot((s) => ({ ...s, busy: false, err: "网络不稳，画像没画成。" }));
    }
  }

  /** v3.48.0：全身玩法 —— 摆姿态 / 绳缚开关 / 调教动作；真落状态，真调 LLM 给反应 */
  async function runFullbody(def: (typeof FULLBODY_ACTIONS)[number]) {
    if (fbBusy || busy) return;
    setFbBusy(def.id); setMsg(""); setErr("");
    try {
      const res = await fetch("/api/game/world/fullbody", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, with: targetName, act: def.id, text: fbText.trim() }),
      }).then((r) => r.json());
      if (!res?.ok) { setErr(res?.error || "这一手没使出来。"); return; }
      if (res.refused) {
        // v3.59.0：她此刻不肯（或只肯到整理外衣那一档）——全身这一手没得逞，只听她回绝
        setMsg(String(res.note || "她没肯。"));
        if (res.reaction) { setReaction(res.reaction); setIsSettled(false); setReactTag("now"); pushHistory("now", String(res.note || "她没肯"), res.reaction); }
        await load();
        return;
      }
      if (res.reaction) { setReaction(res.reaction); setIsSettled(false); setReactTag("now"); pushHistory("now", String(res.change || def.label), res.reaction); }
      if (res.change) setMsg(String(res.change));
      await load();
    } catch { setErr("网络不稳，这一手没使出来。"); }
    finally { setFbBusy(null); void refreshShot(); }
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
    if (atkBusy || busy) return;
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
        pushHistory("now", String(res.change || "攻击"), res.reaction);
      }
      setAtkWound(res.wound || null);
      if (res.change) setMsg(String(res.change));
      await load();
    } catch { setErr("网络不稳，这一手没落下去。"); }
    finally { setAtkBusy(false); void refreshShot(); }
  }

  const attire = data?.attire || { worn: {}, off: {}, insertables: [] };
  const worn = (attire.worn || {}) as Partial<Record<SlotId, Worn>>;
  const insertables = attire.insertables || [];
  const model = BODY_MODELS[gender || "female"][side];
  // v3.59.0 · 意愿层次：不再拿「只能看」把整面板按钮锁死——谁都可以伸手去试，肯不肯由后端按她的意愿当场回（refused 或放行）。
  const touchingLocked = false;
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
  const wardrobe = data?.wardrobe || [];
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

  const zoneClass = (slug: string) => `at-z-${zoneVisual(slug, worn)}`;
  const slotOfSlug = (slug: string): SlotId | null => SLUG_PRIMARY[slug] ?? null;

  return (
    <div className="di-panel at-panel at-wide" data-target={targetName} role="dialog" aria-label={`衣装 ${targetName}`} aria-busy={busy || !!fbBusy || shot.busy || atkBusy}>
      <div className="di-top at-top">
        <button type="button" className="di-back" onClick={onClose}>‹ 返回互动</button>
        <span className="di-title">衣装 · {targetName}{isSelf ? "（我自己）" : ""}</span>
        <button type="button" className={`at-mode-btn${room === "wardrobe" ? " is-on" : ""}`} data-mode="wardrobe" onClick={() => setRoom((r) => (r === "wardrobe" ? "main" : "wardrobe"))}>
          🚪 {room === "wardrobe" ? "回到纸娃娃" : "进衣柜"}
        </button>
        <button type="button" className={`at-mode-btn atk${atkWay ? " is-on" : ""}`} data-mode="attack" aria-pressed={atkWay} onClick={() => setAtkWay((v) => !v)}>
          ⚔ 攻击模式{atkWay ? " · 开" : ""}
        </button>
        <button type="button" className="di-x" onClick={onClose} aria-label="收起衣装面板">✕</button>
      </div>
      {err && <p className="di-err" role="alert">{err}</p>}
      {will && !isSelf && (
        <p className={`at-perm at-will at-will-${will.level}`} data-perm={will.label} data-will={will.level}>
          <b>【她的意愿 · {will.label}】</b>{will.reason}
          <span className="at-will-hint">{willHint}</span>
        </p>
      )}
      {data?.gag && data.gag.level !== "none" && (
        <p className="at-gag" data-gag={data.gag.level}>【口中之物】{data.gag.talk}{blockedOnes ? `（${blockedOnes}）` : ""}</p>
      )}
      {data?.exposure?.naked && <p className="at-naked" data-naked="1">此刻{targetName}身上已没一件蔽体的衣物。</p>}
      {!data && !err && <p className="di-loading">正在看看 {targetName} 穿着什么…</p>}
      {data && room === "wardrobe" && (
        <div className="at-room custom-scrollbar" data-room="wardrobe">
          <div className="at-room-head">
            <h4 className="at-room-title">🚪 衣柜 · {targetName}的藏衣间</h4>
            <span className="at-room-sum">{collection?.summaryLine || "——"}</span>
          </div>
          <div className="at-room-tabs" role="tablist" aria-label="衣柜分类">
            {["全部", "已得", "未得", "甲胄", "外袍", "上衫", "下裳", "里衣", "内裤", "腿袜", "鞋袜", "配饰", "手持"].map((t) => (
              <button key={t} type="button" role="tab" aria-selected={roomTab === t} className={`at-room-tab${roomTab === t ? " is-on" : ""}`} data-room-tab={t} onClick={() => setRoomTab(t)}>{t}</button>
            ))}
          </div>
          <div className="at-room-grid">
            {(collection?.items || [])
              .filter((it) => roomTab === "全部" || (roomTab === "已得" && it.owned) || (roomTab === "未得" && !it.owned) || roomTab === it.slotLabel)
              .map((it) => (
                <article key={it.id} className={`at-room-card at-rar-${it.rarity}${it.owned ? " is-owned" : " is-locked"}`} data-closet-item={it.id} data-owned={it.owned ? "1" : "0"}>
                  <header className="at-room-card-top">
                    <strong className="at-room-name">{it.name}</strong>
                    <span className="at-room-rar">{it.rarityLabel}</span>
                  </header>
                  <p className="at-room-meta">{it.slotLabel} · {it.kindLabel}{it.worn ? " · 此刻穿着" : ""}</p>
                  <p className="at-room-lore">{it.lore || it.note || "——"}</p>
                  {it.owned
                    ? <button type="button" className="at-room-wear" disabled={!!busy} onClick={() => void wearFromCloset(it)}>{it.worn ? "再穿一次" : "换上"}</button>
                    : <span className="at-room-lock">未得 · 去故事里寻一件</span>}
                </article>
              ))}
          </div>
          {collection && !(collection.items || []).some((it) => roomTab === "全部" || (roomTab === "已得" && it.owned) || (roomTab === "未得" && !it.owned) || roomTab === it.slotLabel) && <p className="at-note">这一格还空着。</p>}
          <button type="button" className="at-room-back" onClick={() => setRoom("main")}>‹ 回到纸娃娃（衣装 / 姿态 / 画像）</button>
        </div>
      )}
      {data && room === "main" && (
        <div className="di-scroll custom-scrollbar">
          <div className="at-body">
            {/* 纸娃娃：互动坞同款人体模特，按衣装层级着色，点分区选槽位 */}
            <div className="at-dollcol">
              <div className="bm-seg at-side" role="group" aria-label="模特朝向">
                <button type="button" aria-pressed={side === "front"} className={side === "front" ? "is-on" : ""} onClick={() => setSide("front")}>正面</button>
                <button type="button" aria-pressed={side === "back"} className={side === "back" ? "is-on" : ""} onClick={() => setSide("back")}>背面</button>
              </div>
              <svg className="at-doll" viewBox={model.viewBox} aria-label={`${targetName}衣装示意图`}>
                {model.parts.map((part) =>
                  part.paths.map((d, i) => (
                    <path
                      key={`${part.slug}-${i}`}
                      d={d}
                      data-slug={part.slug}
                      className={`at-part ${zoneClass(part.slug)}${slotOfSlug(part.slug) === sel ? " is-sel" : ""}`}
                      role="button"
                      tabIndex={0}
                      aria-label={`分区 ${part.slug}`}
                      onClick={() => { const s = slotOfSlug(part.slug); if (s) setSel(s); }}
                      onKeyDown={(e) => { if (e.key === "Enter") { const s = slotOfSlug(part.slug); if (s) setSel(s); } }}
                    ><title>{part.slug}</title></path>
                  )),
                )}
                {/* v3.48.1：衣裳图层 —— 按槽位叠出甲/袍/衫/裙/裤/袜/鞋/配饰/手持与绳缚，随穿脱·松紧·半褪实时变化 */}
                {garmentPaths(attire, model.viewBox).map((g, i) => (
                  <path
                    key={`garb-${g.slot}-${g.name}-${i}`}
                    d={g.d}
                    className={`at-garb at-garb-${g.slot}${g.slot === "bind" ? " at-garb-bind" : ""}`}
                    data-garb={g.slot}
                    data-garb-name={g.name}
                    fill={g.fill}
                    fillOpacity={g.fill === "none" ? 0 : g.opacity}
                    stroke={g.stroke}
                    strokeOpacity={Math.min(1, g.opacity + 0.2)}
                    strokeWidth={g.width ?? 1.1}
                    strokeDasharray={g.dash}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    pointerEvents="none"
                  ><title>{g.label}</title></path>
                ))}
              </svg>

              {/* v3.55.0 · 统一人台：真人画像为主，纸娃娃只作衣装示意；Xbot 降级为默认关闭的「姿势参考」小图，不再可点 */}
              <div className="at-poseref">
                <button
                  type="button"
                  className={`at-poseref-toggle${showPoseRef ? " is-on" : ""}`}
                  data-poseref-toggle="1"
                  aria-pressed={showPoseRef}
                  title="开/关：只给生图模型看的假人姿势参考；要摆她的姿势，请用下方「摆弄姿态」"
                  onClick={() => {
                    const next = !showPoseRef;
                    setShowPoseRef(next);
                    try { localStorage.setItem("storyloom_poseref_on", next ? "1" : "0"); } catch { /* 无存储 */ }
                  }}
                >
                  🧍 姿势参考（供作图）· {showPoseRef ? "开" : "关"}
                </button>
                {showPoseRef && (
                  <figure className="at-poseref-box" data-pose={attire.pose || "stand"}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      className="at-poseref-img"
                      src={`/pose-ref/${poseRefFileName(attire.pose || "stand") || "stand.png"}`}
                      alt={`姿势参考：${poseLabel || "站好"}`}
                      data-pose-ref={attire.pose || "stand"}
                    />
                    <figcaption className="at-poseref-cap">仅供作图参考 · 此刻是「{poseLabel || "站好"}」；换姿势请在下方「摆弄姿态」里选</figcaption>
                  </figure>
                )}
                <p className="at-doll-cap">纸娃娃 · 衣装示意（只反映穿脱层级）</p>
              </div>
            </div>

            {/* 槽位操作 */}
            <div className="at-slots">
              {SLOT_DEFS.map((s) => {
                const w = worn[s.id];
                return (
                  <div key={s.id} className={`at-slot-row${sel === s.id ? " is-sel" : ""}`} data-slot={s.id} data-state={w?.state || "off"}>
                    <button type="button" className="at-slot-main" onClick={() => setSel(s.id)}>
                      <span className="at-slot-label">{s.label}</span>
                      <span className="at-slot-item">{w ? w.name : (attire.off[s.id] ? `已脱：${attire.off[s.id]}` : "——")}</span>
                      <span className={`at-slot-state at-st-${w?.state || "off"}`}>{w ? STATE_LABEL[w.state] : "空"}</span>
                    </button>
                    {w && (
                      <div className="at-slot-acts">
                        {w.state !== "worn" && <button type="button" disabled={busy || touchingLocked} onClick={() => void act({ action: "state", slot: s.id, state: "worn" })}>穿好</button>}
                        {w.state === "worn" && <button type="button" disabled={busy || touchingLocked} onClick={() => void act({ action: "state", slot: s.id, state: "loose" })}>松</button>}
                        {(w.state === "worn" || w.state === "loose") && <button type="button" disabled={busy || touchingLocked} onClick={() => void act({ action: "state", slot: s.id, state: "half" })}>半褪</button>}
                        <button type="button" disabled={busy || touchingLocked} onClick={() => void act({ action: "remove", slot: s.id, removedName: w.name })}>脱</button>
                      </div>
                    )}
                    {!w && (
                      <div className="at-slot-acts">
                        <button type="button" disabled={busy || touchingLocked} onClick={() => void act({ action: "wear", slot: s.id, name: attire.off?.[s.id] || "" })}>穿上</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {atkWay && (
            <section className="at-atk" aria-label="攻击模式">
              <div className="at-atk-head">
                <strong>⚔ 攻击模式 · 对谁下手、落在哪里</strong>
                <span className="at-atk-gate">门槛：她被制住（束缚／被压制的姿态）→ 落得实；或你战力 ≥ 她的 2.5 倍 → 硬来。否则这一手落不实。</span>
              </div>
              <div className="at-atk-row" role="group" aria-label="身体部位">
                {BODY_PARTS.map((p) => (
                  <button key={p.id} type="button" className={`at-atk-part${atkPart === p.id ? " is-on" : ""}`} data-part={p.id} aria-pressed={atkPart === p.id} onClick={() => setAtkPart(p.id)}>{p.label}</button>
                ))}
              </div>
              <div className="at-atk-row" role="group" aria-label="攻击手法">
                {[...ATTACK_METHODS, ...customMethods].map((m) => (
                  <button key={m.id} type="button" className={`at-atk-method${atkMethod === m.id ? " is-on" : ""}`} data-method={m.id} aria-pressed={atkMethod === m.id} title={m.desc} onClick={() => setAtkMethod(m.id)}>{m.label}</button>
                ))}
              </div>
              <div className="at-atk-custom">
                <input className="at-atk-input" aria-label="自定义手法名" placeholder="自定义手法，如「烙」" maxLength={10} value={atkCustomLabel} onChange={(e) => setAtkCustomLabel(e.target.value)} />
                <button type="button" className="at-atk-add" onClick={addCustomMethod} disabled={!atkCustomLabel.trim()}>加入手法</button>
              </div>
              <button type="button" className="at-atk-go" disabled={atkBusy || busy} onClick={() => void runAttack()}>
                {atkBusy ? "下手…" : `对${targetName}下手 · ${BODY_PARTS.find((p) => p.id === atkPart)?.label || atkPart}`}
              </button>
              {atkWound && <p className="at-atk-done" role="status">落下去了：{atkWound.method}·{atkWound.partLabel}</p>}
            </section>
          )}

          {(poseLabel || restLabels.length > 0 || marksList.length > 0 || (attire.wounds || []).length > 0) && (
            <p className="at-posebar" data-pose={attire.pose || "stand"}>
              {poseLabel && <span className="at-pose-tag">姿态 · {poseLabel}</span>}
              {restLabels.map((r) => <span key={r} className="at-restraint-tag">⛓ {r}</span>)}
              {marksList.map((m, i) => <span key={`${m.label}-${i}`} className="at-mark-tag">痕 · {m.label}</span>)}
              {(attire.wounds || []).length > 0 && (attire.wounds || []).map((w) => <span key={w.id} className="at-wound-tag" data-wound-part={w.part}>伤 · {w.method}{w.partLabel}</span>)}
            </p>
          )}

          {/* v3.47.0：衣柜 —— 选一个槽位，从库里挑一件换上（常服/礼服/劲装/寝衣/甲胄/兵刃） */}
          <section className="at-wardrobe" aria-label="衣柜换装">
            <p className="ft-sec-h">衣柜 · 给「{selLabel}」换一件</p>
            {slotWardrobe.length === 0 && wearables.length === 0 && <p className="pb-empty">这个槽位还没有得手的衣裳——去故事里寻一件，或看谁身上穿着：扒下来就是你的。</p>}
            <div className="at-wardrobe-list">
              {slotWardrobe.map((it) => {
                const on = worn[sel]?.name === it.name;
                const owned = ownedNames.has(it.name);
                return (
                  <button
                    key={it.id}
                    type="button"
                    className={`at-wardrobe-item at-kind-${it.kind}${on ? " is-on" : ""}${owned ? "" : " is-locked"}`}
                    data-slot={it.slot}
                    data-kind={it.kind}
                    data-owned={owned ? "1" : "0"}
                    title={owned ? `${it.note}${loreByName.get(it.name) ? `　—— ${loreByName.get(it.name)}` : ""}` : `「${it.name}」还没有——去故事里寻一件，或看谁身上穿着：扒下来就是你的。`}
                    disabled={busy || touchingLocked || !owned}
                    onClick={() => void act({ action: "wear", slot: sel, name: it.name })}
                  >
                    <span className="at-wk-kind">{owned ? (KIND_LABEL[it.kind] || it.kind) : "未得"}</span>
                    <span className="at-wk-name">{it.name}</span>
                  </button>
                );
              })}
            </div>
            {wearables.length > 0 && (
              <>
                <p className="ft-sec-h at-wearbag-h">行囊里能穿上身的</p>
                <div className="at-wardrobe-list">
                  {wearables.map((it, i) => (
                    <button
                      key={`${it.name}-${i}`}
                      type="button"
                      className={`at-wardrobe-item at-wk-bag at-kind-${it.category === "armor" ? "armor" : "cloth"}`}
                      title={`行囊中的${it.name}`}
                      disabled={busy || touchingLocked}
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

          {/* v3.48.0：衣橱 · 藏衣阁 —— 储藏癖/收集癖：全库永远摆在橱窗里，得手的亮、不得手的压暗标「未得」 */}
          <section className="at-closet" aria-label="藏衣阁">
            <button type="button" className="at-closet-toggle" aria-expanded={showCloset} onClick={() => setShowCloset((v) => !v)}>
              <span className="ft-sec-h">衣橱 · 藏衣阁</span>
              <span className="at-closet-sum">{collection ? collection.summaryLine : "——"}</span>
              <span className="at-closet-arrow">{showCloset ? "收起 ▴" : "打开图鉴 ▾"}</span>
            </button>
            {collection && (
              <>
                <div className="at-closet-bar" aria-hidden="true"><span style={{ width: `${collection.pct}%` }} /></div>
                <p className="at-closet-sub">
                  图鉴 {collection.pct}% · 凡品 {collection.rarity.common?.owned ?? 0}/{collection.rarity.common?.total ?? 0} · 良品 {collection.rarity.fine?.owned ?? 0}/{collection.rarity.fine?.total ?? 0} · 珍品 {collection.rarity.rare?.owned ?? 0}/{collection.rarity.rare?.total ?? 0} · 绝品 {collection.rarity.legend?.owned ?? 0}/{collection.rarity.legend?.total ?? 0}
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
                        disabled={!it.owned || busy || touchingLocked}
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

          {/* v3.48.0：全身玩法 —— 摆姿态 / 绳缚开关 / 全身调教（都真调 LLM 给第一人称反应） */}
          <section className="at-fullbody" aria-label="全身玩法">
            <p className="ft-sec-h">全身玩法 <span className="at-fb-title-sub">姿态 · 束缚 · 调教</span></p>
            {(["pose", "bind", "deed"] as FullbodyGroup[]).map((g) => (
              <div key={g} className="at-fb-group" data-group={g}>
                <p className="at-fb-h">{FULLBODY_GROUP_LABEL[g]}</p>
                {g === "deed" && (
                  <input
                    className="ft-input at-fb-text"
                    aria-label="题字内容"
                    placeholder="题字：先写上要题的几个字，再点「在她身上题字」"
                    maxLength={12}
                    value={fbText}
                    onChange={(e) => setFbText(e.target.value)}
                    disabled={!!fbBusy}
                  />
                )}
                <div className="at-fb-chips">
                  {FULLBODY_ACTIONS.filter((d) => d.group === g).map((d) => {
                    const on = g === "bind" && !!d.restraint && restraintList.includes(d.restraint);
                    const busyNow = fbBusy === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        className={`at-fb-chip at-fb-${d.group}${on ? " is-on" : ""}${d.release ? " at-fb-release" : ""}`}
                        data-act={d.id}
                        title={d.hint}
                        disabled={!!fbBusy || busy || touchingLocked}
                        onClick={() => void runFullbody(d)}
                      >
                        <span className="at-fb-icon" aria-hidden="true">{d.icon}</span>
                        <span className="at-fb-label">{d.label}{busyNow ? "…" : ""}</span>
                      </button>
                    );
                  })}
                </div>
                {g === "bind" && <p className="at-note">已加上的束缚再点一下即可取下；「松绑放开」一次解开全部（痕迹留着）。</p>}
                {g === "deed" && <p className="at-note">每个动作都真实落到她此刻的状态里，并让她当场给出反应——打屁股留掌印、鞭打留鞭痕、题字留墨字。</p>}
              </div>
            ))}
          </section>

          {/* v3.48.0：画像 · 外化描述 —— 以她的头像为参考图，按此刻衣着画一张全身立绘；旁边是外化描述 */}
          <section className="at-shot" aria-label="画像与外化描述">
            <p className="ft-sec-h">画像 · 外化描述</p>
            <p className="at-note">以{targetName}的头像为参考图，只换衣裳与姿态、不换脸；同一身穿戴只画一次。</p>
            <div className="at-look-levels" role="group" aria-label="外化描述露骨度">
              <span className="at-look-levels-k">外化露骨度</span>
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
              <span className="at-look-levels-k">画像画风</span>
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
            <button type="button" className="at-shot-btn" disabled={shot.busy} onClick={() => void drawShot()}>
              {shot.busy ? "正在以头像为参考，给此刻的衣裳画一张像…（约半分钟）" : "🖼 依此刻衣着画一张"}
            </button>
            {shot.err && <p className="di-err at-shot-err" role="alert">{shot.err}</p>}
            <div className="at-look">
              <p className="at-look-h">外化描述 · 旁观者此刻看见的{isSelf ? "你" : `她`}</p>
              <p className="at-look-text" data-look={shot.look ? "1" : "0"}>
                {shot.look || (poseLabel || restLabels.length || marksList.length || insertables.length || Object.values(worn).some((w) => w && w.state !== "off")
                  ? `（点上面「依此刻衣着画一张」，这里会写出旁人眼里此刻的${targetName}：穿戴着什么、露了什么、什么姿态、身上留着什么痕迹。）`
                  : `（点上面「依此刻衣着画一张」，这里会写出旁人眼里此刻的${targetName}。）`)}
              </p>
            </div>
            {shot.url && (
              <figure className="at-shot-fig">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="at-shot-img" src={shot.url} alt={`${targetName}此刻衣着的全身立绘`} />
                <figcaption>此刻衣着画像 · 以{targetName}的头像为参考</figcaption>
              </figure>
            )}
          </section>

          <section className="at-insert">
            <p className="ft-sec-h">体内物</p>
            {insertables.length === 0 && <p className="pb-empty">没有塞入体内的东西。</p>}
            {insertables.map((i, idx) => (
              <div key={idx} className="at-ins-row" data-where={i.where}>
                <span className="at-ins-where">{WHERE_LABEL[i.where]}</span>
                <span className="at-ins-name">{i.name}</span>
                <button type="button" disabled={busy || touchingLocked} onClick={() => void act({ action: "pullout", where: i.where, name: i.name })}>取出</button>
              </div>
            ))}
            <div className="at-ins-form">
              <input
                className="ft-input at-ins-input"
                aria-label="塞入体内的物品名"
                placeholder="塞入体内的东西…如：玉塞"
                maxLength={24}
                value={insName}
                onChange={(e) => setInsName(e.target.value)}
                disabled={busy || touchingLocked}
              />
              <div className="at-ins-where-pick">
                {(["rear", "front", "mouth"] as const).map((w) => (
                  <button key={w} type="button" className={`ft-bond-opt at-ins-opt${insWhere === w ? " is-on" : ""}`} disabled={busy || touchingLocked} onClick={() => setInsWhere(w)}>
                    <b>{WHERE_LABEL[w]}</b>
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="ft-send at-ins-btn"
                disabled={busy || touchingLocked || !insName.trim()}
                onClick={() => { void act({ action: "insert", name: insName.trim(), where: insWhere }).then((ok) => { if (ok) setInsName(""); }); }}
              >
                塞入
              </button>
            </div>
            <p className="at-note" aria-hidden="true">改动他人衣装/体内物会写进事件，被对方与在场者记住；正文按真实遮挡描写谁看得见什么。</p>
          </section>

          {msg && <p className="ft-delta at-msg">{msg}</p>}

          {/* v3.47.0：这一批改动 → 点结算，LLM 做一次综合推演（脱光了再结算 / 只脱内裤就结算，都行） */}
          <section className="at-settlebar" aria-label="衣装结算">
            {pending.length > 0 && (
              <ul className="at-pending">
                {pending.map((p, i) => <li key={i}>{p}</li>)}
              </ul>
            )}
            <button type="button" className="ft-send at-settle-btn" disabled={busy || pending.length === 0} onClick={() => void settle()}>
              {busy ? (busyLabel || "处理中…") : pending.length > 1 ? `结算这 ${pending.length} 笔改动` : "结算"}
            </button>
            <p className="at-note" aria-hidden="true">
              {isSelf
                ? "主角也有自己的性子与羞耻心：点结算，她会对自己此刻的模样说出心里话。"
                : `攒到你觉得够了再点结算：${targetName}会对这一整场给出一次完整回应与旁白。`}
            </p>
          </section>

          {reaction && (
            <div ref={reactRef} className={`at-reaction${isSettled ? " at-settle-card" : ""}`} data-mood={reaction.mood} data-settled={isSettled ? "1" : "0"}>
              {isSettled && <p className="at-settle-tag">— 结算 —</p>}
              {!isSettled && reactTag === "now" && <p className="at-settle-tag">— 当场 —</p>}
              {reaction.scene && <p className="at-reaction-scene">{reaction.scene}</p>}
              <p className="at-reaction-head"><b>{targetName}</b>{reaction.mood ? `（${reaction.mood}）` : ""}：</p>
              <p className="at-reaction-say">{reaction.npcSay}</p>
              {reaction.npcBody && <p className="at-reaction-body">{reaction.npcBody}</p>}
            </div>
          )}

          {/* v3.48.1：当场回放 —— 每次结算/全身动作只留最新一条当主卡，旧的全部进这里，可展开回看 */}
          {history.length > 0 && (
            <section className="at-hist" aria-label="当场回放">
              <button type="button" className="at-hist-toggle" aria-expanded={histOpen} onClick={() => setHistOpen((v) => !v)}>
                <span className="ft-sec-h">当场回放</span>
                <span className="at-hist-sum">共 {history.length} 条 · 最新在上</span>
                <span className="at-closet-arrow">{histOpen ? "收起 ▴" : "展开 ▾"}</span>
              </button>
              {histOpen && (
                <ul className="at-hist-list">
                  {history.slice().reverse().map((h) => (
                    <li key={h.id} className="at-hist-item" data-kind={h.kind}>
                      <p className="at-hist-head">{h.kind === "settle" ? "结算" : h.kind === "now" ? "当场" : "衣装"} · {h.title}</p>
                      {h.reaction.scene && <p className="at-hist-scene">{h.reaction.scene}</p>}
                      <p className="at-hist-say"><b>{targetName}</b>{h.reaction.mood ? `（${h.reaction.mood}）` : ""}：{h.reaction.npcSay}</p>
                      {h.reaction.npcBody && <p className="at-hist-body">{h.reaction.npcBody}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
