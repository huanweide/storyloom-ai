"use client";
import { useEffect, useRef, useState } from "react";
import { askAboutItem } from "@/core/game/card-loadout";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import type { FieldView } from "@/core/game/field-story";
import s from "./FieldVisitors.module.css";

type Guest = FieldView["actorList"][number];
type Visit = { visitors?: Guest[]; region: string; rev: number; spoken?: string; error?: string };
export function FieldVisitors({ sessionId, counter }: { sessionId: string; counter: "cloth" | "sword" }) {
  const [list, set] = useState<Visit>();
  const [selected, select] = useState("");
  const [text, edit] = useState("");
  const [busy, freeze] = useState(false);
  const [error, report] = useState("");
  const pending = useRef<AbortController | null>(null);
  const guest = list?.visitors?.find((x) => x.actorId === selected);
  const input = useRef<HTMLInputElement>(null);
  async function load(person?: Guest) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    freeze(true);
    report("");
    try {
      const res = await fetch("/api/game/world/encounter", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          counter,
          op: person ? "say" : "read",
          rev: list?.rev ?? 0,
          region: list?.region,
          ...(person ? { actorId: person.actorId, target: person.key, text: text.trim() } : {}),
        }),
      });
      const data: Visit = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok) throw Error(data.error || "未能听清");
      set(data);
      if (person) {
        edit("");
        notifyLedgerChanged("world");
      }
    } catch (e) {
      if (!controller.signal.aborted) report(e instanceof Error ? e.message : "未能听清");
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        freeze(false);
      }
    }
  }
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => {
      clearTimeout(timer);
      pending.current?.abort();
      pending.current = null;
    };
  }, [sessionId, counter]);
  if (!list?.visitors?.length && !list?.spoken && !error) return null;
  return (
    <div className={s.list}>
      {list?.visitors?.map((p) => (
        <div key={p.actorId} className={s.guest}>
          <button
            type="button"
            aria-label={"查看" + p.name + "的角色卡"}
            onClick={() =>
              requestCharacterCard(p.name, {
                encounterView: true,
                actorId: p.actorId,
                name: p.name,
                role: p.role,
                age: p.age,
                portrait: p.portrait,
                gender: p.gender,
                appearance: p.features ?? p.look,
                loadout: p.loadout,
                onAskItem: (name: string) => {
                  select(p.actorId);
                  edit((draft) => askAboutItem(name, selected === p.actorId ? draft : ""));
                  requestAnimationFrame(() => input.current?.focus());
                },
                location: counter === "cloth" ? "制衣坊" : "锻造坊",
              })
            }
          >
            <img width="36" height="40" src={p.portrait} alt="" />
          </button>
          <button
            type="button"
            disabled={busy}
            aria-pressed={p.actorId === selected}
            onClick={() => {
              if (selected !== p.actorId) edit("");
              select(p.actorId);
              requestAnimationFrame(() => input.current?.focus());
            }}
          >
            {p.name}
            <small>{p.role}</small>
          </button>
        </div>
      ))}
      {list?.spoken && <span aria-live="polite">{list.spoken}</span>}
      {guest && (
        <form
          className={s.talk}
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim() && !busy) void load(guest);
          }}
        >
          <input
            aria-label={"对" + guest.name + "说话"}
            value={text}
            ref={input}
            maxLength={500}
            disabled={busy}
            onChange={(e) => edit(e.target.value)}
          />
          <button disabled={!text.trim() || busy}>说话</button>
        </form>
      )}
      {error && (
        <button type="button" onClick={() => void load()}>
          {error} · 重读
        </button>
      )}
    </div>
  );
}
