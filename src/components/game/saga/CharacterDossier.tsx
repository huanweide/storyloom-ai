"use client";

import type { CardLoadout } from "@/core/game/card-loadout";
import { effectText } from "@/core/game/character-dossier";
import type { UnifiedInventoryItem } from "@/core/game/unified-inventory";
import { formatCalendarDay } from "@/core/game/world-clock";
import { EquipmentSlots } from "./EquipmentSlots";
import { useWorkshopWardrobe } from "./useWorkshopWardrobe";
import styles from "./CharacterDossier.module.css";

export function SeenLoadout({
  pack,
  askItem,
  portraitUrl,
  ownerName,
  compact = false,
  theme = "auto",
  hideSlots = false,
}: {
  pack: CardLoadout;
  askItem?: (name: string) => void;
  portraitUrl?: string;
  ownerName?: string;
  compact?: boolean;
  theme?: "auto" | "paper" | "dark";
  hideSlots?: boolean;
}) {
  return (
    <div className={styles.loadout}>
      {!hideSlots && (
        <EquipmentSlots
          observer={pack}
          askItem={askItem}
          portraitUrl={portraitUrl}
          ownerName={ownerName}
          compact={compact}
          theme={theme}
        />
      )}
      {!!pack.bag.length && (
        <section className={styles.carried} aria-label="随身行囊">
          <h3>背包</h3>
          <ul>
            {pack.bag.map(({ name, claim, seen }, i) => (
              <li key={i}>
                {askItem ? (
                  <button type="button" onClick={() => askItem(name)}>
                    {name}
                  </button>
                ) : (
                  <span>{name}</span>
                )}
                {claim && (
                  <p>
                    <b>本人说法</b>「{claim}」
                  </p>
                )}
                {seen && (
                  <p>
                    <b>亲眼所见</b>
                    {seen}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function EquippedList({
  inventory,
  onPick,
  ownerName,
  portraitUrl,
  sessionId,
  readonly = false,
  compact = false,
  theme = "auto",
  onChanged,
}: {
  inventory: UnifiedInventoryItem[];
  onPick?: (id: string) => void;
  ownerName?: string;
  portraitUrl?: string;
  sessionId?: string | null;
  readonly?: boolean;
  compact?: boolean;
  theme?: "auto" | "paper" | "dark";
  onChanged?: () => void;
}) {
  return (
    <EquipmentSlots
      inventory={inventory}
      ownerName={ownerName}
      portraitUrl={portraitUrl}
      sessionId={sessionId}
      readonly={readonly}
      compact={compact}
      theme={theme}
      onPickItem={onPick}
      onChanged={onChanged}
    />
  );
}

/** 穿在身上与发挥作用分开显示。工坊请求传实物编号，不能退回旧的名称操作。 */
export function CraftRecord({ item, sessionId }: {
  item: UnifiedInventoryItem;
  sessionId?: string | null;
}) {
  const { gear, busy, error, change, refresh } = useWorkshopWardrobe(sessionId || "", !!sessionId);
  const c = item.craft;
  if (!c) return null;
  const available = gear.some(g => g.craft?.id === item.id);
  const damaged = item.damaged || c.durability <= 0;
  const effect = effectText(item.effect);
  const status = damaged ? "待修整" : item.equipped ? "已生效" : item.worn ? "衣装未整" : "未装备";
  const history = Array.isArray(c.history) ? c.history.filter(h => typeof h === "string" && h.trim()) : [];
  return (
    <section className={styles.record} aria-label="工坊履历">
      <header>
        <div>
          <strong>{c.maker} 制</strong>　{c.city} · {formatCalendarDay(c.day)}
        </div>
        {sessionId && (
          <button type="button" disabled={busy || !available || (damaged && !item.worn)}
            onClick={() => void change(item.id, !item.worn)}>
            {busy ? "更换中…" : item.worn ? "卸下" : damaged ? "需修整" : "装备"}
          </button>
        )}
      </header>
      <p className={item.equipped ? styles.active : styles.quiet}>
        {status}{effect && " · " + effect}　<span>耐久 {c.durability}</span>
      </p>
      {error && <p role="alert">{error} <button type="button" onClick={() => void refresh()}>刷新</button></p>}
      {history.length > 0 && <details>
        <summary>流转记录 · {history.length} 笔</summary>
        <ol>{history.map((line, index) => <li key={index}>{line}</li>)}</ol>
      </details>}
    </section>
  );
}
