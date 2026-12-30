"use client";
import { formatCalendarDay } from "@/core/game/world-clock";
import { ageMark } from "./role-age";
import { Figure } from "@/components/game/NameGlyph";
import type { publicVisit } from "@/core/game/night-story-server";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { activeGuest } from "./InnMenu";
import { CityPactButton } from "./CityPactButton";
import styles from "./CityCompany.module.css";
type View = ReturnType<typeof publicVisit>;
type Props = {
  x: View;
  sessionId: string;
  select: (name: string) => void;
  selected: string;
  busy: boolean;
  act: (op: string, payload?: Record<string, unknown>) => void;
  talk: (name: string) => void;
};
export function CityCompany({
  x,
  selected,
  busy,
  act,
  talk,
  sessionId,
  select,
}: Props) {
  const years=(name:string)=>ageMark((x.watch as {ages?:Record<string,number|null>}).ages?.[name]);
  if (!x.city || x.v.night.scene || x.entry.infiltrated || x.entry.outside)
    return null;
  const { rows, rooms, find, news } = x.city;
  const focus = x.tavern
    ? selected || activeGuest({ x, selected })?.name
    : selected;
  const p =
    rows.find((a) => a.name === focus) ||
    rows.find((a) => !a.sleeping && a.signal === "有事找你") ||
    rows.find((a) => !a.sleeping) ||
    rows[0];
  const home = x.v.venue === "courtyard";
  const canHost = home && x.own;
  const street =
    !x.v.room &&
    ["market", "merchant-street", "inn", "courtyard"].includes(x.v.venue);
  if (!p && (!street || (!news.length && !find.length))) return null;
  const b = (
    op: string,
    label: string,
    payload: Record<string, unknown> = {},
  ) => (
    <button
      key={
        op +
        String(
          payload.room ||
            payload.other ||
            payload.relic ||
            payload.confide ||
            "",
        )
      }
      data-company={op}
      data-bed={payload.room as string}
      type="button"
      onClick={() => act(op, { target: p?.name, ...payload })}
    >
      {label}
    </button>
  );
  const held = (x.relics || []).filter((r) => r.owner === x.city.me);
  const worn = (x.relics || []).find(
    (r) => r.owner === p?.name && r.original === p?.name,
  );
  return (
    <fieldset
      className={styles.box}
      disabled={busy}
      data-company-panel={p?.name || ""}
    >
      <legend>
        {home ? "庭院家常" : x.tavern ? "同席与结伴" : "街坊往来"}
      </legend>
      {rows.length > 1 &&
        (!x.tavern ||
          rows.some(
            (r) => !x.tavern?.cards.some((c) => c.name === r.name),
          )) && (
          <div className={styles.tabs}>
            {rows.map((r) => (
              <button
                type="button"
                key={r.name}
                aria-pressed={r === p}
                onClick={() => select(r.name)}
              >
                {r.name} · {years(r.name)}
                {r.sleeping
                  ? " · 已睡"
                  : r.signal === "有事找你"
                    ? " · 有事找你"
                    : ""}
              </button>
            ))}
          </div>
        )}
      {p && (
        <>
          <button
            type="button"
            className={styles.head}
            data-company="card"
            onClick={() => requestCharacterCard(p.name)}
          >
            <Figure name={p.name} src={p.portrait || null} size={46} shape="circle" imgClassName="object-cover object-top" />
            <span>
              {p.name} · {years(p.name)}　
              <small>
                {p.role} ·{" "}
                {p.temporary
                  ? "临时同行"
                  : p.joined
                    ? "队友"
                    : "交情 " + p.trust}
              </small>
              <br />
              <small>
                {p.sleeping ? "已入睡" : p.activity || "查看人物卡"}
              </small>
            </span>
            <b>角色卡 ›</b>
          </button>
          {!p.sleeping && (p.signal || p.chapter) && (
            <p>
              {p.signal && (
                <strong className={styles.signal}>{p.signal}　</strong>
              )}
              {p.chapter}
            </p>
          )}
          {p.nextStop && !p.joined && !p.room && (
            <p>
              {formatCalendarDay(p.nextStop.day)}白天 · {p.nextStop.place}　
              {p.nextStop.purpose}
            </p>
          )}
          {p.ties.length > 0 && (
            <div className={styles.links}>
              {p.ties.slice(-4).map((t) => (
                <button
                  type="button"
                  key={t.name}
                  onClick={() => requestCharacterCard(t.name)}
                >
                  {t.name} · {t.bond} ›
                </button>
              ))}
            </div>
          )}
          {p.sleeping ? (
            <p>等对方醒来再聊，或先去安排别的事。</p>
          ) : (
            <>
              <div className={styles.actions}>
                {b(
                  "cityTalk",
                  p.signal === "有事找你"
                    ? "听听来意 · 推演"
                    : "走近交谈 · 推演",
                )}
                {p.trust >= 3 &&
                  b("cityTalk", "问起旧事 · 推演", {
                    confide: true,
                    custom:
                      "我问起对方的旧日经历，愿意讲多少，由对方自己决定。",
                  })}
                <CityPactButton
                  sessionId={sessionId}
                  revision={x.v.revision}
                  name={p.name}
                  text=""
                />
                {!x.tavern && (
                  <button type="button" onClick={() => talk(p.name)}>
                    转入正文
                  </button>
                )}
              </div>
              <details key={p.name + "intent"}>
                <summary>自己开口或行动</summary>
                <form
                  className={styles.ask}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const custom = String(
                      new FormData(e.currentTarget).get("intent") || "",
                    ).trim();
                    if (custom && !busy)
                      act("cityTalk", { target: p.name, custom });
                  }}
                >
                  <input
                    aria-label={"对" + p.name + "说话或行动"}
                    name="intent"
                    maxLength={280}
                    required
                    placeholder="你打算怎么做？"
                  />
                  <button type="submit">推演</button>
                </form>
              </details>
              {(worn || held.length > 0) && (
                <details key={p.name + "items"}>
                  <summary>
                    随身物{worn ? " · " + worn.name : ""}　出示或交还
                  </summary>
                  {worn && (
                    <>
                      <p>{worn.mark}</p>
                      <div className={styles.actions}>
                        {!p.helped &&
                          b("cityTake", "尝试夺取 · 会结怨", {
                            relic: worn.id,
                          })}
                      </div>
                    </>
                  )}
                  {held.map((item) => (
                    <div className={styles.actions} key={item.id}>
                      {b("cityShow", "出示" + item.name, { relic: item.id })}
                      {item.original === p.name &&
                        b("cityReturn", "归还" + item.name, { relic: item.id })}
                    </div>
                  ))}
                </details>
              )}
              {p.eligible && (
                <details key={p.name + "daily"}>
                  <summary>日常与同行 · 无需推演</summary>
                  <div className={styles.actions}>
                    {!p.met && b("greet", "问近况")}
                    {!p.helped &&
                      (p.met || p.trust >= 1) &&
                      b("support", "搭把手")}
                    {!p.helped &&
                      p.trust >= 2 &&
                      p.ties
                        .filter((t) => t.value >= 3 && t.available)
                        .map((t) =>
                          b("introduce", "请引荐" + t.name, { other: t.name }),
                        )}
                    {!p.helped &&
                      p.ties
                        .filter((t) => t.value < 0)
                        .map((t) =>
                          b("mediate", "替" + t.name + "说和", {
                            other: t.name,
                          }),
                        )}

                    {p.temporary ? (
                      <small>办完同行差事后再邀入队</small>
                    ) : !p.joined &&
                      !home &&
                      !["dungeon", "manor"].includes(x.v.venue) ? (
                      p.trust >= 2 ? (
                        b("recruit", "邀请入队")
                      ) : (
                        <small>交情达到 2 可邀入队</small>
                      )
                    ) : null}
                    {p.joined && !p.temporary && !home && (
                      <button
                        type="button"
                        onClick={() => act("enter", { venue: "courtyard" })}
                      >
                        带回庭院
                      </button>
                    )}
                    {canHost &&
                      p.joined &&
                      !p.temporary &&
                      rooms
                        .filter((r) => r.free > 0 && r.name !== p.room)
                        .map((r) =>
                          b(
                            "settle",
                            (p.room ? "换到" : "住进") + r.name.split("·")[0],
                            { room: r.id },
                          ),
                        )}
                    {canHost && p.room && b("moveOut", "安排搬出")}
                    {p.joined && !p.temporary && b("depart", "离队")}
                  </div>
                </details>
              )}
            </>
          )}
        </>
      )}
      {street && !!(find.length || news.length) && (
        <details>
          <summary>
            城中近闻 · {news.length}　寻访故人 · {find.length}
          </summary>
          {find.length > 0 && (
            <div className={styles.links}>
              {find.map((f) => (
                <button
                  type="button"
                  key={f.name}
                  onClick={() => act("enter", { venue: f.venue })}
                >
                  {f.name} · {f.label} ›
                </button>
              ))}
            </div>
          )}
          {[...news].reverse().map((n) => (
            <p key={n}>{n}</p>
          ))}
        </details>
      )}
    </fieldset>
  );
}
