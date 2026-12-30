"use client";

/**
 * ItemEditor —— 自定义物品修改器弹窗（2026-12-19）
 *
 * 竞品那个功能的对应物：AI 在剧情/对话里编出来的道具、玩家自己造的东西，
 * 都能在这里改名、换图标、写作用说明、定价、改品类、改武力加成，保存即落库。
 */

import { useState } from "react";

export interface EditableItem {
  name: string;
  quantity?: number;
  owner?: string;
  category?: string;
  icon?: string;
  description?: string;
  price?: number;
  effect?: { atk?: number; def?: number };
}

const CATS: Array<{ value: string; label: string }> = [
  { value: "other", label: "其他" },
  { value: "consumable", label: "消耗品" },
  { value: "equipment", label: "装备" },
  { value: "quest", label: "任务信物" },
  { value: "currency", label: "货币" },
];

const INK = "#2a2622";
const LINE = "#cdbfa8";
const VERMILION = "#b0412e";

export function ItemEditor({
  sagaId,
  sessionId,
  item,
  onSaved,
  onClose,
}: {
  sagaId: string;
  sessionId?: string | null;
  item: EditableItem;
  onSaved?: (updated: EditableItem | null, originalName: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(item.name);
  const [icon, setIcon] = useState(item.icon || "");
  const [description, setDescription] = useState(item.description || "");
  const [price, setPrice] = useState(typeof item.price === "number" ? String(item.price) : "");
  const [category, setCategory] = useState(item.category || "other");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const patch: Record<string, unknown> = {
        name: name.trim() || item.name,
        icon: icon.trim(),
        description: description.trim(),
        category,
      };
      if (price.trim() !== "" && Number.isFinite(Number(price))) patch.price = Number(price);
      const res = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: sessionId || undefined,
          action: "update",
          name: item.name,
          owner: item.owner || "主角",
          patch,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || "保存失败");
      const newName = name.trim() || item.name;
      const list: EditableItem[] = Array.isArray(data.items) ? data.items : [];
      const updated = list.find(
        (x) => (x.owner || "主角") === (item.owner || "主角") && x.name === newName,
      );
      onSaved?.(updated || null, item.name);
      onClose();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  };

  const input: React.CSSProperties = {
    width: "100%",
    padding: "6px 9px",
    border: `1px solid ${LINE}`,
    borderRadius: 6,
    fontSize: 13,
    background: "#fff",
    color: INK,
  };
  const label: React.CSSProperties = { fontSize: 12, color: "#7a6f60", display: "block", marginBottom: 3 };

  return (
    <div
      role="dialog"
      aria-label="自定义物品修改器"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(30,25,20,0.45)",
        zIndex: 60,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: 380,
          maxWidth: "92vw",
          background: "#faf6ee",
          border: `1px solid ${LINE}`,
          borderRadius: 12,
          padding: "16px 18px",
          color: INK,
          boxShadow: "0 12px 40px rgba(0,0,0,0.25)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
          <strong style={{ fontSize: 15 }}>自定义物品</strong>
          <button
            type="button"
            onClick={onClose}
            style={{ border: "none", background: "transparent", fontSize: 18, cursor: "pointer", color: "#7a6f60" }}
            aria-label="关闭"
          >
            ×
          </button>
        </div>

        <div style={{ display: "grid", gap: 10 }}>
          <div>
            <span style={label}>名称</span>
            <input style={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="物品名" />
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <div style={{ flex: 1 }}>
              <span style={label}>图标（emoji 或图标名）</span>
              <input style={input} value={icon} onChange={(e) => setIcon(e.target.value)} placeholder="如 📖 / 🧪" />
            </div>
            <div style={{ width: 120 }}>
              <span style={label}>价格</span>
              <input
                style={input}
                value={price}
                inputMode="numeric"
                onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, ""))}
                placeholder="0"
              />
            </div>
          </div>
          <div>
            <span style={label}>品类</span>
            <select style={input} value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <span style={label}>描述 / 作用</span>
            <textarea
              style={{ ...input, minHeight: 70, resize: "vertical" }}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="这件东西是什么、有什么用"
            />
          </div>
        </div>

        {err && <div style={{ color: VERMILION, fontSize: 12, marginTop: 8 }}>{err}</div>}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
          <button
            type="button"
            onClick={onClose}
            style={{ padding: "6px 14px", borderRadius: 6, border: `1px solid ${LINE}`, background: "#fff", cursor: "pointer", fontSize: 13 }}
          >
            取消
          </button>
          <button
            type="button"
            onClick={save}
            disabled={busy}
            style={{ padding: "6px 16px", borderRadius: 6, border: "none", background: VERMILION, color: "#fff", cursor: "pointer", fontSize: 13, opacity: busy ? 0.6 : 1 }}
          >
            {busy ? "保存中…" : "保存"}
          </button>
        </div>
      </div>
    </div>
  );
}
