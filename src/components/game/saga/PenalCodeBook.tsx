"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  PENAL_VOLUMES,
  PENAL_CODE,
  searchPenalCode,
  type PenalVolumeId,
} from "@/core/game/penal-code";
import "./PenalCodeBook.css";

export function PenalCodeBook({
  open,
  activeArticleId,
  onClose,
}: {
  open: boolean;
  activeArticleId?: string;
  onClose: () => void;
}) {
  const [volume, setVolume] = useState<PenalVolumeId | "all">("all");
  const [query, setQuery] = useState("");

  const articles = useMemo(
    () => searchPenalCode(query, volume === "all" ? undefined : volume),
    [query, volume],
  );

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="pcode-mask" data-testid="penal-code-mask" onClick={onClose}>
      <section
        className="pcode-modal"
        role="dialog"
        aria-modal="true"
        aria-label="罪名书"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="pcode-head">
          <div className="pcode-title">
            <h2>罪名书</h2>
            <span className="pcode-count" data-testid="penal-code-count">
              {articles.length} / {PENAL_CODE.length} 条
            </span>
          </div>
          <div className="pcode-controls">
            <input
              type="search"
              className="pcode-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="检索罪名 / 条文"
              aria-label="检索罪名书"
              data-testid="penal-code-search"
            />
            <button type="button" className="pcode-close" onClick={onClose}>
              收起
            </button>
          </div>
        </header>

        <nav className="pcode-vols" aria-label="罪名书分卷">
          <button
            type="button"
            className="pcode-vol-btn"
            aria-pressed={volume === "all"}
            onClick={() => setVolume("all")}
          >
            全典
          </button>
          {PENAL_VOLUMES.map((v) => (
            <button
              key={v.id}
              type="button"
              className="pcode-vol-btn"
              aria-pressed={volume === v.id}
              onClick={() => setVolume(v.id)}
              data-testid={`pcode-vol-${v.id}`}
            >
              {v.shortTitle}
            </button>
          ))}
        </nav>

        <div className="pcode-body" data-testid="penal-code-list">
          {articles.length === 0 ? (
            <p className="pcode-empty">无匹配条文</p>
          ) : (
            articles.map((a) => {
              const isCurrent = activeArticleId === a.id;
              return (
                <article
                  key={a.id}
                  className={`pcode-card${isCurrent ? " is-current" : ""}`}
                  data-testid={`pcode-art-${a.id}`}
                >
                  <div className="pcode-card-top">
                    <b>{a.name}</b>
                    <div className="pcode-tags">
                      {isCurrent && <span className="pcode-tag is-now">本案</span>}
                      {a.vague && <span className="pcode-tag is-vague">口袋</span>}
                      {a.capital && <span className="pcode-tag is-capital">死罪</span>}
                    </div>
                  </div>
                  <p className="pcode-clause">{a.clause}</p>
                  <div className="pcode-foot">
                    <span>{a.volumeName}</span>
                    <span>{a.penaltyRange}</span>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>
    </div>,
    document.body,
  );
}
