import {wearingMarketMask} from "@/core/game/market-mask";
import {settleFighterVitals} from "@/core/game/battle-exchange";
import {finishBout} from "@/core/game/combat-vitals";
/**
 * /api/game/world/arena —— 地下竞技场（v3.104.0 重构）
 *
 * 引擎在 core/game/arena.ts（纯函数、确定性）。这里只做：
 *   GET  → 当前场次 / 可上台名单 / 对手名单 / 动态排行榜 / 钱包 / 双方档案
 *   POST { sessionId, op }:
 *     setup  { leftName?, rightName?, rules? } 选人、定规则（切磋/生死斗）
 *     bet    { side, amount }                  开打前押注（扣钱，终局按赔率返还）
 *     round  { choice? , shout? }              推进一合；玩家方出手时可传自选招式
 *     auto   { shout? }                        速战：一路推到终局
 *     reset                                    下一场（保留排行榜）
 *
 * 修复：v3.91 的 arena 只写进 extensions 但没进 parseExtensions 白名单，读回即丢，
 * 所以押注/回合进度从来存不住；现在 arena 已入白名单并带旧档归一化。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseExtensions } from "@/core/game/session-extensions";
import {observedJson} from "@/core/game/battle-observer";
import { stateWriter } from "@/core/game/state-write";
import { applyMoneyChanges, normalizeEconomy } from "@/core/game/economy";
import { appendEvent } from "@/core/game/world-memory";
import { saveBattle } from "@/core/game/battle-store";
import { syncBattleNarrative } from "@/core/game/battle-narrative-sync";
import type { BattleRecord } from "@/core/game/battle-types";
import { BATTLE_PUBLIC, stampBattleExposure } from "@/core/game/battle-ledger";
import { normalizeReputeBook, reputeOf } from "@/core/game/reputation";
import { seedRelationState } from "@/core/game/relation-state";
import { distillCapsuleLine, saveCapsule } from "@/core/game/capsule-memory";
import { projectWorkshopGear, wearAfterBout } from "@/core/game/workshop-gear";
import { memoryTiersOf } from "@/core/game/npc-profile-seed";
import { fixedPortraitOf } from "@/core/game/portrait-library";
import { consumeCombatBuffs, eligibleArenaTeam, normalizePartyBuffs, normalizePartyMembers } from "@/core/game/town-gameplay";
import {
  ARENA_RULES_LABEL,
  buildFighterProfile,
  choicesForFighter,
  computeOdds,
  createArenaMatch,
  rankTitleOf,
  resolveArenaRound,
  seedLeaderboard,
  settleArenaMatch,
  sortLeaderboard,
  type ArenaFighterProfile,
  type ArenaRankTag,
  type ArenaRules,
  type ArenaState,
  type ArenaSide,
} from "@/core/game/arena";

import {begin,resolveExchange,view,ledger,hiddenNames,type Context} from "@/core/game/battle-exchange";
export const dynamic = "force-dynamic";

type Rec = Record<string, any>;

// 未登场的招式留在服务端。玩家只能从实际出招与战录认识对手。
function publicProfile(p: ReturnType<typeof profileOf>,me:string) {
  return p.name===me ? p : {...p,abilities:[]};
}

function tagOf(name: string, me: string, sheets: Record<string, Rec>, teamTags: Map<string, "队友" | "在押">): ArenaRankTag {
  if (name === me) return "本人";
  return teamTags.get(name) || "NPC";
}

function avatarUrlOf(sagaId: string, name: string): string {
  return (
    fixedPortraitOf(name) ||
    `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}`
  );
}

function includeBattleArmor(sheets:Record<string,Rec>, items:Rec[], me:string) {
  for (const item of items) {
    if (!item?.equipped || item.craft || item.damaged || item.residentId || item.hidden || !item.quantity) continue;
    const owner=!item.owner || ["主角","你","玩家","player"].includes(item.owner) ? me : item.owner;
    const card=Object.hasOwn(sheets,owner) && sheets[owner];
    if (!card) continue;
    const gear=Array.isArray(card.gear)?card.gear:card.gear?[card.gear]:[];
    sheets[owner]={...card,gear:[...gear,item]};
  }
}

function profileOf(
  sagaId: string,
  name: string,
  sheets: Record<string, Rec>,
  me: string,
  teamTags: Map<string, "队友" | "在押">,
): ArenaFighterProfile {
  return buildFighterProfile(name, sheets[name] || {}, {
    tag: tagOf(name, me, sheets, teamTags),
    avatarUrl: avatarUrlOf(sagaId, name),
  });
}

function isAliveSheet(s: Rec | undefined): boolean {
  if (!s) return false;
  return !s?.relationState?.dead && !s?.dead;
}

function defaultPair(sheets: Record<string, Rec>, me: string): [string, string] {
  const living = Object.keys(sheets).filter((n) => n && n !== me && isAliveSheet(sheets[n]));
  const ranked = living.filter((n) => sheets[n]?.arenaRank);
  const town = living.filter((n) => sheets[n]?.isTownNpc || sheets[n]?.townVenue);
  const pool = Array.from(new Set([...ranked, ...town, ...living]));
  const first = pool.find((n) => n === "铁疤") || pool[0] || "铁疤";
  const second = pool.find((n) => n !== first && n === "陆九爷") || pool.find((n) => n !== first) || "陆九爷";
  return [first, second];
}

function allProfiles(sagaId: string, sheets: Record<string, Rec>, me: string, teamTags: Map<string, "队友" | "在押">): ArenaFighterProfile[] {
  return Object.keys(sheets)
    .filter((n) => n && isAliveSheet(sheets[n]))
    .map((n) => profileOf(sagaId, n, sheets, me, teamTags));
}

function currentArena(
  ext: Rec,
  sheets: Record<string, Rec>,
  sagaId: string,
  me: string,
  teamTags: Map<string, "队友" | "在押">,
): ArenaState {
  const profiles = allProfiles(sagaId, sheets, me, teamTags);
  const byName = new Map(profiles.map((p) => [p.name, p]));
  const stored = ext.arena as ArenaState | undefined;
  if(stored?.status==="finished"&&sheets[stored.leftName]&&sheets[stored.rightName])return stored;
  if (stored && stored.leftName && stored.rightName && byName.has(stored.leftName) && byName.has(stored.rightName)) {
    // 名单没变时，按最新角色卡重算赔率上限（只在 ready 阶段刷新赔率，避免打一半改盘）
    if (stored.status === "ready") {
      const odds = computeOdds(byName.get(stored.leftName)!, byName.get(stored.rightName)!);
      return {
        ...stored,
        leftOdds: odds.leftOdds,
        rightOdds: odds.rightOdds,
        leftMaxHp: byName.get(stored.leftName)!.maxHp,
        rightMaxHp: byName.get(stored.rightName)!.maxHp,
        leftHp: Math.min(stored.leftHp || byName.get(stored.leftName)!.maxHp, byName.get(stored.leftName)!.maxHp),
        rightHp: Math.min(stored.rightHp || byName.get(stored.rightName)!.maxHp, byName.get(stored.rightName)!.maxHp),
        leaderboard: seedLeaderboard(stored.leaderboard, profiles),
      };
    }
    return stored;
  }
  const [l, r] = defaultPair(sheets, me);
  const leftP = byName.get(l) || profileOf(sagaId, l, sheets, me, teamTags);
  const rightP = byName.get(r) || profileOf(sagaId, r, sheets, me, teamTags);
  return createArenaMatch({
    left: leftP,
    right: rightP,
    rules: "spar",
    playerSide: l === me ? "left" : "none",
    leaderboard: seedLeaderboard(stored?.leaderboard || [], profiles),
  });
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sessionId = String(url.searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { id: true, sagaId: true, currentRound: true, extensions: true, states:{take:1,orderBy:{round:"desc"},select:{items:true}}, saga: { select: { id: true, playAsName: true, characterSheets: true } } },
    });
    if (!session?.saga) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });
    const sagaId = String(session.sagaId || session.saga.id);
    const me = String(session.saga.playAsName || "主角").trim();
    const sheets = projectWorkshopGear((session.saga.characterSheets || {}) as Record<string, Rec>,Array.isArray(session.states?.[0]?.items)?session.states[0].items as any:[]);
    const ext = parseExtensions(session.extensions) as Rec;
    includeBattleArmor(sheets,Array.isArray(session.states?.[0]?.items)?session.states[0].items as Rec[]:[],me);
    const locked=hiddenNames(sagaId,me,sheets,ext);
    for(const n of locked)delete sheets[n];
    const econ = normalizeEconomy(ext.economy, "");
    const partyMembers = normalizePartyMembers(ext.partyMembers);
    const partyBuffs = normalizePartyBuffs(ext.partyBuffs);
    const eligible = eligibleArenaTeam(me, sheets, partyMembers);
    const teamTags = new Map<string, "队友" | "在押">(eligible.map((e) => [e.name, e.tag]));

    const arena = currentArena(ext, sheets, sagaId, me, teamTags);
    const profiles = allProfiles(sagaId, sheets, me, teamTags);
    const byName = new Map(profiles.map((p) => [p.name, p]));
    const leftProfile = byName.get(arena.leftName) || profileOf(sagaId, arena.leftName, sheets, me, teamTags);
    const rightProfile = byName.get(arena.rightName) || profileOf(sagaId, arena.rightName, sheets, me, teamTags);
    const board = seedLeaderboard(arena.leaderboard, profiles).filter(e=>!locked.has(e.name)).map((e, i) => ({
      ...e,
      rank: i + 1,
      rankTitle: rankTitleOf(e.points),
      isSelf: e.name === me,
    }));

    return NextResponse.json(observedJson({
      ok: true,
      sagaId,
      me,
      ...(ext.battleMemory?.current?.venue==="arena"&&arena.status==="fighting"?{
        field:view({sessionId,sagaId,ext,me,sheets,round:session.currentRound,items:(session.states[0]?.items as Rec[])||[]},ext.battleMemory.current)
      }:{}),
      round: Math.max(1, Number(session.currentRound) || 1),
      wallet: econ.wallet,
      arena,
      leftProfile:publicProfile(leftProfile,me),
      rightProfile:publicProfile(rightProfile,me),
      fighters: [
        { name: me, isSelf: true, tag: "本人" as const, title: String(sheets[me]?.title || ""), avatarUrl: avatarUrlOf(sagaId, me) },
        ...eligible.map((e) => ({
          name: e.name,
          isSelf: false,
          tag: e.tag,
          title: String(sheets[e.name]?.title || ""),
          avatarUrl: avatarUrlOf(sagaId, e.name),
        })),
      ],
      opponents: profiles
        .filter((p) => p.name !== me)
        .sort((a, b) => b.power - a.power)
        .map((p) => ({ name: p.name, title: p.title, power: p.power, arenaRank: p.arenaRank, tag: p.tag, avatarUrl: p.avatarUrl })),
      leaderboard: board,
      shopBuffs: [],
      partyBuffs,
      rulesLabel: ARENA_RULES_LABEL,
    },locked));
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "读取竞技场失败" }, { status: e?.status===409 ? 409 : 500 });
  }
}

function newSeed(): number {
  return ((Date.now() & 0x7fffffff) ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0 || 1;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Rec;
    const sessionId = String(body.sessionId || "").trim();
    const op = String(body.op || "").trim();
    if (!sessionId || !op) return NextResponse.json({ ok: false, error: "缺少参数" }, { status: 400 });

    const meta = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { sagaId: true, currentRound: true, status:true } });
    if (!meta?.sagaId) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });
    if(meta.status!=="active")return NextResponse.json({ok:false,error:"会话已结束"},{status:403});
    const sagaId = String(meta.sagaId);
    const sessionRound = Math.max(1, Number(meta.currentRound) || 1);

    let locked=new Set<string>();
    // 正文同步会更新会话总字数。必须先提交本拍，避免自己推进版本或写出幽灵战录。
    const committed: Array<() => Promise<void>> = [];
    const out = await stateWriter.updateSession<Rec>(sessionId, async ({ ext: rawExt, round, items, stateId }) => {
      const ext = rawExt as Rec;
      const saga = await prisma.gameSaga.findUnique({ where: { id: sagaId }, select: { playAsName: true, characterSheets: true } });
      const me = String(saga?.playAsName || "主角").trim();
      const sheets = projectWorkshopGear((saga?.characterSheets || {}) as Record<string, Rec>,items);
      includeBattleArmor(sheets,items,me);
      locked=hiddenNames(sagaId,me,sheets,ext);
      for(const n of locked)delete sheets[n];
      const econ = normalizeEconomy(ext.economy, "");
      const partyMembers = normalizePartyMembers(ext.partyMembers);
      const partyBuffs = normalizePartyBuffs(ext.partyBuffs);
      const eligible = eligibleArenaTeam(me, sheets, partyMembers);
      const teamTags = new Map<string, "队友" | "在押">(eligible.map((e) => [e.name, e.tag]));
      const ownSet = new Set<string>([me, ...eligible.map((e) => e.name)]);
      const profiles = allProfiles(sagaId, sheets, me, teamTags);
      const byName = new Map(profiles.map((p) => [p.name, p]));
      const leaderboardBase = () => seedLeaderboard((ext.arena as ArenaState | undefined)?.leaderboard || [], profiles);

      const profileFor = (name: string) => byName.get(name) || profileOf(sagaId, name, sheets, me, teamTags);

      const makeWallet = (delta: number, reason: string) => ({
        ...econ,
        wallet: applyMoneyChanges(econ.wallet, [{ who: "主角", delta, reason }]).next,
      });

      const maskedEntrant=(l:string,r:string)=>[l,r].some(n=>wearingMarketMask(ext,sheets,me,n));
      const realNames={result:{ok:false,error:"擂台须实名，请先摘下面具。"}};
      const previous=ext.battleMemory?.current;
      if(previous&&!previous.result&&op!=="exchange")return {result:{ok:false,error:"交锋已起"}};
      if((op==="setup"||op==="reset")&&ext.arena?.bet&&!ext.arena.bet.settled)return {result:{ok:false,error:"本场已落注"}};
      if (op === "setup" || op === "reset") {
        const cur = currentArena(ext, sheets, sagaId, me, teamTags);
        let l = String(body.leftName || "").trim();
        let r = String(body.rightName || "").trim();
        if (op === "reset") { l = ""; r = ""; }
        if (!l) l = op === "setup" ? cur.leftName : defaultPair(sheets, me)[0];
        if (!r) r = op === "setup" ? cur.rightName : defaultPair(sheets, me)[1];
        if(maskedEntrant(l,r))return realNames;
        if (l === r) return { result: { ok: false, error: "需两名不同选手登台" } };
        if(op==="setup"&&body.leftName&&!ownSet.has(l))return {result:{ok:false,error:"不能代人登台"}};
        if (!byName.has(l)) return { result: { ok: false, error: "台上没有这位选手" } };
        if (!byName.has(r)) return { result: { ok: false, error: "对手不在可战名单里" } };
        const rules: ArenaRules = body.rules === "blood" ? "blood" : (body.rules === "spar" ? "spar" : (op === "setup" && !body.leftName && !body.rightName ? cur.rules : "spar"));
        const leftP = profileFor(l);
        const rightP = profileFor(r);
        const playerSide: ArenaSide | "none" = ownSet.has(l) ? "left" : ownSet.has(r) ? "right" : "none";
        // 茶饮增益只给「本人亲自上台」时生效，且开赛即消耗
        let hpBonus = 0;
        let dmgBonus = 0;
        let remainingBuffs = partyBuffs;
        if (leftP.name === me && Boolean(body.leftName)) {
          const cb = consumeCombatBuffs(partyBuffs);
          hpBonus = cb.hpBonus;
          dmgBonus = cb.dmgBonus;
          remainingBuffs = cb.remaining;
        }
        const odds = computeOdds(leftP, rightP);
        const next = createArenaMatch({
          left: { ...leftP, maxHp: leftP.maxHp + hpBonus,entryHp:(leftP.entryHp??leftP.maxHp)+hpBonus },
          right: rightP,
          rules,
          playerSide,
          seed: newSeed(),
          leaderboard: leaderboardBase(),
        });
        next.leftHp = next.leftMaxHp;
        next.leftBonusDmg = dmgBonus;
        next.leftOdds = odds.leftOdds;
        next.rightOdds = odds.rightOdds;
        return {
          patch: { arena: next, partyBuffs: remainingBuffs },
          result: { ok: true, arena: next, wallet: econ.wallet, partyBuffs: remainingBuffs, leftProfile:publicProfile(leftP,me), rightProfile:publicProfile(rightP,me) },
        };
      }

      if (op === "bet") {
        const cur = currentArena(ext, sheets, sagaId, me, teamTags);
        if(maskedEntrant(cur.leftName,cur.rightName))return realNames;
        if (cur.status !== "ready") return { result: { ok: false, error: "交锋已起，本场封盘" } };
        if (cur.bet && !cur.bet.settled) return { result: { ok: false, error: "本场已落注" } };
        const side: ArenaSide = body.side === "right" ? "right" : "left";
        const raw = Math.round(Number(body.amount) || 0);
        if (raw < 10) return { result: { ok: false, error: "最少押 10" } };
        if (econ.wallet.amount < 10) return { result: { ok: false, error: `${econ.wallet.currency}不足（至少 10）` } };
        const amount = Math.max(10, Math.min(econ.wallet.amount, raw));
        if (econ.wallet.amount < amount || amount <= 0) return { result: { ok: false, error: `${econ.wallet.currency}不足` } };
        const nameOnSide = side === "left" ? cur.leftName : cur.rightName;
        const nextEcon = makeWallet(-amount, `擂台押注·${nameOnSide}`);
        const next: ArenaState = { ...cur, bet: { side, amount } };
        return { patch: { arena: next, economy: nextEcon }, result: { ok: true, arena: next, wallet: nextEcon.wallet } };
      }

      if (op === "round" || op === "auto" || op==="exchange") {
        let cur = currentArena(ext, sheets, sagaId, me, teamTags);
        if(cur.status==="ready" && maskedEntrant(cur.leftName,cur.rightName))return realNames;
        const c:Context={sessionId,sagaId,me,sheets,round,items,ext};
        if(op!=="exchange"&&cur.status==="ready")return {result:{ok:false,error:"请先开战"}};
        if(op==="exchange"&&body.kind==="start"&&(body.confirmed!==true||ext.arena&&body.matchId!==cur.id))
          return {result:{ok:false,error:"场次已变"}};
        if(op==="exchange"&&body.kind==="read"&&previous?.venue==="arena"&&previous.id===body.battleId)
          return {result:{ok:true,field:view(c,previous),arena:cur}};
        if(cur.status==="finished"&&op==="exchange")return {result:{ok:false,error:"此战已毕"}};
        if (cur.status === "finished") {
          return { result: { ok: true, arena: cur, wallet: econ.wallet, finished: true, leaderboard: sortLeaderboard(seedLeaderboard(cur.leaderboard, profiles)) } };
        }
        const leftP = profileFor(cur.leftName);
        const rightP = profileFor(cur.rightName);
        const shout = String(body.shout || "").trim().slice(0, 80);

        // 玩家方出手但未给招式：先告诉界面有哪些招式可选（自选战斗）
        if (op === "round" && body.auto !== true) {
          const nextAttacker: ArenaSide = (cur.rounds.length + 1) % 2 === 1 ? "left" : "right";
          if (cur.playerSide === nextAttacker) {
            const pid = cur.playerSide === "left" ? leftP : rightP;
            const choiceId = String(body.choice || body.choiceId || "").trim();
            const valid = choicesForFighter(pid, cur.rules).some((c) => c.id === choiceId);
            if (!valid) {
              return {
                result: {
                  ok: true,
                  needChoice: true,
                  arena: cur,
                  wallet: econ.wallet,
                  choices: choicesForFighter(pid, cur.rules),
                },
              };
            }
          }
        }

        const maxRounds = op==="exchange"?0:op === "auto" ? 24 : 1;
        let next = cur;
        let lastChoice = "";
        let field;
        if(op==="exchange"){
          try{
            if(body.kind==="start"?cur.status!=="ready":!previous||previous.id!=="arena_"+cur.id||previous.venue!=="arena")
              throw Error("场次已变");
            if(body.kind==="bag"&&!stateId)throw Error("行囊不可用");
            const fight=body.kind==="start"?begin(c,body,cur):await resolveExchange(c,previous,body.kind==="bag"?{...body,op:body.bagOp}:body);
            if(c.inventoryChanged&&!stateId)throw Error("行囊不可用");
            field=view(c,fight);
            next={...cur,battleId:fight.id,leftHp:fight.fighters[0].hp,rightHp:fight.fighters[1].hp,
              rounds:fight.rounds,turn:fight.rounds.length,status:fight.result?"finished":"fighting",winner:fight.outcome};
          }catch(e){return {result:{ok:false,error:e instanceof Error?e.message:"未成"}}}
        }
        for (let i = 0; i < maxRounds; i += 1) {
          if (next.status === "finished") break;
          const choiceId = op === "round" ? String(body.choice || body.choiceId || "").trim() : undefined;
          const r = resolveArenaRound(next, leftP, rightP, {
            ...(choiceId ? { choiceId } : {}),
            ...(i === 0 && shout ? { shout } : {}),
            auto: op === "auto",
          });
          next = r.state;
          lastChoice = r.choice.id;
          if (r.finished) break;
        }

        let nextEcon = econ;
        let nextEvents = ext.npcEvents;
        let settlement: Rec | undefined;
        let nextSheetsPatch: Rec | null = null;
        const deadNames: string[] = [];

        if (next.status === "finished") {
          // 多人对局保留整队战录，榜单只记仍在场的胜者。对轰反杀取实际回击者。
          if(field&&field.fighters.length>2&&next.winner==="right"){
            const standing=field.fighters.filter(p=>p.side==="right"&&p.hp>0&&!p.out);
            const blow=field.rounds.at(-1)?.moves.at(-1);
            const finisher=standing.find(p=>p.name===(blow?.side==="right"?blow.actor:blow?.target))||standing[0];
            if(!finisher)throw Error("台上胜者已离场");
            next={...next,rightName:finisher.name,rightHp:finisher.hp,rightMaxHp:finisher.max};
            field.result=finisher.name+"胜出。";
            ext.battleMemory.current.result=field.result;
          }
          const settled = settleArenaMatch(next, leftP, next.rightName===rightP.name?rightP:profileFor(next.rightName), { me, round: sessionRound });
          next = settled.state;
          const credits: Array<{ who: string; delta: number; reason: string }> = [];
          if (settled.payout > 0) credits.push({ who: "主角", delta: settled.payout, reason: `擂台彩头·${next.winner === "left" ? next.leftName : next.rightName}胜` });
          if (settled.purse > 0) credits.push({ who: "主角", delta: settled.purse, reason: `擂台赏金·${next.leftName === me || next.rightName === me ? "亲战得胜" : "手下得胜"}` });
          if (credits.length) {
            nextEcon = { ...nextEcon, wallet: applyMoneyChanges(nextEcon.wallet, credits).next };
          }
          settlement = {
            payout: settled.payout,
            purse: settled.purse,
            betWon: settled.betWon,
            summary: settled.summary,
            deadNames: settled.deadNames,
            playerDead: settled.playerDead,
            leaderboardDelta: settled.leaderboardDelta,
          };
          deadNames.push(...settled.deadNames);


          // 战录落盘（含盘口/赏金/规则，供战录页回看）
          const battleId = next.battleId || `arena_${next.id}`;
          next = { ...next, battleId };
          const rawRec: BattleRecord = {
            id: battleId,
            sagaId,
            title: `地下擂台 · ${next.leftName} 对 ${next.rightName}${next.rules === "blood" ? "（生死斗）" : ""}`,
            mode: next.rules === "blood" ? "battle" : "spar",
            venue: "arena",
            left: [next.leftName],
            right: [next.rightName],
            hp: { [next.leftName]: next.leftHp, [next.rightName]: next.rightHp },
            maxHp: { [next.leftName]: next.leftMaxHp, [next.rightName]: next.rightMaxHp },
            rounds: next.rounds,
            status: "finished",
            outcome: next.winner,
            result: settled.summary,
            triggerRound: sessionRound,
            sessionId,
            createdAt: next.createdAt,
            updatedAt: Date.now(),
          };
          if(field)Object.assign(rawRec,ledger(c,ext.battleMemory.current),{result:settled.summary,mode:rawRec.mode,exposure:"public",knownBy:[BATTLE_PUBLIC]});
          const repBook = normalizeReputeBook(ext.repute);
          const fames = [me, next.leftName, next.rightName].map((n) => Number(reputeOf(repBook, n).fame) || 0);
          const witnesses = Array.from(new Set([me, ...rawRec.left, ...rawRec.right, "铁疤"].filter(Boolean)));
          const rec = stampBattleExposure(rawRec, { fames, witnesses });
          rec.stakes = {
            odds: { left: next.leftOdds, right: next.rightOdds },
            ...(next.bet ? { bet: { side: next.bet.side, amount: next.bet.amount, settled: true, won: Boolean(next.bet.won) } } : {}),
            ...(settled.purse ? { purse: { currency: nextEcon.wallet.currency, amount: settled.purse } } : {}),
            watchers: witnesses,
            rank: {
              winner: next.winner === "left" ? next.leftName : next.winner === "right" ? next.rightName : "",
            },
          };
          committed.push(async()=>{
            await saveBattle(sagaId,rec).catch(()=>console.warn("[arena] 战录未写入",rec.id));
            await syncBattleNarrative(rec).catch(()=>console.warn("[arena] 正文未同步",rec.id));
          });

          const summary = distillCapsuleLine({
            venue: "arena",
            actor: next.winner === "left" ? next.leftName : next.winner === "right" ? next.rightName : next.leftName,
            target: next.winner === "left" ? next.rightName : next.leftName,
            action: next.rules === "blood" ? "擂台生死斗落幕" : "擂台切磋落幕",
            outcome: settled.summary,
          });
          const kn = rec.knownBy?.length ? rec.knownBy : witnesses;
          const isPublic = rec.exposure === "public";
          committed.push(async()=>{
            try {
              await saveCapsule({
                sagaId,
                sessionId,
                venue: "arena",
                round: sessionRound,
                actor: next.winner === "left" ? next.leftName : next.winner === "right" ? next.rightName : next.leftName,
                target: next.winner === "left" ? next.rightName : next.leftName,
                action: "擂台战",
                detail: summary,
                summary,
                visibility: isPublic ? "public" : "witnessed",
                knownBy: isPublic ? [BATTLE_PUBLIC, me].filter(Boolean) : kn,
              }, { tiers: memoryTiersOf(sheets, me) });
            } catch { /* 胶囊失败不影响战局 */ }
          });
          nextEvents = appendEvent(ext.npcEvents, {
            line: summary,
            kind: isPublic || rec.exposure === "rumor" ? "rumor" : "fight",
            who: [next.leftName, next.rightName],
            knownBy: kn,
            round: sessionRound,
            weight: "notable",
          });
        } else {
          // 回合进行中也要留一份战录快照，战录页能看到「正在打」
          const battleId = next.battleId || `arena_${next.id}`;
          next = { ...next, battleId };
          const rawRec: BattleRecord = {
            id: battleId,
            sagaId,
            title: `地下擂台 · ${next.leftName} 对 ${next.rightName}${next.rules === "blood" ? "（生死斗）" : ""}`,
            mode: next.rules === "blood" ? "battle" : "spar",
            venue: "arena",
            left: [next.leftName],
            right: [next.rightName],
            hp: { [next.leftName]: next.leftHp, [next.rightName]: next.rightHp },
            maxHp: { [next.leftName]: next.leftMaxHp, [next.rightName]: next.rightMaxHp },
            rounds: next.rounds,
            status: "active",
            triggerRound: sessionRound,
            sessionId,
            createdAt: next.createdAt,
            updatedAt: Date.now(),
          };
          if(field)Object.assign(rawRec,ledger(c,ext.battleMemory.current),{mode:rawRec.mode});
          committed.push(async()=>{ await saveBattle(sagaId,rawRec).catch(()=>console.warn("[arena] 对局未归档",rawRec.id)) });
        }

        const nextAttacker: ArenaSide = (next.rounds.length + 1) % 2 === 1 ? "left" : "right";
        const choices = next.status !== "finished" && next.playerSide === nextAttacker
          ? choicesForFighter(next.playerSide === "left" ? leftP : rightP, next.rules)
          : [];
        const board = sortLeaderboard(seedLeaderboard(next.leaderboard, profiles));
        return {
          stateWrites: stateId && next.status==="finished" && items.some(i=>i.craft && i.equipped)
            ? [{id:stateId,items:wearAfterBout(items,sheets,field?.fighters.map(f=>f.name)??[cur.leftName,cur.rightName])}]:field&&c.inventoryChanged&&stateId?[{id:stateId,items}]:[],
          // 死讯、衣装、行囊与场次一次写回，失败不能结算半场。
          ...(next.status==="finished"||c.stripped||deadNames.length?{withSheets:{sagaId,settle:(latest:Rec)=>{
            if(next.status==="finished"){
              const fight=c.ext.battleMemory?.current;
              if(fight?.id==="arena_"+cur.id)settleFighterVitals(c,fight,latest);
              else if(next.rounds.some(r=>r.moves.some(m=>(m.damage||0)>0))){
                finishBout(latest[next.leftName],next.leftHp,next.leftMaxHp,"arena_"+cur.id);
                finishBout(latest[next.rightName],next.rightHp,next.rightMaxHp,"arena_"+cur.id);
              }
            }
            if(c.stripped){
              if(!latest[c.stripped])throw Error("此人已离场");
              latest[c.stripped].attire=c.sheets[c.stripped].attire;
            }
            const winner=next.winner==="left"?next.leftName:next.rightName;
            const at=new Date().toISOString();
            for(const name of deadNames){
              const sheet=latest[name];
              if(!sheet)throw Error("出战者不在册");
              const relation=seedRelationState({existing:sheet.relationState});
              sheet.relationState={...relation,dead:true,deadAt:at,history:[...(relation.history||[]),
                {at,kind:"arena_dead",text:"在地下擂台生死斗不敌"+winner+"，力竭阵亡。",deltas:{}}].slice(-8)};
              sheet.updatedAt=at;
            }
            return {saveSheets:true};
          }}}:{}),
          patch: { arena: next, economy: nextEcon, npcEvents: nextEvents,...(field?{battleMemory:ext.battleMemory}:{}) },
          result: {
            ok: true,
            arena: next,field,
            wallet: nextEcon.wallet,
            finished: next.status === "finished",
            settlement,
            choices,
            leaderboard: board,
            lastChoice,
          },
        };
      }

      return { result: { ok: false, error: `未知操作：${op}` } };
    });

    const result = out.result || { ok: false, error: "操作未成" };
    if (result.ok) for (const save of committed) await save();
    return NextResponse.json(observedJson(result,locked), { status: result.ok ? 200 : 400 });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "竞技场操作失败" }, { status: 500 });
  }
}
