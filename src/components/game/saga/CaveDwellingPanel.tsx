"use client";
/**
 * CaveDwellingPanel —— 洞府（从纪事·心事迁移至庭院与宗门 · 包 3）
 *
 * 冰山铁律：
 *   - 禁写开发说明、规则解释、机制教程、百分比；
 *   - 按钮 2–4 字，少字留白；
 *   - 全项共用服务端「每月 1 次」硬锁（409 拦阻）。
 */
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

interface SeclAvail {
  guards: { ok: boolean; names: string[]; reason: string };
  wards: { ok: boolean; source: string; reason: string };
  pills: { ok: boolean; items: Array<{ name: string; quantity: number }>; reason: string };
}
interface ManualItem {
  name: string;
  description: string;
  quantity: number;
}
interface LearnedArt {
  name: string;
  mastery: "初学" | "小成" | "大成" | "化境";
  source: string;
  desc?: string;
}
interface SeclData {
  playerName: string;
  ageYears: number;
  lifespanYears: number;
  remainingYears: number;
  day: number;
  cultivation?: { points: number; realm: string; nextAt: number | null; nextName: string | null };
  availability?: SeclAvail;
  monthlyLock?: { ok: boolean; month: number; reason?: string };
  manuals?: ManualItem[];
  arts?: LearnedArt[];
  insights?: number;
  combatCount?: number;
  manualCooldowns?: Record<string, number>;
  last?: { kind: string; reason: string; years?: number; monthsElapsed?: number; diary?: string[] } | null;
}

export function CaveDwellingPanel({
  sessionId,
  originLabel = "庭院",
  onClose,
  onChanged,
}: {
  sessionId: string;
  originLabel?: string;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [data, setData] = useState<SeclData | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [err, setErr] = useState("");
  const [years, setYears] = useState("1");
  const [months, setMonths] = useState("0");
  const [guards, setGuards] = useState(false);
  const [wards, setWards] = useState(false);
  const [pills, setPills] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/seclusion?sessionId=${encodeURIComponent(sessionId)}`, {
        cache: "no-store",
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) {
        setErr(String(j.error || "暂未能入洞府"));
        return;
      }
      setData(j as SeclData);
      setErr("");
    } catch {
      setErr("暂未能入洞府");
    }
  }, [sessionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (payload: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    setErr("");
    setNotice("");
    try {
      const r = await fetch("/api/game/world/seclusion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, ...payload }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) {
        setErr(String(j.error || "未成"));
        return;
      }
      setNotice(String(j.reason || j.outcome?.reason || "已成"));
      await load();
      onChanged?.();
    } catch {
      setErr("网络不稳");
    } finally {
      setBusy(false);
    }
  };

  const monthOk = data?.monthlyLock?.ok ?? true;
  const curMonth = data?.monthlyLock?.month ?? 0;
  const av = data?.availability;

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="洞府"
      data-testid="cave-dwelling-panel"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1200,
        background: "rgba(18, 16, 13, 0.72)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: "min(680px, 96vw)",
          maxHeight: "88vh",
          overflowY: "auto",
          borderRadius: 12,
          border: "1px solid rgba(196, 165, 108, 0.42)",
          background: "#f6efe2",
          color: "#2a2016",
          padding: "20px 22px",
          boxShadow: "0 20px 56px rgba(0,0,0,0.45)",
          fontFamily: "var(--zm-kai, serif)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 19, letterSpacing: "0.08em" }}>洞府</h2>
            <span style={{ fontSize: 12, color: "#6c563b" }}>{originLabel}</span>
            {data?.cultivation?.realm && (
              <span
                style={{
                  fontSize: 12,
                  padding: "2px 8px",
                  borderRadius: 999,
                  background: "rgba(184, 123, 53, 0.16)",
                  color: "#7a4e16",
                }}
              >
                {data.cultivation.realm}
              </span>
            )}
            <span
              data-testid="cave-monthly-lock"
              style={{
                fontSize: 12,
                padding: "2px 8px",
                borderRadius: 999,
                border: `1px solid ${monthOk ? "#5f9d7e" : "#b96a56"}`,
                color: monthOk ? "#2d6347" : "#8b3826",
              }}
            >
              {monthOk ? "本月可修" : "本月已修"}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: "4px 12px",
              borderRadius: 6,
              border: "1px solid #cbb79a",
              background: "#fffaf2",
              cursor: "pointer",
            }}
          >
            收起
          </button>
        </header>

        {err && (
          <div
            role="alert"
            style={{
              padding: "8px 12px",
              marginBottom: 12,
              borderRadius: 6,
              background: "rgba(165,68,50,0.1)",
              color: "#8f3326",
              fontSize: 13,
            }}
          >
            {err}
          </div>
        )}
        {notice && (
          <div
            role="status"
            style={{
              padding: "8px 12px",
              marginBottom: 12,
              borderRadius: 6,
              background: "rgba(63,128,96,0.12)",
              color: "#28593f",
              fontSize: 13,
            }}
          >
            {notice}
          </div>
        )}

        {!data ? (
          <div style={{ padding: 24, textAlign: "center", color: "#6c563b" }}>推门中…</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <section style={{ display: "flex", flexWrap: "wrap", gap: 10, fontSize: 13, color: "#54402a" }}>
              <span>{data.ageYears} 岁 / 寿元 {data.lifespanYears}</span>
              <span>·</span>
              <span>第 {data.day} 日</span>
              <span>·</span>
              <span>感悟 {data.insights ?? 0}</span>
              <span>·</span>
              <span>历战 {data.combatCount ?? 0}</span>
            </section>

            {/* 三样准备短徽标 */}
            <section style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={guards}
                  disabled={!av?.guards.ok || busy}
                  onChange={(e) => setGuards(e.target.checked)}
                />
                护法 · {av?.guards.ok ? av.guards.names.join("、") : "暂无"}
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={wards}
                  disabled={!av?.wards.ok || busy}
                  onChange={(e) => setWards(e.target.checked)}
                />
                阵法 · {av?.wards.ok ? "已备" : "未备"}
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={pills}
                  disabled={!av?.pills.ok || busy}
                  onChange={(e) => setPills(e.target.checked)}
                />
                丹药 · {av?.pills.ok ? "已备" : "未备"}
              </label>
            </section>

            {/* 秘籍参悟 */}
            <section style={{ borderTop: "1px dashed rgba(120,98,66,0.28)", paddingTop: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <strong style={{ fontSize: 14 }}>秘籍参悟</strong>
                <button
                  type="button"
                  disabled={busy || !monthOk}
                  onClick={() => void act({ action: "void_enlighten" })}
                  style={{
                    padding: "4px 12px",
                    borderRadius: 6,
                    border: "1px solid #b88e52",
                    background: "#faf2e2",
                    cursor: monthOk ? "pointer" : "not-allowed",
                  }}
                >
                  虚空悟道
                </button>
              </div>
              {!(data.manuals || []).length ? (
                <div style={{ fontSize: 13, color: "#806b50" }}>囊中无秘籍</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {(data.manuals || []).map((m) => {
                    const cdUntil = data.manualCooldowns?.[m.name];
                    const cooling = typeof cdUntil === "number" && curMonth < cdUntil;
                    return (
                      <div
                        key={m.name}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "8px 10px",
                          borderRadius: 8,
                          background: "rgba(255,255,255,0.65)",
                          border: "1px solid rgba(180,152,110,0.3)",
                        }}
                      >
                        <div>
                          <b style={{ fontSize: 14 }}>{m.name}</b>
                          {cooling && (
                            <span style={{ marginLeft: 8, fontSize: 12, color: "#8b3826" }}>
                              冷却至第 {cdUntil + 1} 月
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={busy || !monthOk || cooling}
                          onClick={() => void act({ action: "comprehend", manualName: m.name })}
                          style={{
                            padding: "4px 12px",
                            borderRadius: 6,
                            border: "1px solid #9b3a2c",
                            background: monthOk && !cooling ? "#9b3a2c" : "#cbb79a",
                            color: "#fff",
                            cursor: monthOk && !cooling ? "pointer" : "not-allowed",
                          }}
                        >
                          参悟
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 已悟本事升阶 */}
            <section style={{ borderTop: "1px dashed rgba(120,98,66,0.28)", paddingTop: 12 }}>
              <strong style={{ fontSize: 14, display: "block", marginBottom: 8 }}>已悟本事</strong>
              {!(data.arts || []).length ? (
                <div style={{ fontSize: 13, color: "#806b50" }}>暂未悟得</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {(data.arts || []).map((a) => (
                    <div
                      key={a.name}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "8px 10px",
                        borderRadius: 8,
                        background: "rgba(255,255,255,0.65)",
                        border: "1px solid rgba(180,152,110,0.3)",
                      }}
                    >
                      <div>
                        <b style={{ fontSize: 14 }}>{a.name}</b>
                        <span
                          style={{
                            marginLeft: 8,
                            fontSize: 12,
                            padding: "1px 7px",
                            borderRadius: 999,
                            background: "rgba(184,123,53,0.16)",
                            color: "#7a4e16",
                          }}
                        >
                          {a.mastery}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={busy || !monthOk || a.mastery === "化境"}
                        onClick={() => void act({ action: "upgrade_art", artName: a.name })}
                        style={{
                          padding: "4px 12px",
                          borderRadius: 6,
                          border: "1px solid #5f7a5b",
                          background: monthOk && a.mastery !== "化境" ? "#4e6d4b" : "#cbb79a",
                          color: "#fff",
                          cursor: monthOk && a.mastery !== "化境" ? "pointer" : "not-allowed",
                        }}
                      >
                        精进
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 闭关 */}
            <section style={{ borderTop: "1px dashed rgba(120,98,66,0.28)", paddingTop: 12 }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <strong style={{ fontSize: 14 }}>静室闭关</strong>
                <input
                  aria-label="闭关年数"
                  inputMode="numeric"
                  value={years}
                  onChange={(e) => setYears(e.target.value.replace(/[^\d]/g, ""))}
                  style={{ width: 52, padding: "4px 6px", borderRadius: 6, border: "1px solid #cbb79a" }}
                />
                <span style={{ fontSize: 13 }}>年</span>
                <input
                  aria-label="闭关月数"
                  inputMode="numeric"
                  value={months}
                  onChange={(e) => setMonths(e.target.value.replace(/[^\d]/g, ""))}
                  style={{ width: 52, padding: "4px 6px", borderRadius: 6, border: "1px solid #cbb79a" }}
                />
                <span style={{ fontSize: 13 }}>月</span>
                <button
                  type="button"
                  disabled={busy || !monthOk}
                  onClick={() =>
                    void act({
                      action: "seclude",
                      years: Number(years) || 0,
                      months: Number(months) || 0,
                      guards,
                      wards,
                      pills,
                    })
                  }
                  style={{
                    padding: "4px 16px",
                    borderRadius: 6,
                    border: "1px solid #8a5e2b",
                    background: monthOk ? "#8a5e2b" : "#cbb79a",
                    color: "#fff",
                    cursor: monthOk ? "pointer" : "not-allowed",
                  }}
                >
                  闭关
                </button>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );

  return typeof document === "undefined" ? content : createPortal(content, document.body);
}
