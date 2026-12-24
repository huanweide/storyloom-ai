"use client";

/**
 * DungeonPanel —— 地牢总览 ⇄ 确定性调教台（v3.89.0）
 *
 * 严格按斯瑞拍板结构：
 *   · 图一（总览）：石室管理列表（置顶本人 + 全部在押者），展示轴/健康/体力/卫生/工作/产出/搜索钟/烙印，
 *     行内按钮为子面板入口：[进入 · 调教] [分配工作] [热铁烙印] [释放]。
 *   · 图二（调教台）：左侧状态窗 + 固定确定性按钮（对话/影响、性技能链、惩罚阈值、奖励、规则开关、烙印露出，
 *     1ms 规则结算，零 LLM 等待！），右侧嵌 Doll3D（支持高潮弓背微颤 / 受击回弹 / 惊颤动画实时同步）。
 */
import "@/app/dungeon-hardcore.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Doll3D } from "./Doll3D";
import { AttireStatusBar } from "./AttireStatusBar";
import { ATTIRE_POSES, ATTIRE_POSE_LABEL, ATTIRE_RESTRAINTS, ATTIRE_RESTRAINT_LABEL, type AttireState } from "@/core/game/attire";
import {
  gradeOfSkill, RULE_DEFS, SKILL_LABEL, TRAINING_BUTTONS, WORK_DEFS,
  type RuleId, type SkillKey, type TrainingState, type TrainingTab, type WorkId,
} from "@/core/game/training-buttons";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";

interface Axes { affection: number; trust: number; desire: number; fear: number }
interface Search { level: string; label: string; note: string; searching: boolean; by: string[] }
interface Prisoner {
  name: string;
  disposition: string;
  dispositionLabel: string;
  binding: "none" | "bound";
  pressure: number;
  search: Search;
  axes: Axes;
  lastLine?: string;
  upkeep: { food: number; coins: number };
  isSelf?: boolean;
  gender?: "female" | "male";
  attire?: AttireState;
  training?: TrainingState;
  punishThreshold?: number;
  output?: { label: string; amount: number; unit: string };
}
interface DungeonData {
  me: string;
  self: Prisoner | null;
  round: number;
  prisoners: Prisoner[];
  attitude: { enforcementAttention: number; levelLabel: string };
  enforcement: { pending?: { tier: string; arrivesRound: number } };
  upkeep: { records: Array<{ name: string; missStreak: number; lastOutcome: string }> };
  wallet: { amount: number; currency: string };
  ownedProps?: string[];
}

type DeskTab = TrainingTab | "pose";

export function DungeonPanel({
  sessionId,
  meName,
  initialTarget,
  onClose,
}: {
  sessionId: string;
  meName?: string;
  initialTarget?: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<DungeonData | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [view, setView] = useState<"overview" | "train">(initialTarget ? "train" : "overview");
  const [selName, setSelName] = useState(initialTarget || "");
  const [tab, setTab] = useState<DeskTab>("talk");
  const [side, setSide] = useState<"front" | "back">("front");
  const [busy, setBusy] = useState("");
  const [feedback, setFeedback] = useState<{ reply: string; deltas?: string[]; ruleBreach?: string; publicEvent?: string; capsule?: string } | null>(null);
  const [pulse, setPulse] = useState<{ kind: "none" | "climax" | "hit" | "shiver"; key: number }>({ kind: "none", key: 0 });
  const [confirmKill, setConfirmKill] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/dungeon?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setErr(j?.error || "打不开暗牢。"); return; }
      setData(j as DungeonData);
      setErr("");
    } catch {
      setErr("网络不稳，未能打开暗牢。");
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    document.body.classList.add("dg-panel-open");
    return () => { document.body.classList.remove("dg-panel-open"); };
  }, []);

  const roster = useMemo(() => {
    if (!data) return [];
    const list: Prisoner[] = [];
    if (data.self) list.push(data.self);
    list.push(...data.prisoners);
    return list;
  }, [data]);

  const cur = useMemo(() => {
    if (!roster.length) return null;
    if (selName) {
      const hit = roster.find((p) => p.name === selName);
      if (hit) return hit;
    }
    return roster[0];
  }, [roster, selName]);

  const isSelf = Boolean(cur?.isSelf);
  const st = cur?.training;
  const currency = data?.wallet.currency || "灵石";

  const callPost = async (payload: Record<string, unknown>, label: string) => {
    if (!cur || busy) return;
    setBusy(label);
    setErr("");
    try {
      const r = await fetch("/api/game/world/dungeon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, name: cur.name, ...payload }),
      });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setErr(j?.error || "执行未成。"); return; }
      if (j.pulse && j.pulse !== "none") {
        setPulse((prev) => ({ kind: j.pulse, key: prev.key + 1 }));
      }
      if (j.reply || j.note || j.capsuleLine) {
        setFeedback({
          reply: String(j.reply || j.note || ""),
          deltas: Array.isArray(j.deltas) ? j.deltas : Array.isArray(j.deltaWords) ? j.deltaWords : [],
          ruleBreach: j.ruleBreach ? String(j.ruleBreach) : undefined,
          publicEvent: j.publicEvent ? String(j.publicEvent) : undefined,
          capsule: j.capsuleLine ? String(j.capsuleLine) : undefined,
        });
      }
      await load();
      notifyLedgerChanged("dungeon");
    } catch {
      setErr("网络不稳，未能落定。");
    } finally {
      setBusy("");
    }
  };

  const quickWork = async (name: string, work: WorkId) => {
    setBusy(`work:${name}`);
    try {
      await fetch("/api/game/world/dungeon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, name, act: "set_work", work }),
      });
      await load();
      notifyLedgerChanged("dungeon");
    } finally {
      setBusy("");
    }
  };

  const quickBrand = async (name: string) => {
    setBusy(`brand:${name}`);
    try {
      const r = await fetch("/api/game/world/dungeon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, name, act: "train", buttonId: "brand" }),
      });
      const j = await r.json();
      if (j?.ok) setPulse((prev) => ({ kind: "hit", key: prev.key + 1 }));
      await load();
      notifyLedgerChanged("dungeon");
    } finally {
      setBusy("");
    }
  };

  const toggleRule = (ruleId: RuleId) => void callPost({ act: "toggle_rule", ruleId }, `rule:${ruleId}`);

  const visibleButtons = useMemo(() => {
    if (tab === "rules" || tab === "pose") return [];
    return TRAINING_BUTTONS.filter((b) => b.tab === tab);
  }, [tab]);

  return (
    <div className="dg-panel dg-hardcore" role="dialog" aria-modal="true" aria-label="暗牢">
      <div className="dg-shell">
        <header className="dg-top">
          <div>
            <span className="dg-eyebrow">石阶尽头 · 确定性调教与约束</span>
            <h2 className="dg-title">
              暗牢{view === "train" && cur ? ` · ${cur.name}` : "总览"}
              <small>{data ? `第 ${data.round} 轮 · 在押 ${data.prisoners.length} 人` : "推门中"}</small>
            </h2>
          </div>
          <div className="dg-top-right">
            {view === "train" && (
              <button type="button" className="dg-chip" onClick={() => { setView("overview"); setFeedback(null); }}>
                ‹ 返回地牢总览
              </button>
            )}
            {data && <span className="dg-wallet">钱囊 · {data.wallet.amount} {currency}</span>}
            {(data?.me || meName) && <span className="dg-warden">掌钥 · {data?.me || meName}</span>}
            <button type="button" className="dg-close" onClick={onClose}>离开暗牢 ✕</button>
          </div>
        </header>

        {loading && !data ? (
          <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "#a5927c" }}>正在打开石门…</div>
        ) : view === "overview" ? (
          /* ── 图一：地牢总览（石室管理列表） ── */
          <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
            {err && <p className="dg-err" role="alert">{err}</p>}
            <div style={{ fontSize: 12, color: "#bda98f", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <span>静室石门排开。点「进入 · 调教」切换确定性调教台（按钮瞬间结算，零 LLM 等待）；他人须在正文战胜掳走或诱骗关押、或在黑市购入。</span>
              {data?.attitude && <span>外界风声：<b>{data.attitude.levelLabel}</b>（关注 {data.attitude.enforcementAttention}）</span>}
            </div>
            {data?.enforcement?.pending && (
              <div style={{ padding: "8px 12px", border: "1px solid #b55245", background: "rgba(120,36,28,0.3)", color: "#ffd2c2", fontSize: 12 }}>
                来袭预警：已排定 · 下一轮必到（第 {data.enforcement.pending.arrivesRound} 轮 · {data.enforcement.pending.tier}）
              </div>
            )}
            {roster.map((p) => {
              const t = p.training;
              const out = p.output;
              return (
                <article key={p.name} style={{ border: "1px solid rgba(154,121,86,0.34)", background: p.isSelf ? "rgba(26,34,30,0.88)" : "rgba(28,23,19,0.92)", padding: "13px 16px", display: "flex", flexDirection: "column", gap: 7 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                    <div style={{ fontSize: 15, fontWeight: 700, color: "#f6e8d2" }}>
                      静室 · {p.name}
                      <span style={{ marginLeft: 8, fontSize: 11, padding: "1px 6px", border: "1px solid #7d6243", color: p.isSelf ? "#9fd3be" : "#e5bf8d", fontWeight: 400 }}>
                        {p.isSelf ? "本人·自调" : p.dispositionLabel}
                      </span>
                      {t?.branded && <span style={{ marginLeft: 6, fontSize: 11, padding: "1px 6px", border: "1px solid #b85a4a", color: "#f7b5a8" }}>已烙印</span>}
                      {t?.exhibitionism === "active" && <span style={{ marginLeft: 6, fontSize: 11, padding: "1px 6px", border: "1px solid #c97fa0", color: "#ffc9e0" }}>露出癖active</span>}
                      {t?.numb && <span style={{ marginLeft: 6, fontSize: 11, padding: "1px 6px", border: "1px solid #666", color: "#ccc" }}>麻木</span>}
                    </div>
                    <div style={{ fontSize: 12, color: "#c9b399" }}>
                      {p.isSelf ? "隐秘独处 · 免消耗" : `搜索钟 ${Math.round(p.pressure)}%（${p.search.label}）`}
                    </div>
                  </div>
                  {t && (
                    <div style={{ fontSize: 12, color: "#dfd0bc", display: "flex", flexWrap: "wrap", gap: "4px 14px" }}>
                      <span>抵抗 <b>{t.resistance}</b></span>
                      <span>依赖 <b>{t.dependency}</b></span>
                      <span>恐惧 <b>{t.fear}</b></span>
                      <span>自尊 <b>{t.pride}</b></span>
                      <span>驯服 <b>{t.taming}</b></span>
                      <span>娇惯 <b>{t.spoiling}</b></span>
                      <span>绝望 <b>{t.despair}</b></span>
                      <span>心境 <b>{t.mood}</b></span>
                      <span>卫生 <b>{t.hygiene}</b></span>
                      <span>规则 <b>{t.rules.length}</b> 条</span>
                    </div>
                  )}
                  <div style={{ fontSize: 11.5, color: "#b6a187" }}>
                    工作：{t ? (WORK_DEFS.find((w) => w.id === t.work)?.label || t.work) : "—"}
                    {out && out.amount > 0 ? ` · 今日产出：${out.label}×${out.amount}${out.unit}` : out ? ` · ${out.label}` : ""}
                    {!p.isSelf && ` · 看守开销：每完整主回合 ${p.upkeep.food} 份口粮 + ${p.upkeep.coins} ${currency}（主回合到来时从你的口粮与钱囊真实扣除；连续两次缺供她会逃走）`}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginTop: 3 }}>
                    <button type="button" className="dg-chip is-on" onClick={() => { setSelName(p.name); setView("train"); setFeedback(null); }}>进入 · 调教</button>
                    <select
                      aria-label={`分配${p.name}的工作`}
                      value={t?.work || "spin"}
                      onChange={(e) => void quickWork(p.name, e.target.value as WorkId)}
                      style={{ background: "#231c16", color: "#e8d6bc", border: "1px solid #7d6243", padding: "4px 8px", fontSize: 12 }}
                    >
                      {WORK_DEFS.map((w) => (
                        <option key={w.id} value={w.id}>工作：{w.label}（{w.output}）</option>
                      ))}
                    </select>
                    {!p.isSelf && (
                      <button type="button" className="dg-chip is-danger" disabled={!!busy || !!t?.branded} onClick={() => void quickBrand(p.name)}>
                        {t?.branded ? "已烙印（可合法出售）" : "热铁烙印"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
            {data && data.prisoners.length === 0 && (
              <div style={{ border: "1px dashed rgba(154,121,86,0.3)", padding: 14, color: "#9c8b78", fontSize: 12 }}>
                暂无在押他人。可在正文里<strong>战胜她掳走</strong>或<strong>诱骗入局并关押</strong>，或前往城镇「<strong>黑市 · 奴隶市场</strong>」购入。
              </div>
            )}
          </div>
        ) : (
          /* ── 图二：单个角色确定性调教台 + 右侧 Doll3D ── */
          <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "minmax(420px, 1.35fr) minmax(300px, 0.85fr)" }}>
            <section style={{ minHeight: 0, overflowY: "auto", padding: "14px 16px", display: "flex", flexDirection: "column", gap: 11, borderRight: "1px solid rgba(154,121,86,0.22)" }}>
              {err && <p className="dg-err" role="alert">{err}</p>}

              {cur && st && (
                <>
                  {/* 核心状态窗口 */}
                  <div style={{ padding: "10px 12px", border: "1px solid rgba(154,121,86,0.28)", background: "rgba(28,23,19,0.88)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "#d4b78c", marginBottom: 6 }}>
                      <span>此刻状态（确定性数值） · 敏感阈值 <b>{cur.punishThreshold}</b></span>
                      <span>
                        {st.branded ? "已烙印" : "未烙印"} · {st.exhibitionism === "active" ? "露出癖active" : st.exhibitionism === "budding" ? "露出萌芽" : "普通"}
                        {st.numb ? " · 麻木" : ""}
                      </span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "5px 10px", fontSize: 12 }}>
                      <span>抵抗 <b>{st.resistance}</b></span>
                      <span>依赖 <b>{st.dependency}</b></span>
                      <span>畏惧 <b>{st.fear}</b></span>
                      <span>自尊 <b>{st.pride}</b></span>
                      <span>驯服 <b>{st.taming}</b></span>
                      <span>娇惯 <b>{st.spoiling}</b></span>
                      <span>绝望 <b>{st.despair}</b></span>
                      <span>心境 <b>{st.mood}</b></span>
                    </div>
                    <div style={{ marginTop: 7, fontSize: 11, color: "#a9c7ba", display: "flex", flexWrap: "wrap", gap: "3px 10px" }}>
                      {(Object.keys(SKILL_LABEL) as SkillKey[]).map((k) => {
                        const v = st.skills[k] || 0;
                        if (!v && !["footjob", "oral", "deepthroat", "humiliation", "exhibitionism"].includes(k)) return null;
                        return <span key={k}>{SKILL_LABEL[k]} <b>{gradeOfSkill(v)}</b></span>;
                      })}
                    </div>
                  </div>

                  {/* 固定分类按钮页签 */}
                  <div className="dg-qbox">
                    <div className="dg-qtabs" role="tablist" style={{ gridTemplateColumns: "repeat(7, 1fr)" }}>
                      {([
                        ["talk", "对话/影响"],
                        ["sex", "性技能链"],
                        ["punish", "惩罚"],
                        ["reward", "奖励"],
                        ["rules", `规则(${st.rules.length})`],
                        ["spec", "烙印/露出"],
                        ["pose", "姿态/束缚"],
                      ] as Array<[DeskTab, string]>).map(([id, label]) => (
                        <button key={id} type="button" role="tab" data-qtab={id} aria-selected={tab === id} className={tab === id ? "is-on" : ""} onClick={() => { setTab(id); setConfirmKill(false); }}>
                          {label}
                        </button>
                      ))}
                    </div>

                    {tab === "rules" ? (
                      <div style={{ padding: 12 }}>
                        <div style={{ fontSize: 11, color: "#9fd3be", marginBottom: 8 }}>
                          当前生效 <b>{st.rules.length}</b> 条（推荐 3–6 条：低于 3 娇惯+2；高于 6 自尊-1；「禁止高潮」在高潮瞬间触发违约）。
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                          {RULE_DEFS.map((r) => {
                            const on = st.rules.includes(r.id);
                            return (
                              <button key={r.id} type="button" className={`dg-chip${on ? " is-on" : ""}`} title={r.breach} disabled={!!busy} onClick={() => toggleRule(r.id)}>
                                {on ? "✓ " : ""}{r.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : tab === "pose" ? (
                      <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {ATTIRE_POSES.map((pid) => (
                            <button key={pid} type="button" data-pose-act={pid} className={`dg-chip${(cur.attire?.pose || "stand") === pid ? " is-on" : ""}`} disabled={!!busy} onClick={() => void callPost({ act: "pose", pose: pid }, `pose:${pid}`)}>
                              {ATTIRE_POSE_LABEL[pid]}
                            </button>
                          ))}
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {ATTIRE_RESTRAINTS.map((rid) => {
                            const on = (cur.attire?.restraints || []).includes(rid);
                            return (
                              <button key={rid} type="button" data-restraint-act={rid} className={`dg-chip${on ? " is-on" : ""}`} disabled={!!busy} onClick={() => void callPost({ act: "restraint", restraint: rid }, `rest:${rid}`)}>
                                {ATTIRE_RESTRAINT_LABEL[rid]}{on ? " · 已上" : ""}
                              </button>
                            );
                          })}
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          <button type="button" className="dg-chip" disabled={!!busy} onClick={() => void callPost({ act: "release" }, "release")}>
                            {isSelf ? "解开全部束缚" : "放走（留记忆）"}
                          </button>
                          {!isSelf && (
                            <button type="button" className="dg-chip is-danger" disabled={!!busy} onClick={() => setConfirmKill((v) => !v)}>杀死（不可逆）</button>
                          )}
                        </div>
                        {confirmKill && !isSelf && (
                          <div className="dg-confirm" role="alertdialog">
                            <div>取 {cur.name} 性命不可撤回，死讯会沿关系传播。</div>
                            <div className="dg-confirm-row">
                              <button type="button" disabled={!!busy} onClick={() => void callPost({ act: "kill", confirm: true }, "kill")}>确认杀死</button>
                              <button type="button" className="is-ghost" onClick={() => setConfirmKill(false)}>收手</button>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="dg-qchips">
                        {visibleButtons.map((b) => {
                          const lockedItem = b.requireItem && !(data?.ownedProps || []).includes(b.requireItem);
                          return (
                            <button
                              key={b.id}
                              type="button"
                              data-act={b.id}
                              className={`dg-chip${b.danger ? " is-danger" : ""}`}
                              title={lockedItem ? `需在黑市购入「${b.requireItem}」` : b.hint}
                              disabled={!!busy || Boolean(lockedItem)}
                              onClick={() => void callPost({ act: "train", buttonId: b.id }, b.id)}
                            >
                              {busy === b.id ? "结算中…" : b.label}{lockedItem ? `（缺${b.requireItem}）` : ""}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 即时确定性反馈区（零 LLM 等待） */}
                  <div className="dg-subtitle" style={{ margin: 0, maxHeight: 200 }} role="status" aria-live="polite">
                    <div className="dg-subtitle-head">
                      <span>{feedback ? "确定性结算回声" : `${cur.name} · 等待操作`}</span>
                      <span>点击即落库并封存记忆胶囊</span>
                    </div>
                    <p className="dg-subtitle-text">
                      {feedback?.reply || cur.lastLine || "点上方任意固定按钮，立即按前提与阈值结算并同步右侧 3D 素体。"}
                    </p>
                    {feedback && (
                      <div className="dg-subtitle-deltas">
                        {(feedback.deltas || []).map((w, i) => <span key={i} className="dg-delta">{w}</span>)}
                        {feedback.ruleBreach && <span className="dg-mark">{feedback.ruleBreach}</span>}
                        {feedback.publicEvent && <span className="dg-mark">公开目击：{feedback.publicEvent}</span>}
                      </div>
                    )}
                  </div>

                  <div className="dg-card-status">
                    <AttireStatusBar attire={cur.attire} emptyText="身上没有束缚、体内物、痕迹与伤势。" />
                  </div>
                </>
              )}
            </section>

            {/* 右侧：Doll3D 实时同步展示（高潮/受击/惊颤动画） */}
            <aside className="dg-stagecol" style={{ borderRight: 0 }}>
              <div className="dg-stage-bar">
                <div className="dg-stage-who">
                  {cur?.name || "—"}
                  <span>{cur?.attire?.pose ? (ATTIRE_POSE_LABEL[cur.attire.pose as keyof typeof ATTIRE_POSE_LABEL] || cur.attire.pose) : "站好"}</span>
                </div>
                <div className="dg-side-seg">
                  <button type="button" className={side === "front" ? "is-on" : ""} onClick={() => setSide("front")}>正面</button>
                  <button type="button" className={side === "back" ? "is-on" : ""} onClick={() => setSide("back")}>背面</button>
                </div>
              </div>
              <div className="dg-figure">
                {cur && (
                  <Doll3D
                    key={`${cur.name}-${cur.gender || "female"}`}
                    gender={cur.gender === "male" ? "male" : "female"}
                    pose={cur.attire?.pose || "stand"}
                    side={side}
                    attire={cur.attire}
                    stage="dungeon"
                    showcase={false}
                    restraints={cur.attire?.restraints || []}
                    wounds={cur.attire?.wounds || []}
                    fearLevel={isSelf ? 0 : (st?.fear ?? cur.axes.fear)}
                    reactionPulse={pulse.kind}
                    pulseKey={pulse.key}
                    hideControls
                  />
                )}
              </div>
              <div style={{ padding: "8px 12px", fontSize: 11, color: "#bda98f", borderTop: "1px solid rgba(154,121,86,0.2)" }}>
                3D 实时同步：姿态、束缚、伤残 + 高潮弓背微颤 / 受击回弹 / 惊颤动画。
              </div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
