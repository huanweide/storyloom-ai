/**
 * 故事弧 → 正文提示词（2026-12-31）
 *
 * 两块，口径分开：
 *  - 天下正在走的事（可见弧）：当作世界背景，不是任务清单；不写结局、不替玩家做选择。
 *  - 天机（隐藏的随机事件）：只给推演者（正文模型/主持）看，堵死「任何人物知情」。
 *
 * 纯函数：不碰 IO / 模型 / 时钟。
 */

import { ARC_KIND_LABEL, ARC_STAGE_LABEL, ARC_STANCE_LABEL, type WorldArc } from "./world-arcs";
import type { WantClash } from "./world-wants";

function arcSkeleton(arc: WorldArc, withSites: boolean): string[] {
  const lines: string[] = [];
  lines.push(`- 〔${ARC_KIND_LABEL[arc.kind]} · ${arc.title} · ${ARC_STAGE_LABEL[arc.stage]}〕${arc.premise}`);
  lines.push(`  · 发生在「${arc.place}」；不动它会怎样：${arc.stakes}`);
  if (withSites && arc.sites.length) {
    lines.push(
      `  · 去处：${arc.sites
        .map((s) => `${s.name}（${s.purpose}${s.gate ? `；进门：${s.gate}` : ""}）`)
        .join(" / ")}`,
    );
  }
  if (withSites && arc.actors.length) {
    lines.push(
      `  · 人：${arc.actors
        .map((a) => `${a.name}（${a.role}，${ARC_STANCE_LABEL[a.stance]}）想要：${a.want}`)
        .join("；")}`,
    );
  }
  if (arc.things.length) {
    lines.push(
      `  · 物：${arc.things
        .map((t) => `「${t.name}」${t.want}${t.holder ? `（在${t.holder}手里）` : ""}`)
        .join("；")}`,
    );
  }
  return lines;
}

/** 可见弧（非隐藏、已出风声、未了结）→ 正文背景。没有就返回空串（不污染提示词）。 */
export function renderArcsBoard(
  arcs: WorldArc[],
  clashes: WantClash[],
  opts: { maxArcs?: number; maxClashes?: number } = {},
): string {
  const visible = arcs.filter(
    (a) => !a.hidden && a.stage !== "seed" && a.stage !== "resolved" && a.stage !== "expired",
  );
  if (!visible.length) return "";
  const maxArcs = opts.maxArcs ?? 4;
  const maxClashes = opts.maxClashes ?? 4;
  const lines: string[] = [
    "## 天下正在走的事（世界自己的行程，不是给玩家的任务清单）",
    "- 这些事各有各的诉求，没有写好的结局，也不预设谁赢；人物的「想要」与地方、物件的「诉求」撞上，冲突自己会长出来。",
    "- 按当下局势自然带出即可，不要写成任务提示，不要替玩家做选择，也不要替任何一方宣布结果。",
  ];
  let clashBudget = maxClashes;
  for (const arc of visible.slice(0, maxArcs)) {
    lines.push(...arcSkeleton(arc, true));
    const cs = clashes.filter((c) => c.arcId === arc.id).slice(0, Math.max(0, clashBudget));
    if (cs.length) {
      clashBudget -= cs.length;
      lines.push(`  · 将要撞上：${cs.map((c) => c.text).join("；")}`);
    }
  }
  lines.push("- 玩家若没到过那些地方、也没人告诉他，他就不知道这些事——不要让他凭空知情。");
  return lines.join("\n");
}

/**
 * 隐藏的随机事件 → 「天机」段：只提醒推演者。
 * 任何人物（含主角）都不知情；只能靠无关细节侧写，不许点破。
 */
export function renderFateBoard(
  arcs: WorldArc[],
  clashes: WantClash[],
  opts: { maxArcs?: number } = {},
): string {
  const hidden = arcs.filter((a) => a.hidden && a.stage !== "resolved" && a.stage !== "expired");
  if (!hidden.length) return "";
  const lines: string[] = [
    "## 天机（只给推演者看：以下事情已经发生，却没有任何人知道——包括主角与所有人物）",
    "- 铁律：不许任何人物说出、猜中或表现出知情；不要旁白直接点破，更不要把它写成主角的机缘预告。",
    "- 只能借无关的细节侧写：天色、一处异样、旁人的一句闲话、某样东西的来历不明。点到为止，让世界像自己在动。",
  ];
  for (const arc of hidden.slice(0, opts.maxArcs ?? 3)) {
    lines.push(...arcSkeleton(arc, false));
    const cs = clashes.filter((c) => c.arcId === arc.id).slice(0, 2);
    if (cs.length) lines.push(`  · 将要撞上：${cs.map((c) => c.text).join("；")}`);
  }
  return lines.join("\n");
}
