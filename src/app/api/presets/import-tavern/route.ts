import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-error";
import { mapSillyTavernPreset } from "@/core/tavern/st-preset";

/**
 * POST /api/presets/import-tavern —— 导入 SillyTavern Chat Completion 预设（确定性映射，不调 LLM）
 * body: { json? | presetJson? | text? | base64?, title?, preview?: true, createRegex?: boolean }
 *   - preview=true 只返回映射结果不写库
 *   - 默认写库：生成一个 type="api_config" 的 Preset；若有可用正则规则，再生成一个 type="regex" 的 Preset
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as any;
    let input: unknown = body?.json ?? body?.presetJson;
    if (input === undefined && typeof body?.text === "string" && body.text.trim()) {
      input = JSON.parse(body.text);
    }
    if (input === undefined && typeof body?.base64 === "string" && body.base64.trim()) {
      const text = Buffer.from(body.base64, "base64").toString("utf8");
      input = JSON.parse(text);
    }
    if (input === undefined || input === null) {
      return NextResponse.json({ error: "缺少预设内容（json / presetJson / text / base64）" }, { status: 400 });
    }

    const mapping = mapSillyTavernPreset(input, { title: typeof body?.title === "string" ? body.title : undefined });
    const enabledPrompts = ((mapping.content._tavern as any)?.prompts || []).filter((p: any) => p.enabled).length;
    const summary = {
      title: mapping.title,
      description: mapping.description,
      tags: mapping.tags,
      content: mapping.content,
      regexRules: mapping.regexRules,
      warnings: mapping.warnings,
    };

    if (body?.preview === true) {
      return NextResponse.json({ ok: true, preview: true, ...summary });
    }

    // 同名本地预设自动加后缀，避免撞名（不覆盖已有预设）
    const baseTitle = mapping.title;
    let title = baseTitle;
    for (let i = 2; i <= 50; i++) {
      const exists = await prisma.preset.findFirst({ where: { type: "api_config", title, isBuiltin: false } });
      if (!exists) break;
      title = `${baseTitle}（酒馆 ${i}）`;
    }

    const preset = await prisma.preset.create({
      data: {
        type: "api_config",
        title,
        description: mapping.description,
        content: mapping.content as any,
        author: "导入",
        tags: mapping.tags as any,
        isPublic: true,
        isBuiltin: false,
      },
    });

    let regexPreset: any = null;
    if (mapping.regexRules.length > 0 && body?.createRegex !== false) {
      const regexTitle = `${title}·正则`;
      regexPreset = await prisma.preset.create({
        data: {
          type: "regex",
          title: regexTitle,
          description: `随酒馆预设「${title}」导入的 ${mapping.regexRules.length} 条正则规则。套用后进入项目文本后处理规则。`,
          content: { rules: mapping.regexRules } as any,
          author: "导入",
          tags: ["酒馆预设", "正则"] as any,
          isPublic: true,
          isBuiltin: false,
        },
      });
    }

    return NextResponse.json({
      ok: true,
      preset: { id: preset.id, type: preset.type, title: preset.title },
      regexPreset: regexPreset ? { id: regexPreset.id, type: regexPreset.type, title: regexPreset.title } : null,
      prompts: ((mapping.content._tavern as any)?.prompts || []).length,
      enabledPrompts,
      regexRules: mapping.regexRules.length,
      warnings: mapping.warnings,
    });
  } catch (e) {
    return jsonError(e);
  }
}
