"use client";

import { slotTitles, type CardLoadout } from "@/core/game/card-loadout";
import { effectText } from "@/core/game/character-dossier";
import type { UnifiedInventoryItem } from "@/core/game/unified-inventory";
import { useWorkshopWardrobe } from "./useWorkshopWardrobe";
import styles from "./CharacterDossier.module.css";

export function SeenLoadout({ pack, askItem }: { pack: CardLoadout; askItem?: (name: string) => void }) {
  const order = Object.keys(slotTitles);
  const gear = [...pack.gear].sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot));
  if (!gear.length && !pack.bag.length) return null;
  return (
    <div className={styles.loadout}>
      {!!gear.length && (
        <section aria-label="此刻穿戴">
          <h3>装备</h3>
          <dl>
            {gear.map(({ slot, name }, i) => (
              <div key={i}>
                <dt>{slotTitles[slot]}</dt>
                <dd>{name}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {!!pack.bag.length && (
        <section aria-label="随身行囊">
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

export function EquippedList({ inventory, onPick }: {
  inventory: UnifiedInventoryItem[];
  onPick: (id: string) => void;
}) {
  const worn = inventory.filter(row => row.worn && !row.slot?.startsWith("insert:"));
  if (!worn.length) return null;
  const priority = (item: UnifiedInventoryItem) => item.slot === "held" ? 0 : item.craft ? 1 : 2;
  worn.sort((a, b) => priority(a) - priority(b));
  return (
    <section className={styles.equipment} aria-label="此刻穿戴">
      <header>
        <b>此刻穿戴</b>
        <span>点选一件查看来历</span>
      </header>
      <div className={styles.rack}>
        {worn.map(item => (
          <button key={item.id} type="button" onClick={() => onPick(item.id)} title={item.name}>
            <span>{item.slotLabel || "装备"}</span>
            <b>{item.name}</b>
            <small className={item.equipped ? styles.active : styles.quiet}>
              {item.equipped ? effectText(item.effect) || item.craft?.maker : "未生效"}
            </small>
          </button>
        ))}
      </div>
    </section>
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
          <strong>{c.maker} 制</strong>　{c.city} · 第 {c.day} 日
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
