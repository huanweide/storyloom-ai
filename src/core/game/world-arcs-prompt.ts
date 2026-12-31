/**
 * 故事弧 → 正文提示词（2026-12-31）
 *
 * 三块，口径分开：
 *  - 天下正在走的事（可见弧）：当作世界背景，不是任务清单；故事自带展开口子与往前走的力，
 *    不依赖玩家点按钮；不写结局、不替玩家做选择。
 *  - 天机（隐藏的随机事件 / 底层定数）：只给推演者（正文模型/主持）看，堵死「任何人物知情」。
 *
 * 纯函数：不碰 IO / 模型 / 时钟。
 */

import { ARC_KIND_LABEL, ARC_STAGE_LABEL, ARC_STANCE_LABEL, type HeavenSecret, type WorldArc } from "./world-arcs";
import { worldAutoSteps, type WorldAutoStep } from "./world-arcs-chain";
import type { WantClash } from "./world-wants";

function arcSkeleton(arc: WorldArc, withSites: boolean, autoStep?: WorldAutoStep): string[] {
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
        .map(
          (a) =>
            `${a.name}（${a.role}，${ARC_STANCE_LABEL[a.stance]}${a.peerless ? "，神人，不按常理、不可拿捏" : ""}）想要：${a.want}${a.remembersPlayer ? `；他记得玩家：${a.remembersPlayer}` : ""}`,
        )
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
  // 智展开（2026-12-31 二轮）：口子 / 世界自己走的一步 / 观摩 / 玩家锚点——只进可见弧正文
  if (withSites) {
    if (arc.opening) {
      lines.push(
        `  · 可插手的口子：${arc.opening}（玩家可以选择不去，不去则由旁人按各自心思推进）`,
      );
    }
    const beat = autoStep?.beat || String(arc.autoBeat || "").trim();
    if (beat) {
      lines.push(`  · 不等玩家、世界自己会走的一步：${beat}`);
    }
    if (arc.spectacle) {
      lines.push(`  · 观摩场面：${arc.spectacle}（玩家可旁观，但不主导）`);
    }
    if (arc.playerAnchor) {
      lines.push(`  · 玩家已被此事定住：${arc.playerAnchor}`);
    }
    if (arc.lore?.length) {
      lines.push(
        `  · 可考据的剧情载体（玩家去读碑/翻书/看规矩榜/问人时，照此给他看或听，别让他一脸懵逼）：`,
      );
      for (const l of arc.lore) {
        if (l.refusal) {
          lines.push(`    - 〔${l.carrier}·${l.title}〕玩家来问时，${l.source || "守着的人"}不愿解释，须给明确拒答：${l.refusal}（不许装没听见、不许含糊带过）`);
        } else {
          lines.push(`    - 〔${l.carrier}·${l.title}〕${l.text}`);
        }
      }
    }
  }
  return lines;
}

/** 可见弧（非隐藏、已出风声、未了结）→ 正文背景。没有就返回空串（不污染提示词）。 */
export function renderArcsBoard(
  arcs: WorldArc[],
  clashes: WantClash[],
  opts: { maxArcs?: number; maxClashes?: number; visited?: Record<string, Record<string, number>> } = {},
): string {
  const visible = arcs.filter(
    (a) => !a.hidden && a.stage !== "seed" && a.stage !== "resolved" && a.stage !== "expired",
  );
  if (!visible.length) return "";
  const maxArcs = opts.maxArcs ?? 4;
  const maxClashes = opts.maxClashes ?? 4;
  const upto = visible.reduce((m, a) => Math.max(m, a.createdRound || 0), 0);
  const steps = new Map(worldAutoSteps(visible, upto).map((s) => [s.arcId, s]));
  const lines: string[] = [
    "## 天下正在走的事（世界自己的行程，不是给玩家的任务清单）",
    "- 这些事各有各的诉求，没有写好的结局，也不预设谁赢；人物的「想要」与地方、物件的「诉求」撞上，冲突自己会长出来。",
    "- 硬规矩：故事自带展开的口子，不依赖玩家点任何按钮；玩家不插手，局势就按各人诉求自己走到后果，别把世界写成停下来等玩家。",
    "- 按当下局势自然带出即可，不要写成任务提示，不要替玩家做选择，也不要替任何一方宣布结果。",
  ];
  let clashBudget = maxClashes;
  for (const arc of visible.slice(0, maxArcs)) {
    lines.push(...arcSkeleton(arc, true, steps.get(arc.id)));
    // 长期性（2026-12-31 二轮）：玩家真踏进过的那几层要认账——叙事顺着「去过 / 没去过」写，才算一条长线
    const seenMap = opts.visited?.[arc.place];
    if (seenMap) {
      const walked = arc.sites.filter((s) => Number(seenMap[s.name] || 0) > 0).map((s) => s.name);
      const left = arc.sites.filter((s) => !walked.includes(s.name)).map((s) => s.name);
      if (walked.length) {
        lines.push(
          `  · 玩家已踏进过「${arc.place}」的：${walked.join("、")}${left.length ? `（${left.join("、")}还没走到）` : ""}；写到时按亲历写，没走到的那几层不能写成去过。`,
        );
      }
    }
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

/**
 * 底层天机段（2026-12-31 智展开）→ 只给推演者，与 renderFateBoard 并列。
 * 这是压在所有大事底下的定数，不受玩家任何操作改写；玩家只能陪某段命运走到结尾，顶多窥见端倪。
 * 只列 omens 让旁白以无关细节侧写、绝不点破；真相与本源只作推演者内部依据，
 * 禁止任何人物说出或表现出知情。没有 secret 返回空串。
 */
export function renderHeavenSecret(secret: HeavenSecret | undefined | null): string {
  if (!secret) return "";
  const omens = (secret.omens || []).map((o) => String(o || "").trim()).filter(Boolean);
  const lines: string[] = [
    "## 底层天机（只给推演者：这是压在所有大事底下的定数，不受玩家任何操作改写；玩家只能陪某段命运走到结尾，顶多窥见端倪）",
    "- 铁律：真相与本源只作推演者内部依据，禁止任何人物说出、猜中或表现出知情，旁白也绝不点破。",
    "- 已发生的端倪（只许以无关细节侧写，绝不点破）：",
    ...omens.map((o) => `  · ${o}`),
  ];
  return lines.join("\n");
}
