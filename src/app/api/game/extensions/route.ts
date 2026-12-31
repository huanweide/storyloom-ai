/**
 * /api/game/extensions —— 玩家自由意志三件套（R9）
 *
 * GET  ?sessionId=            → { extensions: { causality, declaredFacts, goals } }
 * POST { sessionId, op, ... } → 增删改后返回最新 extensions
 *
 * op 取值：
 *   addFact     { text }        声明一条世界事实（走 declare-fact 校验）
 *   removeFact  { id }          撤销一条声明
 *   addGoal     { text }        新增自由目标
 *   removeGoal  { id }          删除目标
 *   toggleGoal  { id, done? }   切换/设定完成
 *
 * 为什么事实与目标走独立接口而不是塞进回合：
 *   它们不是「行动」，不该消耗一次模型调用，也不该推进回合。
 *   玩家写一条设定就该立刻生效——这条边界在这里划死。
 *   真正让 AI 采纳是在**下一回合**组装提示词时注入（见 game-engine.loadGameContext）。
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { addDeclaredFact, removeDeclaredFact } from "@/core/game/declare-fact";
import { addGoal, removeGoal, toggleGoalDone } from "@/core/game/goals";
import { stateWriter, StateWriteError } from "@/core/game/state-write";
import { parseExtensions, type GameExtensions } from "@/core/game/session-extensions";
import { normalizeGameStyle } from "@/core/game/style-channels";
import { classifyError } from "@/lib/api-error";

async function loadSession(sessionId: string) {
  return prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: { id: true, status: true, currentRound: true, extensions: true },
  });
}

function publicExtensions(ext:ReturnType<typeof parseExtensions>){
  const view={...ext};
  delete view.fieldStories;
  delete view.tidings;
  delete view.caravan;
  // 货架、订单和收据另走到店核验，通用存档接口不带内部账册。
  delete view.workshops;
  delete view.tradeReceipts;
  if(view.worldIntel)view.worldIntel=view.worldIntel.filter(row=>!row.thread);
  return view;
}

export async function GET(req: NextRequest) {
  try {
    const sessionId = req.nextUrl.searchParams.get("sessionId");
    if (!sessionId) {
      return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    }
    const session = await loadSession(sessionId);
    if (!session) {
      return NextResponse.json({ ok: false, error: "游戏会话不存在" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, extensions: publicExtensions(parseExtensions(session.extensions)) });
  } catch (err) {
    const { error, status } = classifyError(err);
    return NextResponse.json({ ok: false, error }, { status });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const sessionId = body?.sessionId as string | undefined;
    const op = body?.op as string | undefined;
    if (!sessionId || !op) {
      return NextResponse.json({ ok: false, error: "缺少 sessionId / op" }, { status: 400 });
    }
    const saved = await stateWriter.updateSession<string | undefined>(sessionId, ctx => {
      if (ctx.status !== "active") {
        throw new StateWriteError("本章已收束，这一局的设置改不了了。回游戏本开下一章后可正常修改。", 409);
      }
      const ext = ctx.ext as GameExtensions;
      const round = ctx.round;
      // 只收集本次真的改了的键（declaredFacts / goals），不构造整份 next——
      // 整份 {...ext, ...} 写回会把这期间别人写进 extensions 的东西吞掉。
      let patch: Partial<typeof ext> = {};
      let error: string | undefined;

      switch (op) {
        case "setVoicePrompt": {
          // 玩家自定义的说话方式/叙事语气提示词；空串＝清掉、回落默认。
          // 空串也要传（mergeExtensions 会覆盖成 ""，serialize 阶段丢掉＝清回落默认）
          patch = { voicePrompt: String(body?.text ?? "").trim().slice(0, 1200) };
          break;
        }
        case "setGameStyle": {
          /**
           * 攻防文风（2026-12-11）。整份覆盖，不按键合并——
           * 玩家在面板里可能同时清掉「攻」又改了「防」，按键合并会留下他明确删掉的那段。
           * normalizeGameStyle 负责白名单 + 单段 300 字 + 总量 1200 字，空对象即清空。
           */
          const cfg = normalizeGameStyle(body?.style);
          patch = { gameStyle: cfg as Record<string, string> };
          break;
        }
        case "addFact": {
          const res = addDeclaredFact(ext.declaredFacts, String(body?.text ?? ""), round);
          patch = { declaredFacts: res.facts };
          error = res.error;
          break;
        }
        case "removeFact": {
          const id = String(body?.id ?? "");
          if (!id) error = "缺少 id";
          else patch = { declaredFacts: removeDeclaredFact(ext.declaredFacts, id) };
          break;
        }
        case "addGoal": {
          const res = addGoal(ext.goals, String(body?.text ?? ""), round);
          patch = { goals: res.goals };
          error = res.error;
          break;
        }
        case "removeGoal": {
          const id = String(body?.id ?? "");
          if (!id) error = "缺少 id";
          else patch = { goals: removeGoal(ext.goals, id) };
          break;
        }
        case "toggleGoal": {
          const id = String(body?.id ?? "");
          if (!id) error = "缺少 id";
          else {
            const done = typeof body?.done === "boolean" ? body.done : undefined;
            patch = { goals: toggleGoalDone(ext.goals, id, done) };
          }
          break;
        }
        default:
          error = `未知操作：${op}`;
      }

      return error ? {result:error} : {patch};
    });
    const extensions = publicExtensions(saved.ext as GameExtensions);
    if (saved.result) {
      return NextResponse.json({ok:false, error:saved.result, extensions}, {status:400});
    }
    return NextResponse.json({ok:true, extensions});
  } catch (err) {
    if (err instanceof StateWriteError) {
      return NextResponse.json({ok:false,error:err.message}, {status:err.status});
    }
    const { error, status } = classifyError(err);
    return NextResponse.json({ ok: false, error }, { status });
  }
}
