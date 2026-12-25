"use client";

/**
 * CourtyardPanel —— 庭院（地牢之上的掩身之所）v3.104.0
 *
 * 第一次推门：固定角色卡 NPC 匆忙托付房契与钥匙（开场只写一次）。
 * 立足之后：三间房可收留地牢里的人同住、每轮可歇一轮、随机支线可推进/再领/自述成线。
 */
import "@/styles/courtyard.css";
import { useCallback, useEffect, useState } from "react";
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
interface CyView {
  me: string; round: number; wallet: { amount: number; currency: string }; currency: string;
  agent: { name: string; role: string; avatarUrl: string };
  state: CyState;
  prisoners: Array<{ name: string; title: string; roomId: string; avatarUrl: string }>;
  residents: string[];
  meStatus: { hp: number | null; spirit: number | null; mood: string };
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

export function CourtyardPanel({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const [view, setView] = useState<CyView | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [pickPerson, setPickPerson] = useState("");
  const [pickRoom, setPickRoom] = useState("");
  const [customText, setCustomText] = useState("");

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
      setMsg({ text: "网络不稳", err: true });
    }
  }, [sessionId]);

  useEffect(() => { void load(); }, [load]);

  const act = async (payload: Record<string, unknown>, key: string, okText?: string) => {
    if (busy) return;
    setBusy(key);
    setMsg(null);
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
      if (j.message) parts.push(String(j.message));
      if (Number(j.rewardMoney) > 0) parts.push(`得钱 ${j.rewardMoney}`);
      if (Number(j.hpGain) > 0) parts.push(`气血 +${j.hpGain}`);
      setMsg({ text: parts.join(" · ") || "已成" });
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

  return (
    <div className="cy-shell" role="dialog" aria-modal="true" aria-label="庭院">
      <header className="cy-top">
        <span>
          庭院 · {state?.propertyName || "竹影小院"}
          <small>　{view ? `钱囊 ${view.wallet.amount} ${cur}　第 ${view.round} 轮` : ""}</small>
        </span>
        <button type="button" className="cy-close" onClick={onClose}>离开 ✕</button>
      </header>

      <div className="cy-body">
        {msg && (
          <div className={`cy-msg${msg.err ? " is-err" : ""}`} style={{ margin: "10px 14px 0" }} role={msg.err ? "alert" : "status"}>
            {msg.text}
          </div>
        )}

        {!view ? (
          <div className="cy-handover"><div className="cy-hint">推开院门…</div></div>
        ) : state?.stage !== "settled" ? (
          /* ── 第一次进入：固定 NPC 匆忙交接 ── */
          <div className="cy-handover">
            <div className="cy-handover-card">
              <div className="cy-agent-row">
                <Avatar url={view.agent.avatarUrl} name={view.agent.name} size={76} />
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
            <div className="cy-banner">
              <div className="cy-banner-title">
                {state.propertyName}
                <small>主事 · {state.agentName}（{state.agentRole}）</small>
              </div>
              <div className="cy-stats">
                <span className="cy-stat">气血 <b>{view.meStatus.hp ?? "—"}</b></span>
                <span className="cy-stat">心境 <b>{view.meStatus.spirit ?? "—"}</b></span>
                <span className="cy-stat">心绪 <b>{view.meStatus.mood || "如常"}</b></span>
                <span className="cy-stat">已歇 <b>{state.restCount}</b> 轮</span>
                <span className="cy-stat">同住 <b>{view.residents.length}</b> 人</span>
              </div>
            </div>

            <div className="cy-main">
              {/* 左：房间与住客 */}
              <div className="cy-col">
                <div className="cy-panel">
                  <div className="cy-panel-h">
                    <span>院里的房间</span>
                    <span className="cy-hint">{view.residents.length} 人同住</span>
                  </div>
                  {state.rooms.map((room) => (
                    <div key={room.id} className="cy-room">
                      <div className="cy-room-h">
                        <span className="cy-room-glyph">{room.glyph}</span>
                        <span>{room.name}</span>
                        <span className="cy-room-cap">{room.residents.length}/{room.capacity}</span>
                      </div>
                      <div className="cy-room-desc">{room.desc}</div>
                      <div className="cy-room-bonus">{room.bonus}</div>
                      <div className="cy-residents">
                        {room.residents.length === 0 ? (
                          <span className="cy-empty">空着。</span>
                        ) : room.residents.map((n) => (
                          <button
                            key={n}
                            type="button"
                            className="cy-resident"
                            title={`点一下让${n}搬出${room.name}`}
                            disabled={!!busy}
                            onClick={() => void act({ op: "move_out", name: n }, `out:${n}`, `${n}搬出了${room.name}。`)}
                          >
                            {n} <span style={{ opacity: 0.6 }}>×</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="cy-panel">
                  <div className="cy-panel-h">
                    <span>从暗牢带上庭院</span>
                    <span className="cy-hint">在押 {view.prisoners.length} 人</span>
                  </div>
                  {view.prisoners.length === 0 ? (
                    <div className="cy-empty">暗牢里暂时没有能带上来的人。</div>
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
                          {state.rooms.map((r) => (
                            <option key={r.id} value={r.id} disabled={r.residents.length >= r.capacity}>
                              {r.name}（{r.residents.length}/{r.capacity}）
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="cy-btn"
                          disabled={!!busy || !pickPerson || !pickRoom}
                          onClick={() => {
                            const who = pickPerson;
                            const room = state.rooms.find((r) => r.id === pickRoom);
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
                <div className="cy-panel">
                  <div className="cy-panel-h">
                    <span>庭院支线 · 进行中 {activeQuests.length}</span>
                    <button
                      type="button"
                      className="cy-btn"
                      disabled={!!busy || view.activeCount >= 5}
                      title={view.activeCount >= 5 ? "手头支线已够多，先了结几条" : "再领一条随机支线"}
                      onClick={() => void act({ op: "quest_new" }, "quest_new", "主事者又捎来一件要办的事。")}
                    >
                      {busy === "quest_new" ? "正在打听…" : "再领一条支线"}
                    </button>
                  </div>

                  {activeQuests.length === 0 && storyQuests.length === 0 && (
                    <div className="cy-empty">院里暂时太平。点「再领一条支线」，或在下头写一句想办的事。</div>
                  )}

                  {activeQuests.map((q) => (
                    <div key={q.id} className={`cy-quest${q.status === "done" ? " is-done" : ""}`}>
                      <div className="cy-quest-title">
                        <span>{q.title}</span>
                        <span className="cy-quest-giver" style={{ marginLeft: "auto" }}>委托人 · {q.giver || state.agentName}</span>
                      </div>
                      <div className="cy-quest-sum">{q.summary}</div>
                      <div className="cy-quest-stage">{q.currentStageText}</div>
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
                    <div className="cy-hint" style={{ marginTop: 4 }}>已了结的支线</div>
                  )}
                  {storyQuests.map((q) => (
                    <div key={q.id} className="cy-quest is-done">
                      <div className="cy-quest-title"><span>{q.title}</span><span className="cy-quest-giver" style={{ marginLeft: "auto" }}>已了结</span></div>
                      <div className="cy-quest-sum">{q.stages[q.stages.length - 1]}</div>
                    </div>
                  ))}

                  <div className="cy-row" style={{ marginTop: 6 }}>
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

              {/* 右：记事 */}
              <div className="cy-col">
                <div className="cy-panel">
                  <div className="cy-panel-h"><span>庭院记事</span></div>
                  <div className="cy-log">
                    {state.log.length === 0 ? (
                      <span className="cy-empty">还没有记事。</span>
                    ) : (
                      state.log.slice().reverse().map((l, i) => (
                        <div key={i} className="cy-log-item">
                          {l.text}
                          <small>第 {l.round} 轮 · {l.kind === "handover" ? "交接" : l.kind === "quest" ? "支线" : l.kind === "rest" ? "歇息" : l.kind === "resident" ? "住客" : "杂记"}</small>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                <div className="cy-panel">
                  <div className="cy-panel-h"><span>这处院子</span></div>
                  <div className="cy-hint" style={{ lineHeight: 1.7 }}>
                    庭院藏在暗牢上方，是拿来遮人耳目的地方：外面看着只是一户寻常人家的小院，暗门通着地下的暗牢。
                    接过房契之后，这里就是你的小家园——可以带人同住，可以歇脚，也可以由着一条条支线，把旧主留下的口子慢慢掀开。
                  </div>
                </div>
              </div>
            </div>

            <div className="cy-foot">
              <button
                type="button"
                className="cy-btn cy-btn-primary"
                disabled={!!busy || !view.canRest}
                title={view.canRest ? "在院里歇一轮：回气血、稳心境" : "这一轮已经歇过了"}
                onClick={() => void act({ op: "rest" }, "rest", "你在院里歇了一轮。")}
              >
                {busy === "rest" ? "歇息中…" : view.canRest ? "在院里歇一轮" : "这一轮已歇过"}
              </button>
              <span className="cy-hint">
                {view.residents.length > 0
                  ? `同住：${state.rooms.flatMap((r) => r.residents).join("、")} · 有人同住，歇息回得更多`
                  : "院里还空着，带上暗牢里的人来住，歇息时也能多说几句话。"}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
