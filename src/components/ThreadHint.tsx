"use client";

import { useEffect, useState } from "react";

const key = "storyloom.weaver.hints";
export function ThreadHint({ text, onPick }: { text: string; onPick: (text: string) => void }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    try { setVisible(localStorage.getItem(key) !== "off"); } catch { setVisible(true); }
  }, []);
  function toggle() {
    try { localStorage.setItem(key, visible ? "off" : "on"); } catch {}
    setVisible(!visible);
  }
  return <section className="shrink-0 border-b border-[var(--nv-border-2)] px-3 py-2 text-xs">
    <div className="flex items-center justify-between">
      <span className="font-semibold text-[var(--nv-creative)]">线索提醒</span>
      <button type="button" onClick={toggle} aria-pressed={visible} className="text-[var(--nv-text-secondary)]">{visible ? "关闭提醒" : "开启提醒"}</button>
    </div>
    {visible && <button type="button" className="mt-1 w-full rounded-lg py-1 text-left leading-relaxed text-[var(--nv-text-primary)] hover:underline" onClick={() => onPick(text)}>
      {text} <span className="text-[var(--nv-creative)]">填入草稿 ↘</span>
    </button>}
  </section>;
}
