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

const WEAPON_NAME_RE = /剑|刀|枪|棍|棒|弓|匕|矛|戟|斧|鞭|扇|弩|刃|锤|戟|刺|杖|笛|箫/;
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
    // 武器区（手持/兵器）与装备区通用位允许同组候选，但工坊件优先各自明确槽位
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

function slotGridClass(zoneKey: EquipmentZoneMeta["key"]): string {
  if (zoneKey === "weapon") return `${styles.grid} ${styles.gridWeapon}`;
  if (zoneKey === "gear") return `${styles.grid} ${styles.gridGear}`;
  return `${styles.grid} ${styles.gridClothing}`;
}

export interface EquipmentSlotsProps {
  /** 主角完整统一物品清单；在他人卡（传入 observer）时绝不读取 */
  inventory?: UnifiedInventoryItem[];
  /** 他人角色卡：传入 observerLoadout 结果，组件物理隔离绝不透视暗层与工坊履历 */
  observer?: CardLoadout;
  /** 角色名（普通衣物穿卸走 attire 路由时的目标名） */
  ownerName?: string;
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
      slot: ATTIRE_SLOT_MAP[slot],
    });
  };

  const busy = workshop.busy || attireBusy;
  const combinedError = attireError || workshop.error;
  const workshopAvailable = (id: string) => workshop.gear.some((g) => g.craft?.id === id);

  return (
    <section
      className={styles.root}
      aria-label="此刻穿戴"
      data-compact={compact ? "true" : "false"}
      data-theme={theme}
    >
      <header className={styles.header}>
        <b className={styles.title}>装备栏</b>
        <span className={styles.count}>
          {filledCount}/{totalCount}
        </span>
      </header>

      <div className={styles.zones}>
        {EQUIPMENT_ZONES.map((zone) => (
          <div
            key={zone.key}
            className={`${styles.zone} ${
              zone.key === "weapon"
                ? styles.zoneWeapon
                : zone.key === "gear"
                  ? styles.zoneGear
                  : styles.zoneClothing
            }`}
          >
            <div className={styles.zoneHead}>{zone.title}</div>
            <div className={slotGridClass(zone.key)}>
              {zone.slots.map(({ key, label }) => {
                const selected = activeSlot === key;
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
                      className={`${styles.slot} ${name ? "" : styles.slotEmpty} ${selected ? styles.slotSelected : ""}`}
                    >
                      <span className={styles.slotTop}>
                        <span className={styles.slotLabel}>{label}</span>
                      </span>
                      {name ? (
                        <span className={styles.itemName}>{name}</span>
                      ) : (
                        <span className={styles.emptyText}>空</span>
                      )}
                      {!compact && <span className={styles.slotFoot} />}
                    </button>
                  );
                }

                const item = selfMap.get(key);
                const st = item ? statusOf(item) : null;
                const eff = item ? effectText(item.effect) : "";
                return (
                  <button
                    key={key}
                    type="button"
                    data-testid={`equip-slot-${label}`}
                    aria-pressed={selected}
                    onClick={() => toggleSlot(key)}
                    title={item ? `${label}：${item.name}` : `${label}：空`}
                    className={`${styles.slot} ${item ? "" : styles.slotEmpty} ${selected ? styles.slotSelected : ""}`}
                  >
                    <span className={styles.slotTop}>
                      <span className={styles.slotLabel}>{label}</span>
                      {st && (
                        <span
                          className={`${styles.badge} ${
                            st.tone === "ok"
                              ? styles.badgeOk
                              : st.tone === "bad"
                                ? styles.badgeBad
                                : styles.badgeWarn
                          }`}
                        >
                          {st.label}
                        </span>
                      )}
                    </span>
                    {item ? (
                      <span className={styles.itemName}>{item.name}</span>
                    ) : (
                      <span className={styles.emptyText}>空</span>
                    )}
                    <span className={styles.slotFoot}>
                      {item?.craft ? (
                        <span className={styles.durability}>耐久 {item.craft.durability}</span>
                      ) : (
                        <span />
                      )}
                      {!compact && eff ? <span className={styles.effect}>{eff}</span> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* 槽位详情与穿卸操作条 */}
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
                        className={`${styles.badge} ${
                          st.tone === "ok"
                            ? styles.badgeOk
                            : st.tone === "bad"
                              ? styles.badgeBad
                              : styles.badgeWarn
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
