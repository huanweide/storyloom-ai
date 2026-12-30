"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { silhouetteForCharacter } from "@/core/game/appearance-profile";
import { CharacterSheetPanel } from "./CharacterSheetPanel";
import type { RoomModel, Direction } from "@/core/game/sect-scene";
import { Insignia } from "./SectInsignia";
import type { Emblem } from "@/core/game/sect-state";
import { SectBusiness, businessLabel } from "./SectBusiness";
import type { OrderView } from "./PlaybookPanel";
import { ScenePlayBar } from "./ScenePlayBar";
import css from "./SectStage.module.css";

type Props = {
  emblem: Emblem;
  name: string;
  sessionId: string;
  rooms: { name: string; improvement?: string }[];
  room: string;
  move: (room: string) => void;
  busy: boolean;
  order: OrderView;
  act: (action: string, note: string | undefined, extra: Record<string, unknown>) => Promise<string>;
  refresh: () => Promise<void>;
};
type Scene = RoomModel & Partial<Direction>;

export function SectStage({ order, emblem, name, sessionId, rooms, room, move, busy, act, refresh }: Props) {
  const [saga, setSaga] = useState("");
  const [sheet, setSheet] = useState<RoomModel["actors"][number]>();
  const entry = useRef("");
  const currentRoom = useRef(room);
  const [desk, setDesk] = useState(false);
  const [message, show] = useState("");
  const [view, setView] = useState<Scene>();
  const [revision, reload] = useState(0);
  const [draft, setDraft] = useState("");
  const [talk, setTalk] = useState<string | null>(null);
  const [detail, setDetail] = useState("");
  const [error, setError] = useState("");
  const [motion, setMotion] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [pending, setPending] = useState(false);
  const [updating, setUpdating] = useState(false);
  const locked = busy || writing || pending || updating;
  const stage = useRef<HTMLDivElement>(null);
  const scene = view?.room === room ? view : undefined;
  const building = rooms.find((b) => b.name === room);

  useEffect(() => {
    const previous = document.activeElement;
    stage.current?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (document.querySelector(".scene-full,.dice-stage,.nv-sheet")) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        if (!locked) {
          if (desk) setDesk(false);
          else move("");
        }
      }
      if (e.key === "Tab" && stage.current) {
        const elements = stage.current.querySelectorAll<HTMLElement>("button:enabled,input:enabled,select:enabled,textarea:enabled");
        const first = elements[0],
          last = elements[elements.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        }
        if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [locked, move, desk]);

  useEffect(() => {
    show("");
    setDesk(false);
    return () => {
      if (!entry.current) return;
      void fetch("/api/game/world/faction", {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          name,
          action: "leaveRoom",
          room: currentRoom.current,
          entry: entry.current,
        }),
      }).catch(() => {});
      entry.current = "";
    };
  }, [sessionId, name]);
  useEffect(() => {
    const abort = new AbortController();
    setDetail("");
    setError("");
    setDraft("");
    setTalk(null);
    setMotion(null);
    async function read(direct: boolean) {
      const response = await fetch("/api/game/world/faction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: abort.signal,
        body: JSON.stringify({
          action: direct ? "scene" : "enterRoom",
          sessionId,
          name,
          room,
          direct,
          entry: entry.current,
        }),
      });
      const data = await response.json();
      if (abort.signal.aborted) return false;
      if (!direct) setUpdating(false);
      if (!response.ok || !data.ok) {
        setView(undefined);
        setError(data.error || "房门紧闭");
        return false;
      }
      if (!direct) {
        setSaga(data.sagaId || "");
        entry.current = data.entry;
        currentRoom.current = room;
        if (room === "山门" && !order.society?.entry && !order.society?.inside)
          void refresh().catch(() => setError("山门名册未能读回"));
      }
      setView(data.scene);
      return true;
    }
    void (async () => {
      try {
        // 同一轮挂载若已被撤销，不向存档写入过期的到场凭据。
        await Promise.resolve();
        if (!abort.signal.aborted && await read(false)) await read(true);
      } catch {
        if (!abort.signal.aborted) {
          setUpdating(false);
          setView(undefined);
          setError("此处传信中断");
        }
      }
    })();
    return () => abort.abort();
  }, [sessionId, name, room, revision]);

  function choose(text: string, target: string | null, info = "") {
    show("");
    setDetail(info);
    setTalk(target);
    setDraft(text);
    stage.current?.querySelector<HTMLInputElement>(".scene-command form input")?.focus();
  }
  async function command(id: string, note?: string, extra: Record<string, unknown> = {}) {
    if (locked || !entry.current) return false;
    setPending(true);
    try {
      const response = await act(id, note, { ...extra, room, entry: entry.current });
      show(response);
      if (id === "return" || id === "pass") entry.current = "";
      else {
        setUpdating(true);
        reload((v) => v + 1);
      }
      return true;
    } catch (e) {
      show((e as Error).message);
      return false;
    } finally {
      setPending(false);
    }
  }
  const background = scene?.art;
  const scenePanel = (
    <div
      className={css.stage}
      ref={stage}
      role="dialog"
      inert={!!sheet && !!saga}
      aria-modal="true"
      aria-label={name + " · " + room}
      data-source={scene?.source || "pending"}
      tabIndex={-1}
      onClick={(e) => e.stopPropagation()}
    >
      <div className={css.landscape}>
        {background && (
          <img className={css.backdrop} src={background} alt={room} data-frame={scene.framing} />
        )}
        <header className={css.heading}>
          <Insignia size={46} emblem={emblem} />
          <button disabled={locked} onClick={() => move("")}>
            ‹ 离开
          </button>
          <div>
            <small>
              {name}　{scene?.base}
            </small>
            <h2>{room}</h2>
          </div>
          <span>{scene?.period}</span>
        </header>
        <nav aria-label="走动" className={css.rooms}>
          {rooms.map((b) => (
            <button
              key={b.name}
              disabled={locked}
              aria-pressed={room === b.name}
              onClick={() => {
                if (room !== b.name) {
                  setDesk(false);
                  show("");
                  setView(undefined);
                  move(b.name);
                }
              }}
            >
              {b.name}
            </button>
          ))}
        </nav>
        {scene?.props.map((p) => (
          <button
            key={p.name}
            className={css.object}
            disabled={locked}
            style={{ left: p.x + "%", top: p.y + "%" }}
            onClick={() => choose("我走近" + p.name + "，仔细察看。", null, p.name + " · " + p.detail)}
          >
            <i />
            {p.name}
          </button>
        ))}
        <div className={css.cast}>
          {scene?.actors.map((a) => (
            <div key={a.name} className={css.actor} data-active={talk === a.name}>
              <button
                className={css.identity}
                aria-label={a.name + "角色卡"}
                disabled={!saga}
                onClick={() => setSheet(a)}
              >
                <img
                  alt={a.name}
                  style={{
                    backgroundImage: "url(" + silhouetteForCharacter(a) + ")",
                    backgroundSize: "cover",
                  }}
                  src={
                    a.avatarVersion && saga
                      ? "/api/game/saga/" +
                        encodeURIComponent(saga) +
                        "/characters/avatar?name=" +
                        encodeURIComponent(a.name) +
                        "&v=" +
                        a.avatarVersion
                      : a.portrait || silhouetteForCharacter(a)
                  }
                  onError={(e) => {
                    const img = e.currentTarget;
                    const backup = silhouetteForCharacter(a);
                    if (img.getAttribute("src") !== backup)
                      img.src = img.getAttribute("src") !== a.portrait && a.portrait ? a.portrait : backup;
                  }}
                />
                <b>{a.name}</b>
                <small>{a.title}</small>
                <span>角色卡</span>
              </button>
              <button
                disabled={locked}
                aria-pressed={talk === a.name}
                onClick={() => {
                  setTalk(talk === a.name ? null : a.name);
                  setDetail("");
                }}
              >
                {talk === a.name ? "取消" : "交谈"}
              </button>
            </div>
          ))}
        </div>
        {desk && scene && (
          <SectBusiness
            key={room}
            scene={scene}
            order={order}
            act={command}
            busy={locked}
            close={() => {
              setDesk(false);
              show("");
            }}
            message={message}
          />
        )}
        {error && (
          <div className={css.error} role="alert">
            {error}
            <button disabled={locked} onClick={() => reload((v) => v + 1)}>
              再试
            </button>
          </div>
        )}
      </div>
      {scene && (
        <div className={css.footer} inert={pending || updating}>
          <div className={css.actions}>
            {motion === null ? (
              <>
                <span>{building?.improvement || scene.state}</span>
                {scene.choices.map((c) => (
                  <button
                    key={c.label}
                    data-choice={c.subject}
                    disabled={locked}
                    onClick={() =>
                      choose(c.text, scene.actors.some((a) => a.name === c.subject) ? c.subject : null)
                    }
                  >
                    {c.label}
                  </button>
                ))}
                {businessLabel(scene, order) && (
                  <button
                    className={css.seal}
                    disabled={locked}
                    onClick={() => {
                      setDesk(!desk);
                      show("");
                    }}
                  >
                    {businessLabel(scene, order)}
                  </button>
                )}
                {scene.commands.map((c) => (
                  <button
                    key={c.id}
                    className={css.seal}
                    disabled={locked}
                    onClick={() => (c.id === "motion" ? setMotion("") : void command(c.id, c.note))}
                  >
                    {c.label}
                  </button>
                ))}
              </>
            ) : (
              <>
                <input
                  aria-label="堂上提案"
                  autoFocus
                  maxLength={120}
                  value={motion}
                  onChange={(e) => setMotion(e.target.value)}
                />
                <button disabled={locked || !motion.trim()} onClick={() => void command("motion", motion)}>
                  呈议
                </button>
                <button disabled={locked} onClick={() => setMotion(null)}>
                  收起
                </button>
              </>
            )}
          </div>
          {(detail || (!desk && message)) && (
            <div className={css.detail} role="status">
              {detail || message}
            </div>
          )}
          <ScenePlayBar
            placeholder="此刻想做什么？"
            key={room}
            variant="stage"
            tone="dark"
            sessionId={sessionId}
            scopedScene
            sceneLabel={scene.base + " · " + scene.room}
            sceneTime={scene.period}
            sceneHint={scene.intro}
            backdropImage={background}
            talkTarget={talk}
            onTalkTargetChange={setTalk}
            defaultDraft={draft}
            onDraftChange={setDraft}
            onBusyChange={setWriting}
            onTurnDone={() => {
              setUpdating(true);
              void refresh()
                .catch(() => setError("堂中传信中断"))
                .finally(() => reload((v) => v + 1));
            }}
          />
        </div>
      )}
    </div>
  );
  return createPortal(
    <>
      {scenePanel}
      {sheet && saga && (
        <CharacterSheetPanel
          open
          initialName={sheet.name}
          sessionId={sessionId}
          sagaId={saga}
          items={[]}
          isPlayerView
          fallbackSheet={sheet}
          onClose={() => {
            setSheet(undefined);
            void refresh().catch(() => setError("名册未能读回"));
          }}
        />
      )}
    </>,
    document.body,
  );
}
