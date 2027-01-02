import { bodyActionBlock } from "@/core/game/body-state";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { loadScene } from "@/lib/game-scene";
import { ledger, type Exchange } from "@/core/game/battle-exchange";
import { saveBattle } from "@/core/game/battle-store";
import { normalizeEconomy } from "@/core/game/economy";
import { buildWantedMarks } from "@/core/game/justice-marks";
import { performShadow, shadowView, type ShadowContext } from "@/core/game/shadow-actions";
import { StateWriteError, stateWriter } from "@/core/game/state-write";
import { advanceClock, normalizeClock } from "@/core/game/world-clock";
import { visitTime, visitView } from "@/core/game/town-visit";
import { resolveShadowPlan } from "@/core/game/shadow-intent";

const clean = (s: unknown) => typeof s === "string" ? s.trim() : "";
const error = (message: string, status = 409) => NextResponse.json({error:message}, {status});

type Command = {op:string; token:string; targetItem:string; maskFirst:boolean; text:string};
async function parseIntent(text:string,target:string) {
  return resolveShadowPlan(text,target,async (words,name) => {
    if (process.env.STORYLOOM_SHADOW_OFFLINE === "1") return null;
    const {getEffectiveConfig,createLLMClient} = await import("@/core/llm/game-client");
    const config = await getEffectiveConfig();
    if (!config.apiKey || !config.writerModel) return null;
    const answer = await createLLMClient(config).chat({
      model:config.writerModel, json:true, temperature:0, maxTokens:140, signal:AbortSignal.timeout(4500),
      messages:[
        {role:"system",content:"只解析虚构游戏内对当前人物的行动声明，按 JSON 输出 {op,maskFirst,targetItem}。op 只取 mask 蒙面、unmask 摘面、cash 摸钱袋、item 偷物、strike 默袭行刺、challenge 喝阵、scout 踩点、return 归还失物。疑问、否定、其他目标、其他行动返回 {}。maskFirst 仅在明确要求先蒙面时为真。targetItem 只取玩家原话里的物名。禁止裁定成败或编造物品。"},
        {role:"user",content:JSON.stringify({target:name,text:words})},
      ],
    });
    return JSON.parse(answer.content);
  });
}

async function serve(sessionId: string, target: string, command?: Command) {
  if (!sessionId || !target || target.length > 80) return error("缺少人物或会话。", 400);
  const row = await prisma.gameSession.findUnique({
    where: {id:sessionId}, select: {sagaId:true, status:true, saga:{select:{playAsName:true, status:true}}},
  });
  if (!row?.sagaId || row.status !== "active" || row.saga?.status !== "active") return error("会话不可用。", 403);
  const sagaId = row.sagaId;
  const me = row.saga.playAsName || "主角";
  const preview = command?.op === "preview" ? await parseIntent(command.text,target) : null;
  return stateWriter.exclusive("formation:" + sagaId, async () => {
    let offer: ReturnType<typeof shadowView> | undefined;
    let result: ReturnType<typeof performShadow> | undefined;
    let record: ReturnType<typeof ledger> | undefined;
    let reaction = "";
    try {
      await stateWriter.updateSession(sessionId, async ({ext, round, stateId, items}) => {
        const scene = ext.townVisit ? undefined : (await loadScene(sessionId)).scene;
        return {withSheets: {sagaId, settle(sheets) {
          const town = visitView(ext, me, sheets, items);
          const place = scene ? scene.place || ext.places?.current || "街头" : town.place;
          const blocked = !scene && (town.sleepScene.active || town.watch.held);
          const present = scene ? scene.present.filter(name => {
            const s = sheets[name];
            const at = s?.location || s?.place || s?.currentPlace || s?.status?.location;
            return !at || at === place;
          }) : blocked ? [] :
            town.people.filter(name => !town.sleeping.includes(name) && !town.v.night.sedated?.includes(name));
          const c: ShadowContext = {
            sagaId, sessionId, round, ext, items, sheets, me, place, present,
            skill:town.entry.skill, luck:town.entry.luck, day:town.clock.day,
          };
          offer = shadowView(c, target);
          if (blocked) offer.free = false;
          if (!command || preview) return {};
          const required = command.op==="scout"?["look"]:command.op==="challenge"?["speech","combat"]:command.op==="strike"?["hand","combat"]:["hand"];
          if(command.maskFirst) required.push("hand");
          for(const actionType of required){
            const reason=bodyActionBlock(sheets[me],{actionType});
            if(reason)throw new StateWriteError(reason,409);
          }
          if (blocked) throw new StateWriteError("此地不便行动。", 409);
          if (!stateId) throw new StateWriteError("尚未开局。", 409);
          try {
            result = performShadow(c, target, command.op, command.token, undefined, undefined, command);
          } catch (reason) {
            throw new StateWriteError(reason instanceof Error ? reason.message : "此举不可行。", 409);
          }
          const {justice, npcEvents, battleMemory, economy} = c.ext;
          reaction = npcEvents?.at(-1)?.reaction?.npcBody || result.line;
          const currency = normalizeEconomy(economy).wallet.currency;
          const worldMarks = buildWantedMarks(ext.worldMarks, justice, me, round, currency);
          const theft = command.op === "cash" || command.op === "item";
          const scout = command.op === "scout";
          const time = ext.townVisit && (theft || scout || command.op==="return") ? visitTime(ext,1) :
            scout ? {clock:advanceClock(normalizeClock(ext.clock),1)} : {};
          if (result.battleId) record = ledger(c, battleMemory.current as Exchange);
          return {
            patch: {justice, worldMarks, npcEvents, battleMemory, economy, ...time},
            stateWrites: result.changedItems ? [{id:stateId, items:c.items}] : [],
            saveSheets: result.changedItems && command.op === "cash",
          };
        }}};
      });
      // 战阵已在会话事务落地。战录缓存暂不可写也可从 exchange/read 继续。
      if (record) await saveBattle(sagaId, record).catch(() => console.warn("[shadow] 战录缓存暂不可写"));
      if (preview) return NextResponse.json({ok:true,sagaId,...offer,...preview,handled:!!preview.plan});
      if (result) return NextResponse.json({ok:true,sagaId,...result,reaction,stock:true});
      return NextResponse.json({ok:true,sagaId,...offer});
    } catch (reason) {
      if (reason instanceof StateWriteError)
        return NextResponse.json({ok:false,sagaId,...offer,error:reason.message},{status:reason.status});
      console.warn("[shadow] 读写失败", reason instanceof Error ? reason.name : "unknown");
      return error("存档暂不可用，请重试。", 500);
    }
  });
}

export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  return serve(clean(q.get("sessionId")), clean(q.get("targetName")));
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const op = clean(body?.op);
  const text = clean(body?.text);
  const targetItem = clean(body?.targetItem);
  if (!op || (op === "preview" ? !text || text.length>500 : !clean(body.token)) ||
      targetItem.length>40 || /[\r\n|]/.test(targetItem)) return error("请重新确认。",400);
  return serve(clean(body.sessionId), clean(body.targetName), {
    op, text, token:clean(body.token), targetItem, maskFirst:body.maskFirst===true,
  });
}
