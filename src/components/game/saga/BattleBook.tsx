"use client";

/**
 * BattleBook —— 战录台（v3.92 战录升级）
 *
 * 「战录」不再是只打开最近一场的按钮：这里是一本能翻的记录。
 * 一场一档，四种场面共用：街头交手 / 切磋 / 地下擂台 / 暗牢调教。
 * 每行一眼看清：场面、谁与谁、结局、几回合、故事哪一轮、谁知道（信息差）。
 * 点一行 → 交给 page 打开那一场的内联舞台（能打的可以打完，打完的只能看结果）。
 */
import { useMemo, useState } from "react";
import type { BattleRecord } from "@/core/game/battle-types";
import {
  BATTLE_EXPOSURE_LABEL, BATTLE_VENUE_LABEL, battleSummaryLine, countBattles, filterBattles, inferBattleVenue,
} from "@/core/game/battle-ledger";

type VenueFilter = "all" | "street" | "spar" | "arena" | "dungeon";

const FILTERS: { id: VenueFilter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "street", label: "街头" },
  { id: "spar", label: "切磋" },
  { id: "arena", label: "擂台" },
  { id: "dungeon", label: "暗牢调教" },
];

const VENUE_TONE: Record<VenueFilter, string> = {
  all: "#E4B863",
  street: "#d08a5a",
  spar: "#7fb4a8",
  arena: "#E4B863",
  dungeon: "#b48ad0",
};

function whoKnows(b: BattleRecord): string {
  const exposure = b.exposure || (inferBattleVenue(b) === "dungeon" ? "secret" : "witnessed");
  const label = BATTLE_EXPOSURE_LABEL[exposure];
  if (exposure === "public") return `知晓 · ${label}`;
  const names = Array.from(new Set((b.knownBy || []).map((s) => String(s || "").trim()).filter(Boolean)));
  if (!names.length) return `知晓 · ${label}`;
  const short = names.length > 4 ? `${names.slice(0, 4).join("、")} 等 ${names.length} 人` : names.join("、");
  return `知晓 · ${label}：${short}`;
}

function whenOf(ms: number): string {
  if (!ms) return "";
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function BattleBook({
  records, onOpen, onClose,
}: {
  records: BattleRecord[];
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const [venue, setVenue] = useState<VenueFilter>("all");
  const sorted = useMemo(
    () => [...(records || [])].sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0)),
    [records],
  );
  const counts = useMemo(() => countBattles(sorted), [sorted]);
  const list = useMemo(() => filterBattles(sorted, { venue }), [sorted, venue]);

  const countOf = (id: VenueFilter) => counts[id];

  return (
    <div
      role="dialog"
      aria-label="战录台"
      onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 320, background: "rgba(8,6,4,.62)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ width: "min(94vw, 600px)", maxHeight: "82vh", display: "flex", flexDirection: "column", background: "#15110d", border: "1px solid #4a3c28", borderRadius: 14, boxShadow: "0 24px 60px rgba(0,0,0,.55)", color: "#e8dcc4" }}
      >
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, padding: "14px 16px 8px" }}>
          <div style={{ fontFamily: "var(--zm-kai, serif)", fontSize: 18, letterSpacing: ".14em", color: "#E4B863" }}>战录</div>
          <div style={{ fontSize: 11, color: "#9c8e76" }}>交手、擂台、调教，一本账</div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关上战录台"
            style={{ marginLeft: "auto", width: 28, height: 28, borderRadius: 8, border: "1px solid #4a3c28", background: "transparent", color: "#c9bfa9", cursor: "pointer", fontSize: 14 }}
          >
            ✕
          </button>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "0 16px 10px" }}>
          {FILTERS.map((f) => {
            const on = venue === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setVenue(f.id)}
                data-battle-filter={f.id}
                aria-pressed={on}
                style={{
                  fontSize: 11, padding: "4px 10px", borderRadius: 999, cursor: "pointer",
                  border: `1px solid ${on ? VENUE_TONE[f.id] : "#3a2f20"}`,
                  background: on ? "rgba(228,184,99,.14)" : "transparent",
                  color: on ? "#f3e6cb" : "#a99a82",
                }}
              >
                {f.label} {countOf(f.id)}
              </button>
            );
          })}
        </div>

        <div style={{ overflowY: "auto", padding: "0 12px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
          {list.length === 0 ? (
            <div style={{ padding: "22px 12px", textAlign: "center", fontSize: 12, color: "#8f836e", lineHeight: 1.9 }}>
              还没有这一类的战录。<br />
              街头真打起来会自动接战；人物卡的 ⚔ 是切磋；城镇暗处有擂台与暗牢。
            </div>
          ) : list.map((b) => {
            const v = inferBattleVenue(b);
            const active = b.status === "active";
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => onOpen(b.id)}
                data-battle-row={b.id}
                style={{
                  textAlign: "left", width: "100%", padding: "9px 11px", borderRadius: 10, cursor: "pointer",
                  border: "1px solid #33291b", background: active ? "rgba(228,184,99,.06)" : "rgba(255,255,255,.02)",
                  color: "#e8dcc4", display: "flex", flexDirection: "column", gap: 3,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
                  <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 6, border: `1px solid ${VENUE_TONE[v]}`, color: VENUE_TONE[v], flexShrink: 0 }}>
                    {BATTLE_VENUE_LABEL[v]}
                  </span>
                  <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.title}</span>
                  <span style={{ marginLeft: "auto", flexShrink: 0, fontSize: 11, color: active ? "#E4B863" : "#bfa87f" }}>
                    {active ? "进行中" : b.result || "已结束"}
                  </span>
                </div>
                <div style={{ fontSize: 11, color: "#a99b84", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {battleSummaryLine(b)} · {(b.rounds || []).length} 回合
                  {b.triggerRound != null ? ` · 故事第 ${b.triggerRound} 轮` : ""}{b.updatedAt ? ` · ${whenOf(b.updatedAt)}` : ""}
                </div>
                <div style={{ fontSize: 10, color: "#8c806c", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {b.stakes?.odds ? `盘口 ${b.stakes.odds.left ?? "—"} / ${b.stakes.odds.right ?? "—"} · ` : ""}
                  {whoKnows(b)}
                </div>
              </button>
            );
          })}
        </div>

        <div style={{ borderTop: "1px solid #2c2318", padding: "8px 16px 11px", fontSize: 10.5, color: "#8c806b", lineHeight: 1.7 }}>
          名动一方、天下闻名的人出手，或一场天崩地裂的大战——天下人都知道；无名之辈的小场，只有在场亲眼看见的人才认得。
        </div>
      </div>
    </div>
  );
}
