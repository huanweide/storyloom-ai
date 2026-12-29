"use client";
import {ageMark} from "./role-age";
/**
 * 角色卡索引（v3.68.0）
 *
 * 斯瑞定的规矩：任何带互动的界面都要能看见对面那个人的角色卡。
 *   - 有立绘就显头像；没立绘就退回名字首字，不编造长相；
 *   - 名字本身就是入口：点名字 / 首字 / 旁边的「角色卡」小签都在找人；
 *   - 真正的角色卡是既有的外部 CharacterSheetPanel（属性、本事、背包、人际、生涯、经历都在那里）；
 * 这份组件只负责「怎么找到人」：点下去发角色卡总线事件，由 saga 页面统一打开外部角色卡。
 * 不再自绘第二张卡，避免两份档案、两套样式、两个 Esc 互相打架。
 */
import { useEffect, useState } from "react";
import { requestCharacterCard } from "@/core/game/character-card-bus";

export type RoleCardData = {
  name: string;
  age?:string|number;
  title?: string;
  role?: string;
  gender?: string;
  realm?: string;
  location?: string;
  relation?: string;
  trust?: string | number;
  power?: string | number;
  personality?: string;
  appearance?: string;
  speech?: string;
  cares?: string;
  background?: string;
  attitude?: string;
  tip?: string;
  /** true=有立绘；false=明确没立绘（不请求图，直接显首字）；undefined=交给头像接口判定 */
  hasAvatar?: boolean;
  avatarName?: string;
  extra?: Array<{ label: string; value: string }>;
};

export type RoleCardSheet = Record<string, unknown> | null | undefined;

function readText(v: unknown): string {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (Array.isArray(v)) return v.map(readText).filter(Boolean).join("、");
  return "";
}

/** 把既有角色卡档案（saga.characterSheets[name]）压成索引需要的少量字段；不编造缺失的字段。 */
export function sheetToRoleCard(name: string, sheet: RoleCardSheet, base: Partial<RoleCardData> = {}): RoleCardData {
  const s = (sheet || {}) as Record<string, unknown>;
  const status = s.status && typeof s.status === "object" ? (s.status as Record<string, unknown>) : {};
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const t = readText(s[k]);
      if (t) return t;
    }
    return "";
  };
  const rawTitle = readText(s.title);
  const rawRole = readText(s.role) || readText(s.identity);
  const sheetTitle = rawTitle || rawRole;
  const sheetRole = rawTitle && rawRole && rawRole !== rawTitle ? rawRole : "";
  const title = base.title || sheetTitle || undefined;
  const role = base.role || sheetRole || undefined;
  return {
    ...base,
    name: base.name || name,
    age:base.age??(pick("age","年龄","年岁")||undefined),
    title,
    role,
    gender: base.gender || pick("gender", "sex") || undefined,
    realm: base.realm || pick("realm", "cultivation", "境界") || undefined,
    location: base.location || readText(status.location) || readText(status.residence) || pick("location", "residence", "currentLocation", "所在") || undefined,
    personality: base.personality || pick("personality", "temperament", "character", "性格") || undefined,
    appearance: base.appearance || pick("appearance", "looks", "外貌") || undefined,
    speech: base.speech || pick("speech", "speechStyle", "谈吐") || undefined,
    cares: base.cares || pick("cares", "likes", "motivation", "愿望") || undefined,
    background: base.background || pick("background", "biography", "origin", "背景", "来历") || undefined,
    attitude: base.attitude || pick("attitude", "tendency") || undefined,
  };
}

/**
 * 把索引里的小传还原成外部角色卡能直接展示的字段。
 * 仅在数据库里还没有这张卡时作为面板的 fallbackSheet 使用；已入库的卡以档案为准。
 */
export function roleCardToSheetData(card: RoleCardData): Record<string, unknown> {
  const role = (card.title || card.role || "").trim();
  const title = card.title && card.role && card.role !== card.title ? card.role.trim() : "";
  const notes = [
    card.cares ? `在意：${card.cares}` : "",
    card.attitude ? `对你：${card.attitude}` : "",
    card.tip ? `提醒：${card.tip}` : "",
  ].filter(Boolean).join("\n");
  return {
    name: card.name,
    ...(card.age!=null?{age:card.age}:{}),
    ...(role ? { role } : {}),
    ...(title ? { title } : {}),
    ...(card.gender ? { gender: card.gender } : {}),
    ...(card.realm ? { realm: card.realm } : {}),
    ...(card.personality ? { personality: card.personality } : {}),
    ...(card.appearance ? { appearance: card.appearance } : {}),
    ...(card.speech ? { speech: card.speech } : {}),
    ...(card.background ? { background: card.background } : {}),
    ...(notes ? { notes } : {}),
    ...(card.location ? { status: { location: card.location } } : {}),
  };
}

/** 头像：有立绘走 saga 头像接口，失败或明确没立绘时回退首字（绝不画假脸）。 */
export function RoleCardPortrait({
  name, sagaId, size = 32, hasAvatar, className = "",
}: {
  name: string;
  sagaId?: string;
  size?: number;
  hasAvatar?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [name, sagaId]);
  const nm = (name || "").trim();
  const initial = (nm || "？").slice(0, 1);
  const canImg = !!sagaId && !!nm && hasAvatar !== false && !failed;
  return (
    <span
      className={`rc-ava${canImg ? " rc-ava-img" : " rc-ava-f"}${className ? ` ${className}` : ""}`}
      style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.42)) }}
      title={nm || "无名"}
      aria-hidden="true"
    >
      {canImg ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/game/saga/${encodeURIComponent(sagaId!)}/characters/avatar?name=${encodeURIComponent(nm)}`}
          alt=""
          onError={() => setFailed(true)}
        />
      ) : (
        <span>{initial}</span>
      )}
    </span>
  );
}

/**
 * 角色卡索引：头像 + 名字 +「角色卡」小签都在同一个按钮里。
 * 用于告示卡、任务对接人、当前任务的「对接人」、谈判头、消息说话人等位置；
 * 点哪一处都发同一个事件，由页面打开同一张外部角色卡。
 */
export function RoleCardIndex({
  card, sagaId, onOpen, fallbackSheet, size = 24, showSub = true, showTag = true, className = "",
}: {
  card: RoleCardData;
  sagaId?: string;
  /** 不传就打开外部角色卡；单测或特殊场景可覆盖。 */
  onOpen?: () => void;
  /** 透传给外部角色卡的兜底档案；不传则由 card 小传还原。 */
  fallbackSheet?: Record<string, unknown> | null;
  size?: number;
  showSub?: boolean;
  showTag?: boolean;
  className?: string;
}) {
  const name = card.name || "对接人";
  const sub = [card.title || card.role,ageMark(card.age??fallbackSheet?.age)].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      className={`rc-index${className ? ` ${className}` : ""}`}
      data-role-index={name}
      onClick={(e) => {
        e.stopPropagation();
        if (onOpen) onOpen();
        else requestCharacterCard(name, fallbackSheet ?? roleCardToSheetData(card));
      }}
      aria-label={`查看${name}的角色卡`}
      title={`查看${name}的角色卡`}
    >
      <RoleCardPortrait name={name} sagaId={sagaId} hasAvatar={card.hasAvatar} size={size} />
      <span className="rc-index-txt">
        <b>{name}</b>
        {showSub && sub && <small>{sub}</small>}
      </span>
      {showTag && <span className="rc-index-tag">角色卡</span>}
    </button>
  );
}
