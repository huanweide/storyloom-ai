"use client";

/**
 * CourtyardPanel —— 庭院（地牢之上的掩身之所）v3.109.0
 *
 * 第一次推门：固定角色卡 NPC 匆忙托付房契与钥匙（开场只写一次）。
 * 立足之后：月下竹影小院里，三间房收留地牢里的人同住、每轮可歇一轮、随机支线可推进/再领/自述成线。
 * v3.109.0：气血 / 心境 / 体力与角色卡、主推演、地牢同一份数值——歇一轮时主角与同住的人一起恢复，画面给真实增量。
 */
import "@/styles/courtyard.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";

interface CyRoom {
  id: string; name: string; glyph: string; desc: string; capacity: number; residents: string[]; bonus: string;
}
interface CyQuest {
  id: string; template: string; title: string; kind: "side"; giver: string; summary: string;
  stages: string[]; choices: string[]; stage: number; status: "active" | "done";
  reward: { money?: number; note?: string }; tags: string[]; createdAtRound: number;
  source: "template" | "custom"; currentStageText: string; totalStages: number; giverAvatarUrl?: string;
}
interface CyLog { at: number; round: number; kind: string; text: string }
interface CyState {
  stage: "unowned" | "settled";
  propertyName: string; agentName: string; agentRole: string; handoverRound?: number;
  rooms: CyRoom[]; quests: CyQuest[]; log: CyLog[]; restCount: number; lastRestRound?: number;
  handoverText?: string;
}
interface CyMeStatus {
  hp: number | null; spirit: number | null; mood: string;
  health?: number | null; stamina?: number | null; fainted?: boolean;
}
interface CyResidentDetail {
  name: string; roomId: string; roomName: string; avatarUrl: string; title: string;
  hp: number | null; spirit: number | null; health: number | null; stamina: number | null;
  fainted: boolean; dead: boolean;
}
interface CyRestReport {
  name: string; roomId?: string; roomName?: string; skipped?: boolean;
  hpGain: number; spiritGain: number; staminaGain: number; faintedCleared: boolean;
}
interface CyLastRest {
  hpGain: number; spiritGain: number; staminaGain: number; faintedCleared: boolean;
  residents: CyRestReport[];
}
interface CyView {
  me: string; round: number; wallet: { amount: number; currency: string }; currency: string;
  agent: { name: string; role: string; avatarUrl: string };
  state: CyState;
  prisoners: Array<{ name: string; title: string; roomId: string; avatarUrl: string }>;
  residents: string[];
  meStatus: CyMeStatus;
  restPreview?: { hp: number; spirit: number; stamina: number };
  residentDetails?: CyResidentDetail[];
  canRest: boolean;
  activeCount: number;
}

function Avatar({ url, name, size = 40 }: { url?: string; name: string; size?: number }) {
  const [bad, setBad] = useState(false);
  useEffect(() => { setBad(false); }, [url]);
  return (
    <span className="cy-agent-av" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}>
      <span>{(name || "?").slice(0, 1)}</span>
      {!bad && url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={name} onError={() => setBad(true)} />
      )}
    </span>
  );
}

/** 夜里的竹影：纯装饰矢量（竹竿从下往上渐细，节间挂叶），两侧各一片，随夜风轻摆。 */
const CY_LEAF = "M0 0 C16 -9 38 -10 60 -1 C39 5 18 6 0 0 Z";
const CY_STALKS: Array<{ x: number; w: number; top: number; lean: number }> = [
  { x: 18, w: 9, top: 150, lean: -7 },
  { x: 50, w: 7, top: 236, lean: 5 },
  { x: 82, w: 11, top: 76, lean: -3 },
  { x: 118, w: 8, top: 190, lean: 6 },
  { x: 148, w: 9, top: 112, lean: -5 },
  { x: 182, w: 6, top: 286, lean: 4 },
];
function BambooGrove() {
  return (
    <svg viewBox="0 0 220 640" preserveAspectRatio="xMinYMax meet" aria-hidden="true" focusable="false">
      {CY_STALKS.map((s, i) => {
        const nodes: number[] = [];
        for (let y = s.top + 34; y < 640; y += 44) nodes.push(y);
        const midY = (640 + s.top) / 2;
        return (
          <g key={i}>
            <path
              d={`M ${s.x} 640 Q ${s.x + s.lean * 0.5} ${midY} ${s.x + s.lean} ${s.top} L ${s.x + s.lean + s.w} ${s.top} Q ${s.x + s.lean * 0.5 + s.w} ${midY} ${s.x + s.w} 640 Z`}
              fill="url(#cyStalkGrad)"
              opacity={0.9 - i * 0.04}
            />
            {nodes.map((y, j) => {
              const t = (640 - y) / (640 - s.top);
              return <rect key={j} x={s.x + s.lean * t - 0.7} y={y} width={s.w + 1.4} height={2.4} rx={1.2} fill="#0b1f19" opacity={0.85} />;
            })}
          </g>
        );
      })}
      {CY_STALKS.flatMap((s, i) => {
        const clusters = i % 2 === 0
          ? [{ t: 0.18, dir: 1 }, { t: 0.32, dir: 1 }, { t: 0.52, dir: -1 }]
          : [{ t: 0.14, dir: 1 }, { t: 0.3, dir: -1 }, { t: 0.46, dir: 1 }];
        return clusters.map((c, k) => {
          const y = s.top + (640 - s.top) * c.t;
          const x = s.x + s.lean * c.t + s.w / 2;
          return (
            <g key={`${i}-${k}`} transform={`translate(${x} ${y})`}>
              {[0, 1, 2, 3].map((n) => {
                const rot = c.dir > 0 ? [8, 30, 54, 76][n] : [172, 150, 126, 104][n];
                const sc = [1.0, 0.88, 0.72, 0.55][n] * (0.9 + ((i + k) % 3) * 0.08);
                return <path key={n} d={CY_LEAF} transform={`rotate(${rot}) scale(${sc})`} fill="url(#cyLeafGrad)" opacity={0.86} />;
              })}
            </g>
          );
        });
      })}
    </svg>
  );
}

type VitalTone = "red" | "jade" | "gold";
function VitalBar({ label, value, tone, delta }: { label: string; value: number | null | undefined; tone: VitalTone; delta?: number }) {
  const v = typeof value === "number" ? Math.max(0, Math.min(100, Math.round(value))) : null;
  return (
    <div className={`cy-vital cy-vital-${tone}`} title={`${label} ${v ?? "—"}/100`}>
      <div className="cy-vital-top">
        <span>{label}</span>
        {typeof delta === "number" && delta > 0 ? <em>歇一轮 +{delta}</em> : null}
        <b>{v ?? "—"}<i>/100</i></b>
      </div>
      <div className="cy-vital-track" role="presentation"><div className="cy-vital-fill" style={{ width: `${v ?? 0}%` }} /></div>
    </div>
  );
}

function gainPill(label: string, gain: number): string {
  return gain > 0 ? `${label} +${gain}` : `${label} 已满`;
}

export function CourtyardPanel({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const [view, setView] = useState<CyView | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [pickPerson, setPickPerson] = useState("");
  const [pickRoom, setPickRoom] = useState("");
  const [customText, setCustomText] = useState("");
  const [lastRest, setLastRest] = useState<CyLastRest | null>(null);
  const sceneRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.body.classList.add("tm-panel-open");
    return () => { document.body.classList.remove("tm-panel-open"); };
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/courtyard?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setMsg({ text: j?.error || "打不开庭院", err: true }); return; }
      setView(j as CyView);
    } catch {
      setMsg({ text: "网络不稳，未能打开庭院", err: true });
    }
  }, [sessionId]);

  useEffect(() => { void load(); }, [load]);

  // Esc 关院门（与其它面板一致）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const act = async (payload: Record<string, unknown>, key: string, okText?: string) => {
    if (busy) return;
    setBusy(key);
    setMsg(null);
    if (payload.op !== "rest") setLastRest(null);
    try {
      const r = await fetch("/api/game/world/courtyard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, ...payload }),
      });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setMsg({ text: j?.error || "未成", err: true }); return; }
      setView(j as CyView);
      const parts: string[] = [];
      if (okText) parts.push(okText);
      if (j.message && payload.op !== "rest") parts.push(String(j.message));
      if (payload.op === "rest" && j.message) parts.push(String(j.message));
      if (Number(j.rewardMoney) > 0) parts.push(`得钱 ${j.rewardMoney}`);
      setMsg({ text: parts.join(" · ") || "已成" });
      if (payload.op === "rest") {
        setLastRest({
          hpGain: Number(j.hpGain) || 0,
          spiritGain: Number(j.spiritGain) || 0,
          staminaGain: Number(j.staminaGain) || 0,
          faintedCleared: Boolean(j.faintedCleared),
          residents: Array.isArray(j.residentReports) ? (j.residentReports as CyRestReport[]) : [],
        });
      }
      notifyLedgerChanged("courtyard");
      void load();
    } catch {
      setMsg({ text: "网络不稳", err: true });
    } finally {
      setBusy("");
    }
  };

  const state = view?.state;
  const cur = view?.currency || "灵石";
  const activeQuests = (state?.quests || []).filter((q) => q.status === "active");
  const doneQuests = (state?.quests || []).filter((q) => q.status === "done");
  const storyQuests = doneQuests.slice(-3).reverse();
  const detailOf = (name: string): CyResidentDetail | undefined => (view?.residentDetails || []).find((d) => d.name === name);
  const settled = !!state && state.stage === "settled";
  const preview = view?.restPreview || { hp: 0, spirit: 0, stamina: 0 };
  const meStatus = view?.meStatus;
  const housedNames = state ? state.rooms.flatMap((r) => r.residents) : [];

  return (
    <div className="cy-shell" role="dialog" aria-modal="true" aria-label="庭院" ref={sceneRef}>
      {/* ── 月夜竹影：小院的气氛层（纯装饰，不接收指针） ── */}
      <div className="cy-scene" aria-hidden="true">
        <svg className="cy-defs" width={0} height={0} focusable="false">
          <defs>
            <linearGradient id="cyStalkGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#1b4a3e" />
              <stop offset="0.55" stopColor="#3a856c" />
              <stop offset="1" stopColor="#153a30" />
            </linearGradient>
            <linearGradient id="cyLeafGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#2b7159" />
              <stop offset="0.6" stopColor="#55a383" />
              <stop offset="1" stopColor="#86c7a4" />
            </linearGradient>
          </defs>
        </svg>
        <span className="cy-stars" />
        <span className="cy-moon" />
        <span className="cy-cloud cy-cloud-a" />
        <span className="cy-cloud cy-cloud-b" />
        <div className="cy-bamboo cy-bamboo-l"><BambooGrove /></div>
        <div className="cy-bamboo cy-bamboo-r"><BambooGrove /></div>
        <div className="cy-roof" />
        <div className="cy-lantern cy-lantern-l" />
        <div className="cy-lantern cy-lantern-r" />
        <div className="cy-mist" />
      </div>

      <header className="cy-top">
        <span className="cy-top-brand">
          <span className="cy-seal" aria-hidden="true">院</span>
          <span className="cy-top-title">庭院 · {state?.propertyName || "竹影小院"}</span>
          <small>{view ? `钱囊 ${view.wallet.amount} ${cur} · 第 ${view.round} 轮${state?.restCount ? ` · 已歇 ${state.restCount} 轮` : ""}` : ""}</small>
        </span>
        <button type="button" className="cy-close" onClick={onClose}>离开 ✕</button>
      </header>

      <div className="cy-body">
        {msg && (
          <div className={`cy-msg${msg.err ? " is-err" : ""}`} role={msg.err ? "alert" : "status"}>
            {msg.text}
          </div>
        )}

        {!view ? (
          <div className="cy-loading">
            <span className="cy-loading-moon" aria-hidden="true" />
            <div className="cy-loading-text">推开院门，月色正落在竹梢上…</div>
          </div>
        ) : !settled ? (
          /* ── 第一次进入：固定 NPC 匆忙交接 ── */
          <div className="cy-handover">
            <div className="cy-handover-card">
              <div className="cy-handover-ribbon" aria-hidden="true">一纸房契 · 半院月色</div>
              <div className="cy-agent-row">
                <Avatar url={view.agent.avatarUrl} name={view.agent.name} size={78} />
                <div>
                  <div className="cy-agent-name">{view.agent.name}</div>
                  <div className="cy-agent-role">{view.agent.role}</div>
                </div>
              </div>
              <div className="cy-prose">
                {(state?.handoverText || "").split(/\n+/).filter(Boolean).map((p, i) => <p key={i}>{p}</p>)}
              </div>
              <div className="cy-accept-row">
                <button
                  type="button"
                  className="cy-btn cy-btn-primary"
                  disabled={!!busy}
                  onClick={() => void act({ op: "accept" }, "accept", `${view.agent.name}把钥匙塞进你手里，转身没入巷口。`)}
                >
                  {busy === "accept" ? "正在交接…" : "接过房契与钥匙"}
                </button>
                <span className="cy-hint">这一段匆忙交接只会发生一次；接过之后，院子怎么过、支线怎么走，都随你。</span>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* ── 小院主视觉：月色、牌匾、主事人与三条真实气力 ── */}
            <section className="cy-hero" aria-label="小院概览">
              <div className="cy-verse" aria-hidden="true">月明竹静<br />檐暖灯闲</div>
              <div className="cy-hero-main">
                <div className="cy-hero-kicker">
                  <span className="cy-seal cy-seal-sm" aria-hidden="true">院</span>
                  地牢之上的掩身小院
                  <span className="cy-kicker-dot" aria-hidden="true">·</span>
                  <span>{view.me} 的小院</span>
                </div>
                <h1 className="cy-hero-title">
                  {state!.propertyName}
                  <small>竹影扫阶，檐灯未熄</small>
                </h1>
                <div className="cy-agent-line">
                  <Avatar url={view.agent.avatarUrl} name={view.agent.name} size={38} />
                  <div>
                    <b>{state!.agentName}</b>
                    <small>{state!.agentRole}</small>
                  </div>
                </div>
              </div>
              <div className="cy-vitals">
                <VitalBar label="气血" value={meStatus?.hp} tone="red" delta={view.canRest ? preview.hp : undefined} />
                <VitalBar label="心境" value={meStatus?.spirit} tone="jade" delta={view.canRest ? preview.spirit : undefined} />
                <VitalBar label="体力" value={meStatus?.stamina} tone="gold" delta={view.canRest ? preview.stamina : undefined} />
                <div className="cy-vitals-meta">
                  <span className="cy-chip">心绪 · {meStatus?.mood || "如常"}</span>
                  <span className="cy-chip">已歇 {state!.restCount} 轮</span>
                  <span className="cy-chip">同住 {housedNames.length} 人</span>
                  {meStatus?.fainted && <span className="cy-chip is-warn">昏睡着 · 歇一轮会自然醒转</span>}
                </div>
                <div className="cy-vitals-sync">与角色卡、主推演、地牢同一份气力</div>
              </div>
            </section>

            {lastRest && (
              <div className="cy-rest-report" role="status" aria-label="歇息收成">
                <b>这一觉的收成</b>
                <span className={`cy-pill${lastRest.hpGain > 0 ? "" : " is-zero"}`}>{gainPill("气血", lastRest.hpGain)}</span>
                <span className={`cy-pill${lastRest.spiritGain > 0 ? "" : " is-zero"}`}>{gainPill("心境", lastRest.spiritGain)}</span>
                <span className={`cy-pill${lastRest.staminaGain > 0 ? "" : " is-zero"}`}>{gainPill("体力", lastRest.staminaGain)}</span>
                {lastRest.faintedCleared && <span className="cy-pill is-wake">自然醒转</span>}
                {lastRest.residents.filter((r) => !r.skipped).length > 0 && (
                  <span className="cy-res-line">
                    同住的人也缓过来了：
                    {lastRest.residents.filter((r) => !r.skipped).map((r) => (
                      `${r.name}（${(r.roomName || "").split(" ")[0] || "同住"}）${gainPill("气血", r.hpGain)} · ${gainPill("心境", r.spiritGain)} · ${gainPill("体力", r.staminaGain)}${r.faintedCleared ? " · 醒转" : ""}`
                    )).join("；")}
                  </span>
                )}
              </div>
            )}

            <div className="cy-main">
              {/* 左：房间与同住的人 */}
              <div className="cy-col">
                <div className="cy-panel cy-panel-rooms">
                  <div className="cy-panel-h">
                    <span>院中三室</span>
                    <span className="cy-panel-sub">{housedNames.length} 人同住</span>
                  </div>
                  {state!.rooms.map((room) => (
                    <div key={room.id} className={`cy-room${room.residents.length ? " has-residents" : ""}`} data-room={room.id}>
                      <div className="cy-room-h">
                        <span className="cy-room-glyph">{room.glyph}</span>
                        <span className="cy-room-name">
                          <b>{room.name}</b>
                          <small>{room.bonus}</small>
                        </span>
                        <span className="cy-room-cap">{room.residents.length}/{room.capacity}</span>
                      </div>
                      <div className="cy-room-desc">{room.desc}</div>
                      <div className="cy-residents">
                        {room.residents.length === 0 ? (
                          <span className="cy-empty">还空着，等一个愿意住进来的人。</span>
                        ) : room.residents.map((n) => {
                          const d = detailOf(n);
                          return (
                            <button
                              key={n}
                              type="button"
                              className="cy-resident"
                              title={`点一下让${n}搬出${room.name}`}
                              disabled={!!busy}
                              onClick={() => void act({ op: "move_out", name: n }, `out:${n}`, `${n}搬出了${room.name}。`)}
                            >
                              <Avatar url={d?.avatarUrl} name={n} size={32} />
                              <span className="cy-resident-main">
                                <b>{n}</b>
                                <small>
                                  {d
                                    ? `气血 ${d.hp ?? "—"} · 心境 ${d.spirit ?? "—"} · 体力 ${d.stamina ?? "—"}${d.fainted ? " · 昏睡" : ""}`
                                    : "同住"}
                                </small>
                              </span>
                              <span className="cy-resident-x" aria-hidden="true">×</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="cy-panel cy-panel-move">
                  <div className="cy-panel-h">
                    <span>从地牢带上庭院</span>
                    <span className="cy-panel-sub">在押 {view.prisoners.length} 人</span>
                  </div>
                  {view.prisoners.length === 0 ? (
                    <div className="cy-empty">地牢里暂时没有能带上来的人。</div>
                  ) : (
                    <>
                      <div className="cy-row">
                        <select
                          className="cy-select"
                          aria-label="选择要带上庭院的人"
                          value={pickPerson}
                          onChange={(e) => setPickPerson(e.target.value)}
                          style={{ flex: 1 }}
                        >
                          <option value="">选一个在押的人…</option>
                          {view.prisoners.map((p) => <option key={p.name} value={p.name}>{p.name} · {p.title}</option>)}
                        </select>
                        <select
                          className="cy-select"
                          aria-label="选择入住的房间"
                          value={pickRoom}
                          onChange={(e) => setPickRoom(e.target.value)}
                        >
                          <option value="">选房间…</option>
                          {state!.rooms.map((r) => (
                            <option key={r.id} value={r.id} disabled={r.residents.length >= r.capacity}>
                              {r.name}（{r.residents.length}/{r.capacity}）
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="cy-btn cy-btn-primary cy-btn-soft"
                          disabled={!!busy || !pickPerson || !pickRoom}
                          onClick={() => {
                            const who = pickPerson;
                            const room = state!.rooms.find((r) => r.id === pickRoom);
                            void act({ op: "move_in", name: who, roomId: pickRoom }, "move_in", `${who}住进了${room?.name || "房间"}。`).then(() => {
                              setPickPerson("");
                              setPickRoom("");
                            });
                          }}
                        >
                          {busy === "move_in" ? "带入中…" : "带进庭院同住"}
                        </button>
                      </div>
                      <div className="cy-hint">被带上庭院的人白天在院里活动，夜里睡在你安排的房间；地牢的看管规矩照旧。</div>
                    </>
                  )}
                </div>
              </div>

              {/* 中：支线 */}
              <div className="cy-col">
                <div className="cy-panel cy-panel-quests">
                  <div className="cy-panel-h">
                    <span>庭院支线</span>
                    <span className="cy-panel-sub">进行中 {activeQuests.length}</span>
                    <button
                      type="button"
                      className="cy-btn cy-btn-ghost cy-quest-new"
                      disabled={!!busy || view.activeCount >= 5}
                      title={view.activeCount >= 5 ? "手头支线已够多，先了结几条" : "再领一条随机支线"}
                      onClick={() => void act({ op: "quest_new" }, "quest_new", "主事者又捎来一件要办的事。")}
                    >
                      {busy === "quest_new" ? "正在打听…" : "再领一条支线"}
                    </button>
                  </div>

                  {activeQuests.length === 0 && storyQuests.length === 0 && (
                    <div className="cy-empty cy-empty-card">院里暂时太平。点「再领一条支线」，或在下头写一句想办的事。</div>
                  )}

                  {activeQuests.map((q) => (
                    <div key={q.id} className="cy-quest">
                      <div className="cy-quest-title">
                        <span>{q.title}</span>
                        <span className="cy-quest-giver">委托人 · {q.giver || state!.agentName}</span>
                      </div>
                      <div className="cy-quest-sum">{q.summary}</div>
                      <div className="cy-quest-stage"><span className="cy-stage-tag">当下</span>{q.currentStageText}</div>
                      <div className="cy-dots" aria-label={`进度 ${q.stage}/${q.totalStages}`}>
                        {Array.from({ length: q.totalStages }, (_, i) => (
                          <span key={i} className={`cy-dot${i < q.stage ? " is-on" : ""}`} />
                        ))}
                        <span className="cy-hint" style={{ marginLeft: 6 }}>{q.stage}/{q.totalStages}</span>
                      </div>
                      <div className="cy-row">
                        {q.choices.map((c) => (
                          <button
                            key={c}
                            type="button"
                            className="cy-btn"
                            disabled={!!busy}
                            onClick={() => void act({ op: "quest_advance", questId: q.id, choice: c }, `qa:${q.id}:${c}`)}
                          >
                            {c}
                          </button>
                        ))}
                      </div>
                      {q.reward.money ? <div className="cy-reward">事成之后：钱 {q.reward.money} {cur}</div> : null}
                    </div>
                  ))}

                  {storyQuests.length > 0 && (
                    <div className="cy-subhead">已了结的支线</div>
                  )}
                  {storyQuests.map((q) => (
                    <div key={q.id} className="cy-quest is-done">
                      <div className="cy-quest-title"><span>{q.title}</span><span className="cy-quest-giver">已了结</span></div>
                      <div className="cy-quest-sum">{q.stages[q.stages.length - 1]}</div>
                    </div>
                  ))}

                  <div className="cy-row cy-custom-row">
                    <input
                      className="cy-input"
                      value={customText}
                      maxLength={120}
                      placeholder="在院里想办的一件小事，写成一条新支线…"
                      onChange={(e) => setCustomText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && customText.trim() && !busy) {
                          const t = customText.trim();
                          setCustomText("");
                          void act({ op: "custom", text: t }, "custom", "这件事记进了庭院支线。");
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="cy-btn"
                      disabled={!!busy || !customText.trim()}
                      onClick={() => {
                        const t = customText.trim();
                        setCustomText("");
                        void act({ op: "custom", text: t }, "custom", "这件事记进了庭院支线。");
                      }}
                    >
                      {busy === "custom" ? "记下…" : "记成支线"}
                    </button>
                  </div>
                </div>
              </div>

              {/* 右：记事与这处院子 */}
              <div className="cy-col">
                <div className="cy-panel cy-panel-log">
                  <div className="cy-panel-h"><span>庭院记事</span><span className="cy-panel-sub">最近 {Math.min(state!.log.length, 40)} 条</span></div>
                  <div className="cy-log">
                    {state!.log.length === 0 ? (
                      <span className="cy-empty">还没有记事。</span>
                    ) : (
                      state!.log.slice().reverse().map((l, i) => (
                        <div key={i} className="cy-log-item">
                          {l.text}
                          <small>第 {l.round} 轮 · {l.kind === "handover" ? "交接" : l.kind === "quest" ? "支线" : l.kind === "rest" ? "歇息" : l.kind === "resident" ? "住客" : "杂记"}</small>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                <div className="cy-panel cy-panel-about">
                  <div className="cy-panel-h"><span>这处院子</span></div>
                  <div className="cy-about-text">
                    庭院藏在暗牢上方，是拿来遮人耳目的地方：外面看着只是一户寻常人家的小院，暗门通着地下的暗牢。
                    接过房契之后，这里就是你的小家园——可以带人同住，可以歇脚，也可以由着一条条支线，把旧主留下的口子慢慢掀开。
                  </div>
                </div>
              </div>
            </div>

            <footer className="cy-foot">
              <button
                type="button"
                className="cy-btn cy-btn-primary cy-rest-btn"
                disabled={!!busy || !view.canRest}
                title={view.canRest ? "在院里歇一轮：回气血、稳心境、恢复体力" : "这一轮已经歇过了"}
                onClick={() => void act({ op: "rest" }, "rest", "")}
              >
                <span className="cy-moon-ico" aria-hidden="true" />
                {busy === "rest" ? "歇息中…" : view.canRest ? "在院里歇一轮" : "这一轮已歇过"}
              </button>
              <div className="cy-rest-preview">
                {view.canRest ? (
                  <>
                    <b>这一觉能缓过来：气血 {preview.hp > 0 ? `+${preview.hp}` : "已满"} · 心境 {preview.spirit > 0 ? `+${preview.spirit}` : "已满"} · 体力 {preview.stamina > 0 ? `+${preview.stamina}` : "已满"}</b>
                    <small>{housedNames.length > 0 ? `同住的 ${housedNames.join("、")} 也会一起缓过来（正屋回气更多，西厢心境更稳）` : "院里还空着；带上地牢里的人来住，歇息时回得更多、也有人一起缓过来。"}</small>
                  </>
                ) : (
                  <small>这一轮的歇息已经用过了。推演推进到下一轮后，再回院里歇脚。</small>
                )}
              </div>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
