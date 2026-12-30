"use client";

/**
 * TradeBoard —— 交易界面里的两只「背包」（v3.35.0）
 *
 * 斯瑞：「另外交易界面做的更好一点，如果知道对方有什么物品，可以点击她的背包，查看
 * （我也是，毕竟背包有可能以后很多东西，排版这些需要注意）」
 *
 * 两个并排的背包按钮：
 *   · 我的背包（actorName 这边；含 owner 为主角/我/自己/主角本名/没写 owner 的）
 *   · 对方的背包（只列 owner 正好是 targetName 的——不知道就是不知道，不编）
 * 点背包名 → 展开/收起该背包（手风琴，一次只开一只）：
 *   · 折叠态：前 3 件名字 + 「+N 件」
 *   · 展开态：可滚动的清单（超过 6 件出「找一件东西…」筛选框）；每行：名字、×数量、气运/禁忌、新角标
 *   · 点我行 = 拿出来当筹码（give）；点对方行 = 想要对方拿出（want）；再点取消
 * 这里只负责「看」与「勾」，不碰背包数据；勾选只是报价的意图（buildSocialIntent），
 * 成交与否由正文推演、引擎落账。
 */

import { useId, useMemo, useState } from "react";
import { bagPeek, togglePick, TRADE_PICK_MAX, type BagItemLike } from "@/core/game/trade-bag";

export type TradeSide = "mine" | "theirs";

export interface TradeBoardProps {
  /** 主角名（显示在「我的背包」上） */
  actorName: string;
  /** 互动对象（「XX 的背包」） */
  targetName: string;
  /** 主角这边的物品（已按 splitBags 分好） */
  mine: BagItemLike[];
  /** 对方的物品（只列已经知道的） */
  theirs: BagItemLike[];
  /** 我拿出的筹码（物品名） */
  give: string[];
  /** 我想要对方拿出的（物品名） */
  want: string[];
  disabled?: boolean;
  onGiveChange: (next: string[]) => void;
  onWantChange: (next: string[]) => void;
}

function BagIcon() {
  return (
    <span className="tt-knot" aria-hidden="true">
      囊
    </span>
  );
}

export function TradeBoard({
  actorName,
  targetName,
  mine,
  theirs,
  give,
  want,
  disabled,
  onGiveChange,
  onWantChange,
}: TradeBoardProps) {
  const uid = useId();
  const [openSide, setOpenSide] = useState<TradeSide | null>(null);
  const [query, setQuery] = useState("");

  const bags: Record<TradeSide, { label: string; items: BagItemLike[]; picked: string[]; onChange: (n: string[]) => void; emptyText: string; actionText: string }> = useMemo(
    () => ({
      mine: {
        label: "我的背包",
        items: mine,
        picked: give,
        onChange: onGiveChange,
        emptyText: "你的背包里现在什么都没有。",
        actionText: "已拿出",
      },
      theirs: {
        label: `${targetName}的背包`,
        items: theirs,
        picked: want,
        onChange: onWantChange,
        emptyText: `还不知道${targetName}身上有什么——没听说过、没见过的，不会凭空出现。`,
        actionText: "想要",
      },
    }),
    [actorName, targetName, mine, theirs, give, want, onGiveChange, onWantChange],
  );

  const toggleOpen = (side: TradeSide) => {
    setOpenSide((cur) => (cur === side ? null : side));
    setQuery("");
  };

  const pickedLine = [
    give.length ? `我拿出：${give.join("、")}` : "",
    want.length ? `我想要：${want.join("、")}` : "",
  ]
    .filter(Boolean)
    .join("　→　");

  return (
    <div className="tt-board" role="group" aria-label={`与${targetName}交易的背包`}>
      <div className="tt-top">
        <span className="tt-title">交 易 · 先翻背包看货</span>
        <span className="tt-cap">各最多 {TRADE_PICK_MAX} 件 · 只是报价，未成交前不动背包</span>
      </div>

      <div className="tt-bags">
        {(Object.keys(bags) as TradeSide[]).map((side) => {
          const bag = bags[side];
          const open = openSide === side;
          const panelId = `${uid}-${side}-bag`;
          const peek = bagPeek(bag.items);
          const q = query.trim().toLowerCase();
          const shown = q ? bag.items.filter((it) => it.name.toLowerCase().includes(q)) : bag.items;
          const picked = bag.picked;
          return (
            <div key={side} className={`tt-bag${open ? " is-open" : ""}${picked.length ? " has-picked" : ""}`} data-side={side}>
              <button
                type="button"
                className="tt-bagbtn"
                aria-expanded={open}
                aria-controls={panelId}
                aria-label={`${side === "mine" ? "翻看我的背包" : `翻看${targetName}的背包`}（${bag.items.length} 件）`}
                onClick={() => toggleOpen(side)}
              >
                <BagIcon />
                <span className="tt-bagmeta">
                  <b className="tt-bagname">{bag.label}</b>
                  <span className="tt-bagsub">
                    {side === "mine" ? `${actorName || "我"} · ` : "已知 · "}
                    {bag.items.length > 0 ? `共 ${bag.items.length} 件` : "空着"}
                    {picked.length > 0 ? ` · 已选 ${picked.length}` : ""}
                  </span>
                </span>
                <span className="tt-chev" aria-hidden="true">
                  {open ? "收起 ▴" : "翻看 ▾"}
                </span>
              </button>

              {!open && bag.items.length > 0 && (
                <div className="tt-peek" aria-hidden="true">
                  {peek.names.map((n, i) => (
                    <span key={`${n}-${i}`} className={`tt-peek-chip${picked.includes(n) ? " is-on" : ""}`}>
                      {n}
                    </span>
                  ))}
                  {peek.more > 0 && <span className="tt-peek-more">+{peek.more}</span>}
                </div>
              )}
              {!open && bag.items.length === 0 && (
                <p className="tt-peek-empty">{side === "theirs" ? "还没听说 TA 有什么" : "空着"}</p>
              )}

              {open && (
                <div className="tt-panel" id={panelId} role="region" aria-label={bag.label}>
                  {bag.items.length > 6 && (
                    <input
                      type="search"
                      className="tt-search"
                      value={query}
                      disabled={disabled}
                      placeholder="找一件东西…"
                      aria-label={`在${bag.label}里找`}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  )}
                  {bag.items.length === 0 ? (
                    <p className="tt-empty">{bag.emptyText}</p>
                  ) : shown.length === 0 ? (
                    <p className="tt-empty">没有找到「{query.trim()}」。</p>
                  ) : (
                    <ul className="tt-list" role="listbox" aria-label={bag.label} aria-multiselectable="true">
                      {shown.map((it, idx) => {
                        const on = picked.includes(it.name);
                        return (
                          <li key={`${it.name}-${idx}`} className="tt-li">
                            <button
                              type="button"
                              role="option"
                              aria-selected={on}
                              aria-pressed={on}
                              className={`tt-row${on ? " is-on" : ""}`}
                              disabled={disabled}
                              onClick={() => {
                                const next = togglePick(picked, it.name);
                                // 已满 6 件时再点新的那件：togglePick 原样返回 → 不惊动父组件
                                if (next !== picked) bag.onChange(next);
                              }}
                            >
                              <span className="tt-rowmain">
                                <span className="tt-rowname">{it.name}</span>
                                {(it.quantity ?? 1) > 1 && <span className="tt-qty">×{it.quantity}</span>}
                                {it.isNew && <span className="tt-new">新</span>}
                                {it.aura && <span className="tt-aura" title={it.aura}>气运 · {it.aura}</span>}
                                {it.bound && <span className="tt-bound" title={it.bound}>禁忌 · {it.bound}</span>}
                              </span>
                              <span className="tt-rowmark">{on ? `✓ ${bag.actionText}` : side === "mine" ? "＋ 拿出" : "＋ 想要"}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {side === "theirs" && bag.items.length > 0 && (
                    <p className="tt-from">只知道这些——从正文与记录里见到的。</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {pickedLine ? (
        <p className="tt-picked" role="status">
          {pickedLine}
        </p>
      ) : (
        <p className="tt-howto">点背包名打开翻看：自己的点一下算「拿出」，对方包里点一下算「想要」。</p>
      )}
    </div>
  );
}
