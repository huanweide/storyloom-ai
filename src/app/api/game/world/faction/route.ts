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
  buildFactionScoutPrompt, parseFactionFactsAnswer,
  buildFactionApplyPrompt, parseFactionApplyAnswer,
  addFactionFacts, patchFactionLore, pushFactionApplication, normalizeFactionLore,
} from "@/core/game/faction-lore";
import { deriveFactionsFromSheets, normalizeMyFactions, type FactionInfo } from "@/core/game/world-factions";
import { fuseFactionInfos } from "@/core/game/faction-world";
import { createSect, localFounders, sectAction, type SectWorld } from "@/core/game/sect-life";
import {draftDesign,commissionDesign} from "@/core/game/sect-design";
import {activeGateBattle,atBusiness,enterSect,canFoundHere,canAskHere} from "@/core/game/sect-location";
import {roomScene,directRoom} from "@/core/game/sect-scene";
import { sectView } from "@/core/game/sect-view";
import { gateAction, hostileVisits, admitVisitor } from "@/core/game/sect-gate";
import { begin, view as battlefield, type Context } from "@/core/game/battle-exchange";
import { acceptByCode } from "@/core/game/sect-council";
import { living, locationOf, societyFor } from "@/core/game/sect-state";
import { advanceClock, normalizeClock } from "@/core/game/world-clock";
import { factionJournal } from "@/core/game/faction-record";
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
      states: { orderBy: { round: "desc" }, take: 1, select: { id: true, round: true, items: true, entities: true } },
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

function journalOf(session: AnyRec, ext: ReturnType<typeof parseExtensions>, sheets: Record<string, AnyRec>) {
  return factionJournal({
    playerName: session.saga?.playAsName || "", round: session.currentRound || 0,
    ext, sheets, snapshot: session.saga?.sourceSnapshot, entities: session.states?.[0]?.entities,
  });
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
    const { cards, safe } = journalOf(session, ext, sheets);
    const world:SectWorld={ext,sheets,me:playerName,items,day:ext.clock?.day||1,
      round:session.currentRound,session:session.id};
    const orders = (ext.orders || []).flatMap(o => {
      const card = cards.find(c => c.name === o.name);
      if (!card) return [];
      const inside = card.standing === "member";
      if(!o.society&&place&&o.base===place)o.society={...societyFor(world,o),origin:"existing"};
      const known = new Set(card.members);
      const view = orderPublicView(o, {
        inside, local: false, playerName, sheets, items, playerPlace: place,
        inJourney: Boolean(ext.journey), knownNames: card.members,
      });
      // 管理操作仍走原账本，名册、议事与出勤名单不能旁路暴露未见人物。
      const base = {
        id: view.id, name: card.name, inside, base: view.base, society:sectView(world,o,safe),
        sitesKnown: view.sitesKnown.map(({ id, name, kind, here }) => ({ id, name, kind, here })),
        canNegotiateHere: view.canNegotiateHere, hostsHere: view.hostsHere.filter(n => known.has(n)),
        sizeTier: view.sizeTier, sizeRumor: view.sizeRumor, news: "",
        knownPeople: card.memberCards.map(m => ({ name: m.name, roleLabel: [m.title, m.role].filter(Boolean).join(" · ") })),
      };
      if (!("members" in view)) return [base];
      const expedition = view.expedition;
      return [{
        ...base, ranks: view.ranks.filter(safe), phase: view.phase,
        members: view.members.filter(m => known.has(m.name)).map(m => ({
          ...m, rank: safe(m.rank) ? m.rank : "门人", location: safe(m.location) ? m.location : "未详",
        })),
        treasury: { silver: view.treasury.silver, materials: view.treasury.materials },
        ledgerSummary: {
          spentSilver: view.ledgerSummary.spentSilver, balanced: view.ledgerSummary.balanced,
          anomalies: view.ledgerSummary.anomalies.filter(safe),
        },
        ledger: view.ledger.filter(l => safe(l.note)).map(({ id, round, note, silverDelta }) => ({ id, round, note, silverDelta })),
        shortages: view.shortages.filter(s => known.has(s.member) && safe(s.reason)),
        canRecall: view.canRecall, canDispatch: view.canDispatch,
        expedition: expedition && {
          stage: expedition.stage, team: expedition.team.filter(n => known.has(n)),
          destination: safe(expedition.destination) ? expedition.destination : "未详",
          mission: safe(expedition.mission) ? expedition.mission : "出勤",
        },
      }];
    });
    if(url.searchParams.get("scope")==="archive"){
      const known=orders.map(o=>({id:o.id,name:o.name,base:o.base,inside:o.inside,sitesKnown:o.sitesKnown,knownPeople:o.knownPeople,
        sizeTier:o.sizeTier,sizeRumor:o.sizeRumor,phase:"phase" in o?o.phase:undefined,ranks:"ranks" in o?o.ranks:undefined,
        society:o.society?{rules:o.society.rules,emblem:o.society.emblem,reputation:o.society.reputation}:undefined}));
      return NextResponse.json({ok:true,factions:cards,orders:known});
    }
    return NextResponse.json({ ok: true, playerName, round: session.currentRound || 0, factions: cards, orders, note: "",
      place,canFound:canFoundHere(world,place),canAsk:canAskHere(world) });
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
    // SQLite 旧档的 CURRENT_TIMESTAMP 和 Prisma 新档的 ISO 字符串可能表示同一时刻。
    // 在同一事务内按时间值校验，另比对扩展数据，防止同毫秒写入互相覆盖。
    const latest = await tx.gameSession.findUnique({
      where: { id: session.id }, select: { updatedAt: true, extensions: true },
    });
    if (!latest || latest.updatedAt.getTime() !== session.updatedAt.getTime() ||
        JSON.stringify(latest.extensions) !== JSON.stringify(session.extensions)) return false;
    if (session.saga) {
      const saga = await tx.gameSaga.findUnique({
        where: { id: session.saga.id }, select: { updatedAt: true },
      });
      if (saga?.updatedAt.getTime() !== session.saga.updatedAt.getTime()) return false;
    }
    const saved = await tx.gameSession.updateMany({
      where: { id: session.id, currentRound: opts.round },
      data: { extensions: nextExt as any },
    });
    if (!saved.count) return false;
    if (opts.sheets && session.saga) {
      const r = await tx.gameSaga.updateMany({
        where: { id: session.saga.id },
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
    // 挂失等操作会原地更新嵌套凭证，保留读取时的版本供事务核对。
    const ext = parseExtensions(structuredClone(session.extensions));
    const playerName = session.saga?.playAsName || "";
    if (!playerName) return NextResponse.json({ ok: false, error: "上帝视角 / 未扮演任何角色，不能投帖或打听——先切回沉浸或指定一个角色" }, { status: 400 });
    const round = session.currentRound || 0;
    const sheets = sheetsOf(session.saga);
    const items = itemsOf(session);
    const mine = normalizeMyFactions(ext.factions);
    const lore = normalizeFactionLore(ext.factionLore);
    const snapshot = (session.saga as AnyRec | null)?.sourceSnapshot;

    const world:SectWorld={ext,sheets,me:playerName,items,day:ext.clock?.day||1,round,session:sessionId};
    const targetOrder = ext.orders?.find(f=>f.name===name);
    world.entities=session.states?.[0]?.entities;
    const notHere=()=>NextResponse.json({ok:false,error:"请到相应地点再办"},{status:409});
    if(action==="enterRoom"){
      if(!targetOrder||targetOrder.base!==ext.places?.current||ext.journey)return notHere();
      if(!targetOrder.society)targetOrder.society={...societyFor(world,targetOrder),origin:"existing"};
      let visit;
      try {visit=enterSect(world,targetOrder,String(body.room||""),snapshot)}
      catch {return notHere()}
      const site=targetOrder.sites.find(x=>x.name===targetOrder.base&&x.status==="active");
      if(site&&!site.discoveredBy.includes(playerName))site.discoveredBy.push(playerName);
      const saved=await saveCas(session,{orders:ext.orders},{round});
      return saved?NextResponse.json({ok:true,...visit,sagaId:session.saga?.id}):notHere();
    }
    if(action==="leaveRoom"){
      const v=targetOrder?.society?.presence;
      if(!targetOrder?.society||!v||v.session!==sessionId||v.actor!==playerName||body.entry!==v.entry)return NextResponse.json({ok:true});
      delete targetOrder.society.presence;
      return await saveCas(session,{orders:ext.orders},{round})?NextResponse.json({ok:true}):notHere();
    }
    if(action==="organize"){
      if(!canFoundHere(world,body.place))return notHere();
    }else if((action==="scout"||action==="discoverSite")&&canAskHere(world)){
      // 酒馆大堂与告示牌按存档里的城镇房间核验。
    }else if(action!=="回战阵"&&(!targetOrder||!atBusiness(world,targetOrder,action,body)))return notHere();
    if(targetOrder?.society?.fallen && !["窃银","窃料","盗宝","scene"].includes(action))
      return NextResponse.json({ok:false,error:"山门已散"},{status:409});
    if (hostileVisits.includes(action) || action==="领宝" || action==="回战阵") {
      if(!session.saga || !session.states[0] || !targetOrder?.society || !journalOf(session,ext,sheets).cards.some(card=>card.name===name))
        return NextResponse.json({ok:false,error:"未曾听说"},{status:404});
      const sagaId=session.saga.id;
      const ctx:Context={me:playerName,sagaId,sessionId,round,ext,items,sheets};
      const note=String(body.note||"");
      try {
        if(action==="回战阵"){
          const b=activeGateBattle(world,targetOrder);
          if(!b)return notHere();
          return NextResponse.json({ok:true,field:battlefield(ctx,b),sagaId});
        }
        const result=gateAction({...world,entities:session.states[0].entities},targetOrder,action,note);
        let field;
        if(result.guards.length){
          const gateDefense={orderId:targetOrder.id,intent:action,target:action==="擒人"?note:undefined,fielded:result.guards};
          const context={...ctx,gateDefense};
          const battle=begin(context,{left:[playerName],right:result.guards});
          battle.backdrop=roomScene(world,targetOrder,String(body.room||""),snapshot).art;
          delete targetOrder.society.presence;
          field=battlefield(context,battle);
        }
        const ok=await saveCas(session,{orders:ext.orders,battleMemory:ext.battleMemory,npcEvents:ext.npcEvents,economy:ext.economy},{round,sheets,items});
        return ok?NextResponse.json({ok:true,message:result.message,field,sagaId}):NextResponse.json({ok:false,error:"时局已变"},{status:409});
      }catch(error){return NextResponse.json({ok:false,error:(error as Error).message},{status:409})}
    }
    if (action === "scene") {
      const order = ext.orders?.find(f => f.name === name);
      if (!order) return NextResponse.json({ok:false, error:"未曾听说"}, {status:404});
      let scene;
      try {
        scene = roomScene({...world, entities:session.states?.[0]?.entities}, order, String(body.room||""), snapshot);
      } catch {
        return NextResponse.json({ok:false, error:"此处暂不可入"}, {status:409});
      }
      if (body.direct !== true) return NextResponse.json({ok:true, scene});
      const {safe} = journalOf(session, ext, sheets);
      const direction = await directRoom(scene, completeText, safe);
      const latest = await load(sessionId);
      if (!latest || latest.updatedAt.getTime() !== session.updatedAt.getTime() ||
          latest.saga?.updatedAt.getTime() !== session.saga?.updatedAt.getTime() ||
          latest.states[0]?.id !== session.states[0]?.id) {
        return NextResponse.json({ok:false, error:"堂中已有变动"}, {status:409});
      }
      return NextResponse.json({ok:true, scene:{...scene, ...direction}});
    }
    if(["采买","许愿","撤愿","motion","study","answer","repair","return","report","pass","upgrade"].includes(action)){
      const o=ext.orders?.find(f=>f.name===name);
      if(!o)return NextResponse.json({ok:false,error:"未曾听说"},{status:404});
      let message:string;
      try{
        if(action==="许愿"&&body.brief!==undefined){
          const room=String(body.room||""),maker=String(body.maker||"");
          const [kind,title]=String(body.note||"").split("：");
          const craftKinds=["兵器","宝物","器物","衣甲","功法"] as const;
          const category=craftKinds.find(k=>k===kind);
          if(!category||typeof body.brief!=="string"||!roomScene(world,o,room,snapshot).actors.some(a=>a.name===maker))return notHere();
          const draft=await draftDesign(category,title||"",body.brief,completeText);
          message=commissionDesign(world,o,room,maker,draft,snapshot);
        }else message=sectAction(world,o,action,String(body.note||""));
      }catch(error){
        return NextResponse.json({ok:false,error:(error as Error).message},{status:409});
      }
      if(["return","pass"].includes(action)){
        if(o.society)delete o.society.presence;
        ext.clock=advanceClock(normalizeClock(ext.clock),1);
      }
      ext.npcEvents=appendEvent(ext.npcEvents,{kind:action==="return"?"move":"panel",
        line:name+"："+message,who:[playerName],knownBy:[playerName],round,source:"panel",turnId:null});
      const ok=await saveCas(session,{orders:ext.orders,places:ext.places,clock:ext.clock,npcEvents:ext.npcEvents,
        journey:ext.journey,acquaintances:ext.acquaintances,
        ...(["return","pass"].includes(action)?{townVisit:null}:{})},
        {sheets:world.sheets,round});
      return ok?NextResponse.json({ok:true,message}):NextResponse.json({ok:false,error:"堂中已有变动"},{status:409});
    }

    // ── 创建新组织 ──────────────────────────────────────────────────────
    if (action === "organize") {
      const infos = factionInfosOf(sheets, ext, snapshot);
      const saga = session.saga;
      if (!saga || name.length > 320) return NextResponse.json({ ok: false, error: "请在游戏本里写下三百二十字以内的构想" }, { status: 400 });
      const old = ext.orders || [];
      const invited=Array.from(new Set<string>(String(body.invite||"").split(/[、,，\s]+/).filter(Boolean)));
      const title=String(body.title||"").normalize("NFKC").trim();
      if(title && !/^[\p{Script=Han}a-zA-Z0-9·]{2,24}$/u.test(title))
        return NextResponse.json({ok:false,error:"门名须二至二十四字"},{status:400});
      const signing=body.sign===true;
      if(signing&&!invited.includes(playerName))invited.unshift(playerName);
      const rules=String(body.rules||"").trim().slice(0,80);
      if((signing&&!rules)||(!signing&&invited.length)||invited.length>24)return NextResponse.json({ok:false,error:"请写明门规并亲自联署"},{status:400});
      for(const n of invited){
        const person=sheets[n];
        if(!Object.hasOwn(sheets,n)||!living(person)||person.orderId||person.foundingConsent===false||
          (n!==playerName&&(ext.journey||!ext.places?.current||locationOf(person)!==ext.places.current||
          !(ext.acquaintances||[]).some(e=>e.a===playerName&&e.b===n||e.b===playerName&&e.a===n)))){
          return NextResponse.json({ok:false,error:"联署人不在场、未相识、另有所属或拒绝"},{status:409});
        }
      }
      const raw = await completeText(
        designOrder+" 有指定门名须逐字保留。逐一列出受邀人，不得删去拒绝者。创派者本人居首，其余缺额招募新人。受邀人的意愿以各自经历为准。",
        JSON.stringify({ idea:name,title,base:ext.places!.current,creed:rules,founder:signing?playerName:undefined,
          invitations:invited.map(n=>({name:n,role:sheets[n].role,goal:sheets[n].goal,attitude:sheets[n].personality})),
          avoid:[...Object.keys(sheets).filter(n=>!invited.includes(n)).slice(0,80),...infos.map(f=>f.name)] }),
        { temperature: 0.8, maxTokens: 3800 }
      ).catch(() => "");
      if (!raw.trim()) return NextResponse.json({ ok: false, error: "模型未作答，未改变组织或名册" }, { status: 503 });
      let next = old;
      let roster = sheets;
      let created = name;
      try {
        const plan=JSON.parse(raw.trim().replace(/^`{3}(json)?|`{3}$/gi,""));
        plan.base=ext.places!.current;
        delete plan.plannedSite;
        if(title)plan.name=title;
        plan.emblem=body.emblem;
        if(rules&&plan.creed!==rules)throw Error("门规与联署原文不符");
        if(signing){
          const self=plan.members?.find((m:OrderPerson)=>m.name===playerName);
          if(!self||plan.members[0]!==self)throw Error("创派人不符");
          self.consent=true;
          self.role="leader";
        }
        const made=createSect(world,plan,invited,infos.map(f=>f.name));
        const site=made.sites.find(x=>x.name===made.base);
        if(site&&!site.discoveredBy.includes(playerName))site.discoveredBy.push(playerName);
        next=ext.orders!;
        roster=world.sheets;
        created=made.name;
      } catch (err: any) {
        return NextResponse.json({ ok: false, error: String(err?.message || "模型方案缺项、重名或格式错误，未写入") }, { status: 422 });
      }
      const ok = await saveCas(session, { orders: next, factions:ext.factions,acquaintances:ext.acquaintances,places:ext.places }, { sheets: roster, round });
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
        if (!raw.trim()) {
          // 山门在本地也会有人来投。先核门规，仍由同一条候审队列决定是否录用。
          if (!current.society) return NextResponse.json({ ok: false, error: "暂时无人投帖" }, { status: 503 });
          candidate = localFounders(world, current, 1)[0];
          if (!candidate) return NextResponse.json({ ok: false, error: "暂时无人投帖" }, { status: 409 });
        } else {
          try {
            candidate = JSON.parse(raw.trim().replace(/^`{3}(json)?|`{3}$/gi, ""));
          } catch {
            return NextResponse.json({ ok: false, error: "投帖缺项" }, { status: 422 });
          }
        }
      }
      if(!candidate||typeof candidate.skill!=="string")return NextResponse.json({ok:false,error:"缺少本领凭据"},{status:422});
      const denial=acceptByCode(current,candidate);
      if(denial)return NextResponse.json({ok:false,error:denial},{status:409});
      const enq = enqueueCandidate(current, candidate!, sheets, round);
      if (!enq.ok) return NextResponse.json({ ok: false, error: enq.error }, { status: 409 });
      const verdict = evaluateCandidate(current, candidate!, sheets);
      if(current.society && !verdict.accepted)verdict.reason="未合招录条件";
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

    const { cards, safe, publicNote, events, clues } = journalOf(session, ext, sheets);
    const view = cards.find(f => f.name === name);
    if (!view) return NextResponse.json({ ok: false, error: "未曾听说" }, { status: 404 });
    const loreOne = lore.find(l => l.name === name);
    const order = ext.orders?.find(o => o.name === name);
    const standing = view.standing;
    const faction = {
      name, leader: view.leader, members: view.members, selfImage: view.selfImage,
      outsiderView: view.outsiderView, creed: view.creed, facts: view.facts.map(f => f.text),
    };

    // ── 打听（严禁无线索白送：没有已知人/事/据点线索，打听毫无用处） ──
    if (action === "scout") {
      if (loreOne?.lastScoutRound === round) {
        return NextResponse.json({ ok: false, error: "本拍已打听" }, { status: 429 });
      }
      const place = !ext.journey ? ext.places?.current || "" : "";
      const clueOk = standing === "member" || clues.has(name) || view.members.length > 0 || hasFactionClue({
        order,
        factionName: name,
        playerName,
        knownNames: view.members,
        events,
        facts: view.facts,
        playerPlace: place,
      });
      if (!clueOk) {
        return NextResponse.json({ ok: true, facts: [], view, reason: "无线索" });
      }
      const pr = buildFactionScoutPrompt({ playerName, standing, round, faction });
      if(order?.society&&order.base&&!order.sites.some(site=>site.name===order.base&&site.discoveredBy.includes(playerName))&&
         (order.society.announced||view.members.length>0||events.some(e=>e.line.includes(order.base)))){
        const places=ext.places||{current:"",known:[],visits:{}};
        const discovery=discoverOrderSite(order,order.base,playerName,round,"持名帖查得驻地",places);
        if(discovery.ok){
          const region=order.society.region;
          places.parents={...places.parents,[order.base]:region};
          places.known=Array.from(new Set([...places.known,region,order.base])).slice(-24);
          const fact={text:order.name+"驻于"+region+"的"+order.base+"。",kind:"outsider" as const};
          const next=patchFactionLore(addFactionFacts(lore,name,[fact],round),name,{lastScoutRound:round},round);
          const saved=await saveCas(session,{orders:ext.orders,places,factionLore:next},{round});
          if(!saved)return NextResponse.json({ok:false,error:"见闻已变"},{status:409});
          return NextResponse.json({ok:true,facts:[fact]});
        }
      }
      const raw = await completeText(pr.system, pr.user, { temperature: 0.9, maxTokens: 260 }).catch(() => "");
      if (!raw.trim()) return NextResponse.json({ ok: false, error: "打听未果，请重试" }, { status: 503 });
      const candidates = parseFactionFactsAnswer(raw).filter(f => publicNote(f.text));
      for (const fact of candidates) {
        if (standing !== "member" || fact.kind !== "self") fact.kind = "outsider";
      }
      const merged = addFactionFacts(lore, name, candidates, round);
      const nextLore = patchFactionLore(merged, name, { lastScoutRound: round }, round);
      const saved = await saveCas(session, { factionLore: nextLore }, { round });
      if (!saved) return NextResponse.json({ ok: false, error: "见闻已更新，请重看" }, { status: 409 });
      const nextView = journalOf(session, { ...ext, factionLore: nextLore }, sheets).cards.find(c => c.name === name);
      const previous = new Set(view.facts.map(f => f.id));
      const facts = (nextView?.facts || []).filter(f => !previous.has(f.id)).map(({ text, kind }) => ({ text, kind }));
      return NextResponse.json({ ok: true, facts, view: nextView });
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
      if(order?.society){
        const denial=admitVisitor(world,order,playerName,note);
        if(denial)return NextResponse.json({ok:false,error:denial},{status:409});
      }
      if(order){
        const denied=acceptByCode(order,{name:playerName,realm:mySheet.realm||"",motive:note,gender:mySheet.gender||mySheet.sex,
          skill:[mySheet.skill,...(mySheet.powerPanel?.arts||[]).map((a:AnyRec)=>a.name)].join(" ")});
        if(denied)return NextResponse.json({ok:false,error:denied},{status:409});
        if(mySheet.orderId&&mySheet.orderId!==order.id)return NextResponse.json({ok:false,error:"已有师门"},{status:409});
      }
      const relRows: Array<{ name: string; relation: string }> = [];
      for (const k of ext.links || []) {
        if (k.a !== playerName && k.b !== playerName) continue;
        const other = k.a === playerName ? k.b : k.a;
        if (!view.members.includes(other)) continue;
        relRows.push({ name: other, relation: `${k.bond || "相识"}（${k.status || ""}）` });
      }
      const pr = buildFactionApplyPrompt({
        playerName, round, note, recentNarrative,
        faction,
        playerSheet: {
          title: mySheet.title, role: mySheet.role,
          background: mySheet.background || mySheet.brief || "",
          abilities: mySheet.abilities, cultivation: mySheet.cultivation,
        },
        relations: relRows,
      });
      const raw = await completeText(pr.system, pr.user, { temperature: 0.7, maxTokens: 320 }).catch(() => "");
      const decision = parseFactionApplyAnswer(raw);
      if (!decision || !safe(decision.reason) || !safe(decision.task) || !safe(decision.rank)) return NextResponse.json({ ok: false, error: "对方没有给出明确的答复（模型回复无法解析）——请再投一次帖。" }, { status: 502 });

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
      const saved = await saveCas(session, patch, { sheets: changedSheets, round });
      if (!saved) return NextResponse.json({ ok: false, error: "名册已更新，请重看" }, { status: 409 });
      const parsedExt = parseExtensions(mergeExtensions(session.extensions, patch));
      const nextView = journalOf(session, parsedExt, sheets).cards.find(c => c.name === name);
      return NextResponse.json({ ok: true, decision, application: app, view: nextView });
    }

    return NextResponse.json({ ok: false, error: "不认识的操作" }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 240) }, { status: 500 });
  }
}
