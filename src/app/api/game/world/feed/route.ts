/**
 * /api/game/world/feed —— 「传音 · 世界动静」右侧动态流的数据源
 *
 * 一切皆正文，一切皆渲染 UI：这里不写库、不调模型、不造新事实——只把这一局
 * 已经落在 GameSession.extensions / GameSaga.characterSheets 里的东西读出来，
 * 聚合成「最近变化」条目与「联系人卡」。
 *
 *   GET /api/game/world/feed?sagaId=…&sessionId=…
 *   → { ok: true, items: FeedItem[], contacts: ContactCard[] }
 *
 * 数据来源（尽力而为：缺哪一样就少哪一类，绝不因此报错）：
 *   threads        —— 私聊 / 群聊线程（含 NPC 之间的会话）：传音条目 + 完整对话记录
 *   socialLog      —— 世界推演的交互流水：talk / ally / warn / mail / post / group → 传音；
 *                     trade → 交易；其余 → 事件
 *   npcEvents      —— 经历流：rumor 里「X托人带话给Y：「…」」解析成 NPC 传音；其余为事件
 *   worldEvents    —— 世界自己发生的事（事件）
 *   chatMemos      —— 聊完之后的记忆（事件）
 *   heard          —— 听闻录（事件）
 *   pendingInbound —— 待读的主动传音（传音，未读）
 *   links + characterSheets + 人物卡里的 relations —— 联系人卡、关系与「对方的人」
 *
 * 说明：Prisma 里没有独立的 ChatMessage 表；聊天记录全在 GameSession.extensions
 * 的 threads / socialLog / npcEvents … 里（见 src/core/game/world-inbox.ts、
 * world-chat.ts、world-relay.ts、session-extensions.ts）。这里只读那一份真相。
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { classifyError } from "@/lib/api-error";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { isPlayerAlias, BOND_LABEL } from "@/core/game/world-social";
import { isGenericName } from "@/core/game/character-admission";
// v3.36.0：滤掉旧「函数推演」留下的打听/递帖模板句与散列世界事件（新动静由 world-npc-drama 现写）
import { isLegacyNoise, isLegacyThreadTopic, isLegacyWorldTickEvent } from "@/core/game/world-feed-filter";
import {
  normalizeOffscreenConfig,
  normalizeOffscreenScenes,
  type OffscreenConfig,
  type OffscreenFocus,
  type OffscreenScene,
} from "@/core/game/offscreen-scene";
import { generateOffscreenSceneForSession } from "@/core/game/offscreen-scene-server";
import { getEffectiveConfig } from "@/core/llm/game-client";
import { stateWriter } from "@/core/game/state-write";
import { upsertPlot } from "@/core/game/world-plots";
import { describeClock, normalizeClock } from "@/core/game/world-clock";
import { normalizePlaces } from "@/core/game/place-ledger";

export const dynamic = "force-dynamic";

type FeedKind = "transmission" | "npc-transmission" | "trade" | "event";

interface FeedItem {
  id: string;
  at: number;
  round?: number;
  kind: FeedKind;
  from: string;
  to?: string;
  group?: boolean;
  preview: string;
  transcript: { from: string; text: string; at?: number }[];
  unread?: boolean;
}

interface ContactCard {
  name: string;
  gender?: string;
  relation?: string;
  note?: string;
  places?: string[];
  isNew?: boolean;
  contacts?: string[];
}

type AnyRec = Record<string, any>;

const MAX_ITEMS = 30;
const MAX_TRANSCRIPT = 20;
/** 这些社交动词算「传音」一类（socialLog.verb） */
const TALK_VERBS = new Set(["talk", "ally", "warn", "mail", "post", "group"]);

function clip(v: unknown, max = 140): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function pairKey(a: string, b: string): string {
  return [a, b].sort().join("|");
}

function roundOf(v: unknown): number {
  const n = Math.trunc(Number(v) || 0);
  return n > 0 ? n : 0;
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const sagaId = (sp.get("sagaId") || "").trim();
    const sessionId = (sp.get("sessionId") || "").trim();
    if (!sagaId || !sessionId) {
      return NextResponse.json({ ok: false, error: "缺少 sagaId 或 sessionId" }, { status: 400 });
    }

    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        sagaId: true,
        currentRound: true,
        updatedAt: true,
        extensions: true,
        saga: { select: { id: true, playAsName: true, characterSheets: true, relations: true } },
      },
    });
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    if (session.sagaId && session.sagaId !== sagaId) {
      return NextResponse.json({ ok: false, error: "这个会话不属于该游戏本" }, { status: 400 });
    }

    const saga = session.saga
      ?? (await prisma.gameSaga.findUnique({
        where: { id: sagaId },
        select: { id: true, playAsName: true, characterSheets: true, relations: true },
      }));

    const ext = parseExtensions(session.extensions);
    const updatedMs = session.updatedAt instanceof Date
      ? session.updatedAt.getTime()
      : (Number.isFinite(Date.parse(String(session.updatedAt))) ? Date.parse(String(session.updatedAt)) : Date.now());
    const playerName = clip(saga?.playAsName, 40);

    const isMe = (raw: string): boolean => {
      const s = clip(raw, 40);
      if (!s) return false;
      if (playerName && s === playerName) return true;
      return isPlayerAlias(s);
    };
    const isPerson = (raw: string): boolean => {
      const s = clip(raw, 40);
      return !!s && !isGenericName(s);
    };

    /** 去掉 at 的原始条目（at 最后按轮次与顺序统一盖章） */
    type RawItem = Omit<FeedItem, "at">;
    const raw: RawItem[] = [];
    const push = (item: RawItem) => {
      if (!item.preview && !(item.transcript || []).length) return;
      raw.push(item);
    };

    /** 每个人最近一次出现在动静里的轮次（联系人卡排序用） */
    const activity = new Map<string, number>();
    const note = (rawName: unknown, round: number) => {
      const n = clip(rawName, 40);
      if (!n || isMe(n) || !isPerson(n)) return;
      const prev = activity.get(n);
      if (prev === undefined || round > prev) activity.set(n, round);
    };

    // ── ① threads：私聊 / 群聊（含 NPC 之间的会话） ───────────────────────
    const threadPairRounds = new Set<string>();
    for (const t of ext.threads ?? []) {
      const withName = clip(t.with, 40);
      // v3.36.0：旧 drive 模板开的线程（topic 就是截断的「听说了「…」）整条不再显示；
      // 新的 NPC 传音线程 topic 取自传音正文本身，不受影响。
      if (isLegacyThreadTopic(t.topic)) continue;
      const members = (t.members || []).map((m) => clip(m, 40)).filter(Boolean);
      const msgs = Array.isArray(t.messages) ? t.messages : [];
      const last = msgs[msgs.length - 1];
      const round = roundOf(t.lastRound ?? last?.round ?? t.openedRound);
      let from = clip(last?.from, 40);
      let to = "";
      if (t.kind === "group") {
        from = from || members[0] || withName || "某人";
        to = withName || "群聊";
      } else if (from) {
        // 私聊：开口的人 → 另一个成员
        to = members.find((m) => m !== from) || (withName && withName !== from ? withName : "") || playerName || "你";
      } else {
        // 还没开口的线程：with 是收信人，members 里另一个就是发起方
        from = members.find((m) => m !== withName) || withName || playerName || "你";
        to = members.find((m) => m !== from) || (withName && withName !== from ? withName : "") || playerName || "你";
      }

      const transcript = msgs.slice(-MAX_TRANSCRIPT)
        .map((m) => ({ from: clip(m.from, 40) || "？", text: clip(m.text, 300) }))
        .filter((m) => !!m.text);
      // v3.36.0：不再截成两行半句——全文给出来（用户：「显示不全」）
      const preview = clip(last?.text, 300) || clip(t.topic, 300) || "（还没开口）";
      const involvesMe = isMe(from) || isMe(to);
      const kind: FeedKind = involvesMe ? "transmission" : "npc-transmission";
      if (kind === "npc-transmission" && isLegacyNoise(preview)) continue;
      const readUpTo = ext.chatRead?.[t.id] ?? 0;
      const unread = kind === "transmission" && !!last && last.by !== "player" && roundOf(last.round) > readUpTo;

      push({
        id: `thread:${t.id}`,
        round,
        kind,
        from: from || "某人",
        ...(to ? { to } : {}),
        ...(t.kind === "group" ? { group: true } : {}),
        preview,
        transcript,
        ...(unread ? { unread: true } : {}),
      });

      threadPairRounds.add(`${pairKey(from, to)}@${round}`);
      if (t.openedRound) threadPairRounds.add(`${pairKey(from, to)}@${roundOf(t.openedRound)}`);
      note(from, round);
      note(to, round);
      for (const m of members) note(m, round);
    }

    // ── ② socialLog：世界推演的交互流水 ─────────────────────────────────
    for (const s of ext.socialLog ?? []) {
      const actor = clip(s.actor, 40);
      const target = clip(s.target, 40);
      const round = roundOf(s.round);
      const verb = String(s.verb || "");
      const text = clip(s.text, 300) || clip(s.motive, 160);
      if (!actor || !text) continue;
      if (isLegacyNoise(text) || isLegacyNoise(String(s.motive || ""))) continue;

      let kind: FeedKind;
      if (verb === "trade") kind = "trade";
      else if (TALK_VERBS.has(verb)) kind = isMe(actor) || isMe(target) ? "transmission" : "npc-transmission";
      else kind = "event";

      // 同一段传音已经有线程记录了，就不再来一条流水（避免 A→B 传音出现两遍）
      if (verb === "talk" && threadPairRounds.has(`${pairKey(actor, target)}@${round}`)) continue;

      push({
        id: `social:${clip(s.id, 40) || `${actor}-${target}-${round}`}`,
        round,
        kind,
        from: actor,
        ...(target ? { to: target } : {}),
        preview: clip(text, 300),
        transcript: [{ from: actor, text }],
      });
      note(actor, round);
      note(target, round);
    }

    // ── ③ npcEvents：清洗掉 reaction / autonomy / panel / minor 噪声，修复 JSON 泄露 ──
    const npcSeen = new Set<string>();
    for (const e of ext.npcEvents ?? []) {
      const kindRaw = String(e.kind || "");
      if (kindRaw === "reaction" || kindRaw === "autonomy" || kindRaw === "panel") continue;
      if ((e as AnyRec).weight === "minor") continue;
      let line = clip(e.line, 300);
      if (line.startsWith("{") && line.includes('"line"')) {
        try {
          const parsedLine = JSON.parse(line);
          if (parsedLine && typeof parsedLine.line === "string") line = clip(parsedLine.line, 300);
        } catch {
          // 保持原样
        }
      }
      if (!line) continue;
      if (isLegacyNoise(line)) continue;
      const round = roundOf(e.round);
      const who = (e.who || []).map((w) => clip(w, 40)).filter(Boolean);
      const relay = line.match(/^(.+?)托人带话给(.+?)：「(.+)」$/);

      let kind: FeedKind;
      let from = who[0] || "某人";
      let to = who[1] || "";
      let preview = clip(line, 300);
      let transcript: FeedItem["transcript"] = [{ from, text: line }];

      if (relay) {
        from = clip(relay[1], 40) || from;
        to = clip(relay[2], 40) || to;
        const said = clip(relay[3], 300);
        kind = isMe(from) || isMe(to) ? "transmission" : "npc-transmission";
        preview = clip(said, 300) || preview;
        transcript = [{ from, text: said || line }];
      } else if (e.kind === "trade") {
        kind = "trade";
      } else {
        kind = "event";
      }

      const dedupeKey = `${round}|${from}|${preview}`;
      if (npcSeen.has(dedupeKey)) continue;
      npcSeen.add(dedupeKey);

      push({
        id: `npc:${clip(e.id, 40) || `${round}-${from}-${preview.slice(0, 12)}`}`,
        round,
        kind,
        from,
        ...(to ? { to } : {}),
        preview,
        transcript,
      });
      for (const w of who) note(w, round);
      note(from, round);
      note(to, round);
    }

    // ── ④ worldEvents：世界自己发生的事 ─────────────────────────────────
    for (const w of ext.worldEvents ?? []) {
      const text = clip(w.text, 300);
      if (!text) continue;
      if (isLegacyWorldTickEvent(w as AnyRec)) continue;
      // v3.41.0：世情只留真正的大事（importance === "major"）——宗主更替、战争、气运、秘境现世；
      // 旧世界观推演变出来的 notable 小事不再混进「世情」。
      if (w.importance !== "major") continue;
      const round = roundOf(w.round);
      const place = clip(w.place, 30) || "世间";
      push({
        id: `world:${clip(w.id, 40) || `${round}-${place}-${text.slice(0, 12)}`}`,
        round,
        kind: "event",
        from: place,
        preview: clip(text, 300),
        transcript: [{ from: place, text }],
      });
    }

    // ── ⑤ chatMemos（v3.41.0 起不再进「世情」：聊完的备忘不算大事） ─────────
    for (const m of ([] as NonNullable<typeof ext.chatMemos>)) {
      const npc = clip(m.npc, 40);
      const fact = clip(m.fact, 200);
      if (!npc || !fact) continue;
      const round = roundOf(m.round);
      push({
        id: `memo:${clip(m.id, 60) || `${npc}-${round}`}`,
        round,
        kind: "event",
        from: npc,
        preview: clip(fact, 300),
        transcript: [{ from: npc, text: fact }],
      });
      note(npc, round);
    }

    // ── ⑥ heard（v3.41.0 起不再进「世情」：听来的闲话不算大事） ─────────────
    for (const h of ([] as NonNullable<typeof ext.heard>)) {
      const name = clip(h.name, 40);
      const desc = clip(h.desc, 160) || clip(h.role, 60);
      if (!name || !desc) continue;
      const round = roundOf(h.lastRound);
      const teller = Array.isArray(h.from) ? clip(h.from[0], 40) : "";
      const line = `${name}：${desc}`;
      push({
        id: `heard:${name}:${round}`,
        round,
        kind: "event",
        from: teller && isPerson(teller) ? teller : name,
        preview: clip(line, 300),
        transcript: [{ from: teller || "听闻", text: line }],
      });
      note(name, round);
      note(teller, round);
    }

    // ── ⑦ pendingInbound：待读的主动传音 ─────────────────────────────────
    for (const p of ext.pendingInbound ?? []) {
      const from = clip(p.from, 40);
      const reason = clip(p.reason, 160);
      if (!from || !reason) continue;
      const round = roundOf(p.round);
      push({
        id: `inbound:${clip(p.id, 60) || `${from}-${round}`}`,
        round,
        kind: isMe(from) ? "event" : "transmission",
        from,
        to: playerName || "你",
        preview: clip(reason, 300),
        transcript: [{ from, text: reason }],
        ...(p.delivered ? {} : { unread: true }),
      });
      note(from, round);
    }

    // ── 去重、盖时间戳、排序、截断 ───────────────────────────────────────
    const byId = new Map<string, RawItem>();
    for (const it of raw) if (!byId.has(it.id)) byId.set(it.id, it);
    const listed = Array.from(byId.values()).map((it, seq) => ({ it, seq, round: roundOf(it.round) }));
    listed.sort((a, b) => (a.round - b.round) || (a.seq - b.seq));
    const topRound = listed.reduce((m, x) => Math.max(m, x.round), roundOf(session.currentRound));
    const stamped: FeedItem[] = listed.map((x, i) => ({
      ...x.it,
      at: updatedMs - (topRound - x.round) * 60_000 + i * 5,
      round: x.round,
    }));
    stamped.sort((a, b) => (b.at - a.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const items: FeedItem[] = stamped.slice(0, MAX_ITEMS);

    // ── 联系人卡 ─────────────────────────────────────────────────────────
    const sheetsRaw = saga?.characterSheets;
    const sheets: Record<string, AnyRec> = sheetsRaw && typeof sheetsRaw === "object" && !Array.isArray(sheetsRaw)
      ? (sheetsRaw as Record<string, AnyRec>)
      : {};
    const sheetSet = new Set<string>();
    const sheetOrder = new Map<string, number>();
    for (const k of Object.keys(sheets)) {
      const n = clip(k, 40);
      if (!n || !isPerson(n) || isMe(n)) continue;
      if (!sheetSet.has(n)) {
        sheetOrder.set(n, sheetOrder.size);
        sheetSet.add(n);
      }
    }

    /** 某人的联系人（传音关系互为好友 + 人物卡 relations 里的对象） */
    const contactsOf = new Map<string, string[]>();
    const addContact = (owner: string, other: string) => {
      const a = clip(owner, 40);
      const b = clip(other, 40);
      if (!a || !b || a === b) return;
      const list = contactsOf.get(a) ?? [];
      if (!list.includes(b)) list.push(b);
      contactsOf.set(a, list);
    };

    const links = Array.isArray(ext.links) ? ext.links : [];
    const linkNames = new Set<string>();
    for (const l of links) {
      if (l.status !== "accepted") continue;
      const a = clip(l.a, 40);
      const b = clip(l.b, 40);
      if (!a || !b) continue;
      addContact(a, b);
      addContact(b, a);
      // 有传音关系但卡上还没建的人也要出现在联系人里（标「新」）
      for (const n of [a, b]) if (isPerson(n) && !isMe(n)) linkNames.add(n);
    }

    // 人物卡的 relations 里写的「另一个人」（如 扫阁老者 卡里的 亡妻 / 主事 / 小沙弥）
    const relCards = new Map<string, { relation?: string; owner: string }>();
    for (const owner of sheetSet) {
      const s = sheets[owner];
      const rels = s && Array.isArray(s.relations) ? s.relations : [];
      for (const r of rels) {
        if (!r || typeof r !== "object" || Array.isArray(r)) continue;
        const rn = clip((r as AnyRec).name, 30);
        if (!rn || rn === owner || isMe(rn) || !isPerson(rn)) continue;
        const rel = clip((r as AnyRec).relation, 16);
        addContact(owner, rn);
        addContact(rn, owner);
        if (!relCards.has(rn)) relCards.set(rn, { ...(rel ? { relation: rel } : {}), owner });
      }
    }

    const names = new Set<string>();
    for (const n of sheetSet) names.add(n);
    for (const n of activity.keys()) names.add(n);
    for (const n of linkNames) names.add(n);
    for (const n of relCards.keys()) names.add(n);

    const buildCard = (name: string): ContactCard => {
      const s: AnyRec = sheets[name] && typeof sheets[name] === "object" ? sheets[name] : {};
      const card: ContactCard = { name };

      const gender = clip(s.gender, 8) || clip(s.sex, 8);
      if (gender) card.gender = gender;

      // 关系：先看与主角的传音缘分（bond），再看人物卡里写的第一条关系，最后看「是谁的关系人」
      let relation = "";
      if (playerName) {
        const link = links.find(
          (l) => l.status === "accepted"
            && ((clip(l.a, 40) === name && clip(l.b, 40) === playerName) || (clip(l.b, 40) === name && clip(l.a, 40) === playerName))
        );
        if (link?.bond && BOND_LABEL[link.bond]) relation = BOND_LABEL[link.bond];
      }
      if (!relation) {
        const rels = Array.isArray(s.relations) ? s.relations : [];
        for (const r of rels) {
          if (typeof r === "string" && r.trim()) { relation = clip(r, 40); break; }
        }
      }
      if (!relation) {
        const rc = relCards.get(name);
        if (rc?.relation) relation = clip(rc.relation, 24);
      }
      if (relation) card.relation = relation;

      // 说明：身份小串（title · role · faction · realm）；没有就退到背景或来历
      const bits: string[] = [];
      for (const f of [s.title, s.role, s.faction, s.realm]) {
        const v = clip(f, 16);
        if (v && !bits.includes(v)) bits.push(v);
      }
      let note = bits.join(" · ").slice(0, 60);
      if (!note) {
        if (!sheetSet.has(name)) {
          const rc = relCards.get(name);
          note = rc ? `「${rc.owner}」的人物关系里提到的人` : "传音里新出现的人物";
        } else {
          note = clip(s.background ?? s.notes ?? s.personality, 46);
        }
      }
      if (note) card.note = note;

      // 地点：人物卡 status.location / location / place 有才给
      const locRaw = s && typeof s.status === "object" && s.status
        ? (s.status.location ?? s.status.place)
        : (s.location ?? s.place);
      const loc = clip(locRaw, 20);
      if (loc) card.places = [loc];

      if (!sheetSet.has(name)) card.isNew = true;
      const cc = (contactsOf.get(name) ?? []).filter((n) => n && n !== name);
      if (cc.length) card.contacts = cc.slice(0, 12);
      return card;
    };

    const contacts: ContactCard[] = Array.from(names)
      .filter((n) => isPerson(n) && !isMe(n))
      .map(buildCard)
      .sort((a, b) => {
        const aa = activity.get(a.name) ?? 0;
        const bb = activity.get(b.name) ?? 0;
        if (bb !== aa) return bb - aa;
        const ao = sheetOrder.get(a.name);
        const bo = sheetOrder.get(b.name);
        if (ao !== undefined && bo !== undefined && ao !== bo) return ao - bo;
        if (ao !== undefined && bo === undefined) return -1;
        if (ao === undefined && bo !== undefined) return 1;
        return a.name.localeCompare(b.name, "zh-Hans-CN");
      });

    const scenes: OffscreenScene[] = normalizeOffscreenScenes(ext.offscreenScenes)
      .slice()
      .sort((a, b) => ((b.seq || 0) - (a.seq || 0)) || (b.round - a.round) || (b.createdAt - a.createdAt));
    const config: OffscreenConfig = normalizeOffscreenConfig(ext.offscreenConfig);

    return NextResponse.json({ ok: true, items, contacts, scenes, config });
  } catch (e) {
    const { error, status } = classifyError(e);
    return NextResponse.json({ ok: false, error }, { status: status || 500 });
  }
}

/**
 * POST /api/game/world/feed —— 手动「再窥一幕」/「接着听」（续写同一幕）
 * 入参：{ sagaId, sessionId, focus?: "auto"|"self"|"world", hint?: string, continueSceneId?: string }
 * 不修改 GameState、不写进主角记忆；若幕后拍板了暗谋，同步落账 extensions.plots。
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const sagaId = String(body?.sagaId || "").trim();
    const sessionId = String(body?.sessionId || "").trim();
    const focusRaw = String(body?.focus || "auto").trim();
    const focus: OffscreenFocus = focusRaw === "self" || focusRaw === "world" ? focusRaw : "auto";
    const hint = clip(body?.hint, 160);
    const continueSceneId = String(body?.continueSceneId || "").trim();
    if (!sagaId || !sessionId) {
      return NextResponse.json({ ok: false, error: "缺少 sagaId 或 sessionId" }, { status: 400 });
    }

    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        sagaId: true,
        currentRound: true,
        extensions: true,
        saga: { select: { id: true, playAsName: true, characterSheets: true, relations: true } },
      },
    });
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    if (session.sagaId && session.sagaId !== sagaId) {
      return NextResponse.json({ ok: false, error: "这个会话不属于该游戏本" }, { status: 400 });
    }

    const saga = session.saga ?? await prisma.gameSaga.findUnique({
      where: { id: sagaId },
      select: { id: true, playAsName: true, characterSheets: true, relations: true },
    });
    if (!saga) return NextResponse.json({ ok: false, error: "找不到该游戏本" }, { status: 404 });

    const latestStates = await prisma.gameState.findMany({
      where: { sessionId },
      orderBy: { round: "desc" },
      take: 2,
      select: { round: true, narrative: true },
    });
    const recentNarrative = latestStates.slice().reverse().map((s) => s.narrative).filter(Boolean).join("\n\n");
    const ext = parseExtensions(session.extensions);
    const existingScenes = normalizeOffscreenScenes(ext.offscreenScenes);
    const continueFrom = continueSceneId
      ? existingScenes.find((s) => s.id === continueSceneId)
      : undefined;
    if (continueSceneId && !continueFrom) {
      return NextResponse.json({ ok: false, error: "没找到要续写的那一幕" }, { status: 404 });
    }
    const nextSeq = existingScenes.reduce((m, s) => Math.max(m, s.seq || 0), 0) + 1;

    const sheets = saga.characterSheets && typeof saga.characterSheets === "object" && !Array.isArray(saga.characterSheets)
      ? (saga.characterSheets as Record<string, AnyRec>)
      : {};
    const relations = saga.relations && typeof saga.relations === "object" && !Array.isArray(saga.relations)
      ? (saga.relations as Record<string, { level?: number; reason?: string }>)
      : undefined;
    const round = Math.max(1, session.currentRound || latestStates[0]?.round || 1);
    const llmConfig = await getEffectiveConfig();

    const scene = await generateOffscreenSceneForSession({
      sagaId,
      sessionId,
      round,
      narrative: recentNarrative,
      place: normalizePlaces(ext.places).current || "",
      timeLabel: describeClock(normalizeClock(ext.clock)),
      ext,
      sheets,
      relations,
      playerName: clip(saga.playAsName, 24),
      llmConfig,
      focus: continueFrom?.focus || focus,
      hint: hint || continueFrom?.hint,
      continueFrom,
      seq: continueFrom?.seq ?? nextSeq,
    });

    if (!scene) {
      return NextResponse.json({ ok: false, error: "此刻风平浪静，没能窥到合适的幕后戏，请稍后再试" }, { status: 422 });
    }

    const updatedScenes = await stateWriter.exclusive("session:" + sessionId, async () => {
      const latest = await prisma.gameSession.findUnique({
        where: { id: sessionId },
        select: { extensions: true },
      });
      const latestExt = parseExtensions(latest?.extensions);
      const baseScenes = normalizeOffscreenScenes(latestExt.offscreenScenes);
      let nextScenes: OffscreenScene[];
      if (continueFrom) {
        const idx = baseScenes.findIndex((s) => s.id === continueFrom.id);
        nextScenes = idx >= 0
          ? baseScenes.map((s, i) => (i === idx ? scene : s))
          : normalizeOffscreenScenes([...baseScenes, scene]);
      } else {
        const seqNow = baseScenes.reduce((m, s) => Math.max(m, s.seq || 0), 0) + 1;
        nextScenes = normalizeOffscreenScenes([...baseScenes, { ...scene, seq: scene.seq || seqNow }]);
      }
      const patch: Record<string, unknown> = { offscreenScenes: nextScenes };
      if (scene.plot) {
        patch.plots = upsertPlot(latestExt.plots, {
          owner: scene.plot.owner,
          target: scene.plot.target,
          goal: scene.plot.goal,
          allies: scene.plot.allies,
          note: scene.outcome,
          round,
        });
      }
      const merged = mergeExtensions(latest?.extensions, patch as any);
      await prisma.gameSession.update({
        where: { id: sessionId },
        data: { extensions: merged as any },
      });
      return nextScenes
        .slice()
        .sort((a, b) => ((b.seq || 0) - (a.seq || 0)) || (b.round - a.round) || (b.createdAt - a.createdAt));
    });

    const config = normalizeOffscreenConfig(ext.offscreenConfig);
    return NextResponse.json({ ok: true, scene, scenes: updatedScenes, config });
  } catch (e) {
    const { error, status } = classifyError(e);
    return NextResponse.json({ ok: false, error }, { status: status || 500 });
  }
}

/**
 * PATCH /api/game/world/feed —— 保存幕后自动开关、频率、倾向与常驻引导词
 */
export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const sagaId = String(body?.sagaId || "").trim();
    const sessionId = String(body?.sessionId || "").trim();
    const incoming = body?.config && typeof body.config === "object" ? body.config : null;
    if (!sagaId || !sessionId || !incoming) {
      return NextResponse.json({ ok: false, error: "缺少 sagaId / sessionId / config" }, { status: 400 });
    }

    const savedConfig = await stateWriter.exclusive("session:" + sessionId, async () => {
      const latest = await prisma.gameSession.findUnique({
        where: { id: sessionId },
        select: { extensions: true, sagaId: true },
      });
      if (!latest) throw Object.assign(new Error("找不到这个会话"), { status: 404 });
      if (latest.sagaId && latest.sagaId !== sagaId) {
        throw Object.assign(new Error("这个会话不属于该游戏本"), { status: 400 });
      }
      const latestExt = parseExtensions(latest.extensions);
      const nextCfg = normalizeOffscreenConfig({
        ...normalizeOffscreenConfig(latestExt.offscreenConfig),
        ...incoming,
      });
      const merged = mergeExtensions(latest.extensions, { offscreenConfig: nextCfg } as any);
      await prisma.gameSession.update({
        where: { id: sessionId },
        data: { extensions: merged as any },
      });
      return nextCfg;
    });

    return NextResponse.json({ ok: true, config: savedConfig });
  } catch (e) {
    const { error, status } = classifyError(e);
    return NextResponse.json({ ok: false, error }, { status: status || 500 });
  }
}
