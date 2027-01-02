import {fieldScene,sceneOf,recordCandidates} from "@/core/game/battle-presence";
import {openEncounter} from "@/core/game/battle-exchange";
import {settleFighterVitals} from "@/core/game/battle-exchange";
import {startingHp} from "@/core/game/combat-vitals";
/**
 * 战斗 / 切磋模块 API（2026-12-05）
 *
 * 不是数值游戏：每一轮都交给 LLM 按角色卡与当前正文推演，
 * 招式/物品/技能都是「意图」，打完之后把气血、意外、旁观反应落成正文。
 * 记录存 data/battles/<sagaId>.json，跨章保留；正文流里只放一张可点开的战斗卡。
 *
 * GET  /api/game/battle?sagaId=…[&battleId=…]   列表 / 单场
 * POST /api/game/battle  { action: "start" | "turn" | "stop", … }
 */

import { NextResponse } from "next/server";
import { recordJointBattle } from "@/core/game/field-stories";
import { prisma } from "@/lib/prisma";
import { bookProse, composeGameProse } from "@/core/game/game-prose";
import { completeText } from "@/core/llm/game-client";
import { looksLikePersonName } from "@/core/game/character-admission";
import { readBattles, readBattleArchive, getBattle, saveBattle } from "@/core/game/battle-store";
import type { BattleMove, BattleNewcomer, BattleRecord, BattleRound, BattleSide } from "@/core/game/battle-types";
import {lockedFor,observerSessions,observedJson} from "@/core/game/battle-observer";
import { battleTranscript,mergeBattleNarrative } from "@/core/game/battle-narrative";
import { cardRealm } from "@/core/game/combat";
import { quickResolveBattle,quickStrength } from "@/core/game/battle-quick";
import { battleVenueLabel, battleFactsOf, inferBattleVenue, stampBattleExposure } from "@/core/game/battle-ledger";
import { saveCapsule } from "@/core/game/capsule-memory";
import { memoryTiersOf } from "@/core/game/npc-profile-seed";
import { stateWriter } from "@/core/game/state-write";
import { appendEvent, normalizeNpcEvents } from "@/core/game/world-memory";
import { normalizeReputeBook, reputeOf } from "@/core/game/reputation";
import { combatConstraint } from "@/core/game/combat";
import { battleEntryFor, battleEntryBrief, applyAilmentTick, ailmentFromMove, battleDamageRule, applyPostBattleRecovery, type BattleAilment } from "@/core/game/battle-profile";
import { venueDamageMul, artVariance } from "@/core/game/artifact-tier";
import { buildPostBattleOptions } from "@/core/game/fallback-options";
import { parseExtensions } from "@/core/game/session-extensions";
import { buildStyleBlocks, normalizeGameStyle } from "@/core/game/style-channels";

import { engage } from "@/core/game/battle-engage";
import {begin,invitation,ambush,resolveExchange,view,ledger,type Context} from "@/core/game/battle-exchange";
export const maxDuration = 120;

import { wearingMarketMask } from "@/core/game/market-mask";
import { isDeepStrictEqual } from "node:util";
type Sheet = Record<string, any>;

/**
 * 攻防文风（2026-12-11）。
 *
 * 为什么非得在这里单独读一次：战斗推演有自己的 system prompt，
 * 正文链路的 `buildGameSystemPrompt` 一个字都不进来——玩家在「自定义」里
 * 写的「打斗要写实」以前永远到不了这里。这就是「设了没处用」的静默失效。
 *
 * 读本场绑定的会话；读不到就当没设（宁可不注入，也不拿错会话的偏好乱改笔法）。
 * 攻与防**同时**注入：一轮交锋里双方各出手一次，防守方与进攻方都在这一轮里。
 */
async function battleStyleBlock(sessionId?: string | null): Promise<string> {
  if (!sessionId) return "";
  const row = await prisma.gameSession
    .findUnique({ where: { id: sessionId }, select: { extensions: true } })
    .catch(() => null);
  if (!row) return "";
  const cfg = normalizeGameStyle(parseExtensions(row.extensions).gameStyle);
  return buildStyleBlocks(cfg, ["attack", "defense"]).text;
}

/**
 * 文风钉在**用户消息末尾**。
 * 真机教训（尝试律那条）：模型会整块忽略长 system prompt 里的尾随段，
 * 所以结构指令与笔法指令都放本轮 user 消息的最后——离生成最近。
 */
function withBattleStyle(prompt: string, style: string): string {
  return style ? `${prompt}\n\n${style}` : prompt;
}

function cleanNames(v: unknown): string[] {
  return Array.from(
    new Set(
      (Array.isArray(v) ? v : [])
        .map((x) => (typeof x === "string" ? x.trim() : ""))
        .filter((n) => n && looksLikePersonName(n))
    )
  ).slice(0, 8);
}

function stripJson(raw: string): string {
  const s = String(raw || "").trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fence ? fence[1] : s;
  const a = body.indexOf("{");
  const b = body.lastIndexOf("}");
  return a >= 0 && b > a ? body.slice(a, b + 1) : body;
}

function realmOf(name: string, sheets: Sheet): string {
  const s = sheets?.[name] || {};
  return cardRealm(s);
}

/** 把双方境界差翻译成战斗裁决；判不出体系时返回空串，不瞎约束。 */
function battleRealmRules(battle: BattleRecord, sheets: Sheet): string {
  const lines: string[] = [];
  for (const left of battle.left) {
    for (const right of battle.right) {
      const c = combatConstraint({ mine: realmOf(left, sheets), theirs: realmOf(right, sheets) });
      if (!c?.line) continue;
      // combatConstraint 的“你”是左方视角；战斗提示里必须替换成具体名字，避免模型把双方都当玩家。
      lines.push(`${left} 对 ${right}：${c.line.replaceAll("你（", `${left}（`)}`);
    }
  }
  return lines.join("\n");
}

function sheetBrief(name: string, sheets: Sheet): string {
  const s = sheets?.[name] || {};
  const equipped = (Array.isArray(s.items) ? s.items : [])
    .filter((it: any) => it && typeof it === "object" && it.equipped)
    .map((it: any) => String(it.name || "").trim())
    .filter(Boolean);
  const bits = [
    s.role ? `身份：${s.role}` : "",
    s.realm ? `境界：${s.realm}` : "",
    s.title ? `称号：${s.title}` : "",
    Array.isArray(s.abilities) && s.abilities.length ? `本事：${s.abilities.slice(0, 12).join("、")}` : "",
    Array.isArray(s.weapons) && s.weapons.length ? `兵刃：${s.weapons.slice(0, 12).join("、")}` : "",
    equipped.length ? `装备：${equipped.slice(0, 8).join("、")}` : "",
    Array.isArray(s.moves) && s.moves.length ? `招式：${s.moves.slice(0, 16).join("、")}` : "",
    s.appearance ? `外貌：${String(s.appearance).slice(0, 120)}` : "",
    s.background ? `背景：${String(s.background).slice(0, 180)}` : "",
    s.personality ? `性格：${String(s.personality).slice(0, 100)}` : "",
  ].filter(Boolean);
  return `【${name}】${bits.length ? bits.join("；") : "（档案未补全，可按正文合理延伸，但不要凭空给绝世神功）"}`;
}

function clampHp(n: unknown, max: number): number {
  const v = typeof n === "number" && Number.isFinite(n) ? Math.round(n) : 0;
  return Math.max(0, Math.min(max, v));
}

/**
 * 停手推演（2026-12-05 用户令）：
 * 点「停手退出」不能直接把 status 改成 exited 就完事——那等于把战斗过程从上下文里抹掉。
 * 必须先让 LLM 把「收手」这一轮真正写出来（收势、退开、各带走什么），
 * 落进 rounds，再标停手。推演失败才允许降级退出，并告诉前端。
 */
async function runStopNarration(
  sagaId: string,
  battle: BattleRecord,
): Promise<{ narration: string; result: string } | null> {
  const saga = await prisma.gameSaga.findUnique({
    where: { id: sagaId },
    select: { title: true, characterSheets: true, projectId: true, worldSettings: true },
  });
  if (!saga) return null;
  const sheets = (saga.characterSheets && typeof saga.characterSheets === "object" && !Array.isArray(saga.characterSheets))
    ? (saga.characterSheets as Sheet)
    : {};
  let synopsis = "";
  if (saga.projectId) {
    const proj = await prisma.project.findUnique({ where: { id: saga.projectId }, select: { synopsis: true } }).catch(() => null);
    synopsis = (proj?.synopsis || "").slice(0, 600);
  }
  const lastState = await prisma.gameState.findFirst({
    where: battle.sessionId
      ? { sessionId: battle.sessionId }
      : { session: { sagaId } },
    orderBy: { createdAt: "desc" },
    select: { narrative: true },
  }).catch(() => null);
  const recent = (lastState?.narrative || "").slice(-700);
  const sheetText = [
    ...battle.left.map((n) => sheetBrief(n, sheets)),
    ...battle.right.map((n) => sheetBrief(n, sheets)),
  ].join("\n");
  const hpText = [...battle.left, ...battle.right].map((n) => `${n}：${battle.hp[n] ?? 0}/${battle.maxHp[n] ?? 100}`).join("；");
  const lastRound = battle.rounds.length ? battle.rounds[battle.rounds.length - 1] : null;
  const lastText = lastRound ? `第${lastRound.index}轮：${lastRound.narration.slice(0, 500)}` : "（尚未交锋）";

  const system = "你是小说里的战斗推演器。写的是真实发生在故事世界里的战斗/切磋，不是游戏面板或数值模拟。输出必须是严格 JSON，不要 markdown 代码块，不要解释。";
  const prompt = `【作品】${saga.title || "未命名世界"}${synopsis ? `\n【世界】${synopsis}` : ""}
${recent ? `【最近正文（只作处境参考）】\n${recent}\n` : ""}
【现在是收手停战——不是新一轮交锋】
左方：${battle.left.join("、")}
右方：${battle.right.join("、")}
当前气血：${hpText}
上一轮：${lastText}

【角色档案】
${sheetText}

【推演规则】
1. 双方在厮杀中停手：收招、格挡开、退开半步，或被人劝住。不产生新的伤害，气血不再变化。
2. 写出收势的动作、喘息、对恃、各自带着什么离开（伤势、情绪、判断、结下的仇或敬意），以及旁观者的反应。
3. moves 必须是空数组。
4. 不要替任何一方写死结局；停手不等于分胜负。
5. narration 是这一轮的小说正文，2-4 段，有画面感。

【只输出这个 JSON】
{ "narration": "停手这一轮的正文（2-4段）", "result": "一句话停手结果（例如：双方停手，未分胜负，各自退开）", "moves": [] }`;

  const prose = bookProse(saga.worldSettings, "battle");
  const styled = withBattleStyle(prompt, await battleStyleBlock(battle.sessionId));
  const styledBattle = composeGameProse(system, styled, prose);
  const raw = await completeText(styledBattle.system, styledBattle.user, { maxTokens: 1200, temperature: 0.8, json: true });
  const parsed = JSON.parse(stripJson(raw));
  const narration = String(parsed?.narration || "").trim().slice(0, 2200);
  if (!narration) return null;
  return {
    narration,
    result: String(parsed?.result || "").trim().slice(0, 160) || "双方停手，未分胜负",
  };
}

function sideAlive(battle: BattleRecord, side: BattleSide): boolean {
  return (side === "left" ? battle.left : battle.right).some((n) => (battle.hp[n] ?? 0) > 0);
}

function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 战录收束 → 落事实（v3.92 战录升级）。
 *
 * 一场仗打完不再只躺在 data/battles 里：
 *   ① 读会话 repute 里的 fame，按「名望 + 这一场的分量」定曝光（battle-ledger）
 *      —— 流浪汉的小场只有在场者知道；名动一方的人出手/天崩地裂的一战人人皆知；
 *   ② 写一条胶囊（章末自述的原料，城镇/擂台/调教都走这条路）；
 *   ③ 只给 knowers 写一条 npcEvents（public 时 knownBy = ["众人"]，路人也能从记忆里读到）。
 * 幂等：factsSettledAt 存在就不再落第二次。
 */
async function settleBattleFacts(battle: BattleRecord): Promise<void> {
  if (battle.status === "active" || battle.factsSettledAt) return;
  const row = battle.sessionId
    ? await prisma.gameSession.findUnique({
        where: { id: battle.sessionId },
        select: { extensions: true, saga: { select: { characterSheets: true, playAsName: true } } },
      }).catch((e: unknown) => {
        console.warn("[battle] settleBattleFacts read session failed:", e instanceof Error ? e.message : e);
        return null;
      })
    : null;
  const ext: Record<string, any> = row ? (parseExtensions(row.extensions) as Record<string, any>) : {};
  const book = normalizeReputeBook(ext.repute);
  const fames = [...battle.left, ...battle.right].map((n) => Number(reputeOf(book, n).fame) || 0);
  Object.assign(battle, stampBattleExposure(battle, { fames }), { factsSettledAt: Date.now() });
  await saveBattle(battle.sagaId, battle).catch((e: unknown) => {
    console.warn("[battle] saveBattle failed:", e instanceof Error ? e.message : e);
    return battle;
  });
  if (!battle.sessionId || !row) return;
  const venue = inferBattleVenue(battle);
  const facts = battleFactsOf(battle);
  if (!facts.length) return;
  const summary = facts[0].line.slice(0, 80);
  const sheets = (row.saga?.characterSheets && typeof row.saga.characterSheets === "object"
    ? row.saga.characterSheets
    : {}) as Record<string, unknown>;
  const playAsName = String(row.saga?.playAsName || "").trim();
  saveCapsule({
    sagaId: battle.sagaId,
    sessionId: battle.sessionId,
    venue,
    round: Math.max(0, Math.round(Number(battle.triggerRound) || 0)),
    actor: battle.left[0] || facts[0].who[0] || "",
    target: battle.right[0] || battle.left[0] || "",
    action: `战录 · ${battleVenueLabel(battle)}`,
    detail: facts[0].line,
    summary,
    visibility: battle.exposure === "public" ? "public" : "secret",
    knownBy: facts[0].knownBy,
  }, { tiers: memoryTiersOf(sheets, playAsName) });
  await stateWriter.updateSession(battle.sessionId, ({ ext: latestExt }) => {
    let evs = normalizeNpcEvents(latestExt.npcEvents);
    for (const f of facts) {
      evs = appendEvent(evs, {
        line: f.line,
        kind: f.kind,
        who: f.who,
        knownBy: f.knownBy,
        round: f.round,
        weight: f.weight,
        source: "world",
        seed: seedOf(battle.id),
      });
    }
    // 事件在战斗接口返回前写入。只把各自经历过的招式和伤势交给本人。
    for (const name of new Set([...battle.left, ...battle.right])) {
      if (!sheets[name]) continue;
      const moves = battle.rounds.flatMap(r => r.moves || []).filter(m => m.actor === name || m.target === name);
      if (!moves.length) continue;
      const hp = battle.hp[name], max = battle.maxHp?.[name];
      const injury = max && hp < max ? (hp <= max / 4 ? "我负了重伤。" : "我受了伤。") : "";
      const turns = moves.slice(-3).map(m => (m.text || m.move || "").slice(0,110)).join(" ");
      evs = appendEvent(evs, {
        kind:"fight", who:[name], knownBy:[name], round:facts[0].round, seed:seedOf(battle.id),
        source:"world", action:"battleRecall", line:injury + turns + " " + (battle.result || "双方停手。"),
      });
    }
    return { patch: { npcEvents: evs }, result: null };
  }).catch((e: unknown) => {
    console.warn("[battle] settleBattleFacts updateSession failed:", e instanceof Error ? e.message : e);
    return null;
  });
}

import { syncBattleNarrative } from "@/core/game/battle-narrative-sync";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const sagaId = (url.searchParams.get("sagaId") || "").trim();
  const battleId = (url.searchParams.get("battleId") || "").trim();
  if (!sagaId) return NextResponse.json({ error: "缺少 sagaId" }, { status: 400 });
  const saga=await prisma.gameSaga.findUnique({where:{id:sagaId},select:{playAsName:true,characterSheets:true,sessions:observerSessions}});
  if(!saga)return NextResponse.json({error:"游戏本不存在"},{status:404});
  const observer=saga.playAsName||"主角", locked=lockedFor(sagaId,saga);
  const visible=(b:Pick<BattleRecord,"exposure"|"knownBy"|"left"|"right">)=> b.exposure==="public"||b.knownBy?.includes("众人")||
    b.knownBy?.includes(observer)||b.left.includes(observer)||b.right.includes(observer)||(!b.knownBy?.length&&b.exposure!=="secret");
  if (battleId) {
    const one = await getBattle(sagaId, battleId);
    if (!one||!visible(one)) return NextResponse.json({ error: "战斗不存在" }, { status: 404 });
    return NextResponse.json({ ok: true, battle: observedJson(one,locked) });
  }
  const includeArchive = url.searchParams.get("includeArchive") === "1";
  const list = await readBattles(sagaId);
  const archive = includeArchive ? await readBattleArchive(sagaId) : undefined;
  return NextResponse.json(observedJson({ ok: true, battles: list.filter(visible).reverse(), ...(archive ? { archive:archive.filter(visible) } : {}) },locked));
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as any;
    const action = String(body.action || "");
    const sagaId = String(body.sagaId || "").trim();
    if (!sagaId) return NextResponse.json({ error: "缺少 sagaId" }, { status: 400 });

    const preview=action==="preview";
    const entering=preview||action==="start"&&body.resolveNow!==true;
    if (action==="exchange" || action==="engage" || entering) {
      const sessionId=String(body.sessionId||"");
      const meta=await prisma.gameSession.findUnique({where:{id:sessionId},select:{sagaId:true,status:true}});
      if(!meta||meta.sagaId!==sagaId||meta.status!=="active")return NextResponse.json({error:"会话不可用"},{status:403});
      try {
        return await stateWriter.exclusive("formation:"+sagaId,async()=>{
          let refusal: {declined:true; line:string; unavailable?:boolean} | undefined;
          const {result}=await stateWriter.updateSession<{battle:BattleRecord;field:ReturnType<typeof view>;preview?:ReturnType<typeof invitation>}|null>(sessionId,async({ext,round,items,stateId})=>{
            const saga=await prisma.gameSaga.findUnique({where:{id:sagaId},select:{playAsName:true,characterSheets:true}});
            const c:Context={sessionId,sagaId,ext,round,items,me:saga?.playAsName||"主角",sheets:(saga?.characterSheets||{}) as Sheet};
            if (action === "engage") {
              const response = await engage(c, body);
              if ("declined" in response && response.unavailable) {
                refusal = response;
                return { result:null };
              }
              const npcEvents = appendEvent(normalizeNpcEvents(ext.npcEvents), {
                kind:body.kind === "spar" ? "spar" : "fight", action:"engage", source:"panel",
                who:[c.me, body.with], round, line:response.line, target:body.with,
                outcome:"declined" in response ? "declined" : "started",
              });
              if ("declined" in response) {
                refusal = response;
                return { result:null, patch:{npcEvents} };
              }
              return { result:{battle:ledger(c,response.battle),field:view(c,response.battle)},
                patch:{battleMemory:c.ext.battleMemory,npcEvents} };
            }
            const prev=ext.battleMemory?.current;
            // 每次读档、确认和出手均向现场取证。城镇房间不能借正文里的旧地点补人。
            const site=entering?body.site:prev?.site;
            if(!site&&(entering || !prev?.defense)){
              if(ext.townVisit && (entering?body.inTown!==false:prev?.townRoom||!prev?.sourceKey&&(prev?.rescueId||prev?.raidActor||prev?.shadow))){
                c.scene=sceneOf(c);
              }else{
                const loaded=await import("@/lib/game-scene").then(m=>m.loadScene(sessionId)).catch(()=>undefined);
                const place=ext.places?.current||loaded?.scene.place||"";
                const people=loaded?.scene.place&&loaded.scene.place!==place?[]:loaded?.scene.present||[];
                c.scene={source:"story",place,people,key:"story:"+place};
              }
            }
            let entry=body;
            if(entering&&body.incomingOnly===true){
              const raid=ambush(c);
              if(!raid||prev&&!prev.result||body.triggerRound!==undefined&&body.triggerRound!==round){
                if(preview)return {result:null};
                throw Error("时局已变，请重新确认");
              }
              entry={...body,left:[c.me],right:raid.names};
            }
            // 游历只认本会话现址的真实人物。场景居民以此刻公开的外观出战，不覆盖同名角色档案。
            let sceneArt:string|undefined;
            if(site){
              const {project}=await import("@/core/game/field-district");
              const [saved]=await prisma.$queryRaw<{content:string}[]>`SELECT content FROM FieldStory WHERE sessionId=${sessionId}`;
              const book:import("@/core/game/field-district").Book|undefined=saved&&JSON.parse(saved.content);
              const scene=book&&project(book,c as unknown as import("@/core/game/field-story").Context);
              if(scene){
                c.scene=fieldScene(scene.region,scene.site,scene.location.name,scene.actorList.map(a=>a.name));
                // 游历现场临时人物只认原地的演员编号，不借同名角色的关系或装备。
                c.fieldLocals=[];
                const local={...c.sheets};
                for(const face of scene.actorList){
                  if(!face.name||face.name===c.me||face.actorId.startsWith("life:")||Object.hasOwn(local,face.name))continue;
                  local[face.name]={name:face.name,role:face.role,gender:face.gender,portrait:face.portrait,place:scene.location.name};
                  c.fieldLocals.push(face.name);
                }
                c.sheets=local;
              }
              const team=scene?.cooperation;
              const joining=team && team.id===site.id;
              const actor=scene?.actorList.find(a=>a.actorId===site.id);
              const target=joining?team.enemies[0]:actor?.name;
              if(!scene||scene.rev!==site.rev||!target||entering&&
                 (body.left?.length!==1||body.left[0]!==c.me||body.right?.length!==1||body.right[0]!==target))
                throw Error("此人已不在场");
              if(target===c.me)throw Error("此处身份不明");
              c.ext={...ext,places:{...ext.places,current:scene.location.name}};
              if(joining) {
                if(entering && (body.mode!=="battle" || body.incomingOnly))throw Error("此处只能应战");
                c.ext.partyMembers=[...new Set([...(ext.partyMembers||[]),...team.allies])];
                entry={...body,left:[c.me,...team.allies],right:team.enemies};
              } else if(actor && !actor.actorId.startsWith("life:")) {
                const {fieldBattleWitness}=await import("@/core/game/battle-field");
                const witness=book && fieldBattleWitness(book,actor.actorId);
                (c.fieldLocals??=[]).push(actor.name);
                c.sheets={...c.sheets,[actor.name]:{name:actor.name,portrait:actor.portrait,role:actor.role,age:actor.age,
                  gender:actor.gender,place:scene.location.name,personality:witness?.口吻}};
                if(witness)c.witness={name:actor.name,context:witness};
              }
              sceneArt=scene.art==="hall"?"/game/ward/brothel-pavilion-night.jpg":scene.art==="loft"?"/weaver/ward/night/guest.webp":"/dungeon-scenes/"+scene.art+".webp";
            }
            if(action==="exchange"&&(!prev||prev.venue==="arena"||prev.id!==body.battleId))throw Error("此处没有这场交锋");
            const reading=action==="exchange"&&body.kind==="read";
            // 同一场交手使用开战的城镇房间，地面物品、援手不能串到正文地点。
            if(action==="exchange" && prev?.townRoom) c.ext={...ext,places:{...ext.places,current:prev.townRoom}};
            const b=entering?begin(c,entry):reading?prev:await resolveExchange(c,prev,body);
            if(site&&entering){b.site={id:site.id,rev:site.rev};b.backdrop=sceneArt}
            if(entering){
              if(body.triggerRound!=null&&body.triggerRound!==round)throw Error("时局已变，请重新确认");
              const offer=invitation(c,b,prev?.id);
              if(!preview&&body.confirmation!==offer.confirmation)throw Error("请重新确认交手");
              if(preview)return {result:{battle:ledger(c,b),field:view(c,b),preview:offer}};
              openEncounter(c,b);
            }
            const result={battle:ledger(c,b),field:view(c,b)};
            if(reading)return {result};
            if(action==="start"&&body.kind)throw Error("开局不可兼带出招");
            if(c.inventoryChanged&&!stateId)throw Error("行囊不可用");
            if(site?.id?.startsWith("join:") && result.battle.status==="finished"){
              recordJointBattle({ext,me:c.me},site.id,result.battle);
            }
            return {result,patch:{battleMemory:c.ext.battleMemory,
              ...(c.playerMaskChanged?{townBag:c.ext.townBag,justice:c.ext.justice,rainAuction:c.ext.rainAuction}:{}),fieldStories:c.ext.fieldStories,npcEvents:c.ext.npcEvents,...(c.siegeWrites?{orders:c.ext.orders,economy:c.ext.economy}:{})},
              stateWrites:c.inventoryChanged&&stateId?[{id:stateId,items}]:[],
              ...(b.result||c.stripped||c.siegeWrites||c.rescue||c.maskChanges?.size?{withSheets:{sagaId,settle:(sheets:Sheet)=>{
                for(const [name,was] of c.maskChanges||[]){
                  if(!sheets[name]||!isDeepStrictEqual(sheets[name].marketMask,was))throw Error("面具已变，请重试。");
                  if(c.sheets[name].marketMask)sheets[name].marketMask=c.sheets[name].marketMask;
                  else delete sheets[name].marketMask;
                }
                if(c.rescue){
                  const {name,before,id}=c.rescue;
                  if(sheets[name]?.battleCaptive?.id!==id || !isDeepStrictEqual(sheets[name],before))throw Error("在押情况已变，请重新确认");
                  sheets[name]=c.sheets[name];
                }
                for(const [n,patch] of Object.entries(c.siegeWrites||{})){
                  if(!sheets[n]||sheets[n].orderId!==c.sheets[n].orderId)throw Error("守山者已离场");
                  Object.assign(sheets[n],patch);
                }
                settleFighterVitals(c,b,sheets);
                if(!c.stripped)return {saveSheets:true};
                const name=c.stripped;
                if(!sheets[name])throw Error("此人已离场");
                sheets[name].attire=c.sheets[name].attire;return {saveSheets:true};
              }}}:{})};
          });
          if (refusal) return NextResponse.json({ok:true, ...refusal});
          if(preview)return NextResponse.json({ok:true,preview:result?.preview??null});
          if(!result)throw Error("交锋未成");
          if(action==="start"||body.kind!=="read"){
            await saveBattle(sagaId,result.battle);
            if(result.battle.status==="finished"){
              await syncBattleNarrative(result.battle);
              await settleBattleFacts(result.battle);
            }
          }
          return NextResponse.json({ok:true,...result});
        });
      }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"交锋未成"},{status:409})}
    }
    const unavailable=()=>NextResponse.json({error:"在押者不能参战。"},{status:409});
    if(action!=="start"&&body.battleId){
      const item=await getBattle(sagaId,String(body.battleId));
      if(item?.formation||item?.venue==="arena")return NextResponse.json({error:"请回战阵出手"},{status:409});
      if(item?.status==="active" && action!=="stop"){
        const live=await prisma.gameSaga.findUnique({where:{id:sagaId},select:{characterSheets:true}});
        if([...item.left,...item.right].some(n=>(live?.characterSheets as Sheet)?.[n]?.battleCaptive))return unavailable();
      }
    }
    if (action === "start") {
      const saga=await prisma.gameSaga.findUnique({where:{id:sagaId},select:{playAsName:true,characterSheets:true}});
      const cast=[...cleanNames(body.left),...cleanNames(body.right)];
      if(cast.some(n=>(saga?.characterSheets as Sheet)?.[n]?.battleCaptive))return unavailable();
      if(!saga||cast.length>8||cast.includes(saga.playAsName||"主角")||cast.some(n=>wearingMarketMask({},(saga.characterSheets as Sheet)||{},saga.playAsName||"主角",n)))
        return NextResponse.json({error:"不可代打"},{status:403});
      const left = cleanNames(body.left);
      const right = cleanNames(body.right);
      if (!left.length || !right.length) {
        return NextResponse.json({ error: "双方都要有至少一个有名字的参与者" }, { status: 400 });
      }
      const startHpPct = Math.max(10, Math.min(100, Math.round(Number(body.hpPercent) || 100)));
      const hp: Record<string, number> = {};
      const maxHp: Record<string, number> = {};
      const ailments: Record<string, BattleAilment[]> = {};
      const entryBriefs: string[] = [];
      const sheetsNow = ((saga.characterSheets && typeof saga.characterSheets === "object" && !Array.isArray(saga.characterSheets))
        ? saga.characterSheets : {}) as Sheet;
      for (const n of [...left, ...right]) {
        // 2026-12-31 用户令：进入战斗就是当前状态——境界梯度/装备/伤势全部进 maxHp，
        // 不再人人 100（旧版 route 在这里硬编码 100，反杀随便发生）。
        const entry = battleEntryFor(n, sheetsNow?.[n]);
        maxHp[n] = entry.maxHp;
        hp[n] = Math.min(startingHp(sheetsNow[n],entry.maxHp), Math.max(1,Math.round(entry.maxHp*startHpPct/100)));
        if (entry.ailments.length) ailments[n] = entry.ailments;
        entryBriefs.push(battleEntryBrief(n, sheetsNow?.[n]));
      }
      const now = Date.now();
      // 正文里已经写出来的这一场，作为第一轮开场白接进来；不重新打一遍
      const opening = typeof body.openingNarrative === "string"
        ? body.openingNarrative.trim().slice(0, 3000)
        : "";
      const battle: BattleRecord = {
        id: `b_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        sagaId,
        title: String(body.title || "").trim().slice(0, 60) || `${left[0]} vs ${right[0]}`,
        mode: body.mode === "spar" ? "spar" : "battle",
        left,
        right,
        hp,
        maxHp,
        ...(Object.keys(ailments).length ? { ailments } : {}),
        // 入场战力卡：境界梯度/穿着/状态给推演器看（①④），存档留痕便于回看
        entryBriefs,
    rounds: opening ? [{ index: 1, opening:true, moves: [], narration: opening, events: [] }] : [],
    status: "active",
    venue: body.mode === "spar" ? "spar" : "street",
    exposure: "witnessed",
    knownBy: [...left, ...right],
        // 战斗卡跟着触发它的正文轮次走，不再全堆在正文末尾
        ...(Number.isFinite(Number(body.triggerRound)) ? { triggerRound: Math.max(0, Math.round(Number(body.triggerRound))) } : {}),
        ...(typeof body.sessionId === "string" && body.sessionId.trim() ? { sessionId: body.sessionId.trim() } : {}),
        createdAt: now,
        updatedAt: now,
      };
      await saveBattle(sagaId, battle);
      // v3.111.0：玩家不在场的战斗不进交互舞台 —— 开局即由纯后端瞬时判定胜负并收束战录，正文照常推进
      if (body.resolveNow === true) {
        const r = quickResolveBattle(battle,{strength:quickStrength(battle,sheetsNow)});
        await saveBattle(sagaId, r.battle);
        await syncBattleNarrative(r.battle).catch(() => 0);
        await settleBattleFacts(r.battle).catch(() => {});
        return NextResponse.json({ ok: true, battle: r.battle, round: r.round, autoResolved: true });
      }
      return NextResponse.json({ ok: true, battle });
    }

    // v3.111.0：战录 · 纯后端瞬时判定（零 LLM、零等待）。用于玩家不在场却还 active 的战录，避免卡住正文推进。
    if (action === "resolve") {
      const battle = await getBattle(sagaId, String(body.battleId || ""));
      if (!battle) return NextResponse.json({ error: "战斗不存在" }, { status: 404 });
      if (battle.status !== "active") return NextResponse.json({ ok: true, battle, alreadySettled: true });
      const cast=await prisma.gameSaga.findUnique({where:{id:sagaId},select:{characterSheets:true}});
      const r = quickResolveBattle(battle,{strength:quickStrength(battle,(cast?.characterSheets||{}) as Sheet)});
      await saveBattle(sagaId, r.battle);
      await syncBattleNarrative(r.battle).catch(() => 0);
      await settleBattleFacts(r.battle).catch(() => {});
      return NextResponse.json({ ok: true, battle: r.battle, round: r.round, autoResolved: true });
    }

    if (action === "stop") {
      const battle = await getBattle(sagaId, String(body.battleId || ""));
      if (!battle) return NextResponse.json({ error: "战斗不存在" }, { status: 404 });
      if (battle.status !== "active") return NextResponse.json({ ok: true, battle });

      // 先推演「收手」这一轮——战斗过程必须留在上下文里，不能点一下就凭空消失
      let stopRound: { narration: string; result: string } | null = null;
      let warned = false;
      try {
        stopRound = await runStopNarration(sagaId, battle);
      } catch {
        warned = true;
      }
      if (stopRound) {
        const round: BattleRound = {
          index: battle.rounds.length + 1,
          moves: [],
          narration: stopRound.narration,
          events: ["停手"],
        };
        battle.rounds.push(round);
      }
      battle.status = "exited";
      battle.result = stopRound?.result || battle.result || String(body.result || "").trim() || "双方停手，未分胜负";
      battle.outcome = "draw";
      // 停手收束也调息（第六批盲审 F5）：切磋点到为止，收手后活人按调息率回一部分——
      // 与 finished 分支同一判据；生死斗 stop 照旧不回（残酷语义保留）。
      if (battle.mode === "spar") {
        const sagaRow = await prisma.gameSaga.findUnique({ where: { id: sagaId }, select: { characterSheets: true } }).catch(() => null);
        const stopSheets = (sagaRow?.characterSheets && typeof sagaRow.characterSheets === "object" && !Array.isArray(sagaRow.characterSheets))
          ? (sagaRow.characterSheets as Sheet) : {};
        applyPostBattleRecovery(battle, stopSheets, realmOf);
      }
      if (battle.formation) {
        battle.formation = {
          ...battle.formation,
          result: battle.result,
        };
      }
      battle.updatedAt = Date.now();
      await saveBattle(sagaId, battle);
      // 若战录对应某会话的擂台扩展状态，一并清除防止后续被残留 arena 锁死
      if (battle.sessionId && (battle.id.startsWith("arena_") || battle.venue === "arena")) {
        const sRow = await prisma.gameSession.findUnique({
          where: { id: battle.sessionId },
          select: { extensions: true },
        }).catch(() => null);
        if (sRow?.extensions && typeof sRow.extensions === "object" && !Array.isArray(sRow.extensions)) {
          const ext = { ...(sRow.extensions as Record<string, any>) };
          if (ext.arena) {
            delete ext.arena;
            await prisma.gameSession.update({
              where: { id: battle.sessionId },
              data: { extensions: ext as any },
            }).catch(() => {});
          }
        }
      }
      await syncBattleNarrative(battle).catch(() => 0);
      await settleBattleFacts(battle).catch(() => {});
      return NextResponse.json({ ok: true, battle, warned });
    }

    if (action !== "turn") {
      return NextResponse.json({ error: "未知 action" }, { status: 400 });
    }

    const battle = await getBattle(sagaId, String(body.battleId || ""));
    if (!battle) return NextResponse.json({ error: "战斗不存在" }, { status: 404 });
    if (battle.status !== "active") return NextResponse.json({ ok: true, battle });

    // 每轮结算前：毒发/血流 tick（2026-12-31 用户令③a：状态变化要真的扣血）
    const ailmentEvents = applyAilmentTick(battle);

    const saga = await prisma.gameSaga.findUnique({
      where: { id: sagaId },
      select: { title: true, playAsName:true, characterSheets: true, projectId: true, worldSettings: true },
    });
    if (!saga) return NextResponse.json({ error: "游戏本不存在" }, { status: 404 });
    const sheets = (saga.characterSheets && typeof saga.characterSheets === "object" && !Array.isArray(saga.characterSheets))
      ? (saga.characterSheets as Sheet)
      : {};
    let synopsis = "";
    if (saga.projectId) {
      const proj = await prisma.project.findUnique({ where: { id: saga.projectId }, select: { synopsis: true } }).catch(() => null);
      synopsis = (proj?.synopsis || "").slice(0, 600);
    }
    const lastState = await prisma.gameState.findFirst({
      where: { session: { sagaId } },
      orderBy: { createdAt: "desc" },
      select: { narrative: true },
    }).catch(() => null);
    const recent = (lastState?.narrative || "").slice(-700);

    const sheetText = [
      ...battle.left.map((n) => sheetBrief(n, sheets)),
      ...battle.right.map((n) => sheetBrief(n, sheets)),
    ].join("\n");
    const hpText = [...battle.left, ...battle.right].map((n) => `${n}：${battle.hp[n] ?? 0}/${battle.maxHp[n] ?? 100}`).join("；");
    const crowdNames:string[]=[];
    if(battle.sessionId&&battle.mode!=="spar"){
      const session=await prisma.gameSession.findUnique({where:{id:battle.sessionId},select:{sagaId:true,extensions:true}});
      if(session?.sagaId===sagaId){
        const ext=parseExtensions(session.extensions);
        const loaded=await import("@/lib/game-scene").then(m=>m.loadScene(battle.sessionId!)).catch(()=>undefined);
        const place=ext.places?.current||loaded?.scene.place||"";
        const present=loaded?.scene.place===place?loaded.scene.present:[];
        const cast=[...battle.left,...battle.right];
        const scene={place,people:present,key:"story:"+place,source:"story" as const};
        crowdNames.push(...recordCandidates({ext,scene,me:saga.playAsName||"主角",sheets,items:[]},cast));
      }
    }
    const lastRound = battle.rounds.length ? battle.rounds[battle.rounds.length - 1] : null;
    const lastText = lastRound
      ? `第${lastRound.index}轮：${lastRound.narration.slice(0, 500)}`
      : "（战斗刚开始，尚未交锋）";

    const system = `你是小说里的战斗推演器。写的是真实发生在故事世界里的战斗/切磋，不是游戏面板或数值模拟。
输出必须是严格 JSON，不要 markdown 代码块，不要解释。`;

    const prompt = `【作品】${saga.title || "未命名世界"}${synopsis ? `\n【世界】${synopsis}` : ""}
${recent ? `【最近正文（只作处境参考）】\n${recent}\n` : ""}
【本轮是第 ${battle.rounds.length + 1} 轮交锋】
左方：${battle.left.join("、")}
右方：${battle.right.join("、")}
当前气血：${hpText}
上一轮：${lastText}

【角色档案】
${sheetText}

【境界裁决（必须遵守；不得写成以弱胜强的五五开）】
${battleRealmRules(battle, sheets) || "双方境界无法纳入同一体系，按角色档案与当前伤势合理推演，不凭空判定悬殊。"}
${(battle.entryBriefs && battle.entryBriefs.length) ? `\n【战力卡（系统按角色卡算出的硬数值，气血上限以此为准）】\n${battle.entryBriefs.join("\n")}` : ""}
${ailmentEvents.length ? `【轮首状态结算】${ailmentEvents.join("；")}` : ""}

【本场性质】
${battle.mode === "spar"
  ? "切磋/试招：点到为止。禁止写刺咽喉、废丹田、断肢、击杀等致命或永久伤残；招式命中写成衣角、手腕、肩头、小腿等非致命部位的受制、踉跄、认输或裁判叫停。气血代表“继续比试的能力”，归零只表示力竭/认输，不表示重伤濒死。"
  : "生死交锋：可以写杀伤，但仍须遵守境界差距与当前伤势，禁止无视实力差反复让弱者压着强者打。"}

【推演规则】
1. 一轮里双方各自出手一次（可以是一个招式、一件物品或一次连击），招式必须优先从角色卡的「本事 / 兵刃 / 装备 / 招式」里取材，并写出所用兵刃或法宝的名字；档案没有的就写临场发挥/临时招式，不要凭空给绝世神功。
2. 招式要有名字和来源感（功法/武器/物品/身法），写出动作过程与命中/格挡/闪避，再给气血变化。伤害 0-35；允许吸血、越战越勇、召唤领域、护体、毒、暗器等机制。
   每一招必须给 tier：critical_success（大成功/暴击，20-35 伤害）、success（成功，8-19）、partial（勉强命中/被卸力，1-7）、fail（未命中/被挡，0）、critical_fail（弄巧成拙/露出破绽，0，且对方可能因此得势）。
3. 气血变化要讲因果；没打中就是 0。受伤、消耗、被压制都要在正文里看得见。
4. 现场可加入者仅有「${crowdNames.join("、")||"无人"}」。只有其中本人有明确动机才可闯入，先说一句宣言，放进 newParticipants，不得在同一拍出手，不许另造援兵。
5. 不要擅自写死结局：通常保持 active，由系统在数轮后按场面收束；只有一方全部气血归零、或玩家明确收手，才返回 status=finished。切磋中即使一方明显吃力，也不要写死亡、残废或失去意识。
6. narration 是这一轮的小说正文，2-5 段，有画面感；不要把数值直接写进正文，不要让角色说出「气血」「HP」这种词。
7. 不要让角色做玩家没有授权的大决定；这是推演，不是替玩家写结局。

【只输出这个 JSON】
{
  "moves": [
    { "actor": "角色名", "side": "left", "target": "被这一招针对的人名（可选）", "move": "招式/物品名", "moveType": "skill|item|weapon|other", "text": "动作描写", "damage": 0, "tier": "critical_success|success|partial|fail|critical_fail", "effect": "可选：吸血/越战越勇/中毒/领域等" }
  ],
  "narration": "本轮交锋正文（2-5段）",
  "events": ["意外或旁观者反应，可空"],
  "hp": { "角色名": 55 },
  "status": "active|finished",
  "result": "finished 时的一句结果，否则空字符串",
  "newParticipants": [ { "name": "有名字的新突袭者", "side": "left|right", "reason": "为什么出手", "declaration":"本人一句原话" } ]
}`;

    const prose = bookProse(saga.worldSettings, "battle");
    const styled = withBattleStyle(prompt, await battleStyleBlock(battle.sessionId));
    const styledBattle = composeGameProse(system, styled, prose);
    const raw = await completeText(styledBattle.system, styledBattle.user, { maxTokens: 1800, temperature: 0.85, json: true });
    let parsed: any;
    try {
      parsed = JSON.parse(stripJson(raw));
    } catch {
      return NextResponse.json({ error: "战斗推演返回格式异常，请再试一轮" }, { status: 502 });
    }

    const ailmentEventsOnHit: string[] = [];
    const moves: BattleMove[] = (Array.isArray(parsed.moves) ? parsed.moves : [])
      .map((m: any): BattleMove | null => {
        const actor = String(m?.actor || "").trim();
        const side: BattleSide = battle.right.includes(actor) ? "right" : "left";
        if (!actor || ![...battle.left, ...battle.right].includes(actor)) return null;
        const foes = side === "left" ? battle.right : battle.left;
        const namedTarget = String(m?.target || "").trim();
        const targetName = namedTarget && foes.includes(namedTarget)
          ? namedTarget
          : (foes.find((n) => (battle.hp[n] ?? 0) > 0) || foes[0] || actor);
        // 境界档差硬闸（2026-12-31 用户令②）：模型给多少都先乘区再收上限——
        // crush 弱打强 ×0.22/上限 6，强打弱 ×2.2/上限 80；判不出体系不约束。
        // 战场适配：切磋 ×0.8（点到为止）、地牢 ×1.15（刀刀见血）、街头/擂台常态。
        // 功法效果不一定（第三批）：同一功法每一手浮动 0.75-1.30，超常/失手进战录。
        const rule = battleDamageRule(realmOf(actor, sheets), realmOf(targetName, sheets));
        const av = artVariance(String(m?.move || "") + actor, battle.rounds.length + 1);
        const damageRaw = Math.max(0, Math.min(35, Math.round(Number(m?.damage) || 0)));
        const damage = Math.min(
          rule.cap,
          Math.max(0, Math.round(damageRaw * rule.mul * venueDamageMul(battle.venue) * av.mul)),
        );
        if (rule.mul < 1 && damageRaw > 0) ailmentEventsOnHit.push(`${actor}对${targetName}这一手被境界压制（伤害 ${damageRaw}→${damage}）`);
        if (av.mood !== "平平无奇" && damage > 0) ailmentEventsOnHit.push(`${actor}使出「${String(m?.move || "招式").slice(0, 14)}」——${av.mood}`);
        // 本事/武器命中带 毒/蛊/瘴 → 目标挂 dot（①③：效果真实落地）
        const ail = damage > 0 ? ailmentFromMove(String(m?.text || ""), String(m?.move || ""), battle.maxHp[targetName] ?? 100) : null;
        if (ail) {
          battle.ailments = battle.ailments || {};
          (battle.ailments[targetName] = battle.ailments[targetName] || []).push(ail);
          ailmentEventsOnHit.push(`${targetName}中了「${ail.label}」，此后每轮气血 -${ail.perRound}`);
        }
        const validTiers = ["critical_success", "success", "partial", "fail", "critical_fail"];
        const tier = validTiers.includes(String(m?.tier))
          ? (m.tier as BattleMove["tier"])
          : damage >= 20 ? "critical_success" : damage >= 8 ? "success" : damage > 0 ? "partial" : "fail";
        return {
          actor,
          target: targetName,
          side,
          move: String(m?.move || "出手").slice(0, 40),
          moveType: ["skill", "item", "weapon", "other"].includes(m?.moveType) ? m.moveType : "other",
          text: String(m?.text || "").slice(0, 500),
          damage,
          tier,
          effect: typeof m?.effect === "string" ? m.effect.slice(0, 80) : undefined,
        };
      })
      .filter(Boolean) as BattleMove[];

    const declarations=new Map<string,string>();
    const newcomers: BattleNewcomer[] = (Array.isArray(parsed.newParticipants) ? parsed.newParticipants : [])
      .map((n: any): BattleNewcomer | null => {
        const name = String(n?.name || "").trim();
        if (!name || !looksLikePersonName(name)||!crowdNames.includes(name)||declarations.has(name)) return null;
        const line=typeof n?.declaration==="string"?n.declaration.trim().slice(0,80):"";
        if(!line||/[<>]/.test(line))return null;
        declarations.set(name,line);
        return { name, side: n?.side === "right" ? "right" : "left", reason: String(n?.reason || "").slice(0, 120) };
      })
      .filter((n: BattleNewcomer | null)=>n && !sheets?.[n.name]?.battleCaptive) as BattleNewcomer[];

    for (const n of newcomers) {
      if ([...battle.left, ...battle.right].includes(n.name)) continue;
      const side = n.side === "right" ? battle.right : battle.left;
      side.push(n.name);
      // 只取真实到场人的当前气血。
      const entry = battleEntryFor(n.name, sheets?.[n.name]);
      battle.hp[n.name] = startingHp(sheets[n.name],entry.maxHp);
      battle.maxHp[n.name] = entry.maxHp;
      if (entry.ailments.length) {
        battle.ailments = battle.ailments || {};
        battle.ailments[n.name] = entry.ailments;
      }
    }

    const hpPatch = parsed?.hp && typeof parsed.hp === "object" ? parsed.hp : {};
    for (const name of [...battle.left, ...battle.right]) {
      const max = battle.maxHp[name] ?? 100;
      // 只按实际落点扣血，模型整条血量不能越过境界压制。
      const incoming=moves.filter(m=>m.target===name).reduce((sum,m)=>sum+(m.damage||0),0);
      const before=battle.hp[name]??max;
      const healing=!incoming && typeof hpPatch[name]==="number"?Math.max(0,hpPatch[name]-before):0;
      const next=clampHp(before-incoming+healing,max);
      battle.hp[name]=battle.mode==="spar" && next<=0 ? 1 : next;
    }

    const round: BattleRound = {
      index: battle.rounds.length + 1,
      moves,
      narration: String(parsed.narration || "").slice(0, 2200),
      events: [
        ...newcomers.map(n=>n.name+"闯入场中：「"+declarations.get(n.name)+"」"),
        ...ailmentEvents,                 // 轮首：毒发/血流 tick
        ...(Array.isArray(parsed.events) ? parsed.events : []).map((e: any) => String(e).slice(0, 200)).filter(Boolean),
        ...ailmentEventsOnHit,            // 本招：境界压制/上毒
      ],
    };
    battle.rounds.push(round);

    const leftAlive = sideAlive(battle, "left");
    const rightAlive = sideAlive(battle, "right");
    if (!leftAlive || !rightAlive) {
      battle.status = "finished";
      battle.outcome = !rightAlive && !leftAlive ? "draw" : !rightAlive ? "left" : "right";
      battle.result = !rightAlive && !leftAlive
        ? "两败俱伤，双方同时倒下"
        : !rightAlive
          ? `${battle.left.join("、")}获胜`
          : `${battle.right.join("、")}获胜`;
    } else if (parsed.status === "finished") {
      battle.status = "finished";
      battle.result = String(parsed.result || "").slice(0, 160) || "战斗结束";
      // 模型只给一句结果，不能可靠解析胜方；没有系统优势证据时按言和处理，
      // 至少不会把“周恒险胜沈砚”机械判成左方获胜。
      battle.outcome = "draw";
    } else if (battle.mode === "spar" && round.index >= 6) {
      // 自动切磋不能无限烧 token，也不该把玩家拖进十几轮的重复缠斗。
      // 6 轮（含开场）后按当前优势收束；这不是生死判决，只是比试结果。
      const score = (side: BattleSide) => (side === "left" ? battle.left : battle.right)
        .reduce((sum, n) => sum + (battle.hp[n] ?? 0), 0);
      const leftScore = score("left");
      const rightScore = score("right");
      battle.status = "finished";
      battle.outcome = leftScore === rightScore ? "draw" : leftScore > rightScore ? "left" : "right";
      battle.result = leftScore === rightScore
        ? "双方点到为止，握手言和"
        : leftScore > rightScore
          ? `${battle.left.join("、")}略占上风，切磋到此为止`
          : `${battle.right.join("、")}略占上风，切磋到此为止`;
      battle.rounds[battle.rounds.length - 1].events = [
        ...(battle.rounds[battle.rounds.length - 1].events || []),
        "六轮切磋已过，双方收势停手",
      ];
    }
    // 战后调息（2026-12-31 用户令：修炼休息增加效果）——活着的人按境界与
    // 功法品级回一部分血，战录 events 记「调息恢复」；倒下的人不回。
    if (battle.status === "finished" && battle.mode === "spar") {
      applyPostBattleRecovery(battle, sheets, realmOf);
    }
  battle.updatedAt = Date.now();
  await saveBattle(sagaId, battle);
  await syncBattleNarrative(battle).catch(() => 0);
  if (battle.status !== "active") await settleBattleFacts(battle).catch(() => {});
  return NextResponse.json({ ok: true, battle, round });
  } catch (e) {
    console.error("[game/battle] 推演失败:", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "战斗推演失败" }, { status: 500 });
  }
}
