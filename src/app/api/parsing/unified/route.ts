/**
 * POST /api/parsing/unified —— 大一统解析入口（规则层，零 LLM）
 *
 * 同人页左侧边打字边调它；导入/小说模式也认它产出的 ParsedBundle。
 * 只用本地规则，按原章序分散抽取最多 20 万字符；LLM 深精修走
 * /api/import/refine，是显式动作，不随打字触发。
 */
import { NextResponse } from "next/server";
import { sharedParse } from "@/core/dissect/shared";

export const maxDuration = 30;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    text?: string;
    /** 开局节点文本：用来判「这个人此刻是否在场」，缺省不按地点过滤 */
    openingText?: string;
    includeAdopted?: boolean;
  };
  const text = String(body.text ?? "").trim();
  if (text.length < 12) {
    return NextResponse.json({ error: "文本太短——至少贴一段设定或正文" }, { status: 400 });
  }
  if (text.length > 8_000_000) return NextResponse.json({error:"粘贴超过 800 万字符，请使用文件导入"}, {status:413});
  const bundle = await sharedParse(text, { openingText: String(body.openingText ?? "") });
  return NextResponse.json({ ok: true, bundle });
}
