"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PlayerFactView } from "@/core/game/world-facts";
import { AUTO_ITEM_IMAGE_TIER_OPTIONS, shouldAutoItemImage, type AutoItemImagePolicy } from "@/core/game/auto-item-image";
import "./world-arcs-panel.css";

/** 品质印章显示中文品级名（传说/金品…），更合说书卷轴；未知值原样显示。 */
const TIER_LABEL = new Map(AUTO_ITEM_IMAGE_TIER_OPTIONS.map((t) => [t.key, t.label]));
function tierLabelOf(raw?: string): string {
  if (!raw) return "";
  return TIER_LABEL.get(raw.toLowerCase()) || raw;
}

interface ArcProgressStep {
  key: string;
  label: string;
  reached?: boolean;
  current?: boolean;
}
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
  actors: Array<{ name: string; role: string; want: string; stance: string; stanceLabel: string; power?: number; knows?: string[]; identity?: string; peerless?: boolean; remembersPlayer?: string }>;
  things?: Array<{ name: string; want: string; at?: string; holder?: string; effect?: string; fits?: string; appearance?: string; tier?: string; imageUrl?: string; imageNote?: string }>;
  clashes?: Array<{ id: string; kind: string; text: string }>;
  agenda: Array<{ stage: string; text: string }>;
  rewards: string[];
  hidden: boolean;
  /** 能不能入局：由核心判定（已出风声的可见弧才行） */
  canEnter?: boolean;
  progress?: ArcProgressStep[];
  /* 丰满化字段（2026-12-31） */
  storyLine?: string;
  sequelHook?: string;
  episode?: number;
  rewardItems?: Array<{ name: string; kind: string; effect: string; appearance?: string; tier?: string; imageUrl?: string; imageNote?: string }>;
  nests?: Array<{ under: string; name: string; intro: string; purpose: string; gate?: string }>;
  opening?: string;
  autoBeat?: string;
  spectacle?: string;
  playerAnchor?: string;
  /** 剧情考据载体（2026-12-31 三轮）：玩家自己去读碑/翻书/问人，含 NPC 拒答反馈 */
  lore?: Array<{ carrier: string; title: string; text: string; source?: string; refusal?: string }>;
}
type Payload = {
  ok: boolean;
  round?: number;
  sagaId?: string;
  autoItemImage?: AutoItemImagePolicy;
  arcs?: ArcPayload[];
  facts?: PlayerFactView[];
  enteredAt?: string;
  error?: string;
};

const KIND_ORDER = ["long", "channel", "spark"];

/** 物品缩略图：有图渲染真图（可点放大）；无图时达品质阈值且作用+外表齐全则自动生图，否则留「显形」手动兜底 */
function ArcItemThumb({
  name,
  imageUrl,
  note,
  sagaId,
  revealed,
  drawing,
  onReveal,
  autoPolicy,
  tier,
  rarity,
  effect,
  appearance,
}: {
  name: string;
  imageUrl?: string;
  note?: string;
  sagaId: string;
  revealed?: string;
  drawing: boolean;
  onReveal: (name: string, note?: string) => void;
  autoPolicy?: AutoItemImagePolicy;
  tier?: string;
  rarity?: string;
  effect?: string;
  appearance?: string;
}) {
  const [err, setErr] = useState(false);
  const autoTried = useRef(false);
  const url = revealed || imageUrl || "";
  // 显形成功拿到新 url 后复位 onError，让真图真正渲染出来（不是永远停在字形）
  useEffect(() => {
    setErr(false);
  }, [url]);
  const have = Boolean(url) && !err;
  const auto =
    Boolean(autoPolicy) &&
    shouldAutoItemImage({ tier, rarity, effect, appearance }, autoPolicy!);
  const handleError = () => {
    setErr(true);
    // 图片没缓存（404）且达到自动生图阈值：自动生图，不等玩家点「显形」；用 ref 防重复请求
    if (auto && sagaId && !autoTried.current) {
      autoTried.current = true;
      onReveal(name, note);
    }
  };
  return (
    <div className="wa-item-thumb" data-unified-item={name} data-auto-image={auto ? "1" : undefined}>
      {have ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={name}
          onError={handleError}
          onClick={() => window.open(url, "_blank", "noopener")}
          title={`${name} · 点击看大图`}
        />
      ) : (
        <span className="wa-item-glyph" aria-hidden="true">{name.slice(0, 1)}</span>
      )}
      {sagaId && !have && (
        <button
          type="button"
          className="wa-item-reveal"
          disabled={drawing}
          onClick={() => onReveal(name, note)}
          title={`为「${name}」生成物品图`}
        >
          {drawing ? "显形中…" : "显形"}
        </button>
      )}
    </div>
  );
}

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
  const [sagaId, setSagaId] = useState("");
  const [autoPolicy, setAutoPolicy] = useState<AutoItemImagePolicy | undefined>(undefined);
  /** 已显形的物品图 URL（按物品名索引），点「显形」按需生成后填入 */
  const [shown, setShown] = useState<Record<string, string>>({});
  const [drawing, setDrawing] = useState("");
  /** 剧情考据载体的展开态（玩家点开读碑/翻书/问人，含拒答反馈） */
  const [loreOpen, setLoreOpen] = useState<Record<string, boolean>>({});

  const apply = (d: Payload) => {
    if (d?.ok) {
      setArcs(d.arcs || []);
      setFacts(d.facts || []);
      setRound(d.round || 0);
      if (d.sagaId) setSagaId(d.sagaId);
      if (d.autoItemImage) setAutoPolicy(d.autoItemImage);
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

  const reveal = async (name: string, note?: string) => {
    if (!sagaId || drawing) return;
    setDrawing(name);
    try {
      const r = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/items/image`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, ...(note ? { note } : {}) }),
      });
      const d = (await r.json().catch(() => ({}))) as { ok?: boolean; url?: string; error?: string };
      const url = d.url;
      if (r.ok && d.ok && url) {
        setShown((s) => ({ ...s, [name]: `${url}${url.includes("?") ? "&" : "?"}t=${Date.now()}` }));
      } else {
        setError(`「${name}」显形未成：${d.error || "生图暂不可用"}`);
      }
    } catch {
      setError(`「${name}」显形未成：连接中断`);
    } finally {
      setDrawing("");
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
  const liveCount = arcs.filter((a) => !a.hidden && a.stage !== "resolved" && a.stage !== "expired").length;
  const enteredCount = arcs.filter((a) => a.stage === "active").length;

  return (
    <div className="wa-panel" data-world-arcs="1">
      <div className="wa-top">
        <span className="wa-round">第 {round} 轮</span>
        <span className="wa-count" data-world-arcs-count="1">
          在走 {liveCount} 条 · 已入局 {enteredCount} 条
        </span>
        {note && (
          <span className="wa-note" data-world-arcs-note="1">
            {note}
          </span>
        )}
        <button
          type="button"
          className="wa-btn"
          disabled={!!busy}
          onClick={() => void post("advance")}
          data-world-arcs-advance="1"
          title="不必点，局势自会顺着剧情、传闻与人物往下走；点一下只是提前听下一回风声"
        >
          {busy === "advance" ? "正听着…" : "提前听一回"}
        </button>
      </div>
      {error && arcs.length > 0 && <p className="wa-inline-err">{error}</p>}

      {ordered.map((arc) => (
        <article key={arc.id} className={`wa-card wa-${arc.kind}`} data-arc-kind={arc.kind} data-arc-id={arc.id}>
          <div className="wa-card-head">
            <span className={`wa-kind wa-kind-${arc.kind}`}>{arc.kindLabel}</span>
            <span className="wa-stage">{arc.stageLabel}</span>
            {arc.hidden && (
              <span className="wa-hidden" title="此事无人知晓，只是已经发生">
                无人知晓 · 天机
              </span>
            )}
          </div>
          <h3 className="wa-title">{arc.title}</h3>
          <p className="wa-place">发生在「{arc.place}」</p>
          <p className="wa-premise">{arc.premise}</p>

          {!arc.hidden && arc.progress && arc.progress.length > 0 && (
            <ol className="wa-track" aria-label="阶段">
              {arc.progress.map((s) => (
                <li
                  key={s.key}
                  className={`wa-track-step${s.reached ? " wa-track-on" : ""}${s.current ? " wa-track-cur" : ""}`}
                  data-reached={s.reached ? "1" : undefined}
                  data-current={s.current ? "1" : undefined}
                  aria-current={s.current ? "step" : undefined}
                >
                  {s.label}
                </li>
              ))}
            </ol>
          )}

          {arc.hidden ? (
            <p className="wa-veil-note">天机不可泄：此事无人知晓，只待它自己浮出水面。</p>
          ) : (
            <>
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

              <details className="wa-details" open={arc.stage === "active" ? true : undefined}>
                <summary
                  className="wa-details-sum"
                  onClick={(e) => {
                    // 自己翻转：不依赖浏览器 / jsdom 对 <details> 的默认行为
                    e.preventDefault();
                    const d = e.currentTarget.parentElement as HTMLDetailsElement | null;
                    if (d) d.open = !d.open;
                  }}
                >
                  细看：去处 · 人 · 物
                </summary>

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
                          <b>
                            {s.tierLabel} · {s.name}
                          </b>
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
                          <span className="wa-role">
                            {a.role} · {a.stanceLabel}
                            {a.peerless && <em className="wa-peerless">神人</em>}
                          </span>
                          <span className="wa-want">想要：{a.want}</span>
                          {a.identity && <span className="wa-identity">来历：{a.identity}</span>}
                          {a.remembersPlayer && <span className="wa-remembers">记得你：{a.remembersPlayer}</span>}
                          {a.knows && a.knows.length > 0 && <span className="wa-knows">知晓：{a.knows.join("；")}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {arc.things && arc.things.length > 0 && (
                  <div className="wa-block" data-world-arcs-things="1">
                    <span className="wa-label">物在其中</span>
                    <ul className="wa-items">
                      {arc.things.map((t) => (
                        <li key={t.name}>
                          <ArcItemThumb
                            name={t.name}
                            imageUrl={t.imageUrl}
                            note={t.imageNote || t.effect}
                            sagaId={sagaId}
                            revealed={shown[t.name]}
                            drawing={drawing === t.name}
                            onReveal={(n, note) => void reveal(n, note)}
                            autoPolicy={autoPolicy}
                            tier={t.tier}
                            effect={t.effect}
                            appearance={t.appearance}
                          />
                          <div className="wa-item-body">
                            <b>{t.name}</b>
                            {t.tier && <span className="wa-item-tier" data-tier={t.tier}>{tierLabelOf(t.tier)}</span>}
                            {t.holder && <span className="wa-role">在{t.holder}手里</span>}
                            {t.appearance && <span className="wa-effect">外表：{t.appearance}</span>}
                            <span className="wa-want">它要：{t.want}</span>
                            {t.effect && <span className="wa-effect">能用：{t.effect}</span>}
                            {t.fits && <span className="wa-fit">配：{t.fits}</span>}
                          </div>
                        </li>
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

                {arc.nests && arc.nests.length > 0 && (
                  <div className="wa-block">
                    <span className="wa-label">内里更深一层</span>
                    <ul className="wa-sites">
                      {arc.nests.map((n) => (
                        <li key={n.name}>
                          <b>{n.name}</b>
                          <span className="wa-role">在「{n.under}」之下</span>
                          <span className="wa-site-purpose">{n.purpose}</span>
                          {n.gate && <em className="wa-gate">门禁：{n.gate}</em>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {arc.storyLine && (
                  <div className="wa-block">
                    <span className="wa-label">来龙去脉</span>
                    <p className="wa-storyline">{arc.storyLine}</p>
                  </div>
                )}

                {arc.rewardItems && arc.rewardItems.length > 0 ? (
                  <div className="wa-block">
                    <span className="wa-label">可能的所得</span>
                    <ul className="wa-items">
                      {arc.rewardItems.map((r) => (
                        <li key={r.name}>
                          <ArcItemThumb
                            name={r.name}
                            imageUrl={r.imageUrl}
                            note={r.imageNote || r.effect}
                            sagaId={sagaId}
                            revealed={shown[r.name]}
                            drawing={drawing === r.name}
                            onReveal={(n, note) => void reveal(n, note)}
                            autoPolicy={autoPolicy}
                            tier={r.tier}
                            effect={r.effect}
                            appearance={r.appearance}
                          />
                          <div className="wa-item-body">
                            <b>{r.name}</b>
                            {r.tier && <span className="wa-item-tier" data-tier={r.tier}>{tierLabelOf(r.tier)}</span>}
                            <span className="wa-role">{r.kind}</span>
                            {r.appearance && <span className="wa-effect">外表：{r.appearance}</span>}
                            <span className="wa-effect">得了能用：{r.effect}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : arc.rewards.length > 0 ? (
                  <div className="wa-block">
                    <span className="wa-label">可能的所得</span>
                    <p className="wa-rewards">{arc.rewards.join(" · ")}</p>
                  </div>
                ) : null}

                {arc.sequelHook && !arc.hidden && (
                  <div className="wa-block">
                    <span className="wa-label">此事未完</span>
                    <p className="wa-sequel">{arc.sequelHook}</p>
                  </div>
                )}

                {!arc.hidden && (arc.opening || arc.autoBeat || arc.spectacle || arc.playerAnchor) && (
                  <div className="wa-block wa-live" data-world-arcs-opening="1">
                    <span className="wa-label">此事自己会走</span>
                    {arc.opening && <p className="wa-auto"><b>留了口子：</b>{arc.opening}</p>}
                    {arc.autoBeat && <p className="wa-auto"><b>你不去，它也会：</b>{arc.autoBeat}</p>}
                    {arc.spectacle && <p className="wa-auto"><b>可旁观：</b>{arc.spectacle}</p>}
                    {arc.playerAnchor && <p className="wa-anchor"><b>你已被卷进：</b>{arc.playerAnchor}</p>}
                  </div>
                )}

                {arc.lore && arc.lore.length > 0 && (
                  <div className="wa-block wa-lore" data-world-arcs-lore="1">
                    <span className="wa-label">自己去打听</span>
                    <div className="wa-lore-list">
                      {arc.lore.map((l, i) => {
                        const key = `${arc.id}-lore-${i}`;
                        const open = !!loreOpen[key];
                        return (
                          <div key={key} className="wa-lore-item">
                            <button
                              type="button"
                              className="wa-lore-btn"
                              aria-expanded={open}
                              onClick={() => setLoreOpen((s) => ({ ...s, [key]: !s[key] }))}
                            >
                              <em className="wa-lore-carrier">{l.carrier}</em>
                              <span>{l.title}</span>
                              <span className="wa-lore-arrow">{open ? "收起" : "去看"}</span>
                            </button>
                            {open && (
                              <div className="wa-lore-body">
                                {l.refusal ? (
                                  <p className="wa-lore-refusal">
                                    <b>{l.source || l.title}不愿解释：</b>{l.refusal}
                                  </p>
                                ) : (
                                  <p className="wa-lore-text">{l.text}</p>
                                )}
                                {l.source && !l.refusal && <span className="wa-lore-src">—— {l.source}</span>}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </details>

              <div className="wa-card-foot">
                {arc.canEnter ? (
                  <button
                    type="button"
                    className="wa-btn wa-enter"
                    disabled={!!busy}
                    onClick={() => void post("enter", arc.id)}
                    data-world-arcs-enter={arc.id}
                  >
                    {busy === arc.id ? "记下…" : "入局"}
                  </button>
                ) : arc.stage === "seed" ? (
                  <button type="button" className="wa-btn wa-enter" disabled title="还没人知道这桩事，去不得">
                    风声未出
                  </button>
                ) : arc.stage === "active" ? (
                  <span className="wa-entered-tag">已入局</span>
                ) : (
                  <span className="wa-ended-tag">{arc.stageLabel}</span>
                )}
              </div>
            </>
          )}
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
