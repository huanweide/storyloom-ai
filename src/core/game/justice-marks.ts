import {caseBounty,type JusticeState} from "./justice";
import {normalizeMarks,type WorldMark} from "./npc-marks";
export function buildWantedMarks(existing: unknown, j: JusticeState, me: string, round: number, curName: string): WorldMark[] {
  const marks = normalizeMarks(existing);
  const kept = marks.filter((m) => !(m.kind === "wanted" && m.by === "巡守卫所"
    && (m.target === me || m.id.startsWith("wanted_j_") || j.cases.some(c => m.id === "wanted_" + c.id))));
  for (const c of j.cases) {
    if (c.status !== "wanted" && c.status !== "escaped") continue;
    const b = caseBounty(c);
    const anonymous = c.identityConfirmed === false;
    const suspect = anonymous ? c.suspectAlias || "无名氏" : me;
    kept.push({
      id: `wanted_${c.id}`,
      kind: "wanted",
      by: "巡守卫所",
      target: suspect,
      place: "巡守卫所 · 悬赏墙",
      text: `${suspect}因「${c.label}」被悬红缉拿，赏格 ${b} ${curName}`,
      notice: `${!anonymous && j.wanted === "dead_or_alive" ? "生死不论" : "生擒送卫所"} · ${c.label} · 赏格 ${b} ${curName}${anonymous ? "（面目不详）" : "（画像已描）"}`,
      amount: b,
      since: c.since ?? round,
      seen: false,
    });
  }
  return kept.slice(-24);
}
