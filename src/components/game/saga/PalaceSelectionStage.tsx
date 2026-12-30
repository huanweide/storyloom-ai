"use client";
import { formatCalendarDay } from "@/core/game/world-clock";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { publicVisit } from "@/core/game/night-story-server";
import type { SelectionTrack } from "@/core/game/palace-selection";
import "./PalaceSelectionStage.css";

type StageMode = "guard" | "eunuch" | "barracks";
type Props = {
  x: ReturnType<typeof publicVisit>;
  initialMode?: StageMode;
  busy: boolean;
  error?: string;
  onClose: () => void;
  act: (op: string, body?: Record<string, unknown>) => Promise<boolean>;
};

function SealFace({ name, sleeping }: { name: string; sleeping?: boolean }) {
  return (
    <span className={`ps-face${sleeping ? " sleeping" : ""}`}>
      <i>{name.slice(0, 1)}</i>
    </span>
  );
}

const STATUS_LABEL: Record<string, string> = {
  admitted: "录取",
  waitlist: "候补",
  rejected: "落选",
};

export function PalaceSelectionStage({ x, initialMode = "guard", busy, error, onClose, act }: Props) {
  const [mode, setMode] = useState<StageMode>(initialMode);
  const [focus, setFocus] = useState("");
  const [draft, setDraft] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const p = x.palace;
  if (!p || typeof document === "undefined") return null;
  const s = p.service;
  const job = x.v.palace.service;
  const isBarracks = mode === "barracks";
  const track: SelectionTrack = mode === "eunuch" ? "eunuch" : "guard";
  const sch = s.schedules[track];
  const sel = job.selection && job.selection.track === track && job.selection.day === x.clock.day ? job.selection : null;
  const examinerName = track === "guard" ? s.officer || "沈执衡" : s.clerk || "崔奉";
  const examinerRole = track === "guard" ? "主考将领" : "掌事主考";

  const bg = isBarracks
    ? "/weaver/ward/night/guest.webp"
    : track === "guard"
      ? "/weaver/palace/training-ground.jpg"
      : "/weaver/palace/inner-selection.jpg";

  const heading = isBarracks ? "侍卫营房" : track === "guard" ? "练武场" : "内廷选拔场";
  const badgeText = isBarracks
    ? `夜间就寝 · ${x.sleeping.length} 人熟睡`
    : sel?.status === "done"
      ? `${sch.size} 进 ${sch.quota} · 已发榜`
      : sch.open
        ? `${sch.size} 进 ${sch.quota} · 开考中`
        : `${formatCalendarDay(sch.nextDay)} 开选`;

  const sleepers = isBarracks ? x.sleeping.slice(0, 4) : [];
  const guardOnWatch = isBarracks ? p.awake[0] || s.officer || "沈执衡" : "";

  const candidates = !isBarracks && sel ? sel.candidates : [];
  const results = !isBarracks && sel?.status === "done" ? sel.results : [];
  const resultOf = (name: string) => results.find((r) => r.name === name);

  const selectedCandidate = candidates.find((c) => c.name === focus);
  const selectedSleeper = sleepers.find((n) => n === focus);

  const speakerName = isBarracks
    ? selectedSleeper || guardOnWatch
    : selectedCandidate?.name || examinerName;
  const speakerMeta = isBarracks
    ? selectedSleeper
      ? "侍卫 · 熟睡"
      : "值守 · 清醒"
    : selectedCandidate
      ? `${selectedCandidate.isPlayer ? "本人" : "同批候选"} · ${selectedCandidate.age}岁`
      : `${examinerRole} · ${formatCalendarDay(x.clock.day)}`;

  const voiceText = isBarracks
    ? selectedSleeper
      ? `${selectedSleeper}卸下盔甲，枕着佩刀在木床上熟睡，呼吸均匀。`
      : `檐下油灯昏黄，${guardOnWatch}按刀立在门边值守，营房内其余侍卫皆已歇下。`
    : selectedCandidate
      ? resultOf(selectedCandidate.name)
        ? `【${STATUS_LABEL[resultOf(selectedCandidate.name)!.status]}】${resultOf(selectedCandidate.name)!.comment}`
        : `${selectedCandidate.background} · ${selectedCandidate.trait}`
      : sel?.status === "done"
        ? `【发榜】${sel.summary}`
        : sel
          ? `本批 ${sel.candidates.length} 人已齐，择优录取 ${sel.quota} 人。请依次展露本事或作答。`
          : sch.open
            ? `${sch.venueName}已鸣鼓开选，点名凑齐同批 ${sch.size} 人后统一考核。`
            : `今日未开选，下期将于 ${formatCalendarDay(sch.nextDay)} 白日开选。`;

  async function run(op: string, body: Record<string, unknown> = {}) {
    setFailed(false);
    const ok = await act(op, body);
    if (!ok) setFailed(true);
    else if (op === "palaceSelection") setDraft("");
  }

  return createPortal(
    <div
      className="ps-backdrop"
      style={{ backgroundImage: `url("${bg}")` }}
      role="dialog"
      aria-modal="true"
      aria-label={heading}
    >
      <header className="ps-head">
        <div className="ps-title-row">
          <h1>{heading}</h1>
          <span className={`ps-pill${isBarracks ? " night" : sel?.status === "done" ? " done" : ""}`}>{badgeText}</span>
        </div>
        <nav className="ps-index" aria-label="皇城场景切换">
          <button type="button" aria-pressed={mode === "guard"} onClick={() => { setMode("guard"); setFocus(""); }}>
            侍卫选拔
          </button>
          <button type="button" aria-pressed={mode === "eunuch"} onClick={() => { setMode("eunuch"); setFocus(""); }}>
            内廷选拔
          </button>
          <button type="button" aria-pressed={mode === "barracks"} onClick={() => { setMode("barracks"); setFocus(""); }}>
            侍卫营房
          </button>
          <button type="button" className="ps-close" onClick={onClose}>
            返回
          </button>
        </nav>
      </header>

      <div className="ps-floor" aria-label="在场席位">
        {isBarracks ? (
          <>
            <button
              type="button"
              className="ps-seat"
              data-slot="examiner"
              aria-pressed={!selectedSleeper}
              data-active={!selectedSleeper}
              onClick={() => setFocus("")}
            >
              <span className="ps-face">
                <i>{guardOnWatch.slice(0, 1)}</i>
                <em className="ps-badge awake">值守</em>
              </span>
              <b>{guardOnWatch}</b>
              <small>守门 · 清醒</small>
            </button>
            {sleepers.map((name, i) => (
              <button
                key={name}
                type="button"
                className="ps-seat"
                data-slot={`sleep${i}`}
                aria-pressed={focus === name}
                data-active={focus === name}
                onClick={() => setFocus(name)}
              >
                <span className="ps-face sleeping">
                  <i>{name.slice(0, 1)}</i>
                  <em className="ps-badge sleep">熟睡</em>
                </span>
                <b>{name}</b>
                <small>营房 · 卸甲</small>
              </button>
            ))}
          </>
        ) : (
          <>
            <button
              type="button"
              className="ps-seat"
              data-slot="examiner"
              aria-pressed={!focus}
              data-active={!focus}
              onClick={() => setFocus("")}
            >
              <SealFace name={examinerName} />
              <b>{examinerName}</b>
              <small>{examinerRole} · 主审</small>
            </button>
            {candidates.map((c, i) => {
              const res = resultOf(c.name);
              return (
                <button
                  key={c.name}
                  type="button"
                  className="ps-seat"
                  data-slot={`c${i}`}
                  aria-pressed={focus === c.name}
                  data-active={focus === c.name}
                  onClick={() => setFocus(c.name)}
                >
                  <span className="ps-face">
                    <i>{c.name.slice(0, 1)}</i>
                    {res ? (
                      <em className={`ps-badge ${res.status}`}>{STATUS_LABEL[res.status]}</em>
                    ) : c.isPlayer ? (
                      <em className="ps-badge awake">本人</em>
                    ) : null}
                  </span>
                  <b>{c.name}</b>
                  <small>{res ? STATUS_LABEL[res.status] : c.trait.slice(0, 10)} · {c.age}岁</small>
                </button>
              );
            })}
          </>
        )}
      </div>

      <div className="ps-script">
        <div className="ps-paper">
          <div className="ps-voice" aria-live="polite">
            <strong>{speakerName}</strong>
            <small>{speakerMeta}</small>
            <p>{voiceText}</p>
          </div>
          <div className="ps-tools">
            {!isBarracks && !sel && (
              <button
                type="button"
                className="ps-red"
                disabled={busy || !sch.open}
                onClick={() => void run("palaceSelectBatch", { track })}
              >
                点名
              </button>
            )}
            {!isBarracks && sel && (
              <button type="button" onClick={() => setFocus("")}>
                看主考
              </button>
            )}
            <button type="button" onClick={() => { setMode(isBarracks ? "guard" : "barracks"); setFocus(""); }}>
              {isBarracks ? "去练武场" : "看营房"}
            </button>
            <button type="button" onClick={onClose}>
              收起
            </button>
          </div>
          {!isBarracks && sel?.status === "open" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!draft.trim() || busy) return;
                void run("palaceSelection", { track, text: draft });
              }}
            >
              <input
                aria-label="集体考核表现"
                value={draft}
                maxLength={400}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={track === "guard" ? "写下演武表现或守关应对……" : "写下进宫当差的说辞……"}
              />
              <button type="submit" className="ps-red" disabled={busy || !draft.trim() || !sch.open}>
                开考
              </button>
            </form>
          )}
          {failed && <div className="ps-err" role="alert">{error || "未办成，请重试。"}</div>}
        </div>
        <div className="ps-closeup">
          <i>{speakerName.slice(0, 1)}</i>
          <b>{isBarracks ? (selectedSleeper ? "熟睡" : "值守") : selectedCandidate ? (selectedCandidate.isPlayer ? "本人" : "候选") : "主考"}　{speakerName}</b>
        </div>
      </div>
    </div>,
    document.body,
  );
}
