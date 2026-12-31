/**
 * 旧账 → 事实簿 适配器（2026-12-31）
 *
 * 十几年攒下的旧账（worldEvents / npcEvents / heard ...）各记各的；这里先把
 * 最常进正文提示词的那一本（worldEvents）接进事实簿，口径一模一样：
 *   亲历 → 事实簿 knows{via:witness, certain}
 *   此处所见 → knows{via:read, certain}
 *   听说 → knows{via:heard, rumor}
 *
 * 适配是**只读的**：只在组装提示词时把旧账摊成事实再合并，不往存档里写第二份，
 * 同 id 自动去重（factId 按 kind+place+round+文本归一），旧账不会因此多涨一截。
 */

import type { KnownEvent } from "./world-events";
import {
  factId,
  type FactKind,
  type FactScope,
  type FactTruth,
  type FactWeight,
  type WhoKnows,
  type WorldFact,
} from "./world-facts";

export interface LegacyAdapterOptions {
  /** 当前轮次（事件自身没记轮次时兜底） */
  round?: number;
  /** 读者名字（玩家）；空则不给读者知情 */
  player?: string;
}

export function factsFromKnownEvents(known: KnownEvent[], opts: LegacyAdapterOptions = {}): WorldFact[] {
  const player = (opts.player || "").trim();
  const out: WorldFact[] = [];
  for (const { event, awareness } of known) {
    if (!event || !event.text || awareness === "unknown") continue;
    const round = Math.max(0, Math.trunc(Number(event.round) || Number(opts.round) || 0));
    const kind: FactKind = "event";
    const weight: FactWeight =
      event.importance === "major" ? "major" : event.importance === "notable" ? "notable" : "minor";
    const scope: FactScope = event.scope;
    const truth: FactTruth = "true";
    const place = (event.place || "").trim() || undefined;
    const knows: WhoKnows[] = [];
    for (const raw of event.knownBy || []) {
      const name = String(raw || "").trim().slice(0, 20);
      if (name && !knows.some((k) => k.name === name)) {
        knows.push({ name, round, via: "heard", confidence: "certain" });
      }
    }
    if (player && !knows.some((k) => k.name === player)) {
      if (awareness === "present") knows.push({ name: player, round, via: "witness", confidence: "certain" });
      else if (awareness === "witness") knows.push({ name: player, round, via: "read", confidence: "certain" });
      else knows.push({ name: player, round, via: "heard", confidence: "rumor" });
    }
    const text = event.text.trim().slice(0, 200);
    out.push({
      id: factId({ kind, round, text, place }),
      round,
      kind,
      weight,
      scope,
      ...(place ? { place } : {}),
      text,
      truth,
      ...(event.knownBy?.length ? { who: event.knownBy.slice(0, 12) } : {}),
      knows,
      ...(event.effects?.length ? { effects: event.effects } : {}),
      source: "legacy-world-events",
      ...(event.authored ? { authored: true } : {}),
    });
  }
  return out;
}
