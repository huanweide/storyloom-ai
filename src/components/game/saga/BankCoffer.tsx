"use client";
/**
 * BankCoffer —— 栖云酒楼 · 一楼柜房（原「钱庄」并进来的一屏面板）
 *
 * 约定（见策划页「前端守则」）：
 *  - 没有任何 dialog / drawer / 二级页面：想存想取，点一下就在本屏右列长出一条金额条，原地办完。
 *  - 所有金额都由服务端重算；这里只管交互与预览。
 *  - 右栏「此处可做」照常显示（逐柜查封、查票根等）。
 */
import { formatCalendarDay, formatDurationDays } from "@/core/game/world-clock";
import { useEffect, useRef, useState } from "react";
import type { publicVisit } from "@/core/game/night-story-server";

type Vault = NonNullable<ReturnType<typeof publicVisit>["vault"]>;
type Term = Vault["terms"][number];

type Props = {
  vault: Vault;
  wallet: { amount: number; currency: string };
  time: string;
  busy: boolean;
  act: (op: string, payload?: Record<string, unknown>) => Promise<void> | void;
};

const STEPS = [-10, -5, -1, 1, 5, 10] as const;
/** 厘 → 灵石（两位小数） */
const yuan = (mills: number) => (mills / 1000).toFixed(2);

export function BankCoffer({ vault, wallet, time, busy, act }: Props) {
  const [mode, setMode] = useState<"put" | "take" | null>(null);
  const [amount, setAmount] = useState("");
  const [term, setTerm] = useState<0 | 3 | 7>(0);
  const [askTerm, setAskTerm] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const shut = vault.closed;
  const max = mode === "put" ? wallet.amount : vault.demand;
  const raw = Math.floor(Number(amount));
  const n = Number.isFinite(raw) && raw > 0 ? raw : 0;

  useEffect(() => {
    if (!mode) return;
    const t = setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 30);
    return () => clearTimeout(t);
  }, [mode]);

  // 落了闩 / 过了日，旧金额条收起，免得上次数目带进下一次操作
  useEffect(() => {
    setMode(null);
    setAmount("");
    setTerm(0);
    setAskTerm(null);
  }, [shut, vault.lastDay]);

  const openPut = (days: 0 | 3 | 7) => {
    setAskTerm(null);
    setMode("put");
    setTerm(days);
    setAmount("");
  };
  const openTake = () => {
    setAskTerm(null);
    setMode("take");
    setTerm(0);
    setAmount("");
  };

  const trouble = (() => {
    if (!mode || !amount) return "";
    if (!n) return "只收整块灵石";
    if (n > max)
      return mode === "put"
        ? "钱囊只有 " + wallet.amount + " " + wallet.currency
        : "活期只有 " + vault.demand + " 灵石";
    if (mode === "put" && term && n < vault.minTerm)
      return "定期最少存 " + vault.minTerm + " 灵石";
    if (mode === "put" && term && vault.terms.length >= vault.maxTerms)
      return "在存定期已有 " + vault.maxTerms + " 笔，先取到期的";
    return "";
  })();

  const submit = () => {
    if (!mode || busy || !n || trouble) return;
    if (mode === "put") {
      void act("bankPut", term ? { amount: n, term } : { amount: n });
    } else {
      void act("bankTake", { amount: n });
    }
    setMode(null);
    setAmount("");
    setTerm(0);
  };

  const step = (delta: number) => {
    const next = Math.max(0, Math.min(max, n + delta));
    setAmount(next ? String(next) : "");
  };

  const termDueDay = vault.lastDay + term;
  const termGain = term ? Math.floor(n * vault.termRates[term]) : 0;

  return (
    <div className="bk-stage">
      <section className="bk-panel" data-testid="coffer-panel" aria-label="柜房柜台">
        <header className="bk-head">
          <span className="bk-seal" aria-hidden="true">
            柜
          </span>
          <div className="bk-title">
            <small>栖云酒楼 · 一楼东角</small>
            <h2>柜房</h2>
            <p>高柜嵌着铜钱槽，票根摊在小秤旁；柜台后一扇铁门关着金库。</p>
          </div>
          <div className="bk-vault" title="金库现银：底银＋活期＋在存定期本金">
            <small>金库现银</small>
            <b>约 {vault.vaultCash}</b>
            <span>底银 {vault.base}</span>
          </div>
        </header>

        {shut ? (
          <div className="bk-shut" role="status">
            <b>柜房落闩</b>
            <p>罗掌柜把算盘一合，吹了灯。存取要等白日开门。</p>
            <small>
              {time} · 账上仍挂着：活期 {vault.demand} 灵石
              {vault.terms.length ? " · 定期 " + vault.terms.length + " 张" : ""}
            </small>
          </div>
        ) : (
          <div className="bk-cols">
            <div className="bk-col bk-col-left">
              <div className="bk-demand">
                <span className="bk-tag">活期存票</span>
                <strong aria-live="polite">
                  {vault.demand}
                  <em>灵石</em>
                </strong>
                <p>
                  随存随取 · 每日子时结息 0.5%
                  {vault.crumbs > 0 ? " · 零头 " + yuan(vault.crumbs) + " 灵石已结转" : ""}
                </p>
              </div>
              <dl className="bk-stats">
                <div>
                  <dt>今日可结息</dt>
                  <dd>+{yuan(vault.todayMills)}</dd>
                </div>
                <div>
                  <dt>在存定期</dt>
                  <dd>
                    {vault.terms.length}
                    <small>/{vault.maxTerms}</small>
                  </dd>
                </div>
                <div>
                  <dt>累计已得息</dt>
                  <dd>{vault.earned}</dd>
                </div>
              </dl>

              <div className="bk-terms">
                <h3>
                  定期存单
                  <small>
                    {vault.terms.length ? vault.terms.length + " 张 · 到期自动转活期" : "还没有"}
                  </small>
                </h3>
                {vault.terms.length === 0 ? (
                  <p className="bk-empty">
                    存满 {vault.minTerm} 灵石就能开一张：锁 3 日息 2%，锁 7 日息 5%。未到期支取，只按活期
                    0.5%/日 补息。
                  </p>
                ) : (
                  <ul className="bk-term-list">
                    {vault.terms.map((t: Term) => {
                      const asking = askTerm === t.id;
                      const payout = t.amount + (t.matured ? t.interest : t.early);
                      return (
                        <li key={t.id} className="bk-term" data-asking={asking}>
                          <div className="bk-term-row">
                            <b>
                              {t.amount}
                              <em>灵石</em>
                            </b>
                            <span className="bk-term-tag">
                              {t.days} 日 · 息 {Math.round(t.rate * 100)}%
                            </span>
                            <span className="bk-term-when">
                              {t.matured
                                ? "已到 " + formatCalendarDay(t.dueDay) + "，本息 " + payout
                                : formatCalendarDay(t.dueDay) + " 到期 · 余 " + formatDurationDays(t.daysLeft) + " · 到期息 " + t.interest}
                            </span>
                            {!asking && (
                              <button
                                type="button"
                                className="bk-term-take"
                                disabled={busy}
                                onClick={() => setAskTerm(t.id)}
                              >
                                支取
                              </button>
                            )}
                          </div>
                          {asking && (
                            <div className="bk-term-ask" role="group" aria-label="确认支取定期">
                              <p>
                                {t.matured ? "到期支取：" : "未到期只按活期 0.5%/日 补息："}
                                本金 {t.amount} + {t.matured ? "到期息 " : "活期息 "}
                                {t.matured ? t.interest : t.early} = <b>{payout}</b> 灵石
                              </p>
                              <div className="bk-term-ask-btns">
                                <button
                                  type="button"
                                  className="bk-go"
                                  disabled={busy}
                                  onClick={() => {
                                    void act("bankTake", { id: t.id });
                                    setAskTerm(null);
                                  }}
                                >
                                  确认支取
                                </button>
                                <button type="button" className="bk-cancel" onClick={() => setAskTerm(null)}>
                                  再想想
                                </button>
                              </div>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>

            <div className="bk-col bk-col-right">
              <div className="bk-actions" role="group" aria-label="柜房业务">
                <button
                  type="button"
                  className="bk-main"
                  data-testid="coffer-put"
                  aria-pressed={mode === "put"}
                  disabled={busy}
                  onClick={() => openPut(0)}
                >
                  <b>存入</b>
                  <small>活期随存随取 · 定期 {vault.minTerm} 灵石起</small>
                </button>
                <button
                  type="button"
                  className="bk-main"
                  data-testid="coffer-take"
                  aria-pressed={mode === "take"}
                  disabled={busy || vault.demand < 1}
                  onClick={openTake}
                >
                  <b>取出</b>
                  <small>{vault.demand < 1 ? "活期账上没存灵石" : "活期随时取 · 定期逐张支取"}</small>
                </button>
              </div>

              {mode ? (
                <div
                  className="bk-strip"
                  data-mode={mode}
                  data-bad={trouble ? "true" : undefined}
                  role="group"
                  aria-label={mode === "put" ? "存入金额" : "取出金额"}
                >
                  {mode === "put" && (
                    <div className="bk-pick" role="radiogroup" aria-label="存期">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={term === 0}
                        data-on={term === 0}
                        onClick={() => setTerm(0)}
                      >
                        活期
                        <small>随取 · 0.5%/日</small>
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={term === 3}
                        data-on={term === 3}
                        onClick={() => setTerm(3)}
                      >
                        定期 3 日
                        <small>到期息 {Math.round(vault.termRates[3] * 100)}%</small>
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={term === 7}
                        data-on={term === 7}
                        onClick={() => setTerm(7)}
                      >
                        定期 7 日
                        <small>到期息 {Math.round(vault.termRates[7] * 100)}%</small>
                      </button>
                    </div>
                  )}

                  <div className="bk-stepper">
                    <div className="bk-steps" aria-label="金额步进">
                      {STEPS.slice(0, 3).map((d) => (
                        <button
                          key={d}
                          type="button"
                          className="bk-step"
                          aria-label={"减 " + -d}
                          disabled={busy || n === 0}
                          onClick={() => step(d)}
                        >
                          {d}
                        </button>
                      ))}
                      {STEPS.slice(3).map((d) => (
                        <button
                          key={d}
                          type="button"
                          className="bk-step"
                          aria-label={"加 " + d}
                          disabled={busy}
                          onClick={() => step(d)}
                        >
                          +{d}
                        </button>
                      ))}
                    </div>
                    <label className="bk-input">
                      <span className="sr-only">{mode === "put" ? "要存入的灵石" : "要取出的灵石"}</span>
                      <input
                        ref={inputRef}
                        data-testid="coffer-amount"
                        value={amount}
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="0"
                        aria-invalid={!!trouble}
                        onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, "").slice(0, 7))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            submit();
                          } else if (e.key === "Escape") {
                            setMode(null);
                            setAmount("");
                          } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            step(1);
                          } else if (e.key === "ArrowDown") {
                            e.preventDefault();
                            step(-1);
                          }
                        }}
                      />
                      <em>灵石</em>
                    </label>
                    <button
                      type="button"
                      className="bk-all"
                      disabled={busy || max < 1}
                      onClick={() => setAmount(String(max))}
                    >
                      全部 {max}
                    </button>
                  </div>

                  <p className={"bk-preview" + (trouble ? " bad" : "")} data-testid="coffer-preview" role={trouble ? "alert" : "status"}>
                    {trouble
                      ? trouble
                      : !n
                        ? mode === "put"
                          ? "填入要存的数目；钱囊里有 " + wallet.amount + " " + wallet.currency + "。"
                          : "填入要取的数目；活期账上有 " + vault.demand + " 灵石。"
                        : mode === "put"
                          ? term
                            ? "锁 " +
                              term +
                              " 日，" +
                              formatCalendarDay(termDueDay) +
                              " 到期，本息 " +
                              (n + termGain) +
                              " 灵石（息 +" +
                              termGain +
                              "）自动转回活期 · 钱囊 " +
                              wallet.amount +
                              " → " +
                              (wallet.amount - n)
                            : "钱囊 " +
                              wallet.amount +
                              " → " +
                              (wallet.amount - n) +
                              " · 每日子时结息 0.5%，零头结转"
                          : "活期 " +
                            vault.demand +
                            " → " +
                            (vault.demand - n) +
                            " · 钱囊 " +
                            wallet.amount +
                            " → " +
                            (wallet.amount + n)}
                  </p>

                  <div className="bk-strip-foot">
                    <button type="button" className="bk-go" data-testid="coffer-confirm" disabled={busy || !n || !!trouble} onClick={submit}>
                      {mode === "put" ? (term ? "确认存定期" : "确认存入") : "确认取出"}
                    </button>
                    <button
                      type="button"
                      className="bk-cancel"
                      onClick={() => {
                        setMode(null);
                        setAmount("");
                      }}
                    >
                      算了
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bk-note">
                  <b>罗掌柜拨着算盘，头也不抬：</b>
                  <p>“存整还是零取？活期随拿，定期多给两成息——柜上现银都在这扇铁门后头。”</p>
                  <small>每日子时结息 · 到期定期自动转回活期 · 金库现银随存款增长</small>
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
