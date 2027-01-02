import {resolvePersonalForm} from "@/core/game/battle-personal-technique";
import {signatureForms,type SignatureForm} from "@/core/game/battle-signature";
/**
 * /api/game/ultimate —— 必杀宣言：「由角色本人开口写」（2027-01-02）
 *
 * POST { sagaId, name, occasion?, regenerate?, newArt? }
 *   → { ok, line, art, drafted }
 *
 * 仅供当前扮演者写自己的宣言。对手的底牌留在服务器。
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { signaturePrompt, signatureArts, readSignature } from "@/core/game/battle-signature";
import { effectOf } from "@/core/game/study-loadout";
import { stateWriter } from "@/core/game/state-write";
import { completeText } from "@/core/llm/client";
import { declarationFor } from "@/core/game/battle-ultimate";
import {
  buildUltimateDraftPrompt,
  parseUltimateDraft,
  type UltimateOccasion,
} from "@/core/game/ultimate-persona";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const sagaId = String(body?.sagaId || "");
    const name = String(body?.name || "");
    const regenerate = !!body?.regenerate;
    const newArt = typeof body?.newArt === "string" && body.newArt.trim() ? body.newArt.trim() : undefined;
    const occasion: UltimateOccasion = ["初始", "初遇", "换招", "重写"].includes(body?.occasion)
      ? (body.occasion as UltimateOccasion)
      : newArt
        ? "换招"
        : "初始";
    if (!sagaId || !name) return NextResponse.json({ ok: false, error: "缺少 sagaId / name" }, { status: 400 });

    const saga = await prisma.gameSaga.findUnique({
      where: { id: sagaId },
      select: { id: true, characterSheets: true, playAsName: true },
    });
    if (!saga) return NextResponse.json({ ok: false, error: "找不到这个游戏本" }, { status: 404 });
    if (name !== (saga.playAsName || "主角")) {
      return NextResponse.json({ ok: false, error: "只能改写本人的宣言" }, { status: 403 });
    }
    const sheets = (saga.characterSheets as Record<string, any>) || {};
    const sheet = Object.hasOwn(sheets, name) ? sheets[name] : null;
    if (!sheet) return NextResponse.json({ ok: false, error: "未找到本人角色卡" }, { status: 404 });

    const prof = (sheet.ultimate && typeof sheet.ultimate === "object" ? sheet.ultimate : {}) as Record<string, any>;
    const prevLine = typeof prof.line === "string" ? prof.line : typeof sheet.ultimateLine === "string" ? sheet.ultimateLine : "";
    const prevArt = typeof prof.art === "string" ? prof.art : undefined;
    if (body?.createTechnique === true) {
      // 先核对本人、已学功法与旧版本。生成失败不改动原有招式。
      const art=newArt || prevArt;
      if(!art || !signatureArts(sheet).includes(art))return NextResponse.json({ok:false,error:"请先带上一门已学的攻击功法。"},{status:400});
      const old=JSON.stringify(prof);
      const inspiration=typeof body.inspiration==="string"?body.inspiration.trim().slice(0,100):"";
      const {system,prompt}=signaturePrompt(name,sheet,art,inspiration);
      let signature:ReturnType<typeof readSignature>;
      if(body.form!==undefined){
        if(typeof body.form!=="string"||!Object.hasOwn(signatureForms,body.form))return NextResponse.json({ok:false,error:"招意无效。"},{status:400});
        const form=body.form as SignatureForm;
        const prefix={透劲:"贯日",追影:"逐影",回澜:"回潮",摧锋:"崩岳"}[form];
        const base=resolvePersonalForm({art},sheet,name,undefined,"");
        signature=readSignature({...base,form,title:prefix+(art.replace(/[^\u3400-\u9fff]/g,"").slice(-4)||"破阵")},art);
      }else try {
        const game=await import("@/core/llm/game-client");
        const raw=await game.completeText(system,prompt,{temperature:0.85,json:true,maxTokens:420});
        signature=readSignature(JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g,"")),art);
      }catch{ signature=undefined; }
      if(!signature)return NextResponse.json({ok:false,error:"招式未成，旧招仍在。请重新领悟。"},{status:502});
      const made=signature;
      const saved=await stateWriter.updateSheets<boolean>(sagaId,({sheets:book})=>{
        const self=book[name];
        if(!self || JSON.stringify(self.ultimate||{})!==old || !signatureArts(self).includes(art))return {result:false};
        const now=new Date().toISOString();
        book[name]={...self,ultimateLine:made.line,updatedAt:now,ultimate:{art,line:made.line,force:effectOf(art,self).force,
          source:body.form?"chosen":"llm",signature:made,occasion,draftedAt:now}};
        return {sheets:book,result:true};
      });
      if(!saved.result)return NextResponse.json({ok:false,error:"本事已有变化，请重新选招。"},{status:409});
      return NextResponse.json({ok:true,art,signature:made,line:made.line,drafted:true,source:body.form?"chosen":"llm"});
    }
    if(newArt && newArt!==prevArt)return NextResponse.json({ok:false,error:"请从悟招中选择根基。"}, {status:400});
    // 已经由角色自己写过、又不是要换招/重写 → 不再烧模型，直接用
    if (prevLine && !regenerate && !newArt && (prof.source === "llm" || prof.source==="chosen")) {
      return NextResponse.json({ ok: true, line: prevLine, ...(prevArt ? { art: prevArt } : {}), drafted: true, cached: true });
    }

    let line = "";
    let source: "llm" | "pool" = "pool";
    try {
      const { system, prompt } = buildUltimateDraftPrompt({
        name,
        sheet,
        occasion,
        previous: prevLine || undefined,
        newArt,
      });
      const raw = await completeText(system, prompt, { temperature: 0.95, maxTokens: 96 });
      line = parseUltimateDraft(raw);
      if (line) source = "llm";
    } catch {
      line = "";
    }
    if (!line) {
      line = declarationFor(name, sheet, prevLine || undefined);
      source = "pool";
    }
    const art = newArt || prevArt;

    const wrote = await stateWriter.updateSheets<{ line: string }>(sagaId, ({ sheets: cur }) => {
      const s0 = cur[name];
      if (!s0 || JSON.stringify(s0.ultimate||{})!==JSON.stringify(prof)) throw Error("本事已有变化，请重新选招。");
      cur[name] = {
        ...s0,
        ultimateLine: line,
        ultimate: {
          ...(s0.ultimate && typeof s0.ultimate === "object" ? s0.ultimate : {}),
          ...(art ? { art } : {}),
          ...(prevArt!==art?{signature:undefined}:prof.signature?{signature:{...prof.signature,line}}:{}),
          line,
          source,
          occasion,
          draftedAt: new Date().toISOString(),
        },
        updatedAt: new Date().toISOString(),
      };
      return { sheets: cur, result: { line } };
    });
    return NextResponse.json({ ok: true, line: wrote.result.line || line, ...(art ? { art } : {}), drafted: source === "llm", source });
  } catch (err) {
    const msg = err instanceof Error && err.message==="本事已有变化，请重新选招。" ? err.message : "未能定下必杀";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
