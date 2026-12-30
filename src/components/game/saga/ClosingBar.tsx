"use client";

import { useState } from "react";
import type { publicVisit } from "@/core/game/night-story-server";
import {
  normalizeClosingLog,
  normalizeTownJobs,
  resolveClosingHost,
} from "@/core/game/closing-types";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { ageMark } from "./role-age";

type Visit = ReturnType<typeof publicVisit>;

export interface ClosingBarProps {
  x: Visit;
  act: (op: string, args?: Record<string, unknown>) => void;
  busy: boolean;
  avatars?: Record<string, string>;
  onInteract?: (name: string) => void;
  onFreePlay?: (draft: string, target?: string) => void;
  hideLeave?: boolean;
}

export function ClosingBar({
  x,
  act,
  busy,
  avatars,
  onInteract,
  onFreePlay,
  hideLeave = false,
}: ClosingBarProps) {
  const { v, entry: e } = x;
  const [negOpen, setNegOpen] = useState(false);
  const [negText, setNegText] = useState("");
  const [failedPortrait, setFailedPortrait] = useState("");

  const closingStayRaw = (
    v as {
      closingStay?: {
        venue?: string;
        day?: number;
        period?: number;
        host?: string;
        reply?: string;
        dealTerms?: string;
      };
    }
  ).closingStay;
  const stayedTonight = Boolean(
    closingStayRaw &&
      closingStayRaw.venue === v.venue &&
      closingStayRaw.day === x.clock.day &&
      closingStayRaw.period === x.clock.period,
  );

  // 严格校验：只有「真实在场 + 真实存在角色卡」的人才能出面赶人，绝不虚空编造掌柜/九娘
  const cardNames = Array.from(
    new Set([
      ...(x.city?.rows || []).map((c) => c.name),
      ...(x.residents || []).map((r) => r.name),
      ...Object.keys(avatars || {}),
    ]),
  ).filter(Boolean);
  const resolved = resolveClosingHost({
    venue: v.venue,
    room: v.room,
    presentPeople: x.people,
    cardNames,
    occupants: e.occupants,
    guestName: e.guest?.name,
  });

  const logs = normalizeClosingLog((v as { closingLog?: unknown }).closingLog)
    .filter((entry) => entry.venue === v.venue || (resolved.host && entry.host === resolved.host))
    .slice(-3);
  const jobs = normalizeTownJobs((v as { jobs?: unknown }).jobs).filter(
    (j) => j.venue === v.venue,
  );
  const latestJob = jobs.at(-1);

  // 无人应门（确实没有任何真实在场角色卡）时，绝不虚空演对话
  if (!resolved.present) {
    return (
      <div className="nv-closing-bar is-empty" role="region" aria-label="打烊状态">
        <p className="nv-closing-say">门已落闩，此处暂无人应门。</p>
        {latestJob && (
          <div className="nv-closing-job">
            在册：{latestJob.role}（{latestJob.sharePct}%
            {latestJob.indenture ? "·死契" : "·活契"}）
          </div>
        )}
        <div className="nv-inline">
          {!hideLeave && (
            <button
              type="button"
              data-night="closing-leave"
              disabled={busy}
              onClick={() => act("enter", { venue: "market", room: "" })}
            >
              起身离开
            </button>
          )}
          <button
            type="button"
            data-night="observe"
            disabled={busy}
            onClick={() => act("observe")}
          >
            留意周围
          </button>
        </div>
      </div>
    );
  }

  const host = resolved.host;
  const cityRow = x.city?.rows?.find((c) => c.name === host);
  const resident = x.residents?.find((c) => c.name === host);
  const portrait = avatars?.[host] || cityRow?.portrait || resident?.portrait || "";
  const age = x.watch?.ages?.[host] ?? resident?.age;
  const role = resident?.role || cityRow?.role || "值守";

  const sendNegotiate = (mode: "negotiate" | "linger") => {
    if (busy) return;
    const text =
      negText.trim() ||
      (mode === "linger"
        ? "我赖在这儿不走了，哪怕打地铺打杂也行，求你别赶我。"
        : "");
    if (!text) return;
    act("closing_negotiate", { text, mode, acceptCost: true });
    setNegText("");
  };

  const openFreePlay = () => {
    if (!onFreePlay) return;
    const recent = logs.at(-1);
    const lead = recent
      ? `刚在${x.place}与${host}谈过：「${recent.playerWords}」，对方回：「${recent.reply}」。`
      : `此刻${x.place}已打烊，${host}正请我离开。`;
    onFreePlay(`${lead}我接着留在现场和${host}当面周旋：`, host);
  };

  return (
    <div className="nv-closing-bar" role="region" aria-label="打烊商量">
      <div className="nv-closing-head">
        <div className="nv-guest-wrap">
          <button
            type="button"
            className="nv-guest"
            data-guest={host}
            onClick={() =>
              requestCharacterCard(host, {
                ...resident,
                name: host,
                age,
                role,
                portrait,
                profile: resident?.bio,
              })
            }
          >
            {portrait && failedPortrait !== portrait ? (
              <img src={portrait} alt="" onError={() => setFailedPortrait(portrait)} />
            ) : (
              <i aria-hidden="true">{host.slice(0, 1)}</i>
            )}
            <span>
              <b>{host}</b>　{ageMark(age)}
              <small>
                {role} · {stayedTonight ? "已准暂留" : "在场 · 打烊请离"}
              </small>
            </span>
          </button>
          <span className="nv-guest-ops">
            {onFreePlay && (
              <button type="button" disabled={busy} onClick={openFreePlay}>
                自由推演
              </button>
            )}
            {onInteract && (
              <button
                type="button"
                className="is-main"
                disabled={busy}
                onClick={() => onInteract(host)}
              >
                交互
              </button>
            )}
          </span>
        </div>
        {latestJob && (
          <div className="nv-closing-job">
            在册：{latestJob.role}（{latestJob.sharePct}%
            {latestJob.indenture ? "·死契" : "·活契"}）
          </div>
        )}
      </div>

      {stayedTonight ? (
        <div className="nv-closing-ok">
          <b>{host}已应允你今夜暂留</b>
          {closingStayRaw?.dealTerms && <small>约定：{closingStayRaw.dealTerms}</small>}
          {closingStayRaw?.reply && <small>「{closingStayRaw.reply}」</small>}
        </div>
      ) : logs.length === 0 ? (
        <p className="nv-closing-say">
          <b>{host}</b>：「夜深打烊了，客官请回吧。」
        </p>
      ) : null}

      {logs.length > 0 && (
        <ul className="nv-closing-log" aria-label="赶人对话记录">
          {logs.map((entry, idx) => (
            <li key={`${entry.day}-${entry.period}-${idx}`}>
              <p className="is-me">
                <b>{entry.player}</b>：{entry.playerWords}
              </p>
              <p className="is-host">
                <b>{entry.host}</b>：「{entry.reply}」
                {entry.dealTerms && <em> · {entry.dealTerms}</em>}
              </p>
            </li>
          ))}
        </ul>
      )}

      <div className="nv-inline">
        {!hideLeave && (
          <button
            type="button"
            data-night="closing-leave"
            disabled={busy}
            onClick={() => act("enter", { venue: "market", room: "" })}
          >
            起身离开
          </button>
        )}
        <button
          type="button"
          className="nv-btn-primary"
          data-night="closing-open"
          disabled={busy}
          aria-expanded={negOpen}
          onClick={() => setNegOpen((o) => !o)}
        >
          {stayedTonight ? "继续商量" : "商量留店"}
        </button>
        <button
          type="button"
          data-night="closing-linger"
          disabled={busy}
          onClick={() => sendNegotiate("linger")}
        >
          赖着不走
        </button>
      </div>

      {negOpen && (
        <form
          className="nv-closing-form"
          onSubmit={(ev) => {
            ev.preventDefault();
            sendNegotiate("negotiate");
          }}
        >
          <input
            value={negText}
            maxLength={400}
            disabled={busy}
            aria-label="商量留宿的话"
            placeholder="求职、开价、卖身、分成或留宿理由…"
            onChange={(ev) => setNegText(ev.target.value)}
          />
          <button
            type="submit"
            className="nv-btn-primary"
            disabled={busy || !negText.trim()}
          >
            递话
          </button>
        </form>
      )}
    </div>
  );
}
