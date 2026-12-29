"use client";
/** 一屏随身行囊：显示城镇行囊里的道具、类别、用途与潜入加值 */
import { kitView } from "@/core/game/town-kit";
import "./TownKitPanel.css";

export function TownKitPanel({ bag }: { bag: Record<string, number> }) {
  const k = kitView(bag);
  if (!k.rows.length) return null;
  return (
    <fieldset className="tk-bar" data-town-kit="1">
      <legend>
        随身行囊 <small>{k.rows.reduce((s, r) => s + r.count, 0)} 件</small>
      </legend>
      <div className="tk-list">
        {k.rows.map((r) => (
          <div className="tk-item" key={r.name} data-known={k.held.some((x) => x.name === r.name) ? "1" : undefined}>
            <span className="tk-name">{r.name}<em>×{r.count}</em></span>
            <span className="tk-tag">{r.category}</span>
            <small>{r.use}</small>
          </div>
        ))}
      </div>
      {k.contraband.length > 0 && (
        <p className="tk-warn">违禁 · {k.contraband.map((x) => x.name).join("、")}（巡夜盘查会留意）</p>
      )}
      {k.sneak.bonus > 0 && (
        <p className="tk-bonus">潜入加值 +{k.sneak.bonus} · {k.sneak.used.join("、")}</p>
      )}
    </fieldset>
  );
}
