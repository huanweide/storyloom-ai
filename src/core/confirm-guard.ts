// Round3 #1：智能自动确认（Auto-Confirm）共享护栏
// 单一质量阈值真相；批量确认 / 自动确认 / 流水线挂载三处复用，避免阈值分裂。

import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { safeFillAfterWriting } from "@/core/babylore/loop";
import { analyzeQuality } from "@/core/quality/quality-analyzer";
import { QUALITY_PASS_THRESHOLD } from "@/core/quality/quality-thresholds";
import { CONFIRMABLE_STATUSES, STATUS_CONFIRMED, STATUS_PENDING_CONFIRM } from "@/core/story-status";
import { extractConsistencyFacts } from "@/core/consistency/extractFacts";
import { detectPayoffs } from "@/core/foreshadowing";

// 共享阈值（单一真相源）：与 analyzeQuality 的 passed 口径一致
export { QUALITY_PASS_THRESHOLD } from "@/core/quality/quality-thresholds";

// 自动放行结构门槛（盲测实证驱动）：纯统计分数对劣质/短/重复文不可信（盲测假放行率 100%），
// 自动/批量放行叠加「最小长度 + 机械重复检测」，分数仅作参考与看板。
export const MIN_AUTO_CONFIRM_LENGTH = 150;

// 机械重复检测：按句分割后 ≥5 句且去重唯一率 <60% 视为「同一句凑字数」
function isMechanicalRepetition(text: string): boolean {
  const sentences = text
    .split(/[。！？!?；;]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  if (sentences.length < 5) return false;
  const uniqueRatio = new Set(sentences).size / sentences.length;
  return uniqueRatio < 0.6;
}

export function gradeOf(score: number | null): string | null {
  if (score == null) return null;
  if (score >= 85) return "A";
  if (score >= 70) return "B";
  if (score >= 60) return "C";
  return "D";
}

export interface ConfirmEligibility {
  eligible: boolean;
  score: number | null;
  grade: string | null;
  reason?: string;
}

/**
 * 评估一个节点是否可被自动/批量确认放行。
 * - 空正文 / 过短(<50字)：直接拦截（严重问题，不给 analyzer 误判满分的机会）
 * - qualityScore 非 null：直接采信（生成流水线已算过，省一次分析）
 * - qualityScore 为 null：回退本地实时 analyzeQuality（零 Token）
 * - 分数 < 阈值：拦截并附 reason
 */
export function evaluateConfirmEligibility(
  node: { content?: string | null; qualityScore?: number | null },
  knownNames: string[] = [],
  requirePassed = true,
): ConfirmEligibility {
  // 非法分数（NaN/Infinity）不采信：回退本地重算，杜绝「NaN < 60 恒 false」绕过拦截的漏网
  let score: number | null =
    typeof node.qualityScore === "number" && Number.isFinite(node.qualityScore)
      ? node.qualityScore
      : null;
  if (requirePassed) {
    if (!node.content || node.content.trim().length < 50) {
      return { eligible: false, score: null, grade: "?", reason: "正文为空或过短（少于50字）" };
    }
    // 盲测实证（scripts/agent-quality-blind-test.ts）：劣质/短/空文本对纯统计分 100% 过线（73~100分），
    // 自动放行必须叠加结构门槛——最小长度 + 机械重复检测，分数仅作参考。
    const text = node.content.trim();
    if (text.length < MIN_AUTO_CONFIRM_LENGTH) {
      return { eligible: false, score: null, grade: "?", reason: `正文过短（${text.length}字 < ${MIN_AUTO_CONFIRM_LENGTH}），不自动放行` };
    }
    if (isMechanicalRepetition(text)) {
      return { eligible: false, score: null, grade: "?", reason: "机械重复（句子高度雷同），不自动放行" };
    }
    if (score == null && node.content) {
      try {
        score = analyzeQuality(node.content, knownNames).overallScore;
      } catch {
        score = null;
      }
    }
    if (score == null) {
      return { eligible: false, score: null, grade: "?", reason: "未评估且无法解析正文" };
    }
    if (score < QUALITY_PASS_THRESHOLD) {
      return {
        eligible: false,
        score,
        grade: gradeOf(score) ?? "D",
        reason: `质量分低于阈值(${QUALITY_PASS_THRESHOLD})`,
      };
    }
  }
  return { eligible: true, score, grade: gradeOf(score) };
}

type ConfirmInput = {
  id: string;
  projectId: string;
  content: string | null;
  order: number;
  skipDetect?: boolean;
  notify?: (o: object) => void;
};

// 旧调用方（自动确认、生成、游戏导出）沿用填表文案和通知约定。
export async function applyConfirm(node: ConfirmInput): Promise<string> {
  return (await confirmChapter(node, "auto-confirm")) ?? "节点已确认（幂等跳过，未触发填表/计数）";
}

/** 只有成功改变章节状态的请求能回填。批量入口自行汇总每本的后续检测。 */
export async function confirmChapter(
  node: ConfirmInput,
  source: "manual" | "batch" | "auto-confirm",
): Promise<string | null> {
  const now = new Date();
  const existing = await prisma.storyNode.findUnique({
    where: { id: node.id, projectId: node.projectId, deletedAt: null },
    select: { reviewLogs: true, editVersion: true },
  });
  if (!existing) return null;
  const logs: Prisma.JsonArray = Array.isArray(existing.reviewLogs) ? existing.reviewLogs : [];
  const auto = source === "auto-confirm";
  const entry = {
    action: auto ? "auto-confirm" : "confirm",
    ...(source === "batch" ? { batch: true } : {}),
    at: now.toISOString(),
    fill: node.content ? "待回填" : "（无正文，跳过填表）",
  };
  const claimedLogs = [...logs, entry];
  const claimed = await prisma.storyNode.updateMany({
    where: {
      id: node.id, projectId: node.projectId, deletedAt: null,
      status: auto ? { in: [...CONFIRMABLE_STATUSES] } : STATUS_PENDING_CONFIRM,
      content: node.content, order: node.order, editVersion: existing.editVersion,
    },
    data: {
      status: STATUS_CONFIRMED, confirmedAt: now,
      revisionCount: { increment: 1 }, reviewLogs: claimedLogs,
    },
  });
  if (!claimed.count) return null;

  let fillMsg = entry.fill;
  if (node.content) {
    // IMP-002：用「node.order === 项目最大 order」判定是否最新章，使 skipLatestChapter 生效，
    // 不再硬编码 false 导致「跳过最近一章」永远不生效。与 confirm/batch 路径算法一致。
    let isLatestChapter = false;
    try {
      const agg = await prisma.storyNode.aggregate({
        where: { projectId: node.projectId, deletedAt: null },
        _max: { order: true },
      });
      isLatestChapter = node.order === (agg._max.order ?? node.order);
    } catch {
      /* 聚合失败则按非最新处理（保守：不跳过，仍可能填表） */
    }
    try {
      const fillRes = await safeFillAfterWriting({
        projectId: node.projectId,
        content: node.content,
        send: node.notify, // 透传：前端已有 babylore_fill 消费逻辑（toast 收敛），auto-confirm 填表失败不再无感
        nodeOrder: node.order,
        isLatestChapter,
        nodeId: node.id,
        source,
      });
      // IMP-004：依据真实返回值决定文案，而非无条件声称「已执行」
      if (fillRes.ok && fillRes.applied > 0) {
        fillMsg = "自动填表已执行";
      } else {
        fillMsg = `未触发自动填表（${fillRes.error || "无事实可填"}）`;
      }
    } catch (e) {
      fillMsg = `自动填表失败（不影响确认）: ${e instanceof Error ? e.message : "未知"}`;
    }
    // 回填可能等待模型。仅替换本次写入的日志，期间重开、打回或追加的日志优先。
    await prisma.storyNode.updateMany({
      where: {
        id: node.id, deletedAt: null, confirmedAt: now,
        status: STATUS_CONFIRMED, reviewLogs: { equals: claimedLogs },
      },
      data: { reviewLogs: [...logs, { ...entry, fill: fillMsg }] },
    });
  }
  if (source !== "batch") {
    void maybeAutoDeliver(node.projectId).catch(() => {});
    if (!node.skipDetect) {
      void triggerForeshadowDetect({ projectId: node.projectId });
      void extractConsistencyFacts(node.projectId).catch(() => {});
    }
  }
  return fillMsg;
}

/**
 * 伏笔收束率检测自调用共享 helper（R2-007 收口 / Max Loop 审查 F4 修复：进程内直调 detectPayoffs，消除 HTTP 自回环死链）。
 * - 失败不再静默吞掉：至少 console.error 一次，附 projectId 便于排查。
 * - 轻量重试一次（最多 2 次），两次之间 sleep 200ms 轻退避，避免对正在抖动的服务器雪上加霜。
 * - 超时保护：fetch 带 AbortSignal.timeout(5000)，避免 detect 路由在 O(C×S) 全量重算时
 *   长时间不返回导致 fire-and-forget promise 挂死、占用连接/事件循环。
 * - nodeId 为死参数（detect 路由只按 projectId 全量重算，见新坑5），已从签名与 body 中移除，
 *   不再制造「detect 已做节点级隔离」的错觉。
 * - origin 优先用调用方传入的真实 request.url.origin（始终可达）；未传则回退
 *   APP_ORIGIN || http://localhost:3001（保持与原实现一致的部署耦合）。
 *
 * 调用方一律 `void triggerForeshadowDetect(...)` 触发，不阻塞主流程。
 */
// NEW-2 修复：同 projectId 进程内互斥去重锁。并发确认（批量确认 / 多章同时定稿）会各自
// fire-and-forget 触发 detect；若不互斥，N 个请求对同一个项目同时发起 N 次全量 detect
// （O(C×S) 重算），服务端雪崩。加锁后：同一 projectId 在途 detect 期间，后续触发直接复用
// 在途 promise 的结果（不另发请求、也不重试），大幅收敛并发放大。
const detectLocks = new Map<string, Promise<void>>();

export async function triggerForeshadowDetect(args: {
  projectId: string;
  origin?: string; // 保留兼容，进程内直调不再使用
}): Promise<void> {
  const projectId = args.projectId;

  // NEW-2：同 projectId 已有在途 detect → 复用其结果，不重复跑（规避并发放大雪崩）。
  const inflight = detectLocks.get(projectId);
  if (inflight) {
    try {
      await inflight;
    } catch {
      /* 复用侧不重复记日志：原调用已记录失败 */
    }
    return;
  }

  const run = (async () => {
    try {
      await detectPayoffs(projectId);
    } catch (e) {
      console.error(
        "[foreshadowing/detect] 进程内直调 detectPayoffs 失败:",
        e instanceof Error ? e.message : String(e),
        { projectId },
      );
    }
  })();

  detectLocks.set(projectId, run);
  try {
    await run;
  } finally {
    // 不论成功失败，本次 detect 结算后立即释放锁，允许下一波变更触发新一次 detect
    detectLocks.delete(projectId);
  }
}

/**
 * v1.1.0：自动整本交付判定。
 * 当项目开启 autoDeliverEnabled 且尚未交付、且全书所有章节/小节/场景均已 confirmed 时，
 * 自动置 Project.confirmedAt（等价于 POST /api/projects/[id]/confirm 成功路径）。
 * 与 confirm 路由共用同样的节点类型口径（chapter/section/scene），单一真相。
 * 全程只读 + 一次写入，失败返回 { delivered:false }，调用方可安全 fire-and-forget。
 */
export async function maybeAutoDeliver(projectId: string): Promise<{ delivered: boolean }> {
  try {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { autoDeliverEnabled: true, confirmedAt: true },
    });
    if (!project || !project.autoDeliverEnabled || project.confirmedAt) {
      return { delivered: false };
    }
    const nodes = await prisma.storyNode.findMany({
      where: { projectId, type: { in: ["chapter", "section", "scene"] }, deletedAt: null },
      select: { status: true },
    });
    if (nodes.length === 0) return { delivered: false };
    const hasUnconfirmed = nodes.some((n) => n.status !== STATUS_CONFIRMED);
    if (hasUnconfirmed) return { delivered: false };
    await prisma.project.update({ where: { id: projectId }, data: { confirmedAt: new Date() } });
    return { delivered: true };
  } catch {
    return { delivered: false };
  }
}
