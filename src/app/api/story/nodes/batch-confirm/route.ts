import { jsonError } from "@/lib/api-error";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { confirmChapter, evaluateConfirmEligibility, maybeAutoDeliver, triggerForeshadowDetect } from "@/core/confirm-guard";
import { extractConsistencyFacts } from "@/core/consistency/extractFacts";
import { STATUS_CONFIRMED, STATUS_PENDING_CONFIRM } from "@/core/story-status";

/**
 * POST /api/story/nodes/batch-confirm
 * 批量确认本卷：将选中的 pending_confirm 章节一次性确认为 confirmed。
 * 质量护栏（requirePassed 默认 true）：分数低于阈值的章拦截进 blocked，不被蒙混过关。
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({} as any));
    const nodeIds: string[] = Array.isArray(body.nodeIds) ? body.nodeIds : [];
    const requirePassed: boolean = body.requirePassed !== false; // 默认开启护栏
    if (nodeIds.length === 0) {
      return NextResponse.json({ error: "未提供 nodeIds" }, { status: 400 });
    }

    const nodes = await prisma.storyNode.findMany({ where: { id: { in: nodeIds }, deletedAt: null } });
    if (nodes.length === 0) {
      return NextResponse.json({ error: "未找到任何节点" }, { status: 404 });
    }
    const byId = new Map(nodes.map((n) => [n.id, n]));

    // 已知角色名（供 analyzeQuality 的 PoV / 主语多样性检测，纯本地零 Token）
    const projects = await prisma.project.findMany({
      where: { id: { in: [...new Set(nodes.map(node => node.projectId))] } },
      select: { id: true, characters: { select: { name: true } } },
    });
    const names = new Map(projects.map(project => [project.id, project.characters.map(c => c.name)]));
    const changedProjects = new Set<string>();

    const confirmed: { id: string; title: string; score: number | null; grade: string | null }[] = [];
    const blocked: { id: string; title: string; score: number | null; grade: string | null; reason: string }[] = [];
    const skipped: { id: string; title: string; reason: string }[] = [];

    for (const id of nodeIds) {
      const node = byId.get(id);
      if (!node) {
        skipped.push({ id, title: "(未知)", reason: "节点不存在" });
        continue;
      }
      if (node.status !== STATUS_PENDING_CONFIRM) {
        skipped.push({
          id: node.id,
          title: node.title,
          reason: node.status === STATUS_CONFIRMED ? "已确认" : `状态为 ${node.status}，非待确认`,
        });
        continue;
      }

      // ── 质量护栏（统一走 confirm-guard：恢复空正文/过短<50字拦截，与 auto-confirm 同源，消除阈值分裂）──
      const el = evaluateConfirmEligibility(node, names.get(node.projectId) || [], requirePassed);
      if (!el.eligible) {
        blocked.push({ id: node.id, title: node.title, score: el.score, grade: el.grade, reason: el.reason ?? "未达标" });
        continue;
      }
      const score = el.score;

      const result = await confirmChapter(node, "batch");
      if (result === null) {
        blocked.push({ id: node.id, title: node.title, score: null, grade: "?", reason: "状态已变化，未重复确认" });
        continue;
      }
      changedProjects.add(node.projectId);
      confirmed.push({ id: node.id, title: node.title, score, grade: el.grade });
    }

    for (const projectId of changedProjects) {
      void maybeAutoDeliver(projectId).catch(() => {});
      void triggerForeshadowDetect({ projectId });
      void extractConsistencyFacts(projectId).catch(() => {});
    }

    return NextResponse.json({
      ok: true,
      confirmed,
      blocked,
      skipped,
      summary: { confirmed: confirmed.length, blocked: blocked.length, skipped: skipped.length },
    });
  } catch (err) {
    return jsonError(err);
  }
}
