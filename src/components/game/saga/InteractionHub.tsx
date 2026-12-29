"use client";
import {ageMark} from "./role-age";

/**
 * InteractionHub —— 「互动」抽屉（v3.31.0，取代 v3.30 挂在输入框上方的 BodyMannequin）
 *
 * 斯瑞的要求（2026-12-19）：
 *   · 身体模特放进「互动」里头；认识的人、见过面的人，在互动里都有自己的角色卡；角色卡里也能进互动页。
 *   · 互动最顶部是自己（主角排第一张卡）——可以对自己身体交互（自慰）。
 *   · 点身体后：快捷语义 / 输入提示词 / 使用物品 + 自定义语义 → 合成一段更完整的「推演意图」交给引擎。
 *   · 互动在对话右侧，可以同时进行（不遮住正文，聊天照常可点）。
 *   · 角色卡分清男女来分配素材；性别不明先不显示素材，确认后才能改。男角色被写成「小穴」→ 自动改指屁眼。
 *   · 推演实时带上此刻位置。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { InteractionTalk } from "./InteractionTalk";
// v3.43.0：详细互动（角色卡升级版）——双修 / 结缘 / 论道提升 / 索要 / 洞房大婚，结算式渲染
import { DetailedInteraction } from "./DetailedInteraction";
import { AttirePanel } from "./AttirePanel";
import { AttireStatusBar } from "./AttireStatusBar";
import { MarketVerbPanel } from "./MarketVerbPanel";
import { ScenePlayBar } from "./ScenePlayBar";
import { onLedgerChanged, notifyLedgerChanged } from "@/core/game/ledger-bus";
import { ATTACK_METHODS, BODY_PARTS, normalizeCustomMethods, type AttackMethod } from "@/core/game/body-attack";
import { BODY_MODELS, type BodyGender, type BodySide } from "./body-model-data";
// v3.80.0：身体部位选择界面换上 3D 假人（粉偶 / 男偶，瓷台 + 纯悬浮就近拾取，不显示红点）；WebGL 不可用自动退回旧肌肉图。
import { BodyMannequin3D } from "./BodyMannequin3D";
import {
  BODY_PINS,
  quickZoneKeys,
  zoneHintForKey,
  zoneKeyForSlug,
  zoneLabelForKey,
  type BodyZoneHint,
} from "@/core/game/body-zones";
import {
  addCustomZone,
  customZoneText,
  loadCustomZones,
  removeCustomZone,
  saveCustomZones,
  type BodyCustomZone,
} from "@/core/game/body-custom-zones";
import { browserDraftStorage } from "@/core/game/action-draft";
import { splitBags } from "@/core/game/trade-bag";
import {
  adaptBodyTextForGender,
  bodyGenderLabel,
  buildBodyIntent,
  normalizeBodyGender,
  type IntentGender,
} from "@/core/game/body-intent";
import { ensureCharacterGender, genderProbeRetryable } from "@/core/game/character-gender-client";

export interface HubItem {
  name: string;
  quantity?: number;
  /** 物品归属（引擎按 name+owner 隔离）：主角 / 某人物名；v3.35.0 起交易界面按它拆背包 */
  owner?: string | null;
  aura?: string | null;
  bound?: string | null;
  isNew?: boolean;
}

interface SheetLite {
  attire?: import("@/core/game/attire").AttireState;
  name?: string;
  gender?: string;
  role?: string;
  title?: string;
  [key: string]: unknown;
}

interface Props {
  open: boolean;
  sessionId: string | null;
  sagaId: string;
  initialWith?: string;
  /** 主角名（页面 saga.playAsName，先顶着；social 接口回来后用接口的 me） */
  meName?: string;
  /** 主角背包（页面 items） */
  items?: HubItem[];
  /** 可选地点（此刻已知的地方，给「地点（可选）」用；不选＝交给正文决定） */
  places?: string[];
  /** 此刻所在（实时） */
  placeLabel?: string;
  /** 此刻时间（可选） */
  timeLabel?: string;
  disabled?: boolean;
  onAct: (text: string, opts?: { commitOutfit?: boolean }) => void | boolean | Promise<boolean>;
  onOpenChat?: (name: string) => void;
  /** 旧的「递帖 · 切磋」社交互动面板入口（保留） */
  onOpenLegacy?: () => void;
  /** 硬核暗牢入口（可选）：从梳妆阁直达暗牢调教空间 */
  onOpenDungeon?: (targetName?: string) => void;
  onClose: () => void;
}

const QUICK_TEXT_KEY = "novel-smith:body-quick-semantics:v1";
const QUICK_TEXT_MAX = 12;

function HubAvatar({ name, sagaId, size = 34 }: { name: string; sagaId: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [name]);
  const url = `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}`;
  return (
    <span className="ih-ava" style={{ width: size, height: size }} aria-hidden="true">
      {failed || !name ? (
        <span className="ih-ava-f">{(name || "？").slice(0, 1)}</span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" onError={() => setFailed(true)} />
      )}
    </span>
  );
}

export function InteractionHub({
  open,
  sessionId,
  sagaId,
  initialWith,
  meName,
  items = [],
  places = [],
  placeLabel = "",
  timeLabel = "",
  disabled,
  onAct,
  onOpenChat,
  onOpenLegacy,
  onOpenDungeon,
  onClose,
}: Props) {
  const [me, setMe] = useState("");
  const [present, setPresent] = useState<string[]>([]);
  const [known, setKnown] = useState<string[]>([]);
  const [friends, setFriends] = useState<string[]>([]);
  const [sheets, setSheets] = useState<Record<string, SheetLite>>({});
  // v3.85.0：右侧「此刻状态」实时刷新——听世界账本广播，重读人物卡里的同一份 attire。
  const [statusRev, setStatusRev] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState("");
  const [activeName, setActiveName] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  // v3.45.0 P3：衣装 · 纸娃娃面板（自己也可以换装）
  const [attireOpen, setAttireOpen] = useState(false);
  // 攻击功能已合并至互动页「恶意」Tab，并与人偶部位联动
  const [attackOpen, setAttackOpen] = useState(false);
  const [attackForceNonce, setAttackForceNonce] = useState(0);
  const [atkPart, setAtkPart] = useState("leftHand");
  const [atkMethod, setAtkMethod] = useState("cripple");
  const [atkBusy, setAtkBusy] = useState(false);
  const [atkResult, setAtkResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [customMethods, setCustomMethods] = useState<AttackMethod[]>([]);
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem("storyloom_attack_methods") || "[]");
      setCustomMethods(normalizeCustomMethods(raw));
    } catch { /* ignore */ }
  }, []);
  useEffect(() => { setDetailOpen(false); }, [activeName]);
  useEffect(() => { setAttireOpen(false); }, [activeName]);
  useEffect(() => { setAttackOpen(false); setAtkResult(null); }, [activeName]);
  const [genderBusy, setGenderBusy] = useState(false);
  const [genderErr, setGenderErr] = useState("");
  /** v3.69.0：进入一张没写性别的卡时，后端依档案自动核对一次；低置信/未知才停在手动确认 */
  const [genderProbing, setGenderProbing] = useState(false);
  const genderTriedRef = useRef<Set<string>>(new Set());

  const [side, setSide] = useState<BodySide>("front");
  const [zone, setZone] = useState<string | null>(null);
  const [customId, setCustomId] = useState<string | null>(null);
  const [customText, setCustomText] = useState("");
  const [itemName, setItemName] = useState("");
  const [customZones, setCustomZones] = useState<BodyCustomZone[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftText, setDraftText] = useState("");
  const [draftPos, setDraftPos] = useState<{ x: number; y: number; gender: BodyGender; side: BodySide } | null>(null);
  const [pickMode, setPickMode] = useState(false);
  const [editorErr, setEditorErr] = useState("");
  const [quickTexts, setQuickTexts] = useState<string[]>([]);
  const [sent, setSent] = useState("");
  // 互动假人视图：默认启用平面人偶（轻量不卡顿），仅当用户主动切换为 3D 时渲染并记住偏好。
  const [body3d, setBody3d] = useState(false);
  const [body3dFailed, setBody3dFailed] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem("storyloom_interaction_body3d") === "1") setBody3d(true);
    } catch { /* ignore */ }
  }, []);
  const setBody3dPref = useCallback((on: boolean) => {
    setBody3d(on);
    try { localStorage.setItem("storyloom_interaction_body3d", on ? "1" : "0"); } catch { /* ignore */ }
  }, []);
  const useMannequin3d = body3d && !body3dFailed;
  const svgRef = useRef<SVGSVGElement | null>(null);

  // ── 载入：社交名录（me / present / friends / known）+ 角色卡（性别等） ──
  useEffect(() => {
    if (!open || !sessionId) return;
    let alive = true;
    setLoading(true);
    setLoadErr("");
    (async () => {
      try {
        const [sr, cr] = await Promise.all([
          fetch(`/api/game/world/social?sessionId=${encodeURIComponent(sessionId)}`)
            .then((r) => r.json())
            .catch(() => null),
          fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters`)
            .then((r) => r.json())
            .catch(() => null),
        ]);
        if (!alive) return;
        if (sr?.ok) {
          setMe(String(sr.me || ""));
          setKnown(Array.isArray(sr.known) ? sr.known.filter((x: unknown) => typeof x === "string") : []);
          setPresent(Array.isArray(sr.present) ? sr.present.filter((x: unknown) => typeof x === "string") : []);
          setFriends(
            Array.isArray(sr.friends)
              ? sr.friends
                  .map((f: unknown) => (typeof f === "string" ? f : (f as { name?: string })?.name || ""))
                  .filter(Boolean)
              : [],
          );
        }
        if (cr?.ok && cr.sheets && typeof cr.sheets === "object") {
          setSheets(cr.sheets as Record<string, SheetLite>);
          if (!sr?.me && cr.playAsName) setMe(String(cr.playAsName));
        }
        if (!sr?.ok && !cr?.ok) setLoadErr("名录没取到——关掉再打开一次试试。");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, sessionId, sagaId]);

  // v3.85.0：抽屉里妆阁/全身动作改完账，或切回标签页时，只重读人物卡（不闪整页 loading）；
  // 右侧状态栏与后续动作读到的都是服务端最新 attire，不在本地猜。
  useEffect(() => {
    if (!open) return;
    const bump = (d?: { source?: string }) => {
      if (d?.source && !["attire", "interact", "person", "focus", "visible"].includes(d.source)) return;
      setStatusRev((v) => v + 1);
    };
    return onLedgerChanged(bump);
  }, [open]);

  useEffect(() => {
    if (!open || !sagaId) return;
    let alive = true;
    const ac = new AbortController();
    fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters`, { cache: "no-store", signal: ac.signal })
      .then((r) => r.json())
      .then((cr) => {
        if (!alive) return;
        if (cr?.ok && cr.sheets && typeof cr.sheets === "object") {
          setSheets((prev) => ({ ...prev, ...(cr.sheets as Record<string, SheetLite>) }));
        }
      })
      .catch(() => { /* 刷新失败保留上一份，下一次动作再读 */ });
    return () => {
      alive = false;
      ac.abort();
    };
  }, [open, sagaId, statusRev]);

  useEffect(() => {
    if (open) setActiveName(initialWith || null);
  }, [open, initialWith]);

  useEffect(() => {
    setCustomZones(loadCustomZones(browserDraftStorage()));
    try {
      const raw = window.localStorage.getItem(QUICK_TEXT_KEY);
      const arr: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(arr)) setQuickTexts(arr.filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, QUICK_TEXT_MAX));
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    setSent("");
  }, [zone, customId, customText, itemName, activeName]);

  const selfName = (me || meName || "").trim() || "我自己";

  const cards = useMemo(() => {
    const out: Array<{ name: string; isSelf: boolean; tag: string }> = [];
    const seen = new Set<string>();
    const push = (raw: string, tag: string, isSelf = false) => {
      const n = (raw || "").trim();
      if (!n || seen.has(n)) return;
      if (!isSelf && n === selfName) return;
      seen.add(n);
      out.push({ name: n, isSelf, tag });
    };
    push(selfName, "我自己", true);
    for (const n of present) push(n, "在场");
    for (const n of friends) push(n, "相识");
    for (const n of known) push(n, "认识");
    return out;
  }, [present, friends, known, selfName]);

  const genderOf = useCallback(
    (name: string): IntentGender | null => normalizeBodyGender(sheets[name]?.gender),
    [sheets],
  );

  const active = activeName ? cards.find((c) => c.name === activeName) || { name: activeName, isSelf: activeName === selfName, tag: "" } : null;
  const targetName = active?.name || "";
  const isSelf = !!active?.isSelf;
  const gender = activeName ? genderOf(activeName) : null;

  // 打开一位尚未确认性别的角色：与角色卡同一套后端核对（POST .../characters/gender）。
  // 高/中置信、有原文依据 男/女 才写回；手选仍可改；玩家先点了按钮的，自动结果绝不覆盖。
  useEffect(() => {
    if (!open || !activeName || gender) return;
    if (!sheets[activeName]) return;
    const key = `${sagaId}:${activeName}`;
    if (genderTriedRef.current.has(key)) return;
    genderTriedRef.current.add(key);
    setGenderProbing(true);
    void ensureCharacterGender(sagaId, activeName)
      .then((data) => {
        // v3.70.0：没问成不记成「问过了」，下次打开还能再问
        if (genderProbeRetryable(data)) { genderTriedRef.current.delete(key); return; }
        if (!data.ok || !data.gender) return;
        const g = normalizeBodyGender(data.gender);
        if (!g) return;
        setSheets((prev) => {
          const cur = prev[activeName];
          if (cur && normalizeBodyGender(cur.gender)) return prev; // 手动确认/角色卡先写清了，不回退
          return { ...prev, [activeName]: { ...(cur || { name: activeName }), ...(data.sheet || {}), name: activeName, gender: data.gender } };
        });
      })
      .catch(() => { genderTriedRef.current.delete(key); /* 核对失败保留手选按钮，下次还能再问 */ })
      .finally(() => setGenderProbing(false));
  }, [open, activeName, gender, sheets, sagaId]);

  const model = gender ? BODY_MODELS[gender][side] : null;
  const pins = gender ? BODY_PINS[gender][side] : [];
  const quickKeys = gender ? quickZoneKeys(gender) : [];
  const customForGender = gender ? customZones.filter((z) => z.gender === gender) : [];
  const customOnView = customForGender.filter((z) => z.side === side);
  const selectedKey = customId ? null : zone;

  const selHint: BodyZoneHint | null = useMemo(() => {
    if (!gender || !activeName) return null;
    if (customId) {
      const z = customZones.find((c) => c.id === customId);
      if (!z) return null;
      return { key: `custom:${z.id}`, label: z.name, text: customZoneText(z, targetName) };
    }
    if (zone) return zoneHintForKey(zone, targetName);
    return null;
  }, [gender, activeName, customId, zone, customZones, targetName]);

  const adjustedHint = selHint ? adaptBodyTextForGender(selHint.text, gender) : null;
  const intent = useMemo(() => {
    if (!activeName) return null;
    return buildBodyIntent({
      actorName: selfName,
      targetName,
      isSelf,
      zoneLabel: selHint?.label,
      zoneText: selHint?.text,
      customText,
      itemName,
      gender,
      placeLabel,
      timeLabel,
    });
  }, [activeName, selfName, targetName, isSelf, selHint, customText, itemName, gender, placeLabel, timeLabel]);

  const openCard = (name: string) => {
    setActiveName(name);
    setSide("front");
    setZone(null);
    setCustomId(null);
    setCustomText("");
    setItemName("");
    setEditorOpen(false);
    setPickMode(false);
    setDraftPos(null);
    setDraftName("");
    setDraftText("");
    setEditorErr("");
    setGenderErr("");
    setSent("");
  };

  const confirmGender = async (g: BodyGender) => {
    const name = activeName;
    if (!name) return;
    setGenderBusy(true);
    setGenderErr("");
    const label = g === "male" ? "男" : "女";
    try {
      const res = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, patch: { gender: label } }),
      });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.ok) {
        setSheets((prev) => ({ ...prev, [name]: { ...(prev[name] || {}), ...(d.sheet || {}), name, gender: label } }));
        setZone(null);
        setCustomId(null);
        setCustomText("");
        setItemName("");
        setSide("front");
        setGenderErr("");
      } else {
        setGenderErr(d?.error || "没保存上，再试一次");
      }
    } catch {
      setGenderErr("没保存上，再试一次");
    } finally {
      setGenderBusy(false);
    }
  };

  const hasKeyOn = (key: string, g: BodyGender, s: BodySide): boolean =>
    BODY_MODELS[g][s].parts.some((p) => zoneKeyForSlug(p.slug) === key) || BODY_PINS[g][s].some((p) => p.key === key);

  const pickZone = (key: string) => {
    if (!gender) return;
    setZone(key);
    setCustomId(null);
    // 与「恶意 / 攻击」面板联动：点选人偶部位自动同步目标肢体
    const zoneToPart: Record<string, string> = {
      hand: "leftHand",
      foot: "leftFoot",
      arm: "leftArm",
      upperarm: "leftArm",
      forearm: "leftArm",
      thigh: "leftLeg",
      shin: "leftLeg",
      calf: "leftLeg",
      knee: "leftLeg",
    };
    if (zoneToPart[key]) setAtkPart(zoneToPart[key]);
    if (!hasKeyOn(key, gender, side)) {
      const other: BodySide = side === "front" ? "back" : "front";
      if (hasKeyOn(key, gender, other)) setSide(other);
    }
  };

  const onSvgClick = (e: ReactMouseEvent<SVGSVGElement>) => {
    if (!gender) return;
    if (pickMode) {
      const svg = svgRef.current;
      let vb: { x: number; y: number } | null = null;
      try {
        const ctm = svg && typeof svg.getScreenCTM === "function" ? svg.getScreenCTM() : null;
        if (svg && ctm && typeof svg.createSVGPoint === "function") {
          const pt = svg.createSVGPoint();
          pt.x = e.clientX;
          pt.y = e.clientY;
          const p = pt.matrixTransform(ctm.inverse());
          vb = { x: p.x, y: p.y };
        }
      } catch {
        vb = null;
      }
      if (!vb) return;
      setDraftPos({ x: Math.round(vb.x), y: Math.round(vb.y), gender, side });
      setPickMode(false);
      setEditorErr("");
      return;
    }
    const el = e.target as Element | null;
    const slug = el && typeof el.getAttribute === "function" ? el.getAttribute("data-slug") || "" : "";
    if (slug) pickZone(zoneKeyForSlug(slug));
  };

  const openEditor = () => {
    setEditorOpen((v) => !v);
    setEditorErr("");
    setPickMode(false);
  };

  const saveEditor = () => {
    if (!gender) return;
    const name = draftName.trim();
    if (!name) {
      setEditorErr("先给这个部位起个名字");
      return;
    }
    if (!draftPos) {
      setEditorErr("先在模特上点一个落点（点「在模特上点位置」，再点模特）");
      return;
    }
    const res = addCustomZone(customZones, {
      name,
      text: draftText,
      gender: draftPos.gender,
      side: draftPos.side,
      x: draftPos.x,
      y: draftPos.y,
    });
    if (!res.added) {
      setEditorErr("名字或位置不合法，再来一次");
      return;
    }
    setCustomZones(res.zones);
    saveCustomZones(browserDraftStorage(), res.zones);
    setSide(res.added.side);
    setCustomId(res.added.id);
    setZone(null);
    setEditorOpen(false);
    setDraftName("");
    setDraftText("");
    setDraftPos(null);
    setPickMode(false);
    setEditorErr("");
  };

  const deleteCustom = (id: string) => {
    const next = removeCustomZone(customZones, id);
    setCustomZones(next);
    saveCustomZones(browserDraftStorage(), next);
    if (customId === id) setCustomId(null);
  };

  const saveQuickText = () => {
    const t = customText.trim();
    if (!t) return;
    setQuickTexts((prev) => {
      const next = [t, ...prev.filter((x) => x !== t)].slice(0, QUICK_TEXT_MAX);
      try {
        window.localStorage.setItem(QUICK_TEXT_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const submit = () => {
    if (!intent || disabled) return;
    onAct(intent);
    setSent("已送出推演——正文会接着演，你可以在右边继续点下一步。");
  };

  if (!open || !sessionId) return null;

  return (
    <aside className="ih-drawer" role="dialog" aria-label="互动" aria-modal="false">
      {/* 2026-12-19（v3.31.1 复盘）：这里原来是 <header>——被 html.theme-yunbi header 的全局规则
          （rgba(2,6,23,0.74) 深色底 + blur）命中，抽屉头部变成一条黑带、副标题看不清。改用 div。 */}
      <div className="ih-head">
        <div className="min-w-0">
          <p className="ih-title">互 动</p>
          <p className="ih-sub">
            {activeName ? "点身体 · 写一句话 · 用物品 → 一起往下演" : "选一个人，点角色卡进互动页（你自己在最上面）"}
          </p>
        </div>
        <div className="ih-head-tools">
          {activeName && onOpenChat && activeName !== selfName && (
            <button type="button" className="ih-x ih-x-text" onClick={() => onOpenChat(activeName)} title="找 TA 传音">
              传音
            </button>
          )}
          {onOpenLegacy && (
            <button type="button" className="ih-x ih-x-text" onClick={onOpenLegacy} title="递帖、切磋、结盟、赠礼——旧的社交互动台">
              递帖切磋
            </button>
          )}
          <button type="button" className="ih-x" onClick={onClose} aria-label="收起互动">
            ✕
          </button>
        </div>
      </div>

      <div className="ih-body custom-scrollbar">
        {/* ─────────── ① 角色卡列表 ─────────── */}
        {!activeName && (
          <>
            {loading && <p className="ih-note">正在翻名录…</p>}
            {loadErr && <p className="ih-err" role="alert">{loadErr}</p>}
            <div className="ih-cards">
              {cards.map((c, idx) => {
                const g = genderOf(c.name);
                return (
                  <div key={c.name} className={`ih-card${idx === 0 ? " is-self" : ""}`} data-self={c.isSelf ? "1" : undefined}>
                    <HubAvatar name={c.name} sagaId={sagaId} />
                    <div className="ih-card-main">
                      <div className="ih-card-top">
                        <b className="ih-card-name">{c.name}</b> <small>{ageMark(sheets[c.name]?.age)}</small>
                        <span className={`ih-gender${g ? " is-known" : ""}`}>{bodyGenderLabel(g)}</span>
                        <span className="ih-tag">{c.tag}</span>
                      </div>
                      <div className="ih-card-sub">
                        {c.isSelf
                          ? "你自己——可以对自己身体做任何事（自慰也在内）"
                          : sheets[c.name]?.title || sheets[c.name]?.role || "点进去，看看 TA 的身体"}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="ih-enter"
                      aria-label={`进入互动页 ${c.name}`}
                      onClick={() => openCard(c.name)}
                    >
                      进入互动 ›
                    </button>
                  </div>
                );
              })}
              {!loading && cards.length <= 1 && (
                <p className="ih-note">名录里暂时只有你自己——再走一段、遇见新的人，他们就会出现在这里。</p>
              )}
            </div>
          </>
        )}

        {/* ─────────── ② 互动页 ─────────── */}
        {activeName && active && (
          <>
            <div className="ih-topbar">
              <button type="button" className="ih-back" onClick={() => { setActiveName(null); setGenderErr(""); setSent(""); }}>
                ‹ 返回角色卡
              </button>
              <div className="ih-who">
                <b>{activeName}</b> <small>{ageMark(sheets[activeName]?.age)}</small>
                <span className="ih-who-tag">{isSelf ? "我自己" : "互动对象"}</span>
                {gender && (
                  <span
                    className="ih-gender-badge"
                    title="性别由角色卡档案设定，如需修改请前往角色卡「编辑档案」"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      padding: "1px 8px",
                      borderRadius: 999,
                      border: "1px solid rgba(120, 98, 66, 0.35)",
                      backgroundColor: gender === "male" ? "#263847" : "#6e333a",
                      color: "#fff7ef",
                      fontSize: 11,
                      fontWeight: 600,
                    }}
                  >
                    {gender === "male" ? "男" : "女"}
                  </span>
                )}
              </div>
            <div className="ih-where">此刻：{placeLabel || "所在未详"}{timeLabel ? ` · ${timeLabel}` : ""}</div>
              {!isSelf && (
                <button
                  type="button"
                  className="ih-detail-btn"
                  onClick={() => setDetailOpen(true)}
                  title="详细互动：双修、结缘（道侣/师父/徒弟/兄弟姐妹/夫妻）、论道提升、索要、洞房大婚"
                >
                  ✦ 详细互动
                </button>
              )}
              <button
                type="button"
                className="ih-detail-btn"
                onClick={() => setAttireOpen(true)}
                title="衣装：逐件穿脱、松紧、塞入或取出体内物"
              >
                ✂ 衣装
              </button>
              <button
                type="button"
                className="ih-detail-btn ih-attack-btn"
                data-testid="hub-attack-btn"
                onClick={() => {
                  setAttackOpen(true);
                  setAttackForceNonce((v) => v + 1);
                }}
                title="攻击：与下方人偶部位联动，合并在「恶意」中发起攻击、压制或施加效果"
              >
                ⚔ 攻击
              </button>
            </div>

            {/* 来往就贴在角色卡旁（内嵌抽屉），攻击面板已合并至「恶意」并联动下方人偶部位 */}
            {!isSelf && (
              <MarketVerbPanel
                sessionId={sessionId}
                targetName={activeName}
                sagaId={sagaId}
                sheet={sheets[activeName] || null}
                forceCat={attackOpen ? "极端" : undefined}
                forceCatNonce={attackForceNonce}
                onIntent={(text) => onAct(text)}
                attackSlot={
                  <div className="mt-2 rounded-md border border-[#9b3a2c]/40 bg-[#f6ebe7] p-2" data-testid="malice-attack-panel">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <b className="text-[12px] text-[#7a281d]">⚔ 部位攻击 · 与人偶联动</b>
                      <span className="text-[10.5px] text-[#80554e]">
                        当前：{BODY_PARTS.find((p) => p.id === atkPart)?.label || atkPart}
                      </span>
                    </div>
                    <div className="mb-1.5 flex flex-wrap gap-1" role="group" aria-label="攻击部位">
                      {BODY_PARTS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setAtkPart(p.id)}
                          aria-pressed={atkPart === p.id}
                          className={`rounded border px-1.5 py-0.5 text-[10.5px] ${atkPart === p.id ? "border-[#9b3a2c] bg-[#9b3a2c] text-white" : "border-[#d4bbb5] bg-white text-[#5d3731]"}`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <div className="mb-1.5 flex flex-wrap gap-1" role="group" aria-label="攻击手法">
                      {[...ATTACK_METHODS, ...customMethods].map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setAtkMethod(m.id)}
                          aria-pressed={atkMethod === m.id}
                          title={m.desc}
                          className={`rounded border px-1.5 py-0.5 text-[10.5px] ${atkMethod === m.id ? "border-[#6e2217] bg-[#6e2217] text-white" : "border-[#d4bbb5] bg-white text-[#5d3731]"}`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={atkBusy || !!disabled}
                      onClick={async () => {
                        if (!sessionId || !activeName || atkBusy) return;
                        setAtkBusy(true);
                        setAtkResult(null);
                        try {
                          const res = await fetch("/api/game/world/attack", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ sessionId, with: activeName, partId: atkPart, methodId: atkMethod }),
                          }).then((r) => r.json());
                          if (!res?.ok) {
                            setAtkResult({ ok: false, text: res?.error || "此刻无法得手" });
                          } else {
                            setAtkResult({ ok: true, text: `已落手：${res.wound?.method || ""} ${res.wound?.partLabel || ""}（伤势与战录已更新）` });
                            notifyLedgerChanged("interact", activeName);
                            setStatusRev((v) => v + 1);
                          }
                        } catch {
                          setAtkResult({ ok: false, text: "网络不稳，未能发起攻击" });
                        } finally {
                          setAtkBusy(false);
                        }
                      }}
                      className="w-full rounded bg-[#8b2c1f] px-2 py-1 text-[11.5px] font-medium text-white hover:bg-[#702217] disabled:opacity-50"
                    >
                      {atkBusy ? "出手中…" : `对${activeName}的「${BODY_PARTS.find((p) => p.id === atkPart)?.label || atkPart}」下手`}
                    </button>
                    {atkResult && (
                      <p role="status" className={`mt-1 text-[11px] ${atkResult.ok ? "text-[#2c5c3e]" : "text-[#9b3a2c]"}`}>
                        {atkResult.text}
                      </p>
                    )}
                  </div>
                }
              />
            )}

            {/* 面对面 · 说话（v3.32.0）：互动本身是面对面——右边说的话与身体互动一样，推演全部演在正文；远程才用「传音」 */}
            {!isSelf && (
              <InteractionTalk
                actorName={selfName}
                targetName={activeName}
                sagaId={sagaId}
                sheet={sheets[activeName] || null}
                near={present.includes(activeName)}
                placeLabel={placeLabel}
                timeLabel={timeLabel}
        items={splitBags(items, [selfName, meName || ""], activeName).mine.map((it) => it.name)}
        bag={items}
        places={places}
                disabled={!!disabled}
                onSpeak={(intent) => {
                  onAct(intent);
                }}
                onOpenRemote={onOpenChat ? () => onOpenChat(activeName) : undefined}
              />
            )}

            {genderErr && <p className="ih-err" role="alert">{genderErr}</p>}

            {!gender && (
              <div className="ih-gate">
                <p className="ih-gate-title">还没确认{activeName}的性别</p>
                <p className="ih-gate-sub">
                  {genderProbing
                    ? "正在据角色档案核对性别……核对不出来时，点下面任一按钮手动确认。"
                    : "角色卡上还没写清性别——不知道就先不显示身体素材；确认之后就会出现对应的模特，之后还能再改。"}
                </p>
                <div className="ih-gate-btns">
                  <button type="button" disabled={genderBusy} onClick={() => void confirmGender("female")}>确认是女角色</button>
                  <button type="button" disabled={genderBusy} onClick={() => void confirmGender("male")}>确认是男角色</button>
                </div>
              </div>
            )}

            {gender && model && (
              <>
                <div className="ih-figrow">
                  <div className="ih-figcol">
                    <div className="ih-fig-tools">
                      <div className="bm-seg" role="group" aria-label="模特朝向">
                        <button type="button" aria-pressed={side === "front"} className={side === "front" ? "is-on" : ""} onClick={() => setSide("front")}>正面</button>
                        <button type="button" aria-pressed={side === "back"} className={side === "back" ? "is-on" : ""} onClick={() => setSide("back")}>背面</button>
                      </div>
                      <div className="bm-seg bm-seg-view" role="group" aria-label="假人视图">
                        <button
                          type="button"
                          aria-pressed={useMannequin3d}
                          className={useMannequin3d ? "is-on" : ""}
                          onClick={() => { setBody3dFailed(false); setBody3dPref(true); }}
                        >3D</button>
                        <button
                          type="button"
                          aria-pressed={!useMannequin3d}
                          className={!useMannequin3d ? "is-on" : ""}
                          onClick={() => setBody3dPref(false)}
                        >平面</button>
                      </div>
                    </div>
                    <div
                      className={`bm-stage${pickMode ? " is-picking" : ""}${useMannequin3d ? " is-3d" : ""}`}
                      data-figure-3d={useMannequin3d ? "1" : "0"}
                      data-figure-fallback={body3dFailed ? "1" : "0"}
                    >
                      {useMannequin3d && (
                        <BodyMannequin3D
                          key={activeName}
                          attire={sheets[activeName]?.attire}
                          gender={gender}
                          side={side}
                          pins={pins}
                          viewBox={model.viewBox}
                          selectedKey={selectedKey}
                          customMarkers={customOnView}
                          customId={customId}
                          draftPos={draftPos}
                          onPickKey={pickZone}
                          onPickCustom={(id) => { setCustomId(id); setZone(null); }}
                          onFail={() => setBody3dFailed(true)}
                        />
                      )}
                      <svg
                        ref={svgRef}
                        viewBox={model.viewBox}
                        className="bm-svg"
                        role="img"
                        aria-label={`${gender === "female" ? "女性" : "男性"}人体模特（${side === "front" ? "正面" : "背面"}）`}
                        onClick={onSvgClick}
                      >
                        {useMannequin3d ? (
                          // 3D 模式：svg 只做自定义落点的透明拾取层（点它时由 onSvgClick 换算回旧 viewBox 坐标）。
                          <rect x="-2000" y="-2000" width="6000" height="6000" fill="transparent" />
                        ) : (
                          <>
                            {model.parts.map((part) =>
                              part.paths.map((d, i) => (
                                <path
                                  key={`${part.slug}-${i}`}
                                  d={d}
                                  data-slug={part.slug}
                                  className={`bm-part${selectedKey === zoneKeyForSlug(part.slug) ? " is-on" : ""}`}
                                />
                              )),
                            )}
                            {pins.map((pin) => (
                              <g
                                key={pin.key}
                                className={`bm-pin${selectedKey === pin.key ? " is-on" : ""}`}
                                role="button"
                                aria-label={`模特 ${pin.label}`}
                                onClick={(ev) => {
                                  if (pickMode) return;
                                  ev.stopPropagation();
                                  pickZone(pin.key);
                                }}
                              >
                                <circle cx={pin.x} cy={pin.y} r={26} />
                                <title>{pin.label}</title>
                              </g>
                            ))}
                            {customOnView.map((z) => (
                              <g
                                key={z.id}
                                className={`bm-pin bm-pin-custom${customId === z.id ? " is-on" : ""}`}
                                role="button"
                                aria-label={`自定义 ${z.name}`}
                                onClick={(ev) => {
                                  if (pickMode) return;
                                  ev.stopPropagation();
                                  setCustomId(z.id);
                                  setZone(null);
                                }}
                              >
                                <circle cx={z.x} cy={z.y} r={24} />
                                <title>{z.name}</title>
                              </g>
                            ))}
                            {pickMode && draftPos && <circle cx={draftPos.x} cy={draftPos.y} r={22} className="bm-pick-preview" />}
                          </>
                        )}
                      </svg>
                    </div>
                    <div className="bm-cap">{pickMode ? `现在点${useMannequin3d ? "3D 假人" : "模特"}身上的任意一处…` : isSelf ? "点自己身上的任意位置" : `点${activeName}身上的任意位置`}</div>
                  </div>

                  <div className="ih-quick">
                    <AttireStatusBar
                      attire={sheets[activeName]?.attire}
                      className="asb-ih"
                      emptyText={isSelf ? "你身上没有束缚、体内物、痕迹与伤势。" : `${activeName}身上没有束缚、体内物、痕迹与伤势。`}
                    />
                    <div className="bm-label">快 捷 部 位</div>
                    <div className="bm-row">
                      {quickKeys.map((k) => (
                        <button
                          type="button"
                          key={k}
                          className={`bm-chip${zone === k ? " is-on" : ""}`}
                          aria-label={`部位 ${zoneLabelForKey(k)}`}
                          aria-pressed={zone === k}
                          onClick={() => pickZone(k)}
                        >
                          {zoneLabelForKey(k)}
                        </button>
                      ))}
                    </div>
                    {activeName && (
                      <div className="ih-quick-ava" data-quick-avatar={activeName}>
                        <HubAvatar name={activeName} sagaId={sagaId} size={112} />
                        <div className="ih-quick-ava-meta">
                          <span className="ih-quick-ava-name">{activeName}</span>
              <span className="ih-quick-ava-cap">{isSelf ? "你自己此刻的模样 · 点身上的任意部位或部位名" : "此刻的模样 · 点身上的任意部位或部位名下手"}</span>
                        </div>
                      </div>
                    )}
                    {/* 已按要求移除多余的男女部位提示告示 */}
                    {customForGender.length > 0 && (
                      <>
                        <div className="bm-label ih-mt">我 的 自 定 义</div>
                        <div className="bm-row">
                          {customForGender.map((z) => (
                            <span key={z.id} className="ih-czwrap">
                              <button
                                type="button"
                                className={`bm-chip${customId === z.id ? " is-on" : ""}`}
                                onClick={() => { setSide(z.side); setCustomId(z.id); setZone(null); }}
                              >
                                {z.name}
                              </button>
                              <button type="button" className="bm-custom-del" aria-label={`删除自定义部位 ${z.name}`} onClick={() => deleteCustom(z.id)}>
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* 选中后的一句 / 快捷语义 */}
                {selHint ? (
                  <div className="bm-hint" role="status">
                    <div className="bm-hint-label">{selHint.label}</div>
                    <p>{adjustedHint}</p>
                    <div className="bm-actions">
                      <button type="button" className="bm-go bm-go-ghost" onClick={() => setCustomText(adjustedHint || "")}>
                        就这么说
                      </button>
                      <button type="button" className="bm-link" onClick={() => { setZone(null); setCustomId(null); }}>
                        取消选中
                      </button>
                    </div>
                  </div>
                ) : (
            <p className="ih-note">点模特身上任意一处，或点上面的部位名——先选个落点；也可以直接在下面写一句。</p>
                )}

                {/* 自定义部位编辑器 */}
                <div className="bm-custom">
                  <div className="bm-custom-head">
                    <span className="bm-label">自 定 义 部 位</span>
                    <button type="button" className="bm-link" onClick={openEditor} aria-expanded={editorOpen}>
                      {editorOpen ? "收起" : "＋ 自定义部位"}
                    </button>
                  </div>
                  {editorOpen && (
                    <div className="bm-editor">
                      <div className="bm-editor-row">
                        <input
                          type="text"
                          aria-label="自定义部位名称"
                          placeholder="起个名字（如：后颈）"
                          maxLength={12}
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                        />
                        <button
                          type="button"
                          className={`bm-pickbtn${pickMode ? " is-on" : ""}`}
                          onClick={() => { setPickMode((v) => !v); setEditorErr(""); }}
                        >
                          {pickMode ? "现在点模特…" : draftPos ? "重新点位置" : "在模特上点位置"}
                        </button>
                      </div>
                      <textarea
                        aria-label="自定义部位文案"
                        placeholder="要对 {n} 做什么（可留空，用默认句）"
                        maxLength={160}
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                      />
                      <div className="bm-editor-foot">
                        <span className="bm-pos-note">{draftPos ? `落点：${draftPos.side === "front" ? "正面" : "背面"}（${draftPos.x}, ${draftPos.y}）` : "还没选落点"}</span>
                        <button type="button" className="bm-link" onClick={saveEditor}>保存部位</button>
                      </div>
                      {editorErr && <p className="bm-err">{editorErr}</p>}
                    </div>
                  )}
                </div>

                {/* 提示词 + 物品 + 推演 */}
                <div className="ih-composer">
                  <label className="ih-field">
                    <span className="bm-label">想做些什么（写一句短句也行）</span>
                    <textarea
                      aria-label="输入提示词"
                      rows={2}
                      maxLength={400}
                      value={customText}
                      onChange={(e) => setCustomText(e.target.value)}
                      placeholder="说一句，或写下此刻想做的事…"
                    />
                  </label>
                  {gender === "male" && /小穴|玉门|花径|桃源|阴道|蜜穴|花穴|阴户|骚穴|嫩穴|淫穴|阴唇|花唇|阴蒂|花珠/.test(customText) && (
                    <p className="ih-fix">已按性别修正：{adaptBodyTextForGender(customText, gender)}</p>
                  )}
                  <div className="ih-row2">
                    <label className="ih-field ih-itemfield">
                      <span className="bm-label">使用物品（可选）</span>
                      <select aria-label="使用物品" value={itemName} onChange={(e) => setItemName(e.target.value)}>
                        <option value="">— 不用物品 —</option>
                      {items.filter((it) => it && it.name).map((it, idx) => (
                        <option key={`${it.name}-${idx}`} value={it.name}>
                            {it.name}{it.quantity && it.quantity > 1 ? ` ×${it.quantity}` : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="button" className="bm-link ih-savequick" onClick={saveQuickText} disabled={!customText.trim()}>
                      存为快捷语
                    </button>
                  </div>
                  {quickTexts.length > 0 && (
                    <div className="bm-row ih-quicktexts" aria-label="快捷语义">
                      {quickTexts.map((t) => (
                        <button
                          type="button"
                          key={t}
                          className={`ih-qchip${customText === t ? " is-on" : ""}`}
                          title={t}
                          onClick={() => setCustomText(t)}
                        >
                          {t.length > 12 ? `${t.slice(0, 12)}…` : t}
                        </button>
                      ))}
                    </div>
                  )}
                  {/* v3.64.0：内心里的推演稿不给人看——保留节点只为旧测试取文本，界面上隐藏 */}
                  <div className="ih-preview" hidden aria-hidden="true">
                    <div className="bm-label">将交给推演的一段话（只是意图，不是既定事实）</div>
                    <p className="ih-preview-text">{intent || "（先点一个部位，或写一句提示词，或选一件物品，才能推演）"}</p>
                  </div>
                  <p className="ih-note">推演会带上此刻所在：{placeLabel || "所在未详"}{timeLabel ? ` · ${timeLabel}` : ""}（跟着正文实时更新）。</p>
                  <div className="bm-actions">
                    <button type="button" className="bm-go ih-submit" disabled={!intent || !!disabled} onClick={submit}>
                      推演这一步
                    </button>
                    {sent && <span className="ih-sent" role="status">{sent}</span>}
                  </div>
                  {disabled && <p className="ih-note">正文正在生成中——等这一轮落定，再推演下一步。</p>}
                </div>
              </>
            )}
          </>
        )}
        {/* P1 全端一体化：互动抽屉内直接同源推演，原文直接写入主正文河 */}
        {activeName && (
          <ScenePlayBar
            sessionId={sessionId}
            tone="paper"
            target={activeName}
            sceneLabel={isSelf ? "此刻自处" : `互动 · ${activeName}`}
            quickPrompts={
              isSelf
                ? ["静下来察觉自己身体状态", "整理衣着调整呼吸"]
                : [`逼近试探${activeName}`, `冷笑挑衅${activeName}`, `低声跟${activeName}说句话`]
            }
            placeholder={isSelf ? "输入此刻你想做的事（同步写入主正文）…" : `输入想对${activeName}做的事（同步写入主正文）…`}
            onTurnDone={() => { setStatusRev((v) => v + 1); notifyLedgerChanged("relation"); }}
          />
        )}
      </div>
        {detailOpen && activeName && !isSelf && (
          <DetailedInteraction
            sessionId={sessionId}
            sagaId={sagaId}
            targetName={activeName}
            onClose={() => setDetailOpen(false)}
          />
        )}
        {attireOpen && activeName && (
          <AttirePanel
            key={activeName}
            sessionId={sessionId}
            sagaId={sagaId}
            targetName={activeName}
            gender={gender || "female"}
            isSelf={isSelf}
            onAct={(text) => {
              return onAct(text, { commitOutfit: true });
            }}
            onClose={() => { setAttireOpen(false); setStatusRev((v) => v + 1); }}
          />
        )}
      </aside>
  );
}
