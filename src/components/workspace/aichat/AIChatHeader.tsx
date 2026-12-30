"use client";

import { useState } from "react";
import { Icon, type IconName } from "@/components/ui/icons";

interface AIChatHeaderProps {
  loading: boolean;
  readonlyMode: boolean;
}

/**
 * 织梦人 — Agent 头部（活现化重设计 v0.46.59）
 * 渐变发光头像 + 就绪标语 + 能力说明 + 项目统计条 + 模式徽标。
 */
const CAPABILITIES: { icon: string; label: string; desc: string }[] = [
  { icon: "user", label: "角色", desc: "查/建/改/删角色卡，比对正文与设定" },
  { icon: "book", label: "世界书", desc: "查词条、补全世界观条目" },
  { icon: "target", label: "大纲", desc: "看章节大纲、梳理故事线" },
  { icon: "eye", label: "未收尾线索", desc: "追踪未收尾的故事线，避免烂尾" },
  { icon: "book", label: "关系网", desc: "从正文提取角色互动关系" },
  { icon: "file", label: "分析", desc: "章节一致性检查、提炼实体" },
];

export function AIChatHeader({ loading, readonlyMode }: AIChatHeaderProps) {
  const [showHelp, setShowHelp] = useState(false);

  return (
    <div className="shrink-0 border-b border-[var(--nv-border-1)] bg-gradient-to-br from-[var(--nv-surface-2)] to-[var(--nv-surface-1)]">
      <div className="px-3 py-3">
        {/* 身份行：发光头像 + 标语 + 模式徽标 */}
        <div className="flex items-center gap-2.5">
          <div className="relative shrink-0">
            <div
              className="weave-face w-11 h-11 rounded-full flex items-center justify-center"
            >
              <Icon name="bot" size={18} className="text-white" />
            </div>
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[var(--nv-surface-2)] ${
                loading ? "bg-[var(--nv-accent)]" : "bg-[var(--nv-success)]"
              }`}
            />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span
                className="text-sm font-bold text-gradient"
              >
                织梦人
              </span>
              <span className="text-[11px] font-semibold text-[var(--nv-text-primary)]">{loading ? "正在梳理…" : "天机织机之灵"}</span>
            </div>
            <p className="text-[10px] leading-snug text-[var(--nv-text-tertiary)] mt-0.5">
              我替你理清线索，落笔由你。
            </p>
          </div>

          <span
            className={`shrink-0 inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full transition-colors ${
              readonlyMode
                ? "bg-[var(--nv-surface-3)] text-[var(--nv-text-muted-on-surface-3)]"
                : "bg-[var(--nv-success)]/15 text-[var(--nv-success)]"
            }`}
            title={readonlyMode ? "只读模式：仅查信息，不可改动项目数据（设置中可开启操作权限）" : "可操作模式：能查询并修改角色/词条等数据"}
          >
            <Icon name={readonlyMode ? "eye" : "zap"} size={9} />
            {readonlyMode ? "只读" : "可操作"}
          </span>
        </div>

        {/* 能力说明开关 */}
        <button
          onClick={() => setShowHelp((v) => !v)}
          className="mt-2 inline-flex items-center gap-0.5 text-[10px] text-[var(--nv-creative)] hover:text-[var(--nv-creative)]/70 transition-colors"
        >
          <Icon name="sparkles" size={10} /> {showHelp ? "收起能力说明" : "工具与权限"}
        </button>
      </div>

      {showHelp && (
        <div className="px-3 pb-3 space-y-1">
          <p className="text-[10px] leading-relaxed text-[var(--nv-text-tertiary)]">
            可查人物、世界书、大纲与伏笔。试试「找出本章与角色卡冲突的地方」。
          </p>
          <div className="grid grid-cols-2 gap-1">
            {CAPABILITIES.map((c) => (
              <div key={c.label} className="rounded-lg bg-[var(--nv-surface-1)] px-2 py-1.5">
                <div className="flex items-center gap-1 text-[10px] font-medium text-[var(--nv-text-secondary)]">
                  <Icon name={c.icon as IconName} size={10} className="text-[var(--nv-creative)]" /> {c.label}
                </div>
                <div className="text-[9px] text-[var(--nv-text-muted)] mt-0.5">{c.desc}</div>
              </div>
            ))}
          </div>
          <p className="text-[9px] leading-relaxed text-[var(--nv-text-muted)]">
            {readonlyMode
              ? "只读 · 14 项查询和分析工具。当前不会修改项目。"
              : "可操作 · 14 项查询分析，另有 13 项写入及生成工具。普通请求可直接修改项目。可在设置切回只读。"}
          </p>
        </div>
      )}
    </div>
  );
}
