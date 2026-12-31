"use client";

/**
 * ChatCenter —— 传音往来（微信式）
 *
 * 用户定调（2026-11-17）：
 *   「打开其聊天界面，头像+聊天信息，整体做成一个我们的聊天系统平台，微信一样的」
 *   「人与人需要加上传音符聊天才能互相聊天，npc 也是，需要主动提出交互（交互界面的）」
 *   「到别人界面看到信息是他的聊天记录」
 *   「聊天记录是可以看的」「聊出来的事情当个事记住」
 *
 * 三块：
 *   左列  — 会话列表（头像 / 最后一条 / 未读点）+ 待处理的名帖申请
 *   右列  — 这段对话的完整记录（不分轮、可一直往上翻）+ 输入
 *   顶部  — 传音符是什么（按世界观叫），以及「跟谁通了」这件事不是自动的
 *
 * 硬约束（与接口一致）：
 *   ① 没互加不能发：输入框直接禁用并说明原因，不让你写完才被拒；
 *   ② 一次谈完：推进一次会把这件事说完（多句 + 收尾），谈完就不能再发；
 *   ③ 可以不回：有「先不理他」；
 *   ④ 记录只增不删：翻得到最早的每一句。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { shouldSendOnKey } from "@/core/game/action-input";
import { NameGlyph } from "@/components/game/NameGlyph";
import { Icon } from "@/components/ui/icons";
import { gameAudio } from "./game-audio";
import { WorldFeed } from "./WorldFeed";

interface Msg {
  id: string;
  from: string;
  round: number;
  text: string;
  by: "player" | "npc" | "world";
  closing?: boolean;
}

interface Session {
  id: string;
  kind: "dm" | "group";
  title: string;
  partner?: string;
  members: string[];
  lastText: string;
  lastRound: number;
  unread: number;
  status: "awaiting" | "open" | "closed";
  resolved: boolean;
  waiting: boolean;
  canSend: boolean;
  topic: string;
}

interface Doc {
  id: string;
  with: string;
  kind: "dm" | "group";
  members: string[];
  topic: string;
  intent: string;
  status: Session["status"];
  messages: Msg[];
  resolved: boolean;
  resolution?: "agreed" | "refused" | "clarified";
  silenceReason?: string;
  lastRound?: number;
}

interface Props {
  open: boolean;
  sessionId: string | null;
  sagaId: string;
  /** 人物卡点进来时，直接打开这个人的会话 */
  initialWith?: string;
  /** 当前正文回合：用来判"信到没到"（寄出的信要过两回合才送到） */
  currentRound?: number;
  /** v3.86.0：正文累计回合数，给内嵌的「世界动静」刷新用（传音与世界动静同一抽屉） */
  refreshKey?: number;
  onClose: () => void;
  /** v3.43.0：从传音直接跳去他的互动页（详细互动在互动页里）——传音与互动互通 */
  onOpenInteract?: (who: string) => void;
}

interface InFlightChat {
  streaming: string;
  from: string;
  mine: Msg;
}

const IN_FLIGHT = new Map<string, InFlightChat>();
const FLIGHT_SUBS = new Set<() => void>();
const notifyFlight = () => { for (const fn of FLIGHT_SUBS) fn(); };
const flightKey = (sid: string, peer: string) => `${sid}::${peer}`;

/**
 * 头像：有立绘用立绘，没有就用姓氏色块（不编造长相）。
 *
 * 2026-11-30：无图态从"一个灰字"升级成**色块 + 姓**（同名同色）。
 * 聊天窗一屏几十个头像，全靠首字容易糊成一片；颜色把人和人分开。
 */
function Avatar({ name, sagaId, size = 34 }: { name: string; sagaId: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  /** 面板每次打开都探一次最新图：刚画完的立绘不该被 404 的旧缓存挡回去 */
  const bust = useRef(Date.now()).current;
  const url = `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}&v=${bust}`;
  return (
    <span className="zc-ava" style={{ width: size, height: size }} title={name}>
      {failed || !name ? (
        <NameGlyph name={name || "？"} kind="person" shape="circle" size={Math.max(11, Math.round(size * 0.4))} />
      ) : (
        <img src={url} alt={name} onError={() => setFailed(true)} />
      )}
    </span>
  );
}

/** 群头像：叠两个成员的小头像，一眼和私聊分开 */
function GroupAvatar({ members, sagaId, size = 34 }: { members: string[]; sagaId: string; size?: number }) {
  return (
    <span className="zc-ava zc-ava-g" style={{ width: size, height: size }}>
      <span className="zc-ava-g-cell"><Avatar name={members[0] || "？"} sagaId={sagaId} size={Math.round(size * 0.58)} /></span>
      <span className="zc-ava-g-cell"><Avatar name={members[1] || "？"} sagaId={sagaId} size={Math.round(size * 0.58)} /></span>
    </span>
  );
}

export function ChatCenter({ open, sessionId, sagaId, initialWith, currentRound, refreshKey, onClose, onOpenInteract }: Props) {
  /** 输入法组合态（2026-11-28）：打「（」时上屏的 Enter 不是发送键 */
  const composingRef = useRef(false);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [active, setActive] = useState<string>(initialWith || "");
  // v3.86.0：「世界动静」不再外显在页面右侧，而是传音抽屉内部的一个页签（默认仍打开会话列表）
  const [view, setView] = useState<"chat" | "feed">("chat");
  const [backstageCount, setBackstageCount] = useState<number>(0);
  useEffect(() => { if (open) setView("chat"); }, [open]);
  useEffect(() => {
    if (!open || !sagaId || !sessionId) return;
    let alive = true;
    fetch(`/api/game/world/feed?sagaId=${encodeURIComponent(sagaId)}&sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (alive && d?.ok && Array.isArray(d.scenes)) setBackstageCount(d.scenes.length);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [open, sagaId, sessionId, refreshKey]);
  const [known, setKnown] = useState<string[]>([]);
  const [incoming, setIncoming] = useState<Array<{ id: string; from: string; round: number; ticket: string }>>([]);
  const [contacts, setContacts] = useState<string[]>([]);
  const [present, setPresent] = useState<string[]>([]);
  const [cooldowns, setCooldowns] = useState<Record<string, number>>({});
  const [acquaintReason, setAcquaintReason] = useState("");
  const [me, setMe] = useState("");
  const [ticketLabel, setTicketLabel] = useState("传音符");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<null | "send" | "pull" | "skip" | "link" | "load">(null);
  const [msg, setMsg] = useState<string | null>(null);
  /** v3.58.0 托人传音打听：托当前对话的人向另一位相识的人传音问一句，每轮至多 1 次 */
  const [askOpen, setAskOpen] = useState(false);
  const [askTo, setAskTo] = useState("");
  const [askQ, setAskQ] = useState("");
  const [askBusy, setAskBusy] = useState(false);
  const [askRes, setAskRes] = useState<null | { via: string; to: string; ask: string; answer: string; question: string }>(null);
  const [askErr, setAskErr] = useState("");
  /** 建群：选人 → 说第一句 → 群聊直接开张（2026-12-05 用户：传音要像微信/QQ） */
  const [showGroup, setShowGroup] = useState(false);
  const [groupPick, setGroupPick] = useState<string[]>([]);
  const [groupText, setGroupText] = useState("");
  const [pendingFrom, setPendingFrom] = useState<string[]>([]);
  const [openingInbound, setOpeningInbound] = useState<string | null>(null);
  const [unreadCleared, setUnreadCleared] = useState<Record<string, boolean>>({});
  const [, setFlightTick] = useState(0);
  const activeRef = useRef(active);
  activeRef.current = active;
  const openRef = useRef(open);
  openRef.current = open;
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const cb = () => setFlightTick((n) => n + 1);
    FLIGHT_SUBS.add(cb);
    return () => { FLIGHT_SUBS.delete(cb); };
  }, []);

  useEffect(() => {
    setAskOpen(false); setAskTo(""); setAskQ(""); setAskRes(null); setAskErr("");
  }, [active]);

  const sendAsk = async () => {
    const q = askQ.trim();
    if (!q || !askTo || askBusy || !active) return;
    setAskBusy(true); setAskErr(""); setAskRes(null);
    try {
      const r = await fetch("/api/game/world/relay-ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, via: active, to: askTo, question: q }),
      }).then((x) => x.json());
      if (!r?.ok) { setAskErr(r?.error || "没递出去"); return; }
      setAskRes({ via: r.via, to: r.to, ask: r.ask, answer: r.answer, question: r.question });
      setAskQ("");
    } catch { setAskErr("网络不稳，传音没递出去。"); } finally { setAskBusy(false); }
  };

  const reload = async (withName?: string) => {
    if (!sessionId) return;
    const q = withName ? `&with=${encodeURIComponent(withName)}` : "";
    const res = await fetch(`/api/game/world/thread?sessionId=${encodeURIComponent(sessionId)}${q}`);
    const d = await res.json().catch(() => null);
    if (!d?.ok) return;
    setSessions((d.sessions || []) as Session[]);
    setKnown((d.known || []) as string[]);
    setIncoming((d.incoming || []) as any[]);
    setContacts((d.contacts || []) as string[]);
    setPresent((d.present || []) as string[]);
    setCooldowns((d.cooldowns || {}) as Record<string, number>);
    setMe(d.me || "");
    setTicketLabel(d.labels?.ticket || "传音符");
    setPendingFrom((d.pendingFrom || []) as string[]);
    if (withName) {
      // v3.37.0：从别处（传音栏/人物卡）点「查看完整传音」进来时，选中的会话也要跟着换，
      // 否则 active 还停在上一处，下面第二个 effect 又会把 doc 拉回旧的那个人。
      setActive(withName);
      const list = (d.detail || []) as Doc[];
      setDoc(list[0] || null);
      const t = (d.sessions || []).find((s: Session) => s.title === withName || s.partner === withName);
      if (t) {
        setUnreadCleared((prev) => ({ ...prev, [t.id]: true }));
        setSessions((prev) => prev.map((s) => (s.id === t.id ? { ...s, unread: 0 } : s)));
        void markRead(t.id);
      }
    } else {
      const first = (d.sessions || [])[0] as Session | undefined;
      if (!active && first) setActive(first.title);
    }
  };

  const markRead = async (threadId: string) => {
    if (!sessionId) return;
    await fetch("/api/game/world/thread", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, action: "read", threadId }),
    }).catch(() => null);
  };

  useEffect(() => {
    if (!open || !sessionId) return;
    let alive = true;
    setMsg(null);
    if (initialWith) setActive(initialWith);
    setBusy("load");
    (async () => {
      try {
        await reload(initialWith || undefined);
      } finally {
        if (alive) setBusy(null);
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sessionId, initialWith]);

  // 切会话：拉这个人的完整记录
  useEffect(() => {
    if (!open || !sessionId || !active) return;
    if (doc?.with === active) return;
    let alive = true;
    (async () => {
      try {
        await reload(active);
      } finally {
        if (alive) setBusy((b) => (b === "load" ? null : b));
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sessionId, active]);

  // 新消息滚到底：聊天窗停在最新一句，不让人自己找
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [doc?.messages?.length, doc?.id]);

  // 懒生成主动消息：点开亮红点的人时才由 LLM 按人设现写人话
  useEffect(() => {
    if (!open || !sessionId || !active) return;
    if (!pendingFrom.includes(active) || openingInbound === active) return;
    let alive = true;
    setOpeningInbound(active);
    (async () => {
      try {
        await fetch("/api/game/world/thread", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, action: "open_inbound", with: active }),
        });
        if (alive) await reload(active);
      } finally {
        if (alive) setOpeningInbound((cur) => (cur === active ? null : cur));
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sessionId, active, pendingFrom]);

  const post = async (payload: Record<string, unknown>) => {
    if (!sessionId) return null;
    const res = await fetch("/api/game/world/thread", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, ...payload }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok || !d?.ok) {
      setMsg(d?.error || "没成功");
      return null;
    }
    return d;
  };

  const linked = useMemo(() => (active ? contacts.includes(active) : false), [contacts, active]);
  /** v3.37.0 相识即可传音：删掉「递帖/互加」这道门 */
  const knownSet = useMemo(
    () => new Set((known || []).map((n) => String(n || "").trim()).filter(Boolean)),
    [known]
  );
  const isGroupActive = useMemo(
    () => doc?.kind === "group" || sessions.some((s) => s.title === active && s.kind === "group"),
    [doc?.kind, sessions, active]
  );
  const coLocated = useMemo(() => (active ? present.includes(active) : false), [present, active]);
  const acquainted = !!active && (linked || coLocated || knownSet.has(active));
  // v3.37.0：不再拿「互加 / 递帖 / 当面」当写字的门槛——能打开这个会话，就能回一句；回不回由对方定。
  const canWrite = !!active && (isGroupActive || acquainted || !!doc || sessions.some((s) => s.title === active));

  const activeFlight = sessionId && active ? IN_FLIGHT.get(flightKey(sessionId, active)) : undefined;
  const activeSending = !!activeFlight;

  if (!open || !sessionId) return null;

  const send = async () => {
    const t = text.trim();
    const targetPeer = active;
    if (!t || !targetPeer || !sessionId) return;
    const key = flightKey(sessionId, targetPeer);
    if (IN_FLIGHT.has(key) || busy === "link") return;

    setMsg(null);
    setText("");
    const mine: Msg = {
      id: `tmp-${Date.now()}`,
      from: me || "你",
      round: doc?.lastRound || 0,
      text: t,
      by: "player",
    };
    const isGroup = isGroupActive;
    setDoc((prev) =>
      prev && prev.with === targetPeer
        ? { ...prev, messages: [...prev.messages, mine] }
        : { id: "tmp", with: targetPeer, kind: isGroup ? "group" : "dm", members: [me, targetPeer], topic: "", intent: "chat", status: "open", messages: [mine], resolved: false }
    );
    IN_FLIGHT.set(key, { streaming: "", from: "", mine });
    notifyFlight();

    try {
      const res = await fetch("/api/game/world/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isGroup
          ? { sessionId, with: targetPeer, group: targetPeer, text: t }
          : { sessionId, with: targetPeer, text: t }),
      });
      if (!res.ok || !res.body) {
        const d = await res.json().catch(() => null);
        if (activeRef.current === targetPeer) setMsg(d?.error || "没发出去");
        IN_FLIGHT.delete(key);
        notifyFlight();
        if (openRef.current && activeRef.current === targetPeer) await reload(targetPeer);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let acc = "";
      let curFrom = "";
      let terminal = false;
      const handleEvent = async (line: string) => {
        if (!line.startsWith("data:")) return;
        let evt: any = null;
        try {
          evt = JSON.parse(line.slice(5).trim());
        } catch {
          return;
        }
        if (evt.type === "token") {
          if (evt.from && evt.from !== curFrom) {
            acc = "";
            curFrom = evt.from;
          }
          acc += evt.content;
          const fl = IN_FLIGHT.get(key);
          if (fl) {
            fl.streaming = acc;
            fl.from = curFrom;
            notifyFlight();
          }
        } else if (evt.type === "warn") {
          if (activeRef.current === targetPeer) setMsg(evt.content || "这句没存上。");
        } else if (evt.type === "error") {
          terminal = true;
          IN_FLIGHT.delete(key);
          notifyFlight();
          if (activeRef.current === targetPeer) setMsg(evt.error || evt.content || "传音未送达");
          if (openRef.current && activeRef.current === targetPeer) await reload(targetPeer);
        } else if (evt.type === "letter") {
          terminal = true;
          IN_FLIGHT.delete(key);
          notifyFlight();
          if (activeRef.current === targetPeer) setMsg(evt.notice || "信已寄出，稍后送达。");
          if (openRef.current && activeRef.current === targetPeer) await reload(targetPeer);
        } else if (evt.type === "silent") {
          terminal = true;
          IN_FLIGHT.delete(key);
          notifyFlight();
          if (activeRef.current === targetPeer) {
            setMsg(`${evt.from || targetPeer}没有回复：${evt.reason || "他冷着脸不想理你"}`);
          }
          if (openRef.current && activeRef.current === targetPeer) await reload(targetPeer);
        } else if (evt.type === "done") {
          terminal = true;
          IN_FLIGHT.delete(key);
          notifyFlight();
          gameAudio.playSfx("chat");
          if (openRef.current && activeRef.current === targetPeer) await reload(targetPeer);
        }
      };
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop() || "";
        for (const p of parts) await handleEvent(p.trim());
      }
      if (buf.trim()) await handleEvent(buf.trim());
      if (!terminal) {
        if (activeRef.current === targetPeer) setMsg("传音中途断开，请重试。");
        if (openRef.current && activeRef.current === targetPeer) await reload(targetPeer);
      }
    } catch {
      if (activeRef.current === targetPeer) setMsg("网断了，这句没回。");
      if (openRef.current && activeRef.current === targetPeer) await reload(targetPeer);
    } finally {
      IN_FLIGHT.delete(key);
      notifyFlight();
    }
  };

  /** 建群：后端 send(kind=group) 一次完成「建线程 + 第一句」，至少三个人（我 + 两位） */
  const createGroup = async () => {
    if (groupPick.length < 2 || busy) return;
    setBusy("link");
    const name = `群聊 · ${groupPick.slice(0, 2).join("、")}${groupPick.length > 2 ? "等" : ""}`;
    try {
      const d = await post({
        action: "send",
        kind: "group",
        with: name,
        members: groupPick,
        text: groupText.trim() || "都在吗？",
      });
      if (d) {
        setShowGroup(false);
        setGroupPick([]);
        setGroupText("");
        setActive(name);
        await reload(name);
        setMsg("群聊开张了。下一轮他们会各自接话。");
      }
    } finally {
      setBusy(null);
    }
  };

  /**
   * 只要选定一个人就能写（2026-11-26）：聊天不锁窗，寄信也不需要先通传音。
   *
   * 2026-11-28 改口径：远近只决定「传音（即时）」还是「寄信（按脚程）」，
   * 不决定「能不能开口」，也**不制造等待**——寄出去就结束了，回信是他自己的事。
   */
  // 群聊/同地/门禁状态已在上方 early return 前计算完毕（避免 React #310 Hook 顺序错乱）

  /** 左列：相识但还没单开会话的人（像微信通讯录，点开就能说——不必先递帖） */
  const norm = (s: string) => s.replace(/\s+/g, "");
  const sessionNames = new Set(
    sessions.flatMap((s) => [s.title, s.partner || ""]).filter(Boolean).map(norm)
  );
  const freshContacts = known
    .filter((n) => !!n && n !== me && !sessionNames.has(norm(n)))
    .slice(0, 40);
  const groupCandidates = known.filter((n) => !!n && n !== me).slice(0, 40);

  return (
    <div className="zc-mask" onClick={onClose}>
      <div className="zc-panel" onClick={(e) => e.stopPropagation()}>
        <header className="zc-head">
          <div className="min-w-0">
            <p className="zc-title">传 音</p>
            <p className="zc-sub">
              私聊 · 群聊；相识即可传音——回不回、理不理，由对方自己定
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="zc-modes" role="tablist" aria-label="传音视图">
              <button
                type="button"
                role="tab"
                aria-selected={view === "chat"}
                className={`zc-mode${view === "chat" ? " on" : ""}`}
                onClick={() => setView("chat")}
              >
                传音
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === "feed"}
                aria-label="幕后"
                className={`zc-mode${view === "feed" ? " on" : ""}`}
                onClick={() => setView("feed")}
                style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
              >
                <Icon name="ear" size={13} />
                <span>幕后</span>
                {backstageCount > 0 && (
                  <span
                    data-testid="backstage-tab-count"
                    style={{
                      display: "inline-flex",
                      minWidth: 16,
                      height: 16,
                      padding: "0 4px",
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: 999,
                      fontSize: 10,
                      fontWeight: 700,
                      lineHeight: 1,
                      background: view === "feed" ? "rgba(255,255,255,0.22)" : "rgba(155,58,44,0.14)",
                      color: view === "feed" ? "#fff" : "#9B3A2C",
                    }}
                  >
                    {backstageCount}
                  </span>
                )}
              </button>
            </div>
            {view === "chat" && (
              <button className="zc-btn" onClick={() => { setShowGroup(true); setGroupPick([]); }} disabled={!!busy} title="选人开群">
                <span className="zc-btn-plus">+</span> 开群
              </button>
            )}
            <button className="zc-x" onClick={onClose} title="收起（消息不会丢）">✕</button>
          </div>
        </header>

        {showGroup && (
          <div className="zc-pop-mask" onClick={() => setShowGroup(false)}>
            <div className="zc-pop" onClick={(e) => e.stopPropagation()}>
              <div className="zc-pop-h">
                <p className="zc-pop-t">开一个群聊</p>
                <p className="zc-pop-s">只列相识的人；至少选两位，第一句发出即开张。</p>
              </div>
              <div className="zc-pop-grid">
                {groupCandidates.map((n) => {
                    const on = groupPick.includes(n);
                    return (
                      <button
                        key={n}
                        className={`zc-pick${on ? " on" : ""}`}
                        disabled={!!busy}
                        onClick={() => setGroupPick((p) => (on ? p.filter((x) => x !== n) : [...p, n]))}
                        title={on ? "再点一下移出" : "选进群"}
                      >
                        <Avatar name={n} sagaId={sagaId} size={46} />
                        <span className="zc-pick-n">{n}</span>
                        <i className="zc-pick-tick">✓</i>
                      </button>
                    );
                  })}
                {groupCandidates.length === 0 && (
                  <p className="zc-empty">还没有相识的人。</p>
                )}
              </div>
              {groupCandidates.length > 0 && groupCandidates.length < 2 && (
                <p className="zc-pop-note">
                  群聊至少要两位相识的人；先在故事里多遇见几个人吧。
                </p>
              )}
              <div className="zc-pop-foot">
                <input
                  className="zc-field"
                  value={groupText}
                  placeholder="第一句说什么？（默认：都在吗？）"
                  maxLength={200}
                  disabled={!!busy}
                  onChange={(e) => setGroupText(e.target.value)}
                />
                <button className="zc-btn on" disabled={groupPick.length < 2 || !!busy} onClick={() => void createGroup()}>
                  {groupPick.length < 2 ? `还差 ${2 - groupPick.length} 人` : `开群（${groupPick.length + 1} 人）`}
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="zc-body">
          {view === "feed" ? (
            <div className="zc-feedwrap" role="tabpanel" aria-label="幕后">
              <WorldFeed
                embedded
                sagaId={sagaId}
                sessionId={sessionId}
                refreshKey={refreshKey}
                onSceneCountChange={setBackstageCount}
                onOpenChat={(name) => { setView("chat"); setActive(name); setMsg(null); }}
              />
            </div>
          ) : (
          <>
          {/* 左：会话 + 通讯录（微信式：永远有人可点，不做空盒子） */}
          <aside className="zc-list">
            {sessions.length > 0 && (
              <div className="zc-sec">
                <p className="zc-sec-h">会话</p>
                {sessions.map((s) => (
                  <button
                    key={s.id}
                    className={`zc-row${active === s.title ? " on" : ""}`}
                    onClick={() => { setActive(s.title); setMsg(null); }}
                  >
                    {s.kind === "group"
                      ? <GroupAvatar members={s.members} sagaId={sagaId} />
                      : <Avatar name={s.partner || s.title} sagaId={sagaId} />}
                    <span className="zc-row-main">
                      <span className="zc-row-top">
                        <b className="truncate">{s.title}</b>
                        <em>{s.lastRound ? `第 ${s.lastRound} 轮` : ""}</em>
                      </span>
                      <span className="zc-row-last truncate">
                        {IN_FLIGHT.has(flightKey(sessionId, s.title))
                          ? "对方正在回复…"
                          : pendingFrom.includes(s.title)
                            ? "发来一条新消息"
                            : `${s.kind === "group" ? `群 · ${Math.max(1, s.members.length)} 人 · ` : ""}${s.waiting ? "正在说…" : s.lastText}`}
                      </span>
                    </span>
                    {((!unreadCleared[s.id] && s.unread > 0) || pendingFrom.includes(s.title)) && (
                      <b className="zc-dot">{(unreadCleared[s.id] ? 0 : s.unread) + (pendingFrom.includes(s.title) ? 1 : 0)}</b>
                    )}
                  </button>
                ))}
              </div>
            )}

            {(freshContacts.length > 0 || sessions.length === 0) && (
            <div className="zc-sec">
              <p className="zc-sec-h">相识 · {freshContacts.length}</p>
              {freshContacts.map((n) => (
                <button
                  key={n}
                  className={`zc-row${active === n ? " on" : ""}`}
                  onClick={() => { setActive(n); setMsg(null); }}
                  title={`给 ${n} 传音`}
                >
                  <Avatar name={n} sagaId={sagaId} />
                  <span className="zc-row-main">
                    <span className="zc-row-top"><b className="truncate">{n}</b></span>
                    <span className="zc-row-last">{pendingFrom.includes(n) ? "发来一条新消息" : "点开说话"}</span>
                  </span>
                  {pendingFrom.includes(n) ? <b className="zc-dot">1</b> : <span className="zc-on">识</span>}
                </button>
              ))}
              {freshContacts.length === 0 && sessions.length === 0 && (
                <p className="zc-empty">还没有相识的人。<br />在故事里真正见过、共处过、有过来往的，才算相识。</p>
              )}
            </div>
            )}
          </aside>

          {/* 右：这段对话 */}
          <section className="zc-chat">
            {!active && (
              <div className="zc-blank">
                <div className="zc-blank-mark">音</div>
                <p className="zc-blank-t">传音</p>
                <p className="zc-blank-s">左列挑一个人说话；想同时叫上几个人，就开个群。</p>
                {sessions.length + freshContacts.length > 0 && (
                  <div className="zc-blank-row">
                    {[...sessions.map((s) => s.title), ...freshContacts].slice(0, 8).map((n) => (
                      <button
                        key={n}
                        className="zc-blank-ava"
                        onClick={() => { setActive(n); setMsg(null); }}
                        title={n}
                      >
                        <Avatar name={n} sagaId={sagaId} size={44} />
                        <span className="truncate">{n}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {active && (
              <>
                <div className="zc-chat-h">
                  <Avatar name={active} sagaId={sagaId} size={30} />
                  <div className="min-w-0 flex-1">
                    <p className="zc-chat-name">{active}</p>
                    <p className="zc-chat-sub">
                      {linked ? "旧识" : coLocated ? "当面" : acquainted ? "相识 · 可直接传音" : "未识"}
                    </p>
                  </div>
                  {!isGroupActive && contacts.some((n) => n && n !== active) && (
                    <button
                      type="button"
                      className="zc-chat-act"
                      onClick={() => { setAskOpen((v) => !v); setAskErr(""); }}
                      title={`托${active}传音向另一位相识的人打听消息（每轮至多 1 次）`}
                    >
                      托打听
                    </button>
                  )}
                  {!isGroupActive && onOpenInteract && (
                    <button
                      type="button"
                      className="zc-chat-act"
                      onClick={() => onOpenInteract(active)}
                      title={`对${active}打开互动：双修、结缘、论道提升、索要、洞房大婚`}
                    >
                      互动 ›
                    </button>
                  )}
                </div>

                {askOpen && !isGroupActive && (
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, padding: "6px 10px", borderBottom: "1px solid var(--nv-border-2)" }}>
                    <span style={{ fontSize: 11.5, color: "var(--nv-text-muted)" }}>托{active}传音问</span>
                    <select
                      aria-label="传音打听的对象"
                      value={askTo}
                      onChange={(e) => setAskTo(e.target.value)}
                      className="zc-field"
                      style={{ width: "auto", flex: "0 0 auto", padding: "3px 6px" }}
                    >
                      <option value="">选一个人…</option>
                      {contacts.filter((n) => n && n !== active).map((n) => (
                        <option key={n} value={n}>{n}</option>
                      ))}
                    </select>
                    <input
                      className="zc-field"
                      aria-label="要打听什么"
                      value={askQ}
                      maxLength={60}
                      placeholder="要打听什么（60 字内）"
                      style={{ flex: 1, minWidth: 140 }}
                      onChange={(e) => setAskQ(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" && !askBusy) void sendAsk(); }}
                    />
                    <button className="zc-send" disabled={askBusy || !askTo || !askQ.trim()} onClick={() => void sendAsk()}>
                      {askBusy ? "…" : "托问"}
                    </button>
                    {askRes && (
                      <p className="zc-msg" style={{ flexBasis: "100%", margin: 0 }}>
                        {askRes.via}替你传音问{askRes.to}：「{askRes.ask}」——{askRes.to}答：「{askRes.answer}」（每轮至多 1 次，本轮已用）
                      </p>
                    )}
                    {askErr && <p className="zc-msg" style={{ flexBasis: "100%", margin: 0 }}>{askErr}</p>}
                  </div>
                )}

                <div className="zc-scroll" ref={scrollRef}>
                  {!doc && <p className="zc-empty">还没说过话。直接说第一句吧。</p>}
                  {(doc?.messages || []).map((m) => (
                    <div key={m.id} className={`zc-m${m.by === "player" ? " me" : ""}`}>
                      {m.by !== "player" && <Avatar name={m.from} sagaId={sagaId} size={26} />}
                      <div className={`zc-bub${m.closing ? " closing" : ""}`}>
                        <p className="zc-bub-t">{m.text}</p>
                        <span className="zc-bub-m">
                          {m.by === "player" ? "你" : m.from} · 第 {m.round} 轮
                        </span>
                      </div>
                    </div>
                  ))}
                  {activeFlight && !(doc?.messages || []).some((m) => m.id === activeFlight.mine.id || (m.by === "player" && m.text === activeFlight.mine.text && m.round >= activeFlight.mine.round)) && (
                    <div className="zc-m me">
                      <div className="zc-bub">
                        <p className="zc-bub-t">{activeFlight.mine.text}</p>
                        <span className="zc-bub-m">你 · 刚发出</span>
                      </div>
                    </div>
                  )}
                  {activeFlight?.streaming && (
                    <div className="zc-m">
                      <Avatar name={activeFlight.from || active} sagaId={sagaId} size={26} />
                      <div className="zc-bub zc-stream">
                        <p className="zc-bub-t">{activeFlight.streaming}</p>
                        <span className="zc-bub-m">{activeFlight.from || active} · 正在说</span>
                      </div>
                    </div>
                  )}
                  {activeFlight && !activeFlight.streaming && (
                    <div className="zc-m">
                      <Avatar name={active} sagaId={sagaId} size={26} />
                      <div className="zc-bub zc-stream">
                        <p className="zc-bub-t">…</p>
                      </div>
                    </div>
                  )}
                  {openingInbound === active && (
                    <div className="zc-m">
                      <Avatar name={active} sagaId={sagaId} size={26} />
                      <div className="zc-bub zc-stream">
                        <p className="zc-bub-t">对方正在输入…</p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="zc-input">
                  <div className="zc-input-row">
                    <input
                      className="zc-field"
                      value={text}
                      placeholder={canWrite ? `对${active}说……` : `先点开一位相识的人`}
                      maxLength={200}
                      disabled={!canWrite || activeSending}
                      onChange={(e) => setText(e.target.value)}
                      onCompositionStart={() => { composingRef.current = true; }}
                      onCompositionEnd={() => { composingRef.current = false; }}
                      onKeyDown={(e) => {
                        // 组合态里的 Enter 是"上屏"（打括号最常撞的就是它），不发
                        if (shouldSendOnKey(e, composingRef.current) === "send") {
                          e.preventDefault();
                          void send();
                        }
                      }}
                    />
                    <button className="zc-send" disabled={!canWrite || !text.trim() || activeSending} onClick={() => void send()}>
                      {activeSending ? "…" : "发送"}
                    </button>
                  </div>
                  <div className="zc-foot">
                    <span className="zc-hint">
                      相识即可传音；发出后对方按自己的性子回应：可能回、可能不理，甚至记恨。{" "}
                    </span>
                  </div>
                  {msg && <p className="zc-msg">{msg}</p>}
                </div>
              </>
            )}
          </section>
          </>
          )}
        </div>
      </div>
    </div>
  );
}
