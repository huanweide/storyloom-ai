/**
 * 势力 · 认知卡与投帖（v3.41.0；05 组织与组队升级）
 *   GET  /api/game/world/faction?sessionId=…            → 所有势力的「角色卡」与组织视角视图（门外隐藏暗谋与账本）
 *   POST { sessionId, action:"scout", name }             → 在故事里打听一个势力（一拍一次，由模型给出 1–2 条新见闻）
 *   POST { sessionId, action:"apply", name, note }       → 投帖自荐：由对方（执事/掌门）裁断——当场收 / 给差事考核 / 不收
 *   POST { sessionId, action:"organize", name }          → 由模型按构想创建全新组织（禁止空壳与复制粘贴）
 *   POST { sessionId, action:"dispatch", name, note, members?, destination?, mission?, risk?, duration? }
 *                                                        → 自由选队出勤（校验在岗、配装、护卫、行粮与首领裁断）
 *   POST { sessionId, action:"recall", name, note? }     → 本门成员提前发起回撤
 *   POST { sessionId, action:"recruit", name, candidate? }→ 动态招新（按招人理念真实录用或拒绝）
 *   POST { sessionId, action:"craft", name, member, slot, requestId? }
 *                                                        → 按配方真实耗料扣银打造并签发凭证领取（缺料 409 不造物）
 *   POST { sessionId, action:"revoke", name, voucherId, reason? }
 *                                                        → 挂失/撤销凭证（不自动免费补发）
 *   POST { sessionId, action:"deposit", name, silver?, materials?, requestId? }
 *                                                        → 从玩家真实钱包/行囊向组织库房注资交料
 * 功绩仍从真实的 NpcEvent / socialLog / 兑现的约定里算（deriveFactionContribution），不提供一键加入或一键记功。
 */
import {
  admitPlayerToOrder,
  canNegotiateJoinAt,
  craftAndClaim,
  depositTreasury,
  designOrder,
  discoverOrderSite,
  dispatchOrder,
  enqueueCandidate,
  evaluateCandidate,
  found,
  hasFactionClue,
  orderPublicView,
  planOrderSite,
  recallOrder,
  reconcileOrders,
  revokeVoucher,
  type OrderPerson,
} from "@/core/game/orders";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { completeText } from "@/core/llm/game-client";
import {
  buildFactionCardView, buildFactionScoutPrompt, parseFactionFactsAnswer,
  buildFactionApplyPrompt, parseFactionApplyAnswer,
  addFactionFacts, patchFactionLore, pushFactionApplication, normalizeFactionLore,
  standingOf, type FactionCardView,
} from "@/core/game/faction-lore";
import { deriveFactionsFromSheets, normalizeMyFactions, type FactionInfo } from "@/core/game/world-factions";
import { factionWorldDossier, fuseFactionInfos } from "@/core/game/faction-world";
import { normalizeAcquaintances, mergeAcquaintanceEdges, deriveAcquaintanceEdges, acquaintancesOf } from "@/core/game/world-acquaintance";
import { appendEvent, normalizeNpcEvents } from "@/core/game/world-memory";
import { normalizeEconomy } from "@/core/game/economy";
import { applyMoneyChanges } from "@/core/game/currency";
import type { GameItem } from "@/core/game/types";

export const dynamic = "force-dynamic";

type AnyRec = Record<string, any>;

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

async function load(sessionId: string) {
  return prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      updatedAt: true,
      extensions: true,
      currentRound: true,
      saga: { select: { id: true, updatedAt: true, playAsName: true, characterSheets: true, sourceSnapshot: true } },
      states: { orderBy: { round: "desc" }, take: 1, select: { id: true, round: true, items: true } },
    },
  });
}

function itemsOf(session: AnyRec): GameItem[] {
  const raw = session?.states?.[0]?.items;
  return Array.isArray(raw) ? (JSON.parse(JSON.stringify(raw)) as GameItem[]) : [];
}

function sheetsOf(saga: AnyRec | null | undefined): Record<string, AnyRec> {
  const s = saga?.characterSheets;
  return s && typeof s === "object" && !Array.isArray(s) ? (JSON.parse(JSON.stringify(s)) as Record<string, AnyRec>) : {};
}

function factionInfosOf(sheets: Record<string, AnyRec>, ext: ReturnType<typeof parseExtensions>, snapshot?: unknown): FactionInfo[] {
  const derived = fuseFactionInfos(deriveFactionsFromSheets(sheets), snapshot);
  const byName = new Map<string, FactionInfo>();
  for (const f of derived) byName.set(f.name, f);
  for (const m of ext.factions || []) {
    if (!byName.has(m.name)) byName.set(m.name, { name: m.name, members: [], leaders: [] });
  }
  for (const l of ext.factionLore || []) {
    if (!byName.has(l.name)) byName.set(l.name, { name: l.name, members: [], leaders: [] });
  }
  return Array.from(byName.values());
}

function knownNamesOf(session: AnyRec, ext: ReturnType<typeof parseExtensions>, playerName: string): string[] {
  try {
    const edges = mergeAcquaintanceEdges(
      normalizeAcquaintances(ext.acquaintances),
      deriveAcquaintanceEdges({
        playerName, round: session.currentRound || 0,
        present: Array.isArray((ext.places as any)?.present) ? (ext.places as any).present : undefined,
        threads: ext.threads, events: ext.npcEvents, socialLog: ext.socialLog, links: ext.links,
        setup: (session.saga as AnyRec | null)?.sourceSnapshot,
      })
    );
    const list = acquaintancesOf(edges, playerName);
    return Array.from(new Set([...list, playerName]));
  } catch {
    return [playerName];
  }
}

function viewsOf(session: AnyRec, ext: ReturnType<typeof parseExtensions>, playerName: string): FactionCardView[] {
  const sheets = sheetsOf(session.saga);
  const known = knownNamesOf(session, ext, playerName);
  const snapshot = (session.saga as AnyRec | null)?.sourceSnapshot;
  return factionInfosOf(sheets, ext, snapshot).map((info) =>
    buildFactionCardView({
      info, lore: ext.factionLore, mine: ext.factions, playerName,
      knownNames: known, events: ext.npcEvents, socialLog: ext.socialLog, promises: ext.promises,
      world: factionWorldDossier(info.name, snapshot),
      sheets,
    })
  );
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sessionId = (url.searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const session = await load(sessionId);
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const ext = parseExtensions(session.extensions);
    const playerName = session.saga?.playAsName || "";
    const sheets = sheetsOf(session.saga);
    const items = itemsOf(session);
    const place = !ext.journey ? ext.places?.current || "" : "";
    const known = knownNamesOf(session, ext, playerName);
    const knownSet = new Set(known);
    const orderByName = new Map((ext.orders || []).map((o) => [o.name, o]));
    const rawFactions = viewsOf(session, ext, playerName).map((f) => {
      const inside = f.standing === "member";
      const ord = orderByName.get(f.name);
      const rumored = ord?.rumoredMembers?.[playerName] || [];
      const visibleNames = new Set([...known, ...rumored]);
      if (inside) return f;
      // 冰山理论：门外绝不暴露精确人数与未认识角色卡，仅留已知真人与职位
      return {
        ...f,
        memberCount: 0,
        members: f.members.filter((m) => visibleNames.has(m)),
        memberCards: (f.memberCards || []).filter((mc) => visibleNames.has(mc.name)),
        leader: f.leader && visibleNames.has(f.leader) ? f.leader : "",
        knownMembers: f.knownMembers.filter((m) => visibleNames.has(m)),
        lorePct: 0,
      };
    });
    return NextResponse.json({
      ok: true,
      playerName,
      round: session.currentRound || 0,
      factions: rawFactions,
      orders: (ext.orders || []).map((o) => {
        const inside = Boolean(ext.factions?.some((f) => f.name === o.name));
        const local = o.sites.some((s) => s.status === "active" && s.name === place && (inside || s.discoveredBy.includes(playerName) || s.discoveredBy.includes("*")));
        return orderPublicView(o, { inside, local, playerName, sheets, items, playerPlace: place, inJourney: Boolean(ext.journey), knownNames: known });
      }),
      note: "",
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 200) }, { status: 500 });
  }
}

async function saveCas(
  session: AnyRec,
  extPatch: AnyRec,
  opts: { sheets?: Record<string, AnyRec>; items?: GameItem[]; round: number }
): Promise<boolean> {
  const nextExt = mergeExtensions(session.extensions, extPatch);
  return prisma.$transaction(async (tx) => {
    const saved = await tx.gameSession.updateMany({
      where: { id: session.id, currentRound: opts.round, updatedAt: session.updatedAt },
      data: { extensions: nextExt as any },
    });
    if (!saved.count) return false;
    if (opts.sheets && session.saga) {
      const r = await tx.gameSaga.updateMany({
        where: { id: session.saga.id, updatedAt: session.saga.updatedAt },
        data: { characterSheets: opts.sheets as any },
      });
      if (!r.count) throw Error("名册已变动，请重新查看");
    }
    if (opts.items && session.states?.[0]) {
      await tx.gameState.update({
        where: { id: session.states[0].id },
        data: { items: opts.items as any },
      });
    }
    return true;
  });
}

export async function POST(req: Request) {
  try {
    let body: AnyRec;
    try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "请求格式不对" }, { status: 400 }); }
    const sessionId = String(body?.sessionId || "").trim();
    const action = String(body?.action || "").trim();
    const name = String(body?.name || "").trim();
    if (!sessionId || !name) return NextResponse.json({ ok: false, error: "缺少 sessionId / name" }, { status: 400 });
    const session = await load(sessionId);
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const ext = parseExtensions(session.extensions);
    const playerName = session.saga?.playAsName || "";
    if (!playerName) return NextResponse.json({ ok: false, error: "上帝视角 / 未扮演任何角色，不能投帖或打听——先切回沉浸或指定一个角色" }, { status: 400 });
    const round = session.currentRound || 0;
    const sheets = sheetsOf(session.saga);
    const items = itemsOf(session);
    const mine = normalizeMyFactions(ext.factions);
    const lore = normalizeFactionLore(ext.factionLore);
    const snapshot = (session.saga as AnyRec | null)?.sourceSnapshot;
    const infos = factionInfosOf(sheets, ext, snapshot);

    // ── 创建新组织 ──────────────────────────────────────────────────────
    if (action === "organize") {
      const saga = session.saga;
      if (!saga || name.length > 320) return NextResponse.json({ ok: false, error: "请在游戏本里写下三百二十字以内的构想" }, { status: 400 });
      const old = ext.orders || [];
      const raw = await completeText(
        designOrder,
        JSON.stringify({ idea: name, avoid: [playerName, ...Object.keys(sheets).slice(0, 80), ...infos.map((f) => f.name)] }),
        { temperature: 0.8, maxTokens: 3800 }
      ).catch(() => "");
      if (!raw.trim()) return NextResponse.json({ ok: false, error: "模型未作答，未改变组织或名册" }, { status: 503 });
      let next = old;
      let roster = sheets;
      let created = name;
      try {
        const made = found(raw, sheets, old, round, infos.map((f) => f.name));
        next = made.orders;
        roster = made.sheets;
        created = next.at(-1)!.name;
        if ((playerName in roster && !(playerName in sheets)) || next.at(-1)!.candidate.name === playerName) throw Error("不可占用玩家名字");
      } catch (err: any) {
        return NextResponse.json({ ok: false, error: String(err?.message || "模型方案缺项、重名或格式错误，未写入") }, { status: 422 });
      }
      const ok = await saveCas(session, { orders: next }, { sheets: roster, round });
      if (!ok) return NextResponse.json({ ok: false, error: "回合发生变化，请重新查看" }, { status: 409 });
      return NextResponse.json({ ok: true, name: created });
    }

    // ── 自由选队出勤 ────────────────────────────────────────────────────
    if (action === "dispatch") {
      const old = ext.orders || [];
      const current = old.find((o) => o.name === name);
      if (!current || !ext.factions?.some((f) => f.name === name) || sheets[current.members[0].name]?.dead) {
        return NextResponse.json({ ok: false, error: "仅本门成员可向在任首领提议出队" }, { status: 409 });
      }
      if (current.phase === "在外" || current.phase === "交锋") {
        return NextResponse.json({ ok: false, error: "当前已有队伍在外执行任务，先待其归驻或撤回" }, { status: 409 });
      }
      const note = String(body.note || "").trim().slice(0, 200);
      if (!note) return NextResponse.json({ ok: false, error: "请写明组队目的" }, { status: 400 });
      const selectedMembers = Array.isArray(body.members)
        ? body.members.map((x: unknown) => String(x || "").trim()).filter(Boolean)
        : undefined;
      const leaderIsPlayer = Boolean(sheets[playerName]?.orderLeader && sheets[playerName]?.orderId === current.id);
      let mission = String(body.mission || "").trim();
      let destination = String(body.destination || "").trim();
      if (!leaderIsPlayer) {
        const raw = await completeText(
          "你是组织首领，按理念、野心和提议决定是否出队。只给 JSON {accept:boolean,mission:具体行动,destination:地点}。",
          JSON.stringify({ creed: current.creed, ambition: current.ambition, note, selectedMembers }),
          { temperature: 0.7, maxTokens: 350 }
        ).catch(() => "");
        if (!raw.trim()) return NextResponse.json({ ok: false, error: "模型未作答，未改变组织或名册" }, { status: 503 });
        try {
          const answer = JSON.parse(raw.trim().replace(/^`{3}(json)?|`{3}$/gi, ""));
          if (answer.accept !== true) return NextResponse.json({ ok: false, error: "首领未同意出队" }, { status: 409 });
          if (!mission) mission = String(answer.mission || "").trim();
          if (!destination) destination = String(answer.destination || "").trim();
        } catch {
          return NextResponse.json({ ok: false, error: "首领答复格式错误，未写入" }, { status: 422 });
        }
      }
      if (!mission) mission = note;
      if (!destination) destination = current.destination;

      const state = { sheets, items, orders: old, myFactions: mine };
      if (selectedMembers?.length) {
        const res = dispatchOrder(
          state,
          {
            orderName: name,
            actorName: playerName,
            selectedMembers,
            mission,
            destination,
            risk: Number(body.risk) || current.risk,
            duration: Number(body.duration) || 2,
          },
          round
        );
        if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: 409 });
        const ok = await saveCas(session, { orders: state.orders }, { sheets: state.sheets, items: state.items, round });
        if (!ok) return NextResponse.json({ ok: false, error: "回合发生变化，请重新查看" }, { status: 409 });
        return NextResponse.json({ ok: true, expedition: res.expedition });
      }
      // 未指定成员时：仅更新任务目标与筹备状态，等下一拍筹备备齐或玩家另选队员
      current.phase = "筹备";
      current.team = [];
      current.mission = mission;
      current.destination = destination;
      current.last = round;
      current.log = [...current.log.slice(-39), "准予组队：" + current.mission];
      const ok = await saveCas(session, { orders: old }, { round });
      if (!ok) return NextResponse.json({ ok: false, error: "回合发生变化，请重新查看" }, { status: 409 });
      return NextResponse.json({ ok: true, mission, destination });
    }

    // ── 提前撤回 ────────────────────────────────────────────────────────
    if (action === "recall") {
      const old = ext.orders || [];
      if (!ext.factions?.some((f) => f.name === name)) {
        return NextResponse.json({ ok: false, error: "只有本门成员可下令撤回" }, { status: 409 });
      }
      const state = { sheets, items, orders: old, myFactions: mine };
      const res = recallOrder(state, name, playerName, round, String(body.note || "提前收队").slice(0, 80));
      if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: 409 });
      const ok = await saveCas(session, { orders: state.orders }, { sheets: state.sheets, items: state.items, round });
      if (!ok) return NextResponse.json({ ok: false, error: "回合发生变化，请重新查看" }, { status: 409 });
      return NextResponse.json({ ok: true });
    }

    // ── 动态招新 ────────────────────────────────────────────────────────
    if (action === "recruit") {
      const old = ext.orders || [];
      const current = old.find((o) => o.name === name);
      if (!current || !ext.factions?.some((f) => f.name === name)) {
        return NextResponse.json({ ok: false, error: "只有本门成员可发起招新考核" }, { status: 409 });
      }
      let candidate = body.candidate as OrderPerson | undefined;
      if (!candidate) {
        const raw = await completeText(
          "为组织生成一名新的前来投帖候选人。只返回 JSON {name,realm,skill,motive}。",
          JSON.stringify({ creed: current.creed, policy: current.recruitPolicy, avoid: [playerName, ...Object.keys(sheets).slice(0, 80)] }),
          { temperature: 0.9, maxTokens: 260 }
        ).catch(() => "");
        if (!raw.trim()) return NextResponse.json({ ok: false, error: "模型未作答，未招新" }, { status: 503 });
        try {
          candidate = JSON.parse(raw.trim().replace(/^`{3}(json)?|`{3}$/gi, ""));
        } catch {
          return NextResponse.json({ ok: false, error: "候选人格式错误" }, { status: 422 });
        }
      }
      const enq = enqueueCandidate(current, candidate!, sheets, round);
      if (!enq.ok) return NextResponse.json({ ok: false, error: enq.error }, { status: 409 });
      const verdict = evaluateCandidate(current, candidate!, sheets);
      const ok = await saveCas(session, { orders: old }, { round });
      if (!ok) return NextResponse.json({ ok: false, error: "回合发生变化，请重新查看" }, { status: 409 });
      return NextResponse.json({ ok: true, candidate, preview: verdict });
    }

    // ── 按料打造并签发凭证领取（一人一牌一刀） ─────────────────────────
    if (action === "craft") {
      const old = ext.orders || [];
      const current = old.find((o) => o.name === name);
      if (!current || !ext.factions?.some((f) => f.name === name)) {
        return NextResponse.json({ ok: false, error: "只有本门成员可申请打造制式器物" }, { status: 409 });
      }
      const member = String(body.member || playerName).trim();
      const slot = body.slot === "accessory" ? "accessory" : body.slot === "held" ? "held" : null;
      if (!slot) return NextResponse.json({ ok: false, error: "slot 仅支持 accessory 或 held" }, { status: 400 });
      const requestId = typeof body.requestId === "string" ? body.requestId.trim().slice(0, 80) : undefined;
      const state = { sheets, items, orders: old, myFactions: mine };
      reconcileOrders(state, round);
      const res = craftAndClaim(state, current.id, member, slot, round, {
        maker: String(body.maker || member).trim(),
        issuedBy: current.members[0].name,
        requestId,
      });
      if (!res.ok) {
        if (res.shortage) {
          await saveCas(session, { orders: state.orders }, { round });
        }
        return NextResponse.json({ ok: false, error: res.error, shortage: res.shortage }, { status: 409 });
      }
      if (!res.idempotent) {
        const ok = await saveCas(session, { orders: state.orders }, { sheets: state.sheets, items: state.items, round });
        if (!ok) return NextResponse.json({ ok: false, error: "回合发生变化，请重新查看" }, { status: 409 });
      }
      return NextResponse.json({ ok: true, idempotent: Boolean(res.idempotent), voucher: res.voucher, item: res.item });
    }

    // ── 挂失/撤销凭证（不自动免费补发） ─────────────────────────────────
    if (action === "revoke") {
      const old = ext.orders || [];
      const current = old.find((o) => o.name === name);
      if (!current || !ext.factions?.some((f) => f.name === name)) {
        return NextResponse.json({ ok: false, error: "只有本门成员可挂失撤销凭证" }, { status: 409 });
      }
      const voucherId = String(body.voucherId || "").trim();
      if (!voucherId) return NextResponse.json({ ok: false, error: "缺少 voucherId" }, { status: 400 });
      const state = { sheets, items, orders: old, myFactions: mine };
      const res = revokeVoucher(state, current.id, voucherId, playerName, round, String(body.reason || "挂失撤销").slice(0, 60));
      if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: 409 });
      const ok = await saveCas(session, { orders: state.orders }, { sheets: state.sheets, items: state.items, round });
      if (!ok) return NextResponse.json({ ok: false, error: "回合发生变化，请重新查看" }, { status: 409 });
      return NextResponse.json({ ok: true, voucher: res.voucher });
    }

    // ── 注资交料（从玩家真实钱包与行囊扣减，严禁凭空造钱） ──────────────
    if (action === "deposit") {
      const old = ext.orders || [];
      const current = old.find((o) => o.name === name);
      if (!current || !ext.factions?.some((f) => f.name === name)) {
        return NextResponse.json({ ok: false, error: "只有本门成员可向库房注资交料" }, { status: 409 });
      }
      const silver = Math.max(0, Math.trunc(Number(body.silver) || 0));
      const materials: Record<string, number> = {};
      if (body.materials && typeof body.materials === "object" && !Array.isArray(body.materials)) {
        for (const [k, v] of Object.entries(body.materials)) {
          const qty = Math.max(0, Math.trunc(Number(v) || 0));
          if (qty > 0) materials[k] = qty;
        }
      }
      const requestId = typeof body.requestId === "string" ? body.requestId.trim().slice(0, 80) : undefined;
      if (requestId && current.processedRequests.includes(requestId)) {
        return NextResponse.json({ ok: true, idempotent: true, treasury: current.treasury });
      }
      let nextEconomy = normalizeEconomy(ext.economy);
      if (silver > 0) {
        const applied = applyMoneyChanges(
          nextEconomy.wallet,
          [{ who: playerName, delta: -silver, reason: `向${name}库房注资` }],
          playerName
        );
        if (applied.rejected.length) {
          return NextResponse.json({ ok: false, error: applied.rejected[0].why || "钱囊银两不足" }, { status: 409 });
        }
        nextEconomy = { ...nextEconomy, wallet: applied.next };
      }
      // 扣除行囊对应原料
      const nextItems = [...items];
      for (const [matName, need] of Object.entries(materials)) {
        const idx = nextItems.findIndex((i) => (i.owner || playerName) === playerName && i.name === matName && !i.damaged && i.quantity >= need);
        if (idx < 0) return NextResponse.json({ ok: false, error: `行囊中「${matName}」不足 ${need} 份` }, { status: 409 });
        nextItems[idx] = { ...nextItems[idx], quantity: nextItems[idx].quantity - need };
        if (nextItems[idx].quantity <= 0) nextItems.splice(idx, 1);
      }
      const dep = depositTreasury(current, { silver, materials, source: `${playerName}实付入库`, actor: playerName, round, requestId });
      if (!dep.ok) return NextResponse.json({ ok: false, error: dep.error }, { status: 400 });
      const ok = await saveCas(session, { orders: old, economy: nextEconomy }, { items: nextItems, round });
      if (!ok) return NextResponse.json({ ok: false, error: "回合发生变化，请重新查看" }, { status: 409 });
      return NextResponse.json({ ok: true, treasury: current.treasury });
    }

    // ── 提议新建分舵/据点（真实耗料，后端按时机施工） ──────────────────
    if (action === "planSite") {
      const old = ext.orders || [];
      const current = old.find((o) => o.name === name);
      if (!current || !ext.factions?.some((f) => f.name === name)) {
        return NextResponse.json({ ok: false, error: "只有本门成员可议定筹建新据点" }, { status: 409 });
      }
      const res = planOrderSite(
        current,
        {
          name: String(body.siteName || "").trim(),
          kind: body.kind,
          purpose: String(body.purpose || "").trim() || undefined,
          costSilver: body.costSilver !== undefined ? Number(body.costSilver) : undefined,
          costMaterials: body.costMaterials,
          buildRounds: body.buildRounds !== undefined ? Number(body.buildRounds) : undefined,
        },
        round
      );
      if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: 400 });
      const ok = await saveCas(session, { orders: old }, { round });
      if (!ok) return NextResponse.json({ ok: false, error: "回合发生变化，请重新查看" }, { status: 409 });
      return NextResponse.json({ ok: true, plannedSite: current.plannedSite });
    }

    // ── 发现线索后登记已知据点（同步写入 places.landmarks） ───────────────
    if (action === "discoverSite") {
      const old = ext.orders || [];
      const current = old.find((o) => o.name === name);
      if (!current) return NextResponse.json({ ok: false, error: "找不到对应组织" }, { status: 404 });
      const nextPlaces = ext.places ? { ...ext.places, landmarks: Array.isArray(ext.places.landmarks) ? [...ext.places.landmarks] : [] } : { current: "", known: [], visits: {}, landmarks: [] };
      const res = discoverOrderSite(current, String(body.site || "").trim(), playerName, round, String(body.source || "江湖打听").slice(0, 60), nextPlaces);
      if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: 404 });
      const ok = await saveCas(session, { orders: old, places: nextPlaces }, { round });
      if (!ok) return NextResponse.json({ ok: false, error: "回合发生变化，请重新查看" }, { status: 409 });
      return NextResponse.json({ ok: true, site: { id: res.site!.id, name: res.site!.name, kind: res.site!.kind }, already: res.already });
    }

    const info = infos.find((f) => f.name === name);
    if (!info) return NextResponse.json({ ok: false, error: `没听过「${name}」这股势力——故事里没走到、没听人提起过的地方，谈不上投帖或打听。` }, { status: 404 });
    const loreOne = lore.find((l) => l.name === name);
    const order = ext.orders?.find((o) => o.name === name);
    const standing = standingOf(name, mine, lore);
    const view = buildFactionCardView({
      info, lore, mine, playerName, knownNames: knownNamesOf(session, ext, playerName),
      events: ext.npcEvents, socialLog: ext.socialLog, promises: ext.promises,
      world: factionWorldDossier(name, snapshot),
      sheets,
    });

    // ── 打听（严禁无线索白送：没有已知人/事/据点线索，打听毫无用处） ──
    if (action === "scout") {
      if (loreOne?.lastScoutRound === round && round > 0) {
        return NextResponse.json({ ok: false, error: "本拍已打听" }, { status: 429 });
      }
      const known = knownNamesOf(session, ext, playerName);
      const place = !ext.journey ? ext.places?.current || "" : "";
      const clueOk = standing === "member" || hasFactionClue({
        order,
        factionName: name,
        playerName,
        knownNames: known,
        events: ext.npcEvents,
        facts: loreOne?.facts,
        playerPlace: place,
      });
      if (!clueOk) {
        return NextResponse.json({ ok: true, facts: [], view, reason: "无线索" });
      }
      const pr = buildFactionScoutPrompt({
        playerName, standing, round,
        faction: {
          name, leader: standing === "member" ? view.leader : "",
          members: standing === "member" ? info.members : info.members.filter((m) => known.includes(m)),
          selfImage: loreOne?.selfImage, outsiderView: loreOne?.outsiderView, creed: order?.creed || loreOne?.creed,
          facts: (loreOne?.facts || []).map((f) => f.text),
        },
      });
      const raw = await completeText(pr.system, pr.user, { temperature: 0.9, maxTokens: 260 }).catch(() => "");
      const got = parseFactionFactsAnswer(raw);
      let nextLore = lore;
      if (got.length) {
        const insider = standing === "member";
        const first = got[0];
        if (insider && first.kind === "self" && !loreOne?.selfImage) {
          nextLore = patchFactionLore(nextLore, name, { selfImage: first.text.slice(0, 120) }, round);
          if (got[1]) nextLore = patchFactionLore(nextLore, name, { creed: got[1].text.slice(0, 120) }, round);
          nextLore = addFactionFacts(nextLore, name, got.map((g) => ({ text: g.text, kind: g.kind })), round);
        } else if (!insider && first.kind !== "self" && first.kind !== "event" && !loreOne?.outsiderView) {
          nextLore = patchFactionLore(nextLore, name, { outsiderView: first.text.slice(0, 120) }, round);
          nextLore = addFactionFacts(nextLore, name, got.map((g) => ({ text: g.text, kind: g.kind })), round);
        } else {
          nextLore = addFactionFacts(nextLore, name, got.map((g) => ({ text: g.text, kind: g.kind })), round);
        }
      }
      nextLore = patchFactionLore(nextLore, name, { lastScoutRound: round }, round);
      // 严禁把秘密据点坐标、精确人数或未认识真人经打听直接白送给玩家
      const nextExt = mergeExtensions(session.extensions, { factionLore: nextLore });
      await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
      const parsedExt = parseExtensions(nextExt);
      const nextView = viewsOf(session, parsedExt, playerName).find((v) => v.name === name) || null;
      return NextResponse.json({ ok: true, facts: got, view: nextView });
    }

    // ── 投帖自荐（已取消远程帖子：必须亲赴已探明的真实据点当面商议入门） ──
    if (action === "apply") {
      if (standing === "member") return NextResponse.json({ ok: false, error: `你已经是「${name}」的人了。` }, { status: 400 });
      const place = !ext.journey ? ext.places?.current || "" : "";
      if (order) {
        const onsite = canNegotiateJoinAt(order, place, Boolean(ext.journey), sheets, playerName);
        if (!onsite.ok) {
          return NextResponse.json({ ok: false, error: onsite.reason }, { status: 409 });
        }
      } else if (ext.journey || !place) {
        return NextResponse.json({ ok: false, error: "未至据点" }, { status: 409 });
      }
      const lastApp = loreOne?.applications?.[loreOne.applications.length - 1];
      if (lastApp && lastApp.round === round && round > 0) {
        return NextResponse.json({ ok: false, error: "这一拍已经投过帖了——对方的答复已经给了，先过完这一拍。" }, { status: 429 });
      }
      const note = String(body?.note || "").replace(/\s+/g, " ").trim().slice(0, 120);
      const recentRows = await prisma.gameState.findMany({ where: { sessionId }, orderBy: { round: "desc" }, take: 2, select: { narrative: true } }).catch(() => []);
      const recentNarrative = recentRows.map((r) => String((r as AnyRec).narrative || "")).reverse().join("\n").slice(-700);
      const mySheet: AnyRec = sheets[playerName] || {};
      const relRows: Array<{ name: string; relation: string }> = [];
      for (const k of ext.links || []) {
        if (k.a !== playerName && k.b !== playerName) continue;
        const other = k.a === playerName ? k.b : k.a;
        if (!info.members.includes(other)) continue;
        relRows.push({ name: other, relation: `${k.bond || "相识"}（${k.status || ""}）` });
      }
      const pr = buildFactionApplyPrompt({
        playerName, round, note, recentNarrative,
        faction: {
          name, leader: view.leader, members: info.members,
          selfImage: loreOne?.selfImage, outsiderView: loreOne?.outsiderView, creed: order?.creed || loreOne?.creed,
          facts: (loreOne?.facts || []).map((f) => f.text),
        },
        playerSheet: {
          title: mySheet.title, role: mySheet.role,
          background: mySheet.background || mySheet.brief || "",
          abilities: mySheet.abilities, cultivation: mySheet.cultivation,
        },
        relations: relRows,
      });
      const raw = await completeText(pr.system, pr.user, { temperature: 0.7, maxTokens: 320 }).catch(() => "");
      const decision = parseFactionApplyAnswer(raw);
      if (!decision) return NextResponse.json({ ok: false, error: "对方没有给出明确的答复（模型回复无法解析）——请再投一次帖。" }, { status: 502 });

      if (order && decision.decision === "accepted") decision.rank = order.ranks[0];
      const app = {
        round, decision: decision.decision,
        ...(decision.rank ? { rank: decision.rank } : {}),
        reason: decision.reason,
        ...(decision.task ? { task: decision.task } : {}),
        ...(note ? { note } : {}),
      };
      let nextLore = pushFactionApplication(lore, name, app);
      let nextMine = mine;
      let nextNpcEvents = normalizeNpcEvents(ext.npcEvents);
      let nextOrders = ext.orders;
      let changedSheets: Record<string, AnyRec> | undefined;
      if (decision.decision === "accepted") {
        const rank = decision.rank || "外门弟子";
        if (!nextMine.some((m) => m.name === name)) {
          nextMine = [...nextMine, { name, contribution: 0, rank, joinedRound: round }];
        }
        if (order && nextOrders) {
          admitPlayerToOrder(order, playerName, sheets, round, decision.reason);
          changedSheets = sheets;
        }
        nextNpcEvents = appendEvent(nextNpcEvents, {
          line: `${playerName}向${name}投帖自荐，被收下了——授${rank}。`,
          kind: "meet", who: [playerName, ...(view.leader ? [view.leader] : [])], knownBy: [playerName, ...(view.leader ? [view.leader] : [])],
          round, weight: "notable", seed: hashStr(`${session.id}-fac-apply-${name}-${round}`),
        });
        nextLore = addFactionFacts(nextLore, name, [{ text: `${playerName}投帖入门，被授${rank}。`, kind: "deed" }], round);
      } else if (decision.decision === "trial") {
        nextLore = addFactionFacts(nextLore, name, [{ text: `${playerName}投帖未成，被给了差事：${decision.task || "先办成一件事"}。`, kind: "deed" }], round);
      } else {
        if (order) {
          order.applications = [...order.applications.slice(-59), { name: playerName, round, decision: "rejected", reason: decision.reason, source: "player" }];
        }
        nextLore = addFactionFacts(nextLore, name, [{ text: `${playerName}投帖被拒：${decision.reason}`, kind: "deed" }], round);
      }
      const patch: AnyRec = { factionLore: nextLore, npcEvents: nextNpcEvents };
      if (decision.decision === "accepted") patch.factions = nextMine;
      if (nextOrders) patch.orders = nextOrders;
      const nextExt = mergeExtensions(session.extensions, patch);
      await prisma.$transaction(async (tx) => {
        await tx.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
        if (changedSheets && session.saga) {
          await tx.gameSaga.update({ where: { id: session.saga.id }, data: { characterSheets: changedSheets as any } });
        }
      });
      const parsedExt = parseExtensions(nextExt);
      const nextView = viewsOf(session, parsedExt, playerName).find((v) => v.name === name) || null;
      return NextResponse.json({ ok: true, decision, application: app, view: nextView });
    }

    return NextResponse.json({ ok: false, error: "不认识的操作" }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 240) }, { status: 500 });
  }
}
