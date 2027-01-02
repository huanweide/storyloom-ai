/**
 * POST /api/game/action
 * 处理一个游戏回合——SSE 流式响应
 *
 * SSE 事件类型：
 * - token: 流式文本块
 * - game_done: 回合完成（含 narrative/options/entities/items/progress）
 * - error: 错误
 */

import { NextResponse } from "next/server";
import { studyWords, reverseWords } from "@/core/game/study-catalog";
import { processGameTurn } from "@/core/game/game-engine";
import type { GameActionType } from "@/core/game/types";
import {prisma} from "@/lib/prisma";
import {visitView} from "@/core/game/town-visit";
import {parseExtensions} from "@/core/game/session-extensions";
import { verifyIntent, weighIntent } from "@/core/game/jev";
import { toSnapshot } from "@/core/game/scene";
import { blockedByState } from "@/core/game/body-state";
import { loadScene } from "@/lib/game-scene";
import { normalizeTurnInput } from "@/core/game/turn-intent";
import { sseError } from "@/lib/sse-error";
import { askingDirections, knownDestinations, permitsTravel, spokenTravel } from "@/core/game/travel-knowledge";
import { normalizeTownTravelRequest } from "@/core/game/town-travel";

export async function POST(req: Request) {
  const body = await req.json();
  const { sessionId, selectedOption, targetItem, target, preRolled, skipRoll, scene, inspectChannel } = body;
  if([body.actionText,body.declareText,target,targetItem].some(x=>x!=null && typeof x!=="string"))
    return NextResponse.json({error:"行动文字格式不符"},{status:400});
  const {actionType,actionText}=normalizeTurnInput({sessionId,actionType:body.actionType||"custom",
    actionText:body.actionText||"",declareText:body.declareText});
  // 世界层：玩家对自己背包 / 脚步的确定性操作。服务端只认白名单，别让前端塞任意 op 进来。
  const rawOp = body.worldOp;
  const worldOp = rawOp && (rawOp.kind === "use" || rawOp.kind === "discard") &&
    typeof rawOp.item === "string" && rawOp.item.trim()
    ? {
        kind: rawOp.kind as "use" | "discard",
        item: rawOp.item.trim().slice(0, 40),
        ...(typeof rawOp.owner === "string" ? { owner: rawOp.owner.slice(0, 40) } : {}),
      }
    : undefined;
  const travelTo = typeof body.travelTo === "string" ? body.travelTo.trim() : undefined;
  if (body.travelTo != null && (!travelTo || travelTo.length > 40)) {
    return NextResponse.json({ error: "地点无效" }, { status: 400 });
  }
  const townTravel = normalizeTownTravelRequest(body.townTravel);
  const scenePlace = typeof body.scenePlace === "string" ? body.scenePlace.trim().slice(0, 40) : undefined;
  const interactionBias = body.interactionBias === "talk" ? "talk" as const : undefined;
  const costPeriods = Number.isFinite(Number(body.costPeriods))
    ? Math.max(0, Math.min(8, Math.trunc(Number(body.costPeriods))))
    : undefined;

  if (!sessionId) {
    return NextResponse.json({ error: "缺少 sessionId" }, { status: 400 });
  }

  // ── JEV · Verify（规则层）：世界不允许的事，在这里就回绝，不写进正文 ──
  // 处境以服务端为准（loadScene），前端传来的 scene 只当兜底提示——
  // 否则前端一句假数据就能绕过所有限制，而且两边口径必然漂。
  // 判据：人不在 / 物没有 / 路不通 → 界面直说；角色可能失败 → 放过，交给叙事演成败。
  // 拿不准一律放过（拦错比放过多更伤自由感）。
  const loaded = await loadScene(sessionId,{includePlayerBody:true});
  const reason = loaded.playerBody && blockedByState(loaded.playerBody,{
    actionType,actionText:actionType==="pass" ? "空过" : actionText,
    travelTo,townTravel,worldOp,inspectChannel,interactionBias,
  });
  if(reason) return NextResponse.json({ok:false,code:"body_blocked",error:reason,reason,alternatives:["等待"]},{status:409});
  // reachable 与世界书地名都不能作为通行凭据。空过、声明和城镇返程同样要检查。
  const travelText = typeof actionText === "string" ? actionText : "";
  if (travelTo || townTravel || /去|往|到|回|赶|进|赴|返|动身|启程/.test(travelText)) {
    const row = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { extensions: true, saga: { select: { playAsName: true, sourceSnapshot: true } } },
    });
    if (!row) return NextResponse.json({ error: "找不到存档" }, { status: 404 });
    const ext = parseExtensions(row.extensions);
    const known = knownDestinations(ext, row.saga?.playAsName || "主角", row.saga?.sourceSnapshot);
    const spoken = travelTo || townTravel ? "" : spokenTravel(travelText, known, loaded.knownPlaces, ext.places?.current);
    if (!permitsTravel(known, travelTo, townTravel) || (spoken && !known.has(spoken))) {
      return NextResponse.json({ ok: false, code: "unreachable", error: "无此去路，须先打听", reason: "无此去路，须先打听" }, { status: 403 });
    }
    loaded.knownPlaces = [...known.keys()];
  }
  const authoritative = loaded.scene.basis !== "none" || loaded.scene.items.length > 0;
  const sceneSnap = authoritative
    ? toSnapshot(loaded.scene)
    : {
        presentNames: Array.isArray(scene?.presentNames) ? scene.presentNames : undefined,
        items: Array.isArray(scene?.items) ? scene.items : undefined,
        reachable: Array.isArray(scene?.reachable) ? scene.reachable : undefined,
      };
  if(body.townScene===true&&scenePlace){
    const current=await prisma.gameSession.findUnique({where:{id:sessionId},select:{extensions:true,states:{take:1,orderBy:{round:"desc"},select:{items:true}},saga:{select:{playAsName:true,characterSheets:true}}}});
    if(!current?.saga)return NextResponse.json({error:"找不到存档"},{status:404});
    const worn=current.states[0]?.items;
    const local=visitView(parseExtensions(current.extensions),current.saga.playAsName||"主角",(current.saga.characterSheets||{}) as Record<string,any>,Array.isArray(worn)?worn:[]);
    if(local.place!==scenePlace)return NextResponse.json({error:"地点已改变，请回到当前房间再推演"},{status:409});
    sceneSnap.presentNames=local.people;
    loaded.scene.place=local.place;
    loaded.scene.time=local.time;
  }
  const isPass = actionType === "pass";
  const intentText = isPass ? "" : actionText;
  /**
   * 诊断一行（2026-11-28）。
   *
   * 「正文包括括号就发不出去」那次排查花了一整轮：库里 14 轮没有一条带括号的行动，
   * 但日志里只有三次 AbortError，看不出是输入侧还是模型侧。
   * 从此进这行：长度 + 是否含括号，足以区分「只发了个标点」和「模型没写出来」。
   * 不记全文——玩家写什么是私事，这两个数够定位了。
   */
  console.log("[action]", JSON.stringify({
    type: actionType || "custom",
    len: String(intentText).length,
    paren: /[（(]/.test(String(intentText)),
  }));
  // 空过：玩家没有输入任何行动，不需要走可行性校验/轻判定
  const studyRequest = (studyWords.test(intentText) || reverseWords.test(intentText)) &&
    !/刺杀|杀死|杀掉|强迫|劫持|抢劫|攻击|偷取|闯入/.test(intentText);
  if (!isPass && !townTravel && !studyRequest) {
    const verdict = verifyIntent(
      { actionType: (actionType || "custom") as string, actionText: intentText, target, targetItem },
      sceneSnap,
      // 已知地名与显式 travelTo 一起传：只按"此刻附近"判可达会把「去虞城」或地图新节点锁死
      { mode: loaded.mode, knownPlaces: loaded.knownPlaces, travelTo }
    );
    if (!verdict.ok && !(verdict.code === "unreachable" && askingDirections(travelText))) {
      return NextResponse.json({ ...verdict, ok: false }, { status: 409 });
    }

    // 不再按字数、动作关键词和模型置信度把一部分提议提前裁掉。
    // 现场、道具、身体与地图的硬约束仍生效，动作是否发生由回合推演。
  }

  // ── JEV · 分流：轻回合（看一眼/挪一步）只写一两句，别把节奏拖成写小说 ──
  const light =
    isPass || Boolean(townTravel)
      ? false
      : weighIntent({ actionType: (actionType || "custom") as string, actionText: actionText || "" }) === "light";

  // 创建 SSE 流
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const write = (data: any) => {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(data)}\n\n`)
        );
      };

      try {
        const gen = processGameTurn(
          {
            sessionId,
            actionType: (actionType || "custom") as GameActionType,
            actionText: isPass ? "（空过）" : (actionText || "自定义行动"),
            selectedOption,
            targetItem,
            target,
            preRolled,
            skipRoll,
            light,
            inspectChannel,
            worldOp,
            travelTo,
            costPeriods,
            townTravel,
            ...(scenePlace ? { scenePlace } : {}),
            ...(scenePlace && body.townScene===true?{townScene:true}:{}),
            ...(interactionBias ? { interactionBias } : {}),
          },
          req.signal
        );

        for await (const event of gen) {
          write(event);
          if (event.type === "error") break;
        }
      } catch (err: unknown) {
        // 收敛为可读错误，避免泄露原始 err.message（与 write/continue/refine 三路由一致）；
        // 直接发送 sseError 返回的 { type:"error", content, code, hint } 事件，
        // 不再用裸 error 字段（FIX-10：统一 SSE 契约）。
        write(sseError(err));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
