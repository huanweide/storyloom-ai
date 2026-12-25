"use client";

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
 *   ④ **品质色**：本事按加成数字分五档（微/下/中/上/绝），本色是朱、赭、紫、蓝、绿；
 *   ⑤ **好感点**：人际一栏每个人后面五个点，一档一点；
 *   ⑥ **装裱角标**：一页一块，四角留两个朱色角标——像装裱，不像卡片。
 *
 * 只学结构，不抄深色木头底：产品是宣纸朱墨，硬改深色会跟正文打架。
 * 判据（谁在上一代、谁算家族）全在 `@/core/game/kin-tree`，这里只管画。
 */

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
import { itemGlyph } from "@/core/game/item-glyph";
import {
  UNIFIED_CATEGORY_LABEL,
  UNIFIED_CATEGORY_ORDER,
  buildUnifiedInventory,
  type UnifiedCategory,
} from "@/core/game/unified-inventory";
import { UnifiedItemCard } from "./UnifiedItemCard";
import { ImageLightbox, type LightboxPayload } from "./ImageLightbox";

type GroupKey = KinGroup;

export interface SheetItemLike {
  /** 分级记忆与自述压缩策略（core 完整 / regular 轻量） */
  memoryPolicy?: { tier: "core" | "regular"; summary: string; capsuleKeep: number; compressEveryChapters: number; biographyMaxEntries: number };
  /** 兵刃与法宝 */
  weapons?: string[];
  name: string;
  category?: string;
  owner?: string;
  broken?: boolean;
  effect?: string;
  hidden?: boolean;
  quantity?: number;
}

export interface SheetLike {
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
  age?: string;
  gender?: string;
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
const CAT_COLOR: Record<string, string> = {
  equipment: "#9B3A2C",
  quest: "#B5713C",
  consumable: "#4F7A5B",
  currency: "#8A6A2E",
  other: "#8A8578",
};
const CAT_LABEL: Record<string, string> = {
  equipment: "装备",
  quest: "信物",
  consumable: "消耗",
  currency: "钱",
  other: "杂物",
};
const CAT_ORDER = ["equipment", "quest", "consumable", "currency", "other"];

/**
 * 本事的品阶：按加成数字分五档。
 *
 * 为什么不写死品阶——档案里只有「断岳九式（近战 +25）」这一行字，
 * 没有"绝品/上品"字段。凭空标品阶是编数据；按数字分档是读数据。
 * 图例里明写「按加成分档」，玩家看得见依据。
 */
const GRADES = [
  { min: 25, label: "绝", color: "#9B3A2C" },
  { min: 20, label: "上", color: "#B5713C" },
  { min: 15, label: "中", color: "#6B4E7D" },
  { min: 10, label: "下", color: "#3F6E8C" },
  { min: -999, label: "微", color: "#4F7A5B" },
];
function gradeOf(ability: string) {
  const m = ability.match(/[+＋]\s*(\d+)/);
  const n = m ? Number(m[1]) : 0;
  const g = GRADES.find((x) => n >= x.min)!;
  return { ...g, bonus: m ? `+${m[1]}` : "" };
}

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
  sheet, grouped, onUseItem, onPickPerson, onToggleLive, liveSaving, focusTab, focusNonce, sagaId,
}: {
  sheet: SheetLike | null;
  grouped: Record<string, SheetItemLike[]>;
  onUseItem?: (name: string) => void;
  onPickPerson?: (name: string) => void;
  onToggleLive?: (next: boolean) => void;
  liveSaving?: boolean;
  /** v3.92.0：外部（右栏「记录」的时间线）一键跳进来时指定要切的页签 */
  focusTab?: TabKey | null;
  focusNonce?: number;
  /** 统一物品栏共用同一个生图与哈希缓存接口 */
  sagaId?: string;
}) {
  const [tab, setTab] = useState<TabKey>("attr");
  useEffect(() => {
    if (focusTab) setTab(focusTab);
  }, [focusTab, focusNonce]);
  const [openChapter, setOpenChapter] = useState<number | null>(null);
  const [pickItem, setPickItem] = useState<string | null>(null);
  const [bagCat, setBagCat] = useState<UnifiedCategory>("all");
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

  if (!sheet) {
    return <p className="py-16 text-center text-xs text-[var(--nv-text-muted)]">从左边名录里选一个人</p>;
  }

  const relCount = groups.kin.length + groups.close.length + groups.other.length;
  const items = CAT_ORDER.flatMap((c) => grouped[c] || []);
  const stray = Object.entries(grouped)
    .filter(([k]) => !CAT_ORDER.includes(k))
    .flatMap(([, v]) => v);
  const allItems = [...items, ...stray];
  const unifiedItemsAll = useMemo(() => {
    return buildUnifiedInventory({
      items: allItems.map((it) => ({
        name: it.name,
        quantity: it.quantity ?? 1,
        category: it.category || "other",
        source: it.effect || "",
        acquiredRound: 0,
        owner: it.owner || sheet.name,
        damaged: Boolean(it.broken),
        hidden: Boolean(it.hidden),
        description: it.effect || "",
        price: Number((it as any).price) || 0,
        equipped: Boolean((it as any).equipped),
      })),
      owner: sheet.name,
      attire: (sheet as any).attire,
      sagaId,
      filter: "all",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet.name, (sheet as any).attire, sagaId, drawTick, allItems.length]);
  const unifiedItems = bagCat === "all" ? unifiedItemsAll : unifiedItemsAll.filter((x) => x.category === bagCat);
  const abilities = sheet.abilities || [];
  const fam = familyLine(groups.kin);
  const kinByGen = GEN_ORDER.map((gen) => ({
    gen,
    people: groups.kin.filter((r) => (genOf(r.relation, r.name) || "same") === gen),
  }));

  const hp = sheet.status?.hp;
  const spirit = sheet.status?.spirit;
  const hasLine =
    !!sheet.pursuit || (sheet.deeds && sheet.deeds.length > 0) || (sheet.chapters && sheet.chapters.length > 0);

  const selectedUnified = unifiedItems.find((i) => i.name === pickItem) || unifiedItems[0] || null;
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

  const TABS: Array<{ k: TabKey; label: string; n?: number }> = [
    { k: "attr", label: "属性" },
    { k: "skill", label: "本事", n: abilities.length },
    { k: "bag", label: "物品栏", n: unifiedItemsAll.length },
    { k: "social", label: "人际", n: relCount },
    { k: "life", label: "生涯" },
    { k: "exp", label: "记忆", n: (sheet.experiences || []).length + (sheet.townMemories || []).length },
  ];

  return (
    <div>
      {/* ── 页签：属性 / 本事 / 行囊 / 人际 / 生涯 ── */}
      <div className="zm-cs-tabs">
        {TABS.map((t) => (
          <button
            key={t.k}
            onClick={() => setTab(t.k)}
            className={`zm-cs-tab${tab === t.k ? " on" : ""}`}
          >
            {t.label}
            {t.n ? <em>{t.n}</em> : null}
          </button>
        ))}
      </div>

      {/* ═══ 记忆：策略 + 坊市暗处胶囊 + 章末自述 ═══ */}
      {tab === "exp" && (() => {
        const g = String(sheet.gender || "").trim();
        const pronoun = /^(女|female|f)$/i.test(g) ? "她" : /^(男|male|m)$/i.test(g) ? "他" : "TA";
        const isRegular = sheet.memoryPolicy?.tier === "regular";
        const archiveList = sheet.townArchive || [];
        return (
        <>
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
                        <span className="zm-exp-when">第 {m.round} 轮 · {m.venue === "shop" ? "商铺" : m.venue === "blackmarket" ? "黑市" : m.venue === "arena" ? "擂台" : m.venue === "dungeon" ? "暗牢" : "集市"}</span>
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
          <Frame title="名牒">
            {sheet.gender || sheet.faction || sheet.realm || sheet.role || sheet.title || sheet.age ? (
              <>
                <Row k="性别" v={sheet.gender || "待确认"} />
                <Row k="势力" v={sheet.faction} />
                <Row
                  k="境界"
                  v={sheet.realm ? <span className="text-[15px] text-[var(--zm-zhu,#9B3A2C)]">{sheet.realm}</span> : undefined}
                />
                <Row k="身份" v={[sheet.role, sheet.title].filter(Boolean).join(" · ")} />
                <Row k="年岁" v={sheet.age} />
                {sheet.dead && <Row k="名号" v="已殁" />}
              </>
            ) : (
              <p className="py-3 text-center font-[var(--zm-kai,serif)] text-[12px] text-[var(--zm-gray,#8a8578)]">
                档案尚未填写。点击左侧「补全设定」，由模型依据世界观生成。
              </p>
            )}
          </Frame>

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

          <Frame title="此刻" sub="五层分开看">
            <div className="zm-cs-row">
              <span className="zm-cs-k">体力</span>
              <span className="zm-cs-bar">
                <i style={{ width: `${Math.max(0, Math.min(100, hp ?? 0))}%`, background: "var(--zm-zhu,#9B3A2C)" }} />
              </span>
              <span className="zm-cs-num">{typeof hp === "number" ? hp : "—"}</span>
            </div>
            <div className="zm-cs-row">
              <span className="zm-cs-k">精神</span>
              <span className="zm-cs-bar">
                <i style={{ width: `${Math.max(0, Math.min(100, spirit ?? 0))}%`, background: "var(--zm-green,#223B34)" }} />
              </span>
              <span className="zm-cs-num">{typeof spirit === "number" ? spirit : "—"}</span>
            </div>
            <Row k="伤势" v={sheet.status?.injury} />
            <Row k="情绪" v={sheet.status?.mood} />
            <Row k="所在" v={sheet.status?.location} />
          </Frame>

          {(sheet.appearance || sheet.personality || sheet.speech) && (
            <Frame title="此人">
              <Row k="外貌" v={sheet.appearance} />
              <Row k="性格" v={sheet.personality} />
              <Row k="说话" v={sheet.speech} />
            </Frame>
          )}

          {(sheet.background || sheet.notes || sheet.revealed?.insight) && (
            <Frame title="来历">
              {sheet.background && <p className="mb-1.5 font-[var(--zm-kai,serif)] text-[13px] leading-[1.95] text-[var(--zm-ink,#1F1B15)]">{sheet.background}</p>}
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
        </>
      )}

      {/* ═══ 本事 ═══ */}
      {tab === "skill" && (
        <>
          {Array.isArray(sheet.weapons) && sheet.weapons.length > 0 && (
            <Frame title="随身兵刃与法宝" sub={`${sheet.weapons.length} 件`}>
              <div className="flex flex-wrap gap-1.5">
                {sheet.weapons.map((w) => (
                  <span key={w} className="border border-[rgba(155,58,44,0.38)] bg-[#f7efe0] px-2.5 py-1 font-[var(--zm-kai,serif)] text-[13px] text-[var(--zm-ink,#1F1B15)]">
                    {w}
                  </span>
                ))}
              </div>
            </Frame>
          )}
          <Frame title="本事" sub={abilities.length ? `${abilities.length} 项 · 按加成分档 · 检定时真加成` : "还没有"}>
          {abilities.length === 0 ? (
            <p className="py-6 text-center font-[var(--zm-kai,serif)] text-[12px] text-[var(--zm-gray,#8a8578)]">
              尚无能力记录。点击左侧「补全设定」。
            </p>
          ) : (
            <div className="grid gap-1.5 sm:grid-cols-2">
              {abilities.map((a) => {
                const g = gradeOf(a);
                const label = a.replace(/[（(][^）)]*[）)]/g, "").trim();
                const note = (a.match(/[（(]([^）)]*)[）)]/) || [])[1] || "";
                return (
                  <div
                    key={a}
                    className="flex items-stretch gap-2 border border-[rgba(120,98,66,0.28)] bg-white/30"
                    style={{ borderLeft: `3px solid ${g.color}` }}
                  >
                    <div className="min-w-0 flex-1 py-1.5 pl-2">
                      <p className="truncate font-[var(--zm-kai,serif)] text-[13px] text-[var(--zm-ink,#1F1B15)]">{label}</p>
                      {note && (
                        <p className="mt-0.5 truncate font-[var(--zm-kai,serif)] text-[11px] text-[var(--zm-gray,#8a8578)]">{note}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-center justify-center px-2" style={{ color: g.color }}>
                      <span className="font-[var(--zm-kai,serif)] text-[14px] leading-none">{g.label}</span>
                      <span className="mt-0.5 font-[var(--zm-mono,monospace)] text-[10.5px] leading-none opacity-80">{g.bonus}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Frame>
        </>
      )}

      {/* ═══ 统一物品栏（衣物/器具/货品/消耗/货币）═══ */}
      {tab === "bag" && (
        <Frame title="统一物品栏" sub={unifiedItemsAll.length ? `共 ${unifiedItemsAll.length} 项 · 衣物、器具与货币同账` : "空"}>
          <div className="mb-2.5 flex flex-wrap gap-1.5" role="tablist" aria-label="物品分类筛选">
            {UNIFIED_CATEGORY_ORDER.map((cat) => {
              const cnt = cat === "all" ? unifiedItemsAll.length : unifiedItemsAll.filter((x) => x.category === cat).length;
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
                  {UNIFIED_CATEGORY_LABEL[cat]} {cnt > 0 ? <span className="opacity-80">{cnt}</span> : null}
                </button>
              );
            })}
          </div>
          {drawErr && <p className="mb-2 text-[11px] text-[#9b3a2c]" role="alert">{drawErr}</p>}
          {unifiedItems.length === 0 ? (
            <p className="py-8 text-center font-[var(--zm-kai,serif)] text-[12px] text-[var(--zm-gray,#8a8578)]">
              {bagCat === "all" ? "身上没记着什么" : `「${UNIFIED_CATEGORY_LABEL[bagCat]}」分类下暂时为空`}
            </p>
          ) : (
            <>
              <div className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
                {unifiedItems.map((it) => (
                  <UnifiedItemCard
                    key={`${it.id}-${drawTick}`}
                    item={{ ...it, imageUrl: it.imageUrl ? `${it.imageUrl}${it.imageUrl.includes("?") ? "&" : "?"}t=${drawTick}` : undefined }}
                    selected={selectedUnified?.id === it.id}
                    onSelect={(x) => setPickItem(x.name)}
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
                        {UNIFIED_CATEGORY_LABEL[selectedUnified.category]} · {selectedUnified.rarityLabel}品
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
                      {onUseItem && selectedUnified.category !== "currency" && (
                        <button
                          type="button"
                          onClick={() => onUseItem(selectedUnified.name)}
                          className="rounded border border-[#9b3a2c]/60 bg-[#9b3a2c] px-2.5 py-0.5 text-[11px] text-white hover:opacity-90"
                        >
                          {selectedUnified.category === "clothing" ? "穿戴 / 调整" : "使用"}
                        </button>
                      )}
                    </div>
                  </div>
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
          <ImageLightbox item={lightbox} onClose={() => setLightbox(null)} />
        </Frame>
      )}

      {/* ═══ 人际（谱系 + 好感点）═══ */}
      {tab === "social" && (
        <Frame
          title="人际"
          sub={`${relCount} 人${fam ? ` · ${fam}` : ""}`}
        >
          {relCount === 0 ? (
            <p className="py-8 text-center font-[var(--zm-kai,serif)] text-[12px] text-[var(--zm-gray,#8a8578)]">
              还没有记下谁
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
      {tab === "life" && (
        <>
          {!sheet.isPlayer && (
            <Frame title="自主行动" sub="关着＝一次模型都不调">
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-[3px] shrink-0"
                  checked={!!sheet.live}
                  disabled={liveSaving}
                  onChange={(e) => onToggleLive?.(e.target.checked)}
                />
                <span className="min-w-0 flex-1 font-[var(--zm-kai,serif)] text-[13px] leading-relaxed text-[var(--zm-ink,#1F1B15)]">
                  你不在场时，他也会自行活动
                  <span className="mt-0.5 block text-[11.5px] text-[var(--zm-gray,#8a8578)]">
                    想不出会留下什么后果，他就什么也不做——不会为了生成而生成。
                  </span>
                </span>
              </label>
              {sheet.lastAct?.line && (
                <p className="mt-1.5 border-t border-dashed border-[rgba(120,98,66,0.2)] pt-1.5 font-[var(--zm-kai,serif)] text-[11.5px] leading-relaxed text-[var(--zm-gray,#8a8578)]">
                  最近（第 {sheet.lastAct.round} 轮）：{sheet.lastAct.line}
                </p>
              )}
            </Frame>
          )}

          {hasLine && (
            <Frame title="手上那件事" sub="你不在场时也在走">
              {sheet.pursuit && (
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
              )}

              {sheet.deeds && sheet.deeds.length > 0 && (
                <ul className="space-y-1">
                  {sheet.deeds.slice(-4).reverse().map((d, i) => (
                    <li key={i} className="flex gap-2 border-b border-dashed border-[rgba(120,98,66,0.14)] pb-1 last:border-0 last:pb-0">
                      <span className="zm-cs-num shrink-0">{d.round}</span>
                      <span className="min-w-0 flex-1 font-[var(--zm-kai,serif)] text-[12px] leading-relaxed text-[var(--zm-ink,#1F1B15)]">
                        {d.text}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Frame>
          )}

          {sheet.chapters && sheet.chapters.length > 0 && (
            <Frame title="他这一世" sub={`${sheet.chapters.length} 章`}>
              <div className="space-y-1">
                {sheet.chapters.map((c, i) => (
                  <div key={`${c.round}-${i}`} className="border border-[rgba(120,98,66,0.24)] bg-white/25">
                    <button
                      onClick={() => setOpenChapter(openChapter === i ? null : i)}
                      className="flex w-full items-baseline gap-2 px-2 py-1 text-left"
                    >
                      <span className="zm-cs-num shrink-0">{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate font-[var(--zm-kai,serif)] text-[13px] text-[var(--zm-ink,#1F1B15)]">
                        《{c.title}》
                      </span>
                      <span className="zm-cs-num shrink-0">第 {c.round} 轮</span>
                    </button>
                    {openChapter === i && (
                      <div className="space-y-1 border-t border-dashed border-[rgba(120,98,66,0.2)] px-2.5 py-1.5">
                        {c.text.split(/\n+/).filter(Boolean).map((p, k) => (
                          <p key={k} className="font-[var(--zm-kai,serif)] text-[13px] leading-[1.95] text-[var(--zm-ink,#1F1B15)]">
                            {p}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Frame>
          )}

          {!sheet.isPlayer && !hasLine && (
            <p className="py-8 text-center font-[var(--zm-kai,serif)] text-[12px] text-[var(--zm-gray,#8a8578)]">
              他还没开始自己的事——你不在的时候，他也可能整天什么也没干
            </p>
          )}
        </>
      )}
    </div>
  );
}
