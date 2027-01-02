"use client";
/**
 * 大招 Cut-in 预览页（开发用）：/dev/ult
 * 点「重播」重来；看的就是正文里那一块 16:9 的大字 + 宣言 + 两秒停顿后的持续击打。
 */
import { useState } from "react";
import { UltimateCutin } from "@/components/game/saga/UltimateCutin";
import { planUltimate } from "@/core/game/battle-ultimate";

export default function UltPreview() {
  const [k, setK] = useState(0);
  const [line, setLine] = useState("我有一剑，可斩天下人。");
  const plan = planUltimate({
    move: { actor: "沈青", target: "陆云", move: "穿云掌", ultimate: true, declaration: line },
    tone: "sun",
  })!;
  return (
    <div style={{ minHeight: "100vh", background: "#14100c", padding: "28px 20px" }}>
      <div style={{ maxWidth: 960, margin: "0 auto" }}>
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <input
            value={line}
            onChange={(e) => setLine(e.target.value)}
            maxLength={40}
            style={{ flex: 1, padding: "6px 10px", background: "#201913", color: "#f4e8d0", border: "1px solid #c3975159" }}
          />
          <button onClick={() => setK((n) => n + 1)} style={{ padding: "6px 14px", color: "#f4e8d0", border: "1px solid #c3975159", background: "#2a1f16" }}>
            重播
          </button>
        </div>
        <UltimateCutin
          key={k}
          plan={plan}
          portrait="/portraits/ancient/spare-cold-swordsman.webp"
        />
      </div>
    </div>
  );
}
