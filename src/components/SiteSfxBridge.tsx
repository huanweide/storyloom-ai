"use client";

/**
 * 全站交互音效桥接（2027-01-02）
 *
 * 挂根 layout，接管「全部前端」而非只有游戏页的点击/悬停/切换音效：
 *   - 显式调用过 gameAudio.playSfx 的组件会先写入 lastAnySfxAt，
 *     本桥在 60ms 去重窗口内自动让位，因此绝不双响；
 *   - 没接音效的普通按钮、链接、页签、开关、折叠条，由 resolveSfxKind 按语义补上；
 *   - 悬停是极低音量的轻触音，仅鼠标指针且跨元素时触发，不吵闹。
 * 返回 null，零 DOM 占用。
 */
import { useEffect } from "react";
import { gameAudio } from "./game/saga/game-audio";
import { resolveSfxKind } from "./site-sfx";

const HOVER_HOST = 'button, a[href], summary, [role="button"], [role="tab"], input, select';

export function SiteSfxBridge() {
  useEffect(() => {
    let lastHover: Element | null = null;
    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || !(e.target instanceof Element)) return;
      const host = e.target.closest(HOVER_HOST);
      if (!host || host === lastHover) return;
      lastHover = host;
      if (host.hasAttribute("disabled") || host.getAttribute("aria-disabled") === "true") return;
      gameAudio.playSfx("hover");
    };
    const onClick = (e: MouseEvent) => {
      // 游戏页内显式音效已先于 document 冒泡写入，去重让位，避免同一手势响两次
      if (Date.now() - gameAudio.getLastSfxAt() < 60) return;
      const kind = resolveSfxKind(e.target);
      if (kind) gameAudio.playSfx(kind, 0.96 + Math.random() * 0.08);
    };
    const onChange = (e: Event) => {
      const kind = resolveSfxKind(e.target);
      if (kind) gameAudio.playSfx(kind);
    };
    document.addEventListener("pointerover", onOver, { passive: true });
    document.addEventListener("click", onClick, { passive: true });
    document.addEventListener("change", onChange, { passive: true });
    return () => {
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("click", onClick);
      document.removeEventListener("change", onChange);
    };
  }, []);
  return null;
}
