"use client";

/**
 * UnifiedItemCard —— 统一物品格子 & 物品信息卡
 * 统一规范：固定尺寸格子、品级边框色、数量/穿戴角标、缩略图回退字形、点击图片放大灯箱。
 */

import { useState } from "react";
import { UNIFIED_CATEGORY_LABEL, type UnifiedInventoryItem } from "@/core/game/unified-inventory";
import { gearTierOf } from "@/core/game/artifact-tier";
import type { LightboxPayload } from "./ImageLightbox";

import styles from "./CharacterDossier.module.css";

export interface CaptiveEntry {
  id: string;
  name: string;
  role: string;
  realm: string;
  avatarUrl: string;
  price: number;
  currency: string;
}

/** 人物单独成格。头像和文字共用同一按钮，不经过物品绘图、预览或穿戴。 */
export function CaptiveTile({person,onOpen}:{person:CaptiveEntry; onOpen:()=>void}) {
  const [failedUrl,setFailedUrl]=useState("");
  const {id,name,avatarUrl,role,realm}=person;
  const identity=[role,realm].filter(Boolean).join(" · ");
  return (
    <button type="button" className={styles.captiveTile} data-captive-id={id} data-category="captive"
      aria-label={`抓获 · ${name} · 交互`} title={[name,identity].filter(Boolean).join(" · ")} onClick={onOpen}>
      <span className={styles.captivePortrait}>
        {avatarUrl && avatarUrl!==failedUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatarUrl} alt={name} onError={()=>setFailedUrl(avatarUrl)}/>
        ) : <span aria-hidden="true">{name.slice(0,1)}</span>}
        <b>抓获</b>
      </span>
      <span className={styles.captiveCaption}>
        <strong>{name}</strong>
        <em>交互</em>
      </span>
      <small>{identity || "在押"}</small>
    </button>
  );
}

const RARITY_BORDER: Record<string, string> = {
  common: "#b8a68c",
  fine: "#4f7a5b",
  rare: "#5b6f9a",
  legend: "#9b3a2c",
};

const CAT_BADGE: Record<string, string> = {
  clothing: "衣物",
  tool: "器具",
  goods: "货品",
  consumable: "消耗",
  currency: "货币",
};

export function UnifiedItemCard({
  item,
  selected,
  onSelect,
  onPreview,
  compact = false,
}: {
  item: UnifiedInventoryItem;
  selected?: boolean;
  onSelect?: (item: UnifiedInventoryItem) => void;
  onPreview?: (payload: LightboxPayload) => void;
  compact?: boolean;
}) {
  const [imgErr, setImgErr] = useState(false);
  // 品级体系（2026-12-31 用户令）：八档色彩递进——显式 item.tier 优先，
  // effect 评分推断兜底（推断封顶极品）；灵品/金品/传说带出场炫光。
  const tier = gearTierOf(item as any);
  const borderColor = tier.glow >= 1 ? tier.color : (RARITY_BORDER[item.rarity] || RARITY_BORDER.common);
  const tierLabel = tier.glow >= 1 ? tier.label : "";
  // 光晕强度随品级倍率连续插值（平滑曲线：不是四档跳变，而是按 mult 渐亮）
  const glowBlur = Math.round(4 + (tier.mult - 1) * 9);
  const glowShadow = tier.glow >= 1
    ? `0 0 ${glowBlur}px currentColor, 0 0 ${Math.round(glowBlur * 2.4)}px ${tier.glow >= 4 ? "#f2c437" : "currentColor"}${tier.glow >= 3 ? `, inset 0 0 ${Math.round(glowBlur * 1.6)}px rgba(212,185,106,.3)` : ""}`
    : "none";
  const showImg = Boolean(item.imageUrl) && !imgErr;
  const mark = item.craft ? "第 " + item.craft.id.replace(/^wf:/, "") + " 号" : (tierLabel || item.rarityLabel + "品");

  const openPreview = (e: React.MouseEvent) => {
    // 工坊同名物靠角标区分。首次点图先选实物，再点已选中的图放大。
    if (item.craft && !selected && onSelect) return;
    if (!showImg || !onPreview || !item.imageUrl) return;
    e.stopPropagation();
    onPreview({
      url: item.imageUrl,
      title: item.name,
      subtitle: `${UNIFIED_CATEGORY_LABEL[item.category]} · ${mark}${item.worn ? " · 穿戴中" : ""}`,
      meta: [
        `数量 ${item.quantity}`,
        ...(item.price > 0 ? [`估价 ${item.price}`] : []),
        ...(item.slotLabel ? [item.slotLabel] : []),
        ...item.tags,
      ],
      description: item.description || undefined,
    });
  };

  return (
    <button
      type="button"
      onClick={() => onSelect?.(item)}
      className={`group relative flex flex-col items-stretch overflow-hidden rounded-lg border bg-[#fbf7f0] text-left transition-all ${
        selected ? "ring-2 ring-[#9b3a2c]/60 shadow-sm" : "hover:bg-white hover:shadow-sm"
      } ${compact ? "p-1.5" : "p-2"}`}
      style={{
        borderColor,
        ...(tier.glow >= 3 ? { boxShadow: glowShadow } : {}),
      }}
      data-unified-item={item.name}
      data-tier={tier.key}
      data-category={item.category}
      title={`${item.name} ×${item.quantity}${item.description ? ` — ${item.description}` : ""}`}
    >
      <div
        className={`relative flex w-full items-center justify-center overflow-hidden rounded bg-[#ede3d4] ${
          compact ? "h-[58px]" : "h-[74px]"
        }`}
        onClick={showImg ? openPreview : undefined}
      >
        {showImg ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.imageUrl}
            alt={item.name}
            onError={() => setImgErr(true)}
            className="h-full w-full object-cover transition-transform group-hover:scale-105"
          />
        ) : (
          <span className="-translate-y-1 font-[var(--zm-kai,serif)] text-[19px] font-semibold text-[#7a6350]">
            {item.icon || item.name.slice(0, 1)}
          </span>
        )}
        <span className="absolute left-1 top-1 rounded bg-black/55 px-1 text-[9.5px] leading-[15px] text-white">
          {CAT_BADGE[item.category] || "物"}
        </span>
        <span
          className="absolute right-1 top-1 rounded px-1 text-[9.5px] font-semibold leading-[15px] text-white"
          style={{ backgroundColor: tier.glow >= 1 ? tier.color : borderColor, textShadow: tier.glow >= 3 ? "0 0 5px rgba(255,240,180,.9)" : "none" }}
        >
          {item.craft ? mark : (tierLabel || item.rarityLabel)}
        </span>
        {item.worn && (
          <span className="absolute bottom-0.5 left-1 rounded bg-[#9b3a2c]/90 px-1 text-[8.5px] leading-[13px] text-white">
            穿戴中
          </span>
        )}
        {item.quantity > 1 && (
          <span className="absolute bottom-1 right-1 rounded bg-[#2c2117]/80 px-1 text-[9.5px] leading-[14px] text-[#f5e7d2]">
            ×{item.quantity}
          </span>
        )}
      </div>

      <div className="mt-1.5 flex min-w-0 flex-col gap-0.5">
        <span className="truncate font-[var(--zm-kai,serif)] text-[12px] font-semibold text-[#2a1f16]">
          {item.name}
        </span>
        <div className="flex items-center justify-between gap-1 text-[10px] text-[#7a6350]">
          <span className="truncate">{item.craft?.maker || item.slotLabel || (item.tags[0] ?? "—")}</span>
          {item.price > 0 && <span className="shrink-0 text-[#8a6a2e]">{item.price}</span>}
        </div>
      </div>
    </button>
  );
}
