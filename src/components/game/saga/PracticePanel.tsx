"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import { word, type PowerPanel } from "@/core/game/power-panel";
import { ArtPlate } from "./ArtPlate";
import { artIdentity } from "@/core/game/art-identity";
import { readSignature,signatureForms } from "@/core/game/battle-signature";
import { artRows } from "@/core/game/study-loadout";
import { CardStudy } from "./StudyPanel";
import styles from "./CardPractice.module.css";
type Props = { sheet: any; sagaId?: string | null; sessionId?: string | null; compact?: boolean; passive?: boolean };
export function PracticePanel({ sheet, sagaId, sessionId, compact, passive = false }: Props) {
  const name = sheet.name as string;
  const [panel, setPanel] = useState<PowerPanel | null>(sheet.powerPanel || null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [duty, setDuty] = useState("");
  const seq = useRef(0);
  const read = useCallback(
    async (force = false) => {
      if (!sagaId || !name) return;
      const req = ++seq.current;
      setBusy(true);
      setError("");
      try {
        const res = await fetch("/api/game/saga/" + encodeURIComponent(sagaId) + "/characters/power", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, sessionId, force }),
        });
        const body = await res.json();
        if (req !== seq.current) return;
        if (!res.ok) throw Error();
        if (body.panel) {
          setPanel(body.panel);
          if (passive && force) notifyLedgerChanged("card", name);
        }
        setDuty(word(body.duty));
        if (body.failed) setError("推演未完成，原有记录已保留。");
      } catch {
        if (req === seq.current) setError("暂未读到这份档案。");
      } finally {
        if (req === seq.current) setBusy(false);
      }
    },
    [name, sagaId, sessionId, passive],
  );
  useEffect(() => {
    setPanel(sheet.powerPanel || null);
    setDuty("");
    if (!passive) void read();
    return () => {
      seq.current++;
    };
  }, [read, sheet.powerPanel, passive]);
  const p = panel;
  const own=!!sheet.isPlayer;
  const technique=own?readSignature(sheet.ultimate?.signature,sheet.ultimate?.art):undefined;
  const hasBench=!!(passive && !compact && own && !sheet.dead && sessionId && sagaId);
  const known=!compact && !hasBench && !p?.arts?.length ? artRows(sheet) : [];
  const title = [p?.title || sheet.title || sheet.role, p?.realm || sheet.realm]
    .map((v) => word(v, 40))
    .filter(Boolean)
    .join(" · ");
  const line = (...items: unknown[]) => items.filter(Boolean).join(" · ");
  return (
    <>
    {passive && !compact && sheet.isPlayer && !sheet.dead && sessionId && sagaId &&
      <CardStudy key={sessionId + name} sheet={sheet} sessionId={sessionId} sagaId={sagaId} />}
    <section className={styles.practice + " " + styles.power} aria-label="本事与成长" aria-busy={busy}>
      <header>
        <strong>{title || "本事"}</strong>
        {!compact && sagaId && !sheet.dead && (
          <button title={passive ? "调用模型，根据经历更新本事" : undefined} disabled={busy} onClick={() => void read(true)} type="button">
            {busy ? "正在推演…" : "推演成长"}
          </button>
        )}
      </header>
      {duty && <p>同行 · {duty}</p>}
      {!compact && !hasBench && technique && <article className={styles.calling}>
        <ArtPlate className={styles.plate} name={technique.art} signature={technique}/>
        <div><b>{technique.title}</b>　{technique.form}<p>{signatureForms[technique.form]}</p><small>{technique.art}</small></div>
      </article>}
      {known.map(t=><article key={t.name} className={styles.calling}>
        <ArtPlate className={styles.plate} name={t.label}/><div><b>{t.label}</b><small>{artIdentity(t.name).use}</small></div>
      </article>)}
      {p && (
        <>
          {p.styleTags.length > 0 && (
            <div className={styles.tags}>
              {p.styleTags.map((t) => (
                <span key={t}>{t}</span>
              ))}
            </div>
          )}
          {p.overview && <p>{p.overview}</p>}
          {p.currentState && (
            <p>
              <b>此刻</b>　{p.currentState}
            </p>
          )}
          {!compact && (
            <>
              {p.traits.length > 0 && <h4>特质</h4>}
              {p.traits.map((t) => (
                <article key={t.name}>
                  <b>{line(t.name, t.level)}</b>
                  <p>{t.desc}</p>
                </article>
              ))}
              {p.arts.length > 0 && <h4>拿手本事</h4>}
              {p.arts.map((t) => (
                <article key={t.name} className={styles.calling}>
                  <ArtPlate className={styles.plate} name={t.name}/>
                  <div><b>{t.name}</b>　{line(artIdentity(t.name).use,t.grade,t.mastery)}
                  <p>{t.desc}</p>
                  {t.source && <small>来处 · {t.source}</small>}</div>
                </article>
              ))}
              {own && !technique && p.ultimate && (
                <article className={styles.calling}>
                  <ArtPlate className={styles.plate} name={p.ultimate.name}/>
                  <div><h4>绝技 · {p.ultimate.name}</h4>
                  <p>{line(p.ultimate.desc, p.ultimate.effect)}</p>
                  {p.ultimate.trigger && <p>时机 · {p.ultimate.trigger}</p>}
                  {p.ultimate.cost && <p>代价 · {p.ultimate.cost}</p>}</div>
                </article>
              )}
              {!!p.equipment.length && <p>{passive ? "上次推演所见" : "随身"} · {p.equipment.join("、")}</p>}
              <h4>成长动向 · {p.growth.trend}</h4>
              <p>{line(p.growth.nextHint, p.growth.pendingUpgrade)}</p>
              {p.unknowns.map((t) => (
                <small key={t}>未看透　{t}</small>
              ))}
              {!!p.history.length && <h4>最近变化</h4>}
              {p.history
                .slice()
                .reverse()
                .map((h, i) => (
                  <p key={i}>
                    {h.event}　<small>{h.change}</small>
                  </p>
                ))}
            </>
          )}
        </>
      )}
      {!p && <p>{busy ? "整理中…" : "尚未显露"}</p>}
      {error && <small role="status">{error}</small>}
    </section>
    </>
  );
}
