"use client";

import { useEffect, useRef, useState } from "react";
import { gameAudio } from "@/components/game/saga/game-audio";
import type { SelfBuildMode } from "./SelfBuildModal";

type Entry = { id: string; title: string; content: string };
const preference = "storyloom.explore.quiet";

export function ExploreActions({ items, ready = false, streaming = false, candidateCount = 0, onOpen }: {
  items: Entry[];
  ready?: boolean;
  streaming?: boolean;
  candidateCount?: number;
  onOpen: (mode: SelfBuildMode) => void;
}) {
  const [quiet, setQuiet] = useState(false);
  const [notice, setNotice] = useState("");
  const wasStreaming = useRef(false);
  const last = useRef({ items, ready });
  const active = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    try { setQuiet(localStorage.getItem(preference) === "1"); } catch {}
    // 首次恢复草稿不计作新收卡。
    const enable = () => { active.current = true; };
    window.addEventListener("click", enable, true);
    window.addEventListener("keydown", enable, true);
    return () => {
      window.removeEventListener("click", enable, true);
      window.removeEventListener("keydown", enable, true);
      window.clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    const before = last.current;
    last.current = { items, ready };
    if (!active.current || before.items === items) return;
    const old = new Map(before.items.map(a => [a.id, a]));
    const added = items.filter(a => !old.has(a.id));
    const changed = items.find(a => {
      const prior = old.get(a.id);
      return prior && (prior.content !== a.content || prior.title !== a.title);
    });
    if (!added.length && !changed) {
      setNotice("");
      return;
    }
    const complete = ready && !before.ready;
    const label = added.length > 1 ? "已收下 " + added.length + " 条设定"
      : added.length ? "已收下 · " + added[0].title : "已更新 · " + changed?.title;
    setNotice(complete ? "开局条件已齐 · 可以预览了" : label);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(""), 3200);
    if (!quiet) gameAudio.playSfx(complete ? "seal" : added.length === 1 ? "chat" : "story");
  }, [items, ready, quiet]);
  useEffect(() => {
    const finished = wasStreaming.current && !streaming;
    wasStreaming.current = streaming;
    if (!finished || !candidateCount) return;
    setNotice("本轮有 " + candidateCount + " 张候选卡 · 选中后收下");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(""), 3200);
    if (!quiet) gameAudio.playSfx("story");
  }, [streaming, candidateCount, quiet]);
  const silent = quiet || gameAudio.getSfxMuted() || gameAudio.getSfxVolume() === 0;
  return <div className="relative mb-2 flex items-center gap-1 text-xs">
    <span className="rounded-lg bg-[var(--nv-creative)]/10 px-2 py-1.5 font-semibold text-[var(--nv-creative)]">探讨</span>
    <button type="button" onClick={() => onOpen("inject")} className="rounded-lg px-2 py-1.5 hover:bg-[var(--nv-surface-2)]" title="自我构筑设定，粘贴或选择文件直接注入">自己写</button>
    <button type="button" onClick={() => onOpen("parse")} className="rounded-lg px-2 py-1.5 hover:bg-[var(--nv-surface-2)]" title="导入并解析设定">导入设定</button>
    <span role="status" className={notice ? "pointer-events-none absolute bottom-full left-0 z-10 mb-4 max-w-full truncate rounded-xl border border-[var(--nv-creative)]/30 bg-[var(--nv-surface-1)] px-4 py-2 font-semibold text-[var(--nv-creative)] shadow-lg motion-safe:animate-in" : "sr-only"}>{notice && "✓ " + notice}</span>
    <button type="button" aria-pressed={!silent} className="ml-auto rounded-lg px-2 py-1.5 text-[var(--nv-text-secondary)] hover:bg-[var(--nv-surface-2)]"
      onClick={() => {
        if (gameAudio.getSfxMuted() || gameAudio.getSfxVolume() === 0) {
          setNotice("游戏总音效已关闭，请先在游戏声音设置中开启");
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setNotice(""), 3200);
          return;
        }
        setQuiet(!quiet);
        try { localStorage.setItem(preference, quiet ? "0" : "1"); } catch {}
        if (quiet) gameAudio.playSfx("chat");
      }}>音效{silent ? "关" : "开"}</button>
  </div>;
}
