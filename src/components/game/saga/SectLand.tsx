"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { notifyLedgerChanged, onLedgerChanged } from "@/core/game/ledger-bus";
import type { Emblem } from "@/core/game/sect-state";
import type { OrderView } from "./PlaybookPanel";
import { SectIdentity, Insignia } from "./SectInsignia";
import { SectHouse } from "./SectHouse";
import css from "./SectLand.module.css";

type Nearby = {
  place: string;
  orders: OrderView[];
  canFound: boolean;
  canAsk: boolean;
  factions: { name: string }[];
};
type Props = { sessionId: string; place?: string; round?: number; town?: boolean; disabled?: boolean };
export async function contact(sessionId: string, body: Record<string, unknown>) {
  const r = await fetch("/api/game/world/faction", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, sessionId }),
  });
  const response = await r.json();
  if (!r.ok || !response.ok) throw Error(response.error || "此处暂无法办理");
  return response;
}
export function SectLand({ sessionId, place, round, town, disabled }: Props) {
  const [data, setData] = useState<Nearby>();
  const [open, setOpen] = useState("");
  const [err, setError] = useState("");
  const seq = useRef(0);
  const load = useCallback(async () => {
    const current = ++seq.current;
    try {
      const r = await fetch("/api/game/world/faction?sessionId=" + encodeURIComponent(sessionId), {
        cache: "no-store",
      });
      const response = await r.json();
      if (current !== seq.current) return;
      if (!r.ok || !response.ok) throw Error(response.error);
      setData(response);
      setError("");
    } catch {
      if (current === seq.current) setError("未能读回此地");
    }
  }, [sessionId]);
  useEffect(() => {
    void load();
    return onLedgerChanged(({ source }) => {
      if (source === "place" || source === "world") void load();
    });
  }, [load, round, place]);
  if (err) return <button onClick={() => void load()}>重读此地</button>;
  if (!data || !data.place || (!town && data.place !== place)) return null;
  const order = data.orders.find((o) => o.name === open && o.society?.here);
  if (town) {
    if (!data.canAsk || !data.factions.length) return null;
    return (
      <>
        <button disabled={disabled} onClick={() => setOpen("打听")}>
          打听门派
        </button>
        {open && (
          <LocalTable sessionId={sessionId} data={data} town close={() => setOpen("")} done={load} />
        )}
      </>
    );
  }
  return (
    <>
      {data.orders
        .filter((o) => o.society?.here)
        .map((o) => (
          <button
            className={css.entry}
            disabled={disabled}
            key={o.name}
            onClick={() => {
              setOpen(o.name);
            }}
          >
            <Insignia size={26} emblem={o.society!.emblem} /> {o.name} ·{" "}
            {o.society!.fighting ? "回战阵" : "山门"}
          </button>
        ))}
      {data.canFound && (
        <button disabled={disabled} className={css.entry} onClick={() => setOpen("#plot")}>
          踏勘空地
        </button>
      )}
      {open === "#plot" && data.canFound && (
        <LocalTable
          data={data}
          sessionId={sessionId}
          close={() => setOpen("")}
          done={async (name) => {
            await load();
            setOpen(name || "");
          }}
        />
      )}
      {order && (
        <SectHouse
          send={(body) => contact(sessionId, { ...body, name: order.name })}
          key={order.name}
          sessionId={sessionId}
          order={order}
          close={() => setOpen("")}
          refresh={load}
        />
      )}
    </>
  );
}

function LocalTable({
  data,
  town,
  sessionId,
  close,
  done,
}: {
  data: Nearby;
  town?: boolean;
  sessionId: string;
  close: () => void;
  done: (name?: string) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [emblem, setEmblem] = useState<Emblem>({ mark: "", tone: "朱", shape: "方" });
  const [idea, setIdea] = useState("");
  const [invite, setInvite] = useState("");
  const [rules, setRules] = useState("");
  const [sign, setSign] = useState(true);
  const [name, choose] = useState(data.factions[0]?.name || "");
  const [status, show] = useState("");
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    function exit(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (!busy) close();
      }
    }
    window.addEventListener("keydown", exit, true);
    return () => window.removeEventListener("keydown", exit, true);
  }, [busy, close]);
  async function submit() {
    if (busy) return;
    setBusy(true);
    show("");
    try {
      const j = await contact(
        sessionId,
        town
          ? { name, action: "scout" }
          : {
              action: "organize",
              place: data.place,
              name: idea.trim() || title.trim(),
              title: title.trim(),
              rules: rules.trim(),
              emblem,
              sign,
              invite: sign ? invite : "",
            },
      );
      if (town) show(j.facts?.map((x: { text: string }) => x.text).join("。") || j.reason || "未得消息");
      await done(j.name);
      notifyLedgerChanged("place");
    } catch (e) {
      show((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return createPortal(
    <div
      className={town ? css.inn : css.ground}
      role="dialog"
      aria-modal="true"
      aria-label={town ? "打听门派" : "立门之地"}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {!town && <img className={css.land} alt="" src="/dungeon-scenes/sect.webp" />}
      {!town && !writing ? (
        <div className={css.stone}>
          <h2>{data.place}</h2>
          <button onClick={() => setWriting(true)}>立新门</button>
          <button onClick={close}>离开</button>
        </div>
      ) : (
        <section className={css.desk}>
          <header>
            <strong>{town ? "打听门派" : data.place + " · 立门书"}</strong>
            <button disabled={busy} onClick={close}>
              离开
            </button>
          </header>
          {town ? (
            <select
              aria-label="打听哪派"
              value={name}
              onChange={(e) => {
                choose(e.target.value);
                show("");
              }}
            >
              {data.factions.map((f) => (
                <option key={f.name}>{f.name}</option>
              ))}
            </select>
          ) : (
            <>
              <SectIdentity title={title} setTitle={setTitle} value={emblem} change={setEmblem} />
              <textarea
                aria-label="新门构想"
                placeholder="理念、行事"
                maxLength={320}
                value={idea}
                onChange={(e) => setIdea(e.target.value)}
              />
              <input
                aria-label="门规"
                placeholder="门规"
                maxLength={80}
                value={rules}
                onChange={(e) => setRules(e.target.value)}
              />
              <label>
                <input type="checkbox" checked={sign} onChange={(e) => setSign(e.target.checked)} />{" "}
                亲自联署
              </label>
              {sign && (
                <input
                  aria-label="邀同道"
                  placeholder="邀同道"
                  value={invite}
                  onChange={(e) => setInvite(e.target.value)}
                  maxLength={180}
                />
              )}
            </>
          )}
          {status && <p role="status">{status}</p>}
          <button
            disabled={busy || (!town && (!rules.trim() || (!title.trim() && !idea.trim())))}
            onClick={() => void submit()}
          >
            {busy ? "稍候" : town ? "打听" : "创立"}
          </button>
        </section>
      )}
    </div>,
    document.body,
  );
}
