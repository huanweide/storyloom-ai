"use client";

/**
 * d20 判定尺（2026-12-16 d20 化）：
 * 成功区 1..阈值（阈值由成功率换算），金区 nat20 恒定大成功，nat1 恒定大失败；
 * 指针就是掷出的 d20，一眼看出落在哪一侧、离成功线多远。
 * 原来的 DOM 骰子已由 DiceCubes3D 取代，此处只保留判定尺。
 */

import { useEffect, useState } from "react";
import { rateToThreshold } from "@/core/game/d20";

export function DiceGauge({ d100, successRate }: { d100: number; successRate: number }) {
  const threshold = rateToThreshold(successRate);
  const d20 = Math.max(1, Math.min(20, Math.round(d100)));
  const [pin, setPin] = useState(0);
  useEffect(() => {
    const t = window.setTimeout(() => setPin(d20), 70);
    return () => window.clearTimeout(t);
  }, [d20]);

  // 刻度按 1-20：成功线在 threshold/20，金区 nat20 占最右一格，nat1 占最左一格
  const passPct = (threshold / 20) * 100;
  const natPct = (1 / 20) * 100;
  return (
    <div className="dice-gauge">
      <div className="dice-gauge-track">
        <span className="dice-gauge-lucky" style={{ width: `${natPct}%` }} />
        <span
          className="dice-gauge-pass"
          style={{ left: `${natPct}%`, width: `${Math.max(0, passPct - natPct)}%` }}
        />
        <span className="dice-gauge-gold" style={{ left: `${100 - natPct}%`, width: `${natPct}%` }} />
        <span className="dice-gauge-mark" style={{ left: `${passPct}%` }}>
          <em>≤{threshold}</em>
        </span>
        <span className="dice-gauge-pin" style={{ left: `${(pin / 20) * 100}%` }}>
          <b>{d20}</b>
        </span>
      </div>
      <div className="dice-gauge-labels">
        <span>1</span>
        <span>成功线 ≤{threshold} · nat20 大成功</span>
        <span>20</span>
      </div>
    </div>
  );
}
