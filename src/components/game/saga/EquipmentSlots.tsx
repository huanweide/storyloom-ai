"use client";

import { useMemo, useState } from "react";
import type { AttireSlot } from "@/core/game/attire";
import type { CardLoadout } from "@/core/game/card-loadout";
import { effectText } from "@/core/game/character-dossier";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import type { UnifiedInventoryItem } from "@/core/game/unified-inventory";
import { useWorkshopWardrobe } from "./useWorkshopWardrobe";
import styles from "./EquipmentSlots.module.css";

export type EquipmentSlotKey =
  | "held"
  | "weapon"
  | "armor"
  | "accessory"
  | "equipment"
  | "outer"
  | "top"
  | "bottom"
  | "shoes";

export interface EquipmentSlotMeta {
  key: EquipmentSlotKey;
  label: string;
}

export interface EquipmentZoneMeta {
  key: "weapon" | "gear" | "clothing";
  title: string;
  slots: readonly EquipmentSlotMeta[];
}

/** 固定三区 9 槽位（供角色卡与包 4 群战右侧背包装备栏统一复用） */
export const EQUIPMENT_ZONES: readonly EquipmentZoneMeta[] = [
  {
    key: "weapon",
    title: "武器",
    slots: [
      { key: "held", label: "手持" },
      { key: "weapon", label: "兵器" },
    ],
  },
  {
    key: "gear",
    title: "装备",
    slots: [
      { key: "armor", label: "护甲" },
      { key: "accessory", label: "配饰" },
      { key: "equipment", label: "装备" },
    ],
  },
  {
    key: "clothing",
    title: "衣服",
    slots: [
      { key: "outer", label: "外袍" },
      { key: "top", label: "上衣" },
      { key: "bottom", label: "下装" },
      { key: "shoes", label: "鞋履" },
    ],
  },
] as const;

const CLOTHING_SLOTS: readonly EquipmentSlotMeta[] = EQUIPMENT_ZONES[2].slots;
const GEAR_SLOTS: readonly EquipmentSlotMeta[] = EQUIPMENT_ZONES[1].slots;
const WEAPON_SLOTS: readonly EquipmentSlotMeta[] = EQUIPMENT_ZONES[0].slots;

const SLOT_SET = new Set<string>([
  "held",
  "weapon",
  "armor",
  "accessory",
  "equipment",
  "outer",
  "top",
  "bottom",
  "shoes",
]);

const HIDDEN_SLOTS = new Set(["intimate", "underwear", "hosiery"]);

const ATTIRE_SLOT_MAP: Record<EquipmentSlotKey, AttireSlot> = {
  held: "held",
  weapon: "held",
  armor: "armor",
  accessory: "accessory",
  equipment: "accessory",
  outer: "outer",
  top: "top",
  bottom: "bottom",
  shoes: "shoes",
};

const WEAPON_NAME_RE = /剑|刀|枪|棍|棒|弓|匕|矛|戟|斧|鞭|扇|弩|刃|锤|刺|杖|笛|箫/;
const ARMOR_NAME_RE = /甲|盔|铠|护心|盾|胄/;
const OUTER_NAME_RE = /袍|披风|斗篷|大氅|鹤氅|罩衫|外衣/;
const TOP_NAME_RE = /衫|短打|上衣|袄|褂|襦|中衣/;
const BOTTOM_NAME_RE = /裙|裤|裳|下装/;
const SHOES_NAME_RE = /靴|鞋|履|屐/;
const ACC_NAME_RE = /簪|佩|玉|环|戒|链|令|牌|带|扣|囊|穗|坠|珠|钗/;

function isSlotKey(raw: unknown): raw is EquipmentSlotKey {
  return typeof raw === "string" && SLOT_SET.has(raw);
}

/** 推断物品所属的 9 固定槽位（忽略体内物与贴身私衣槽） */
export function resolveEquipmentSlot(item: UnifiedInventoryItem): EquipmentSlotKey | null {
  const explicit = item.slot || item.craft?.slot;
  if (explicit?.startsWith("insert:") || (explicit && HIDDEN_SLOTS.has(explicit))) return null;
  if (isSlotKey(explicit)) return explicit;

  if (item.category === "currency" || item.category === "consumable") return null;
  const rawCat = String(item.rawCategory || "").toLowerCase();
  if (rawCat === "weapon") return "weapon";
  if (rawCat === "armor") return "armor";
  if (rawCat === "accessory") return "accessory";

  const name = String(item.name || "");
  if (ARMOR_NAME_RE.test(name)) return "armor";
  if (WEAPON_NAME_RE.test(name)) return "weapon";
  if (OUTER_NAME_RE.test(name)) return "outer";
  if (SHOES_NAME_RE.test(name)) return "shoes";
  if (BOTTOM_NAME_RE.test(name)) return "bottom";
  if (TOP_NAME_RE.test(name)) return "top";
  if (ACC_NAME_RE.test(name)) return "accessory";
  if (rawCat === "equipment" || item.category === "clothing") return "equipment";
  return null;
}

/** 找出可穿到指定槽位的背包候选物品 */
export function candidatesForSlot(
  inventory: UnifiedInventoryItem[],
  slot: EquipmentSlotKey,
  currentId?: string,
): UnifiedInventoryItem[] {
  return inventory.filter((item) => {
    if (item.id === currentId) return false;
    if (item.worn) return false;
    const rawSlot = item.slot || item.craft?.slot;
    if (rawSlot?.startsWith("insert:") || (rawSlot && HIDDEN_SLOTS.has(rawSlot))) return false;
    const target = resolveEquipmentSlot(item);
    if (!target) return false;
    if (target === slot) return true;
    if (slot === "weapon" && target === "held") return true;
    if (slot === "held" && target === "weapon") return true;
    return false;
  });
}

function statusOf(item: UnifiedInventoryItem): { label: string; tone: "ok" | "warn" | "bad" } {
  const damaged = item.damaged || (item.craft ? item.craft.durability <= 0 : false);
  if (damaged) return { label: "待修整", tone: "bad" };
  if (item.equipped) return { label: "生效", tone: "ok" };
  return { label: "衣装未整", tone: "warn" };
}

function isDamaged(item: UnifiedInventoryItem): boolean {
  return Boolean(item.damaged || (item.craft ? item.craft.durability <= 0 : false));
}

function rarityClass(item?: UnifiedInventoryItem): string {
  switch (item?.rarity) {
    case "legend": return styles.rarityLegend;
    case "rare": return styles.rarityRare;
    case "fine": return styles.rarityFine;
    default: return styles.rarityCommon;
  }
}

/** 古风单色线框器物图标（9 槽位各一专属轮廓，无 emoji、无外部依赖） */
function SlotGlyph({ slot }: { slot: EquipmentSlotKey }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className: styles.slotIcon,
    "aria-hidden": true,
  };
  switch (slot) {
    case "held": // 长剑
      return (
        <svg {...common}>
          <path d="M19 5L9.5 14.5" />
          <path d="M19 5l-3 .6-5.8 5.8" />
          <path d="M19 5l-.6 3-5.8 5.8" />
          <path d="M7.5 12.5l4 4" />
          <path d="M8.5 15.5L5.5 18.5" />
          <circle cx="5" cy="19" r="1" />
        </svg>
      );
    case "weapon": // 交叉双刃
      return (
        <svg {...common}>
          <path d="M5 19l9-9" />
          <path d="M14 10l4-5-1.5 5-2.5 0z" />
          <path d="M19 19l-6-6" />
          <path d="M7.5 7L5 5l1 3.5" />
          <path d="M10.5 10L7.5 7" />
          <path d="M4.5 15.5l4 4" />
          <path d="M19.5 15.5l-4 4" />
        </svg>
      );
    case "armor": // 古风胸甲
      return (
        <svg {...common}>
          <path d="M7 5l2.5 2h5L17 5l3 3-2 3v8H6v-8L4 8l3-3z" />
          <path d="M9.5 7c0 2 1 3 2.5 3s2.5-1 2.5-3" />
          <path d="M8 14h8" />
          <path d="M12 10v9" />
        </svg>
      );
    case "accessory": // 玉佩环穗
      return (
        <svg {...common}>
          <path d="M12 3v3" />
          <circle cx="12" cy="10.5" r="4.5" />
          <circle cx="12" cy="10.5" r="1.6" />
          <path d="M12 15v2.5" />
          <path d="M10 21l2-3.5 2 3.5" />
          <path d="M12 17.5V21" />
        </svg>
      );
    case "equipment": // 乾坤锦囊
      return (
        <svg {...common}>
          <path d="M9 5h6l-1.2 3h-3.6L9 5z" />
          <path d="M10.2 8C7.2 9.4 5.5 12.2 5.5 15.2 5.5 18 8 20 12 20s6.5-2 6.5-4.8c0-3-1.7-5.8-4.7-7.2" />
          <path d="M9 8.5c1.5.8 4.5.8 6 0" />
          <path d="M12 12v4" />
          <path d="M10.5 14h3" />
        </svg>
      );
    case "outer": // 广袖外袍
      return (
        <svg {...common}>
          <path d="M9 4l3 3 3-3 5 4-2 5-2-1v8H8v-8l-2 1-2-5 5-4z" />
          <path d="M9 4l3 7 3-7" />
          <path d="M12 11v9" />
        </svg>
      );
    case "top": // 交领上衣
      return (
        <svg {...common}>
          <path d="M9.5 5L12 8l2.5-3 4.5 3-1.8 4-2.2-1v8H9v-8l-2.2 1L5 8l4.5-3z" />
          <path d="M9.5 5l5.5 9" />
          <path d="M9 15h6" />
        </svg>
      );
    case "bottom": // 褶裙下装
      return (
        <svg {...common}>
          <path d="M8 5h8l2.8 14.5H5.2L8 5z" />
          <path d="M8 8.5h8" />
          <path d="M10.5 8.5L9.2 19.5" />
          <path d="M13.5 8.5l1.3 11" />
        </svg>
      );
    case "shoes": // 云头靴履
      return (
        <svg {...common}>
          <path d="M8 6v9.5c0 2 1.2 3 3 3h7.5c.8 0 1-.8.5-1.5l-1.5-1.2-3.5-.6c-1.3-.2-2-1-2-2.2V6H8z" />
          <path d="M8 10h4" />
          <path d="M6.5 18.5h12.5" />
        </svg>
      );
  }
}

/** 未传立绘时中庭古风人物剪影占位 */
function CenterSilhouette() {
  return (
    <svg viewBox="0 0 120 140" className={styles.silhouetteSvg} fill="currentColor" aria-hidden="true">
      <circle cx="60" cy="30" r="16" />
      <path d="M44 20c4-10 28-10 32 0" />
      <path d="M60 50c-22 0-34 14-38 36l-8 50h92l-8-50c-4-22-16-36-38-36z" />
    </svg>
  );
}

export interface EquipmentSlotsProps {
  /** 主角完整统一物品清单；在他人卡（传入 observer）时绝不读取 */
  inventory?: UnifiedInventoryItem[];
  /** 他人角色卡：传入 observerLoadout 结果，组件物理隔离绝不透视暗层与工坊履历 */
  observer?: CardLoadout;
  /** 角色名（普通衣物穿卸走 attire 路由时的目标名） */
  ownerName?: string;
  /** 角色立绘/剪影 URL，显示在纸娃娃中庭圆镜内 */
  portraitUrl?: string;
  /** 当前会话 ID；传入且非他人卡/只读时启用真实穿卸 */
  sessionId?: string | null;
  /** 只读态（如死者或仅浏览视图） */
  readonly?: boolean;
  /** 紧凑模式（供包 4 群战右侧背包装备栏直接复用） */
  compact?: boolean;
  /** 主题模式：auto 跟随宿主 data-game-theme；dark 强制黑金；paper 强制宣纸 */
  theme?: "auto" | "paper" | "dark";
  /** 他人卡点问物品回调 */
  askItem?: (name: string) => void;
  /** 主角卡点击「查看」跳往物品栏选中该实物 */
  onPickItem?: (id: string) => void;
  /** 穿卸成功后的额外刷新回调 */
  onChanged?: () => void;
}

export function EquipmentSlots({
  inventory = [],
  observer,
  ownerName,
  portraitUrl,
  sessionId,
  readonly = false,
  compact = false,
  theme = "auto",
  askItem,
  onPickItem,
  onChanged,
}: EquipmentSlotsProps) {
  const isObserver = Boolean(observer);
  const canEdit = !isObserver && !readonly && Boolean(sessionId);

  const [activeSlot, setActiveSlot] = useState<EquipmentSlotKey | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [attireBusy, setAttireBusy] = useState(false);
  const [attireError, setAttireError] = useState("");
  const [imgBroken, setImgBroken] = useState(false);
  // 懒加载：仅在主角打开槽位详情后拉取工坊账本，避免概览首屏产生多余请求
  const workshop = useWorkshopWardrobe(sessionId || "", canEdit && activeSlot !== null);

  // 他人卡模式：严格只消费 observer.gear，物理隔离 inventory
  const observerMap = useMemo(() => {
    const map = new Map<EquipmentSlotKey, string>();
    if (!observer) return map;
    for (const g of observer.gear) {
      if (isSlotKey(g.slot) && !map.has(g.slot)) {
        map.set(g.slot, g.name);
      }
    }
    return map;
  }, [observer]);

  // 主角卡模式：将已穿戴物品映射至固定 9 槽位
  const selfMap = useMemo(() => {
    const map = new Map<EquipmentSlotKey, UnifiedInventoryItem>();
    if (isObserver) return map;
    const worn = inventory.filter((row) => row.worn && !row.slot?.startsWith("insert:"));
    const priority = (item: UnifiedInventoryItem) => (item.craft ? 0 : item.equipped ? 1 : 2);
    worn.sort((a, b) => priority(a) - priority(b));
    for (const item of worn) {
      const slot = resolveEquipmentSlot(item);
      if (slot && !map.has(slot)) map.set(slot, item);
    }
    return map;
  }, [inventory, isObserver]);

  const filledCount = isObserver ? observerMap.size : selfMap.size;
  const totalCount = 9;

  const activeMeta = useMemo(() => {
    if (!activeSlot) return null;
    for (const z of EQUIPMENT_ZONES) {
      const found = z.slots.find((s) => s.key === activeSlot);
      if (found) return found;
    }
    return null;
  }, [activeSlot]);

  const activeSelfItem = !isObserver && activeSlot ? selfMap.get(activeSlot) : undefined;
  const activeObserverName = isObserver && activeSlot ? observerMap.get(activeSlot) : undefined;

  const candidates = useMemo(() => {
    if (isObserver || !activeSlot) return [];
    return candidatesForSlot(inventory, activeSlot, activeSelfItem?.id);
  }, [isObserver, activeSlot, inventory, activeSelfItem?.id]);

  const toggleSlot = (slot: EquipmentSlotKey) => {
    setAttireError("");
    if (activeSlot === slot) {
      setActiveSlot(null);
      setReplacing(false);
    } else {
      setActiveSlot(slot);
      setReplacing(false);
    }
  };

  const runAttire = async (payload: {
    action: "wear" | "remove";
    slot: AttireSlot;
    name?: string;
    expectedName?: string;
  }) => {
    if (!canEdit || !sessionId || !ownerName || attireBusy) return false;
    setAttireBusy(true);
    setAttireError("");
    try {
      const res = await fetch("/api/game/world/attire", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          with: ownerName,
          ...payload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok === false || data?.error) {
        if (res.status === 409) notifyLedgerChanged("attire", ownerName);
        throw new Error(String(data?.error || "换装失败"));
      }
      notifyLedgerChanged("attire", ownerName);
      onChanged?.();
      return true;
    } catch (e) {
      setAttireError(e instanceof Error ? e.message : "换装失败");
      return false;
    } finally {
      setAttireBusy(false);
    }
  };

  const handleEquip = async (item: UnifiedInventoryItem, slot: EquipmentSlotKey) => {
    if (!canEdit) return;
    if (item.craft) {
      const ok = await workshop.change(item.id, true);
      if (ok) {
        setReplacing(false);
        onChanged?.();
      }
      return;
    }
    const ok = await runAttire({
      action: "wear",
      slot: ATTIRE_SLOT_MAP[slot],
      name: item.name,
    });
    if (ok) setReplacing(false);
  };

  const handleUnequip = async (item: UnifiedInventoryItem, slot: EquipmentSlotKey) => {
    if (!canEdit) return;
    if (item.craft) {
      const ok = await workshop.change(item.id, false);
      if (ok) onChanged?.();
      return;
    }
    await runAttire({
      action: "remove",
      expectedName: item.name,
      slot: ATTIRE_SLOT_MAP[slot],
    });
  };

  const busy = workshop.busy || attireBusy;
  const combinedError = attireError || workshop.error;
  const workshopAvailable = (id: string) => workshop.gear.some((g) => g.craft?.id === id);

  const renderSlot = ({ key, label }: EquipmentSlotMeta, isWeaponDock = false) => {
    const selected = activeSlot === key;
    const dockCls = isWeaponDock && !compact ? styles.weaponSlot : "";

    if (isObserver) {
      const name = observerMap.get(key);
      return (
        <button
          key={key}
          type="button"
          data-testid={`equip-slot-${label}`}
          aria-pressed={selected}
          onClick={() => toggleSlot(key)}
          title={name ? `${label}：${name}` : `${label}：空`}
          className={`${styles.slot} ${dockCls} ${name ? `${styles.slotFilled} ${styles.rarityCommon}` : styles.slotEmpty} ${selected ? styles.slotSelected : ""}`}
        >
          <span className={styles.well}>
            <SlotGlyph slot={key} />
          </span>
          <span className={styles.meta}>
            <span className={styles.metaTop}>
              <span className={styles.slotLabel}>{label}</span>
            </span>
            {name ? (
              <span className={styles.itemName}>{name}</span>
            ) : (
              <span className={styles.emptyText}>空</span>
            )}
          </span>
        </button>
      );
    }

    const item = selfMap.get(key);
    const st = item ? statusOf(item) : null;
    const eff = item ? effectText(item.effect) : "";
    const dur = item?.craft ? Math.max(0, Math.min(100, item.craft.durability)) : null;
    const durFillCls =
      dur !== null && dur <= 0
        ? styles.durFillBad
        : dur !== null && dur < 40
          ? styles.durFillWarn
          : "";
    const dotCls = st ? (st.tone === "ok" ? styles.dotOk : st.tone === "bad" ? styles.dotBad : styles.dotWarn) : "";
    const stateCls = st ? (st.tone === "ok" ? styles.stateOk : st.tone === "bad" ? styles.stateBad : styles.stateWarn) : "";

    return (
      <button
        key={key}
        type="button"
        data-testid={`equip-slot-${label}`}
        aria-pressed={selected}
        onClick={() => toggleSlot(key)}
        title={item ? `${label}：${item.name}${dur !== null ? ` · 耐久 ${item.craft!.durability}` : ""}` : `${label}：空`}
        className={`${styles.slot} ${dockCls} ${item ? `${styles.slotFilled} ${rarityClass(item)}` : styles.slotEmpty} ${selected ? styles.slotSelected : ""}`}
      >
        <span className={styles.well}>
          <SlotGlyph slot={key} />
          {st && <i className={`${styles.dot} ${dotCls}`} aria-hidden="true" />}
          {dur !== null && (
            <span className={styles.durBar} aria-hidden="true">
              <i className={`${styles.durFill} ${durFillCls}`} style={{ width: `${dur}%` }} />
            </span>
          )}
        </span>
        <span className={styles.meta}>
          <span className={styles.metaTop}>
            <span className={styles.slotLabel}>{label}</span>
            {st && !compact && !isWeaponDock && (
              <span className={`${styles.stateTag} ${stateCls}`}>{st.label}</span>
            )}
          </span>
          {item ? (
            <span className={styles.itemName}>{item.name}</span>
          ) : (
            <span className={styles.emptyText}>空</span>
          )}
          {item && !compact && (st && isWeaponDock || dur !== null || eff) && (
            <span className={styles.subLine}>
              {st && isWeaponDock ? <span className={`${styles.stateTag} ${stateCls}`}>{st.label}</span> : null}
              {item.craft ? <span>耐久 {item.craft.durability}</span> : null}
              {!isWeaponDock && eff ? <span>{eff}</span> : null}
            </span>
          )}
          {item && compact && st && (
            <span className={`${styles.stateTag} ${stateCls}`}>{st.label}</span>
          )}
        </span>
      </button>
    );
  };

  return (
    <section
      className={styles.root}
      aria-label="此刻穿戴"
      data-compact={compact ? "true" : "false"}
      data-theme={theme}
    >
      <i className={styles.cornerTL} aria-hidden="true" />
      <i className={styles.cornerTR} aria-hidden="true" />
      <i className={styles.cornerBL} aria-hidden="true" />
      <i className={styles.cornerBR} aria-hidden="true" />

      <header className={styles.header}>
        <div className={styles.titleWrap}>
          <i className={styles.titleSeal} aria-hidden="true" />
          <b className={styles.title}>装备栏</b>
        </div>
        <span className={styles.count}>
          {filledCount} / {totalCount}
        </span>
      </header>

      {compact ? (
        <div className={styles.compactZones}>
          <div className={styles.compactGroup}>
            <div className={styles.zoneLabel}>武器</div>
            <div className={styles.compactGrid2}>{WEAPON_SLOTS.map((s) => renderSlot(s))}</div>
          </div>
          <div className={styles.compactGroup}>
            <div className={styles.zoneLabel}>装备</div>
            <div className={styles.compactGrid3}>{GEAR_SLOTS.map((s) => renderSlot(s))}</div>
          </div>
          <div className={styles.compactGroup}>
            <div className={styles.zoneLabel}>衣服</div>
            <div className={styles.compactGrid2}>{CLOTHING_SLOTS.map((s) => renderSlot(s))}</div>
          </div>
        </div>
      ) : (
        <div className={styles.stage}>
          {/* 左翼：衣服 4 槽（按人体自上而下） */}
          <div className={styles.wing}>
            <div className={styles.zoneLabel}>衣服</div>
            <div className={styles.wingList}>{CLOTHING_SLOTS.map((s) => renderSlot(s))}</div>
          </div>

          {/* 中庭：古风圆镜立绘/剪影 + 底部双兵刃槽 */}
          <div className={styles.center}>
            <div className={`${styles.mirrorFrame} ${filledCount > 0 ? styles.mirrorLit : ""}`}>
              <i className={styles.mirrorOrbitOuter} aria-hidden="true" />
              <i className={styles.mirrorOrbit} aria-hidden="true" />
              <div className={styles.mirrorWell}>
                {portraitUrl && !imgBroken ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={portraitUrl}
                    alt={ownerName ? `${ownerName} 立绘` : "角色立绘"}
                    className={styles.portraitImg}
                    onError={() => setImgBroken(true)}
                  />
                ) : (
                  <CenterSilhouette />
                )}
              </div>
            </div>
            <div className={styles.weaponDock}>
              <div className={styles.weaponLabel}>武器</div>
              <div className={styles.weaponPair}>{WEAPON_SLOTS.map((s) => renderSlot(s, true))}</div>
            </div>
          </div>

          {/* 右翼：装备 3 槽 */}
          <div className={styles.wing}>
            <div className={styles.zoneLabel}>装备</div>
            <div className={`${styles.wingList} ${styles.wingListRight}`}>
              {GEAR_SLOTS.map((s) => renderSlot(s))}
            </div>
          </div>
        </div>
      )}

      {/* 选中槽位详情与穿卸操作条 */}
      {activeMeta && isObserver && activeObserverName && (
        <div className={styles.drawer} data-testid="equip-drawer">
          <div className={styles.drawerRow}>
            <div className={styles.drawerMeta}>
              <span className={styles.slotLabel}>{activeMeta.label}</span>
              <strong>{activeObserverName}</strong>
            </div>
            <div className={styles.actions}>
              {askItem && (
                <button type="button" className={styles.btn} onClick={() => askItem(activeObserverName)}>
                  询问
                </button>
              )}
              <button type="button" className={styles.btn} onClick={() => setActiveSlot(null)}>
                收起
              </button>
            </div>
          </div>
        </div>
      )}

      {activeMeta && !isObserver && (
        <div className={styles.drawer} data-testid="equip-drawer">
          {activeSelfItem ? (
            <>
              <div className={styles.drawerRow}>
                <div className={styles.drawerMeta}>
                  <span className={styles.slotLabel}>{activeMeta.label}</span>
                  <strong>{activeSelfItem.name}</strong>
                  {(() => {
                    const st = statusOf(activeSelfItem);
                    return (
                      <span
                        className={`${styles.stateTag} ${
                          st.tone === "ok"
                            ? styles.stateOk
                            : st.tone === "bad"
                              ? styles.stateBad
                              : styles.stateWarn
                        }`}
                      >
                        {st.label}
                      </span>
                    );
                  })()}
                  {activeSelfItem.craft && (
                    <span className={styles.drawerSub}>
                      <strong>{activeSelfItem.craft.maker} 制</strong>
                      {` · ${activeSelfItem.craft.city} · 第 ${activeSelfItem.craft.day} 日 · 耐久 ${activeSelfItem.craft.durability}`}
                    </span>
                  )}
                  {effectText(activeSelfItem.effect) && (
                    <span className={styles.drawerSub}>{effectText(activeSelfItem.effect)}</span>
                  )}
                </div>
                <div className={styles.actions}>
                  {canEdit && (
                    <button
                      type="button"
                      className={styles.btnPrimary}
                      disabled={
                        busy ||
                        (activeSelfItem.craft
                          ? !workshopAvailable(activeSelfItem.id)
                          : !ownerName)
                      }
                      onClick={() => void handleUnequip(activeSelfItem, activeMeta.key)}
                    >
                      {busy ? "处理中" : "卸下"}
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      className={styles.btn}
                      onClick={() => setReplacing((v) => !v)}
                    >
                      {replacing ? "收起" : "更换"}
                    </button>
                  )}
                  {onPickItem && (
                    <button
                      type="button"
                      className={styles.btn}
                      onClick={() => onPickItem(activeSelfItem.id)}
                    >
                      查看
                    </button>
                  )}
                </div>
              </div>
              {replacing && (
                <div className={styles.candidates}>
                  {candidates.length === 0 ? (
                    <span className={styles.candidateEmpty}>空</span>
                  ) : (
                    candidates.map((cand) => {
                      const broken = isDamaged(cand);
                      const disabled =
                        busy ||
                        (cand.craft
                          ? !workshopAvailable(cand.id) || broken
                          : !ownerName);
                      return (
                        <div key={cand.id} className={styles.candidateRow}>
                          <div className={styles.candidateInfo}>
                            <span>{cand.name}</span>
                            {cand.craft && (
                              <span className={styles.drawerSub}>
                                第 {cand.craft.id.replace(/^wf:/, "")} 号 · 耐久{" "}
                                {cand.craft.durability}
                              </span>
                            )}
                            {effectText(cand.effect) && (
                              <span className={styles.drawerSub}>{effectText(cand.effect)}</span>
                            )}
                          </div>
                          <button
                            type="button"
                            className={styles.btnPrimary}
                            disabled={disabled}
                            onClick={() => void handleEquip(cand, activeMeta.key)}
                          >
                            {broken ? "需修整" : "装备"}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              <div className={styles.drawerRow}>
                <div className={styles.drawerMeta}>
                  <span className={styles.slotLabel}>{activeMeta.label}</span>
                  <strong>空</strong>
                </div>
                <button type="button" className={styles.btn} onClick={() => setActiveSlot(null)}>
                  收起
                </button>
              </div>
              <div className={styles.candidates}>
                {candidates.length === 0 ? (
                  <span className={styles.candidateEmpty}>空</span>
                ) : (
                  candidates.map((cand) => {
                    const broken = isDamaged(cand);
                    const disabled =
                      !canEdit ||
                      busy ||
                      (cand.craft
                        ? !workshopAvailable(cand.id) || broken
                        : !ownerName);
                    return (
                      <div key={cand.id} className={styles.candidateRow}>
                        <div className={styles.candidateInfo}>
                          <span>{cand.name}</span>
                          {cand.craft && (
                            <span className={styles.drawerSub}>
                              第 {cand.craft.id.replace(/^wf:/, "")} 号 · 耐久{" "}
                              {cand.craft.durability}
                            </span>
                          )}
                          {effectText(cand.effect) && (
                            <span className={styles.drawerSub}>{effectText(cand.effect)}</span>
                          )}
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            className={styles.btnPrimary}
                            disabled={disabled}
                            onClick={() => void handleEquip(cand, activeMeta.key)}
                          >
                            {broken ? "需修整" : "装备"}
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}

          {combinedError && (
            <div className={styles.error} role="alert">
              <span>{combinedError}</span>
              <button
                type="button"
                className={styles.btn}
                onClick={() => {
                  setAttireError("");
                  void workshop.refresh();
                }}
              >
                重试
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
