"use client";

/**
 * DungeonPanel —— 地牢总览 ⇄ 确定性调教台（v3.90 UI/可玩性升级）
 *
 * · 总览：石室名册升级为可筛选的看守面板（KPI / 追查 / 需关注 / 工作与产出 / 两步确认烙印）。
 * · 调教台：左侧状态 HUD + 可执行性说明的确定性按钮 + 阶段目标 + 下一步建议 + 最近结算记录；
 *   右侧继续嵌 Doll3D，实时同步姿态、束缚与高潮/受击/惊颤反应。
 * · 仍严格只读/写 /api/game/world/dungeon，不本地算数值、不调 LLM、不写浏览器持久存储。
 */
import "@/styles/dungeon-hardcore.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Doll3D } from "./Doll3D";
import { AttireStatusBar } from "./AttireStatusBar";
import { ScenePlayBar } from "./ScenePlayBar";
import {
  ATTIRE_POSES, ATTIRE_POSE_LABEL, ATTIRE_RESTRAINTS, ATTIRE_RESTRAINT_LABEL, type AttireState,
} from "@/core/game/attire";
import {
  RULE_DEFS, SKILL_LABEL, TRAINING_BUTTONS, WORK_DEFS,
  type RuleId, type SkillKey, type TrainingButtonDef, type TrainingState, type TrainingTab, type WorkId,
} from "@/core/game/training-buttons";
import {
  actionReadiness, dungeonMilestones, dungeonWarnings, suggestNextAction, watchLevel,
  type ActionReadiness, type DungeonSuggestion, type DungeonWarning,
} from "@/core/game/dungeon-coach";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import { pinkLayersFromAttire } from "@/core/game/pink-layers";
import { CHAT_ROUND_CAP, CUSTOM_RULE_MAX } from "@/core/game/dungeon-chat";
import { adaptTrainingText, partitionTrainingButtons, trainingButtonAudience, trainingButtonLock, trainingPronoun } from "@/core/game/training-gender";
import { EDGE_STAGE_NAMES, EDGE_THRESHOLDS, edgeEventLine } from "@/core/game/training-erotic";
import { CLUE_VERDICT_LABEL, INTERROGATION_METHODS, interrogationSummary, type ClueVerdict, type InterrogationMethod } from "@/core/game/dungeon-interrogation";
import { pickSfxFromResult, playDungeonSfx, type DungeonSfx } from "@/lib/dungeon-sfx";

interface Axes { affection: number; trust: number; desire: number; fear: number }
interface Search { level: string; label: string; note: string; searching: boolean; by: string[] }
interface Prisoner {
  name: string;
  disposition: string;
  dispositionLabel: string;
  binding: "none" | "bound";
  pressure: number;
  search: Search;
  axes: Axes;
  lastLine?: string;
  intakeRound?: number;
  upkeep: { food: number; coins: number };
  isSelf?: boolean;
  gender?: "female" | "male";
  attire?: AttireState;
  training?: TrainingState;
  punishThreshold?: number;
  output?: { label: string; amount: number; unit: string };
}
interface DungeonData {
  me: string;
  self: Prisoner | null;
  round: number;
  prisoners: Prisoner[];
  attitude: { enforcementAttention: number; levelLabel: string };
  enforcement: { pending?: { tier: string; arrivesRound: number } };
  upkeep: { records: Array<{ name: string; missStreak: number; lastOutcome: string }> };
  wallet: { amount: number; currency: string };
  ownedProps?: string[];
}

type DeskTab = TrainingTab | "pose" | "goals" | "interrogate";
type OverviewFilter = "all" | "watch" | "search" | "branded";
type MeterTone = "good" | "warn" | "danger" | "neutral" | "pink";

interface Feedback {
  reply: string;
  deltas: string[];
  ruleBreach?: string;
  publicEvent?: string;
  capsule?: string;
  label?: string;
  round?: number;
  fainted?: boolean;
  creampie?: boolean;
  pregnancyNotice?: string;
}
interface HistoryEntry extends Feedback {
  id: number;
  name: string;
  label: string;
}

const PULSE_LABEL: Record<string, string> = {
  climax: "高潮弓背微颤",
  hit: "受击回弹",
  shiver: "惊颤",
  whip: "鞭梢破空 · 皮肉发颤",
  spank: "掌落臀侧 · 回弹",
};

function Meter({ label, value, tone = "neutral" }: { label: string; value: number; tone?: MeterTone }) {
  const v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  return (
    <div className={`dg-meter is-${tone}`} title={`${label} ${v}/100`}>
      <span className="dg-meter-l">{label}</span>
      <span className="dg-meter-track"><i style={{ width: `${v}%` }} /></span>
      <b>{v}</b>
    </div>
  );
}

function WarningChips({ warnings, limit = 4 }: { warnings: DungeonWarning[]; limit?: number }) {
  if (!warnings.length) return null;
  return (
    <div className="dg-warnings">
      {warnings.slice(0, limit).map((w, i) => (
        <span key={i} className={`dg-warn is-${w.tone}`}>{w.text}</span>
      ))}
      {warnings.length > limit && <span className="dg-warn is-info">另有 {warnings.length - limit} 项提醒</span>}
    </div>
  );
}

function Tag({ tone = "gold", children }: { tone?: "gold" | "self" | "danger" | "pink" | "muted"; children: React.ReactNode }) {
  return <span className={`dg-tag is-${tone}`}>{children}</span>;
}

export function DungeonPanel({
  sessionId,
  meName,
  initialTarget,
  onClose,
}: {
  sessionId: string;
  meName?: string;
  initialTarget?: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<DungeonData | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<"overview" | "train">(initialTarget ? "train" : "overview");
  const [selName, setSelName] = useState(initialTarget || "");
  const [tab, setTab] = useState<DeskTab>("talk");
  const [side, setSide] = useState<"front" | "back">("front");
  const [busy, setBusy] = useState("");
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [pulse, setPulse] = useState<{ kind: "none" | "climax" | "hit" | "shiver" | "whip" | "spank"; key: number }>({ kind: "none", key: 0 });
  const [contact, setContact] = useState<{ kind: "none" | "foot" | "hand"; key: number }>({ kind: "none", key: 0 });
  const [penetrate, setPenetrate] = useState<{ kind: "none" | "vagina" | "anus"; key: number }>({ kind: "none", key: 0 });
  const contactTimer = useRef<number | null>(null);
  const penTimer = useRef<number | null>(null);
  const [sfxOn, setSfxOn] = useState(true);
  const [intelMethod, setIntelMethod] = useState<InterrogationMethod>("press");
  const [intelQuestion, setIntelQuestion] = useState("");
  const [confirmKill, setConfirmKill] = useState(false);
  const [confirmBrand, setConfirmBrand] = useState("");
  const [filter, setFilter] = useState<OverviewFilter>("all");
  const [chatText, setChatText] = useState("");
  const [customRuleText, setCustomRuleText] = useState("");
  const [theaterNonce, setTheaterNonce] = useState(0);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/dungeon?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setErr(j?.error || "打不开暗牢。"); return; }
      setData(j as DungeonData);
      setErr("");
    } catch {
      setErr("网络不稳，未能打开暗牢。");
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    document.body.classList.add("dg-panel-open");
    return () => { document.body.classList.remove("dg-panel-open"); };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 4200);
    return () => clearTimeout(t);
  }, [notice]);

  const roster = useMemo(() => {
    if (!data) return [];
    const list: Prisoner[] = [];
    if (data.self) list.push(data.self);
    list.push(...data.prisoners);
    return list;
  }, [data]);

  const cur = useMemo(() => {
    if (!roster.length) return null;
    if (selName) {
      const hit = roster.find((p) => p.name === selName);
      if (hit) return hit;
    }
    return roster[0];
  }, [roster, selName]);

  const isSelf = Boolean(cur?.isSelf);
  const st = cur?.training;
  const selfChar = data?.self || roster.find((p) => p.isSelf);
  const selfName = selfChar?.name || meName || "";
  const selfGender: "female" | "male" = selfChar?.gender === "male" ? "male" : "female";
  const selfSt = selfChar?.training;
  const curGender: "female" | "male" = cur?.gender === "male" ? "male" : "female";
  const curPronoun = trainingPronoun(curGender);
  const actorGender: "female" | "male" = isSelf ? curGender : selfGender;
  const lockOf = (buttonId: string): string | null => trainingButtonLock({ buttonId, isSelf, targetGender: curGender, actorGender });
  const currency = data?.wallet.currency || "灵石";
  const dressLayers = pinkLayersFromAttire(cur?.attire);
  const totalRuleCount = (st?.rules.length || 0) + (st?.customRules?.length || 0);
  const chatSpentThisRound = st && st.chatRound === data?.round ? st.chatSpent : 0;

  // v3.103：合成音效（WebAudio，零资源包；开关只在本次面板生命周期内有效，不写浏览器存储）
  const playSfx = useCallback((kind: DungeonSfx) => {
    if (sfxOn) playDungeonSfx(kind);
  }, [sfxOn]);

  const callPost = async (payload: Record<string, unknown>, label: string): Promise<boolean> => {
    if (!cur || busy) return false;
    setBusy(label);
    setErr("");
    try {
      const r = await fetch("/api/game/world/dungeon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, name: cur.name, ...payload }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.ok) {
        setErr(j?.error || "执行未成。");
        if (payload.act === "interrogate" || payload.act === "pursue_intel") playSfx("fail");
        return false;
      }
      if (j.notice) setNotice(String(j.notice));
      playSfx(pickSfxFromResult(payload, j));
      if (j.pulse && j.pulse !== "none") {
        setPulse((prev) => ({ kind: j.pulse, key: prev.key + 1 }));
      }
      // v3.103.3：足交 / 手交 / 撸动 → 短时脉冲接触动画（约 1.7 秒后自动收起，不常驻）；被插入类动作 → 独立肉棒模块（约 1.95 秒）
      if (payload.act === "train") {
        const bid = String(payload.buttonId || "");
        const nextKind: "none" | "foot" | "hand" = bid === "footjob" ? "foot" : (bid === "handjob" || bid === "edge_stroke") ? "hand" : "none";
        setContact((prev) => ({ kind: nextKind, key: prev.key + 1 }));
        if (contactTimer.current) window.clearTimeout(contactTimer.current);
        contactTimer.current = window.setTimeout(() => setContact((p) => ({ kind: "none", key: p.key })), 1700);
        const nextPen: "none" | "vagina" | "anus" = bid === "anal" ? "anus" : (bid === "vaginal" || bid === "rape" || bid === "voluntary_sex") ? "vagina" : "none";
        setPenetrate((prev) => ({ kind: nextPen, key: prev.key + 1 }));
        if (penTimer.current) window.clearTimeout(penTimer.current);
        penTimer.current = window.setTimeout(() => setPenetrate((p) => ({ kind: "none", key: p.key })), 1950);
      }
      if (payload.act === "interrogate" && j.clue) {
        const topic = j.clue.topic ? `「${String(j.clue.topic)}」` : "";
        setNotice(`口供入册${topic}——在「审讯」页可以按它去查证。`);
      }
      if (payload.act === "pursue_intel") {
        const g = j.gains && typeof j.gains === "object" ? (j.gains as { items?: string[]; money?: number; places?: string[] }) : {};
        const parts = [
          ...(Array.isArray(g.items) ? g.items.map(String) : []),
          ...(Number(g.money) > 0 ? [`${Number(g.money)} ${currency}`] : []),
          ...(Array.isArray(g.places) ? g.places.map((p) => `新地点「${String(p)}」`) : []),
        ];
        const where = j.place ? ` 你已离开「${String(j.placeFrom || "地牢")}」，抵达「${String(j.place)}」——位置已切换。` : "";
        setNotice(
          (j.verdict === "confirmed"
            ? (parts.length ? `口供属实，已兑现：${parts.join(" · ")}` : "口供属实——情报已记入剧情线（非实物收益）。")
            : j.verdict === "trap"
              ? "中伏了——对方给的是一条饵，你受了伤。"
              : "口供落空——对方在说谎，或这条线索早已过时。") + where,
        );
      }
      if (j.reply || j.note || j.capsuleLine || j.ruleBreach) {
        const payloadButton = String(payload.buttonId || "");
        const actionLabel = TRAINING_BUTTONS.find((b) => b.id === payloadButton)?.label
          || (payload.ruleId ? `规则 · ${RULE_DEFS.find((r) => r.id === payload.ruleId)?.label || String(payload.ruleId)}` : "")
          || (payload.pose ? (ATTIRE_POSE_LABEL[payload.pose as keyof typeof ATTIRE_POSE_LABEL] || String(payload.pose)) : "")
          || (payload.restraint ? (ATTIRE_RESTRAINT_LABEL[payload.restraint as keyof typeof ATTIRE_RESTRAINT_LABEL] || String(payload.restraint)) : "")
          || (payload.act === "interrogate" ? `审讯 · ${INTERROGATION_METHODS.find((m) => m.id === payload.method)?.label || "问话"}` : "")
          || (payload.act === "pursue_intel" ? "查证口供" : "")
          || (payload.act === "chat" ? "自由交谈" : "")
          || (payload.act === "set_dress" ? (payload.mode === "nude" ? "宽衣" : "穿衣") : "")
          || (payload.act === "set_custom_rules" ? "自定义规矩" : "")
          || (payload.act === "release" ? "解除/释放" : payload.act === "kill" ? "处决" : label);
        const next: Feedback = {
          reply: String(j.reply || j.note || ""),
          deltas: Array.isArray(j.deltas) ? j.deltas : Array.isArray(j.deltaWords) ? j.deltaWords : [],
          ruleBreach: j.ruleBreach ? String(j.ruleBreach) : undefined,
          publicEvent: j.publicEvent ? String(j.publicEvent) : undefined,
          capsule: j.capsuleLine ? String(j.capsuleLine) : undefined,
          label: actionLabel,
          round: data?.round,
          fainted: Boolean(j.fainted),
          creampie: Boolean(j.creampie),
          pregnancyNotice: j.pregnancyNotice ? String(j.pregnancyNotice) : undefined,
        };
        setFeedback(next);
        setHistory((prev) => [{ ...next, id: Date.now() + Math.random(), name: cur.name, label: actionLabel }, ...prev].slice(0, 36));
        if (j.actorClimax) setNotice("你也被这一轮推到了高潮：高潮值清零，体力被抽走了一截。");
        else if (j.actorFainted) setNotice("你体力见底、脱力昏倒了：先点奖励页的「休息」缓过来再继续。");
      }
      await load();
      notifyLedgerChanged("dungeon");
      return true;
    } catch {
      setErr("网络不稳，未能落定。");
      return false;
    } finally {
      setBusy("");
    }
  };

  // v3.103：审讯 · 问一句（LLM 扮演被审者即时应答，问什么、招什么全由推演决定）
  const askIntel = async () => {
    if (!cur || busy) return;
    playSfx("ui");
    const ok = await callPost({ act: "interrogate", method: intelMethod, question: intelQuestion.trim() }, "intel");
    if (ok) setIntelQuestion("");
  };

  const quickWork = async (name: string, work: WorkId) => {
    if (busy) return;
    setBusy(`work:${name}`);
    try {
      const r = await fetch("/api/game/world/dungeon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, name, act: "set_work", work }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.ok) { setNotice(String(j?.error || "工作分配未成。")); return; }
      const label = WORK_DEFS.find((w) => w.id === work)?.label || work;
      setNotice(`已为 ${name} 分配工作：${label}`);
      await load();
      notifyLedgerChanged("dungeon");
    } catch {
      setNotice("网络不稳，工作分配未落定。");
    } finally {
      setBusy("");
    }
  };

  const quickBrand = async (name: string) => {
    if (busy) return;
    setBusy(`brand:${name}`);
    try {
      const r = await fetch("/api/game/world/dungeon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, name, act: "train", buttonId: "brand" }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.ok) { setNotice(String(j?.error || "热铁烙印未成。")); return; }
      setPulse((prev) => ({ kind: "hit", key: prev.key + 1 }));
      setConfirmBrand("");
      setNotice(`已在 ${name} 身上落下烙印：可在黑市、商店与拍卖场合法出售。`);
      await load();
      notifyLedgerChanged("dungeon");
    } catch {
      setNotice("网络不稳，烙印未落定。");
    } finally {
      setBusy("");
    }
  };

  const toggleRule = (ruleId: RuleId) => void callPost({ act: "toggle_rule", ruleId }, `rule:${ruleId}`);
  const sendChat = async (raw?: string) => {
    const text = (raw ?? chatText).trim();
    if (!text || busy) return;
    if (raw == null) setChatText("");
    const ok = await callPost({ act: "chat", text }, `chat:${text.slice(0, 12)}`);
    if (!ok && raw == null) setChatText(text);
  };
  const setDress = (mode: "nude" | "clothed") => void callPost({ act: "set_dress", mode }, `dress:${mode}`);
  const addCustomRule = () => {
    if (!st) return;
    const text = customRuleText.replace(/\s+/g, " ").trim().slice(0, 24);
    if (!text) { setErr("先写一条规矩（1–24 字）。"); return; }
    const list = st.customRules || [];
    if (list.includes(text)) { setErr("这条规矩已经立过了。"); return; }
    if (list.length >= CUSTOM_RULE_MAX) { setErr(`自定义规矩最多 ${CUSTOM_RULE_MAX} 条。`); return; }
    setCustomRuleText("");
    void callPost({ act: "set_custom_rules", customRules: [...list, text] }, `rule+:${text}`);
  };
  const removeCustomRule = (text: string) => {
    if (!st) return;
    void callPost({ act: "set_custom_rules", customRules: (st.customRules || []).filter((x) => x !== text) }, `rule-:${text}`);
  };

  const openTrain = (name: string) => {
    setSelName(name);
    setView("train");
    setTab("talk");
    setIntelQuestion("");
    setIntelMethod("press");
    setFeedback(null);
    setShowAllHistory(false);
    setConfirmKill(false);
    setErr("");
    setPulse({ kind: "none", key: 0 });
  };

  const backOverview = () => {
    setView("overview");
    setFeedback(null);
    setConfirmKill(false);
    setErr("");
  };

  const counts = useMemo(() => {
    const watchers = roster.filter((p) => p.training && watchLevel(p.training) !== "calm");
    const searching = roster.filter((p) => !p.isSelf && (p.pressure || 0) >= 40);
    const branded = roster.filter((p) => p.training?.branded);
    return { all: roster.length, watch: watchers.length, search: searching.length, branded: branded.length };
  }, [roster]);

  const visibleRoster = useMemo(() => {
    let list = roster;
    if (filter === "watch") list = list.filter((p) => p.training && watchLevel(p.training) !== "calm");
    if (filter === "search") list = list.filter((p) => !p.isSelf && (p.pressure || 0) >= 40);
    if (filter === "branded") list = list.filter((p) => Boolean(p.training?.branded));
    return [...list].sort((a, b) => {
      if (Boolean(a.isSelf) !== Boolean(b.isSelf)) return a.isSelf ? -1 : 1;
      return (b.pressure || 0) - (a.pressure || 0);
    });
  }, [roster, filter]);

  // v3.103：男女专属按钮分立——性技能链按目标性别拆成「本性别专属组」与「通用组」，另一性别的专属按钮不出现
  const btnGroups = useMemo(() => {
    if (tab === "rules" || tab === "pose" || tab === "goals" || tab === "interrogate") return [] as Array<{ key: string; title: string; sub: string; buttons: TrainingButtonDef[] }>;
    const list = TRAINING_BUTTONS.filter((b) => b.tab === tab) as TrainingButtonDef[];
    if (tab === "sex") {
      const part = partitionTrainingButtons(list, curGender);
      const groups: Array<{ key: string; title: string; sub: string; buttons: TrainingButtonDef[] }> = [];
      if (part.exclusive.length) {
        groups.push({
          key: "exclusive",
          title: part.exclusiveLabel,
          sub: curGender === "male" ? "只对男体开放的项目（换成女体后这组不出现）" : "只对女体开放的项目（换成男体后这组不出现）",
          buttons: part.exclusive as TrainingButtonDef[],
        });
      }
      if (part.shared.length) {
        groups.push({ key: "shared", title: "通用按钮", sub: "男女皆可执行的项目", buttons: part.shared as TrainingButtonDef[] });
      }
      return groups;
    }
    if (tab === "spec") {
      const visible = list.filter((b) => {
        const a = trainingButtonAudience(b.id);
        return a === "any" || a === curGender;
      });
      return [{ key: "spec", title: "", sub: "", buttons: visible }];
    }
    return [{ key: "all", title: "", sub: "", buttons: list }];
  }, [tab, curGender]);

  const coachOpts = useMemo(() => ({
    round: data?.round,
    ownedProps: data?.ownedProps || [],
    insertables: cur?.attire?.insertables || [],
    threshold: cur?.punishThreshold,
    targetGender: curGender,
    actorGender,
  }), [data?.round, data?.ownedProps, cur?.attire?.insertables, cur?.punishThreshold, curGender, actorGender]);

  const warnings = useMemo(
    () => (st ? dungeonWarnings(st).map((w) => ({ ...w, text: adaptTrainingText(w.text, { target: cur?.name, isSelf, targetGender: curGender }) })) : []),
    [st, cur?.name, isSelf, curGender],
  );
  const milestones = useMemo(() => (st ? dungeonMilestones(st) : []), [st]);
  const suggestion: DungeonSuggestion | null = useMemo(
    () => (st ? suggestNextAction(st, coachOpts) : null),
    [st, coachOpts],
  );
  const coachAction: string | undefined = suggestion?.actionId;
  const coachLock = coachAction ? lockOf(coachAction) : null;
  const coachReadiness: ActionReadiness | null = st && coachAction
    ? (coachLock ? { status: "locked", label: coachLock } : actionReadiness(coachAction, st, coachOpts))
    : null;
  const curHistory = useMemo(
    () => history.filter((h) => h.name === cur?.name),
    [history, cur?.name],
  );

  const intelPending = st ? interrogationSummary(st).pending : 0;
  const tabs: Array<[DeskTab, string]> = [
    ["talk", "对话/影响"],
    ["interrogate", intelPending > 0 ? `审讯 · 待查 ${intelPending}` : "审讯"],
    ["sex", "性技能链"],
    ["punish", "惩罚"],
    ["reward", "奖励"],
    ["rules", `规则(${totalRuleCount})`],
    ["spec", "烙印/露出"],
    ["pose", "姿态/束缚"],
    ["goals", "目标"],
  ];

  return (
    <div className="dg-panel dg-hardcore" role="dialog" aria-modal="true" aria-label="暗牢">
      <div className="dg-shell">
        <header className="dg-top">
          <div>
            <span className="dg-eyebrow">石阶尽头</span>
            <h2 className="dg-title">
              暗牢{view === "train" && cur ? ` · ${cur.name}` : "总览"}
              <small>{data ? `第 ${data.round} 轮 · 在押 ${data.prisoners.length} 人` : "推门中"}</small>
            </h2>
          </div>
          <div className="dg-top-right">
            <button
              type="button"
              className="dg-chip"
              onClick={() => setTheaterNonce((n) => n + 1)}
              style={{ borderColor: "#c99a59", color: "#ffe7c2", backgroundColor: "#332216" }}
            >
              大画布推演
            </button>
            {view === "train" && (
              <button type="button" className="dg-chip" onClick={backOverview}>
                ‹ 返回地牢总览
              </button>
            )}
            <button
              type="button"
              className={`dg-chip dg-sfx-toggle${sfxOn ? " is-on" : ""}`}
              aria-pressed={sfxOn}
              title="合成音效开关：鞭梢、掌落、高潮、审问、查证兑现都用 WebAudio 即时合成，零资源包"
              onClick={() => { setSfxOn((v) => !v); if (!sfxOn) playDungeonSfx("ui"); }}
            >
              {sfxOn ? "音效 · 开" : "音效 · 关"}
            </button>
            {data && <span className="dg-wallet">钱囊 · {data.wallet.amount} {currency}</span>}
            {(data?.me || meName) && <span className="dg-warden">掌钥 · {data?.me || meName}</span>}
            <button type="button" className="dg-close" onClick={onClose}>离开暗牢 ✕</button>
          </div>
        </header>

        {loading && !data ? (
          <div className="dg-loading">正在打开石门…</div>
        ) : view === "overview" ? (
          /* ── 图一：地牢总览（可筛选的看守名册） ── */
          <div className="dg-overview">
            {err && <p className="dg-err" role="alert">{err}</p>}
            {notice && <div className="dg-notice" role="status">{notice}</div>}

            <div className="dg-overview-banner">
              <div>
                <h3>静室石门排开</h3>
                <p>
                  各间静室排开。他人须在正文掳入或自黑市购入。
                </p>
              </div>
              {data?.attitude && (
                <div className={`dg-attitude${data.attitude.enforcementAttention >= 60 ? " is-danger" : data.attitude.enforcementAttention >= 30 ? " is-warn" : ""}`}>
                  <span>外界风声</span>
                  <b>{data.attitude.levelLabel}</b>
                  <small>关注度 {data.attitude.enforcementAttention} / 100</small>
                </div>
              )}
            </div>

            {data?.enforcement?.pending && (
              <div className="dg-alert-raid">
                来袭预警：已排定 · 下一轮必到（第 {data.enforcement.pending.arrivesRound} 轮 · {data.enforcement.pending.tier}）
              </div>
            )}

            <div className="dg-kpis">
              <div className="dg-kpi">
                <span>在押 · 名册</span>
                <b>{data?.prisoners.length ?? 0}</b>
                <small>另有本人自调 1 间</small>
              </div>
              <div className={`dg-kpi${counts.search > 0 ? " is-warn" : ""}`}>
                <span>追查中</span>
                <b>{counts.search}</b>
                <small>搜索钟 ≥ 40% 的人</small>
              </div>
              <div className={`dg-kpi${counts.watch > 0 ? " is-danger" : ""}`}>
                <span>需要关注</span>
                <b>{counts.watch}</b>
                <small>麻木 / 高绝望 / 低卫生 / 规则失衡</small>
              </div>
              <div className="dg-kpi">
                <span>已烙印</span>
                <b>{counts.branded}</b>
                <small>可在黑市与商店合法出售</small>
              </div>
            </div>

            <div className="dg-filterbar" role="tablist" aria-label="名册筛选">
              {([
                ["all", `全部 ${counts.all}`],
                ["watch", `需关注 ${counts.watch}`],
                ["search", `追查中 ${counts.search}`],
                ["branded", `已烙印 ${counts.branded}`],
              ] as Array<[OverviewFilter, string]>).map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={filter === id} className={`dg-filter-btn${filter === id ? " is-on" : ""}`} onClick={() => setFilter(id)}>
                  {label}
                </button>
              ))}
            </div>

            <div className="dg-roster-list">
              {visibleRoster.map((p) => {
                const t = p.training;
                const out = p.output;
                const pressure = Math.round(p.pressure || 0);
                const warns = t ? dungeonWarnings(t) : [];
                const level = t ? watchLevel(t) : "calm";
                const searchTone = pressure >= 70 ? "is-closing" : pressure >= 40 ? "is-searching" : pressure >= 15 ? "is-asking" : "is-quiet";
                return (
                  <article key={p.name} className={`dg-inmate${p.isSelf ? " is-self" : ""}${level === "danger" ? " is-danger" : level === "watch" ? " is-watch" : ""}`}>
                    <div className="dg-inmate-head">
                      <div className="dg-inmate-id">
                        <span className={`dg-medallion${p.isSelf ? " is-self" : ""}`} aria-hidden="true">{p.name.slice(0, 1)}</span>
                        <div>
                          <div className="dg-inmate-name">
                            静室 · {p.name}
                            {p.isSelf ? <Tag tone="self">本人·自调</Tag> : <Tag tone="gold">{p.dispositionLabel}</Tag>}
                            {t?.branded && <Tag tone="danger">已烙印</Tag>}
                            {t?.exhibitionism === "active" && <Tag tone="pink">露出癖</Tag>}
                            {t?.numb && <Tag tone="muted">麻木</Tag>}
                            {t?.fainted && <Tag tone="danger">昏倒</Tag>}
                            {!p.isSelf && p.gender !== "male" && t?.pregnancy?.confirmed && <Tag tone="pink">有孕</Tag>}
                            {level !== "calm" && <Tag tone="danger">{level === "danger" ? "需优先处理" : "需留意"}</Tag>}
                          </div>
                          <div className="dg-inmate-sub">
                            {p.isSelf ? "隐秘独处 · 免消耗" : `入押第 ${p.intakeRound || "—"} 轮 · ${p.search.label}：${p.search.note}`}
                          </div>
                        </div>
                      </div>
                      <div className="dg-search">
                        <span className={`dg-search-label ${searchTone}`}>
                          {p.isSelf ? "隐秘独处 · 免消耗" : `搜索钟 ${pressure}%（${p.search.label}）`}
                        </span>
                        {!p.isSelf && (
                          <span className={`dg-track ${searchTone}`}><i style={{ width: `${Math.min(100, pressure)}%` }} /></span>
                        )}
                      </div>
                    </div>

                    {t && (
                      <div className="dg-inmate-grid">
                        <div className="dg-meter-grid">
                          <Meter label="抵抗" value={t.resistance} tone={t.resistance >= 60 ? "danger" : "warn"} />
                          <Meter label="畏惧" value={t.fear} tone={t.fear >= 60 ? "danger" : "warn"} />
                          <Meter label="自尊" value={t.pride} tone="neutral" />
                          <Meter label="驯服" value={t.taming} tone="good" />
                          <Meter label="依赖" value={t.dependency} tone="good" />
                          <Meter label="绝望" value={t.despair} tone={t.despair >= 40 ? "danger" : "neutral"} />
                          <Meter label="心境" value={t.mood} tone={t.mood < 35 ? "danger" : "good"} />
                          <Meter label="卫生" value={t.hygiene} tone={t.hygiene < 40 ? "danger" : "good"} />
                        </div>
                        <div className="dg-inmate-side">
                          <div className="dg-inmate-facts">
                            <span>规则 <b>{t.rules.length + (t.customRules?.length || 0)}</b> 条</span>
                            <span>技能 <b>{Object.values(t.skills).filter((v) => (v || 0) > 0).length}</b> 门</span>
                            <span>露出 <b>{t.exhibitionism === "active" ? "已养成" : t.exhibitionism === "budding" ? "萌芽" : "无"}</b></span>
                            <span>敏感阈值 <b>{p.punishThreshold ?? "—"}</b></span>
                          </div>
                          <WarningChips warnings={warns} limit={2} />
                        </div>
                      </div>
                    )}

                    <div className="dg-inmate-work">
                      <span>
                        工作：<b>{t ? (WORK_DEFS.find((w) => w.id === t.work)?.label || t.work) : "—"}</b>
                        {out && out.amount > 0 ? ` · 今日产出：${out.label}×${out.amount}${out.unit}` : out ? ` · ${out.label}` : ""}
                        {!p.isSelf && ` · 看守开销：每完整主回合 ${p.upkeep.food} 份口粮 + ${p.upkeep.coins} ${currency}（主回合到来时从你的口粮与钱囊真实扣除；连续两次缺供她会逃走）`}
                      </span>
                    </div>

                    <div className="dg-inmate-actions">
                      <button type="button" className="dg-btn-primary" onClick={() => openTrain(p.name)}>进入 · 调教</button>
                      <select
                        aria-label={`分配${p.name}的工作`}
                        value={t?.work || "spin"}
                        disabled={!!busy}
                        onChange={(e) => void quickWork(p.name, e.target.value as WorkId)}
                        className="dg-select"
                      >
                        {WORK_DEFS.map((w) => (
                          <option key={w.id} value={w.id}>工作：{w.label}（{w.output}）</option>
                        ))}
                      </select>
                      {!p.isSelf && (
                        t?.branded
                          ? <span className="dg-done-chip">已烙印（可合法出售）</span>
                          : (
                            <button
                              type="button"
                              className="dg-btn-ghost is-danger"
                              disabled={!!busy}
                              onClick={() => setConfirmBrand(confirmBrand === p.name ? "" : p.name)}
                            >
                              热铁烙印
                            </button>
                          )
                      )}
                    </div>
                    {confirmBrand === p.name && !p.isSelf && !t?.branded && (
                      <div className="dg-inline-confirm" role="alertdialog" aria-label="确认热铁烙印">
                        <span>热铁烙印不可逆，落下后可在黑市、商店与拍卖场合法出售。</span>
                        <div className="dg-confirm-row">
                          <button type="button" disabled={!!busy} onClick={() => void quickBrand(p.name)}>确认烙印</button>
                          <button type="button" className="is-ghost" onClick={() => setConfirmBrand("")}>收手</button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>

            {data && data.prisoners.length === 0 && (
              <div className="dg-empty">
                暂无在押他人。可在正文里<strong>战胜她掳走</strong>或<strong>诱骗入局并关押</strong>，或前往城镇「<strong>黑市 · 奴隶市场</strong>」购入。
              </div>
            )}
            {data && data.prisoners.length > 0 && visibleRoster.length === 0 && (
              <div className="dg-empty">这个筛选下暂时没有石室。</div>
            )}
          </div>
        ) : (
          /* ── 图二：单个角色确定性调教台 + 右侧 Doll3D ── */
          <div className="dg-desk-grid">
            <section className="dg-desk-main">
              {err && <p className="dg-err" role="alert">{err}</p>}

              {cur && st ? (
                <>
                  {/* 角色状态 HUD */}
                  <div className="dg-statuscard">
                    <div className="dg-statuscard-head">
                      <div className="dg-inmate-id">
                        <span className={`dg-medallion${isSelf ? " is-self" : ""}`} aria-hidden="true">{cur.name.slice(0, 1)}</span>
                        <div>
                          <div className="dg-who-name">
                            {cur.name}
                            {isSelf ? <Tag tone="self">本人·自调</Tag> : <Tag tone="gold">{cur.dispositionLabel}</Tag>}
                            {st.branded && <Tag tone="danger">已烙印</Tag>}
                            {st.exhibitionism === "active" && <Tag tone="pink">露出癖</Tag>}
                            {st.exhibitionism === "budding" && <Tag tone="pink">露出萌芽</Tag>}
                            {st.numb && <Tag tone="muted">麻木</Tag>}
                            {st.fainted && <Tag tone="danger">昏倒中</Tag>}
                            {!isSelf && curGender === "female" && st.pregnancy?.confirmed && <Tag tone="pink">已有身孕</Tag>}
                            {!isSelf && curGender === "female" && st.lastCreampieRound != null && !st.pregnancy?.confirmed && <Tag tone="muted">上次内射 · 第 {st.lastCreampieRound} 轮</Tag>}
                          </div>
                          <div className="dg-who-sub">
                            特质：{st.trait || "未知"} · 规则 {totalRuleCount} 条{st.customRules?.length ? `（自定 ${st.customRules.length}）` : ""} · {isSelf ? "隐秘独处" : "对方在押"}
                          </div>
                        </div>
                      </div>
                      <div className="dg-threshold">
                        <span>敏感阈值</span>
                        <b>{cur.punishThreshold ?? "—"}</b>
                        <small>低于此值的非必中惩罚会无效</small>
                      </div>
                    </div>

                    <div className="dg-dressbar">
                      <span className="dg-dress-state">
                        衣装：<b>{dressLayers.nude ? "一丝不挂" : `穿着 ${dressLayers.onCount} / ${dressLayers.total} 层`}</b>
                        <small>{dressLayers.puffer ? "外披" : ""}{dressLayers.cardigan ? " · 上衣" : ""}{dressLayers.skirt ? " · 下裳" : ""}{dressLayers.shoes ? " · 鞋" : ""}{dressLayers.hosiery ? " · 腿袜" : ""}{dressLayers.nude ? "全身赤裸，3D 素体与衣层已同步" : "脱/穿会同步右侧 3D 素体"}</small>
                      </span>
                      <div className="dg-dress-btns">
                        <button type="button" data-dress="nude" className={`dg-chip${dressLayers.nude ? " is-on" : ""}`} disabled={!!busy || dressLayers.nude} onClick={() => setDress("nude")}>宽衣 · 全脱</button>
                        <button type="button" data-dress="clothed" className={`dg-chip${!dressLayers.nude ? " is-on" : ""}`} disabled={!!busy || !dressLayers.nude} onClick={() => setDress("clothed")}>穿衣 · 穿好</button>
                      </div>
                    </div>

                    <div className="dg-meter-grid">
                      <Meter label="抵抗" value={st.resistance} tone={st.resistance >= 60 ? "danger" : "warn"} />
                      <Meter label="依赖" value={st.dependency} tone="good" />
                      <Meter label="畏惧" value={st.fear} tone={st.fear >= 60 ? "danger" : "warn"} />
                      <Meter label="自尊" value={st.pride} tone="neutral" />
                      <Meter label="驯服" value={st.taming} tone="good" />
                      <Meter label="娇惯" value={st.spoiling} tone={st.spoiling >= 30 ? "warn" : "neutral"} />
                      <Meter label="绝望" value={st.despair} tone={st.despair >= 40 ? "danger" : "neutral"} />
                      <Meter label="心境" value={st.mood} tone={st.mood < 35 ? "danger" : "good"} />
                      <Meter label="体力" value={st.stamina} tone={st.stamina < 30 ? "danger" : "good"} />
                      <Meter label="卫生" value={st.hygiene} tone={st.hygiene < 40 ? "danger" : "good"} />
                      <Meter
                        label={curGender === "male" ? "射精值" : "高潮值"}
                        value={st.climaxGauge ?? 0}
                        tone={st.climaxGauge >= 90 ? "danger" : st.climaxGauge >= 70 ? "warn" : "pink"}
                      />
                      <Meter label="生命值" value={st.health ?? 100} tone={(st.health ?? 100) <= 30 ? "danger" : "good"} />
                    </div>

                    <div className="dg-erotic" data-erotic-meters>
                      <div className="dg-erotic-head">
                        <span>
                          <b>{isSelf ? "你的状态" : `${cur.name}的状态`}</b>
                          {" "}
                          {curGender === "male" ? "射精值" : "高潮值"} <b>{st.climaxGauge ?? 0}</b>/100 · 生命值 <b>{st.health ?? 100}</b>/100 · 已{curGender === "male" ? "射精" : "高潮"} <b>{st.climaxCount ?? 0}</b> 次
                          {(st.forceWakeCount ?? 0) > 0 ? ` · 被强行唤醒 ${st.forceWakeCount} 次` : ""}
                          {curGender === "male" && (st.refractoryRounds ?? 0) > 0 ? ` · 不应期剩 ${st.refractoryRounds} 次刺激` : ""}
                        </span>
                      </div>
                      {!isSelf && selfSt && (
                        <div className="dg-erotic-actor" data-actor-meters>
                          <b>你（{selfName || "施加者"}）</b>
                          <span>
                            你的{selfGender === "male" ? "射精值" : "高潮值"} <b>{selfSt.climaxGauge ?? 0}</b>/100 · 你的体力 <b>{selfSt.stamina}</b>/100 · 生命值 <b>{selfSt.health ?? 100}</b>/100 · 已高潮 <b>{selfSt.climaxCount ?? 0}</b> 次
                            {selfGender === "male" && (selfSt.refractoryRounds ?? 0) > 0 ? ` · 不应期剩 ${selfSt.refractoryRounds} 次刺激` : ""}
                          </span>
                          {selfSt.fainted && <em>你已脱力昏倒 · 先点「休息」缓过来</em>}
                        </div>
                      )}
                      {curGender === "male" && st.edge && (
                        <div
                          className="dg-erotic-edge"
                          data-edge-status
                          data-edge-stage={st.edge.stage}
                          data-edge-best={st.edge.bestStage ?? 1}
                          data-edge-total={st.edge.totalStrokes ?? st.edge.strokes}
                          data-edge-refractory={st.refractoryRounds ?? 0}
                        >
                          <b>寸止挑战</b>
                          <span>
                            {st.edge.active
                              ? `进行中 · 第 ${st.edge.stage}/4 阶（${EDGE_STAGE_NAMES[st.edge.stage - 1]}） · 寸止线 ${st.edge.threshold} · 本轮已撸 ${st.edge.strokes} 次（累计 ${st.edge.totalStrokes ?? st.edge.strokes} 次） · 当前射精值 ${st.climaxGauge ?? 0}/100`
                              : st.edge.lastOutcome === "failed"
                                ? "已中断（射精值冲到 100，直接射了）· 可重新点「开始」"
                                : st.edge.lastOutcome === "completed"
                                  ? "四阶全部守住 · 已完成 · 可重新点「开始」"
                                  : st.edge.lastOutcome === "aborted"
                                    ? `已主动中止（不算失败、不掉阶，保留第 ${st.edge.stage}/4 阶进度）· 可重新点「开始」`
                                    : "未开始 · 四阶寸止线 70 / 80 / 88 / 93"}
                            {" "}· 累计成功 <b>{st.edge.successes}</b> · 失败 <b>{st.edge.failures}</b> · 完成 <b>{st.edge.completions}</b>
                          </span>
                          <div className="dg-edge-steps" aria-label="寸止四阶进度">
                            {EDGE_THRESHOLDS.map((line, idx) => {
                              const no = idx + 1;
                              const curStep = st.edge.active && st.edge.stage === no;
                              const reached = (st.edge.bestStage ?? 1) >= no;
                              return (
                                <span key={line} className={`dg-edge-step${curStep ? " is-cur" : ""}${reached ? " is-best" : ""}`} title={`${EDGE_STAGE_NAMES[idx]} · 寸止线 ${line}`}>
                                  <i>{no}</i>{EDGE_STAGE_NAMES[idx]}<em>{line}</em>
                                </span>
                              );
                            })}
                          </div>
                          {st.edge.active && (
                            <div className="dg-edge-now">
                              <span>下一手约 +{(st.edge.stage - 1) * 2 + 20}~+{(st.edge.stage - 1) * 2 + 24} 射精值 · 到 {st.edge.threshold} 立刻喊停 · 到 100 直接射</span>
                              {(st.climaxGauge ?? 0) >= st.edge.threshold && <em>已到寸止线！再撸一下就守不住——现在点「喊停寸止」</em>}
                              {(st.refractoryRounds ?? 0) > 0 && <em>还在不应期：休息或事后安抚可清空</em>}
                            </div>
                          )}
                          {edgeEventLine(st.edge.lastEvent) && (
                            <em className="dg-edge-event">最近反应：{edgeEventLine(st.edge.lastEvent)}</em>
                          )}
                        </div>
                      )}
                      {Array.isArray(st.sootheLog) && st.sootheLog.length > 0 && (
                        <div className="dg-soothe-log" data-soothe-log>
                          <b>抚慰记录（{st.sootheLog.length}）</b>
                          <ul>
                            {st.sootheLog.slice(-4).reverse().map((entry, i) => (
                              <li key={`${entry.round}-${entry.before}-${i}`}>第 {entry.round} 轮 · {adaptTrainingText(entry.note, { target: cur.name, isSelf, targetGender: curGender })}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>

                    <WarningChips warnings={warnings} limit={4} />

                    <div className="dg-skills">
                      {(Object.keys(SKILL_LABEL) as SkillKey[]).map((k) => {
                        const v = st.skills[k] || 0;
                        const show = v > 0 || ["footjob", "oral", "deepthroat", "humiliation", "exhibitionism"].includes(k);
                        if (!show) return null;
                        return (
                          <span key={k} className={`dg-skill${v > 0 ? "" : " is-zero"}`} title={`${SKILL_LABEL[k]} 熟练度 ${v}/100`}>
                            {SKILL_LABEL[k]} <b>{gradeSkill(v)}</b>
                          </span>
                        );
                      })}
                    </div>

                    {suggestion && (
                      <div className={`dg-coach is-${suggestion.tone}`}>
                        <div className="dg-coach-text">
                          <span className="dg-coach-title">调教建议 · {adaptTrainingText(suggestion.title, { target: cur.name, isSelf, targetGender: curGender })}</span>
                          <span>{adaptTrainingText(suggestion.detail, { target: cur.name, isSelf, targetGender: curGender })}</span>
                        </div>
                        {coachAction ? (
                          <button
                            type="button"
                            className="dg-coach-btn"
                            disabled={!!busy || coachReadiness?.status === "locked" || coachReadiness?.status === "done"}
                            onClick={() => void callPost({ act: "train", buttonId: coachAction }, coachAction)}
                          >
                            {coachLock
                              ? `此情境不可用 · ${coachLock.replace(/[。.]$/, "")}`
                              : `照做 · ${adaptTrainingText(TRAINING_BUTTONS.find((b) => b.id === coachAction)?.label || coachAction, { target: cur.name, isSelf, targetGender: curGender }).replace(/^.*·\s*/, "")}`}
                          </button>
                        ) : suggestion.tab ? (
                          <button type="button" className="dg-coach-btn" onClick={() => setTab(suggestion.tab as DeskTab)}>
                            去{({ rules: "规则", spec: "特殊", pose: "姿态", goals: "目标" } as Record<string, string>)[suggestion.tab] || "对应"}页
                          </button>
                        ) : null}
                      </div>
                    )}
                  </div>

                  {/* 固定分类按钮页签 */}
                  <div className="dg-qbox">
                    <div className="dg-qtabs" role="tablist">
                      {tabs.map(([id, label]) => (
                        <button key={id} type="button" role="tab" data-qtab={id} aria-selected={tab === id} className={tab === id ? "is-on" : ""} onClick={() => { setTab(id); setConfirmKill(false); }}>
                          {label}
                        </button>
                      ))}
                    </div>

                    {tab === "rules" ? (
                      <div className="dg-rules">
                        <div className="dg-rule-balance">
                          <div>
                            <b>{totalRuleCount}</b> 条规矩生效{st.customRules?.length ? `（固定 ${st.rules.length} + 自定 ${st.customRules.length}）` : ""}
                            <span>推荐 3–6 条：低于 3 娇惯 +2/次；高于 6 自尊 -1/次</span>
                          </div>
                          <div className={`dg-rule-bar${totalRuleCount < 3 || totalRuleCount > 6 ? " is-warn" : ""}`}>
                            <i style={{ width: `${Math.min(100, Math.round((totalRuleCount / 7) * 100))}%` }} />
                          </div>
                        </div>
                        <div className="dg-rule-grid">
                          {RULE_DEFS.map((r) => {
                            const on = st.rules.includes(r.id);
                            return (
                              <button key={r.id} type="button" className={`dg-rule-card${on ? " is-on" : ""}`} title={r.breach} disabled={!!busy} onClick={() => toggleRule(r.id)}>
                                <span className="dg-rule-check" aria-hidden="true">{on ? "✓" : ""}</span>
                                <span>
                                  <b>{r.label}</b>
                                  <small>{r.breach}</small>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                        <div className="dg-custom-rules">
                          <div className="dg-subhead">
                            <span>自定义规矩</span>
                            <small>自己写规矩（1–24 字，最多 {CUSTOM_RULE_MAX} 条）；会一起计入 3–6 条平衡，也会记进聊天推演里。</small>
                          </div>
                          <div className="dg-custom-rule-add">
                            <input
                              type="text"
                              value={customRuleText}
                              maxLength={24}
                              disabled={!!busy}
                              placeholder="例如：不许对别人笑 / 每句回答前先叫主人"
                              aria-label="写一条自定义规矩"
                              onChange={(e) => setCustomRuleText(e.target.value)}
                              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustomRule(); } }}
                            />
                            <button type="button" className="dg-chip" disabled={!!busy} onClick={addCustomRule}>立规矩</button>
                          </div>
                          {(st.customRules || []).length > 0 && (
                            <div className="dg-custom-rule-list">
                              {(st.customRules || []).map((r) => (
                                <span key={r} className="dg-custom-rule">
                                  {r}
                                  <button type="button" aria-label={`撤掉规矩：${r}`} disabled={!!busy} onClick={() => removeCustomRule(r)}>×</button>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ) : tab === "goals" ? (
                      <div className="dg-goals">
                        <div className="dg-goals-intro">
                          <span>阶段目标</span>
                          <small>解锁与成长路线：做对方向时，进度会自己往前走。</small>
                        </div>
                        {milestones.map((m) => {
                          const pct = m.target > 0 ? Math.min(100, Math.round((m.current / m.target) * 100)) : 0;
                          return (
                            <div key={m.id} className={`dg-goal${m.done ? " is-done" : ""}`}>
                              <div className="dg-goal-head">
                                <span className="dg-goal-title">{m.done ? "已完成 · " : ""}{m.label}</span>
                                <span className="dg-goal-pct">{m.done ? "✓" : `${pct}%`}</span>
                              </div>
                              <div className="dg-goal-bar"><i style={{ width: `${pct}%` }} /></div>
                              <div className="dg-goal-hint">{m.hint}</div>
                            </div>
                          );
                        })}
                        <ul className="dg-tips">
                          <li>惩罚不是越重越好：强度低于敏感阈值的非必中惩罚会失效（畏惧 -2、驯服 -2、娇惯 +2）。</li>
                          <li>重鞭连续三次会进入「麻木」；先洗浴、奖励或安抚，再继续推线。</li>
                          <li>露出一条线：羞辱 ≥ 25 时露出训练增幅明显；露出 ≥ 65、自尊 ≤ 35、依赖 ≥ 20 后质变。</li>
                          <li>规则平衡：3–6 条最稳。当前 {totalRuleCount} 条（自定规矩也算）。</li>
                        </ul>
                      </div>
                    ) : tab === "interrogate" ? (
                      <div className="dg-intel" data-intel-panel>
                        {isSelf ? (
                          <div className="dg-mark" style={{ padding: 12, lineHeight: 1.7 }}>不能审讯自己——先在名册里选一个被关押的人。</div>
                        ) : (
                          <>
                            <div className="dg-intel-head">
                              <div>
                                <b>审讯 · 问话</b>
                                <span>问什么、招什么，全由 {cur.name} 自己推演——口供可能是真的、假的，也可能是一口等你钻的饵。</span>
                              </div>
                              {st.interrogation && (() => {
                                const sum = interrogationSummary(st);
                                return (
                                  <div className="dg-intel-stats">
                                    <span>已问 <b>{sum.total}</b></span>
                                    <span>待查证 <b>{sum.pending}</b></span>
                                    <span>已证实 <b>{sum.confirmed}</b></span>
                                    <span>落空/中伏 <b>{sum.failed}</b></span>
                                  </div>
                                );
                              })()}
                            </div>
                            <div className="dg-intel-methods" role="radiogroup" aria-label="审讯手段">
                              {INTERROGATION_METHODS.map((m) => (
                                <button
                                  key={m.id}
                                  type="button"
                                  role="radio"
                                  aria-checked={intelMethod === m.id}
                                  disabled={!!busy}
                                  className={`dg-intel-method${intelMethod === m.id ? " is-on" : ""}${m.danger ? " is-danger" : ""}`}
                                  title={m.hint}
                                  onClick={() => { setIntelMethod(m.id); playSfx("ui"); }}
                                >
                                  <b>{m.label}</b>
                                  <span>{m.hint}</span>
                                </button>
                              ))}
                            </div>
                            <div className="dg-intel-ask">
                              <textarea
                                value={intelQuestion}
                                rows={2}
                                maxLength={120}
                                placeholder={`想问什么？留空就是先不开口，看${curPronoun}自己说不说（Enter 发送 · Shift+Enter 换行）`}
                                aria-label={`问${curPronoun}什么`}
                                onChange={(e) => setIntelQuestion(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void askIntel(); }
                                }}
                                disabled={!!busy || st.fainted}
                              />
                              <button type="button" className="dg-intel-ask-btn" disabled={!!busy || st.fainted} onClick={() => void askIntel()}>
                                {busy === "intel" ? (st.fainted ? "昏着，问不了" : `${curPronoun}在斟酌…`) : `问${curPronoun}`}
                              </button>
                            </div>
                            <div className="dg-intel-quick">
                              {["把你知道的都说出来。", "你在替谁做事？", "刚才那句话，你还瞒了什么？"].map((q) => (
                                <button key={q} type="button" className="dg-chip" disabled={!!busy || st.fainted} onClick={() => setIntelQuestion(q)}>{q}</button>
                              ))}
                            </div>
                            <div className="dg-intel-clues">
                              <div className="dg-intel-clues-head">
                                <b>口供簿</b>
                                <span>每条口供都可以拿去「查证」——由推演裁定它属实、落空，还是把你引进埋伏。</span>
                              </div>
                              {(!st.interrogation || st.interrogation.clues.length === 0) ? (
                                <div className="dg-mark" style={{ padding: "10px 2px", lineHeight: 1.7 }}>还没有口供。选一种手段，问一句——或者什么都不问，看{curPronoun}会不会先开口。</div>
                              ) : (
                                <ul className="dg-intel-list">
                                  {st.interrogation.clues.map((c) => {
                                    const v = (c.verdict || "unverified") as ClueVerdict;
                                    const gains = c.gains || { items: [], money: 0, places: [] };
                                    const gainParts = [
                                      ...(gains.items || []).map(String),
                                      ...(gains.money > 0 ? [`${gains.money} ${currency}`] : []),
                                      ...(gains.places || []).map((p) => `新地点「${p}」`),
                                    ];
                                    return (
                                      <li key={c.id} className={`dg-intel-clue is-${v}`}>
                                        <div className="dg-intel-clue-top">
                                          <b>{c.topic || "口供"}</b>
                                          <em className={`dg-intel-verdict is-${v}`}>{CLUE_VERDICT_LABEL[v] || v}</em>
                                        </div>
                                        <p className="dg-intel-claim">{c.claim}</p>
                                        <div className="dg-intel-meta">
                                          <span>{c.from || cur.name}</span>
                                          {c.about && <span>· 指向 {c.about}</span>}
                                          <span>· 第 {c.round} 轮 · {INTERROGATION_METHODS.find((m) => m.id === c.method)?.label || c.method}</span>
                                        </div>
                                        {v !== "unverified" && (
                                          <div className="dg-intel-gains">
                                            {v === "confirmed"
                                              ? (gainParts.length > 0
                                                ? `已兑现：${gainParts.join(" · ")}`
                                                : "情报已证实并记入剧情线（非实物收益，后续可继续利用）")
                                              : v === "trap"
                                                ? "是饵——按这条口供去查时中了埋伏，伤身已记账"
                                                : "落空——对方在说谎，或口供已经过时"}
                                          </div>
                                        )}
                                        {v === "unverified" && (
                                          <button
                                            type="button"
                                            className="dg-intel-pursue"
                                            disabled={!!busy}
                                            onClick={() => void callPost({ act: "pursue_intel", clueId: c.id }, `pursue:${c.id}`)}
                                          >
                                            {busy === `pursue:${c.id}` ? "动身离开，顺着口供去查证…" : "动身去查证 · 按这条口供推演"}
                                          </button>
                                        )}
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    ) : tab === "pose" ? (
                      <div className="dg-pose-panel">
                        <div className="dg-subhead">
                          <span>姿态</span>
                          <small>切换后右侧 3D 素体立即同步；被束缚时部分姿态仍可摆。</small>
                        </div>
                        <div className="dg-pose-grid">
                          {ATTIRE_POSES.map((pid) => (
                            <button key={pid} type="button" data-pose-act={pid} className={`dg-chip${(cur.attire?.pose || "stand") === pid ? " is-on" : ""}`} disabled={!!busy} onClick={() => void callPost({ act: "pose", pose: pid }, `pose:${pid}`)}>
                              {ATTIRE_POSE_LABEL[pid]}
                            </button>
                          ))}
                        </div>
                        <div className="dg-subhead">
                          <span>束缚</span>
                          <small>已上的束缚再点一次可解除；全部解除用下方按钮。</small>
                        </div>
                        <div className="dg-pose-grid">
                          {ATTIRE_RESTRAINTS.map((rid) => {
                            const on = (cur.attire?.restraints || []).includes(rid);
                            return (
                              <button key={rid} type="button" data-restraint-act={rid} className={`dg-chip${on ? " is-on" : ""}`} disabled={!!busy} onClick={() => void callPost({ act: "restraint", restraint: rid }, `rest:${rid}`)}>
                                {ATTIRE_RESTRAINT_LABEL[rid]}{on ? " · 已上" : ""}
                              </button>
                            );
                          })}
                        </div>
                        <div className="dg-danger-zone">
                          <div className="dg-subhead">
                            <span>处置</span>
                            <small>放走会留下记忆；杀死不可逆。</small>
                          </div>
                          <div className="dg-pose-grid">
                            <button type="button" className="dg-btn-ghost" disabled={!!busy} onClick={() => void callPost({ act: "release" }, "release")}>
                              {isSelf ? "解开全部束缚" : "放走（留记忆）"}
                            </button>
                            {!isSelf && (
                              <button type="button" className="dg-btn-ghost is-danger" disabled={!!busy} onClick={() => setConfirmKill((v) => !v)}>杀死（不可逆）</button>
                            )}
                          </div>
                          {confirmKill && !isSelf && (
                            <div className="dg-confirm" role="alertdialog">
                              <div>取 {cur.name} 性命不可撤回，死讯会沿关系传播。</div>
                              <div className="dg-confirm-row">
                                <button type="button" disabled={!!busy} onClick={() => void callPost({ act: "kill", confirm: true }, "kill")}>确认杀死</button>
                                <button type="button" className="is-ghost" onClick={() => setConfirmKill(false)}>收手</button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="dg-actions-wrap">
                        <div className="dg-subhead">
                          <span>{({ talk: "对话与影响", sex: "性技能链", punish: "惩罚 · 对照敏感阈值", reward: "奖励与休养", spec: "烙印、露出与体内物" } as Partial<Record<DeskTab, string>>)[tab] || "固定动作"}</span>
                          <small>点前先看卡片上的门槛与判定；亮红「高危」会留下较重后果。</small>
                        </div>
                        {tab === "talk" && (
                          <div className="dg-chat" data-chat="free">
                            <div className="dg-chat-head">
                              <b>自由交谈 · 推演</b>
                              <small>对{isSelf ? "自己" : curPronoun}说任意的话——语气会被听进去，可能涨/掉数值；单句最多 +6，每轮总涨幅最多 +{CHAT_ROUND_CAP}，说满就只剩对话与反应。</small>
                            </div>
                            {(st.chatLog || []).length > 0 && (
                              <div className="dg-chat-log" aria-label="最近对话">
                                {(st.chatLog || []).slice(-6).map((m, i) => (
                                  <div key={`${m.at}-${i}`} className={`dg-chat-msg is-${m.role}`}>
                                    <span className="dg-chat-who">{m.role === "user" ? (isSelf ? "你" : "你") : cur.name}</span>
                                    <span className="dg-chat-text">{m.text}</span>
                                    {m.role === "her" && m.deltas && m.deltas.length > 0 && (
                                      <span className="dg-chat-deltas">{m.deltas.join(" · ")}</span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                            <div className="dg-chat-quick">
                              {(isSelf
                                ? ["……听话，别怕", "看着镜子里的自己", "说实话，想要什么", "你今天很好看", "……把腿分开"]
                                : ["乖，别怕，我陪着你", "跪好，看着我", "说实话，想要什么", curGender === "male" ? "你真好看" : "你真漂亮", "……把腿分开"]
                              ).map((q) => (
                                <button key={q} type="button" className="dg-chat-chip" disabled={!!busy || st.fainted} onClick={() => void sendChat(q)}>{q}</button>
                              ))}
                            </div>
                            <div className="dg-chat-input">
                              <textarea
                                rows={2}
                                value={chatText}
                                maxLength={160}
                                disabled={!!busy || st.fainted}
                                placeholder={st.fainted
                                  ? (isSelf ? "你已经昏过去了，先洗浴休整醒来…" : `${curPronoun}昏过去了，先洗浴休整让${curPronoun}醒来…`)
                                  : `写一句你想对${isSelf ? "自己" : curPronoun}说的话（Enter 发送，Shift+Enter 换行）`}
                                aria-label={`对${isSelf ? "自己" : curPronoun}说的话`}
                                onChange={(e) => setChatText(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendChat(); }
                                }}
                              />
                              <button type="button" className="dg-chat-send" disabled={!!busy || st.fainted || !chatText.trim()} onClick={() => void sendChat()}>
                                {busy.startsWith("chat:")
                                  ? (isSelf ? "在心里过了一遍…" : `${curPronoun}在听…`)
                                  : (isSelf ? "说给自己听" : `说给${curPronoun}听`)}
                              </button>
                            </div>
                            <div className="dg-chat-budget" title={`每轮总涨幅上限 ${CHAT_ROUND_CAP}`}>
                              <span>本轮推演值</span>
                              <i><b style={{ width: `${Math.min(100, Math.round((chatSpentThisRound / CHAT_ROUND_CAP) * 100))}%` }} /></i>
                              <em>+{chatSpentThisRound} / {CHAT_ROUND_CAP}</em>
                            </div>
                          </div>
                        )}
                        {btnGroups.map((g) => {
                          // v3.103 严格过滤（斯瑞）：按双方性别 / 自调 / 道具 / 状态判定为「不能用」的按钮直接不渲染——不显示灰按钮
                          const visible = g.buttons.filter((b) => {
                            if (lockOf(b.id)) return false;
                            return actionReadiness(b.id, st, coachOpts).status !== "locked";
                          });
                          return (
                          <div key={g.key} className={`dg-action-group is-${g.key}`} data-action-group={g.key}>
                            {g.title && (
                              <div className="dg-action-group-head">
                                <b>{g.title} · {visible.length}</b>
                                {g.sub && <span>{g.sub}</span>}
                              </div>
                            )}
                            {visible.length === 0 ? (
                              <div className="dg-action-empty">这里暂时没有能用的项目（不适用，或当前条件不足）。</div>
                            ) : (
                        <div className="dg-actions-grid">
                          {visible.map((b) => {
                            const lockReason = lockOf(b.id);
                            const rd: ActionReadiness = lockReason
                              ? { status: "locked", label: lockReason }
                              : actionReadiness(b.id, st, coachOpts);
                            const disabled = !!busy || rd.status === "locked" || rd.status === "done";
                            const adaptOpts = { target: cur.name, isSelf, targetGender: curGender, actorGender };
                            const btnLabel = isSelf && b.id === "self_masturbation"
                              ? "自慰（自己来）"
                              : adaptTrainingText(b.label, adaptOpts);
                            const btnHint = adaptTrainingText(b.hint, adaptOpts);
                            return (
                              <button
                                key={b.id}
                                type="button"
                                data-act={b.id}
                                className={`dg-action is-${rd.status}${b.danger ? " is-danger" : ""}`}
                                title={btnHint}
                                disabled={disabled}
                                onClick={() => void callPost({ act: "train", buttonId: b.id }, b.id)}
                              >
                                <span className="dg-action-top">
                                  <b>{busy === b.id ? "结算中…" : btnLabel}</b>
                                  {b.danger && <em>高危</em>}
                                </span>
                                <span className="dg-action-hint">{btnHint}</span>
                                <span className="dg-action-ready">{rd.label}</span>
                              </button>
                            );
                          })}
                        </div>
                            )}
                          </div>
                          );
                        })}
                        <p className="dg-mark" data-training-locknote={isSelf ? "self" : curGender} style={{ marginTop: 8, lineHeight: 1.6 }}>
                          {isSelf
                            ? "自调规则：只显示独处能完成的项目；不会内射自己，也不会受孕，二人与施予他人的项目不显示。"
                            : curGender === "male"
                              ? "男体适配：已按目标（男体）与施方性别过滤，不能用的项目不显示（其中需要女施主主导的骑乘、素股、乳首责、囊袋抚弄、前列腺按摩与四阶寸止挑战，只在施方为女性时出现）；通用项目照常可用。高潮后会进入短暂不应期，连用同一招效果递减、换招有新鲜感加成。"
                              : "女体适配：已按目标（女体）与施方性别过滤，不能用的项目不显示；通用项目照常可用。连用同一招效果递减、换招有新鲜感加成。"}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* 即时确定性反馈 + 最近结算记录 */}
                  <div className="dg-feedback" role="status" aria-live="polite">
                    <div className="dg-feedback-head">
                      <span>{feedback ? "回声" : cur.name}</span>
                      <span>{feedback?.label ? `${feedback.label} · 第 ${feedback.round ?? data?.round ?? "—"} 轮` : ""}</span>
                    </div>
                    <p className="dg-feedback-text">
                      {feedback?.reply || cur.lastLine || "点上方任意固定按钮，立即按前提与阈值结算并同步右侧 3D 素体。"}
                    </p>
                    {feedback && (
                      <div className="dg-feedback-deltas">
                        {(feedback.deltas || []).map((w, i) => <span key={i} className="dg-delta">{w}</span>)}
                        {feedback.ruleBreach && <span className="dg-mark">{feedback.ruleBreach}</span>}
                        {feedback.publicEvent && <span className="dg-mark">公开目击：{feedback.publicEvent}</span>}
                        {feedback.fainted && <span className="dg-mark is-danger">昏倒了 · 先洗浴休整</span>}
                        {feedback.creampie && <span className="dg-mark is-hot">被内射 · 是否会怀上要过些轮次才知</span>}
                        {feedback.pregnancyNotice && <span className="dg-mark is-hot">{feedback.pregnancyNotice}</span>}
                      </div>
                    )}
                    {feedback?.capsule && <div className="dg-capsule">{feedback.capsule}</div>}
                    {curHistory.length > 0 && (
                      <div className="dg-history">
                        <button type="button" className="dg-history-toggle" onClick={() => setShowAllHistory((v) => !v)}>
                          <span>调教记录 · 共 {curHistory.length} 条</span>
                          <span>{showAllHistory ? "收起 ▴" : "展开全部 ▾"}</span>
                        </button>
                        <ol className="dg-history-list">
                          {(showAllHistory ? curHistory : curHistory.slice(0, 3)).map((h) => (
                            <li key={h.id}>
                              <span className="dg-history-label">{h.label}</span>
                              <span className="dg-history-reply">
                                {h.reply}
                                {h.ruleBreach && <em>{h.ruleBreach}</em>}
                              </span>
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </div>

                  <div className="dg-card-status">
                    <AttireStatusBar attire={cur.attire} emptyText="身上没有束缚、体内物、痕迹与伤势。" />
                  </div>
                  <ScenePlayBar
                    sessionId={sessionId}
                    sceneLabel={isSelf ? "暗牢" : `暗牢 · ${cur.name}`}
                    tone="dark"
                    backdropImage="/game/ward/dungeon-passage.jpg"
                    target={isSelf ? undefined : cur.name}
                    openTheaterNonce={theaterNonce}
                    quickPrompts={
                      isSelf
                        ? ["调整呼吸缓口气", "检查身上的束缚与物件"]
                        : ["按规矩训诫几句", "试探对方眼下的口风", "细察神色与身体反应"]
                    }
                    placeholder={isSelf ? "承接上文直接推演…" : `对${cur.name}承接上文直接推演…`}
                    onTurnDone={() => {
                      void load();
                      notifyLedgerChanged("dungeon");
                    }}
                  />
                </>
              ) : (
                <div className="dg-empty">名册里暂时没有可调教的人。</div>
              )}
            </section>

            {/* 右侧：Doll3D 实时同步展示（高潮/受击/惊颤动画） */}
            <aside className="dg-stagecol">
              <div className="dg-stage-bar">
                <div className="dg-stage-who">
                  {cur?.name || "—"}
                  <span>{cur?.attire?.pose ? (ATTIRE_POSE_LABEL[cur.attire.pose as keyof typeof ATTIRE_POSE_LABEL] || cur.attire.pose) : "站好"}</span>
                </div>
                <div className="dg-side-seg">
                  <button type="button" className={side === "front" ? "is-on" : ""} onClick={() => setSide("front")}>正面</button>
                  <button type="button" className={side === "back" ? "is-on" : ""} onClick={() => setSide("back")}>背面</button>
                </div>
              </div>
              {pulse.kind !== "none" && (
                <div key={pulse.key} className="dg-reaction-pill" aria-live="polite">
                  动作回响 · {PULSE_LABEL[pulse.kind] || pulse.kind}
                </div>
              )}
              {contact.kind !== "none" && (
                <div key={`contact-${contact.key}`} className="dg-contact-pill" aria-live="polite">
                  {contact.kind === "foot" ? "足交动画 · 双足虚夹" : "手交 / 撸动动画 · 指掌套弄"}
                </div>
              )}
              {penetrate.kind !== "none" && (
                <div key={`pen-${penetrate.key}`} className="dg-contact-pill" aria-live="polite">
                  {penetrate.kind === "anus" ? "插入动画 · 后穴" : "插入动画 · 前穴"}
                </div>
              )}
              <div className="dg-figure">
                {cur && (
                  <Doll3D
                    key={`${cur.name}-${cur.gender || "female"}`}
                    gender={cur.gender === "male" ? "male" : "female"}
                    pose={cur.attire?.pose || "stand"}
                    side={side}
                    attire={cur.attire}
                    stage="dungeon"
                    showcase={false}
                    restraints={cur.attire?.restraints || []}
                    insertables={cur.attire?.insertables || []}
                    wounds={cur.attire?.wounds || []}
                    fearLevel={isSelf ? 0 : (st?.fear ?? cur.axes.fear)}
                    arousal={st?.climaxGauge ?? cur.axes.desire ?? 0}
                            reactionPulse={pulse.kind}
                    pulseKey={pulse.key}
                    contactMove={contact.kind}
                    contactKey={contact.key}
                    penetrateMove={penetrate.kind}
                    penetrateKey={penetrate.key}
                    hideControls
                  />
                )}
              </div>
              {(() => {
                const bead = (cur?.attire?.insertables || []).find((i) => i.where === "rear" && /珠|bead/i.test(String(i.name || ""))) as { depth?: number } | undefined;
                const depth = bead ? Math.max(1, Math.min(5, Math.round(Number(bead.depth) || 1))) : 0;
                const painVal = Math.max(0, Math.min(100, Math.round(Number(st?.pain) || 0)));
                return (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8, padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(201,168,106,0.28)", background: "rgba(20,16,14,0.45)", fontSize: 12, color: "#e8d5b8" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <span>拉珠 · {depth > 0 ? `体内 ${depth}/5 节（外露 ${Math.max(1, 6 - depth)} 节）` : "未塞入"}</span>
                      <span>痛感 {painVal}/100</span>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {depth === 0 ? (
                        <button type="button" className="dg-chip" disabled={!!busy} onClick={() => void callPost({ act: "train", buttonId: "insert_beads" }, "insert_beads")}>塞入第 1 节拉珠</button>
                      ) : (
                        <>
                          <button type="button" className="dg-chip" disabled={!!busy || depth >= 5} onClick={() => void callPost({ act: "train", buttonId: "bead_push" }, "bead_push")}>推进一节</button>
                          <button type="button" className="dg-chip" disabled={!!busy} onClick={() => void callPost({ act: "train", buttonId: "bead_pull" }, "bead_pull")}>{depth <= 1 ? "拔出最后一节" : "拔出一节"}</button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}
              <div className="dg-stage-foot">
                3D 实时同步：姿态、衣装穿脱、束缚、伤残、男偶性欲挺起 + 高潮射精/喷水与拉珠节数。
              </div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}

/** 与 training-buttons.gradeOfSkill 对齐的本地显示（避免在面板里再引一次完整工具函数）。 */
function gradeSkill(val: number): string {
  const v = Math.max(0, Math.min(100, Math.round(Number(val) || 0)));
  if (v <= 0) return "-";
  if (v < 15) return "E";
  if (v < 28) return "D-";
  if (v < 42) return "D";
  if (v < 56) return "C-";
  if (v < 70) return "C";
  if (v < 84) return "B";
  if (v < 94) return "A";
  return "S";
}
