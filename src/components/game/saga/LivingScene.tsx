"use client";

import { useEffect, useRef, useState } from "react";
import { askAboutItem } from "@/core/game/card-loadout";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import type { DistrictView as PublicScene } from "@/core/game/field-district";
import { divideSites } from "@/core/game/field-sites";
import { EncounterScenery } from "./EncounterScenery";
import { BarterDesk } from "./BarterDesk";
import { SceneCastRail, type SceneCastMember } from "./SceneCastRail";
import c from "./LivingScene.module.css";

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
export function LivingScene({
  sessionId,
  fromLoft,
  onClose,
}: {
  fromLoft?: boolean;
  sessionId: string;
  onClose: () => void;
}) {
  const [scene, setScene] = useState<PublicScene | null>(null);
  const [pending, setPending] = useState("read");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [seed, setSeed] = useState("");
  const [tab, setTab] = useState<"main" | "near" | "new">("main");
  const context = useRef({ region: "", rev: 0 });
  const lists = divideSites(scene?.sites ?? []);
  const [chosen, choose] = useState<string>();
  const [draft, setDraft] = useState("");
  const busy = useRef<AbortController | null>(null);
  const history = useRef<HTMLDivElement>(null);
  const actor = scene?.actorList.find((a) => a.key === chosen) ?? scene?.actorList[0];
  const field = scene;
  const hot = scene?.actions.find((a) => a.hot && (!("target" in a) || !a.target || a.target === actor?.key));
  const run = async (op: string) => {
    if (busy.current) return;
    const controller = new AbortController();
    busy.current = controller;
    setPending(op);
    setError("");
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
            : op === "create" || op === "add"
              ? { text: seed.trim() }
              : {}),
        }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error || "存档未响应");
      if (controller.signal.aborted) return;
      const next: PublicScene | null = data.scene;
      context.current = { region: next?.region ?? data.region, rev: next?.rev ?? data.rev };
      setScene(next);
      if (op === "add" || op === "create") setSeed("");
      setReady(true);
      if (next) {
        if (next.site !== scene?.site || !next.actorList.some((a) => a.key === chosen)) {
          choose(next.actorList[0]?.key);
          setDraft("");
        }
        if (op === "say") setDraft("");
        if (op !== "read") notifyLedgerChanged("world");
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "连接中断，请重读此地。");
    } finally {
      if (busy.current === controller) {
        busy.current = null;
        setPending("");
      }
    }
  };
  useEffect(() => {
    void run("read");
    return () => {
      busy.current?.abort();
      busy.current = null;
    };
    // 只在进入这份存档时读取，付费动作均须点击。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);
  const [menu, setMenu] = useState<"sites" | "actions" | "history" | "intel" | null>(null);
  const openers = useRef<Partial<Record<"sites" | "actions" | "history" | "intel", HTMLButtonElement>>>({});
  const child = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLInputElement>(null);
  const dismiss = () => {
    if (menu) openers.current[menu]?.focus();
    setMenu(null);
    setTab("main");
  };
  const move = (op: string) => {
    dismiss();
    void run(op);
  };
  useEffect(() => {
    if (!menu) return;
    child.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
    if (menu === "history" && history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [menu]);
  const openCard = (a: NonNullable<typeof actor>) =>
    requestCharacterCard(a.name, {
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
          <div className={c.setup}>
            {ready && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (seed.trim()) void run("create");
                }}
              >
                <textarea
                  value={seed}
                  onChange={(e) => setSeed(e.target.value)}
                  maxLength={500}
                  rows={3}
                  disabled={frozen}
                  aria-label="地区设想"
                  placeholder="想去怎样的地方？"
                  autoFocus
                />
                <button type="submit" disabled={frozen || !seed.trim()}>
                  入境
                </button>
              </form>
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
      {scene && menu && (
        <div className={c.veil} onClick={dismiss}>
          <div
            ref={child}
            className={c.paper}
            role="dialog"
            aria-modal="true"
            aria-label={
              menu === "intel"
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
              <h2>{menu === "intel" ? "情报簿" : menu === "sites" ? scene.region : scene.location.name}</h2>
              <button aria-label="关闭" onClick={dismiss}>
                ×
              </button>
            </div>
            {menu === "intel" ? (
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
                  <button aria-pressed={tab === "new"} onClick={() => setTab("new")}>
                    另寻去处
                  </button>
                </div>
                {tab === "new" ? (
                  <form
                    className={c.more}
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (seed.trim()) move("add");
                    }}
                  >
                    <textarea
                      autoFocus
                      aria-label="新去处"
                      placeholder="想去怎样的地方？"
                      rows={3}
                      maxLength={500}
                      value={seed}
                      onChange={(e) => setSeed(e.target.value)}
                    />
                    <button disabled={!seed.trim() || frozen}>动身</button>
                  </form>
                ) : (
                  lists[tab].map((site) => (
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
                      <b aria-hidden="true">{site.id === scene.site ? "◆" : "›"}</b>
                    </button>
                  ))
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
