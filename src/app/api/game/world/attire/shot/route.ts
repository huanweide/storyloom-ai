/**
 * 画像 · 外化描述（v3.48.0）
 *
 *  GET  /api/game/world/attire/shot?sagaId=…&key=…   → 之前画好的那张图（PNG/JPEG/WEBP）
 *  POST /api/game/world/attire/shot   { sessionId, with }
 *     → 读此人此刻真实的衣着/姿态/束缚/痕迹 → 外化描述（从外面看过去什么样）
 *     → 以人物现存头像为参考图，交给图像编辑模型（Qwen/Qwen-Image-Edit-2509）画出「此刻的全身立绘」
 *     → 落盘 data/outfits/<sagaId>/<key>.<ext>，返回 { ok, look, key, url, cached }
 *
 * 铁律：同一身衣着（衣着指纹相同）只画一次，再次打开直接用缓存；换了衣裳才重画。
 *       没有头像 / 没有 Key / 生图失败 → 如实报错，不炸面板；外化描述照样能看。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { readFile, writeFile, mkdir, rename } from "fs/promises";
import path from "path";
import { loadCharacterAvatarRef } from "@/core/game/avatar-ref";
import { ATTIRE_POSE_LABEL, attireOfSheetGendered, genderOfSheet, normalizeAttire } from "@/core/game/attire";
import { OUTFIT_EDIT_MODEL, OUTFIT_SHOT_SIZE, composeOutfitEditPrompt, composeOutfitPoseEditPrompt, composeOutwardLook, normalizeExplicitLevel, normalizeOutfitStyle, OUTFIT_REAL_STYLE_HINT, outfitShotKey, poseRefFileName, type ExplicitLevel, type OutfitStyle } from "@/core/game/outfit-shot";
import { bailianImageEdit } from "@/core/llm/bailian-cli";
import { IMAGE_DEFAULTS, generateImageWithReference, sniffMime } from "@/core/llm/image-client";
import { parseExtensions } from "@/core/game/session-extensions";
import { normalizePromptOverrides, promptOverrideHash } from "@/core/game/prompt-studio";
import { stateWriter } from "@/core/game/state-write";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type AnyRec = Record<string, any>;

/** 把最新穿搭立绘自动写回角色卡（保留原始 avatarVersion，供角色卡「头像/全身」实时联动） */
async function persistLatestOutfitShot(sagaId: string, name: string, shot: { url: string; key: string; look: string }) {
  try {
    await stateWriter.updateSheets(sagaId, (ctx) => {
      const cur = ctx.sheets[name] as AnyRec | undefined;
      if (!cur) return {};
      return {
        sheets: {
          ...ctx.sheets,
          [name]: {
            ...cur,
            latestOutfitShot: { url: shot.url, key: shot.key, look: shot.look.slice(0, 260), at: Date.now() },
          },
        },
      };
    });
  } catch { /* 写回失败不影响出图返回 */ }
}

function outfitsDir(sagaId: string): string {
  return path.join(process.cwd(), "data", "outfits", sagaId);
}

const EXT_TYPE: Record<string, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };
const KEY_RE = /^[a-f0-9]{8,32}$/;
const SAGA_RE = /^[A-Za-z0-9_-]{6,64}$/;
/** 提示词/模型版本盐：提示词改了就换一套 key，旧图不会被当成新图 */
const SHOT_PROMPT_REV = "v6";

/** 头像版本 + 模型 + 提示词版本——头像换了，同一身衣裳也要重画 */
function shotSalt(sheet: AnyRec, overrideHash = "", style: OutfitStyle = "art"): string {
  return `${Number(sheet?.avatarVersion) || 0}|${OUTFIT_EDIT_MODEL}|${SHOT_PROMPT_REV}|style:${style}${overrideHash ? `|ov:${overrideHash}` : ""}`;
}

function shotUrl(sagaId: string, key: string): string {
  return `/api/game/world/attire/shot?sagaId=${encodeURIComponent(sagaId)}&key=${key}`;
}

/** 此刻这身衣裳对应的画像状态（不触发生图）：key、外化描述、缓存图在不在 */
async function currentShotState(sessionId: string, name: string, level: ExplicitLevel = "soft", style: OutfitStyle = "art") {
  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: { id: true, sagaId: true, extensions: true, saga: { select: { id: true, characterSheets: true } } },
  });
  if (!session?.saga) return null;
  const sagaId = session.saga.id;
  const sheets = ((session.saga.characterSheets || {}) as AnyRec);
  const sheet = sheets[name];
  if (!sheet) return null;
  const attire = attireOfSheetGendered(sheet);
  const gender = genderOfSheet(sheet);
  const look = composeOutwardLook({ name, gender, attire, level });
  const imageLook = composeOutwardLook({ name, gender, attire, forImage: true });
  // v3.51.0：玩家在「提示词工坊」改过画像提示词 → 缓存键换一套，旧图不复用
  const ovs = normalizePromptOverrides((parseExtensions(session.extensions) as any).promptOverrides);
  const key = outfitShotKey(name, attire, imageLook, shotSalt(sheet, promptOverrideHash(ovs, "outfit_edit"), style));
  let exists = false;
  for (const ext of ["png", "webp", "jpeg"]) {
    try {
      await readFile(path.join(outfitsDir(sagaId), `${key}.${ext}`));
      exists = true;
      break;
    } catch { /* 没画过 */ }
  }
  return { look, key, exists, url: shotUrl(sagaId, key) };
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sagaId = String(url.searchParams.get("sagaId") || "").trim();
    const key = String(url.searchParams.get("key") || "").trim();
    const sessionId = String(url.searchParams.get("sessionId") || "").trim();
    const withName = String(url.searchParams.get("with") || "").trim();
    // v3.48.1 · 画像状态查询（不传 key，传 sessionId + with）：刷新后能恢复画像，衣装一动就自动失效
    if (!key && sessionId && withName) {
      const st = await currentShotState(sessionId, withName, normalizeExplicitLevel(url.searchParams.get("level")), normalizeOutfitStyle(url.searchParams.get("style")));
      if (!st) return NextResponse.json({ ok: false, error: "找不到这个会话或人物" }, { status: 404 });
      return NextResponse.json({ ok: true, look: st.look, key: st.key, url: st.exists ? st.url : null, exists: st.exists });
    }
    if (!sagaId || !SAGA_RE.test(sagaId) || !KEY_RE.test(key)) return NextResponse.json({ ok: false, error: "缺少 sagaId 或 key" }, { status: 400 });
    const dir = outfitsDir(sagaId);
    for (const ext of ["png", "webp", "jpeg"]) {
      try {
        const buf = await readFile(path.join(dir, `${key}.${ext}`));
        return new Response(new Uint8Array(buf), {
          headers: { "Content-Type": EXT_TYPE[ext], "Cache-Control": "public, max-age=31536000, immutable" },
        });
      } catch { /* 下一个扩展名 */ }
    }
    return NextResponse.json({ ok: false, error: "还没画过这一张" }, { status: 404 });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "读图失败" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const sessionId = String(body?.sessionId || "").trim();
    const name = String(body?.with || body?.name || "").trim();
    if (!sessionId || !name) return NextResponse.json({ ok: false, error: "缺少 sessionId 或 with" }, { status: 400 });

    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { id: true, sagaId: true, extensions: true, saga: { select: { id: true, characterSheets: true } } },
    });
    if (!session?.saga) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const sagaId = session.saga.id;
    const sheets = ((session.saga.characterSheets || {}) as AnyRec);
    const sheet = sheets[name];
    if (!sheet) return NextResponse.json({ ok: false, error: `人物卡里没有「${name}」` }, { status: 404 });

    const attire = attireOfSheetGendered(sheet);
    const gender = genderOfSheet(sheet);
    const level = normalizeExplicitLevel(body?.level);
    const style = normalizeOutfitStyle(body?.style);
    const look = composeOutwardLook({ name, gender, attire, level });
    const imageLook = composeOutwardLook({ name, gender, attire, forImage: true });
    const ovs = normalizePromptOverrides((parseExtensions(session.extensions) as any).promptOverrides);
    const key = outfitShotKey(name, attire, imageLook, shotSalt(sheet, promptOverrideHash(ovs, "outfit_edit"), style));
    const url = shotUrl(sagaId, key);
    const dir = outfitsDir(sagaId);

    // ① 同一身衣裳已经画过 → 直接给缓存（外化描述照最新状态算）
    for (const ext of ["png", "webp", "jpeg"]) {
      try {
        await readFile(path.join(dir, `${key}.${ext}`));
        await persistLatestOutfitShot(sagaId, name, { url, key, look });
        return NextResponse.json({ ok: true, look, level, style, key, url, cached: true, model: OUTFIT_EDIT_MODEL });
      } catch { /* 没画过 */ }
    }

    // ② 参考图：此人现存头像（统一走 loadCharacterAvatarRef，支持普通角色与家室子嗣阶段回退）
    const avRef = await loadCharacterAvatarRef(sagaId, name, sheet);
    const ref: { bytes: Buffer; mime: string } | null = avRef ? { bytes: avRef.bytes, mime: avRef.mime } : null;
    const avatarPath = avRef?.filePath || "";
    if (!ref) {
      return NextResponse.json(
        { ok: false, error: `还没有「${name}」的头像——先在人物卡上给她设一张头像（导入或画一张），它就是你此刻衣着画像的参考图。`, look, key },
        { status: 400 },
      );
    }

    // ③ v3.52.0 · 多图通路（百炼 wan2.7-image）：非站姿时，把「头像 + 假人姿势参考」作为两张各自独立的参考图
    // 交给多图编辑模型（图一人物设定、图二只借姿势），不再拼成一张左右对照图。成功后直接落盘返回；
    // 失败（没装/没登录命令行、内容检查拦下、超时…）→ 落到下面的硅基流动单图通路，画像照出。
    const poseName = normalizeAttire(attire).pose || "stand";
    const poseFile = poseName !== "stand" ? poseRefFileName(poseName) : null;
    const posePath = poseFile ? path.join(process.cwd(), "data", "pose-ref", poseFile) : "";
    let poseNote = "";
    if (poseFile && avatarPath && posePath) {
      try {
        await readFile(posePath);
        const posePrompt = (style === "real" ? OUTFIT_REAL_STYLE_HINT + "\n" : "") + composeOutfitPoseEditPrompt({ name, gender, look: imageLook, poseLabel: ATTIRE_POSE_LABEL[poseName as keyof typeof ATTIRE_POSE_LABEL] || poseName });
        await mkdir(dir, { recursive: true });
        const viaBailian = await bailianImageEdit({ avatarPath, posePath, prompt: posePrompt, outDir: dir, outPrefix: key });
        if (viaBailian.ok && viaBailian.file) {
          const bytes = await readFile(viaBailian.file);
          const ext = bytes[0] === 0x89 && bytes[1] === 0x50 ? "png" : bytes[0] === 0xff && bytes[1] === 0xd8 ? "jpeg" : bytes.subarray(8, 12).toString("ascii") === "WEBP" ? "webp" : "png";
          const target = path.join(dir, `${key}.${ext}`);
          if (path.resolve(viaBailian.file) !== path.resolve(target)) await rename(viaBailian.file, target).catch(() => { /* 已是目标名 */ });
          await persistLatestOutfitShot(sagaId, name, { url, key, look });
          return NextResponse.json({ ok: true, look, level, style, key, url, cached: false, model: process.env.BAILIAN_IMAGE_MODEL || "wan2.7-image", provider: "bailian", pose: poseName, poseRef: true });
        }
        poseNote = viaBailian.error || "多图通路没出图";
      } catch { /* 姿势参考缺失或调用失败 → 落回单图 */ }
    }

    // ④ 生图配置（Key 留空跟随文本 Key）—— 硅基流动单图通路（只用头像）
    const settings = await prisma.appSettings.findUnique({ where: { id: "default" } });
    const apiKey = settings?.imageApiKey || settings?.llmApiKey || "";
    if (!apiKey) return NextResponse.json({ ok: false, error: "还没配置生图 API Key——设置里填一个（或直接用文本 Key）", look, key }, { status: 400 });

    // v3.52.0 试验结论（未启用）：SiliconFlow 的 image 参数只收单个字符串（传数组 400 "image should be a string"）；
    // 把「头像 + 假人姿势参考」拼成一张左右对照图喂给 Qwen-Image-Edit-2509，实测模型会把成图画成
    // 两张并排（参考图原样保留 + 另一张按姿势画的人），不是单幅立绘。姿势参考暂不接入生图，保留 data/pose-ref 素材。
    const prompt = (style === "real" ? OUTFIT_REAL_STYLE_HINT + "\n" : "") + composeOutfitEditPrompt({ name, gender, look: imageLook, overrideTemplate: ovs.outfit_edit });
    const result = await generateImageWithReference(
      { baseUrl: settings?.imageBaseUrl || IMAGE_DEFAULTS.baseUrl, apiKey, model: settings?.imageModel || "" },
      prompt,
      ref,
      OUTFIT_SHOT_SIZE,
    );
    if (!result.ok || !result.bytes) {
      return NextResponse.json({ ok: false, error: result.error || "画像生成失败", look, key }, { status: 502 });
    }
    const mime = result.mime || sniffMime(undefined, result.bytes);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `${key}.${mime}`), result.bytes);
    await persistLatestOutfitShot(sagaId, name, { url, key, look });
    return NextResponse.json({ ok: true, look, level, style, key, url, cached: false, model: OUTFIT_EDIT_MODEL });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "画像失败" }, { status: 500 });
  }
}
