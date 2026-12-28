import type { SheetLike } from "./CharacterSheetView";
import { techniquesOf, type PracticeCard } from "@/core/game/practice";
import type { VisiblePromise } from "@/core/game/visible-career";

type Card = SheetLike &
  PracticeCard & {
    arrival?: number;
    isTownNpc?: boolean;
    bio?: string;
    adventureLast?: { task?: string; partner?: string; report?: string };
    knownAgreements?: VisiblePromise[];
  };
type Period = "日" | "轮" | "章" | "未注明";
interface Entry {
  period: Period;
  index: number;
  source: string;
  text: string;
  detail?: string;
}

const clean = (s: unknown) => (typeof s === "string" ? s.trim() : "");
const number = (n: unknown) =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : 0;
const rows = <T,>(v?: T[]): T[] => (Array.isArray(v) ? v : []);
function visible(row: unknown) {
  if (!row || typeof row !== "object") return false;
  const r = row as Record<string, unknown>;
  return (
    !r.hidden &&
    !r.secret &&
    !r.private &&
    !["secret", "private", "hidden"].includes(String(r.visibility))
  );
}
const rumor = /听说|据说|传闻|传言|风声|传来消息|转述|托人带话|有人说|听人说/;

/** 城镇日、正文轮次和章节不能互相换算。按原时间单位排序，不虚构时间。 */
export function careerOf(card: Card) {
  const entries: Entry[] = [];
  const seen = new Set<string>();
  const add = (
    source: string,
    raw: unknown,
    round?: number,
    day?: number,
    chapter?: number,
    detail?: string,
  ) => {
    const line = clean(raw);
    if (!line) return;
    const stamp = line.match(/^第\s*(\d+)\s*(日|天|轮|章)\s*[·，、:：。\s]*/);
    const text = stamp ? line.slice(stamp[0].length).trim() : line;
    if (!text) return;
    const period: Period = number(day)
      ? "日"
      : number(round)
        ? "轮"
        : number(chapter)
          ? "章"
          : stamp
            ? stamp[2] === "天"
              ? "日"
              : (stamp[2] as Period)
            : "未注明";
    const index =
      number(day) ||
      number(round) ||
      number(chapter) ||
      number(Number(stamp?.[1]));
    const key = [period, index, text].join("|");
    if (seen.has(key)) return;
    seen.add(key);
    entries.push({
      period,
      index,
      text,
      detail: clean(detail),
      source: source === "转述" || rumor.test(text) ? "传闻 · 未核实" : source,
    });
  };

  if (
    card.isTownNpc ||
    card.origin === "town-resident" ||
    card.origin === "town-night"
  ) {
    const past =
      clean(card.background) || clean(card.profile) || clean(card.bio);
    if (number(card.arrival))
      add(
        "初到城中",
        "以" + (clean(card.role) || "旅客") + "的身份进城",
        undefined,
        number(card.arrival),
      );
    if (past) add("人物来历", past);
    if (card.adventureLast?.report)
      add(
        "同行回报",
        card.adventureLast.report,
        undefined,
        undefined,
        undefined,
        clean(card.adventureLast.partner) +
          " · " +
          clean(card.adventureLast.task),
      );
  }
  for (const row of rows(card.knownAgreements)) {
    if (row)
      add(
        row.kind === "转述" || row.kind === "约定"
          ? row.kind
          : "契据 · " + row.kind,
        row.line,
        row.round,
        row.day,
      );
  }
  for (const note of rows(card.cityMemory)) add("共同经历", note);
  for (const note of rows(card.innMemory)) add("酒馆见闻", note);
  for (const note of rows(card.cityPersonal)) add("城中生活", note);
  add("生活近况", card.cityChapter);
  for (const e of rows(card.deeds).filter(visible))
    add("已办成", e.text, e.round);
  if (card.lastAct && visible(card.lastAct))
    add("行动记录", card.lastAct.line, card.lastAct.round);
  for (const e of rows(card.chapters).filter(visible))
    add(
      "个人章节",
      clean(e.title) || clean(e.text).slice(0, 36),
      e.round,
      undefined,
      undefined,
      e.text,
    );
  for (const e of rows(card.townMemories).filter(visible).reverse())
    add("现场记录", e.summary, e.round);
  // 个人自述只属于当前扮演者，不能把别人的私记当作玩家亲历。
  if (card.isPlayer) {
    for (const e of rows(card.experiences))
      if (e) add("本人自述", e.text, e.round, undefined, e.chapter);
    for (const e of rows(card.biography))
      if (e) add("本人传记", e.text, undefined, e.toDay, e.toChapter);
  }
  const milestones = rows(card.cityRelations).map(clean).filter(Boolean);
  const xp = number(card.streetXp);
  if (xp) milestones.push(`行旅历练 · ${xp} 点`);
  if (card.isPlayer) {
    for (const t of techniquesOf(card))
      milestones.push(`${t.name} · ${t.label}（熟练度 ${t.xp}）`);
  }
  return {
    entries: entries.reverse().sort((a, b) => b.index - a.index),
    milestones,
  };
}

const sections: [Period, string][] = [
  ["日", "城中日历"],
  ["轮", "推演记录"],
  ["章", "章节记录"],
  ["未注明", "未注明日期"],
];
export function CharacterLife({
  career,
  name,
  busyWith,
}: {
  career: ReturnType<typeof careerOf>;
  name: string;
  busyWith?: string;
}) {
  const { entries, milestones } = career;
  return (
    <section className="zm-cs-frame" aria-label={name + "的生涯"}>
      <div className="zm-cs-h">
        <b>{name}的生涯</b>
        <span>
          {entries.length
            ? `${entries.length} 条 · 各按原时间倒序`
            : "尚无大事记录"}
        </span>
      </div>
      {milestones.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2 text-sm">
          {milestones.map((text, i) => (
            <span
              key={i}
              className="rounded border border-current/20 px-2 py-1"
            >
              {text}
            </span>
          ))}
        </div>
      )}
      {sections.map(([period, title]) => {
        const list = entries.filter((e) => e.period === period);
        if (!list.length) return null;
        return (
          <div className="mb-3 last:mb-0" key={period}>
            <h4 className="mb-1 text-sm font-semibold">{title}</h4>
            <ol className="space-y-2">
              {list.map((e, i) => (
                <li
                  className="break-words border-l-2 border-[var(--zm-zhu,#9B3A2C)]/45 pl-3 text-sm leading-relaxed"
                  key={i}
                >
                  <div className="flex flex-wrap items-center gap-2 text-[13px]">
                    {e.index > 0 && (
                      <b>
                        第 {e.index} {period}
                      </b>
                    )}
                    <span
                      className={
                        e.source.startsWith("传闻")
                          ? "text-[var(--zm-zhu,#9B3A2C)]"
                          : "opacity-80"
                      }
                    >
                      {e.source}
                    </span>
                  </div>
                  {e.detail ? (
                    <details>
                      <summary className="cursor-pointer">{e.text}</summary>
                      <p className="whitespace-pre-line">{e.detail}</p>
                    </details>
                  ) : (
                    <p>{e.text}</p>
                  )}
                </li>
              ))}
            </ol>
          </div>
        );
      })}
      {!entries.length && (
        <p className="text-sm leading-relaxed">
          {busyWith
            ? "手头的事还在进行。办成后，这里会记下结果。"
            : "目前还没有可见的往事。一起办事、结下约定或在城里相遇后，留下的记录会出现在这里。"}
        </p>
      )}
    </section>
  );
}
