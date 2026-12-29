"use client";
import {RainDesk} from "./RainDesk";

/**
 * CharacterSheetPanel —— 游戏本「角色卡 / 个人界面」
 *
 * 2026-11-27 第三次重构。用户原话：
 *   「角色卡 UI 效果不好，美化整体包括内部……太堆积了，而且角色卡上面的东西
 *     好多重复无用的……让一个人有 15 个亲人关系、大家族资料、战力第一，
 *     让他 UI 效果都很好、直观、好看、界面排版布局优秀。」
 *
 * 上一版为什么还是"堆积"：**一根到底的单列**。头部四个横条（头像+身份、
 * 画他提示词、角色 chips、世界开关）压在正文上面，正文里身份/位置又各写了一遍；
 * 一屏里能看见的东西太多，而真正想看的那张脸只有 44px。
 *
 * 这一版的容器换了：
 *
 *   ┌──────────┬──────────────────────────────────────┐
 *   │ 头像 3:4 │  此刻（五层属性，一格一层）            │
 *   │ 势力·境界 │  关系（图 + 一门几口 + 准确清单）      │
 *   │ 身份·年龄 │  物品栏（分栏，一格一件）              │
 *   │ ─ 名录 ─ │  本事 │ 来历                          │
 *   │ 世界开关  │  他自己那条线                         │
 *   └──────────┴──────────────────────────────────────┘
 *
 * 四条判据：
 *   ① 左栏只放**认人**的东西（脸、势力、境界、身份、名录），一辈子不滚动；
 *   ② 右栏按"一块内容一个卡"分块，横向用起来，纵向自然不堆；
 *   ③ 名字只在头部出现一次——左栏不再重复，头部也不重复身份；
 *   ④ 常驻横条从四条减到零条：画头像的提示词、世界开关、导入导出全收进左栏。
 *
 * 数据：GET/PATCH /api/game/saga/[sagaId]/characters；背包来自当前会话 items（owner 匹配）。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/ui/icons";
import { toastError, toastSubtle, confirmDialog } from "@/components/ui/toast";
import { word } from "@/core/game/power-panel";
import { CharacterSheetView, type TownSheetFields } from "./CharacterSheetView";
import { Figure, NameGlyph } from "@/components/game/NameGlyph";
import { looksLikePersonName } from "@/core/game/character-admission";
import { dossierMatch, visiblePack, type CardItem } from "@/core/game/character-dossier";
import { ageMark } from "./role-age";
import styles from "./CharacterDossier.module.css";
import { normalizeGender } from "@/core/game/character-gender";
import { ensureCharacterGender, genderProbeRetryable } from "@/core/game/character-gender-client";
import {PortraitStudio} from "./PortraitStudio";
import { onLedgerChanged } from "@/core/game/ledger-bus";
import { ImageLightbox, type LightboxPayload } from "./ImageLightbox";
import { fixedPortraitOf, residentPortraitUrl } from "@/core/game/portrait-library";

export interface CharacterSheet extends TownSheetFields {
  isTownNpc?: boolean;
  streetId?: string;
  /**
   * 他自己记下的经历（2026-11-30）。
   * 章纲是客观台账，这是「他用自己的话记的那一条」——第一人称、带口气、只给他本人看。
   */
  experiences?: Array<{ chapter: number; round?: number; text: string; at?: string }>;
  name: string;
  role?: string;
  title?: string;
  age?: string | number;
  /** 性别：优先读取已确认的值；未写时由后端依档案/立绘核对写回（高/中置信才落账），玩家随时可改。 */
  gender?: string;
  appearance?: string;
  personality?: string;
  /** 说话方式：他开口时的语气/用词/习惯（如「短句、爱反问、从不叫全名」），聊天与正文共用 */
  speech?: string;
  /**
   * 三行人格锚（2026-11-23）：决定"他是不是他本人"。
   * want 此刻最想要什么 / fear 最不愿被提什么 / toward 对玩家什么态度。
   * 三行都空 = 不生效（不会自动编，编了模型会演一个假秘密）。
   */
  core?: { want?: string; fear?: string; toward?: string };
  /** 长期记忆：模型写的第一人称自述（不可手改，2026-11-30 用户令「只保留 LLM 的」） */
  memory?: string;
  background?: string;
  abilities?: string[];
  /** 兵刃 / 法宝（2026-12-05）：战斗时可直接调用 */
  weapons?: string[];
  /** 招式 / 功法（2026-12-05）：战斗时按这些出招，未收录的只能临场发挥 */
  moves?: string[];
  status?: { hp?: number; spirit?: number; injury?: string; mood?: string; location?: string };
  /** 势力 / 门派 / 阵营（2026-11-27）：他跟谁一伙 */
  faction?: string;
  /** 境界 / 修为 / 官阶（2026-11-27）：这个世界怎么衡量强弱 */
  realm?: string;
  relations?: Array<{ name: string; relation: string; level?: number; kind?: "kin" | "close" | "other" }>;
  /** 家庭系统写入的只读关联与当前立绘阶段。 */
  family?: { childId?: string; parents?: string[]; birthDay?: number; stage?: string; age?: number; avatarKey?: string; avatarVersion?: number };
  notes?: string;
  isPlayer?: boolean;
  /** 头像版本号（导入或 AI 生成后 +1，前端用它做图片缓存失效；图片本体在 data/avatars/） */
  avatarVersion?: number;
  /** 衣柜生成的最新整体穿搭立绘（自动同步到此，角色卡「全身」模式实时显示） */
  latestOutfitShot?: { url: string; key: string; at?: number; look?: string };
  /** 标记（鬼谷「标记」的等价物）：名录里加星，找人不累 */
  marked?: boolean;
  /** 玩家自己定义的关系（「我和他是什么关系」，写进档案 AI 也看见） */
  relationNote?: string;
  /** 退场死亡：名录垫后，卡仍可打开（character-admission.ts） */
  dead?: boolean;
  exitRound?: number;
  /** 显式别名（2026-11-26）：正文点到别名时定向到本卡；不填=不给语义定向 */
  aliases?: string[];
  /** 探查所得（inspect 路由写入）：看清过的东西永久知情 */
  revealed?: {
    insight?: string;
    inventory?: Array<{ name: string; desc?: string; round?: number }>;
  };
  /** 让他自己过日子（默认关）：关着一次模型都不调 */
  live?: boolean;
  /** 他上一拍做了什么（引擎写，卡上显示一行） */
  lastAct?: { line: string; round: number };
  /** 他手上正在办的那件事（引擎每轮推一格，零模型；办成后东西进他的个人背包） */
  pursuit?: {
    what: string;
    step: number;
    of: number;
    since: number;
    place?: string;
    yield?: { name: string; category: string; note?: string };
  };
  /** 他干成过的事（引擎写，最多 8 条） */
  deeds?: Array<{ round: number; text: string }>;
  /** 他这一世：与主视角同一条管线写的正文，章节名就是他的传记目录 */
  chapters?: Array<{ title: string; round: number; text: string }>;
  updatedAt?: string;
}

/** 城镇立绘是本地静态素材。头像和衣柜各自优先保留玩家的图。 */
export function sheetPortrait(sheet: CharacterSheet | null, mode: "avatar" | "fullbody", avatarUrl: string) {
  const portrait = typeof sheet?.portrait === "string" ? sheet.portrait : "";
  const townUrl = /^\/weaver\/ward\/city\/(?:fe)?male-[0-5]\.webp$/.test(portrait) ||
    (sheet?.origin === "town-night" && /^\/weaver\/ward\/night\/portrait-[a-z]+\.webp$/.test(portrait)) ? portrait : "";
  const outfit = mode === "fullbody" ? sheet?.latestOutfitShot?.url : "";
  const fixed = !avatarUrl ? fixedPortraitOf(sheet?.name) : "";
  const url = outfit || avatarUrl || fixed || townUrl || residentPortraitUrl(sheet?.name, sheet);
  return { url, outfit: !!outfit, town: !!townUrl && townUrl === url };
}

type SheetItem = CardItem;

interface Props {
  sagaId: string;
  sessionId?: string | null;
  open: boolean;
  initialName: string | null;
  isPlayerView: boolean;
  /** 当前会话全部物品（用于按 owner 过滤出个人背包） */
  items: SheetItem[];
  onClose: () => void;
  /** 换人成功后通知父级刷新（playAsName 变了） */
  onPlayAsChanged?: (name: string) => void;
  /** 主角是否已死（服务端权威）——换人只在此为真时开放，2026-11-26 */
  protagonistDead?: boolean;
  /** 死亡抉择：接受死亡转目送视角 / 换扮演他人，都由父级走服务端闸门 */
  onDeathChoice?: (mode: "accept-death" | "take-over", target?: string) => void;
  /** 把「使用某物品」作为一次行动发出 */
  onUseItem?: (itemName: string) => void;
  /** 移出人物后通知父级重拉（名录/此身人物一起刷新） */
  onRosterChanged?: () => void;
  /**
   * 角色卡总线的兜底档案（v3.68.0）：任务区/互动面板点开一个还没入库的对接人时，
   * 用它先展示这个人的卡，**绝不回退到别人的卡**；已入库的档案永远优先。保存后走原有 PATCH 入库。
   */
  fallbackSheet?: Record<string, unknown> | null;
  /** v3.92.0：从右栏「记录」跳进来时直接切到指定页签（如 exp=记忆） */
  focusTab?: "attr" | "skill" | "bag" | "social" | "life" | "exp" | null;
  /** 每次跳转递增的序号：同一个人再点一次也能重新触发 */
  focusNonce?: number;
}

/** 现场身份和正式名册分别挂载，避免上一张卡的数据、编辑状态及请求跨来源复用。 */
export function CharacterSheetPanel(props: Props) {
  const fb = props.fallbackSheet;
  if (fb?.encounterView !== true) return <SheetBody key="roster" {...props} />;
  if (!props.open || !props.initialName || fb.name !== props.initialName) return null;
  const source = typeof fb.actorId === "string" ? fb.actorId : "unbound";
  const fieldCard: CharacterSheet = {
    name: props.initialName,
    role: typeof fb.role === "string" ? fb.role : "",
    gender: typeof fb.gender === "string" ? fb.gender : "",
    age: typeof fb.age === "number" ? fb.age : undefined,
    appearance: typeof fb.appearance === "string" ? fb.appearance : "",
    location: typeof fb.location === "string" ? fb.location : "",
    portrait: typeof fb.portrait === "string" && /^\/portraits\/ancient\/(?:spare-[a-z-]+|jiuniang|baiheng|xiaoman)\.webp$/.test(fb.portrait) ? fb.portrait : "",
  };
  return <SheetBody key={"field:" + props.sessionId + ":" + source} {...props} fieldCard={fieldCard}
    items={[]} fallbackSheet={null} protagonistDead={false} onUseItem={undefined} focusTab={null} />;
}

function SheetBody({
  sagaId, sessionId, open, initialName, isPlayerView, items, onClose, onUseItem,
  protagonistDead, onDeathChoice, onRosterChanged, fallbackSheet, focusTab, focusNonce, fieldCard,
}: Props & {fieldCard?: CharacterSheet}) {
  // 弹窗统一行为（2026-12-05）：ESC 与点击遮罩都能退出，不只靠右上角关闭按钮
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const [sheets, setSheets] = useState<Record<string, CharacterSheet>>({});
  const [playAsName, setPlayAsName] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(initialName);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<CharacterSheet | null>(null);
  // v3.69.0：性别可直接在角色卡上确认/修改；缺失时后端依档案自动核对一次
  const [genderSaving, setGenderSaving] = useState(false);
  const [genderProbingName, setGenderProbingName] = useState<string | null>(null);
  const genderTriedRef = useRef<Set<string>>(new Set());
  // 角色卡立绘模式：头像 / 全身（默认全身零裁切，记住用户偏好）
  const [failedFieldPortrait, setFailedFieldPortrait] = useState("");
  const [portraitMode, setPortraitMode] = useState<"avatar" | "fullbody">("fullbody");
  const [portraitFit, setPortraitFit] = useState<"contain" | "cover">("contain");
  const [portraitLightbox, setPortraitLightbox] = useState<LightboxPayload | null>(null);
  const [sheetRev, setSheetRev] = useState(0);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("storyloom_sheet_portrait_mode");
      if (saved === "avatar" || saved === "fullbody") setPortraitMode(saved);
      const savedFit = localStorage.getItem("storyloom_sheet_portrait_fit");
      if (savedFit === "contain" || savedFit === "cover") setPortraitFit(savedFit);
    } catch { /* ignore */ }
  }, []);
  const switchPortraitMode = (mode: "avatar" | "fullbody") => {
    setPortraitMode(mode);
    try { localStorage.setItem("storyloom_sheet_portrait_mode", mode); } catch { /* ignore */ }
  };
  const switchPortraitFit = (fit: "contain" | "cover") => {
    setPortraitFit(fit);
    try { localStorage.setItem("storyloom_sheet_portrait_fit", fit); } catch { /* ignore */ }
  };
  // 监听账本广播：衣柜换装立绘/穿脱变更后实时刷新角色卡
  useEffect(() => {
    if (!open || fieldCard) return;
    return onLedgerChanged((d) => {
      if (!d?.source || ["attire", "interact", "person", "market", "focus", "visible","card","world","action","game"].includes(d.source)) {
        setSheetRev((v) => v + 1);
      }
    });
  }, [open, fieldCard]);
  useEffect(() => {
    if (!open || fieldCard || !sagaId || sheetRev === 0) return;
    let active = true;
    fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters${sessionId ? "?sessionId="+encodeURIComponent(sessionId) : ""}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((cr) => {
        if (active && cr?.ok && cr.sheets && typeof cr.sheets === "object") {
          setSheets((prev) => ({ ...prev, ...(cr.sheets as Record<string, CharacterSheet>) }));
        }
      })
      .catch(() => { /* 读取失败，保留已显示的档案。 */ });
    return () => { active = false; };
  }, [open, sagaId, sheetRev,sessionId,fieldCard]);
  /** 世界开关（2026-11-27）：全开 = 角色卡上的每个人都过日子 */
  const [world, setWorld] = useState<{
    allLive: boolean;
    chaptersPerRound: number;
    infoFission?: boolean;
    biography?: { every: number; unit: "chapters" | "months" | "words"; maxEntries: number };
  }>({
    allLive: true,
    chaptersPerRound: 3,
    infoFission: false,
  });
  const [worldSaving, setWorldSaving] = useState(false);
  /** v3.38.0 个人传记设置（草稿）：每 N 章/月总结一次 · 传记最多留几条 */
  const [bioEvery, setBioEvery] = useState("3");
  const [bioUnit, setBioUnit] = useState<"chapters" | "months" | "words">("chapters");
  const [bioMax, setBioMax] = useState("20");
  const [bioSaving, setBioSaving] = useState(false);
  /** 名录的筛与分：把小说侧 CharacterList 那套（搜索 / 定位筛选 / 分组）搬过来。
      游戏本没有「主角/重要/配角/龙套」这种定位字段——role 是身份（铁匠、探子），
      所以筛的是更贴游戏的三件事：我 / 活着的人 / 已殁 / 手上有事。 */
  const [q, setQ] = useState("");
  const [scope, setScope] = useState("all");
  /** 名录底部的「+ 新建人物」 */
  const [addOpen, setAddOpen] = useState(false);
  const [addName, setAddName] = useState("");
  const [addBrief, setAddBrief] = useState("");

  useEffect(() => {
    if (!open || fieldCard) return;
    setName(initialName);
    let active = true;
    void (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters${sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ""}`);
        const data = await res.json();
        if (!active) return;
        if (!res.ok) throw new Error(data.error || "读取角色卡失败");
        const fetched = (data.sheets || {}) as Record<string, CharacterSheet>;
        const fb = fallbackSheet && typeof fallbackSheet === "object" ? fallbackSheet : null;
        const fbName = String(fb?.name || "").trim();
        const merged: Record<string, CharacterSheet> =
          fbName && initialName === fbName && !fetched[fbName]
            ? { ...fetched, [fbName]: { ...(fb as Partial<CharacterSheet>), name: fbName } }
            : fetched;
        setSheets(merged);
        setPlayAsName(data.playAsName || null);
        /**
         * 默认选中谁（2026-11-27 走查）：点「角色卡」进来是**空白**的——
         * 因为 `saga.playAsName` 常常是"主角"这个占位名，而卡上真正的名字是"沈观澜"，
         * `sheets["主角"]` 不存在，于是面板说"从上方选一个"。
         * 现在按「传进来的 → 当前扮演者 → 卡上一张」依次找一个**真实存在**的卡。
         */
        const bag = merged as Record<string, unknown>;
        const prefer = [initialName, data.playAsName, ...Object.keys(bag)].find(
          (n) => !!n && !!bag[n as string]
        );
        if (prefer) setName(prefer as string);
        if (data.world) {
          setWorld(data.world);
          const bio = data.world.biography;
          if (bio) {
            setBioEvery(String(bio.every ?? 3));
            setBioUnit(bio.unit === "months" ? "months" : bio.unit === "words" ? "words" : "chapters");
            setBioMax(String(bio.maxEntries ?? 20));
          }
        }
      } catch (e: any) {
        if (active) toastError(e.message || "读取角色卡失败");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [open, initialName, sagaId, sessionId, fallbackSheet, fieldCard]);

  useEffect(() => {
    if (!open) {
      setEditing(false); setForm(null);
      setQ(""); setScope("all");
      setGenderProbingName(null); genderTriedRef.current.clear();
    }
  }, [open]);

  const sheet: CharacterSheet | null = fieldCard ?? (name ? sheets[name] || { name } : null);

  // 阅读角色卡不触发模型。玩家可以直接选性别，或明确点按模型核对。
  const checkGender = () => {
    if (!open || !name || editing) return;
    const sh = sheets[name];
    if (!sh || normalizeGender(sh.gender)) return;
    const key = `${sagaId}:${name}`;
    if (genderTriedRef.current.has(key)) return;
    genderTriedRef.current.add(key);
    setGenderProbingName(name);
    void ensureCharacterGender(sagaId, name)
      .then((data) => {
        // v3.70.0：没问成（失败/回话读不懂/摘句对不上原文）不记成「问过了」，下次打开还能再问
        if (genderProbeRetryable(data)) { genderTriedRef.current.delete(key); return; }
        if (!data.ok || !data.gender || !normalizeGender(data.gender)) return;
        setSheets((prev) => {
          const cur = prev[name];
          if (cur && normalizeGender(cur.gender)) return prev; // 玩家/绘图已先写清，不回退
          const fresh = data.sheet && typeof data.sheet === "object" ? (data.sheet as Partial<CharacterSheet>) : {};
          return { ...prev, [name]: { ...(cur || { name }), ...fresh, name, gender: data.gender } };
        });
      })
      .catch(() => { genderTriedRef.current.delete(key); /* 核对失败不算错：保留手动确认，下次还能再问 */ })
      .finally(() => {
        genderTriedRef.current.delete(key);
        setGenderProbingName((cur) => (cur === name ? null : cur));
      });
  };

  /**
   * 个人背包：owner 匹配（空 owner 视为玩家）；货币单独归组。
   *
   * 看**别人**的背包要过一道可见性（2026-11-27 用户定）：背包系统是同一套，
   * 明面上的东西看得见，**藏着的看不见**——要探查过、或者有人点破，才会露出来。
   * 看自己的全看得见（自己怀里有什么，自己清楚）。
   */
  const { items: personalItems, concealed } = useMemo(() => {
    const known = name ? sheets[name]?.revealed?.inventory?.map(it => it.name?.trim()).filter(Boolean) : [];
    return visiblePack(items, name || "", playAsName, known);
  }, [items, name, playAsName, sheets]);

  /**
   * 分组（2026-11-27 修）：原来认不出的分类一律塞进「quest（任务道具）」——
   * 那是在给玩家编一个不存在的用途（"这是什么关键道具？"其实只是一把菜刀）。
   * 现在认不出就进「other / 杂物」，原样说明，不解释。
   */
  const grouped = useMemo(() => {
    const g: Record<string, SheetItem[]> = { consumable: [], equipment: [], quest: [], currency: [], other: [] };
    for (const it of personalItems) {
      const k = it.category && Object.hasOwn(g, it.category) ? it.category : "other";
      g[k].push(it);
    }
    return g;
  }, [personalItems]);

  const startEdit = () => {
    if (!sheet) return;
    setForm({
      ...sheet,
      abilities: [...(sheet.abilities || [])],
      weapons: [...(sheet.weapons || [])],
      moves: [...(sheet.moves || [])],
      status: { ...(sheet.status || {}) },
      relations: [...(sheet.relations || [])],
    });
    setEditing(true);
  };

  const save = async () => {
    if (!form || !name) return;
    const nextName = (form.name || "").trim() || name;
    setSaving(true);
    try {
      const res = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          ...(nextName !== name ? { renameTo: nextName } : {}),
          patch: form,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "保存失败");
      setSheets((prev) => {
        if (nextName === name) return { ...prev, [name]: data.sheet };
        const copy = { ...prev };
        delete copy[name];
        copy[nextName] = data.sheet;
        return copy;
      });
      if (nextName !== name) setName(nextName);
      setEditing(false);
      toastSubtle(nextName !== name ? `已改名为「${nextName}」。` : "角色卡已保存。后续每轮叙事均参考此档案。");
    } catch (e: any) {
      toastError(e.message || "保存失败");
    } finally {
      setSaving(false);
    }
  };

  /** 角色卡上的性别一键确认/修改：与「编辑档案」走同一个 PATCH，后续正文/立绘/互动模特读同一份档案。 */
  const saveGender = async (g: "女" | "男") => {
    if (!name || genderSaving) return;
    const curSh = sheets[name];
    if (normalizeGender(curSh?.gender) === g) return;
    const had = normalizeGender(curSh?.gender);
    setGenderSaving(true);
    try {
      const res = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, patch: { gender: g } }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "性别没改上");
      setSheets((prev) => ({
        ...prev,
        [name]: { ...(prev[name] || { name }), ...(data.sheet || {}), name, gender: g },
      }));
      toastSubtle(had ? `已把${name}的性别改为${g}。` : `已确认${name}是${g}角色；人体模特随之切换，之后仍可修改。`);
    } catch (e: any) {
      toastError(e.message || "性别没改上");
    } finally {
      setGenderSaving(false);
    }
  };

  /**
   * 移出人物（2026-12-05 用户令）：「人物里头都掺进了什么东西」——
   * 规则/地点/概念被误建成人时，能从名录直接清掉，而不是只能忍着。
   * 只删人物档案与快照角色，不动世界卡；当前扮演者不能删。
   */
  const removePerson = async () => {
    if (!name || name === playAsName) return;
    const ok = await confirmDialog({
      title: `把「${name}」移出人物名录？`,
      description: "如果它本来是规则、地点或物品，被误建成了人物，用这个清理。不会删除同名的世界卡。",
      confirmText: "移出人物",
      cancelText: "保留",
    });
    if (!ok) return;
    try {
      const res = await fetch(
        `/api/game/saga/${encodeURIComponent(sagaId)}/characters?name=${encodeURIComponent(name)}`,
        { method: "DELETE" },
      );
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "移出失败");
      setSheets((prev) => {
        const copy = { ...prev };
        delete copy[name];
        return copy;
      });
      toastSubtle(`已把「${name}」移出人物名录。`);
      setName(null);
      onClose();
      onRosterChanged?.();
    } catch (e: any) {
      toastError(e?.message || "移出失败");
    }
  };

  /**
   * 「让他自己过日子」开关（2026-11-23）。
   *
   * 只改一个字段，不进编辑态：这个开关的意义就是"随时能关"——
   * 逼玩家进表单、改一堆、再保存，等于把成本加在关掉它这件事上。
   */
  const [liveSaving, setLiveSaving] = useState(false);
  const toggleLive = async (next: boolean) => {
    if (!name || liveSaving) return;
    setLiveSaving(true);
    try {
      const res = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, patch: { live: next } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "没改上");
      setSheets((prev) => ({ ...prev, [name]: data.sheet }));
      toastSubtle(next
        ? `${name}已进入自主生活：推进时可能产生自己的行动`
        : `${name}不再自己行动`);
    } catch (e: any) {
      toastError(e.message || "没改上");
    } finally {
      setLiveSaving(false);
    }
  };

  /**
   * 让他自己把空着的档案补齐（2026-11-27）。
   *
   * 用户原话：「不一定需要理解，LLM 应该有基础构筑」——所以势力、境界、外貌、
   * 性格、来历、家族关系这些，玩家不必逐格手填；他按这个世界给自己长出来一份，
   * 玩家再改。**只补空白，不覆盖已经写下的。**
   */
  const [autofilling, setAutofilling] = useState(false);
  /**
   * 补全整个名册（2026-12-12 用户令「游戏模式也要一键补充填表」）。
   *
   * 单卡补全是「我想给这个人补」，名册补全是「这一本里缺角的都补上」——
   * 后者不该让人一张张点。判据在后端与引擎同源（emptyFields），这里只管发起与回执。
   */
  const [bulkFilling, setBulkFilling] = useState(false);
  const [bulkMsg, setBulkMsg] = useState("");
  const bulkFill = async () => {
    if (bulkFilling) return;
    setBulkFilling(true);
    setBulkMsg("正在按批次补全缺角档案…");
    try {
      const res = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters/autofill-all`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(playAsName ? { playAs: playAsName } : {}) }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "批量补全失败");
      setBulkMsg(String(data.message || "完成"));
      toastSubtle(String(data.message || "完成"));
      // 名单变了才重拉，避免把玩家正在编辑的表单冲掉
      const r = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters`);
      if (r.ok) {
        const d = await r.json();
        if (d?.sheets) setSheets(d.sheets);
      }
      onRosterChanged?.();
    } catch (e: any) {
      setBulkMsg("");
      toastError(e?.message || "批量补全失败");
    } finally {
      setBulkFilling(false);
    }
  };
  const autofill = async (hint?: string) => {
    if (!name || autofilling) return;
    setAutofilling(true);
    try {
      const res = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters/autofill`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, ...(hint?.trim() ? { hint: hint.trim() } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "补全失败");
      setSheets((prev) => ({ ...prev, [name]: data.sheet }));
      toastSubtle(data.message || "按这个世界补齐了");
    } catch (e: any) {
      toastError(e.message || "补全失败");
    } finally {
      setAutofilling(false);
    }
  };

  const [redraw,setRedraw]=useState("")
  useEffect(()=>{setRedraw("")},[open,name,sagaId])
  /**
   * 补全档案的确认态（2026-12-02 用户令「不知道要补哪里→智能检测；要确认态+提示词」）：
   * 与后端同一张字段清单，缺哪几样摆出来给人看——补的是设定，按钮写清楚。
   */
  const AF_FIELDS: Array<{ key: string; label: string }> = [
    { key: "role", label: "身份" },
    { key: "title", label: "称谓" },
    { key: "age", label: "年龄" },
    { key: "gender", label: "性别" },
    { key: "faction", label: "势力" },
    { key: "realm", label: "境界" },
    { key: "appearance", label: "外貌" },
    { key: "personality", label: "性格" },
    { key: "background", label: "来历" },
    { key: "notes", label: "备注" },
  ];
  const afFieldsRef = useRef(AF_FIELDS);
  const missingFields = useMemo(() => {
    const sh = (sheet || {}) as Record<string, unknown>;
    return afFieldsRef.current
      .filter((f) => {
        const v = sh[f.key];
        if (f.key === "gender") return !normalizeGender(v);
        return !v || (typeof v === "string" && !v.trim());
      })
      .map((f) => f.label);
  }, [sheet]);
  const [afOpen, setAfOpen] = useState(false);
  const [afHint, setAfHint] = useState("");
  /**
   * 换人（2026-11-26 重做）：不再自己 PATCH playAsName 瞬间换人——那是 bug。
   * 统一交给父级走服务端闸门：主角没死会拒，死了才换且自动切下一章。
   */
  const switchTo = () => {
    if (!name || !protagonistDead) return;
    onDeathChoice?.("take-over", name);
  };

  /**
   * 世界开关（2026-11-27 用户定：「可以设置全开，只要是角色卡」）。
   * 全开 = 角色卡上的每个人都过日子（零模型每轮推进，够格的人写章）；
   * 关掉 = 只有自己开了「他自己会动」的人才动。
   */
  const toggleWorld = async (next: boolean) => {
    if (worldSaving) return;
    setWorldSaving(true);
    const optimistic = { ...world, allLive: next };
    setWorld(optimistic);
    try {
      const res = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ world: { allLive: next } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "没改上");
      if (data.world) setWorld(data.world);
      toastSubtle(next
        ? "全城人物均已进入自主运转，各自生活。"
        : "只留下自己开了「他自己会动」的人");
    } catch (e: any) {
      setWorld((w) => ({ ...w, allLive: !next }));
      toastError(e.message || "没改上");
    } finally {
      setWorldSaving(false);
    }
  };

  /**
   * 信息裂变（v3.58.0 斯瑞定）：默认关——NPC 不主动四处传音；
   * 开着才让世界动静 NPC 每拍自写 0–3 条传音、怨气传话至多 4 路、聊天时顺嘴向第三人透露。
   * 关着时玩家仍可「托ta传音打听」（每轮至多 1 次，见 ChatCenter）。
   */
  const toggleFission = async (next: boolean) => {
    if (worldSaving) return;
    setWorldSaving(true);
    const prevWorld = world;
    const optimistic = { ...world, infoFission: next };
    setWorld(optimistic);
    try {
      const res = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ world: { infoFission: next } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "没改上");
      if (data.world) setWorld(data.world);
      toastSubtle(next
        ? "信息裂变已开：NPC 会自发四处传音、传话（每拍额外调用，费 token）。"
        : "信息裂变已关：NPC 不再主动传音。");
    } catch (e: any) {
      setWorld(prevWorld);
      toastError(e.message || "没改上");
    } finally {
      setWorldSaving(false);
    }
  };

  /**
   * 个人传记设置（v3.38.0 用户定）：
   * 「三章内传音都记住，每三章总结一次；传记收录 20 条 = 20×3 = 60 章内容；每几个月总结也可以设置」。
   */
  const saveBiography = async () => {
    if (bioSaving) return;
    const every = Math.max(1, Math.min(24, Math.floor(Number(bioEvery)) || 3));
    const maxEntries = Math.max(1, Math.min(80, Math.floor(Number(bioMax)) || 20));
    setBioSaving(true);
    const prevWorld = world;
    const optimistic = { ...world, biography: { every, unit: bioUnit, maxEntries } };
    setWorld(optimistic);
    try {
      const res = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ world: { biography: { every, unit: bioUnit, maxEntries } } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "没改上");
      if (data.world) setWorld(data.world);
      setBioEvery(String(every));
      setBioMax(String(maxEntries));
      const unitLabel = bioUnit === "months" ? "个故事月" : bioUnit === "words" ? "万字" : "节/章";
      toastSubtle(`传记设置已保存：每 ${every} ${unitLabel}总结一次，最多收录 ${maxEntries} 条`);
    } catch (e: any) {
      setWorld(prevWorld);
      toastError(e.message || "没改上");
    } finally {
      setBioSaving(false);
    }
  };

  /**
   * 建一个人：先落一张空卡，再让模型按你那一句话把设定写出来（2026-11-27 用户定）。
   * 空态和名录底部两处共用——两边各写一遍，迟早一处会忘了带 prompt。
   */
  const createPerson = async (newName: string, prompt: string, opts?: { protagonist?: boolean }) => {
    try {
      const res = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        // 第一张卡才是主角；后面新建的都是这个世界里的人，不抢主角位
        body: JSON.stringify({ name: newName, patch: opts?.protagonist ? { role: "主角" } : {} }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "创建失败");
      setSheets((prev) => ({ ...prev, [newName]: data.sheet }));
      setName(newName);
      setEditing(false);
      setAutofilling(true);
      try {
        const fr = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters/autofill`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: newName, ...(prompt ? { prompt } : {}) }),
        });
        const fd = await fr.json();
        if (fr.ok && fd.sheet) {
          setSheets((prev) => ({ ...prev, [newName]: fd.sheet }));
          toastSubtle(fd.message || `已创建《${newName}》并按描述生成设定`);
        } else {
          toastSubtle(`已创建《${newName}》，设定未补全；可在角色卡使用「补全档案」`);
        }
      } finally {
        setAutofilling(false);
      }
    } catch (e: any) {
      toastError(e.message || "创建失败");
    }
  };

  const exportCards = async () => {
    try {
      const r = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters/bulk`);
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error || "导出失败");
      const blob = new Blob([JSON.stringify(d.sheets || [], null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${(d.sagaTitle || "角色卡").replace(/[\\/:*?"<>|]/g, "_")}-角色卡.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      toastSubtle(`已导出 ${d.count || 0} 张角色卡`);
    } catch (e: any) {
      toastError(e?.message || "导出失败");
    }
  };

  const importCards = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : parsed?.sheets;
      if (!Array.isArray(list) || !list.length) throw new Error("文件里没有角色卡数组");
      const r = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters/bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sheets: list }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error || "导入失败");
      toastSubtle(d.message || "已导入");
      const rr = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters`);
      const dd = await rr.json();
      if (rr.ok) setSheets(dd.sheets || {});
    } catch (err: any) {
      toastError(err?.message || "导入失败");
    }
  };

  if (!open) return null;

  /**
   * 名录只列人（2026-12-05 用户令）：「规矩」「明白了」这种规则/应答词曾被建成本，
   * 混进人物名录后看着像 AI 把设定当成了人。已有档案不删（数据还在），
   * 只是不再占人物名录的位置；当前扮演者永远保留。
   * 改名残留（旧名与新名背景相同、旧名不是当前扮演者）也在这里隐去。
   */
  const playerBg = String(sheets[playAsName || ""]?.background || "").slice(0, 80);
  const roster = Object.keys(sheets).filter((n) => {
    if (n === playAsName || sheets[n]?.isPlayer) return true;
    // 已入档的城镇人物和家人有独立身份，不受职业称谓或相似小传的误筛影响。
    if (sheets[n]?.isTownNpc || sheets[n]?.streetId || sheets[n]?.family?.childId) return true;
    if (playerBg && String(sheets[n]?.background || "").slice(0, 80) === playerBg) return false;
    return looksLikePersonName(n) && /[\u4e00-\u9fa5A-Za-z]/.test(n) && !/^(角色|位姑娘)$/.test(n);
  });
  const visibleNames = roster.filter(n => {
    const sh = sheets[n];
    if (scope === "marked" && !sh?.marked) return false;
    if (scope === "busy" && (!sh?.pursuit || sh.dead)) return false;
    if (scope === "dead" && !sh?.dead) return false;
    return dossierMatch({ ...sh, name: n }, q);
  });
  /** 名册只排一次：我 → 在世 → 已殁；同组按名字。不再按势力分组，避免一屏三段组头。
      注意：这里不能放 useMemo——上面 `if (!open) return null` 之后再加 hook 会触发 React #310。 */
  const orderedNames = [...visibleNames].sort((a, b) => {
    const sa = sheets[a];
    const sb = sheets[b];
    const keyword = q.trim().toLowerCase();
    if (keyword && (a.toLowerCase() === keyword) !== (b.toLowerCase() === keyword)) {
      return a.toLowerCase() === keyword ? -1 : 1;
    }
    if (a === playAsName) return -1;
    if (b === playAsName) return 1;
    if (!!sa?.dead !== !!sb?.dead) return sa?.dead ? 1 : -1;
    if (!!sa?.marked !== !!sb?.marked) return sa?.marked ? -1 : 1;
    return a.localeCompare(b, "zh");
  });
  const isSelf = !!name && name === playAsName;

  return (
    /* 遮罩与面板底色（2026-11-27 真机）：
       原来遮罩是 bg-black/45，面板本体是 --nv-surface-1（半透明语义色）——
       纸本下两层叠起来就是"整页压暗 + 底下的正文透上来"，正文与面板文字糊成一片。
       遮罩改用全站同一个 --nv-veil（纸本是暖纱），面板换成实底纸色。 */
    <div className="fixed inset-0 z-[1950] flex items-center justify-center bg-[var(--nv-veil)] p-3" onClick={onClose}>
      <div
        className="nv-sheet flex h-[88vh] max-h-[880px] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--nv-border-2)] bg-[var(--nv-abyss)] shadow-2xl"
        role="dialog" aria-modal="true" aria-label={name ? name + "的角色卡" : "角色卡"}
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── 头部：只放名字与动作。身份/位置不在这儿重复（左栏与右栏各有归属） ── */}
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--nv-border-2)] px-4 py-2.5">
          <h3 className="min-w-0 truncate text-[17px] font-bold tracking-wide text-[var(--nv-text-primary)]">
            {name || "角色卡"}
          </h3>
          {isSelf && (
            <span className="shrink-0 rounded-full bg-[var(--nv-primary)]/12 px-2 py-0.5 text-[11.5px] font-medium text-[var(--nv-primary)]">
              当前扮演
            </span>
          )}
          {sheet?.dead && (
            <span className="shrink-0 rounded-full bg-[var(--nv-danger)]/12 px-2 py-0.5 text-[11.5px] text-[var(--nv-danger)]">
              已殁
            </span>
          )}
          {!fieldCard && sheet && !editing && (
            <span
              role="group"
              aria-label="角色卡性别（可改）"
              data-testid="sheet-gender-quick"
              title="点「女」或「男」直接确认/修改；互动人体模特与后续叙事读的都是这份档案"
              className="ml-1 flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--nv-border-2)] bg-[var(--nv-surface-1)]/70 p-0.5 text-[11.5px]"
            >
              <span className="px-1.5 text-[var(--nv-text-tertiary)]">性别</span>
              {(["女", "男"] as const).map((g) => {
                const on = normalizeGender(sheet.gender) === g;
                return (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={on}
                    disabled={genderSaving}
                    onClick={() => void saveGender(g)}
                    className={`rounded-full px-2 py-0.5 font-medium transition-colors disabled:opacity-60 ${
                      on
                        ? "bg-[var(--nv-primary)] text-[var(--nv-on-primary,#fff)] shadow-sm"
                        : "text-[var(--nv-text-secondary)] hover:bg-[var(--nv-surface-3)]"
                    }`}
                  >
                    {g}
                  </button>
                );
              })}
              {!normalizeGender(sheet.gender) && (
                <span className="px-1 text-[var(--nv-text-tertiary)]">
                  {genderProbingName === name ? "核对中…" : "待确认"}
                  <button type="button" className="ml-1 underline" disabled={!!genderProbingName || editing}
                    title="仅在点击后调用模型，也可以直接选性别" onClick={checkGender}>
                    AI 核对（耗额度）
                  </button>
                </span>
              )}
              {normalizeGender(sheet.gender) === "其他" && (
                <span className="px-1 text-[var(--nv-text-tertiary)]">其他</span>
              )}
            </span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            {!fieldCard && !editing && (
              <button
                onClick={startEdit}
                className="rounded-lg border border-[var(--nv-border-2)] px-2.5 py-1 text-[12px] text-[var(--nv-text-secondary)] hover:border-[var(--nv-border-3)] hover:text-[var(--nv-text-primary)]"
              >
                编辑档案
              </button>
            )}
            {!fieldCard && !editing && name && name !== playAsName && (
              <button
                onClick={() => void removePerson()}
                title="如果它不是人物（规则/地点/概念被误建），从这里移出；不动世界卡"
                className="rounded-lg border border-[var(--nv-danger)]/30 px-2.5 py-1 text-[12px] text-[var(--nv-danger)] hover:bg-[var(--nv-danger)]/10"
              >
                移出人物
              </button>
            )}
            <button
              onClick={onClose}
              aria-label="关闭角色卡"
              className="rounded-lg p-1.5 text-[var(--nv-text-muted)] hover:bg-[var(--nv-surface-3)] hover:text-[var(--nv-text-primary)]"
            >
              <Icon name="x" size={15} />
            </button>
          </span>
        </div>

        <div className="flex min-h-0 flex-1">
          {/* ── 左栏：认人的东西。不滚、不重复、不抢正文 ── */}
          <aside className="hidden w-[292px] shrink-0 overflow-y-auto border-r border-[var(--nv-border-2)] bg-[var(--nv-surface-1)]/40 px-3.5 py-3.5 md:flex md:flex-col [&>*]:shrink-0">
            {roster.length > 0 && (
              <div className={`${styles.lookup} order-first`}>
                <input type="search" value={q} onChange={e => setQ(e.target.value)}
                  placeholder="搜名字 / 身份 / 势力 / 位置"
                  title="可搜别名、称号、关系，用空格组合多个条件。回车打开首项"
                  aria-label="搜索角色"
                  onKeyDown={e => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing && orderedNames.length) {
                      setName(orderedNames[0]); setEditing(false);
                    }
                  }}/>
                <select aria-label="筛选人物" value={scope} onChange={e => setScope(e.target.value)}>
                  <option value="all">全部</option><option value="marked">星标</option>
                  <option value="busy">办事中</option><option value="dead">已殁</option>
                </select>
              </div>
            )}
            {/* 顶部一键切换：头像 / 全身（记住偏好） */}
            <div className="mb-1.5 flex items-center justify-between gap-1">
              <div className="flex flex-1 rounded-lg border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] p-0.5" role="tablist" aria-label="立绘显示模式">
                <button
                  type="button"
                  role="tab"
                  aria-selected={portraitMode === "avatar"}
                  data-portrait-mode="avatar"
                  onClick={() => switchPortraitMode("avatar")}
                  className={`flex-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${portraitMode === "avatar" ? "bg-[#9b3a2c] text-white" : "text-[var(--nv-text-tertiary)] hover:text-[var(--nv-text-primary)]"}`}
                >
                  头像
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={portraitMode === "fullbody"}
                  data-portrait-mode="fullbody"
                  onClick={() => switchPortraitMode("fullbody")}
                  className={`flex-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${portraitMode === "fullbody" ? "bg-[#9b3a2c] text-white" : "text-[var(--nv-text-tertiary)] hover:text-[var(--nv-text-primary)]"}`}
                >
                  全身
                </button>
              </div>
              {portraitMode === "fullbody" && (
                <button
                  type="button"
                  title="切换裁切机位：完整零裁切 / 竖幅满框"
                  onClick={() => switchPortraitFit(portraitFit === "contain" ? "cover" : "contain")}
                  className="shrink-0 rounded border border-[var(--nv-border-2)] px-1.5 py-0.5 text-[10px] text-[var(--nv-text-tertiary)] hover:text-[var(--nv-text-primary)]"
                >
                  {portraitFit === "contain" ? "全幅" : "满框"}
                </button>
              )}
            </div>
            {/* 脸/全身立绘：支持联动衣柜生成的最新穿搭全身立绘 */}
            {(() => {
              const avatarUrl = sheet?.avatarVersion && name
                ? `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}&v=${sheet.avatarVersion}`
                : "";
              const { url: activePortraitUrl, outfit: isShowingOutfit, town } = fieldCard ? {url:fieldCard.portrait || "",outfit:false,town:true} : sheetPortrait(sheet, portraitMode, avatarUrl);
              if (fieldCard && (!activePortraitUrl || failedFieldPortrait === activePortraitUrl))
                return (
                  <div aria-label={fieldCard.name + "的姓名占位"} className="aspect-[3/4] w-full overflow-hidden rounded-xl">
                    <NameGlyph name={fieldCard.name} kind="person" shape="frame" size={66} />
                  </div>
                );
              const preview = () => setPortraitLightbox({
                url: activePortraitUrl,
                title: `${name}${isShowingOutfit ? " · 全身穿搭立绘" : town ? " · 城镇立绘" : " · 角色头像"}`,
                description: isShowingOutfit ? sheet?.latestOutfitShot?.look : town ? sheet?.background || sheet?.profile : sheet?.appearance,
              });
              return (
                <div className="relative">
                  <button
                    onClick={activePortraitUrl?preview:()=>setRedraw(name||"")}
                    onErrorCapture={fieldCard ? () => setFailedFieldPortrait(activePortraitUrl) : undefined}
                    disabled={!name}
                    title={activePortraitUrl?"放大查看立绘":"绘制立绘"}
                    className="group relative block w-full overflow-hidden rounded-xl border border-[var(--nv-border-2)] bg-[#f4ece0] shadow-[inset_0_1px_0_rgba(255,255,255,.45),0_14px_30px_-20px_rgba(0,0,0,.45)] disabled:opacity-60"
                  >
                    {activePortraitUrl && name ? (
                      <Figure
                        src={activePortraitUrl}
                        name={name}
                        alt={isShowingOutfit ? `${name} 的全身穿搭立绘` : town ? `${name}的城镇立绘` : `${name} 的头像`}
                        shape="frame"
                        imgClassName={
                          portraitMode === "fullbody"
                            ? portraitFit === "contain"
                              ? "aspect-[3/4] w-full object-contain bg-[#f4ece0]"
                              : "aspect-[3/4] w-full object-cover object-top"
                            : "aspect-[3/4] w-full object-cover object-top"
                        }
                      />
                    ) : (
                      <span className="relative block aspect-[3/4] w-full overflow-hidden">
                        <NameGlyph name={name || "?"} kind="person" shape="frame" size={66} />
                        <span className="absolute inset-x-0 bottom-2 text-center font-[var(--zm-kai,serif)] text-[10.5px] tracking-[0.18em] text-black/50">
                          点一下，绘一张立绘
                        </span>
                        <i className="absolute left-1.5 top-1.5 h-3 w-3 border-l-2 border-t-2 border-[rgba(155,58,44,.4)]" />
                        <i className="absolute bottom-1.5 right-1.5 h-3 w-3 border-b-2 border-r-2 border-[rgba(155,58,44,.4)]" />
                        <i className="absolute left-1.5 top-0 flex items-center gap-1 rounded-b-md bg-black/35 px-1.5 py-0.5 text-[10.5px] tracking-wider text-white/80">
                          {isSelf ? "当前扮演" : sheet?.dead ? "已殁" : "在世"}
                        </i>
                      </span>
                    )}
                    {isShowingOutfit && (
                      <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-[#9b3a2c]/90 px-1.5 py-0.5 text-[9.5px] text-white">
                        换装立绘
                      </span>
                    )}
                    <span className="absolute inset-x-0 bottom-0 bg-black/55 py-0.5 text-center text-[10.5px] text-white opacity-0 transition-opacity group-hover:opacity-100">
                      {activePortraitUrl?"放大查看":"绘立绘"}
                    </span>
                  </button>
                  {activePortraitUrl && name && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        preview();
                      }}
                      title="放大查看立绘"
                      aria-label="放大查看立绘"
                      className="absolute right-1.5 top-1.5 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white hover:bg-black/75"
                    >
                      放大
                    </button>
                  )}
                </div>
              );
            })()}

            {!fieldCard && <>
            <button type="button" disabled={!name} onClick={()=>setRedraw(name||"")}
              className="mt-2 w-full rounded-lg border border-[#b9916c] bg-[#fff7e8] px-2 py-1.5 text-xs text-[#793827] hover:bg-[#f2e4cb]">
              {sheet?.avatarVersion||sheet?.portrait?"重绘立绘":"绘制立绘"} · 提示词
            </button>
            {sheet?.family?.childId&&<p className="mt-1 text-xs">按当前年龄阶段单独保存，保留旧阶段画像。</p>}
            {redraw&&redraw===name&&sheet&&<PortraitStudio key={sagaId+name} sagaId={sagaId} sheet={sheet}
              current={sheetPortrait(sheet,"avatar",sheet.avatarVersion?`/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}&v=${sheet.avatarVersion}`:"").url}
              close={()=>setRedraw("")} onSaved={data=>{
                setSheets(prev=>({...prev,[name]:{...prev[name],name,avatarVersion:data.avatarVersion,avatarPrompt:data.avatarPrompt,...(data.gender ? { gender: String(data.gender) } : {})}}))
                switchPortraitMode("avatar")
                toastSubtle(data.genderInferred?"立绘已保存，已核对档案性别":"立绘与提示词已保存")
              }}/>}
            {/* 人物速览：左栏不再只有一张脸和名单，一行能认出「他是谁、跟谁、多强」 */}
            {sheet && (
              <div className={styles.identity}>
                <strong>{sheet.role || sheet.title || sheet.faction || "身份未录"}</strong>
                <span>{ageMark(sheet.family?.age ?? sheet.ageYears ?? sheet.age)}</span>
                {(sheet.realm || sheet.status?.location || sheet.location || (sheet.faction && (sheet.title || sheet.role))) &&
                  <small>{[...new Set([sheet.role || sheet.title ? sheet.faction : "", sheet.realm, sheet.status?.location || sheet.location].filter(Boolean))].join(" · ")}</small>}
              </div>
            )}

            <button
              onClick={() => setAfOpen((v) => !v)}
              disabled={autofilling}
              className="mt-2 w-full rounded-lg border border-dashed border-[var(--nv-border-2)] py-1 text-[11.5px] text-[var(--nv-text-muted)] hover:border-[var(--nv-creative)]/45 hover:text-[var(--nv-text-secondary)] disabled:opacity-50"
            >
              {autofilling
                ? "正在补全档案…"
                : missingFields.length
                  ? `补全档案（缺 ${missingFields.length} 样：${missingFields.slice(0, 3).join("、")}${missingFields.length > 3 ? "…" : ""}）`
                  : "补全档案（设定已齐）"}
            </button>
            {afOpen && (
              <div className="mt-1 rounded-lg border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)]/60 px-2 py-1.5">
                <p className="text-[11px] leading-snug text-[var(--nv-text-tertiary)]">
                  {missingFields.length
                    ? `智能检测：缺 ${missingFields.join("、")}——只补空白，已填的不动。`
                    : "设定已齐。没有空白项就不动这张卡。"}
                </p>
                <div className="mt-1 flex items-center gap-1">
                  <input
                    value={afHint}
                    onChange={(e) => setAfHint(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !autofilling && name) void autofill(afHint);
                    }}
                    placeholder="想往哪个方向补？可空：冷峻刀客，出身将门"
                    className="min-w-0 flex-1 rounded border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-1.5 py-0.5 text-[11.5px] text-[var(--nv-text-primary)] outline-none focus:border-[var(--nv-creative)]/50"
                  />
                  <button
                    onClick={() => void autofill(afHint)}
                    disabled={autofilling || !name}
                    className="shrink-0 rounded border border-[var(--nv-creative)]/50 px-1.5 py-0.5 text-[11.5px] text-[var(--nv-creative)] disabled:opacity-50"
                  >
                    {autofilling ? "补着…" : "确认补全"}
                  </button>
                </div>
              </div>
            )}

            {/* 保持一份平铺名册，筛选只改变显示，不改人物。 */}
            <div className={q.trim() || scope !== "all" ? "order-first mb-3 border-b border-[var(--nv-border-2)] pb-2" : "mt-3 border-t border-[var(--nv-border-2)] pt-2"}>
              <div className="mb-1.5 flex items-center justify-between">
                <p className="text-[11px] tracking-[0.18em] text-[var(--nv-text-muted)]">人物 <span aria-live="polite">{orderedNames.length}/{roster.length}</span></p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void bulkFill()}
                    disabled={bulkFilling}
                    className="text-[11px] text-[var(--nv-text-muted)] transition-colors hover:text-[var(--nv-creative)] disabled:opacity-50"
                    title="把名册里缺角的档案按每批 5 人补齐：只补空白，已写的与玩家本人的都不动"
                  >
                    {bulkFilling ? "补全中…" : "补全名册"}
                  </button>
                  <button
                    onClick={() => setAddOpen((v) => !v)}
                    className="text-[11px] text-[var(--nv-text-muted)] transition-colors hover:text-[var(--nv-creative)]"
                    title="新录一个人物：给个名字，剩下的交给他自己长"
                  >
                    + 新建
                  </button>
                </div>
              </div>
              {bulkMsg && (
                <p className="mb-1 text-[11px] text-[var(--nv-creative)]">{bulkMsg}</p>
              )}

              {addOpen && (
                <div className="mb-1.5 rounded-md border border-dashed border-[var(--nv-border-2)] p-1.5">
                  <input
                    value={addName}
                    onChange={(e) => setAddName(e.target.value)}
                    placeholder="名字"
                    autoFocus
                    className="w-full rounded border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-1.5 py-0.5 text-[11.5px] text-[var(--nv-text-primary)] outline-none focus:border-[var(--nv-creative)]/50"
                  />
                  <input
                    value={addBrief}
                    onChange={(e) => setAddBrief(e.target.value)}
                    placeholder="一句话概述，可留空"
                    className="mt-1 w-full rounded border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-1.5 py-0.5 text-[11.5px] text-[var(--nv-text-primary)] outline-none focus:border-[var(--nv-creative)]/50"
                  />
                  <div className="mt-1 flex gap-1">
                    <button
                      disabled={autofilling || !addName.trim()}
                      onClick={async () => {
                        const nm = addName.trim();
                        if (!nm) return;
                        await createPerson(nm, addBrief.trim(), { protagonist: roster.length === 0 });
                        setAddName("");
                        setAddBrief("");
                        setAddOpen(false);
                      }}
                      className="flex-1 rounded bg-[var(--nv-creative)]/12 py-0.5 text-[11.5px] text-[var(--nv-creative)] disabled:opacity-40"
                    >
                      {autofilling ? "写着…" : "建"}
                    </button>
                    <button onClick={() => setAddOpen(false)} className="rounded px-1.5 py-0.5 text-[11.5px] text-[var(--nv-text-muted)]">
                      取消
                    </button>
                  </div>
                </div>
              )}

              <div className="max-h-[300px] space-y-0.5 overflow-y-auto pr-0.5 [scrollbar-width:thin]">
                {orderedNames.length === 0 && (
                  <p className="px-1 py-2 text-[11.5px] text-[var(--nv-text-muted)]">
                    {roster.length === 0 ? "暂无人物。可点「新建」录入。" : <>无匹配结果。<button type="button" className="underline" onClick={() => { setQ(""); setScope("all"); }}>重置筛选</button></>}
                  </p>
                )}
                {orderedNames.map((n) => {
                  const entry = sheets[n];
                  const sh = entry && {...entry,realm:word((entry as any).powerPanel?.realm||entry.realm)};
                  const on = n === name;
                  /* 称号是卡自带的字段，不并进名字：名字一行、身份/境界一行。
                     数据里若被模型写成「陈九渊·漕帮帮主」，这里拆开显示；
                     改名走编辑表单，不靠显示层改数据。 */
                  const [bareName, inlineTitle] = sh?.craftPost ? [n, ""] : n.split(/[·・]/);
                  const sub = [sh?.role || inlineTitle?.trim(), sh?.realm].filter(Boolean).join(" · ");
                  const place = sh?.status?.location || sh?.location;
                  const district = place ? (sh?.dead ? "最后在" : "") + place : sh?.faction;
                  const thumbnail = sheetPortrait(sh, "avatar", sh?.avatarVersion
                    ? `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(n)}&v=${sh.avatarVersion}`
                    : "");
                  return (
                    <button
                      key={n}
                      aria-current={on ? "true" : undefined}
                      title={[n, sub, district, sh?.relationNote].filter(Boolean).join(" · ")}
                      onClick={() => { setName(n); setEditing(false); }}
                      className={`flex w-full items-center gap-2 rounded-lg border-l-2 py-1.5 pl-1.5 pr-2 text-left transition-colors ${
                        on
                          ? "border-[var(--nv-creative)] bg-[var(--nv-creative)]/10"
                          : "border-transparent hover:bg-[var(--nv-surface-2)]"
                      }`}
                    >
                      {/* 名册里也显示立绘：全人物统一视觉，不再是一排首字色块 */}
                      <span className="h-[28px] w-[28px] shrink-0 overflow-hidden rounded-full border border-[var(--nv-border-2)]">
                        <Figure
                          src={thumbnail.url || null}
                          name={n}
                          shape="circle"
                          size={12}
                          imgClassName={`h-full w-full object-cover object-top${thumbnail.town && thumbnail.url.includes("/night/") ? " origin-top scale-150" : ""}`}
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block truncate text-[12.5px] leading-tight ${
                            on ? "font-semibold text-[var(--nv-creative)]" : sh?.dead ? "text-[var(--nv-text-muted)] line-through" : "text-[var(--nv-text-secondary)]"
                          }`}
                        >
                          {bareName} <small className={styles.age}>{ageMark(sh?.family?.age ?? sh?.ageYears ?? sh?.age)}</small>
                        </span>
                        {sub && (
                          <span className="mt-0.5 block truncate text-[10.5px] leading-tight text-[var(--nv-text-muted)]">{sub}</span>
                        )}
                        {district && <span className={styles.place}>{district}</span>}
                      </span>
                      <span className="shrink-0 text-[11.5px] text-[var(--nv-text-muted)]">
                        {n === playAsName ? "你" : ""}
                        {sh?.marked ? " ★" : ""}
                        {sh?.dead ? " 殁" : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 世界开关 + 卡的进出：都在左栏，不占正文高度 */}
            <div className="mt-3 space-y-1.5 border-t border-[var(--nv-border-2)] pt-2">
              <label className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-[var(--nv-text-secondary)]">
                <input
                  type="checkbox"
                  className="mt-[2px] shrink-0"
                  checked={world.allLive}
                  disabled={worldSaving}
                  onChange={(e) => void toggleWorld(e.target.checked)}
                />
                <span>众生自行</span>
              </label>
              <p className="text-[11px] leading-relaxed text-[var(--nv-text-muted)]">
                {world.allLive ? "角色卡上的每个人都在办自己的事" : "只有开了「他自己会动」的人才动"}
              </p>
              <label className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-[var(--nv-text-secondary)]">
                <input
                  type="checkbox"
                  className="mt-[2px] shrink-0"
                  checked={!!world.infoFission}
                  disabled={worldSaving}
                  onChange={(e) => void toggleFission(e.target.checked)}
                />
                <span>信息裂变（NPC 自行传音）</span>
              </label>
              <p className="text-[11px] leading-relaxed text-[var(--nv-text-muted)]">
                {world.infoFission
                  ? "开着：NPC 每拍会自发写 0–3 条传音、至多 4 路传话；很费 token。"
                  : "默认关：NPC 不主动四处传音。想打听事，去传音里「托打听」（每轮至多 1 次）。"}
              </p>
              {/* 个人传记：兼容无界分节（按节/章、按万字、按故事月），改用紧凑胶囊避免原生 select 盖字 */}
              <div className="space-y-1.5 rounded border border-[var(--nv-border-2)] p-2 text-[11px] leading-relaxed text-[var(--nv-text-muted)]">
                <p className="font-medium text-[var(--nv-text-secondary)]">个人传记</p>
                <div className="flex flex-wrap items-center gap-1">
                  <span>每</span>
                  <input
                    value={bioEvery}
                    onChange={(e) => setBioEvery(e.target.value.replace(/[^\d]/g, ""))}
                    inputMode="numeric"
                    aria-label="每隔几个周期总结一次"
                    className="w-9 rounded border border-[var(--nv-border-2)] bg-transparent px-1 py-0.5 text-center text-[11px] text-[var(--nv-text-primary)]"
                  />
                  <span>{bioUnit === "months" ? "个故事月" : bioUnit === "words" ? "万字" : "节/章"}总结一次</span>
                </div>
                <div className="flex flex-wrap gap-1" role="group" aria-label="传记总结周期单位">
                  {([
                    { id: "chapters", label: "节/章" },
                    { id: "words", label: "万字" },
                    { id: "months", label: "故事月" },
                  ] as const).map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      aria-pressed={bioUnit === u.id}
                      onClick={() => setBioUnit(u.id)}
                      className={`rounded border px-1.5 py-0.5 text-[10.5px] ${bioUnit === u.id ? "border-[var(--nv-creative)] bg-[var(--nv-creative)]/15 text-[var(--nv-text-primary)] font-medium" : "border-[var(--nv-border-2)] text-[var(--nv-text-muted)] hover:border-[var(--nv-border-3)]"}`}
                    >
                      {u.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  <span>传记最多</span>
                  <input
                    value={bioMax}
                    onChange={(e) => setBioMax(e.target.value.replace(/[^\d]/g, ""))}
                    inputMode="numeric"
                    aria-label="传记最多收录几条"
                    className="w-9 rounded border border-[var(--nv-border-2)] bg-transparent px-1 py-0.5 text-center text-[11px] text-[var(--nv-text-primary)]"
                  />
                  <span>条</span>
                  <button
                    onClick={() => void saveBiography()}
                    disabled={bioSaving}
                    className="ml-auto rounded border border-[var(--nv-border-2)] px-1.5 py-0.5 text-[11px] hover:border-[var(--nv-border-3)] hover:text-[var(--nv-text-primary)] disabled:opacity-50"
                  >
                    {bioSaving ? "保存中…" : "保存"}
                  </button>
                </div>
                <p className="text-[10.5px] leading-relaxed">
                  {`约 ${(Math.max(1, Math.min(24, Math.floor(Number(bioEvery)) || 3))) * (Math.max(1, Math.min(80, Math.floor(Number(bioMax)) || 20)))} ${bioUnit === "months" ? "个故事月" : bioUnit === "words" ? "万字" : "节/章"}的个人史；无界单节模式建议选「万字」。到期由他自己挑要紧事写成自传。`}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={exportCards}
                  className="flex-1 rounded border border-[var(--nv-border-2)] px-1 py-0.5 text-[11.5px] text-[var(--nv-text-muted)] hover:border-[var(--nv-border-3)] hover:text-[var(--nv-text-primary)]"
                >
                  导出档案
                </button>
                <label className="flex-1 cursor-pointer rounded border border-[var(--nv-border-2)] px-1 py-0.5 text-center text-[11.5px] text-[var(--nv-text-muted)] hover:border-[var(--nv-border-3)] hover:text-[var(--nv-text-primary)]">
                  导入档案
                  <input
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void importCards(f); }}
                  />
                </label>
              </div>
            </div>
            </>}
          </aside>

          {/* ── 右栏：档案本体。一块内容一个卡 ── */}
          <main key={name} className="min-h-0 min-w-0 flex-1 overflow-y-auto px-3 py-3 md:px-4">
            {/* 窄屏没有左栏：名录退成一条横向 chips，别的都不重复 */}
            {roster.length > 0 && (
              <div className="mb-2 flex gap-1 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:hidden">
                {roster.map((n) => (
                  <button
                    key={n}
                    onClick={() => { setName(n); setEditing(false); }}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] ${
                      n === name ? "bg-[var(--nv-creative)]/15 font-medium text-[var(--nv-creative)]" : "text-[var(--nv-text-tertiary)]"
                    }`}
                  >
                    {n}
                    {n === playAsName ? " ★" : ""}
                  </button>
                ))}
              </div>
            )}

            {!fieldCard&&!loading&&!editing&&!isSelf&&name&&<RainDesk sessionId={sessionId} focus={name}/>}
            {fieldCard ? (
              <CharacterSheetView sheet={fieldCard} grouped={{}} fieldOnly />
            ) : loading ? (
              <p className="py-16 text-center text-xs text-[var(--nv-text-muted)]">读取角色卡…</p>
            ) : roster.length === 0 && !name ? (
              <CreateSheet onCreate={(newName, prompt) => void createPerson(newName, prompt || "", { protagonist: true })} />
            ) : editing && form ? (
              <EditForm form={form} setForm={setForm} saving={saving} onSave={save} onCancel={() => setEditing(false)} />
            ) : (
              <CharacterSheetView
                sheet={sheet}
                playerName={playAsName}
                concealed={concealed}
                allLive={world.allLive}
                grouped={grouped}
                onUseItem={isSelf ? onUseItem : undefined}
                sessionId={isSelf ? sessionId : null} contextSessionId={sessionId}
                onPickPerson={(n) => { if (sheets[n]) { setName(n); setEditing(false); } }}
                onToggleLive={toggleLive}
                liveSaving={liveSaving}
                focusTab={focusTab}
                focusNonce={focusNonce}
                sagaId={sagaId}
              />
            )}
          </main>
        </div>
        <ImageLightbox item={portraitLightbox} onClose={() => setPortraitLightbox(null)} />

        {/* 底部：死亡抉择（2026-11-26）——只有主角死亡判定成立才出现。
            活着时完全没有换人入口，杜绝"瞬间换人"。 */}
        {!editing && protagonistDead && (
          <div className="shrink-0 border-t border-[var(--zm-zhu)] bg-[var(--nv-surface-2)]/50 px-5 py-3">
            <p className="mb-2 text-center text-[12px] font-medium text-[var(--zm-zhu)]">
              主角已殁 · 选择故事如何继续
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => onDeathChoice?.("accept-death")}
                className="flex-1 rounded-xl border border-[var(--nv-border-2)] px-3 py-2 text-xs text-[var(--nv-text-secondary)] transition-colors hover:border-[var(--zm-zhu)] hover:text-[var(--zm-zhu)]"
              >
                就此收场 · 转目送视角
              </button>
              {name && name !== playAsName && (
                <button
                  onClick={switchTo}
                  className="flex-1 rounded-xl bg-[var(--zm-zhu)] px-3 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                >
                  扮演「{name}」继续
                </button>
              )}
            </div>
            <p className="mt-2 text-center text-[11.5px] text-[var(--nv-text-muted)]">
              换视角后从下一章开始，关系账按新视角重算；死者这一章归档
            </p>
          </div>
        )}
        {!fieldCard && !editing && !protagonistDead && name && name !== playAsName && (
          <div className="shrink-0 border-t border-[var(--nv-border-2)] px-5 py-1.5 text-center text-[11.5px] text-[var(--nv-text-muted)]">
            换人锁定：主角死亡判定成立后才可换视角
          </div>
        )}
        {!editing && name && name === playAsName && (
          <div className="shrink-0 border-t border-[var(--nv-border-2)] px-5 py-1.5 text-center text-[11.5px] text-[var(--nv-text-muted)]">
            当前扮演角色{isPlayerView ? " · 叙事以第二人称「你」展开" : ""}
          </div>
        )}
      </div>
    </div>
  );
}

function CreateSheet({ onCreate }: { onCreate: (name: string, prompt?: string) => void }) {
  const [value, setValue] = useState("");
  const [prompt, setPrompt] = useState("");
  return (
    <div className="space-y-2 py-10">
      <p className="text-center text-xs text-[var(--nv-text-muted)]">还没有角色卡——先建一张</p>
      <div className="mx-auto flex max-w-xs gap-2">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="角色名字，如：林舟"
          className="min-w-0 flex-1 rounded-lg border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-2.5 py-1.5 text-[12px] text-[var(--nv-text-primary)] outline-none focus:border-[var(--nv-creative)]/50"
          onKeyDown={(e) => { if (e.key === "Enter" && value.trim()) onCreate(value.trim(), prompt.trim() || undefined); }}
        />
        <button
          onClick={() => { if (value.trim()) onCreate(value.trim(), prompt.trim() || undefined); }}
          disabled={!value.trim()}
          className="shrink-0 rounded-lg bg-[var(--nv-creative-fill)] px-3 py-1.5 text-[12px] font-medium text-[var(--nv-creative-text)] disabled:opacity-50"
        >
          创建
        </button>
      </div>
      {/* 给一句话，剩下的让模型写（2026-11-27）：玩家不该"先建空壳再自己填" */}
      <div className="mx-auto max-w-sm">
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={3}
          placeholder={"人物设定要点（可选）\n例：青楼出身的探子，言辞甜密，不轻信他人，左手小指残缺"}
          className="w-full resize-none rounded-lg border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-2.5 py-1.5 text-[12px] leading-relaxed text-[var(--nv-text-primary)] outline-none focus:border-[var(--nv-creative)]/50"
        />
        <p className="mt-1 text-center text-[11.5px] text-[var(--nv-text-muted)]">
          可留空：创建后在角色卡使用「补全档案」，由模型依据世界观生成
        </p>
      </div>
    </div>
  );
}

function EditForm({ form, setForm, saving, onSave, onCancel }: {
  form: CharacterSheet;
  setForm: (f: CharacterSheet) => void;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const set = (patch: Partial<CharacterSheet>) => setForm({ ...form, ...patch });
  const setStatus = (patch: Partial<NonNullable<CharacterSheet["status"]>>) =>
    setForm({ ...form, status: { ...(form.status || {}), ...patch } });
  const setCore = (patch: Partial<NonNullable<CharacterSheet["core"]>>) =>
    setForm({ ...form, core: { ...(form.core || {}), ...patch } });

  const inputCls = "w-full rounded-lg border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-2.5 py-1.5 text-[12px] text-[var(--nv-text-primary)] outline-none focus:border-[var(--nv-creative)]/50";

  return (
    <div className="space-y-3">
      {/* 姓名（2026-12-05 用户令「我怎么没法改名」）：名字是这张卡的 key，
          表单里能改，保存时一并改名录与扮演视角。 */}
      <label className="block">
        <span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">姓名（改这里，名录与扮演视角一起改）</span>
        <input value={form.name || ""} onChange={(e) => set({ name: e.target.value })} className={inputCls} placeholder="如：陈九渊" />
      </label>
      <div className={styles.edit}>
        <label><input type="checkbox" checked={!!form.marked} onChange={e => set({ marked: e.target.checked })} /> 星标人物</label>
        <label>关系备注
          <input className={inputCls} value={form.relationNote || ""} maxLength={80}
            onChange={e => set({ relationNote: e.target.value })} placeholder="例如，曾经同行的镖师" />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
        <label className="block"><span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">身份 / 职业</span>
          <input value={form.role || ""} onChange={(e) => set({ role: e.target.value })} className={inputCls} placeholder="如：外卖员 / 剑修" /></label>
        <label className="block"><span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">头衔 / 称号</span>
          <input value={form.title || ""} onChange={(e) => set({ title: e.target.value })} className={inputCls} placeholder="如：青云宗外门弟子" /></label>
        <label className="block"><span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">年龄</span>
          <input value={form.age ?? ""} onChange={(e) => set({ age: e.target.value })} className={inputCls} placeholder="如：19" /></label>
        <label className="block"><span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">性别（双修与孕育判断用）</span>
          <select value={form.gender || ""} onChange={(e) => set({ gender: e.target.value })} className={inputCls}>
            <option value="">未填写</option>
            <option value="男">男</option>
            <option value="女">女</option>
            <option value="其他">其他</option>
          </select></label>
        {/* 势力与境界（2026-11-27）：他是哪一边的人、这个世界怎么量他的强弱 */}
        <label className="block"><span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">势力 / 门派</span>
          <input value={form.faction || ""} onChange={(e) => set({ faction: e.target.value })} className={inputCls} placeholder="如：漕帮 / 青云宗 / 无门无派" /></label>
        <label className="block"><span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">所在位置</span>
          <input value={form.status?.location || ""} onChange={(e) => setStatus({ location: e.target.value })} className={inputCls} placeholder="如：城南破庙" /></label>
        <label className="block"><span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">伤势</span>
          <input value={form.status?.injury || ""} onChange={(e) => setStatus({ injury: e.target.value })} className={inputCls} placeholder="如：左臂刀伤" /></label>
        <label className="block"><span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">情绪</span>
          <input value={form.status?.mood || ""} onChange={(e) => setStatus({ mood: e.target.value })} className={inputCls} placeholder="如：警惕" /></label>
      </div>
      <div className="grid gap-2 lg:grid-cols-2">
        <label className="block"><span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">外貌</span>
          <textarea rows={2} value={form.appearance || ""} onChange={(e) => set({ appearance: e.target.value })} className={inputCls} /></label>
        <label className="block"><span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">性格</span>
          <textarea rows={2} value={form.personality || ""} onChange={(e) => set({ personality: e.target.value })} className={inputCls} /></label>
      </div>
      <div className="rounded-lg border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-2.5 py-2 space-y-1.5">
        <span className="block text-[11.5px] text-[var(--nv-text-tertiary)]">
          三行人格锚 —— 决定「他是不是他本人」，比长篇小传管用（把记忆全删掉，只留这三行也要能演像）
        </span>
        <input
          value={form.core?.want || ""}
          onChange={(e) => setCore({ want: e.target.value })}
          className={inputCls}
          placeholder="此刻最想要的一件事"
        />
        <input
          value={form.core?.fear || ""}
          onChange={(e) => setCore({ fear: e.target.value })}
          className={inputCls}
          placeholder="最不愿被提起的事；留空则不写"
        />
        <input
          value={form.core?.toward || ""}
          onChange={(e) => setCore({ toward: e.target.value })}
          className={inputCls}
          placeholder="对玩家的态度：欠一次人情 / 外人但需人手"
        />
      </div>
      <label className="block"><span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">说话方式（聊天与正文都按这个演，如：短句、爱反问、不叫全名）</span>
        <textarea rows={2} value={form.speech || ""} onChange={(e) => set({ speech: e.target.value })} className={inputCls} placeholder="留空＝按性格自然推演" /></label>
      <label className="block"><span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">背景</span>
        <textarea rows={3} value={form.background || ""} onChange={(e) => set({ background: e.target.value })} className={inputCls} /></label>
      {/* 长期记忆：**只读**（2026-11-30 用户令「只保留 LLM 的」）。
          原来这里是个可手改的 textarea，于是同一件事有两套记法：
          玩家手写的长期自述 + 模型每章写的经历，页面上一块「他自己说的」一块「他自己的记」，
          谁为准说不清。现在只留模型写的，这里只展示。 */}
      <div>
        <span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">
          长期记忆 —— 模型写的第一人称自述（不可手改，攒够经历后由模型自己重写）
        </span>
        <div className="rounded-[3px] border border-[var(--nv-border)] bg-[var(--nv-bg-subtle)] px-2 py-1.5 text-[12px] leading-[1.9] whitespace-pre-wrap text-[var(--nv-text-secondary)]">
          {form.memory || "还没写。等他攒够值得记的经历，模型会自己总结一段。"}
        </div>
      </div>
      <div className="grid gap-2 lg:grid-cols-2">
        <label className="block">
          <span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">兵刃 / 法宝（一行一件，战斗模块直接调用）</span>
          <textarea
            rows={3}
            value={(form.weapons || []).join("\n")}
            onChange={(e) => set({ weapons: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })}
            className={inputCls}
            placeholder={"如：\n照夜刀（随身短刀，胜在快）\n青云符（一次性护体）"}
          />
        </label>
        <label className="block">
          <span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">招式 / 功法（一行一招，战斗时按这些出招）</span>
          <textarea
            rows={3}
            value={(form.moves || []).join("\n")}
            onChange={(e) => set({ moves: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })}
            className={inputCls}
            placeholder={"如：\n破军剑意·断魂式（抢攻）\n铁刀·刀鞘斩（反手）"}
          />
        </label>
      </div>
      <label className="block"><span className="mb-0.5 block text-[11.5px] text-[var(--nv-text-tertiary)]">备注（玩家自记）</span>
        <textarea rows={2} value={form.notes || ""} onChange={(e) => set({ notes: e.target.value })} className={inputCls} /></label>
      <div className="flex gap-2 pt-1">
        <button onClick={onSave} disabled={saving} className="flex-1 rounded-xl bg-[var(--nv-creative-fill)] px-4 py-2 text-xs font-semibold text-[var(--nv-creative-text)] hover:opacity-90 disabled:opacity-60">
          {saving ? "保存中…" : "保存角色卡"}
        </button>
        <button onClick={onCancel} className="rounded-xl border border-[var(--nv-border-2)] px-4 py-2 text-xs text-[var(--nv-text-secondary)] hover:border-[var(--nv-border-3)]">取消</button>
      </div>
    </div>
  );
}
