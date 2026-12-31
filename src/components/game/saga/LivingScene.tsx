"use client";

import { useEffect, useRef, useState } from "react";
import { askAboutItem } from "@/core/game/card-loadout";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { notifyLedgerChanged, onLedgerChanged } from "@/core/game/ledger-bus";
import type { DistrictView as PublicScene } from "@/core/game/field-district";
import { divideSites } from "@/core/game/field-sites";
import { EncounterScenery } from "./EncounterScenery";
import { BarterDesk } from "./BarterDesk";
import { SceneCastRail, type SceneCastMember } from "./SceneCastRail";
import WorldArcsPanel from "./WorldArcsPanel";
import type { GuardianApproach, WorldAutoEvent } from "@/core/game/world-auto-events";
import c from "./LivingScene.module.css";

interface Road {
  to: string;
  remainingLegs: number;
  interruption?: string;
  waypoint?: string;
}

interface UnlockedDestination {
  region?: string;
  name: string;
  source: string;
  backdrop?: string;
  eventId?: string;
}

function placeSource(d: UnlockedDestination) {
  return d.region && d.region !== d.name ? d.region + " · " + d.source : d.source;
}

function portrait(a: PublicScene["actorList"][number]) {
  return a.portrait;
}
function picture(art: string) {
  return art === "hall"
    ? "/game/ward/brothel-pavilion-night.jpg"
    : art === "loft"
      ? "/weaver/ward/night/guest.webp"
      : "/dungeon-scenes/" + art + ".webp";
}
/** 站点卡片上的那一行小字（2026-12-31 二轮）：层级 · 门槛 / 这一层能做什么 */
function siteMeta(site: PublicScene["sites"][number]) {
  const s = site as { tier?: string; gate?: string; purpose?: string };
  const tier = s.tier === "outer" ? "外层" : s.tier === "inner" ? "中层" : s.tier === "core" ? "深层" : "";
  const note = s.gate ? "门槛：" + s.gate : s.purpose || "";
  return [tier, note].filter(Boolean).join(" · ");
}
export function LivingScene({
  sessionId,onBattle,
  fromLoft,
  enterTarget,
  onClose,
}: {
  onBattle?:(name:string,site:{id:string;rev:number})=>void;
  fromLoft?: boolean;
  /** 从地图「进入」某处（2026-12-31 二轮）：首读后自动落进这处地方 */
  enterTarget?: { place: string; site?: string } | null;
  sessionId: string;
  onClose: () => void;
}) {
  const [scene, setScene] = useState<PublicScene | null>(null);
  const [pending, setPending] = useState("read");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [canWait, setCanWait] = useState(false);
  const [road, setRoad] = useState<Road | null>(null);
  const [unlocked, setUnlocked] = useState<UnlockedDestination[]>([]);
  const [autoEvents, setAutoEvents] = useState<WorldAutoEvent[]>([]);
  const [tab, setTab] = useState<"main" | "near">("main");
  const context = useRef({ region: "", rev: 0 });
  // 2026-12-31 二轮：本地＝脚下这一处的层（s{当前场}p…）与花阁；同地区别处的层归「周边」，不和自己的三层混排
  const ownField = /^s(\d+)p/.exec(scene?.site ?? "")?.[1] ?? "";
  const ownSites = ownField
    ? (scene?.sites ?? []).filter((x) => x.id.startsWith("s" + ownField + "p") || x.id === "hall" || x.id === "loft")
    : [];
  const lists = ownSites.length
    ? { main: ownSites, near: (scene?.sites ?? []).filter((x) => !ownSites.includes(x)) }
    : divideSites(scene?.sites ?? []);
  const localNames = new Set(scene?.sites.map(site => site.name));
  const otherDestinations = unlocked.filter(d => !localNames.has(d.name) && d.name !== scene?.title);
  const [chosen, choose] = useState<string>();
  const [draft, setDraft] = useState("");
  const busy = useRef<AbortController | null>(null);
  const autoEntered = useRef(false);
  const history = useRef<HTMLDivElement>(null);
  const actor = scene?.actorList.find((a) => a.key === chosen) ?? scene?.actorList[0];
  const field = scene;
  const hot = scene?.actions.find((a) => a.hot && (!("target" in a) || !a.target || a.target === actor?.key));
  const run = async (op: string, destinationText?: string) => {
    if (busy.current) return;
    const controller = new AbortController();
    busy.current = controller;
    setPending(op);
    setError("");
    let ok = false;
    let hasScene = false;
    try {
      const res = await fetch("/api/game/world/encounter", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op,
          sessionId,
          ...context.current,
          ...(op === "read" && fromLoft && !ready ? { fromLoft: true } : {}),
          ...(actor ? { target: actor.key, actorId: actor.actorId } : {}),
          ...(op === "say"
            ? { target: actor?.key, text: draft.trim() }
            : op === "create" || op === "add" || op === "continue"
              ? { text: String(destinationText || "").trim() }
              : {}),
        }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error || "存档未响应");
      if (controller.signal.aborted) return;
      const next: PublicScene | null = data.scene;
      hasScene = !!next;
      context.current = { region: next?.region ?? data.region, rev: next?.rev ?? data.rev };
      setScene(next);
      setRoad(data.journey ?? null);
      setCanWait(data.canWait === true);
      if (!next) setMenu(null);
      if (Array.isArray(data.unlockedDestinations)) setUnlocked(data.unlockedDestinations);
      if (Array.isArray(data.autoEvents)) setAutoEvents(data.autoEvents);
      setReady(true);
      if (next) {
        const arrival = (op === "wait" || op === "investigate") && next.guestKey;
        if (arrival || next.region !== scene?.region || next.site !== scene?.site || !next.actorList.some((a) => a.key === chosen)) {
          choose(arrival || next.actorList[0]?.key);
          setDraft("");
        }
        if (op === "say") setDraft("");
      }
      if (op !== "read") notifyLedgerChanged("world");
      ok = true;
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "连接中断，请重读此地。");
    } finally {
      if (busy.current === controller) {
        busy.current = null;
        setPending("");
      }
    }
    // 从地图「进入」某处：先读完账（拿到 region / rev），再自动走进那处地方。
    // 还没有现场＝create（开一处）；已有现场＝add（从那处赶去这一处）。
    if (op === "read" && ok && enterTarget?.place && !autoEntered.current) {
      autoEntered.current = true;
      void run(hasScene ? "add" : "create", enterTarget.place);
    }
  };
  useEffect(() => {
    void run("read");
    return () => {
      busy.current?.abort();
      busy.current = null;
    };
    // 入场和账本更新只读，扣时动作须点击。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);
  useEffect(() => onLedgerChanged(() => {
    if (!busy.current) void run("read");
  }));
  const [menu, setMenu] = useState<"sites" | "actions" | "history" | "intel" | "arcs" | null>(null);
  const openers = useRef<Partial<Record<"sites" | "actions" | "history" | "intel" | "arcs", HTMLButtonElement>>>({});
  const child = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLInputElement>(null);
  const actGuardian = async (eventId: string, approach: GuardianApproach) => {
    if (busy.current) return;
    setPending(approach);
    setError("");
    try {
      const res = await fetch("/api/game/world/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId, action: "guardian_act", eventId, approach, hasLeverage: approach !== "fight" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw Error(data.error || "未成");
      if (data.event) {
        setAutoEvents((prev) => prev.map((ev) => (ev.id === eventId ? data.event : ev)));
      }
      if (data.line) setError(String(data.line));
      notifyLedgerChanged("world");
    } catch (e) {
      setError(e instanceof Error ? e.message : "暂未回应");
    } finally {
      setPending("");
    }
  };
  const dismiss = () => {
    if (menu) openers.current[menu]?.focus();
    setMenu(null);
    setTab("main");
  };
  const move = (op: string, destination?: string) => {
    dismiss();
    void run(op, destination);
  };
  useEffect(() => {
    if (!menu) return;
    child.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
    if (menu === "history" && history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [menu]);
  const openCard = (a: NonNullable<typeof actor>) =>
    a.actorId.startsWith("life:") ? requestCharacterCard(a.name) : requestCharacterCard(a.name, {
      encounterView: true,
      actorId: a.actorId,
      location: scene?.location.name,
      name: a.name,
      gender: a.gender,
      ...(a.age ? { age: a.age } : {}),
      role: a.role,
      appearance: a.features ?? a.look,
      loadout: a.loadout,
      onAskItem: (name: string) => {
        choose(a.key);
        setDraft((draft) => askAboutItem(name, actor === a ? draft : ""));
        requestAnimationFrame(() => editor.current?.focus());
      },
      portrait: portrait(a),
    });
  const frozen = !!pending;
  const last = scene?.log.at(-1);
  const actions = (scene?.actions ?? []).filter(
    (a) => !a.hot && (!("target" in a) || !a.target || a.target === actor?.key),
  );
  const line = field?.echo || last?.line || scene?.location.intro;
  const switcher = (action: NonNullable<typeof menu>, label: string, icon: React.ReactNode) => (
    <button
      type="button"
      className={c.control}
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={menu === action}
      ref={(node) => {
        if (node) openers.current[action] = node;
      }}
      disabled={frozen}
      onClick={() => {
        if (action === "sites") setTab(lists.near.some((x) => x.id === scene?.site) ? "near" : "main");
        setMenu(action);
      }}
    >
      {icon}
    </button>
  );
  return (
    <section
      role="dialog"
      aria-label="游历场景"
      aria-modal="true"
      className={c.root}
      data-site={scene?.site || "shore"}
      data-field={field ? "true" : undefined}
      onKeyDown={(e) => {
        if (document.querySelector(".nv-sheet")) return;
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          if (menu) dismiss();
          else if (!frozen) onClose();
        }
      }}
    >
      {field ? (
        field.art === "river" || field.art === "house" || field.art === "sky-isle" ? (
          <EncounterScenery
            key={field.site}
            kind={field.art === "river" ? "shore" : field.art === "house" ? "forge" : "shrine"}
          />
        ) : (
          <div
            className={c.fieldArt}
            aria-hidden
            key={field.site}
            style={{ backgroundImage: "url(" + picture(field.art) + ")" }}
          />
        )
      ) : (
        <EncounterScenery kind="shore" />
      )}
      <div className={c.shade} />
      <div className={c.frame} inert={!!menu}>
        <header className={c.top}>
          <button
            type="button"
            className={c.control}
            aria-label="返回游戏本"
            onClick={onClose}
            disabled={frozen}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M10 5l-7 7 7 7M3 12h18" />
            </svg>
          </button>
          {scene &&
            switcher(
              "sites",
              "选择地点",
              <>
                <span>{scene.title}</span>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </>,
            )}
          {canWait && !road && (
            <div className={c.waitControls}>
              {scene && <span className={c.hour}>{scene.clockLabel}</span>}
              {scene?.emergency && (
                <button type="button" className={c.follow} disabled={frozen}
                  title={"救治"+scene.emergency} onClick={()=>void run("tend")}>救治</button>
              )}
              {scene?.relic && (
                <button type="button" className={c.follow} disabled={frozen}
                  title={scene.relic} onClick={()=>void run("recover")}>收遗物</button>
              )}
              {scene?.cooperation && onBattle && (
                <button type="button" className={c.follow} data-op="join"
                  title={scene.cooperation.allies.join("、")+" · 对阵 "+scene.cooperation.enemies.join("、")}
                  disabled={frozen} onClick={() => {
                    const team=scene.cooperation!;
                    onBattle(team.enemies[0],{id:team.id,rev:scene.rev});
                  }}>并肩</button>
              )}
              {scene?.followUp && (
                <button type="button" className={c.follow} data-op="investigate"
                  disabled={frozen} onClick={() => void run("investigate")}>
                  {scene.followUp}
                </button>
              )}
              <button type="button" className={c.wait} data-op="wait" aria-label="等待"
                title="等待一个时段" disabled={frozen} onClick={() => void run("wait")}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5 3h14M5 21h14M7 3v3c0 3 3 4 5 6-2 2-5 3-5 6v3M17 3v3c0 3-3 4-5 6 2 2 5 3 5 6v3M9 18l3-2 3 2" />
                </svg>
                {pending === "wait" ? "稍候" : "等待"}
              </button>
            </div>
          )}
          {!!sessionId && (
            <button
              className={c.intel}
              aria-label="天下事"
              aria-haspopup="dialog"
              type="button"
              disabled={frozen}
              onClick={() => setMenu("arcs")}
              data-world-arcs-open="1"
            >
              天下事
            </button>
          )}
          {!!field?.intel.length && (
            <button
              className={c.intel}
              aria-label="情报簿"
              aria-haspopup="dialog"
              ref={(node) => {
                if (node) openers.current.intel = node;
              }}
              type="button"
              disabled={frozen}
              onClick={() => setMenu("intel")}
            >
              情报簿
            </button>
          )}
          {scene &&
            switcher(
              "history",
              "回看交谈",
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 4h16v13H10l-5 4v-4H4zM8 9h8M8 13h5" />
              </svg>,
            )}
        </header>
        {scene ? (
          <div className={c.stage}>
            <div className={c.place}>
              <h1>{scene.location.name}</h1>
              {scene.location.intro !== line && <p>{scene.location.intro}</p>}
            </div>
            {hot && (
              <button
                className={c.hot}
                type="button"
                data-op={hot.id}
                aria-label={hot.label}
                disabled={frozen}
                onClick={() => void run(hot.id)}
              >
                <svg viewBox="0 0 32 32" aria-hidden="true">
                  <path d="m16 2 12 14-12 14L4 16Z" />
                  <circle cx="16" cy="16" r="3" fill="currentColor" />
                </svg>
                {hot.label}
              </button>
            )}
            <div className={c.people}>
              {scene.actorList.map((a) => (
                <div key={a.key} className={c.actor} data-selected={actor === a}>
                  <button
                    type="button"
                    className={c.portrait}
                    data-card={a.key}
                    aria-label={"查看" + a.name + "的人物卡"}
                    disabled={frozen}
                    onClick={() => openCard(a)}
                  >
                    <img alt="" src={portrait(a)} />
                  </button>
                  <button
                    type="button"
                    className={c.name}
                    data-person={a.key}
                    disabled={frozen}
                    aria-pressed={actor === a}
                    onClick={() => {
                      if (actor !== a) setDraft("");
                      choose(a.key);
                      editor.current?.focus();
                    }}
                  >
                    <strong>{a.name}</strong>
                    <small>
                      {a.role}
                      {a.age ? " · " + a.age + " 岁" : ""}
                    </small>
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className={c.setup} data-testid="unlocked-destinations-panel">
            {road ? (
              <div className={c.destinations} aria-live="polite">
                <h2>前往{road.to}</h2>
                <div>{road.waypoint || "途中"} · 还剩{road.remainingLegs}程</div>
                {road.interruption && <div>{road.interruption}</div>}
                <div className={c.roadActions}>
                  {road.interruption ? (
                    /通报|凭信/.test(road.interruption) ? (
                      <button disabled={frozen} onClick={() => void run("continue", "请人通报")}>请人通报</button>
                    ) : (
                      <>
                        <button disabled={frozen} onClick={() => void run("continue", "上前查看")}>上前查看</button>
                        <button disabled={frozen} onClick={() => void run("continue", "探路绕行")}>探路绕行</button>
                      </>
                    )
                  ) : (
                    <button disabled={frozen} onClick={() => void run("continue")}>继续赶路</button>
                  )}
                </div>
              </div>
            ) : ready && (
              <div className={c.destinations}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <h2>已闻去处</h2>
                  <button
                    type="button"
                    onClick={onClose}
                    style={{
                      padding: "6px 14px",
                      borderRadius: 6,
                      border: "1px solid rgba(212,182,126,0.45)",
                      background: "rgba(22,18,14,0.72)",
                      color: "#f6ecda",
                      cursor: "pointer",
                    }}
                  >
                    返回
                  </button>
                </div>
                {unlocked.length === 0 ? (
                  <p style={{ color: "rgba(246,236,218,0.72)", fontSize: 14, margin: "8px 0" }}>尚无去路</p>
                ) : (
                  <div className={c.routes}>
                    {unlocked.map((d) => {
                      const ev = d.eventId ? autoEvents.find((x) => x.id === d.eventId) : undefined;
                      return (
                        <div
                          key={d.name}
                          style={{
                            borderRadius: 6,
                            overflow: "hidden",
                            border: "1px solid rgba(212,182,126,0.34)",
                            background: "#182827",
                            color: "#f4e8d2",
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 14px", gap: 12 }}>
                            <div>
                              <strong style={{ fontSize: 15 }}>{d.name}</strong>
                              <span style={{ marginLeft: 8, fontSize: 12, color: "#d4b67e" }}>{placeSource(d)}</span>
                              {ev?.standoffNote && (
                                <div style={{ fontSize: 12, color: "rgba(244,232,210,0.76)", marginTop: 4 }}>
                                  {ev.standoffNote}
                                </div>
                              )}
                              {ev?.aftermath?.summary && (
                                <div style={{ fontSize: 12, color: "rgba(244,232,210,0.76)", marginTop: 4 }}>
                                  {ev.aftermath.summary}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={frozen}
                              onClick={() => void run("create", d.name)}
                              style={{
                                padding: "6px 14px",
                                borderRadius: 6,
                                border: "1px solid #d4b67e",
                                background: "rgba(212,182,126,0.18)",
                                color: "#f6ecda",
                                cursor: "pointer",
                                whiteSpace: "nowrap",
                              }}
                            >
                              前往
                            </button>
                          </div>
                          {ev?.guardian && ev.status === "active" && (
                            <div
                              data-testid={`guardian-card-${ev.id}`}
                              style={{
                                borderTop: "1px solid rgba(212,182,126,0.18)",
                                padding: "10px 14px",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 10,
                                background: "rgba(12,10,8,0.45)",
                              }}
                            >
                              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                <img
                                  src={ev.guardian.portrait}
                                  alt={ev.guardian.name}
                                  style={{ width: 42, height: 42, borderRadius: 8, objectFit: "cover" }}
                                />
                                <div style={{ fontSize: 12 }}>
                                  <b style={{ fontSize: 13 }}>{ev.guardian.name}</b> · {ev.guardian.role}
                                  <div style={{ color: "rgba(244,232,210,0.7)" }}>
                                    {ev.guardian.state === "guarding"
                                      ? "拦路守关"
                                      : ev.guardian.state === "persuaded"
                                        ? "已放行"
                                        : ev.guardian.state === "left"
                                          ? "已离去"
                                          : ev.guardian.state === "recruited"
                                            ? "已入伙"
                                            : "已退走"}
                                  </div>
                                </div>
                              </div>
                              {ev.guardian.state === "guarding" && (
                                <div style={{ display: "flex", gap: 6 }}>
                                  {(
                                    [
                                      ["persuade", "说服"],
                                      ["dismiss", "劝离"],
                                      ["recruit", "收编"],
                                      ["fight", "迎战"],
                                    ] as const
                                  ).map(([ap, lbl]) => (
                                    <button
                                      key={ap}
                                      type="button"
                                      disabled={frozen}
                                      onClick={() => void actGuardian(ev.id, ap)}
                                      style={{
                                        padding: "4px 10px",
                                        borderRadius: 6,
                                        border: "1px solid rgba(212,182,126,0.45)",
                                        background: ap === "fight" ? "rgba(165,68,50,0.45)" : "rgba(255,255,255,0.08)",
                                        color: "#f6ecda",
                                        fontSize: 12,
                                        cursor: "pointer",
                                      }}
                                    >
                                      {lbl}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {scene && (
          <footer className={c.dock}>
            <div className={c.speech} aria-live="polite">
              {!field?.echo && last?.who && <b>{last.who}</b>}
              <p>{line}</p>
            </div>
            <form
              className={c.composer}
              onSubmit={(e) => {
                e.preventDefault();
                if (actor && draft.trim() && !frozen) void run("say");
              }}
            >
              {switcher(
                "actions",
                "选择行动",
                <>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m12 2 10 10-10 10L2 12zM7 12h10M12 7v10" />
                  </svg>
                  行动
                </>,
              )}
              {actor && (
                <>
                  {onBattle&&<button type="button" disabled={frozen} onClick={()=>onBattle(actor.name,{id:actor.actorId,rev:scene.rev})}>交手</button>}
                  <label className={c.field}>
                    <span>{actor.name}</span>
                    <input
                      ref={editor}
                      value={draft}
                      aria-label={"对" + actor.name + "说话"}
                      onChange={(e) => setDraft(e.target.value)}
                      disabled={frozen}
                      maxLength={500}
                      autoComplete="off"
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing && e.key === "Enter") e.preventDefault();
                      }}
                    />
                  </label>
                  <button
                    className={c.send}
                    type="submit"
                    aria-label="说话"
                    disabled={frozen || !draft.trim()}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M3 3l18 9-18 9 3-9zM6 12h14" />
                    </svg>
                  </button>
                </>
              )}
            </form>
          </footer>
        )}
        {frozen && (
          <button
            className={c.busy}
            aria-label="停止等待"
            onClick={() => {
              busy.current?.abort();
              setError("已中断，重新读取现场。");
            }}
          >
            <i />
          </button>
        )}
        {error && (
          <div role="alert" className={c.error}>
            {error}
            <button onClick={() => void run("read")}>重读</button>
          </div>
        )}
      </div>
      {menu === "arcs" && !scene && (
        <div className={c.veil} onClick={dismiss}>
          <div
            className={c.paper}
            role="dialog"
            aria-modal="true"
            aria-label="天下事"
            onClick={(e) => e.stopPropagation()}
          >
            <div className={c.heading}>
              <h2>天下事</h2>
              <button aria-label="关闭" onClick={dismiss}>
                ×
              </button>
            </div>
            <div className={c.history} data-world-arcs-body="1">
              <WorldArcsPanel sessionId={sessionId} />
            </div>
          </div>
        </div>
      )}
      {scene && menu && (
        <div className={c.veil} onClick={dismiss}>
          <div
            ref={child}
            className={c.paper}
            role="dialog"
            aria-modal="true"
            aria-label={
              menu === "arcs"
                ? "天下事"
                : menu === "intel"
                  ? "情报簿"
                  : menu === "sites"
                    ? "地区去向"
                    : menu === "history"
                      ? "交谈记录"
                      : "现场行动"
            }
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key !== "Tab") return;
              const btn = child.current!.querySelectorAll<HTMLElement>("button:enabled,select:enabled,textarea:enabled");
              const first = btn[0],
                end = btn[btn.length - 1];
              if (e.shiftKey && e.target === first) {
                e.preventDefault();
                end?.focus();
              } else if (!e.shiftKey && e.target === end) {
                e.preventDefault();
                first?.focus();
              }
            }}
          >
            <div className={c.heading}>
              <h2>{menu === "arcs" ? "天下事" : menu === "intel" ? "情报簿" : menu === "sites" ? scene.title : scene.location.name}</h2>
              <button aria-label="关闭" onClick={dismiss}>
                ×
              </button>
            </div>
            {menu === "arcs" ? (
              <div className={c.history} data-world-arcs-body="1">
                <WorldArcsPanel sessionId={sessionId} />
              </div>
            ) : menu === "intel" ? (
              <div className={c.history}>
                {field?.intel.map((x, i) => (
                  <p key={i}>
                    <b>
                      {x.source}
                      {x.destination ? " · " + x.destination : ""}
                    </b>
                    {x.claim}
                  </p>
                ))}
              </div>
            ) : menu === "sites" ? (
              <>
                <div className={c.tabs}>
                  <button aria-pressed={tab === "main"} onClick={() => setTab("main")}>
                    本地
                  </button>
                  {lists.near.length > 0 && (
                    <button aria-pressed={tab === "near"} onClick={() => setTab("near")}>
                      周边 · {lists.near.length}
                    </button>
                  )}
                </div>
                {lists[tab].map((site) => (
                  <button
                    type="button"
                    className={c.row}
                    key={site.id}
                    data-op={site.id}
                    aria-current={site.id === scene.site ? "location" : undefined}
                    disabled={site.id === scene.site}
                    onClick={() => move(site.id)}
                  >
                    <i
                      data-land={site.id}
                      style={
                        "art" in site ? { backgroundImage: "url(" + picture(site.art) + ")" } : undefined
                      }
                    />
                    <span>{site.name}</span>
                    {siteMeta(site) && <small data-site-meta="1">{siteMeta(site)}</small>}
                    <b aria-hidden="true">{site.id === scene.site ? "◆" : "›"}</b>
                  </button>
                ))}
                {otherDestinations.length > 0 && (
                  <>
                    <h3 className={c.heard}>已闻去处</h3>
                    {otherDestinations.map(d => (
                      <button
                        className={c.row}
                        type="button"
                        key={d.name}
                        disabled={frozen}
                        onClick={() => move("add", d.name)}
                      >
                        <span>{d.name}</span>
                        <small>{placeSource(d)}</small>
                        <b aria-hidden="true">›</b>
                      </button>
                    ))}
                  </>
                )}
              </>
            ) : menu === "actions" ? (
              <>
                <BarterDesk sessionId={sessionId} spot="field" region={scene.region} sceneRev={scene.rev}
                  onChanged={() => { notifyLedgerChanged("world"); void run("read"); }} />
                {actions.map((a) => (
                  <button className={c.row} key={a.id} data-op={a.id} onClick={() => move(a.id)}>
                    {a.label}
                    <b aria-hidden="true">›</b>
                  </button>
                ))}
              </>
            ) : (
              <div className={c.history} ref={history}>
                {scene.log.map((entry, i) => (
                  <p key={i}>
                    {entry.who && <b>{entry.who}</b>}
                    {entry.line}
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {scene && (
        <SceneCastRail
          cast={scene.actorList.map((a): SceneCastMember => ({
            name: a.name,
            role: a.role,
            age: typeof a.age === "number" ? a.age : null,
            gender: a.gender,
            src: portrait(a),
            sheet: {
              name: a.name,
              gender: a.gender,
              age: a.age,
              role: a.role,
              appearance: a.features ?? a.look,
              portrait: portrait(a),
            },
          }))}
          selected={actor?.name || ""}
          busy={frozen}
          defaultOpen={false}
          avoidTopBar
          label="在场"
          onSelect={(n) => {
            const hit = scene.actorList.find((a) => a.name === n);
            if (hit) choose(hit.key);
          }}
          onTalk={(n) => {
            const hit = scene.actorList.find((a) => a.name === n);
            if (hit) {
              choose(hit.key);
              requestAnimationFrame(() => editor.current?.focus());
            }
          }}
          onInteract={(n) => {
            const hit = scene.actorList.find((a) => a.name === n);
            if (hit) openCard(hit);
          }}
        />
      )}
    </section>
  );
}
