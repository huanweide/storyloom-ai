"use client";

/**
 * ImageLightbox —— 统一大图预览灯箱
 * 供衣柜衣物、统一物品栏、商城商品、角色全身立绘共用。
 * 支持点击遮罩或按 ESC 关闭。
 */

import { useEffect } from "react";
import { createPortal } from "react-dom";

export interface LightboxPayload {
  url: string;
  title: string;
  subtitle?: string;
  meta?: string[];
  description?: string;
}

export function ImageLightbox({
  item,
  onClose,
}: {
  item: LightboxPayload | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, onClose]);

  if (!item || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`大图预览：${item.title}`}
      data-testid="image-lightbox"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[90vh] w-full max-w-[520px] flex-col overflow-hidden rounded-xl border border-[#8f7455]/60 bg-[#f6efe4] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#d9cab4] px-4 py-2.5">
          <div className="min-w-0">
            <h3 className="truncate font-[var(--zm-kai,serif)] text-[15px] font-semibold text-[#2b2118]">
              {item.title}
            </h3>
            {item.subtitle && (
              <p className="truncate text-[11px] text-[#7a6350]">{item.subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭大图预览"
            className="ml-3 shrink-0 rounded-md border border-[#cbb79b] bg-white/70 px-2 py-0.5 text-[12px] text-[#4d3b2b] hover:bg-white"
          >
            关闭 ✕
          </button>
        </div>

        <div className="flex min-h-[260px] flex-1 items-center justify-center overflow-auto bg-[#ece2d2] p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={item.url}
            alt={item.title}
            className="max-h-[62vh] w-auto rounded-lg object-contain shadow-md"
          />
        </div>

        {(item.meta?.length || item.description) && (
          <div className="border-t border-[#d9cab4] bg-[#f9f4eb] px-4 py-2.5 text-[12px] text-[#4b3a2c]">
            {item.meta && item.meta.length > 0 && (
              <div className="mb-1.5 flex flex-wrap gap-1.5">
                {item.meta.map((m, i) => (
                  <span
                    key={`${m}-${i}`}
                    className="rounded border border-[#d1bea2] bg-white/80 px-1.5 py-0.5 text-[11px] text-[#6d5239]"
                  >
                    {m}
                  </span>
                ))}
              </div>
            )}
            {item.description && (
              <p className="leading-relaxed text-[#5c4836]">{item.description}</p>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
