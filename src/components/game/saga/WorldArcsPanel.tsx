"use client";

import { useCallback, useEffect, useState } from "react";
import type { PlayerFactView } from "@/core/game/world-facts";
import "./world-arcs-panel.css";

interface ArcPayload {
  id: string;
  kind: string;
  kindLabel: string;
  title: string;
  premise: string;
  place: string;
  stage: string;
  stageLabel: string;
  stakes: string;
  sites: Array<{ name: string; tier: string; tierLabel: string; intro?: string; gate?: string; purpose?: string }>;
  actors: Array<{ name: string; role: string; want: string; stance: string; stanceLabel: string; power?: number; knows?: string[] }>;
  things?: Array<{ name: string; want: string; at?: string; holder?: string }>;
  clashes?: Array<{ id: string; kind: string; text: string }>;
  agenda: Array<{ stage: string; text: string }>;
  rewards: string[];
  hidden: boolean;
}
type Payload = {
  ok: boolean;
  round?: number;
  arcs?: ArcPayload[];
  facts?: PlayerFactView[];
  enteredAt?: string;
  error?: string;
};

const KIND_ORDER = ["long", "channel", "spark"];

export default function WorldArcsPanel({
  sessionId,
  onChanged,
}: {
  sessionId: string;
  onChanged?: () => void;
}) {
  const [arcs, setArcs] = useState<ArcPayload[]>([]);
  const [facts, setFacts] = useState<PlayerFactView[]>([]);
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const apply = (d: Payload) => {
    if (d?.ok) {
      setArcs(d.arcs || []);
      setFacts(d.facts || []);
      setRound(d.round || 0);
      setError("");
      if (d.enteredAt) setNote(`已动身前往「${d.enteredAt}」`);
    } else {
      setError(d?.error || "世界这一刻没有回音");
    }
  };

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/arcs?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      apply((await r.json()) as Payload);
    } catch {
      setError("连接中断，天下事一时听不全");
    }
  }, [sessionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const post = async (action: string, arcId?: string) => {
    if (busy) return;
    setBusy(action === "advance" ? "advance" : arcId || "enter");
    try {
      const r = await fetch("/api/game/world/arcs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId, action, ...(arcId ? { arcId } : {}) }),
      });
      apply((await r.json()) as Payload);
      onChanged?.();
    } catch {
      setError("连接中断，这一步没推成");
    } finally {
      setBusy("");
    }
  };

  if (error && !arcs.length) {
    return (
      <div className="wa-panel">
        <p className="wa-empty">{error}</p>
      </div>
    );
  }
  if (!arcs.length) {
    return (
      <div className="wa-panel">
        <p className="wa-empty">天下还没有什么风声。</p>
      </div>
    );
  }

  const ordered = [...arcs].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));

  return (
    <div className="wa-panel" data-world-arcs="1">
      <div className="wa-top">
        <span className="wa-round">第 {round} 轮</span>
        {note && (
          <span className="wa-note" data-world-arcs-note="1">
            {note}
          </span>
        )}
        <button type="button" className="wa-btn" disabled={!!busy} onClick={() => void post("advance")} data-world-arcs-advance="1">
          {busy === "advance" ? "推演中…" : "推演一步"}
        </button>
      </div>

      {ordered.map((arc) => (
        <article key={arc.id} className={`wa-card wa-${arc.kind}`} data-arc-kind={arc.kind}>
          <div className="wa-card-head">
            <span className={`wa-kind wa-kind-${arc.kind}`}>{arc.kindLabel}</span>
            <span className="wa-stage">{arc.stageLabel}</span>
            {arc.hidden && <span className="wa-hidden" title="此事无人知晓，只是已经发生">无人知晓 · 天机</span>}
          </div>
          <h3 className="wa-title">{arc.title}</h3>
          <p className="wa-place">发生在「{arc.place}」</p>
          <p className="wa-premise">{arc.premise}</p>

          <div className="wa-block">
            <span className="wa-label">不动它会怎样</span>
            <p className="wa-stakes">{arc.stakes}</p>
          </div>

          {arc.sites.length > 0 && (
            <div className="wa-block">
              <span className="wa-label">地方与去处</span>
              <ul className="wa-sites">
                {arc.sites.map((s) => (
                  <li key={s.name}>
                    <b>{s.tierLabel} · {s.name}</b>
                    {s.purpose && <span className="wa-site-purpose">{s.purpose}</span>}
                    {s.gate && <em className="wa-gate">门禁：{s.gate}</em>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {arc.actors.length > 0 && (
            <div className="wa-block">
              <span className="wa-label">人在其中</span>
              <ul className="wa-actors">
                {arc.actors.map((a) => (
                  <li key={a.name}>
                    <b>{a.name}</b>
                    <span className="wa-role">{a.role} · {a.stanceLabel}</span>
                    <span className="wa-want">想要：{a.want}</span>
                    {a.knows && a.knows.length > 0 && (
                      <span className="wa-knows">知晓：{a.knows.join("；")}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {arc.things && arc.things.length > 0 && (
            <div className="wa-block" data-world-arcs-things="1">
              <span className="wa-label">物在其中</span>
              <ul className="wa-sites">
                {arc.things.map((t) => (
                  <li key={t.name}>
                    <b>{t.name}</b>
                    {t.holder && <span className="wa-role">在{t.holder}手里</span>}
                    <span className="wa-want">它要：{t.want}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {arc.clashes && arc.clashes.length > 0 && (
            <div className="wa-block" data-world-arcs-clashes="1">
              <span className="wa-label">迟早会撞上</span>
              <ul className="wa-clashes">
                {arc.clashes.map((c) => (
                  <li key={c.id}>{c.text}</li>
                ))}
              </ul>
            </div>
          )}

          {arc.agenda.length > 0 && (
            <div className="wa-block">
              <span className="wa-label">它会怎么走</span>
              <ul className="wa-agenda">
                {arc.agenda.slice(0, 3).map((a, i) => (
                  <li key={i}>{a.text}</li>
                ))}
              </ul>
            </div>
          )}

          {arc.rewards.length > 0 && (
            <div className="wa-block">
              <span className="wa-label">可能的所得</span>
              <p className="wa-rewards">{arc.rewards.join(" · ")}</p>
            </div>
          )}

          <div className="wa-card-foot">
            <button type="button" className="wa-btn wa-enter" disabled={!!busy} onClick={() => void post("enter", arc.id)} data-world-arcs-enter={arc.id}>
              {busy === arc.id ? "记下…" : "入局"}
            </button>
          </div>
        </article>
      ))}

      {facts.length > 0 && (
        <section className="wa-facts" data-world-facts="1">
          <h4 className="wa-label">我已知道的事</h4>
          <ul>
            {facts.slice(0, 8).map((f) => (
              <li key={f.id}>
                <span className="wa-fact-k">{f.confidence === "certain" ? "亲历" : "听说"}</span>
                {f.text}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
