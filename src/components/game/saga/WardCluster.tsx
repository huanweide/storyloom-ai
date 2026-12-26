"use client";

/**
 * WardCluster —— 坊市 · 建筑群（v3.84.0）
 * 夜色青石坊里的屋宇门脸：只负责“看见几栋屋、点哪一栋”，进门后的账与动作仍归各建筑自己。
 * 名录来自 core/game/district.ts；加建筑只添名录，不改这里。
 */
import { useMemo } from "react";
import { countDistrictBuildings, listDistrictBuildings, type DistrictBuildingId } from "@/core/game/district";

type Props = {
  /** 点一栋亮着灯的屋：由宿主决定带去哪（集市 / 行商街 / 暗牢） */
  onEnter: (id: DistrictBuildingId) => void;
};

export function WardCluster({ onEnter }: Props) {
  const buildings = useMemo(() => listDistrictBuildings(), []);
  const tally = useMemo(() => countDistrictBuildings(), []);

  return (
    <div className="ward-root" data-testid="ward-cluster" role="dialog" aria-label="坊市建筑群">
      <div className="ward-sky" aria-hidden="true">
        <span className="ward-moon" />
        <span className="ward-ridge" />
      </div>

      <header className="ward-head">
        <div>
          <p className="ward-eyebrow">青石坊 · 夜色初上</p>
          <h3 className="ward-title">坊市建筑群</h3>
          <p className="ward-lede">石街两侧，灯一间一间亮着。点一盏灯，推门进去。</p>
        </div>
        <p className="ward-count" aria-label={`已开 ${tally.open} 处，留白 ${tally.sealed} 处`}>
          <b>{tally.open}</b> 处亮灯<span aria-hidden="true">·</span><b>{tally.sealed}</b> 处留白
        </p>
      </header>

      <div className="ward-grid">
        {buildings.map((b) => {
          const open = b.status === "open";
          return (
            <button
              key={b.id}
              type="button"
              className={`ward-house ward-tone-${b.tone}${open ? "" : " is-sealed"}`}
              data-building={b.id}
              data-status={b.status}
              disabled={!open}
              onClick={() => { if (open) onEnter(b.id); }}
              aria-label={`${b.name}：${b.blurb}${open ? "" : "（尚未开张）"}`}
            >
              <span className="ward-roof" aria-hidden="true" />
              {open && <span className="ward-light" aria-hidden="true"><i className="ward-lantern" /></span>}
              <span className="ward-facade">
                <span className="ward-glyph" aria-hidden="true">{b.glyph}</span>
                <span className="ward-plaque">{b.eyebrow}</span>
                <strong className="ward-name">{b.name}</strong>
                <span className="ward-blurb">{b.blurb}</span>
              </span>
              <span className="ward-go">
                {open ? <>{b.actionLabel}<i aria-hidden="true">›</i></> : <em>{b.actionLabel}</em>}
              </span>
            </button>
          );
        })}
      </div>

      <p className="ward-note">坊市是活的——新铺、旧院、暗巷，日后会一处一处添进来。</p>
    </div>
  );
}
