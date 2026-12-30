"use client";

/**
 * 互动页里的「当面互动」——说话 / 切磋 / 杀死 / 赠送 / 交易（v3.32.0 起，v3.33.0 扩展）
 *
 * 斯瑞定调（2026-12-19）：
 *   - 「互动本身就是面对面，应该是右侧互动，结果推演全部反应在正文，传音是远程」
 *   - 「把互动的选项都做成先去面对面才能做，或者语义逻辑上必须见到看见的才能做的」
 *   - 「可以选择地点……比如我自慰小穴，我目前在藏经阁，但是我可以选择地点……我选择去神君门口自慰，可以的」
 *   - 「互动界面也比如有切磋，杀死，赠送，交易，这些……也反应在正文」
 *   - 「整体上我的思想是一切皆正文，一切皆渲染UI」
 *
 * 所以这里没有聊天记录、没有气泡、不调传音引擎：
 *   选一种互动（默认「说话」）→ 写提示词 / 勾物品 / 填条件 / 选语气 / 选地点
 *   → buildSpeechIntent（说话）或 buildSocialIntent（切磋/杀死/赠送/交易）合成「推演意图」
 *   → onSpeak(intent) → 页面 act("custom", …) → 回合机器 → 对方的回应演在正文里。
 * 对方此刻不在身边（near=false）：面对面的互动做不了——请用传音（远程）。
 * 一切输入都只是「意图 / 尝试」，不是既定事实，更不是要照抄的台词。
 */

import { useMemo, useState } from "react";
import { buildSpeechIntent } from "@/core/game/body-intent";
import { isSelfOwner, type BagItemLike } from "@/core/game/trade-bag";
import { TradeBoard } from "./TradeBoard";
import { RoleCardIndex, sheetToRoleCard } from "./RoleCard";
import {
  buildSocialIntent,
  describeSocialKind,
  SOCIAL_KINDS,
  SOCIAL_KIND_LABEL,
  type SocialKind,
} from "@/core/game/social-intent";

export interface InteractionTalkProps {
  /** 说话的人（主角名） */
  actorName: string;
  /** 互动对象（当前角色） */
  targetName: string;
  /** 当前世界 id：用来取头像、展示角色卡 */
  sagaId?: string;
  /** 当前角色卡档案；点开角色卡索引时显其小传 */
  sheet?: Record<string, unknown> | null;
  /** 此刻是否在身边（面对面）——一切对别人的互动都要求先见到面 */
  near: boolean;
  placeLabel?: string;
  timeLabel?: string;
  /** 主角背包里的物品名（切磋/杀死可当兵器法器、赠送当礼、交易当筹码） */
  items?: string[];
  /**
   * 完整背包（带 owner；v3.35.0）：交易界面据此拆成「我的背包 / 对方的背包」两只可点开的背包。
   * 不传时退化为：把 items 全部当「我的背包」，对方背包为空（还没听说 TA 有什么）。
   */
  bag?: BagItemLike[];
  /** 可选地点：此刻已知的地方（不选＝交给正文按当前处境决定） */
  places?: string[];
  disabled?: boolean;
  /** 把合成好的推演意图交给页面（→ 正文） */
  onSpeak: (intent: string) => void;
  /** 引导去远程传音（没有就不显示这个按钮） */
  onOpenRemote?: () => void;
}

const TONES = ["轻声", "认真", "带着试探", "半开玩笑", "压低声音", "直白地"] as const;

/** 按钮文案：每种互动的「出手」说法不同 */
const SUBMIT_LABEL: Record<SocialKind, string> = {
  speak: "说出口 · 交给正文",
  spar: "递招 · 交给正文",
  kill: "出手 · 交给正文",
  gift: "送出 · 交给正文",
  trade: "报价 · 交给正文",
};

/** 提示词框的占位：每种互动给一个具体的例子 */
const PLACEHOLDER: Record<SocialKind, string> = {
  speak: "想对{target}说什么…（短句也行：会按你的意思扩写，但不改你的意图）",
  spar: "想怎么切磋？例如：只比剑不伤性命，点到为止（可空）",
  kill: "想怎么动手？例如：趁他不备从背后刺他一剑（可空）",
  gift: "想送什么、怎么说？礼在下面勾选物品（可空）",
  trade: "想怎么开口？例如：这把剑换你那卷经，再欠你一个人情（可空）",
};

/** 附加条件 / 承诺的占位（主要给交易、赠送用） */
const TERMS_PLACEHOLDER = "附加条件 / 承诺（可空，用分号隔开）：例如：我欠你人情，替你杀一个人；加上我的座上宾身份";

export function InteractionTalk({
  actorName,
  targetName,
  sagaId,
  sheet,
  near,
  placeLabel = "",
  timeLabel = "",
  items = [],
  bag,
  places = [],
  disabled,
  onSpeak,
  onOpenRemote,
}: InteractionTalkProps) {
  const [kind, setKind] = useState<SocialKind>("speak");
  const [text, setText] = useState("");
  const [tone, setTone] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [give, setGive] = useState<string[]>([]);
  const [want, setWant] = useState<string[]>([]);
  const [terms, setTerms] = useState("");
  const [place, setPlace] = useState("");
  const [sent, setSent] = useState("");

  const placeOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of [...places, placeLabel]) {
      const n = String(p || "").trim();
      if (!n || seen.has(n)) continue;
      seen.add(n);
      out.push(n);
    }
    return out;
  }, [places, placeLabel]);

  const intent = useMemo(() => {
    if (kind === "speak") {
      const base = buildSpeechIntent({ actorName, targetName, text, tone, placeLabel, timeLabel });
      if (!base) return "";
      // 说话另有一条「玩家选择的地点」：此刻在 A，但这一幕要演在 B（可从当前处前往）
      return place
        ? `${base}\n- 地点（玩家选择）：${place}——正文要把这一幕安排在${place}（可从当前处前往）。`
        : base;
    }
    const termList = terms
      .split(/[；;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return buildSocialIntent({
      kind,
      actorName,
      targetName,
      text,
      items: kind === "trade" ? give : picked,
      want: kind === "trade" ? want : undefined,
      terms: termList,
      place: place || undefined,
      currentPlace: placeLabel || undefined,
      timeLabel: timeLabel || undefined,
      setting: tone || undefined,
    });
  }, [kind, actorName, targetName, text, tone, picked, give, want, terms, place, placeLabel, timeLabel]);

  // 交易的两只背包（v3.35.0）：有完整 bag 就按 owner 拆；没有就把 items 全当我的
  const tradeBags = useMemo(() => {
    const full: BagItemLike[] = Array.isArray(bag) && bag.length > 0
      ? bag
      : items.filter(Boolean).map((name) => ({ name }));
    const mine = full.filter((it) => it && it.name && isSelfOwner(it.owner, [actorName]));
    const theirs = full.filter((it) => it && it.name && String(it.owner ?? "").trim() === targetName.trim());
    return { mine, theirs };
  }, [bag, items, actorName, targetName]);

  const canSubmit = !disabled && near && !!intent;

  const submit = () => {
    if (!canSubmit) return;
    onSpeak(intent);
    setSent(`已送出——这一段会演在正文里（${targetName}怎么接，由正文推演）。`);
  };

  const dim = disabled || !near;
  const label = SOCIAL_KIND_LABEL[kind];
  const roleCard = sheetToRoleCard(targetName, sheet || null);

  return (
    <section
      className="it-panel"
      aria-label={`当面对${targetName}说话或互动`}
      data-near={near ? "1" : "0"}
      data-kind={kind}
    >
      <div className="it-head">
        <b className="it-title">当面互动</b>
        <span className="it-sub">
          {near ? (kind === "speak" ? `当面 · 对${targetName}说` : `当面 · 对${targetName}${label}`) : `${targetName}此刻不在身边 · 面对面做不了`}
        </span>
        <RoleCardIndex card={roleCard} sagaId={sagaId} fallbackSheet={sheet || null} size={22} showSub={false} />
      </div>

      <div className="it-kinds" role="tablist" aria-label="互动方式">
        {/* v3.70.0（斯瑞改版）：赠送全部合并成「赠送」这一交互行为，回到交互按钮里与说话 / 切磋 / 杀死 / 交易并行。 */}
        {SOCIAL_KINDS.map((k) => (
          <button
            type="button"
            role="tab"
            aria-selected={kind === k}
            key={k}
            className={`it-kind${kind === k ? " is-on" : ""}`}
            disabled={disabled}
            onClick={() => {
              setKind(k);
              setGive([]);
              setWant([]);
              setSent("");
            }}
          >
            {SOCIAL_KIND_LABEL[k]}
          </button>
        ))}
      </div>
      {kind !== "speak" && <p className="it-kind-hint">{describeSocialKind(kind)}</p>}

      {!near && (
        <p className="it-far">
          {targetName}此刻不在你身边——互动是面对面的，{label}要等 TA 在场（先见面；或去地图/换地点找 TA）；远程交流请用「传音」（书脊右侧）。
          {onOpenRemote && (
            <button type="button" className="it-remote" onClick={onOpenRemote}>
              打开传音（远程）›
            </button>
          )}
        </p>
      )}

      {kind === "trade" && (
        <TradeBoard
          actorName={actorName}
          targetName={targetName}
          mine={tradeBags.mine}
          theirs={tradeBags.theirs}
          give={give}
          want={want}
          disabled={dim}
          onGiveChange={(next) => {
            setGive(next);
            setSent("");
          }}
          onWantChange={(next) => {
            setWant(next);
            setSent("");
          }}
        />
      )}

      <textarea
        className="it-input"
        rows={2}
        maxLength={400}
        value={text}
        disabled={dim}
        onChange={(e) => {
          setText(e.target.value);
          setSent("");
        }}
        placeholder={near ? PLACEHOLDER[kind].replace("{target}", targetName) : "等见到面了再当面来…"}
        aria-label={`想对${targetName}说的话`}
      />

      {kind === "speak" && (
        <div className="it-tones" role="group" aria-label="说话方式（可选）">
          {TONES.map((t) => (
            <button
              type="button"
              key={t}
              className={`it-tone${tone === t ? " is-on" : ""}`}
              aria-pressed={tone === t}
              disabled={dim}
              onClick={() => {
                setTone((v) => (v === t ? "" : t));
                setSent("");
              }}
            >
              {t}
            </button>
          ))}
        </div>
      )}

      {kind !== "speak" && kind !== "trade" && items.length > 0 && (
        <div className="it-items" role="group" aria-label="用到的物品（可多选）">
          <span className="it-items-label">{kind === "gift" ? "要送的礼：" : "用到的物品："}</span>
          {items.map((name) => {
            const on = picked.includes(name);
            return (
              <button
                type="button"
                key={name}
                className={`it-item${on ? " is-on" : ""}`}
                aria-pressed={on}
                disabled={dim}
                onClick={() => {
                  setPicked((prev) => (prev.includes(name) ? prev.filter((x) => x !== name) : prev.length >= 4 ? prev : [...prev, name]));
                  setSent("");
                }}
              >
                {name}
              </button>
            );
          })}
        </div>
      )}

      {(kind === "trade" || kind === "gift" || kind === "spar" || kind === "kill") && (
        <input
          className="it-terms"
          type="text"
          value={terms}
          maxLength={240}
          disabled={dim}
          onChange={(e) => {
            setTerms(e.target.value);
            setSent("");
          }}
          placeholder={kind === "trade" ? TERMS_PLACEHOLDER : "附加条件 / 想说的附带一句（可空）"}
          aria-label="附加条件或承诺"
        />
      )}

      {placeOptions.length > 0 && (
        <label className="it-places">
          <span>地点（可选）</span>
          <select
            className="it-place"
            value={place}
            disabled={dim}
            onChange={(e) => {
              setPlace(e.target.value);
              setSent("");
            }}
            aria-label="选择这一幕的地点（不选＝交给正文按当前处境决定）"
          >
            <option value="">交给正文决定（不指定）</option>
            {placeOptions.map((p) => (
              <option key={p} value={p}>
                {p}
                {p === placeLabel ? "（此刻在此）" : ""}
              </option>
            ))}
          </select>
        </label>
      )}

      {intent && near && (
        <div className="it-preview">
          <div className="bm-label">将交给正文推演的一段话（只是意图，不是既定事实）</div>
          <p className="it-preview-text">{intent}</p>
        </div>
      )}

      <div className="it-actions">
        <button type="button" className="it-send" disabled={!canSubmit} onClick={submit}>
          {SUBMIT_LABEL[kind]}
        </button>
        {sent && (
          <span className="it-sent" role="status">
            {sent}
          </span>
        )}
      </div>
      {disabled && <p className="it-note">正文正在生成——等这一轮落定，再{kind === "speak" ? "开口" : "动手"}。</p>}
    </section>
  );
}
