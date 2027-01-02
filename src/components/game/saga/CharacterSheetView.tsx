"use client";
import {ageMark} from "./role-age";

/**
 * 角色卡 · 人物面板（2026-11-28 第四版：鬼谷八荒式）
 *
 * 用户原话：
 *   「而且我要的就是一开始那种鬼谷八荒式的角色卡的 UI 效果设计，可以自己理解」
 *
 * 前三版都做成了**档案文档**：一栏一栏往下读，像在看简历。
 * 鬼谷八荒不是这样的——它是**面板**：
 *
 *   ┌ 立绘 ┐  属性 │ 技能 │ 技艺 │ 物品 │ 生涯 │ 人际
 *   └──────┘  ───────────────────────────────────────
 *             势力  裴氏 · 镇北侯府
 *             境界  域界巅峰（北境第一）      ← 细行：标签左、数值右、虚线分隔
 *             体力  ▓▓▓▓▓▓▓░ 96
 *
 * 所以这一版改的是**形态**，不是配色：
 *   ① **页签制**：属性 / 本事 / 行囊 / 人际 / 生涯——每页只放一类东西，
 *      一屏装得下，这才是"不堆积"的正解（前三版都是靠间距掩盖堆积）；
 *   ② **细行**：`标签左 · 数值右 · 虚线分隔`，鬼谷的属性页就是这个节奏；
 *   ③ **格子行囊**：物品不是一个卡片一行字，是**方格**，边框颜色＝品类；
 *   ④ 本事由剧情与经历增量更新，面板只读。
 *   ⑤ **好感点**：人际一栏每个人后面五个点，一档一点；
 *   ⑥ **装裱角标**：一页一块，四角留两个朱色角标——像装裱，不像卡片。
 *
 * 只学结构，不抄深色木头底：产品是宣纸朱墨，硬改深色会跟正文打架。
 * 判据（谁在上一代、谁算家族）全在 `@/core/game/kin-tree`，这里只管画。
 */

import { ShowPossession } from "./WorldCommissions";
import { careerOf, CharacterLife } from "./CharacterLife";
import { packVerb } from "@/core/game/pack-operation";
import type { LinkRow } from "@/core/game/companions";
import { cardGender } from "@/core/game/character-gender";
import { useEffect, useMemo, useState } from "react";
import {
  GEN_LABEL,
  GEN_ORDER,
  GROUP_LABEL,
  familyLine,
  genOf,
  groupOf,
  type KinGroup,
  type RelationLike,
} from "@/core/game/kin-tree";
import { readSheetVitals } from "@/core/game/courtyard";
import type { VisiblePromise } from "@/core/game/visible-career";
import { cardBag, workshopDuty, type CardItem } from "@/core/game/character-dossier";
import { glimpseBag, observerLoadout, type CardLoadout } from "@/core/game/card-loadout";
import { CraftRecord, EquippedList, SeenLoadout } from "./CharacterDossier";
import { portraitOrSilhouette } from "@/core/game/portrait-library";
import styles from "./CharacterDossier.module.css";
import {
  UNIFIED_CATEGORY_LABEL,
  UNIFIED_CATEGORY_ORDER,
  type UnifiedCategory,
} from "@/core/game/unified-inventory";
import { CaptiveTile, UnifiedItemCard, type CaptiveEntry } from "./UnifiedItemCard";
import { CaptiveCard } from "./CaptiveCard";
import { onLedgerChanged } from "@/core/game/ledger-bus";
import { ImageLightbox, type LightboxPayload } from "./ImageLightbox";

type BagCategory = UnifiedCategory | "captive";
const bagCategories: BagCategory[] = ["all","captive",...UNIFIED_CATEGORY_ORDER.filter(cat=>cat!=="all")];
const bagLabels = {...UNIFIED_CATEGORY_LABEL,captive:"抓获"};

// 会话是权限边界。同一张角色卡也能从不带物品的宗门名册打开。
function useCaptiveList(sessionId:string | undefined,owner:string | undefined) {
  const [data,setData] = useState<{session:string;owner:string|undefined;rows:CaptiveEntry[];error?:boolean}>();
  const [opened,setOpened] = useState("");
  const [retry,setRetry] = useState(0);
  useEffect(()=>{
    setOpened("");
    if(!sessionId){ setData(undefined); return; }
    let request:AbortController;
    async function read(session:string){
      request?.abort();
      const controller=request=new AbortController();
      try{
        const r=await fetch("/api/game/world/captive?sessionId="+encodeURIComponent(session),{
          cache:"no-store",signal:controller.signal,
        });
        const result=await r.json();
        if(!r.ok || !result?.ok || result.me!==owner || !Array.isArray(result.captives))throw Error("未能读取抓获名单");
        if(!controller.signal.aborted){
          const rows:CaptiveEntry[]=result.captives;
          setData({session,owner,rows});
          setOpened(previous=>rows.some(row=>row.id===previous)?previous:"");
        }
      }catch{
        if(!controller.signal.aborted)setData({session,owner,rows:[],error:true});
      }
    }
    void read(sessionId);
    const unsubscribe=onLedgerChanged(()=>{void read(sessionId)});
    return ()=>{request.abort();unsubscribe()};
  },[sessionId,owner,retry]);
  const current=sessionId && data?.session===sessionId && data.owner===owner?data:undefined;
  const rows=current?.rows??[];
  return {rows,opened:rows.some(row=>row.id===opened)?opened:"",setOpened,
    loading:!!sessionId && !current,error:current?.error,reload:()=>setRetry(n=>n+1)};
}

type GroupKey = KinGroup;

export type SheetItemLike = CardItem;

import { PracticePanel } from "./PracticePanel";
import type { PracticeCard } from "@/core/game/practice";
export interface TownSheetFields extends PracticeCard {
  family?: { age?: number };
  relationNote?: string;
  aliases?: string[];
  location?: string;
  craftPost?: string;
  knownAgreements?: VisiblePromise[];
  attire?: unknown;
  latestOutfitShot?: {url:string};
  avatarPrompt?:string;
  origin?: string;
  portrait?: string;
  profile?: string;
  voice?: string;
  cares?: string;
  innMemory?: string[];
  innRelationship?: string;
  cityMemory?: string[];
  cityPersonal?: string[];
  cityRelations?: string[];
  cityChapter?: string;
}

function cityNotes(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === "string" && !!s.trim()) : [];
}

export interface SheetLike extends TownSheetFields {
  /** v3.92.0（P1）：长期传记——每 3 章 / 每个故事季度把经历压成一段，核心人物最多滚动保留 20 段 */
  biography?: Array<{
    id?: string;
    fromChapter?: number;
    toChapter?: number;
    fromDay?: number;
    toDay?: number;
    text: string;
    sources?: number;
    at?: string;
  }>;
  /**
   * 他自己记下的经历（2026-11-30）。
   * 章纲是客观台账，这是「他用自己的话记的那一条」——第一人称、带口气、只给他本人看。
   */
  experiences?: Array<{ chapter: number; round?: number; text: string; at?: string }>;
  /** 城镇 / 商铺 / 黑市 / 竞技场 / 暗牢客观互动记忆胶囊（只读附加） */
  personalActs?:{title:string;last:string;round:number};
  townMemories?: Array<{ id: string; round: number; venue: string; summary: string; at?: string }>;
  /** 早期被按分级上限归档的胶囊摘要（v3.102.0：归档可见不丢失） */
  townArchive?: Array<{ fromRound: number; toRound: number; count: number; summary: string; updatedAt: string }>;
  /** 长期记录：声望 / 堕落 / 世人评价 / 本性四刻面 / 双修统计 */
  repute?: {
    fame: number;
    fameTier?: string;
    corruption?: number;
    corruptionTier?: string;
    marks?: string[];
    tend?: { lust?: number; pure?: number; evil?: number; kind?: number } | null;
    dualPartners?: Array<{ name: string; count: number; lastRound?: number }>;
  };
  worldStats?: {
    corruption?: number;
    sexPartners?: number;
    exposureCount?: number;
    lastNote?: string;
  };
  /** v3.105.0：她的交合账（作为对象被记下的次数与最近一次；来自 /characters 的 intimacyLedger） */
  intimacyLedger?: {
    partner: string;
    encounters: number;
    intimateTimes: number;
    acts: string[];
    lastRound: number;
    lastSummary: string;
  } | null;
  /** 分级记忆与自述压缩策略（core 完整 / regular 轻量） */
  memoryPolicy?: { tier: "core" | "regular"; summary: string; capsuleKeep: number; compressEveryChapters: number; biographyMaxEntries: number };
  /** 兵刃与法宝 */
  weapons?: string[];
  name: string;
  role?: string;
  title?: string;
  age?: string | number;
  gender?: string;
  linked?: LinkRow[];
  companion?: { host: string; embodied: boolean; direct?: boolean; memory?: string[]; milestones?: string[] };
  boonEffects?: Array<{ name: string; duration?: number }>;
  faction?: string;
  realm?: string;
  appearance?: string;
  personality?: string;
  speech?: string;
  background?: string;
  abilities?: string[];
  notes?: string;
  isPlayer?: boolean;
  dead?: boolean;
  status?: { hp?: number; spirit?: number; injury?: string; mood?: string; location?: string };
  relations?: RelationLike[];
  revealed?: { insight?: string; inventory?: Array<{ name: string; desc?: string; round?: number }> };
  live?: boolean;
  lastAct?: { line: string; round: number };
  pursuit?: {
    what: string;
    step: number;
    of: number;
    since: number;
    place?: string;
    yield?: { name: string; category: string; note?: string };
  };
  deeds?: Array<{ round: number; text: string }>;
  chapters?: Array<{ title: string; round: number; text: string }>;
  avatarVersion?: number;
}

type TabKey = "attr" | "skill" | "bag" | "social" | "life" | "exp";

/** 关系三组的颜色：家族朱、亲密墨绿、其余灰（纸本上都是低饱和，不刺眼） */
const GROUP_COLOR: Record<GroupKey, string> = {
  kin: "var(--zm-zhu, #9B3A2C)",
  close: "var(--zm-green, #223B34)",
  other: "var(--zm-gray, #8a8578)",
};

/** 行囊品类色（鬼谷的格子边框＝品阶，这里＝品类，含义一样：一眼分得出是什么东西） */
/** 一页一块：四角朱角标 */
function Frame({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="zm-cs-frame">
      <div className="zm-cs-h">
        <b>{title}</b>
        {sub && <span>{sub}</span>}
      </div>
      {children}
    </section>
  );
}

/** 属性细行：标签左、数值右 */
function Row({ k, v, num }: { k: string; v?: React.ReactNode; num?: string }) {
  if (v === undefined || v === null || v === "") return null;
  return (
    <div className="zm-cs-row">
      <span className="zm-cs-k">{k}</span>
      <span className="zm-cs-v">{v}</span>
      {num && <span className="zm-cs-num">{num}</span>}
    </div>
  );
}

/** 好感点：一档一点，满五点＝生死之交 */
function Dots({ level, color }: { level?: number; color: string }) {
  const n = Math.max(1, Math.min(5, Math.round(Math.abs(level ?? 0) / 10)));
  return (
    <span className="zm-cs-dots" style={{ color }} aria-label={`亲疏 ${n}/5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <i key={i} className={i <= n ? "on" : undefined} />
      ))}
    </span>
  );
}

function PersonChip({
  name, relation, kind, level, self, onPick,
}: {
  /** 分级记忆与自述压缩策略（core 完整 / regular 轻量） */
  memoryPolicy?: { tier: "core" | "regular"; summary: string; capsuleKeep: number; compressEveryChapters: number; biographyMaxEntries: number };
  /** 兵刃与法宝 */
  weapons?: string[];
  name: string;
  relation?: string;
  kind: GroupKey;
  level?: number;
  self?: boolean;
  onPick?: (n: string) => void;
}) {
  return (
    <button
      onClick={() => !self && onPick?.(name)}
      title={self ? "他本人" : `${name}${relation ? ` · ${relation}` : ""}`}
      className={`flex max-w-full min-w-0 items-baseline gap-1.5 border px-1.5 py-[3px] text-left transition-colors ${
        self
          ? "cursor-default border-[var(--zm-zhu,#9B3A2C)]/50 bg-[var(--zm-zhu,#9B3A2C)]/[0.07]"
          : "border-[rgba(120,98,66,0.28)] hover:border-[var(--zm-zhu,#9B3A2C)]/50 hover:bg-white/50"
      }`}
    >
      <span
        className={`truncate font-[var(--zm-kai,serif)] text-[13px] ${self ? "font-semibold text-[var(--zm-zhu,#9B3A2C)]" : "text-[var(--zm-ink,#1F1B15)]"}`}
        style={{ maxWidth: "8em" }}
      >
        {name}
      </span>
      {relation && (
        <span className="shrink-0 font-[var(--zm-kai,serif)] text-[11px]" style={{ color: GROUP_COLOR[kind] }}>
          {relation}
        </span>
      )}
      {!self && level !== undefined && <Dots level={level} color={GROUP_COLOR[kind]} />}
    </button>
  );
}

function RelRow({ label, children, muted }: { label: string; children: React.ReactNode; muted?: boolean }) {
  return (
    <div className="flex gap-2 border-t border-dashed border-[rgba(120,98,66,0.18)] py-1.5 first:border-t-0 first:pt-0 last:pb-0">
      <span
        className={`w-[44px] shrink-0 pt-[3px] text-right font-[var(--zm-kai,serif)] text-[11px] leading-snug ${
          muted ? "text-[var(--zm-gray,#8a8578)] opacity-70" : "text-[var(--zm-zhu,#9B3A2C)] opacity-80"
        }`}
      >
        {label}
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap gap-1">{children}</div>
    </div>
  );
}

export function CharacterSheetView({
  allLive = false, fieldOnly = false, loadout, askItem,
  sheet, grouped, concealed, onOpenChat, playerName, sessionId, contextSessionId, onUseItem, onPickPerson, onToggleLive, liveSaving, focusTab, focusNonce, sagaId,
}: {
  sheet: SheetLike | null;
  allLive?: boolean;
  fieldOnly?: boolean;
  loadout?: CardLoadout;
  askItem?: (name: string) => void;
  grouped: Record<string, SheetItemLike[]>;
  concealed?: ReadonlySet<string>;
  playerName?: string | null;
  sessionId?: string | null;
  contextSessionId?: string | null;
  onUseItem?: (name: string) => void;
  onOpenChat?: (name: string) => void;
  onPickPerson?: (name: string) => void;
  onToggleLive?: (next: boolean) => void;
  liveSaving?: boolean;
  /** v3.92.0：外部（右栏「记录」的时间线）一键跳进来时指定要切的页签 */
  focusTab?: TabKey | "captive" | null;
  focusNonce?: number;
  /** 统一物品栏共用同一个生图与哈希缓存接口 */
  sagaId?: string;
}) {
  const [tab, setTab] = useState<TabKey>("attr");
  useEffect(() => {
    if (focusTab==="captive") { setTab("bag"); setBagCat("captive"); }
    else if (focusTab) setTab(focusTab);
  }, [focusTab, focusNonce]);
  const [pickItem, setPickItem] = useState<string | null>(null);
  const [bagCat, setBagCat] = useState<BagCategory>("all");
  const [lightbox, setLightbox] = useState<LightboxPayload | null>(null);
  const [drawBusyName, setDrawBusyName] = useState<string | null>(null);
  const [drawTick, setDrawTick] = useState(0);
  const [drawErr, setDrawErr] = useState("");

  const groups = useMemo(() => {
    const g: Record<GroupKey, RelationLike[]> = { kin: [], close: [], other: [] };
    for (const r of sheet?.relations || []) {
      if (!r?.name) continue;
      g[groupOf(r)].push(r);
    }
    return g;
  }, [sheet?.relations]);

  const allItems = useMemo(() => Object.values(grouped).flat(), [grouped]);
  const unifiedItemsAll = useMemo(() =>
    sheet ? cardBag(allItems, sheet.name, sheet.attire, concealed, sagaId) : [],
    [allItems, sheet, concealed, sagaId]);

  const ownSession=!fieldOnly && sheet && sessionId && (!playerName || playerName===sheet.name) ? sessionId : undefined;
  const held=useCaptiveList(tab==="bag" ? ownSession : undefined,sheet?.name);
  if (!sheet) {
    return <p className="py-16 text-center text-xs text-[var(--nv-text-muted)]">从左边名录里选一个人</p>;
  }

  const observer = fieldOnly || (playerName ? sheet.name !== playerName : !sessionId && !sheet.isPlayer);
  const pack = observer ? loadout ?? observerLoadout(unifiedItemsAll, concealed, !fieldOnly) : null;
  const visible = pack && !fieldOnly ? {
    gear: pack.gear,
    bag: glimpseBag(pack.bag, sagaId || "", sheet.name, (sheet.revealed?.inventory || []).map(i => i.name)),
  } : pack;
  const relCount = groups.kin.length + groups.close.length + groups.other.length;
  const relation = playerName && playerName !== sheet.name
    ? sheet.relations?.find(r => r.name === playerName)?.relation : "";
  const connections = [...new Set([sheet.relationNote, relation, sheet.innRelationship].filter(Boolean))].join(" · ");
  const age = sheet.family?.age ?? sheet.ageYears ?? sheet.age;
  const st = sheet.status;
  const vitals = readSheetVitals(sheet);
  const heldVisible=bagCat==="all" || bagCat==="captive";
  const total=unifiedItemsAll.length+held.rows.length;
  const unifiedItems = bagCat === "all" ? unifiedItemsAll : unifiedItemsAll.filter((x) => x.category === bagCat);
  const fam = familyLine(groups.kin);
  const kinByGen = GEN_ORDER.map((gen) => ({
    gen,
    people: groups.kin.filter((r) => (genOf(r.relation, r.name) || "same") === gen),
  }));

  const career = tab === "life" ? careerOf(sheet) : null;

  const selectedUnified = unifiedItems.find((i) => i.id === pickItem) || unifiedItems[0] || null;
  const drawItemImage = async (itemName: string, category: string, note: string) => {
    if (!sagaId || drawBusyName) return;
    setDrawBusyName(itemName);
    setDrawErr("");
    try {
      const r = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/items/image`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: itemName, category, note, with: sheet.name, force: true }),
      }).then((x) => x.json());
      if (!r?.ok) setDrawErr(String(r?.error || "生图失败"));
      else setDrawTick((v) => v + 1);
    } catch {
      setDrawErr("网络不稳，生图失败");
    } finally {
      setDrawBusyName(null);
    }
  };

  const town = sheet.origin === "town-night" || sheet.origin === "town-resident";
  const bio = town ? sheet.background || sheet.profile : undefined;
  const speech = sheet.speech || (town ? sheet.voice : undefined);
  const personality = bio && sheet.personality === bio ? undefined : sheet.personality;
  const cityChapter = typeof sheet.cityChapter === "string" ? sheet.cityChapter.trim() : "";
  const cityRelations = cityNotes(sheet.cityRelations);
  const shared = cityNotes(sheet.cityMemory).reverse();
  const personal = cityNotes(sheet.cityPersonal).reverse();
  const inn = town ? cityNotes(sheet.innMemory).reverse().filter((m) => !shared.includes(m)) : [];
  const memories = [...shared, ...inn, ...personal];
  const avatarUrl =
    sheet.avatarVersion && sagaId
      ? `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(sheet.name)}&v=${sheet.avatarVersion}`
      : "";
  const centerPortraitUrl = sheet.latestOutfitShot?.url || avatarUrl || sheet.portrait || (cardGender(sheet) ? portraitOrSilhouette(sheet.name, sheet) : "");
  const links = sheet.linked || [];
  const voice = sheet.companion;
  const effects = sheet.boonEffects || [];
  const TABS: Array<{ k: TabKey; label: string; n?: number }> = [
    { k: "attr", label: "概览" },
    { k: "skill", label: "本事" },
    { k: "bag", label: "物品栏", n: visible ? visible.bag.length : total },
    { k: "social", label: "人际", n: relCount },
    { k: "life", label: "生涯" },
    { k: "exp", label: "记忆", n: (sheet.experiences || []).length + (sheet.townMemories || []).length + memories.length },
  ];

  return (
    <div>
      {/* ── 页签：属性 / 本事 / 行囊 / 人际 / 生涯 ── */}
      {!fieldOnly && <div className={`zm-cs-tabs ${styles.tabs}`} aria-label="档案栏目">
        {TABS.map((t) => (
          <button
            key={t.k}
            aria-pressed={tab === t.k}
            onClick={() => setTab(t.k)}
            className={`zm-cs-tab${tab === t.k ? " on" : ""}`}
          >
            {t.label}
            {t.n ? <em>{t.n}</em> : null}
          </button>
        ))}
      </div>}

      {/* ═══ 记忆：策略 + 坊市暗处胶囊 + 章末自述 ═══ */}
      {tab === "exp" && (() => {
        const g = cardGender(sheet);
        const pronoun = /^(女|female|f)$/i.test(g) ? "她" : /^(男|male|m)$/i.test(g) ? "他" : "TA";
        const isRegular = sheet.memoryPolicy?.tier === "regular";
        const archiveList = sheet.townArchive || [];
        return (
        <>
          {[{ title: "与你的共同经历", notes: shared }, { title: "酒馆见闻", notes: inn }, { title: "个人经历", notes: personal }].map(({ title, notes }) => notes.length > 0 && (
            <Frame key={title} title={title} sub="最近的在前">
              <ol className="space-y-2 text-sm leading-relaxed">
                {notes.map((m, i) => (
                  <li key={i} className="break-words border-l-2 border-[var(--zm-zhu,#9B3A2C)]/50 pl-2">{m}</li>
                ))}
              </ol>
            </Frame>
          ))}
          {sheet.memoryPolicy?.summary && (
            <Frame title="记忆规则" sub={isRegular ? "路人轻量" : "核心人物"}>
              <p className="font-[var(--zm-kai,serif)] text-[12.5px] leading-relaxed text-[var(--zm-gray,#6f675b)]">
                {sheet.memoryPolicy.summary}
              </p>
            </Frame>
          )}
          <Frame title="坊市与暗处记忆" sub={(sheet.townMemories || []).length ? `${(sheet.townMemories || []).length} 条` : "暂无"}>
            {(sheet.townMemories || []).length === 0 && archiveList.length === 0 ? (
              <p className="zm-cs-empty">
                尚未在集市、商铺、黑市、擂台或暗牢留下互动记录。
              </p>
            ) : (
              <>
                {(sheet.townMemories || []).length > 0 && (
                  <ol className="zm-exp">
                    {(sheet.townMemories || []).map((m) => (
                      <li key={m.id} className="zm-exp-item">
                        <span className="zm-exp-when">第 {m.round} 轮 · {m.venue === "bedroom" ? "寝房" : m.venue === "shop" ? "商铺" : m.venue === "blackmarket" ? "黑市" : m.venue === "arena" ? "擂台" : m.venue === "dungeon" ? "暗牢" : "集市"}</span>
                        <p className="zm-exp-text" style={{ fontSize: 13.5 }}>{m.summary}</p>
                      </li>
                    ))}
                  </ol>
                )}
                {archiveList.length > 0 && (
                  <details className="mt-2 border-t border-dashed border-[rgba(120,98,66,0.25)] pt-2">
                    <summary className="cursor-pointer font-[var(--zm-kai,serif)] text-[12px] text-[var(--zm-gray,#6f675b)]">
                      早期归档记忆摘要（{archiveList.reduce((sum, a) => sum + (a.count || 1), 0)} 笔 · 跨章保留）
                    </summary>
                    <ol className="zm-exp mt-1.5">
                      {[...archiveList].reverse().map((a, idx) => (
                        <li key={`${a.fromRound}-${a.toRound}-${idx}`} className="zm-exp-item">
                          <span className="zm-exp-when">第 {a.fromRound}–{a.toRound} 轮 · 共 {a.count} 笔</span>
                          <p className="zm-exp-text" style={{ fontSize: 12.5 }}>{a.summary}</p>
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </>
            )}
          </Frame>

          <Frame title="个人自述经历" sub={(sheet.experiences || []).length ? `${(sheet.experiences || []).length} 条` : undefined}>
            {(sheet.experiences || []).length === 0 ? (
              <p className="zm-cs-empty">
                {isRegular
                  ? `${pronoun}还是路人，暂不单写自述；多次出现后会自动升为核心人物。`
                  : `${pronoun}还没有记下什么。经历会在分节收束或阶段汇总后由${pronoun}自己记下一条——只在真影响到${pronoun}的时候才写。`}
              </p>
            ) : (
              <ol className="zm-exp">
                {[...(sheet.experiences || [])].reverse().map((e, i) => (
                  <li key={`${e.chapter}-${e.round}-${i}`} className="zm-exp-item">
                    <span className="zm-exp-when">
                      第 {e.chapter} 节/章{e.round ? ` · 第 ${e.round} 轮` : ""}
                      {e.at ? ` · ${e.at}` : ""}
                    </span>
                    <p className="zm-exp-text">{e.text}</p>
                  </li>
                ))}
              </ol>
            )}
          </Frame>

          {/* 三层记忆的长期层——核心人物按节/万字/故事月压缩成 1 段，滚动保留 */}
          <Frame
            title="长期传记"
            sub={
              (sheet.biography || []).length
                ? `${(sheet.biography || []).length} 段`
                : isRegular ? "路人不压传记" : "尚未压缩"
            }
          >
            {(sheet.biography || []).length === 0 ? (
              <p className="zm-cs-empty">
                {isRegular
                  ? `路人轻量规则：${pronoun}仅保留最近 ${sheet.memoryPolicy?.capsuleKeep || 3} 条坊市与暗处胶囊，不压缩长期传记。`
                  : `${pronoun}还没有长期传记。核心人物的经历会按传记设置周期（节/章、万字或故事月）压缩成一段，最多滚动保留 ${sheet.memoryPolicy?.biographyMaxEntries ?? 20} 段。`}
              </p>
            ) : (
              <ol className="zm-exp">
                {[...(sheet.biography || [])].reverse().map((b, i) => (
                  <li key={b.id || `${b.fromChapter}-${b.toChapter}-${i}`} className="zm-exp-item">
                    <span className="zm-exp-when">
                      {b.fromChapter === b.toChapter ? `第 ${b.toChapter ?? "?"} 节/章` : `第 ${b.fromChapter ?? "?"}–${b.toChapter ?? "?"} 节/章`}
                      {b.fromDay || b.toDay ? ` · 故事日 ${b.fromDay ?? "?"}–${b.toDay ?? "?"}` : ""}
                      {b.at ? ` · ${String(b.at).slice(0, 10)}` : ""}
                    </span>
                    <p className="zm-exp-text">{b.text}</p>
                  </li>
                ))}
              </ol>
            )}
          </Frame>
        </>
        );
      })()}


      {/* ═══ 属性 ═══ */}
      {tab === "attr" && (
        <>
          {(links.length > 0 || voice || effects.length > 0) && (
            <Frame title="金手指">
              {links.map(link => (
                <div key={link.name} className="flex flex-wrap items-center gap-3 py-1">
                  <button type="button" className={styles.jump} onClick={() => onPickPerson?.(link.name)}>{link.name}</button>
                  <span>{link.kind} · {link.phase}</span>
                  {link.direct && onOpenChat && <button type="button" className={styles.jump} onClick={() => onOpenChat(link.name)}>传音</button>}
                </div>
              ))}
              {voice && <>
                <Row k="宿主" v={<button className={styles.jump} onClick={() => onPickPerson?.(voice.host)}>{voice.host}</button>} />
                {onOpenChat && (voice.host === playerName || voice.direct) && <button type="button" className={styles.jump} onClick={() => onOpenChat(sheet.name)}>传音</button>}
                {voice.memory?.length ? <Row k="近忆" v={voice.memory.at(-1)} /> : null}
              </>}
              {effects.map((buff, i) => <Row key={i} k="增益" v={buff.name + (buff.duration ? " · 余" + buff.duration + "轮" : " · 常驻")} />)}
            </Frame>
          )}
          {voice && !voice.embodied ? null : visible ? (
            <SeenLoadout
              pack={fieldOnly ? visible : { gear: visible.gear, bag: [] }}
              askItem={askItem}
              ownerName={sheet.name}
              portraitUrl={centerPortraitUrl}
            />
          ) : (
            <EquippedList
              inventory={unifiedItemsAll}
              ownerName={sheet.name}
              portraitUrl={centerPortraitUrl}
              sessionId={sessionId}
              readonly={!!sheet.dead}
              onPick={id => {
                setPickItem(id); setBagCat("all"); setTab("bag");
              }}
            />
          )}
          <div className={styles.profile}>
            <Frame title="名牒" sub={sheet.dead ? "已殁" : sheet.isPlayer ? "当前扮演" : undefined}>
              <Row k="身份" v={[...new Set([sheet.role, sheet.title].filter(Boolean))].join(" · ")} />
              <Row k="别名" v={cityNotes(sheet.aliases).join("、")} />
              <Row k="性别" v={cardGender(sheet) || "未详"} />
              <Row k="年岁" v={ageMark(age)} />
              {fieldOnly && <Row k="外貌" v={sheet.appearance} />}
              <Row k="势力" v={sheet.faction} />
              <Row k="任职" v={workshopDuty(sheet.craftPost)} />
              {!!sheet.knownAgreements?.length && <Row k="约定" v={
                <button className={styles.jump} onClick={() => setTab("life")}>已知 {sheet.knownAgreements.length} 笔</button>
              } />}
              <Row k="境界" v={sheet.realm} />
              {connections && <Row k="与你" v={<button className={styles.jump} onClick={() => setTab("social")}>{connections}</button>} />}
            </Frame>
            <Frame title={sheet.dead ? "离世前" : "此刻"} sub={sheet.lastAct?.round ? "第 " + sheet.lastAct.round + " 轮" : undefined}>
              <Row k="所在" v={st?.location || sheet.location || "行踪未明"} />
              <Row k="气血" v={vitals.hp==null?undefined:vitals.hp+"%"} />
              <Row k="心境" v={vitals.spirit} />
              {vitals.fainted && !sheet.dead && <Row k="神志" v="昏迷" />}
              <Row k="伤势" v={st?.injury} />
              <Row k="情绪" v={vitals.mood} />
              {sheet.lastAct?.line && <Row k="近况" v={sheet.lastAct.line} />}
              {!sheet.dead && sheet.pursuit?.what && <Row k="正忙" v={
                <button className={styles.jump} onClick={() => setTab("life")}>{sheet.pursuit.what}</button>
              } />}
            </Frame>
          </div>
          {!fieldOnly && <>
          <PracticePanel key={sheet.name} sheet={sheet} compact passive sessionId={contextSessionId||sessionId} sagaId={sagaId}/>

          {((town && (bio || sheet.cares)) || cityChapter || cityRelations.length > 0 || memories.length > 0) && (
            <Frame title="人物小传">
              {bio && <p className="mb-2 break-words text-sm leading-relaxed text-[var(--zm-ink,#1F1B15)]">{bio}</p>}
              {town && <Row k="牵挂" v={sheet.cares} />}
              {cityChapter && <p className="mt-2 break-words text-sm leading-relaxed"><b>生活近况　</b>{cityChapter}</p>}
              {cityRelations.length > 0 && <div className="mt-2 break-words text-sm leading-relaxed">
                <b>城中往来</b>
                {cityRelations.map((note, i) => <p key={i}>{note}</p>)}
              </div>}
              {memories.length > 0 && (
                <div className="mt-2 border-t border-[var(--nv-border-2)] pt-2">
                  <button type="button" onClick={() => setTab("exp")} className="text-sm font-semibold text-[var(--zm-zhu,#9B3A2C)] hover:underline">
                    最近见闻 · 查看全部（{memories.length}）
                  </button>
                  <p className="mt-1 break-words text-sm leading-relaxed">{memories[0]}</p>
                </div>
              )}
            </Frame>
          )}
          <Frame title="名望与风月" sub="长期记录 · 跨章保留">
            {(() => {
              const fame = sheet.repute?.fame ?? 0;
              const corr = Math.max(sheet.repute?.corruption ?? 0, sheet.worldStats?.corruption ?? 0);
              const partners = sheet.worldStats?.sexPartners ?? 0;
              const exposures = sheet.worldStats?.exposureCount ?? 0;
              const marks = sheet.repute?.marks || [];
              const dual = sheet.repute?.dualPartners || [];
              const tend = sheet.repute?.tend;
              const ledger = sheet.intimacyLedger;
              return (
                <>
                  {sheet.personalActs && <div className="zm-cs-row">
                    <span className="zm-cs-k">近况</span>
                    <span>{[sheet.personalActs.title,sheet.personalActs.last].filter(Boolean).join(" · ")}</span>
                  </div>}
                  <div className="zm-cs-row">
                    <span className="zm-cs-k" style={{ flex: "0 0 46px", fontSize: 12 }}>声望</span>
                    <span className="zm-cs-bar" style={{ height: 6 }}>
                      <i style={{ width: `${Math.max(0, Math.min(100, fame))}%`, background: "#2d6f57" }} />
                    </span>
                    <span className="zm-cs-num" style={{ fontSize: 12.5 }}>{fame} · {sheet.repute?.fameTier || "无名之辈"}</span>
                  </div>
                  <div className="zm-cs-row">
                    <span className="zm-cs-k" style={{ flex: "0 0 46px", fontSize: 12 }}>堕落</span>
                    <span className="zm-cs-bar" style={{ height: 6 }}>
                      <i style={{ width: `${Math.max(0, Math.min(100, corr))}%`, background: "#9B3A2C" }} />
                    </span>
                    <span className="zm-cs-num" style={{ fontSize: 12.5 }}>{corr} · {sheet.repute?.corruptionTier || "冰清玉洁"}</span>
                  </div>
                  <Row k="风月" v={`亲密人数 ${partners} · 交合 ${ledger?.encounters ?? 0} 次 · 露出 ${exposures}`} />
                  {ledger && ledger.encounters > 0 && (
                    <Row
                      k="交合"
                      v={`${ledger.partner} × ${ledger.encounters} 次${ledger.lastSummary ? `（最近第${ledger.lastRound}轮：${ledger.lastSummary}）` : ledger.lastRound ? `（最近第${ledger.lastRound}轮）` : ""}`}
                    />
                  )}
                  {marks.length > 0 && <Row k="传闻" v={marks.join("、")} />}
                  {tend && (tend.lust || tend.pure || tend.evil || tend.kind) ? (
                    <Row k="本性" v={`欲 ${tend.lust ?? 0} · 净 ${tend.pure ?? 0} · 邪 ${tend.evil ?? 0} · 善 ${tend.kind ?? 0}`} />
                  ) : null}
                  {dual.length > 0 && (
                    <Row k="双修" v={dual.map((d) => `${d.name}×${d.count}`).join("、")} />
                  )}
                  {sheet.worldStats?.lastNote && <Row k="近记" v={sheet.worldStats.lastNote} />}
                </>
              );
            })()}
          </Frame>

          {(sheet.appearance || personality || speech) && (
            <Frame title="此人">
              <Row k="外貌" v={sheet.appearance} />
              <Row k="性格" v={personality} />
              <Row k="说话" v={speech} />
            </Frame>
          )}

          {((!town && sheet.background) || sheet.notes || sheet.revealed?.insight) && (
            <Frame title="来历">
              {!town && sheet.background && <p className="mb-1.5 font-[var(--zm-kai,serif)] text-[13px] leading-[1.95] text-[var(--zm-ink,#1F1B15)]">{sheet.background}</p>}
              {sheet.revealed?.insight && (
                <p className="mb-1 border-l-2 border-[var(--zm-zhu,#9B3A2C)]/40 pl-2 font-[var(--zm-kai,serif)] text-[12px] leading-relaxed text-[var(--zm-gray,#8a8578)]">
                  你看出来的：{sheet.revealed.insight}
                </p>
              )}
              {sheet.notes && (
                <p className="font-[var(--zm-kai,serif)] text-[12px] leading-relaxed text-[var(--zm-gray,#8a8578)]">
                  备注：{sheet.notes}
                </p>
              )}
            </Frame>
          )}
          </>}
        </>
      )}

      {/* ═══ 本事 ═══ */}
      {tab === "skill" && <PracticePanel key={sheet.name} sheet={sheet} passive sessionId={contextSessionId||sessionId} sagaId={sagaId}/>}

      {tab === "bag" && visible && (visible.bag.length
        ? <SeenLoadout hideSlots pack={visible} askItem={askItem} ownerName={sheet.name} portraitUrl={centerPortraitUrl} />
        : <p className="py-8 text-center text-sm">未见随身物</p>)}
      {tab === "bag" && !visible && (
        <Frame title="统一物品栏" sub={total ? `共 ${total} 项` : ""}>
          <div className="mb-2.5 flex flex-wrap gap-1.5" role="tablist" aria-label="物品分类筛选">
            {bagCategories.map((cat) => {
              const cnt = cat === "all" ? total : cat === "captive" ? held.rows.length : unifiedItemsAll.filter((x) => x.category === cat).length;
              const active = bagCat === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setBagCat(cat)}
                  className={`rounded-md border px-2 py-0.5 font-[var(--zm-kai,serif)] text-[11.5px] transition-colors ${
                    active
                      ? "border-[#9b3a2c] bg-[#9b3a2c] text-white"
                      : "border-[rgba(120,98,66,0.3)] bg-white/60 text-[#5d4a3a] hover:border-[#9b3a2c]/60"
                  }`}
                >
                  {bagLabels[cat]} {cnt > 0 || (cat==="captive" && ownSession && !held.loading && !held.error) ? <span className="opacity-80">{cnt}</span> : null}
                </button>
              );
            })}
          </div>
          {drawErr && <p className="mb-2 text-[11px] text-[#9b3a2c]" role="alert">{drawErr}</p>}
          {heldVisible && held.error && <button type="button" className="mb-2 text-sm text-[#852c20] underline" onClick={held.reload}>重读抓获名单</button>}
          {unifiedItems.length === 0 && !(heldVisible && held.rows.length) ? (
            <p className="py-8 text-center font-[var(--zm-kai,serif)] text-[12px] text-[var(--zm-gray,#8a8578)]">
              {bagCat==="captive" ? !ownSession ? "本章未在进行" : held.loading ? "查阅中…" : held.error ? "" : "暂无抓获"
                : bagCat === "all" ? held.loading ? "查阅中…" : "身上没记着什么" : `「${bagLabels[bagCat]}」分类下暂时为空`}
            </p>
          ) : (
            <>
              <div className={`${styles.bag} mb-3 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5`}>
                {heldVisible && held.rows.map(person=>(
                  <CaptiveTile key={"captured:"+person.id} person={person} onOpen={()=>held.setOpened(person.id)} />
                ))}
                {unifiedItems.map((it) => (
                  <UnifiedItemCard
                    key={`${it.id}-${drawTick}`}
                    item={{ ...it, imageUrl: it.imageUrl ? `${it.imageUrl}${it.imageUrl.includes("?") ? "&" : "?"}t=${drawTick}` : undefined }}
                    selected={selectedUnified?.id === it.id}
                    onSelect={(x) => setPickItem(x.id)}
                    onPreview={setLightbox}
                    compact
                  />
                ))}
              </div>
              {selectedUnified && (
                <div className="rounded-lg border border-[#d6c5ad] bg-[#faf4ea] p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-[var(--zm-kai,serif)] text-[14.5px] font-semibold text-[#2a1f16]">{selectedUnified.name}</span>
                      <span className="rounded border border-[#d1bea2] bg-white px-1.5 py-0.5 text-[10.5px] text-[#6d5239]">
                        {UNIFIED_CATEGORY_LABEL[selectedUnified.category]} · {selectedUnified.craft ? "工坊制 · 第 " + selectedUnified.craft.id.replace(/^wf:/, "") + " 号" : selectedUnified.rarityLabel + "品"}
                      </span>
                      <span className="text-[11px] text-[#7a6350]">数量 ×{selectedUnified.quantity}</span>
                      {selectedUnified.price > 0 && <span className="text-[11px] text-[#8a6a2e]">估价 {selectedUnified.price}</span>}
                      {selectedUnified.worn && (
                        <span className="rounded bg-[#9b3a2c] px-1.5 py-0.5 text-[10px] text-white">
                          {selectedUnified.slotLabel || "穿戴中"}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {sagaId && selectedUnified.category !== "currency" && (
                        <button
                          type="button"
                          disabled={!!drawBusyName}
                          onClick={() => void drawItemImage(selectedUnified.name, selectedUnified.category, selectedUnified.description)}
                          className="rounded border border-[#cbb79b] bg-white px-2 py-0.5 text-[11px] text-[#5c4836] hover:border-[#9b3a2c] hover:text-[#9b3a2c] disabled:opacity-50"
                        >
                          {drawBusyName === selectedUnified.name ? "绘图中…" : "绘制外观"}
                        </button>
                      )}
                      {onUseItem && !selectedUnified.craft && !allItems.some(i => i.craft && i.name === selectedUnified.name) && (
                        <button
                          type="button"
                          onClick={() => onUseItem(selectedUnified.name)}
                          className="rounded border border-[#9b3a2c]/60 bg-[#9b3a2c] px-2.5 py-0.5 text-[11px] text-white hover:opacity-90"
                        >
                          {packVerb(allItems.find(i => i.name === selectedUnified.name) || {})}
                        </button>
                      )}
                    </div>
                  </div>
                  {selectedUnified.craft && <CraftRecord item={selectedUnified}
                    sessionId={onUseItem && !sheet.dead ? sessionId : undefined} />}
                  {onUseItem && sessionId && allItems.filter(i => i.name === selectedUnified.name).length <= 1 && <ShowPossession key={sessionId + selectedUnified.name}
                    sessionId={sessionId} item={selectedUnified.name} />}
                  {selectedUnified.source && selectedUnified.source !== selectedUnified.description &&
                    <p className="text-xs text-[#785c40]">来源　{selectedUnified.source}</p>}
                  {selectedUnified.tags.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {selectedUnified.tags.map((t) => (
                        <span key={t} className="rounded bg-[#ece0cf] px-1.5 py-0.5 text-[10px] text-[#6d5239]">
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                  <p className="mt-1.5 font-[var(--zm-kai,serif)] text-[12px] leading-relaxed text-[#5e4b3a]">
                    {selectedUnified.description || "暂无额外说明"}
                  </p>
                </div>
              )}
            </>
          )}
          {ownSession && held.opened && <CaptiveCard key={ownSession+held.opened} sessionId={ownSession}
            id={held.opened} startOpen={false} close={()=>held.setOpened("")} />}
          <ImageLightbox item={lightbox} onClose={() => setLightbox(null)} />
        </Frame>
      )}

      {/* ═══ 人际（谱系 + 好感点）═══ */}
      {tab === "social" && (
        <Frame
          title="人际"
          sub={`${relCount} 人${fam ? ` · ${fam}` : ""}`}
        >
          {connections && <Row k="与你" v={connections} />}
          {relCount === 0 ? (
            <p className="py-8 text-center font-[var(--zm-kai,serif)] text-[12px] text-[var(--zm-gray,#8a8578)]">
              {connections ? "暂无其他关系" : "还没有记下谁"}
            </p>
          ) : (
            <div>
              {groups.kin.length > 0 &&
                kinByGen.map(({ gen, people }) => {
                  const self = gen === "same";
                  if (!people.length && !self) return null;
                  return (
                    <RelRow key={gen} label={GEN_LABEL[gen]}>
                      {self && <PersonChip name={sheet.name} relation="他" kind="kin" self />}
                      {people.map((r, i) => (
                        <PersonChip key={`${r.name}-${i}`} name={r.name!} relation={r.relation} kind="kin" level={r.level} onPick={onPickPerson} />
                      ))}
                    </RelRow>
                  );
                })}
              {groups.close.length > 0 && (
                <RelRow label="师门 · 友" muted>
                  {groups.close.map((r, i) => (
                    <PersonChip key={`${r.name}-${i}`} name={r.name!} relation={r.relation} kind="close" level={r.level} onPick={onPickPerson} />
                  ))}
                </RelRow>
              )}
              {groups.other.length > 0 && (
                <RelRow label="其余" muted>
                  {groups.other.map((r, i) => (
                    <PersonChip key={`${r.name}-${i}`} name={r.name!} relation={r.relation} kind="other" level={r.level} onPick={onPickPerson} />
                  ))}
                </RelRow>
              )}
            </div>
          )}
          {relCount > 0 && (
            <p className="mt-2 border-t border-dashed border-[rgba(120,98,66,0.2)] pt-1.5 font-[var(--zm-kai,serif)] text-[11px] text-[var(--zm-gray,#8a8578)]">
              <span style={{ color: GROUP_COLOR.kin }}>● 家族 {groups.kin.length}</span>
              <span className="mx-2" />
              <span style={{ color: GROUP_COLOR.close }}>● 亲密 {groups.close.length}</span>
              <span className="mx-2" />
              <span style={{ color: GROUP_COLOR.other }}>● 其余 {groups.other.length}</span>
              <span className="mx-2 opacity-60">· 五点＝生死之交</span>
            </p>
          )}
        </Frame>
      )}

      {/* ═══ 生涯 ═══ */}
      {tab === "life" && career && (
        <>
          <CharacterLife name={sheet.name} career={career} busyWith={sheet.pursuit?.what} />
          {sheet.pursuit && (
            <Frame title="手上那件事" sub="进行中">
                <div className="mb-2">
                  <div className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 font-[var(--zm-kai,serif)] text-[13px] leading-relaxed text-[var(--zm-ink,#1F1B15)]">
                      {sheet.pursuit.place ? `在${sheet.pursuit.place}，` : ""}
                      {sheet.pursuit.what}
                    </span>
                    <span className="zm-cs-num">
                      {sheet.pursuit.step}/{sheet.pursuit.of}
                    </span>
                  </div>
                  <div className="zm-cs-bar mt-1">
                    <i
                      style={{
                        width: `${Math.round((sheet.pursuit.step / Math.max(1, sheet.pursuit.of)) * 100)}%`,
                        background: "var(--zm-zhu,#9B3A2C)",
                      }}
                    />
                  </div>
                  {sheet.pursuit.yield?.name && (
                    <p className="mt-1 font-[var(--zm-kai,serif)] text-[11.5px] text-[var(--zm-gray,#8a8578)]">
                      办成了，会得着一件{sheet.pursuit.yield.name}。
                    </p>
                  )}
                </div>
            </Frame>
          )}
          {!sheet.isPlayer && (
            <Frame title="自主行动" sub="查看生涯不调用模型">
              <label className="flex items-start gap-2 text-sm leading-relaxed">
                <input type="checkbox" className="mt-1 shrink-0" checked={!!sheet.live}
                  disabled={liveSaving || allLive || !onToggleLive} onChange={e => onToggleLive?.(e.target.checked)} />
                <span>
                  单独开启自主行动
                  <span className="mt-1 block text-[13px]">
                    {allLive ? "当前已开启「众生自行」，个人开关暂不生效。自主行动可能消耗模型额度。" :
                      sheet.live ? "已允许该角色自行行动，可能消耗模型额度。" : "已关闭。已知经历照常记录。"}
                  </span>
                </span>
              </label>
            </Frame>
          )}
        </>
      )}
    </div>
  );
}
